# After rendering: python prep.py <plan a pictures> <a.json> <plan b pictures> <b.json> <plan c pictures> <c.json> <plan d pictures> <d.json>
# writes img/ (panorama, small preview, card picture; files of plan b end in -2, of plan c in -3, of plan d in -4) and labels.js
import sys, json, math, os, numpy as np
from PIL import Image
here = os.path.dirname(os.path.abspath(__file__)); out = here + '/img/'
shots = json.load(open(here + '/shots.json')); LO, HI = math.radians(-65), math.radians(50)
EYE = dict(hall=62, dress=12, my=-20, kit=-5, yard=-5, shed=-20, bath=15, path=0)  # first look, degrees to the right; same numbers as in rooms.js
YAW = dict(a=dict(EYE, map=20, tv=85), b=dict(EYE, map=15, tv=78), c=dict(EYE, tv=0, dress=8, map=15), d=dict(EYE, tv=2, hall=-8, map=15))
jobs = [(p, k, f'{d}/{k}.jpg', k + dict(a='', b='-2', c='-3', d='-4')[p]) for p, d in zip('abcd', sys.argv[1::2]) for k in shots[p]]
for p0, k, f, name in jobs:
    if not os.path.exists(f): print('missing', f); continue
    if k == 'top': Image.open(f).convert('RGB').save(out + name + '.jpg', quality=84, optimize=True, progressive=True); continue
    im = Image.open(f); im.save(out + name + '.jpg', quality=84, optimize=True, progressive=True); im.resize((1024, 327), Image.LANCZOS).save(out + name + '-s.jpg', quality=70)
    a = np.asarray(im).astype(np.float32); H, W = a.shape[:2]; w, h, fov = 720, 480, 88
    x, y = np.meshgrid(np.arange(w) - w / 2 + .5, h / 2 - .5 - np.arange(h)); z = w / 2 / math.tan(math.radians(fov / 2)); p = math.radians(-9)
    yy, zz = y * math.cos(p) + z * math.sin(p), z * math.cos(p) - y * math.sin(p); lon = np.arctan2(x, zz) + math.radians(YAW[p0][k]); lat = np.arctan2(yy, np.hypot(x, zz))
    u = ((lon / (2 * math.pi) + .5) % 1) * W - .5; v = np.clip((HI - lat) / (HI - LO), 0, 1) * H - .5
    u0, v0 = np.floor(u).astype(int), np.clip(np.floor(v).astype(int), 0, H - 2); fu, fv = (u - u0)[..., None], (v - v0)[..., None]
    g = lambda i, j: a[j, i % W]; c = (g(u0, v0) * (1 - fu) + g(u0 + 1, v0) * fu) * (1 - fv) + (g(u0, v0 + 1) * (1 - fu) + g(u0 + 1, v0 + 1) * fu) * fv
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(out + name + '-c.jpg', quality=82)
L = dict(a={}, b={}, c={}, d={})
for p, f in zip('abcd', sys.argv[2::2]):
    for i in json.load(open(f))['items']:
        r = 'tv' if i['room'] == 'tv2' else i['room']
        if r in shots['a']: L[p].setdefault(r, []).append([i['name'], round(i['x'], 2), round(i['z'], 2), round(i['W'] * 100), round(i['D'] * 100)])
open(here + '/labels.js', 'w').write('// Written by prep.py: furniture as [name, x, y, width cm, depth cm], for plans a to d\nconst LABELS = ' + json.dumps(L, ensure_ascii=False).replace('], [', '],\n  [') + ';\n')
