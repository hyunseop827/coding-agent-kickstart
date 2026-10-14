import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp, mkdir, writeFile, readFile, readdir, rm, stat} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {getMcpOAuthSource} from '../public/mcp-oauth-template.mjs';

// Remote OAuth and MCP responses are deterministic fixtures. Only the temporary
// loopback callback listener is real; these tests do not prove Sites client access.
const client = await import('data:text/javascript;base64,' + Buffer.from(getMcpOAuthSource()).toString('base64'));
const ORIGIN='https://workflow.example', MCP=ORIGIN+'/mcp', ISSUER='https://identity.example/';
const PROJECT='d8c36efc-b89b-4c91-a5fd-e17da9ac01da', OTHER='e1bff825-faf8-4d64-97a5-a0c50e4766f6';
const NOW=1800000000000;
const json=(value,status=200,headers={})=>new Response(JSON.stringify(value),{status,headers:{'content-type':'application/json',...headers}});
const result=(id,value,headers={})=>json({jsonrpc:'2.0',id,result:value},200,headers);
const code=expected=>error=>error.code===expected;
const events={projectId:PROJECT,runId:'oauth-test',workflowId:'workflow',events:[{id:'event-one',type:'run_started',at:'2026-10-14T00:00:00Z',message:'started'}]};
const ack={content:[{type:'text',text:JSON.stringify({projectId:PROJECT,runId:'oauth-test',accepted:1,duplicates:0,lastCursor:1})}],isError:false};

async function fixture(t,custom={}) {
  const root=await mkdtemp(path.join(tmpdir(),'workflow-oauth-'));
  t.after(async()=>{
    const relative=path.relative(path.resolve(tmpdir()),path.resolve(root));
    assert.ok(relative&&!relative.startsWith('..')&&!path.isAbsolute(relative));
    assert.ok(path.basename(root).startsWith('workflow-oauth-'));
    // Windows may briefly retain directory entries after the token/lock closes.
    await rm(root,{recursive:true,force:true,maxRetries:10,retryDelay:25});
  });
  const config={reporting:{enabled:true,siteUrl:ORIGIN,projectId:PROJECT,connectorId:'workflow-studio',...custom}};
  await mkdir(path.join(root,'.workflow'),{recursive:true});
  await writeFile(path.join(root,'.workflow','project.json'),JSON.stringify(config));
  return {root,config,file:path.join(root,'.workflow','runtime','mcp-oauth.json')};
}
function provider(settings={}) {
  const calls=[],endpoint=settings.endpoint||MCP;
  const metadata={issuer:ISSUER,authorization_endpoint:ISSUER+'authorize',token_endpoint:ISSUER+'token',code_challenge_methods_supported:['S256'],...settings.metadata};
  const fetchImpl=async(url,init={})=>{
    url=String(url);calls.push({url,init});
    assert.equal(init.redirect,'error','all remote requests prohibit redirects');
    assert.ok(init.signal instanceof AbortSignal,'all remote requests are cancellable');
    const overridden=await settings.override?.(url,init,calls);
    if(overridden!==undefined)return overridden;
    if(url===endpoint&&init.method==='GET')return new Response('',{status:401,headers:{'www-authenticate':'Bearer resource_metadata="'+ORIGIN+'/.well-known/oauth-protected-resource'+new URL(endpoint).pathname+'", scope="openid resource.invoke"'}});
    if(url===ORIGIN+'/.well-known/oauth-protected-resource'+new URL(endpoint).pathname)return json({resource:endpoint,authorization_servers:[ISSUER],scopes_supported:['openid','resource.invoke','offline_access'],...settings.resource});
    if(url===ISSUER+'.well-known/oauth-authorization-server')return settings.oidcFallback?new Response('<html></html>',{headers:{'content-type':'text/html'}}):json(metadata);
    if(url===ISSUER+'.well-known/openid-configuration')return json(metadata);
    if(url===ISSUER+'register')return json(settings.registration||{client_id:'registered-by-provider',token_endpoint_auth_method:'none'},201);
    if(url===metadata.token_endpoint)return json({access_token:'fixture-access',refresh_token:'fixture-refresh',token_type:'Bearer',expires_in:3600,...settings.tokens});
    if(url===endpoint&&init.method==='POST') {
      const body=JSON.parse(init.body);
      assert.match(init.headers.Authorization,/^Bearer fixture-/);
      if(body.method==='initialize')return result(body.id,{protocolVersion:'2025-06-18',capabilities:{tools:{}}},{'mcp-session-id':'test-session'});
      assert.equal(init.headers['Mcp-Session-Id'],'test-session');
      if(body.method==='notifications/initialized')return new Response(null,{status:202});
      if(body.method==='tools/list')return result(body.id,{tools:[{name:'workflow_record_events'},{name:'workflow_get_run'}]});
      if(body.method==='tools/call')return result(body.id,settings.ack||ack);
    }
    throw new Error('Unexpected fixture URL: '+url);
  };
  return {calls,fetchImpl,metadata};
}
async function authorize(url,changes={}) {
  const request=new URL(url),callback=new URL(request.searchParams.get('redirect_uri'));
  callback.searchParams.set('state',request.searchParams.get('state'));
  callback.searchParams.set('code','fixture-code');
  for(const [key,value] of Object.entries(changes))value===undefined?callback.searchParams.delete(key):callback.searchParams.set(key,value);
  const response=await fetch(callback,{signal:AbortSignal.timeout(2000)});
  await response.text();return response.status;
}
function connectArgs(f,p,extra={}) {return {...f,fetchImpl:p.fetchImpl,clientId:'registered-client',authorize,now:()=>NOW,timeoutMs:2000,...extra};}
function callArgs(f,p,extra={}) {return {root:f.root,agentId:'A',server:'workflow-studio',tool:'workflow_record_events',arguments:events,expectedOrigin:ORIGIN,expectedConnectorId:'workflow-studio',fetchImpl:p.fetchImpl,now:()=>NOW,...extra};}
async function connected(t,settings={}) {const f=await fixture(t),p=provider(settings);await client.connectWorkflowMcp(connectArgs(f,p));return {f,p};}

