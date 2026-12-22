#!/usr/bin/env node
// strip.mjs: shows what one player input does to the screen, frame by frame.
//
// It plays the game twice from the same seed on a clock it controls: once with the input, once
// without. Whatever differs between the two runs was caused by the input and by nothing else, so
// drifting clouds and idle animations don't count as feedback.
//
// No dependencies: Node 22+ and any installed Chromium browser (Chrome, Edge, Brave, Chromium).

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HELP = `
strip.mjs capture --url <url> --act <input> [options]     film a web game
strip.mjs frames  --action <dir> [--control <dir>]        use PNG frames from another engine
strip.mjs compare <before dir> <after dir> --out <file>   put two strips in one picture

capture
  --act      click | click:640,360 | key:Space | js:<expression>
             "click" alone uses the {x, y} returned by --setup, or the centre of the screen
  --setup    JS file run in the page to reach the moment before the input. It gets "tf":
             await tf.step(n)            advance n frames
             await tf.until(fn, max)     advance until fn() is true, at most max frames
             await tf.press('Space', n)  press a key for n frames (default 4), as the player would
             await tf.click(x, y, n)     the same with the mouse button
             await tf.down('KeyW')       hold a key and keep it held while filming; tf.up() lets go
             return { x, y }             where to click, and where --crop looks
  --warmup   frames to run after loading, before --setup       (default 90)
  --hold     frames the button or key stays down               (default 4)
  --size     viewport                                          (default 1280x720)
  --seed     seed for Math.random                              (default 1)
  --browser  path to a Chromium browser, if none is found

frames
  --start    index of the first frame after the input          (default 0)

both
  --tail     how many frames to measure                        (default 60)
  --crop     show only this much of the screen, e.g. 480x270, when the action is small. It looks at
             the click, else at the {x, y} from --setup, else at the middle of what changed;
             480x270@200,420 picks the spot. The numbers still cover the whole screen
  --label    name shown on the strip                           (default "strip")
  --out      folder for strip.png, strip.json and the frames   (default .twelve-frames/<label>)
`;

const SHEET_FRAMES = 12;
/** After the sheet, one sample every TAIL_STEP frames is enough to see how long the reaction lasts. */
const TAIL_STEP = 4;

// ------------------------------------------------------------------ page clock

/** Runs in the game's page before any of its code. Time, timers, CSS animations and randomness
 *  only move when step() is called, so two runs are identical until the input. */
