"""Run with Blender 5: blender -b --factory-startup --python-exit-code 1 -P tools/bake-shawarma.py"""

import math
import random
import struct
import tempfile
import zlib
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from numpy import abs, cos, exp, pi, sin


ROOT = Path(__file__).resolve().parents[1]
STORY = ROOT / 'assets/story'
ART = ROOT / 'docs/art'
NAME = 'shawarma_maw'
SIZE = 2048
PAD = 6
rand = random.Random(416)
rng = np.random.default_rng(416)
scene = bpy.context.scene
assert bpy.app.background and not bpy.data.filepath, 'Use a fresh background Blender process'
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
scene.unit_settings.system = 'METRIC'
scene.world = bpy.data.worlds.new('Night')
scene.world.use_nodes = True
game = bpy.data.collections.new('Game | Y up on export')
sculpt = bpy.data.collections.new('Bake sources | relief')
scene.collection.children.link(game)
scene.collection.children.link(sculpt)
sculpt.hide_render = sculpt.hide_viewport = True


def clamp(x):
    return np.clip(x, 0, 1)


def unit(v):
    return v / np.maximum(np.linalg.norm(v, axis=-1, keepdims=True), 1e-9)


def noise(u, v, w, h):
    """Periodic bicubic-weighted value noise in the surface's own UV space."""
    table = rng.uniform(-1, 1, (h, w)).astype('f')
    x, y = u*w, v*h
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    x, y = x-i, y-j
    x, y = x*x*(3-2*x), y*y*(3-2*y)
    a = table[j % h, i % w]*(1-x) + table[j % h, (i+1) % w]*x
    b = table[(j+1) % h, i % w]*(1-x) + table[(j+1) % h, (i+1) % w]*x
    return (a*(1-y) + b*y).astype('f')


def mix(a, b, factor):
    return np.asarray(a) + (np.asarray(b)-np.asarray(a))*clamp(factor)[..., None]


def image(path):
    tex = bpy.data.images.load(str(path))
    tex.colorspace_settings.name = 'Non-Color'
    pixels = np.empty(tex.size[0]*tex.size[1]*4, dtype='f')
    tex.pixels.foreach_get(pixels)
    return pixels.reshape(tex.size[1], tex.size[0], 4)[:, :, :3]


pita = image(STORY/'pita_toasted_diffuse_1024.webp')
pores = image(STORY/'pita_toasted_normal_1024.png')


def bread(u, v):
    x = (u * 2048).astype(int) % 1024
    y = (v * 1024).astype(int) % 1024
    return pita[y, x]*[250, 259, 284], pores[y, x, :2] * 2 - 1


def face(a, v):
    # Mouth, eye beds and pinched folds are part of the continuous pita sheet.
    z = .692 + v*(1.056 - .071*cos(a) + .013*sin(3*a+.2) + .009*sin(7*a))
    r = .266+.15*v+.014*sin(2.8*v)+.006*sin(5*a+v*5)+.004*sin(11*a-7*v)
    r -= .038*clamp(1-v*10)**2
    r += .009*sin(3*a-1.4)*v + .009*exp(-((v-.985)/.018)**2)
    x, y = r*sin(a), r*.92*cos(a)
    d = abs(a)*.371
    q = (z-1.065-.016*sin(a*5))/.183
    mouth = ((d/(.176+.038*np.tanh(q)))**2.38+abs(q)**2.4)**(1/2.4)
    mouth += .021*sin(36*a+4*q)+.012*sin(66*a-5*q)
    eye = z - 1.329 - .44*(d-.15)
    socket = np.sqrt(((d-.157)/.094)**2 + (eye/.061)**2)
    brow = eye-.06-.013*sin(38*d+.5)
    y += .083*exp(-(brow/.047)**2-((d-.14)/.129)**4)
    y += .025*exp(-((brow-.045)/.078)**2-((d-.11)/.133)**4)
    y -= .056*exp(-1.22*socket**2)
    y += .013*exp(-((socket-1.17)/.27)**2) - .009*exp(-((socket-1.54)/.21)**2)
    y += .025*exp(-(d/.036)**2-((z-1.325)/.069)**2)
    y -= .205*clamp((1.026-mouth)*2.85)**1.28
    y += .044*exp(-((mouth-1.066)/.12)**2)+.013*exp(-((mouth-1.28)/.07)**2)
    y -= .014*exp(-((mouth-1.205)/.048)**2)
    seam = abs(a) - (.456+v*1.03+.041*sin(9*v+2*a))
    ruffle = .018*exp(-(seam/.07)**2)-.016*exp(-((seam+.084)/.045)**2)
    x += sin(a)*ruffle
    y += cos(a)*ruffle
    return np.stack([x, y, z], -1), mouth, socket, brow, seam


