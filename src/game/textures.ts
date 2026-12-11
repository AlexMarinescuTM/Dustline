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

/** Thin dark cracks: random walks that wander and sometimes branch (they may run off an edge). */
function cracks(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, color: string, maxLen: number, width = 1.2) {
  g.strokeStyle = color;
  g.lineCap = 'round';
  const walk = (x: number, y: number, a: number, len: number, w: number, depth: number) => {
    g.lineWidth = w;
    g.beginPath();
    g.moveTo(x, y);
    for (let t = 0; t < len; t += 3) {
      a += (r() - 0.5) * 0.9;
      x += Math.cos(a) * 3;
      y += Math.sin(a) * 3;
      g.lineTo(x, y);
      if (depth < 2 && r() < 0.03) {
        g.stroke();
        walk(x, y, a + (r() < 0.5 ? 1 : -1) * (0.6 + r() * 0.6), len * 0.4, w * 0.7, depth + 1);
        g.lineWidth = w;
        g.beginPath();
        g.moveTo(x, y);
      }
    }
    g.stroke();
  };
  for (let i = 0; i < n; i++) {
    // Kept away from the edges, so a crack doesn't stop short where the texture repeats
    const x = s * (0.15 + r() * 0.7), y = s * (0.15 + r() * 0.7);
    walk(x, y, r() * Math.PI * 2, maxLen * (0.4 + r() * 0.6), width * (0.7 + r() * 0.6), 0);
  }
}

/** Chips and spalls: irregular lighter patches with a dark lower lip, where the surface broke off. */
function chips(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, light: string, dark: string, maxR: number) {
  for (let i = 0; i < n; i++) {
    const cx = r() * s, cy = r() * s, rad = maxR * (0.3 + r() * 0.7);
    const pts: [number, number][] = [];
    const k = 6 + Math.floor(r() * 5);
    for (let j = 0; j < k; j++) {
      const a = (j / k) * Math.PI * 2, d = rad * (0.5 + r() * 0.5);
      pts.push([cx + Math.cos(a) * d, cy + Math.sin(a) * d * 0.8]);
    }
    const shape = (dx: number, dy: number) => {
      g.beginPath();
      pts.forEach(([x, y], j) => (j ? g.lineTo(x + dx, y + dy) : g.moveTo(x + dx, y + dy)));
      g.closePath();
    };
    g.fillStyle = dark;
    shape(0, 1.5);
    g.fill();
    g.fillStyle = light;
    shape(0, 0);
    g.fill();
  }
}

/** Streaks running down from the top: rain and dirty water. */
function runoff(g: CanvasRenderingContext2D, s: number, r: () => number, n: number, rgb: string, alpha: number, minLen = 0.2, maxLen = 0.8) {
  for (let i = 0; i < n; i++) {
    const x = r() * s, len = s * (minLen + r() * (maxLen - minLen)), w = 1 + r() * 7;
    const grd = g.createLinearGradient(0, 0, 0, len);
    grd.addColorStop(0, `rgba(${rgb},${alpha})`);
    grd.addColorStop(0.6, `rgba(${rgb},${alpha * 0.5})`);
    grd.addColorStop(1, `rgba(${rgb},0)`);
    g.fillStyle = grd;
    g.fillRect(x, 0, w, len);
    g.fillRect(x - s, 0, w, len); // wrapped
  }
}

export function sandTexture() {
  return make(512, (g, s, r) => {
    g.fillStyle = '#b89c6c';
    g.fillRect(0, 0, s, s);
    blotches(g, s, r, 34, '#9a7f52', 0.3, 90); // packed, darker dirt
    blotches(g, s, r, 22, '#cdb486', 0.28, 70); // loose, paler sand
    blotches(g, s, r, 8, '#5d4c36', 0.18, 40); // old oil and burn stains
    speckle(g, s, r, 16000, ['#a68757', '#ccb07f', '#957a4d', '#c2a679', '#836b45'], 1, 2.5, 0.55);
    // Dried, cracked crust in a few patches
    for (let i = 0; i < 5; i++) {
      const cx = r() * s, cy = r() * s;
      g.save();
      g.beginPath();
      g.arc(cx, cy, 40 + r() * 40, 0, Math.PI * 2);
      g.clip();
      cracks(g, s, r, 6, 'rgba(90,70,45,0.45)', 60, 1);
      g.restore();
    }
    // Stones and gravel
    speckle(g, s, r, 700, ['#7d6a4c', '#8e8068', '#6e5d44', '#a39a86'], 1.5, 3, 0.45);
  }, 7);
}

