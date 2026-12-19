# Living Universes

The profile retains the Legend Dossier header, avatar, rank, awards and six sections. Art is checked in under `public/dossier`. There is no generation API, playback audio or dependency on the replay parser. A profile loads its current image and, during an unseen transformation, its last image. Uploads get new object names and a one-year cache lifetime. The stock WebPs use normal Next public asset caching.

## Enabling persistence

Use a development Supabase project first. Apply existing migrations in filename order on a fresh project. On a project already running through the birthday reroll migration, only the new forward migration is needed. Do not run the seed or reset scripts against an existing league.

1. Run this read-only check in the Supabase SQL editor. The number supplied for TC.Cenky is a Steam32 account number. The permanent key is the UUID in the first column.

```sql
select p.id, p.nickname, p.dota_account_id,
       exists (select 1 from public.match_players m
               where m.player_id = p.id and m.match_id = '34fa3a02-c5c4-40d0-bf0d-43ce77513e7b'
                 and m.team = 'dire' and m.hero_id = 94) as tribute_medusa
from public.players p
where p.dota_account_id = 1268324585
   or p.id in (select player_id from public.match_players
               where match_id = '34fa3a02-c5c4-40d0-bf0d-43ce77513e7b'
                 and team = 'dire' and hero_id = 94);
```

2. Verify one player is returned for TC.Cenky. If missing, link his account through the existing Players admin form. The documented Medusa slot in the fixed tribute match provides a fallback for an unlinked account. Conflicting identifiers abort the migration. On an empty development league the persona binds when that account is first linked.
3. Run `supabase/migrations/202612180001_living_universes.sql` once as the project owner. It creates one public-readable universe row per player, admin-only settings writes, the profile-art WebP bucket with restricted writes, and deferred roster triggers. It wraps the prior read-only league snapshot. No match, player, reward or authentication rows are rewritten.
4. Verify the stored identity with `select player_id, persona, hero, generation from public.player_universes where persona;`. The player UUID must match step 1. Name and account edits no longer move the persona.
5. In the repository run `npm run dev`, open /players and choose a player. Sign in as the existing administrator to use **Edit profile appearance**. Confirm a saved change from a second browser and use **Restore default appearance** followed by **Save defaults** to remove the override. Restoration returns TC.Cenky to the eclipse knight. If a save conflicts with a newer revision, cancel and reopen before retrying.

Before migration, profiles work in read-only mode. A chronological calculation over complete drafts supplies the world until the database is available. The migration initializes existing players from their current most-played hero, with the lower hero ID winning equal counts. This initial selection can differ from the pre-migration preview.

## How it changes

- A complete draft requires ten different heroes for ten participants. The incumbent remains until another hero leads by at least three games. Adds, edits and deletes trigger a recount at commit after roster replacement. Removing every complete draft clears the automatic selection.
- A generation identifies a change to the stored hero. Admin-selected evolving art overrides the current generation until a new hero qualifies. Disabling automatic evolution freezes the selected art. Permanent and custom modes keep their configured art across generations.
- The default knight uses the existing live hero palette. Personal seals derive from player UUIDs independently of heroes. Uploading an emblem replaces only the seal. The current signature in the statistics still follows the actual history.
- The last change between different paintings can play once per browser using local storage with an in-memory fallback. No transition plays when both heroes use the same scene, when motion is reduced or when the effect is disabled. Background polling retains active drafts and animation state.
- Winning streaks at 3, 6 and 9 games add lighting, trim and a legendary entrance. The existing leaderboard supplies the gold, silver and bronze distinctions. Neither changes scoring or rewards.
- The editor accepts JPG, PNG and WebP files up to 12 MB, decodes and converts to WebP, and limits the stored file to 5 MB. Banners need at least 960 × 320 pixels. Square emblems of at least 96 × 96 pixels work best. Uploads are public artwork. Replacement and removal clean up unused objects on a best-effort basis. A network interruption can leave unused files.

## Art and expansion

The verified private replay 9073626519 and the documented match 9072289730 informed the selection alongside the requested themes. They are examples and do not establish a current popularity ranking. All catalog heroes map to a painting. Unknown heroes and missing artwork use the eclipse fallback. No additional artwork is required.

| Featured inspiration | WebP | Scene |
|---|---|---|
| Snapfire | foundry | Mounted gunslinger in a volcanic brass foundry |
| Rubick | archive | Levitation in an emerald library |
| Phantom Assassin | veil | Moonlit silver forest and masked blade |
| Pudge | gaol | Iron jailer in a chained dungeon |
| Spirit Breaker | rift | Charging celestial beast among shattered peaks |
| Shadow Fiend | cinders | Horned silhouette above a crimson abyss |
| Medusa | basilisk | Serpent temple and petrified soldiers |
| Night Stalker | nocturne | Winged hunter over a blue eclipse forest |
| Storm Spirit | tempest | Floating monasteries in a thunderstorm |
| Kunkka | undertow | Ghost fleet crossing a storm sea |
| Axe | ironpass | Mountain siege at sunset |
| Ember Spirit | sunforge | Fire duelist on ancient rooftops |

Add a lowercase key and hero IDs to `src/lib/universes.ts`, move those IDs out of their old groups, and add a matching WebP. The editor discovers new entries automatically. Keep existing keys stable for saved appearances. The unit test checks coverage and unique assignments.

For a future painting, use this prompt with a distinct environment, original subject and lighting palette.

> Create one ultra-wide 3:1 original fantasy game key painting. Place the subject in three-quarter silhouette at 76% of the canvas width with the face in the upper third. Keep the left third quiet, dark and textured for a separate player identity overlay. Stage a specific mythological landscape at multiple scales with a luminous horizon, rim-lit foreground, volumetric atmosphere and intricate weathered materials. Keep the face and action readable in a narrow mobile crop. No existing game models, typography, badges, statistics, UI or watermark.

## Source and verification

- `src/app/players/[id]/page.tsx`, `layout.tsx`, `dossier.css`, `universes.css` integrate the banner, admin entry and responsive motion.
- `src/components/dossier/universe-banner.tsx` and `appearance-editor.tsx` handle composition, effects, selection, uploads and previews.
- `src/lib/universes.ts`, `types.ts`, `backend.ts` and `wraith-controller.ts` cover mapping, snapshot reads and animation coordination.
- Run `npm run typecheck`, `npm run lint`, `npm test`, `npm run test:portable`, `npm run test:database`, `npm run test:forms`, `npm run test:rewards`, `npm run test:birthday`, `npm run test:tribute` and `npm run build`. Database tests use disposable PGlite and a simulated storage schema.
- For visual acceptance check a 1440px desktop, tablet and 390px and 320px phones, long names and titles, a slow image load, reduced motion, the knight before and after a hero change and an open editor during refresh. Verify actual Storage uploads against a development Supabase project.
