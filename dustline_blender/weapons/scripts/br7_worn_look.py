# Run from the repository root:
#   blender -b dustline_blender/weapons/br7_battle_rifle.blend --factory-startup \
#     -P dustline_blender/weapons/scripts/br7_worn_look.py -- look \
#     dustline_blender/weapons/br7_battle_rifle_worn.blend dustline_blender/weapons/previews/br7_battle_rifle_worn
# Mode 'before' renders the untouched gun with the same lights and cameras; pass '' for the .blend.
# Gives the BR-7 a worn look in Blender (Cycles materials, procedural): walnut furniture, worn
# parkerized/blued steel, a painted steel magazine worn at the edges, grime in the corners.
import bpy, os, sys, math
from mathutils import Vector

mode, out_blend, prefix = sys.argv[sys.argv.index('--') + 1:][:3]
# Blender reads a relative render path from the drive's root, not the working folder: make them absolute
out_blend = os.path.abspath(out_blend) if out_blend else ''
prefix = os.path.abspath(prefix)
scene = bpy.context.scene

# ---- node helpers -------------------------------------------------------------------------
def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for n in list(nt.nodes):
        nt.nodes.remove(n)
    return m, nt

def node(nt, kind, loc=(0, 0), **inputs):
    n = nt.nodes.new(kind)
    n.location = loc
    for k, v in inputs.items():
        if hasattr(n, k) and not k[0].isupper():
            setattr(n, k, v)
        else:
            n.inputs[k].default_value = v
    return n

def link(nt, a, b):
    nt.links.new(a, b)

def ramp(nt, fac, stops, loc=(0, 0)):
    r = node(nt, 'ShaderNodeValToRGB', loc)
    cr = r.color_ramp
    for i, (p, c) in enumerate(stops):
        e = cr.elements[i] if i < 2 else cr.elements.new(p)
        e.position = p
        e.color = (*c, 1) if len(c) == 3 else c
    link(nt, fac, r.inputs['Fac'])
    return r.outputs['Color']

def mix_col(nt, fac, a, b, loc=(0, 0)):
    n = node(nt, 'ShaderNodeMix', loc, data_type='RGBA')
    link(nt, fac, n.inputs[0])
    for sock, v in ((6, a), (7, b)):
        if isinstance(v, tuple):
            n.inputs[sock].default_value = (*v, 1) if len(v) == 3 else v
        else:
            link(nt, v, n.inputs[sock])
    return n.outputs[2]

def mix_f(nt, fac, a, b, loc=(0, 0)):
    n = node(nt, 'ShaderNodeMix', loc, data_type='FLOAT')
    link(nt, fac, n.inputs[0])
    for sock, v in ((2, a), (3, b)):
        if isinstance(v, (int, float)):
            n.inputs[sock].default_value = v
        else:
            link(nt, v, n.inputs[sock])
    return n.outputs[0]

def math_op(nt, op, a, b=None, c=None, clamp=False, loc=(0, 0)):
    n = node(nt, 'ShaderNodeMath', loc, operation=op, use_clamp=clamp)
    for i, v in enumerate((a, b, c)):
        if v is None:
            continue
        if isinstance(v, (int, float)):
            n.inputs[i].default_value = v
        else:
            link(nt, v, n.inputs[i])
    return n.outputs[0]

def obj_coords(nt, scale=(1, 1, 1), loc=(0, 0)):
    tc = node(nt, 'ShaderNodeTexCoord', loc)
    mp = node(nt, 'ShaderNodeMapping', (loc[0] + 200, loc[1]))
    mp.inputs['Scale'].default_value = scale
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    return mp.outputs['Vector']

def noise(nt, vec, scale, detail=6, rough=0.6, distortion=0.0, loc=(0, 0)):
    n = node(nt, 'ShaderNodeTexNoise', loc)
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    n.inputs['Distortion'].default_value = distortion
    link(nt, vec, n.inputs['Vector'])
    return n.outputs['Fac']

