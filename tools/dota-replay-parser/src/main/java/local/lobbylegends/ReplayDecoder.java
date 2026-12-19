package local.lobbylegends;

import com.google.gson.Gson;
import java.io.OutputStreamWriter;
import java.io.PrintWriter;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.stream.IntStream;
import skadistats.clarity.Clarity;
import skadistats.clarity.io.Util;
import skadistats.clarity.model.CombatLogEntry;
import skadistats.clarity.model.Entity;
import skadistats.clarity.model.FieldPath;
import skadistats.clarity.processor.entities.Entities;
import skadistats.clarity.processor.entities.OnEntityPropertyChanged;
import skadistats.clarity.processor.entities.UsesEntities;
import skadistats.clarity.processor.gameevents.OnCombatLogEntry;
import skadistats.clarity.processor.reader.OnMessage;
import skadistats.clarity.processor.reader.OnTickEnd;
import skadistats.clarity.processor.runner.Context;
import skadistats.clarity.processor.runner.SimpleRunner;
import skadistats.clarity.protobuf.Descriptors.EnumValueDescriptor;
import skadistats.clarity.protobuf.Message;
import skadistats.clarity.source.MappedFileSource;
import skadistats.clarity.wire.dota.s2.proto.DOTAS2GcMessagesCommon.CMsgDOTAMatch;
import skadistats.clarity.wire.shared.common.proto.CommonNetworkBaseTypes.CNETMsg_Tick;

@UsesEntities
public final class ReplayDecoder {
    private static final int POST_GAME = 6;
    private static final String RULES = "m_pGameRules.";
    private static final String RULES_ENTITY = "CDOTAGamerulesProxy";
    private static final String PLAYER_ENTITY = "CDOTA_PlayerResource";
    private static final String RADIANT_ENTITY = "CDOTA_DataRadiant";
    private static final String DIRE_ENTITY = "CDOTA_DataDire";
    private CMsgDOTAMatch summary;
    private Map<String, Object> scoreboard;
    private Integer serverTick;
    // Private decoder-to-wrapper evidence. Never export a raw combat log to the website.
    private record Change(int tick, int team, int index, Number value) {}
    private record WardDeath(int tick, int team, String hero, String type, float time) {}
    private final List<Change> wardCredits = new ArrayList<>();
    private final List<Change> lastBuybacks = new ArrayList<>();
    private final List<Change> buybackLog = new ArrayList<>();
    private final List<WardDeath> wardDeaths = new ArrayList<>();
    private final Map<Integer, Integer> states = new HashMap<>();
    private boolean overflow;

    private <T> void collect(List<T> list, T event) {
        if (list.size() < 2048) list.add(event);
        else overflow = true;
    }

    public static void main(String[] args) {
        try {
            new ReplayDecoder().decode(args[0]);
        } catch (OutOfMemoryError error) {
            System.err.println("Replay decoder exhausted its JVM memory budget.");
            System.exit(1);
        } catch (Exception | LinkageError error) {
            System.err.println("Clarity failed (" + error.getClass().getSimpleName()
                    + "). Check the decoder installation and replay completeness/version.");
            System.exit(1);
        }
    }

    private void decode(String file) throws Exception {
        var header = Clarity.headerForFile(file);
        var fileInfo = Clarity.infoForFile(file);
        var dota = fileInfo.getGameInfo().getDota();
        try (var source = new MappedFileSource(file)) {
            var runner = new SimpleRunner(source);
            runner.withEntityFilter(dtClass -> switch (dtClass.getDtName()) {
                case RULES_ENTITY, PLAYER_ENTITY, RADIANT_ENTITY, DIRE_ENTITY -> true;
                default -> false;
            });
            runner.runWith(this);
        }
        var overview = selected(dota, "match_id", "game_mode", "game_winner");
        overview.put("match_id", unsignedId(field(dota, "match_id")));
        overview.put("players", dota.getPlayerInfoList().stream().limit(64)
                .map(player -> {
                    var row = selected(player, "game_team", "hero_name", "player_name", "is_fake_client");
                    row.put("steamid", unsignedId(field(player, "steamid")));
                    return row;
                }).toList());
        overview.put("draft", dota.getPicksBansList().stream().limit(128)
                .map(pick -> selected(pick, "is_pick", "team", "hero_id")).toList());
        var output = new HashMap<String, Object>();
        output.put("header", selected(header, "patch_version", "build_num"));
        output.put("overview", overview);
        output.put("scoreboard", scoreboard);
        if (!overflow && scoreboard != null) {
            output.put("support", Map.of("states", states, "wardCredits", wardCredits,
                    "wardDeaths", wardDeaths, "lastBuybacks", lastBuybacks, "buybackLog", buybackLog));
        }
        if (summary != null) {
            var match = selected(summary, "duration", "starttime", "lobby_type", "human_players",
                    "game_mode", "match_outcome", "radiant_team_score", "dire_team_score");
            match.put("match_id", unsignedId(field(summary, "match_id")));
            match.put("players", summary.getPlayersList().stream().limit(64)
                    .map(ReplayDecoder::summaryPlayer).toList());
            match.put("draft", summary.getPicksBansList().stream().limit(128)
                    .map(pick -> selected(pick, "is_pick", "team", "hero_id")).toList());
            output.put("summary", match);
        }
        var writer = new PrintWriter(new OutputStreamWriter(System.out, StandardCharsets.UTF_8), true);
        writer.println(new Gson().toJson(output));
    }

