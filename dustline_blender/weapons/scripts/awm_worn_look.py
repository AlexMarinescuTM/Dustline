# Run from the repository root:
#   blender -b dustline_blender/weapons/awm_sniper_rifle.blend --factory-startup \
#     -P dustline_blender/weapons/scripts/awm_worn_look.py -- look \
#     dustline_blender/weapons/awm_sniper_rifle_worn.blend dustline_blender/weapons/previews/awm_sniper_rifle_worn
# Mode 'before' renders the untouched gun with the same lights and cameras; pass '' for the .blend.
# AWM_SAMPLES (default 160) and AWM_SHOTS (default side,action,stock,scope) change the renders.
# Gives the AWM sniper rifle a worn look in Blender (Cycles materials, procedural): black anodised
# aluminium worn to silver on its edges, nitrided steel, a bright oily bolt, olive polymer scuffed
# pale with hand-polished spots, stippled grips, black rubber, painted magazine, coated lenses,
# desert dust on what faces up and grime in the corners.
# The node helpers, worn_steel and painted_mag come from the BR-7's script (scripts/br7_worn_look.py).
import bpy, sys, math, os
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
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.75), col, (0.24, 0.24, 0.25), (-250, 400))
    col = mix_col(nt, worn, col, bare, (-50, 400))
    col = mix_col(nt, dirt, col, (0.055, 0.045, 0.032), (150, 400))
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.25, base_rough - 0.12)
    rough = mix_f(nt, math_op(nt, 'MULTIPLY', scr, 0.65), rough, 0.3)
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
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.8), col, (0.22, 0.22, 0.23))
    col = mix_col(nt, worn, col, (0.62, 0.62, 0.64))  # bare aluminium
    col = mix_col(nt, math_op(nt, 'MULTIPLY', dirt, 0.8), col, (0.05, 0.045, 0.038))
    col = mix_col(nt, dst, col, DUST)
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.2, 0.42)
    rough = mix_f(nt, oily, rough, 0.28)
    rough = mix_f(nt, math_op(nt, 'MULTIPLY', scr, 0.65), rough, 0.35)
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
    h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', grain, 0.2), math_op(nt, 'MULTIPLY', scr, -0.8))
    bump(nt, h, 0.25, 0.0005, b)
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
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.8), col, pale)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.55), col, (0.035, 0.03, 0.02))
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

# ---- apply --------------------------------------------------------------------------------
def by_old(name):
    return [o for o in bpy.data.objects if o.type == 'MESH' and o.material_slots and o.material_slots[0].material and o.material_slots[0].material.name == name]

if mode == 'look':
    mats = {
        'metal': worn_anodized('chassis_anodized', (0.018, 0.019, 0.021), 1, wear=1.5),  # chassis, trigger guard, rail, rings, scope tube
        'steel': worn_steel('action_nitrided', (0.04, 0.042, 0.046), 0.45, 0.85, 1.15, 0.9, 2),  # action, barrel, small steel
        'polymer': worn_polymer('stock_olive', (0.022, 0.032, 0.011), 1),  # the stock halves
        'grip': worn_polymer('grip_stippled', (0.018, 0.025, 0.009), 2, stipple=True, dust=0.3),
        'dark': rubber('rubber_black', 1),  # butt pad, cheek pad, slots, the bolt knob
        'glass': coated_lens('objective_lens', (0.01, 0.015, 0.02)),
        'lens_glass': coated_lens('ocular_lens', (0.008, 0.01, 0.012)),
        'brass': cartridge('brass_case', (0.62, 0.42, 0.14), 0.3),
        'copper': cartridge('copper_bullet', (0.55, 0.25, 0.12), 0.32),
    }
    bolt_mat = bright_bolt('bolt_steel')
    mag_paint = painted_mag('magazine_painted')
    for old, new in mats.items():
        for o in by_old(old):
            o.material_slots[0].material = new
    # the bolt's steel is bare and bright; the magazine's body black-painted steel
    for parent, old, new in (('bolt', 'action_nitrided', bolt_mat), ('magazine', 'rubber_black', mag_paint)):
        p = bpy.data.objects.get(parent)
        if not p:
            continue
        for o in p.children:
            if o.type == 'MESH' and o.material_slots[0].material.name == old:
                o.material_slots[0].material = new
    # Smooth by angle: the imported normals blend across big flat faces (a seam along their
    # triangles' diagonals); keep curves smooth, flats flat
    for o in bpy.data.objects:
        if o.type != 'MESH':
            continue
        with bpy.context.temp_override(object=o, active_object=o, selected_objects=[o], selected_editable_objects=[o]):
            if o.data.has_custom_normals:
                bpy.ops.mesh.customdata_custom_splitnormals_clear()
        o.data.shade_smooth()
        o.data.set_sharp_from_angle(angle=math.radians(25))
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
scene.cycles.samples = int(os.environ.get('AWM_SAMPLES', '160'))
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

only = os.environ.get('AWM_SHOTS', 'side,action,stock,scope').split(',')
L = hi.y - lo.y
at = lambda f, dz=0.0: Vector((centre.x, lo.y + L * f, centre.z + dz))
# the muzzle is towards +Y; the right side of the gun faces +X
if 'side' in only:
    shot('side', centre + Vector((2.35, 0, 0.1)), centre, 50)
if 'action' in only:
    a = at(0.38, 0.0)
    shot('action', a + Vector((0.36, -0.18, 0.18)), a, 55)
if 'stock' in only:
    s = at(0.1, -0.03)
    shot('stock', s + Vector((0.5, 0.3, 0.14)), s, 55)
if 'scope' in only:
    c = at(0.5, 0.09)
    shot('scope', c + Vector((0.3, 0.45, 0.12)), c, 55)
