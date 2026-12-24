# Renders the furnished house with Blender's Cycles, so light bounces the way it does in a real room.
# usage: python render.py scene.glb shots.json outdir [shot ...]
import bpy, json, math, sys, re, os, time
from mathutils import Vector
glb, shots, out, only = sys.argv[1], json.load(open(sys.argv[2])), sys.argv[3], sys.argv[4:]
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
sc = bpy.context.scene; data = json.load(open(glb.replace('.glb', '.json')))
P = lambda p: Vector((p[0], -p[2], p[1]))
lin = lambda h: [((int(h[i:i+2], 16) / 255 + .055) / 1.055) ** 2.4 if int(h[i:i+2], 16) > 10 else int(h[i:i+2], 16) / 3295 for i in (1, 3, 5)]

# ---------- materials: three.js names say what each one is ----------
def fix(m):
    n = re.sub(r'\.\d+$', '', m.name); t = m.node_tree; b = next((x for x in t.nodes if x.type == 'BSDF_PRINCIPLED'), None)
    if not b: return
    N, L, s = t.nodes, t.links, b.inputs
    img = next((x for x in N if x.type == 'TEX_IMAGE'), None)
    def bump(src, k, d): q = N.new('ShaderNodeBump'); q.inputs['Strength'].default_value = k; q.inputs['Distance'].default_value = d; L.new(src, q.inputs['Height']); L.new(q.outputs[0], s['Normal']); return q
    def noise(scale, detail=4):
        c = N.new('ShaderNodeTexCoord'); q = N.new('ShaderNodeTexNoise'); q.inputs['Scale'].default_value = scale; q.inputs['Detail'].default_value = detail; L.new(c.outputs['Object'], q.inputs['Vector']); return q.outputs[0]
    def rough(lo, hi, src): q = N.new('ShaderNodeMapRange'); q.inputs['To Min'].default_value = lo; q.inputs['To Max'].default_value = hi; L.new(src, q.inputs[0]); L.new(q.outputs[0], s['Roughness'])
    def swap(node): o = next(x for x in N if x.type == 'OUTPUT_MATERIAL'); L.new(node.outputs[0], o.inputs[0])
    def alphaoff():
        for l in list(s['Alpha'].links): L.remove(l)
        s['Alpha'].default_value = 1
    if n.startswith('gl#'):   # clear glass: lets light through, still mirrors at a slant
        a, g, mx, f = N.new('ShaderNodeBsdfTransparent'), N.new('ShaderNodeBsdfGlossy'), N.new('ShaderNodeMixShader'), N.new('ShaderNodeFresnel')
        a.inputs[0].default_value = (.93, .96, .95, 1); g.inputs['Roughness'].default_value = .01; f.inputs[0].default_value = 1.45
        L.new(f.outputs[0], mx.inputs[0]); L.new(a.outputs[0], mx.inputs[1]); L.new(g.outputs[0], mx.inputs[2]); swap(mx)
    elif n.startswith('sh#') or n.startswith('p#c4d0d1'):   # frosted glass, thin blinds, roof panels
        a, g, mx = N.new('ShaderNodeBsdfTranslucent'), N.new('ShaderNodeBsdfPrincipled'), N.new('ShaderNodeMixShader'); c = (*lin('#eef0ea' if '#e9d7dc' in n else n[2:9] if n[0] == 's' else '#e4eeee'), 1)
        a.inputs[0].default_value = c; g.inputs['Base Color'].default_value = c; g.inputs['Roughness'].default_value = .35; mx.inputs[0].default_value = .3; L.new(a.outputs[0], mx.inputs[1]); L.new(g.outputs[0], mx.inputs[2]); swap(mx)
    elif n.startswith('g#'):
        s['Emission Color'].default_value = (*lin(n[1:8]), 1); s['Emission Strength'].default_value = 5
    elif n.startswith('planks'):
        o = json.loads(re.search(r'\{.*\}', n)[0]); tile = o.get('gap') in (.22, .3); floor = not o.get('long') or o.get('knots') and o.get('v')
        bump(img.outputs[0], .25 if floor else .5, .002); rough(.28, .5, img.outputs[0]) if floor else s['Roughness'].__setattr__('default_value', .5); s['Coat Weight'].default_value = .15 if floor else 0; s['Coat Roughness'].default_value = .25
    elif n.startswith('grain'): bump(img.outputs[0], .2, .001); rough(.36, .56, img.outputs[0])
    elif n.startswith(('weave', 'boucle', 'stripe', 'plaid')):
        bump(noise(420, 2), .5, .0015); s['Roughness'].default_value = .95; s['Sheen Weight'].default_value = .35; s['Sheen Roughness'].default_value = .5; s['Specular IOR Level'].default_value = .2
    elif n.startswith('plaster'): bump(noise(90, 6), .12, .002); s['Roughness'].default_value = .88; s['Specular IOR Level'].default_value = .25
    elif n.startswith('concrete'): bump(img.outputs[0], .3, .002); s['Roughness'].default_value = .3
    elif n.startswith('brick'): bump(img.outputs[0], .8, .006)
    elif n.startswith('picscreen'): s['Emission Strength'].default_value = 1.2 if '"glow"' in n else 0; s['Roughness'].default_value = .12
    if n.startswith('picscreen') and '#101418' in n:   # a TV that is switched off
        for l in list(s['Base Color'].links): L.remove(l)
        s['Base Color'].default_value = (.006, .007, .008, 1)
    elif n.startswith('pic') and re.match(r'pic(persian|berber|plain|kilim|rug)', n): bump(noise(300, 3), .8, .004); s['Roughness'].default_value = 1; s['Sheen Weight'].default_value = .3
    elif n.startswith('p#') and '"metalness"' in n:
        s['Metallic'].default_value = 1; s['Roughness'].default_value = max(.16, s['Roughness'].default_value)
    elif n.startswith('p#'): bump(noise(160, 2), .03, .001)
    if not n.startswith('pic') or 'glow' not in n: alphaoff()
