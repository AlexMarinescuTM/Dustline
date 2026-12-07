// Procedural canvas textures – no image assets needed.
import * as THREE from 'three';

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function make(size: number, draw: (g: CanvasRenderingContext2D, s: number, r: () => number) => void, seed = 1) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d')!;
  draw(g, size, rng(seed));
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

function speckle(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, colors: string[], min: number, max: number, alpha: number) {
  g.globalAlpha = alpha;
  for (let i = 0; i < n; i++) {
    g.fillStyle = colors[Math.floor(r() * colors.length)];
    const w = min + r() * (max - min);
    g.fillRect(r() * s, r() * s, w, w);
  }
  g.globalAlpha = 1;
}

function blotches(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, color: string, alpha: number, maxR: number) {
  for (let i = 0; i < n; i++) {
    const x = r() * s, y = r() * s, rad = maxR * (0.3 + r() * 0.7);
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, color);
    grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = alpha;
    g.fillStyle = grd;
    // draw wrapped so the texture tiles seamlessly
    for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
      g.save();
      g.translate(ox, oy);
      g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
      g.restore();
    }
  }
  g.globalAlpha = 1;
}

export function sandTexture() {
  return make(512, (g, s, r) => {
    g.fillStyle = '#c3a574';
    g.fillRect(0, 0, s, s);
    blotches(g, s, r, 30, '#a98c5c', 0.25, 90);
    blotches(g, s, r, 20, '#d8bf8f', 0.25, 70);
    speckle(g, s, r, 14000, ['#b0915f', '#d6bb8a', '#9f8455', '#cdb183', '#8d744c'], 1, 2.5, 0.55);
    speckle(g, s, r, 220, ['#7d6a4a', '#9a8a6a', '#6e5d40'], 2, 5, 0.6);
  }, 7);
}

export function concreteTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#9d9a90';
    g.fillRect(0, 0, s, s);
    blotches(g, s, r, 18, '#7f7c72', 0.25, 60);
    speckle(g, s, r, 5000, ['#8a877e', '#b0ada3', '#7a776f', '#a5a297'], 1, 2, 0.5);
    // Formwork panel lines + tie holes
    g.strokeStyle = 'rgba(60,58,52,0.35)';
    g.lineWidth = 2;
    for (const y of [0, s / 2]) {
      g.beginPath(); g.moveTo(0, y + 1); g.lineTo(s, y + 1); g.stroke();
    }
    g.beginPath(); g.moveTo(1, 0); g.lineTo(1, s); g.stroke();
    g.fillStyle = 'rgba(40,38,34,0.5)';
    for (const [x, y] of [[s * 0.25, s * 0.25], [s * 0.75, s * 0.25], [s * 0.25, s * 0.75], [s * 0.75, s * 0.75]]) {
      g.beginPath(); g.arc(x, y, 3, 0, Math.PI * 2); g.fill();
    }
    // Water stains running down
    for (let i = 0; i < 6; i++) {
      const x = r() * s;
      const grd = g.createLinearGradient(0, 0, 0, s * (0.3 + r() * 0.5));
      grd.addColorStop(0, 'rgba(70,65,55,0.25)');
      grd.addColorStop(1, 'rgba(70,65,55,0)');
      g.fillStyle = grd;
      g.fillRect(x, 0, 3 + r() * 8, s);
    }
  }, 3);
}

export function blockWallTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#6d685e';
    g.fillRect(0, 0, s, s);
    const rows = 4, cols = 2, bh = s / rows, bw = s / cols;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let c = -1; c < cols + 1; c++) {
        const shade = 130 + Math.floor(r() * 25);
        g.fillStyle = `rgb(${shade + 8},${shade + 4},${shade - 8})`;
        g.fillRect(c * bw + off + 3, row * bh + 3, bw - 6, bh - 6);
      }
    }
    speckle(g, s, r, 4000, ['#7d786c', '#a39e90', '#6a665c'], 1, 2, 0.45);
    blotches(g, s, r, 10, '#4f4a40', 0.18, 50);
  }, 11);
}

