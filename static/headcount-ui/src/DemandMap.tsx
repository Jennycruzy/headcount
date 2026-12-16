import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';

export type MapIdea = { k: string; t: string; x: number; y: number; born: number; p0: number; p1: number; v0: number; v1: number };
/** kind 0: closed into an idea, 1: incoming (waiting in the queue), 2: closed through a chain of closed requests */
export type MapDot = { idea: number; kind: 0 | 1 | 2; born: number; order: number };
export type MapCluster = { id: number; label: string; x: number; y: number; r: number; n: number };
export type MapMark = { idx: number; text: string };
export type Lane = { kind: 0 | 1 | 2; label: string; count: number; note: string };
export type MapProps = {
  ideas: MapIdea[];
  dots: MapDot[];
  recover: number; // 0 before Recover, 1 after
  unit: 'people' | 'votes';
  now: number; // time-lapse position, 1 = today
  load: number; // share of the backlog written so far
  reduced: boolean;
  labelIdx: number[];
  labelText: (i: number) => string;
  onPick: (i: number) => void;
  clusters: MapCluster[];
  marks: MapMark[];
  lanes: Lane[];
};

const WORLD_W = 1000;
const LEFT = -320; const SPAN = 760;
// Where each kind of request waits at the left edge, as a share of the map height from the middle (top is +0.5).
const LANE_Y: [number, number][] = [[0.30, 0.08], [-0.02, -0.12], [-0.22, -0.38]]; // by kind: 0 closed, 2 chain, 1 incoming -> see laneOf
const laneOf = (kind: number) => (kind === 0 ? LANE_Y[0] : kind === 2 ? LANE_Y[1] : LANE_Y[2]);
const LANE_X0 = -478; const LANE_W = 86;
export const LANE_COLORS = ['#6fb8ff', '#ff8f70', '#b9a6ff'];
export const laneColor = (kind: number) => (kind === 0 ? LANE_COLORS[0] : kind === 1 ? LANE_COLORS[1] : LANE_COLORS[2]);
type Box = { x0: number; y0: number; x1: number; y1: number };
const hit = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1;
let measureCtx: CanvasRenderingContext2D | null | undefined;
/** Width of a label in pixels at the map's label size. */
function textWidth(text: string, px: number, weight = 400): number {
  if (measureCtx === undefined) measureCtx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null;
  if (!measureCtx) return text.length * px * 0.56;
  measureCtx.font = `${weight} ${px}px system-ui, sans-serif`;
  return measureCtx.measureText(text).width;
}
const BAR_H = 54; // the controls along the top (Recover, Count by, the size legend) and the time-lapse along the bottom
const rnd = (n: number) => { const s = Math.sin(n * 127.1 + 311.7) * 43758.5453; return s - Math.floor(s); };

const FS = `varying vec3 vC; varying float vA; void main(){ float d=length(gl_PointCoord-0.5); if(d>0.5||vA<=0.0) discard; gl_FragColor=vec4(vC,(0.5-d)*1.6*vA); }`;

