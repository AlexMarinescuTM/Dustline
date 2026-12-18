# Run from the repository root:
#   /Applications/Blender.app/Contents/MacOS/Blender -b dustline_blender/weapons/remington_870_field.blend \
#     --factory-startup -P dustline_blender/weapons/scripts/remington_870_game_bake.py -- src/game/models/remington_870_shotgun.glb 2048 12
# Bakes the Remington 870's worn Cycles materials (remington_870_model.py) into textures and exports
# the gun as a .glb for the game (shotgunModel.ts), as mp5_bake.py does the MP5's. (The viewer's
# .glb, glb/remington_870_field.glb, is remington_870_bake.py's: one mesh per Blender object.)
# Each moving part becomes one mesh, every mesh is unwrapped into one shared texture sheet and given
# one material: base colour, roughness and metalness (packed the glTF way), a tangent-space normal map.
# Objects are named for the game: the root `gun`, under it the parts' empties `body` (with the
# crossbolt safety and the action bar lock, which the game doesn't move), `slide` (the fore-end and
# the twin action bars), `bolt` and `trigger`, each holding one mesh `<part>_mesh`.
# Blender has the receiver's front at y = 0; the game has its back at z = 0, so every mesh is moved
# back by the receiver's length first. The glTF exporter turns Blender's axes into three.js's: the
# muzzle points -z, up is +y, the bore is the z axis (metres).
import bpy, os, sys, math
import numpy as np
from mathutils import Matrix

argv = sys.argv[sys.argv.index('--') + 1:]
out_glb = os.path.abspath(argv[0])
SIZE = int(argv[1]) if len(argv) > 1 else 2048
samples = int(argv[2]) if len(argv) > 2 else 64
scene = bpy.context.scene
scene.frame_set(1)  # every part at rest

PART = {'remington_870': 'gun', 'body': 'body', 'slide': 'slide', 'bolt': 'bolt', 'trigger': 'trigger'}
# folded into the body: parts the game leaves where they are
INTO_BODY = ('safety', 'action_bar_lock')

for o in bpy.data.objects:
    if o.animation_data:
        o.animation_data_clear()
    if o.type == 'EMPTY':
        o.location = (0, 0, 0)
        o.rotation_euler = (0, 0, 0)
        o.scale = (1, 1, 1)
for a in list(bpy.data.actions):
    bpy.data.actions.remove(a)
for o in list(bpy.data.objects):
    if o.type in ('LIGHT', 'CAMERA'):
        bpy.data.objects.remove(o)
bpy.context.view_layer.update()

# ---- modifiers applied, then one mesh per part ---------------------------------------------------
dg = bpy.context.evaluated_depsgraph_get()
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    old = o.data
    o.modifiers.clear()
    o.data = me
    if old.users == 0:
        bpy.data.meshes.remove(old)

# The receiver's back, where the game's z = 0 is
rec = bpy.data.objects['receiver']
REC_BACK = min((rec.matrix_world @ v.co).y for v in rec.data.vertices)
print('RECEIVER BACK', REC_BACK)
shift = Matrix.Translation((0, -REC_BACK, 0))
bpy.context.view_layer.update()
for o in [o for o in bpy.data.objects if o.type == 'MESH']:
    o.data.transform(shift @ o.matrix_world)  # (the empties above it are all at rest at the origin)
    o.matrix_parent_inverse = Matrix.Identity(4)
    o.matrix_basis = Matrix.Identity(4)

def join(objs, name, parent):
    bpy.ops.object.select_all(action='DESELECT')
    for o in objs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = objs[0]
    if len(objs) > 1:
        bpy.ops.object.join()
    j = bpy.context.view_layer.objects.active
    j.name = name
    mw = j.matrix_world.copy()
    j.parent = parent
    j.matrix_world = mw
    return j

