import test from 'node:test';
import assert from 'node:assert/strict';
import {createDashboardController,describeRun,mergeEventPage} from '../public/dashboard-state.mjs';

const flush=async()=>{for(let i=0;i<40;i++)await Promise.resolve();};
const deferred=()=>{let resolve;const promise=new Promise(done=>{resolve=done;});return {promise,resolve};};
function fixture(t,{hook,status='running',notifications=[]}={}) {
  let clock=0,nextId=0,yields=0;
  const timers=new Map(),calls=[],server={status,notifications,fail:false};
  const run=(id='r1')=>({id,status:server.status,progress:{stageId:'review',agentId:'B',stageStatus:'running',attemptCount:3,completedAttemptCount:2}});
  const base=async(route,options)=>{
    if(route==='/api/projects')return {projects:[{id:'p1',name:'First'},{id:'p2',name:'Second'}]};
    if(route.endsWith('/runs'))return {runs:[run()]};
    if(route.endsWith('/read')){const item=server.notifications.find(item=>route.includes('/'+item.id+'/'));item.readAt='2026-10-14T01:00:00Z';return {notification:item,unreadCount:server.notifications.filter(item=>!item.readAt).length};}
    if(route.endsWith('/notifications?limit=50'))return {notifications:server.notifications.map(item=>({...item})),unreadCount:server.notifications.filter(item=>!item.readAt).length};
    if(route.includes('/events?')){const after=Number(new URL(route,'https://test.invalid').searchParams.get('after'));const id=decodeURIComponent(route.split('/runs/')[1].split('/')[0]);return {run:run(id),events:after?[]:[{id:'event-'+route.split('/')[3],sequence:1}],lastCursor:Math.max(1,after),hasMore:false};}
    throw new Error('Unexpected request '+route+' '+options.method);
  };
  const request=async(route,options)=>{calls.push({route,options});return hook?hook(route,options,{base,server,run}):base(route,options);};
  const dashboard=createDashboardController({request,now:()=>clock,schedule:(fn,ms)=>{const id=++nextId;timers.set(id,{fn,at:clock+ms});return id;},cancel:id=>timers.delete(id),yieldControl:async()=>{yields++;}});
  t.after(()=>dashboard.destroy());
  const nextDelay=()=>timers.size?Math.min(...[...timers.values()].map(timer=>timer.at))-clock:null;
  const tick=async()=>{assert.equal(timers.size,1,'One finite polling timer');const [id,timer]=[...timers.entries()][0];clock=timer.at;timers.delete(id);timer.fn();await flush();};
  return {dashboard,calls,server,run,timers,nextDelay,tick,get yields(){return yields;}};
}

test('an inactive dashboard makes no API request; active events poll at ten seconds and catalogs at sixty',async t=>{
  const f=fixture(t);await f.dashboard.refresh({force:true});await flush();assert.equal(f.calls.length,0);assert.equal(f.timers.size,0);
  await f.dashboard.setActive(true);assert.equal(f.calls.length,4);assert.equal(f.nextDelay(),10000);
  for(let i=0;i<5;i++)await f.tick();
  assert.equal(f.calls.filter(call=>call.route.endsWith('/runs')).length,1);
  assert.equal(f.calls.filter(call=>call.route.includes('/events?')).length,6);
  await f.tick();assert.equal(f.calls.filter(call=>call.route.endsWith('/runs')).length,2);assert.equal(f.calls.filter(call=>call.route.includes('/notifications?')).length,2);
  assert.equal(f.calls.filter(call=>call.route.includes('/events?')).length,7);
});

test('completed and paused runs poll events at thirty seconds without refetching catalogs each time',async t=>{
  for(const status of ['completed','paused']){
    const f=fixture(t,{status});await f.dashboard.setActive(true);assert.equal(f.nextDelay(),30000);await f.tick();assert.equal(f.calls.length,5);assert.equal(f.nextDelay(),30000);f.dashboard.destroy();
  }
});

