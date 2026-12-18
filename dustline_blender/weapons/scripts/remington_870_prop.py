# Run from the repository root (Blender 5.3):
#   /Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup \
#     -P dustline_blender/weapons/scripts/remington_870_prop.py -- \
#     dustline_blender/weapons/remington_870_field.blend dustline_blender/weapons/previews/remington_870_field
#
# Non-functional visual prop, rebuilt to follow the user's supplied walnut-stock 870 product photo.
# No internals or working action. Muzzle +Y, right +X, up +Z; geometry authored in millimetres.
import bpy, bmesh, math, os, sys
from mathutils import Vector

argv = sys.argv[sys.argv.index('--') + 1:]
out_blend = os.path.abspath(argv[0]) if argv else ''
prefix = os.path.abspath(argv[1]) if len(argv) > 1 else ''
MM = .001
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
coll = scene.collection

def mat(name, color, metallic=0, rough=.5):
    m=bpy.data.materials.new(name); m.diffuse_color=(*color,1); m.use_nodes=True
    bs=m.node_tree.nodes.get('Principled BSDF')
    bs.inputs['Base Color'].default_value=(*color,1); bs.inputs['Metallic'].default_value=metallic
    bs.inputs['Roughness'].default_value=rough
    return m

steel=mat('Satin blued steel',(.018,.022,.027),.72,.3)
steel_edge=mat('Blued steel highlights',(.032,.039,.045),.68,.28)
recess=mat('Deep receiver recess',(.006,.009,.012),.25,.4)
rubber=mat('Black recoil pad',(.012,.014,.016),0,.82)
brass=mat('Sight bead',(.54,.38,.16),.72,.25)
walnut=mat('Oiled walnut',(.11,.038,.012),0,.42)
walnut_glb=mat('Walnut · real-time export',(.16,.055,.018),0,.5)
# Restrained procedural grain, stretched along the stock and fore-end length.
n=walnut.node_tree.nodes; links=walnut.node_tree.links; bs=n.get('Principled BSDF')
tex=n.new('ShaderNodeTexNoise'); tex.inputs['Scale'].default_value=4.5; tex.inputs['Detail'].default_value=2.6
tex.inputs['Roughness'].default_value=.68
coord=n.new('ShaderNodeTexCoord'); mapping=n.new('ShaderNodeMapping'); mapping.inputs['Rotation'].default_value[2]=math.pi/2
mapping.inputs['Scale'].default_value=(5.0,.48,7.0)
links.new(coord.outputs['Generated'],mapping.inputs['Vector']); links.new(mapping.outputs['Vector'],tex.inputs['Vector'])
ramp=n.new('ShaderNodeValToRGB'); ramp.color_ramp.elements[0].position=.22; ramp.color_ramp.elements[0].color=(.045,.014,.004,1)
ramp.color_ramp.elements[1].position=.78; ramp.color_ramp.elements[1].color=(.15,.052,.016,1)
links.new(tex.outputs['Fac'],ramp.inputs['Fac']); links.new(ramp.outputs['Color'],bs.inputs['Base Color'])
bump=n.new('ShaderNodeBump'); bump.inputs['Strength'].default_value=.045; bump.inputs['Distance'].default_value=.00045
links.new(tex.outputs['Fac'],bump.inputs['Height']); links.new(bump.outputs['Normal'],bs.inputs['Normal'])

def finish(o,name,material,bevel=0):
    o.name=name
    if material: o.data.materials.append(material)
    if bevel:
        b=o.modifiers.new('Soft formed edges','BEVEL'); b.width=bevel*MM; b.segments=4
        o.modifiers.new('Weighted corner normals','WEIGHTED_NORMAL')
    return o

def cube(name,loc,size,material,bevel=0):
    bpy.ops.mesh.primitive_cube_add(size=1,location=tuple(c*MM for c in loc)); o=bpy.context.object
    o.dimensions=tuple(c*MM for c in size); bpy.ops.object.transform_apply(location=False,rotation=False,scale=True)
    return finish(o,name,material,bevel)

def cylinder(name,loc,radius,length,axis,material,vertices=48,bevel=0):
    bpy.ops.mesh.primitive_cylinder_add(vertices=vertices,radius=radius*MM,depth=length*MM,location=tuple(c*MM for c in loc))
    o=bpy.context.object
    if axis=='Y': o.rotation_euler[0]=math.pi/2
    if axis=='X': o.rotation_euler[1]=math.pi/2
    return finish(o,name,material,bevel)

def prism_yz(name,points,x0,x1,material,bevel=0):
    bm=bmesh.new(); A=[bm.verts.new((x0*MM,y*MM,z*MM)) for y,z in points]; B=[bm.verts.new((x1*MM,y*MM,z*MM)) for y,z in points]
    bm.faces.new(A); bm.faces.new(B[::-1])
    for i in range(len(points)):
        j=(i+1)%len(points); bm.faces.new((A[i],A[j],B[j],B[i]))
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o=bpy.data.objects.new(name,me); coll.objects.link(o)
    for p in me.polygons: p.use_smooth=True
    return finish(o,name,material,bevel)

