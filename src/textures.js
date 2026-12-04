// Procedurally generated canvas textures (no image downloads needed).
import * as THREE from 'three';

function canvasTex(size, draw) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const g = c.getContext('2d');
  draw(g, size);
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

// draw a shape at (x,y) plus wrapped copies so the texture tiles seamlessly
function wrapped(s, x, y, r, fn) {
  for (const ox of [-s, 0, s]) for (const oy of [-s, 0, s]) {
    const px = x + ox, py = y + oy;
    if (px + r < 0 || px - r > s || py + r < 0 || py - r > s) continue;
    fn(px, py);
  }
}

function speckle(g, s, count, rMin, rMax, colorFn) {
  for (let i = 0; i < count; i++) {
    const x = Math.random() * s, y = Math.random() * s;
    const r = rMin + Math.random() * (rMax - rMin);
    g.fillStyle = colorFn();
    wrapped(s, x, y, r, (px, py) => { g.beginPath(); g.arc(px, py, r, 0, Math.PI * 2); g.fill(); });
  }
}

export function rock(base = '#4a4038') {
  return canvasTex(256, (g, s) => {
    g.fillStyle = base; g.fillRect(0, 0, s, s);
    speckle(g, s, 900, 2, 14, () => Math.random() < 0.5
      ? `rgba(130,115,95,${Math.random() * 0.18})`
      : `rgba(8,6,4,${Math.random() * 0.3})`);
    speckle(g, s, 2500, 0.5, 1.6, () => `rgba(0,0,0,${Math.random() * 0.5})`);
    g.lineWidth = 1.5;
    for (let i = 0; i < 14; i++) {
      g.strokeStyle = `rgba(0,0,0,${0.3 + Math.random() * 0.4})`;
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (Math.random() - 0.5) * 50; y += Math.random() * 30; g.lineTo(x, y); }
      g.stroke();
    }
  });
}

export function dirt() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#2e2620'; g.fillRect(0, 0, s, s);
    speckle(g, s, 700, 3, 18, () => Math.random() < 0.5
      ? `rgba(90,75,60,${Math.random() * 0.2})` : `rgba(0,0,0,${Math.random() * 0.25})`);
    speckle(g, s, 3000, 0.5, 1.8, () => Math.random() < 0.5
      ? `rgba(120,100,80,${Math.random() * 0.4})` : `rgba(0,0,0,${Math.random() * 0.5})`);
  });
}

export function brick(mortar = '#1c1a1e', colors = ['#4b4650', '#55505a', '#3f3a44', '#5c5560']) {
  return canvasTex(256, (g, s) => {
    g.fillStyle = mortar; g.fillRect(0, 0, s, s);
    const rows = 8, cols = 4, bh = s / rows, bw = s / cols;
    for (let r = 0; r < rows; r++) {
      const off = (r % 2) * bw / 2;
      for (let c = -1; c < cols; c++) {
        g.fillStyle = colors[(Math.random() * colors.length) | 0];
        g.fillRect(c * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    speckle(g, s, 2500, 0.5, 2, () => `rgba(0,0,0,${Math.random() * 0.35})`);
    speckle(g, s, 300, 4, 12, () => `rgba(20,40,20,${Math.random() * 0.12})`); // moss
  });
}

export function stoneTiles() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#16141a'; g.fillRect(0, 0, s, s);
    const n = 2, w = s / n;
    for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const v = 50 + Math.random() * 20;
      g.fillStyle = `rgb(${v},${v - 4},${v + 6})`;
      g.fillRect(x * w + 3, y * w + 3, w - 6, w - 6);
    }
    speckle(g, s, 2500, 0.5, 2, () => `rgba(0,0,0,${Math.random() * 0.4})`);
  });
}

export function carpet() {
  return canvasTex(128, (g, s) => {
    g.fillStyle = '#4e0910'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#b08a2e';
    g.fillRect(6, 0, 6, s); g.fillRect(s - 12, 0, 6, s);
    g.strokeStyle = 'rgba(176,138,46,0.6)'; g.lineWidth = 3;
    g.beginPath(); g.moveTo(s / 2, 10); g.lineTo(s - 30, s / 2); g.lineTo(s / 2, s - 10); g.lineTo(30, s / 2); g.closePath(); g.stroke();
    speckle(g, s, 800, 0.5, 1.2, () => `rgba(0,0,0,${Math.random() * 0.4})`);
  });
}

