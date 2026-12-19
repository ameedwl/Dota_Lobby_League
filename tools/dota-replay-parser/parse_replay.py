"""Offline Lobby Legends replay CLI and versioned normalization."""
import argparse
import bz2
import json
import os
import re
import shutil
import stat
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parent
CATALOG = ROOT.parents[1] / "src/lib/hero-catalog.json"
CATALOG_OVERRIDES = ROOT / "hero-catalog-overrides.json"
VERSION = "5.0.1"
SIZE_LIMIT = 2 * 1024**3 - 1
OUTPUT_LIMIT = 2 * 1024**2
TIMEOUT = 300
MAGIC = b"PBDEMS2\x00"
STEAM_BASE = 76561197960265728
TEAMS = {2: "radiant", 3: "dire"}
STATS = {
    "kills": "kills", "deaths": "deaths", "assists": "assists",
    "lastHits": "last_hits", "denies": "denies", "level": "level",
    "gpm": "gold_per_min", "xpm": "xp_per_min", "earnedGold": "earned_gold",
    "earnedXp": "earned_xp", "netWorth": "net_worth", "heroDamage": "hero_damage",
    "towerDamage": "tower_damage", "heroHealing": "hero_healing", "secondsDead": "seconds_dead",
}
CORE_STATS = ("kills", "deaths", "assists", "lastHits", "denies", "gpm", "xpm",
              "heroDamage", "towerDamage", "heroHealing", "level", "netWorth", "secondsDead")
OPTIONAL_COUNTERS = {
    "goldLostOnDeath": "gold_lost_to_death", "bountyRunesCollected": "bounty_runes",
    "outpostsCaptured": "outposts_captured", "observerWardsPlaced": "observer_wards_placed",
    "sentryWardsPlaced": "sentry_wards_placed", "wardsDestroyed": "wards_destroyed",
    "observerWardsDestroyed": "observer_wards_destroyed", "sentryWardsDestroyed": "sentry_wards_destroyed",
    "campsStacked": "camps_stacked", "buybacks": "buybacks",
    "goldSpentOnSupport": "gold_spent_on_support", "wardsPurchased": "wards_purchased",
}
DAMAGE_FIELDS = ("rawHeroDamageReceived", "heroDamageReceivedAfterReduction", "heroDamageReductionPercent")


def load_catalog():
    shared = json.loads(CATALOG.read_text(encoding="utf-8"))
    overrides = json.loads(CATALOG_OVERRIDES.read_text(encoding="utf-8"))
    return list({hero["id"]: hero for hero in shared + overrides}.values())


class ReplayError(Exception):
    """Actionable replay or decoder failure."""


def count(value, minimum=0, maximum=2**53 - 1):
    if type(value) not in (int, float) or not minimum <= value <= maximum:
        return None
    return int(value) if int(value) == value else None


def decimal_id(value, low, high):
    # IDs come from JSON integers or decimal strings, never floating-point values.
    if type(value) is int:
        return str(value) if low <= value <= high else None
    if isinstance(value, str) and 0 < len(value) <= 20 and value.isascii() and value.isdecimal():
        return decimal_id(int(value), low, high)
    return None


def clean_text(value):
    if not isinstance(value, str):
        return None
    return "".join(char for char in value[:256] if char.isprintable()).strip() or None


def team(value):
    return TEAMS.get(count(value, 2, 3))


def ratio(numerator, denominator):
    return round(numerator / denominator, 6) if numerator is not None and denominator else None


def damage_received(rows):
    # Require all three buckets so an omitted damage type cannot silently become zero.
    types = [count(row.get("damage_type"), 0, 2) for row in rows]
    if sorted(value for value in types if value is not None) != [0, 1, 2] or len(types) != 3:
        return (None, None, None)
    raw = [count(row.get("pre_reduction")) for row in rows]
    net = [count(row.get("post_reduction")) for row in rows]
    before = sum(raw) if None not in raw else None
    after = sum(net) if None not in net else None
    percent = round(100 * (before - after) / before, 2) if before and after is not None else None
    return before, after, percent


