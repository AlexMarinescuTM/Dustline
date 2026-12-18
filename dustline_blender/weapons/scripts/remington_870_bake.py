"""Bake the 870's Cycles field-wear materials to a glTF PBR texture set."""
import os
import numpy as np
import bpy


def export_worn_glb(out_glb, size=1024, samples=16):
    scene = bpy.context.scene
    meshes = [o for o in bpy.data.objects if o.type == 'MESH']
    if not meshes:
        raise RuntimeError('No Remington 870 meshes to bake')

    # One packed UV atlas keeps the worn details visible on the entire model in the viewer.
    for o in meshes:
        while o.data.uv_layers:
            o.data.uv_layers.remove(o.data.uv_layers[0])
        o.data.uv_layers.new(name='UVMap')
    bpy.ops.object.select_all(action='DESELECT')
    for o in meshes:
        o.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=0.96, island_margin=0.0, area_weight=0.0,
                             correct_aspect=True, scale_to_bounds=False)
    bpy.ops.uv.pack_islands(rotate=True, margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')
    for o in meshes:
        o.data.shade_smooth()
        o.data.set_sharp_from_angle(angle=0.610865)  # 35 degrees

    mats = sorted({slot.material for o in meshes for slot in o.material_slots if slot.material}, key=lambda m: m.name)
    if not mats:
        raise RuntimeError('No materials to bake')
    scene.render.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.bake.margin = 8
    scene.render.bake.margin_type = 'EXTEND'
    scene.render.bake.use_clear = True

    def new_image(name, colour):
        image = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
        image.colorspace_settings.name = 'sRGB' if colour else 'Non-Color'
        return image

    def set_target(image):
        for material in mats:
            nt = material.node_tree
            node = nt.nodes.get('bake_target') or nt.nodes.new('ShaderNodeTexImage')
            node.name = 'bake_target'
            node.image = image
            for other in nt.nodes:
                other.select = False
            node.select = True
            nt.nodes.active = node

    def principled(material):
        return next(n for n in material.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')

    def output(material):
        return next(n for n in material.node_tree.nodes if n.type == 'OUTPUT_MATERIAL' and n.is_active_output)

    def bake_input(image, socket):
        set_target(image)
        saved = []
        for material in mats:
            nt = material.node_tree
            bsdf, out = principled(material), output(material)
            surface = out.inputs['Surface'].links[0].from_socket
            saved.append((nt, out, surface))
            emit = nt.nodes.new('ShaderNodeEmission')
            emit.name = 'bake_emit'
            src = bsdf.inputs[socket]
            if src.links:
                nt.links.new(src.links[0].from_socket, emit.inputs['Color'])
            else:
                value = src.default_value
                emit.inputs['Color'].default_value = tuple(value)[:3] + (1,) if hasattr(value, '__len__') else (value, value, value, 1)
            nt.links.new(emit.outputs['Emission'], out.inputs['Surface'])
        bpy.ops.object.bake(type='EMIT')
        for nt, out, surface in saved:
            nt.links.new(surface, out.inputs['Surface'])
            nt.nodes.remove(nt.nodes['bake_emit'])

    colour = new_image('870_worn_basecolor', True)
    roughness = new_image('870_worn_roughness', False)
    metalness = new_image('870_worn_metalness', False)
    normal = new_image('870_worn_normal', False)
    bake_input(colour, 'Base Color')
    bake_input(roughness, 'Roughness')
    bake_input(metalness, 'Metallic')
    set_target(normal)
    scene.cycles.samples = max(1, samples // 2)
    scene.render.bake.normal_space = 'TANGENT'
    bpy.ops.object.bake(type='NORMAL')

    pixels = lambda image: np.asarray(image.pixels[:], dtype=np.float32).reshape(size, size, 4)
    orm = np.ones((size, size, 4), dtype=np.float32)
    orm[..., 1] = pixels(roughness)[..., 0]
    orm[..., 2] = pixels(metalness)[..., 0]
    rm = bpy.data.images.new('870_worn_roughness_metalness', size, size, alpha=False)
    rm.colorspace_settings.name = 'Non-Color'
    rm.pixels.foreach_set(orm.ravel())
    for image in (colour, rm, normal):
        image.pack()

    baked = bpy.data.materials.new('870_worn_baked')
    baked.use_nodes = True
    nt = baked.node_tree
    nt.nodes.clear()
    out = nt.nodes.new('ShaderNodeOutputMaterial')
    bsdf = nt.nodes.new('ShaderNodeBsdfPrincipled')
    nt.links.new(bsdf.outputs['BSDF'], out.inputs['Surface'])
    base = nt.nodes.new('ShaderNodeTexImage'); base.image = colour
    nt.links.new(base.outputs['Color'], bsdf.inputs['Base Color'])
    orm_node = nt.nodes.new('ShaderNodeTexImage'); orm_node.image = rm
    sep = nt.nodes.new('ShaderNodeSeparateColor'); nt.links.new(orm_node.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    normal_node = nt.nodes.new('ShaderNodeTexImage'); normal_node.image = normal
    normal_map = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(normal_node.outputs['Color'], normal_map.inputs['Color'])
    nt.links.new(normal_map.outputs['Normal'], bsdf.inputs['Normal'])
    for o in meshes:
        o.data.materials.clear()
        o.data.materials.append(baked)

    bpy.ops.object.select_all(action='DESELECT')
    for o in bpy.data.objects:
        if o.type in ('MESH', 'EMPTY'):
            o.select_set(True)
    os.makedirs(os.path.dirname(os.path.abspath(out_glb)), exist_ok=True)
    bpy.ops.export_scene.gltf(filepath=os.path.abspath(out_glb), export_format='GLB', use_selection=True,
                              export_apply=False, export_texcoords=True, export_normals=True,
                              export_materials='EXPORT', export_image_format='AUTO',
                              export_animations=False, export_extras=True, export_cameras=False, export_lights=False)
    print('EXPORTED WORN', out_glb, os.path.getsize(out_glb))
