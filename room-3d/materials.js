// 캔버스로 직접 그리는 재질과 그림. 단위는 미터.
import * as T from 'three';
let seed = 1;
export const reseed = s => { seed = s; };
export const R = (a = 1, b) => { seed = (seed * 16807) % 2147483647; const r = seed / 2147483647; return b === undefined ? r * a : a + r * (b - a); };
export const pick = a => a[Math.floor(R(a.length))];
const cv = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return [c, c.getContext('2d')]; };
const rgb = c => [1, 3, 5].map(i => parseInt(c.slice(i, i + 2), 16));
export const mix = (a, b, t) => { if (a.length < 7) a = '#' + new T.Color(a).getHexString(); if (b.length < 7) b = '#' + new T.Color(b).getHexString(); const p = rgb(a), q = rgb(b); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const shade = (c, t) => t < 0 ? mix(c, '#000000', -t) : mix(c, '#ffffff', t);

function speckle(g, w, h, n, a, len = 1) {
  for (let i = 0; i < n; i++) { g.fillStyle = R() < .5 ? `rgba(0,0,0,${R(a)})` : `rgba(255,255,255,${R(a)})`; g.fillRect(R(w), R(h), 1 + R(len), 1); }
}
function grainRect(g, x, y, w, h, col) { // 결은 가로 방향
  g.save(); g.beginPath(); g.rect(x, y, w, h); g.clip(); g.fillStyle = col; g.fillRect(x, y, w, h);
  const n = Math.max(6, h / 5), ph = R(9), k = R(.004, .011);
  for (let i = 0; i < n; i++) {
    const yy = y + R(h), amp = R(1, 5); g.strokeStyle = R() < .65 ? `rgba(40,15,0,${R(.03, .17)})` : `rgba(255,235,200,${R(.03, .12)})`; g.lineWidth = R(.5, 2);
    g.beginPath(); for (let u = 0; u <= w; u += 16) g.lineTo(x + u, yy + Math.sin(u * k + ph) * amp); g.stroke();
  }
  g.restore();
}
const draw = {
  grain(o) { const [c, g] = cv(512); for (let i = 0; i < 4; i++) grainRect(g, 0, i * 128, 512, 129, shade(o.c, R(-.05, .05))); return [c, 1]; },
  planks(o) { // 마루: 세로로 긴 판
    const [c, g] = cv(1024), n = o.n || 8, w = 1024 / n;
    g.translate(512, 512); g.rotate(Math.PI / 2); g.translate(-512, -512);
    for (let i = 0; i < n; i++) { if (o.long) { grainRect(g, 0, i * w, 1024, w, shade(o.c, R(-(o.v || .1), o.v || .1))); } const off = R(1024), L = 700; if (!o.long) for (let x = off - 1400; x < 1024; x += L) { grainRect(g, x, i * w, L, w, shade(o.c, R(-(o.v || .1), o.v || .1))); g.fillStyle = 'rgba(0,0,0,.35)'; g.fillRect(x, i * w, 2, w); } g.fillStyle = `rgba(0,0,0,${o.gap || .35})`; g.fillRect(0, i * w, 1024, o.gw || 2);
      if (o.knots) for (let k = 0; k < 3; k++) { const kx = R(1024), ky = i * w + R(.25, .75) * w; g.fillStyle = 'rgba(80,35,10,.65)'; g.beginPath(); g.ellipse(kx, ky, R(5, 10), R(3, 6), 0, 0, 7); g.fill(); } }
    return [c, o.size || 1.2];
  },
  herring(o) { const [c, g] = cv(1024), L = 256, W = 64; g.fillStyle = o.c; g.fillRect(0, 0, 1024, 1024);
    // 계단식 헤링본: 타일이 1024에서 맞물린다
    for (let k = -20; k < 36; k++) for (let j = -6; j < 7; j++) { const x = k * W + j * L, y = k * W - j * L; if (x < -L || y < -L || x > 1024 || y > 1024) continue;
      const s = ((((k % 16) + 16) % 16) * 7919 + (((j % 4) + 4) % 4) * 104729 + 13) % 2147483647; seed = s || 1; R(); const a = shade(o.c, R(-.16, .1)), b = shade(o.c, R(-.16, .1));
      grainRect(g, x, y, L, W, a); g.strokeStyle = 'rgba(0,0,0,.4)'; g.lineWidth = 2; g.strokeRect(x, y, L, W);
      g.save(); g.translate(x + L + W, y); g.rotate(Math.PI / 2); grainRect(g, 0, 0, L, W, b); g.strokeRect(0, 0, L, W); g.restore(); }
    return [c, 1.5]; },
  plaster(o) { const [c, g] = cv(512); g.fillStyle = o.c; g.fillRect(0, 0, 512, 512); for (let i = 0; i < 90; i++) { const x = R(512), y = R(512), r = R(30, 110), a = R(.022), q = g.createRadialGradient(x, y, 0, x, y, r); q.addColorStop(0, R() < .5 ? `rgba(0,0,0,${a})` : `rgba(255,255,255,${a})`); q.addColorStop(1, 'rgba(0,0,0,0)'); g.fillStyle = q; for (const dx of [-512, 0, 512]) for (const dy of [-512, 0, 512]) { g.setTransform(1, 0, 0, 1, dx, dy); g.fillRect(x - r, y - r, r * 2, r * 2); } g.setTransform(1, 0, 0, 1, 0, 0); } speckle(g, 512, 512, 5000, .05, 3); return [c, 1.4]; },
  concrete(o) { const [c, g] = cv(1024); g.drawImage(draw.plaster({ c: o.c })[0], 0, 0, 1024, 1024); speckle(g, 1024, 1024, 9000, .12); g.strokeStyle = 'rgba(0,0,0,.28)'; g.lineWidth = 4; g.strokeRect(0, 0, 1024, 1024); g.fillStyle = 'rgba(0,0,0,.35)'; for (const x of [110, 914]) for (const y of [150, 874]) { g.beginPath(); g.arc(x, y, 11, 0, 7); g.fill(); } return [c, 1.15]; },
  brick(o) { const [c, g] = cv(1024); g.fillStyle = o.m || '#b9aca0'; g.fillRect(0, 0, 1024, 1024); const h = 1024 / 14, w = 1024 / 5; for (let r = 0; r < 14; r++) for (let i = 0; i < 5; i++) { const x = (i + (r % 2) / 2) * w, col = shade(o.c, R(-.28, .14)); for (const dx of [0, -1024]) { g.fillStyle = col; g.fillRect(x + dx + 4, r * h + 4, w - 8, h - 8); } } speckle(g, 1024, 1024, 26000, .16, 3); return [c, 1.05]; },
  weave(o) { const [c, g] = cv(256); g.fillStyle = o.c; g.fillRect(0, 0, 256, 256); for (let i = 0; i < 256; i += 2) { g.fillStyle = `rgba(0,0,0,${R(.1)})`; g.fillRect(i, 0, 1, 256); g.fillStyle = `rgba(255,255,255,${R(.1)})`; g.fillRect(0, i, 256, 1); } speckle(g, 256, 256, 3000, .1, 3); return [c, o.size || .3]; },
  boucle(o) { const [c, g] = cv(256); g.fillStyle = shade(o.c, -.18); g.fillRect(0, 0, 256, 256); for (let i = 0; i < 1500; i++) { g.strokeStyle = shade(o.c, R(-.15, .25)); g.lineWidth = 2; g.beginPath(); g.arc(R(256), R(256), R(2, 5), 0, R(3, 6)); g.stroke(); } return [c, .35]; },
  stripe(o) { const [c, g] = cv(256); g.fillStyle = o.c; g.fillRect(0, 0, 256, 256); g.fillStyle = o.c2; for (let i = 0; i < 4; i++) g.fillRect(i * 64, 0, o.w || 6, 256); speckle(g, 256, 256, 4000, .08, 3); return [c, o.size || .4]; },
  plaid(o) { const [c, g] = cv(256); g.fillStyle = o.c; g.fillRect(0, 0, 256, 256); g.globalAlpha = .5; g.fillStyle = o.c2; g.fillRect(0, 0, 84, 256); g.fillRect(0, 0, 256, 84); g.fillStyle = o.c3; for (const p of [120, 200]) { g.fillRect(p, 0, 8, 256); g.fillRect(0, p, 256, 8); } g.globalAlpha = 1; speckle(g, 256, 256, 4000, .08, 3); return [c, o.size || .36]; },
  patch(o) { const [c, g] = cv(512); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { const p = o.cs[(i * 3 + j * 5 + (i * j)) % o.cs.length]; g.fillStyle = p; g.fillRect(i * 128, j * 128, 128, 128); g.fillStyle = o.cs[(i + j * 2 + 1) % o.cs.length]; if ((i + j) % 2) { for (let a = 20; a < 128; a += 28) for (let b = 20; b < 128; b += 28) { g.beginPath(); g.arc(i * 128 + a, j * 128 + b, 5, 0, 7); g.fill(); } } else for (let a = 10; a < 128; a += 24) g.fillRect(i * 128 + a, j * 128, 6, 128); g.strokeStyle = 'rgba(255,255,255,.45)'; g.setLineDash([5, 4]); g.strokeRect(i * 128 + 4, j * 128 + 4, 120, 120); } return [c, .8]; },
};
export function makeMats(aniso) {
  const cache = new Map(), tex = [];
  const reg = (key, f) => { if (!cache.has(key)) { const m = f(); m.name = key; cache.set(key, m); } return cache.get(key); };
  const toTex = (c, rep) => { const t = new T.CanvasTexture(c); t.colorSpace = T.SRGBColorSpace; t.anisotropy = aniso; if (rep) { t.wrapS = t.wrapT = T.RepeatWrapping; t.repeat.set(1 / rep, 1 / rep); } tex.push(t); return t; };
  const M = {
    paint: (c, o = {}) => reg('p' + c + JSON.stringify(o), () => new T.MeshStandardMaterial({ color: c, roughness: .65, ...o })),
    metal: (c = '#b9bcc0', rough = .3) => M.paint(c, { metalness: .55, roughness: rough }),
    tex: (kind, o, rough = .85, bump = .6) => reg(kind + JSON.stringify(o) + rough, () => { const [c, s] = draw[kind](o), t = toTex(c, s); return new T.MeshStandardMaterial({ map: t, roughness: rough, bumpMap: t, bumpScale: bump, side: o.two ? T.DoubleSide : T.FrontSide }); }),
    wood: (c, rough = .55) => M.tex('grain', { c }, rough, .3),
    cloth: (c, o = {}) => M.tex('weave', { c, ...o }, .95, .8),
    glow: (c, k = 1.6, off = .12) => reg('g' + c + k, () => { const m = new T.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: k, roughness: .8, side: T.DoubleSide }); m.userData = { on: k, off: k * off, noCast: true }; return m; }),
    glass: (c = '#dfeef2', op = .16) => reg('gl' + c + op, () => { const m = new T.MeshStandardMaterial({ color: c, transparent: true, opacity: op, roughness: .06, metalness: .1, depthWrite: false, side: T.DoubleSide }); m.userData = { noCast: true }; return m; }),
    sheer: (c = '#ffffff', op = .55) => reg('sh' + c + op, () => { const m = new T.MeshStandardMaterial({ color: c, transparent: true, opacity: op, roughness: 1, side: T.DoubleSide, depthWrite: false }); m.userData = { noCast: true }; return m; }),
    pic: (kind, o = {}) => reg('pic' + kind + JSON.stringify(o), () => new T.MeshStandardMaterial({ map: toTex(art(kind, o)), roughness: o.rough ?? .7, ...(o.glow ? { emissive: '#ffffff', emissiveIntensity: o.glow, emissiveMap: toTex(art(kind, o)) } : {}) })),
    dispose() { tex.forEach(t => t.dispose()); cache.forEach(m => m.dispose()); cache.clear(); },
    all: () => [...cache.values()],
  };
  return M;
}