def extract_draft(summary, overview, match, picks):
    warnings = []
    draft = []
    source = None
    for record, name in ((summary, "match_summary"), (overview, "replay_footer")):
        rows = record.get("draft") or []
        sides = {count(row.get("team"), 0, 3) for row in rows} - {None}
        # Valve's embedded draft uses 0/1. Some footer layouts use game teams 2/3.
        encoding = {0: "radiant", 1: "dire"} if sides <= {0, 1} else TEAMS
        if sides & {0, 1} and sides & {2, 3}:
            warnings.append("Draft has mixed team encodings.")
            continue
        candidate = []
        for index, row in enumerate(rows):
            side = encoding.get(count(row.get("team"), 0, 3))
            hero_id, is_pick = count(row.get("hero_id"), 1), row.get("is_pick")
            if side and hero_id and type(is_pick) is bool:
                candidate.append({"order": index, "team": side, "heroId": hero_id, "isPick": is_pick,
                                  "pickOrder": None, "banOrder": None, "timestampSeconds": None})
            elif "Some draft entries could not be decoded." not in warnings:
                warnings.append("Some draft entries could not be decoded.")
        if candidate:
            draft, source = candidate, name
            break

    if match["gameMode"] == 2 and draft:  # Captains Mode records one combined draft sequence.
        # Sequence positions are meaningful only when all records decoded.
        if not warnings:
            pick_order = ban_order = 0
            for event in draft:
                if event["isPick"]:
                    pick_order += 1
                    event["pickOrder"] = pick_order
                else:
                    ban_order += 1
                    event["banOrder"] = ban_order
    else:
        # The All Pick summary list is not in chronological order.
        order_counts = [order for _, _, order in picks]
        hero_counts = [(side, hero) for side, hero, _ in picks]
        pick_orders = {(side, hero): order for side, hero, order in picks
                       if order_counts.count(order) == 1 and hero_counts.count((side, hero)) == 1}
        if len(pick_orders) < len(picks):
            warnings.append("Some player pick numbers were ambiguous.")
        if not draft and pick_orders:
            draft = [{"order": 0, "team": side, "heroId": hero, "isPick": True,
                      "pickOrder": None, "banOrder": None, "timestampSeconds": None}
                     for side, hero in pick_orders]
            source = "match_summary"
        for event in draft:
            if event["isPick"]:
                event["pickOrder"] = pick_orders.get((event["team"], event["heroId"]))
        draft.sort(key=lambda event: (not event["isPick"], event["pickOrder"] or float("inf")))
        for index, event in enumerate(draft):
            event["order"] = index
    return draft, source, warnings


def verified_support(evidence, score, hero):
    """Return only fully reconciled player counters. The raw event lists stay local."""
    if not evidence or not score:
        return {}
    pre, start, end = (count(evidence.get("states", {}).get(str(s))) for s in (4, 5, 6))
    if None in (pre, start, end) or not pre < start < end:
        return {}
    team_id = count(score.get("game_team"), 2, 3)
    slot = count(score.get("team_slot"), 0, 63)
    resource = count(score.get("resource_index"), 0, 63)
    result = {}

    # Resource IDs identify buybacks. An entity write and a combat message represent
    # one success, never two. A repeated snapshot with the same time is not a new use.
    if resource is not None:
        changes = [e for e in evidence.get("lastBuybacks", []) if e["index"] == resource]
        logged = [e for e in evidence.get("buybackLog", []) if e["index"] == resource]
        total = verified_buybacks(changes, logged, score.get("last_buyback_time"), start, end)
        if total is not None:
            result["buybacks"] = total

    # The combined counter belongs to a TEAM slot, not a resource ID or roster row.
    # Require the matching hero's death event for every credited increment.
    total = count(score.get("wards_destroyed"))
    if None in (team_id, slot, total):
        return result
    credits = [e for e in evidence.get("wardCredits", [])
               if e["team"] == team_id and e["index"] == slot]
    if total == 0:
        # A final zero proves both components unless a prior credit contradicts it.
        if any(e["value"] != 0 for e in credits):
            return result
        return {**result, "observer_wards_destroyed": 0, "sentry_wards_destroyed": 0}
    if not hero:
        return result
    if not credits or credits[0]["value"] != 0 or credits[0]["tick"] > pre:
        return result
    deaths = {}
    for event in evidence.get("wardDeaths", []):
        if event["hero"] == hero and event["team"] == team_id and pre <= event["tick"] <= end:
            deaths.setdefault(event["tick"], set()).add((event["type"], event["time"]))
    observed = {"observer": 0, "sentry": 0}
    previous = 0
    for change in credits:
        current, tick = change["value"], change["tick"]
        if current == previous:
            continue
        candidates = deaths.pop(tick, set())
        if current != previous + 1 or len(candidates) != 1:
            return result
        kind, _ = candidates.pop()
        if kind not in observed:
            return result
        observed[kind] += 1
        previous = current
    if previous == total and not deaths:
        result.update(observer_wards_destroyed=observed["observer"],
                      sentry_wards_destroyed=observed["sentry"])
    return result


