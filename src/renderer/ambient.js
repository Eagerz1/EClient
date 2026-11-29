'use strict';
// Ambient background: slow-drifting, blurred colour fields tinted per era.
(function () {
  const PALETTES = {
    legacy: ['#ff9f43', '#ee5a24', '#6c3483', '#1e1b3a'],
    modern: ['#10b981', '#0891b2', '#2563eb', '#070b14'],
    next:   ['#a855f7', '#ec4899', '#6366f1', '#120d24'],
  };
  const hexToRgb = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
  const lerp = (a, b, t) => a + (b - a) * t;

  class Ambient {
    constructor(canvas) {
      this.c = canvas; this.g = canvas.getContext('2d');
      this.t = Math.random() * 100;
      this.current = PALETTES.modern.map(hexToRgb);
      this.target = this.current;
      this.reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
      this.blobs = Array.from({ length: 5 }, (_, i) => ({ i, sx: 0.07 + Math.random() * 0.06, sy: 0.05 + Math.random() * 0.06, ph: Math.random() * 6.28, r: 0.45 + Math.random() * 0.3 }));
      const resize = () => { const s = 0.5; canvas.width = innerWidth * s; canvas.height = innerHeight * s; };
      resize(); addEventListener('resize', resize);
      let last = performance.now();
      const loop = (now) => { const dt = Math.min(0.05, (now - last) / 1000); last = now; this.draw(dt); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    setEra(era) { this.target = (PALETTES[era] || PALETTES.modern).map(hexToRgb); }
    draw(dt) {
      const { g, c } = this, W = c.width, H = c.height;
      if (!this.reduced) this.t += dt;
      const k = Math.min(1, dt * 2.5);
      this.current = this.current.map((col, i) => col.map((v, j) => lerp(v, this.target[i][j], k)));
      const [a, b, d, base] = this.current;
      g.fillStyle = `rgb(${base.map(Math.round)})`; g.fillRect(0, 0, W, H);
      g.globalCompositeOperation = 'lighter';
      const cols = [a, b, d, a, d];
      for (const bl of this.blobs) {
        const x = W * (0.5 + 0.42 * Math.sin(this.t * bl.sx + bl.ph));
        const y = H * (0.5 + 0.42 * Math.cos(this.t * bl.sy + bl.ph * 1.3));
        const r = Math.max(W, H) * bl.r;
        const col = cols[bl.i].map(Math.round);
        const grd = g.createRadialGradient(x, y, 0, x, y, r);
        grd.addColorStop(0, `rgba(${col},0.26)`); grd.addColorStop(1, `rgba(${col},0)`);
        g.fillStyle = grd; g.fillRect(0, 0, W, H);
      }
      g.globalCompositeOperation = 'source-over';
    }
  }
  window.EAmbient = { Ambient, PALETTES };
})();
