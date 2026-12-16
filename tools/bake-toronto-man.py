"""Blender -b --factory-startup -P tools/bake-toronto-man.py -- [speaker|jj] concept|game"""

import importlib.util
import sys
from pathlib import Path

import bmesh
import bpy
import numpy as np
from mathutils import Vector
from numpy import cos, exp, pi, sin


sys.dont_write_bytecode = True
spec = importlib.util.spec_from_file_location('maw', Path(__file__).with_name('bake-shawarma.py'))
m = importlib.util.module_from_spec(spec)
spec.loader.exec_module(m)
speaker = 'speaker' in sys.argv
jj = 'jj' in sys.argv
m.NAME = 'cityboyjj' if jj else 'speaker_legend' if speaker else 'toronto_man'
scene = m.scene
concept = sys.argv[-1] == 'concept'
assert sys.argv[-1] in ('game','concept')
bpy.ops.import_scene.gltf(filepath=str(m.ROOT/'assets/people/scavenger-a.glb'))
base = bpy.data.objects['scavenger']
base.hide_render = True
bpy.ops.object.select_all(action='DESELECT')

# The face and hands use the CC0 human's UVs. Other islands are reusable
# clothing panels with folded nylon, denim twill and fleece relief.
fabric = {
    'nylon': ((34,35,43),.25,.018), 'jersey': ((24,26,37),.69,.014),
    'denim': ((33,35,44),.59,.026), 'fleece': ((18,17,24),.69,.028),
    'metal': ((209,201,190),.235,.002), 'sole': ((30,30,36),.51,.007),
    'leather': ((27,23,29),.36,.022), 'hair': ((24,17,17),.54,.046),
    'signal': ((222,29,18),.39,.01), 'tag': ((231,226,206),.47,.013),
    'rubber': ((10,10,14),.46,.01), 'gold': ((239,178,68),.23,.003)
}


