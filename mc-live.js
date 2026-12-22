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
    // last results
    let rec=''; (snap.recent||[]).forEach(m=>{
      if(m.bye){ rec+='<div class="lrrow"><span class="lrr">R'+(m.r||'?')+'</span>'+logo(m.bye,'sm')+'<b>'+esc(P(m.bye))+'</b> <span class="recbye">BYE · win</span></div>'; }
      else { rec+='<div class="lrrow"><span class="lrr">R'+(m.r||'?')+'</span>'+logo(m.w,'sm')+'<b>'+esc(P(m.w))+'</b> <span class="muted">def.</span> '+esc(P(m.l))+'</div>'; }
    });
    if(!rec) rec='<div class="muted" style="padding:6px 2px">No results yet.</div>';
    // currently playing (optional, compact)
    let act=''; (snap.activeMatches||[]).forEach(m=>{ act+='<div class="lrrow"><span class="lrr">R'+(m.r||'?')+'</span>'+logo(m.a,'sm')+'<b>'+esc(P(m.a))+'</b> <span class="vs">vs</span> '+logo(m.b,'sm')+'<b>'+esc(P(m.b))+'</b></div>'; });

    const when=snap.date?MC.fmtDate(snap.date):'';
    const badge=snap.rated?'<span class="rbadge rated">RATED</span>':'<span class="rbadge unrated">UNRATED · TEST</span>';
    const status=snap.complete?'<span class="livedot done"></span> Complete':'<span class="livedot"></span> Live';
    return '<section class="sec livewrap">'
      +'<div class="sh"><h2>'+esc(when)+' — '+status+'</h2><span class="note">'+badge+' · '+(snap.players||S.length)+' players</span></div>'
      +'<div class="livegrid">'
        +'<div class="livecol">'
          +'<div class="livehd">Standings <span class="lscol">W–L–B</span></div>'
          +'<div class="livestand">'+body+'</div>'
        +'</div>'
        +'<div class="livecol livecol2">'
          +(act?('<div class="livehd">On now</div><div class="liverec">'+act+'</div>'):'')
          +'<div class="livehd">Latest results</div><div class="liverec">'+rec+'</div>'
        +'</div>'
      +'</div></section>';
  }
  return { init, publish, subscribe, renderLive, readLocal };
})();
