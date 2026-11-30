"""Build the anatomy packs used by the 3D lab (docs/pump3d.html).

Source: BodyParts3D 4.0 (c) The Database Center for Life Science, CC BY 4.0,
as packaged for the browser by github.com/ashemag/human-atlas (public/models).

    python3 tools/build_anatomy.py /path/to/human-atlas/public/models

Writes docs/assets/anatomy/{light,detail}.{json,bin}.
  light   chest, heart, great vessels, skeleton of the trunk, skin, generated lungs
  detail  chest wall and abdominal muscles, intervertebral disks, finer vessels

BodyParts3D has no lung tissue, so the lungs are generated: they fill the space inside the
real rib cage that is above the real diaphragm and outside the real mediastinum. They are
marked generated in the manifest and in the credits.

Binary layout per part (little endian, each block padded to 4 bytes):
  positions  int16 x3, mapped to the part's bounding box
  normals    int8  x3
  indices    uint16 (uint32 if the part has more than 65535 vertices)
"""
import json
import re
import sys
from pathlib import Path

import fast_simplification
import numpy as np
import trimesh
from scipy import ndimage
from scipy.spatial import Delaunay
from skimage import measure

SRC = Path(sys.argv[1] if len(sys.argv) > 1 else '/home/claude/ashemag/human-atlas/public/models')
OUT = Path(__file__).resolve().parent.parent / 'docs' / 'assets' / 'anatomy'
OUT.mkdir(parents=True, exist_ok=True)

atlas = json.loads((SRC / 'atlas.json').read_text())
chunks = [np.fromfile(SRC / Path(c['url']).name, dtype=np.uint8) for c in atlas['chunks']]
BY_ID = {p['id']: p for p in atlas['parts']}


def load(pid):
    p = BY_ID[pid]
    buf = chunks[p['chunk']]
    pos = np.frombuffer(buf, np.float32, p['vertexCount'] * 3, p['positions']).reshape(-1, 3).astype(np.float64)
    idx = np.frombuffer(buf, np.uint32, p['indexCount'], p['indices']).reshape(-1, 3).astype(np.int64)
    return pos, idx


def merge(pids):
    ps, fs, off = [], [], 0
    for pid in pids:
        p, f = load(pid)
        ps.append(p)
        fs.append(f + off)
        off += len(p)
    return np.vstack(ps), np.vstack(fs)


def find(pattern, system=None, exclude=None):
    rx = re.compile(pattern, re.I)
    ex = re.compile(exclude, re.I) if exclude else None
    return [p['id'] for p in atlas['parts']
            if rx.search(p['name']) and (system is None or p['system'] in system) and not (ex and ex.search(p['name']))]


# ------------------------------------------------------------------ selection
# (key, display name, group, part ids). Groups set colour and which layer toggle the part belongs to.
HEART_EX = 'third|fourth|lateral ventricle|interventricular foramen'
L = []


def add(key, name, group, ids, info=''):
    ids = [i for i in ids if i in BY_ID]
    if not ids:
        raise SystemExit(f'no parts for {key}')
    L.append({'key': key, 'name': name, 'group': group, 'ids': ids, 'info': info})


one = lambda name, **kw: find(f'^{re.escape(name)}$', **kw)

add('skin', 'Skin', 'skin', ['FJ2810'])
# heart
add('wall_ra', 'Wall of right atrium', 'atrium', one('Wall of right atrium'), 'Kept with CardiaNova: the right inflow cuff is sewn to it.')
add('wall_la', 'Wall of left atrium', 'atrium', one('Wall of left atrium'), 'Kept with CardiaNova: the left inflow cuff is sewn to it.')
add('wall_v', 'Wall of ventricles', 'ventricle', one('Wall of ventricle'), 'Removed when CardiaNova is implanted. The device takes over both pumping chambers.')
add('cav_lv', 'Cavity of left ventricle', 'cavity', one('Cavity of left ventricle'))
add('cav_rv', 'Cavity of right ventricle', 'cavity', one('Cavity of right ventricle'))
add('cav_la', 'Cavity of left atrium', 'cavity', one('Cavity of left atrium'))
add('cav_ra', 'Cavity of right atrium', 'cavity', one('Cavity of right atrium'))
add('v_mitral', 'Mitral valve', 'valve', find('leaflet of mitral valve'), 'Removed with the ventricles.')
add('v_tricuspid', 'Tricuspid valve', 'valve', find('leaflet of tricuspid valve'), 'Removed with the ventricles.')
add('v_aortic', 'Aortic valve', 'valve', find('cusp of aortic valve'), 'Removed; the left outflow graft is sewn to the aorta above it.')
add('v_pulmonary', 'Pulmonary valve', 'valve', find('cusp of pulmonary valve'), 'Removed; the right outflow graft is sewn to the pulmonary trunk above it.')
add('papillary', 'Papillary muscles', 'ventricle', find('papillary muscle'))
add('coronary_a', 'Coronary arteries', 'artery',
    find('coronary|interventricular branch|interventricular artery|circumflex branch|diagonal branch|conus branch|ventricular branch of right', system={'arterial'}),
    'Not needed after implant: they fed the ventricle muscle that is removed.')
