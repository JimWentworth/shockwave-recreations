// Faithful Director 6 HTML5 Runtime Engine for colorado.dcr ("Colorado: Then and Now — Earth Into Artifact")
// Executes all 432 original Score frames, 50 original BITD photos/graphics, 22 pre-rendered RTE2 texts,
// 136 auto-decompiled Lingo scripts, Pixel Dissolve transitions, and Web Audio typewriter/whoosh SFX.

export class ColoradoEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.callbacks = callbacks || {};

    this.movie = null;
    this.images = new Map();
    this.inkCache = new Map();
    this.palette = [];

    // Offscreen buffers for Pixel Dissolve transition (Slot 21)
    this.prevBuf = document.createElement("canvas");
    this.prevBuf.width = 640;
    this.prevBuf.height = 480;
    this.prevCtx = this.prevBuf.getContext("2d", { alpha: false });

    this.currBuf = document.createElement("canvas");
    this.currBuf.width = 640;
    this.currBuf.height = 480;
    this.currCtx = this.currBuf.getContext("2d", { alpha: false });

    this.dissolveOrder = this._makeDissolveOrder(80, 60);

    // Playback state
    this.currentFrame = 1;
    this.tempo = 15;
    this.playing = false;
    this.lastTick = 0;
    this.frameAccum = 0;
    this.transition = null;

    // Runtime sprite overrides (setBlend / setMember from Lingo)
    this.spriteBlend = {};   // ch -> 0..100
    this.spriteMember = {};  // ch -> slot
    this.hoveredCh = null;
    this.pressedCh = null;
    this.showHotspots = false;

    // Web Audio SFX (121: typewriter, 126: whoosh)
    this.audioCtx = null;
    this.audioRaw = new Map();
    this.audioBuffers = new Map();
    this.soundOn = true;
    this.volume = 0.85;
    this.prevSound2 = 0;

    this._rafId = null;
    this._bindEvents();
  }

  _makeDissolveOrder(cols, rows) {
    const n = cols * rows;
    const arr = new Uint16Array(n);
    for (let i = 0; i < n; i++) arr[i] = i;
    let seed = 0x18750427;
    for (let i = n - 1; i > 0; i--) {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      const j = seed % (i + 1);
      const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
    }
    return { cols, rows, order: arr };
  }

  async load(onProgress) {
    const resp = await fetch("data/movie.json?v=1");
    this.movie = await resp.json();
    this.palette = this.movie.palette;
    this.tempo = this.movie.tempo || 15;

    const imgEntries = [];
    const sndEntries = [];
    for (const [slotStr, c] of Object.entries(this.movie.cast)) {
      if ((c.type === 1 || c.type === 12) && c.src) imgEntries.push([parseInt(slotStr, 10), c.src]);
      else if (c.type === 6 && c.src) sndEntries.push([parseInt(slotStr, 10), c.src]);
    }

    let done = 0;
    const total = imgEntries.length + sndEntries.length;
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
      )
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
    } catch {
      return null;
    }
  }

  playSFX(slot) {
    if (!this.soundOn || !this.audioCtx || !slot) return;
    this._decodeSound(slot).then((buf) => {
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

  toggleSound() {
    this.unlockAudio();
    this.soundOn = !this.soundOn;
    this._notifyState();
  }

  toggleHotspots() {
    this.showHotspots = !this.showHotspots;
    this.render();
    this._notifyState();
  }

  start() {
    this.unlockAudio();
    this.playing = true;
    this.lastTick = performance.now();
    this._decodeSound(121);
    this._decodeSound(126);
    if (!this._rafId) {
      this._rafId = requestAnimationFrame((t) => this._loop(t));
    }
    this._notifyState();
  }

  getFrameData(fnum) {
    return this.movie.frames[Math.max(0, Math.min(this.movie.frames.length - 1, fnum - 1))];
  }

  resolveMember(val) {
    if (typeof val === "number") return val;
    if (typeof val === "string") return this.movie.nameToSlot[val.toLowerCase()] || 0;
    return 0;
  }

  go(fnum) {
    const dest = Math.max(1, Math.min(this.movie.frames.length, fnum));
    this._jumped = true;
    if (dest !== this.currentFrame) {
      this._enterFrame(dest, true);
    }
  }

  _enterFrame(fnum, allowTrans) {
    const prev = this.currentFrame;
    const fr = this.getFrameData(fnum);

    let transDef = null;
    if (allowTrans && fr.transition && fnum !== prev) {
      const tc = this.movie.cast[String(fr.transition)];
      if (tc) {
        this.prevCtx.drawImage(this.canvas, 0, 0);
        // Smooth crisp dissolve (~1.15s instead of slow 3.3s so navigation feels responsive while preserving the dissolve!)
        transDef = {
          type: tc.transType,
          dur: Math.min(1150, Math.max(400, tc.dur || 1000)),
          start: performance.now()
        };
      }
    }

    if (fnum !== prev) {
      this.spriteBlend = {};
      this.spriteMember = {};
      this.hoveredCh = null;
      this.pressedCh = null;
      this.canvas.style.cursor = "default";
    }

    this.currentFrame = fnum;

    // Trigger SFX on channel 2 ONLY when sound changes (matching Director continuous-span audio behavior!)
    const s2 = fr.sound2 || 0;
    if (s2 && s2 !== this.prevSound2) {
      this.playSFX(s2);
    }
    this.prevSound2 = s2;

    if (transDef) {
      this._renderFrameTo(this.currCtx, fr);
      this.transition = transDef;
    } else {
      this.transition = null;
    }

    this._notifyState();
    this.render();
  }

  _execActions(actions, spriteCh) {
    if (!actions) return false;
    let ran = false;
    for (const act of actions) {
      ran = true;
      if (act.op === "loop") {
        this.go(this.currentFrame);
      } else if (act.op === "go") {
        this.go(act.to);
      } else if (act.op === "setBlend") {
        const ch = act.ch === "self" ? spriteCh : act.ch;
        this.spriteBlend[ch] = act.val;
      } else if (act.op === "setMember") {
        const ch = act.ch === "self" ? spriteCh : act.ch;
        const m = this.resolveMember(act.val);
        if (m) this.spriteMember[ch] = m;
      } else if (act.op === "netPage") {
        this.callbacks.onExternalLink?.("Quit / Resume", `In the original Shockwave portfolio, this compass button opened "${act.url}".`);
      } else if (act.op === "playMovie") {
        this.callbacks.onExternalLink?.("William Henry Jackson", `In the original Shockwave project, this button launched a companion movie ("${act.movie}.dcr") about photographer William Henry Jackson.`);
      }
    }
    return ran;
  }

  _dispatchSprite(sp, eventName) {
    let handled = false;
    if (sp.beh) {
      for (const bSlot of sp.beh) {
        const sc = this.movie.scripts[String(bSlot)];
        if (sc && sc[eventName]) {
          if (this._execActions(sc[eventName], sp.ch)) handled = true;
          if (this._jumped) return true;
        }
      }
    }
    const effMem = this.spriteMember[sp.ch] || sp.m;
    const csc = this.movie.scripts[String(effMem)];
    if (csc && csc[eventName]) {
      if (this._execActions(csc[eventName], sp.ch)) handled = true;
    }
    return handled;
  }

  _loop(now) {
    this._rafId = requestAnimationFrame((t) => this._loop(t));
    if (!this.playing) return;

    const dt = Math.min(0.1, (now - this.lastTick) / 1000);
    this.lastTick = now;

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

      // Dispatch mouseWithin if hovering a sprite
      if (this.hoveredCh !== null) {
        const hsp = fr.sp.find((s) => s.ch === this.hoveredCh);
        if (hsp) {
          this._jumped = false;
          this._dispatchSprite(hsp, "mouseWithin");
          if (this._jumped) return;
        }
      }

      // Execute frame script exitFrame
      this._jumped = false;
      if (fr.script) {
        const fsc = this.movie.scripts[String(fr.script)];
        if (fsc && fsc.exitFrame) {
          this._execActions(fsc.exitFrame, 0);
        }
      }
      if (!this._jumped) {
        if (this.currentFrame < this.movie.frames.length) {
          this._enterFrame(this.currentFrame + 1, true);
        }
      }
    }

    this.render();
  }

  _renderTransition(p) {
    const ctx = this.ctx;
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

  render() {
    if (!this.movie || this.transition) return;
    this._renderFrameTo(this.ctx, this.getFrameData(this.currentFrame));
  }

  _spriteAlpha(sp) {
    // Explicit Lingo `set the blend of sprite N to 0..100` takes precedence!
    if (this.spriteBlend[sp.ch] !== undefined) {
      return Math.max(0, Math.min(1, this.spriteBlend[sp.ch] / 100));
    }
    const b = sp.b;
    // CRITICAL Director 6 ink rule:
    // For Blend ink (32 / 0x20): b=255 means 0% transparent (invisible until hovered!), b=0 means 100% opaque!
    // For all other inks (0, 7, 36): b=0 or b=255 both mean 100% opaque!
    if (sp.ink === 32) {
      if (b === 0) return 1.0;
      return (255 - b) / 255;
    }
    if (b === 0 || b === 255 || b === undefined) return 1.0;
    return (255 - b) / 255;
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
      // Background Transparent: white (bgColor) becomes transparent
      for (let i = 0; i < d.length; i += 4) {
        if (
          Math.abs(d[i] - bgRgb[0]) <= 4 &&
          Math.abs(d[i + 1] - bgRgb[1]) <= 4 &&
          Math.abs(d[i + 2] - bgRgb[2]) <= 4
        ) {
          d[i + 3] = 0;
        }
      }
    } else if (ink === 7) {
      // Not Ghost on black-keyed MAP compass rose: pure black background becomes transparent
      for (let i = 0; i < d.length; i += 4) {
        if (d[i] <= 6 && d[i + 1] <= 6 && d[i + 2] <= 6) {
          d[i + 3] = 0;
        }
      }
    }

    g.putImageData(id, 0, 0);
    this.inkCache.set(key, c);
    return c;
  }

  _renderFrameTo(ctx, fr) {
    ctx.save();
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 640, 480);

    for (const sp of fr.sp) {
      const effMem = this.spriteMember[sp.ch] || sp.m;
      const c = this.movie.cast[String(effMem)];
      if (!c) continue;

      let alpha = this._spriteAlpha(sp);
      // Optional user toggle to reveal subtle town pins/labels on Frame 1 Colorado Map
      if (this.currentFrame === 1 && this.showHotspots && sp.ch >= 3 && sp.ch <= 9 && alpha < 0.5) {
        alpha = 0.78;
      }
      if (alpha <= 0.004) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (c.type === 1) {
        const src = this._getProcessedBitmap(effMem, sp.ink, sp.bg);
        if (src) {
          if (sp.st && sp.w > 0 && sp.h > 0) {
            const sx = sp.w / c.w;
            const sy = sp.h / c.h;
            ctx.drawImage(src, sp.x - c.rx * sx, sp.y - c.ry * sy, sp.w, sp.h);
          } else {
            ctx.drawImage(src, Math.round(sp.x - c.rx), Math.round(sp.y - c.ry));
          }
        }
      } else if (c.type === 12) {
        const img = this.images.get(effMem);
        if (img) {
          ctx.drawImage(img, Math.round(sp.x), Math.round(sp.y));
        }
      }
      ctx.restore();
    }

    // If Show Hotspots is active on Frame 1, also draw crisp golden location pins on the 7 Colorado towns
    if (this.currentFrame === 1 && this.showHotspots) {
      for (const sp of fr.sp) {
        if (sp.ch >= 3 && sp.ch <= 9) {
          const r = this._spriteRect(sp);
          if (!r) continue;
          ctx.save();
          ctx.strokeStyle = "rgba(255, 204, 0, 0.75)";
          ctx.lineWidth = 1;
          ctx.setLineDash([3, 2]);
          ctx.strokeRect(r.x - 3, r.y - 2, r.w + 6, r.h + 4);
          ctx.restore();
        }
      }
    }

    ctx.restore();
  }

  _spriteRect(sp) {
    const effMem = this.spriteMember[sp.ch] || sp.m;
    const c = this.movie.cast[String(effMem)];
    if (!c) return null;
    if (c.type === 1) {
      if (sp.st && sp.w > 0 && sp.h > 0) {
        const sx = sp.w / c.w;
        const sy = sp.h / c.h;
        return { x: sp.x - c.rx * sx, y: sp.y - c.ry * sy, w: sp.w, h: sp.h };
      }
      return { x: sp.x - c.rx, y: sp.y - c.ry, w: c.w, h: c.h };
    }
    if (c.type === 12) {
      const img = this.images.get(effMem);
      return { x: sp.x, y: sp.y, w: img ? img.width : c.w, h: img ? img.height : c.h };
    }
    return null;
  }

  _hasAnyScript(sp) {
    if (sp.beh && sp.beh.some((b) => !!this.movie.scripts[String(b)])) return true;
    const effMem = this.spriteMember[sp.ch] || sp.m;
    return !!this.movie.scripts[String(effMem)];
  }

  _hitTest(sx, sy) {
    const fr = this.getFrameData(this.currentFrame);
    for (let i = fr.sp.length - 1; i >= 0; i--) {
      const sp = fr.sp[i];
      if (!this._hasAnyScript(sp)) continue;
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
      if (!this.movie || this.transition) return;
      const { x, y } = this._stageCoords(e);
      const hit = this._hitTest(x, y);
      const hitCh = hit ? hit.ch : null;
      const fr = this.getFrameData(this.currentFrame);

      if (hitCh !== this.hoveredCh) {
        const prevCh = this.hoveredCh;
        this.hoveredCh = hitCh;

        if (prevCh !== null) {
          const prevSp = fr.sp.find((s) => s.ch === prevCh);
          if (prevSp) {
            this._jumped = false;
            this._dispatchSprite(prevSp, "mouseLeave");
            if (this._jumped) return;
          }
        }
        if (hit) {
          this.canvas.style.cursor = "pointer";
          this._jumped = false;
          this._dispatchSprite(hit, "mouseEnter");
          if (this._jumped) return;
        } else {
          this.canvas.style.cursor = "default";
        }
        this.render();
      }
    });

    this.canvas.addEventListener("pointerleave", () => {
      if (!this.movie || this.hoveredCh === null) return;
      const prevCh = this.hoveredCh;
      this.hoveredCh = null;
      this.canvas.style.cursor = "default";
      const fr = this.getFrameData(this.currentFrame);
      const prevSp = fr.sp.find((s) => s.ch === prevCh);
      if (prevSp) {
        this._jumped = false;
        this._dispatchSprite(prevSp, "mouseLeave");
      }
      this.render();
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.movie) return;
      this.unlockAudio();
      if (this.transition) {
        this.transition = null;
        this.render();
      }
      const { x, y } = this._stageCoords(e);
      const hit = this._hitTest(x, y);
      if (hit) {
        this.pressedCh = hit.ch;
        this._jumped = false;
        this._dispatchSprite(hit, "mouseDown");
        this.render();
      }
    });

    window.addEventListener("pointerup", () => {
      if (!this.movie || this.pressedCh === null) return;
      const fr = this.getFrameData(this.currentFrame);
      const sp = fr.sp.find((s) => s.ch === this.pressedCh);
      this.pressedCh = null;
      if (sp) {
        this._jumped = false;
        this._dispatchSprite(sp, "mouseUp");
      }
      this.render();
    });

    window.addEventListener("keydown", (e) => {
      if (!this.movie || !this.playing) return;
      if (e.key === "Escape") this.go(1);
    });
  }

  getLocationName(f) {
    if (f === 1) return "Colorado Map";
    if (f >= 2 && f <= 49) return "Idaho Springs";
    if (f >= 50 && f <= 99) return "Golden";
    if (f >= 100 && f <= 150) return "Glenwood Springs";
    if (f >= 151 && f <= 201) return "Georgetown";
    if (f >= 202 && f <= 204) return "Earth Into Artifact";
    if (f >= 205 && f <= 211) return "Then & Now";
    if (f >= 212 && f <= 261) return "Carbondale";
    if (f >= 262 && f <= 311) return "Central City";
    if (f >= 312 && f <= 364) return "Garden of the Gods";
    if (f >= 365 && f <= 374) return "Georgetown · Then & Now";
    if (f >= 375 && f <= 384) return "Idaho Springs · Then & Now";
    if (f >= 385 && f <= 394) return "Golden · Then & Now";
    if (f >= 395 && f <= 404) return "Glenwood Springs · Then & Now";
    if (f >= 405 && f <= 414) return "Carbondale · Then & Now";
    if (f >= 415 && f <= 424) return "Central City · Then & Now";
    return "Garden of the Gods · Then & Now";
  }

  _notifyState() {
    this.callbacks.onStateChange?.({
      frame: this.currentFrame,
      location: this.getLocationName(this.currentFrame),
      soundOn: this.soundOn,
      showHotspots: this.showHotspots
    });
  }
}