def stock_loft(name,sections,material):
    # Rounded elliptical sections give the buttstock and pump their sculpted volume.
    bm=bmesh.new(); rings=[]; sides=32
    for y,cz,rx,rz in sections:
        ring=[]
        for i in range(sides):
            a=2*math.pi*i/sides
            ring.append(bm.verts.new((rx*math.cos(a)*MM,y*MM,(cz+rz*math.sin(a))*MM)))
        rings.append(ring)
    for a,b in zip(rings,rings[1:]):
        for i in range(sides):
            j=(i+1)%sides; bm.faces.new((a[i],a[j],b[j],b[i]))
    bm.faces.new(rings[0][::-1]); bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm,faces=bm.faces); me=bpy.data.meshes.new(name); bm.to_mesh(me); bm.free()
    o=bpy.data.objects.new(name,me); coll.objects.link(o); me.materials.append(material)
    for p in me.polygons: p.use_smooth=True
    return o

def tube_curve(name,points,x,material,radius=3.2):
    cu=bpy.data.curves.new(name,'CURVE'); cu.dimensions='3D'; cu.resolution_u=16; cu.bevel_depth=radius*MM; cu.bevel_resolution=4
    sp=cu.splines.new('POLY'); sp.points.add(len(points)-1)
    for p,(y,z) in zip(sp.points,points): p.co=(x*MM,y*MM,z*MM,1)
    sp.use_cyclic_u=True; o=bpy.data.objects.new(name,cu); coll.objects.link(o); cu.materials.append(material); return o

def label(name,value,size,loc,rot,material):
    cu=bpy.data.curves.new(name,'FONT'); cu.body=value; cu.size=size*MM; cu.extrude=.025*MM
    o=bpy.data.objects.new(name,cu); coll.objects.link(o); o.location=tuple(c*MM for c in loc); o.rotation_euler=rot; cu.materials.append(material); return o

# Walnut stock: full, sloping comb and a narrow wrist meeting the rear of the receiver.
stock_loft('Walnut shoulder stock',[
    (-414,-5,18,55),(-400,-3,25,62),(-365,1,29,63),(-325,3,30,58),
    (-280,1,28,53),(-235,-2,25,48),(-190,-4,22,44),(-145,-3,20,43),(-104,-1,18,42),(-70,0,17,38)
],walnut)
# Thin black recoil pad follows the butt silhouette.
stock_loft('Rubber recoil pad',[
    (-435,-5,17,51),(-431,-5,21,58),(-414,-5,20,57),(-410,-5,18,55)
],rubber)

# Receiver profile is smooth, compact and rounded, based on the side-view reference.
receiver_outline=[(-105,27),(-101,61),(-91,76),(-74,82),(52,82),(76,74),(88,62),(91,48),(86,32),(74,23),(15,22),(5,9),(-57,9),(-67,22)]
prism_yz('Rounded steel receiver',receiver_outline,-31,31,steel,5.5)
# Shallow exterior panels and nonfunctional port detailing on both sides.
for side in (-1,1):
    x=side*31.4
    cube('Receiver side plate',(x,-7,47),(1.4,87,40),steel_edge,5)
    cube('Port recess',(side*32.3,25,56),(1.2,46,19),recess,4)
    cube('Port inner face',(side*33.1,25,56),(1.1,36,11),steel,2.5)
    cube('Bolt face detail',(side*33.8,-28,53),(1.2,34,8),steel_edge,3)
# Compact stamped receiver markings.
label('Receiver marking right','REMINGTON',5.3,(34,-48,32),(math.pi/2,0,math.pi/2),steel_edge)
label('Receiver marking left','870 FIELDMASTER',4.7,(-34,-48,32),(math.pi/2,0,-math.pi/2),steel_edge)

# Long, slim barrel and a shorter parallel magazine tube beneath it.
cylinder('Blued barrel',(0,376,54),10.2,718,'Y',steel,64,1)
cylinder('Muzzle rim',(0,735,54),10.7,5,'Y',steel_edge,64,.6)
cylinder('Magazine tube',(0,232,26),9.2,428,'Y',steel,48,.8)
cylinder('Magazine tube cap',(0,448,26),10.4,8,'Y',steel_edge,48,.8)
# Low vent rib and spaced bridge bars, following the profile in the supplied image.
cube('Vent rib spine',(0,390,66.1),(5.4,650,2.4),steel_edge,.9)
for y in range(90,690,25):
    cube('Vent rib bridge',(0,y,66.3),(14,2.4,2.0),steel_edge,.7)
cylinder('Front bead foot',(0,713,67),2.6,4,'Z',steel_edge,24,.5)
cylinder('Front sight bead',(0,713,70.2),2.0,2.8,'Z',brass,24,.5)

