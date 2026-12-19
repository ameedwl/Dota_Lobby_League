# Lobby Legends replay parser

Parse one Dota 2 Source 2 replay from disk and export normalized match and player statistics. The CLI accepts `.dem` and Bzip2-compressed `.dem.bz2`. After the one-time build, parsing runs offline with the local Clarity 5.0.1 decoder.

## Windows setup

Run these commands in your regular PowerShell. This workspace already has Java 25 and Python 3.13. Check your own terminal first.

```powershell
java -version
javac -version
python --version
```

If needed, install a 64-bit JDK 21 or later and Python 3.10 or later. Open a new PowerShell after installing.

```powershell
winget install --exact --id EclipseAdoptium.Temurin.21.JDK --source winget
winget install --exact --id Python.Python.3.13 --source winget
```

If you already have Maven, use `mvn -version` and `mvn -C package` in the parser directory. Otherwise, the following downloads a pinned Apache Maven ZIP and its checksum, extracts it under your Windows user account, and builds the decoder. The Maven build downloads the pinned dependencies from Central and requires Internet access.

```powershell
$MavenVersion = '3.9.16'
$MavenRoot = Join-Path $env:LOCALAPPDATA 'LobbyLegendsTools'
$MavenBase = "https://archive.apache.org/dist/maven/maven-3/$MavenVersion/binaries"
$MavenZip = Join-Path $MavenRoot "apache-maven-$MavenVersion-bin.zip"

New-Item -ItemType Directory -Force -Path $MavenRoot | Out-Null
Invoke-WebRequest "$MavenBase/apache-maven-$MavenVersion-bin.zip" -OutFile $MavenZip -ErrorAction Stop
Invoke-WebRequest "$MavenBase/apache-maven-$MavenVersion-bin.zip.sha512" -OutFile "$MavenZip.sha512" -ErrorAction Stop
$ExpectedMavenHash = ((Get-Content -Raw -LiteralPath "$MavenZip.sha512").Trim() -split '\s+')[0]
if ((Get-FileHash -LiteralPath $MavenZip -Algorithm SHA512).Hash -ne $ExpectedMavenHash) {
    throw 'Maven ZIP did not match the Apache SHA-512 checksum.'
}
Expand-Archive -LiteralPath $MavenZip -DestinationPath $MavenRoot -Force -ErrorAction Stop
$LeagueMaven = Join-Path $MavenRoot "apache-maven-$MavenVersion\bin\mvn.cmd"

Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git\tools\dota-replay-parser'
& $LeagueMaven -version
if ($LASTEXITCODE -ne 0) { throw 'Maven could not start. Check the JDK.' }
& $LeagueMaven -C package
if ($LASTEXITCODE -ne 0) { throw 'Decoder build failed. Check the Maven output above.' }
```

