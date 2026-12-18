# Run from the repository root (Blender 5.3):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
#     -P dustline_blender/weapons/scripts/mp5_model.py -- \
#     dustline_blender/weapons/mp5_submachine_gun.blend dustline_blender/weapons/previews/mp5_submachine_gun
# The H&K MP5A3 (9x19 mm submachine gun, retractable stock, extended), built from its real
# dimensions: 660 mm long with the stock out, a 225 mm barrel, the sight line 40 mm over the bore
# (a rotary drum diopter at the back, a hooded post at the front), a curved 30-round magazine.
# Modelled in millimetres and saved in metres. The muzzle is towards +Y, the gun's right side +X,
# up +Z, the bore along the Y axis (x = z = 0). Worn Cycles materials (procedural), then preview
# renders. The moving parts are objects of their own under named empties, for the game: the
# cocking handle, the bolt, the magazine, the trigger and the selector.
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out_blend = os.path.abspath(argv[0]) if argv and argv[0] else ''
prefix = os.path.abspath(argv[1]) if len(argv) > 1 else ''
SHOTS = argv[2].split(',') if len(argv) > 2 and argv[2] else None  # which previews (default: all)
SAMPLES = int(argv[3]) if len(argv) > 3 else 160  # Cycles samples for the previews

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
coll = scene.collection
MM = 0.001

# ================================================================================================
# Geometry helpers (everything in mm)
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


RECEIVER = worn_steel('receiver_steel', (0.025, 0.025, 0.027), 0.52, 0.24, 1.65, 0.75, 1)
STEEL = worn_steel('dark_steel', (0.045, 0.045, 0.047), 0.38, 0.72, 1.25, 0.65, 2)
BARREL = worn_steel('barrel_steel', (0.045, 0.045, 0.047), 0.34, 0.84, 0.95, 0.5, 3)
MAG = worn_steel('magazine_steel', (0.024, 0.024, 0.026), 0.46, 0.34, 1.8, 0.7, 4)
POLY = polymer('polymer', (0.018, 0.018, 0.02), 0.68, 1.0, 0.7, 6)
GRIP = walnut('worn_walnut_grip', 7)
RUBBER = rubber('rubber')
WHITE = paint('marking_white', (0.75, 0.74, 0.7))
ENGRAVE = paint('engraving', (0.2, 0.2, 0.2))
RED = paint('marking_red', (0.55, 0.05, 0.03))

# ================================================================================================
# The gun
# ================================================================================================
root = empty('mp5_submachine_gun')
body = empty('body', root)
handle = empty('cocking_handle', root)
bolt = empty('bolt', root)
mag = empty('magazine', root)
trig = empty('trigger', root)
sel = empty('selector', root)
stock = empty('stock', root)

SIGHT_Z = 40.0  # the sight line, above the bore
TUBE_Z, TUBE_R = 20.0, 11.0  # the cocking lever tube, above the barrel

# ---- Receiver: one stamped sheet-steel tube, its top round, its sides flat -------------------
rec_sec = [(13, -24), (15, -22)] + arc(0, 18, 15, 0, 180, 18) + [(-15, -22), (-13, -24)]
receiver = prism('receiver', rec_sec, 'y', 0, 250, RECEIVER, body, bevel=0.6, segs=2)
# where it narrows into the cocking lever tube
loft('receiver_nose', [ring((0, 236, 18), (0, 1, 0), 15, 40, u=Vector((1, 0, 0)), v=Vector((0, 0, 1))),
                       ring((0, 252, TUBE_Z), (0, 1, 0), TUBE_R + 0.2, 40, u=Vector((1, 0, 0)), v=Vector((0, 0, 1)))],
     RECEIVER, body, bevel=0.4, segs=2, smooth=60)
tube = lathe('cocking_tube', [(0, TUBE_R), (140, TUBE_R)], 'y', (0, 250, TUBE_Z), RECEIVER, body, n=40, smooth=60)
# its slot (left, 45 degrees up), for the cocking handle
d, p = Vector((-1, 0, 1)).normalized(), Vector((1, 0, 1)).normalized()
slot = [(0 + d.x * r + p.x * s, TUBE_Z + d.z * r + p.z * s) for r, s in ((5, -2.8), (15, -2.8), (15, 2.8), (5, 2.8))]
cut(tube, prism('slot_cut', slot, 'y', 266, 386))
# the ejection port (right side): the bolt shows through it
cut(receiver, prism('port_cut', rounded_rect(46, 15, 2.5, 3, 203, 9.5), 'x', 9, 20))
# the stock's struts slide in a channel pressed into each side
for sx in (1, -1):
    cut(receiver, prism(f'channel_cut{sx}', [(sx * 13.6, 3), (sx * 17, 3), (sx * 17, 10.5), (sx * 13.6, 10.5)], 'y', -5, 140))