export function concreteTexture() {
  return make(512, (g, s, r) => {
    g.fillStyle = '#9b978c';
    g.fillRect(0, 0, s, s);
    blotches(g, s, r, 26, '#7c786f', 0.3, 90);
    blotches(g, s, r, 14, '#a8a497', 0.25, 70);
    speckle(g, s, r, 16000, ['#838076', '#a4a196', '#716e66', '#9a978c'], 1, 2, 0.5);
    // Pores and air holes in the cast
    speckle(g, s, r, 900, ['#4f4c46', '#5e5a53'], 1, 3, 0.55);
    // Formwork panel joints and tie holes
    g.strokeStyle = 'rgba(55,52,46,0.5)';
    g.lineWidth = 3;
    for (const y of [0, s / 2]) {
      g.beginPath(); g.moveTo(0, y + 1.5); g.lineTo(s, y + 1.5); g.stroke();
    }
    g.beginPath(); g.moveTo(1.5, 0); g.lineTo(1.5, s); g.stroke();
    g.fillStyle = 'rgba(35,33,30,0.65)';
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) {
      g.beginPath(); g.arc(x * s, y * s, 5, 0, Math.PI * 2); g.fill();
    }
    // Broken-off chips and spalls, and cracks
    chips(g, s, r, 14, 'rgba(178,172,160,0.9)', 'rgba(60,56,50,0.7)', 16);
    cracks(g, s, r, 9, 'rgba(45,42,38,0.7)', 150, 1.4);
    // Water stains running down, and soot
    runoff(g, s, r, 16, '62,58,50', 0.32);
    blotches(g, s, r, 5, '#3c3934', 0.22, 60);
    // Bullet pockmarks from old fights
    for (let i = 0; i < 18; i++) {
      const x = r() * s, y = r() * s, rad = 2 + r() * 3;
      g.fillStyle = 'rgba(190,185,172,0.8)';
      g.beginPath(); g.arc(x, y, rad * 1.8, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(40,38,34,0.85)';
      g.beginPath(); g.arc(x, y, rad, 0, Math.PI * 2); g.fill();
    }
  }, 3);
}

/** Concrete for the ruins outside: the same cast, with dark window holes and broken floors. */
export function ruinTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#8a857a';
    g.fillRect(0, 0, s, s);
    blotches(g, s, r, 20, '#6c675e', 0.35, 60);
    speckle(g, s, r, 5000, ['#7c776d', '#9c978b', '#66625a'], 1, 2, 0.5);
    runoff(g, s, r, 14, '50,46,40', 0.4);
    // Two storeys of windows, some of them blown out wider
    for (const row of [0.18, 0.62]) {
      for (const col of [0.15, 0.6]) {
        const w = s * (0.22 + r() * 0.06), h = s * (0.2 + r() * 0.05);
        const x = col * s, y = row * s;
        g.fillStyle = '#1c1a17';
        g.fillRect(x, y, w, h);
        if (r() < 0.5) chips(g, s, r, 1, '#1c1a17', '#1c1a17', w * 0.5);
        g.fillStyle = 'rgba(30,28,24,0.5)';
        g.fillRect(x - 3, y + h, w + 6, 6); // sill and the soot below it
      }
    }
    // Floor slabs
    g.fillStyle = 'rgba(50,47,42,0.6)';
    for (const y of [0.05, 0.5]) g.fillRect(0, y * s, s, 5);
    cracks(g, s, r, 6, 'rgba(35,33,30,0.7)', 90, 1.2);
  }, 21);
}

/**
 * The town's walls (skyline.ts): pale plaster, 4 window bays by 4 storeys of 3 m (one tile is 12 m
 * square), with glass, roller shutters, boarded and blown-out windows, AC units, floor slabs and
 * streaks of grime. Near-white, so each building's own tint (its vertex colour) sets its colour.
 */
