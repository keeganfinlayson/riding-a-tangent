
/* GPU driving scene. Same coordinates, route evaluator, camera and calculus overlays as Canvas 2D.
   WebGL 1, no dependencies. CPU builds bounded route chunks; GPU handles projection,
   texturing, depth testing and native-resolution rasterization. */
const gpuRoad=(()=>{
 const VS=`attribute vec3 p;attribute vec3 rgb;attribute float material;
 uniform vec3 eye;uniform vec4 view;uniform float aspect;uniform vec3 origin;uniform vec2 tangent;uniform float car;uniform float wheel;uniform float phase;uniform float lift;
 varying mediump vec3 ink;varying mediump vec3 world;varying mediump float mat;
 void main(){
  vec3 pos=p;
  if(car>0.5){
   if(wheel>0.5){float center=p.x<0.0?-1.25:1.25;vec2 q=p.xy-vec2(center,.36);float c=cos(phase),s=sin(phase);pos.xy=vec2(center,.36)+vec2(c*q.x-s*q.y,s*q.x+c*q.y);}
   float a=pos.x*.012,b=(pos.y+lift)*.012;
   pos=origin+vec3(a*tangent.x-b*tangent.y,a*tangent.y+b*tangent.x,pos.z*.012);
  }
  vec3 d=pos-eye;float along=d.x*view.x-d.z*view.y,right=d.x*view.y+d.z*view.x,depth=along*view.z+d.y*view.w,up=d.y*view.z-along*view.w;
  gl_Position=vec4(1.92*right/aspect,1.92*up+.02*depth,1.0001875*depth-.00300028,depth);
  ink=rgb;world=pos;mat=material;
 }`;
 const FS=`precision mediump float;varying mediump vec3 ink;varying mediump vec3 world;varying mediump float mat;
 uniform sampler2D meadowTex;uniform sampler2D stoneTex;
 void main(){vec3 color=ink;if(mat>0.5&&mat<1.5)color*=texture2D(meadowTex,world.xz*8.333).rgb;
 else if(mat>1.5)color*=texture2D(stoneTex,vec2(world.x*6.0,(world.y+world.z)*6.0)).rgb;
 gl_FragColor=vec4(color,1.0);}`;
 const SKYV=`attribute vec2 p;varying mediump vec2 uv;void main(){uv=p;gl_Position=vec4(p,0.9999,1.0);}`;
 const SKYF=`precision mediump float;varying mediump vec2 uv;uniform vec4 view;uniform float aspect;uniform sampler2D skyTex;uniform float scenic;uniform float underground;uniform float hasSky;
 void main(){float right=uv.x*aspect/1.92,up=(uv.y-.02)/1.92,along=view.z-up*view.w;vec3 ray=vec3(along*view.x+right*view.y,view.w+up*view.z,-along*view.y+right*view.x);
 float lon=abs(atan(ray.z,ray.x)),lat=atan(ray.y,length(ray.xz));vec2 coord=vec2(lon/6.2831853,.5-lat/3.14159265);
 vec3 sky=mix(vec3(.81,.87,.91),vec3(.38,.61,.81),clamp(ray.y*.6+.25,0.0,1.0));
 if(underground>0.5)sky=mix(vec3(.19,.18,.17),vec3(.42,.40,.35),clamp(ray.y+.5,0.0,1.0));
 if(hasSky>0.5)sky=mix(texture2D(skyTex,coord).rgb,sky,.10);
 gl_FragColor=vec4(mix(vec3(.94,.95,.94),sky,scenic),1.0);}`;
 const BLITF=`precision mediump float;varying mediump vec2 uv;uniform sampler2D image;void main(){gl_FragColor=texture2D(image,uv*.5+.5);}`;
 let canvas,gl,program,skyProgram,blitProgram,skyBuffer,skyTarget,textures,carBuffers,gridBuffer,gridKey,chunkMap=new Map(),routeFn,routeSpan,routeAnchor,routeBreaks,failed=false,reason='',drawCalls=0,maxAttribs=0;
 // Only the GPU scene changes resolution; graph and mathematical overlays stay sharp.
 // Preserve native scene resolution while lowering only scenery cost first.
 const resolutionSteps=[1,1,1,.85,.70,.55],skySteps=[.80,.55,.38,.38,.38,.38];
 let skyScale=.8,detailTier=0,culled=0,triangles=0,frameSamples=[],firstFrame=true;
 let autoStep=0,meanInterval=0,slowFrames=0,fastFrames=0,lastRender=0,previousMode='',lastWidth=0,lastHeight=0,renderWidth=0,renderHeight=0;
 function updateResolution(now,animating,mode,width,height){
  if(mode!==previousMode||width!==lastWidth||height!==lastHeight){
   autoStep=0;meanInterval=0;slowFrames=fastFrames=0;lastRender=0;frameSamples=[];previousMode=mode;lastWidth=width;lastHeight=height;
  }
  const manual=mode!=='auto';
  const apply=()=>{detailTier=manual?(({low:2,medium:1,high:0})[mode]??0):Math.min(autoStep,2);skyScale=manual?(({low:.38,medium:.65,high:1})[mode]??.8):skySteps[autoStep];return manual?1:resolutionSteps[autoStep]};
  if(!animating){lastRender=0;slowFrames=fastFrames=0;return apply()}
  const dt=lastRender?now-lastRender:0;
  if(dt>0&&dt<8)return apply();
  lastRender=now;
  if(dt>=8&&dt<=150){
   meanInterval=meanInterval?meanInterval*.90+dt*.10:dt;frameSamples.push(dt);if(frameSamples.length>180)frameSamples.shift();
   slowFrames=!manual&&meanInterval>36?slowFrames+1:0;
   fastFrames=!manual&&meanInterval<22?fastFrames+1:0;
   if(slowFrames>=24&&autoStep<resolutionSteps.length-1){autoStep++;slowFrames=fastFrames=0;meanInterval=0}
   else if(fastFrames>=180&&autoStep>0){autoStep--;slowFrames=fastFrames=0;meanInterval=0}
  }else if(dt>150){slowFrames=fastFrames=0;meanInterval=0}
  return apply();
 }
 const rgb=c=>{if(Array.isArray(c))return c;const h=c.match(/^#([0-9a-f]{6})$/i);if(h)return [0,2,4].map(i=>parseInt(h[1].slice(i,i+2),16)/255);const m=c.match(/rgb\(([^)]+)\)/);return m?m[1].split(',').map(Number).map(v=>v/255):[.5,.5,.5]};
 const mesh=()=>{const data=[];return {data,face:(v,c,mat=0)=>{if(v.length<3||v.some(p=>p.length!==3||!p.every(Number.isFinite)))return;const color=rgb(c);for(let k=1;k<v.length-1;k++)for(const p of [v[0],v[k],v[k+1]])data.push(...p,...color,mat)}}};
 function programOf(v,f){
  const compile=(type,src)=>{const sh=gl.createShader(type);gl.shaderSource(sh,src);gl.compileShader(sh);if(!gl.getShaderParameter(sh,gl.COMPILE_STATUS)){const msg=gl.getShaderInfoLog(sh);gl.deleteShader(sh);throw Error(msg)}return sh};
  const a=compile(gl.VERTEX_SHADER,v),b=compile(gl.FRAGMENT_SHADER,f),p=gl.createProgram();gl.attachShader(p,a);gl.attachShader(p,b);gl.linkProgram(p);gl.deleteShader(a);gl.deleteShader(b);if(!gl.getProgramParameter(p,gl.LINK_STATUS))throw Error(gl.getProgramInfoLog(p));return {p,attrs:{},uniforms:{}};
 }
 const attr=(p,n)=>p.attrs[n]??(p.attrs[n]=gl.getAttribLocation(p.p,n));
 const uniform=(p,n)=>Object.prototype.hasOwnProperty.call(p.uniforms,n)?p.uniforms[n]:(p.uniforms[n]=gl.getUniformLocation(p.p,n));
 function buffer(data){const b=gl.createBuffer(),min=[Infinity,Infinity,Infinity],max=[-Infinity,-Infinity,-Infinity];for(let i=0;i<data.length;i+=7)for(let j=0;j<3;j++){min[j]=Math.min(min[j],data[i+j]);max[j]=Math.max(max[j],data[i+j])}gl.bindBuffer(gl.ARRAY_BUFFER,b);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(data),gl.STATIC_DRAW);return {b,count:data.length/7,min,max}}
 function makeCar(){
  const body=mesh(),wheels=mesh(),spokes=mesh();let drawingWheels=true;
  const face=(v,c)=>{(drawingWheels?(c==='#d3dce0'?spokes:wheels):body).face(v,c)};
  const box=(rear,front,bottom,top,width,colors,offset=0)=>{const wf=(v,c)=>face(v.map(([a,b,c])=>[a,b,c+offset]),c);wf([[rear,bottom,-width],[rear,bottom,width],[rear,top,width],[rear,top,-width]],colors[0]);wf([[front,bottom,width],[front,bottom,-width],[front,top,-width],[front,top,width]],colors[1]);wf([[rear,top,-width],[rear,top,width],[front,top,width],[front,top,-width]],colors[2]);for(const side of [-1,1])wf([[rear,bottom,side*width],[front,bottom,side*width],[front,top,side*width],[rear,top,side*width]],colors[1])};
  const tau=2*Math.PI,wheelPhase=0,graphics={level:1};
 // Lightweight sports coupe with round wheels, tapered panels and rear wing.
 for(const along of [-1.25,1.25])for(const side of [-1,1]){
  const n=graphics.level===0?10:14,rad=.36,center=.36,inner=side*.80,outer=side*1.12;
  const ring=(radius,q)=>Array.from({length:n},(_,i)=>{const t=i*tau/n;return [along+radius*Math.cos(t),center+radius*Math.sin(t),q]});
  const a=ring(rad,inner),b=ring(rad,outer),rim=ring(rad*.63,outer+side*.008),hub=ring(rad*.20,outer+side*.012);
  for(let i=0;i<n;i++){const j=(i+1)%n,light=Math.round(12*(1+Math.sin((i+.5)*tau/n)));face([a[i],a[j],b[j],b[i]],'rgb('+[18+light,22+light,26+light].join(',')+')');face([b[i],b[j],rim[j],rim[i]],'#20262b');face([rim[i],rim[j],hub[j],hub[i]],i%2?'#aab9c1':'#53626c')}
  face(hub,'#283944');
  for(let k=0;k<5;k++){const angle=wheelPhase+k*tau/5;const v=(radius,t)=>[along+radius*Math.cos(t),center+radius*Math.sin(t),outer+side*.016];face([v(rad*.16,angle-.13),v(rad*.60,angle-.085),v(rad*.60,angle+.085),v(rad*.16,angle+.13)],'#d3dce0')}
 }
 drawingWheels=false;
 const sections=[[-2.05,.36,.82,.76],[-1.67,.35,1.02,.98],[-.72,.35,1.08,.94],[.78,.35,1.02,.96],[1.72,.36,.83,.94],[2.12,.41,.62,.72]];
 const ringBody=([a,b,t,w])=>[[a,b,-w*.85],[a,b,w*.85],[a,t-.18,w],[a,t,w*.67],[a,t,-w*.67],[a,t-.18,-w]];
 const rings=sections.map(ringBody),tones=['#531d28','#9e3038','#df514b','#ed7770','#c94343','#902732'];
 for(let i=0;i<rings.length-1;i++)for(let j=0;j<6;j++){const k=(j+1)%6;face([rings[i][j],rings[i+1][j],rings[i+1][k],rings[i][k]],tones[j])}
 face(rings[0],'#9f3038');face(rings.at(-1),'#c94942');
 const glass=[[-.98,1.02,.70],[-.48,1.64,.59],[.50,1.64,.56],[1.10,1.01,.69]];
 for(const side of [-1,1])face(glass.map(([a,b,q])=>[a,b,q*side]),side>0?'#244956':'#325867');
 face([[-.98,1.02,-.70],[-.98,1.02,.70],[-.48,1.64,.59],[-.48,1.64,-.59]],'#345e70');
 face([[.50,1.64,-.56],[.50,1.64,.56],[1.10,1.01,.69],[1.10,1.01,-.69]],'#7ba6b5');
 face([[-.48,1.64,-.59],[-.48,1.64,.59],[.50,1.64,.56],[.50,1.64,-.56]],'#e45e54');
 for(const q of [-.18,.18]){face([[-.48,1.643,q-.075],[-.48,1.643,q+.075],[.50,1.643,q+.075],[.50,1.643,q-.075]],'#f1d7b0');face([[1.73,.834,q-.075],[1.73,.834,q+.075],[2.12,.623,q+.075],[2.12,.623,q-.075]],'#f1d7b0')}
 for(const side of [-1,1]){
  face([[-2.058,.59,side*.30],[-2.058,.59,side*.68],[-2.058,.74,side*.68],[-2.058,.74,side*.30]],'#ff694e');
  face([[2.125,.52,side*.42],[2.125,.52,side*.70],[2.125,.65,side*.70],[2.125,.65,side*.42]],'#ffecc3');
  box(-1.83,-1.68,.84,1.23,.055,['#293943','#344750','#53626a'],side*.64);
  face([[.65,.94,side*.68],[.83,.96,side*.91],[.61,1.08,side*.98],[.50,1.07,side*.76]],'#ac3538');
 }
 box(-2.03,-1.54,1.23,1.31,1.01,['#29333c','#4a545d','#5a6770']);
 face([[-2.063,.44,-.48],[-2.063,.44,.48],[-2.063,.53,.48],[-2.063,.53,-.48]],'#27333a');
 face([[-2.068,.58,-.20],[-2.068,.58,.20],[-2.068,.69,.20],[-2.068,.69,-.20]],'#d7dce1');

  return [buffer(body.data),buffer(wheels.data),buffer(spokes.data)];
 }
 function tex(image,repeat){
  const texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,1,1,0,gl.RGBA,gl.UNSIGNED_BYTE,new Uint8Array([190,190,190,255]));
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.CLAMP_TO_EDGE);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.CLAMP_TO_EDGE);
  return {texture,image,repeat,loaded:false};
 }
 function bindTex(t,unit){
  gl.activeTexture(gl.TEXTURE0+unit);gl.bindTexture(gl.TEXTURE_2D,t.texture);
  if(!t.loaded&&t.image?.naturalWidth){
   let source=t.image;if(t.repeat){const c=document.createElement('canvas');c.width=c.height=512;c.getContext('2d').drawImage(source,0,0,512,512);source=c}
   gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,source);
   if(t.repeat){gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_S,gl.REPEAT);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_WRAP_T,gl.REPEAT);gl.generateMipmap(gl.TEXTURE_2D);gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR)}
   t.loaded=true;
  }
 }
 function init(){
  if(gl)return true;if(failed)return false;
  try{
   canvas=document.createElement('canvas');canvas.id='gpu-scene';canvas.setAttribute('aria-hidden','true');canvas.style.cssText='position:absolute;inset:0;width:100%;height:100%;pointer-events:none;display:none';sea.before(canvas);
   gl=canvas.getContext('webgl',{alpha:false,antialias:true,depth:true,stencil:false,preserveDrawingBuffer:false,powerPreference:'low-power',failIfMajorPerformanceCaveat:true});
   if(!gl)throw Error('Hardware-accelerated WebGL unavailable');maxAttribs=gl.getParameter(gl.MAX_VERTEX_ATTRIBS);
   canvas.addEventListener('webglcontextlost',e=>{e.preventDefault();failed=true;reason='Graphics context lost';gl=null;hide();draw()});
   canvas.addEventListener('webglcontextrestored',()=>{canvas.remove();canvas=null;gl=null;failed=false;reason='';gridBuffer=null;gridKey=null;skyTarget=null;routeFn=null;chunkMap.clear();draw()});
   firstFrame=true;program=programOf(VS,FS);skyProgram=programOf(SKYV,SKYF);blitProgram=programOf(SKYV,BLITF);skyBuffer=gl.createBuffer();gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);gl.bufferData(gl.ARRAY_BUFFER,new Float32Array([-1,-1,3,-1,-1,3]),gl.STATIC_DRAW);
   textures={meadow:tex(meadow,true),stone:tex(limestone,true),out:tex(panorama,false),cave:tex(cavern.panorama,false)};
   carBuffers=makeCar();return true;
  }catch(e){failed=true;reason=e.message||String(e);gl=null;hide();return false}
 }
 function hide(){if(canvas)canvas.style.display='none';lastRender=0;slowFrames=fastFrames=0}
 function deleteChunk(c){for(const b of [c.road,c.land,c.rails])gl.deleteBuffer(b.b)}
 function clearChunks(){for(const c of chunkMap.values())deleteChunk(c);chunkMap.clear()}
 function buildChunk(k,span,anchor){
  const road=mesh(),land=mesh(),rails=mesh(),l=anchor+k*span/4,r=l+span/4,half=span*.055;
  const p=(t,y,q)=>[(t-anchor)/span,y/span,q/span];
  const quad=(m,u,y,v,z,q0,q1,color,mat=0)=>m.face([p(u,y,q0),p(v,z,q0),p(v,z,q1),p(u,y,q1)],color,mat);
  const opening=(t,y)=>Number.isFinite(y)&&y<0?half*(2.8+.55*Math.sin(t/span*19)+.24*Math.cos(t/span*51))*Math.min(1,-y/(span*.015)):0;
  const samples=48;
  function roadSegment(u,y,v,z,depth=0){
   if(!Number.isFinite(y)||!Number.isFinite(z)||crosses(u,v)||Math.abs(y/span)>500||Math.abs(z/span)>500)return;
   const mid=(u+v)/2,m=f(mid);
   if(!Number.isFinite(m))return;
   if(depth<7&&(Math.abs(z-y)>span*.018||Math.abs(m-(y+z)/2)>span*.0007)){roadSegment(u,y,mid,m,depth+1);roadSegment(mid,m,v,z,depth+1);return}
   if(Math.abs(z-y)>span*.12)return;
   const rise=z-y,run=v-u,grade=rise/(Math.hypot(run,rise)||1),tone=(76+30*grade-16*Math.max(0,Math.min(1,-(y+z)/(span*.11))))/255;
   quad(road,u,y+span*.00004,v,z+span*.00004,-half,half,[tone,tone+.028,tone+.055]);
   const lift=span*.00016;
   quad(road,u,y+lift,v,z+lift,-half,-half+span*.0015,'#4086cc');
   quad(road,u,y+lift,v,z+lift,half-span*.0015,half,'#efece0');
   if(Math.floor(mid/(span*.027))%2===0)quad(road,u,y+lift,v,z+lift,-span*.0009,span*.0009,'#fff2ca');
   for(const h of [.0096,.0232]){const q=half-span*.0025,top=span*h,th=span*.0008;
    rails.face([p(u,y+top,q),p(v,z+top,q),p(v,z+top+th,q),p(u,y+top+th,q)],'#89999f');
   }
  }
  let u=l,y=f(u);
  for(let i=1;i<=samples;i++){const v=l+(r-l)*i/samples,z=f(v);roadSegment(u,y,v,z);u=v;y=z}
  // Reflectors are anchored to world stations, not sampling frames.
  for(let j=Math.ceil(l/(span*.085));j*span*.085<r;j++){
   const t=j*span*.085,y=f(t);if(!Number.isFinite(y)||Math.abs(y/span)>500)continue;
   const q=half-span*.0025,w=span*.0016,top=y+span*.0312;
   road.face([p(t-w,y,q),p(t+w,y,q),p(t+w,top,q),p(t-w,top,q)],'#50595b');
   road.face([p(t-w,top-span*.004,q),p(t+w,top-span*.004,q),p(t+w,top,q),p(t-w,top,q)],'#e3ad49');
  }
  const cells=24;u=l;y=f(u);
  for(let i=1;i<=cells;i++){
   const v=l+(r-l)*i/cells,z=f(v),a=opening(u,y),b=opening(v,z),th=span*.065;
   for(const side of [-1,1]){
    land.face([p(u,0,side*a),p(v,0,side*b),p(v,0,side*span*3),p(u,0,side*span*3)],[.93,.95,.93],1);
    const aw=a+(a>0?span*.019:0),bw=b+(b>0?span*.019:0);
    land.face([p(u,-th,side*aw),p(v,-th,side*bw),p(v,-th,side*span*3),p(u,-th,side*span*3)],[.53,.49,.45],2);
    if(a+b>0)land.face([p(u,0,side*a),p(v,0,side*b),p(v,-th,side*bw),p(u,-th,side*aw)],[.77,.71,.64],2);
   }
   u=v;y=z;
  }
  return {k,road:buffer(road.data),land:buffer(land.data),rails:buffer(rails.data)};
 }
 function chunks(span,anchor){
  if(routeFn!==f||!Number.isFinite(routeSpan)||Math.abs(routeSpan-span)>Math.max(Math.abs(routeSpan),Math.abs(span))*1e-10||routeAnchor!==anchor||routeBreaks!==breaks){clearChunks();routeFn=f;routeSpan=span;routeAnchor=anchor;routeBreaks=breaks}
  span=routeSpan;const center=Math.floor((x-anchor)/(span/4)),keep=[];
  for(let k=center-5;k<=center+9;k++){if(!chunkMap.has(k))chunkMap.set(k,buildChunk(k,span,anchor));keep.push(chunkMap.get(k))}
  for(const [k,c] of chunkMap)if(k<center-6||k>center+10){deleteChunk(c);chunkMap.delete(k)}
  return keep;
 }
 function drawMesh(b,mode=gl.TRIANGLES){if(!b.count)return;gl.bindBuffer(gl.ARRAY_BUFFER,b.b);for(const [n,size,offset] of [['p',3,0],['rgb',3,12],['material',1,24]]){const a=attr(program,n);if(a>=0){gl.enableVertexAttribArray(a);gl.vertexAttribPointer(a,size,gl.FLOAT,false,28,offset)}}gl.drawArrays(mode,0,b.count);drawCalls++;if(mode===gl.TRIANGLES)triangles+=b.count/3}
 // Conservative frustum rejection: discard a chunk only when every bounding-box
 // corner is outside the same clipping plane. Does not change near-road geometry.
 function visible(b,eye,view,aspect){
  if(!b.count)return false;
  const [cy,sy,cs,sn]=view,planes=[true,true,true,true,true,true];
  for(const X of [b.min[0],b.max[0]])for(const Y of [b.min[1],b.max[1]])for(const Z of [b.min[2],b.max[2]]){
   const dx=X-eye[0],dy=Y-eye[1],dz=Z-eye[2],along=dx*cy-dz*sy,depth=along*cs+dy*sn,right=1.92*(dx*sy+dz*cy)/aspect,up=1.92*(dy*cs-along*sn)+.02*depth;
   const v=[depth-.0015,16-depth,depth+right,depth-right,depth+up,depth-up];
   for(let i=0;i<6;i++)if(v[i]>=-1e-5)planes[i]=false;
  }
  return !planes.some(Boolean);
 }
 function ensureSky(w,h){
  if(skyTarget&&skyTarget.w===w&&skyTarget.h===h)return skyTarget;
  if(skyTarget){gl.deleteFramebuffer(skyTarget.fbo);gl.deleteTexture(skyTarget.texture)}
  const fbo=gl.createFramebuffer(),texture=gl.createTexture();gl.bindTexture(gl.TEXTURE_2D,texture);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,w,h,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  for(const p of [gl.TEXTURE_MIN_FILTER,gl.TEXTURE_MAG_FILTER])gl.texParameteri(gl.TEXTURE_2D,p,gl.LINEAR);
  for(const p of [gl.TEXTURE_WRAP_S,gl.TEXTURE_WRAP_T])gl.texParameteri(gl.TEXTURE_2D,p,gl.CLAMP_TO_EDGE);
  gl.bindFramebuffer(gl.FRAMEBUFFER,fbo);gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,texture,0);
  const ok=gl.checkFramebufferStatus(gl.FRAMEBUFFER)===gl.FRAMEBUFFER_COMPLETE;gl.bindFramebuffer(gl.FRAMEBUFFER,null);
  if(!ok){gl.deleteFramebuffer(fbo);gl.deleteTexture(texture);skyTarget=null;return null}
  return skyTarget={fbo,texture,w,h};
 }
 function drawSkyQuad(p){gl.bindBuffer(gl.ARRAY_BUFFER,skyBuffer);const sp=attr(p,'p');gl.enableVertexAttribArray(sp);gl.vertexAttribPointer(sp,2,gl.FLOAT,false,0,0);gl.drawArrays(gl.TRIANGLES,0,3);drawCalls++}
 function drawGrid(g,span,anchor){
  // Use the same world units and grid spacing as the original spatial view.
  const step=Math.max(gridStep(48/g.sx),gridStep(span/45))/5;
  if(!(step>0)||!Number.isFinite(step))return;
  // Cache in world-aligned tiles instead of rebuilding at each grid crossing.
  const row=Math.floor(f(x)/step/12)*12,col=Math.floor(x/step/12)*12,lo=col-Math.min(240,Math.ceil(span*.85/step))-12,hi=col+Math.min(480,Math.ceil(span*1.7/step))+12,key=[step,row,col,lo,hi,span,anchor].join(',');
  if(gridKey!==key||!gridBuffer){
   if(gridBuffer)gl.deleteBuffer(gridBuffer.b);
   const data=[],q=-.055,p=(t,y)=>[(t-anchor)/span,y/span,q];
   const color=(n,major)=>n===0?[.20,.26,.29]:n<0?(major?[.69,.39,.42]:[.82,.69,.69]):(major?[.28,.48,.63]:[.67,.76,.81]);
   const line=(u,v,c)=>{data.push(...u,...c,0,...v,...c,0)};
   const bottom=(row-62)*step,top=(row+62)*step;
   for(let i=lo;i<=hi;i++){const t=i*step;if(bottom<0)line(p(t,bottom),p(t,Math.min(0,top)),color(i===0?0:-1,i%5===0));if(top>0)line(p(t,Math.max(0,bottom)),p(t,top),color(i===0?0:1,i%5===0))}
   for(let i=row-62;i<=row+62;i++)line(p(lo*step,i*step),p(hi*step,i*step),color(i,i%5===0));
   gridBuffer=buffer(data);gridKey=key;
  }
  drawMesh(gridBuffer,gl.LINES);
 }
 function render(g,oblique){
  if(!init()||failed||!gl||gl.isContextLost())return false;
  const span=current===0?tau:b-a,y=f(x),m=slope(x);
  if(!(span>0)||!Number.isFinite(y+m)||Math.abs(y/span)>500||carArrival>0||asymptoteExit()>0)return false;
  try{
   const width=sea.width,height=sea.height;if(width<2||height<2)return false;
   const scale=updateResolution(performance.now(),moving&&!document.hidden,graphics.mode,width,height);renderWidth=Math.max(2,Math.round(width*scale));renderHeight=Math.max(2,Math.round(height*scale));if(canvas.width!==renderWidth||canvas.height!==renderHeight){canvas.width=renderWidth;canvas.height=renderHeight}
   const scenery=$('math-scenery').checked,half=span*.055,norm=Math.hypot(1,m),tx=1/norm,ty=m/norm;
   const lift=eyeLift(x,m,span),eye=span*.047*(1+lift*.35),follow=span*.095;
   const cam=oblique?chooseObliqueCamera(f,x,y,m,span,half,scenery):{yaw:0,theta:Math.atan(m)-.22,eyeX:x-follow*tx-eye*ty,eyeY:y-follow*ty+eye*tx,eyeZ:0};
   if(![cam.eyeX,cam.eyeY,cam.eyeZ,cam.yaw,cam.theta].every(Number.isFinite))return false;
   const anchor=routeStart,cy=Math.cos(cam.yaw),sy=Math.sin(cam.yaw),cs=Math.cos(cam.theta),sn=Math.sin(cam.theta),aspect=width/height,view=[cy,sy,cs,sn],eyeNorm=[(cam.eyeX-anchor)/span,cam.eyeY/span,cam.eyeZ/span];
   const active=chunks(span,anchor),delta=span*.00015,acc=(f(x+delta)-2*y+f(x-delta))/(delta*delta)*trackSpeed*trackSpeed/(norm**3);
   loadNow=Number.isFinite(acc)&&!crosses(x-delta,x+delta)?Math.tanh(acc):0;
   gl.viewport(0,0,renderWidth,renderHeight);gl.clearColor(.94,.95,.94,1);gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);gl.disable(gl.DEPTH_TEST);gl.disable(gl.CULL_FACE);drawCalls=0;culled=0;triangles=0;
   const target=scenery&&skyScale<.99?ensureSky(Math.max(2,Math.round(renderWidth*skyScale)),Math.max(2,Math.round(renderHeight*skyScale))):null;
   if(target){gl.bindFramebuffer(gl.FRAMEBUFFER,target.fbo);gl.viewport(0,0,target.w,target.h)}
   for(let i=0;i<maxAttribs;i++)gl.disableVertexAttribArray(i);
   gl.useProgram(skyProgram.p);const sky=cam.eyeY<0?textures.cave:textures.out;bindTex(sky,0);
   gl.uniform1i(uniform(skyProgram,'skyTex'),0);gl.uniform4fv(uniform(skyProgram,'view'),view);gl.uniform1f(uniform(skyProgram,'aspect'),aspect);gl.uniform1f(uniform(skyProgram,'scenic'),scenery?1:0);gl.uniform1f(uniform(skyProgram,'underground'),cam.eyeY<0?1:0);gl.uniform1f(uniform(skyProgram,'hasSky'),sky.loaded?1:0);
   drawSkyQuad(skyProgram);
   if(target){gl.bindFramebuffer(gl.FRAMEBUFFER,null);gl.viewport(0,0,renderWidth,renderHeight);gl.useProgram(blitProgram.p);gl.activeTexture(gl.TEXTURE0);gl.bindTexture(gl.TEXTURE_2D,target.texture);gl.uniform1i(uniform(blitProgram,'image'),0);drawSkyQuad(blitProgram)}
   for(let i=0;i<maxAttribs;i++)gl.disableVertexAttribArray(i);
   gl.enable(gl.DEPTH_TEST);gl.depthFunc(gl.LEQUAL);gl.useProgram(program.p);
   gl.uniform3fv(uniform(program,'eye'),eyeNorm);gl.uniform4fv(uniform(program,'view'),view);gl.uniform1f(uniform(program,'aspect'),aspect);
   gl.uniform1f(uniform(program,'car'),0);gl.uniform1f(uniform(program,'wheel'),0);gl.uniform1f(uniform(program,'phase'),0);gl.uniform1f(uniform(program,'lift'),0);
   bindTex(textures.meadow,0);bindTex(textures.stone,1);gl.uniform1i(uniform(program,'meadowTex'),0);gl.uniform1i(uniform(program,'stoneTex'),1);
   const submit=b=>{if(visible(b,eyeNorm,view,aspect))drawMesh(b);else culled++};
   if(scenery)for(const c of active)submit(c.land);
   drawGrid(g,routeSpan,anchor);
   const center=Math.floor((x-anchor)/(routeSpan/4));
   for(const c of active){submit(c.road);if(detailTier===0||Math.abs(c.k-center)<=(detailTier===1?3:1))submit(c.rails)}
   gl.uniform1f(uniform(program,'car'),1);gl.uniform3fv(uniform(program,'origin'),[(x-anchor)/span,y/span,0]);gl.uniform2fv(uniform(program,'tangent'),[tx,ty]);
   gl.uniform1f(uniform(program,'lift'),-.10*loadNow);drawMesh(carBuffers[0]);
   gl.uniform1f(uniform(program,'lift'),0);drawMesh(carBuffers[1]);gl.uniform1f(uniform(program,'wheel'),1);gl.uniform1f(uniform(program,'phase'),wheelPhase);drawMesh(carBuffers[2]);
   // Preserve mathematical overlays in the original projected Canvas 2D coordinates.
   ocean.clearRect(0,0,width,height);
   const project=(t,z,q=0)=>{const dx=t-cam.eyeX,dy=z-cam.eyeY,dz=q-cam.eyeZ,along=dx*cy-dz*sy,right=dx*sy+dz*cy,depth=along*cs+dy*sn;if(depth<span*.0015)return null;return [width*.5+height*.96*right/depth,height*.49-height*.96*(dy*cs-along*sn)/depth]};
   const shape=(pts,color,fill=false,line=1)=>{if(pts.some(p=>!p||!p.every(Number.isFinite)))return;ocean.beginPath();ocean.moveTo(...pts[0]);for(const p of pts.slice(1))ocean.lineTo(...p);if(fill){ocean.closePath();ocean.fillStyle=color;ocean.fill()}else{ocean.strokeStyle=color;ocean.lineWidth=line;ocean.stroke()}};
   calculus.drawRoad(project,shape,-half);
   if(firstFrame){const code=gl.getError();if(code!==gl.NO_ERROR)throw Error('WebGL initialization draw error '+code);firstFrame=false}
   canvas.style.display='block';return true;
  }catch(e){reason=e.message||String(e);failed=true;hide();return false}
 }
 return {render,hide,get available(){return !!gl&&!failed},get reason(){return reason},get drawCalls(){return drawCalls},get chunks(){return chunkMap.size},get resolution(){return [renderWidth,renderHeight]},get fps(){return meanInterval?Math.round(1000/meanInterval):null},get diagnostics(){const sorted=frameSamples.slice().sort((a,b)=>a-b);return {scene:[renderWidth,renderHeight],sky:Math.round(skyScale*100),tier:detailTier,fps:this.fps,p95ms:sorted.length>=20?Math.round(sorted[Math.floor((sorted.length-1)*.95)]):null,triangles,culled,chunks:chunkMap.size,calls:drawCalls,samples:sorted.length}}};
})();
