/** Dashboard state and finite polling; independent of DOM, hosting and credentials. */
export const DASHBOARD_INTERVALS = Object.freeze({active:10000,idle:30000,catalog:60000,backlog:1000,maxBackoff:120000});
export const RUN_STATUS_LABELS = Object.freeze({running:'진행 중',completed:'작업 완료',failed:'실패',paused:'답변·확인 대기',interrupted:'중단'});
const stageLabels = {queued:'다음 단계 대기',running:'작업 중',done:'단계 완료',revise:'수정 결과 확인',needs_input:'사용자 답변 대기',paused:'확인 대기',failed:'단계 실패',completed:'단계 완료'};
const count = value => Number.isSafeInteger(value)&&value>=0?value:0;

export function describeRun(run) {
  const progress=run?.progress||{};
  return {status:run?RUN_STATUS_LABELS[run.status]||run.status:'실행을 선택하세요',stage:progress.stageId||'아직 시작한 단계가 없어요.',
    agent:['A','B'].includes(progress.agentId)?'담당 '+progress.agentId:'담당 대기',stageStatus:stageLabels[progress.stageStatus]||progress.stageStatus||'기록 대기',
    attempts:count(progress.attemptCount),completedAttempts:count(progress.completedAttemptCount),question:progress.question||'',summary:progress.summary||'',
    notice:progress.noticeStatus==='delivered'?'기본 담당에게 결과 전달됨':progress.noticeStatus==='failed'?'기본 담당 결과 전달 실패':'기본 담당 결과 전달 기록 없음',updatedAt:progress.updatedAt||run?.updatedAt||null};
}

export function mergeEventPage(events,page,after) {
  if(!Array.isArray(page?.events)||!Number.isSafeInteger(page.lastCursor)||page.lastCursor<after||page.events.some(event=>typeof event.id!=='string'||!Number.isSafeInteger(event.sequence)||event.sequence<=after||event.sequence>page.lastCursor)||page.hasMore&&page.lastCursor<=after)throw new Error('기록 순서를 확인할 수 없어요. 잠시 후 다시 시도합니다.');
  const known=new Set(events.map(event=>event.id));
  return {events:[...events,...page.events.filter(event=>{if(known.has(event.id))return false;known.add(event.id);return true;})].sort((a,b)=>a.sequence-b.sequence),cursor:page.lastCursor,hasMore:Boolean(page.hasMore)};
}

