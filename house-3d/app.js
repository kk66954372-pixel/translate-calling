import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeMats, reseed } from 'room/materials.js';
import { House, buildShell, plan, roomOf, BOX, H, CUT, usePlan } from './shell.js';
import { fresh, freshPlans, freshFinishes } from './fresh.js';
import { now, next, bold, finishes } from './furnish.js';
import { info, intro, boldInfo, boldIntro, boldNames } from './info.js';
const $ = s => document.querySelector(s), stage = $('#stage'), canvas = $('#c'), V = (...a) => new T.Vector3(...a), li = a => a.map(t => `<li>${t}</li>`).join('');
const ORDER = ['hall', 'yard', 'my', 'map', 'tv', 'kit', 'dress', 'maru', 'in', 'entry', 'bath'], sum = b => b.reduce((a, x) => a + x[1], 0);
// where a person stands (x, y in the room) and what they look at
const EYE = { hall: [1.85, 4.75, 1.8, .5], yard: [.8, 8.2, 2.2, 1], my: [1.2, 2.75, 2.2, .3], map: [.8, 2.8, 1.7, .3], tv: [.75, 3, 2.1, .6], kit: [2.62, 1.5, .2, .85], dress: [1.45, 2.85, 1.7, .2], maru: [.6, .35, .6, 1.9], in: [1.5, .3, .1, 1.6], entry: [.95, .85, .1, .3], bath: [2.6, 1.15, .3, 1.55] };
// the words follow the plan picked last, so "now" keeps showing what would change
let state = 'bold', plan2 = 'bold', view = 'all', night = false, focus = null;

const nameOf = (id, s = plan2) => s === 'bold' && boldNames[id] || roomOf(id).name, words = () => plan2 === 'bold' ? boldInfo : info;
const EYE2 = { tv: [1, .5, 1.75, 3.3], hall: [1.05, 2.45, 2.35, 5.2], dress: [1.2, 2.85, 1.9, .3], yard: [.8, 8.2, 2.3, 4.2] };

/* ---------- words ---------- */
function panel() { const I = plan2 === 'bold' ? boldIntro : intro;
  const all = ORDER.reduce((a, id) => a + sum(words()[id].buy), 0);
  if (!focus) $('#info').innerHTML = `<h2>${I.name}</h2><p class="lead">${I.line}</p><h3>크게 바뀌는 여섯 가지</h3><ul>${li(I.points)}</ul>
    <h3>이 순서로 하면 쉬워요</h3><ol>${I.steps.map(([a, b]) => `<li><b>${a}</b><br>${b}</li>`).join('')}</ol>
    <h3>다 바꾸면 약 ${all}만 원</h3><div class="buy">${ORDER.filter(id => sum(words()[id].buy)).map(id => [id, sum(words()[id].buy)]).sort((a, b) => b[1] - a[1]).map(([id, p], _, l) => `<a href="#${id}"><span>${nameOf(id)}</span><b>${p}만</b><i style="width:${p / l[0][1] * 100}%"></i></a>`).join('')}</div><p class="note">중저가와 중고 기준으로 어림한 값이에요. 철거, 전기, 도배 인건비는 넣지 않았어요.</p>
    <h3>아직 확인이 필요해요</h3><ul>${li(I.check)}</ul>`;
  else { const r = roomOf(focus), t = words()[focus], m = Math.max(...t.buy.map(b => b[1]), 1);
    $('#info').innerHTML = `<h2>${nameOf(focus)}${nameOf(focus) !== roomOf(focus).name ? ` <small>지금은 ${roomOf(focus).name}</small>` : ''}</h2><p class="lead">${t.line}</p><h3>지금</h3><p>${t.now}</p><h3>${plan2 === 'bold' ? '과감한 안' : '무난한 안'}</h3><ul>${li(t.plan)}</ul>${t.move.length ? `<h3>옮길 것</h3><ul>${li(t.move)}</ul>` : ''}
    <h3>살 것 약 ${sum(t.buy)}만 원</h3><div class="buy">${t.buy.map(([n, p]) => `<div><span>${n}</span><b>${p}만</b><i style="width:${p / m * 100}%"></i></div>`).join('')}</div>${t.warn ? `<p class="warn">${t.warn}</p>` : ''}
    <p class="note">방 크기는 가로 ${r.w}m, 세로 ${r.d}m로 어림했어요. 사기 전에 재 보세요.</p>`; }
  $('#info').scrollTop = 0;
}
function picker() { $('#picker').innerHTML = `<a href="#all" id="t-all">집 전체</a>` + ORDER.map(id => `<a href="#${id}" id="t-${id}">${nameOf(id, state)}</a>`).join(''); }
picker();
const HINT = { all: '끌어서 돌리고, 두 손가락이나 휠로 확대하세요', walk: '방 안에 서서 보는 모습이에요. 끌어서 둘러보세요', plan: '위에서 본 모습이에요' };
function press() { for (const [id, on] of [['now', state === 'now'], ['next', state === 'next'], ['bold', state === 'bold'], ['v-all', view === 'all'], ['v-walk', view === 'walk'], ['v-plan', view === 'plan'], ['day', !night], ['night', night]]) $('#' + id).setAttribute('aria-pressed', on);
  $('#hint').firstChild.textContent = !focus && view === 'all' ? '방 이름을 누르면 그 방만 가까이 볼 수 있어요' : HINT[view]; document.querySelectorAll('#picker a').forEach(a => a.toggleAttribute('aria-current', a.id === 't-' + (focus || 'all'))); const t = $('#t-' + (focus || 'all')), p = $('#picker'); p.scrollTo({ left: t.offsetLeft - p.clientWidth / 2 + t.clientWidth / 2 }); }