function installClock(seed) {
  const real = {
    raf: window.requestAnimationFrame.bind(window),
    channel: new MessageChannel(),
    setTimeout: window.setTimeout.bind(window),
    now: performance.now.bind(performance),
  };
  const epoch = 1.7e12;
  let now = 1000;
  let nextId = 1;
  let frame = 0;
  let rafs = new Map();
  const timers = new Map();

  window.requestAnimationFrame = (cb) => (rafs.set(nextId, cb), nextId++);
  window.cancelAnimationFrame = (id) => void rafs.delete(id);
  const addTimer = (cb, ms, every, args) => {
    const fn = typeof cb === 'function' ? cb : () => (0, eval)(String(cb));
    const wait = Math.max(every ? 1 : 0, Number(ms) || 0);
    timers.set(nextId, { fn, args, at: now + wait, every: every ? wait : 0 });
    return nextId++;
  };
  window.setTimeout = (cb, ms, ...args) => addTimer(cb, ms, false, args);
  window.setInterval = (cb, ms, ...args) => addTimer(cb, ms, true, args);
  window.clearTimeout = window.clearInterval = (id) => void timers.delete(id);
  window.requestIdleCallback = (cb) => addTimer(() => cb({ didTimeout: false, timeRemaining: () => 8 }), 1, false, []);
  window.cancelIdleCallback = window.clearTimeout;

  Performance.prototype.now = () => now;
  Object.defineProperty(Event.prototype, 'timeStamp', { configurable: true, get: () => now });
  const RealDate = Date;
  window.Date = class Date extends RealDate {
    constructor(...a) {
      if (a.length) super(...a);
      else super(epoch + now);
    }
    static now() {
      return epoch + now;
    }
  };

  let s = seed >>> 0;
  Math.random = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };

  // Music schedulers read the audio clock, so it has to follow ours or no two runs play the same notes.
  const audioStart = new WeakMap();
  const audioTime = window.BaseAudioContext && Object.getOwnPropertyDescriptor(BaseAudioContext.prototype, 'currentTime').get;
  if (audioTime)
    Object.defineProperty(BaseAudioContext.prototype, 'currentTime', {
      configurable: true,
      get() {
        if (window.OfflineAudioContext && this instanceof OfflineAudioContext) return audioTime.call(this);
        if (!audioStart.has(this)) audioStart.set(this, now);
        return (now - audioStart.get(this)) / 1000;
      },
    });
  /** The moment on the browser's own audio clock that a time on ours stands for. */
  const realAudioTime = (context, when) => audioTime.call(context) + Math.max(0, when - context.currentTime);

  // Sounds can't be seen on a strip, so log every one the game starts.
  const sounds = [];
  const log = (kind, detail) => sounds.push({ frame, kind, ...detail });
  const round = (v) => Math.round(v * 1000) / 1000;
  // A pitch set with setValueAtTime isn't readable from .value yet, so remember it.
  const scheduled = new WeakMap();
  if (window.AudioParam) {
    const setValueAtTime = AudioParam.prototype.setValueAtTime;
    AudioParam.prototype.setValueAtTime = function (value, when) {
      if (!scheduled.has(this)) scheduled.set(this, value);
      return setValueAtTime.call(this, value, when);
    };
  }
  const pitch = (param) => round(scheduled.get(param) ?? param?.value ?? 0);
  const wrapStart = (Type, kind, describe) => {
    if (!Type) return;
    const start = Type.prototype.start;
    Type.prototype.start = function (when = 0, ...rest) {
      log(kind, { delay: round(Math.max(0, when - this.context.currentTime)), ...describe(this) });
      return start.call(this, realAudioTime(this.context, when), ...rest);
    };
    const stop = Type.prototype.stop;
    Type.prototype.stop = function (when = 0) {
      return stop.call(this, realAudioTime(this.context, when));
    };
  };
  wrapStart(window.OscillatorNode, 'oscillator', (n) => ({ type: n.type, freq: pitch(n.frequency) }));
  wrapStart(window.AudioBufferSourceNode, 'buffer', (n) => ({
    seconds: round(n.buffer?.duration ?? 0),
    rate: pitch(n.playbackRate),
    detune: pitch(n.detune),
  }));
  const play = HTMLMediaElement.prototype.play;
  HTMLMediaElement.prototype.play = function () {
    log('media', { src: (this.currentSrc || this.src).split('/').pop(), rate: this.playbackRate });
    return play.call(this);
  };

  // Frames here go by much faster than files load. Hold the clock while something is loading, so a
  // loading screen takes the same number of frames every time.
  let loading = new Set();
  const track = (promise) => {
    const load = {};
    loading.add(load);
    const done = () => loading.delete(load);
    promise.then(done, done);
    return promise;
  };
  const trackCalls = (owner, ...names) => {
    for (const name of names) {
      const original = owner?.[name];
      if (typeof original !== 'function') continue;
      owner[name] = function (...args) {
        const result = original.apply(this, args);
        return result instanceof Promise ? track(result) : result;
      };
    }
  };
  trackCalls(window, 'fetch', 'createImageBitmap');
  trackCalls(window.Response?.prototype, 'arrayBuffer', 'blob', 'json', 'text');
  trackCalls(window.BaseAudioContext?.prototype, 'decodeAudioData');
  trackCalls(window.FontFace?.prototype, 'load');
  const settled = (target, ...events) => new Promise((resolve) => events.forEach((e) => target.addEventListener(e, resolve, { once: true })));
  const xhrSend = XMLHttpRequest.prototype.send;
  XMLHttpRequest.prototype.send = function (...args) {
    // Not loadend: a loader that reuses one request (Phaser 2) sends the next file before it fires.
    track(settled(this, 'load', 'error', 'abort', 'timeout'));
    return xhrSend.apply(this, args);
  };
  const src = Object.getOwnPropertyDescriptor(HTMLImageElement.prototype, 'src');
  Object.defineProperty(HTMLImageElement.prototype, 'src', {
    ...src,
    set(url) {
      if (url && this.loading !== 'lazy') track(settled(this, 'load', 'error'));
      src.set.call(this, url);
    },
  });
  /** Loads that take longer than this (a long poll, a stream) stop holding the clock. */
  const PATIENCE = 4000;
  const loaded = async () => {
    const until = real.now() + PATIENCE;
    // One finished file often starts the next, so look again after letting the game react.
    while (loading.size && real.now() < until) {
      await new Promise((resolve) => real.setTimeout(resolve, 1));
      await breathe();
    }
    if (loading.size) loading = new Set();
  };

  const guard = (fn, ...args) => {
    try {
      fn(...args);
    } catch (e) {
      reportError(e);
    }
  };

  // CSS animations and transitions run on the browser's own clock; pin them to ours.
  const started = new WeakMap();
  const syncAnimations = () => {
    for (const a of document.getAnimations()) {
      if (!started.has(a)) {
        if (a.playState === 'paused' || a.playState === 'finished') continue;
        started.set(a, now);
        a.pause();
      }
      if (a.playState === 'finished') continue;
      const at = now - started.get(a);
      const end = a.effect?.getComputedTiming().endTime ?? Infinity;
      if (at >= end) guard(() => a.finish());
      else a.currentTime = at;
    }
  };

  // Let promises, fetches and decoders that are already done deliver their results.
  const breathe = () =>
    new Promise((resolve) => {
      real.channel.port1.onmessage = resolve;
      real.channel.port2.postMessage(0);
    });

  const advance = (dt) => {
    const target = now + dt;
    frame++;
    for (let guardCount = 0; guardCount < 5000; guardCount++) {
      let due = null;
      let dueId = 0;
      for (const [id, t] of timers) if (t.at <= target && (!due || t.at < due.at)) [due, dueId] = [t, id];
      if (!due) break;
      now = Math.max(now, due.at);
      if (due.every) due.at += due.every;
      else timers.delete(dueId);
      guard(due.fn, ...due.args);
    }
    now = target;
    const batch = rafs;
    rafs = new Map();
    for (const cb of batch.values()) guard(cb, now);
    syncAnimations();
  };

  // Input asked for by a setup file is sent by the browser itself, so games can't tell it from a player's.
  const sent = new Map();
  const send = (what) =>
    new Promise((resolve, reject) => {
      sent.set(nextId, { resolve, reject });
      window.__tfSend(JSON.stringify({ id: nextId++, ...what }));
    });

  const tf = {
    sounds,
    sent: (id) => (sent.get(id).resolve(), sent.delete(id)),
    failed: (id, why) => (sent.get(id).reject(new Error(why)), sent.delete(id)),
    down: (key) => send({ act: `key:${key}`, down: true }),
    up: (key) => send({ act: `key:${key}`, down: false }),
    async press(key, frames = 4) {
      await tf.down(key);
      await tf.step(frames);
      await tf.up(key);
      await tf.step(1);
    },
    async click(x, y, frames = 4) {
      const act = `click:${x},${y}`;
      await send({ act, move: true });
      await tf.step(1);
      await send({ act, down: true });
      await tf.step(frames);
      await send({ act, down: false });
      await tf.step(1);
    },
    get frame() {
      return frame;
    },
    async step(n = 1) {
      for (let i = 0; i < n; i++) {
        advance(1000 / 60);
        await breathe();
        if (loading.size) await loaded();
      }
    },
    async until(fn, max = 1200) {
      for (let i = 0; i < max; i++) {
        if (await fn()) return i;
        await tf.step(1);
      }
      throw new Error(`tf.until: still not true after ${max} frames: ${fn}`);
    },
    /** Wait until the browser has really put the current state on screen. */
    painted: () => new Promise((resolve) => real.raf(() => real.raf(() => resolve()))),
  };
  Object.defineProperty(window, '__tf', { value: tf });
}

