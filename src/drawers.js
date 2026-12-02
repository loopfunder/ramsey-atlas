import { AtlasWorld, handle, pollAtlas, pollInterval, readDesk, slotStatus } from './live-world.js';
import { mountReplay } from './replay.js';
import { connectPresence, worldPoint } from './world-presence.js';

function age(at) {
  if (!Number.isFinite(Date.parse(at))) return '';
  const minutes=Math.max(0,Math.floor((Date.now()-Date.parse(at))/60000));
  if (!minutes) return 'just now';
  if (minutes<60) return minutes+' min ago';
  if (minutes<1440) return Math.floor(minutes/60)+' hr ago';
  return Math.floor(minutes/1440)+' d ago';
}
function placed(row) {
  const who=handle(row?.handle);
  return who ? 'Placed by '+who : 'Placed · contributor unrecorded';
}

export function mountDrawers(initial, loadAtlas, renderCatalogue, openSlot) {
  const get=id=>document.getElementById(id);
  const grid=get('drawer-grid'), reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const world=new AtlasWorld();
  world.publish(initial);
  let replaying=false, previousBuilt=null, peers=[], people=null, wantsPresence=!reduced.matches;
  let pollTimer, request, first=true, activityLabels=new Map();

  function drawPeers() {
    for (const old of grid.querySelectorAll('.drawer-marker')) old.remove();
    for (const p of peers) {
      const tile=get('drawer-'+p.slot);
      if (!tile) continue;
      const dot=document.createElement('span');
      dot.className='drawer-marker'; dot.style.left=p.left+'%'; dot.style.top=p.top+'%';
      dot.setAttribute('role','img'); dot.setAttribute('aria-label',p.label); dot.title=p.label;
      tile.append(dot);
    }
    get('people-count').textContent=people===null?'':people+(people===1?' person here':' people here');
  }
  const presence=connectPresence(()=>import('https://loopfunder.com/js/world-presence.js'),(next,count)=>{
    peers=next; people=count; drawPeers();
  });
  function syncPresence() {
    const button=get('presence');
    button.setAttribute('aria-pressed',String(wantsPresence));
    button.textContent=wantsPresence?'Hide visitors':'Show visitors';
    return presence.set(wantsPresence && !replaying && !document.hidden);
  }
  get('presence').onclick=()=>{ wantsPresence=!wantsPresence; syncPresence(); };
  reduced.addEventListener('change',()=>{ wantsPresence=!reduced.matches; syncPresence(); });
  function sendPoint(event) {
    const tile=event.target.closest('[data-slot]');
    if (!tile) return;
    const rect=tile.getBoundingClientRect();
    const point=event.type==='pointermove' ? worldPoint(tile.dataset.slot,(event.clientX-rect.left)/rect.width,(event.clientY-rect.top)/rect.height) : worldPoint(tile.dataset.slot);
    presence.move(point);
  }
  document.getElementById('main').addEventListener('focusin',sendPoint);
  grid.addEventListener('pointermove',sendPoint);

  function renderStrip(graphs, slots) {
    const built=new Map(graphs.map(g=>[g.id,g]));
    const rows=[];
    for (const [id,row] of world.live) {
      if (!built.has(id)) rows.push({id,label:slotStatus(row),at:row.since});
    }
    const recent=[...world.arrivals].sort((a,b)=>Date.parse(b[1].at)-Date.parse(a[1].at));
    for (const [id,row] of recent.filter(([id])=>!world.live.has(id)).slice(0,5)) {
      rows.push({id,label:built.has(id)?placed(row):slotStatus(row),at:row.at});
    }
    // Removals stay out of the public feed: a removed graph simply leaves the drawers.
    const departures=[...world.departures].filter(([id,row])=>row.kind!=='removed' && !built.has(id) && !world.live.has(id) && !world.arrivals.has(id));
    for (const [id,row] of departures.sort((a,b)=>Date.parse(b[1].at)-Date.parse(a[1].at)).slice(0,3)) {
      rows.push({id,label:'Open again',at:row.at});
    }
    const next=new Map(rows.map(r=>[r.id,r.label]));
    const changes=rows.filter(r=>activityLabels.get(r.id)!==r.label).map(r=>r.id+' · '+r.label);
    for (const id of activityLabels.keys()) {
      if (!world.failures && !next.has(id) && !built.has(id) && slots.has(id) && world.departures.get(id)?.kind!=='removed') changes.push(id+' · Open again');
    }
    activityLabels=next;
    if (changes.length) get('world-announcement').textContent=changes.join('. ');
    const lines=rows.map(r=>{
      const li=document.createElement('li');
      const title=built.get(r.id)?.title ?? slots.get(r.id)?.title ?? r.id;
      const link=document.createElement(built.has(r.id)||slots.has(r.id)?'a':'span');
      if (link.tagName==='A') link.href='#'+r.id;
      link.textContent=title===r.id?r.id:r.id+' · '+title;
      li.append(link,document.createTextNode(' — '+[r.label,age(r.at)].filter(Boolean).join(' · ')));
      return li;
    });
    if (!lines.length) {
      const li=document.createElement('li');
      li.textContent='No recent activity to display.'; lines.push(li);
    }
    const list=get('activity-list');
    if (list.textContent!==lines.map(li=>li.textContent).join('')) {
      const focused=list.contains(document.activeElement) && document.activeElement.getAttribute('href');
      list.replaceChildren(...lines);
      if (focused) [...list.querySelectorAll('a')].find(a=>a.getAttribute('href')===focused)?.focus({preventScroll:true});
    }
  }

  function render(frame=null,last=null) {
    const historicalFrame=Boolean(frame && !frame.presentDay);
    const graphs=frame?.graphs ?? world.graphs;
    const built=new Map(graphs.map(g=>[g.id,g]));
    const open=new Map(world.index?.open?.map(item=>[item.item_id,item]));
    for (const id of world.withdrawn.keys()) {
      if (world.slots.has(id)) open.set(id,world.slots.get(id));
    }
    const outlines=new Map(frame?.outlines.map(row=>[row.item_id,row]));
    const ids=new Set([...world.index.graphs.map(g=>g.id),...open.keys(),...world.withdrawn.keys(),...outlines.keys()]);
    const focused=grid.contains(document.activeElement)?document.activeElement.dataset.slot:null;
    const old=new Set([...grid.children].map(tile=>tile.id));
    for (const id of [...ids].sort()) {
      const graph=built.get(id), item=open.get(id), historical=outlines.get(id);
      const row=historicalFrame ? null : world.status(id);
      const state=graph?'built':historical?'historical':historicalFrame?'empty':row?.state ?? (item?'open':'withdrawn');
      const label=graph ? (row?.state==='accepted'?placed(row):'Built') : historical?'Placed · picture pending':historicalFrame?'Empty drawer':item||row?slotStatus(row):'Open again';
      const title=graph?.title || historical?.title || item?.title || id;
      const accessible=[id,title,label].join(' · ');
      const domId='drawer-'+id;
      old.delete(domId);
      let tile=get(domId);
      const tag=graph?'a':item && !historicalFrame?'button':'span';
      if (!tile || tile.localName!==tag) {
        const replacement=document.createElement(tag);
        replacement.className='drawer'; replacement.id=domId; replacement.dataset.slot=id;
        if (graph) replacement.href='#'+id;
        if (tag==='button') { replacement.type='button'; replacement.onclick=()=>openSlot(id); }
        if (tile) tile.replaceWith(replacement);
        else grid.insertBefore(replacement,[...grid.children].find(el=>el.dataset.slot>id) ?? null);
        tile=replacement;
      }
      if (tile.getAttribute('aria-label')!==accessible || tile.dataset.state!==state) {
        tile.setAttribute('aria-label',accessible); tile.title=accessible; tile.dataset.state=state;
        const image=graph?'./thumbs/'+id+'.svg':!historicalFrame && item?'./'+item.detail.preview:null;
        const art=document.createElement(image?'img':'span');
        if (image) { art.src=image; art.alt=''; }
        else {
          art.className='drawer-symbol'; art.setAttribute('aria-hidden','true');
          art.textContent=historical?'◇':'·';
        }
        const hint=document.createElement('span'); hint.className='drawer-hint'; hint.textContent=label;
        tile.replaceChildren(art,document.createTextNode(id),hint);
        if (!graph && row) {
          const mark=document.createElement('span'); mark.className='work-mark';
          mark.setAttribute('aria-hidden','true'); mark.textContent=state==='claimed'?'⚑':'◌';
          tile.append(mark);
        }
      }
      if (graph && (previousBuilt && !previousBuilt.has(id) || frame && last?.row.item_id===id && !last.remove))
        tile.classList.add('arriving');
    }
    for (const domId of old) get(domId).remove();
    if (focused && !grid.contains(document.activeElement)) get('drawer-'+focused)?.focus({preventScroll:true});
    renderCatalogue({graphs,open:world.index.open===null?null:[...open.values()],fallback:world.index.fallback,
      status:id=>world.status(id),placement:id=>world.arrivals.has(id)?placed(world.arrivals.get(id)):'',
      arrived:id=>previousBuilt && !previousBuilt.has(id),replaying:Boolean(frame),presentDay:Boolean(frame?.presentDay)});
    previousBuilt=new Set(built.keys());
    if (!frame) renderStrip(graphs,open);
    drawPeers();
  }
  const replay=mountReplay(()=>world.graphs,render,next=>{
    replaying=next;
    for (const id of ['atlas-count','feature-stats','slots-count']) get(id).setAttribute('aria-live',next?'off':'polite');
    previousBuilt=null;
    syncPresence();
  },reduced);
  function updated() {
    if (!replaying) render();
    else if (replay.atEnd()) replay.refreshEnd();
  }
  async function poll() {
    if (document.hidden || request) return;
    const controller=new AbortController(), started=performance.now();
    request=controller;
    await pollAtlas(world,{signal:controller.signal,
      readIndex:first?async()=>initial:()=>loadAtlas(controller.signal),
      readActivity:cursor=>readDesk('activity',cursor,controller.signal),changed:updated});
    if (request!==controller) return;
    first=false; request=null;
    if (!document.hidden) pollTimer=setTimeout(poll,Math.max(0,pollInterval-(performance.now()-started)));
  }
  function stop() {
    clearTimeout(pollTimer); request?.abort(); request=null; first=false;
    presence.set(false);
  }
  document.addEventListener('visibilitychange',()=>{
    if (document.hidden) stop();
    else { syncPresence(); void poll(); }
  });
  addEventListener('pagehide',stop);
  addEventListener('pageshow',e=>{ if (e.persisted) { syncPresence(); void poll(); } });
  render();
  replay.sync();
  syncPresence();
  void poll();
}