export function DemandMap(props: MapProps) {
  const host = useRef<HTMLDivElement>(null);
  const propsRef = useRef(props);
  propsRef.current = props;
  const api = useRef<{ dirty: () => void; toCss: (i: number) => [number, number]; xy: (x: number, y: number) => [number, number]; scale: () => [number, number] } | null>(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [gl, setGl] = useState<'pending' | 'ok' | 'none'>('pending');
  const [tip, setTip] = useState<{ x: number; y: number; i: number } | null>(null);
  const n = props.ideas.length;

  useEffect(() => {
    const el = host.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  // Build the scene once per set of ideas and dots.
  const sig = useMemo(() => `${props.ideas.length}:${props.dots.length}:${props.ideas[0]?.k}`, [props.ideas, props.dots]);
  useEffect(() => {
    const el = host.current;
    if (!el) return;
    let renderer: THREE.WebGLRenderer;
    try { renderer = new THREE.WebGLRenderer({ antialias: false, powerPreference: 'high-performance' }); } catch { setGl('none'); return; }
    setGl('ok');
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    renderer.setPixelRatio(dpr);
    renderer.setClearColor(0x0b0f17, 1);
    renderer.domElement.setAttribute('aria-hidden', 'true');
    el.prepend(renderer.domElement);
    const scene = new THREE.Scene();
    const cam = new THREE.OrthographicCamera(-WORLD_W / 2, WORLD_W / 2, 300, -300, -10, 10);
    const { ideas, dots } = propsRef.current;
    const nI = ideas.length; const nD = dots.length;
    const mat = (vs: string, uniforms: Record<string, THREE.IUniform>) => new THREE.ShaderMaterial({ vertexShader: vs, fragmentShader: FS, uniforms, transparent: true, depthTest: false, blending: THREE.AdditiveBlending });
    const shared = { uR: { value: 0 }, uT: { value: 0 }, uNow: { value: 1 }, uLoad: { value: 1 }, uPx: { value: dpr }, uReduced: { value: 0 }, uUnit: { value: 0 } };

    const ipos = new Float32Array(nI * 3); const ipv = new Float32Array(nI * 4); const iborn = new Float32Array(nI); const iorder = new Float32Array(nI);
    const ig = new THREE.BufferGeometry();
    ig.setAttribute('position', new THREE.BufferAttribute(ipos, 3));
    ig.setAttribute('pv', new THREE.BufferAttribute(ipv, 4));
    ig.setAttribute('born', new THREE.BufferAttribute(iborn, 1));
    ig.setAttribute('order', new THREE.BufferAttribute(iorder, 1));
    const iMat = mat(`attribute vec4 pv; attribute float born; attribute float order; uniform float uR, uUnit, uNow, uLoad, uT, uPx, uReduced; varying vec3 vC; varying float vA;
      void main(){ float s=smoothstep(0.55,1.0,uR); float val=mix(mix(pv.x,pv.y,s),mix(pv.z,pv.w,s),uUnit);
        float vis=step(born,uNow)*step(order,uLoad); vC=vec3(1.0,0.82,0.45); vA=vis;
        gl_PointSize=min(max(4.0,3.0+sqrt(max(val,0.0))*0.9),16.0)*(1.0+0.06*sin(uT*2.0+position.x*0.05)*(1.0-uReduced))*uPx*vis;
        gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`, shared);
    scene.add(new THREE.Points(ig, iMat));

    const dpos = new Float32Array(nD * 3); const ddst = new Float32Array(nD * 3); const dmeta = new Float32Array(nD * 4); const dorder = new Float32Array(nD);
    const dg = new THREE.BufferGeometry();
    dg.setAttribute('position', new THREE.BufferAttribute(dpos, 3));
    dg.setAttribute('dst', new THREE.BufferAttribute(ddst, 3));
    dg.setAttribute('meta', new THREE.BufferAttribute(dmeta, 4));
    dg.setAttribute('order', new THREE.BufferAttribute(dorder, 1));
    const dMat = mat(`attribute vec3 dst; attribute vec4 meta; attribute float order; uniform float uR, uNow, uLoad, uT, uPx, uReduced; varying vec3 vC; varying float vA;
      void main(){ float kind=meta.x, arrive=meta.y, seed=meta.z, born=meta.w;
        bool incoming = kind>0.5 && kind<1.5;
        // Streaming in while the sample loads: from the left edge into the waiting lane.
        float fresh = clamp((uLoad-order)/0.07,0.0,1.0); float fe=fresh*fresh*(3.0-2.0*fresh);
        vec3 start = vec3(-512.0, position.y + (seed-0.5)*30.0, 0.0);
        vec3 home = mix(start, position, mix(fe, 1.0, uReduced));
        float f= incoming ? 0.0 : clamp((uR-arrive*0.55)/0.45,0.0,1.0); float e=f*f*(3.0-2.0*f);
        float ang=seed*6.2831+uT*0.25*(1.0-uReduced); vec3 orbit=vec3(cos(ang),sin(ang),0.0)*(5.0+seed*9.0);
        vec3 p=mix(home,dst+orbit,e); p.y+=sin(f*3.1416)*70.0*(seed-0.5);
        vec3 chain = vec3(0.72,0.65,1.0); vec3 direct = vec3(0.44,0.72,1.0);
        vC= incoming ? vec3(1.0,0.56,0.44) : mix(vec3(0.42,0.45,0.52), kind>1.5 ? chain : direct, e);
        float vis=step(born,uNow)*step(order,uLoad); vA=vis*(incoming?0.95:mix(0.6,1.0,e))*(1.0+(1.0-fresh)*1.4*(1.0-uReduced));
        gl_PointSize=(incoming?2.8:mix(2.0,2.8,e))*(1.0+(1.0-fresh)*0.8)*uPx; gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.0);}`, shared);
    scene.add(new THREE.Points(dg, dMat));

    let cssW = 1; let cssH = 1; let worldH = 600;
    const place = () => {
      worldH = (WORLD_W * cssH) / cssW;
      cam.top = worldH / 2; cam.bottom = -worldH / 2; cam.updateProjectionMatrix();
      ideas.forEach((idea, i) => {
        ipos[i * 3] = LEFT + ((idea.x + 1) / 2) * SPAN + 40; ipos[i * 3 + 1] = -idea.y * worldH * 0.4; ipos[i * 3 + 2] = 0;
      });
      dots.forEach((d, i) => {
        const [hi, lo] = laneOf(d.kind);
        dpos[i * 3] = LANE_X0 + 6 + rnd(i) * LANE_W; dpos[i * 3 + 1] = worldH * (hi - rnd(i + 7) * (hi - lo));
        const t = d.idea >= 0 ? d.idea : 0;
        ddst[i * 3] = ipos[t * 3]; ddst[i * 3 + 1] = ipos[t * 3 + 1];
      });
      ig.attributes.position.needsUpdate = true; dg.attributes.position.needsUpdate = true; dg.attributes.dst.needsUpdate = true;
    };
    ideas.forEach((idea, i) => { iborn[i] = idea.born; iorder[i] = nI > 1 ? i / (nI - 1) * 0.5 : 0; });
    dots.forEach((d, i) => { dmeta[i * 4] = d.kind; dmeta[i * 4 + 1] = rnd(i + 21); dmeta[i * 4 + 2] = rnd(i + 55); dmeta[i * 4 + 3] = d.born; dorder[i] = 0.5 + d.order * 0.5; });
    ig.attributes.born.needsUpdate = true; ig.attributes.order.needsUpdate = true; dg.attributes.meta.needsUpdate = true; dg.attributes.order.needsUpdate = true;

    const metrics = () => {
      const p = propsRef.current.ideas;
      const maxP = Math.max(1, ...p.map((i) => Math.max(i.p0, i.p1))); const maxV = Math.max(1, ...p.map((i) => Math.max(i.v0, i.v1)));
      const k = maxP / maxV;
      p.forEach((idea, i) => { ipv[i * 4] = idea.p0; ipv[i * 4 + 1] = idea.p1; ipv[i * 4 + 2] = idea.v0 * k; ipv[i * 4 + 3] = idea.v1 * k; });
      ig.attributes.pv.needsUpdate = true;
    };
    metrics();

    let dirty = true; let last = 0; let unit = propsRef.current.unit === 'votes' ? 1 : 0; let raf = 0;
    const resize = () => {
      cssW = Math.max(1, el.clientWidth); cssH = Math.max(1, el.clientHeight);
      renderer.setSize(cssW, cssH, false); renderer.domElement.style.width = '100%'; renderer.domElement.style.height = '100%';
      place(); dirty = true;
    };
    resize();
    const ro = new ResizeObserver(resize); ro.observe(el);
    let lastMetricsSig = '';
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const p = propsRef.current;
      const dt = Math.min(0.1, (now - last) / 1000); last = now;
      const msig = `${p.ideas.map((i) => i.p1 + ':' + i.v1 + ':' + i.p0).join(',')}`;
      if (msig !== lastMetricsSig) { lastMetricsSig = msig; metrics(); dirty = true; }
      const target = p.unit === 'votes' ? 1 : 0;
      if (Math.abs(unit - target) > 0.001) { unit += (target - unit) * (p.reduced ? 1 : Math.min(1, dt * 7)); dirty = true; } else unit = target;
      shared.uUnit.value = unit; shared.uR.value = p.recover; shared.uNow.value = p.now; shared.uLoad.value = p.load; shared.uReduced.value = p.reduced ? 1 : 0;
      if (!p.reduced) { shared.uT.value = now / 1000; dirty = true; }
      if (dirty && !document.hidden) { renderer.render(scene, cam); dirty = false; }
    };
    raf = requestAnimationFrame(frame);
    api.current = {
      dirty: () => { dirty = true; },
      toCss: (i: number) => [(ipos[i * 3] / WORLD_W + 0.5) * cssW, (0.5 - ipos[i * 3 + 1] / worldH) * cssH],
      xy: (x: number, y: number) => [((LEFT + ((x + 1) / 2) * SPAN + 40) / WORLD_W + 0.5) * cssW, (0.5 + y * 0.4) * cssH],
      scale: () => [(SPAN / 2 / WORLD_W) * cssW, 0.4 * cssH],
    };
    return () => { cancelAnimationFrame(raf); ro.disconnect(); renderer.dispose(); renderer.domElement.remove(); ig.dispose(); dg.dispose(); iMat.dispose(); dMat.dispose(); api.current = null; };
  }, [sig]);

  useEffect(() => { api.current?.dirty(); }, [props.recover, props.now, props.load, props.unit, props.ideas]);

  const pos = (i: number): [number, number] => (api.current && size.w ? api.current.toCss(i) : [0, 0]);
  /**
   * Which idea labels fit. The theme labels, the lane captions, the controls and the legend are placed first; an idea label
   * takes the right of its dot, then the left, and is left out when both would sit on something already placed.
   */
  const placedIdeaLabels = (): { i: number; x: number; y: number; left: boolean }[] => {
    if (!api.current || !size.w) return [];
    const taken: Box[] = [{ x0: 0, y0: 0, x1: size.w, y1: BAR_H }, { x0: 0, y0: size.h - BAR_H, x1: size.w, y1: size.h }];
    const [, sy] = api.current.scale();
    for (const c of props.clusters) {
      if (!c.label) continue;
      const [x, y] = api.current.xy(c.x, c.y); const w = textWidth(c.label, 11); const bottom = y - (c.r + 0.045) * sy - 2;
      taken.push({ x0: x - w / 2 - 3, x1: x + w / 2 + 3, y0: bottom - 15, y1: bottom + 1 });
    }
    for (const l of props.lanes) {
      const top = (0.5 - laneOf(l.kind)[0]) * size.h;
      const w = Math.max(textWidth(l.label, 11, 600), textWidth(`${l.count.toLocaleString('en-US')} ${l.note}`, 11));
      taken.push({ x0: 6, x1: 16 + w + 4, y0: top - 34, y1: top - 2 });
    }
    for (const m of props.marks) {
      const [x, y] = pos(m.idx); const w = textWidth(m.text, 12, 600) + 22; const flip = x > size.w - 300;
      taken.push({ x0: flip ? x - w : x, x1: flip ? x : x + w, y0: y - 10, y1: y + 10 });
    }
    const out: { i: number; x: number; y: number; left: boolean }[] = [];
    for (const i of props.labelIdx) {
      if (props.ideas[i].born > props.now) continue;
      const [x, y] = pos(i); const w = textWidth(props.labelText(i), 12);
      const sides = x > size.w - 230 ? [true, false] : [false, true];
      for (const left of sides) {
        const box: Box = left ? { x0: x - 10 - w, x1: x - 10, y0: y - 8, y1: y + 8 } : { x0: x + 10, x1: x + 10 + w, y0: y - 8, y1: y + 8 };
        if (box.x0 < 2 || box.x1 > size.w - 2) continue;
        if (taken.some((t) => hit(t, box))) continue;
        taken.push(box); out.push({ i, x, y, left }); break;
      }
    }
    return out;
  };
  const nearest = (clientX: number, clientY: number) => {
    const r = host.current!.getBoundingClientRect();
    let best = -1; let bd = 18 * 18;
    for (let i = 0; i < n; i++) {
      if (props.ideas[i].born > props.now) continue;
      const [x, y] = pos(i); const d = (x - (clientX - r.left)) ** 2 + (y - (clientY - r.top)) ** 2;
      if (d < bd) { bd = d; best = i; }
    }
    return best;
  };

  return (
    <div
      ref={host}
      className="map"
      onPointerMove={(e) => { const i = nearest(e.clientX, e.clientY); if (i < 0) setTip(null); else { const [x, y] = pos(i); setTip({ x, y, i }); } }}
      onPointerLeave={() => setTip(null)}
      onClick={(e) => { const i = nearest(e.clientX, e.clientY); if (i >= 0) props.onPick(i); }}
      style={{ cursor: tip ? 'pointer' : 'default' }}
    >
      <div className="overlay" aria-hidden="true">
        {gl === 'ok' && size.w > 0 && (
          <>
            <svg className="themes" width={size.w} height={size.h}>
              {props.clusters.map((c) => { const [x, y] = api.current ? api.current.xy(c.x, c.y) : [0, 0]; const [sx, sy] = api.current ? api.current.scale() : [0, 0]; return <ellipse key={c.id} cx={x} cy={y} rx={(c.r + 0.045) * sx} ry={(c.r + 0.045) * sy} />; })}
            </svg>
            {props.clusters.map((c) => { const [x, y] = api.current ? api.current.xy(c.x, c.y) : [0, 0]; const [, sy] = api.current ? api.current.scale() : [0, 0]; return c.label ? <div key={c.id} className="theme-lbl" style={{ left: x, top: y - (c.r + 0.045) * sy - 2 }}>{c.label}</div> : null; })}
            {props.lanes.map((l) => { const [hi, lo] = laneOf(l.kind); return (
              <div key={l.kind} className="lane" style={{ top: `${(0.5 - hi) * 100}%`, height: `${(hi - lo) * 100}%`, ['--c' as string]: laneColor(l.kind) }}>
                <i className="edge" /><span className="lane-lbl"><b>{l.label}</b>{l.count.toLocaleString('en-US')} {l.note}</span>
              </div>
            ); })}
            {placedIdeaLabels().map((l) => <div key={props.ideas[l.i].k} className="lbl" style={{ left: l.x, top: l.y, transform: l.left ? 'translate(calc(-100% - 10px), -50%)' : undefined }}>{props.labelText(l.i)}</div>)}
            {props.marks.map((m) => { const [x, y] = pos(m.idx); return <div key={m.idx} className="mark" style={{ left: x, top: y, transform: x > size.w - 300 ? 'translate(-100%, 0)' : undefined }}><i className="ring" /><span className="mark-lbl" style={x > size.w - 300 ? { right: 22, left: 'auto' } : undefined}>{m.text}</span></div>; })}
          </>
        )}
        {tip && <div className="tip" style={{ left: Math.min(tip.x + 14, Math.max(0, size.w - 290)), top: Math.max(8, tip.y - 40) }}><b>{props.ideas[tip.i].k}</b> {props.ideas[tip.i].t}</div>}
      </div>
      {gl === 'none' && <div style={{ position: 'absolute', inset: 0, display: 'grid', placeItems: 'center', padding: 24, textAlign: 'center', color: 'var(--hc-muted)' }}>This browser cannot draw the Map. The ranked list on the right has the same numbers.</div>}
    </div>
  );
}
