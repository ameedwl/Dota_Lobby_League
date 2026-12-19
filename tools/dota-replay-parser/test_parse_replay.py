"""Synthetic fixture tests. No real match data or network services."""
import bz2
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest
from unittest.mock import patch

import parse_replay as replay

MATCH_ID = "18446744073709551615"
CATALOG = [{"id": 71, "slug": "spirit_breaker", "name": "Spirit Breaker"}]


def synthetic():
    return {
        "header": {"build_num": 123},
        "overview": {
            "match_id": MATCH_ID, "game_winner": 2, "game_mode": 22,
            "players": [{"game_team": 2, "steamid": str(replay.STEAM_BASE + 101),
                         "hero_name": "npc_dota_hero_spirit_breaker", "is_fake_client": False}],
        },
        "summary": {
            "match_id": MATCH_ID, "duration": 1200, "radiant_team_score": 20, "dire_team_score": 0,
            "players": [
                {"player_slot": 0, "account_id": 101, "kills": 4, "deaths": 0, "assists": 6,
                 "hero_id": 71, "hero_healing": 0, "item_0": 0, "item_1": 50},
                {"player_slot": 128, "account_id": 4294967295, "kills": 0, "deaths": 4, "assists": 0},
            ],
            "draft": [{"team": 2, "is_pick": False, "hero_id": 71}],
        },
    }


class SupportTests(unittest.TestCase):
    def setUp(self):
        self.score = dict(resource_index=0, game_team=3, team_slot=1, wards_destroyed=2, last_buyback_time=40)
        self.data = {
            "states": {"4": 10, "5": 20, "6": 9000},
            "wardCredits": [dict(tick=t, team=3, index=1, value=v) for t, v in [(2, 0), (30, 1), (35, 2)]],
            "wardDeaths": [dict(tick=t, time=t, team=3, hero="hero", type=k)
                           for t, k in [(30, "observer"), (35, "sentry")]],
            "lastBuybacks": [dict(tick=t, index=0, value=t) for t in (0, 40)],
            "buybackLog": [dict(tick=40, index=0, value=40)],
        }

    def values(self):
        return replay.verified_support(self.data, self.score, "hero")

    def test_repeated_messages_are_not_multiple_successes(self):
        for key in ("wardDeaths", "wardCredits", "lastBuybacks", "buybackLog"):
            self.data[key].append(self.data[key][-1].copy())
        self.assertEqual(self.values(), {"buybacks": 1, "observer_wards_destroyed": 1, "sentry_wards_destroyed": 1})

    def test_no_credit_for_another_player_or_a_different_team(self):
        for field, invalid in (("hero", "other"), ("team", 2), ("tick", 29)):
            with self.subTest(field=field):
                self.setUp()
                self.data["wardDeaths"][0][field] = invalid
                self.assertEqual(self.values(), {"buybacks": 1})

    def test_unreconciled_splits_keep_the_combined_stat_only(self):
        self.score["wards_destroyed"] = 0
        self.assertEqual(self.values(), {"buybacks": 1})
        self.score["wards_destroyed"] = 3
        self.assertEqual(self.values(), {"buybacks": 1})
        self.score["wards_destroyed"] = 2
        self.data["wardDeaths"].append(dict(tick=35, time=35, team=3, hero="hero", type="observer"))
        self.assertEqual(self.values(), {"buybacks": 1})

    def test_buyback_needs_entity_and_completed_event_not_an_attempt(self):
        for key in ("lastBuybacks", "buybackLog"):
            with self.subTest(key=key):
                self.setUp()
                self.data[key].pop()
                self.assertNotIn("buybacks", self.values())
        self.setUp()
        self.data["buybackLog"][0]["index"] = 1
        self.assertNotIn("buybacks", self.values())

    def test_explicit_zero_vs_absent_evidence(self):
        self.data["lastBuybacks"].pop()
        self.data["buybackLog"].clear()
        self.score.update(wards_destroyed=0, last_buyback_time=0)
        self.data["wardDeaths"].clear()
        self.data["wardCredits"] = self.data["wardCredits"][:1]
        self.assertEqual(self.values(), {"buybacks": 0, "observer_wards_destroyed": 0, "sentry_wards_destroyed": 0})
        del self.score["last_buyback_time"], self.score["wards_destroyed"]
        self.assertEqual(self.values(), {})
        self.setUp()
        del self.data["states"]["4"]
        self.assertEqual(self.values(), {})

    def test_scoreboard_join_distinguishes_placement_from_purchases(self):
        raw = synthetic()
        raw["scoreboard"] = {"players": [dict(steamid=str(replay.STEAM_BASE + 101), game_team=2,
                    hero_id=71, wards_purchased=9, observer_wards_placed=3, sentry_wards_placed=0)]}
        p = replay.normalize(raw, CATALOG)["players"][0]
        self.assertEqual((p["observerWardsPlaced"], p["sentryWardsPlaced"], p["wardsPurchased"]), (3, 0, 9))
        self.assertIsNone(p["buybacks"])
        self.assertIsNone(p["observerWardsDestroyed"])
        del raw["scoreboard"]["players"][0]["observer_wards_placed"]
        self.assertIsNone(replay.normalize(raw, CATALOG)["players"][0]["observerWardsPlaced"])


