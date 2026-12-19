# Dota 2 replay parser completion report

This is the original Phase 1 report. The [ward and buyback validation](tools/dota-replay-parser/SUPPORT-VALIDATION.md) supersedes the earlier availability notes. See [REPLAY-IMPORT.md](REPLAY-IMPORT.md) for the website integration.

Phase 1 adds a standalone offline replay CLI in `tools/dota-replay-parser/`. The Next.js app, root dependencies, Supabase, rewards, authentication, match history and visual events were left as-is. The decoder reads a user-selected replay and writes versioned JSON locally. It uses no Steam credentials, Steam API, Game Coordinator connection or OpenDota during parsing.

## Existing Lobby Legends flow

The repository was on `main` with a clean worktree at the start. The review covered the Next.js package and project docs, the Add Match form and OpenDota preview, the TypeScript match/player models and hero catalog, and the Supabase migrations and store for `league_snapshot` and `save_match`. The website maps the existing `dotaAccountId` to a Steam32 account ID stored as a decimal string. Replay JSON uses that same identity alongside the existing `radiant` and `dire` team names and numeric hero IDs. Any later integration should preview and review the normalized JSON before saving with the existing match flow.

## Decoder candidates

| Candidate | Windows and input | Metadata, stats, and integration | License and maintenance |
| --- | --- | --- | --- |
| Clarity 5.0.1 | Java 21+, offline Source 2 `.dem`. The CLI handles Bzip2. | Replay footer, packet summaries and entity snapshots through documented Java APIs. A small field allowlist feeds Lobby Legends JSON. | BSD-style. The 5.0.1 changelog documents a Source 2 entity-filter fix. |
| OpenDota parser | Can run locally on Windows with Java. Its documented interface is HTTP with a replay body. | Clarity-based event output as line-delimited JSON. Running it adds an HTTP service and requires aggregation for this workflow. | MIT. Its upstream source tracks Clarity updates. |
| Dotabuff Manta | Go library for offline Source 2 input streams. A separate application must open or decompress the replay. | Low-level packet and entity callbacks. A standalone user interface and normalized statistics would have to be built on top. | MIT. Current upstream source is available with generated replay message definitions. |
| Resolut1onEDL Go parser | Go 1.24 build and release binaries. Its source includes a Bzip2 input path. | Already outputs structured match, player and event JSON using a patched Manta fork. | Public source and versioned releases were available. A license for the standalone project could not be verified, so no code or binaries from it are used. |