add('coronary_v', 'Cardiac veins', 'vein', find('coronary sinus|interventricular vein|vein of left ventricle', system={'venous'}))
# great vessels
add('asc_aorta', 'Ascending aorta', 'artery', one('Ascending aorta'), 'Receives the left outflow graft.')
add('arch_aorta', 'Arch of aorta', 'artery', one('Arch of aorta'))
add('desc_aorta', 'Descending thoracic aorta', 'artery', one('Descending thoracic aorta'))
add('abd_aorta', 'Abdominal aorta', 'artery', one('Abdominal aorta'))
add('arch_branches', 'Arch branches', 'artery', one('Brachiocephalic artery') + find('common carotid artery$|subclavian artery$', system={'arterial'}))
add('iliac_a', 'Iliac arteries', 'artery', find('common iliac artery|external iliac artery', system={'arterial'}))
add('pulm_trunk', 'Pulmonary trunk', 'pulm_artery', one('Pulmonary trunk'), 'Receives the right outflow graft.')
add('pulm_arteries', 'Pulmonary arteries', 'pulm_artery', one('Left pulmonary artery') + one('Right pulmonary artery'))
add('pulm_veins', 'Pulmonary veins', 'pulm_vein', find('pulmonary vein', system={'venous'}), 'Bring oxygenated blood from the lungs to the left atrium.')
add('svc', 'Superior vena cava', 'vein', one('Superior vena cava'), 'Returns blood from the upper body to the right atrium.')
add('ivc', 'Inferior vena cava', 'vein', one('Inferior vena cava'), 'Returns blood from the lower body to the right atrium.')
add('bc_veins', 'Brachiocephalic and subclavian veins', 'vein', find('brachiocephalic vein|subclavian vein$', system={'venous'}))
add('azygos', 'Azygos system', 'vein', one('Azygos vein') + one('Hemiazygos vein') + one('Accessory hemiazygos vein'))
add('iliac_v', 'Iliac veins', 'vein', find('common iliac vein|external iliac vein', system={'venous'}))
# airway and organs
add('trachea', 'Trachea and main bronchi', 'airway', one('Trachea') + one('Left main bronchus') + one('Right main bronchus proper'))
add('bronchi', 'Bronchial tree', 'airway', find('segmental bronchial tree|lingular bronchial tree'))
add('esophagus', 'Esophagus', 'organ', one('Esophagus'))
add('stomach', 'Stomach', 'organ', one('Stomach'))
add('kidneys', 'Kidneys', 'organ', one('Left kidney') + one('Right kidney'))
add('spleen', 'Spleen', 'organ', one('Spleen'))
add('thymus', 'Thymus', 'organ', find('lobe of thymus'))
add('diaphragm', 'Diaphragm', 'muscle', one('Diaphragm'), 'The driveline passes below it, through the abdominal wall.')
# skeleton
add('sternum', 'Sternum', 'sternum', one('Manubrium') + one('Body of sternum') + one('Xiphoid process'), 'Split down the middle (sternotomy) to reach the heart.')
add('cartilage', 'Costal cartilages', 'cartilage', find('costal cartilage$', system={'skeletal'}))
add('ribs', 'Ribs', 'bone', find(r'^(left|right) \w+ rib$', system={'skeletal'}))
add('t_spine', 'Thoracic vertebrae', 'bone', find('^\\w+ thoracic vertebra$', system={'skeletal'}))
add('l_spine', 'Lumbar vertebrae', 'bone', find('^\\w+ lumbar vertebra$', system={'skeletal'}))
add('clavicles', 'Clavicles', 'bone', find('^(left|right) clavicle$'))
add('scapulae', 'Scapulae', 'bone', find('^(left|right) scapula$'))
add('pelvis', 'Hip bones', 'bone', find('^(left|right) hip bone$'))
LIGHT = list(L)

