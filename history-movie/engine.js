// Faithful Director 6 HTML5 Runtime Engine for historymovie.dcr ("History of Color in Art")
// Executes all 180 Score frames, 74 original 16/32-bit art masterpieces & pigment palettes,
// 152 pre-rendered RTE2 typography blocks, 44 markers, and 90 auto-decompiled Lingo scripts.

export class HistoryEngine {
  constructor(canvas, callbacks) {
    this.canvas = canvas;
    this.ctx = canvas.getContext("2d", { alpha: false });
    this.callbacks = callbacks || {};

    this.movie = null;
    this.images = new Map();
    this.inkCache = new Map();
    this.palette = [];
    this.markerFrames = [];

    // Playback state
    this.currentFrame = 1;
    this.tempo = 15;
    this.playing = false;
    this.lastTick = 0;
    this.frameAccum = 0;

    // Persistent channel visibility (Director `the visible of sprite ch`)
    this.visible = {};
    this.hoveredCh = null;
    this.pressedCh = null;
    this._rafId = null;

    this._bindEvents();
  }

  _initVisibility() {
    this.visible = {};
    // Matches Slot 59 prepareMovie + startMovie:
    // channels 11..97 and 100..102 start hidden; channels 1..10 and 103..114 start visible.
    for (let ch = 11; ch <= 97; ch++) this.visible[ch] = false;
    for (let ch = 100; ch <= 102; ch++) this.visible[ch] = false;
  }

  isChannelVisible(ch) {
    return this.visible[ch] !== false;
  }

  async load(onProgress) {
    const resp = await fetch("data/movie.json?v=1");
    this.movie = await resp.json();
    this.palette = this.movie.palette;
    this.tempo = this.movie.tempo || 15;
    this.markerFrames = (this.movie.markers || []).map((m) => m.frame).sort((a, b) => a - b);

    const imgEntries = [];
    for (const [slotStr, c] of Object.entries(this.movie.cast)) {
      if ((c.type === 1 || c.type === 12) && c.src) {
        imgEntries.push([parseInt(slotStr, 10), c.src]);
      }
    }

    let done = 0;
    const total = imgEntries.length || 1;
    await Promise.all(
      imgEntries.map(([slot, src]) =>
        new Promise((resolve) => {
          const img = new Image();
          img.onload = () => { this.images.set(slot, img); done++; onProgress?.(done / total); resolve(); };
          img.onerror = () => { done++; onProgress?.(done / total); resolve(); };
          img.src = src;
        })
      )
    );

    this._initVisibility();
    // Frame 1 immediately jumps to F150 (Opening screen with Maurice Denis quote)
    this._enterFrame(150);
    this.render();
  }

  start() {
    this.playing = true;
    this.lastTick = performance.now();
    if (!this._rafId) {
      this._rafId = requestAnimationFrame((t) => this._loop(t));
    }
    this._notifyState();
  }

  getFrameData(fnum) {
    return this.movie.frames[Math.max(0, Math.min(this.movie.frames.length - 1, fnum - 1))];
  }

  _currentMarkerIndex() {
    let idx = 0;
    for (let i = 0; i < this.markerFrames.length; i++) {
      if (this.markerFrames[i] <= this.currentFrame) idx = i;
      else break;
    }
    return idx;
  }

  go(fnum) {
    const dest = Math.max(1, Math.min(this.movie.frames.length, fnum));
    this._jumped = true;
    if (dest !== this.currentFrame) {
      this._enterFrame(dest);
    }
  }

  goPrevMarker() {
    const idx = this._currentMarkerIndex();
    if (idx > 0) {
      const target = this.markerFrames[idx - 1];
      // Prevent wandering into blank unfinished trailing frames (<21)
      if (target >= 21) this.go(target);
    }
  }

  goNextMarker() {
    const idx = this._currentMarkerIndex();
    if (idx + 1 < this.markerFrames.length) {
      this.go(this.markerFrames[idx + 1]);
    }
  }

  // Chronological helpers (F150 Opening -> F147 15000 BC -> ... -> F21 1925 AD)
  stepLater() {
    const eras = this.movie?.eras || [];
    const curEra = this.getCurrentEra();
    const i = eras.findIndex((e) => e.frame === curEra.frame);
    if (i >= 0 && i + 1 < eras.length) {
      this.jumpToEra(eras[i + 1].frame);
    }
  }