Clarity was selected for its upstream Source 2 support, the documented scoreboard entity workflow and a verifiable published dependency. Comparative parse time and peak memory were unavailable without a shared replay benchmark. Clarity can read footer metadata directly, and the adapter filters entity decoding to the four classes used for the scoreboard. [Clarity](https://github.com/skadistats/clarity) · [Clarity examples](https://github.com/skadistats/clarity-examples) · [OpenDota parser](https://github.com/odota/parser) · [Manta](https://github.com/dotabuff/manta) · [Standalone Go parser](https://github.com/Resolut1onEDL/dota-replay-parser)

The Maven build pins Clarity 5.0.1, clarity-protobuf 7.0 and Gson 2.13.2. It overrides Clarity's older snappy-java dependency with 1.1.10.12 after reviewing the advisories for older releases. This was a source and advisory review. The dependency review used upstream sources and published advisories. [Clarity POM](https://central.sonatype.com/artifact/com.skadistats/clarity/5.0.1) · [Snappy 1.1.10.12](https://central.sonatype.com/artifact/org.xerial.snappy/snappy-java/1.1.10.12) · [CVE-2026-108106](https://security-tracker.debian.org/tracker/CVE-2026-108106) · [CVE-2026-108104](https://security-tracker.debian.org/tracker/CVE-2026-108104)

## Files

| File | Purpose |
| --- | --- |
| `tools/dota-replay-parser/README.md` | Exact Windows JDK, Python, Maven, build, discovery, parse and validation commands |
| `tools/dota-replay-parser/pom.xml` | Pinned Java dependencies and local build |
| `tools/dota-replay-parser/src/main/java/local/lobbylegends/ReplayDecoder.java` | Clarity footer, embedded summary and filtered postgame entity extraction |
| `tools/dota-replay-parser/parse_replay.py` | CLI, input staging, time and output limits, normalization, summary and JSON write |
| `tools/dota-replay-parser/match.schema.json` | Version 1 output format |
| `tools/dota-replay-parser/test_parse_replay.py` | Synthetic tests for the CLI, process boundary and normalized data |
| `tools/dota-replay-parser/.gitignore` | Keeps replays, default output and build artifacts out of Git |

The tool supports local `.dem` and `.dem.bz2`. The [parser README](tools/dota-replay-parser/README.md) lists the exact installation commands, field sources, pause handling, normalization rules, limits and unavailable stats. The standalone schema protects Steam64 and Match ID precision and keeps confirmed replay values separate from calculated rates. Roles remain unavailable and the current parser cannot establish a player's ranked position from a replay.

## Verification

| Check | Result |
| --- | --- |
| Python syntax, CLI help and Steam library discovery | Passed. Local discovery found the Steam library on `D:\SteamLibrary`. |
| Offline tests | 14 passed, including a sanitized fixture with 130 ranked scoreboard values, ranked draft order, Captains Mode sequence, Bex & Bogg, and unknown future heroes. |
| JSON Schema | Passed against the synthetic normalized output using the existing Ajv installation. A numeric match ID was rejected. |
| Offline CLI orchestration | Passed with a synthetic local decoder subprocess. |
| Java build and Clarity replay decoding | Passed with Java 25.0.2, Python 3.13.3, Maven 3.10.3 and Clarity 5.0.1. The user ran `mvn -C package`. The sandbox rebuild used the cached dependencies and the lock-free Maven flag in the README. |
| Ranked match 9146505303 | Radiant 46–28, 2,052 seconds, ten players. The user's manual comparison matched 130/130 scoreboard values. All 130 remained identical when reparsed and compared to the original JSON. The retests took 1.4–2.0 seconds and reported `SUCCESS`. |
| Private 5v5 Captains Mode lobby | Pending real replay validation. |

## Ranked replay findings

- The local catalog had 127 entries. Comparing its IDs to the current OpenDota catalog identified only ID 150 as missing. The parser-only override adds Bex & Bogg without modifying the website catalog. [Valve release](https://www.dota2.com/newsentry/689775938650508005) · [OpenDota catalog](https://github.com/odota/dotaconstants/blob/master/build/heroes.json)
- The draft array uses side IDs 0/1. The ranked summary array itself was out of pick order. The explicit player pick numbers reproduced all ten official picks, from Dark Willow first to Leshrac tenth. Six ban records were present. Their recorded sides are retained and ranked ban order and timestamps are unavailable. Captains Mode uses source sequence with fixture coverage. [Valve message definitions](https://github.com/SteamTracking/Protobufs/blob/master/dota2/dota_gcmessages_common.proto)
- The second export includes pre- and post-reduction hero damage received, aggregate reduction percentage, gold lost on death, bounty runes, outposts, observer and sentry placements, total wards destroyed, camps stacked, ward purchases and support gold spent. The new counters were extracted from the ranked replay. The 130-scoreboard-value validation covers the original 13 fields per player. The legacy `towerDamage` exactly matched Building Damage for the ten players. [Team-player entity fields](https://s2v.app/SchemaExplorer/dota2/client/DataTeamPlayer_t)
- Per-type ward destruction would require attributing ward deaths to a player and distinguishing observer and sentry entities. Validated buyback counts and per-item support purchases would require joining the corresponding replay events to player identity and checking event coverage. These are unavailable in the current normalized output. The existing combined ward kills and ward purchase counters are direct entity values. [OpenDota event parser](https://github.com/odota/parser)
- All ten ranked player summaries had zero lane selection flags. No confirmed role was recovered. A future confidence-based estimate would need early lane activity and farm, economy and support measures, and labeled matches for validation. Confirmed and inferred positions remain separate and unset.

## Local next steps

Rebuild and rerun the same ranked replay using the [Windows setup and retest commands](tools/dota-replay-parser/README.md).

```powershell
Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git\tools\dota-replay-parser'
& 'D:\Tools\apache-maven-3.10.3\bin\mvn.cmd' -C package
if ($LASTEXITCODE -ne 0) { throw 'Decoder build failed.' }
python -m unittest -v
$Replay = 'D:\SteamLibrary\steamapps\common\dota 2 beta\game\dota\replays\9146505303.dem'
python .\parse_replay.py "$Replay" --output-dir .\output\retest
```

For the private lobby, compare the original scoreboard fields and the new support counters. Check the interleaved pick and ban sequence and recorded team for each event.