    private static Map<String, Object> summaryPlayer(CMsgDOTAMatch.Player player) {
        var row = selected(player, "account_id", "player_slot", "hero_id",
                            "kills", "deaths", "assists", "last_hits", "denies", "level", "gold_per_min",
                            "xp_per_min", "hero_damage", "tower_damage", "hero_healing", "net_worth",
                            "item_0", "item_1", "item_2", "item_3", "item_4", "item_5", "item_6", "item_7",
                            "item_8", "item_9", "seconds_dead", "player_name", "hero_pick_order",
                            "gold_lost_to_death", "bounty_runes", "outposts_captured",
                            "lane_selection_flags");
        row.put("hero_damage_received", player.getHeroDamageReceivedList().stream().limit(16)
                .map(damage -> selected(damage, "pre_reduction", "post_reduction", "damage_type")).toList());
        return row;
    }

    @OnMessage(CMsgDOTAMatch.class)
    public void onSummary(Context context, CMsgDOTAMatch message) {
        if (field(message, "match_id") != null && message.getPlayersCount() > 0) {
            summary = message;
        }
    }

    @OnMessage(CNETMsg_Tick.class)
    public void onServerTick(Context context, CNETMsg_Tick tick) {
        serverTick = tick.getTick();
    }

    @OnEntityPropertyChanged(classPattern = "CDOTA_(PlayerResource|DataRadiant|DataDire)",
            propertyPattern = "(m_vecDataTeam[.][0-9]+[.]m_iWardsDestroyed|m_vecPlayerTeamData[.][0-9]+[.]m_flLastBuybackTime)")
    public void onSupportChange(Context context, Entity entity, FieldPath path) {
        if (scoreboard != null) return;
        String name = entity.getNameForFieldPath(path);
        int index = Integer.parseInt(name.substring(name.indexOf('.') + 1, name.lastIndexOf('.')));
        if (index >= 64 || !(entity.getPropertyForFieldPath(path) instanceof Number value)
                || !Double.isFinite(value.doubleValue())) return;
        String kind = entity.getDtClass().getDtName();
        if (PLAYER_ENTITY.equals(kind)) {
            collect(lastBuybacks, new Change(context.getTick(), 0, index, value));
        } else {
            collect(wardCredits, new Change(context.getTick(), RADIANT_ENTITY.equals(kind) ? 2 : 3, index, value));
        }
    }

    @OnCombatLogEntry
    public void onCombat(Context context, CombatLogEntry entry) {
        if (!entry.hasType() || entry.getType() == null) return;
        int tick = context.getTick();
        switch (entry.getType()) {
            case DOTA_COMBATLOG_GAME_STATE -> {
                int state = entry.getValue();
                if (state >= 4 && state <= POST_GAME) states.putIfAbsent(state, tick);
            }
            case DOTA_COMBATLOG_BUYBACK -> {
                // Value is the player resource index, including zero. Never use order/alert messages.
                if (entry.hasValue() && entry.hasTimestamp() && Float.isFinite(entry.getTimestamp()))
                    collect(buybackLog, new Change(tick, 0, entry.getValue(), entry.getTimestamp()));
            }
            case DOTA_COMBATLOG_DEATH -> {
                if (!entry.hasTargetName() || !entry.hasAttackerName() || !entry.hasTimestamp()
                        || !Float.isFinite(entry.getTimestamp())) return;
                String target = entry.getTargetName();
                boolean observer = "npc_dota_observer_wards".equals(target);
                if (!observer && !"npc_dota_sentry_wards".equals(target)) return;
                int team = entry.getAttackerTeam();
                if ((team != 2 && team != 3) || entry.getTargetTeam() != 5 - team) return;
                String hero = entry.getAttackerName();
                if (hero != null && hero.startsWith("npc_dota_hero_") && hero.length() <= 128)
                    collect(wardDeaths, new WardDeath(tick, team, hero,
                            observer ? "observer" : "sentry", entry.getTimestamp()));
            }
            default -> { }
        }
    }

    @OnTickEnd
    public void onTick(Context context, boolean synthetic) {
        if (synthetic || scoreboard != null) return;
        var entities = context.getProcessor(Entities.class);
        var rules = entity(entities, RULES_ENTITY);
        if (!Integer.valueOf(POST_GAME).equals(property(rules, RULES + "m_nGameState"))) return;

        var resource = entity(entities, PLAYER_ENTITY);
        if (resource == null) return;
        var radiant = entity(entities, RADIANT_ENTITY);
        var dire = entity(entities, DIRE_ENTITY);
        var result = new HashMap<String, Object>();
        result.put("duration", duration(rules));
        result.put("lobby_type", property(rules, RULES + "m_lobbyType"));
        result.put("players", IntStream.range(0, 64).mapToObj(index ->
                readPlayer(index, resource, radiant, dire)).filter(row -> row != null).toList());
        scoreboard = result;
    }