// ------------------------------------------------------------------ browser

class Cdp {
  static async connect(url) {
    const ws = new WebSocket(url);
    await new Promise((resolve, reject) => {
      ws.onopen = resolve;
      ws.onerror = () => reject(new Error('could not connect to the browser'));
    });
    return new Cdp(ws);
  }

  constructor(ws) {
    this.ws = ws;
    this.nextId = 1;
    this.pending = new Map();
    this.listeners = new Set();
    ws.onmessage = ({ data }) => {
      const m = JSON.parse(data);
      if (!m.id) return this.listeners.forEach((l) => l(m));
      const p = this.pending.get(m.id);
      this.pending.delete(m.id);
      if (m.error) p.reject(new Error(`${p.method}: ${m.error.message}`));
      else p.resolve(m.result);
    };
    ws.onclose = () => this.pending.forEach((p) => p.reject(new Error('the browser closed')));
  }

  send(method, params = {}, sessionId) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject, method });
      this.ws.send(JSON.stringify({ id, method, params, sessionId }));
    });
  }
}

function findBrowser(explicit) {
  if (explicit) {
    if (!fs.existsSync(explicit)) throw new Error(`no browser at ${explicit}`);
    return explicit;
  }
  const { env, platform } = process;
  const candidates = [env.CHROME_PATH];
  if (platform === 'win32') {
    const apps = [
      'Google\\Chrome\\Application\\chrome.exe',
      'Microsoft\\Edge\\Application\\msedge.exe',
      'BraveSoftware\\Brave-Browser\\Application\\brave.exe',
      'Chromium\\Application\\chrome.exe',
    ];
    for (const app of apps)
      for (const root of [env.ProgramFiles, env['ProgramFiles(x86)'], env.LOCALAPPDATA]) if (root) candidates.push(path.join(root, app));
  } else if (platform === 'darwin') {
    for (const app of ['Google Chrome', 'Microsoft Edge', 'Brave Browser', 'Chromium'])
      candidates.push(`/Applications/${app}.app/Contents/MacOS/${app}`);
  } else {
    for (const dir of (env.PATH ?? '').split(':'))
      for (const bin of ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge', 'brave-browser'])
        candidates.push(path.join(dir, bin));
  }
  const found = candidates.find((c) => c && fs.existsSync(c));
  if (!found) throw new Error('no Chromium browser found. Pass --browser <path> or set CHROME_PATH.');
  return found;
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function withBrowser(opts, work) {
  const profile = path.join(opts.out, `.profile-${process.pid}`);
  fs.mkdirSync(profile, { recursive: true });
  const child = spawn(
    findBrowser(opts.browser),
    [
      '--headless=new',
      '--remote-debugging-port=0',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-timer-throttling',
      '--disable-renderer-backgrounding',
      '--disable-backgrounding-occluded-windows',
      '--enable-unsafe-swiftshader',
      '--hide-scrollbars',
      '--mute-audio',
      '--autoplay-policy=no-user-gesture-required',
      '--force-color-profile=srgb',
      '--force-device-scale-factor=1',
      'about:blank',
    ],
    { stdio: 'ignore' },
  );
  let exited = false;
  child.on('exit', () => (exited = true));
  try {
    const portFile = path.join(profile, 'DevToolsActivePort');
    let lines = [];
    for (let i = 0; i < 150 && lines.length < 2; i++) {
      await sleep(100);
      if (fs.existsSync(portFile)) lines = fs.readFileSync(portFile, 'utf8').trim().split('\n');
    }
    if (lines.length < 2) throw new Error('the browser did not start within 15 seconds');
    const cdp = await Cdp.connect(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
    try {
      return await work(cdp);
    } finally {
      await cdp.send('Browser.close').catch(() => {});
    }
  } finally {
    for (let i = 0; i < 30 && !exited; i++) await sleep(100);
    if (!exited) child.kill();
    // Windows can hold the profile's files for a moment after the browser exits.
    for (let i = 0; i < 20; i++) {
      try {
        fs.rmSync(profile, { recursive: true, force: true });
        break;
      } catch {
        await sleep(150);
      }
    }
  }
}

async function openPage(cdp, { width, height }) {
  const { browserContextId } = await cdp.send('Target.createBrowserContext');
  const { targetId } = await cdp.send('Target.createTarget', { url: 'about:blank', browserContextId, width, height });
  const { sessionId } = await cdp.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => cdp.send(method, params, sessionId);
  const errors = [];
  const inflight = new Set();
  let lastTraffic = Date.now();
  cdp.listeners.add((m) => {
    if (m.sessionId !== sessionId) return;
    if (m.method === 'Runtime.exceptionThrown') {
      const d = m.params.exceptionDetails;
      errors.push((d.exception?.description ?? d.text).split('\n')[0]);
    } else if (m.method === 'Network.requestWillBeSent') inflight.add(m.params.requestId);
    else if (m.method === 'Network.loadingFinished' || m.method === 'Network.loadingFailed') inflight.delete(m.params.requestId);
    else return;
    lastTraffic = Date.now();
  });
  await Promise.all([send('Page.enable'), send('Runtime.enable'), send('Network.enable')]);
  const input = async (act, down) => {
    if (act.kind === 'click')
      await send('Input.dispatchMouseEvent', { type: down ? 'mousePressed' : 'mouseReleased', x: act.x, y: act.y, button: 'left', buttons: down ? 1 : 0, clickCount: 1 });
    else
      await send('Input.dispatchKeyEvent', { type: down ? 'keyDown' : 'keyUp', code: act.code, key: act.key, windowsVirtualKeyCode: act.keyCode, ...(down && act.key.length === 1 ? { text: act.key } : {}) });
  };
  const move = ({ x, y }) => send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
  await send('Runtime.addBinding', { name: '__tfSend' });
  cdp.listeners.add(async (m) => {
    if (m.sessionId !== sessionId || m.method !== 'Runtime.bindingCalled' || m.params.name !== '__tfSend') return;
    const { id, act, down, move: moving } = JSON.parse(m.params.payload);
    try {
      const parsed = parseAct(act);
      await (moving ? move(parsed) : input(parsed, down));
      await send('Runtime.evaluate', { expression: `__tf.sent(${id})` });
    } catch (e) {
      await send('Runtime.evaluate', { expression: `__tf.failed(${id}, ${JSON.stringify(e.message)})` }).catch(() => {});
    }
  });
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });

  return {
    send,
    input,
    move,
    errors,
    async run(expression) {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: true });
      if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
      return r.result.value;
    },
    async quiet(ms = 500, max = 20000) {
      const until = Date.now() + max;
      while (Date.now() < until && (inflight.size || Date.now() - lastTraffic < ms)) await sleep(50);
    },
    shot: async () => (await send('Page.captureScreenshot', { format: 'png', optimizeForSpeed: true })).data,
  };
}

