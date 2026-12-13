import { SCRIPTS, GLOSSARY } from "./scripts.js";

export class DirectorEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.callbacks = callbacks || {};

    this.movie = null;
    this.images = new Map();       // slot -> HTMLImageElement
    this.inkCache = new Map();     // `${slot}_${ink}_${bg}` -> HTMLCanvasElement
    this.palette = [];

    // Offscreen buffers for transitions & compositing
    this.prevBuf = document.createElement("canvas");
    this.prevBuf.width = 640;
    this.prevBuf.height = 480;
    this.prevCtx = this.prevBuf.getContext("2d", { alpha: false });

    this.currBuf = document.createElement("canvas");
    this.currBuf.width = 640;
    this.currBuf.height = 480;
    this.currCtx = this.currBuf.getContext("2d", { alpha: false });

    // Precomputed shuffled dissolve grid (8x8 blocks -> 80x60 = 4800 cells)
    this.dissolveOrder = this._makeDissolveOrder(80, 60);

    // Playback state
    this.currentFrame = 1;
    this.tempo = 15;
    this.playing = false;
    this.paused = false;
    this.lastTickTime = 0;
    this.frameAccum = 0;
    this.waitUntil = 0;
    this.waitingForVideo = false;

    // Transition state
    this.transition = null; // { type, dur, startTime }

    // Director runtime state
    this.globals = {
      whereNow: "",
      index: 0,
      jumpBack: 0,
      goBack: 0,
      reView: 0
    };
    this.spriteVisible = {};       // ch -> bool
    this.spriteOverrides = {};     // ch -> { member: slot }
    this.filmLoopState = new Map();// key -> { member, frameIdx }
    this.hoveredCh = null;
    this.pressedCh = null;
    this.cursorId = 0;
    this.dogPinned = false;

    // Procedural DigitalVideo state (Slot 1: indy.mov, Slot 53: line.mov)
    this.videoState = {
      1: { time: 0, duration: 5.5, rate: 1, done: false }
    };

    // Interactive Horse Puzzle mode (Frame 192)
    this.horsePuzzle = {
      active: false,
      pieces: [],
      dragIdx: -1,
      dragOffX: 0,
      dragOffY: 0
    };

    // Audio state (Web Audio API — reliable gapless looping & zero Range-request issues)
    this.soundLevel = 6; // 0..7
    this.muted = false;
    this.audioUnlocked = false;
    this.audioRaw = new Map();     // slot -> ArrayBuffer
    this.audioBuffers = new Map(); // slot -> AudioBuffer
    this.audioDecoding = new Map();// slot -> Promise<AudioBuffer|null>
    this.activeSoundSlot = null;
    this.activeSource = null;      // AudioBufferSourceNode
    this.activeGain = null;        // GainNode
    this.audioCtx = null;
    this.soundNames = { 5: "Eastern", 54: "Flute", 241: "Coltrane" };

    this._rafId = null;
    this._bindEvents();
  }

  _makeDissolveOrder(cols, rows) {
    const n = cols * rows;
    const arr = new Uint16Array(n);
    for (let i = 0; i < n; i++) arr[i] = i;
    // Deterministic Fisher-Yates shuffle
    let seed = 0x19970601;
    for (let i = n - 1; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      const tmp = arr[i];
      arr[i] = arr[j];
      arr[j] = tmp;
    }
    return { cols, rows, order: arr };
  }

  async load(onProgress) {
    const resp = await fetch("data/movie.json?v=2");
    this.movie = await resp.json();
    this.palette = this.movie.palette;

    // Collect all image & audio cast members to preload
    const imgEntries = [];
    const sndEntries = [];
    for (const [slotStr, c] of Object.entries(this.movie.cast)) {
      if ((c.type === 1 || c.type === 12) && c.src) {
        imgEntries.push([parseInt(slotStr, 10), c.src]);
      } else if (c.type === 6 && c.src) {
        sndEntries.push([parseInt(slotStr, 10), c.src]);
      }
    }

    let loaded = 0;
    const total = imgEntries.length + sndEntries.length;
    await Promise.all([
      ...imgEntries.map(([slot, src]) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => {
            this.images.set(slot, img);
            loaded++;
            if (onProgress) onProgress(loaded / total);
            resolve();
          };
          img.onerror = () => {
            loaded++;
            if (onProgress) onProgress(loaded / total);
            resolve();
          };
          img.src = src;
        })
      ),
      ...sndEntries.map(([slot, src]) =>
        fetch(src)
          .then((r) => r.arrayBuffer())
          .then((buf) => {
            this.audioRaw.set(slot, buf);
          })
          .catch((err) => console.warn("Audio fetch failed:", src, err))
          .finally(() => {
            loaded++;
            if (onProgress) onProgress(loaded / total);
          })
      )
    ]);

    // Run prepareMovie & startMovie
    this._callScript(35, "prepareMovie");
    this._callScript(35, "startMovie");
    this._enterFrame(1, false);
    this.render();
  }

  start() {
    this.unlockAudio();
    this.playing = true;
    this.paused = false;
    this.lastTickTime = performance.now();
    this._syncAudioForFrame(this.getFrameData(this.currentFrame));
    if (!this._rafId) {
      this._rafId = requestAnimationFrame((t) => this._loop(t));
    }
    this._notifyState();
  }

  togglePause() {
    this.paused = !this.paused;
    if (this.paused) {
      if (this.audioCtx && this.audioCtx.state === "running") {
        this.audioCtx.suspend().catch(() => {});
      }
    } else {
      this.lastTickTime = performance.now();
      this.unlockAudio();
      this._syncAudioForFrame(this.getFrameData(this.currentFrame));
    }
    this._notifyState();
  }

  unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!this.audioCtx && AC) {
        this.audioCtx = new AC();
      }
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      this.audioUnlocked = true;
    } catch (e) {
      console.warn("AudioContext init failed:", e);
    }
  }

  _getTargetVolume() {
    return this.muted ? 0 : this.soundLevel / 7;
  }

  setSoundLevel(lvl) {
    this.unlockAudio();
    this.soundLevel = Math.max(0, Math.min(7, lvl));
    if (this.activeGain && this.audioCtx) {
      this.activeGain.gain.cancelScheduledValues(this.audioCtx.currentTime);
      this.activeGain.gain.setValueAtTime(this._getTargetVolume(), this.audioCtx.currentTime);
    }
    this._notifyState();
  }

  toggleMute() {
    this.muted = !this.muted;
    this.setSoundLevel(this.soundLevel);
  }

  beep() {
    this.unlockAudio();
    if (this.muted || this.soundLevel === 0 || !this.audioCtx) return;
    try {
      if (this.audioCtx.state === "suspended") this.audioCtx.resume();
      const osc = this.audioCtx.createOscillator();
      const gain = this.audioCtx.createGain();
      osc.type = "triangle";
      osc.frequency.setValueAtTime(740, this.audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(440, this.audioCtx.currentTime + 0.14);
      gain.gain.setValueAtTime(0.22 * (this.soundLevel / 7), this.audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, this.audioCtx.currentTime + 0.18);
      osc.connect(gain);
      gain.connect(this.audioCtx.destination);
      osc.start();
      osc.stop(this.audioCtx.currentTime + 0.19);
    } catch {}
  }

  _stopActiveSource() {
    if (this.activeSource) {
      try { this.activeSource.stop(); } catch {}
      try { this.activeSource.disconnect(); } catch {}
      this.activeSource = null;
    }
    if (this.activeGain) {
      try { this.activeGain.disconnect(); } catch {}
      this.activeGain = null;
    }
  }

  soundStop(ch) {
    this._stopActiveSource();
    this.activeSoundSlot = null;
    this._notifyState();
  }

  soundFadeIn(ch) {
    if (!this.activeGain || !this.audioCtx || this.muted) return;
    const now = this.audioCtx.currentTime;
    const target = this._getTargetVolume();
    this.activeGain.gain.cancelScheduledValues(now);
    this.activeGain.gain.setValueAtTime(0.001, now);
    this.activeGain.gain.linearRampToValueAtTime(target, now + 0.6);
  }

  soundFadeOut(ch, ticks) {
    if (!this.activeGain || !this.audioCtx) return;
    const now = this.audioCtx.currentTime;
    const dur = Math.max(0.25, (ticks || 15) * 0.035);
    this.activeGain.gain.cancelScheduledValues(now);
    this.activeGain.gain.setValueAtTime(this.activeGain.gain.value, now);
    this.activeGain.gain.linearRampToValueAtTime(0.0001, now + dur);
    const srcToStop = this.activeSource;
    setTimeout(() => {
      if (srcToStop && srcToStop === this.activeSource) {
        this._stopActiveSource();
      }
    }, Math.ceil(dur * 1000) + 40);
  }

  async _getDecodedBuffer(slot) {
    if (this.audioBuffers.has(slot)) return this.audioBuffers.get(slot);
    if (this.audioDecoding.has(slot)) return this.audioDecoding.get(slot);
    const raw = this.audioRaw.get(slot);
    if (!raw || !this.audioCtx) return null;
    // Clone the ArrayBuffer because decodeAudioData detaches it
    const copy = raw.slice(0);
    const p = this.audioCtx.decodeAudioData(copy).then((decoded) => {
      this.audioBuffers.set(slot, decoded);
      return decoded;
    }).catch((err) => {
      console.warn("decodeAudioData failed for slot", slot, err);
      return null;
    });
    this.audioDecoding.set(slot, p);
    return p;
  }

  _playDecodedSlot(slot) {
    if (!this.audioCtx || this.paused) return;
    this._getDecodedBuffer(slot).then((buf) => {
      if (!buf || this.activeSoundSlot !== slot || this.paused) return;
      this._stopActiveSource();
      if (this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
      const src = this.audioCtx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      const gain = this.audioCtx.createGain();
      gain.gain.setValueAtTime(this._getTargetVolume(), this.audioCtx.currentTime);
      src.connect(gain);
      gain.connect(this.audioCtx.destination);
      src.start(0);
      this.activeSource = src;
      this.activeGain = gain;
      this._notifyState();
    });
  }

  _syncAudioForFrame(fr) {
    if (!this.audioUnlocked || this.paused) return;
    // Check sound1 channel OR SWA Xtra sprite (slot 273 = coltrane.swa -> slot 241!)
    let desired = fr.sound1 || null;
    if (!desired) {
      for (const sp of fr.sp) {
        if (sp.m === 273) {
          desired = 241; // coltrane!
          break;
        }
      }
    }
    if (desired !== this.activeSoundSlot) {
      this._stopActiveSource();
      this.activeSoundSlot = desired;
      if (desired !== null) {
        this._playDecodedSlot(desired);
      }
      this._notifyState();
    } else if (desired !== null && !this.activeSource) {
      this._playDecodedSlot(desired);
    }
  }

  getFrameData(fnum) {
    const idx = Math.max(0, Math.min(this.movie.frames.length - 1, fnum - 1));
    return this.movie.frames[idx];
  }

  resolveMember(memOrName) {
    if (typeof memOrName === "number") return memOrName;
    if (typeof memOrName === "string") {
      return this.movie.nameToSlot[memOrName.toLowerCase()] || 0;
    }
    return 0;
  }

  setSpriteVisible(ch, vis) {
    this.spriteVisible[ch] = !!vis;
  }

  setSpriteMember(ch, memOrName) {
    const slot = this.resolveMember(memOrName);
    if (!slot) return;
    const prev = this.spriteOverrides[ch]?.member;
    this.spriteOverrides[ch] = { member: slot };
    if (prev !== slot) {
      const loopKey = `main_${ch}`;
      this.filmLoopState.set(loopKey, { member: slot, frameIdx: 0 });
    }
  }

  setCursor(id) {
    this.cursorId = id;
    if (id === 280) {
      this.canvas.style.cursor = "pointer";
    } else if (id === 200) {
      this.canvas.style.cursor = "none";
    } else {
      this.canvas.style.cursor = "default";
    }
  }

  setVideoRate(ch, rate) {
    const vs = this.videoState[ch];
    if (vs) {
      vs.rate = rate;
      vs.done = false;
    }
  }

  setVideoTime(ch, t) {
    const vs = this.videoState[ch];
    if (vs) {
      vs.time = Math.max(0, Math.min(vs.duration, t));
      vs.done = false;
    }
  }

  // Navigation
  go(target) {
    let dest = this.currentFrame;
    if (typeof target === "number") {
      dest = target;
    } else if (typeof target === "string") {
      const m = this.movie.markers.find(
        (mk) => mk.label.toLowerCase() === target.toLowerCase()
      );
      if (m) dest = m.frame;
    }
    dest = Math.max(1, Math.min(this.movie.frames.length, dest));
    this._jumped = true;
    if (dest !== this.currentFrame) {
      this._enterFrame(dest, true);
    }
  }

  goNext() {
    const next = this.movie.markers.find((m) => m.frame > this.currentFrame);
    if (next) {
      this.go(next.frame);
    } else {
      this.openShapeMenu();
    }
  }

  goPrevious() {
    let prev = null;
    for (const m of this.movie.markers) {
      if (m.frame < this.currentFrame) prev = m;
      else break;
    }
    if (prev) {
      this.go(prev.frame);
    } else {
      this.go(1);
    }
  }

  // External movie bridges
  openShapeMenu() {
    if (this.callbacks.onShapeMenu) this.callbacks.onShapeMenu();
  }

  openGlossary(key) {
    const entry = GLOSSARY[key] || {
      term: key,
      category: "Glossary",
      definition: "Visual design terminology from Elements of Design: Shape."
    };
    if (this.callbacks.onGlossary) this.callbacks.onGlossary(entry);
  }

  openVisionNotice() {
    if (this.callbacks.onVisionNotice) this.callbacks.onVisionNotice();
  }

  startHorsePuzzle() {
    if (this.currentFrame !== 192) {
      this._enterFrame(192, false);
    }
    if (this.horsePuzzle.active) return;
    const fr = this.getFrameData(192);
    const pieces = [];
    for (const sp of fr.sp) {
      if (sp.m >= 383 && sp.m <= 397) {
        const c = this.movie.cast[String(sp.m)];
        pieces.push({
          ch: sp.ch,
          m: sp.m,
          x: sp.x,
          y: sp.y,
          initX: sp.x,
          initY: sp.y,
          w: c.w,
          h: c.h,
          rx: c.rx,
          ry: c.ry
        });
      }
    }
    this.horsePuzzle.active = true;
    this.horsePuzzle.pieces = pieces;
    this.horsePuzzle.dragIdx = -1;
    if (this.callbacks.onHorsePuzzleChange) this.callbacks.onHorsePuzzleChange(true);
    this.render();
  }

  resetHorsePuzzle() {
    for (const p of this.horsePuzzle.pieces) {
      p.x = p.initX;
      p.y = p.initY;
    }
    this.render();
  }

  exitHorsePuzzle() {
    this.horsePuzzle.active = false;
    this.horsePuzzle.dragIdx = -1;
    if (this.callbacks.onHorsePuzzleChange) this.callbacks.onHorsePuzzleChange(false);
    this.render();
  }

  _enterFrame(frameNum, allowTransition) {
    const prevFrame = this.currentFrame;
    const fr = this.getFrameData(frameNum);

    // Snapshot previous canvas for transition if needed
    let transDef = null;
    if (allowTransition && fr.transition && frameNum !== prevFrame) {
      const tc = this.movie.cast[String(fr.transition)];
      if (tc && tc.type === 14) {
        this.prevCtx.drawImage(this.canvas, 0, 0);
        transDef = {
          type: tc.transType,
          dur: Math.max(200, Math.min(1800, tc.dur || 800)),
          startTime: performance.now()
        };
      }
    }

    if (frameNum !== prevFrame) {
      this.spriteOverrides = {};
      this.hoveredCh = null;
      this.pressedCh = null;
      this.dogPinned = false;
      this.setCursor(0);
      if (this.horsePuzzle.active) {
        this.exitHorsePuzzle();
      }
    }

    this.currentFrame = frameNum;

    // Reset film loops whose member changed on this channel
    const activeChannels = new Set();
    for (const sp of fr.sp) {
      activeChannels.add(sp.ch);
      const c = this.movie.cast[String(sp.m)];
      if (c && c.type === 2) {
        const key = `main_${sp.ch}`;
        const st = this.filmLoopState.get(key);
        if (!st || st.member !== sp.m) {
          this.filmLoopState.set(key, { member: sp.m, frameIdx: 0 });
        }
      }
    }
    for (const key of Array.from(this.filmLoopState.keys())) {
      if (key.startsWith("main_")) {
        const ch = parseInt(key.slice(5), 10);
        if (!activeChannels.has(ch)) this.filmLoopState.delete(key);
      }
    }

    // Apply tempo / wait / video wait
    if (fr.tempo && fr.tempo > 0) {
      this.tempo = fr.tempo;
    }
    const now = performance.now();
    this.waitUntil = 0;
    this.waitingForVideo = false;
    if (fr.waitSec && fr.waitSec > 0) {
      this.waitUntil = now + fr.waitSec * 1000 + (transDef ? transDef.dur : 0);
    }
    if (fr.waitVideo) {
      this.waitingForVideo = true;
      this.videoState[1] = { time: 0, duration: 5.5, rate: 1, done: false };
    } else if (frameNum === 27) {
      this.videoState[1] = { time: 0, duration: 4.0, rate: 1, done: false };
    }

    // Frame script prepareFrame & enterFrame
    if (fr.script) {
      this._callScript(fr.script, "prepareFrame");
      this._callScript(fr.script, "enterFrame");
    }

    this._syncAudioForFrame(fr);

    if (transDef) {
      this._renderFrameTo(this.currCtx, fr);
      this.transition = transDef;
    } else {
      this.transition = null;
    }

    this._notifyState();
  }

  _callScript(scriptSlot, handler, spriteCh) {
    const sc = SCRIPTS[scriptSlot];
    if (sc && typeof sc[handler] === "function") {
      sc[handler](this, spriteCh);
      return true;
    }
    return false;
  }

  _dispatchSpriteEvent(sp, handler) {
    let handled = false;
    // Sprite attached behaviors first
    if (sp.beh) {
      for (const bSlot of sp.beh) {
        if (this._callScript(bSlot, handler, sp.ch)) handled = true;
      }
    }
    // Then cast member script (using current member, including overrides!)
    const effMem = this.spriteOverrides[sp.ch]?.member || sp.m;
    if (this._callScript(effMem, handler, sp.ch)) handled = true;
    return handled;
  }

  _loop(now) {
    this._rafId = requestAnimationFrame((t) => this._loop(t));
    if (!this.playing || this.paused) return;

    const dt = Math.min(0.1, (now - this.lastTickTime) / 1000);
    this.lastTickTime = now;

    // Advance procedural DigitalVideo clocks
    const fr = this.getFrameData(this.currentFrame);
    for (const sp of fr.sp) {
      const c = this.movie.cast[String(sp.m)];
      if (c && c.type === 10) {
        const vs = this.videoState[1];
        if (vs) {
          vs.time += dt * vs.rate;
          if (vs.time >= vs.duration) {
            if (sp.m === 53) {
              vs.time = vs.duration;
              vs.done = true;
            } else {
              vs.time = vs.time % vs.duration;
            }
          } else if (vs.time < 0) {
            vs.time = 0;
            vs.rate = 0;
          }
        }
      }
    }

    // Handle active transition
    if (this.transition) {
      const elapsed = now - this.transition.startTime;
      const p = Math.min(1, elapsed / this.transition.dur);
      this._renderTransition(p);
      if (p >= 1) {
        this.transition = null;
        this.render();
      }
      return;
    }

    // Advance Director score ticks at current tempo
    const stepMs = 1000 / Math.max(1, this.tempo);
    this.frameAccum += dt * 1000;
    if (this.frameAccum >= stepMs) {
      this.frameAccum = Math.min(this.frameAccum - stepMs, stepMs);

      // Advance all active FilmLoops on stage
      this._advanceFilmLoops(fr);

      // Dispatch mouseWithin if hovering a sprite
      if (this.hoveredCh !== null) {
        const hsp = fr.sp.find((s) => s.ch === this.hoveredCh);
        if (hsp) this._dispatchSpriteEvent(hsp, "mouseWithin");
      }

      // Check wait conditions before running exitFrame
      const waitActive =
        (this.waitUntil > 0 && now < this.waitUntil) ||
        (this.waitingForVideo && !this.videoState[1]?.done);

      if (!waitActive) {
        this._jumped = false;
        if (fr.script) {
          this._callScript(fr.script, "exitFrame");
        }
        if (!this._jumped) {
          // Advance sequentially (skipping past Frame 220 trailing unused frames)
          const nextF = this.currentFrame + 1;
          if (nextF <= 220) {
            this._enterFrame(nextF, true);
          }
        }
      }
    }

    this.render();
  }

  _advanceFilmLoops(fr) {
    for (const sp of fr.sp) {
      if (this.spriteVisible[sp.ch] === false) continue;
      const effMem = this.spriteOverrides[sp.ch]?.member || sp.m;
      const c = this.movie.cast[String(effMem)];
      if (c && c.type === 2 && c.frames && c.frames.length > 0) {
        const key = `main_${sp.ch}`;
        let st = this.filmLoopState.get(key);
        if (!st || st.member !== effMem) {
          st = { member: effMem, frameIdx: 0 };
          this.filmLoopState.set(key, st);
        } else {
          if (st.frameIdx + 1 < c.frames.length) {
            st.frameIdx++;
          } else if (c.loop) {
            st.frameIdx = 0;
          }
        }
        // Advance nested film loops inside this film loop
        const subFr = c.frames[st.frameIdx];
        if (subFr) {
          for (const subSp of subFr.sp) {
            const sc = this.movie.cast[String(subSp.m)];
            if (sc && sc.type === 2 && sc.frames && sc.frames.length > 0) {
              const skey = `${key}_${subSp.ch}_${subSp.m}`;
              let sst = this.filmLoopState.get(skey);
              if (!sst) {
                this.filmLoopState.set(skey, { member: subSp.m, frameIdx: 0 });
              } else {
                sst.frameIdx = (sst.frameIdx + 1) % sc.frames.length;
              }
            }
          }
        }
      }
    }
  }

  _renderTransition(p) {
    const ctx = this.ctx;
    const t = this.transition;
    if (t.type === 1) {
      // Wipe Right
      ctx.drawImage(this.prevBuf, 0, 0);
      const w = Math.floor(640 * p);
      if (w > 0) ctx.drawImage(this.currBuf, 0, 0, w, 480, 0, 0, w, 480);
    } else if (t.type === 3) {
      // Wipe Down
      ctx.drawImage(this.prevBuf, 0, 0);
      const h = Math.floor(480 * p);
      if (h > 0) ctx.drawImage(this.currBuf, 0, 0, 640, h, 0, 0, 640, h);
    } else {
      // Type 52: Dissolve, Pixels (8x8 retro block dissolve)
      ctx.drawImage(this.prevBuf, 0, 0);
      const { cols, order } = this.dissolveOrder;
      const count = Math.floor(order.length * p);
      for (let i = 0; i < count; i++) {
        const cell = order[i];
        const bx = (cell % cols) * 8;
        const by = Math.floor(cell / cols) * 8;
        ctx.drawImage(this.currBuf, bx, by, 8, 8, bx, by, 8, 8);
      }
    }
  }

  render() {
    if (!this.movie) return;
    if (this.transition) return;
    const fr = this.getFrameData(this.currentFrame);
    this._renderFrameTo(this.ctx, fr);
  }

  _renderFrameTo(ctx, fr) {
    ctx.save();
    ctx.fillStyle = this.movie.stageColor || "#000000";
    ctx.fillRect(0, 0, 640, 480);

    for (const sp of fr.sp) {
      if (this.spriteVisible[sp.ch] === false) continue;
      // In Horse Puzzle mode, skip original scattered pieces so we draw draggable ones on top
      if (this.horsePuzzle.active && sp.m >= 383 && sp.m <= 397) continue;
      this._drawSprite(ctx, sp, `main_${sp.ch}`);
    }

    // Draw interactive draggable Horse Puzzle pieces on top!
    if (this.horsePuzzle.active) {
      ctx.save();
      ctx.globalCompositeOperation = "lighten";
      for (let i = 0; i < this.horsePuzzle.pieces.length; i++) {
        const p = this.horsePuzzle.pieces[i];
        const img = this.images.get(p.m);
        if (!img) continue;
        ctx.drawImage(img, Math.round(p.x - p.rx), Math.round(p.y - p.ry));
        if (i === this.horsePuzzle.dragIdx) {
          ctx.save();
          ctx.globalCompositeOperation = "source-over";
          ctx.strokeStyle = "rgba(210, 165, 65, 0.7)";
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 3]);
          ctx.strokeRect(Math.round(p.x - p.rx) - 1, Math.round(p.y - p.ry) - 1, p.w + 2, p.h + 2);
          ctx.restore();
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _palColor(idx) {
    const rgb = this.palette[idx & 0xff] || [255, 255, 255];
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  }

  _getProcessedBitmap(slot, ink, bgIdx) {
    const img = this.images.get(slot);
    if (!img) return null;
    if (ink === 0 || ink === 32) return img;
    const key = `${slot}_${ink}_${bgIdx}`;
    if (this.inkCache.has(key)) return this.inkCache.get(key);

    const c = document.createElement("canvas");
    c.width = img.width;
    c.height = img.height;
    const g = c.getContext("2d");
    g.drawImage(img, 0, 0);
    const id = g.getImageData(0, 0, c.width, c.height);
    const d = id.data;
    const bgRgb = this.palette[bgIdx & 0xff] || [255, 255, 255];

    if (ink === 36) {
      // Background Transparent: pixels matching sprite bgColor become transparent
      for (let i = 0; i < d.length; i += 4) {
        if (
          Math.abs(d[i] - bgRgb[0]) <= 3 &&
          Math.abs(d[i + 1] - bgRgb[1]) <= 3 &&
          Math.abs(d[i + 2] - bgRgb[2]) <= 3
        ) {
          d[i + 3] = 0;
        }
      }
    } else if (ink === 2) {
      // Not Copy: invert RGB
      for (let i = 0; i < d.length; i += 4) {
        d[i] = 255 - d[i];
        d[i + 1] = 255 - d[i + 1];
        d[i + 2] = 255 - d[i + 2];
      }
    } else if (ink === 7) {
      // Not Ghost: invert, white becomes transparent
      for (let i = 0; i < d.length; i += 4) {
        const r = 255 - d[i];
        const gr = 255 - d[i + 1];
        const b = 255 - d[i + 2];
        if (r < 4 && gr < 4 && b < 4) {
          d[i + 3] = 0;
        } else {
          d[i] = r;
          d[i + 1] = gr;
          d[i + 2] = b;
        }
      }
    }
    g.putImageData(id, 0, 0);
    this.inkCache.set(key, c);
    return c;
  }

  _spriteAlpha(blendRaw) {
    if (blendRaw === 0 || blendRaw === 255 || blendRaw === undefined) return 1;
    const lin = (255 - blendRaw) / 255;
    // Slight Mac 1.8 CRT lift for ultra-faint implied lines (1%-5%) so they remain subtly perceptible on sRGB displays
    return lin < 0.08 ? Math.max(lin, 0.14) : lin;
  }

  _drawSprite(ctx, sp, loopKey) {
    const overridden = this.spriteOverrides[sp.ch]?.member;
    const effMem = overridden || sp.m;
    const c = this.movie.cast[String(effMem)];
    if (!c) return;

    const alpha = this._spriteAlpha(sp.b);
    if (alpha <= 0) return;

    ctx.save();
    ctx.globalAlpha *= alpha;

    if (c.type === 1) {
      // Bitmap
      const src = this._getProcessedBitmap(effMem, sp.ink, sp.bg);
      if (src) {
        if (sp.st && !overridden && sp.w > 0 && sp.h > 0) {
          const sx = sp.w / c.w;
          const sy = sp.h / c.h;
          ctx.drawImage(src, sp.x - c.rx * sx, sp.y - c.ry * sy, sp.w, sp.h);
        } else {
          ctx.drawImage(src, Math.round(sp.x - c.rx), Math.round(sp.y - c.ry));
        }
      }
    } else if (c.type === 12) {
      // RichText (pre-rendered RTE2 RGBA PNG — always 1:1 unstretched at top-left!)
      const img = this.images.get(effMem);
      if (img) {
        ctx.drawImage(img, Math.round(sp.x), Math.round(sp.y));
      }
    } else if (c.type === 8) {
      // Vector Shape
      const color = this._palColor(sp.fg !== undefined ? sp.fg : c.fg);
      if (c.shapeType === 4) {
        // Line
        ctx.strokeStyle = color;
        ctx.lineWidth = Math.max(1, c.lineSize || 1);
        ctx.beginPath();
        if (c.lineDir === 6) {
          ctx.moveTo(sp.x, sp.y + sp.h);
          ctx.lineTo(sp.x + sp.w, sp.y);
        } else {
          ctx.moveTo(sp.x, sp.y);
          ctx.lineTo(sp.x + sp.w, sp.y + sp.h);
        }
        ctx.stroke();
      } else {
        // Rectangle
        ctx.fillStyle = color;
        ctx.fillRect(sp.x, sp.y, sp.w, sp.h);
      }
    } else if (c.type === 3) {
      // Styled TextField (STXT)
      this._drawTextField(ctx, sp, c);
    } else if (c.type === 7) {
      // Classic Mac OS Button
      this._drawMacButton(ctx, sp, c);
    } else if (c.type === 2) {
      // FilmLoop (SCVW)
      this._drawFilmLoop(ctx, sp, c, loopKey, !!overridden);
    } else if (c.type === 10) {
      // Procedural DigitalVideo recreation (indy.mov / line.mov)
      this._drawDigitalVideo(ctx, sp, effMem);
    }

    ctx.restore();
  }

  _drawFilmLoop(ctx, sp, c, loopKey, overridden) {
    if (!c.frames || c.frames.length === 0) return;
    let st = this.filmLoopState.get(loopKey);
    if (!st || st.member !== (this.spriteOverrides[sp.ch]?.member || sp.m)) {
      st = { member: this.spriteOverrides[sp.ch]?.member || sp.m, frameIdx: 0 };
      this.filmLoopState.set(loopKey, st);
    }
    const subFr = c.frames[Math.min(st.frameIdx, c.frames.length - 1)];
    if (!subFr) return;

    const [rt, rl, rb, rr] = c.rect;
    const natW = rr - rl;
    const natH = rb - rt;
    const dstW = sp.st && !overridden && sp.w > 0 ? sp.w : natW;
    const dstH = sp.st && !overridden && sp.h > 0 ? sp.h : natH;
    const sx = natW > 0 ? dstW / natW : 1;
    const sy = natH > 0 ? dstH / natH : 1;

    ctx.save();
    // Map loop's internal rect center onto (sp.x, sp.y)
    ctx.translate(sp.x - dstW / 2, sp.y - dstH / 2);
    ctx.scale(sx, sy);
    ctx.translate(-rl, -rt);

    for (const subSp of subFr.sp) {
      this._drawSprite(ctx, subSp, `${loopKey}_${subSp.ch}_${subSp.m}`);
    }
    ctx.restore();
  }

  _drawTextField(ctx, sp, c) {
    const text = (c.text || "").replace(/\r/g, "\n");
    const runs = c.runs && c.runs.length ? c.runs : [{ start: 0, size: 24, style: 0, color: [153, 153, 102] }];
    const lines = text.split("\n");
    let charIdx = 0;
    const baseSize = runs[0].size || 24;
    const lineHeight = Math.round(baseSize * 1.18);
    ctx.textBaseline = "top";

    for (let li = 0; li < lines.length; li++) {
      const line = lines[li];
      let x = sp.x + 2;
      const y = sp.y + li * lineHeight + 2;
      // Draw character runs along the line
      let segStart = 0;
      while (segStart < line.length) {
        const absIdx = charIdx + segStart;
        let run = runs[0];
        let nextRunStart = Infinity;
        for (let r = 0; r < runs.length; r++) {
          if (runs[r].start <= absIdx) {
            run = runs[r];
            nextRunStart = r + 1 < runs.length ? runs[r + 1].start : Infinity;
          }
        }
        const segLen = Math.min(line.length - segStart, nextRunStart - absIdx);
        const seg = line.slice(segStart, segStart + segLen);
        const weight = run.style & 1 ? "bold " : "";
        const italic = run.style & 2 ? "italic " : "";
        ctx.font = `${italic}${weight}${run.size || 24}px Georgia, "Times New Roman", Times, serif`;
        const col = run.color || [153, 153, 102];
        ctx.fillStyle = `rgb(${col[0]},${col[1]},${col[2]})`;
        ctx.fillText(seg, x, y);
        x += ctx.measureText(seg).width;
        segStart += segLen;
      }
      charIdx += line.length + 1;
    }
  }

  _drawMacButton(ctx, sp, c) {
    const pressed = this.pressedCh === sp.ch;
    const x = sp.x;
    const y = sp.y;
    const w = Math.max(sp.w, 60);
    const h = Math.max(sp.h, 20);
    const r = 5;

    ctx.save();
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fillStyle = pressed ? "#222222" : "#eeeeee";
    ctx.fill();
    ctx.strokeStyle = "#888888";
    ctx.lineWidth = 1.5;
    ctx.stroke();

    ctx.font = "bold 11px -apple-system, BlinkMacSystemFont, Geneva, Helvetica, sans-serif";
    ctx.fillStyle = pressed ? "#ffffff" : "#111111";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(c.text || "", x + w / 2, y + h / 2 + 0.5);
    ctx.restore();
  }

  _drawDigitalVideo(ctx, sp, slot) {
    const vs = this.videoState[1] || { time: 0, duration: 5, rate: 1 };
    const x = Math.round(sp.x - sp.w / 2);
    const y = Math.round(sp.y - sp.h / 2);
    const w = sp.w;
    const h = sp.h;

    ctx.save();
    ctx.beginPath();
    ctx.rect(x, y, w, h);
    ctx.clip();

    if (slot === 1) {
      // Frame 27: indy.mov (Halftone zoom demonstration using extracted bmp_38 indyhalftone!)
      const img = this.images.get(38);
      const p = Math.min(1, vs.time / vs.duration);
      // Smooth zoom from close-up halftone dots out to full portrait
      const zoom = 3.2 - 2.2 * (1 - Math.pow(1 - p, 2));
      ctx.fillStyle = "#111111";
      ctx.fillRect(x, y, w, h);
      if (img) {
        const dw = w * zoom;
        const dh = h * zoom;
        ctx.imageSmoothingEnabled = zoom < 1.8;
        ctx.drawImage(img, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
      }
      ctx.strokeStyle = "rgba(153,102,0,0.5)";
      ctx.strokeRect(x + 0.5, y + 0.5, w - 1, h - 1);
    } else if (slot === 53) {
      // Frame 40-41: line.mov ("A Line can be defined as a series of dots...")
      const p = Math.max(0, Math.min(1, vs.time / vs.duration));
      ctx.fillStyle = "#080808";
      ctx.fillRect(x, y, w, h);

      const cy = y + h * 0.52;
      const startX = x + 16;
      const endX = x + w - 16;
      const span = endX - startX;

      // Phase 1 (0..0.55): discrete dots appear one by one in a row
      // Phase 2 (0.55..1.0): dots multiply and fuse into a continuous glowing line!
      const dotCount = p < 0.55 ? Math.floor((p / 0.55) * 18) + 1 : 18;
      const spacing = span / 17;
      ctx.fillStyle = "#996600";
      for (let i = 0; i < dotCount; i++) {
        ctx.beginPath();
        ctx.arc(startX + i * spacing, cy, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
      if (p >= 0.55) {
        const fuse = (p - 0.55) / 0.45;
        ctx.strokeStyle = "#cc9933";
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.moveTo(startX, cy);
        ctx.lineTo(startX + span * fuse, cy);
        ctx.stroke();
      }
      // Subtle playback progress bar along bottom edge
      ctx.fillStyle = "rgba(153,102,0,0.35)";
      ctx.fillRect(x, y + h - 3, w * p, 3);
    }

    ctx.restore();
  }

  // Compute sprite hit-test bounding rectangle on 640x480 stage
  _spriteRect(sp) {
    const overridden = this.spriteOverrides[sp.ch]?.member;
    const effMem = overridden || sp.m;
    const c = this.movie.cast[String(effMem)];
    if (!c) return null;
    if (c.type === 15 || c.type === 6 || c.type === 14) return null; // Non-interactive audio/xtra

    if (c.type === 1) {
      if (sp.st && !overridden && sp.w > 0 && sp.h > 0) {
        const sx = sp.w / c.w;
        const sy = sp.h / c.h;
        return { x: sp.x - c.rx * sx, y: sp.y - c.ry * sy, w: sp.w, h: sp.h };
      }
      return { x: sp.x - c.rx, y: sp.y - c.ry, w: c.w, h: c.h };
    }
    if (c.type === 12) {
      return { x: sp.x, y: sp.y, w: c.w || sp.w, h: c.h || sp.h };
    }
    if (c.type === 2) {
      const w = sp.st && !overridden && sp.w > 0 ? sp.w : c.w;
      const h = sp.st && !overridden && sp.h > 0 ? sp.h : c.h;
      return { x: sp.x - w / 2, y: sp.y - h / 2, w, h };
    }
    if (c.type === 10) {
      return { x: sp.x - sp.w / 2, y: sp.y - sp.h / 2, w: sp.w, h: sp.h };
    }
    return { x: sp.x, y: sp.y, w: Math.max(sp.w, 12), h: Math.max(sp.h, 12) };
  }

  _hitTest(sx, sy) {
    const fr = this.getFrameData(this.currentFrame);
    // Director checks from highest sprite channel to lowest
    for (let i = fr.sp.length - 1; i >= 0; i--) {
      const sp = fr.sp[i];
      if (this.spriteVisible[sp.ch] === false) continue;
      if (this.horsePuzzle.active && sp.m >= 383 && sp.m <= 397) continue;
      // Only treat sprites with behaviors/cast scripts or buttons as interactive targets
      // (so non-interactive background text/images don't block underlying clickable targets unless opaque)
      const effMem = this.spriteOverrides[sp.ch]?.member || sp.m;
      const hasScript = (sp.beh && sp.beh.length > 0) || !!SCRIPTS[effMem];
      if (!hasScript) continue;
      const r = this._spriteRect(sp);
      if (r && sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return sp;
      }
    }
    return null;
  }

  _stageCoords(e) {
    const rect = this.canvas.getBoundingClientRect();
    return {
      x: ((e.clientX - rect.left) / rect.width) * 640,
      y: ((e.clientY - rect.top) / rect.height) * 480
    };
  }

  _bindEvents() {
    this.canvas.addEventListener("pointermove", (e) => {
      if (!this.movie) return;
      const { x, y } = this._stageCoords(e);

      // Horse Puzzle dragging
      if (this.horsePuzzle.active && this.horsePuzzle.dragIdx >= 0) {
        const p = this.horsePuzzle.pieces[this.horsePuzzle.dragIdx];
        p.x = Math.max(10, Math.min(630, x - this.horsePuzzle.dragOffX));
        p.y = Math.max(10, Math.min(470, y - this.horsePuzzle.dragOffY));
        this.render();
        return;
      }

      if (this.horsePuzzle.active) {
        const overPiece = this._hitHorsePiece(x, y);
        if (overPiece >= 0) {
          this.canvas.style.cursor = "grab";
          return;
        }
      }

      const hit = this._hitTest(x, y);
      const hitCh = hit ? hit.ch : null;
      const fr = this.getFrameData(this.currentFrame);

      if (hitCh !== this.hoveredCh) {
        if (this.hoveredCh !== null) {
          const prevSp = fr.sp.find((s) => s.ch === this.hoveredCh);
          if (prevSp) this._dispatchSpriteEvent(prevSp, "mouseLeave");
        }
        this.hoveredCh = hitCh;
        if (hit) {
          const handledEnter = this._dispatchSpriteEvent(hit, "mouseEnter");
          // Show pointer hand for any clickable sprite even if it didn't attach change-cursor behavior
          const effMem = this.spriteOverrides[hit.ch]?.member || hit.m;
          const clickable =
            (hit.beh && hit.beh.some((b) => SCRIPTS[b]?.mouseUp || SCRIPTS[b]?.mouseDown)) ||
            SCRIPTS[effMem]?.mouseUp ||
            SCRIPTS[effMem]?.mouseDown;
          if (!handledEnter && clickable) {
            this.setCursor(280);
          }
        } else {
          this.setCursor(0);
        }
        this.render();
      }
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.movie) return;
      this.unlockAudio();
      const { x, y } = this._stageCoords(e);

      // Complete active transition immediately on click so navigation feels snappy
      if (this.transition) {
        this.transition = null;
        this.render();
      }

      if (this.horsePuzzle.active) {
        const idx = this._hitHorsePiece(x, y);
        if (idx >= 0) {
          // Bring dragged piece to front
          const [piece] = this.horsePuzzle.pieces.splice(idx, 1);
          this.horsePuzzle.pieces.push(piece);
          this.horsePuzzle.dragIdx = this.horsePuzzle.pieces.length - 1;
          this.horsePuzzle.dragOffX = x - piece.x;
          this.horsePuzzle.dragOffY = y - piece.y;
          this.canvas.style.cursor = "grabbing";
          this.canvas.setPointerCapture(e.pointerId);
          this.render();
          return;
        }
      }

      const hit = this._hitTest(x, y);
      if (hit) {
        this.pressedCh = hit.ch;
        this._dispatchSpriteEvent(hit, "mouseDown");
        this.render();
      }
    });

    window.addEventListener("pointerup", (e) => {
      if (!this.movie) return;
      if (this.horsePuzzle.active && this.horsePuzzle.dragIdx >= 0) {
        this.horsePuzzle.dragIdx = -1;
        this.canvas.style.cursor = "grab";
        this.render();
        return;
      }

      if (this.pressedCh !== null) {
        const fr = this.getFrameData(this.currentFrame);
        const sp = fr.sp.find((s) => s.ch === this.pressedCh);
        this.pressedCh = null;
        if (sp) {
          this._dispatchSpriteEvent(sp, "mouseUp");
        }
        this.render();
      }
    });

    window.addEventListener("keydown", (e) => {
      if (!this.movie || !this.playing) return;
      if (e.key === "Enter") {
        this._callScript(35, "keyDown", 36);
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        this._callScript(35, "keyDown", 126);
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this._callScript(35, "keyDown", 125);
      } else if (e.key === "ArrowRight") {
        this.goNext();
      } else if (e.key === "ArrowLeft") {
        this.goPrevious();
      } else if (e.key === " ") {
        e.preventDefault();
        this.togglePause();
      }
    });
  }

  _hitHorsePiece(sx, sy) {
    for (let i = this.horsePuzzle.pieces.length - 1; i >= 0; i--) {
      const p = this.horsePuzzle.pieces[i];
      if (
        sx >= p.x - p.rx &&
        sx <= p.x - p.rx + p.w &&
        sy >= p.y - p.ry &&
        sy <= p.y - p.ry + p.h
      ) {
        return i;
      }
    }
    return -1;
  }

  getSectionName(frame) {
    if (frame <= 38) return "The Dot";
    if (frame <= 70) return "The Line";
    if (frame <= 135) return "Semiotics";
    if (frame < 205) return "Gestalt Theory";
    return "Figure / Ground";
  }

  _notifyState() {
    if (this.callbacks.onStateChange) {
      this.callbacks.onStateChange({
        frame: this.currentFrame,
        section: this.getSectionName(this.currentFrame),
        paused: this.paused,
        muted: this.muted,
        soundLevel: this.soundLevel,
        track: this.activeSoundSlot ? (this.soundNames[this.activeSoundSlot] || "") : "",
        tempo: this.tempo
      });
    }
  }
}
