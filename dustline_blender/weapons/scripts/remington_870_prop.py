# Run from the repository root (Blender 5.3):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
#     -P dustline_blender/weapons/scripts/remington_870_prop.py -- \
#     dustline_blender/weapons/remington_870_field.blend dustline_blender/weapons/previews/remington_870_field
#
# A non-functional Dustline game prop inspired by the Remington 870 Fieldmaster silhouette.
# This is a visual model only: no internals, moving parts, dimensions for fabrication, or firing
# mechanism. Muzzle +Y, right +X, up +Z; scene units are metres, authored in millimetres.
import bpy, bmesh, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out_blend = os.path.abspath(argv[0]) if argv else ''
prefix = os.path.abspath(argv[1]) if len(argv) > 1 else ''
MM = 0.001
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
coll = scene.collection

def material(name, color, metallic=0.0, roughness=0.5):
    m = bpy.data.materials.new(name)
    m.diffuse_color = (*color, 1)
    m.use_nodes = True
    bs = m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value = (*color, 1)
    bs.inputs['Metallic'].default_value = metallic
    bs.inputs['Roughness'].default_value = roughness
    return m

steel = material('Parkerized charcoal steel', (0.055, 0.067, 0.075), .78, .3)
steel_edge = material('Worn steel edges', (.14, .16, .17), .72, .26)
polymer = material('Matte black polymer', (.025, .03, .032), .03, .68)
rubber = material('Butt pad rubber', (.012, .015, .016), 0, .88)
marking = material('Engraving', (.38, .39, .36), .5, .42)
dark = material('Recess shadow', (.008, .01, .011), .25, .48)

def finish(obj, name, mat, bevel=0):
    obj.name = name
    if mat: obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new('Soft manufactured edges', 'BEVEL')
        mod.width = bevel * MM
        mod.segments = 3
        obj.modifiers.new('Weighted corner normals', 'WEIGHTED_NORMAL')
    return obj

def cube(name, loc, scale, mat, bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=tuple(v*MM for v in loc))
    o=bpy.context.object; o.dimensions=tuple(v*MM for v in scale)
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    return finish(o,name,mat,bevel)

def cylinder(name, loc, radius, depth, axis, mat, vertices=48, bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices, radius=radius*MM, depth=depth*MM,
        location=tuple(v*MM for v in loc))
    o=bpy.context.object
    if axis == 'Y': o.rotation_euler[0]=math.pi/2
    elif axis == 'X': o.rotation_euler[1]=math.pi/2
    return finish(o,name,mat,bevel)

