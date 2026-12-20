# Lobby Legends · Match Manager

The friend uses a separate Supabase Auth email and password. Keep your Owner password, Supabase project access, database credentials, Vercel access, API keys and GitHub account private. There is no manager key, Steam login or bot.

## Upgrade an existing league

Use a staging project first. This upgrade changes what an existing manager can do as soon as the SQL transaction commits. Coordinate the application release with that change. The branch configuration disables Git-triggered Vercel builds for `feature/manager-direct-edits` only.

1. Open **Supabase → SQL Editor** for the intended project. Check the project and run `select id, role from public.profiles where role='admin';`. Confirm there is exactly one row and it has your Owner UID.
2. Verify migrations through `202612190002_match_managers.sql` have been applied. If you ran SQL manually, check your migration records and confirm `public.match_activity` and `public.set_match_manager(uuid,boolean)` exist. Stop if a prerequisite is missing.
3. For a league on that version, run the complete [202612200001_manager_direct_edits.sql](supabase/migrations/202612200001_manager_direct_edits.sql) once as the database owner, including `begin` and `commit`. Leave previous migrations, seed scripts and Owner setup alone.
4. Repeat the Owner query and compare the UID. Check the new functions and retired approval endpoint with the query below. Expect two function names and `false`. Test the matching app on staging before releasing to production. Existing manager accounts keep their current roles.

```sql
select
  to_regprocedure('public.register_community_player(text,text,text,bigint,text)') as add_player,
  to_regprocedure('public.replace_match_screenshot(uuid,uuid,uuid,text)') as replace_image,
  has_function_privilege('authenticated','public.request_match_correction(uuid,text)','EXECUTE') as can_request;
```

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
| Read the public league, profiles, match details, screenshots and statistics | Yes | Yes | Yes |
| Open the dashboard | Full | Match tools | No |
| Register matches manually or with OpenDota or replay JSON | Yes | Yes | No |
| Correct a winner, date, score, duration, notes, picks, bans, positions or either MVP directly | Yes | Yes | No |
| Correct players, teams or match ID on a game without attached replay statistics | Yes | Yes | No |
| Map players for a match and enrich an existing match from a replay | Yes | Yes | No |
| Upload, replace or remove match screenshots | Yes | Yes | No |
| Create a player with a username, display name, optional IDs and picture | Yes | Yes | No |
| Edit existing player identities, account links, pictures, titles or Living Universes | Yes | No | No |
| Delete players or matches | Yes | No | No |
| Administer rewards, credits, rerolls, events, settings or artwork | Yes | No | No |
| List accounts or grant, revoke and restore manager access | Yes | No | No |
| Read activity | All | Own only | No |
| Rewrite activity or promote an Owner through the app | No | No | No |

## Match dashboard

- **Add Player** opens the existing roster form. A new player needs a display name and username. Check any Steam and Dota account IDs before saving. Only the Owner can correct existing profiles, including ones the manager created. Case and whitespace variants of usernames and repeated Steam or Dota IDs are rejected. Existing duplicate aliases are left intact. If an ID already appears in private replay mappings, have the Owner verify the earlier player. TC.Cenky's account stays reserved.
- **Add Match** offers manual entry, **OpenDota Import** and **Replay Import**. Verify the ten players, team assignments, winner and MVPs before saving. OpenDota requires a fetchable match ID. Replay Import accepts parser JSON v1 up to 256 KB. Permanent links to existing profiles require the Owner.
- **Enrich Existing Match** attaches replay statistics to the selected record. Check dates and player mappings and confirm. Enrichment preserves the existing result, awards, notes, screenshots and registration. Both roles must keep replay-backed players, teams and match ID attached to their statistics. Stop and investigate mismatched replay identities before importing.
- **Manage Matches** opens history. Select **Edit match** to save corrections directly. For games with no match ID, check history manually for duplicates. Conflicting edits require a reload.
- Drag and drop or browse for up to three JPEG, PNG or WebP screenshots per match, up to 10 MB each. Uploads follow the match save. If an upload fails, open the saved match and add the remaining files there. Replace an image in its existing slot even with a full gallery. Removal requires confirmation.
- **My Activity** shows the manager's own changes. The Owner can expand entries in **Administration log** and filter by user or **Reward reviews only**. Older correction requests remain in history.

## Corrections and rewards

The league refreshes after saves. Standings, streaks, player and hero performance, awards and evolving profiles use the corrected history. A correction updates one match in place. Automatic milestone issuance runs on registration. Edits and enrichment preserve the reward ledger, including used rolls.

Changing a winner, lineup or date can affect later milestones. These corrections show a warning and create a **Reward review** entry. The Owner should compare affected players' streaks and issued rolls before using existing reward controls to resolve any missing or obsolete entitlement. The flag identifies potential impact. It does not automatically cancel or backfill a reward.

## Security and audit

- Database functions check the current Auth UID and role. The sole Owner keeps the `admin` role. The OpenDota backend checks Supabase Auth and profile access. Raw match, participant and ban writes remain restricted. Revision checks, serialization, replay checks and deferred team and award constraints still apply.
- The create-only player RPC generates a fresh UUID. Client images up to 5 MB are cropped to a 160 × 160 JPEG thumbnail. The database checks the inline image format, frame and size. Managers have no new Storage access to profile art or other assets.
- Screenshot writes use the existing bucket, reservations and path constraints. Replacement verifies a new reserved object, swaps the reference in one transaction and queues the old file for cleanup. Stale replacements leave the current reference intact.
- Activity records include the authenticated user ID, role, time, action and relevant IDs. Match changes include old and new values. Notes are marked changed without copying their contents. The log omits image bytes and raw replays. RLS limits manager reads to their own history. App users cannot edit or erase audit events.

## Test the manager account on staging

1. Point a local checkout at the staging project using its public client settings in `.env.local`. Run `npm ci` and `npm run dev`. Use separate browser profiles for Owner and manager and a private window for public access. Use disposable players and matches.
2. Confirm the visitor can browse but cannot manage the league. Grant the test account Match Manager as described above. Verify the dashboard shows all three entry methods, match history, Add Player and My Activity.
3. Register a player with a photo and unused Dota ID. Try a duplicate username and duplicate ID. Verify the manager cannot edit or delete the player. Confirm only the Owner can change that profile.
4. Register a manual match with two dropped screenshots. Edit the winner, date, teams, one player, scores, positions and awards. Confirm the changes appear without approval. Check standings and the activity entries. Add a third screenshot, replace one, open fullscreen and remove one.
5. Test a public OpenDota match and a different replay JSON. Enrich a compatible existing match twice and verify one victory, retained statistics, unchanged rolls and locked replay identities. Check the Owner's reward review filter after a result change.
6. Keep the manager signed in and revoke access from the Owner window. Check the next save, upload and import fail. Refocus and confirm read-only access. Restore the role and check My Activity excludes Owner activity. Confirm the Owner can delete a disposable match and its audit history remains.

## Automated checks

```sh
npm run typecheck
npm run lint
npm test
npm run test:database
npm run test:forms
npm run test:rewards
npm run test:birthday
npm run test:tribute
npm run test:portable
npm run build
```

The database suite runs real SQL in disposable PGlite with simulated Auth and Storage schemas. The form suite uses browser and service fixtures. Hosted Auth, real Storage transfers, the live OpenDota service, mobile devices and concurrent connections require staging verification.
