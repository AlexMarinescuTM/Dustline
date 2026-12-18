# Run from the repository root:
#   blender -b dustline_blender/weapons/m9_pistol.blend --factory-startup \
#     -P dustline_blender/weapons/scripts/m9_worn_look.py -- look \
#     dustline_blender/weapons/m9_pistol_worn.blend dustline_blender/weapons/previews/m9_pistol_worn
# Mode 'before' renders the untouched gun with the same lights and cameras; pass '' for the .blend.
# M9_SAMPLES (default 160) and M9_SHOTS (default side,grip,grip_left,slide,hero) change the renders.
# Gives the M9 pistol a worn look in Blender (Cycles materials, procedural): very worn walnut grip
# panels (the finish rubbed off, dirt in the grain, gouged, chipped and cracked), a nitrided slide worn
# bright on its edges, a black polymer frame scuffed pale, steel small parts, the sights' glowing dots.
# The node helpers and worn_steel come from the BR-7's script (scripts/br7_worn_look.py), the walnut's
# grain too; the other materials from the AWM's (scripts/awm_worn_look.py).
import bpy, bmesh, sys, math, os
from mathutils import Vector

mode, out_blend, prefix = sys.argv[sys.argv.index('--') + 1:][:3]
# Blender reads a relative render path against the drive's root, so make both paths absolute.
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

COORD = 2.0  # the pistol is small: its wear patterns run finer than on the rifles

def obj_coords(nt, scale=(1, 1, 1), loc=(0, 0)):
    tc = node(nt, 'ShaderNodeTexCoord', loc)
    mp = node(nt, 'ShaderNodeMapping', (loc[0] + 200, loc[1]))
    mp.inputs['Scale'].default_value = tuple(s * COORD for s in scale)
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
        line = math_op(nt, 'LESS_THAN', a, 0.004)
        # only in patches
        patch = noise(nt, vec, 9 + i * 3, 2, 0.5)
        gate = math_op(nt, 'GREATER_THAN', patch, 0.58)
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
    edge = edge_mask(nt, 0.0012, 0.88, 0.99, (-1100, 600))
    breakup = noise(nt, v, 140, 8, 0.7, loc=(-1100, 350))
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', breakup, 2.2, -0.35), clamp=True)
    worn = math_op(nt, 'MULTIPLY', worn, wear, clamp=True)
    worn = math_op(nt, 'GREATER_THAN', worn, 0.35)
    cav = cavity_mask(nt, 0.006, (-1100, 100))
    dirt_n = noise(nt, v, 60, 6, 0.6, loc=(-1100, -100))
    dirt = math_op(nt, 'MULTIPLY', cav, math_op(nt, 'MULTIPLY_ADD', dirt_n, 1.5, 0.2), clamp=True)
    dirt = math_op(nt, 'MULTIPLY', dirt, grime, clamp=True)
    scr = scratches(nt, v, 1.0, (-1100, -400))
    # broad smudges: the finish a little lighter, darker, rougher from place to place
    smudge = noise(nt, v, 18, 4, 0.5, loc=(-700, 500))
    col = ramp(nt, smudge, [(0.3, tuple(c * 0.8 for c in base)), (0.7, tuple(min(1, c * 1.25) for c in base))], (-500, 500))
    bare = (0.52, 0.52, 0.53)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.4), col, (0.24, 0.24, 0.25), (-250, 400))  # (fainter than the BR-7's)
    col = mix_col(nt, worn, col, bare, (-50, 400))
    col = mix_col(nt, dirt, col, (0.055, 0.045, 0.032), (150, 400))
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.25, base_rough - 0.12)
    rough = mix_f(nt, math_op(nt, 'MULTIPLY', scr, 0.4), rough, 0.3)
    rough = mix_f(nt, worn, rough, 0.22)
    rough = mix_f(nt, dirt, rough, 0.85)
    metal = mix_f(nt, worn, metallic, 1.0)
    metal = mix_f(nt, dirt, metal, 0.0)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, metal, b.inputs['Metallic'])
    pits = noise(nt, v, 900, 2, 0.5, loc=(900, -600))
    h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', pits, 0.3), math_op(nt, 'MULTIPLY', scr, -0.6))
    bump(nt, h, 0.25, 0.0004, b)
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
    col = ramp(nt, dust, [(0.35, (0.028, 0.029, 0.031)), (0.75, (0.06, 0.058, 0.055))], (-500, 300))
    col = mix_col(nt, scr, col, (0.22, 0.22, 0.23))
    col = mix_col(nt, worn, col, (0.45, 0.45, 0.46))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.9), col, (0.07, 0.058, 0.04))
    rough = mix_f(nt, worn, mix_f(nt, scr, 0.62, 0.4), 0.25)
    metal = mix_f(nt, worn, mix_f(nt, scr, 0.0, 0.7), 1.0)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, metal, b.inputs['Metallic'])
    bump(nt, math_op(nt, 'MULTIPLY', scr, -0.5), 0.2, 0.0003, b)
    return m

