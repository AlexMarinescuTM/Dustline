"""Extra wear for the Dustline Cycles materials. Run on a finished scene before baking:
blender -b <file.blend> -P dustline_blender/weapons/scripts/field_wear.py -- <output.blend>
The scratch mask is generated in Blender and packed in the file, with no external image paths.
"""
import math
import os
import sys
import bpy
import numpy as np


def scratch_sheet():
    """Seamless 24 cm stamp. Red is exposed finish, green is dirt in old cuts, blue is depth."""
    size = 1536
    pixels = np.zeros((size, size, 4), dtype=np.float32)
    pixels[:, :, 3] = 1
    rng = np.random.default_rng(451)
    rand = rng.uniform

    def stroke(x, y, angle, length, width, opacity, old):
        # Trace along the cut. Slightly bowed, tapering ends, chipped lip, skips in the middle.
        dx, dy = math.cos(angle), math.sin(angle)
        radius = math.ceil(width * 2 + 4)
        along, across = np.mgrid[-length/2:length/2:0.65, -radius:radius:0.7]
        t = along / length + 0.5
        bend = rand(-0.02, 0.02) * length * (4 * t * (1 - t))
        jitter = rng.normal(0, 0.12, along.shape)
        i = np.rint(x + dx * along - dy * (across + bend)).astype(int) % size
        j = np.rint(y + dy * along + dx * (across + bend)).astype(int) % size
        taper = np.sin(np.pi * t).clip(0, 1) ** 0.55
        profile = np.interp(t, np.linspace(0, 1, 14), rand(0.35, 1.3, 14))
        r = (across + jitter) / (0.25 + width * taper * profile)
        strength = opacity * (0.65 + jitter).clip(0.1, 1) * profile ** 0.5
        cut = (1 - abs(r)).clip(0, 1) * strength
        lip = (1 - 2 * abs(r - 0.85)).clip(0, 1) * strength
        np.maximum.at(pixels[:, :, 0], (j, i), lip * 0.42 if old else cut)
        np.maximum.at(pixels[:, :, 1], (j, i), cut if old else lip * 0.48)
        np.maximum.at(pixels[:, :, 2], (j, i), cut)

    for count, length, width, companions in (
        (115, (70, 315), (1.3, 4.5), 4),   # dragged against a hard surface
        (470, (12, 100), (0.7, 2.8), 3),   # short scuffs
        (1300, (3, 24), (1, 5), 1),        # nicks and pits
    ):
        for _ in range(count):
            x, y = rand(0, size, 2)
            angle = rng.normal(0, 0.17) if rand() < 0.45 else rand(-1.5, 1.5)
            span, w = rand(*length), rand(*width)
            old = rand() < 0.38
            stroke(x, y, angle, span, w, rand(0.55, 1.35), old)
            for _ in range(rng.integers(companions)):
                stroke(x + rand(-30, 30), y + rand(-24, 24), angle + rng.normal(0, 0.06),
                       span * rand(0.2, 0.9), w * rand(0.3, 0.85), rand(0.35, 0.85), old)

    image = bpy.data.images.new('Cuts and nicks', size, size, alpha=False)
    image.colorspace_settings.name = 'Non-Color'
    image.pixels.foreach_set(pixels.ravel())
    image.pack()
    return image


