# Run from the repository root:
#   /Applications/Blender.app/Contents/MacOS/Blender -b dustline_blender/weapons/remington_870_field.blend \
#     --factory-startup -P dustline_blender/weapons/scripts/remington_870_icon.py -- <out.json>
# Traces the 870's loadout icon (src/components/gunIcons.ts), as mp5_icon.py does the MP5's: the gun
# drawn flat from its right side (muzzle to the right) three times, and each picture's outline traced
# into an SVG path, in units of 10 mm. `all`: the whole gun; `mid`: its steel and walnut (the recoil
# pad, the grip cap and the beads left out); `light`: the walnut (the stock and the fore-end). Each
# outline follows the pixels' edges (0.5 mm), then is simplified.
import bpy, json, math, os, sys
import numpy as np

out = os.path.abspath(sys.argv[sys.argv.index('--') + 1])
PX = 0.5  # mm per pixel
scene = bpy.context.scene
scene.frame_set(1)

LIGHT = {'stock', 'fore_end'}
METAL = {'receiver_steel', 'barrel_blued', 'dark_steel', 'rib_matte', 'guard_alloy', 'bolt_steel'}

meshes = [o for o in bpy.data.objects if o.type == 'MESH' and o.visible_get() and o.matrix_world.to_scale().x > 0.01]
def mat(o):
    return o.material_slots[0].material.name if o.material_slots and o.material_slots[0].material else ''
SETS = {
    'all': set(meshes),
    'mid': {o for o in meshes if o.name in LIGHT or mat(o) in METAL},
    'light': {o for o in meshes if o.name in LIGHT},
}

pts = [o.matrix_world @ v.co for o in meshes for v in o.data.vertices]
lo_y, hi_y = min(p.y for p in pts), max(p.y for p in pts)
lo_z, hi_z = min(p.z for p in pts), max(p.z for p in pts)
W = int(math.ceil((hi_y - lo_y) * 1000 / PX)) + 4
H = int(math.ceil((hi_z - lo_z) * 1000 / PX)) + 4

cam = bpy.data.objects.new('IconCam', bpy.data.cameras.new('IconCam'))
scene.collection.objects.link(cam)
cam.data.type = 'ORTHO'
cam.data.ortho_scale = max(W, H) * PX / 1000
cam.location = (1.0, (lo_y + hi_y) / 2, (lo_z + hi_z) / 2)
cam.rotation_euler = (math.radians(90), 0, math.radians(90))  # looking along -x, up +z: +y (the muzzle) to the right
scene.camera = cam
scene.render.engine = 'BLENDER_WORKBENCH'
scene.display.shading.light = 'FLAT'
scene.display.shading.color_type = 'SINGLE'
scene.display.shading.single_color = (1, 1, 1)
scene.display.render_aa = 'OFF'
scene.world = scene.world or bpy.data.worlds.new('W')
scene.world.color = (0, 0, 0)
scene.render.resolution_x, scene.render.resolution_y = W, H
scene.render.resolution_percentage = 100
scene.render.film_transparent = False
scene.view_settings.view_transform = 'Standard'
scene.render.image_settings.file_format = 'PNG'
scene.render.image_settings.color_mode = 'BW'


def mask(objs):
    for o in meshes:
        o.hide_render = o not in objs
    path = os.path.join(bpy.app.tempdir, 'r870_icon_mask.png')
    scene.render.filepath = path
    bpy.ops.render.render(write_still=True)
    img = bpy.data.images.load(path)
    a = np.array(img.pixels[:], dtype=np.float32).reshape(img.size[1], img.size[0], img.channels)[..., 0]
    bpy.data.images.remove(img)
    return a[::-1] > 0.5  # rows top to bottom


def loops(m):
    """The filled pixels' outline: edges between filled and empty pixels, chained into loops with the
    filled side on the left (holes come out the other way round), in pixel-corner coordinates."""
    h, w = m.shape
    p = np.zeros((h + 2, w + 2), bool)
    p[1:-1, 1:-1] = m
    nxt = {}
    for y in range(h + 2):
        for x in range(w + 2):
            if not p[y, x]:
                continue
            # pixel (x, y) spans corners (x-1..x, y-1..y) in mask coordinates
            X, Y = x - 1, y - 1
            if not p[y - 1, x]: nxt[(X + 1, Y)] = (X, Y)          # top edge, right to left
            if not p[y + 1, x]: nxt[(X, Y + 1)] = (X + 1, Y + 1)  # bottom edge, left to right
            if not p[y, x - 1]: nxt[(X, Y)] = (X, Y + 1)          # left edge, downwards
            if not p[y, x + 1]: nxt[(X + 1, Y + 1)] = (X + 1, Y)  # right edge, upwards
    out = []
    while nxt:
        start = next(iter(nxt))
        loop = [start]
        cur = nxt.pop(start)
        while cur != start:
            loop.append(cur)
            cur = nxt.pop(cur)
        out.append(loop)
    return out


def simplify(pts, tol):
    """Douglas-Peucker on a closed loop."""
    def dp(seg):
        if len(seg) < 3:
            return seg
        a, b = np.array(seg[0], float), np.array(seg[-1], float)
        ab = b - a
        L = np.hypot(*ab)
        best, bi = -1.0, 0
        for i in range(1, len(seg) - 1):
            q = np.array(seg[i], float) - a
            d = abs(ab[0] * q[1] - ab[1] * q[0]) / L if L > 1e-9 else np.hypot(*q)
            if d > best:
                best, bi = d, i
        if best <= tol:
            return [seg[0], seg[-1]]
        return dp(seg[:bi + 1])[:-1] + dp(seg[bi:])
    far = max(range(len(pts)), key=lambda i: (pts[i][0] - pts[0][0]) ** 2 + (pts[i][1] - pts[0][1]) ** 2)
    return dp(pts[:far + 1])[:-1] + dp(pts[far:] + [pts[0]])[:-1]


U = PX / 10  # pixels to icon units (10 mm)
masks = {k: mask(v) for k, v in SETS.items()}
ys, xs = np.nonzero(masks['all'])
x0, y0 = xs.min(), ys.min()
paths, sizes = {}, None
for k, m in masks.items():
    d = []
    for loop in loops(m):
        if len(loop) < 8:
            continue  # a speck
        s = simplify(loop, 1.4)
        d.append('M' + 'L'.join(f'{round((x - x0) * U, 1):g} {round((y - y0) * U, 1):g}' for x, y in s) + 'Z')
    paths[k] = ''.join(d)
w = round((xs.max() + 1 - x0) * U, 1)
h = round((ys.max() + 1 - y0) * U, 1)
json.dump({'w': w, 'h': h, **paths}, open(out, 'w'))
print('ICON', w, h, {k: len(v) for k, v in paths.items()})