# the claw mount's recesses on top
for y in (56, 92, 182, 216):
    for sx in (-1, 1):
        cut(receiver, prism(f'claw_cut{y}{sx}', rounded_rect(4.2, 6, 1, 2, sx * 6.5, y), 'z', 29, 40))
# the end cap: the stock's housing at the back
prism('end_cap', [(14, -25), (16.5, -22)] + arc(0, 18.5, 16.5, 0, 180, 18) + [(-16.5, -22), (-14, -25)], 'y', -18, 0.5, RECEIVER, body, bevel=1.2, segs=3)
prism('stock_latch', rounded_rect(10, 8, 1.5, 2, 0, -6), 'z', -30, -24, STEEL, body, bevel=0.4)  # the stock's release lever, under the cap
# spot welds and rivets along the sides
for sx in (1, -1):
    for y, z in ((30, -14), (120, -14), (200, -14), (232, -6), (232, 12)):
        lathe(f'weld{y}{z}{sx}', [(0, 2.0), (0.35, 1.6), (0.6, 0.6)], (sx, 0, 0), (sx * 15, y, z), RECEIVER, body, n=16, smooth=80)

# ---- The bolt, seen through the port (it moves back and forward as the gun fires) ------------
bolt_body = lathe('bolt_carrier', [(0, 9.4), (82, 9.4)], 'y', (0, 150, 7), STEEL, bolt, n=36, smooth=60)
prism('bolt_extractor', rounded_rect(14, 3.2, 0.8, 2, 214, 12.5), 'x', 8, 10.2, STEEL, bolt)

# ---- Barrel, three lugs and the thread protector at the muzzle --------------------------------
barrel = lathe('barrel', [(236, 13), (252, 13), (252.5, 9.4), (380, 9.4), (384, 8.6), (436, 8.6), (436.5, 7.6), (438, 8.1),
                          (440, 7.7), (442, 8.1), (444, 7.7), (446, 8.1), (448, 7.7), (450, 8.1), (452, 7.9), (452.5, 7.2)],
               'y', (0, 0, 0), BARREL, body, n=40, smooth=50)
cut(barrel, lathe('bore_cut', [(0, 4.6), (40, 4.6)], 'y', (0, 420, 0), n=24))
for k, a in enumerate((0, 120, 240)):  # the lugs for a suppressor or flash hider
    lug = rot2([(-3, 8.0), (3, 8.0), (2.6, 11.2), (-2.6, 11.2)], a)
    prism(f'barrel_lug{k}', lug, 'y', 420, 430, BARREL, body, bevel=0.5, segs=2)

# ---- Front sight: a casting round the barrel and the tube's end, a hooded post on top ---------
prism('front_sight_base', [(383, -12), (405, -12), (406, -4), (405, 31), (400, 35.5), (388, 35.5), (383, 31)], 'x', -11.5, 11.5, STEEL, body, bevel=1.6, segs=3)
lathe('front_sight_hood', [(0, 8.4), (0, 10.9), (15, 10.9), (15, 8.4)], 'y', (0, 386, SIGHT_Z), STEEL, body, n=40, hollow=True, bevel=0.5, segs=2)
prism('front_sight_post', [(-1.1, 30), (1.1, 30), (0.8, SIGHT_Z), (-0.8, SIGHT_Z)], 'y', 391.5, 395, STEEL, body, bevel=0.15, segs=1)
lathe('front_sling_loop', [(0, 3.4), (0, 5.4), (2.4, 5.4), (2.4, 3.4)], 'x', (-11.5, 395, -3), STEEL, body, n=24, hollow=True)
lathe('tube_cap', [(0, 10.4), (6, 10.4), (6.5, 9.4)], 'y', (0, 388, TUBE_Z), STEEL, body, n=32)

