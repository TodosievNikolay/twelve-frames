# Filming outside the browser

`strip.mjs frames` takes numbered PNGs from any engine. Record two runs from the same seed, one with the
input and one without, at a fixed 60 fps:

```bash
node <skill>/scripts/strip.mjs frames --action rec/action --control rec/control \
  --start 120 --label before --out .twelve-frames/before-hit
```

`--start` is the index of the first frame after the input, so frame `start - 1` is the last untouched
one. It needs at least 12 frames after that, and 60 to see how the reaction ends. Without `--control` it
compares with the frame before the input, and ambient motion counts as reaction. Sounds aren't logged.

If the two runs differ before the input, something isn't seeded or isn't on the fixed clock. Look for
separate random generators, threads, real-time clocks and GPU particles.

## Godot 4

Movie Maker mode runs the game on a fixed clock and writes a PNG per frame. Add a temporary autoload:

```gdscript
extends Node
# Temporary: replays one input for twelve-frames. Remove when done.
const INPUT_FRAME := 120
var _frame := 0

func _ready() -> void:
	seed(1)

func _process(_delta: float) -> void:
	_frame += 1
	if "--tf-act" not in OS.get_cmdline_user_args():
		return
	if _frame == INPUT_FRAME or _frame == INPUT_FRAME + 4:
		var e := InputEventAction.new()
		e.action = "shoot" # the action from the Input Map
		e.pressed = _frame == INPUT_FRAME
		Input.parse_input_event(e)
```

```bash
godot --path . --fixed-fps 60 --write-movie rec/action/f.png --quit-after 200 -- --tf-act
godot --path . --fixed-fps 60 --write-movie rec/control/f.png --quit-after 200
```

`RandomNumberGenerator` objects have their own seed: set it too, and remove `randomize()` calls. Swap
`GPUParticles` for `CPUParticles` with a fixed seed if the control run doesn't match.

## Unity

`Time.captureFramerate` fixes the clock. Put this in a temporary component in the first scene, call the
game's own input handler where marked, and run once with `act` on and once with it off:

```csharp
using System.IO;
using UnityEngine;

// Temporary: records frames for twelve-frames. Remove when done.
public class StripRecorder : MonoBehaviour
{
    public bool act;
    public int inputFrame = 120, total = 200;
    int frame;

    void Awake()
    {
        Time.captureFramerate = 60;
        Random.InitState(1);
        Directory.CreateDirectory(Dir);
    }

    string Dir => act ? "rec/action" : "rec/control";

    void Update()
    {
        if (act && frame == inputFrame) { /* player.Shoot(); */ }
        ScreenCapture.CaptureScreenshot($"{Dir}/f{frame:D5}.png");
        if (++frame > total) UnityEditor.EditorApplication.isPlaying = false;
    }
}
```

`System.Random` instances and particle systems with "Auto Random Seed" need fixed seeds as well.

## Anything else

Any way of getting a fixed time step, a fixed seed and one PNG per frame will do. With only a screen
recording, extract its frames with `ffmpeg -i clip.mp4 -vf fps=60 rec/action/f%05d.png` and leave
`--control` out.

## What strip.mjs can't hold still in a browser

Physics or game logic in a Web Worker, `<video>` and live network data keep running in real time. It
warns when the two runs differ before the input. Use a dev flag that turns the moving part off while
filming.

Files are fine: the clock stops while they load, so a loading screen takes the same number of frames
every time. Music is fine too, because the audio clock follows the same virtual time.