def dust_mask(nt, v, amount, loc=(0, 0)):
    """Desert dust settled on what faces up, in drifts."""
    geo = node(nt, 'ShaderNodeNewGeometry', loc)
    sep = node(nt, 'ShaderNodeSeparateXYZ', (loc[0] + 200, loc[1]))
    link(nt, geo.outputs['Normal'], sep.inputs['Vector'])
    up = node(nt, 'ShaderNodeMapRange', (loc[0] + 400, loc[1]))
    up.inputs['From Min'].default_value = 0.35
    up.inputs['From Max'].default_value = 0.95
    link(nt, sep.outputs['Z'], up.inputs['Value'])
    drift = noise(nt, v, 45, 6, 0.65, loc=(loc[0] + 200, loc[1] - 200))
    d = math_op(nt, 'MULTIPLY', up.outputs['Result'], math_op(nt, 'MULTIPLY_ADD', drift, 2.0, -0.6), clamp=True)
    return math_op(nt, 'MULTIPLY', d, amount, clamp=True)

DUST = (0.30, 0.24, 0.16)  # fine tan desert dust

def worn_anodized(name, base, seed, wear=1.0, dust=0.5):
    """Black hard-anodised aluminium: worn through to silver on the edges, scratched light, oily
    handling smudges, dust on top, grime in the corners."""
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    vs = node(nt, 'ShaderNodeMapping', (-1200, 300))
    vs.inputs['Location'].default_value = (seed * 3.1, seed * 1.7, seed * 0.9)
    link(nt, v, vs.inputs['Vector'])
    v = vs.outputs['Vector']
    edge = edge_mask(nt, 0.0012, 0.88, 0.99, (-1100, 600))
    breakup = noise(nt, v, 160, 8, 0.7, loc=(-1100, 350))
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', breakup, 2.2, -0.4), clamp=True)
    worn = math_op(nt, 'GREATER_THAN', math_op(nt, 'MULTIPLY', worn, wear, clamp=True), 0.35)
    cav = cavity_mask(nt, 0.006, (-1100, 100))
    dirt = math_op(nt, 'MULTIPLY', cav, math_op(nt, 'MULTIPLY_ADD', noise(nt, v, 60, 6, 0.6), 1.5, 0.2), clamp=True)
    scr = scratches(nt, v, 1.0, (-1100, -400))
    smudge = noise(nt, v, 14, 4, 0.5, loc=(-700, 500))
    oily = math_op(nt, 'GREATER_THAN', noise(nt, v, 22, 3, 0.5), 0.62)
    dst = dust_mask(nt, v, dust, (-1100, -900))
    col = ramp(nt, smudge, [(0.3, tuple(c * 0.75 for c in base)), (0.7, tuple(min(1, c * 1.35) for c in base))], (-500, 500))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.45), col, (0.22, 0.22, 0.23))
    col = mix_col(nt, worn, col, (0.62, 0.62, 0.64))  # bare aluminium
    col = mix_col(nt, math_op(nt, 'MULTIPLY', dirt, 0.8), col, (0.05, 0.045, 0.038))
    col = mix_col(nt, dst, col, DUST)
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.2, 0.42)
    rough = mix_f(nt, oily, rough, 0.28)
    rough = mix_f(nt, scr, rough, 0.35)
    rough = mix_f(nt, worn, rough, 0.25)
    rough = mix_f(nt, dirt, rough, 0.85)
    rough = mix_f(nt, dst, rough, 0.95)
    metal = mix_f(nt, scr, 0.55, 0.9)
    metal = mix_f(nt, worn, metal, 1.0)
    metal = mix_f(nt, dirt, metal, 0.0)
    metal = mix_f(nt, dst, metal, 0.0)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, metal, b.inputs['Metallic'])
    grain = noise(nt, v, 1200, 2, 0.5, loc=(900, -600))
    h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', grain, 0.2), math_op(nt, 'MULTIPLY', scr, -0.6))
    bump(nt, h, 0.2, 0.0004, b)
    return m

