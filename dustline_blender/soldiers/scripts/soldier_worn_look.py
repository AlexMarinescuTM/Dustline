# Run from the repository root:
#   blender -b dustline_blender/soldiers/soldier.blend --factory-startup \
#     -P dustline_blender/soldiers/scripts/soldier_worn_look.py -- look \
#     dustline_blender/soldiers/soldier_worn.blend dustline_blender/soldiers/previews/soldier_worn
# Mode 'before' renders the untouched soldier with the same lights and cameras; pass '' for the .blend.
#
# Gives the soldier (exported from the game's Soldier.ts) a realistic, worn look in Cycles:
# - the uniform: a darker five-colour camouflage on ripstop, with folds, a cloth sheen in place of a
#   plastic shine, sun-bleached and rubbed patches, grime in the creases and dirt rising from the boots.
#   The camouflage is drawn in the uniform's own UVs (metres, as the game lays them) and repeats every
#   CAMO_TILE metres, seamlessly (noise on a torus), so it can be baked into the game's tile later;
# - the plate carrier, pouches, belt, pack and helmet cover: darker coyote nylon, dusty and scuffed;
# - gloves, boots and shemagh: cloth and suede, dusty;
# - skin with light under it (subsurface), a little oil on it;
# - the rifle: the BR-7's worn steel and walnut (br7_battle_rifle_worn.blend).
import bpy, os, sys, math
from mathutils import Vector

mode, out_blend, prefix = sys.argv[sys.argv.index('--') + 1:][:3]
# Blender reads a relative render path from the drive's root, not the working folder: make them absolute
out_blend = os.path.abspath(out_blend) if out_blend else ''
prefix = os.path.abspath(prefix)
scene = bpy.context.scene
CAMO_TILE = 0.84  # metres: the game's uniform tile (clothTextures.ts)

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

def ramp(nt, fac, stops, loc=(0, 0), interp='LINEAR'):
    r = node(nt, 'ShaderNodeValToRGB', loc)
    cr = r.color_ramp
    cr.interpolation = interp
    for i, (p, c) in enumerate(stops):
        e = cr.elements[i] if i < 2 else cr.elements.new(p)
        e.position = p
        e.color = (*c, 1) if len(c) == 3 else c
    link(nt, fac, r.inputs['Fac'])
    return r.outputs['Color']

def mix_col(nt, fac, a, b, loc=(0, 0), blend='MIX'):
    n = node(nt, 'ShaderNodeMix', loc, data_type='RGBA', blend_type=blend)
    if isinstance(fac, (int, float)):
        n.inputs[0].default_value = fac
    else:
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

def band(nt, x, lo, hi):
    """0 below `lo`, 1 above `hi`, smooth between."""
    mr = node(nt, 'ShaderNodeMapRange', interpolation_type='SMOOTHSTEP')
    mr.inputs['From Min'].default_value = lo
    mr.inputs['From Max'].default_value = hi
    link(nt, x, mr.inputs['Value'])
    return mr.outputs['Result']