test('large timelines drain bounded pages with a yield and resume from the last cursor',async t=>{
  const f=fixture(t,{hook:async(route,options,{base,run})=>{
    if(!route.includes('/events?'))return base(route,options);
    const after=Number(new URL(route,'https://test.invalid').searchParams.get('after')),sequence=after+1;
    return {run:run(),events:[{id:'event-'+sequence,sequence}],lastCursor:sequence,hasMore:sequence<5};
  }});
  await f.dashboard.setActive(true);assert.equal(f.dashboard.getState().cursor,3);assert.equal(f.dashboard.getState().catchingUp,true);assert.equal(f.calls.filter(call=>call.route.includes('/events?')).length,3);assert.ok(f.yields>=2);assert.equal(f.nextDelay(),1000);
  await f.tick();assert.deepEqual(f.dashboard.getState().events.map(event=>event.sequence),[1,2,3,4,5]);assert.equal(f.dashboard.getState().catchingUp,false);assert.equal(f.nextDelay(),10000);
});

test('invalid cursor pages cannot advance past missing or mismatched event ranges',()=>{
  for(const page of [
    {events:[],lastCursor:1,hasMore:true},
    {events:[],lastCursor:0,hasMore:false},
    {events:[{id:'future',sequence:3}],lastCursor:2},
    {events:[{id:'old',sequence:1}],lastCursor:2},
    {events:[{id:'invalid',sequence:1.5}],lastCursor:2},
  ])assert.throws(()=>mergeEventPage([],page,1),/기록 순서/);
  const merged=mergeEventPage([{id:'first',sequence:1}],{events:[{id:'second',sequence:2},{id:'second',sequence:2}],lastCursor:2,hasMore:false},1);
  assert.deepEqual(merged.events.map(event=>event.id),['first','second']);assert.equal(merged.cursor,2);
});

test('hiding the dashboard aborts requests, ignores late replies, and leaves no background timer',async t=>{
  const held=deferred();let hold=true;
  const f=fixture(t,{hook:async(route,options,{base})=>route.includes('/events?')&&hold?held.promise:base(route,options)});
  const loading=f.dashboard.setActive(true);await flush();const pending=f.calls.at(-1);assert.ok(pending.route.includes('/events?'));
  await f.dashboard.setActive(false);assert.equal(pending.options.signal.aborted,true);held.resolve({run:f.run(),events:[{id:'stale',sequence:99}],lastCursor:99,hasMore:false});await loading;
  assert.equal(f.dashboard.getState().cursor,0);assert.deepEqual(f.dashboard.getState().events,[]);assert.equal(f.timers.size,0);
  hold=false;await f.dashboard.setActive(true);assert.equal(f.dashboard.getState().cursor,1);assert.equal(f.nextDelay(),10000);
});

test('switching projects while an old response is pending cannot mix their timelines',async t=>{
  const held=deferred();
  const f=fixture(t,{hook:async(route,options,{base})=>route.includes('/p1/runs/r1/events?')?held.promise:base(route,options)});
  const first=f.dashboard.setActive(true);await flush();const switched=f.dashboard.selectProject('p2');held.resolve({run:f.run(),events:[{id:'wrong-project',sequence:999}],lastCursor:999,hasMore:false});await Promise.all([first,switched]);
  assert.equal(f.dashboard.getState().projectId,'p2');assert.deepEqual(f.dashboard.getState().events.map(event=>event.id),['event-p2']);assert.equal(f.dashboard.getState().cursor,1);
});

test('refresh requests are single flight and repeated focus requests coalesce to one following cycle',async t=>{
  const held=deferred();let hold=true;
  const f=fixture(t,{hook:async(route,options,{base})=>route==='/api/projects'&&hold?held.promise:base(route,options)});
  const first=f.dashboard.setActive(true);await flush();const repeated=Array.from({length:8},()=>f.dashboard.refresh({force:true}));assert.equal(f.calls.length,1);
  hold=false;held.resolve({projects:[{id:'p1',name:'First'}]});await Promise.all([first,...repeated]);
  assert.equal(f.calls.filter(call=>call.route==='/api/projects').length,1);assert.equal(f.calls.filter(call=>call.route.includes('/events?')).length,2);assert.equal(f.timers.size,1);
});