  stepEarlier() {
    const eras = this.movie?.eras || [];
    const curEra = this.getCurrentEra();
    const i = eras.findIndex((e) => e.frame === curEra.frame);
    if (i > 0) {
      this.jumpToEra(eras[i - 1].frame);
    }
  }

  jumpToEra(frame) {
    for (let ch = 11; ch <= 97; ch++) this.visible[ch] = false;
    this._enterFrame(frame);
    // Execute the marker frame's exitFrame immediately so the artwork appears without a 1-frame flash!
    const fr = this.getFrameData(frame);
    if (fr.script) {
      const fsc = this.movie.scripts[String(fr.script)];
      if (fsc && fsc.exitFrame) {
        this._jumped = false;
        this._execActions(fsc.exitFrame, 0);
        if (!this._jumped && frame < this.movie.frames.length) {
          this._enterFrame(frame + 1);
        }
      }
    }
    this.render();
    this._notifyState();
  }

  _enterFrame(fnum) {
    if (fnum !== this.currentFrame) {
      this.hoveredCh = null;
      this.pressedCh = null;
      this.canvas.style.cursor = "default";
    }
    this.currentFrame = fnum;
    this._notifyState();
    this.render();
  }

  _execActions(actions, spriteCh) {
    if (!actions) return false;
    let ran = false;
    // When hovering one of the 5 bottom timeline dates (ch 3..7), clear any previously visible era first
    // so fast mouse sweeps across the narrow invisible turnoff collars never stack two eras at once.
    if (spriteCh >= 3 && spriteCh <= 7 && actions.some((a) => a.op === "show")) {
      for (let ch = 11; ch <= 95; ch++) this.visible[ch] = false;
    }
    for (const act of actions) {
      ran = true;
      if (act.op === "loop") {
        this.go(this.currentFrame);
      } else if (act.op === "go") {
        this.go(act.to);
      } else if (act.op === "goPrev") {
        this.goPrevMarker();
      } else if (act.op === "goNext") {
        this.goNextMarker();
      } else if (act.op === "show") {
        for (const ch of act.chs) this.visible[ch] = true;
      } else if (act.op === "hide") {
        for (const ch of act.chs) this.visible[ch] = false;
      } else if (act.op === "externalMovie") {
        this.callbacks.onExternalLink?.(
          "Original Course Navigation",
          `In the original Shockwave courseware, this control returned to the parent "${act.movie}" module.`
        );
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
        }
      }
    }
    const csc = this.movie.scripts[String(sp.m)];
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

    const stepMs = 1000 / this.tempo;
    this.frameAccum += dt * 1000;
    if (this.frameAccum >= stepMs) {
      this.frameAccum = Math.min(this.frameAccum - stepMs, stepMs);
      const fr = this.getFrameData(this.currentFrame);

      this._jumped = false;
      if (fr.script) {
        const fsc = this.movie.scripts[String(fr.script)];
        if (fsc && fsc.exitFrame) {
          this._execActions(fsc.exitFrame, 0);
        }
      }
      if (!this._jumped && this.currentFrame < this.movie.frames.length) {
        this._enterFrame(this.currentFrame + 1);
      }
    }