export function townTexture() {
  return make(512, (g, s, r) => {
    const bay = s / 4;
    g.fillStyle = '#ddd7cb';
    g.fillRect(0, 0, s, s);
    blotches(g, s, r, 30, '#aea493', 0.4, 70);
    speckle(g, s, r, 9000, ['#d6cfc1', '#efe9dd', '#c9c1b2'], 1, 2, 0.5);
    for (let row = 0; row < 4; row++) {
      const top = row * bay; // canvas y of this storey's top (the canvas's top is the tile's top)
      // The floor slab: a band of bare concrete a little proud of the wall
      g.fillStyle = 'rgba(120,112,100,0.55)';
      g.fillRect(0, top + bay - 6, s, 6);
      for (let col = 0; col < 4; col++) {
        const x = col * bay + bay * (0.3 + (r() - 0.5) * 0.04), w = bay * 0.4;
        const y = top + bay * 0.23, h = bay * 0.47; // sill 0.9 m up, 1.4 m tall
        const kind = r();
        g.fillStyle = 'rgba(60,54,46,0.5)'; // the reveal round the opening
        g.fillRect(x - 3, y - 3, w + 6, h + 6);
        if (kind < 0.45) {
          // Glass: dark, a little of the sky reflected at the top
          const grd = g.createLinearGradient(0, y, 0, y + h);
          grd.addColorStop(0, '#6d7884');
          grd.addColorStop(1, '#2a2e33');
          g.fillStyle = grd;
          g.fillRect(x, y, w, h);
          g.fillStyle = 'rgba(40,36,30,0.9)';
          g.fillRect(x + w / 2 - 1.5, y, 3, h); // the frame's mullion
        } else if (kind < 0.75) {
          // A roller shutter, part way down
          const down = h * (0.4 + r() * 0.6);
          g.fillStyle = '#26282b';
          g.fillRect(x, y, w, h);
          g.fillStyle = '#a7a39a';
          g.fillRect(x, y, w, down);
          g.fillStyle = 'rgba(60,58,54,0.6)';
          for (let k = 3; k < down; k += 5) g.fillRect(x, y + k, w, 1.5);
        } else if (kind < 0.88) {
          // Boarded up
          g.fillStyle = '#7b6a52';
          g.fillRect(x, y, w, h);
          g.fillStyle = 'rgba(40,32,22,0.6)';
          for (let k = 0; k < 4; k++) g.fillRect(x, y + (k * h) / 4, w, 2);
        } else {
          // Blown out: black, the plaster chipped round it and soot above
          g.fillStyle = '#121110';
          g.fillRect(x, y, w, h);
          const soot = g.createLinearGradient(0, y - bay * 0.35, 0, y);
          soot.addColorStop(0, 'rgba(20,18,16,0)');
          soot.addColorStop(1, 'rgba(20,18,16,0.55)');
          g.fillStyle = soot;
          g.fillRect(x - 4, y - bay * 0.35, w + 8, bay * 0.35);
        }
        g.fillStyle = 'rgba(80,74,64,0.8)'; // the sill
        g.fillRect(x - 5, y + h, w + 10, 4);
        // A streak of grime from the sill's corners
        const streak = g.createLinearGradient(0, y + h, 0, y + h + bay * 0.5);
        streak.addColorStop(0, 'rgba(70,62,50,0.35)');
        streak.addColorStop(1, 'rgba(70,62,50,0)');
        g.fillStyle = streak;
        g.fillRect(x - 4, y + h + 4, 5, bay * 0.5);
        g.fillRect(x + w - 1, y + h + 4, 5, bay * 0.5);
        // An AC unit hung beside some windows
        if (r() < 0.3) {
          const ax = col * bay + (r() < 0.5 ? bay * 0.06 : bay * 0.76), ay = y + h * 0.35;
          g.fillStyle = '#c9c6be';
          g.fillRect(ax, ay, bay * 0.18, bay * 0.13);
          g.fillStyle = 'rgba(60,58,54,0.7)';
          g.beginPath();
          g.arc(ax + bay * 0.09, ay + bay * 0.065, bay * 0.045, 0, Math.PI * 2);
          g.fill();
        }
      }
    }
    runoff(g, s, r, 22, '70,64,54', 0.3);
    cracks(g, s, r, 8, 'rgba(70,64,56,0.6)', 120, 1.2);
  }, 31);
}

