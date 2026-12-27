/* ============================================================
   Montclair tournament engine (Swiss, 5 games, no elimination)
   Async pairing · one-tap winner · byes (full win) · withdraw · undo.
   Rated events write to a season JSON; Unrated events are practice only.
   Used by control.html and the standalone demo. Needs window.MC.
   MCT.mount(selector, { season, persistKey, onRosterChange })
   ============================================================ */
window.MCT = (function(){
  "use strict";
  let T=null, mountEl=null, OPT={};
  const GAMES_PER=5;
  const key = ()=> OPT.persistKey || 'mc_tourney_v1';
  const season = ()=> OPT.season || 2027;
  const esc=s=>MC.esc(s), P=id=>MC.pname(id), logo=(id,v)=>MC.clubLogo(MC.state.players[id]?MC.state.players[id].club:null,v);

  function save(){try{localStorage.setItem(key(),JSON.stringify(T));}catch(e){} emitLive();}
  function load(){try{const d=localStorage.getItem(key());T=d?JSON.parse(d):null;}catch(e){T=null;}}
  // Snapshot of the live tournament for the public "Live" view (names/logos resolved on the viewer side).
  function liveSnapshot(){
    if(!T) return {active:false, updated:Date.now()};
    const st=stats(), G=T.gamesPer;
    const liveP=T.players.filter(p=>!T.withdrawn.includes(p));
    const complete=!anyActive()&&tourneyDone(st);
    const ord=liveP.concat(T.withdrawn).sort((a,b)=>st[b].w-st[a].w||st[a].l-st[b].l||P(a).localeCompare(P(b)));
    const standings=ord.map(p=>({id:p, w:st[p].w-st[p].byes, l:st[p].l, b:st[p].byes, g:st[p].g, wd:T.withdrawn.includes(p)?1:0}));
    const rbById={}, gc={}; T.players.forEach(p=>gc[p]=0);
    T.matches.slice().sort((a,b)=>a.id-b.id).forEach(m=>{if(!m.done)return;rbById[m.id]=gc[m.a]+1;gc[m.a]++;if(!m.bye)gc[m.b]++;});
    const recent=T.matches.filter(m=>m.done).slice().sort((a,b)=>b.id-a.id).slice(0,5)
      .map(m=> m.bye?{bye:m.a,r:rbById[m.id]}:{w:m.winner,l:(m.a===m.winner?m.b:m.a),r:rbById[m.id]});
    const activeMatches=T.matches.filter(m=>!m.done&&!m.bye).map(m=>({id:m.id,a:m.a,b:m.b,r:st[m.a].g+1}));
    const pv=previewNext(st);
    const pvSide=e=> e.id?{id:e.id}:{s:e.lbl};
    const preview=(pv?pv.pairs:[]).map(pr=>({a:pvSide(pr.a),b:pvSide(pr.b)}));
    const previewPending=pv?!!pv.pending:false;
    return {active:true, date:T.date, rated:!!T.rated, complete:complete, players:liveP.length, gamesPer:G, standings:standings, recent:recent, activeMatches:activeMatches, preview:preview, previewPending:previewPending, updated:Date.now()};
  }
  function emitLive(){ if(OPT.onLive){ try{ OPT.onLive(liveSnapshot()); }catch(e){} } }
  function uniqueId(base){let id=base||'player',n=2;while(MC.state.players[id]||MC.state.clubs[id]){id=(base||'player')+'-'+n++;}return id;}
  function clubOptions(sel){let o='<option value="">— Unaffiliated —</option>';MC.state.clubOrder.forEach(id=>{o+='<option value="'+id+'"'+(sel===id?' selected':'')+'>'+esc(MC.state.clubs[id].name)+'</option>';});return o;}

  function stats(){
    const st={}; T.players.forEach(p=>st[p]={g:0,w:0,l:0,opps:{},byes:0,active:false});
    T.matches.forEach(m=>{
      if(m.done){ if(m.bye){st[m.a].g++;st[m.a].w++;st[m.a].byes++;}
        else {st[m.a].g++;st[m.b].g++;st[m.a].opps[m.b]=1;st[m.b].opps[m.a]=1;
          if(m.winner===m.a){st[m.a].w++;st[m.b].l++;}else{st[m.b].w++;st[m.a].l++;}} }
      else {st[m.a].active=true; if(m.b)st[m.b].active=true;}
    });
    return st;
  }
  const free = st => T.players.filter(p=>!T.withdrawn.includes(p)&&!st[p].active&&st[p].g<T.gamesPer);
  const anyActive = ()=> T.matches.some(m=>!m.done);
  // Feeder order within a score group = the match that produced this player, so the NEXT round is
  // predictable (Winner of #3 vs Winner of #4). Round 1 falls back to entry order.
  function lastId(p){ let m=null; T.matches.forEach(x=>{if(x.done&&(x.a===p||x.b===p)){if(m===null||x.id>m)m=x.id;}}); return m!==null?m:(-1000000+T.players.indexOf(p)); }
  // Season-wide bye balancing (Option B): count byes already handed out in OTHER rated events this season,
  // so the player with the fewest byes SO FAR THIS SEASON takes the next one — ahead of score.
  let SEASONBYE={};
  function refreshSeasonByes(){ SEASONBYE={}; try{ const S=season(); const evs=(MC.state.seasons[S]&&MC.state.seasons[S].events)||[];
    evs.forEach(e=>{ if(T&&e.date===T.date) return; (e.matches||[]).forEach(m=>{ if(m.bye&&m.a) SEASONBYE[m.a]=(SEASONBYE[m.a]||0)+1; }); }); }catch(e){ SEASONBYE={}; } }
  const sb=p=>(SEASONBYE[p]||0);
  // Who takes the bye when a round is odd: fewest byes THIS SEASON (season history + this event), then
  // lowest score, then lowest feeder order — so byes rotate across the whole season, Swiss-style.
  function pickBye(st,cands){ return cands.slice().sort((a,b)=> ((sb(a)+st[a].byes)-(sb(b)+st[b].byes))||(st[a].w-st[b].w)||(lastId(b)-lastId(a)))[0]; }
  function addBye(p,R){ T.matches.push({id:T.nextId++,a:p,b:null,winner:p,done:true,bye:true,round:R}); }
  function mkMatch(a,b,R){ T.matches.push({id:T.nextId++,a:a,b:b,winner:null,done:false,round:R}); }
  // The tournament is over when everyone has played the max rounds, OR only one player still has fewer
  // than 2 losses (that player is the uncatchable champion) — so it can finish in 4 rounds, never past 5.
  function tourneyDone(st){ const liveP=T.players.filter(p=>!T.withdrawn.includes(p));
    if(!liveP.length) return true;
    if(liveP.every(p=>st[p].g>=T.gamesPer)) return true;
    return liveP.filter(p=>st[p].l<2).length<=1; }
  // One-round-ahead cap: a match for players on games g (round g+1) may start only once round g-1 and
  // earlier are complete — round 3 can't begin before round 1 ends, round 4 before round 2, and so on.
  function canStart(g){ return !T.matches.some(m=>!m.done&&!m.bye&&m.round<=g-1); }
  const freeAt=(st,g)=> free(st).filter(p=>st[p].g===g);
  // Settle the whole remaining cohort on games g (same score, ≤1 float, one bye) — run once that round's
  // feeders are complete, to place whoever eager auto-start could not (the floats and the odd one out).
  function pairLevel(st,g){
    let pool=freeAt(st,g).sort((a,b)=>st[b].w-st[a].w||lastId(a)-lastId(b));
    if(pool.length===0) return false; const R=g+1; let made=false;
    if(pool.length%2===1){ const by=pickBye(st,pool); addBye(by,R); pool=pool.filter(p=>p!==by); made=true; }
    const done={};
    for(let i=0;i<pool.length;i++){ const a=pool[i]; if(done[a])continue;
      let same=null,near=null,sameRe=null,nearRe=null;
      for(let j=i+1;j<pool.length;j++){ const b=pool[j]; if(done[b])continue;
        const sw=(st[b].w===st[a].w), fresh=!st[a].opps[b];
        if(sw&&fresh){ same=b; break; }
        if(sw&&sameRe===null) sameRe=b;
        if(fresh&&near===null&&(st[a].w-st[b].w)<=1) near=b;
        if(nearRe===null&&(st[a].w-st[b].w)<=1) nearRe=b; }
      const b=same||near||sameRe||nearRe;
      if(b){ done[a]=1; done[b]=1; mkMatch(a,b,R); made=true; } }
    pool.forEach(p=>{ if(!done[p]){ addBye(p,R); made=true; } });
    return made;
  }
  // Eagerly start the CERTAIN next-round matches (both names already known, both free) the instant they
  // are decided — so a determined matchup doesn't wait for the rest of its round — but never >1 round ahead.
  function startReadyPreview(st){
    const pv=previewNext(st); if(!pv) return false; let made=false;
    pv.pairs.forEach(pr=>{ if(!(pr.a.id&&pr.b.id)) return; const a=pr.a.id,b=pr.b.id;
      if(st[a].active||st[b].active||st[a].g!==st[b].g) return;
      if(st[a].g>=T.gamesPer||st[b].g>=T.gamesPer) return;
      if(T.withdrawn.includes(a)||T.withdrawn.includes(b)) return;
      if(!canStart(st[a].g)) return;
      mkMatch(a,b,st[a].g+1); made=true; });
    return made;
  }
  // Create whatever matches can now exist: start every certain matchup at once (flow), and when a round's
  // feeders are all in, settle its floats/byes. Never starts a new round once the tournament is decided.
  function pair(){ let guard=0, changed=true; refreshSeasonByes();
    while(changed && guard++<80){ changed=false; let st=stats();
      if(tourneyDone(st)) break;
      if(startReadyPreview(st)){ changed=true; continue; }
      st=stats(); const pool=free(st); if(!pool.length) break;
      const g=Math.min.apply(null,pool.map(p=>st[p].g));
      const feedersDone = !T.matches.some(m=>!m.done&&!m.bye&&m.round===g); // round g (produces the games-g cohort) complete?
      if(canStart(g) && feedersDone){ if(pairLevel(st,g)) changed=true; else break; }
      else break;   // hold floats/byes until this round's results are in
    }
    save();
  }

  // Pure Swiss pairing of one cohort, used to simulate the next round. Mirrors pairLevel exactly
  // (sort by wins desc then feeder order; one bye if odd; same score, else ≤1 float, else rematch).
  function corePair(ids, W, OPP, BY, ORD){
    let pool=ids.slice().sort((a,b)=> W[b]-W[a] || ORD[a]-ORD[b]);
    const out=[];
    if(pool.length%2===1){ const by=pool.slice().sort((a,b)=> (BY[a]-BY[b])||(W[a]-W[b])||(ORD[b]-ORD[a]))[0]; out.push([by,null]); pool=pool.filter(x=>x!==by); }
    const done={};
    for(let i=0;i<pool.length;i++){ const a=pool[i]; if(done[a])continue;
      let same=null,near=null,sameRe=null,nearRe=null;
      for(let j=i+1;j<pool.length;j++){ const b=pool[j]; if(done[b])continue;
        const sw=(W[b]===W[a]), fresh=!OPP[a].has(b);
        if(sw&&fresh){ same=b; break; }
        if(sw&&sameRe===null) sameRe=b;
        if(fresh&&near===null&&(W[a]-W[b])<=1) near=b;
        if(nearRe===null&&(W[a]-W[b])<=1) nearRe=b; }
      const b=same||near||sameRe||nearRe;
      if(b){ done[a]=1; done[b]=1; out.push([a,b]); } }
    pool.forEach(p=>{ if(!done[p]) out.push([p,null]); });
    return out;
  }
  // Build the NEXT round, shown while this one is still being played. We take the current round's open
  // matches and try EVERY combination of their results; a pairing that comes out identical in all of them
  // is CERTAIN and is shown (and, if both players are already known, started). Anything that depends on a
  // result still to come is held back until that result is in. Returns {pairs:[{a,b}], pending}.
  function previewNext(st){
    const activeM=T.matches.filter(m=>!m.done&&!m.bye);
    if(activeM.length===0) return null;                       // between rounds — the real round is about to be created
    const base=Math.min.apply(null,activeM.map(m=>st[m.a].g)); // lowest round still in progress
    const cur=activeM.filter(m=>st[m.a].g===base);           // project ONE round ahead, from the current round
    const k=cur.length;
    if(k>12) return { pairs:[], pending:true };               // too many open results to enumerate — resolve live
    // Full next-round cohort: everyone who has finished this round (whether waiting OR already playing an
    // eagerly-started next-round match) PLUS the two players of each still-open current match. Simulating the
    // WHOLE cohort keeps results consistent (a pair that's certain stays certain as more results arrive).
    const cohort=T.players.filter(p=>!T.withdrawn.includes(p)&&st[p].g===base+1);
    const poolIds=cohort.concat(); cur.forEach(m=>{ poolIds.push(m.a,m.b); });
    const ORD={}; cohort.forEach(p=>ORD[p]=lastId(p)); cur.forEach(m=>{ ORD[m.a]=m.id; ORD[m.b]=m.id; });
    const curOf={}; cur.forEach(m=>{ curOf[m.a]=m; curOf[m.b]=m; });
    const sigOf=(id,winner)=>{ const m=curOf[id]; return m?((winner[m.id]===id?'W':'L')+':'+m.id):('p:'+id); };
    let inter=null;
    for(let c=0;c<(1<<k);c++){
      const winner={}; cur.forEach((m,idx)=>{ winner[m.id]=((c>>idx)&1)?m.b:m.a; });
      const W={},OPP={},BY={};
      cohort.forEach(p=>{ W[p]=st[p].w; BY[p]=sb(p)+st[p].byes; OPP[p]=new Set(Object.keys(st[p].opps)); });
      cur.forEach(m=>{ const w=winner[m.id], l=(w===m.a?m.b:m.a);
        W[w]=st[w].w+1; W[l]=st[l].w; BY[w]=sb(w)+st[w].byes; BY[l]=sb(l)+st[l].byes;
        OPP[w]=new Set(Object.keys(st[w].opps)); OPP[w].add(l);
        OPP[l]=new Set(Object.keys(st[l].opps)); OPP[l].add(w); });
      const prs=corePair(poolIds,W,OPP,BY,ORD);
      const sset={};
      prs.forEach(([a,b])=>{ if(b===null) return; const key=[sigOf(a,winner),sigOf(b,winner)].sort().join('#'); sset[key]=1; });
      if(inter===null){ inter={}; Object.keys(sset).forEach(key=>inter[key]=1); }
      else { Object.keys(inter).forEach(key=>{ if(!sset[key]) delete inter[key]; }); }
    }
    // pairs already being played (eagerly started) — don't show them again in the preview
    const activeKey={}; T.matches.filter(m=>!m.done&&!m.bye).forEach(m=>{ activeKey[[m.a,m.b].sort().join('#')]=1; });
    const mk=s=>{ if(s.slice(0,2)==='p:'){ const id=s.slice(2); return {id:id,lbl:P(id),w:st[id].w,ord:lastId(id)}; }
      const wl=s[0], mid=+s.slice(2); const m=T.matches.find(x=>x.id===mid); const s0=Math.min(st[m.a].w,st[m.b].w),s1=Math.max(st[m.a].w,st[m.b].w);
      return {slot:true,lbl:'#'+mid+(wl==='W'?' winner':' loser'),w:(wl==='W'?s1+1:s0),ord:mid}; };
    const pairs=Object.keys(inter).map(key=>{ const [sa,sb]=key.split('#'); const a=mk(sa),b=mk(sb); return (a.w>b.w||(a.w===b.w&&a.ord<=b.ord))?{a,b}:{a:b,b:a}; })
      .filter(pr=>!(pr.a.id&&pr.b.id&&activeKey[[pr.a.id,pr.b.id].sort().join('#')]));   // drop pairs already being played
    pairs.sort((x,y)=> (y.a.w+y.b.w)-(x.a.w+x.b.w) || x.a.ord-y.a.ord);
    const covered=Object.keys(inter).length*2;
    return { pairs, pending: covered<poolIds.length || pairs.some(pr=>pr.a.slot||pr.b.slot) };
  }

  // Tap a player in the live standings → their match history in THIS tournament (round, opponent, result).
  function openTourneyPlayer(id){
    const p=MC.state.players[id]; if(!p) return; const st=stats();
    const rows=T.matches.filter(m=>m.done&&(m.a===id||m.b===id)).sort((a,b)=>a.id-b.id);
    let body='';
    rows.forEach(m=>{ const R=m.round||'?';
      if(m.bye){ body+='<tr class="pmrow-ch"><td>Round '+R+'</td><td><span class="recbye">BYE</span></td><td>✓ win</td></tr>'; }
      else { const opp=(m.a===id)?m.b:m.a, won=(m.winner===id);
        body+='<tr'+(won?' class="pmrow-ch"':'')+'><td>Round '+R+'</td><td>'+logo(opp,'sm')+' '+esc(P(opp))+'</td><td>'+(won?'✓ won':'✕ lost')+'</td></tr>'; } });
    const act=T.matches.find(m=>!m.done&&(m.a===id||m.b===id));
    if(act){ const opp=(act.a===id)?act.b:act.a; body+='<tr><td>Round '+(act.round||(st[id].g+1))+'</td><td>'+logo(opp,'sm')+' '+esc(P(opp))+'</td><td style="color:var(--muted)">playing…</td></tr>'; }
    const wd=T.withdrawn.includes(id);
    const sub=(st[id].w-st[id].byes)+'–'+st[id].l+'–'+st[id].byes+' (W–L–B) · played '+st[id].g+'/'+T.gamesPer+(wd?' · withdrew':'');
    const card=document.getElementById('pmcard'); if(!card) return;
    card.innerHTML='<div class="pmhd"><div><div class="pmname">'+logo(id,'sm')+' '+esc(P(id))+'</div><div class="pmsub">'+sub+'</div></div><button class="pmx" aria-label="Close">×</button></div>'
      +'<table class="pmtbl"><thead><tr><th>Round</th><th>Opponent</th><th>Result</th></tr></thead><tbody>'+(body||'<tr><td colspan="3" style="padding:14px 20px;color:#977c50">No matches yet.</td></tr>')+'</tbody></table>';
    const mo=document.getElementById('pmodal'); if(mo) mo.classList.add('on');
  }
  // Final results — a podium window for the players who finished with fewer than 2 losses.
  function showPodium(){
    const st=stats(), liveP=T.players.filter(p=>!T.withdrawn.includes(p));
    let list=liveP.filter(p=>st[p].l<2).sort((a,b)=> st[b].w-st[a].w||st[a].l-st[b].l||P(a).localeCompare(P(b)));
    if(!list.length) list=liveP.slice().sort((a,b)=> st[b].w-st[a].w||st[a].l-st[b].l||P(a).localeCompare(P(b))).slice(0,3);
    const byW={}; list.forEach(p=>{(byW[st[p].w]=byW[st[p].w]||[]).push(p);});
    const wls=Object.keys(byW).map(Number).sort((a,b)=>b-a);
    const tier=i=> (wls[i]!=null?byW[wls[i]]:[]);
    const rec=p=>(st[p].w-st[p].byes)+'–'+st[p].l+(st[p].byes?'–'+st[p].byes:'');
    const medal=['🥇','🥈','🥉'], lab=['1st','2nd','3rd'];
    const col=i=>{ const t=tier(i); if(!t.length) return '';
      const names=t.map(p=>'<div class="ppname">'+logo(p,'sm')+' '+esc(P(p))+'</div>').join('');
      return '<div class="pcol pcol'+(i+1)+'"><div class="pmedal">'+medal[i]+'</div>'+names+'<div class="pprec">'+rec(t[0])+'</div><div class="pstep">'+lab[i]+'</div></div>'; };
    const champs=tier(0);
    const title=(champs.length>1?'Co-Champions':'Champion')+' · '+MC.fmtDate(T.date);
    const podium='<div class="podium">'+col(1)+col(0)+col(2)+'</div>';
    const rest=list.filter(p=> wls.indexOf(st[p].w)>2 );
    let restHtml=''; if(rest.length){ restHtml='<div class="psub">Also finished under 2 losses</div>'; rest.forEach(p=>{ restHtml+='<div class="prow">'+logo(p,'sm')+' <b style="font-weight:600">'+esc(P(p))+'</b><span style="flex:1"></span><b>'+rec(p)+'</b></div>'; }); }
    const act='<button class="btn pri" data-tact="dofinish">🏁 Finish'+(T.rated?' & Export':'')+'</button>';
    const card=document.getElementById('pmcard'); if(!card) return;
    card.innerHTML='<div class="pmhd podiumhd"><div><div class="pmname">🏆 '+esc(title)+'</div><div class="pmsub">'+liveP.length+' players · '+(T.rated?'Rated':'Unrated · test')+'</div></div><button class="pmx" aria-label="Close">×</button></div>'
      +'<div class="podwrap">'+podium+restHtml+'<div style="text-align:center;margin-top:16px">'+act+'</div></div>';
    const db=card.querySelector('[data-tact="dofinish"]'); if(db) db.onclick=()=>finish();   // button lives in the modal, wire it directly
    const mo=document.getElementById('pmodal'); if(mo) mo.classList.add('on');
  }
  function setup(){
    const ids=Object.keys(MC.state.players).sort((a,b)=>P(a).localeCompare(P(b)));
    let list='';ids.forEach(id=>{list+='<div class="entrow"><label class="entpick"><input type="checkbox" data-ent="'+esc(id)+'"> '+logo(id,'sm')+' <span>'+esc(P(id))+'</span></label><button type="button" class="entpol" data-pol="'+esc(id)+'" data-out="0">2 losses: Keep</button></div>';});
    const today=new Date().toISOString().slice(0,10);
    return '<section class="sec"><div class="sh"><h2>New Tournament</h2><span class="note">'+GAMES_PER+' games each · co-champions on ties</span></div>'
      +'<div class="pad">'
      +'<div class="fld"><label>Type</label>'
      +'<label class="radrow"><input type="radio" name="trated" value="1"'+(OPT.ratedDefault!==false?' checked':'')+'> <b>Rated</b> — counts toward the Montclair Grand Prix ('+season()+')</label>'
      +'<label class="radrow"><input type="radio" name="trated" value="0"'+(OPT.ratedDefault===false?' checked':'')+'> <b>Unrated</b> — practice / test, not saved</label></div>'
      +'<div class="fld"><label>Event date</label><input class="inp" id="tDate" type="date" value="'+today+'"></div>'
      +'<div class="fld"><label>Entrants <span class="pill" id="tCount">0</span></label>'
      +'<div class="note" style="margin:0 0 6px">Per player, pick what happens at their 2nd loss: <b style="color:#2f6b34">Keep</b> = plays on · <b style="color:#b23b3b">Out</b> = auto-withdraws. No pop-ups during play; you can still withdraw anyone by hand from the bench.</div>'
      +'<div style="display:flex;gap:8px;flex-wrap:wrap;margin:6px 0"><input class="inp" id="tSearch" placeholder="Search…" style="max-width:220px"><button class="btn sm" data-tact="selall">Select all</button><button class="btn sm" data-tact="selnone">Clear</button><span style="flex:1"></span><button class="btn sm" data-tact="allkeep">All: Keep</button><button class="btn sm" data-tact="allout">All: Out</button></div>'
      +'<div class="entlist" id="tEnt">'+list+'</div></div>'
      +'<div class="fld"><label>Add a new player (also added to the roster)</label><div style="display:flex;gap:8px;flex-wrap:wrap"><input class="inp" id="tNew" placeholder="Full name" style="max-width:220px"><select class="inp" id="tNewClub" style="max-width:180px">'+clubOptions('')+'</select><button class="btn sm" data-tact="addnew">+ Add</button></div></div>'
      +'<button class="btn pri" data-tact="start">▶ Start tournament</button>'
      +'</div></section>';
  }
  function live(){
    const st=stats(), G=T.gamesPer;
    const act=T.matches.filter(m=>!m.done);
    const liveP=T.players.filter(p=>!T.withdrawn.includes(p));
    const freeP=liveP.filter(p=>!st[p].active&&st[p].g<G);
    const need=liveP.length*G; let gdone=0; liveP.forEach(p=>gdone+=st[p].g);
    const complete=act.length===0&&tourneyDone(st);
    let am='';act.forEach(m=>{const rnd=st[m.a].g+1;
      am+='<div class="matchcard"><div class="mrnd">Match #'+m.id+' · Round '+rnd+'</div><div class="mrow">'
      +'<button class="winbtn" data-tact="win" data-m="'+m.id+'" data-w="'+esc(m.a)+'">'+logo(m.a,'sm')+'<span class="wbn">'+esc(P(m.a))+'</span><span class="wbr">'+(st[m.a].w-st[m.a].byes)+'–'+st[m.a].l+(st[m.a].byes?' ·'+st[m.a].byes+'B':'')+'</span></button>'
      +'<span class="vs">beat?</span>'
      +'<button class="winbtn" data-tact="win" data-m="'+m.id+'" data-w="'+esc(m.b)+'">'+logo(m.b,'sm')+'<span class="wbn">'+esc(P(m.b))+'</span><span class="wbr">'+(st[m.b].w-st[m.b].byes)+'–'+st[m.b].l+(st[m.b].byes?' ·'+st[m.b].byes+'B':'')+'</span></button>'
      +'</div></div>';});
    if(!am)am='<div style="color:var(--muted);padding:6px 2px">No active matches — tap “Pair available”.</div>';
    const actLvl=act.length?Math.min.apply(null,act.filter(m=>!m.bye).map(m=>st[m.a].g)):null;
    const lastBye=p=>{let m=null;T.matches.forEach(x=>{if(x.done&&(x.a===p||x.b===p)&&(m===null||x.id>m.id))m=x;});return m&&m.bye;};
    let fl='';freeP.forEach(p=>{const ahead=actLvl!==null&&st[p].g>actLvl; const info=ahead?((lastBye(p)?'bye · ':'done · ')+'waiting for R'+(st[p].g+1)):('next R'+(st[p].g+1));
      fl+='<div class="freerow">'+logo(p,'sm')+'<b>'+esc(P(p))+'</b><span style="color:var(--muted);font-size:.85em">'+(st[p].w-st[p].byes)+'–'+st[p].l+'–'+st[p].byes+' · played '+st[p].g+'/'+G+' · '+info+'</span><span style="flex:1"></span>'+(ahead?'':'<button class="btn sm" data-tact="bye" data-p="'+esc(p)+'">Bye</button>')+'<button class="btn sm danger" data-tact="wd" data-p="'+esc(p)+'">Withdraw</button></div>';});
    if(!fl)fl='<div style="color:var(--muted);padding:6px 2px">Everyone is playing or finished.</div>';
    // NEXT ROUND preview (slots that resolve to names as results come in)
    const pv=previewNext(st); let pvHtml='';
    if(pv&&pv.pairs.length){
      pv.pairs.forEach(pr=>{ const side=e=>e.id?(logo(e.id,'sm')+'<b>'+esc(e.lbl)+'</b>'):'<span class="slot">'+esc(e.lbl)+'</span>';
        pvHtml+='<div class="pvrow">'+side(pr.a)+'<span class="vs">vs</span>'+side(pr.b)+'</div>'; });
      if(pv.pending)pvHtml+='<div style="color:var(--muted);font-size:.85em;padding:4px 2px">+ remaining pairings lock in once this round’s results are in.</div>';
    } else if(pv&&pv.pending){ pvHtml='<div style="color:var(--muted);padding:6px 2px">Next round will be set once this round’s results are in.</div>'; }
    // recorded matches (newest first), byes included
    // round number per match = games the players had completed before it + 1 (both equal)
    const rbById={}, gc={}; T.players.forEach(p=>gc[p]=0);
    T.matches.slice().sort((a,b)=>a.id-b.id).forEach(m=>{if(!m.done)return;rbById[m.id]=gc[m.a]+1;gc[m.a]++;if(!m.bye)gc[m.b]++;});
    const recs=T.matches.filter(m=>m.done).slice().reverse();
    let rl='';recs.forEach(m=>{const rb=rbById[m.id]||'?';
      if(m.bye) rl+='<div class="recrow"><span class="rnum">#'+m.id+' · R'+rb+'</span>'+logo(m.a,'sm')+'<b>'+esc(P(m.a))+'</b> <span class="recbye">BYE · win</span><span style="flex:1"></span><button class="btn sm danger" data-tact="delM" data-m="'+m.id+'">✕</button></div>';
      else {const w=m.winner,l=(m.a===w?m.b:m.a);
        rl+='<div class="recrow"><span class="rnum">#'+m.id+' · R'+rb+'</span>'+logo(w,'sm')+'<b>'+esc(P(w))+'</b> <span style="color:var(--muted)">def.</span> '+esc(P(l))+'<span style="flex:1"></span><button class="btn sm" data-tact="fixM" data-m="'+m.id+'" title="swap winner">Fix</button><button class="btn sm danger" data-tact="delM" data-m="'+m.id+'" title="delete match">✕</button></div>';}});
    if(!rl)rl='<div style="color:var(--muted);padding:6px 2px">No results recorded yet.</div>';
    const ord=liveP.concat(T.withdrawn).sort((a,b)=>st[b].w-st[a].w||st[a].l-st[b].l||P(a).localeCompare(P(b)));
    const rlab={}; {let i=0; while(i<ord.length){let j=i; while(j+1<ord.length&&st[ord[j+1]].w===st[ord[i]].w&&st[ord[j+1]].l===st[ord[i]].l)j++; const lab=(i===j)?String(i+1):((i+1)+'-'+(j+1)); for(let k=i;k<=j;k++)rlab[k]=lab; i=j+1;}}
    let sb='';ord.forEach((p,i)=>{const wd=T.withdrawn.includes(p);sb+='<tr class="'+(!wd&&st[p].g>=G?'top':'')+'"><td class="rk">'+rlab[i]+'</td><td class="nm"><span class="phname" data-ph="'+esc(p)+'">'+logo(p,'sm')+' '+esc(P(p))+'</span>'+(wd?' <span style="color:var(--bad);font-size:.78em">withdrew</span>':'')+'</td><td class="num"><span class="w">'+(st[p].w-st[p].byes)+'</span>–<span class="l">'+st[p].l+'</span>–<span class="byew">'+st[p].byes+'</span></td><td class="num">'+st[p].g+'/'+G+'</td></tr>';});
    const badge=T.rated?'<span class="rbadge rated">RATED</span>':'<span class="rbadge unrated">UNRATED · TEST</span>';
    const recCount=recs.length;
    return '<section class="sec"><div class="sh"><h2>'+MC.fmtDate(T.date)+' — Live</h2><span class="note">'+badge+' · '+liveP.length+' players · '+gdone+'/'+need+' games'+(complete?' · ✅ complete':'')+'</span></div>'
      +'<div class="toolbar"><button class="btn pri" data-tact="pair">⚡ Pair available</button><button class="btn" data-tact="undo">↶ Undo last</button><span style="flex:1"></span><button class="btn'+(complete?' pri':'')+'" data-tact="finish"'+(complete?'':' disabled')+'>🏁 Finish'+(T.rated?' & Export':'')+'</button><button class="btn sm danger" data-tact="cancel">Reset</button></div>'
      +'<div class="pad"><h4 class="th">Active matches — tap the winner</h4><div class="matches">'+am+'</div>'
      +(pvHtml?('<h4 class="th">Next round — preview</h4><div class="pvlist">'+pvHtml+'</div>'):'')
      +'<h4 class="th">Bench — waiting / byes</h4>'+fl+'</div>'
      +'<div class="sh" style="border-top:1px solid var(--line)"><h2 style="font-size:16px">Live standings</h2></div>'
      +'<div class="tablewrap"><table><thead><tr><th class="rk">#</th><th>Player</th><th class="num">W–L–B</th><th class="num">Games</th></tr></thead><tbody>'+sb+'</tbody></table></div>'
      +'<div class="sh" style="border-top:1px solid var(--line)"><h2 style="font-size:16px">Recorded matches</h2><span class="note">'+recCount+' · Fix = swap winner · ✕ = delete</span></div>'
      +'<div class="pad">'+rl+'</div></section>';
  }
  function finish(){
    const st=stats(), G=T.gamesPer;
    const liveP=T.players.filter(p=>!T.withdrawn.includes(p));
    if(!(T.matches.every(m=>m.done)&&tourneyDone(st))){alert('Not finished yet — play on until every active match is in and the winner is decided.');return;}
    const results=T.players.map(p=>({player:p,w:st[p].w,l:st[p].l,bp:st[p].w}));
    const elig=liveP.filter(p=>st[p].g>=1);
    const maxW=Math.max.apply(null,elig.map(p=>st[p].w));
    const champions=elig.filter(p=>st[p].w===maxW);
    let ru=[]; if(champions.length===1){const rest=elig.filter(p=>st[p].w<maxW);if(rest.length){const m2=Math.max.apply(null,rest.map(p=>st[p].w));ru=rest.filter(p=>st[p].w===m2);}}
    const champ='Champion'+(champions.length>1?'s':'')+': '+champions.map(x=>P(x)).join(', ');
    if(T.rated){
      const matches=T.matches.filter(m=>m.done).map(m=>({a:m.a,b:m.b,winner:m.winner,round:m.round||null,bye:!!m.bye}));
      const ev={date:T.date,players:T.players.length,results:results,champions:champions,runnersUp:ru,matches:matches};
      const S=season(), ss=MC.state.seasons[S]||(MC.state.seasons[S]={year:S,events:[]});
      ss.events=ss.events.filter(e=>e.date!==ev.date); ss.events.push(ev);
      const out={season:S,events:ss.events.slice().sort((a,b)=>a.date.localeCompare(b.date))};
      const blob=new Blob([JSON.stringify(out,null,2)],{type:'application/json'});const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=S+'.json';a.click();URL.revokeObjectURL(a.href);
      if(MC.invalidate)MC.invalidate();
      if(OPT.onSeasonEvent){ try{ OPT.onSeasonEvent(S, ev); }catch(e){} }   // publish to Firebase so standings update everywhere instantly
      alert('Saved! Standings updated live.\n\n'+champ+'.\n\n'+S+'.json also downloaded — commit it to data/'+S+'.json on GitHub as the permanent backup.\n\nIf you added new players, also Export players.json and commit it.');
    }
    try{document.getElementById('pmodal').classList.remove('on');}catch(e){}
    T=null; try{localStorage.removeItem(key());}catch(e){} emitLive(); render();
  }
  function bind(){
    const s=mountEl;
    const srch=s.querySelector('#tSearch'); if(srch)srch.oninput=()=>{const q=srch.value.toLowerCase();s.querySelectorAll('#tEnt .entrow').forEach(r=>{r.style.display=r.textContent.toLowerCase().includes(q)?'':'none';});};
    const cnt=()=>{const c=s.querySelector('#tCount');if(c)c.textContent=s.querySelectorAll('#tEnt input:checked').length;};
    s.querySelectorAll('#tEnt input').forEach(i=>i.onchange=cnt); cnt();
    const setPol=(b,out)=>{b.dataset.out=out?'1':'0';b.textContent='2 losses: '+(out?'Out':'Keep');b.classList.toggle('on',!!out);};
    s.querySelectorAll('.entpol').forEach(b=>b.onclick=(e)=>{e.preventDefault();e.stopPropagation();setPol(b,b.dataset.out!=='1');});
    s.querySelectorAll('[data-tact]').forEach(btn=>btn.onclick=()=>{
      const act=btn.dataset.tact;
      if(act==='selall'){s.querySelectorAll('#tEnt .entrow').forEach(r=>{if(r.style.display!=='none')r.querySelector('input').checked=true;});cnt();}
      else if(act==='selnone'){s.querySelectorAll('#tEnt input').forEach(i=>i.checked=false);cnt();}
      else if(act==='allkeep'){s.querySelectorAll('.entpol').forEach(b=>setPol(b,false));}
      else if(act==='allout'){s.querySelectorAll('.entpol').forEach(b=>setPol(b,true));}
      else if(act==='addnew'){const nm=(s.querySelector('#tNew').value||'').trim();if(!nm)return;const cl=s.querySelector('#tNewClub').value||null;const pid=uniqueId(MC.slug(nm));MC.state.players[pid]={id:pid,name:nm,club:cl};if(OPT.onRosterChange)OPT.onRosterChange();render();}
      else if(act==='start'){const ents=[...s.querySelectorAll('#tEnt input:checked')].map(i=>i.dataset.ent);if(ents.length<2){alert('Pick at least 2 players.');return;}const rated=(s.querySelector('input[name=trated]:checked')||{}).value!=='0';const outset=[...s.querySelectorAll('.entpol')].filter(b=>b.dataset.out==='1'&&ents.includes(b.dataset.pol)).map(b=>b.dataset.pol);const date=s.querySelector('#tDate').value||new Date().toISOString().slice(0,10);T={date:date,rated:rated,outset:outset,gamesPer:GAMES_PER,players:ents,withdrawn:[],matches:[],nextId:1};save();pair();render();}
      else if(act==='pair'){pair();render();}
      else if(act==='win'){const m=T.matches.find(x=>x.id==btn.dataset.m);if(m&&!m.done){m.done=true;m.winner=btn.dataset.w;save();
        const loser=(m.a===m.winner)?m.b:m.a; const st2=stats();
        const outAtL2 = T.outset ? T.outset.includes(loser) : T.dropAt2;   // per-player policy chosen at setup — no pop-ups
        if(outAtL2 && loser && !T.withdrawn.includes(loser) && st2[loser].l>=2 && st2[loser].g<T.gamesPer){ T.withdrawn.push(loser); save(); }
        pair();render();}}
      else if(act==='bye'){const bp=btn.dataset.p;addBye(bp,(stats()[bp].g)+1);save();pair();render();}
      else if(act==='wd'){const p=btn.dataset.p;if(!confirm(P(p)+' withdraws?'))return;const open=T.matches.find(x=>!x.done&&(x.a===p||x.b===p));if(open)T.matches=T.matches.filter(x=>x!==open);if(!T.withdrawn.includes(p))T.withdrawn.push(p);save();pair();render();}
      else if(act==='undo'){const dn=T.matches.filter(x=>x.done);if(!dn.length)return;const last=dn[dn.length-1];if(!confirm('Undo the last result?'))return;if(last.bye)T.matches=T.matches.filter(x=>x!==last);else{last.done=false;last.winner=null;}save();render();}
      else if(act==='fixM'){const m=T.matches.find(x=>x.id==btn.dataset.m);if(m&&m.done&&!m.bye){m.winner=(m.winner===m.a)?m.b:m.a;save();render();}}
      else if(act==='delM'){const m=T.matches.find(x=>x.id==btn.dataset.m);if(m&&confirm('Delete this match? The player(s) will go back into pairing.')){T.matches=T.matches.filter(x=>x!==m);save();pair();render();}}
      else if(act==='cancel'){if(confirm('Reset — delete this entire tournament and start over?')){T=null;try{localStorage.removeItem(key());}catch(e){}emitLive();render();}}
      else if(act==='finish'){showPodium();}
      else if(act==='dofinish'){finish();}
    });
    s.querySelectorAll('[data-ph]').forEach(el=>el.onclick=()=>openTourneyPlayer(el.getAttribute('data-ph')));
  }
  function render(){ if(!mountEl)return; mountEl.innerHTML = T?live():setup(); bind();
    if(T){ const st=stats(); if(!anyActive()&&tourneyDone(st)&&!T._celebrated){ T._celebrated=true; save(); showPodium(); } }
  }
  function mount(sel, opts){ OPT=opts||{}; mountEl=(typeof sel==='string')?document.querySelector(sel):sel; load(); render(); }
  return { mount, render };
})();
