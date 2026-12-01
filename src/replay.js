import { makeReplay, project, readDesk } from './live-world.js';

export function mountReplay(getGraphs, draw, changeMode, reduced) {
  const get = id => document.getElementById(id);
  const range = get('scrub'), play = get('play');
  let active = false, request, plan, timeline, generation=0, step=0, elapsed=0, timer, playing=false, stamp;
  function pause() {
    playing=false; cancelAnimationFrame(timer);
    play.textContent=plan && step===plan.steps.length ? 'Play again' : 'Play';
  }
  function show(next) {
    step=next;
    range.value=String(step);
    const frame=plan.frame(step), last=plan.steps[step-1];
    const end=step===plan.steps.length;
    frame.presentDay=end;
    if (end) frame.graphs=getGraphs();
    const count=frame.graphs.length+frame.outlines.length;
    const date=last?.at ? new Date(last.at).toLocaleString('en',{dateStyle:'medium',timeStyle:'short',timeZone:'UTC'})+' UTC' : '';
    const event=last ? last.row.item_id+' '+(last.remove ? 'removed' : 'placed') : 'Before the first placement';
    const caption=[date || (step ? 'Date unrecorded' : ''),event,count+' '+(count===1?'specimen':'specimens'),
      end?'Present day':'',timeline?.truncated?'Partial history':!timeline?'Published order':''].filter(Boolean).join(' · ');
    get('replay-caption').textContent=caption;
    range.setAttribute('aria-valuetext',caption);
    draw(frame,last);
  }
  function tick(now) {
    if (!playing) return;
    elapsed+=(now-stamp)*Number(get('speed').value); stamp=now;
    const next=Math.min(plan.steps.length,Math.floor(elapsed*plan.steps.length/plan.duration));
    if (next!==step) show(next);
    if (step===plan.steps.length) pause();
    else timer=requestAnimationFrame(tick);
  }
  function start() {
    if (!plan?.steps.length) return;
    if (step===plan.steps.length) show(0);
    elapsed=step*plan.duration/plan.steps.length; stamp=performance.now();
    playing=true; play.textContent='Pause'; timer=requestAnimationFrame(tick);
  }
  async function mode(next,focus=false) {
    if (next===active) return;
    active=next; const run=++generation; pause(); plan=null;
    get('replay').hidden=next;
    get('live-notes').hidden=next;
    get('replay-panel').hidden=!next;
    delete get('replay-panel').dataset.ready;
    changeMode(next);
    if (focus) get(next?'back-live':'replay').focus();
    if (!next) { draw(null); return; }
    play.disabled=range.disabled=true;
    get('replay-caption').textContent='Opening history…';
    draw({graphs:[],outlines:[]});
    request??=readDesk('timeline').then(data => data?.project===project && Array.isArray(data.items)?data:null).catch(()=>null);
    timeline=await request;
    if (run!==generation) return;
    plan=makeReplay(getGraphs(),timeline);
    range.max=String(plan.steps.length);
    play.disabled=range.disabled=!plan.steps.length;
    show(0); pause();
    get('replay-panel').dataset.ready='true';
    if (!reduced.matches && !document.hidden) start();
  }
  function navigate(next) {
    const url=new URL(location.href);
    if (next) { url.searchParams.set('replay','1'); url.hash='drawers'; }
    else url.searchParams.delete('replay');
    history.pushState(null,'',url);
    void mode(next,true);
  }
  const sync=() => mode(new URLSearchParams(location.search).get('replay')==='1');
  get('replay').onclick=e => {
    if (e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
    e.preventDefault(); navigate(true);
  };
  get('back-live').onclick=() => navigate(false);
  range.oninput=() => { if (plan) { show(range.valueAsNumber); pause(); } };
  play.onclick=() => playing ? pause() : start();
  addEventListener('popstate',sync);
  addEventListener('hashchange',()=>{ if (active && /^#r[0-9]{3}$/.test(location.hash)) pause(); });
  document.addEventListener('visibilitychange',() => { if (document.hidden) pause(); });
  reduced.addEventListener('change',() => { if (reduced.matches) pause(); });
  return {sync, atEnd:() => plan && step===plan.steps.length, refreshEnd:()=>show(step)};
}