// ------------------------------------------------------------------ filming a web game

const KEYS = { Space: [' ', 32], Enter: ['Enter', 13], Escape: ['Escape', 27], Tab: ['Tab', 9], ShiftLeft: ['Shift', 16], ControlLeft: ['Control', 17], ArrowLeft: ['ArrowLeft', 37], ArrowUp: ['ArrowUp', 38], ArrowRight: ['ArrowRight', 39], ArrowDown: ['ArrowDown', 40] };

function parseAct(act) {
  const [kind, ...rest] = act.split(':');
  const value = rest.join(':');
  if (kind === 'click') {
    if (!value) return { kind };
    const [x, y] = value.split(',').map(Number);
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error(`cannot read the position in --act ${act}`);
    return { kind, x, y };
  }
  if (kind === 'js' && value) return { kind, code: value };
  if (kind === 'key' && value) {
    const code = /^[a-z]$/i.test(value) ? `Key${value.toUpperCase()}` : /^\d$/.test(value) ? `Digit${value}` : value;
    const plain = code.match(/^(?:Key|Digit)(.)$/)?.[1];
    const [key, keyCode] = KEYS[code] ?? (plain ? [plain.toLowerCase(), plain.charCodeAt(0)] : []);
    if (!key) throw new Error(`unknown key "${value}". Use a KeyboardEvent.code such as Space, KeyW or ArrowLeft.`);
    return { kind, code, key, keyCode };
  }
  throw new Error(`cannot read --act ${act}. Use click, click:x,y, key:<code> or js:<expression>.`);
}

function parseCrop(crop, { width, height }) {
  if (!crop) return null;
  const [, w, h, x, y] = (crop.match(/^(\d+)x(\d+)(?:@(\d+),(\d+))?$/) ?? []).map(Number);
  if (!(w > 0 && h > 0 && w <= width && h <= height)) throw new Error(`cannot use --crop ${crop} on a ${width}x${height} screen`);
  return { w, h, point: Number.isFinite(x) ? { x, y } : null };
}

/** The part of the screen to show, kept inside it. */
function cropAround({ w, h }, point, { width, height }) {
  const clamp = (v, max) => Math.round(Math.min(max, Math.max(0, v)));
  return { x: clamp((point?.x ?? width / 2) - w / 2, width - w), y: clamp((point?.y ?? height / 2) - h / 2, height - h), w, h };
}

/** The middle of what the input changed, in screen pixels, over the frames on the sheet. */
function middleOfChange(frames) {
  const seen = frames.filter((f) => f.frame > 0 && f.frame <= SHEET_FRAMES && f.at);
  const total = seen.reduce((n, f) => n + f.changed, 0);
  if (!total) return null;
  const mean = (k) => Math.round(seen.reduce((n, f) => n + f.at[k] * f.changed, 0) / total);
  return { x: mean('x'), y: mean('y') };
}