export function crateTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#8c6a3b';
    g.fillRect(0, 0, s, s);
    // planks
    const planks = 5;
    for (let i = 0; i < planks; i++) {
      const shade = r() * 20 - 10;
      g.fillStyle = `rgb(${140 + shade},${106 + shade},${60 + shade})`;
      g.fillRect(0, (i * s) / planks + 1, s, s / planks - 2);
      g.strokeStyle = 'rgba(60,40,20,0.25)';
      g.lineWidth = 1;
      for (let k = 0; k < 6; k++) {
        const y = (i * s) / planks + r() * (s / planks);
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + 3, s * 0.6, y - 3, s, y + 1); g.stroke();
      }
    }
    // frame + diagonal brace
    g.fillStyle = '#5c4323';
    const f = 20;
    g.fillRect(0, 0, s, f); g.fillRect(0, s - f, s, f); g.fillRect(0, 0, f, s); g.fillRect(s - f, 0, f, s);
    g.save();
    g.translate(s / 2, s / 2);
    g.rotate(-Math.PI / 4);
    g.fillStyle = '#6a4d29';
    g.fillRect(-s * 0.7, -10, s * 1.4, 20);
    g.restore();
    // nails
    g.fillStyle = '#2b2b2b';
    for (const x of [10, s - 10]) for (const y of [10, s / 2, s - 10]) { g.beginPath(); g.arc(x, y, 2.2, 0, Math.PI * 2); g.fill(); }
    // stencil
    g.fillStyle = 'rgba(30,30,25,0.55)';
    g.font = 'bold 26px monospace';
    g.textAlign = 'center';
    g.fillText('SUPPLY', s / 2, s * 0.3);
    g.font = 'bold 16px monospace';
    g.fillText('5.56 · 1200', s / 2, s * 0.78);
  }, 5);
}

export function containerTexture(color: number) {
  const base = new THREE.Color(color);
  return make(256, (g, s, r) => {
    const hex = (c: THREE.Color) => `#${c.getHexString()}`;
    g.fillStyle = hex(base);
    g.fillRect(0, 0, s, s);
    const light = base.clone().offsetHSL(0, -0.05, 0.08);
    const dark = base.clone().offsetHSL(0, 0, -0.1);
    // corrugation
    const band = 16;
    for (let x = 0; x < s; x += band) {
      const grd = g.createLinearGradient(x, 0, x + band, 0);
      grd.addColorStop(0, hex(dark));
      grd.addColorStop(0.35, hex(light));
      grd.addColorStop(0.65, hex(base));
      grd.addColorStop(1, hex(dark));
      g.fillStyle = grd;
      g.fillRect(x, 0, band, s);
    }
    // rust streaks
    for (let i = 0; i < 14; i++) {
      const x = r() * s, len = s * (0.15 + r() * 0.6);
      const grd = g.createLinearGradient(0, 0, 0, len);
      grd.addColorStop(0, 'rgba(110,55,25,0.55)');
      grd.addColorStop(1, 'rgba(110,55,25,0)');
      g.fillStyle = grd;
      g.fillRect(x, 0, 1 + r() * 4, len);
    }
    speckle(g, s, r, 1500, ['#5a3a20', '#3a3a3a', '#8a5a30'], 1, 2, 0.35);
    // rails + dirt
    g.fillStyle = 'rgba(30,30,30,0.6)';
    g.fillRect(0, 0, s, 10);
    g.fillRect(0, s - 12, s, 12);
    const dirt = g.createLinearGradient(0, s * 0.7, 0, s);
    dirt.addColorStop(0, 'rgba(120,95,60,0)');
    dirt.addColorStop(1, 'rgba(120,95,60,0.55)');
    g.fillStyle = dirt;
    g.fillRect(0, s * 0.7, s, s * 0.3);
  }, color & 0xffff);
}

export function sandbagTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#6f6447';
    g.fillRect(0, 0, s, s);
    const rows = 4, bh = s / rows, bw = s / 2;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let c = -1; c < 3; c++) {
        const x = c * bw + off, y = row * bh;
        const grd = g.createRadialGradient(x + bw / 2, y + bh / 2, 4, x + bw / 2, y + bh / 2, bw * 0.55);
        const t = r() * 14 - 7;
        grd.addColorStop(0, `rgb(${184 + t},${168 + t},${122 + t})`);
        grd.addColorStop(1, `rgb(${120 + t},${108 + t},${76 + t})`);
        g.fillStyle = grd;
        g.beginPath();
        g.roundRect(x + 3, y + 3, bw - 6, bh - 6, 14);
        g.fill();
        // tie seam
        g.strokeStyle = 'rgba(70,60,40,0.5)';
        g.beginPath(); g.moveTo(x + bw - 18, y + 8); g.lineTo(x + bw - 18, y + bh - 8); g.stroke();
      }
    }
    speckle(g, s, r, 3000, ['#8a7d58', '#c2b38a', '#6a5f42'], 1, 2, 0.35);
  }, 9);
}