# ---- Rear sight: a rotary drum with four apertures, in a bracket on the receiver --------------
prism('rear_sight_base', [(6, 30.5), (40, 30.5), (40, 33.5), (36, 35.5), (10, 35.5), (6, 33.5)], 'x', -10.5, 10.5, RECEIVER, body, bevel=1.0, segs=2)
for sx in (1, -1):
    prism(f'rear_sight_ear{sx}', [(13, 34), (33, 34), (33, 44), (29, 49.5), (17, 49.5), (13, 44)], 'x', sx * 7.9 - (2.2 if sx > 0 else 0), sx * 7.9 + (0 if sx > 0 else -2.2), RECEIVER, body, bevel=0.9, segs=2)
drum = lathe('rear_sight_drum', [(-7.6, 7.2), (-7.2, 8.2), (7.2, 8.2), (7.6, 7.2)], 'x', (0, 23, SIGHT_Z), STEEL, body, n=40)
cut(drum, lathe('aperture_a', [(-12, 2.4), (12, 2.4)], 'y', (0, 23, SIGHT_Z), n=24))  # the large (low-light) aperture, in line: the game sights through it
cut(drum, lathe('aperture_b', [(-12, 1.6), (12, 1.6)], 'z', (0, 23, SIGHT_Z), n=20))  # a larger one, turned up
for k in range(8):  # the drum's grip notches
    a = 22.5 + 45 * k
    ny, nz = math.cos(math.radians(a)), math.sin(math.radians(a))
    cut(drum, lathe(f'drum_notch{k}', [(-8, 0.8), (8, 0.8)], 'x', (0, 23 + 8.3 * ny, SIGHT_Z + 8.3 * nz), n=12))
lathe('rear_sight_screw', [(0, 2.4), (2.2, 2.4), (2.8, 1.8)], 'x', (7.7, 23, SIGHT_Z), STEEL, body, n=20)

# ---- Handguard (the slim one), round the barrel and under the tube, ribbed --------------------
hg_right = [(0, -20.5), (6, -19.8), (11.5, -17.5), (15.8, -13.8), (18.8, -8.8), (20.2, -3), (20.3, 3), (19.3, 8.5), (16.9, 13.2), (13.6, 16.4), (11.2, 17.8)]
inner = [(10.4, 15.6), (7.6, 11.8), (3.1, 9.5)]
hg_loop = hg_right + inner + mirror_x(inner) + mirror_x(hg_right)[:-1]


def hg_section(y, k):
    out = []
    for x, z in hg_loop:
        w = min(1, max(0, (13 - z) / 9))  # the lower part swells and dips; the top hugs the tube
        s = (1 + w * k) * (0.94 + 0.07 * min(1, max(0, (y - 255) / 110)) * w)
        out.append((x * s, y, 2 + (z - 2) * s if z < 13 else z))
    return out


stations = []
for y in [250, 251, 253, 256, 259, 262]:
    stations.append((y, 0.045 if y < 254 else 0.0))
ribs = [(268 + 11 * i) for i in range(9)]
for r in ribs:
    stations += [(r - 1.8, 0.0), (r - 1.0, -0.055), (r + 1.0, -0.055), (r + 1.8, 0.0)]
for y, k in ((366, 0.0), (370, 0.03), (373, 0.07), (377, 0.07), (379, 0.04), (380, 0.0)):
    stations.append((y, k))
stations.sort()
loft('handguard', [hg_section(y, k) for y, k in stations], POLY, body, bevel=0.5, segs=2, smooth=50)
lathe('handguard_pin', [(-16.8, 2.3), (16.8, 2.3)], 'x', (0, 243, -14), STEEL, body, n=20)

# ---- Magazine well (part of the receiver) and the magazine release ---------------------------
mw = prism('magwell', [(190, -23), (247, -23), (247, -58), (244.5, -61.5), (190, -61.5)], 'x', -16, 16, RECEIVER, body, bevel=0.9, segs=2)
cut(mw, prism('magwell_cut', rounded_rect(25, 41, 3, 3, 0, 218), 'z', -70, -26))
prism('mag_release', [(184, -42), (190, -42), (190, -60), (186, -67.5), (181.5, -66), (184, -58)], 'x', -5, 5, STEEL, body, bevel=0.6, segs=2)
lathe('mag_button', [(0, 3.6), (1.8, 3.6), (2.3, 3.0)], 'x', (16, 204, -40), STEEL, body, n=24)

