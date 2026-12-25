// A small panorama viewer: one full-screen WebGL shader turns the 360 picture into the view from where you stand.
{
const $ = s => document.querySelector(s), view = $('#view'), canvas = $('#gl'), marks = $('#marks'), note = $('#note'), PI = Math.PI, rad = d => d * PI / 180;
const LO = rad(-65), HI = rad(50), both = Object.fromEntries(Object.entries(PLANS).map(([k, p]) => [k, p.order.map(id => p.rooms.find(r => r.id === id) || ROOMS.find(r => r.id === id))])), OWN = { a: [], b: ['map', 'tv', 'my', 'path', 'top'], c: ['hall', 'tv', 'dress', 'map', 'my', 'yard', 'kit', 'path', 'top'], d: ['tv', 'hall', 'dress', 'map', 'my', 'kit', 'yard', 'bath', 'top'] }, SUF = { a: '', b: '-2', c: '-3', d: '-4' }, WHO = { a: { living: 'hall', sing: 'map', brother: 'tv', dad: 'dress' }, b: { living: 'hall', sing: 'tv', brother: 'map', dad: 'dress' }, c: { living: 'hall', sing: 'hall', brother: 'map', dad: 'tv' }, d: { sing: 'hall', brother: 'map', dad: 'dress', living: 'tv' } }, // files of their own, address endings, who is where
   byId = id => both[plan].find(r => r.id === id), sum = a => a.reduce((n, x) => n + x[1], 0), EYE = 1.5;
let plan = 'a', room = null, yaw = 0, pitch = -.12, fov = 1.52, names = false, dirty = true, vy = 0, vx = 0;

/* ---------- drawing ---------- */
const gl = canvas.getContext('webgl', { antialias: false, alpha: false }); let uni, tex;
if (gl) {
  const sh = (t, s) => { const o = gl.createShader(t); gl.shaderSource(o, s); gl.compileShader(o); return o; }, p = gl.createProgram();
  gl.attachShader(p, sh(gl.VERTEX_SHADER, 'attribute vec2 a;varying vec2 v;void main(){v=a;gl_Position=vec4(a,0.,1.);}'));
  gl.attachShader(p, sh(gl.FRAGMENT_SHADER, 'precision highp float;varying vec2 v;uniform sampler2D t;uniform vec2 k;uniform vec4 r;uniform vec2 lat;void main(){vec3 d=vec3(v*k,1.);d=vec3(d.x,d.y*r.x+d.z*r.y,d.z*r.x-d.y*r.y);d=vec3(d.x*r.z+d.z*r.w,d.y,d.z*r.z-d.x*r.w);float u=atan(d.x,d.z)/6.2831853+.5,w=atan(d.y,length(d.xz));gl_FragColor=texture2D(t,vec2(u,(lat.y-w)/(lat.y-lat.x)));}'));
  gl.linkProgram(p); gl.useProgram(p); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW); const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  uni = Object.fromEntries(['k', 'r', 'lat'].map(n => [n, gl.getUniformLocation(p, n)])); tex = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tex); for (const [q, x] of [[gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR]]) gl.texParameteri(gl.TEXTURE_2D, q, x);
}
const eye = id => PLANS[plan].eyes[id] || EYES[id], file = id => id + (OWN[plan].includes(id) ? SUF[plan] : ''), link = id => '#' + id + SUF[plan];
const half = () => { const W = view.clientWidth, H = view.clientHeight, t = Math.tan(fov / 2), a = W / H; return a > 1 ? [t, t / a] : [t * Math.max(a, .66), t * Math.max(a, .66) / a]; }; // fov is measured along the longer reading direction
function draw() {
  const [kx, ky] = half(), top = Math.atan(ky); pitch = Math.max(LO + top + .01, Math.min(HI - top - .01, pitch)); if (LO + top > HI - top) pitch = (LO + HI) / 2;
  const pr = Math.min(devicePixelRatio || 1, 2), w = Math.round(view.clientWidth * pr), h = Math.round(view.clientHeight * pr); if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  if (gl) { gl.viewport(0, 0, w, h); gl.uniform2f(uni.k, kx, ky); gl.uniform4f(uni.r, Math.cos(pitch), Math.sin(pitch), Math.cos(yaw), Math.sin(yaw)); gl.uniform2f(uni.lat, LO, HI); gl.drawArrays(gl.TRIANGLES, 0, 3); }
  const W = view.clientWidth, H = view.clientHeight, E = eye(room.id), base = Math.atan2(E.to[0] - E.at[0], -(E.to[1] - E.at[1])), used = [];
  for (const m of marks.children) { const [x, z, y] = m.at, dx = x - E.at[0], dz = z - E.at[1], a = Math.atan2(dx, -dz) - base - yaw, dist = Math.hypot(dx, dz), X = Math.sin(a) * dist, Z = Math.cos(a) * dist, Y = y - EYE, zz = Z * Math.cos(pitch) + Y * Math.sin(pitch), yy = Y * Math.cos(pitch) - Z * Math.sin(pitch);
    const sx = (X / zz / kx + 1) * W / 2; let sy = (1 - yy / zz / ky) * H / 2; const on = zz > .15 && sx > -20 && sx < W + 20 && sy > 60 && sy < H - 20; m.style.visibility = on ? '' : 'hidden'; if (!on) continue;
    const hw = m.offsetWidth / 2 + 4, hh = m.offsetHeight / 2 + 3; for (let t = 0; t < 5; t++) { const q = used.find(q => Math.abs(q[0] - sx) < q[2] + hw && Math.abs(q[1] - sy) < q[3] + hh); if (!q) break; sy = q[1] + q[3] + hh; } used.push([sx, sy, hw, hh]); m.style.transform = `translate(${sx}px,${sy}px) translate(-50%,-50%)`; }
}
const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
(function tick() { if (Math.abs(vx) + Math.abs(vy) > .0002) { yaw += vx; pitch += vy; vx *= .92; vy *= .92; dirty = true; } if (dirty && room) { dirty = false; draw(); } requestAnimationFrame(tick); })();
new ResizeObserver(() => dirty = true).observe(view);

