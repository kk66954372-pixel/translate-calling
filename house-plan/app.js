{
const $ = id => document.getElementById(id), svg = $('svg'), NS = 'http://www.w3.org/2000/svg';
const clone = o => JSON.parse(JSON.stringify(o)), r2 = n => Math.round(n * 100) / 100, snap = n => r2(Math.round(n * 20) / 20);
const clamp = (n, a, b) => Math.max(a, Math.min(Math.max(a, b), n)), uid = () => 'n' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
const ST = { ok: '확인됨', guess: '짐작', unk: '위치 모름' }, OT = { slide: '미닫이문', swing: '여닫이문', open: '문 없이 트임', win: '창문' }, SD = { N: '위', S: '아래', W: '왼쪽', E: '오른쪽' };
const KEY = 'house-plan';
let S = clone(START_PLAN), sel = { k: 'room', id: 'hall' }, V = null, u = .02, past = [], next = [], db = null, dbOK = false, wait = 0, saving = false, again = false;

const list = { room: () => S.rooms, op: () => S.ops, item: () => S.items };
const get = s => s && list[s.k]().find(o => o.id === s.id), room = id => S.rooms.find(r => r.id === id);
const lenOf = (r, side) => side === 'N' || side === 'S' ? r.w : r.d;

/* ---------- history and saving ---------- */
const mark = before => { if (before === JSON.stringify(S)) return; past.push(before); if (past.length > 100) past.shift(); next = []; touch(); };
const act = fn => { const b = JSON.stringify(S); fn(); tidy(); mark(b); draw(); panel(); };
const step = (a, b) => { if (!a.length) return; b.push(JSON.stringify(S)); S = JSON.parse(a.pop()); if (!get(sel)) sel = null; touch(); draw(); panel(); info(); };
const say = t => $('save').textContent = t;
function touch(done = false) { S.ts = Date.now(); S.done = done; try { localStorage.setItem(KEY, JSON.stringify(S)); } catch {} clearTimeout(wait); wait = setTimeout(push, 700); buttons(); }
async function push() {
  clearTimeout(wait);
  if (!dbOK && db) try { const x = await db.doc('plans/current').get(); if (!x.exists || (x.data().ts || 0) <= S.ts) dbOK = true; } catch {} // a slow first answer must not switch saving off for the whole visit
  if (!dbOK) { say('이 기기에만 임시 저장됐어요. “글자로 복사”를 눌러 채팅에 붙여 넣어 주세요.'); return false; }
  if (saving) { again = true; return false; }
  saving = true; let ok = true;
  do { again = false; try { await db.doc('plans/current').set(clone(S)); } catch { ok = false; } } while (again);
  saving = false;
  say(!ok ? '저장하지 못했어요. “글자로 복사”를 눌러 채팅에 붙여 넣어 주세요.' : S.done ? '보냈어요. 이제 채팅에 “다 고쳤어”라고 적어 주세요.' : '자동 저장됐어요.');
  return ok;
}
async function load() {
  let local = null; try { local = JSON.parse(localStorage.getItem(KEY)); } catch {}
  // a plan saved from an older first guess is set aside; the written answers move over
  let old = null; const fresh = d => { if ((d.v || 1) >= START_PLAN.v) return d; old = d; const n = clone(START_PLAN); n.info = { ...n.info, ...d.info }; return n; };
  if (local?.rooms) S = fresh(local);
  redraw();
  say('저장된 평면을 확인하는 중이에요.');
  try {
    db = await window.claude?.use?.('db');
    if (db) {
      const s = await Promise.race([db.doc('plans/current').get(), new Promise((_, no) => setTimeout(no, 10000))]);
      if (s.exists) { const d = clone(s.data()); if (d.rooms && (d.v || 1) < START_PLAN.v) { S.info = { ...S.info, ...fresh(d).info }; await db.doc('plans/before').set(d); } else if (d.rooms && d.ts > S.ts) { S = d; past = []; next = []; } dbOK = true; }
      else dbOK = !s.metadata?.fromCache;
    }
  } catch {}
  if (!get(sel)) sel = null; redraw();
  if (dbOK && S.ts) push(); else say(old ? '새 사진으로 다시 짠 평면이에요. 고치면 자동으로 저장돼요.' : dbOK ? '고치면 자동으로 저장돼요.' : '여기서는 저장이 안 돼요. 고친 뒤 “글자로 복사”를 눌러 채팅에 붙여 넣어 주세요.');
}
function tidy() {
  for (const o of S.ops) { const L = lenOf(room(o.r), o.side); o.len = r2(clamp(o.len, .3, L)); o.p = r2(clamp(o.p, 0, L - o.len)); }
  for (const i of S.items) { const r = room(i.r); i.x = r2(clamp(i.x, 0, r.w - i.w)); i.y = r2(clamp(i.y, 0, r.d - i.d)); }
}

/* ---------- drawing ---------- */
const el = (n, a = {}, p = svg, t) => { const e = document.createElementNS(NS, n); for (const k in a) e.setAttribute(k, a[k]); if (t != null) e.textContent = t; p.append(e); return e; };
const box = () => { const R = S.rooms; if (!R.length) return [0, 0, 6, 6]; const x = Math.min(...R.map(r => r.x)), y = Math.min(...R.map(r => r.y)); return [x, y, Math.max(...R.map(r => r.x + r.w)) - x, Math.max(...R.map(r => r.y + r.d)) - y]; };
function fit() { const [x, y, w, d] = box(), W = svg.clientWidth || 600, H = svg.clientHeight || 500, m = .45; u = Math.max((w + 2 * m) / W, (d + 2 * m) / H); V = { x: x + w / 2, y: y + d / 2 }; draw(); }
function view() { const W = svg.clientWidth || 600, H = svg.clientHeight || 500; svg.setAttribute('viewBox', `${V.x - W * u / 2} ${V.y - H * u / 2} ${W * u} ${H * u}`); }
const zoom = k => { u = clamp(u * k, .003, .08); draw(); };
// segment of an opening in house coordinates, with the unit vector that points out of the room
const seg = o => { const r = room(o.r), h = o.side === 'N' || o.side === 'S'; const x = h ? r.x + o.p : o.side === 'W' ? r.x : r.x + r.w, y = h ? (o.side === 'N' ? r.y : r.y + r.d) : r.y + o.p; return { h, x, y, x2: h ? x + o.len : x, y2: h ? y : y + o.len, nx: h ? 0 : o.side === 'W' ? -1 : 1, ny: h ? (o.side === 'N' ? -1 : 1) : 0 }; };
const txt = (s, x, y, px, p, w = 500) => el('text', { x, y, 'font-size': px * u, 'font-weight': w, 'stroke-width': 3 * u }, p, s);
function draw() {
  if (!V) return fit();
  view(); svg.replaceChildren();
  const T = Math.max(.12, 3 * u), on = (k, o) => sel?.k === k && sel.id === o.id, hit = (e, k, o) => { e.dataset.k = k; e.dataset.id = o.id; return e; };
  const order = [...S.rooms].sort((a, b) => b.w * b.d - a.w * a.d), top = [...order].sort((a, b) => on('room', a) - on('room', b)); // small rooms stay on top of big ones
  for (const r of order) hit(el('rect', { x: r.x, y: r.y, width: r.w, height: r.d, fill: `var(--${r.st === 'ok' ? 'card' : r.st})`, 'fill-opacity': .92 }), 'room', r).style.cursor = 'move';
  for (const i of S.items) { const r = room(i.r), s = on('item', i); const e = hit(el('rect', { x: r.x + i.x, y: r.y + i.y, width: i.w, height: i.d, fill: 'var(--card)', 'fill-opacity': .7, stroke: s ? 'var(--sel)' : 'var(--it)', 'stroke-width': (s ? 3 : 1.2) * u }), 'item', i); e.style.cursor = 'move'; }
  for (const r of top) el('rect', { x: r.x, y: r.y, width: r.w, height: r.d, fill: 'none', stroke: on('room', r) ? 'var(--sel)' : 'var(--ink)', 'stroke-width': T, 'pointer-events': 'none', ...(r.st === 'unk' ? { 'stroke-dasharray': `${.3} ${.12}` } : {}) });
  for (const o of S.ops) {
    const g = seg(o), s = on('op', o), c = s ? 'var(--sel)' : 'var(--ink)', L = (a, b, c2, d, w) => el('line', { x1: a, y1: b, x2: c2, y2: d, stroke: c, 'stroke-width': w * u, 'pointer-events': 'none' }), q = T / 2;
    el('line', { x1: g.x, y1: g.y, x2: g.x2, y2: g.y2, stroke: 'var(--card)', 'stroke-width': T * 1.15, 'pointer-events': 'none' });
    const off = (k, a = 0, b = 1) => { const dx = g.x2 - g.x, dy = g.y2 - g.y, ox = Math.abs(g.nx) * k, oy = Math.abs(g.ny) * k; return [g.x + dx * a + ox, g.y + dy * a + oy, g.x + dx * b + ox, g.y + dy * b + oy]; };
    if (o.t === 'win') { L(...off(-q), 1.4); L(...off(0), 1.4); L(...off(q), 1.4); }
    if (o.t === 'slide') { L(...off(-q * .55, 0, .54), 2.6); L(...off(q * .55, .46, 1), 2.6); }
    if (o.t === 'open') { el('line', { x1: g.x, y1: g.y, x2: g.x2, y2: g.y2, stroke: c, 'stroke-width': 1.4 * u, 'stroke-dasharray': `${4 * u} ${4 * u}`, 'pointer-events': 'none' }); }
    if (o.t === 'swing') { const a = o.f & 1, k = o.f & 2 ? 1 : -1, hx = a ? g.x2 : g.x, hy = a ? g.y2 : g.y, ex = a ? g.x : g.x2, ey = a ? g.y : g.y2, tx = hx + g.nx * k * o.len, ty = hy + g.ny * k * o.len, sw = ((ex - hx) * (ty - hy) - (ey - hy) * (tx - hx)) > 0 ? 0 : 1; L(hx, hy, tx, ty, 2.4); el('path', { d: `M${tx} ${ty}A${o.len} ${o.len} 0 0 ${sw} ${ex} ${ey}`, fill: 'none', stroke: c, 'stroke-width': 1.2 * u, 'pointer-events': 'none' }); }
    if (s) L(g.x, g.y, g.x2, g.y2, 1);
    hit(el('line', { x1: g.x, y1: g.y, x2: g.x2, y2: g.y2, stroke: 'transparent', 'stroke-width': Math.max(T * 1.4, 26 * u) }), 'op', o).style.cursor = 'pointer';
  }
  const placed = [];
  for (const r of S.rooms) { // room labels go to the spot in the room that covers least furniture
    const w = Math.max(r.name.length * 15, 66) * u, h = 34 * u; let best = null;
    for (let a = 1; a < 12; a++) for (let b = 1; b < 14; b++) { const x = r.x + r.w * a / 12, y = r.y + r.d * b / 14; let c = Math.hypot(x - r.x - r.w / 2, y - r.y - r.d / 2) * .06; c += 9 * Math.max(0, w / 2 - (x - r.x), w / 2 - (r.x + r.w - x)) + 9 * Math.max(0, h / 2 + .1 - (y - r.y), h / 2 + .1 - (r.y + r.d - y));
      for (const i of S.items) if (i.r === r.id) { const ox = Math.min(x + w / 2, r.x + i.x + i.w) - Math.max(x - w / 2, r.x + i.x), oy = Math.min(y + h / 2, r.y + i.y + i.d) - Math.max(y - h / 2, r.y + i.y); if (ox > 0 && oy > 0) c += ox * oy * 4; }
      if (!best || c < best.c) best = { c, x, y }; }
    placed.push([best.x - w / 2, best.y - h / 2, best.x + w / 2, best.y + h / 2]);
    const size = `${r.w} × ${r.d}m`, small = r.w < size.length * 6.4 * u;
    txt(r.name, best.x, best.y - (small ? 0 : 8 * u), clamp((r.w - .2) / u / r.name.length, 10.5, 15), svg, 600); if (!small) txt(size, best.x, best.y + 9 * u, 12);
  }
  for (const i of S.items) { const r = room(i.r), x = r.x + i.x + i.w / 2, y = r.y + i.y + i.d / 2, w = i.name.length * 12 * u, up = i.d > i.w && w > i.w && w < i.d, fits = up ? 14 * u < i.w : w < i.w && 13 * u < i.d; const a = up ? 7 * u : w / 2, b = up ? w / 2 : 7 * u; if ((!fits && !on('item', i)) || (placed.some(p => x + a > p[0] && x - a < p[2] && y + b > p[1] && y - b < p[3]) && !on('item', i))) continue; const t = txt(i.name, x, y, 12, svg, 400); if (up) t.setAttribute('transform', `rotate(90 ${x} ${y})`); }
  const o = get(sel); if (o && sel.k !== 'op') { const b = sel.k === 'room' ? o : { x: room(o.r).x + o.x, y: room(o.r).y + o.y, w: o.w, d: o.d };
    for (const [h, x, y] of [['n', .5, 0], ['s', .5, 1], ['w', 0, .5], ['e', 1, .5], ['se', 1, 1]]) { const cx = b.x + b.w * x, cy = b.y + b.d * y, small = sel.k === 'item'; if (small && h !== 'se') continue; el('circle', { cx, cy, r: 6.5 * u, fill: 'var(--card)', stroke: 'var(--sel)', 'stroke-width': 2.5 * u, 'pointer-events': 'none' }); const e = el('circle', { cx, cy, r: (small ? 13 : 20) * u, fill: 'transparent' }); e.dataset.h = h; e.style.cursor = { n: 'ns-resize', s: 'ns-resize', w: 'ew-resize', e: 'ew-resize', se: 'nwse-resize' }[h]; } }
}

/* ---------- pointer ---------- */
const at = e => { const b = svg.getBoundingClientRect(); return { x: V.x + (e.clientX - b.left - b.width / 2) * u, y: V.y + (e.clientY - b.top - b.height / 2) * u }; };
const pts = new Map(); let D = null, pinch = null;
// pull a room edge onto a neighbour's edge when it is close
const stick = (v, axis, me, size = 0) => { let best = .16, out = snap(v); for (const r of S.rooms) if (r.id !== me) for (const e of axis === 'x' ? [r.x, r.x + r.w] : [r.y, r.y + r.d]) for (const s of size ? [0, size] : [0]) { const g = Math.abs(v + s - e); if (g < best) { best = g; out = r2(e - s); } } return out; };
svg.addEventListener('pointerdown', e => {
  svg.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pts.size === 2) { if (D) { S = JSON.parse(D.before); D = null; } const [a, b] = [...pts.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), u }; draw(); return; }
  const p = at(e), t = e.target.dataset || {}, before = JSON.stringify(S);
  if (t.h) D = { m: 'size', h: t.h, p, o: clone(get(sel)), before };
  else if (t.k) { sel = { k: t.k, id: t.id }; D = { m: 'move', p, o: clone(get(sel)), before }; draw(); panel(); }
  else D = { m: 'pan', cx: e.clientX, cy: e.clientY, v: { ...V }, before };
});
svg.addEventListener('pointermove', e => {
  if (!pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pinch && pts.size === 2) { const [a, b] = [...pts.values()]; u = clamp(pinch.u * pinch.d / Math.max(20, Math.hypot(a.x - b.x, a.y - b.y)), .003, .08); return draw(); }
  if (!D) return;
  if (D.m === 'pan') { V = { x: D.v.x - (e.clientX - D.cx) * u, y: D.v.y - (e.clientY - D.cy) * u }; if (Math.hypot(e.clientX - D.cx, e.clientY - D.cy) > 4) D.far = 1; return draw(); }
  const p = at(e), dx = p.x - D.p.x, dy = p.y - D.p.y; if (!D.far && Math.hypot(dx, dy) < 5 * u) return; D.far = 1;
  S = JSON.parse(D.before); const o = get(sel), b = D.o;
  if (D.m === 'size') size(o, b, dx, dy);
  else if (sel.k === 'room') { o.x = stick(b.x + dx, 'x', o.id, o.w); o.y = stick(b.y + dy, 'y', o.id, o.d); }
  else if (sel.k === 'item') { const r0 = room(b.r), cx = r0.x + b.x + dx + o.w / 2, cy = r0.y + b.y + dy + o.d / 2, r = S.rooms.find(r => cx > r.x && cx < r.x + r.w && cy > r.y && cy < r.y + r.d) || r0; o.r = r.id; o.x = snap(r0.x + b.x + dx - r.x); o.y = snap(r0.y + b.y + dy - r.y); }
  else { const own = S.rooms.find(r => r.id === b.r); let best = null; for (const r of S.rooms) for (const side of 'NSWE') { const h = side === 'N' || side === 'S', L = lenOf(r, side), c = h ? p.x - r.x : p.y - r.y, k = clamp(c, 0, L), g = Math.hypot(c - k, h ? p.y - (side === 'N' ? r.y : r.y + r.d) : p.x - (side === 'W' ? r.x : r.x + r.w)) + (r === own ? 0 : .02); if (!best || g < best.g) best = { g, r, side, k }; } o.r = best.r.id; o.side = best.side; o.p = snap(best.k - o.len / 2); }
  tidy(); draw();
});
function size(o, b, dx, dy) {
  const h = D.h;
  if (sel.k === 'item') { const r = room(o.r); o.w = clamp(snap(b.w + dx), .1, r.w - o.x); o.d = clamp(snap(b.d + dy), .1, r.d - o.y); return; }
  if (h.includes('e')) o.w = Math.max(.6, r2(stick(b.x + b.w + dx, 'x', o.id) - b.x));
  if (h.includes('s')) o.d = Math.max(.6, r2(stick(b.y + b.d + dy, 'y', o.id) - b.y));
  // moving the left or top wall keeps the contents where they stand in the house
  if (h === 'w') { const x = Math.min(b.x + b.w - .6, stick(b.x + dx, 'x', o.id)), k = x - b.x; o.x = r2(x); o.w = r2(b.w - k); S.items.forEach(i => i.r === o.id && (i.x -= k)); S.ops.forEach(p => p.r === o.id && 'NS'.includes(p.side) && (p.p -= k)); }
  if (h === 'n') { const y = Math.min(b.y + b.d - .6, stick(b.y + dy, 'y', o.id)), k = y - b.y; o.y = r2(y); o.d = r2(b.d - k); S.items.forEach(i => i.r === o.id && (i.y -= k)); S.ops.forEach(p => p.r === o.id && 'WE'.includes(p.side) && (p.p -= k)); }
}
const up = e => { pts.delete(e.pointerId); if (pinch) { if (pts.size < 2) pinch = null; D = null; return; } if (!D) return; const d = D; D = null; if (e.type === 'pointercancel' && d.m !== 'pan') { S = JSON.parse(d.before); draw(); return; } if (d.m === 'pan') { if (!d.far) { sel = null; draw(); panel(); } return; } if (d.far) { mark(d.before); panel(); } };
svg.addEventListener('pointerup', up); svg.addEventListener('pointercancel', up);
svg.addEventListener('wheel', e => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); zoom(e.deltaY > 0 ? 1.1 : .9); }, { passive: false });

