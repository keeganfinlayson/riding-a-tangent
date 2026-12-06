/* Shared spatial tools. World coordinates are x, elevation, lateral offset. */
const calculus = (() => {
  const state={camera:'road',live:true,trail:false,spacing:.5,length:1,limit:40,points:[],elapsed:0,history:[],nextSample:null,visited:[],derivatives:false};
  const validPositive=(n,old)=>Number.isFinite(+n)&&+n>0?+n:old;
  const at=(t)=>{const y=f(t),m=slope(t);return Number.isFinite(y)&&Number.isFinite(m)&&!crosses(t,t)?{x:t,y,m}:null};
  const segment=(p)=>{const d=state.length*.5/Math.hypot(1,p.m);return [[p.x-d,p.y-p.m*d],[p.x+d,p.y+p.m*d]]};
  const reset=()=>{local.anchor=null;state.points=[];state.history=[];state.visited=[];state.elapsed=0;state.nextSample=null};
  const keep=(p,manual=false)=>{if(!p)return false;const tol=Math.max(1e-10,state.spacing*1e-7);const existing=state.points.find(q=>Math.abs(q.x-p.x)<tol);if(existing&&manual)existing.manual=true;if(!existing){state.points.push({...p,manual});if(state.points.length>state.limit)state.points.splice(0,state.points.length-state.limit)}return true};
  const markBreak=()=>{if(state.history.length&&state.history.at(-1).break!==true)state.history.push({t:state.elapsed,break:true})};
  const record=(dt,from,to)=>{
    if(!Number.isFinite(dt+from+to)||dt<0)return;
    state.elapsed+=dt;
    if(to<=from||crosses(from,to)||!Number.isFinite(f(from)+f(to))){state.nextSample=null;markBreak();return}
    const lastVisit=state.visited.at(-1);if(lastVisit&&Math.abs(lastVisit[1]-from)<1e-9)lastVisit[1]=to;else{state.visited.push([from,to]);if(state.visited.length>1000)state.visited.shift()}
    if(state.trail){
      // Grid is anchored to the route start, independent of frame size and camera.
      const step=state.spacing,origin=routeStart,epsilon=step*1e-8;
      let first=Math.ceil((from-origin-epsilon)/step),last=Math.floor((to-origin+epsilon)/step);
      first=Math.max(first,last-state.limit+1);
      for(let k=first;k<=last;k++)keep(at(origin+k*step));
    }
    const y=f(to),m=slope(to);
    if(Number.isFinite(y)&&(!state.history.length||state.elapsed-state.history.at(-1).t>=.05)){
      state.history.push({t:state.elapsed,x:to,y,slope:Number.isFinite(m)?m:null});if(state.history.length>10000)state.history.shift();
    }
  };
  const lines=()=>[...state.points.filter(p=>p.manual||state.trail).map(p=>({p,color:p.manual?'#9b6ddd':'#d38d31',width:2})),...(state.live&&at(x)?[{p:at(x),color:'#e3a025',width:3}]:[])];

  // Local linearity: fixed base point, independently adjustable signed horizontal interval.
  const compareLocal=function comparison(fn,derivative,cross,lo,hi,p,h){
  const q=p+h;
  if(!Number.isFinite(p)||!Number.isFinite(h)||!Number.isFinite(q)||h===0||q===p)return {error:'Choose a nonzero Δx.'};
  if(p<lo||p>hi||q<lo||q>hi)return {error:'The second point is outside the route. Adjust Δx or set a new anchor.'};
  const y=fn(p),z=fn(q);
  if(!Number.isFinite(y)||!Number.isFinite(z)||cross(Math.min(p,q),Math.max(p,q)))return {error:'The interval crosses a detected break or has an undefined endpoint.'};
  for(let k=1;k<16;k++)if(!Number.isFinite(fn(p+h*k/16)))return {error:'The interval contains an undefined sample.'};
  const rise=z-y,secant=rise/h,m=derivative(p),predicted=y+m*h,err=z-predicted;
  if(!Number.isFinite(secant))return {error:'The secant slope is not finite.'};
  return {p,q,y,z,h,rise,secant,m,predicted,err,tangent:Number.isFinite(m)&&Number.isFinite(predicted)&&Number.isFinite(err)};
};
  const local={enabled:false,anchor:null,h:.5};
  const localValue=()=>{if(local.anchor===null)local.anchor=x;return compareLocal(f,slope,crosses,a,b,local.anchor,local.h)};
  const fmtLocal=n=>Number.isFinite(n)?Number(n.toPrecision(7)).toString():'undefined';
  function localReadout(r){
    const el=$('local-readout');if(!el)return;
    const value=r.error||('a = '+fmtLocal(r.p)+' | Δx = '+fmtLocal(r.h)+' | Δy = '+fmtLocal(r.rise)+' | Δy/Δx = '+fmtLocal(r.secant)+(r.tangent?' | f′(a) = '+fmtLocal(r.m)+' | predicted = '+fmtLocal(r.predicted)+' | actual = '+fmtLocal(r.z)+' | error (actual − predicted) = '+fmtLocal(r.err):' | No finite tangent prediction at the anchor.'));
    if(el.textContent!==value)el.textContent=value;
  }
  function localGraph(g,c){
    if(!local.enabled)return;
    const r=localValue();localReadout(r);
    if(r.error)return;
    const line=(p,q,color,width,dash=[])=>{c.beginPath();c.setLineDash(dash);c.moveTo(g.X(p[0]),g.Y(p[1]));c.lineTo(g.X(q[0]),g.Y(q[1]));c.strokeStyle=color;c.lineWidth=width;c.stroke()};
    const dot=(p,color)=>{c.beginPath();c.arc(g.X(p[0]),g.Y(p[1]),4.5,0,tau);c.fillStyle=color;c.fill();c.strokeStyle='#fff';c.lineWidth=1;c.stroke()};
    const p=[r.p,r.y],q=[r.q,r.z],t=[r.q,r.predicted];
    c.save();
    line(p,[r.q,r.y],'#557786',1.5,[4,4]);line([r.q,r.y],q,'#557786',1.5,[4,4]);
    line(p,q,'#087f89',3);
    if(r.tangent){line(p,t,'#bd7916',2.5,[7,4]);line(t,q,'#b44379',2.5,[3,3]);dot(t,'#bd7916')}
    dot(p,'#087f89');dot(q,'#087f89');c.restore();
  }
  function localRoad(project,shape,lateral){
    if(!local.enabled)return;
    const r=localValue();if(r.error)return;
    const drawSegment=(u,v,color,width)=>{let last=null;for(let i=0;i<=32;i++){const k=i/32,p=project(u[0]+(v[0]-u[0])*k,u[1]+(v[1]-u[1])*k,lateral);if(last&&p)shape([last,p],color,false,width);last=p}};
    const p=[r.p,r.y],q=[r.q,r.z],t=[r.q,r.predicted];
    drawSegment(p,q,'#27c3cc',3);
    if(r.tangent){drawSegment(p,t,'#ffbb4c',2.5);drawSegment(t,q,'#ec79b1',2)}
  }
  function bindLocal(){
    const button=document.createElement('button');button.type='button';button.id='local-toggle';button.textContent='Secant & prediction';button.setAttribute('aria-pressed','false');$('math-tools').after(button);
    const panel=document.createElement('aside');panel.id='local-panel';panel.hidden=true;
    panel.style.cssText='flex:1 0 100%;align-items:center;gap:6px;flex-wrap:wrap;padding:6px;border-top:1px solid #68838b;font-size:13px;';
    panel.innerHTML='<button id="local-anchor" type="button">Anchor at car</button><label>Δx <input id="local-h" aria-label="Signed horizontal interval" type="number" step="any" value="0.5" style="width:6em"></label><button id="local-half" type="button">½ Δx</button><button id="local-double" type="button">2 × Δx</button><button id="local-flip" type="button">Reverse</button><button id="local-visit" type="button">Go to second point</button><span style="font-size:12px"><span style="color:#6ee7e7">Teal: secant</span> · <span style="color:#ffce72">Gold: tangent prediction</span> · <span style="color:#f8a8ce">Pink: error</span></span><output id="local-readout" style="flex-basis:100%;font-variant-numeric:tabular-nums" aria-live="off"></output>';
    $('tour-panel').before(panel);
    const setH=v=>{if(!Number.isFinite(v)||v===0){$('local-h').value=local.h;return}local.h=v;$('local-h').value=String(v);draw()};
    const anchor=()=>{local.anchor=x;const span=b-a;const sign=x+local.h<=b&&x+local.h>=a?Math.sign(local.h):(b-x>=x-a?1:-1);if(x+local.h>b||x+local.h<a)setH(sign*Math.min(Math.abs(local.h),span/4));else draw()};
    button.onclick=()=>{local.enabled=!local.enabled;button.setAttribute('aria-pressed',String(local.enabled));panel.hidden=!local.enabled;panel.style.display=local.enabled?'flex':'none';if(local.enabled){local.anchor=null;anchor()}else draw()};
    $('local-anchor').onclick=anchor;
    $('local-h').onchange=e=>setH(Number(e.target.value));
    $('local-half').onclick=()=>setH(local.h/2);
    $('local-double').onclick=()=>setH(local.h*2);
    $('local-flip').onclick=()=>setH(-local.h);
    $('local-visit').onclick=()=>{const r=localValue();if(!r.error)seek(r.q);else localReadout(r)};
  }

  const drawGraph=(g,c)=>{
    localGraph(g,c);
    for(const {p,color,width} of lines()){
      const [u,v]=segment(p);c.beginPath();c.moveTo(g.X(u[0]),g.Y(u[1]));c.lineTo(g.X(v[0]),g.Y(v[1]));c.strokeStyle=color;c.lineWidth=width;c.stroke();
      if(p.manual||p.x!==x){c.beginPath();c.arc(g.X(p.x),g.Y(p.y),2.5,0,tau);c.fillStyle=color;c.fill()}
    }
  };
  const drawRoad=(project,shape,lateral)=>{
    localRoad(project,shape,lateral);
    for(const {p,color,width} of lines()){
      const [u,v]=segment(p);let prev=null;
      for(let i=0;i<=24;i++){const t=i/24,q=project(u[0]+(v[0]-u[0])*t,u[1]+(v[1]-u[1])*t,lateral);if(prev&&q)shape([prev,q],color,false,width);prev=q}
    }
  };
  // Dedicated high rear-right oblique camera. It uses the same world coordinates
  // and car pose as the legacy road view, but does not assume a forward vanishing point.
  function oblique(){
    const c=ocean,w=sea.width,h=sea.height,span=b-a,y=f(x);
    if(!Number.isFinite(y))return;
    const bg=c.createLinearGradient(0,0,0,h);bg.addColorStop(0,'#233e54');bg.addColorStop(1,'#b5c8cb');c.fillStyle=bg;c.fillRect(0,0,w,h);
    const k=Math.min(w*.70,h*.78)/Math.max(span*.86,1e-9),target=x+span*.06;
    const project=(t,z,q=0)=>[w*.52+k*((t-target)+q)*Math.SQRT1_2,h*.54-k*(.33*(t-target)+.884*(z-y)-.33*q)];
    const depth=(p)=>.625*(p[0]-x)-.467*(p[1]-y)-.625*p[2];
    const faces=[];
    const face=(p,color,edge=null)=>{if(p.some(v=>!v.every(Number.isFinite)))return;faces.push({p,color,edge,d:p.reduce((s,v)=>s+depth(v),0)/p.length})};
    function poly(p,color,edge=null){const pts=p.map(v=>project(...v));c.beginPath();c.moveTo(...pts[0]);for(const q of pts.slice(1))c.lineTo(...q);c.closePath();c.fillStyle=color;c.fill();if(edge){c.strokeStyle=edge;c.lineWidth=.7;c.stroke()}}
    function line(p,q,color,width=1){c.beginPath();c.moveTo(...project(...p));c.lineTo(...project(...q));c.strokeStyle=color;c.lineWidth=width;c.stroke()}
    const half=span*.045,lo=x-span*.53,hi=x+span*.72,wall=-half*1.8;
    const tick=gridStep(span/9),gy=Math.floor(y/tick)*tick;
    for(let t=Math.ceil(lo/tick)*tick;t<=hi;t+=tick)line([t,gy-span*.65,wall],[t,gy+span*.65,wall],'#d0dce25c');
    for(let z=gy-span*.6;z<=gy+span*.6;z+=tick)line([lo,z,wall],[hi,z,wall],'#d0dce25c');
    // Render connected finite segments; discontinuities and steep unresolved jumps are not bridged.
    const n=280,road=[];
    for(let i=0;i<=n;i++){const t=lo+(hi-lo)*i/n,z=f(t);road.push([t,z])}
    for(let i=1;i<road.length;i++){
      const [u,v]=road[i-1],[t,z]=road[i];if(!Number.isFinite(v+z)||crosses(u,t)||Math.abs(z-v)>span*.22)continue;
      face([[u,v,-half],[t,z,-half],[t,z,half],[u,v,half]],i%2?'#485460':'#4b5864');
      for(const side of [-1,1])face([[u,v,side*half],[t,z,side*half],[t,z-span*.012,side*half],[u,v-span*.012,side*half]],'#283641');
    }
    const m=slope(x),grade=Number.isFinite(m)?m:0,norm=Math.hypot(1,grade),unit=span*.018;
    const car=([along,up,side])=>[x+unit*(along-grade*up)/norm,y+unit*(grade*along+up)/norm,unit*side];
    const box=(l,r,b,t,q0,q1,colors)=>{const v=[[l,b,q0],[r,b,q0],[r,b,q1],[l,b,q1],[l,t,q0],[r,t,q0],[r,t,q1],[l,t,q1]].map(car);for(const [j,ids] of [[0,[0,3,7,4]],[1,[1,2,6,5]],[2,[0,1,5,4]],[2,[3,2,6,7]],[3,[4,5,6,7]]])face(ids.map(i=>v[i]),colors[j],'#17242d')};
    if(Number.isFinite(m)){
    for(const l of [-1.2,1.2])for(const q of [-.98,.98])box(l-.36,l+.36,0,.68,q-.20,q+.20,['#171d23','#252c33','#20272d','#434b52']);
    box(-2,2,.35,.98,-.9,.9,['#922c34','#b33c44','#bf4246','#e06460']);
    box(-.7,.72,.98,1.60,-.65,.65,['#34576a','#80a6b4','#446b7d','#dc6c65']);}
    faces.sort((p,q)=>q.d-p.d);for(const p of faces)poly(p.p,p.color,p.edge);
    for(let i=1;i<road.length;i++){const [u,v]=road[i-1],[t,z]=road[i];if(!Number.isFinite(v+z)||crosses(u,t)||Math.abs(z-v)>span*.22)continue;for(const s of [-1,1])line([u,v,s*half*.92],[t,z,s*half*.92],'#aabac3',.7)}
    for(const {p,color,width} of lines()){const [u,v]=segment(p);line([...u,-half], [...v,-half],color,width);const q=project(p.x,p.y,-half);c.beginPath();c.arc(...q,2.5,0,tau);c.fillStyle=color;c.fill()}
    c.fillStyle='#e4eef1';c.font='12px system-ui';c.fillText('¾ VIEW · spatial geometry',w-180,22);
  }
  function drawDerivatives(g){
    if(!state.derivatives)return;
    const canvas=$('derivative-graph'),w=canvas.clientWidth,h=canvas.clientHeight;if(w<1||h<1)return;
    const dpr=Math.min(devicePixelRatio,2);if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr)}
    const c=canvas.getContext('2d');c.setTransform(dpr,0,0,dpr,0,0);c.fillStyle='#faf8f2';c.fillRect(0,0,w,h);
    const lo=a+(0-g.origin)/g.sx,hi=a+(g.w-g.origin)/g.sx;
    const sampleCount=Math.max(30,Math.min(400,Math.floor(w/3))),delta=(hi-lo)/sampleCount;
    const second=t=>{const d=Math.max(1e-8,(b-a)*.00015);if(crosses(t-d,t+d)||!Number.isFinite(slope(t)))return NaN;return (f(t+d)-2*f(t)+f(t-d))/(d*d)};
    const rows=[{name:"f′(x) · slope",color:'#ad651b',fn:slope},{name:"f″(x) · change in slope",color:'#208478',fn:second}];
    const visited=t=>state.visited.some(([l,r])=>t>=l-1e-10&&t<=r+1e-10);
    rows.forEach((row,i)=>{
      const top=i*h/2,bottom=(i+1)*h/2,innerTop=top+17,innerBottom=bottom-9;
      const values=[];for(let k=0;k<=sampleCount;k++){const t=lo+k*delta;values.push({t,v:visited(t)?row.fn(t):NaN})}
      const cur=row.fn(x),finite=values.map(p=>p.v).filter(Number.isFinite);if(Number.isFinite(cur))finite.push(cur);
      let low=Math.min(0,...finite),high=Math.max(0,...finite);if(high-low<1e-8){low=-1;high=1}
      const margin=(high-low)*.07;low-=margin;high+=margin;const Y=v=>innerBottom-(v-low)/(high-low)*(innerBottom-innerTop),X=t=>g.X(t)*w/g.w;
      const line=(x1,y1,x2,y2,color,width=1)=>{c.beginPath();c.moveTo(x1,y1);c.lineTo(x2,y2);c.strokeStyle=color;c.lineWidth=width;c.stroke()};
      line(0,Y(0),w,Y(0),'#a7b4bd');line(0,bottom-1,w,bottom-1,'#d1dce1');line(X(x),innerTop,X(x),innerBottom,'#627c8e');
      c.save();c.beginPath();c.rect(0,innerTop,w,innerBottom-innerTop);c.clip();
      let prev=null;for(const p of values){if(Number.isFinite(p.v)){if(prev&&!crosses(prev.t,p.t)&&!guidedTour.singularBetween(prev.t,p.t))line(X(prev.t),Y(prev.v),X(p.t),Y(p.v),row.color,2);prev=p}else prev=null}
      if(Number.isFinite(cur)){c.beginPath();c.arc(X(x),Y(cur),3.5,0,tau);c.fillStyle=row.color;c.fill()}c.restore();
      c.font='11px system-ui';c.fillStyle='#263d51';c.fillText(row.name,8,top+13);c.textAlign='right';c.fillText(Number(high.toPrecision(3))+' to '+Number(low.toPrecision(3)),w-8,top+13);c.textAlign='left';
    });
  }
  function bind(){
    bindLocal();
    const redraw=()=>draw();
    $('camera-view').onchange=e=>{state.camera=e.target.value;document.querySelector('main').classList.toggle('graph-only',state.camera==='graph');sea.setAttribute('aria-label',state.camera==='oblique'?'Elevated right-shoulder view':'Original road view');redraw()};
    $('derivative-toggle').onclick=()=>{state.derivatives=!state.derivatives;$('derivative-panel').hidden=!state.derivatives;$('derivative-toggle').setAttribute('aria-pressed',state.derivatives);document.querySelector('main').classList.toggle('derivatives-visible',state.derivatives);redraw()};
    $('math-tools').onclick=()=>{$('math-dialog').showModal()};
    $('math-live').onchange=e=>{state.live=e.target.checked;redraw()};
    $('math-trail').onchange=e=>{state.trail=e.target.checked;redraw()};
    $('math-freeze').onclick=()=>{if(!keep(at(x),true))$('math-note').textContent='No finite tangent at this position.';else $('math-note').textContent='Tangent frozen.';redraw()};
    $('math-clear').onclick=()=>{state.points=[];$('math-note').textContent='Trail cleared.';redraw()};
    $('math-spacing').onchange=e=>{state.spacing=validPositive(e.target.value,state.spacing);e.target.value=state.spacing;state.points=state.points.filter(p=>p.manual);redraw()};
    $('math-length').onchange=e=>{state.length=validPositive(e.target.value,state.length);e.target.value=state.length;redraw()};
    $('math-limit').onchange=e=>{state.limit=Math.min(200,Math.max(1,Math.round(validPositive(e.target.value,state.limit))));e.target.value=state.limit;state.points=state.points.slice(-state.limit);redraw()};
  }
  return {state,at,segment,reset,record,markBreak,drawGraph,drawRoad,drawDerivatives,oblique,bind};
})();