export function blockWallTexture() {
  return make(512, (g, s, r) => {
    g.fillStyle = '#5a554c'; // mortar, dirty
    g.fillRect(0, 0, s, s);
    const rows = 4, cols = 2, bh = s / rows, bw = s / cols;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let c = -1; c < cols + 1; c++) {
        const shade = 112 + Math.floor(r() * 30);
        const x = c * bw + off + 5, y = row * bh + 5, w = bw - 10, h = bh - 10;
        g.fillStyle = `rgb(${shade + 8},${shade + 3},${shade - 10})`;
        g.fillRect(x, y, w, h);
        // A few blocks with broken corners and edges
        if (r() < 0.35) {
          g.fillStyle = 'rgba(70,66,58,0.9)';
          const cx = x + (r() < 0.5 ? 0 : w), cy = y + (r() < 0.5 ? 0 : h);
          g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + (cx === x ? 1 : -1) * (10 + r() * 24), cy); g.lineTo(cx, cy + (cy === y ? 1 : -1) * (8 + r() * 18)); g.closePath(); g.fill();
        }
      }
    }
    speckle(g, s, r, 12000, ['#6e695e', '#9a9486', '#5c584f', '#857f72'], 1, 2, 0.45);
    speckle(g, s, r, 700, ['#45413a'], 1, 3, 0.5);
    cracks(g, s, r, 6, 'rgba(40,37,32,0.65)', 120, 1.3);
    runoff(g, s, r, 18, '48,44,38', 0.3, 0.3, 1);
    blotches(g, s, r, 12, '#3f3a32', 0.22, 70);
  }, 11);
}

export function crateTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#6e5d45';
    g.fillRect(0, 0, s, s);
    // Planks, sun-greyed and dirty
    const planks = 5;
    for (let i = 0; i < planks; i++) {
      const shade = r() * 22 - 11;
      g.fillStyle = `rgb(${118 + shade},${100 + shade},${74 + shade})`;
      g.fillRect(0, (i * s) / planks + 1.5, s, s / planks - 3);
      g.strokeStyle = 'rgba(50,38,24,0.35)';
      g.lineWidth = 1;
      for (let k = 0; k < 8; k++) {
        const y = (i * s) / planks + r() * (s / planks);
        g.beginPath(); g.moveTo(0, y); g.bezierCurveTo(s * 0.3, y + 3, s * 0.6, y - 3, s, y + 1); g.stroke();
      }
      // A knot or two
      g.fillStyle = 'rgba(55,40,25,0.6)';
      g.beginPath(); g.ellipse(r() * s, (i + 0.5) * (s / planks), 4, 2.5, 0, 0, Math.PI * 2); g.fill();
    }
    // Frame and diagonal brace
    g.fillStyle = '#4e4130';
    const f = 20;
    g.fillRect(0, 0, s, f); g.fillRect(0, s - f, s, f); g.fillRect(0, 0, f, s); g.fillRect(s - f, 0, f, s);
    g.save();
    g.translate(s / 2, s / 2);
    g.rotate(-Math.PI / 4);
    g.fillStyle = '#5a4a35';
    g.fillRect(-s * 0.7, -10, s * 1.4, 20);
    g.restore();
    // Rusty nails with stains
    for (const x of [10, s - 10]) for (const y of [10, s / 2, s - 10]) {
      g.fillStyle = 'rgba(110,60,30,0.35)';
      g.fillRect(x - 1.5, y, 3, 14);
      g.fillStyle = '#3a2a1e';
      g.beginPath(); g.arc(x, y, 2.4, 0, Math.PI * 2); g.fill();
    }
    // A faded stencil, partly worn off
    g.fillStyle = 'rgba(30,28,22,0.4)';
    g.font = 'bold 26px monospace';
    g.textAlign = 'center';
    g.fillText('SUPPLY', s / 2, s * 0.3);
    g.font = 'bold 16px monospace';
    g.fillText('7.62 · 800', s / 2, s * 0.78);
    speckle(g, s, r, 2500, ['#8f7e64', '#5b4b37', '#a39276'], 1, 2, 0.35);
    runoff(g, s, r, 8, '50,40,28', 0.25, 0.2, 0.6);
    blotches(g, s, r, 6, '#3a2f22', 0.2, 40);
  }, 5);
}