def obj_coords(nt, scale=(1, 1, 1)):
    tc = node(nt, 'ShaderNodeTexCoord')
    mp = node(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = scale
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    return mp.outputs['Vector']

def noise(nt, vec, scale, detail=6, rough=0.6, distortion=0.0, w=None):
    n = node(nt, 'ShaderNodeTexNoise')
    n.noise_dimensions = '4D' if w is not None else '3D'
    n.inputs['Scale'].default_value = scale
    n.inputs['Detail'].default_value = detail
    n.inputs['Roughness'].default_value = rough
    n.inputs['Distortion'].default_value = distortion
    link(nt, vec, n.inputs['Vector'])
    if w is not None:
        if isinstance(w, (int, float)):
            n.inputs['W'].default_value = w
        else:
            link(nt, w, n.inputs['W'])
    return n.outputs['Fac']

def cavity_mask(nt, dist):
    """1 down in the creases and corners (ambient occlusion, inverted)."""
    ao = node(nt, 'ShaderNodeAmbientOcclusion')
    ao.samples = 12
    ao.inputs['Distance'].default_value = dist
    return math_op(nt, 'SUBTRACT', 1.0, ao.outputs['AO'], clamp=True)

def world_height(nt):
    geo = node(nt, 'ShaderNodeNewGeometry')
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    link(nt, geo.outputs['Position'], sep.inputs['Vector'])
    return sep.outputs['Z']

def uv_metres(nt):
    uv = node(nt, 'ShaderNodeUVMap')
    uv.uv_map = 'UVMap'
    return uv.outputs['UV']

def torus(nt, tile, uv_scale=1.0):
    """The UVs (metres, times `uv_scale`) wrapped onto a torus, repeating every `tile` metres:
    (vector, w) for 4D noise that tiles seamlessly. One turn is 2π noise units."""
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    uv = uv_metres(nt)
    if uv_scale != 1.0:
        sc = node(nt, 'ShaderNodeVectorMath', operation='SCALE')
        link(nt, uv, sc.inputs[0])
        sc.inputs['Scale'].default_value = uv_scale
        uv = sc.outputs['Vector']
    link(nt, uv, sep.inputs['Vector'])
    a = math_op(nt, 'MULTIPLY', sep.outputs['X'], 2 * math.pi / tile)
    b = math_op(nt, 'MULTIPLY', sep.outputs['Y'], 2 * math.pi / tile)
    vec = node(nt, 'ShaderNodeCombineXYZ')
    link(nt, math_op(nt, 'COSINE', a), vec.inputs['X'])
    link(nt, math_op(nt, 'SINE', a), vec.inputs['Y'])
    link(nt, math_op(nt, 'COSINE', b), vec.inputs['Z'])
    return vec.outputs['Vector'], math_op(nt, 'SINE', b)

def bsdf(nt):
    b = node(nt, 'ShaderNodeBsdfPrincipled', (1400, 0))
    o = node(nt, 'ShaderNodeOutputMaterial', (1700, 0))
    link(nt, b.outputs['BSDF'], o.inputs['Surface'])
    return b

def bump(nt, height, strength, dist, b, normal_in=None):
    n = node(nt, 'ShaderNodeBump')
    n.inputs['Strength'].default_value = strength
    n.inputs['Distance'].default_value = dist
    link(nt, height, n.inputs['Height'])
    if normal_in is not None:
        link(nt, normal_in, n.inputs['Normal'])
    link(nt, n.outputs['Normal'], b.inputs['Normal'])

def cloth_finish(b, rough=0.92, sheen=0.22, spec=0.2):
    """Cloth, not plastic: a soft sheen at grazing angles, little specular, very rough."""
    b.inputs['Sheen Weight'].default_value = sheen
    b.inputs['Sheen Roughness'].default_value = 0.5
    b.inputs['Sheen Tint'].default_value = (0.75, 0.7, 0.6, 1)
    b.inputs['Specular IOR Level'].default_value = spec
    if not b.inputs['Roughness'].links:
        b.inputs['Roughness'].default_value = rough

# ---- materials ------------------------------------------------------------------------------
# Five colours, darker than the game's tan desert pattern: an arid brown-khaki ground with
# olive, earth brown, dark umber and a few pale sand strokes (linear RGB)
CAMO = {
    'ground': (0.125, 0.102, 0.066),
    'olive': (0.060, 0.064, 0.034),
    'brown': (0.072, 0.045, 0.026),
    'umber': (0.022, 0.018, 0.013),
    'sand': (0.23, 0.195, 0.135),
}

def camo_pattern(nt, seed, uv_scale=1.0):
    """The camouflage, tiling every CAMO_TILE metres of UV: soft-edged blotches, brush-stroke shaped
    (distorted noise), layered."""
    vec, w = torus(nt, CAMO_TILE, uv_scale)
    def layer(scale, dist, lo, hi, s):
        n = noise(nt, vec, scale, 4, 0.55, dist, w=math_op(nt, 'ADD', w, s + seed))
        return band(nt, n, lo, hi)
    col = mix_col(nt, layer(1.1, 0.35, 0.49, 0.52, 0.0), CAMO['ground'], CAMO['olive'])
    col = mix_col(nt, layer(1.4, 0.45, 0.53, 0.56, 3.1), col, CAMO['brown'])
    col = mix_col(nt, layer(2.6, 0.5, 0.59, 0.62, 7.7), col, CAMO['umber'])
    col = mix_col(nt, layer(2.2, 0.6, 0.63, 0.66, 11.3), col, CAMO['sand'])
    # print noise: the dye isn't flat
    grain = noise(nt, vec, 40, 3, 0.6, w=w)
    return mix_col(nt, math_op(nt, 'MULTIPLY', grain, 0.18), col, (0.0, 0.0, 0.0), blend='MULTIPLY')

CAMO_PX = 1024

def bake_camo_tile(name, seed):
    """Draws the camouflage once into a seamless square picture of CAMO_TILE metres: a plane whose
    UVs run 0..1 is baked through an emission shader. The game can lay the same tile on (step 2)."""
    img = bpy.data.images.new(name, CAMO_PX, CAMO_PX, alpha=False)
    img.colorspace_settings.name = 'sRGB'
    bpy.ops.mesh.primitive_plane_add(size=1)
    plane = bpy.context.active_object
    m, nt = new_mat('camo_bake')
    em = node(nt, 'ShaderNodeEmission')
    o = node(nt, 'ShaderNodeOutputMaterial')
    link(nt, camo_pattern(nt, seed, CAMO_TILE), em.inputs['Color'])
    link(nt, em.outputs['Emission'], o.inputs['Surface'])
    ti = node(nt, 'ShaderNodeTexImage')
    ti.image = img
    nt.nodes.active = ti
    plane.data.materials.append(m)
    for ob in bpy.context.view_layer.objects:
        ob.select_set(ob == plane)
    bpy.context.view_layer.objects.active = plane
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 4
    scene.render.bake.margin = 0
    bpy.ops.object.bake(type='EMIT')
    bpy.data.objects.remove(plane)
    bpy.data.materials.remove(m)
    img.pack()
    print('BAKED', name)
    return img

def camo_colour(nt, img):
    """The camouflage tile laid on from three sides (box projection, blended where they meet) in
    the part's own space, one tile every CAMO_TILE metres: it never stretches on a rounded part."""
    ti = node(nt, 'ShaderNodeTexImage')
    ti.image = img
    ti.projection = 'BOX'
    ti.projection_blend = 0.3
    link(nt, obj_coords(nt, (1 / CAMO_TILE,) * 3), ti.inputs['Vector'])
    return ti.outputs['Color']

def worn_cloth(col, nt, b, dirt_up, bleach, seed):
    """Wear over a cloth colour: sun-bleached, rubbed patches, grime in the creases, dirt rising
    from the boots up to `dirt_up` metres, a film of dust."""
    v = obj_coords(nt)
    # sun-bleached and rubbed: lighter and greyer in big soft patches
    fade = band(nt, noise(nt, v, 3.0, 4, 0.6, w=None), 0.5, 0.75)
    fade = math_op(nt, 'MULTIPLY', fade, bleach * 0.6)
    pale = mix_col(nt, 0.4, col, (0.2, 0.18, 0.14))
    col = mix_col(nt, fade, col, pale)
    # grime in the creases and folds
    grime = math_op(nt, 'MULTIPLY', cavity_mask(nt, 0.05), 0.85)
    col = mix_col(nt, grime, col, (0.03, 0.025, 0.018))
    # dirt up from the ground, broken up
    z = world_height(nt)
    low = math_op(nt, 'SUBTRACT', 1.0, band(nt, z, 0.05, dirt_up), clamp=True)
    splash = band(nt, noise(nt, v, 9.0, 5, 0.65), 0.35, 0.65)
    dirt = math_op(nt, 'MULTIPLY', low, mix_f(nt, splash, 0.45, 1.0))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', dirt, 0.6), col, (0.062, 0.047, 0.031))  # dark earth
    # fine dust caught in the weave everywhere
    dust = band(nt, noise(nt, v, 60.0, 3, 0.6), 0.55, 0.8)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', dust, 0.12), col, (0.22, 0.185, 0.135))
    link(nt, col, b.inputs['Base Color'])
    # rubbed and dusty bits are a little rougher still; grime a touch shinier
    rough = math_op(nt, 'MULTIPLY_ADD', grime, -0.12, 0.93)
    link(nt, rough, b.inputs['Roughness'])

def cloth_height(nt):
    """The cloth's relief in the part's own space (no UV stretching): the fine weave, and folds and
    creases, long ones round the limbs and short ones."""
    v = obj_coords(nt)
    weave = noise(nt, v, 1500, 2, 0.5)
    mp = node(nt, 'ShaderNodeMapping')
    mp.inputs['Scale'].default_value = (14, 14, 4)
    link(nt, v, mp.inputs['Vector'])
    f1 = noise(nt, mp.outputs['Vector'], 1.0, 3, 0.5, 0.4)
    ridge = math_op(nt, 'POWER', math_op(nt, 'SUBTRACT', 1.0, math_op(nt, 'ABSOLUTE', math_op(nt, 'MULTIPLY_ADD', f1, 2.0, -1.0))), 3.0)
    f2 = noise(nt, v, 22, 3, 0.5)
    h = math_op(nt, 'MULTIPLY', weave, 0.12)
    h = math_op(nt, 'MULTIPLY_ADD', ridge, 0.9, h)
    return math_op(nt, 'MULTIPLY_ADD', f2, 0.35, h)

def uniform(name, tile, dirt_up, bleach):
    m, nt = new_mat(name)
    b = bsdf(nt)
    cloth_finish(b)
    worn_cloth(camo_colour(nt, tile), nt, b, dirt_up, bleach, 0)
    bump(nt, cloth_height(nt), 0.35, 0.004, b)
    return m

def nylon(name, base, keep_normal_from=None, dirt_up=0.35):
    """Cordura and webbing: the game's own weave and MOLLE normal maps kept, the colour redone."""
    m, nt = new_mat(name)
    b = bsdf(nt)
    cloth_finish(b, 0.9, 0.4, 0.28)
    worn_cloth(ramp(nt, noise(nt, obj_coords(nt), 14, 4, 0.6), [(0.3, tuple(c * 0.85 for c in base)), (0.7, tuple(c * 1.1 for c in base))]), nt, b, dirt_up, 0.6, 0)
    if keep_normal_from is not None:
        src = keep_normal_from.node_tree
        nm = next((n for n in src.nodes if n.type == 'NORMAL_MAP'), None)
        if nm is not None and nm.inputs['Color'].links:
            img_node = nm.inputs['Color'].links[0].from_node
            vec_in = img_node.inputs['Vector'].links
            mapping = vec_in[0].from_node if vec_in and vec_in[0].from_node.type == 'MAPPING' else None
            ti = node(nt, 'ShaderNodeTexImage')
            ti.image = img_node.image
            ti.image.colorspace_settings.name = 'Non-Color'
            if mapping is not None:
                mp = node(nt, 'ShaderNodeMapping')
                for k in ('Location', 'Rotation', 'Scale'):
                    mp.inputs[k].default_value = mapping.inputs[k].default_value
                link(nt, uv_metres(nt), mp.inputs['Vector'])
                link(nt, mp.outputs['Vector'], ti.inputs['Vector'])
            n2 = node(nt, 'ShaderNodeNormalMap')
            n2.inputs['Strength'].default_value = nm.inputs['Strength'].default_value
            link(nt, ti.outputs['Color'], n2.inputs['Color'])
            bump(nt, noise(nt, obj_coords(nt), 400, 3, 0.6), 0.15, 0.002, b, n2.outputs['Normal'])
    return m

def suede(name, base):
    m, nt = new_mat(name)
    b = bsdf(nt)
    cloth_finish(b, 0.97, 0.3, 0.15)
    worn_cloth(ramp(nt, noise(nt, obj_coords(nt), 30, 5, 0.65), [(0.3, tuple(c * 0.8 for c in base)), (0.75, base)]), nt, b, 0.2, 0.3, 0)
    bump(nt, noise(nt, obj_coords(nt), 300, 4, 0.7), 0.25, 0.002, b)
    return m

def skin_tune(m):
    """The game's skin: light under it (subsurface), a little oily shine, no plastic gloss."""
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    b.inputs['Subsurface Weight'].default_value = 0.35
    b.inputs['Subsurface Radius'].default_value = (1.0, 0.38, 0.2)
    b.inputs['Subsurface Scale'].default_value = 0.006
    b.inputs['Specular IOR Level'].default_value = 0.45
    if not b.inputs['Roughness'].links:
        b.inputs['Roughness'].default_value = 0.5
    b.inputs['Coat Weight'].default_value = 0.0

def hair_strands(m):
    """The game draws hair as stacked shells, each see-through between its strands: here each shell
    lets most light through (fine noise), so the layers add up to fuzz, not a solid block."""
    nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    b.inputs['Roughness'].default_value = 0.55
    b.inputs['Specular IOR Level'].default_value = 0.35
    strands = noise(nt, obj_coords(nt, (1, 1, 0.25)), 2600, 2, 0.5)
    alpha = math_op(nt, 'MULTIPLY_ADD', band(nt, strands, 0.66, 0.7), 0.5, 0.07)  # a faint film and the odd strand per shell
    tr = node(nt, 'ShaderNodeBsdfTransparent')
    mx = node(nt, 'ShaderNodeMixShader')
    link(nt, alpha, mx.inputs['Fac'])
    link(nt, tr.outputs['BSDF'], mx.inputs[1])
    link(nt, b.outputs['BSDF'], mx.inputs[2])
    link(nt, mx.outputs['Shader'], out.inputs['Surface'])

def append_br7():
    path = os.path.abspath(os.path.join('dustline_blender', 'weapons', 'br7_battle_rifle_worn.blend'))
    names = ['receiver_steel', 'barrel_blued', 'dark_steel', 'walnut_stock', 'walnut_grip']
    with bpy.data.libraries.load(path, link=False) as (src, dst):
        dst.materials = [n for n in src.materials if n in names]
    return {m.name: m for m in dst.materials if m}

def by_mat(name):
    return [o for o in bpy.data.objects if o.type == 'MESH' and o.material_slots and o.material_slots[0].material and o.material_slots[0].material.name.split('.')[0] == name]

if mode == 'look':
    camo = bake_camo_tile('camo_tile', 0.0)
    mats = {
        'uniform_shirt': uniform('uniform_shirt_camo', camo, 0.45, 0.8),
        'uniform_trousers': uniform('uniform_trousers_camo', camo, 0.75, 1.0),  # the same cloth, dirtier
        'plate_carrier_molle': nylon('plate_carrier_molle_worn', (0.118, 0.088, 0.055), bpy.data.materials.get('plate_carrier_molle')),
        'plate_carrier': nylon('plate_carrier_worn', (0.118, 0.088, 0.055), bpy.data.materials.get('plate_carrier')),
        'gear_cordura': nylon('gear_cordura_worn', (0.085, 0.068, 0.045), bpy.data.materials.get('gear_cordura')),
        'helmet_cover': uniform('helmet_cover_camo', camo, 0.0, 0.9),  # the helmet's cover in the same camouflage
        'shemagh': suede('shemagh_cotton', (0.33, 0.27, 0.18)),
        'glove': suede('glove_worn', (0.055, 0.05, 0.036)),
        'boot_suede': suede('boot_suede_worn', (0.105, 0.075, 0.048)),
    }
    for old, new in mats.items():
        for o in by_mat(old):
            o.material_slots[0].material = new
    skin_tune(bpy.data.materials['skin'])
    if 'hair' in bpy.data.materials:
        hair_strands(bpy.data.materials['hair'])
    for o in by_mat('team_band'):  # the team's colour, on cloth
        b = next(n for n in o.material_slots[0].material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
        b.inputs['Roughness'].default_value = 0.85
        b.inputs['Specular IOR Level'].default_value = 0.25
    for name in ('boot_sole', 'dark_hardware', 'headset'):
        for o in by_mat(name):
            b = next(n for n in o.material_slots[0].material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
            b.inputs['Roughness'].default_value = max(b.inputs['Roughness'].default_value, 0.75)
            b.inputs['Specular IOR Level'].default_value = 0.3
    br7 = append_br7()
    for old, new in (('rifle_metal', 'receiver_steel'), ('rifle_steel', 'barrel_blued'), ('rifle_dark', 'dark_steel'), ('rifle_polymer', 'walnut_stock'), ('rifle_grip', 'walnut_grip')):
        for o in by_mat(old):
            o.material_slots[0].material = br7[new]
    if out_blend:
        tile_png = os.path.join(os.path.dirname(out_blend), 'textures', 'camo_tile.png')
        os.makedirs(os.path.dirname(tile_png), exist_ok=True)
        camo.save(filepath=tile_png)
        print('SAVED', tile_png)
    for m in list(bpy.data.materials):
        if m.users == 0:
            bpy.data.materials.remove(m)
    for img in list(bpy.data.images):
        if img.users == 0:
            bpy.data.images.remove(img)
    scene.render.engine = 'CYCLES'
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
    except TypeError:
        pass
scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.render.resolution_x, scene.render.resolution_y = 1200, 1500
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

# Daylight: the city HDRI for the light, a warm low sun for the shape, a grey backdrop to the camera
world = scene.world or bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
wn = world.node_tree
for n in list(wn.nodes):
    wn.nodes.remove(n)
env = wn.nodes.new('ShaderNodeTexEnvironment')
env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world', 'city.exr'))
bg_light = wn.nodes.new('ShaderNodeBackground')
bg_light.inputs['Strength'].default_value = 0.9
wn.links.new(env.outputs['Color'], bg_light.inputs['Color'])
bg_cam = wn.nodes.new('ShaderNodeBackground')
bg_cam.inputs['Color'].default_value = (0.18, 0.18, 0.18, 1)
lp = wn.nodes.new('ShaderNodeLightPath')
mix = wn.nodes.new('ShaderNodeMixShader')
wn.links.new(lp.outputs['Is Camera Ray'], mix.inputs['Fac'])
wn.links.new(bg_light.outputs['Background'], mix.inputs[1])
wn.links.new(bg_cam.outputs['Background'], mix.inputs[2])
out = wn.nodes.new('ShaderNodeOutputWorld')
wn.links.new(mix.outputs['Shader'], out.inputs['Surface'])

sun = bpy.data.objects.new('Sun', bpy.data.lights.new('Sun', 'SUN'))
sun.data.energy = 3.0
sun.data.angle = math.radians(1.5)
sun.data.color = (1.0, 0.93, 0.82)
sun.rotation_euler = (math.radians(50), 0, math.radians(145))
scene.collection.objects.link(sun)

pts = [o.matrix_world @ Vector(c) for o in scene.objects if o.type == 'MESH' for c in o.bound_box]
lo = Vector((min(p.x for p in pts), min(p.y for p in pts), min(p.z for p in pts)))
hi = Vector((max(p.x for p in pts), max(p.y for p in pts), max(p.z for p in pts)))
centre = (lo + hi) / 2
# Which way he faces: towards his rifle's muzzle (the rifle reaches out in front of him)
rifle = [o for o in scene.objects if o.type == 'MESH' and o.material_slots and o.material_slots[0].material and o.material_slots[0].material.name.startswith(('rifle_', 'receiver_steel', 'barrel_blued', 'dark_steel', 'walnut_'))]
rc = sum((o.matrix_world @ Vector(c) for o in rifle for c in o.bound_box), Vector()) / max(1, 8 * len(rifle))
fwd = Vector((rc.x - centre.x, rc.y - centre.y, 0)).normalized()
side = Vector((-fwd.y, fwd.x, 0))
print('FACING', tuple(round(v, 2) for v in fwd))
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

mid = Vector((centre.x, centre.y, (lo.z + hi.z) / 2))
shot('full', mid + fwd * 3.6 + side * 1.6 + Vector((0, 0, 0.25)), mid, 50)
chest = Vector((centre.x, centre.y, lo.z + 1.35))
shot('chest', chest + fwd * 1.3 + side * 0.55 + Vector((0, 0, 0.1)), chest, 60)
legs = Vector((centre.x, centre.y, lo.z + 0.5))
shot('legs', legs + fwd * 1.5 - side * 0.7 + Vector((0, 0, 0.15)), legs, 55)
shot('back', mid - fwd * 3.6 + side * 1.2 + Vector((0, 0, 0.3)), mid, 50)