    private Long duration(Entity rules) {
        var start = property(rules, RULES + "m_flGameStartTime");
        if (!(start instanceof Number startTime) || startTime.doubleValue() <= 0) return null;
        var end = property(rules, RULES + "m_flGameEndTime");
        var clock = end instanceof Number ended && ended.doubleValue() > startTime.doubleValue()
                ? end : property(rules, RULES + "m_fGameTime");
        double seconds;
        if (clock instanceof Number gameTime) {
            seconds = gameTime.doubleValue();
        } else {
            var paused = property(rules, RULES + "m_bGamePaused");
            var pausedTicks = property(rules, RULES + "m_nTotalPausedTicks");
            Object tick = Boolean.TRUE.equals(paused) ? property(rules, RULES + "m_nPauseStartTick") : serverTick;
            if (!(paused instanceof Boolean) || !(pausedTicks instanceof Number total)
                    || !(tick instanceof Number current) || total.intValue() < 0
                    || current.intValue() < total.intValue()) return null;
            seconds = (current.intValue() - total.intValue()) / 30.0;
        }
        double elapsed = seconds - startTime.doubleValue();
        return Double.isFinite(elapsed) && elapsed > 0 ? Math.round(elapsed) : null;
    }

    private static Map<String, Object> readPlayer(int index, Entity resource, Entity radiant, Entity dire) {
        String player = "m_vecPlayerData." + Util.arrayIdxToString(index) + ".";
        String stats = "m_vecPlayerTeamData." + Util.arrayIdxToString(index) + ".";
        var team = property(resource, player + "m_iPlayerTeam");
        if (!Integer.valueOf(2).equals(team) && !Integer.valueOf(3).equals(team)) return null;
        var row = new HashMap<String, Object>();
        row.put("resource_index", index);
        var lastBuyback = property(resource, stats + "m_flLastBuybackTime");
        if (lastBuyback instanceof Number time && Double.isFinite(time.doubleValue()))
            row.put("last_buyback_time", time);
        row.put("game_team", team);
        row.put("steamid", unsignedId(property(resource, player + "m_iPlayerSteamID")));
        row.put("player_name", property(resource, player + "m_iszPlayerName"));
        fields(row, resource, stats, "hero_id:m_nSelectedHeroID", "level:m_iLevel", "kills:m_iKills",
                "deaths:m_iDeaths", "assists:m_iAssists");
        if (property(resource, stats + "m_iTeamSlot") instanceof Integer slot && slot >= 0 && slot < 64) {
            row.put("team_slot", slot);
            fields(row, Integer.valueOf(2).equals(team) ? radiant : dire,
                    "m_vecDataTeam." + Util.arrayIdxToString(slot) + ".", "last_hits:m_iLastHitCount",
                    "denies:m_iDenyCount", "net_worth:m_iNetWorth", "earned_gold:m_iTotalEarnedGold",
                    "earned_xp:m_iTotalEarnedXP", "hero_damage:m_flHeroDamage", "tower_damage:m_flTowerDamage",
                    "observer_wards_placed:m_iObserverWardsPlaced", "sentry_wards_placed:m_iSentryWardsPlaced",
                    "wards_purchased:m_iWardsPurchased", "wards_destroyed:m_iWardsDestroyed",
                    "camps_stacked:m_iCampsStacked", "gold_spent_on_support:m_iGoldSpentOnSupport");
        }
        return row;
    }

    private static void fields(Map<String, Object> row, Entity entity, String prefix, String... mappings) {
        for (String mapping : mappings) {
            var pair = mapping.split(":");
            Object value = property(entity, prefix + pair[1]);
            if (value instanceof Number number && Double.isFinite(number.doubleValue()) && number.doubleValue() >= 0) {
                row.put(pair[0], Math.round(number.doubleValue()));
            }
        }
    }

    private static Entity entity(Entities entities, String name) {
        return entities.stream().filter(Entities.byDtName(name)).findFirst().orElse(null);
    }

    private static Object property(Entity entity, String name) {
        if (entity == null) return null;
        var path = entity.getFieldPathForName(name);
        return path == null ? null : entity.getPropertyForFieldPath(path);
    }

    private static Object field(Message message, String name) {
        var descriptor = message.getDescriptorForType().findFieldByName(name);
        if (descriptor == null || !message.hasField(descriptor)) return null;
        Object value = message.getField(descriptor);
        return switch (descriptor.getType()) {
            case UINT32, FIXED32 -> Integer.toUnsignedLong((Integer) value);
            default -> value;
        };
    }

    private static Map<String, Object> selected(Message message, String... names) {
        var result = new HashMap<String, Object>();
        for (String name : names) {
            var value = field(message, name);
            if (value instanceof EnumValueDescriptor enumValue) value = enumValue.getNumber();
            if (value instanceof String str && str.length() > 256) value = str.substring(0, 256);
            if (value != null) result.put(name, value);
        }
        return result;
    }

    private static String unsignedId(Object value) {
        return value instanceof Long id ? Long.toUnsignedString(id) : null;
    }
}