test('401 stops all automatic and manual retries until an authentication event',async t=>{
  let authenticated=false;
  const f=fixture(t,{hook:async(route,options,{base})=>{if(!authenticated)throw Object.assign(new Error('Unauthorized'),{status:401});return base(route,options);}});
  await f.dashboard.setActive(true);assert.equal(f.dashboard.getState().authRequired,true);assert.equal(f.timers.size,0);const count=f.calls.length;
  await f.dashboard.refresh({force:true,reloadProjects:true});await f.dashboard.setActive(false);await f.dashboard.setActive(true);assert.equal(f.calls.length,count);
  authenticated=true;await f.dashboard.authenticated();assert.equal(f.dashboard.getState().authRequired,false);assert.equal(f.dashboard.getState().error,'');assert.equal(f.nextDelay(),10000);
});

test('network failures use bounded exponential backoff and a successful retry resets it',async t=>{
  let failing=true;
  const f=fixture(t,{hook:async(route,options,{base})=>{if(failing)throw new Error('Offline');return base(route,options);}});
  await f.dashboard.setActive(true);
  for(const delay of [5000,10000,20000,40000,80000,120000,120000]){assert.equal(f.nextDelay(),delay);await f.tick();}
  failing=false;await f.tick();assert.equal(f.dashboard.getState().error,'');assert.equal(f.nextDelay(),10000);
});

test('the completion inbox opens older runs outside the catalog and marks only its project notification read',async t=>{
  const notification={id:'n1',projectId:'p1',runId:'old-run',message:'Complete',createdAt:'2026-10-14T00:00:00Z',readAt:null};
  const f=fixture(t,{notifications:[notification]});await f.dashboard.setActive(true);assert.equal(f.dashboard.getState().unreadCount,1);
  await f.dashboard.selectRun('old-run');assert.equal(f.dashboard.getState().run.id,'old-run');assert.ok(!f.dashboard.getState().runs.some(run=>run.id==='old-run'));
  await f.dashboard.markRead({...notification,projectId:'p2'});assert.equal(f.calls.filter(call=>call.options.method==='POST').length,0);
  await f.dashboard.markRead(notification);const post=f.calls.find(call=>call.options.method==='POST');assert.equal(post.route,'/api/projects/p1/notifications/n1/read');assert.equal(post.options.body,'{}');assert.equal(f.dashboard.getState().unreadCount,0);assert.ok(f.dashboard.getState().notifications[0].readAt);
  assert.equal(f.dashboard.getState().run.id,'old-run');
});

test('new runs refresh the selected timeline when the catalog interval elapses',async t=>{
  let catalogReads=0;
  const f=fixture(t,{status:'completed',hook:async(route,options,{base,run})=>{
    if(route.endsWith('/runs'))return {runs:++catalogReads===1?[run()]:[run('new-run'),run()]};return base(route,options);
  }});
  await f.dashboard.setActive(true);await f.tick();await f.tick();assert.equal(f.dashboard.getState().runs[0].id,'new-run');assert.equal(f.dashboard.getState().run.id,'r1');assert.equal(f.calls.filter(call=>call.route.includes('/events?')).length,3);
});

test('progress descriptions retain questions and real attempt counts without inventing a percentage',()=>{
  const description=describeRun({status:'paused',progress:{stageId:'review',agentId:'B',stageStatus:'needs_input',attemptCount:5,completedAttemptCount:4,question:'Which scope?',noticeStatus:'failed'}});
  assert.equal(description.stage,'review');assert.equal(description.agent,'담당 B');assert.equal(description.stageStatus,'사용자 답변 대기');assert.equal(description.question,'Which scope?');assert.equal(description.attempts,5);assert.equal(description.completedAttempts,4);assert.match(description.notice,/실패/);assert.equal(Object.hasOwn(description,'percentage'),false);
  assert.equal(describeRun({status:'completed',progress:{attemptCount:-1,completedAttemptCount:Infinity}}).attempts,0);
});
