---
name: twelve-frames
description: Finds and fixes what makes a game look and feel AI-generated. Films the 12 frames after the player's input, shows exactly what that input changed on screen, then gives the game real feedback, light, materials, sound and a HUD of its own, and proves the change with a before/after strip. Use whenever someone says their game feels flat, lifeless, floaty, generic, boring, cheap, like a prototype, vibe-coded or like AI slop, asks for juice, game feel, impact, polish or a better look for a game, or has just built a playable game with an agent and wants it to stop looking like one. Works on web games (three.js, Phaser, Pixi, canvas) directly and on Godot, Unity and other engines from recorded frames.
---

# Twelve Frames

You can't feel a game. You can look at the 12 frames after the player presses the button, and nearly
everything players call "feel" is in there: 200 ms in which the game either answers or doesn't.

Games built by agents fail in a recognisable way. The rules work, the code is clean, and the screen
barely reacts, because each effect was written blind and never looked at. So look first, fix second,
then look again.

## 1. Find the verb

Name the thing the player does most: shoot, jump, swing, match, place, turn. That is where the work
goes. The title screen is seen once per session and the verb hundreds of times, yet agents polish the
title screen because it is easy to picture. Leave it for last.

Read the code path from the input handler to the last thing it triggers, for three outcomes of the
verb: the common one (a hit, a landed jump), the empty one (a miss, a bump, an invalid move) and the
big one (a kill, a combo, a death).

## 2. Film it

`scripts/strip.mjs` plays the game twice from the same seed on a clock it controls, with the input and
without, and keeps only the difference. Ambient motion drops out; what's left was caused by the input.

```bash
node <skill>/scripts/strip.mjs capture --url http://localhost:5173 \
  --act click --setup hit.setup.js --label before --out .twelve-frames/before-hit
```

The setup file gets the game to the instant before the input. It runs in the page, so use whatever
handle the game exposes, or add a dev-only one (`window.__game = game`):

```js
await tf.click(640, 384); // the Play button. tf.press('Space') and tf.down('KeyW') send keys
await tf.until(() => window.__game?.phase === 'playing');
await tf.press('Space'); // the first press of a session is special: it starts music, closes a hint
await tf.step(60);
await tf.until(() => __game.enemies.some((e) => e.visible));
return __game.toScreen(__game.enemies.find((e) => e.visible)); // { x, y } of the action
```

A hit and a kill are easiest to set up by placing an enemy next to the player and choosing its health.

If the action is small on screen, add `--crop 480x270` to zoom the pictures in on it; the numbers
still cover the whole screen. Run it with no arguments for every option. It needs Node 22+ and an
installed Chromium browser, nothing else. For Godot, Unity and others, read
[references/engines.md](references/engines.md): the engine records numbered PNGs and
`strip.mjs frames` does the rest.

Film all three outcomes and open each `strip.png`. The upper row is what the player sees, the lower
row only what the input caused. If you can't film the game at all, say so and work from the code, but
don't describe the result as checked.

## 3. Read the strip

Answer these from the picture, not from the code:

- **Is there an answer on frame 1?** Later than frame 3 feels like lag. "Nothing on screen changed"
  is common for misses, and it means the player's input vanished.
- **Can you tell what happened with the lower row alone?** If hit, miss and kill look alike there,
  they feel alike.
- **Does it read against what's behind it?** A white flash on a white wall is code that runs and a
  frame that shows nothing.
- **Did the world react, or only the HUD?** A score popup is a receipt. Something in the world has to
  move, break, recoil or stay behind.
- **Is the big outcome bigger than the common one?** Compare the peaks. If they match, nothing is
  special.
- **What's left on frame 60?** If the screen is back to exactly where it was, the player left no mark.

The percentages compare strips of the same game and camera. They are not a score to maximise: a
full-screen flash gets 100% and is awful. Two things inflate them. When the camera shakes, every edge on
screen counts as changed, so judge those frames by the picture. And "what follows reaches 19% on frame
60" is a consequence, such as a shell landing, and not the answer to the input.