test('generated Node client completes PKCE, stores only local credentials, and returns the exact MCP acknowledgement',async t=>{
  const f=await fixture(t),p=provider({oidcFallback:true});let authorization;
  const status=await client.connectWorkflowMcp(connectArgs(f,p,{authorize:async url=>{authorization=new URL(url);assert.equal(await authorize(url),200);}}));
  assert.deepEqual(status,{connected:true,endpoint:MCP,projectId:PROJECT,projectOwnershipVerified:false,expiresAt:NOW+3600000});
  assert.equal(authorization.origin,new URL(ISSUER).origin);
  assert.equal(authorization.searchParams.get('resource'),MCP);
  assert.equal(authorization.searchParams.get('client_id'),'registered-client');
  assert.equal(authorization.searchParams.get('code_challenge_method'),'S256');
  assert.equal(authorization.searchParams.get('scope'),'openid resource.invoke offline_access');
  const exchanged=new URLSearchParams(p.calls.find(call=>call.url===ISSUER+'token').init.body);
  assert.equal(exchanged.get('resource'),MCP);
  assert.equal(exchanged.get('redirect_uri'),authorization.searchParams.get('redirect_uri'));
  assert.equal(createHash('sha256').update(exchanged.get('code_verifier')).digest('base64url'),authorization.searchParams.get('code_challenge'));
  const saved=JSON.parse(await readFile(f.file,'utf8'));
  assert.equal(saved.projectId,PROJECT);assert.equal(saved.endpoint,MCP);assert.equal(saved.accessToken,'fixture-access');
  assert.equal(saved.state,undefined);assert.equal(saved.code,undefined);assert.equal(saved.codeVerifier,undefined);
  assert.deepEqual(await readdir(path.dirname(f.file)),['mcp-oauth.json']);
  if(process.platform!=='win32')assert.equal((await stat(f.file)).mode&0o777,0o600);
  assert.equal((await readFile(path.join(f.root,'.workflow','project.json'),'utf8')).includes('fixture-access'),false);
  assert.deepEqual(await client.callWorkflowMcpTool(callArgs(f,p)),ack);
  assert.equal(p.calls.filter(call=>call.url===ISSUER+'token').length,1);
  assert.ok(p.calls.some(call=>call.url===ISSUER+'.well-known/openid-configuration'));
});

