# DUSTLINE – Free For All

A simple browser military FPS. There is one mode: **free-for-all against 1–8 bots**. The first player to 20 kills wins, or whoever leads when the 5-minute timer runs out. You choose how many bots there are, how hard each one is, the time limit (1–30 minutes) and the kill limit (5–100). Friends who join take a bot's place, so you can play alone or with friends.

Built with **React + TypeScript (.tsx)**, **Three.js**, and a small **Node WebSocket server**. There are no image files: the textures are drawn on canvases. The guns' sounds are real recordings (The Free Firearm Sound Library, CC0, in `public/sounds/`); every other sound is synthesized in code. The soldiers' heads start from MakeHuman's base mesh and face shapes (CC0; `tools/head/`). All are played with the Web Audio API.

## Run it

You need Node.js 22.12 or newer.

```bash
npm install
npm run dev
```

Open **http://localhost:5173**, choose **Play Offline**, enter a callsign and click **Deploy**. Click the screen to grab the mouse.

`npm run dev` starts two things: the game server on port 3001 and the Vite dev server on port 5173. Vite forwards the `/ws` WebSocket to the game server.

### Tests

```bash
npm test
```

This runs the unit tests in `tests/` with Vitest. They take about a second and need no browser. They cover:
- the shared movement, hitbox and grenade code;
- the server's match rules (joining, shooting, grenades, kills, the match timer), played through fake connections on the real map;
- the settings and key-binding checks;
- the synthesized sounds, the recorded ones (each in place, credited and CC0) and the echoes off the level;
- the shape modeller, the gloved hands and the boot.

`npx vitest` keeps them running and reruns them on every save.

Every pull request runs **Test Run** on GitHub Actions (`.github/workflows/test.yml`): the type check, the production build and the tests. A pull request into `dev` or `main` can be merged only once Test Run passes.

### In VS Code

Open the folder (**File → Open Folder…**), then run `npm install` once in the terminal (**Terminal → New Terminal**).

- **F5** (Run and Debug → *Play in Edge* or *Play in Chrome*) starts `npm run dev` and opens the game in a browser you can debug: breakpoints in the `.tsx`/`.ts` client files work.
- **Ctrl+Shift+B** starts the dev servers without opening a browser.
- **Debug game server** runs the server under the debugger, so you can put breakpoints in `server/`. Stop `npm run dev` first, since both use port 3001, and start the client separately with `npm run dev:client`.

## Play with friends

**Same network (LAN):** run `npm run dev` on one computer. Everyone else opens `http://<that computer's IP>:5173`. The server prints the address when it starts. If friends can't connect, allow Node through the firewall.

**One port, production build:**

```bash
npm run build
npm start          # serves the game + WebSocket on http://localhost:3001
```

Over the internet, forward port 3001 on your router, or expose it with a tunnel such as ngrok or Cloudflare Tunnel. Friends open that URL.

On the menu, **Play Online** lets a client join a game server at a different address (for example `192.168.1.20:3001`).

### Server settings (environment variables)

| Variable    | Default  | Meaning                                  |
|-------------|----------|------------------------------------------|
| `PORT`      | `3001`   | Port for the game server                 |
| `BOTS`      | `on`     | Number of bots, `1`–`8`. `on` = 3. `off` = no bots, up to 4 humans. |
| `BOT_SKILL` | `medium` | Bot difficulty: `easy`, `medium` or `hard` (`normal` also works and means `medium`) |
| `BOT_BRAIN` | `data/bot-brain.json` | Where Hard bots keep what they have learned. Another file path, or `off` to learn only until the server stops. |

`BOTS` and `BOT_SKILL` are the defaults for a lobby whose first player doesn't choose bots, for example a player who joins with **Play Online**. A player who starts a match with **Play Offline** picks their own bots, time limit and kill limit instead (a lobby without a choice gets 5 minutes and 20 kills).

Hard bots save what they learn at the end of every match and when the server is stopped. To make them start over, stop the server and delete `data/bot-brain.json`. The file stays on the computer that runs the server and isn't part of the repository.

Examples: `BOTS=6 BOT_SKILL=hard npm start` (macOS/Linux) or `set BOTS=6&& set BOT_SKILL=hard&& npm start` (Windows cmd).