def bright_bolt(name):
    """The bolt: bare machined steel, oily, darker towards its face, rubbed bright where it slides."""
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    streak = node(nt, 'ShaderNodeMapping', (-1200, 200))
    streak.inputs['Scale'].default_value = (400, 6, 400)  # turned and polished along the bolt
    link(nt, v, streak.inputs['Vector'])
    lines = noise(nt, streak.outputs['Vector'], 1.0, 4, 0.6, loc=(-1000, 200))
    oil = math_op(nt, 'GREATER_THAN', noise(nt, v, 30, 4, 0.6), 0.55)
    carbon = noise(nt, v, 18, 3, 0.5, loc=(-1000, -100))
    cav = cavity_mask(nt, 0.005, (-1100, -300))
    col = ramp(nt, lines, [(0.3, (0.36, 0.36, 0.37)), (0.7, (0.52, 0.52, 0.53))], (-600, 300))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', carbon, 0.45), col, (0.12, 0.11, 0.1))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.9), col, (0.05, 0.045, 0.035))
    rough = math_op(nt, 'MULTIPLY_ADD', lines, 0.12, 0.16)
    rough = mix_f(nt, oil, rough, 0.08)
    rough = mix_f(nt, cav, rough, 0.7)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Metallic'].default_value = 1.0
    bump(nt, math_op(nt, 'MULTIPLY', lines, 0.3), 0.15, 0.0003, b)
    return m

def worn_polymer(name, base, seed, stipple=False, dust=0.6):
    """Olive polymer: a moulded texture, scuffed pale and chalky on the edges, scratched, polished
    a little shiny where hands rest, dust on top and in the corners."""
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    vs = node(nt, 'ShaderNodeMapping', (-1200, 300))
    vs.inputs['Location'].default_value = (seed * 2.3, seed * 0.7, seed * 1.9)
    link(nt, v, vs.inputs['Vector'])
    v = vs.outputs['Vector']
    edge = edge_mask(nt, 0.002, 0.9, 0.995, (-1100, 600))
    eb = noise(nt, v, 90, 6, 0.6, loc=(-1100, 350))
    scuffed = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', eb, 1.8, -0.25), clamp=True)
    cav = cavity_mask(nt, 0.008, (-1100, 100))
    scr = scratches(nt, v, 0.8, (-1100, -400))
    polished = math_op(nt, 'GREATER_THAN', noise(nt, v, 8, 3, 0.5), 0.63)
    mottle = noise(nt, v, 25, 5, 0.6, loc=(-700, 500))
    dst = dust_mask(nt, v, dust, (-1100, -900))
    col = ramp(nt, mottle, [(0.3, tuple(c * 0.92 for c in base)), (0.7, tuple(min(1, c * 1.08) for c in base))], (-500, 500))
    pale = tuple(min(1, c * 1.9 + 0.015) for c in base)  # scuffed polymer goes pale and chalky
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scuffed, 0.75), col, pale)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.3), col, pale)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.85), col, (0.035, 0.03, 0.02))
    col = mix_col(nt, dst, col, DUST)
    rough = math_op(nt, 'MULTIPLY_ADD', mottle, 0.1, 0.66 if not stipple else 0.78)
    rough = mix_f(nt, polished, rough, 0.45 if not stipple else 0.6)
    rough = mix_f(nt, scuffed, rough, 0.85)
    rough = mix_f(nt, cav, rough, 0.9)
    rough = mix_f(nt, dst, rough, 0.95)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Specular IOR Level'].default_value = 0.45
    if stipple:
        vor = node(nt, 'ShaderNodeTexVoronoi', (700, -700))
        vor.inputs['Scale'].default_value = 900
        link(nt, v, vor.inputs['Vector'])
        h = math_op(nt, 'SUBTRACT', 1.0, math_op(nt, 'MULTIPLY', vor.outputs['Distance'], 2.5), clamp=True)
        bump(nt, h, 0.6, 0.0008, b)
    else:
        fine = noise(nt, v, 1500, 3, 0.6, loc=(700, -700))
        h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', fine, 0.25), math_op(nt, 'MULTIPLY', scr, -0.5))
        bump(nt, h, 0.2, 0.0004, b)
    return m

