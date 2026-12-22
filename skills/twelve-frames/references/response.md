# Building a reaction

The second most common failure, right after no reaction, is the same handful of effects on everything:
shake, white flash, cubes. This file is about choosing.

## Layers

Follow the event through space. Agents usually write layers 4 and 9 and skip the rest.

1. **Source.** What the player holds or is recoils, squashes, turns. Frame 1, always.
2. **Path.** Something joins the player to the target: a tracer, a swing arc, a trail. 1 to 3 frames.
3. **Contact.** A flash at the point of impact, small and brighter than anything near it. 1 to 2 frames.
4. **Debris.** Made of what was hit, thrown along the impact. Mixed sizes: a few big, many small.
5. **Victim.** Moves away from the hit, and shows where it was hit. A head shot snaps the head, a body
   shot folds the body, a glancing hit spins it.
6. **Camera.** A kick with a direction that springs back, not noise.
7. **Time.** A freeze of 2 to 5 frames on heavy contact.
8. **Residue.** Something that outlives the moment: a mark, a casing, smoke, a dent, a body.
9. **HUD.** The number, last and small. It confirms what the player already saw.

A light action needs layers 1, 3 and a sound. A normal hit adds 4, 5 and maybe 2. Save 6 and 7 for
what deserves them.

## Keep loud things rare

List the game's events by how often they happen, then make sure loudness runs the other way.

| Event | Roughly how often | Reaction |
| --- | --- | --- |
| Miss, step, UI tick | Constantly | Source and a mark where it landed. No camera, no freeze |
| Hit, pickup, landing | Every second or two | Contact, debris, victim, a short sound |
| Kill, clear, perfect | Every few seconds | All of the above, a small camera kick, residue |
| Streak, boss, level end | A few times per round | Freeze or slow-down, a change of light or music |
| Player hurt | Must interrupt | A different family altogether: other direction, other colour, lower sound |

If a common event peaks above a rare one on the strips, turn the common one down before turning the rare
one up.

## Starting values at 60 fps

Tune from here with the strip. These are places to begin, not targets.

- **Recoil:** full kick on frame 1, back in 6 to 12 frames with a slight overshoot. Attack is instant,
  recovery is slow; the reverse feels like mud.
- **Contact flash:** full size on frame 1, gone by frame 3. Shrink it instead of fading it.
- **Tracer:** 1 to 3 frames. Longer reads as a laser.
- **Debris:** quick at first, then heavy: high start speed, strong drag, gravity. Life 20 to 40 frames
  with a spread, so it doesn't all vanish together.
- **Freeze:** 2 frames for a solid hit, 4 or 5 for a finisher. Stop the actors, not the input, and not
  the clock the player is judged by.
- **Camera kick:** 0.3 to 1 degree for a shot, back within 10 frames. Rotation is felt more than
  position and doesn't push the camera through walls.
- **Death:** the first 4 frames carry the direction of the hit, the next 20 to 40 the weight.
- **Squash and stretch:** 10 to 25%, keeping volume (`y = 1 - s`, `x = 1 + s / 2`).

Springs do most of this in a few lines, and stay smooth when triggered again halfway through:

```js
// velocity gets the kick, value is what you draw
velocity += -stiffness * value * dt - damping * velocity * dt;
value += velocity * dt;
// stiffness 300 to 600, damping 18 to 30. On an event: velocity += kick
```

At low frame rates, step it in slices of at most 1/120 s or it will explode.

Draw the first pose of an effect in the input handler itself. Tweens and particle emitters often show
their first picture on the next update, so a swing that is only a tween appears on frame 2 or 3.

## Sound

Every reaction needs one, starting on the same frame. Build it from three parts:

- **Transient**, 5 to 20 ms: the click that sets the moment. Noise, high-passed.
- **Body**, 50 to 150 ms: weight and material. A pitch that drops quickly.
- **Tail**, 200 to 800 ms: the size of the room. Quiet filtered noise, or a short generated reverb.

Vary pitch by 3 to 8% and gain by 1 to 2 dB each time. Pan by the event's position on screen. Duck the
ambience for 100 ms under the biggest events. Keep warnings in a range nothing else uses.

## Reading on screen

- Take the flash's brightness from what's behind it: light on dark, dark on light. On a pale scene, a
  dark silhouette for 2 frames hits harder than any glow.
- Keep the target's outline clear on frames 1 to 3. Put debris behind it or to the side.
- Don't use the threat colour in debris, or the next threat gets lost in it.
- Throw debris across the view, not along it. In first person, "back towards the player" is straight
  into the camera: the sparks exist, move at 9 m/s and look like one dot. Fan them out sideways.
- Keep contact effects out of the scene's darkness. Under a night overlay a white swing turns grey, so
  draw it above.
- Work out sizes in pixels at the usual distance. A 2 cm spark 11 m away is one pixel wide.

## Without changing the rules

The body that dies and the thing the game counts are usually one object, so a longer death holds up the
next spawn. Separate them: hide the real one, leave its timers as they were, and let a pooled stand-in
do the falling.

Kick the camera only if the aim comes from the same camera, and have it back before the next target can
appear.

## When to stop

Take each layer out in turn and film again. If the strip reads the same without it, leave it out.