Then go through [references/tells.md](references/tells.md), which lists the signs of an agent-built
game by area, with where to find each in code. Note the ones that apply, with file and line.

## 4. Choose a direction

Before editing, write four lines and show them to the user with the tells you found:

- **Place and hour.** Somewhere specific, lit by something specific. "A rooftop car park at 6 am,
  sodium lamps still on", not "a futuristic arena".
- **Material.** What the world is made of, and so what it does when it's hit: concrete chips, tin
  rings, paper tears.
- **Colour jobs.** One colour per meaning (threat, reward, player), taken from the place. Nothing else
  uses the threat colour.
- **The signature.** One thing in the verb that no other game does.

Take it from what the game already has: its title, its rules, its theme. Swap test: if the lines would
suit ten other games, they're too vague.

Watch for the second default. Told to avoid the usual look, agents reach for the next most usual:
neon synthwave, pastel low-poly, cream paper with one red accent, bloom and chromatic aberration over
everything. That's the same slop with a filter.

If the user gave you a direction or the game has a real art style, keep it and use this step only to
sharpen it. If they asked you to go ahead without questions, pick and say what you picked.

## 5. Fix, in this order

1. **The verb.** Build the reaction in layers, from the source to the target to what stays behind. Read
   [references/response.md](references/response.md) before writing any of it: it has the layers,
   starting values and how to keep loud things rare.
2. **Light and material.** One dominant light with a direction and a colour, shadows that aren't grey,
   surfaces that differ from each other. The cheapest large improvement in most 3D games.
3. **The world.** Replace bare primitives where the player looks most. Break repetition, add things
   with a purpose, give the background depth.
4. **HUD.** Make it belong to the place, and drop what the player doesn't use mid-action.
5. **Screens and words.** Title, pause and results, last. Then everything that pops up mid-game: level
   up, quest complete, shop, warnings. Search the code for them and trigger each one, because you won't
   meet them while filming the verb and they keep the old look.

Re-film after the verb, before moving on. Most first attempts are too small to see or too loud to
stand a hundred times over, and only the strip will tell you which. Start with the empty outcome: what
the source does (recoil, muzzle light, swing) plays on every input, so if a miss is loud, everything is.

If you wrote an effect and can't find it in the strip, don't just make it brighter. It may be a few
pixels wide at that distance, hidden behind the crosshair or the target, or flying straight at the
camera, where it doesn't move on screen.

**Leave the rules alone.** Hitboxes, timings, spawn logic, scoring, difficulty and controls stay as
they are unless the user asks. Feedback must not get between the player and the next input: no effect
delays input, hides a target or moves what the player is aiming at. If the game measures time, a freeze
must not count against the player.

**Keep it playable for everyone.** Respect reduced-motion settings for shake, kick and flashes. Never
flash a large area more than three times a second. Don't give colour alone a meaning that matters.

**Keep it running.** Pool what you spawn, share materials, and compare the frame time in the busiest
moment before and after.

## 6. Prove it

Film the same setups with the same seed, then put the strips together:

```bash
node <skill>/scripts/strip.mjs compare .twelve-frames/before-hit .twelve-frames/after-hit --out hit.png
```

Look at the result as a player would. Revert whatever doesn't earn its place: an effect you can't find
in the strip, or one that makes the target harder to read.

Then check that the game underneath is the same one. Run the project's tests and build, and diff the
files that hold the rules. If you touched code that also spawns, times or removes things, have a simple
scripted player run ten or so rounds of each version and compare score, spawns and hits: they should
differ by no more than rounds of the same version do. A `--setup` file is a handy place for it, since
`tf.step()` plays a minute of game in seconds.

Finish with a short report: the direction in one line, what changed for each outcome with the
comparison pictures, what you left alone, and anything you couldn't check. Sound is one of those:
strip.mjs lists which sounds start and on which frame, but nobody has heard them until the user does.
