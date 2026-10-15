import {getWebHosting,initializeWebConnection} from './web-connection.mjs';
import {createDashboardController,describeRun,RUN_STATUS_LABELS as statuses} from './dashboard-state.mjs';
const labels = {run_started:'작업 시작',stage_started:'단계 시작',progress:'진행',handoff:'다음 담당에게 인계',question:'사용자 답변 필요',answer:'답변 접수',stage_completed:'단계 완료',run_completed:'작업 완료',run_failed:'실행 실패',run_paused:'일시 중지'};
// Exact app ID returned by the official managed Site plugin metadata.
const managedRecordApps = {'https://workflow-studio-mvp.gustjq2580.chatgpt.site':'asdk_app_sites_64daa61f2ae88191bd8a23a475201928'};
const el=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;};
export async function api(path,options={}) {
  const controller=new AbortController();let timedOut=false;
  const abort=()=>controller.abort();options.signal?.addEventListener('abort',abort,{once:true});if(options.signal?.aborted)abort();
  const timer=setTimeout(()=>{timedOut=true;controller.abort();},20000);
  try {
  const response=await fetch(path,{...options,signal:controller.signal,cache:'no-store',credentials:'same-origin',headers:{'Content-Type':'application/json',...options.headers}}).catch(error=>{
    // Browsers report an unreachable server as an English TypeError such as "Failed to fetch".
    if(timedOut||error?.name==='AbortError')throw error;
    throw Object.assign(new Error('기록 서버에 연결할 수 없어요. 연결 상태를 확인한 뒤 다시 시도해주세요.'),{network:true});
  });
  const body=await response.json().catch(()=>({error:'서버 응답을 읽을 수 없어요.'}));
  if(!response.ok){
    // A rejected login is a wrong secret, not an expired session.
    if(path==='/api/auth/login'&&response.status===401)throw Object.assign(new Error('서버 관리자 암호가 맞지 않아요. 다시 확인해주세요.'),{status:401});
    if(response.status===401||body.error?.code==='IDENTITY_REQUIRED'){
      const login=document.querySelector('#web-signin');if(login){login.dataset.authenticated='false';login.hidden=false;}const signout=document.querySelector('#web-signout');if(signout)signout.hidden=true;
      throw Object.assign(new Error('상단의 웹 기록 로그인을 누른 뒤 다시 시도해주세요.'),{authRequired:true,status:response.status});
    }
    throw Object.assign(new Error(body.error?.message||body.error||'기록을 불러오지 못했어요.'),{status:response.status});
  }
  return body;
  }catch(error){if(timedOut)throw new Error('서버 응답이 늦어지고 있어요. 잠시 후 다시 시도합니다.');throw error;}
  finally{clearTimeout(timer);options.signal?.removeEventListener('abort',abort);}
}

export async function ensureReportingProject(config) {
  const siteUrl=location.origin;
  const hosting=await getWebHosting();
  if(hosting.mode==='static')throw new Error('이 정적 웹에는 기록 서버가 없습니다. 웹 기록 선택을 끄면 설정·문서 ZIP을 바로 내려받을 수 있어요.');
  const id=config.reporting?.siteUrl===siteUrl?config.reporting.projectId:undefined;
  const {project}=await api('/api/projects',{method:'POST',body:JSON.stringify({id:id||crypto.randomUUID(),name:config.project.name})});
  if(hosting.mode==='portable')return {enabled:true,projectId:project.id,siteUrl,transport:'https',apiUrl:siteUrl+'/api'};
  const connectorId=managedRecordApps[siteUrl];
  return {enabled:true,projectId:project.id,siteUrl,...(connectorId?{connectorId}:{})};
}

