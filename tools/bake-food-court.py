"""Blender -b --factory-startup -P tools/bake-food-court.py -- concept (or game)."""

import importlib.util
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector
from numpy import abs, cos, exp, pi, sin


# Reuse the wrap's UV layout, hands, feet, shader and baking primitives.
spec = importlib.util.spec_from_file_location('maw', Path(__file__).with_name('bake-shawarma.py'))
maw = importlib.util.module_from_spec(spec)
sys.dont_write_bytecode = True
spec.loader.exec_module(maw)
maw.NAME = 'food_court'
scene = maw.scene
random = maw.rand
clamp, noise, mix = maw.clamp, maw.noise, maw.mix
concept = sys.argv[-1] == 'concept'
assert sys.argv[-1] in ('game','concept')
kinds = ('falafel', 'stack', 'bowl')
maw.tiles.update(falafel=(0, 0, 2048, 448), stack=(0, 448, 2048, 536),
                 bowl=(0, 984, 2048, 424))
maw.swatches.update(skin=('8e4422', .32), heel=('652f1a', .39), grill=('321816', .36),
                    herbs=('468032', .33), onion=('f6d59a', .32), tar=('201a19', .24))


def contours(kind, a, v):
    """Use the same domain for the silhouette, facial recesses and baked creases."""
    if kind == 'falafel':
        r = .529*np.sqrt(np.maximum(.001, 1-(2*v-1)**2))
        z = .437+1.269*v
        r += (.017*sin(7*a+14*v)+.009*sin(18*a-31*v)+.012*cos(15*a+40*v))*sin(pi*v)
        split = abs(a-.082*sin(v*31)-.035*sin(81*v))
        r -= .066*exp(-(split/.145)**2)*sin(pi*v)
        lip, half, width, eye, spacing = .432, .179, .461, .678, .368
        curve = .041*sin(a*5)+.055*a*a
    elif kind == 'stack':
        z = .422+1.281*v
        r = .206+.234*v+.034*sin(pi*v)
        r += .014*sin(6*a+8*v)+.009*sin(10*a-24*v)
        r += .021*sin(strata(a,v))+.009*sin(19*a+57*v)
        lip, half, width, eye, spacing = .473, .092, .976, .67, .431
        curve = .085*a*a+.048*a
    else:
        z = .407+1.442*v
        r = np.interp(v,[0,.026,.04,.361,.377,.403,.425,.45,.48,.62,.73,.82,.93,1],
                      [.216,.263,.27,.469,.487,.476,.499,.497,.452,.467,.455,.414,.332,.061])
        r += .015*sin(9*a-31*v)*clamp((v-.45)*13)+.003*cos(a*82)*clamp((.38-v)*18)
        lip, half, width, eye, spacing = .599, .102, .557, .759, .377
        curve = .014*cos(10*a)-.044*a*a
    t = (v-lip-curve)/half
    d = ((abs(a)/width)**2.6+abs(t)**2.45)**.4
    d += .025*sin(37*a+4*t)+.019*cos(56*a-7*t)
    lid = v-eye-.126*(abs(a)-spacing)
    socket = ((abs(a)-spacing)/.226)**2+(lid/.052)**2
    brow = exp(-((lid-.052)/.033)**2-((abs(a)-spacing+.045)/.31)**4)
    ridge = exp(-((d-1.08)/.115)**2)
    r += .061*brow-.057*exp(-socket)+.025*exp(-((socket-1.41)/.61)**2)
    r -= .191*clamp((1.014-d)*2.89)**1.25
    r += .038*ridge-.019*exp(-((d-1.22)/.078)**2)
    return np.stack([r*sin(a), r*cos(a)*.93, z], -1), d, socket, brow


def strata(a,v):
    return 2*pi*19*v+1.14*sin(4*a+9*v)+.45*sin(9*a-4*v)+.64*sin(13*a+25*v)


def cage(kind):
    rows = {'stack':72,'falafel':43,'bowl':48}[kind]
    angles = np.r_[np.linspace(-pi,-1.11,14)[:-1],np.linspace(-1.11,1.11,39),np.linspace(1.11,pi,14)[1:]]
    if concept:
        rows, angles = 132, np.linspace(-pi,pi,171)
    v = np.linspace(0,1,rows+1)
    return contours(kind,*np.meshgrid(angles,v))[0], (angles+pi)/(2*pi), v