export function containerTexture(color: number) {
  // Sun-faded paint: less colour and a little greyer than new
  const base = new THREE.Color(color).lerp(new THREE.Color(0x6a6152), 0.35);
  return make(512, (g, s, r) => {
    const hex = (c: THREE.Color) => `#${c.getHexString()}`;
    g.fillStyle = hex(base);
    g.fillRect(0, 0, s, s);
    const light = base.clone().offsetHSL(0, -0.05, 0.07);
    const dark = base.clone().offsetHSL(0, 0, -0.12);
    // Corrugation
    const band = 32;
    for (let x = 0; x < s; x += band) {
      const grd = g.createLinearGradient(x, 0, x + band, 0);
      grd.addColorStop(0, hex(dark));
      grd.addColorStop(0.35, hex(light));
      grd.addColorStop(0.65, hex(base));
      grd.addColorStop(1, hex(dark));
      g.fillStyle = grd;
      g.fillRect(x, 0, band, s);
    }
    // Faded, chalky patches
    blotches(g, s, r, 14, 'rgba(200,190,170,1)', 0.12, 90);
    // Paint peeled off down to the grey primer, then to rust
    chips(g, s, r, 22, 'rgba(120,112,100,0.95)', 'rgba(40,30,22,0.7)', 14);
    chips(g, s, r, 14, 'rgba(112,58,28,0.95)', 'rgba(50,25,12,0.7)', 10);
    // Rust: patches, and streaks running down from the seams and the top rail
    blotches(g, s, r, 16, 'rgba(120,58,24,1)', 0.35, 38);
    blotches(g, s, r, 10, 'rgba(70,35,16,1)', 0.3, 22);
    runoff(g, s, r, 26, '105,52,22', 0.55, 0.15, 0.7);
    speckle(g, s, r, 4000, ['#5a3a20', '#3a3a3a', '#8a5a30', '#6b4a2e'], 1, 2, 0.4);
    // Dents: soft shading
    blotches(g, s, r, 6, 'rgba(0,0,0,1)', 0.14, 30);
    // Rails, and dirt splashed up the bottom
    g.fillStyle = 'rgba(30,26,22,0.7)';
    g.fillRect(0, 0, s, 20);
    g.fillRect(0, s - 24, s, 24);
    runoff(g, s, r, 10, '90,45,20', 0.6, 0.05, 0.25);
    const dirt = g.createLinearGradient(0, s * 0.62, 0, s);
    dirt.addColorStop(0, 'rgba(120,95,60,0)');
    dirt.addColorStop(1, 'rgba(120,95,60,0.7)');
    g.fillStyle = dirt;
    g.fillRect(0, s * 0.62, s, s * 0.38);
  }, color & 0xffff);
}

export function sandbagTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#585038';
    g.fillRect(0, 0, s, s);
    const rows = 4, bh = s / rows, bw = s / 2;
    for (let row = 0; row < rows; row++) {
      const off = row % 2 ? bw / 2 : 0;
      for (let c = -1; c < 3; c++) {
        const x = c * bw + off, y = row * bh;
        const grd = g.createRadialGradient(x + bw / 2, y + bh / 2, 4, x + bw / 2, y + bh / 2, bw * 0.55);
        const t = r() * 18 - 9;
        grd.addColorStop(0, `rgb(${160 + t},${146 + t},${106 + t})`);
        grd.addColorStop(1, `rgb(${98 + t},${88 + t},${62 + t})`);
        g.fillStyle = grd;
        g.beginPath();
        g.roundRect(x + 3, y + 3, bw - 6, bh - 6, 14);
        g.fill();
        // Tie seam
        g.strokeStyle = 'rgba(60,50,32,0.6)';
        g.beginPath(); g.moveTo(x + bw - 18, y + 8); g.lineTo(x + bw - 18, y + bh - 8); g.stroke();
        // Now and then a torn bag with sand spilling
        if (r() < 0.2) {
          g.fillStyle = 'rgba(40,32,20,0.8)';
          const tx = x + 20 + r() * (bw - 50), ty = y + 15 + r() * (bh - 35);
          g.beginPath(); g.ellipse(tx, ty, 8, 4, r(), 0, Math.PI * 2); g.fill();
          g.fillStyle = 'rgba(190,160,110,0.7)';
          g.beginPath(); g.ellipse(tx, ty + 8, 10, 6, 0, 0, Math.PI * 2); g.fill();
        }
      }
    }
    // The weave of the hessian, and dirt
    g.strokeStyle = 'rgba(40,34,22,0.12)';
    g.lineWidth = 1;
    for (let i = 0; i < s; i += 3) {
      g.beginPath(); g.moveTo(i, 0); g.lineTo(i, s); g.stroke();
      g.beginPath(); g.moveTo(0, i); g.lineTo(s, i); g.stroke();
    }
    speckle(g, s, r, 3500, ['#7a6d4c', '#b0a07a', '#5a5038'], 1, 2, 0.4);
    blotches(g, s, r, 10, '#3d3524', 0.22, 40);
  }, 9);
}