/* ---------- panel ---------- */
const mk = (tag, a = {}, ...kids) => { const e = document.createElement(tag); for (const k in a) k in e ? e[k] = a[k] : e.setAttribute(k, a[k]); e.append(...kids); return e; };
const field = (id, name, o, k, num) => { let before = null; const i = mk('input', { id, value: o[k] ?? '' }); if (num) { i.type = 'number'; i.step = .05; i.min = .1; i.inputMode = 'decimal'; }
  i.onfocus = () => before = JSON.stringify(S);
  i.oninput = () => { const cur = get(sel); if (!cur) return; before ??= JSON.stringify(S); if (num) { const v = parseFloat(i.value); if (!(v >= .1 && v <= 30)) return; cur[k] = r2(v); tidy(); } else cur[k] = i.value; draw(); rooms(); };
  i.onchange = () => { if (before) mark(before); before = JSON.stringify(S); const c = get(sel); if (num && c) i.value = c[k]; }; return mk('label', {}, name, i); };
const memo = o => { let before; const t = mk('textarea', { id: 'p-memo', value: o.memo || '', placeholder: '예: 문이 반대쪽에 있어요' }); t.onfocus = () => before = JSON.stringify(S); t.oninput = () => { get(sel).memo = t.value; }; t.onchange = () => { mark(before); before = JSON.stringify(S); }; return mk('label', {}, '메모', t); };
const chips = (map, cur, fn) => mk('div', { className: 'row' }, ...Object.entries(map).map(([k, n]) => { const b = mk('button', { onclick: () => act(() => fn(k)) }, n); b.setAttribute('aria-pressed', k === cur); return b; }));
const btn = (n, fn, c = '') => mk('button', { className: c, onclick: () => act(fn) }, n);
const cur = () => get(sel);
const addOp = (r, t) => { const o = { id: uid(), r: r.id, side: 'S', p: r2(r.w / 2 - .4), len: t === 'win' ? 1.2 : .8, t, f: 0, memo: '' }; S.ops.push(o); sel = { k: 'op', id: o.id }; };
const addItem = r => { const o = { id: uid(), r: r.id, name: '새 가구', x: r2(r.w / 2 - .4), y: r2(r.d / 2 - .3), w: Math.min(.8, r.w), d: Math.min(.6, r.d), memo: '' }; S.items.push(o); sel = { k: 'item', id: o.id }; };
function turn(r) { const W = r.w, H = r.d, cx = r.x + W / 2, cy = r.y + H / 2; for (const i of S.items) if (i.r === r.id) [i.x, i.y, i.w, i.d] = [H - i.y - i.d, i.x, i.d, i.w].map(r2); for (const o of S.ops) if (o.r === r.id) { if ('WE'.includes(o.side)) o.p = r2(H - o.p - o.len); o.side = { N: 'E', E: 'S', S: 'W', W: 'N' }[o.side]; } r.w = H; r.d = W; r.x = snap(cx - H / 2); r.y = snap(cy - W / 2); }
function flip(r) { for (const i of S.items) if (i.r === r.id) i.x = r2(r.w - i.x - i.w); for (const o of S.ops) if (o.r === r.id) { if ('NS'.includes(o.side)) o.p = r2(r.w - o.p - o.len); else o.side = o.side === 'W' ? 'E' : 'W'; if (o.t === 'swing') o.f ^= 'NS'.includes(o.side) ? 1 : 0; } }
function panel() {
  const P = $('panel'), o = cur(); P.replaceChildren(); rooms(); buttons();
  if (!o) return P.append(mk('h2', {}, '고칠 곳을 눌러 주세요'), mk('p', { className: 'mut' }, '방, 문, 창문, 가구를 누르면 여기에서 크기와 이름을 고칠 수 있어요. 빈 곳을 끌면 화면이 움직입니다.'));
  if (sel.k === 'room') {
    P.append(field('p-name', '방 이름', o, 'name'), mk('div', { className: 'three' }, field('p-w', '가로 (m)', o, 'w', 1), field('p-d', '세로 (m)', o, 'd', 1), field('p-h', '천장 (m)', o, 'h', 1)), chips(ST, o.st, k => cur().st = k));
    if (o.why) P.append(mk('p', { className: 'mut' }, o.why));
    P.append(mk('div', { className: 'row' }, btn('문 추가', () => addOp(cur(), 'slide')), btn('창문 추가', () => addOp(cur(), 'win')), btn('가구 추가', () => addItem(cur())), btn('90° 돌리기', () => turn(cur())), btn('좌우 뒤집기', () => flip(cur()))), memo(o),
      btn('방 삭제', () => { const id = o.id; S.rooms = S.rooms.filter(r => r.id !== id); S.ops = S.ops.filter(p => p.r !== id); S.items = S.items.filter(i => i.r !== id); sel = null; }, 'del'));
  } else if (sel.k === 'op') {
    P.append(mk('h2', {}, `${room(o.r).name}의 ${o.t === 'win' ? '창문' : '문'}`), chips(OT, o.t, k => cur().t = k), field('p-len', '폭 (m)', o, 'len', 1), mk('p', { className: 'mut' }, '붙어 있는 벽'), chips(SD, o.side, k => cur().side = k));
    if (o.t === 'swing') P.append(mk('div', { className: 'row' }, btn('여는 방향 바꾸기', () => cur().f = (cur().f + 1) % 4)));
    P.append(memo(o), btn('삭제', () => { S.ops = S.ops.filter(p => p.id !== sel.id); sel = null; }, 'del'));
  } else P.append(field('p-name', '가구 이름', o, 'name'), mk('div', { className: 'three' }, field('p-w', '가로 (m)', o, 'w', 1), field('p-d', '세로 (m)', o, 'd', 1)), mk('div', { className: 'row' }, btn('90° 돌리기', () => { const c = cur(); [c.w, c.d] = [c.d, c.w]; })), memo(o), btn('삭제', () => { S.items = S.items.filter(i => i.id !== sel.id); sel = null; }, 'del'));
}
function rooms() { $('list').replaceChildren(...S.rooms.map(r => { const b = mk('button', { onclick: () => { sel = { k: 'room', id: r.id }; draw(); panel(); $('panel').scrollIntoView({ block: 'nearest' }); } }, r.name, mk('span', {}, ST[r.st])); b.setAttribute('aria-pressed', sel?.k === 'room' && sel.id === r.id); if (sel?.id === r.id) b.lastChild.style.color = 'inherit'; return b; })); }
function buttons() { $('undo').disabled = !past.length; $('redo').disabled = !next.length; }
const INFO = ['people', 'pain', 'scope', 'keep'];
function info() { for (const k of INFO) if (document.activeElement !== $('f-' + k)) $('f-' + k).value = S.info[k] || ''; }
function redraw() { V = null; draw(); panel(); info(); }

