# World Events · The Sundered Veil

For the existing hosted league, the [production review and release plan](WORLD-EVENTS-PRODUCTION.md) takes precedence over these local preview instructions. Staff need a separate password account. The candidate includes a dormant Auth hook that must be reviewed and connected before the provider is enabled.

This is a local integration for Lobby Legends. No hosted database changes, Discord application, server installation, Git push or deployment are part of this test. Keep the standalone reference in `Dota_2_3D_Event/Sundered_Veil` intact. The website contains its own runtime copy of the approved artwork, shaders, meshes and audio in `public/veil`.

## Try a disposable event

On the development PC, double-click [Preview-World-Events.cmd](Preview-World-Events.cmd) to open the two-window simulation with the prepared build. The PowerShell commands below do the same thing manually.

Use Node 22 and the normal project dependencies from `npm ci`. The browser fixture also needs installed Google Chrome and a resolvable Playwright package. On the development PC, Playwright is already available with this PowerShell setting in the repository root.

```powershell
$env:NODE_PATH="$env:APPDATA\npm\node_modules\n8n\node_modules"
npm.cmd run preview:worlds
```

This shortcut uses the prepared local build. On another machine, make Playwright available locally with `npm install --no-save --package-lock=false playwright` if needed. For a fresh preview build use a dedicated PowerShell session and these temporary variables. They keep the public client pointed at the intercepted loopback address. Never substitute a production URL or key here.

```powershell
$env:NEXT_PUBLIC_SUPABASE_URL='http://127.0.0.1:54544'
$env:NEXT_PUBLIC_SUPABASE_ANON_KEY='local-test-only'
$env:NEXT_TELEMETRY_DISABLED='1'
# On this machine only, use the cached font files if Google Fonts is offline.
if (Test-Path .next-build/world-fonts/cached.cjs) {
  $env:NEXT_FONT_GOOGLE_MOCKED_RESPONSES=(Resolve-Path .next-build/world-fonts/cached.cjs).Path
}
npm.cmd run build
npm.cmd run preview:worlds
```

The preview opens two isolated Chrome sessions. Keep both open. One shows the public Veil with nine registrations. Press **Continue with Discord**, then **Join Event**. The local browser intercepts the provider redirect and token exchange. It never asks for an actual credential. The other session shows the password-authenticated Owner dashboard. Focus that window or allow up to 15 seconds for the proposed teams. Try swapping players, locking a role and confirming. Return to the first window for the pillar sequence. Close both windows to discard this in-memory database. Repeat the command to start fresh.

Only these controlled pages have the local bridge. A copied preview link in a different browser cannot reach the test database. The bridge provides the event RPCs, league snapshot and simulated sessions. It does not implement all Supabase services, Storage or live OpenDota. The app itself contains no test login path. Close the shell and rebuild with the intended environment before any future release. A later `npm run dev` reads the normal local configuration and is separate from this isolated demo.

## Player and Owner workflow