export function barrierTexture() {
  return make(256, (g, s, r) => {
    g.fillStyle = '#a19d92';
    g.fillRect(0, 0, s, s);
    speckle(g, s, r, 6000, ['#8e8a80', '#b3afa4', '#7c786f'], 1, 2, 0.5);
    blotches(g, s, r, 14, '#6e6a61', 0.28, 50);
    // Hazard band near the top, faded and scraped
    const top = s * 0.12, h = s * 0.16;
    g.save();
    g.beginPath(); g.rect(0, top, s, h); g.clip();
    g.fillStyle = '#b8902e';
    g.fillRect(0, top, s, h);
    g.fillStyle = '#2a2824';
    for (let x = -s; x < s * 2; x += 48) {
      g.beginPath();
      g.moveTo(x, top + h); g.lineTo(x + 24, top + h); g.lineTo(x + 24 + h, top); g.lineTo(x + h, top);
      g.closePath(); g.fill();
    }
    blotches(g, s, r, 8, 'rgba(170,165,152,1)', 0.45, 18); // paint scraped off
    g.restore();
    chips(g, s, r, 10, 'rgba(176,170,158,0.9)', 'rgba(55,52,46,0.7)', 10);
    cracks(g, s, r, 4, 'rgba(45,42,38,0.6)', 70, 1.1);
    runoff(g, s, r, 10, '60,56,48', 0.3, 0.3, 0.9);
    speckle(g, s, r, 900, ['#5a564e'], 1, 3, 0.45);
  }, 13);
}

/** A tuft of dry grass, on a clear background (alpha), for crossed cards on the ground. */
export function grassTexture() {
  const t = make(128, (g, s, r) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 46; i++) {
      const x0 = s * (0.3 + r() * 0.4), len = s * (0.35 + r() * 0.6), lean = (r() - 0.5) * s * 0.6;
      const c = 150 + Math.floor(r() * 60); // straw, sun-bleached
      g.strokeStyle = `rgb(${c},${Math.floor(c * 0.86)},${Math.floor(c * 0.55)})`;
      g.lineWidth = 1 + r() * 1.5;
      g.beginPath();
      g.moveTo(x0, s);
      g.quadraticCurveTo(x0 + lean * 0.3, s - len * 0.6, x0 + lean, s - len);
      g.stroke();
    }
  }, 17);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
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
 * The scorch a grenade leaves where it went off: a sooty, uneven burn darkest at the centre, with
 * streaks and pocks from the fragments thrown out low across the surface. Transparent round the
 * edge; everything stays within 0.48 of the size from the centre. Each `seed` gives a different one.
 */
