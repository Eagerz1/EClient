'use strict';
// Original, procedurally generated pixel-art scenery for the launcher.
// Nothing here is copied from Mojang; textures are generated from noise.
// Drop your own picture at images/<era>.png (legacy|modern|next) to use it
// as the backdrop instead — the particles still animate on top.

(function () {
  const W = 320, H = 180, B = 8;

  function rng(seed) {
    return () => { seed |= 0; seed = (seed + 0x6d2b79f5) | 0; let t = Math.imul(seed ^ (seed >>> 15), 1 | seed); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  }
  const hash = (n) => { n = (n << 13) ^ n; return ((n * (n * n * 15731 + 789221) + 1376312589) & 0x7fffffff) / 0x7fffffff; };
  const shade = (hex, f) => {
    const n = parseInt(hex.slice(1), 16);
    const c = (v) => Math.max(0, Math.min(255, Math.round(v * f)));
    return `rgb(${c(n >> 16)},${c((n >> 8) & 255)},${c(n & 255)})`;
  };
  const toRgb = (c) => {
    if (c[0] === '#') { const n = parseInt(c.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; }
    return c.match(/\d+/g).slice(0, 3).map(Number);
  };
  const mix = (a, b, t) => {
    const x = toRgb(a), y = toRgb(b);
    const ch = (i) => Math.round(x[i] * (1 - t) + y[i] * t);
    return `rgb(${ch(0)},${ch(1)},${ch(2)})`;
  };

  // ---- Era themes ---------------------------------------------------------
  const THEMES = {
    legacy: { // warm golden-hour, oak forest
      skyTop: '#2b3a67', skyBot: '#f4a259', hills: '#4a3f5c', hills2: '#6b4f62',
      grass: '#6aa84f', dirt: '#8b5a2b', stone: '#7d7d7d', log: '#6b4a2b', leaves: '#3f7d2c',
      water: '#3a6ea5', particle: '#ffd27a', particleKind: 'firefly', clock: 0.2, sea: 4,
    },
    modern: { // bright midday, lush with lakes
      skyTop: '#4f8fe6', skyBot: '#bfe3ff', hills: '#6c9bc9', hills2: '#86b3d6',
      grass: '#5cb85c', dirt: '#86603a', stone: '#8a8f94', log: '#5a4128', leaves: '#2f8f3a',
      water: '#2f7fd1', particle: '#ffffff', particleKind: 'leaf', clock: 0.12, sea: 4,
    },
    next: { // soft dusk with blossom trees
      skyTop: '#3b2a5c', skyBot: '#f7b2c8', hills: '#6b4a7a', hills2: '#8e5f8e',
      grass: '#7cc47a', dirt: '#7a5236', stone: '#9a8fa3', log: '#4a2f3a', leaves: '#f29ac0',
      water: '#6c7fd8', particle: '#ffc7dc', particleKind: 'petal', clock: 0.27, sea: 4,
    },
  };

  // ---- 8x8 procedural textures ------------------------------------------
  function texture(kind, th, seed) {
    const c = document.createElement('canvas'); c.width = c.height = B;
    const g = c.getContext('2d'); const r = rng(seed);
    const px = (x, y, col) => { g.fillStyle = col; g.fillRect(x, y, 1, 1); };
    for (let y = 0; y < B; y++) for (let x = 0; x < B; x++) {
      const n = 0.82 + r() * 0.3;
      switch (kind) {
        case 'grassTop': px(x, y, shade(th.grass, n)); break;
        case 'grassSide': px(x, y, y < 2 + (hash(x + seed) * 2 | 0) ? shade(th.grass, n) : shade(th.dirt, n)); break;
        case 'dirt': px(x, y, shade(th.dirt, n)); break;
        case 'stone': px(x, y, shade(th.stone, r() < 0.12 ? 0.7 : n)); break;
        case 'ore': px(x, y, r() < 0.14 ? shade('#5fd3e8', n) : shade(th.stone, n)); break;
        case 'log': px(x, y, shade(th.log, (x % 3 === 0 ? 0.75 : 1) * n)); break;
        case 'leaves': if (r() < 0.12) px(x, y, 'rgba(0,0,0,0.35)'); else px(x, y, shade(th.leaves, n)); break;
        case 'water': px(x, y, shade(th.water, 0.9 + r() * 0.15)); break;
        case 'sand': px(x, y, shade('#dcc98c', n)); break;
      }
    }
    return c;
  }

  function makeTextures(th, seed = 7) {
    const t = {};
    ['grassTop', 'grassSide', 'dirt', 'stone', 'ore', 'log', 'leaves', 'water', 'sand'].forEach((k, i) => { t[k] = texture(k, th, seed + i * 31); });
    return t;
  }

  // ---- Isometric block icon (used for the era badge) ----------------------
  function drawCube(canvas, era) {
    const th = THEMES[era]; const tx = makeTextures(th, 3);
    const top = era === 'next' ? tx.leaves : tx.grassTop;
    const side = era === 'next' ? tx.log : era === 'modern' ? tx.grassSide : tx.grassSide;
    const g = canvas.getContext('2d'); g.imageSmoothingEnabled = false;
    g.clearRect(0, 0, canvas.width, canvas.height);
    const k = canvas.width / 16, cx = canvas.width / 2, t0 = 0;
    const face = (img, a, b, c, d, e, f, dark) => {
      g.setTransform(a, b, c, d, e, f); g.drawImage(img, 0, 0);
      if (dark) { g.fillStyle = `rgba(0,0,0,${dark})`; g.fillRect(0, 0, B, B); }
    };
    face(top, k, k / 2, -k, k / 2, cx, t0, 0);
    face(side, k, k / 2, 0, k, cx - 8 * k, t0 + 4 * k, 0.18);
    face(side, k, -k / 2, 0, k, cx, t0 + 8 * k, 0.36);
    g.setTransform(1, 0, 0, 1, 0, 0);
  }

  // ---- Animated scene -----------------------------------------------------
  class Scene {
    constructor(canvas) {
      this.c = canvas; canvas.width = W; canvas.height = H;
      this.g = canvas.getContext('2d'); this.g.imageSmoothingEnabled = false;
      this.scroll = 0; this.time = 0; this.particles = []; this.photo = null;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.setEra('modern');
      let last = performance.now();
      const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; this.step(dt); this.draw(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }

    setEra(era) {
      if (era === this.era) return;
      this.era = era; this.th = THEMES[era]; this.tx = makeTextures(this.th, era.length * 13);
      this.time = this.th.clock * 240; this.particles = []; this.photo = null;
      const img = new Image();
      img.onload = () => { if (this.era === era) this.photo = img; };
      img.src = `images/${era}.png`;
    }

    height(col) { // terrain height in blocks
      const s = Math.sin(col * 0.11) * 3 + Math.sin(col * 0.037 + 1.3) * 4 + Math.sin(col * 0.23 + 4) * 1.2;
      return Math.round(5 + s * 0.4);
    }

    step(dt) {
      const speed = this.reduced ? 0 : 7;
      this.scroll += dt * speed; this.time += dt;
      if (!this.reduced && this.particles.length < 40 && Math.random() < dt * 8) {
        const k = this.th.particleKind;
        this.particles.push({ x: Math.random() * W, y: k === 'firefly' ? 70 + Math.random() * 70 : -4, vx: k === 'firefly' ? 0 : -6 - Math.random() * 8, vy: k === 'firefly' ? 0 : 8 + Math.random() * 10, life: 0, max: 5 + Math.random() * 5, ph: Math.random() * 6 });
      }
      this.particles = this.particles.filter((p) => {
        p.life += dt;
        if (this.th.particleKind === 'firefly') { p.x += Math.sin(this.time + p.ph) * dt * 6; p.y += Math.cos(this.time * 0.8 + p.ph) * dt * 4; }
        else { p.x += (p.vx + Math.sin(this.time * 2 + p.ph) * 6) * dt; p.y += p.vy * dt; }
        return p.life < p.max && p.y < H + 4;
      });
    }

    draw() {
      const { g, th } = this;
      const day = 0.5 + 0.5 * Math.cos(((this.time / 240) % 1) * Math.PI * 2); // 1 = noon
      const night = 1 - Math.min(1, day * 1.6);

      if (this.photo) {
        const s = Math.max(W / this.photo.width, H / this.photo.height);
        const pw = this.photo.width * s, ph = this.photo.height * s;
        g.imageSmoothingEnabled = true;
        g.drawImage(this.photo, (W - pw) / 2 - (this.scroll % 20) * 0.2, (H - ph) / 2, pw + 4, ph);
        g.imageSmoothingEnabled = false;
        this.drawParticles(night); return;
      }

      // Banded sky (pixel-style gradient)
      const bands = 14;
      for (let i = 0; i < bands; i++) {
        g.fillStyle = mix(mix(th.skyTop, th.skyBot, i / (bands - 1)), '#0a0d1f', night * 0.8);
        g.fillRect(0, (i * H * 0.75) / bands | 0, W, Math.ceil((H * 0.75) / bands) + 1);
      }
      // Stars
      if (night > 0.05) for (let i = 0; i < 60; i++) {
        const tw = (Math.sin(this.time * 2 + i) + 1) / 2;
        g.fillStyle = `rgba(255,255,255,${night * (0.3 + tw * 0.7)})`;
        g.fillRect((hash(i) * W) | 0, (hash(i + 99) * 90) | 0, 1, 1);
      }
      // Sun & moon travel on an arc
      const a = ((this.time / 240) % 1) * Math.PI * 2;
      const body = (ang, size, col, halo) => {
        const x = W / 2 + Math.sin(ang) * 120, y = 100 - Math.cos(ang) * 80;
        g.fillStyle = halo; g.fillRect(x - size, y - size, size * 2, size * 2);
        g.fillStyle = col; g.fillRect(x - size / 2, y - size / 2, size, size);
      };
      body(a, 12, '#fff6c9', 'rgba(255,240,180,0.18)');
      body(a + Math.PI, 9, '#e6e9f5', 'rgba(220,230,255,0.12)');

      // Far hills (two parallax layers)
      const hills = (col, par, base, amp, f) => {
        g.fillStyle = mix(col, '#0a0d1f', night * 0.6);
        for (let x = 0; x < W; x += 4) {
          const wx = (x + this.scroll * par) * f;
          const h = base + Math.round((Math.sin(wx) * 0.6 + Math.sin(wx * 2.3 + 1) * 0.4) * amp / 4) * 4;
          g.fillRect(x, H - h, 4, h);
        }
      };
      hills(th.hills2, 0.15, 70, 18, 0.018);
      hills(th.hills, 0.3, 58, 14, 0.03);

      // Clouds
      g.fillStyle = `rgba(255,255,255,${0.75 - night * 0.5})`;
      for (let i = 0; i < 6; i++) {
        const cw = 24 + hash(i + 5) * 30 | 0;
        const x = ((hash(i) * 600 - this.scroll * 0.6) % (W + 80) + W + 80) % (W + 80) - 60;
        const y = 12 + hash(i + 40) * 40 | 0;
        g.fillRect(x | 0, y, cw, 6); g.fillRect((x + 6) | 0, y - 4, cw - 14, 4);
      }

      // Near terrain: block columns
      const off = this.scroll % B, first = Math.floor(this.scroll / B);
      const sea = th.sea;
      for (let i = -1; i <= W / B + 1; i++) {
        const col = first + i, x = Math.round(i * B - off);
        const h = this.height(col);
        for (let r = 0; r < h; r++) {
          const y = H - (r + 1) * B;
          let t;
          if (r === h - 1) t = h <= sea ? this.tx.sand : this.tx.grassSide;
          else if (r >= h - 4) t = h <= sea ? this.tx.sand : this.tx.dirt;
          else t = hash(col * 7 + r) < 0.06 ? this.tx.ore : this.tx.stone;
          g.drawImage(t, x, y);
        }
        for (let r = h; r < sea; r++) {
          g.drawImage(this.tx.water, x, H - (r + 1) * B);
          if (r === sea - 1) { g.fillStyle = `rgba(255,255,255,${0.15 + 0.1 * Math.sin(this.time * 3 + col)})`; g.fillRect(x, H - (r + 1) * B, B, 1); }
        }
        if (h > sea && hash(col * 3 + 11) < 0.14) this.tree(x, H - h * B, col);
      }
      // Night tint over terrain
      if (night > 0) { g.fillStyle = `rgba(10,13,40,${night * 0.45})`; g.fillRect(0, 0, W, H); }
      this.drawParticles(night);
    }

    tree(x, groundY, col) {
      const g = this.g, trunk = 3 + (hash(col) * 2 | 0);
      for (let i = 0; i < trunk; i++) g.drawImage(this.tx.log, x, groundY - (i + 1) * B);
      const top = groundY - trunk * B;
      for (let dy = 0; dy < 3; dy++) for (let dx = -2; dx <= 2; dx++) {
        if (dy === 2 && Math.abs(dx) > 1) continue;
        if (dy === 0 && Math.abs(dx) === 2 && hash(col + dx) < 0.5) continue;
        g.drawImage(this.tx.leaves, x + dx * B, top - (dy + 1) * B + B);
      }
    }

    drawParticles(night) {
      const g = this.g, k = this.th.particleKind;
      for (const p of this.particles) {
        const fade = Math.min(1, p.life, p.max - p.life);
        if (k === 'firefly') {
          const glow = (0.5 + 0.5 * Math.sin(this.time * 4 + p.ph)) * fade;
          g.fillStyle = `rgba(255,210,122,${glow * 0.25})`; g.fillRect(p.x - 1, p.y - 1, 3, 3);
          g.fillStyle = `rgba(255,230,160,${glow})`; g.fillRect(p.x, p.y, 1, 1);
        } else {
          g.globalAlpha = fade * (k === 'leaf' ? 0.7 : 0.9);
          g.fillStyle = k === 'leaf' ? this.th.leaves : this.th.particle;
          g.fillRect(p.x | 0, p.y | 0, 2, 1 + (Math.sin(this.time * 5 + p.ph) > 0 ? 1 : 0));
          g.globalAlpha = 1;
        }
      }
      void night;
    }
  }

  // ---- Pixel avatar from username (deterministic, original) ---------------
  function drawAvatar(canvas, name) {
    let seed = 0; for (const ch of name) seed = (seed * 31 + ch.charCodeAt(0)) | 0;
    const r = rng(seed), g = canvas.getContext('2d'); canvas.width = canvas.height = 8;
    const skin = ['#f1c27d', '#e0ac69', '#c68642', '#8d5524', '#ffdbac'][(r() * 5) | 0];
    const hair = ['#2b1d0e', '#6b4423', '#d6b370', '#1c1c1c', '#b55239', '#7a7a7a'][(r() * 6) | 0];
    const eye = ['#3b5ba5', '#2e7d32', '#5d4037', '#6a1b9a'][(r() * 4) | 0];
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) { g.fillStyle = shade(skin, 0.9 + r() * 0.15); g.fillRect(x, y, 1, 1); }
    g.fillStyle = hair; g.fillRect(0, 0, 8, 2); g.fillRect(0, 2, 1, 1); g.fillRect(7, 2, 1, 1);
    g.fillStyle = '#ffffff'; g.fillRect(1, 4, 2, 1); g.fillRect(5, 4, 2, 1);
    g.fillStyle = eye; g.fillRect(2, 4, 1, 1); g.fillRect(5, 4, 1, 1);
    g.fillStyle = shade(skin, 0.6); g.fillRect(3, 6, 2, 1);
  }

  window.EScene = { Scene, drawCube, drawAvatar, THEMES };
})();
