// Interactive 35mm SLR Viewfinder Optical Simulations for SLR.dcr
// Implements Aperture Priority (F55), Shutter Speeds (F65), Depth of Field (F75),
// Composition (F85), and Metering (F95) with authentic optical physics.

export const APERTURES = [1.4, 2.0, 2.8, 4.0, 5.6, 8.0, 11, 16, 22];
export const APERTURE_LABELS = ["1.4", "2.0", "2.8", "4.0", "5.6", "8.0", "11", "16", "22"];
export const SHUTTERS = [1 / 1000, 1 / 500, 1 / 250, 1 / 125, 1 / 60, 1 / 30, 1 / 15, 1 / 8, 1 / 4];
export const SHUTTER_LABELS = ["1/1000", "1/500", "1/250", "1/125", "1/60", "1/30", "1/15", "1/8", "1/4"];

export const SECTION_META = {
  55: {
    id: "aperature",
    title: "Aperture Priority",
    hint: "+ / − adjusts f-stop (camera auto-matches shutter) · Click viewfinder to snap"
  },
  65: {
    id: "shutter",
    title: "Shutter Speeds",
    hint: "+ / − adjusts shutter speed · Click viewfinder or Space to capture motion"
  },
  75: {
    id: "depth",
    title: "Depth of Field",
    hint: "+ / − changes f-stop · Click Near / Mid / Far (or viewfinder) to rack focus"
  },
  85: {
    id: "composition",
    title: "Composition",
    hint: "Drag to reframe · + / − cycles guides (Rule of Thirds, Golden Spiral, Diagonals)"
  },
  95: {
    id: "metering",
    title: "Metering",
    hint: "Move cursor to sample scene luminance · + / − or ↑↓/←→ balances exposure EV"
  }
};

const COMP_GUIDES = ["Rule of Thirds", "Golden Spiral", "Diagonals", "Off"];
const COMP_PHOTOS = [
  { key: "kids", slot: 1, label: "Kids" },
  { key: "laura", slot: 17, label: "Portrait" },
  { key: "egg", slot: 18, label: "Egg & Pliers" }
];
const FOCUS_PLANES = [
  { name: "Near", dist: "1.2m", z: 0 },
  { name: "Mid", dist: "3.5m", z: 1 },
  { name: "Far", dist: "∞", z: 2 }
];

export class SLRViewfinderSim {
  constructor() {
    this.apertureIdx = 4; // f/5.6
    this.shutterIdx = 4;  // 1/60

    // Extra generated B&W backdrops
    this.scenes = {
      bokehBg: null,
      streetBg: null
    };

    // Animation & capture state
    this.time = 0;
    this.captureOverlay = null; // { canvas, label, until }
    this.shutterFlash = 0;
    this.mirrorBlackout = 0;

    // Depth of field state (F75)
    this.focusPlane = 1; // 0=Near, 1=Mid, 2=Far

    // Composition state (F85)
    this.guideIdx = 0;
    this.compPhotoIdx = 0;
    this.panX = 0;
    this.panY = 0;
    this.dragging = false;
    this.dragStartX = 0;
    this.dragStartY = 0;
    this.dragOrigPanX = 0;
    this.dragOrigPanY = 0;

    // Metering state (F95)
    this.meterSceneIdx = 0; // 0 = Egg & Pliers, 1 = Kids silhouette
    this.meterMode = "spot"; // "spot" | "center"
    this.meterX = 285;
    this.meterY = 235;
    this.measuredLuma = 0.5; // 0..1

    // Offscreen luminance sampling buffer for Metering
    this.lumaCanvas = document.createElement("canvas");
    this.lumaCanvas.width = 160;
    this.lumaCanvas.height = 120;
    this.lumaCtx = this.lumaCanvas.getContext("2d", { willReadFrequently: true });

    // Offscreen capture buffer for Shutter Speeds freeze/blur snapshot
    this.capCanvas = document.createElement("canvas");
    this.capCanvas.width = 576;
    this.capCanvas.height = 480;
    this.capCtx = this.capCanvas.getContext("2d");

    // Precomputed bokeh lamp positions for Aperture Priority
    this.bokehLights = [
      { x: 68, y: 112, r: 16, b: 0.72 },
      { x: 118, y: 155, r: 11, b: 0.55 },
      { x: 162, y: 95, r: 20, b: 0.68 },
      { x: 432, y: 118, r: 18, b: 0.78 },
      { x: 486, y: 168, r: 14, b: 0.65 },
      { x: 520, y: 102, r: 22, b: 0.62 },
      { x: 398, y: 205, r: 12, b: 0.5 },
      { x: 95, y: 248, r: 15, b: 0.48 },
      { x: 465, y: 270, r: 17, b: 0.52 },
      { x: 515, y: 315, r: 12, b: 0.45 }
    ];

    // Interactive on-viewfinder HUD buttons (rebuilt per frame)
    this.hudButtons = [];
  }

  async loadScenes() {
    const loadImg = (src) =>
      new Promise((resolve) => {
        const img = new Image();
        img.onload = () => resolve(img);
        img.onerror = () => resolve(null);
        img.src = src;
      });
    const [bokehBg, streetBg] = await Promise.all([
      loadImg("assets/scene_bokeh_bg.png"),
      loadImg("assets/scene_street_bg.png")
    ]);
    this.scenes.bokehBg = bokehBg;
    this.scenes.streetBg = streetBg;
  }

