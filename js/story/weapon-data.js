// Presentation data for the PATH 2067 weapons: model mounts and moving parts,
// recoil springs, reload timelines and layered sound recipes. Plain values
// only, so another engine can re-implement them. Gameplay numbers live in
// equipment.js and sim.js and are not repeated here, except reload durations,
// which tools/weapons-test.mjs checks against the simulation.
//
// Spaces
//   model  metres, origin at the top centre of the rear sight, -Z to the muzzle
//   rig    the camera-space viewmodel group (root scale 0.45). The gun, the
//          firing hand and the off hand are its children. model -> rig is
//          `at + scale * p`. The sight line sits at rig y = 0.098, x = 0.
// Tracks are lists of keys [seconds, ...values, ease?]. `gun` is an additive
// rig offset [x,y,z, pitch,yaw,roll]; `off` is the off hand's rig pose with
// the same six values; part tracks are 0..1 of the part's travel or angle.
// Eases: lin, in, out, io (default), back (overshoot), step.
// Cues are [seconds, sound or 'eject', {nudge:[pitch,yaw,roll], kick:{...}}].
// `nudge` is a camera impulse (see `camera`), `kick` an impulse on the gun springs.

// ---------------------------------------------------------------- base ----
export const rig={scale:.45, sightY:.098, stowed:[-.2,-.46,.2,.3,0,.5]};
// Idle weight: breathing, and a spring that drags the gun behind the camera.
export const idle={breath:[.0035,2], lag:{k:95,c:13,yaw:.05,pitch:.04,limit:.06}};
// Camera nudges are velocity impulses on this spring: value x gain, in rad/s.
export const camera={k:220,c:19,gain:6};

// Hand centre for a magazine `d` travels out of a well, in rig space.
const along=(origin,axis,d)=>origin.map((v,i)=>+(v+axis[i]*d).toFixed(4));

// ------------------------------------------------------------- sidearm ----
// Full-size hammer-fired 9 mm service pistol, steel frame, walnut panels.
const pistolWell=[0,-.011,.042], pistolAxis=[0,-.972,.235];
const pm=(d,rot=[.1,-.35,.7])=>[...along(pistolWell,pistolAxis,.062+d*.15),...rot];
const pistolUp=[-.12,.1,-.05,.45,.3,-.5];
const sidearm={
  model:{
    file:'sidearm.glb', scale:1.15, at:[0,.098,.03],
    sightLine:{rear:[0,0,0],front:[0,0,-.166]},
    muzzle:[0,-.014,-.181], eject:[.012,-.006,-.058], grip:[0,-.095,.005],
    hide:['Casing'],
    parts:{
      slide:{node:'Slide',axis:[0,0,1],travel:.042},
      mag:{node:'Magazine',axis:[0,-.972,.235],travel:.13},
      magTilt:{node:'Magazine',hinge:[1,0,0],angle:1},
      trigger:{node:'Trigger',hinge:[1,0,0],angle:.3},
      hammer:{node:'Hammer',hinge:[1,0,0],angle:.85},
      stop:{node:'SlideStop',hinge:[1,0,0],angle:-.16},
      release:{node:'MagRelease',axis:[1,0,0],travel:.0012}
    },
    held:{node:'Magazine',at:[0,.062,-.015]},
    brass:{node:'Casing',velocity:[1.5,1.25,.35],spin:[9,22,14],land:'casing_floor',delay:.45}
  },
  view:{hip:[0,0,0,0,0,0], ads:[0,0,0,0,0,0], hand:[0,0,0], rest:null, flash:.3},
  lockOpen:{slide:1,stop:1}, idleParts:{hammer:1},
  recoil:{
    z:{k:420,c:24,hit:1.5}, y:{k:300,c:20,hit:.34}, pitch:{k:330,c:19,hit:5.2},
    yaw:{k:260,c:18,hit:.9,random:true}, roll:{k:240,c:15,hit:1.3,random:true},
    camera:[.05,.012,.02], ads:.55
  },
  fire:{
    duration:.2,
    tracks:{
      slide:[[0,0],[.03,1,'out'],[.09,0,'in']],
      hammer:[[0,1],[.008,0,'lin'],[.03,0],[.05,1,'out']],
      trigger:[[0,1],[.06,1],[.16,0]]
    },
    cues:[[.035,'eject']]
  },
  reload:{
    tactical:{
      duration:1.9,
      tracks:{
        gun:[[0,0,0,0,0,0,0],[.22,...pistolUp],[.34,-.12,.088,-.05,.43,.3,-.5],[.47,-.12,.108,-.05,.48,.3,-.52,'out'],
          [1.16,...pistolUp],[1.5,...pistolUp],[1.78,.004,-.006,0,-.035,-.01,.03],[1.9,0,0,0,0,0,0]],
        off:[[0,...rig.stowed],[.16,...rig.stowed],[.32,...pm(0),'out'],[.5,...pm(1.05),'in'],[.78,...rig.stowed],[.86,...rig.stowed],
          [1.1,...pm(1.15),'out'],[1.2,...pm(.42)],[1.235,...pm(.5)],[1.27,...pm(0),'in'],[1.37,...pm(.16),'out'],[1.62,...rig.stowed]],
        held:[[0,0],[.32,1,'step'],[.8,0,'step'],[.84,1,'step'],[1.27,0,'step']],
        magOut:[[0,0],[.32,1,'step'],[1.27,0,'step']],
        release:[[0,0],[.1,1],[.2,1],[.3,0]]
      },
      cues:[[.1,'mag_release'],[.33,'pistol_mag_out',{kick:{y:.25,pitch:.6}}],[.74,'cloth'],[.9,'cloth'],[1.2,'mag_slide'],
        [1.27,'pistol_mag_in',{nudge:[.07,.01,-.03],kick:{y:.9,pitch:1.6,roll:-.8}}],[1.74,'grip']]
    },
    empty:{
      duration:1.9,
      tracks:{
        gun:[[0,0,0,0,0,0,0],[.12,-.05,.05,.03,.46,.16,-.3,'out'],[.24,-.07,.08,.05,.36,.22,-.62,'out'],[.5,...pistolUp],
          [1.1,...pistolUp],[1.36,-.01,.02,.01,.1,.04,-.08],[1.47,-.006,.012,.006,.06,.02,-.05],[1.76,.003,-.006,0,-.03,-.008,.02],[1.9,0,0,0,0,0,0]],
        off:[[0,...rig.stowed],[.34,...rig.stowed],[.72,...pm(1.2),'out'],[.86,...pm(.42)],[.93,...pm(.52)],[.98,...pm(0),'in'],
          [1.08,...pm(.16),'out'],[1.34,...rig.stowed]],
        held:[[0,1],[.98,0,'step']],
        magOut:[[0,0],[.44,1,'step'],[.98,0,'step']],
        mag:[[0,0],[.1,0],[.2,.5,'in'],[.44,4.5,'in'],[.98,0,'step']],
        magTilt:[[0,0],[.12,0],[.44,.8,'in'],[.98,0,'step']],
        release:[[0,0],[.08,1],[.2,1],[.3,0]],
        slide:[[0,1],[1.43,1],[1.465,0,'in']],
        stop:[[0,1],[1.4,1],[1.44,0,'in']]
      },
      cues:[[.08,'mag_release'],[.14,'pistol_mag_drop'],[.5,'cloth'],[.66,'mag_floor'],[.9,'mag_slide'],
        [.98,'pistol_mag_in',{nudge:[.07,.01,-.03],kick:{y:.9,pitch:1.6,roll:-.8}}],
        [1.44,'slide_release',{nudge:[-.05,0,.02],kick:{z:-1.1,pitch:-1.5}}],[1.76,'grip']]
    }
  }
};

