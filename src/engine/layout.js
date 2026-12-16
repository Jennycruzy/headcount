'use strict';
// Places ideas on the Map: ideas that mean similar things sit close. Two-dimensional projection of the idea vectors
// (the two directions with the most spread), then a few passes that push overlapping points apart.

function powerAxis(rows, dim, avoid) {
  let v = Float64Array.from({ length: dim }, (_, i) => Math.sin(i * 12.9898 + 1.7));
  for (let it = 0; it < 40; it++) {
    const next = new Float64Array(dim);
    for (const r of rows) {
      let d = 0; for (let i = 0; i < dim; i++) d += r[i] * v[i];
      for (let i = 0; i < dim; i++) next[i] += d * r[i];
    }
    if (avoid) { let d = 0; for (let i = 0; i < dim; i++) d += next[i] * avoid[i]; for (let i = 0; i < dim; i++) next[i] -= d * avoid[i]; }
    let n = 0; for (let i = 0; i < dim; i++) n += next[i] * next[i];
    n = Math.sqrt(n) || 1;
    for (let i = 0; i < dim; i++) next[i] /= n;
    v = next;
  }
  return v;
}

/** @param {Float32Array[]} vecs @returns {{x:number,y:number}[]} points in [-1, 1] */
function layoutPoints(vecs, { gap = 0.012, passes = 24 } = {}) {
  const n = vecs.length;
  if (!n) return [];
  const dim = vecs[0].length;
  const mean = new Float64Array(dim);
  for (const v of vecs) for (let i = 0; i < dim; i++) mean[i] += v[i] / n;
  const rows = vecs.map((v) => Float64Array.from(v, (x, i) => x - mean[i]));
  const a = powerAxis(rows, dim, null);
  const b = powerAxis(rows, dim, a);
  const pts = rows.map((r) => { let x = 0; let y = 0; for (let i = 0; i < dim; i++) { x += r[i] * a[i]; y += r[i] * b[i]; } return { x, y }; });
  const span = (k) => Math.max(...pts.map((p) => Math.abs(p[k]))) || 1;
  const sx = span('x'); const sy = span('y');
  for (const p of pts) { p.x /= sx; p.y /= sy; }
  const min2 = gap * gap;
  for (let pass = 0; pass < passes; pass++) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = pts[j].x - pts[i].x; const dy = pts[j].y - pts[i].y; const d2 = dx * dx + dy * dy;
      if (d2 >= min2) continue;
      const d = Math.sqrt(d2) || 1e-6; const push = (gap - d) / 2;
      const ux = d2 ? dx / d : Math.cos(i); const uy = d2 ? dy / d : Math.sin(i);
      pts[i].x -= ux * push; pts[i].y -= uy * push; pts[j].x += ux * push; pts[j].y += uy * push;
    }
  }
  return pts.map((p) => ({ x: Math.round(Math.max(-1, Math.min(1, p.x)) * 1000) / 1000, y: Math.round(Math.max(-1, Math.min(1, p.y)) * 1000) / 1000 }));
}

module.exports = { layoutPoints };