# ---- Magazine: 30 rounds, curved, steel, its sides ribbed, a floorplate -----------------------
R_MAG, A0, L_MAG = 400.0, math.radians(2.0), 192.0
TOP = Vector((0, 218, -28))


def mag_frame(s):
    """The magazine's centre line at s mm down from its top: the point, and its forward normal."""
    a = A0 + s / R_MAG
    y = TOP.y + R_MAG * (math.cos(A0) - math.cos(a))
    z = TOP.z - R_MAG * (math.sin(a) - math.sin(A0))
    return Vector((0, y, z)), Vector((0, math.cos(a), math.sin(a)))


def mag_section(s, w, dd, r, along=0.0):
    c, nrm = mag_frame(s)
    return [c + Vector((x, 0, 0)) + nrm * (v + along) for x, v in rounded_rect(w, dd, r, 4)]


secs = []
for s in [0, 4, 10, 16] + list(range(24, int(L_MAG) + 1, 12)) + [L_MAG]:
    taper = 0.86 + 0.14 * min(1, s / 16)  # its top narrows to the feed lips
    secs.append(mag_section(s, 23 * taper, 35 * (0.95 + 0.05 * min(1, s / 16)), 3.5))
mag_body = loft('magazine_body', secs, MAG, mag, bevel=0.4, segs=2, smooth=50)
for sx in (1, -1):  # a pressed rib along each side
    rib = []
    for s in range(30, 184, 12):
        c, nrm = mag_frame(s)
        rib.append([c + Vector((sx * 11.3 + x, 0, 0)) + nrm * (v + 1.5) for x, v in rounded_rect(1.8, 9, 0.8, 2)])
    loft(f'magazine_rib{sx}', rib, MAG, mag, smooth=60)
floor = [mag_section(L_MAG - 1, 23.5, 36, 3.6, 0), mag_section(L_MAG + 1, 26, 41, 4, 1.2), mag_section(L_MAG + 6, 26, 41, 4, 1.2), mag_section(L_MAG + 7, 24, 39, 3.6, 1.2)]
loft('magazine_floorplate', floor, MAG, mag, bevel=0.5, segs=2, smooth=50)
# the top round, its bullet forward, just under the feed lips
c0, n0 = mag_frame(1.5)
round_c = c0 + Vector((0, 4, 3))
lathe('round_case', [(0, 4.9), (19, 4.9)], 'y', (0, round_c.y - 10, round_c.z), paint('brass', (0.62, 0.42, 0.16)), mag, n=24)
lathe('round_bullet', [(0, 4.5), (5, 4.4), (9, 3.4), (12, 1.6)], 'y', (0, round_c.y + 9, round_c.z), paint('copper', (0.55, 0.28, 0.14)), mag, n=24)

# ---- Trigger housing (the grip group): polymer, the pistol grip angled back -------------------
th = [(4, -23), (4, -31), (8, -40), (16, -46.5), (30, -49), (101, -49), (150, -49), (176, -47), (186, -41), (188, -31), (188, -23)]
housing = prism('trigger_housing', th, 'x', -15, 15, POLY, body, bevel=3.0, segs=4, smooth=35)
GRIP_TOP, RAKE = Vector((0, 66, -36)), math.radians(20)
g_ax = Vector((0, -math.sin(RAKE), -math.cos(RAKE)))   # down the grip
g_fw = Vector((0, math.cos(RAKE), -math.sin(RAKE)))    # its front


def grip_section(t, w, back, front, sq=0.55, n=40):
    c = GRIP_TOP + g_ax * t
    pts = []
    for k in range(n):
        th_ = 2 * math.pi * k / n
        cx, sy = math.cos(th_), math.sin(th_)
        ex = math.copysign(abs(cx) ** sq, cx)
        ey = math.copysign(abs(sy) ** sq, sy)
        pts.append(c + Vector((w / 2 * ex, 0, 0)) + g_fw * (ey * (front if sy > 0 else back)))
    return pts


gsecs = []
for t in [0, 10, 20] + [24 + 3 * i for i in range(24)] + [96, 100, 103, 105.5, 107]:
    u = t / 100
    w = 29.5 - 2.5 * u                                    # a little narrower lower down
    back = 23 + 4.5 * math.sin(math.pi * min(1, u * 1.1))  # the palm swell
    front = 22 - 2 * u
    if 26 <= t <= 96:                                       # three finger grooves
        front -= 2.6 * max(0, math.sin(math.pi * (t - 26) / (70 / 3))) ** 1.5
    if t > 100:                                             # round off the bottom
        f = 1 - ((t - 100) / 7.2) ** 2
        f = math.sqrt(max(f, 0.02))
        w, back, front = w * f, back * f, front * f
    gsecs.append(grip_section(t, w, back, front))