// ----------------------------------------------------------------- smg ----
// 9 mm submachine gun: tubular receiver, forward charging handle, curved
// 32-round magazine, stock retracted. The off hand lives on the handguard.
const smgRest=[-.012,-.01,-.28,.1,.25,1.15];
const smgWell=[0,-.092,-.1425], smgAxis=[0,-.99,-.12], smgGrab=[.1,-.35,.7];
const sm=d=>[...along(smgWell,smgAxis,.035+d*.23),...smgGrab];
// Hand on the charging handle, `d` of its travel towards the shooter.
const sh=d=>[-.062,.052,+(-.345+d*.1012).toFixed(4),0,.2,1.25];
const smgUp=[-.03,.035,.03,.2,.14,-.42];
const smg={
  model:{
    file:'smg.glb', scale:1.15, at:[0,.098,.03],
    sightLine:{rear:[0,0,0],front:[0,0,-.343]},
    muzzle:[0,-.05,-.398], eject:[.022,-.031,-.115], grip:[0,-.14,.028],
    hide:['Casing'],
    parts:{
      bolt:{node:'Bolt',axis:[0,0,1],travel:.045,hideAbove:.35},
      mag:{node:'Magazine',axis:[0,-.99,-.12],travel:.2},
      magTilt:{node:'Magazine',hinge:[1,0,0],angle:1},
      trigger:{node:'Trigger',hinge:[1,0,0],angle:.3},
      handle:{node:'ChargingHandle',axis:[0,0,1],travel:.088},
      handleLock:{node:'ChargingHandle',hinge:[0,0,1],angle:-.75},
      release:{node:'MagRelease',hinge:[1,0,0],angle:.25}
    },
    held:{node:'Magazine',at:[0,.035,.004]},
    brass:{node:'Casing',velocity:[1.7,1.0,.2],spin:[11,25,16],land:'casing_floor',delay:.42}
  },
  view:{hip:[.01,-.012,.03,0,0,0], ads:[0,0,0,0,0,0], hand:[0,-.062,.02], rest:smgRest, flash:.24},
  lockOpen:null,
  recoil:{
    z:{k:520,c:30,hit:.95}, y:{k:340,c:24,hit:.16}, pitch:{k:380,c:24,hit:2.1},
    yaw:{k:300,c:20,hit:.7,random:true}, roll:{k:280,c:18,hit:.9,random:true},
    camera:[.022,.012,.014], ads:.6
  },
  fire:{
    duration:.085,
    tracks:{bolt:[[0,0],[.022,1,'out'],[.06,0,'in']],trigger:[[0,1],[.08,1]]},
    cues:[[.02,'eject']]
  },
  reload:{
    tactical:{
      duration:1.55,
      tracks:{
        gun:[[0,0,0,0,0,0,0],[.2,...smgUp],[.3,-.03,.027,.03,.18,.14,-.42],[.42,-.03,.045,.03,.23,.14,-.44,'out'],[.9,...smgUp],
          [1.18,...smgUp],[1.42,.003,-.006,0,-.03,-.008,.03],[1.55,0,0,0,0,0,0]],
        off:[[0,...smgRest],[.26,...sm(0),'out'],[.42,...sm(1),'in'],[.62,...rig.stowed],[.66,...rig.stowed],[.86,...sm(1.05),'out'],
          [.93,...sm(.3)],[.97,...sm(0),'in'],[1.05,...sm(.12),'out'],[1.32,...smgRest]],
        held:[[0,0],[.26,1,'step'],[.63,0,'step'],[.65,1,'step'],[.97,0,'step']],
        magOut:[[0,0],[.26,1,'step'],[.97,0,'step']],
        release:[[0,0],[.22,1],[.3,1],[.4,0]]
      },
      cues:[[.22,'mag_release'],[.27,'smg_mag_out',{kick:{y:.3,pitch:.5}}],[.56,'cloth'],[.72,'cloth'],[.9,'mag_slide'],
        [.97,'smg_mag_in',{nudge:[.06,.01,-.025],kick:{y:1,pitch:1.4,roll:-.7}}],[1.36,'grip']]
    },
    empty:{
      duration:1.55,
      tracks:{
        gun:[[0,0,0,0,0,0,0],[.14,-.01,.01,.01,.06,.04,-.12],[.26,-.012,.004,.03,.1,.05,-.16,'in'],[.42,...smgUp],[.98,...smgUp],
          [1.12,-.012,.012,.008,.07,.05,-.14],[1.2,-.012,.012,.008,.07,.05,-.14],[1.42,.003,-.006,0,-.03,-.008,.03],[1.55,0,0,0,0,0,0]],
        off:[[0,...smgRest],[.14,...sh(0),'out'],[.26,...sh(1),'in'],[.32,...sh(1)],[.44,...sm(0),'out'],[.52,...sm(.5),'in'],[.66,...rig.stowed],
          [.86,...sm(1.05),'out'],[.91,...sm(.3)],[.95,...sm(0),'in'],[1.0,...sm(.1),'out'],[1.14,...sh(1),'io'],[1.17,...sh(.85),'in'],
          [1.24,...sh(.5),'out'],[1.42,...smgRest]],
        held:[[0,0],[.67,1,'step'],[.95,0,'step']],
        magOut:[[0,0],[.74,1,'step'],[.95,0,'step']],
        mag:[[0,0],[.44,0],[.52,.5,'in'],[.74,4,'in'],[.95,0,'step']],
        magTilt:[[0,0],[.5,0],[.74,-.7,'in'],[.95,0,'step']],
        release:[[0,0],[.42,1],[.5,1],[.6,0]],
        handle:[[0,0],[.14,0],[.26,1,'in'],[1.165,1],[1.2,0,'in']],
        handleLock:[[0,0],[.26,0],[.31,1,'out'],[1.14,1],[1.165,0,'in']],
        bolt:[[0,0],[.14,0],[.26,1,'in'],[1.17,1],[1.21,0,'in']]
      },
      cues:[[.15,'smg_bolt_back',{kick:{z:.5}}],[.3,'smg_bolt_lock',{nudge:[.015,0,.01]}],[.42,'mag_release'],[.45,'smg_mag_out',{kick:{y:.3,pitch:.5}}],
        [.6,'cloth'],[.88,'mag_slide'],[.92,'mag_floor'],[.95,'smg_mag_in',{nudge:[.06,.01,-.025],kick:{y:1,pitch:1.4,roll:-.7}}],
        [1.165,'smg_bolt_slap',{nudge:[-.07,-.02,.04],kick:{z:-1.4,pitch:-1.8,roll:1.2}}],[1.4,'grip']]
    }
  }
};

