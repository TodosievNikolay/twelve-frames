// Runs strip.mjs on a page whose reaction is known exactly, and checks that it measures that reaction
// and nothing else. Run with: node --test tests/
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, describe, it } from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const here = path.dirname(fileURLToPath(import.meta.url));
const script = path.join(here, '../skills/twelve-frames/scripts/strip.mjs');
const page = pathToFileURL(path.join(here, 'fixtures/known-response.html')).href;
const tmp = fs.mkdtempSync(path.join(process.env.STRIP_TEST_DIR ?? os.tmpdir(), 'twelve-frames-'));
after(() => fs.rmSync(tmp, { recursive: true, force: true }));

const run = (...args) => promisify(execFile)(process.execPath, [script, ...args], { timeout: 60_000 });
const read = (name) => JSON.parse(fs.readFileSync(path.join(tmp, name, 'strip.json'), 'utf8'));
const film = async (name, ...args) => {
  await run('capture', '--url', page, '--label', name, '--out', path.join(tmp, name), '--tail', '24', ...args);
  return read(name);
};

function assertKnownReaction({ metrics, frames }) {
  assert.equal(metrics.firstFrame, 3);
  assert.ok(Math.abs(metrics.peakChanged - 1) < 0.05, `the box is 1% of the screen, measured ${metrics.peakChanged}%`);
  const changed = frames.filter((f) => f.changed > 0).map((f) => f.frame);
  assert.deepEqual(changed, [3, 4, 5, 6, 7, 8]);
  assert.equal(metrics.lastMovingFrame, 9, 'the last movement is the box disappearing on frame 9');
}

describe('strip.mjs', { concurrency: 3 }, () => {
  it('measures a click and ignores ambient motion and sound', async () => {
    const strip = await film('click', '--act', 'click:640,360');
    assertKnownReaction(strip);
    assert.deepEqual(strip.warnings, []);
    assert.deepEqual(strip.sounds.map((s) => s.freq), [440]);
  });

  it('measures a key press the same way', async () => {
    assertKnownReaction(await film('key', '--act', 'key:Space'));
  });

  it('reports an input that does nothing', async () => {
    const { metrics } = await film('dead', '--act', 'key:KeyQ');
    assert.equal(metrics.firstFrame, null);
    assert.equal(metrics.peakChanged, 0);
    assert.equal(metrics.soundsStarted, 0);
  });

  it('runs a setup file and clicks where it says', async () => {
    const setup = path.join(tmp, 'setup.js');
    fs.writeFileSync(setup, 'await tf.until(() => frame > 150); return { x: 100, y: 200 };');
    const strip = await film('setup', '--act', 'click', '--setup', setup);
    assertKnownReaction(strip);
    assert.deepEqual(strip.point, { x: 100, y: 200 });
  });

  it('gives the same numbers for PNG frames from another engine, and compares two strips', async () => {
    await film('source', '--act', 'click:640,360');
    // Rebuild plain numbered sequences, the way Godot's --write-movie leaves them.
    for (const kind of ['action', 'control']) {
      const dir = path.join(tmp, kind);
      fs.mkdirSync(dir);
      const from = path.join(tmp, 'source/frames');
      for (let f = 0; f <= 12; f++) fs.copyFileSync(path.join(from, `${kind}-${String(f).padStart(3, '0')}.png`), path.join(dir, `movie${String(f).padStart(8, '0')}.png`));
    }
    await run('frames', '--action', path.join(tmp, 'action'), '--control', path.join(tmp, 'control'), '--start', '1', '--label', 'movie', '--out', path.join(tmp, 'movie'));
    assertKnownReaction(read('movie'));
    const out = path.join(tmp, 'compare.png');
    await run('compare', path.join(tmp, 'source'), path.join(tmp, 'movie'), '--out', out);
    assert.ok(fs.statSync(out).size > 10_000);
  });

  it('crops the pictures around the click without changing the numbers', async () => {
    const strip = await film('crop', '--act', 'click:1200,436', '--crop', '480x270');
    assertKnownReaction(strip);
    assert.deepEqual(strip.crop, { x: 800, y: 301, w: 480, h: 270 }, 'the crop stays inside the screen');
    await assert.rejects(film('badcrop', '--act', 'click', '--crop', '4000x10'), /cannot use --crop/);
  });

  it('explains bad arguments', async () => {
    await assert.rejects(run('capture', '--url', page, '--act', 'key:Nope'), /unknown key "Nope"/);
    await assert.rejects(run('capture', '--url', 'http://127.0.0.1:9/', '--act', 'click', '--out', path.join(tmp, 'bad')), /cannot open/);
  });
});