## Menu

| Entry        | What it does |
|--------------|--------------|
| Play Offline | Joins the game server on this computer or your local network. Choose the time limit (1–30 minutes), the kill limit (5–100), 1–8 bots and each bot's difficulty. |
| Play Online  | Joins a game server at an address you type in |
| Options      | Controls (remap any key or mouse button), Mouse Sensitivity, Field of View (60°–120°, default 90°), Crosshair (type: Cross, the default, Cross + Dot, T, Circle, Circle + Dot or Dot; color: White, the default, Green, Yellow, Cyan, Red, Pink or any custom color; size from 33%, a third, to 100%, the default; with a preview; and the hitmarker: show it or not, its sound on or off, and red or white on headshots), Graphics (VSync, FPS with 1% lows, frame time with P99 and slow-frame counts, ambient occlusion, bloom, and motion blur, off by default) and Volume. Changes are saved automatically. |
| Exit         | Closes the tab if the browser allows it; otherwise asks you to close it |

Use the mouse, or the Up and Down arrows and Enter.

### Frame counters

Under **Options → Graphics**, enable **Show FPS counter** for average FPS and the 1% low. Enable **Show frame time** for average, P99 and maximum frame time and the number of frames over 33 and 50 ms. The averages update every half second. The other measurements use up to 600 recent frames and reset when tab visibility changes. The 1% low uses the average duration of the slowest 1% of frames. The counters measure time between game frames, including visible stalls.

## Controls

Default keys:

| Key         | Action           |
|-------------|------------------|
| W A S D     | Move             |
| Mouse       | Aim              |
| Left click  | Fire             |
| Right click | Aim down sights  |
| Left Shift  | Sprint           |
| Space       | Jump             |
| C           | Crouch           |
| Q / E       | Lean left / right |
| R           | Reload           |
| 1 / 2       | Primary weapon / Pistol |
| 3           | Grenade          |
| G           | Quick throw grenade |
| X           | Switch weapon    |
| Tab         | Scoreboard       |
| Esc         | Release mouse    |

With the sniper rifle, **right click goes up to the scope and back down**, and **the mouse wheel switches between 4× and 8×** while you look through it (up zooms in). While you look through it, **hold Left Shift to hold your breath** and steady the reticle.

With the grenade in hand (3), **left click throws it far** (overhand) and **right click lobs it close** (underhand): press to pull the pin, hold to keep it ready (for a far throw your free hand reaches out towards where you aim), let go to throw. **G** throws one far straight from your gun and brings the gun back.

You can remap every control except Esc in **Options → Controls**. Click an action, then press a key or a mouse button (Esc cancels). Each action has one key. If you pick a key that another action already uses, the two actions swap keys. Sprint, crouch and aim down sights can each be set to **Hold** (the default: only while the key is down) or **Toggle** (press once to start, press again to stop). A toggled sprint also ends when you stop, aim, fire or crouch, and the next sprint needs a new press. **Revert to default** puts every key back and sets all three to Hold. Your choices are saved with the other settings, and the pause screen in a match lists them.

Switch weapon used to be on Q. If you saved your keys before leaning was added, Switch weapon moves to X so that Q leans left, unless you already use X for something else. In that case Switch weapon stays on Q and Lean left has no key until you pick one.

## Gameplay

