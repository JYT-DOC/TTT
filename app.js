(() => {
  "use strict";

  const TAU = Math.PI * 2;
  const N = 32;
  const SPOKE_COUNT = 10;
  const SUB_COUNT = 4;
  const RIM_EDGE_COUNT = 2;
  const ORBIT_COUNT = 180;
  const PARTICLE_TOTAL = N + N * RIM_EDGE_COUNT + N * SPOKE_COUNT + N * SUB_COUNT + ORBIT_COUNT;
  const TAU_OVER_N = TAU / N;
  const SPRITE_STEPS = 64;
  const SPRITE_SIZE = 64;

  const $ = (selector) => document.querySelector(selector);
  const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);
  const mod = (n, m) => ((n % m) + m) % m;

  function mulberry32(seed) {
    let a = seed >>> 0;
    return function random() {
      a |= 0;
      a = (a + 0x6d2b79f5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function hexToRgb(hex) {
    const value = parseInt(hex.slice(1), 16);
    return [(value >> 16) & 255, (value >> 8) & 255, value & 255];
  }

  function mixRgb(a, b, t) {
    return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
  }

  function rgba(rgb, alpha) {
    return `rgba(${rgb[0].toFixed(1)},${rgb[1].toFixed(1)},${rgb[2].toFixed(1)},${alpha.toFixed(3)})`;
  }

  const WHITE = [255, 249, 238];
  const WARM = [255, 232, 196];

  const PALETTES = {
    prism: {
      label: "虹彩",
      accent: [255, 223, 178],
      colors: [
        "#ffb56b", "#ff9480", "#ff7a91", "#f278ba",
        "#cf7ef5", "#9b87ff", "#718eff", "#53b4ff",
        "#53cff1", "#5be5d0", "#8cebb5", "#c8ef8c",
        "#ffe27e", "#ffc571"
      ]
    },
    ember: {
      label: "余烬",
      accent: [255, 211, 160],
      colors: [
        "#ffd57a", "#ffbb6a", "#ff9f68", "#ff856f",
        "#ff7480", "#ff6f9b", "#f171c4", "#d27ce4",
        "#b784ff", "#ca84f2", "#e782d0", "#ff7eaa",
        "#ff947b", "#ffc47a"
      ]
    },
    tide: {
      label: "潮汐",
      accent: [194, 239, 232],
      colors: [
        "#8af3dc", "#69e8dc", "#56d6e4", "#57c2fb",
        "#5ca7ff", "#6e93ff", "#868bff", "#a38cff",
        "#c09cff", "#b9a3ff", "#9ab0ff", "#7cc7ff",
        "#6bddf3", "#7eeedc"
      ]
    }
  };

  const backCanvas = $("#backdrop");
  const fxCanvas = $("#fx");
  const backCtx = backCanvas.getContext("2d");
  const ctx = fxCanvas.getContext("2d");
  const cursorEl = $("#cursor");
  const coordXEl = $("#coord-x");
  const coordYEl = $("#coord-y");
  const assemblyEl = $("#assembly");
  const liveRegion = $("#live-region");
  const hintEl = $(".hint");
  const hintDesktop = $("#hint-desktop");
  const hintCompact = $("#hint-compact");
  const reduceMotionQuery = window.matchMedia("(prefers-reduced-motion: reduce)");
  let reduceMotion = reduceMotionQuery.matches;

  const S = {
    w: 0,
    h: 0,
    dpr: 1,
    compact: false,
    tiny: false,
    pad: 24,
    baseX: 0,
    baseY: 0,
    baseR: 0,
    targetR: 0,
    R: 0,
    targetX: 0,
    targetY: 0,
    hubX: 0,
    hubY: 0,
    hubVx: 0,
    hubVy: 0,
    ringX: 0,
    ringY: 0,
    ringVx: 0,
    ringVy: 0,
    rot: 0,
    time: 0,
    last: 0,
    elapsed: 0,
    appear: 0,
    pointerSeen: false,
    lastMoveAt: -1e9,
    pointerX: 0,
    pointerY: 0,
    lastPointerX: null,
    lastPointerY: null,
    cursorVisible: false,
    paletteName: "prism",
    curColors: [],
    tgtColors: [],
    curAccent: [255, 223, 178],
    tgtAccent: [255, 223, 178],
    lastSpriteRefresh: 0,
    vertexSeeds: [],
    minorSeeds: [],
    particles: [],
    vertices: [],
    minorEnds: [],
    sparks: [],
    ripples: [],
    corePulse: 0,
    hubFlash: 0,
    coordTimer: 0,
    lastCoordX: -1,
    lastCoordY: -1,
    lastAssembly: -1,
    gather: 0,
    gatherDrive: 0,
    gatherNeeded: 2800,
    completed: false,
    announcedHalf: false,
    ready: false
  };

  const spriteCache = new Map();

  /* ----------------------------------------------------------------------- */
  /*  Backdrop image                                                         */
  /* ----------------------------------------------------------------------- */

  const backdropImage = new Image();
  let backdropLoaded = false;
  backdropImage.decoding = "async";
  backdropImage.onload = () => {
    backdropLoaded = true;
    if (S.ready) drawBackdrop(S.w, S.h, S.dpr);
  };
  backdropImage.src = "assets/nebula.jpg";

  /* ----------------------------------------------------------------------- */
  /*  Layout                                                                 */
  /* ----------------------------------------------------------------------- */

  function setBodyLayoutClasses() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const desktop = w >= 920 || (w >= 640 && h < 560 && w / h > 1.25);
    const compact = !desktop;
    const tiny = compact && h < 520;
    document.body.classList.toggle("is-compact", compact);
    document.body.classList.toggle("is-tiny", tiny);
    S.compact = compact;
    S.tiny = tiny;
  }

  function computeAnchor() {
    const w = window.innerWidth;
    const h = window.innerHeight;
    const pad = clamp(w * 0.0335, 22, 54);
    let x;
    let y;
    let r;

    if (!S.compact) {
      x = w * 0.635;
      y = h * 0.475;
      r = Math.min(h * 0.335, w * 0.222);
      if (h < 640) r = Math.min(r, h * 0.305);
      r = Math.max(72, Math.min(r, y - 76, w - x - 26));
      x = Math.min(x, w - r * 0.72 - 16);
      return { x, y, r, pad };
    }

    const hero = $(".hero-copy");
    const footer = $(".bottombar");
    const heroRect = hero.getBoundingClientRect();
    const footerRect = footer.getBoundingClientRect();
    const heroVisible = getComputedStyle(hero).display !== "none";
    const topClear = heroVisible ? heroRect.bottom + (w < 600 ? 23 : 30) : 76;
    const bottomClear = footerRect.top - (w < 600 ? 18 : 26);
    const availableH = Math.max(120, bottomClear - topClear);
    const prefR = S.tiny
      ? Math.min(w * 0.3, h * 0.28)
      : Math.min(w * (w > 600 ? 0.31 : 0.37), h * 0.205);

    r = Math.max(74, Math.min(prefR, availableH / 2 - 2, 238));
    r = Math.min(r, availableH / 2 - 1);
    const centerY = topClear + availableH / 2;
    const centerX = w * (w > 700 ? 0.56 : 0.5);
    const maxX = w - pad - r - 4;
    const minX = pad + r + 4;
    x = clamp(centerX, Math.min(minX, maxX), Math.max(minX, maxX));
    return { x, y: centerY, r, pad };
  }

  function applyLayout(initial) {
    setBodyLayoutClasses();
    const w = window.innerWidth;
    const h = window.innerHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2);

    S.w = w;
    S.h = h;
    S.dpr = dpr;
    S.gatherNeeded = clamp(w * 2.1, 1400, 3200);

    backCanvas.width = Math.round(w * dpr);
    backCanvas.height = Math.round(h * dpr);
    fxCanvas.width = Math.round(w * dpr);
    fxCanvas.height = Math.round(h * dpr);

    const anchor = computeAnchor();
    S.baseX = anchor.x;
    S.baseY = anchor.y;
    S.baseR = anchor.r;
    S.targetR = anchor.r;

    if (initial || !S.ready) {
      S.targetX = S.hubX = S.ringX = anchor.x;
      S.targetY = S.hubY = S.ringY = anchor.y;
      S.R = anchor.r;
      S.hubVx = S.hubVy = S.ringVx = S.ringVy = 0;
    } else {
      const pointerActive = S.pointerSeen && performance.now() - S.lastMoveAt < 5000;
      if (pointerActive) {
        S.targetX = clamp(S.pointerX, 0, w);
        S.targetY = clamp(S.pointerY, 0, h);
      } else {
        S.targetX = anchor.x;
        S.targetY = anchor.y;
      }
    }

    drawBackdrop(w, h, dpr);
    if (!S.ready) {
      S.hubX = S.targetX;
      S.hubY = S.targetY;
      S.ringX = S.targetX;
      S.ringY = S.targetY;
    }
    updateReadout(true);
  }

  /* ----------------------------------------------------------------------- */
  /*  Backdrop: the supplied nebula, carefully dimmed for legibility         */
  /* ----------------------------------------------------------------------- */

  function drawBackdrop(w, h, dpr) {
    const c = backCtx;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, w, h);

    const fallback = c.createLinearGradient(0, 0, w, h);
    fallback.addColorStop(0, "#040916");
    fallback.addColorStop(0.48, "#0b1a40");
    fallback.addColorStop(1, "#040712");
    c.fillStyle = fallback;
    c.fillRect(0, 0, w, h);

    if (backdropLoaded) {
      const iw = backdropImage.naturalWidth;
      const ih = backdropImage.naturalHeight;
      const scale = Math.max(w / iw, h / ih);
      const dw = iw * scale;
      const dh = ih * scale;
      const dx = (w - dw) * 0.5;
      const dy = (h - dh) * 0.5;

      c.save();
      if ("filter" in c) c.filter = "brightness(0.8) saturate(1.05) contrast(1.04)";
      c.drawImage(backdropImage, dx, dy, dw, dh);
      c.restore();

      // A thin blue veil keeps the image nocturnal and lets the luminous field lead.
      c.fillStyle = "rgba(2, 6, 13, 0.16)";
      c.fillRect(0, 0, w, h);

      if (!S.compact) {
        const left = c.createLinearGradient(0, 0, w * 0.7, 0);
        left.addColorStop(0, "rgba(2, 6, 12, 0.84)");
        left.addColorStop(0.24, "rgba(2, 6, 12, 0.67)");
        left.addColorStop(0.46, "rgba(2, 6, 12, 0.3)");
        left.addColorStop(0.7, "rgba(2, 6, 12, 0)");
        c.fillStyle = left;
        c.fillRect(0, 0, w * 0.72, h);
      } else {
        const top = c.createLinearGradient(0, 0, 0, h * 0.64);
        top.addColorStop(0, "rgba(2, 6, 12, 0.82)");
        top.addColorStop(0.42, "rgba(2, 6, 12, 0.56)");
        top.addColorStop(0.78, "rgba(2, 6, 12, 0.24)");
        top.addColorStop(1, "rgba(2, 6, 12, 0)");
        c.fillStyle = top;
        c.fillRect(0, 0, w, h * 0.66);
      }

      const topBand = c.createLinearGradient(0, 0, 0, Math.max(94, h * 0.14));
      topBand.addColorStop(0, "rgba(2, 5, 10, 0.64)");
      topBand.addColorStop(1, "rgba(2, 5, 10, 0)");
      c.fillStyle = topBand;
      c.fillRect(0, 0, w, Math.max(94, h * 0.14));

      const bottomBand = c.createLinearGradient(0, h * 0.73, 0, h);
      bottomBand.addColorStop(0, "rgba(2, 5, 10, 0)");
      bottomBand.addColorStop(1, "rgba(2, 5, 10, 0.82)");
      c.fillStyle = bottomBand;
      c.fillRect(0, h * 0.73, w, h * 0.27);
    }
  }

  /* ----------------------------------------------------------------------- */
  /*  Colour handling                                                        */
  /* ----------------------------------------------------------------------- */

  function applyPalette(name, immediate) {
    const palette = PALETTES[name] || PALETTES.prism;
    S.paletteName = name in PALETTES ? name : "prism";
    S.tgtColors = palette.colors.map(hexToRgb);
    S.tgtAccent = palette.accent.slice();
    if (immediate || S.curColors.length === 0) {
      S.curColors = S.tgtColors.map((color) => color.slice());
      S.curAccent = S.tgtAccent.slice();
      spriteCache.clear();
    }
    document.querySelectorAll(".palette-btn").forEach((button) => {
      const active = button.dataset.palette === S.paletteName;
      button.classList.toggle("is-active", active);
      button.setAttribute("aria-pressed", active ? "true" : "false");
    });
  }

  function updateColors(dt) {
    const k = 1 - Math.exp(-dt * 3.8);
    const count = Math.min(S.curColors.length, S.tgtColors.length);
    let changed = false;
    for (let i = 0; i < count; i++) {
      const c = S.curColors[i];
      const t = S.tgtColors[i];
      for (let j = 0; j < 3; j++) {
        const next = lerp(c[j], t[j], k);
        if (Math.abs(next - c[j]) > 0.55) changed = true;
        c[j] = next;
      }
    }
    for (let j = 0; j < 3; j++) {
      S.curAccent[j] = lerp(S.curAccent[j], S.tgtAccent[j], k);
    }
    if (changed && S.elapsed - S.lastSpriteRefresh > 0.085) {
      spriteCache.clear();
      S.lastSpriteRefresh = S.elapsed;
    }
  }

  function colorAt(t) {
    const colors = S.curColors;
    const count = colors.length;
    const x = mod(t, 1) * count;
    const i = Math.floor(x) % count;
    const f = smooth(x - Math.floor(x));
    const a = colors[i];
    const b = colors[(i + 1) % count];
    return [lerp(a[0], b[0], f), lerp(a[1], b[1], f), lerp(a[2], b[2], f)];
  }

  /* ----------------------------------------------------------------------- */
  /*  Sprites: tiny cached star and glow textures                            */
  /* ----------------------------------------------------------------------- */

  function getStarSprite(step, flare) {
    const key = (flare ? SPRITE_STEPS : 0) + step;
    let sprite = spriteCache.get(key);
    if (sprite) return sprite;

    const cv = document.createElement("canvas");
    cv.width = SPRITE_SIZE;
    cv.height = SPRITE_SIZE;
    const g = cv.getContext("2d");
    const half = SPRITE_SIZE / 2;
    const rgb = colorAt((step + 0.5) / SPRITE_STEPS);

    const glow = g.createRadialGradient(half, half, 0, half, half, half);
    glow.addColorStop(0, "rgba(255, 252, 246, 1)");
    glow.addColorStop(0.07, rgba(mixRgb(rgb, WHITE, 0.74), 0.98));
    glow.addColorStop(0.21, rgba(mixRgb(rgb, WHITE, 0.14), 0.82));
    glow.addColorStop(0.46, rgba(rgb, 0.23));
    glow.addColorStop(0.78, rgba(rgb, 0.05));
    glow.addColorStop(1, rgba(rgb, 0));
    g.fillStyle = glow;
    g.fillRect(0, 0, SPRITE_SIZE, SPRITE_SIZE);

    if (flare) {
      g.save();
      g.translate(half, half);
      g.globalCompositeOperation = "lighter";
      const beam = (angle, length, thickness, strength) => {
        g.save();
        g.rotate(angle);
        const beamGradient = g.createLinearGradient(-length, 0, length, 0);
        beamGradient.addColorStop(0, rgba(rgb, 0));
        beamGradient.addColorStop(0.22, rgba(rgb, 0));
        beamGradient.addColorStop(0.4, rgba(rgb, 0.24 * strength));
        beamGradient.addColorStop(0.5, rgba(mixRgb(rgb, WHITE, 0.72), 0.95 * strength));
        beamGradient.addColorStop(0.6, rgba(rgb, 0.24 * strength));
        beamGradient.addColorStop(0.78, rgba(rgb, 0));
        beamGradient.addColorStop(1, rgba(rgb, 0));
        g.fillStyle = beamGradient;
        g.fillRect(-length, -thickness / 2, length * 2, thickness);
        g.restore();
      };
      beam(0, half, 1.35, 0.95);
      beam(Math.PI / 2, half, 1.35, 0.95);
      beam(Math.PI / 4, half * 0.58, 0.75, 0.46);
      beam(-Math.PI / 4, half * 0.58, 0.75, 0.46);
      g.restore();
    }

    spriteCache.set(key, cv);
    return cv;
  }

  /* ----------------------------------------------------------------------- */
  /*  Scene seeds                                                            */
  /* ----------------------------------------------------------------------- */

  function gaussian(rand) {
    let u = 0;
    let v = 0;
    while (u === 0) u = rand();
    v = rand();
    return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v);
  }

  function seedScene() {
    const rand = mulberry32(20261225);

    S.vertexSeeds = [];
    for (let i = 0; i < N; i++) {
      const major = i % 4 === 0 ? 0.62 + rand() * 0.34 : 0;
      S.vertexSeeds.push({
        frac: i / N,
        angleShift: (rand() - 0.5) * 0.11,
        radialShift: (rand() - 0.5) * 0.032 + Math.sin(i * 2.17) * 0.008,
        wobbleAmp: 0.0035 + rand() * 0.007,
        wobbleSpeed: 0.36 + rand() * 0.5,
        wobblePhase: rand() * TAU,
        major,
        brightness: 0.72 + rand() * 0.28,
        flash: 0
      });
    }

    S.minorSeeds = [];
    for (let i = 0; i < N; i++) {
      S.minorSeeds.push({
        slide: 0.38 + rand() * 0.24,
        depth: 0.028 + rand() * 0.036,
        wobbleSpeed: 0.2 + rand() * 0.32,
        wobblePhase: rand() * TAU,
        brightness: 0.46 + rand() * 0.44,
        pulse: rand() * TAU
      });
    }

    S.vertices = [];
    S.minorEnds = [];
    for (let i = 0; i < N; i++) {
      S.vertices.push({ x: 0, y: 0, frac: i / N });
      S.minorEnds.push({ x: 0, y: 0, slide: 0.5 });
    }

    const clusters = [
      [0.17, 0.2, 0.17, 0.14],
      [0.6, 0.26, 0.2, 0.15],
      [0.86, 0.63, 0.13, 0.17],
      [0.35, 0.73, 0.19, 0.15],
      [0.76, 0.84, 0.13, 0.12]
    ];

    function scatterPosition() {
      let ux;
      let uy;
      if (rand() < 0.34) {
        const c = clusters[Math.floor(rand() * clusters.length)];
        ux = c[0] + gaussian(rand) * c[2];
        uy = c[1] + gaussian(rand) * c[3];
      } else {
        ux = rand() * 1.04 - 0.02;
        uy = rand() * 1.04 - 0.02;
      }
      return [clamp(ux, -0.025, 1.025), clamp(uy, -0.025, 1.025)];
    }

    function inProtectedZone(ux, uy) {
      // Bright overlay stars stay clear of copy and navigation so the UI always reads cleanly.
      if (uy < 0.12) return true;
      if (uy > 0.865) return true;
      if (S.compact) {
        if (uy < 0.37) return true;
      } else if (ux < 0.37 && uy > 0.22 && uy < 0.74) {
        return true;
      }
      return false;
    }

    S.particles = [];
    let uid = 0;

    function addParticle(role, index, params, start, duration) {
      let [ux, uy] = scatterPosition();
      const roll = rand();
      let scatterGlow;
      let scatterCore;
      let scatterAlpha;
      let flare = 0;

      if (roll > 0.958) {
        scatterGlow = 9.5 + rand() * 7;
        scatterCore = 1.45 + rand() * 0.95;
        scatterAlpha = 0.82 + rand() * 0.18;
        flare = 0.62 + rand() * 0.42;
      } else if (roll > 0.82) {
        scatterGlow = 5.2 + rand() * 4.2;
        scatterCore = 0.95 + rand() * 0.65;
        scatterAlpha = 0.66 + rand() * 0.28;
        if (rand() > 0.68) flare = 0.28 + rand() * 0.35;
      } else {
        scatterGlow = 3 + rand() * 2.4;
        scatterCore = 0.55 + rand() * 0.48;
        scatterAlpha = 0.42 + rand() * 0.36;
      }
      if (roll > 0.82) {
        for (let attempt = 0; attempt < 10 && inProtectedZone(ux, uy); attempt++) {
          [ux, uy] = scatterPosition();
        }
      }

      duration = clamp(duration, 0.22, 0.36);
      start = clamp(start, 0.03, 1 - duration - 0.004);

      S.particles.push({
        id: uid++,
        role,
        index,
        t: params.t || 0,
        colorFrac: mod(params.colorFrac === undefined ? rand() : params.colorFrac, 1),
        ux,
        uy,
        driftAmp: roll > 0.958 ? 4.5 + rand() * 5.5 : 1.5 + rand() * 4,
        driftSpeed: 0.24 + rand() * 0.62,
        driftPhase: rand() * TAU,
        start,
        dur: duration,
        swirl: (rand() < 0.5 ? -1 : 1) * (0.26 + rand() * 0.8),
        radialBulge: (rand() - 0.5) * 0.34,
        scatterGlow,
        scatterCore,
        scatterAlpha,
        flare,
        finalGlow: params.finalGlow,
        finalCore: params.finalCore,
        finalAlpha: params.finalAlpha,
        finalFlare: params.finalFlare || 0,
        twSpeed: 0.8 + rand() * 1.9,
        twPhase: rand() * TAU,
        angle: rand() * TAU,
        rFactor: 0.1 + Math.sqrt(rand()) * 0.76,
        orbitSpeed: (rand() < 0.5 ? -1 : 1) * (0.035 + rand() * 0.105),
        orbitAspect: 0.94 + rand() * 0.12,
        orbitPhase: rand() * TAU,
        arrived: false
      });
    }

    // Rim corners: these become the 32 vertices of the final polygon.
    for (let i = 0; i < N; i++) {
      const major = S.vertexSeeds[i].major;
      addParticle("rimVertex", i, {
        colorFrac: i / N,
        finalGlow: 5.4 + major * 2.7 + rand() * 0.8,
        finalCore: 1.25 + major * 0.72 + rand() * 0.32,
        finalAlpha: 0.92 + rand() * 0.08,
        finalFlare: major > 0 ? 0.34 + major * 0.35 : 0
      }, 0.5 + rand() * 0.09, 0.3 + rand() * 0.06);
    }

    // Beads that sit directly on the polygon edges.
    for (let i = 0; i < N; i++) {
      for (let k = 0; k < RIM_EDGE_COUNT; k++) {
        const base = k === 0 ? 0.32 : 0.68;
        const t = base + (rand() - 0.5) * 0.04;
        addParticle("rimEdge", i, {
          t,
          colorFrac: (i + t) / N,
          finalGlow: 2.7 + rand() * 0.8,
          finalCore: 0.72 + rand() * 0.3,
          finalAlpha: 0.58 + rand() * 0.25
        }, 0.54 + rand() * 0.07, 0.29 + rand() * 0.05);
      }
    }

    // Particles that settle along the primary spokes.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < SPOKE_COUNT; j++) {
        const t = clamp(0.085 + (j / (SPOKE_COUNT - 1)) * 0.83 + (rand() - 0.5) * 0.035, 0.05, 0.95);
        addParticle("spoke", i, {
          t,
          colorFrac: i / N + (rand() - 0.5) * 0.022,
          finalGlow: 2.6 + rand() * 1.4,
          finalCore: 0.62 + rand() * 0.34,
          finalAlpha: 0.62 + rand() * 0.25
        }, 0.07 + rand() * 0.47, 0.23 + rand() * 0.1);
      }
    }

    // Finer strands between each corner and its neighbour's midpoint.
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < SUB_COUNT; j++) {
        const t = clamp(0.18 + (j / (SUB_COUNT - 1)) * 0.72 + (rand() - 0.5) * 0.07, 0.08, 0.94);
        addParticle("subSpoke", i, {
          t,
          colorFrac: (i + 0.5) / N + (rand() - 0.5) * 0.022,
          finalGlow: 2.2 + rand() * 0.85,
          finalCore: 0.55 + rand() * 0.27,
          finalAlpha: 0.48 + rand() * 0.25
        }, 0.1 + rand() * 0.46, 0.24 + rand() * 0.1);
      }
    }

    // Interior orbit dust: all inside the ring, giving the polygon a living core.
    for (let k = 0; k < ORBIT_COUNT; k++) {
      addParticle("orbit", k, {
        colorFrac: rand(),
        finalGlow: 2.5 + Math.pow(rand(), 1.7) * 4.2,
        finalCore: 0.48 + rand() * 0.4,
        finalAlpha: 0.34 + rand() * 0.27,
        finalFlare: rand() > 0.88 ? 0.12 + rand() * 0.12 : 0
      }, 0.04 + rand() * 0.62, 0.24 + rand() * 0.1);
    }
  }

  function localGather(p) {
    let g = (S.gather - p.start) / p.dur;
    if (g <= 0) return 0;
    if (g >= 1) return 1;
    return g * g * (3 - 2 * g);
  }

  /* ----------------------------------------------------------------------- */
  /*  Geometry                                                               */
  /* ----------------------------------------------------------------------- */

  function computeGeometry() {
    const verts = S.vertices;
    const ends = S.minorEnds;

    for (let i = 0; i < N; i++) {
      const v = S.vertexSeeds[i];
      const frac = v.frac;
      const angle = -Math.PI * 0.5 + S.rot + frac * TAU + v.angleShift * TAU_OVER_N * 0.2;
      const organic =
        1 +
        0.011 * Math.sin(3 * frac * TAU + S.time * 0.21 + 0.8) +
        0.006 * Math.sin(5 * frac * TAU - S.time * 0.17 + 2.2) +
        v.wobbleAmp * Math.sin(S.time * v.wobbleSpeed + v.wobblePhase);
      const r = S.R * (1 + v.radialShift) * organic * (1 + S.corePulse * 0.018);
      verts[i].x = S.ringX + Math.cos(angle) * r;
      verts[i].y = S.ringY + Math.sin(angle) * r;
      verts[i].frac = frac;
    }

    for (let i = 0; i < N; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % N];
      const seed = S.minorSeeds[i];
      const slide = 0.5 + Math.sin(S.time * seed.wobbleSpeed + seed.wobblePhase) * 0.085;
      const depth = seed.depth * (0.82 + 0.18 * Math.sin(S.time * 0.38 + seed.pulse));
      const lx = lerp(a.x, b.x, slide);
      const ly = lerp(a.y, b.y, slide);
      ends[i].x = lx + (S.ringX - lx) * depth;
      ends[i].y = ly + (S.ringY - ly) * depth;
      ends[i].slide = slide;
    }
  }

  /* ----------------------------------------------------------------------- */
  /*  Pulse & completion                                                     */
  /* ----------------------------------------------------------------------- */

  function triggerPulse() {
    if (!S.completed) return;
    S.corePulse = Math.min(1.8, S.corePulse + 1);
    S.hubFlash = 1;
    S.ripples.push({
      x: S.hubX,
      y: S.hubY,
      radius: S.R * 0.1,
      grow: S.R * (0.95 + Math.random() * 0.22),
      alpha: 0.62,
      color: S.curAccent.map((v) => v)
    });
    if (S.ripples.length > 6) S.ripples.shift();

    const sparks = 30;
    for (let i = 0; i < sparks; i++) {
      const angle = (i / sparks) * TAU + (Math.random() - 0.5) * 0.3;
      const speed = S.R * (0.36 + Math.random() * 1.2);
      S.sparks.push({
        x: S.hubX + Math.cos(angle) * Math.random() * 5,
        y: S.hubY + Math.sin(angle) * Math.random() * 5,
        vx: Math.cos(angle) * speed,
        vy: Math.sin(angle) * speed,
        age: 0,
        life: 0.65 + Math.random() * 0.9,
        size: 0.7 + Math.random() * 1.25,
        frac: mod(angle / TAU + 0.5, 1),
        drag: 1.9 + Math.random() * 1.4
      });
    }
    if (S.sparks.length > 220) S.sparks.splice(0, S.sparks.length - 220);
    for (let i = 0; i < N; i++) {
      S.vertexSeeds[i].flash = Math.min(1.6, S.vertexSeeds[i].flash + 0.3 + Math.random() * 0.35);
    }
  }

  function completeGather() {
    if (S.completed) return;
    S.completed = true;
    S.gather = 1;
    S.gatherDrive = 1;
    if (hintEl) hintEl.classList.add("is-complete");
    if (hintDesktop) hintDesktop.textContent = "光环已成 · 移动光标牵引它";
    if (hintCompact) hintCompact.textContent = "光环已成 · 移动光标牵引它";
    liveRegion.textContent = "近圆星环已凝聚完成";
    updateReadout(true);
    triggerPulse();
  }

  /* ----------------------------------------------------------------------- */
  /*  Simulation                                                             */
  /* ----------------------------------------------------------------------- */

  function simulate(dt) {
    const motionScale = reduceMotion ? 0.35 : 1;
    S.time += dt * motionScale;
    S.elapsed += dt;
    S.appear = Math.min(1, S.appear + dt / 1.15);
    S.rot += dt * 0.012 * motionScale;

    // Hub: a soft spring that keeps the pointer's lead without snapping.
    S.hubVx += (S.targetX - S.hubX) * 11 * dt;
    S.hubVy += (S.targetY - S.hubY) * 11 * dt;
    const hubDamp = Math.exp(-6.7 * dt);
    S.hubVx *= hubDamp;
    S.hubVy *= hubDamp;
    S.hubX += S.hubVx * dt;
    S.hubY += S.hubVy * dt;

    // The outer web trails the hub a little; that lag makes the structure feel alive.
    S.ringVx += (S.hubX - S.ringX) * 4.6 * dt;
    S.ringVy += (S.hubY - S.ringY) * 4.6 * dt;
    const ringDamp = Math.exp(-4.1 * dt);
    S.ringVx *= ringDamp;
    S.ringVy *= ringDamp;
    S.ringX += S.ringVx * dt;
    S.ringY += S.ringVy * dt;

    S.R += (S.targetR - S.R) * (1 - Math.exp(-dt * 4.5));

    // Movement charges the gathering drive; the displayed progress eases after it.
    if (S.gather < S.gatherDrive) {
      S.gather += (S.gatherDrive - S.gather) * (1 - Math.exp(-dt * 2.35));
      if (S.gatherDrive >= 1 && S.gather > 0.997) S.gather = 1;
      else if (S.gatherDrive - S.gather < 0.0005) S.gather = S.gatherDrive;
    }

    if (!S.completed && S.gather >= 0.99999) completeGather();
    if (!S.announcedHalf && !S.completed && S.gather >= 0.5) {
      S.announcedHalf = true;
      liveRegion.textContent = "粒子已聚拢过半";
    }

    S.corePulse *= Math.exp(-dt * 2.9);
    S.hubFlash *= Math.exp(-dt * 4.2);
    if (S.corePulse < 0.0005) S.corePulse = 0;

    for (let i = 0; i < N; i++) {
      const v = S.vertexSeeds[i];
      if (v.flash > 0.001) v.flash *= Math.exp(-dt * 2.6);
      else v.flash = 0;
    }

    // Tiny arrival flashes as particles click into their final homes.
    for (const p of S.particles) {
      if (p.arrived) continue;
      if ((S.gather - p.start) / p.dur >= 1) {
        p.arrived = true;
        if (p.role === "rimVertex") {
          S.vertexSeeds[p.index].flash = Math.min(1.2, S.vertexSeeds[p.index].flash + 0.5);
        } else if (p.role === "rimEdge") {
          S.vertexSeeds[p.index].flash = Math.min(1.1, S.vertexSeeds[p.index].flash + 0.13);
        } else if (p.role === "spoke" || p.role === "subSpoke") {
          S.vertexSeeds[p.index].flash = Math.min(1.1, S.vertexSeeds[p.index].flash + 0.08);
        }
      }
    }

    for (let i = S.sparks.length - 1; i >= 0; i--) {
      const s = S.sparks[i];
      s.age += dt;
      if (s.age >= s.life) {
        S.sparks.splice(i, 1);
        continue;
      }
      const drag = Math.exp(-s.drag * dt);
      s.vx *= drag;
      s.vy *= drag;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
    }

    for (let i = S.ripples.length - 1; i >= 0; i--) {
      const ripple = S.ripples[i];
      ripple.radius += ripple.grow * dt;
      ripple.alpha -= dt * 0.8;
      if (ripple.alpha <= 0) S.ripples.splice(i, 1);
    }

    S.coordTimer += dt;
    if (S.coordTimer > 0.08) {
      S.coordTimer = 0;
      updateReadout();
    }
  }

  function updateReadout(force) {
    const x = Math.round(S.hubX);
    const y = Math.round(S.hubY);
    if (force || x !== S.lastCoordX) {
      coordXEl.textContent = String(clamp(x, 0, 9999)).padStart(4, "0");
      S.lastCoordX = x;
    }
    if (force || y !== S.lastCoordY) {
      coordYEl.textContent = String(clamp(y, 0, 9999)).padStart(4, "0");
      S.lastCoordY = y;
    }
    const pct = Math.round(S.gather * 100);
    if (force || pct !== S.lastAssembly) {
      assemblyEl.textContent = String(pct).padStart(2, "0");
      S.lastAssembly = pct;
    }
  }

  /* ----------------------------------------------------------------------- */
  /*  Rendering                                                              */
  /* ----------------------------------------------------------------------- */

  function drawEffect() {
    const c = ctx;
    c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
    c.clearRect(0, 0, S.w, S.h);
    c.lineCap = "round";
    c.lineJoin = "round";

    const appear = easeOutCubic(S.appear);
    computeGeometry();

    drawVeil(c, appear, S.gather);
    c.globalCompositeOperation = "lighter";
    drawAtmosphere(c, appear, S.gather);
    if (S.gather > 0.025) {
      drawSpokes(c, S.vertices, appear, S.gather);
      drawRimLines(c, S.vertices, appear, S.gather);
    }
    drawParticles(c, S.vertices, appear);
    drawHub(c, appear, S.gather);
    drawRipples(c, appear);
    drawSparks(c, appear);
    c.globalAlpha = 1;
    c.globalCompositeOperation = "source-over";
  }

  function drawVeil(c, appear, gather) {
    const presence = smooth(clamp((gather - 0.32) / 0.68, 0, 1));
    if (presence < 0.003) return;
    const alpha = appear * 0.3 * presence;
    const cx = S.ringX;
    const cy = S.ringY;
    const radius = Math.max(S.R * 1.5, 300);
    c.save();
    c.globalCompositeOperation = "source-over";
    const g = c.createRadialGradient(cx, cy, S.R * 0.08, cx, cy, radius);
    g.addColorStop(0, `rgba(2,5,13,${alpha.toFixed(3)})`);
    g.addColorStop(0.56, `rgba(2,5,13,${(alpha * 0.95).toFixed(3)})`);
    g.addColorStop(0.82, `rgba(2,5,13,${(alpha * 0.4).toFixed(3)})`);
    g.addColorStop(1, "rgba(2,5,13,0)");
    c.fillStyle = g;
    c.beginPath();
    c.arc(cx, cy, radius, 0, TAU);
    c.fill();
    c.restore();
  }

  function drawAtmosphere(c, appear, gather) {
    if (gather < 0.01) return;
    const power = Math.pow(gather, 1.35);
    const spread = Math.max(S.R * 2.05, 370);
    const g = c.createRadialGradient(S.hubX, S.hubY, 0, S.hubX, S.hubY, spread);
    const accent = S.curAccent;
    g.addColorStop(0, rgba(mixRgb(accent, [255, 255, 255], 0.25), 0.12 + S.corePulse * 0.055));
    g.addColorStop(0.26, rgba(accent, 0.055 + S.corePulse * 0.025));
    g.addColorStop(0.56, rgba(mixRgb(accent, [94, 142, 255], 0.35), 0.034));
    g.addColorStop(1, "rgba(0,0,0,0)");
    c.save();
    c.globalAlpha = appear * power;
    c.fillStyle = g;
    c.fillRect(S.hubX - spread, S.hubY - spread, spread * 2, spread * 2);
    c.restore();
  }

  function drawSpokes(c, verts, appear, gather) {
    const hubX = S.hubX;
    const hubY = S.hubY;
    const subAlpha = smooth(clamp((gather - 0.26) / 0.58, 0, 1));
    const spokeAlpha = smooth(clamp((gather - 0.14) / 0.56, 0, 1));
    const ends = S.minorEnds;

    if (subAlpha > 0.004) {
      for (let i = 0; i < N; i++) {
        const end = ends[i];
        const seed = S.minorSeeds[i];
        const color = colorAt((i + end.slide) / N);
        const grad = c.createLinearGradient(hubX, hubY, end.x, end.y);
        grad.addColorStop(0, rgba(mixRgb(S.curAccent, color, 0.4), 0.14));
        grad.addColorStop(0.42, rgba(color, 0.21 * seed.brightness));
        grad.addColorStop(1, rgba(mixRgb(color, WHITE, 0.12), 0.4 * seed.brightness));
        c.save();
        c.globalAlpha = appear * subAlpha;
        c.strokeStyle = grad;
        c.lineWidth = 0.58;
        c.beginPath();
        c.moveTo(hubX, hubY);
        c.lineTo(end.x, end.y);
        c.stroke();
        c.restore();
      }
    }

    if (spokeAlpha > 0.004) {
      for (let i = 0; i < N; i++) {
        const v = verts[i];
        const seed = S.vertexSeeds[i];
        const color = colorAt(seed.frac);
        const gx = v.x - hubX;
        const gy = v.y - hubY;
        const len = Math.hypot(gx, gy) || 1;
        const nx = -gy / len;
        const ny = gx / len;
        const end = ends[i];

        c.save();
        c.globalAlpha = appear * spokeAlpha;

        c.fillStyle = rgba(color, 0.048 + S.corePulse * 0.026);
        c.beginPath();
        c.moveTo(hubX, hubY);
        c.lineTo(v.x + nx * 1.7, v.y + ny * 1.7);
        c.lineTo(v.x - nx * 1.7, v.y - ny * 1.7);
        c.closePath();
        c.fill();

        const grad = c.createLinearGradient(hubX, hubY, v.x, v.y);
        grad.addColorStop(0, rgba(mixRgb(S.curAccent, WHITE, 0.4), 0.52));
        grad.addColorStop(0.14, rgba(mixRgb(S.curAccent, color, 0.6), 0.28 + seed.major * 0.06));
        grad.addColorStop(0.55, rgba(color, 0.3 + seed.major * 0.08));
        grad.addColorStop(1, rgba(mixRgb(color, WHITE, 0.22), 0.58 + seed.major * 0.12 + seed.flash * 0.18));
        c.strokeStyle = grad;
        c.lineWidth = 0.78 + seed.major * 0.24 + Math.min(0.3, seed.flash * 0.22);
        c.beginPath();
        c.moveTo(hubX, hubY);
        c.lineTo(v.x, v.y);
        c.stroke();

        // The tiny anchor where a secondary strand meets the faceted rim.
        const ec = colorAt(seed.frac + 0.5 / N);
        c.globalAlpha = appear * spokeAlpha * subAlpha;
        c.fillStyle = rgba(ec, 0.14 + 0.08 * seed.brightness);
        c.beginPath();
        c.arc(end.x, end.y, 3.2, 0, TAU);
        c.fill();
        c.fillStyle = rgba(mixRgb(ec, WHITE, 0.45), 0.56 + 0.18 * seed.brightness);
        c.beginPath();
        c.arc(end.x, end.y, 0.86, 0, TAU);
        c.fill();
        c.restore();
      }
    }
  }

  function makeRimPath(c, verts) {
    c.beginPath();
    c.moveTo(verts[0].x, verts[0].y);
    for (let i = 1; i < N; i++) c.lineTo(verts[i].x, verts[i].y);
    c.closePath();
  }

  function rimGradient(c) {
    if (typeof c.createConicGradient !== "function") return null;
    const grad = c.createConicGradient(S.rot - Math.PI * 0.5, S.ringX, S.ringY);
    for (let i = 0; i < N; i++) {
      const color = colorAt(i / N);
      grad.addColorStop(i / N, rgba(mixRgb(color, WHITE, 0.07), 1));
    }
    grad.addColorStop(1, rgba(mixRgb(colorAt(0), WHITE, 0.07), 1));
    return grad;
  }

  function drawRimLines(c, verts, appear, gather) {
    const rimAlpha = smooth(clamp((gather - 0.48) / 0.42, 0, 1));
    if (rimAlpha < 0.004) return;
    const grad = rimGradient(c);
    if (!grad) return;

    c.save();
    c.strokeStyle = grad;
    c.lineJoin = "round";
    c.lineCap = "round";
    makeRimPath(c, verts);
    const base = appear * rimAlpha;

    c.globalAlpha = base * (0.06 + S.corePulse * 0.03);
    c.lineWidth = 19;
    c.stroke();

    c.globalAlpha = base * (0.17 + S.corePulse * 0.06);
    c.lineWidth = 7.5;
    c.stroke();

    c.globalAlpha = base * 0.95;
    c.lineWidth = 1.45 + S.corePulse * 0.45;
    c.stroke();

    c.globalAlpha = base * 0.58;
    c.strokeStyle = "rgba(255, 249, 237, 0.92)";
    c.lineWidth = 0.62;
    c.stroke();

    // A slow aurora passes over the facets; recent hits brighten their edges.
    const sweep = mod(S.time * 0.045, 1);
    for (let i = 0; i < N; i++) {
      const a = verts[i];
      const b = verts[(i + 1) % N];
      const seedA = S.vertexSeeds[i];
      const seedB = S.vertexSeeds[(i + 1) % N];
      const mid = (i + 0.5) / N;
      let d = Math.abs(mid - sweep);
      d = Math.min(d, 1 - d);
      const sweepGlow = Math.max(0, 1 - d / 0.075);
      const pulse = S.corePulse * 0.36 + sweepGlow * 0.6 + (seedA.flash + seedB.flash) * 0.42;
      if (pulse > 0.025) {
        const g = c.createLinearGradient(a.x, a.y, b.x, b.y);
        g.addColorStop(0, rgba(mixRgb(colorAt(seedA.frac), WHITE, 0.5), Math.min(0.92, pulse)));
        g.addColorStop(1, rgba(mixRgb(colorAt(seedB.frac), WHITE, 0.5), Math.min(0.92, pulse)));
        c.strokeStyle = g;
        c.globalAlpha = base;
        c.lineWidth = 1.25 + pulse * 0.9;
        c.beginPath();
        c.moveTo(a.x, a.y);
        c.lineTo(b.x, b.y);
        c.stroke();
      }
    }
    c.restore();
  }

  function drawParticles(c, verts, appear) {
    const hubX = S.hubX;
    const hubY = S.hubY;
    const w = S.w;
    const h = S.h;
    const pi = Math.PI;
    const t = S.time;

    c.save();
    c.globalCompositeOperation = "lighter";

    for (const p of S.particles) {
      const s = localGather(p);

      // Free-floating position: a slow twinkling drift across the whole page.
      const x0 =
        p.ux * w +
        Math.sin(t * p.driftSpeed + p.driftPhase) * p.driftAmp +
        Math.sin(t * p.driftSpeed * 0.61 + p.driftPhase * 1.7) * p.driftAmp * 0.35;
      const y0 =
        p.uy * h +
        Math.cos(t * p.driftSpeed * 0.84 + p.driftPhase * 0.7) * p.driftAmp * 0.9;

      let x = x0;
      let y = y0;

      if (s > 0.0001) {
        let tx = 0;
        let ty = 0;
        switch (p.role) {
          case "rimVertex": {
            const v = verts[p.index];
            tx = v.x;
            ty = v.y;
            break;
          }
          case "rimEdge": {
            const a = verts[p.index];
            const b = verts[(p.index + 1) % N];
            tx = lerp(a.x, b.x, p.t);
            ty = lerp(a.y, b.y, p.t);
            break;
          }
          case "spoke": {
            const v = verts[p.index];
            tx = hubX + (v.x - hubX) * p.t;
            ty = hubY + (v.y - hubY) * p.t;
            break;
          }
          case "subSpoke": {
            const end = S.minorEnds[p.index];
            tx = hubX + (end.x - hubX) * p.t;
            ty = hubY + (end.y - hubY) * p.t;
            break;
          }
          default: {
            const rr = p.rFactor * S.R * (1 + 0.022 * Math.sin(t * 0.7 + p.orbitPhase));
            const angle = p.angle + S.rot * 0.55 + t * p.orbitSpeed;
            tx = S.ringX + Math.cos(angle) * rr * p.orbitAspect;
            ty = S.ringY + Math.sin(angle) * rr / p.orbitAspect;
          }
        }

        if (s >= 0.9999) {
          x = tx;
          y = ty;
        } else {
          // Polar interpolation gives every grain a curved, spiral-like path home.
          const dx0 = x0 - hubX;
          const dy0 = y0 - hubY;
          const r0 = Math.hypot(dx0, dy0) || 0.001;
          const th0 = Math.atan2(dy0, dx0);
          const dx1 = tx - hubX;
          const dy1 = ty - hubY;
          const r1 = Math.hypot(dx1, dy1) || 0.001;
          const th1 = Math.atan2(dy1, dx1);
          let delta = th1 - th0;
          if (delta > pi) delta -= TAU;
          else if (delta < -pi) delta += TAU;
          const theta = th0 + delta * s + p.swirl * Math.sin(pi * s);
          let r = r0 + (r1 - r0) * s + p.radialBulge * S.R * Math.sin(pi * s);
          if (r < 1) r = 1;
          x = hubX + Math.cos(theta) * r;
          y = hubY + Math.sin(theta) * r;
        }
      }

      // Fade / twinkle: brighter and livelier while free, calmer once in formation.
      const tw = lerp(
        0.78 + 0.22 * Math.sin(t * p.twSpeed + p.twPhase),
        0.9 + 0.1 * Math.sin(t * p.twSpeed + p.twPhase),
        s
      );
      const alpha = clamp(lerp(p.scatterAlpha, p.finalAlpha, s) * tw, 0.02, 1);
      let glowR = lerp(p.scatterGlow, p.finalGlow, s);
      if (s > 0 && s < 1) glowR *= 1 + 0.2 * Math.sin(pi * s);
      glowR *= 1 + 0.06 * Math.sin(t * p.twSpeed * 0.7 + p.twPhase * 1.3);
      const coreR = lerp(p.scatterCore, p.finalCore, s) * (0.9 + 0.1 * tw);

      const cfrac = mod(p.colorFrac, 1);
      const color = colorAt(cfrac);
      const step = Math.min(SPRITE_STEPS - 1, Math.floor(cfrac * SPRITE_STEPS));

      c.globalAlpha = appear * alpha;
      c.drawImage(getStarSprite(step, false), x - glowR, y - glowR, glowR * 2, glowR * 2);
      c.fillStyle = rgba(mixRgb(color, WHITE, 0.55), 1);
      c.beginPath();
      c.arc(x, y, Math.max(0.35, coreR), 0, TAU);
      c.fill();

      const flareStrength = lerp(p.flare, p.finalFlare, s);
      if (flareStrength > 0.025) {
        const fr = glowR * 2.55;
        c.globalAlpha = appear * Math.min(1, alpha * flareStrength * 1.25);
        c.drawImage(getStarSprite(step, true), x - fr, y - fr, fr * 2, fr * 2);
      }
    }
    c.restore();
  }

  function drawHub(c, appear, gather) {
    const x = S.hubX;
    const y = S.hubY;
    const accent = S.curAccent;
    const grow = smooth(clamp(gather, 0, 1));
    const pulse = clamp(S.corePulse, 0, 1.6);
    const flare = 1 + pulse * 0.35 + S.hubFlash * 0.14;
    const breathe = Math.sin(S.time * 2.25) * 0.3 * (0.35 + 0.65 * grow);
    const coreR = 1.45 + 2.65 * grow + breathe + pulse * 1.2;
    const haloR = (10 + 30 * grow + pulse * 18) * flare;

    c.save();
    c.globalAlpha = appear;

    let g = c.createRadialGradient(x, y, 0, x, y, haloR);
    g.addColorStop(0, "rgba(255, 247, 231, 0.97)");
    g.addColorStop(0.1, rgba(mixRgb(WARM, accent, 0.35), 0.78 + 0.15 * grow));
    g.addColorStop(0.3, rgba(accent, 0.17 + 0.09 * grow + pulse * 0.06));
    g.addColorStop(0.62, rgba(accent, 0.045 + 0.02 * grow));
    g.addColorStop(1, rgba(accent, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, haloR, 0, TAU);
    c.fill();

    if (pulse > 0.03 && grow > 0.75) {
      c.strokeStyle = rgba(mixRgb(accent, WHITE, 0.35), Math.min(0.6, pulse * 0.42));
      c.lineWidth = 0.75;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * TAU + S.rot * 0.7;
        const r0 = 10 + pulse * 4 + (i % 3) * 2;
        const r1 = r0 + 6 + pulse * 12 + (i % 4) * 2.5;
        c.beginPath();
        c.moveTo(x + Math.cos(a) * r0, y + Math.sin(a) * r0);
        c.lineTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
        c.stroke();
      }
    }

    if (grow > 0.015) {
      c.save();
      c.translate(x, y);
      c.rotate(-0.24 + Math.sin(S.time * 0.17) * 0.08);
      c.strokeStyle = rgba(accent, 0.1 + 0.25 * grow);
      c.lineWidth = 0.65;
      c.setLineDash([1.3, 5.1]);
      c.lineDashOffset = -S.time * 4.5;
      const ox = 6 + 13 * grow + pulse * 5;
      const oy = 3.2 + 7.3 * grow + pulse * 3;
      c.beginPath();
      c.ellipse(0, 0, ox, oy, 0, 0, TAU);
      c.stroke();
      c.setLineDash([]);
      const orbitAngle = S.time * 0.76;
      c.fillStyle = rgba(mixRgb(accent, WHITE, 0.35), 0.35 + 0.55 * grow);
      c.beginPath();
      c.arc(Math.cos(orbitAngle) * ox, Math.sin(orbitAngle) * oy, 0.8 + 0.65 * grow, 0, TAU);
      c.fill();
      c.fillStyle = rgba(accent, 0.2 + 0.25 * grow);
      c.beginPath();
      c.arc(-Math.cos(orbitAngle) * ox, -Math.sin(orbitAngle) * oy, 0.5 + 0.4 * grow, 0, TAU);
      c.fill();
      c.restore();
    }

    g = c.createRadialGradient(x, y, 0, x, y, coreR * 3.2);
    g.addColorStop(0, "rgba(255, 252, 243, 0.98)");
    g.addColorStop(0.28, "rgba(255, 241, 216, 0.85)");
    g.addColorStop(0.55, rgba(mixRgb(accent, WARM, 0.6), 0.38));
    g.addColorStop(1, rgba(accent, 0));
    c.fillStyle = g;
    c.beginPath();
    c.arc(x, y, coreR * 3.2, 0, TAU);
    c.fill();
    c.fillStyle = "rgba(255, 253, 248, 0.98)";
    c.beginPath();
    c.arc(x, y, coreR * 0.56, 0, TAU);
    c.fill();
    c.restore();
  }

  function drawRipples(c, appear) {
    for (const ripple of S.ripples) {
      if (ripple.alpha <= 0) continue;
      const a = Math.max(0, ripple.alpha);
      c.save();
      c.globalAlpha = appear * a;
      c.strokeStyle = rgba(mixRgb(ripple.color, WHITE, 0.35), 0.75);
      c.lineWidth = 1;
      c.beginPath();
      c.arc(ripple.x, ripple.y, ripple.radius, 0, TAU);
      c.stroke();
      c.globalAlpha = appear * a * 0.22;
      c.strokeStyle = rgba(ripple.color, 0.8);
      c.lineWidth = 5;
      c.stroke();
      c.restore();
    }
  }

  function drawSparks(c, appear) {
    for (const s of S.sparks) {
      const life = 1 - s.age / s.life;
      const alpha = Math.pow(Math.max(0, life), 1.3);
      const color = colorAt(s.frac);
      const tailX = s.x - s.vx * 0.035;
      const tailY = s.y - s.vy * 0.035;
      c.save();
      c.globalAlpha = appear;
      const grad = c.createLinearGradient(tailX, tailY, s.x, s.y);
      grad.addColorStop(0, rgba(color, 0));
      grad.addColorStop(1, rgba(mixRgb(color, WHITE, 0.45), alpha * 0.9));
      c.strokeStyle = grad;
      c.lineWidth = s.size;
      c.beginPath();
      c.moveTo(tailX, tailY);
      c.lineTo(s.x, s.y);
      c.stroke();
      c.fillStyle = rgba(color, alpha * 0.18);
      c.beginPath();
      c.arc(s.x, s.y, s.size * 4, 0, TAU);
      c.fill();
      c.fillStyle = rgba(mixRgb(color, WHITE, 0.62), Math.min(1, alpha + 0.1));
      c.beginPath();
      c.arc(s.x, s.y, s.size * 0.72, 0, TAU);
      c.fill();
      c.restore();
    }
  }

  /* ----------------------------------------------------------------------- */
  /*  Input                                                                  */
  /* ----------------------------------------------------------------------- */

  function updateCursor(x, y) {
    if (!cursorEl) return;
    cursorEl.style.transform = `translate3d(${x}px, ${y}px, 0)`;
  }

  function onPointerMove(event) {
    if (event.pointerType === "touch" && !event.isPrimary) return;
    const now = performance.now();

    // Every bit of pointer travel adds a little energy to the gathering.
    if (S.lastPointerX !== null && S.gatherDrive < 1) {
      const dx = event.clientX - S.lastPointerX;
      const dy = event.clientY - S.lastPointerY;
      const distance = Math.min(120, Math.hypot(dx, dy));
      if (distance > 0.25) {
        S.gatherDrive = Math.min(1, S.gatherDrive + distance / S.gatherNeeded);
      }
    }
    S.lastPointerX = event.clientX;
    S.lastPointerY = event.clientY;

    S.targetX = event.clientX;
    S.targetY = event.clientY;
    S.pointerX = event.clientX;
    S.pointerY = event.clientY;
    S.pointerSeen = true;
    S.lastMoveAt = now;
    updateCursor(event.clientX, event.clientY);
    if (!S.cursorVisible) {
      S.cursorVisible = true;
      cursorEl.classList.add("is-visible");
    }
  }

  function onPointerDown(event) {
    if (event.button !== undefined && event.button !== 0) return;
    const target = event.target;
    if (target && target.closest && target.closest("button, a")) return;
    S.targetX = event.clientX;
    S.targetY = event.clientY;
    S.pointerX = event.clientX;
    S.pointerY = event.clientY;
    S.pointerSeen = true;
    S.lastMoveAt = performance.now();
    S.lastPointerX = event.clientX;
    S.lastPointerY = event.clientY;
    cursorEl.classList.add("is-down");
    updateCursor(event.clientX, event.clientY);
    triggerPulse();
  }

  function onPointerUp() {
    cursorEl.classList.remove("is-down");
  }

  function onPointerLeave(event) {
    if (event.pointerType === "touch") return;
    S.cursorVisible = false;
    S.lastPointerX = null;
    S.lastPointerY = null;
    cursorEl.classList.remove("is-visible", "is-down");
  }

  function onPointerEnter(event) {
    if (event.pointerType === "touch") return;
    S.lastPointerX = event.clientX;
    S.lastPointerY = event.clientY;
    cursorEl.classList.add("is-visible");
    updateCursor(event.clientX, event.clientY);
  }

  function onKeyDown(event) {
    if (event.key === " " || event.key === "Enter") {
      if (document.activeElement && document.activeElement.closest && document.activeElement.closest("button, a")) return;
      event.preventDefault();
      triggerPulse();
      return;
    }
    if (event.key === "1" || event.key === "2" || event.key === "3") {
      selectPalette(["prism", "ember", "tide"][Number(event.key) - 1]);
    }
  }

  function selectPalette(name) {
    if (!(name in PALETTES)) return;
    applyPalette(name, false);
    liveRegion.textContent = `已切换至${PALETTES[name].label}色谱`;
  }

  function bindEvents() {
    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", onPointerLeave, { passive: true });
    document.documentElement.addEventListener("pointerenter", onPointerEnter, { passive: true });
    window.addEventListener("keydown", onKeyDown);

    document.querySelectorAll(".palette-btn").forEach((button) => {
      button.addEventListener("click", () => selectPalette(button.dataset.palette));
    });

    const brand = $(".brand");
    if (brand) {
      brand.addEventListener("click", (event) => {
        event.preventDefault();
        triggerPulse();
      });
    }

    let resizeTimer = 0;
    window.addEventListener("resize", () => {
      window.clearTimeout(resizeTimer);
      resizeTimer = window.setTimeout(() => applyLayout(false), 40);
    });

    if (document.fonts && document.fonts.ready) {
      document.fonts.ready.then(() => {
        if (S.ready && S.compact) {
          const anchor = computeAnchor();
          S.baseX = anchor.x;
          S.baseY = anchor.y;
          S.baseR = anchor.r;
          S.targetR = anchor.r;
          if (!S.pointerSeen || performance.now() - S.lastMoveAt > 5000) {
            S.targetX = anchor.x;
            S.targetY = anchor.y;
          }
        }
      }).catch(() => {});
    }

    if (reduceMotionQuery.addEventListener) {
      reduceMotionQuery.addEventListener("change", (event) => {
        reduceMotion = event.matches;
      });
    }
  }

  /* ----------------------------------------------------------------------- */
  /*  Loop                                                                   */
  /* ----------------------------------------------------------------------- */

  function frame(now) {
    if (!S.last) S.last = now;
    const dt = Math.min(0.05, Math.max(0.001, (now - S.last) / 1000));
    S.last = now;

    updateColors(dt);
    simulate(dt);
    drawEffect();
    window.requestAnimationFrame(frame);
  }

  function init() {
    setBodyLayoutClasses();
    applyPalette("prism", true);
    seedScene();
    applyLayout(true);
    S.ready = true;
    document.body.classList.add("has-custom-cursor");
    bindEvents();
    window.requestAnimationFrame(frame);
  }

  init();
})();