L.clear()
add('intercostal', 'Intercostal muscles', 'muscle', find('intercostal muscle', system={'muscular'}))
add('pectoralis', 'Pectoralis major and minor', 'muscle', find('pectoralis', system={'muscular'}))
add('serratus', 'Serratus anterior', 'muscle', find('serratus anterior', system={'muscular'}))
add('obliques', 'External obliques', 'muscle', find('external oblique', system={'muscular'}))
add('transversus', 'Transversus thoracis', 'muscle', find('transversus thoracis', system={'muscular'}))
add('linea_alba', 'Linea alba', 'muscle', one('Linea alba'))
add('disks', 'Intervertebral disks', 'cartilage', find('intervertebral disk of \\w+ (thoracic|lumbar) vertebra'))
add('intercostal_v', 'Intercostal vessels', 'artery', find('posterior intercostal arter|intercostal arteries', system={'arterial'}))
add('intercostal_ve', 'Intercostal veins', 'vein', find('intercostal veins|intercostal vein$', system={'venous'}))
add('liver_struct', 'Caudate lobe of liver', 'organ', one('Caudate lobe of liver'))
DETAIL = list(L)

# ------------------------------------------------------------------ generated lungs
def generate_lungs():
    h = 0.003
    lo = np.array([-0.15, 1.08, -0.115]); hi = np.array([0.15, 1.47, 0.125])
    shape = np.ceil((hi - lo) / h).astype(int) + 1
    grid_pts = lambda: np.stack(np.meshgrid(*[lo[i] + h * np.arange(shape[i]) for i in range(3)], indexing='ij'), -1)

    def verts(keys):
        return np.vstack([merge(e['ids'])[0] for e in LIGHT if e['key'] in keys])

    def sample_surface(keys, n=400000):
        meshes = [trimesh.Trimesh(*merge(e['ids']), process=False) for e in LIGHT if e['key'] in keys]
        return np.vstack([m.sample(max(2000, int(n * m.area / sum(x.area for x in meshes)))) for m in meshes])

    def mask_of(points, dilate_mm):
        m = np.zeros(shape, bool)
        ijk = np.round((points - lo) / h).astype(int)
        ok = np.all((ijk >= 0) & (ijk < shape), 1)
        m[tuple(ijk[ok].T)] = True
        r = max(1, int(round(dilate_mm / 3)))
        return ndimage.binary_dilation(m, iterations=r)

    # 1. inside the rib cage, slab by slab (2D hull of the cage in each 12 mm slab)
    cage = verts({'ribs', 'cartilage', 'sternum', 't_spine'})
    inside = np.zeros(shape, bool)
    G = grid_pts()
    for j in range(shape[1]):
        y = lo[1] + j * h
        sl = cage[np.abs(cage[:, 1] - y) < 0.006][:, [0, 2]]
        if len(sl) < 20:
            continue
        tri = Delaunay(sl)
        inside[:, j, :] = tri.find_simplex(G[:, j, :, :][..., [0, 2]].reshape(-1, 2)).reshape(shape[0], shape[2]) >= 0
    inside = ndimage.binary_erosion(inside, iterations=3)        # chest wall: ribs and intercostal muscles

    # 2. above the diaphragm dome
    dia = verts({'diaphragm'})
    top = np.full((shape[0], shape[2]), -np.inf)
    ij = np.round((dia[:, [0, 2]] - lo[[0, 2]]) / h).astype(int)
    for (i, k), y in zip(ij, dia[:, 1]):
        if 0 <= i < shape[0] and 0 <= k < shape[2]:
            top[i, k] = max(top[i, k], y)
    top = ndimage.maximum_filter(np.where(np.isfinite(top), top, -np.inf), size=5)
    above = G[..., 1] > (top[:, None, :] + 0.004)
    above &= np.isfinite(top)[:, None, :]

    # 3. outside the mediastinum: heart, great vessels, airway, oesophagus, spine, thymus
    medi = mask_of(sample_surface({'wall_ra', 'wall_la', 'wall_v', 'coronary_a', 'coronary_v'}), 9)
    medi |= mask_of(sample_surface({'asc_aorta', 'arch_aorta', 'desc_aorta', 'arch_branches', 'pulm_trunk', 'svc', 'ivc', 'bc_veins', 'azygos'}), 6)
    medi |= mask_of(sample_surface({'trachea', 'esophagus', 'thymus', 't_spine'}), 5)
    medi |= mask_of(sample_surface({'pulm_arteries', 'pulm_veins'}), 3)
    lung = inside & above & ~medi
    # keep lungs apart at the midline, front and back
    lung &= np.abs(G[..., 0] - 0.004) > 0.016
    lab, n = ndimage.label(lung)
    sizes = ndimage.sum(lung, lab, range(1, n + 1))
    out = []
    for side, sign in (('Right lung', -1), ('Left lung', 1)):
        best = max((s, i + 1) for i, s in enumerate(sizes)
                   if np.mean(G[lab == i + 1][:, 0]) * sign > 0)[1]
        m = ndimage.binary_closing(lab == best, iterations=2)
        m = ndimage.binary_fill_holes(m)
        f = ndimage.gaussian_filter(m.astype(np.float32), 1.3)
        v, fc, _, _ = measure.marching_cubes(np.pad(f, 2), 0.5, spacing=(h, h, h))
        v = v - 2 * h + lo
        mesh = trimesh.Trimesh(v, fc[:, ::-1], process=True)
        trimesh.smoothing.filter_taubin(mesh, iterations=25)
        vs, fs = fast_simplification.simplify(mesh.vertices, mesh.faces, target_reduction=0.85)
        print(f'  {side}: {len(vs)} vertices, volume {trimesh.Trimesh(vs, fs).volume * 1e3:.2f} L')
        out.append((side, vs, fs))
    return out


