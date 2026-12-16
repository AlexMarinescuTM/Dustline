# Run from the repository root:
#   blender -b dustline_blender/weapons/br7_battle_rifle_worn.blend --factory-startup \
#     -P dustline_blender/weapons/scripts/br7_bake.py -- src/game/models/br7_battle_rifle.glb 2048
# Bakes the worn BR-7's procedural Cycles materials (br7_worn_look.py) into textures and exports the
# gun as a .glb for the game (rifleLook.ts). Every mesh is unwrapped into one shared texture sheet and
# given one material: base colour, roughness and metalness (packed the glTF way), a tangent-space
# normal map. Objects are named for the game: each part's empty after its RifleParts field (gun, body,
# bolt, puller, knob, mag) and each mesh `<part>_<material>`, the material being rifleMaterials' key
# (not a dot: three.js's loader takes dots out of names).
# The rounds and the sight's glass stay out: the game draws its own.
import bpy, os, sys, math
import numpy as np

argv = sys.argv[sys.argv.index('--') + 1:]
out_glb = os.path.abspath(argv[0])
SIZE = int(argv[1]) if len(argv) > 1 else 2048
scene = bpy.context.scene

PART = {'br7_battle_rifle': 'gun', 'body': 'body', 'bolt_carrier': 'bolt', 'charging_handle': 'puller', 'charging_handle_knob': 'knob', 'magazine': 'mag'}
KEY = {'receiver_steel': 'metal', 'barrel_blued': 'steel', 'dark_steel': 'dark', 'magazine_painted': 'dark', 'walnut_stock': 'polymer', 'walnut_grip': 'grip'}

# ---- the meshes to bake, named for the game ------------------------------------------------
for o in list(bpy.data.objects):
    if o.type == 'MESH' and o.material_slots[0].material.name not in KEY:
        bpy.data.objects.remove(o)  # the rounds, the sight's glass
for name in ('round',):
    if name in bpy.data.objects:
        bpy.data.objects.remove(bpy.data.objects[name])
meshes = [o for o in bpy.data.objects if o.type == 'MESH']
for o in meshes:
    o.name = f'{PART[o.parent.name]}_{KEY[o.material_slots[0].material.name]}'
for old, new in PART.items():
    bpy.data.objects[old].name = new
names = sorted(o.name for o in meshes)
assert len(names) == len(set(names)), names
print('MESHES', names)

# ---- one shared UV sheet ----------------------------------------------------------------------
for o in meshes:
    me = o.data
    while me.uv_layers:
        me.uv_layers.remove(me.uv_layers[0])
    me.uv_layers.new(name='UVMap')
bpy.ops.object.select_all(action='DESELECT')
for o in meshes:
    o.select_set(True)