def rubber(name, seed):
    """Black rubber and polymer: matte, dusty, a little grey where it is rubbed."""
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    edge = edge_mask(nt, 0.0015, 0.9, 0.995, (-1100, 500))
    cav = cavity_mask(nt, 0.006, (-1100, 200))
    dst = dust_mask(nt, v, 0.7, (-1100, -200))
    mottle = noise(nt, v, 30 + seed, 5, 0.6, loc=(-700, 500))
    col = ramp(nt, mottle, [(0.3, (0.018, 0.018, 0.019)), (0.7, (0.03, 0.03, 0.03))], (-500, 500))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', edge, 0.6), col, (0.07, 0.068, 0.065))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.8), col, (0.06, 0.05, 0.035))
    col = mix_col(nt, dst, col, DUST)
    rough = mix_f(nt, edge, 0.78, 0.6)
    rough = mix_f(nt, dst, rough, 0.95)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Specular IOR Level'].default_value = 0.4
    bump(nt, noise(nt, v, 1100, 3, 0.6), 0.15, 0.0004, b)
    return m

def coated_lens(name, tint):
    """Coated optical glass: a dark, deep lens with the coating's purple-green sheen."""
    m, nt = new_mat(name)
    b = bsdf(nt)
    b.inputs['Base Color'].default_value = (*tint, 1)
    b.inputs['Roughness'].default_value = 0.01
    b.inputs['Metallic'].default_value = 0.0
    b.inputs['IOR'].default_value = 1.52
    b.inputs['Thin Film Thickness'].default_value = 320.0
    b.inputs['Thin Film IOR'].default_value = 1.38
    return m

def cartridge(name, base, rough):
    m, nt = new_mat(name)
    v = obj_coords(nt, loc=(-1400, 0))
    tarnish = noise(nt, v, 40, 5, 0.6)
    b = bsdf(nt)
    link(nt, ramp(nt, tarnish, [(0.3, tuple(c * 0.7 for c in base)), (0.7, base)]), b.inputs['Base Color'])
    link(nt, math_op(nt, 'MULTIPLY_ADD', tarnish, 0.15, rough), b.inputs['Roughness'])
    b.inputs['Metallic'].default_value = 1.0
    return m

def wood_scratches(nt, vec, density, loc=(0, 0)):
    """Scratches for the grip panels, which lie across X: lines only in the panel's own plane
    (the shared helper's third set runs along X and curls into lace on a side face)."""
    out = None
    for i, (sx, sy, sz, rot) in enumerate(((900, 900, 20, 0.35), (900, 22, 900, -0.5), (900, 30, 900, 0.9))):
        mp = node(nt, 'ShaderNodeMapping', (loc[0], loc[1] - i * 220))
        mp.inputs['Scale'].default_value = (sx * density, sy * density, sz * density)
        mp.inputs['Rotation'].default_value = (rot, 0, 0)
        link(nt, vec, mp.inputs['Vector'])
        n = noise(nt, mp.outputs['Vector'], 1.0, 2, 0.5, loc=(loc[0] + 200, loc[1] - i * 220))
        line = math_op(nt, 'LESS_THAN', math_op(nt, 'ABSOLUTE', math_op(nt, 'SUBTRACT', n, 0.5)), 0.004)
        gate = math_op(nt, 'GREATER_THAN', noise(nt, vec, 9 + i * 3, 2, 0.5), 0.6)
        sline = math_op(nt, 'MULTIPLY', line, gate)
        out = sline if out is None else math_op(nt, 'MAXIMUM', out, sline)
    return out