for m in bpy.data.materials: fix(m)
for o in bpy.data.objects:   # soften edges so they catch light
    if o.type == 'MESH':
        for q in o.data.polygons: q.use_smooth = q.use_smooth

# ---------- light ----------
w = bpy.data.worlds.new('sky'); sc.world = w; w.use_nodes = True; nt = w.node_tree; bg = nt.nodes['Background']; sky = nt.nodes.new('ShaderNodeTexSky')
kinds = [e.identifier for e in sky.bl_rna.properties['sky_type'].enum_items]; sky.sky_type = 'MULTIPLE_SCATTERING' if 'MULTIPLE_SCATTERING' in kinds else kinds[0]
sky.sun_disc = False; sky.sun_elevation = math.radians(38); nt.links.new(sky.outputs[0], bg.inputs[0]); bg.inputs[1].default_value = .16
S = bpy.data.lights.new('sun', 'SUN'); S.energy = 4.2; S.angle = math.radians(1.2); S.color = lin('#fff0d8'); so = bpy.data.objects.new('sun', S); sc.collection.objects.link(so); so.rotation_euler = Vector((-.75, .55, -.8)).to_track_quat('-Z', 'Y').to_euler()
# lawn and a hedge outside, so windows do not look onto nothing
def slab(name, col, loc, size):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc); o = bpy.context.object; o.scale = size; m = bpy.data.materials.new(name); m.use_nodes = True; b = m.node_tree.nodes['Principled BSDF']; b.inputs['Base Color'].default_value = (*lin(col), 1); b.inputs['Roughness'].default_value = 1; o.data.materials.append(m)
    N, L = m.node_tree.nodes, m.node_tree.links; g = N.new('ShaderNodeNewGeometry')
    def noise(k, d): q = N.new('ShaderNodeTexNoise'); q.inputs['Scale'].default_value = k; q.inputs['Detail'].default_value = d; L.new(g.outputs['Position'], q.inputs['Vector']); return q.outputs[0]
    ramp = N.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position, ramp.color_ramp.elements[1].position = .36, .66; ramp.color_ramp.elements[0].color = (*[c * .35 for c in lin(col)], 1); ramp.color_ramp.elements[1].color = (*[min(1, c * 1.5) for c in lin(col)], 1)
    L.new(noise(5 if name == 'hedge' else 1.2, 8), ramp.inputs[0]); L.new(ramp.outputs[0], b.inputs['Base Color']); r = N.new('ShaderNodeBump'); r.inputs['Distance'].default_value = .2; L.new(noise(22, 5), r.inputs['Height']); L.new(r.outputs[0], b.inputs['Normal'])