test('Sites-shaped discovery without DCR or a registered app fails before opening a browser or writing tokens',async t=>{
  const f=await fixture(t),p=provider({oidcFallback:true});let opened=false;
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p,{clientId:undefined,allowDynamicRegistration:true,authorize:()=>{opened=true;}})),error=>error.code==='AUTH_CLIENT_REGISTRATION_REQUIRED'&&error.message.includes('registered external OAuth client ID'));
  assert.equal(opened,false);assert.ok(p.calls.every(call=>call.init.method!=='POST'));
  await assert.rejects(readFile(f.file),code('ENOENT'));
  assert.deepEqual(await readdir(path.dirname(f.file)),[]);
});

test('optional dynamic registration uses only an advertised public native-client registration endpoint',async t=>{
  const f=await fixture(t),p=provider({metadata:{registration_endpoint:ISSUER+'register'}});
  await client.connectWorkflowMcp(connectArgs(f,p,{clientId:undefined,allowDynamicRegistration:true}));
  const registration=JSON.parse(p.calls.find(call=>call.url===ISSUER+'register').init.body);
  assert.equal(registration.token_endpoint_auth_method,'none');assert.equal(registration.application_type,'native');
  assert.equal(new URL(registration.redirect_uris[0]).hostname,'127.0.0.1');
  assert.equal(JSON.parse(await readFile(f.file,'utf8')).clientId,'registered-by-provider');
});

test('registration stays opt-in and never accepts client secrets',async t=>{
  const f=await fixture(t),p=provider({metadata:{registration_endpoint:ISSUER+'register'},registration:{client_id:'id',client_secret:'fixture-secret'}});
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p,{clientId:undefined})),code('AUTH_CLIENT_REGISTRATION_REQUIRED'));
  assert.equal(p.calls.some(call=>call.url===ISSUER+'register'),false);
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p,{clientId:undefined,allowDynamicRegistration:true})),code('AUTH_CLIENT_REGISTRATION_REQUIRED'));
  await assert.rejects(readFile(f.file),code('ENOENT'));
});

test('custom same-origin MCP paths are discovered and used without provider-specific constants',async t=>{
  const endpoint=ORIGIN+'/api/private/mcp',f=await fixture(t,{mcpUrl:endpoint}),p=provider({endpoint});
  await client.connectWorkflowMcp(connectArgs(f,p));
  assert.equal(JSON.parse(await readFile(f.file,'utf8')).endpoint,endpoint);
  assert.deepEqual(await client.callWorkflowMcpTool(callArgs(f,p)),ack);
});

test('resource, issuer, endpoint, and redirect boundaries reject credential forwarding',async t=>{
  const cases=[
    {custom:{siteUrl:'http://workflow.example'},expected:'AUTH_INVALID_CONFIG'},
    {custom:{mcpUrl:'https://attacker.example/mcp'},expected:'AUTH_DESTINATION_MISMATCH'},
    {resource:{resource:ORIGIN+'/other'},expected:'AUTH_RESOURCE_MISMATCH'},
    {resource:{authorization_servers:[ISSUER,'https://attacker.example']},expected:'AUTH_DISCOVERY_FAILED'},
    {metadata:{issuer:'https://attacker.example/'},expected:'AUTH_ISSUER_MISMATCH'},
    {metadata:{token_endpoint:'https://attacker.example/token'},expected:'AUTH_DESTINATION_MISMATCH'},
    {metadata:{authorization_endpoint:'https://attacker.example/authorize'},expected:'AUTH_DESTINATION_MISMATCH'},
    {metadata:{registration_endpoint:'https://attacker.example/register'},expected:'AUTH_DESTINATION_MISMATCH'},
    {metadata:{code_challenge_methods_supported:['plain']},expected:'AUTH_PKCE_REQUIRED'},
    {extra:{authorizationServer:'https://attacker.example'},expected:'AUTH_ISSUER_MISMATCH'},
    {extra:{redirectUri:'http://0.0.0.0:4381/callback'},expected:'AUTH_INVALID_REDIRECT'},
    {extra:{redirectUri:'https://attacker.example/callback'},expected:'AUTH_INVALID_REDIRECT'},
    {extra:{redirectUri:'http://localhost:4381/callback'},expected:'AUTH_INVALID_REDIRECT'},
    {extra:{redirectUri:'http://127.0.0.1:4381/callback?code=x'},expected:'AUTH_INVALID_REDIRECT'}
  ];
  for(const scenario of cases) {
    const f=await fixture(t,scenario.custom),p=provider(scenario);
    await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p,{...scenario.extra,authorize:()=>assert.fail('must reject before browser launch')})),code(scenario.expected));
    assert.equal(p.calls.some(call=>call.init.headers?.Authorization),false);
  }
});