def worn_walnut(name, seed):
    """Very worn walnut grip panels: the oil finish rubbed off where the hand holds and on every
    edge, the bare wood dried pale and grey, dirt packed into the open grain, scratched, gouged,
    dented, chipped on the edges and cracked along the grain."""
    m, nt = new_mat(name)
    tc = node(nt, 'ShaderNodeTexCoord', (-1800, 0))
    mp = node(nt, 'ShaderNodeMapping', (-1600, 0))
    mp.inputs['Location'].default_value = (seed * 2.3, seed * 0.7, seed * 1.9)
    mp.inputs['Rotation'].default_value = (0.17, 0, 0)  # the grain runs down the grip's slant
    mp.inputs['Scale'].default_value = (COORD, COORD, COORD)
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    v = mp.outputs['Vector']
    # the grain: rings round the grip's long axis (Z), warped by noise (the BR-7's walnut, turned)
    warp_n = node(nt, 'ShaderNodeTexNoise', (-1400, 300))
    warp_n.inputs['Scale'].default_value = 9
    warp_n.inputs['Detail'].default_value = 4
    link(nt, v, warp_n.inputs['Vector'])
    warp = node(nt, 'ShaderNodeMix', (-1200, 200), data_type='VECTOR')
    warp.inputs[0].default_value = 0.02
    link(nt, v, warp.inputs[4])
    link(nt, warp_n.outputs['Color'], warp.inputs[5])
    stretch = node(nt, 'ShaderNodeMapping', (-1000, 200))
    stretch.inputs['Scale'].default_value = (1.0, 1.0, 0.022)
    link(nt, warp.outputs[1], stretch.inputs['Vector'])
    wave = node(nt, 'ShaderNodeTexWave', (-800, 200))
    wave.wave_type = 'RINGS'
    wave.rings_direction = 'Z'
    wave.inputs['Scale'].default_value = 60
    wave.inputs['Distortion'].default_value = 1.2
    wave.inputs['Detail'].default_value = 2
    link(nt, stretch.outputs['Vector'], wave.inputs['Vector'])
    sv = node(nt, 'ShaderNodeMapping', (-1000, 0))
    sv.inputs['Scale'].default_value = (1.0, 1.0, 0.007)
    link(nt, v, sv.inputs['Vector'])
    streak = noise(nt, sv.outputs['Vector'], 320, 10, 0.7)
    streak2 = noise(nt, sv.outputs['Vector'], 70, 6, 0.6, distortion=0.6)
    grain = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', wave.outputs['Fac'], 0.1), math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', streak, 0.6), math_op(nt, 'MULTIPLY', streak2, 0.3)))
    pv = node(nt, 'ShaderNodeMapping', (-1000, -200))
    pv.inputs['Scale'].default_value = (1.0, 1.0, 0.12)
    link(nt, v, pv.inputs['Vector'])
    pores = math_op(nt, 'GREATER_THAN', noise(nt, pv.outputs['Vector'], 1400, 2, 0.5), 0.66)
    figure = noise(nt, v, 6, 3, 0.5)
    fin = ramp(nt, grain, [(0.38, (0.013, 0.0068, 0.0035)), (0.5, (0.027, 0.0145, 0.0075)), (0.62, (0.045, 0.026, 0.014))])  # walnut darkened by years of hands
    fin = mix_col(nt, math_op(nt, 'MULTIPLY', figure, 0.5), fin, (0.03, 0.013, 0.006))
    # where the finish is gone: rubbed patches drawn out along the grain with ragged, fibrous
    # borders where the palm and fingers hold, and every edge
    rv = node(nt, 'ShaderNodeMapping', (-1000, -500))
    rv.inputs['Scale'].default_value = (1.0, 1.0, 0.35)
    link(nt, v, rv.inputs['Vector'])
    rub_n = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', noise(nt, rv.outputs['Vector'], 14, 5, 0.6), 0.8), math_op(nt, 'MULTIPLY', noise(nt, sv.outputs['Vector'], 260, 4, 0.7), 0.2))
    rub = node(nt, 'ShaderNodeMapRange', (-600, -700))
    rub.inputs['From Min'].default_value = 0.46
    rub.inputs['From Max'].default_value = 0.51
    link(nt, rub_n, rub.inputs['Value'])
    edge = edge_mask(nt, 0.0025, 0.85, 0.99, (-1100, -900))
    eb = noise(nt, v, 60, 6, 0.6)
    edge = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', eb, 2.2, -0.1), clamp=True)
    bare = math_op(nt, 'MAXIMUM', rub.outputs['Result'], edge)
    bare_col = ramp(nt, grain, [(0.36, (0.022, 0.016, 0.011)), (0.5, (0.042, 0.032, 0.022)), (0.64, (0.066, 0.051, 0.036))])  # dried and greyed
    col = mix_col(nt, bare, fin, bare_col)
    # dirt packed into the open grain where it is bare, grime in the corners
    col = mix_col(nt, math_op(nt, 'MULTIPLY', pores, math_op(nt, 'MULTIPLY_ADD', bare, 0.6, 0.3)), col, (0.014, 0.01, 0.007))
    cav = cavity_mask(nt, 0.006, (-1100, -1200))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.85), col, (0.012, 0.009, 0.007))
    # black grime worked in along the panel's border, where the hand never rubs it clean
    rim = cavity_mask(nt, 0.012, (-1100, -1300))
    rim = math_op(nt, 'MULTIPLY', rim, math_op(nt, 'MULTIPLY_ADD', noise(nt, v, 40, 5, 0.6), 1.6, -0.1), clamp=True)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', rim, 0.7), col, (0.01, 0.008, 0.006))
    # scratches through to raw pale fibres; gouges and dents; chips off the edges; cracks along the grain
    sc = wood_scratches(nt, v, 0.5, (-1100, -1500))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', sc, 0.55), col, (0.12, 0.09, 0.06))
    vor = node(nt, 'ShaderNodeTexVoronoi', (-900, -2300))
    vor.inputs['Scale'].default_value = 70
    link(nt, v, vor.inputs['Vector'])
    dent = math_op(nt, 'MULTIPLY', math_op(nt, 'LESS_THAN', vor.outputs['Distance'], 0.16), math_op(nt, 'GREATER_THAN', noise(nt, v, 10, 2, 0.5), 0.45))
    chip = math_op(nt, 'MULTIPLY', math_op(nt, 'GREATER_THAN', noise(nt, v, 45, 4, 0.6), 0.64), math_op(nt, 'GREATER_THAN', edge, 0.3))
    col = mix_col(nt, chip, col, (0.08, 0.055, 0.035))
    cn = noise(nt, sv.outputs['Vector'], 140, 3, 0.5, distortion=0.3)
    crack = math_op(nt, 'LESS_THAN', math_op(nt, 'ABSOLUTE', math_op(nt, 'SUBTRACT', cn, 0.5)), 0.006)
    crack = math_op(nt, 'MULTIPLY', crack, math_op(nt, 'GREATER_THAN', noise(nt, v, 7, 2, 0.5), 0.6))
    col = mix_col(nt, crack, col, (0.008, 0.006, 0.004))
    rough = math_op(nt, 'MULTIPLY_ADD', grain, 0.15, 0.34)
    rough = mix_f(nt, bare, rough, 0.76)
    rough = mix_f(nt, pores, rough, 0.82)
    rough = mix_f(nt, cav, rough, 0.86)
    rough = mix_f(nt, sc, rough, 0.62)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, math_op(nt, 'MULTIPLY', math_op(nt, 'SUBTRACT', 1.0, bare, clamp=True), 0.08), b.inputs['Coat Weight'])
    b.inputs['Coat Roughness'].default_value = 0.28
    # the bare grain stands up as it dries
    h = math_op(nt, 'MULTIPLY', grain, math_op(nt, 'MULTIPLY_ADD', bare, 0.35, 0.12))
    h = math_op(nt, 'ADD', h, math_op(nt, 'MULTIPLY', pores, -0.4))
    h = math_op(nt, 'ADD', h, math_op(nt, 'MULTIPLY', dent, -0.5))
    h = math_op(nt, 'ADD', h, math_op(nt, 'MULTIPLY', chip, -1.2))
    h = math_op(nt, 'ADD', h, math_op(nt, 'MULTIPLY', crack, -0.8))
    h = math_op(nt, 'ADD', h, math_op(nt, 'MULTIPLY', sc, -0.3))
    bump(nt, h, 0.45, 0.0006, b)
    return m

