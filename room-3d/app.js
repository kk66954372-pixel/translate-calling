import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import { makeMats, art } from './materials.js';
import { W, D } from './kit.js';
import { rooms, buildRoom, WIN } from './rooms.js';
const $ = s => document.querySelector(s), stage = $('#stage'), canvas = $('#c'), V = (...a) => new T.Vector3(...a);

/* 정보 패널과 고르기 */
const esc = s => s, li = a => a.map(t => `<li>${esc(t)}</li>`).join('');
$('#picker').innerHTML = rooms.map(r => `<a href="#${r.id}" id="t-${r.id}"><img src="thumbs/${r.id}.jpg" alt="" width="320" height="240"><span>${r.name}</span></a>`).join('');
function panel(r) {
  const sum = r.buy.reduce((a, b) => a + b[1], 0), max = Math.max(1, ...r.buy.map(b => b[1]));
  $('#info').innerHTML = `<h2>${r.name}</h2><p class="lead">${r.line}</p>
  <h3>${r.buy.length ? '배치' : '지금 배치'}</h3><ul>${li(r.plan)}</ul><h3>벽·바닥·천장</h3><p>${r.surf}</p>
  <div class="two"><div><h3>${r.buy.length ? '그대로 쓰기' : '살릴 것'}</h3><ul>${li(r.keep)}</ul></div><div><h3>${r.buy.length ? '빼기' : '먼저 비울 것'}</h3><ul>${li(r.toss)}</ul></div></div>
  ${r.buy.length ? `<h3>새로 들이기</h3><div class="buy">${r.buy.map(([n, p]) => `<div><span>${n}</span><b>${p}만</b><i style="width:${p / max * 100}%"></i></div>`).join('')}</div><p class="sum">모두 사면 약 <b>${sum}만 원</b></p><p class="note">가격은 중저가·중고 기준으로 잡은 어림값이에요. 사기 전에 실제 가격을 확인하세요.</p>` : ''}
  <p class="note">방 크기는 사진으로 추정한 가로 3.4m, 세로 3.0m예요. 가구를 사기 전에 줄자로 재 보세요. 햇빛 방향도 가정한 것이에요.</p>`;
  for (const [k, v] of [['bg', r.bg], ['ink', r.ink], ['ac', r.ac]]) document.documentElement.style.setProperty('--' + k, v);
  document.querySelectorAll('#picker a').forEach(a => a.toggleAttribute('aria-current', a.id == 't-' + r.id));
  const t = $('#t-' + r.id), p = $('#picker'); p.scrollTo({ left: t.offsetLeft - p.clientWidth / 2 + t.clientWidth / 2 });
}

