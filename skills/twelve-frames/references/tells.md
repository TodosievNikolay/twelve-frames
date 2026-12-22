# Tells

Signs that a game was built by an agent and never looked at. Each has where to find it, and when it's
fine. One tell means nothing; five in the same area mean that area ran on defaults.

## The verb

| Tell | Where to look | Fine when |
| --- | --- | --- |
| A miss, bump or invalid move does nothing on screen | The early `return` in the input handler | Never |
| The only reaction is a number: `+100` floats up, the world stands still | The hit handler calls the UI and nothing in the scene | The game is about numbers |
| One burst of identical cubes or circles for every event, in a different colour | `burst(point, color, count)`, one particle geometry | Abstract games with one material |
| Particles fly evenly in all directions, whatever hit from wherever | Random velocity with no impact direction | Explosions |
| Every enemy dies the same death: tip over, shrink, fade | One `die()` tween with `scale` or `opacity` to 0 | |
| The camera shakes by random jitter, the same for everything | `(Math.random() - 0.5) * amount` | Continuous rumble such as an engine |
| The player has no body: no weapon, hands, shadow or footprint | Nothing is attached to the camera or the player | Cursor-only games, though the cursor can react |
| Hit flash in white on a pale scene, or red on a red enemy | `emissive`, `tint` or `modulate` set to white | The scene is dark |
| A hit flash that runs and changes nothing | White as a multiplying tint: Phaser `setTint(0xffffff)`, Godot `modulate = Color.WHITE`. Phaser 3 has `setTintFill`, Godot needs a shader or values above 1 | Never |
| An effect starts in the right place, then flies off across the screen | It's drawn at world coordinates on an object that sits at 0,0, then scaled or rotated. Move the object there and draw around its own origin | Never |
| Cause and effect start together, with no path between them | Target reacts, no tracer, swing or trail | The hit is adjacent |

## Motion

| Tell | Where to look | Fine when |
| --- | --- | --- |
| Constant-speed movement that starts and stops at once | `position += speed * dt` and nothing else | Machines, grids |
| Everything floats on a sine | `Math.sin(time) * 0.1` on pickups, titles, clouds and enemies | One thing, for a reason |
| Pickups spin and hover | `rotation.y += dt` | A deliberate arcade style |
| Characters slide with rigid limbs, or limbs swing out of step with the ground | Move speed and animation speed aren't linked | |
| Enemies are perfectly still until they act | Idle state has no update | They're turrets, or it's meant to unnerve |

## Light, colour and material

| Tell | Where to look | Fine when |
| --- | --- | --- |
| Hemisphere or ambient light bright enough to erase shadows, plus one white sun | Ambient above about a third of the key light | Flat graphic styles |
| Pure white light and neutral grey shadows | `0xffffff`, no colour difference between key and fill | |
| Every surface has roughness 0.5 to 0.8 and no texture | Materials that differ only in `color` | A chosen flat style |
| Glowing cyan or purple edges on boxes | `EdgesGeometry`, emissive strips | The game is about light |
| Purple-to-blue or cyan-to-blue gradients | Sky, buttons and bars share one gradient | |
| Three unrelated accent colours, each used for several meanings | The same orange on the enemy, the logo and the multiplier | |
| Bloom hiding a lack of detail | Post-processing added before materials | |

## World

| Tell | Where to look | Fine when |
| --- | --- | --- |
| Boxes on a plane | `BoxGeometry` and `PlaneGeometry` in the main view | Greyboxing, and it's labelled so |
| A grid texture on the floor | A canvas with two strokes, repeated | Placement games |
| A floating platform in the sky, because the edges of the world weren't designed | The arena ends in clouds, fog or stars | The fall matters to play |
| Clouds from overlapping spheres, trees from cones | Icosahedrons, `ConeGeometry` | |
| Even spacing, no clusters, nothing overlaps | Positions from a loop or a symmetric table | |
| Nothing shows scale | No door, step, railing or person-sized object | |
| Nothing says who built this or what for | Props picked by genre: crates, barrels, crystals | |
| The player is a plain rectangle while a drawn sprite sits unused | Texture keys that are generated or loaded and never referenced | |
| Night is a dark sheet over everything, HUD included | A full-screen rectangle whose alpha follows the time of day | |

## Sound

| Tell | Where to look | Fine when |
| --- | --- | --- |
| One oscillator beep per event | `createOscillator` with a single envelope | Chiptune by choice |
| The same sample at the same pitch each time | No variation in rate or detune | UI ticks |
| Silence between events | No room tone, wind or hum | Silence is the point |
| Everything equally loud | One gain for all sounds | |
| No sense of where a sound comes from | No panning by position | Fixed 2D screens |

## HUD

| Tell | Where to look | Fine when |
| --- | --- | --- |
| Glass panels: dark, translucent, blurred, thin light border, large radius | `backdrop-filter`, `rgba(...)`, `border-radius: 16px` and up | |
| Small wide-spaced capitals above every number | `letter-spacing: 0.2em; text-transform: uppercase` | One label, once |
| A box in each corner because there were corners | Score, combo, time and level all boxed and always visible | Each is needed mid-action |
| Emoji for icons | Hearts, coins and skulls as text | |
| A web font or system font with no link to the game | `system-ui`, Inter, Orbitron, Press Start 2P | |
| Values jump with no reaction | `textContent = score` and nothing more | |
| Health bars over enemies nobody has touched | Bars drawn from the first frame at full health | Health differs between enemies |
| The key list stays on screen for the whole game | "WASD Move \| SPACE Attack" along the bottom edge | The first minute |

## Screens and words

| Tell | Where to look | Fine when |
| --- | --- | --- |
| A centred card over the game with a kicker, a huge title, a line of rules and a pill button | The title screen markup | |
| Rules in a row of equal feature cards | A four-column grid of bold word plus caption | |
| A pulsing "Click to start" | An infinite `scale(1.05)` animation | |
| Text explains what the first ten seconds could teach | More than two lines before play | Real complexity |
| Hype with nothing behind it: "Epic", "Ultimate", "Master the art of" | All strings | |
| "Game Over" and a restart button | The end screen doesn't say how the run ended | |

## Pacing

| Tell | Where to look | Fine when |
| --- | --- | --- |
| Difficulty is one straight line from start to end | A single `lerp` over time | |
| No quiet moments, so no loud ones | Spawn rate only rises | Sixty-second arcade rounds |
| The round stops dead, then a results panel | No final beat, slow-down or last sound | |

Pacing changes touch the rules, so report them and let the user decide.
