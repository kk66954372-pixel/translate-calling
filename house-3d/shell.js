// Builds walls, floors, doors and windows from the floor plan data (house-plan/plan.js).
// Walls are split at CUT: the lower part always shows, the upper part can be hidden for the dollhouse view.
import * as T from 'three';
import { Kit } from 'room/kit.js';
export const CUT = 1.2, H = 2.35, TH = .06;
const PI = Math.PI, r3 = n => Math.round(n * 1000) / 1000;
export let plan = window.START_PLAN;
export const BOX = {}, roomOf = id => plan.rooms.find(r => r.id === id), usePlan = p => { plan = p || window.START_PLAN; const R = plan.rooms; Object.assign(BOX, { x0: Math.min(...R.map(r => r.x)), x1: Math.max(...R.map(r => r.x + r.w)), z0: Math.min(...R.map(r => r.y)), z1: Math.max(...R.map(r => r.y + r.d)) }); };
usePlan();
// sill and head heights of windows, read from the photos
const SILL = { o2: [.95, 1.98], o3: [.98, 1.84], o7: [.95, 1.9], o9: [.72, 1.85], o15: [1.2, 1.7], o16: [1.32, 2.05], o20: [1.45, 1.95] };

export class House extends Kit {
  // furniture is placed relative to the current room: t runs along the wall from its left/top end
  in(id, f) { if (this.only && !this.only.includes(id)) return; this.r = roomOf(id); const g = this.g; this.g = 'f|' + id; f(this); this.g = g; }
  spot(wall, t, gap) { const r = this.r; return { N: [r.x + t, r.y + gap, 0], S: [r.x + t, r.y + r.d - gap, PI], E: [r.x + r.w - gap, r.y + t, -PI / 2], W: [r.x + gap, r.y + t, PI / 2] }[wall]; }
  put(wall, t, w, d, name, f, gap = .015) {
    const [x, z, r] = this.spot(wall, t, gap + TH);
    if (name) { const s = Math.round(Math.sin(r)), c = Math.round(Math.cos(r)); this.items.push({ name, room: this.r.id, x: x + s * d / 2, z: z + c * d / 2, w: c ? w : d, d: c ? d : w, W: w, D: d }); }
    this.at(x, 0, z, r, f);
  }
  free(x, z, ry, w, d, name, f) { if (name) this.items.push({ name, room: this.r.id, x: x + this.r.x, z: z + this.r.y, w, d, W: w, D: d }); this.at(x + this.r.x, 0, z + this.r.y, ry, f); }
  hang(wall, t, y, f) { const [x, z, r] = this.spot(wall, t, TH + .015); this.on(wall, () => this.at(x, y, z, r, f)); }
  light(x, y, z, c, k) { super.light(x, y, z, c, k); this.lights.at(-1).room = this.r?.id; }
  on(g, f) { super.on(this.r && /^[NSEWC]$/.test(g) ? `h|${this.r.id}|${g}` : g, f); }
}