  onEnterSection(frame) {
    this.captureOverlay = null;
    this.shutterFlash = 0;
    this.mirrorBlackout = 0;
    this.panX = 0;
    this.panY = 0;
    if (frame === 55) {
      // Aperture priority starts wide open f/2.8 so DoF change is vivid
      this.apertureIdx = 2; // f/2.8
      this.shutterIdx = 6 - this.apertureIdx; // balanced 1/60..1/250
    } else if (frame === 65) {
      // Shutter speed starts at 1/60s
      this.shutterIdx = 4;
      this.apertureIdx = 4;
    } else if (frame === 75) {
      // Depth of field starts at f/2.0 focused on Mid (kids)
      this.apertureIdx = 1;
      this.shutterIdx = 2;
      this.focusPlane = 1;
    } else if (frame === 85) {
      this.apertureIdx = 4;
      this.shutterIdx = 4;
      this.guideIdx = 0;
    } else if (frame === 95) {
      // Metering starts slightly over/under so user can balance the LEDs
      this.apertureIdx = 4;
      this.shutterIdx = 4;
      this.meterX = 285;
      this.meterY = 235;
    }
  }

  update(dt) {
    this.time += dt;
    if (this.shutterFlash > 0) this.shutterFlash = Math.max(0, this.shutterFlash - dt * 5.5);
    if (this.mirrorBlackout > 0) this.mirrorBlackout = Math.max(0, this.mirrorBlackout - dt * 9.0);
    if (this.captureOverlay && performance.now() > this.captureOverlay.until) {
      this.captureOverlay = null;
    }
  }

  // Returns exposure offset in stops (-5..+5) for the 12 green LED meter bars
  getExposureEV(frame) {
    if (frame === 55) {
      // Aperture Priority auto-matches shutter -> balanced 0 EV!
      return 0;
    }
    if (frame === 65) {
      // Shutter Priority auto-matches aperture -> balanced 0 EV!
      return 0;
    }
    if (frame === 75) {
      // Auto-matched DoF preview
      return 0;
    }
    if (frame === 85) {
      return 0;
    }
    // Frame 95: Full manual metering!
    // Base EV from camera settings: smaller apertureIdx = brighter (+), larger shutterIdx = brighter (+)
    // Neutral center at apertureIdx=4 (f/5.6), shutterIdx=4 (1/60) for 0.50 mid-gray luma
    const camStops = (4 - this.apertureIdx) + (this.shutterIdx - 4);
    // Scene brightness shift: bright highlight (0.9) needs -2 stops, dark shadow (0.1) needs +2 stops
    const sceneStops = (this.measuredLuma - 0.45) * 4.5;
    return Math.max(-4.5, Math.min(4.5, camStops + sceneStops));
  }

  getReadouts(frame) {
    return {
      aperture: APERTURE_LABELS[this.apertureIdx],
      shutter: SHUTTER_LABELS[this.shutterIdx]
    };
  }

  stepPlus(frame) {
    this.captureOverlay = null;
    if (frame === 55 || frame === 75) {
      // Open aperture wider (smaller f-number, shallower DoF)
      this.apertureIdx = Math.max(0, this.apertureIdx - 1);
      this.shutterIdx = Math.max(0, Math.min(8, this.apertureIdx)); // auto-match shutter!
    } else if (frame === 65) {
      // Faster shutter speed (freezes motion!)
      this.shutterIdx = Math.max(0, this.shutterIdx - 1);
      this.apertureIdx = Math.max(0, Math.min(8, this.shutterIdx)); // auto-match aperture!
    } else if (frame === 85) {
      // Cycle composition guides forward
      this.guideIdx = (this.guideIdx + 1) % COMP_GUIDES.length;
    } else if (frame === 95) {
      // Brighter exposure (+1 EV)
      if (this.shutterIdx < 8) this.shutterIdx++;
      else if (this.apertureIdx > 0) this.apertureIdx--;
    }
  }

  stepMinus(frame) {
    this.captureOverlay = null;
    if (frame === 55 || frame === 75) {
      // Stop down aperture (larger f-number, deeper DoF)
      this.apertureIdx = Math.min(8, this.apertureIdx + 1);
      this.shutterIdx = Math.max(0, Math.min(8, this.apertureIdx));
    } else if (frame === 65) {
      // Slower shutter speed (more motion blur!)
      this.shutterIdx = Math.min(8, this.shutterIdx + 1);
      this.apertureIdx = Math.max(0, Math.min(8, this.shutterIdx));
    } else if (frame === 85) {
      this.guideIdx = (this.guideIdx + COMP_GUIDES.length - 1) % COMP_GUIDES.length;
    } else if (frame === 95) {
      // Darker exposure (-1 EV)
      if (this.shutterIdx > 0) this.shutterIdx--;
      else if (this.apertureIdx < 8) this.apertureIdx++;
    }
  }

  cycleAperture(frame) {
    this.captureOverlay = null;
    this.apertureIdx = (this.apertureIdx + 1) % APERTURES.length;
    if (frame === 55 || frame === 75) {
      this.shutterIdx = this.apertureIdx;
    }
  }

  cycleShutter(frame) {
    this.captureOverlay = null;
    this.shutterIdx = (this.shutterIdx + 1) % SHUTTERS.length;
    if (frame === 65) {
      this.apertureIdx = this.shutterIdx;
    }
  }