test('HTTP redirects and cross-origin resource metadata are rejected before token exchange',async t=>{
  for(const mode of ['redirect','resource']) {
    const f=await fixture(t),p=provider({override:(url,init)=>url===MCP&&init.method==='GET'?new Response('',{status:mode==='redirect'?302:401,headers:mode==='redirect'?{location:'https://attacker.example'}:{'www-authenticate':'Bearer resource_metadata="https://attacker.example/metadata"'}}):undefined});
    await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p)),code(mode==='redirect'?'AUTH_REDIRECT_REJECTED':'AUTH_DESTINATION_MISMATCH'));
    assert.equal(p.calls.length,1);
  }
});

test('incorrect state cannot complete login; the following correctly bound callback can',async t=>{
  const f=await fixture(t),p=provider();
  await client.connectWorkflowMcp(connectArgs(f,p,{authorize:async url=>{assert.equal(await authorize(url,{state:'wrong-state'}),400);assert.equal(await authorize(url),200);}}));
  assert.equal(p.calls.filter(call=>call.url===ISSUER+'token').length,1);
});

test('denied login and mismatched or required missing issuer produce no credential file',async t=>{
  for(const changes of [{error:'access_denied'},{iss:'https://attacker.example'},{iss:undefined}]) {
    const required=Object.hasOwn(changes,'iss')&&changes.iss===undefined;
    const f=await fixture(t),p=provider({metadata:{authorization_response_iss_parameter_supported:required}});
    await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p,{authorize:url=>authorize(url,changes)})),code(changes.error?'AUTH_DENIED':'AUTH_ISSUER_MISMATCH'));
    assert.equal(p.calls.some(call=>call.url===ISSUER+'token'),false);
    await assert.rejects(readFile(f.file),code('ENOENT'));
  }
});

test('the loopback listener times out even if the browser callback never returns',async t=>{
  const f=await fixture(t),p=provider();let callback;
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p,{timeoutMs:35,authorize:url=>{callback=new URL(url).searchParams.get('redirect_uri');return new Promise(()=>{});}})),code('AUTH_TIMEOUT'));
  assert.ok(callback);await assert.rejects(fetch(callback,{signal:AbortSignal.timeout(300)}));
  assert.deepEqual(await readdir(path.dirname(f.file)),[]);
});

test('network timeouts and low-level errors return fixed messages without provider content',async t=>{
  const f=await fixture(t);
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,{fetchImpl:async()=>{throw Object.assign(new Error('fixture-secret from provider'),{code:'ECONNRESET'});}})),error=>error.code==='AUTH_NETWORK_ERROR'&&!error.message.includes('fixture-secret'));
  const fetchImpl=(_url,{signal})=>new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(new Error('fixture-secret timeout')),{once:true}));
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,{fetchImpl},{requestTimeoutMs:10})),code('AUTH_TIMEOUT'));
});

test('expiry refresh pins issuer, resource and endpoint, rotates credentials, and reuses only the new token',async t=>{
  const {f,p}=await connected(t,{tokens:{expires_in:10}});
  const refreshProvider=provider({tokens:{access_token:'fixture-refreshed',refresh_token:'fixture-rotated'}});
  assert.deepEqual(await client.callWorkflowMcpTool(callArgs(f,refreshProvider)),ack);
  const refresh=new URLSearchParams(refreshProvider.calls.find(call=>call.url===ISSUER+'token').init.body);
  assert.equal(refresh.get('grant_type'),'refresh_token');assert.equal(refresh.get('resource'),MCP);assert.equal(refresh.get('refresh_token'),'fixture-refresh');
  const posts=refreshProvider.calls.filter(call=>call.url===MCP&&call.init.method==='POST');
  assert.ok(posts.every(call=>call.init.headers.Authorization==='Bearer fixture-refreshed'));
  const saved=JSON.parse(await readFile(f.file,'utf8'));assert.equal(saved.refreshToken,'fixture-rotated');assert.equal(saved.expiresAt,NOW+3600000);
  assert.equal(p.calls.filter(call=>call.url===ISSUER+'token').length,1);
});