def verified_buybacks(changes, logged, final_time, start, end):
    if not changes or changes[0]["value"] != 0 or changes[0]["tick"] > start:
        return None
    # The timestamps are the same game clock (including pauses) in both streams.
    # Compare transmitted floats rather than reconstructing elapsed wall time.
    confirmed = {(e["tick"], e["value"]) for e in logged}
    successes = 0
    previous = 0
    for change in changes:
        value, tick = change["value"], change["tick"]
        if value == previous:
            continue
        if value < previous or not start <= tick <= end or (tick, value) not in confirmed:
            return None
        confirmed.remove((tick, value))
        successes += 1
        previous = value
    return successes if previous == final_time and not confirmed else None


def normalize(raw, catalog):
    overview = raw.get("overview") or {}
    summary = raw.get("summary") or {}
    scoreboard = raw.get("scoreboard") or {}
    header = raw.get("header") or {}
    warnings = []
    overview_id = decimal_id(overview.get("match_id"), 1, 2**64 - 1)
    summary_id = decimal_id(summary.get("match_id"), 1, 2**64 - 1)
    if overview_id and summary_id and overview_id != summary_id:
        raise ReplayError("Replay footer and embedded scoreboard disagree on the match ID.")
    match_id = overview_id or summary_id
    if not match_id:
        raise ReplayError("Missing Dota match ID. The replay may be incomplete or unsupported.")

    footer_winner = team(overview.get("game_winner"))
    summary_winner = team(summary.get("match_outcome"))
    if footer_winner and summary_winner and footer_winner != summary_winner:
        raise ReplayError("Replay footer and embedded scoreboard disagree on the winner.")
    winner = footer_winner or summary_winner
    if winner is None and not scoreboard:
        raise ReplayError("No completed Radiant/Dire match found. Verify the replay finished downloading.")

    sources = {}
    match = {"matchId": match_id, "winner": winner}
    sources["matchId"] = "replay_footer" if overview_id else "match_summary"
    if winner:
        sources["winner"] = "replay_footer" if footer_winner else "match_summary"

    def match_field(key, entries, minimum=0):
        match[key] = None
        for record, field, source in entries:
            value = count(record.get(field), minimum)
            if value is not None:
                match[key] = value
                sources[key] = source
                break

    match_field("durationSeconds", [(summary, "duration", "match_summary"),
                                    (scoreboard, "duration", "calculated_game_clock")], 1)
    match_field("startTimeUnix", [(summary, "starttime", "match_summary")], 1)
    match_field("gameMode", [(summary, "game_mode", "match_summary"), (overview, "game_mode", "replay_footer")])
    match_field("lobbyType", [(summary, "lobby_type", "match_summary"), (scoreboard, "lobby_type", "scoreboard_entity")])
    match_field("radiantScore", [(summary, "radiant_team_score", "match_summary")])
    match_field("direScore", [(summary, "dire_team_score", "match_summary")])
    match_field("humanParticipants", [(summary, "human_players", "match_summary")])
    match_field("buildNumber", [(header, "build_num", "replay_header")], 1)
    match_field("patchVersion", [(header, "patch_version", "replay_header")], 1)

    def footer_account(row):
        steam = decimal_id(row.get("steamid"), STEAM_BASE + 1, STEAM_BASE + 4294967294)
        return str(int(steam) - STEAM_BASE) if steam else None

    def match_footer(rows, account, side, hero_id):
        if not account:
            return {}
        candidates = [row for row in rows if footer_account(row) == account and team(row.get("game_team")) == side]
        if hero_id is not None:
            candidates = [row for row in candidates if count(row.get("hero_id"), 1) in (None, hero_id)]
        return candidates[0] if len(candidates) == 1 else {}

    footer_rows = overview.get("players", [])
    scoreboard_rows = scoreboard.get("players", [])
    detailed_rows = []
    for row in summary.get("players", []):
        slot = count(row.get("player_slot"), 0, 255)
        if slot is None or slot & 0x78:
            warnings.append("Skipped an embedded player with an unsupported slot encoding.")
            continue
        detailed_rows.append((row, "dire" if slot & 0x80 else "radiant", slot & 7, slot))

    # Preserve one roster. An incomplete summary may supply fields for players
    # matched by account and side, but never sets the membership in that case.
    full_summary = all(len({row[2] for row in detailed_rows if row[1] == side}) == 5 for side in TEAMS.values())
    summary_accounts = {}
    for row, side, _, _ in detailed_rows:
        account = decimal_id(row.get("account_id"), 1, 4294967294)
        if account:
            summary_accounts.setdefault((account, side), []).append(row)

    players = []
    picks = []
    roster = detailed_rows if full_summary or not scoreboard_rows else [
        (row, team(row.get("game_team")), count(row.get("team_slot"), 0, 7), None)
        for row in scoreboard_rows
    ]
    if not roster:
        roster = [(row, team(row.get("game_team")), None, None) for row in footer_rows]
    by_id = {hero["id"]: hero for hero in catalog}
    by_code = {hero["slug"].replace("_", ""): hero for hero in catalog}

    for row, side, team_slot, slot in roster:
        if side is None:
            continue
        is_summary = row.get("player_slot") is not None
        account = decimal_id(row.get("account_id"), 1, 4294967294) if is_summary else footer_account(row)
        hero_id = count(row.get("hero_id"), 1)
        footer = row if row in footer_rows else match_footer(footer_rows, account, side, hero_id)
        score = row if row in scoreboard_rows else match_footer(scoreboard_rows, account, side, hero_id)
        candidates = summary_accounts.get((account, side), [])
        details = row if is_summary else candidates[0] if len(candidates) == 1 else {}
        if count(details.get("hero_id"), 1) not in (None, hero_id) and hero_id is not None:
            details = {}  # Preserve the primary roster when the hero conflicts.
        hero_id = hero_id or count(details.get("hero_id"), 1) or count(score.get("hero_id"), 1)
        replay_hero = clean_text(footer.get("hero_name"))
        # Preserve the v1 scoreboard_entity source. The new counters are measured
        # from entity transitions with a mandatory combat-log cross-check.
        if account and footer and score:
            score = {**score, **verified_support(raw.get("support"), score, replay_hero)}
        hero = by_id.get(hero_id) if hero_id else by_code.get(
            (replay_hero or "").removeprefix("npc_dota_hero_").replace("_", "")
        )
        bot = footer.get("is_fake_client")
        bot = bot if type(bot) is bool else (False if account else None)
        if bot is True:
            account = None
        player_sources = {}
        player = {
            "accountId": account, "steamId64": str(STEAM_BASE + int(account)) if account else None,
            "name": clean_text(details.get("player_name")) or clean_text(row.get("player_name"))
                    or clean_text(footer.get("player_name")),
            "team": side, "teamSlot": team_slot, "playerSlot": slot,
            "resourceIndex": count(score.get("resource_index")), "isBot": bot,
            "heroId": hero_id or (hero["id"] if hero else None),
            "heroName": hero["name"] if hero else None, "replayHeroName": replay_hero,
            "position": None,
            "inferredPosition": None,
            "supportItemPurchases": None,
        }
        pick_order = count(details.get("hero_pick_order"), 1)
        if pick_order and hero_id:
            picks.append((side, hero_id, pick_order))
        for key, raw_key in STATS.items():
            direct = count(details.get(raw_key))
            observed = count(score.get(raw_key))
            player[key] = direct if direct is not None else observed
            if player[key] is not None:
                player_sources[key] = "match_summary" if direct is not None else "scoreboard_entity"
        for key, raw_key in OPTIONAL_COUNTERS.items():
            direct, observed = count(details.get(raw_key)), count(score.get(raw_key))
            player[key] = direct if direct is not None else observed
            if player[key] is not None:
                player_sources[key] = "match_summary" if direct is not None else "scoreboard_entity"
        for key, value in zip(DAMAGE_FIELDS, damage_received(details.get("hero_damage_received") or [])):
            player[key] = value
            if value is not None:
                player_sources[key] = "calculated_match_summary" if key.endswith("Percent") else "match_summary"
        for key, earned_key in (("gpm", "earnedGold"), ("xpm", "earnedXp")):
            if player[key] is None and player[earned_key] is not None and match["durationSeconds"]:
                player[key] = round(60 * player[earned_key] / match["durationSeconds"])
                player_sources[key] = "calculated_rate"
        for key, indices in (("inventory", range(6)), ("backpack", range(6, 9))):
            items = [count(details.get(f"item_{index}")) for index in indices]
            player[key] = items if any(item is not None for item in items) else None
            if player[key] is not None:
                player_sources[key] = "match_summary"
        player["neutralItem"] = count(details.get("item_9"))
        if player["neutralItem"] is not None:
            player_sources["neutralItem"] = "match_summary"
        if player["heroId"] and not hero_id:
            player_sources["heroId"] = "hero_catalog_lookup"
        contributions = player["kills"] + player["assists"] if None not in (player["kills"], player["assists"]) else None
        score_key = "radiantScore" if side == "radiant" else "direScore"
        player["derived"] = {
            "kda": ratio(contributions, max(player["deaths"], 1)) if player["deaths"] is not None else None,
            "killParticipation": ratio(contributions, match[score_key]),
        }
        for key in ("heroDamage", "towerDamage", "deaths", "lastHits"):
            value = player[key]
            player["derived"][key + "PerMinute"] = ratio(
                value * 60 if value is not None else None, match["durationSeconds"])
        player["fieldSources"] = player_sources
        players.append(player)

    counts = {side: sum(player["team"] == side for player in players) for side in TEAMS.values()}
    if match["humanParticipants"] is None and counts == {"radiant": 5, "dire": 5} and all(
        player["isBot"] is not None for player in players
    ):
        match["humanParticipants"] = sum(not player["isBot"] for player in players)
        sources["humanParticipants"] = "calculated_roster"
    match["teamCounts"] = counts
    if counts != {"radiant": 5, "dire": 5}:
        warnings.append("Replay did not supply a complete 5v5 roster.")
    accounts = [p["accountId"] for p in players if p["accountId"] is not None]
    if len(accounts) != len(set(accounts)):
        warnings.append("Duplicate account IDs in the extracted roster. Review player mapping.")
    if any(p["accountId"] is None and p["isBot"] is not True for p in players):
        warnings.append("At least one participant has no verified account ID.")
    slots = [(p["team"], p["teamSlot"]) for p in players if p["teamSlot"] is not None]
    if len(slots) != len(set(slots)):
        warnings.append("Duplicate team slots in the extracted roster.")
    missing_match = [key for key in ("winner", "durationSeconds", "radiantScore", "direScore") if match[key] is None]
    missing_stats = [key for key in (*CORE_STATS, "heroId") if any(p[key] is None for p in players)]
    if missing_match or missing_stats:
        warnings.append("Missing scoreboard fields: " + ", ".join(missing_match + missing_stats) + ".")
    if any("calculated_rate" in p["fieldSources"].values() for p in players):
        warnings.append("Some GPM/XPM values were calculated from earned totals and game time.")

    core_complete = not warnings
    draft, draft_source, draft_warnings = extract_draft(summary, overview, match, picks)
    unknown_heroes = sorted({p["heroId"] for p in players if p["heroId"] is not None and p["heroName"] is None})
    missing_optional = [key for key in (*OPTIONAL_COUNTERS, *DAMAGE_FIELDS, "supportItemPurchases")
                        if not players or any(p[key] is None for p in players)]
    diagnostics = {
        "coreScoreboard": "complete" if core_complete else "partial",
        "unknownHeroIds": unknown_heroes,
        "optionalStatsUnavailable": missing_optional,
        "draft": "partial" if draft_warnings and draft else "failed" if draft_warnings else "available" if draft else "unavailable",
    }
    if unknown_heroes:
        warnings.append("Missing catalog names for hero IDs: " + ", ".join(map(str, unknown_heroes)) + ".")
    warnings.extend(draft_warnings)
    return {
        "schemaVersion": 1, "source": "local_replay", "parser": {"name": "Clarity", "version": VERSION},
        "status": "partial" if warnings else "success", "match": match, "players": players,
        "draft": draft, "draftSource": draft_source,
        "fieldSources": sources, "warnings": warnings, "diagnostics": diagnostics,
    }