loft('pistol_grip', gsecs, GRIP, body, smooth=50)
guard = prism('trigger_guard', [(73, -47), (151, -47)] + arc(135, -57, 16, 0, -90, 8) + arc(87, -60, 14, -90, -180, 8)[:-1], 'x', -5.5, 5.5, POLY, body, bevel=1.6, segs=3)
cut(guard, prism('guard_cut', [(80, -46), (144, -46)] + arc(133, -55.5, 11, 0, -90, 8) + arc(89, -58.5, 9, -90, -180, 8)[:-1], 'x', -8, 8))
# The blade's toe bows toward the muzzle (+Y); the previous outline bowed rearward, making the
# trigger look back-to-front in profile.
prism('trigger_blade', [(103, -46), (110, -46), (109.5, -53), (107.5, -60), (103.5, -64.5), (100.5, -65), (102.5, -60), (104.5, -53)], 'x', -3.2, 3.2, STEEL, trig, bevel=0.6, segs=2, smooth=30)  # a 78 mm reach from the grip's back
for sx in (1, -1):  # the push pin through the housing's tail, and the stock's
    lathe(f'housing_pin{sx}', [(0, 3.1), (1.0, 3.1), (1.5, 2.4)], (sx, 0, 0), (sx * 15, 14, -31), STEEL, body, n=20)
    lathe(f'cap_pin{sx}', [(0, 3.0), (1.0, 3.0), (1.5, 2.3)], (sx, 0, 0), (sx * 16.5, -9, -12), STEEL, body, n=20)
# the selector (S-E-F), on the left; its spindle's end on the right
lathe('selector_hub', [(0, 6.2), (2.0, 6.2), (2.6, 5.2)], (-1, 0, 0), (-15, 58, -33), STEEL, sel, n=32)
sel_lever = [(58, -30.5), (58, -35.5), (38, -40), (34.5, -39.5), (33.5, -37.5), (36, -35.5)]
prism('selector_lever', sel_lever, 'x', -18.4, -16.6, STEEL, sel, bevel=0.5, segs=2)
lathe('selector_spindle', [(0, 4.2), (0.9, 4.2), (1.3, 3.4)], (1, 0, 0), (15, 58, -33), STEEL, body, n=24)
for letter, a, m in (('S', 150, WHITE), ('E', 205, RED), ('F', 240, RED)):
    t = math.radians(a)
    text(f'mark_{letter}', letter, 4.2, (-15.05, 58 + 11.5 * math.cos(t), -33 + 11.5 * math.sin(t)), 'left', m, body)

# ---- Markings, stamped on the magazine well's left side --------------------------------------
text('mark_model', 'MP5A3', 4.0, (-16.05, 218, -36.5), 'left', ENGRAVE, body)
text('mark_cal', 'Kal. 9mm x19', 3.0, (-16.05, 218, -43), 'left', ENGRAVE, body)
text('mark_serial', '62-138407', 2.6, (-16.05, 218, -49.5), 'left', ENGRAVE, body)

# ---- Cocking handle: forward, folded, in its slot (it moves back along the slot to cock) -------
h0 = Vector((0, 376, TUBE_Z))
lathe('handle_stem', [(6, 2.6), (19, 2.6), (20.5, 2.2)], tuple(d), tuple(h0), STEEL, handle, n=20)
knob = []
for t, (a, b) in ((19, (2.0, 1.4)), (20, (4.4, 2.8)), (24, (5.4, 3.3)), (31, (5.6, 3.4)), (35, (4.8, 3.0)), (37, (3.2, 2.2)), (37.6, (1.2, 0.9))):
    knob.append(ring(h0 + d * t, d, a, 24, rb=b, u=p, v=Vector((0, 1, 0))))
loft('handle_knob', knob, STEEL, handle, smooth=60)