export function buildShell(k, fin) {
  const { M } = k, core = M.paint('#dfe2dc', { roughness: .9 }), cap = M.paint('#22302b', { roughness: .8 }), pvc = M.paint('#f1f2f0'), lines = new Map(), segs = [];
  for (const r of plan.rooms) for (const [side, ax, c, a, b] of [['N', 'z', r.y, r.x, r.x + r.w], ['S', 'z', r.y + r.d, r.x, r.x + r.w], ['W', 'x', r.x, r.y, r.y + r.d], ['E', 'x', r.x + r.w, r.y, r.y + r.d]]) { const key = ax + r3(c); if (!lines.has(key)) lines.set(key, { ax, c, ints: [] }); lines.get(key).ints.push({ a: r3(a), b: r3(b), r, side }); }
  const ops = plan.ops.map(o => { const r = roomOf(o.r), h = 'NS'.includes(o.side), c = r3({ N: r.y, S: r.y + r.d, W: r.x, E: r.x + r.w }[o.side]), a = r3((h ? r.x : r.y) + o.p); return { ...o, key: (h ? 'z' : 'x') + c, a, b: r3(a + o.len), y0: o.t === 'win' ? (SILL[o.id] || [.95, 1.9])[0] : 0, y1: o.t === 'win' ? (SILL[o.id] || [.95, 1.9])[1] : o.t === 'none' ? H : o.t === 'open' ? 2.1 : 2 }; });
  const small = (l, s) => l.filter(i => s.includes(i.side)).sort((p, q) => p.r.w * p.r.d - q.r.w * q.r.d)[0]?.r;
  for (const [key, L] of lines) {
    const pts = [...new Set(L.ints.flatMap(i => [i.a, i.b]))].sort((a, b) => a - b), mine = ops.filter(o => o.key === key);
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1], on = L.ints.filter(q => q.a <= a && q.b >= b); if (!on.length) continue;
      const neg = small(on, 'SE'), pos = small(on, 'NW'), s = { id: 's' + segs.length, ax: L.ax, c: L.c, a, b, neg, pos, e0: !L.ints.some(q => q.a < a && q.b >= a), e1: !L.ints.some(q => q.b > b && q.a <= b) };
      segs.push(s);
      const glassy = (neg?.id === 'entry' || pos?.id === 'entry') && !(L.ax === 'z' && !pos) && !(L.ax === 'x' && pos?.id === 'entry');
      // a box in wall coordinates: u along the wall, y up, n across it (towards +axis)
      const bx = (u0, u1, y0, y1, n, t, mat) => { if (u1 - u0 < .004 || y1 - y0 < .004) return; const u = (u0 + u1) / 2, l = u1 - u0; L.ax === 'z' ? k.box(l, y1 - y0, t, mat, u, y0, L.c + n, { r: 0 }) : k.box(t, y1 - y0, l, mat, L.c + n, y0, u, { r: 0 }); };
      const solid = (u0, u1, y0, y1) => { for (const [g, p, q] of [['w', y0, Math.min(y1, CUT)], ['u|' + s.id, Math.max(y0, CUT), y1]]) if (q - p > .004) k.on(g, () => {
        const x0 = u0 === a && s.e0 ? u0 - TH : u0, x1 = u1 === b && s.e1 ? u1 + TH : u1;
        if (glassy) { bx(u0, u1, p, q, 0, .02, M.sheer('#e9d7dc', .6)); for (const e of [u0, u1 - .04]) bx(e, e + .04, p, q, 0, .06, pvc); if (p === 0) bx(u0, u1, 0, .12, 0, .06, pvc); if (Math.abs(q - CUT) < .01) bx(u0, u1, q - .04, q, 0, .06, pvc); return; }
        bx(x0, x1, p, q, 0, TH * 2 - .002, core); if (g === 'w' && Math.abs(q - CUT) < .01) bx(x0, x1, CUT, CUT + .008, 0, TH * 2, cap);
        for (const [r, sg] of [[neg, -1], [pos, 1]]) { const F = r ? fin(r.id, L.ax === 'z' ? (sg < 0 ? 'S' : 'N') : sg < 0 ? 'E' : 'W') : fin('out');
          const R0 = r ? (L.ax === 'z' ? r.x : r.y) + TH : -99, R1 = r ? (L.ax === 'z' ? r.x + r.w : r.y + r.d) - TH : 99, c0 = r ? Math.max(u0, R0) : x0, c1 = r ? Math.min(u1, R1) : x1, wh = F.wains ? F.wh || .9 : 0;
          if (wh > p) bx(c0, c1, p, Math.min(q, wh), sg * (TH + .005), .012, F.wains); if (q > wh) bx(c0, c1, Math.max(p, wh), q, sg * (TH + .004), .01, F.wall);
          if (F.rail && wh >= p && wh <= q) bx(c0, c1, wh - .02, wh + .03, sg * (TH + .013), .026, F.rail); if (F.base && p === 0) bx(c0, c1, 0, .07, sg * (TH + .012), .022, F.base); }
      }); };
      let u = a; const cuts = mine.filter(o => o.b > a && o.a < b).sort((p, q) => p.a - q.a);
      for (const o of cuts) { const p = Math.max(o.a, a), q = Math.min(o.b, b); solid(u, p, 0, H); solid(p, q, 0, o.y0); solid(p, q, o.y1, H); u = q; }
      solid(u, b, 0, H);
      // doors and windows, drawn once by the segment that holds their middle
      for (const o of cuts) { const m = (o.a + o.b) / 2; if (m < a || m >= b || o.t === 'open' || o.t === 'none') continue;
        const len = o.b - o.a, h = o.y1 - o.y0, outer = !neg || !pos || [neg.id, pos.id].includes('yard') || o.id === 'o6', fr = outer ? pvc : fin.door || pvc, ice = M.paint('#c4d0d1', { roughness: .85 });
        k.on(o.t === 'win' && o.y0 >= CUT ? 'u|' + s.id : 'd', () => k.at(L.ax === 'z' ? m : L.c, o.y0, L.ax === 'z' ? L.c : m, L.ax === 'z' ? 0 : -PI / 2, () => {
          const ring = (cx, w, y, hh, z, t = .045, dp = .04) => { for (const e of [-1, 1]) k.box(t, hh, dp, fr, cx + e * (w / 2 - t / 2), y, z); k.box(w - 2 * t, t, dp - .002, fr, cx, y, z); k.box(w - 2 * t, t, dp - .002, fr, cx, y + hh - t, z); };
          ring(0, len, 0, h, 0, .04, TH * 2 + .03);
          if (o.t === 'win') { for (const e of [-1, 1]) { ring(e * len / 4, len / 2 + .02, .03, h - .06, e * .02); k.pic(len / 2 - .05, h - .12, o.id === 'o20' || o.ice ? M.sheer('#dfe8ea', .7) : M.glass(), e * len / 4, h / 2, e * .02); } }
          if (o.t === 'slide') { const big = o.id === 'o5' || o.id === 'o18', open = big ? .5 : .62, w = len / 2; for (const e of [-1, 1]) { const cx = e < 0 ? -len / 4 : len / 4 - (len / 2) * open; // the right leaf stands partly open
              ring(cx, w, .02, h - .06, e * .025, .06, .03); if (big) k.pic(w - .1, h - .16, M.glass(), cx, h / 2, e * .025); else { k.box(w - .1, .55, .014, fr, cx, .06, e * .025, { r: 0 }); k.box(w - .1, h - .75, .008, ice, cx, .63, e * .025, { r: 0 }); } } }
          if (o.t === 'swing') k.at(-len / 2 + .04, 0, 0, o.turn ?? (o.id === 'o10' ? -1.25 : 1.25), () => { const w = len - .08; k.at(w / 2, 0, 0, 0, () => { ring(0, w, .01, h - .05, 0, .08, .035); if (o.id === 'o10') { k.pic(w - .14, h - .2, M.glass('#e8f3f6', .4), 0, h / 2, 0); for (let i = 1; i < 4; i++) k.box(.015, h - .2, .02, fr, -w / 2 + i * w / 4, .1, 0); for (let i = 1; i < 6; i++) k.box(w - .1, .015, .02, fr, 0, i * h / 6, 0); } else k.box(w - .14, h - .2, .02, fr, 0, .1, 0, { r: 0 }); k.box(.03, .16, .07, M.metal('#777'), w / 2 - .05, .95, 0); }); });
        })); }
    }
  }
  // floors, ceilings and the ground
  k.on('w', () => { for (const r of plan.rooms) { const F = fin(r.id), lift = r.id === 'entry' ? .012 : 0; k.box(r.w, .1, r.d, F.floor, r.x + r.w / 2, -.1 + lift, r.y + r.d / 2, { r: 0 }); }
    const w = BOX.x1 - BOX.x0, d = BOX.z1 - BOX.z0, cx = (BOX.x0 + BOX.x1) / 2; for (const r of plan.rooms) k.box(r.w + .16, .12, r.d + .16, M.paint('#59645d'), r.x + r.w / 2, -.22, r.y + r.d / 2, { r: 0 });
    k.box(w + 1.5, .08, d + 2.9, fin.grass, cx, -.24, BOX.z0 + d / 2 + .75, { r: 0 }); });
  k.on('C', () => { for (const r of plan.rooms) { if (r.id === 'entry' || r.id === 'yard') continue; const F = fin(r.id); k.box(r.w, .03, r.d, F.ceil, r.x + r.w / 2, H, r.y + r.d / 2, { r: 0 }); }
    const y = roomOf('yard'), st = M.paint('#7d8c95', { roughness: .5, metalness: .3 }); for (let i = 0; i <= 6; i++) k.box(y.w, .1, .06, st, y.x + y.w / 2, H, y.y + .1 + i * (y.d - .2) / 6); k.pic(y.w, y.d, M.sheer('#cfdde2', .75), y.x + y.w / 2, H + .12, y.y + y.d / 2, PI / 2); });
  return segs;
}