class NormalizationTests(unittest.TestCase):
    def test_id_precision_and_teams(self):
        data = replay.normalize(synthetic(), CATALOG)
        self.assertEqual(data["match"]["matchId"], MATCH_ID)
        self.assertEqual(data["match"]["winner"], "radiant")
        radiant, dire = data["players"]
        self.assertEqual((radiant["team"], dire["team"]), ("radiant", "dire"))
        self.assertEqual(radiant["steamId64"], str(replay.STEAM_BASE + 101))
        self.assertEqual((radiant["accountId"], dire["accountId"]), ("101", None))
        self.assertIsNone(replay.decimal_id(float(101), 1, 4294967294))
        self.assertIsNone(replay.decimal_id("99999999999999999999999", 1, 4294967294))
        self.assertEqual(data["draft"], [{"order": 0, "team": "radiant", "heroId": 71, "isPick": False,
                                          "pickOrder": None, "banOrder": None, "timestampSeconds": None}])

    def test_bex_and_unknown_future_hero(self):
        raw = synthetic()
        raw["summary"]["players"][0]["hero_id"] = 150
        raw["overview"]["players"][0]["hero_name"] = "npc_dota_hero_bex"
        data = replay.normalize(raw, replay.load_catalog())
        self.assertEqual(data["players"][0]["heroName"], "Bex & Bogg")
        raw["summary"]["players"][0]["hero_id"] = 9999
        raw["overview"]["players"][0]["hero_name"] = "npc_dota_hero_future"
        data = replay.normalize(raw, replay.load_catalog())
        player = data["players"][0]
        self.assertEqual((player["heroId"], player["heroName"], player["replayHeroName"]),
                         (9999, None, "npc_dota_hero_future"))
        self.assertEqual(data["diagnostics"]["unknownHeroIds"], [9999])

    def test_ranked_reference_preserves_130_values_and_draft(self):
        fixture_path = replay.ROOT / "fixtures/ranked-scoreboard.json"
        fixture = json.loads(fixture_path.read_text(encoding="utf-8"))
        match = fixture["match"]
        raw = {
            "overview": {"match_id": match["matchId"], "game_winner": 2},
            "summary": {"match_id": match["matchId"], "game_mode": 22, "duration": match["durationSeconds"],
                        "radiant_team_score": match["radiantScore"], "dire_team_score": match["direScore"],
                        "draft": fixture["draftRecords"], "players": []},
        }
        for i, player in enumerate(fixture["players"], 1):
            raw["summary"]["players"].append({
                "account_id": i, "player_slot": player["slot"], "hero_id": player["heroId"],
                "hero_pick_order": fixture["pickHeroIds"].index(player["heroId"]) + 1,
                **{replay.STATS[key]: value for key, value in zip(fixture["statFields"], player["stats"])},
            })
        result = replay.normalize(raw, replay.load_catalog())
        self.assertEqual(len(result["players"]) * len(fixture["statFields"]), 130)
        self.assertEqual([[p[key] for key in fixture["statFields"]] for p in result["players"]],
                         [p["stats"] for p in fixture["players"]])
        picks = [d for d in result["draft"] if d["isPick"]]
        self.assertEqual([d["heroId"] for d in picks], fixture["pickHeroIds"])
        self.assertEqual([d["pickOrder"] for d in picks], list(range(1, 11)))
        self.assertEqual((picks[0]["team"], picks[1]["team"]), ("radiant", "dire"))
        bans = [d for d in result["draft"] if not d["isPick"]]
        self.assertEqual(len(bans), 6)
        self.assertTrue(all(d["banOrder"] is None and d["timestampSeconds"] is None for d in bans))
        self.assertEqual((result["status"], result["diagnostics"]["coreScoreboard"]), ("success", "complete"))
        self.assertIn("buybacks", result["diagnostics"]["optionalStatsUnavailable"])

    def test_captains_mode_keeps_interleaved_record_sequence(self):
        summary = {"draft": [{"team": 0, "hero_id": 71, "is_pick": False},
                             {"team": 1, "hero_id": 6, "is_pick": True},
                             {"team": 1, "hero_id": 15, "is_pick": False}]}
        draft, source, warnings = replay.extract_draft(summary, {}, {"gameMode": 2}, [])
        self.assertEqual((source, warnings), ("match_summary", []))
        self.assertEqual([(d["pickOrder"], d["banOrder"]) for d in draft], [(None, 1), (1, None), (None, 2)])
        summary["draft"][0]["team"] = 3
        draft, source, warnings = replay.extract_draft(summary, {}, {"gameMode": 2}, [])
        self.assertEqual((draft, source), ([], None))
        self.assertTrue(warnings)

    def test_optional_counters_damage_and_role(self):
        raw = synthetic()
        summary = raw["summary"]["players"][0]
        summary.update(gold_lost_to_death=0, bounty_runes=2, lane_selection_flags=3,
                       hero_damage_received=[{"damage_type": i, "pre_reduction": 100,
                                              "post_reduction": 50} for i in range(3)])
        player = replay.normalize(raw, replay.load_catalog())["players"][0]
        self.assertEqual((player["goldLostOnDeath"], player["bountyRunesCollected"]), (0, 2))
        self.assertEqual((player["rawHeroDamageReceived"], player["heroDamageReductionPercent"]), (300, 50))
        self.assertIsNone(player["observerWardsPlaced"])
        self.assertIsNone(player["position"])
        self.assertIsNone(player["inferredPosition"])
        del summary["hero_damage_received"][2]
        self.assertIsNone(replay.normalize(raw, replay.load_catalog())["players"][0]["rawHeroDamageReceived"])

    def test_missing_zero_and_derived_values(self):
        data = replay.normalize(synthetic(), CATALOG)
        radiant, dire = data["players"]
        self.assertEqual(data["status"], "partial")
        self.assertEqual(radiant["heroHealing"], 0)
        self.assertIsNone(dire["heroHealing"])
        self.assertEqual(radiant["inventory"], [0, 50, None, None, None, None])
        self.assertIsNone(dire["inventory"])
        self.assertEqual(radiant["derived"]["kda"], 10)
        self.assertEqual(radiant["derived"]["killParticipation"], 0.5)
        self.assertEqual(dire["derived"]["kda"], 0)
        self.assertIsNone(dire["derived"]["killParticipation"])

    def test_summary_is_preferred_and_partial_summary_enriches_entity_roster(self):
        raw = synthetic()
        raw["scoreboard"] = {
            "duration": 1201, "players": [
                {"game_team": 2, "steamid": str(replay.STEAM_BASE + 101), "team_slot": 0,
                 "kills": 3, "hero_id": 71, "last_hits": 0, "earned_gold": 8000, "earned_xp": 10000},
            ],
        }
        data = replay.normalize(raw, CATALOG)
        player = data["players"][0]
        self.assertEqual(data["match"]["durationSeconds"], 1200)
        self.assertEqual(player["kills"], 4)
        self.assertEqual(player["lastHits"], 0)
        self.assertEqual((player["gpm"], player["xpm"]), (400, 500))
        self.assertEqual(sorted(player["fieldSources"].values()).count("calculated_rate"), 2)

    def test_no_completion_and_conflicting_winner(self):
        with self.assertRaisesRegex(replay.ReplayError, "No completed"):
            replay.normalize({"overview": {"match_id": "123"}}, CATALOG)
        raw = synthetic()
        raw["summary"]["match_outcome"] = 3
        with self.assertRaisesRegex(replay.ReplayError, "winner"):
            replay.normalize(raw, CATALOG)

    def test_bot_and_anonymous_footer_participants(self):
        data = replay.normalize({"overview": {
            "match_id": "9000000000", "game_winner": 3,
            "players": [{"game_team": 2, "is_fake_client": True}, {"game_team": 3, "steamid": "0"}],
        }}, CATALOG)
        bot, anonymous = data["players"]
        self.assertTrue(bot["isBot"])
        self.assertIsNone(bot["steamId64"])
        self.assertIsNone(anonymous["isBot"])
        self.assertIsNone(anonymous["accountId"])
        self.assertIsNone(anonymous["position"])
        self.assertEqual(data["match"]["winner"], "dire")


class CliTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory(prefix="synthetic replay ")
        self.addCleanup(temp.cleanup)
        self.folder = Path(temp.name)
        self.demo = self.folder / "match with spaces.dem"
        self.demo.write_bytes(replay.MAGIC + b"synthetic decoder test payload")

    def test_paths_and_header(self):
        self.assertFalse(replay.validate_path(self.demo))
        previous = Path.cwd()
        self.addCleanup(os.chdir, previous)
        os.chdir(self.folder)
        self.assertFalse(replay.validate_path(Path(self.demo.name)))
        for path, message in [(self.folder / "missing.dem", "does not exist"),
                              (self.folder / "demo.zip", "Expected a")]:
            with self.assertRaisesRegex(replay.ReplayError, message):
                replay.validate_path(path)
        empty = self.folder / "empty.dem"
        empty.touch()
        with self.assertRaisesRegex(replay.ReplayError, "empty"):
            replay.validate_path(empty)
        bad = self.folder / "bad.dem"
        bad.write_bytes(b"invalid input header")
        with self.assertRaisesRegex(replay.ReplayError, "Invalid"):
            replay.stage_replay(bad, self.folder / "staged.dem", False)

    def test_compression_and_decompression_limit(self):
        compressed = self.folder / "input.DEM.BZ2"
        payload = self.demo.read_bytes()
        compressed.write_bytes(bz2.compress(payload))
        self.assertTrue(replay.validate_path(compressed))
        target = self.folder / "staged.dem"
        replay.stage_replay(compressed, target, True)
        self.assertEqual(target.read_bytes(), payload)
        with patch.object(replay, "SIZE_LIMIT", 16):
            with self.assertRaisesRegex(replay.ReplayError, "limit"):
                replay.stage_replay(compressed, target, True)
        compressed.write_bytes(compressed.read_bytes()[:-4])
        with self.assertRaisesRegex(replay.ReplayError, "decompressed"):
            replay.stage_replay(compressed, target, True)

    def decoder(self, program, *args, **kwargs):
        return replay.run_decoder([sys.executable, "-c", program, *args], self.folder, **kwargs)

    def test_decoder_errors_timeout_and_output_limit(self):
        with self.assertRaisesRegex(replay.ReplayError, "decode failure"):
            self.decoder("import sys; sys.exit('decode failure')")
        with self.assertRaisesRegex(replay.ReplayError, "invalid data"):
            self.decoder("print('not JSON')")
        with self.assertRaisesRegex(replay.ReplayError, "timed out"):
            self.decoder("import time; time.sleep(4)", timeout=0.1)
        with self.assertRaisesRegex(replay.ReplayError, "output size"):
            self.decoder("print('A' * 100000)", limit=1024)

    def test_offline_fixture_workflow_and_atomic_output(self):
        # The subprocess only reads the staged fixture and refuses socket creation.
        # This exercises CLI orchestration with a synthetic decoder, not Clarity.
        program = (
            "import pathlib,socket,sys; "
            "socket.socket=lambda *a,**k: sys.exit('unexpected network access'); "
            "assert pathlib.Path(sys.argv[1]).read_bytes().startswith(b'PBDEMS2'); "
            "print(sys.argv[2])"
        )
        output_dir = self.folder / "output with spaces"
        with patch.object(replay, "decoder_command", side_effect=lambda staged: [
            sys.executable, "-c", program, str(staged), json.dumps(synthetic())
        ]):
            self.assertEqual(replay.main([str(self.demo), "--output-dir", str(output_dir)]), 0)
        path = output_dir / f"match-{MATCH_ID}.json"
        content = json.loads(path.read_text(encoding="utf-8"))
        self.assertEqual(content["schemaVersion"], 1)
        self.assertEqual(content["source"], "local_replay")
        self.assertEqual(content["status"], "partial")
        self.assertEqual(list(output_dir.iterdir()), [path])

    def test_json_schema_with_ajv_if_available(self):
        # Ajv is available with the website's installed development dependencies.
        # The tool itself and all other tests use the Python standard library.
        script = """
const fs = require('fs');
const Ajv = require('ajv');
const validate = new Ajv().compile(JSON.parse(fs.readFileSync(process.argv[1], 'utf8')));
const data = JSON.parse(fs.readFileSync(0, 'utf8'));
if (!validate(data)) throw Error(JSON.stringify(validate.errors));
data.match.matchId = 123;
if (validate(data)) throw Error('accepted a numeric match ID');
"""
        try:
            result = subprocess.run(["node", "-e", script, str(replay.ROOT / "match.schema.json")],
                                    cwd=replay.ROOT, input=json.dumps(replay.normalize(synthetic(), CATALOG)),
                                    text=True, capture_output=True, timeout=15, check=False)
        except FileNotFoundError:
            self.skipTest("Node.js is unavailable")
        if "Cannot find module 'ajv'" in result.stderr:
            self.skipTest("Website development dependencies are unavailable")
        self.assertEqual(result.returncode, 0, result.stderr)


if __name__ == "__main__":
    unittest.main()
