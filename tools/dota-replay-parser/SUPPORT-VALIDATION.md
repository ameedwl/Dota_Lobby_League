# Replay ward and buyback validation

Both files yielded all five requested counters for all 20 players. The tables show values checked against the replay. Neither match has an independent in-client comparison for these five columns. The ranked screenshots end at Pick and the available private screenshot shows the draft. The earlier 130 ranked scoreboard values still match the saved official reference.

## Where the data stopped

| Stage | Finding |
| --- | --- |
| Clarity | The match summary lacks the five fields. Team scoreboard entities already supplied placement by type, aggregate purchases and total ward kills. The decoder did not track kill types or successful buybacks. Neither file supplied a usable standalone match metadata message or ordinary game events for these statistics. |
| Python | The normalizer accepted all five fields but had no inputs for three. The old CLI summary omitted optional counters, including recorded placements. The new CLI shows counts by hero. |
| JSON | The early ranked file predates the ward counters. The later ranked and private exports contained both placements, purchases and combined destruction. Their two destruction splits and buybacks were null. The new exports populate the existing nullable v1 keys. |
| Import | The v1 validator and match scoreboard already handle these fields. Expand a player for the breakdown. |
| Supabase | The existing replay RPC stores the counters in `match_players.details`. The snapshot returns them. Both files passed the local PostgreSQL test using the repository migrations. Re-enriching with missing fields preserved the earlier values. The live read timed out, so production rows are unverified. |
| Player profile | **Performance > All matches** includes older games. **Support** shows ward metrics and **Combat** shows buybacks. Each average includes only known samples. A missing sample and a recorded zero have different meanings. |

## How to interpret the numbers

- **Placed** comes from `m_iObserverWardsPlaced` and `m_iSentryWardsPlaced` in the postgame team data. `m_iWardsPurchased` is a separate, aggregate game counter. The parser never converts purchases into placements. A separate diagnostic pass matched 76 ranked and 131 private increments to ward entity creation by tick, type and owner. The raw owner code equaled twice the player resource index in these two files. Production extraction does not depend on that encoding.
- **Destroyed** uses the team slot credited by `m_iWardsDestroyed`. Each increase must match one enemy ward death on the same tick, with the same attacking team and the player's hero. Combat-log target names distinguish observers and sentries. A duplicate message cannot add a second credit. All 28 ranked and 61 private player credits reconciled with the postgame totals. One ranked and three private ward deaths to creeps were excluded. Expiration, allied denies and uncredited deaths do not add player kills.
- **Buybacks** require `DOTA_COMBATLOG_BUYBACK` and an advancing `m_flLastBuybackTime` for the same resource index, tick and game timestamp. The last value must match the postgame entity. Orders and notifications cannot increment the count. A separate check found 3 ranked and 19 private matching cooldown changes in `m_flBuybackCooldownTime`.
- **Unknowns** remain `null`. Event reconstruction requires a matched roster entry and ordered pregame, live and postgame states. Missing baselines for positive credits, skipped increments, ambiguous killers or conflicting totals leave the split unknown while preserving the combined count. An explicit combined zero proves both splits if no prior credit contradicts it. A zero buyback count requires an observed zero baseline, unchanged final zero and no unmatched buyback events. The itemized support purchase list remains unavailable.
- **Compatibility** stays at schema v1. The `scoreboard_entity` source covers both final counters and entity changes corroborated by combat events. Raw events stay local. No reward, leaderboard or schema change is required.

## Ranked 9146505303

| Team | Hero | Observers placed | Sentries placed | Observers destroyed | Sentries destroyed | Buybacks | Ward purchases |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Radiant | Dazzle | 4 | 2 | 0 | 0 | 0 | 8 |
| Radiant | Drow Ranger | 0 | 0 | 0 | 1 | 0 | 0 |
| Radiant | Dark Willow | 9 | 12 | 4 | 4 | 0 | 44 |
| Radiant | Axe | 1 | 0 | 0 | 0 | 0 | 1 |
| Radiant | Puck | 1 | 2 | 0 | 3 | 0 | 5 |
| Dire | Bex & Bogg | 0 | 0 | 0 | 0 | 1 | 0 |
| Dire | Lich | 6 | 13 | 2 | 3 | 1 | 32 |
| Dire | Rubick | 9 | 16 | 2 | 7 | 1 | 41 |
| Dire | Phantom Assassin | 0 | 0 | 0 | 0 | 0 | 0 |
| Dire | Leshrac | 1 | 0 | 1 | 1 | 0 | 1 |
| **Total** | | 31 | 45 | 9 | 19 | 3 | 132 |

## Private lobby 9073626519

| Team | Hero | Observers placed | Sentries placed | Observers destroyed | Sentries destroyed | Buybacks | Ward purchases |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Radiant | Rubick | 13 | 17 | 0 | 2 | 3 | 48 |
| Radiant | Axe | 0 | 0 | 0 | 0 | 2 | 0 |
| Radiant | Slark | 0 | 11 | 8 | 7 | 3 | 24 |
| Radiant | Bane | 14 | 11 | 4 | 7 | 3 | 34 |
| Radiant | Ember Spirit | 1 | 0 | 0 | 0 | 3 | 1 |
| Dire | Pudge | 13 | 18 | 1 | 2 | 3 | 49 |
| Dire | Disruptor | 11 | 18 | 11 | 13 | 1 | 53 |
| Dire | Earthshaker | 2 | 2 | 1 | 0 | 1 | 6 |
| Dire | Phantom Assassin | 0 | 0 | 1 | 1 | 0 | 0 |
| Dire | Brewmaster | 0 | 0 | 1 | 2 | 0 | 0 |
| **Total** | | 54 | 77 | 27 | 34 | 19 | 215 |

## Reproduce the export and integration checks

From the repository root in PowerShell, with the JDK and Maven configured, run the following. The two replay files and generated JSON stay outside Git.

```powershell
Push-Location .\tools\dota-replay-parser
try {
  & 'D:\Tools\apache-maven-3.10.3\bin\mvn.cmd' -C package
  if ($LASTEXITCODE) { throw 'Decoder build failed' }
  python -m unittest -v
  if ($LASTEXITCODE) { throw 'Parser tests failed' }
  $folder = 'D:\SteamLibrary\steamapps\common\dota 2 beta\game\dota\replays'
  foreach ($id in '9146505303','9073626519') {
    python .\parse_replay.py "$folder\$id.dem" --output-dir .\output\support-check
    if ($LASTEXITCODE) { throw "Parse failed for $id" }
  }
} finally {
  Pop-Location
}
npm test
npm run test:database
npm run test:forms
```

The tests use the local exports when present. They check totals, individual player fields, profile samples, rendered values and preservation of existing data. The separate entity creation and cooldown checks above were performed during the investigation. They are outside the routine parser run.

For an existing league entry, upload the matching file from `output/support-check` via **Add Match > Replay Import > Enrich Existing Match**. Check the match ID and player mappings before saving. Older imports do not change automatically.