def validate_path(path):
    name = path.name.lower()
    if not name.endswith((".dem", ".dem.bz2")):
        raise ReplayError("Expected a .dem or .dem.bz2 input file.")
    if str(path).startswith(("\\\\", "//")):
        raise ReplayError("Provide a replay on a local drive.")
    try:
        info = path.stat()
    except FileNotFoundError as error:
        raise ReplayError("Replay file does not exist. Check the path and download status.") from error
    if not stat.S_ISREG(info.st_mode):
        raise ReplayError("Input must be a regular replay file.")
    if not 0 < info.st_size <= SIZE_LIMIT:
        raise ReplayError("Replay is empty or exceeds the 2 GiB input limit.")
    return name.endswith(".bz2")


def find_replay_directories():
    if os.name != "nt":
        return []
    import winreg

    libraries = set()
    for hive, key, value in (
        (winreg.HKEY_CURRENT_USER, r"Software\Valve\Steam", "SteamPath"),
        (winreg.HKEY_LOCAL_MACHINE, r"Software\WOW6432Node\Valve\Steam", "InstallPath"),
    ):
        try:
            with winreg.OpenKey(hive, key) as registry_key:
                install = Path(winreg.QueryValueEx(registry_key, value)[0])
        except OSError:
            continue
        libraries.add(install)
        try:
            with (install / "steamapps/libraryfolders.vdf").open(encoding="utf-8-sig") as config:
                text = config.read(1024 * 1024)
        except (OSError, UnicodeError):
            continue
        for match in re.finditer(r'^\s*"path"\s+"([^"\r\n]+)"', text, re.MULTILINE):
            library = Path(match[1].replace("\\\\", "\\"))
            if re.fullmatch(r"[a-zA-Z]:", library.drive) and library.is_absolute():
                libraries.add(library)
    candidates = (library / "steamapps/common/dota 2 beta/game/dota/replays" for library in sorted(libraries))
    return [candidate for candidate in candidates if candidate.is_dir()]