slab('lawn', '#6f8a4e', (.5, -4.3, -.34), (70, 70, .1))
for loc, size in [((.5, 5, .7), (40, .8, 2)), ((.5, -15, .7), (40, .8, 2)), ((-13, -4, .7), (.8, 40, 2)), ((14, -4, .7), (.8, 40, 2))]: slab('hedge', '#5d7a45', loc, size)
lamps = []
for l in data['lights']:
    flat = l['p'][1] >= 1.9 and l['k'] >= 2   # flush ceiling lights shine down, not onto the ceiling
    q = bpy.data.lights.new('lamp', 'AREA' if flat else 'POINT'); q.color = lin(l['c'])
    if flat: q.shape = 'DISK'; q.size = .35; l['p'][1] = 2.27
    else: q.shadow_soft_size = .09
    o = bpy.data.objects.new('lamp', q); o.location = P(l['p']); o.visible_glossy = False; sc.collection.objects.link(o); lamps.append((q, l))

# ---------- render ----------
sc.render.engine = 'CYCLES'; c = sc.cycles; c.device = 'CPU'; c.use_denoising = True; c.denoiser = 'OPENIMAGEDENOISE'; c.max_bounces = 10; c.diffuse_bounces = 5; c.transparent_max_bounces = 16; c.caustics_reflective = c.caustics_refractive = False; c.sample_clamp_indirect = 6; c.use_adaptive_sampling = True; c.adaptive_threshold = .02
sc.view_settings.view_transform = 'AgX'; sc.view_settings.look = 'AgX - Medium High Contrast'; sc.render.image_settings.file_format = 'JPEG'; sc.render.image_settings.quality = 86; sc.render.use_persistent_data = True; sc.render.threads_mode = 'AUTO'
cd = bpy.data.cameras.new('cam'); cam = bpy.data.objects.new('cam', cd); sc.collection.objects.link(cam); sc.camera = cam
for name, s in shots.items():
    if only and name not in only: continue
    top = s.get('top')
    for o in bpy.data.objects:
        g = o.parent.name if o.parent and o.parent.type == 'EMPTY' else ''
        if g: o.hide_render = g[0] in 'uhC' if top else bool(o.data) and any(m and m.name.startswith('p#22302b') for m in o.data.materials) # dark caps only close cut walls
    t = time.time(); cam.location = P(s['at']); d = P(s['to']) - P(s['at']); pano = s.get('pano')
    if pano: d.z = 0
    cam.rotation_euler = (0, 0, 0) if top else d.to_track_quat('-Z', 'Y').to_euler(); cd.clip_start = .02
    cd.type = 'PANO' if pano else 'ORTHO' if top else 'PERSP'; cd.ortho_scale = top or 6
    if pano: cd.panorama_type = 'EQUIRECTANGULAR'; cd.latitude_min, cd.latitude_max = math.radians(-65), math.radians(50)
    else: cd.angle = math.radians(s.get('fov', 75))
    sc.render.resolution_x, sc.render.resolution_y = s['size']; c.samples = s.get('spp', 64); sc.view_settings.exposure = s.get('ev', 0)
    night = s.get('night', 0); bg.inputs[1].default_value = .004 if night else .16; S.energy = .02 if night else 4.2
    for q, l in lamps: q.energy = l['k'] * s.get('lamp', 6)
    sc.render.filepath = os.path.join(out, name + '.jpg'); bpy.ops.render.render(write_still=True); print('done', name, round(time.time() - t), 's', flush=True)