export function marble() {
  return canvasTex(256, (g, s) => {
    const h = s / 2;
    for (let y = 0; y < 2; y++) for (let x = 0; x < 2; x++) {
      g.fillStyle = (x + y) % 2 ? '#1a1518' : '#d9d2c5';
      g.fillRect(x * h, y * h, h, h);
    }
    for (let i = 0; i < 18; i++) {
      g.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,255,255' : '90,80,80'},${0.15 + Math.random() * 0.2})`;
      g.lineWidth = 0.5 + Math.random() * 1.5;
      let x = Math.random() * s, y = Math.random() * s;
      g.beginPath(); g.moveTo(x, y);
      for (let k = 0; k < 8; k++) { x += (Math.random() - 0.3) * 30; y += (Math.random() - 0.5) * 30; g.lineTo(x, y); }
      g.stroke();
    }
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2; g.strokeRect(0, 0, s, s);
    g.beginPath(); g.moveTo(h, 0); g.lineTo(h, s); g.moveTo(0, h); g.lineTo(s, h); g.stroke();
  });
}

export function damask() {
  return canvasTex(256, (g, s) => {
    g.fillStyle = '#3a0c16'; g.fillRect(0, 0, s, s);
    g.fillStyle = 'rgba(190,140,60,0.18)';
    for (let y = 0; y < 4; y++) for (let x = 0; x < 4; x++) {
      const cx = x * 64 + (y % 2) * 32 + 16, cy = y * 48 + 20;
      g.beginPath(); g.moveTo(cx, cy - 14); g.lineTo(cx + 9, cy); g.lineTo(cx, cy + 14); g.lineTo(cx - 9, cy); g.closePath(); g.fill();
    }
    // wainscot (lower third)
    g.fillStyle = '#24140c'; g.fillRect(0, s * 0.74, s, s * 0.26);
    g.fillStyle = '#b08a2e'; g.fillRect(0, s * 0.74, s, 4);
    g.strokeStyle = 'rgba(0,0,0,0.5)'; g.lineWidth = 2;
    for (let x = 0; x < 4; x++) g.strokeRect(x * 64 + 6, s * 0.78, 52, s * 0.18);
  });
}

export function wood() {
  return canvasTex(128, (g, s) => {
    g.fillStyle = '#3b2414'; g.fillRect(0, 0, s, s);
    for (let i = 0; i < 5; i++) {
      g.fillStyle = `rgb(${55 + Math.random() * 20},${33 + Math.random() * 12},${18 + Math.random() * 8})`;
      g.fillRect(i * s / 5 + 1, 0, s / 5 - 2, s);
    }
    for (let i = 0; i < 60; i++) {
      g.strokeStyle = `rgba(0,0,0,${Math.random() * 0.3})`;
      const x = Math.random() * s; g.beginPath(); g.moveTo(x, 0); g.lineTo(x + (Math.random() - 0.5) * 6, s); g.stroke();
    }
    g.fillStyle = '#222'; g.fillRect(0, s * 0.18, s, 8); g.fillRect(0, s * 0.75, s, 8);
  });
}

export function banner() {
  return canvasTex(128, (g, s) => {
    g.fillStyle = '#2a0f3a'; g.fillRect(0, 0, s, s);
    g.fillStyle = '#b08a2e'; g.fillRect(0, 0, 6, s); g.fillRect(s - 6, 0, 6, s);
    // skull
    g.fillStyle = '#d8d0c0';
    g.beginPath(); g.arc(s / 2, s * 0.42, 26, 0, Math.PI * 2); g.fill();
    g.fillRect(s / 2 - 16, s * 0.5, 32, 22);
    g.fillStyle = '#2a0f3a';
    g.beginPath(); g.arc(s / 2 - 10, s * 0.42, 7, 0, Math.PI * 2); g.arc(s / 2 + 10, s * 0.42, 7, 0, Math.PI * 2); g.fill();
    g.fillRect(s / 2 - 2, s * 0.5, 4, 6);
    for (let i = 0; i < 4; i++) g.fillRect(s / 2 - 12 + i * 8, s * 0.6, 3, 10);
  });
}

export function glow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grd.addColorStop(0, 'rgba(255,255,255,1)');
  grd.addColorStop(0.25, 'rgba(255,255,255,0.55)');
  grd.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}