# ---- Stock (A3): two struts in the receiver's channels, bent down to the butt plate ----------
for sx in (1, -1):
    path = [(sx * 15.3, 40, 6.8), (sx * 15.3, -138, 6.8), (sx * 15.1, -152, 5.2), (sx * 14.4, -163, 0.5), (sx * 13.6, -172, -6.5), (sx * 13.4, -178, -9.5)]
    secs = []
    for i, q in enumerate(path):
        q = Vector(q)
        nxt = Vector(path[min(i + 1, len(path) - 1)]) - Vector(path[max(i - 1, 0)])
        t = nxt.normalized()
        side = Vector((1, 0, 0))
        up = t.cross(side).normalized() * -1
        secs.append([q + side * x + up * z for x, z in rounded_rect(3.2, 6.6, 1.2, 3)])
    loft(f'stock_strut{sx}', secs, STEEL, stock, smooth=40)
prism('stock_yoke', [(-185, 16), (-178, 14), (-176, 2), (-176, -58), (-178, -72), (-185, -76)], 'x', -16.5, 16.5, STEEL, stock, bevel=2.0, segs=3)
bsecs = []
for z in [-100, -99, -97] + list(range(-94, 28, 4)) + [28, 30, 31]:
    u = (z + 35) / 66                      # -1 at the toe, +1 at the heel
    end = 1 - max(0, (abs(z + 35) - 62) / 4.2) ** 2
    end = math.sqrt(max(end, 0.03))
    back = -212 + 3.2 * (1 - u * u)          # concave
    front = -183.5
    yc, dd = (back + front) / 2, (front - back) * end
    bsecs.append([Vector((x, y, z)) for x, y in rounded_rect(44 * (0.6 + 0.4 * end), dd, min(6, dd / 2.1), 4, 0, yc)])
loft('butt_plate', bsecs, RUBBER, stock, smooth=45)
for z in range(-84, 20, 6):  # the pad's grooves, at the back
    cut(bpy.data.objects['butt_plate'], prism(f'butt_groove{z}', rounded_rect(2.6, 1.8, 0.7, 2, -212 + 3.2 * (1 - ((z + 35) / 66) ** 2), z), 'x', -17, 17))
lathe('rear_sling_loop', [(0, 3.4), (0, 5.4), (2.4, 5.4), (2.4, 3.4)], 'x', (-21.5, -196, -40), STEEL, stock, n=24, hollow=True)

# ================================================================================================
# Apply the cuts, then the bevels; shading
# ================================================================================================
dg = bpy.context.evaluated_depsgraph_get()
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

# Reload previews are separate actions so the tactical reload can keep the MP5's cocking handle
# forward, while the empty reload adds the manual cocking-handle pull after the fresh magazine seats.
def duplicate_tree(src, parent):
    dup = src.copy()
    if src.data:
        dup.data = src.data
    coll.objects.link(dup)
    dup.parent = parent
    dup.matrix_parent_inverse = src.matrix_parent_inverse.copy()
    dup.location = src.location.copy()
    dup.rotation_euler = src.rotation_euler.copy()
    dup.scale = src.scale.copy()
    for child in src.children:
        duplicate_tree(child, dup)
    return dup


def reload_action(obj, action_name, poses):
    action = bpy.data.actions.new(action_name)
    action.use_fake_user = True  # preserve both reload variants when a different one is active
    obj.animation_data_create()
    obj.animation_data.action = action
    for frame, location, scale in poses:
        obj.location = location
        obj.scale = scale
        obj.keyframe_insert(data_path='location', frame=frame, group=action_name)
        obj.keyframe_insert(data_path='scale', frame=frame, group=action_name)