def ingredients(kind):
    u, v = maw.uv_grid(kind)
    a = pi*(2*u-1)
    high, d, socket, brow = contours(kind, a, v)
    large = noise(u, v, 50, 21)
    medium = noise(u, v, 167, 66)
    fine = noise(u, v, 592, 219)
    grit = noise(u, v, 1190, 394)
    if kind == 'falafel':
        crust = .51*medium+.29*fine+.26*grit+.31*large
        cleft = abs(a-.082*sin(v*31)-.035*sin(81*v))
        green = clamp((.124-cleft)*18+medium+.6*large+fine*.53)
        green = np.maximum(green,clamp((1.39-d)*4+fine+.75*medium))
        color = mix([49, 14, 5], [239, 157, 51], .39+.71*crust)
        color = mix(color, mix([36, 56, 7], [185, 209, 75], .5+.7*crust), green)
        height = .011*crust+.004*abs(medium)+.003*fine
        rough = .43+.16*fine
    elif kind == 'stack':
        layers = strata(a,v)
        fibres = layers*3+large*1.7+medium*.7
        char = clamp(.57-.41*sin(layers)-.3*large+.14*medium)
        color = mix([238, 148, 80], [62, 15, 4], char)
        color = mix(color, [36, 6, 1], clamp((cos(fibres)+.28*medium-.6)*1.63))
        color = mix(color, [255, 211, 146], clamp((large+medium*.3-.55)*2))
        height = .005*sin(fibres)+.002*medium+.002*fine+.001*grit
        rough = .25+.1*char+.09*medium
    else:
        grain = noise(u, v, 209, 184)
        color = mix([81, 16, 3], [253, 143, 47], .52+.37*large+.33*medium+.17*fine)
        color = mix(color, [45, 12, 6], clamp((grain+medium-.8)*2))
        height = .006*medium+.002*fine+.001*grit
        rough = .28+.13*medium
        # Worn enamel-red paper, printed with two pinstripes and a diamond band.
        pattern = abs((u*28+.5) % 1-.5)+abs(v-.235)*6
        cream = ((pattern<.42)&(pattern>.188)) | (abs(v-.142)<.008) | (abs(v-.331)<.008)
        ink = mix([162, 20, 9], [248, 210, 153], cream.astype(float))
        ink = mix(ink,[242, 187, 111],clamp((fine+.7*grit-.89)*4))
        ink = mix(ink,[27, 17, 16],((v>.363)|(v<.04)).astype(float))
        color = mix(color, ink, (v<.449).astype(float))
        height = np.where(v<.449, .00046*grit+.00085*medium, height)
        rough = np.where(v<.449, .37+.06*large, rough)
    color *= (1+.11*fine+.095*grit+.09*large+.1*brow)[...,None]
    color = mix(color,[56, 10, 5],clamp(1.35-socket*.78))
    color = mix(color,[50, 8, 5],clamp((1.09-d)*5))
    color = mix(color,[19, 3, 6],clamp((.95-d)*3))
    height *= (.075+.925*clamp((d-.81)*4))*(1-.76*exp(-socket))
    slope = maw.gradients(height, 2.6, 1.36)
    if not concept:
        slope += maw.relief(kind, high, *cage(kind), u, v)
    maw.bake(kind, color, rough, slope)


