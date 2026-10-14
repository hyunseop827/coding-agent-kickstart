/** Hosting-specific login stays outside workflow configuration and exported ZIPs. */
let hostingRequest;
export function getWebHosting() {
  return hostingRequest ||= fetch('/api/auth/session',{cache:'no-store',credentials:'same-origin'})
    .then(async response=>{const value=await response.json();return value.mode==='portable'?value:{mode:location.hostname.endsWith('.chatgpt.site')||value.error?.code==='IDENTITY_REQUIRED'?'sites':'static'};})
    .catch(()=>({mode:location.hostname.endsWith('.chatgpt.site')?'sites':'static'}));
}

export async function initializeWebConnection({api,getProjectId,onAuthenticated,isEnabled=()=>true}) {
  const $=selector=>document.querySelector(selector);
  const hosting=await getWebHosting();
  if(hosting.mode!=='portable')return;
  const signin=$('#web-signin'),login=$('#web-login-dialog'),connections=$('#web-connection-dialog');
  const signout=document.createElement('button');signout.id='web-signout';signout.className='text-button';signout.textContent='로그아웃';signout.hidden=!hosting.authenticated||!isEnabled();signin.insertAdjacentElement('afterend',signout);
  signout.addEventListener('click',async()=>{signout.disabled=true;try{await api('/api/auth/logout',{method:'POST',body:'{}'});location.reload();}catch(error){signout.disabled=false;$('#records-state').textContent=error.message;}});
  signin.dataset.authenticated=String(Boolean(hosting.authenticated));signin.hidden=!isEnabled()||Boolean(hosting.authenticated);signin.textContent='웹 기록 로그인';signin.removeAttribute('target');
  signin.addEventListener('click',event=>{event.preventDefault();$('#web-login-status').textContent='';login.showModal();});
  $('#web-login-form').addEventListener('submit',async event=>{
    event.preventDefault();const input=$('#web-login-secret'),button=$('#web-login-submit');button.disabled=true;
    try{await api('/api/auth/login',{method:'POST',body:JSON.stringify({secret:input.value})});input.value='';login.close();signin.dataset.authenticated='true';signin.hidden=true;signout.hidden=false;onAuthenticated();}
    catch(error){$('#web-login-status').textContent=error.message;}
    finally{button.disabled=false;}
  });
  login.addEventListener('close',()=>{$('#web-login-secret').value='';});
  $('#records-connection').hidden=false;
  let token='',projectId='';
  const notice=message=>{$('#web-connection-status').textContent=message;};
  async function refreshTokens(){
    const {tokens}=await api(`/api/projects/${encodeURIComponent(projectId)}/tokens`);
    const list=$('#web-token-list');list.replaceChildren();
    for(const item of tokens){
      const row=document.createElement('li'),label=document.createElement('span'),button=document.createElement('button');
      label.textContent=`${item.name||'CLI 연결'} · ${new Date(item.createdAt).toLocaleString('ko-KR')}`;
      button.className='text-button';button.textContent='연결 폐기';button.disabled=Boolean(item.revokedAt);
      button.addEventListener('click',async()=>{button.disabled=true;try{await api(`/api/projects/${encodeURIComponent(projectId)}/tokens/${encodeURIComponent(item.id)}`,{method:'DELETE'});notice('이 키를 사용하는 CLI의 웹 기록 연결을 폐기했어요.');await refreshTokens();}catch(error){notice(error.message);button.disabled=false;}});
      row.append(label,button);list.append(row);
    }
    if(!tokens.length){const row=document.createElement('li');row.textContent='아직 발급한 연결 키가 없어요.';list.append(row);}
  }
  $('#records-connection').addEventListener('click',async()=>{
    projectId=getProjectId();if(!projectId){onAuthenticated();return;}
    token='';$('#web-token-download').hidden=true;notice('키는 이 프로젝트의 기록 전송에만 사용합니다.');connections.showModal();
    try{await refreshTokens();}catch(error){notice(error.message);}
  });
  $('#web-token-create').addEventListener('click',async()=>{
    const button=$('#web-token-create');button.disabled=true;
    try{const result=await api(`/api/projects/${encodeURIComponent(projectId)}/tokens`,{method:'POST',body:JSON.stringify({name:$('#web-token-name').value.trim()||'내 CLI'})});token=result.secret;$('#web-token-download').hidden=false;notice('새 키를 발급했어요. 연결 키 파일을 저장한 뒤 아래 명령으로 연결하세요.');await refreshTokens();}
    catch(error){notice(error.message);}finally{button.disabled=false;}
  });
  $('#web-token-download').addEventListener('click',()=>{
    if(!token)return;
    const url=URL.createObjectURL(new Blob([token+'\n'],{type:'text/plain'})),link=document.createElement('a');
    link.href=url;link.download='workflow-connection.key';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
  connections.addEventListener('close',()=>{token='';$('#web-token-download').hidden=true;});
}
