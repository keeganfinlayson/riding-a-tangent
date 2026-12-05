/* Curated, mathematically specified tours; automatic detection is intentionally deferred. */
const guidedTour=(()=>{
  const stop=(x,title,description,question,kind='smooth',sides=null)=>({x,title,description,question,kind,sides});
  const tours=[
    {id:'cubic',name:'Slopes, extrema and inflection',expr:'x^3-3*x',lo:-1.8,hi:1.8,stops:[
      stop(-1.5,'Uphill, bending downward','The road is rising, but the slope is decreasing. The tangent lies above the nearby road.','Can a road be increasing and concave down?'),
      stop(-1,'Local maximum','The tangent is horizontal. On both sides the nearby road lies below it.','Which way does the slope change as you pass this point?'),
      stop(0,'Inflection point','The tangent is not horizontal. The concavity changes from down to up.','Does the tangent lie above or below the road on each side?'),
      stop(1,'Local minimum','The tangent is horizontal and the nearby road lies above it.','How does this differ from the maximum?'),
      stop(1.5,'Uphill, bending upward','The road is rising and the slope is increasing.','Compare the direction of travel here with the first stop.')
    ]},
    {id:'stationary',name:'Horizontal does not mean extremum',expr:'x^3',lo:-1.4,hi:1.4,stops:[
      stop(-.75,'Approaching a stationary point','The road rises but becomes less steep.','Will the road reverse direction at the horizontal tangent?'),
      stop(0,'Stationary inflection','The tangent is horizontal, but the function increases through the point.','Compare this with a minimum of x².'),
      stop(.75,'Leaving the stationary point','The road rises and becomes steeper.','What changed sign: slope or concavity?')
    ]},
    {id:'flat-min',name:'Minimum with zero second derivative',expr:'x^4',lo:-1.3,hi:1.3,stops:[
      stop(-.6,'Downhill, flattening','Slope is negative, but increasing.','Is the tangent above or below the road?'),
      stop(0,'Flat minimum','Both the first and second derivatives are zero here. The function still has a local minimum.','Is a zero second derivative enough to establish an inflection?'),
      stop(.6,'Uphill, steepening','Slope is positive and increasing.','Compare this minimum with x².')
    ]},
    {id:'corner',name:'Corner',expr:'abs(x)',lo:-2,hi:2,stops:[
      stop(-1,'Approaching the corner','The approaching slope is −1.','Predict the departing slope.'),
      stop(0,'Corner','The left slope is −1 and the right slope is +1. There is no unique tangent direction.','Can a function have a minimum without a horizontal tangent?','corner',[-1,1]),
      stop(1,'Leaving the corner','The departing slope is +1.','How is this minimum different from the smooth minimum?')
    ]},
    {id:'cusp',name:'Cusp',expr:'abs(x)^(2/3)',lo:-2,hi:2,stops:[
      stop(-.5,'Approaching a cusp','The descending road becomes increasingly steep.','Predict the direction immediately after the cusp.'),
      stop(0,'Cusp','The one-sided slopes tend to opposite infinities. There is no finite derivative or unique oriented tangent direction.','What happens to the direction of travel at the point?','cusp',[-Infinity,Infinity]),
      stop(.5,'Leaving the cusp','The ascending road gradually becomes less steep.','Compare the two sides of the cusp.')
    ]},
    {id:'vertical',name:'Vertical tangent',expr:'cbrt(x)',lo:-2,hi:2,stops:[
      stop(-.5,'Approaching a vertical tangent','The road rises and steepens.','Does a vertical tangent necessarily reverse direction?'),
      stop(0,'Vertical tangent','Both one-sided slopes tend to positive infinity. The geometric tangent is vertical; the ordinary finite derivative does not exist.','How is this unlike a cusp?','vertical',[Infinity,Infinity]),
      stop(.5,'Leaving the vertical tangent','The road continues upward and flattens.','Did the function change from increasing to decreasing?')
    ]},
    {id:'break',name:'Discontinuity and asymptote',expr:'1/x',lo:-2,hi:2,stops:[
      stop(-.5,'Approaching an asymptote','The left branch falls without bound as x approaches zero.','Can the vehicle physically traverse the missing point?'),
      stop(0,'Discontinuity','The function is undefined at x = 0. There is no road or tangent there.','Why must the next branch be treated as a separate segment?','break'),
      stop(.5,'Other branch','The right branch is separate from the left. This is a deliberate relocation, not continuous physical motion.','Compare the slope signs on both branches.')
    ]}
  ];
  let active=null,index=-1,arrived=false,internal=false;
  const show=()=>{
    const panel=$('tour-panel');
    panel.hidden=!active;
    if(!active)return;
    const p=active.stops[index];
    $('tour-count').textContent=p?'Stop '+(index+1)+' of '+active.stops.length:'Ready · '+active.stops.length+' stops';
    $('tour-title').textContent=p?(arrived?p.title:'Approaching: '+p.title):active.name;
    $('tour-description').textContent=p&&arrived?p.description:'Drive to the next feature. The car will pause automatically.';
    $('tour-question').textContent=p&&arrived?p.question:'';
    $('tour-prev').disabled=index<=0;
    $('tour-next').textContent=arrived&&index===active.stops.length-1?'Finish tour':arrived?'Continue tour':'Drive to stop';
    $('tour-back').disabled=!arrived||p.kind==='break';$('tour-forward').disabled=!arrived||p.kind==='break';
  };
  const clear=()=>{if(internal)return;active=null;index=-1;arrived=false;$('tour-select').value='';show()};
  const begin=id=>{
    const route=tours.find(t=>t.id===id);if(!route){clear();return}
    active=route;index=0;arrived=false;internal=true;
    $('expr').value=route.expr;$('lo').value=route.lo;$('hi').value=route.hi;
    try{setRoute(compile(route.expr),route.lo,route.hi)}finally{internal=false}
    $('travel').value='Loop';show();
  };
  const exact=t=>{if(!active)return null;const eps=Math.max(1e-12,(active.hi-active.lo)*1e-10);return active.stops.find(s=>Math.abs(s.x-t)<=eps&&s.kind!=='smooth')||null};
  const target=(from,to)=>{
    if(!active||arrived)return null;
    const p=active.stops[index];if(!p)return null;
    if(from<=p.x&&to>=p.x)return p.x;
    return null;
  };
  const singularBetween=(l,r)=>!!active&&active.stops.some(p=>p.kind!=='smooth'&&p.x>=l&&p.x<=r);
  const pendingBreak=t=>{const p=active&&!arrived&&active.stops[index];return !!p&&p.kind==='break'&&Math.abs(p.x-t)<(active.hi-active.lo)*1e-7};
  const pauseAt=t=>{
    if(!active||!active.stops[index])return;
    x=t;moving=false;arrived=true;if(exact(t)?.kind==='break')calculus.markBreak();show();draw();
  };
  const continueTour=()=>{
    if(!active)return;
    if(arrived){
      if(index>=active.stops.length-1){clear();return}
      const previous=active.stops[index];index++;arrived=false;
      if(previous.kind==='break'){
        // Crossing the asymptote is a deliberate relocation, not a ride.
        const p=active.stops[index];internal=true;try{seek(p.x)}finally{internal=false}
        arrived=true;show();draw();return;
      }
      if(x>active.stops[index].x||x<previous.x-(active.hi-active.lo)*.15){
        internal=true;try{seek(previous.x)}finally{internal=false}
      }
    }
    if(x>active.stops[index].x){internal=true;try{seek(index?active.stops[index-1].x:active.lo)}finally{internal=false}}
    show();if(!moving)play();
  };
  const previous=()=>{
    if(!active||index<=0)return;
    index--;internal=true;try{seek(active.stops[index].x)}finally{internal=false}arrived=true;show();draw();
  };
  const explore=direction=>{
    if(!active||!arrived)return;
    const p=active.stops[index],d=(active.hi-active.lo)*.018;
    const low=index?active.stops[index-1].x+d:active.lo,high=index<active.stops.length-1?active.stops[index+1].x-d:active.hi;
    internal=true;try{seek(Math.max(low,Math.min(high,p.x+direction*d)))}finally{internal=false}show();draw();
  };
  const interceptPlay=()=>{
    if(!active||moving||!arrived)return false;
    continueTour();return true;
  };
  const drawSides=(g,c)=>{
    const p=exact(x);if(!calculus.state.live||!p||!p.sides||!Number.isFinite(f(x)))return;
    const origin=[g.X(x),g.Y(f(x))],len=(b-a)*.12;
    for(let i=0;i<2;i++){
      const m=p.sides[i],dir=i?1:-1;
      let dx,dy;if(Number.isFinite(m)){dx=dir*len/Math.hypot(1,m);dy=m*dx}else{dx=0;dy=dir*Math.sign(m)*len}
      c.beginPath();c.moveTo(...origin);c.lineTo(g.X(x+dx),g.Y(f(x)+dy));c.strokeStyle=i?'#198f88':'#bc6f2e';c.lineWidth=3;c.setLineDash([6,3]);c.stroke();c.setLineDash([]);
    }
  };
  function bind(){
    const select=$('tour-select');for(const t of tours){const opt=document.createElement('option');opt.value=t.id;opt.textContent=t.name;select.appendChild(opt)}
    select.onchange=()=>begin(select.value);$('tour-next').onclick=continueTour;$('tour-prev').onclick=previous;$('tour-back').onclick=()=>explore(-1);$('tour-forward').onclick=()=>explore(1);$('tour-exit').onclick=clear;show();
  }
  return {bind,clear,exact,target,pendingBreak,singularBetween,pauseAt,interceptPlay,drawSides,active:()=>active};
})();