// ------------------------------------------------------------- shotgun ----
// 12-gauge pump-action, walnut furniture, bead sight.
const pumpRest=[0,-.02,-.52,.1,.25,1.15];
const pumpBack=[0,-.02,-.4188,.1,.25,1.15];
const sgTilt=[-.05,.06,.05,.22,.2,-.85];
// Off hand under the loading port: waiting low, presenting the shell, thumbing it home.
const sgLow=[.0,-.13,-.1,0,-.3,.8], sgPort=[0,-.045,-.13,0,-.3,.8], sgIn=[0,-.028,-.165,-.1,-.3,.8];
const shotgun={
  model:{
    file:'shotgun.glb', scale:1.15, at:[0,.098,-.06],
    sightLine:{rear:[0,0,0],front:[0,0,-.612]},
    muzzle:[0,-.02,-.625], eject:[.024,-.024,-.12], grip:[0,-.072,.035],
    hide:['Shell'],
    parts:{
      pump:{node:'Pump',axis:[0,0,1],travel:.088},
      bolt:{node:'Bolt',axis:[0,0,1],travel:.07,hideAbove:.3},
      lifter:{node:'Lifter',hinge:[1,0,0],angle:-.35},
      trigger:{node:'Trigger',hinge:[1,0,0],angle:.3}
    },
    held:{node:'Shell',at:[0,.062,-.02]},
    brass:{node:'Shell',velocity:[1.5,.8,.25],spin:[6,14,9],land:'shell_floor',delay:.5}
  },
  view:{hip:[.005,-.02,.05,0,0,0], ads:[0,0,-.1,0,0,0], hand:[0,.012,-.07], rest:pumpRest, ride:{part:'pump',axis:[0,0,1],travel:.1012}, flash:.42},
  lockOpen:null,
  recoil:{
    z:{k:230,c:19,hit:2.6}, y:{k:210,c:17,hit:.7}, pitch:{k:190,c:15,hit:7.5},
    yaw:{k:200,c:15,hit:1.4,random:true}, roll:{k:170,c:13,hit:2.2,random:true},
    camera:[.11,.02,.035], ads:.7
  },
  // The pump is worked after every shot, inside the simulated 0.82 s delay.
  fire:{
    duration:.66,
    tracks:{
      pump:[[0,0],[.19,0],[.3,1,'in'],[.35,1],[.46,0,'in']],
      bolt:[[0,0],[.19,0],[.3,1,'in'],[.35,1],[.46,0,'in']],
      trigger:[[0,1],[.12,1],[.2,0]],
      gun:[[0,0,0,0,0,0,0],[.19,0,0,0,0,0,0],[.3,.004,-.012,.03,.05,.01,-.07,'in'],[.36,.004,-.01,.028,.045,.01,-.06],
        [.46,-.002,.006,-.02,-.035,0,.035,'in'],[.66,0,0,0,0,0,0,'out']]
    },
    cues:[[.2,'pump_back'],[.3,'eject',{nudge:[.02,0,.012],kick:{z:.9,pitch:.8}}],[.45,'pump_forward',{nudge:[-.028,0,-.012],kick:{z:-1.3,pitch:-1.2}}]]
  },
  // Shell by shell in a fixed 2.35 s. weapon-kit `assemble` plays the intro,
  // one `shell` segment per round to load (stretched between min and max),
  // then `outro`, or `pump` when the gun was dry. Segment keys are relative.
  reload:{
    duration:2.35,
    intro:{duration:.34,
      tracks:{gun:[[0,0,0,0,0,0,0],[.3,...sgTilt]],off:[[0,...pumpRest],[.15,-.1,-.3,-.2,.2,0,.8],[.34,...sgLow]],held:[[0,0],[.16,1,'step']]},
      cues:[[.06,'cloth'],[.26,'grip']]},
    shell:{duration:.3,min:.22,max:.4,
      tracks:{
        off:[[0,...sgLow],[.13,...sgPort,'out'],[.2,...sgIn,'in'],[.3,...sgLow]],
        held:[[0,1],[.2,0,'step'],[.27,1,'step']],
        lifter:[[0,0],[.13,1],[.22,0]],
        gun:[[0,...sgTilt],[.19,...sgTilt],[.215,-.05,.07,.045,.235,.2,-.86,'out'],[.3,...sgTilt]]
      },
      cues:[[.14,'shell_slide'],[.2,'shell_insert',{nudge:[.012,0,-.004],kick:{y:.35,pitch:.5}}]]},
    outro:{duration:.3,
      tracks:{gun:[[0,...sgTilt],[.2,.003,-.008,0,-.03,-.01,.04],[.3,0,0,0,0,0,0]],off:[[0,...sgLow],[.26,...pumpRest,'out']],held:[[0,0]]},
      cues:[[.2,'grip']]},
    pump:{duration:.58,
      tracks:{
        gun:[[0,...sgTilt],[.17,0,.004,0,.01,0,-.02],[.3,.004,-.012,.03,.05,.01,-.07,'in'],[.34,.004,-.01,.028,.045,.01,-.06],
          [.43,-.002,.006,-.02,-.035,0,.035,'in'],[.58,0,0,0,0,0,0,'out']],
        off:[[0,...sgLow],[.17,...pumpRest,'out'],[.3,...pumpBack,'in'],[.34,...pumpBack],[.43,...pumpRest,'in'],[.58,...pumpRest]],
        held:[[0,0]],
        pump:[[0,0],[.19,0],[.3,1,'in'],[.34,1],[.43,0,'in']],
        bolt:[[0,0],[.19,0],[.3,1,'in'],[.34,1],[.43,0,'in']]
      },
      cues:[[.2,'pump_back'],[.3,'',{nudge:[.02,0,.012],kick:{z:.9,pitch:.8}}],[.42,'pump_forward',{nudge:[-.028,0,-.012],kick:{z:-1.3,pitch:-1.2}}]]}
  }
};