def atlas():
    image = next(n.image for n in base.data.materials[0].node_tree.nodes if n.type=='TEX_IMAGE')
    image.colorspace_settings.name = 'Non-Color'
    pixels = np.empty(1024*1024*4,'f')
    image.pixels.foreach_get(pixels)
    skin = pixels.reshape(1024,1024,4)[:,:,:3]
    tint = [253,232,218] if speaker else [210,176,146] if jj else [185,149,123]
    m.atlas[0,:1024,:1024] = np.clip(skin*tint,0,255)
    m.atlas[2,:1024,:1024] = (255,117,0)
    for i,(name,(rgb,rough,amount)) in enumerate(fabric.items()):
        x,y = ((1024+i%2*512, i//2*512) if i<4 else ((i-4)%4*512,1024+(i-4)//4*512))
        m.tiles[name] = (x,y,512,512)
        u,v = m.uv_grid(name)
        broad = m.noise(u,v,17,9)
        fine = m.noise(u,v,155,127)
        grain = m.noise(u,v,430,457)
        wrinkle = np.abs(m.noise(u,v,36,14)+.29*small_wave(u,v))
        wave = sin(2*pi*(v*4.7+u+.16*broad))
        tint = 1+.12*broad+.12*grain+.08*fine
        h = .0015*grain+.003*fine
        if name=='nylon':
            h += amount*(.38*wrinkle+.28*wave+.4*broad)
            rough = rough+.044*fine+.033*broad
        if name in ('denim','jersey'):
            weave = sin((u*133+v*77)*2*pi)
            h += .0027*weave+.017*wave
            tint += .084*weave+.24*broad
        if name in ('hair','fleece'):
            tint += .37*grain+.39*fine
            h += .014*grain+.013*fine
        color = tint[...,None]*rgb
        if speaker and name=='denim':
            plaid = (np.abs(u*7-np.round(u*7))<.04) | (np.abs(v*5-np.round(v*5))<.059)
            color += 79*plaid[...,None]+17
        if speaker and name=='jersey':
            color = tint[...,None]*[137,139,147]
        if speaker and name=='signal':
            color = (1+.035*grain)[...,None]*[221,161,129]
        if jj and name=='hair':
            color *= .55
        if name=='tag' and not (speaker or jj):
            for j,glyph in enumerate(('101101111001001','010110010010111','111100111101111')):
                for k,digit in enumerate(glyph):
                    if digit=='1':
                        color[(abs(v-(.804-.239*j-.044*(k//3)))<.023)&
                              (abs(u-(.5+.079*(k%3-1)))<.04)] = (21,20,28)
            color[v>.9] = (205,25,12)
        m.bake(name,color,rough,m.gradients(h,1.6,1.4),.91 if name in ('metal','gold') else 0)


def small_wave(u,v):
    return cos(161*u+23*v+1.7*sin(56*v+7*u))


def section(part, profile, key, sides=20, puff=0, pleat=0):
    a = np.linspace(-pi,pi,sides+1)
    rows = []
    for i,(x,y,z,w,d) in enumerate(profile):
        wrinkle = 1+pleat*(.72*sin(7*a+2*i)+.36*sin(13*a-i))
        rows.append(np.stack([x+w*sin(a)*wrinkle,y+d*cos(a)*wrinkle,
                              z+puff*(.45*cos(2*a)+.28*sin(3*a+i*.19))],-1))
    part.grid(rows,key,caps=True)


def anatomy(part, side):
    # Keep the existing mesh's skin only. Repose each hand relative to its
    # sleeve, and widen the jaw and neck for a different character.
    bm = bmesh.new()
    bm.from_mesh(base.data)
    collar = .574 if jj else .51
    selected = {f for f in bm.faces if f.material_index==0 and
                (f.calc_center_median().z>collar if not side else f.calc_center_median().x*side>.3)}
    bmesh.ops.delete(bm,geom=[f for f in bm.faces if f not in selected],context='FACES')
    bm.verts.ensure_lookup_table()
    start = len(part.vertices)
    bm.verts.index_update()
    for vert in bm.verts:
        x,y,z = vert.co
        if side:
            if jj:
                p = (side*(.116+(.255-z)*.89),.213+(.41-side*x)*.71,1.208+.055*side+(-y-.19)*.79)
            elif speaker:
                p = (side*(.326+.89*(side*x-.41)),.329+(.255-z),1.23+(-y-.173))
            else:
                p = (side*(.337+.89*(side*x-.41)),.157+(-y-.173)*.91,.975+(z-.255)*1.32)
        else:
            p = (x*(1.36+.21*exp(-((z-.639)/.041)**2)),(-y-.04)*1.28+.035,
                 1.722+(z-.728)*1.295)
        part.vertices.append(m.xyz(np.array(p)-part.pivot))
    uv = bm.loops.layers.uv.active
    for face in bm.faces:
        part.polys.append(tuple(start+loop.vert.index for loop in face.loops))
        part.uvs.extend(tuple(loop[uv].uv*.5) for loop in face.loops)
    bm.free()


def vest(body):
    profile = []
    for i in range(6):
        for t in (0,.16,.56,.84):
            z = .884+.106*(i+t)
            thick = .024*sin(pi*t)**.57
            width = .219+.042*exp(-((z-1.41)/.179)**2)
            depth = .157+.029*exp(-((z-1.37)/.149)**2)
            profile.append((0,0,z,width+thick,depth+thick))
    profile.extend([(0,0,1.526,.231,.152),(0,0,1.563,.152,.128)])
    section(body,profile,'nylon',32,.018,.026)
    section(body,[(0,0,.847,.21,.162),(0,0,.869,.227,.168),(0,0,.902,.222,.16)],'jersey')
    section(body,[(0,-.072,1.419,.23,.175),(0,-.084,1.526,.266,.207),
                  (0,-.089,1.593,.225,.194),(0,-.074,1.639,.153,.139)],'jersey',20,.037,.07)
    section(body,[(0,0,1.477,.179,.179),(0,0,1.531,.195,.185),
                  (0,0,1.59,.161,.16),(0,0,1.607,.149,.139)],'nylon',24,.023,.043)
    # Double zip piping, angled pocket welts and the long 416 retail tag.
    path = [(0,d+.006,z+.009) for _,_,z,_,d in profile[:-1]]
    body.tube(path,[.015]*len(path),'rubber',6,.69)
    body.tube([(0,y+.011,z) for _,y,z in path],[.004]*len(path),'metal',5)
    for side in (-1,1):
        body.tube([(side*.088,.168,.985),(side*.126,.164,1.054),(side*.18,.124,1.127)],
                  [.012,.014,.01],'leather',6)
        body.tube([(side*.073,.151,1.568),(side*.087,.183,1.518),(side*.067,.206,1.427),
                   (side*.071,.215,1.387)],[.004]*4,'rubber',5)
        body.tube([(side*.071,.215,1.407),(side*.07,.216,1.38)],[.005,.004],'metal',6)
    body.tube([(.13,.171,.918),(.131,.19,.859),(.143,.19,.813)],[.004]*3,'rubber',6)
    body.grid([[(.193,.183,.633),(.127,.198,.633),(.128,.194,.633),(.194,.179,.633),(.193,.183,.633)],
               [(.169,.199,.854),(.108,.202,.854),(.109,.198,.854),(.17,.195,.854),(.169,.199,.854)]],
              'tag',u=np.array([.73,.27,.26,.72,.73]),caps=True)
    body.tube([(0,.196,1.551),(0,.219,1.504)],[.011,.009],'metal',6)


def features(body,eyes):
    anatomy(body,0)
    if speaker:
        section(body,[(0,-.017,1.706,.107,.093),(0,.009,1.773,.114,.146),
                      (0,.012,1.816,.118,.143),(0,.005,1.861,.095,.123),
                      (0,0,1.889,.049,.074)],'hair',22,.02,.054)
        for s in (-1,1):
            body.lump((s*.04,.16,1.721),(.019,.011,.012),'tag',9,5)
            body.lump((s*.04,.17,1.724),(.007,.004,.008),'hair',8,4)
            body.lump((s*.04,.171,1.745),(.031,.007,.005),'hair',8,4,s*.22)
        body.lump((0,.177,1.638),(.038,.009,.015),'hair',12,5)
        body.lump((0,.186,1.641),(.029,.005,.006),'tag',12,5)
        return
    # Raised fur band over a knit crown and short loose curls.
    section(body,[(0,.012,1.774,.124,.135),(0,.01,1.798,.136,.147),
                  (0,0,1.882,.137,.145),(0,-.013,1.929,.105,.112),
                  (0,-.013,1.961,.037,.044)],'fleece',24,.011,.068)
    section(body,[(0,.017,1.768,.136,.155),(0,.017,1.787,.15,.168),
                  (0,.008,1.858,.15,.165),(0,0,1.88,.134,.148)],'fleece',32,.014,.072)
    for i in range(77):
        a = 2*pi*i/77
        r = m.rand.uniform(.127,.16)
        path = [(r*sin(a),.012+r*cos(a),1.829),
                ((r+.006)*sin(a+.063),.014+(r+.009)*cos(a+.063),1.863),
                ((r-.01)*sin(a+.115),.012+(r-.013)*cos(a+.115),m.rand.uniform(1.871,1.901))]
        body.tube(path,[.006,.004,.0006],'fleece',4)
    for s in (-1,1):
        for i in range(7):
            a = .665+i*.201
            z = m.rand.uniform(1.581,1.704)
            path = [(s*(.132+.006*sin(j*2+i))*sin(a),.02+.146*cos(a)+.009*cos(j*2+i),
                     1.809+(z-1.809)*j/5) for j in range(6)]
            body.tube(path,[.016,.019,.013,.015,.009,.003],'hair',5,lumpy=.21)
        body.tube([(s*.012,.173,1.735),(s*.043,.177,1.75),(s*.066,.156,1.756),
                   (s*.085,.132,1.747)],[.005,.01,.009,.002],'hair',6)
        eyes.lump((s*.041,.159,1.721),(.021,.009,.009),'metal',10,5,s*.18)
        body.lump((s*.109,.054,1.665),(.009,.009,.011),'gold',7,4)
        body.tube([(s*.004,.184,1.653),(s*.022,.18,1.654),(s*.044,.168,1.643)],
                  [.004,.007,.002],'hair',6,lumpy=.13)
        body.tube([(s*.085,.101,1.68),(s*.079,.104,1.624),(s*.052,.138,1.592),
                   (s*.027,.157,1.58),(0,.168,1.578)],
                  [.008,.013,.021,.023,.024],'hair',9,lumpy=.13)


def curls(head):
    anatomy(head,0)
    section(head,[(0,-.047,1.628,.094,.091),(0,-.051,1.721,.115,.104),
                  (0,.012,1.797,.123,.152),(0,.004,1.874,.128,.143),
                  (0,.001,1.916,.056,.085)],'hair',22,.009,.073)
    for i in range(83):
        a = i*2.39996
        t = i/83
        r = .132*np.sqrt(1-t*t)
        p = (r*sin(a),.014+1.12*r*cos(a),1.811+.115*t+.032*sin(i*7))
        head.lump(p,(.032,.036,.039),'hair',7,5,i,a,.16)
        if i%2:
            coil = [np.array(p)+[.033*sin(a+k),.037*cos(a+k),.006*k] for k in range(7)]
            head.tube(coil,[.008]*6+[.002],'hair',4,lumpy=.17)
    for side in (-1,1):
        for j in range(6):
            head.lump((side*.094,-.081,1.649+j*.026),(.036,.05,.035),'hair',7,5,j,side,.25)
        head.lump((side*.041,.159,1.721),(.019,.011,.008),'tag',9,5,side*.13)
        head.lump((side*.039,.168,1.721),(.008,.005,.008),'hair',9,5)
        head.lump((side*.039,.171,1.722),(.005,.004,.006),'rubber',7,4)
        head.tube([(side*.009,.172,1.742),(side*.046,.17,1.749),(side*.078,.139,1.744)],
                  [.008,.009,.003],'hair',7)
        head.lump((side*.113,.052,1.661),(.012,.011,.012),'metal',7,4,.62)
        head.tube([(side*.096,.078,1.717),(side*.086,.105,1.652),(side*.069,.128,1.619),
                   (side*.047,.154,1.591),(side*.017,.167,1.584),(0,.167,1.584)],
                  [.006,.018,.026,.032,.033,.032],'hair',9,lumpy=.117)
        head.tube([(0,.185,1.655),(side*.021,.182,1.652),(side*.041,.167,1.639),
                   (side*.048,.157,1.608)], [.006,.008,.008,.012],'hair',7)


def cityboy(body):
    section(body,[(0,.005,.822,.211,.155),(0,0,.865,.218,.168),(0,0,.916,.206,.157),
                  (0,.009,.971,.208,.153),(0,.003,1.088,.191,.149),(0,0,1.187,.222,.157),
                  (0,0,1.343,.257,.182),(0,0,1.434,.257,.164),(0,0,1.498,.224,.132),
                  (0,0,1.545,.102,.097)],'jersey',22,.021,.021)
    for s in (-1,1):
        body.tube([(s*.094,.009,1.561),(s*.103,.112,1.51),(s*.072,.164,1.454),
                   (s*.003,.195,1.359)],[.004]*4,'gold',6)
        x = s*.019
        body.tube([(x-.019,.197,1.345),(x+.015,.197,1.345),(x+.015,.197,1.303),
                   (x,.197,1.29),(x-.013,.197,1.299)], [.006]*5,'gold',6)
        body.tube([(s*.201,0,1.406),(s*.258,.011,1.394),(s*.298,.05,1.307),
                   (s*.306,.072,1.218),(s*.284,.118,1.104),(s*.227,.164,1.092),
                   (s*.115,.212,1.119+.038*s),(0,.236,1.145+.054*s),
                   (-s*.129,.22,1.205+.054*s)],
                  [.092,.105,.095,.091,.079,.086,.085,.076,.06],'jersey',13,lumpy=.037)
        anatomy(body,-s)


def busker(body,led):
    section(body,[(0,0,.807,.206,.153),(0,0,.857,.241,.172),(0,0,.886,.216,.163),
                  (0,.016,.951,.215,.179),(0,.021,1.02,.205,.162),(0,.013,1.09,.21,.169),
                  (0,0,1.23,.207,.155),(0,0,1.368,.236,.179),(0,0,1.454,.251,.151),
                  (0,0,1.514,.184,.109),(0,0,1.55,.09,.09)],'jersey',24,.032,.035)
    body.tube([(-.164,0,1.505),(-.142,.124,1.486),(-.108,.188,1.368),
               (-.034,.185,1.208),(.089,.192,1.003),(.211,.142,.85)],
              [.024]*6,'rubber',7,.29,twist=.12)
    body.lump((.215,.046,.893),(.078,.167,.149),'leather',12,7,-.29)
    body.tube([(.167,.164,1.006),(.229,.202,.948),(.26,.159,.91)],[.007]*3,'metal',6)
    # Elliptical end caps and a full-width LED rail, on one yaw pivot.
    radio = m.Part('Speaker',(0,.008,1.892))
    radio.tube([(-.303,.008,1.989),(-.295,.008,1.989),(-.269,.008,1.989),
                (.269,.008,1.989),(.295,.008,1.989),(.303,.008,1.989)],
               [.074,.102,.108,.108,.102,.074],'sole',18,1.06,(0,0,1))
    led.tube([(-.288,.075,1.923),(-.255,.085,1.916),(.255,.085,1.916),(.288,.075,1.923)],
             [.004,.009,.009,.004],'metal',7)
    for s in (-1,1):
        for key,rad,depth in [('rubber',.084,.134),('leather',.068,.139),('sole',.049,.142),
                              ('rubber',.03,.153)]:
            radio.tube([(s*.171,depth-.041,2),(s*.171,depth,2)], [rad,rad*.87],key,18)
        led.lump((s*.171,.157,2),(.012,.003,.012),'metal',8,4)
    return radio


def outfit(side):
    arm = m.Part('arm'+str(side),(.251*side,0,1.436))
    leg = m.Part('leg'+str(side),(.116*side,0,.889))
    if jj:
        pass  # Folded sleeves and hands are attached to the torso.
    elif speaker:
        arm.tube([(side*.27,.015,1.34),(side*.328,.023,1.18),
                  (side*.342,.11,1.168),(side*.332,.303,1.213),(side*.317,.358,1.234)],
                 [.078,.066,.076,.051,.046],'signal',12)
        arm.tube([(side*.166,0,1.446),(side*.252,.004,1.439),(side*.284,.017,1.371),
                  (side*.316,.028,1.263)],[.058,.089,.094,.098],'jersey',14)
    else:
        section(arm,[(x*side,y,z,w,d) for x,y,z,w,d in [
        (.334,.168,.939,.058,.059),(.332,.154,1.002,.069,.063),
        (.335,.154,1.009,.083,.081),(.336,.128,1.049,.072,.075),
        (.341,.087,1.119,.094,.095),(.336,.034,1.179,.087,.092),
        (.329,.01,1.219,.094,.084),(.321,.018,1.244,.084,.077),
        (.295,.005,1.372,.1,.096),(.262,0,1.449,.097,.106),
        (.246,0,1.491,.069,.077),(.242,0,1.512,.041,.044)]],'jersey',12,.016,.066)
    if not jj:
        anatomy(arm,side)
    if speaker:
        leg.tube([(side*.147,0,.153),(side*.145,0,.294),(side*.138,0,.345)],
                 [.059,.072,.071],'rubber',12)
        leg.tube([(side*.138,0,.334),(side*.139,0,.437),(side*.118,0,.667)],
                 [.065,.079,.084],'signal',12)
        section(leg,[(side*x,0,z,w,w*1.08) for x,z,w in [
            (.136,.432,.117),(.14,.466,.122),(.123,.623,.119),
            (.127,.739,.131),(.11,.788,.138),(.104,.879,.122)]],'denim',16,.031,.045)
    else:
        section(leg,[(x*side,y,z,w,d) for x,y,z,w,d in [
        (.152,-.022,.141,.078,.082),(.152,-.018,.198,.094,.092),
        (.152,-.013,.214,.077,.081),(.148,-.011,.236,.088,.093),
        (.145,0,.269,.074,.081),(.144,.018,.387,.082,.098),
        (.14,.043,.474,.085,.09),(.14,.04,.502,.098,.107),
        (.138,.032,.532,.087,.092),(.132,.034,.561,.103,.103),
        (.12,.015,.728,.115,.134),(.11,0,.851,.121,.148),
        (.109,0,.923,.109,.129)]],'denim',14,.012,.077)
    x = .151*side
    section(leg,[(x,.051,.004,.091,.167),(x,.051,.045,.094,.171),
                 (x,.053,.068,.093,.169)],'tag' if speaker else 'sole',14)
    section(leg,[(x,.05,.049,.091,.163),(x,.048,.09,.093,.167),
                 (x,.017,.122,.084,.129),(x,-.011,.183,.088,.099),
                 (x,-.012,.221,.085,.085)],'leather',14)
    for i in range(5):
        y,z = .162-i*.019,.116+i*.017
        leg.tube([(x-.047,y-.021,z),(x,y,z+.004),(x+.047,y-.021,z)],[.005]*3,'rubber',5)
    return arm,leg


def portrait():
    cam = scene.camera
    cam.data.lens = 77
    cam.location = (.253,-1.392,1.683)
    cam.rotation_euler = (Vector((0,0,1.591))-cam.location).to_track_quat('-Z','Y').to_euler()
    scene.render.resolution_x = scene.render.resolution_y = 384
    scene.render.film_transparent = True
    scene.render.image_settings.color_mode = 'RGBA'
    scene.render.filepath = str(m.STORY/(m.NAME+'.png'))
    bpy.ops.render.render(write_still=True)


def build():
    atlas()
    cloth = m.material()
    cloth.name = '416 | '+m.NAME
    body = m.Part('torso')
    eyes = m.Part('Ember',(0,.008,1.892)) if speaker else m.Part('Ember')
    if jj:
        cityboy(body)
        head = m.Part('Head',(0,0,1.55))
        curls(head)
    elif speaker:
        radio = busker(body,eyes)
    else:
        vest(body)
    if not jj:
        features(body,eyes)
    torso = body.finish(cloth)
    if jj:
        head.finish(cloth).parent = torso
    else:
        light = bpy.data.materials.new('Platform light')
        light.use_nodes = True
        shader = light.node_tree.nodes['Principled BSDF']
        shader.inputs['Emission Color'].default_value = (0,1,.76,1) if speaker else (.058,.72,1,1)
        shader.inputs['Emission Strength'].default_value = 5
        glow = eyes.finish(light)
        glow.parent = torso
    if speaker:
        player = radio.finish(cloth)
        player.parent = torso
        glow.parent = player
        glow.location = (0,0,0)
    for s in (-1,1):
        arm,leg = outfit(s)
        if not jj:
            arm.finish(cloth).parent = torso
        leg.finish(cloth)
    bpy.context.view_layer.update()
    m.contacts()
    for obj in m.game.objects:
        if obj.name=='Ember':
            continue
        if not concept:
            dec = obj.modifiers.new('Game silhouette','DECIMATE')
            budget = (7350 if obj==torso else 10200) if jj else (9300 if obj==torso else 2350)
            dec.ratio = min(1,budget/len(obj.data.loop_triangles))
            bpy.context.view_layer.objects.active = obj
            bpy.ops.object.modifier_apply(modifier=dec.name)
        obj.select_set(True)
    if not jj:
        glow.select_set(True)
    total = sum(len(o.data.loop_triangles) for o in m.game.objects)
    print(m.NAME,total,flush=True)
    if not concept:
        assert 10000 <= total <= 20000
        bpy.ops.export_scene.gltf(filepath=str(m.STORY/(m.NAME+'.glb')),export_format='GLB',
                                  use_selection=True,export_tangents=True,export_animations=False,
                                  export_vertex_color='ACTIVE',export_image_format='JPEG',export_jpeg_quality=94)
    if concept:
        m.NAME += '_concept'
    base.hide_set(True)
    m.studio()
    if not concept and not (speaker or jj):
        portrait()


if __name__=='__main__':
    build()
