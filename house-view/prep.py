# After rendering: python prep.py <rendered dir> <scene.json> writes img/ (panorama, small preview, card picture) and labels.js
import sys, json, math, os, numpy as np
from PIL import Image
src, scene = sys.argv[1], json.load(open(sys.argv[2])); here = os.path.dirname(os.path.abspath(__file__)); out = here + '/img/'
shots = json.load(open(here + '/shots.json')); LO, HI = math.radians(-65), math.radians(50)
YAW = {'hall': 62, 'tv': 50, 'dress': 12, 'map': 15, 'my': -20, 'kit': -5, 'yard': -28, 'shed': -25, 'bath': 15, 'path': 0}  # first look, degrees to the right; same numbers as EYES in rooms.js
for k in shots:
    f = f'{src}/{k}.jpg'
    if k == 'top' or not os.path.exists(f): continue
    im = Image.open(f); im.save(out + k + '.jpg', quality=84, optimize=True, progressive=True); im.resize((1024, 327), Image.LANCZOS).save(out + k + '-s.jpg', quality=70)
    a = np.asarray(im).astype(np.float32); H, W = a.shape[:2]; w, h, fov = 720, 480, 88
    x, y = np.meshgrid(np.arange(w) - w / 2 + .5, h / 2 - .5 - np.arange(h)); z = w / 2 / math.tan(math.radians(fov / 2)); p = math.radians(-9)
    yy, zz = y * math.cos(p) + z * math.sin(p), z * math.cos(p) - y * math.sin(p); lon = np.arctan2(x, zz) + math.radians(YAW.get(k, 0)); lat = np.arctan2(yy, np.hypot(x, zz))
    u = ((lon / (2 * math.pi) + .5) % 1) * W - .5; v = np.clip((HI - lat) / (HI - LO), 0, 1) * H - .5
    u0, v0 = np.floor(u).astype(int), np.clip(np.floor(v).astype(int), 0, H - 2); fu, fv = (u - u0)[..., None], (v - v0)[..., None]
    g = lambda i, j: a[j, i % W]; c = (g(u0, v0) * (1 - fu) + g(u0 + 1, v0) * fu) * (1 - fv) + (g(u0, v0 + 1) * (1 - fu) + g(u0 + 1, v0 + 1) * fu) * fv
    Image.fromarray(np.clip(c, 0, 255).astype(np.uint8)).save(out + k + '-c.jpg', quality=82)
L = {}
for i in scene['items']:
    r = 'tv' if i['room'] == 'tv2' else i['room']
    if r in shots: L.setdefault(r, []).append([i['name'], round(i['x'], 2), round(i['z'], 2), round(i['W'] * 100), round(i['D'] * 100)])
open(here + '/labels.js', 'w').write('// Written by prep.py: furniture as [name, x, y, width cm, depth cm]\nconst LABELS = ' + json.dumps(L, ensure_ascii=False).replace('], [', '],\n  [') + ';\n')
