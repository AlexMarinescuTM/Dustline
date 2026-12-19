# DUSTLINE: Project Record

This file is the project's running record. It covers how we work, what the project is, how it is built, and what changed when. Update it with every change. Add a new entry at the top of the [Change log](#change-log) each time.

For how to install, run and play the game, see [README.md](README.md).

---

## 1. Workflow rules

1. `dev` is the main development branch.
2. Start each change on a **new branch based on the latest `dev`**. Keep unrelated work out of the branch.
3. Unless the owner requests a different stopping point, run `npm run build` and `npm test`, stage the relevant files, review the staged diff, commit and push the branch.
4. Open a pull request targeting **`dev`**. Follow rule 8, then merge the PR with a merge commit and verify the merge on GitHub.
5. Fast-forward the local `dev` to the merged commit when the working tree is clean. Releases from `dev` to `main` are a separate step requested by the owner.
6. The `/code-review` skill runs only when the owner asks for it.
7. Every change is recorded in this file (`dustline.md`) so it can be traced.
8. A pull request into `dev` or `main` can be merged only after the **Test Run** check passes, on a branch that is up to date with its base. Test Run is a GitHub Actions workflow (`.github/workflows/test.yml`) that runs the type check, the production build and the unit tests (`npm test`). The GitHub ruleset `require-test-run` enforces this, with no bypass. When another PR lands first, update the branch from its base (GitHub's "Update branch" button, or a merge of `dev`) and let Test Run pass again. Run `npm test` before staging.

9. **Every change to a weapon's model comes with a 3D viewer of it.** This covers the rifle, the pistol, the grenade and any new gun. When the change is done, build the viewer and give the owner a link to it, with before and after pictures of what changed. The owner asked for this on 2026-12-11 and set the design: the rifle's viewer for `feat/rifle-fal-holo` (`rifle-3d.html`). Each viewer is built the same way:
   - **One self-contained HTML file** that opens from disk with no server. A small Vite project imports the game's own model code from the branch's worktree (for example `new Weapon(75, 1)`, then `guns.rifle` or `guns.pistol`), so the viewer shows exactly what the game builds. The script is inlined into the page after the build. The project is kept in the session's scratchpad, not in the repo.
   - **Left panel:**
     - the title, the branch and the code it comes from, and the gun's measured size in mm;
     - a short list of what changed;
     - view buttons: Right ¾, Left ¾, Right, Left, Top, Front, Back, Under, and "Through the sight(s)" (the eye on the sight line, as when aiming);
     - toggles: Numbers, Hands, "Old … below", the gun's moving parts (for example bolt locked back, charging handle pulled, slide locked back, magazine out) and a centimetre grid;
     - a clicked-part readout: which moving part was clicked, and the point in mm;
     - a numbered parts list, where hovering a row lights up its number on the model.
   - **Model:**
     - numbered tags on the parts, dimmed when the gun hides them; the numbers of new or changed parts are green, the rest amber;
     - hands hidden by default;
     - the version before the change (built from `dev`) can be shown below the new one, with a label saying what differs;
     - a soft shadow on a floor under the gun.
   - **Look:** a dark theme (background `#16181b`, panel `#1e2125`, amber accent `#e0a24a`, green `#7fc27a` for new parts), ACES tone mapping, a room environment, a warm key light that casts shadows, and a cool fill light.

Branch names follow `<type>/<short-description>`, for example `feat/grenades`, `fix/respawn-timer` or `chore/node-engines`.

---

## 2. Project summary

| | |
|---|---|
| **Name** | DUSTLINE: Free For All (`dustline-ffa` in `package.json`) |
| **What it is** | A browser military FPS. Free-for-all against 1–8 bots, each with its own difficulty. Friends who join take a bot's place. |
| **Win condition** | First to 20 kills, or the leader when the 5-minute timer ends. A Play Offline host can choose 1–30 minutes and 5–100 kills. |
| **Repository** | `origin` → GitHub `AlexMarinescuTM/Dustline` |
| **Branches** | `main`, `dev` (the development base and the target for every PR), both on `origin` |
| **Assets** | Textures are drawn on canvases. The guns' sounds (shots near, mid and far for all five weapons, your own shot, distant bursts, magazines, shell loading, the pump, charging handle, bolt, slide, dry fire and trigger reset) are real recordings from The Free Firearm Sound Library (CC0), in `public/sounds/`. CC0 recordings also cover movement, bot voices, impacts, casing and magazine drops. See `public/sounds/CREDITS.md`. `audioSynth.ts` provides additional layers, other effects and fallbacks. All are played with the Web Audio API. The soldiers' heads start from MakeHuman's base mesh and face shapes (hm08, CC0 1.0; `tools/head/build.ts` turns them into `src/game/headMesh.ts`). |

---

## 3. Tech stack

| Area | Technology | Version (as installed) |
|---|---|---|
| Runtime | Node.js | 22.23.x (requires `>=22.12`, see `engines` in `package.json`) |
| Package manager | npm | 12.1.0 |
| Language | TypeScript (strict) | ~5.9.3 |
| UI | React + React DOM | ^19.2.0 |
| 3D | Three.js | ^0.187.0 |
| Bundler / dev server | Vite + `@vitejs/plugin-react` | ^8.0.0 / ^6.0.0 |
| Server transport | `ws` (WebSocket) | ^8.18.0 |
| Server runner | `tsx` (runs TypeScript directly, no build step) | ^4.20.0 |
| Dev orchestration | `concurrently` | ^9.2.0 |
| Unit tests | Vitest (`vitest.config.ts`, tests in `tests/`) | ^5.1.2 |
| CI | GitHub Actions: **Test Run** (`.github/workflows/test.yml`) on `ubuntu-latest` with Node 22 | `actions/checkout@v7`, `actions/setup-node@v7` |

### npm scripts

| Script | What it does |
|---|---|
| `npm run dev` | Starts the game server (`tsx watch`, port 3001) and the Vite dev server (port 5173) together |
| `npm run dev:server` | Game server only, with file watching |
| `npm run dev:client` | Vite only |
| `npm run build` | Type-checks, then builds the client into `dist/` |
| `npm start` | Production: one server on port 3001 serves `dist/` and the WebSocket |
| `npm run typecheck` | `tsc --noEmit` (covers `tests/` and `tools/` too) |
| `npm test` | Runs the unit tests once (`vitest run`, about 1 s, no browser needed). `npx vitest` keeps them running and reruns them on every save. |
| `npx tsx tools/sounds/build.ts <downloads> [--scan]` | Not an npm script: rebuilds the recorded sounds in `public/sounds/` from downloaded recordings, as `tools/sounds/recipe.json` says (needs ffmpeg); `--scan` lists every file in the folder with where its sounds start |
| `npx tsx tools/head/build.ts <folder>` | Not an npm script: rebuilds the soldiers' head data (`src/game/headMesh.ts`) from MakeHuman's files, downloaded from `makehumancommunity/makehuman` (`makehuman/data/3dobjs/base.obj`, and each target the tool's `MORPHS` and macro lists name, saved as `targets/<part>_<name>.target`) |

### Server environment variables

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3001` | Game server port |
| `BOTS` | `on` | Default bot count: `1`–`8` (clamped), `on` = 3. `off` / `0` / `false` / `no` = no bots and a 4-human lobby. |
| `BOT_SKILL` | `medium` | Default difficulty: `easy`, `medium` or `hard`. `normal` (the old name) and unknown values mean `medium`. |
| `BOT_BRAIN` | `data/bot-brain.json` | Where Hard bots' learning is saved (a path, relative to the working folder). `off` / `0` / `false` / `no` = kept in memory only, lost when the server stops. |

`BOTS` and `BOT_SKILL` only apply when the first human doesn't send a bot list (for example Play Online). Play Offline sends one.

---

## 4. Architecture

```
┌──────────── Browser (src/) ────────────┐        ┌──────── Node server (server/) ────────┐
│ React UI: menu, HUD, scoreboard        │        │ HTTP: serves dist/ (production)       │
│ Engine: Three.js render, input,        │  /ws   │ WebSocket /ws                         │
│   local movement and physics,          │◄──────►│ Game: health, hit detection, kills,   │
│   shot prediction, effects, audio      │  JSON  │   respawns, match timer, bots (A*)    │
└────────────────────────────────────────┘        └───────────────────────────────────────┘
                      ▲                                            ▲
                      └───────────── shared/ (both sides) ─────────┘
                       constants · map · physics · math · protocol
```

### Networking model

- **The client owns its own movement.** It runs the shared physics locally and sends `input` (position, yaw, pitch, crouch) 30 times a second. The server uses the crouch flag for that player's hitbox and eye height.
- **The server owns everything else**: HP, hit detection, kills, respawns, the match clock and the bots. It runs a fixed 30 Hz tick and broadcasts a `state` snapshot every tick.
- **Other soldiers are drawn 100 ms in the past** (`src/game/interp.ts`). Every `state` carries the server's clock (`time`). Each client keeps the last second of snapshots per soldier and draws them between the two either side of "server time minus 100 ms" (snapshot interpolation), so they move at an even speed however unevenly packets arrive. The client's estimate of the server's clock is averaged over the packets and eases to new values, so the drawn time never jerks. When snapshots run out it carries on for at most 100 ms, then waits. Your own body is not delayed.
- **Lag compensation** (`server/history.ts`). The server records everyone's position, facing, lean, crouch and alive state every tick for 1 s. A `shoot` carries `view`, the server time the shooter was seeing the others at; the server checks the shot against where they were then (no more than 0.5 s back, `MAX_UNLAG`), so you hit what you see. A soldier who was dead at that moment can't be hit there. Bots shoot at the present. The `hit` message's `at` is moved onto the victim's body where it is now, so the hit reaction lands on the right spot.
- **Shots:** the client sends `shoot` (weapon, origin, direction, view time) and draws a predicted impact right away, against the soldiers as drawn. The server raycasts the shot against the level boxes and the player hitboxes with that weapon's range and damage, then broadcasts `shot` (which names the weapon, so other clients play the right sound), `hit` and `kill`. A shotgun shot also sends a `seed`: client and server both work out its 8 pellets from it (`pelletDirs`), the server traces each, adds up the pellets that strike a body into one `hit` for that body, and broadcasts one `shot` with the other pellets' ends in `pellets`.
- **Grenades:** the client sends `throw` (style, hand position, view direction, its own velocity) when the grenade leaves the hand. The server checks it, works out the start (from the hand, pulled back from a wall right in front) and the throw velocity, rounds both to 1 mm and 1 mm/s, and broadcasts `grenade`. The server and every client then fly it with the same fixed steps (`stepGrenade` in `shared/grenade.ts`, 1/120 s, plain arithmetic only), so they agree on every bounce and where it stops without sending positions. The thrower's own client shows it flying at once from the same numbers and lines up with the server's copy when it arrives. After the 3 s fuse the server broadcasts `explode`, then `hit` and `kill` for everyone it reaches.
- **Server-side checks:**
  - **Message shape.** Anything that isn't a JSON object is ignored. `pos`, `origin` and `dir` must each be exactly 3 finite numbers (`isVec3` in `shared/math.ts`), and `dir` can't be zero. `weapon` must be a real weapon id (`isWeaponId` in `shared/constants.ts`, which uses `Object.hasOwn`). Message handling is wrapped in try/catch, and every socket has an `error` listener, so one bad client can't crash the server.
  - **Fire rate.** Each player has a budget of seconds that refills on the wall clock. Every shot costs its weapon's `fireInterval` (rifle 0.1 s, pistol 0.2 s), and the budget holds up to 3 shots of the weapon being fired to absorb network jitter. A full magazine of legitimate fire always gets through, while firing faster than the weapon's rate is capped on average, even when switching back and forth between weapons.
  - **Throws.** `style` must be `far` or `near`, `origin`, `dir` and `carry` must be vectors and `dir` non-zero, the player must have a grenade left, and throws are at least 0.8 s apart. The hand must be within 1 m of the eye (otherwise the throw starts at the eye), and the carried velocity is capped at sprint speed across and jump speed up (`keepCarry`).
  - **Other checks.** The shot origin must be within 1.5 m of the eye (otherwise the eye position is used), positions are clamped to the arena, a `seq` check ignores messages from before a respawn, and player names are stripped of unusual characters and cut to 16 characters.
- **HTTP server hardening.** Bad `%` encoding gets a 400. Requests must resolve inside `dist/` (checked with `path.relative`, not a string prefix). A file that disappears mid-request (for example during a rebuild) fails only that request. A port that's already in use prints a clear message and exits.
- **Not cheat-proof.** This is deliberate: the game is meant for friends.
- Connections that stop answering are dropped by a ping/pong check every 10 s.
- In development, Vite forwards `/ws` to `ws://localhost:3001`. That is how LAN play works without extra setup.

### Protocol (`shared/protocol.ts`)

| Direction | Messages |
|---|---|
| Client → Server | `join {name, bots?, rules?, primary?}` · `deploy` (into the match, from the join screen) · `loadout {primary}` (the primary weapon for the next spawn) · `input {pos, yaw, pitch, crouch, lean?, scoped?, seq}` · `shoot {weapon, origin, dir, seq, view?}` · `throw {style, origin, dir, carry, seq}` |
| Server → Client | `welcome {id, killLimit}` · `full {max}` · `state {time, players, timeLeft, phase}` · `spawn {pos, yaw, seq, primary?}` · `shot {from, weapon, origin, end, normal, hitPlayer, head}` · `hit {attacker, victim, damage, head, from, at, cause}` · `kill {killer, victim, head, grenade?}` · `grenade {id, owner, pos, vel, fuse, style}` · `explode {id, pos}` · `matchEnd {winner, standings, restartIn}` · `matchStart` · `xp {amount, reason, victim}` (to the earner alone: `kill`, `headshot` or `assist`; shared/rank.ts) |

Each player in a `state` snapshot carries `crouching` (false while dead) and `lean` (−1 left .. 1 right, 0 while dead), so other clients can show the pose and predict hits on the moved hitbox. The server clamps a client's `lean` to −1..1 and to the walls beside it (`leanLimit`); a client that sends no `lean` never leans. **Loadout:** each player has a primary weapon (`PrimaryId`: `'rifle'` or `'sniper'`) and always carries the pistol as well (`carried`). It is set by `join`'s `primary` and changed by `loadout`, which applies at the next spawn (`spawn`'s `primary` says which it is); the server refuses shots from a gun the player doesn't carry. Snapshots carry `primary` (left out for the rifle) and `scoped` (looking through the sniper's scope: the server keeps it only with the sniper in hand and alive), which other clients use for the soldier's gun and the scope's glint. A `hit`'s `cause` is the round (`'7.62x51'`, `'.338LM'`, `'9x19'`) or `'frag'` for a grenade, and sets how hard the hit shoves the body (`impactOf`). For a grenade, `from` is where it went off.

### Match flow (`server/game.ts`)

- The first human to join an empty server is the host: their `join` carries the bot list (difficulty per bot, 1–8 entries, checked with `parseBotList`) and the match rules (`{minutes, killLimit}`, 1–30 and 5–100, checked with `parseMatchRules`), and it resets the match. Anyone else's bot list and rules are ignored. Without a list the server's defaults are used (`BOTS`, `BOT_SKILL`); without rules, 5 minutes and 20 kills. `welcome` sends the lobby's kill limit.
- **The join screen:** a human who joins the lobby waits outside the match, watching from above, until their client sends `deploy` (the join screen's button). Then they spawn on the next tick, or when the next match starts. Until then they aren't alive, nothing they send counts, a new match doesn't spawn them, and snapshots mark them `waiting` (clients draw no soldier for them).
- **Lobby size = bot count + 1** (4 humans with `BOTS=off`). Each bot has a fixed slot (its name and difficulty). Each human who joins takes the place of the highest-numbered bot, and that bot comes back when they leave. A human who would go over the lobby size gets `full {max}`. When the last human leaves, every bot is removed, so the next host's list applies cleanly.
- **XP and ranks** (shared/rank.ts): at a kill the killer is sent the kill's XP (a hard bot or a human 100, a medium bot 50, an easy bot nothing), then a headshot bonus (a hard bot 25, a human 20, a medium bot 10). Everyone else who hurt the victim in that life (`damagedBy`) gets a 10 XP assist, when the kill counts. Bots earn none. Clients keep the total and the rank from it (src/game/progress.ts, CoD4's 55 levels).
- Respawn after 5 s (until then the body lies where it fell, as a ragdoll on the other players' screens). The spawn point is picked at random from the 3 points farthest from living enemies. Spawn protection lasts 1.5 s and ends early if the player fires or throws a grenade. A protected player still stops bullets, but takes no damage (from grenades either) and shows no blood. Every spawn comes with 2 grenades.
- The match ends at the lobby's kill limit (default 20) or when its time runs out (default 5 minutes). If time runs out and the top two have the same kills *and* deaths, the result is a **draw** (`winner: null`). After a 10 s intermission, scores reset and everyone **respawns immediately** at a fresh spawn point; nobody is marked dead, so clients never play a fake death.

### Bots (`server/bot.ts`, `server/tacticalBot.ts`, `server/brain.ts`, `server/nav.ts`)

- Bots run on the server. They roam, react to being shot by heading toward the shooter, and fight anything in view, bots included (free-for-all), checking line of sight against the map boxes.
- A soldier leaning out from cover is seen where their chest really is; when only the head shows past the cover (|lean| ≥ 0.3), bots see and shoot at the head (`sightOf` in `server/bot.ts`). Bots also lean within the wall limit when doing so opens a shot around cover.
- Navigation uses a 1 m grid over the arena with A* path finding. The grid is built at startup from map boxes lower than 1 m, so map edits need no extra work.
- Each bot has its own difficulty (`SKILLS` in `server/bot.ts`):

| Skill | Spread | Reaction (s) | Turn (rad/s) | View (m) | Burst pause (s) | Initial aim error | Dodges / chases | Sprints / pistol |
|---|---|---|---|---|---|---|---|---|
| easy | 0.10 | 1.1–1.8 | 2.4 | 30 | 0.9–1.6 | 0.55 | no / no (and moves at 80%) | yes / no |
| medium | 0.03294 | 0.48–0.96 | 4.675 | 37.5 | 0.25–0.6 | 0.35294 | yes / yes | yes / yes |
| hard | 0.028 | 0.3–0.6 | 5.5 | 60 | 0.25–0.6 | 0.30 | yes / yes | yes / yes |

- **Movement:** bots walk at 4.6 m/s (`BOT_SPEED`) and sprint at about 7.1 m/s (`BOT_SPRINT_SPEED`: as much faster as a player's sprint, 5.5 → 8.5). Easy moves at 80% of both. Like a player, a sprinting bot faces where it runs and doesn't shoot. Easy sprints along a path of 15 m or more when wandering. Medium and Hard use the tactical travel and retreat rules below.
- **Moving like a person** (`Bot.step` and `turnTowards` in `server/bot.ts`). The AI decides a wanted velocity each tick; the body then follows it at 12/s (`BOT_ACCEL`, a player's is 14/s), so a bot speeds up and slows down over about a quarter of a second instead of in one tick. Turning speeds up and brakes at 45 rad/s² (`BOT_TURN_ACCEL`) up to the skill's turn rate, and brakes in time to stop on the aim, never past it. A dead bot stops at once and starts from standing after respawning.
- **Weapons** (`manageWeapons` in `server/bot.ts`). Every bot carries its primary and the pistol. Easy uses the rifle; Medium and Hard share a four-slot rotation: MP5, sniper rifle, rifle and 870 shotgun. Bots use the players' reload plans (tactical vs empty) and endless reserve ammo. With the sniper rifle a bot holds its aim on the target for 0.45–0.9 s (`SNIPER_SETTLE`) before each shot, then fires one round with a base spread of 0.004 rad (`SNIPER_BOT_SPREAD`, more while moving), scoped, and waits out the bolt (`SNIPER.fireInterval` + up to 0.25 s). Medium and Hard draw the pistol for an enemy within 8 m and go back to the sniper rifle past 14 m (`PISTOL_WITHIN`, `PISTOL_UNTIL`); both reload in cover early below 3 sniper rounds (the rifle below 10, the MP5 below 14, the shotgun below 3). With the MP5 a bot fires its skill's bursts half as long again, at the gun's own rate (`fireInterval`); with the shotgun one shot at a time, a pump apart. Medium and Hard may also switch to the pistol with one primary round left when a nearby low-health target is more likely to fall to the pistol than the primary. Bots seek nearby cover during combat reloads. Shot spread is 20% wider and aim error settles 20% more slowly than before.
  - *In combat* (an enemy in sight, or hit in the last 2.5 s): when the primary runs dry, Medium and Hard draw the pistol (0.35 s, like a player) instead of reloading the primary. Shot while reloading the primary (hit in the last 1.5 s, with more than 0.65 s of the reload left), they draw the pistol, which cancels the reload, as it does for a player. When the pistol runs dry too, they reload it (1.8 s from empty). Easy always reloads.
  - *In the clear* (neither of those): back to the primary, and only now is it reloaded. When it is also quiet (Hard: no contact for 2 s; Medium: 1.25 s; or holding in cover after a retreat), they top up the pistol below half a magazine once the primary is loaded.
  - With the pistol: bursts of 2–4 aimed shots, 0.22–0.32 s apart (it is semi-automatic), with the skill's pauses between bursts. Its damage and range are the player's pistol's (25 per hit, 100 m).
- **Crouching** (`postureFor` in `server/bot.ts`):
  - *Low cover:* the bot's spot is low cover when a crouched body (0.9 m) is hidden from every enemy it knows about, but standing (chest at 1.2 m) it can see over to at least one of them.
  - *In low cover:* every bot crouches and holds still there while it can't shoot (reloading, switching, empty), facing the threat. Medium and Hard also fight from it, crouched, when the target can be seen from a crouch (eyes at 1.12 m), and stand up to shoot otherwise.
  - *Kneeling:* in a fight at 25 m or more in the open, not under fire, with the target visible from a crouch, a bot may kneel for that target (Medium 37.5% of targets, Hard 60%, Easy never). It stands again under 21 m.
  - Crouched, a bot holds still and its spread is 20% less, like a player's. It stands up to walk a path.
  - A crouch lasts at least 0.8 s, and the posture is rechecked at most every 0.7 s (Easy), 0.4 s (Medium) or 0.25 s (Hard).
  - *Medium and Hard:* when backing off, it takes low cover instead of full cover if that is under half as far. There it reloads early (below 10 rounds) crouched. When holding an angle with nobody in view, it crouches behind low cover facing the spot it watches.

- **Medium and Hard** share `TacticalBot` in `server/tacticalBot.ts`. Hard uses full tactical strength; Medium uses **62.5%** (`TACTICAL_STRENGTH`): decision and cover-search rates, reaction speed, view/hearing range, contact/grudge memory, threat weighting, flanking probability, danger avoidance and search effort. Weapon decisions and burst cadence use the same code and thresholds.
- **Medium aim** has **85% proficiency** (`MEDIUM_AIM`): turning and aim-settling rates ×0.85; initial angular error and shot spread ÷0.85 (17.65% wider). The spread factor applies to every weapon, including the sniper and movement penalties, with the same crouch reduction. Pre-aiming improves aim equally at both levels, while Medium receives less reaction benefit. These are tuning ratios, not measured intelligence or a guaranteed hit/kill ratio.
- **Easy** is meant to be no real challenge. In simulation it took a median **11–12 s** to kill a player standing still in its view at 15 m (old easy: 3.6 s, medium: 2.6 s, hard: 1.7 s). Its K/D against medium and hard bots was 0.10.

**Shared tactical controller (`server/tacticalBot.ts`).** The numbers below are Hard’s baseline. Medium scales the planning factors above to 62.5%: a 160 ms decision interval versus Hard’s 100 ms (quantized to server ticks), 28.125 m hearing, 7.5 s contact memory and 10 vantage candidates versus 16.
- *Awareness:* hears gunfire within 45 m, through walls (`Game.noises`, kept for 3 s). Remembers each enemy's last sighting or shot for 12 s, with an estimate of how they were moving.
- *Target choice by threat:* nearest first, but favours whoever just shot it, enemies at 50 HP or less, enemies busy shooting someone else, and the player who killed it last.
- *Fighting:* leads its aim (lower on a crouched target), stands still while firing a burst and strafes between bursts. A target that appears where it was already looking (within 0.3 rad) gets a faster, steadier first shot (reaction and aim error × 0.4). When it is losing, it backs off to the nearest spot no enemy can see (`coverNear` in `nav.ts`), shooting as it goes, or turning to sprint when it can't shoot (reloading, raising the pistol, or empty). It tops up there once no enemy is in sight and holds the angle for whoever follows, then commits to the fight. It reloads early, below half a magazine, when nobody has been seen or heard for 2 s.
- *Moving:* sprints along a path of 12 m or more when nothing has been seen or heard for 3 s, and the rest of the way to cover once nobody is in sight. Otherwise it walks, watching likely spots.
- *Hunting:* goes after whoever killed it (for 60 s), otherwise the leader (2 or more kills). First it goes where they were last noticed, aiming for where they should be by now, and stops to hold the angle once that spot is in view. Without a lead, it picks a **vantage point** 10–28 m from the places they (or anyone) usually are, one that sees as many of them as possible, and watches from there. It does not walk into those places. It may flank, looks towards the hunted player's usual spot while walking, and its paths avoid ground where fighters keep dying.
- *Free-for-all:* Hard bots hunt and fight each other too.

**What Hard bots learn (`server/brain.ts`).** One `BotBrain` supplies strategies to Medium and Hard bots. Only Hard lives update style rewards, so Medium’s handicap cannot bias Hard training.
- *Heat maps* on 4 m cells (15 × 15): where players are (sampled twice a second), where fights are won, and where they are lost.
- *Each human, by name:* where they tend to be, where they stood when they killed a Hard bot, and how often they beat Hard bots. Against a player who wins more than 60% of the time, Hard bots fight from 6 m further away. At most 64 names are kept; the one unseen for longest is forgotten first.
- *Fighting styles:* 6 sets of tactics (engage range, health at which to back off, flank chance, how long to hold an angle, aggression, and aim height, chest to head). Each life a bot plays one style, chosen by UCB1. The reward is kills + damage dealt/100 − damage taken/100 − 1 for dying, where damage is the health actually taken (no credit for overkill). A life cut short by a match restart, or by the bot leaving the lobby, still counts, without the −1. A life whose style was replaced while it was being played counts for nothing. A new style starts with its parent's score, counted as 8 lives. Every 60 lives, the worst style that has 30 or more lives is replaced by a variation of the best one, but only if it scores at least 0.25 below the best. A single life says very little, so judging is deliberately slow.
- Old observations fade by 7% after every match (a half-life of about 10 matches).
- *Saving:* at the end of every match and on SIGINT/SIGTERM, to `BOT_BRAIN` (default `data/bot-brain.json`, ignored by git, about 4 KB). The file is written to a temp file and then renamed. Loading checks every field; a missing or broken file starts a fresh brain (with a warning), and out-of-range style numbers are clamped.

---

## 5. Gameplay numbers (`shared/constants.ts`)

| Group | Values |
|---|---|
| Lobby | 1–8 bots (default 3), bot count + 1 players (9 max), 30 Hz tick and input rate |
| Body | radius 0.4 m, height 1.8 m, eyes at 1.62 m (1.12 m crouched), steps up to 0.45 m |
| Movement | walk 5.5 · sprint 8.5 · aiming 3.2 · crouched 2.6 m/s · jump 7.2 m/s · gravity 20 m/s² · firing ends a sprint, and the first shot waits until the gun is up out of the sprint carry (about 0.11 s after a full sprint, `SPRINT_FIRE_READY` in `viewMotion.ts`) |
| Hitboxes | body box half-width 0.36 m, height 1.45 m (1.0 m crouched) · head sphere at 1.6 m (1.1 m crouched), radius 0.24 m · looking up or down the head sphere moves with the hinge at the hips (`hingeShift`: at 1 rad down about 34 cm forward and 36 cm lower; at 0.6 up about 23 cm back and 14 cm lower), as the soldier you see bows or leans back; the body box stays |
| Crouch | hold to crouch, or tap with Toggle on (a setting) · no sprinting while crouched (jumping is allowed) · spread ×0.8 · the camera eases down on a critically damped spring (about 0.2 s) · collision height is unchanged, since the map has no overhangs · bots aim at the chest: 1.2 m standing, 0.8 m crouched |
| Controls | defaults W/A/S/D move · Left Shift sprint · Space jump · C crouch · Q/E lean left/right · left click fire · right click aim (with the sniper rifle: up to the scope and back down; the mouse wheel switches 4× and 8× while scoped) · R reload · 1 primary weapon · 2 pistol · Left Shift while scoped: hold breath · 3 grenade · G quick throw grenade · X switch (Q until `feat/lean-wall-pullback`; an old save's Q moves to X if X is free; from the grenade: back to your gun) · Tab scoreboard · Esc releases the mouse and can't be bound. Every other action can be remapped to one key or mouse button (`src/game/controls.ts`). Sprint, crouch and aim are each Hold (default) or Toggle: a tap turns it on until the next tap, and respawning turns it off. A toggled sprint also turns off when the sprint ends (stopping, aiming, firing, crouching, pausing). |
| Lean | hold Q/E (hold only) · the body tips from the hips (0.9 m, 0.4 m crouched): eyes 0.35 m sideways and 7 cm down at a full lean, head 0.34 m, mid-torso 0.13 m, legs stay · eases in 0.15 s · view tilts 0.14 rad · the last key pressed wins · sprinting, pausing and dying end it · stops 0.22 m short of a wall (`leanLimit`, checked by the server too) · the head sphere and the torso box move with it (`leanShift`, `leanDrop`) |
| Wall pull-back | rays from the eyes (and the barrel at the hip) along the aim, against the level only · rifle from 1.0 m to fully raised at 0.45 m, pistol 0.62 → 0.38 m · raised 0.75 or more: no firing or aiming down sights · other soldiers' rifles come up from 0.95 m to 0.4 m from their shoulders |
| View | field of view 60°–120°, default 90° (Options → Field of View): horizontal on a 16:9 screen, with the vertical FOV kept for other screen shapes ("Hor+"; 90° is 58.7° vertical) · aiming down sights zooms ×1.65 (as 75° → 50° vertical always did) · the first-person gun has its own camera at 75° vertical (50° when aiming), whatever the setting · until this setting the view was fixed at 75° vertical, 107.5° horizontal on 16:9 |
| Match | 100 HP · health comes back at 5 a second once it is 30 or under, up to 50 (`HEALTH_REGEN`) · respawn 5 s (3 s until `feat/ragdolls`) · protection 1.5 s · 20 kills (a Play Offline host can pick 5–100) · 5 min (1–30) · intermission 10 s |
| BR-7 Battle Rifle (key 1) | full auto · 40 damage (×2 headshot: 3 body hits or 2 headshots kill) · about 670 rpm · 20-round mag · 80 reserve · reload 2.1 s with rounds left (keeps the chambered round: 20 + 1) or 2.8 s from empty (20) · 250 m range (the M4 Carbine until `feat/battle-rifle`) |
| BR-7 spread (rad) | hip 0.016 · aiming 0.003 · moving +0.025 · in the air +0.055 · recoil 0.017 + up to 0.009 per shot |
| MP5A3 Submachine Gun (key 1, if picked) | full auto · 22 damage (×2 headshot: 5 body hits or 3 headshots kill) up to 25 m, falling off in a straight line to 68% from 50 m on (15 / 30; `falloff`, `damageAt`, the server's hit uses the distance along the shot) · 800 rpm (`fireInterval` 0.075 s) · 30-round mag · 120 reserve · reload 1.8 s with rounds left (30 + 1) or 2.4 s from empty (the cocking handle pulled and let fly) · 150 m range · aims in faster than the others (`adsRate` 20, the rest 14) · 9×19 mm (`feat/mp5-in-game`) |
| MP5 spread (rad) | hip 0.011 (the best of the primaries) · aiming 0.004 · moving +0.012 · in the air +0.04 · recoil 0.008 + up to 0.006 per shot, bloom 0.0035 · barrel heat 0.035 a shot, cools at 6 |
| 870 Wingmaster Shotgun (key 1, if picked) | pump action · 12 gauge 00 buckshot: 8 pellets a shell (`pellets`, `pelletDirs`), 38 damage each (×1.5 headshot; 15 until `fix/shotgun-reload-damage`, 19 until `feat/shotgun-damage`): 304 when all strike, so a shell to the chest always kills out to 18 m, almost always at 20 m and 4 times in 5 at 22 m · each pellet falls off from 6 m to a quarter at 30 m (9.5) · one shot every 0.8 s (`fireInterval`: the pump worked from 0.12 s after the shot for 0.5 s, the hull thrown out 45% of the way, `action`) · 4 in the tube + 1 in the chamber, and it spawns full (`fullLoad`) · 24 reserve · reloaded a shell at a time (`shells`, `shellStages`): 0.3 s up, 0.5 s a shell, 0.3 s down; from empty, as with a real 870, the first shell in, the pump worked to chamber it (0.65 s; it can fire from 1.45 s in, and the shell counts only once that pump is done, so a weapon switch before it leaves the gun empty: `shellsLoaded`), then up again for the other four: 4.05 s to fill it from empty · pressing fire stops a reload after the shell in hand (from empty, not before the first is chambered), and the shot goes as soon as the gun is ready · 80 m range · `adsRate` 13 · 12 gauge (`feat/remington-870-in-game`) |
| 870 spread (rad) | the pattern: 0.03 round the aim (about 60 cm across at 10 m), one pellet near its middle · the aim itself: hip 0.02 · aiming 0.004 · moving +0.015 · in the air +0.04 · recoil 0.055 + up to 0.015 a shot, no bloom · barrel heat 0.08 a shot, cools at 7 |
| AWM Sniper Rifle (key 1, if picked) | bolt action · 75 damage to the body, 100 to the head (×4/3: a headshot kills from full health, two body hits kill) · one shot every 1.35 s (`fireInterval`; the bolt is worked from 0.12 s after the shot for 1.1 s, `boltCycle.ts`) · 5-round mag · 20 reserve · reload 2.7 s with rounds left (5 + 1) or 3.6 s from empty (the bolt worked at the end) · 300 m range · scope 4× and 8× (`SCOPE_ZOOMS`); mouse sensitivity divided by the zoom while scoped; the world round the scope softly blurred while scoped (with the post effects on, `SCOPE_BLUR`) |
| AWM spread and sway | hip 0.09 rad · scoped 0.0003 · moving +0.07 · in the air +0.12 · no bloom · recoil 0.06 + up to 0.015 · scope sway 0.0035 rad (×0.55 crouched, up to ×3.5 moving), on the view and the shot alike; holding breath (sprint key) cuts it to a tenth for up to 4 s, then ×2.2 until 60% of the breath is back (5 s for all of it) · the scope glints at a soldier it points at (within about 10°, brightest straight on), small (3.5% of the screen's height) and only from 15 m, full from 30 m |
| M9 Pistol (key 2) | semi-auto (one shot per click) · 25 damage (×2 headshot) · at most 300 rpm · 12-round mag · 48 reserve · reload 1.3 s with rounds left (12 + 1) or 1.8 s from empty (12) · 100 m range. Placeholder numbers until the gunplay update. |
| M9 spread (rad) | hip 0.012 · aiming 0.004 · moving +0.018 · in the air +0.045 · recoil 0.02 + up to 0.01 per shot |
| Calibers | each gun fires a round, and the round sets how hard a hit shoves the body (`CALIBERS`, `impactOf`): BR-7 7.62×51 mm NATO impact 1.25 (1 = the 5.56 mm round the M4 fired) · M9 and MP5 9×19 mm Parabellum impact 0.7 · 870 12 gauge 00 buckshot impact 1.8 (for the whole shell's hit) · AWM .338 Lapua Magnum impact 2 · it scales other players' hit reactions and death falls, and your own view's flinch when you are hit · damage is still set per gun (caliber-based damage is planned) |
| Weapons | spawn with your primary (picked in Loadout: the BR-7, the MP5, the 870 or the AWM; a change comes with the next spawn) and the pistol · switching (1, 2 or X) takes 0.35 s, with no firing, aiming or reloading meanwhile, cancels a reload in progress and ends aiming (the new gun comes up at the hip; a held aim key needs a new press, a toggled aim is switched off; taking out a grenade does the same) · a kill adds one magazine to each gun's reserve, but never past the starting reserve (rifle 80, pistol 48) · bots carry both guns with the same switch time and reload rules (`reloadPlan`); Medium and Hard draw the pistol when the rifle runs dry in a fight (§4, Bots) |
| M67 Frag grenade (key 3, or G) | 2 per life, refilled at every spawn (kills don't give grenades) · **left click (fire) throws far** (overhand: 19 m/s, 0.14 rad, about 8°, above the aim; about 17 m aiming level, 38 m aiming 30° up) · **right click (aim) lobs close** (underhand: 7 m/s, 0.42 rad, about 24°, above the aim; about 6 m aiming level, 3.5 m aiming 30° down) · pressing pulls the pin (0.5 s), holding keeps it ready, letting go throws (0.45 s, the grenade leaves the hand 42% of the way through); a tap throws as soon as the pin is out · **fuse 3 s from the throw** (the lever flies off then; holding it ready doesn't burn the fuse) · it keeps the thrower's velocity (capped at sprint and jump speed) · after a throw the next grenade comes up in 0.35 s · **G** quick throw: up in 0.25 s, pin, thrown far on release, then back to the gun · no switching while the pin is out; no firing, aiming down sights or reloading with the grenade in hand · server: at least 0.8 s between throws |
| Grenade flight (`shared/grenade.ts`) | fixed 1/120 s steps · real gravity 9.81 m/s² · drag 15% of the speed per second · 32 mm radius · per surface, the speed kept into / along it and the rolling friction: sand 0.22 / 0.55 / 6 m/s² · sandbags 0.12 / 0.4 / 7 · crates 0.3 / 0.72 / 2.5 · containers 0.42 / 0.78 / 1.6 · concrete, barriers and walls about 0.35 / 0.75 / 2 |
| Grenade blast | damage = 180 × (1 − distance / 9 m)^1.4 × exposure: kills (100+) out to about 3 m, wounds out to 8 m, nothing past 9 m · exposure: the share of the legs, chest and head in line of sight of the blast (cover blocks it), and the distance is to the nearest part in the open · your own grenade hurts and can kill you (a death, no kill) · a protected player takes no damage · the hit shoves the body with impact 2.8 (2.8 of the 5.56 mm round's; about 2.2 of the battle rifle's 7.62 mm) at full damage, scaled with the damage down to a quarter of that (`FRAG_IMPACT`, `impactOf`) · camera shake within 30 m · deafened and ringing ears within 14 m |
| Colors | Red, Blue, Green, Yellow, Orange, Purple, Cyan, Pink, White (one per player slot) |

**Map (`shared/map.ts`):** a 60 × 60 m arena (−30 to 30 on X and Z) made only of axis-aligned boxes. One quadrant (containers, crate stairs, compound wall, sandbags, a barrier, crates, a cover wall) is rotated 4 times around the centre so the map is fair from every side. A walled compound sits in the middle. There are 12 spawn points around the edge (corners, edge middles, and one between them on each side), each facing the centre.

---

## 6. File map

```
index.html            Vite entry HTML
vite.config.ts        dev server on 5173, LAN host, /ws proxy to 3001; the build puts three.js, React and the soldiers' head data (`headMesh.ts`) in chunks of their own (`codeSplitting`), with the size warning at 750 kB
vitest.config.ts      unit tests: tests/**/*.test.ts, in Node (no React plugin, no dev server)
tsconfig.json         strict, ES2022, bundler resolution; covers src, shared, server, tests
.github/workflows/
  test.yml            Test Run: on every pull request and on pushes to dev and main, runs npm ci, npm run build (type check and build) and npm test; the required status check on dev and main
tests/                unit tests (Vitest, npm test)
  math.test.ts        isVec3, angles, yaw/pitch, normalize, the spread cone
  constants.test.ts   blastDamage, impactOf, reloadPlan, the network id checks, parseMatchRules, parseBotList, lean geometry, tables that must line up
  mp5-look.test.ts    the MP5's .glb: its parts, at rest, one material, no animations, its size; the stand-in's parts; splitRearSight
  shotgun-look.test.ts the 870's .glb: its parts (body, slide, bolt, trigger), at rest, one material, no animations, its size, the fore-end and bolt where the game moves them; the stand-in's parts
  physics.test.ts     stepBody (landing, walls, sliding, step-up, ceilings, long frames), rays, hitboxes (crouch, lean), leanLimit, line of sight
  grenade.test.ts     stepGrenade (deterministic, pinned resting spots on the real map, rests, throw distances, bounce per surface, no passing through walls or ground), throwVelocity, keepCarry, throwOrigin, blastReach
  controls.test.ts    parseBindings (the Q → X move, new actions' defaults, duplicates, broken keys), rebind, toggles, key labels
  settings.test.ts    FOV, crosshair, hitmarker and graphics parsers; parseSkill
  server-game.test.ts the server's Game through fake sockets on the real map: joining, input checks, shooting (damage, walls, spawn protection, fire rate, malformed shots), grenades (limits, fuse, damage by distance and cover, self-kills), kills, XP (by difficulty, headshot bonus, assists within one life), the match flow, bot aim, a minute of play against every bot difficulty
  audio-synth.test.ts every synthesized sound: real numbers, no clipping, not silent, the same every time
  sdf-mesh.test.ts    the shape modeller (sdfMesh.ts): closed, outward-facing meshes on the true surface, volume, blends, the round cone
  hands.test.ts       the gloved hands and the boot: hand size, fingers on the rifle grip and not through it, each trigger finger's pad on its trigger and the finger outside the frame, only the right index finger in the pistol's trigger guard, posed hands build, the boot's size and triangle budget, the hand worker's messages (one per hand, first-person first, the boot last, each with its own buffers)
  shadows.test.ts     the sun's shadow cascades: the shader patches in place (and three's light loop still unrolls), the fine map snapped to whole texels in the frame three aims its camera in, a little ahead of you, adding no light
  reflections.test.ts the echoes off the level: reflection point and delay, nothing from behind a face, past its edge or round a box, soft faces quieter, the strongest in sight kept, fewer is the start of the full list, on the real map
  muzzle-light.test.ts MuzzleLight as the shots' and the blasts' one light: a blast's set-up and fade, back to a shot's, both lit at once, warm-ups
  particles.test.ts   the effects' particles: idle with none alive, only the slots in use sent, colours only after an emit, the step itself
  rank.test.ts        the ranks: the XP rules (kills, headshots, assists), the table, rankFor at every threshold, your progress (kept, capped, reset, listened to), every level's insignia
  soldier-look.test.ts the soldiers' worn look: the cloth's shader hook (triplanar maps, the dirt uniform), its sheen, the soldiers' rifle merged in the body's space
  soft-shapes.test.ts  the soldiers' soft shapes: closed, facing out, the size asked for (the pouch, the limb's domes and profile, the belt's ring)
  soldier-hold.test.ts how the soldiers hold the rifle: each rifle's butt pad and sight where the hold expects them, the sight line through the right eye and the butt in the shoulder pocket for every face, the low ready pointing down, the arms' two-bone IK
  soldier-face.test.ts the faces: textures made once and shared, creases darker and lips redder than the cheek, ears thin, hair where it grows by style, the head on its own layout with a beard's shells only below the brows, faces that differ yet stay anchored at the eyes and under the helmet, the shemagh's and glasses' odds, the skin and fur shaders
  rifle-look.test.ts  the BR-7's worn look (.glb) against the code-built rifle: every gun mesh under its part, the same size and place; the parts' places; size and WebP; only gun meshes dressed
  sound-files.test.ts the recorded sounds: each replaces a list in the synthesized bank, the files match the list and the recipe within 2 MB, every recording CC0 and credited; distanceMix
dustline_blender/
  weapons/            the guns as Blender files (br7_battle_rifle, m9_pistol, awm_sniper_rifle .blend; glb/: the same as glTF; previews/: renders), exported from the game's own models (`chore/blender-export`); the game doesn't use them
                      awm_sniper_rifle_worn.blend: the AWM with worn, procedural Cycles materials (`feat/awm-blender-look`), its renders in previews/awm_sniper_rifle_worn_*.png; scripts/awm_worn_look.py makes them
                      m9_pistol_worn.blend: the M9 with worn, procedural Cycles materials and very worn walnut grip panels (`feat/m9-blender-look`), its renders in previews/m9_pistol_worn_*.png; scripts/m9_worn_look.py makes them
                      br7_battle_rifle_worn.blend: the BR-7 with worn steel and walnut (Cycles materials) and its previews; scripts/br7_worn_look.py makes them, scripts/br7_bake.py bakes them into textures/ and the game's .glb (`feat/br7-blender-look`)
                      remington_870_field.blend: the Remington 870 Wingmaster (12 ga, 26 in vent rib, walnut), modelled from its real sizes and a measured photograph, its moving parts under named empties (slide, bolt, trigger, safety, action bar lock), and the shared field-wear layer on its steel and walnut; scripts/remington_870_model.py makes it, its renders (previews/remington_870_field_*.png), its GLB (glb/remington_870_field.glb) and previews/remington_870_field_viewer.html (`art/remington-870-remodel`, `art/remington-870-wear`); the game doesn't use it; scripts/remington_870_game_bake.py bakes it into textures/remington_870_shotgun_*.png and the game's src/game/models/remington_870_shotgun.glb (the safety and the action bar lock joined into the body), and scripts/remington_870_icon.py traces the loadout icon from it (`feat/remington-870-in-game`)
                      mp5_submachine_gun.blend: the H&K MP5A3, modelled from its real sizes with worn Cycles materials, its moving parts under named empties and two reload actions (tactical, empty); scripts/mp5_model.py makes it and its renders, previews/mp5_submachine_gun_*.png (`feat/mp5`); scripts/mp5_bake.py bakes it into textures/mp5_submachine_gun_*.png and the game's src/game/models/mp5_submachine_gun.glb, and scripts/mp5_icon.py traces the loadout icon from it (`feat/mp5-in-game`)
  soldiers/           a soldier as a Blender file (soldier.blend, imported from glb/soldier.glb, exported from Soldier.ts); soldier_worn.blend: a darker, worn camouflage (textures/camo_tile.png, seamless) and cloth, gear and skin that don't look like plastic, its renders in previews/ (with the untouched soldier's); scripts/soldier_worn_look.py makes them (`feat/soldier-blender-look`); scripts/soldier_pose_renders.py renders a posed soldier's .glb from the game in that look (side, front, eye level), its renders in previews/hold_*.png (`fix/soldier-gun-ads`); the game uses its camouflage tile (src/game/models/camo_tile.webp) and copies its materials (soldierLook.ts)
public/favicon.svg
public/sounds/        the recorded sounds (AAC .m4a, mono), named by their place in the sound bank (gunshotOwn.rifle-0.m4a); CREDITS.md: each source and its license
tools/head/
  build.ts            builds src/game/headMesh.ts from MakeHuman's base mesh and targets (CC0): the head and neck, a young man's shape, eyes and eyelash cards, face shapes anchored at the eyes (8-bit offsets), crease shadow baked per vertex, the head's radius by azimuth and height
tools/sounds/
  build.ts            builds public/sounds/ and src/game/soundFiles.ts from downloaded recordings: cuts, high-passes, limits, mixes in any requested synthesized layer, levels and encodes each take, writes the credits (needs ffmpeg; --scan lists a folder's files and where their sounds start)
  recipe.json         every recorded take: its source file, start, length and microphone (and its own limiter amount, if it differs); per sound the limiter, the gain trim and the sync point; the sources and their licenses
shared/
  constants.ts        every gameplay number, including the calibers (impact per round), the hinge at the hips looking up or down (hingeHips, hingeShift), the lean geometry (leanShift, leanDrop, leanPivot, rightOf) and the grenade (GRENADE, blastDamage)
  map.ts              level boxes, quadrant rotation, spawn points
  physics.ts          stepBody (gravity, sliding, step-up), ray vs box, sphere, world, player (with a lean, and the head moved by the hinge at the hips); rayBlocked and rayHitsBox (whether anything is in the way: the first hit, nothing allocated); line of sight; leanLimit (how far a lean can go beside a wall); bodyPoint (a point on a leaning body)
  math.ts             Vec3, angles, yaw/pitch → direction, spread cone
  protocol.ts         ClientMsg and ServerMsg types
  rank.ts             the ranks (Call of Duty 4's 55 levels, the owner's table, with each level's insignia), the XP for a kill, a headshot and an assist (killXp, headshotXp, assistXp), rankFor (where a total of XP stands)
  grenade.ts          grenade flight in fixed steps (bounce, slide, roll per surface; the same on server and clients), throw velocity and start, keepCarry, blastReach (how much of a soldier a blast reaches past cover)
server/
  index.ts            HTTP static server for dist/, WebSocket /ws, 30 Hz loop, heartbeat
  game.ts             Player and Game classes: join/leave, bot top-up, combat (shots checked against where the shooter saw the targets), grenades (throws, flight, blasts), respawn, match flow
  history.ts          PoseHistory: each player's last second of positions (and yaw, lean, pitch, crouch), for lag compensation (MAX_UNLAG)
  bot.ts              Easy AI, skill presets and shared movement, aiming and weapons
  tacticalBot.ts     TacticalBot: shared Medium/Hard tactics (extends Bot)
  brain.ts            BotBrain: what Hard bots learn, shared; saved to and loaded from a JSON file
  nav.ts              nav grid and A* (MinHeap) with optional extra cost, cover search, free spots
data/                 bot-brain.json (Hard bots' learning; created by the server, ignored by git)
src/
  main.tsx            React root (StrictMode left out on purpose: it would create two engines); starts building the hands in the background (prewarmHands)
  App.tsx             menu ↔ game screens; settings (including key bindings, hold/toggle choices, FOV, crosshair type, color and size, hitmarker options, and graphics) saved to localStorage ("dustline-settings") on every change
  components/         MenuDust (the main menu's drifting dust, on a canvas, none behind the open panel), MainMenu (Play Offline with bot setup / Play Online / Loadout / Options with the controls editor, the crosshair type picker, size slider and preview, the hitmarker switches, and the graphics switches (both through one Off / On switch list, `Switches`) / Exit), Loadout (`LoadoutPicker`: the primary weapon cards with icons and stat bars, on the menu's Loadout page and, compact, on the join and pause screens), gunIcons (the cards' gun icons, traced from the real models in three tones), GameView, Hud (including your rank under the timer, XP at a kill or an assist, the promotion notice, the crosshair, the scope's zoom and breath readout, also used by the Options preview, the hitmarker as its settings ask, and the FPS and frame time counters), RankInsignia (a rank's insignia as SVG: Marine Corps chevrons and rockers, Army bars, oak leaves, eagle and stars), Scoreboard, util
  game/
    controls.ts       actions (lean left and right on Q/E), default bindings, parseBindings (validates saved keys; moves an old save's Switch weapon from Q to X), rebind (swaps on conflict), hold/toggle for sprint, crouch and aim (parseToggles), action and key labels
    fov.ts            field of view setting: limits, parseFov (validates saved values), horizontal → vertical FOV, ADS zoom
    crosshair.ts      crosshair settings: CROSSHAIR_TYPES (Cross, Cross + Dot, T, Circle, Circle + Dot, Dot, each a list of parts: four lines, a circle, a dot), parseCrosshairType; color: CROSSHAIR_COLORS (6 presets), any "#rrggbb" as a custom color, parseCrosshairColor, crosshairColorName; size (33–100% of the full size) with limits and parseCrosshairSize (the parsers validate saved values); crosshairStyle (line length, gap and circle radius, dot size, and the fill and outline colors as CSS variables)
    hitmarker.ts      hitmarker settings (Options → Crosshair): show the X, the tick sound, red on headshots; DEFAULT_HITMARKER (all on) and parseHitmarker (validates saved values)
    graphics.ts       graphics settings (VSync, FPS and frame time counters, ambient occlusion, bloom, motion blur: off by default) with parseGraphics; FrameLoop (one frame per refresh, or uncapped with VSync off, with at most 4 frames waiting for the GPU (fences), checking again on a 1 ms timer while that many wait; waits while the tab is hidden); FrameStats (half-second averages and a rolling 600-frame history for 1% lows, P99, maximum and slow-frame counts)
    Engine.ts         renderer (compiles every shader while the match loads, the first-person view by drawing it once (Weapon.warmUp), every soldier look's from a few sample soldiers (warmUpSoldiers, sampleLooks; their materials kept so the shaders stay, the shared textures sent too), and each soldier's as they join), input (through the bindings), pointer lock, movement, crouch, lean (updateLean), the gun's pull-back near walls (updateWallBlock), shooting, recoil, grenades (draw, pin, throw, quick throw, blasts and camera shake), network handling, HUD output; places your own body (a first-person Soldier) a little behind the camera
    Network.ts        WebSocket wrapper; queues messages until a handler is attached; join handshake
    World.ts          level meshes (merged into one mesh per material: the level never moves; worn textures with relief, weathered in the shader by weathering.ts), lights (sun with contact-hardening soft shadows from a wide map over the arena plus a fine one that follows the player, shadowCascade.ts; sky environment map), the sky dome (a hazy, dusty sky with the sun's disc and drifting clouds; tickSky; CLOUDS) and fog lit by the sun (haze.ts), ground contact shadows, the scenery outside (broken buildings, the town from skyline.ts, far hills); SHADOW_ONLY_LAYER (casts the sun's shadow but isn't drawn)
    grade.ts          the picture's look: a dusty colour grade folded into the tone mapping (useGrade, CustomToneMapping) and a film grain and vignette over the finished frame (FilmOverlay; the same FILM_GLSL in postFx.ts's last pass)
    postFx.ts         PostFx: the off-screen pipeline when ambient occlusion, bloom or motion blur is on (the level drawn into a half-float MSAA picture, GTAO ambient occlusion multiplied onto it, the camera's motion blur (applyMotionBlur, `MOTION_BLUR`: each pixel's world place from the depth, reprojected with the camera of the frame before, blurred along the difference as a 1/120 s exposure, at most 6% of the height), while scoped the world round the scope blurred (blurWorld, `SCOPE_BLUR`), the gun drawn over, then a Jimenez bloom chain and one last pass that tone maps, grades and adds grain and vignette); postFxSupported; marks for what was drawn after tone mapping before (markUntoned: the sight's reticle; markLayer: the sight's glass; markBright: the muzzle flash's core); AO, BLOOM, SCOPE_BLUR; warmUp draws every pass once while the match loads
    haze.ts           installHaze: patches three's fog once so it glows towards the sun and adds a low dust layer over the ground, mixed as three's fog is on screen either way; SUN_GLOW_GLSL (the sky's glow round the sun, World.ts); DUST
    weathering.ts     weather: grime, run-off streaks, dust on top faces and at the foot, and the contact shade, worked out in a material's shader from the world position (instanced meshes too); normalFromTexture: a normal map from a drawn texture
    clutter.ts        set dressing, none of it solid: stones, broken concrete, dry grass and litter on the ground (clutterLayout, a fixed seed; instanced; all but the litter cast shadows, pieces under 6 cm and the grass only in the fine map, `PEBBLE`), barbed wire on the perimeter walls, power poles and wires outside (POWER_LINES), broken concrete ruins (ruinLayout, a fixed seed; addRuins)
    skyline.ts        the town round the arena: townLayout (a fixed seed: 254 buildings on a 15 m street grid 62–180 m out, taller further out so they show over the walls, clear of the ruins and power lines), flat-roofed blocks with rooftop tanks, AC units and dishes, unfinished tops with bare columns, damaged tops, tower blocks, and landmarks (LANDMARKS: a water tower, a crane over an unfinished tower block, a radio mast, a factory); all merged into 4 meshes, no shadows
    softShadows.ts    contact-hardening sun shadows (PCSS) and soft point-light shadows: patches three's shadow shader once, falls back to PCF if it can't; also patches the lights loop to blend the sun's two shadow cascades; penumbraScale
    shadowCascade.ts  ShadowCascade: the sun's fine shadow map (24 m across), carried by a second light that adds no light, following the player a little ahead of where they look, moved in whole texels so edges don't shimmer; FINE_SHADOW_LAYER (what casts only in the fine map); cascadeCentre, lightAxes
    sunlight.ts       sunVisibility: how much sun reaches given points, by rays towards the sun's disc against the level's boxes (shade on the first-person gun)
    Soldier.ts        models for the other players (a bulky build in worn, dark five-colour camo ripstop (the tile from Blender; cloth with a sheen, laid on from three sides, earth from the boots up: soldierLook.ts), a plate carrier with MOLLE webbing, pouches, a radio and a drag handle, a pack, a war belt, a drop-leg holster, knee and elbow pads, the gear padded and the legs smooth (softShapes.ts); cloth from clothTextures.ts, gloved hands on the grip and handguard (handPoses.ts), desert boots (boot.ts), arms shaped like real arms with the sleeve over them (armShape.ts, built once and shared), skin tone from the name, team colour on bands and patch, and the player's own rifle (in the BR-7's worn look once loaded: rifleLook.ts soldierRifle, one shape; else rifleModel.ts, one shared shape per material; the soldier's own copy of the materials)): merged parts per body part, procedural gait (cadence, stride limited by leg reach, flight phase, pelvis bob and roll, sprint carry; two-bone IK legs), crouch, jump, lean (crouch, gait, run and sprint blends on springs), feet planted while standing that step to catch up when the body turns (footwork.ts), the rifle raised against a wall in front (updateWallRaise), the rifle kept up out of the sprint carry for 0.5 s after each shot (`flash`); how he holds it: aiming down the sights while he fires (1.5 s after each shot) or is scoped, the butt in the pocket in front of his right shoulder, the head down on the stock and the sight line through his right eye, and looking up or down he hinges at the hips by the view's pitch, the hips going the other way, so the chest turns with the gun and the butt stays flat in the shoulder (`hingeHips`; aiming, the hinge takes the place of the lean into the run or the crouch) (`AIM`, `rifleAimAt`; the head's pose for each gun, `AIM_HEAD`: lower for the MP5's low sights), else at the low ready, the muzzle down about the butt's toe (`READY`), the torso turned side-on; the arms' elbows by two-bone IK every frame (`elbowAt`, `poseArms`), the shoulder reaching after a hand out of reach; hit reactions (damped springs kicked by each hit, scaled by the round's impact); on death hands the body parts to a ragdoll with a fall worked out from the killing hit, and puts them back on respawn; with `firstPerson`, your own body (`follow`): torso and legs drawn, head, arms and rifle shadow-only, less lean
    soldierDetail.ts  shares rigid body meshes and switches to simplified geometry for distant soldiers and their shadows
    sceneResources.ts releases scene materials, geometry and shadow maps at match exit
    weaponAssets.ts   loads compressed versions from models/gpu with the original GLBs as fallback
    soldierHead.ts    the soldiers' heads: MakeHuman's head and neck (headMesh.ts) shaped per soldier by blending its face shapes (faceShape, from the name: none is anyone's face), with its eyelashes; eyeballs moved with the shape (eyeCentres); short hair and beards as shells over the skin (furShells; the short hair only below the helmet's rim); the shemagh pulled up over the nose and mouth (on about 2 in 5), wraparound glasses (3 in 5), a headset or bare ears, and the helmet (shell, rim, team band, rails, night-vision mount, chin strap), fitted 7–9 mm clear of every face; headLook picks each soldier's look from their name
    faceTextures.ts   the faces' skin and hair: textures painted on MakeHuman's layout from the neutral head's shape (headBake; about 2 mm a texel), made once and shared (faceTextures): the colour (zones, mottling, lips, the baked crease shadow), roughness, shine and thinness (the ears), where hair grows (eyebrows, short hair, a clean shave's shadow, stubble, beards); pores, eyebrow hairs and single strands tiled finer; eyelashes; the eyes (per eye colour); withSkin (light wrapped into the shadow side, redder; light through the ears; a dimmer shine) and withFur (shells keeping only the hairs that reach them, thinning hair by hair at their edges)
    headMesh.ts       generated by tools/head/build.ts from MakeHuman's files (CC0): the head and neck's positions, layout, triangles, baked crease shadow, eyes, eyelash cards, face shapes and radius map, as base64 arrays
    clothTextures.ts  the soldiers' cloth: procedural normal, roughness and colour maps for the uniform's ripstop, the gear's Cordura and the plate carrier's MOLLE webbing, made once and tiled in metres; withUniform gives a material the camo ripstop (soldierLook.ts camoTexture; also your first-person sleeves)
    ragdoll.ts        Ragdoll: the dead body as 20 points (Verlet, links, one-way knees and elbows, friction, collision with the ground and the level's boxes, a speed limit); muscle tone that holds the limbs in their pose for the first moments; places the body parts from the points
    Weapon.ts         first-person sniper rifle (sniperModel.ts with the hands; the bolt worked after each shot and at the end of a reload from empty (boltCycle.ts), the right hand changing shape onto the knob; the scope's picture drawn by renderScope into a 768² render target from the eye at the zoom, shown on the rear lens by a shader with the duplex reticle, a lit red dot, the rim and the eye box's shadow), first-person rifle (rifleModel.ts: a 7.62 mm battle rifle at its real size with a holographic sight on its top cover's rail, rounds showing on top of the magazine; held as close as the pistol), pistol and grenade (grenadeView.ts) with hands (hip, aiming, sprint, weapon-switch and raised-against-a-wall poses, and a cant with a lean), lit by a shadow-casting key light that follows the sun's direction and dims, with the sky light, when you stand in shade; keyframed reloads with a free left hand (and a forearm that keys may aim) and keyframed gun moves; both guns turn in the right hand at the wrist and have weight (a spring carries the gun, so it overshoots and settles, jolted as the magazine seats and as the bolt or slide slams home), and the old magazine flies free (the rifle flicks it out; the pistol's slides out of the grip and falls, in view); the pistol's new magazine goes straight up the well; the left hand changes shape through a reload (`handShapes`, swapped at the wrist: the rifle's opens as it lets go; the pistol's opens, holds the new magazine by its foot, drives it home with the palm and racks the slide overhand with the whole hand); the pistol's right forearm is apart from the gun so it barely turns with it; from empty the rifle's charging handle (on its left) is pulled and the pistol's slide racked; the pistol's slide and the rifle's bolt carrier (seen in the ejection port) cycle with each shot and lock back when empty (the pistol's slide on a timed cycle of its full travel, its barrel tipping to unlock, its hammer rocked back, and its slide stop rising as it locks back; the barrel's hood shows in its cut-through ejection port, and the guide rod in front of it when it is back; a magazine dropped from empty has no round on top, the rifle's as the pistol's); casing ejection point; warmUp draws every part once while the match loads, clipped to nothing, with a gun out and with a grenade out
    footwork.ts       spring (a critically damped spring, for blends that ease in and out) and Footwork (feet that stay planted while a soldier stands, stepping to catch up when it turns or shifts)
    interp.ts         snapshot interpolation: ServerClock (the server's clock, eased) and PoseTrack (a soldier's recent snapshots, sampled 100 ms in the past)
    rotationCurve.ts  timed wrist rotations through reload and throw poses, stopping at held poses
    reloadLife.ts     what keeps a reload from looking stiff (`feat/weighty-reloads`): ReloadLook, the head following the left hand's work on a slow spring (the view only, a few degrees at most); reloadDrift, breath and a hand's tremor swaying the gun through the reload; settleInHolds, the gun sagging in its long holds and lifting again for the next move
    viewMotion.ts     Recoil (shot impulses for hands and soldiers) and ViewMotion: camera and gun bob in step with the boots, idle breathing, sway (with a roll into the turn), landing dip and sprint carry, on springs (the gun comes up out of the carry faster than it goes down, and `SPRINT_FIRE_READY` is how far up it must be before it fires); handShapeAt: which hand shape shows during a reload, and the one dissolving out
    muzzleFlash.ts    MuzzleFlash draws a turbulent volume per shot, with a profile for each gun and lateral jets for the AWM. FlashPulse times the flame, gun lighting and MuzzleLight. The level uses one point light for shots (with shadows) and grenade blasts (without). When both are lit it shows the brighter one where you stand. warmUp draws its shadow once while dark, with textured and plain stand-ins to compile the shadow shaders before the first shot.
    parts.ts          PartBuilder: builds models from simple shapes, merged into one mesh per material (optionally with texture coordinates in metres; a part with `userData.ownUVs` keeps its own), with a choice per material of which meshes cast shadows
    sniperModel.ts    the AWM-style sniper rifle's model (a .338 Lapua Magnum bolt action at real size, 1230 mm: a round action on a black chassis, a thumbhole stock of two olive polymer halves (its top dipping behind the action, under the bolt's travel; the butt level with the bore, with a flat black cheek pad), an ejection port cut through the receiver's upper right side, a 27" heavy barrel with a muzzle brake, a big trigger guard, the fluted bolt with its round knob, a 5-round box magazine, and a 34 mm scope with a 56 mm objective, turrets and a power ring in two tall rings on a rail, 70 mm over the bore) and its materials: buildSniperParts builds it for the first-person view (Weapon.ts adds the hands, moves the bolt and magazine, and puts the scope's picture on the rear lens `eyepiece`); sniperGeometry merges it once for the soldiers; SCOPE, the muzzle, the ejection port and the magazine's place
    boltCycle.ts      the sniper rifle's bolt cycle on one 0..1 clock (BOLT_DELAY, BOLT_TIME, BOLT_PHASES: reach, lift, back, forward, down, return; BOLT_EJECT; RELOAD_BOLT, the span of a reload from empty in which the bolt is worked): boltAt (the bolt's lift and travel) and handOnBolt
    rifleModel.ts     the rifle's model (a 7.62 mm battle rifle at real size, 1093 mm: one tall receiver under a top cover with a rail, the ejection port over the magazine well, the charging handle on the left, a fixed stock, a 21" barrel bare above its handguard out to the gas block and front sight, a long slotted flash hider, a 20-round steel magazine, a holographic sight) and its materials: buildRifleParts builds it with every part at rest for the first-person view (Weapon.ts adds the hands and moves the bolt, charging handle and magazine); rifleGeometry merges it into one shape per material, once, shared by every soldier
    rifleLook.ts      the BR-7's worn look from Blender (models/br7_battle_rifle.glb, baked by dustline_blender/weapons/scripts/br7_bake.py): loadRifleLook (once, before a match, at most 15 s), dressRifle swaps the first-person rifle's gun meshes for the baked ones; wholeRifle and soldierRifle give the soldiers' rifles the look as one shape
    mp5Model.ts       the MP5A3 from Blender (models/mp5_submachine_gun.glb, baked by mp5_bake.py; its parts body, bolt, mag with its top round, puller, selector, stock, trigger, all in one worn material): loadMp5Look (once, before a match, at most 15 s), splitRearSight (the rear sight's drum cut out of the body as `rear_sight`, so the first-person view can fade it as the sight comes to the eye), buildMp5Parts (a copy for the first-person view, or plain boxes with the same parts if the file can't be had), soldierMp5 (one merged shape for the soldiers); the muzzle, ejection port and bolt travel
    shotgunModel.ts   the Remington 870 Wingmaster from Blender (models/remington_870_shotgun.glb, baked by remington_870_game_bake.py; its parts body, slide (the fore-end, its action bars and the magazine cap's ring), bolt, trigger, in one worn material): loadShotgunLook (once, before a match, at most 15 s), buildShotgunParts (a copy for the first-person view, or plain boxes with the same parts), soldierShotgun (one merged shape for the soldiers), the shell (a red hull and its brass head: the one in the hand, and the spent hull as debris); the muzzle and the ejection port
    viewParts.ts      building blocks shared by the first-person views (guns and grenade): materials (glove, knuckle guard, trim, brass and copper for the pistol's rounds, the pistol's slide, frame and stippled grip), shape shortcuts, gloveHand (adds a posed hand) and ViewArm (a first-person arm, shoulder to wrist: armShape.ts, laid each frame from its hand to a shoulder fixed to the camera, rebuilt only when it moved)
    progress.ts       your rank, kept in the browser (localStorage dustline.progress): loadProgress, addXp, resetProgress, onProgress
    soldierLook.ts    the soldiers' worn look from Blender: loadSoldierLook (the camouflage tile, models/camo_tile.webp), camoTexture (the tile worn in: grime, bleaching, dust), withSoldierCloth (the cloth's shader: maps laid on from three sides in the part's space, dark earth from the ground up), clothMaterial (a sheen, little shine)
    softShapes.ts     the soldiers' soft shapes, each made once and handed out as copies: soft (a padded box: rounded edges, faces puffed out, smooth normals), smoothLimb (a limb as one lathe along a radius profile, domed at both joints), softBand (the belt's oval padded band), ease
    armShape.ts       the arm, shoulder to wrist, shared by the first-person arms and the soldiers: a loft of measured cross-sections (ANSUR II sizes; BARE, radiiAt), the sleeve over it (sleeveRadius, cuffRadius, bandRadius), ArmRig (posed by shoulder, elbow, wrist and the palm's facing: rings blended across the elbow, twist spread down the forearm, the crook kept from folding) and ArmLoft (the surface, UVs in metres round and down the arm)
    sdfMesh.ts        the shape modeller for organic models: signed-distance shapes (round cones, ellipsoids, rounded boxes) with smooth blends, SdfScene (a base and blended groups), meshSdf (surface nets, vertices moved onto the true surface, folded creases fixed)
    hand.ts           the anatomical gloved hand: skeleton, the glove's shape (tapered fingers, knuckles, pads, palm), poses fitted to a held shape (curlFinger and curlThumb, each with an optional tip aim and its weight; seat), the knuckle guard and seams as raised layers; buildHand
    handPoses.ts      every hand pose (first person: rifle, sniper rifle (the right hand round the thumbhole grip and on the bolt knob, the left under the fore-end, open, and holding a magazine), pistol and grenade hands, the rifle's open left hand, the grenade's open left hand, and the pistol's left hand open, holding a magazine, pushing it home and racking the slide; the soldiers' two hands on the player's rifle, moved to where they hold it (`SOLDIER_RIFLE`)), the cache of built hands (posedHand), and prewarmHands, which builds them all and the boot in a worker while the menu is up, keeping each as it arrives
    handWorker.ts     the Web Worker that runs handPoses' buildEach, sending each hand and then the boot as soon as it is built
    gunShapes.ts      the sniper rifle's outlines and measurements (`SNIPER_*`: stock with its thumbhole, fore-end, trigger guard, trigger, grip, magazine, the bolt's knob and throw), the grip, handguard (a deep half under the barrel, 290 mm long, the barrel bare above it) and pistol frame (traced from a side view of the UDP Compact) and trigger guard outlines, the rifle's trigger frame, trigger guard and trigger and the pistol's trigger, and the pistol's slide and magazine measurements and the rifle's charging handle (`RIFLE_CHARGER`), shared by the gun models and the hand fitting
    boot.ts           the soldiers' desert boot (upper, laces with eyelets, lugged sole), built with sdfMesh
    grenadeModel.ts   the M67 grenade model (body, band, fuze, safety lever, pin and ring) at real size; the lever's swept shape (also used for the flying lever)
    grenadeView.ts    the grenade in your hands: keyframed poses for the hold (the left hand resting), the pin pull (the left hand hooks the ring and draws it), holding ready (for the far throw: cocked high on the right, the open left hand reaching out), and the overhand (far) and underhand (near) throws, with the hand opening on release; a throw blends in from wherever the hands are
    grenades.ts       grenades in the world: flown with the shared steps from the server's message (your own shown at once from your numbers, then lined up with the server's), tumbling as they fly; reports bounces for their sound; a hidden one in the scene so the load-time compile covers its shaders
    gunParts.ts       shape helpers for the first-person guns (rounded extrusions with cut-outs and a choice of which edges stay crisp, turned parts, rails, slotted panels) and procedural surface maps, tiled once per repeat and shared (tiledShared) (normal and roughness, including a painted steel one for the grenade, a nitrided slide and a grip's stippled dots)
    debris.ts         spent casings, dropped magazines and grenade levers: instanced, with bounce physics against the level and the contact point, normal and incoming speed along that normal for sound; all cast shadows (casings and levers only in the fine map); each pool draws only up to its last piece
    Effects.ts        tracers, particles (discs, soft glows, and ragged smoke puffs from a noise atlas), impacts by material (sparks, chips, dust puffs), bullet holes (one instanced mesh, the oldest reused first), gun smoke; blood (drops, soft mist, lit wall and floor splatters stretched by the hit's angle, which dry, spread into pools and drip down walls, and fade after 30 s); grenade blasts (flash, fireball, fragments, dust ring, smoke, grit, a scorch mark that fades after 45 s; the light is MuzzleLight's); particle pools that do nothing while none are alive; owns the debris
    barrelHeat.ts     BarrelHeat: a gun's barrel heat (each shot adds a share of what is left to 1; it cools exponentially) and the smoke it gives off (BARREL_HEAT per gun, WISPS: from what heat wisps rise, how many and for how long)
    surfaces.ts       the material at a contact point (masonry, stone, metal, wood, sand) and where to place its sound to avoid muffling it against its own surface
    Audio.ts          the sound mix: places each sound in the world (HRTF panning close by, up to 24 at once, equal power for echoes and far sounds; distance loss of 6 dB per doubling (bullet impacts at full loudness within 3 m and heard to 60 m, as `fix/performance-findings` tuned them), air absorption, the speed-of-sound delay, muffling behind cover, reverb) and plays it; gunshots from close, mid and far recordings crossfaded by distance (distanceMix), and gunshots and blasts echoing off the level (reflections.ts; 3 echoes for another soldier's shot, none added past 48 playing); swaps in the recorded sounds as they decode (soundFiles.ts), their gain trims applied as they play; keeps the synthesized and decoded sounds for the next match; wind and intermittent distant fire after deployment; deafening and ringing ears after a close blast, muffled while dead; a limiter and a soft clip on the output
    audioSynth.ts     every sound synthesized sample by sample, standing in for the recorded ones until they load and for good for the rest (gunshots near and far, off-map bursts, bullet cracks, ricochets, impacts, steps, landings and magazine drops per material, bot grunts, body hits, reload parts, casings, grenade pin, lever, swish, bounces and blasts, wind, the reverb's echo), in several variants each
    audioWorker.ts    runs audioSynth in a Web Worker at the first click (once per page: later matches reuse the sounds), so the game doesn't stall while the sounds are made
    reflections.ts    the echoes of a sound off the level's upright faces (image-source method): where each is heard from, its path, and how much and how brightly each kind of box sends it back; ranked first, then checked for visibility strongest first until enough are found
    soundFiles.ts     written by tools/sounds/build.ts: which sounds have recordings and how many, their gain trims, and where a magazine's seating click or a bolt's or slide's slam falls in them
    menuSound.ts      original metallic button cues and the Mobilisation menu soundtrack; starts on interaction, follows master and menu-music volume, fades on deployment and suspends in a hidden tab or during a match
    textures.ts       canvas-drawn textures (the level's worn, rusty, cracked and stained surfaces, the ruins' windows, the town's plaster walls with rows of windows (townTexture), dry grass, 4 blood splatter shapes, a blood drip, and the blast scorch mark; the soldiers' camouflage is soldierLook.ts's)
    hud.ts            HudState types
  styles.css
```

---

## 7. Known issues and open items

| # | Item | Status |
|---|---|---|
| 1 | The README's "In VS Code" section mentions F5 launch configs (*Play in Edge/Chrome*, *Debug game server*) and a Ctrl+Shift+B task, but the repo has no `.vscode/` folder. | Open |
| 2 | `dev` existed only locally. It was pushed to `origin` on 2026-12-06 so PRs can target it. | Resolved |
| 3 | Node 22 stops getting updates at the end of April 2027. Plan a move to Node 24 LTS, and bump `@types/node` to `^24` at the same time. | Planned |
| 4 | Deliberately held back: `typescript` 7 (a full rewrite of the compiler in Go), `@types/node` 26 (must match the Node version), `concurrently` 10 (optional). | Deferred |
| 5 | The installed Node is 22.23.2. Security releases 22.23.4 and 22.23.5 are available. This is an update on the local machine, not a code change. | Open |
| 6 | **Play Online** doesn't accept a full `http://` or `https://` URL, such as a tunnel link. `Network.connect` (`src/game/Network.ts`) turns `https://example.com` into `ws://https://example.com/ws` and fails with "Invalid server address". The README suggests tunnels, so this should map `http(s)://` to `ws(s)://`. | Open |
| 7 | **Hard bots: adaptive AI (PR 2 of the bot work).** Done in `feat/hard-bot-ai`. The tactics clearly help. The learning works, but in simulation it shows **no measurable gain** over tactics alone (see that change log entry). It needs play-testing against real players, whose habits may be easier to exploit than the scripted test player's, and tuning after that. | Partly done |
| 8 | Pistol leftovers, kept out on purpose to keep the first version simple (for the gunplay update): other players always see a rifle in your hands (the snapshot doesn't say which weapon you hold), and the same goes for bots, which now use the pistol too (its shots sound like a pistol and throw pistol casings, from the rifle the model holds); the kill feed shows the same gun icon for both weapons (grenade kills have their own icon since `feat/frag-grenade-sounds`); and there is no mouse-wheel switching. | Open |
| 9 | Controls leftovers from `feat/controls`: each action has one binding, so the arrow keys and Right Shift no longer move or sprint by default (they can be bound instead); the mouse wheel can't be bound; key names follow the physical QWERTY position (on AZERTY, "W" is the key labelled Z); bindings can be changed only from the main menu, not from the pause screen; Ctrl+W and similar browser shortcuts can't be blocked (the editor warns when Ctrl or Cmd is bound). Bots never crouched: resolved in `feat/realism-pack` (they crouch behind low cover and kneel at long range, §4). | Open |
| 10 | Other players don't show a reload animation and don't drop magazines, because the snapshot doesn't say when someone reloads. Their casings, flash and flash light do show. | Open |
| 11 | Ragdoll leftovers from `feat/ragdolls`: each client simulates bodies on its own, so a body can lie a little differently on each screen; bodies don't collide with each other, with living players or with debris; you don't see your own dead body (your death camera still drops to the ground and turns to the killer, as before; since `feat/crosshair-size-body` you see your living body when you look down, item 17); the body vanishes at once on respawn instead of fading. A player who joins during the intermission is dead until the next match starts, and other players see them lying at their starting position meanwhile (the old death animation did the same). | Open |
| 12 | Blood leftovers from `feat/blood-effects`: each client places its splatters with its own randomness, so they differ a little between screens; splatters were unlit like the bullet holes (resolved in `feat/realism-pack`: they are lit and dry); a splatter that lands where two boxes meet is shrunk to fit one box's face; a dead body leaves no pool of its own beyond the splatters of its hits; there are no wound marks on the soldier models. | Open |
| 13 | Shadow leftovers from `feat/realistic-shadows`: only the level's boxes shade your own gun and hands, so another soldier standing between you and the sun (or a ragdoll, or a dropped magazine) doesn't darken them, and the muzzle flash light doesn't reach them either; the gun is shaded as a whole from 4 points, so a shadow's edge doesn't show as a line across the gun; you had no body, so you cast no shadow of your own (resolved in `feat/crosshair-size-body`: your body casts a full shadow, item 17); sun shadows cover the 80 m arena square only (as before); the softer shadows cost more on the GPU (33 shadow-map reads per pixel, against 5) and this was not measured on real hardware. | Open |
| 14 | Leftovers from `feat/realism-pack`: bullets that hit a player made no impact sound (resolved in `feat/frag-grenade-sounds`: a body hit and a headshot each have their own sound, heard from where they land); bots don't crouch-walk, lean or peek around corners; the ground always sounded like sand (resolved in `feat/frag-grenade-sounds`: footsteps, landings, casings and grenade bounces follow the surface); two players can get the same skin tone (5 tones, picked from the name); soldiers now have about 13,000 triangles each (was 4,200; about 22,000 since `feat/heads-cocking-impact`, item 15), not measured on a real GPU; the impact sounds were checked by their levels, not by ear. Not play-tested by hand. | Open |
| 15 | Leftovers from `feat/heads-cocking-impact`: damage is still set per gun, and the caliber sets only the impact (caliber-based damage is planned); each client works out hit reactions and death falls from the hit message with its own randomness, so they differ a little between screens; faces don't move (no blinking, no talking); a soldier's look (glasses, facial hair, headset, hair colour) comes from their name, so two players can look alike; the head is about 12,000 of a soldier's 22,000 triangles (13,000 before) and adds 6 meshes per soldier (46, was 40), not measured on a real GPU; the left hand has one rigid shape, so its fingers only roughly meet the charging handle and the slide; other players still don't show reloads (item 10). Not play-tested by hand. | Open |
| 16 | Graphics leftovers from `feat/graphics-settings`: the graphics settings can be changed only from the main menu, not from the pause screen, and apply from the next match; VSync off has no frame rate limit to choose (such as 144 or 240); the frame time counter measures the time between frames, not how long the GPU takes. | Open |
| 17 | Leftovers from `feat/crosshair-size-body`. **Your body:** the arms and rifle you see are the first-person ones, so your shadow holds the rifle the way other players see it: it shows no reload, and it shows a rifle even with the pistol out (item 8); the body turns with your view at once, so its feet don't stay planted when you turn on the spot; it doesn't flinch when you are hit (your view does, as before); to show your legs rather than the top of your chest rig, it stands up to 0.34 m behind the camera as you look down (as if your head tipped forward), so with your back to a wall its back (out of sight) is partly inside the wall; it costs one more soldier per frame (about 22,000 triangles, drawn into the sun's shadow map too), not measured on a real GPU. **Crosshair:** the size can be changed only from the main menu, not from the pause screen; the lines stay 2 px thick at every size; the hit markers keep their size. Not play-tested by hand. | Open |
| 18 | Leftovers from `fix/performance-findings`: there is no shadow quality option for weaker GPUs (the soft sun shadows read the 4096 map 33 times per pixel, item 13); the sun's shadow map is still redrawn in full every frame, static level included; the flash light's shadow draws the merged level meshes whole on each of its 6 faces (they span the arena, so they can't be left out per face), which is cheap here but not measured on a weaker GPU; shader stalls at your first shot and at the first shot near a soldier were left over (resolved in `fix/warmup-gaps`); VSync off lets 4 frames wait for the GPU; all numbers come from one Mac (M4 Pro) in headless Chrome; the impact sound was checked by its levels, not by ear. Not play-tested by hand. | Open |
| 19 | Leftovers from `feat/crosshair-types`: the crosshair's colour couldn't be changed (resolved in `feat/crosshair-color`: 6 presets and any custom color); the Dot type doesn't show the gun's spread (the lines and the circle do); the circle grows with spread exactly like the lines' gap, so with a lot of spread (sprinting, in the air) it gets large (up to 160 px across at full size); the type, like the size and the color, can be changed only from the main menu, not from the pause screen. Not play-tested by hand. | Open |
| 20 | Leftovers from `feat/match-settings`, `feat/menu-polish` and `feat/menu-click-sound`: a server that friends join with Play Online always uses 5 minutes and 20 kills unless its first player came through Play Offline (there is no environment variable for the rules); the rules are set when a lobby is created and can't be changed mid-match or from the pause screen; the pause screen's Leave match button doesn't click; the menu's motion and click were only seen and measured in headless Chrome, not on a real screen or by ear. | Open |
| 21 | Leftovers from `feat/hitmarker-options`: the hitmarker options can be changed only from the main menu, not from the pause screen, and apply from the next match (like the other options); Options doesn't play the tick or show the X when you change them; "Red on headshots" off doesn't change a kill's X (bigger and red), which marks the kill; the kill chime has no switch of its own. Not play-tested by hand. | Open |
| 22 | Leftovers from `feat/lean-wall-pullback`. **Lean:** hold only (a Hold/Toggle choice could follow, as for crouch); bots don't lean or peek (item 14); a lean doesn't change your speed or spread; the torso hitbox moves as one box, a rough fit for the tipped torso (the head sphere matches the drawn head closely); other players see your lean through the 30 Hz snapshots, smoothed. **Pull-back:** the crosshair stays up while the gun is raised, and nothing but the pose says why you can't fire; a partly raised gun still fires from your eyes, where the crosshair is; cover lower than your eyes (sandbags, crates) raises the gun only when you aim down at it; other soldiers' raised rifles are worked out on each screen from the snapshots, not sent, so they can differ a little between screens. Not play-tested by hand. | Open |
| 23 | Leftovers from `feat/frag-grenade-sounds`. **Grenades:** bots don't throw grenades and don't run from them; other players don't show the grenade in their hands or the throw (their grenade appears from their hand, and you hear its lever fly off); dying with the pin out loses that grenade instead of dropping it live; grenades bounce off the level only, so they pass through soldiers, ragdolls and debris, and a blast doesn't push ragdolls or debris; the lob aimed level lands about 6–7 m away, inside the 9 m damage radius, so with nothing in between it costs the thrower about 27 health (measured: aim it up for more distance); a blast in mid-air leaves no scorch mark, and scorch marks go on the ground or a box top, never on walls; there are no grenade pickups. the grenade in your hand cants with a lean but isn't pushed back by a wall in front (the guns are). **Sounds:** checked by measuring the output in headless Chrome (every sound plays, distance and cover make it quieter, a close blast muffles and rings), not by ear, so the HRTF panning and the reverb are untested by listening; other players' footsteps are timed by how far they move between snapshots, not by their legs' animation; the sounds take about 0.25 s to make after the first click, and anything in that moment is silent (since `perf/review-fixes`, only in a page's first match). Not play-tested by hand. | Open |
| 24 | Leftovers from `chore/test-suite`. **The required check:** the ruleset `require-test-run` (id 29085177) requires Test Run, from GitHub Actions only, on `dev` and `main`. It also requires the branch to be up to date with its base, and it has no bypass, owner included. A direct push to `dev` or `main` goes through only with commits that already passed Test Run. A pull request opened before the workflow existed gets its first Test Run at its next push. **Not covered by the tests:** anything that needs a browser (rendering, Engine, input, Audio's mixing, the menus) and `server/index.ts`, which starts the server when it is imported (message parsing, HTTP). The browser checks from earlier changes were one-off scripts and are not in the repo. The bot lobby test plays with real randomness, so it checks rules that always hold (positions in the arena, no errors), not exact outcomes. **Found by the tests, not changed:** the comment on `GRENADE.throws` in `shared/constants.ts`, §5 and the `feat/frag-grenade-sounds` entry say a far throw aimed 30° up goes about 38 m. On open ground it lands at about 30 m and stops at about 33 m. The other three figures fit. | Open |
| 25 | Leftovers from `fix/warmup-gaps`: the first-person warm-up draws every part once more while the match loads (about 90 ms here); in the main scene, shaders are compiled at load but set up at their first draw (blood, tracers, the thrown grenade), which didn't show as slow frames here; not measured on a weaker GPU or on Windows, where compiling is slower. Not play-tested by hand. | Open |
| 26 | Leftovers from `feat/realistic-hands-feet`: the hand poses are fixed shapes, so fingers don't move during reloads, on the trigger as you fire, or as the left hand reaches for the pistol's slide (item 15; since `feat/rifle-reload` the rifle's left hand swaps to an open shape as it lets go, item 27; since `feat/pistol-hands-reload` the pistol's left hand changes shape through its whole reload, item 33); if a match starts before the background build finishes (about 2.7 s of work from the moment the game loads), or module workers aren't available, the hands are built at once instead, a one-time stall of about 2.4 s (since `perf/review-fixes` the worker sends each hand as it is built, so an early match builds only those still missing); each soldier gains roughly 25,000 triangles (two hands and two boots) and the first-person view draws about 80,000 for its two hands, not measured on a real GPU; the boot's heel is still a little rounded; the closed grenade hand hides much of the grenade; looking down shows your chest rig rather than your boots (as before, item 17). Not play-tested by hand. | Open |
| 27 | Leftovers from `feat/rifle-reload`: the pistol's reload was redone too (item 28); the right hand doesn't move, so its trigger finger doesn't press the magazine release while the gun cants (the cant alone shows it); the left hand swaps between its gripping and open shapes from one frame to the next; the left forearm still comes close to the camera while the hand works the charging handle (it sits about 30 cm from the eye); other players still show no reload (item 10); the reload times are unchanged (2.6 s from empty, 1.9 s with rounds left; the video's takes about 2.9 s). Not play-tested by hand. | Open |
| 28 | Leftovers from `feat/pistol-reload`: ~~the pistol's left hand keeps one gripping shape throughout~~ (since `feat/pistol-hands-reload` it changes shape: item 33); the right forearm takes a fixed share of the gun's turn rather than an elbow and shoulder working it out, so at the most turned moments the wrist bends further than a real one would; the left hand over the slide is large in the view as it racks; the reload times are unchanged (the video's from empty takes about 2.3 s, the game's 1.8 s); other players still show no reload (item 10). Not play-tested by hand. | Open |
| 29 | Leftovers from `feat/pistol-model` and `feat/pistol-detail`: the pistol's colours are unchanged (a grey steel slide on a dark frame; the reference is blued black all over, and the rifle is tan and black). The grip's stippling is a surface map, not relief (the back strap's checkering is modelled). The slide's markings aren't modelled. The world's dropped pistol magazine has no rounds. The threaded muzzle's 1.6 cm is between the two references (about 2 cm and 1.2 cm). The rack pose (from empty) is as before and still holds the gun close. The third-person soldiers still carry only the rifle. Not play-tested by hand. | Open |
| 30 | Leftovers from `feat/sound-overhaul`: **listened to only by the owner, not by the person who built it** (it was checked by measurement: levels, timing, decoding); since `feat/foley-and-bot-voices`, impacts, movement, bot vocals, brass and magazine drops include recordings. Bullet cracks, ricochets, body hits, shotgun hulls, grenade sounds, the pouch, the palm tap, weapon switches, wind and HUD ticks are still synthesized; the rifle has one magazine-in take, the pistol one magazine-out take (the charging handle has two recordings since `feat/ffsl-remaining-sounds`, item 34); the original rifle and pistol recordings are of an AR-15 and a Walther PPQ; your own shot's recording includes the range it was recorded on, as well as the echoes the level adds; the pistol's "near" takes are both microphones of the same shots, so some variants are alike; other players' guns are heard as the rifle unless they switch (item 8); a browser that can't decode AAC (Firefox on Linux without system codecs) keeps the synthesized guns; echoes are first order only (no echo of an echo) and off box faces only (not the ground or soldiers); headless Chrome runs audio at 16 kHz, so the measurements forced 48 kHz. | Open |
| 31 | Leftovers from `perf/review-fixes`: **heavy fire sounds a little different** and wasn't listened to: echoes are panned with equal power (no HRTF height or front-back cues), another soldier's shot has its 3 strongest echoes (not 6), and past 48 echoes or 24 HRTF sounds playing at once, new ones are left out or panned the cheap way (the limits were picked, not tuned by ear); when a shot and a blast are lit at the same moment, only the one brighter where you stand lights the scene (both did before); the kept sounds stay in memory while the page is open (the same a match held anyway); the frame-time gains (particles, the second light, garbage) weren't measured, only checked to give the same pictures; Easy and Medium bots now aim 5 cm higher, as first intended; what that does to their hits wasn't measured. Not play-tested by hand. | Open |
| 32 | Leftovers from `feat/grenade-throw-animation`: the hands are fixed shapes, so the fingers don't move while the grenade is held or as the left hand reaches out (the right hand still swaps to an open shape on release); the throw keeps its old timing (0.45 s), quicker than the reference's (about 0.9 s from the wind-up to the end of the follow-through); the reference's grenade is a different one, held in the fingers, so the M67 sits a little deeper in the fist with its lever under the palm; the left hand reaching out sits low and left of the aim, and stays there for as long as the throw is held ready; other players still don't see the throw (item 23). Checked in renders of the real first-person view, not play-tested by hand. | Open |
| 33 | Leftovers from `feat/pistol-hands-reload`: the shapes swap from one frame to the next, not blended, so the fingers snap open or closed; the right hand still doesn't move (its thumb doesn't press the magazine release, and its fingers don't shift as the gun cants); the hand is fitted to the magazine and slide only, so at the very end of the push and on the slide it can touch the right hand's fingers; the rifle's left hand still holds its magazine and charging handle in its handguard grip (only the pistol got the new shapes); the press check seen in the video (1:44–1:48) wasn't added; the hip hold is closer than before, which blocks a little more of the view at the bottom right; other players still show no reload (item 10). Not play-tested by hand. | Open |
| 34 | Leftovers from `feat/ffsl-remaining-sounds`: **not listened to by the person who built it** (checked by measurement and in a real match in headless Chrome); the close rifle shots from beside the shooter are picked at random with the ones from in front, not by where you stand relative to the shooter's muzzle, and all are levelled alike (a real muzzle blast is loudest in front); the full rack is a single take; the trigger reset follows any release after firing, so after a quick tap it lands under the shot's ring, and other soldiers' guns make none; the pistol's slide is still separate pull and release takes (the library's full slide cycles weren't downloaded); `X_32` (a clipped, noisy pistol shot at mid distance) and the two revolver files stay unused in the downloads. Not play-tested by hand. | Open |
| 35 | Leftovers from `feat/rifle-proportions`: the receivers' lengths and the grip are unchanged (they are close to real, a few centimetres long); the red dot is smaller, so the window through it is the same size only because the rifle is held nearer when aiming; the hip pose was moved straight towards the eye, not re-posed (you still see mostly the top of the gun at the hip); not play-tested by hand. (The other soldiers' rifle, a separate and blockier model, was replaced by the player's own in `feat/soldiers-same-rifle`.) | Open |
| 36 | Distant soldiers and their rifles now use lighter geometry, including for shadows. Verify the left hand on the handguard and the detail transition by eye during play. | Partly resolved |
| 37 | Leftovers from `feat/bulkier-soldiers`: the camouflage is projected onto each part from the side it faces most, so where a round limb turns from facing front to facing sideways the pattern mirrors itself (it did before too); the dust and grime are spread evenly over the cloth, not gathered where they would be (knees, cuffs, seat); the holster is empty, its shape a box (the soldiers still carry only the rifle, item 29); the ragdoll's collision sizes are unchanged, so a body lies a few millimetres into the ground or a wall; each soldier is about 2,000 triangles and 4 meshes more. Checked in renders only, not play-tested by hand. | Open |
| 38 | Leftovers from `feat/gritty-environment`: the clutter isn't solid, so you can walk through a stone or a tuft, and bullets don't hit it (it is all under 0.35 m, so it can't hide anyone); the film grain and vignette are always on (there is no option to turn them off yet); the weathering's dust and streaks follow simple rules (dust on anything facing up, streaks on any wall), not where the boxes' tops and edges really are; the concrete's pockmarks and tie holes repeat with its 3 m texture; bullet holes and blood don't get the weathering; the menu and other screens drawn outside three.js keep their colours; the barbed wire and power lines are 1-pixel lines, so they shimmer a little far away; about 26,000 more triangles and 9 more draw calls for the level, and a few more noise lookups per pixel, not measured on a real GPU. Not play-tested by hand. | Open |
| 39 | Leftovers from `feat/bot-motion`: a bot that sprints one way and then the other still reverses in about a tenth of a second (about 2 sharp turns per bot-minute, against 20 before), and bumping a wall still stops it at once; aiming at a target that moves sideways fast now trails it a little more while the turn builds up; the easing is the server's, so what other players see still depends on the network smoothing (`feat/net-interpolation`). Measured in simulation only, not play-tested by hand. | Open |
| 40 | Leftovers from `feat/health-regen`: the climb starts the moment health reaches 30, with no wait after the last hit; there is no sound or effect of its own for it (the health bar, the number and the vignette show it); bots don't take it into account when they choose to back off or push. Not play-tested by hand. | Open |
| 40 | Leftovers from `feat/net-interpolation`: other soldiers are drawn 100 ms behind (plus the network's delay), while shots, hits and kills arrive as soon as they happen (footsteps now follow the rendered boots), so a death or a sound can come a tenth of a second before the body gets there; a victim can be hit up to half a second after reaching cover, if the shooter saw them before it (the usual price of lag compensation, kept short by `MAX_UNLAG`); a client could send an older `view` than it saw (up to 0.5 s back), which is not checked (the game isn't cheat-proof); grenades aren't compensated (they fly on the server). Measured on recorded packets from a local match and in simulation, not over a real internet connection and not play-tested by hand. | Open |
| 41 | Leftovers from `feat/soldier-footwork`: a very quick turn on the spot (180° in under a second) still slides the boots a little (13 cm over the turn), as a leg turns at most 57° and trails at most 30 cm before its foot is dragged along; the hips don't turn ahead of the shoulders when turning on the spot; your own body's feet are planted too, which shows only when you look down; checked in renders and numbers from the real `Soldier`, not play-tested by hand. | Open |
| 42 | Leftovers from `feat/fp-motion`: the hand-shape dissolve is dithered (alphaHash), so for its 0.06 s the outgoing shape shows as a speckled ghost (clear in a still frame, a few frames in motion; `HAND_FADE = 0` in `Weapon.ts` turns it off); the hand shapes now have their own copies of the glove materials (a few more materials, the same look at rest: renders at rest are identical); the gun's sway swings back past centre once (by about 4%) when the mouse stops, which some players may not like; not play-tested by hand. | Open |
| 43 | Leftovers from `feat/pistol-guard-port-sight`: the rifle's trigger guard (`RIFLE_GUARD` with its hole `RIFLE_GUARD_HOLE` in `gunShapes.ts`, both clockwise) had the same see-through walls the pistol's had; **done:** fixed in `feat/rifle-fal-holo`, which merged second (the hole passed reversed in `rifleModel.ts`, which has room for it; its walls now face into the opening, 34 of 34); the pistol's frame is now drawn from both sides, a little more drawing work for one small mesh; the black front post is harder to find against dark ground than the orange one was, with only its green dot to catch the eye; checked in renders only, not in the game's first-person view or play-tested by hand. | Open |
| 44 | Leftovers from `feat/shadows`: the fine shadow map is a second 4096 map (2048 on smaller GPUs), about 64 MB more video memory, and a second shadow pass every frame (about +0.4–0.8 ms a frame at 1440×860 on one Mac in headless Chrome, not measured on a weaker GPU; item 18); points in its outer 3 m read both maps; beyond about 12 m (outside the fine map) pebbles and casings cast no shadow, as the wide map's texels and offsets are about as big as they are; a pebble's or casing's shadow is small (a few millimetres to a few centimetres); the paper scraps cast none; the first-person gun's shade (sunlight.ts) still comes from the level's boxes only (item 13); there is no screen-space contact-shadow pass (looked at, not added). Checked in renders of the game's own level and in a real offline match in headless Chrome, not play-tested by hand. | Open |
| 45 | Leftovers from `feat/hands-shorter-fingers` and `feat/hands-fingers-shorter-2`: the soldiers' hands (third person) use the same hand, so their fingers are 20% shorter too (the thumb 10%); that was checked by the tests (fingers round the grip, on the trigger, through nothing), not in renders; where the wrist bends sharply (the rifle's left hand under the handguard), the sleeve's rim is square to the forearm, so on the back of the wrist a little more glove shows than on the palm side; the rifle's left hand is hidden behind its own forearm at the hip (as before); the shapes of the palm and the knuckle guard are unchanged. Checked in renders of the game's first-person view and the 3D viewer, not play-tested by hand. | Open |
| 46 | Leftovers from `feat/post-effects`: the effects cost about +2.3 ms a frame at 1440×860 on one Mac in headless Chrome (ambient occlusion about +1.3 ms), not measured on a weaker GPU (item 18), and both are on by default; with either on, the frame has no MSAA on the screen itself (the level is drawn with 4× MSAA off-screen, the final pass is not); the ambient occlusion is at half resolution and taken from depth only, so thin things (wire, grass blades) get little of it; the muzzle flash's glow is a little wider and redder with the effects on (it is blended in linear light); the haze changes the far side of the arena only a little (`DUST` in `haze.ts`); the effects apply from the next match (item 16). Checked in renders of the game's own level in headless Chrome, not in a real match or play-tested by hand. | Open |
| 47 | Leftovers from `feat/background-sky`: the town is scenery only: it can't be reached, has no collision and casts no shadows (it is outside the sun's shadow maps), and its buildings have no interiors behind the windows; the sun's disc is drawn about 4.5 times its real size; the clouds drift but don't change shape, cast no shadows on the ground, and are not in the sky lighting (the environment map is the cloudless sky, so reflections show no clouds); the fog now reaches full strength at 280 m (was 210 m), which changes the arena itself by under 1%; checked in renders of the game's own level in headless Chrome (about +0.1–0.2 ms a frame), not in a real match or play-tested by hand. | Open |
| 48 | Leftovers from `feat/barrel-smoke`: the smoke is unlit (the same pale colour in sun and shade), so it shows most against dark things in shade and barely against the sky; the wisps rise straight up (no wind); other soldiers' heat is kept on your side from the shots you see, so it can differ from theirs; you can't cool a barrel faster (no overheating or other effect on how the gun shoots); checked in renders of the game's first-person view (one shot, a 10-round burst, a full magazine, moving, aiming), other soldiers' smoke only in the tests and code, not play-tested by hand. | Open |
| 49 | Leftovers from `feat/join-match`: a player on the join screen still takes a place in the lobby (a bot's), and stays on the scoreboard with no kills; there is no limit on how long they can wait; the join screen's camera circles the middle of the arena on a fixed path, so it can look through a tall wall at times; the overview camera and joining were checked in a render of the HUD and by the server tests, not in a running game. Not play-tested by hand. | Open |
| 50 | Leftovers from `feat/sniper-rifle`: the sniper uses Tikka T3 recordings for the report and bolt since `feat/realistic-audio`, with a shared latch click for locking; the scope draws the scene a second time (a 768² picture with 4× MSAA) while you look through it, the main cost of scoping, not measured on a weak GPU (item 18); what the scope shows has no post effects (ambient occlusion, bloom); the glint is seen by other players but bots don't react to it; only Hard bots carry the sniper (Easy and Medium the rifle); a loadout picked mid-match comes only with the next spawn; in the reload the left hand works low in the view, mostly below the gun; the right hand on the bolt is big in the view, as it comes close to the eye; checked in renders of the first-person view (hip, scoped at 4× and 8×, bolt and reload) and by the server tests, not play-tested by hand. | Open |
| 51 | Leftovers from `fix/loadout-gun-pictures`: the loadout's gun icons (`src/components/gunIcons.ts`) are traced once from the models, not drawn from them live, so a change to a gun's outline needs a new trace. `tests/gun-icons.test.ts` fails when a model's length or height no longer matches its icon, but not for a change inside the outline. The tracer (a small Vite page that renders each model side on in flat tones and traces the pixels) lives in the session scratchpad, not the repo, like the weapon viewers. A new primary weapon needs its own trace too. |
| 52 | Leftovers from `feat/realistic-arms`: the first-person shoulders (`SHOULDER_R` in `Weapon.ts`) are not tied to the body you see in shadow, and a long gun's right shoulder follows the butt however far the gun swings (up to about 30 cm in the reload and the sprint carry, further than a real shoulder moves), so the upper arm stays clear of it; in every pose rendered the upper arm and elbow stayed out of view, so the shoulder's place is unchecked by eye; on the sniper the right wrist's last 9 cm of sleeve sits inside the thumbhole stock's frame: the wrist's place comes from the hand's pose on the grip, which this branch doesn't change, and swinging the elbow out doesn't clear it; as before, the soldiers' arms keep the rifle pose (built once and shared), and move only as whole pieces at the shoulder and elbow (hit reactions, the ragdoll); each first-person arm is about 5,000 triangles (only the shown weapon's two are drawn) and is rebuilt (about 2,700 points) in frames where it moves; each soldier's arms are about 2,200 triangles together; checked in renders of the real first-person views and soldiers, not play-tested by hand. | Open |
| 53 | Leftovers from `feat/motion-blur`: only the camera's motion blurs (no per-object velocities), so other soldiers, grenades and debris moving across a still view stay sharp; a point that comes out from behind something blurs only from what is in front, since the picture has no colour behind it; the recoil's kick of the view blurs a little with each shot; the scope's lens picture (drawn after) is not blurred while the world round it is; off by default, and it applies from the next match (item 16); timed on one laptop's GPU (+0.2 ms a frame), not on a weaker one (item 18); checked in renders of the real level, not in a real match or play-tested by hand. | Open |
| 54 | Leftovers from `feat/realistic-faces`: a head is about 15,100–30,200 triangles (median 20,500; was about 11,600–12,100), the most with a full beard's shells, with no lower-detail version for far soldiers; the face's textures take about 0.4 s to make, once, as the first soldier is made (as a match loads), and about 10 MB of video memory with their mipmaps; the head data adds a 316 kB chunk (188 kB gzipped) to the download; the eyes look straight ahead and never blink, and the face has no expressions; the fur's edges are dithered per pixel far off, which may shimmer a little as a soldier moves; regenerating `headMesh.ts` needs MakeHuman's files downloaded (they are not in the repo); checked in renders of the real soldiers and in the viewer, not in a real match or play-tested by hand. | Open |
| 55 | Leftovers from `fix/soldier-gun-ads`: aiming, the cheek and beard touch the stock (1–3 mm; 7 mm on the sniper's cheek riser), the cheek weld; the right sleeve's cuff overlaps the grip by about 3 cm (as on `dev`) and the left glove's cuff is about 9 mm into the handguard; the sniper's scope sits about 30 cm in front of the eye (its rings are placed for the first-person view), though the eye is on its axis; the eyes don't turn in the head, so aiming they look along the head, tipped 17° down, not up the sight line; the head moves up to 7 cm from where it stands (the server's head sphere, 0.24 m, doesn't move); other soldiers aim only when they fire or scope (the snapshot has no aiming flag), so one who aims without firing is shown at the low ready; the hold was checked by rays in 21 poses and in renders (Blender and the game's own), not in a real match or play-tested by hand. | Open |
| 56 | Leftovers from `feat/mp5-in-game`: the MP5's balance is a first guess (5 body hits, about 0.3 s, against the BR-7's 3), not tested in real fights; the soldiers hold the MP5 with the rifle's hand pose moved (its butt sat 6.3 cm high on the shoulder until `fix/soldier-mp5-butt`); (aiming steeply up or down, the butt pad tipped off the chest, 5 cm at 0.5 rad and 9 cm at 1 rad, until `fix/butt-pad-flush`); aimed, the receiver's top fills the bottom of the view; the left hand's cocking shape looks a little clawed; the loadout's Accuracy bar uses the aimed spread, so the MP5's hip-fire lead doesn't show; it uses a Carl Gustav M45 recording since `feat/realistic-audio`; not play-tested by hand. | Open |
| 58 | Leftovers from `feat/remington-870-in-game`: the shotgun's balance is a first guess (after `feat/shotgun-damage`, one shell kills to 20 m, 4 times in 5 at 22 m), not tested in real fights; other soldiers don't work the pump or load shells (their hull comes out with the shot, not with the pump), and their hands use the rifle's pose moved to the 870 (`SOLDIER_SHOTGUN`, `LEFT_ON_SHOTGUN`); the report, pump and shell loading use Benelli Nova recordings since `feat/realistic-audio`; aiming, the eye is 7 mm above the rib (`SG_EYE_HIGH`), so the beads sit 0.4° under the screen's middle, where the pattern centres; the first-person right hand's back shows below the receiver when aiming; not play-tested by hand. | Open |
| 57 | Leftovers from `perf/frame-pacing-and-resources`: the compressed weapon copies are 34 MB to download against 9.4 MB for the WebP exports, so a first load takes longer on a slow connection; not tested on a lower-end GPU, a device without compressed textures, or a real context loss; the switch to simpler distant soldiers was not looked at in play; not play-tested by hand. | Open |

---

## Change log

Newest first. Each entry lists the date, branch, what changed and why, and its status (`staged` → `committed` → `PR #n` → `merged`).

### 2026-12-19 · `feat/cod-ranks`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fcod-ranks)

- The owner asked for a Call of Duty 4 style ranking system: the rank table and promotions from [the CoD4 ranks page](https://callofduty.fandom.com/wiki/Ranks/Call_of_Duty_4:_Modern_Warfare). Kill XP: medium bots 50 and hard bots 100. Easy bots give nothing, "because of the difficulty level". A kill assist is 10. No unlockables for now. Then, in a second message: the XP shown on screen at a kill, the rank at the top of the screen in first person, and a headshot bonus of 25 on hard bots and 10 on medium bots. Asked about human players, the owner chose 100 XP a kill, the same as a hard bot. Later, before the merge, the owner added a headshot bonus of 20 on human players too.
- **The table** (`shared/rank.ts`, `RANKS`): fandom refused automated reading (HTTP 402), and reading it through mirror sites was blocked as getting around that. So the table comes from the owner's copy of the page, a Claude Sheet ("CoD4 Modern Warfare ranks and EP"). It has 55 levels, from Private First Class at 0 XP to Commander at 120,280, and the insignia each level wears.
- **The insignia** (`src/components/RankInsignia.tsx`, new): the owner's Sheet links each rank to a picture on the CoD wiki, some of them the game's own art (`CoD4_1star.png`). Those aren't used. The same insignia, as real US military insignia, are drawn here as SVG shapes:
  - US Marine Corps enlisted: chevrons, rockers, crossed rifles, and a bursting bomb for the Master Gunnery Sergeant.
  - US Army officers: gold and silver bars, oak leaves, an eagle.
  - Generals: one to four stars, and five in a ring for the Commander.
  - Each grade is paired with its ranks as the Sheet pairs them (E1 to E7 and E9, then OF1 to OF11; there is no E8).
- **XP** (`shared/rank.ts`):
  - `killXp`: a hard bot or a human 100, a medium bot 50, an easy bot 0.
  - `headshotXp`: hard bots 25, human players 20, medium bots 10, nothing on easy bots.
  - `assistXp`: 10, on anyone whose kill counts.
  - `rankFor(xp)`: the level, name, XP into the level, XP to the next and the next rank's name.
- **The server** (`server/game.ts`) works out who earned what:
  - Each player keeps who hurt them this life and how much (`damagedBy`, cleared at each death and spawn).
  - At a kill, the killer gets the kill's XP, then the headshot bonus if it was one. Everyone else who hurt the victim that life gets an assist.
  - Nothing is given for killing yourself, and bots earn nothing.
  - Each earner alone is sent `{ t: 'xp', amount, reason: 'kill' | 'headshot' | 'assist', victim }` (`shared/protocol.ts`).
- **Your rank is kept in the browser** (`src/game/progress.ts`, new): localStorage `dustline.progress` (`{ xp }`), as there are no accounts.
  - `loadProgress`, `addXp` (says when it promotes), `resetProgress` and `onProgress` (listeners). The XP stops at the top rank, and a damaged record reads as 0.
  - These are the names agreed with the parallel `feat/player-profile` branch, whose Player screen shows the rank and has a Reset Ranking button.
- **On screen** (`Engine.ts`, `hud.ts`, `Hud.tsx`, `styles.css`):
  - The kill notice shows the XP the kill earned in place of "+1", headshot bonus included ("HEADSHOT Hale +125 XP").
  - An assist shows by the crosshair ("+10 ASSIST").
  - A promotion shows "PROMOTED", the new insignia, the rank's name and its level for 4 s, while you're alive.
  - The rank sits under the timer while you're alive in a match: the insignia, the level, the name, a bar and the XP to the next level.
  - The match's end shows the XP earned in it.
- **Not done:** no Prestige and no unlockables (the owner's "for now"). Other players' ranks aren't shown, as they aren't sent.

**Verification** · `npx tsc --noEmit` clean; `npm test` 538 passed (47 files, with `dev`'s menu music merged in; 532 of 46 before it, run three times: the XP tests wait only until everyone has spawned, so the bots' own fighting can't change them). New: `tests/rank.test.ts` covers the XP rules, the table (55 levels in order), `rankFor` at every threshold, the progress kept, capped, reset and listened to, and every level's insignia. `server-game.test.ts` covers XP by difficulty, the headshot bonus, assists, assists within one life only, and none on an easy bot. `npm run build` OK. In the real game (built and served on a spare port, an offline match against a hard and a medium bot in headless Chrome), a kill and its XP were fed to the client through its own WebSocket. The kill notice read "HEADSHOT Pvt. Kowalski +125 XP". The kept XP went from 19,300 to 19,435, a promotion to Second Lieutenant (level 25) showed with its gold bar, the rank bar read 45 / 1,770 XP, and assists showed as "+10 ASSIST". The headless browser renders too few frames to run the HUD's CSS fades, so the kill notice was photographed with its fade turned off in the test page only; the game's own hit marker is missed by the screenshots the same way.

### 2026-12-19 · `feat/menu-music`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fmenu-music)

- Added Mobilisation, an original 132 BPM military menu instrumental. Its 64 bars last 116.364 seconds and include bass pulses, snare cadences, tom fills, bowed harmonics, brass swells and a quieter middle section. The arrangement and stereo reflections wrap across the loop boundary. The Vorbis asset is 1.75 MiB. All instruments are synthesised locally by the reproducible score in `tools/sounds/build-menu.py`.
- Reworked button feedback with dry metallic snaps, a low chassis knock and gritty settling contacts, following the owner's S.T.A.L.K.E.R. 2 reference. Deploy and Connect add a heavier latch closing. The cues are original synthesis with subtle variation per click.
- Options → Volume now has Master volume and Menu music sliders. Menu music defaults to 45% of its bus level and is saved separately. The master control affects music and clicks. Browsers require a first interaction before playback on a fresh page.
- Music fades in and out, suspends while the tab is hidden or after deployment, and resumes its position on returning to the menu. A download finishing after deployment cannot start playback. A rapid return or repeated input cannot create duplicate loops. The confirmation cue finishes before suspension.
- Verified the real browser controls, saved values, hidden-tab pause and deployment. Six lifecycle tests cover interaction, volume, mute, suspension, delayed downloads and rapid remounts. The standalone preview is `E:/Projects/Dustline-menu-audio.html`.

### 2026-12-19 · `feat/weighty-reloads`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fweighty-reloads)

- The owner asked for the reloads to feel less stiff, in the spirit of Stalker 2's, and to redo them in Blender after some research. They were away, so every question took its recommended answer.
- **Where the reloads live:** the game plays its first-person reloads from keyframes in `src/game/Weapon.ts` (the left hand's path and the gun's offset, with a weight spring), not from Blender actions: the hands are built in code, and the MP5's Blender actions aren't used in the game. So the rework is in the game's keyframes, where it shows.
- **Research:** YouTube refused the reload showcase videos without a signed-in browser, and the owner's account wasn't used for that, so no Stalker 2 footage was studied frame by frame. The rework follows what first-person animation guides give for weight and what Stalker 2's reloads are known for: a camera that rides with the work, a beat of anticipation before each move, arcs instead of straight lines, overlap and follow-through, and nothing ever quite still. The guides read were [MoCap Online's first-person animation guide](https://mocaponline.com/blogs/mocap-news/first-person-animation-guide), [a thread on camera-driven reload weight](https://devforum.roblox.com/t/2503890) and [a set of animation guidelines](https://devforum.roblox.com/t/animation-guidelines-keep-your-animations-well-made/1293802).
- **The cause:** the view never moved during a reload; only the gun did, on keys with long holds where it stood still.
- **What changed, on every gun** (`src/game/reloadLife.ts`, new):
  - **The head follows the work** (`ReloadLook`): the view turns a little towards the left hand as it goes down to the vest, brings the magazine or shell up and reaches for the charging handle or slide, rolls a little with the gun's cant, and is jolted by the gun's hits. A slow spring (1.7 Hz) carries it, eased towards soft limits of about 3–3.7°. It is the view only (`Weapon.look`, added in `Engine.updateCamera`): shots still go where you aim. Measured through a reload from empty: 2.4–3.5° of pitch and 2.9–3.2° of yaw at most on each gun, and level again after.
  - **Never dead still** (`reloadDrift`): breath and a hand's tremor sway the gun by a couple of millimetres and under a degree through the whole reload, fading in and out with it.
  - **Holds become arcs** (`settleInHolds`): every long span between two gun keys gets a key in its middle, sunk up to 7 mm with the muzzle dipping 1.8°, so the gun sags as it is held up and lifts again for the next move. The left hand rides in the gun's space, so its grip on the magazine, handle and slide is unchanged.
  - **Anticipation and follow-through** (new heft hits): the gun sags onto the right hand as the left lets go, and is caught as the left takes hold again (in tactical reloads too); the charging handle, slide or cocking handle drags it back as it is pulled. The weight springs are a little looser (damping 0.48–0.55 from 0.55–0.65), and the AWM is slower (2.7 Hz) as the heaviest. The 870 rolls its loading port towards each shell and back as it clicks home.
- Timings, sounds and what each reload loads are unchanged.

**Verification** · `npm run build` and `npm test`, with new tests for `reloadLife.ts` (the holds' settle, the sway's size and smoothness, and the head's rest, limits, roll, hits, return and frame-rate independence). In the real game, every gun's reload from empty and with rounds left was filmed frame by frame at 30 fps before and after (headless Chrome, the frame loop stopped and the clock stepped), and the head's turn was measured through each reload from empty at 60 fps. The films are side by side on a private comparison page for the owner (https://claude.ai/artifact/H1JPFsWJ183yjdw2xWhpJz).

### 2026-12-19 · `fix/reload-switch-exploit`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afix%2Freload-switch-exploit)

- The owner reported that switching weapons quickly made reloads much faster. A switch already cancelled a reload with no rounds added, and the next reload took its full time, so the BR-7, MP5 and pistol were not affected. The owner confirmed it was the 870 and asked for the pump skip on it and on the AWM to be fixed.
- **870 from empty:** the first shell counted as loaded once it was in the tube, before the pump chambered it. Switching away and back then left a round you could fire without pumping, and the next reload skipped its pump and second lift. Now that shell counts only once the pump is done (`shellsLoaded` in `shared/constants.ts`), so a reload cut short before then leaves the gun empty.
- **870 and AWM after a shot:** a weapon switch, or taking out a grenade, dropped the pump or bolt, so you could fire as soon as the gun came back up. Now a gun put away with its action half-worked keeps it (`unworked` in `Engine.ts`). Once the gun is back up the pump or bolt is worked from the start, with its sound, throwing the case out if it is still in. The gun can't fire until that is done. Starting over makes a mid-bolt switch about 0.5 s slower on the 870 and 1.1 s on the AWM than not switching. Respawning clears it.

**Verification** · `npm run build` and `npm test` (506 tests, with new ones for `shellsLoaded`). In the real game, with the frame loop stopped and the gun stepped at a fixed 60 fps clock: an 870 shot followed by a switch to the pistol and back fired again at 1.05 s, against 0.92 s untouched. A grenade out and back fired at 1.15 s. An AWM shot followed by a switch fired at 1.65 s, and a switch with the case already out at 2.40 s, against 1.45 s untouched. An 870 reload from empty switched away after the first shell came back empty.

### 2026-12-19 · `feat/muzzle-flashes`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fmuzzle-flashes)

- The owner requested more realistic muzzle flashes. The [photographs in Interior Ballistics of Guns, figures 5-4 to 5-6](https://www.mori.bz.it/Balistica/U.S.ARMY%20Interior%20ballistics.pdf#page=143) guided the narrow primary jet and the larger, irregular flare farther out. [Sensors to Support the Soldier, p. 52](https://irp.fas.org/agency/dod/jason/sensors.pdf#page=58) puts a rifle flash on the scale of a few milliseconds. For visibility at game frame rates, ignition gets one render even after a slow frame, followed by a 30 ms fade.
- Each shot samples a different part of a shared 32³ noise texture. The shader takes 16 steps through a box at the muzzle, so the flame has depth from the side, from the front and through the sights. The AWM also vents at the two sides of its existing brake. The sizes and brightness of all five weapon profiles are artistic choices.
- Local shots and shots from other players and bots use the firing weapon's profile. The flame and the lights on the hands and nearby surfaces share the shot's strength and timing. Smoke starts at varying distances and only some shots throw visible grains of burning powder. Your own tracer starts slimmer and farther out so the streak does not cover the flash up close.
- Tests cover slow frames, synchronised light decay, hiding and firing again, and switching between a sniper rifle and an MP5. No weapon meshes, hit detection or network messages changed.

### 2026-12-19 · `feat/foley-and-bot-voices`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Ffoley-and-bot-voices)

- The owner requested new bullet impacts, bot deaths, magazine drops, falling casings and movement sounds. Added 87 CC0 clips to the existing 135. The full bank is 1.89 MiB. The build tool mixes generated cracks, grit and resonance into selected recordings before encoding. The recipe and credits cover each take.
- Bullet hits, magazine drops and boots use separate sounds for sand, wood, steel, concrete and masonry. Impact sounds start 1 cm outside the struck face so the surface itself does not muffle the sound on the near side.
- The debris simulation supplies each bounce. Its contact point and normal identify the surface, even on a vertical wall. The speed into that face sets the volume. A brass strike uses a single recorded contact, a shotgun hull has its own hollow sound and sand damps both. Magazine pitch varies by weapon.
- Local and remote boot contacts follow the animated stride. Crouching is quieter, sprinting uses running takes and cloth movement follows the step. Jump landings have a separate set of recordings. A dying bot plays one of six short vocal takes at head height, followed by its body hitting the ground. Human players keep their existing death sounds.
- **Verification** · Production build and 504 tests across 44 files passed. Chrome decoded all 222 clips and rendered a 27-second stereo preview at 48 kHz, peaking at −3.6 dBFS. A second check with all 222 downloads failed on purpose exercised the fallbacks, a bot and human kill, and debris bouncing off a container and the ground. Checked by measurement only. The impacts combine recorded material sounds and synthesis.

### 2026-12-19 · `feat/realistic-audio`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Frealistic-audio)

- The owner asked for more realistic sound effects and distant gunfire in the background. The MP5, sniper and shotgun now have their own recordings from behind the gun and at three distances. The closest matches in The Free Firearm Sound Library were the Carl Gustav M45, Tikka T3 and Benelli Nova. A shot keeps the same pitch across its distance mix and wall echoes. The sniper bolt, pump and shell loading use recordings timed to the hands.
- After deployment, a distant burst or single shot comes through the wind after 2–5 seconds, then every 6–15 seconds during play. The audio clock drives it. A low-pass filter, gentle stereo pan and reverb keep it distinct from enemy positions. It follows game volume and muffled hearing. The 70 new CC0 clips include six bursts from the M45 and PPSh. The 135 clips total about 1.46 MiB, with synthesized alternatives if decoding fails.
- Generated sounds now include boot scuffs, grit and shorter metal resonances. Ricochets have shorter, rougher whistles. Filtered noise carries more of the weight of blasts and fallback gunfire. The output curve now uses Web Audio’s −1 to 1 input range, removing a 6 dB boost that drove shots into saturation. The wind is also a little quieter.

**Verification** · Production build and 502 tests across 44 files passed. In a headless Chrome offline match all 135 clips decoded, no background shots started on the join screen, distant fire started after joining and the audio context closed on leaving. A scripted 48 kHz stereo render with map echoes peaked at −0.4 dBFS. Checked by measurement only. The recordings approximate the in-game models and the final balance still needs a listening check.

### 2026-12-19 · `fix/no-hit-glow`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afix%2Fno-hit-glow)

- The owner asked: "i don't want the enemies to glow red when you hit them. please remove this feture." Other soldiers no longer turn red when hit. `Soldier.hit` used to light every material of the soldier (body, gear and rifle) red for 0.15 s, fading out; the timer (`hitT`), the tint and its reset on respawn are gone (`src/game/Soldier.ts`).
- Nothing else about a hit changes: the body is still shoved by where and how hard it was struck (`hit`), and only `Soldier.ts` is touched.
- Each soldier still has its own copy of the rifle's materials, which the tint needed. They no longer have a purpose and could be shared again in a later change; this one doesn't change them. §6 (`Soldier.ts`) is updated.

**Verification** · Production build and all 500 tests across 44 files passed locally. The game was not opened.

### 2026-12-19 · `feat/shotgun-damage`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fshotgun-damage)

- The owner found the 870 underpowered and asked: "For the shotgun double the damage it has." Each of its 8 pellets now does 38 instead of 19 (`SHOTGUN.damage` in `shared/constants.ts`): 304 when all strike, 57 a pellet to the head. The falloff is unchanged (from 6 m to a quarter at 30 m), so a pellet does 9.5 past 30 m. Up close three pellets kill.
- One shell aimed at the chest of a standing soldier (perfect aim, 4,000 patterns from `pelletDirs`, the game's body box and head sphere): before, it always killed out to 12 m and half the time at 15 m; now always out to 18 m, 99% at 20 m, 80% at 22 m, 12% at 25 m and never past 28 m. The same simulation reproduced the old figures.
- The loadout card's damage bar was already full and doesn't change. Bots play the shotgun as before: they still close to 9 m, and their switch to the pistol to finish someone (`choosePistolForFinish`, only within 10 m) already judged a shell enough there. Comments in `shared/constants.ts` and `server/bot.ts` give the new ranges; §5 and §7 (item 58) are updated.

**Verification** · Production build and all 500 tests across 44 files passed locally. The game was not opened.

### 2026-12-18 · `feat/medium-bot-tactics`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fmedium-bot-tactics)

- Medium and Hard now share `TacticalBot` (renamed from `HardBot`): all four primaries, pistol finishes, close-range sniper switches, burst cadence, early cover reloads and weapon-specific engagement ranges. Easy retains its simple controller.
- Medium tactical strength is 0.625: slower decisions/reactions, shorter awareness/memory, weaker threat priorities, reduced flanking and danger avoidance, and fewer vantage candidates. Hard remains at 1. Medium can use learned styles, but only Hard lives train style scores.
- Medium aiming proficiency is 0.85: 15% slower turning/settling and inverse precision scaling for angular error/spread, including scoped and moving shots. Pre-aimed accuracy uses the same relative factor independently of tactical reaction bonuses. Ratios describe tuning, not measured intelligence or win rates.
- Added 37 deterministic difficulty and weapon-handling regressions, and updated the lobby loadout test and current documentation.

**Simulation** · Twelve server-only runs (four each with eight Medium, eight Hard, or four of each), 120 simulated seconds per run, seeds 7501–7504 and no rendered client. Mixed lobbies swapped difficulty assignments across weapon slots: Medium scored 111 kills and Hard 155. Every configuration fired all four primaries plus the pistol; all player states remained finite. Local tick p99 was 0.253 ms (Medium), 0.202 ms (Hard) and 0.190 ms (mixed), against a 33.3 ms server tick budget. These short simulations do not measure client frame time or guarantee a win-rate ratio.

**Verification** · Production build and all 500 tests across 44 files passed locally. The game was not opened.

### 2026-12-18 · `test/animation-regressions`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Atest%2Fanimation-regressions)

- Added 23 regression cases for the animation update: recoil onset, burst momentum, strength, reset and frame-rate independence; wrist keyframes, quaternion sign equivalence, angular velocity continuity and held poses; stride-driven camera/hand movement, phase wrapping, landing strength and aiming suppression.
- Smoke tests compare motion, growth and opacity at 30/60/144/240 FPS and through a slow frame. Muzzle-flash tests cover slow-frame visibility, normal expiration and switching away/back. Ragdoll tests exercise the real solver and bound scene objects to check interpolation between physics steps, matching poses across frame rates and immediate display of settled bodies.
- Temporarily removed six behaviors individually (burst momentum accumulation, shared stride phase, wrist tangent continuity, analytic smoke drift, first-frame flash protection and ragdoll interpolation). Each was caught by assertions; all production code was restored. The burst check was strengthened after the first mutation exposed a weak assertion.

**Verification** · Production build and all 463 tests across 43 files passed locally. Tests run in Node without opening the game. Canvas stubs cover texture painting only; these tests check animation state and transforms, not visual quality or GPU/display frame pacing.

### 2026-12-18 · `feat/animation-continuity`

**Status** · [Pull request and merge history](https://github.com/AlexMarinescuTM/Dustline/pulls?q=is%3Apr+head%3Afeat%2Fanimation-continuity)

- The legs drive the camera bob, weapon movement and footstep sounds. Boots carry their heel height, toe angle and speed into the swing. Soldiers shorten their steps when reversing direction, tuck their legs through a jump and absorb the landing with their knees.
- Crouching, leaning and bringing up the sights use springs. The weapon camera now follows the sights even when the AWM keeps the world view wide. The death camera starts from the last live view. Falling bodies interpolate between the solver's 120 Hz steps.
- Guns lower before a switch and rise along an arc. Visible recoil builds from an impulse and recovers between shots. Reloads and throws carry wrist rotation through intermediate poses. A thrown grenade starts at the release pose with the orientation it had in the hand.
- Smoke drifts and rises consistently across frame rates. Tracers cover the distance travelled during a frame and flashes survive a slow first frame. Casings and magazines ease into their resting angles.
- Menu dust enters from the edges. Menu labels and HUD bars move with transforms. Reduced motion uses fades for HUD notifications.

**Verification** · Production build and all 440 existing tests passed locally. Reviewed selected frames of the menu, BR-7 to M9 switch, BR-7 reload and M67 throw in headless Chrome with simulated pointer lock. These captures cover individual poses and do not measure display frame pacing.

### 2026-12-18 · `feat/bot-weapon-tactics`
**Status:** merged into `dev` ([PR #129](https://github.com/AlexMarinescuTM/Dustline/pull/129)), after the required Test Run check passed.

Reworked bot combat decisions around the full primary roster and added practical cover and peeking behavior.

- Hard bots now rotate evenly through the BR-7, MP5, 870 and AWM by lobby slot. Their existing weapon-specific ranges remain in place: the MP5 closes to 12 m, the 870 to 9 m, and the AWM keeps its close-range pistol transition.
- Medium and Hard can draw the pistol with one primary round left when a close, low-health target is likely to die within two pistol hits and the primary's remaining shot is unlikely to finish them. This avoids starting a long reload at the wrong moment.
- During a fight reload, bots look for nearby cover and move behind it if one is reachable, then crouch and wait for the reload to finish. Existing Hard retreat and early reload behavior remains active.
- Bots now use the game's wall-limited lean only when it opens a line of sight around an obstruction, and return upright when the view is clear or combat ends.
- Bot shot spread is 20% wider and aim error settles 20% more slowly, reducing aiming skill without changing player weapon damage or fire rate.
- Research into shooter AI emphasizes situation-based decisions around ammunition, exposure and cover, and a peek/fire/return loop. This change applies those ideas within Dustline's existing A* navigation, cover checks and state logic; it does not add squad coordination. References: [Guerrilla Games' layered FPS bot system](https://www.guerrilla-games.com/media/News/Files/VUA07_Verweij_Hierarchically-Layered_MP-Bot_System.pdf), [cover and peek behavior tutorial](https://plasmatechdev.co.uk/Tutorial_FpsGruntAdvanced.html).

Files: `server/bot.ts`, `server/hardBot.ts`, `tests/server-game.test.ts` (Hard primary roster), `dustline.md` (§4, this entry).

*Verification:* `npm run build` passes; `npm test` passes (440 tests); GitHub Test Run passed on the PR.

### 2026-12-18 · `fix/shotgun-reload-damage`
**Status:** merged into `dev` (PR #128), after the required Test Run check passed.

The owner played the 870 (`feat/remington-870-in-game`) and found two problems. The reload didn't work like a real pump gun: from empty it loaded all four shells and only then pumped, so you couldn't fire until it was done. They asked for the first shell to be pumped into the chamber before the rest go in. And the damage was too low: they asked for at least 25% more.

**The reload** (`shared/constants.ts`: `shellStages`, `shellStepAt`, `fullLoad`, `reloadPlan`, `shellReloadTime`):
- From empty: up, the first shell into the tube, back to the fore-end and the pump worked to chamber it, then up again for the rest, and down. You can fire from 1.45 s in.
- With rounds left nothing changed: up, the shells into the tube, down.
- A shell gun now always fills to 4 + 1 and spawns that way (players and bots). Before, it spawned with 4 and a reload from empty stopped at 4, so only a top-up reached 5.
- Pressing fire stops the reload after the shell in hand (from empty, not before the first shell is chambered), and the click is kept: the shot goes as soon as the reload has ended (`Engine.ts`, `shotAfterReload`). Before, the click only stopped the reload and you had to click again.
- The first-person stages (`Weapon.ts`), the shells counted as they go in (`Engine.ts`) and the sounds (`Audio.ts`) all follow `shellStages`.

**Damage:** 19 per pellet, up from 15 (+27%): 152 a shell when all strike. Simulated against the server's hitbox, aimed at the chest: one shell always kills out to 12 m and about half the time at 15 m (before: 10 m and half the time at 12 m). Past 30 m a pellet does 4.75.

**Tests:** `constants.test.ts`: the reload's steps (from empty: a shell, the pump, then the rest), `fullLoad`, the shell reload plan from empty (5 shells, 4.05 s). 440 tests pass.

*Checked:* the type check, the build and the tests pass. Renders of every step of the reload from empty, the fore-end pulled back mid-pump. In a real offline match, read off the ammo counter: it spawns with 5; from empty the first shell goes in at 0.3 s, the count holds at 1 through the pump, then the other four go in 0.5 s apart, ending at 5; with 4 left it tops up to 5; firing during the pump of a reload from empty fires the moment the pump is home; firing during a later shell loads that shell and then fires. No console errors. Not play-tested by hand.

Files: `shared/constants.ts`, `server/bot.ts`, `src/game/Engine.ts`, `src/game/Weapon.ts`, `src/game/Audio.ts`, `tests/constants.test.ts`, `README.md`, `dustline.md` (§5, §7 item 58, this entry).

### 2026-12-18 · `feat/remington-870-in-game`
**Status:** merged into `dev` (PR #127), after the required Test Run check passed.

The owner asked for the Remington 870 (`remington_870_field.blend`, as remodelled in `art/remington-870-remodel` and worn in `art/remington-870-wear`) to go into the game as a primary. It is the fourth, picked in Loadout like the others.

**The gun's numbers** (`shared/constants.ts`, §5): `SHOTGUN`, `'shotgun'` in `WeaponId`, `PrimaryId` and `PRIMARIES` (BR-7, MP5, 870, AWM), and the caliber `'12ga'`. `WeaponStats` gains three optional fields: `pellets` (how many a shell throws and how wide the pattern is), `shells` (reloaded a shell at a time: the times up, per shell, down and to pump from empty) and `action` (the pump after each shot). `reloadPlan` now also says how many shells a shell reload loads (as many as fit, no more than the reserve) and times it (`shellReloadTime`). `pelletDirs` gives a shot's pellets from a seed: one near the middle and the rest in a ring, every other one nearer the middle.

**Server** (`server/game.ts`, `shared/protocol.ts`): `shoot` carries the seed, `shot` the other pellets' ends (`PelletEnd`); `fire` traces every pellet and sends one `hit` per body struck, with its pellets' damage added up (§4). **Bots** (`server/bot.ts`, `server/hardBot.ts`): Medium bots in slots 3 and 7 and a Hard bot in slot 4 carry the 870; with it they close to 9 m (`SHOTGUN_RANGE`), fire one shot at a time, reload in cover below 3 and count 1 as low.

**The model in the game.**
- `dustline_blender/weapons/scripts/remington_870_game_bake.py` (new): bakes the .blend's worn Cycles materials into three 2048² textures (`textures/remington_870_shotgun_{basecolor,roughness_metalness,normal}.png`) and exports `src/game/models/remington_870_shotgun.glb` (3.0 MB, 19,410 faces): the parts body (with the safety and the action bar lock), slide (the fore-end), bolt and trigger, in the gun's own space, the receiver's back at the origin, the bore on z. The model itself is unchanged.
- `src/game/models/gpu/remington_870_shotgun.glb`: its compressed copy (`tools/compress-weapons.py`).
- `src/game/shotgunModel.ts` (new): loads it before a match, as the MP5 does (plain boxes stand in if it can't be had), and makes the shells.
- `remington_870_icon.py` (new) traces the loadout icon; the loadout has four cards (`styles.css`), the 870's "Pump action · buckshot, close range · 4 + 1 shells", its damage bar for the whole shell.

**First person** (`src/game/Weapon.ts`, `handPoses.ts`, `gunShapes.ts`, `Engine.ts`).
- The right hand round the stock's pistol grip, the index finger's pad on the trigger (`shotgunRight`; low on the grip so it stays under the comb), the left under the fore-end, the fingers up its right side and the thumb up its left (`shotgunLeft`).
- Aiming puts the eye 22 cm behind the receiver and 7 mm over the rib (`SG_EYE`, `SG_EYE_HIGH`): the front bead on the target over the rib and the receiver's top.
- After each shot the left hand pulls the fore-end back and pushes it home, and the bolt goes with it (`PumpRig`, `pumpAt`); the hull flies out at 45% of the stroke (red, with its brass head, `debris.ts` `shotgun`). A reload asked for meanwhile waits for the pump.
- The reload, a shell at a time: the gun comes up and rolls right, the loading port towards the left hand, which takes a shell from the belt, pushes it up through the port into the tube, and goes back for the next (`shotgunOpen`, `shotgunShell`); the rounds count up as each shell goes in. From empty it pumps the action at the end to chamber one. A fresh press of fire stops it after the shell in hand.
- The pellets: your own shot predicts all 8 impacts, with tracers and impact sounds for the first three; others' shots draw every pellet's impact.
- Barrel heat and smoke (`barrelHeat.ts`), a bigger muzzle flash, kick 1.5.

**Sound** (`Audio.ts`): the rifle's recorded shot pitched down to 66% and 25% louder, heard to 450 m; the pump (back and home) and each shell going in are synthesized, timed to the animation.

**Soldiers** (`Soldier.ts`): other players and bots carrying it show it in its Blender look. The trigger sits where the rifle's is (`SOLDIER_SHOTGUN`), the left hand moves forward to the fore-end (`LEFT_ON_SHOTGUN`), and aiming the head comes down to its rib (`AIM_HEAD.shotgun`): the recoil pad's toe sits where the BR-7's is, within 4 mm at every aim angle and crouched, flat on the chest. Until the model has loaded they show the BR-7.

**Tests** (all passing):
- `tests/shotgun-look.test.ts` (new).
- `constants.test.ts`: the shell reload plan, `pelletDirs`, `isPrimaryId`.
- `server-game.test.ts`: the pellets follow the seed, one hit per body (a shell to the chest at 5 m kills), the pump's rate; which bots carry what.
- `hands.test.ts`: the 870's poses build, and the trigger finger rests on the trigger.
- `soldier-hold.test.ts`: the soldiers' 870 butt and rib.
- `gun-icons.test.ts`: the 870's icon, its size from the model.

*Checked:* the type check, the production build and the tests pass. Pictures of the first-person view (hip, aimed, the pump, every stage of the reload, close-ups of each hand) and of soldiers holding it from the side, front and close. A real offline match against bots: picked the 870 in Loadout, aimed, fired, pumped and reloaded (5 / 21 after loading 3), with no console errors. It has not been play-tested by hand. §7 item 58 lists what is left.

Files: `shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `server/bot.ts`, `server/hardBot.ts`, `src/game/shotgunModel.ts` (new), `src/game/models/remington_870_shotgun.glb` (new), `src/game/models/gpu/remington_870_shotgun.glb` (new), `src/game/Weapon.ts`, `src/game/handPoses.ts`, `src/game/gunShapes.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/Audio.ts`, `src/game/debris.ts`, `src/game/barrelHeat.ts`, `src/App.tsx`, `src/components/gunIcons.ts`, `src/components/Loadout.tsx`, `src/styles.css`, `dustline_blender/weapons/scripts/remington_870_game_bake.py` (new), `remington_870_icon.py` (new), `textures/remington_870_shotgun_*.png` (new, 3), `tests/shotgun-look.test.ts` (new), `tests/constants.test.ts`, `tests/server-game.test.ts`, `tests/hands.test.ts`, `tests/soldier-hold.test.ts`, `tests/gun-icons.test.ts`, `README.md`, `dustline.md` (§4, §5, §6, §7 item 58, this entry).

### 2026-12-18 · `art/remington-870-wear`
**Status:** committed as `16be5a6`.

Matched the Wingmaster's Blender materials to the shared wear used on the other Dustline weapons. The receiver, barrel, bolt, trigger-group alloy and vent rib now receive the shared chipped finish, fine scratches, roughened rubs and grime; walnut stock and fore-end receive scuffs, dirt in cuts, and the same packed scratch pattern. The common `field_wear.py` now recognizes the 870's alloy and rib materials too. Saved a pre-wear render for comparison and refreshed the 3D viewer; its clean 870 below is the prior scene, for material comparison.

Files: `dustline_blender/weapons/remington_870_field.blend`, `dustline_blender/weapons/scripts/remington_870_model.py`, `dustline_blender/weapons/scripts/field_wear.py`, `dustline_blender/weapons/glb/remington_870_field.glb`, `dustline_blender/weapons/previews/remington_870_field_*`, `dustline.md` (§6 file map, this entry).

### 2026-12-18 · `art/remington-870-remodel`
**Status:** merged into `dev` (PR #125), after the required Test Run check passed.

The owner asked for the Remington 870 in `remington_870_field.blend` to be modelled correctly, after some research. The PR #124 prop was a block receiver with flat plates stuck on, a wire trigger guard hanging low, a straight fat stock with no grip or comb, a short round fore-end and a thin magazine tube. It is replaced by a new model of the 870 Wingmaster, 12 gauge, with a walnut stock and a 26 in vent-rib barrel.

**The research.**
- **Overall figures** for a Wingmaster: 46.5 in long with a 26 in barrel, a 14–14.25 in length of pull, and the comb 1.5 in and the heel 2.5 in below the rib. It has a vent rib with a white front bead and a silver mid bead, a crossbolt safety, a 4-round tube magazine, polished blue and satin walnut. Sources: the Gun Tests Wingmaster review (specification table), Sportsman's Warehouse's 26 in listing, Wikipedia's Remington Model 870 article and Remington's 870 page.
- **Proportions.** Nobody publishes the receiver's size, so the proportions were measured off a square-on photograph of an 870 field gun: [Remington 870 Fieldmaster](https://commons.wikimedia.org/wiki/File:Remington_870_Fieldmaster.jpg), Burnyburnout, CC BY-SA 4.0. It was scaled by the gun's 46.5 in length (0.30 mm a pixel).
- **Checks.** The photograph's barrel (26.0 in to the breech face) and length of pull (14.3 in) agree with the specification. A second photograph, of an older 870 with the action shut ([Remington 870 Wmaster](https://commons.wikimedia.org/wiki/File:Remington_870_Wmaster.jpg), same author and licence), puts the fore-end's rear 3.4 in ahead of the receiver, which is the pump's stroke. Its receiver shape matches the first photograph's.

**The model** (`dustline_blender/weapons/scripts/remington_870_model.py`, new; it replaces `remington_870_prop.py`). It is 1176 × 181 × 46 mm, in millimetres, with the bore on the Y axis and y = 0 at the receiver's front face. Its parts:
- **Receiver:** milled steel, 189 × 60 × 36 mm. It has flat sides with a crease low down, a rounded top swept down into the stock, the ejection port on the right only (75 × 19.5 mm) with the polished bolt in it, and the loading port and carrier (with its U cut-out) underneath. The two trigger plate pins go through it, and REMINGTON / WINGMASTER / MODEL 870 is marked on the left.
- **Trigger group:** an alloy trigger plate and guard with the long front sweep, the trigger, the crossbolt safety behind it (its red band on the left, set to fire), and the action bar lock at the guard's left front.
- **Barrel:** 660 mm (26 in) from the breech face, 22 mm thick at the receiver and 20.3 mm at the muzzle. It has a Rem Choke tube, a vent rib on posts every 2 in, a white front bead and a silver mid bead.
- **Magazine:** a 7/8 in tube 30.5 mm under the bore, with the barrel's ring over it and the magazine cap.
- **Fore-end:** walnut, 177 mm, on the twin action bars. A channel runs along its top for the barrel, and it has a pointed checkered panel on each side.
- **Stock:** walnut, with the comb, the pistol grip (its end cut square, with a black cap fitted to it) and checkering on both sides of the grip. Its outline was checked against the photograph. There is a 19 mm black recoil pad.
- **Materials:** procedural Cycles: blued steel, satin walnut with its grain, 20-lines-an-inch checkering, and a serrated rib top.
- **Moving parts:** objects under named empties: `slide` (fore-end, action bars; 86 mm of travel, in the root's `slide_travel_mm`), `bolt`, `trigger`, `safety`, `action_bar_lock`.
- **Running it** makes the .blend, nine previews (side, left, hero, receiver right and left, underneath, the fore-end and cap, stock, down the rib) and the GLB (flat PBR colours for the viewer). It reports the length, the length of pull and the drops: 46.3 in, 14.4 in, 1.57 in and 2.46 in.

**Also:**
- `previews/remington_870_field_before.png` is now the PR #124 prop, for comparison.
- `previews/remington_870_field_viewer.html` is the §1 rule 9 viewer. The old prop shows below it, and it moves the pump, trigger, safety and action bar lock.
- The PR #124 entry below is marked merged.

The 870 is still only a Blender model; the game doesn't use it.

Files: `dustline_blender/weapons/remington_870_field.blend`, `dustline_blender/weapons/scripts/remington_870_model.py` (new), `dustline_blender/weapons/scripts/remington_870_prop.py` (removed), `dustline_blender/weapons/glb/remington_870_field.glb`, `dustline_blender/weapons/previews/remington_870_field_*` (9 renders, 6 of them new, the before render and the viewer), `dustline.md` (§6 file map, this entry, the PR #124 entry).

### 2026-12-18 · `art/remington-870-reference`
**Status:** merged into `dev` (PR #124).

Rebuilt the Remington 870 prop from the owner's supplied [Varuste product photo](https://varuste.net/tiedostot/1/kuva/tuote/alkuperainen/5309155.jpg). Replaced the synthetic furniture with a sculpted walnut stock and pump, black recoil pad, compact rounded receiver, long blued barrel and low vent rib; adjusted the proportions to the reference. Re-rendered the Blender scene and GLB and updated the standalone viewer. The old synthetic-stock render is saved beside the new views for comparison. This remains a visual prop and is not connected to gameplay.

Files: `dustline_blender/weapons/remington_870_field.blend`, `dustline_blender/weapons/scripts/remington_870_prop.py`, `dustline_blender/weapons/glb/remington_870_field.glb`, `dustline_blender/weapons/previews/remington_870_field_*`.

### 2026-12-18 · `feat/remington-870-prop`
**Status:** merged into `dev` (PR #123), after the required Test Run check passed.

Researched the Remington 870's exterior profile from Remington's [870 series page](https://remington-arms.com/870-series/) and a [left-side reference photo](https://teamhcso.com/getattachment/75a78f41-7754-4eb9-aee7-9d97d2069466/bid-2-19-q-a.pdf#page=8). Built a non-functional synthetic-stock field prop in Blender, with a solid receiver, long barrel and tube silhouette, ribbed fore-end, simple sights and a fixed stock. The ~890 mm overall length is this prop's design choice, not a quoted 870 specification. It intentionally has no internals or working action.

Saved the editable scene, Blender build script, GLB export, three rendered views and a standalone interactive 3D viewer. This is a model design deliverable; it is not wired into the game's weapon or gameplay code.

Files: `dustline_blender/weapons/remington_870_field.blend`, `dustline_blender/weapons/scripts/remington_870_prop.py`, `dustline_blender/weapons/glb/remington_870_field.glb`, `dustline_blender/weapons/previews/remington_870_field_*`.

### 2026-12-17 · `docs/defer-network-backpressure`
**Status:** merged into `dev` (PR #122), after the required Test Run check passed.

The owner set the performance review's seventh item, network backpressure (what the server does when a client can't keep up), aside as not a priority for now. It is no longer listed as a leftover in §7 item 57, and the `perf/frame-pacing-and-resources` entry says it was set aside. No code changes.

Files: `dustline.md` (§7 item 57, the `perf/frame-pacing-and-resources` entry, this entry).

### 2026-12-17 · `perf/frame-pacing-and-resources`
**Status:** merged into `dev` (PR #121), after the required Test Run check passed.

The owner asked for a performance review (frame times, 1% lows, stutters, loading and resources), then for its fixes. A first session (Codex) wrote the review's first six items and ran out of tokens before the checks and the commit. Claude checked the work, tested it in the browser, completed this entry and committed it. The seventh item, network backpressure, is not in this branch: the owner set it aside on 2026-12-17 as not a priority for now (`docs/defer-network-backpressure`).

**1. Stability: resources and renderer failure.**
- A failed WebGL start or a lost graphics context returns to the menu with a message (`GameView.tsx`).
- The match's materials, geometry, sights, scope target, soldier rigs and shadow maps are released when the match ends (`sceneResources.ts`, `Engine.dispose`, `Weapon.dispose`). Shared asset data stays for the next match.
- The renderer's listeners are removed.

**2. Loading: no duplicate hand building.**
- Deploying waits on the same worker the menu started for the hands and boot (`prewarmHands`), with progress on the button ("Preparing 40%").
- If the worker fails or stalls for 15 s, only the missing parts are built, one per task, so the page keeps responding.

**3. 1% lows: soldier rigs pooled.**
- The soldiers built to compile shaders while the match loads are kept and handed to the first players who join (`Soldier.reuse`). Departing players' rigs go back to the pool before new ones are made.
- Reuse swaps the name-specific head and name tag, and resets the animation, gun effects, interpolation and ragdoll state.

**4. Diagnostics: frame counters.**
- The FPS counter adds the 1% low. The frame time counter adds P99, the maximum, and how many frames took over 33 and 50 ms.
- These use the last 600 frames (`FrameStats`), keep long visible stalls, and reset when the tab is hidden or shown.

**5. GPU memory: compressed weapon textures.**
- Each weapon has a copy in `src/game/models/gpu/` with its textures as mipmapped KTX2 (Basis UASTC), loaded by `weaponAssets.ts` through three.js's transcoder (bundled by Vite).
- Devices without a supported compressed format, or a failed or slow (10 s) decode, fall back to the Blender export.
- `tools/compress-weapons.py` makes the copies (it needs `dwebp` and Basis Universal 1.16.3). The test checks each copy was made from the current export (its SHA-256), with the same nodes, meshes and materials.
- The trade-off: the copies are 34 MB to download in all, against 9.4 MB for the WebP exports, in return for much less GPU memory (about 61 MiB of compressed mips on ASTC hardware, by the first session's measurement).

**6. GPU: distant soldiers and shadows.**
- The soldiers' rigid body parts share one geometry between soldiers (`soldierDetail.ts`).
- Past 15 m (back under 12 m), scaled by the view's magnification (aiming, the scope), each part and the gun switch to a simplified index buffer (meshoptimizer, at most 4 mm error) over the same vertices. Small shadow casters (belt pouches, soles) stop casting.
- Faces, your own view and close soldiers are unchanged.

*Checked:*
- The type check, the production build and the tests: 426 in 38 files (new: `tests/frame-pacing.test.ts`, `tests/weapon-compression.test.ts`).
- In Chrome on this branch (an offline match against Medium bots, with the counters on): all five compressed copies and the transcoder loaded, the WebP exports were not downloaded, and there were no warnings or errors. Deploying showed "Preparing 7%" up to 92%, then "Connecting…", and reached the join screen in 8.4 s.
- The counters read "60 FPS · 1% low 48 | 16.7 ms · P99 17.7 · max 36.8 | >33 ms 1 · >50 ms 0" (one hitch caught).
- Leaving with "Leave match" and deploying again: the join screen in 1.1 s, 60 FPS, 1% low 56, no errors.
- The guns rendered with the compressed and with the original textures (the compressed copies blocked, so the loader fell back): no visible difference, even at 2×; the mean difference is under 1/255 per pixel for every gun.
- Not checked: a lower-end GPU, a device without compressed texture support, a real context loss, and play by hand. The detail switch for distant soldiers was not looked at in play.

Files: `src/game/sceneResources.ts`, `src/game/soldierDetail.ts`, `src/game/weaponAssets.ts`, `src/game/meshopt.d.ts`, `src/game/models/gpu/*.glb` (5), `tools/compress-weapons.py` (all new); `src/App.tsx`, `src/main.tsx`, `src/components/GameView.tsx`, `src/components/Hud.tsx`, `src/components/MainMenu.tsx`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/Weapon.ts`, `src/game/graphics.ts`, `src/game/handPoses.ts`, `src/game/mp5Model.ts`, `src/game/rifleLook.ts`, `src/game/muzzleFlash.ts`, `src/game/postFx.ts`, `vite.config.ts` (a `compression` chunk); `tests/frame-pacing.test.ts`, `tests/weapon-compression.test.ts` (new); `README.md` (frame counters), `dustline.md` (§6 file map, §7 items 36 and 57, this entry).

### 2026-12-17 · `art/weapon-wear`

[PR #120](https://github.com/AlexMarinescuTM/Dustline/pull/120) tracks the merge into `dev` and the required Test Run.

Added scratches, chipped edges and uneven roughness to the BR-7, MP5A3, M9, AWM and M67 in Blender. The walnut has lighter scuffs and darker cuts. The stock and grips retain their grain. The shared Blender script `field_wear.py` generates the scratch pattern and packs it into the models.

The game now loads baked finishes for the M9, AWM and M67 alongside the refreshed BR-7 and MP5. The existing moving parts, scope glass and sight dots stay independent. The five model downloads total about 9.85 MB, up about 6.06 MB.

Checked the first-person models in Chrome, regenerated the Blender previews and verified the production build and all 414 tests. Added coverage for the new baked materials and moving parts.

Updated §1 to record the full branch, pull request and merge workflow and linked it from `AGENTS.md` for future sessions.

### 2026-12-17 · `fix/butt-pad-flush`
**Status:** merged into `dev` (PR #118), after the required Test Run check passed.

The owner asked to fix the butt pad tipping off the chest for all guns (§7 item 56).

**Why it tipped.** Aiming up or down, only the head, arms and gun turned with the aim. The chest, plate carrier and shoulders (the trunk) stayed upright, and the gun turned about one end of its butt pad: the toe aiming down, the top aiming up. That end stayed on the chest, but the other tipped off it, 5 cm at 0.5 rad and 9 cm at 1 rad, on every gun. Crouched aiming level it was off by 2 cm, because the crouch leans the trunk forward and the gun stayed level.

**The fix.** Looking up or down, the soldier hinges at the hips by the view's pitch, as people do (as far as 1 rad, as the aim already went), so his chest turns with the gun.
- The hips go the other way, back looking down and forward looking up (0.3 m × the sine of the hinge), to keep his weight over his feet. They drop a little so the legs still reach the planted feet (two-bone IK, `solveLeg` with the hips moved).
- While aiming, the hinge takes the place of the trunk's lean into the run or the crouch, so the chest is square to the gun.
- Your own body (seen looking down) doesn't hinge.
- One shared function, `hingeHips` and `hingeShift` in `shared/constants.ts`, gives the hinge, the hips' shift and drop, and how far a point over the hips moves.

**The head's hitbox follows**, as it already does with leaning, so the head you see is the head the server hits. The hinge moves the head: at 1 rad down about 34 cm forward and 36 cm lower; at 0.6 rad up about 23 cm back and 14 cm lower. So `rayPlayer` now takes the pitch and moves the head sphere by `hingeShift`.
- The server passes each player's pitch, and keeps it in the lag-compensation history (`PoseHistory`, interpolated like the lean).
- The client's predicted hits pass the soldier's drawn pitch (`drawnPose`).
- The body box stays where it was (it is 72 cm wide).
- Your own camera and the point shots leave from don't move.

**Measured** on live soldiers in the browser (one with the BR-7, one with the MP5, in the open):
- The butt pad's top and bottom are within 0.07 cm of the same depth on the chest at every aim from 1 rad down to 1 rad up, standing and crouched. Before, the free end was 3–9 cm off.
- The head you see is 15.5–22 cm from the server's head sphere at every pitch, as at level aim. Before, it was 14–36 cm, growing with the pitch; with the sphere left fixed it would have been up to 65 cm.

**Tests** (411, all passing):
- `tests/physics.test.ts`: the hinge does nothing looking level and stops at 1 rad; it bends as far as the view pitches, with the hips the other way and the legs as long as before; nothing below the hips moves. A soldier looking down is hit in the head lower and further forward (and not over where his head was); looking up, further back.
- `tests/net-smoothing.test.ts`: the pose history interpolates the pitch.

*Checked:* the type check, the build and the tests. Renders of both guns before and after, aiming 0.7 rad down, level and 0.6 rad up, whole body and close on the chest. A real offline match against Medium bots: the bots fought and hit (a kill, and me shot to 25 health), with no errors.

*Gameplay note:* a soldier aiming steeply down now bows over, so his head is lower and further forward, and the server's head sphere moves with it. Aiming up he leans back.

Files: `shared/constants.ts`, `shared/physics.ts`, `server/game.ts`, `server/history.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `tests/physics.test.ts`, `tests/net-smoothing.test.ts`, `README.md`, `dustline.md` (§5 Hitboxes, §6 file map, §7 item 56, this entry).

### 2026-12-17 · `fix/soldier-mp5-butt`
**Status:** merged into `dev` (PR #117), after the required Test Run check passed.

The owner asked to fix the soldiers' MP5 butt sitting too high (§7 item 56), and then that it should be the same as the battle rifle's, always fixed to the shoulder when aiming down the sights.

**Why it sat high.** A soldier aiming puts his right eye on the gun's sight line, and the gun's height follows from it. The butt's height then depends on how far below the sight line it is. That is 13.8 cm on the BR-7 and the AWM, but only 7.45 cm on the MP5: its iron sights are 40 mm over the bore, and its stock is in line with the bore. With the same head pose, the MP5's butt sat 6.3 cm above the shoulder pocket for every face, up on the collarbone by the chin. The others sit 4 mm below it.

**The fix** (`src/game/Soldier.ts`). Each gun has its own aiming head pose (`AIM_HEAD`). The BR-7 and the AWM keep the old one (`AIM.head`). For the MP5, the head comes further forward and down onto the stock, as people shoot low-sighted guns: pitch −0.45 instead of −0.3 (about 9° more) and 4.4 cm lower, with the same roll (from a search over pitch, drop and roll across the 40 test faces). The MP5's butt pad now sits just where the BR-7's does, within 1 mm: its middle and its toe, so it also turns the same way aiming up or down. `rifleAimAt` and the soldier's pose use the gun shown.

**Tests:** `tests/soldier-hold.test.ts` works out the eye with each gun's head pose, and holds the MP5 to the same limit as the others (the butt within 2.5 cm of the pocket; it was allowed 9 cm, and had to be above it). A new check: the MP5's butt pad is within 2 mm of the BR-7's, and its toe within 5 mm, for every face.

*Checked:* the type check, the build and the tests pass. Measured on live soldiers (one with each gun, in the open), against the trunk (the chest and shoulders, which don't turn with the aim): aiming level, 0.5 and 1 rad down and up, crouched and leaning, the MP5's butt pad sits where the BR-7's does, within about 1 cm and mostly a few millimetres. Renders of a soldier aiming the MP5 before and after, from the side, front and close: the butt pad is now in the pocket in front of the right shoulder, the cheek on the stock's strut and the eye behind the rear sight, with no part of the face in the gun. Both guns side by side aiming down, level and up.

Left as it was, for both guns: aiming steeply, the gun turns about one end of the butt pad (the toe aiming down, the top aiming up), which stays on the chest, while the other end tips 5 cm off it at 0.5 rad and 9 cm at 1 rad (§7 item 56).

Files: `src/game/Soldier.ts`, `tests/soldier-hold.test.ts`, `dustline.md` (§6 file map, §7 item 56, this entry).

### 2026-12-17 · `feat/mp5-in-game`
**Status:** merged into `dev` (PR #116), after the required Test Run check passed.

The owner asked for the MP5 to go into the game as a third primary, next to the BR-7 and the AWM. Their choices: 9×19 mm, 800 rounds a minute full auto, 30 rounds; about 22 damage, falling off past about 25 m; quick to aim and reload, and the best from the hip; carried by Medium and Hard bots too.

**The gun's numbers** (`shared/constants.ts`, §5): `MP5`, `WEAPONS.mp5`, and `'mp5'` in `WeaponId`, `PrimaryId` and `PRIMARIES` (BR-7, MP5, AWM). `WeaponStats` gains two optional fields: `falloff` (full damage up to `from`, a straight line down to `least` of it at `to`; `damageAt`), which the server applies by the hit's distance (`server/game.ts`), and `adsRate`, how fast the gun comes up to the sights (the others keep 14).

**Bots** (`server/bot.ts`, `server/hardBot.ts`, §4): `Bot.primary` is now set for every bot by `choosePrimary(slot)`: Medium bots in odd slots carry the MP5, and Hard bots in every third slot (0, 3, 6) carry it instead of the AWM. A Hard bot with the MP5 keeps its fighting style's engage range to 12 m at most (`SMG_RANGE`). Bursts are half as long again with the MP5, and shots come at the gun's own rate. Early reload in cover below 14 rounds, low ammo at 6.

**The model in the game.**
- `dustline_blender/weapons/scripts/mp5_model.py`: two changes to the model. The rear drum's aperture is 2.4 mm across (it was a pinhole that hid the front sight), and the trigger and its guard moved 15 mm back, to where the finger reaches from the grip. The .blend and its seven previews were made again.
- `scripts/mp5_bake.py` (new): bakes the worn Cycles materials into three 2048² textures (`textures/mp5_submachine_gun_{basecolor,roughness_metalness,normal}.png`) and exports `src/game/models/mp5_submachine_gun.glb` (2.2 MB): the parts body, bolt, mag (with its top round), puller (the cocking handle), selector, stock and trigger, in the gun's own space, the bore on z, the sight line 40 mm above it.
- `src/game/mp5Model.ts` (new): loads it once before a match, as the BR-7's look does (at most 15 s, never failing: plain boxes with the same parts stand in). `splitRearSight` cuts the rear drum out of the body as its own mesh.
- `scripts/mp5_icon.py` (new) traces the loadout icon (`gunIcons.ts`) from the model's side. The loadout shows three cards (`styles.css`, `Loadout.tsx`: "Automatic · close quarters").

**First person** (`src/game/Weapon.ts`, `handPoses.ts`, `gunShapes.ts`).
- The gun is held like the BR-7, at its real size: the right hand round the pistol grip with the finger on the trigger (`mp5Right`, fitted to the grip's outline `MP5_GRIP`), the left under the slim handguard (`mp5Left`).
- Aiming puts the eye 60 mm behind the drum. The drum fades as it comes to the eye (to 7%: `PEEP_FADE`), so you look through its ring at the hooded front post, as with a real peep sight.
- The bolt cycles with each shot and stays forward when empty (the MP5 has no hold-open).
- The reload: from empty, the magazine is pulled and dropped (it falls and bounces, `debris.ts` `mp5Mag`), a fresh one comes from the pouch and is pushed home, then the left hand goes up to the cocking handle, pulls it back and slaps it down so the bolt flies home. With rounds left there is no cocking (30 + 1). The left hand changes shape through it (`mp5Open`, `mp5Mag`, `mp5Charge`), and the gun rolls and jolts as the magazine seats and the bolt slams.
- Its casings are the pistol's 9 mm ones, thrown at the pistol's speed. It has its own barrel heat and smoke (`barrelHeat.ts`), a smaller muzzle flash, and wall pull-back from 0.75 m.

**Sound** (`Audio.ts`): the pistol's recorded 9 mm shot, pitched down 6% and a touch quieter, heard to 350 m; the reload's steps (magazine out, pouch, in, cocking handle back, bolt home) timed to the animation.

**Soldiers** (`Soldier.ts`): other players and bots carrying the MP5 show it, in its Blender look, aimed with the sight line through the right eye and the butt in the shoulder. The hands use the rifle's pose, moved to the MP5 (`SOLDIER_MP5`, `LEFT_ON_MP5`). Until the model has loaded they show the BR-7.

**The 3D viewer** (§1 rule 9): `mp5-game-3d.html` (outside the repo, 7.2 MB, opens from disk), built from the game's own code (`new Weapon(...)`, the MP5 with its hands). It has the views (with through the sights), the moving parts, numbered parts (the trigger, the guard and the rear sight marked as changed), and the model before this change shown below it.

**Tests** (406 in 36 files, all passing):
- `tests/mp5-look.test.ts` (new).
- `constants.test.ts`: the MP5's numbers against the others; the falloff.
- `server-game.test.ts`: 22 damage up close, 15 past 50 m, only its carrier can fire it; which bots carry what.
- `hands.test.ts`: the MP5's poses build, and the trigger finger rests on the trigger.
- `soldier-hold.test.ts`: the soldiers' MP5 butt and sights.
- `gun-icons.test.ts`: the MP5's icon, its size from the model.

*Checked:* the type check, the production build (no size warning) and the tests pass. Pictures of the first-person view (hip, aimed, every step of both reloads, close-ups of each hand), of soldiers holding it from the side and front, and of the loadout. A real offline match against bots: picked the MP5, aimed, fired a burst (8 rounds in 0.6 s) and reloaded, with no console errors. It has not been play-tested by hand. §7 item 56 lists what is left.

Files: `shared/constants.ts`, `server/game.ts`, `server/bot.ts`, `server/hardBot.ts`, `src/game/mp5Model.ts` (new), `src/game/models/mp5_submachine_gun.glb` (new), `src/game/Weapon.ts`, `src/game/handPoses.ts`, `src/game/gunShapes.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/Audio.ts`, `src/game/debris.ts`, `src/game/barrelHeat.ts`, `src/App.tsx`, `src/components/gunIcons.ts`, `src/components/Loadout.tsx`, `src/styles.css`, `dustline_blender/weapons/scripts/mp5_model.py`, `scripts/mp5_bake.py` (new), `scripts/mp5_icon.py` (new), `textures/mp5_submachine_gun_*.png` (new, 3), `mp5_submachine_gun.blend` and its previews, `tests/mp5-look.test.ts` (new), `tests/constants.test.ts`, `tests/server-game.test.ts`, `tests/hands.test.ts`, `tests/soldier-hold.test.ts`, `tests/gun-icons.test.ts`, `README.md`, `dustline.md` (§4, §5, §6, §7 item 56, this entry).

### 2026-12-17 · `feat/mp5`
**Status:** merged into `dev` (PR #115), after the required Test Run check passed.

The owner asked for a new weapon, the H&K MP5, researched first and made in Blender. After the research they chose: start fresh, the MP5A3 (retractable stock), modelled by hand in a script (not bought from TurboSquid, whose page refused automated access), and later a third primary in the game. An earlier MP5 file made by another session (a fixed-stock, MP5A2-style model, never committed) was "horrible"; they asked for it to be reworked "to look like a real one". This branch is the Blender model only: the game doesn't use it yet.

**The research** (Wikipedia, Small Arms Survey, NRA Museum, H&K's brochure, American Rifleman, IMFDb and others): 9×19 mm, roller-delayed blowback from a closed bolt, about 800 rounds a minute; a 225 mm barrel; 660 mm long with the A3's stock out, 50 mm wide; a rotary drum rear sight (four apertures) and a hooded front post, the sight line 40 mm over the bore; the cocking handle in a slot on the left of the tube over the barrel, at 45°; the selector (S-E-F) on the left over the grip; a curved 30-round steel magazine; the ejection port on the right, over the magazine well.

**The model** (`dustline_blender/weapons/scripts/mp5_model.py`, Blender 5.3; the command is at its top). Built in millimetres from those sizes: 664 × 277 × 50 mm.
- The receiver: a stamped tube, its top round and its sides flat, with the stock's channels, the claw mount's recesses, spot welds and push pins; the end cap with the stock's latch; the cocking lever tube and its slot; the ejection port, the bolt showing through it.
- The barrel with its three lugs and threaded muzzle; the front sight (hooded post, sling loop); the rear sight's drum in its bracket; the slim handguard, widening forward, with narrow grooves and a lip.
- The magazine well (markings "MP5A3", "Kal. 9mm x19" and a serial; no H&K logo), the paddle and button releases; the curved magazine (ribbed, a floorplate, a round on top).
- The trigger housing and guard, the trigger, the selector with its letters; the pistol grip, set back 20°, rounded, with a palm swell and three finger grooves, in worn walnut.
- The A3 stock: two steel struts bent down into a yoke, a grooved rubber butt pad, a sling loop.
- Worn procedural Cycles materials (the BR-7's `worn_steel` helpers): satin black steel worn bright on the edges, scratched, grimy in corners, dusty on top; black polymer; rubber; the walnut's grain turned to run down the raked grip.
- The moving parts are objects of their own under named empties, for the game: `cocking_handle`, `bolt`, `magazine`, `trigger`, `selector`, `stock`.
- Reload actions (30 fps), each part's own: tactical (frames 1–54: the magazine out, a fresh one, `magazine_reload_new`, in; the handle stays forward) and empty (1–75: the same, then the cocking handle and the bolt pulled back about 45 mm and let go).
- Seven Cycles renders (160 samples, denoised, the BR-7's and AWM's studio light): `previews/mp5_submachine_gun_{side,left,hero,receiver,front,sights,stock}.png`. Running the script again gives the same file and renders.

**The 3D viewer** (§1 rule 9): `mp5-3d.html`, outside the repo, built from the .blend exported as GLB (the MP5 isn't in the game's code yet, so it can't be built from it): the views (with through the sights), numbered parts, the moving parts (handle pulled, magazine out, stock collapsed, trigger, the selector on S, E or F), the old MP5 file below. Plain colours there; the worn look is in the renders. No hands until the game has the gun.

Files: `dustline_blender/weapons/mp5_submachine_gun.blend` (new), `dustline_blender/weapons/scripts/mp5_model.py` (new), `dustline_blender/weapons/previews/mp5_submachine_gun_*.png` (new, 7), `dustline.md` (§6 file map, this entry).

### 2026-12-17 · `chore/chunk-warning-limit`
**Status:** merged into `dev` (PR #114), after the required Test Run check passed.

The owner pasted the build's "(!) Some chunks are larger than 700 kB after minification" warning and asked whether anything there needed fixing. The chunk was `three` (three.js alone): 700.67 kB minified, 177 kB gzipped, just past the 700 kB limit set in `chore/split-vendor-chunks`. It was the same, byte for byte, on `dev` before `fix/soldier-gun-ads`. The game's own code (413 kB) and the head data (316 kB) were already in chunks of their own. The owner: "yes, raise the limit to 750".

- `vite.config.ts`: `chunkSizeWarningLimit` from 700 to 750 kB, and its comment updated (three.js is now about 700 kB, not 630). The warning still fires for any chunk past 750 kB, the game's own code included.
- No §7 item: nothing is left open.

Files: `vite.config.ts`, `dustline.md` (§6 file map, this entry).

### 2026-12-17 · `perf/soldier-stutter`
**Status:** merged into `dev` (PR #112), after the required Test Run check passed.

The owner asked for a code review of the latest PRs focused on performance (frame times, frame rate, stutters), then: "yes, fix them, open the PR and merge to dev". The review measured the soldiers' new look (PRs #103, #107, #108, #111) against the code at PR #100 and found four things to fix. Numbers are from headless Chrome on an Apple M4 Pro, the game's own soldier code in a test scene (a ground and a sun casting shadows; no level, no post effects).

**1. Each new soldier sent shared textures to the graphics card again (`Soldier.ts`, `gunParts.ts`, `clothTextures.ts`, `faceTextures.ts`, `rifleLook.ts`).** In three.js, a texture's clone() marks the image it shares as changed, so the whole image (and its mipmaps) is uploaded again. Each soldier cloned the BR-7's baked colour map (about 29 ms alone), his face, eye and lash maps, and every cloth and surface map.
- The face's, eyes' and lashes' maps and the rifle look's are now used as they are, marked `userData.shared`; `Soldier.dispose` leaves shared maps alone.
- The cloth and surface maps (each repeated at its own size) are made once per texture and repeat and shared by every material (`tiledShared`).

**2. The same padded shapes were made again for every soldier (`softShapes.ts`).** The pouches, pads, pack and belt (`soft`, `softBand`: a rounded box, its seams welded, each face puffed out) cost about 15 ms a soldier. Each is now made once and handed out as a copy.

**3. A soldier with a look not seen before compiled shaders mid-match (`Engine.ts`, `Soldier.ts`, `muzzleFlash.ts`).** Shaders were compiled as each soldier joined. The first one with a scarf (two-sided cloth) or another new look stalled the frame he first showed in by 37–226 ms. The first soldier drawn also sent all the soldiers' shared textures then.
- While the match loads, `warmUpSoldiers` builds a few soldiers who between them wear every look (`sampleLooks`: glasses or not, scarf or not, headset or not, each kind of facial hair), shows every part (the sniper rifle, the shield, the glint, the muzzle flash too), compiles them with the scene's lights and sends their shared textures (`initTexture`).
- Their shapes are then freed but not their materials (`Soldier.dispose(true)`, `MuzzleFlash.dispose(true)`): three.js deletes a shader when the last material using it is disposed, so throwing them away would have deleted the shaders just made. They go with the renderer when the match ends.
- This also moves the soldiers' one-off setup (the face textures, about 0.7 s the first time) out of the start of the match, where it was a freeze, into the loading.
- A soldier's look now comes from `lookOf(name)`.

**4. The cloth's three-sided maps (`soldierLook.ts`).** Each cloth pixel read its colour, normal and roughness maps three times (once per side). A side whose share of the blend is under 2% is now dropped (the others scaled back up to the whole) and not read at all, so most pixels read one side instead of three. The reads are in a branch, so the mipmap's slopes are taken before it (`textureGrad`).

**Measured (dev → this branch)**
- A soldier joining, after the first: built in about 30 → 13 ms, first drawn in about 38 → 9 ms (worst 45 → 13 ms). No shader compiled mid-match: on `dev`, 2 of 15 joining soldiers compiled one.
- The first soldier seen: about 810 ms (17 shaders, all the shared textures) → about 34 ms (1 shader, the shadow pass's, which the level's own shadows compile in the game). The warm-up takes about 0.8 s while the match loads; from Deploy to the join screen still took about 8.3 s on both.
- Eight soldiers filling a 1080p screen: 7.1 → 6.5 ms a frame.
- **Picture:** the same close-up on `dev` and the branch differs by 0.005 of 255 on average, at most 11 of 255 on a few pixels where two sides of the cloth's maps meet (PSNR 71 dB).
- **In the game:** two browsers on the built game. Player A played, and player B deployed and joined mid-match. On `dev`, one of two runs had a 67 ms frame on A's screen as B joined. On the branch, no frame over 25 ms in two runs, and no errors.

*Checked:*
- New `tests/soldier-stutter.test.ts` (4): a tiled texture is made once per repeat, marked shared, and asking again doesn't flag its image; two materials of a surface share their maps; soft shapes come as copies with the same shape that the caller can change and dispose; the sample looks cover every look.
- `npx tsc --noEmit`, `npm test` (395) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/muzzleFlash.ts`, `src/game/softShapes.ts`, `src/game/gunParts.ts`, `src/game/clothTextures.ts`, `src/game/faceTextures.ts`, `src/game/rifleLook.ts`, `src/game/soldierLook.ts`, `tests/soldier-stutter.test.ts` (new), `dustline.md` (§6 file map, this entry).

### 2026-12-17 · `fix/soldier-gun-ads`
**Status:** merged into `dev` (PR #111), after the required Test Run check passed.

The owner asked, under "[Soldiers - Gun Position - Blender]": "The guns clip through the soldier when they ar eholding it. I would like for that to be fixed. - When a soldier is shooting i would for him to aim down sights." On a first version (the butt up on the shoulder, by the neck) they said: "it looks very bad. please do research about gun positions and how it should look. some key features: - when aiming down hip the the head should be at an angle and the right eyes should align with the sight - in the resting position the weapon should be down but the weapon should not clip with the soldier", then "also please keep in mind that when aiming the but of the weapons should be placed in fron of the shoulder", and "always use blender for the 3d models".

**What was wrong.** On `dev` the soldiers held the rifle with its butt pad 7 cm *behind* the front of the shoulders, so the stock went through the chest and the plate carrier. The arms were built once around that pose and only turned as whole pieces, so the forearms were squashed (15.6 cm) to reach. The sight line was nowhere near an eye.

**How a rifle is held (research).** Rifle drills (low ready and shouldering, cheek weld) agree on these points:
- **Aiming.** The butt goes in the shoulder pocket, the hollow under the collarbone in front of the shoulder joint. The cheek comes down onto the stock, the head tipped forward and over, until the eye is on the sight line.
- **Low ready.** The butt stays in the pocket and the muzzle drops, about 30–45°, toward the ground a few metres ahead.
- **Body armour.** The plate carrier pushes the butt forward onto its shoulder strap. The torso is turned side-on (bladed) and the head comes forward.

**The hold** (`Soldier.ts`)
- **Aiming down the sights.** He aims while he fires and for 1.5 s after each shot (`AIM_HOLD`), and while he looks through a scope. The rifle comes up and down on a spring (about 0.2 s), and not while he sprints.
  - The butt pad's middle sits in the pocket in front of his right shoulder: 13 cm right of the middle, level with the shoulder joint, just in front of the carrier's strap (`AIM.pocket`).
  - The head tips forward 17° and over 23° onto the stock, and comes 6 cm forward, 3 cm down and 2 cm right (`AIM.head`).
  - The rifle's height and side come from his right eye, for each face (`rifleAimAt`, from `eyeCentres`). The sight line (the holographic sight's window, or the scope's axis) goes exactly through the eye, aiming level, up or down. Measured: 0.00 cm off, with the line along the aim.
  - Aiming up or down, the rifle and head turn about the pocket, so the butt stays in it: about the butt's toe aiming down and its heel aiming up, as the other end would swing back into the chest or the strap.
  - The torso is turned side-on (−0.6 rad) and the left shoulder rolled 8 cm forward, so the left hand reaches the handguard.
- **Low ready** (not firing). The butt stays in the pocket, the head comes up, and the muzzle drops 29° (0.5 rad) about the butt's toe. About anything higher, the bottom of the butt swings back into the chest (it went 6 cm into the front plate in a first try). Sprinting, the carry is as before, turned about the pocket and carried 6 cm forward. Against a wall, the rifle is raised about the pocket and lifted off it.
- **Arms.** The arms are a tall man's (32.5 and 27 cm), and two-bone IK places the elbows every frame (`elbowAt`), so the hands stay on the rifle wherever it goes. When a hand is out of reach, the shoulder reaches after it, by up to 7 cm (`REACH_MORE`). The gloves sit in the forearms, posed from the rifle, and the ragdoll starts from the solved joints.
- `handPoses.ts`: `SOLDIER_RIFLE` (where the hands are posed round the rifle) moved to the aiming place. The left hand moved 5 cm back on the handguard, near the receiver, as the arm reaches no further with the rifle at the eye.
- Your own body (`firstPerson`) keeps its torso square (no blade).

**Checked** in the game's own soldier (a Vite page in the session's scratchpad: headless Chrome, a ray test of every rifle vertex against the body's closed shapes) in 21 poses: ready, aiming level, up and down, ready up and down, walking, running, run-aim, sprint, crouch, crouch-aim, leaning both ways, and the sniper scoped and ready.
- **The body.** No rifle point goes into the torso, plate carrier, pouches or head in any pose (on `dev`: the chest, the plate and the pouches). Both hands reach in every pose.
- **What still touches:**
  - **The cheek weld.** Aiming, the cheek and beard touch the stock by 1–3 mm (sniper: 7 mm, its cheek riser is higher).
  - **The right forearm and the grip.** The right sleeve's cuff overlaps the grip by about 3 cm, as on `dev`.
  - **The left wrist.** The left glove's cuff is about 9 mm into the handguard.
- **Cost.** One soldier's `update()` takes about 0.003–0.004 ms, against 0.002–0.0025 ms on `dev`: about 0.0015 ms more a soldier (the IK), timed in headless Chrome on one Mac.

**Renders in Blender** (`dustline_blender/soldiers/scripts/soldier_pose_renders.py`, new)
- The script imports a `.glb` of one soldier exported from the game, gives him the worn look (`soldier_worn_look.py`'s materials, light and render settings, by running it up to its own cameras) and renders him in Cycles. The views are his right side, front-right, and close up from the right at eye height (aiming, the eye and the sight on one level line). It uses the Metal GPU on a Mac.
- `dev` and this branch were exported aiming, at low ready and scoped with the sniper rifle: six `.glb` files, from the scratchpad page with three.js's GLTFExporter, the materials named by role as in `glb/soldier.glb`. The renders are `previews/hold_{before,after}_{aim,ready,sniper}_{side,front,eye}.png` (Cycles at 1600×1200, kept at 1200×900). The `.glb` files stay in the scratchpad, as before.

**Tests:** `tests/soldier-hold.test.ts` (new):
- Each rifle's butt pad and sight in the hold match its shapes.
- For 40 faces, the sight line goes through the right eye, and the butt's middle is within 2 cm of the pocket, its back at the pocket's depth and behind the eye.
- The ready pose points down.
- The IK puts the elbow on both bones, bent the pole's way, and reports the shortfall when out of reach.

Files: `src/game/Soldier.ts`, `src/game/handPoses.ts`, `tests/soldier-hold.test.ts` (new), `dustline_blender/soldiers/scripts/soldier_pose_renders.py` (new), `dustline_blender/soldiers/previews/hold_*.png` (new), `dustline.md` (§6 file map, §7 item 55, this entry, the release entry below).

Checks: `npx tsc --noEmit` clean; `npm test` 391 passed (34 files); `npm run build` OK.

### 2026-12-16 · release: `dev` into `main`
**Status:** merged into `main` (PR #85, at `7467b6d`), after the required Test Run check passed; `dev` fast-forwarded to the same commit.

The owner: "please set merge dev into main, check if both of them are the same and then delete all of the unsued wortrees and the brnaches that we don't use anymore." After the merge, `main` and `dev` point at the same commit. The merged branches' worktrees and branches were deleted, locally and on `origin`. The worktrees of work still open were kept. No files changed, so this entry rides with the next change.

### 2026-12-16 · `feat/soldier-blender-look`
**Status:** committed; PR to `dev` (the owner: "when it's done please commit the PR and then merge to dev").

The owner asked: "can you please do the same for the soldiers models ? import them to blender and do a more realsitic rendering. make them look more real and less plastic. Their uniforms should lookmore realistic, a bit darker, have more camo a bit worn." As with the BR-7, step 1 is the look in Blender, shown as renders. The softer shapes asked for afterwards change the game too (below), and step 2 brings the look into the game (below).

**The export** (`dustline_blender/soldiers/`)
- `glb/soldier.glb`: one soldier as the game builds him (after the softer shapes below) (`Soldier.ts`, the name "Rook", the blue team), standing with his rifle after 1.5 s of idle. Built in headless Chrome with the game's own modules and saved with three.js's GLTFExporter. Left out: the name tag, the scope glint, the spawn bubble, the muzzle flash, the lights and the hidden sniper rifle. 57 meshes, about 117,000 triangles (100,000 before the softer shapes), 1.73 m tall. Materials are named after their role in `Soldier.ts` (`uniform_shirt`, `uniform_trousers`, `plate_carrier_molle`, `plate_carrier`, `gear_cordura`, `helmet_cover`, `shemagh`, `glove`, `boot_suede`, `boot_sole`, `skin`, `hair`, `eye`, `team_band`, `rifle_*`, ...). The textures keep their tiling, and the UVs are in metres, as the game lays them.
- `soldier.blend`: that `.glb` imported into Blender 5.3, untouched.

**The look** (`soldier_worn.blend`, made by `scripts/soldier_worn_look.py`; Cycles, procedural)
- Uniform: a new five-colour camouflage, darker than the game's tan desert pattern: a brown-khaki ground with olive, earth brown, dark umber and a few pale sand strokes. It is baked once into a seamless 1024 px tile of 0.84 m (the game's `CAMO_TILE`; `textures/camo_tile.png`, drawn with noise on a torus so its edges meet). It is laid on from three sides and blended where they meet (box projection in each part's own space). The game's UVs are projected from one side per face and stretch on rounded parts, so the camouflage smeared down the sides of the legs; laid on this way, it doesn't.
- On the cloth: a soft sheen and little specular, in place of a plastic shine. A fine weave and folds in its relief. Sun-bleached, rubbed patches. Grime in the creases. Dark earth rising from the boots (higher on the trousers). A film of dust.
- Plate carrier, pouches, belt, pack: darker coyote nylon, keeping the game's own weave and MOLLE maps, dusty and scuffed the same way. Helmet cover: the same camouflage. Gloves, boots, shemagh: suede and cotton, darker, dusty.
- Skin: light under it (subsurface scattering), a little oil, no gloss. Hair: the game's stacked shells made mostly see-through.
- The rifle: the BR-7's worn steel and walnut, taken from `weapons/br7_battle_rifle_worn.blend`.
- `previews/soldier_worn_{full,chest,legs,back}.png` and `previews/soldier_before_{...}.png` (the untouched soldier with the same lights and cameras): Cycles, 1200x1500, the city HDRI, a low warm sun, a grey backdrop.
- Not solved yet: the beard still reads as a dark block. The game draws it as stacked shells, and making them see-through isn't enough.

**Softer shapes (in the game too)**

The owner, on the renders: "looks good but can you get rid of that blocky look the soldiers have ?" Asked which blockiness, they answered: "The body shapes". The soldier's gear was boxes with one bevel on each edge (`rbox`, a `RoundedBoxGeometry` of 1 segment: a chamfer). His thighs and shins were straight capsules, and a cylinder sat round the top of each boot. The geometry is code, so this changes the soldiers in the game as well as in the renders.
- `softShapes.ts` (new):
  - `soft(w, h, d, r, puff)`: a padded box. Its edges are well rounded (at least a quarter of its thinnest side; 2–3 segments by size) and its faces are puffed out in the middle like stuffed nylon. The normals are shared, so it has no hard edge.
  - `smoothLimb(length, radius(s))`: a limb as one lathe, its radius following a profile down its length, with a dome at each joint.
  - `softBand(w, d, h, thick)`: an oval padded band with rounded edges, for the belt.
  - `ease`: a smoothstep.
- `Soldier.ts`:
  - The pouches, plates, carrier, cummerbund, pack, radio, holster, drag handle, knee pads and leg straps use `soft` in place of `rbox`. The plates in their carrier are puffed more (0.22). The buckle, the flap tabs and the team patch stay crisp.
  - The belt is a `softBand` round the waist, in place of a flat box.
  - Thigh: a `smoothLimb` that tapers from 10 cm to 8.3 cm toward the knee.
  - Shin: the calf narrows to the ankle, the trousers blouse over the boot top, then tuck in. The separate cylinder at the boot top is gone.
  - More segments on the hips, waist and chest capsules, the shoulders, the round pouch, the shemagh and its knot, and the elbow pads, so their outlines are smooth.
- Cost: a soldier (body, head and rifle) is about 117,000 triangles, up from about 100,000 (+17%). A first try with more segments on the padded boxes reached 134,000 and looked no rounder.
- `tests/soft-shapes.test.ts` (new): each shape is closed and faces outwards (its volume is positive and about right), and has the size asked for. The limb has its dome at each joint and the profile's radius halfway down, and the belt is a ring, not a disc.
- The export, `soldier.blend`, `soldier_worn.blend` and the `soldier_worn_*` renders were made again from the softer soldier. The `soldier_before_*` renders still show the old, blocky one.

**Step 2: the look in the game.** The owner: "go ahead with step 2 on the soldiers". The soldiers are built in code (each with his own face, skin tone, team colour and gear), animated and turned into a ragdoll, so a Blender model of one can't stand in for them. What comes from Blender is the camouflage tile, baked to an image. Its colours, wear and cloth settings are copied from the Blender materials, and its shader work is redone in the game's shaders.
- `soldierLook.ts` (new):
  - `loadSoldierLook()`: loads the tile (`src/game/models/camo_tile.webp`, 1024 px, 55 kB, from `dustline_blender/soldiers/textures/camo_tile.png`) once. It never fails and waits at most 15 s. The menu starts it, and a match waits for it with the rifle's look.
  - `camoTexture(dust)`: the tile worn in. Over it go grime and sweat stains, sun-bleached and rubbed patches, and dust in drifts and grains (more on the trousers). It replaces the old tan desert `camoTexture` in `textures.ts`, which is removed. If the tile hasn't loaded, the same five colours are drawn in blotches; `withUniform` (`clothTextures.ts`) draws it again once the tile is there.
  - `withSoldierCloth(m, look)`: the cloth's shader. The colour, normal and roughness maps are laid on from three sides in the part's own space and blended where they meet (triplanar), in place of the box-projected UVs. Those smear across every rounded edge of the soft shapes, as each corner of a triangle can take a different side's projection. Dark earth rises from the ground (`dirtUp` metres, `dirt` 0..1, its edge ragged with noise); the soldier sets the ground's height to his feet each frame. Two programs in all (triplanar or not), shared by every soldier.
  - `clothMaterial()`: a `MeshPhysicalMaterial` with a warm sheen and 0.4 specular, as Blender's cloth.
- `Soldier.ts`:
  - Shirt, trousers and helmet cover: the new camouflage (the helmet cover used to be plain tan cloth). Trousers dirty up to 0.55 m.
  - Plate carrier and its straps darker (`0x625544`, was `0x786849`). Gear `0x52493c` (was `0x5d523e`), dirty up to 0.5 m.
  - Shemagh `0x9b8f76` (was `0xb7a37b`). Gloves `0x423f36` (was `0x5c5847`).
  - Boots: dark coyote suede `0x5b4e3e` (was `0x88725a`), scuffed with earth; soles `0x3a3026`.
  - All of them with the sheen. The first-person sleeves (`Weapon.ts`) get the new camouflage on their own UVs (their shape changes as they move, so no triplanar).
- The soldiers' rifles: the BR-7's worn look (`rifleLook.ts`: `wholeRifle` merges the look's meshes at rest into the rifle body's space, once; `soldierRifle()`). One shape and one draw per soldier, the look's material copied per soldier so a hit's flash tints it. Without the look, the code-built rifle as before.
- `server/index.ts`: serves `.webp` as `image/webp`.
- `App.tsx`: loads the soldiers' look in the menu, and a match waits for it with the rifle's.
- `tests/soldier-look.test.ts` (new): the shader hook replaces three.js's map, roughness and normal chunks with the triplanar ones, and hands back the dirt uniform. The boots keep their UVs and use a program of their own. The cloth has a sheen and little shine. `wholeRifle` puts each part's meshes, at rest, in the body's space.
- Checked in the game's own renderer (the world, sun, sky light and post effects of a match, in a preview page in the session's scratchpad), against `dev`: the soldiers are darker and worn, with earth on the boots and lower trousers and walnut on their rifles, and the camouflage runs on across the rounded shapes with no seam or smear.
- Not done: no skin changes (Blender's light under the skin has no cheap match in the game). The beard is still a dark block. Triplanar costs 9 texture reads per cloth pixel in place of 3; not measured on low-end hardware.

The export page (a small Vite page with the game's modules) is in the session's scratchpad, like the guns'.

Files: `src/game/softShapes.ts` (new), `src/game/soldierLook.ts` (new), `src/game/models/camo_tile.webp` (new), `src/game/Soldier.ts`, `src/game/clothTextures.ts`, `src/game/textures.ts`, `src/game/rifleLook.ts`, `src/App.tsx`, `server/index.ts`, `tests/soft-shapes.test.ts` (new), `tests/soldier-look.test.ts` (new), `dustline_blender/soldiers/` (new: `soldier.blend`, `soldier_worn.blend`, `glb/soldier.glb`, `previews/` (8), `textures/camo_tile.png`, `scripts/soldier_worn_look.py`), `dustline.md` (§6 file map, this entry; the `feat/br7-blender-look` entry marked merged).

Checks: `npx tsc --noEmit` clean; `npx vitest run` 387 passed (33 files); `npm run build` OK (the tile ships as `dist/assets/camo_tile-*.webp`).

### 2026-12-16 · `feat/br7-blender-look`
**Status:** merged into `dev` (PR #107), after the required Test Run check passed.

The owner asked: "is it possible to make the weapons look better with the help of blender ? for example i was wondering if we could add to the battle riflle a bit more of a scruffy look to it. A more metalic feel to it and the wood to look more realistic." The plan offered two steps: first the look in Blender alone, shown as renders; then, if it is liked, bake it to textures and have the game load the gun from a `.glb`. The owner: "go ahead with step 1 on the BR-7". So this is step 1 only: nothing in the game changes, and the original `br7_battle_rifle.blend` is untouched. The BR-7 had no wood (its stock, handguard and grip were tan polymer); here they become walnut.

**The look** (Cycles materials, all procedural: no textures and no UV maps yet)
- Steel: fully metallic, worn to bright metal on the sharp edges (Bevel node against the true normal, broken up by noise), fine scratches in patches, darker grime in the corners (inverted ambient occlusion), dust settled on the upward faces, and smudges that change the shine. Three finishes: the receiver, the top cover and the sight body; the blued barrel and small steel parts (shinier); the dark parts (butt plate, flash hider).
- Walnut: long, irregular streaks along the gun (noise stretched along it, plus faint rings), dark heartwood tones, pores and a thin oil sheen, bare lighter wood worn through on the edges, a few dents, grime in the corners.
- Magazine: black paint on steel, worn to metal on its edges, with dust and scratches.
- The imported normals blended across flat faces (soft blotches): they are cleared and the meshes set smooth by angle (35°), so flats stay flat and the barrel round (found by the session doing the AWM).

**Files**
- `dustline_blender/weapons/br7_battle_rifle_worn.blend`: the gun with the worn materials, renamed after them (`receiver_steel`, `barrel_blued`, `dark_steel`, `walnut_stock`, `walnut_grip`, `magazine_painted`, `sight_glass`), Cycles set as the renderer.
- `previews/br7_battle_rifle_worn_{side,receiver,stock}.png`: Cycles renders, 1600×900, studio "city" light with a grey backdrop.
- `scripts/br7_worn_look.py`: makes the file and the renders from `br7_battle_rifle.blend` (the command is at its top; mode `before` renders the untouched gun with the same lights and cameras). Running it again gives the same renders. It makes its paths absolute first: Blender reads a relative render path from the drive's root (`C:\dustline_blender\...`), not the working folder.

**Step 2: the look in the game.** After the renders the owner said: "go ahead with step 2 on the BR-7", then "just commit, push, open the PR and merge to dev".
- `scripts/br7_bake.py` (Blender) bakes the worn look into textures and exports `src/game/models/br7_battle_rifle.glb` (1.6 MB). It joins the meshes' corners (three.js had every face apart, so each triangle would unwrap alone), unwraps every mesh into one 2048² texture sheet at the same texel density, and bakes base colour, roughness and metalness (through an emission shader, 64 samples, so the bevel and occlusion masks come out smooth) and a tangent-space normal map. One material for the whole gun: base colour, roughness/metalness packed the glTF way, normal map; WebP pictures. The PNGs are kept in `dustline_blender/weapons/textures/`.
- The `.glb` is named for the game: an empty per part, after `RifleParts`' fields (`gun`, `body`, `bolt`, `puller`, `knob`, `mag`), and a mesh per part and material, `<part>_<material>` with `rifleMaterials`' keys (not a dot: three.js's loader drops dots from names). The rounds and the sight's glass stay out: the game draws its own.
- `src/game/rifleLook.ts`: `loadRifleLook` loads the `.glb` once (the menu starts it; a match waits for it, at most 15 s, and never fails: if it can't be had, the rifle keeps its code-built look). `dressRifle` swaps each part's gun meshes for the baked shape and material.
- `Weapon.ts` (`buildRifle`): the first-person BR-7 is still built in code and dressed in the look before its hands and moving parts are set up. So the hands, the reload, the bolt, the charging handle and knob, the magazine (and the one that drops) work as before. The soldiers' rifles keep the code-built look for now.
- `App.tsx`: starts loading the look in the menu and waits for it with the connection when you deploy. `vite.config.ts`: `.glb` files are assets. `server/index.ts`: serves `.glb` as `model/gltf-binary`.
- `tests/rifle-look.test.ts`: the `.glb` holds every gun mesh of the code-built rifle, under its part, the same size and place (within 0.1 mm); its parts sit where the rifle's are (the bolt, the folded knob, the magazine); it is under 4 MB with WebP pictures; `dressRifle` swaps only the gun meshes (not the rounds, nor a glove baked into the body). If the rifle's shapes change in `rifleModel.ts`, this fails until the gun is exported and baked again.
- Checked in the first-person preview with the game's own modules: from the hip (walnut handguard, worn sight and rail) and mid-reload (worn steel receiver, walnut stock, painted magazine, the hands and rounds in place).

Files: `dustline_blender/weapons/` (new: `br7_battle_rifle_worn.blend`, its three previews, `scripts/br7_worn_look.py`, `scripts/br7_bake.py`, `textures/`), `src/game/models/br7_battle_rifle.glb` (new), `src/game/rifleLook.ts` (new), `src/game/Weapon.ts`, `src/App.tsx`, `vite.config.ts`, `server/index.ts`, `tests/rifle-look.test.ts` (new), `dustline.md` (§6 file map, this entry; the `chore/blender-export` entry marked merged).

### 2026-12-16 · `feat/m9-blender-look`
**Status:** merged into `dev` (PR #106).

After the AWM's worn look (`feat/awm-blender-look`) the owner asked: "do the same worn look for the pistol, but on the pistol please also add a like a vvery worn wood on the sides of the grip." So this is the same step 1 for the M9: the look made in Blender only, with renders to approve. The game doesn't change, and the original `m9_pistol.blend` stays as it was.

**What is new**
- `dustline_blender/weapons/m9_pistol_worn.blend`: the M9 with procedural Cycles materials:
  - **grip panels** (`grip_walnut`): very worn walnut. The oil finish is rubbed off in patches drawn out along the grain and on every edge, the bare wood dried and greyed, dirt packed into the open grain and worked in black along the panel's border, scratched across the face, dented, chipped on the edges and cracked along the grain. Where the finish is left the walnut is dark, as with years of hands. In the model the panels were the stippled black inserts: they share a mesh with the back strap and the frame's grooves, so the script gives the wood to the panel's faces outside the frame's sides and leaves the rest black;
  - **slide** (`slide_nitrided`): dark nitrided steel worn bright on its edges, scratched, grimy (the BR-7's worn steel);
  - **frame** (`frame_polymer`): black polymer scuffed pale and chalky on the edges; the **back strap** (`backstrap_stippled`) stippled;
  - **barrel, hammer, pins and sights** (`small_steel`), the **slide release** (`levers_black`, worn anodising), **serrations, trigger and magazine base** (`dark_polymer`);
  - the sights' **green dots** and the **red ready-to-fire dot** glow (`sight_dots`, `ready_dot`); the round's brass and copper as on the AWM.
  The imported meshes are loose triangles: the script welds them and smooths by angle (30°), so curves are round and flats flat. The pistol is small, so its wear patterns run twice as fine as the rifles'.
- `dustline_blender/weapons/previews/m9_pistol_worn_{side,grip,grip_left,slide,hero}.png`: Cycles renders (160 samples, denoised) in the city studio light with an area light, the same as the BR-7's and the AWM's.
- `dustline_blender/weapons/scripts/m9_worn_look.py`: makes the file and the renders from `m9_pistol.blend` (the command is at its top; mode `before` renders the untouched gun with the same lights and cameras). Its helpers and the steel, polymer, rubber and anodised materials are the AWM script's (the helpers and `worn_steel` the BR-7's); the walnut's grain is the BR-7's, turned to run down the grip; the worn walnut, its scratches (lines only across the panel's face) and the glowing dots are new.

**Known:** the frame's moulded stipple (in the game's texture) is a fine procedural texture here; the lit right panel shows the wear most, the left one in shadow more of the dark finish. Step 2 (the game loading a baked version) isn't started.

Files: `dustline_blender/weapons/m9_pistol_worn.blend` (new), `dustline_blender/weapons/previews/m9_pistol_worn_*.png` (new, 5), `dustline_blender/weapons/scripts/m9_worn_look.py` (new), `dustline.md` (§6 file map, this entry; the `feat/awm-blender-look` entry marked merged).

### 2026-12-16 · `feat/awm-blender-look`
**Status:** merged into `dev` (PR #105).

The owner asked the other session to give the battle rifle "a bit more of a scruffy look to it. A more metalic feel to it and the wood to look more realistic" with Blender (`feat/br7-blender-look`), then asked here: "Take a look at what the other session is doing in blender and please do it for the sniper rifle." So this is the same step 1 for the AWM: the look made in Blender only, with renders to approve. The game doesn't change, and the original `awm_sniper_rifle.blend` stays as it was.

**What is new**
- `dustline_blender/weapons/awm_sniper_rifle_worn.blend`: the AWM with procedural Cycles materials, by part (the AWM has no wood: its stock is olive polymer):
  - **chassis, rail, rings and scope** (`chassis_anodized`): black hard-anodised aluminium worn through to silver on the edges, faint light scratches, oily handling smudges, grime in the corners;
  - **action and barrel** (`action_nitrided`): dark nitrided steel, worn bright on the edges, scratched, grimy (the BR-7's worn steel, with fainter scratches);
  - **bolt** (`bolt_steel`): bare machined steel, polished along its length, oily, darker towards its face;
  - **stock** (`stock_olive`) and **grip panels** (`grip_stippled`): olive polymer with a moulded texture (the grips stippled), scuffed pale and chalky on the edges, polished a little shiny where hands rest, grime in the corners;
  - **pads, slots and bolt knob** (`rubber_black`): matte black rubber and polymer, greyer where rubbed;
  - **magazine** (`magazine_painted`): black-painted steel worn through on the edges (the BR-7's);
  - **lenses** (`objective_lens`, `ocular_lens`): dark coated glass with the coating's purple-green sheen (a thin film);
  - **the round** (`brass_case`, `copper_bullet`): metal, a little tarnished;
  - fine tan desert dust settles on everything that faces up.
  The meshes' normals are recalculated by angle (25°), as the imported ones blended across flat faces.
- `dustline_blender/weapons/previews/awm_sniper_rifle_worn_{side,action,stock,scope}.png`: Cycles renders (160 samples, denoised) in Blender's city studio light with an area light, the same as the BR-7's.

- `dustline_blender/weapons/scripts/awm_worn_look.py`: makes the file and the renders from `awm_sniper_rifle.blend` (the command is at its top; mode `before` renders the untouched gun with the same lights and cameras). It makes its paths absolute, as Blender reads a relative render path against the drive's root.

**How:** the script's node helpers (the Bevel-node edge mask, the inverted-AO grime mask, the scratches), `worn_steel` and `painted_mag` are the BR-7 script's; the anodised aluminium, bolt, polymer, rubber, lens and dust materials are new.

**Known:** a faint diagonal across the stock's flat side is in the model itself (the original preview shows it too). Step 2 (the game loading a baked version) isn't started.

Files: `dustline_blender/weapons/awm_sniper_rifle_worn.blend` (new), `dustline_blender/weapons/previews/awm_sniper_rifle_worn_*.png` (new, 4), `dustline_blender/weapons/scripts/awm_worn_look.py` (new), `dustline.md` (§6 file map, this entry; the `chore/blender-export` entry marked merged).

### 2026-12-16 · `chore/blender-export`
**Status:** merged into `dev` (PR #104).

The owner asked whether the guns could be imported into Blender, saved under `E:\Projects\dustline\dustline_blender`, then: "go ahead, add it to gitignore and only export to blender". After the export they changed their mind, to work on the models from other computers too:

> actually i would like for the blender folder with the weapons to be included in git because will probaly do work on another stations also.

So `dustline_blender/` is in the repository (about 16 MB: 9 files), and `.gitignore` only leaves out Blender's backup copies (`*.blend1`, `*.blend2`). Then: "also please add them under a weapons folder in blender", so the guns are in `dustline_blender/weapons/`, leaving room for other kinds of model beside them. Nothing in the game changes: the guns are still built in code. Blender doesn't feed back into the game.

**What is in `dustline_blender/weapons/`**
- `br7_battle_rifle.blend`, `m9_pistol.blend`, `awm_sniper_rifle.blend`: each gun alone, at rest, in metres (Blender's Z up; the muzzle points along +Y).
- `glb/`: the same guns as glTF binaries (what the `.blend` files were imported from).
- `previews/`: a render of each from Blender.

**How it was made**
- The game's own first-person view (`Weapon.ts`) was built in headless Chrome, and each gun's group was taken from it, the way the game has it. Gone are the hands, the arms and sleeves, the gloves baked into the gun (matched by their materials), the falling magazine, the muzzle flash, the red dot and the lights.
- The moving parts stay separate objects, named: `body`, `magazine` (with its `round`), `slide` (pistol), `charging_handle` and its knob and `bolt_carrier` (rifle), `bolt` (sniper). Two empties mark the muzzle and the ejection port. Materials keep the game's names (`metal`, `steel`, `polymer`, ...).
- The surface maps the game makes as raw pixels were turned into images, and the scene was saved with three.js's GLTFExporter. Blender 5.3.1 imported each `.glb` and saved it as a `.blend`, then rendered the preview.
- Size: the BR-7 is 1.093 m long (16,860 triangles), the M9 0.200 m (11,330), the AWM 1.395 m (20,752).
- Not carried over: the scope's lens picture and reticle (drawn live by the game; the lens is dark glass here), the shading the game adds in its shaders (the sun on the gun, shade), the M67 grenade (not asked for).

The export scripts (a small Vite page and a Blender script) are in the session's scratchpad, not the repository, like the weapon viewers.

Files: `dustline_blender/weapons/` (new: the three `.blend` files, `glb/` and `previews/`), `.gitignore` (Blender's backups), `dustline.md` (§6 file map, this entry; the `feat/realistic-faces` entry marked merged).

### 2026-12-12 · `feat/realistic-faces`
**Status:** merged into `dev` (PR #103), after the required Test Run check passed.

The owner said the soldiers' faces looked "too doll like and too plastic" and asked for research, then for all five of its suggestions, with "a .html model for me at the end so i can check it out first." The first version (procedural textures and skin shading on the old code-built head) was turned down: "The eyes look too round, the face still looks plastic, the lips look weird and the beards looks like someone used microsoft paint. Try again." The owner then chose to start from MakeHuman's head, and added: "you can cover the faces a bit more, don't need to actually create a real face that has any resemblance to anyone."

**Findings (why they looked like dolls):**
- One flat colour and one shine over the whole face. Real skin is redder on the nose, cheeks and ears, darker in its creases, and oilier on the forehead and nose than on the cheeks.
- No light under the skin: shadows on skin have soft, warm edges, and thin parts (ears) glow when lit from behind.
- Eyes with no white, iris or catchlight; facial hair as solid raised layers with stair-stepped edges.
- A smooth, simplified shape: a face built from a handful of curves in code has a low ceiling, however it is painted.
- How much of this a player sees: at the game's 90° field of view on a 1080p screen a head is about 77 pixels tall at 3 m, 46 at 5 m and 23 at 10 m; through the 8× scope a face at 40 m is about 50.

**1. MakeHuman's head (`tools/head/build.ts`, `src/game/headMesh.ts`).** MakeHuman's base mesh (hm08) and its targets were released under CC0 1.0 in 2020. The tool takes:
- the head and neck (the body cut below the neck: 4,557 points, 9,056 triangles) and MakeHuman's own layout (UVs) for it;
- a young adult man's shape (the macro targets, a little more muscle than average, a third of each of the three ethnic shapes);
- 38 shapes as morphs: the ethnic shapes (as two differences, since their weights add up to nothing), nose (width, hump, tip, length, flare, height), chin, head shape (square, oval, round, lean, full), mouth and lips, cheeks, brows, eyes, forehead and muscle. Each is **anchored at the eyes**: the macro shapes also change the body's height, which moved the whole head by centimetres under its helmet and away from its eyeballs, so that is taken out. Each also records how far it moves the eyeballs;
- the creases' shadow (ambient occlusion, 64 rays within 3.5 cm, with the eyeballs) and cavity, baked per point;
- the eyelash cards, and a map of the head's radius by azimuth and height (to fit the scarf, strap, glasses and microphone).
The data is 310 KB of base64 (offsets as 8-bit numbers with a scale per shape), in a chunk of its own (`vite.config.ts`).

**2. Faces that are nobody's (`faceShape`, `headLook`).** Each soldier's face is a blend of the shapes, picked from their name: the ethnic mix from the skin tone (with some spread), then every shape by a random amount. No face is modelled on a person. Faces are also covered more:
- the shemagh pulled up over the nose and mouth on about 2 soldiers in 5 (it hides a beard; the strap and microphone go over it);
- wraparound glasses on 3 in 5 (was 45%).

**3. Skin (`faceTextures.ts`).** Textures painted on MakeHuman's layout (512², about 2 mm a texel), from each texel's place on the neutral head (`headBake`), made once and shared:
- colour, as a multiplier of the skin tone: redder nose, cheeks, ears, chin and lids, a yellower forehead, a cooler beard zone, mottling and faint freckles, muted rose lips, and the baked crease shadow kept warm;
- roughness, shine and thinness: an oilier forehead and nose, drier cheeks, wet lips, rougher stubble, less shine in the creases; the ears (and a little the nose's tip) let light through;
- fine pores (a tiled bump map).
The skin shading (`withSkin`): light wraps round into the shadow side (furthest in red), light through the ears when the sun is behind, and a dimmer shine than plastic's (F0 0.025) with a second, sharper lobe.

**4. Eyes.** One eyeball each, at MakeHuman's eye, moved with the face's shape, looking ahead and a little down into the lids' opening. The texture (`eyeTexture`, per eye colour, all five made at load): a pupil, an iris (5.9 mm across its radius) streaked out from it, lighter round the pupil with a dark ring at its edge, a white that's never pure white and pinker in the corners, and the upper lid's shadow. Glossy, so it catches the sky. MakeHuman's eyelash cards carry thin lashes (`lashTexture`): upper lashes curling out, fewer and fainter lower ones. The eyes' narrowing shape is milder (up to 0.35), so the iris shows.

**5. Hair.** Where hair grows is a texture per facial-hair style (`hairTexture`: eyebrows, short hair, beard). Hair you see close up is drawn hair by hair from small textures tiled finer than the face's (about 0.2 mm a hair):
- eyebrows as short strokes lying along the brow, thick by the nose and tapering out;
- a clean shave's shadow, and stubble as specks of single hairs over a faint shadow;
- short hair and the short and full beards as shells over the skin (`withFur`, 3 to 7 layers, 3 to 7 mm): each keeps only the hairs that reach it, and towards an edge there are fewer hairs, and shorter, so a beard thins out instead of ending in a line. Far off, where the hairs blur together, a per-pixel dither keeps that thinning (only there: close up the hairs themselves do it). Each hair is darker at its root and lighter at its tip, some hairs lighter than others, with a sheen. Short hair is only grown below the helmet's rim.
- The darkest hair colours are a little lighter (black hair still catches the light).

**The helmet and the rest.** The helmet is refitted to the new head (centre 18 mm up and 6 mm forward, 130 mm tall, 122 mm to the front): 7–9 mm clear of every face's forehead, more elsewhere, checked over ten faces; its mount and velcro sit on the new shell; the headset's cups are moved out clear of the ears. MakeHuman's neck replaces the old neck cylinder. `PartBuilder`'s flag for a part that keeps its own UVs is now `ownUVs` (was `metreUVs`).

**Cost:**
- A head is about 15,100–30,200 triangles (median 20,500; was about 11,600–12,100): 9,056 skin, the eyes and lashes, the helmet, and the hair shells (the most with a full beard).
- The textures take about 0.4 s to make, once, as the first soldier is made (as the match loads), so no soldier joining later stalls a frame; about 10 MB of video memory with mipmaps.
- Building a head takes about 12 ms (the first one about 60 ms, decoding the data).
- The download grows by 316 kB (188 kB gzipped), in its own chunk; the game's own chunk is 399 kB (142 kB gzipped).

**The viewer:** `dustline-faces-3d.html` (one file, opens from disk), built from the game's own `Soldier` for both versions: today's from a worktree of `dev`, the new one from this branch. It shows them side by side or one at a time; eight soldiers covering the five skin tones, the facial-hair styles, the shemagh, the headset, bare ears and glasses, or any name typed in; four lights (sun in front, from the side, behind, from above); and sizes as in the game (a close-up, 3 m, 5 m, 10 m, and the 8× scope at 40 m).

Files: `tools/head/build.ts` (new), `src/game/headMesh.ts` (new, generated), `src/game/soldierHead.ts`, `src/game/faceTextures.ts` (new), `src/game/Soldier.ts`, `src/game/parts.ts`, `vite.config.ts`, `tests/soldier-face.test.ts` (new, 7 tests: the textures are made once; creases darker, lips redder and shinier than the cheek, the ears thin; hair on the chin and brows but not the forehead or lips, by style; the head on its own layout, with a beard's shells only on the chin and jaw; faces that differ yet keep the eyes in place and fit under the helmet; the shemagh's and glasses' odds; the skin and fur shaders), `README.md`, `dustline.md` (this entry; §2 assets, §3 commands, §6 file map, §7 item 54; the `revert/real-sounds` entry marked merged).

*Verification:* the type check, the production build (no size warning) and the unit tests (`npm test`: 375 of 375 in 30 files, after merging `dev` with the sound revert) pass (one earlier full run under heavy load timed out the hand worker's test, `tests/hands.test.ts`, which this branch doesn't touch; it passed alone and on the rerun). Checked in renders of the real soldiers in headless Chrome with the game's light (close-ups of eight soldiers from the front and side, the eyes, the beards and the hairline) and in the viewer. Not checked in a real match or play-tested by hand.

### 2026-12-16 · `revert/real-sounds`
**Status:** merged into `dev` (PR #102).

The owner listened to `fix/real-sounds` (PR #101) and wrote:

> honestly i tihkn the older sounds sounded a bit better. Can you please revert ?

So PR #101 is reverted whole (`git revert -m 1 2877479`): the code, the build recipe and `public/sounds/` are back to `dev` as it was before it (`0c44924`), byte for byte. This file keeps PR #101's entry below, for the record. §2, §6 and §7 are back to what they said before it.

What comes back with the older sounds: the output's `DynamicsCompressorNode` (threshold -8 dB, ratio 14) and the soft clip that doubles the mix, the build's 6–16 dB of limiting on the shots, the AR-15's shots for the battle rifle and the sniper (pitched down to 74% for the sniper), and the bolt made from the rifle's and pistol's parts. The AK-47 and Tikka T3 recordings and the look-ahead limiter are gone from the repo. They can be had again from PR #101's commit (`018544b`) and the library (the recipe in that commit lists every take).

*Verification:* the tree differs from `0c44924` only in this file; `npm test`, the type check and `npm run build` pass.

Files: everything PR #101 changed, back to before it (`src/game/Audio.ts`, `src/game/audioSynth.ts`, `src/game/soundFiles.ts`, `tools/sounds/recipe.json`, `public/sounds/` (31 files removed, 42 restored), `README.md`; `src/game/peakLimiter.ts` and `tests/peak-limiter.test.ts` removed), `dustline.md` (§2, §6, §7 back to before PR #101; this entry; the `fix/real-sounds` entry marked merged and reverted).

### 2026-12-12 · `fix/real-sounds`
**Status:** merged into `dev` (PR #101), then reverted whole by PR #102 (`revert/real-sounds`).

The owner wrote:

> The sounds still sound cartoony to me. Can you do research on the sounds and update them? You sure that the soudns form the sound folder have been added? I asked a few times regarding this and the sounds form the folder seem way diferent that what we actually have. Can you please double check and if not please start on what i said at the begining.

**The check: the recordings were in the game, but the game changed them.** The library's files were downloaded again (the `~/Downloads/dustline-sounds/ffsl` folder is gone). Rebuilding the old recipe from them gives `public/sounds/` byte for byte. The main folder's built game (`dist/sounds/`) holds the same 65 files. Then the game's own `GameAudio` was run in headless Chrome, rendering offline (an `OfflineAudioContext`) at one spot in the level, and the output was measured against the original files. Your own rifle shot, the loudest 30 ms against 150–600 ms after it (the ring after the bang):

| | Bang over its ring |
|---|---|
| The library's file (AR-15, behind the shooter) | 34 dB |
| `public/sounds/` (after the build's limiter) | 21 dB |
| What the game played | 7.5 dB |

The bang was flattened and its ring lifted by about 26 dB: that is the squashed, "cartoony" sound. Four things did it:
1. **The output's limiter, `DynamicsCompressorNode`** (threshold -8 dB, ratio 14). On a steady tone Chrome's compressor is mild, but it answers a gunshot's first millisecond by pulling the next fifth of a second down by 10 dB or more. Measured on one shot: it took the peak from 0.80 to 0.22.
2. **A doubled mix.** The soft clip's curve was laid out for inputs -2 to 2, but a wave shaper always reads its curve across -1 to 1. Everything was played 6 dB louder than written, straight into the compressor and the clip. A rifle 30 m away came out at full scale.
3. **The build's limiter, 6–16 dB off every shot's peak** (`recipe.json` `limits`), then 5–13 dB of gain at play (`trims`), to win back the loudness.
4. **The reverb on your own shot** (a send of 0.4; 0.55 for the sniper), over a recording that already has the range's open air in it.

Also, the sniper was the AR-15's recording played at 74% speed (a pitch-down a real gun never makes), its bolt was the rifle's and pistol's parts slowed down, and the BR-7 (7.62×51) used 5.56 mm recordings.

**Research.** A game gun is built in layers: the close report, the mechanics, a low thump, and distance versions with their own tails, chosen by distance. The tail is handled apart from the bang, not squashed into it ([Splice on gun sound layers](https://splice.com/blog/?p=16617); GTA IV's audio team described about ten layers placed by distance, in a GamesRadar interview). Games after realism (Hunt: Showdown, in an 80.lv article on its sound) use real recordings and realistic falloff, and let the shot's dynamics carry it. So: keep the recordings as made, pick them by distance (as the game already did), and limit only real overloads.

**What changed**
- **Output (`Audio.ts`, `peakLimiter.ts` new).** The compressor is replaced by a look-ahead peak limiter run as an AudioWorklet. It sees 3 ms ahead and turns the gain down before a peak instead of after (ceiling 0.89, release 0.12 s), so it touches nothing under full scale. The soft clip now really covers -2 to 2 (the signal halved into it) and is linear up to 0.9. The mix goes in at 1.4× (`MASTER_GAIN`): your own shot's first instant goes about 2 dB over and is rounded off there. Everything else is about 3 dB quieter than before (1.4× instead of the accidental 2×). Where an AudioWorklet can't run (a LAN address over plain http is not a secure page), only the soft clip guards the output.
- **The build (`recipe.json`).** Shots now lose 4 dB at most (your own), 3 (near), 2 (mid), 0 (far), instead of 16/16/10/6. Gain at play: none on your own shots, +4 dB near, +8 dB mid and far (a recording levelled to full scale, then quieter by distance in the game).
- **Your own shot.** Reverb send 0.12 (was 0.4; 0.55 sniper). Every shot's pitch varies by ±1% (was ±2–3%), so takes don't repeat exactly without sounding tuned.
- **New recordings, same library (The Free Firearm Sound Library, CC0):**
  - **BR-7: AK-47** (7.62 mm, the nearest it has to 7.62×51), replacing the AR-15's shots: 7 from behind the shooter (`C_39`, `C_42`), 10 near (`C_25`, `C_28`, one microphone each), 4 mid (`C_31`, `C_37`, `C_38`), 4 far (`C_17`, `C_23`, `C_24`). The rifle's reload keeps the AR-15's magazine and charging-handle recordings.
  - **AWM: Tikka T3** (.30-06 bolt action, the nearest it has to .338): 4 from behind (`W_26`, `W_28`), 6 near (`W_27`, `W_29`), 4 mid (`W_22`, `W_24`), 4 far (`W_23`, `W_25`). No pitch change.
  - **The AWM's bolt: the Tikka's own.** The handle turned up (`W_6`), the bolt drawn back to its stop (`W_9`), pushed home and locked (`W_12`). Each is timed by its loudest moment (`leads`): the click at the start of the lift, the stop at the end of the draw, home at the end of the push.
  - **The AWM's magazine: the Tikka's** (`W_3`, `W_5` out; `W_4` in, timed by its seating click).
- **The sound bank (`audioSynth.ts`).** The sniper has its own shot lists (`ShotSound`); until its recordings load they hold the rifle's synthesized shots. New synthesized stand-ins for the bolt's three parts and the sniper's magazine, timed like the recordings. They are made after every other sound, so all 169 earlier synthesized sounds come out the same (compared sample by sample with `dev`).
- 94 files, 1,062 KB (was 65 and 614 KB). The pistol keeps the Walther PPQ, re-cut with the lighter limiting.

**Measured (the game's own audio code, rendered offline at one spot in the level with its wall echoes; bang over ring as above)**

| | `dev` | Now | The recording |
|---|---|---|---|
| Your rifle | 7.5 dB | 28.8 dB | 36.8 dB (AK-47) |
| Your sniper | 6.7 dB | 29.1 dB | 36.7 dB (Tikka) |
| Another rifle, 6 m | 24.0 dB | 34.3 dB | |
| 8-shot burst | -0.1 dB (all one roar) | 4.8 dB | |

The rest of the gap to the recordings is the level's echoes and the reverb, as intended. In `dev` every case peaked at full scale, a rifle at 30 m included. Now your own shot peaks at the ceiling, another rifle at 6 m about 3 dB under it, and one at 30 m about 8 dB under.

*Verification:*
- `npm test` (372, 4 new: the limiter never passes its ceiling, passes anything under it unchanged and only late, turns down ahead of a peak and lets go, and runs as the worklet's source on its own), the type check and `npm run build` pass.
- The built game on the real server, headless Chrome on the GPU, a match with the sniper against bots: all 94 recordings fetched and decoded, the limiter worklet made, 96 sounds played, no console errors or warnings.
- **Not listened to by the person who built it.** A listening page for the owner, with the original file, `dev` and this branch side by side, was made in the session's scratchpad.

Files:
- New: `src/game/peakLimiter.ts`, `tests/peak-limiter.test.ts`; 31 files in `public/sounds/` (`gunshot*.sniper-*`, `gunshotOwn.rifle-5` and `-6`, `reload.boltUp`, `reload.boltBack`, `reload.boltForward`, `reload.sniperMagRelease`, `reload.sniperMagIn`).
- Rebuilt: every other `gunshot*` file in `public/sounds/` (the rifle's from the AK-47; the pistol's re-cut).
- Changed: `src/game/Audio.ts`, `src/game/audioSynth.ts`, `src/game/soundFiles.ts`, `tools/sounds/recipe.json`, `public/sounds/CREDITS.md`, `README.md`, `dustline.md` (§2 assets, §6 file map, §7 items 30, 50 and 54, this entry; the `perf/review-fixes` entry marked merged).

### 2026-12-12 · `perf/review-fixes`
**Status:** merged into `dev` (PR #100), after the required Test Run check passed.

The owner asked for a code review of the whole project, focused on "performance optimization without compromising detail", then: "fix all of them, generate a PR and merge to dev." The review found ten things. Each fix keeps the picture as it was.

**1. Shaders compiled for the wrong picture (`Engine.ts`, `compileShaders`).** The match compiled every shader while loading, so nothing would stall the first time it's drawn. three.js builds a different shader for a picture drawn off screen (linear colour, no tone mapping) than for the screen. With the post effects on (the default), every frame is drawn off screen, but the shaders were compiled for the screen. So they all compiled again in the first frames of play, and each soldier's again when he first appeared.
- Now the world, your own body and each soldier are compiled with the post effects' picture bound, and the first-person view is warmed up the same way.
- Without the post effects they're also compiled off screen (a 1×1 picture, `offscreenProbe`), as the sniper scope's picture draws the world.

**2. Shadows drawn twice while scoped (`Engine.ts`, `frame`).** The scope's picture and the frame each drew both of the sun's 4096² shadow maps, from the same place. Now the frame uses the maps the scope's picture has just drawn (`shadowMap.autoUpdate` off for the world's draw only; the gun's own light still draws its map).

**3. The first look through the scope stalled.**
- The scope's picture is now made while the match loads (`Weapon.scopePicture`, called from `warmUp`).
- The post effects draw every pass once while the match loads (`PostFx.warmUp`): ambient occlusion, the motion blur, the scope blur and bloom. Their shaders and pictures are made then.

**4. Small things in the wide shadow map (`shadowCascade.ts`, `clutter.ts`, `debris.ts`, `World.ts`).** Pebbles, grass tufts and casings were meant to cast the sun's shadow only in the fine map round the player, since the wide map's texels (about 2 cm, blurred over a few) are as big as they are. They were drawn into the wide map every frame too.
- They are now on a layer of their own (`FINE_SHADOW_LAYER`) that only the camera and the fine map see: stones and rubble under 6 cm (`PEBBLE`; each kind is now two meshes), the grass, the casings and the grenade's lever. The bigger stones, the rubble and the magazines still cast in both maps.
- Without the soft-shadow shader there is no fine map, and the wide map draws them all as before.

**5. Uncapped frame rate spun a CPU core (`graphics.ts`, `FrameLoop`).** With VSync off and 4 frames waiting for the graphics card, the loop checked again at once, over and over. Now it checks again after a 1 ms timer; the frames still queued keep the card busy meanwhile.

**6. The main menu's panel blur (`styles.css`, `MenuDust.tsx`).** The open panel blurred the screen behind it (`backdrop-filter`), and the drifting dust made the browser redo that every frame.
- The menu's panels no longer blur what's behind them, and the dust isn't drawn behind the open panel.
- Only 18% shows through the panel, so it looks the same: in screenshots with the dust in the same places, the panel differs by at most 2 levels of 255.
- The film grain was left as it is. Its grey isn't the overlay blend's neutral 50% (the SVG filter works in linear colour), so it does show: removing it changed the menu by about 1 level on average.

**7. The HUD redrawn 20 times a second (`Engine.ts`, `emitHud`; `hud.ts`; `GameView.tsx`; `Hud.tsx`; `Scoreboard.tsx`; `Loadout.tsx`).**
- An unchanged HUD state isn't sent again; it's compared as text.
- To make that common, the players carry only what the HUD shows (`HudPlayer`: no positions), the time left is in whole seconds (as shown), and the crosshair's gap is to a quarter pixel.
- The same players array is sent until they change, and the scoreboard, the loadout picker and the controls list are memoised (`memo`), with the game view's callbacks kept the same between renders.

**8. Empty slots still drawn.**
- Each debris pool draws only up to its last piece in use (`Pool.fit`).
- Each particle pool steps, sends and draws only up to its last live particle, and starts again at the front when all are gone.

**9. The gun's sunlight test (`sunlight.ts`, `shared/physics.ts`).** It asked for the nearest hit on 20 rays a frame, allocating on every box hit. Now it asks only whether something is in the way (`rayBlocked`, `rayHitsBox`: they stop at the first hit and allocate nothing), with one reused origin.

**10. The menu logo's sheen (`MainMenu.tsx`, `styles.css`).** The sweep moved a gradient's position (`background-position`), which the browser repaints, with both drop shadows, every frame. Now a slanted band slides across "DUST" with a bright copy of the word sliding back inside it (transforms only). The browser's compositor runs it, and the letters and their shadows are painted once. Compared at three moments of the sweep and at rest, it looks the same; only the letters' anti-aliased edges differ (solid colour against a clipped gradient).

Files: `src/game/Engine.ts`, `src/game/postFx.ts`, `src/game/Weapon.ts`, `src/game/World.ts`, `src/game/shadowCascade.ts`, `src/game/clutter.ts`, `src/game/debris.ts`, `src/game/Effects.ts`, `src/game/graphics.ts`, `src/game/hud.ts`, `src/game/sunlight.ts`, `shared/physics.ts`, `src/components/GameView.tsx`, `src/components/Hud.tsx`, `src/components/Scoreboard.tsx`, `src/components/Loadout.tsx`, `src/components/MainMenu.tsx`, `src/components/MenuDust.tsx`, `src/styles.css`, `tests/physics.test.ts`, `tests/particles.test.ts`, `dustline.md` (§6, this entry; the `feat/motion-blur` entry marked merged).

*Verification:* the type check, the production build and the unit tests (`npm test`: 368 of 368 in 29 files) pass. New tests:
- `rayBlocked` and `rayHitsBox` give the same answers as `raycastWorld` and `rayBox` on 4,000 seeded rays through the level.
- A particle pool draws only up to its last live particle.

The particle test now expects a fresh start at the front of the pool after all particles are gone.

**Played in the real game:** a production build, served by the game server, in Chrome on the graphics card: an offline match against bots, with the sniper.
- **Shaders (items 1 and 3):** WebGL programs linked, counted. Before: 127 in all, 8 of them during play (3 at the first look through the scope). After: 81, all while the match loads, none during play.
- **What was seen:** the ground with pebbles, grass and their shadows round the player; the scope with the world blurred round it and the shadows still there; a scoped shot; the HUD's health, ammo and damage indicator updating. No console errors.

Not play-tested by hand. Frame times were not measured on a weak computer.

### 2026-12-12 · `feat/motion-blur`
**Status:** merged into `dev` (PR #99).

The owner asked: "Please check if it would be possible to add motion blur in the game. Do research on this and let me know the findings. If all is good you can add it as a setting under Option -> Graphics in the main menu."

**Findings:**
- **The usual technique.** Games blur with velocities: how far each pixel moved on the screen since the last frame.
  - The full form (Unity HDRP, Unreal; McGuire et al. 2012) draws every moving mesh a second time to get its own velocity. Fast objects then blur even with a still camera.
  - The cheap form is the camera's motion blur (GPU Gems 3, ch. 27). It works each pixel's velocity out from the depth picture and the camera's last position, in one full-screen pass, and blurs what turning and moving do to the view.
- **three.js.** The version used here (0.187) has a motion blur only for its WebGPU renderer (`tsl/display/MotionBlur.js`); the game draws with WebGL. The WebGL passes have none (`AfterimagePass` is a fading trail, not a blur).
- **What fits.** The game already draws the frame into an off-screen picture with its depth (`postFx.ts`) and draws the gun after the world, so the camera's motion blur fits as one more pass before the gun. The full form would draw the whole scene twice each frame, for soldiers moving across a still view: not worth it.
- **Shooters** usually offer it as an option, often off by default: it costs clarity in a fast turn, and some players get motion sick.

**Now (`postFx.ts`, `graphics.ts`, `Engine.ts`, `MainMenu.tsx`):**
- **Options → Graphics → Motion blur**, off by default. It applies from the next match, like the other effects. On its own it turns on the off-screen pipeline too.
- **How it works.** After the world and its ambient occlusion, each pixel's place in the world comes back from the depth. It is projected the way the camera saw it the frame before, and the pixel is blurred along the line between the two: 12 samples, each pixel starting at a different point along the line (interleaved gradient noise), so the steps don't show.
- **Frame-rate independent.** The blur is as long as a 1/120 s exposure would make it (a film camera's 180° shutter at 60 FPS), at any frame rate. The same 180°/s turn rendered at 30, 60 and 240 FPS gives about the same blur.
- **Kept in check:**
  - a fast flick is capped at 6% of the screen's height;
  - a change of zoom (aiming, the scope) doesn't blur;
  - a jump of the camera (a respawn) or a pause doesn't blur;
  - a point behind the camera the frame before doesn't blur (the known failure of this technique in a fast turn).
- **The gun and hands** are drawn after it, so they stay sharp, as your eyes follow them. The HUD isn't touched.
- **With the scope blur (`feat/scope-blur`).** It came into `dev` while this was being made. Both blurs are kept: the motion blur first, then the scope's.
- **Not blurred:** other soldiers moving across a still view, grenades and debris in flight, and anything else that moves on its own. Only the camera's motion blurs.

Files: `src/game/postFx.ts`, `src/game/graphics.ts`, `src/game/Engine.ts`, `src/components/MainMenu.tsx`, `tests/settings.test.ts` (1 new test: motion blur off by default and in settings saved before it existed; two updated), `README.md` (Options → Graphics), `dustline.md` (§6 `postFx.ts` and `graphics.ts`, §7 item 53, this entry; the `feat/scope-blur` entry marked merged).

*Verification:* the type check, tests and build pass. I rendered the real level through the real `PostFx` in headless Chrome, two frames with the camera moved between them:
- standing still: the same picture as with the blur off;
- turning at 180°/s, at 30, 60 and 240 FPS: about the same blur each time;
- a 600°/s flick: capped;
- strafing at 6 m/s: the near pole blurs more than the far walls;
- the first-person rifle stays sharp in every case.

*Cost:* timed on the GPU (an RTX 3070 laptop, Direct3D 11 through ANGLE, at 1424×805): about +0.2 ms a frame (2.73 against 2.53 ms). Not measured on a weaker GPU (item 18). Not play-tested by hand.

### 2026-12-12 · `feat/scope-blur`
**Status:** merged into `dev` (PR #98).

The owner asked: "[Scope Shaders] Add a bit of background blur when the scope is used."

**Now (`postFx.ts`, `Engine.ts`):**
- While you look through the sniper's scope, the world round the scope is softly blurred, as it is for an eye focused through the scope. The gun, the hands, the scope and the magnified picture in its lens stay sharp.
- **When:** the blur comes in as far as the scope is up (`Weapon.scoped`), so it fades in and out with the scope instead of switching.
- **How (`PostFx.blurWorld`):** after the world and its ambient occlusion are drawn, and before the gun:
  - the picture is halved;
  - it is blurred across, then down, with a 9-tap Gaussian (`GAUSS`);
  - it is laid back over the world (`BLEND`), keeping the picture's marks in its alpha.
- **How much:** the spread is 0.35% of the screen's height (`SCOPE_BLUR.sigma`; about 4 px at 1080p), at full strength when fully scoped (`SCOPE_BLUR.strength`). It is the same at any resolution.
- **Cost:** it runs only while scoped: three half-size passes and one full-size pass. Their two half-size pictures are made the first time you scope.
- **No post effects:** the blur is part of the post effects pipeline. With ambient occlusion and bloom both off, there is no off-screen picture to blur, and the world stays sharp.

Files: `src/game/postFx.ts`, `src/game/Engine.ts`, `dustline.md` (§5 the AWM, §6 `postFx.ts`, this entry; the `feat/realistic-arms` entry marked merged).

*Verification:* the type check, the production build and the unit tests (`npm test`: 365 of 365 in 29 files) pass. Rendered scoped at 4× with the game's post effects, with and without the blur:
- with it, the world round the scope is soft and still easy to read, and the lens's picture, the reticle and the gun are sharp;
- a first try at twice the spread was too strong for "a bit".

Not play-tested by hand.

### 2026-12-12 · `feat/realistic-arms`
**Status:** merged into `dev` (PR #96).

The owner didn't like the arms: "They seem like cylinder tubes with hands coming out of them." I researched how real arms are shaped and showed them a 3D viewer of a new arm (`dustline-arms-3d.html`, outside the repo). They approved it: "looks good. please implement it to both the players and the bots."

**Before:** each forearm was a straight tube from the glove to off-screen, and each soldier's arm was two capsules.

**Now:** the arm is modelled from the shoulder to the wrist, in first person and on every soldier (`src/game/armShape.ts`, new).
- **The shape.** The arm is a loft of 20 measured cross-sections, each with its own radius in 8 directions. Sizes follow ANSUR II for an average male soldier:
  - upper arm 31 cm and forearm 26 cm, joint to joint;
  - forearm 287 mm round at its fullest;
  - wrist 176 mm round, flat (65 × 48 mm).
- **What it gives.** The deltoid's cap and the dip where it inserts; the biceps in front and the triceps behind; a bony elbow, wider than it is deep; the full top of the forearm on the thumb side; a flat wrist.
- **Posing.** It is posed by three joints (shoulder, elbow, wrist) and the way the palm faces:
  - the cross-sections are rigid rings, blended across the elbow, so bending folds the arm instead of kinking a tube;
  - the forearm's twist is spread from the elbow to the wrist, as a rig's twist bones do, so turning the hand doesn't wring the wrist;
  - bent far, the rings in the crook of the elbow would fold back over each other, so the flesh there is squeezed just short of that, as a real crook is.
- **The sleeve.** The same loft, looser and rounder, since cloth bridges the hollows:
  - it creases in the crook of the elbow as it bends;
  - cloth stacks above the cuff;
  - the cuff closes round the glove's cuff.
  - The camo runs in metres round the arm, at the same scale as the uniform, and its seam runs down the inside of the arm.
- **First person** (`viewParts.ts` `ViewArm`, laid by `Weapon.ts` and `grenadeView.ts`):
  - each arm runs from its hand to a shoulder 30 cm out, 26 cm below and 12 cm behind the eye (`SHOULDER_R`, mirrored for the left), with the elbow worked out from the forearm's direction;
  - with the rifle or the sniper, the right shoulder moves as the gun's butt moves (aiming, the reload's turn, the sprint carry, the bolt), as a butt stays in the shoulder's pocket, so the upper arm passes beside the butt, never through it. A check of the session working on the sniper's bolt found the first version's upper arm through the butt; a probe of every arm point against every gun mesh now finds none in any pose checked;
  - it is rebuilt only in frames where the hand or the shoulder moved;
  - it replaces the old `forearm`/`armMesh` for the rifle, pistol, sniper and grenade, in every pose: hip, aimed, reloads, the sniper's bolt, and the grenade's pin and throw.
- **Soldiers (bots and other players)** (`Soldier.ts`):
  - each arm is built once, in the rifle pose, and shared by every soldier, 10% bulkier for their build;
  - the upper arm and forearm stay separate pieces for the ragdoll;
  - the armband is now a 4.5 cm band that follows the sleeve;
  - the elbow pads and gloves are unchanged.
- **The camo on the soldiers' sleeves.** The soldier's part builder used to give every part box-projected texture coordinates, which streak on a tube. A part can now keep its own (`userData.metreUVs`, `parts.ts`).

Files: `src/game/armShape.ts` (new), `src/game/viewParts.ts`, `src/game/Weapon.ts`, `src/game/grenadeView.ts`, `src/game/Soldier.ts`, `src/game/parts.ts`, `tests/arm-shape.test.ts` (new, 5 tests: the forearm's and wrist's girth; the shoulder, elbow and wrist lie on the posed arm's axis; the sleeve stays over the arm everywhere at any bend; a left arm is the right one mirrored and faces outward; the crook never folds from straight to 150°), `dustline.md` (§6 `armShape.ts`, `viewParts.ts`, `Soldier.ts` and `parts.ts`, §7 item 52, this entry; the `chore/split-vendor-chunks` entry marked merged).

*Verification:* the type check, tests and build pass. I rendered the real `Weapon` and `Soldier` classes from a preview page in headless Chrome, before (`dev`) and after. For each first-person pose, a probe also tested every arm point for being inside a gun mesh (ray parity on three axes). The upper arms are clear of the guns in every pose: the rifle's and the sniper's hip, aim, reload and sprint, every step of the bolt, the pistol, and the grenade's pin and throw. Only the sleeve's last centimetre over the glove's cuff touches the furniture, which the hand covers. The poses rendered:
- first person: the rifle at the hip, aimed, reloading and sprinting; the pistol at rest and reloading; the sniper at rest and working the bolt; the grenade ready and thrown;
- a soldier from the back, side, front and close up.

Not play-tested by hand.

### 2026-12-12 · `fix/scope-glint-blend`
**Status:** merged into `dev` (PR #97).

The owner reported two things about the sniper rifle:
1. "the scope flare still looks bad ... when a bot uses the sniper and looks through the scope the flare looks like a white ball in a black box."
2. "when I pull the bolt the hand clips through the gun."

**1. The glint's black box (`Soldier.ts`).** `fix/sniper-glint-scroll` made the glint smaller, dimmer and only shown at range, but not the black box.
- **The cause:** the glint's sprite was marked `markUntoned` (`postFx.ts`). That mark is for small opaque unlit dots. With the post effects on (the default), it draws the material with no blending and full opacity. So the sprite's whole square was drawn: the white glow in the middle and its black corners, a white ball in a black box. The renders of that fix had no post effects, so they missed it.
- **Now:** the glint is marked `markBright`, as the muzzle flash is. It is added onto the picture, so its black corners add nothing, and its hot core is brighter with the post effects on. `dispose` unmarks it.

**2. The hand on the bolt (`Weapon.ts`, `poseSniper`).** The right hand turned rigidly with the bolt about the bore as the bolt was lifted, so at the top of the lift the fingers lay over the receiver's top and its rail.
- **Now:** the hand follows the knob, moved to wherever the knob is. It turns with only 15% of the bolt's lift (`BOLT_HAND_ROLL`), so it stays on the receiver's right side, the fingers hooked round the knob.
- **The new arm models:** a session working on `feat/realistic-arms` changes the arm lines at the end of `poseSniper` (and `Soldier.ts`'s arms, not the glint). It will keep this change when it merges `dev`.

Files: `src/game/Soldier.ts`, `src/game/Weapon.ts`, `dustline.md` (this entry; the `chore/split-vendor-chunks` entry marked merged).

*Verification:* the type check, the production build and the unit tests (`npm test`: 360 of 360 in 28 files) pass.
- **The glint:** rendered with the game's post effects on, a scoped sniper soldier facing the camera at 30 m. Before: a white disc in a black square. After: a soft glow, no square.
- **The bolt:** rendered from outside the gun, at the bolt's lift (0.26 and 0.32 of its cycle). Before: the fingers over the rail. After: the hand on the receiver's right side, its fingers round the knob, clear of the rail and the scope.
- **With the new arms:** checked again with `feat/realistic-arms` (PR #96) applied as well. The change applies cleanly and the type check passes. Renders and a measurement of the hand's points inside the gun (a ray test, along the bolt's cycle) show the fingers still off the rail and the scope. The palm still sinks a little into the receiver's rear right side while the bolt is back, about a quarter of the overlap without this change, hidden under the hand.
- Neither was play-tested by hand.

### 2026-12-12 · `chore/split-vendor-chunks`
**Status:** merged into `dev` (PR #95).

The owner pasted the production build's warning: "Some chunks are larger than 1200 kB after minification."

**Before:** the whole app was one script, 1,214 kB minified (355 kB gzipped): the game's code together with three.js and React. `vite.config.ts` had raised the warning's limit to 1,200 kB for three.js, and the sniper rifle's code took the chunk just past it.

**Now (`vite.config.ts`):**
- The build puts three.js and React in chunks of their own (`build.rolldownOptions.output.codeSplitting`).
- The script is now three: the game's code 365 kB (130 kB gzipped), three.js 631 kB (158 kB) and React 218 kB (68 kB). The page loads them in parallel, and the total is the same as before.
- The libraries change far less often than the game, so after a release a browser that has them cached downloads only the game's chunk again.
- The warning's limit is now 700 kB. three.js alone is about 630 kB, one library that can't usefully be split, and the warning still catches any chunk that grows past that, the game's own code included.

Files: `vite.config.ts`, `dustline.md` (§6 `vite.config.ts`, this entry; the `fix/sniper-glint-scroll` entry marked merged).

*Verification:* `npm run build` gives no warning, and the type check passes. The production build was served with `vite preview` and opened in headless Chrome: the menu came up, with the three chunks and the hand worker loaded and no errors in the console. A match was not started from it.

### 2026-12-12 · `fix/sniper-glint-scroll`
**Status:** merged into `dev` (PR #94).

The owner reported two things about the sniper rifle:
1. "when the bots use the sniper rifle a big bright flash appears in front of them. Easily reproducible with hard bots."
2. "Switching between 4x and 8x zoom should be done by the scroll wheel. The right click should just cancel the zoom."

**1. The flash was the scope's glint (`Soldier.ts`).** A soldier looking through the sniper's scope (Hard bots do whenever they aim) shows a glint on the scope towards the camera when it points at it.
- **The cause:** it was drawn at a fixed share of the screen (9% of its height, whatever the distance), four times brighter than white, untoned and additive, and it showed within 20° of dead on. Up close that is a bright disc in front of the soldier, and with bloom on (the default) it spread into a big flash.
- **Now:**
  - It shows only at range: it fades in from 15 m and is full from 30 m (`GLINT_RANGE`). Up close you can see the soldier and his rifle anyway.
  - It is smaller (at most 3.5% of the screen's height, `GLINT_SIZE`) and about a third as bright (1.5× white).
  - It shows only within about 10° of dead on (it was 20°), and its shimmer is slower and slighter.

**2. The scope's controls (`Engine.ts`, `Hud.tsx`, `styles.css`).**
- **Right click** goes up to the scope and back down to the hip (`toggleScope`; it used to step hip → 4× → 8× → hip).
- **The mouse wheel**, while scoped, changes the zoom: up zooms in to 8×, down out to 4× (`onWheel`). There is at most one step per 0.15 s (`WHEEL_STEP`), because a trackpad sends many events for one swipe. Each step clicks.
- The zoom you picked is kept when you come off the scope and go back up, until your next spawn (4× then).
- The wheel does nothing else in the game, and nothing while not scoped.
- The HUD's zoom readout under the scope now says "scroll to zoom".

Files: `src/game/Soldier.ts`, `src/game/Engine.ts`, `src/components/Hud.tsx`, `src/styles.css`, `README.md` (controls, the AWM), `dustline.md` (§5 controls and the AWM's glint, this entry; the `fix/loadout-gun-pictures` entry marked merged).

*Verification:* the type check, the production build and the unit tests (`npm test`: 360 of 360 in 28 files) pass. The glint was checked in renders of a scoped sniper soldier facing the camera: before the fix there was a white flare in front of him at 7 m; after it there is none at 7 m, a small soft glint at 30 m and a small point at 50 m. These renders have no bloom. The wheel and the right click were checked only by the type check, not in a running game or by hand.

### 2026-12-12 · `fix/loadout-gun-pictures`
**Status:** merged into `dev` (PR #93).

The owner asked: "The image representation on the rifle and the sniper rifle in the choose load-out when entering a game looks wrong. Please adjust it and make it to resemble the real 3d model of the weapons."

**Before:** each loadout card showed a hand-drawn icon, a few rectangles and one outline in `Loadout.tsx`. They looked little like the guns: the rifle had no holographic sight, front sight or real stock, and the sniper had no thumbhole stock or muzzle brake. Both were stretched to the same length.

**Now:**
- **Traced from the models** (`src/components/gunIcons.ts`, new): each gun's merged geometry (`rifleGeometry()`, `sniperGeometry()`) was rendered from its right side, muzzle to the right, orthographic at 1 mm a pixel, in flat tones. Each tone's outline was then traced along the pixel edges and simplified (Ramer-Douglas-Peucker, 1.6 mm). Loops under 40 mm² were dropped, since they vanish at icon size.
- **Three tones, as on the real guns:** the whole gun at 40%, the furniture and metal over it, and the furniture (stock, grip, handguard) on top at full strength. So the black rubber and openings show darkest, the metal next, and the tan or olive furniture lightest, all in the card's one colour (muted, sand when chosen).
- **True scale:** both icons share one view box at 10 mm a unit, so the sniper (1395 mm) shows longer than the rifle (1093 mm). In the main menu the icon fills the card's width (`aspect-ratio`). On the join and pause screens it is at most 34 px tall.

Files: `src/components/gunIcons.ts` (new), `src/components/Loadout.tsx`, `src/styles.css`, `tests/gun-icons.test.ts` (new, 3 tests: every primary has an icon inside the view box; each icon is its model's length and height within 3 mm; the furniture sits inside the gun and the sniper is longer), `dustline.md` (§6 components, §7 item 51, this entry; the `feat/sniper-rifle` entry marked merged).

*Verification:* `npm run build` (type check and production build) passes, and the unit tests (`npm test`) pass: 360 of 360 in 28 files. The real `LoadoutPicker` was rendered with the game's styles in headless Chrome, before and after, in the main menu and the compact join and pause cards. It was compared with a lit side-on render of each model. Not checked in a running game.

### 2026-12-11 · `feat/sniper-rifle`
**Status:** merged into `dev` (PR #92).

The owner asked for a new gun: "Please introduce the Sniper rifle. Model it after the AWP." After the research they chose: the .338 Lapua Magnum round; 100 damage for a headshot and 75 for a body hit; a shader scope where right click switches the magnification between 4× and 8×; only Hard bots carry it; and a loadout system, "simple and clean like the main menu". They also asked for an HTML viewer of the 3D model, at the quality of the pistol and the rifle.

**1. The loadout (`shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `src/components/Loadout.tsx` (new), `MainMenu.tsx`, `Hud.tsx`, `App.tsx`)**
- You pick a primary weapon, the BR-7 rifle or the AWM sniper rifle (`PrimaryId`, `PRIMARIES`). The pistol and the two grenades always come with it (`carried`).
- The picker (`LoadoutPicker`) is two cards: the gun's outline, its name and round, and bars for damage, fire rate, range, handling and magazine. It is a **Loadout** page in the main menu, after Play Online, and a compact version on the join screen and the pause screen. The choice is saved with the settings.
- The server takes the primary from `join` and from a new `loadout` message. A change applies at the next spawn: on the join screen that is when you join, and mid-match it is your next respawn ("A new loadout comes with your next spawn."). The server refuses shots from a gun you don't carry. Kills top up only the guns you carry.

**2. The AWM sniper rifle (`shared/constants.ts`: `SNIPER`, `SCOPE_ZOOMS`)**
- Bolt action, .338 Lapua Magnum (impact 2), 75 damage to the body and 100 to the head (a headshot kills from full health), one shot every 1.35 s, a 5-round magazine and 20 in reserve, reload 2.7 s (5 + 1) or 3.6 s from empty, 300 m range.
- Balance: from the hip it is very inaccurate (0.09 rad); scoped and still it hits the red dot (0.0003 rad); moving adds 0.07 and the air 0.12.
- The scope's view sways (`SWAY` in `Engine.ts`, less crouched, more moving). The sway moves the view and the shot together, so you see where the round goes. Holding the sprint key while scoped holds your breath: almost still for up to 4 s, then it sways harder until your breath comes back. The HUD shows the zoom and a breath bar.
- Mouse sensitivity is divided by the zoom while scoped.

**3. The scope (`Weapon.ts`: `renderScope`, `scopeLensMaterial`; `Engine.ts`)**
- Right click goes hip → 4× → 8× → hip, with a click (`cycleScope`). Switching weapons drops the scope.
- It is a real lens, not a full-screen overlay. While you look through it, the world is drawn a second time from your eye into a 768² picture, magnified to the zoom, and shown on the scope's rear lens. Around it you still see the world at the normal field of view.
- The lens's shader draws a duplex reticle (fine cross, mil dots, thick posts from three sides) and a small lit red dot. The picture darkens to the rim, and on one side when the gun bobs or kicks off your eye (the eye box). At the hip the lens is dark coated glass.
- Your scope glints at the soldiers you point it at (`Soldier.ts`: a sprite on the scope, brightest straight on, gone past about 20°). Snapshots carry `scoped` for this.

**4. The model (`src/game/sniperModel.ts` (new), `gunShapes.ts`)**
- An AWP-style rifle at real size: 1230 mm, with a 27" heavy barrel and a muzzle brake. It has a round action on a black chassis, with an ejection port in its right side, and a thumbhole stock of two olive polymer halves, with a flat cheek pad on the butt and a butt pad on spacers. It also has a big trigger guard, a 5-round box magazine, and a 34 mm scope with a 56 mm objective, turrets and a power ring, in two tall rings on a rail.
- The outlines live in `gunShapes.ts` (`SNIPER_*`), shared with the hand fitting.
- Soldiers who carry it share one merged copy (`sniperGeometry`).

**5. Hands, bolt and reload (`Weapon.ts`, `handPoses.ts`, `src/game/boltCycle.ts` (new))**
- The right hand holds the thumbhole grip, and the left holds the fore-end from below.
- After each shot the right hand leaves the grip for the knob, lifts the bolt 60°, pulls it 115 mm back, pushes it home and turns it down, then returns. A casing flies out as the bolt comes back. Meanwhile the gun comes in a little and turns its right side, the bolt's, towards you, so the hand working it is in view.
- The timing is one clock in `boltCycle.ts`, shared by the view, the casing, the sound and the fire rate. A reload pressed during the bolt waits for it.
- The reload: the left hand pulls the magazine (it drops and lands with its own sound) and seats a new one. From empty, the bolt is worked at the end.
- Sounds (`Audio.ts`): the rifle's recorded shots, pitched down and louder, heard further away. Also a synthesized bolt cycle and scope click.

**6. Bots (`server/bot.ts`, `server/hardBot.ts`)**
- Only Hard bots carry the sniper rifle; Easy and Medium keep the rifle.
- Before each shot a sniper bot holds its aim on you for 0.45–0.9 s, then fires one scoped round (0.004 rad spread) and waits out the bolt.
- It draws the pistol for anyone within 8 m and goes back to the sniper rifle past 14 m. In cover it reloads early below 3 rounds.

**7. Model fixes after the owner's look at the viewer** (`sniperModel.ts`, `gunShapes.ts`, with `handPoses.ts`, `Weapon.ts` and `Soldier.ts` following):
- **The bipod is gone.** Its legs looked unattached under the fore-end; the owner asked for it to be removed entirely. The sling stud under the fore-end stays.
- **The trigger faced the wrong way.** Its tip curled back towards the shooter; it now hangs from its pivot and curls forward, towards the muzzle (`SNIPER_TRIGGER`, mirrored). The trigger finger is refitted to it.
- **The open bolt went through the stock.** Drawn back 115 mm, the shroud and cocking piece ran into the comb behind the action. The stock's top now dips below the bolt behind the receiver (16 mm under the bore, from the receiver to just past the bolt's reach) and rises to the comb behind it. The butt and the cheek piece start 2–4 cm further back, and the thumbhole's top is 6 mm lower, to keep the bridge over it. The bolt's body now runs back to the shroud, so the open bolt is one piece behind the receiver instead of the shroud floating behind a gap. The chassis strip ends at the receiver.
- **The scope was too long in front.** The sunshade is 30 mm instead of 65, and the tube 15 mm shorter in front: 50 mm off the front end in all (the objective lens is now at z −0.285).
- **The scope sits higher.** It is 70 mm over the bore instead of 62 (`SNIPER_BORE` −0.062 → −0.07), on taller ring bases that reach down to the rail clamps. The scope's axis is still the gun's origin, so the eye and the scope picture are unchanged, and the rest of the gun is 8 mm lower under it. The hands' fitting points and pivots now follow `SNIPER_BORE` instead of fixed numbers, and the soldiers carry the gun 8 mm higher, so its grip stays in their hands.

**8. More model fixes after a second look** (the owner compared it with a reference picture of the AWP):
- **The cheek piece was too tall.** It stood on posts over a butt whose top was 30 mm above the bore, so its top was 50 mm above the bore, higher than the receiver. On the AWP the butt's top is about level with the bore and the cheek pad lies flat on it. Now the butt's top (with its spacers and rubber pad) is 4 mm above the bore, and the cheek pad is a flat black pad 11 mm thick lying on it, with no posts or height knob.
- **The ejection port didn't show.** It was a 1 mm dark plate against the round receiver, and the chassis strip along the action covered most of it. Now the port is cut through the receiver's wall (`receiverWall`): open from 10° below its right side to 55° above it, 94 mm long, blackened inside, with a dark floor under the bolt. The bolt shows in it when closed, and the open bolt leaves it empty. Along the action the stock's top is 8 mm lower (4 mm under the bore), and the chassis strip now ends at the fore-end, so the receiver's side shows above the stock. The spent case leaves from the port's middle (`SNIPER_EJECT`).
- **The trigger is further back** in its guard, by 14 mm (the owner's request), and the trigger finger is refitted to it.

**9. A bug found on the way:** the scope's rear lens was hidden behind the eyepiece. The eyepiece's lathe was closed with a solid disc at its back face, just behind the lens. Its back is now a ring round the lens. Also, the lens shader avoids `smoothstep` with reversed edges, which GLSL leaves undefined (some GPUs give 0, which blacked out the picture).

**Viewer:** `E:\Projects\dustline-preview\awp-model.html`. One self-contained file built from the branch's own `sniperModel.ts`. It has buttons to show the BR-7 beside it, open the bolt and take the magazine out.

Files: `shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `server/index.ts`, `server/bot.ts`, `server/hardBot.ts`, `src/game/sniperModel.ts` (new), `src/game/boltCycle.ts` (new), `src/game/gunShapes.ts`, `src/game/handPoses.ts`, `src/game/Weapon.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/Audio.ts`, `src/game/debris.ts`, `src/game/barrelHeat.ts`, `src/game/controls.ts` (the "1" action is now "Primary weapon"), `src/game/hud.ts`, `src/game/Network.ts`, `src/components/Loadout.tsx` (new), `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/components/MainMenu.tsx`, `src/App.tsx`, `src/styles.css`, `tests/constants.test.ts` (4 new tests: body 75 and head 100, wild from the hip and pin-point scoped with the 4× and 8× steps, `carried`, `isWeaponId`), `tests/server-game.test.ts` (7 new tests: damage to body and head, only carried guns fire, the bolt's fire rate, spawning with the joined loadout and others seeing it, a new loadout at the next spawn and a bad one ignored, `scoped` only with the sniper, Hard bots carry it), `README.md` (controls, gameplay, bots, file list), `dustline.md` (§4 protocol and bots, §5 weapon rows, controls and calibers, §6 file map, §7 item 50, this entry; the `fix/sprint-fire` entry marked merged).

*Verification:* the type check (`tsc --noEmit`) passes, the production build passes, and the unit tests (`npm test`) pass: 357 of 357 in 27 files. Checked in renders of the game's first-person view (a preview page that runs the game's own `Weapon` in the real level, in headless Chrome): the hip, scoped at 4× and 8×, the bolt at three points of its cycle (also from the side, the hand on the knob) and the reload from empty at three points. After the model fixes (sections 7 and 8): the viewer rendered side on, with the bolt open and closed from both sides, and the trigger close up; the first-person hands from both sides, the hip and the scope rendered again; the tests and the type check run again. Not play-tested by hand: the scope's sway and breath, the glint, the loadout screens and the Hard bots with the sniper were checked only by the tests and the type check.

### 2026-12-11 · `fix/sprint-fire`
**Status:** merged into `dev` (PR #91).

The owner reported a bug: "When you run and start shooting you see the gun start shooting while it's in the run position."

**Before:** pressing fire ends a sprint at once, but the gun swings back out of the sprint carry on a spring that takes about 0.2 s (half-life 0.07 s), and nothing stopped the shots meanwhile. The rifle fired about three rounds, with muzzle flash and tracers, from a gun still turned for running. Other players saw the same from outside: their soldiers pick the sprint pose from speed, and a player who starts firing is still going faster than a walk for a moment.

**Now:**
- **Your gun** (`viewMotion.ts`, `Weapon.ts`, `Engine.ts`): it comes up out of the sprint carry faster than it goes down (half-life 0.045 s, down still 0.07 s), and it fires only once the carry is below `SPRINT_FIRE_READY` (0.15), read through `Weapon.sprintCarry`. Out of a full sprint that is about 0.11 s, the sprint-to-fire time shooters usually have. A click in that time is kept, so a semi-automatic shot comes as soon as the gun is up, and a held trigger starts firing then. An empty gun's click (and its reload) waits the same way.
- **Other players' soldiers** (`Soldier.ts`): for 0.5 s after each shot (`SHOT_RAISE`) the rifle stays out of the sprint carry and comes up twice as fast (half-life 0.03 s), so a soldier is never seen firing from the sprint pose.

Files: `src/game/viewMotion.ts`, `src/game/Weapon.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `tests/view-motion.test.ts` (1 new test: the gun is ready to fire 0.08 to 0.14 s after a full sprint ends, at 30, 60, 144 and 240 FPS), `dustline.md` (§5 movement, §6 `viewMotion.ts` and `Soldier.ts`, this entry; the `feat/join-match` entry marked merged).

*Verification:* the type check (`tsc --noEmit`) passes, and the unit tests (`npm test`) pass: 339 of 339 in 27 files. Not play-tested by hand.

### 2026-12-11 · `feat/join-match`
**Status:** merged into `dev` (PR #90).

The owner asked for a join match option when the game starts, "because you can get killed quick if you are not careful".

**Before:** a human spawned on the server's next tick after connecting, while their screen still showed the "CLICK TO PLAY" overlay. The bots could shoot them before they had clicked in (spawn protection lasts only 1.5 s).

**Now:**
- **The server** (`server/game.ts`): a human who joins the lobby waits outside the match (`Player.deployed` false, never respawned) until their client sends the new `deploy` message. Then they spawn on the next tick, with spawn protection, or, between matches, when the next match starts. A second `deploy` is ignored. A new match respawns only the players in it, and bots are always in. While they wait they aren't alive, so shots, blasts, bots and the spawn picks ignore them, and anything else they send (input, shots, throws) is ignored too. Each `state` snapshot marks them `waiting: true`.
- **The protocol** (`shared/protocol.ts`): `deploy` (client → server) and `PlayerSnapshot.waiting`.
- **The client:**
  - *The join screen* (`Hud.tsx`, `styles.css`): it opens when the match loads, showing FREE FOR ALL, JOIN MATCH, the soldiers fighting, the kill limit and the time left (or the time to the next match), a **Join match** button, the controls, and **Leave match**. The button has focus, so Enter joins too. The screen is lighter than the pause screen, so the match shows through.
  - *Joining* (`Engine.deploy`): it sends `deploy` and grabs the mouse with the same click. Clicking elsewhere doesn't join or grab the mouse, and the "DEPLOYING…" and "CLICK TO PLAY" overlays stay hidden until you have joined.
  - *Behind it*, the camera circles the arena slowly (16 m up, 0.05 rad/s, looking into the middle). The sky and the sun's shadows follow the camera, as always.
  - *Other players:* clients draw no soldier for a waiting player. One first seen dead would otherwise lie at the middle of the map. Waiting players still appear on the scoreboard.
  - After a match ends, a player who hasn't joined sees the match-over screen, then the join screen again.

Files: `server/game.ts`, `shared/protocol.ts`, `src/game/Engine.ts`, `src/game/hud.ts`, `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/styles.css`, `tests/server-game.test.ts` (the `join` helper joins the match unless told not to; 3 new tests: waiting outside the match and not on the map, joining spawns on the next tick and once only, a new match spawns only those in it and one who joins between matches spawns as the next starts), `tests/net-smoothing.test.ts` and `tests/bot-motion.test.ts` (their human joins the match, as before), `README.md` (Gameplay), `dustline.md` (§4 protocol and match flow, §7 item 49, this entry; the `feat/health-regen` entry marked merged).

*Verification:* `npm run build` (type-check and production build) passes, and the unit tests (`npm test`) pass: 338 of 338 in 27 files. The join screen was rendered in headless Chrome from the real `Hud` component. The overview camera and joining were not tried in a running game. Not play-tested by hand.

### 2026-12-11 · `feat/health-regen`
**Status:** merged into `dev` (PR #89).

The owner asked for a new health mechanic: "Once the players health is <=30 we will gain 5 health / Second untill he reaches 50".

- **The rule** (`HEALTH_REGEN` in `shared/constants.ts`: `below` 30, `rate` 5, `upTo` 50): once a living player's health is 30 or under, it climbs 5 points a second until it reaches 50, then stops. It keeps climbing if a hit on the way leaves it above 30 (say 45 → 35), because the climb started at 30 and only stops at 50. Health above 30 never comes back on its own. It applies to every player, bots included, and only while a match is being played.
- **On the server**, which owns health (`Game.regenerate` in `server/game.ts`, run each tick for each player): it adds one whole point every 0.2 s, so health stays a whole number. Each player remembers that a climb is under way (`regenerating`) and the part of a point gained so far (`regenCarry`). Dying clears both, and a respawn starts at 100 as before.
- **On clients nothing changed:** the health in every snapshot already drives the health bar, the number, the red bar at 30 or under and the low-health vignette under 40, so they follow the climb as it happens.
- From 1 HP it takes about 10 s to reach 50. From 30 it takes 4 s.

Files: `shared/constants.ts`, `server/game.ts`, `tests/server-game.test.ts` (4 tests: the climb from 30 and what clients are sent, the climb from 1 and nothing above 30, a hit on the way up, a real rifle hit starting it and a dead player getting nothing), `README.md` (Gameplay), `dustline.md` (§5 Match, §7 item 40, this entry; the `feat/grenade-throw-animation` entry marked merged).

*Verification:* `npm run build` (type-check and production build) passes, and the unit tests (`npm test`) pass: 335 of 335 in 27 files. Not play-tested by hand.

### 2026-12-11 · `feat/realistic-impact-smoke`
**Status:** merged into `dev` (PR #88), after the required Test Run check passed.

The owner asked: "The smoke resulting from the bullet impacts on diferent objects look very round. Make it look more realistic."

**Why it looked round:** every puff was a point sprite drawn as a disc with a soft rim. Each hit was a few opaque discs of the same size from one spot, so it read as a white ball; a burst into one spot stacked them into a solid white blob.

**What changed (`src/game/Effects.ts`)**
- **A smoke atlas:** four ragged puffs, worked out once per pixel from fractal noise warped by more noise, so each has a wispy, uneven outline with tendrils and a patchy inside. It fades out well before the edge of its cell, so a turned puff shows no corner (`smokeAtlasAlpha`, made into a texture once by `smokeAtlas`).
- **A new particle look, `puff`** (`Particles` takes a `ParticleLook`: `disc`, `soft` or `puff`):
  - each puff picks one of the four shapes, at its own random turn, and keeps turning slowly;
  - it is lighter on top than underneath;
  - it fades in quickly and thins out slowly, and billows out fast at first, then slows.
- **Impact dust** now uses a new pool of 500 puffs:
  - the first puffs jet out fast, mostly straight out of the surface; the later ones are slower, wider and bigger, a loose cloud that drifts, rises a little and thins out (sand still falls back);
  - each is thin (opacity about 0.13–0.34, was fully opaque) and a little darker than before, so a burst into one spot builds up a haze instead of a white ball;
  - chips, splinters and grit stay small discs in their own pool.
  - metal throws no dust, only sparks (`fix/metal-impact-sparks`, PR #87, merged in before this branch's PR).
- **The same puffs** are used for a grenade's smoke cloud, other soldiers' muzzle puffs and the barrel wisps, so they no longer read as round discs either. Puffs are drawn 1.5 times bigger than the discs were, because the atlas leaves a margin round each shape. Blood mist stays a soft round glow.

*Checked:*
- **Renders:** before (`dev`) and after, in the game's view: eight hits on wood, metal, stone and sand across the level, and a burst of five into a masonry wall from 3 m (0.12, 0.35 and 0.8 s after), and a grenade (0.25, 1 and 2.5 s after).
- **Tests:** new `tests/impact-smoke.test.ts` (4): the atlas is see-through at the edge of each cell; each puff's outline is ragged (how far it reaches varies by more than 30% with direction, where a disc would not vary at all); it is patchy inside; the four shapes differ.
- `npx tsc --noEmit`, `npm test` (331, after updating from `dev` with the metal sparks) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/Effects.ts`, `tests/impact-smoke.test.ts` (new), `dustline.md` (§6 file map, this entry).

### 2026-12-11 · `fix/metal-impact-sparks`
**Status:** merged into `dev` (PR #87), after the required Test Run check passed.

The owner said: "When a bullet hits something mettalic there should be sparks and not smoke."

**Why it smoked:** a bullet on metal (the shipping containers, the level's only metal) threw 9 small sparks and also 2 grey dust puffs. The puffs drift upwards as they grow, so they read as smoke.

**What changed (`src/game/Effects.ts`, `Engine.ts`)**
- **No dust on metal:** metal's impact settings have no dust puffs at all (`IMPACT_LOOK`, now exported for the test).
- **Sparks that glance off (`metalSparks`):**
  - **Direction:** 14 sparks of burning metal, thrown out mostly the way the bullet glanced off: its direction mirrored in the surface. The engine now passes the bullet's direction for your shots and for other soldiers'.
  - **Look:** fast (4–12 m/s), short-lived (0.12–0.4 s) and falling. Each is between orange and near white, bright enough to bloom with the post effects on, and larger than before so they read at a distance.
  - **Streaks:** each spark has a dimmer, slower twin behind it, so as they fly apart they read as short streaks.
- **The flash:** a short, warm flash where it hit (0.03–0.05 s). It is drawn a little back along the bullet's path, so the surface doesn't hide half of it when seen at a slant.
- **Paint flakes:** 3 dark flakes of paint and rust fall from the hole. They fall; they don't float like smoke.
- **The other surfaces** (stone, block walls, wood, sand) are unchanged.

*Checked:*
- **Renders:** bullets hitting a container's side at a slant from 6 m, before (`dev`) and after, at 0.03, 0.08, 0.16 and 0.35 s, with the effects on and off. Before, a grey puff grew and floated up. Now there is a flash and a spray of sparks along the glance that falls away, and nothing is left by 0.35 s.
- **Tests:** new `tests/impact.test.ts` (2): metal throws sparks (more than any other surface) and never dust or smoke; wood and sand throw dust and no sparks.
- `npx tsc --noEmit`, `npm test` (327) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/Effects.ts`, `src/game/Engine.ts`, `tests/impact.test.ts` (new), `dustline.md` (this entry).

### 2026-12-11 · `feat/barrel-smoke`
**Status:** merged into `dev` (PR #86), after the required Test Run check passed.

The owner asked: "Smoke exits the barrel the more you shoot. I would like for it to be discreet and not over the top. The more you shoot the more smoke appears and the longer it stays. Please research a bit about this before starting."

**Research**
- **Real guns:** barrel smoke after sustained fire is mostly oil and fouling burning off the hot barrel. It follows the barrel's heat, not each shot: a cold barrel barely smokes, and a hot one keeps smoking in thin wisps after the shooting stops, until it cools.
- **Games and mods:** they keep a heat value that every shot raises and that falls off over time, and let it set how dense the smoke is and how long it lasts.
- **What players complain about:** in Call of Duty: Vanguard and Warzone 2, barrel smoke hides the target when aiming. So the smoke here stays faint, and your own is fainter still when aiming.
- **The look players like:** a thin trail that follows the muzzle as it moves (Insurgency is the usual example).

**What changed (`src/game/barrelHeat.ts`, new; `Effects.ts`; `Engine.ts`)**
- **Barrel heat:** each gun has a heat from 0 (cold) towards 1. Each shot adds a share of what is left (rifle 5%, pistol 6%), so the first shots heat it most and a long burst levels off. It cools exponentially (rifle over about 8 s, pistol about 6 s), also while the gun is put away. A respawn gives cold barrels.
- **Each shot's puff** grows with the heat:
  - on a cold barrel, your own puff is fainter than before (one soft puff, opacity 0.1, was two at 0.22);
  - on a hot barrel there are two, a little thicker, hanging up to 1.8 times as long.
  - Your own puffs are now soft (fading from the centre), so a burst's puffs blend instead of stacking up as discs in front of you.
- **Wisps after firing:** above 20% heat, thin, pale bluish-grey smoke rises from the muzzle all the time. It is many faint wisps that blend into a thin trail, following the muzzle as it moves. They grow in number (up to 30 a second at full heat), opacity (0.03 to 0.08) and lifetime (1.2 to 4 s) with the heat.
- **How long it stays:**
  - single shots, aimed shots a few seconds apart, and taps of up to about 5 rounds leave no wisps;
  - a 10-round burst from the rifle leaves wisps for about 5 s;
  - a full magazine about 10 s;
  - two magazines about 11 s, thicker.
- **Aiming:** your own wisps are 65% fainter while aiming down the sight, so they don't hide the target. None rise while a grenade is out or a gun is still being drawn.
- **Other soldiers:** their guns heat the same way from the shots you see. Their puffs grow with it, and wisps rise from their muzzles within 45 m.
- **Particles:** the smoke has its own pool of 400 soft particles, so heavy fire can't take the impact dust's slots.

*Checked:*
- **Renders:** the game's first-person view (the game's own `Weapon`, `Effects` and `BarrelHeat`, over the level, facing a dark container in shade, where smoke shows most), after one shot, a 10-round burst, and a full magazine (0.6 s, 3 s while moving the gun, and 7 s after), and a full magazine fired while aiming.
- **Tests:** new `tests/barrel-heat.test.ts` (4): single shots and short taps leave no wisps; longer firing gives more smoke for longer (10 rounds 3–8 s, a magazine 8–14 s, two magazines longer still); the heat never reaches 1 and the wisps stay at about 20 a second at most; a barrel cools while put away, the pistol's a little faster.
- `npx tsc --noEmit`, `npm test` (325) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/barrelHeat.ts` (new), `src/game/Effects.ts`, `src/game/Engine.ts`, `tests/barrel-heat.test.ts` (new), `dustline.md` (§6 file map, §7 item 48, this entry).

### 2026-12-11 · `feat/background-sky`
**Status:** merged into `dev` (PR #84), after the required Test Run check passed.

The owner asked:

> 1. Add more stuff in the background , especially buildings.
> 2. please add also a skybox, add also a sun and some clouds.

**1. A town round the arena (`src/game/skyline.ts`, new; `World.ts`; `clutter.ts`; `textures.ts`)**
- **Before:** past the walls there were only 14 broken buildings, 48–88 m out and mostly hidden by the 5 m walls, and hills 120–190 m out, almost lost in the fog.
- **The town:** 254 buildings on a street grid of 15 m plots, in a square ring 62–180 m from the centre. About 4 plots in 10 are left empty, as streets and yards.
  - **Height:** buildings rise from 2–4 storeys near the arena to 6–8 further out, plus tower blocks of 10–14 storeys in the outer part, so from inside the arena the town shows over the walls on every side.
  - **Look:** flat-roofed concrete blocks in faded, dusty plaster, each tinted a little differently. The walls carry rows of windows (new `townTexture`, 3 m storeys): glass, roller shutters, boarded and blown-out windows, AC units, floor slabs and grime streaks.
  - **On the roofs:** a parapet, a stair hut, water tanks, AC units and dishes.
  - **Variants:** some buildings are unfinished (bare columns with rebar on the top slab), some damaged (the top floors partly gone).
- **Landmarks:** placed so they show over the walls: a water tower, a tower crane over an unfinished 11-storey block, a red-and-white radio mast with a red light, and a factory with a saw-tooth roof, two chimneys and three silos.
- **Clear ground:** the town leaves room round the broken buildings and the power lines. The ruins' random layout is now its own function (`ruinLayout`; the same numbers, so the ruins are unchanged), and the power lines' routes are shared (`POWER_LINES`).
- **Far hills:** moved out to 215–275 m and made broader and taller, a pale ridge line behind the town.
- **Haze:** the fog now reaches full strength at 280 m (was 210 m), so the town fades into the dust with distance instead of disappearing. The arena itself changes by under 1%.
- **Ground:** the ground plane is now 800 m across (was 500 m), so its edge stays inside the fog. The sand is the same density.
- **Cost:** the town is merged into 4 meshes (4 draw calls), casts no shadows and has no collision (hits still come from the map's boxes).

**2. The sky (`World.ts`, `Engine.ts`)**
The sky dome (a procedural skybox, drawn in its shader with no image files) now has:
- **The sun:** a crisp disc, a little darker at its rim, about 4.5 times the real sun's size so it reads as the sun. It has a tight, faint corona, so the sky round it stays below white and the disc's edge shows. The old soft blob is gone. It is in the sun's real direction (`SUN_DIR`), so it matches the shadows.
- **Clouds:** fair-weather cumulus lit from the sun's side, shining where they are thin near the sun, plus faint high wisps. They drift slowly (`tickSky`, every frame) and thin into the haze towards the horizon. The amount and drift are in `CLOUDS`.
- **Lighting:** the sky lighting (the environment map) is the same cloudless sky as before, so the level's lighting doesn't change.

*Checked:*
- **Renders:** of the game's own level in headless Chrome, before (`dev`) and after, from the middle of the arena in four directions, from a corner across the arena, towards the crane, towards the sun and straight up, with the effects on. The sun's disc with the effects off and on.
- **Cost:** about +0.1–0.2 ms a frame at 1440×860 on one Mac in headless Chrome (from about 4.9 ms to 5.0–5.1 ms, median of 120 frames). Not measured on a weaker GPU.
- **Tests:** new `tests/skyline.test.ts` (4): the town and the ruins are the same every time; over 150 buildings, some of them tower blocks; every building is well outside the arena and clear of the ruins, the power lines and the landmarks; over 40 of them show over the walls from the middle, on every side.
- `npx tsc --noEmit`, `npm test` (321) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/skyline.ts` (new), `src/game/World.ts`, `src/game/Engine.ts`, `src/game/clutter.ts`, `src/game/textures.ts`, `tests/skyline.test.ts` (new), `dustline.md` (§6 file map, §7 item 47, this entry).

### 2026-12-11 · `feat/post-effects`
**Status:** merged into `dev` (PR #83), after the required Test Run check passed.

The owner asked: "Improve the shaders. Please do research on this and decide what would be the best updaptes for this." After the research, they chose four items: "yes, start with item 1. But do all 4 of them". They agreed to skip the rest for now: the WebGPU move, screen-space contact shadows, reflections, TAA and light shafts.

**1. An off-screen pipeline with ambient occlusion (`src/game/postFx.ts`, new; `Engine.ts`)**
- **How the frame is drawn:** the game used to draw straight to the screen. With ambient occlusion or bloom on, it now draws the level into an off-screen half-float picture (4× MSAA, with a depth texture), shades it, draws the first-person gun over it, and only then tone maps, grades, adds the bloom and puts the film grain and vignette on, all in one last pass. With both switches off, or on a GPU without float render targets, the game draws straight to the screen as before.
- **Ambient occlusion:** three's GTAO (`GTAOPass`, normals taken from the depth, 16 samples, at half resolution) darkens creases and the foot of walls, crates and containers, and the grass. It is multiplied onto the level only, never the gun. It fades out from 35 m to 120 m (into the haze) and is weaker on sunlit points (direct sun fills creases in), so it shows mostly in shade. The numbers are in `AO`.
- **The same picture as before:** the film grain and vignette are the same code as before (`FILM_GLSL` in `grade.ts`), and the grade is the same `CustomToneMapping`. Three things were drawn after tone mapping before, and are kept as they looked:
  - the sight's red reticle and dot keep their colour exactly (`markUntoned`);
  - the sight's glass has its own opacity off-screen (`markLayer`), so it isn't bluer;
  - the muzzle flash's hot core is brightened by how hot it is (`markBright`), so it stays white-hot with no hard edge round the sprite.

**2. Sunlit dust haze (`src/game/haze.ts`, new; `World.ts`)**
- **The fog glows towards the sun:** three's fog is patched once, when `World.ts` loads. Looking towards the sun, the haze is brighter and warmer (dust scatters sunlight forward). Away from it, it is the sky's plain horizon colour.
- **Matching sky:** the sky's glow round the sun is now the same function (`dlSunGlow`), so sky and haze meet without a seam.
- **Low dust:** a layer of dust hangs low over the ground. It thins with height (an exponential layer, worked out along each line of sight), so the far ground and the foot of far walls fade into a warm haze, while nearby soldiers and walls stay clear. The numbers are in `DUST`.
- **Same either way:** the haze is mixed exactly as three's fog is on screen, so it looks the same whether the frame is drawn straight or off-screen.
- **Fallback:** if three's fog chunks ever don't match, they are left as they are (plain fog).

**3. Bloom (`postFx.ts`)**
A subtle, physically based bloom in the style of Call of Duty: Advanced Warfare (Jimenez, 2014). It is a 6-level chain of 13-tap downsamples (Karis-weighted on the first, so single bright pixels don't flicker) and tent upsamples, mixed in at 6% before tone mapping. Bright things (the sun, the muzzle flash, sunlit sand) get a soft glow. Nothing glows that isn't bright. The numbers are in `BLOOM`.

**4. Switches (`graphics.ts`, `MainMenu.tsx`)**
Options → Graphics has two new switches, **Ambient occlusion** and **Bloom**, both on by default. A save from before they existed turns them on. They apply from the next match, as the other graphics settings do (item 16).

*Checked:*
- **Renders:** of the game's own level (`buildWorld`, the game's renderer settings, the first-person rifle) in headless Chrome, with the effects off and on, and with and without the haze, from seven views: two corners, the middle, a side, shade, towards the sun, firing, and aiming down the sight. Things look the same off and on except for the ambient occlusion and the bloom: the colours, the sight's glass and reticle, and the haze. No shader errors or warnings.
- **Cost:** about +2.3 ms a frame at 1440×860 on one Mac in headless Chrome (from about 3.3 ms to 5.6 ms, median of 120 frames, with a GPU read-back each frame). Ambient occlusion alone is about +1.3 ms; the pipeline with bloom about +0.9 ms. The haze costs too little to measure. Not measured on a weaker GPU.
- **Tests:** new `tests/haze.test.ts` (3): the fog patch is in place, made once, and keeps three's exponential fog; an untoned material and the sight's glass switch to their off-screen settings and back. A new settings test checks the two switches come on for an old save.
- `npx tsc --noEmit`, `npm test` (317) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/postFx.ts` (new), `src/game/haze.ts` (new), `src/game/grade.ts`, `src/game/Engine.ts`, `src/game/World.ts`, `src/game/graphics.ts`, `src/game/Weapon.ts`, `src/game/muzzleFlash.ts`, `src/components/MainMenu.tsx`, `tests/haze.test.ts` (new), `tests/settings.test.ts`, `dustline.md` (§6 file map, §7 item 46, this entry).

### 2026-12-11 · `feat/hands-fingers-shorter-2`
**Status:** merged into `dev` (PR #82), after the required Test Run check passed.

The owner asked, for the hands:

> 1. The fingers are way too long. Make them a bit shorter.

**What changed**
- **Shorter fingers again (`src/game/hand.ts`):** the four fingers' bones are now 20% shorter than first built (they were 10% shorter after PR #80), and the thumb's 10% (was 5%). The palm, the knuckles' places and the fingers' thickness are unchanged.
  - The wrist joint to the middle fingertip is now about 17.8 cm (18.7 cm after PR #80, 19.7 cm at first).
  - The grips re-fit by themselves as before; the soldiers' hands share the model, so theirs are shorter too.
- **The pistol's trigger finger re-aimed (`src/game/handPoses.ts`):** its tip aim moved from `[-0.005, -0.062, -0.03]` to `[0.003, -0.062, -0.026]` (the spread is unchanged).
  - With the old aim, the shorter finger pressed its middle bone 2.2 mm into the trigger guard's top, and the test that the finger stays outside the frame failed.
  - A smaller spread also passed, but it hooked the finger out away from the frame, so it was not used. With this aim, the finger lies along the frame with its pad on the trigger.
  - The rifle's trigger aim is unchanged: it still passes at the new length.

*Checked:*
- The 3D viewer of both guns with the hands (dustline.md §1 rule 9), with the `dev` (PR #80) hands shown below for comparison, a close-up of the pistol's trigger finger, and its first-person view.
- `tests/hands.test.ts` and `tests/soldier-rifle.test.ts` pass unchanged (only a comment on the hand's length was updated): a real hand's size; fingers round the grip, touching it and not through it; each trigger finger's tip on its trigger; one finger in the pistol's guard; the slide racked overhand; the soldiers' fingers on their rifle.
- After merging `dev` (PR #81, the hand on the charging handle): that hand re-fits by itself too. Its index and middle fingers still hook over the knob, touching it as closely as at the PR #80 length (within 1 mm), their tips just behind its front. That was measured, not rendered.
- `npx tsc --noEmit`, `npm test` (313) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/hand.ts`, `src/game/handPoses.ts`, `tests/hands.test.ts` (comment), `dustline.md` (§7 item 45, this entry).

### 2026-12-11 · `fix/rifle-charge-hand`
**Status:** merged into `dev` (PR #81), after the required Test Run check passed.

The owner said: "When you pull back on the charging handle, the hand animation looks a bit weird." Frame by frame, three things were wrong:
- **The hand on the knob** (`rifleCharge` in `handPoses.ts`) sat about 15 cm below the knob, so only the index finger reached it, stretched straight up like a raised finger, with the rest of the hand hanging under the gun. It is refitted: the knuckles sit a little below and behind the knob, the index and middle fingers hook over it and down its front (`curlFinger` with the knuckle kept from bending back, and the fingertips drawn to the knob's front), the ring and little fingers are curled in, and the thumb is tucked in against them. It used to lie over the receiver's top or stick forward under the handguard.
- **The hand reached for the knob open flat**, fingers spread straight up, as if waving, and opened flat again after letting go. The open shape faded into the hook as the hand reached the knob, so for a moment the open fingers showed speckled through the top of the gun.
- Now the hand takes the hook on its way up from the magazine, before it reaches the gun (`shapes` in the rifle's reload plan, `Weapon.ts`). It keeps the hook loosely after letting go and drops away, then takes the handguard again. The reload keys are placed relative to the hand shape, so the path and the 65 mm pull are as they were.

*Checked:* the hand on the knob from four sides, and the reload from empty frame by frame in the first-person view (reaching, hooking, pulling, letting go, back on the handguard); after merging `dev` with the shorter fingers (PR #80), the hand on the knob again (it still hooks over the knob). `npm test`, `npx tsc --noEmit` and `npm run build` pass. The gun model is unchanged, so there is no new 3D viewer (rule 9). Not play-tested by hand.

Files: `src/game/handPoses.ts`, `src/game/Weapon.ts`, `dustline.md` (this entry).

### 2026-12-11 · `feat/hands-shorter-fingers`
**Status:** merged into `dev` (PR #80), after the required Test Run check passed.

The owner asked, for the hand model:

> 1. the hands still look a bit weird, and the fingers are a bit too long. Make them a bit shorter.
> 2. Make the sleeves reache the wrist level

**What changed**
- **Shorter fingers (`src/game/hand.ts`):** the four fingers' bones are 10% shorter, and the thumb's 5%. The palm, the knuckles' places and the fingers' thickness are unchanged.
  - The wrist joint to the middle fingertip is now about 18.7 cm (it was about 19.7 cm), an average man's hand in a thin glove.
  - Every hand is fitted to what it holds when it is built (`curlFinger`, `seat`), so the grips re-fit by themselves: the fingers still close round the grips and the handguard, and each trigger finger still rests on its trigger.
  - The soldiers' hands share the model, so theirs are shorter too.
- **Sleeves to the wrist (`src/game/viewParts.ts`):** the forearm, and so the sleeve, now starts 1.2 cm behind the wrist joint, measured along the hand (`CUFF_IN`, was 3 cm).
  - Where the wrist bends, that point used to sit off to one side of the forearm, so a few centimetres of glove showed between hand and sleeve. That was most visible on the rifle's left hand under the handguard and on the pistol's right hand.
  - This applies to every first-person hand: rifle, pistol and grenade, both sides.

*Checked:*
- Renders of the game's first-person view (its own `Weapon` over the level) at the hip, and close-ups of each wrist, before and after.
- A 3D viewer of both guns with the hands (dustline.md §1 rule 9): the `dev` hands can be shown below, and there is a first-person view.
- `tests/hands.test.ts` and `tests/soldier-rifle.test.ts` pass unchanged (only a comment on the hand's length was updated): a real hand's size; fingers round the grip, touching it and not through it; each trigger finger's tip on its trigger; one finger in the pistol's guard; the slide racked overhand; the soldiers' fingers on their rifle.
- `npx tsc --noEmit`, `npm test` (313) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/hand.ts`, `src/game/viewParts.ts`, `tests/hands.test.ts` (comment), `dustline.md` (§7 item 45, this entry).

### 2026-12-11 · `fix/rifle-review-comments`
**Status:** merged into `dev` (PR #79), after the required Test Run check passed.

The owner ran a code review of PR #77 (the battle rifle) and asked to fix two of its findings. Both are comments only; nothing the game does changes.
- **A doc comment on the wrong function** (`handPoses.ts`): `chargerSdf` had been put between `pistolGrip`'s doc comment and `pistolGrip`, so `pistolGrip` lost its comment and the pistol grip's comment read as `chargerSdf`'s. `chargerSdf` now comes before it.
- **"1 = a rifle round"** (`impactOf` in `shared/constants.ts`, `Soldier.hit` in `Soldier.ts`, the grenade row in §5): the rifle's round is now the 7.62 mm at 1.25, so these say 1 = a 5.56 mm round, as `CaliberStats.impact` already did.

Left for later, also from the review: the recorded rifle gunshots (`public/sounds`, used whenever they load) are still cut from 5.56 mm recordings, so in a normal game the battle rifle sounds like the old gun; the heavier synthesized shot only plays until they load.

*Checked:* `npm test` and `npx tsc --noEmit` pass.

Files: `src/game/handPoses.ts`, `shared/constants.ts`, `src/game/Soldier.ts`, `dustline.md` (§5 grenade row, this entry).

### 2026-12-11 · `feat/shadows`
**Status:** merged into `dev` (PR #78), after the required Test Run check passed.

The owner asked:

> 1. Notced that the small debris on the ground don't have shadows.
> 2. Do a little research and regarding shadows and please upgrade the shadows in the game.

**Why the debris had no shadows:**
- **Not switched on:** of the ground clutter, only the broken concrete cast shadows. The stones, the grass tufts and the spent casings didn't.
- **Too small for the map:** even switched on, most of them couldn't show up. The sun had one shadow map over the whole 80 m around the arena, about 2 cm a texel (4 cm on smaller GPUs). Its offsets against shadow acne lift the ground's lookups about 2.5 cm, and most pebbles are under 1.5 cm tall, so the ground never saw them as blockers.

**Research:**
- The usual fix in games is cascaded shadow maps: a fine map close to the camera and coarser ones further out. Each map moves in whole texels, so shadow edges don't crawl as the camera moves.
- Engines (Unity HDRP, Unreal) add screen-space contact shadows for detail too small for any shadow map.
- three.js has a cascade add-on (`three/addons/csm`), but it doesn't fit here. It takes over every material's `onBeforeCompile`, which the game already uses for weathering and surface detail, and it replaces three's lighting chunks with its own. So the cascades were built on the game's own soft-shadow patch instead.

**What changed**
- **Two shadow cascades (`src/game/shadowCascade.ts`, new; `softShadows.ts`; `World.ts`; `Engine.ts`):**
  - **Wide map:** the sun's map over the arena stays as it was.
  - **Fine map:** a second one, 24 m across, about 6 mm a texel with a 4096 map (1.2 cm with 2048), follows the player. Its centre sits 6 m ahead of where you look and moves only in whole texels in the light's frame, so its edges don't shimmer as you move. Its offsets are scaled to its own texels (about 3 mm and 6 mm), so pebbles and casings now cast onto the ground.
  - **How the two combine:** the fine map belongs to a second directional light that adds no light. The shader patch reads the sun's shadow from the fine map where it covers a point, and fades into the wide map over its outer 12% (about 3 m). In any other scene, such as the first-person gun with its one key light, three's own shadow line is kept.
  - **Soft edges:** the contact-hardening filter is now one function with a width limit. The fine map allows 24 texels, about as wide in metres as the wide map's 12.
  - **Fallback:** if three.js's shader text ever doesn't match, nothing is patched and the game keeps three's standard shadows with the one map, as before.
- **Debris casts shadows (`clutter.ts`, `debris.ts`, `World.ts`):** the stones, the grass tufts and the spent casings. three cuts each tuft's shadow out with its texture's alpha test, so it is blade by blade. The container doors' bars also cast and receive shadows. The paper scraps lie flat, so they still cast none.
- **Side effect:** the thin band of light that leaked under the foot of containers and walls (the wide map's large offsets) is much narrower near you.

*Checked:*
- Before and after renders of the game's own level (`buildWorld`, with the game's renderer settings) in headless Chrome:
  - grass tufts, stones and casings now cast shadows near you;
  - less light leaks under a container's foot;
  - no seam where the two maps meet.
- A real offline match with bots (built game, its own server) loads and plays with no errors or shader warnings.
- **Cost:** about +0.4–0.8 ms a frame at 1440×860 on one Mac in headless Chrome (from about 1.6–1.9 ms to 2.0–2.8 ms), timed with a GPU read-back each frame. Not measured on a weaker GPU.
- New `tests/shadows.test.ts` (3): the shader patches are in place and three's light loop still unrolls; the fine map is snapped to whole texels in the frame three aims its camera in, and adds no light; it moves only in whole texels and stays a little ahead of you.
- `npx tsc --noEmit`, `npm test` (313) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/shadowCascade.ts` (new), `src/game/softShadows.ts`, `src/game/World.ts`, `src/game/Engine.ts`, `src/game/clutter.ts`, `src/game/debris.ts`, `tests/shadows.test.ts` (new), `dustline.md` (§6 file map, §7 item 44, this entry).

### 2026-12-11 · `feat/battle-rifle`
**Status:** merged into `dev` (PR #77), after the required Test Run check passed.

The owner asked whether the rifle could be replaced completely with a well-known 7.62 mm battle rifle. After a write-up of what that takes, they chose: the standard version with the fixed stock, the holographic sight kept, and that rifle's stats too, and asked not to use the real rifle's name anywhere. In the game it is the **BR-7 Battle Rifle**; the code and this file call it a battle rifle.

**1. The model (`rifleModel.ts`, `gunShapes.ts`)**
- 1093 mm long (the real one is 1090 mm with its fixed stock), a 21" (533 mm) barrel.
- One tall slab-sided receiver, its magazine well under its front; a top cover over it carrying the rail, the receiver stepped down in front of the cover. The holographic sight is on the rail at the same height and place as before, so aiming lines up as it did.
- The ejection port on the right, still right over the magazine (`RIFLE_EJECT` z −0.075), with the bolt carrier in it (`BOLT` −0.108 to −0.039).
- The charging handle on the left, at the front of a slot along the receiver: an arm and a folding knob. It doesn't move when the gun fires; a reload from empty pulls it back.
- The trigger frame under the receiver's back (`RIFLE_LOWER`), with the pivot pin at its front, the takedown lever at its back and the selector. The pistol grip, trigger and trigger guard are where they were, so the right hand's grip is unchanged. A paddle magazine release just behind the magazine.
- A fixed stock, straight back from the receiver and deepening to the butt plate, with a steel collar at the receiver. Its top is kept low so it blocks less of the view when aiming.
- The handguard is the lower half of the one from `feat/rifle-fal-holo`, now 290 mm (`HANDGUARD` z −0.43 to −0.14), the barrel bare above it (see section 5).
- The barrel steps down towards the muzzle. The gas block is far out on it, with the gas regulator in front of it and the front sight (a post between two ears) on top. A long flash hider with six slots round it, open at the end (`RIFLE_MUZZLE` z −0.688).
- A 20-round steel magazine, nearly straight with a slight forward curve, a raised panel stamped in each side, feed lips and a floor plate. Its top sits up inside the receiver (`RIFLE_MAG_AT`). Two 7.62 mm rounds show on top (none in a magazine dropped empty, as before).
- Left out for now: a carry handle and the rear iron sight (the holographic sight takes their place on top).

**2. The hands and the reload (`Weapon.ts`, `handPoses.ts`, `gunShapes.ts`)**
- The left hand still holds the handguard, fitted round it as before (it sits nearer the receiver on this longer gun).
- After a first look, the owner asked for all four follow-ups to the charging handle (a hand shape on the knob, the pull re-tuned, the knob folding out, the magazine rocked in):
  - **The knob folds.** The charging handle's measurements are shared (`RIFLE_CHARGER` in `gunShapes.ts`): a stub out of the slot to a hinge, and a knob on it (`RifleParts.knob`) that lies folded forward flat along the receiver and swings out square to it. In a reload from empty it swings out as the hand reaches it and folds back after the hand lets go (`pull.fold` in the plan; `GunModel.knob`). The soldiers' rifles have it folded.
  - **A hand shape for the knob** (`rifleCharge` in `handPoses.ts`): behind the knob, the palm forward, the index finger up its back and hooked over it, the others curled in, the thumb against the receiver. It is fitted round the knob swung out and the receiver (`chargerSdf`). The hand swaps to it as it reaches the knob, opens as it lets go, and the keys place it where it was fitted (`heldAs`, as the pistol's rack).
  - **The pull re-tuned.** The gun comes up higher and turns its left side to you, the hand comes up from below with the forearm running down out of the view (it came from in front of the camera before), hooks the knob, drags the handle 65 mm back and lets go (`rackPose`, `charge()`).
  - **The magazine is rocked in.** The new magazine comes up tipped nose-up (its foot forward), its front goes into the well first, then it swings back about the well's front bottom edge until it locks (`rocked()`, about `WELL_EDGE`). While it is tipped, its back top corner passes inside the receiver's solid parts, out of sight.

**3. The stats (`shared/constants.ts`)**
- BR-7 Battle Rifle, 7.62×51 mm: 40 damage (3 body hits or 2 headshots kill; it was 4 and 2), about 670 rounds a minute (`fireInterval` 0.09, was 0.1), 20-round magazine and 80 in reserve (were 30 and 120), reloads 2.1 s and 2.8 s from empty (were 1.9 and 2.6), 250 m range, recoil 0.017 + up to 0.009 (was 0.011 + 0.006), a little more spread at the hip and on the move.
- The 7.62 mm round shoves a body hit by it harder (impact 1.25; the 5.56 mm's was 1). The `5.56x45` calibre is gone.
- The bots take the new magazine size from the same numbers.
- The server test of a body shot then a headshot now heals the target between them, as the two together kill.

**4. Around it**
- The shot sound is bigger and lower (`audioSynth.ts`), the spent cases are 7.62 mm (`debris.ts`), and so is the dropped magazine there. The ammo boxes in the level read "7.62 · 800" (`textures.ts`).
- The gun pulls back from a wall from 1.0 m, as long as it now is (`WALL_REACH` in `Engine.ts`; it was still 0.84 m from the short M4 barrel, about 9 cm short since the barrel was lengthened).
- The length test is now the battle rifle's (1.07 to 1.11 m).

**5. Model changes after a look (`rifleModel.ts`, `gunShapes.ts`, `handPoses.ts`)**
The owner asked: "Handguard upper part remove those rectangles and expose the actual barell" and "Make the distance between the barel and the frame shorter. There is too much frame between aroudn the charge handle towardss the barrel".
- **The barrel is bare.** The handguard's upper cover and the vents along its sides are gone, and so is the gas cylinder's collar behind the gas block. The barrel shows from the receiver all the way to the gas block. The handguard's top is lowered 3 mm to the barrel's axis (`HANDGUARD.lower.y1` 0), so the barrel's upper half shows along it, as if it rests in a channel. The `upper` part of `HANDGUARD` is gone.
- **Less receiver in front of the charging handle.** The receiver's front moved 42 mm back (z −0.182 to −0.14), with the ring round the barrel's shoulder. The barrel and the handguard reach back to it, so the handguard is 290 mm (was 248). The gun's length, the muzzle and the gas block are unchanged.
- The charging handle sits 44 mm further back (`RIFLE_CHARGER.z` −0.108, was −0.152), so its folded knob still clears the handguard. Its slot is shortened to match, the handle's 65 mm travel; the cover's seams end at the receiver's front.
- The hands follow: the left hand's grip shape (`handguardSdf`) is the handguard and the bare barrel over it (a cylinder, so the thumb sits on the barrel and not in it), and the hand on the knob (`rifleCharge`, `chargerSdf`) is placed from `RIFLE_CHARGER.z`. The reload keys are relative to that pose, so the pull follows.

*Checked:* renders at true scale with a ruler, close-ups, the first-person view at the hip and aiming, the left hand on the handguard, a soldier holding it, the reload from empty frame by frame (the magazine rocked in, the hand hooking and pulling the knob), the hand shape on the knob from four sides, the knob folded and swung out; after section 5 again: true scale, close-ups of the receiver and the handguard, the left hand on the handguard, the first-person view, the hand on the knob, the knob folded and out, the reload frames of the pull; the 3D viewer opens with no errors ("Charging handle pulled" swings the knob out). `npm test` (310) and `npm run build` pass. Not play-tested by hand.

Files: `src/game/rifleModel.ts`, `src/game/gunShapes.ts`, `src/game/handPoses.ts`, `src/game/Weapon.ts`, `src/game/Engine.ts`, `src/game/debris.ts`, `src/game/audioSynth.ts`, `src/game/textures.ts`, `shared/constants.ts`, `tests/soldier-rifle.test.ts`, `tests/server-game.test.ts`, `tests/constants.test.ts`, `dustline.md` (§5 weapon numbers, §6 file map, this entry).

### 2026-12-11 · `feat/rifle-fal-holo`
**Status:** merged into `dev` (PR #76), after the required Test Run check passed.

The owner asked, for the rifle: "The shell ejector needs to be directly up from where the magazine locks", "Remove the ACOG style sight that it holographic has and add holographic", "Add a handguard to it under the barrel (you can check the FAL Rifle Design for this)", "Make the rifle barrel 50% longer". Asked which handguard was meant, the owner chose to replace the tan tube with a FAL-style one.

After looking at it in a 3D viewer, the owner asked for a second round (items 7 to 10): "The botom part of the magzine looks weird. It doesn' seem to be attached", "Make the magazine rounder", "I would like to see the bullets in the magazine when removing it. If it's an empty magazine don't show any bullets", "Make the barrel and the handguard 20% shorter", "Lift the barrel (togheter with the handguard) a bit more on the receiver". The owner also said the barrel looked better before; asked, they chose to keep the gas block out near the muzzle but hide the gas tube.

**1. Ejection port over the magazine well (`rifleModel.ts`)**
- The port moved 55 mm forward, so it sits right over the magazine well: the cases now leave from straight above where the magazine locks in (`RIFLE_EJECT` z −0.065, was −0.01; the first-person view and every soldier eject from there).
- The bolt carrier seen in the port moved with it (`BOLT.front` −0.09, `rear` −0.0345). The brass deflector is behind the port, and the forward assist moved up behind it.

**2. A holographic sight in place of the tube sight (`rifleModel.ts`, `Weapon.ts`, `Soldier.ts`)**
- A box on the rail: a 30 × 23 mm window on the sight line framed by a hood, the body under it (battery and laser), two buttons at its back, adjusters on its right, a quick-release lever on its left. It sits where the old sight did (`RIFLE_SIGHT_Z` unchanged), so aiming lines up as before.
- The reticle is a ring with a dot in its middle, shown when aiming as the red dot was, and hidden by the hood from other angles. The glass is a rectangle, in the first-person view and on the soldiers' rifles.

**3. A FAL-style handguard (`gunShapes.ts`, `rifleModel.ts`)**
- The tan eight-sided M-LOK tube and its barrel nut are gone. In their place, from the receiver 380 mm forward: a deep tan lower half under the barrel (52 mm wide, 47 mm deep) with ribs across its sides for the fingers, a slim black upper cover over the barrel and gas tube with vents along its sides, and a band round its front end.
- `HANDGUARD` now describes the two halves (each a rounded rectangle along the barrel).
- The top rail now runs along the receiver only, and the folded front sight on it is gone.

**4. A barrel half as long again (`rifleModel.ts`)**
- 21.75" (was 14.5", an M4's): 184 mm longer. The gas block and its tube moved out with it (rifle-length gas), and the flash hider is on its end.
- The rifle is now 1087 mm long (was 903). `RIFLE_MUZZLE` moved with the muzzle, so the flash and the shots leave from its end, for you and for every soldier.

**5. The trigger guard's inside walls (`rifleModel.ts`)**
- The other session found, fixing the pistol, that a hole's walls only face into it when its outline runs the other way from the part's. The rifle's guard and its opening (`RIFLE_GUARD`, `RIFLE_GUARD_HOLE`) both run clockwise, so all 34 wall triangles inside the opening faced into the metal and were culled: you saw through them from inside the guard or from below. Measured on the geometry, then checked by render.
- The opening's outline is now passed the other way round, so its walls face into it (34 of 34). The guard keeps its shape; the opening has 5.5 mm or more of metal round it, so the bevel doesn't run into the guard's outline (the problem that stopped this fix on the pistol). The constants are unchanged, so the hand fitting is too. The new holographic sight's hood was checked the same way: its window's walls face the right way.

**6. The left hands refitted (`handPoses.ts`)**
- `handguardSdf` is the new handguard (exported for the tests). Your left hand and every soldier's are fitted round it again: the palm under the lower half, the fingers up its right side and the thumb up its left.
- The soldier test checks each finger against the new shape (on its surface, not through it) instead of against the octagon.

**7. Barrel and handguard a fifth shorter, the gas tube hidden (`gunShapes.ts`, `rifleModel.ts`, `handPoses.ts`)**
- The barrel is now 17.4" (was 21.75" after item 4; an M4's is 14.5"), and the handguard's lower half is 304 mm (was 380). The rifle is 977 mm long. `RIFLE_MUZZLE` moved with the muzzle (z −0.614).
- The upper cover now runs on past the lower half to the gas block (`HANDGUARD.upper.z0`), so the gas tube is inside it and the barrel shows clean from the cover to the gas block and the flash hider. `handguardSdf` follows both lengths.

**8. Barrel and handguard 11 mm higher (`gunShapes.ts`, `handPoses.ts`, `Weapon.ts`, `Soldier.ts`)**
- The barrel's axis is a third of the way down the upper receiver (`HANDGUARD.y` −0.047, was −0.058). The handguard, gas block, flash hider and muzzle moved up with it.
- Your left hand and every soldier's start 11 mm higher before they are fitted round the handguard (`rifleLeft`, `soldierLeft`, the first-person `HAND`, the soldier's `L_HAND`), so they grip it as before.

**9. The magazine: rounder, its base plate attached (`rifleModel.ts`)**
- Its edges are rounded much more (a 6 mm bevel, was 2 mm), and so are its top and bottom corners.
- The base plate was a box tipped at a different angle from the magazine's foot, with a 5 mm gap above it, so it looked loose. It is now built along the foot, flat against it (2 mm up inside it, 8 mm below), slightly wider than the body, with a lip proud at the front.
- Feed lips on top, either side.

**10. Rounds in the magazine (`rifleModel.ts`, `Weapon.ts`)**
- Two 5.56 mm rounds show on top of the magazine, brass cases with copper bullets pointing forward: the top one between the lips and the next below it to the other side. They are a group named `round`, made only when `buildRifleParts` is given the round materials, so the first-person rifle has them and the soldiers' merged rifles don't.
- The rifle's dropped magazine now hides its rounds on a reload from empty (`dropRound`, as the pistol's does) and shows them on a reload with rounds left. The new magazine always has them.

*Checked (second round):* renders at true scale, the magazine on its own loaded and empty from five angles, the first-person view at the hip and aiming, a reload from empty (the new magazine comes in with rounds on it), the left hand on the handguard, a soldier from four sides; the 3D viewer (with a new "Empty magazine" toggle) opens with no errors. `npm test` (310) and `npm run build` pass. Not play-tested by hand.

*Checked (first round):* renders at true scale with a ruler (both sides and from above), close-ups of the receiver, sight, handguard, muzzle and stock; the first-person view at the hip, aiming (the ring reticle in the window) and through a reload from empty; the left hand on the handguard from both sides; a soldier holding it from four sides. `npm test` (310) and `npm run build` pass. Not play-tested by hand.

Files: `src/game/rifleModel.ts`, `src/game/gunShapes.ts`, `src/game/handPoses.ts`, `src/game/Weapon.ts`, `src/game/Soldier.ts`, `tests/soldier-rifle.test.ts`, `dustline.md` (§6 file map, §7 item 43's rifle part marked done, this entry).

### 2026-12-11 · `feat/pistol-guard-port-sight`
**Status:** merged into `dev` (PR #75), after the required Test Run check passed.

The owner looked at the pistol in a 3D viewer and asked for three changes:

> 1. The Trigger guard is transparent when viewed form the trigger. Not sure why but please fix this.
> 2. The ejection port should be rounded
> 3. Fron sight doesn't really look good in orange, please make it to same as the frame and add a a bit of green on the back if in order to be visible throught the sighs.

After seeing it, they added:

> 1. The rear sights colors should also be green fro the 2 dots.

**What changed (`src/game/Weapon.ts`, `buildPistol`)**
- **Trigger guard:** from inside the guard, or from below, you could see through it. The cause is how three.js extrudes a shape with a hole. It turns a hole round only when the outline runs anticlockwise. The frame's outline and the guard's hole (`PISTOL_GUARD`) both run clockwise, so the walls inside the guard faced into the frame and were never drawn.
  - Turning the hole round was tried first. With the bevel, the hole then grows 2 mm at the faces and runs into the frame's outline at the guard's top, which is only 0.8 mm away. The faces then failed to fill.
  - Instead, the frame's material is now drawn from both sides (`side = DoubleSide`). three.js turns a back face's normal round, so those walls are lit correctly. From the side the frame looks the same as before.
  - The frame material is used only by the frame and, now, by the front post.
- **Ejection port:** its four corners are rounded to 4 mm: two at the bottom of the cut in the right wall, front and back, and two on top, where the cut stops short of the middle. Each corner is filled by a small part shaped as a square with a quarter circle taken out of it. The port's size is unchanged.
- **Front sight:** the post is black, in the frame's material (it was bright orange), with its edges slightly rounded. A green dot, 2.2 mm across, sits on its back at the height of the rear sight's dots. It is unlit and not tone-mapped, as the orange post was, so it stays bright in shade. Looking down the sights, it sits in the rear notch between the rear sight's two dots. The post's size and place are unchanged, so the aim point is the same.
- **Rear sight:** its two dots are green too (they were white), the same unlit green as the front dot, so the sights show three green dots.

*Checked:*
- Before and after renders of the game's own `buildPistol`, in the 3D viewer (headless Chrome):
  - the guard from the side, from the trigger, and from below;
  - the port from the side and from above;
  - the front sight close up and down the sights;
  - the rear sight close up.
- No new tests. The pistol's model needs a browser canvas for its textures, so it can't be built under `npm test`, and no existing test builds it.
- `npx tsc --noEmit`, `npm test` (310) and `npm run build` pass.
- Not play-tested by hand.

**Workflow rule 9 (new):** the owner asked that every change to a weapon's model comes with a 3D viewer of the gun, in the design of the rifle's viewer. The rule and the viewer's design are in §1. This change's pistol viewer was rebuilt in that design: green numbers on the guard, port and both sights, the `dev` pistol below for comparison, a Hands toggle and a view through the sights.

Files: `src/game/Weapon.ts`, `dustline.md` (§1 rule 9, §7 item 43, this entry, and the release entry below).

### 2026-12-10 · `dev` → `main` (release)
**Status:** merged into `main` (PR #74, merge commit `f78220d`).

After the four animation branches (PRs #69–#72) merged, the owner asked to merge `dev` into `main`, then remove the worktrees and delete the merged branches.
- **Sync first:** `main` had the release merge commit from PR #52, which `dev` lacked. PR #73 (`chore/sync-main`) merged `main` into `dev` without changing any file, and then PR #74 merged.
- **Same commit:** `dev` was then fast-forwarded to `main`'s merge commit `f78220d`. The push was refused until Test Run had finished on that commit, then went through. Both branches point at the same commit, so the next release needs no sync PR.
- **Branches:** the nine merged branches were deleted on GitHub and locally, and their worktrees removed. Only `dev` and `main` remain.
- This entry was added with the next change, as the release changed no files.

### 2026-12-10 · `feat/fp-motion`
**Status:** merged into `dev` (PR #72), after the required Test Run check passed.

Option D of the owner's four animation choices (see `feat/bot-motion`): first-person polish.

**Why:** the first-person gun's motion had a few hard edges:
- The step bob's up-and-down (`−|cos|`) had a sharp corner at every footfall.
- On a jump the bob stopped dead, and on landing the dip went from nothing to its full 3 cm in one frame.
- The sway behind the mouse and the sprint carry followed with a plain exponential chase, which starts at full speed.
- During a reload the left hand popped from one shape to the next (open, holding the magazine, on the slide).

**What changed (`src/game/viewMotion.ts`, new; `src/game/Weapon.ts`)**
- **Bob:** up and down as a `cos²`, smooth at the top and bottom, as big as before. Its size eases in and out with your speed, and on leaving and landing on the ground.
- **Landing:** a kick to a spring. The gun dips about 3 cm over 0.07 s, then springs back with a small rebound.
- **Sway:** a slightly under-damped spring behind the mouse. It follows about as quickly as before, swings back past centre once when you stop turning, and rolls the gun a little into the turn (less when aiming). It is the same at any frame rate.
- **Sprint carry:** on a critically damped spring, so it eases in and out.
- **Hand shapes:** when the left hand changes shape during a reload, the old shape dissolves out over 0.06 s on top of the new one, which is drawn whole from the start, so the hand never looks see-through.
  - Each shape has its own copy of the glove materials (they were shared, so fading one would have faded them all), dithered from the start (`alphaHash`), so `warmUp` compiles them as drawn.
  - At rest the guns and hands render exactly as before.
- `throwMag` and the reload's gun keys are unchanged.

*Checked:*
- Renders before and after: the rifle and pistol at rest (identical), and the pistol and rifle reloads at the moments the hand changes shape.
- New tests: `tests/view-motion.test.ts` (6): the bob (smooth at footfalls, a quarter of the old jerk or less, the same size; no snap on a jump), the landing dip (no jump in a frame, peak and rebound), the sway (the same at 60 and 240 FPS, swings past and settles, rolls with it), the sprint carry (eases in and out), and the hand shapes (which shows, and which fades out, at span edges).
- A real offline match in headless Chrome (built game) loads and plays with no errors.
- `npx tsc --noEmit`, `npm test` (310, on top of the other three animation branches) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/viewMotion.ts` (new), `src/game/Weapon.ts`, `tests/view-motion.test.ts` (new), `dustline.md` (§6 file map, §7 item 42, this entry).
### 2026-12-10 · `feat/soldier-footwork`
**Status:** merged into `dev` (PR #71), after the required Test Run check passed.

Option C of the owner's four animation choices (see `feat/bot-motion`): footwork and transitions.

**Why:**
- A soldier turning on the spot turned its feet with its body, as if standing on a turntable: in a 90° turn the boots slid 55 cm over the ground, and 110 cm in a 180° turn.
- The crouch and the gait followed their targets with a plain exponential chase, which jumps to full speed the moment the target changes, so crouching, starting and stopping began with a jerk.

**What changed (`src/game/footwork.ts`, new; `src/game/Soldier.ts`)**
- **Feet planted while standing (`Footwork`):**
  - When a soldier stands (no gait, on the ground, alive), each foot is put down where the gait left it and stays at that spot in the world. The body turns and shifts above it, the leg turning with it.
  - When the body has turned 0.5 rad (29°) from a foot, or moved 12 cm from where it would stand, that foot steps there (0.24 s, quicker when it's far behind, lifting 7 cm). The other foot follows if it is off too.
  - A leg turns at most 1 rad; beyond that, or 30 cm behind, the foot slides along, for very quick turns.
  - It hands back to the gait within about 0.1 s when the soldier walks off, and stands square at once after a respawn.
  - The leg is now solved in its own turned frame (the hips' Euler order is `YZX`, the twist outermost), so a turned leg doesn't swing its foot sideways.
- **Blends on springs (`spring`, a critically damped spring after Daniel Holden's "Spring-It-On"):** the crouch, the gait (standing to walking) and the run and sprint blends now ease in as well as out. They take about as long as before, never overshoot, and give the same result at any frame rate.
- Applies to every soldier, your own body included.

**Measured** (the real `Soldier`, in the render rig, turning on the spot; boot tip movement while on the ground):

| Turn | before | after |
|---|---|---|
| 45° in 0.4 s | 28 cm sliding, no steps | 0.4 cm, 2 steps |
| 90° in 0.6 s | 56 cm, no steps | 4 cm, 3 steps |
| 90° in 2 s | 55 cm, no steps | 1.7 cm, 4 steps |
| 180° in 0.8 s | 110 cm, no steps | 13 cm, 6 steps |

*Checked:*
- Renders before and after of turning 90° and 180° on the spot, and of walking, stopping and walking on again (unchanged while moving).
- New tests: `tests/footwork.test.ts` (7): the spring (eases in and out, no overshoot, the same at any frame rate) and the footwork (feet move only when they step, both feet step and end square, a small turn needs no step, handing back to the gait, a respawn).
- A real offline match in headless Chrome (built game) loads and plays with no errors.
- `npx tsc --noEmit`, `npm test` (285) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/footwork.ts` (new), `src/game/Soldier.ts`, `tests/footwork.test.ts` (new), `dustline.md` (§6 file map, §7 item 41, this entry).
### 2026-12-10 · `feat/net-interpolation`
**Status:** merged into `dev` (PR #70), after the required Test Run check passed.

Option A of the owner's four animation choices (see `feat/bot-motion`): smooth network playback.

**Why:** each client drew other soldiers by chasing the newest snapshot (`k = 1 − e^(−16 dt)`). Snapshots arrive unevenly (30 a second, a few ms to tens of ms early or late), so a soldier running steadily was drawn speeding up and slowing down every few frames, and the legs, which follow the drawn speed, stuttered with it.

**What changed**
- **Snapshot interpolation (`src/game/interp.ts`, new; `Soldier.ts`, `Engine.ts`):** the server stamps every `state` with its clock. Each soldier keeps its last second of snapshots and is drawn 100 ms in the past, between the two either side (`PoseTrack`). Position, facing, aim, lean and crouch come from there.
  - The clock (`ServerClock`) averages the packets' travel times and eases towards that average over about a second, so it never makes the soldiers jerk. A jump of over 0.25 s (a new server, a tab that slept, packets queued while loading) is taken at once.
  - If snapshots run out, a soldier carries on for at most 100 ms, then waits. A respawn or teleport starts a fresh track, so nobody glides across the map.
  - 100 ms because 50 and 67 ms ran dry on late packets in simulation (the soldier stopped, then jumped).
  - Your own body and the old chase (when a server sends no clock) are unchanged.
- **Lag compensation (`server/history.ts`, new; `server/game.ts`):** the server records everyone's pose every tick for 1 s. Each `shoot` carries `view`, the moment you were seeing; the shot is checked against where everyone was then, at most 0.5 s back (`MAX_UNLAG`). Someone dead at that moment isn't hit. The `hit` message's `at` is moved onto the victim's body where it is now. Bots shoot at the present, as before.
- Your own predicted impacts check the soldiers as drawn (their drawn facing, lean and crouch), as the server now does.
- Protocol: `state` gets `time`; `shoot` gets an optional `view`. A client without them still works (it chases, and its shots are checked at the present).

**Measured:**

| | before (chase) | after (interpolation) |
|---|---|---|
| Real packets from a local match (headless Chrome, 20 s, bots), replayed at 144 fps: drawn speed against the server's while a bot runs steadily (rms) | 15.8% | 1.5% |
| Simulated steady run at 4.4 m/s, packets 40–60 ms late plus 2% another 50 ms: drawn speed wobble | 20.3% | 1.0% |
| Frames with no snapshot to draw from (both cases) | – | 0 |

*Checked:*
- New tests: `tests/net-smoothing.test.ts` (13): the track (in between, turning the short way, carrying on then waiting, late and repeated packets, a new server), the clock (settling, jumping), the steady run (wobble, never dry), the server's history, and lag compensation through the real server (a shot where you saw a runner hits and lands on the body where it is now, the same shot without `view` misses, no further back than 0.5 s, not while dead, `state` carries the clock).
- A real offline match in headless Chrome (built game, `npm start`) loads and plays with no errors.
- `npx tsc --noEmit`, `npm test` (291) and `npm run build` pass.
- Not tested over a real internet connection, and not play-tested by hand.

Files: `shared/protocol.ts`, `server/game.ts`, `server/history.ts` (new), `src/game/interp.ts` (new), `src/game/Soldier.ts`, `src/game/Engine.ts`, `tests/net-smoothing.test.ts` (new), `dustline.md` (§4 networking and protocol, §6 file map, §7 item 40, this entry).
### 2026-12-10 · `feat/bot-motion`
**Status:** merged into `dev` (PR #69), after the required Test Run check passed.

The owner asked for smoother animations, with research first and options to choose from. They chose all four: A (smooth network playback), B (human-like bot motion), C (footwork and transitions) and D (first-person polish). This is B, the first of four branches.

**Why:** bots set their velocity straight from the AI each tick, so they went from standing to full speed (and back) in one tick, and snapped their aim round at a constant rate that stopped dead on the target. Players and the soldiers' legs follow that, so bots looked robotic however smooth the drawing was.

**What changed (`server/bot.ts`, `server/game.ts`)**
- **Speed:** `Bot.step()` (called by the game instead of `update()`) lets the AI decide as before, then the body follows the wanted velocity at 12/s, about a quarter of a second to full speed or to a stop. A player's is 14/s.
- **Turning:** `turnTowards` now speeds a turn up and brakes it at 45 rad/s², up to the skill's turn rate (2.4, 3.78 or 5.5 rad/s, unchanged). It brakes in time to stop on the aim, never past it, and carries no leftover spin once there.
- Dead bots stop at once and start from standing after respawning. Hard bots get the same (they inherit `step` and `turnTowards`).
- Whether a bot counts as moving for its spread uses the faster of its wanted and actual speed, so easing doesn't make it more accurate.

**Measured** (4 simulated 3-minute matches, 6 bots each, before → after):

| | before | after |
|---|---|---|
| Instant starts per bot-minute (0 → over 2.5 m/s in one tick) | 25.7 | 0 |
| Instant stops per bot-minute | 28.2 | 0 |
| Sharp turns per bot-minute (over 45° in one tick) | 20 | 2.2 |
| Share of turning spent at exactly the top rate | 40% | 24% |
| Hit rate | 19.5% | 20.1% |
| Kills per match | 76.8 | 76.5 |
| Time to turn 90° (easy / medium / hard) | 633 / 400 / 300 ms | 667 / 433 / 367 ms |

So bots move and aim more like people at about the same strength: a 90° flick takes 33–67 ms longer, and the hit rate and kills did not change beyond noise.

*Checked:*
- New tests: `tests/bot-motion.test.ts` (6): speeding up and slowing down, stopping on death and starting from standing, easing in and out of a turn without passing the aim (each skill), and no instant starts or stops in a 40-second match.
- `npx tsc --noEmit`, `npm test` (284) and `npm run build` pass.
- Not play-tested by hand.

Files: `server/bot.ts`, `server/game.ts`, `tests/bot-motion.test.ts` (new), `dustline.md` (§4 bots, §6 file map, §7 item 39, this entry).

### 2026-12-10 · `feat/gritty-environment`
**Status:** merged into `dev` (PR #68), after the required Test Run check passed.

The owner asked: "Update the environment graphics, make it a bit more gritty. You can check Stalker 2 for some inspiration." Stalker 2 was taken as a mood only: hazy light, muted colour, worn and rusted surfaces, junk, wires and ruins. Nothing was copied from it.

**1. Light and colour (`grade.ts`, new; `World.ts`, `Engine.ts`)**
- **Colour grade:** folded into the tone mapping (three.js's `CustomToneMapping`), so it costs nothing extra. It keeps the same filmic curve (ACES), then: about a fifth less colour, an olive-brown cast in the shadows and midtones, a gentle S-curve and a slightly faded black. Every scene gets it, the first-person gun and hands included.
- **Film grain and vignette:** one quad blended over the finished frame (no extra render target). The grain is fine and changes every frame. The corners darken a little.
- **Dusty air:** the sky is hazier: a paler, browner horizon and a greyer blue overhead. The fog starts at 28 m (was 45), so the far side of the arena is a little hazy. The sun is a little weaker and warmer (3.15, was 3.4).
- The sky light is a little stronger (0.6, was 0.5), so faces in shade, and players in them, stay as easy to see as before.

**2. Worn surfaces (`textures.ts`, `weathering.ts`, new)**
- **Containers:** faded, greyer paint; patches peeled down to primer and rust; rust streaks from the seams; dents; mud splashed up the bottom. They are rougher and less metallic.
- **Concrete:** chips and spalls, cracks, air holes, water stains, soot and old bullet pockmarks.
- **Block walls:** dirty mortar, broken corners, cracks and run-off.
- **Crates:** sun-greyed wood with knots, rust stains under the nails, and a stencil that is wearing off.
- **Sandbags:** darker hessian with its weave, and a few torn bags spilling sand.
- **Barriers:** a faded, scraped hazard band, chips and cracks.
- **Sand:** packed and loose patches, old oil and burn stains, cracked crust and gravel.
- **Relief:** every level texture now also gives a normal map, taken from its own drawing (`normalFromTexture`), so joints, corrugation, planks and cracks catch the light.
- **Weathering in the shader (`weather`):** worked out from the world position, so it never repeats with the texture.
  - Broad grime patches.
  - Dark run-off streaks down the walls.
  - Sand on every face that looks up, and blown against the foot of the walls.
  - The ground gets the grime patches only, which also hides the sand texture's repeats.
  - It replaces `addBaseShading`; its contact shade at the foot is kept.

**3. Junk and set dressing (`clutter.ts`, new)**
None of it is solid: hits, movement and sight lines still come from the map's boxes only.
- **On the ground** (instanced, one draw call each):
  - About 900 stones.
  - About 520 pieces of broken concrete heaped at the foot of the walls, the concrete and the barriers.
  - About 380 tufts of dry grass in clumps, kept off the spawn points.
  - 70 scraps of paper and cardboard.
  - All of it is under 0.35 m tall, and none of it is inside a box. It is laid out from a fixed seed, so everyone sees the same.
- **On the perimeter walls:** a coil of barbed wire along the top, on posts.
- **Outside:**
  - Two lines of wooden power poles with sagging wires, some poles leaning.
  - The 14 plain boxes around the arena are now broken concrete buildings: blown-out windows, jagged tops of wall pieces at different heights, and a heap of rubble at the foot.

*Checked:*
- Renders before and after with the game's own world code (`buildWorld`): at a spawn with the gun, a wide view, a container, the compound, the perimeter wall and a crate close-up.
- A real offline match in headless Chrome (built game, `npm start`) loads and draws with no errors.
- About 26,000 more triangles and 9 more draw calls for the level (not per soldier). The weathering adds a few noise lookups per pixel. Not measured on a real GPU.
- New tests: `tests/environment.test.ts` (8): the clutter's layout, the grade, and the weathering's shader patch.
- `npx tsc --noEmit`, `npm test` (278) and `npm run build` pass.
- Not play-tested by hand.

Files: `src/game/grade.ts` (new), `src/game/weathering.ts` (new), `src/game/clutter.ts` (new), `src/game/World.ts`, `src/game/Engine.ts`, `src/game/textures.ts`, `tests/environment.test.ts` (new), `dustline.md` (§6 file map, §7 item 38, this entry).

### 2026-12-10 · `feat/pistol-further-out`
**Status:** merged into `dev` (PR #67), after the required Test Run check passed.

After `feat/pistol-further` the owner looked at both guns side by side at true scale (pistol 200 × 145 × 32 mm, about a Glock 17's size) and chose: "Too big on screen, but the model is fine: push it further out again".

**Held further out again (`Weapon.ts`)**
- At the hip the pistol is at `(0.072, -0.072, -0.288)` (was `(0.06, -0.06, -0.24)`): another 20% further along the same line from the eye, so it is in the same place on screen and looks about a sixth smaller again. Since PR #56's `(0.05, -0.05, -0.2)` that is 44% further out, about 30% smaller on screen.
- Aiming, it is at `(0, 0, -0.29)` (was `-0.25`). The sights stay on the sight line; the sleeve now shows at the bottom of the screen when aiming.
- The model is unchanged. The reload's keys are in the gun's space, so it moves with the gun; it was checked in view from start to end (the magazine drop, the insert, the rack).

*Checked:* first-person renders at the hip and aiming, before and after, and the reload from empty. `npm test` (265) and `npm run build` pass. Not play-tested by hand.

Files: `src/game/Weapon.ts`, `dustline.md` (this entry).

### 2026-12-10 · `feat/bulkier-soldiers`
**Status:** merged into `dev` (PR #66), after the required Test Run check passed.

The owner asked: "Improve the model of the player and the bots - make them a bit bulkier - add more textures to the clothes they are wearing".

**1. Bulkier (`Soldier.ts`)**
About a tenth wider and deeper everywhere. The height, the joints that move and the head's place are unchanged, so the gait, the server's hitboxes and the ragdoll still fit: the widest point is now 0.30 m from the middle, inside the 0.36 m hitbox.
- **Torso:** the chest is 0.40 m wide and 0.28 m deep (was 0.375 and 0.25), the waist to match. The plate carrier's plates are thicker (58 mm, was 50) and sit out on the bigger chest, with everything on them moved out too.
- **Shoulders and arms:** the shoulders are 15 mm further out on each side and rounder (85 mm, was 75). Upper arms are 68 mm across the radius (was 60), forearms 56 (was 50), elbow pads to match. The hands stay where they were on the rifle.
- **Legs and hips:** thighs 100 mm at the top, 83 at the knee (were 90 and 74); shins 80 and 69 (were 72 and 63); bigger cargo pockets, knee pads, hips and belt.

**2. More gear (`Soldier.ts`)**
- A drop-leg holster on the right thigh (its plate, a hood over the grip, a hanger from the belt, two leg straps).
- On the carrier: an admin pouch above the magazine pouches (the team patch is on it now), shoulder pads, tabs on the magazine pouch flaps, a box and a round grenade pouch on the right, a drag handle at the back, and a first-aid pouch under the pack.
- On the pack: two compression straps. On the belt: lids on the side pouches and a small pouch in front. Straps behind the knee pads, and cuffs at the wrists.
- The plain webbing rows on the front plate are gone: the carrier's new MOLLE texture draws them over the whole carrier.

**3. Cloth textures (`clothTextures.ts`, new; `textures.ts`)**
New procedural maps, made once and shared. They tile in metres, so they are the same size on every part.
- **Uniform (ripstop):** a fine square grid every 6 mm over a fine weave, long folds and creases, and a roughness that varies where it is worn.
- **Camouflage:** the same desert pattern at the same size, on a tile twice as wide (0.84 m, 512 px) so it repeats less. On top of it now are grime and sweat stains, sun-bleached patches and ground-in sand. The trousers get more dust than the shirt.
- **Gear (Cordura):** a coarse basket weave of thick nylon threads, with a colour map of faded, scuffed and dirty patches.
- **Plate carrier (MOLLE):** rows of 25 mm webbing 25 mm apart, sewn down every 38 mm, with the gaps between rows shaded.
- The carrier's straps and pouch flaps are Cordura in the carrier's colour. The helmet, shemagh and gloves keep the woven `fabric` surface.

**4. Your own sleeves (`Weapon.ts`)**
The first-person sleeves were plain olive. They are now the uniform's camo ripstop, so they match your body and the other soldiers. This changes one line, the `sleeve` material.

*Checked:* renders before and after, with the game's own soldier and first-person code: standing from the front, side and back, crouched, close-ups of the chest and legs, and a first-person reload. A soldier is about 2,000 triangles more (66,200, was 64,200) and has 4 more meshes (the MOLLE, the holster, and the knee straps). New tests: `tests/soldier-cloth.test.ts` (5). `npx tsc --noEmit`, `npm test` (270) and `npm run build` pass. Not play-tested by hand.

Files: `src/game/Soldier.ts`, `src/game/clothTextures.ts` (new), `src/game/textures.ts`, `src/game/Weapon.ts`, `tests/soldier-cloth.test.ts` (new), `dustline.md` (§6 file map, §7 item 37, this entry).

### 2026-12-10 · `feat/pistol-further`
**Status:** merged into `dev` (PR #65), after the required Test Run check passed.

The owner asked: "i would like for the pistol be held a bit further away when viewing in first perosn mode." Then, for the pistol's reload: "When droping the magazine you can't see the magazine dropping", "When loading the magazine it clips through the pistol grips. Basically make the clip visible all of the time while you reload the pistol". And for its looks: "MAke the trigger guard less square and add a bit of roundness to it", "where the pistol is to edgy (to square) make it a bit rounder", "add more realistic textures to it", "don't change the proportions of the pistol".

**1. Held further away (`Weapon.ts`)**
- At the hip the pistol is at `(0.06, -0.06, -0.24)` (was `(0.05, -0.05, -0.2)`): 20% further from the eye along the same line, so it is in the same place on screen and looks about a sixth smaller.
- Aiming, it is at `(0, 0, -0.25)` (was `-0.22`). The sights stay on the sight line.

**2. The old magazine is seen to drop (`Weapon.ts`)**
- **What was wrong:** the gun held the grip at the bottom edge of the screen when the magazine was let go, and the magazine was thrown mostly downwards (0.6 m/s, falling at 6 m/s²). It was gone in two frames, behind the right forearm.
- The gun is tipped 35 mm higher as the magazine drops. The magazine now slides out of the well along its own line (0.4 m/s), tipped off to the left by the turn of the wrist, between the two hands. It falls at 2.5 m/s² (a new optional `fall` in the reload plan; the rifle's stays 6). It can be seen for about a fifth of a second as it leaves the grip and falls out of view.

**3. The new magazine goes straight up the grip (`Weapon.ts`)**
- **What was wrong:** the hand's keys brought the magazine up from 30 mm to the left, and the curve through the keys carried that sideways move on into the well. While its top was inside the grip it was up to 29 mm off the well's line, so it cut through the left grip panel.
- The magazine is now lined up under the well, its top 9 mm below it, then pushed straight up along the well, through two keys on its line. Measured through the reload: while its top is in the grip it is 0.0 mm off the line and not tipped, for both reloads. The small 1.5 mm sideways drift just before it seats is gone too: the hand leaves it straight down.
- The hand's key numbers after these keys moved up by one (`holdKey` 9, the slide's `pull.key` 12).
- The new magazine is in the hand, seen, from the vest until it seats; the old one is seen as it drops. Between them it is out of view, at the vest.

**4. Rounder (`gunShapes.ts`, `Weapon.ts`, `gunParts.ts`)**
Only the corners are rounded. Every outline keeps its points, so the proportions, and the hand poses fitted to these outlines, are unchanged.
- **Trigger guard:** its front bottom corner is rounded to 12 mm outside and 9.5 mm inside (were 4 and 2 mm), so the guard's wall stays about as thick round the curve. Its other corners are rounder too.
- **Frame:** rounder corners at the foot of the grip, the tang and the front of the dust cover.
- **Slide:** its long edges are rounded (where the chamfers meet the sides and the top, and along the bottom), and its nose and back face are rounded off over 3 mm and 2.2 mm (were 1.2 mm).
- **Grip panels and back strap:** softer edges.
- Wide rounds (over 8 mm) are now drawn with twice as many points, so they look round, not faceted. This applies to every gun part with such a corner, the rifle's included; it changes nothing else.
- The frame's own edge bevel stays at 2 mm: 3 mm made the extrusion close the trigger guard's opening.

**5. Textures (`gunParts.ts`, `viewParts.ts`, `Weapon.ts`)**
The pistol now has its own materials; the rifle's are unchanged.
- **Slide:** nitrided, bead-blasted steel (new `nitride` surface): a fine even grain, and patches rubbed a little shinier where it is handled. Dark grey, with a soft sheen.
- **Frame:** black polymer with a stronger moulded texture.
- **Grip panels:** stippling made of close, hard, slightly uneven dots (new `dots` surface), about 1 mm apart, in place of the blotchy noise.

*Checked:* the reload played in the first-person camera (both reloads), with the magazine's offset from the well measured every frame; close-up renders from six sides, before and after, lit by the game's own sky light. `npm test` (265) and `npm run build` pass. Not play-tested by hand.

Files: `src/game/Weapon.ts`, `src/game/gunShapes.ts`, `src/game/gunParts.ts`, `src/game/viewParts.ts`, `dustline.md` (§6 file map, this entry).

### 2026-12-10 · `feat/pistol-high-grip`
**Status:** merged into `dev` (PR #63), after the required Test Run check passed.

The owner asked: "for the pistol i would like for the hand grip to be higher up on the pistol grip", then: "fix the thumb too also not sure from the picture but i want only one finger on the trigger."

**What was wrong**
- **Low grip:** the right hand's middle finger sat about 6 mm under the trigger guard, and its little finger hung below the grip.
- **Two fingers in the guard (the left hand's):** the left hand was fitted round the grip and the right hand only, not the frame. So its index and middle fingers went into the trigger guard and through the trigger (9 mm and 3 mm).
- **Right thumb:** its target, forward along the frame, was 119 mm from the thumb's base with a 96 mm thumb. So it curled back round the grip.
- **Left thumb:** it tucked under the bottom of the grip, its base 117 mm from the frame.

**1. A high grip (`handPoses.ts`)**
- `pistolRight` moved 8 mm up the grip, along its rake. The middle finger is now 1 mm under the trigger guard, which is as high as it goes.
- The hand is also turned 20° round the grip, so the web of the hand wraps further round the back. That puts the thumb's knuckle at the grip's back left corner.
- The trigger finger is re-aimed (spread −0.15). Its fingertip pad is still on the trigger face.

**2. One finger in the trigger guard (`handPoses.ts`)**
- The left hand now wraps round the frame with the trigger guard filled in (`PISTOL_FRAME_FILLED`), so no finger can go into it. The hand is re-placed for that: its fingers are tilted 30° down and it is turned 15°. Its index finger rests against the front of the trigger guard, and its other fingers wrap over the right hand's below it.
- Only the right index finger is in the guard. A new test checks this for every finger of both hands; the old poses fail it.

**3. The thumbs (`handPoses.ts`, `hand.ts`)**
- **Right thumb:** it now lies forward along the left side of the frame, high, its tip about 4 mm from its aim, touching nothing. It doesn't reach as far forward as a real thumb would: the model's thumb is too short for that from this hand position.
- **Left thumb:** it lies forward along the left side of the trigger guard's bottom edge, about 4 mm off the frame, instead of under the grip.
- `curlThumb` takes an optional `aimWeight`, like `curlFinger`. The default is unchanged for every other hand.

**4. Wrists (`Weapon.ts`)**
- The turned hands would have bent the wrists hard against the old forearms: the left 35° sideways and 40° down. The elbows moved so each forearm comes in nearer the hand's line. The left elbow is at `[-0.075, -0.294, 0.467]` (was `[-0.16, -0.33, 0.42]`), bending the wrist 20° sideways and 28° down. The right elbow is at `[0.09, -0.33, 0.43]` (was `[0.12, -0.33, 0.42]`), bending it 12° sideways and 29° down.
- The two forearms meet at the cuffs, where the hands share the grip, as in a real two-handed grip.
- The reload's left-hand shapes are placed round what they hold, so they are unchanged.

*Checked:* by measurement: fingers in the guard, gaps to the grip, frame, trigger and the right hand, the slide's path (14 mm clear) and wrist angles. Also renders from the right, the left, below and behind (the player's side), before and after. `npm test` (261) and `npm run build` pass. Not play-tested by hand.

Files: `src/game/handPoses.ts`, `src/game/hand.ts`, `src/game/Weapon.ts`, `tests/hands.test.ts`, `dustline.md` (§6 file map, this entry).

### 2026-12-10 · `feat/soldiers-same-rifle`
**Status:** merged into `dev` (PR #62), after the required Test Run check passed.

The owner asked:

> i would like the soldiers (bots) to use the exact same rifle model as me.

**What was different.** The soldiers carried their own simple rifle in `Soldier.ts`: 13 boxes and cylinders (about 1,300 triangles), all black, receivers about 50 mm wide and a 60 × 66 mm box for a handguard. Their hands were fitted to a box standing in for the grip and another for the handguard (`SOLDIER_GRIP`, `SOLDIER_GUARD`).

**1. One rifle model for both (`rifleModel.ts`, new; `Weapon.ts`)**
- The rifle's model moved out of `buildRifle` in `Weapon.ts` into `rifleModel.ts`, unchanged: `buildRifleParts` builds the gun with every part at rest (the bolt carrier home, the charging handle and magazine in place, the red dot), and `rifleMaterials` makes its five materials. The positions the view uses (bolt, magazine, muzzle, ejection port, sight) are exported from there too.
- `buildRifle` builds those parts and adds the hands, the lens and dot, the muzzle flash and the reload as before. The first-person view is byte-for-byte the same in renders (hip, aiming, mid-reload), with the same triangle count.

**2. The soldiers carry it (`Soldier.ts`, `rifleModel.ts`)**
- `rifleGeometry` merges the whole rifle at rest into one shape per material, the first time a soldier is made, and every soldier shares it (dispose leaves it alone). Each soldier gets its own copy of the rifle's materials, so a hit's red flash still tints his rifle. The receivers, furniture and magazine cast shadows, as the old rifle's body did; small parts don't.
- It sits where the old one did: the butt pad at the shoulder, the bore 9 cm below it (`SOLDIER_RIFLE` in `handPoses.ts`). It is 0.90 m long (the old one 0.89 m). The muzzle flash, tracers and ejected cases start from the new muzzle and port.

**3. The hands hold it as the player's do (`handPoses.ts`, `Soldier.ts`)**
- **Right hand:** fitted to the rifle's real grip outline, starting from the player's own right-hand pose moved onto the soldier's rifle. The index finger is on the trigger (`triggerFinger`, as the player's), the other three fingers wrap the grip, the thumb is round the far side.
- **Left hand:** fitted to the eight-sided handguard under it, 8 cm further forward than before (the player's handguard starts further forward than the old box did). The left elbow moved so both arm segments keep their lengths (`L_ELBOW` `[-0.129, -0.196, -0.263]`, was `[-0.17, -0.25, -0.23]`); the arm is at 92% of its reach. The right elbow moved by under 3 cm for the same reason.
- The ragdoll's hand points follow the hands. `SOLDIER_GRIP` and `SOLDIER_GUARD` are gone.

*Checked:* renders before and after from both sides, the front and 8 m away, crouched, aiming up, pressed against a wall and as a ragdoll; close-ups of both hands. New `tests/soldier-rifle.test.ts`: the soldiers' merged rifle has every triangle of the player's, is made once, is an M4's length with the muzzle where shots leave it, and both hands' fingers lie on the grip and the handguard without going through them (the left-hand check fails with the hand moved back 10 cm). `tests/hands.test.ts` now also builds `soldierLeft`. `npm test` (264) and `npm run build` pass.

Cost: each soldier's rifle is about 19,000 triangles (was 1,300); a whole soldier went from about 46,000 to 64,000. See §7 item 36.

Files: `src/game/rifleModel.ts` (new), `src/game/Weapon.ts`, `src/game/Soldier.ts`, `src/game/handPoses.ts`, `tests/soldier-rifle.test.ts` (new), `tests/hands.test.ts`, `dustline.md` (§6 file map, §7 items 35 and 36, this entry).

### 2026-12-10 · `docs/soldier-rifle-length`
**Status:** merged into `dev` (PR #61), after the required Test Run check passed.

The owner asked: "make the soldiers' rifle match the new length too".

*Finding:* it already does. Measured side on at the same scale, the soldiers' rifle is 0.89 m from the butt to the muzzle and the player's (since `feat/rifle-proportions`) is 0.90 m. The old player rifle was 1.1 m; the soldiers' never was. Open item 35 said otherwise, which was wrong, so this corrects it. No code changed.

- §7 item 35: the soldiers' rifle line now says it is already an M4's length, and what still differs (blockier receivers and handguard, about 5 cm more barrel in front of the handguard). Also removes a stray `\n` left at the end of that row.

Files: `dustline.md` (§7 item 35, this entry).

### 2026-12-10 · `feat/trigger-finger`
**Status:** merged into `dev` (PR #60), after the required Test Run check passed.

The owner asked:

> before anythng an you please check the finger placement o nthe trigger? make sure it's correct and do the same for both the rifle and pistol.

**What was wrong.** Each trigger finger was curled round the *grip*, like the other three fingers, with only a light pull of its tip towards a point on the trigger.
- **Rifle:** the index finger was not on the trigger at all. It wrapped round the front of the grip, its tip 74 mm from its target and at least 41 mm from the trigger. It could never have reached it: the hand pointed 40° upwards with its knuckles in a line slanting back, so its index knuckle sat at the top back of the grip, 91 mm from the trigger, with an 85 mm finger.
- **Pistol:** the finger's pad did touch the lower half of the trigger, but its tip was 24–30 mm off target and the middle of the finger went up to 11 mm through the top of the frame above the trigger guard opening. The hand also pointed 15° further up than its forearm, so the wrist was bent towards the thumb.

**1. The trigger finger reaches for the trigger, round the gun (`handPoses.ts`, `hand.ts`)**
- New `triggerFinger`: the index finger rests on the grip, the frame (with the trigger guard's opening cut through) and the trigger, and goes through none of them. Its fingertip is pulled hard (`aimWeight` 10) to just in front of the trigger's face, a little past the trigger's middle. It is turned away from the middle finger, towards the trigger.
- The rifle's fingertip pad sits on the lower curve of the trigger and the pistol's a little below its middle, both 0.6–1 mm from the trigger face (a gloved touch). The finger lies along the side of the frame and turns in through the guard.
- `curlFinger` takes a new optional `aimWeight` (how hard the tip is pulled to `aim`; the default 0.4 is unchanged for every other hand).

**2. The hands tilted down to reach it (`handPoses.ts`, `Weapon.ts`)**
- **Rifle:** the hand is turned 30° down about the back of the hand and moved 1 cm forward. The knuckles now run nearly upright along the grip's front, the other fingers wrap it level (each bone within 2 mm of the grip), and the thumb stays over the far side. The forearm comes in 20° flatter (elbow at `[0.148, -0.32, 0.524]`, was `[0.16, -0.42, 0.45]`), so the wrist bends 16° away from the thumb instead of 36°. That is normal on an AR grip. In play, the right hand and forearm are below the frame as before.
- **Pistol:** the hand is turned 15° down. That also straightens the wrist: it bent 15° towards the thumb, now 3° away from it. The forearm is unchanged. The left hand, which wraps over the right one, re-fits itself as before.

**3. One set of outlines (`gunShapes.ts`, `Weapon.ts`)**
- The rifle's lower receiver, trigger guard (and its opening) and trigger, the pistol's trigger, and their widths moved from `Weapon.ts` into `gunShapes.ts`. The gun models and the trigger fingers use the same outlines, so moving a trigger moves the finger with it. The models are unchanged.

*Checked:* measured on the built hands, both fingertips land within 1 mm of their aim, the pad touches the trigger and nothing goes into it, and the finger stays out of the frame. Close-up renders of both guns from five sides, of each hand and forearm, and the in-game view. New test in `tests/hands.test.ts`: each trigger finger's tip is on its trigger (within 1.5 mm), only the tip touches it, and the finger is outside the frame. The old poses fail it. `npm test` (260) and `npm run build` pass.

Files: `src/game/handPoses.ts`, `src/game/hand.ts`, `src/game/gunShapes.ts`, `src/game/Weapon.ts`, `tests/hands.test.ts`, `dustline.md` (§6 file map, this entry).

### 2026-12-10 · `feat/sleeves-to-wrist`
**Status:** merged into `dev` (PR #59), after the required Test Run check passed.

The owner asked:

> [Hands]
> - make the sleeves go up to the wrists.

**What was off.** In the first-person views, the sleeve started 6 cm up the forearm from where the forearm leaves the glove, which is already 3 cm back from the wrist joint. So about 9 cm of glove cuff showed between the hand and the sleeve, like a gauntlet.

**The sleeve now starts at the wrist (`viewParts.ts`)**
- `CUFF` (where the sleeve starts, measured from the forearm's start) is 0, was 0.06. The sleeve and its rolled edge begin right where `gloveHand` says the forearm starts, 3 cm back from the wrist joint, and they cover the glove's cuff. Only the glove's wrist shows between the hand and the sleeve.
- `armMesh` (the moving forearms: the rifle's and pistol's left hands, the pistol's right, both grenade hands) no longer builds a glove cuff, because the sleeve now hides it.
- `forearm` (the rifle's right arm, which is part of the gun's mesh) builds the same flat-ended sleeve and 3.5 cm rolled edge as `armMesh`. It used to build capsules that started 10% of the way to the elbow, with a glove cuff.
- `Weapon.ts` and `grenadeView.ts` stretch the sleeves by `len - CUFF`, so they reach the elbow as before, unchanged.
- The third-person soldiers already end the sleeve at about the same place, so `Soldier.ts` is unchanged.

*Checked:* close-up renders of all four wrists (rifle and pistol, left and right hands) from three angles each. The sleeve ends at the wrist on each, and nothing shows through the sleeve. On the pistol's right hand, the heel of the palm touches the sleeve's rim on one side. `npm test` (259) and `npm run build` pass.

Files: `src/game/viewParts.ts`, `dustline.md` (this entry).

### 2026-12-10 · `feat/rifle-proportions`
**Status:** merged into `dev` (PR #58), after the required Test Run check passed.

The owner asked:

> [Rifle]
> - I like th way the pistol looks now (there are still some things that i would like to chnage in the future). But it seems that the Rifle and the pistol are not the same proportions. Can you please adjust the rifle proportions to look better and match the pistol ?

**What was off.** The pistol was traced from a side view of the UDP Compact, so it is at real size (a 27 mm slide, 172 mm long), and since PR #56 it is held 0.2 m from the eyes. The first-person rifle, sold as an M4, was not:
- **Too long:** 1.1 m from muzzle to butt, against a real M4's 0.76 m (stock closed) to 0.84 m (open). Most of the extra was the barrel, about a 20" (M16) barrel instead of the M4's 14.5".
- **Too wide:** the receivers were 50–56 mm across, about twice a real AR's. Its own magazine (26 mm, real size) looked thin in its well. The handguard was 63 mm across, and the red dot 64 mm, about the size of a large scope.
- **Held twice as far away as the pistol** (0.44 m against 0.2 m), so the same gloved hands looked half the size on the rifle.

**1. The rifle at an M4's real size (`Weapon.ts`, `gunShapes.ts`)**
- **Barrel:** cut to 14.5", so the muzzle is 16 cm further back. The gas block sits just in front of the handguard, and the handguard is 10" (was 11.4"). The flash hider, front sight and muzzle point moved with it.
- **Widths:** upper receiver 34 mm (was 52), lower 32 mm (was 50), magazine well 36 mm (was 56), so the 26 mm magazine fills its well. The handguard is 49 mm across (was 63) and the buffer tube 31 mm. The charging handle, pins, selector, magazine release, bolt catch, ejection port, bolt carrier, brass deflector and forward assist moved in to the narrower sides.
- **Red dot:** 46 mm across (was 64), as a real compact red dot. The tube, turrets, mount, lens and dot are all scaled with it.
- **Stock:** two clicks in from fully out (5.5 cm), so the whole gun is about 0.9 m.
- The hands re-fit themselves: the left hand's grip is solved against `HANDGUARD`, which is now slimmer. The right hand's grip shape is unchanged.

**2. Held as close as the pistol (`Weapon.ts`)**
- **At the hip:** (0.145, −0.116, −0.32), was (0.2, −0.16, −0.44). That is the same place on screen, 27% nearer, so the gun and hands are 1.4 times bigger.
- **Aiming:** −0.26, was −0.36. The red dot is smaller, so it is held nearer: the window through it is the same size on screen as before, and the receiver behind it is bigger.

**3. The wall pull-back follows the shorter gun (`Engine.ts`)**
- The rifle starts to come back from a wall 0.84 m away, was 1.0 m. That is the 16 cm the barrel lost.

*Checked:* side-on renders of the old and new rifle against the pistol, all at the same scale. Also renders of the hip and aiming views, the reload from empty and the tactical reload, the wall pose, sprinting and the draw. Nothing goes through the camera or leaves the frame in a way it didn't before. The reload keys are unchanged: the magazine, the charging handle and the grip are where they were. `npm test` (258) and `npm run build` pass.

Files: `src/game/Weapon.ts`, `src/game/gunShapes.ts`, `src/game/Engine.ts`, `dustline.md` (§6 file map, §7 item 35, this entry).

### 2026-12-10 · `feat/ffsl-remaining-sounds`
**Status:** merged into `dev` (PR #57), after the required Test Run check passed.

The owner first asked where the more realistic sounds they had heard had gone. They were in `dev` and `main` all along: the main folder's built game (`dist/`) dated from before the sound overhaul, so `npm start` served the old synthesized sounds, and a pull and a rebuild fix it. Then the owner asked:

> ok please add the sounds from the ~/Downloads/dustline-sounds/ffsl, and when it's done commit, push , crate the PR and merge to dev.

**What was in the folder:** the 38 recordings (324 MB) downloaded for the sound overhaul, of which 28 were in use. The other 10, by the library's track list:

| File | Track | Now |
|---|---|---|
| AR-15 `D_28`, `D_30` | gunshot, right of the shooter (5 shots) | 5 more takes of another soldier's rifle close by (`gunshot.rifle`: 10 takes) |
| AR-15 `D_14` | full rack, loaded magazine | the charging handle drawn back and let fly, in one recording (`reload.rack`, new) |
| AR-15 `D_10` | return charging handle | the handle latching home (`reload.chargeHome`, new) |
| AR-15 `D_22` | release trigger after firing (2 takes) | the rifle's trigger reset (`reload.triggerReset`, new) |
| PPQ `X_24` | release trigger after firing | the pistol's trigger reset (`reload.pistolTriggerReset`, new) |
| PPQ `X_14` | lock back slide, loaded magazine | a second take of the slide drawn back (`reload.slideBack`), cut before the slide stop catches |
| PPQ `X_32` | gunshot, mid distance | left out: both channels clip on every shot, the right one has a second clipped bang 0.11 s later (by its timing, the bullet striking the target), and its noise floor is about 35 dB above the other files' |
| Ruger `S_3`, S&W `V_3` | revolvers, extract shells | left out: the ejector rod pushing shells out by hand (a scrape and a click, 12 times; `V_3` is one faint knock), not brass landing on the ground; the game has no revolver |

**In the game (`Audio.ts`, `Engine.ts`)**
- **Rifle reload from empty:** half the time the charging handle is now the full-rack recording, timed by its slam (0.228 s in) to land at 0.88 of the reload. That puts its pull at 0.79, while the hand is pulling. The other half it is the separate pull and bolt recordings, as before, now with the handle latching 12 ms after the bolt slams.
- **Trigger reset:** letting go of the trigger after firing plays that gun's reset click under your finger, quietly. There is none after a press that fired nothing (a dry fire, or during a weapon switch), nor if the gun was put away or you died while holding the trigger. Only your own guns make it.
- **Pistol reload back in time with its hands:** `feat/pistol-hands-reload` (PR #56) re-timed the pistol's reload from empty (magazine dropped at 0.11, was 0.14; slide pulled over 0.72–0.80, was 0.76–0.86; slam at 0.82, was 0.875) but not its sounds, so the slide slammed about 0.1 s after you saw it. The magazine release now plays at 0.09 (0.115 in the tactical reload), the slide drawn back at 0.75 and its slam at 0.825.
- **Bolt and slide timed by their slam:** each bolt and slide-home take now starts 12 ms before its slam, and the game allows for it (`SOUND_LEADS`). Before, the slams fell 12–60 ms into the takes. Two bolt takes lose the faint bolt-catch press before the slam, which a hand letting go of the handle doesn't make.

**The build (`tools/sounds/`)**
- 65 files, 614 KB (was 54 and 546 KB). Rebuilding left every unchanged file byte for byte the same.
- A take can set its own limiter amount (`limit`). The shots from beside the shooter take 19 dB off instead of 16. They came out about 3 dB quieter than the ones from in front, which the game picks among at random. K-weighted, they now sit at -28.8 to -29.4 LUFS, inside the others' -24.4 to -29.4.
- The synthesized stand-ins for the four new sounds are made after every other sound, from seeds of their own. All 161 earlier synthesized sounds come out exactly as before (compared sample by sample with `dev`'s).

*Verification:*
- `npm test` (259 tests, 1 new: each sound's sync point falls inside every one of its takes), the type check and `npm run build` pass.
- In the built files, every bolt, slide and latch is loudest from 11–14 ms in; the rack's slam is at 228 ms.
- Headless Chrome, the game's own `GameAudio` with audio forced to 48 kHz:
  - all 65 files decode;
  - 16 rifle reloads from empty: the rack 7 times, its slam at 2.288 s (0.88 × 2.6 s); otherwise the bolt slams at 2.288 s and the latch follows 12 ms later;
  - the pistol's slide slams at 1.485 s, against the animation's 1.476 s;
  - both trigger resets play, and all 10 close rifle takes come up.
- The built game on the real server, a match against a bot, 10 checks pass:
  - the mouse is captured and all 65 recordings decode;
  - holding the trigger fires the rifle (6 shots) with no reset until you let go, then its reset;
  - one pistol shot, then the pistol's reset;
  - a press that fires nothing plays none;
  - no page errors.
- Not listened to by the person who built it.

Files:
- New: 11 files in `public/sounds/`: `gunshot.rifle-5` to `-9`, `reload.rack-0`, `reload.chargeHome-0`, `reload.triggerReset-0` and `-1`, `reload.pistolTriggerReset-0`, `reload.slideBack-1`.
- Re-cut: `reload.boltHome-0` to `-2`, `reload.slideHome-0` and `-1`.
- Changed: `src/game/Audio.ts`, `src/game/Engine.ts`, `src/game/audioSynth.ts`, `src/game/soundFiles.ts`, `tools/sounds/build.ts`, `tools/sounds/recipe.json`, `public/sounds/CREDITS.md`, `tests/sound-files.test.ts`, `README.md` (it still said every sound was synthesized), `dustline.md` (§2 assets, §6 file map, §7 items 30 and 34, this entry, and the release entry for PR #52 below).

### 2026-12-09 · `feat/pistol-hands-reload`
**Status:** committed, pushed and opened as a PR into `dev`. Before that, `dev` was merged into the branch to bring in PRs #54 and #55. The other session (`feat/grenade-throw-animation`) worked on the hands at the same time; the two sessions agreed who touched which file.

The owner asked for this while away, with the recommended choice wherever something was open:

> [Hands and Pistol Animation]
> - I don't understand why you can't get the hand animation corect. Please check this video in order to get the hand position correct. Check thsi video from 1:20 to 1:50 in order to get the hands and pistol animation correct
> - Make the hands and fingers like in the video from 1:20 to 1:50

and then:

> also an extra feature please include more attentinon to detail regarding the reload animations. they seem very off.

> why when are you pulling the slider do you pinch with the two finger? looks weird. please use the whole hard for the slider slide animation. like in the video i showed you.

**The reference.** The video is a weapons showcase from another game; 1:20–1:50 shows a compact pistol. At the owner's request, that 34 s clip was downloaded (yt-dlp) and cut into stills with ffmpeg: every half second, plus close-ups of the hip hold, the sights, the reload and the press check. The stills were compared with renders of the game's own `Weapon` code throughout. The clip and stills stayed in the session's scratch folder; none of it is in the repo.

**Why it looked wrong.** Through the whole pistol reload, the left hand kept one shape: wrapped round the right hand on the grip. It carried the magazine in that claw, seated it with that claw and, from empty, pinched the slide with it. The rifle already had a second, open shape; the pistol had none.

**1. The left hand changes shape through the reload (`handPoses.ts`, `gunShapes.ts`)**

Four new left-hand poses, each solved against the real shape it holds:
- **`pistolOpen`:** the gripping hand opened, for letting go and travelling.
- **`pistolMag`:** holding the new magazine by its foot. The base plate sits in the palm, the fingers go up round its front, the index finger runs straighter up the front (it guides the magazine into the grip), and the thumb lies up the left side.
- **`pistolSeat`:** the same wrist with the fingers opened, so the heel of the palm pushes the magazine home.
- **`pistolRack`:** overhand on the slide locked back. The whole hand wraps the back of the slide: knuckles over the top, all four fingers curled tight round its right side on the serrations, and the thumb down the left. This replaces the two-finger pinch.

`gunShapes.ts` now holds the pistol's slide (`PISTOL_SLIDE`) and magazine (`PISTOL_MAG`) measurements. The model and the hand fitting share them, so a hand is fitted to what is drawn.

**2. Any number of hand shapes, swapped at the wrist (`Weapon.ts`)**
- `GunModel.handGrip` and `handOpen` became `handShapes` (the grip first, the open hand second), and `ReloadPlan.open` became `shapes`, a list of `[from, to, shape]` spans.
- Each extra shape is built so that its wrist lands where the gripping hand's wrist does (`handShape`). A key therefore places every shape alike, and swapping shapes keeps the wrist and forearm still.
- `heldAs` gives the key that puts a shape exactly where it was posed (round the seated magazine, round the locked-back slide), optionally moved. So the magazine in the hand, the push and the rack line up with the gun by construction, not by hand-tuned numbers.
- A tactical reload now sends the hand back to the gun open, not in its gripping claw (rifle and pistol).

**3. The pistol reload re-timed and re-posed to the video (`Weapon.ts`)**
- **Magazine drop:** the gun tips up and cants right, muzzle up and away, with the top of the slide up and to the right. The magazine well then faces down and left, towards the left hand (it used to turn muzzle up and left). The left hand opens and drops away, and the old magazine falls out of the turned well.
- **New magazine:** the hand comes up from the vest holding the magazine by its foot, with the round showing. It lines the magazine up under the well, pushes it in, then opens and drives it home with the heel of the palm. The magazine seats at 0.56 of the reload, as before (the sounds are unchanged).
- **From empty:** the wrist rolls the gun the other way, muzzle up and left with the top of the slide towards you. The hand comes over the top open, closes round the slide (0.72), drags it to the end of its travel (0.80), and lets go open, so the slide slams home at 0.82. The hand then returns to the grip.
- **Hip and aim:** the pistol is held closer, higher and nearer the middle at the hip (0.05, −0.05, −0.2; was 0.12, −0.1, −0.3), and closer when aiming (−0.22; was −0.3). Both elbows are higher, so the forearms come up towards the gun as in the video. The gun and hands are bigger in the view as a result.
- The reload times are unchanged (1.8 s from empty, 1.3 s with rounds left).

**Checked:**
- `npm run build` and `npm test` pass: 258 tests, including a new one in `tests/hands.test.ts` that checks the rack hand's knuckles are over the slide's top and all four fingers down its right side. The new magazine and rack hands were added to the "builds every posed hand" check.
- On GitHub's runner, the first Test Run failed. "builds every posed hand" took 6.6 s with the two extra hands, over vitest's default 5 s limit. That test and the hand-worker test (4.7 s there) now have a 20 s limit.
- Every phase was rendered with the game's own `Weapon` code, empty and tactical, and compared with the video's stills. The rifle's reload was rendered too, to check it still works with the shared code.

**Not done:** see §7 item 33.

Files: `src/game/Weapon.ts`, `src/game/handPoses.ts`, `src/game/gunShapes.ts`, `tests/hands.test.ts` (new test, two time limits), `dustline.md` (§6 file map, §7 items 26, 28 and 33, the `feat/lean-wall-pullback` status, this entry).
### 2026-12-09 · `feat/grenade-throw-animation`
**Status:** merged into `dev` (PR #55).

The owner asked for the long throw to look like a reference video (a first-person shooter, 0:20–0:23), paying close attention to how the hands hold the grenade and how they move. The animation is our own: keyframes for our hands and our M67, matched to what the video shows. No footage, models or sounds from it are used.

**The reference.** Only that clip (0:18–0:25) was downloaded, with `yt-dlp` installed in a temporary folder (not in the project), and read frame by frame (20 fps through the throw, close-ups of the hold, the cocked arm and the release):
- *Hold:* the right fist low on the right, seen from the back of the hand, the forearm coming up from the bottom right corner, the fuze sticking out of the top of the fist between the thumb and the index finger and tipped in towards the middle of the screen. The left hand rests low on the left.
- *Pin:* the right hand brings the grenade in low, the left index finger hooks the ring and pulls it away.
- *Long throw:* the right hand drops out of sight, swings out to the side and comes up cocked high on the right (the arm out sideways, the palm down, the fuze pointing in), while the open left hand reaches out towards the target. Then the left arm drops, the right arm comes over the top, lets go high and forward with the palm towards the target and the fingers opening, and follows through down and away.

**What changed (first person only):**

| | Before | Now |
|---|---|---|
| Hold | the palm side towards you, the fuze straight up, the hand close in | the back of the fist towards you, the forearm from the bottom right corner, the fuze tipped up and in |
| Grip | the fuze out of the thumb side of the fist | the grenade turned 40° in the fist (`GRIP_TILT`), so the fuze comes out between the thumb and the index finger, leaning towards the fingers. The hand's shape is unchanged (its fingers close round a ball), and the lever stays under the palm |
| Left hand | only during the pin pull, coming in from off screen | rests low on the left with the grenade up and reaches over from there |
| Long throw, held ready | the hand drawn back beside the head | the hand drops away and swings up cocked high on the right, the arm out sideways, while the open left hand reaches out low and left of the aim (a new open-hand pose, `grenadeReach`) |
| Long throw | a swing over the shoulder, let go in front of the face | back behind the head, over the top, let go high on the right with the palm towards the target, then down in front and away. The left arm drops as the throw starts |
| Short throw (lob) | — | unchanged, apart from the new hold and pin pull it starts from |

- **Timing is unchanged:** the pin takes 0.5 s and the throw 0.45 s, and the grenade still leaves the hand 42% of the way through. So nothing about when a grenade flies changes. The release point is now higher and further right (about 18 cm right and 15 cm up of the eye, was 5 cm and 3 cm). The server takes any hand position within 1 m of the eye, so throws still start from the hand.
- **The ready stage now has a progress:** `Engine.nadeProgress` reports 0–1 over `READY_TIME` (0.35 s, `grenadeView.ts`) while the throw is held ready, so the hands can settle into the long throw's stance. They then stay there. Before, it was always 0.
- **A throw starts from wherever the hands are.** A quick tap throws as soon as the pin is out, before the stance has settled. So the view keeps where the hands were as the throw started and blends into the throw over its first 15% (`THROW_BLEND`).
- **How the poses were made:** each key was worked out from where the hand should be on screen, which way its forearm runs and which way the fuze (or the back of the left hand) points. A small solver turned that into the rotation, so each forearm lines up with its hand (with up to about 20° of wrist bend). Several candidate holds were rendered side by side, and the one closest to the reference was kept.

Files: `src/game/grenadeView.ts` (the poses, the grip turn, the left hand's rest, reach and drop, the throw's blend-in), `src/game/handPoses.ts` (the `grenadeReach` pose, after `grenadeLeft`), `src/game/Engine.ts` (the ready stage's progress), `tests/hands.test.ts` (builds `grenadeReach` too), `README.md` (How to play), `dustline.md` (§6 `grenadeView.ts` and `handPoses.ts`, §7 item 32, this entry).

*Verification:* `npm run build` (type-check and production build) passes on Node 22.23.2, and the unit tests (`npm test`) pass: 257 of 257 in 14 files. The first-person view was rendered in headless Chrome through the real `Weapon` class (its camera, lights and materials, with an environment map like the game's), frame by frame through both throws, before and after, and a quick-tap throw. Not play-tested by hand.

### 2026-12-09 · `fix/swap-weapon-damage`
**Status:** merged into `dev` (PR #54).

The owner asked to swap the two guns' damage ("regarding the damage can you please inverse ?"), after seeing the table of the swapped values first.

| | Before | Now |
|---|---|---|
| M4 Carbine, body / headshot | 25 / 50 | **30 / 60** |
| M9 Pistol, body / headshot | 30 / 60 | **25 / 50** |

- **Hits to kill (100 HP) don't change:** both guns still need 4 body hits or 2 headshots. Rifle: 3 × 30 = 90, so it takes a fourth. Pistol: 4 × 25 = 100.
- **Damage per second:** rifle about 300 (was 250), pistol at most 125 (was 150). The rifle is now about 2.4 times the pistol (was 1.7). That makes the bots' switch to the pistol mid-fight (§4) a bigger step down. Bots use the same numbers as players.
- Only `RIFLE.damage` and `PISTOL.damage` changed (`shared/constants.ts`); the server works out every hit from them, and the unit tests compute their expectations from them too.

Files: `shared/constants.ts`, `README.md` (Gameplay), `dustline.md` (§4 Bots pistol line, §5 weapon rows, this entry).

*Verification:* `npm run build` (type-check and production build) passes on Node 22.23.2, and the unit tests (`npm test`) pass: 257 of 257 in 14 files. Not play-tested by hand.

### 2026-12-09 · `dev` → `main` (release)
**Status:** merged into `main` (PR #52, merge commit `fa26b0c`).

The owner asked to merge `dev` into `main`, check that the two are the same, pull both, and delete every branch but `dev` and `main`.
- **Release:** PR #52 could not merge at first. The `require-test-run` ruleset wants the head branch up to date with its base, and `dev` lacked `main`'s four earlier release merge commits (PRs #17, #19, #26 and #39), which change no files. PR #53 (`chore/sync-main`) merged `main` into `dev` without changing any file, and then PR #52 merged.
- **Same commit:** `dev` was then fast-forwarded to `main`'s merge commit, which had passed Test Run. Both pointed at `fa26b0c`, with identical trees, so the next release needs no sync PR.
- **Branches:** every other branch, 32 on GitHub and 16 local, had been merged into `dev`, and all were deleted. `perf/review-fixes` stayed locally, checked out in another worktree.
- This entry was added with the next change, as the release changed no files.

### 2026-12-09 · `perf/review-fixes`
**Status:** merged into `dev` (PR #51), after the required Test Run check passed.

The owner asked for a code review focused on speed:

> [Code Review] - please use the skill /code-review but i would like to focus on perfromance and optimization without changing the graphics.

It found 13 issues. The owner then asked:

> ok i would like for you fix all of the findings, and also after the fixes please check if the text cases need updating.

Before the fixes, the owner was told that two of them change what you hear and see: the gunfire fix (heavy fire sounds a little different) and the bot fix (bots aim 5 cm higher, as first intended). The owner said to fix them all.

**1. Heavy gunfire is lighter on the audio thread (`Audio.ts`, `Engine.ts`)**
- **The problem:** each placed sound gets its own panner, and every one closer than 40 m used HRTF, which convolves on every audio block. Another soldier's shot played 1–2 distance layers plus up to 6 echoes × 2 layers, each about a second long. One rifle on full auto 20 m away could keep 100–140 HRTF voices going, and several could make the audio crackle.
- **The fix:**
  - **Echoes are panned the cheap way** (equal power). An echo comes off a wall from all over, so HRTF adds little to it.
  - **Another soldier's shot keeps its 3 strongest echoes** (was 6). Your own shot and blasts keep 6.
  - **Under heavy fire:** once 48 echoes are playing, another soldier's new shot adds none (the ones already ringing fill in). Once 24 HRTF sounds are playing, further sounds use equal-power panning until some end. Your own shot's echoes and a blast's are never dropped.
- **What you hear differently:** echoes lose HRTF's cues for height and front and back; other soldiers' shots have up to 3 echoes, not 6; in a big firefight, some new echoes are left out. A single shot heard on its own is otherwise unchanged.

**2. The sounds are kept for the next match (`Audio.ts`)**
- **The problem:** each match makes a new `GameAudio`. Its first sounds waited for the synth worker again (about half a second of silence), and all 54 recordings were fetched and decoded again.
- **The fix:** the synthesized sounds and each decoded recording are kept, by sample rate, for as long as the page is open. An AudioBuffer can be played by any audio context, so the next match starts with them. A recording that fails is dropped from the cache, so the next match tries it again. One still decoding when its match ends is started again.
- *Measured in the built game:* the second match in a page asked for 0 sound files and started no synth worker (before: 54 files and a worker).

**3. A recording's level is set as it plays (`Audio.ts`)**
- **The problem:** each recording's gain trim (`SOUND_GAINS`) was written into its samples, one by one, on the main thread, as it loaded.
- **The fix:** the trim goes into the gain node when the sound plays. It sounds the same. It also had to change for the cache: a cached recording would otherwise be trimmed again each match.

**4. A wall is checked once per sound (`Audio.ts`)**
- **The problem:** another soldier's shot in the 8–75 m crossfade, and a blast, checked the line to you for walls once per layer.
- **The fix:** `shot()` and `explosion()` check once and pass the answer to every layer.

**5. Echoes stop looking once they have enough (`reflections.ts`)**
- **The problem:** every face that could reflect a sound had two 59-box visibility checks, before the list was sorted and cut to 6.
- **The fix:** the faces are ranked first (the rank doesn't depend on visibility), then checked strongest first, stopping at the number wanted. It gives exactly the same echoes in the same order: checked against the old version on 12,000 random pairs of points on the real map, for 6, 3 and 1 echoes.
- *Measured:* about 8.6 → 7.7 µs a call for 6 echoes, and 4.8 µs for 3.

**6. The blast's light is the muzzle flash's light (`muzzleFlash.ts`, `Effects.ts`, `Engine.ts`)**
- **The problem:** the grenade blast had its own point light, always in the scene (dark between blasts, so the first blast didn't recompile shaders). Every lit pixel of the level worked out one more point light, every frame, for a light lit 0.28 s per blast.
- **The fix:** `MuzzleLight`, already always there for the shots' flash, now also makes the blast's flash (`blast()`). For a blast it takes the blast's colour, range (30 m), falloff and brightness, with its shadow turned off (`shadow.intensity` 0, a uniform, so no shader changes). Then it goes back to being a shot's light. The level's shaders now light one point light instead of two.
- **What you see differently:** only when a shot and a blast are lit at the same moment. Before, both lit the scene; now the light shows the one that is brighter where you stand. A blast on its own and a shot on its own look the same as before.

**7. Particles rest when there are none (`Effects.ts`)**
- **The problem:** the five particle pools (2,100 particles) were stepped and all sent to the GPU every frame, about 67 KB a frame, even with none alive. The colours were sent every frame, though they only change when a particle is made.
- **The fix:** with none alive, a pool does nothing and isn't drawn. When some are alive, only the slots used so far are stepped and sent. Colours are sent only after new particles. The draw is still made with nothing in it, so its shader still compiles with the rest at load.

**8. Bots aim mid-chest again (`server/bot.ts`, `server/hardBot.ts`)**
- **The problem:** an Easy or Medium bot meant to aim 5 cm above the chest point (1.25 m on a standing soldier), unless only the head showed. It told the two apart by comparing two different arrays, which never matched, so it aimed at 1.20 m.
- **The fix:** `sightOf` takes the chest it is asked about and returns that same array when the chest is in sight. Target picking passes its chest too, which saves working it out twice. Hard bots' engage step is unchanged.

**9. The gun view makes less garbage (`Weapon.ts`)**
- **The problem:** the spring that carries a gun's weight built three small arrays on each of its sub-steps, every frame, for the whole match. The old magazine's flight did its matrix work and made new objects every frame, even with no magazine in the air.
- **The fix:** the spring's two updates are written out. It skips its steps when it is exactly at rest with nothing kicking it, and it settles onto its keys once within a thousandth of a millimetre. The magazine's flight returns at once when nothing is flying, and it uses kept objects.
- *Checked:* reloads rendered with the old and new code (both guns, from empty, and the rifle's tactical) are pixel for pixel the same at every moment, except one pixel off by one level once the rifle has settled (the snap onto its keys).

**10. Grenade flight makes no garbage (`shared/grenade.ts`)**
- **The problem:** each step built two arrays per box per sub-step, and another per sub-step: up to about 56,000 a second per grenade, on the server and in every client.
- **The fix:** the same comparisons on plain numbers, and kept objects for the move and the hit. The arithmetic is the same, so the flight is the same to the last bit: checked against the old version over 1,500 random throws (290,000 steps). It is also about 27% faster.

**11. The boot's sole builds faster (`boot.ts`)**
- **The problem:** the sole's shape made a new ellipsoid (and three arrays) each time it was measured, tens of thousands of times per build.
- **The fix:** it is made once.

**12. Hands arrive from the worker one by one (`handPoses.ts`, `handWorker.ts`)**
- **The problem:** the worker sent every hand and the boot in one message, about 2.8 s after the page loaded. A match started before then built them all again on the main thread, freezing for seconds, and threw away what the worker had done.
- **The fix:** the worker sends each hand as soon as it is built (the first-person ones first), then the boot. A match that starts early builds only what is still missing.
- *Measured in the built game:* the first hand arrives 0.4 s after the page loads, the last at 2.8 s.

**13. A comment back in its place (`Hud.tsx`)**
- `FrameCounters`' description had ended up above `GrenadeIcon`.

**The tests.** No existing test needed changing: all 243 passed after the fixes. Fourteen tests were added for what changed:
- `server-game.test.ts`: a bot aims 5 cm over the chest point at a soldier in plain sight, standing and crouched. It fails on the old code (1.20 m) and passes now.
- `reflections.test.ts`: a strong face hidden behind a box makes room for a weaker one; asking for fewer echoes gives the start of the full list, in order.
- `grenade.test.ts`: two fixed throws on the real map come to rest on pinned spots, to the last bit (the values the old step gives too). One bounces off a box.
- `muzzle-light.test.ts` (new): one point light; a blast's colour, range, falloff, shadow and 0.28 s fade; back to a shot's light after it; with both lit, the one brighter where you stand; a warm-up neither broken by a blast nor started during one.
- `particles.test.ts` (new): nothing done or drawn before the first particle; only the slots in use sent; colours only after an emit; one last send of zeros when all are gone, then nothing; a particle moves and fades as before. `Particles` is now exported for these.
- `hands.test.ts`: the worker's messages: one per hand, the first-person ones before the soldiers', the boot last, each handing over only its own buffers.

Files: `src/game/Audio.ts`, `src/game/reflections.ts`, `src/game/muzzleFlash.ts`, `src/game/Effects.ts`, `src/game/Engine.ts`, `src/game/Weapon.ts`, `src/game/boot.ts`, `src/game/handPoses.ts`, `src/game/handWorker.ts`, `src/components/Hud.tsx`, `shared/grenade.ts`, `server/bot.ts`, `server/hardBot.ts`, `tests/server-game.test.ts`, `tests/reflections.test.ts`, `tests/grenade.test.ts`, `tests/hands.test.ts`, `tests/muzzle-light.test.ts` (new), `tests/particles.test.ts` (new), `dustline.md` (§6 file map, §7 items 23, 26 and 31, this entry).

*Verification:*
- `npm test`: 257 tests pass (243 before). `npx tsc --noEmit` and `npm run build` pass.
- **The built game against the real server, old and new side by side** (headless Chrome, Apple M4 Pro, ANGLE on Metal), drawing a grenade, two throws and two blasts, a quick throw and rifle fire:
  - both compile the same 43 shaders at load and none during play, with no slow frames and no errors;
  - the level now has one point light where it had two;
  - the blasts' smoke, dust and fireball show as before.
- **The equivalence checks above:** reflections (12,000 cases), grenade flight (290,000 steps) and the gun view during reloads (pixel comparison).
- **Not play-tested by hand.** The gunfire change was not listened to, and the frame-time gains were not measured.

### 2026-12-09 · `feat/sound-overhaul`
**Status:** merged into `dev` (PR #50), after the required Test Run check passed. The owner listened before it was committed.

The owner asked:

> [Sounds] - the sounds honestly are not good. I would like a complete overhaul for this. Use more realistic sounds. Please do a little reseaarch before actually starting the implementation.

**The research**
- **Big shooters record their guns.** Infinity Ward took each gun for Modern Warfare (2019) to a desert, with 90 microphones.
- **A shot is layered, and its version changes with distance.** The layers are the mechanism, the crack, the body, the low boom and the tail. Separate close, mid and far versions are crossfaded as the listener moves away.
- **Echoes are placed in the world.** Modern Warfare traces rays into the level and plays reflections where they land, with different sets in town and in the open.
- **Dustline built every sound from noise bursts and sine tones** (`audioSynth.ts`). That is why they sounded synthetic.
- **Free recordings:** the one large free library of real guns is The Free Firearm Sound Library, from a 2014 Kickstarter by Ben Jaszczak (Still North Media), released under CC0. It has the guns recorded from several microphone positions, and every mechanical action as its own track. The repository is public, so only CC0-style licenses are safe; the Sonniss GDC bundles, for example, don't allow passing the files on.
- **Where to get it:** OpenGameArt and BigSoundBank refuse automated downloads. A full CC0 mirror on GitHub ([buddingmonkey/FreeFirearmsSFXLibrary](https://github.com/buddingmonkey/FreeFirearmsSFXLibrary)) let the tracks be fetched directly.
- The owner chose recordings over better synthesis, and to listen before anything is committed.

**1. Real recordings of both guns (`public/sounds/`, `tools/sounds/`)**
- **Which guns:** the AR-15 / M4 (5.56) for the rifle and the Walther PPQ (9 mm) for the pistol, from the library's master tracks.
- **Which sounds now come from them:**

  | In the game | Rifle (AR-15) | Pistol (Walther PPQ) |
  |---|---|---|
  | Your own shot (`gunshotOwn`, new) | microphones behind the shooter, 5 takes | behind the shooter, 6 takes |
  | Another soldier close by (`gunshot`) | near microphones, one at a time, 5 takes | near, 6 takes |
  | Mid distance (`gunshotMid`, new) | mid distance, 4 takes | mid distance, 4 takes |
  | Far (`gunshotFar`) | far, 4 takes | far, 4 takes |
  | Magazine out, magazine in | detach empty and loaded; insert loaded | detach; insert loaded (2 takes) |
  | Charging handle, bolt home | handle pulled back; bolt dropped (3 takes) | slide pulled back; released or dropped |
  | Dry fire | AR-15 dry fire | PPQ dry fire (`pistolDry`, new) |

  That is 18 sounds and 54 files, 546 KB in all (AAC in `.m4a`, mono, 96 kb/s).
- **How the takes were chosen:**
  - Every take was measured: clipping, the noise before it, how long it rings, and how alike its two microphones are.
  - The "near" pairs are two spaced microphones whose signals cancel when mixed, so each take uses one microphone.
  - One noisy pistol mid-distance file was left out.
  - Peak levels sit exactly at full scale, so a few samples per take read as clipped. No take is audibly clipped.
- **The build tool (`tools/sounds/build.ts`, `tools/sounds/recipe.json`):**
  - `--scan` lists every file in a downloads folder, with where each shot or click in it starts.
  - The build cuts each take as the recipe says: start, length, channel, a high-pass under 30 Hz, fades.
  - It runs a look-ahead limiter (`limits`), levels each take to the synthesized sounds' peak, and encodes it.
  - It writes `src/game/soundFiles.ts` (which sounds have recordings and how many, their gain trims and their sync points) and `public/sounds/CREDITS.md` (each source, its license and the files used).
  - It needs ffmpeg. The downloads themselves (311 MB) are not in the repository: the recipe names the files to fetch from the mirror again.
- **Loudness:**
  - A real gunshot is a needle-sharp spike with little behind it. Levelled to the same peak, the recordings came out 12–15 dB quieter than the dense synthesized shots.
  - The limiter takes 16 dB off the close shots' spikes (10 dB mid, 6 dB far). Gain trims (`SOUND_GAINS`, applied as the files are decoded) make up most of the rest.
  - The engine's limiter takes 2 ms to act, so a soft clipper now follows it, rounding anything over 0.8 off towards 1 rather than letting the speakers clip it hard.
  - Measured on the master bus, averaged over four shots, with audio at 48 kHz:

  | | Synthesized | Recorded |
  |---|---|---|
  | Your rifle shot | -6.2 dB | -8.2 dB |
  | Your pistol shot | -10.5 dB | -12.5 dB |
  | An enemy rifle 6 m away | -5.9 dB | -10.7 dB |
  | 25 m away | -19.6 dB | -21.9 dB |
  | 60 m away | -37.5 dB | -37.4 dB |
  | Rifle reload | -20.7 dB | -20.4 dB |
  | Pistol dry fire | -28.8 dB | -30.4 dB |

  (Loudest 100 ms. The shots are left about 2 dB under the old ones on purpose: a real shot's sharp start sounds punchier at the same level, and the synthesized ones were dense to the point of fatigue. The balance is for the owner's ears.)

**2. Echoes off the level (`reflections.ts`, new)**
- A gunshot or a blast, yours or another soldier's, now slaps back off each wall, container and crate that can reflect it to you.
- **How:** the first-order reflections are found exactly with the image-source method. The source is mirrored in each upright face; the line from you to its mirror image crosses the face at the reflection point. The echo is heard if that point is on the face and nothing blocks either leg of its path.
- Each echo plays from its point on the face, late by the extra length of its path. Its loudness and air absorption are worked out over the whole path.
- **By surface:** containers send back the most and brightest, concrete and walls nearly as much, crates a dull knock, sandbags almost nothing. Small faces send back less.
- At most 6 echoes per sound, none over 140 m of path, none within 1.5 m of the sound itself (they would merge with it).
- A blast's echoes are traced from a metre up (its fireball), not from the grenade on the ground, where low cover hid every wall.
- **Measured in the browser:**
  - in a corner, two slaps 12 ms after your shot (walls 2 m away);
  - beside a container, a slap at 8 ms;
  - in the open, the compound wall answers at 34 ms and the side perimeter walls at about 175 ms;
  - a grenade 8 m away in the open: the blast at 21 ms and an echo at 28 ms.
- The convolution reverb stays as the diffuse tail behind them.

**3. The mix (`Audio.ts`)**
- **Three distance layers:** close, mid and far, crossfaded at equal power (`distanceMix`): the close recording alone within 8 m, the mid one by 28 m, the far one past 75 m. It was two layers before.
- **Your own shot** is the recording from behind the gun, which has the gun's action in it. The synthesized action layer is added only while the synthesized shot plays.
- **The pistol's own magazine and trigger sounds:** `pistolMagRelease`, `pistolMagIn`, `pistolDry`. `dryFire` takes the weapon.
- **A magazine going in is timed by its seating click.** That is at `MAG_SEAT` (0.06 s) into a synthesized one, and wherever the recording has it in a recorded one (`SOUND_LEADS`: 0.32 s for the rifle, 0.12 s for the pistol).
- **Loading:**
  - The recordings load once the synthesized bank is ready.
  - Each sound keeps its synthesized version until all its recordings decode, and for good if any fails (an old browser, a missing file).
  - Everything without a recording stays synthesized: bullet cracks, ricochets, impacts, footsteps, body hits, casings, the grenade, wind and the HUD ticks.
- **Server:** the game server sends `.m4a` files as `audio/mp4` (`server/index.ts`).

*Verification:*
- **Tests:** `npm test` (243 tests, 12 of them new) and `npm run build` pass.
  - New `tests/reflections.test.ts`: the slap off a wall beside you from the right point and delay; equal angles; no echo from behind a face, past its edge, or around a blocking box; soft faces quieter and duller; strongest first; sensible numbers on the real map.
  - New `tests/sound-files.test.ts`: every recorded sound replaces a list in the synthesized bank; every listed file is there, and nothing else, within 2 MB; the list matches the recipe; every recording is CC0 and credited; `distanceMix` keeps equal power and moves only one way.
- **Headless Chrome, built game on the real server, a match against an easy bot:**
  - all 54 files decode;
  - 5 rifle shots start 30 recorded sounds (each shot and its echoes);
  - 3 pistol shots start 15;
  - both reloads play their recorded magazine sounds;
  - no errors.
  - Headless Chrome has no sound card and runs its audio at 16 kHz, which cuts off the recordings' highs, so the measurements force 48 kHz, as a real sound card runs.
- Not listened to: the owner listens before it is committed.

Files:
- New: `src/game/reflections.ts`, `src/game/soundFiles.ts`, `tools/sounds/build.ts`, `tools/sounds/recipe.json`, `public/sounds/` (54 `.m4a` files and `CREDITS.md`), `tests/reflections.test.ts`, `tests/sound-files.test.ts`.
- Changed: `src/game/Audio.ts`, `src/game/audioSynth.ts`, `src/game/Engine.ts`, `server/index.ts`, `tsconfig.json` (type-checks `tools/`), `README.md`, `dustline.md` (§2 assets, §3, §6 file map, §7 item 30, this entry).

### 2026-12-09 · `feat/pistol-detail`
**Status:** merged into `dev` (PR #49), after the required Test Run check passed.

After the pistol was rebuilt to the UDP Compact's proportions (`feat/pistol-model`), the owner wrote:

> the pistol looks good, but i need more detail added to it. I would like for it to match the rifle.

*How the request was read:* the rifle is built from many small parts: a rail, pins through the receiver, turned parts, slots cut through, a bolt seen in its port, and five materials. The pistol had far fewer. The aim is the same level of detail, following the reference renders. Its shape and colours stay as they were, since the owner said it looks good. A tan frame like the rifle's furniture would be a one-line change if wanted.

**The slide (`Weapon.ts`)**
- **Ejection port:** cut through on the right and across the top to the middle, no longer a dark inset. The barrel's hood shows in it, flush under the slide's top, and it is dark inside. When the slide locks back, the hood's tilt shows through the port.
- **Its body** is now three lengths: in front of the port, the port's own, and behind it, with thin pieces rounding the nose and the back face.
- **Back face:** the hammer's channel and the firing pin.
- **Front:** a dark ring round the barrel, and the guide rod's hole.
- **Smaller parts:** the front post sits on a dovetail base, and the extractor has its pin.

**The barrel:** the threaded tip is a turned part with a chamfered crown and a real bore, dark deep inside.

**The frame**
- **Guide rod** under the barrel, fixed to the frame. It shows in front of the slide when the slide is back.
- **Four pins** through the frame: the trigger's, one behind it, the hammer's and the slide stop's.
- **Paddle magazine release** at the back of the trigger guard, on both sides.
- **Ridges** on the slide stop's and the control lever's thumb pieces.
- **A red dot** by the control lever: ready to fire.
- **Back strap checkering:** 13 rows of five small pyramids, square to the strap, from under the swell to near the foot.

**The hammer:** a pivot boss, and grooves across the back of its spur.

**The magazine**
- **Feed lips**, and a top round: a brass case with a copper bullet, pointing forward.
- **Witness holes** down its back.
- **Drops:** a magazine dropped in a reload from empty has no round on top; one dropped with rounds left keeps it.
- **On the ground:** the world's dropped pistol magazine (`debris.ts`) now has the new magazine's shape.

**A shading fix found on the way (`gunParts.ts`)**
- **The problem:** the slide's chamfers meet its sides at 39°. The default crease of 40° smoothed that edge, and did so unevenly from one end of each length to the other. With the slide in one piece this barely showed. Split at the port, each length shaded differently and the port's showed as a lighter band.
- **The fix:** extrusions can now be given their own crease. The slide's is 31.5°, so its chamfer edges are crisp, as on the reference.

**Materials (`viewParts.ts`, `Weapon.ts`):** brass and copper for the round, made like the steel (same surface maps), so they share its shader. The red dot shares the sight dots' shader.

*Checked:*
- Renders of both sides, the front and the back, close up.
- The slide locked back: the hood and guide rod show.
- The reload from empty and with rounds left, at the drop and with the new magazine in the hand.
- The hip view in the built game.

Files: `src/game/Weapon.ts`, `src/game/gunParts.ts`, `src/game/viewParts.ts`, `src/game/debris.ts`, `dustline.md` (§6 file map, §7 item 29, this entry).

*Verification:*
- `npm test`: 231 tests pass. `npx tsc --noEmit` and `npm run build` pass.
- In the built game against the real server with 1 easy bot:
  - the rifle is reloaded from empty (0 / 120 to 30 / 90) and with rounds left (to 31 / 85);
  - the pistol is emptied and reloaded from empty (0 / 48 to 12 / 36), then with rounds left (to 13 / 32);
  - no console errors;
  - no slow frames and no new shaders from spawn to the end (43 programs at the start and at the end).
- Not play-tested by hand.

### 2026-12-09 · `feat/pistol-model`
**Status:** merged into `dev` (PR #48), after the required Test Run check passed.

After the pistol's reload was redone (`feat/pistol-reload`), the owner wrote:

> i really don't like how the pistol looks. It seems very stubby.
> modifiy the pistol to look more like the UDP Compact, to have the same proportions
> include the slider action

A first, shorter version was shown. The owner answered:

> the pistol grip looks very weird and the proportions look very weird. check this link for how it should look: https://www.artstation.com/artwork/oJyoRB

The owner then sent three renders from that page, and later a side view of the pistol "to help with proportions".

*How the request was read:*
- "UDP Compact" is the pistol in the reference video the reloads follow, and in the owner's renders. The aim is its proportions and its working slide. Its model and textures weren't copied: our parts are still built from our own boxes and outlines, and the reference was only measured.
- **"Slider action"** means the slide working as it should:
  - it goes all the way back with each shot and comes home, rather than jumping part of the way;
  - the barrel unlocks;
  - the hammer is rocked back;
  - it stays locked back on an empty magazine.

**What looked wrong:**
- **The grip.** The old grip was 6.5 cm from front to back, against about 4.8 cm on the reference. Its foot was 2.4 cm further back, well behind the slide. With its long upswept beavertail, it looked like a block hung under the gun.
- **The front.** The trigger guard was deeper and the trigger sat at its back. The dust cover under the slide was thinner and stopped short of the nose.
- **The slide.** It was a little too tall, with the bore set low in it.

**How it was measured:** the frame outline was traced from the owner's side view, scaled so the slide keeps its 17.2 cm. Our model was then rendered from the same side and laid over that image. The slide, dust cover, trigger guard, grip, tang and the notch at the foot now sit on the reference's outline. The renders taken at an angle were used for the details the side view can't show.

**The new model (`Weapon.ts`, `gunShapes.ts`)**
- **Slide:** 17.2 cm long, 2.6 cm tall to the top of its flat, 2.7 cm wide. It has wide chamfers along its top and eight deep serrations at the back. The ejection port and extractor are on the right. The rear sight has a long base, with its two white dots on the ears.
- **Barrel:** the bore sits high in the slide. A threaded muzzle sticks 1.6 cm out of the nose: the side view shows about 2 cm and the angled render about 1.2 cm, so this is between the two.
- **Frame:**
  - The dust cover is 1.5 cm deep and flush with the slide's nose, with a groove along each side and four cross slots under it.
  - The trigger guard is squared off and raked at the front, and is 2.4 cm deep inside.
  - The trigger sits in the middle of the guard, curved, its tip forward.
  - Two levers on the left: the slide stop over the trigger, and a control lever at the back.
- **Grip:**
  - 4.8 cm from front to back and raked about 16°, under the slide's rear.
  - A short tang over the web of the hand, and a swell in the back strap.
  - Stippled side panels shaped like the reference's, and a checkered strip down the back strap.
  - At the foot, a notch either side shows the magazine. The magazine's base plate is the bottom of the grip, with a lip proud at the front.
- **Hammer:** behind the slide. The slide rocks it back as it recoils.
- **Overall:** 18.3 cm long without the threaded muzzle (19.9 cm with it) and 13.2 cm tall: 1.39 times as long as tall, as on the side view (1.38).

**The hands (`handPoses.ts`)**
- Both hands sit 1.4 cm further forward and 6 mm lower, to follow the grip.
- The trigger finger's target moved forward with the trigger.
- Both thumbs sit higher along the frame, above the guard: the right one over the slide stop, the left one under it.
- The frame the hands are fitted to now starts at the back of the trigger guard (it started 8.5 mm further back), so the fingers close on the front strap.

**The slide action (`Weapon.ts`)**
- **Each shot:** the slide runs its full 42 mm travel and comes home over 90 ms: back in the first 30 %, then home more slowly. Before, it jumped 24 mm back and eased home with the gun's kick. The pistol fires at most every 0.2 s, so each cycle finishes before the next shot. The rifle's bolt is unchanged.
- **The barrel unlocks:** it rides back with the slide for its first 3 mm, then tips its breech down (2°) about the slide's nose.
- **The hammer** is rocked back over the slide's first 18 mm and comes down again as the slide closes.
- **Locked back:** with the magazine empty, the slide stays locked back and the slide stop's thumb piece rises.

**The reload**
- **Magazine phase:** the gun keys are re-aimed. The gun is held 8–10 cm further out, with the muzzle across the view and the top of the slide turned towards you. It now sits at the size and angle of the reference's at the same moments.
- **Magazine and left hand:** the magazine follows the new grip, and the left hand's palm meets its base plate where it now is.
- The moves, timing and sounds are unchanged.

*Checked:*
- Our side view was laid over the owner's side view. Views at the angle of the owner's render were set beside it.
- The hands were rendered from both sides and from the front, against the pistol on `dev`.
- The reload from empty was rendered at 12 moments.
- A shot's slide cycle was rendered at 240 frames a second, and the slide locked back on empty from both sides.
- The hip view was checked in the built game.

Files: `src/game/Weapon.ts`, `src/game/gunShapes.ts`, `src/game/handPoses.ts`, `dustline.md` (§6 file map, §7 item 29, this entry).

*Verification:*
- `npm test`: 231 tests pass. `npx tsc --noEmit` and `npm run build` pass.
- In the built game against the real server with 1 easy bot:
  - the rifle is reloaded from empty (0 / 120 to 30 / 90) and with rounds left (to 31 / 85);
  - the pistol is emptied and reloaded from empty (0 / 48 to 12 / 36), then with rounds left (to 13 / 32);
  - no console errors;
  - no slow frames and no new shaders from spawn to the end (43 programs at the start and at the end).
- Not play-tested by hand.

### 2026-12-09 · `feat/pistol-reload`
**Status:** merged into `dev` (PR #47), after the required Test Run check passed.

After the rifle's reload (`feat/rifle-reload`), the owner asked:

> love it. i would for the piston to get the same treatment.

*How the request was read:*
- "Piston" means the pistol.
- "The same treatment" means what the rifle got:
  - the gun turns in the right hand at the wrist and has weight;
  - the old magazine falls free;
  - the moves follow the same video, here its compact pistol's reload.
- As before, only the feel and the order of the moves are recreated. Nothing was copied from the other game.

**The video's pistol reload from empty (about 2.3 s):**
- The left hand lets go. The wrist turns the pistol muzzle up and left and cants it over to the right, its side to you, so the grip points down and left. The thumb drops the magazine.
- The wrist cants it a little further and raises it, so the grip's well faces the left hand. The hand brings a new magazine up from below and pushes it in.
- The wrist rolls the gun back, muzzle still up and left, its top towards you. The hand grips the locked-back slide over the top, pulls it and lets go.

**The pistol's new reload (`Weapon.ts`)**
- **The moves follow the video.** The pistol had two fixed poses before. It now has gun keys:
  - turned muzzle up and left, canted over, as the magazine drops;
  - canted further and raised while the new magazine goes in, and pushed up a little as it seats;
  - from empty, rolled back with its top towards you for the slide;
  - back to rest.
  - The poses were solved from the muzzle and top directions seen in the video. The left hand's path and its timing are the same as before, so the sounds still match.
- **Turned at the wrist** (`pivot`), as the rifle is.
- **The right forearm stays put** (`RightArm`). It used to be part of the gun's mesh, so turning the gun at the wrist swung the whole sleeve across the screen. It is now its own forearm from the right wrist. It takes 30 % of the reload's turn, and the hand turns the rest at the wrist. At rest it lies exactly where it did. The rifle keeps its forearm in its mesh.
- **The left forearm runs down to the elbow** while the hand pushes the magazine in. Before, it stuck out sideways across the view.
- **The gun has weight** (`Heft`): the same spring as the rifle's, slightly faster for the lighter gun (3.6 Hz, damping 0.55). The magazine seating and the slide slamming home kick it.
- **The old magazine falls free** out of the grip, followed in the space the gun is held in, as the rifle's is.
- **With rounds left:** the same magazine change, worked out from the plan as before. The gun stays turned until the end, then turns back.
- **Unchanged:** the reload times (1.8 s from empty, 1.3 s with rounds left) and the sounds (`Audio.ts`).

*Checked against the video:* the render rig used for the rifle compared the video and the game side by side at 12 matching fractions of the reload, from empty and with rounds left.

Files: `src/game/Weapon.ts`, `dustline.md` (§6 file map, §7 items 27 and 28, this entry).

*Verification:*
- `npm test`: 231 tests pass. `npx tsc --noEmit` and `npm run build` pass.
- In the built game against the real server with 1 easy bot:
  - the rifle is reloaded from empty (0 / 120 to 30 / 90) and with rounds left;
  - then the pistol is emptied and reloaded from empty (0 / 48 to 12 / 36), then with rounds left (to 13 / 32);
  - no console errors;
  - no frame over 8 ms and no new shaders from spawn to the end (43 programs at the start and at the end).
- Not play-tested by hand.

### 2026-12-09 · `feat/rifle-reload`
**Status:** merged into `dev` (PR #46), after the required Test Run check passed.

The owner shared a video of reload animations from another game and asked whether the weapon animation could look like that. They then asked:

> yes install it, start with the rifle reload

After watching a first version, which slapped the bolt catch from empty, the owner added:

> Keep in mind that this is a tactical reload so there is a bullet in the chamber when this reload is done. If the gun is empty you still need to pull in order to chamber a round. I think i would focus more on the wrist action.

*How the request was read:*
- The owner wants the feel of that rifle reload in Dustline's own M4 and hands: its weight and the order of its moves. The other game's models and animation data weren't copied.
- The video was downloaded only to study its AR-pattern rifle's reload, frame by frame at 10 frames a second. It was downloaded with `yt-dlp`, newly installed with Homebrew.
- Its moves become the magazine change. From empty, the charging handle is then pulled to chamber a round. With rounds left, the reload ends once the magazine is seated.
- **"Wrist action"** means the gun turns in the right hand at the wrist, as in the video, where the grip barely moves. It no longer turns about the sight line and floats through the air.

**The video's magazine change (about 2.9 s):**
- The left hand lets go, and the gun rolls muzzle up and left while the trigger finger presses the magazine release.
- A flick of the wrist to the right throws the old magazine out to the left.
- The gun stays turned, muzzle up and the magazine well towards the hand, while the hand fetches a new magazine and pushes it in from the side.

**The rifle's new reload (`Weapon.ts`)**
- **The magazine change follows the video,** in the same proportions of the reload. The reload times don't change: 2.6 s from empty and 1.9 s with rounds left.
  - Before, the hand pulled the old magazine out by hand.
  - Now the old magazine is flicked out.
- **From empty, the charging handle:** once the magazine seats, the wrist rolls the gun the other way and brings it up and forward. The back of the receiver is in view. The hand reaches over, hooks the handle, pulls it back and lets go, and the bolt slams home.
  - The pull is the same as before, at the same times (0.78–0.86), so it still matches the sounds.
  - The gun is held farther forward than before, so the forearm covers less of the view.
- **With rounds left:** the same magazine change. Then the hand goes back to the handguard and the gun comes down.
- **Turned at the wrist** (`pivot`): the reload's turns happen about the right hand's wrist. The gun's keys hold the wrist's own small moves, and the rotation does the rest.
  - The cant is a roll of the wrist, and so are the flick and the turn for the charging handle.
- **The gun moves by keyframes** (`gunKeys`) instead of blending two fixed poses. Each gun's tactical reload is worked out from them, like the hand's path.
  - The cant's pose was solved from the muzzle and top directions measured off the video frame. Euler angles chosen by hand pitched the gun about its own length once it was turned.
- **The gun has weight** (`Heft`): a damped spring (3.2 Hz, damping 0.55) carries the gun after its keys. It is stepped finely, so it moves the same at any frame rate.
  - Each turn overshoots and settles, including the return at the end.
  - The magazine seating and the bolt slamming home kick it.
  - Switching guns mid-reload lets the gun swing back instead of jumping.
- **The left hand flows through its keys,** on a curve whose speed carries on through each key; a repeated key is still a stop. Before, it eased to a stop at every key.
- **The old magazine flies free.** It is followed in the space the gun is held in, so the gun turning on doesn't carry it along, and it tumbles as it falls away.
- **The vest pouch is placed by where it shows on screen** (`fromViewPoint`), below the view whatever way the gun is turned.

**The open hand (`handPoses.ts`)**
- A new pose, `rifleOpen`: the gripping left hand with its fingers nearly straight and a little spread and the thumb out, at the same wrist. The reload swaps to it as the hand lets go of the handguard and after it lets go of the charging handle.
- It is built in the background with the other hands, about 0.25 s more work there. Only one of the two shapes shows at a time, so the triangles drawn don't change.

**The sounds (`Audio.ts`)**
- **The rifle from empty:**
  - the release pressed as the magazine is flicked out (0.17);
  - the pouch (0.27);
  - the magazine seated (0.645);
  - the charging handle drawn back (0.8) and the bolt slamming home (0.88), as before.
- **The rifle with rounds left:** the release at 0.18 and the pouch at 0.3; the magazine in at 0.68 and the tap at 0.76, as before.
- **The pistol:** unchanged.

**The pistol** keeps its moves. Its two poses became gun keys with exactly the same timing, and it has no heft and no wrist pivot. Its reload from empty renders pixel for pixel the same as on `dev` at 8 moments. Its reload with rounds left differs only in its first 0.15 s: the opening turn is now stretched with its hand and ends about 30 ms later.

*Checked against the video:* a render rig (headless Chrome on the real GPU, Apple M4 Pro) drew the first-person view at any moment of a reload. The video and the game were compared side by side at 12 matching fractions of the reload, and the whole reload at 15 frames a second, from empty and with rounds left.

Files: `src/game/Weapon.ts`, `src/game/handPoses.ts`, `src/game/Audio.ts`, `dustline.md` (§6 file map, §7 items 26 and 27, this entry).

*Verification:*
- `npm test`: 231 tests pass. `npx tsc --noEmit` and `npm run build` pass.
- In the built game against the real server with 1 easy bot:
  - an empty magazine is reloaded, then one with rounds left, then the pistol;
  - the ammo goes 0 / 120 to 30 / 90;
  - no console errors;
  - no frame over 8 ms and no new shaders from spawn to the end (43 programs at the start and at the end).
- Not play-tested by hand.

### 2026-12-09 · `feat/realistic-hands-feet`
**Status:** merged into `dev` (PR #45), after the required Test Run check passed.

The owner asked:

> [Player Model] - Model the hands and the feet to look more realistic. The fingers especially seem weird and look like sausages and i would like for them to look more real. ame as in Call of Duty 4 for example.

**The problem:** every finger was a straight capsule of one thickness, set at fixed angles, so fingers looked like sausages and didn't follow what they held. The soldiers' hands and boots were simple blocks. This change models new hands and boots from scratch. They are original models, made in code; no assets were copied.

**1. A modeller for smooth organic shapes (`sdfMesh.ts`)**
- Shapes are described by signed distances: round cones, ellipsoids, rounded boxes and spheres, joined with smooth blends and cuts.
- `meshSdf` turns a shape into triangles (surface nets on a grid that skips empty blocks). It then moves each vertex onto the true surface, uses the surface's own normals, and fixes triangles folded in tight creases.
- `SdfScene` holds one base shape and groups blended into it (the palm and the fingers). It can be evaluated with only the shapes near a point, which keeps the glove's raised layers fast to build.
- Bug found and fixed while building it: the first round cone formula had a sign error at its far end, which showed as dark dashed seams across every finger joint. It now follows Inigo Quilez's published formula, and a test checks the surface is continuous.

**2. Anatomical hands (`hand.ts`)**
- A hand skeleton with adult proportions: metacarpals and three bones per finger, a thumb with its own base. Each finger tapers bone by bone, has knuckle swellings and a pad under each bone, and the palm has its heel, the pad under the knuckles and the web of the thumb. A flat open glove is tested to be a man's hand size: 10–16 cm across with the thumb out and 22–28 cm long, wrist included.
- **Poses are fitted to what the hand holds**, not typed in:
  - `curlFinger` and `curlThumb` search each finger's three bends for the ones that wrap a shape most snugly without passing into it. The search keeps the joints in their natural ranges and keeps the tip joint bent with the middle one, as real fingers are.
  - A pose can also name an aim point for a fingertip (the index on the trigger, the thumb over the grip).
  - Fingers spread less as they close.
  - `seat` slides the whole hand until the palm rests on the grip.
- **The glove** has three parts, each with its own material:
  - the glove itself;
  - a padded knuckle guard and finger pads (`gloveGuard`, a dark polymer);
  - seams and a cuff (`gloveTrim`, fabric).
  The guard and trim are raised layers over the glove, meshed separately, with the hidden undersides left out.

**3. The poses (`handPoses.ts`, `gunShapes.ts`)**
- First person:
  - rifle: right hand on the pistol grip, left hand under the handguard;
  - pistol: right hand on the grip, left hand wrapped around the right;
  - grenade: right hand closed around it and opening on release, left hand hooking the ring.
- Third person: the soldiers' right hand on the M4's grip and left hand under its handguard.
- `gunShapes.ts` holds the rifle's grip, the handguard and the pistol's frame and panels. The gun models (`Weapon.ts`) and the hand fitting both use it, so the fingers wrap the grip that is actually drawn.

**4. Built in the background (`handWorker.ts`, `main.tsx`)**
- Building all nine hands and the boot takes about 2.7 s of work.
- `prewarmHands()` starts a Web Worker for it as soon as the game loads, while the menu is up. The geometry comes back as transferred arrays, so nothing is copied.
- With that done, the first-person view builds in about 120 ms when a match starts.
- If a match starts before the worker finishes, or module workers aren't available, the hands are built when first needed instead (a one-time stall of about 2.4 s).

**5. In the game (`Weapon.ts`, `grenadeView.ts`, `viewParts.ts`, `Soldier.ts`)**
- `viewParts.ts`: `gloveHand` adds a posed hand to a view and returns where its forearm starts. The old `finger()` is gone.
- `Weapon.ts` and `grenadeView.ts`: the hands and forearms come from the posed hands. The reload, charging-handle and slide-rack movements now take their directions from the left hand's skeleton.
- `Soldier.ts`:
  - each soldier holds the M4 with the third-person hands, built more coarsely, and the sleeve now ends at the glove's cuff;
  - the boots are the new model.

**6. Boots (`boot.ts`)**
- A desert combat boot:
  - the upper: shaft, heel counter, instep, toe box with a stitched toe-cap groove, padded collar and tongue;
  - laces in six rows with eyelets, set square to the boot's slope;
  - a separate darker sole with a heel block, an arch and lugs.
- About 6,600 triangles per boot, in three materials (boot, sole and laces). The boot and the sole cast shadows.

*Measured (triangles):*

| | each first-person hand | each soldier hand | each boot |
|---|---|---|---|
| Glove | 25,000–27,000 | 5,900–6,000 | upper 3,364 |
| Guard and pads | 4,000–4,400 | (none) | sole 2,140 |
| Seams and cuff | 8,900–11,500 | (none) | laces 1,072 |

So each soldier gains roughly 25,000 triangles (two hands and two boots), and the first-person view draws about 80,000 for two hands. Neither was measured on a real GPU.

**7. Tests**
- New `tests/sdf-mesh.test.ts`: meshes are closed and face outward, sit on the true surface, and have the right volume; blends; the round cone is continuous (the bug above).
- New `tests/hands.test.ts`:
  - a flat open hand is hand-sized;
  - the fitted fingers touch the rifle grip without passing through it;
  - the posed hands build without broken numbers;
  - the boot is foot-sized and under its triangle budget.

Files:
- New: `src/game/sdfMesh.ts`, `src/game/hand.ts`, `src/game/handPoses.ts`, `src/game/handWorker.ts`, `src/game/gunShapes.ts`, `src/game/boot.ts`, `tests/sdf-mesh.test.ts`, `tests/hands.test.ts`.
- Changed: `src/game/Weapon.ts`, `src/game/grenadeView.ts`, `src/game/viewParts.ts`, `src/game/Soldier.ts`, `src/main.tsx`, `README.md` (tests, file list), `dustline.md` (§6 file map, §7 item 26, this entry).

*Verification:*
- `npm test` (231 tests, 9 of them new) and `npm run build` (type check and build; the worker is bundled at 134 KB) pass.
- Close-up renders checked in headless Chrome:
  - each first-person hand, with the rifle, the pistol and the grenade;
  - the soldiers' hands on the M4;
  - the boots.
- Not play-tested by hand.

### 2026-12-09 · `fix/warmup-gaps`
**Status:** merged into `dev` (PR #44), after the required Test Run check passed.

After the frag grenade was merged (PR #42), testing it in a match found two shader stalls left over from `fix/performance-findings` (PR #30). They weren't caused by the grenade; PR #30's tests never fired your own gun. The owner asked:

> yes fix them, create the PR and merge it

**1. Your first shot no longer stalls (`Weapon.ts`, `Engine.ts`)**
- **The problem:** the first shot of a match took 9.7–14 ms, with 4 flame shaders compiled in that frame.
- **Why:**
  - three.js shaders depend on which lights are showing. The load-time compile of the first-person view ran while the view was hidden (it shows once you spawn). The gun's flash light is part of the gun, so it didn't count, and the flame shaders were compiled for no point light. The first shot compiled them again.
  - Even a compiled shader isn't ready: three.js finishes setting it up (it checks the link and reads its settings) the first time it draws with it. That alone was about 9 ms on the first shot.
- **The fix:** `Weapon.warmUp` draws every first-person part once while the match loads, clipped to nothing (a zero-size scissor, so the screen doesn't change).
  - It does so in both lightings the view is seen in: a gun out, with its flash light showing, and a grenade out, with the guns and that light hidden.
  - This replaces `renderer.compile` for that view. It costs about 90 ms once, at load, here.

**2. The first shot near a soldier no longer stalls (`muzzleFlash.ts`)**
- **The problem:** a shot near a soldier could take 4–6 ms once, while a shadow shader for untextured objects compiled. It happened in 3 of about 10 test runs.
- **Why:**
  - three.js gives its shared shadow material each caster's texture, but only switches shader when the kind of mesh changes (instanced or not). So which of its shaders it compiles is down to drawing order.
  - The level's boxes are all textured, and the warm-up runs before any soldier is there. The untextured shader, which a soldier's plain parts need, waited for a shot near one. The sun's shadow had the same gap.
- **The fix:** the flash light's warm-up adds two invisible stand-ins, a millimetre across, one textured and one not.
  - Each makes the shadow material pick its shader again just before it's drawn (`onBeforeShadow` sets `needsUpdate`), so both shaders compile while the match loads, for the flash light and the sun.
  - They draw nothing on screen (no colour, no depth) and show only during a warm-up.

*Measured:* headless Chrome on the real GPU (Apple M4 Pro), the built game against the real server with 1 easy bot. The script: the first shot, a reload, grenade out, a far throw and its blast, a lob, a quick throw with none left, then more shots.

| | `dev` (`ca7569d`) | this branch |
|---|---|---|
| First shot | 9.7–14 ms, 4 shaders compiled (3 of 3 runs) | no frame over 8 ms (5 of 5 runs) |
| Shader compiles from spawn to the end of the script | 4 at the first shot, plus 1 shadow shader in 3 of about 10 runs | 0 (5 of 5 runs) |
| Shadow shaders ready at the start (flash light and sun: textured, untextured, instanced) | untextured ones only by chance | 6 of 6 (5 of 5 runs) |

Files: `src/game/Weapon.ts`, `src/game/Engine.ts`, `src/game/muzzleFlash.ts`, `dustline.md` (§6 file map, §7 items 18 and 25, this entry).

*Verification:*
- Rebased onto `dev` after the test suite merged (PR #43). `npm test` (222 tests), `npx tsc --noEmit` and `npm run build` pass on Node 24.23.0.
- The script above, 5 runs, the last on the rebased branch. No console errors, and the HUD goes FRAG ×2 → in hand "2 LEFT" → FRAG ×0.
- The screenshots look normal: the clipped draws change nothing on screen.
- Not play-tested by hand, and not measured on a weaker GPU or on Windows, where shaders compile more slowly.
### 2026-12-09 · `chore/test-suite`
**Status:** merged into `dev` (PR #43), through the new required check. The ruleset `require-test-run` was switched on before the merge.

The owner first asked whether to add test cases or to focus on code reviews, and to hear the answer before anything was done. The answer was both: unit tests for the logic where a bug hurts most and a review can miss it, and code reviews for the rest. Then the owner asked:

> Please go with a github action workflow also, and also please add a the test check for every PR. Make the PR mergable only after all of the test cases pass. Name the mdcl-action 'Test Run'.

*How the request was read:*
- **"mdcl-action"** means the GitHub Actions workflow and the check it reports. The workflow and its one job are both named **Test Run**, so every pull request shows a check called Test Run.
- **"Mergeable only after all of the test cases pass"** means a required status check: a repository ruleset on `dev` and `main` that requires Test Run. A pull request only gets Test Run if its own files or its base contain the workflow. So the ruleset could be switched on only once this PR's first Test Run had passed, while no other pull request was open. It was switched on before this PR merged (with the owner's go-ahead), so this PR's own merge was the first to go through it.

**The required check (GitHub ruleset `require-test-run`, id 29085177)**
- Applies to `dev` and `main`, alongside the existing `protect-main`.
- Requires the Test Run check, accepted only from GitHub Actions (app 15368), so no other app can report a check with the same name.
- Requires the branch to be up to date with its base before merging, so what merges is exactly what was tested.
- No one can bypass it, the owner included.

**Tests (`tests/`, new): 222 tests in 8 files, Vitest 5.1.2, about 1 s, no browser**
- **Shared code** (`math`, `constants`, `physics`, `grenade`). The grenade flight must give exactly the same result from the same start, because the server and every client replay it. A grenade comes to rest on the ground or a crate top. The four throws stop where expected. Steel bounces higher than concrete, a crate, sand and sandbags, in that order. No speed or angle passes a wall or sinks into the ground. A soldier behind a wall is out of a blast's reach, and waist-high sandbags hide the legs and chest (and the head too, crouching). Players step up 0.4 m but not 0.6 m. A long frame doesn't let them through a thin wall. Crouching ducks a head-high shot, and a leaning head is hit where it is drawn. The blast's falloff, the impact per cause, both reloads, and the id checks against names like `constructor`.
- **Settings** (`controls`, `settings`). An old save's Switch weapon moves from Q to X, except when X is taken. A new action is left unbound when its default key is taken. One key is never bound to two actions, whatever was saved. Broken and inherited keys are rejected. The FOV, crosshair, hitmarker and graphics parsers, and `parseSkill`.
- **The server's match rules** (`server-game`). These drive the real `Game` through fake sockets on the real map, at spots checked first (open ground, and behind the tall concrete wall in the north-west quarter):
  - lobby size, and humans taking bots' places;
  - name clean-up, and the first human setting the rules;
  - checks on input, shots and throws (a broken or old-spawn message changes nothing);
  - body, head and pistol damage, a wall stopping a bullet, and spawn protection;
  - the fire-rate budget (3 shots at once, then one per 0.1 s);
  - a shot claimed from beyond a wall starts at the shooter's eyes;
  - 2 grenades, one per 0.8 s;
  - a blast where a client replaying the throw puts it, hurting by distance and not through cover;
  - your own grenade killing you with no kill and no win, and no damage after the match has ended;
  - respawns, the kill limit, the timer, a draw, and the next match;
  - a minute of play against Easy, Medium and Hard bots.
- **Sounds** (`audio-synth`). Every one of the 143 synthesized buffers is real numbers, within ±1 (the loudest peaks at 0.97), not silent, and the same on every run.

**CI (`.github/workflows/test.yml`, new)**
- **Test Run** runs on every pull request (into any branch), on every push to `dev` and `main`, and by hand. Its steps:
  1. `npm ci`;
  2. `npm run build`, the type check (tests included) and the production build;
  3. `npm test`.
- Ubuntu with Node 22, npm cache, read-only permissions, and no saved git credentials. It times out after 15 minutes.
- A new push to a pull request cancels its run still in progress. Runs on `dev` and `main` always finish.

**Other files**
- `package.json`: a `test` script (`vitest run`) and `vitest` ^5.1.2 as a dev dependency. `package-lock.json` is updated by the install (0 vulnerabilities).
- `vitest.config.ts` (new): tests run in Node, without the React plugin or the dev server.
- `tsconfig.json`: now covers `tests/` and `vitest.config.ts`, so `npm run build` type-checks the tests too.
- `README.md`: a Tests section, and the new folders in the project layout.
- `dustline.md`: §1 rule 8 (the Test Run check), §3 (Vitest, CI, `npm test`), §6, and §7 item 24.

*Verification:*
- `npm test`: 222/222 passing, 5 runs in a row.
- **The tests catch real breakage.** Five rules were broken on purpose, one at a time, and each made its tests fail. They were then restored. The five: a self-kill counting as a kill; the server trusting a shot's claimed origin; the Q → X move removed; blasts ignoring cover; step-up allowed up to 1 m.
- `npm run build` passes, with the tests type-checked.
- **The workflow's steps in a clean copy of the repo** (`npm ci`, `npm run build`, `npm test`) all pass. The lockfile includes the Linux builds of Vite's native parts (rolldown, lightningcss) that the Ubuntu runner installs.
- `actionlint`: clean. The actions are on their current major versions (checkout v7.0.1, setup-node v7.2.0).
- **On GitHub:** Test Run's first run, on this PR, passed in 21 s (install, build, 222/222 tests). GitHub lists the rule for `dev` after the ruleset was created. The docs commit ran Test Run again before the merge.

### 2026-12-09 · `feat/frag-grenade-sounds`
**Status:** merged into `dev` (PR #42), after merging `dev` into the branch to bring in PRs #30 to #41 (conflicts in nine files: see "Brought up to date with `dev`" below).

The owner asked:

> [Weapons] 1. Add a fragmentation grenade that has two throw styles. Left click throws it far away and right click throws it close. the format i would like s like in stalker 2. The fuse of the grenade should be 3 seconds. 2. Model the fragmentation grenade to look like the rifle and pistol (when it comes to the polygons used) and please animate the pin removal.
>
> [Sounds] 1. The sounds are ok but i would like for them to be a bit more realistic. Can you please do a full overhaul of the sounds. Please keep in mind that you have do also the grenade sounds also.

*How the request was read:*
- **"Like in STALKER 2"**: the grenade is its own item in hand, and a key throws one straight from your gun.
  - **3** takes a grenade in hand.
  - **Left click** (fire) throws it **far**, overhand. **Right click** (aim) **lobs it close**, underhand.
  - **Pressing pulls the pin, holding keeps it ready, letting go throws.** A tap throws as soon as the pin is out.
  - **G** is the quick throw: from any gun, the grenade comes up fast, is thrown far on release, and the gun comes back.
- **The 3 s fuse starts when the grenade leaves the hand**, when the lever flies off, as on a real M67. Holding it ready doesn't burn the fuse, because the hand holds the lever down. (A real M67's fuse is 4–5 s; the asked-for 3 s is used.)
- **"Model it like the rifle and pistol"** means the same way of building: real sizes, turned (lathe) parts, rounded shapes, procedural surface maps, and about the same level of detail.
- **"A full overhaul of the sounds"** means every sound is remade, more are added (the grenade's, and ones the game never had), and the way sounds are placed and mixed in the world is redone.

**The grenade in play (`shared/constants.ts`, `shared/grenade.ts` new, `server/game.ts`, `shared/protocol.ts`, `src/game/Engine.ts`, `src/game/controls.ts`)**
- **M67 Frag**, 2 per life, refilled at every spawn. The numbers are in §5.
- **Two throws:**
  - **far**: 19 m/s, about 17 m aiming level and 38 m aiming 30° up;
  - **near**: 7 m/s, aimed higher, about 6 m aiming level and 3.5 m aiming 30° down.
  - Both keep the thrower's own velocity (capped at sprint and jump speed).
- **Timing:** the pin takes 0.5 s and the throw 0.45 s (the grenade leaves the hand 42% of the way through). The next grenade comes up 0.35 s after a throw. The quick throw's grenade is up in 0.25 s.
- **What you can't do with it:**
  - switch away while the pin is out;
  - fire, aim down sights or reload while the grenade is in hand.
  - Taking it out cancels a reload and ends aiming, like a weapon switch. **X** or **1**/**2** put it away while the pin is still in.
- **Flight:** the server owns the throw and the blast, and every client flies the grenade itself (§4, Networking).
  - The flight uses fixed steps with real gravity, a little drag, and a bounce, slide and roll for each kind of surface. A grenade dies quickly in sand, clatters off containers and rolls along concrete.
  - The thrower sees their grenade at once. Their client runs the same steps from its own numbers, then lines up with the server's start when it arrives.
- **The blast:**
  - Damage is 180 × (1 − distance / 9 m)^1.4, times the share of the soldier's legs, chest and head in line of sight of it. Cover protects you, and crouching behind sandbags hides more of you.
  - It kills out to about 3 m and wounds out to 8 m.
  - Your own grenade can hurt and kill you. That counts as a death with no kill.
  - A grenade thrown just before dying still goes off.
  - Throwing ends spawn protection, like firing.
- **Hit reactions:** a grenade's `hit` has cause `frag`, which shoves bodies harder than a bullet (impact up to 2.8). Its `kill` is marked `grenade`, and the kill feed shows a grenade icon.
- **HUD (`Hud.tsx`, `hud.ts`, `styles.css`):**
  - Under the ammo count: **FRAG ×n**, greyed out at 0.
  - With the grenade in hand, the panel shows its name, **n LEFT**, and the hint **LEFT CLICK THROW · RIGHT CLICK LOB**, built from your bindings.
- **Controls:** two new actions, **Grenade (3)** and **Quick throw grenade (G)**. Both can be remapped and are listed on the pause screen.

**The model and the pin pull (`grenadeModel.ts`, `grenadeView.ts`, `viewParts.ts` new; `Weapon.ts`, `gunParts.ts`)**
- **The M67 at its real size** (64 mm across, about 90 mm tall):
  - the body is turned olive drab steel with a weld seam and the yellow band of high explosive;
  - the M213 fuze is zinc, with its threads, hex, body and lugs;
  - the safety lever is one swept, curved strip;
  - the pin has its pull ring.
  - A new painted steel surface map gives the paint its fine texture.
- **In your hands**, posed from keyframes with the elbow placed by hand, like the reloads:
  - the right hand holds the grenade with the lever under the palm;
  - **the pin pull:** the grenade turns 60° to show the ring. The left hand reaches over, hooks the ring with a finger, and draws the pin out along its axis, about 36 mm. The hand then carries the ring away and drops out of view.
  - **Far:** the hand winds up behind the shoulder and throws overhand.
  - **Near:** it is held low and swung underhand.
  - The fingers open as the grenade leaves the hand.
  - It moves with your walk, sway, landings and sprint like the guns, and is shaded when you stand in shadow.
- **Building blocks shared with the guns**, such as the materials, the gloved hands and the forearms, moved from `Weapon.ts` into `viewParts.ts`, so the grenade's hands match the guns'.
- **The lever flies off** when the grenade leaves the hand: it tumbles as debris, lands with a clink and lies for 30 s. Thrown grenades tumble through the air (`grenades.ts`).

**The blast (`Effects.ts`, `textures.ts`)**
- A white-hot flash, with a light that lights up the surroundings for 0.28 s.
- A short fireball and fragments flying out.
- A ring of dust along the ground, in the colour of what it lay on.
- A cloud of smoke that rises and thins over a few seconds, and grit thrown up.
- A **scorch mark** (2.6 m, up to 8 at once) on the ground or box top it lay on, fading after 45 s.
- Within 30 m the camera shakes (your aim doesn't), and close by the view is jolted up a little.

**The sound overhaul (`audioSynth.ts`, `audioWorker.ts` new; `Audio.ts` rewritten)**
- **How sounds are made:**
  - **Before:** each sound was built from Web Audio oscillators and filtered noise at the moment it played.
  - **Now:** every sound is synthesized sample by sample, layered the way a sound designer layers recordings, with ringing metal and wood made of their own decaying frequencies.
  - Each sound has 1–5 variants, never the same one twice in a row, with a slight change of pitch.
  - The 143 sounds, about 100 s of audio, are made once, at the first click, in a Web Worker, in about 0.25 s. The game doesn't stall, and if a worker isn't available they are made on the main thread.
- **What you hear, all remade:**
  - **Gunshots:** the muzzle blast's pressure wave, the crack, the bark of the gas and the low boom. Your own gun adds its bolt or slide cycling.
    - The rifle and the pistol each have their own sound.
    - Far shots crossfade to a distant version.
  - **Bullets:**
    - a supersonic crack when one passes close (it replaces the old whiz);
    - ricochets;
    - impacts on masonry, stone, metal, wood and sand.
  - **Hits and deaths:**
    - a thud when a bullet hits a soldier, and a sharper one for a headshot, heard from where they land (new);
    - your own hurt sound;
    - a body falling, for your death and others'.
  - **Movement:**
    - footsteps (heel and toe) on each surface: sand, metal, wood, stone and masonry (new: the ground always sounded like sand);
    - gear rattle when sprinting;
    - jump landings;
    - **other players' footsteps** (new), walking, sprinting or crouched, timed by how far they move.
  - **Handling:**
    - each step of a reload is its own sound, timed to the animation: magazine release, the pouch, the new magazine seating, a tap, the charging handle back, the bolt or slide slamming home;
    - dry fire and weapon switch;
    - casings that ring on hard ground and patter in sand;
    - the dropped magazine.
  - **Hit marker, headshot and kill ticks.**
  - **The grenade:**
    - the pin pulled (timed to the left hand);
    - the throw's swish, far or near;
    - the lever springing off with the fuse's pop;
    - bounces on each surface;
    - the lever landing;
    - the blast, close (the crack, the pressure thump, debris raining down) and far (a deep rumble).
- **Where sounds come from (`Audio.ts`):**
  - Every sound in the world is placed: panned round your head with HRTF and quieter with distance (6 dB per doubling).
  - It gets duller with distance as the air soaks up the highs, and arrives late by the speed of sound (up to 0.45 s). A far shot's crack comes after its bullet.
  - It is **muffled and quieter behind cover** (line of sight from your ears).
  - A generated stereo outdoor **reverb** echoes off the level, wetter far away and behind cover.
- **The mix:**
  - A limiter keeps the loudest moments from clipping.
  - A seamless **desert wind** loop plays under everything.
  - A blast within 14 m **deafens** you: the world is muffled and your ears ring, for longer and deeper the closer you were (up to 5 s).
  - Dying muffles the world until you respawn.

**Brought up to date with `dev`** (PRs #30 to #41 were merged while this was being made):
- **Keys:** Switch weapon moved to X in `feat/lean-wall-pullback` (Q/E lean). The grenade keeps 3 and G, which clash with nothing. An old save without them gets 3 and G unless they are taken.
- **Lean:**
  - a throw leaves from your eyes as they are when leaning, along your view, like a shot (client and server);
  - the grenade in your hand cants with the lean like the guns;
  - the blast's camera shake adds to the lean's tilt.
- **Wall pull-back:** it applies to the guns only. The grenade is held close, and a throw from right against a wall starts in front of it (`throwOrigin`). With the grenade out you still can't fire or aim, and with a raised gun you still can't either.
- **Shader warm-up** (`fix/performance-findings`): the grenade's new materials are in the scene when the match loads, so the load-time compile covers them and the first throw doesn't stall. That means:
  - a hidden world grenade (`grenades.ts`);
  - the first scorch mark slot, made with its texture (`Effects.scorchSlot`);
  - the blast's smoke particles and light (always in the scene);
  - the lever (a debris pool);
  - the grenade in your hands (in the first-person scene).
- **Bullet impact sounds** keep `fix/performance-findings`' falloff in the new placement code: full loudness within 3 m, then 6 dB quieter per doubling, heard to 60 m. Their muffling with distance is now the air absorption every placed sound gets (`impactLoudness` and `impactCutoff` went with the old `Audio.ts`).
- **The match rules** (`feat/match-settings`): your own grenade kill doesn't count towards the lobby's kill limit.

**Fixed along the way (found by the end-to-end test):** a tap on G, or on fire while the grenade was still coming up, left it in your hand unthrown. Letting go before the grenade was up cancelled the pin pull. A press now commits to the throw.

**Follow-up: the blast's smoke turned down.** After trying it, the owner asked:

> [Smoke Update] - Smoke is a bit too pronunced, dial it back a bit - make the smoke 25% greyer

- **"The smoke"** is taken to mean the blast's dust and smoke. Gun smoke is separate and unchanged.
- **About a third less** (`Effects.explosion`):
  - the ring of dust along the ground has 26 puffs, down from 30, at opacity 0.6, down from 0.75;
  - the cloud has 30 puffs, down from 38, at opacity 0.65, down from 0.8;
  - the cloud's puffs are a little smaller (0.65–1.1 m, from 0.7–1.2 m) and gone sooner (2.7–4.9 s, from 3–5.5 s).
- **25% greyer:** every puff's colour moves 25% of the way to the grey of the same brightness (`SMOKE_GREY`, `towardsGrey`). Sand-coloured dust is a quarter less tan. The puffs that were already grey barely change.

Files: `shared/grenade.ts` (new), `src/game/grenadeModel.ts` (new), `src/game/grenadeView.ts` (new), `src/game/grenades.ts` (new), `src/game/viewParts.ts` (new), `src/game/audioSynth.ts` (new), `src/game/audioWorker.ts` (new), `shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `src/game/Engine.ts`, `src/game/Weapon.ts`, `src/game/Audio.ts`, `src/game/Effects.ts`, `src/game/debris.ts`, `src/game/gunParts.ts`, `src/game/textures.ts`, `src/game/controls.ts`, `src/game/hud.ts`, `src/components/Hud.tsx`, `src/styles.css`, `README.md`, `dustline.md` (§2, §4, §5, §6, §7 items 8, 14 and 23, this entry).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4. The worker is built as its own file.
- **The sounds in Node:** all 143 are made in about 0.2 s. All of them are finite and within range.
- **The sounds in headless Chrome:** the real `GameAudio` was run with an analyser on its output, through 47 cases. All of them sound, with no errors.
  - **Distance:** a remote rifle shot peaks at 0.36 at 10 m, 0.059 at 60 m and 0.023 at 150 m. At 60 m behind a wall it peaks at 0.025.
  - **Deafening:** a blast 4 m away muffles the world at once and rings. Dying muffles it, and respawning brings it back to full (20 kHz).
  - **The worker:** the first click now takes 2 ms on the main thread (388 ms when the sounds were made there). The sounds are ready 0.25 s later, and frames kept coming meanwhile (the longest gap was 18 ms).
- **Renders** of the model from several sides, and of every stage in your hands: drawn, hook, pin out, ready far and near, mid-throw, released.
- **End-to-end in headless Chrome** against the built game and the real server, with a second test client on the socket: 25 checks, all passing.
  - **Spawn:** the HUD shows FRAG ×2. Pressing 3 shows M67 Frag, 2 LEFT and the hint.
  - **Far throw:** with the pin out, 1 doesn't switch. Letting go of fire sends a far grenade at 19.00 m/s. The next grenade comes up (1 LEFT).
  - **Fuse and flight:** it goes off 3.0 s after leaving the hand, exactly where the shared steps say: the server's spot and an offline run of `stepGrenade` agree to the millimetre, bounces included. The thrower took no damage.
  - **Lob:** right click sends a near grenade at 7.00 m/s. The gun comes back with FRAG ×0, greyed out.
  - **Grenade kill:** the blast hits the test client standing a metre away with cause `frag` (152 damage) and kills them, marked as a grenade kill. The kill feed shows the grenade icon. Pressing 3 with none left does nothing.
  - **The other way:** the test client's grenade kills the player, a grenade kill, and the player respawns with 2 grenades.
  - **Quick throw:** G throws far and the rifle comes back with one grenade fewer. A tap on G throws once the pin is out.
  - No errors on the page.
- **Frame-by-frame in the real game**, in slow motion (the page's clock slowed): the left hand hooking the ring and drawing the pin, the overhand throw and release, and a blast 7 m away from flash to fading smoke (the wall in between kept the player at full health).
- **The smoke follow-up:** the same blast was rendered before and after with the real `World` and `Effects`, with seeded randomness so both runs start alike. The column is thinner and fainter throughout, and gone by 4.5 s (before, it still hung there).
- **Not play-tested by hand, and the sounds were not listened to** (§7 item 23).

### 2026-12-08 · `feat/lean-wall-pullback`
**Status:** merged into `dev` (PR #41, merge commit `ac19754`), after merging `dev` into the branch for PR #40 (`feat/hitmarker-options`; only this record conflicted: both added an open item 21 and a change log entry).

The owner asked for two weapon mechanics, and for the recommended choice wherever something was open:

> [New Weapon Mechanics]
> - Add the option lean left and right. Default button for this should be 'Q' for left and 'E' for right
> - Add the the classic anti-clipping mechanic in shooters—when your character gets too close to a wall or obstacle, the game raises or pulls back the weapon so the barrel doesn't poke awkwardly through the geometry.

Choices made (the recommended ones, stated before starting):
- Lean is hold-only, on Q and E. Both keys can be remapped. Switch weapon moves from Q to X.
- The view moves about 35 cm, from the hips, with a slight tilt. Leaning works standing or crouched, walking and while aiming. Sprinting ends it.
- A lean stops short of walls. Other players see it, and the server's hitbox moves with it.
- The gun pulls back gradually as you near a wall. Fully raised, it can't fire or aim. Other soldiers raise their rifles too.

**Leaning**
- **Keys** (`src/game/controls.ts`):
  - New actions Lean left (Q) and Lean right (E), listed after Crouch and remappable like the rest.
  - Switch weapon's default moves from Q to X.
  - Settings saved before this change still have Switch weapon on Q. `parseBindings` moves it to X when the save has no lean keys and nothing in it uses X.
  - Otherwise Switch weapon keeps Q, and Lean left starts with no key (the existing rule for a default key that is already taken).
- **Shared geometry** (`shared/constants.ts`). The body tips from the hips: 0.9 m up standing, 0.4 m crouched (`leanPivot`). `lean` runs from −1 (fully left) to 1 (fully right).
  - A point moves sideways in proportion to its height above the hips (`leanShift`): the eyes 0.35 m at a full lean (`LEAN_OFFSET`), the head 0.34 m, mid-torso 0.13 m, the legs not at all.
  - It also dips on that arc (`leanDrop`): the eyes 7 cm at a full lean (`LEAN_DROP`), less at a partial lean.
- **Your view** (`src/game/Engine.ts`, `updateLean`):
  - The eyes ease out, 95% of the way in 0.15 s (`LEAN_TIME`), and the view tilts up to 0.14 rad, about 8° (`LEAN_ROLL`).
  - With both keys held, the one pressed last wins.
  - Sprinting, the pause screen and dying end a lean. It works crouched, walking and while aiming down sights.
  - Bullets still leave from your eyes, so they now leave from the leaned eyes.
- **Walls** (`leanLimit` in `shared/physics.ts`):
  - Two rays go sideways from the unleaned body, one at the eyes and one 0.3 m lower. The lean stops 0.22 m short of anything they hit (`LEAN_WALL_GAP`), so it can't see or poke through a wall.
  - Your client applies the limit every frame, including as you move or turn. The server applies the same limit to the lean it is sent, so a modified client can't put its head into a wall either.
- **Network** (`shared/protocol.ts`):
  - `input` carries `lean`. It is optional: a client that leaves it out never leans. The server clamps it to −1..1 and then to the wall limit.
  - Each player in a `state` snapshot carries `lean` (0 while dead).
- **Hitbox** (`rayPlayer`, now given the target's yaw and lean):
  - The head sphere moves by `leanShift` and `leanDrop`.
  - At |lean| ≥ 0.05 the body box splits at the hips. The legs stay put; the torso box (hips to 1.45 m, or 1.0 m crouched) moves by the mid-torso shift.
  - The server and the client's hit prediction both use it.
- **Other soldiers** (`src/game/Soldier.ts`):
  - The hips shift 8 cm with the feet planted, and the torso tips 0.48 rad from them.
  - The shoulders and head take most of that back, so they stay tilted as far as the leaning player's view.
  - The drawn head lands on the server's head sphere: in a render it was within 1 cm sideways and 0.4 cm up or down.
  - Your own body (seen when you look down, and its shadow) leans the same way.
- **Bots** (`server/bot.ts`, `server/hardBot.ts`):
  - They look for and aim at a leaning target's chest where it really is.
  - When that chest is behind cover and the target leans (|lean| ≥ 0.3), they look for the head instead and shoot at it.
  - Bots don't lean themselves.

**Weapon pull-back near walls (anti-clipping)**
- **Your gun** (`updateWallBlock` in `Engine.ts`, `WALL_POSE` in `src/game/Weapon.ts`):
  - Two rays go along your aim against the level: one from your eyes, one from where the barrel sits at the hip. Players don't count, so point-blank fights still work.
  - The rifle starts to come back when the wall is 1.0 m away and is fully raised at 0.45 m. The pistol: 0.62 m and 0.38 m.
  - The amount eases in and out. Fully raised, the gun is 12 cm back and 6 cm down, the muzzle tipped up 0.7 rad and a little in, with a slight cant.
  - At 0.75 raised or more (`WALL_BLOCKED`) you can't fire or aim down sights. Standing against a wall (0.4 m, your body's radius) raises either gun fully. Step back, or lean out past the wall's edge, to fire.
  - The first-person gun is drawn in its own pass after the world, so it never actually showed through walls. This is about how it feels, and about not firing from inside a wall.
- **Other soldiers:** a ray from their shoulders along their aim, from 0.95 m to fully raised at 0.4 m. Their arms and rifle tip up 0.85 rad and come back 8 cm. Your own body's shadow does the same.
- **Lean cant:** the first-person gun also cants 0.06 rad with a lean, on top of the view's tilt.

Files: `shared/constants.ts`, `shared/protocol.ts`, `shared/physics.ts`, `server/game.ts`, `server/bot.ts`, `server/hardBot.ts`, `src/game/controls.ts`, `src/game/Engine.ts`, `src/game/Weapon.ts`, `src/game/Soldier.ts`, `README.md` (Controls table: Q/E lean, X switch, the note about old saves; Gameplay: leaning and the pull-back), `dustline.md` (§4 protocol and bots, §5, §6, §7 item 22, this entry). Also marks `fix/bugs-holes-ammo-aim` (PR #38) as merged and records the `dev` → `main` release (PR #39).

**Overlap with the other session:** `feat/hitmarker-options` (PR #40, merged into `dev` first) also changes `src/game/Engine.ts`: an `EngineOptions` field, its import and one line in `onHit`. Those are different lines from this change's, and git merged `Engine.ts` on its own.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Logic, on the real shared code** (a tsx script outside the project): 27 of 27 checks passed.
  - The geometry: the eyes move 0.35 m and dip 7 cm at a full lean (a quarter of the dip at half); the legs don't move.
  - The hitbox: a shot at the leaned head is a headshot, and the old head position is empty. The legs stay put while the upper torso moves out. A 90° yaw leans the right way.
  - The wall limit: full in the open and with a wall 0.7 m away, 0.514 pressed against a wall (the head stops 0.22 m short; the same against 5 of the map's tall boxes), and free on the other side.
  - Old saves: Q moves to X; it stays on Q if X is taken, with Lean left unbound; a custom Switch weapon key is kept; an E already in use leaves Lean right unbound. Defaults are Q/E lean and X switch.
- **Bots, on the real server code**, against a player behind the tall concrete wall at (−14, −5), facing past its end. 5 runs of 12 s per level:

  | Bot | Standing straight | Leaning out (lean −1) |
  |---|---|---|
  | Easy | seen in 3 of 5 runs (only after moving round) | seen in 5 of 5, from the first tick |
  | Medium | seen in 3 of 5 (only after moving round) | seen in 5 of 5; 46 hits, 10 to the head |
  | Hard | seen in 3 of 5 (only after moving round) | seen in 5 of 5; 57 hits, 43 to the head |

  Only a sliver of the head shows past the wall, so a bot that strafes loses sight and then finds the head again; that is fair, since the player sees just as little of the bot. The server turned a lean of 1 into a wall into 0.514, and ignored a lean of `"x"`, −7 (clamped to −1) or a missing lean (0).
- **The real game in headless Chrome**, with a test player on the same server reading what it gets:
  - *Options → Controls* on an old save shows Lean left Q, Lean right E and Switch weapon X.
  - *Server lean:* Q held gave −0.95, E held 0.86 to 0.95, and both went back to 0 on release. Q then E gave E; letting go of E with Q still held went back to Q. Sprinting took the lean back towards 0, and it returned once the sprint ended. Crouched with E: 0.94.
  - *Keys:* X switched to the pistol; Q no longer switches.
  - *Screenshots:* the view moves and tilts. The other player leans both ways, standing and crouched.
  - *At a perimeter wall:* holding the trigger for 0.7 s fired **0 shots**, and aiming down sights didn't zoom.
  - *Stepping back:* 0.26 m back fired 3 shots (partly raised); 0.8 m back fired normally.
  - *Other soldiers:* the other player's rifle came up at the same wall and went down 1.3 m back.
  - No console errors.
- **Renders** (a preview page outside the project with the game's own modules): soldiers leaning −1, 0 and +1, standing and crouched, with the server's head spheres drawn over them. The gun fully and half raised, rifle and pistol (the raised pose was toned down after the first look, from 0.75 to 0.7 rad up and less turned in).
- **Not checked:**
  - Not play-tested by hand on a real screen.
  - Headless Chrome draws only a few frames a second there, so leans eased slowly and the timings above weren't measured. The 0.15 s ease is from the code.
  - Other players see your lean through the 30 Hz snapshots, smoothed like the rest of your pose.

### 2026-12-08 · `feat/hitmarker-options`
**Status:** merged into `dev` (PR #40, merge commit `3fbce1a`).

The owner asked (and asked for the recommended choice wherever something was open):

> [Hitmark] Under Options -> Crosshair we can add another Option for the Hitmarker. I would llike to have the option to Enablle/Disable, have or not sound for it, make it red or not when a critical shot is hit.

*Before:* every hit flashed an X over the crosshair, white on the body and red on a headshot, with a tick (higher, in two notes, on a headshot). A kill showed a bigger red X and played a separate chime with the "ELIMINATED" popup. None of it could be changed.

**Options → Crosshair, a Hitmarker section (`MainMenu.tsx`, `styles.css`)**
- Under the crosshair preview, three Off / On switches. All are on by default, so nothing changes unless the player turns one off:
  - **Show hitmarker:** the X on hits and kills.
  - **Hitmarker sound:** the tick on hits. It is separate from Show, so the sound can stay with the X hidden. The kill chime isn't part of it: it belongs to the kill popup.
  - **Red on headshots:** off, a headshot's X is white like a body hit's. A kill's X stays bigger and red, because it marks the kill, not the headshot. This switch is greyed out (and can't be clicked) while the X is hidden; its value is kept.
- The switch rows are the Graphics page's. That page's switch list is now one generic `Switches` component used by both pages, with an optional list of greyed-out rows.

**Settings and game (`src/game/hitmarker.ts` new, `App.tsx`, `GameView.tsx`, `Hud.tsx`, `Engine.ts`)**
- Saved straight away as `hitmarker: { show, sound, headRed }`. `parseHitmarker` gives an old save without it (or a hand-edited value that isn't true or false) the defaults, all on.
- The setting reaches the match with the other options (`EngineOptions.hitmarker`), so like them it applies from the next match. The engine plays the tick only with the sound on. The HUD draws the X only with Show on, and gives a headshot its red only with Red on headshots on.

Files: `src/game/hitmarker.ts` (new), `src/components/MainMenu.tsx`, `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/App.tsx`, `src/game/Engine.ts`, `src/styles.css`, `README.md` (Options, file list), `dustline.md` (§6 file map, §7 item 21, this entry). Also marks `fix/bugs-holes-ammo-aim` (PR #38) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Menu** (a preview page outside the project built from the real `MainMenu`, in headless Chrome): Options → Crosshair shows the Hitmarker section with the three switches, all on. Clicking Off on Show hitmarker turns it off, and Red on headshots greys out while keeping On.
- **HUD** (the real `Hud` with a sample HUD state, one panel per case):
  - body hit, defaults: white X;
  - headshot, defaults: red X;
  - headshot with Red on headshots off: white X;
  - kill with Red on headshots off: bigger red X;
  - headshot with Show hitmarker off: no X.
- **Sound** (the real `Engine.onHit` and `onKill` on a bare Engine object in Node):
  - with the sound on, a body hit, a headshot and a kill play the tick, the headshot tick and the kill chime;
  - with it off, only the kill chime plays;
  - the hit is still recorded for the HUD either way.
- **Not checked:** not play-tested by hand, and not seen in a live match.

### 2026-12-08 · `dev` → `main` (release)
**Status:** merged into `main` (PR #39, merge commit `00c2e9c`).

The owner asked to make sure every PR was merged into `dev`, and then to merge `dev` into `main`. Every open PR (up to #38) was already in `dev`. `main` now has the same files as `dev` at `616702e`, and the two trees are identical (`c2fe2ea`). This entry was added with the next change, as the release itself changed no files.

### 2026-12-08 · `fix/bugs-holes-ammo-aim`
**Status:** merged into `dev` (PR #38, merge commit `616702e`), after merging `dev` into the branch for PRs #36 and #37 (`feat/menu-click-sound`, `feat/crosshair-color`; only this change log conflicted).

The owner reported three bugs (and asked for the recommended choice wherever something was open):

> Bug 1: it seems that the bullet hole overlaps the smoke.
> Bug 2: After a kill it seems that the ammo you have replenished. Pistol should have a max of 48 rounds and the rifle shound have a max of 120.
> Bug 3: if the gun is aimed down sights and you switch to another weapons then that weapons is aimed down sights.

**Bug 1: bullet holes drawn over smoke (`src/game/Effects.ts`)**
- *Cause:*
  - Bullet holes, blood on surfaces and all the particles (impact dust, gun smoke, sparks, blood drops and mist) are see-through. three.js draws see-through objects far to near, by the distance to the centre of each object's bounding sphere.
  - It works that sphere out the first time an object is drawn. At the start of a match the particle systems and the bullet holes are still empty, so all their centres stay at the world origin for the whole match.
  - That sort always tied, and a tie goes to the object made first. The particles are made before the bullet holes, so the holes were always drawn over the dust puff of their own impact and over any gun smoke in front of them.
- *Same cause, also fixed:* a blood splatter is a mesh of its own, sorted by where it is. Whenever you stood nearer the splatter than the map's centre, it was drawn over the bullet holes in it. A code comment said holes should show in blood, but that depended on where you stood.
- *Fix:* a fixed draw order (`renderOrder`), lowest first:
  - 0: blood on surfaces (splatters, pools, drips), the default;
  - 1: bullet holes (`HOLE_ORDER`), so a hole in blood shows;
  - 2: things in the air (`AIR_ORDER`): the particles and the tracers, so smoke and dust in front of a hole or a splatter shade it.
  - The muzzle flash stays at 3, after all of them, as before. Within each group the distance sort still applies.

**Bug 2: kills refilled ammo past the starting amount (`src/game/Engine.ts`)**
- A kill still gives a spare magazine for each gun (30 rifle rounds, 12 pistol rounds), but the reserve now stops at what you spawn with: **120 for the rifle, 48 for the pistol** (`reserveAmmo`). Before, it could reach 3 magazines more: 210 and 84.
- With a reserve of 100 the rifle goes to 120, not 130. With 20 it goes to 50, the full magazine.
- Ammo is tracked by the client only; the server and the bots don't count reserve rounds (bots have endless reserves), so nothing changes there.

**Bug 3: aiming carried over to the other gun (`src/game/Engine.ts`)**
- *Before:* the switch paused aiming for its 0.35 s. The aim key was still held (Hold) or still switched on (Toggle), so the new gun went straight to its sights once raised.
- *Now:* a weapon switch ends aiming. The new gun comes up at the hip.
  - Hold: keep the key down and nothing happens; let go and press again to aim. (`aimNeedsPress`, cleared by any press of the aim key.)
  - Toggle: the aim is switched off; one press aims again.
  - Pressing aim during the 0.35 s switch counts: the new gun goes to its sights as soon as it is raised.
- Respawning resets it, so aiming on respawn works as before.

Files: `src/game/Effects.ts`, `src/game/Engine.ts`, `shared/constants.ts` (comment on `reserveAmmo`), `README.md` (Gameplay: switching ends aiming, the kill reward's limit), `dustline.md` (§5 Weapons row, this entry). Also marks `fix/graphics-line` (PR #35) and `feat/crosshair-color` (PR #37) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Bug 1, renders.** A preview page outside the project uses the real `World` and `Effects`. It is built once against `dev` (`f1c84de`) and once against this branch, and rendered in headless Chrome. Each scene is drawn once before anything happens, like a match's first frame, so the sort works as in the game.
  - *8 hits on a wall, 0.12 s later:* on `dev` every hole shows crisply on top of its own dust puff. On this branch the puffs cover the holes.
  - *Gun smoke drifting in front of holes:* on `dev` a hole shows through the smoke cloud. On this branch the smoke covers it.
  - *3 holes shot into a blood splatter:* on `dev` the blood covers all three holes completely. On this branch they show in the blood.
- **Bugs 2 and 3, the real code.** A script runs the real `Engine` methods (`press`, `release`, `switchWeapon`, `updateGun`, `onKill`) on a bare Engine object in Node, against `dev` and this branch:

  | | `dev` | This branch |
  |---|---|---|
  | Aim (Hold), 1 s after switching to the pistol | 1.00 (aimed) | 0.00 (at the hip); a new press aims (1.00) |
  | Aim (Toggle), 1 s after switching | 1.00 | 0.00; one press aims |
  | Spare rounds (rifle / pistol) after 1 kill, from full | 150 / 60 | 120 / 48 |
  | After 10 kills, from full | 210 / 84 | 120 / 48 |
  | After 1 kill, from 100 / 40 | 130 / 52 | 120 / 48 |
  | After 1 kill, from 20 / 5 | 50 / 17 | 50 / 17 |
- **Not checked:** not play-tested by hand, and not seen in a live match.
- *Small side effect of bug 1's fix:* particles are now drawn after every other see-through thing at the default order, including the faint spawn-protection bubble (16% opacity, 1.5 s). Smoke behind the bubble can show over it. Before, that order depended on distances too.

### 2026-12-08 · `feat/crosshair-color`
**Status:** merged into `dev` (PR #37, merge commit `6eddf07`).

The owner asked: "[Crosshair] 1. Add the option to select the color of your crosshair."

*How the request was read:* a color setting in Options → Crosshair, next to the type and size. It offers a few presets that show well on sand and sky, and a custom color for anything else. The default stays white, so nothing changes until a player picks a color.

**What changed**
- *Options → Crosshair (`src/components/MainMenu.tsx`, `src/styles.css`):* a new **Color** row between Type and Size.
  - Six presets as round swatches: White (the default), Green, Yellow, Cyan, Red and Pink.
  - A seventh swatch with a rainbow ring opens the system's color picker for any color. While a custom color is in use, it is lit and its middle shows that color.
  - The row's label names the choice ("Green", or "Custom #FF8800").
  - The type buttons and the preview show the crosshair in the chosen color.
  - Choosing a swatch clicks like any menu button. A custom color clicks when the picker closes with a choice.
- *Settings (`src/App.tsx`):*
  - The new setting is `crosshairColor`, as "#rrggbb", saved with the others.
  - An old save without it, or a broken value, gets white (`parseCrosshairColor`).
- *Crosshair (`src/game/crosshair.ts`):*
  - New: `CROSSHAIR_COLORS`, `CROSSHAIR_COLOR_DEFAULT`, `parseCrosshairColor` and `crosshairColorName`.
  - `crosshairStyle` now also sets the fill (`--color`) and the outline (`--outline`).
  - The fill keeps the old 92% opacity, so white looks exactly as before.
  - The outline stays dark, but turns light for a dark color (luminance under 0.2), which a dark outline would hide.
- *HUD (`src/components/Hud.tsx`, `src/components/GameView.tsx`):*
  - The crosshair is drawn in the chosen color, for every type.
  - The hit markers keep their own colors.

Files: `src/game/crosshair.ts`, `src/components/MainMenu.tsx`, `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/App.tsx`, `src/styles.css`, `README.md` (Options, file list), `dustline.md` (§6, §7 item 19, this entry).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **The real game in headless Chrome**, with real mouse presses:
  - A broken saved color (`"#12345"`) loads as White.
  - Clicking Green makes the preview, the type buttons and the label green (77, 255, 94 at 92%) and saves `#4dff5e`.
  - A custom `#1a1a1a` turns the outline light (white at 75%), and the label reads "Custom #1A1A1A".
  - A custom `#ff8800` is still chosen after a reload.
  - In a match, all 5 parts of the Cross + Dot crosshair are orange.
  - Each swatch click and each custom choice made one menu click.
  - No console errors or warnings.
- **Not checked:** not play-tested by hand. The system color picker itself (its window) wasn't opened in the test; the test set the input's value.

### 2026-12-08 · `feat/menu-click-sound`
**Status:** merged into `dev` (PR #36).

The owner asked (the last of three changes):

> [Menu Sounds] Add a cool click sound when clicking in the menu

*How the request was read:*
- A short mechanical click, like a rifle's selector switch, for every button in the main menu. Deploy and Connect, the buttons that start something, get a heavier clack, like a bolt going home.
- Sliders click once when you let go, not on every step.
- Nothing plays on hover.
- The sound is synthesized like every other sound in the game, with no audio files.
- It follows the Volume setting.

**What changed**
- *`src/game/menuSound.ts` (new):* `playMenuSound(volume, 'click' | 'confirm')`.
  - **Click** (about 30 ms): a band-passed noise tick at about 3.4 kHz, a short metallic ring falling from 2.3 to 1.4 kHz, and a small knock at about 190 Hz. Then, 22 ms later, a quieter, higher tick as the lever settles.
  - **Confirm** (about 130 ms): the click, then 75 ms later a lower clack, with a 1.5 kHz noise burst, a ring falling from 900 to 500 Hz, a 130→70 Hz thump and a bright tail.
  - Each sound's pitch varies by ±6%, so repeated clicks don't sound like a loop.
  - The menu has one audio context, made on the first click (browsers allow sound only after one).
  - `sleepMenuSound()` suspends that context 0.5 s after the menu closes, so it doesn't keep an audio thread busy during a match. The next click wakes it again.
- *`src/components/MainMenu.tsx`:*
  - One click listener on the menu's root plays the sound for any enabled button: the click, or the clack for a submit button. That covers the nav, Options entries, segment and stepper buttons, key binding buttons, the crosshair type picker, Revert, Exit, Deploy and Connect.
  - Pressing Enter in the callsign box submits the form, and the browser then clicks Deploy, so it clacks as well.
  - A native `change` listener plays a click when a slider is let go. The Volume slider clicks at its new value, as a preview.
  - The press that the key-binding editor captures is kept from reaching the page, so it makes no sound.

Files: `src/game/menuSound.ts` (new), `src/components/MainMenu.tsx`, `README.md` (file list), `dustline.md` (§6, §7 item 20, this entry). Also marks `feat/menu-polish` (PR #34) and `fix/graphics-line` (PR #35) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Rendered offline** with the game's module (an `OfflineAudioContext` in headless Chrome), with no invalid samples:

  | | Peak at volume 1 | Length | Energy below 400 Hz / 1.5–16 kHz |
  |---|---|---|---|
  | Click | 0.24 | 31 ms | 43% / 57% |
  | Confirm | 0.38 | 132 ms | 66% / 13% (21% at 0.4–1.5 kHz) |

  - The click at volume 0.35 peaks at 0.085, and at volume 0 nothing is made.
  - The first version of the clack was 80% low end; it was rebalanced to sound less boomy.
- **The real game in headless Chrome**, counting the sound nodes made, with real mouse presses:
  - Play Offline, a difficulty button, More bots, Options, a key binding button and Volume each make one click (2 noise sources and 2 tones).
  - A disabled button (Fewer bots at 1 bot) makes none.
  - Dragging the time-limit slider makes one click, when it is let go.
  - The mouse press captured as a key binding makes none.
  - At volume 0 nothing plays. Setting the Volume slider back to 70% plays its preview click.
  - Deploy makes the clack (3 and 3) and starts the match.
  - In the match, the menu's audio context is suspended and the game's runs. After Leave match, the next menu click wakes it.
  - Only one menu audio context is made.
  - No console errors or warnings.
- **Not checked:** not heard by a person: the sounds were checked by their levels and spectrum, not by ear. WAV renders of both were saved for listening.

### 2026-12-08 · `fix/graphics-line`
**Status:** merged into `dev` (PR #35, merge commit `f1c84de`).

A follow-up to `fix/menu-tidy-up`, which had kept one line on Options → Graphics. The owner asked: "remove the graphics line too".

- **Options → Graphics:** removed the line "Changes are saved automatically and apply from the next match." The page is now its title and the three switches (VSync, Show FPS counter, Show frame time). The settings still apply from the next match (§7 item 16); only the line saying so is gone.

Files: `src/components/MainMenu.tsx`, `dustline.md` (this entry, and a note on the `fix/menu-tidy-up` entry).

*Verification:* `npm run build` (type-check and production build) passes on Node 22.23.2. Not play-tested by hand.

### 2026-12-08 · `feat/menu-polish`
**Status:** merged into `dev` (PR #34).

The owner asked (the second of three changes):

> [Menu Enhancement] Plese enhance the menu because it looks a bit basic. Give if a bit of effect but don't go overboard.

*How the request was read:*
- Keep the menu's layout, colours and text, and add quiet motion and depth around them.
- Nothing flashes or loops fast. The slow effects (dust, haze, sheen) stay in the background or on the logo.
- No image files, as everywhere else in the game: the dust is drawn on a canvas, and the grain is an inline SVG noise filter.
- Everything stands still when the system asks for reduced motion.

**What changed** (`src/components/MenuDust.tsx` new, `src/components/MainMenu.tsx`, `src/styles.css`)
- *Background:*
  - Dust drifts slowly through the light. A canvas draws 45 specks per million screen pixels, at most 110 (about 40 on a 1280 × 720 window). One in eight is a big, soft, out-of-focus speck.
  - The specks drift right and upwards on a light breeze, sway, and twinkle a little. Nearer specks are bigger, brighter and faster.
  - A warm haze drifts across the light (38 s each way).
  - The edges are darker (a vignette), with a faint film grain.
- *Logo:*
  - It settles in on load: it fades in, its letters close up and it comes into focus (0.9 s).
  - A slow sheen crosses "DUST" every 9 s.
  - A thin line under the subtitle draws itself in.
- *Menu items:*
  - They slide in one after another when the menu opens. The Options entries slide in when Options opens.
  - On hover, a highlight wipes across the item, the text glows faintly, and a glowing bar grows on the left: half height on hover, full height for the selected item. The bar and highlight are red on Exit.
  - The text sits where it did before; the bar replaces the old 3 px left border.
- *Panels:*
  - Sight-like corner brackets at the top left and bottom right.
  - A soft top highlight and a shadow.
  - A slightly longer slide-in (0.3 s).
- *Controls:*
  - Deploy and Connect glow on hover, with a sweep of light across them.
  - Text boxes get a soft ring when focused.
  - The segment and stepper buttons fade between states.
- *Reduced motion:* with the system's reduce-motion setting on, no animation or transition runs in the menu, and the dust is drawn once, still.

Files: `src/components/MenuDust.tsx` (new), `src/components/MainMenu.tsx`, `src/styles.css`, `README.md` (file list), `dustline.md` (§6, this entry). Also marks `fix/menu-tidy-up` (PR #33) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- `dev` (with `feat/crosshair-types` and `fix/menu-tidy-up`) was merged into the branch without conflicts.
- **Headless Chrome** (software rendering), before and after, at 1280 × 720 and 1280 × 900. The landing page, nav hover, Options, Play Online, Deploy hover, Options > Crosshair and Options > Graphics all look right.
- **Animations:**
  - Just after the menu appears, 10 animations run: haze, logo, sheen, subtitle, line, 4 menu items, panel.
  - The dust canvas changes from one half second to the next.
  - With reduced motion emulated, no animations run and the canvas stays the same.
- **Cost:** with the menu open for 5 s, the page used 13 ms of script time and 88 ms of tasks in all (the old menu: 0). Software rendering is slower than a real GPU.
- No console errors or warnings.
- **Not checked:**
  - Not seen by hand on a real screen.
  - The dust and grain may look a little different on a high-DPI display: the canvas is capped at 1.5 × the pixel ratio.

### 2026-12-08 · `fix/menu-tidy-up`
**Status:** merged into `dev` (PR #33).

The owner asked (second of two changes, after `feat/crosshair-types`):

> [Menu Tidy-Up]
> - From the main meu please remove the 'move - Enter Select' text including the up and down arrows
> - Options -> Controls please remove the descriptive text. The 'click on action...' , remove that
> - Options -> Croshair just remove the whole text from there
> - Options -> Graphics. Remove all of of the extra text from all from all 3 options

What was removed (`src/components/MainMenu.tsx`, `src/styles.css`):
- **Main menu:** the "↑ ↓ move · Enter select" line under Exit, and its `.menu-hint` style. Only the text is gone: the Up and Down arrows still move between entries and Enter still selects (the README still says so).
- **Options → Controls:** the paragraph above the key list ("Click an action, then press a key or mouse button for it…"). The page now opens on the key list. The messages that appear when something happens stay: the note when a key is swapped, the Ctrl / Cmd warning, and the "Press a key or mouse button / Esc cancels" box while binding.
- **Options → Crosshair:** the paragraph under the preview. The labels of the controls stay ("Type Cross", "Size 100%").
- **Options → Graphics:** the explanation under each of the three switches (VSync, Show FPS counter, Show frame time). Each row is now its label and the Off / On buttons, centred on one line. *Kept:* the page's one-line "Changes are saved automatically and apply from the next match." It isn't part of any of the three options, and it says when the change takes effect. It is one line to remove if it should go too. (The owner asked for it to go too: removed in `fix/graphics-line`.)

Files: `src/components/MainMenu.tsx`, `src/styles.css`, `dustline.md` (this entry). Also marks `feat/crosshair-types` (PR #32) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Preview** (a page outside the project built from the branch's real `MainMenu`, in headless Chrome): screenshots of the main menu, Options → Controls, Options → Crosshair and Options → Graphics show none of the removed text, and nothing else moved apart from the Graphics rows, now one line each.
- **Not checked:** not play-tested by hand.

### 2026-12-08 · `feat/crosshair-types`
**Status:** merged into `dev` (PR #32, merge commit `8add5cf`), after merging `dev` into the branch for PR #31 (`feat/match-settings`; only a comment in `App.tsx` and this change log conflicted).

The owner asked (first of two changes, each merged into `dev` before the next):

> [Crosshair] - Add multiple crosshair types that the player ccan choose from

*Interpretation:* the owner was away and asked for the recommended choice wherever something was open. The owner had earlier asked for the centre dot to be removed (`feat/crosshair-size-body`), so the default stays the four lines with no dot, and the dot types are opt-in.

**Six types (`src/game/crosshair.ts`)**
- **Cross** (the default, unchanged), **Cross + Dot**, **T** (no top line), **Circle**, **Circle + Dot** and **Dot**.
- Each type is a list of parts: four lines (`n`, `s`, `e`, `w`), a circle (`ring`) and a dot. The `Crosshair` component (`Hud.tsx`) draws the type's parts, so a new type is one line in `CROSSHAIR_TYPES`.
- **Spread:** the circle sits on the edge of the gap, so it widens with the gun's spread exactly as the lines move apart. The dot stays put.
- **Size** (the existing 33–100% slider) applies to every type: line length, gap and circle shrink with it. Lines and the circle stay 2 px thick. The dot is 4 px at full size and 3 px at the smallest, rounded to whole pixels; at 2.6 px (unrounded, 66%) it rendered faint.
- **Look:** the circle is white with the same dark outline as the lines, inside and out, so it shows against sky and sand.

**Options → Crosshair (`MainMenu.tsx`, `styles.css`)**
- A **Type** row above the size slider: one square button per type, each showing that crosshair at a fixed size so they compare at a glance, with the chosen one outlined in sand. The row's label names the chosen type ("Type Circle + Dot"), like "Size 66%". Each button has its name as a tooltip and for screen readers (`role="radio"`).
- The preview shows the chosen type at the chosen size. The page's text now mentions that the circle opens up too.

**Saving (`App.tsx`):** the type is saved straight away as `crosshairType`, next to `crosshairSize`. `parseCrosshairType` gives an old save without it (or a hand-edited unknown value) the Cross. `GameView.tsx` passes it to the HUD.

Files: `src/game/crosshair.ts`, `src/components/Hud.tsx`, `src/components/MainMenu.tsx`, `src/components/GameView.tsx`, `src/App.tsx`, `src/styles.css`, `README.md` (Options, file list), `dustline.md` (§6 file map, §7 item 19, this entry). Also marks `fix/performance-findings` (PR #30) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Preview** (a page outside the project built from the branch's real `MainMenu` and `Crosshair`, in headless Chrome):
  - *Options → Crosshair:* the six type buttons show their crosshairs. Clicking **T** outlines it, the label reads "Type T", and the preview switches to a T at the chosen 66%.
  - *Every type at 100% (still and with a wide spread), 66% and 33%:* the lines and the circle open up together, the dot stays crisp at every size, and the default Cross looks exactly as before (10 px lines, no dot).
- **Not checked:** not play-tested by hand, and not seen in a live match. The HUD uses the same `Crosshair` component as the preview, and the type reaches it through the same props as the size (type-checked).

### 2026-12-08 · `feat/match-settings`
**Status:** merged into `dev` (PR #31).

The owner asked (the first of three changes, each merged into `dev` before the next starts):

> [Game Mods] Under 'Play Offline' i would like to add the option add the time and also the kill limit. You can't go lover than 1 minute and more than 30 minutes. You can't select lower than 5 kills and no more than 100 kills

*How the request was read:* these are two settings for the match you host with Play Offline, next to the bot setup. They are sent the same way as the bot list and apply in the same cases. Play Online keeps the server's rules.

**What changed**
- *Menu (`src/components/MainMenu.tsx`, `src/styles.css`):* Play Offline has two sliders under the callsign, side by side:
  - **Time limit**, 1–30 minutes in whole minutes (default 5);
  - **Kill limit**, 5–100 kills (default 20).

  Each shows its value and its two ends. The header line under the logo now shows the chosen limits ("FIRST TO 45 KILLS OR 12 MINUTES"), and the bots note says the limits apply like the bot choices.
- *Settings (`src/App.tsx`):*
  - The new setting is `match: { minutes, killLimit }`, saved with the others.
  - An old save without it gets the defaults.
  - A broken value is rounded and kept within its limits; a missing or invalid one takes its default.
- *Rules (`shared/constants.ts`):* `MatchRules`, `DEFAULT_RULES` (5 min, 20 kills, from the old `MATCH_TIME` and `KILL_LIMIT`), the limits `MIN_/MAX_MATCH_MINUTES` and `MIN_/MAX_KILL_LIMIT`, and `parseMatchRules`. The menu, the saved settings and the server all check values with `parseMatchRules`.
- *Network (`shared/protocol.ts`, `src/game/Network.ts`):* `join` carries `rules?` next to `bots?`. `welcome {killLimit}` now sends the lobby's limit instead of the constant, so the HUD's "FIRST TO N" is right, also for a friend who joins later.
- *Server (`server/game.ts`, `server/index.ts`):*
  - The first human on an empty server sets the lobby's rules, as with the bot list. Anyone else's are ignored.
  - Without rules (Play Online, or an older client) the lobby uses the defaults.
  - The match timer and the kill check use the lobby's rules.
  - The "new lobby" log line shows them.

Files: `shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `server/index.ts`, `src/game/Network.ts`, `src/App.tsx`, `src/components/MainMenu.tsx`, `src/styles.css`, `README.md`, `dustline.md` (§2, §4 Protocol and Match flow, §5 Match, this entry).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Checking values:** `parseMatchRules` was run on 11 inputs (run from outside the project).

  | Input | Result |
  |---|---|
  | 0 min / 1 kill | 1 min / 5 kills |
  | 45 min / 500 kills | 30 min / 100 kills |
  | 7.6 min / 33.2 kills | 8 min / 33 kills |
  | text, NaN or ±Infinity | the defaults |
  | no object at all | none, so the server uses its defaults |

- **The real server `Game`** with 8 Hard bots (run from outside the project):
  - 1 min and 100 kills: the first snapshot says 60 s left, and the match ends at 60.0 s.
  - 30 min and 5 kills: 1,800 s left, and the match ends when a bot reaches 5 kills, at 34.9 s.
  - No rules sent: 20 kills and 300 s.
  - A second human joining with other rules doesn't change the lobby's.
- **The real game in headless Chrome:**
  - A saved `{minutes: 99, killLimit: "x"}` loads as 30 min and 20 kills.
  - Moving the sliders to 12 and 45 updates the labels and the header line and is saved; it is still there after a reload.
  - Deploying starts a match whose timer shows 11:57 after about 3 s, with "FIRST TO 45" on the HUD. The server logged "first to 45 kills or 12 min".
  - No console errors or warnings.
- **Not checked:** not play-tested by hand.

### 2026-12-08 · `fix/performance-findings`
**Status:** merged into `dev` (PR #30, merge commit `64f785e`), after merging `dev` into the branch for PR #29 (only this file conflicted: both added a known issue 17, so this one's became 18, and a change log entry).

The owner asked for a short performance review ("This shouldn't be a demanding game"). It found five issues. The owner then asked:

> please fix all of them also plese include 6. When a bullet hits something the sound is the same no matter how far or close the object is.

*What the review found:* the GPU had plenty of headroom (about 1.4 ms a frame here). The cost was on the CPU side: about 90% of a frame's CPU time went to three.js handing draw calls to the GPU. The sun's shadow map covers the whole arena, so every object that casts a shadow is drawn into it every frame, near or far.

**1. Soldiers cast fewer shadows (`Soldier.ts`, `parts.ts`)**
- **The problem:** each soldier is about 44 meshes, and every one of them cast a sun shadow, down to the glasses and the soles.
- **The fix:** only the big shapes that make the silhouette cast one: the cloth, plate carrier, pack, boots, helmet, skin and the rifle's body.
  - The face, glasses, patches, pads, gloves, soles and the like no longer cast. They are a few centimetres, a few texels of the sun's map at most.
  - Shadow casters per soldier: 18, down from about 43. They still receive shadows as before.
- `PartBuilder.build` now takes, instead of true or false, a choice per material for which meshes cast.
- Your own body (PR #29) is the same model, so its shadow follows the same rule.

**2. Shaders compile while the match loads (`Engine.ts`, `muzzleFlash.ts`, `Effects.ts`)**
- **The problem:** three.js compiles a material's shader the first time it is drawn. So the first shot, the first blood, the first time a wall came into view or the first switch to the pistol each stalled a frame mid-match. Here that was 10 to 17 ms; it is longer where shaders compile slowly, as on Windows.
- **The fix:**
  - **At load:** every shader in the level and the first-person view is compiled while the match loads (`renderer.compile`). This includes hidden objects, so a hidden tracer and a hidden blood splatter are kept in the scene for it.
  - **Soldiers:** each soldier's shaders are compiled when they join, and your own body's (PR #29) when it is made.
  - **Muzzle flashes:** they now start with a flame texture. Without one, the shader compiled at load wasn't the one a shot uses.
  - **Shadow shaders** aren't covered by `renderer.compile`, so the flash's light draws its shadow once, dark, over the whole map at load, and again around each soldier who joins.
- **A bug fixed along the way:** the flash light's shadow range was never applied. three.js only updates the shadow camera when the light's distance changes it, so it kept its default range of 500 m instead of 10 m. Each flash drew more into its shadow than it needed. The range is now set properly.

**3. VSync off no longer stalls (`graphics.ts`)**
- **The problem:** uncapped, the game handed frames to the GPU faster than it drew them. They piled up until Chrome stopped the page for a whole refresh to catch up: about 40 stalls a second of up to 17–21 ms. The FPS counter looked high, but the game stuttered.
- **The fix:** the loop puts a fence (a GPU marker) after each frame. At most 4 frames may wait for the GPU at once; past that, a turn is skipped until the oldest is drawn.
  - A fence's state only changes between tasks, so this never spins or blocks.
  - VSync on is unchanged.
  - A first version waited for each frame to finish. That capped the game at about 121 FPS here, because Chrome only updates a fence's state about twice per refresh.

**4. Bullet holes are one draw call (`Effects.ts`)**
- **The problem:** each of up to 120 bullet holes was its own mesh, so its own draw call.
- **The fix:** they are now one instanced mesh, which draws all of them in one call. They look the same, and the oldest are still reused first.

**5. The level is merged (`World.ts`)**
- **The problem:** the level never moves, but each of its 63 boxes, 64 container door bars, 26 hills and 14 ruins was its own mesh: 167 in all. Each was a draw call on screen, and the boxes another in the sun's shadow map.
- **The fix:** the boxes are merged into one mesh per material (13: five kinds and eight container colours). The door bars, hills and ruins are merged into one mesh each. That makes 16 meshes in all.
  - Hits and surfaces still come from `MAP_BOXES`, not from these meshes, so gameplay is unchanged.
  - The boxes' shading uses world height, which merging doesn't change.

**6. Bullet impacts sound near or far (`Audio.ts`)**
- **The problem:** the impact sound faded in a straight line over its whole 60 m range. An impact 15 m away was only 4.4 dB quieter than one 2 m away, so near and far sounded alike.
- **The fix:**
  - **Loudness** (`impactLoudness`): full within 3 m, then half as loud each time the distance doubles, as sound spreads in open air (−6 dB). It fades out over the last quarter of the range. 2 m to 15 m is now 14 dB quieter.
    - Within 3 m it is at most 0.9 dB louder than before, so close impacts don't clip.
  - **Muffling** (`impactCutoff`): a low-pass filter takes the highs first, as air and ground do. Its cut-off halves every 18 m beyond 3 m.
  - **Delay:** the delay of sound (3 ms a metre) is no longer capped at 0.15 s, so a far impact is heard as late as it should be.

*Measured:* headless Chrome on the real GPU (Apple M4 Pro, ANGLE on Metal), 1920×1080, the built game against the real server. The comparison is with `dev` as it is now (`a5484fb`, with PR #29). The test scene: 8 scripted soldiers standing 6–25 m in front of a fixed camera, firing continuously.

| | `dev` | this branch |
|---|---|---|
| CPU per frame, VSync on | 3.22 ms | 2.41 ms (−25%) |
| Draw calls per frame, screen | 635 | 413 |
| Draw calls per frame, sun shadow map | 454 | 177 |
| Draw calls per frame, flash light's shadow | 320 | 45 |
| JS memory allocated | 39 MB/s | 25 MB/s |
| Shader compile stalls from match start, firefight | 1 (20.7 ms) | 0 |
| Shader compile stalls in the first 10 s, 1 bot | 2 (10.8 ms, 9.2 ms) | 0 |
| VSync off, firefight | 368 FPS | 574 FPS |
| VSync off, 1 bot: frames over 8 ms in 10 s | 380 | 0 |
| VSync off, 1 bot: slowest frame (HUD) | 30.0 ms | 2.3 ms |

- With 1 bot and VSync off, the frame rate stays about the same (800–1,100 FPS on the HUD counter).

Files: `src/game/Soldier.ts`, `src/game/parts.ts`, `src/game/Engine.ts`, `src/game/muzzleFlash.ts`, `src/game/Effects.ts`, `src/game/graphics.ts`, `src/game/World.ts`, `src/game/Audio.ts`, `dustline.md` (§6 file map, §7 item 18, this entry).

*Verification:*
- `npx tsc --noEmit` and `npm run build` pass on Node 24.23.0.
- **Impact sound unit check** (outside the project), passing:
  - the loudness never rises with distance;
  - full (1) at 3 m and half at 6 m;
  - silent from 60 m;
  - 2 m to 15 m is −14 dB, against −4.4 dB before.
- **Side-by-side screenshots of `dev` and this branch**, from the same spawn (the server's random numbers fixed): the same pictures.
  - The level, container door bars and distant ruins are unchanged.
  - A soldier's shadow on a wall keeps the same silhouette, with rifle, arm and helmet.
  - Bullet holes appear and look the same.
  - Blood splatters on walls and the ground still show and spread.
  - The flash light's shadow still draws when soldiers fire nearby.
  - No errors in the console.
- **Not play-tested by hand**, and not measured on a weaker GPU or on Windows. The impact sound was checked by its levels, not by ear.

### 2026-12-08 · `feat/crosshair-size-body`
**Status:** merged into `dev` (PR #29).

The owner asked:

> [Crosshair] 1. Add the option to make the crosshar larger or smaller. The way it is now should be the largest and 1/3 of how it is now should be the smallest. 2. remove the center dot from the crosshair
>
> [Player] 1. The player should be able to see it's body when he looks down.

*How the request was read:*
- **Crosshair size** is a percentage: 100% is the crosshair as it was, and 33% (a third) is the smallest.
- **The whole crosshair shrinks**: the line length and the gap between the lines. The gap still widens with the gun's spread, by a third as much at 33%.
- **The lines stay 2 px thick** at every size. A third would be under a pixel, which looks faint and blurry.
- **"See your body"** means your torso, legs and boots, as in shooters with full-body awareness. The arms and the gun you already see are the first-person ones.

**Crosshair (`crosshair.ts`, new; `Hud.tsx`, `MainMenu.tsx`, `App.tsx`, `GameView.tsx`, `styles.css`)**
- **The center dot is gone.** The crosshair is four lines around a gap.
- **Options → Crosshair**, a new page between Field of View and Graphics. It has:
  - a **Size** slider from 33% to 100% (default 100%);
  - a **preview** of the crosshair at that size, over sky and sand, with the gap of a rifle held still on a 1080p screen.
- **Saving:** the setting is saved straight away as `crosshairSize`. `parseCrosshairSize` gives an old save without it 100%, and keeps a hand-edited value within 33–100.
- **The crosshair is now a `Crosshair` component**, shared by the HUD and the preview. Its line length and gap are CSS variables (`--len`, `--gap`) worked out by `crosshairStyle`.

**Your body (`Soldier.ts`, `Engine.ts`, `World.ts`)**
- **The model is the same soldier the other players see**, made from the first state message, which has your name and colour. So your skin tone, look and team colour match what they see.
- **The torso and legs are drawn.** The legs walk, run, sprint, strafe, crouch and jump with your real movement. The model is placed exactly where you are each frame, with none of the smoothing other players get.
- **Your head, arms and rifle cast your shadow without being drawn.** They sit on a new `SHADOW_ONLY_LAYER`, which the sun's shadow camera draws and the main camera doesn't. So your shadow is a whole soldier, head and rifle included, with no head or arms floating in front of you.
- **Set back from the camera.**
  - **The problem:** with the camera right over the chest, looking down showed mostly the top of the plate carrier and its pouches, very close, and the legs were hidden behind them.
  - **The fix:** the body stands 0.06 m behind the camera, and up to 0.34 m as you look straight down (`OWN_BODY_BACK`, `OWN_BODY_TIP`), as if your head tipped forward on your neck. Your eyes are then over the front of the chest rig, so you see the rig at the bottom of the screen and your legs and boots beyond it.
  - **Not read as walking:** the offset moves a holder (`ownRig`), not the model, so looking down doesn't count as moving backwards.
- **Less lean.** Your own body leans into a run or a crouch 35% as much as other soldiers (`OWN_LEAN`). A full lean brought the chest up under the camera.
- **Death and respawn:** the body is hidden while you are dead, because the death camera drops to where it stood. At the next spawn it appears standing, with no burst of speed from the jump to the new spot.
- **Looking straight ahead you don't see it**, so the normal view is unchanged.

Files: `src/game/crosshair.ts` (new), `src/game/Soldier.ts`, `src/game/Engine.ts`, `src/game/World.ts`, `src/components/Hud.tsx`, `src/components/MainMenu.tsx`, `src/components/GameView.tsx`, `src/App.tsx`, `src/styles.css`, `README.md`, `dustline.md` (§6 file map, §7 items 11, 13 and 17, this entry).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- **Renders** of the real `World`, `Weapon` and first-person `Soldier` at 1280×720 and the default 90° field of view, set up as the engine does:
  - looking straight ahead: no body in view;
  - 35° and 60° down: only your shadow (your feet are below the bottom of the screen);
  - 83° down: your legs and boots, the chest rig at the bottom edge;
  - walking, strafing and crouched, looking down: the striding legs, and the knees when crouched;
  - your shadow has a head and a rifle in every view.
- **Headless Chrome against the built game and the real server**, 12 checks, all passing:
  - **Options:** there is a Crosshair page. Its slider runs from 33 to 100, and an old save starts at 100. The preview has 10 px lines and no dot. Dragging to 33 saves 33, the label reads 33%, and the lines shrink to 3.3 px while staying 2 px thick. 66 saves too. A saved 5 loads as 33.
  - **In a match** at 50%: the crosshair has 5 px lines, four lines and no dot. Looking down shows your legs and boots and your shadow (screenshot).
  - **Death and respawn:** after a second test client kills the player, the death camera shows no part of your body. After respawning, looking down shows the body again, standing.
  - No errors on the page.
- **Not play-tested by hand.**

### 2026-12-08 · `feat/graphics-settings`
**Status:** merged into `dev` (PR #28), after merging `dev` into the branch to resolve conflicts with PR #27 (only this file conflicted: both added a known issue 15 and a change log entry, and this one's item became 16).

The owner asked:

> [Graphics] Under Options please cratea a Graphics settings and there: 1. Add a vsync toggle 2. Ad a show fps counter and a frametime counter

*How the request was read:*
- **VSync in a browser.** A web page can't turn off the screen's vsync. Browsers always show whole frames, so the picture can't tear. What the game can control is its own frame cap. Until now it drew one frame per screen refresh (`requestAnimationFrame`).
- So **VSync off removes the cap**: the game draws frames as fast as the computer can, and each refresh shows the newest one. This is the part of "vsync off" a browser allows: what you see is a little more up to date, at the cost of more power and heat. The menu says so.
- **Two separate switches.** The FPS counter and the frame time counter can each be turned on alone.
- **Frame time** is the time between frames: the average over half a second, plus the slowest frame in that half second, so a stutter shows even when the average looks fine.

**Menu (`MainMenu.tsx`)**
- A new **Options → Graphics** entry, between Field of View and Volume.
- It has three Off / On switches, each explained under its name: **VSync** (default On), **Show FPS counter** (default Off) and **Show frame time** (default Off).
- The settings are saved straight away as `graphics: { vsync, showFps, showFrameTime }`.
- They apply from the next match, like the field of view (Options are only in the main menu).
- `parseGraphics` sets anything missing or not true/false to its default, so old and hand-edited saves load safely.

**Frame loop and counters (`graphics.ts`, new; `Engine.ts`, `Hud.tsx`)**
- **`FrameLoop` runs the game's frames.**
  - VSync on: once per refresh (`requestAnimationFrame`), as before.
  - VSync off: the next frame is booked as soon as one ends, by a message to itself. Unlike `setTimeout(0)`, this isn't held back to 4 ms.
  - A hidden tab always waits for a refresh, which the browser pauses there, so an uncapped game doesn't burn power in the background.
  - Each frame is booked before it runs, as before, so an error in one frame doesn't stop the game.
- **`FrameStats` measures frames** in half-second windows: FPS, average frame time and the slowest frame. A gap over 0.5 s (a hidden tab) starts a new window instead of counting as a frame.
- **The HUD counters** show in a small panel in the top-left corner, for example `144 FPS` and `6.9 ms · max 9.8`. They show dashes until the first half second has been measured.

**Weapon sway (`Weapon.ts`)**
- **The problem:** sway followed the mouse movement *per frame*. At a higher frame rate each frame's movement is smaller, so sway shrank: at 300 FPS it would have been a fifth of what it is at 60. This already made it weaker on 144 Hz screens, and VSync off would have made it near zero.
- **The fix:** sway now follows mouse *speed*. It is scaled so 60 FPS is exactly as before.

Nothing else in a frame depends on the frame rate:
- movement, recoil, aiming and the gun's motion are all scaled by the frame time;
- ragdolls use a fixed step;
- network input is sent at a fixed rate (`INPUT_RATE`), not once per frame;
- the HUD updates 20 times a second whatever the frame rate.

Files: `src/game/graphics.ts` (new), `src/game/Engine.ts`, `src/game/hud.ts`, `src/game/Weapon.ts`, `src/components/MainMenu.tsx`, `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/App.tsx`, `src/styles.css`, `README.md`, `dustline.md` (§6 file map, §7 item 16, this entry).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Unit checks** (outside the project), all passing:
  - `parseGraphics`: missing, null, partial and non-boolean saves.
  - `FrameStats` at a steady 60 FPS: reads 60 FPS and 16.7 ms.
  - `FrameStats` with a 50 ms hitch: shows max 50.0.
  - `FrameStats` after a 3 s pause: starts a fresh window, so 144 FPS reads as 144 with no 3 s "frame".
- **Headless Chrome against the built game and the real server**, all 21 checks passing:
  - **Menu:** Options lists Controls, Mouse Sensitivity, Field of View, Graphics, Volume. The panel opens with VSync on and both counters off. The switches change, are saved straight away, and are kept after a reload.
  - **VSync off:** about 1,000 FPS at 1.0 ms, max about 16 ms (headless Chrome on this Mac). Both counters show.
  - **Hidden tab:** the uncapped loop stops (0 frames a second while hidden) and resumes when the tab is shown again (about 970 a second). The counters keep updating.
  - **Leave match:** the loop stops.
  - **VSync on:** a steady 60 FPS with no uncapped loop. With only the FPS counter on, only it shows.
  - **Counters off:** nothing in the corner.
  - **Broken save:** a hand-edited save with invalid values loads the defaults.
  - No errors in the console.
- **Not play-tested by hand.** In particular, how much more responsive VSync off feels on a real screen isn't measured.

### 2026-12-08 · `feat/heads-cocking-impact`
**Status:** merged into `dev` (PR #27).

The owner asked for everything below without questions (taking the recommended choice for any), then a commit, push, PR and merge into `dev`:

> [Pre checks] check if dev is the same as main - if not create PR that targets merging dev into main - do the merge and close the PR - do a git pull on both the dev and main branches. [Graphic enhancements] 1. Make the heads look a bit more realistic. 2. When reloading, if ther wasn't any bullet in the chamber when reloading i would like to see cocking animation. Do the same for both the reifle and the pistol. [Bugs - Ragdoll] 1. Sometimes when a headshot happens the enem is direclty on he floor with no ragdoll effect. [Bullets] 1. Bullets need to have a slightly bigger impact when hitting an enemy. For example keep in mind that the pistol will hit a little lighter than the rifle. We will implement a caliber based impact in the fuutre so the damage is not done wby the actuall gun but by the bullet. [Code-Review] 1. When all of the above are done please use the skill /code-review and go ahead and fix the most feasable

**Pre-checks.** `dev` was ahead of `main`, so `dev` was released into `main` with PR #26 (merge commit `0c48914`, PR closed by the merge). Both local branches were then brought up to date, and their trees were checked to be identical.

*How the request was read:*
- "Heads" means the other soldiers' heads (your own first-person view has none).
- "Cocking" applies to a reload from empty, which is exactly when no round is chambered (the game counts the chambered round in the magazine). A tactical reload keeps its round and stays as it was.
- "Impact" means how hard a hit visibly shoves a body, alive or dead. Damage stays as it is. The impact belongs to the round, not the gun, so the planned caliber-based damage can use the same table.

**More realistic heads (`src/game/soldierHead.ts` new, `src/game/Soldier.ts`)**
- *A sculpted head* replaces the boxes and spheres. It is one surface on a grid of azimuth × height, 44 × 50, with more columns round the face and more rows across it:
  - the cross-section is squarer at the front than at the back, and the width follows a profile that narrows to the jaw and chin;
  - the face is shaped by smooth bumps and hollows: brow ridge, eye sockets, nose with nostrils, philtrum, cheekbones and the hollows under them, lips, a mouth line, the fold under the lip, chin and temples.
- *Eyes* sit deep in the sockets: off-white eyeballs, dark irises looking ahead, and upper and lower lids, so only an almond of each eye shows.
- *Layers grown over the skin:* lips, eyebrows, short hair at the sides and nape, and facial hair. Each layer keeps only the triangles where it grows.
- *A look per soldier, from the name* (`headLook`), so a player keeps theirs:
  - facial hair: clean-shaven 30%, stubble 25%, short beard 25%, full beard 20%. Even a clean shave leaves a faint shadow.
  - tinted wraparound glasses (45%), shaped with a notch for the nose;
  - a headset with a boom mic (70%), otherwise ears;
  - hair colour from 5 (dark skin tones get the two darkest).
- *Helmet:* a high-cut shell clear of the skull, with a rolled rim, the team band, side rails, a night-vision mount and velcro patches, plus a chin strap and buckle.
- *Cost:* the head is about 12,100 triangles, and a whole soldier about 22,200 (13,000 on `dev`). The first version was 19,900 for the head alone; the grid and the helmet were coarsened until a close-up showed no difference. A soldier has 46 meshes (40 on `dev`).
- The hit flash on a wounded soldier is gentler (emissive 0.35, was 0.8), so a hit no longer washes the face out white.

**Cocking from empty (`src/game/Weapon.ts`)**
- *Rifle:* after seating the magazine, the hand reaches over the top of the receiver, hooks the charging handle and pulls it all the way back (6.5 cm). Then it lets go, and the bolt slams forward. This replaces the slap on the bolt catch, which could hardly be seen.
- *Bolt carrier:* the carrier now shows in the ejection port as a moving part:
  - it locks back when the magazine runs dry, leaving the port half open;
  - the charging handle picks it up on the way back;
  - it cycles with every shot.
- *Pistol:* the hand hooks its fingers over the rear serrations of the locked-back slide. It pulls the slide to the end of its travel (4.2 cm; it locks at 2.4 cm), lets go with a flick, and the slide flies home.
  - The slide now moves with the hand from where it is locked. Before, it stayed put until the hand had travelled 2.2 cm, and then moved only 8 mm.
  - The barrel now shows out of the front of the slide when it is back.
- *Seen from where you look:* while it is worked, the gun is turned and canted so the slide or charging handle moves across your view. Before, it moved along the line of sight, where its travel was a few pixels.
- *Forearm:* reload keys can now set which way the forearm runs (`f`). A hand turned palm down over the gun would otherwise have swung the arm up and across the screen; this way the elbow stays low beside the body. Keys that don't set it turn the forearm with the hand, as before. The new blend between keys stays within 1.4° (rifle) and 4° (pistol) of the old one, so the magazine changes look the same.
- The timing still matches the reload sounds (bolt back at 0.8, home at 0.88 of the reload).

**Headshot ragdoll fix (`src/game/Soldier.ts`, `src/game/ragdoll.ts`)**
- *What was wrong:* from the side the ragdoll was fine, but from the shooter's view a headshot victim fell straight away along the line of sight. It reached the floor in about 0.37 s, faster than free fall, so it seemed to drop. When the victim was walking towards the shooter, its own speed cancelled the push and the body folded in place.
- *The fall now comes from the killing hit* (`deathVelocities`):
  - The body topples along the bullet's path, turned 30–55° to one side: the side of the body the bullet struck, or a random side for a central hit.
  - The near shoulder is driven back and the far one forward, so the body twists as it goes.
  - A push is centred on the hit (the head, or the spine or legs at the hit's height), stronger for a headshot (3.8 against 2.8, × the round's impact).
  - The knees buckle forward and the hips sink.
  - The body's own speed still carries in (at most 7 m/s, × 0.85).
- *Muscle tone* (`ragdoll.ts`): for the first 0.45 s the limbs are pulled gently back towards the pose at death, fading out. A body sags instead of dropping like a rope. The arms and the rifle get the full pull, the legs about half, the head none.
- *Speed limit:* no point of a body moves faster than 12 m/s. A body that started inside a box used to be flung up to 400 m; the worst case is now about 10 m.

**Bullet impact by caliber (`shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`)**
- *Calibers:* each gun names its round, and the round has an impact: 5.56×45 mm (M4) 1, 9×19 mm (M9) 0.7. Damage is unchanged and still set per gun.
- The server's `hit` message now carries where the bullet struck (`at`) and the round (`caliber`).
- *Hit reactions:* a living soldier now reacts to each hit through damped springs (stiffness 110, damping 12) kicked by the hit, all scaled by the impact. The reactions:
  - the trunk pitches away from the shot;
  - it rolls and twists by where the bullet struck (a hit on the right shoulder turns that shoulder back);
  - a headshot snaps the head back and to the side (and moves the trunk less than a body hit);
  - the body dips (more for a leg hit) and is shoved a few centimetres along the shot.

  This replaces the old flinch, which was the same for every hit.
- *Kept on the hitbox:* the shoulders and head take back 65% of the trunk's jolt (`UPPER_STEADY`), so the torso shows the hit while the head stays near the server's head sphere, which doesn't move (radius 0.24 m). The drawn head moves at most 0.15 m from where it would be (rifle hit to the chest from the front; 0.11 m for the pistol, 0.15 m for a headshot that doesn't kill).
- *Your own view:* when you are hit, it kicks up 0.014 rad × impact (× 1.5 for a headshot, was 0.012 for any hit) and a little to the side, within the recoil's 0.22 rad cap.
- Death falls use the impact too, so a pistol kill shoves the body less than a rifle kill.

**Code review (`/code-review`, as asked)** found 8 issues. All 8 were fixed:
- *Important:* a soldier killed while a hit reaction was still playing kept that pose in its ragdoll for good. The ragdoll takes its neck and torso limits from the pose it starts in, so a head snapped back by an earlier hit stayed bent. The reactions are now dropped before the ragdoll reads the pose; the killing hit's push is in the death velocities.
- *Important:* on a running target, the reaction and the fall followed the way it ran, not where it was hit. The hit point was measured from the drawn body, which trails the server's position by up to half a metre. It is now measured from the server's position.
- *Important:* the drawn head moved up to 0.24 m off the server's head sphere on a rifle body hit, and 0.38 m on a headshot that didn't kill, so a shot at the head you saw could miss. It is now 0.15 m at most (*Kept on the hitbox*, above).
- *Minor:*
  - a flinch could push the view past the recoil cap;
  - a client talking to an older server (no `at` or `caliber` in `hit`) would have thrown on every hit; it now treats the hit as unshoved, at impact 1;
  - the bolt carrier's steel surface map was squeezed up to 50 times along its length;
  - two comments were out of date.

Files: `shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/soldierHead.ts` (new), `src/game/ragdoll.ts`, `src/game/Weapon.ts`, `README.md` (gameplay, layout), `dustline.md` (§5 calibers, §6, §7 items 14 and 15, this entry).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- **Renders** in headless Chrome with software rendering, using the game's own modules at fixed time steps:
  - *Heads:* four soldiers with different looks (clean-shaven, stubble, full beard, glasses or not, headset, skin tones), from the front, three-quarters, the side and 8 m away, compared after each change.
  - *Hit reactions:* a rifle and a pistol hit to the right side of the chest, and a rifle headshot that doesn't kill, from the front and the side, before and after the hitbox fix. The pistol's reaction is visibly smaller. The head's drift was measured for rifle and pistol hits from the front and the side (numbers above).
  - *Death falls:* headshots and body shots from the shooter's view and from the side, standing, walking towards the shooter and crouched. Before the fix they dropped away; now they fall with a visible twist to one side.
  - *Reloads:* both guns through empty and tactical reloads, in the first-person view at the game's 75° viewmodel field of view, and from outside cameras to check the hand on the charging handle and the slide, and the bolt carrier in the port (locked back, pulled back, home).
- **Ragdoll probes:**
  - 260 deaths right behind sandbags, crates and barriers and next to walls (standing and crouched, head and body shots, two distances from the cover). None was suspect: no head below 0.5 m above its floor within 0.2 s, no jump in the first frames, all ragdolls. Standing victims' heads took 0.40–0.52 s to fall to 0.5 m. Crouched victims took 0.23–0.25 s after a headshot (they start low) and 0.52–0.68 s after a body shot.
  - A body killed 0.1 s after a headshot that didn't kill starts its ragdoll with the same neck length as one killed by a single shot (0.2302 m both).
  - A target running sideways at 5.5 m/s (drawn 0.30 m behind the server's position), hit on its left shoulder, twists that shoulder back like a standing target does (0.19 against 0.27 rad, the same way).
  - Starting inside a box: about 10 m at most (was 400 m).
- **Not checked:**
  - Not play-tested by hand.
  - Not tried on a real GPU: the 22,000-triangle soldiers' cost wasn't measured.
  - The hit reactions and falls were judged from renders, not in a live match against moving players.

### 2026-12-07 · `feat/realism-pack`
**Status:** merged into `dev` (PR #25).

The owner asked, while away for a few hours, for the recommended choice on any open question, then commit, push, a PR and a merge into `dev`:

> [Bot inteligence] 1. Crounching capabilities when it's necessary. [Blood effects] 1. the blood looks good but i would like for a bit darker blood 2. the splashes i would like for them to be a bit more real [Effects] 1. bullets sounds for when hitting diferent objects. Diferent sounds for when hitting the the wall, stone, metal, lumber [Players] 1. I would like for the players to look even more realistic. 2. The running effect should be bit more real

*How the request was read:*
- Crouching is "necessary" when it gains something. That means hiding behind low cover (sandbags are 1.0 m, crates and barriers 1.1 m) while unable to shoot, shooting over that cover, and kneeling to steady the aim in a long fight in the open. Bots stand to move, and they stand to fight up close, where moving matters more.
- The level's materials map to the four sounds asked for:
  - the perimeter's block walls are "wall" (masonry);
  - concrete walls and jersey barriers are "stone";
  - containers are "metal";
  - crates are "lumber".

  Sandbags and the ground get a fifth, soft sound.
- "Players" means how other players and bots look and move. Your own first-person gun and hands are unchanged.

**Bots crouch (`server/bot.ts`, `server/hardBot.ts`, `server/nav.ts`)**
- *Low cover:* the bot's spot counts as low cover when two things hold:
  - a crouched body (0.9 m) is hidden from every enemy it knows about;
  - standing (chest at 1.2 m), it can see over to at least one of them.
- *In low cover:*
  - When it can't shoot (reloading, switching guns, empty), it crouches and holds still, facing the threat, until it can shoot again. Easy, Medium and Hard all do this.
  - Medium and Hard also fight from it. They stay crouched and shoot over it when the target can be seen from a crouch (eyes at 1.12 m). Otherwise they stand up to shoot.
- *Kneeling in the open:* in a fight at 25 m or more, a bot may kneel for that target, on three conditions:
  - it isn't under fire;
  - the target can be seen from a crouch;
  - it rolled a kneel for this target: Medium 35% of targets, Hard 60%, Easy never.

  It stands again under 21 m. Crouched, a bot holds still and its spread is 20% less, as a player's is.
- *Hard extras:*
  - When backing off, it takes the nearest low cover instead of full cover if that is under half as far (`coverNear` takes the height to hide).
  - It reloads early there, below 10 rounds, crouched, instead of leaving cover to reload.
  - When it holds an angle with nobody in view, it crouches behind low cover facing the spot it watches.
- *No flicker:* a crouch lasts at least 0.8 s. The posture is rechecked at most every 0.7 s (Easy), 0.4 s (Medium) or 0.25 s (Hard).
- *Moving:* a bot always stands up to walk a path. If a crouched bot ever moves, it goes at crouch speed (`BOT_CROUCH_SPEED`, the player's crouch-to-walk ratio applied to the bot's walk).
- The server already used `crouching` for hitboxes and snapshots, so a crouched bot is harder to hit and others see it crouch.

**Darker, more real blood (`src/game/Effects.ts`, `src/game/textures.ts`)**
- *Darker:*
  - Drops in the air are about half as bright as before (red 0.22–0.36 → 0.10–0.17).
  - The mist is darker too.
  - The splatter textures run from deep red at the thin edges to almost black-red where thick.
- *Lit:* splatters now use `MeshStandardMaterial`, so they darken in shade like everything else. Wet blood has a slight sheen (roughness 0.38).
- *Drying:* over 20 s a splatter turns darker and browner (colour × 0.5 / 0.36 / 0.32), and from 12 s it loses its sheen (roughness rises to 0.85).
- *Shape follows the hit:*
  - A splatter is stretched along the direction the blood was flying, by 1 / sin of the angle it struck at (at most 2.2×), and shifted downstream.
  - A head-on hit stays round, turned at random.
  - There are 4 new splatter textures at 256 px (was 3): fine spray dots, tailed drops pointing outwards, spines and a dense core.
- *Floor:* blood on the ground spreads into a pool over about 1.2 s, starting at 75% of its size.
- *Walls:* up to 3 drips run down from a wall splatter 0.35 m wide or more. They slow as they go and stop at the bottom of the box.
- *Unchanged:* splatters still fade out after 30 s.

**Impact sounds by material (`src/game/surfaces.ts`, `src/game/Audio.ts`, `src/game/Engine.ts`, `src/game/Effects.ts`)**
- The new `surfaces.ts` finds the box face a bullet hit (`boxAt`) and what it is made of (`surfaceAt`). Sounds, impact particles and blood all use it. Blood uses it to keep a splatter on one face.
- Five synthesized sounds:

  | Material | Where | Sound | Length |
  |---|---|---|---|
  | metal | containers | a ringing clang (inharmonic partials) | 375 ms |
  | wood | crates | a hollow knock with splinter clicks | 85 ms |
  | stone | concrete walls, barriers | a sharp crack with a ping and falling grit | 222 ms |
  | masonry | block walls | a duller crack and crumble | 392 ms |
  | sand | sandbags, the ground | a soft thud and puff | 74 ms |

- Some hits ricochet with a whine: 30% on metal, 15% on stone, 8% on masonry.
- *Distance:*
  - the sound arrives late (343 m/s, at most 0.15 s);
  - it gets quieter (squared falloff, silent at 60 m);
  - it gets duller further away;
  - it is panned left or right.

  You hear your own hits and other players' (their shots already carry the hit point and normal).
- The impact particles match the material: sparks on metal and stone, wood chips and brown dust on crates, sand puffs, and grey chips on concrete and blocks.

**More realistic players (`src/game/Soldier.ts`, `src/game/parts.ts`, `src/game/textures.ts`)**
- *Uniform:* desert camouflage (drawn on a canvas, shared by all soldiers) with a fabric-weave surface.
- *Skin:* one of 5 skin tones per player, picked from the name, so a player keeps theirs.
- *Gear:*
  - a plate carrier with plates, a cummerbund, mag pouches with flaps, a radio with antenna, and an assault pack;
  - a belt, cargo pockets, knee and elbow pads, and gloves;
  - desert boots with soles and laces;
  - a shemagh scarf and wraparound glasses;
  - a high-cut helmet with rails and a night-vision mount.
- *Team colour:* only on the helmet band, the armbands and a chest patch. Everything else stays in desert colours (the plate carrier is no longer tinted).
- *Body and gun:* tapered limbs, a waist and chest, a jaw, nose and ears. The rifle is an M4 with a rail, an optic, a curved magazine and a stock.
- `PartBuilder` can lay textures out in metres (`metreUVs`), so the camouflage is the same size on every part.
- *Cost:* about 13,000 triangles per soldier (was 4,200), still merged into one mesh per material.

**More real running (`src/game/Soldier.ts`)**
- *Cadence like a person's:* about 1.9 steps/s at a slow walk, 2.9 at a bot's walk, 3.1 at a player's run and 3.4–3.6 sprinting. It was 4–7 steps/s at every speed, which looked like scurrying.
- *Strides and feet:*
  - longer strides, limited by how far the legs reach from the hip;
  - when running, both feet leave the ground for part of each stride (each foot is down 20–30% of the time);
  - the heel kicks up behind.
- *Body:*
  - it sinks lower the faster it goes;
  - it bobs twice per stride, shifts and rolls over the standing leg, and twists with the stride;
  - the trunk leans further forward when sprinting.
- *Sprint carry:* the arms and rifle move as one group, so a sprinting soldier carries the rifle low across the chest, swinging with the stride. The ragdoll takes the arms from the same group.

Files: `server/bot.ts`, `server/hardBot.ts`, `server/nav.ts`, `src/game/surfaces.ts` (new), `src/game/Audio.ts`, `src/game/Effects.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/game/parts.ts`, `src/game/textures.ts`, `README.md` (bots, files), `dustline.md` (§4 Bots, §6, §7 items 9, 12 and 14, this entry). Also marks `feat/bot-sprint-pistol` (PR #24) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Bot scenarios** on the real server `Game`:
  - the bot 1 m behind sandbags, with an enemy 19 m away that can't die;
  - open ground at 30 m (40 runs each) and at 8 m;
  - a Hard bot behind a tall wall with the enemy unseen.

  | Scenario | Easy | Medium | Hard |
  |---|---|---|---|
  | Fighting behind sandbags | stands (crouched 0%) | crouched 100%, 22 shots in 6 s | crouched 100%, 25 shots |
  | Reloading behind sandbags | crouched for all of the reload | crouched for all of the reload | crouched for all of the reload |
  | Open ground at 30 m: fights where it kneels | 0 of 40 | 19 of 40 | 25 of 40 |
  | Open ground at 8 m | stands | stands | stands |
  | Behind a tall wall, enemy unseen | – | – | stands and walks on |

- **Whole matches** with bots only: 6 matches in a lobby of 2 Easy, 2 Medium and 2 Hard bots, `dev`'s bots against this branch's:

  | | `dev` | This branch |
  |---|---|---|
  | Time crouched (Easy / Medium / Hard) | 0 / 0 / 0 | 0% / 28% / 27% |
  | K/D (Easy / Medium / Hard) | 0.02 / 0.88 / 2.67 | 0.02 / 0.85 / 2.92 |

  - Easy bots hardly ever empty a magazine before they die, so they rarely crouch in a match.
  - The K/D changes are within the noise of 6 matches (about 220 kills per skill).
  - An earlier version flickered: 77 Hard crouches shorter than 0.5 s. With the 0.8 s minimum and the kneel's 25 m / 21 m thresholds there are none; a final 3-match run had 0 crouches under 0.5 s and 229 longer ones.
- **Blood and soldiers:** rendered in headless Chrome with software rendering, using the game's own modules and fixed random numbers, and compared before and after. The scenes were: four hits in front of a container, seen 1, 6 and 25 s later; a soldier idle, walking, running, sprinting and crouching, from three sides; and a ragdoll from a run.
- **Sounds:** each material rendered offline, all with no invalid samples (NaN):

  | | metal | stone | wood | masonry | sand | metal at 40 m |
  |---|---|---|---|---|---|---|
  | Peak level | 0.45 | 0.25 | 0.16 | 0.14 | 0.12 | 0.06 |

  Eight test shots at the level's boxes each found the right material.
- **The real game** in headless Chrome: an offline match against 3 bots, with three bursts fired at a wall. It gave no console errors or warnings. The game made 90 new oscillators and 173 new filters for the shots and impacts, and the bots fought each other.
- **Not checked:**
  - Not play-tested by hand.
  - Not tried on a real GPU: the lit splatters, the camouflage and the 13,000-triangle soldiers were only seen in software rendering, and their cost wasn't measured.
  - The sounds were checked by their levels, not by ear.
  - Not measured against human players.

### 2026-12-07 · `feat/bot-sprint-pistol`
**Status:** merged into `dev` (PR #24).

The owner asked: "[Bot inteligence] 1. capability of sprint 2. use the sidearm (pistol) when it's necesary. if they are under fire during combat they should switch to the pistol. They should reload the main weapon only when they are in the clear."

*How the request was read:* the pistol is "necessary" when the rifle can't shoot in a fight: it ran dry, or the bot is shot while reloading it. A bot with rounds left in its rifle keeps the rifle, which is the stronger gun. Easy bots get sprinting but not the pistol, since they are meant to be no real challenge.

**Sprinting (`server/bot.ts`, `server/hardBot.ts`)**
- Bots sprint at about 7.1 m/s (walk 4.6). That is as much faster as a player's sprint (5.5 → 8.5), so bots stay a little slower than players, as before. Easy moves at 80% of both.
- Like a player, a sprinting bot faces where it runs and doesn't shoot.
- Easy and Medium: when wandering along a path of 15 m or more, or when chasing where an enemy was last seen or heard, along 6 m or more.
- Hard: along a path of 12 m or more when nothing has been seen or heard for 3 s. Otherwise it walks and keeps watching likely spots, as before. On a retreat to cover it shoots as it backs off, but turns and sprints when it can't shoot (reloading, raising the pistol, or empty), and sprints the rest of the way once nobody is in sight.

**Pistol and reloads (`manageWeapons` in `server/bot.ts`)**
- Bots now track both guns: the gun in hand, each magazine, reloads, and the 0.35 s weapon switch. The reserve is still endless. A reload no longer empties the magazine while it runs (the old "ammo 0 = reloading" marker), so a reload cancelled by drawing the pistol keeps its rounds, as it does for a player.
- *In combat* (an enemy in sight, or hit in the last 2.5 s):
  - the rifle runs dry → draw the pistol instead of reloading the rifle (Medium and Hard);
  - shot while reloading the rifle (hit in the last 1.5 s, with more than 0.65 s of the reload left) → draw the pistol, which cancels the reload;
  - the pistol runs dry too → reload the pistol (1.8 s from empty).
- *In the clear* (neither): back to the rifle, and only now is it reloaded. When it is also quiet, the pistol is topped up below half, after the rifle.
- Hard bots no longer reload in cover while an enemy can still see them. They top up there once no enemy is in sight.
- Pistol fire: bursts of 2–4 aimed shots, 0.22–0.32 s apart (it is semi-automatic), with the skill's pauses between bursts. It uses the pistol's damage and range (`game.fire` is given the weapon), so other players hear a pistol and see pistol casings.

Files: `server/bot.ts`, `server/hardBot.ts`, `shared/constants.ts` (comment), `README.md` (bots), `dustline.md` (§4 Bots, §5 Weapons, §7 item 8, this entry). Also marks `feat/blood-effects` (PR #22) and `feat/realistic-shadows` (PR #23) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2. The game server starts with the change.
- **Simulation:** run from outside the project against the real `Game`, with bots only. A placeholder human slot keeps the bots in the lobby and stays dead.
- **Behaviour**, 20 matches each, lobby of 2 easy, 2 medium and 2 hard bots, `dev`'s bots against this branch's:

  | | `dev` | This branch |
  |---|---|---|
  | Rifle reloads started in combat (Medium) | 58 of 60 (97%) | **0** of 23 |
  | Rifle reloads started in combat (Hard) | 177 of 368 (48%) | **0** of 265 |
  | Rifle reloads started while another bot could see it (Medium / Hard) | 95% / 45% | 57% / 31% |
  | Time spent sprinting, as a share of moving time (Easy / Medium / Hard) | 0 | 52% / 36% / 17% |
  | Pistol drawn: rifle empty / caught reloading (Medium) | – | 75 / 5 |
  | Pistol drawn: rifle empty / caught reloading (Hard) | – | 84 / 30 |
  | Pistol shots, and kills with it (Medium / Hard) | – | 222, 16 / 464, 36 |

  "Could see it" counts any enemy bot with a clear line to it, including ones behind it that it has no way of knowing about, so it can't reach zero. Easy bots almost never empty a magazine before dying (0–2 reloads in 20 matches).
- **Strength:** 2 `dev` bots against 2 bots from this branch, of the same skill, in one lobby. The new bots' share of all kills:
  - Easy (sprint only): 49.0% (30 matches);
  - Medium: 53.3% (30 matches) and 53.5% (60 matches), so slightly stronger: less time unable to shoot;
  - Hard: 49.3% (30 matches) and 50.6% (60 matches), even.
  - With about 1,800 kills per 30 matches, the noise is about ±1.2 points.
- **Not checked:**
  - Not play-tested by hand.
  - Not measured against human players: real players may punish a sprinting bot, or a bot with a pistol, differently from bots.
  - The bots' models still hold a rifle while they fire the pistol (§7, item 8).

### 2026-12-07 · `feat/realistic-shadows`
**Status:** merged into `dev` (PR #23, merge commit `d6a6827`).

The owner asked: "i would like for the shadoes to be a more realsitic and for them to reflect in the other plaey and the other players. For example if hide behind a crate and it casts a shadow i would like for it to be realsitically reflected."

What was there before:
- Every sun shadow edge had the same blur (PCF, 3 texels, about 6 cm), whether it was right at the foot of a crate or 3 m away from it.
- Other players already received shadows (since `feat/graphics`): a soldier standing in a container's shadow is darker. That is unchanged, and the renders below confirm it.
- **Your own gun and hands never went into shadow.** They are drawn in their own scene (so they never poke into walls) with their own light, so the world's shadows can't fall on them. Behind a crate, your gun stayed lit as if you were in full sun.

**Shadows that are sharp at the base and soft further out (`src/game/softShadows.ts`, new)**
- Real sun shadows are sharp where an object touches the ground and get softer the further the shadow falls from it, because the sun is a disc, not a point. The shadows now do the same. The technique is known as PCSS, or contact-hardening shadows.
- How it works:
  - The game now renders shadows with three.js's `BasicShadowMap`, which stores plain depth values.
  - It replaces the shader function that reads them. For each point, that function searches the shadow map nearby for whatever blocks the sun.
  - It then measures how far the blocker is from the point and blurs over a width that grows with that distance.
- **Sun size for the softness: 2°** (`SUN_ANGLE_DEG`). The sun's disc is 0.53°, but hazy desert air spreads its light. At 0.53–1° the effect was too small to notice at normal distances (renders at 1° looked almost the same as before).
- **Edge width:** at least 1.5 texels (3 cm on the 4096 map), at most 12 texels (24 cm).
- **Examples:**
  - Where a container meets the ground, the shadow edge is about 3 cm wide.
  - At the far end of the container's shadow it is about 12 cm.
  - A soldier's shadow is sharp at the boots and soft at the head.
- **Muzzle flash shadows stay soft.** In this mode three.js would draw point-light shadows with hard edges, so the same patch gives them a soft filter (8 samples).
- The first-person gun's own light uses the same contact-hardening, on its own scale.
- **Fallback:** the shader is patched once, when the module loads. If a future three.js version changes that shader so the patch no longer fits, nothing is patched, a warning is logged, and the game keeps the old PCF shadows exactly as before.

**Your gun and hands in shade (`src/game/sunlight.ts` new, `src/game/Weapon.ts`, `src/game/Engine.ts`)**
- **Test:**
  - Every frame, 4 points on the gun (muzzle, receiver, hand, grip) are placed where the gun appears in the world.
  - Each point is tested towards the sun against the level's boxes, with 5 rays: one to the sun's centre and 4 to points around its disc.
  - These are the same boxes that cast the shadows on the ground, so the result matches what you see.
- **Smoothing:** the result (0 = all in shadow, 1 = full sun) is eased over about 80 ms. Walking into shade darkens the gun quickly, without a sudden jump.
- **Lighting:**
  - *In shadow:* the gun's sun light goes off, and its sky and surroundings light drop to 55% (`SHADE_FILL`), so it matches the shaded sand and walls.
  - *Part in shadow* (on a shadow's edge, or with the muzzle out past cover): somewhere in between.
- **Direction:**
  - The gun's sun light now comes from the sun's real direction relative to where you look. Before, it was fixed to the camera. Turning around now changes which side of the gun is lit.
  - The sky light's "up" also follows when you look up or down.

Files: `src/game/softShadows.ts` (new), `src/game/sunlight.ts` (new), `src/game/World.ts`, `src/game/Weapon.ts`, `src/game/Engine.ts`, `README.md` (file list), `dustline.md` (§6 file map, §7 item 13, this entry). Also marks `feat/blood-effects` (PR #22) as merged.

*Cost:*
- **Sun shadows:**
  - Now: 33 shadow-map reads per pixel (1 + 16 to find blockers, 16 to filter).
  - Before: 5 reads filtered by the GPU.
  - This is the part most likely to cost frame rate on weak integrated GPUs. It has not been measured on a real GPU.
- **Muzzle flash light:** 8 reads per pixel, only while it is lit.
- **Gun shade:** 20 rays against the level's boxes per frame, on the CPU. Negligible.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Shader patch check** (in Node, against the installed three.js 0.187):
  - the patch applies;
  - three's PCF and VSM shadow code is left unchanged;
  - the penumbra scales come out as expected (sun 250 on the 4096 map, 125 on the 2048 map; gun light 89).
- **Renders, before and after.** A preview page outside the project uses the real `World`, `Soldier` and `Weapon`. It is built once against `dev` (`b19bba4`) and once against this branch, then rendered in headless Chrome:
  - *Soldiers beside the red container:* the one in its shadow is darker on both builds, as before.
  - *Standing in the container's shadow:*
    - `dev`: the gun and sleeve are lit as if in full sun.
    - This branch: they are shaded like the ground around them (measured sunlight 0).
  - *Standing in sun:* sunlight 1, and the gun is lit from the sun's side.
  - *Close-up of the container's shadow:*
    - `dev`: the same blur all round.
    - This branch: sharp along the container's base and visibly softer at the far end.
    - A soldier's shadow is sharp at the boots and soft at the head.
    - No shadow acne or banding.
  - *Console:* no errors or warnings in any render.
- **Not checked:**
  - **not play-tested by hand**;
  - not checked on a real GPU (headless Chrome renders in software);
  - frame rate not measured.

Leftovers are listed in §7 item 13.

### 2026-12-07 · `feat/blood-effects`
**Status:** merged into `dev` (PR #22, merge commit `b19bba4`).

The owner asked, in two messages:
1. "[Enemies and Effects] 1. A little bit more blood efects on bullet impacts. Some blood smoke effects. 2. Regarding point 1, i would headshot to feel a bit more significant. More blood effects on the headshot."
2. "[Blood Effects] 1. add blood splat effects. Blood on the floor and also blood on the walls"

Before, a hit on a soldier threw 9 red dots in random directions. They were gone in half a second, nothing was left behind, and a headshot looked the same as a body shot.

**In the air (`Effects.blood`)**
- Blood now follows the bullet. A few drops splash back towards the shooter, and a larger spray comes out of the far side. The drops fall under gravity.
- **Blood mist ("blood smoke"):** every hit leaves a puff of fine, dark-red mist that spreads, thins out and slowly sinks over about a second. It uses its own soft particles that fade all the way from the centre, so it reads as a cloud, not a disc.
- **Headshots** are much bigger: about 3 times the drops (50 against 15), a fast fine jet out of the exit side, and two mist clouds (one at the head, a larger one drifting out behind it) that last up to 1.4 s.
- Blood particles have their own pools (600 drops, 300 mist), so heavy gunfire can't cut a burst short by reusing them. They are never drawn smaller than a few pixels, so a hit still shows at long range.
- **Hits right by the camera** (closer than 1.5 m: you being hit, or point-blank) only throw a few drops in the air, so mist never fills the screen. Their blood still lands on the level.

**On the level (splatters)**
- Every hit leaves blood:
  - **on the floor**, a little way past the soldier's feet (short of any wall), when the drops would have fallen there (about 0.5 s);
  - **on a wall, crate or container** close behind the soldier (within 2 m, or 3 m for a headshot), when the spray would have got there (at 6 m/s, so about 0.2 s for a wall 1.2 m behind).
- If the bullet was going down and the floor is what is behind, that one splatter is the floor's blood.
- Sizes:
  - body hits: wall 0.45–0.77 m, floor 0.38–0.56 m;
  - headshots: wall 0.8–1.4 m, floor 0.65–0.95 m.
  - A wall further behind the soldier gets a wider splatter.
- A splatter stays on the face of the box it lands on: it is moved in and shrunk if needed, so it never hangs over an edge into the air. The ground has no edge.
- 3 splatter shapes (`bloodSplatTexture` in `textures.ts`): a dark pool with streaks and drops thrown out from it, turned at random.
- Up to 64 splatters at once, the oldest reused first. Each stays 30 s and fades out over the last 5 s.
- Drawn like the bullet holes (unlit, depth-tested, polygon offset) and just under them, so a bullet hole in the blood still shows. They use the same kind of material as the bullet holes, so they add no new shader to compile.

**Network (`shared/protocol.ts`, `server/game.ts`)**
- The `shot` message has a new field, `head`: the bullet wounded someone in the head. Other players' headshots now show the headshot burst on your screen too.
- A spawn-protected target still shows no blood (`hitPlayer` and `head` are both false).
- An older client ignores the field. A new client with an older server shows every hit as a body hit.
- Your own shots use the local prediction, which already knew whether it hit the head (`rayPlayer`).

Files: `src/game/Effects.ts`, `src/game/textures.ts`, `src/game/Engine.ts`, `shared/protocol.ts`, `server/game.ts`, `README.md` (file list), `dustline.md` (§4 protocol, §6 file map, §7 item 12, this entry). Also marks `feat/weapon-detail` (PR #20) and `fix/red-dot-hip-visibility` (PR #21) as merged.

*Cost:*
- Two more particle systems: 2 draw calls, and 900 more particle slots updated per frame, like the existing dust and sparks.
- Splatters: one mesh each, so at most 64 more draw calls in a long fight, usually far fewer.
- At start: 3 small canvas textures (128²).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Renders, before and after:** a preview page outside the project, using the real `World`, `Soldier`, `Effects` and `rayPlayer`. It builds once against this branch and once against `dev`, and renders 12 views in headless Chrome, with the same random seed for both:
  - a body shot and a headshot on a soldier 1.2 m in front of the compound wall, at 0.08, 0.25 and 0.6 s from the shooter's side, and at 3 s from the side;
  - 4 body shots and a headshot on open ground, at 3 s, from behind;
  - a headshot seen from 15 m, at 0.12 and 0.4 s.
- **What the renders show:**
  - *`dev`:* a few red dots that are gone by 0.6 s, with nothing on the wall or floor. The headshot looks like the body shot.
  - *This branch:* a spray and a dark-red mist cloud; the headshot cloud is clearly bigger and redder. By 3 s the air is clear, and the splatters remain on the wall behind (large for the headshot, with streaks) and on the floor at the feet. The 15 m headshot shows as a red puff at the head.
  - *Timing:* splatters are counted at each moment. At 0.08 s there are none. At 0.25 s the headshot's wall splatter has appeared, while the body shot's (1.56 m away, due at 0.26 s) has not. From 0.6 s both wall and floor show.
- **Server check:** run against the real `Game` with two fake clients on open ground, 3/3 passing:
  - headshot: `hitPlayer` true, `head` true, 50 damage;
  - body shot: `hitPlayer` true, `head` false, 25 damage;
  - headshot on a spawn-protected player: `hitPlayer` false, `head` false, no damage.
- **Not checked:**
  - The engine wiring (which hit counts as a headshot or as near the camera) is type-checked but was not run in the real game: no browser automation library was available this time.
  - **Not play-tested by hand**, and not checked on a real GPU (headless Chrome renders in software).

*Merged with `dev` after `fix/red-dot-hip-visibility` (PR #21):* the only conflict was in this file (both change log entries kept). `Engine.ts` and `Weapon.ts` merged without conflicts. `npm run build` passes after the merge.

### 2026-12-07 · `fix/red-dot-hip-visibility`
**Status:** merged into `dev` (PR #21, merge commit `0c41db4`).

The owner reported: "the red dot sight is visible when the gun is not aimed down sight."

- **Cause:** the rifle's red dot (`Weapon.ts`, in `buildRifle`) used a material with `depthTest: false`, so it was drawn on top of everything in the gun scene. That included the sight's own housing. At the hip you look at the sight from behind, to the side and above, and the dot at the front of the tube should be hidden by the tube wall. Instead it showed through as a red speck floating on the sight. The setting dates back to the first commit.
- **Fix (`src/game/Weapon.ts`, `src/game/Engine.ts`):**
  - The dot is **depth-tested** again, so the sight's housing hides it whenever you aren't looking through the tube. The lens doesn't write depth, so the dot still shows through the glass.
  - The dot is shown **only while aiming down sights** (`gun.reticle.visible = ads > SIGHTS_UP`). The new `reticle` field on `GunModel` is the rifle's dot, and `null` for the pistol (iron sights).
  - `SIGHTS_UP = 0.6` is now one shared constant. The HUD crosshair hides at the same point (`Engine.ts`, it was a literal `0.6`), so the crosshair goes away exactly as the red dot appears.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.2.
- **Geometry check:** at the hip pose (gun at `(0.2, -0.16, -0.44)` from the camera), the line from the eye to the dot crosses the sight tube's outside wall (about 30 mm from the axis, against an outer radius of 30–32 mm). The housing alone now hides the dot at the hip.
- **Headless Chrome, old build (`dev` at `2310b9a`) against the fixed build**, each against its own real server: offline match with 1 easy bot, pointer lock faked, looking up at the sky so nothing else red is in view. The red dot's pixels (`#ff2a1a`, unlit) were counted in each screenshot, ignoring the top HUD band:

  | Shot | Old build | Fixed build |
  |---|---|---|
  | Hip fire | **3 px** on the sight housing, at (794, 442) | **0 px** |
  | Aiming (right click held) | 16 px at screen centre (632, 312) | 16 px at screen centre (632, 312) |
  | After releasing | **3 px** on the housing again | **0 px** |

  The screenshots match the counts. At the hip the old build shows the red speck on the sight and the fixed build shows a clean sight. When aimed, both show the dot centred in the tube with the crosshair hidden. No console errors.
- **Not yet play-tested by hand**, and not checked on a real GPU (headless Chrome renders in software).

### 2026-12-07 · `feat/weapon-detail`
**Status:** merged into `dev` (PR #20, merge commit `2310b9a`).

The owner asked: "i need the weapon details to look even better." This reworks the first-person rifle and pistol (`Weapon.ts`): shapes, surfaces and light. Poses, animations and reloads are unchanged, and so is every anchor: hands, magazine, muzzle, casing ejection and sights.

**Shapes (`gunParts.ts`, new)**

Most parts used to be plain boxes and cylinders. They are now built from profiles:
- side outlines extruded with small rounded edges (`side`, `along`), with holes cut right through (trigger guards, the stock's sling slot, handguard slots);
- turned parts (`lathe`): barrel, flash hider, buffer tube, castle nut, sight tube and turrets;
- rounded boxes (`rbox`) for small parts;
- a Picatinny rail with real teeth (`picatinny`) and handguard sides with M-LOK slots cut through (`slottedPanel`).

Sharp edges stay sharp and curved faces stay smooth (normals creased at 40°).

**Rifle**
- **Upper receiver:** toothed top rail; ejection port with the bolt showing; brass deflector; forward assist; shaped charging handle.
- **Lower receiver:** flared magwell with a dark opening; cut-out trigger guard; curved trigger; pins; selector levers on both sides; magazine release; bolt catch.
- **Furniture:** stippled pistol grip; stock with a sling slot and a rubber butt pad; buffer tube with castle nut.
- **Front end:** octagonal handguard with M-LOK slots, with the barrel visible through them; low-profile gas block and gas tube; folded front sight; three-prong flash hider with a bore.
- **Magazine:** curved, with ribs and a base plate.
- **Red dot:** hollow tube, turrets, and a mount with a throw lever.

**Pistol**
- **Slide:** chamfered top; slanted serrations front and rear; ejection port; striker cover plate; narrower nose with a bore.
- **Sights:** rear sight with two white dots. The front post is unchanged, so the aim point is the same.
- **Frame:** cut-out trigger guard and undercut; stippled grip; rail slots; slide stop; takedown lever.
- **Magazine:** has a base plate.

**Surfaces and light**
- **Surface maps:** each material gets a fine procedural normal and roughness map: anodised aluminium, steel, polymer, grip stippling, and fabric for gloves and sleeves. The maps are 256 px, generated once at start (`withSurface`). UVs are projected in metres, so the grain is the same size on every part.
- **Shadows:** the viewmodel's key light now casts shadows on the gun and hands, for example fingers on the handguard and the sight on the rail.
- **Colours:** metal and the dark parts are a little lighter, so detail still reads in shadow.

**Cost**
- **Rifle:** 21 → 20 meshes, 6.6k → 24.4k triangles.
- **Pistol:** 19 → 20 meshes, 4.4k → 9.1k triangles.
- Only one gun is drawn at a time.
- Added: one 1024² shadow map for the viewmodel, and 10 small textures (5 surfaces × 2 maps, 256²).

Files: `src/game/gunParts.ts` (new), `src/game/Weapon.ts`, `README.md`, `dustline.md` (§6 file map, this entry). Also marks `fix/code-review-findings` (PR #18) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Renders**, before and after, from a preview page outside the project:
  - **Close-ups:** both guns from several sides.
  - **First person:** hip and aiming.
  - **Reloads:** rifle at 17, 40, 60 and 87% of the reload; pistol at 45 and 78%.
- **Aiming:** the rifle's red dot sits at the screen centre, and the pistol's front post sits in the rear notch between the white dots.
- **Reloads:** the hands and magazines still meet the new magwell and grips.
- **In-game showcase** (built client against the real server):
  - no errors in the console;
  - rifle and pistol reloads complete (18 → 31 rounds);
  - the pistol fires.
- **Not play-tested by hand.**

### 2026-12-07 · `fix/code-review-findings`
**Status:** merged into `dev` (PR #18, merge commit `cb6425f`).

The owner ran `/code-review` over the whole project (on `dev` at `f9d725c`) and asked to "fix all" 7 findings. Each one was confirmed by reading the code and reproduced by a check that fails on `dev` and passes after the fix (see *Verification*).

**Hard bots (`server/hardBot.ts`)**
1. **A reload with nobody around never finished.** `ammo = 0` doubles as "reload in progress". On the tick a reload was due to finish, exploring saw an empty gun and started another one before `finishReload` ran, every 2.8 s for as long as nobody was in sight. The bot then met its next enemy unable to fire for up to 2.8 s more. *Fix:* `finishReload` now runs first in `update()`. This also stops a just-finished reload from triggering a "low ammo, retreat" decision. The bug dates from PR #7, not the tactical reload.
2. **A retreat could end halfway, in the open.** Picking up a different target always cleared the path, retreats included. The next tick took the empty path to mean "arrived in cover", so the bot stopped where it was and reloaded in view. *Fix:* a retreat keeps its path.
3. **Some gunshots went unheard.** Heard shots were tracked by game time, and shots fired between two ticks share one game time, so one heard shot hid the others from that tick. *Fix:* each noise has a number (`seq` in `Game.noises`), and the bot remembers the last number it processed.

**Hard bot learning (`server/game.ts`, `server/brain.ts`, `server/bot.ts`)**
4. **Overkill counted as damage.** `damage()` passed the full hit (50 for a headshot on a 10 HP player) to `onHurt` and `onDealt`, which feed the style rewards. *Fix:* they get the health actually taken. The `hit` message to clients is unchanged.
5. **A bot taken out of the lobby lost its life's result.** When a human takes a bot's slot, or the last human leaves, the bot was deleted without reporting. *Fix:* a new `Bot.onRemove()` hook, called before the bot is deleted. A Hard bot reports the life there, without the death penalty, as a match restart already did.
6. **A reward could go to the wrong style.** `evolve()` replaces the worst style in place, but a bot already playing it reported its life by array index, so the new style got the old one's result. *Fix:* a bot keeps the brain's own style entry and reports with it. `reportLife` ignores a style that is no longer in the list. The saved file format is unchanged.

**Client (`src/game/Engine.ts`)**
7. **Reload clicks played after death or respawn.** Only switching weapons silenced the rest of a reload's sounds. *Fix:* dying and respawning silence them too (`audio.cancelReload()`).

Files: `server/hardBot.ts`, `server/bot.ts`, `server/game.ts`, `server/brain.ts`, `src/game/Engine.ts`, `dustline.md` (§4 learning rules, this entry). Also marks `feat/ragdolls` (PR #16) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Server checks** run against the real server code, from outside the project. Each failed on `dev` and passes now:
  - a Hard bot topping up with nobody around: on `dev` it restarted the reload 4 times in 8 s and still had 0 rounds; now it reloads once and has 31 rounds after 2.17 s;
  - a new target mid-retreat: the path to cover is kept (2 points; on `dev`, 0);
  - a second shot at the same game time is heard;
  - a 50-damage hit on 10 HP counts as 10 dealt and 10 taken (on `dev`, 50 and 50);
  - a Hard bot removed when a human joins reports its life (on `dev`, nothing was reported);
  - a report for a replaced style is ignored (on `dev`, the new style's score dropped from 1.00 to 0.72), while a report for a current style still counts.
- **Bot simulation suite** (the one from `feat/hard-bot-ai`): all checks pass, including saving and loading the brain, server cost (0.022 ms per tick for 8 Hard bots), and Easy and Medium kill times (11.5 s and 2.7 s median, as before).
  - Full runs on `dev` and on this branch: Hard bots score about the same against the plain hard bot and against the scripted player (for example K/D 1.12–1.24 vs 1.16–1.24 over 40 matches), within the run-to-run noise. In those busy 8-bot matches a bot is seldom alone for long, so the reload bug rarely showed. **Its effect in real play is not measured.**
- The client fix (7) was checked by the build and by reading the code: it calls the same `cancelReload()` that weapon switching already uses. It was not run in the game, because that needs another player to kill you mid-reload.
- **Not play-tested by hand.**

### 2026-12-07 · `feat/ragdolls`
**Status:** merged into `dev` (PR #16, merge commit `f9d725c`).

The owner asked: "would it be possible to add ragdolls to the enemies ?" Asked how long a body should stay, the owner answered: "I would like for the bodies to stay 5 seconds after death and then respawn".

**Ragdoll (`ragdoll.ts`, new)**
- Another player's soldier now goes limp when they die, starting from whatever pose they were in (running, crouching, aiming), and falls under gravity. It replaces the canned fall.
- The body is 20 points: head, shoulders, elbows, hands, hips, knees, ankles, toes, the backpack and chest, and 3 on the rifle. The body parts follow the points.
- **Joints:**
  - The points move with Verlet integration at 120 steps a second, with 10 solver passes per step. Rigid links hold the bones and the torso.
  - Range limits keep the head nodding within about 35°, the hips from folding past about 100° and the knees past about 130°.
  - Knees and elbows bend only one way, with some joint friction. A thigh can't swing far behind the torso. The hands, elbows and rifle stay out of the torso.
- **Collision:**
  - The points collide with the ground and the level's boxes, with friction, so a body slumps against a crate or wall instead of sliding along it.
  - A point that starts inside a wall (a rifle poking into it) is first pulled back towards the body. A point is pushed out of a box through the face it came in by, so nothing is pushed through to the far side of a thin wall.
- The rifle drops from the hands and falls as its own piece.
- A body stops simulating once it comes to rest (most within 2–3 s), or after 8 s at most.

**The killing shot**
- The server's `hit` message already said where the shot came from and whether it was a headshot. The body is now pushed away from the shooter: around the head for a headshot, otherwise around the chest. The push is stronger higher up, so the body topples rather than buckling.
- The body keeps the speed it was moving at, so a soldier shot while sprinting falls forwards.
- With no hit in the last 0.5 s (rare), it falls a random way, mostly backwards.

**Respawn after 5 s (`shared/constants.ts`)**
- `RESPAWN_TIME` is now 5 s instead of 3 s, for everyone, bots included. Your own death-screen countdown shows 5 s too.
- The body lies there until the player respawns. It then disappears, and the soldier comes back at the spawn point in its normal pose, holding the rifle.

**`Soldier.ts`**
- The head, the 4 arm segments and the rifle are now separate pieces, so the ragdoll can move them. This adds 6 meshes per soldier (35 instead of 29), so about 6 more draw calls per visible soldier.
- `hit()` takes where the shot came from and whether it was a headshot; `Engine.ts` passes them on.
- A player who is already dead when first seen (for example, you join while they wait to respawn) is shown lying still: their ragdoll is run 3 s ahead at once.

Files:
- New: `src/game/ragdoll.ts`.
- Changed:
  - `src/game/Soldier.ts`;
  - `src/game/Engine.ts` (passes the shot's origin and the headshot flag to the soldier);
  - `shared/constants.ts` (`RESPAWN_TIME` 3 → 5);
  - `README.md` (respawn time, file list);
  - `dustline.md` (§4 match flow, §5, §6, §7 item 11).
- Also marks `feat/weapon-models` (PR #14) and `feat/tactical-reload` (PR #15) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Simulation tests**, run in Node from outside the project:
  - 200 random deaths: no invalid numbers; 199 of 200 bodies at rest within 5 s; about 4 ms of CPU per body over its whole fall.
  - 450 deaths facing the 0.5 m thick cover wall from 0.35–0.55 m away, pushed into it: no point ended inside or behind the wall.
- **Temporary preview page**, deleted before staging: the real `World` and `Soldier`, rendered from fixed cameras.
  - Deaths shot from the front, side and back, a headshot, while running, while crouching, with no hit, beside a crate, beside the cover wall and facing it.
  - Each at 6 moments from 0.08 s to 2.5 s after death, plus a view from above at 3 s, and a soldier already dead when first seen.
  - The bodies end lying on their backs or fronts with the knees bent, or slumped against the crate or wall, with the rifle on the ground beside them.
- **Real game:** in headless Chrome against the real server, with no console errors:
  - the player killed a test soldier with a headshot; it fell as a ragdoll and lay there;
  - after respawning, it was back in its normal pose holding the rifle;
  - reloads and the HUD still work.
- **Not play-tested by hand**, and not measured on a real GPU (headless Chrome renders in software).

*Merged with `dev` after `feat/tactical-reload` (PR #15):* the only conflict was in this file (both change log entries kept; the §5 table keeps the 5 s respawn and the new reload times). `Engine.ts`, `shared/constants.ts` and `README.md` merged without conflicts. `npm run build` passes after the merge, and the game was run again in headless Chrome.

### 2026-12-07 · `feat/tactical-reload`
**Status:** merged into `dev` (PR #15, merge commit `9e14359`).

Makes reloads more tactical: reloading before the gun runs dry pays off. *Decision (owner):* of the options offered (tactical vs empty, real magazines, reloading takes focus, cancel to fire), only **tactical vs empty**.

- **Rules (`reloadPlan` in `shared/constants.ts`):** a reload with rounds left is a *tactical* reload. It is quicker, and the chambered round stays, so the gun holds a full magazine + 1. A reload from empty is slower, because the bolt or slide has to be worked, and the gun holds a full magazine.
  - Rifle: 1.9 s with rounds left (30 + 1), 2.6 s from empty (30). Before: always 2.1 s.
  - Pistol: 1.3 s with rounds left (12 + 1), 1.8 s from empty (12). Before: always 1.5 s.
  - R with a full magazine (30) still reloads, for the extra chambered round; with 31 it does nothing.
- **Weapon stats:** `reloadTime` is now the tactical time, and there is a new `emptyReloadTime`.
- **Animation (`src/game/Weapon.ts`):** the reload animation from `feat/weapon-models` is now the reload from empty: magazine change, then the hand slaps the bolt catch (rifle) or racks the slide (pistol). The tactical reload is worked out from it (`tacticalPlan`): the same magazine change, stretched so the magazine seats at 68% of the reload, then the hand goes straight back to the gun, with no bolt or slide and no slam jolt. The falling magazine's timing uses the real reload length.
- **Sound (`src/game/Audio.ts`):** an empty reload keeps all four sounds (magazine out, in, bolt back, bolt forward). A tactical reload has magazine out, in and a palm tap, with no bolt.
- **Bots:** they follow the same rules. Easy and Medium reload when empty, so they now take 2.6 s instead of 2.1 s. Hard bots top up early, in cover or when nothing is in sight, so theirs take 1.9 s and give 31 rounds. Hard bots no longer restart a reload that is already running when they reach cover. (Bots fire only the rifle.)

Files: `shared/constants.ts`, `src/game/Engine.ts`, `src/game/Weapon.ts`, `src/game/Audio.ts`, `server/bot.ts`, `server/hardBot.ts`, `README.md`, `dustline.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- Logic checks, 13/13 passing: the times and capacities for both guns; one round left counts as tactical; the refill arithmetic (10 left gives 31 and takes 21 from the reserve; empty gives 30; 30 gives 31; 31 is refused; a short reserve gives what is left); a bot's empty reload takes 2.6 + 0.2 s, it can't fire before then, and it ends with 30; a bot's tactical reload takes 1.9 + 0.2 s and ends with 31.
- Headless Chrome against the built game, 10/10 passing. Reload lengths are measured from how fast the HUD's reload bar fills, because headless Chrome renders at only 4–7 frames a second there.
  - Rifle: a tactical reload took 1.90 s and left 31 (reserve down by exactly the rounds added); R at 31 does nothing; firing it dry started an empty reload that took 2.60 s and left 30.
  - Pistol: tactical 1.30 s and 13 rounds; empty 1.80 s and 12.
- Screenshots at 85% of a rifle reload: tactical shows the hand on its way back to the handguard; empty shows the hand on the bolt catch.
- The pistol and controls server checks still pass (13/13 and 21/21), including "bots fire" and "a hard bot lands hits on a crouched player".
- Not measured: how much the reload change shifts bot difficulty (Easy and Medium reload 0.5 s slower; Hard a bit faster).
- **Not yet play-tested by hand.**

### 2026-12-07 · `feat/weapon-models`
**Status:** merged into `dev` (PR #14, merge commit `298c5e3`).

The owner asked for two rounds of graphics work on the same branch:
1. "1. Create better weapon models. 2. A bit more realistic muzzle flash with shadows".
2. "1. Show bullet casing ejecting. 2. Real reload animation". The owner chose to add this to `feat/weapon-models`, so one PR covers both rounds.

**First-person weapons (`Weapon.ts`, models rewritten)**
- **Rifle (M4-style):**
  - Receivers and rails: upper receiver with a full-length toothed top rail, ejection port, brass deflector, forward assist, charging handle; lower receiver with magazine well, trigger guard and trigger, selector, magazine release.
  - Furniture: tan eight-sided free-float handguard with mounting slots, tan pistol grip, collapsible stock on a buffer tube with a rubber butt pad.
  - Barrel, gas block, slotted flash hider, and a curved two-part magazine.
  - The open box sight is replaced by a **tube red-dot sight**: rings, turrets, and a mount clamped to the rail. The sight is still centred on the sight line, so aiming lines up exactly as before.
- **Pistol:**
  - Black slide with front and rear cocking serrations, ejection port, and a barrel with a visible bore.
  - Frame with an accessory rail, a proper trigger guard, textured grip panels, beavertail and slide stop.
  - The iron sights (rear notch, orange front post) are unchanged, so they line up as before.
- **Hands:** gloved hands with separate, bent fingers. The rifle has a finger on the trigger and the other hand wrapped round the handguard. The pistol has a two-handed grip with both thumbs forward. Sleeves are round with a rolled cuff.
- **Materials and light:**
  - Black anodised metal, steel for the barrel and small parts, tan polymer, black polymer and rubber.
  - The guns get the level's sky environment map (`Weapon.setEnvironment`), so metal reflects the sky.
  - A small light at the muzzle lights the gun and hands for a moment when it fires.
- Each gun's parts are merged per material (`parts.ts`, the builder `Soldier.ts` already used, moved out to share it), so a gun is about a dozen draw calls.

**Muzzle flash (`muzzleFlash.ts`, new; used by your guns and by every soldier)**
- **The flame:**
  - A star-shaped burst seen from the front, plus two crossed planes along the barrel. From the side, these show the plume of burning gas: brightest at the muzzle, with a bulge a little way out.
  - Each shot picks one of 4 star and 4 plume shapes (drawn at random at load), with a random size and spin.
  - It burns out over 40–60 ms, spreading a little as it fades.
  - Seen from behind your own gun, it's more than a dot; from the side, another soldier's flash is a real plume, not a flat star.
- **The light, with shadows:** one point light that casts shadows (`MuzzleLight`, 512² cube shadow map), placed in the fireball 0.3 m ahead of the muzzle.
  - Your shots and other soldiers' shots within 40 m light up walls, crates and the ground, and the people and cover in front of the flash throw shadows (a soldier firing beside a wall throws their shadow on it).
  - Your own shot keeps the light for its 60 ms. Others' shots use it otherwise.
  - The shadow map is redrawn only while the light is lit, so it costs nothing between shots. The light always stays in the scene, so shooting never makes the browser recompile shaders.
  - It's dimmer than the old light at the muzzle itself (peak 4–6, falling off more slowly), so the shooter isn't washed out.
- **Smoke and sparks (`Effects.muzzleSmoke`):** each shot leaves a faint puff of grey smoke that drifts and rises, and a few sparks of burning powder. Your own gun makes less smoke, to keep the view clear.
- The old single star texture (`flashTexture` in `textures.ts`) is removed.
- Your tracers now start at the muzzle as drawn on screen. Before, they started where the muzzle would be at the viewmodel's own FOV (75°), which is off the drawn gun at any other FOV setting (`Weapon.getMuzzleWorld`).

**Spent casings (`debris.ts`, new)**
- Every shot throws a brass casing out of the ejection port:
  - rifle: a bottlenecked 5.56 mm case, out to the right and slightly back;
  - pistol: a straight 9 mm case, up and to the right.
- Casings spin, carry your own movement, bounce off the ground, walls and crates (losing most of their speed into the surface), then lie flat where they stop.
- They stay on the ground for 20 s, then sink into the sand.
- Up to 80 rifle and 60 pistol casings exist at once; past that, the oldest is reused. Each kind is one instanced mesh (one draw call), and casings cast no shadows.
- Other soldiers' casings are thrown from their guns too, when they fire within 30 m of you.
- Casings landing within 12 m make a quiet metallic clink, panned to where they land (`Audio.casing`).

**Reload animation (`Weapon.ts`; replaces the old dip-and-tilt)**
- The left hand lets go of the gun and does the reload with the magazine in view. It moves through keyframes timed to the existing reload sounds, and its forearm turns with it.
- **Rifle (2.1 s):**
  1. The gun tilts muzzle-up and turns so the magazine well faces you.
  2. The hand takes the magazine by its base, pulls it out and lets it fall.
  3. It fetches a new one from the vest, pushes it up into the well, and gives it a second tap to seat it.
  4. Last, the gun turns back and the palm slaps the bolt catch on the left of the receiver, and the gun jolts as the bolt slams home.
- **Pistol (1.5 s):**
  1. The right thumb drops the magazine and it falls out of the grip.
  2. The left hand fetches a new one and pushes it up into the grip.
  3. The hand comes over the top of the slide from the left, pulls it back and lets it fly forward.
- The dropped magazine falls out of view, then lands on the ground at your feet, where you can see it if you look down. It stays 30 s, casts a shadow and makes a thud when it lands (`Audio.magDrop`).
- **Pistol slide:**
  - It now moves back with every shot.
  - It locks back when the pistol is empty, and stays back until the reload racks it.
- Other soldiers don't show the reload (see §7, item 10).

Files:
- New: `src/game/muzzleFlash.ts`, `src/game/parts.ts`, `src/game/debris.ts`.
- Changed:
  - `src/game/Weapon.ts`;
  - `src/game/Soldier.ts` (uses `MuzzleFlash`, builder moved to `parts.ts`, casing ejection point);
  - `src/game/Engine.ts` (muzzle light and smoke, gun environment, casings, dropped magazine, impact sounds, tracer origin);
  - `src/game/Effects.ts` (gun smoke, per-particle opacity, owns the debris);
  - `src/game/Audio.ts` (casing and magazine sounds);
  - `src/game/textures.ts`;
  - `README.md` (file list);
  - `dustline.md`.
- Also marks `feat/graphics` (PR #13) and `fix/sprint-toggle-reset` (PR #12) as merged.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Temporary preview page**, deleted before staging: the real `World`, `Soldier`, `Weapon` and `MuzzleLight`, rendered from fixed cameras. The same views were rendered from `dev` (`4dd1f92`) for a before/after comparison.
  - Both guns, from the hip and aimed, with and without a shot, reloading, in sun and in shade by a wall.
  - Another soldier firing beside a wall, from the side and the front.
  - Checked:
    - the pistol's front post sits in the rear notch;
    - the red dot is centred in the tube;
    - the flash lights the wall in front of the gun;
    - a firing soldier's shadow falls on the wall behind them.
- **Casings and reloads on the preview page:**
  - casings in flight from both guns, from the hip and aimed, and lying on the ground after a burst;
  - both reloads at 13 points from start to finish;
  - an empty pistol, with its slide locked back.
  - The views were checked numerically first (where the magazine well, hand and slide land on screen), so the magazine change happens in view and the stock and forearm stay out of the way.
- **Real game:** in headless Chrome against the real server, with no console errors:
  - The player shot and killed a test soldier, and the new rifle shows correctly in the game view.
  - The test soldier fired a burst, showing its flash, smoke and casings.
  - The player reloaded the rifle (18 → 30 rounds), switched to the pistol, fired three shots and reloaded it (9 → 12). The animations played and the dropped pistol magazine showed falling.
- **Cost:**
  - every material now has one more shadow-casting light to account for in its shading (constant, small);
  - each shot redraws the 6 faces of a 512² shadow cube while the flash is lit (about 3 frames);
  - casings and magazines are 4 instanced meshes, with their physics only for pieces still moving.
  **Not measured on a real GPU** (headless Chrome renders in software), and **not yet play-tested by hand.**

### 2026-12-07 · `fix/sprint-toggle-reset`
**Status:** merged into `dev` (PR #12, merge commit `4dd1f92`).

**Bug (owner report):** with sprint set to Toggle, the toggle stayed on after the sprint was cancelled. Stopping, aiming, firing or crouching only paused it, and the next forward step sprinted again without a press. It should reset.

- **Fix (`src/game/Engine.ts`):** when a toggled sprint ends for any reason (you stop moving forward, aim, fire, crouch, pause or die), the toggle turns off. The next sprint needs a new press. A press while standing still still waits and starts the sprint once you move forward. Pressing sprint again while sprinting still turns it off. Hold mode is unchanged.
- Docs: README and the §5 Controls row describe the reset. Also marks `fix/ads-hud` (PR #11) and `feat/graphics` (PR #13) as merged.

Files: `src/game/Engine.ts`, `README.md`, `dustline.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- Headless Chrome against the built game (with pointer lock faked), 25/25 passing. This is the `feat/toggle-crouch-sprint` test with its sprint part rewritten for the new behaviour:
  - A tap of Shift while standing still, then W: sprints (5.2 m in 0.7 s).
  - After stopping, the next run walks (3.9 m) with no key pressed.
  - Sprinting at 8.8 m/s, then a crouch and stand-up mid-run with W still held: 5.7 m/s afterwards, which is walking pace. The run after that still walks.
- Still passing: the aim toggle test, 12/12, and the Hold-mode controls test, 25/25. The Hold-mode test's first run failed only because that spawn has sandbags 2.2 m ahead, which left no room for the crouch-walk check. It passed on a re-run from another spawn.
- **Not yet play-tested by hand.**

*Merged with `dev` after `feat/graphics` (PR #13):* the only conflict was in this file (both entries kept). `Engine.ts` and `README.md` merged without conflicts.

### 2026-12-07 · `feat/graphics`
**Status:** merged into `dev` (PR #13, merge commit `a175fdb`).

The owner asked for: "1. Improve the shadows 2. Add better lighting 3. Better player and bot models that appear to move more realistically."

**Shadows (`World.ts`)**
- The sun's shadow map is 4096² where the GPU allows 8192 textures (else 2048²), over an 80 m square fitted to the arena, with softened edges (PCF, `shadow.radius` 3, or 2 on the smaller map). Bias and normal bias are retuned so the more detailed soldiers don't get shadow acne.
- **Contact shadows on the ground:** a 512² texture baked once at load from the map (about 50 ms), darkening the sand around the foot of every wall, crate, container and sandbag. It is used as the ground's `aoMap`, so it dims sky light only, the way real contact shadows do.
- The bottom 0.9 m of every level box is shaded darker (a small shader patch), so boxes sit on the sand instead of floating on it.
- Soldiers now receive shadows as well as cast them.

**Lighting (`World.ts`)**
- **Sky light from an environment map:** the sky shader is rendered once, with sunlit sand below the horizon, into a PMREM environment map (`scene.environment`, intensity 0.5). Every surface now gets blue sky light from above and warm bounce light from below. Metal surfaces, such as containers and rifles, reflect it.
- The flat hemisphere light is turned down (0.3, from about twice that) and the sun is slightly warmer and stronger (3.4). Shaded sides are now clearly darker and cooler than lit ones.

**Soldiers (`Soldier.ts`, rewritten; same public API)**
- **Model:** rounded parts (capsules and spheres instead of boxes): helmet with goggles and a team-coloured band, plate carrier in the team colour with magazine pouches, backpack with bedroll, belt pouches, knee pads, gloves, arms with elbows holding a detailed rifle (optic, magazine, muzzle brake), and a team armband. The parts are merged per body part and material, about 25 draw calls per soldier.
- The head stays at 1.6 m (1.1 m crouched) and the body inside the 1.45 m (1.0 m) box, matching the server's hitboxes.
- **Gait:** the legs use two-bone IK towards foot targets from a walk/run cycle.
  - A planted foot moves back exactly as fast as the body moves forward, so feet don't skate.
  - The stride gets longer with speed, and the time a foot spends on the ground gets shorter: walking at aim speed, running, then sprinting.
  - Swing feet lift, kick the heel up behind when running, and roll heel to toe.
  - The cycle follows the direction of travel: forwards, backwards and strafing. Side steps are shorter, and a foot never crosses over to the other side.
- **Body:** the hips bob (lowest as each foot takes the weight) and turn with the stride, and the torso turns against the hips. The body leans into a sprint and a crouch. The rifle keeps aiming where the player looks. At rest the soldier breathes and shifts weight. A hit makes the soldier flinch.
- **Crouch:** as before, with the gait on top (crouch-walking).
- **Jump:** one knee is drawn up and the other leg trails.
- **Death:** the knees give way, the rifle drops, then the body falls over its feet in a random direction (more often backwards), speeding up as it falls.

Files: `src/game/World.ts`, `src/game/Soldier.ts`, `src/game/Engine.ts` (passes the renderer to `buildWorld`), `README.md` (file list), `dustline.md`. Also marks `fix/ads-hud` (PR #11) as merged. `feat/toggle-aim` (PR #10) was already marked.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Temporary preview page**, deleted before staging: the real `World` and `Soldier` with scripted snapshots at 30 Hz and fixed cameras. Looked at:
  - idle, walking, sprinting and aim-speed walking, each at 4 points in the stride;
  - walking towards the camera, backpedalling, strafing, crouching and crouch-walking, aiming up and down, jumping;
  - deaths in 6 random directions;
  - lighting: overviews, crates in shade, a container, the compound.
  The same views were rendered from `dev` (`cd63cd6`) for a before/after comparison.
- **Draw calls**, both render passes: +16 per visible soldier (one soldier in view: 126 → 142; four: 241 → 297). The level costs the same.
- **Real game:** in headless Chrome against the real server, with a second client as the test soldier, the soldier walked, sprinted, crouched, jumped and died in-game with no console errors. A headshot on the new model registered on the head.
- **Not yet play-tested by hand.** Frame rate was not measured on a real GPU: headless Chrome renders in software.

### 2026-12-07 · `fix/ads-hud`
**Status:** merged into `dev` (PR #11, merge commit `cd63cd6`).

Fixes the owner's report: "when you aim down sights the hit marker remains". It happened after a **kill**, typically from the hip: once you aimed down sights, the kill's red X stayed over the sight for as long as you aimed.

- **Cause:** on a kill, the engine gave the hit marker and the "ELIMINATED" popup the same React key (`this.uid`). They are siblings in the HUD, so React couldn't tell them apart. Every time the HUD's layout changed (aiming removes the crosshair) and then re-rendered (every 50 ms), it added another copy of the hit marker, and each copy replayed its fade. In headless Chrome, more than 20 copies piled up within 1.6 s of aiming, with the newest always fully visible.
- **Fix:** the popup gets its own key (`++this.uid`).
- **Also:** the hit marker and the kill popup are now removed from the HUD once their fade is over (0.3 s for a hit, 0.6 s for a kill, 1.8 s for the popup). Before, they stayed on the page faded to invisible and were never removed, so anything that replayed or skipped the fade could bring them back.
- Hit markers still show while aiming; they now just disappear on time.

Files: `src/game/Engine.ts`, `dustline.md`. Also marks `feat/fov-slider` (PR #9) and `feat/toggle-aim` (PR #10) as merged.

*Merged with `dev` after `feat/toggle-aim` (PR #10):* the only conflict was in this file (both entries kept). `Engine.ts` merged without conflicts, and the fix works the same with Toggle aim.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- Headless Chrome against the real server, with pointer lock faked and a second test client standing in front of the player as a target:
  - **The reported case, kill from the hip and then aim**, on the old build (`dev` at `122c00c`): after 0.4 s of aiming there were 7 hit marker copies, after 1.6 s more than 20, and the newest was always at full opacity. The screenshot shows the red X over the sight. On the fixed build there were none, and the screenshot shows only the sight's red dot.
  - A hit from the hip shows one marker, which is gone 0.8 s later. Aiming afterwards shows nothing.
  - A kill while aiming shows exactly one marker, which is gone 0.7 s later.
  - The crosshair still hides while aiming and comes back on release.
- **Not yet play-tested by hand.**

### 2026-12-07 · `feat/toggle-aim`
**Status:** merged into `dev` (PR #10, merge commit `d404082`).

Aiming down sights gets the same Hold / Toggle setting as sprint and crouch.

- **Setting:** a third switch, "Aim down sights", under the key list in Options → Controls. It defaults to Hold. It is saved as `toggles.aim`, and old saves without it load as Hold.
- **Toggle aim:** one press of the aim button (right click by default) aims, and you stay aimed until the next press. Sprinting, reloading and switching weapons still lower the sights for a moment, and the sights come back up afterwards. While aim is toggled on you can't sprint, the same as holding aim.
- **Respawning** turns it off, like the other toggles.
- **Labels:** "Aim down sights (hold)" / "(toggle)" in the key list and on the pause screen. **Revert to default** also sets aim back to Hold.
- `ToggleAction` now includes `aim`, and `isToggleAction` reads `TOGGLE_ACTIONS`, so the editor, saving and labels pick it up without extra code.
- Also marks `feat/fov-slider` (PR #9) as merged.

Files: `src/game/controls.ts`, `src/game/Engine.ts`, `src/components/MainMenu.tsx`, `README.md`, `dustline.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- Logic checks, 7/7 passing, including: only sprint, crouch and aim can toggle; `aim` is saved and read back, and missing means Hold; the label shows the mode.
- Headless Chrome against the built game (with pointer lock faked), 12/12 passing:
  - Editor: there are 3 switches; aim starts on Hold; choosing Toggle is saved and leaves the others on Hold; Revert to default sets it back.
  - Match: one right click aims (the crosshair hides), you stay aimed with nothing held, and a second click stops aiming. After the player is killed by a second test client and respawns, they are not aiming, and one click aims again.
- The earlier browser tests still pass: sprint/crouch toggles 23/23 (with its switch count updated from 2 to 3) and the Hold-mode controls test 25/25.
- **Not yet play-tested by hand.**

### 2026-12-07 · `feat/fov-slider`
**Status:** merged into `dev` (PR #9, merge commit `122c00c`).

Adds a field of view slider to Options, at the owner's request: default 90°, at most 120°.

- **What the number means:** the horizontal FOV on a 16:9 screen, the usual convention in shooters. Read as vertical, 120° would be about 144° across a 16:9 screen, which is fisheye. The vertical FOV is derived from it and kept for other screen shapes ("Hor+"): a 21:9 screen shows more at the sides (105° at the default) and 4:3 less (74°).
- **Range:** 60°–120°, in whole degrees; the minimum was not specified, and 60° is a common lower limit. Default 90°.
- **The default is narrower than before.** Until now the view was fixed at 75° vertical, which is 107.5° horizontal on 16:9. At 90° things look about 1.36× bigger on screen. Players who want the old view can pick about 107°.
- **Menu:** Options → **Field of View**, between Mouse Sensitivity and Volume, with a slider showing the value in degrees. It is saved straight away like the other options, and applies from the next match (the engine reads it at the start of a match).
- **Saved and checked:** `fov` in the settings. `parseFov` rounds and clamps a saved value to 60–120, and anything that isn't a number gives the default.
- **Engine:**
  - The world camera uses the setting.
  - Aiming down sights zooms by the same factor as before (×1.65) whatever the FOV.
  - Hip-fire mouse turning speed doesn't change with the FOV; aiming slows it down by as much as the view zooms, as before.
  - The first-person gun has its own camera with its own FOV (75° vertical, 50° when aiming), so it looks the same and its sights stay lined up at any setting.
  - The crosshair gap and the size of particle effects follow the real camera FOV.

Files: `src/game/fov.ts` (new), `src/game/Engine.ts`, `src/App.tsx`, `src/components/MainMenu.tsx`, `README.md`, `dustline.md`. Also marks `feat/hard-bot-ai` (PR #7) and `feat/toggle-crouch-sprint` (PR #8) as merged.

*Merged with `dev` after `feat/toggle-crouch-sprint` (PR #8):* conflicts in `src/App.tsx` (both new settings kept: `toggles` and `fov`) and this file (both entries kept). `MainMenu.tsx` and `Engine.ts` merged without conflicts.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- FOV logic, 10/10 checks passing:
  - The default is 90.
  - `parseFov` keeps 60/90/120, clamps 30 → 60 and 200 → 120, rounds 89.6 → 90, and gives 90 for junk (`undefined`, `null`, `"100"`, `NaN`, `Infinity`, objects).
  - 60°, 90° and 120° on 16:9 convert to vertical and back exactly.
  - Aiming zooms 75° → 50° exactly as before.
- Headless Chrome against the real server, 12/12 checks passing:
  - The entry sits between Mouse Sensitivity and Volume, and the slider runs 60–120 in steps of 1 with 90 as the default.
  - Moving it updates the label and saves straight away. It can't go past 120, and the value survives a reload.
  - ↓ ↓ ↑ moves through the entry, and Enter opens it.
  - Saved values of 999, "wide" and 10 load as 120, 90 and 60.
  - **In a match**, the crosshair gap (which the engine works out from the camera's FOV) at 60° vs 120° and at 90° vs 120° matched the expected ratios exactly: 3.000 and 1.732. The camera really uses the setting.
  - Screenshots at 60° and 120° show the gun the same size while the world view widens.
- After merging `dev` (hold/toggle, PR #8): `npm run build` passes and the browser test passes, 14/14. That includes two new checks: saving the FOV keeps the `toggles` setting, and a saved Crouch: Toggle and FOV 100 both load.
- **Not yet play-tested by hand**, in particular how 90° feels compared with the old, wider view.

### 2026-12-07 · `feat/toggle-crouch-sprint`
**Status:** merged into `dev` (PR #8, merge commit `6c37af1`).

Sprint and crouch can each be set to **Hold** or **Toggle**. With Toggle, one press turns it on and it stays on until the key is pressed again.

- **Setting:** Options → Controls has a Hold / Toggle switch for Sprint and one for Crouch, under the key list. Both default to Hold, so nothing changes unless the player picks Toggle. The choice is saved in the settings as `toggles: { sprint, crouch }`. `parseToggles` treats anything but `true` as Hold, so old or hand-edited saves load safely.
- **Toggle crouch:** a tap crouches, and you stay crouched, even on the pause screen, until the next tap. A held crouch still ends when the mouse is released, as before.
- **Toggle sprint:** a tap turns sprint on. You sprint whenever you move forward, and it stays on when you stop, until the next tap. The usual rules still apply on top: no sprinting while aiming, firing or crouched, and sprinting resumes once those end.
- **Respawning** resets both toggles, so you come back standing and at walking pace.
- **Labels:** the key list and the pause screen show the mode, for example "Sprint (hold)" and "Crouch (toggle)". The swap note and the "press a key" box use the same names. The crouch action's base name is now "Crouch" instead of "Crouch (hold)".
- **Revert to default** now also sets both back to Hold, and it is enabled when only a toggle has changed.
- No server or protocol change: the client still sends whether it is crouching.

Files: `src/game/controls.ts` (`ToggleAction`, `Toggles`, `DEFAULT_TOGGLES`, `parseToggles`, `togglesDefault`, `actionName`), `src/game/Engine.ts`, `src/App.tsx`, `src/components/MainMenu.tsx`, `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/styles.css`, `README.md`, `dustline.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- Logic checks, 6/6 passing: both default to Hold; missing or junk saved toggles (including `"true"` as a string) mean Hold; saved toggles are kept and unknown keys dropped; a JSON round trip; only sprint and crouch can toggle; names show the mode.
- The controls checks from `feat/controls` still pass, 21/21.
- Headless Chrome against the built game (with pointer lock faked), 23/23 passing:
  - Editor: both switches start on Hold; choosing Toggle is saved straight away and renames the action; Revert to default puts both back on Hold and disables itself; Toggle survives a page reload.
  - Match: a tap of C crouches, and the server still sees it after the key is let go and on the pause screen; the pause screen lists "Sprint (toggle)" and "Crouch (toggle)"; a second tap stands up.
  - Sprint: with one tap of Shift, 0.7 s of W covers 6.1 m against 3.9 m walking. It still sprints after stopping with nothing held, and a second tap brings it back to walking pace. The runs go along an open lane by the wall, because sandbags sit 2.2 m in front of some spawns.
  - Respawn: crouch toggled on, then killed by a second test client; after respawning the player is standing, and one tap crouches again.
- The `feat/controls` browser test (Hold mode) still passes, 25/25.
- **Not yet play-tested by hand.**

### 2026-12-07 · `feat/hard-bot-ai`
**Status:** merged into `dev` (PR #7, merge commit `848ae94`).

Second of the two bot PRs: Hard bots get tactics and an adaptive AI that learns between matches. The owner chose adaptive AI over a neural network. Easy and Medium are unchanged. See §4 Bots for how it works.

- **`server/hardBot.ts` (new):** `HardBot extends Bot`. Adds hearing, contact memory, threat-based targets, lead aim, standing still to fire bursts, retreating to cover and ambushing, tactical reloads, hunting by grudge or leader, vantage points, flanking, holding angles and pre-aiming. Uses the Hard skill's numbers unchanged.
- **`server/brain.ts` (new):** `BotBrain`, shared by all Hard bots. Holds heat maps (traffic, won, lost), a model of each human by name, and 6 fighting styles that evolve (UCB1). Old data fades after every match. Saved as JSON.
- **`server/bot.ts`:** refactored so `HardBot` can build on it. Fields are `protected`; there are hooks (`onHurt` with the damage, `onDealt`, `onDeath`) and helpers (`newTarget(now, scale)`, `aimAndShoot`, `fightMove`, `setPath` with an extra cost, `followPath` with a look direction, `turnTowards`, `finishReload`). `rand`, `BOT_SPEED` and `HALF_FOV` are exported. Easy/Medium behaviour is the same.
- **`server/nav.ts`:** `findPath` takes an optional extra cost per cell (used to avoid dangerous ground). New: `freePointNear`, and `coverNear` (the nearest spot that no given enemy eye can see).
- **`server/game.ts`:** Hard slots get a `HardBot`. Gunshots are kept as `noises` for 3 s. Damage and kills are reported to the bots and the brain. The brain observes positions twice a second and is told when a match ends (decay, save). The `Game` constructor takes a brain (default: in memory only).
- **`server/index.ts`:** loads the brain from `BOT_BRAIN` (default `data/bot-brain.json`, `off` keeps it in memory) and saves it on SIGINT/SIGTERM. The banner shows how many finished matches the brain has learned from, and where it is saved.
- **`.gitignore`:** `data/`. The brain belongs to each server, not the repository.
- **README:** Hard description, `BOT_BRAIN`, and how to reset the learning.
- **Merged with `dev` after `feat/controls` (PR #6):** conflicts in `server/bot.ts` (crouch-aware aim, now passed through `aimAndShoot`) and this file (both entries kept). `HardBot` is crouch-aware too. It checks sight to a crouched enemy's chest (0.8 m) and uses their crouched eye height when looking for cover. Its style's aim height (chest to head) moves down onto a crouched target's chest and head. Without that, a crouching player took Hard bots 30–60% longer to kill.

*Found and fixed while measuring:*
- **Hunting walked into the player's usual spots.** In 1 Hard bot vs a scripted player, that *raised* the player's K/D (1.03–1.05, against 0.83–0.88 without it) and found them no faster. Hard bots now watch those places from a vantage point instead, which removed the harm.
- **Style learning stalled.** One unlucky life sank a new style for good, and evolution stopped once fewer than 3 styles had been tried enough. With exploration fixed, trying styles cost about 3 points of kill share. Styles now start from their parent's score, are judged slowly, and are replaced only when clearly worse.

*Verification* (headless simulations that drive the real server code; numbers from the final code):
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- **Tactics: clear gain.** With 3 new Hard vs 3 old Hard over 40 matches, the new bots took 56–60% of the kills in every 10-match block (K/D 1.13–1.24 against 0.78–0.87). A scripted player that keeps to one corner and shoots back well (60 m sight, 0.35 s reaction) had a K/D of **2.22–2.36 against 3 old Hard bots and 1.15–1.33 against 3 new ones** (3 runs of 24 matches).
- **Learning: no measurable gain yet.** Against the old Hard bots, the new ones took 57–60% of kills with the learned brain, 56–57% with a brain wiped before every match, and 58–59% with learning switched off. Against the scripted player, the player's K/D was 1.23–1.35 with learning, 1.29–1.52 with a wiped brain, and 1.15–1.33 without learning. Repeat runs of the same setup differ by about ±1.5 points of kill share (±0.1 K/D), so these differences are noise. Keeping the brain between matches does beat wiping it every match. Things learning does do: it settles on a fighting style, learns each player's usual spots, and pre-aims them. Switching off pre-aiming at learned spots made the bots measurably worse.
- Free-for-all: the new Hard bots killed each other 830 times in 40 matches.
- Server cost with 8 Hard bots: 0.021 ms per tick (old Hard: 0.018 ms; the budget at 30 Hz is 33 ms).
- Saving and loading, 7/7 checks passing: a finished match saves (and creates the folder); a loaded brain equals the saved one; players are remembered by name; a corrupt file, negative counts or a missing file start a fresh brain without crashing; out-of-range style numbers are clamped.
- Easy and Medium after the refactor: median time to kill a player standing still at 15 m was 10.5 s and 2.5 s (PR #4: 11.4 s and 2.6 s; the difference is within run-to-run noise).
- Real server (`tsx server/index.ts` with `BOT_BRAIN` pointed at a temp file): a client joined with Hard, Hard and Medium bots, and Ctrl+C saved the brain with that player's name and position samples. A restart loaded it. `BOT_BRAIN=off` wrote nothing.
- After merging `dev` (crouching): every check above still passes with the same results (new Hard 54–56% of kills against old Hard; the scripted player's K/D was 2.16 against old Hard and 1.22–1.39 against new Hard; Easy 11.6 s, Medium 2.6 s). Median time to kill a target standing still at 15 m, standing vs crouched: Medium 2.93 / 2.97 s, Hard 1.63 / 1.57 s, and Hard with a head-height style (1.45 m) 1.73 / 1.47 s. Before the HardBot crouch fix, that last one took 2.53 s on a crouched target.
- **Not yet play-tested by hand.** Whether Hard *feels* smarter, and whether learning helps against real players, still needs real games.

### 2026-12-07 · `feat/controls`
**Status:** merged into `dev` (PR #6, merge commit `9640797`).

Adds crouching and lets the player remap every control.

- **Crouch:** hold C (the default) to crouch. The view eases down from 1.62 m to 1.12 m, speed drops to 2.6 m/s, sprinting is blocked, and spread is ×0.8. The hitbox shrinks: the body box goes from 1.45 m to 1.0 m and the head sphere from 1.6 m to 1.1 m, so behind the 1 m sandbags only the head shows. All the numbers are in `shared/constants.ts` (`CROUCH_*`, `eyeHeight`, `chestHeight`).
- **Network:** `input` carries `crouch`, and each snapshot player carries `crouching`. The server uses them for the shooter's eye height, the target's hitbox and the hit direction. It resets them on respawn, and only `crouch: true` counts. Bots aim at a crouched target's chest (0.8 m instead of 1.2 m). Collision height is unchanged, because the map has no overhangs.
- **Soldier model:** the legs now have knees. Two-bone IK keeps each foot under its hip while the upper body sinks 0.5 m, so other players see a real crouch that matches the hitbox, with a shorter walk swing.
- **Remapping:** Options → Controls is now an editor. Click an action, then press any key or mouse button; Esc cancels and can't be bound. Each action has one binding. Picking a key that another action uses swaps the two, and a note says what moved. The press and its release (or the click) are swallowed, so binding Space, Enter or a click can't also press a menu button. A warning shows when Ctrl or Cmd is bound, because a page can't block shortcuts like Ctrl+W.
- **Revert to default:** a button under the list puts every binding back. It is disabled when nothing has changed.
- **Saved and checked:** bindings are saved with the other settings. On load, `parseBindings` keeps valid, unique saved keys; anything missing gets its default, or stays unbound if another action already took that key. Junk, Escape and unknown action names are ignored.
- **Engine input:** keys and mouse buttons go through the bindings (`held` actions instead of raw key codes). The pause screen's key list and the HUD's reload hint show the player's own keys. The key list now reads down each column.

Files: `src/game/controls.ts` (new), `shared/constants.ts`, `shared/physics.ts`, `shared/protocol.ts`, `server/game.ts`, `server/bot.ts`, `src/game/Engine.ts`, `src/game/Soldier.ts`, `src/App.tsx`, `src/components/MainMenu.tsx`, `src/components/Hud.tsx`, `src/components/GameView.tsx`, `src/styles.css`, `README.md`, `dustline.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- Logic checks, 21/21 passing:
  - Bindings: crouch defaults to C; the defaults are unique; junk saved data gives the defaults; saved keys are kept; a clashing default is unbound, not duplicated; Escape, bad codes and unknown names are ignored; a rebind swaps or moves; mouse buttons can be bound; the Ctrl warning; a JSON round trip.
  - Server: the standing hitbox is unchanged; crouched, a shot at standing head height misses and the head is at 1.1 m; the snapshot reports crouching; only `crouch: true` counts; respawning stands you up; a crouched shooter fires from 1.12 m; a hard bot still lands hits on a crouched player.
- The pistol checks from `feat/pistol` still pass, 13/13.
- Headless Chrome against the dev servers (with pointer lock faked, since headless Chrome has none), 25/25 passing:
  - Editor: Crouch shows C; rebinding is saved to localStorage straight away; the swap note; Esc cancels; binding a click doesn't also press a menu entry; Revert to default restores everything and then disables itself.
  - Match (with Crouch moved to V): holding V crouches, which the server sees, and releasing stands you up; C does nothing; W walks 4.8 m and crouch-walking covers 2.4 m in the same time; 2 and Q still switch weapons; Tab shows the scoreboard; the pause screen lists V for Crouch.
- The crouching soldier was rendered and checked against the hitboxes. The editor, the "press a key" box and the pause list were checked in screenshots.
- **Not yet play-tested by hand** in a browser (how crouching feels, and rebinding with a real mouse and keyboard).

### 2026-12-07 · `feat/pistol`
**Status:** merged into `dev` (PR #5, merge commit `23ebc23`).

Adds a pistol as a second weapon. It is deliberately simple, because gunplay will be reworked soon.

- **Pistol:** "M9 Pistol", semi-automatic (one shot per click), 30 damage per body hit and 60 per headshot, so 4 body shots or 2 headshots kill. 12-round magazine, 48 reserve, 1.5 s reload, 100 m range. All its numbers live in `PISTOL` in `shared/constants.ts`.
- **Switching:** 1 = rifle, 2 = pistol, Q = the other one. The new gun rises from below the screen over 0.35 s, with a short sound. You can't fire, aim or reload until it is up, and switching mid-reload cancels the reload (and its remaining sounds). Everyone spawns with the rifle and full ammo for both guns.
- **Weapon stats:** `shared/constants.ts` now has a `WeaponStats` type, `RIFLE` and `PISTOL`, a `WEAPONS` table and `isWeaponId`. Recoil and bloom per shot moved from hard-coded numbers in `Engine.ts` into the stats, with the rifle's values unchanged.
- **Network:** `shoot` and `shot` carry a `weapon` field. The server ignores a `shoot` without a valid weapon id and applies that weapon's range and damage. `Game.fire` defaults to the rifle, so bots are unchanged.
- **Fire-rate limit:** the per-player token bucket became a budget of seconds, where each shot costs its weapon's `fireInterval`. The rifle behaves exactly as before (3 spare shots at 0.1 s). Alternating weapons can't beat the average rate.
- **First-person model:** `Weapon.ts` now builds one model per gun: the rifle (unchanged) and a pistol held in both hands, with iron sights whose bright front post sits on the screen centre when aiming. There is also a weapon-switch pose.
- **Sound:** a sharper, shorter pistol shot, also for other players' pistol shots. Reload sounds follow each weapon's reload time.
- **HUD:** shows the held weapon's name and ammo. The low-ammo warning starts at a quarter of the magazine (8 for the rifle, as before; 3 for the pistol). The Controls list has the new keys.
- **Scavenging:** a kill adds one magazine to each gun's reserve, up to 3 magazines over the starting reserve (for the rifle that is +30 up to 210, as before).

Files: `shared/constants.ts`, `shared/protocol.ts`, `server/game.ts`, `src/game/Engine.ts`, `src/game/Weapon.ts`, `src/game/Audio.ts`, `src/game/hud.ts`, `src/components/Hud.tsx`, `README.md`, `dustline.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 22.23.4.
- Server logic checks, 13/13 passing: pistol body shot 30 and headshot 60; rifle still 25; 4 pistol body shots kill; `shot` names the weapon; a missing or invalid weapon id (`constructor`, `__proto__`, a number, null…) is ignored without throwing; pistol: 3 shots at once allowed and the 4th dropped, 40 shots at its top rate with network jitter all register, spamming at twice the rate is capped to about one per 0.2 s; rifle: a 30-round magazine with jitter registers fully and 1200 rpm spam is capped near 600 rpm; alternating weapons stays within the time budget; bots still fire rifle shots.
- The first-person models were rendered in headless Chrome (a temporary preview page, since deleted): the rifle is unchanged; the pistol's front post sits on the screen centre when aiming; the switch and reload poses look right.
- **Not yet play-tested by hand** in a browser (switching, semi-auto feel, the HUD and sounds in a real match).

### 2026-12-07 · `feat/bot-settings`
**Status:** merged into `dev` (PR #4, merge commit `152d28f`).

First of two PRs for configurable bots: bot count, Easy/Medium/Hard, and a difficulty for each bot. The second PR will give Hard an adaptive AI that learns between matches.

*Decisions (owner):* the lobby size is the bot count + 1 and friends who join take a bot's place; Hard gets an adaptive, learning AI rather than a neural network; the work is split into two PRs.

- **Menu (Play Offline):** a bot count stepper (1–8), an "All bots" Easy/Medium/Hard switch, and a picker for each bot, named as in the game. Choices are saved in the settings (`bots`, one difficulty per bot; default 3 × Medium) and sent in `join` with Play Offline only.
- **Server lobby:** the host's bot list sets up the lobby. Its size is bots + 1, each human takes the last bot's place, and the bot comes back when they leave. A full lobby answers `full {max}`. Other players' lists are ignored. `BOTS` now takes a number (1–8) and `BOT_SKILL` takes easy/medium/hard; together they are the defaults for a host who sends no list (Play Online). `normal` still works and means medium.
- **Difficulty:** each bot has its own `Skill` (see §4 Bots). Hard is the old hard. Medium is the old normal with every number 10% worse, about 20% weaker overall. Easy has wide spread and slow reactions and turning, and never dodges or chases.
- **Room for 9 players:** 5 more player colors (9 in total), 4 more spawn points (12 in total) and an 8th bot name.
- **Scoreboard:** bots are tagged EASY BOT / MEDIUM BOT / HARD BOT.

Files: `shared/constants.ts` (bot constants, `BOT_NAMES`, `parseBotList`, colors, `MAX_PLAYERS` = 9), `shared/protocol.ts` (`join.bots`, `full.max`, `skill` on snapshots and standings), `shared/map.ts` (spawns), `server/bot.ts` (per-bot `SKILLS`, `parseSkill`), `server/game.ts` (lobby size, bot slots), `server/index.ts` (env defaults, join), `src/App.tsx`, `src/components/MainMenu.tsx`, `src/components/Scoreboard.tsx`, `src/game/Network.ts`, `src/styles.css`, `README.md`.

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0.
- Headless simulation of the real server code, all 20 checks passing: host list applied; bots named by slot; lobby size = bots + 1; a friend's list ignored and the last bot replaced; a 5th human refused in a 3-bot lobby; a bot returns when a friend leaves; unique colors; an empty server keeps no bots; defaults without a list; `BOTS=off` lobby of 4; 8 bots + host = 9 players with 9 colors and no shared spawns; `parseBotList` rejects bad input (empty, 9 entries, unknown names, non-arrays); `parseSkill`; all 12 spawns clear of boxes.
- Difficulty, simulated: mixed free-for-all K/D was easy 0.10, medium 1.04, hard 2.18. Medium got 18% fewer kills than the old normal over 100 head-to-head matches. Median time to kill a player standing still at 15 m was easy 11.4 s, medium 2.6 s, hard 1.7 s.
- Headless Chrome against `npm start`, all passing: the stepper stops at 1 and 8; the "All bots" switch and per-bot pickers work and are saved; Deploy creates exactly the chosen bots (server log `new lobby: 5 bots (hard, easy, hard, hard, hard)`); a second client's list is ignored and it replaces the last bot; the scoreboard shows the difficulty tags; the 7th human in a 5-bot lobby gets `full (max 6)`; a server started with `BOTS=5 BOT_SKILL=normal` gives 5 medium bots to a client that sends no list.
- **Not yet play-tested by hand.** In particular, how Easy and Medium *feel* against a real player.

### 2026-12-07 · `feat/traditional-main-menu`
**Status:** merged into `dev` (PR #3, merge commit `19ded39`).

Replaces the single-form main menu with a traditional game menu: a list of entries on the left and a panel for the selected entry on the right.

- **Play Offline:** callsign and **Deploy**. Connects to the page's own host (this computer or the LAN), which is what Deploy did before. A one-line note says bots fill the empty slots.
- **Play Online:** callsign, server address and **Connect**, which stays disabled until an address is entered. Replaces the "Connect to another server…" link. Below it are the "Playing with friends" text from the old menu (moved here at the owner's request) and a short note on hosting over the internet.
- **Options:** opens three sub-entries: **Controls** (the key list), **Mouse Sensitivity** and **Volume**. Volume was kept from the old menu so the setting isn't lost.
- **Exit:** calls `window.close()`. Browsers allow that only for some tabs, so otherwise the panel asks the player to close the tab.
- The Up and Down arrows move between entries and Enter selects. The menu opens on the play mode used last, and connection errors show in that panel.
- Settings are now saved to localStorage on every change, not only on Deploy, because Options sits outside the play forms. A saved server address is now used only by Play Online; Play Offline always uses the page's own host.
- The menu is anchored to the top of the screen, so switching to a taller panel doesn't move the logo and entries.

Files: `src/components/MainMenu.tsx` (rewritten), `src/App.tsx` (`PlayMode`, `onChange`, last-used mode), `src/styles.css` (menu list and panel styles; removed the now-unused `.menu-grid` and `.link`), `README.md` (new Menu section, Deploy and Play Online wording).

*Verification:*
- `npm run build` (type-check and production build) passes on Node 24.23.0 / npm 12.2.3.
- Headless Chrome against `npm start`, all passing: every entry opens its panel; Options shows its 3 sub-entries; Connect stays disabled with an empty address; the sensitivity slider is saved to localStorage straight away; the arrow keys walk Play Offline → Play Online → Options → Controls → Mouse Sensitivity → Volume → Exit and back; Play Offline → Deploy enters a match with bots; Exit shows its message when the tab can't be closed.
- **Not yet play-tested by hand** in a normal browser window.

### 2026-12-06 · `fix/code-review-baseline`
**Status:** merged into `dev` (PR #2, merge commit `66059e2`).

Fixes all 14 findings from the first full `/code-review` of `src/`, `shared/` and `server/`, to give the game a solid baseline.

*The server could be crashed by any client (all 3 reproduced before the fix):*
1. **Malformed WebSocket messages** (`null`, `pos: 1`, `origin: {}`, wrong-length arrays) threw inside the message handler and killed the process. Fix: object check, `isVec3` validation, try/catch (`server/index.ts`, `server/game.ts`, `shared/math.ts`).
2. **No `error` listener on sockets**, so one invalid frame (bad UTF-8, protocol violation) crashed the server. Fix: per-socket listener that drops just that connection, plus `server`/`wss` error handlers (`server/index.ts`).
3. **Bad `%` encoding in a URL** (`GET /%`) crashed the server. Fix: try/catch, answer 400 (`server/index.ts`).
4. **Static files:** a file vanishing mid-request (stat race, stream with no error listener) could crash the server, and the `startsWith(DIST)` check allowed sibling folders such as `dist-old/`. Fix: safe `isFile`, stream error handling, `path.relative` containment check (`server/index.ts`).

*Gameplay:*

5. **The server dropped legitimate full-auto shots.** The fire-rate check used the 33 ms tick clock, so a normal 100 ms gap could look like 67 ms and fail the 70 ms limit. Fix: wall-clock token bucket (`server/game.ts`).
6. **Every player heard a death sound at match restart**, because the reset marked everyone dead. Fix: the reset respawns everyone immediately (`server/game.ts`).
7. **A timer-end tie named the first-joined player the winner.** Fix: equal kills and deaths is a draw (`server/game.ts`).
8. **Shooting a spawn-protected player drew blood** even though no damage was done. Fix: the server sends `hitPlayer: false` for protected targets, and the client's local prediction skips blood for them (`server/game.ts`, `src/game/Engine.ts`).
9. **The client sent its position about 20–25 times a second instead of 30** on 60 Hz screens (the timer reset caused frame-jitter misses). Fix: fixed-step schedule (`src/game/Engine.ts`).

*Polish:*

10. Your tracers started at last frame's muzzle position. Fix: update the camera before the gun each frame (`src/game/Engine.ts`).
11. The scoreboard stuck open after switching windows while holding Tab. Fix: close it on blur (`src/game/Engine.ts`).
12. The first-person magazine was drawn 3 cm too high. Fix: keep its shifted resting height (`src/game/Weapon.ts`).
13. A connection drop just before the game view mounted left a frozen screen. Fix: `Network.onClose` runs right away if the socket already closed (`src/game/Network.ts`).
14. `BOT_SKILL=constructor` (or any other inherited object property name) broke the bots. Fix: `Object.hasOwn` (`server/bot.ts`).

*Verification:*
- `npm run build` (type-check and production build) passes.
- Logic checks on the server game code, 17/17 passing: draw/winner rules; restart respawns with no kill messages; a 30-round magazine with realistic timing jitter fully registers; burst and sustained rate caps; spawn protection blocks damage and blood; malformed fields are ignored without throwing.
- End-to-end against a running server, all passing: `null`, invalid UTF-8 and malformed-field messages keep the server up; `GET /%` gets a 400; `/..%2fdist-<sibling>/…` gets a 403; normal pages get a 200; a port already in use prints a clear message; `BOT_SKILL=constructor` falls back to `normal` with 3 working bots.
- The client-side fixes (#8 local blood, #9–#13) were type-checked and built, but **not yet play-tested in a browser**.

### 2026-12-06 · `chore/node-engines-and-dustline-md`
**Status:** merged into `dev` (PR #1, merge commit `c6636f6`).

- **`package.json`:** added `"engines": { "node": ">=22.12" }`. Vite 8 needs Node `^20.19 || >=22.12`, and the project targets the Node 22 line. npm now warns when someone installs on an older Node.
- **`package-lock.json`:** updated to record the new `engines` field.
- **`README.md`:** the Node requirement now says 22.12 or newer instead of 18, to match `engines`.
- **`dustline.md`:** created. This file holds the workflow rules, the project summary and the change log.
- **Repository:** pushed `dev` to `origin` (same commit as `main`, `9e07a1b`) so this PR can target it.
- **Dependency check (no change):** `npm audit` found 0 vulnerabilities. Every dependency is at the newest version its range allows.

### 2026-12-06 · `main` @ `9e07a1b`
**Status:** committed.

- First commit: the full game (client, server, shared code, README).