def edge_mask(nt, radius, lo, hi, loc=(0, 0)):
    """1 on sharp outside edges (the Bevel normal turned away from the true one), 0 on flats."""
    bev = node(nt, 'ShaderNodeBevel', loc)
    bev.samples = 8
    bev.inputs['Radius'].default_value = radius
    geo = node(nt, 'ShaderNodeNewGeometry', (loc[0], loc[1] - 160))
    dot = node(nt, 'ShaderNodeVectorMath', (loc[0] + 200, loc[1]), operation='DOT_PRODUCT')
    link(nt, bev.outputs['Normal'], dot.inputs[0])
    link(nt, geo.outputs['Normal'], dot.inputs[1])
    mr = node(nt, 'ShaderNodeMapRange', (loc[0] + 400, loc[1]))
    mr.inputs['From Min'].default_value = hi
    mr.inputs['From Max'].default_value = lo
    link(nt, dot.outputs['Value'], mr.inputs['Value'])
    return mr.outputs['Result']

def cavity_mask(nt, dist, loc=(0, 0)):
    """1 down in the corners and crevices (ambient occlusion, inverted)."""
    ao = node(nt, 'ShaderNodeAmbientOcclusion', loc)
    ao.samples = 12
    ao.inputs['Distance'].default_value = dist
    return math_op(nt, 'SUBTRACT', 1.0, ao.outputs['AO'], clamp=True, loc=(loc[0] + 200, loc[1]))

def scratches(nt, vec, density, loc=(0, 0)):
    """Fine bright scratch lines: noise stretched hard along one axis, thresholded thin."""
    out = None
    for i, (sx, sy, sz, rot) in enumerate(((900, 18, 900, 0.4), (900, 22, 900, -0.7), (25, 900, 900, 1.1))):
        mp = node(nt, 'ShaderNodeMapping', (loc[0], loc[1] - i * 220))
        mp.inputs['Scale'].default_value = (sx * density, sy * density, sz * density)
        mp.inputs['Rotation'].default_value = (rot, rot * 0.6, rot * 1.3)
        link(nt, vec, mp.inputs['Vector'])
        n = node(nt, 'ShaderNodeTexNoise', (loc[0] + 200, loc[1] - i * 220))
        n.inputs['Scale'].default_value = 1.0
        n.inputs['Detail'].default_value = 2
        link(nt, mp.outputs['Vector'], n.inputs['Vector'])
        mr = node(nt, 'ShaderNodeMapRange', (loc[0] + 400, loc[1] - i * 220))
        mr.inputs['From Min'].default_value = 0.505
        mr.inputs['From Max'].default_value = 0.53
        mr.inputs['To Min'].default_value = 0
        mr.inputs['To Max'].default_value = 1
        # a thin line where the noise crosses its middle: 1 - |n - 0.5| scaled
        d = math_op(nt, 'SUBTRACT', n.outputs['Fac'], 0.5, loc=(loc[0] + 400, loc[1] - i * 220))
        a = math_op(nt, 'ABSOLUTE', d)
        line = math_op(nt, 'LESS_THAN', a, 0.0025)
        # only in patches
        patch = noise(nt, vec, 9 + i * 3, 2, 0.5)
        gate = math_op(nt, 'GREATER_THAN', patch, 0.6)
        s = math_op(nt, 'MULTIPLY', line, gate)
        out = s if out is None else math_op(nt, 'MAXIMUM', out, s)
    return out

def bsdf(nt, loc=(1400, 0)):
    b = node(nt, 'ShaderNodeBsdfPrincipled', loc)
    o = node(nt, 'ShaderNodeOutputMaterial', (loc[0] + 300, loc[1]))
    link(nt, b.outputs['BSDF'], o.inputs['Surface'])
    return b

def bump(nt, height, strength, dist, b, loc=(1200, -500)):
    bp = node(nt, 'ShaderNodeBump', loc)
    bp.inputs['Strength'].default_value = strength
    bp.inputs['Distance'].default_value = dist
    link(nt, height, bp.inputs['Height'])
    link(nt, bp.outputs['Normal'], b.inputs['Normal'])