bpy.context.view_layer.objects.active = meshes[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
# The meshes came from three.js with every face's corners apart (no face joined to the next): join
# them, or each triangle unwraps as an island of its own
bpy.ops.mesh.remove_doubles(threshold=0.00001)
bpy.ops.mesh.select_all(action='SELECT')
# The islands keep their real sizes (scale_to_bounds off), so every part gets the same texel density
bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')
for o in meshes:  # flats flat, curves round (as br7_worn_look.py has it)
    o.data.shade_smooth()
    o.data.set_sharp_from_angle(angle=math.radians(35))

# ---- baking ------------------------------------------------------------------------------------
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
scene.cycles.use_denoising = False
bake = scene.render.bake
bake.margin = 8
bake.margin_type = 'EXTEND'
bake.use_clear = True

mats = sorted({o.material_slots[0].material for o in meshes}, key=lambda m: m.name)

def principled(m):
    return next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

def output(m):
    return next(n for n in m.node_tree.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)

def new_image(name, colour):
    img = bpy.data.images.new(name, SIZE, SIZE, alpha=False, float_buffer=not colour)
    img.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
    return img

def target(img):
    """Every material bakes into `img`: its active image node."""
    for m in mats:
        nt = m.node_tree
        n = nt.nodes.get('bake_target') or nt.nodes.new('ShaderNodeTexImage')
        n.name = 'bake_target'
        n.image = img
        for x in nt.nodes:
            x.select = False
        n.select = True
        nt.nodes.active = n

def bake_input(img, socket, samples):
    """Bakes what feeds the Principled BSDF's `socket` into `img`, through an emission shader."""
    target(img)
    saved = []
    for m in mats:
        nt = m.node_tree
        b, out = principled(m), output(m)
        saved.append((nt, out, out.inputs['Surface'].links[0].from_socket))
        em = nt.nodes.new('ShaderNodeEmission')
        em.name = 'bake_emit'
        src = b.inputs[socket]
        if src.links:
            nt.links.new(src.links[0].from_socket, em.inputs['Color'])
        else:
            v = src.default_value
            em.inputs['Color'].default_value = tuple(v)[:3] + (1,) if hasattr(v, '__len__') else (v, v, v, 1)
        nt.links.new(em.outputs['Emission'], out.inputs['Surface'])
    scene.cycles.samples = samples
    bpy.ops.object.bake(type='EMIT')
    for nt, out, was in saved:
        nt.links.new(was, out.inputs['Surface'])
        nt.nodes.remove(nt.nodes['bake_emit'])
    print('BAKED', img.name)

colour = new_image('br7_basecolor', True)
rough = new_image('br7_roughness', False)
metal = new_image('br7_metalness', False)
normal = new_image('br7_normal', False)
bake_input(colour, 'Base Color', 64)
bake_input(rough, 'Roughness', 64)
bake_input(metal, 'Metallic', 64)
target(normal)
scene.cycles.samples = 32
bake.normal_space = 'TANGENT'
bpy.ops.object.bake(type='NORMAL')
print('BAKED', normal.name)

# glTF packs roughness (G) and metalness (B) in one picture
px = lambda img: np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)
orm = np.ones((SIZE, SIZE, 4), dtype=np.float32)
orm[..., 1] = px(rough)[..., 0]
orm[..., 2] = px(metal)[..., 0]
rm = bpy.data.images.new('br7_roughness_metalness', SIZE, SIZE, alpha=False)
rm.colorspace_settings.name = 'Non-Color'
rm.pixels[:] = orm.ravel()
norm_px = px(normal)
normal8 = bpy.data.images.new('br7_normal8', SIZE, SIZE, alpha=False)
normal8.colorspace_settings.name = 'Non-Color'
normal8.pixels[:] = norm_px.ravel()

# ---- one baked material for the whole gun ------------------------------------------------------
baked = bpy.data.materials.new('br7_worn')
baked.use_nodes = True
baked.use_backface_culling = True  # one-sided, as the game's own materials are
nt = baked.node_tree
nt.nodes.clear()
out = nt.nodes.new('ShaderNodeOutputMaterial')
b = nt.nodes.new('ShaderNodeBsdfPrincipled')
nt.links.new(b.outputs['BSDF'], out.inputs['Surface'])
tc = nt.nodes.new('ShaderNodeTexImage'); tc.image = colour
nt.links.new(tc.outputs['Color'], b.inputs['Base Color'])
tr = nt.nodes.new('ShaderNodeTexImage'); tr.image = rm
sep = nt.nodes.new('ShaderNodeSeparateColor')
nt.links.new(tr.outputs['Color'], sep.inputs['Color'])
nt.links.new(sep.outputs['Green'], b.inputs['Roughness'])
nt.links.new(sep.outputs['Blue'], b.inputs['Metallic'])
tn = nt.nodes.new('ShaderNodeTexImage'); tn.image = normal8
nm = nt.nodes.new('ShaderNodeNormalMap')
nt.links.new(tn.outputs['Color'], nm.inputs['Color'])
nt.links.new(nm.outputs['Normal'], b.inputs['Normal'])
for o in meshes:
    o.material_slots[0].material = baked

# ---- export ------------------------------------------------------------------------------------
os.makedirs(os.path.dirname(out_glb), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type == 'MESH' or o.name in PART.values():
        o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=out_glb, export_format='GLB', use_selection=True, export_yup=True,
    export_apply=False, export_texcoords=True, export_normals=True, export_tangents=False,
    export_materials='EXPORT', export_image_format='WEBP', export_image_quality=92,
    export_animations=False, export_extras=False, export_cameras=False, export_lights=False,
)
print('EXPORTED', out_glb, os.path.getsize(out_glb))
for img, name in ((colour, 'basecolor'), (rm, 'roughness_metalness'), (normal8, 'normal')):
    img.filepath_raw = os.path.abspath(os.path.join('dustline_blender', 'weapons', 'textures', f'br7_battle_rifle_worn_{name}.png'))
    img.file_format = 'PNG'
    os.makedirs(os.path.dirname(img.filepath_raw), exist_ok=True)
    img.save()
    print('SAVED', img.filepath_raw)
