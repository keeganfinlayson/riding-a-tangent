/* Run with node: node tests/spatial-tools.test.js (after downloading the repo). */
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const source=fs.readFileSync('calculus-tools.js','utf8');
const scope={f:x=>x*x,slope:x=>2*x,crosses:()=>false,routeStart:0,x:0};
vm.createContext(scope);vm.runInContext(source+';globalThis.tools=calculus;',scope);
const t=scope.tools;t.state.trail=true;t.state.spacing=.5;t.record(.1,0,.8);t.record(.1,.8,1.6);
assert.deepEqual(Array.from(t.state.points,p=>p.x),[0,.5,1,1.5]);
assert.equal(t.at(1).m,2);
const line=t.segment(t.at(1));assert.ok(Math.abs((line[1][1]-line[0][1])/(line[1][0]-line[0][0])-2)<1e-10);
assert.ok(Math.abs(Math.hypot(line[1][0]-line[0][0],line[1][1]-line[0][1])-1)<1e-10);
t.reset();assert.equal(t.state.points.length,0);assert.equal(t.state.elapsed,0);
t.state.trail=true;t.record(1,0,1.6);assert.deepEqual(Array.from(t.state.points,p=>p.x),[0,.5,1,1.5]);
scope.crosses=()=>true;t.record(1,2,3);assert.equal(t.state.points.length,4);
console.log('Spatial tests passed');