The build writes the decoder JAR and libraries to `target/`. Clarity is launched directly with Java during parsing. Maven is only needed for building. Apache documents Java selection through `JAVA_HOME` or `PATH`. [Maven installation](https://maven.apache.org/install) · [Apache downloads](https://maven.apache.org/download.cgi) · [Temurin installation](https://adoptium.net/installation)

## Download and parse your first ranked replay

1. In Dota 2, open the finished ranked match in your match history. Record its Match ID and select **Download Replay** on the match page. Wait for the download to finish.
2. List registered Steam replay folders from PowerShell. You can also use Steam Library → Dota 2 → Manage → Browse local files, then open `game\dota\replays`.

   ```powershell
   Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git\tools\dota-replay-parser'
   python .\parse_replay.py --find-replays
   ```

3. Replace the placeholder filename with the one Dota saved. Quotes support spaces and the folder can be on any local drive.

   ```powershell
   $Replay = 'D:\SteamLibrary\steamapps\common\dota 2 beta\game\dota\replays\YOUR_MATCH_ID.dem'
   python .\parse_replay.py "$Replay" --output-dir .\output
   ```

   For a compressed replay, use its `.dem.bz2` path with the same command. `--output-dir` is optional. The default is the parser folder's `output\`.

The console prints teams, K/D/A, GPM, XPM, missing fields and elapsed time. The JSON file is named `match-<id>.json`. Re-running a successful or partial extraction for the same Match ID and directory replaces that JSON atomically. Failed runs create no new match JSON.

## What the JSON means

`match.schema.json` defines version 1. Match ID, SteamID64 and Dota Account IDs are decimal strings. The account ID uses the same Steam32 value as Lobby Legends' existing Dota Account ID field. Human SteamID64 values are derived from valid Steam32 IDs, and absent, reserved or anonymous values remain null. Bot flags come from explicit replay information where available. Some legacy or incomplete roster layouts may leave a participant's bot status unresolved.

| Data | Source and availability |
| --- | --- |
| Match ID, winner, game mode and players | Replay footer or matching embedded match summary. |
| Game build and patch version | Numeric replay header metadata, when present. A build number may be available without a human-readable patch name. |
| Lobby type and participant count | Embedded summary, or game rules for lobby type. A complete recognized roster can supply the human count. |
| Match duration | Embedded summary duration if present. Otherwise the in-game start-to-end clock, using the postgame snapshot and a pause-adjusted 30 Hz server clock only if needed. It uses the in-game start marker, not the file's playback duration. This fallback still needs real-replay comparison. |
| Match start time and team scores | Embedded summary where populated. The parser leaves these null if the replay doesn't provide those values through this decoder. |
| Heroes, K/D/A, level, last hits, denies, net worth, damage | The embedded summary takes precedence. The postgame scoreboard can supply missing fields for an unambiguous account and team match. Its damage counters are rounded to whole points. A local hero catalog resolves display names. |
| GPM, XPM, gold and XP | Summary rates where available. With replay-earned totals and a usable duration, fallback rates are rounded and tagged `calculated_rate`. These can differ from client rates. |
| Healing, inventory, backpack, neutral item, seconds dead | Embedded summary only. An inventory slot with ID zero was explicitly empty. Null indicates the slot value was unavailable. |
| Raw hero damage received, hero damage after reduction, and reduction percentage | Sum the embedded physical, magical and pure damage buckets. Percentage is `100 * (raw - after) / raw`. Incomplete buckets or a zero denominator leave the corresponding value null. The percentage measures the match's aggregate damage, and can be negative under amplification. |
| Gold lost on death, bounty runes and outposts | Direct counters from the embedded match summary. |
| Observer and sentry placements, combined wards destroyed, camps stacked, ward purchases and support gold spent | Postgame team-player entity counters, joined by account and side. Purchases are a separate aggregate. The per-item purchase list remains unavailable. |
| Observer and sentry wards destroyed | Match each credited increment to an enemy ward death of known type on the same tick. Both counts must reconcile with the player's final total. |
| Buybacks | Require a completed buyback event and a matching change in the player's last buyback time. Repeated messages count once. |
| Derived stats | KDA uses `(kills + assists) / max(deaths, 1)`. Kill participation is a fraction of reported team kills. Per-minute combat and last-hit rates use normalized game duration. Missing inputs and zero denominators return null. |

The legacy `towerDamage` key still carries Valve's `tower_damage` value. It matched the client’s **Building Damage** column for all ten ranked players. The fixture validates that correspondence and preserves the existing JSON key.

The shared Lobby Legends catalog and parser-only override are read from disk. The override supplies Bex & Bogg (150, `npc_dota_hero_bex`). Unknown future heroes keep their observed ID and internal name, with a null display name.

### Draft and diagnostics

The embedded ranked draft uses `0` for Radiant and `1` for Dire. The scoreboard uses `2` and `3`. Ranked picks are ordered by the player summary's explicit one-based `hero_pick_order`. Ranked ban records carry Valve's recorded side, which does not establish who initiated the ban. Ranked ban order and all draft timestamps remain null. For Captains Mode the decoder keeps Valve's combined draft record sequence and numbers picks and bans within it when all rows decode. This branch was also checked against the 24 draft entries in private lobby `9073626519`.

`diagnostics` reports core scoreboard coverage, unknown hero IDs, optional fields missing for any player, and draft availability separately. Missing optional counters alone allow `SUCCESS`. `PARTIAL` means a warning affected the core, catalog, or draft, and still writes a JSON file. A corrupt input, conflicting match IDs or winners, missing Match ID, or absent completion evidence exits with a nonzero status. Explicit zeroes survive normalization.

### Role detection

The ranked replay exposed `lane_selection_flags` as zero for all ten players. No confirmed role assignment was verified. Both `position` and `inferredPosition` remain null. A future inference should combine early lane occupancy, lane farm and early economy with ward and support activity, and validate against known roles by team and mode. Swaps, roaming and shared lanes require the inference to abstain when evidence conflicts.

## Verify the ranked replay

Compare the JSON with the in-client scoreboard first. Check Match ID, winner, duration and both scores. Then compare each player's account ID, hero, K/D/A, last hits, denies, GPM, XPM, healing and damage where present. Compare recorded picks and bans if the match mode used a draft. Use public OpenDota data as a second reference if that ranked match is available there. Keep a list of any differences, including nulls and derived-rate discrepancies. The parser never fills missing replay statistics using OpenDota.

The ranked match `9146505303` was validated on Java 25.0.2, Python 3.13.3, Maven 3.10.3 and Clarity 5.0.1. All 130 checked numerical player statistics matched the Dota scoreboard and stayed unchanged on the rerun. See [SUPPORT-VALIDATION.md](SUPPORT-VALIDATION.md) for both real replays, per-player results, the v1 source labels and the limits of the client screenshot comparison.

```powershell
Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git\tools\dota-replay-parser'
& 'D:\Tools\apache-maven-3.10.3\bin\mvn.cmd' -C package
if ($LASTEXITCODE -ne 0) { throw 'Decoder build failed.' }
python -m unittest -v
$Replay = 'D:\SteamLibrary\steamapps\common\dota 2 beta\game\dota\replays\9146505303.dem'
python .\parse_replay.py "$Replay" --output-dir .\output\retest
```

With dependencies already cached, the build can use `-o -C package`. If the restricted workspace denies Maven's cache lock, the verified sandbox command is `mvn '-Daether.syncContext.named.factory=noop' -o -C package`. Run that lock-free build on its own to avoid concurrent cache access.

## Errors and limits

- **Replay file does not exist** — Check the drive, full path and that Steam finished saving it.
- **Invalid replay header or decompression error** — Confirm that this is a completed Dota 2 Source 2 replay.
- **Decoder is missing or Clarity failed** — Check `java -version`, `javac -version` and the Maven build result. If the build worked and other replays parse, record the failing match ID and game build.
- **Partial result** — Review the JSON warnings and null fields before using a match for any comparison.

The CLI stages a temporary copy of the selected replay, checks its Source 2 header, and reads or decompresses it in chunks. Input and decoded replay size are limited to just under 2 GiB. Reading/decompression and the decoder each have a 300-second budget. The JVM has a 1 GiB heap cap and a 256 MiB direct-buffer setting. File mapping and native overhead can add to total process memory. The CLI also caps each decoder output stream and normalized JSON at 2 MiB. It launches Java with an argument list and exports an allowlist of replay fields. Local output can contain player names and public account identifiers.

Run the synthetic tests with `python -m unittest -v` from this directory. The schema test also uses Ajv if the website's development dependencies are installed.