def jaw(kind, part, eyes):
    def point(a,v):
        return contours(kind, a, v)[0]
    eye, spacing, lip, half, width = {
        'falafel': (.678,.368,.432,.179,.461),
        'stack': (.67,.431,.473,.092,.976),
        'bowl': (.759,.377,.599,.102,.557)
    }[kind]
    for side in (-1,1):
        a = spacing*side
        x,y,z = point(a,eye)
        part.lump((x,y+.025,z), (.092,.053,.046), 'tar', 11, 7, .36*side,a)
        eyes.lump((x+side*.008,y+.073,z),(.032,.012,.026),'iris',10,6,.41*side,a)
        eyes.lump((x+side*.009,y+.079,z),(.013,.012,.022),'core',8,5,.39*side,a)
    for s in (-1,1):
        n = {'stack':15,'falafel':9,'bowl':12}[kind]
        for i,k in enumerate(np.linspace(-.927,.927,n)):
            a = width*k
            curve = {'falafel':.041*sin(a*5)+.055*a*a,'stack':.085*a*a+.048*a,
                     'bowl':.014*cos(10*a)-.044*a*a}[kind]
            x,y,z = point(a,lip+curve+s*half*(1.06-abs(k)**2.6)**(1/2.45))
            reach = random.uniform(.038,.078) * (1 if s==1 else .7)
            if i in (1,n-2):
                reach *= 1.54
            root = (.025 if kind!='stack' else .022)*random.uniform(.73,1.13)
            part.tube([(x,y-.025,z+.013*s),(x,y+.005,z),(x-.007*k,y+.014,z-s*reach*.5),
                       (x-.031*k,y-.012,z-s*reach)], [root*.77,root,root*.72,.002],
                      'bone',7,.91,lumpy=.14)
    centre = point(0,lip)
    part.lump(centre+[0,.037,-.038],(.119,.054,.062),'tongue',12,6,.12,lumpy=.11)


def drip(part, start, length, key='toum', size=.011):
    x,y,z = start
    part.tube([(x,y-.029,z+.017),(x,y+.013,z),(x+.005,y+.026,z-.025),
               (x+.003,y+.032,z-length*.82),(x+.004,y+.032,z-length*.92),
               (x+.002,y+.031,z-length)],np.array([1.8,1.6,1,.49,1.06,.24])*size,key,6)


def falafel(part):
    for i in range(89 if not concept else 490):
        a, v = random.uniform(-pi,pi),random.uniform(.026,.976)
        p,d,s,_ = contours('falafel',a,v)
        if d<1.13 or s<1.63:
            continue
        r = random.uniform(.015,.044)
        key = 'chicken' if i%4==0 else 'roast'
        if abs(a)<.194 or d<1.33:
            key = random.choice(['pickle','herbs','cabbage'])
        part.lump(p,(r,.88*r,1.1*r), key, 5,4,i,a,.34)
    for i in range(23):
        a = i*2.399
        x,y = .103*sin(a),.103*cos(a)
        h = random.uniform(1.716,1.873)
        part.tube([(x,y,1.62),(x*1.14,y*1.3,h-.054),(x*1.62,y*1.52,h),
                   (x*2.07,y*1.63,h-.022)], [.008,.015,.039,.002], 'herbs' if i%3 else 'lettuce',
                  5,.24,(cos(a),-sin(a),0),twist=.83,lumpy=.19)
    for side in (-1,1):
        arc = [contours('falafel',side*(.16+.96*t),.83-.14*t+.023*cos(t*9))[0]*[1.015,1.015,1]
               for t in np.linspace(0,1,21)]
        part.tube(arc,[.017]*21,'toum',6,lumpy=.22)
        drip(part,arc[16],.128)
    drip(part,contours('falafel',.076,.25)[0],.148)


def stack(part):
    # Torn ribbons fold away from the rotisserie; never obscure the face.
    for i in range(31):
        a = random.uniform(.9,2.93)*(-1)**i
        v = random.uniform(.085,.961)
        t = np.linspace(-1,1,9)
        path = contours('stack',a+t*.46,v+.014*sin(t*4+i)-.036*t*t)[0]
        path[:,0] += sin(a)*.054*(1-t*t)
        part.tube(path,.001+.049*(1-t**4),'chicken' if i%3 else 'roast',5,.46,
                  (0,0,1),twist=.8,lumpy=.31)
    for j in range(4):
        a = np.linspace(-pi,pi,35)
        r = .403-j*.066+.022*sin(7*a+2*j)
        part.tube(np.stack([r*sin(a),r*cos(a)*.93,1.688+.019*sin(8*a+j)],-1),
                  [.037]*len(a),'roast' if j%2==0 else 'chicken',5,lumpy=.29)
    part.lump((-.024,.005,1.73),(.234,.209,.058),'onion',15,7,.11)
    part.lump((-.016,.004,1.807),(.154,.15,.094),'tomato',14,8,-.16,lumpy=.094)
    part.tube([(0,0,1.61),(0,0,1.895),(0,0,1.993)],[.026,.026,.024],'tar',8)
    for j in range(6):
        a = j*pi/3
        part.tube([(0,0,1.893),(.05*sin(a),.05*cos(a),1.909),(.112*sin(a),.112*cos(a),1.872)],
                  [.014,.028,.002],'herbs',5,.35)
    for a in (-.88,.143,1.22):
        path = [contours('stack',a+.033*sin(t*8),.994-.157*t)[0]*[1.035,1.035,1]
                for t in np.linspace(0,1,10)]
        part.tube(path,[.015]*10,'toum',6,lumpy=.23)
        drip(part,path[-1],.139 if a<0 else .082,'toum')