    this.render();
  }

  _spriteAlpha(sp) {
    // Director 6 blend flag (`rec[22] & 0x10`): when set, `b` encodes transparency (255 = 0% invisible!)
    if (sp.bf) {
      if (sp.b === 0) return 1.0;
      return (255 - sp.b) / 255;
    }
    if (sp.ink === 32) {
      if (sp.b === 0) return 1.0;
      return (255 - sp.b) / 255;
    }
    if (sp.b === 0 || sp.b === 255 || sp.b === undefined) return 1.0;
    return (255 - sp.b) / 255;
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
      for (let i = 0; i < d.length; i += 4) {
        if (
          Math.abs(d[i] - bgRgb[0]) <= 5 &&
          Math.abs(d[i + 1] - bgRgb[1]) <= 5 &&
          Math.abs(d[i + 2] - bgRgb[2]) <= 5
        ) {
          d[i + 3] = 0;
        }
      }
    }

    g.putImageData(id, 0, 0);
    this.inkCache.set(key, c);
    return c;
  }

  render() {
    if (!this.movie) return;
    const ctx = this.ctx;
    const fr = this.getFrameData(this.currentFrame);

    ctx.save();
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 640, 480);

    for (const sp of fr.sp) {
      if (!this.isChannelVisible(sp.ch)) continue;
      const c = this.movie.cast[String(sp.m)];
      if (!c) continue;
      const alpha = this._spriteAlpha(sp);
      if (alpha <= 0.004) continue;

      ctx.save();
      ctx.globalAlpha = alpha;
      if (c.type === 1) {
        const src = this._getProcessedBitmap(sp.m, sp.ink, sp.bg);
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
        const img = this.images.get(sp.m);
        if (img) {
          ctx.drawImage(img, Math.round(sp.x), Math.round(sp.y));
        }
      }
      ctx.restore();
    }

    ctx.restore();
  }

  _spriteRect(sp) {
    const c = this.movie.cast[String(sp.m)];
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
      const img = this.images.get(sp.m);
      return { x: sp.x, y: sp.y, w: img ? img.width : c.w, h: img ? img.height : c.h };
    }
    return null;
  }

  _hasAnyScript(sp) {
    if (sp.beh && sp.beh.some((b) => !!this.movie.scripts[String(b)])) return true;
    return !!this.movie.scripts[String(sp.m)];
  }

  _hitTest(sx, sy) {
    const fr = this.getFrameData(this.currentFrame);
    // Prioritize interactive timeline dates & arrows if overlapping edge of invisible turnoff strips
    for (let i = fr.sp.length - 1; i >= 0; i--) {
      const sp = fr.sp[i];
      if (sp.ch >= 103 && sp.ch <= 114) continue;
      if (!this.isChannelVisible(sp.ch)) continue;
      if (!this._hasAnyScript(sp)) continue;
      const r = this._spriteRect(sp);
      if (r && sx >= r.x && sx <= r.x + r.w && sy >= r.y && sy <= r.y + r.h) {
        return sp;
      }
    }
    // Check invisible turnoff strips last
    for (let i = fr.sp.length - 1; i >= 0; i--) {
      const sp = fr.sp[i];
      if (sp.ch < 103 || sp.ch > 114) continue;
      if (!this.isChannelVisible(sp.ch)) continue;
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
      if (!this.movie) return;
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
          }
        }
        if (hit) {
          const isTurnoff = hit.ch >= 103 && hit.ch <= 114;
          this.canvas.style.cursor = isTurnoff ? "default" : "pointer";
          this._jumped = false;
          this._dispatchSprite(hit, "mouseEnter");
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
      if (prevSp && !(prevSp.ch >= 103 && prevSp.ch <= 114)) {
        this._dispatchSprite(prevSp, "mouseLeave");
      }
      this.render();
    });

    this.canvas.addEventListener("pointerdown", (e) => {
      if (!this.movie) return;
      const { x, y } = this._stageCoords(e);
      const hit = this._hitTest(x, y);
      if (hit && !(hit.ch >= 103 && hit.ch <= 114)) {
        this.pressedCh = hit.ch;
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
        // If mouseUp jumped to a marker frame, immediately execute that marker's exitFrame so there's no blank flash!
        if (this._jumped) {
          const nfr = this.getFrameData(this.currentFrame);
          if (nfr.script) {
            const fsc = this.movie.scripts[String(nfr.script)];
            if (fsc && fsc.exitFrame) {
              this._jumped = false;
              this._execActions(fsc.exitFrame, 0);
              if (!this._jumped && this.currentFrame < this.movie.frames.length) {
                this._enterFrame(this.currentFrame + 1);
              }
            }
          }
        }
      }
      this.render();
    });

    window.addEventListener("keydown", (e) => {
      if (!this.movie || !this.playing) return;
      if (e.key === "ArrowRight") {
        e.preventDefault();
        this.stepLater();
      } else if (e.key === "ArrowLeft") {
        e.preventDefault();
        this.stepEarlier();
      } else if (e.key === "Home") {
        e.preventDefault();
        this.jumpToEra(150);
      }
    });
  }

  getCurrentEra() {
    const eras = this.movie?.eras || [];
    if (!eras.length) return { frame: 150, date: "Intro", title: "History of Color in Art" };
    // Find marker at or before currentFrame
    const mk = this.markerFrames[this._currentMarkerIndex()];
    return eras.find((e) => e.frame === mk) || eras[0];
  }

  _notifyState() {
    const era = this.getCurrentEra();
    const eras = this.movie?.eras || [];
    const idx = Math.max(0, eras.findIndex((e) => e.frame === era.frame));
    this.callbacks.onStateChange?.({
      frame: this.currentFrame,
      era,
      eraIndex: idx,
      eraCount: eras.length
    });
  }
}