test('expired credentials without refresh cannot be sent, and rejected refresh never writes new credentials',async t=>{
  const {f}=await connected(t,{tokens:{expires_in:10,refresh_token:undefined}}),p=provider();
  await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),code('AUTH_EXPIRED'));assert.equal(p.calls.length,0);
  const saved=JSON.parse(await readFile(f.file,'utf8'));saved.refreshToken='fixture-refresh';await writeFile(f.file,JSON.stringify(saved));
  const rejected=provider({override:url=>url===ISSUER+'token'?json({error:'invalid_grant',error_description:'fixture-secret'},400):undefined});
  await assert.rejects(client.callWorkflowMcpTool(callArgs(f,rejected)),error=>error.code==='AUTH_TOKEN_REJECTED'&&!error.message.includes('fixture-secret'));
  assert.equal(JSON.parse(await readFile(f.file,'utf8')).accessToken,'fixture-access');
  assert.equal(rejected.calls.some(call=>call.init.headers?.Authorization),false);
});

test('changed token endpoint or issuer during refresh is rejected before sending refresh credentials',async t=>{
  const {f}=await connected(t,{tokens:{expires_in:10}});
  for(const settings of [{metadata:{token_endpoint:ISSUER+'new-token'}},{resource:{authorization_servers:['https://attacker.example/']}}]) {
    const p=provider(settings);
    await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),error=>['AUTH_DESTINATION_MISMATCH','AUTH_ISSUER_MISMATCH'].includes(error.code));
    assert.equal(p.calls.some(call=>call.init.method==='POST'),false);
  }
});

test('invalid token responses cannot be persisted',async t=>{
  for(const tokens of [{token_type:'Basic'},{expires_in:0},{expires_in:'3600'},{access_token:'bad\nheader'},{refresh_token:'bad\rheader'}]) {
    const f=await fixture(t),p=provider({tokens});
    await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p)),code('AUTH_INVALID_TOKEN_RESPONSE'));
    await assert.rejects(readFile(f.file),code('ENOENT'));
  }
});

test('project, origin, connector, and allowed tool checks happen before any request',async t=>{
  const {f}=await connected(t),p=provider();
  for(const extra of [{arguments:{...events,projectId:OTHER}},{expectedOrigin:'https://attacker.example'},{expectedOrigin:ORIGIN+'/other'},{expectedConnectorId:'other'},{tool:'workflow_delete_project'}]) {
    await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p,extra)),error=>['AUTH_DESTINATION_MISMATCH','MCP_TOOL_UNAVAILABLE'].includes(error.code));
  }
  const saved=JSON.parse(await readFile(f.file,'utf8'));saved.projectId=OTHER;await writeFile(f.file,JSON.stringify(saved));
  await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),code('AUTH_DESTINATION_MISMATCH'));
  assert.equal(p.calls.length,0);
});

test('missing connection and concurrent token use return actionable errors',async t=>{
  const f=await fixture(t),p=provider();
  await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),code('AUTH_NOT_CONNECTED'));
  await writeFile(path.join(f.root,'.workflow','runtime','mcp-oauth.lock'),'{}');
  await assert.rejects(client.connectWorkflowMcp(connectArgs(f,p)),code('AUTH_BUSY'));
  assert.equal(p.calls.length,0);
});

test('a saved run configuration takes precedence over a changed project file',async t=>{
  const {f}=await connected(t),p=provider();
  await writeFile(path.join(f.root,'.workflow','project.json'),JSON.stringify({reporting:{...f.config.reporting,mcpUrl:ORIGIN+'/changed'}}));
  assert.deepEqual(await client.callWorkflowMcpTool(callArgs(f,p,{config:f.config})),ack);
  p.calls.length=0;
  await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),code('AUTH_DESTINATION_MISMATCH'));
  assert.equal(p.calls.length,0);
});

test('malformed and oversized saved credentials are rejected before remote access',async t=>{
  const {f}=await connected(t),p=provider();
  for(const data of ['not-json','x'.repeat(64*1024+1)]) {
    await writeFile(f.file,data);
    await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),code('AUTH_INVALID_CREDENTIALS'));
  }
  assert.equal(p.calls.length,0);
});

