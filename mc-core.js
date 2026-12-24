/* ============================================================
   Montclair Monthly Backgammon — shared core
   Used by index.html (public), control.html (organizer), preview.
   Matches the original site's format: tiles, Player/Club Rankings,
   per-event Tournament Results, player modal. Scoring rule inside.
   ============================================================ */
window.MC = (function(){
  "use strict";

  const START_YEAR = 2025;
  const RULE = { win:1, attend:1, champ:4, runnerUp:2 };
  // champion(s) = players finishing with fewer than two losses.
  // single champion: +4 champ, +2 runner-up (most wins among the rest, split on ties)
  // co-champions (>=2): combined 6-pt pool split equally, no separate runner-up

  const state = { players:{}, clubs:{}, clubOrder:[], seasons:{}, years:[], repo:null };
  const _sv = {};   // season-view cache

  /* ===== helpers ===== */
  const esc = s => String(s==null?'':s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
  const pct = (w,l)=>{const g=w+l;return g?(w/g*100):0;};
  const fmtPct = (w,l)=>{const g=w+l;return g?Math.round(w/g*100)+'%':'—';};
  const trimNum = n=>{const r=Math.round(n*100)/100;return String(r);};
  const slug = s=>s.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g,'').replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'');
  const hue = s=>{let h=0;for(let i=0;i<s.length;i++)h=(h*31+s.charCodeAt(i))%360;return h;};
  const initials = name=>(name||'?').split(/\s+/).map(w=>w[0]).join('').slice(0,3).toUpperCase();
  const fmtDate = iso=>new Date(iso+'T00:00:00').toLocaleDateString('en-US',{month:'short',day:'numeric',year:'numeric'});
  const medal = r=>({1:'🥇',2:'🥈',3:'🥉'}[r]||r);
  const ordP = n=>{const t=['th','st','nd','rd'],v=n%100;return n+(t[(v-20)%10]||t[v]||t[0]);};

  /* ===== data loading ===== */
  async function loadJSON(path){try{const r=await fetch(path,{cache:'no-store'});if(!r.ok)return null;return await r.json();}catch(e){return null;}}
  function applyRoster(obj){
    state.clubs={}; state.players={}; state.clubOrder=[];
    (obj.clubs||[]).forEach(c=>{state.clubs[c.id]={id:c.id,name:c.name,logo:c.logo||null};state.clubOrder.push(c.id);});
    (obj.players||[]).forEach(p=>{state.players[p.id]={id:p.id,name:p.name,club:p.club||null};});
    for(const k in _sv) delete _sv[k];
  }
  async function loadAll(opts){
    opts=opts||{};
    const pj=await loadJSON('data/players.json'); if(!pj) return {ok:false};
    state.repo=pj;
    let draft=null;
    if(opts.useDraft && opts.draftKey){try{const d=localStorage.getItem(opts.draftKey);if(d)draft=JSON.parse(d);}catch(e){}}
    applyRoster(draft||pj);
    const thisYear=new Date().getFullYear(), endYear=Math.max(2027,thisYear+1);
    state.years=[];
    for(let y=START_YEAR;y<=endYear;y++){const d=await loadJSON('data/'+y+'.json');state.seasons[y]={year:y,events:(d&&d.events)?d.events:[]};state.years.push(y);}
    for(const k in _sv) delete _sv[k];
    return {ok:true, draft:!!draft};
  }
  function invalidate(){ for(const k in _sv) delete _sv[k]; }
  // for offline preview: set data directly
  function setData(roster, seasonsObj, years){
    applyRoster(roster); state.repo=roster; state.seasons={}; state.years=years.slice();
    years.forEach(y=>state.seasons[y]={year:y,events:(seasonsObj[y]&&seasonsObj[y].events)?seasonsObj[y].events:[]});
    for(const k in _sv) delete _sv[k];
  }

  /* ===== scoring / aggregation ===== */
  function aggregate(events){
    const m={}, g=id=>m[id]||(m[id]={events:0,w:0,l:0,pts:0,titles:0,runnerUps:0,titlesN:0,runnerUpsN:0,monthlyWins:0});
    events.forEach(e=>{
      (e.results||[]).forEach(r=>{const x=g(r.player);x.events++;x.w+=r.w;x.l+=r.l;x.pts+=r.w*RULE.win+RULE.attend;});
      const ch=e.champions||[], ru=e.runnersUp||[];
      if(ch.length>1){ch.forEach(id=>{const x=g(id);x.pts+=(RULE.champ+RULE.runnerUp)/ch.length;x.titles+=1/ch.length;x.titlesN+=1;x.monthlyWins+=1/ch.length;});}
      else if(ch.length===1){const x=g(ch[0]);x.pts+=RULE.champ;x.titles+=1;x.titlesN+=1;x.monthlyWins+=1;ru.forEach(id=>{const y=g(id);y.pts+=RULE.runnerUp/ru.length;y.runnerUps+=1/ru.length;y.runnerUpsN+=1;});}
    });
    return m;
  }
  const rankPlayers = m=>Object.keys(m).map(id=>({id,...m[id]})).sort((a,b)=>b.pts-a.pts||pct(b.w,b.l)-pct(a.w,a.l)||b.w-a.w||b.monthlyWins-a.monthlyWins||pname(a.id).localeCompare(pname(b.id)));
  function allEvents(){let all=[];state.years.forEach(y=>all=all.concat(state.seasons[y].events));return all;}
  function derivePodium(results){const ch=results.filter(r=>r.l<2).map(r=>r.player);let ru=[];if(ch.length===1){const rest=results.filter(r=>!ch.includes(r.player));if(rest.length){const mw=Math.max(...rest.map(r=>r.w));ru=rest.filter(r=>r.w===mw).map(r=>r.player);}}return {champions:ch,runnersUp:ru};}

  /* ===== season view (cached) ===== */
  function seasonView(year){
    if(_sv[year]) return _sv[year];
    const s=state.seasons[year]||{events:[]};
    const m=aggregate(s.events);
    const players=rankPlayers(m).map((p,i)=>({...p,rank:i+1}));
    const cm={};players.forEach(p=>{const cid=state.players[p.id]?state.players[p.id].club:null;if(!cid)return;const c=cm[cid]||(cm[cid]={id:cid,players:0,w:0,l:0,pts:0});c.players++;c.w+=p.w;c.l+=p.l;c.pts+=p.pts;});
    const clubs=Object.keys(cm).map(id=>cm[id]).sort((a,b)=>b.pts-a.pts||pct(b.w,b.l)-pct(a.w,a.l)).map((c,i)=>({...c,rank:i+1}));
    let events=s.events.map(e=>{
      const rows=(e.results||[]).slice().sort((a,b)=>a.l-b.l||b.w-a.w||((b.bp||0)-(a.bp||0)));
      const champs=e.champions||[], ru=e.runnersUp||[];
      const standings=rows.map((r,i)=>({rank:i+1,id:r.player,w:r.w,l:r.l,bp:(r.bp!=null?r.bp:0),champ:champs.indexOf(r.player)>=0}));
      return {date:e.date,label:fmtDate(e.date),n:rows.length,champs,co:champs.length>1,runnersUp:ru,standings};
    }).sort((a,b)=>b.date.localeCompare(a.date));
    const V={players,clubs,events,updated:events.length?events[0].label:''};
    _sv[year]=V; return V;
  }

  /* ===== name / club / logo ===== */
  const pname = id=>{const p=state.players[id];return p?p.name:id;};
  const clubName = id=>id&&state.clubs[id]?state.clubs[id].name:'Unaffiliated';
  function clubLogo(clubId,variant){
    const c=clubId?state.clubs[clubId]:null;
    const cls=variant==='sm'?'clogo-sm':(variant==='lg'?'clogo lg':'clogo');
    if(c&&c.logo) return '<img class="'+cls+'" src="'+c.logo+'" alt="'+esc(c.name)+'">';
    if(c) return '<span class="'+cls+' fb" title="'+esc(c.name)+'" style="background:hsl('+hue(c.name)+',52%,42%)">'+esc(initials(c.name))+'</span>';
    return '<span class="'+cls+' fb" title="Unaffiliated" style="background:#b9ab93">·</span>';
  }
  // player link: small club logo + name (logo always next to the name)
  const pcell = id=>{const p=state.players[id];return '<span class="plink" data-p="'+esc(id)+'">'+clubLogo(p?p.club:null,'sm')+'<span class="nm">'+esc(p?p.name:id)+'</span></span>';};
  // club column text (no logo; muted if unaffiliated)
  const clubText = id=>'<span class="clubtag'+(id?'':' muted')+'">'+esc(clubName(id))+'</span>';
  // club cell with logo (for club rankings)
  const clubCellLogo = id=>'<span class="clubcell">'+clubLogo(id,'')+'<b>'+esc(clubName(id))+'</b></span>';
  // clickable combined podium cell (championships + runner-ups) → opens the breakdown
  const honourCombo = (id,t,r)=>{const n=(t||0)+(r||0);return n>0 ? '<span class="tlink" data-tp="'+esc(id)+'">'+n+'</span>' : '<span style="color:#b9ab93">—</span>';};

  const tile=(k,v,m)=>'<div class="tile"><div class="k">'+k+'</div><div class="v">'+v+'</div><div class="m">'+m+'</div></div>';

  /* ===== All-Time ===== */
  function renderAllTime(){
    const m=aggregate(allEvents());
    const byPts=rankPlayers(m).slice(0,10);
    const byWins=Object.keys(m).map(id=>({id,...m[id]})).sort((a,b)=>b.w-a.w||a.l-b.l||b.pts-a.pts||pname(a.id).localeCompare(pname(b.id)));
    const leader=byPts[0]||{}, winman=byWins[0]||{};
    let t1='';byPts.forEach((r,i)=>{t1+='<tr class="'+(i<3?'top':'')+'"><td class="rk">'+medal(i+1)+'</td><td class="nm">'+pcell(r.id)+'</td><td>'+clubText(state.players[r.id].club)+'</td><td class="pts">'+trimNum(r.pts)+'</td><td class="num">'+honourCombo(r.id,r.titlesN,r.runnerUpsN)+'</td><td class="num">'+r.events+'</td></tr>';});
    let t2='';byWins.forEach((r,i)=>{t2+='<tr class="'+(i<3?'top':'')+'"><td class="rk">'+(i+1)+'</td><td class="nm">'+pcell(r.id)+'</td><td>'+clubText(state.players[r.id].club)+'</td><td class="num"><span class="w">'+r.w+'</span>–<span class="l">'+r.l+'</span></td><td class="num">'+fmtPct(r.w,r.l)+'</td><td class="num">'+r.events+'</td></tr>';});
    return `
    <div class="seasonhero"><div class="t">All-Time Records</div><div class="s">Every Montclair season combined</div>
      <div class="tiles">
        ${tile('Points Leader',esc(pname(leader.id))||'—',trimNum(leader.pts||0)+' pts')}
        ${tile('Most Wins',esc(pname(winman.id))||'—',(winman.w||0)+'–'+(winman.l||0))}
        ${tile('Players',Object.keys(m).length,'all-time')}
        ${tile('Seasons',state.years.filter(y=>state.seasons[y].events.length).length,'since '+START_YEAR)}
      </div></div>
    <section class="sec"><div class="sh"><h2>🏆 All-Time Montclair Points</h2><span class="note pill">Top 10</span></div>
      <div class="tablewrap"><table><thead><tr><th class="rk">#</th><th>Player</th><th>Club</th><th class="pts">Pts</th><th class="num">Podium Finishes</th><th class="num">Ev</th></tr></thead><tbody>${t1}</tbody></table></div>
      <div class="legend">Total Grand Prix points across every season. Podium Finishes = championships (shared wins count too) + runner-ups. Tap a name, or the podium number, for the breakdown.</div></section>
    <section class="sec"><div class="sh"><h2>🎲 All-Time Winningest</h2><span class="note">All players, by match wins</span></div>
      <div class="tablewrap"><table><thead><tr><th class="rk">#</th><th>Player</th><th>Club</th><th class="num">W–L</th><th class="num">Win %</th><th class="num">Ev</th></tr></thead><tbody>${t2}</tbody></table></div></section>`;
  }

  /* ===== Season ===== */
  function renderSeason(year){
    const s=state.seasons[year];
    if(!s||!s.events.length){
      return `<div class="seasonhero"><div class="t">Grand Prix ${year}</div><div class="s">Season Standings</div></div>
        <section class="sec"><div class="empty"><div class="big">${year} season — ready to go</div>No tournaments recorded yet. Results will appear here automatically as ${year} events are played.</div></section>`;
    }
    const V=seasonView(year), P=V.players, C=V.clubs, E=V.events;
    const ld=P[0]||{}, tc=C[0]||{};
    const tiles=tile('Points Leader',esc(pname(ld.id))||'—',trimNum(ld.pts||0)+' pts · '+esc(clubName(state.players[ld.id].club)))
      +tile('Top Club',esc(clubName(tc.id))||'—',trimNum(tc.pts||0)+' pts')
      +tile('Events Played',E.length+' / 12',year+' season')
      +tile('Active Players',P.length,'across '+C.length+' clubs');
    let pb='';P.forEach(p=>{pb+='<tr class="'+(p.rank<=3?'top':'')+'"><td class="rk">'+medal(p.rank)+'</td><td class="nm">'+pcell(p.id)+'</td><td>'+clubText(state.players[p.id].club)+'</td><td class="num">'+p.events+'</td><td class="num"><span class="w">'+p.w+'</span>–<span class="l">'+p.l+'</span></td><td class="num">'+fmtPct(p.w,p.l)+'</td><td class="pts">'+trimNum(p.pts)+'</td></tr>';});
    let cb='';C.forEach(c=>{cb+='<tr class="'+(c.rank===1?'top':'')+'"><td class="rk">'+(c.rank===1?'🥇':c.rank)+'</td><td class="nm">'+clubCellLogo(c.id)+'</td><td class="num">'+c.players+'</td><td class="num"><span class="w">'+c.w+'</span>–<span class="l">'+c.l+'</span></td><td class="num">'+fmtPct(c.w,c.l)+'</td><td class="pts">'+trimNum(c.pts)+'</td></tr>';});
    let tabs='';E.forEach((e,i)=>{tabs+='<div class="etab'+(i===0?' on':'')+'" data-y="'+year+'" data-i="'+i+'">'+e.label.replace(', '+year,'')+'</div>';});
    const ev0=eventBlock(year,0);
    return `
    <div class="seasonhero"><div class="t">Grand Prix ${year}</div><div class="s">Season Standings · Updated ${V.updated}</div>
      <div class="tiles">${tiles}</div></div>
    <section class="sec"><div class="sh"><h2>🏅 Player Rankings</h2><span class="note">Grand Prix points — ${year}</span></div>
      <div class="tablewrap"><table><thead><tr><th class="rk">#</th><th>Player</th><th>Club</th><th class="num">Events</th><th class="num">W–L</th><th class="num">Win %</th><th class="pts">Pts</th></tr></thead><tbody>${pb}</tbody></table></div>
      <div class="legend">Points = 1 per match win + 1 for attending each event + 4 for a monthly win + 2 for runner-up (bonuses split on ties).</div></section>
    <section class="sec"><div class="sh"><h2>🏛️ Club Rankings</h2><span class="note">Total Grand Prix points by club</span></div>
      <div class="tablewrap"><table><thead><tr><th class="rk">#</th><th>Club</th><th class="num">Players</th><th class="num">W–L</th><th class="num">Win %</th><th class="pts">Pts</th></tr></thead><tbody>${cb}</tbody></table></div>
      <div class="legend">Only players who declared a club contribute points. Unaffiliated players earn personal points but no club points.</div></section>
    <section class="sec"><div class="sh"><h2>📅 Tournament Results</h2><span class="note">Standings for each event</span></div>
      <div class="etabs" data-ytabs="${year}">${tabs}</div>
      <div id="evmeta-${year}">${ev0.meta}</div>
      <div class="tablewrap"><table><thead><tr><th class="rk">#</th><th>Player</th><th>Club</th><th class="num">W–L</th><th class="pts">Pts</th></tr></thead><tbody id="evbody-${year}">${ev0.body}</tbody></table></div>
    </section>`;
  }
  function eventBlock(year,i){
    const V=seasonView(year), e=V.events[i]; if(!e) return {meta:'',body:''};
    const champ=(e.champs.length>1?'Co-champions: ':'Champion: ')+e.champs.map(id=>esc(pname(id))).join(', ');
    const meta='<div class="evmeta"><b>'+e.label+'</b> · '+e.n+' players · 🏆 '+champ+'</div>';
    let body='';e.standings.forEach(s=>{body+='<tr class="'+(s.champ?'champ':'')+'"><td class="rk">'+s.rank+'</td><td class="nm">'+pcell(s.id)+(s.champ?' 🏆':'')+'</td><td>'+clubText(state.players[s.id]?state.players[s.id].club:null)+'</td><td class="num"><span class="w">'+s.w+'</span>–<span class="l">'+s.l+'</span></td><td class="pts">'+trimNum(s.bp)+'</td></tr>';});
    return {meta,body};
  }
  function selectEvent(year,i){
    const V=seasonView(year); const blk=eventBlock(year,i);
    const em=document.getElementById('evmeta-'+year); if(em)em.innerHTML=blk.meta;
    const eb=document.getElementById('evbody-'+year); if(eb)eb.innerHTML=blk.body;
    const tabs=document.querySelector('[data-ytabs="'+year+'"]'); if(tabs)[...tabs.children].forEach((t,j)=>t.classList.toggle('on',j===i));
  }

  /* ===== player modal ===== */
  function initModal(){
    document.addEventListener('click',function(ev){
      const tl=ev.target.closest&&ev.target.closest('.tlink'); if(tl){openTitles(tl.getAttribute('data-tp'));return;}
      const pl=ev.target.closest&&ev.target.closest('.plink'); if(pl){openPlayer(pl.getAttribute('data-p'));return;}
      const et=ev.target.closest&&ev.target.closest('.etab'); if(et){selectEvent(+et.getAttribute('data-y'),+et.getAttribute('data-i'));return;}
      const pt=ev.target.closest&&ev.target.closest('.pmtab'); if(pt){const pane=pt.getAttribute('data-pane'),card=pt.closest('.pmcard');if(card){card.querySelectorAll('.pmtab').forEach(t=>t.classList.toggle('on',t===pt));card.querySelectorAll('.pmpane').forEach(q=>q.classList.toggle('on',q.getAttribute('data-pane')===pane));}return;}
      const m=document.getElementById('pmodal'); if(m&&ev.target===m)closeModal();
      const x=ev.target.closest&&ev.target.closest('.pmx'); if(x)closeModal();
    });
    document.addEventListener('keydown',e=>{if(e.key==='Escape')closeModal();});
  }
  function closeModal(){const m=document.getElementById('pmodal');if(m)m.classList.remove('on');}
  function openPlayer(id){
    const p=state.players[id]; if(!p) return;
    const agg=aggregate(allEvents())[id]||{events:0,w:0,l:0,pts:0};
    const evs=[];
    state.years.forEach(y=>{const V=seasonView(y);V.events.forEach(e=>{const s=e.standings.find(x=>x.id===id);if(s)evs.push({date:e.date,label:e.label,rank:s.rank,w:s.w,l:s.l,bp:s.bp,champ:s.champ,co:e.co,after:e.champs.length});});});
    evs.sort((a,b)=>b.date.localeCompare(a.date));   // newest first, by real date
    const titles=agg.titlesN||0;           // whole count of monthly wins (shared wins included)
    const runs=agg.runnerUpsN||0;
    let body='';evs.forEach(x=>{let fin,cls='';if(x.champ){fin='🏆 '+(x.co?'Co-champion':'Champion');cls=' class="pmrow-ch"';}else if(x.after===1&&x.rank===2){fin='🥈 Runner-up';}else{fin=ordP(x.rank)+' place';}body+='<tr'+cls+'><td>'+x.label+'</td><td>'+fin+'</td><td class="num"><span class="w">'+x.w+'</span>–<span class="l">'+x.l+'</span></td><td class="pts">'+trimNum(x.bp)+'</td></tr>';});
    const sub='<span class="clubtag'+(p.club?'':' muted')+'">'+clubLogo(p.club,'sm')+esc(clubName(p.club))+'</span> · '+evs.length+' events · '+agg.w+'–'+agg.l+' · '+trimNum(agg.pts)+' pts'+(titles?' · 🏆 '+trimNum(titles)+(titles>1?' titles':' title'):'')+(runs?' · 🥈 '+trimNum(runs)+(runs>1?' runner-ups':' runner-up'):'');
    // head-to-head — only events that stored per-match results (2027 onwards)
    const h2h={};
    allEvents().forEach(e=>{ if(!e.matches) return; e.matches.forEach(m=>{
      let opp=null; if(m.a===id)opp=m.b; else if(m.b===id)opp=m.a; else return;
      if(!h2h[opp])h2h[opp]={p:0,w:0,l:0};
      h2h[opp].p++; if(m.winner===id)h2h[opp].w++; else h2h[opp].l++;
    });});
    const opps=Object.keys(h2h).sort((a,b)=> h2h[b].p-h2h[a].p || h2h[b].w-h2h[a].w || pname(a).localeCompare(pname(b)));
    let hbody=''; opps.forEach(o=>{const r=h2h[o],pct=r.p?Math.round(r.w/r.p*100):0;
      hbody+='<tr><td class="nm">'+clubLogo(state.players[o]?state.players[o].club:null,'sm')+' '+esc(pname(o))+'</td><td class="num">'+r.p+'</td><td class="num"><span class="w">'+r.w+'</span>–<span class="l">'+r.l+'</span></td><td class="pts">'+pct+'%</td></tr>';});
    const card=document.getElementById('pmcard');
    card.innerHTML=`<div class="pmhd"><div><div class="pmname">${clubLogo(p.club,'sm')} ${esc(p.name)}</div><div class="pmsub">${sub}</div></div><button class="pmx" aria-label="Close">×</button></div>
      <div class="pmtabs"><button class="pmtab on" data-pane="events">Tournaments</button><button class="pmtab" data-pane="h2h">Head-to-head</button></div>
      <div class="pmpane on" data-pane="events"><table class="pmtbl"><thead><tr><th>Event</th><th>Finish</th><th class="num">W–L</th><th class="pts">Pts</th></tr></thead><tbody>${body||'<tr><td colspan="4" style="color:#977c50;padding:14px 20px">No events recorded.</td></tr>'}</tbody></table></div>
      <div class="pmpane" data-pane="h2h"><table class="pmtbl"><thead><tr><th>Opponent</th><th class="num">Played</th><th class="num">W–L</th><th class="pts">Win%</th></tr></thead><tbody>${hbody||'<tr><td colspan="4" style="color:#977c50;padding:14px 20px">No head-to-head games recorded yet.</td></tr>'}</tbody></table><div class="pmnote">Head-to-head is recorded from 2027 onwards.</div></div>`;
    document.getElementById('pmodal').classList.add('on');
  }

  function openTitles(id){
    const p=state.players[id]; if(!p) return;
    const agg=aggregate(allEvents())[id]||{titlesN:0,runnerUpsN:0};
    const rows=[];
    state.years.forEach(y=>{const V=seasonView(y);V.events.forEach(e=>{
      const isCh=e.champs.indexOf(id)>=0, isRu=(e.runnersUp||[]).indexOf(id)>=0;
      if(!isCh&&!isRu) return;
      let res,shared='';
      if(isCh){ if(e.co){res='🏆 Co-champion';shared=e.champs.filter(x=>x!==id).map(x=>pname(x)).join(', ');} else res='🏆 Champion'; }
      else res='🥈 Runner-up';
      rows.push({label:e.label,date:e.date,res,shared,ch:isCh});
    });});
    rows.sort((a,b)=>b.date.localeCompare(a.date));
    let body='';rows.forEach(x=>{body+='<tr'+(x.ch?' class="pmrow-ch"':'')+'><td>'+x.label+'</td><td>'+x.res+'</td><td style="color:#7a6547">'+(x.shared?('shared with '+esc(x.shared)):'—')+'</td></tr>';});
    const tot=(agg.titlesN||0)+(agg.runnerUpsN||0);
    const sub='<span class="clubtag'+(p.club?'':' muted')+'">'+clubLogo(p.club,'sm')+esc(clubName(p.club))+'</span> · '+tot+(tot===1?' podium finish':' podium finishes')+' · 🏆 '+(agg.titlesN||0)+' · 🥈 '+(agg.runnerUpsN||0);
    document.getElementById('pmcard').innerHTML=`<div class="pmhd"><div><div class="pmname">🏆 ${esc(p.name)}</div><div class="pmsub">${sub}</div></div><button class="pmx" aria-label="Close">×</button></div>
      <table class="pmtbl"><thead><tr><th>Event</th><th>Result</th><th>Shared</th></tr></thead><tbody>${body||'<tr><td colspan="3" style="padding:14px 20px;color:#977c50">No titles or runner-ups yet.</td></tr>'}</tbody></table>`;
    document.getElementById('pmodal').classList.add('on');
  }

  // ---- printable tournament summary (opens a styled page → browser "Save as PDF") ----
  function tourneySummary(ev, year){
    if(!ev){alert('No tournament data for this event.');return;}
    const asset=p=>{try{return new URL(p, location.href).href;}catch(e){return p;}};
    const title='Montclair Tournament';
    const dateStr=fmtDate(ev.date);
    const nPlayers=ev.players||(ev.results?ev.results.length:0);
    const champs=ev.champions||[]; const isCh=id=>champs.includes(id);
    const results=(ev.results||[]).slice().sort((a,b)=> b.w-a.w || a.l-b.l || pname(a.player).localeCompare(pname(b.player)));
    const ms=(ev.matches||[]); const hasRounds=ms.some(m=>m.round);
    const groups={}; ms.forEach(m=>{const r=hasRounds?(m.round||'?'):'all';(groups[r]=groups[r]||[]).push(m);});
    const rkeys=Object.keys(groups).sort((a,b)=>(a==='all'?0:+a)-(b==='all'?0:+b));
    const agg=aggregate([ev]);
    let roundsHtml='';
    rkeys.forEach(r=>{let rows='';groups[r].forEach(m=>{
      if(m.bye||!m.b){rows+='<li><b>'+esc(pname(m.a))+'</b> <span class="bye">— bye (free win)</span></li>';}
      else{const loser=(m.winner===m.a)?m.b:m.a;rows+='<li><b>'+esc(pname(m.winner))+'</b> <span class="beat">def.</span> '+esc(pname(loser))+'</li>';}});
      roundsHtml+='<div class="round"><h3>'+(r==='all'?'Matches played':'Round '+r)+'</h3><ol>'+rows+'</ol></div>';});
    if(!roundsHtml)roundsHtml='<p class="mut">No match data recorded.</p>';
    let stRows='';results.forEach((r,i)=>{const id=r.player;const g=r.w+r.l;const pc=g?Math.round(r.w/g*100)+'%':'—';
      stRows+='<tr'+(isCh(id)?' class="champ"':'')+'><td class="rk">'+(i+1)+'</td><td>'+(isCh(id)?'🏆 ':'')+esc(pname(id))+'</td><td class="mut">'+esc(clubName(state.players[id]?state.players[id].club:null))+'</td><td class="ctr">'+r.w+'–'+r.l+'</td><td class="ctr">'+pc+'</td></tr>';});
    const gpOrder=results.map(r=>r.player).sort((a,b)=>((agg[b]?agg[b].pts:0)-(agg[a]?agg[a].pts:0))||pname(a).localeCompare(pname(b)));
    let gpRows='';gpOrder.forEach(id=>{const a=agg[id]||{w:0,pts:0};const total=a.pts;const bonus=Math.round((total-a.w-1)*100)/100;
      gpRows+='<tr><td>'+(isCh(id)?'🏆 ':'')+esc(pname(id))+'</td><td class="ctr">'+a.w+'</td><td class="ctr">1</td><td class="ctr">'+(bonus?('+'+trimNum(bonus)):'—')+'</td><td class="ctr pts">'+trimNum(total)+'</td></tr>';});
    const html='<!doctype html><html><head><meta charset="utf-8"><title>'+esc(title)+' — '+esc(dateStr)+'</title><style>'
      +'@page{size:A4;margin:14mm}*{box-sizing:border-box}body{font-family:Georgia,"Times New Roman",serif;color:#2b1a0c;margin:0;padding:26px 30px;background:#fff}'
      +'.head{display:flex;align-items:center;gap:18px;border-bottom:3px solid #e3b25f;padding-bottom:14px}'
      +'.head img{height:64px;width:auto;object-fit:contain}.head .ttl{flex:1;text-align:center}'
      +'.head h1{font-size:26px;margin:0;color:#3a1d02;letter-spacing:.5px}.head .sub{color:#8a5a1f;font-size:14px;margin-top:4px}'
      +'h2{font-size:16px;color:#3a1d02;border-bottom:1px solid #e7dcc6;padding-bottom:4px;margin:22px 0 10px}'
      +'h3{font-size:13px;color:#8a5a1f;margin:10px 0 3px}.rounds{column-count:2;column-gap:28px}.round{break-inside:avoid;margin-bottom:6px}'
      +'ol{margin:0 0 0 20px;padding:0}li{margin:2px 0;font-size:13px}.beat{color:#8a5a1f;font-style:italic;font-size:12px}.bye{color:#977c50;font-size:12px}'
      +'table{width:100%;border-collapse:collapse;font-size:13px}th,td{padding:6px 8px;border-bottom:1px solid #eadfc9;text-align:left}tr{break-inside:avoid}'
      +'th{background:#f7f1e4;color:#3a1d02;font-size:11px;text-transform:uppercase;letter-spacing:.4px}'
      +'.ctr{text-align:center}.rk{text-align:center;color:#977c50;width:36px}.mut{color:#977c50}.pts{font-weight:bold;color:#3a1d02}tr.champ td{background:#fcf3dd}'
      +'.legend{color:#977c50;font-size:11px;margin-top:6px;font-style:italic}'
      +'.pbar{position:fixed;top:10px;right:12px}.pbar button{font-family:Arial,sans-serif;font-size:13px;padding:8px 14px;border:1px solid #c9b48a;background:#3a1d02;color:#fff;border-radius:8px;cursor:pointer}@media print{.pbar{display:none}}'
      +'</style></head><body>'
      +'<div class="pbar"><button onclick="window.print()">Print / Save as PDF</button></div>'
      +'<div class="head"><img src="'+asset('assets/cafe.png')+'" alt="Montclair Caf\u00e9"><div class="ttl"><h1>'+esc(title)+'</h1><div class="sub">'+esc(dateStr)+' &middot; '+nPlayers+' players &middot; Rated \u2014 Montclair Grand Prix '+year+'</div></div><img src="'+asset('assets/fm_badge.png')+'" alt="fmgammon"></div>'
      +'<h2>Matches by round</h2><div class="rounds">'+roundsHtml+'</div>'
      +'<h2>Final standings</h2><table><thead><tr><th class="rk">#</th><th>Player</th><th>Club</th><th class="ctr">W\u2013L</th><th class="ctr">Win%</th></tr></thead><tbody>'+stRows+'</tbody></table>'
      +'<h2>Montclair Grand Prix points</h2><table><thead><tr><th>Player</th><th class="ctr">Win pts</th><th class="ctr">Attend</th><th class="ctr">Bonus</th><th class="ctr">Total</th></tr></thead><tbody>'+gpRows+'</tbody></table>'
      +'<div class="legend">Points = 1 per match win + 1 for attending + 4 for champion + 2 for runner-up (bonuses split on ties).</div>'
      +'<scr'+'ipt>window.addEventListener("load",function(){setTimeout(function(){window.print();},350);});</scr'+'ipt>'
      +'</body></html>';
    const w=window.open('','_blank');
    if(!w){alert('Pop-up blocked — allow pop-ups for this page, then click Summary again.');return;}
    w.document.open();w.document.write(html);w.document.close();w.focus();
  }

  return {
    START_YEAR, RULE, state, tourneySummary,
    esc, pct, fmtPct, trimNum, slug, hue, initials, fmtDate, medal,
    loadJSON, applyRoster, loadAll, setData, invalidate,
    aggregate, rankPlayers, allEvents, derivePodium, seasonView,
    pname, clubName, clubLogo, pcell, clubText,
    renderAllTime, renderSeason,
    initModal, openPlayer, openTitles, closeModal, selectEvent
  };
})();