export function barrierTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#b4b0a5';
    g.fillRect(0, 0, s, s);
    speckle(g, s, r, 5000, ['#9f9b90', '#c6c2b7', '#8d897f'], 1, 2, 0.5);
    blotches(g, s, r, 10, '#7e7a70', 0.2, 50);
    // hazard band near the top
    const top = s * 0.12, h = s * 0.16;
    g.save();
    g.beginPath(); g.rect(0, top, s, h); g.clip();
    g.fillStyle = '#d9a91e';
    g.fillRect(0, top, s, h);
    g.fillStyle = '#1f1f1f';
    for (let x = -s; x < s * 2; x += 48) {
      g.beginPath();
      g.moveTo(x, top + h); g.lineTo(x + 24, top + h); g.lineTo(x + 24 + h, top); g.lineTo(x + h, top);
      g.closePath(); g.fill();
    }
    g.restore();
    speckle(g, s, r, 800, ['#6a665c'], 1, 3, 0.4);
  }, 13);
}

export function bulletHoleTexture() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 30);
  grd.addColorStop(0, 'rgba(10,10,10,1)');
  grd.addColorStop(0.25, 'rgba(20,18,15,0.95)');
  grd.addColorStop(0.45, 'rgba(60,55,45,0.55)');
  grd.addColorStop(1, 'rgba(60,55,45,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * A blood splatter for walls and floors: a dark, uneven pool with drops and streaks thrown out
 * from it. Transparent around the edge. Each `seed` gives a different shape.
 */
export function bloodSplatTexture(seed: number) {
  const s = 128;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const r = rng(seed);
  const mid = s / 2;
  const red = (a: number) => `rgba(${100 + Math.floor(r() * 45)},${6 + Math.floor(r() * 8)},${6 + Math.floor(r() * 6)},${a})`;
  // Pool: overlapping blobs around the centre, wide enough to read from a distance
  for (let i = 0; i < 14; i++) {
    const a = r() * Math.PI * 2;
    const d = r() * s * 0.17;
    g.fillStyle = red(0.8 + r() * 0.18);
    g.beginPath();
    g.arc(mid + Math.cos(a) * d, mid + Math.sin(a) * d, s * (0.08 + r() * 0.09), 0, Math.PI * 2);
    g.fill();
  }
  // Streaks thrown outwards, thinning to a point, often with a drop at the end
  for (let i = 0; i < 12; i++) {
    const a = r() * Math.PI * 2;
    const from = s * (0.14 + r() * 0.08);
    const to = s * (0.3 + r() * 0.14); // with its end drop, stays inside the canvas
    const w = s * (0.016 + r() * 0.022);
    const cos = Math.cos(a);
    const sin = Math.sin(a);
    g.fillStyle = red(0.6 + r() * 0.3);
    g.beginPath();
    g.moveTo(mid + cos * from - sin * w, mid + sin * from + cos * w);
    g.lineTo(mid + cos * to, mid + sin * to);
    g.lineTo(mid + cos * from + sin * w, mid + sin * from - cos * w);
    g.fill();
    if (r() < 0.7) {
      g.beginPath();
      g.arc(mid + cos * to, mid + sin * to, w * (0.6 + r() * 0.6), 0, Math.PI * 2);
      g.fill();
    }
  }
  // Loose drops
  for (let i = 0; i < 30; i++) {
    const a = r() * Math.PI * 2;
    const d = s * (0.18 + r() * 0.27);
    g.fillStyle = red(0.6 + r() * 0.35);
    g.beginPath();
    g.arc(mid + Math.cos(a) * d, mid + Math.sin(a) * d, s * (0.006 + r() * 0.016), 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function nameTagTexture(name: string, color: number) {
  const c = document.createElement('canvas');
  c.width = 256;
  c.height = 64;
  const g = c.getContext('2d')!;
  g.font = 'bold 30px "Segoe UI", Arial, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.lineWidth = 6;
  g.strokeStyle = 'rgba(0,0,0,0.75)';
  g.strokeText(name, 128, 32);
  g.fillStyle = `#${new THREE.Color(color).getHexString()}`;
  g.fillText(name, 128, 32);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