export function scorchTexture(seed: number) {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const r = rng(seed);
  const mid = s / 2;
  // An uneven burn: soot blotches over a soft dark centre
  const base = g.createRadialGradient(mid, mid, 0, mid, mid, s * 0.36);
  base.addColorStop(0, 'rgba(14,12,10,0.95)');
  base.addColorStop(0.35, 'rgba(22,19,15,0.85)');
  base.addColorStop(0.7, 'rgba(35,30,24,0.45)');
  base.addColorStop(1, 'rgba(40,34,26,0)');
  g.fillStyle = base;
  g.fillRect(0, 0, s, s);
  for (let i = 0; i < 26; i++) {
    const a = r() * Math.PI * 2, d = r() * s * 0.2, rad = s * (0.04 + r() * 0.09);
    const x = mid + Math.cos(a) * d, y = mid + Math.sin(a) * d;
    const grd = g.createRadialGradient(x, y, 0, x, y, rad);
    grd.addColorStop(0, `rgba(10,9,8,${0.35 + r() * 0.3})`);
    grd.addColorStop(1, 'rgba(10,9,8,0)');
    g.fillStyle = grd;
    g.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  // Streaks from the fragments, thin and fading outwards
  g.lineCap = 'round';
  for (let i = 0; i < 70; i++) {
    const a = r() * Math.PI * 2;
    const d0 = s * (0.06 + r() * 0.1), d1 = d0 + s * (0.08 + r() * 0.26);
    const end = Math.min(d1, s * 0.47);
    const grd = g.createLinearGradient(mid + Math.cos(a) * d0, mid + Math.sin(a) * d0, mid + Math.cos(a) * end, mid + Math.sin(a) * end);
    grd.addColorStop(0, `rgba(16,14,12,${0.45 + r() * 0.35})`);
    grd.addColorStop(1, 'rgba(16,14,12,0)');
    g.strokeStyle = grd;
    g.lineWidth = 0.8 + r() * 2.2;
    g.beginPath();
    g.moveTo(mid + Math.cos(a) * d0, mid + Math.sin(a) * d0);
    g.lineTo(mid + Math.cos(a) * end, mid + Math.sin(a) * end);
    g.stroke();
  }
  // Pocks where fragments struck
  for (let i = 0; i < 90; i++) {
    const a = r() * Math.PI * 2, d = s * (0.1 + Math.sqrt(r()) * 0.36);
    g.fillStyle = `rgba(12,11,10,${0.4 + r() * 0.5})`;
    g.beginPath();
    g.arc(mid + Math.cos(a) * d, mid + Math.sin(a) * d, 0.6 + r() * 1.6, 0, Math.PI * 2);
    g.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * A blood splatter for walls and floors, the way gunshot spatter really lands: a thick, almost
 * black core that thins to red at its edge, spines thrown out from it, elongated drops with tails
 * pointing away from the centre, and a fine spray of tiny dots (most of a high-speed spatter is
 * mist-fine). Alpha follows thickness, so thin blood lets the surface show through. Transparent
 * around the edge; everything stays within 0.45 of the size from the centre. Each `seed` gives a
 * different shape.
 */
export function bloodSplatTexture(seed: number) {
  const s = 256;
  const c = document.createElement('canvas');
  c.width = c.height = s;
  const g = c.getContext('2d')!;
  const r = rng(seed);
  const mid = s / 2;
  const reach = s * 0.45;
  // Thin film is redder and see-through, thick blood nearly black and opaque
  const blood = (thick: number, a: number) => {
    const k = Math.min(1, Math.max(0, thick));
    const red = Math.round(150 - k * 72 + (r() - 0.5) * 12);
    return `rgba(${red},${Math.round(12 - k * 7)},${Math.round(11 - k * 6)},${a})`;
  };
  const at = (a: number, d: number) => [mid + Math.cos(a) * d, mid + Math.sin(a) * d] as const;

  // 1. Fine spray: many tiny dots, densest near the core
  for (let i = 0; i < 420; i++) {
    const a = r() * Math.PI * 2;
    const d = reach * (0.12 + 0.88 * Math.pow(r(), 0.75));
    const [x, y] = at(a, d);
    g.fillStyle = blood(0.35, 0.45 + r() * 0.45);
    g.beginPath();
    g.arc(x, y, 0.5 + r() * 1.3, 0, Math.PI * 2);
    g.fill();
  }
  // 2. Drops with tails: ellipses stretched along the way they flew, a thin tail beyond them
  for (let i = 0; i < 46; i++) {
    const a = r() * Math.PI * 2;
    const d = reach * (0.3 + r() * 0.6);
    const w = s * (0.006 + r() * 0.014);
    const len = w * (1.6 + r() * 1.6);
    const [x, y] = at(a, Math.min(d, reach - len * 2.2));
    g.save();
    g.translate(x, y);
    g.rotate(a);
    g.fillStyle = blood(0.55, 0.8 + r() * 0.2);
    g.beginPath();
    g.ellipse(0, 0, len, w, 0, 0, Math.PI * 2);
    g.fill();
    g.beginPath(); // the tail: a thin wedge in the direction of travel
    g.moveTo(len * 0.6, -w * 0.45);
    g.lineTo(len * (1.6 + r() * 0.6), 0);
    g.lineTo(len * 0.6, w * 0.45);
    g.fill();
    g.restore();
  }
  // 3. Spines: a few streaks thrown out from the core, thinning to a point
  for (let i = 0; i < 9; i++) {
    const a = r() * Math.PI * 2;
    const from = s * (0.08 + r() * 0.06);
    const to = reach * (0.32 + r() * 0.4);
    const w = s * (0.008 + r() * 0.014);
    g.save();
    g.translate(mid, mid);
    g.rotate(a);
    g.fillStyle = blood(0.7, 0.85 + r() * 0.15);
    g.beginPath();
    g.moveTo(from, -w);
    g.quadraticCurveTo((from + to) / 2, -w * 0.35, to, 0);
    g.quadraticCurveTo((from + to) / 2, w * 0.35, from, w);
    g.fill();
    if (r() < 0.5) {
      g.beginPath();
      g.arc(to, 0, w * (0.5 + r() * 0.5), 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
  }
  // 4. The core: overlapping lobes, an uneven thin rim first, then thicker blood inside
  for (let pass = 0; pass < 2; pass++) {
    for (let i = 0; i < 16; i++) {
      const a = r() * Math.PI * 2;
      const d = r() * s * (pass ? 0.09 : 0.14);
      const [x, y] = at(a, d);
      g.fillStyle = blood(pass ? 0.85 : 0.5, pass ? 0.95 : 0.88);
      g.beginPath();
      g.ellipse(x, y, s * (0.05 + r() * 0.07) * (pass ? 0.8 : 1), s * (0.04 + r() * 0.06) * (pass ? 0.8 : 1), r() * Math.PI, 0, Math.PI * 2);
      g.fill();
    }
  }
  // 5. Thickest in the middle: darken what is already drawn towards the centre
  g.globalCompositeOperation = 'source-atop';
  const grd = g.createRadialGradient(mid, mid, 0, mid, mid, s * 0.2);
  grd.addColorStop(0, 'rgba(30,0,0,0.45)');
  grd.addColorStop(1, 'rgba(30,0,0,0)');
  g.fillStyle = grd;
  g.fillRect(0, 0, s, s);
  g.globalCompositeOperation = 'source-over';
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/**
 * Blood running down a wall from a splatter: a thin trail, a little wider where it leaves the
 * splatter, ending in a heavier bead. The top of the texture is where it starts.
 */
export function bloodDripTexture() {
  const w = 32, h = 128;
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('2d')!;
  const cx = w / 2;
  g.fillStyle = 'rgba(88,6,5,0.95)';
  g.beginPath();
  g.moveTo(cx - w * 0.36, 0);
  g.quadraticCurveTo(cx - w * 0.14, h * 0.18, cx - w * 0.16, h * 0.86);
  g.lineTo(cx + w * 0.16, h * 0.86);
  g.quadraticCurveTo(cx + w * 0.14, h * 0.18, cx + w * 0.36, 0);
  g.fill();
  g.beginPath(); // the bead at the bottom
  g.ellipse(cx, h * 0.88, w * 0.27, h * 0.1, 0, 0, Math.PI * 2);
  g.fill();
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/**
 * Desert camouflage for uniforms: a tan base with overlapping blotches of brown, olive and pale
 * sand, and a few small dark ones, then the wear of the field: grime, sweat and oil stains, pale
 * patches where it is sun-bleached or rubbed, and `dust` (0..1) of fine sand ground into it (the
 * trousers get more). 512 px for CAMO_TILE metres (Soldier.ts); tiles seamlessly.
 */
export function camoTexture(dust = 0) {
  return make(
    512,
    (g, s, r) => {
      g.fillStyle = '#a3936e';
      g.fillRect(0, 0, s, s);
      const blob = (color: string, n: number, size: number) => {
        g.fillStyle = color;
        for (let i = 0; i < n; i++) {
          const cx = r() * s, cy = r() * s;
          // An irregular blob: a cluster of overlapping ellipses, drawn wrapped so the texture tiles
          for (let k = 0; k < 5; k++) {
            const x = cx + (r() - 0.5) * size * 1.4, y = cy + (r() - 0.5) * size;
            const rx = size * (0.25 + r() * 0.35), ry = size * (0.2 + r() * 0.3), a = r() * Math.PI;
            for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
              g.beginPath();
              g.ellipse(x + ox, y + oy, rx, ry, a, 0, Math.PI * 2);
              g.fill();
            }
          }
        }
      };
      // The pattern at the size it had on a 256 px tile of half the size: four times the blobs
      blob('#b9aa84', 72, 34);
      blob('#86734f', 64, 32);
      blob('#7a7651', 48, 28);
      blob('#958560', 48, 24);
      blob('#5e5039', 56, 10);
      speckle(g, s, r, 3600, ['#7a6b4d', '#b4a57f', '#8a7b58'], 1, 2, 0.3);
      // Wear: grime and stains, sun-bleached patches, then the dust
      blotches(g, s, r, 26, 'rgba(48,38,26,1)', 0.16, 70);
      blotches(g, s, r, 40, 'rgba(60,48,34,1)', 0.14, 22);
      blotches(g, s, r, 22, 'rgba(214,202,172,1)', 0.12, 80);
      blotches(g, s, r, Math.round(10 + 40 * dust), 'rgba(196,178,140,1)', 0.12 + 0.2 * dust, 60);
      speckle(g, s, r, Math.round(2500 + 6000 * dust), ['#c9b994', '#d8c9a5', '#6b5b43'], 1, 2, 0.18 + 0.12 * dust);
    },
    9,
  );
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