/** Which frames to photograph: every one on the sheet, then a sparser tail. */
function sampleFrames(tail) {
  const frames = Array.from({ length: SHEET_FRAMES }, (_, i) => i + 1);
  for (let f = SHEET_FRAMES + TAIL_STEP; f <= tail; f += TAIL_STEP) frames.push(f);
  return frames;
}

async function film(cdp, opts, act, withInput) {
  const page = await openPage(cdp, opts);
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: `(${installClock})(${opts.seed})` });
  const nav = await page.send('Page.navigate', { url: opts.url });
  if (nav.errorText) throw new Error(`cannot open ${opts.url}: ${nav.errorText}`);
  await page.quiet();
  await page.run(`__tf.step(${opts.warmup})`);
  await page.quiet(200);

  const spot = opts.setup ? await page.run(`(async (tf) => {${opts.setup}\n})(__tf)`) : null;
  const x = act.x ?? spot?.x ?? opts.width / 2;
  const y = act.y ?? spot?.y ?? opts.height / 2;
  // Both runs move the pointer, so hover states and crosshairs don't count as a reaction.
  if (act.kind === 'click') await page.move({ x, y });
  await page.run('__tf.step(1).then(() => __tf.painted())');
  const shots = new Map([[0, await page.shot()]]);
  const soundsBefore = await page.run('__tf.sounds.length');
  const startFrame = await page.run('__tf.frame');

  const press = (down) => {
    if (!withInput) return null;
    if (act.kind === 'js') return down ? page.run(`void (${act.code})`) : null;
    return page.input({ ...act, x, y }, down);
  };

  await press(true);
  let at = 0;
  for (const f of sampleFrames(opts.tail)) {
    while (at < f) {
      if (at === opts.hold) await press(false);
      await page.run('__tf.step(1)');
      at++;
    }
    await page.run('__tf.painted()');
    shots.set(f, await page.shot());
  }
  const sounds = (await page.run('__tf.sounds')).slice(soundsBefore).map((s) => ({ ...s, frame: s.frame - startFrame + 1 }));
  const known = act.kind === 'click' || (Number.isFinite(spot?.x) && Number.isFinite(spot?.y));
  return { shots, sounds, startFrame, errors: page.errors, point: known ? { x: Math.round(x), y: Math.round(y) } : null };
}

// ------------------------------------------------------------------ measuring and drawing (in a blank page)