  snapShutter(frame, images) {
    this.mirrorBlackout = 1.0;
    this.shutterFlash = 0.85;

    if (frame === 65) {
      // Capture true multi-subframe motion blur exposure!
      this._renderShutterCapture(this.capCtx, images);
      const sLabel = SHUTTER_LABELS[this.shutterIdx];
      const fLabel = APERTURE_LABELS[this.apertureIdx];
      const desc =
        this.shutterIdx <= 2 ? "Action Frozen Crisp"
        : this.shutterIdx <= 5 ? "Subtle Kinetic Blur"
        : "Long-Exposure Motion Streak";
      this.captureOverlay = {
        canvas: this.capCanvas,
        label: `EXPOSURE CAPTURED · ${sLabel}s · f/${fLabel} · ${desc}`,
        until: performance.now() + 3200
      };
    } else if (frame === 55 || frame === 75 || frame === 85 || frame === 95) {
      const sLabel = SHUTTER_LABELS[this.shutterIdx];
      const fLabel = APERTURE_LABELS[this.apertureIdx];
      let extra = "";
      if (frame === 55) extra = this.apertureIdx <= 2 ? "Shallow Bokeh" : this.apertureIdx <= 5 ? "Balanced DoF" : "Deep Focus";
      else if (frame === 75) extra = `Focus: ${FOCUS_PLANES[this.focusPlane].name} (${FOCUS_PLANES[this.focusPlane].dist})`;
      else if (frame === 85) extra = `Guide: ${COMP_GUIDES[this.guideIdx]}`;
      else if (frame === 95) {
        const ev = this.getExposureEV(95);
        extra = Math.abs(ev) < 0.6 ? "Balanced Exposure (0 EV)" : ev > 0 ? `Overexposed (+${ev.toFixed(1)} EV)` : `Underexposed (${ev.toFixed(1)} EV)`;
      }
      this.captureOverlay = {
        canvas: null,
        label: `SHUTTER RELEASED · f/${fLabel} · ${sLabel}s · ${extra}`,
        until: performance.now() + 2000
      };
    }
  }

  // Handle pointer interaction inside viewfinder area (x < 570)
  hitHudButton(x, y) {
    for (const b of this.hudButtons) {
      if (x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h) return b;
    }
    return null;
  }

  onPointerMove(frame, x, y) {
    if (frame === 85 && this.dragging) {
      this.panX = Math.max(-130, Math.min(130, this.dragOrigPanX + (x - this.dragStartX)));
      this.panY = Math.max(-95, Math.min(95, this.dragOrigPanY + (y - this.dragStartY)));
      return true;
    }
    if (frame === 95 && x >= 8 && x <= 565 && y >= 48 && y <= 440) {
      this.meterX = x;
      this.meterY = y;
      return true;
    }
    return false;
  }

  onPointerDown(frame, x, y, images, onSnap) {
    // Check HUD pill buttons first
    const btn = this.hitHudButton(x, y);
    if (btn) {
      btn.action();
      return true;
    }
    // Dismiss frozen shutter capture on click
    if (this.captureOverlay && this.captureOverlay.canvas) {
      this.captureOverlay = null;
      return true;
    }
    if (frame === 85 && x < 565 && y < 440) {
      this.dragging = true;
      this.dragStartX = x;
      this.dragStartY = y;
      this.dragOrigPanX = this.panX;
      this.dragOrigPanY = this.panY;
      return true;
    }
    if (frame === 75 && x < 565 && y > 55 && y < 440) {
      // Click depth regions in viewfinder to rack focus!
      if (x < 145 || (x > 410 && y > 290)) this.focusPlane = 0; // Near
      else if (x >= 145 && x <= 425 && y > 130) this.focusPlane = 1; // Mid (kids)
      else this.focusPlane = 2; // Far
      return true;
    }
    // Snap shutter on click inside viewfinder
    if (x < 565 && y < 440) {
      this.snapShutter(frame, images);
      onSnap?.();
      return true;
    }
    return false;
  }

  onPointerUp() {
    this.dragging = false;
  }

  // Main render call — draws the live photographic scene inside the viewfinder frame BEFORE the SLR bezel/reticle
  renderScene(ctx, frame, images) {
    ctx.save();
    // Clip to the SLR viewfinder optical glass window (excluding right meter bezel)
    ctx.beginPath();
    ctx.rect(0, 0, 574, 480);
    ctx.clip();

    if (frame === 55) this._renderAperturePriority(ctx, images);
    else if (frame === 65) this._renderShutterSpeeds(ctx, images);
    else if (frame === 75) this._renderDepthOfField(ctx, images);
    else if (frame === 85) this._renderComposition(ctx, images);
    else if (frame === 95) this._renderMetering(ctx, images);

    // Subtle classic 35mm viewfinder ground-glass vignette
    const vig = ctx.createRadialGradient(288, 240, 150, 288, 240, 355);
    vig.addColorStop(0, "rgba(0,0,0,0)");
    vig.addColorStop(1, "rgba(0,0,0,0.42)");
    ctx.fillStyle = vig;
    ctx.fillRect(0, 0, 574, 480);

    // Mirror blackout + shutter flash
    if (this.mirrorBlackout > 0.45) {
      ctx.fillStyle = `rgba(0,0,0,${Math.min(0.92, (this.mirrorBlackout - 0.45) * 1.8)})`;
      ctx.fillRect(0, 0, 574, 480);
    } else if (this.shutterFlash > 0) {
      ctx.fillStyle = `rgba(255,255,255,${this.shutterFlash * 0.45})`;
      ctx.fillRect(0, 0, 574, 480);
    }

    ctx.restore();
  }