new_mag = duplicate_tree(mag, root)
new_mag.name = 'magazine_reload_new'
new_mag.scale = (0, 0, 0)
new_mag['purpose'] = 'Fresh magazine used by the reload actions'
zero = (0.0, 0.0, 0.0)
one = (1.0, 1.0, 1.0)
reload_action(mag, 'Reload_Tactical_OldMagazine', [
    (1, zero, one), (8, zero, one), (13, (0.0, -0.012, -0.035), one),
    (19, (0.0, -0.025, -0.17), one), (54, (0.0, -0.025, -0.17), one),
])
reload_action(new_mag, 'Reload_Tactical_FreshMagazine', [
    (1, (0.0, -0.025, -0.17), zero), (18, (0.0, -0.025, -0.17), zero),
    (24, (0.0, -0.025, -0.17), one), (39, (0.0, -0.01, -0.04), one),
    (45, zero, one), (54, zero, one),
])
# Keep a second set of reload actions to make the empty reload independently playable.
reload_action(mag, 'Reload_Empty_OldMagazine', [
    (1, zero, one), (10, zero, one), (17, (0.0, -0.012, -0.035), one),
    (25, (0.0, -0.025, -0.17), one), (75, (0.0, -0.025, -0.17), one),
])
reload_action(new_mag, 'Reload_Empty_FreshMagazine', [
    (1, (0.0, -0.025, -0.17), zero), (24, (0.0, -0.025, -0.17), zero),
    (31, (0.0, -0.025, -0.17), one), (51, (0.0, -0.01, -0.04), one),
    (57, zero, one), (75, zero, one),
])
reload_action(handle, 'Reload_Empty_CockingHandle', [
    (1, zero, one), (55, zero, one), (61, (0.0, -0.048, 0.0), one),
    (66, (0.0, -0.048, 0.0), one), (70, zero, one), (75, zero, one),
])
reload_action(bolt, 'Reload_Empty_Bolt', [
    (1, zero, one), (55, zero, one), (61, (0.0, -0.045, 0.0), one),
    (66, (0.0, -0.045, 0.0), one), (70, zero, one), (75, zero, one),
])
scene.render.fps = 30
scene.frame_start, scene.frame_end = 1, 75
root['reload_actions'] = 'Reload_Tactical (frames 1-54); Reload_Empty (frames 1-75)'

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from field_wear import apply_wear
apply_wear()
# measure it
pts = [o.matrix_world @ Vector(c) for o in bpy.data.objects if o.type == 'MESH' for c in o.bound_box]
lo = Vector((min(q.x for q in pts), min(q.y for q in pts), min(q.z for q in pts)))
hi = Vector((max(q.x for q in pts), max(q.y for q in pts), max(q.z for q in pts)))
size = (hi - lo) / MM
print(f'SIZE length {size.y:.0f} mm, height {size.z:.0f} mm, width {size.x:.0f} mm; meshes {sum(o.type == "MESH" for o in bpy.data.objects)}')

if out_blend:
    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
    print('SAVED', out_blend)

# ================================================================================================
# Previews (the BR-7's and AWM's studio: the city light, a grey backdrop, one soft key)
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
    scene.render.resolution_x, scene.render.resolution_y = 1600, 900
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
    key = bpy.data.objects.new('Key', bpy.data.lights.new('Key', 'AREA'))
    key.data.energy = 60
    key.data.size = 0.8
    key.location = (0.9, -0.3, 0.9)
    key.rotation_euler = (Vector((0, 0.15, 0)) - key.location).to_track_quat('-Z', 'Y').to_euler()
    coll.objects.link(key)
    fill = bpy.data.objects.new('Fill', bpy.data.lights.new('Fill', 'AREA'))
    fill.data.energy = 12
    fill.data.size = 1.0
    fill.location = (-0.9, 0.4, 0.5)
    fill.rotation_euler = (Vector((0, 0.15, 0)) - fill.location).to_track_quat('-Z', 'Y').to_euler()
    coll.objects.link(fill)
    centre = (lo + hi) / 2
    cam = bpy.data.objects.new('Cam', bpy.data.cameras.new('Cam'))
    coll.objects.link(cam)
    scene.camera = cam

    def shot(name, at, look, lens):
        if SHOTS and name not in SHOTS:
            return
        cam.location = at
        cam.data.lens = lens
        cam.rotation_euler = (look - at).to_track_quat('-Z', 'Y').to_euler()
        scene.render.filepath = f'{prefix}_{name}.png'
        bpy.ops.render.render(write_still=True)
        print('RENDERED', scene.render.filepath)

    v = lambda x, y, z: Vector((x, y, z)) * MM
    shot('side', centre + Vector((1.5, 0, 0.0)), centre, 50)
    shot('left', centre + Vector((-1.5, 0, 0.0)), centre, 50)
    shot('hero', centre + Vector((-0.75, 0.62, 0.32)), centre, 50)
    shot('receiver', v(0, 150, 0) + Vector((0.36, -0.16, 0.14)), v(0, 150, -10), 55)
    shot('front', v(0, 400, 10) + Vector((-0.24, 0.2, 0.1)), v(0, 400, 10), 60)
    shot('sights', v(30, -150, 110), v(0, 200, 32), 50)
    shot('stock', v(0, -120, -30) + Vector((0.32, -0.22, 0.12)), v(0, -120, -30), 50)