- **The join screen:** when a match loads you aren't in it yet. The match carries on below you, seen from above, with the number of soldiers fighting, the kill limit and the time left. Nobody can shoot you until you click **Join match** (or press Enter); then you spawn with spawn protection as usual. **Leave match** takes you back to the menu.
- **Loadout:** pick your primary weapon in **Loadout** on the main menu, on the join screen or on the pause screen: the BR-7 battle rifle, the MP5A3 submachine gun, the Remington 870 shotgun or the AWM sniper rifle. You always carry the pistol and two grenades as well. A change on the join screen applies when you join; during a match it comes with your next spawn.
- **AWM sniper rifle** (1, if picked) with a 4×/8× scope that magnifies the world inside its lens. Bolt action (about 1.35 s between shots while you work the bolt), 5-round magazine, chambered in .338 Lapua Magnum: **100 damage to the head** (a kill from full health) and **75 to the body**. From the hip it is wildly inaccurate; scoped and standing still it puts the round on the red dot. The reticle sways while you look through the scope, less crouched and more on the move, and holding your breath steadies it for up to 4 s (then it sways harder until your breath is back). From 15 m away and further, its scope glints at the soldier it points at, so a sniper can be spotted at range. Reload 2.7 s with rounds left (5 + 1), 3.6 s from empty, when you work the bolt to chamber a round.
- **MP5A3 submachine gun** (1, if picked) with iron sights: a hooded front post seen through the rear drum's aperture (the drum fades as it comes up to your eye). Full auto at 800 rpm, 30-round magazine, chambered in 9×19 mm: **22 damage** to the body and 44 to the head up to 25 m, falling off to 15 (30) from 50 m on. It is the steadiest gun from the hip, the quickest to come up to the sights and the quickest to reload (1.8 s with rounds left, 30 + 1; 2.4 s from empty, when you pull the cocking handle back and let it fly), and its kick is light. It needs more hits than the BR-7, so it wins up close and on the move.
- **870 Wingmaster shotgun** (1, if picked), a pump-action 12 gauge with a bead on its vent rib: each shell throws **8 pellets of 00 buckshot, 19 damage each** (×1.5 to the head). Up close every pellet strikes and one shell to the chest kills out to 12 m (about half the time at 15 m); the pattern opens and the pellets slow with distance, so further out it takes two or more, and past 30 m each pellet does 4.75. You work the pump after every shot (about 0.8 s a shot; the fore-end comes back, the hull flies out, and it goes home). It holds 4 in the tube and 1 in the chamber, and you reload it **a shell at a time** (0.5 s each, through the loading port under the receiver). From empty, the first shell goes in and you pump it into the chamber before loading the rest, so you can fire again after about 1.5 s. Pressing fire stops a reload after the shell in your hand and fires as soon as the gun is ready.
- Your weapons:
  - **M4 carbine** (1) with a red-dot sight. Full auto, 30-round magazine, 600 rpm, 30 damage per body hit, 60 per headshot (100 HP).
  - **M9 pistol** (2) with iron sights. One shot per click, 12-round magazine, 25 damage per body hit, 50 per headshot.