export function initializeRecords({getConfig}) {
  const $=selector=>document.querySelector(selector);
  const project=$('#records-project'),runs=$('#records-runs'),feed=$('#records-feed'),state=$('#records-state');
  let visible=false,enabled=false,connectionSetup,hosting,viewGeneration=0,timelineKey='',inboxKey='';
  function notice(message,isError=false){state.textContent=message;state.classList.toggle('error',isError);}
  const time=value=>value&&Number.isFinite(new Date(value).getTime())?new Date(value).toLocaleString('ko-KR'):'아직 갱신 기록이 없어요.';
  function options(select,items,selected,label){
    const signature=JSON.stringify(items.map(item=>[item.id,label(item)]));
    if(select.dataset.options!==signature){select.replaceChildren(...items.map(item=>{const option=el('option','',label(item));option.value=item.id;return option;}));select.dataset.options=signature;}
    select.value=selected;select.disabled=!items.length;
  }
  function paint(data) {
    const {run,events,runId}=data,description=describeRun(run);
    options(project,data.projects,data.projectId,item=>item.name);
    const choices=data.runId&&!data.runs.some(item=>item.id===data.runId)?[...data.runs,run||{id:data.runId,status:'기록'}]:data.runs;
    options(runs,choices,runId,item=>`${statuses[item.status]||item.status} · ${item.id}`);
    $('#records-run-status').textContent=run?`${statuses[run.status]||run.status} · ${run.id}`:'실행을 선택하세요';
    $('#records-current-status').textContent=description.status;
    $('#records-current-stage').textContent=description.stage;
    $('#records-current-agent').textContent=description.agent+' · '+description.stageStatus;
    $('#records-attempts').textContent=String(description.attempts);
    $('#records-completed-attempts').textContent=String(description.completedAttempts);
    $('#records-current-summary').textContent=description.summary||'단계의 결과가 도착하면 여기에 표시됩니다.';
    $('#records-current-notice').textContent=description.notice;
    $('#records-current-updated').textContent='마지막 기록 · '+time(description.updatedAt);
    $('#records-question').hidden=!description.question;$('#records-question-text').textContent=description.question;
    $('#records-current').dataset.status=run?.status||'empty';
    for(const selector of ['#records-unread-count','#records-nav-count']){$(selector).textContent=String(data.unreadCount);$(selector).hidden=data.unreadCount===0;}
    $('#records-inbox-total').textContent=data.unreadCount?`읽지 않은 알림 ${data.unreadCount}개`:'새 완료 알림이 없어요.';
    $('#records-inbox-limit').hidden=data.notifications.length<50;
    const nextInboxKey=JSON.stringify([data.projectId,data.notifications]);
    if(nextInboxKey!==inboxKey){
      inboxKey=nextInboxKey;const list=$('#records-inbox-list');
      if(!data.notifications.length)list.replaceChildren(el('p','records-empty','작업이 완료되면 이곳에 알림이 남아요.'));
      else list.replaceChildren(...data.notifications.map(item=>{
        const row=el('article','inbox-item'+(item.readAt?'':' unread')),heading=el('div','inbox-item-heading');
        heading.append(el('strong','',item.readAt?'확인한 완료 알림':'새 완료 알림'),el('time','',time(item.createdAt)));row.append(heading,el('p','inbox-message',item.message||'작업이 완료됐어요.'),el('p','inbox-run',item.runId));
        const actions=el('div','inbox-actions'),open=el('button','secondary-button','실행 보기');open.type='button';open.setAttribute('aria-label',item.runId+' 실행 보기');
        open.addEventListener('click',()=>{controller.selectRun(item.runId);controller.markRead(item);$('#records-current').focus({preventScroll:true});$('#records-current').scrollIntoView({behavior:'smooth',block:'start'});});actions.append(open);
        if(!item.readAt){const read=el('button','text-button','읽음 표시');read.type='button';read.setAttribute('aria-label',item.runId+' 완료 알림 읽음 표시');read.addEventListener('click',async()=>{read.disabled=true;try{await controller.markRead(item);}finally{if(read.isConnected)read.disabled=false;}});actions.append(read);}
        row.append(actions);return row;
      }));
    }
    for(const agent of ['A','B']) {
      const activity=events.filter(e=>e.agentId===agent).at(-1);
      $(`#records-agent-${agent}`).textContent=activity?`${activity.stageId?activity.stageId+' · ':''}${activity.message}`:'아직 작업 기록이 없어요.';
    }
    if(data.error)notice(data.error,true);
    else if(data.busy&&!data.lastUpdated)notice('작업 기록을 불러오는 중이에요.');
    else if(!data.projectId)notice('저장된 프로젝트가 없어요. 웹 기록을 선택한 ZIP으로 새 작업을 연결할 수 있어요.');
    else notice(data.catchingUp?`이전 기록을 이어 읽고 있어요 · ${events.length}개`:`${data.lastUpdated?time(data.lastUpdated)+' 갱신 · ':''}${events.length}개 기록`);
    const nextTimelineKey=data.projectId+'|'+runId+'|'+data.cursor+'|'+events.length;
    if(nextTimelineKey===timelineKey)return;timelineKey=nextTimelineKey;
    if(!events.length){feed.replaceChildren(el('p','records-empty',runId?'이 실행의 첫 기록을 기다리고 있어요.':'아직 실행 기록이 없어요. 연결한 프로젝트에서 작업을 시작하면 여기에 나타나요.'));return;}
    const fragment=document.createDocumentFragment();
    for(const event of events) {
      const row=el('article',`record-event record-${Object.hasOwn(labels,event.type)?event.type:'progress'}`);
      const head=el('div','record-event-heading');
      head.append(el('span','record-agent',event.agentId||'작업'),el('strong','',labels[event.type]||event.type));
      head.append(el('time','',time(event.at||event.receivedAt)));row.append(head);
      if(event.stageId)row.append(el('p','record-stage',event.stageId));
      row.append(el('p','record-message',event.message));
      if(event.evidence?.length){const list=el('ul','record-evidence');event.evidence.forEach(text=>list.append(el('li','',text)));row.append(list);}
      if(event.type==='question')row.append(el('p','record-question-note','요청한 CLI에서 답하면 같은 작업을 이어갑니다.'));
      fragment.append(row);
    }
    feed.replaceChildren(fragment);
  }
  const controller=createDashboardController({request:api,onChange:paint});
  async function setupConnection(){
    hosting=await getWebHosting();
    connectionSetup ||= initializeWebConnection({api,getProjectId:()=>controller.getState().projectId,onAuthenticated:()=>{controller.setActive(false);controller.authenticated();show(true);},isEnabled:()=>enabled||visible}).catch(error=>notice(error.message,true));
    await connectionSetup;
    $('#web-signin').hidden=!(enabled||visible)||hosting.mode==='static'||$('#web-signin').dataset.authenticated==='true';
    const signout=$('#web-signout');if(signout)signout.hidden=!(enabled||visible)||$('#web-signin').dataset.authenticated!=='true';
    return hosting;
  }
  async function show(next,{bookmark=true}={}){
    visible=next;const token=++viewGeneration;controller.setActive(false);
    $('#records-panel').hidden=!next;$('#builder-intro').hidden=next;$('#builder-workspace').hidden=next;$('#view-records').setAttribute('aria-pressed',String(next));$('#view-builder').setAttribute('aria-pressed',String(!next));
    $('#save-state').hidden=next;$('#records-save-state').hidden=!next;
    if(bookmark){const url=new URL(location.href);if(next)url.hash='records';else if(url.hash==='#records')url.hash='';history.replaceState(null,'',url);}
    if(!next){$('#web-signin').hidden=!enabled||hosting?.mode==='static'||$('#web-signin').dataset.authenticated==='true';const signout=$('#web-signout');if(signout)signout.hidden=!enabled||$('#web-signin').dataset.authenticated!=='true';return;}
    notice('작업현황에 연결하는 중이에요.');
    try{
      const mode=await setupConnection();if(token!==viewGeneration||!visible)return;
      if(mode.mode==='static'){notice('이 웹은 설정·문서 ZIP 생성기입니다. 작업현황은 기록 서버를 배포한 주소에서 열어주세요.');return;}
      await controller.setActive(!document.hidden,{preferred:getConfig().reporting?.projectId||'',reloadProjects:true});
    }catch(error){if(token===viewGeneration)notice(error.message,true);}
  }
  $('#view-records').hidden=false;
  $('#view-records').addEventListener('click',()=>show(true));$('#view-builder').addEventListener('click',()=>show(false));
  $('#records-refresh').addEventListener('click',()=>hosting?.mode==='static'?show(true):controller.refresh({force:true,reloadProjects:true}));
  project.addEventListener('change',()=>controller.selectProject(project.value));runs.addEventListener('change',()=>controller.selectRun(runs.value));
  document.addEventListener('visibilitychange',()=>{if(visible&&hosting&&hosting.mode!=='static')controller.setActive(!document.hidden);});
  window.addEventListener('focus',()=>{if(visible&&!document.hidden)controller.refresh({force:true,reloadProjects:true});});
  window.addEventListener('hashchange',()=>show(location.hash==='#records',{bookmark:false}));
  if(location.hash==='#records')queueMicrotask(()=>show(true,{bookmark:false}));
  return {setEnabled(value){
    enabled=Boolean(value);
    if(!enabled&&!visible){$('#web-signin').hidden=true;const signout=$('#web-signout');if(signout)signout.hidden=true;}
    if(enabled)setupConnection().catch(error=>notice(error.message,true));
  }};
}
