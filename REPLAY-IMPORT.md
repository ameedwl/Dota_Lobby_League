# Lobby Legends | Replay import

Phase 2 connects the existing Windows parser to Add Match, match details and Legend Dossier. The site reads one local JSON export in the administrator's browser. Only Save or Confirm sends data to Supabase. No replay binary reaches Vercel or Supabase. No Steam credentials, external match API, folder watcher or rating calculation are involved.

## Prepare the database

Use a separate development Supabase project for a first end-to-end trial. A local Next.js server still writes to whichever project its environment variables point to. For an offline test without a hosted database, use the automated checks below.

1. On a new test project, apply the SQL files in `supabase/migrations` in filename order. Follow the README for creating the administrator. Use existing players or create ten development profiles.
2. On an existing league, check the project and applied migrations first. Take a backup before making production changes. If the last applied migration is the birthday reroll, follow `LIVING-UNIVERSES.md` to verify TC.Cenky and apply `202612180001_living_universes.sql` once. Skip any already applied files.
3. After Living Universes, run the entire `supabase/migrations/202612190001_replay_import.sql` once in Supabase SQL Editor as the project owner. The file has a transaction and reloads the API schema. No seed, reset, promotion or reward grant is part of this migration.
4. Verify the deployment target with these read-only checks. Expect an import function, the replay table, and no change to existing match counts from the migration.

```sql
select to_regclass('public.match_replays') as replay_table,
       to_regprocedure('public.import_replay(uuid,jsonb,jsonb,boolean,timestamptz,boolean,boolean,uuid,uuid,text)') as replay_rpc;
select count(*) as matches, count(*) filter (where replay_imported) as imported
from public.matches;
select player_id from public.player_universes where persona;
```

The public snapshot includes numeric details and confirmed positions automatically. A separate indexed read loads items, sources and the draft on the match page. The administrator RPC validates the pinned v1 schema and roster again in PostgreSQL. It stores the result, individual stats, draft and confirmed links in one transaction. The private account map prevents reassignment on repeat imports without publishing unlinked account IDs. A permanent link updates the existing public profile.

## Parse on Windows

The decoder was already built on this PC. For a fresh clone or after Java changes, run this first with JDK 21 or newer and Maven installed.

```powershell
Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git\tools\dota-replay-parser'
& 'D:\Tools\apache-maven-3.10.3\bin\mvn.cmd' -C package
if ($LASTEXITCODE -ne 0) { throw 'Decoder build failed.' }
python -m unittest -v
```

For the private lobby, run the following after downloading the replay in Dota.

```powershell
Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git\tools\dota-replay-parser'
$Replay = 'D:\SteamLibrary\steamapps\common\dota 2 beta\game\dota\replays\9073626519.dem'
python .\parse_replay.py "$Replay" --output-dir .\output\support-check
if ($LASTEXITCODE -ne 0) { throw 'Check the parser output.' }
Get-Item .\output\support-check\match-9073626519.json
```

Use the actual filename including `.dem.bz2` for a compressed replay. Change the number for other matches. The existing parser README covers setup and troubleshooting. The JSON contains personal account identifiers. Keep it local and outside Git.

## Refresh older imports

Rebuild the decoder after Java changes and parse the original replay again. For a match already in the league, open **Add Match > Replay Import**, upload the new JSON and select **Enrich Existing Match**. Confirm the correct match and player mappings before saving. The existing v1 schema and replay migration accept these counters. There is no additional migration for wards or buybacks.

Expand a player on the match scoreboard to see individual numbers. On the player's **Performance** tab choose **All matches** to include older games. **Support** shows ward placements, purchases and destruction. **Combat** shows buybacks. Averages use games with a recorded value for each field. Missing fields from earlier files stay unavailable until a verified import supplies them.

See [SUPPORT-VALIDATION.md](tools/dota-replay-parser/SUPPORT-VALIDATION.md) for results and evidence.

## Review a new match