- Public visitors can browse `/events`, `/events/upcoming`, `/events/active`, `/events/completed` and `/events/history`. Use the copy icon on `/events/<uuid>` to share a published event. Visitors can see results and confirmed lineups without signing in.
- The Owner uses the existing password login and **Admin → World Events** at `/admin/events`. Choose **Create event**, fill out the schedule, rules, reward description and eligibility, then schedule or open the draft. Time inputs follow the browser timezone. PostgreSQL stores instants as timestamptz and published times use Asia/Beirut. Opening is inclusive and closing is exclusive. The server uses its own clock.
- Choose The Sundered Veil or the lightweight Classic theme. Set the capacity from 10 to 50, counting reserves. Exactly ten players compete. Choose a single game or an odd best-of length through 99. League scoring defaults on in the Owner form. The local fixture defaults to exhibition. The numeric minimum counts league matches. Other written eligibility requirements need Owner verification.
- Under **Discord identities** the Owner can confirm a request, reject it, manually link a user, replace a link or unlink it. In Discord, turn on Developer Mode under Advanced, then use Copy User ID on the member. Verify the claimant with the person before approval. Keep the ID as text. Unlinking blocks new authenticated actions immediately. Review existing registrations separately. The private audit records the actor, previous and replacement IDs and timestamp.
- A linked player joins with one button. Historical confirmed positions suggest primary and secondary roles. Players can edit those choices while registration is open, choose Flexible or leave before confirmation. Full events accept waiting-list entries. An Owner can add or remove players and promote a waiting player into an available place. No automatic substitution happens.
- At ten joined participants the database generates a proposal. The dashboard shows a review prompt. Only the Owner can inspect the draft, confidence counts and strength estimates. Drag between slots or use selects, choose reserves, swap sides, lock team or position, regenerate with a seed, save, reset unsaved changes or start with empty slots. Warnings show preference conflicts and strength gaps above 16. Locks, ten distinct joined players and five positions per side are enforced. Review revisions under Activity.
- The Owner publishes with **Confirm teams**. A confirmed lineup may reopen before any game is linked. Postponement and cancellation apply before linked games. Resume postponed events by scheduling or opening registration, or starting a confirmed series. Completed and cancelled events are archived. Changing confirmation, the scoring mode or series length after games have started requires resolving the linked games.
- Public data refreshes on focus and every eight seconds in a visible tab. Owner data refreshes every fifteen seconds. Edits stay local until saved. An outdated draft is rejected by version checks. Reload after copying any edits you want to keep. These are polling intervals, so two windows may briefly differ.

## Match scoring and corrections

Use **The Series** or the Owner desk to record or import a match, or link a compatible existing match. The Match Manager keeps existing permissions. Manual lineup fill applies names and positions. OpenDota can fill known event positions after player mapping. The replay preview offers to fill missing positions for mapped players. Actual Dota IDs, account links, teams, heroes and replay integrity checks still come from the original import workflow. Review all ten slots before saving. Enriching an existing match preserves its event association.

The first five lineup slots are event Radiant and the next five are event Dire. Tick the side switch when event Radiant plays Dire. An exact inverted roster is detected automatically. A mismatch is accepted for Owner review and pauses series scoring from that game onward. Compare actual players and sides before approving a substitution. The Owner can reverse sides, unlink a game without deleting it, or correct the underlying match using existing permissions. Games count in link order. A deferred trigger recomputes the result after match edits. The first side to reach floor(best / 2) + 1 wins. A correction may reopen a completed series or change its champion.

A match can belong to one event. Ranked games follow the normal rewards and scoring rules once. An exhibition must be designated when created. Its ID is stored in `public.exhibitions` in the same transaction, before deferred rewards and universe calculations. Existing games must match the selected standings mode. Detaching a game preserves its original standings treatment. The client keeps the complete match collection for details, edits and duplicate detection, and filters exhibitions for normal league totals. The underlying league snapshot still contains the game along with the exclusion list. Event visibility does not make a normal match record private.

The confirmed winning five earn Champion. The other five and approved additional participants receive Participant. The event page and existing player profiles show recognition. The Owner controls the written reward description. There is no automatic new reward roll, entitlement conversion or Discord payout. A linked match must be detached before deletion.

## How team balancing works

The migration defines `private.world_ratings` and `private.world_solve`. Scores exist only in the Owner projection. They are relative estimates, with no claim to predict a win probability. No skill value is written back to a player profile.

For each entrant and each position, the strength estimate starts at 50. A new player starts at that baseline in all positions. Use these contributions, where a win is 1 and a loss is 0.

| Term | Contribution to strength |
| --- | --- |
| Career results | 24 × sum(win − 0.5) / (games + 12) |
| Recent form | 12 × sum(win − 0.5) over the latest up to eight games / (observed recent games + 12) |
| Awards | 14 × (MVP + 0.55 × runner-up MVP) / (games + 12) |
| Versatility | 6 × min(distinct known heroes, 10) / 10 × known hero games / (known hero games + 12) |
| Position results | 22 × sum(win − 0.5) in that role / (role games + 8) |
| Position performance | 9 × sum(per-game standardized performance) / (games with comparable metrics + 8) |