/* ---------- pictures ---------- */
const load = src => new Promise((ok, no) => { const i = new Image(); i.onload = () => ok(i); i.onerror = no; i.src = src; });
async function picture(id) {
  const f = file(id), now = () => room.id === id && file(id) === f, put = i => { if (!now()) return; if (gl) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, i); } else view.style.background = `center/cover url(img/${f}-c.jpg)`; dirty = true; };
  note.hidden = false; note.textContent = '그림을 불러오는 중이에요'; let sharp = false;
  load(`img/${f}-s.jpg`).then(i => { if (!sharp) { put(i); if (now()) note.textContent = '선명한 그림을 불러오는 중이에요'; } }).catch(() => {});
  try { const i = await load(`img/${f}.jpg`); sharp = true; put(i); if (now()) { note.textContent = '끌어서 둘러보고, 노란 버튼으로 옆방에 가요'; setTimeout(() => { if (now()) note.hidden = true; }, 4500); } } catch { if (now()) note.textContent = '그림을 불러오지 못했어요. 다시 열어 주세요.'; }
}
function tags() {
  marks.replaceChildren(...(PLANS[plan].doors?.[room.id] || DOORS[room.id]).map(([to, [x, y]]) => { const a = document.createElement('a'); a.href = link(to); a.textContent = byId(to).name + ' 가기'; a.at = [x, y, 1.15]; return a; }),
    ...(names ? (LABELS[plan][room.id] || []) : []).map(([n, x, y, w, d]) => { const s = document.createElement('span'), m = document.createElement('small'); s.textContent = n; m.textContent = `${w}×${d}cm`; s.append(m); s.at = [x, y, .85]; return s; })); dirty = true;
}
const bars = a => { const m = Math.max(...a.map(x => x[1])); return `<div class="bars">${a.map(([n, p]) => `<div><span>${n}</span><b>${p}만</b><i style="width:${p / m * 100}%"></i></div>`).join('')}</div>`; };
const row = b => b.reduce((n, x) => n + x[2], 0);
function show() {
  const [, id, two] = location.hash.match(/^#([a-z]+)(-[234])?$/) || [], np = { '-2': 'b', '-3': 'c', '-4': 'd' }[two] || 'a', fresh = np !== plan || !room; plan = np; const r = byId(id) || both[plan][0]; if (fresh) drawPlan(); else if (r === room) return;
  const keep = fresh && room === r; room = r; if (!keep) { yaw = rad(eye(r.id).yaw); pitch = -.14; } vx = vy = 0; picture(r.id); tags();
  $('#room').innerHTML = `<div><h2>${r.name}<small>${r.size}</small></h2><p>${r.was}</p><p class="lead">${r.line}</p><ul>${r.plan.map(t => `<li>${t}</li>`).join('')}</ul>${r.warn ? `<p class="warn">${r.warn}</p>` : ''}</div><div><h3>살 것 약 ${sum(r.buy)}만 원</h3>${bars(r.buy)}</div>`;
  document.querySelectorAll('#pick a').forEach(a => a.toggleAttribute('aria-current', a.hash === link(r.id))); const c = $('#pick [aria-current]'), p = $('#pick'); p.scrollTo({ left: c.offsetLeft - p.clientWidth / 2 + c.clientWidth / 2, behavior: calm || fresh ? 'auto' : 'smooth' });
}

/* ---------- controls ---------- */
const pts = new Map(); let gap = 0; const zoom = k => { fov = Math.max(.55, Math.min(1.75, fov * k)); dirty = true; };
canvas.addEventListener('pointerdown', e => { pts.set(e.pointerId, [e.clientX, e.clientY]); canvas.setPointerCapture(e.pointerId); vx = vy = 0; gap = 0; });
canvas.addEventListener('pointermove', e => { const o = pts.get(e.pointerId); if (!o) return; const n = [e.clientX, e.clientY]; pts.set(e.pointerId, n);
  if (pts.size > 1) { const [a, b] = [...pts.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]); if (gap) zoom(gap / d); gap = d; return; }
  const k = 2 * half()[0] / view.clientWidth * .9; vx = -(n[0] - o[0]) * k; vy = (n[1] - o[1]) * k; yaw += vx; pitch += vy; if (calm) vx = vy = 0; dirty = true; });
