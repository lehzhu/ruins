// Inventory belongs to the simulation. The shop and both input paths read
// the same catalogue. Each stowed slot retains its own ammo and upgrade tier.
export const gear = {
  sidearm: {name:'Sidearm', mag:15, reserve:90, reload:1.9, delay:.22, power:1},
  smg: {name:'SMG', mag:32, reserve:160, reload:1.55, delay:.085, power:.72},
  shotgun: {name:'Shotgun', mag:6, reserve:36, reload:2.35, delay:.82, power:.78},
  sword: {name:'Sword', mag:0, reserve:0, reload:0, delay:.59,power:3},
  flame:{name:'Flamethrower',mag:60,reserve:180,reload:2,delay:.1,power:.85}
};
export const slots=Object.keys(gear);
export const doses = {frenzy:'Frenzy', resistance:'Resistance', invisible:'Invisibility', flare:'Flare'};
export const prices={ammo:75,heal:250,damage:[200,500,1000],flashlight:[250,500,1000,2000,3000],regen:[150,300,500,800,1200],armour:[300,700,1400],smg:300,shotgun:400,sword:250,flame:1800,grenade:300,frenzy:1000,resistance:500,invisible:500,flare:400};
// One tier per player, shared across all equipment slots.
export const beamLevels=[1,1.35,1.7,2.05,2.2,2.35];
export const beamPower=p=>p.light && p.battery>0 ? beamLevels[p.flashLevel??0] : 0;
// Passive battery change per second, excluding temporary power bank charge.
export const batteryRate=p=>p.light ? (p.regenLevel-p.flashLevel)/5 : 1+p.regenLevel/5;
export const armourMax=p=>15+5*p.armourLevel;
export const owns=(p,key)=>p.weapon===key || Object.hasOwn(p.pack,key);
export const starter=key=>({ammo:gear[key].mag,reserve:gear[key].reserve,level:0});

export function equip(p,key) {
  if (!slots.includes(key) || !Object.hasOwn(p.pack,key)) return;
  p.pack[p.weapon]={ammo:p.ammo,reserve:p.reserve,level:p.level};
  Object.assign(p,p.pack[key],{weapon:key,reload:0});
  delete p.pack[key];
}

export function offer(p,key) {
  const current=gear[p.weapon];
  let price=prices[key];
  if (key==='damage') price=prices.damage[p.level];
  if (key==='regen') price=prices.regen[p.regenLevel];
  if (key==='armour') price=prices.armour[p.armourLevel];
  if (key==='flashlight') price=prices.flashlight[p.flashLevel];
  if (key==='ammo') price+=Math.min(100,10*(p.refills[p.weapon]||0));
  if (slots.includes(key)) {
    // Exclude the free sidearm regardless of which slot is active.
    price+=150*Object.keys(p.pack).length;
  }
  let reason='';
  if (Object.hasOwn(doses,key) && p.dose) reason='Carrying a dose';
  if (slots.includes(key) && owns(p,key)) reason='Owned';
  if ((key==='damage'||key==='flashlight'||key==='armour'||key==='regen') && !price) reason='Maxed';
  if (key==='grenade' && p.grenades>=3) reason='Full';
  if (key==='heal' && p.hp>=100) reason='Full';
  if (key==='ammo' && !current.mag) reason='No ammo needed';
  else if (key==='ammo' && p.ammo===current.mag && p.reserve===current.reserve) reason='Full';
  return {price,reason,available:!reason && Number.isFinite(price) && p.points>=price};
}

export function purchase(p,key) {
  const {price,available}=offer(p,key);
  if (!available) return;
  if (slots.includes(key)) {
    p.pack[key]={...starter(key),reserve:0};
    equip(p,key);
  } else if (key==='ammo') {
    const {mag,reserve}=gear[p.weapon];
    const total=p.ammo+p.reserve+mag;
    p.ammo=mag;
    p.reserve=Math.min(reserve,total-mag);
    p.refills[p.weapon]=(p.refills[p.weapon]||0)+1;
    p.reload=0;
  } else if (key==='heal') p.hp=Math.min(100,p.hp+40);
  else if (key==='damage') p.level++;
  else if (key==='regen') p.regenLevel++;
  else if (key==='flashlight') p.flashLevel++;
  else if (key==='armour') { p.armourLevel++; p.armour=armourMax(p) }
  else if (key==='grenade') p.grenades++;
  else if (Object.hasOwn(doses,key)) p.dose=key;
  else return;
  p.points-=price;
}