def prism_yz(name, points, x0, x1, mat, bevel=0):
    bm=bmesh.new()
    A=[bm.verts.new((x0*MM,y*MM,z*MM)) for y,z in points]
    B=[bm.verts.new((x1*MM,y*MM,z*MM)) for y,z in points]
    bm.faces.new(A); bm.faces.new(B[::-1])
    for i in range(len(points)):
        j=(i+1)%len(points); bm.faces.new((A[i],A[j],B[j],B[i]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o=bpy.data.objects.new(name,me); coll.objects.link(o)
    return finish(o,name,mat,bevel)

def text(name, body, size, loc, rot, mat):
    cu=bpy.data.curves.new(name,'FONT'); cu.body=body; cu.size=size*MM; cu.extrude=.08*MM
    o=bpy.data.objects.new(name,cu); coll.objects.link(o); o.location=tuple(v*MM for v in loc)
    o.rotation_euler=rot; o.data.materials.append(mat); return o

# The stock is a single sculpted synthetic silhouette with a subtle comb and recoil pad.
prism_yz('Synthetic stock', [(-135,22),(-155,52),(-225,67),(-300,56),(-355,34),(-370,5),(-346,-15),(-265,-24),(-190,-15)], -23,23, polymer, 7)
prism_yz('Rubber recoil pad', [(-370,5),(-357,34),(-347,36),(-350,3),(-329,-13),(-343,-17)], -24,24, rubber, 2)
# Receiver: clean outside surfaces only; the shallow side panel is a visual recess, not an opening.
cube('Receiver', (0,-3,25), (68,184,68), steel, 8)
cube('Receiver side field right', (34.3,-4,30), (1.4,78,33), steel_edge, 2)
cube('Ejection-port shadow right', (35.2,17,34), (1.6,49,22), dark, 2)
cube('Ejection-port blank panel right', (36.2,17,34), (1.2,42,16), steel, 2)
cube('Receiver side field left', (-34.3,-4,30), (1.4,78,33), steel_edge, 2)
cube('Ejection-port shadow left', (-35.2,17,34), (1.6,49,22), dark, 2)
cube('Ejection-port blank panel left', (-36.2,17,34), (1.2,42,16), steel, 2)
# Smooth exterior tubes with capped ends; these are solid visual forms, not hollow or functional.
cylinder('Barrel', (0,260,50), 11, 520, 'Y', steel, bevel=1.2)
cylinder('Muzzle collar', (0,516,50), 13, 8, 'Y', steel_edge, bevel=1)
cylinder('Magazine-tube visual form', (0,231,20), 11, 452, 'Y', steel, bevel=1)
cylinder('Tube cap', (0,458,20), 12, 8, 'Y', steel_edge, bevel=1)
# Pump fore-end and raised grip ribs, with no slide animation or exposed action bars.
cube('Pump fore-end', (0,142,8), (57,142,48), polymer, 10)
for y in range(90,197,12):
    cube('Fore-end grip rib', (0,y,8), (59,4,50), steel_edge, 1.4)
# Receiver underside, trigger guard and a simple non-moving trigger silhouette.
cube('Trigger housing', (0,-38,-22), (54,96,23), polymer, 6)
cube('Trigger guard front', (0,-69,-38), (5,4,27), steel_edge, 2)
cube('Trigger guard bottom', (0,-43,-52), (5,48,4), steel_edge, 2)
cube('Trigger guard rear', (0,-17,-38), (5,4,27), steel_edge, 2)
cube('Trigger', (0,-52,-34), (4,5,16), steel_edge, 2)
# Simple bead and low-profile rear notch identify the sight line without functioning internals.
cylinder('Front bead base', (0,505,65), 4, 18, 'Z', steel_edge, vertices=24, bevel=1)
cylinder('Front bead', (0,505,76), 2.3, 5, 'Z', marking, vertices=20, bevel=.8)
cube('Rear sight base', (0,48,88), (29,29,8), steel, 3)
cube('Rear sight wings', (-10,48,99), (5,17,15), steel_edge, 2)
cube('Rear sight wings', (10,48,99), (5,17,15), steel_edge, 2)
# Small stamped labels on the visible receiver side.
text('Receiver stamp right','REMINGTON 870',7,(36.9,-27,34),(math.pi/2,0,math.pi/2),marking)
text('Receiver stamp left','870 FIELD',7,(-36.9,-27,34),(math.pi/2,0,-math.pi/2),marking)

# Presentation scene: warm key, cool fill, neutral floor, camera hero angle.
floor_mat=material('Studio floor',(0.045,.052,.058),.1,.82)
cube('Studio floor',(0,95,-85),(3000,3000,8),floor_mat,0)
def aim(obj, point): obj.rotation_euler=(Vector(point)-obj.location).to_track_quat('-Z','Y').to_euler()
bpy.ops.object.camera_add(location=(1.15,-1.08,.72))
cam=bpy.context.object; cam.name='Hero camera'; aim(cam,(0,.08,.04)); cam.data.lens=53; scene.camera=cam
def area(name, loc, energy, color, size, point):
    bpy.ops.object.light_add(type='AREA', location=loc); o=bpy.context.object; o.name=name
    o.data.energy=energy; o.data.color=color; o.data.shape='DISK'; o.data.size=size; aim(o,point)
area('Warm key',(.6,-.4,1.0),180,(1.0,.78,.56),.8,(0,.08,.02))
area('Cool fill',(-.8,-.25,.25),130,(.52,.68,1.0),.7,(0,.08,.02))
area('Edge strip',(.1,.8,.65),210,(1.0,.88,.68),.55,(0,.02,.02))
scene.render.engine='CYCLES'; scene.cycles.samples=48
scene.world=bpy.data.worlds.new('Dark studio world')
scene.world.color=(.055,.06,.065)
scene.world.use_nodes=True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.055,.06,.065,1)
scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.22
scene.view_settings.view_transform='AgX'
scene.view_settings.look='AgX - Medium High Contrast'
scene.view_settings.exposure=-1.7
scene.render.resolution_x=1600; scene.render.resolution_y=900; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'; scene.render.film_transparent=False
scene.camera.data.dof.use_dof=False
if out_blend:
    os.makedirs(os.path.dirname(out_blend),exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=out_blend)
if prefix:
    os.makedirs(os.path.dirname(prefix),exist_ok=True)
    scene.render.filepath=prefix+'_hero.png'; bpy.ops.render.render(write_still=True)
    # Also render clean side and opposite-side inspection views.
    cam.location=(1.8,-1.8,.18); aim(cam,(0,.05,.02)); scene.render.resolution_x=1600; scene.render.resolution_y=700
    scene.render.filepath=prefix+'_side.png'; bpy.ops.render.render(write_still=True)
    cam.location=(-1.8,-1.8,.18); aim(cam,(0,.05,.02)); scene.render.filepath=prefix+'_left.png'; bpy.ops.render.render(write_still=True)
    # Export an editable hierarchy of separate visible objects for the local viewer.
    scene.render.filepath='//'
    bpy.ops.object.select_all(action='DESELECT')
    for o in scene.objects:
        if o.type=='MESH' and o.name!='Studio floor': o.select_set(True)
    if prefix.endswith('_field'):
        glb=prefix.replace('/previews/','/glb/')+'.glb'
        os.makedirs(os.path.dirname(glb),exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True)