function installDarkroom() {
  const PAPER = '#f1ede3';
  const INK = '#1d1a16';
  const FAINT = '#8b8374';
  const PENCIL = '#d0311d';
  const VOID = '#1d1a16';
  const FONT = '"Cascadia Mono", "SF Mono", Menlo, Consolas, "DejaVu Sans Mono", monospace';
  /** A pixel counts as changed when a channel moves by more than this (0-255). */
  const THRESHOLD = 24;
  const MEASURE_WIDTH = 640;

  const load = async (b64) => createImageBitmap(await (await fetch(`data:image/png;base64,${b64}`)).blob());
  const canvas = (w, h) => Object.assign(document.createElement('canvas'), { width: Math.round(w), height: Math.round(h) });
  const pixels = (img) => {
    const c = canvas(MEASURE_WIDTH, (MEASURE_WIDTH * img.height) / img.width);
    const g = c.getContext('2d', { willReadFrequently: true });
    g.drawImage(img, 0, 0, c.width, c.height);
    return g.getImageData(0, 0, c.width, c.height);
  };

  const strips = new Map();

  const api = {
    /** Adds one frame: the run with the input, and the run (or still) it is compared with. */
    async add(name, frame, actionB64, controlB64) {
      if (!strips.has(name)) strips.set(name, { frames: [] });
      const strip = strips.get(name);
      const [img, ctl] = await Promise.all([load(actionB64), load(controlB64)]);
      const a = pixels(img);
      const c = pixels(ctl);
      const n = a.data.length / 4;
      const caused = new Int16Array(n * 3);
      const mask = canvas(a.width, a.height);
      const mg = mask.getContext('2d');
      const out = mg.createImageData(a.width, a.height);
      const prev = strip.lastCaused;
      let changed = 0;
      let moving = 0;
      let sumX = 0;
      let sumY = 0;
      for (let i = 0; i < n; i++) {
        let delta = 0;
        let motion = 0;
        for (let k = 0; k < 3; k++) {
          const d = a.data[i * 4 + k] - c.data[i * 4 + k];
          caused[i * 3 + k] = d;
          delta = Math.max(delta, Math.abs(d));
          motion = Math.max(motion, Math.abs(d - (prev ? prev[i * 3 + k] : 0)));
        }
        if (delta > THRESHOLD) {
          changed++;
          sumX += i % a.width;
          sumY += Math.floor(i / a.width);
          for (let k = 0; k < 3; k++) out.data[i * 4 + k] = a.data[i * 4 + k];
          out.data[i * 4 + 3] = 255;
        }
        if (motion > THRESHOLD) moving++;
      }
      strip.lastCaused = caused;
      mg.putImageData(out, 0, 0);
      const pct = (v) => Math.round((v / n) * 10000) / 100;
      const scale = img.width / a.width;
      const at = changed ? { x: Math.round((sumX / changed) * scale), y: Math.round((sumY / changed) * scale) } : null;
      const entry = { frame, changed: pct(changed), moving: pct(moving), at };
      strip.frames.push({ ...entry, img, mask });
      return entry;
    },

    sheet(name, meta) {
      const strip = strips.get(name);
      const cols = 6;
      const pad = 36;
      const gap = 12;
      const W = 1920;
      const tw = (W - pad * 2 - gap * (cols - 1)) / cols;
      const shape = shapeOf(strip.frames[0].img, meta.crop);
      const th = tw * shape;
      const shown = strip.frames.filter((f) => f.frame > 0 && f.frame <= 12);
      const rows = Math.ceil(shown.length / cols);
      const rowH = th * 2 + 6 + 40;
      const chartH = 190;
      const c = canvas(W, pad + 96 + rows * rowH + 30 + chartH + pad);
      const g = c.getContext('2d');
      g.fillStyle = PAPER;
      g.fillRect(0, 0, c.width, c.height);
      text(g, meta.label, pad, pad + 34, 38, INK, 700);
      text(g, meta.line, pad, pad + 68, 20, INK);
      shown.forEach((f, i) => {
        const x = pad + (i % cols) * (tw + gap);
        const y = pad + 96 + Math.floor(i / cols) * rowH;
        cell(g, f, x, y, tw, th, meta);
      });
      chart(g, [{ label: meta.label, frames: strip.frames, color: PENCIL }], pad, pad + 96 + rows * rowH + 30, W - pad * 2, chartH);
      return c.toDataURL('image/png').split(',')[1];
    },

    compare(entries) {
      const picks = [1, 2, 3, 4, 6, 8, 10, 12];
      const pad = 36;
      const gap = 8;
      const W = 1920;
      const tw = (W - pad * 2 - gap * (picks.length - 1)) / picks.length;
      const th = tw * Math.max(...entries.map((e) => shapeOf(strips.get(e.name).frames[0].img, e.crop)));
      const rowH = 48 + th * 2 + 6 + 44;
      const chartH = 220;
      const c = canvas(W, pad + rowH * entries.length + 24 + chartH + pad);
      const g = c.getContext('2d');
      g.fillStyle = PAPER;
      g.fillRect(0, 0, c.width, c.height);
      entries.forEach((e, r) => {
        const y = pad + r * rowH;
        const strip = strips.get(e.name);
        text(g, e.label, pad, y + 30, 34, r ? PENCIL : INK, 700);
        const w = g.measureText(e.label).width;
        text(g, e.line, pad + w + 24, y + 30, 20, INK);
        picks.forEach((p, i) => {
          const f = strip.frames.find((q) => q.frame === p);
          if (f) cell(g, f, pad + i * (tw + gap), y + 48, tw, th, e);
        });
      });
      chart(
        g,
        entries.map((e, i) => ({ label: e.label, frames: strips.get(e.name).frames, color: i ? PENCIL : INK })),
        pad,
        pad + rowH * entries.length + 24,
        W - pad * 2,
        chartH,
      );
      return c.toDataURL('image/png').split(',')[1];
    },
  };

  const shapeOf = (img, crop) => (crop ? crop.h / crop.w : img.height / img.width);

  function text(g, str, x, y, size, color, weight = 400, align = 'left') {
    g.font = `${weight} ${size}px ${FONT}`;
    g.fillStyle = color;
    g.textAlign = align;
    g.fillText(str, x, y);
  }

  /** One frame as the player sees it, with only the pixels the input caused underneath. */
  function cell(g, f, x, y, w, h, meta) {
    const c = meta.crop ?? { x: 0, y: 0, w: f.img.width, h: f.img.height };
    const k = f.mask.width / f.img.width;
    g.imageSmoothingQuality = 'high';
    g.drawImage(f.img, c.x, c.y, c.w, c.h, x, y, w, h);
    g.fillStyle = VOID;
    g.fillRect(x, y + h + 6, w, h);
    g.drawImage(f.mask, c.x * k, c.y * k, c.w * k, c.h * k, x, y + h + 6, w, h);
    const peak = f.frame === meta.peakFrame;
    if (peak) {
      g.strokeStyle = PENCIL;
      g.lineWidth = 5;
      g.strokeRect(x - 1, y - 1, w + 2, h * 2 + 8);
    }
    text(g, String(f.frame), x, y + h * 2 + 32, 20, peak ? PENCIL : INK, 700);
    text(g, `${f.changed}%`, x + w, y + h * 2 + 32, 20, peak ? PENCIL : FAINT, 400, 'right');
  }

  function chart(g, series, x, y, w, h) {
    text(g, 'share of the screen changed by the input, frame by frame', x, y + 14, 18, FAINT);
    const top = y + 34;
    const bottom = y + h - 26;
    const lastFrame = Math.max(...series.flatMap((s) => s.frames.map((f) => f.frame)));
    const max = Math.max(1, ...series.flatMap((s) => s.frames.map((f) => f.changed)));
    const right = x + w - 170;
    const px = (f) => x + ((right - x) * f) / lastFrame;
    const py = (v) => bottom - ((bottom - top) * v) / max;
    g.strokeStyle = INK;
    g.lineWidth = 1.5;
    g.beginPath();
    g.moveTo(x, bottom);
    g.lineTo(right, bottom);
    g.stroke();
    for (const f of [0, 12, 24, 36, 48, 60].filter((v) => v <= lastFrame)) {
      g.beginPath();
      g.moveTo(px(f), bottom);
      g.lineTo(px(f), bottom + 6);
      g.stroke();
      text(g, f === 0 ? 'input' : `${f}`, px(f), bottom + 24, 16, FAINT, 400, f === 0 ? 'left' : 'center');
    }
    const ends = [];
    for (const s of series) {
      g.strokeStyle = s.color;
      g.lineWidth = 4;
      g.lineJoin = 'round';
      g.beginPath();
      s.frames.forEach((f, i) => (i ? g.lineTo(px(f.frame), py(f.changed)) : g.moveTo(px(f.frame), py(f.changed))));
      g.stroke();
      let ly = py(s.frames.at(-1).changed) + 6;
      while (ends.some((e) => Math.abs(e - ly) < 22)) ly -= 22;
      ends.push(ly);
      text(g, s.label, right + 12, ly, 18, s.color, 700);
    }
  }

  window.darkroom = api;
}