test('JSON and SSE acknowledgements retain remote content without invented success fields',async t=>{
  const {f}=await connected(t);
  for(const ackValue of [ack,{content:[{type:'text',text:'Access denied by project owner'}],isError:true}]) {
    const p=provider({override:(url,init)=>{
      if(url!==MCP||init.method!=='POST')return;
      const body=JSON.parse(init.body);if(body.method!=='tools/call')return;
      return new Response(': heartbeat\r\n\r\nevent: message\r\ndata: '+JSON.stringify({jsonrpc:'2.0',method:'notifications/message',params:{level:'info'}})+'\r\n\r\nevent: message\r\ndata: '+JSON.stringify({jsonrpc:'2.0',id:body.id,result:ackValue})+'\r\n\r\n',{headers:{'content-type':'text/event-stream'}});
    }});
    assert.deepEqual(await client.callWorkflowMcpTool(callArgs(f,p)),ackValue);
  }
});

test('wrong IDs, duplicate responses, malformed SSE, and invalid tool results never become acknowledgements',async t=>{
  const {f}=await connected(t);
  const invalid=[
    ()=>json({jsonrpc:'2.0',id:99,result:ack}),
    ()=>json({jsonrpc:'2.0',id:3,result:ack,error:{code:-1,message:'fixture-secret'}}),
    ()=>json({jsonrpc:'2.0',id:3,result:{accepted:true}}),
    ()=>new Response('data: '+JSON.stringify({jsonrpc:'2.0',id:3,result:ack})+'\n\ndata: '+JSON.stringify({jsonrpc:'2.0',id:3,result:ack})+'\n\n',{headers:{'content-type':'text/event-stream'}}),
    ()=>new Response('data: not-json\n\n',{headers:{'content-type':'text/event-stream'}}),
    ()=>new Response('data: []\n\n',{headers:{'content-type':'text/event-stream'}})
  ];
  for(const response of invalid) {
    const p=provider({override:(url,init)=>url===MCP&&init.method==='POST'&&JSON.parse(init.body).method==='tools/call'?response():undefined});
    await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),code('MCP_INVALID_RESPONSE'));
  }
});

test('HTTP auth failures, RPC errors, redirects, unsupported protocols and missing exact tools are rejected',async t=>{
  const {f}=await connected(t);
  const cases=[
    {method:'initialize',response:()=>new Response('fixture-secret',{status:401}),expected:'MCP_AUTH_REQUIRED'},
    {method:'initialize',response:()=>new Response('',{status:307,headers:{location:'https://attacker.example'}}),expected:'AUTH_REDIRECT_REJECTED'},
    {method:'initialize',response:()=>result(1,{protocolVersion:'2099-01-01',capabilities:{}}),expected:'MCP_INVALID_RESPONSE'},
    {method:'tools/list',response:()=>result(2,{tools:[{name:'mcp__other__workflow_record_events'}]}),expected:'MCP_TOOL_UNAVAILABLE'},
    {method:'tools/call',response:()=>json({jsonrpc:'2.0',id:3,error:{code:-1,message:'fixture-secret'}}),expected:'MCP_RPC_ERROR'}
  ];
  for(const item of cases) {
    const p=provider({override:(url,init)=>url===MCP&&init.method==='POST'&&JSON.parse(init.body).method===item.method?item.response():undefined});
    await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),error=>error.code===item.expected&&!error.message.includes('fixture-secret'));
  }
});

test('bounded response and request sizes and UTF-8 validation stop malformed payloads',async t=>{
  const {f}=await connected(t);
  for(const response of [
    ()=>new Response('x',{headers:{'content-type':'application/json','content-length':String(256*1024+1)}}),
    ()=>new Response('x'.repeat(256*1024+1),{headers:{'content-type':'text/event-stream'}}),
    ()=>new Response(new Uint8Array([0xc0,0xaf]),{headers:{'content-type':'application/json'}})
  ]) {
    const p=provider({override:(url,init)=>url===MCP&&init.method==='POST'?response():undefined});
    await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p)),error=>['MCP_RESPONSE_TOO_LARGE','MCP_INVALID_RESPONSE'].includes(error.code));
  }
  const p=provider();
  await assert.rejects(client.callWorkflowMcpTool(callArgs(f,p,{arguments:{...events,padding:'x'.repeat(256*1024)}})),code('MCP_REQUEST_TOO_LARGE'));
  assert.equal(p.calls.some(call=>call.init.method==='POST'&&JSON.parse(call.init.body).method==='tools/call'),false);
});
