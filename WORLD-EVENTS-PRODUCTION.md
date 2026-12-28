# Lobby Legends · World Events production rollout

**28 December 2026 · Local release prepared. Production on hold for Ameed’s approval.**

Run from `C:\workspace\LobbyLegends-release` on `release/world-events`. The original development folder and old patches are not release sources. The target is the existing league project `rluedyfnuxpkauzzlmgb` and [dota-lobby-league.vercel.app](https://dota-lobby-league.vercel.app). The connected Supabase account showed a different project. All new results below are local. There is no verified current production backup, live preflight, hook, deployment of World Events or real Discord test yet.

**Order** — Verify source and build → confirm staff access → freeze writes → back up and prove recovery → check baseline → run one migration → verify data → activate staff hook → deploy → test Discord last. Stop at any failed check. Never enable Discord to debug an earlier phase.

## 1. Verify source and release build

[PR #3](https://github.com/ameedwl/Dota_Lobby_League/pull/3) merged at `493933b89c955836988d9eeec53f8c07055cb6d7`. The local merge `77dd8a7` includes that history and the World Events work at `cf7f519`. Its tree matched the previously tested checkout. Only the manifests changed in the merge. The lockfile matches main. The script differences in package.json are intentional. All twelve earlier migrations are intact.

The verified pre-sync Git bundle, working patch and package copies are in `C:\workspace\LobbyLegends-rollout-20261228`. To recover the earlier branch, clone `before-sync.bundle` with `git clone -b release/world-events` into a new directory, verify `cf7f519`, then use `git apply --check` and `git apply` on `before-sync.patch` there. This backup covers source only.

On a connected terminal, run the following before approval and again before publishing. If main advances, reconcile, review and rerun the tests first. Record the final reviewed release SHA. Stop on any command error.

```powershell
Set-Location C:\workspace\LobbyLegends-release
git fetch origin main
if ($LASTEXITCODE -or (git rev-parse origin/main) -ne '493933b89c955836988d9eeec53f8c07055cb6d7') { throw 'Recheck main' }
if ((git branch --show-current) -ne 'release/world-events' -or (git status --porcelain)) { throw 'Check release checkout' }
git merge-base --is-ancestor origin/main HEAD
if ($LASTEXITCODE) { throw 'Missing main history' }
git rev-parse HEAD
git rev-list --left-right --count origin/main...HEAD
git diff --name-status origin/main HEAD -- supabase/migrations
git diff --exit-code origin/main HEAD -- package-lock.json
if ($LASTEXITCODE) { throw 'Lockfile changed' }
if ((Get-FileHash .\supabase\migrations\202612260001_world_events.sql).Hash -ne '671ADBB85DF274B3D030336FBBF05A82F6AC3C2878293B1B9930B21EA5CE572C') { throw 'Migration changed' }
```

The left count must be 0. Expect one added migration, `202612260001_world_events.sql`. Confirm both Vercel Git integrations and deployment rules before a push. GitHub reported success for the [primary hotfix](https://vercel.com/dota-private-lobby/dota-lobby-league/9FK93nNS7mJDJ2hHCi6wX8vZErUn) and [peiy project](https://vercel.com/dota-private-lobby/dota-lobby-league-peiy/GdWqdVgsdhmVSgyH6VdeofgMhNQ6). Verify which deployment serves each domain immediately before rollout.

### Prepare the build without publishing

- Keep the current production client running. Confirm Vercel uses this repository root, Next.js, Node 22.x, the checked-in lockfile, `npm ci` and **`npm run build`** so postbuild runs. Confirm system environment variables are exposed or set `VERIFY_WORLD_RELEASE=1` in the release build. Check the production branch and auto-deploy rules before any push. The build guard pins the live project URL even in hosted previews. Disable automatic preview publication for this branch or restrict previews to trusted reviewers and prohibit writes. Use the separate loopback harness for simulated activity. The checked-in vercel.json disables Git deployments only for feature/manager-direct-edits. It does not disable automatic deployment of main or a release branch.
- Production needs `NEXT_PUBLIC_SUPABASE_URL=https://rluedyfnuxpkauzzlmgb.supabase.co` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` containing that project's legitimate public anon or publishable key. Validate the key's project privately. A publishable key's syntax alone cannot prove it belongs to this project. No service-role key, DB password, Discord client secret or bot token belongs in the frontend. This Discord flow requires no Discord secret in Vercel.
- Remove any `WORLD_BROWSER`, `WORLD_PREVIEW`, `WORLD_SMOKE`, local font mock, loopback values or preview NODE_PATH overrides from hosted settings. Verify a clean install and a clean release build with normal font access. Confirm the scan runs and reports the intended URL. The local preview directory is never an upload source.
- Include the complete event routes, login callback, components, database scripts, `public/veil`, `scripts/check-world-release.mjs` and existing `tools/dota-replay-parser/match.schema.json`. The replay schema is required by the client build. Keep the standalone reference, local test harness, screenshots, seed SQL, environment files and generated build directories outside the deployment. The preview's mock tokens exist only in a Playwright page interceptor. There is no runtime setting to accept them on Supabase. The guard and postbuild marker scan are additional checks, not substitutes for reviewing release contents.
- In a clean release worktree with the production public settings already provided securely, run these commands individually. Stop at the first failure. The test suite uses disposable in-memory data only.

```powershell
npm.cmd ci
npm.cmd audit
npm.cmd audit --omit=dev
npm.cmd run lint
npm.cmd run typecheck
npm.cmd test
npm.cmd run test:database
npm.cmd run test:forms
$env:VERIFY_WORLD_RELEASE='1'
npm.cmd run build
```

### Verification on the synchronized files

- Node 22.15.0 and Next 15.5.31 built 15 static pages using cached Google Fonts and production public settings. The postbuild check scanned 167 files. The prior full and production npm reports showed zero vulnerabilities on the identical lockfile. Refresh them before release and require zero known production findings. Review any new finding before proceeding.
- 202 database checks and the separate World Events suite passed. The rehearsal with the reviewed Studio trigger and private RLS flags returned 135 then 161 expected objects with no findings, matching preservation results and all six activation checks true.
- Simulated Discord viewer, staff OAuth collision, mixed or missing methods, password refresh, role promotion, RLS and 21 protected RPC checks passed. These use PGlite and simulated claims. Live token issuance and refresh remain unverified.
- 102 unit tests passed in this checkout. Optional private replay files were absent. TypeScript, lint, form drafts, manager direct editing, OpenDota, replay import, screenshots, rewards, birthday and tribute checks passed. A separate loopback build with matching application sources passed the desktop and mobile World Events workflow, local OAuth callback, champion and fallback screens, ambient output and water hover.

## 2. Read-only checks before scheduling maintenance

Use the [intended project's SQL Editor](https://supabase.com/dashboard/project/rluedyfnuxpkauzzlmgb/sql/new) as the database owner. Confirm the organization, project and production branch first. Open a new query for each check. Paste only the referenced SELECT, clear any selection and run the entire query. None of these three files creates or modifies database objects.

1. Run [world-events-production-before.sql](supabase/checks/world-events-production-before.sql). Expect 135 reference definitions, review_count 0 and an empty review object. If access must be delegated, only the single result row is needed. Keep private data, account identifiers and SQL editor credentials out of chat.
2. Run [world-events-preservation.sql](supabase/checks/world-events-preservation.sql). Keep this result private. Require exactly one Owner, the known manager count, zero staff with Discord identities and hook public schema usage 1. Capture it again in the final write freeze. Its data checksums are comparison aids, never backups.
3. Review Auth → Hooks for an existing Custom Access Token hook, confirm the feature is available, and check whether first-time social signups are allowed. Confirm the existing password login and access to password recovery for both staff types. Review exposed schemas, leaving private and auth unexposed. Check that staff login emails differ from the email of the Discord accounts that will play. An existing access-token hook must be integrated and retested before proceeding. Never silently replace it.
4. Compare the project's migration history and active definitions against the twelve historical files through [202612200001_manager_direct_edits.sql](https://github.com/ameedwl/Dota_Lobby_League/blob/6c3c799c6aff5475ea7f6d95b382ff4215fe472d/supabase/migrations/202612200001_manager_direct_edits.sql). The direct edits objects already match the reviewed export. Do not rerun that file. Manual SQL Editor installs may have no migration ledger entries. Do not replay a migration based only on an empty ledger. Check for unexpected triggers, grants, views, role changes and storage policies. The comparison covers relevant app functions, effective anon/authenticated permissions, relation columns, selected grants, RLS, public/private and Storage object policies, application triggers and Auth identity column types. It does not verify every database object, Auth setting, constraint, function owner or deployment variable.
5. Stop on any unexpected finding. Definition formatting, PostgreSQL versions, extension objects and hosted defaults can cause differences. Inspect each affected definition and effective privilege privately. Extra writable RPCs, permissive policies, a different role model, prior partial event objects, conflicting names or different reward/universe code require a new review. Do not normalize away differences or regenerate the expected catalog from production.

### What the single candidate changes

[202612260001_world_events.sql](supabase/migrations/202612260001_world_events.sql) follows Match Manager. No earlier migration changed. This is the only new migration to apply. The reviewed local file SHA-256 is `671ADBB85DF274B3D030336FBBF05A82F6AC3C2878293B1B9930B21EA5CE572C`. Check the file with `Get-FileHash .\supabase\migrations\202612260001_world_events.sql` in PowerShell. A line-ending conversion changes the byte digest. Compare any difference before execution.

- One transaction adds private link, request, event, registration, series, award and audit tables plus a public read-only exhibition ID table. It creates no sample users, events, matches or historical ratings. Existing tables receive no data backfill. New foreign keys intentionally protect referenced records from deletion.
- The transaction uses a five-second lock timeout and validates the save/import signatures and deferred reward trigger. It changes the shared staff helpers and adds a restrictive profile read policy. The legacy account-creation trigger inserts only viewer profiles. An additional trigger rejects staff promotion of Discord-linked profiles, including via the old Owner RPC. Revocation remains available.
- The app checks the verified user, then reads its own profile under RLS. The OpenDota endpoint also uses the caller's token and profile. SQL checks the current database role and signed authentication method evidence on privileged operations. A password method must be present and OAuth absent. Refresh alone, absent methods and mixed password/OAuth fail closed. New Discord actions require a viewer with an OAuth session and one non-email identity, Discord. The server resolves provider_id as text. Name, email, user metadata and submitted player IDs cannot authorize player registration.
- Supabase may associate a same-email OAuth identity with an existing Auth user. The proposed `public.world_staff_auth_guard` denies OAuth token issuance for existing staff, including refresh claims containing OAuth. The function is dormant until selected in Auth. Only the Auth service should execute it among application roles. The hook does not promise to prevent identity linking itself. Use separate emails for staff and player identities. Review current-password enforcement and secure email changes with the account owner. Avoid changing password or email policy during this release.
- The migration wraps the existing league snapshot and updates three function bodies using exact, single-occurrence substitutions for streaks, reward processing and universe calculations. A missing or repeated predicate aborts the transaction. Ranked games use the regular match path once. Exhibition flags are recorded during the original transaction before deferred processing. Older clients may include exhibition games in statistics. Keep exhibitions disabled operationally until all clients have the compatible release.

## 3. Create and prove a recovery point

**After approval for the maintenance window**, have a working Supabase dashboard session independent of website login. Record UTC, expected staff counts, current deployment IDs, redirects, hook and provider settings, project plan and restore options. Pause writes from staff, players, imports, automations and other clients. Coordinate a quiet window with no new logins or profile changes. Do not rely on hiding one page. If writes cannot be held, postpone. Keep Discord disabled.

1. Run [preservation](supabase/checks/world-events-preservation.sql) in the production SQL Editor as postgres. Export the complete result as `before.csv` in a new private, encrypted folder outside Git and cloud sync. Verify 24 rows, one Owner, the known number of managers, staff auth IDs equal to their sum, zero staff with Discord and hook schema usage 1. Do not share CSVs or secrets. Use the same SQL Editor role and timezone for both exports.
2. Open [Database backups](https://supabase.com/dashboard/project/rluedyfnuxpkauzzlmgb/database/backups). Record the latest successful backup, retention and available recovery interval. With PITR, wait for coverage through the frozen time and record the UTC timestamp. A daily backup older than the latest writes is insufficient by itself. Use the logical backup below if the frozen state is unavailable or the plan lacks a suitable restore option.
3. For a managed restore rehearsal, use **Restore to a New Project** if available and authorized. Check cost and capacity first. Inspect jobs, webhooks and external integrations before cloning, as copied jobs can start immediately. If isolation cannot be guaranteed, use an offline logical rehearsal. Never select an in-place restore to test a backup.
4. In Storage, download every original from `match-screenshots` and `profile-art` including nested folders. Preserve bucket names, paths and original bytes, plus any other buckets in use. Use Dashboard downloads or an approved read-only S3 client. Compare paths, sizes and counts with the inventory below. Save a SHA-256 manifest outside the media folder, verify it against a second protected copy and open sample screenshots and artwork. Database backups omit the file contents.
5. Run the following read-only inventory on source and isolated restore. Save results privately. Verify Auth IDs and identity mappings, bucket metadata and all original object paths. Keep recovery credentials separately in a password manager.

```sql
select count(*) as users_seen, md5(string_agg(id::text, ',' order by id)) as user_ids from auth.users;
select provider, count(*) as identities_seen,
  md5(string_agg(jsonb_build_array(user_id,provider_id)::text, ',' order by user_id,provider_id)) as mappings
from auth.identities group by provider order by provider;
select id, public, file_size_limit, allowed_mime_types from storage.buckets order by id;
select bucket_id, name, metadata->>'size' as bytes from storage.objects order by bucket_id,name;
```

Run each SELECT separately if the editor shows only the last result. Use complete exports, without a row limit. On the isolated restore, run the production before check and preservation query again. Compare that CSV with `before.csv` using the script in step 5. Verify the staff UUIDs, player profiles, latest match, replay, leaderboard and existing rewards privately. Confirm the Auth trigger, Storage policies, permissions and role guards exist. Rehearse the single migration and the after checks there. Do not send emails, enable Discord or point Vercel at a restore. **Stop unless recovery is demonstrated.**

### Logical backup when needed

Use the [Supabase backup and restore guide](https://supabase.com/docs/guides/platform/migrating-within-supabase/backup-restore) and a trusted computer with Docker running, compatible Supabase CLI and PostgreSQL client. These tools were not on the preparation shell's PATH. Work in an empty encrypted folder. Use Connect → Direct or Session pooler, with TLS, and supply a URL-encoded database connection via a private secret manager. Neither URL goes into Git, chat or shell history. Avoid shared machines and command logging. Verify the actual host and project before opening a connection.

```powershell
supabase --version
supabase db dump --help
psql --version
if (!$env:LEAGUE_SOURCE_URL -or $env:LEAGUE_SOURCE_URL -notmatch 'rluedyfnuxpkauzzlmgb') { throw 'Verify source' }
$connection = "--remote=$env:LEAGUE_SOURCE_URL"
supabase db dump $connection -f roles.sql --role-only
if ($LASTEXITCODE) { throw 'Role export failed' }
supabase db dump $connection -f schema.sql
if ($LASTEXITCODE) { throw 'Schema export failed' }
supabase db dump $connection -f data.sql --use-copy --data-only -x storage.buckets_vectors -x storage.vector_indexes
if ($LASTEXITCODE) { throw 'Data export failed' }
Get-Item roles.sql,schema.sql,data.sql | Select-Object Name,Length
Get-FileHash roles.sql,schema.sql,data.sql | Export-Csv .\hashes.csv -NoTypeInformation
```

If the installed CLI uses `--db-url` for a connection string, set `$connection = "--db-url=$env:LEAGUE_SOURCE_URL"` instead before dumping. Inspect warnings, verify data includes auth.users, auth.identities, application tables and Storage metadata, and compare hashes again after copying. Preserve migration history separately if present. Export custom managed-schema changes including Auth triggers and Storage policies separately following the linked guide. Inspect the diff and recreate only missing custom objects on the isolated target. Do not run a blanket schema diff against production. If Vault or encrypted columns are in use, follow the provider's key-specific recovery instructions before restoring.

For an ordinary unencrypted-column database, prepare a clean, isolated Supabase instance with matching extensions and managed schemas. Have an operator independently confirm the target host and project. Use the following only for a disposable hosted rehearsal with a different project reference. For an offline Supabase stack use its verified loopback connection in a separate isolated environment.

```powershell
$target = $env:LEAGUE_REHEARSAL_URL
$ref = $env:LEAGUE_REHEARSAL_REF
if (!$target -or $ref -notmatch '^[a-z0-9]{20}$' -or $target -match 'rluedyfnuxpkauzzlmgb') { throw 'Unsafe restore target' }
$uri = [uri]$target
if ($uri.Host -ne "db.$ref.supabase.co" -and !($uri.Host.EndsWith('.pooler.supabase.com') -and $uri.UserInfo.Split(':')[0] -eq "postgres.$ref")) { throw 'Wrong rehearsal project' }
psql -X --single-transaction --variable ON_ERROR_STOP=1 --file roles.sql --file schema.sql --command 'SET session_replication_role = replica' --file data.sql --dbname $target
if ($LASTEXITCODE) { throw 'Restore failed. Keep production frozen.' }
```

Remove connection secrets from the session afterwards. A successful restore command still requires the comparisons above. Do not treat the local Git bundle, migration SQL, a checksum list or a partial schema export as a database recovery point.

## 4. Final compatibility and migration

During the same freeze, rerun [production before](supabase/checks/world-events-production-before.sql) and require `135 / 0 / {}`. Export preservation again as `final-before.csv` and compare with `before.csv` as in step 5. If anything changed since the backup, repeat the backup and verification. Confirm the reviewed release SHA and migration hash. The older prerequisite in the migration's first comment is a minimum. The full direct-edit baseline through `202612200001` must already be present.

1. Confirm the read-only gate, backup, maintenance window, working staff access and approval. Leave Discord off. In the verified production SQL Editor open a blank query. Paste the complete reviewed `supabase/migrations/202612260001_world_events.sql` migration from the first comment through `commit;`. Run it once with no text selected. Do not run snippets, seed scripts, Owner promotion scripts, reward reset SQL, a database reset or an unreviewed bulk push.
2. If it errors, stop. Roll back an open failed transaction in the same session and rerun the read-only baseline. If the connection drops or the outcome is unclear, inspect both catalogs first. Do not blindly retry. Record the manual migration's name, checksum, UTC time and operator in the change log. SQL Editor execution does not populate the CLI migration ledger automatically. Reconcile separately before any later CLI push.

## 5. Verify the committed migration before anyone signs in

1. Run [production after](supabase/checks/world-events-production-after.sql). Require `161 / 0 / {}`. Run [activation readiness](supabase/checks/world-events-activation.sql). All six values must be true. They check Auth execution, client denial, the promotion trigger, RLS, eight empty tables and staff identities. Hook selection in the dashboard is a separate step.
2. Run the identical [preservation query](supabase/checks/world-events-preservation.sql) and export `after.csv`. Use two independent full exports. Leave the original headers and nulls intact. Keep the freeze until verification is complete. Compare the Auth and Storage inventory from step 3 again.
3. Run the command from the release directory in PowerShell, substituting the actual private folder and known manager count at the prompts. For earlier comparisons substitute the appropriate second CSV path. Require **PASS**. A changed count or checksum, invalid export, missing staff user or unexpected identity is a stop condition. Do not change the expected count to make a failure pass.

```powershell
Set-Location C:\workspace\LobbyLegends-release
$folder = Read-Host 'Private CSV folder'
$managers = [int](Read-Host 'Verified number of Match Managers')
.\scripts\compare-world-preservation.ps1 -Before (Join-Path $folder 'before.csv') -After (Join-Path $folder 'after.csv') -ExpectedManagers $managers
```

## 6. Activate the staff safeguard with Discord off

1. With Discord still disabled, verify the existing client can read the league and both staff accounts can sign in by password. Check the Owner user list, manager dashboard, history, leaderboards, previously earned rewards and screenshots. A manager should lack role, event and reward management. Do not create a fake match or consume a reward. Check that the manager sees direct editing, player registration and screenshot replacement without deleting, changing or submitting a real record. Editing a linked winner can change a champion and produce a reward-review entry. Confirm this is the intended rule before allowing event results.
2. In Supabase **Authentication → Hooks → Custom Access Token**, select the Postgres function `public.world_staff_auth_guard` only if no conflicting hook exists. Save and retest both password logins and refresh before enabling Discord. Stop if either role changes, a password session fails, a hook error appears, or the hook is unavailable. The SQL guard on requests remains independent of this hook.
3. Confirm the hook shows enabled after reopening the page. Use a separate session for each role. Observe a successful token refresh in each browser (Auth token request with grant_type=refresh_token, status 200) and reopen a protected screen. A page reload alone does not prove refresh. Avoid copying tokens. Check Auth logs for errors. Keep the dashboard recovery session available throughout.

## 7. Publish and deploy only after approval

1. Recheck the main SHA and clean release branch from step 1. Stop if either changed. Confirm that both connected Vercel projects have the intended build settings and restricted or skipped previews. Do not weaken the environment guard for previews.
2. Only with publication approval, run `git push -u origin release/world-events` and open a PR into `main`. Review the file list, build logs, zero audit reports and postbuild scan. Never run a preview simulation against the live database. Wait for separate merge approval. A merge may deploy both projects automatically.
3. Merge the approved PR in GitHub. Verify the production deployment SHA on both projects, production domains, successful postbuild scan and absence of errors. If automatic deployment is off, deploy the reviewed merged commit using Production settings. Do not promote a preview built with other environment values.
4. Keep Discord disabled during the initial checks. Verify the production domain, login page, Events empty state, password logins, public history and the Owner desk. Confirm there are no simulated names, prefilled registrations, localhost requests or test login controls. The Discord button can appear before provider activation, so keep this interval short and unannounced.
5. Enable the provider last, in the controlled window below. Keep new event registrations and exhibition match entry closed until the checks pass. Resume normal league writes once the release is verified.

## 8. Discord activation and first real player

The callback settings are user-reported. Recheck the following exact URLs without changing any unrelated provider settings.

| Location | Expected URL |
| --- | --- |
| Discord application → OAuth2 → Redirects | `https://rluedyfnuxpkauzzlmgb.supabase.co/auth/v1/callback` |
| Supabase → Authentication → URL Configuration | `https://dota-lobby-league.vercel.app/auth/discord` |
| Supabase local callback already configured | `http://localhost:3000/auth/discord` |

Verify the production Site URL is the real league origin and review any wildcard redirects. Prefer the production HTTPS callback for the real test. Review the need for localhost after testing. Remove it only with approval if the live project will no longer be used for local sign-in.

1. In Discord Developer Portal → application → OAuth2, locate the client ID and secret. In the correct Supabase project open Authentication → Sign In / Providers → Discord. Enter them directly in that provider form, confirm the callback, turn on Discord and save. No bot or server invitation is needed. Avoid screenshots of credentials. If signups are disabled, review the impact of changing that project-wide setting before proceeding.
2. Keep the Owner signed in by password in a separate browser profile. Choose a real player Discord account with an email different from **every** Owner or manager email. For your own first login use a separate player email. Never test a collision with an actual staff identity.
3. In a private browser open [Lobby Legends login](https://dota-lobby-league.vercel.app/login), choose **Continue with Discord**, verify the correct application and finish in the same browser. Expect a return to Events. Confirm a viewer profile, no Owner dashboard, no Add Match or Match Manager controls and no duplicate player record. Check the staff role counts privately. If a staff account is unexpectedly involved, stop immediately.
4. To test linking, copy the player's Discord **User ID** using Developer Mode. As Owner, open **Admin → World Events → Discord identities**, verify the correct existing player and Dota account, then link the ID as text. Alternatively, when a genuine published event is accepting registrations, the unlinked player can use **Connect profile → Request link**. Verify ownership outside the request before approving. A request alone grants no access.
5. Reload the genuine event and confirm the linked nickname. Verify **Join Event** only for a player who actually wants that spot. If no event is ready, stop after login and linking. Do not manufacture fixtures. Confirm the session survives reload and refresh, sign out, then sign back in. Verify the same player is recognized, admin routes remain protected and password logins still work. Recheck the Supabase Auth and application error logs without exporting tokens.

### Confirm the first player privately

Run this read-only check after the first Discord login and again after linking. Substitute the verified Discord User ID inside the quotes. Expect one viewer, zero staff attached to Discord, one Owner, the unchanged manager count and a null player ID until linking. After linking, the player UUID must match the existing player. Do not paste personal identifiers in chat.

```sql
with candidate as (select 'REPLACE_WITH_DISCORD_USER_ID'::text as discord)
select
  (select count(*) from auth.identities i join public.profiles p on p.id=i.user_id
   where i.provider='discord' and i.provider_id=c.discord and p.role='viewer') as matching_viewers,
  (select count(*) from auth.identities i join public.profiles p on p.id=i.user_id
   where i.provider='discord' and p.role in ('admin','match_manager')) as staff_discord,
  (select count(*) from public.profiles where role='admin') as owners,
  (select count(*) from public.profiles where role='match_manager') as managers,
  (select player from private.discord_links where discord=c.discord) as linked_player_id
from candidate c;
```

Repeat the preservation query. Compare the staff UUID checksum and all league data to baseline. A new Auth user usually adds one viewer profile. Investigate any other change before releasing the freeze. The 24-row exact comparison is for the pre-login window only. Confirm both the player and the Owner see the correct identity and the player cannot open `/admin`, `/admin/events` or match management. Reopen normal league activity only after these checks. No bot is required.

## 9. Stop and rollback plan

- **Before commit or on a failed transaction** keep Discord disabled, issue `ROLLBACK;` only in the failed open transaction, verify the before catalog and preservation results, and keep the existing client. A committed migration cannot be undone by a later ROLLBACK.
- **After commit, before exhibition data** stop event activity, disable Discord if enabled, revoke affected sessions and allow outstanding access tokens to expire. Disabling the provider alone does not terminate existing access tokens. Keep password-only checks in place. If needed, use Vercel's previous known-good deployment after checking its compatibility. Leave the additive tables and event records intact. If the hook itself disrupted staff login, disable the provider first, then restore the previous hook configuration using the dashboard and verify password login.
- **Emergency write pause after separate approval** use the SQL below only if event RPC writes need to stop immediately. This also pauses Owner event actions. It does not block ordinary league edits or writes already in flight. Keep the maintenance freeze on linked match edits. Restore the grant only after correction and verification.

```sql
revoke execute on function public.world_action(text,uuid,jsonb) from authenticated;
notify pgrst, 'reload schema';
```

```sql
grant execute on function public.world_action(text,uuid,jsonb) to authenticated;
notify pgrst, 'reload schema';
```

- **After an exhibition game** retain the compatible snapshot and league filters. Do not switch to an older client that counts exhibition rows. Use a forward fix or a tested compatible fallback client. Preserve links, event logs and honors. Do not delete matches to repair an event association.
- **If data differs unexpectedly** freeze all writes, preserve the current state and restore the verified pre-change backup to an isolated target first. Compare staff UUIDs, league rows, media and post-backup writes. Prepare a reviewed forward repair. An in-place restore needs explicit separate approval, downtime, a precise recovery time and a plan to recover intervening writes. Restore Storage bytes separately and validate staff, replay, rewards and league totals before reopening.

## References

[Discord provider setup](https://supabase.com/docs/guides/auth/social-login/auth-discord) · [Identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking) · [JWT method claims](https://supabase.com/docs/guides/auth/jwt-fields) · [Custom access token hook](https://supabase.com/docs/guides/auth/auth-hooks/custom-access-token-hook) · [Auth hook grants](https://supabase.com/docs/guides/auth/auth-hooks) · [Supabase backups](https://supabase.com/docs/guides/platform/backups) · [Isolated restore](https://supabase.com/docs/guides/platform/clone-project) · [Vercel rollback](https://vercel.com/docs/instant-rollback)