def weather(material, image, kind, seed, scale):
    tree = material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == 'BSDF_PRINCIPLED')
    wood = kind == 'wood'
    soft = kind == 'polymer'

    def node(name, x, y):
        n = tree.nodes.new('ShaderNode' + name)
        n.location = (x, y)
        return n

    def connect(value, socket):
        if isinstance(value, bpy.types.NodeSocket):
            tree.links.new(value, socket)
        else:
            socket.default_value = value

    def math_node(op, a, b, x, y, c=None):
        n = node('Math', x, y)
        n.operation = op
        n.use_clamp = True
        connect(a, n.inputs[0])
        connect(b, n.inputs[1])
        if c is not None:
            connect(c, n.inputs[2])
        return n.outputs[0]

    def mix(factor, a, b, x, y):
        n = node('Mix', x, y)
        color = isinstance(b, tuple)
        n.data_type = 'RGBA' if color else 'FLOAT'
        connect(factor, n.inputs[0])
        connect(a, n.inputs[6 if color else 2])
        connect(b, n.inputs[7 if color else 3])
        return n.outputs[2 if color else 0]

    def source(name):
        s = bsdf.inputs[name]
        return s.links[0].from_socket if s.links else s.default_value

    # Place the layer between the existing finish and its shader. Object coordinates stay
    # attached to moving parts and keep the width of a cut constant across UV seams.
    for n in tree.nodes:
        if n.type in ('BSDF_PRINCIPLED', 'OUTPUT_MATERIAL'):
            n.location.x += 2250
    coords = node('TexCoord', 1380, -250)
    mapping = node('Mapping', 1570, -250)
    connect(coords.outputs['Object'], mapping.inputs['Vector'])
    mapping.inputs['Location'].default_value = (seed * 0.731, seed * 0.37, seed * 0.657)
    mapping.inputs['Rotation'].default_value = (0.08, -0.035, 0.1)
    mapping.inputs['Scale'].default_value = (scale / 0.24,) * 3
    uvw = mapping.outputs['Vector']
    stamp = node('TexImage', 1770, -210)
    stamp.image = image
    stamp.projection = 'BOX'
    stamp.projection_blend = 0.28
    connect(uvw, stamp.inputs['Vector'])
    channels = node('SeparateColor', 2050, -210)
    connect(stamp.outputs['Color'], channels.inputs['Color'])
    bright, dark, depth = channels.outputs

    noise = node('TexNoise', 1770, 220)
    connect(uvw, noise.inputs['Vector'])
    noise.inputs['Scale'].default_value = 7
    noise.inputs['Detail'].default_value = 7
    noise.inputs['Roughness'].default_value = 0.69
    # Broad patches of oil, then flakes of missing finish at the peaks.
    patch = noise.outputs['Fac']
    grime = math_node('MULTIPLY_ADD', patch, -3.2, 2020, 350, 1.64)
    rub = math_node('MULTIPLY_ADD', patch, 4, 2230, 400, -1.98)
    chip = math_node('MULTIPLY_ADD', patch, 22, 2230, 165, -13.6)
    strength = 0.29 if soft else 1.0
    scuff = math_node('MULTIPLY', rub, strength * (0.41 if wood else 0.16), 2440, 400)
    fresh = math_node('MULTIPLY', bright, strength * 1.16, 2250, -175)
    flake = math_node('MULTIPLY', chip, strength * 0.42, 2440, 165)
    # Break up the long marks. Rubbed areas show new cuts, intact bluing keeps fine hairlines.
    abrasion = math_node('MULTIPLY_ADD', patch, 4.8, 2220, -460, -1.84)
    gouges = math_node('MULTIPLY', fresh, abrasion, 2450, -465)
    raw = math_node('MAXIMUM', gouges, flake, 2640, 100)
    for n in tree.nodes:
        if n.type == 'BEVEL':
            n.inputs['Radius'].default_value *= 1.45 if wood else 1.25

    old = math_node('MULTIPLY_ADD', dark, 1.55, 2460, -210, grime)
    dirt = (0.013, 0.005, 0.002, 1) if wood else (0.012, 0.010, 0.008, 1)
    exposed = (0.31, 0.158, 0.061, 1) if wood else (0.41, 0.405, 0.395, 1)
    if soft:
        exposed = (0.18, 0.16, 0.12, 1)
    col = mix(old, source('Base Color'), dirt, 2850, 500)
    col = mix(scuff, col, (0.20, 0.092, 0.029, 1) if wood else (0.16, 0.145, 0.118, 1), 3050, 500)
    col = mix(raw, col, exposed, 3250, 500)
    rough = mix(old, source('Roughness'), 0.79, 2850, 150)
    rough = mix(scuff, rough, 0.68 if wood else 0.32, 3050, 150)
    rough = mix(raw, rough, 0.81 if wood or soft else 0.26, 3250, 150)
    if not (wood or soft):
        metal = mix(old, source('Metallic'), 0.17, 2850, -170)
        metal = mix(raw, metal, 0.94, 3250, -170)
        connect(metal, bsdf.inputs['Metallic'])
    bump = node('Bump', 3250, -480)
    bump.invert = True
    bump.inputs['Distance'].default_value = (0.00055 if wood else 0.00025) / scale
    bump.inputs['Strength'].default_value = 0.45 * strength
    connect(math_node('MAXIMUM', depth, flake, 2870, -480), bump.inputs['Height'])
    if bsdf.inputs['Normal'].links:
        connect(source('Normal'), bump.inputs['Normal'])
    connect(bump.outputs['Normal'], bsdf.inputs['Normal'])
    connect(col, bsdf.inputs['Base Color'])
    connect(rough, bsdf.inputs['Roughness'])
    material['field_wear'] = kind


def apply_wear():
    metal = {'receiver_steel', 'barrel_blued', 'barrel_steel', 'dark_steel', 'magazine_painted',
             'magazine_steel', 'action_nitrided', 'bolt_steel', 'chassis_anodized', 'slide_nitrided',
             'small_steel', 'levers_black', 'M67 olive paint', 'M67 zinc plated fuze',
             'M67 yellow marking paint', 'M67 safety wire', 'M67 exposed steel', 'guard_alloy',
             'rib_matte'}
    polymer = {'frame_polymer', 'polymer', 'stock_olive', 'grip_stippled', 'backstrap_stippled'}
    image = None
    scale = 1.9 if 'm9_pistol' in bpy.data.objects else 2.4 if 'M67 Grenade' in bpy.data.objects else 1
    for i, mat in enumerate(bpy.data.materials):
        if mat.get('field_wear'):
            continue
        if 'walnut' in mat.name:
            kind = 'wood'
        elif mat.name in metal:
            kind = 'metal'
        elif mat.name in polymer:
            kind = 'polymer'
        else:
            continue
        if image is None:
            image = scratch_sheet()
        weather(mat, image, kind, i + 1, scale)
        print('WEATHERED', mat.name)


if __name__ == '__main__':
    apply_wear()
    bpy.ops.wm.save_as_mainfile(filepath=os.path.abspath(sys.argv[sys.argv.index('--') + 1]), compress=True)