function measure(frames, sounds) {
  const after = frames.filter((f) => f.frame > 0);
  const first = after.find((f) => f.changed >= 0.02);
  const biggest = (list) => list.reduce((a, b) => (b.changed > a.changed ? b : a));
  // The answer to an input comes within a sheet of its first frame. Far bigger changes after that are
  // consequences: the shell lands, an enemy that survived gets to the player.
  const answered = Math.max(SHEET_FRAMES, (first?.frame ?? 0) + SHEET_FRAMES);
  const peak = biggest(after.filter((f) => f.frame <= answered));
  const later = biggest(after);
  const grows = later.frame > answered && later.changed >= 0.5 && later.changed > peak.changed * 2;
  // The reaction is over when the pixels it caused stop moving, even if a kill or score stays.
  // A small sprite moves few pixels, so the bar for "still moving" drops with the size of the reaction.
  const last = after.findLast((f) => f.moving >= Math.max(0.01, Math.min(0.05, peak.changed / 5)));
  return {
    firstFrame: first?.frame ?? null,
    peakFrame: first ? peak.frame : null,
    peakChanged: peak.changed,
    later: grows ? { frame: later.frame, changed: later.changed } : null,
    lastMovingFrame: last?.frame ?? null,
    stillMovingAtEnd: last === after.at(-1),
    soundsStarted: sounds ? sounds.length : null,
  };
}

function describe(m) {
  if (m.firstFrame === null) return `nothing on screen changed${m.soundsStarted === null ? '' : `, ${plural(m.soundsStarted, 'sound')}`}`;
  return [
    `starts on frame ${m.firstFrame}`,
    `peaks at ${m.peakChanged}% of the screen on frame ${m.peakFrame}`,
    m.later
      ? `what follows reaches ${m.later.changed}% on frame ${m.later.frame}`
      : m.stillMovingAtEnd
        ? `still moving at frame ${m.lastMovingFrame}`
        : `over by frame ${m.lastMovingFrame ?? m.peakFrame}`,
    ...(m.soundsStarted === null ? [] : [plural(m.soundsStarted, 'sound')]),
  ].join(', ');
}

const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;

async function openDarkroom(cdp) {
  const page = await openPage(cdp, { width: 800, height: 600 });
  await page.run(`(${installDarkroom})()`);
  return page;
}

async function develop(room, name, action, control) {
  const frames = [];
  for (const [frame, png] of action) frames.push(await room.run(`darkroom.add(${JSON.stringify(name)}, ${frame}, "${png}", "${control(frame)}")`));
  return frames;
}

async function writeStrip(room, opts, action, control, info) {
  const frames = await develop(room, 'strip', action, control);
  const metrics = measure(frames, info.sounds);
  const middle = middleOfChange(frames);
  const crop = info.crop && cropAround(info.crop, info.crop.point ?? info.source.point ?? middle, opts);
  const png = await room.run(`darkroom.sheet('strip', ${JSON.stringify({ label: opts.label, line: describe(metrics), peakFrame: metrics.peakFrame, crop })})`);
  const dir = path.join(opts.out, 'frames');
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  for (const [frame, shot] of action) {
    const n = String(frame).padStart(3, '0');
    fs.writeFileSync(path.join(dir, `action-${n}.png`), shot, 'base64');
    fs.writeFileSync(path.join(dir, `control-${n}.png`), control(frame), 'base64');
  }
  fs.writeFileSync(path.join(opts.out, 'strip.png'), png, 'base64');
  fs.writeFileSync(path.join(opts.out, 'strip.json'), JSON.stringify({ label: opts.label, ...info.source, crop, metrics, sounds: info.sounds, warnings: info.warnings, frames }, null, 2));
  console.log(`${opts.label}: ${describe(metrics)}`);
  if (info.sounds?.length) {
    const lines = info.sounds.slice(0, 12).map(({ frame, ...s }) => `[frame ${frame}] ${Object.values(s).join(' ')}`);
    console.log(`sounds: ${lines.join('; ')}${info.sounds.length > 12 ? `; and ${info.sounds.length - 12} more in strip.json` : ''}`);
  }
  for (const w of info.warnings) console.log(`warning: ${w}`);
  if (middle && !crop && metrics.peakChanged < 0.5) console.log(`tip: the change is small. To see it up close, add --crop 480x270@${middle.x},${middle.y}`);
  console.log(`strip: ${path.join(opts.out, 'strip.png')}`);
}

// ------------------------------------------------------------------ commands

