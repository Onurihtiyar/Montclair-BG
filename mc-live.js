/* ============================================================
   Montclair LIVE view — publish/subscribe the live tournament.
   Two data sources, used together:
     • Firebase Realtime Database  → remote spectators see it live (needs MC_FIREBASE config)
     • localStorage ('mc_live_v1') → same device, no backend needed (works right away)
   The control panel PUBLISHES snapshots; the public site SUBSCRIBES and renders.
   Needs window.MC (names, club logos). Firebase SDK is optional.
   ============================================================ */
window.MCLIVE = (function(){
  "use strict";
  const LKEY='mc_live_v1';
  let db=null;
  const esc=s=>MC.esc(s), P=id=>MC.pname(id),
        logo=(id,v)=>MC.clubLogo(MC.state.players[id]?MC.state.players[id].club:null,v);

  function init(cfg){
    if(cfg && cfg.databaseURL && window.firebase){
      try{ if(!firebase.apps.length) firebase.initializeApp(cfg); db=firebase.database(); }
      catch(e){ db=null; }
    }
  }
  function readLocal(){ try{const d=localStorage.getItem(LKEY);return d?JSON.parse(d):null;}catch(e){return null;} }
  // Called by the control panel after every change.
  function publish(snap){
    try{ localStorage.setItem(LKEY, JSON.stringify(snap)); }catch(e){}
    if(db){ try{ db.ref('live').set(snap); }catch(e){} }
  }
  // Called by the public site. Delivers the newest snapshot and keeps delivering as it changes.
  function subscribe(cb){
    if(db){ db.ref('live').on('value', s=>{ cb(s.val()||readLocal()||{active:false}); }); }
    else { cb(readLocal()||{active:false}); setInterval(()=>cb(readLocal()||{active:false}), 2000); }
  }

  // ---- permanent Grand Prix standings (hybrid: instant via Firebase + JSON backup via GitHub) ----
  // Control panel: when a RATED tournament finishes, push its event here (keyed by date, so it adds
  // one event without disturbing the others).
  function publishEvent(season, ev){ if(db&&ev&&ev.date){ try{ db.ref('seasons/'+season+'/events/'+ev.date).set(ev); }catch(e){} } }
  // Remove a recorded event (by date) from Firebase — standings drop it everywhere at once.
  function deleteEvent(season, date){ if(db&&date){ try{ db.ref('seasons/'+season+'/events/'+date).remove(); }catch(e){} } }
  // One-time read of all Firebase season events (resolves null if Firebase is off or slow).
  function fetchSeasonsOnce(){
    if(!db) return Promise.resolve(null);
    return new Promise(res=>{ let done=false; const to=setTimeout(()=>{if(!done){done=true;res(null);}},4000);
      db.ref('seasons').once('value').then(s=>{if(!done){done=true;clearTimeout(to);res(s.val()||null);}}).catch(()=>{if(!done){done=true;clearTimeout(to);res(null);}}); });
  }
  // Keep standings current without a reload.
  function subscribeSeasons(cb){ if(db){ db.ref('seasons').on('value', s=>cb(s.val()||null)); } }
  // Merge Firebase season events into MC.state (static data/<year>.json stays the base; Firebase adds/updates
  // by date). Returns true if anything changed. Used by both the public site and the control panel.
  function mergeSeasons(fb){
    if(!fb) return false; let changed=false;
    Object.keys(fb).forEach(y=>{ const yr=parseInt(y,10); if(!yr||!fb[y]) return;
      if(!MC.state.seasons[yr]){ MC.state.seasons[yr]={year:yr,events:[]}; changed=true; }
      if(MC.state.years.indexOf(yr)<0){ MC.state.years.push(yr); MC.state.years.sort((a,b)=>a-b); changed=true; }
      const evObj=fb[y].events||{};
      Object.keys(evObj).forEach(k=>{ const ev=evObj[k]; if(!ev||!ev.date) return;
        const arr=MC.state.seasons[yr].events, i=arr.findIndex(e=>e.date===ev.date);
        if(i>=0){ if(JSON.stringify(arr[i])!==JSON.stringify(ev)){ arr[i]=ev; changed=true; } }
        else { arr.push(ev); changed=true; }
      });
      MC.state.seasons[yr].events.sort((a,b)=>a.date.localeCompare(b.date));
    });
    return changed;
  }

  // ---- rendering ----
  function rankLabels(rows){                 // tie-aware rank ranges: "2-3", "4" ...
    const lab={}; let i=0;
    while(i<rows.length){ let j=i;
      while(j+1<rows.length && rows[j+1].w===rows[i].w && rows[j+1].l===rows[i].l) j++;
      const t=(i===j)?String(i+1):((i+1)+'-'+(j+1));
      for(let k=i;k<=j;k++) lab[k]=t; i=j+1;
    } return lab;
  }
  function stRow(r,label){
    return '<div class="lsrow'+(r.wd?' wd':'')+'"><span class="lsrk">'+label+'</span>'
      +'<span class="lsnm">'+logo(r.id,'sm')+' '+esc(P(r.id))+(r.wd?' <span class="lswd">withdrew</span>':'')+'</span>'
      +'<span class="lsrec"><b>'+r.w+'</b>–'+r.l+(r.b?'–'+r.b:'')+'</span></div>';
  }
  // --- rotating side panel ---
  let slideIx=0, rotTimer=null, rotSec=8, dotsBound=false, SLIDES=2;
  function applySlide(){
    const sl=document.querySelectorAll('.liveslide'); if(!sl.length) return;
    const n=sl.length; const ix=((slideIx%n)+n)%n;
    sl.forEach((el,i)=>el.classList.toggle('on',i===ix));
    document.querySelectorAll('.livedotnav').forEach((el,i)=>el.classList.toggle('on',i===ix));
  }
  function startRotation(sec){
    rotSec=sec||8;
    if(rotTimer) clearInterval(rotTimer);
    rotTimer=setInterval(()=>{ const n=document.querySelectorAll('.liveslide').length; if(n<2) return; slideIx=(slideIx+1)%n; applySlide(); }, rotSec*1000);
    if(!dotsBound){ dotsBound=true; document.addEventListener('click',e=>{ const d=e.target.closest&&e.target.closest('.livedotnav'); if(!d)return; const all=[].slice.call(document.querySelectorAll('.livedotnav')); const i=all.indexOf(d); if(i>=0){ slideIx=i; applySlide(); startRotation(rotSec); } }); }
  }

  function renderLive(snap){
    if(!snap || !snap.active){
      return '<section class="sec livewrap"><div class="liveempty">'
        +'<div class="livedot off"></div>'
        +'<div class="big">No live tournament right now</div>'
        +'<div class="muted">When an event is underway, the live standings and latest results show up here automatically.</div>'
        +'</div></section>';
    }
    const S=snap.standings||[];
    const lab=rankLabels(S);
    let body=''; S.forEach((r,i)=>{ body+=stRow(r,lab[i]); });
    // slide 2 — latest results
    let rec=''; (snap.recent||[]).forEach(m=>{
      if(m.bye){ rec+='<div class="lrrow"><span class="lrr">R'+(m.r||'?')+'</span>'+logo(m.bye,'sm')+'<b>'+esc(P(m.bye))+'</b> <span class="recbye">BYE · win</span></div>'; }
      else { rec+='<div class="lrrow"><span class="lrr">R'+(m.r||'?')+'</span>'+logo(m.w,'sm')+'<b>'+esc(P(m.w))+'</b> <span class="muted">def.</span> '+esc(P(m.l))+'</div>'; }
    });
    if(!rec) rec='<div class="muted" style="padding:6px 2px">No results yet.</div>';
    // slide 1 — now playing (with match numbers) + up next (next-round preview)
    let act=''; (snap.activeMatches||[]).forEach(m=>{ act+='<div class="lrrow"><span class="lrr">#'+m.id+'</span>'+logo(m.a,'sm')+'<b>'+esc(P(m.a))+'</b> <span class="vs">vs</span> '+logo(m.b,'sm')+'<b>'+esc(P(m.b))+'</b><span class="mr">R'+(m.r||'?')+'</span></div>'; });
    if(!act) act='<div class="muted" style="padding:6px 2px">No matches on right now.</div>';
    const pside=e=> (e.id)?(logo(e.id,'sm')+'<b>'+esc(P(e.id))+'</b>'):'<span class="slot">'+esc(e.s||'')+'</span>';
    let up=''; (snap.preview||[]).forEach(pr=>{ up+='<div class="lrrow">'+pside(pr.a)+'<span class="vs">vs</span>'+pside(pr.b)+'</div>'; });
    if(!up) up='<div class="muted" style="padding:6px 2px">'+(snap.previewPending?'Set once this round’s results are in.':'—')+'</div>';
    else if(snap.previewPending) up+='<div class="muted" style="font-size:.85em;padding:4px 2px">+ more lock in as results come.</div>';
    const slide1='<div class="livehd">Now playing</div><div class="liverec">'+act+'</div>'
      +'<div class="livehd" style="margin-top:12px">Up next — next round</div><div class="liverec">'+up+'</div>';
    const slide2='<div class="livehd">Latest results</div><div class="liverec">'+rec+'</div>';

    const when=snap.date?MC.fmtDate(snap.date):'';
    const badge=snap.rated?'<span class="rbadge rated">RATED</span>':'<span class="rbadge unrated">UNRATED · TEST</span>';
    const status=snap.complete?'<span class="livedot done"></span> Complete':'<span class="livedot"></span> Live';
    const html='<section class="sec livewrap">'
      +'<div class="sh"><h2>'+esc(when)+' — '+status+'</h2><span class="note">'+badge+' · '+(snap.players||S.length)+' players</span></div>'
      +'<div class="livegrid">'
        +'<div class="livecol">'
          +'<div class="livehd">Standings <span class="lscol">W–L–B</span></div>'
          +'<div class="livestand">'+body+'</div>'
        +'</div>'
        +'<div class="livecol livecol2">'
          +'<div class="liveslide'+(slideIx%SLIDES===0?' on':'')+'">'+slide1+'</div>'
          +'<div class="liveslide'+(slideIx%SLIDES===1?' on':'')+'">'+slide2+'</div>'
          +'<div class="livedots"><span class="livedotnav'+(slideIx%SLIDES===0?' on':'')+'"></span><span class="livedotnav'+(slideIx%SLIDES===1?' on':'')+'"></span></div>'
        +'</div>'
      +'</div></section>';
    setTimeout(applySlide,0);   // sync classes to current slide after the DOM swaps in
    return html;
  }
  return { init, publish, subscribe, renderLive, readLocal, startRotation, publishEvent, deleteEvent, fetchSeasonsOnce, subscribeSeasons, mergeSeasons };
})();