for (const t of ['pointerup', 'pointercancel']) canvas.addEventListener(t, e => { pts.delete(e.pointerId); gap = 0; });
canvas.addEventListener('wheel', e => { if (!e.ctrlKey && !view.classList.contains('full')) return; e.preventDefault(); zoom(Math.exp(e.deltaY * .0015)); }, { passive: false });
canvas.addEventListener('keydown', e => { const m = { ArrowLeft: [-.12, 0], ArrowRight: [.12, 0], ArrowUp: [0, .08], ArrowDown: [0, -.08] }[e.key]; if (m) { yaw += m[0]; pitch += m[1]; dirty = true; e.preventDefault(); } if (e.key === '+' || e.key === '=') zoom(.88); if (e.key === '-') zoom(1.14); });
$('#in').onclick = () => zoom(.82); $('#out').onclick = () => zoom(1.22);
$('#names').onclick = e => { names = !names; e.currentTarget.setAttribute('aria-pressed', names); tags(); };
const big = on => { view.classList.toggle('full', on); document.body.style.overflow = on ? 'hidden' : ''; $('#full').textContent = on ? '작게 보기' : '크게 보기'; dirty = true; };
$('#full').onclick = () => big(!view.classList.contains('full')); addEventListener('keydown', e => { if (e.key === 'Escape') big(false); });
canvas.addEventListener('webglcontextlost', () => { note.hidden = false; note.textContent = '화면이 멈췄어요. 페이지를 새로 고쳐 주세요.'; });

