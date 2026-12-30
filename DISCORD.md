# Lobby Legends Discord delivery

The Owner explicitly enrolls each visible, published, non-terminal World Event. The integration starts disabled and the migration enrolls nothing. The target channel belongs to the incoming webhook. The dashboard label assumes The Bat Cave / #general. Verify the channel in Discord before enabling.

## Publish in this order

1. Ask the server administrator to delete any previously shared webhook and create a fresh incoming webhook in **#general**. Treat its full URL as a password. Never paste it in an issue, chat, SQL, a preview build or a public variable.
2. In the existing league Supabase project, enable **pg_cron** (Cron) and **pg_net** under Database → Extensions and check that Vault is available. In SQL Editor run [202612300001_discord_outbox.sql](supabase/migrations/202612300001_discord_outbox.sql) once, after the event deletion migration. Keep the existing Custom Access Token hook and Discord login settings unchanged.
3. In a password manager generate a random **64-character hex** secret. In Supabase Vault create a secret named `lobby_discord_worker` with this value. Use the UI to avoid SQL history. Only the scheduler and worker share this secret.
4. In the official **dota-lobby-league** Vercel project add these **Production only**, sensitive variables before merging. Leave the existing public Supabase URL and anon key in place. Do not add these variables to the redirect project or preview environments.

   | Variable | Value |
   | --- | --- |
   | `DISCORD_WEBHOOK_URL` | New incoming webhook URL copied privately from Discord |
   | `DISCORD_WORKER_SECRET` | Same generated value as the Vault entry |
   | `SUPABASE_SECRET_KEY` | A dedicated secret key from the league project's API Keys settings, with server privileges. Never use a publishable key here. |

5. Merge the PR to main. Wait for Vercel to mark the official production deployment Ready. In Supabase SQL Editor run [discord-scheduler.sql](supabase/discord-scheduler.sql) once. It registers the worker wake-up and pruning jobs. The destination is fixed to the official domain. Do not point it at a preview.
6. Sign in with the Owner password, open **World Events → Discord Integration** and click **Test Connection**. It only reads webhook metadata. A connected result verifies the webhook, not end-to-end delivery. Choose **Enable integration**. Existing events remain silent.
7. When a real message is authorized, select **Send Test Message** and confirm once. Verify one post in #general and the sync time in the dashboard. Select an eligible event and click **Announce on Discord** once to publish it. Open the event via the URL button or text link on a phone and verify the official event path. Registration and login still happen on the website.

## How delivery works

The event and entry triggers mark private rows dirty inside the original database transaction. A rollback discards the work. Every 15 seconds Supabase Cron checks for due jobs, including registration opening and closing times. Only due work wakes the Vercel worker via pg_net. The worker accepts a dedicated bearer secret and no message inputs. Only its server role can claim work and record receipts. No webhook URL lives in Supabase. The Owner RPC reuses password-only admin checks. The worker reads only public event fields, counts and confirmed lineup nicknames in position order.

One row per event and message type stores the receipt. A short coalescing window, serialized 90-second leases and matching receipt tokens keep a later change pending if it arrives during delivery. The worker drains up to five operations per invocation. One ready post is sent when the actual capacity is reached while waiting for confirmation. Reopening a confirmed lineup replaces the roster with a review notice until confirmed again. Hiding or deleting an event queues removal using only stored receipts. Disabling pauses all delivery including cleanup. Re-enable to drain pending changes. An in-flight request may finish.

The scheduler runs in the database even when idle, with three days of history for these jobs. There is no laptop process, Vercel Cron or additional host. Supabase storage, compute, network and Vercel function quotas apply. Project pauses, outages and rate limits delay updates. A failed wake without a claim is throttled for two minutes. Allow a few scheduler cycles. This is asynchronous delivery, not a real-time guarantee.

## Test and recovery

- Local tests use disposable PostgreSQL and fake replies. Run `npm test`, `npm run test:database`, `npm run typecheck`, `npm run lint` and `npm run build`. For `npm run test:world-browser`, use the loopback build described in WORLD-EVENTS.md. Never load webhook credentials into browser tests.
- After opting into live testing, join and leave from separate linked player accounts. Verify the same announcement changes, including the waiting count and promotions. Fill capacity twice, verify one ready message, confirm and correct teams, then check postponement, cancellation and eligible deletion. Use a separate event for completion and score checks. Never delete league history to perform a test.
- Rate limits respect Discord's retry interval. Edits and deletes retry temporary failures with backoff. After five attempts use **Retry delivery**. For a missing announcement, this can recreate the post. If Discord revoked the webhook, correct the Vercel secret and redeploy first. A replacement webhook generally cannot control its predecessor's posts. Ask a server moderator to clean those up manually.
- An ambiguous create (timeout, server error or missing receipt) stops automatically. Check the channel first. If a copy exists, remove it manually before choosing **Verify absence and resend**. The system cannot safely adopt an arbitrary message ID. A manual test post is independent of any event.
- If delivery is overdue, check the two lobby-discord jobs in Supabase Cron, the Vault name, matching Vercel secret, official production deployment and worker HTTP status. Never log headers or webhook URLs. To stop sending, disable in the Owner dashboard. For a website rollback keep the migration and receipts intact, pause the jobs and revert the website PR. Do not rerun older migrations.
