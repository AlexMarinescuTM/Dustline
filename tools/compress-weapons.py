"""Generate GPU-ready copies of the Blender GLBs. Requires dwebp and basisu 1.16.3 on PATH."""
import hashlib
import json
from pathlib import Path
import struct
import subprocess
import tempfile

MODELS = Path(__file__).resolve().parents[1] / 'src/game/models'


def compress(file, tmp):
    raw = file.read_bytes()
    end = 20 + struct.unpack_from('<I', raw, 12)[0]
    doc = json.loads(raw[20:end])
    doc['asset'].setdefault('extras', {})['sourceSha256'] = hashlib.sha256(raw).hexdigest()
    data = raw[end + 8:]
    images = {image['bufferView']: image for image in doc['images']}
    packed = bytearray()
    for i, view in enumerate(doc['bufferViews']):
        offset = view.get('byteOffset', 0)
        block = data[offset:offset + view['byteLength']]
        if i in images:
            image = images[i]
            assert image['mimeType'] == 'image/webp'
            (tmp / 'src.webp').write_bytes(block)
            subprocess.run(['dwebp', '-quiet', 'src.webp', '-o', 'src.png'], cwd=tmp, check=True)
            # Only the base colour is sRGB. Preserve linear roughness, metalness and normals.
            flags = [] if 'basecolor' in image['name'] else ['-linear']
            subprocess.run(['basisu', '-ktx2', '-uastc', '-uastc_rdo_l', '1.0', '-mipmap',
                            '-no_alpha', *flags, 'src.png'], cwd=tmp, check=True)
            block = (tmp / 'src.ktx2').read_bytes()
            image['mimeType'] = 'image/ktx2'
        view.update(byteOffset=len(packed), byteLength=len(block))
        packed.extend(block)
        packed.extend(bytes(-len(packed) % 4))
    for texture in doc['textures']:
        ext = texture['extensions']
        ext['KHR_texture_basisu'] = ext.pop('EXT_texture_webp')
    for key in ('extensionsUsed', 'extensionsRequired'):
        doc[key] = ['KHR_texture_basisu' if x == 'EXT_texture_webp' else x for x in doc[key]]
    doc['buffers'][0]['byteLength'] = len(packed)
    meta = json.dumps(doc, separators=(',', ':')).encode()
    meta += b' ' * (-len(meta) % 4)
    header = struct.pack('<4sIII4s', b'glTF', 2, 28 + len(meta) + len(packed), len(meta), b'JSON')
    (MODELS / 'gpu' / file.name).write_bytes(header + meta + struct.pack('<I4s', len(packed), b'BIN\0') + packed)


if __name__ == '__main__':
    (MODELS / 'gpu').mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory() as temp:
        for path in sorted(MODELS.glob('*.glb')):
            compress(path, Path(temp))