1. Start the app and log in as the league administrator. Go to **Add Match → Replay Import**. Browse or drop `match-9073626519.json`. Only one JSON file up to 256 KB is accepted. Cancel discards the preview. Replacing a file starts a fresh preview.
2. Verify **Dire victory, 36–44, 66:38**, ten players, ten picks and fourteen bans. Check the local start time, warnings and per-player available and missing values.
3. Check each account match. Manually select an existing profile for an unmatched account. Only tick the permanent link when you know that ID belongs to the chosen player. If an ID already belongs to a different profile, resolve the identity on the Players page first. No profile is created by importing.
4. If the battle already exists, enrich it using the next section. Otherwise choose **Create New Match**. Assign positions only when known. MVP is optional and limited to the winning team. Runner-up MVP is optional and limited to the losing team.
5. Add public notes and any screenshots. Choose **Save replay match** once. Screenshots use the existing Storage workflow after the match transaction commits. A failure there leaves the match saved. Open it and add only the missing screenshots. The limit is three JPEG, PNG or WebP images per match, up to 10 MB each.
6. Review the scoreboard and open any player's dossier. Use **Edit match** to change positions or notes. The imported Dota ID, teams and player identities stay attached to the recorded statistics.

## Enrich a historical match

A matching Dota ID disables creation and selects the saved match. For a match originally entered without an ID, choose **Enrich Existing Match**, select the original date and record, and compare the teams. A matching roster and winner within 24 hours also produce a suggestion. Similar rosters can play more than once, so check the date, duration and score yourself.

- Identity, team, winner, nonempty score, Dota ID and known hero conflicts block the save. Check the source or correct a genuine manual-entry mistake separately. A historical MVP that violates the league's current validation rules also blocks enrichment. Awards are never silently cleared.
- Verify any date difference. Confirmation keeps the saved time and match ordering. A supplied replay duration replaces a rounded duration. Review displayed statistic changes and positions, then tick the confirmation and choose **Confirm enrichment**. If the saved revision changes during review, reselect it.
- Enrichment updates one match in place. It preserves its internal ID, awards, original notes, screenshots, themes, results and reward history. The insert-only reward trigger runs only for new matches. Missing values do not erase previously recorded numbers. Existing bans are kept and new nonconflicting bans are added.
- A repeat import upserts the same player rows. The match page shows the saved roster and the original replay draft separately. Edit positions independently after saving if needed.

## Statistics and limits

Only a v1 export with ten non-bot participants, five per team, a winner and a start time can enter the league. Partial exports are accepted when these requirements hold. Unknown heroes need a catalog update. Partial hero assignments remain available in replay details while the league's all-ten-heroes rule controls hero history and universe evolution. Bex & Bogg (150) uses the existing Brass Caldera realm. Existing hero mappings, evolution thresholds and the permanent knight binding are unchanged.

Each metric uses its own count of recorded matches. Zero is a valid observation. Missing measurements stay unavailable. Per-match KDA is `(kills + assists) / max(1, deaths)` for complete rows. Average KDA is the arithmetic mean of those values. Overall KDA divides the sum of kills and assists by total deaths with the same minimum divisor of one. Kill participation is `100 × (kills + assists) / team score` only with both player values and a positive team score. The dossier recalculates these from current saved data. The separate parser calculations retain their source context.

Item slots use numeric IDs. An unavailable item slot displays a dash. The updated decoder recovered both ward types placed and destroyed and successful buybacks in both test replays. A per-item support purchase breakdown remains unavailable. Draft order labels use the recorded pick or ban order. A missing order has no invented number. Positions default to unassigned. Public match statistics and notes are readable by everyone. Only the league administrator can import.

## Local verification

From a clean checkout, install dependencies with `npm ci`. Stop any local dev server using the same build directory before running the production build. The existing Next font setup may require access to Google Fonts for an uncached build.

```powershell
Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git'
npm run typecheck
npm run lint
npm test
npm run test:database
npm run test:forms
npm run test:rewards
npm run test:birthday
npm run test:tribute
npm run build
```