# ---- the materials ------------------------------------------------------------------------
def worn_steel(name, base, base_rough, metallic, wear, grime, seed):
    """Finished steel (parkerized or blued), worn to bright metal on the edges, scratched, grimy."""
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    vs = node(nt, 'ShaderNodeMapping', (-1200, 300))
    vs.inputs['Location'].default_value = (seed * 3.1, seed * 1.7, seed * 0.9)
    link(nt, v, vs.inputs['Vector'])
    v = vs.outputs['Vector']
    edge = edge_mask(nt, 0.0022, 0.8, 0.985, (-1100, 600))
    breakup = noise(nt, v, 110, 8, 0.72, loc=(-1100, 350))
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', breakup, 2.4, -0.3), clamp=True)
    worn = math_op(nt, 'MULTIPLY', worn, wear, clamp=True)
    worn = math_op(nt, 'GREATER_THAN', worn, 0.25)
    # dust settled on the upward faces, in patches
    geo = node(nt, 'ShaderNodeNewGeometry', (-1300, -900))
    sep = node(nt, 'ShaderNodeSeparateXYZ', (-1100, -900))
    link(nt, geo.outputs['Normal'], sep.inputs['Vector'])
    up = math_op(nt, 'MULTIPLY_ADD', sep.outputs['Z'], 1.5, -0.3, clamp=True)
    dust_n = noise(nt, v, 14, 6, 0.65, loc=(-1100, -1100))
    dust = math_op(nt, 'MULTIPLY', up, math_op(nt, 'MULTIPLY_ADD', dust_n, 2.0, -0.95, clamp=True), clamp=True)
    dust = math_op(nt, 'MULTIPLY', dust, 0.55 * grime)
    cav = cavity_mask(nt, 0.006, (-1100, 100))
    dirt_n = noise(nt, v, 60, 6, 0.6, loc=(-1100, -100))
    dirt = math_op(nt, 'MULTIPLY', cav, math_op(nt, 'MULTIPLY_ADD', dirt_n, 1.5, 0.2), clamp=True)
    dirt = math_op(nt, 'MULTIPLY', dirt, grime, clamp=True)
    scr = scratches(nt, v, 1.0, (-1100, -400))
    # broad smudges: the finish a little lighter, darker, rougher from place to place
    smudge = noise(nt, v, 18, 4, 0.5, loc=(-700, 500))
    col = ramp(nt, smudge, [(0.3, tuple(c * 0.88 for c in base)), (0.7, tuple(min(1, c * 1.12) for c in base))], (-500, 500))
    bare = (0.6, 0.6, 0.6)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.7), col, (0.4, 0.4, 0.41), (-250, 400))
    col = mix_col(nt, worn, col, bare, (-50, 400))
    col = mix_col(nt, dirt, col, (0.03, 0.028, 0.024), (150, 400))
    col = mix_col(nt, dust, col, (0.16, 0.135, 0.1), (300, 400))
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.42, base_rough - 0.2)
    rough = mix_f(nt, scr, rough, 0.3)
    rough = mix_f(nt, worn, rough, 0.22)
    rough = mix_f(nt, dirt, rough, 0.85)
    rough = mix_f(nt, dust, rough, 0.95)
    metal = mix_f(nt, worn, metallic, 1.0)
    metal = mix_f(nt, dirt, metal, 0.0)
    metal = mix_f(nt, dust, metal, 0.0)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, metal, b.inputs['Metallic'])
    pits = noise(nt, v, 900, 2, 0.5, loc=(900, -600))
    h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', pits, 0.3), math_op(nt, 'MULTIPLY', scr, -0.6))
    bump(nt, h, 0.25, 0.0004, b)
    return m

