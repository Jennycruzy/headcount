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

const FILLER = new Set('the and for with from that this when have into your their over under about than then them they what which while where more most some such only also each other new able want need make makes using used uses via per get gets set sets one two all any not can cant should would could may might will ability allow allows add adds option options support supports feature features issue issues jira confluence project projects user users page pages field fields as type types managed cloud team teams multiple site status'.split(' '));
const wordsOf = (t) => (String(t || '').toLowerCase().match(/[a-z]{3,}/g) || []).filter((w) => !FILLER.has(w));

/** Groups unit vectors into k themes: farthest-first start, then a few rounds of nearest-centre assignment. Same input, same groups. */
function groupVectors(vecs, k) {
  const n = vecs.length; const dim = vecs[0].length;
  const dot = (a, b) => { let d = 0; for (let i = 0; i < dim; i++) d += a[i] * b[i]; return d; };
  let centres = [Float64Array.from(vecs[0])];
  while (centres.length < k) {
    let best = -1; let bd = Infinity;
    for (let i = 0; i < n; i++) { const near = Math.max(...centres.map((c) => dot(c, vecs[i]))); if (near < bd) { bd = near; best = i; } }
    centres.push(Float64Array.from(vecs[best]));
  }
  let group = new Array(n).fill(0);
  for (let round = 0; round < 12; round++) {
    group = vecs.map((v) => { let b = 0; let bs = -Infinity; centres.forEach((c, j) => { const sc = dot(c, v); if (sc > bs) { bs = sc; b = j; } }); return b; });
    centres = centres.map((c, j) => {
      const sum = new Float64Array(dim); let m = 0;
      group.forEach((g, i) => { if (g === j) { m += 1; for (let d = 0; d < dim; d++) sum[d] += vecs[i][d]; } });
      if (!m) return c;
      const norm = Math.sqrt(sum.reduce((a, x) => a + x * x, 0)) || 1;
      return sum.map((x) => x / norm);
    });
  }
  return group;
}

/** The two or three title words that most set a theme apart from the rest (frequent inside it, rare outside). */
function labelFor(members, titles, all) {
  const inside = new Map(); const overall = new Map();
  for (const t of all) for (const w of new Set(wordsOf(t))) overall.set(w, (overall.get(w) || 0) + 1);
  for (const i of members) for (const w of new Set(wordsOf(titles[i]))) inside.set(w, (inside.get(w) || 0) + 1);
  const total = all.length;
  const scored = [...inside].filter(([, c]) => c >= 2).map(([w, c]) => [w, (c / members.length) * Math.log(1 + total / overall.get(w)) * Math.sqrt(c)]).sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
  return scored.slice(0, 3).map(([w]) => w).join(' · ');
}

/**
 * Like layoutPoints, but the themes are visible: ideas are grouped by meaning, each group is pulled together around its centre,
 * and the centres are pushed apart until the groups stop touching. Returns the points (each with its group) and the groups
 * (a short label from the most telling title words, a centre and a radius, all in the same -1..1 space).
 */
function layoutClusters(vecs, titles, { groups, gap = 0.012, spread = 1.5, tighten = 0.62, margin = 0.07 } = {}) {
  const n = vecs.length;
  if (!n) return { points: [], clusters: [] };
  const k = Math.max(1, Math.min(groups || Math.round(n / 34), 12, n));
  const group = k > 1 ? groupVectors(vecs, k) : new Array(n).fill(0);
  const flat = layoutPoints(vecs, { gap: 0, passes: 0 });
  const centre = Array.from({ length: k }, (_, j) => {
    const m = group.map((g, i) => (g === j ? i : -1)).filter((i) => i >= 0);
    return { j, m, x: m.reduce((a, i) => a + flat[i].x, 0) / Math.max(1, m.length), y: m.reduce((a, i) => a + flat[i].y, 0) / Math.max(1, m.length) };
  }).filter((c) => c.m.length);
  for (const c of centre) { c.x *= spread; c.y *= spread; }
  const pts = flat.map((p, i) => { const c = centre.find((x) => x.j === group[i]); const ox = c.x / spread; const oy = c.y / spread; return { x: c.x + (p.x - ox) * tighten, y: c.y + (p.y - oy) * tighten, g: group[i] }; });
  const radius = (c) => Math.max(0.05, ...c.m.map((i) => Math.hypot(pts[i].x - c.x, pts[i].y - c.y)));
  for (let pass = 0; pass < 60; pass++) {
    let moved = false;
    for (let a = 0; a < centre.length; a++) for (let b = a + 1; b < centre.length; b++) {
      const A = centre[a]; const B = centre[b];
      const need = Math.min(radius(A), 0.4) + Math.min(radius(B), 0.4) + margin;
      const dx = B.x - A.x; const dy = B.y - A.y; const d = Math.hypot(dx, dy) || 1e-6;
      if (d >= need) continue;
      const push = (need - d) / 2; const ux = dx / d || Math.cos(a); const uy = dy / d || Math.sin(a);
      for (const i of A.m) { pts[i].x -= ux * push; pts[i].y -= uy * push; }
      for (const i of B.m) { pts[i].x += ux * push; pts[i].y += uy * push; }
      A.x -= ux * push; A.y -= uy * push; B.x += ux * push; B.y += uy * push;
      moved = true;
    }
    if (!moved) break;
  }
  const span = Math.max(...pts.map((p) => Math.max(Math.abs(p.x), Math.abs(p.y)))) || 1;
  for (const p of pts) { p.x /= span; p.y /= span; }
  // Ideas inside one group must not sit on top of each other either.
  const min2 = gap * gap;
  for (let pass = 0; pass < 24; pass++) {
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const dx = pts[j].x - pts[i].x; const dy = pts[j].y - pts[i].y; const d2 = dx * dx + dy * dy;
      if (d2 >= min2) continue;
      const d = Math.sqrt(d2) || 1e-6; const push = (gap - d) / 2;
      const ux = d2 ? dx / d : Math.cos(i); const uy = d2 ? dy / d : Math.sin(i);
      pts[i].x -= ux * push; pts[i].y -= uy * push; pts[j].x += ux * push; pts[j].y += uy * push;
    }
  }
  const r3 = (v) => Math.round(Math.max(-1, Math.min(1, v)) * 1000) / 1000;
  const clusters = centre.map((c, idx) => {
    const cx = c.m.reduce((a, i) => a + pts[i].x, 0) / c.m.length; const cy = c.m.reduce((a, i) => a + pts[i].y, 0) / c.m.length;
    return { id: idx, label: labelFor(c.m, titles, titles), x: r3(cx), y: r3(cy), r: Math.round(Math.max(0.04, ...c.m.map((i) => Math.hypot(pts[i].x - cx, pts[i].y - cy))) * 1000) / 1000, n: c.m.length, j: c.j };
  });
  const idOf = new Map(clusters.map((c) => [c.j, c.id]));
  return { points: pts.map((p) => ({ x: r3(p.x), y: r3(p.y), c: idOf.get(p.g) })), clusters: clusters.map(({ j, ...rest }) => rest) };
}

module.exports = { layoutPoints, layoutClusters };