The database suite creates an ephemeral PGlite database, simulates Supabase Auth and Storage policies, and never connects to the league. Tests prefer the updated exports in `tools/dota-replay-parser/output/support-check` and also cover earlier exports in `tools/dota-replay-parser/output/private-test` and `output/retest` if present. A clean checkout uses a synthetic fixture and skips unavailable private files. To try the web app locally with a separate test project, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for that project in an untracked development environment, run `npm run dev` and open `http://localhost:3000/add-match`.

### Results on this PC

- Typecheck and lint passed. Vitest and the portable runner each passed 102 tests with local replay files present. The parser passed 20 Python tests.
- 188 database checks passed. The updated private export preserves the earlier player values and adds verified ward destruction by type and buybacks. All 130 saved ranked scoreboard values matched the checked-in reference. Both current and earlier partial ranked exports passed browser-side validation.
- React form, reward, birthday and tribute suites passed. Coverage includes review without saving, replacing a file, poll and focus refresh, failed save, position editing, account linking, duplicate prevention, screenshots, hero evolution and the permanent knight.
- The first build in the active workspace failed during page collection with an incomplete route manifest. An isolated build of the same sources with the cached project fonts passed and generated all 12 static pages. The environment could not fetch Google Fonts. Verification used simulated UI and database sessions. There was no live Supabase write or deployment.

## Files and publishing

| Area | Changed files |
| --- | --- |
| Dependencies and schema checks | `package.json`, `package-lock.json`, `src/lib/replay.ts`, `src/lib/replay-display.ts` |
| Data and identity | `src/lib/types.ts`, `src/lib/backend.ts`, `src/lib/store.tsx`, `src/lib/hero-catalog.json`, `src/lib/universes.ts` |
| Import and edit | `src/components/match-form.tsx`, `src/components/replay-import.tsx`, `src/app/globals.css` |
| Details and match cards | `src/components/replay-scoreboard.tsx`, `src/app/matches/[id]/page.tsx`, `src/components/ui.tsx` |
| Profiles | `src/lib/dossier.ts`, `src/components/dossier/performance.tsx`, `src/components/dossier/career.tsx` |
| Database | `supabase/migrations/202612190001_replay_import.sql` |
| Tests | `src/lib/replay.test.ts`, `scripts/fixtures/replay.json`, `scripts/test-replay-database.mjs`, `scripts/test-database.mjs`, `scripts/test-heroes-database.mjs`, `scripts/test-form-drafts.cjs`, `scripts/test-portable.cjs` |
| Guide | `REPLAY-IMPORT.md` |

The repository already contained uncommitted parser, dossier, artwork and Living Universes changes. The website imports the parser schema at build time. Review those dependencies alongside Phase 2 before publishing. The commands below assume you want the listed prerequisites in the same review branch. Inspect the staged diff and remove any unrelated files from staging before committing. Check the Vercel Git integration before pushing, since a branch push may trigger a preview deployment.

```powershell
Set-Location 'C:\Users\ameed\Documents\Dota_Lobby_League_Git'
git status --short
git switch -c feature/replay-import
git add -- package.json package-lock.json REPLAY-IMPORT.md DOTA-REPLAY-PARSER.md LIVING-UNIVERSES.md
git add -- tools/dota-replay-parser public/dossier src/lib src/components src/app scripts
git add -- supabase/migrations/202612180001_living_universes.sql supabase/migrations/202612190001_replay_import.sql
git diff --cached --check
git diff --cached --stat
git diff --cached --name-only
git diff --cached
```

Confirm there are no environment files, real match exports, replay binaries, build artifacts or credentials staged. After review, publish only when ready.

```powershell
git commit -m "Integrate admin replay imports, historical enrichment and dossier statistics"
git push -u origin feature/replay-import
```

Review the branch and test against a development database. Apply the reviewed migration to the intended database before enabling imports on the production website. No production migration or Git push is part of the local tests.