def stage_replay(path, target, compressed):
    size = 0
    deadline = time.monotonic() + TIMEOUT
    with path.open("rb") as source, target.open("wb") as output:
        before = os.fstat(source.fileno())
        stream = bz2.BZ2File(source) if compressed else source
        try:
            if stream.read(len(MAGIC)) != MAGIC:
                raise ReplayError("Invalid Dota Source 2 replay header.")
            output.write(MAGIC)
            size = len(MAGIC)
            while chunk := stream.read(1024 * 1024):
                size += len(chunk)
                if size > SIZE_LIMIT or source.tell() > SIZE_LIMIT:
                    raise ReplayError("Replay exceeds the 2 GiB input or decompression limit.")
                if time.monotonic() > deadline:
                    raise ReplayError("Timed out while reading or decompressing the replay.")
                output.write(chunk)
        except (EOFError, OSError) as error:
            if not compressed:
                raise
            raise ReplayError("Bzip2 replay could not be decompressed. Check for corruption or a partial download.") from error
        finally:
            if compressed:
                stream.close()
        after = os.fstat(source.fileno())
        if (before.st_size, before.st_mtime_ns) != (after.st_size, after.st_mtime_ns):
            raise ReplayError("Replay changed while reading. Wait for Dota to finish downloading it.")
    if size < 16:
        raise ReplayError("Replay header is truncated.")


