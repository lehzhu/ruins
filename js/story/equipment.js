// Inventory belongs to the simulation. The shop and both input paths read
// the same catalogue. Each stowed slot retains its own ammo and upgrade tier.
export const gear = {
  sidearm: {name:'Sidearm', mag:15, reserve:90, reload:1.9, delay:.22, power:1},
  smg: {name:'SMG', mag:32, reserve:160, reload:1.55, delay:.085, power:.72},
  shotgun: {name:'Shotgun', mag:6, reserve:36, reload:2.35, delay:.82, power:.78},
  sword: {name:'Sword', mag:0, reserve:0, reload:0, delay:.59, power:3}
};
export const slots=Object.keys(gear);
export const doses = {frenzy:'Frenzy', resistance:'Resistance', invisible:'Invisibility'};
export const prices={ammo:150,heal:250,damage:[600,1200,2000],smg:900,shotgun:1200,sword:750,grenade:300,frenzy:4000,resistance:500,invisible:500};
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
  const price=key==='damage'?prices.damage[p.level]:prices[key];
  let reason='';
  if (Object.hasOwn(doses,key) && p.dose) reason='Carrying a dose';
  if (slots.includes(key) && owns(p,key)) reason='Owned';
  if (key==='damage' && !price) reason='Maxed';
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
    p.pack[key]=starter(key);
    equip(p,key);
  } else if (key==='ammo') {
    p.ammo=gear[p.weapon].mag;
    p.reserve=gear[p.weapon].reserve;
    p.reload=0;
  } else if (key==='heal') p.hp=Math.min(100,p.hp+40);
  else if (key==='damage') p.level++;
  else if (key==='grenade') p.grenades++;
  else if (Object.hasOwn(doses,key)) p.dose=key;
  else return;
  p.points-=price;
}
