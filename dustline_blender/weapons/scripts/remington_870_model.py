# Run from the repository root (Blender 5.3):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
#     -P dustline_blender/weapons/scripts/remington_870_model.py -- \
#     dustline_blender/weapons/remington_870_field.blend dustline_blender/weapons/previews/remington_870_field
# Optional extra arguments: a comma list of previews to render (default all), the Cycles samples
# (default 160), and a GLB path to export (default dustline_blender/weapons/glb/remington_870_field.glb
# next to the .blend; '-' for none).
#
# The Remington Model 870 Wingmaster, 12 gauge, a walnut field gun with a 26 in vent-rib barrel,
# built to its real sizes: 46.5 in (1180 mm) long, a 14.3 in length of pull, the comb 1.5 in and
# the heel 2.5 in below the rib, a 4-round tube magazine. The shapes and the places of the parts
# were measured off a square-on photograph of an 870 field gun (a 2023 Fieldmaster, Wikimedia
# Commons, CC BY-SA 4.0), scaled by its 46.5 in length (0.30 mm a pixel), and checked against a
# second, older 870 for the fore-end's place with the action shut (the pump's 3.4 in stroke).
#
# Modelled in millimetres and saved in metres. The muzzle is towards +Y, the gun's right side +X,
# up +Z; the bore is the Y axis and y = 0 is the receiver's front face. The breech face (the bolt,
# shut) is 15 mm inside the receiver, so the barrel is 660 mm (26 in) long.
# Parts that move are objects of their own under named empties: the slide (fore-end and twin action
# bars, which run back 86 mm when pumped), the bolt (it moves with them), the trigger, the crossbolt
# safety and the action bar lock.
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
out_blend = os.path.abspath(argv[0]) if argv and argv[0] else ''
prefix = os.path.abspath(argv[1]) if len(argv) > 1 and argv[1] else ''
SHOTS = argv[2].split(',') if len(argv) > 2 and argv[2] else None
SAMPLES = int(argv[3]) if len(argv) > 3 and argv[3] else 160
GLB = argv[4] if len(argv) > 4 and argv[4] else (
    os.path.join(os.path.dirname(out_blend), 'glb', 'remington_870_field.glb') if out_blend else '-')

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
coll = scene.collection
MM = 0.001

# ================================================================================================
# Geometry and material helpers (shared with mp5_model.py)
# ================================================================================================
CUTTERS = []  # boolean cutters, removed once applied


def empty(name, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_size = 0.03
    coll.objects.link(e)
    e.parent = parent
    return e


def to_object(name, bm, mat, parent, bevel=0.0, segs=3, smooth=40):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    o = bpy.data.objects.new(name, me)
    coll.objects.link(o)
    o.parent = parent
    if mat:
        me.materials.append(mat)
    o['bevel'] = (bevel, segs, smooth)
    return o


def prism(name, pts, axis, a0, a1, mat=None, parent=None, **kw):
    """A 2D outline extruded from a0 to a1 along `axis`. The outline's coordinates are the other
    two axes in order: (y, z) for 'x', (x, z) for 'y', (x, y) for 'z'."""
    def P(u, v, w):
        return Vector({'x': (w, u, v), 'y': (u, w, v), 'z': (u, v, w)}[axis]) * MM
    bm = bmesh.new()
    A = [bm.verts.new(P(u, v, a0)) for u, v in pts]
    B = [bm.verts.new(P(u, v, a1)) for u, v in pts]
    n = len(pts)
    bm.faces.new(A)
    bm.faces.new(B[::-1])
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((A[i], A[j], B[j], B[i]))
    return to_object(name, bm, mat, parent, **kw)


def loft(name, sections, mat=None, parent=None, caps=True, wrap=False, **kw):
    """Rings of 3D points (mm, the same count each) joined in order; capped, or joined last to first."""
    bm = bmesh.new()
    rings = [[bm.verts.new(Vector(p) * MM) for p in s] for s in sections]
    n = len(sections[0])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if wrap else [])
    for a, b in pairs:
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps and not wrap:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1][::-1])
    return to_object(name, bm, mat, parent, **kw)


def basis(axis):
    """Two unit vectors square to `axis` (and to each other)."""
    a = Vector(axis).normalized()
    ref = Vector((0, 0, 1)) if abs(a.z) < 0.9 else Vector((1, 0, 0))
    u = a.cross(ref).normalized()
    return u, a.cross(u).normalized()


def ring(c, axis, r, n=32, rb=None, u=None, v=None, phase=0.0):
    """A circle (or an ellipse, radii r and rb) round `axis` through c."""
    if u is None:
        u, v = basis(axis)
    rb = r if rb is None else rb
    c = Vector(c)
    return [c + u * (r * math.cos(2 * math.pi * k / n + phase)) + v * (rb * math.sin(2 * math.pi * k / n + phase)) for k in range(n)]


AX = {'x': (1, 0, 0), 'y': (0, 1, 0), 'z': (0, 0, 1)}


def lathe(name, prof, axis, c, mat=None, parent=None, n=32, hollow=False, **kw):
    """Turned round `axis` (a letter or a vector) through c: prof is (distance along it, radius).
    `hollow`: the profile is a closed loop (a tube's wall), joined back to its start."""
    a = Vector(AX[axis] if isinstance(axis, str) else axis).normalized()
    if axis == 'y':
        u, v = Vector((1, 0, 0)), Vector((0, 0, 1))
    elif axis == 'x':
        u, v = Vector((0, 1, 0)), Vector((0, 0, 1))
    else:
        u, v = basis(a)
    secs = [ring(Vector(c) + a * t, a, r, n, u=u, v=v) for t, r in prof]
    return loft(name, secs, mat, parent, caps=not hollow, wrap=hollow, **kw)


def rot2(pts, deg):
    t = math.radians(deg)
    return [(x * math.cos(t) - z * math.sin(t), x * math.sin(t) + z * math.cos(t)) for x, z in pts]


def rounded_rect(w, h, r, n=4, cx=0.0, cy=0.0):
    """A rectangle w x h with corners of radius r, counter-clockwise from the right side."""
    pts = []
    for (qx, qy, a0) in ((w / 2 - r, h / 2 - r, 0), (-w / 2 + r, h / 2 - r, 90), (-w / 2 + r, -h / 2 + r, 180), (w / 2 - r, -h / 2 + r, 270)):
        for k in range(n + 1):
            a = math.radians(a0 + 90 * k / n)
            pts.append((cx + qx + r * math.cos(a), cy + qy + r * math.sin(a)))
    return pts


def arc(cx, cz, r, a0, a1, n):
    return [(cx + r * math.cos(math.radians(a0 + (a1 - a0) * k / n)), cz + r * math.sin(math.radians(a0 + (a1 - a0) * k / n))) for k in range(n + 1)]


def cut(target, cutter, op='DIFFERENCE'):
    m = target.modifiers.new(f'cut{len(target.modifiers)}', 'BOOLEAN')
    m.object = cutter
    m.operation = op
    m.solver = 'EXACT'
    cutter.hide_render = True
    cutter.display_type = 'WIRE'
    if cutter not in CUTTERS:
        CUTTERS.append(cutter)


def mirror_x(pts):
    return [(-x, z) for x, z in reversed(pts)]