for (const k of INFO) $('f-' + k).oninput = e => { S.info[k] = e.target.value; touch(); };
$('undo').onclick = () => step(past, next); $('redo').onclick = () => step(next, past);
$('zin').onclick = () => zoom(.8); $('zout').onclick = () => zoom(1.25); $('fit').onclick = fit;
$('add').onclick = () => { act(() => { const [x, y, w] = box(), r = { id: uid(), name: '새 방', x: snap(x + w + .3), y: snap(y), w: 2.5, d: 2.5, h: 2.3, st: 'ok', memo: '', why: '' }; S.rooms.push(r); sel = { k: 'room', id: r.id }; }); fit(); };
let sure = 0; $('reset').onclick = e => { if (!sure) { sure = setTimeout(() => { sure = 0; e.target.textContent = '처음 평면으로'; }, 4000); e.target.textContent = '한 번 더 누르면 지워져요'; return; } clearTimeout(sure); sure = 0; $('reset').textContent = '처음 평면으로'; act(() => { const i = S.info; S = clone(START_PLAN); S.info = i; sel = null; }); fit(); };
$('send').onclick = () => { S.done = true; touch(true); say('보내는 중이에요.'); push(); };
$('copy').onclick = async () => { const t = '평면도 ' + JSON.stringify(S, (k, v) => k === 'why' ? undefined : v); try { await navigator.clipboard.writeText(t); say('복사했어요. 채팅에 붙여 넣어 주세요.'); } catch { let a = $('raw'); if (!a) { a = mk('textarea', { id: 'raw', readOnly: true }); $('save').after(a); } a.value = t; a.focus(); a.select(); say('아래 글자를 모두 복사해서 채팅에 붙여 넣어 주세요.'); } };
addEventListener('keydown', e => { if (e.target.matches('input,textarea')) return; if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') { e.preventDefault(); e.shiftKey ? step(next, past) : step(past, next); return; }
  const m = { ArrowLeft: [-.05, 0], ArrowRight: [.05, 0], ArrowUp: [0, -.05], ArrowDown: [0, .05] }[e.key], o = cur(); if (m && o && (document.activeElement === document.body || svg.contains(document.activeElement))) { e.preventDefault(); act(() => { if (sel.k === 'op') o.p += 'NS'.includes(o.side) ? m[0] : m[1]; else { o.x = r2(o.x + m[0]); o.y = r2(o.y + m[1]); } }); } });
const ro = new ResizeObserver(() => { if (V) fit(); }); ro.observe(svg);
load();
}