export function createDashboardController({request,onChange=()=>{},now=()=>Date.now(),schedule=(fn,ms)=>setTimeout(fn,ms),cancel=clearTimeout,yieldControl=()=>new Promise(resolve=>setTimeout(resolve,0)),maxPages=3}={}) {
  if(typeof request!=='function'||!Number.isInteger(maxPages)||maxPages<1||maxPages>10)throw new Error('Invalid dashboard dependencies.');
  let state={projects:[],projectId:'',runs:[],runId:'',run:null,events:[],cursor:0,notifications:[],unreadCount:0,busy:false,authRequired:false,error:'',lastUpdated:null,catchingUp:false};
  let active=false,generation=0,timer,flight,controller,queued=false,force=false,loadProjects=true,preferredProjectId='',nextCatalog=0,nextEvents=0,failures=0;
  const reads=new Map();
  const copy=()=>({...state,projects:[...state.projects],runs:[...state.runs],events:[...state.events],notifications:[...state.notifications]});
  const publish=()=>onChange(copy());
  const allowed=()=>active&&!state.authRequired;
  const invalidate=()=>{generation++;controller?.abort();cancel(timer);timer=undefined;};
  const resetRun=id=>{state={...state,runId:id,run:state.runs.find(run=>run.id===id)||null,cursor:0,events:[],catchingUp:false,lastUpdated:null};nextEvents=0;};
  const resetProject=id=>{state={...state,projectId:id,runs:[],notifications:[],unreadCount:0};resetRun('');nextCatalog=0;};
  function plan() {
    cancel(timer);timer=undefined;if(!allowed())return;
    const interval=failures?Math.min(DASHBOARD_INTERVALS.maxBackoff,5000*2**Math.min(failures-1,6)):Math.max(0,Math.min(nextCatalog,state.runId?nextEvents:Infinity)-now());
    timer=schedule(()=>{timer=undefined;refresh();},interval);
  }
  async function perform(token) {
    const current=()=>token===generation&&allowed();
    const forced=force;force=false;const signal=controller.signal;
    const call=(route,options={})=>request(route,{...options,signal});
    if(loadProjects){
      const data=await call('/api/projects');if(!current())return;
      state.projects=Array.isArray(data.projects)?data.projects:[];loadProjects=false;
      if(!state.projects.some(project=>project.id===state.projectId))resetProject(state.projects.some(project=>project.id===preferredProjectId)?preferredProjectId:state.projects[0]?.id||'');
      publish();
    }
    if(!state.projectId){nextCatalog=now()+DASHBOARD_INTERVALS.catalog;state.error='';failures=0;publish();return;}
    const projectId=state.projectId,base='/api/projects/'+encodeURIComponent(projectId);
    for(const [key,read] of reads){
      if(!current())return;
      if(read.projectId!==projectId){reads.delete(key);continue;}
      await call(base+'/notifications/'+encodeURIComponent(read.id)+'/read',{method:'POST',body:'{}'});if(!current())return;reads.delete(key);nextCatalog=0;
    }
    let catalogChanged=false;
    if(forced||now()>=nextCatalog){
      const [runs,notifications]=await Promise.all([call(base+'/runs'),call(base+'/notifications?limit=50')]);if(!current())return;
      const previous=new Set(state.runs.map(run=>run.id));state.runs=Array.isArray(runs.runs)?runs.runs:[];
      catalogChanged=state.runs.some(run=>!previous.has(run.id));
      state.notifications=Array.isArray(notifications.notifications)?notifications.notifications:[];state.unreadCount=count(notifications.unreadCount);
      if(!state.runId&&state.runs.length)resetRun(state.runs[0].id);
      // An inbox can select an older run outside the bounded runs list.
      state.run=state.runs.find(run=>run.id===state.runId)||state.run;
      nextCatalog=now()+DASHBOARD_INTERVALS.catalog;publish();
    }
    if(state.runId&&(forced||catalogChanged||now()>=nextEvents)){
      const selected=state.runId;
      for(let pageNumber=0;pageNumber<maxPages;pageNumber++){
        const page=await call(base+'/runs/'+encodeURIComponent(selected)+'/events?after='+state.cursor);if(!current())return;
        if((page.run?.id??page.run?.runId)!==selected)throw new Error('선택한 실행의 기록을 확인할 수 없어요.');
        const merged=mergeEventPage(state.events,page,state.cursor);
        // The run list refreshes every 60 seconds; keep the selected entry as fresh as its event page.
        state={...state,run:page.run,runs:state.runs.map(run=>run.id===selected?page.run:run),events:merged.events,cursor:merged.cursor,catchingUp:merged.hasMore,lastUpdated:now()};publish();
        if(!merged.hasMore)break;
        await yieldControl();if(!current())return;
      }
      nextEvents=now()+(state.catchingUp?DASHBOARD_INTERVALS.backlog:state.run?.status==='running'?DASHBOARD_INTERVALS.active:DASHBOARD_INTERVALS.idle);
    }
    state.error='';failures=0;publish();
  }
  function refresh(options={}) {
    if(options.force)force=true;if(options.reloadProjects)loadProjects=true;
    if(!allowed())return Promise.resolve();
    if(flight){if(options.force||options.reloadProjects)queued=true;return flight;}
    cancel(timer);timer=undefined;const token=generation;controller=new AbortController();state.busy=true;publish();
    flight=perform(token).catch(error=>{
      if(token!==generation||!active||error.name==='AbortError')return;
      if(error.authRequired||error.status===401){state.authRequired=true;state.error='웹 기록 로그인이 필요해요. 로그인 후 자동 갱신을 다시 시작합니다.';}
      // Only this polling path retries by itself, so only it promises an automatic retry.
      else {failures++;state.error=error.network?'기록 서버에 연결할 수 없어요. 연결이 돌아오면 자동으로 다시 시도합니다.':error.message||'기록 연결이 끊겼어요. 잠시 후 다시 시도합니다.';}
      publish();
    }).finally(()=>{
      controller?.abort();flight=null;controller=null;state.busy=false;publish();
      if(queued&&allowed()){queued=false;return refresh({force:true});}
      queued=false;plan();
    });
    return flight;
  }
  return {
    getState:copy,refresh,
    setActive(value,{preferred='',reloadProjects=false}={}){active=Boolean(value);if(preferred)preferredProjectId=preferred;invalidate();if(active)return refresh({force:true,reloadProjects});publish();return Promise.resolve();},
    authenticated(){state.authRequired=false;state.error='';failures=0;invalidate();publish();return refresh({force:true,reloadProjects:true});},
    selectProject(id){if(id===state.projectId)return refresh({force:true});invalidate();reads.clear();resetProject(id);state.error='';publish();return refresh({force:true});},
    selectRun(id){invalidate();resetRun(id);state.error='';publish();return refresh({force:true});},
    markRead(notification){if(!notification||notification.readAt||notification.projectId!==state.projectId)return Promise.resolve();reads.set(notification.id,{id:notification.id,projectId:notification.projectId});return refresh({force:true});},
    destroy(){active=false;invalidate();reads.clear();}
  };
}