def text(name, s, size, at, facing, mat, parent, depth=0.06, align='CENTER'):
    """Stamped lettering, `facing` 'left' (-X) or 'right' (+X), raised `depth` mm off the surface."""
    cu = bpy.data.curves.new(name, 'FONT')
    cu.body = s
    cu.size = size * MM
    cu.extrude = depth * MM / 2
    cu.align_x = align
    cu.align_y = 'CENTER'
    o = bpy.data.objects.new(name, cu)
    coll.objects.link(o)
    rows = ((0, 0, -1), (-1, 0, 0), (0, 1, 0)) if facing == 'left' else ((0, 0, 1), (1, 0, 0), (0, 1, 0))
    o.matrix_world = Matrix.Translation(Vector(at) * MM) @ Matrix(rows).to_4x4()
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
    mw = o.matrix_world.copy()
    bpy.data.objects.remove(o)
    t = bpy.data.objects.new(name, me)
    coll.objects.link(t)
    t.matrix_world = mw
    t.parent = parent
    t.matrix_parent_inverse = Matrix()
    me.materials.clear()
    me.materials.append(mat)
    t['bevel'] = (0, 0, 0)
    return t


# ================================================================================================
# Materials (procedural, Cycles): the BR-7's worn steel (br7_worn_look.py), and polymer and rubber
# ================================================================================================
def new_mat(name):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    for nd in list(nt.nodes):
        nt.nodes.remove(nd)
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


def obj_coords(nt, seed, loc=(0, 0)):
    tc = node(nt, 'ShaderNodeTexCoord', loc)
    mp = node(nt, 'ShaderNodeMapping', (loc[0] + 200, loc[1]))
    mp.inputs['Location'].default_value = (seed * 3.1, seed * 1.7, seed * 0.9)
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
    ao = node(nt, 'ShaderNodeAmbientOcclusion', loc)
    ao.samples = 12
    ao.inputs['Distance'].default_value = dist
    return math_op(nt, 'SUBTRACT', 1.0, ao.outputs['AO'], clamp=True)


def scratches(nt, vec, density):
    """Fine bright scratch lines: noise stretched hard along one axis, thresholded thin, in patches."""
    out = None
    for i, (sx, sy, sz, rot) in enumerate(((900, 18, 900, 0.4), (900, 22, 900, -0.7), (25, 900, 900, 1.1))):
        mp = node(nt, 'ShaderNodeMapping')
        mp.inputs['Scale'].default_value = (sx * density, sy * density, sz * density)
        mp.inputs['Rotation'].default_value = (rot, rot * 0.6, rot * 1.3)
        link(nt, vec, mp.inputs['Vector'])
        n = node(nt, 'ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = 1.0
        n.inputs['Detail'].default_value = 2
        link(nt, mp.outputs['Vector'], n.inputs['Vector'])
        line = math_op(nt, 'LESS_THAN', math_op(nt, 'ABSOLUTE', math_op(nt, 'SUBTRACT', n.outputs['Fac'], 0.5)), 0.0025)
        gate = math_op(nt, 'GREATER_THAN', noise(nt, vec, 9 + i * 3, 2, 0.5), 0.6)
        s = math_op(nt, 'MULTIPLY', line, gate)
        out = s if out is None else math_op(nt, 'MAXIMUM', out, s)
    return out


def bsdf(nt):
    b = node(nt, 'ShaderNodeBsdfPrincipled', (1400, 0))
    o = node(nt, 'ShaderNodeOutputMaterial', (1700, 0))
    link(nt, b.outputs['BSDF'], o.inputs['Surface'])
    return b


def bump(nt, height, strength, dist, b):
    bp = node(nt, 'ShaderNodeBump', (1200, -500))
    bp.inputs['Strength'].default_value = strength
    bp.inputs['Distance'].default_value = dist
    link(nt, height, bp.inputs['Height'])
    link(nt, bp.outputs['Normal'], b.inputs['Normal'])


def up_dust(nt, v, grime):
    geo = node(nt, 'ShaderNodeNewGeometry')
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    link(nt, geo.outputs['Normal'], sep.inputs['Vector'])
    up = math_op(nt, 'MULTIPLY_ADD', sep.outputs['Z'], 1.5, -0.3, clamp=True)
    d = noise(nt, v, 14, 6, 0.65)
    dust = math_op(nt, 'MULTIPLY', up, math_op(nt, 'MULTIPLY_ADD', d, 2.0, -0.95, clamp=True), clamp=True)
    return math_op(nt, 'MULTIPLY', dust, 0.55 * grime)


def worn_steel(name, base, base_rough, metallic, wear, grime, seed):
    """Finished steel (H&K's black lacquer over phosphate, or phosphated parts), worn to bright
    metal on the edges, scratched, grimy in the corners, dusty on top."""
    m, nt = new_mat(name)
    v = obj_coords(nt, seed)
    edge = edge_mask(nt, 0.0018, 0.8, 0.985)
    breakup = noise(nt, v, 110, 8, 0.72)
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', breakup, 2.4, -0.3), clamp=True)
    worn = math_op(nt, 'GREATER_THAN', math_op(nt, 'MULTIPLY', worn, wear, clamp=True), 0.25)
    dust = up_dust(nt, v, grime)
    cav = cavity_mask(nt, 0.005)
    dirt = math_op(nt, 'MULTIPLY', math_op(nt, 'MULTIPLY', cav, math_op(nt, 'MULTIPLY_ADD', noise(nt, v, 60, 6, 0.6), 1.5, 0.2), clamp=True), grime, clamp=True)
    scr = scratches(nt, v, 1.0)
    smudge = noise(nt, v, 18, 4, 0.5)
    col = ramp(nt, smudge, [(0.3, tuple(c * 0.85 for c in base)), (0.7, tuple(min(1, c * 1.15) for c in base))])
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scr, 0.3 * wear), col, (0.16, 0.16, 0.17))
    col = mix_col(nt, worn, col, (0.55, 0.55, 0.56))
    col = mix_col(nt, dirt, col, (0.025, 0.023, 0.02))
    col = mix_col(nt, dust, col, (0.16, 0.135, 0.1))
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.3, base_rough - 0.15)
    rough = mix_f(nt, math_op(nt, 'MULTIPLY', scr, 0.5), rough, 0.3)
    rough = mix_f(nt, worn, rough, 0.24)
    rough = mix_f(nt, dirt, rough, 0.85)
    rough = mix_f(nt, dust, rough, 0.95)
    metal = mix_f(nt, worn, metallic, 1.0)
    metal = mix_f(nt, dirt, metal, 0.0)
    metal = mix_f(nt, dust, metal, 0.0)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    link(nt, metal, b.inputs['Metallic'])
    h = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', noise(nt, v, 900, 2, 0.5), 0.3), math_op(nt, 'MULTIPLY', scr, -0.6))
    bump(nt, h, 0.22, 0.0004, b)
    return m