Each metric uses the community mean and population standard deviation within the same confirmed position. Skip missing measurements and zero-spread comparisons. Clip standardized observations to ±2, then average available values within a player-game. This limits one unusually complete replay's influence. Use minutes for totals, omit rates when duration is unknown, and compute kill participation only with a positive team kill total. Zero is a real observation. Unassigned games contribute to career terms only.

| Position | Metrics in addition to kill participation and negative deaths per minute |
| --- | --- |
| Carry | GPM, net worth per minute, hero and tower damage per minute |
| Mid | GPM, XPM and hero damage per minute |
| Offlane | GPM, hero damage per minute and damage reduction percentage |
| Soft support | Assists, healing, observer and sentry placements, wards destroyed and camps stacked per minute |
| Hard support | Soft support metrics plus support spending per minute |

Use a combined ward destruction count when available, otherwise use the sum of both known destruction counts. Ward purchases never stand in for placements. The experience component of role fit is 50 + 24 × role games / (role games + 5). Add 23 for a primary choice, 12 for secondary, 5 for flexible, or subtract 12 for an unrequested role.

The solver enumerates up to 30,240 ordered five-player assignments from ten entrants. It obeys position locks, retains the top three fits per subset and pairs complementary subsets in both orientations across 126 distinct splits. Team locks constrain allowed orientations. Each side has exactly one of each position. The cost to minimize is

```text
1.50 × absolute difference in total strength
+ 0.46 × sum of five absolute same-position differences
− 0.78 × total role fit
+ 3 if either complete side repeats a team from the latest 12 matches
```

Ties in role fit and rounded cost bands of width 1.5 use a deterministic ordering derived from seed and IDs. The event UUID is the default seed. Reuse a seed with the same participants, preferences, locks and historical data to reproduce an assignment. The shortlist makes this a bounded search. It can miss a lower-cost pairing outside the retained candidates. These weights are initial tuning choices. Check them against actual community outcomes before changing them.

## Data, authentication and deployment boundary

The new forward migration is [202612260001_world_events.sql](supabase/migrations/202612260001_world_events.sql), after `202612200001_manager_direct_edits.sql`. Prior migrations remain unchanged. The local tests create disposable PostgreSQL databases, stand in for Supabase Auth and Storage tables, and replay the existing migration chain and local seed. Never seed or reset an existing league.

- The private tables are `discord_links`, `discord_requests`, `worlds`, `world_entries`, `world_games`, `world_honors` and `world_log`. RLS is on and direct client permissions are revoked. Only exhibition match IDs are directly readable from the new public table.
- `world_read` returns public event fields, confirmed teams, games, honors and the caller's own registration. Owner mode adds private drafts, entries, ratings, link management, requests and audit history. Unpublished events stay out of the public view.
- `world_action` is the transactional write boundary. PostgreSQL evaluates the verified identity supplied by Supabase, the authentication method and current staff profile. An OAuth session cannot act as staff even if Supabase associates it with an existing email. Staff must use the existing password method. Discord registration requires an OAuth session with Discord as its sole non-email provider. Multi-provider users may need account review.
- The callback exchanges the PKCE code, verifies the user, strips the query string, and permits only internal Events return paths. The database reads Discord's provider ID from Auth identities. Names, email, metadata and client-supplied player IDs confer no registration rights. Links are unique in both directions. A suggestion creates a request only.
- Registration locks the event row before counting and checking capacity. A unique event/player key prevents duplicates. A revision captures meaningful roster changes. Waiting-only updates and read requests do not rerun the solver. Manual saved assignments survive roster edits with a review flag. The database validates locks and membership again at confirmation.
- Atomic event saves reuse `save_match` and `import_replay`. The migration updates three audited function predicates for streaks, reward processing and Living Universes and aborts if expected source fragments differ. It wraps the prior snapshot to add exclusions. These changes must be tested together with the new frontend before release.

