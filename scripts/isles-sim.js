const E=require('../lib/engine');const B=require('../lib/bot');
function play(seed,levels,mode){const ps=levels.map((_,i)=>({id:'b'+i,name:'Bot '+(i+1),color:i,bot:true}));const s=E.newGame(ps,seed,{mode});let steps=0;
while(s.phase!=='over'&&steps<40000){const seats=[...new Set([...E.waitingOn(s),...(s.trade?s.players.map((_,i)=>i):[])])];let acted=false;
for(const seat of seats){const a=B.decideLevel(s,seat,levels[seat]);if(!a)continue;try{E.apply(s,seat,a)}catch(e){throw new Error(`illegal ${levels[seat]} ${JSON.stringify(a)} ${e.message} step ${s.step} seed ${seed}`)}acted=true;steps++;break}
if(!acted)throw new Error('stuck '+s.step+' seed '+seed)}
return{over:s.phase==='over',turns:s.turnNo,ships:Object.keys(s.ships||{}).length,isles:(s.isleBonus||[]).reduce((a,b)=>a+b.length,0),fish:(s.fishSpent||0),boot:s.boot!==null&&s.boot!==undefined?1:0,bootWin:s.boot===s.winner?1:0,winner:s.winner,steps}}
module.exports=play;
if(require.main===module){const n=+process.argv[2],games=+process.argv[3],lv=process.argv[4]||'hard';const t=Date.now();let over=0,turns=0,ships=0,isles=0,maxT=0,boot=0,bootWin=0,fish=0;
for(let g=0;g<games;g++){const levels=lv==='mix'?Array.from({length:n},(_,i)=>['easy','hard','extreme'][(i+g)%3]):Array(n).fill(lv);const r=play(g*7919+13,levels,process.env.MODE||'isles');over+=r.over;turns+=r.turns;ships+=r.ships;isles+=r.isles;boot+=r.boot;bootWin+=r.bootWin;fish+=r.fish;maxT=Math.max(maxT,r.turns)}
console.log(JSON.stringify({n,games,lv,finished:over,avgTurns:+(turns/games).toFixed(1),maxTurns:maxT,avgShips:+(ships/games).toFixed(1),avgIslesSettled:+(isles/games).toFixed(1),bootGames:boot,bootHolderWon:bootWin,avgFishSpent:+(fish/games).toFixed(1),ms:Date.now()-t}))}