def walnut(name, seed):
    """Oiled walnut: grain along the gun, open pores, darker where hands have been, dented and scuffed."""
    m, nt = new_mat(name)
    tc = node(nt, 'ShaderNodeTexCoord', (-1600, 0))
    mp = node(nt, 'ShaderNodeMapping', (-1400, 0))
    mp.inputs['Location'].default_value = (seed * 2.3, seed * 0.7, seed * 1.9)
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    v = mp.outputs['Vector']
    # the grain: rings round an axis along the gun (Blender's Y), warped by noise
    warp_n = node(nt, 'ShaderNodeTexNoise', (-1200, 300))
    warp_n.inputs['Scale'].default_value = 9
    warp_n.inputs['Detail'].default_value = 4
    link(nt, v, warp_n.inputs['Vector'])
    warp = node(nt, 'ShaderNodeMix', (-1000, 200), data_type='VECTOR')
    warp.inputs[0].default_value = 0.02
    link(nt, v, warp.inputs[4])
    link(nt, warp_n.outputs['Color'], warp.inputs[5])
    stretch = node(nt, 'ShaderNodeMapping', (-800, 200))
    stretch.inputs['Scale'].default_value = (1.0, 0.022, 1.0)
    link(nt, warp.outputs[1], stretch.inputs['Vector'])
    wave = node(nt, 'ShaderNodeTexWave', (-600, 200))
    wave.wave_type = 'RINGS'
    wave.rings_direction = 'Y'
    wave.inputs['Scale'].default_value = 60
    wave.inputs['Distortion'].default_value = 1.2
    wave.inputs['Detail'].default_value = 2
    wave.inputs['Detail Scale'].default_value = 1.0
    link(nt, stretch.outputs['Vector'], wave.inputs['Vector'])
    # long irregular streaks over the rings: noise drawn out along the gun
    sv = node(nt, 'ShaderNodeMapping', (-800, 0))
    sv.inputs['Scale'].default_value = (1.0, 0.007, 1.0)
    link(nt, v, sv.inputs['Vector'])
    streak = noise(nt, sv.outputs['Vector'], 320, 10, 0.7, loc=(-600, 0))
    streak2 = noise(nt, sv.outputs['Vector'], 70, 6, 0.6, distortion=0.6, loc=(-600, -100))
    grain = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', wave.outputs['Fac'], 0.08), math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', streak, 0.62), math_op(nt, 'MULTIPLY', streak2, 0.3)))
    # open pores: tiny dark flecks stretched along the grain
    pv = node(nt, 'ShaderNodeMapping', (-800, -200))
    pv.inputs['Scale'].default_value = (1.0, 0.12, 1.0)
    link(nt, v, pv.inputs['Vector'])
    pores_n = noise(nt, pv.outputs['Vector'], 1400, 2, 0.5, loc=(-600, -200))
    pores = math_op(nt, 'GREATER_THAN', pores_n, 0.68)
    figure = noise(nt, v, 6, 3, 0.5, loc=(-600, 500))  # broad light and dark in the board
    col = ramp(nt, grain, [(0.38, (0.028, 0.012, 0.005)), (0.5, (0.058, 0.027, 0.012)), (0.62, (0.1, 0.05, 0.022))], (-300, 200))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', figure, 0.55), col, (0.03, 0.013, 0.006), (-100, 300))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', pores, 0.5), col, (0.018, 0.008, 0.004), (100, 300))
    # wear: the oil rubbed off on the edges (lighter, drier), grime in the corners, scuffs and dents
    edge = edge_mask(nt, 0.002, 0.9, 0.995, (-1100, -600))
    eb = noise(nt, v, 70, 6, 0.6, loc=(-1100, -850))
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', eb, 1.8, -0.2), clamp=True)
    cav = cavity_mask(nt, 0.008, (-1100, -1050))
    scuff_n = noise(nt, v, 35, 8, 0.7, loc=(-900, -1250))
    scuff = math_op(nt, 'GREATER_THAN', scuff_n, 0.66)
    dents_n = node(nt, 'ShaderNodeTexVoronoi', (-900, -1450))
    dents_n.inputs['Scale'].default_value = 160
    link(nt, v, dents_n.inputs['Vector'])
    dent = math_op(nt, 'LESS_THAN', dents_n.outputs['Distance'], 0.12)
    dgate = math_op(nt, 'GREATER_THAN', noise(nt, v, 12, 2, 0.5), 0.6)
    dent = math_op(nt, 'MULTIPLY', dent, dgate)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', worn, 0.45), col, (0.17, 0.095, 0.05), (300, 200))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scuff, 0.25), col, (0.15, 0.085, 0.045), (500, 200))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.8), col, (0.015, 0.01, 0.007), (700, 200))
    rough = math_op(nt, 'MULTIPLY_ADD', grain, 0.2, 0.36)
    rough = mix_f(nt, pores, rough, 0.7)
    rough = mix_f(nt, worn, rough, 0.62)
    rough = mix_f(nt, scuff, rough, 0.58)
    rough = mix_f(nt, cav, rough, 0.8)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Coat Weight'].default_value = 0.06  # the oil finish's sheen
    b.inputs['Coat Roughness'].default_value = 0.25
    h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', grain, 0.15), math_op(nt, 'MULTIPLY', pores, -0.4))
    h = math_op(nt, 'ADD', h, math_op(nt, 'MULTIPLY', dent, -0.8))
    bump(nt, h, 0.35, 0.0006, b)
    return m