def bowl(part):
    for v in (.042,.363,.44):
        a = np.linspace(-pi,pi,53)
        ring = contours('bowl',a,v+0*a)[0]
        part.tube(ring,[.019]*len(a),'tar' if v!=.363 else 'onion',6,axis=(0,0,1))
    for j in range(49):
        a = 2.4*j
        r = .343*np.sqrt(j/49)
        p = (r*sin(a),r*cos(a),1.837-.089*(r/.343)**2+random.uniform(-.014,.032))
        part.lump(p,(.076,.055,.05),random.choice(['chicken','roast','tomato','pickle','fat']),
                  6,4,j,a,.26)
    for i in range(31):
        a = i*2.399
        r = random.uniform(.128,.344)
        t = np.linspace(-1,1,7)
        path = [(r*sin(a)+.111*k*cos(a),r*cos(a)-.111*k*sin(a),
                 1.92-.328*r+.026*sin(5*k+i)-.073*k*k) for k in t]
        part.tube(path,[.019]*7,('turnip','onion','herbs','lettuce')[i%4],5,.46,
                  (0,0,1),twist=1.85,lumpy=.16)
    for a in (-1.122,.826,1.22):
        drip(part,contours('bowl',a,.47)[0],.178,'toum',.021)
    for j in range(47 if not concept else 220):
        a = random.uniform(-pi,pi)
        v = random.uniform(.461,.524) if abs(a)<.7 else random.uniform(.46,.878)
        p = contours('bowl',a,v)[0]
        part.lump(p,(.012,.015,.034),'onion',5,3,j,a)


def creature(kind, mat, glow):
    part, eyes = maw.Part(kind+'_torso'), maw.Part(kind+'_Ember')
    grid,u,v = cage(kind)
    part.grid(grid,kind,u,v)
    for row,flip in [(grid[0],True),(grid[-1],False)]:
        cap = [row,row*[.002,.002,1]]
        part.grid(cap[::-1] if flip else cap,'roast')
    jaw(kind,part,eyes)
    {'stack':stack,'bowl':bowl,'falafel':falafel}[kind](part)
    torso = part.finish(mat)
    eyes.finish(glow).parent = torso
    pieces = [torso]
    for side in (-1,1):
        arm,leg = maw.limbs(side)
        arm.name, leg.name = kind+'_'+arm.name,kind+'_'+leg.name
        limb = arm.finish(mat)
        limb.parent = torso
        limb.location.x = side*{'falafel':.469,'stack':.343,'bowl':.43}[kind]
        if kind=='falafel':
            limb.scale = (.88,1.03,1.43)
        elif kind=='bowl':
            limb.scale = (1.25,1.23,1.12)
            limb.location.z -= .123
        else:
            limb.location.z += .129
        pieces.append(leg.finish(mat))
    root = bpy.data.objects.new(kind,None)
    scene.collection.objects.link(root)
    for obj in pieces:
        obj.parent = root
    return root


