// Plays Outpost Rush with a capable bot in your seat (no browser).
//   node tools/outpost-rush-sim/sim.js [games per level, default 40] [from] [to]   win rate per level
//   node tools/outpost-rush-sim/sim.js --seeds                                      look for fair map seeds
const fs=require('fs'),vm=require('vm');const root=require('path').join(__dirname,'../..');
const mk=()=>new Proxy(function(){}, {get:(t,k)=>k===Symbol.toPrimitive?()=>0:mk(),apply:()=>mk(),set:()=>true});
globalThis.window=globalThis;globalThis.addEventListener=()=>{};globalThis.requestAnimationFrame=()=>{};
globalThis.document={getElementById:()=>({addEventListener(){},hidden:true,querySelector(){return null},getBoundingClientRect:()=>({})}),createElement:()=>mk()};
globalThis.Arcade={setupCanvas:mk,overlay:()=>({show(){},hide(){}}),load:(k,d)=>d,save(){},tone(){},flag(){},countPlay(){},finish(){globalThis.W=1},getBest:()=>0,onBlur(){}};
globalThis.Versus={attach(){},active:()=>false};
globalThis.Path2D=function(){};
vm.runInThisContext(fs.readFileSync(root+'/assets/js/gfx.js','utf8')+';globalThis.Gfx=Gfx');
let s=fs.readFileSync(root+'/games/outpost-rush/game.js','utf8');s=s.replace(/seed: (i >=.*),\n/,'seed: globalThis.SEED || ($1),\n');
s=s.replace(': lv.start,',': lv.start + (globalThis.JITTER || 0),');
const k=s.lastIndexOf('})();');
s=s.slice(0,k)+`function hero(){
 const mine=posts.filter(p=>p.owner===0); const th=p=>squads.filter(q=>q.to===p&&q.owner!==0).reduce((a,q)=>a+q.n,0), own=p=>squads.filter(q=>q.to===p&&q.owner===0).reduce((a,q)=>a+q.n,0);
 const av=p=>Math.max(0,Math.floor(p.troops-1-(th(p)?th(p)-own(p)+4:0)));
 let best=null,bs=0;
 for(const t of posts){ if(t.owner===0)continue; const src=mine.filter(p=>av(p)>5).sort((a,b)=>Math.hypot(a.x-t.x,a.y-t.y)-Math.hypot(b.x-t.x,b.y-t.y)).slice(0,4);
  let sum=own(t),use=[]; const inc=squads.filter(q=>q.to===t&&q.owner!==0).reduce((a,q)=>a+(q.owner===t.owner?q.n:-q.n*.3),0);
  for(const p of src){ const d=Math.hypot(p.x-t.x,p.y-t.y); const need=t.troops+Math.max(0,inc)+(t.owner>=0?t.kind.rate*d/64+4:2)+(t.kind.range&&t.owner!==0?5:0); if(sum>=need&&own(t)>=need){use=[];break} use.push(p);sum+=av(p); if(sum>need){const sc=(t.kind.rate+.5)*(t.owner>=0?1.7:1)/(need+12)/(d+140); if(sc>bs){bs=sc;best=[t,use.slice()]} break} } }
 if(best)for(const p of best[1])send(p,best[0],true);
}
globalThis.O={startLevel,update,get state(){return state},hero,get time(){return time},get posts(){return posts}};`+s.slice(k);
// the hero bot runs outside 'bots' so win checks stay right
vm.runInThisContext(s);
// Every game starts with a slightly different garrison, so a map only scores well if it is fair in
// general and not because one exact opening happens to work.
// Win rate for the bot on one level; gives up early once it clearly can't reach the wanted rate.
function rate(l,N,min=0){let w=0;for(let g=0;g<N;g++){W=0;JITTER=Math.round(Math.random()*20-10);O.startLevel(l);let t=0;while(O.state==='play'&&O.time<600){O.update(.05);t-=.05;if(t<=0){t=.5;O.hero()}}if(W)w++;if(g===7&&w/8<min*.6)return w/8}return w/N}
const args=process.argv.slice(2);
if(args[0]==='--seeds'){
  const find=(l,lo,hi,want,from)=>{const out=[];for(let sd=from;out.length<want&&sd<from+4000;sd++){globalThis.SEED=sd;const r=rate(l,40,lo);if(r>=lo&&r<=hi)out.push([sd,r])}globalThis.SEED=0;return out};
  for(const [l,lo,hi] of [[8,.7,.95],[10,.65,.9],[11,.65,.9],[12,.7,.95],[13,.65,.9],[14,.6,.85],[15,.6,.8],[16,.55,.75],[17,.5,.7]])console.log('level',l+1,JSON.stringify(find(l,lo,hi,1,2000+l*5000)));
  console.log('endless',JSON.stringify(find(20,.5,.9,20,200000).map(x=>x[0])));
}else{
  const N=+args[0]||40;
  for(let l=(+args[1]||1)-1;l<(+args[2]||24);l++)console.log(l+1,'win',Math.round(rate(l,N)*100)+'%');
}