def foil(a, v):
    z = .412 + v*(.428-.048*cos(a)+.029*sin(3*a+.4)+.022*sin(7*a-1))
    r = .216+.095*v+.014*sin(v*5)+.009*sin(9*a-8*v)
    r += .016*abs(sin(12*a+11*v+sin(7*a)))+.012*cos(5*a-13*v+2*sin(4*a+2*v))
    r += .021*exp(-((v-.96)/.044)**2)-.024*exp(-(v/.08)**2)
    return np.stack([r*sin(a), r*.925*cos(a), z], -1)


tiles = {'pita': (0, 0, 1760, 1024), 'foil': (0, 1024, 1760, 384),
         'fold': (1760, 0, 288, 1408)}
swatches = {
    'skin': ('c48d51', .34), 'roast': ('813215', .34), 'bone': ('ffedce', .27),
    'tongue': ('570e18', .24), 'gum': ('934c3d', .33), 'sclera': ('692323', .25),
    'toum': ('fff1ce', .19), 'tar': ('380c11', .32),
    'lettuce': ('91a743', .31), 'pickle': ('718121', .28), 'tomato': ('cf3118', .24),
    'turnip': ('f14b90', .26), 'onion': ('f2d5ae', .26), 'chicken': ('ba6223', .36),
    'cabbage': ('c1c968', .30), 'grill': ('562314', .42),
    'heel': ('672915', .43), 'nail': ('bd8748', .32), 'herbs': ('476721', .31),
    'iris': ('f33804', .24), 'core': ('ffc336', .19), 'fat': ('d58d43', .30),
    'rim': ('e8be82', .38), 'throat': ('23060b', .47),
}
for i, key in enumerate(swatches):
    tiles[key] = (i % 8 * 256, 1408 + i//8*212, 256, 212)

atlas = np.zeros((3, SIZE, SIZE, 3), 'uint8')
atlas[1] = (128, 128, 255)


def uv_grid(key):
    _, _, w, h = tiles[key]
    return np.meshgrid(np.linspace(0, 1, w-PAD*2, dtype='f'),
                       np.linspace(0, 1, h-PAD*2, dtype='f'))


def bake(key, albedo, roughness, slope, metal=0):
    x, y, w, h = tiles[key]
    n = unit(np.dstack([slope, np.ones(slope.shape[:2], 'f')]))
    orm = np.empty_like(n)
    orm[..., 0], orm[..., 1], orm[..., 2] = 1, clamp(roughness), metal
    for dest, values in zip(atlas, (albedo, 127.5*(n+1), orm*255)):
        dest[y:y+h, x:x+w] = np.pad(np.clip(values+.5, 0, 255).astype('uint8'),
                                      ((PAD, PAD), (PAD, PAD), (0, 0)), mode='edge')


def gradients(height, width, length):
    dy, dx = np.gradient(height, length/height.shape[0], width/height.shape[1])
    return -np.stack([dx, dy], -1)


def surface_normals(points):
    dy, dx = np.gradient(points, axis=(0, 1))
    return unit(np.cross(dy, dx))


def relief(key, hi, low, us, vs, u, v):
    # Bake the dense parametric sculpt against the smooth low cage. Both have
    # the same UV domain, so projection can't hit the far side of the mouth.
    coarse = surface_normals(low)
    ix = np.interp(u[0], us, np.arange(len(us)))
    iy = np.interp(v[:, 0], vs, np.arange(len(vs)))
    i = ix.astype(int)
    j = iy.astype(int)
    row = coarse[:, i] + (coarse[:, (i+1).clip(max=len(us)-1)]-coarse[:, i])*(ix-i)[None, :, None]
    base = unit(row[j] + (row[(j+1).clip(max=len(vs)-1)]-row[j])*(iy-j)[:, None, None])
    tangent = np.gradient(hi, axis=1)
    bitangent = unit(np.cross(tangent, base))
    tangent = unit(np.cross(base, bitangent))
    fine = surface_normals(hi)
    slopes = np.stack([(fine*tangent).sum(-1), (fine*bitangent).sum(-1)], -1)
    slopes /= np.maximum(.5, (fine*base).sum(-1))[..., None]
    # Retain the source relief in a hidden collection, never in the GLB.
    sample = hi[::2, ::2].copy()
    sample[..., 1] *= -1
    h, w = sample.shape[:2]
    a = np.arange(h*w).reshape(h, w)[:-1, :-1].ravel()
    faces = np.stack([a, a+1, a+w+1, a+w], -1)
    mesh = bpy.data.meshes.new(key+' | high')
    mesh.from_pydata(sample.reshape(-1, 3).tolist(), [], faces.tolist())
    sculpt.objects.link(bpy.data.objects.new(mesh.name, mesh))
    return slopes


angles = np.r_[np.linspace(-pi, -.87, 14)[:-1], np.linspace(-.87, .87, 39), np.linspace(.87, pi, 14)[1:]]
levels = np.r_[0, .046, .098, np.linspace(.116, .754, 38), .793, .85, .907, .958, .985, 1]
body = face(*np.meshgrid(angles, levels))[0]
fa, fv = np.linspace(-pi, pi, 41), np.r_[np.linspace(0, .9, 12), .958, 1]
sleeve = foil(*np.meshgrid(fa, fv))


def bake_pita():
    u, v = uv_grid('pita')
    a = 2*pi*u-pi
    p, mouth, socket, brow, seam = face(a, v)
    broad = noise(u, v, 39, 22)
    small = noise(u, v, 135, 73)
    fleck = noise(u, v, 550, 286)
    fine = noise(u, v, 1010, 520)
    base, pore = bread(u, v)
    grill = abs(sin(20*a-2.6*v+broad*.33+.12*small+sin(5*a)))
    char = exp(-(grill/.28)**2)*clamp(.32+broad*.54+small*.27+.12*fleck)
    fold = exp(-((seam+.085)/.052)**2)
    lines = sin(2*pi*mouth*5+.69*broad+.31*small+1.3*sin(13*a))
    wrinkle = exp(-((mouth-1.24)/.34)**2)
    p[..., 1] += .0032*lines*wrinkle+.0023*broad+.0011*small
    p[..., 1] += .0025*sin(225*brow+2*broad)*exp(-(brow/.085)**2-(a/.73)**4)
    p[..., 1] -= .002*char
    shadow = clamp((1.29-mouth)*3.5+.09*small)
    eyes = clamp((1.53-socket)*1.32+.08*small)
    color = mix(base, [75, 23, 6], char*.99)
    color *= (1-.31*fold+.06*broad+.04*small+.07*wrinkle*lines)[..., None]
    color = mix(color, [117, 53, 43], .73*shadow)
    color = mix(color, [57, 14, 13], eyes*.91)
    color = mix(color, [41, 4, 9], clamp((1.04-mouth)*6))
    color *= (.47+.53*clamp(mouth*1.27)+.04*fleck)[..., None]
    rough = .331+.085*broad+.067*small+.06*fleck-.073*shadow-.048*eyes+.05*char
    slopes = relief('pita', p, body, (angles+pi)/(2*pi), levels, u, v)
    slopes += gradients(.00056*fleck+.00023*fine, 2.23, 1.04)+.55*pore
    bake('pita', color, rough, slopes)


def bake_foil():
    u, v = uv_grid('foil')
    p = foil(2*pi*u-pi, v)
    crumple = np.zeros_like(u)
    for w, h, strength in [(23, 6, .008), (49, 11, .004), (111, 26, .0017), (285, 75, .00055)]:
        field = noise(u, v, w, h)
        crumple += strength*(abs(field)+.38*field)
    p[..., 0] += crumple*sin(u*2*pi-pi)
    p[..., 1] += crumple*cos(u*2*pi-pi)
    slopes = relief('foil', p, sleeve, (fa+pi)/(2*pi), fv, u, v)
    grain = noise(u, v, 800, 170)
    color = mix([83, 84, 91], [209, 212, 216], crumple*62+.14+grain*.05)
    bake('foil', color, .255+.045*grain+.05*noise(u, v, 24, 6), slopes, .94)


def bake_parts():
    u, v = uv_grid('fold')
    color, slope = bread(u*.16, v)
    n = noise(u, v, 55, 242)
    bake('fold', color*(.88+.09*n)[..., None], .38+.08*n, slope*.5+gradients(.00045*n, .22, 1.2))
    for key, (hexcode, rough) in swatches.items():
        u, v = uv_grid(key)
        col = np.array(list(bytes.fromhex(hexcode)))
        grain = noise(u, v, 112, 86)
        patches = noise(u, v, 13, 7)
        stripe = noise(u, v, 39, 6)
        amount = .19
        shade = .94+.14*patches+.089*stripe+.066*grain
        if key in ('skin', 'rim', 'heel', 'chicken', 'roast', 'grill', 'fat'):
            amount = .32
            shade += .14*noise(u, v, 43, 27)-.28*clamp((patches-.31)*3)
            shade -= .19*exp(-(sin(14*v+1.4*sin(6*pi*u)+patches*.3)/.26)**2)
        if key == 'skin':
            shade -= .21*clamp((noise(u, v, 24, 39)-.34)*3)+.18*clamp((v-.74)*5)
            amount = .47
        if key in ('nail', 'bone'):
            shade *= .43+.56*clamp(v*2.1)
            amount = .085
        if key in ('toum', 'core', 'iris'):
            amount = .04
            shade = 1+.04*patches+.016*grain
        if key in ('turnip', 'lettuce', 'onion', 'cabbage', 'pickle'):
            shade += .095*cos(4*pi*u)+.1*stripe
            amount = .11
        if key == 'tongue':
            shade -= .46*exp(-((u-.5)/.025)**2)
            amount = .44
        bake(key, shade[..., None]*col, rough+.16*amount*grain+.037*patches,
             gradients(amount*(grain+.6*stripe+.8*patches), 230, 210))


def png(path, data):
    def chunk(tag, payload):
        return struct.pack('>I', len(payload))+tag+payload+struct.pack('>I', zlib.crc32(tag+payload))
    header = struct.pack('>IIBBBBB', SIZE, SIZE, 8, 2, 0, 0, 0)
    pixels = b''.join(b'\0'+line.tobytes() for line in data[::-1])
    path.write_bytes(b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR', header)+chunk(b'IDAT', zlib.compress(pixels, 5))+chunk(b'IEND', b''))


def material():
    mat = bpy.data.materials.new('Maw | baked')
    mat.use_nodes = True
    nodes, link = mat.node_tree.nodes, mat.node_tree.links.new
    shader = nodes.get('Principled BSDF')
    with tempfile.TemporaryDirectory() as tmp:
        for i, suffix in enumerate(('Albedo', 'Normal', 'MetallicRoughness')):
            path = Path(tmp)/f'{NAME}_{suffix}.png'
            png(path, atlas[i])
            node = nodes.new('ShaderNodeTexImage')
            node.location = (-840, 310-335*i)
            node.image = bpy.data.images.load(str(path))
            if i:
                node.image.colorspace_settings.name = 'Non-Color'
            node.image.pack()
            node.image.filepath = '//'+path.name
            if i == 0:
                ao = nodes.new('ShaderNodeVertexColor')
                ao.layer_name = 'Contact'
                ao.location = (-830, 490)
                mix_node = nodes.new('ShaderNodeMixRGB')
                mix_node.blend_type = 'MULTIPLY'
                mix_node.inputs[0].default_value = 1
                mix_node.location = (-480, 320)
                link(node.outputs[0], mix_node.inputs[1])
                link(ao.outputs[0], mix_node.inputs[2])
                link(mix_node.outputs[0], shader.inputs['Base Color'])
            elif i == 1:
                nm = nodes.new('ShaderNodeNormalMap')
                nm.location = (-480, -70)
                link(node.outputs[0], nm.inputs['Color'])
                link(nm.outputs[0], shader.inputs['Normal'])
            else:
                sep = nodes.new('ShaderNodeSeparateColor')
                sep.location = (-480, -390)
                link(node.outputs[0], sep.inputs[0])
                link(sep.outputs[1], shader.inputs['Roughness'])
                link(sep.outputs[2], shader.inputs['Metallic'])
    return mat


def xyz(p):
    return (p[0], -p[1], p[2])


class Part:
    """Build one shared-material mesh per animation pivot, with welded UV seams."""

    def __init__(self, name, pivot=(0, 0, 0)):
        self.name, self.pivot = name, np.array(pivot)
        self.vertices, self.polys, self.uvs = [], [], []

    def grid(self, coords, key, u=None, v=None, caps=False):
        nv, nu = len(coords), len(coords[0])-1
        u = np.linspace(0, 1, nu+1) if u is None else u
        v = np.linspace(0, 1, nv) if v is None else v
        x, y, w, h = tiles[key]
        us = (x+PAD+.5+u*(w-2*PAD-1))/SIZE
        vs = (y+PAD+.5+v*(h-2*PAD-1))/SIZE
        start = len(self.vertices)
        for row in coords:
            self.vertices.extend(xyz(point-self.pivot) for point in row[:-1])
        for j in range(nv-1):
            for i in range(nu):
                a = start+j*nu+i
                b = start+j*nu+(i+1) % nu
                self.polys.append((a, b, b+nu, a+nu))
                self.uvs.extend([(us[i], vs[j]), (us[i+1], vs[j]),
                                 (us[i+1], vs[j+1]), (us[i], vs[j+1])])
        if caps:
            for j in (0, nv-1):
                ids = list(range(nu)) if j else list(reversed(range(nu)))
                self.polys.append(tuple(start+j*nu+i for i in ids))
                self.uvs.extend(((x+w*(.5+.31*cos(2*pi*i/nu)))/SIZE,
                                 (y+h*(.5+.31*sin(2*pi*i/nu)))/SIZE) for i in ids)

    def tube(self, path, radii, key, sides=8, squash=1, axis=(1, 0, 0), twist=0, lumpy=0):
        path = np.array(path, float)
        direction = unit(np.gradient(path, axis=0))
        a = np.array(axis, float)
        rings = []
        for j, (p, d, r) in enumerate(zip(path, direction, radii)):
            if np.linalg.norm(np.cross(a, d)) < .001:
                a = np.array([0., 1., 0.])
            a = unit(a-d*np.dot(d, a))
            b = np.cross(a, d)
            angle = np.linspace(0, 2*pi, sides+1)
            radius = r*(1+lumpy*sin(3*angle+j*1.21)+.5*lumpy*cos(5*angle-j*2.1))
            angle += twist*j/(len(path)-1)
            rings.append(p+np.outer(radius*cos(angle), a)+np.outer(radius*sin(angle)*squash, b))
        self.grid(rings, key, caps=True)

    def lump(self, center, size, key, sides=8, rings=5, tilt=0, yaw=0, lumpy=.05):
        a, b = np.meshgrid(np.linspace(0, 2*pi, sides+1), np.linspace(-1.48, 1.48, rings))
        variation = 1+lumpy*cos(3*a+2*b)*cos(b)+.5*lumpy*sin(5*a-2*b)
        x = size[0]*sin(a)*cos(b)*variation
        y = size[1]*cos(a)*cos(b)*variation
        z = size[2]*sin(b)*variation
        x, z = x*cos(tilt)-z*sin(tilt), z*cos(tilt)+x*sin(tilt)
        x, y = x*cos(yaw)+y*sin(yaw), y*cos(yaw)-x*sin(yaw)
        self.grid(np.stack([x, y, z], -1)+center, key, caps=True)

    def finish(self, mat):
        mesh = bpy.data.meshes.new(self.name)
        mesh.from_pydata(self.vertices, [], self.polys)
        mesh.uv_layers.new(name='Bake').data.foreach_set('uv', np.array(self.uvs, 'f').ravel())
        bm = bmesh.new()
        bm.from_mesh(mesh)
        bmesh.ops.triangulate(bm, faces=[f for f in bm.faces if len(f.verts)>4])
        bm.to_mesh(mesh)
        bm.free()
        mesh.polygons.foreach_set('use_smooth', np.ones(len(mesh.polygons), bool))
        mesh.update()
        mesh.materials.append(mat)
        obj = bpy.data.objects.new(self.name, mesh)
        game.objects.link(obj)
        obj.location = xyz(self.pivot)
        return obj


def wrap(part):
    part.grid(body, 'pita', (angles+pi)/(2*pi), levels)
    top = body[-1]
    def edge(radius, rise):
        return top*[radius, radius, 1]+[0, 0, rise]
    part.grid([top, edge(.978, .012), edge(.931, .009), edge(.892, -.008),
               edge(.877, -.067)], 'rim')
    part.grid(sleeve, 'foil', (fa+pi)/(2*pi), fv)
    cuff = sleeve[-1]
    part.grid([cuff, cuff*[.976, .976, 1]+[0, 0, .012],
               cuff*[.83, .83, 1]-[0, 0, .016]], 'foil', v=np.array([.89, .946, 1]))
    bottom = sleeve[0]
    part.grid([bottom*[.055, .055, 1]+[0, 0, -.011],
               bottom*[.84, .84, 1]+[0, 0, -.018], bottom], 'foil', v=np.array([0, .064, .117]))
    for side in (-1, 1):
        t = np.linspace(.014, .993, 23)
        a = side*(.473+1.03*t+.033*sin(11*t+side))
        points = face(a, t)[0]
        points[:, 0] += side*.006
        part.tube(points, .012+.013*sin(pi*t), 'fold', 8, .84, lumpy=.076)
    # Inner spread bridges the rim and supports the layers of cut vegetables.
    part.grid([edge(.877, -.067), edge(.67, -.038), edge(.33, -.021),
               edge(.013, -.01)], 'roast')


def at(a, z):
    v = (z-.692)/(1.056-.071*cos(a)+.013*sin(3*a+.2)+.009*sin(7*a))
    return face(a, v)[0]


def snarl(part, lights):
    for side in (-1, 1):
        a = side*.422
        z = 1.33+side*.004
        x, y, _ = at(a, z)
        y += .023
        part.lump((x, y, z), (.075, .037, .037), 'sclera', 12, 7, side*.41, a)
        lights.lump((x+.002*side, y+.032, z-.004), (.025, .012, .024), 'iris', 10, 6, side*.35, a)
        lights.lump((x+.004*side, y+.041, z-.003), (.011, .006, .014), 'core', 8, 5, side*.25, a)
    part.tube([(.006, .185, .909), (.002, .203, .933), (.002, .208, .976),
               (.003, .189, 1.018), (-.008, .168, 1.067), (-.012, .128, 1.124),
               (-.014, .09, 1.151)], [.028, .066, .093, .108, .097, .075, .032],
              'tongue', 16, .53, lumpy=.082)
    for upper, count in [(True, 12), (False, 10)]:
        for i, k in enumerate(np.linspace(-1, 1, count)):
            angle = k*(.51 if upper else .37)
            z = 1.065+.016*sin(5*angle)+(1 if upper else -1)*.181*(1-.42*abs(k)**3)
            x, y, z = at(angle, z)
            # The tooth root is seated in the rolled lip, not in the throat.
            y = max(y, .321-.049*k*k)
            length = rand.uniform(.04, .07) if upper else rand.uniform(.014, .033)
            if upper and i in (2, 8):
                length = .091
            dz = length*(-1 if upper else 1)
            r = rand.uniform(.013, .019)
            shift = rand.uniform(-.012, .012)-k*.018
            part.tube([(x, y-.012, z-dz*.25), (x, y+.004, z), (x+shift*.33, y+.011, z+dz*.48),
                       (x+shift, y+.004, z+dz)], [r*.72, r, r*.71, .0025 if upper else .005],
                      'bone', 7, .9, lumpy=.065)
    for side in (-1, 1):
        for k in range(4):
            z = .981+.042*k
            p = at(side*(.371+k*.019), z)
            part.lump((p[0], .246, z), (.017, .022, .022), 'gum', 7, 4, lumpy=.17)
    for x, y, z, length, r in [(.045, .342, .886, .111, .012), (-.112, .327, 1.21, .087, .0038),
                                (.124, .311, 1.188, .139, .0028), (-.068, .39, 1.697, .094, .009)]:
        part.tube([(x, y-.034, z+.009), (x, y, z), (x+.004, y+.006, z-length*.24),
                   (x+.005, y+.009, z-length*.74), (x+.004, y+.01, z-length*.92),
                   (x+.004, y+.01, z-length)], [r*2.2, r*1.4, r*.69, r*.59, r, r*.26], 'toum', 7)


def filling(part):
    # Densely staggered shavings, cut pickles and tomato wedges.
    for i in range(41):
        a = i*2.399
        r = .308*math.sqrt(i/41)
        x, y = r*cos(a), r*sin(a)
        z = 1.828-.081*(r/.31)**2-.11*y+rand.uniform(-.02, .028)
        kind = rand.choice(['roast','chicken','fat','chicken','roast','tomato','pickle','tomato'])
        part.lump((x, y, z), (rand.uniform(.066, .103), .057, rand.uniform(.04, .082)),
                  kind, 7, 4, rand.uniform(-1.3, 1.3), a, .22)
    for i in range(31):
        a = i*2.399
        r = rand.uniform(.123, .325)
        x, y = r*cos(a), r*sin(a)
        z = 1.923-.14*(r/.325)**2-.092*y+rand.uniform(-.046, .038)
        key = rand.choice(['onion', 'herbs', 'lettuce', 'cabbage', 'turnip', 'pickle', 'chicken'])
        t = np.linspace(-1, 1, 6)
        path = [(x+.093*k*cos(a+.9), y+.109*k*sin(a+.9), z-.084*k*k+.019*sin(5*k+i)) for k in t]
        part.tube(path, (.8+.25*cos(4*t))*rand.uniform(.016, .034), key, 5, .43,
                  (0, 0, 1), twist=rand.uniform(-2.5, 2.5), lumpy=.14)
    for i, (x, y, z, dx, dy, key) in enumerate([
        (-.046, .14, 1.899, -.084, .379, 'turnip'), (.034, .126, 1.891, -.018, .324, 'turnip'),
        (.114, .158, 1.862, .227, .296, 'pickle'), (-.234, .117, 1.827, -.28, .253, 'lettuce'),
        (.246, -.07, 1.865, .383, .086, 'onion'), (-.163, -.12, 1.938, -.271, .094, 'pickle')]):
        path = [(x-.023, y-.105, 1.74), (x-.015, y, z-.026), (x+.009, y+.044, z),
                ((x+dx)/2, (y+dy)/2+.035, z-.038), (dx-.015, dy-.03, 1.755),
                (dx, dy, 1.707), (dx+.009, dy+.012, 1.68), (dx-.007, dy+.009, 1.56 if i == 0 else 1.643)]
        part.tube(path, [.013, .023, .024, .023, .021, .021, .02, .014], key, 6, .54, twist=1.1, lumpy=.14)
    for j in range(16):
        a = -1.37+j*.18
        path = [(.318*sin(a+t*.32), .293*cos(a+t*.32)+.018*sin(t*4),
                 1.798-.052*cos(a)+.024*cos(t*3+j)) for t in np.linspace(-1, 1, 6)]
        key = ['lettuce','cabbage','onion','chicken','tomato','onion'][j%6]
        part.tube(path, [.011,.025,.033,.032,.022,.009], key, 5, .71, twist=1.8, lumpy=.16)
    for j in range(4):
        path = [(.245*sin(t+j*1.6), .22*cos(t+j*1.6)+.05, 1.868+.036*sin(3*t+j)-.029*t)
                for t in np.linspace(0, 2.3, 10)]
        part.tube(path, [.008]*10, 'toum', 5)


def limbs(side):
    def mirror(rows):
        return [(side*x, y, z) for x, y, z in rows]
    arm = Part('arm'+str(side), (side*.327, 0, 1.14))
    arm.tube(mirror([(.281, -.014, 1.15), (.327, -.008, 1.148), (.38, .006, 1.112),
                     (.428, .044, 1.049), (.475, .084, .995), (.512, .112, .951),
                     (.528, .135, .934), (.547, .16, .909), (.573, .203, .881),
                     (.606, .254, .842), (.624, .302, .802), (.628, .338, .774),
                     (.633, .391, .74), (.63, .419, .724)]),
             [.043, .093, .089, .076, .071, .062, .074, .061, .077, .071, .053, .051, .069, .046],
             'skin', 11, .94, (0, 1, 0), twist=.77, lumpy=.093)
    for i in range(4):
        k = i-1.5
        x, y, z = .636+.024*k, .421-.009*abs(k), .722+.012*k
        bend = .037+.016*abs(k)
        tip = (x+.014*k, y+.066, z-bend)
        arm.tube(mirror([(x, y-.039, z+.021), (x+.009*k, y+.021, z),
                         (x+.017*k, y+.046, z-.018), tip]), [.024, .022, .018, .013], 'skin', 7)
        arm.tube(mirror([tip, (tip[0]-.004, tip[1]+.012, tip[2]-.025),
                         (tip[0]-.024, tip[1]+.012, tip[2]-.05)]), [.014, .01, .001], 'nail', 6)
    arm.tube(mirror([(.597, .366, .739), (.55, .401, .749), (.542, .448, .718),
                     (.551, .463, .698)]), [.028, .025, .02, .002], 'skin', 7)
    leg = Part('leg'+str(side), (side*.14, 0, .52))
    leg.tube(mirror([(.127, 0, .543), (.143, 0, .436), (.151, .024, .377), (.166, .06, .311),
                     (.166, .076, .275), (.174, .049, .24), (.182, .01, .197), (.178, -.043, .115),
                     (.185, -.018, .076)]), [.062,.094,.085,.074,.082,.064,.076,.049,.061],
             'heel', 10, lumpy=.091)
    leg.lump((side*.185, .031, .074), (.098, .141, .074), 'grill', 10, 6, lumpy=.045)
    for k in (-1, 0, 1):
        x = .19+.051*k
        leg.tube(mirror([(x, .072, .074), (x+.008*k, .143, .068), (x+.017*k, .188, .059),
                         (x+.019*k, .207, .046)]), [.034, .043, .032, .024], 'heel', 7)
        leg.tube(mirror([(x+.017*k, .183, .069), (x+.019*k, .222, .05), (x+.021*k, .247, .016)]),
                 [.026, .019, .002], 'nail', 6)
    return arm, leg


def contacts():
    # Share material islands between small parts, but retain unique occlusion
    # in the recesses under the teeth, brow and filling on each vertex.
    vertices, faces = [], []
    for obj in game.objects:
        offset = len(vertices)
        faces.extend([i+offset for i in poly.vertices] for poly in obj.data.polygons)
        vertices.extend(obj.matrix_world @ v.co for v in obj.data.vertices)
    tree = BVHTree.FromPolygons(vertices, faces)
    rays = [Vector((cos(i*2.4)*math.sqrt((i+.5)/32), sin(i*2.4)*math.sqrt((i+.5)/32),
                    math.sqrt(1-(i+.5)/32))) for i in range(32)]
    for obj in game.objects:
        mesh = obj.data
        if obj.name == 'Ember':
            continue
        color = mesh.color_attributes.new(name='Contact', type='BYTE_COLOR', domain='POINT')
        for v, c in zip(mesh.vertices, color.data):
            origin = obj.matrix_world @ v.co + v.normal*.001
            rotation = v.normal.to_track_quat('Z', 'Y')
            total = 0
            for ray in rays:
                dist = tree.ray_cast(origin, rotation @ ray, .115)[3]
                if dist is not None:
                    total += 1-dist/.115
            value = max(.18, 1-total/33)
            c.color = (value, value, value, 1)


def model():
    bake_pita()
    bake_foil()
    bake_parts()
    surface = material()
    part, lights = Part('torso'), Part('Ember')
    wrap(part)
    snarl(part, lights)
    filling(part)
    torso = part.finish(surface)
    # A flat emission layer avoids binding the 2K atlas a second time for
    # the tiny eye cores on older Three.js loaders.
    glow = bpy.data.materials.new('Ember | eye light')
    glow.use_nodes = True
    bsdf = glow.node_tree.nodes.get('Principled BSDF')
    bsdf.inputs['Emission Color'].default_value = (1, .046, .002, 1)
    bsdf.inputs['Emission Strength'].default_value = 1.6
    eye = lights.finish(glow)
    eye.parent = torso
    colors = eye.data.color_attributes.new(name='Ember', type='BYTE_COLOR', domain='POINT')
    for loop, uv in zip(eye.data.loops, eye.data.uv_layers.active.data):
        core = uv.uv.x > .5
        colors.data[loop.vertex_index].color = (1, .86, .12, 1) if core else (.85, .045, .003, 1)
    color_node = glow.node_tree.nodes.new('ShaderNodeVertexColor')
    color_node.layer_name = 'Ember'
    color_node.location = (-490, 250)
    glow.node_tree.links.new(color_node.outputs[0], bsdf.inputs['Base Color'])
    for side in (-1, 1):
        arm, leg = limbs(side)
        arm.finish(surface).parent = torso
        leg.finish(surface)
    bpy.context.view_layer.update()
    contacts()
    total = 0
    for obj in game.objects:
        obj.select_set(True)
        total += len(obj.data.loop_triangles)
        print(obj.name, len(obj.data.loop_triangles))
    print('Game triangles:', total, flush=True)
    assert 10000 <= total <= 20000
    bpy.context.view_layer.objects.active = torso
    bpy.ops.export_scene.gltf(filepath=str(STORY/(NAME+'.glb')), export_format='GLB',
                              use_selection=True, export_tangents=True, export_animations=False,
                              export_vertex_color='ACTIVE', export_image_format='JPEG', export_jpeg_quality=94)


def studio():
    def aim(obj, target):
        obj.rotation_euler = (Vector(target)-obj.location).to_track_quat('-Z', 'Y').to_euler()
    def area(name, pos, size, power, color):
        light = bpy.data.lights.new(name, 'AREA')
        light.energy, light.size, light.color = power, size, color
        obj = bpy.data.objects.new(name, light)
        obj.location = pos
        scene.collection.objects.link(obj)
        aim(obj, (0, 0, 1.18))
    area('Flash', (-.58, -2.2, 2.35), .34, 66, (1, .88, .75))
    area('Night edge', (1.6, .8, 2.4), 1.35, 115, (.48, .72, 1))
    area('Counter', (-1.2, .65, 1.8), .8, 53, (1, .53, .29))
    area('Fill', (1.2, -2.1, 1.55), 2, 12, (.76, .85, 1))
    world = scene.world.node_tree.nodes.get('Background')
    world.inputs[0].default_value = (.027, .035, .053, 1)
    world.inputs[1].default_value = .45
    bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -.002))
    floor = bpy.data.materials.new('Charcoal | studio only')
    floor.use_nodes = True
    surface = floor.node_tree.nodes.get('Principled BSDF')
    surface.inputs['Base Color'].default_value = (.009, .012, .019, 1)
    surface.inputs['Roughness'].default_value = .61
    bpy.context.object.data.materials.append(floor)
    bpy.ops.object.camera_add(location=(-1.02, -4.29, 2.49))
    cam = bpy.context.object
    scene.camera = cam
    cam.data.lens = 72
    aim(cam, (0, 0, 1.013))
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 12
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x = 1080
    scene.render.resolution_y = 1280
    scene.render.resolution_percentage = 100
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.filepath = str(ART/(NAME+'.png'))
    scene.render.image_settings.file_format = 'PNG'
    scene.render.image_settings.color_mode = 'RGB'
    bpy.context.preferences.filepaths.save_version = 0
    bpy.ops.wm.save_as_mainfile(filepath=str(ART/(NAME+'.blend')), compress=True)
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    model()
    studio()
