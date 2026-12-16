// One tiling field for every infected mesh. Bake the creases and pores once
// so changing the beam direction only costs three texture samples per pixel.
const T = THREE;
function makeRelief() {
  const size = 512, count = size*size;
  const height = new Float32Array(count);
  const rgba = new Uint8ClampedArray(count*4);
  let seed = 2067;
  const random = () => (seed=seed*16807%2147483647)/2147483647;
  const smooth = t => t*t*(3-2*t);
  const mix = (a,b,t) => a+(b-a)*t;
  const noise = Float32Array.from({length:count}, random);
  function sample(x,y,n) {
    x*=n; y*=n;
    const i=Math.floor(x), j=Math.floor(y), mask=n-1;
    const a=(j&mask)*n, b=((j+1)&mask)*n;
    const u=i&mask, v=(i+1)&mask, f=smooth(x-i);
    return mix(mix(noise[a+u],noise[a+v],f),mix(noise[b+u],noise[b+v],f),smooth(y-j));
  }

  // Distance to a warped cell boundary forms a narrow split with a rounded
  // shoulder. Offset the feature points periodically across the tile edges.
  function cells(n) {
    const ox=Float32Array.from({length:n*n},random);
    const oy=Float32Array.from({length:n*n},random);
    return (x,y) => {
      x*=n; y*=n;
      const u=Math.floor(x), v=Math.floor(y);
      let first=8, second=8;
      for (let j=v-1;j<=v+1;j++) for (let i=u-1;i<=u+1;i++) {
        const k=((j+n)%n)*n+(i+n)%n;
        const dx=i+.1+.8*ox[k]-x, dy=j+.1+.8*oy[k]-y;
        const d=dx*dx+dy*dy;
        if (d<first) { second=first; first=d }
        else if (d<second) second=d;
      }
      return Math.sqrt(second)-Math.sqrt(first);
    };
  }
  const split=cells(9), pores=cells(27);
  for (let i=0;i<count;i++) {
    const x=(i%size)/size, y=Math.floor(i/size)/size;
    const u=x+.069*sample(x,y,8)+.017*sample(y,x,32)+.004*sample(x,y,128);
    const v=y+.069*sample(y,x,8)+.017*sample(x,y,32)+.004*sample(y,x,128);
    const patch=sample(v,u,4), wear=sample(u,v,16);
    const gap=split(u,v), pore=pores(u,v);
    const crack=(1-smooth(Math.min(1,gap*4.6)))*(.24+.76*wear);
    const pit=(1-smooth(Math.min(1,pore*3.6)))*(.32+.68*patch);
    const grit=sample(x,y,128);
    height[i]=1.8*wear+1.2*sample(u,v,32)+.56*sample(x,y,64)+.35*grit
      +.18*random()-2.8*crack-.84*pit;
    // B is cavity occlusion, A varies the wet film on exposed ridges.
    rgba[4*i+2]=255*(1-1.28*crack)*(1-.51*pit);
    rgba[4*i+3]=255*(.55*patch+.28*grit+.32*wear)*(1-crack);
  }
  for(let i=0;i<count;i++) {
    const x=i%size;
    const dx=height[x===0?i+size-1:i-1]-height[x===size-1?i-size+1:i+1];
    const dy=height[(i+count-size)%count]-height[(i+size)%count];
    rgba[4*i]=128+dx*86;
    rgba[4*i+1]=128+dy*86;
  }
  const texture=new T.DataTexture(new Uint8Array(rgba.buffer),size,size,T.RGBAFormat);
  texture.wrapS=texture.wrapT=T.RepeatWrapping;
  texture.minFilter=T.LinearMipmapLinearFilter;
  texture.magFilter=T.LinearFilter;
  texture.generateMipmaps=true;
  texture.needsUpdate=true;
  return texture;
}
const relief=makeRelief();

export function surfaceDepth(geometry, amount) {
  const values=new Float32Array(geometry.attributes.position.count).fill(amount);
  geometry.setAttribute('surfaceDepth',new T.BufferAttribute(values,1));
  return geometry;
}

// Project in mesh space so the pattern turns with each limb. Blend the
// slopes in a common tangent plane before adding them to the pita normals.
const varyings=`
  varying vec4 vSkin;
  varying vec3 vSkinNormal;
`;
const surface=`
  vec3 n=normalize(vSkinNormal);
  vec3 w=n*n;
  w*=w;
  w/=w.x+w.y+w.z;
  vec4 a=texture2D(reliefMap,vSkin.zy);
  vec4 b=texture2D(reliefMap,vSkin.xz);
  vec4 c=texture2D(reliefMap,vSkin.xy);
  vec2 mask=w.x*a.ba+w.y*b.ba+w.z*c.ba;
  vec3 slope=w.x*vec3(0.,a.g-.5,a.r-.5)
            +w.y*vec3(b.r-.5,0.,b.g-.5)
            +w.z*vec3(c.r-.5,c.g-.5,0.);
  vec3 tangentSlope=slope-n*dot(slope,n);
  float strength=vSkin.w;
  normal=normalize(normal+strength*2.7*(normalMatrix*tangentSlope)/length(normalMatrix*n));
  float cavity=mix(1.,mask.x,strength);
  diffuseColor.rgb*=cavity;
  float film=smoothstep(.11,.76,mask.y)*cavity;
  roughnessFactor=mix(roughnessFactor,mix(.52,.17,film),strength);
`;
export function wetSurface(material) {
  material.onBeforeCompile=shader=>{
    shader.uniforms.reliefMap={value:relief};
    shader.vertexShader=varyings+'attribute float surfaceDepth;\n'+shader.vertexShader
      .replace('#include <begin_vertex>',`#include <begin_vertex>
        vSkin=vec4(position*vec3(1.52,1.94,1.52),surfaceDepth);
        vSkinNormal=normal;`);
    shader.fragmentShader=varyings+'uniform mat3 normalMatrix;\nuniform sampler2D reliefMap;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_maps>','#include <normal_fragment_maps>\n'+surface)
      .replace('#include <lights_physical_fragment>',`#include <lights_physical_fragment>
        // Recessed parts of the mouth and sockets receive very little reflected light.
        float exposed=mix(.05,1.,smoothstep(0.,.18,strength));
        material.specularColor*=exposed*cavity*(1.+strength*film*2.8);`);
  };
  return material;
}
