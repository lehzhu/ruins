import { maps, burstClearance } from './map.js';

// Project the current scene into the previous camera to get per-pixel
// motion. A viewmodel moves with the camera, so exclude it from that blur.
const T=THREE;
export function createLens(renderer) {
  const buffer=new T.WebGLRenderTarget(1,1,{
    encoding:T.sRGBEncoding,
    depthTexture:new T.DepthTexture(1,1,T.UnsignedIntType),
    minFilter:T.LinearFilter,magFilter:T.LinearFilter
  });
  const screen=new T.Scene();
  const ortho=new T.OrthographicCamera(-1,1,1,-1,0,1);
  const previous=new T.Matrix4(), current=new T.Matrix4();
  const atlas=new T.TextureLoader().load(new URL('../../assets/story/burst.png',import.meta.url).href);
  atlas.minFilter=T.LinearFilter;
  atlas.generateMipmaps=false;
  const uniforms={
    heatCount:{value:0},
    heatStart:{value:Array.from({length:4},()=>new T.Vector3())},
    heatEnd:{value:Array.from({length:4},()=>new T.Vector4())},
    atlas:{value:atlas}, frustum:{value:new T.Vector2()}, fury:{value:0},
    bursts:{value:Array.from({length:8},()=>new T.Vector4())}, burstCount:{value:0},
    burstSizes:{value:new Float32Array(8)}, worldUp:{value:new T.Vector3()},
    picture:{value:buffer.texture}, depths:{value:buffer.depthTexture},
    resolution:{value:new T.Vector2()}, toPrevious:{value:new T.Matrix4()},
    clipPlanes:{value:new T.Vector2()}, shutter:{value:0}, clock:{value:0},
    buskers:{value:new T.Vector3()}, beam:{value:0}, aim:{value:0},
    flares:{value:Array.from({length:4},()=>new T.Vector4())}, flareCount:{value:0}
  };
  const material=new T.ShaderMaterial({
    depthWrite:false,depthTest:false,toneMapped:false,uniforms,
    vertexShader:`
      varying vec2 screenUV;
      void main(){
        screenUV=uv;
        gl_Position=vec4(position.xy,0.,1.);
      }`,
    fragmentShader:fragment
  });
  screen.add(new T.Mesh(new T.PlaneGeometry(2,2),material));
  let ready=false;
  return function expose(scene,camera,dt,light,aim,reset,state,fury,flames,flares){
    uniforms.fury.value=fury;
    renderer.getDrawingBufferSize(uniforms.resolution.value);
    const {x,y}=uniforms.resolution.value;
    if (buffer.width!==x || buffer.height!==y) {
      buffer.setSize(x,y);
      ready=false;
    }
    renderer.setRenderTarget(buffer);
    renderer.render(scene,camera);
    renderer.setRenderTarget(null);
    const scale=Math.tan(T.MathUtils.degToRad(camera.fov*.5));
    uniforms.heatCount.value=flames?.count||0;
    for(let i=0;i<uniforms.heatCount.value;i++){
      const {start,end,power}=flames.streams[i];
      uniforms.heatStart.value[i].copy(start).applyMatrix4(camera.matrixWorldInverse);
      const to=uniforms.heatEnd.value[i];
      to.set(end.x,end.y,end.z,1).applyMatrix4(camera.matrixWorldInverse);
      to.w=power;
    }
    uniforms.flareCount.value=flares?.count||0;
    for(let i=0;i<uniforms.flareCount.value;i++){
      const {position,power}=flares.flares[i];
      const to=uniforms.flares.value[i];
      to.set(position.x,position.y,position.z,1).applyMatrix4(camera.matrixWorldInverse);
      to.w=power;
    }
    uniforms.frustum.value.set(scale*camera.aspect,scale);
    uniforms.burstCount.value=Math.min(8,state.bursts.length);
    uniforms.worldUp.value.set(0,1,0).transformDirection(camera.matrixWorldInverse);
    for(let i=0;i<uniforms.burstCount.value;i++) {
      const b=state.bursts[i];
      const view=uniforms.bursts.value[i];
      view.set(b.x,b.y,b.z,1).applyMatrix4(camera.matrixWorldInverse);
      view.w=state.time-b.time;
      // Scale the entire growth curve uniformly. Even the final smoke
      // frame must fit, without a sudden stop as the burst expands.
      const peak=Math.min(11.4,burstClearance(maps[state.map],b));
      uniforms.burstSizes.value[i]=peak*(8.6+1.4*view.w)/11.4;
    }
    current.multiplyMatrices(camera.projectionMatrix,camera.matrixWorldInverse);
    uniforms.toPrevious.value.copy(current).invert().premultiply(previous);
    uniforms.clipPlanes.value.set(camera.near,camera.far);
    uniforms.shutter.value=ready && !reset && dt>0 ? Math.min(1.6,.028/dt) : 0;
    uniforms.aim.value=aim;
    uniforms.beam.value=light;
    // Local spill from the PATH performance light, never a global fog lift.
    const stage=uniforms.buskers.value;
    if (state.map===0) stage.set(-12.73,2.35,3.5).applyMatrix4(camera.matrixWorldInverse);
    else stage.set(0,0,1000);
    uniforms.clock.value+=dt;
    renderer.render(screen,ortho);
    previous.copy(current);
    ready=true;
  };
}

