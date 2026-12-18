# Import the game's M67 model into Blender and save a .blend plus a preview render.
# Run from the repository root:
#   blender -b --factory-startup -P dustline_blender/grenades/scripts/import_m67.py -- \
#     dustline_blender/grenades/glb/m67_grenade.glb \
#     dustline_blender/grenades/m67_grenade.blend \
#     dustline_blender/grenades/previews/m67_grenade.png
import bpy
import os
import sys
from mathutils import Vector

glb, blend, preview = sys.argv[sys.argv.index('--') + 1:][:3]
glb, blend, preview = map(os.path.abspath, (glb, blend, preview))
os.makedirs(os.path.dirname(blend), exist_ok=True)
os.makedirs(os.path.dirname(preview), exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=glb)
scene = bpy.context.scene

def add_paint_wear(material, roughness, dark, light, bump_strength):
    material.use_nodes = True
    nodes = material.node_tree.nodes
    links = material.node_tree.links
    bsdf = next(node for node in nodes if node.type == 'BSDF_PRINCIPLED')
    coords = nodes.new('ShaderNodeTexCoord')
    coords.location = (-700, 0)
    broad = nodes.new('ShaderNodeTexNoise')
    broad.location = (-500, 140)
    broad.inputs['Scale'].default_value = 72
    broad.inputs['Detail'].default_value = 5
    broad.inputs['Roughness'].default_value = 0.7
    links.new(coords.outputs['Object'], broad.inputs['Vector'])

    color = nodes.new('ShaderNodeValToRGB')
    color.location = (-260, 180)
    color.color_ramp.elements[0].position = 0.24
    color.color_ramp.elements[0].color = (*dark, 1)
    color.color_ramp.elements[1].position = 0.78
    color.color_ramp.elements[1].color = (*light, 1)
    links.new(broad.outputs['Fac'], color.inputs['Fac'])
    mix = nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.location = (0, 160)
    mix.inputs[0].default_value = 0.24
    mix.inputs[6].default_value = bsdf.inputs['Base Color'].default_value
    links.new(color.outputs['Color'], mix.inputs[7])
    links.new(mix.outputs[2], bsdf.inputs['Base Color'])

    fine = nodes.new('ShaderNodeTexNoise')
    fine.location = (-280, -120)
    fine.inputs['Scale'].default_value = 420
    fine.inputs['Detail'].default_value = 2
    links.new(coords.outputs['Object'], fine.inputs['Vector'])
    rough = nodes.new('ShaderNodeMapRange')
    rough.location = (-40, -100)
    rough.inputs['From Min'].default_value = 0.2
    rough.inputs['From Max'].default_value = 0.8
    rough.inputs['To Min'].default_value = max(0.25, roughness - 0.14)
    rough.inputs['To Max'].default_value = min(0.95, roughness + 0.16)
    links.new(fine.outputs['Fac'], rough.inputs['Value'])
    links.new(rough.outputs['Result'], bsdf.inputs['Roughness'])

    bump = nodes.new('ShaderNodeBump')
    bump.location = (0, -300)
    bump.inputs['Strength'].default_value = bump_strength
    bump.inputs['Distance'].default_value = 0.00012
    links.new(fine.outputs['Fac'], bump.inputs['Height'])
    links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

paint = bpy.data.materials.get('M67 olive paint')
if paint:
    add_paint_wear(paint, 0.68, (0.035, 0.043, 0.022), (0.08, 0.092, 0.055), 0.18)
band = bpy.data.materials.get('M67 yellow marking paint')
if band:
    add_paint_wear(band, 0.66, (0.27, 0.18, 0.035), (0.52, 0.36, 0.09), 0.1)

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'weapons', 'scripts')))
from field_wear import apply_wear
apply_wear()
scene.render.engine = 'CYCLES'
scene.cycles.samples = 96
scene.cycles.use_denoising = True
scene.render.resolution_x = 1200
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.view_settings.view_transform = 'AgX'
scene.view_settings.look = 'AgX - Medium High Contrast'

# Center the imported grenade and set up a simple product preview.
meshes = [obj for obj in scene.objects if obj.type == 'MESH']
points = [obj.matrix_world @ Vector(corner) for obj in meshes for corner in obj.bound_box]
lo = Vector(tuple(min(point[i] for point in points) for i in range(3)))
hi = Vector(tuple(max(point[i] for point in points) for i in range(3)))
centre = (lo + hi) * 0.5
extent = max(hi - lo)

world = bpy.data.worlds.new('M67 Preview World')
world.use_nodes = True
world.node_tree.nodes['Background'].inputs['Color'].default_value = (0.18, 0.19, 0.2, 1)
world.node_tree.nodes['Background'].inputs['Strength'].default_value = 0.25
scene.world = world

light_data = bpy.data.lights.new('Large softbox', 'AREA')
light_data.energy = 2.0
light_data.shape = 'DISK'
light_data.size = extent * 1.8
light = bpy.data.objects.new('Large softbox', light_data)
scene.collection.objects.link(light)
light.location = centre + Vector((0.16, -0.22, 0.19))
light.rotation_euler = (centre - light.location).to_track_quat('-Z', 'Y').to_euler()

fill_data = bpy.data.lights.new('Fill', 'AREA')
fill_data.energy = 0.7
fill_data.size = extent
fill = bpy.data.objects.new('Fill', fill_data)
scene.collection.objects.link(fill)
fill.location = centre + Vector((-0.15, -0.08, 0.05))
fill.rotation_euler = (centre - fill.location).to_track_quat('-Z', 'Y').to_euler()

camera_data = bpy.data.cameras.new('M67 Preview Camera')
camera = bpy.data.objects.new('M67 Preview Camera', camera_data)
scene.collection.objects.link(camera)
scene.camera = camera
camera.location = centre + Vector((extent * 2.4, -extent * 3.4, extent * 2.1))
camera.rotation_euler = (centre - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera_data.type = 'ORTHO'
camera_data.ortho_scale = extent * 1.55

scene.render.filepath = preview
bpy.ops.render.render(write_still=True)
bpy.ops.wm.save_as_mainfile(filepath=blend, compress=True)
print('SAVED', blend)
print('RENDERED', preview)
