# Run from the repository root:
#   blender -b --factory-startup -P dustline_blender/soldiers/scripts/soldier_pose_renders.py -- \
#     <soldier.glb> <out prefix>
#
# Renders how a soldier holds his rifle: a .glb of one soldier exported from the game (Soldier.ts,
# at the origin, facing -z in three.js, his materials named by role as in glb/soldier.glb), given the
# worn look (soldier_worn_look.py: its materials, light, world and render settings), then shot from
# his right side, from the front-right, and close up from his right at eye height (aiming, the eye and
# the sight on one level line).
import bpy, os, sys, math
from mathutils import Vector

glb, prefix = sys.argv[sys.argv.index('--') + 1:][:2]
glb, prefix = os.path.abspath(glb), os.path.abspath(prefix)

# An empty scene, then the soldier
bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)

# The worn look, its light and render settings: soldier_worn_look.py up to its own cameras
here = os.path.dirname(os.path.abspath(__file__))
src = open(os.path.join(here, 'soldier_worn_look.py')).read()
src = src[:src.index('def shot(')]
sys.argv = [sys.argv[0], '--', 'look', '', prefix]
look = {'__name__': 'soldier_worn_look'}
exec(compile(src, 'soldier_worn_look.py', 'exec'), look)
scene, cam = look['scene'], look['cam']

# Apple GPUs too (the look script tries OptiX and CUDA)
prefs = bpy.context.preferences.addons['cycles'].preferences
try:
    prefs.compute_device_type = 'METAL'
    prefs.get_devices()
    if any(d.type == 'METAL' for d in prefs.devices):
        for d in prefs.devices:
            d.use = d.type == 'METAL'
        scene.cycles.device = 'GPU'
except TypeError:
    pass
scene.cycles.samples = 128
scene.render.resolution_x, scene.render.resolution_y = 1600, 1200

# He faces three.js's -z: Blender's +y once imported; his right is +x
fwd, right, up = Vector((0, 1, 0)), Vector((1, 0, 0)), Vector((0, 0, 1))
lo = look['lo']
head = Vector((0, 0, lo.z + 1.6))
chest = Vector((0, 0, lo.z + 1.35))

def shot(name, at, target, lens):
    cam.location = at
    cam.data.lens = lens
    cam.rotation_euler = (target - at).to_track_quat('-Z', 'Y').to_euler()
    scene.render.filepath = f'{prefix}_{name}.png'
    bpy.ops.render.render(write_still=True)
    print('RENDERED', scene.render.filepath)

shot('side', chest + right * 2.6 + fwd * 0.35 + up * 0.05, chest + fwd * 0.3, 50)
shot('front', chest + fwd * 2.3 + right * 1.2 + up * 0.15, chest + fwd * 0.2, 50)
eye = Vector((0.13, 0.4, lo.z + 1.53))
shot('eye', eye + right * 1.1, eye, 55)