// --------------------------------------------------------------- sword ----
// Poly Haven antique katana scan (assets/props/antique_katana_01.glb).
// The slash is a wind-up to the right, a fast sweep across the view, a
// follow-through and a slow recovery inside the simulated 0.59 s delay.
const sword={
  model:{},
  view:{hip:[0,0,0,0,0,0], ads:[0,0,0,0,0,0], hand:[0,0,0], rest:null, blade:[-.72,.23,.22]},
  slash:{
    duration:.56,
    tracks:{gun:[[0,0,0,0,0,0,0],[.1,.08,.07,.03,-.12,-.28,-.42,'out'],[.24,-.32,-.03,.02,.3,.4,.8,'in'],
      [.33,-.36,-.07,.03,.38,.46,.9,'out'],[.56,0,0,0,0,0,0]]},
    cues:[[.12,'',{nudge:[0,.06,.035]}],[.25,'',{nudge:[.02,-.05,-.03]}]]
  }
};

const recharge={
  duration:2,
  tracks:{
    charge:[[0,0],[.99,.5],[1.78,1],[2,1]],
    gun:[[0,0,0,0,0,0,0],[.45,-.062,.018,-.04,.18,-.26,.36],
         [1.46,-.062,.018,-.04,.18,-.26,.36],[1.77,.012,-.022,0,-.06,0,-.09],[2,0,0,0,0,0,0]]
  },
  cues:[[.14,'solstice_rise'],[1.66,'solstice_chime']]
};
const flame={
  model:{scale:1,at:[0,.027,0],muzzle:[0,0,-.306]},
  view:{hip:[0,-.014,-.026,0,0,0],ads:[0,-.044,-.075,0,0,0],hand:[0,-.026,0],rest:[0,-.052,-.267,.08,.2,1.06],flash:.19},
  fire:{duration:.1,tracks:{pulse:[[0,1],[.06,.92],[.1,.58]]},cues:[[0,'flame_fire']]},
  reload:{tactical:recharge,empty:recharge}
};
export const weapons={sidearm,smg,shotgun,sword,flame};
// Thrown and carried props that are not weapons slots.
export const props={grenade:{
  file:'grenade.glb', scale:1.15, world:1.6,
  // Off hand: up from the belt, cock back, throw, drop away. The grenade leaves the hand at `release`.
  toss:{duration:.4,release:.2,
    tracks:{off:[[0,...rig.stowed],[.1,-.3,-.06,-.02,.2,0,.5,'out'],[.2,-.2,.1,-.4,-.5,0,.3,'in'],[.4,...rig.stowed]]},
    cues:[[.19,'',{nudge:[-.03,.012,0]}]]}
}};