def polymer(name, base, base_rough, wear, grime, seed, stipple=0.0):
    """Black glass-filled polymer: a faint grain, scuffed lighter (not to metal) on the edges,
    shiny where hands rub, dusty and grimy. `stipple`: the grip's fine raised texture."""
    m, nt = new_mat(name)
    v = obj_coords(nt, seed)
    edge = edge_mask(nt, 0.0025, 0.82, 0.99)
    scuff = math_op(nt, 'MULTIPLY', math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', noise(nt, v, 70, 6, 0.7), 2.0, -0.4), clamp=True), wear, clamp=True)
    dust = up_dust(nt, v, grime)
    cav = cavity_mask(nt, 0.004)
    dirt = math_op(nt, 'MULTIPLY', cav, grime, clamp=True)
    smudge = noise(nt, v, 22, 4, 0.5)
    col = ramp(nt, smudge, [(0.3, tuple(c * 0.9 for c in base)), (0.7, tuple(c * 1.15 for c in base))])
    col = mix_col(nt, scuff, col, (0.085, 0.085, 0.088))
    col = mix_col(nt, dirt, col, (0.022, 0.02, 0.018))
    col = mix_col(nt, dust, col, (0.15, 0.13, 0.1))
    rough = math_op(nt, 'MULTIPLY_ADD', smudge, 0.2, base_rough - 0.1)
    rough = mix_f(nt, scuff, rough, base_rough - 0.2)
    rough = mix_f(nt, dust, rough, 0.95)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Specular IOR Level'].default_value = 0.32
    grain = noise(nt, v, 600, 3, 0.5)
    if stipple:
        st = node(nt, 'ShaderNodeTexVoronoi')
        st.inputs['Scale'].default_value = 1800
        link(nt, v, st.inputs['Vector'])
        grain = math_op(nt, 'ADD', grain, math_op(nt, 'MULTIPLY', st.outputs['Distance'], stipple))
    bump(nt, grain, 0.18 + 0.4 * stipple, 0.0003, b)
    return m


def rubber(name):
    m, nt = new_mat(name)
    v = obj_coords(nt, 5)
    dust = up_dust(nt, v, 0.8)
    col = mix_col(nt, dust, (0.022, 0.022, 0.023), (0.13, 0.115, 0.09))
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = 0.88
    b.inputs['Specular IOR Level'].default_value = 0.3
    bump(nt, noise(nt, v, 400, 4, 0.6), 0.3, 0.0004, b)
    return m


def paint(name, color):
    m, nt = new_mat(name)
    b = bsdf(nt)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = 0.6
    return m


def walnut(name, seed):
    """Worn oiled walnut: long grain, rubbed edges, scratches and grime in the grooves."""
    m, nt = new_mat(name)
    tc = node(nt, 'ShaderNodeTexCoord', (-1400, 0))
    mp = node(nt, 'ShaderNodeMapping', (-1200, 0))
    mp.inputs['Location'].default_value = (seed * 2.3, seed * 0.7, seed * 1.9)
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    v = mp.outputs['Vector']
    stretch = node(nt, 'ShaderNodeMapping', (-1000, 200))
    stretch.inputs['Scale'].default_value = (1.0, 0.022, 1.0)
    # Rotate the grain to follow the raked grip instead of striping across it.
    stretch.inputs['Rotation'].default_value[0] = math.radians(-20)
    link(nt, v, stretch.inputs['Vector'])
    wave = node(nt, 'ShaderNodeTexWave', (-800, 200))
    wave.wave_type = 'RINGS'
    wave.rings_direction = 'Y'
    wave.inputs['Scale'].default_value = 60
    wave.inputs['Distortion'].default_value = 1.2
    wave.inputs['Detail'].default_value = 2
    link(nt, stretch.outputs['Vector'], wave.inputs['Vector'])
    grain_vec = node(nt, 'ShaderNodeMapping', (-1000, 0))
    grain_vec.inputs['Scale'].default_value = (1.0, 0.007, 1.0)
    grain_vec.inputs['Rotation'].default_value[0] = math.radians(-20)
    link(nt, v, grain_vec.inputs['Vector'])
    streak = noise(nt, grain_vec.outputs['Vector'], 320, 10, 0.7)
    grain = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', wave.outputs['Fac'], 0.015), math_op(nt, 'MULTIPLY', streak, 0.985))
    figure = noise(nt, v, 6, 3, 0.5)
    col = ramp(nt, grain, [(0.38, (0.028, 0.012, 0.005)), (0.5, (0.058, 0.027, 0.012)), (0.62, (0.1, 0.05, 0.022))])
    col = mix_col(nt, math_op(nt, 'MULTIPLY', figure, 0.55), col, (0.03, 0.013, 0.006))
    edge = edge_mask(nt, 0.002, 0.9, 0.995)
    breakup = noise(nt, v, 70, 6, 0.6)
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', breakup, 1.8, -0.2), clamp=True)
    scuff_noise = noise(nt, v, 35, 8, 0.7)
    scuff = math_op(nt, 'GREATER_THAN', scuff_noise, 0.64)
    cav = cavity_mask(nt, 0.008)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', worn, 0.6), col, (0.19, 0.105, 0.055))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', scuff, 0.4), col, (0.15, 0.085, 0.045))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.8), col, (0.015, 0.01, 0.007))
    rough = math_op(nt, 'MULTIPLY_ADD', grain, 0.2, 0.36)
    rough = mix_f(nt, worn, rough, 0.62)
    rough = mix_f(nt, scuff, rough, 0.58)
    rough = mix_f(nt, cav, rough, 0.8)
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Coat Weight'].default_value = 0.06
    b.inputs['Coat Roughness'].default_value = 0.25
    bump(nt, math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', grain, 0.15), math_op(nt, 'MULTIPLY', scuff, -0.4)), 0.35, 0.0006, b)
    return m



def smooth_table(table, t):
    """A smooth curve through (t, value) points (cubic Hermite, finite-difference slopes)."""
    table = sorted(table)
    if t <= table[0][0]:
        return table[0][1]
    if t >= table[-1][0]:
        return table[-1][1]
    for i in range(len(table) - 1):
        (t0, v0), (t1, v1) = table[i], table[i + 1]
        if t0 <= t <= t1:
            break
    def slope(j):
        a, b = table[max(j - 1, 0)], table[min(j + 1, len(table) - 1)]
        return (b[1] - a[1]) / (b[0] - a[0])
    h = t1 - t0
    s = (t - t0) / h
    m0, m1 = slope(i) * h, slope(i + 1) * h
    return ((2 * s**3 - 3 * s**2 + 1) * v0 + (s**3 - 2 * s**2 + s) * m0
            + (-2 * s**3 + 3 * s**2) * v1 + (s**3 - s**2) * m1)


def rounded(pts, iters=3, closed=True):
    """Chaikin corner-cutting: a polygon's corners rounded off (its points stay near the outline)."""
    for _ in range(iters):
        out = []
        n = len(pts)
        for i in range(n if closed else n - 1):
            (ax, ay), (bx, by) = pts[i], pts[(i + 1) % n]
            out += [(0.75 * ax + 0.25 * bx, 0.75 * ay + 0.25 * by), (0.25 * ax + 0.75 * bx, 0.25 * ay + 0.75 * by)]
        pts = out if closed else [pts[0]] + out + [pts[-1]]
    return pts


def lerp_table(table, t):
    table = sorted(table)
    if t <= table[0][0]:
        return table[0][1:]
    for (t0, *a), (t1, *b) in zip(table, table[1:]):
        if t0 <= t <= t1:
            k = (t - t0) / (t1 - t0)
            return tuple(x + (y - x) * k for x, y in zip(a, b))
    return table[-1][1:]


def checkering(nt, panels, pitch, depth_col):
    """Hand-cut checkering, 20 lines an inch: two sets of fine grooves crossing in long diamonds, only
    inside `panels`, in the object's own coordinates (metres). A panel is (y centre, z centre, half its
    length, half its width, the least |x|, a shear, its long axis 'y' or 'z'): pointed at both ends of
    its long axis, the shear tilting it back to follow a grip. Returns (mask, groove) sockets."""
    tc = node(nt, 'ShaderNodeTexCoord')
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    link(nt, tc.outputs['Object'], sep.inputs['Vector'])
    x, y, z = sep.outputs['X'], sep.outputs['Y'], sep.outputs['Z']
    ax = math_op(nt, 'ABSOLUTE', x)
    mask = None
    soft = 0.0009

    for yc, zc, half_long, half_short, xmin, shear, axis in panels:
        ys = math_op(nt, 'SUBTRACT', y, math_op(nt, 'MULTIPLY', z, shear)) if shear else y
        dy = math_op(nt, 'ABSOLUTE', math_op(nt, 'SUBTRACT', ys, yc))
        dz = math_op(nt, 'ABSOLUTE', math_op(nt, 'SUBTRACT', z, zc))
        dl, ds = (dy, dz) if axis == 'y' else (dz, dy)
        # inside the long sides, and inside the two points (each tapering over 1.6 times the width)
        side = math_op(nt, 'MULTIPLY', math_op(nt, 'SUBTRACT', half_short, ds), 1 / soft, clamp=True)
        tip = math_op(nt, 'SUBTRACT', math_op(nt, 'SUBTRACT', half_long, dl), math_op(nt, 'MULTIPLY', ds, 1.6))
        m = math_op(nt, 'MULTIPLY', side, math_op(nt, 'MULTIPLY', tip, 1 / soft, clamp=True))
        m = math_op(nt, 'MULTIPLY', m, math_op(nt, 'MULTIPLY', math_op(nt, 'SUBTRACT', ax, xmin), 1 / soft, clamp=True))
        mask = m if mask is None else math_op(nt, 'MAXIMUM', mask, m)
    # the two line sets: along y, tilted by the height round the wood (z and |x| together)
    round_ = math_op(nt, 'SUBTRACT', z, ax)
    lines = []
    for sgn in (1, -1):
        u = math_op(nt, 'MULTIPLY_ADD', y, sgn * 0.42, round_)  # lines along the wood, 23 degrees apart from it
        w = math_op(nt, 'ABSOLUTE', math_op(nt, 'SINE', math_op(nt, 'MULTIPLY', u, math.pi / (pitch * 1.085))))
        lines.append(w)
    groove = math_op(nt, 'MINIMUM', lines[0], lines[1])
    return mask, groove


def walnut870(name, seed, rake, panels, light=1.0):
    """Satin American walnut: long grain, a little figure, rubbed edges, checkered panels."""
    m, nt = new_mat(name)
    tc = node(nt, 'ShaderNodeTexCoord', (-1400, 0))
    mp = node(nt, 'ShaderNodeMapping', (-1200, 0))
    mp.inputs['Location'].default_value = (seed * 2.3, seed * 0.7, seed * 1.9)
    link(nt, tc.outputs['Object'], mp.inputs['Vector'])
    v = mp.outputs['Vector']
    stretch = node(nt, 'ShaderNodeMapping', (-1000, 200))
    stretch.inputs['Scale'].default_value = (1.0, 0.05, 1.0)
    stretch.inputs['Rotation'].default_value[0] = math.radians(rake)
    link(nt, v, stretch.inputs['Vector'])
    wave = node(nt, 'ShaderNodeTexWave', (-800, 200))
    wave.wave_type = 'RINGS'
    wave.rings_direction = 'Y'
    wave.inputs['Scale'].default_value = 60
    wave.inputs['Distortion'].default_value = 2.2
    wave.inputs['Detail'].default_value = 3
    link(nt, stretch.outputs['Vector'], wave.inputs['Vector'])
    grain_vec = node(nt, 'ShaderNodeMapping', (-1000, 0))
    grain_vec.inputs['Scale'].default_value = (1.0, 0.008, 1.0)
    grain_vec.inputs['Rotation'].default_value[0] = math.radians(rake)
    link(nt, v, grain_vec.inputs['Vector'])
    streak = noise(nt, grain_vec.outputs['Vector'], 260, 10, 0.7)
    grain = math_op(nt, 'ADD', math_op(nt, 'MULTIPLY', wave.outputs['Fac'], 0.14), math_op(nt, 'MULTIPLY', streak, 0.86))
    figure = noise(nt, v, 5, 3, 0.5)
    L = light
    col = ramp(nt, grain, [(0.3, (0.032 * L, 0.0095 * L, 0.0035 * L)), (0.55, (0.066 * L, 0.021 * L, 0.0075 * L)),
                           (0.8, (0.105 * L, 0.037 * L, 0.014 * L))])
    col = mix_col(nt, math_op(nt, 'MULTIPLY', figure, 0.4), col, (0.03, 0.009, 0.003))
    edge = edge_mask(nt, 0.002, 0.9, 0.995)
    worn = math_op(nt, 'MULTIPLY', edge, math_op(nt, 'MULTIPLY_ADD', noise(nt, v, 70, 6, 0.6), 1.4, -0.35), clamp=True)
    cav = cavity_mask(nt, 0.006)
    col = mix_col(nt, math_op(nt, 'MULTIPLY', worn, 0.35), col, (0.14, 0.06, 0.025))
    col = mix_col(nt, math_op(nt, 'MULTIPLY', cav, 0.6), col, (0.02, 0.012, 0.007))
    rough = math_op(nt, 'MULTIPLY_ADD', grain, 0.12, 0.34)
    rough = mix_f(nt, worn, rough, 0.5)
    height = math_op(nt, 'MULTIPLY', streak, 0.12)
    if panels:
        mask, groove = checkering(nt, panels, 0.00127, None)
        cut_ = math_op(nt, 'MULTIPLY', mask, math_op(nt, 'SUBTRACT', 1.0, math_op(nt, 'POWER', groove, 0.35)))
        col = mix_col(nt, math_op(nt, 'MULTIPLY', mask, 0.25), col, (0.05, 0.018, 0.007))
        col = mix_col(nt, math_op(nt, 'MULTIPLY', cut_, 0.8), col, (0.012, 0.006, 0.003))
        rough = mix_f(nt, mask, rough, 0.62)
        height = math_op(nt, 'SUBTRACT', height, math_op(nt, 'MULTIPLY', cut_, 1.0))
    b = bsdf(nt)
    link(nt, col, b.inputs['Base Color'])
    link(nt, rough, b.inputs['Roughness'])
    b.inputs['Coat Weight'].default_value = 0.08
    b.inputs['Coat Roughness'].default_value = 0.3
    bump(nt, height, 0.55, 0.0005, b)
    return m


def matte_rib(name):
    """The rib's top, finely cross-serrated to kill glare."""
    m = worn_steel(name, (0.016, 0.018, 0.024), 0.5, 0.75, 0.4, 0.3, 11)
    nt = m.node_tree
    tc = node(nt, 'ShaderNodeTexCoord')
    sep = node(nt, 'ShaderNodeSeparateXYZ')
    link(nt, tc.outputs['Object'], sep.inputs['Vector'])
    w = math_op(nt, 'ABSOLUTE', math_op(nt, 'SINE', math_op(nt, 'MULTIPLY', sep.outputs['Y'], math.pi / 0.0007)))
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bp = node(nt, 'ShaderNodeBump')
    bp.inputs['Strength'].default_value = 0.5
    bp.inputs['Distance'].default_value = 0.0002
    link(nt, w, bp.inputs['Height'])
    link(nt, bp.outputs['Normal'], b.inputs['Normal'])
    return m


def flat(name, color, metallic=0.0, rough=0.5):
    m, nt = new_mat(name)
    b = bsdf(nt)
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Metallic'].default_value = metallic
    b.inputs['Roughness'].default_value = rough
    return m


# Polished blue on the receiver and the barrel, alloy (anodised black) for the trigger plate.
RECEIVER = worn_steel('receiver_steel', (0.017, 0.02, 0.028), 0.24, 0.85, 0.55, 0.35, 1)
BARREL = worn_steel('barrel_blued', (0.017, 0.02, 0.028), 0.22, 0.88, 0.45, 0.3, 3)
STEEL = worn_steel('dark_steel', (0.03, 0.031, 0.034), 0.38, 0.75, 0.8, 0.5, 2)
BOLT = worn_steel('bolt_steel', (0.4, 0.4, 0.41), 0.2, 1.0, 0.25, 0.35, 9)
ALLOY = worn_steel('guard_alloy', (0.022, 0.022, 0.024), 0.42, 0.35, 0.3, 0.4, 5)
RIB = matte_rib('rib_matte')
# the stock: the grip's panels, both sides (the shear tilts them back with the grip)
STOCK_WOOD = walnut870('walnut_stock', 7, -6, light=0.5, panels=[(-0.197, -0.057, 0.034, 0.0135, 0.008, 0.8, 'z')])
# the fore-end: a long pointed panel on each side
FORE_WOOD = walnut870('walnut_fore_end', 13, 0, light=0.5, panels=[(0.176, -0.033, 0.066, 0.0165, 0.012, 0.0, 'y')])
RUBBER = flat('rubber', (0.012, 0.012, 0.013), 0.0, 0.9)
RUBBER.node_tree.nodes['Principled BSDF'].inputs['Specular IOR Level'].default_value = 0.2
CAP = polymer('grip_cap', (0.02, 0.02, 0.022), 0.4, 0.5, 0.4, 6)
BEAD_W = flat('bead_white', (0.8, 0.79, 0.74), 0.0, 0.25)
BEAD_S = flat('bead_silver', (0.75, 0.75, 0.76), 1.0, 0.2)
RED = paint('marking_red', (0.6, 0.04, 0.03))
ENGRAVE = flat('engraving', (0.09, 0.09, 0.095), 0.6, 0.55)

# ================================================================================================
# The gun
# ================================================================================================
root = empty('remington_870')
body = empty('body', root)
slide = empty('slide', root)
bolt_e = empty('bolt', root)
trig = empty('trigger', root)
safety = empty('safety', root)
lock = empty('action_bar_lock', root)
root['slide_travel_mm'] = 86
root['model'] = 'Remington 870 Wingmaster, 12 ga, 26 in vent rib'

REC_TOP = 12.5          # the receiver's top, over the bore
REC_BOT = -47.5         # its bottom
REC_HW = 18.0           # half its width (36 mm)
MAG_Z, MAG_R = -30.5, 11.1   # the magazine tube: its axis under the bore, its radius (7/8 in)
RIB_TOP = 16.0          # the sight plane: the rib's top
BREECH = -15.0          # the breech face, inside the receiver
MUZZLE = BREECH + 660.4  # a 26 in barrel


def barrel_r(y):
    return 11.0 if y < 45 else 11.0 + (10.15 - 11.0) * (y - 45) / (MUZZLE - 45)


# ---- Receiver: milled from one steel block, flat sides, a rounded top, the rear swept down ------
side = [(0, REC_TOP), (-168, REC_TOP), (-175, 12.1), (-180.5, 10.8), (-184.5, 8.6), (-187.6, 5.2), (-189.4, 1.5),
        (-189.6, 0), (-186, -40), (-172, -40), (-170.5, REC_BOT), (0, REC_BOT)]
crown = [(REC_HW * math.cos(math.radians(a)), 3 + (REC_TOP - 3) * math.sin(math.radians(a)) ** 0.6)
         for a in range(0, 181, 6)]
section = ([(16.0, REC_BOT), (16.9, -47.1), (17.3, -46.0), (17.3, -30.6), (18.0, -29.4)] + crown[:-1]
           + [(-18.0, 3.0), (-18.0, -29.4), (-17.3, -30.6), (-17.3, -46.0), (-16.9, -47.1), (-16.0, REC_BOT)])
receiver = prism('receiver', section, 'y', -195, 0, RECEIVER, body, bevel=0.5, segs=2, smooth=50)
cut(receiver, prism('receiver_side_cut', side, 'x', -25, 25), 'INTERSECT')
# hollow inside (seen through the ports), the ejection port (right side only), the loading port
cut(receiver, prism('hollow_cut', rounded_rect(170, 52, 3, 3, -91, -17), 'x', -14.6, 14.6))
cut(receiver, prism('ejection_port_cut', rounded_rect(75, 19.5, 9.7, 8, -49.5, -0.5), 'x', 8, 25))
cut(receiver, prism('loading_port_cut', rounded_rect(25, 82, 7, 5, 0, -49), 'z', -60, -40))
# the rib's ramp down onto the receiver's front edge
prism('rib_ramp', [(-3.6, REC_TOP - 0.5), (3.6, REC_TOP - 0.5), (3.6, RIB_TOP - 1.6), (-3.6, RIB_TOP - 1.6)], 'y', -2, 9, RECEIVER, body, bevel=0.4, segs=2)

# the trigger plate's two pins, through the receiver
for i, y in enumerate((-173, -122)):
    lathe(f'trigger_plate_pin{i}', [(-18.15, 0), (-18.15, 2.4), (18.15, 2.4), (18.15, 0)], 'x', (0, y, -24.6), STEEL, body, n=24, smooth=60)

# markings, roll-stamped on the left of the receiver
text('mark_remington', 'REMINGTON', 4.6, (-REC_HW - 0.02, -96, -4), 'left', ENGRAVE, body, depth=0.06)
text('mark_wingmaster', 'WINGMASTER', 3.6, (-REC_HW - 0.02, -96, -11.5), 'left', ENGRAVE, body, depth=0.06)
text('mark_model', 'MODEL 870', 2.6, (-REC_HW - 0.02, -96, -18), 'left', ENGRAVE, body, depth=0.06)

# ---- Bolt, seen through the port (polished; it runs back with the slide) ---------------------
bolt = prism('bolt_body', rounded_rect(21, 19, 6.5, 5, 0, -0.5), 'y', -92, BREECH, BOLT, bolt_e, bevel=0.5, segs=2, smooth=50)
prism('bolt_extractor', rounded_rect(3, 3.2, 1, 2, 10.4, 2.5), 'y', -42, BREECH - 0.3, BOLT, bolt_e, bevel=0.3, segs=1)
# the carrier, seen through the loading port (the U-shaped cut-out of the "Flexi Tab" carrier)
carrier = prism('carrier', rounded_rect(22, 78, 3, 3, 0, -52), 'z', -42, -39.5, STEEL, body, bevel=0.3, segs=1)
cut(carrier, prism('carrier_u', rounded_rect(9, 30, 4.4, 4, 0, -22), 'z', -50, -30))

# ---- Barrel: 26 in, vent rib, a Rem Choke tube in the muzzle -----------------------------------
lathe('barrel', [(BREECH, 11.0), (45, 11.0), (60, barrel_r(60)), (MUZZLE - 1, 10.15), (MUZZLE, 9.75),
                 (MUZZLE, 9.36), (575, 9.36), (574, 9.2), (BREECH, 9.2)], 'y', (0, 0, 0), BARREL, body, n=56, hollow=True, smooth=40)
lathe('choke_tube', [(578, 9.34), (MUZZLE - 0.2, 9.34), (MUZZLE - 0.2, 8.75), (578, 8.75)], 'y', (0, 0, 0), STEEL, body, n=48, hollow=True)
prism('vent_rib', rounded_rect(7.2, 1.6, 0.35, 2, 0, RIB_TOP - 0.8), 'y', 8, MUZZLE - 9, RIB, body, smooth=50)
y = 30.0
k = 0
while y < MUZZLE - 20:
    z0 = barrel_r(y) - 1.2
    prism(f'rib_post{k}', rounded_rect(3.6, RIB_TOP - 1.4 - z0, 0.8, 2, 0, (RIB_TOP - 1.4 + z0) / 2), 'y', y - 2.2, y + 2.2, RIB, body, smooth=50)
    y += 50.8
    k += 1
BEAD_Y = MUZZLE - 14
lathe('front_bead', [(0, 0), (0.3, 1.6), (1.2, 2.0), (2.6, 1.9), (3.5, 1.2), (3.9, 0)], 'z', (0, BEAD_Y, RIB_TOP - 0.2), BEAD_W, body, n=24, smooth=80)
lathe('mid_bead', [(0, 0), (0.2, 1.0), (0.9, 1.1), (1.7, 0.7), (2.0, 0)], 'z', (0, 330, RIB_TOP - 0.2), BEAD_S, body, n=20, smooth=80)
text('mark_barrel', 'REMINGTON   12 GA.  3 IN.   REM CHOKE', 2.2, (-10.95, 70, 1.2), 'left', ENGRAVE, body, depth=0.05)

# ---- Magazine tube, the barrel's ring over it, the magazine cap -----------------------------
lathe('magazine_tube', [(-10, MAG_R), (275, MAG_R)], 'y', (0, 0, MAG_Z), BARREL, body, n=48, smooth=50)
lathe('barrel_ring', [(266, 0), (266, 14.0), (266.8, 14.6), (273.2, 14.6), (274, 14.0), (274, 0)], 'y', (0, 0, MAG_Z), BARREL, body, n=48, smooth=40)
prism('barrel_ring_web', [(-6.5, MAG_Z + 10), (6.5, MAG_Z + 10), (5.2, -barrel_r(272) + 1), (-5.2, -barrel_r(272) + 1)], 'y', 266.5, 273.5, BARREL, body, bevel=0.6, segs=2)
lathe('magazine_cap', [(274, 0), (274, 13.6), (275, 14.2), (287, 14.2), (289.6, 13.2), (291.6, 10.6), (292.9, 6.5), (293.4, 0)], 'y', (0, 0, MAG_Z), BARREL, body, n=48, smooth=40)

# ---- Fore-end (the slide): walnut, the barrel's channel along its top, checkered ------------
FE0, FE1 = 88.0, 265.0


def fe_section(y, n=56):
    f = 1.0
    if y > FE1 - 26:
        t = (y - (FE1 - 26)) / 26
        f = 0.7 + 0.3 * math.sqrt(max(0.0, 1 - t * t))
    elif y < FE0 + 7:
        t = (FE0 + 7 - y) / 7
        f = 0.93 + 0.07 * math.sqrt(max(0.0, 1 - t * t))
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n
        c, s = math.cos(a), math.sin(a)
        x = 23.0 * math.copysign(abs(c) ** 0.78, c)
        z = (27.5 if s > 0 else 26.5) * math.copysign(abs(s) ** 0.9, s)
        pts.append(Vector((x * f, y, MAG_Z + z * f)))
    return pts


fy = [FE0 + 7 * (1 - math.cos(math.pi / 2 * k / 6)) for k in range(7)]
fy += [FE0 + 7 + (FE1 - 26 - FE0 - 7) * k / 30 for k in range(1, 31)]
fy += [FE1 - 26 + 26 * math.sin(math.pi / 2 * k / 10) for k in range(1, 11)]
fore_end = loft('fore_end', [fe_section(y) for y in fy], FORE_WOOD, slide, smooth=60)
cut(fore_end, lathe('fe_channel', [(FE0 - 5, 12.0), (FE1 + 5, 12.0)], 'y', (0, 0, 0), n=48))
cut(fore_end, lathe('fe_bore', [(FE0 - 5, 12.7), (FE1 + 5, 12.7)], 'y', (0, 0, MAG_Z), n=48))
# the fore-end tube's nut in its front end, and the tube showing at its back
lathe('fore_end_nut', [(FE1 - 3, 11.3), (FE1 - 3, 15.2), (FE1 + 0.6, 15.2), (FE1 + 0.6, 11.3)], 'y', (0, 0, MAG_Z), STEEL, slide, n=40, hollow=True)
lathe('fore_end_tube', [(FE0 - 1.5, 11.3), (FE0 - 1.5, 12.9), (FE0 + 10, 12.9), (FE0 + 10, 11.3)], 'y', (0, 0, MAG_Z), STEEL, slide, n=40, hollow=True)
# the twin action bars, from the fore-end back into the receiver (to the bolt's slide)
for sx in (1, -1):
    prism(f'action_bar{"R" if sx > 0 else "L"}', [(sx * 10.2, -24.5), (sx * 12.6, -24.5), (sx * 12.6, -14.5), (sx * 10.2, -14.5)],
          'y', -60, FE0 + 12, STEEL, slide, bevel=0.3, segs=1)

# ---- Trigger plate and guard (alloy), trigger, crossbolt safety, action bar lock ---------------
guard = prism('trigger_guard', rounded([(-186, -46), (-187.6, -52), (-186.2, -60), (-181.5, -66.8), (-173.5, -71.4), (-162, -73.4),
                                (-150, -73), (-138, -70), (-124, -64.6), (-110, -58.6), (-96, -53.2), (-85, -49.3), (-78.5, -47.7),
                                (-76, -46)], 2), 'x', -5.6, 5.6, ALLOY, body, bevel=1.8, segs=4, smooth=40)
cut(guard, prism('guard_opening', rounded([(-174, -40), (-174.5, -55), (-171.5, -61.8), (-164.5, -66.2), (-152, -66.8), (-141, -64.2),
                                   (-132, -58.8), (-126, -52.4), (-123, -46.5), (-123, -40)], 2), 'x', -10, 10))
prism('trigger_plate_rear', rounded([(-171, -39.5), (-186.2, -39.5), (-187.9, -44), (-187.6, -48.6), (-184.5, -51), (-174, -51), (-171, -48)], 2),
      'x', -9.0, 9.0, ALLOY, body, bevel=1.0, segs=3, smooth=40)
prism('trigger_blade', rounded([(-171.6, -46), (-164, -46), (-163.6, -50), (-164.2, -55), (-166, -60), (-168.8, -64), (-171.6, -65.9),
                        (-173.5, -65), (-172.3, -61), (-171.1, -55.5), (-170.8, -50.5)], 2), 'x', -3.0, 3.0, ALLOY, trig, bevel=0.7, segs=2, smooth=40)
# the crossbolt, behind the trigger: pushed left, its red band shows (ready to fire)
lathe('safety_button', [(-11.6, 0), (-11.6, 3.2), (-11.3, 3.6), (9.2, 3.6), (9.2, 0)], 'x', (0, -179.5, -45), STEEL, safety, n=28, smooth=50)
lathe('safety_red_band', [(-10.6, 3.62), (-9.3, 3.62), (-9.3, 3.66), (-10.6, 3.66)], 'x', (0, -179.5, -45), RED, safety, n=28, hollow=True)
# the action bar lock: a small lever at the left front of the guard
prism('action_bar_lock_lever', [(-124.5, -46.5), (-117, -46.5), (-114.5, -49.5), (-121.5, -51.2)], 'x', -6.0, -4.5, STEEL, lock, bevel=0.4, segs=2)

# ---- Stock: walnut, a pistol grip with a black cap, a comb, a recoil pad --------------------
# its top (comb and wrist) and bottom (grip, throat, belly) lines, measured off the photograph
TOP = [(-183, 1.8), (-190, 0.4), (-200, -5.0), (-215, -12.5), (-230, -18.2), (-245, -23.0), (-256, -24.8), (-268, -23.9),
       (-290, -23.2), (-400, -34.6), (-503, -46.5), (-522, -48.4)]
BOT = [(-183, -44.0), (-200, -48.5), (-214, -55.0), (-224, -62.0), (-232, -70.5), (-240, -81.0), (-244.5, -88.6), (-247.5, -93.4),
       (-258, -91.3), (-268.5, -88.6), (-276, -85.6), (-286, -85.0), (-298, -86.2), (-311, -89.0), (-335, -97.0), (-364, -108.0),
       (-454, -138.0), (-512, -161.0), (-522, -164.5)]
# half-widths: at the top, the middle and the bottom of each section
HW = [(-183, 17.3, 17.95, 16.4), (-215, 14.4, 16.8, 15.2), (-250, 13.4, 16.4, 14.6), (-275, 13.0, 16.4, 15.0),
      (-300, 13.0, 17.0, 15.4), (-400, 14.6, 19.0, 16.6), (-522, 16.2, 20.6, 17.6)]


def stock_section(y, n=56, shrink=0.0):
    top, bot = smooth_table(TOP, y) - shrink, smooth_table(BOT, y) + shrink
    ht, hm, hb = (h - shrink for h in lerp_table(HW, y))
    zc, hz = (top + bot) / 2, (top - bot) / 2
    pts = []
    for i in range(n):
        a = 2 * math.pi * i / n - math.pi / 2
        c, s = math.cos(a), math.sin(a)
        u = (s + 1) / 2
        hw = hm + (ht - hm) * (u - 0.5) * 2 if u > 0.5 else hb + (hm - hb) * u * 2
        pts.append((hw * math.copysign(abs(c) ** 0.55, c), zc + hz * s))
    return pts


sy = [-183 - k * 2.0 for k in range(0, 50)] + [-283 - k * 6 for k in range(1, 41)]
stock = loft('stock', [[Vector((x, y, z)) for x, z in stock_section(y)] for y in sy], STOCK_WOOD, body, smooth=60)
# the butt, cut square to its line (the pad's face): heel 503, toe 512 mm behind the receiver
HEEL, TOE = (-503.0, -46.5), (-512.0, -161.0)
pitch = (TOE[0] - HEEL[0]) / (TOE[1] - HEEL[1])


def butt_y(z):
    return HEEL[0] + (z - HEEL[1]) * pitch


cut(stock, prism('butt_cut', [(butt_y(40), 40), (butt_y(-220), -220), (-640, -220), (-640, 40)], 'x', -40, 40))
# the recoil pad, 21 mm, following the butt's outline, its back face a little rounded
outline = stock_section(-507.5, n=56)
zc = sum(z for _, z in outline) / len(outline)
pad = []
for d, sh in ((-0.4, 0.0), (2.0, 0.0), (15.8, 0.4), (18.3, 1.6), (19.0, 4.0)):
    ring_ = []
    for x, z in outline:
        k = 1 - sh / 22
        xx, zz = x * k, zc + (z - zc) * k
        bulge = 1.2 * (1 - ((zz - zc) / 58) ** 2) if d > 15 else 0
        ring_.append(Vector((xx, butt_y(zz) - d - bulge, zz)))
    pad.append(ring_)
loft('recoil_pad', pad, RUBBER, body, smooth=50)
# the grip's end, cut flat and square to the grip, and its black cap fitted to that face
CAP_A, CAP_B = (-247.5, -91.6), (-269.0, -86.5)
cap_slope = (CAP_B[1] - CAP_A[1]) / (CAP_B[0] - CAP_A[0])


def cap_z(y):
    return CAP_A[1] + (y - CAP_A[0]) * cap_slope


cut(stock, prism('grip_end_cut', [(-244.0, cap_z(-244.0)), (-270.5, cap_z(-270.5)), (-270.5, -120), (-244.0, -120)], 'x', -30, 30))


def stock_half_width(y, z):
    """The stock's half-width at height z in its section at y (the widest crossing)."""
    sec = stock_section(y, n=96)
    w = 0.0
    for (x0, z0), (x1, z1) in zip(sec, sec[1:] + sec[:1]):
        if (z0 - z) * (z1 - z) <= 0 and z0 != z1:
            w = max(w, abs(x0 + (x1 - x0) * (z - z0) / (z1 - z0)))
    return w


face = []
for k in range(25):
    y = -244.6 - (270.2 - 244.6) * k / 24
    w = stock_half_width(y, cap_z(y))
    if w > 0.8:
        face.append((y, w))
outline = [(w, y) for y, w in face] + [(-w, y) for y, w in reversed(face)]
loft('grip_cap', [[Vector((x, y, cap_z(y) + 0.6)) for x, y in outline],
                  [Vector((x * 0.97, y, cap_z(y) - 2.4)) for x, y in outline],
                  [Vector((x * 0.9, y, cap_z(y) - 3.2)) for x, y in outline]], CAP, body, smooth=50)

# ================================================================================================
# Apply the cuts, then the bevels; shading
# ================================================================================================
for o in list(bpy.data.objects):
    if o.type != 'MESH' or o in CUTTERS:
        continue
    if any(m.type == 'BOOLEAN' for m in o.modifiers):
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(o.evaluated_get(dg))
        old = o.data
        o.modifiers.clear()
        o.data = me
        bpy.data.meshes.remove(old)
        # the cutters bring empty material slots with them; every part here has one material
        keep = [m for m in me.materials if m]
        if len(keep) != len(me.materials):
            me.materials.clear()
            for m in keep:
                me.materials.append(m)
            me.polygons.foreach_set('material_index', [0] * len(me.polygons))
for c in CUTTERS:
    bpy.data.objects.remove(c)
for o in bpy.data.objects:
    if o.type != 'MESH':
        continue
    w, segs, smooth = o.get('bevel', (0, 0, 40))
    if smooth:
        o.data.shade_smooth()
        o.data.set_sharp_from_angle(angle=math.radians(smooth))
    if w:
        m = o.modifiers.new('Bevel', 'BEVEL')
        m.width = w * MM
        m.segments = int(segs)
        m.limit_method = 'ANGLE'
        m.angle_limit = math.radians(35)
        m.harden_normals = True
        m.miter_outer = 'MITER_ARC'
        m.use_clamp_overlap = True

# measure it
pts = [o.matrix_world @ Vector(c) for o in bpy.data.objects if o.type == 'MESH' for c in o.bound_box]
lo = Vector((min(q.x for q in pts), min(q.y for q in pts), min(q.z for q in pts)))
hi = Vector((max(q.x for q in pts), max(q.y for q in pts), max(q.z for q in pts)))
size = (hi - lo) / MM
print(f'SIZE length {size.y:.0f} mm ({size.y / 25.4:.2f} in), height {size.z:.0f} mm, width {size.x:.0f} mm; '
      f'meshes {sum(o.type == "MESH" for o in bpy.data.objects)}')
pad_back = min((o.matrix_world @ v.co).y for o in bpy.data.objects if o.name == 'recoil_pad' for v in o.data.vertices) / MM
print(f'LENGTH OF PULL {(-165.0 - pad_back) / 25.4:.2f} in (trigger face to the pad); barrel {(MUZZLE - BREECH) / 25.4:.2f} in; '
      f'drop at comb {(RIB_TOP - smooth_table(TOP, -268)) / 25.4:.2f} in, at heel {(RIB_TOP - HEEL[1]) / 25.4:.2f} in')

if out_blend:
    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
    print('SAVED', out_blend)

# ================================================================================================
# Previews (the weapons' studio: the city light, a grey backdrop, one soft key)
# ================================================================================================
if prefix:
    scene.render.engine = 'CYCLES'
    try:
        prefs = bpy.context.preferences.addons['cycles'].preferences
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for dv in prefs.devices:
            dv.use = True
        scene.cycles.device = 'GPU'
    except Exception:
        pass
    scene.cycles.samples = SAMPLES
    scene.cycles.use_denoising = True
    scene.render.resolution_x, scene.render.resolution_y = 1800, 900
    scene.view_settings.view_transform = 'AgX'
    scene.view_settings.look = 'AgX - Medium High Contrast'
    world = bpy.data.worlds.new('Preview')
    scene.world = world
    world.use_nodes = True
    wn = world.node_tree
    for nd in list(wn.nodes):
        wn.nodes.remove(nd)
    env = wn.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles', 'studiolights', 'world', 'city.exr'))
    bg = wn.nodes.new('ShaderNodeBackground')
    bg.inputs['Strength'].default_value = 0.9
    out = wn.nodes.new('ShaderNodeOutputWorld')
    wn.links.new(env.outputs['Color'], bg.inputs['Color'])
    lp = wn.nodes.new('ShaderNodeLightPath')
    grey = wn.nodes.new('ShaderNodeBackground')
    grey.inputs['Color'].default_value = (0.18, 0.185, 0.19, 1)
    mixw = wn.nodes.new('ShaderNodeMixShader')
    wn.links.new(lp.outputs['Is Camera Ray'], mixw.inputs[0])
    wn.links.new(bg.outputs['Background'], mixw.inputs[1])
    wn.links.new(grey.outputs['Background'], mixw.inputs[2])
    wn.links.new(mixw.outputs['Shader'], out.inputs['Surface'])
    centre = (lo + hi) / 2
    key = bpy.data.objects.new('Key', bpy.data.lights.new('Key', 'AREA'))
    key.data.energy = 90
    key.data.size = 1.2
    key.data.color = (1.0, 0.9, 0.78)
    key.location = centre + Vector((1.0, -0.3, 1.0))
    key.rotation_euler = (centre - key.location).to_track_quat('-Z', 'Y').to_euler()
    coll.objects.link(key)
    fill = bpy.data.objects.new('Fill', bpy.data.lights.new('Fill', 'AREA'))
    fill.data.energy = 18
    fill.data.size = 1.4
    fill.data.color = (0.78, 0.86, 1.0)
    fill.location = centre + Vector((-1.0, 0.4, 0.5))
    fill.rotation_euler = (centre - fill.location).to_track_quat('-Z', 'Y').to_euler()
    coll.objects.link(fill)
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    coll.objects.link(cam)
    scene.camera = cam

    def shot(name, at, look, lens, res=(1800, 900)):
        if SHOTS and name not in SHOTS:
            return
        scene.render.resolution_x, scene.render.resolution_y = res
        cam.location = at
        cam.data.lens = lens
        cam.rotation_euler = (look - at).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = f'{prefix}_{name}.png'
        bpy.ops.render.render(write_still=True)
        print('RENDERED', scene.render.filepath)

    v = lambda x, y, z: Vector((x, y, z)) * MM
    shot('side', centre + Vector((2.6, 0, 0.0)), centre, 50, (2000, 700))
    shot('left', centre + Vector((-2.6, 0, 0.0)), centre, 50, (2000, 700))
    shot('hero', centre + Vector((1.25, -0.95, 0.55)), centre + Vector((0, -0.05, 0)), 50)
    shot('receiver', v(0, -130, -25) + Vector((0.42, -0.08, 0.1)), v(0, -120, -25), 50)
    shot('receiver_left', v(0, -130, -25) + Vector((-0.42, -0.08, 0.1)), v(0, -120, -25), 50)
    shot('under', v(0, -110, -40) + Vector((0.12, 0.05, -0.42)), v(0, -110, -40), 50)
    shot('front', v(0, 230, -20) + Vector((0.32, 0.3, 0.08)), v(0, 230, -20), 55)
    shot('stock', v(0, -350, -80) + Vector((0.55, -0.2, 0.12)), v(0, -350, -80), 50)
    shot('sights', v(0, -400, 40), v(0, 600, 14), 60)

# ================================================================================================
# GLB for the viewer and the game's tools: flat PBR stand-ins for the procedural Cycles materials
# ================================================================================================
LOOK = {'receiver_steel': ((0.03, 0.034, 0.045), 0.85, 0.3), 'barrel_blued': ((0.03, 0.034, 0.045), 0.85, 0.28),
        'dark_steel': ((0.045, 0.046, 0.05), 0.75, 0.4), 'bolt_steel': ((0.55, 0.55, 0.56), 1.0, 0.22),
        'guard_alloy': ((0.035, 0.035, 0.038), 0.4, 0.45), 'rib_matte': ((0.025, 0.028, 0.035), 0.7, 0.55),
        'walnut_stock': ((0.16, 0.06, 0.022), 0.0, 0.42), 'walnut_fore_end': ((0.16, 0.06, 0.022), 0.0, 0.45),
        'rubber': ((0.02, 0.02, 0.021), 0.0, 0.88), 'grip_cap': ((0.02, 0.02, 0.022), 0.0, 0.4),
        'bead_white': ((0.8, 0.79, 0.74), 0.0, 0.25), 'bead_silver': ((0.75, 0.75, 0.76), 1.0, 0.2),
        'marking_red': ((0.6, 0.04, 0.03), 0.0, 0.5), 'engraving': ((0.09, 0.09, 0.095), 0.6, 0.55)}
if GLB and GLB != '-':
    for name, (col, met, rough) in LOOK.items():
        m = bpy.data.materials.get(name)
        if not m:
            continue
        nt = m.node_tree
        for nd in list(nt.nodes):
            nt.nodes.remove(nd)
        b = nt.nodes.new('ShaderNodeBsdfPrincipled')
        o = nt.nodes.new('ShaderNodeOutputMaterial')
        nt.links.new(b.outputs['BSDF'], o.inputs['Surface'])
        b.inputs['Base Color'].default_value = (*col, 1)
        b.inputs['Metallic'].default_value = met
        b.inputs['Roughness'].default_value = rough
    for o in list(bpy.data.objects):
        if o.type in ('LIGHT', 'CAMERA'):
            bpy.data.objects.remove(o)
    os.makedirs(os.path.dirname(os.path.abspath(GLB)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(GLB), export_format='GLB', export_apply=True,
                              export_materials='EXPORT', export_extras=True, use_visible=False)
    print('EXPORTED', GLB)
