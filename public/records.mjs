const labels = {run_started:'작업 시작',stage_started:'단계 시작',progress:'진행',handoff:'다음 담당에게 인계',question:'사용자 답변 필요',answer:'답변 접수',stage_completed:'단계 완료',run_completed:'작업 완료',run_failed:'실행 실패',run_paused:'일시 중지'};
const statuses = {running:'진행 중',completed:'완료',failed:'실패',paused:'답변·확인 대기',interrupted:'중단'};
// Exact app ID returned by the official managed Site plugin metadata.
const managedRecordApps = {'https://workflow-studio-mvp.gustjq2580.chatgpt.site':'asdk_app_sites_64daa61f2ae88191bd8a23a475201928'};
const el=(tag,className,text)=>{const n=document.createElement(tag);if(className)n.className=className;if(text!==undefined)n.textContent=text;return n;};
async function api(path,options={}) {
  const response=await fetch(path,{...options,headers:{'Content-Type':'application/json',...options.headers}});
  const body=await response.json().catch(()=>({error:'서버 응답을 읽을 수 없어요.'}));
  if(!response.ok){
    if(response.status===401||body.error?.code==='IDENTITY_REQUIRED'){
      const login=document.querySelector('#web-signin');if(login)login.hidden=false;
      throw new Error('상단의 웹 기록 로그인을 누른 뒤 다시 시도해주세요.');
    }
    throw new Error(body.error?.message||body.error||'기록을 불러오지 못했어요.');
  }
  return body;
}

export async function ensureReportingProject(config) {
  const siteUrl=location.origin;
  const id=config.reporting?.siteUrl===siteUrl?config.reporting.projectId:undefined;
  const {project}=await api('/api/projects',{method:'POST',body:JSON.stringify({id:id||crypto.randomUUID(),name:config.project.name})});
  const connectorId=managedRecordApps[siteUrl];
  return {enabled:true,projectId:project.id,siteUrl,...(connectorId?{connectorId}:{})};
}

export function initializeRecords({getConfig}) {
  const $=selector=>document.querySelector(selector);
  const project=$('#records-project'),runs=$('#records-runs'),feed=$('#records-feed'),state=$('#records-state');
  let visible=false,timer,projectId='',runId='',cursor=0,events=[],generation=0;
  function notice(message,isError=false){state.textContent=message;state.classList.toggle('error',isError);}
  function paint(run) {
    $('#records-run-status').textContent=run?`${statuses[run.status]||run.status} · ${run.id}`:'실행을 선택하세요';
    for(const agent of ['A','B']) {
      const activity=events.filter(e=>e.agentId===agent).at(-1);
      $(`#records-agent-${agent}`).textContent=activity?`${activity.stageId?activity.stageId+' · ':''}${activity.message}`:'아직 작업 기록이 없어요.';
    }
    if(!events.length){feed.replaceChildren(el('p','records-empty',run?'이 실행의 첫 기록을 기다리고 있어요.':'아직 실행 기록이 없어요. 이 프로젝트의 ZIP으로 CLI를 시작하고 작업을 요청하세요.'));return;}
    const fragment=document.createDocumentFragment();
    for(const event of events) {
      const row=el('article',`record-event record-${event.type}`);
      const head=el('div','record-event-heading');
      head.append(el('span','record-agent',event.agentId||'작업'),el('strong','',labels[event.type]||event.type));
      const time=el('time','',new Date(event.at||event.receivedAt).toLocaleString('ko-KR'));head.append(time);row.append(head);
      if(event.stageId)row.append(el('p','record-stage',event.stageId));
      row.append(el('p','record-message',event.message));
      if(event.evidence?.length){const list=el('ul','record-evidence');event.evidence.forEach(text=>list.append(el('li','',text)));row.append(list);}
      if(event.type==='question')row.append(el('p','record-question-note','요청한 CLI에서 답하면 같은 작업을 이어갑니다.'));
      fragment.append(row);
    }
    feed.replaceChildren(fragment);
  }
  async function refresh() {
    clearTimeout(timer);if(!visible||!projectId||document.hidden)return;
    const token=generation;
    try {
      const data=await api(`/api/projects/${encodeURIComponent(projectId)}/runs`);
      if(token!==generation||!visible)return;
      const all=data.runs||[];
      if(!all.some(r=>r.id===runId)){runId=all[0]?.id||'';cursor=0;events=[];}
      runs.replaceChildren();
      for(const run of all){const option=el('option','',`${statuses[run.status]||run.status} · ${run.id}`);option.value=run.id;runs.append(option);}
      runs.value=runId;runs.disabled=!all.length;
      if(!runId){feed.replaceChildren(el('p','records-empty','아직 실행 기록이 없어요. 이 프로젝트의 ZIP으로 CLI를 시작하고 작업을 요청하세요.'));paint(null);notice('웹 기록 연결을 준비했어요. 첫 작업을 기다립니다.');}
      else {
        const result=await api(`/api/projects/${encodeURIComponent(projectId)}/runs/${encodeURIComponent(runId)}/events?after=${cursor}`);
        if(token!==generation||!visible)return;
        const known=new Set(events.map(e=>e.id));events.push(...result.events.filter(e=>!known.has(e.id)));events.sort((a,b)=>a.sequence-b.sequence);
        cursor=result.lastCursor??cursor;paint(result.run);
        notice(`${new Date().toLocaleTimeString('ko-KR')} 갱신 · ${events.length}개 기록`);
      }
    }catch(error){if(token===generation)notice(error.message,true);}
    finally{if(visible&&!document.hidden&&token===generation)timer=setTimeout(refresh,2500);}
  }
  async function loadProjects() {
    try{
      notice('저장된 프로젝트를 불러오는 중이에요.');
      const data=await api('/api/projects');
      project.replaceChildren();
      for(const item of data.projects){const option=el('option','',item.name);option.value=item.id;project.append(option);}
      const preferred=getConfig().reporting?.projectId;
      projectId=data.projects.some(p=>p.id===preferred)?preferred:data.projects[0]?.id||'';
      project.value=projectId;project.disabled=!projectId;
      if(!projectId){notice('프로젝트를 설정하고 ZIP을 내려받으면 기록 공간이 준비돼요.');feed.replaceChildren(el('p','records-empty','저장된 프로젝트가 없습니다.'));return;}
      runId='';cursor=0;events=[];generation++;await refresh();
    }catch(error){notice(error.message,true);}
  }
  function show(next){visible=next;generation++;clearTimeout(timer);$('#records-panel').hidden=!next;$('#builder-intro').hidden=next;$('#builder-workspace').hidden=next;$('#view-records').setAttribute('aria-pressed',String(next));$('#view-builder').setAttribute('aria-pressed',String(!next));if(next)loadProjects();}
  $('#view-records').addEventListener('click',()=>show(true));$('#view-builder').addEventListener('click',()=>show(false));
  $('#records-refresh').addEventListener('click',()=>projectId?refresh():loadProjects());
  project.addEventListener('change',()=>{projectId=project.value;runId='';cursor=0;events=[];generation++;refresh();});
  runs.addEventListener('change',()=>{runId=runs.value;cursor=0;events=[];generation++;refresh();});
  document.addEventListener('visibilitychange',()=>{if(document.hidden)clearTimeout(timer);else if(visible)refresh();});
}