### Optional future isolated provider test

No provider setup is required for the local tests. Use a separate test project and explicit approval before going beyond them.

1. With an isolated Supabase project, apply the same migration chain in order. Use test accounts and disposable roster data. Verify that the project has the current Auth identities schema and includes authentication method references in its JWTs.
2. In the [Discord Developer Portal](https://discord.com/developers/applications), create a test application. Under OAuth2, add the **Supabase provider callback** shown by the project, normally `https://<project-ref>.supabase.co/auth/v1/callback`. For a local Supabase CLI stack use the exact advertised callback, typically `http://localhost:54321/auth/v1/callback`. Do not install a bot.
3. In Supabase Authentication → Providers → Discord, enable Discord and enter the application client ID and client secret directly there. Allow new viewer accounts if first-time sign-in is required. Keep all privileged credentials out of Git, screenshots, logs and browser configuration.
4. In Authentication → URL Configuration set the test site URL and explicitly allow the **website callback** `http://localhost:3000/auth/discord`. Match scheme, host and port exactly. For approved staging, allow that HTTPS origin with the same path. Avoid broad wildcard rules.
5. Use the isolated project's public URL and publishable or anon key as `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` in a dedicated shell. Rebuild or launch the dev server with those values. Start and finish the flow in one browser. Confirm new and returning user behavior, denial, sign-out, token refresh, replacement, revocation, same-email staff protection and both password logins. Confirm actual concurrent joins using independent sessions.
6. A production rollout needs a separate decision, a verified backup, staging checks against the actual deployed schema and coordinated release of the database and web client. Stop if any precondition differs. Keep the approved bot phase separate until both systems can be tested together.

Reference documentation covers [Supabase Discord login](https://supabase.com/docs/guides/auth/social-sign-in/auth-discord), [PKCE](https://supabase.com/docs/guides/auth/sessions/pkce-flow), [identity linking](https://supabase.com/docs/guides/auth/auth-identity-linking) and [Discord OAuth2](https://docs.discord.com/developers/topics/oauth2).

## Rendering and performance

The event route mounts `public/veil/scene.js` only when the theme is Veil. The scene uses the standalone renderer with registration count, phase, score lead, victory and chapter controls supplied by the website. No standalone simulation controls or sample rosters are shipped as event state. The four chapters expose the lake, registration and teams, match series and legacy. The approved audio engine starts after a gesture. Press **M** or the speaker icon to enable or mute it. Settings separate master volume, ambience and effects. Water follows pointer movement or taps below the horizon. Heat changes the response, and weather and lighting affect the mix. Escape skips a sequence or closes the panel.

The main kingdom texture is about 2.7 MB. The optimized build reported roughly 197 kB first-load JS for the event detail route, excluding separately fetched scene files. The renderer adjusts quality after sustained frame-rate changes, starts small viewports on Low, suspends hidden audio, and skips unchanged frames in reduced motion. The still background and conventional lineup remain usable without WebGL2. The final animated desktop and mobile-sized runs were on the same computer. Browser frame counters from short samples cannot establish real phone performance. Profile sustained frame times, memory use, thermal throttling and touch behavior on physical devices before rollout.

The local PGlite benchmark for nine more registrations and a proposal fell from about 5.2 seconds to 0.4–0.8 seconds after sharing assignment enumeration across sides. This includes transactional overhead and depends on the fixture and CPU. Measure again with representative league history on an isolated server before choosing production timeouts.

## Repeat verification

Run from the repository root. The browser command needs the isolated build and Playwright environment above. It writes actual browser captures to `docs/world-events`.

```powershell
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run test:portable
npm.cmd run test:database
npm.cmd run test:forms
npm.cmd run test:rewards
npm.cmd run test:birthday
npm.cmd run test:tribute
npm.cmd run build
npm.cmd run test:world-browser
```

The local run passed the following checks.

- TypeScript, ESLint, optimized Next build, 107 unit tests and the same 107 through the portable runner. The standalone project's 15 Node tests also passed separately. Its tests use Node's runner and are excluded from the app's Vitest discovery.
- 203 PostgreSQL integrity and permission checks plus the event suite, also available separately through `npm run test:worlds`. Coverage includes password-only staff actions, denied identity access, suggestions without access, unlinking, duplicate mappings, player spoofing, private drafts, closed windows, duplicate entry rejection, capacity and wait-list overflow.
- Checks of automatic proposals, deterministic seeds, locks, stale edits, missing values versus zeros, conservative estimates, role-specific signals, reserve changes and user withdrawal. PGlite processes queued transactions on one connection. Promise-based contention here does not constitute a pooled database load test.
- Linked manual games and a JSON replay, score correction after editing a saved match, reversed sides, substitution review, standings mode, exhibition streaks, profile recognition and historical snapshot preservation. Existing forms, screenshots, rewards, birthday and tribute UI suites passed.
- Headless Chrome at 1440 × 900 and a 390 × 844 viewport. The local bridge intercepted the OAuth redirect, PKCE exchange and test password sessions. It exercised registration, approval, Match Manager prefill, pillar inspection, series victory, fallback roster and a two-session tenth-player preview. All screenshots show local fixture data. The optimized build used locally cached font assets because remote font downloads were unavailable.

### Captures

The audio check connected a Web Audio analyser to the integrated master bus. It detected background output, set Ambience to zero, measured a separate water hover signal and confirmed that mute suspended the context. The check did not measure acoustic output from speakers.

[Events](docs/world-events/index.png) · [Lake](docs/world-events/veil.png) · [Registration](docs/world-events/registered.png) · [Owner review](docs/world-events/owner.png) · [Confirmed pillars](docs/world-events/confirmed.png) · [Player inspection](docs/world-events/pillar.png) · [Mobile](docs/world-events/mobile.png) · [Mobile roster](docs/world-events/roster.png) · [Champion reveal](docs/world-events/champions.png) · [WebGL fallback](docs/world-events/fallback.png)

## Troubleshooting and remaining work

- An unavailable event can be private, in draft or missing from this database. For a blank local preview verify the build target and that 34517 is free. Open the fixture through the preview command. An ordinary tab lacks the mocked API.
- For a login failure check the two different callback URLs, provider state and same-browser PKCE storage. If staff controls disappear, use the password login and verify the current profile and authentication method. Do not log tokens or send keys in chat.
- A rejected lineup may contain a departed player, duplicate, stale revision or lock conflict. Reset the draft to the latest saved version, resolve conflicts and confirm again. When a result is pending, verify side mapping and substitutions before approving. Ranked league results exist as soon as the underlying match is saved, even while event participation is under review.
- The live Discord provider, hosted RLS and token refresh, network contention, live ingestion and physical phones were outside local testing. Eligibility beyond minimum league games, prize fulfillment and choices between reserves need Owner judgment. Custom formats currently mean odd best-of lengths, with one two-team series per event.

## Future Discord announcements

Keep the website as the registration surface. In the next approved phase add a server-only worker with a durable outbox keyed by event and activity ID. Read the private activity stream through a narrow server interface. Never forward raw identity logs or proposals. Recheck public visibility and status before each send. Project only public details, registration counts, confirmed lineups, match results and champions. Resolve opted-in mentions from the existing private links at send time.

Store channel and message IDs for idempotent updates, coalesce registration count changes, honor rate limits and retry transient failures. Post a link button pointing to the event URL. Request only the channel permissions needed to view and post the announcement and embeds. Test with a private test channel after approval, then plan the community release together. No Discord-side registration action or bot is included.