/* 3D */
let gl; try { gl = new T.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' }); } catch (e) { stage.classList.add('nogl'); $('#wait').textContent = '이 브라우저에서는 3D를 켤 수 없어 미리보기 그림을 보여드려요.'; }
const poster = r => { $('#poster').src = `thumbs/${r.id}.jpg`; };
let cur = 0, view = 'all', night = false, room = null, M = null;
const pickRoom = () => Math.max(0, rooms.findIndex(r => r.id == location.hash.slice(1)));
if (!gl) { const go = () => { const h = rooms.findIndex(r => r.id == location.hash.slice(1)), r = rooms[h < 0 ? 1 : h]; panel(r); poster(r); }; addEventListener('hashchange', go); go(); }
else {
  gl.shadowMap.enabled = true; gl.shadowMap.type = T.PCFShadowMap; gl.shadowMap.autoUpdate = false; gl.toneMapping = T.ACESFilmicToneMapping; gl.info.autoReset = true;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(30, 1, .05, 60), ctl = new OrbitControls(cam, canvas); ctl.enableDamping = true; ctl.dampingFactor = .12; ctl.enablePan = false;
  const pm = new T.PMREMGenerator(gl); scene.environment = pm.fromScene(new RoomEnvironment(), .04).texture; scene.environmentIntensity = .22;
  // 빛: 천창처럼 퍼지는 빛 5개 + 창으로 드는 해 + 램프
  const C = V(W / 2, .9, D / 2), dome = [0, 1, 2, 3, 4].map(() => { const l = new T.DirectionalLight('#fff', 1); l.castShadow = true; l.shadow.mapSize.set(1024, 1024); const c = l.shadow.camera; c.left = c.bottom = -2.7; c.right = c.top = 2.7; c.near = 1; c.far = 11; l.shadow.normalBias = .015; l.shadow.bias = -.0006; l.shadow.radius = 3; l.target.position.copy(C); scene.add(l, l.target); return l; });
  const sun = new T.SpotLight('#fff', 1, 0, .06, .12, 0); sun.castShadow = true; sun.shadow.mapSize.set(1024, 1024); sun.shadow.camera.near = 8; sun.shadow.camera.far = 22; sun.shadow.bias = -.0004; sun.shadow.normalBias = .01; scene.add(sun, sun.target);
  const lamps = [0, 1, 2, 3].map(i => { const l = new T.PointLight('#fff', 0, 7, 2); if (i < 2) { l.castShadow = true; l.shadow.mapSize.set(512, 512); l.shadow.bias = -.003; l.shadow.normalBias = .02; l.shadow.camera.near = .12; l.shadow.camera.far = 7; } scene.add(l); return l; });
  const hemi = new T.HemisphereLight('#fff', '#b9a58c', 1); scene.add(hemi);
  let sunBase = V(), lampBase = [], rnd = 1; const rand = () => { rnd = (rnd * 16807) % 2147483647; return rnd / 2147483647; };
  function setLights(j) { // j = 0이면 기준 위치, 아니면 조금씩 흔들어 누적
    dome.forEach((l, i) => { const a = (i + (j ? rand() : .5)) * Math.PI * .4, e = j ? .5 + rand() * .95 : 1; l.position.set(C.x + Math.cos(a) * Math.cos(e) * 5.5, C.y + Math.sin(e) * 5.5, C.z + Math.sin(a) * Math.cos(e) * 5.5); });
    sun.position.copy(sunBase); if (j) sun.position.add(V(rand() - .5, rand() - .5, rand() - .5).multiplyScalar(.5));
    lamps.forEach((l, i) => { if (!lampBase[i]) return; l.position.copy(lampBase[i]); if (j) l.position.add(V(rand() - .5, rand() - .5, rand() - .5).multiplyScalar(.09)); });
    gl.shadowMap.needsUpdate = true; }
  function mood() { const r = rooms[cur], n = night; const k = r.ambK;
    dome.forEach(l => { l.color.set(n ? '#a9b8dc' : r.amb); l.intensity = (n ? .12 : .62) * k; }); hemi.color.set(n ? '#8f9ccc' : r.amb); hemi.groundColor.set(n ? '#4a3a30' : '#cdb79c'); hemi.intensity = (n ? .34 : 1.05) * k; scene.environmentIntensity = n ? .07 : .24;
    const [wall, az, el, c, p] = r.sun, w = WIN[wall], t = (w.t0 + w.t1) / 2, ctr = V(wall == 'W' ? 0 : W, (w.y0 + w.y1) / 2, t), s = wall == 'W' ? -1 : 1, A = az * Math.PI / 180, E = el * Math.PI / 180; sunBase = ctr.clone().add(V(s * Math.cos(A) * Math.cos(E), Math.sin(E), Math.sin(A) * Math.cos(E)).multiplyScalar(14)); sun.target.position.copy(ctr); sun.target.updateMatrixWorld(); sun.color.set(n ? '#9db7ff' : c); sun.intensity = n ? .5 : p;
    const L = [...room.lights].sort((a, b) => b.k - a.k).slice(0, 4); lampBase = L.map(l => l.p); lamps.forEach((l, i) => { const q = L[i]; l.intensity = q ? q.k * (n ? 1.25 : .12) : 0; if (q) l.color.set(q.c); });
    M.all().forEach(m => { if (m.userData.on) m.emissiveIntensity = n ? m.userData.on : m.userData.on * .3; });
    room.sky.map?.dispose(); const map = new T.CanvasTexture(art('sky', { p: n ? ['#0c1530', '#27355a', '#0a0f1c'] : r.sky, hills: 1, stars: n, w: 256, h: 192 })); map.colorSpace = T.SRGBColorSpace; room.sky.map = map; room.sky.color.setScalar(n ? .7 : 1.25); room.sky.needsUpdate = true;
    gl.toneMappingExposure = r.exp * (n ? 1.3 : 1.12); setLights(0); reset(); }

  /* 누적 렌더링: 멈춰 있으면 부드러운 그림자로 다듬는다 */
  const opt = { type: T.HalfFloatType, depthBuffer: false }, rt = new T.WebGLRenderTarget(4, 4, { type: T.HalfFloatType, samples: 4 }), acc = [new T.WebGLRenderTarget(4, 4, opt), new T.WebGLRenderTarget(4, 4, opt)], fc = new T.OrthographicCamera(-1, 1, 1, -1, 0, 1), fs = new T.Scene();
  const vs = 'varying vec2 u;void main(){u=uv;gl_Position=vec4(position.xy,0.,1.);}', mixM = new T.ShaderMaterial({ uniforms: { a: { value: null }, b: { value: null }, k: { value: 1 } }, vertexShader: vs, fragmentShader: 'varying vec2 u;uniform sampler2D a,b;uniform float k;void main(){gl_FragColor=mix(texture2D(a,u),min(texture2D(b,u),vec4(12.)),k);}', depthTest: false, blending: T.NoBlending, toneMapped: false }), outM = new T.ShaderMaterial({ uniforms: { a: { value: null } }, vertexShader: vs, fragmentShader: 'varying vec2 u;uniform sampler2D a;void main(){vec4 t=texture2D(a,u);gl_FragColor=vec4(t.rgb/max(t.a,.001),1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\ngl_FragColor=vec4(gl_FragColor.rgb*t.a,t.a);}', depthTest: false, blending: T.NoBlending }), quad = new T.Mesh(new T.PlaneGeometry(2, 2), mixM); quad.frustumCulled = false; fs.add(quad);
  let n = 0, w = 1, h = 1, MAX = 40, jittered = false, last = 0, pr = 1; const reset = () => { n = 0; last = performance.now(); if (jittered) { setLights(0); jittered = false; } };
  function frame() {
    if (n > 0) { setLights(1); jittered = true; cam.setViewOffset(w, h, rand() - .5, rand() - .5, w, h); } else cam.clearViewOffset();
    gl.setRenderTarget(rt); gl.render(scene, cam); cam.clearViewOffset();
    mixM.uniforms.a.value = acc[0].texture; mixM.uniforms.b.value = rt.texture; mixM.uniforms.k.value = n < 1 ? 1 : 1 / n; quad.material = mixM; gl.setRenderTarget(acc[1]); gl.render(fs, fc); acc.reverse();
    outM.uniforms.a.value = acc[0].texture; quad.material = outM; gl.setRenderTarget(null); gl.render(fs, fc); n++; }
  function size() { w = stage.clientWidth; h = stage.clientHeight; pr = Math.min(devicePixelRatio || 1, w < 700 ? 2 : 1.75); gl.setPixelRatio(pr); gl.setSize(w, h, false); const a = Math.round(w * pr), b = Math.round(h * pr); rt.setSize(a, b); acc.forEach(t => t.setSize(a, b)); cam.aspect = w / h; place(); }
  function walls() { if (!room) return; const p = cam.position, g = room.groups, o = { N: p.z > -.02, S: p.z < D + .02, W: p.x > -.02, E: p.x < W + .02, C: p.y < 2.05 }; let ch = false; for (const q in o) if (g[q] && g[q].visible != o[q]) { g[q].visible = o[q]; ch = true; } if (ch) gl.shadowMap.needsUpdate = true; }
  function place() { if (!room) return; const r = rooms[cur], asp = cam.aspect; ctl.enabled = true; ctl.rotateSpeed = 1; ctl.minPolarAngle = .02; ctl.maxPolarAngle = 1.5; ctl.minAzimuthAngle = -Infinity; ctl.maxAzimuthAngle = Infinity; ctl.enableZoom = true; ctl.enableRotate = true;
    if (view == 'door') { cam.fov = asp > 1 ? 66 : 82; const e = V(1.22, 1.5, 2.96), t = V(r.view == 'sw' ? 2.15 : 1.75, .82, 0); ctl.target.copy(e).add(t.sub(e).normalize().multiplyScalar(.02)); cam.position.copy(e); ctl.minDistance = 0; ctl.maxDistance = 1; ctl.enableZoom = false; ctl.rotateSpeed = -.45; ctl.maxPolarAngle = 2.4; }
    else { cam.fov = 30; const s = Math.tan(cam.fov * Math.PI / 360), top = view == 'plan'; const se = r.view == 'se', ty = se ? .74 : .62; ctl.target.set(W / 2, top ? 0 : ty, D / 2); const R = top ? Math.max(1.95 / s, 2.1 / s / asp) + 1.4 : Math.max(2.3 / s, 2.6 / s / asp) + (se ? 1.5 : .9); ctl.minDistance = 2.5; ctl.maxDistance = R * 1.4;
      if (top) { cam.position.set(W / 2, R, D / 2 + .01); ctl.enableRotate = false; } else { const a = r.view == 'sw' ? -.72 : .72, e = .62; cam.position.set(W / 2 + Math.sin(a) * Math.cos(e) * R, ty + Math.sin(e) * R, D / 2 + Math.cos(a) * Math.cos(e) * R); } }
    cam.updateProjectionMatrix(); ctl.update(); walls(); reset(); labels(); }
  function labels() { const el = $('#labels'); if (view != 'plan' || !room) { el.innerHTML = ''; return; } cam.updateMatrixWorld(); el.innerHTML = room.items.map(i => { const p = V(i.x, .8, i.z).project(cam); return `<span style="left:${(p.x + 1) * 50}%;top:${(1 - p.y) * 50}%">${i.name}<small>${Math.round(i.W * 100)}×${Math.round(i.D * 100)}</small></span>`; }).join('') + (p => `<span class="door" style="left:${(p.x + 1) * 50}%;top:${(1 - p.y) * 50}%">문</span>`)(V(1.25, 0, D + .22).project(cam)); }
  function show(i, keep) { cur = i; const r = rooms[i]; panel(r); if (room) { for (const g in room.groups) { scene.remove(room.groups[g]); room.groups[g].children.forEach(m => m.geometry.dispose()); } room.sky.map?.dispose(); room.sky.dispose(); room.proxy.dispose(); M.dispose(); }
    M = makeMats(Math.min(8, gl.capabilities.getMaxAnisotropy())); room = buildRoom(r, M); for (const g in room.groups) { const G = room.groups[g]; scene.add(G); if ('NSEWC'.includes(g)) G.children.forEach(m => { if (g == 'C') m.castShadow = false; }); }
    if (!keep) night = r.night; press(); mood(); place(); stage.classList.add('on'); }
  function press() { $('#day').setAttribute('aria-pressed', !night); $('#night').setAttribute('aria-pressed', night); for (const v of ['all', 'door', 'plan']) $('#v-' + v).setAttribute('aria-pressed', view == v); $('#hint').textContent = { all: '끌어서 돌리고, 두 손가락이나 휠로 확대하세요', door: '문 앞에 서서 보는 모습이에요. 끌어서 둘러보세요', plan: '이름 아래 숫자는 가로×세로 cm예요' }[view]; }
  const setView = v => { view = v; press(); place(); }, setNight = v => { night = v; press(); mood(); };
  for (const v of ['all', 'door', 'plan']) $('#v-' + v).onclick = () => setView(v); $('#day').onclick = () => setNight(false); $('#night').onclick = () => setNight(true);
  let busy = 0; const load = i => { const id = ++busy; if (room) stage.classList.remove('on'); poster(rooms[i]); panel(rooms[i]); setTimeout(() => { if (id == busy) show(i); }, room ? 60 : 30); };
  addEventListener('hashchange', () => load(pickRoom()));
  addEventListener('keydown', e => { if (e.target.closest('input,select,textarea') || e.altKey || e.metaKey || e.ctrlKey) return; const d = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (d) { e.preventDefault(); location.hash = rooms[(cur + d + rooms.length) % rooms.length].id; } });
  ctl.addEventListener('change', () => { walls(); if (view == 'plan') labels(); reset(); });
  const ro = new ResizeObserver(size); ro.observe(stage);
  canvas.addEventListener('webglcontextlost', e => { e.preventDefault(); stage.classList.remove('on'); }); canvas.addEventListener('webglcontextrestored', () => show(cur, true));
  let slow = 0; gl.setAnimationLoop(t => { if (!room) return; ctl.update(); if (n == 0 || (n < MAX && t - last > 160)) { const a = performance.now(); frame(); slow = slow * .8 + (performance.now() - a) * .2; MAX = slow > 45 ? 14 : 40; } });
  // 점검용
  window.room3d = { rooms, show, setView, setNight, settle(k = 24) { gl.setAnimationLoop(null); ctl.update(); n = 0; for (let i = 0; i <= k; i++) frame(); }, items: () => room.items, info: () => gl.info.render };
  load(location.hash ? pickRoom() : 1);
}