def painted_mag(name):
    """A steel magazine in black paint, worn through to steel on the edges and the lips."""
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    edge = edge_mask(nt, 0.0012, 0.88, 0.99, (-1100, 500))
    bn = noise(nt, v, 120, 8, 0.7, loc=(-1100, 250))
    worn = math_op(nt, 'GREATER_THAN', math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', bn, 2.4, -0.3), clamp=True), 0.4)
    cav = cavity_mask(nt, 0.006, (-1100, 0))
    dust = noise(nt, v, 25, 5, 0.6, loc=(-1100, -200))
    scr = scratches(nt, v, 0.9, (-1100, -500))
    col = ramp(nt, dust, [(0.35, (0.008, 0.0085, 0.009)), (0.8, (0.02, 0.019, 0.018))], (-500, 300))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.4), col, (0.16, 0.16, 0.17))
    col = mix_col(nt, worn, col, (0.45, 0.45, 0.46))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.9), col, (0.03, 0.027, 0.022))
    rough = mix_f(nt, worn, mix_f(nt, scr, 0.5, 0.35), 0.25)
    metal = mix_f(nt, worn, mix_f(nt, scr, 0.0, 0.7), 1.0)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, metal, b.inputs['Metallic'])
    bump(nt, math_op(nt, 'MULTIPLY', scr, -0.5), 0.2, 0.0003, b)
    return m

def glass(name):
    m, nt = new_mat(name)
    b = bsdf(nt)
    b.inputs['Base Color'].default_value = (0.55, 0.75, 0.85, 1)
    b.inputs['Roughness'].default_value = 0.02
    b.inputs['Transmission Weight'].default_value = 0.9
    b.inputs['IOR'].default_value = 1.5
    return m

# ---- apply --------------------------------------------------------------------------------
def by_old(name):
    return [o for o in bpy.data.objects if o.type == 'MESH' and o.material_slots and o.material_slots[0].material and o.material_slots[0].material.name == name]

if mode == 'look':
    mats = {
        'mat_3a3d42': worn_steel('receiver_steel', (0.12, 0.122, 0.128), 0.5, 1.0, 1.0, 1.0, 1),  # receiver, top cover, sight body
        'mat_4a4c50': worn_steel('barrel_blued', (0.085, 0.09, 0.105), 0.34, 1.0, 0.7, 0.8, 2),  # barrel, front sight, handle, small steel
        'mat_1e1f21': worn_steel('dark_steel', (0.06, 0.06, 0.063), 0.55, 1.0, 0.8, 1.0, 3),  # butt plate, flash hider and other dark parts
        'mat_8c7b56': walnut('walnut_stock', 1),  # stock and handguard
        'mat_857557': walnut('walnut_grip', 2),  # pistol grip
        'mat_9fd8ff': glass('sight_glass'),
    }
    mag_paint = painted_mag('magazine_painted')
    for old, new in mats.items():
        for o in by_old(old):
            o.material_slots[0].material = new
    # the magazine body is dark too: paint it instead
    mag = bpy.data.objects.get('magazine')
    if mag:
        for o in mag.children_recursive:
            if o.type == 'MESH' and o.material_slots[0].material.name == 'dark_steel':
                o.material_slots[0].material = mag_paint
    # The imported normals blend across big flat faces (soft blotches and a seam along their
    # triangles' diagonals): clear them and smooth by angle, so curves stay round and flats flat
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
            if o.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        o.data.shade_smooth()
        o.data.set_sharp_from_angle(angle=math.radians(35))
    # rename the meshes after their new look
    for o in bpy.data.objects:
        if o.type == 'MESH' and o.material_slots and o.material_slots[0].material:
            base = o.material_slots[0].material.name
            if not o.name.startswith(base):
                o.name = base
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
    scene.render.engine = 'CYCLES'
    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    from field_wear import apply_wear
    apply_wear()
    if out_blend:
        bpy.ops.wm.save_as_mainfile(filepath=out_blend, compress=True)
        print('SAVED', out_blend)