/* 그림·러그·화면 */
export function art(kind, o = {}) {
  const w = o.w || 384, h = o.h || 512, [c, g] = cv(w, h), F = (col, ...r) => { g.fillStyle = col; g.fillRect(...r); }, C = (col, x, y, r) => { g.fillStyle = col; g.beginPath(); g.arc(x, y, r, 0, 7); g.fill(); };
  const P = o.p || ['#e9dcc3', '#b5452c', '#1f3a4d', '#d99a2b', '#2b2a28'];
  F(P[0], 0, 0, w, h);
  const A = {
    sun() { F(P[2], 0, h * .62, w, h); C(P[1], w * .5, h * .45, w * .27); for (let i = 0; i < 5; i++) F(P[0], 0, h * (.5 + i * .035), w, 3 + i * 2); g.fillStyle = P[3]; g.beginPath(); g.moveTo(0, h * .75); g.quadraticCurveTo(w * .4, h * .58, w, h * .8); g.lineTo(w, h); g.lineTo(0, h); g.fill(); },
    geo() { F(P[1], 0, 0, w / 2, h / 3); C(P[2], w * .75, h / 6, w / 5); F(P[3], w / 2, h / 3, w / 2, h / 3); C(P[4], w / 4, h / 2, w / 5); g.fillStyle = P[2]; g.beginPath(); g.moveTo(0, h); g.lineTo(w / 2, h * 2 / 3); g.lineTo(w / 2, h); g.fill(); g.fillStyle = P[1]; g.beginPath(); g.arc(w / 2, h, w / 2, -Math.PI / 2, 0); g.lineTo(w / 2, h); g.fill(); },
    line() { g.strokeStyle = P[4]; g.lineWidth = 5; g.lineCap = 'round'; g.beginPath(); g.moveTo(w * .3, h * .2); g.bezierCurveTo(w * .9, h * .1, w * .8, h * .5, w * .55, h * .48); g.bezierCurveTo(w * .3, h * .46, w * .7, h * .62, w * .5, h * .66); g.bezierCurveTo(w * .2, h * .7, w * .3, h * .9, w * .7, h * .82); g.stroke(); C(P[1], w * .68, h * .27, w * .09); },
    leaf() { g.strokeStyle = P[2]; g.fillStyle = P[2]; g.lineWidth = 4; g.beginPath(); g.moveTo(w / 2, h * .92); g.quadraticCurveTo(w * .46, h * .5, w * .52, h * .1); g.stroke(); for (let i = 0; i < 8; i++) for (const s of [-1, 1]) { const y = h * (.8 - i * .085); g.save(); g.translate(w / 2, y); g.rotate(s * (.9 - i * .05)); g.beginPath(); g.ellipse(0, -w * .15, w * .045, w * .15, 0, 0, 7); g.fill(); g.restore(); } },
    abs() { reseed(o.s || 7); for (let i = 0; i < 26; i++) { g.save(); g.translate(R(w), R(h)); g.rotate(R(3)); g.globalAlpha = R(.6, .95); g.fillStyle = pick(P.slice(1)); for (let k = 0; k < 9; k++) g.fillRect(-R(60, 100), k * 5, R(110, 190), R(3, 7)); g.restore(); } for (let i = 0; i < 90; i++) { g.globalAlpha = .9; C(pick(P), R(w), R(h), R(1, 5)); } g.globalAlpha = 1; },
    wip() { A.abs(); F(P[0], w * .55, 0, w, h * .4); g.strokeStyle = '#555'; g.lineWidth = 2; g.beginPath(); g.arc(w * .75, h * .2, w * .12, 0, 7); g.moveTo(w * .55, h * .36); g.lineTo(w, h * .3); g.stroke(); },
    gig() { F(P[4], 0, 0, w, h); C(P[1], w / 2, h * .42, w * .38); C(P[4], w / 2, h * .42, w * .2); C(P[3], w / 2, h * .42, w * .05); g.strokeStyle = P[4]; for (let r = .22; r < .38; r += .03) { g.beginPath(); g.arc(w / 2, h * .42, w * r, 0, 7); g.stroke(); } g.fillStyle = P[0]; g.font = `900 ${w * .19}px Impact,sans-serif`; g.textAlign = 'center'; g.fillText(o.t || 'LOUD', w / 2, h * .87); },
    moto() { F(P[1], 0, h * .58, w, h * .06); g.strokeStyle = P[4]; g.lineWidth = 15; for (const x of [.25, .75]) { g.beginPath(); g.arc(w * x, h * .56, w * .13, 0, 7); g.stroke(); } g.lineWidth = 13; g.beginPath(); g.moveTo(w * .25, h * .56); g.lineTo(w * .42, h * .44); g.lineTo(w * .62, h * .44); g.lineTo(w * .75, h * .56); g.moveTo(w * .62, h * .44); g.lineTo(w * .6, h * .34); g.lineTo(w * .7, h * .33); g.stroke(); g.fillStyle = P[4]; g.beginPath(); g.ellipse(w * .5, h * .41, w * .12, h * .035, 0, 0, 7); g.fill(); F(P[4], w * .25, h * .4, w * .2, h * .025); C(P[4], w * .48, h * .53, w * .07); g.font = `900 ${w * .15}px Impact,sans-serif`; g.textAlign = 'center'; g.fillText('RIDE SLOW', w / 2, h * .84); },
    city() { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, P[2]); q.addColorStop(1, P[0]); g.fillStyle = q; g.fillRect(0, 0, w, h); reseed(o.s || 5); for (let l = 0; l < 3; l++) for (let x = 0; x < w;) { const bw = R(24, 60), bh = h * R(.2, .55) * (1 - l * .18); g.fillStyle = mix(P[2], P[4], l / 2.2); g.fillRect(x, h - bh, bw, bh); if (l == 2) for (let a = 5; a < bw - 6; a += 10) for (let b = 8; b < bh; b += 14) if (R() < .4) F(P[3], x + a, h - bh + b, 4, 6); x += bw; } },
    mount() { F(P[0], 0, 0, w, h); C(P[3], w * .68, h * .28, w * .09); [[.5, .72, 2, .25], [.62, .3, 1, .1], [.76, .6, 4, 0]].forEach(([y, x, i, t]) => { g.fillStyle = mix(P[i], P[0], t); g.beginPath(); g.moveTo(0, h * (y + .1)); g.lineTo(w * x, h * (y - .13)); g.lineTo(w, h * (y + .12)); g.lineTo(w, h); g.lineTo(0, h); g.fill(); }); },
    pennant() { g.clearRect(0, 0, w, h); F(P[1], 0, 0, w, h); g.fillStyle = P[0]; g.font = `900 ${h * .5}px Impact,sans-serif`; g.textBaseline = 'middle'; g.fillText(o.t || 'STATE', w * .1, h * .52); F(P[0], 0, 0, w * .05, h); },
    persian() { const m = 24; F(P[1], 0, 0, w, h); F(P[2], m * .6, m * .6, w - m * 1.2, h - m * 1.2); F(P[0], m * 1.1, m * 1.1, w - m * 2.2, h - m * 2.2); F(P[1], m * 2.6, m * 2.6, w - m * 5.2, h - m * 5.2);
      const f = (x, y, s, a, b) => { g.save(); g.translate(x, y); g.fillStyle = a; for (let k = 0; k < 4; k++) { g.rotate(Math.PI / 2); g.beginPath(); g.ellipse(0, s, s * .45, s, 0, 0, 7); g.fill(); } C(b, 0, 0, s * .6); g.restore(); };
      for (let x = m * 1.85; x < w - m; x += (w - m * 3.7) / 8) { f(x, m * 1.85, 6, P[2], P[3]); f(x, h - m * 1.85, 6, P[2], P[3]); } for (let y = m * 1.85; y < h - m; y += (h - m * 3.7) / 11) { f(m * 1.85, y, 6, P[2], P[3]); f(w - m * 1.85, y, 6, P[2], P[3]); }
      for (let x = m * 3.6; x < w - m * 3; x += 40) for (let y = m * 3.6; y < h - m * 3; y += 40) f(x, y, 5, P[3], P[0]);
      for (const [k, i] of [[.62, 2], [.52, 0], [.42, 2], [.26, 3]]) { g.fillStyle = P[i]; g.beginPath(); g.moveTo(w / 2, h / 2 - h * .5 * k); g.quadraticCurveTo(w / 2 + w * .12 * k, h / 2 - h * .15 * k, w / 2 + w * .56 * k, h / 2); g.quadraticCurveTo(w / 2 + w * .12 * k, h / 2 + h * .15 * k, w / 2, h / 2 + h * .5 * k); g.quadraticCurveTo(w / 2 - w * .12 * k, h / 2 + h * .15 * k, w / 2 - w * .56 * k, h / 2); g.quadraticCurveTo(w / 2 - w * .12 * k, h / 2 - h * .15 * k, w / 2, h / 2 - h * .5 * k); g.fill(); } f(w / 2, h / 2, 13, P[1], P[0]); speckle(g, w, h, 15000, .13, 4); },
    berber() { g.strokeStyle = P[4]; g.lineWidth = 5; for (let i = -6; i < 12; i++) { g.beginPath(); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4 + h, h); g.moveTo(i * w / 4, 0); g.lineTo(i * w / 4 - h, h); g.stroke(); } speckle(g, w, h, 20000, .12, 3); },
    plain() { speckle(g, w, h, 26000, .12, 4); if (P[1]) { g.strokeStyle = P[1]; g.lineWidth = 9; g.strokeRect(12, 12, w - 24, h - 24); } },
    splat() { reseed(4); speckle(g, w, h, 9000, .1, 3); for (let i = 0; i < 70; i++) { const x = R(w), y = R(h), r = R(2, 11), col = pick(P.slice(1)); C(col, x, y, r); for (let k = 0; k < 5; k++) C(col, x + R(-24, 24), y + R(-24, 24), R(.6, 2.6)); } },
    screen() { const q = g.createLinearGradient(0, 0, w, h); q.addColorStop(0, P[1]); q.addColorStop(1, P[2]); g.fillStyle = q; g.fillRect(0, 0, w, h); g.fillStyle = 'rgba(255,255,255,.16)'; g.beginPath(); g.moveTo(0, h); g.lineTo(w * .35, h * .4); g.lineTo(w * .55, h * .7); g.lineTo(w * .75, h * .45); g.lineTo(w, h); g.fill(); F('rgba(0,0,0,.35)', 0, h * .93, w, h * .07); },
    clock() { C('#f6f1e4', w / 2, h / 2, w / 2); g.strokeStyle = '#222'; g.lineWidth = 8; for (let i = 0; i < 12; i++) { const a = i * Math.PI / 6; g.beginPath(); g.moveTo(w / 2 + Math.sin(a) * w * .38, h / 2 + Math.cos(a) * w * .38); g.lineTo(w / 2 + Math.sin(a) * w * .44, h / 2 + Math.cos(a) * w * .44); g.stroke(); } g.lineWidth = 14; g.beginPath(); g.moveTo(w * .36, h * .4); g.lineTo(w / 2, h / 2); g.lineTo(w * .72, h * .36); g.stroke(); },
    sky() { const q = g.createLinearGradient(0, 0, 0, h); q.addColorStop(0, P[0]); q.addColorStop(1, P[1]); g.fillStyle = q; g.fillRect(0, 0, w, h); if (o.hills) { g.fillStyle = P[2]; g.beginPath(); g.moveTo(0, h * .7); g.bezierCurveTo(w * .3, h * .5, w * .5, h * .8, w, h * .62); g.lineTo(w, h); g.lineTo(0, h); g.fill(); } if (o.stars) { reseed(3); for (let i = 0; i < 60; i++) C(`rgba(255,255,255,${R(.8)})`, R(w), R(h * .7), R(.5, 1.6)); } },
  };
  A[kind](); return c;
}