meshes = []
for src, part in PART.items():
    if part == 'gun':
        continue
    empty = bpy.data.objects[src]
    kids = [o for o in empty.children_recursive if o.type == 'MESH']
    if part == 'body':
        for extra in INTO_BODY:
            kids += [o for o in bpy.data.objects[extra].children_recursive if o.type == 'MESH']
    meshes.append(join(kids, f'{part}_mesh', empty))
for extra in INTO_BODY:
    bpy.data.objects.remove(bpy.data.objects[extra])
for src, part in PART.items():
    bpy.data.objects[src].name = part
names = sorted(o.name for o in meshes)
print('MESHES', names, sum(len(o.data.polygons) for o in meshes), 'faces')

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
# The islands keep their real sizes (scale_to_bounds off), so every part gets the same texel density
bpy.ops.uv.smart_project(angle_limit=math.radians(55), island_margin=0.0, area_weight=0.0, correct_aspect=True, scale_to_bounds=False)
bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
bpy.ops.object.mode_set(mode='OBJECT')

# ---- baking ------------------------------------------------------------------------------------
scene.render.engine = 'CYCLES'
prefs = bpy.context.preferences.addons['cycles'].preferences
for dev_type in ('METAL', 'OPTIX', 'CUDA'):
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

mats = sorted({s.material for o in meshes for s in o.material_slots if s.material}, key=lambda m: m.name)
print('MATERIALS', [m.name for m in mats])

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

colour = new_image('r870_basecolor', True)
rough = new_image('r870_roughness', False)
metal = new_image('r870_metalness', False)
normal = new_image('r870_normal', False)
bake_input(colour, 'Base Color', samples)
bake_input(rough, 'Roughness', samples)
bake_input(metal, 'Metallic', samples)
target(normal)
scene.cycles.samples = max(1, samples // 2)
bake.normal_space = 'TANGENT'
bpy.ops.object.bake(type='NORMAL')
print('BAKED', normal.name)

# glTF packs roughness (G) and metalness (B) in one picture
px = lambda img: np.array(img.pixels[:], dtype=np.float32).reshape(SIZE, SIZE, 4)
orm = np.ones((SIZE, SIZE, 4), dtype=np.float32)
orm[..., 1] = px(rough)[..., 0]
orm[..., 2] = px(metal)[..., 0]
rm = bpy.data.images.new('r870_roughness_metalness', SIZE, SIZE, alpha=False)
rm.colorspace_settings.name = 'Non-Color'
rm.pixels[:] = orm.ravel()
normal8 = bpy.data.images.new('r870_normal8', SIZE, SIZE, alpha=False)
normal8.colorspace_settings.name = 'Non-Color'
normal8.pixels[:] = px(normal).ravel()

# ---- one baked material for the whole gun ------------------------------------------------------
baked = bpy.data.materials.new('r870_worn')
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
    o.data.materials.clear()
    o.data.materials.append(baked)

# ---- export ------------------------------------------------------------------------------------
os.makedirs(os.path.dirname(out_glb), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for o in bpy.data.objects:
    if o.type == 'MESH' or o.name in PART.values():
        o.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=out_glb, export_format='GLB', use_selection=True, export_yup=True,
    export_apply=False, export_texcoords=True, export_normals=True, export_tangents=False,
    export_materials='EXPORT', export_image_format='WEBP', export_image_quality=90,
    export_animations=False, export_extras=False, export_cameras=False, export_lights=False,
)
print('EXPORTED', out_glb, os.path.getsize(out_glb))
for img, name in ((colour, 'basecolor'), (rm, 'roughness_metalness'), (normal8, 'normal')):
    img.filepath_raw = os.path.abspath(os.path.join('dustline_blender', 'weapons', 'textures', f'remington_870_shotgun_{name}.png'))
    img.file_format = 'PNG'
    os.makedirs(os.path.dirname(img.filepath_raw), exist_ok=True)
    img.save()
    print('SAVED', img.filepath_raw)