# ------------------------------------------------------------------ pack writer
def normals_of(v, f):
    return trimesh.Trimesh(v, f, process=False).vertex_normals


def pack(entries, name, extra=(), reduce=None):
    blob, parts = bytearray(), []

    def put(arr):
        start = len(blob)
        blob.extend(arr.tobytes())
        while len(blob) % 4:
            blob.append(0)
        return start

    def emit(meta, v, f):
        if reduce and meta['key'] in reduce and len(v) > 4000:
            v, f = fast_simplification.simplify(v, f, target_reduction=reduce[meta['key']])
        n = normals_of(v, f)
        bmin, bmax = v.min(0), v.max(0)
        q = np.round((v - bmin) / np.maximum(bmax - bmin, 1e-9) * 65534 - 32767).astype(np.int16)
        nq = np.clip(np.round(n * 127), -127, 127).astype(np.int8)
        big = len(v) > 65535
        rec = {k: meta[k] for k in ('key', 'name', 'group', 'info') if meta.get(k)}
        rec.update(vertexCount=len(v), indexCount=int(f.size), index32=big,
                   bounds=[np.round(bmin, 6).tolist(), np.round(bmax, 6).tolist()],
                   positions=put(q), normals=put(nq), indices=put(f.astype(np.uint32 if big else np.uint16)))
        if meta.get('generated'):
            rec['generated'] = True
        if meta.get('ids'):
            rec['source'] = meta['ids'][:6] + (['…'] if len(meta['ids']) > 6 else [])
        parts.append(rec)

    for e in entries:
        v, f = merge(e['ids'])
        emit(e, v, f)
    for meta, v, f in extra:
        emit(meta, v, f)
    (OUT / f'{name}.bin').write_bytes(bytes(blob))
    (OUT / f'{name}.json').write_text(json.dumps({
        'source': 'BodyParts3D 4.0, (c) The Database Center for Life Science, CC BY 4.0. Adapted: subset, merged, simplified, quantised. Lungs generated.',
        'units': 'metres, Y up, +X patient left, +Z anterior', 'bin': f'{name}.bin', 'parts': parts}, indent=1))
    tris = sum(p['indexCount'] for p in parts) // 3
    print(f'{name}: {len(parts)} parts, {tris} triangles, {len(blob) / 1e6:.2f} MB')


print('generating lungs')
lungs = generate_lungs()
extra = [({'key': 'lung_r' if 'Right' in s else 'lung_l', 'name': f'{s} (generated shape)', 'group': 'lung', 'generated': True,
           'info': 'BodyParts3D has no lung tissue. This shape is computed to fill the real rib cage above the real diaphragm.'}, v, f)
         for s, v, f in lungs]
pack(LIGHT, 'light', extra, reduce={'skin': 0.45, 'diaphragm': 0.4, 'wall_v': 0.2})
pack(DETAIL, 'detail', reduce={'intercostal': 0.55, 'obliques': 0.5, 'serratus': 0.4, 'pectoralis': 0.2})