# ---- preview renders (not saved) ----------------------------------------------------------
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for dev_type in ('OPTIX', 'CUDA'):
    try:
        prefs.compute_device_type = dev_type
        prefs.get_devices()
        if any(d.type == dev_type for d in prefs.devices):
            for d in prefs.devices:
                d.use = d.type == dev_type
            scene.cycles.device = 'GPU'
            break
    except Exception:
        pass
scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1600, 900
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'
world = bpy.data.worlds.new('Preview') if not scene.world else scene.world
scene.world = world
world.use_nodes = True
wn = world.node_tree
for n in list(wn.nodes):
    wn.nodes.remove(n)
env = wn.nodes.new('ShaderNodeTexEnvironment')
import os
env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world', 'city.exr'))
bg = wn.nodes.new('ShaderNodeBackground')
bg.inputs['Strength'].default_value = 0.9
out = wn.nodes.new('ShaderNodeOutputWorld')
wn.links.new(env.outputs['Color'], bg.inputs['Color'])
wn.links.new(bg.outputs['Background'], out.inputs['Surface'])
scene.render.film_transparent = False
# a plain backdrop: the camera sees grey, the gun is lit by the courtyard
lp = wn.nodes.new('ShaderNodeLightPath')
grey = wn.nodes.new('ShaderNodeBackground')
grey.inputs['Color'].default_value = (0.18, 0.185, 0.19, 1)
mixw = wn.nodes.new('ShaderNodeMixShader')
wn.links.new(lp.outputs['Is Camera Ray'], mixw.inputs[0])
wn.links.new(bg.outputs['Background'], mixw.inputs[1])
wn.links.new(grey.outputs['Background'], mixw.inputs[2])
wn.links.new(mixw.outputs['Shader'], out.inputs['Surface'])
key = bpy.data.objects.new('Key', bpy.data.lights.new('Key', 'AREA'))
key.data.energy = 60
key.data.size = 0.8
key.location = (0.9, -0.3, 0.9)
key.rotation_euler = (Vector((0, 0.3, 0)) - key.location).to_track_quat('-Z', 'Y').to_euler()
scene.collection.objects.link(key)

pts = [o.matrix_world @ Vector(c) for o in scene.objects if o.type == 'MESH' for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
centre = (lo + hi) / 2
cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
scene.collection.objects.link(cam)
scene.camera = cam

def shot(name, at, look, lens):
    cam.location = at
    cam.data.lens = lens
    cam.rotation_euler = (look - at).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{prefix}_{name}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', scene.render.filepath)

# the muzzle is towards +Y; the right side of the gun faces +X
shot('side', centre + Vector((1.75, 0, 0.1)), centre, 50)
receiver = Vector((centre.x, lo.y + (hi.y - lo.y) * 0.42, centre.z + 0.02))
shot('receiver', receiver + Vector((0.42, -0.22, 0.2)), receiver, 60)
stock = Vector((centre.x, lo.y + 0.12, centre.z - 0.02))
shot('stock', stock + Vector((0.45, 0.25, 0.12)), stock, 55)