/* ---------- the rest of the page ---------- */
const at = ([x, y]) => `left:${((x + .02) / 13.3 + .5) * 100}%;top:${((y - 2.52) / (13.3 * 1300 / 1600) + .5) * 100}%`;
$('#p-now').innerHTML = `<svg viewBox="-6.17 -2.88 12.3 10.8" role="img" aria-label="지금 집 평면. 잰 치수가 적혀 있어요">${NOW.map(([n, z, x, y, w, d, g]) => `<rect x="${x}" y="${y}" width="${w}" height="${d}" class="${g ? 'g' : ''}"/>`).join('')}${GAPS.map(([a, b, c, d, w]) => `<line x1="${a}" y1="${b}" x2="${c}" y2="${d}" class="${w ? 'w' : 'd'}"/>`).join('')}${NOW.map(([n, z, x, y, w, d]) => `<text x="${x + w / 2}" y="${y + d / 2 - .06}">${n}</text><text x="${x + w / 2}" y="${y + d / 2 + .42}" class="s">${z || '어림'}</text>`).join('')}</svg>`;
const SPOT = { dress: [-4.1, 1.9], map: [-1.7, 1.7], my: [2.2, 1.45], kit: [-4.4, 4.2], bath: [-4.4, 7.3], tv: [-1.15, 6.75], hall: [1.75, 5.05], yard: [4.65, 5.75], shed: [1.2, -1.4] };
const total = k => { const work = row(PLANS[k].build), stuff = both[k].reduce((n, r) => n + sum(r.buy), 0); return { work, stuff, all: work + stuff }; }, won = n => n.toLocaleString() + '만 원';
function drawPlan() { // everything that depends on which of the two plans is chosen
  const P = PLANS[plan]; document.querySelectorAll('[data-plan]').forEach(b => b.setAttribute('aria-pressed', b.dataset.plan === plan));
  $('#pick').innerHTML = both[plan].map(r => `<a href="${link(r.id)}"><img src="img/${file(r.id)}-c.jpg" alt="">${r.name}</a>`).join('');
  $('#title').textContent = P.title; $('#line').textContent = P.line; $('#newname').textContent = `새 구조 ${P.name}`;
  $('#p-new').innerHTML = `<img src="img/${file('top')}.jpg" alt="${P.name}을 위에서 본 모습">` + Object.entries(SPOT).map(([id, p]) => `<a href="${link(id)}" style="${at(p)}">${byId(id).name}</a>`).join('') + P.build.flatMap((b, i) => b.slice(3).map(p => `<b style="${at(p)}">${i + 1}</b>`)).join('');
  $('#build').innerHTML = P.build.map(([t, w, p], i) => `<li><b>${i + 1}</b><h3>${t}</h3><b>약 ${p}만</b><p>${w}</p></li>`).join('');
  const { work, stuff, all } = total(plan); $('#sum').textContent = won(all); $('#sumnote').textContent = `${P.name}을 전부 다 했을 때 어림한 값이에요. 공사 ${work}만 원, 가구와 꾸미기 ${stuff}만 원입니다. 물 새는 곳 수리비, 전기 공사, 구조 확인 비용은 넣지 않았어요.`;
  $('#costs').innerHTML = bars([['공사', work], ...both[plan].map(r => [r.name, sum(r.buy)]).sort((a, b) => b[1] - a[1])]); $('#steps ol').innerHTML = P.steps.map(t => `<li>${t}</li>`).join('');
}
$('#versus').innerHTML = `<thead><tr><td></td>${Object.values(PLANS).map(p => `<th scope="col">${p.name}<small>${p.tab}</small></th>`).join('')}</tr></thead><tbody>${[...VERSUS, ['공사비 어림', ...Object.keys(PLANS).map(k => won(total(k).work))], ['가구까지 모두', ...Object.keys(PLANS).map(k => won(total(k).all))]].map(([q, ...v]) => `<tr><th scope="row">${q}</th>${v.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody>`;
document.querySelectorAll('[data-plan]').forEach(b => b.onclick = () => { if (b.dataset.plan === plan) return; const to = b.dataset.plan, who = Object.keys(WHO[plan]).find(w => WHO[plan][w] === room.id); location.hash = (who ? WHO[to][who] : room.id) + SUF[to]; });
$('#p-new').addEventListener('click', e => { if (e.target.closest('a')) view.scrollIntoView({ behavior: calm ? 'auto' : 'smooth', block: 'start' }); });
addEventListener('hashchange', show); show();
}