const fragment=`
  varying vec2 screenUV;
  uniform sampler2D picture, depths, atlas;
  uniform vec2 frustum;
  uniform float fury;
  uniform int burstCount,heatCount;
  uniform vec3 heatStart[4];
  uniform vec4 heatEnd[4];
  uniform vec4 bursts[8];
  uniform float burstSizes[8];
  uniform vec3 worldUp;
  uniform vec2 resolution, clipPlanes;
  uniform mat4 toPrevious;
  uniform float clock, shutter, beam, aim;
  uniform vec3 buskers;
  uniform int flareCount;
  uniform vec4 flares[4];

  float noise(vec2 p){
    vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float distanceAt(float depth){
    return clipPlanes.x*clipPlanes.y/mix(clipPlanes.y,clipPlanes.x,depth);
  }
  vec2 velocity(vec2 uv, float depth) {
    vec4 last=toPrevious*vec4(uv*2.-1.,depth*2.-1.,1.);
    vec2 shift=(last.xy/max(.001,last.w)*.5+.5-uv)*shutter;
    return shift*min(1.,.083/max(length(shift),.0001));
  }
  vec3 movingPicture(vec2 uv,vec2 shift) {
    vec3 c=texture2D(picture,uv).rgb;
    if (length(shift*resolution)>1.) {
      for (int i=1;i<10;i++) c+=texture2D(picture,uv+shift*float(i)/9.).rgb;
      c/=10.;
    }
    return c;
  }
  void main(){
    vec2 p=screenUV*2.-1.;
    float rr=dot(p,p);
    // Overscan keeps the centre of the sight pinned while walls bow out.
    vec2 bent=p*(1.+(.205-.075*aim)*(rr-1.));
    float line=floor(screenUV.y*resolution.y);
    float frame=floor(clock*30.);
    bent.x+=(noise(vec2(frame,line))-.5)*.0016;
    vec2 uv=bent*.5+.5;
    float depth=texture2D(depths,uv).x;
    float z=distanceAt(depth);
    float hand=1.-smoothstep(.275,.32,z);
    vec2 streak=velocity(uv,depth)*(1.-hand)*(1.-.7*aim);
    vec3 c=movingPicture(uv,streak);
    vec2 fringe=p*(.0009+.0031*rr);
    c.r=mix(c.r,texture2D(picture,uv-fringe).r,.65);
    c.b=mix(c.b,texture2D(picture,uv+fringe).b,.65);

    // Depth gates even emissive signs, animated ad screens and enemy eyes.
    // The near spill is the only visible world light with the torch off.
    vec2 axis=vec2(bent.x*resolution.x/resolution.y,bent.y+.13);
    float cone=1.-smoothstep(.14,.59,length(axis)*(1.-.33*aim));
    float spill=.30*(1.-smoothstep(.36,1.02,z));
    float bounce=.46*(1.-smoothstep(.08,.79,length(axis+vec2(0.,.55))));
    float reach=max(1.,beam);
    float lit=min(1.,beam)*max(cone,bounce)*(1.-smoothstep(1.85,3.45,z/reach));
    float visibility=mix(max(spill,.92*lit),.77,hand);
    float stageDistance=distance(vec3(bent*frustum,-1.)*z,buskers);
    visibility=max(visibility,.78*(1.-smoothstep(1.1,1.85,stageDistance))*(1.-smoothstep(2.6,3.45,z))*(1.-hand));
    // A road flare opens the exposure around itself in every direction,
    // far past the beam, and blooms wherever it is not behind a surface.
    float flareLit=0.;
    vec3 bloom=vec3(0.);
    if(flareCount>0){
      vec3 sight=vec3(bent*frustum,-1.);
      vec3 heading=normalize(sight);
      for(int i=0;i<4;i++){
        if(i>=flareCount)break;
        vec3 f=flares[i].xyz;
        float power=flares[i].w;
        flareLit=max(flareLit,power*(1.-smoothstep(5.,23.,distance(sight*z,f))));
        if(f.z<-.03 && z>-f.z-.12){
          float off=length(cross(heading,f));
          float core=.035+.011*length(f);
          bloom+=power*(vec3(1.,.78,.6)*core*core/(off*off+core*core)+vec3(1.,.17,.04)*.42*exp(-off/(core*6.)));
        }
      }
      visibility=max(visibility,.93*flareLit);
    }
    c=pow(max(c,vec3(0.)),vec3(mix(1.10,.88,hand)))*visibility;
    c*=mix(vec3(.54,.74,1.12),vec3(.98,1.,.98),max(max(lit,hand),flareLit));
    c+=bloom+flareLit*flareLit*vec3(.03,.006,.002)*(1.-hand);
    c+=beam*cone*vec3(.024,.031,.036)*(1.-hand);
    // Shade a continuous warm volume along each stream. Reconstruct the
    // nearest visible surface only, so a wall stops the spill at its face.
    if(heatCount>0){
      vec3 surface=vec3(bent*frustum,-1.)*z;
      float warmth=0.;
      for(int i=0;i<4;i++){
        if(i>=heatCount)break;
        vec3 offset=surface-heatStart[i];
        vec3 axis=heatEnd[i].xyz-heatStart[i];
        float along=clamp(dot(offset,axis)/max(.0001,dot(axis,axis)),0.,1.);
        vec3 delta=offset-axis*along;
        float radius=5.3+1.25*along;
        float falloff=max(0.,1.-length(delta)/radius);
        warmth+=heatEnd[i].w*falloff*falloff;
      }
      vec4 scenePixel=texture2D(picture,uv);
      float hot=clamp((1.-scenePixel.a)*1.6,0.,1.);
      vec3 warm=vec3(1.,.385,.091)*min(1.15,warmth)*(1.-.74*hand);
      c+=warm*(.105+scenePixel.rgb*1.58);
      // Recover saturated amber colour from the additive particle layer
      // even where several tongues overlap in the same camera pixel.
      vec3 ember=mix(vec3(1.,.19,.019),vec3(1.,.87,.34),smoothstep(.41,.98,1.-scenePixel.a));
      c=mix(c,max(ember,c*vec3(1.,.51,.19)),hot);
    }
    if(fury>0.) {
      float red=smoothstep(.02,1.3,rr);
      vec3 dim=texture2D(picture,uv).rgb*.50;
      c=max(c,dim)*vec3(1.1,.74,.68)+vec3(.07,.002,.001);
      c+=vec3(.52,.015,.01)*red*fury;
    }
    // Depth-tested camera-facing ink layered before the CRT. A nearby
    // flash can reveal the scene independently of the battery state.
    vec3 ray=vec3(bent*frustum,-1.);
    for(int i=0;i<8;i++) {
      if(i>=burstCount) break;
      vec3 origin=bursts[i].xyz;
      float age=bursts[i].w;
      float flash=1.-smoothstep(0.,.55,age);
      vec3 delta=ray*z-origin;
      float bounce=1.-smoothstep(0.,11.,length(delta));
      c+=flash*bounce*vec3(1.,.37,.09)*(.35+1.6*texture2D(picture,uv).rgb)*(1.-hand);
      // Raise the square in world space. Counter camera roll so the
      // corners cannot rotate past the ceiling while sprinting.
      float size=burstSizes[i];
      vec3 centre=origin+worldUp*(.5*size);
      if(size<=0. || centre.z>=-.05 || z< -centre.z-.06) continue;
      vec2 up=worldUp.xy/max(length(worldUp.xy),.0001);
      vec2 offset=-ray.xy*centre.z-centre.xy;
      vec2 q=vec2(dot(offset,vec2(up.y,-up.x)),dot(offset,up))/size;
      if(max(abs(q.x),abs(q.y))<.5) {
        float frame=min(15.,floor(age*16./2.));
        vec2 tile=vec2(mod(frame,4.),3.-floor(frame/4.));
        vec4 ink=texture2D(atlas,(tile+.5+q*.996)*.25);
        c=mix(c,ink.rgb,ink.a);
      }
      // Draw fine, ballistic flecks between the stepped ink frames.
      if(age<1.3) {
        vec2 spark=q+vec2(0.,age*age*.3);
        float sector=atan(spark.y,spark.x)*4.77;
        float speed=noise(vec2(floor(sector),origin.y));
        float radius=age*(.28+speed*.4);
        float trail=abs(length(spark)-radius);
        float width=abs(fract(sector)-.5)*max(.01,length(spark));
        float ember=(1.-smoothstep(.003,.019,width))*(1.-smoothstep(.001,.048,trail));
        c+=vec3(1.,.54,.12)*ember*(1.-smoothstep(.35,1.3,age));
      }
    }
    // A low-contrast phosphor floor keeps the shadows alive without
    // revealing distant geometry in the dark.
    float scan=.87+.13*cos(6.2831853*screenUV.y*resolution.y/3.2);
    float scanRoll=.96+.04*cos(screenUV.y*39.+clock*5.);
    float grain=noise(gl_FragCoord.xy+vec2(frame,frame*.77))-.5;
    c=c*scan*scanRoll+vec3(.009,.013,.018)+grain*(.032+.068*visibility);
    c*=1.-smoothstep(.53,1.91,rr)*.92;
    c*=1.-smoothstep(.945,1.01,max(abs(bent.x),abs(bent.y)));
    gl_FragColor=vec4(c,1.);
  }
`;