def paint(name, rgb, strength=0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    shader = mat.node_tree.nodes['Principled BSDF']
    shader.inputs['Base Color'].default_value = (*rgb,1)
    shader.inputs['Roughness'].default_value = .31
    shader.inputs['Emission Color'].default_value = (*rgb,1)
    shader.inputs['Emission Strength'].default_value = strength
    return mat


def photo():
    def block(pos, size, mat):
        bpy.ops.mesh.primitive_cube_add(size=1,location=pos)
        obj = bpy.context.object
        obj.scale = size
        obj.data.materials.append(mat)
    floor = paint('Slate',(.035,.041,.047))
    steel = paint('Shutter',(.077,.114,.131))
    dark = paint('Trim',(.012,.017,.019))
    bulbs = paint('Fluorescent',(.6,1,.91),5)
    red = paint('Chilli',(.49,.019,.004),3)
    for i in range(-6,7):
        for j in range(-5,5):
            block((i*.72,j*.72,-.03),(.717,.717,.052),floor)
    for j in range(46):
        block((0,2.78,j*.071),(12,.12,.067),steel)
    for i in (-3.2,-1.1,1.1,3.2):
        block((i,2.56,1.5),(.29,.49,3.2),dark)
    for i in (-2.14,0,2.14):
        block((i,2.48,2.44),(1.65,.1,.049),bulbs)
        block((i,2.48,.55),(1.84,.1,.021),red)
    for pos,rgb,power,size in [((-.37,-3,2.55),(1,.87,.73),170,.19),
                               ((2.7,.7,2.69),(.6,.85,1),127,1.37),
                               ((-2.64,.87,2.19),(1,.35,.12),102,1.25)]:
        bpy.ops.object.light_add(type='AREA',location=pos)
        light = bpy.context.object
        light.data.energy,light.data.color,light.data.size = power,rgb,size
        light.rotation_euler = (Vector((pos[0]*.6,0,1.01))-light.location).to_track_quat('-Z','Y').to_euler()
    scene.world.node_tree.nodes['Background'].inputs[0].default_value = (.007,.009,.012,1)
    bpy.ops.object.camera_add(location=(0,-5.72,1.81))
    cam = scene.camera = bpy.context.object
    cam.data.lens = 35
    cam.rotation_euler = (Vector((0,0,1.018))-cam.location).to_track_quat('-Z','Y').to_euler()
    cam.data.dof.use_dof = True
    cam.data.dof.focus_distance, cam.data.dof.aperture_fstop = 5.67, .78
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.max_bounces = 4
    scene.render.resolution_x, scene.render.resolution_y = 2100, 1060
    scene.view_settings.look = 'AgX - Medium High Contrast'
    scene.render.filepath = str(maw.ART/('food_court_concepts.png' if concept else 'food_court.png'))
    bpy.ops.render.render(write_still=True)


def build():
    maw.bake_parts()
    for kind in kinds:
        ingredients(kind)
    mat = maw.material()
    mat.name = 'Night market | shared atlas'
    roots = []
    for i,kind in enumerate(kinds):
        glow = paint(kind+' eyes',[(.39,1,.022),(1,.164,.002),(1,.67,.012)][i],4)
        root = creature(kind,mat,glow)
        root.location.x = (i-1)*1.81
        roots.append(root)
    bpy.context.view_layer.update()
    if concept:
        for obj in maw.game.objects:
            if not obj.name.endswith('_Ember'):
                color = obj.data.color_attributes.new(name='Contact',type='BYTE_COLOR',domain='POINT')
                color.data.foreach_set('color',np.ones(len(color.data)*4,'f'))
    else:
        maw.contacts()
        for root in roots:
            triangles = sum(len(obj.data.loop_triangles) for obj in root.children_recursive)
            print(root.name,triangles,flush=True)
            assert 10000 <= triangles <= 20000
            root.location.x = 0
            root.select_set(True)
            for obj in root.children_recursive:
                obj.select_set(True)
        bpy.context.view_layer.update()
        bpy.ops.export_scene.gltf(filepath=str(maw.STORY/'food_court.glb'), export_format='GLB',
                                  use_selection=True,export_tangents=True,export_animations=False,
                                  export_vertex_color='ACTIVE',export_image_format='JPEG',export_jpeg_quality=95)
    for i,root in enumerate(roots):
        root.location.x = (i-1)*1.77
        root.rotation_euler.z = (.19,-.11,-.21)[i]
    photo()


if __name__ == '__main__':
    build()