- **Health comes back when it's low:** at 30 or under, it climbs 5 a second until it reaches 50, even if you're hit again on the way up. Above 30 it doesn't come back on its own. This applies to bots too.
- Two **M67 frag grenades** per life, refilled when you respawn. Throw far with left click or lob close with right click; holding the pin out doesn't start the fuse, which burns for **3 s** once the grenade leaves your hand. It bounces off whatever it hits (a little in sand, a lot off steel), and its blast kills out to about 3 m and wounds out to 8 m. Cover blocks it, and your own grenade can hurt you. You can't switch away while the pin is out.
- Reload before you run dry. With rounds left, a reload is quicker (rifle 1.9 s, pistol 1.3 s) and you keep the round in the chamber, so you end up with 30 + 1 or 12 + 1. From empty it is slower (rifle 2.6 s, pistol 1.8 s), because you have to chamber a round: you pull the rifle's charging handle, or rack the pistol's slide, and let it slam home. Bots play by the same rules.
- A hit shoves the body: soldiers flinch, twist and stagger where the bullet strikes, and a headshot snaps the head back. The rifle's 5.56 mm round hits harder than the pistol's 9 mm. Damage is still set per gun for now.
- Switching weapons (1, 2 or X) takes 0.35 s, during which you can't fire. Switching in the middle of a reload cancels it, and switching while aiming down sights stops aiming: the new gun comes up at the hip, and you press aim again to use its sights. Taking out a grenade does the same.
- Bullets spread more when you move or jump and less when you aim down sights. Recoil climbs while you hold the trigger.
- Hold Q or E to lean left or right around a corner. Your view moves about 35 cm to that side, from the hips, and tilts slightly. Leaning works standing or crouched, walking and while aiming down sights. If you hold both keys, the one you pressed last wins. Sprinting ends a lean. You can't lean through a wall: next to one, you lean only as far as the gap allows. Other players see you lean, and your head and upper body really move, so they can hit what they see (and bots can spot a head leaning out from cover). Looking up or down, soldiers bend at the hips with their gun (bowing over to aim down, leaning back to aim up), and their head's hitbox moves with them.
- Walk up close to a wall or other cover and your gun pulls back and tilts up, so the barrel never pokes into it. The closer you are, the further it comes back. Once it is fully raised (almost touching) you can't fire or aim down sights until you step back, or lean out past the wall's edge. Other soldiers raise their rifles the same way.
- Press C to crouch: hold it, or set crouch to Toggle and tap it. Your view drops by half a metre, you move at about half walking speed, you can't sprint, and your shots spread 20% less. Your hitbox shrinks too, so behind sandbags only your head shows. Other players see you crouch.
- Each kill gives you a spare magazine for each gun, but never more spare rounds than you spawn with: 120 for the rifle and the MP5, 24 shells for the shotgun, 48 for the pistol.
- You respawn 5 s after dying (meanwhile your body lies where it fell, as a ragdoll), at a spawn point far from enemies, with 1.5 s of spawn protection. Firing ends the protection early.
- Bots fight everyone, each other included. They sprint when they have far to go (and don't shoot while sprinting, like you). They duck behind low cover such as sandbags to reload, and Medium and Hard bots also shoot over it crouched and may kneel in a long fight in the open. Difficulty is set per bot:
  - **Easy** isn't meant to be a challenge: poor aim, slow reactions, and it doesn't dodge or chase you.
  - **Medium** is a fair fight. Every second Medium bot carries the MP5 or the 870 shotgun instead of the rifle (it closes in to about 9 m with the shotgun). When its rifle runs dry in a fight, or you catch it reloading, it draws its pistol, and it reloads the rifle only once it's in the clear.
  - **Hard** carries the AWM sniper rifle (the only bots that do), every third one the MP5 and one of them the 870 shotgun instead, with which it fights closer: with the AWM it steadies on you for about half a second to a second before each shot, works the bolt between shots and draws its pistol for anyone within 8 m. It aims fast and well, handles its pistol like Medium, and fights with tactics: it hears gunfire, goes after whoever killed it or whoever is leading, flanks, backs off to cover when it is losing and waits for whoever follows. It also learns between matches: where players tend to be (each player by name), where fights are won and lost, and which fighting style works best. Learning is new, so expect it to be tuned after real games.
- The lobby holds the number of bots + 1. Each friend who joins takes a bot's place, and the bot comes back when they leave.
- The guns are recorded: an AR-15 and a Walther PPQ (the MP5 plays the pistol's 9 mm, a little deeper, and the shotgun the rifle's shot, much deeper and louder, with its pump synthesized), your own shots from behind the gun and other players' from close, mid and far, with every reload step, the dry fire and the trigger resetting as you let go. Everything else is synthesized. Sounds come from where they happen: panned around your head, quieter and duller with distance, late by the speed of sound, muffled behind cover, echoing off the walls, containers and crates around them. Footsteps, bullet impacts and grenade bounces sound like the surface they hit, you can hear other players' footsteps, and a grenade going off close leaves your ears ringing.
- The map is symmetric: shipping containers, sandbags, jersey barriers and crates, with a walled compound in the middle. Crate "stairs" next to the middle containers let you climb on top of them.

## Project layout

```
shared/            code used by both client and server
  constants.ts     all gameplay numbers (speeds, damage, calibers, kill limit...)
  map.ts           level layout (boxes) and spawn points
  physics.ts       collision, raycasts, hitboxes
  protocol.ts      network message types
  grenade.ts       grenade flight and blasts, the same on the server and every client
server/
  index.ts         HTTP + WebSocket server, game loop
  game.ts          FFA match logic, hit detection, respawns
  bot.ts           bot AI (roam, hunt, fight) for Easy and Medium
  hardBot.ts       the Hard bot: tactics, and what it learns
  brain.ts         what Hard bots learn, shared and saved to data/
  nav.ts           grid path finding (A*), cover and free spots for bots
src/
  App.tsx          menu <-> game screens, saved settings
  components/      MainMenu (with MenuDust, its drifting dust), Loadout (the primary weapon picker), GameView, Hud, Scoreboard (.tsx)
  game/
    Engine.ts      renderer, input, movement, shooting, net handling
    controls.ts    actions, default keys, remapping, hold/toggle (sprint, crouch, aim), key names
    graphics.ts    graphics settings, the frame loop (VSync on or off) and the FPS / frame time measurements
    crosshair.ts   crosshair type, color and size settings
    hitmarker.ts   hitmarker settings (show, sound, red on headshots)
    World.ts       builds the level, lights, sky
    softShadows.ts soft sun shadows: sharp where things touch the ground, softer further out
    sunlight.ts    shade on your own gun and hands when you stand in a shadow
    Soldier.ts     other players' models (camouflage, gear), their walk, run and sprint, and how hits shove them; also your own body, seen when you look down
    soldierHead.ts the soldiers' sculpted heads and faces, helmets and headsets, each soldier's look from their name
    ragdoll.ts     dead bodies: ragdoll physics against the level
    Weapon.ts      first-person rifle, MP5, shotgun, sniper rifle (and its scope's picture), pistol and grenade
    mp5Model.ts    the MP5A3: loads its Blender model (models/mp5_submachine_gun.glb) with its moving parts
    shotgunModel.ts the Remington 870: loads its Blender model (models/remington_870_shotgun.glb), its fore-end and bolt, and its shells
    sniperModel.ts the AWM-style sniper rifle model and its scope
    boltCycle.ts   the sniper rifle's bolt cycle: when the bolt lifts, comes back, goes home and turns down
    viewParts.ts   materials, hands and forearms shared by the first-person views
    sdfMesh.ts     builds smooth organic models (hands, boots) from blended shapes
    hand.ts        the gloved hand: its shape, and fingers posed round what they hold
    handPoses.ts   every hand pose (rifle, pistol, grenade, soldiers), built in the background
    handWorker.ts  builds the hands and boots in the background while the menu is up
    gunShapes.ts   the grip and handguard shapes the guns and hands share
    boot.ts        the soldiers' desert boots
    grenadeModel.ts the M67 grenade model
    grenadeView.ts the grenade in your hands: the pin pull and the far and near throws
    grenades.ts    grenades flying, bouncing and rolling in the world
    muzzleFlash.ts muzzle flash flame and its shadow-casting light
    parts.ts       builds models from simple shapes (merged per material)
    gunParts.ts    shapes and surface textures for the first-person guns
    debris.ts      spent casings, dropped magazines and grenade levers that bounce and settle
    Effects.ts     tracers, impacts, bullet holes, gun smoke, blood (spray, mist, splatters that dry, pools, drips), grenade blasts and scorch marks
    surfaces.ts    what a bullet hit and its material (block wall, concrete, metal, wood, sand)
    Audio.ts       places each sound in the world (direction, distance, delay, cover, echo) and mixes them
    audioSynth.ts  every sound synthesized sample by sample (the recorded ones replace the guns' as they load)
    audioWorker.ts makes the sounds in the background at the first click
    reflections.ts echoes of gunshots and blasts off the walls, containers and crates
    soundFiles.ts  which sounds are recorded (written by tools/sounds/build.ts)
    menuSound.ts   the main menu's click sound
    textures.ts    procedural textures (surfaces, blood, camouflage)
tests/             unit tests (npm test): shared code, the server's match rules, settings, sounds, hands and boots
public/sounds/    the recorded gun sounds (The Free Firearm Sound Library, CC0; see CREDITS.md there)
tools/sounds/     rebuilds the recorded sounds from downloaded recordings (needs ffmpeg)
tools/head/       builds the soldiers' head data (src/game/headMesh.ts) from MakeHuman's files (CC0)
.github/workflows/
  test.yml         Test Run: type check, build and tests on every pull request
```

## How the networking works

Each client simulates its own movement and sends its position 30 times a second. The server owns everything else: health, hit detection (it raycasts every shot against the level and the player hitboxes), kills, respawns, the match timer and the bots. It sends a snapshot of all players 30 times a second.

This keeps the game simple and responsive for a small game among friends. It is not cheat-proof.

## Tweaking

- Change the rules (kill limit, match time, damage, speeds, grenades) in `shared/constants.ts`.
- Edit the map in `shared/map.ts`. Everything is axis-aligned boxes, and one quadrant is rotated four times so the map stays fair. Bots path-find on whatever boxes you add.
