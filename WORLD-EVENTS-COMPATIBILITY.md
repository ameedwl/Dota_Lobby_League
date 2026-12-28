# World Events · Investigation of the 14 findings

**All 14 findings are explained. Keep production on hold.** The original export compared 125 reference objects from checkout `2a4b31d` with the database. Four differed, ten were extra and none were missing. The follow-up export from [world-events-review-14.sql](supabase/checks/world-events-review-14.sql) confirmed the cause of all 14. No change to these objects is needed for World Events.

[GitHub main at 6c3c799](https://github.com/ameedwl/Dota_Lobby_League/commit/6c3c799c6aff5475ea7f6d95b382ff4215fe472d) was two commits ahead of the checkout. The [direct edits migration from PR 2](https://github.com/ameedwl/Dota_Lobby_League/blob/6c3c799c6aff5475ea7f6d95b382ff4215fe472d/supabase/migrations/202612200001_manager_direct_edits.sql) accounts for seven functions and four triggers. Their checked signatures, client permissions and trigger definitions match the export. Keep these implementations in place. Never replay this earlier migration to clear warnings.

## Object-by-object impact

| # | Production object | CSV | Finding and effect on World Events |
|---|---|---|---|
| 1 | public.save_match(jsonb, boolean, timestamptz) | Different | Direct dependency. PR 2 retains the signature, permits authorized direct edits, preserves replay identity checks and logs reward review. World Events calls it and listens for match updates. A manager editing a linked winner can change the event champion. Keep the newer function and confirm this behavior is intended. |
| 2 | public.request_match_correction(uuid, text) | Different | PR 2 revokes execute on the old endpoint and preserves old requests. World Events does not call it. The outdated local match form still offers the retired flow. Do not regrant it. |
| 3 | public.register_community_player(text, text, text, bigint, text) | Extra | Staff-only player creation uses can_manage_matches and is_admin. Discord event signup must continue to use an existing linked player. Preserve the staff endpoint and its restrictions. |
| 4 | private.player_identity_key(text) | Extra | Normalizes player identifiers. No change to existing player UUIDs or Discord ID mapping. |
| 5 | private.check_player_identity() | Extra | Enforces username and Steam identity checks on player writes. Event signup updates a separate table. |
| 6 | public.players.player_identity | Extra | Trigger for inserts or nickname and Steam ID updates. A player lookup or foreign-key reference by an event does not fire it. |
| 7 | private.audit_player_registration() | Extra | Records staff player creation. Separate from event registration and Discord link audit. |
| 8 | public.players.audit_player_registration | Extra | Runs after player insertion. The event signup path inserts no community player. |
| 9 | public.replace_match_screenshot(uuid, uuid, uuid, text) | Extra | Staff-only replacement retains upload reservation, audit and attribution checks. Preserve this endpoint and its UI. No series score changes. |
| 10 | public.match_screenshots.replacement_object_required | Extra | Validates the new Storage object before replacement. Event linkage needs no change here. |
| 11 | public.match_screenshots.queue_replaced_screenshot | Extra | Queues cleanup of the previous image. No event table or result dependency. |
| 12 | private.replay_accounts | Different | RLS is enabled. Compared columns and privileges match. Keep the protection. Replay import and identity checks passed locally. |
| 13 | private.match_attribution | Different | Same RLS setting. Keep it enabled. Match credits, direct corrections and screenshot replacement use this table. |
| 14 | public.rls_auto_enable() | Extra | Active Supabase Studio table-creation hook. It enables RLS on new public tables. World Events also sets RLS explicitly on all eight tables. Leave the hook in place. |

## Evidence from the follow-up export

Both private tables belong to postgres with RLS enabled, no forced RLS, no policies and no unexpected privileges for anon or authenticated in the comparison. The original table checks match when the enable flag is held constant. The creator of those settings is unknown. The observed hook targets the public schema only.

The hook body fingerprint `99be20677b456ea8d3be47bdd44fb369` matches the [Supabase Studio template at c569a29](https://github.com/supabase/supabase/blob/c569a29c26d03b084e8162f1c393d18bd9a17734/apps/studio/components/interfaces/Database/Triggers/EventTriggersList/EventTriggers.constants.ts) with carriage returns removed. Owner postgres, SECURITY DEFINER, search path pg_catalog, event return type and the enabled ddl_command_end binding for CREATE TABLE, CREATE TABLE AS and SELECT INTO agreed with the local installation. This template logs errors without rethrowing them. Explicit RLS in the candidate and the post-migration check remain important. The export provided a fingerprint and metadata, so this comparison does not independently verify the full live source or the language. The production checks additionally require PL/pgSQL.

## Local rehearsal

- A disposable in-memory database with PR 2, private RLS and the pinned Studio template reproduced every field of the 14-row export. A public test table acquired RLS automatically and a private one did not.
- The unchanged World Events candidate passed the rehearsal. Staff and league checksums stayed equal. Tests covered registration, exhibition exclusion, replay import, a manager correcting a linked winner and the corresponding reward review. Simulated invalid staff sessions were denied on 21 protected RPCs, including the newer registration and screenshot actions. A separate run with PR 2 and private RLS passed 202 database checks.
- The new read-only checks returned 135 objects before and 161 after with zero findings in the rehearsal. Both checks detected all five deliberate local changes individually, including a disabled hook, a correction RPC regrant, disabled replay RLS, a private TRUNCATE grant and a disabled identity trigger.
- The candidate does not overwrite any of the 14. It changes shared staff helpers, adjusts three reward and universe functions and wraps the league snapshot. Those operations remain unapproved. The CSV establishes compatibility for the reported differences only. Hosted authentication, backups, current grants and the actual release build remain separate checks.

## Release decision

The local release includes the direct edits from PR #2 and the [security hotfix from PR #3](https://github.com/ameedwl/Dota_Lobby_League/pull/3) at `493933b`. Only dependency manifests changed on main after `6c3c799`. The release uses the original reviewed World Events migration. Keep Discord disabled until the database checks, staff safeguard, deployment and approvals are complete.

Follow [WORLD-EVENTS-PRODUCTION.md](WORLD-EVENTS-PRODUCTION.md). The 125/151 reference is historical. The reconciled local fixture checks 134/160 objects. The production pair checks 135/161 with the Studio event hook and the reviewed private RLS settings. Use [world-events-production-before.sql](supabase/checks/world-events-production-before.sql) at the release gate and [world-events-production-after.sql](supabase/checks/world-events-production-after.sql) only after an approved migration. They use independently rehearsed definitions. Neither has been run against production. Stop on any new difference.