def run_decoder(command, work_dir, timeout=TIMEOUT, limit=OUTPUT_LIMIT):
    buffers = [bytearray(), bytearray()]
    output_limited = threading.Event()
    blocked = {"JAVA_TOOL_OPTIONS", "JDK_JAVA_OPTIONS", "_JAVA_OPTIONS", "CLASSPATH"}
    env = {key: value for key, value in os.environ.items() if key.upper() not in blocked}
    with subprocess.Popen(command, cwd=work_dir, env=env, stdin=subprocess.DEVNULL,
                          stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
        def drain(stream, buffer):
            while chunk := stream.read1(65536):
                if len(buffer) + len(chunk) > limit:
                    output_limited.set()
                    child.kill()
                    return
                buffer.extend(chunk)

        readers = [threading.Thread(target=drain, args=(stream, buffer))
                   for stream, buffer in zip((child.stdout, child.stderr), buffers)]
        for reader in readers:
            reader.start()
        try:
            child.wait(timeout=timeout)
        except subprocess.TimeoutExpired as error:
            raise ReplayError(f"Decoder timed out after {timeout:g} seconds.") from error
        finally:
            if child.poll() is None:
                child.kill()
            child.wait()
            for reader in readers:
                reader.join()
        if output_limited.is_set():
            raise ReplayError("Decoder exceeded the output size limit.")
        if child.returncode:
            message = buffers[1].decode("utf-8", errors="replace")
            last_line = clean_text(message.strip().split("\n")[-1])
            raise ReplayError(last_line or f"Decoder failed with exit code {child.returncode}.")
    try:
        data = json.loads(buffers[0])
        if not isinstance(data, dict) or not isinstance(data.get("overview"), dict):
            raise ValueError("missing decoder overview")
        return data
    except (ValueError, UnicodeError) as error:
        raise ReplayError("Decoder returned invalid data. Verify the local installation.") from error


def decoder_command(staged):
    java = shutil.which("java")
    target = ROOT / "target"
    if java is None or not (target / "dota-replay-parser-1.0.0.jar").is_file() or not (target / "dependency").is_dir():
        raise ReplayError("Decoder is missing. Install Java 21+ and run mvn -C package in the parser folder.")
    classpath = os.pathsep.join((str(target / "dota-replay-parser-1.0.0.jar"), str(target / "dependency/*")))
    return [java, "-Xmx1024m", "-XX:MaxDirectMemorySize=256m", "-Djava.io.tmpdir=" + str(staged.parent),
            "-cp", classpath, "local.lobbylegends.ReplayDecoder", str(staged)]


def save_output(result, directory):
    directory.mkdir(parents=True, exist_ok=True)
    path = directory / f"match-{result['match']['matchId']}.json"
    payload = json.dumps(result, ensure_ascii=False, indent=2, allow_nan=False) + "\n"
    if len(payload.encode("utf-8")) > OUTPUT_LIMIT:
        raise ReplayError("Normalized JSON exceeds the output size limit.")
    with tempfile.NamedTemporaryFile(dir=directory, mode="w", encoding="utf-8", delete=False) as temporary:
        pending = Path(temporary.name)
        try:
            temporary.write(payload)
            temporary.close()
            pending.replace(path)
        finally:
            pending.unlink(missing_ok=True)
    return path


def summary_text(result, replay, output, elapsed):
    match = result["match"]

    def display(value):
        return "?" if value is None else str(value)

    lines = ["LOBBY LEGENDS REPLAY PARSER", f"Replay: {replay}", f"Status: {result['status'].upper()}",
             f"Match ID: {match['matchId']} | Winner: {display(match['winner'])} | "
             f"Duration: {display(match['durationSeconds'])} s | "
             f"Score: {display(match['radiantScore'])}-{display(match['direScore'])} | "
             f"Players: {len(result['players'])}"]
    for side in TEAMS.values():
        lines.extend(["", side.upper(), f"{'Player':24} {'Hero':22} {'K/D/A':10} {'GPM':>6} {'XPM':>6}"])
        for row in result["players"]:
            if row["team"] == side:
                kda = "/".join(display(row[key]) for key in ("kills", "deaths", "assists"))
                lines.append(f"{(row['name'] or '?')[:24]:24} {(row['heroName'] or '?')[:22]:22} "
                             f"{kda:10} {display(row['gpm']):>6} {display(row['xpm']):>6}")
    lines.extend(["", "Support stats (O/S = observer/sentry, ? = unavailable)",
                  f"{'Hero':22} {'Placed O/S':>12} {'Destroyed O/S':>15} {'Purchased':>10} {'Buybacks':>10}"])
    for row in result["players"]:
        placed = "/".join(display(row[key]) for key in ("observerWardsPlaced", "sentryWardsPlaced"))
        destroyed = "/".join(display(row[key]) for key in ("observerWardsDestroyed", "sentryWardsDestroyed"))
        lines.append(f"{(row['heroName'] or '?')[:22]:22} {placed:>12} {destroyed:>15} "
                     f"{display(row['wardsPurchased']):>10} {display(row['buybacks']):>10}")
    counters = (*STATS, *OPTIONAL_COUNTERS, *DAMAGE_FIELDS)
    available = [key for key in counters if any(p[key] is not None for p in result["players"])]
    missing = [key for key in counters if key not in available]
    lines.extend(["", "Player stats extracted: " + (", ".join(available) or "none"),
                  "Player stats unavailable for all players: " + (", ".join(missing) or "none")])
    diagnostics = result["diagnostics"]
    lines.append(f"Core scoreboard: {diagnostics['coreScoreboard']} | Draft: {diagnostics['draft']}")
    if diagnostics["optionalStatsUnavailable"]:
        lines.append("Optional stats unavailable for one or more players: "
                     + ", ".join(diagnostics["optionalStatsUnavailable"]))
    lines.extend("Warning: " + warning for warning in result["warnings"])
    lines.extend([f"Elapsed: {elapsed:.1f} s", f"Output: {output}"])
    return "\n".join(lines)


def main(argv=None):
    parser = argparse.ArgumentParser(description="Parse a local Dota 2 Source 2 replay offline.")
    parser.add_argument("replay", nargs="?", type=Path, help="path to a .dem or .dem.bz2 file")
    parser.add_argument("--find-replays", action="store_true", help="list detected Windows Steam replay folders")
    parser.add_argument("--output-dir", type=Path, default=ROOT / "output", help="directory for normalized JSON")
    args = parser.parse_args(argv)
    if args.find_replays:
        if args.replay is not None:
            parser.error("--find-replays and a replay path are separate operations")
        directories = find_replay_directories()
        print("\n".join(map(str, directories)) or "No replay folder detected. Use Steam to browse Dota 2's installed files.")
        return 0
    if args.replay is None:
        parser.error("provide a replay path or --find-replays")
    try:
        start = time.monotonic()
        compressed = validate_path(args.replay)
        with tempfile.TemporaryDirectory(prefix="lobby-legends-replay-") as directory:
            staged = Path(directory) / "replay.dem"
            command = decoder_command(staged)
            print("Reading replay file...", file=sys.stderr)
            stage_replay(args.replay, staged, compressed)
            print("Decoding replay with Clarity...", file=sys.stderr)
            raw = run_decoder(command, directory)
        catalog = load_catalog()
        result = normalize(raw, catalog)
        output = save_output(result, args.output_dir.resolve())
        print(summary_text(result, args.replay, output, time.monotonic() - start))
        return 0
    except (ReplayError, OSError, ValueError, TypeError, AttributeError) as error:
        print(f"Replay parser error: {error}", file=sys.stderr)
        return 1


if __name__ == "__main__":
    sys.stdout.reconfigure(errors="backslashreplace")
    sys.exit(main())