async function capture(opts) {
  if (!opts.url || !opts.act) throw new Error('capture needs --url and --act');
  const act = parseAct(opts.act);
  const [width, height] = (opts.size ?? '1280x720').split('x').map(Number);
  Object.assign(opts, { width, height, seed: Number(opts.seed ?? 1), warmup: Number(opts.warmup ?? 90), hold: Number(opts.hold ?? 4) });
  if (opts.setup) opts.setup = fs.readFileSync(opts.setup, 'utf8');
  const crop = parseCrop(opts.crop, opts);
  await withBrowser(opts, async (cdp) => {
    const [action, control, room] = await Promise.all([film(cdp, opts, act, true), film(cdp, opts, act, false), openDarkroom(cdp)]);
    const warnings = [];
    const before = await room.run(`darkroom.add('check', 0, "${action.shots.get(0)}", "${control.shots.get(0)}")`);
    if (before.changed > 0.05 || action.startFrame !== control.startFrame) {
      const why =
        action.startFrame === control.startFrame
          ? 'Something in the game runs on its own clock (a worker, a video, a network call).'
          : `They needed ${action.startFrame} and ${control.startFrame} frames to get there, so something loads while the clock is running. A longer --warmup may help.`;
      warnings.push(`the two runs already differ by ${before.changed}% before the input, so the numbers include noise. ${why}`);
    }
    for (const e of new Set(action.errors)) warnings.push(`page error: ${e}`);
    const quietSounds = control.sounds.map((s) => JSON.stringify({ ...s, delay: 0 }));
    // Keep only the sounds the input caused, the same way the picture does.
    const sounds = action.sounds.filter((s) => {
      const i = quietSounds.indexOf(JSON.stringify({ ...s, delay: 0 }));
      if (i >= 0) quietSounds.splice(i, 1);
      return i < 0;
    });
    await writeStrip(room, opts, action.shots, (f) => control.shots.get(f), { sounds, warnings, crop, source: { url: opts.url, act: opts.act, point: action.point, seed: opts.seed } });
  });
}

async function fromFrames(opts) {
  if (!opts.action) throw new Error('frames needs --action <dir>');
  const list = (dir) =>
    fs
      .readdirSync(dir)
      .filter((f) => f.toLowerCase().endsWith('.png'))
      .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
      .map((f) => path.join(dir, f));
  const start = Number(opts.start ?? 0);
  const action = list(opts.action);
  const control = opts.control ? list(opts.control) : null;
  if (start < 1) throw new Error('--start must be at least 1: the strip needs one frame from before the input');
  const available = Math.min(action.length, control?.length ?? Infinity) - start;
  if (available < SHEET_FRAMES) throw new Error(`need ${SHEET_FRAMES} frames after the input, found ${Math.max(0, available)}`);
  const png = fs.readFileSync(action[0]);
  Object.assign(opts, { width: png.readUInt32BE(16), height: png.readUInt32BE(20) });
  const crop = parseCrop(opts.crop, opts);
  const read = (file) => fs.readFileSync(file).toString('base64');
  const shots = new Map([0, ...sampleFrames(Math.min(opts.tail, available))].map((f) => [f, read(action[start + f - 1])]));
  const still = read(action[start - 1]);
  const warnings = control ? [] : ['no --control run, so every frame is compared with the one before the input. Ambient motion counts as reaction.'];
  await withBrowser(opts, async (cdp) => {
    const room = await openDarkroom(cdp);
    await writeStrip(room, opts, shots, (f) => (control ? read(control[start + f - 1]) : still), { sounds: null, warnings, crop, source: { action: opts.action, control: opts.control ?? null } });
  });
}

async function compare(opts, dirs) {
  if (dirs.length !== 2) throw new Error('compare needs two strip folders');
  const file = opts.out ?? 'compare.png';
  const strips = dirs.map((dir) => ({ dir, ...JSON.parse(fs.readFileSync(path.join(dir, 'strip.json'), 'utf8')) }));
  await withBrowser({ ...opts, out: path.dirname(path.resolve(file)) }, async (cdp) => {
    const room = await openDarkroom(cdp);
    for (const s of strips) {
      const read = (kind, f) => fs.readFileSync(path.join(s.dir, 'frames', `${kind}-${String(f).padStart(3, '0')}.png`)).toString('base64');
      await develop(room, s.dir, s.frames.map((f) => [f.frame, read('action', f.frame)]), (f) => read('control', f));
    }
    const entries = strips.map((s) => ({ name: s.dir, label: s.label, line: describe(s.metrics), peakFrame: s.metrics.peakFrame, crop: s.crop }));
    fs.writeFileSync(file, await room.run(`darkroom.compare(${JSON.stringify(entries)})`), 'base64');
  });
  for (const s of strips) console.log(`${s.label}: ${describe(s.metrics)}`);
  console.log(`comparison: ${file}`);
}

function parseArgs(argv) {
  const opts = {};
  const rest = [];
  for (let i = 0; i < argv.length; i++) {
    if (!argv[i].startsWith('--')) rest.push(argv[i]);
    else if (i + 1 >= argv.length) throw new Error(`${argv[i]} needs a value`);
    else opts[argv[i].slice(2)] = argv[++i];
  }
  return { opts, rest };
}

async function main() {
  const [command, ...argv] = process.argv.slice(2);
  const commands = { capture, frames: fromFrames, compare };
  if (!commands[command]) {
    console.log(HELP);
    process.exitCode = command && command !== '--help' ? 1 : 0;
    return;
  }
  const { opts, rest } = parseArgs(argv);
  if (command !== 'compare') {
    opts.label ??= 'strip';
    opts.out = path.resolve(opts.out ?? path.join('.twelve-frames', opts.label));
    opts.tail = Number(opts.tail ?? 60);
    fs.mkdirSync(opts.out, { recursive: true });
  }
  await commands[command](opts, rest);
}

if (process.argv[1] && fs.realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main().catch((e) => {
    console.error(`strip.mjs: ${e.message}`);
    process.exitCode = 1;
  });
}