def glow(name, colour, strength):
    """The sights' tritium dots and the ready-to-fire dot: lit from within."""
    m, nt = new_mat(name)
    b = bsdf(nt)
    b.inputs['Base Color'].default_value = (*colour, 1)
    b.inputs['Roughness'].default_value = 0.3
    b.inputs['Emission Color'].default_value = (*colour, 1)
    b.inputs['Emission Strength'].default_value = strength
    return m

# ---- apply --------------------------------------------------------------------------------
def by_old(name):
    return [o for o in bpy.data.objects if o.type == 'MESH' and o.material_slots and o.material_slots[0].material and o.material_slots[0].material.name == name]

if mode == 'look':
    mats = {
        'pistol_slide': worn_steel('slide_nitrided', (0.026, 0.028, 0.031), 0.5, 0.75, 0.85, 0.9, 3),
        'pistol_frame': worn_polymer('frame_polymer', (0.009, 0.0095, 0.01), 3, dust=0.35),
        'grip_dark': worn_polymer('backstrap_stippled', (0.008, 0.0085, 0.009), 4, stipple=True, dust=0.2),  # back strap, frame grooves
        'mat_1e1f21': rubber('dark_polymer', 2),  # slide serrations, trigger, magazine base, small dark parts
        'mat_3a3d42': worn_anodized('levers_black', (0.02, 0.021, 0.023), 6, wear=1.2, dust=0.3),  # the slide release
        'mat_4a4c50': worn_steel('small_steel', (0.04, 0.042, 0.046), 0.42, 0.85, 0.8, 0.8, 7),  # barrel, hammer, pins, sights
        'mat_3dff6a': glow('sight_dots', (0.24, 1.0, 0.42), 4.0),
        'mat_c8231e': glow('ready_dot', (0.78, 0.14, 0.12), 0.6),
        'brass': cartridge('brass_case', (0.62, 0.42, 0.14), 0.3),
        'copper': cartridge('copper_bullet', (0.55, 0.25, 0.12), 0.32),
    }
    wood = worn_walnut('grip_walnut', 5)
    for old, new in mats.items():
        for o in by_old(old):
            o.material_slots[0].material = new
    # the grip panels: one slab through the frame, its faces outside the frame's sides
    # (the back strap and the frame's grooves share the mesh and stay black)
    for o in by_old('backstrap_stippled'):
        o.data.materials.append(wood)
        M = o.matrix_world
        n = 0
        for p in o.data.polygons:
            c = M @ p.center
            if c.z < -0.045 and c.y < 0.0 and abs(c.x) > 0.0125:
                p.material_index = 1
                n += 1
        print('WOOD faces', o.name, n)
    # The imported meshes are loose triangles with custom normals that blend across flat faces:
    # weld them, then smooth by angle (curves smooth, flats flat)
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
            if o.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
        bm.to_mesh(o.data)
        bm.free()
        o.data.shade_smooth()
        o.data.set_sharp_from_angle(angle=math.radians(30))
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
scene.cycles.samples = int(os.environ.get('M9_SAMPLES', '160'))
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
env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world', 'city.exr'))
bg = wn.nodes.new('ShaderNodeBackground')
bg.inputs['Strength'].default_value = 0.9
out = wn.nodes.new('ShaderNodeOutputWorld')
wn.links.new(env.outputs['Color'], bg.inputs['Color'])
wn.links.new(bg.outputs['Background'], out.inputs['Surface'])
scene.render.film_transparent = False
# a plain backdrop: the camera sees grey, the gun is lit by the city light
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

only = os.environ.get('M9_SHOTS', 'side,grip,grip_left,slide,hero').split(',')
# the muzzle is towards +Y; the right side of the gun faces +X
g = Vector((0, -0.035, -0.088))  # the middle of the grip
s = Vector((0, 0.03, -0.017))  # the slide
if 'side' in only:
    shot('side', centre + Vector((0.45, 0, 0.0)), centre, 50)
if 'grip' in only:
    shot('grip', g + Vector((0.16, 0.06, 0.035)), g, 50)
if 'grip_left' in only:
    shot('grip_left', g + Vector((-0.16, 0.05, 0.04)), g, 50)
if 'slide' in only:
    shot('slide', s + Vector((0.15, 0.14, 0.1)), s, 50)
if 'hero' in only:
    shot('hero', centre + Vector((0.3, 0.33, 0.16)), centre, 50)
