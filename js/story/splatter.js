// Reconstruct the spray at the simulation clock so clients see the same droplets.
export function splatter(scene) {
  const T = THREE;
  const capacity = 1152;
  const material = new T.MeshBasicMaterial({toneMapped:false});
  const spray = new T.InstancedMesh(new T.IcosahedronGeometry(1,0), material, capacity);
  spray.name = 'Sauce and garnish';
  spray.frustumCulled = false;
  spray.instanceMatrix.setUsage(T.DynamicDrawUsage);
  // r128 lazily allocates colors from count, which starts at zero here.
  spray.instanceColor=new T.InstancedBufferAttribute(new Float32Array(capacity*3),3);
  spray.count = 0;
  spray.visible = false;
  scene.add(spray);

  const tint = hex => new T.Color(hex).convertSRGBToLinear();
  const sauce = [0xff3413,0xd91d0d,0xff5222,0xed210c,0xb71508].map(tint);
  const greens = [0x91cf35,0x41922d].map(tint);
  const garlic = tint(0xffefbb);
  const orange = tint(0xff8a0a);
  const stain = tint(0x951905);
  const pose = new T.Object3D(), velocity = new T.Vector3(), axis = new T.Vector3(0,1,0);
  let count, seed;
  function random() {
    seed = (Math.imul(seed,1664525)+1013904223) >>> 0;
    return seed / 4294967296;
  }
  function paint(color,x,y,z,w,h,d) {
    pose.position.set(x,y,z);
    pose.scale.set(w,h,d);
    pose.updateMatrix();
    spray.setMatrixAt(count,pose.matrix);
    spray.setColorAt(count++,color);
  }
  // Settled drops spread on contact, then recede before the event expires.
  function settle(color,x,y,z,r,ratio,angle,age) {
    const size = r * Math.min(1, .55+age*5) * Math.min(1,(4-age)*.85);
    if (size <= 0) return;
    pose.rotation.set(0,angle,0);
    paint(color,x,y+.006,z,size,.004,size*ratio);
  }

  return function update(state) {
    count = 0;
    const hits = state.impacts || [];
    for (let i=hits.length-1; i>=0 && count<capacity; --i) {
      const hit = hits[i];
      const age = state.time-hit.time;
      if (age<0 || age>5.5 || hit.map!=null && hit.map!==state.map) continue;
      const floor = Number.isFinite(hit.ground) ? hit.ground : 0;
      const height = Math.max(.02,hit.y-floor);
      const force = Math.min(2, Math.max(.35,hit.scale || 1)) * (hit.fatal ? 1.32 : 1);
      const dx = hit.dx || 0, dz = hit.dz || 0;
      seed = (Math.floor(hit.time*1000) ^ Math.imul(hit.id|0,2654435761) ^
              Math.imul(state.map|0,374761393) ^ Math.floor(hit.x*8192)) >>> 0;
      // Choose once per impact so the same sauce lands on every client.
      const spicy = random()<.28;
      const sauceAt = n => n%3===1 ? garlic : spicy && n%3===2 ? orange : sauce[n%5];
      const amount = Math.ceil(21*force);
      for (let j=0; j<amount && count<capacity; ++j) {
        // Consume the same random sequence whether airborne or settled.
        const angle = random()*Math.PI*2;
        const speed = (.48+random()*2.45)*Math.sqrt(force);
        const forward = (random()*3.7-.75)*Math.sqrt(force);
        const vx = Math.cos(angle)*speed + dx*forward;
        const vz = Math.sin(angle)*speed + dz*forward;
        const vy = random()*5.3-1.55;
        const radius = (.017+random()**2*.043)*Math.sqrt(force);
        const landing = (vy+Math.sqrt(vy*vy+24*height))/12;
        const time = Math.min(landing,age);
        const x = hit.x+vx*time, z = hit.z+vz*time;
        const leaf = j%8===2, clove = j%9===3;
        const color = leaf ? greens[j%3 ? 0 : 1] : clove ? garlic : sauceAt(j);
        if (age >= landing) {
          settle(leaf || color===garlic || color===orange ? color : stain,x,floor,z,
                 radius*(clove || leaf ? .85 : 1.86),.55+radius*3,angle,age-landing);
        } else {
          const y = floor+height+vy*time-6*time*time;
          if (leaf || clove) {
            pose.rotation.set(angle+age*13,angle*3,age*21);
            paint(color,x,y,z,radius*.68,radius*1.24,radius*(leaf?.19:.56));
          } else {
            velocity.set(vx,vy-12*time,vz);
            const stretch = 1+velocity.length()*.29;
            pose.quaternion.setFromUnitVectors(axis,velocity.normalize());
            paint(color,x,y,z,radius*.86,radius*stretch,radius*.86);
          }
        }
      }
      const fall = Math.sqrt(height/6);
      if (age>fall) {
        for(let n=0; n<6 && count<capacity; ++n) {
          const theta = random()*Math.PI*2, spread = n===0 ? 0 : random()*.18*force;
          settle(sauceAt(n),hit.x+dx*.19+Math.sin(theta)*spread,floor,
            hit.z+dz*.19+Math.cos(theta)*spread,(n ? .09 : .155)*force,.81,theta,age-fall);
        }
      }
    }
    spray.visible = count>0;
    spray.count = count;
    if (count) {
      spray.instanceMatrix.needsUpdate = true;
      spray.instanceColor.needsUpdate = true;
    }
  };
}