// ================================================================ sound ====
// Master chain (base layer). Everything the story plays runs through one
// compressor and a soft ceiling just under -1 dBFS.
export const mix={
  weapons:.68, legacy:.33,
  compressor:{threshold:-15,knee:10,ratio:3.5,attack:.004,release:.16},
  // Web Audio compressors add their own make-up gain (about +6.4 dB and
  // +1.7 dB for these two settings). `makeup` takes the first back out.
  makeup:.5,
  limiter:{threshold:-3,knee:2,ratio:12,attack:.001,release:.09},
  clip:{knee:.7,ceiling:.885},
  wet:.5
};
// One generated impulse response per location: decay time, pre-delay, the
// lowpass sweep of the tail (bright -> dark, Hz), low-end bloom and slapbacks.
export const rooms=[
  {name:'PATH food court',rt:1.5,pre:.014,bright:3600,dark:500,boom:1.6,rise:.012,level:.5,seed:11,taps:[[.021,.5],[.037,.3],[.058,.22]]},
  {name:'Bloor–Yonge platform',rt:2.7,pre:.022,bright:2600,dark:320,boom:2.4,rise:.03,level:.5,seed:23,taps:[[.045,.45],[.092,.4],[.187,.22]]},
  {name:'Union',rt:3.3,pre:.03,bright:3000,dark:380,boom:2,rise:.05,level:.46,seed:37,taps:[[.06,.35],[.11,.3],[.21,.2]]},
  {name:'TMU / Eaton Centre',rt:2.2,pre:.018,bright:4200,dark:600,boom:1.3,rise:.02,level:.5,seed:53,taps:[[.03,.4],[.07,.3],[.13,.2]]}
];