  // Drawn AFTER the SLR reticle & bezel so HUD buttons, split-prism, and capture toast sit cleanly on top
  renderOverlayHUD(ctx, frame, images, onSnap) {
    this.hudButtons = [];
    const meta = SECTION_META[frame];
    if (!meta) return;

    ctx.save();

    // Top-left title strip with subtle dark glass backing
    ctx.fillStyle = "rgba(6, 10, 6, 0.72)";
    ctx.fillRect(14, 12, 542, 42);
    ctx.strokeStyle = "rgba(0, 238, 0, 0.25)";
    ctx.lineWidth = 1;
    ctx.strokeRect(14.5, 12.5, 541, 41);

    ctx.font = '700 13px "Arial Narrow", "Futura", -apple-system, sans-serif';
    ctx.fillStyle = "#00ee00";
    ctx.textAlign = "left";
    ctx.textBaseline = "top";
    ctx.fillText(meta.title.toUpperCase(), 24, 17);

    // Right side of header: current optical readout summary
    ctx.textAlign = "right";
    ctx.font = '600 12px "Courier New", monospace';
    ctx.fillStyle = "#99ee99";
    if (frame === 55) {
      const dofPct = Math.round((this.apertureIdx / 8) * 100);
      ctx.fillText(`f/${APERTURE_LABELS[this.apertureIdx]}  ·  Auto ${SHUTTER_LABELS[this.shutterIdx]}s  ·  DoF ${dofPct}%`, 546, 17);
    } else if (frame === 65) {
      ctx.fillText(`${SHUTTER_LABELS[this.shutterIdx]}s  ·  Auto f/${APERTURE_LABELS[this.apertureIdx]}`, 546, 17);
    } else if (frame === 75) {
      const fp = FOCUS_PLANES[this.focusPlane];
      ctx.fillText(`f/${APERTURE_LABELS[this.apertureIdx]}  ·  Focus: ${fp.name} (${fp.dist})`, 546, 17);
    } else if (frame === 85) {
      ctx.fillText(`${COMP_GUIDES[this.guideIdx]}  ·  ${COMP_PHOTOS[this.compPhotoIdx].label}`, 546, 17);
    } else if (frame === 95) {
      const ev = this.getExposureEV(95);
      const evStr = (ev >= 0 ? "+" : "") + ev.toFixed(1) + " EV";
      ctx.fillText(`f/${APERTURE_LABELS[this.apertureIdx]} · ${SHUTTER_LABELS[this.shutterIdx]}s · ${evStr}`, 546, 17);
    }

    ctx.textAlign = "left";
    ctx.font = '11px -apple-system, BlinkMacSystemFont, sans-serif';
    ctx.fillStyle = "rgba(210, 230, 210, 0.78)";
    ctx.fillText(meta.hint, 24, 35);

    // Center Split-Prism indicator for Depth of Field (F75)
    if (frame === 75) {
      // Draw subtle DoF distance bar below reticle
      const bx = 194, by = 408, bw = 200;
      ctx.fillStyle = "rgba(6, 10, 6, 0.78)";
      ctx.beginPath();
      ctx.roundRect(bx - 8, by - 4, bw + 16, 30, 4);
      ctx.fill();
      ctx.strokeStyle = "rgba(0,238,0,0.28)";
      ctx.stroke();

      ctx.font = '10px "Courier New", monospace';
      ctx.fillStyle = "#99cc99";
      ctx.textBaseline = "top";
      ctx.textAlign = "left"; ctx.fillText("1.2m", bx, by - 1);
      ctx.textAlign = "center"; ctx.fillText("3.5m", bx + bw / 2, by - 1);
      ctx.textAlign = "right"; ctx.fillText("∞", bx + bw, by - 1);

      // Sharp DoF range highlight bar cleanly below distance labels
      const center = bx + (this.focusPlane / 2) * bw;
      const spread = 14 + (this.apertureIdx / 8) * 105;
      const left = Math.max(bx, center - spread);
      const right = Math.min(bx + bw, center + spread);
      ctx.fillStyle = "rgba(0, 238, 0, 0.35)";
      ctx.fillRect(left, by + 14, right - left, 5);
      ctx.fillStyle = "#00ee00";
      ctx.fillRect(center - 2, by + 11, 4, 11);
    }

    // Metering spot-meter circle on Frame 95
    if (frame === 95) {
      ctx.save();
      const tx = this.meterMode === "spot" ? this.meterX : 294;
      const ty = this.meterMode === "spot" ? this.meterY : 238;
      const rad = this.meterMode === "spot" ? 18 : 54;
      ctx.strokeStyle = "#00ee00";
      ctx.lineWidth = 1.5;
      ctx.setLineDash([4, 3]);
      ctx.beginPath();
      ctx.arc(tx, ty, rad, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
      ctx.fillStyle = "rgba(6, 12, 6, 0.82)";
      ctx.fillRect(tx - 34, ty + rad + 5, 68, 16);
      ctx.font = '700 10px "Courier New", monospace';
      ctx.fillStyle = "#00ee00";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      const zone = Math.min(10, Math.max(1, Math.round(this.measuredLuma * 9) + 1));
      ctx.fillText(`ZONE ${zone} (${Math.round(this.measuredLuma * 100)}%)`, tx, ty + rad + 13);
      ctx.restore();
    }

    // Capture notification toast
    if (this.captureOverlay) {
      const tw = 450;
      const tx = (574 - tw) / 2;
      const ty = 62;
      ctx.fillStyle = "rgba(4, 12, 4, 0.9)";
      ctx.beginPath();
      ctx.roundRect(tx, ty, tw, 24, 4);
      ctx.fill();
      ctx.strokeStyle = "#00ee00";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.font = '700 11px "Courier New", monospace';
      ctx.fillStyle = "#00ee00";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(this.captureOverlay.label, tx + tw / 2, ty + 12);
    }

    // Bottom interactive HUD pills (sit neatly between speaker icon x=38 and right bezel x=562)
    const addPill = (label, active, action, x) => {
      ctx.font = '600 11px -apple-system, BlinkMacSystemFont, sans-serif';
      const w = Math.ceil(ctx.measureText(label).width) + 18;
      const h = 22;
      const y = 447;
      ctx.beginPath();
      ctx.roundRect(x, y, w, h, 4);
      ctx.fillStyle = active ? "rgba(0, 140, 0, 0.82)" : "rgba(8, 14, 8, 0.82)";
      ctx.fill();
      ctx.strokeStyle = active ? "#00ee00" : "rgba(0, 238, 0, 0.38)";
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = active ? "#ffffff" : "#b8e6b8";
      ctx.textAlign = "center";
      ctx.textBaseline = "middle";
      ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
      this.hudButtons.push({ x, y, w, h, action });
      return x + w + 6;
    };

    let cx = 42;
    if (frame === 55) {
      cx = addPill("f/1.4 Bokeh", this.apertureIdx === 0, () => { this.apertureIdx = 0; this.shutterIdx = 0; }, cx);
      cx = addPill("f/5.6 Mid", this.apertureIdx === 4, () => { this.apertureIdx = 4; this.shutterIdx = 4; }, cx);
      cx = addPill("f/22 Sharp", this.apertureIdx === 8, () => { this.apertureIdx = 8; this.shutterIdx = 8; }, cx);
      addPill("📷 Snap Shutter", false, () => { this.snapShutter(frame, images); onSnap?.(); }, cx);
    } else if (frame === 65) {
      cx = addPill("1/1000 Freeze", this.shutterIdx === 0, () => { this.shutterIdx = 0; this.apertureIdx = 0; this.captureOverlay = null; }, cx);
      cx = addPill("1/60 Pan", this.shutterIdx === 4, () => { this.shutterIdx = 4; this.apertureIdx = 4; this.captureOverlay = null; }, cx);
      cx = addPill("1/4 Blur", this.shutterIdx === 8, () => { this.shutterIdx = 8; this.apertureIdx = 8; this.captureOverlay = null; }, cx);
      addPill(this.captureOverlay ? "↺ Live View" : "📷 Capture Shot", !!this.captureOverlay, () => {
        if (this.captureOverlay) this.captureOverlay = null;
        else { this.snapShutter(frame, images); onSnap?.(); }
      }, cx);
    } else if (frame === 75) {
      cx = addPill("Near (1.2m)", this.focusPlane === 0, () => { this.focusPlane = 0; }, cx);
      cx = addPill("Mid (3.5m)", this.focusPlane === 1, () => { this.focusPlane = 1; }, cx);
      cx = addPill("Far (∞)", this.focusPlane === 2, () => { this.focusPlane = 2; }, cx);
      cx = addPill(this.apertureIdx <= 2 ? "Toggle f/22 Deep" : "Toggle f/1.4 Thin", false, () => {
        this.apertureIdx = this.apertureIdx <= 2 ? 8 : 0;
        this.shutterIdx = this.apertureIdx;
      }, cx);
    } else if (frame === 85) {
      cx = addPill(`Guide: ${COMP_GUIDES[this.guideIdx]}`, true, () => {
        this.guideIdx = (this.guideIdx + 1) % COMP_GUIDES.length;
      }, cx);
      cx = addPill(`Photo: ${COMP_PHOTOS[this.compPhotoIdx].label}`, false, () => {
        this.compPhotoIdx = (this.compPhotoIdx + 1) % COMP_PHOTOS.length;
        this.panX = 0; this.panY = 0;
      }, cx);
      cx = addPill("Reset Crop", false, () => { this.panX = 0; this.panY = 0; }, cx);
      addPill("📷 Snap", false, () => { this.snapShutter(frame, images); onSnap?.(); }, cx);
    } else if (frame === 95) {
      cx = addPill(this.meterSceneIdx === 0 ? "Scene: Egg" : "Scene: Kids", false, () => {
        this.meterSceneIdx = 1 - this.meterSceneIdx;
      }, cx);
      cx = addPill(this.meterMode === "spot" ? "Spot Meter" : "Center-Weighted", true, () => {
        this.meterMode = this.meterMode === "spot" ? "center" : "spot";
      }, cx);
      cx = addPill("Auto 0 EV", false, () => {
        const target = Math.round(4 - (this.measuredLuma - 0.45) * 4.5);
        this.apertureIdx = 4;
        this.shutterIdx = Math.max(0, Math.min(8, target));
      }, cx);
      addPill("📷 Snap", false, () => { this.snapShutter(frame, images); onSnap?.(); }, cx);
    }

    ctx.restore();
  }

  // ==================== 1. APERTURE PRIORITY (F55) ====================
  _renderAperturePriority(ctx, images) {
    // Background optical blur scales inversely with f-stop (f/1.4 = 16px, f/22 = 0px)
    const blurPx = ((8 - this.apertureIdx) / 8) * 16;

    ctx.save();
    if (this.scenes.bokehBg) {
      ctx.filter = blurPx > 0.3 ? `blur(${blurPx.toFixed(1)}px) brightness(0.78)` : "brightness(0.78)";
      ctx.drawImage(this.scenes.bokehBg, -20, -20, 616, 520);
      ctx.filter = "none";
    } else {
      ctx.fillStyle = "#141414";
      ctx.fillRect(0, 0, 574, 480);
    }

    // Optical aperture bokeh discs (grow larger & softer at wide f/1.4, shrink to pinpoints at f/22)
    const bokehScale = Math.pow((8 - this.apertureIdx) / 8, 1.35);
    for (const l of this.bokehLights) {
      const r = 2 + l.r * bokehScale * 1.45;
      const g = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, r);
      const a = l.b * (0.25 + 0.55 * (1 - bokehScale * 0.55));
      g.addColorStop(0, `rgba(255,255,255,${a})`);
      g.addColorStop(0.72, `rgba(235,235,235,${a * 0.78})`);
      g.addColorStop(1, "rgba(255,255,255,0)");
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(l.x, l.y, r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    // Foreground portrait subject: real extracted `laura4` (tack-sharp across all f-stops!)
    const laura = images.get(17);
    if (laura) {
      ctx.save();
      // Screen/lighten blend lets Laura's studio black background merge seamlessly into the moody B&W bokeh scene!
      ctx.globalCompositeOperation = "lighten";
      const dw = 285;
      const dh = Math.round(dw * (laura.height / laura.width));
      ctx.drawImage(laura, Math.round(288 - dw / 2), 480 - dh + 18, dw, dh);
      ctx.restore();
    }
  }

  // ==================== 2. SHUTTER SPEEDS (F65) ====================
  _renderShutterSpeeds(ctx, images) {
    if (this.captureOverlay && this.captureOverlay.canvas) {
      ctx.drawImage(this.captureOverlay.canvas, 0, 0);
      return;
    }

    // Live viewfinder view: stationary sharp B&W street + cyclist riding smoothly across
    this._drawStreetBackdrop(ctx);

    // Subtle live preview trail proportional to shutter speed so user sees effect even before clicking
    const shutterSec = SHUTTERS[this.shutterIdx];
    const previewSamples = this.shutterIdx <= 2 ? 1 : Math.min(7, 1 + (this.shutterIdx - 2));
    for (let s = 0; s < previewSamples; s++) {
      const tOff = -(s / Math.max(1, previewSamples)) * shutterSec * 0.85;
      ctx.save();
      ctx.globalAlpha = previewSamples === 1 ? 1 : (s === 0 ? 0.55 : 0.45 / (previewSamples - 1));
      this._drawCyclist(ctx, this.time + tOff);
      ctx.restore();
    }
  }

  _renderShutterCapture(ctx, images) {
    ctx.save();
    ctx.clearRect(0, 0, 576, 480);
    this._drawStreetBackdrop(ctx);

    // Multi-sample temporal integration across the true shutter interval!
    const shutterSec = SHUTTERS[this.shutterIdx];
    const samples = this.shutterIdx <= 1 ? 1 : Math.min(28, Math.max(4, Math.round(shutterSec * 120)));
    for (let i = 0; i < samples; i++) {
      const frac = samples === 1 ? 0 : (i / (samples - 1) - 0.5);
      const t = this.time + frac * shutterSec * 1.65;
      ctx.save();
      ctx.globalAlpha = samples === 1 ? 1.0 : Math.min(0.85, 1.7 / samples);
      this._drawCyclist(ctx, t);
      ctx.restore();
    }
    ctx.restore();
  }

  _drawStreetBackdrop(ctx) {
    if (this.scenes.streetBg) {
      ctx.drawImage(this.scenes.streetBg, 0, 0, 576, 480);
    } else {
      ctx.fillStyle = "#222222";
      ctx.fillRect(0, 0, 576, 480);
    }
  }

  _drawCyclist(ctx, t) {
    // Cyclist glides continuously left-to-right across the lower road
    const speed = 290; // px/sec
    const period = 760;
    const x = ((t * speed) % period) - 95;
    const y = 398;
    const wheelR = 34;
    const angle = (t * speed) / wheelR;

    ctx.save();
    ctx.translate(x, y);

    // Ground contact shadow
    ctx.fillStyle = "rgba(0, 0, 0, 0.45)";
    ctx.beginPath();
    ctx.ellipse(0, 4, 62, 7, 0, 0, Math.PI * 2);
    ctx.fill();

    // Helper for spoked wheel
    const drawWheel = (wx, wy) => {
      ctx.save();
      ctx.translate(wx, wy);
      // Tire
      ctx.strokeStyle = "#0e0e0e";
      ctx.lineWidth = 4.5;
      ctx.beginPath();
      ctx.arc(0, 0, wheelR, 0, Math.PI * 2);
      ctx.stroke();
      // Rim highlight
      ctx.strokeStyle = "#d8d8d8";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(0, 0, wheelR - 3, 0, Math.PI * 2);
      ctx.stroke();
      // Rotating spokes
      ctx.strokeStyle = "rgba(235, 235, 235, 0.78)";
      ctx.lineWidth = 1;
      for (let i = 0; i < 12; i++) {
        const a = angle + (i * Math.PI) / 6;
        ctx.beginPath();
        ctx.moveTo(0, 0);
        ctx.lineTo(Math.cos(a) * (wheelR - 3), Math.sin(a) * (wheelR - 3));
        ctx.stroke();
      }
      // Hub
      ctx.fillStyle = "#e8e8e8";
      ctx.beginPath();
      ctx.arc(0, 0, 3.5, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    };

    const rearX = -42, frontX = 42, wy = -wheelR;
    drawWheel(rearX, wy);
    drawWheel(frontX, wy);

    // Vintage bicycle frame (high-contrast silver rim-lit silhouette)
    ctx.strokeStyle = "#111111";
    ctx.lineWidth = 4;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.beginPath();
    ctx.moveTo(rearX, wy);
    ctx.lineTo(-4, wy + 2);    // bottom bracket
    ctx.lineTo(26, wy - 40);   // head tube top
    ctx.lineTo(-18, wy - 38);  // seat cluster
    ctx.closePath();
    ctx.moveTo(-4, wy + 2);
    ctx.lineTo(-18, wy - 38);  // seat tube
    ctx.moveTo(frontX, wy);
    ctx.lineTo(25, wy - 44);   // fork
    ctx.lineTo(35, wy - 46);   // handlebar stem
    ctx.stroke();

    // Chrome rim highlight on top tube
    ctx.strokeStyle = "rgba(240, 240, 240, 0.7)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-18, wy - 39);
    ctx.lineTo(26, wy - 41);
    ctx.stroke();

    // Rider silhouette (leaning forward in classic 35mm street style)
    const pedalAngle = angle * 0.7;
    const footX = -4 + Math.cos(pedalAngle) * 13;
    const footY = wy + 2 + Math.sin(pedalAngle) * 13;
    const kneeX = -8 + Math.cos(pedalAngle) * 7;
    const kneeY = wy - 20 + Math.sin(pedalAngle) * 7;

    ctx.fillStyle = "#101010";
    ctx.strokeStyle = "#101010";
    // Back leg
    ctx.lineWidth = 9;
    ctx.beginPath();
    ctx.moveTo(-22, wy - 46);
    ctx.lineTo(kneeX, kneeY);
    ctx.lineTo(footX, footY);
    ctx.stroke();
    // Torso (dark wool coat with crisp rim light)
    ctx.beginPath();
    ctx.moveTo(-26, wy - 44);
    ctx.lineTo(-4, wy - 92);
    ctx.lineTo(14, wy - 86);
    ctx.lineTo(-10, wy - 42);
    ctx.closePath();
    ctx.fill();
    // Arm reaching to handlebars
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(4, wy - 84);
    ctx.lineTo(20, wy - 64);
    ctx.lineTo(34, wy - 46);
    ctx.stroke();
    // Head + vintage cap
    ctx.beginPath();
    ctx.arc(10, wy - 102, 11, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillRect(10, wy - 108, 14, 4);
    // Rim highlight on coat back & cap
    ctx.strokeStyle = "rgba(245, 245, 245, 0.75)";
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(-24, wy - 46);
    ctx.lineTo(-4, wy - 92);
    ctx.stroke();

    ctx.restore();
  }

  // ==================== 3. DEPTH OF FIELD (F75) ====================
  _renderDepthOfField(ctx, images) {
    // Physical blur factor: wide open f/1.4 -> strong separation; stopped down f/22 -> everything crisp!
    const apertureBlurFactor = Math.pow((8 - this.apertureIdx) / 8, 1.25) * 10.5;
    const blurForPlane = (z) => Math.abs(z - this.focusPlane) * apertureBlurFactor;

    // 1. FAR PLANE (z=2): Distant wooded / street lights backdrop
    const farBlur = blurForPlane(2);
    ctx.save();
    if (this.scenes.bokehBg) {
      ctx.filter = farBlur > 0.3 ? `blur(${farBlur.toFixed(1)}px) brightness(0.7)` : "brightness(0.7)";
      ctx.drawImage(this.scenes.bokehBg, -18, -18, 612, 516);
      ctx.filter = "none";
    } else {
      ctx.fillStyle = "#181818";
      ctx.fillRect(0, 0, 574, 480);
    }
    ctx.restore();

    // 2. MID PLANE (z=1): Real extracted `kids` photo walking down sunlit path (soft oval vignette blend!)
    const midBlur = blurForPlane(1);
    const kids = images.get(1);
    if (kids) {
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(288, 248, 134, 156, 0, 0, Math.PI * 2);
      ctx.clip();
      ctx.filter = midBlur > 0.3 ? `blur(${midBlur.toFixed(1)}px)` : "none";
      const kw = 285;
      const kh = Math.round(kw * (kids.height / kids.width));
      ctx.drawImage(kids, Math.round(288 - kw / 2), Math.round(248 - kh / 2), kw, kh);
      ctx.filter = "none";
      ctx.restore();
    }

    // 3. NEAR PLANE (z=0): Close foreground dark branches/post on left + close-up `egg` on lower-right!
    const nearBlur = blurForPlane(0);
    ctx.save();
    ctx.filter = nearBlur > 0.3 ? `blur(${nearBlur.toFixed(1)}px)` : "none";

    // Foreground rustic fence post & leaves on left edge (close 1.2m)
    ctx.fillStyle = "#1a1a1a";
    ctx.strokeStyle = "#888888";
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 480);
    ctx.lineTo(18, 150);
    ctx.lineTo(68, 145);
    ctx.lineTo(84, 480);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    // Wood grain lines
    ctx.strokeStyle = "rgba(180,180,180,0.35)";
    ctx.lineWidth = 1;
    for (let g = 0; g < 5; g++) {
      ctx.beginPath();
      ctx.moveTo(22 + g * 10, 155);
      ctx.lineTo(18 + g * 12, 475);
      ctx.stroke();
    }

    // Foreground close-up `egg` in lower right
    const egg = images.get(18);
    if (egg) {
      ctx.globalCompositeOperation = "lighten";
      ctx.drawImage(egg, 395, 305, 190, 142);
      ctx.globalCompositeOperation = "source-over";
    }
    ctx.filter = "none";
    ctx.restore();
  }

  // ==================== 4. COMPOSITION (F85) ====================
  _renderComposition(ctx, images) {
    ctx.fillStyle = "#080808";
    ctx.fillRect(0, 0, 574, 480);

    const photo = COMP_PHOTOS[this.compPhotoIdx];
    const img = images.get(photo.slot);
    if (img) {
      // Scale photo generously so user can drag & reframe smoothly
      const scale = Math.max(574 / img.width, 480 / img.height) * 1.18;
      const dw = img.width * scale;
      const dh = img.height * scale;
      const dx = (574 - dw) / 2 + this.panX;
      const dy = (480 - dh) / 2 + this.panY;
      ctx.drawImage(img, dx, dy, dw, dh);
    }

    // Draw selected composition guide overlay in crisp phosphor green!
    const guide = COMP_GUIDES[this.guideIdx];
    if (guide === "Off") return;

    ctx.save();
    ctx.strokeStyle = "rgba(0, 238, 0, 0.58)";
    ctx.lineWidth = 1.2;

    if (guide === "Rule of Thirds") {
      const w = 574, h = 480;
      ctx.beginPath();
      ctx.moveTo(w / 3, 0); ctx.lineTo(w / 3, h);
      ctx.moveTo((2 * w) / 3, 0); ctx.lineTo((2 * w) / 3, h);
      ctx.moveTo(0, h / 3); ctx.lineTo(w, h / 3);
      ctx.moveTo(0, (2 * h) / 3); ctx.lineTo(w, (2 * h) / 3);
      ctx.stroke();
      // Power-point intersection rings
      ctx.fillStyle = "rgba(0, 238, 0, 0.85)";
      for (const px of [w / 3, (2 * w) / 3]) {
        for (const py of [h / 3, (2 * h) / 3]) {
          ctx.beginPath();
          ctx.arc(px, py, 5, 0, Math.PI * 2);
          ctx.stroke();
          ctx.beginPath();
          ctx.arc(px, py, 2, 0, Math.PI * 2);
          ctx.fill();
        }
      }
    } else if (guide === "Golden Spiral") {
      // Classic Fibonacci rectangle subdivisions + logarithmic spiral
      const phi = 1.61803398875;
      let x = 24, y = 60, w = 526, h = 325;
      ctx.strokeStyle = "rgba(0, 238, 0, 0.35)";
      ctx.strokeRect(x, y, w, h);
      ctx.strokeStyle = "rgba(0, 238, 0, 0.78)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      // Approximate golden spiral arcs across 6 subdivisions
      let dir = 0;
      for (let i = 0; i < 7; i++) {
        if (dir === 0) {
          const s = h;
          ctx.arc(x + s, y + s, s, Math.PI, Math.PI * 1.5);
          x += s; w -= s;
        } else if (dir === 1) {
          const s = w;
          ctx.arc(x, y + s, s, Math.PI * 1.5, Math.PI * 2);
          y += s; h -= s;
        } else if (dir === 2) {
          const s = h;
          ctx.arc(x + w - s, y, s, 0, Math.PI * 0.5);
          w -= s;
        } else {
          const s = w;
          ctx.arc(x + s, y + h - s, s, Math.PI * 0.5, Math.PI);
          h -= s;
        }
        dir = (dir + 1) % 4;
      }
      ctx.stroke();
    } else if (guide === "Diagonals") {
      ctx.beginPath();
      ctx.moveTo(0, 0); ctx.lineTo(574, 480);
      ctx.moveTo(574, 0); ctx.lineTo(0, 480);
      // Reciprocal golden diagonals
      ctx.strokeStyle = "rgba(0, 238, 0, 0.38)";
      ctx.moveTo(0, 480); ctx.lineTo(360, 0);
      ctx.moveTo(574, 0); ctx.lineTo(214, 480);
      ctx.stroke();
    }
    ctx.restore();
  }

  // ==================== 5. METERING (F95) ====================
  _renderMetering(ctx, images) {
    const slot = this.meterSceneIdx === 0 ? 18 : 1; // Egg & Pliers vs Kids silhouette
    const img = images.get(slot);
    if (!img) return;

    // 1. Draw unadjusted image to lumaCanvas & measure real pixel luminance under spot / center-weighted meter!
    this.lumaCtx.fillStyle = "#000000";
    this.lumaCtx.fillRect(0, 0, 160, 120);
    const scale = Math.max(160 / img.width, 120 / img.height);
    const lw = img.width * scale;
    const lh = img.height * scale;
    this.lumaCtx.drawImage(img, (160 - lw) / 2, (120 - lh) / 2, lw, lh);

    const mx = Math.round(((this.meterMode === "spot" ? this.meterX : 294) / 574) * 160);
    const my = Math.round(((this.meterMode === "spot" ? this.meterY : 238) / 480) * 120);
    const rad = this.meterMode === "spot" ? 5 : 22;
    const sx = Math.max(0, mx - rad);
    const sy = Math.max(0, my - rad);
    const sw = Math.min(160 - sx, rad * 2 + 1);
    const sh = Math.min(120 - sy, rad * 2 + 1);
    if (sw > 0 && sh > 0) {
      const px = this.lumaCtx.getImageData(sx, sy, sw, sh).data;
      let sum = 0;
      for (let i = 0; i < px.length; i += 4) {
        sum += (0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2]) / 255;
      }
      this.measuredLuma = sum / (px.length / 4);
    }

    // 2. Render live scene with real EV exposure brightness!
    const ev = this.getExposureEV(95);
    const brightness = Math.pow(2, ev * 0.45);
    const contrast = 1 + Math.abs(ev) * 0.08;

    ctx.save();
    ctx.fillStyle = "#000000";
    ctx.fillRect(0, 0, 574, 480);
    const dScale = Math.max(574 / img.width, 480 / img.height);
    const dw = img.width * dScale;
    const dh = img.height * dScale;
    ctx.filter = `brightness(${brightness.toFixed(2)}) contrast(${contrast.toFixed(2)})`;
    ctx.drawImage(img, (574 - dw) / 2, (480 - dh) / 2, dw, dh);
    ctx.filter = "none";
    ctx.restore();
  }
}