# Walnut pump forend, kept cylindrical and rounded in cross-section with subtle longitudinal flutes.
stock_loft('Walnut pump fore-end',[(105,17,20,17),(114,17,27,22),(135,17,30,23),(275,17,30,23),(297,17,27,22),(305,17,20,17)],walnut)
for side in (-1,1):
    # Four subtle dark finger grooves, running along the fore-end rather than around it.
    for xoff in (-15,-5,5,15):
        cube('Fore-end finger groove',(side*28.5,204,17+xoff*.17),(1.2,132,2.0),steel_edge,0.55)
cube('Fore-end rear escutcheon',(0,111,17),(54,3,42),steel_edge,1.3)
cube('Fore-end front escutcheon',(0,299,17),(54,3,42),steel_edge,1.3)

# Simple fixed trigger silhouette and guard; no movable controls or action geometry.
guard=[(-50,16),(-49,-20),(-43,-45),(-30,-52),(-3,-52),(12,-43),(16,-20),(15,16)]
tube_curve('Trigger guard right',guard,24,steel_edge,3.0)
tube_curve('Trigger guard left',guard,-24,steel_edge,3.0)
cube('Trigger blade',(0,-24,-14),(4,5,25),steel_edge,2)
# Crossbolt safety is a shallow visual button only.
cylinder('Crossbolt safety button',(0,-55,46),5.2,4.5,'X',steel_edge,32,.8)
cylinder('Safety red indicator',(0,-55,46),1.3,4.8,'X',mat('Safety indicator red',(.35,.035,.02),.2,.35),24,.25)

# Clean product render setup: warm neutral studio and a soft floor shadow.
floor_mat=mat('Warm studio ground',(.16,.17,.18),.05,.82)
cube('Ground',(0,140,-77),(20000,20000,8),floor_mat,0)
def aim(obj,target): obj.rotation_euler=(Vector(target)-obj.location).to_track_quat('-Z','Y').to_euler()
def area(name,loc,power,color,size,target):
    bpy.ops.object.light_add(type='AREA',location=loc); o=bpy.context.object; o.name=name
    o.data.energy=power; o.data.color=color; o.data.shape='DISK'; o.data.size=size; o.data.use_shadow=True; aim(o,target)
    return o
area('Large warm key',(1.5,-.4,1.5),230,(1.0,.78,.56),1.5,(0,.15,.02))
area('Cool front fill',(-1.3,-.4,.65),150,(.63,.76,1.0),1.4,(0,.12,.02))
area('Long rim',(0,.8,1.1),280,(1.0,.88,.69),1.0,(0,.1,.02))
bpy.ops.object.camera_add(location=(1.72,-1.03,1.0)); cam=bpy.context.object; cam.name='Hero camera'
aim(cam,(0,.15,.025)); cam.data.lens=64; scene.camera=cam
scene.render.engine='CYCLES'; scene.cycles.samples=72; scene.cycles.use_denoising=True
scene.world=bpy.data.worlds.new('Studio world'); scene.world.use_nodes=True
scene.world.node_tree.nodes['Background'].inputs['Color'].default_value=(.105,.12,.14,1)
scene.world.node_tree.nodes['Background'].inputs['Strength'].default_value=.3
scene.view_settings.view_transform='AgX'; scene.view_settings.look='AgX - Medium High Contrast'; scene.view_settings.exposure=-.25
scene.render.resolution_x=1800; scene.render.resolution_y=1000; scene.render.resolution_percentage=100
scene.render.image_settings.file_format='PNG'; scene.render.film_transparent=False
if out_blend:
    os.makedirs(os.path.dirname(out_blend),exist_ok=True); bpy.ops.wm.save_as_mainfile(filepath=out_blend)
if prefix:
    os.makedirs(os.path.dirname(prefix),exist_ok=True)
    scene.render.filepath=prefix+'_hero.png'; bpy.ops.render.render(write_still=True)
    # Straight-on profiles show the stock, receiver and barrel proportions clearly.
    cam.location=(1.9,.15,.65); aim(cam,(0,.15,.02)); cam.data.lens=43
    scene.render.resolution_x=1800; scene.render.resolution_y=720
    scene.render.filepath=prefix+'_side.png'; bpy.ops.render.render(write_still=True)
    cam.location=(-1.9,.15,.65); aim(cam,(0,.15,.02))
    scene.render.filepath=prefix+'_left.png'; bpy.ops.render.render(write_still=True)
    # Export only the prop meshes, retaining Blender-authored materials.
    bpy.ops.object.select_all(action='DESELECT')
    for o in scene.objects:
        if o.type in {'MESH','CURVE','FONT'} and o.name!='Ground': o.select_set(True)
    if prefix.endswith('_field'):
        # glTF has no procedural-node equivalent; use a warm PBR base color for its walnut meshes.
        for o in scene.objects:
            if o.name in {'Walnut shoulder stock','Walnut pump fore-end'}:
                o.data.materials.clear(); o.data.materials.append(walnut_glb)
        glb=prefix.replace('/previews/','/glb/')+'.glb'; os.makedirs(os.path.dirname(glb),exist_ok=True)
        bpy.ops.export_scene.gltf(filepath=glb,export_format='GLB',use_selection=True)
