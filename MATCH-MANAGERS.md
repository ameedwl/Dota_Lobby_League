# Lobby Legends · Match Manager

The friend uses a separate Supabase Auth email and password. Keep your Owner password, Supabase project access, database credentials, Vercel access, API keys and GitHub account private. There is no manager key, Steam login or bot.

## Activate on an existing league

1. In the intended Supabase project, open **SQL Editor**. Check the current Owner with `select id, role from public.profiles where role='admin';`. Confirm it returns your Auth user ID. The unique single-admin index and that account stay in place.
2. Verify the existing migrations through `202612190001_replay_import.sql` are installed, including Living Universes. If using SQL Editor manually, check your records and the table and function definitions. Do not replay applied migrations. Test on staging first.
3. Run the complete [202612190002_match_managers.sql](supabase/migrations/202612190002_match_managers.sql) once in SQL Editor as the database owner. It is a single transaction. No seed, reset, account promotion or history backfill is needed.
4. Run the Owner query again and check the same ID. Publish the matching application code when ready. Leave the role unassigned until both pieces are installed.

## Give your friend access

1. Open Supabase Dashboard → your project → **Authentication → Sign In / Providers**. Keep email/password enabled. Turn off **Allow new users to sign up** and **Allow anonymous sign-ins**. Save changes. Public league viewing still works. See [Supabase Auth configuration](https://supabase.com/docs/guides/auth/general-configuration).
2. Open **Authentication → Users → Add user → Create new user**. Use your friend's verified email and a unique, strong password. Select **Auto Confirm User** only after verifying the address belongs to your friend. Click **Create user**. Share the password privately. If the account already exists, use that account.
3. Copy the new Auth **User UID**. The signup trigger creates a read-only profile. Never use the Owner promotion script for this step.
4. Sign in to Lobby Legends with your existing Owner account. Go to **Admin → User Management → Refresh accounts**. Match the email and UID. Click **Grant Match Manager** on that row and confirm. Your Owner row has no access toggle.
5. Have your friend sign in at `/login`. A new manager login opens `/admin` with the Match Manager label. An already open session can refocus or refresh the page. The role is tied to that Auth UID.

To withdraw access, choose **Admin → User Management → Revoke access** and confirm. The same account becomes a read-only visitor. **Restore access** grants access again. Neither operation deletes matches, activity or the Auth account. New authorized requests check the current role, including with the original JWT. The browser refreshes permissions on focus, Auth changes and every 60 seconds while visible. A transaction already underway can still finish.

## Permissions

| Action | Owner | Match Manager | Visitor or revoked |
|---|---|---|---|
| Browse matches, screenshots, profiles, stats, standings, public rewards and events | Yes | Yes | Yes |
| Open the management dashboard | Full | Match tools | No |
| Add and publish a valid manual, OpenDota or replay match | Yes | Yes | No |
| Map accounts to existing players for one match | Yes | Yes | No |
| Permanently link or change player IDs | Yes | No | No |
| Edit scores, duration, notes, picks, bans, positions, MVP and Runner-up MVP | Yes | Yes | No |
| Add a missing match ID or enrich in place with replay JSON | Yes | Yes | No |
| Change a published winner, roster, team assignment, date or existing Dota ID | Yes, subject to replay integrity | Request review only | No |
| Attach or remove screenshots | Yes | Yes | No |
| Delete published matches | Yes | No | No |
| Create, edit or remove community profiles | Yes | No | No |
| Manage profile art, Living Universes and appearance | Yes | No | No |
| Grant, roll, cancel, configure, reset or reroll rewards and use birthday credits | Yes | No | No |
| Change league settings or administer existing event features | Owner only | No | No |
| List accounts and grant, revoke or restore managers | Yes | No | No |
| View registration and last editor on match details | Account labels | Role labels or self | No |
| View match activity | All | Own only | No |
| Edit or delete activity, promote an Owner or reset the database through the site | No | No | No |

Existing game rules still apply. A replay-backed roster, teams and Dota ID remain attached to the statistics for both roles. Owner edits cannot detach them through the ordinary edit form. Code-configured events continue to use their existing setup.

## How to work with a match

- **Manual Entry** and **OpenDota Import** use the same validated form. For OpenDota, fetch the ID, confirm ten existing players, apply the preview, check the result and save. Adding a new community member requires the Owner.
- **Replay Import** accepts the existing parser's JSON v1 up to 256 KB. Map each player, confirm positions and awards and save. The Owner can choose permanent links. Managers cannot submit permanent links even over RPC. Keep raw replay files on the parser computer.
- **Enrich Existing Match** starts Replay Import in enrichment mode. Match a saved game by Dota ID or select a historical record missing its ID. Review both dates and all mappings, then confirm. The original victory, roster, awards, notes and screenshots are retained.
- **Manage Matches** opens match history. Open a match for screenshots or **Edit match** for changes. For a protected correction, expand **Request Owner review**, choose the field and press **Request correction**. The Owner selects **Correction requests only** in the administration log, opens the entry and clicks **Review match**. The Owner verifies and saves any correction separately. Requests flag a category and match. They do not send notifications, include proposed values or apply edits automatically.

## Audit and enforcement

- The existing `admin` value means Owner. Only `match_manager` is new. The account RPC validates the Owner, locks the target profile and only toggles between viewer and manager. Auth metadata cannot grant roles. The OpenDota route verifies the caller with Supabase Auth and rechecks the matching profile.
- Match saves use checked, fixed-search-path database functions. Direct app writes to the match, roster and ban tables are disabled except Owner match deletion. Existing deferred roster, hero and award validation, revision checks, the shared transaction lock, unique Dota ID constraint and automatic reward trigger remain active. Leading zeros are ignored for duplicate detection. Public snapshots exclude staff attribution and activity.
- The private attribution table stores original registration, source, latest editor and last operation. Historical registrations stay unknown, including after a later edit. Managers see role labels for other editors. Only the Owner can list account emails. Registered counts use successful creation events since installation, including subsequently deleted games.
- **Administration log** and **My Recent Activity** read the same RLS-protected table. Expand a row to see details. Use **Review activity** to filter by account. The database records the authenticated UID, role, timestamp, operation, applicable internal and external IDs and selected changes in the same transaction. A match edit groups position, award, team, winner and other differences with before and after values. Replay imports also record a replay event. Screenshot attachment, removal, deletion, correction requests and access changes are recorded. Deleted matches retain their log. Notes are flagged as changed. The audit does not copy private replay data, credentials or note bodies. Reward administration retains its existing separate audit.
- Screenshot uploads need a matching reservation for the manager, a real match and an allowed path. The Storage policy blocks overwrites and deletion of attached files. Removal goes through metadata and the durable cleanup queue. Profile art retains its Owner-only policies.
- The OpenDota label records the applied form workflow. It is not proof of independent match verification. As before, manual games without a Dota ID cannot be deduplicated reliably by identity. Check history before adding those games. The server cannot establish that a manually reported result is truthful.

## Local verification

Use an isolated Supabase test project with disposable matches. Keep production credentials out of the test environment.

1. Apply the migrations in filename order to that test project. For a new test league only, create the test Owner via Auth Users and run the initial Owner setup from the README with that test UID. Use a separate Auth user for the friend. Create at least ten test players through the Owner UI.
2. In a separate local checkout, set `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in `.env.local` to the **test** project URL and public key. Start `npm run dev` and use [localhost](http://localhost:3000).
3. Open two independent browser profiles. Sign in as Owner in one and the friend in the other. Confirm read-only access before the grant. Grant access as above and verify the dashboard, all three entry paths, notes, positions, awards, screenshots, enrichment, correction requests and attribution. Leave a draft open through a polling cycle and focus change.
4. Keep the manager session open. Revoke it from the Owner window. Check the next save, import and upload fail. Restore it and refocus. Try the same Dota ID from both sessions together and verify one record. Check the Owner's log and the manager's filtered log. Delete a disposable match as Owner and confirm the deletion remains in the log. Check signed-out public pages and denial of direct management URLs.
5. Stop the local dev server before building in the same directory so development and production output do not overlap.

```powershell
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

The database suite runs in disposable PGlite with mocked Supabase Auth and Storage schemas. It exercises SQL grants, RLS, triggers and RPCs. Competing saves are scheduled together on a serialized connection. Hosted Auth, real Storage HTTP operations, Vercel and independent PostgreSQL sessions require a staging check.

## Results from this implementation

| Check | Local result |
|---|---|
| TypeScript and ESLint | Passed |
| Vitest and portable runner | All 102 tests passed in each runner |
| Database | 198 checks passed, including the manager permissions, same-identity revocation, protected corrections, attribution, Storage policies, reward milestones and repeat enrichment |
| Form integration | 16 groups passed, including both dashboards, access changes, drafts, screenshots and replay previews |
| Additional UI suites | Rewards, birthday and tribute passed |
| Next.js production build | Passed in an isolated copy with all 83 source files checked against the working tree. The shared build directory had mixed development output and failed prerendering. Google Fonts was unreachable on the clean build, so the test used the project's cached Inter and Rajdhani font files. All 12 static pages generated. |

The run did not change production data, create Auth accounts, push commits or deploy the app.

## Files changed for this feature

| Area | Paths |
|---|---|
| Database | `supabase/migrations/202612190002_match_managers.sql` |
| Auth, API, writes | `src/lib/auth.tsx`, `src/lib/opendota-server.ts`, `src/lib/store.tsx`, `src/lib/supabase.ts`, `src/lib/screenshots.ts` |
| Pages | `src/app/page.tsx`, `src/app/login/page.tsx`, `src/app/admin/page.tsx`, `src/app/add-match/page.tsx`, `src/app/matches/page.tsx`, `src/app/matches/[id]/page.tsx`, `src/app/matches/[id]/edit/page.tsx`, `src/app/globals.css` |
| Components | `src/components/admin-gate.tsx`, `src/components/nav.tsx`, `src/components/match-management.tsx`, `src/components/match-form.tsx`, `src/components/match-screenshots.tsx`, `src/components/opendota-import.tsx`, `src/components/replay-import.tsx` |
| Tests | `scripts/test-database.mjs`, `scripts/test-managers-database.mjs`, `scripts/test-form-drafts.cjs`, `src/lib/opendota.test.ts` |
| Documentation | `README.md`, `MATCH-MANAGERS.md` |

## Publish when ready

The starting working tree already included uncommitted replay, dossier and Living Universes work. This feature depends on those files, including the parser schema. Review them before publishing together. The commands below assume you want those dependencies in the same branch. Skip unrelated files. Do not stage secrets, local replay exports, raw demos, build directories or logs.

```powershell
git status --short
git switch -c feature/match-managers
git add -- README.md MATCH-MANAGERS.md package.json package-lock.json src scripts supabase/migrations public/dossier
git add -- tools/dota-replay-parser/match.schema.json tools/dota-replay-parser/fixtures/ranked-scoreboard.json
git diff --cached --stat
git diff --cached --check
git diff --cached
git commit -m "Add owner-controlled match managers and audited match publishing"
git push -u origin feature/match-managers
```

Review the branch and staging deployment before merging. If Vercel builds automatically on push, check which Supabase project the preview uses. Apply only missing migrations in order to the intended project before using the new features. Do not run the initial Owner setup on the existing league.

