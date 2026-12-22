# Twelve Frames

**Your agent can't feel your game. So show it the 12 frames after you click.**

![Animation of one missed shot, before and after, frame by frame. Before: 0% of the screen changes. After: a tracer, a muzzle flash and concrete chips, 1.9% of the screen.](assets/miss.gif)

On the left is a missed shot in a real game that was written by an AI agent. The code ran, a sound
played, and for the whole second after the click **0% of the screen changed**. On the right is the same
shot after the skill.

Twelve Frames is an agent skill that films what one input does to the screen, shows the agent exactly
what it sees, and has it fix what makes the game look and feel AI-generated: dead inputs, one particle
burst for everything, white boxes under white light, glass HUD panels.

## Before and after

![A headshot, two frames after the click. Left: white boxes, blue sky, glass panels. Right: a rooftop range at sunrise, with a pistol, a tracer and a flash at the point of impact.](assets/look.jpg)

Same game, same rules, both two frames after the click. A bot played ten rounds of each version, and its
score, the number of enemies and its hits differ by less than they do from round to round.

| Outcome | Before | After |
| --- | --- | --- |
| Miss | nothing on screen changes | peaks at 1.9% of the screen, leaves a mark |
| Headshot ([strip](assets/kill.png)) | peaks at 0.8% on frame 9 | peaks at 5.8% on frame 2 |

More isn't the goal. The first attempt lit up 20% of the screen on every miss, the strip showed it, and
it was turned down until a miss was three times quieter than a headshot.

![A quarter of the way into a round: bullet marks on the barriers and fallen bots on the roof.](assets/wall.jpg)

Each game gets something of its own. Here it's that the walls remember: every miss stays until the round
ends, and the results screen shows it next to your score.

## Install

Claude Code:

```bash
claude plugin marketplace add TodosievNikolay/twelve-frames
claude plugin install twelve-frames@twelve-frames
```

Codex, Cursor and other agents that read skills: copy `skills/twelve-frames` into the agent's skills
folder, for example `~/.agents/skills/`.

It needs Node 22 or later and an installed Chromium browser (Chrome, Edge, Brave). There's nothing else
to download.

## Use

```
/twelve-frames
/twelve-frames the jump feels floaty
/twelve-frames only the hit feedback, don't touch the art
```

Or say it your own way: "my game feels lifeless", "this looks vibe-coded", "add some juice".

## How it works

1. **Find the verb.** The thing the player does hundreds of times, in three outcomes: common, empty, big.
2. **Film it.** `strip.mjs` plays the game twice from the same seed on a clock it controls, once with the
   input and once without. What differs was caused by the input. Drifting clouds don't count.
3. **Read the strip.** Is there an answer on frame 1? Can you tell a hit from a miss? Did the world react,
   or only the score? A strip looks like this:

   ![A strip of a missed shot: eight frames before and eight after, with only what the click caused underneath, and a chart of how much changed.](assets/miss.png)

4. **Choose a direction** that wouldn't fit ten other games.
5. **Fix** the verb, then light, world, HUD and menus. Rules, hitboxes and timings stay as they are.
6. **Prove it** with a before/after strip, and throw out whatever can't be found in it.

## The tool on its own

```bash
node skills/twelve-frames/scripts/strip.mjs capture --url http://localhost:5173 --act key:Space --label jump
node skills/twelve-frames/scripts/strip.mjs compare .twelve-frames/before .twelve-frames/after --out jump.png
```

It writes a picture, the raw frames and a JSON file with the numbers, including which sounds started and
when. Run it without arguments for all options.

## What it can't do yet

- One game has been through all six steps, a three.js shooter. A Phaser 3 RPG by another author has been
  through everything but its menus and sound. The tool has also filmed other people's games in Phaser 2,
  plain canvas and three.js. If yours breaks it, please open an issue.
- The Godot and Unity recipes in [engines.md](skills/twelve-frames/references/engines.md) haven't been
  run on a real project yet.
- It sees sounds start but can't hear them. Listen yourself.
- Games that run physics in a Web Worker, or play video, don't hold still. The tool warns you.

## Tests

```bash
node --test tests/*.test.mjs
```

They film two pages whose reactions are known exactly and check that the tool measures those and nothing
else.

MIT license.
