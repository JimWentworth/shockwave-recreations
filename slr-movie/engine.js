// Director 8 HTML5 Runtime Engine for SLR.dcr ("Mastering the Light")
// Faithfully recreates cue-point-synced intro, Bezier vectorShapes, XMED text,
// yellow hover + Camera Shutter audio, and 5 interactive 35mm SLR Viewfinder simulations!

import { SLRViewfinderSim, SECTION_META } from "./viewfinder.js?v=2";

export class SLREngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.callbacks = callbacks || {};

    this.movie = null;
    this.images = new Map();
    this.palette = [];
    this.sim = new SLRViewfinderSim();

    // Transition buffers
    this.prevBuf = document.createElement("canvas");
    this.prevBuf.width = 640;
    this.prevBuf.height = 480;
    this.prevCtx = this.prevBuf.getContext("2d", { alpha: false });

    this.currBuf = document.createElement("canvas");
    this.currBuf.width = 640;
    this.currBuf.height = 480;
    this.currCtx = this.currBuf.getContext("2d", { alpha: false });

    // Playback state
    this.currentFrame = 1;
    this.tempo = 15;
    this.playing = false;
    this.paused = false;
    this.lastTick = 0;
    this.frameAccum = 0;
    this.transition = null;

    // Sound / Cue Point sync state (Web Audio API)
    this.audioCtx = null;
    this.audioRaw = new Map();
    this.audioBuffers = new Map();
    this.soundOn = true;
    this.volume = 0.85;
    this.introSource = null;
    this.introGain = null;
    this.introStartTime = 0;
    this.shutterEndTime = 0;

    // Sprite interaction state
    this.hoveredCh = null;
    this.pressedCh = null;
    this.spriteInkOverrides = {};

    this._rafId = null;
    this._bindEvents();
  }

  async load(onProgress) {
    const resp = await fetch("data/movie.json?v=1");
    this.movie = await resp.json();
    this.palette = this.movie.palette;

    const imgEntries = [];
    const sndEntries = [];
    for (const [slotStr, c] of Object.entries(this.movie.cast)) {
      if (c.type === 1 && c.src) imgEntries.push([parseInt(slotStr, 10), c.src]);
      else if (c.type === 6 && c.src) sndEntries.push([parseInt(slotStr, 10), c.src]);
    }

    let done = 0;
    const total = imgEntries.length + sndEntries.length + 1;
    await Promise.all([
      ...imgEntries.map(([slot, src]) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => { this.images.set(slot, img); done++; onProgress?.(done / total); resolve(); };
          img.onerror = () => { done++; onProgress?.(done / total); resolve(); };
          img.src = src;
        })
      ),
      ...sndEntries.map(([slot, src]) =>
        fetch(src)
          .then((r) => r.arrayBuffer())
          .then((buf) => this.audioRaw.set(slot, buf))
          .catch((e) => console.warn("Audio fetch error:", src, e))
          .finally(() => { done++; onProgress?.(done / total); })
      ),
      this.sim.loadScenes().finally(() => { done++; onProgress?.(done / total); })
    ]);

    this._enterFrame(1, false);
    this.render();
  }

  unlockAudio() {
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!this.audioCtx && AC) this.audioCtx = new AC();
      if (this.audioCtx && this.audioCtx.state === "suspended") {
        this.audioCtx.resume().catch(() => {});
      }
    } catch {}
  }

  async _decodeSound(slot) {
    if (this.audioBuffers.has(slot)) return this.audioBuffers.get(slot);
    const raw = this.audioRaw.get(slot);
    if (!raw || !this.audioCtx) return null;
    try {
      const buf = await this.audioCtx.decodeAudioData(raw.slice(0));
      this.audioBuffers.set(slot, buf);
      return buf;
    } catch (e) {
      console.warn("Audio decode failed:", slot, e);
      return null;
    }
  }

  playShutter() {
    this.unlockAudio();
    const dur = this.movie?.cast["10"]?.durationMs || 705;
    this.shutterEndTime = performance.now() + dur;
    if (!this.soundOn || !this.audioCtx) return;
    this._decodeSound(10).then((buf) => {
      if (!buf || !this.soundOn) return;
      if (this.audioCtx.state === "suspended") this.audioCtx.resume().catch(() => {});
      const src = this.audioCtx.createBufferSource();
      src.buffer = buf;
      const g = this.audioCtx.createGain();
      g.gain.setValueAtTime(this.volume, this.audioCtx.currentTime);
      src.connect(g);
      g.connect(this.audioCtx.destination);
      src.start(0);
    });
  }

  startIntroAudio() {
    if (this.introSource) return;
    this.unlockAudio();
    this.introStartTime = performance.now();
    if (!this.audioCtx) return;
    this._decodeSound(15).then((buf) => {
      if (!buf || this.introSource) return;
      if (this.audioCtx.state === "suspended") this.audioCtx.resume().catch(() => {});
      const src = this.audioCtx.createBufferSource();
      src.buffer = buf;
      const g = this.audioCtx.createGain();
      g.gain.setValueAtTime(this.soundOn ? this.volume : 0, this.audioCtx.currentTime);
      src.connect(g);
      g.connect(this.audioCtx.destination);
      src.start(0);
      this.introSource = src;
      this.introGain = g;
      this.introStartTime = performance.now();
      src.onended = () => {
        if (this.introSource === src) {
          this.introSource = null;
          this.introGain = null;
        }
      };
    });
  }

  stopIntroAudio() {
    if (this.introSource) {
      try { this.introSource.stop(); } catch {}
      try { this.introSource.disconnect(); } catch {}
      this.introSource = null;
      this.introGain = null;
    }
  }

  toggleSound() {
    this.unlockAudio();
    this.soundOn = !this.soundOn;
    if (this.introGain && this.audioCtx) {
      this.introGain.gain.setValueAtTime(this.soundOn ? this.volume : 0, this.audioCtx.currentTime);
    }
    this._notifyState();
    this.render();
  }

  start(fromFrame = 1) {
    this.unlockAudio();
    this.playing = true;
    this.paused = false;
    this.lastTick = performance.now();
    this._decodeSound(10);
    this._decodeSound(15);
    this.stopIntroAudio();
    this._enterFrame(fromFrame, false);
    if (!this._rafId) {
      this._rafId = requestAnimationFrame((t) => this._loop(t));
    }
    this._notifyState();
  }

  go(target) {
    let dest = this.currentFrame;
    if (typeof target === "number") dest = target;
    else if (typeof target === "string") {
      const m = this.movie.markers.find((mk) => mk.label.toLowerCase() === target.toLowerCase());
      if (m) dest = m.frame;
    }
    dest = Math.max(1, Math.min(this.movie.frames.length, dest));
    if (dest >= 50) this.stopIntroAudio();
    this._enterFrame(dest, true);
  }

  getFrameData(fnum) {
    return this.movie.frames[Math.max(0, Math.min(this.movie.frames.length - 1, fnum - 1))];
  }

  _enterFrame(fnum, allowTrans) {
    const prev = this.currentFrame;
    const fr = this.getFrameData(fnum);

    let transDef = null;
    if (allowTrans && fr.transition && fnum !== prev) {
      const tc = this.movie.cast[String(fr.transition)];
      if (tc) {
        this.prevCtx.drawImage(this.canvas, 0, 0);
        transDef = { type: tc.transType, dur: Math.max(120, tc.dur || 150), start: performance.now() };
      }
    }

    if (fnum !== prev) {
      this.hoveredCh = null;
      this.pressedCh = null;
      this.spriteInkOverrides = {};
      this.canvas.style.cursor = "default";
      if (fnum >= 55) this.sim.onEnterSection(fnum);
    }

    this.currentFrame = fnum;
    this.shutterEndTime = 0;

    if (fr.sound1 === 10 || fr.sound2 === 10) this.playShutter();
    if (fr.sound1 === 15) this.startIntroAudio();

    if (transDef) {
      this._renderFrameTo(this.currCtx, fr);
      this.transition = transDef;
    } else {
      this.transition = null;
    }

    this._notifyState();
    this.render();
  }

  _loop(now) {
    this._rafId = requestAnimationFrame((t) => this._loop(t));
    if (!this.playing || this.paused) return;

    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

    if (this.currentFrame >= 55) {
      this.sim.update(dt);
    }

    if (this.transition) {
      const p = Math.min(1, (now - this.transition.start) / this.transition.dur);
      this._renderTransition(p);
      if (p >= 1) {
        this.transition = null;
        this.render();
      }
      return;
    }

    const stepMs = 1000 / this.tempo;
    this.frameAccum += dt * 1000;
    if (this.frameAccum >= stepMs) {
      this.frameAccum = Math.min(this.frameAccum - stepMs, stepMs);
      const fr = this.getFrameData(this.currentFrame);

      if (fr.waitSound && now < this.shutterEndTime) {
        this.render();
        return;
      }

      if (fr.waitCue) {
        const cues = this.movie.cast["15"]?.cues || [1590, 1979, 2327];
        const targetMs = cues[fr.waitCue - 1] || 0;
        if (now - this.introStartTime < targetMs) {
          this.render();
          return;
        }
      }

      if (fr.script === 16) {
        this.render();
        return;
      }

      if (this.currentFrame < this.movie.frames.length) {
        this._enterFrame(this.currentFrame + 1, true);
      }
    }

    this.render();
  }

  _renderTransition(p) {
    const ctx = this.ctx;
    ctx.drawImage(this.prevBuf, 0, 0);
    const halfW = Math.floor(320 * p);
    if (halfW > 0) {
      ctx.drawImage(this.currBuf, 320 - halfW, 0, halfW * 2, 480, 320 - halfW, 0, halfW * 2, 480);
    }
  }

  render() {
    if (!this.movie || this.transition) return;
    const fr = this.getFrameData(this.currentFrame);
    this._renderFrameTo(this.ctx, fr);
  }

  _renderFrameTo(ctx, fr) {
    ctx.save();
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 640, 480);

    const isViewfinder = this.currentFrame >= 55;

    // 1. On SLR Viewfinder screens, render the live optical photograph simulation underneath the SLR reticle & bezel!
    if (isViewfinder) {
      this.sim.renderScene(ctx, this.currentFrame, this.images);
      // Pure black camera right-hand housing behind the LED meter bezel
      ctx.fillStyle = "#000000";
      ctx.fillRect(574, 0, 66, 480);
    }

    // 2. Render all authentic SLR.dcr Score sprites (reticle, green LED meter, readouts, back & sound buttons)
    for (const sp of fr.sp) {
      if (isViewfinder && sp.m === 29) {
        // Make original gray viewfinder ground-glass shape a subtle translucent glass tint over our live photo
        ctx.save();
        ctx.globalAlpha = 0.08;
        this._drawSprite(ctx, sp, isViewfinder);
        ctx.restore();
        continue;
      }
      // On Composition (F85), hide diagonal reticle lines when Rule of Thirds or Golden Spiral is active
      if (this.currentFrame === 85 && (sp.m === 46 || sp.m === 47) && this.sim.guideIdx !== 2) {
        continue;
      }
      this._drawSprite(ctx, sp, isViewfinder);
    }

    // 3. Render interactive viewfinder HUD strip, optical readouts & capture toast
    if (isViewfinder) {
      this.sim.renderOverlayHUD(ctx, this.currentFrame, this.images, () => this.playShutter());
    }

    ctx.restore();
  }

  _spriteAlpha(b) {
    if (b === 0 || b === 255 || b === undefined) return 1;
    return (255 - b) / 255;
  }

  _palColor(idx) {
    const rgb = this.palette[idx & 0xff] || [255, 255, 255];
    return `rgb(${rgb[0]},${rgb[1]},${rgb[2]})`;
  }

  _drawSprite(ctx, sp, isViewfinder) {
    let effMem = sp.m;
    if (sp.m === 50 && !this.soundOn) effMem = 56;

    const c = this.movie.cast[String(effMem)];
    if (!c) return;

    let alpha = this._spriteAlpha(sp.b);
    if (alpha <= 0) return;

    // Live 12-segment green LED exposure meter bars driven by optical EV!
    if (isViewfinder && sp.m === 31 && sp.ch >= 8 && sp.ch <= 19) {
      const ev = this.sim.getExposureEV(this.currentFrame); // -4.5 .. +4.5
      const barPos = sp.ch - 8; // 0 (top, +) .. 11 (bottom, -)
      const targetBar = Math.max(0, Math.min(11, 5.5 - ev * 1.45));
      const dist = Math.abs(barPos - targetBar);
      alpha = dist < 0.75 ? 1.0 : dist < 1.65 ? 0.55 : 0.14;
    }

    ctx.save();
    ctx.globalAlpha *= alpha;

    if (c.type === 1) {
      const img = this.images.get(effMem);
      if (img) {
        if (sp.st && sp.w > 0 && sp.h > 0) {
          const sx = sp.w / c.w;
          const sy = sp.h / c.h;
          ctx.drawImage(img, sp.x - c.rx * sx, sp.y - c.ry * sy, sp.w, sp.h);
        } else {
          ctx.drawImage(img, Math.round(sp.x - c.rx), Math.round(sp.y - c.ry));
        }
      }
    } else if (c.type === 15 && c.xtype === "text") {
      const ink = this.spriteInkOverrides[sp.ch] !== undefined ? this.spriteInkOverrides[sp.ch] : sp.ink;
      const color = ink === 38 ? "#eeee33" : c.color;
      ctx.font = `700 ${c.fontSize}px "Arial Narrow", "Futura", "Trebuchet MS", sans-serif`;
      ctx.fillStyle = color;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      if (ink === 38) {
        ctx.shadowColor = "rgba(238, 238, 51, 0.55)";
        ctx.shadowBlur = 10;
      }
      if (sp.m === 32 || sp.m === 33) {
        ctx.font = `700 18px "Arial Narrow", "Futura", sans-serif`;
        ctx.textAlign = "center";
        ctx.textBaseline = "middle";
        const cy = sp.m === 32 ? 286 : 464;
        ctx.fillText(c.text, 616, cy + 0.5);
      } else if (sp.m === 24) {
        this._drawWrappedText(ctx, c.text, sp.x, sp.y, Math.max(sp.w, c.w), c.fontSize * 1.18);
      } else {
        const maxW = Math.max(sp.w, c.w || 200);
        ctx.fillText(c.text, sp.x, sp.y, maxW);
      }
    } else if (c.type === 15 && c.xtype === "vectorShape") {
      this._drawVectorShape(ctx, sp, c);
    } else if (c.type === 8) {
      const col = this._palColor(sp.fg !== undefined ? sp.fg : c.fg);
      if (c.shapeType === 4) {
        ctx.strokeStyle = col;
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
        ctx.fillStyle = col;
        ctx.fillRect(sp.x, sp.y, sp.w, sp.h);
      }
    } else if (c.type === 3) {
      // Live aperture (m36) and shutter speed (m37) green LED readouts
      const readouts = this.sim.getReadouts(this.currentFrame);
      let txt = c.text || "";
      if (isViewfinder) {
        if (sp.m === 36) txt = readouts.aperture;
        if (sp.m === 37) txt = readouts.shutter;
      }
      const run = (c.runs && c.runs[0]) || { size: 14, color: [0, 238, 0] };
      const fsize = txt.length >= 6 ? 12 : run.size;
      ctx.font = `700 ${fsize}px "Courier New", monospace`;
      ctx.fillStyle = `rgb(${run.color[0]},${run.color[1]},${run.color[2]})`;
      ctx.textAlign = "left";
      ctx.textBaseline = "top";
      ctx.shadowColor = "rgba(0, 238, 0, 0.55)";
      ctx.shadowBlur = 4;
      ctx.fillText(txt, sp.m === 37 ? sp.x - 4 : sp.x, sp.y + (txt.length >= 6 ? 2 : 0), 40);
    } else if (c.type === 7) {
      const pressed = this.pressedCh === sp.ch;
      const w = Math.max(sp.w, 38);
      const h = Math.max(sp.h, 21);
      ctx.beginPath();
      ctx.roundRect(sp.x, sp.y, w, h, 4);
      ctx.fillStyle = pressed ? "#007700" : "#182418";
      ctx.fill();
      ctx.strokeStyle = "#00ee00";
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
      ctx.fillStyle = pressed ? "#ffffff" : "#00ee00";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(c.text || "back", sp.x + w / 2, sp.y + h / 2 + 0.5);
    }

    ctx.restore();
  }

  _drawWrappedText(ctx, text, x, y, maxW, lineH) {
    const words = text.split(" ");
    let line = "";
    let cy = y;
    for (let i = 0; i < words.length; i++) {
      const test = line ? line + " " + words[i] : words[i];
      if (ctx.measureText(test).width > maxW + 14 && line) {
        ctx.fillText(line, x, cy);
        line = words[i];
        cy += lineH;
      } else {
        line = test;
      }
    }
    if (line) ctx.fillText(line, x, cy);
  }

  _drawVectorShape(ctx, sp, c) {
    const verts = c.verts;
    if (!verts || verts.length < 2) return;

    const sx = c.w > 0 && sp.w > 0 ? sp.w / c.w : 1;
    const sy = c.h > 0 && sp.h > 0 ? sp.h / c.h : 1;

    ctx.save();
    ctx.translate(sp.x, sp.y);
    ctx.scale(sx, sy);

    ctx.beginPath();
    const n = verts.length;
    ctx.moveTo(verts[0].v[0], verts[0].v[1]);
    for (let i = 0; i < n; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % n];
      const cp1x = a.v[0] + a.h1[0];
      const cp1y = a.v[1] + a.h1[1];
      const cp2x = b.v[0] + b.h2[0];
      const cp2y = b.v[1] + b.h2[1];
      if (a.h1[0] === 0 && a.h1[1] === 0 && b.h2[0] === 0 && b.h2[1] === 0) {
        ctx.lineTo(b.v[0], b.v[1]);
      } else {
        ctx.bezierCurveTo(cp1x, cp1y, cp2x, cp2y, b.v[0], b.v[1]);
      }
    }
    ctx.closePath();

    if (c.filled) {
      const fc = c.fillColor;
      ctx.fillStyle = `rgb(${fc[0]},${fc[1]},${fc[2]})`;
      ctx.fill();
    }
    if (c.strokeWidth > 0) {
      const sc = c.strokeColor;
      ctx.strokeStyle = `rgb(${sc[0]},${sc[1]},${sc[2]})`;
      ctx.lineWidth = c.strokeWidth / Math.max(0.5, Math.min(sx, sy));
      ctx.stroke();
    }

    ctx.restore();
  }

  _spriteRect(sp) {
    const c = this.movie.cast[String(sp.m)];
    if (!c) return null;
    if (c.type === 1) return { x: sp.x - c.rx, y: sp.y - c.ry, w: c.w, h: c.h };
    if (c.type === 15 && c.xtype === "vectorShape") {
      const w = sp.w || c.w;
      const h = sp.h || c.h;
      return { x: sp.x - w / 2, y: sp.y - h / 2, w, h };
    }
    if (c.type === 7) return { x: sp.x, y: sp.y, w: Math.max(sp.w, 38), h: Math.max(sp.h, 21) };
    return { x: sp.x, y: sp.y, w: Math.max(sp.w, c.w || 24), h: Math.max(sp.h, c.h || 24) };
  }

  _isInteractive(sp) {
    if (sp.beh && sp.beh.length > 0) return true;
    if (sp.m === 39 || sp.m === 50) return true;
    if (this.currentFrame >= 55 && (sp.m === 30 || sp.m === 32 || sp.m === 33 || sp.m === 36 || sp.m === 37)) {
      return true;
    }
    return false;
  }

  _hitTest(x, y) {
    const fr = this.getFrameData(this.currentFrame);
    for (let i = fr.sp.length - 1; i >= 0; i--) {
      const sp = fr.sp[i];
      if (!this._isInteractive(sp)) continue;
      const r = this._spriteRect(sp);
      if (r && x >= r.x - 4 && x <= r.x + r.w + 4 && y >= r.y - 4 && y <= r.y + r.h + 4) {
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

      if (this.currentFrame >= 55) {
        if (this.sim.onPointerMove(this.currentFrame, x, y)) {
          this.canvas.style.cursor = this.sim.dragging ? "grabbing" : "crosshair";
          this.render();
          return;
        }
        if (this.sim.hitHudButton(x, y)) {
          this.canvas.style.cursor = "pointer";
          return;
        }
      }

      const hit = this._hitTest(x, y);
      const hitCh = hit ? hit.ch : null;
      if (hitCh !== this.hoveredCh) {
        if (this.hoveredCh !== null) delete this.spriteInkOverrides[this.hoveredCh];
        this.hoveredCh = hitCh;
        if (hit) {
          this.canvas.style.cursor = "pointer";
          if (hit.beh && hit.beh.includes(25)) this.spriteInkOverrides[hit.ch] = 38;
        } else if (this.currentFrame === 85 && x < 565) {
          this.canvas.style.cursor = "grab";
        } else if (this.currentFrame >= 55 && x < 565) {
          this.canvas.style.cursor = "crosshair";
        } else {
          this.canvas.style.cursor = "default";
        }
        this.render();
      } else if (!hit && this.currentFrame >= 55) {
        this.canvas.style.cursor = x < 565 ? (this.currentFrame === 85 ? "grab" : "crosshair") : "default";
      }
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.movie) return;
      this.unlockAudio();
      const { x, y } = this._stageCoords(e);

      // Check Director sprite controls first (sound icon, back button, meter +/-/F/shutter)
      const hit = this._hitTest(x, y);
      if (hit) {
        this.pressedCh = hit.ch;
        if (hit.m === 50 || (hit.beh && hit.beh.includes(51))) {
          this.toggleSound();
          this.pressedCh = null;
          return;
        }
        this.render();
        return;
      }

      // Otherwise delegate to interactive viewfinder simulation (HUD pills, focus rack, drag crop, shutter snap)
      if (this.currentFrame >= 55) {
        if (this.sim.onPointerDown(this.currentFrame, x, y, this.images, () => this.playShutter())) {
          this.render();
        }
      }
    });

    window.addEventListener("pointerup", () => {
      this.sim.onPointerUp();
      if (!this.movie || this.pressedCh === null) return;
      const fr = this.getFrameData(this.currentFrame);
      const sp = fr.sp.find((s) => s.ch === this.pressedCh);
      this.pressedCh = null;
      if (!sp) return;

      if (sp.beh && sp.beh.includes(25)) this.playShutter();
      if (sp.beh) {
        if (sp.beh.includes(38)) this.go("aperature");
        else if (sp.beh.includes(41)) this.go("shutter");
        else if (sp.beh.includes(42)) this.go("depth");
        else if (sp.beh.includes(43)) this.go("composition");
        else if (sp.beh.includes(44)) this.go("metering");
      } else if (sp.m === 39) {
        this.playShutter();
        this.go(50);
      } else if (this.currentFrame >= 55) {
        if (sp.m === 32 || (sp.m === 30 && sp.ch === 6)) {
          this.sim.stepPlus(this.currentFrame);
        } else if (sp.m === 33 || (sp.m === 30 && sp.ch === 5)) {
          this.sim.stepMinus(this.currentFrame);
        } else if (sp.m === 36) {
          this.sim.cycleAperture(this.currentFrame);
        } else if (sp.m === 37) {
          this.sim.cycleShutter(this.currentFrame);
        }
      }
      this.render();
    });

    window.addEventListener("keydown", (e) => {
      if (!this.playing || this.currentFrame < 55) return;
      if (e.key === "ArrowUp") {
        e.preventDefault();
        this.sim.stepPlus(this.currentFrame);
        this.render();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        this.sim.stepMinus(this.currentFrame);
        this.render();
      } else if (e.key === "ArrowRight") {
        e.preventDefault();
        this.sim.cycleShutter(this.currentFrame);
        this.render();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        this.sim.cycleAperture(this.currentFrame);
        this.render();
      } else if (e.key === "Escape") {
        this.go(50);
      } else if (e.key === " ") {
        e.preventDefault();
        this.sim.snapShutter(this.currentFrame, this.images);
        this.playShutter();
        this.render();
      }
    });
  }

  getSectionName(f) {
    if (f < 50) return "Intro";
    if (f === 50) return "Main Menu";
    return SECTION_META[f]?.title || "Viewfinder";
  }

  _notifyState() {
    this.callbacks.onStateChange?.({
      frame: this.currentFrame,
      section: this.getSectionName(this.currentFrame),
      soundOn: this.soundOn
    });
  }
}