const read = () => { const h = location.hash.slice(1); focus = info[h] ? h : null; if (!focus && view === 'walk') view = 'all'; };
read(); panel(); press();

let gl; try { gl = new T.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' }); } catch { $('#wait').textContent = '이 브라우저에서는 3D를 켤 수 없어요. 다른 브라우저로 열어 주세요.'; addEventListener('hashchange', () => { read(); panel(); press(); }); }
if (gl) {
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .05, 240), ctl = new OrbitControls(cam, canvas); ctl.enableDamping = true; ctl.dampingFactor = .12; ctl.enablePan = false;
  scene.environment = new T.PMREMGenerator(gl).fromScene(new RoomEnvironment(), .04).texture;
  const M = makeMats(Math.min(8, gl.capabilities.getMaxAnisotropy())), built = {}, small = Math.min(screen.width, screen.height) < 700, SM = small ? 1024 : 2048;
  function build(s) { if (built[s]) return built[s]; reseed(s === 'now' ? 71 : 1973); usePlan(freshPlans[s]); const k = new House(M), segs = buildShell(k, (freshPlans[s] ? freshFinishes : finishes)(M, s)); ({ now, next, bold })[s]?.(k) ?? (freshPlans[s] && fresh(k, s)); const g = k.build(); for (const n in g) { g[n].visible = false; scene.add(g[n]); } return built[s] = { segs, g, items: k.items, lights: k.lights }; }

  /* ---------- light ---------- */
  const dir = (n, sm) => { const l = new T.DirectionalLight('#fff', 1); l.castShadow = true; l.shadow.mapSize.set(sm, sm); l.shadow.camera.near = 1; l.shadow.camera.far = 40; l.shadow.bias = -.0006; l.shadow.normalBias = .02; l.shadow.radius = 2.5; scene.add(l, l.target); return l; };
  const dome = [0, 1, 2].map(() => dir(0, SM / 2)), sun = dir(0, SM), hemi = new T.HemisphereLight('#fff', '#b9a58c', 1), lamps = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(i => { const l = new T.PointLight('#fff', 0, 4.2, 1.7); if (i < 2) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -.003; l.shadow.normalBias = .02; l.shadow.camera.near = .1; } scene.add(l); return l; }); scene.add(hemi);
  let rnd = 1, C = V(), RAD = 8, lampAt = []; const rand = () => (rnd = rnd * 16807 % 2147483647) / 2147483647;
  function aim(j) { dome.forEach((l, i) => { const a = (i + (j ? rand() : .5)) * Math.PI * 2 / 3, e = j ? .55 + rand() * .95 : 1.05; l.position.set(C.x + Math.cos(a) * Math.cos(e) * 18, Math.sin(e) * 18, C.z + Math.sin(a) * Math.cos(e) * 18); });
    sun.position.set(C.x + 9, 12.5, C.z + 8); if (j) sun.position.add(V(rand() - .5, rand() - .5, rand() - .5).multiplyScalar(.7)); lamps.forEach((l, i) => { if (lampAt[i]) { l.position.copy(lampAt[i]); if (j) l.position.add(V(rand() - .5, rand() - .5, rand() - .5).multiplyScalar(.14)); } }); gl.shadowMap.needsUpdate = true; }
  function mood() { const n = night, walk = view === 'walk', B = built[state];
    dome.forEach(l => { l.color.set(n ? '#a9b8dc' : '#fff6ea'); l.intensity = n ? .1 : walk ? .6 : .5; }); hemi.color.set(n ? '#8f9ccc' : '#fff8ee'); hemi.groundColor.set(n ? '#3a322e' : '#c9b69c'); hemi.intensity = n ? .26 : walk ? 1.15 : .7; scene.environmentIntensity = n ? .07 : .25; sun.color.set(n ? '#9db7ff' : '#ffe6c4'); sun.intensity = n ? .25 : walk ? .5 : 2.1;
    const from = V(...(focus ? [roomOf(focus).x + roomOf(focus).w / 2, 1, roomOf(focus).y + roomOf(focus).d / 2] : [C.x, 1, C.z])); const main = B.lights.filter(l => focus ? true : l.k >= 2.5).sort((a, b) => focus ? (b.room === focus) - (a.room === focus) || (b.room === focus ? b.k - a.k : a.p.distanceTo(from) - b.p.distanceTo(from)) : b.k - a.k).slice(0, lamps.length); lampAt = main.map(l => l.p); lamps.forEach((l, i) => { const q = main[i]; l.intensity = q ? q.k * (n ? 1.15 : .07) : 0; if (q) l.color.set(q.c); });
    M.all().forEach(m => { if (m.userData.on) m.emissiveIntensity = n ? m.userData.on : m.userData.on * .3; }); scene.background = walk ? new T.Color(n ? '#0f1830' : '#bcd8e8') : null; gl.toneMappingExposure = n ? 1.35 : walk ? .95 : .9;
    for (const l of [...dome, sun]) { const c = l.shadow.camera; c.left = c.bottom = -RAD; c.right = c.top = RAD; c.updateProjectionMatrix(); l.target.position.copy(C); l.target.updateMatrixWorld(); } aim(0); reset(); }

  /* ---------- frames pile up while the picture is still, which softens shadows and edges ---------- */
  const opt = { type: T.HalfFloatType, depthBuffer: false }, rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }), acc = [new T.WebGLRenderTarget(4, 4, opt), new T.WebGLRenderTarget(4, 4, opt)], fc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), fs = new T.Scene(), vs = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}';
  const mixM = new T.ShaderMaterial({ uniforms: { a: { value: null }, b: { value: null }, k: { value: 1 } }, vertexShader: vs, fragmentShader: 'varying vec2 u;uniform sampler2D a,b;uniform float k;void main(){gl_FragColor=mix(texture2D(a,u),min(texture2D(b,u),vec4(12.)),k);}', depthTest: false, blending: T.NoBlending, toneMapped: false }), outM = new T.ShaderMaterial({ uniforms: { a: { value: null } }, vertexShader: vs, fragmentShader: 'varying vec2 u;uniform sampler2D a;void main(){vec4 t=texture2D(a,u);gl_FragColor=vec4(t.rgb/max(t.a,.001),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor=vec4(gl_FragColor.rgb*t.a,t.a);}', depthTest: false, blending: T.NoBlending }), quad = new T.Mesh(new T.PlaneGeometry(2, 2), mixM); quad.frustumCulled = false; fs.add(quad);
  let n = 0, w = 1, h = 1, MAX = 32, moved = false, last = 0, slow = 0; const reset = () => { n = 0; last = performance.now(); if (moved) { moved = false; aim(0); } };
  function frame() { if (n > 0) { aim(1); moved = true; cam.setViewOffset(w, h, rand() - .5, rand() - .5, w, h); } else cam.clearViewOffset(); gl.setRenderTarget(rt); gl.render(scene, cam); cam.clearViewOffset();
    mixM.uniforms.a.value = acc[0].texture; mixM.uniforms.b.value = rt.texture; mixM.uniforms.k.value = n < 1 ? 1 : 1 / n; quad.material = mixM; gl.setRenderTarget(acc[1]); gl.render(fs, fc); acc.reverse(); outM.uniforms.a.value = acc[0].texture; quad.material = outM; gl.setRenderTarget(null); gl.render(fs, fc); n++; }
  function size() { w = stage.clientWidth; h = stage.clientHeight; const pr = Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.75); gl.setPixelRatio(pr); gl.setSize(w, h, false); const a = Math.round(w * pr), b = Math.round(h * pr); rt.setSize(a, b); acc.forEach(t => t.setSize(a, b)); cam.aspect = w / h; place(); }

  /* ---------- what is visible ---------- */
  function show() { const B = built[state]; if (!B) return; const p = cam.position, shown = new Set(); let ch = false; const set = (name, v) => { const g = B.g[name]; if (g && g.visible !== v) { g.visible = v; ch = true; } };
    for (const s of built) for (const g in s.g) if (s !== B && s.g[g].visible) { s.g[g].visible = false; ch = true; }
    set('w', true); set('d', true); set('C', view === 'walk');
    for (const s of B.segs) { const at = p[s.ax], side = (r, positive) => r && (view === 'walk' || (focus ? r.id === focus : !s.neg || !s.pos) && (positive ? at > s.c : at < s.c)); const a = view !== 'plan' && side(s.pos, true), b = view !== 'plan' && side(s.neg, false); set('u|' + s.id, !!(a || b)); if (a) shown.add(s.pos.id + (s.ax === 'z' ? '|N' : '|W')); if (b) shown.add(s.neg.id + (s.ax === 'z' ? '|S' : '|E')); }
    for (const g in B.g) { const [t, id, side] = g.split('|'); if (t === 'f') set(g, !focus || id === focus || view === 'walk'); if (t === 'h') set(g, (side === 'C' ? view === 'walk' : shown.has(id + '|' + side)) && (!focus || id === focus || view === 'walk')); }
    if (ch) gl.shadowMap.needsUpdate = true; }
  built[Symbol.iterator] = function* () { yield* Object.values(built); };
  function box() { const r = focus && roomOf(focus); return r ? { x0: r.x, x1: r.x + r.w, z0: r.y, z1: r.y + r.d } : { ...BOX }; }
  function place() { if (!built[state]) return; const b = box(), cx = (b.x0 + b.x1) / 2, cz = (b.z0 + b.z1) / 2; C = V(cx, 0, cz); RAD = view === 'walk' ? 9 : Math.hypot(b.x1 - b.x0, b.z1 - b.z0) / 2 + 1.2;
    Object.assign(ctl, { enableRotate: true, enableZoom: true, rotateSpeed: 1, minPolarAngle: .02, maxPolarAngle: 1.45 });
    if (view === 'walk') { const r = roomOf(focus), [x, z, tx, tz] = state === 'bold' && EYE2[focus] || EYE[focus], e = V(r.x + x, 1.55, r.y + z), t = V(r.x + tx, 1, r.y + tz); cam.fov = cam.aspect > 1 ? 68 : 84; ctl.target.copy(e).add(t.sub(e).normalize().multiplyScalar(.02)); cam.position.copy(e); ctl.minDistance = 0; ctl.maxDistance = 1; ctl.enableZoom = false; ctl.rotateSpeed = -.45; ctl.maxPolarAngle = 2.4; }
    else { const top = view === 'plan', tall = top ? 0 : focus ? H : 1.6, e = top ? Math.PI / 2 - .001 : focus ? .85 : 1.0, a = top ? 0 : focus ? .28 : .3; cam.fov = top ? 9 : 30; const D = V(Math.sin(a) * Math.cos(e), Math.sin(e), Math.cos(a) * Math.cos(e)), c = V(cx, tall * .4, cz), pad = top ? .35 : .1, pts = []; for (const x of [b.x0 - pad, b.x1 + pad]) for (const y of [0, tall]) for (const z of [b.z0 - pad, b.z1 + pad]) pts.push(V(x, y, z));
      let lo = 3, hi = 160; cam.updateProjectionMatrix(); for (let i = 0; i < 22; i++) { const m = (lo + hi) / 2; cam.position.copy(c).addScaledVector(D, m); cam.lookAt(c); cam.updateMatrixWorld(); pts.every(q => { const s = q.clone().project(cam); return Math.abs(s.x) < .97 && s.y < .95 && s.y > -.88; }) ? hi = m : lo = m; }
      cam.position.copy(c).addScaledVector(D, hi); ctl.target.copy(c); ctl.minDistance = top ? hi * .2 : 2; ctl.maxDistance = hi * 1.4; if (top) ctl.enableRotate = false; }
    near(); ctl.update(); show(); mood(); labels(); }
  const near = () => { cam.near = view === 'walk' ? .05 : cam.position.distanceTo(ctl.target) * .15; cam.updateProjectionMatrix(); }; // keeps thin rugs from flickering when seen from afar

  /* ---------- names over the picture ---------- */
  const tags = $('#labels');
  function labels() { const B = built[state], L = []; if (!focus && view !== 'walk') for (const r of plan.rooms) L.push([r.x + r.w / 2, r.id === 'entry' ? .3 : 1.2, r.y + r.d / 2, info[r.id] ? `<a href="#${r.id}">${nameOf(r.id, state)}</a>` : `<i>${r.name}</i>`]); else if (focus && view === 'plan') for (const i of B.items) if (i.room === focus) L.push([i.x, .6, i.z, `<span>${i.name}<small>${Math.round(i.W * 100)}×${Math.round(i.D * 100)}</small></span>`]);
    tags.innerHTML = L.map(l => l[3]).join(''); tags.at = L; follow(); }
  function follow() { cam.updateMatrixWorld(); const W = stage.clientWidth, HH = stage.clientHeight, put = []; // a name that would cover another one slides down
    [...tags.children].forEach((e, i) => { const [x, y, z] = tags.at[i], p = V(x, y, z).project(cam), a = e.offsetWidth / 2 + 1, b = e.offsetHeight / 2 + 1, X = (p.x + 1) / 2 * W; let Y = (1 - p.y) / 2 * HH; for (let t = 0; t < 4; t++) { const q = put.find(q => Math.abs(q.X - X) < q.a + a && Math.abs(q.Y - Y) < q.b + b); if (!q) break; Y = q.Y + q.b + b; } put.push({ X, Y, a, b }); e.style.left = X + 'px'; e.style.top = Y + 'px'; }); }

  /* ---------- controls ---------- */
  const go = f => { f(); if (!focus && view === 'walk') location.hash = 'hall'; build(state); press(); place(); };
  const pick = s => { const had = built[s], run = () => { build(s); state = s; if (s !== 'now') plan2 = s; picker(); panel(); press(); if (view === 'walk') place(); else { show(); mood(); labels(); } $('#wait').hidden = true; }; if (had) return run(); $('#wait').textContent = '방을 옮기는 중이에요'; $('#wait').hidden = false; setTimeout(run, 40); };
  for (const s of ['now', 'next', 'bold']) $('#' + s).onclick = () => pick(s);
  for (const v of ['all', 'walk', 'plan']) $('#v-' + v).onclick = () => { if (v === 'walk' && !focus) focus = 'hall', panel(), history.replaceState(null, '', '#hall'); go(() => view = v); };
  $('#day').onclick = () => { night = false; press(); mood(); }; $('#night').onclick = () => { night = true; press(); mood(); };
  addEventListener('hashchange', () => { read(); panel(); go(() => {}); });
  ctl.addEventListener('change', () => { near(); show(); follow(); reset(); });
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); $('#wait').hidden = false; $('#wait').textContent = '3D가 멈췄어요. 페이지를 새로 고쳐 주세요.'; });
  const loop = t => { ctl.update(); if (n === 0 || (n < MAX && t - last > 160)) { const a = performance.now(); frame(); slow = slow * .8 + (performance.now() - a) * .2; MAX = slow > 45 ? 10 : 32; } };
  setTimeout(() => { build(state); new ResizeObserver(size).observe(stage); size(); stage.classList.add('on'); $('#wait').hidden = true; gl.setAnimationLoop(loop); }, 30);
  // for checks
  window.house = { set(o) { ({ state = state, view = view, night = night } = o); if ('focus' in o) focus = o.focus; if (state !== 'now') plan2 = state; picker(); panel(); build(state); press(); place(); }, settle(k = 14) { gl.setAnimationLoop(null); ctl.update(); n = 0; for (let i = 0; i <= k; i++) frame(); }, built, info: () => ({ ...gl.info.render, geo: gl.info.memory.geometries }) };
}