// Layer fields: wave, at (s), f [from,to] Hz, sweep (s), filter [type, Hz or
// [from,to], Q], a attack (s), d time to -60 dB (s), gain, wet reverb send.
const N=(filter,a,d,gain,extra)=>({wave:'noise',filter,a,d,gain,...extra});
const O=(wave,f,a,d,gain,extra)=>({wave,f,a,d,gain,...extra});
export const sounds={
  wet_step:{vary:{pitch:.16,gain:.13},layers:[
    O('sine',[142,57],.006,.19,.16,{sweep:.08}),
    N(['lowpass',[810,180]],.008,.23,.32,{wet:.2}),
    N(['bandpass',[1250,4200],1],.018,.16,.13,{at:.022,wet:.24}),
    O('sine',[440,970],.004,.061,.035,{at:.065}),
    N(['bandpass',[550,1900],3],.024,.12,.11,{at:.105}),
    O('sine',[730,1450],.002,.04,.018,{at:.15})]},
  maw:{vary:{pitch:.12,gain:.08},layers:[
    O('triangle',[174,39],.003,.42,.52,{sweep:.19}),
    N(['lowpass',[2700,160]],.004,.34,.75,{wet:.23}),
    N(['bandpass',[3600,900],1],.002,.085,.37,{at:.034}),
    N(['bandpass',[600,1900],2],.025,.23,.45,{at:.083}),
    O('sawtooth',[99,48],.017,.52,.21,{at:.045,filter:['lowpass',[980,210]]})]},
  scare:{vary:{pitch:.1,gain:.06},layers:[
    O('sine',[106,32],.004,1.05,.59,{sweep:.28,wet:.28}),
    N(['bandpass',[1900,350],.8],.009,.71,.46,{wet:.52}),
    O('sawtooth',[362,706],.012,.81,.15,{filter:['lowpass',2100],wet:.6}),
    O('triangle',[385,270],.024,1.28,.17,{wet:.65}),
    N(['bandpass',[480,86],2],.08,1.4,.3,{at:.15,wet:.6})]},
  flame_fire:{vary:{pitch:.12,gain:.07},layers:[N(['lowpass',[1350,310]],.022,.145,.32),O('sine',[184,76],.02,.11,.13)]},
  solstice_rise:{layers:[O('sine',[178,720],.43,1.15,.16),N(['bandpass',[280,2600],3],.52,.86,.13)]},
  solstice_chime:{layers:[O('sine',[864,862],.005,.32,.12),O('sine',[1296,1294],.005,.24,.08,{at:.07})]},
  // ---- sidearm: sharp but full ----
  sidearm_fire:{gain:0.9,vary:{pitch:.035,gain:.1},layers:[
    O('sine',[74,46],.002,.16,.9,{sweep:.07,wet:.1,name:'sub'}),
    O('triangle',[230,115],.001,.09,.6,{sweep:.05,wet:.25,name:'body'}),
    N(['lowpass',[700,160]],.001,.075,.9,{wet:.35,name:'punch'}),
    N(['highpass',[1800,4200]],.0005,.045,1.15,{wet:.55,name:'crack'}),
    O('square',[2100,800],.0003,.014,.4,{sweep:.008,name:'snap'}),
    N(['bandpass',2600,5],.001,.028,.2,{at:.04,name:'slide back'}),
    O('triangle',3400,.001,.05,.04,{at:.04,name:'slide ring'}),
    N(['bandpass',1900,4],.001,.03,.16,{at:.085,name:'slide home'}),
    O('sine',[170,120],.001,.03,.12,{at:.085,name:'slide thud'}),
    N(['bandpass',[1250,510],.8],.004,.19,.48,{at:.009,wet:.3,name:'bark'}),
    N(['lowpass',[1900,300]],.01,.52,.23,{at:.055,wet:.75,name:'tail'})]},
  mag_release:{vary:{pitch:.05,gain:.1},layers:[
    O('square',[2400,1800],.0005,.012,.12),N(['bandpass',3800,6],.0005,.015,.16)]},
  pistol_mag_out:{vary:{pitch:.05,gain:.1},layers:[
    N(['bandpass',[1800,900],2],.01,.07,.22),O('sine',[190,120],.002,.05,.25,{at:.02})]},
  pistol_mag_drop:{vary:{pitch:.05,gain:.1},layers:[
    N(['bandpass',[2200,1000],2],.004,.05,.2),O('sine',[210,140],.002,.04,.16)]},
  mag_floor:{gain:0.3,vary:{pitch:.08,gain:.15},layers:[
    O('sine',[140,80],.001,.08,.5,{wet:.3}),N(['bandpass',2400,8],.0005,.05,.3,{wet:.4}),
    O('sine',[130,90],.001,.05,.2,{at:.16}),N(['bandpass',2900,9],.0005,.04,.18,{at:.16,wet:.4}),
    N(['bandpass',3100,9],.0005,.03,.1,{at:.27,wet:.4})]},
  mag_slide:{vary:{pitch:.06,gain:.1},layers:[N(['bandpass',[1200,2600],2],.03,.05,.14)]},
  pistol_mag_in:{gain:0.42,vary:{pitch:.04,gain:.08},layers:[
    O('sine',[150,72],.001,.11,.8,{sweep:.05,wet:.2,name:'thud'}),
    O('triangle',[420,260],.001,.04,.35),
    N(['bandpass',2100,3],.0005,.03,.5,{wet:.2,name:'clack'}),
    N(['highpass',4500],.0003,.012,.25)]},
  slide_release:{gain:0.5,vary:{pitch:.04,gain:.08},layers:[
    N(['bandpass',2400,4],.0005,.02,.35,{name:'stop'}),
    O('sine',[180,85],.001,.1,.85,{at:.022,sweep:.05,wet:.25,name:'slam'}),
    N(['bandpass',1700,3],.0005,.04,.6,{at:.022,wet:.25}),
    O('triangle',2950,.001,.09,.06,{at:.022}),
    N(['highpass',5000],.0003,.012,.3,{at:.022})]},
  cloth:{vary:{pitch:.15,gain:.2},layers:[N(['lowpass',[900,400]],.04,.14,.09)]},
  grip:{vary:{pitch:.1,gain:.15},layers:[N(['lowpass',380],.004,.06,.22),O('sine',[120,90],.002,.05,.18)]},
  casing_floor:{vary:{pitch:.12,gain:.25},layers:[
    O('triangle',5200,.0005,.09,.07,{wet:.4}),O('triangle',7300,.0005,.06,.045),N(['bandpass',6000,10],.0003,.02,.08),
    O('triangle',5600,.0005,.07,.04,{at:.09,wet:.4}),N(['bandpass',6400,10],.0003,.02,.05,{at:.09}),
    O('triangle',5000,.0005,.06,.022,{at:.16})]},

  // ---- SMG: tight and punchy ----
  smg_fire:{gain:0.8,vary:{pitch:.03,gain:.08},layers:[
    O('sine',[66,50],.0015,.1,1.2,{sweep:.04,name:'sub'}),
    O('triangle',[260,150],.001,.05,.65,{sweep:.03,wet:.15,name:'body'}),
    N(['lowpass',[900,220]],.001,.04,.8,{wet:.2,name:'punch'}),
    N(['highpass',[2400,5000]],.0005,.022,.7,{wet:.35,name:'crack'}),
    O('square',[2600,1000],.0003,.01,.22,{sweep:.006,name:'snap'}),
    N(['bandpass',3200,6],.0005,.018,.2,{at:.03,name:'bolt back'}),
    N(['bandpass',2300,5],.0005,.02,.16,{at:.055,name:'bolt home'}),
    N(['bandpass',[1750,840],1.1],.002,.092,.42,{at:.005,name:'rasp'}),
    N(['lowpass',[1200,300]],.008,.22,.16,{at:.008,wet:.6,name:'tail'})]},
  smg_mag_out:{gain:0.6,vary:{pitch:.05,gain:.1},layers:[
    N(['bandpass',[1500,800],2],.008,.09,.3),O('sine',[170,110],.002,.06,.35,{at:.02}),O('square',2000,.0005,.01,.1)]},
  smg_mag_in:{gain:0.45,vary:{pitch:.04,gain:.08},layers:[
    O('sine',[135,66],.001,.12,.85,{sweep:.05,wet:.2,name:'thud'}),
    O('triangle',[380,240],.001,.05,.35),
    N(['bandpass',1800,3],.0005,.035,.55,{wet:.2,name:'clack'}),
    N(['highpass',4000],.0003,.012,.25),
    N(['bandpass',2600,7],.0005,.03,.12,{at:.03,name:'rattle'})]},
  smg_bolt_back:{gain:0.6,vary:{pitch:.04,gain:.08},layers:[
    N(['bandpass',[1400,2600],3],.02,.07,.32,{name:'spring'}),
    O('sine',[160,110],.001,.05,.35,{at:.07}),N(['bandpass',3000,7],.0005,.02,.3,{at:.075})]},
  smg_bolt_lock:{vary:{pitch:.05,gain:.1},layers:[
    N(['bandpass',2800,6],.0005,.022,.34),O('triangle',[520,380],.0005,.03,.2),O('sine',[190,130],.001,.04,.25)]},
  smg_bolt_slap:{gain:0.55,vary:{pitch:.04,gain:.06},layers:[
    O('sine',[150,64],.001,.13,.95,{sweep:.05,wet:.3,name:'slam'}),
    N(['bandpass',1500,2.5],.0005,.045,.7,{wet:.3,name:'clack'}),
    N(['highpass',4200],.0003,.014,.35),
    O('triangle',[2300,2200],.001,.12,.07,{wet:.4,name:'ring'}),
    N(['bandpass',[2600,1400],3],.004,.05,.2,{at:.012,name:'spring'})]},

  // ---- shotgun: the deepest ----
  shotgun_fire:{gain:1,vary:{pitch:.04,gain:.08},layers:[
    O('sine',[56,34],.003,.3,1,{sweep:.16,wet:.15,name:'sub'}),
    O('sine',[44,30],.004,.22,.5,{sweep:.12,name:'floor'}),
    O('triangle',[150,68],.0015,.17,.75,{sweep:.09,wet:.3,name:'body'}),
    N(['lowpass',[520,90]],.002,.24,1,{wet:.5,name:'boom'}),
    N(['highpass',[1300,3000]],.0005,.06,1,{wet:.6,name:'crack'}),
    O('square',[1500,500],.0003,.02,.25,{sweep:.012,name:'snap'}),
    N(['bandpass',[1200,240],.7],.008,.48,.62,{at:.012,wet:.45,name:'roar'}),
    N(['lowpass',[2100,330]],.006,.68,.39,{at:.081,wet:.65,name:'reflection'})]},
  pump_back:{gain:0.55,vary:{pitch:.04,gain:.08},layers:[
    N(['bandpass',[900,1900],2],.012,.06,.4,{name:'bars'}),
    O('sine',[130,64],.001,.11,.9,{at:.06,sweep:.05,wet:.25,name:'stop'}),
    N(['bandpass',1300,3],.0005,.04,.6,{at:.06,wet:.25}),
    N(['highpass',3800],.0003,.012,.25,{at:.06})]},
  pump_forward:{gain:0.6,vary:{pitch:.04,gain:.08},layers:[
    N(['bandpass',[1900,1000],2],.01,.05,.4,{name:'bars'}),
    O('sine',[150,70],.001,.12,1,{at:.05,sweep:.05,wet:.3,name:'lock'}),
    N(['bandpass',1700,3],.0005,.04,.65,{at:.05,wet:.3}),
    O('triangle',1900,.001,.1,.06,{at:.05,wet:.4}),
    N(['highpass',4200],.0003,.012,.25,{at:.05})]},
  shell_slide:{vary:{pitch:.08,gain:.12},layers:[N(['bandpass',[900,1700],2],.012,.04,.2)]},
  shell_insert:{gain:0.7,vary:{pitch:.06,gain:.1},layers:[
    O('sine',[210,120],.001,.05,.5,{name:'detent'}),N(['bandpass',2500,6],.0005,.018,.3),O('triangle',[620,480],.0005,.025,.14)]},
  shell_floor:{gain:0.55,vary:{pitch:.1,gain:.2},layers:[
    O('sine',[520,380],.0005,.05,.2,{wet:.4}),N(['bandpass',3300,9],.0005,.03,.16,{wet:.4}),O('triangle',4100,.0005,.06,.05),
    O('sine',[120,80],.001,.04,.15),
    O('sine',[560,420],.0005,.04,.11,{at:.13,wet:.4}),N(['bandpass',3600,9],.0005,.025,.09,{at:.13}),
    O('sine',[500,400],.0005,.03,.06,{at:.22}),N(['bandpass',3000,9],.0005,.02,.05,{at:.22})]},

  // ---- shared impacts, blades and the grenade ----
  hit:{vary:{pitch:.1,gain:.15},layers:[O('sine',[160,70],.001,.07,.4),N(['lowpass',[1600,400]],.001,.05,.45,{wet:.2})]},
  knife_whoosh:{vary:{pitch:.08,gain:.1},layers:[
    N(['bandpass',[900,3200],2],.05,.12,.32,{wet:.2}),N(['lowpass',[260,140]],.04,.14,.35),O('sine',[110,70],.04,.12,.25)]},
  knife_hit:{gain:0.5,vary:{pitch:.08,gain:.1},layers:[
    O('sine',[130,60],.001,.12,.7,{wet:.2}),N(['lowpass',[1200,300]],.001,.07,.6,{wet:.2}),N(['highpass',3000],.0005,.015,.2)]},
  sword_whoosh:{gain:0.7,vary:{pitch:.07,gain:.1},layers:[
    O('sine',[1390,820],.044,.29,.085,{at:.045,wet:.45,name:'whistle'}),
    N(['bandpass',[600,2400],1.6],.09,.2,.5,{wet:.3,name:'blade air'}),
    N(['lowpass',[300,120]],.08,.22,.55,{name:'low air'}),
    O('sine',[95,52],.06,.22,.5,{name:'push'}),
    N(['highpass',[3000,6000]],.1,.12,.1,{wet:.3,name:'edge'})]},
  sword_hit:{gain:0.75,vary:{pitch:.06,gain:.1},layers:[
    O('sine',[1210,1184],.002,.82,.12,{at:.012,wet:.5,name:'steel'}),
    O('sine',1986,.001,.56,.067,{at:.014,wet:.35}),
    O('sine',[110,48],.001,.2,1,{sweep:.1,wet:.25,name:'thud'}),
    O('triangle',[240,120],.001,.08,.5,{name:'body'}),
    N(['lowpass',[1400,250]],.001,.1,.8,{wet:.35,name:'chop'}),
    O('triangle',3150,.001,.35,.05,{wet:.5,name:'ring'}),O('triangle',4720,.001,.25,.03,{wet:.5}),
    N(['highpass',3500],.0005,.02,.3)]},
  grenade_toss:{vary:{pitch:.06,gain:.1},layers:[
    O('square',2800,.0003,.008,.1),O('triangle',4300,.0005,.08,.04,{wet:.3}),
    N(['bandpass',[700,1800],2],.06,.14,.2,{at:.12}),O('sine',[100,70],.05,.12,.2,{at:.12})]},
  burst:{gain:1,vary:{pitch:.05,gain:.05},layers:[
    N(['bandpass',[1060,165],.65],.009,.82,.56,{at:.032,wet:.4,name:'pressure'}),
    N(['lowpass',[540,95]],.075,2.2,.72,{at:.125,wet:.45,name:'rumble'}),
    ...[.25,.31,.46,.72,.81].map((at,i)=>N(['bandpass',3400-i*520,2],.002,.14,.22-i*.035,{at,wet:.42})),
    O('sine',[60,26],.004,.9,1,{sweep:.35,wet:.3,name:'sub'}),
    O('sine',[38,24],.006,.7,.6,{name:'floor'}),
    O('triangle',[130,45],.002,.3,.6,{sweep:.15,wet:.4,name:'body'}),
    N(['lowpass',[900,60]],.003,.7,1,{wet:.7,name:'boom'}),
    N(['highpass',[1500,3500]],.001,.09,.6,{wet:.6,name:'crack'}),
    N(['bandpass',[2500,700],1],.1,.9,.12,{at:.12,wet:.8,name:'debris'})]}
};
