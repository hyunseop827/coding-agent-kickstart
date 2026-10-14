import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises';
import {PassThrough,Writable} from 'node:stream';
import {EventEmitter} from 'node:events';
import {createHash} from 'node:crypto';
import path from 'node:path';
import os from 'node:os';
import {pathToFileURL} from 'node:url';
import {getNativeCodexSource} from '../public/native-codex-template.mjs';
import {getLauncherSource} from '../public/launcher-template.mjs';
import {spawnSync} from 'node:child_process';

const ids={A:'11111111-1111-4111-8111-111111111111',B:'22222222-2222-4222-8222-222222222222'};
const final={status:'done',summary:'구현 확인',handoff:'검증 결과',evidence:['fixture only'],question:''};
async function fixture(t){
  const root=await mkdtemp(path.join(os.tmpdir(),'native-codex-'));
  t.after(()=>rm(root,{recursive:true,force:true}));
  const lib=path.join(root,'.workflow','lib');await mkdir(lib,{recursive:true});
  await writeFile(path.join(lib,'native-codex.mjs'),getNativeCodexSource());
  const implementation=await import(pathToFileURL(path.join(lib,'native-codex.mjs')).href);
  const noNativeProcesses=async()=>({check:async()=>{},close:()=>{}});
  const native={...implementation,createNativeStageAdapter:options=>implementation.createNativeStageAdapter({windowMonitorFactory:noNativeProcesses,...options}),deliverNativeNotice:options=>implementation.deliverNativeNotice({windowMonitorFactory:noNativeProcesses,...options})};
  const workflow={id:'reverse',name:'자유 역할',primaryAgent:'B',agents:[{id:'A',enabled:true,cli:'codex',role:'검증',editMode:'configured'},{id:'B',enabled:true,cli:'codex',role:'구현',editMode:'configured'}]};
  const config={schemaVersion:2,project:{name:'테스트'},defaultWorkflowId:workflow.id,workflows:[workflow]};
  const metadata={schemaVersion:1,root,workflowId:workflow.id,configHash:native.configurationHash(config),configSnapshot:config,agents:workflow.agents.map(agent=>({agent:agent.id,cli:'codex',threadId:ids[agent.id],terminalPid:process.pid,terminalStartedTicks:'1234567890'}))};
  await native.saveNativeSessions(root,metadata);
  const attemptDir=path.join(root,'attempt');await mkdir(attemptDir);
  return {root,native,workflow,config,metadata,attemptDir};
}
function mockConnection(handler){
  const calls=[],listeners=new Set(),closers=new Set();let closed=false;
  const connection={calls,get closed(){return closed;},async rpc(method,params){calls.push({method,params});return handler(method,params,connection);},emit(message){for(const fn of listeners)fn(message);},onMessage(fn){listeners.add(fn);return()=>listeners.delete(fn);},onClose(fn){closers.add(fn);return()=>closers.delete(fn);},close(){closed=true;},send(){}};
  return connection;
}
function fakeWindowMonitor(){
  let notify,lost;const state={checks:0,closes:0,sessions:[]};
  return {state,factory:async({sessions,onLost})=>{state.sessions=sessions;notify=onLost;return {check:async()=>{state.checks++;if(lost)throw lost;},close:()=>{state.closes++;notify=null;}};},lose(agent='A'){lost=new Error('Required native CLI window '+agent+' closed.');lost.name='AbortError';lost.code='NATIVE_WINDOW_CLOSED';notify?.(lost);return lost;}};
}
function serverFrame(opcode,payload,fin=true){
  const value=Buffer.from(payload);let header;
  if(value.length<126)header=Buffer.from([(fin?128:0)|opcode,value.length]);
  else if(value.length<=65535){header=Buffer.alloc(4);header[0]=(fin?128:0)|opcode;header[1]=126;header.writeUInt16BE(value.length,2);}
  else{header=Buffer.alloc(10);header[0]=(fin?128:0)|opcode;header[1]=127;header.writeBigUInt64BE(BigInt(value.length),2);}
  return Buffer.concat([header,value]);
}
function decodeClientFrame(frame){
  assert.ok(frame[1]&128);let size=frame[1]&127,offset=2;
  if(size===126){size=frame.readUInt16BE(2);offset=4;}else if(size===127){size=Number(frame.readBigUInt64BE(2));offset=10;}
  const mask=frame.subarray(offset,offset+4),value=Buffer.from(frame.subarray(offset+4,offset+4+size));
  for(let i=0;i<value.length;i++)value[i]^=mask[i%4];
  return {opcode:frame[0]&15,value:value.toString()};
}

test('native websocket handles masking, fragmented Unicode frames and RPC without a real process',async t=>{
  const {native}=await fixture(t);const readable=new PassThrough();let handshaken=false;const frames=[];
  const writable=new Writable({write(chunk,encoding,callback){
    if(!handshaken){handshaken=true;const key=chunk.toString().match(/Sec-WebSocket-Key: (.*)\r\n/)[1];const accept=createHash('sha1').update(key+'258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
      queueMicrotask(()=>readable.write('HTTP/1.1 101 Switching Protocols\r\nSec-WebSocket-Accept: '+accept+'\r\n\r\n'));
    }else{const frame=decodeClientFrame(chunk);frames.push(frame);if(frame.opcode===1){const request=JSON.parse(frame.value);const bytes=Buffer.from(JSON.stringify({id:request.id,result:{text:'한글'.repeat(100)}}));queueMicrotask(()=>{readable.write(serverFrame(1,bytes.subarray(0,47),false));readable.write(serverFrame(0,bytes.subarray(47)));});}}
    callback();
  }});
  const peer=native.createWebSocketPeer({readable,writable,timeoutMs:500});await peer.ready;
  assert.deepEqual(await peer.rpc('fixture/test',{payload:'x'.repeat(500)}),{text:'한글'.repeat(100)});
  readable.write(serverFrame(9,'ping'));assert.equal(frames.at(-1).opcode,10);
  for(const length of [1,1000,70000])assert.equal(decodeClientFrame(native.encodeWebSocketFrame(1,'x'.repeat(length))).value.length,length);
  peer.close();
});

test('websocket rejects invalid upgrades and pending calls on close',async t=>{
  const {native}=await fixture(t);const readable=new PassThrough();const writable=new PassThrough();
  const peer=native.createWebSocketPeer({readable,writable,timeoutMs:100});readable.write('HTTP/1.1 101 Switching Protocols\r\nSec-WebSocket-Accept: invalid\r\n\r\n');
  await assert.rejects(peer.ready,/upgrade failed/);
  await assert.rejects(peer.rpc('never',{}),/closed/);
});

test('prepare creates distinct native threads for arbitrary roles with configuration snapshot',async t=>{
  const {root,native,config,workflow,metadata}=await fixture(t);metadata.agents=[];await native.saveNativeSessions(root,metadata);
  let count=0;const connection=mockConnection(method=>method==='thread/start'?{thread:{id:ids[++count===1?'A':'B']}}:{});
  const prepared=await native.prepareNativeSessions({root,config,workflow,command:{file:'fixture-no-execution',prefix:[]},startDaemon:false,connectionFactory:async()=>connection});
  assert.deepEqual(prepared.metadata.agents.map(item=>[item.agent,item.threadId]),[['A',ids.A],['B',ids.B]]);
  assert.equal(prepared.metadata.configHash,native.configurationHash(config));assert.equal(connection.closed,true);
  assert.equal(connection.calls.filter(call=>call.method==='thread/start').every(call=>call.params.cwd===root),true);
  assert.equal((await native.readNativeSessions(root)).configSnapshot.workflows[0].primaryAgent,'B');
});

test('Codex launch applies per-agent selections, keeps CLI default omitted, and records only startup observation',async t=>{
  const {root,native,config,workflow,metadata}=await fixture(t);metadata.agents=[];await native.saveNativeSessions(root,metadata);
  workflow.agents[0].model='web-model-a';workflow.agents[1].model='web-model-b';
  const original=structuredClone(config);let count=0;
  const connection=mockConnection(method=>method==='thread/start'?{thread:{id:ids[++count===1?'A':'B']},model:count===1?'resolved-model-a':'configured-default'}:{});
  const prepared=await native.prepareNativeSessions({root,config,workflow,modelAssignments:{A:'selected-model-a',B:null},command:{file:'fixture-no-execution',prefix:[]},startDaemon:false,connectionFactory:async()=>connection});
  assert.deepEqual(connection.calls.filter(call=>call.method==='thread/start').map(call=>call.params),[{cwd:root,model:'selected-model-a'},{cwd:root}]);
  assert.deepEqual(prepared.metadata.agents.map(({agent,model,modelAtStart})=>({agent,model,modelAtStart})),[{agent:'A',model:'selected-model-a',modelAtStart:'resolved-model-a'},{agent:'B',model:null,modelAtStart:'configured-default'}]);
  assert.deepEqual(config,original);assert.deepEqual(prepared.metadata.configSnapshot,original);assert.equal(prepared.metadata.configHash,native.configurationHash(original));
});

test('Codex model selection falls back to web settings only when no override and rejects malformed IDs before connecting',async t=>{
  const {root,native,config,workflow,metadata}=await fixture(t);metadata.agents=[];await native.saveNativeSessions(root,metadata);
  workflow.agents[0].model='gpt-fixture';let count=0;
  const connection=mockConnection(method=>method==='thread/start'?{thread:{id:ids[++count===1?'A':'B']}}:{});
  const options={root,config,workflow,command:{file:'fixture-no-execution',prefix:[]},startDaemon:false,connectionFactory:async()=>connection};
  const prepared=await native.prepareNativeSessions(options);
  assert.deepEqual(connection.calls.filter(call=>call.method==='thread/start').map(call=>call.params),[{cwd:root,model:'gpt-fixture'},{cwd:root}]);
  assert.deepEqual(prepared.metadata.agents.map(agent=>agent.modelAtStart),[null,null]);
  for(const value of ['--model', ' bad', 'bad\nmodel', '$(bad)', 'x'.repeat(161),42])await assert.rejects(native.prepareNativeSessions({...options,modelAssignments:{A:value},connectionFactory:async()=>{assert.fail('Invalid selection must not connect');}}),/Invalid model selection/);
  for(const value of ['opus[1m]','arn:aws:bedrock:region:profile/model-1','gpt-6.1-sol'])assert.equal(native.selectNativeModel({id:'A'}, {A:value}),value);
});

test('Codex preflight refuses a different startup model before connecting but accepts legacy default metadata',async t=>{
  const {root,native,config,workflow}=await fixture(t);let connections=0;
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>{connections++;return mockConnection(()=>({thread:{status:{type:'idle'}}}));}});
  await assert.rejects(adapter.preflight(['codex'],{snapshot:{config,workflow,modelAssignments:{A:'selected-model',B:null}}}),/model assignment differs/);assert.equal(connections,0);
  await adapter.preflight(['codex'],{snapshot:{config,workflow,modelAssignments:{A:null,B:null}}});assert.equal(connections,1);
});

test('native stage sends work to assigned visible thread and excludes reasoning progress',async t=>{
  const {root,native,workflow,config,attemptDir}=await fixture(t);const events=[],bindings=[];
  const connection=mockConnection((method,params,c)=>{
    if(method==='thread/read')return {thread:{status:{type:'idle'}}};
    if(method==='turn/start'){
      const turnId='turn-b';
      c.emit({method:'item/reasoning/textDelta',params:{threadId:ids.B,turnId,delta:'private'}});
      c.emit({method:'item/agentMessage/delta',params:{threadId:ids.B,turnId,delta:'공개 진행'}});
      c.emit({method:'item/completed',params:{threadId:ids.B,turnId,item:{type:'agentMessage',text:JSON.stringify(final)}}});
      c.emit({method:'turn/completed',params:{threadId:ids.B,turn:{id:turnId,status:'completed'}}});
      return {turn:{id:turnId}};
    }return {};
  });
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection,onEvent:event=>events.push(event)});
  await adapter.preflight(['codex'],{snapshot:{config,workflow}});
  const result=await adapter({agent:workflow.agents[1],prompt:'임의 $(code) & 요청',attemptDir,signal:new AbortController().signal,outputSchema:{type:'object'},onSession:event=>bindings.push(event)});
  assert.deepEqual(result.result,final);assert.equal(result.nativeWindowLinked,true);assert.equal(result.threadId,ids.B);
  const start=connection.calls.find(call=>call.method==='turn/start');assert.equal(start.params.threadId,ids.B);assert.equal(start.params.input[0].text,'임의 $(code) & 요청');
  assert.equal(start.params.outputSchema.type,'object');assert.match(start.params.outputSchema.description,/Workflow request ownership nonce: [a-f0-9-]{36}$/);assert.equal(Object.hasOwn(start.params,'approvalPolicy'),false);assert.equal(Object.hasOwn(start.params,'sandboxPolicy'),false);
  assert.deepEqual(bindings.map(item=>item.turnId),[null,'turn-b']);assert.ok(events.some(event=>event.message===final.summary));assert.ok(!JSON.stringify(events).includes('private'));
  assert.ok(!(await readFile(path.join(attemptDir,'native-events.jsonl'),'utf8')).includes('private'));
});

test('native preflight rejects changed configuration before dispatch',async t=>{
  const {root,native,config,workflow}=await fixture(t);let connections=0;
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>{connections++;throw new Error('must not connect');}});
  await assert.rejects(adapter.preflight(['codex'],{snapshot:{config:{...config,project:{name:'changed'}},workflow}}),/configuration differs/);assert.equal(connections,0);
});

test('native preflight reads every assigned thread through the actual transport before acknowledgement',async t=>{
  const {root,native,config,workflow}=await fixture(t);
  const connection=mockConnection((method,params)=>({thread:{id:params.threadId,status:{type:'idle'}}}));
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection});
  await adapter.preflight(['codex'],{snapshot:{config,workflow}});
  assert.deepEqual(connection.calls.map(call=>[call.method,call.params.threadId]),[['thread/read',ids.A],['thread/read',ids.B]]);assert.equal(connection.closed,true);
});

test('socket access denial tells the caller to obtain native approval for only the coordinator command',async t=>{
  const {root,native,config,workflow}=await fixture(t);
  const connection=mockConnection(()=>{throw new Error('failed to connect to socket: os error 10013');});
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection});
  await assert.rejects(adapter.preflight(['codex'],{snapshot:{config,workflow}}),error=>{
    assert.equal(error.code,'NATIVE_SOCKET_ACCESS_DENIED');assert.match(error.message,/require_escalated/);assert.match(error.message,/exact workflow run\/resume command/);assert.match(error.message,/only after user approval/);return true;
  });assert.equal(connection.closed,true);assert.ok(!connection.calls.some(call=>call.method==='turn/start'));
});

test('native work waits for current user turn and respects abort without starting another turn',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);const controller=new AbortController();
  const connection=mockConnection(method=>method==='thread/read'?{thread:{status:{type:'active'}}}:{});
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection,onEvent:event=>{if(event.type==='waiting_for_cli')queueMicrotask(()=>controller.abort(new Error('fixture cancelled')));}});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'do work',attemptDir,signal:controller.signal}),/fixture cancelled/);
  assert.ok(!connection.calls.some(call=>call.method==='turn/start'||call.method==='turn/interrupt'));
});

test('MCP calls require exact connected server/tool and check origin before invoking',async t=>{
  const {root,native}=await fixture(t);const connection=mockConnection(method=>method==='mcpServerStatus/list'?{data:[{name:'project',runtimeStatus:'connected',httpOrigin:'https://example.test',tools:{workflow_record_events:{name:'workflow_record_events'}}}]}:method==='mcpServer/tool/call'?{content:[{type:'text',text:'ok'}]}:{});
  const args={root,agentId:'B',server:'project',tool:'workflow_record_events',arguments:{events:[]},expectedOrigin:'https://example.test',connectionFactory:async()=>connection};
  const result=await native.callConfiguredMcpTool(args);assert.equal(result.content[0].text,'ok');
  const call=connection.calls.find(item=>item.method==='mcpServer/tool/call');assert.equal(call.params.threadId,ids.B);assert.deepEqual(call.params.arguments,{events:[]});
  connection.calls.length=0;await assert.rejects(native.callConfiguredMcpTool({...args,expectedOrigin:'https://wrong.test'}),/origin/);assert.ok(!connection.calls.some(item=>item.method==='mcpServer/tool/call'));
  await assert.rejects(native.callConfiguredMcpTool({...args,tool:'unknown'}),/not connected/);
});

test('native public events omit model reasoning and preserve ordinary file/command progress',async t=>{
  const {native}=await fixture(t);
  assert.equal(native.publicProgress({method:'item/started',params:{item:{type:'reasoning',text:'hidden'}}}),null);
  assert.equal(native.publicProgress({method:'item/reasoning/summaryTextDelta',params:{delta:'hidden'}}),null);
  const event=native.publicProgress({method:'item/started',params:{item:{type:'commandExecution',command:'curl -H Authorization:private'}}});
  assert.equal(event.message,'Command started');assert.ok(!JSON.stringify(event).includes('private'));
  assert.equal(native.publicProgress({method:'item/completed',params:{item:{type:'commandExecution',command:'sensitive',exitCode:1}}}).message,'Command completed (exit 1)');
});

test('startup lock excludes concurrent starts and releases after failure',async t=>{
  const {root,native}=await fixture(t);const release=await native.acquireStartupLock(root);
  await assert.rejects(native.acquireStartupLock(root),/Another project startup/);await release();
  const next=await native.acquireStartupLock(root);await next();
});

test('project-only stage permissions fail closed instead of silently persisting in the TUI',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);let connections=0;
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>{connections++;}});
  await assert.rejects(adapter({agent:{...workflow.agents[0],editMode:'project'},prompt:'do work',attemptDir}),/cannot be restored safely/);assert.equal(connections,0);
});

test('cancellation while recording the session never starts a native turn',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);const controller=new AbortController();
  const connection=mockConnection(method=>method==='thread/read'?{thread:{status:{type:'idle'}}}:{});
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'do work',attemptDir,signal:controller.signal,onSession:async()=>{controller.abort(new Error('cancelled during session binding'));}}),/cancelled during session binding/);
  assert.ok(!connection.calls.some(call=>call.method==='turn/start'));
});

test('origin-only MCP discovery rejects ambiguity and missing origin metadata',async t=>{
  const {root,native}=await fixture(t);let servers=[{name:'a',runtimeStatus:'connected',httpOrigin:'https://example.test',tools:{write:{}}},{name:'b',runtimeStatus:'connected',httpOrigin:'https://example.test',tools:{write:{}}}];
  const connection=mockConnection(method=>method==='mcpServerStatus/list'?{data:servers}:{});
  const options={root,agentId:'A',tool:'write',expectedOrigin:'https://example.test',connectionFactory:async()=>connection};
  await assert.rejects(native.callConfiguredMcpTool(options),/Multiple MCP servers/);
  servers=[{name:'a',runtimeStatus:'connected',tools:{write:{}}}];await assert.rejects(native.callConfiguredMcpTool(options),/no HTTP origin/);
  assert.ok(!connection.calls.some(call=>call.method==='mcpServer/tool/call'));
});

test('declined permission fails the stage even if the model says done',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);
  const connection=mockConnection((method,params,c)=>{
    if(method==='thread/read')return {thread:{status:{type:'idle'}}};
    if(method==='turn/start'){c.emit({method:'item/completed',params:{threadId:ids.A,turnId:'owned',item:{type:'commandExecution',command:'denied',status:'declined'}}});c.emit({method:'item/completed',params:{threadId:ids.A,turnId:'owned',item:{type:'agentMessage',text:JSON.stringify(final)}}});c.emit({method:'turn/completed',params:{threadId:ids.A,turn:{id:'owned',status:'completed'}}});return {turn:{id:'owned'}};}return {};
  });
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir}),/declined permission/);
});

test('detached launcher parent never imports or flushes the reporter',async t=>{
  const {root}=await fixture(t);
  await writeFile(path.join(root,'workflow.mjs'),getLauncherSource());
  await writeFile(path.join(root,'.workflow/lib/reporter.mjs'),"throw new Error('Parent must not import reporter');\n");
  await writeFile(path.join(root,'.workflow/lib/handoff.mjs'),"export async function runCommand({argv,onEvent}) { if(onEvent)throw new Error('Parent attached reporter');console.log(JSON.stringify(argv)); } export function loadRunSnapshot(){throw new Error('Parent read snapshot');}\n");
  const result=spawnSync(process.execPath,[path.join(root,'workflow.mjs'),'run','--request-file','request.md','--detach'],{cwd:root,encoding:'utf8',windowsHide:true});
  assert.equal(result.status,0,result.stderr);assert.deepEqual(JSON.parse(result.stdout),['run','--request-file','request.md','--detach']);
});

test('managed MCP discovers exact verified connector and source tool after one official refresh',async t=>{
  const {root,native}=await fixture(t);let refreshed=false;
  const connector='asdk_app_sites_fixture',name='renamed_namespace.workflow_record_events';
  const descriptor={_meta:{connector_id:connector,resource_name:name,link_id:'link_fixture',_codex_apps:{resource_uri:'/'+connector+'/link_fixture/workflow_record_events',contains_mcp_source:true}}};
  const connection=mockConnection(method=>{if(method==='app/installed'){refreshed=true;return {apps:[]};}if(method==='mcpServerStatus/list')return {data:[{name:'codex_apps',httpOrigin:'https://chatgpt.com',runtimeStatus:'connected',tools:refreshed?{[name]:descriptor}:{}}]};if(method==='mcpServer/tool/call')return {content:[{type:'text',text:'ack'}]};return {};});
  await native.callConfiguredMcpTool({root,agentId:'A',tool:'workflow_record_events',expectedOrigin:'https://project.example',expectedConnectorId:connector,arguments:{id:'fixture'},connectionFactory:async()=>connection});
  assert.equal(connection.calls.filter(call=>call.method==='app/installed').length,1);const call=connection.calls.find(call=>call.method==='mcpServer/tool/call');assert.equal(call.params.tool,name);assert.equal(call.params.server,'codex_apps');
});

test('managed MCP rejects wrong broker, connector, original tool, and duplicate matches',async t=>{
  const {root,native}=await fixture(t);const connector='asdk_app_sites_fixture',name='workflow_studio.workflow_record_events';
  const good={name:'codex_apps',httpOrigin:'https://chatgpt.com',runtimeStatus:'connected',tools:{[name]:{_meta:{connector_id:connector,resource_name:name,link_id:'link_fixture',_codex_apps:{resource_uri:'/'+connector+'/link_fixture/workflow_record_events',contains_mcp_source:true}}}}};
  for(const mutate of [s=>{s.httpOrigin='https://wrong.example';},s=>{s.tools[name]._meta.connector_id='other';},s=>{s.tools[name]._meta._codex_apps.resource_uri='/'+connector+'/link_fixture/not_the_tool';},s=>{s.tools[name]._meta.link_id='other';}]){
    const server=structuredClone(good);mutate(server);const connection=mockConnection(method=>method==='mcpServerStatus/list'?{data:[server]}:{});
    await assert.rejects(native.callConfiguredMcpTool({root,agentId:'A',tool:'workflow_record_events',expectedConnectorId:connector,connectionFactory:async()=>connection}),/not connected/);
    assert.ok(!connection.calls.some(call=>call.method==='mcpServer/tool/call'));assert.equal(connection.calls.filter(call=>call.method==='app/installed').length,1);
  }
  const connection=mockConnection(method=>method==='mcpServerStatus/list'?{data:[good,{...good,name:'another_broker'}]}:{});
  await assert.rejects(native.callConfiguredMcpTool({root,agentId:'A',tool:'workflow_record_events',expectedConnectorId:connector,connectionFactory:async()=>connection}),/Multiple authenticated/);
  assert.ok(!connection.calls.some(call=>call.method==='mcpServer/tool/call'||call.method==='app/installed'));
});

test('a bounded native notice reaches the existing primary thread without changing permissions',async t=>{
  const {root,native}=await fixture(t);const bindings=[];
  const connection=mockConnection((method,params,c)=>{if(method==='thread/read')return {thread:{status:{type:'idle'}}};if(method==='turn/start'){c.emit({method:'item/completed',params:{threadId:ids.B,turnId:'notice',item:{type:'agentMessage',text:JSON.stringify({message:'실행 run-fixture: A 결과를 확인했습니다.'})}}});c.emit({method:'turn/completed',params:{threadId:ids.B,turn:{id:'notice',status:'completed'}}});return {turn:{id:'notice'}};}return {};});
  const result=await native.deliverNativeNotice({root,agentId:'B',notice:{runId:'run-fixture',responsibleAgent:'A',summary:'완료'},connectionFactory:async()=>connection,onSession:value=>bindings.push(value)});
  assert.equal(result.status,'delivered');assert.equal(result.threadId,ids.B);assert.equal(result.modelTurn,true);assert.equal(result.toolCalls,0);
  assert.equal(result.message,'실행 run-fixture: A 결과를 확인했습니다.');
  const start=connection.calls.find(call=>call.method==='turn/start');assert.equal(start.params.threadId,ids.B);assert.ok(start.params.input[0].text.includes('Use no tools'));assert.equal(Object.hasOwn(start.params,'sandboxPolicy'),false);assert.equal(Object.hasOwn(start.params,'approvalPolicy'),false);
  assert.deepEqual(bindings.map(value=>value.turnId),[null,'notice']);
});

test('a notice tool attempt is interrupted and never reported as delivery success',async t=>{
  const {root,native}=await fixture(t);
  const connection=mockConnection((method,params,c)=>{if(method==='thread/read')return {thread:{status:{type:'idle'}}};if(method==='turn/start'){queueMicrotask(()=>c.emit({method:'item/started',params:{threadId:ids.A,turnId:'notice',item:{type:'commandExecution',command:'must not run'}}}));return {turn:{id:'notice'}};}if(method==='turn/interrupt'){c.emit({method:'turn/completed',params:{threadId:ids.A,turn:{id:'notice',status:'interrupted'}}});return {};}return {};});
  await assert.rejects(native.deliverNativeNotice({root,agentId:'A',notice:{runId:'notice-fixture'},connectionFactory:async()=>connection}),/attempted a tool call/);
  const interrupts=connection.calls.filter(call=>call.method==='turn/interrupt');assert.equal(interrupts.length,1);assert.deepEqual(interrupts[0].params,{threadId:ids.A,turnId:'notice'});
});

test('unique stage schemas atomically refuse a competing active turn without interrupting or requiring cleanup',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);const schemas=[];
  const connection=mockConnection((method,params)=>{
    if(method==='thread/read')return {thread:{status:{type:'idle'}}};
    if(method==='turn/start'){schemas.push(params.outputSchema);const error=new Error('failed to submit turn input: ActiveTurnOutputSchemaMismatch');error.rpcError={code:-32603,message:error.message};throw error;}return {};
  });
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection});
  const original={type:'object',description:'Existing result contract',properties:{status:{type:'string'}}};
  for(let i=0;i<2;i++)await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir,outputSchema:original}),error=>{
    assert.equal(error.code,'NATIVE_TURN_CONFLICT');assert.equal(error.turnNotStarted,true);assert.equal(Boolean(error.cleanupRequired),false);return true;
  });
  assert.notEqual(schemas[0].description,schemas[1].description);assert.equal(original.description,'Existing result contract');assert.deepEqual(schemas[0].properties,original.properties);
  assert.ok(!connection.calls.some(call=>call.method==='turn/interrupt'));
});

test('notice ownership conflict is a rejected delivery with no model turn or active-turn interruption',async t=>{
  const {root,native}=await fixture(t);
  const connection=mockConnection((method,params)=>{
    if(method==='thread/read')return {thread:{status:{type:'idle'}}};
    if(method==='turn/start'){assert.deepEqual(params.outputSchema.required,['message']);assert.match(params.outputSchema.description,/ownership nonce/);const error=new Error('failed to submit turn input: ActiveTurnOutputSchemaMismatch');error.rpcError={code:-32603,message:error.message};throw error;}return {};
  });
  await assert.rejects(native.deliverNativeNotice({root,agentId:'A',notice:{runId:'conflict'},connectionFactory:async()=>connection}),error=>{
    assert.equal(error.code,'NATIVE_TURN_CONFLICT');assert.equal(error.modelTurn,false);assert.equal(Boolean(error.cleanupRequired),false);return true;
  });assert.ok(!connection.calls.some(call=>call.method==='turn/interrupt'));
});

test('unknown start transport failure remains uncertain and never interrupts an unowned turn',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);
  const connection=mockConnection(method=>{if(method==='thread/read')return {thread:{status:{type:'idle'}}};if(method==='turn/start')throw new Error('transport closed after submission');return {};});
  const adapter=native.createNativeStageAdapter({root,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir}),error=>{assert.equal(error.cleanupRequired,true);return true;});
  assert.ok(!connection.calls.some(call=>call.method==='turn/interrupt'));
});

test('window loss before dispatch or while waiting never interrupts the existing user turn',async t=>{
  for(const beforeDispatch of [true,false]){
    const {root,native,workflow,attemptDir}=await fixture(t);const monitor=fakeWindowMonitor();let connections=0;
    const connection=mockConnection(method=>method==='thread/read'?{thread:{status:{type:'active'}}}:{});
    const factory=async options=>{const value=await monitor.factory(options);if(beforeDispatch)monitor.lose();return value;};
    const adapter=native.createNativeStageAdapter({root,windowMonitorFactory:factory,connectionFactory:async()=>{connections++;return connection;},onEvent:event=>{if(event.type==='waiting_for_cli')queueMicrotask(()=>monitor.lose());}});
    await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir}),error=>error.code==='NATIVE_WINDOW_CLOSED');
    assert.equal(connections,beforeDispatch?0:1);assert.equal(monitor.state.closes,1);assert.ok(!connection.calls.some(call=>call.method==='turn/start'||call.method==='turn/interrupt'));
  }
});

test('losing either required window interrupts only the owned stage and never returns a done result',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);const monitor=fakeWindowMonitor();
  const connection=mockConnection((method,params,c)=>{
    if(method==='thread/read')return {thread:{status:{type:'idle'}}};
    if(method==='turn/start')return {turn:{id:'owned-b'}};
    if(method==='turn/interrupt'){c.emit({method:'turn/completed',params:{threadId:ids.B,turn:{id:'owned-b',status:'interrupted'}}});return {};}return {};
  });
  const adapter=native.createNativeStageAdapter({root,windowMonitorFactory:monitor.factory,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[1],prompt:'B work',attemptDir,onSession:async value=>{if(value.turnId)monitor.lose('A');}}),error=>{assert.equal(error.code,'NATIVE_WINDOW_CLOSED');assert.equal(Boolean(error.cleanupRequired),false);return true;});
  assert.deepEqual(monitor.state.sessions.map(session=>session.agent),['A','B']);assert.deepEqual(connection.calls.filter(call=>call.method==='turn/interrupt').map(call=>call.params),[{threadId:ids.B,turnId:'owned-b'}]);assert.equal(monitor.state.closes,1);
});

test('window loss wins over a simultaneous completed result without interrupting an already finished turn',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);const monitor=fakeWindowMonitor();
  const connection=mockConnection((method,params,c)=>{
    if(method==='thread/read')return {thread:{status:{type:'idle'}}};
    if(method==='turn/start'){c.emit({method:'item/completed',params:{threadId:ids.A,turnId:'done',item:{type:'agentMessage',text:JSON.stringify(final)}}});c.emit({method:'turn/completed',params:{threadId:ids.A,turn:{id:'done',status:'completed'}}});return {turn:{id:'done'}};}return {};
  });
  const adapter=native.createNativeStageAdapter({root,windowMonitorFactory:monitor.factory,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir,onSession:async value=>{if(value.turnId)monitor.lose();}}),error=>error.code==='NATIVE_WINDOW_CLOSED');
  assert.ok(!connection.calls.some(call=>call.method==='turn/interrupt'));assert.equal(monitor.state.closes,1);await assert.rejects(readFile(path.join(attemptDir,'result.json')),error=>error.code==='ENOENT');
});

test('unconfirmed owned-turn interruption after window loss preserves cleanup required',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);const monitor=fakeWindowMonitor();
  const connection=mockConnection(method=>method==='thread/read'?{thread:{status:{type:'idle'}}}:method==='turn/start'?{turn:{id:'uncertain'}}:{});
  const adapter=native.createNativeStageAdapter({root,windowMonitorFactory:monitor.factory,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir,onSession:async value=>{if(value.turnId)monitor.lose();}}),error=>{assert.equal(error.code,'NATIVE_WINDOW_CLOSED');assert.equal(error.cleanupRequired,true);return true;});
  assert.deepEqual(connection.calls.filter(call=>call.method==='turn/interrupt').map(call=>call.params),[{threadId:ids.A,turnId:'uncertain'}]);assert.equal(monitor.state.closes,1);
});

test('notice window loss fails only that delivery and disposes its finite observer',async t=>{
  const {root,native}=await fixture(t);const monitor=fakeWindowMonitor();
  const connection=mockConnection((method,params,c)=>{if(method==='thread/read')return {thread:{status:{type:'idle'}}};if(method==='turn/start')return {turn:{id:'notice-owned'}};if(method==='turn/interrupt'){c.emit({method:'turn/completed',params:{threadId:ids.A,turn:{id:'notice-owned',status:'interrupted'}}});return {};}return {};});
  await assert.rejects(native.deliverNativeNotice({root,agentId:'A',notice:{status:'completed'},windowMonitorFactory:monitor.factory,connectionFactory:async()=>connection,onSession:async value=>{if(value.turnId)monitor.lose();}}),error=>{assert.equal(error.code,'NATIVE_WINDOW_CLOSED');assert.equal(Boolean(error.cleanupRequired),false);return true;});
  assert.deepEqual(connection.calls.filter(call=>call.method==='turn/interrupt').map(call=>call.params),[{threadId:ids.A,turnId:'notice-owned'}]);assert.equal(monitor.state.closes,1);
});

test('successful stage and preflight dispose their observers and verify liveness immediately before returning',async t=>{
  const {root,native,config,workflow,attemptDir}=await fixture(t);const monitors=[];
  const factory=async options=>{const monitor=fakeWindowMonitor();monitors.push(monitor);return monitor.factory(options);};
  const connection=mockConnection((method,params,c)=>{if(method==='thread/read')return {thread:{status:{type:'idle'}}};if(method==='turn/start'){c.emit({method:'item/completed',params:{threadId:ids.A,turnId:'success',item:{type:'agentMessage',text:JSON.stringify(final)}}});c.emit({method:'turn/completed',params:{threadId:ids.A,turn:{id:'success',status:'completed'}}});return {turn:{id:'success'}};}return {};});
  const adapter=native.createNativeStageAdapter({root,windowMonitorFactory:factory,connectionFactory:async()=>connection});await adapter.preflight(['codex'],{snapshot:{config,workflow}});const result=await adapter({agent:workflow.agents[0],prompt:'work',attemptDir});
  assert.equal(result.result.status,'done');assert.equal(monitors.length,2);assert.deepEqual(monitors.map(monitor=>monitor.state.closes),[1,1]);assert.deepEqual(monitors.map(monitor=>monitor.state.checks),[2,4]);
});

test('observer cleanup failure cannot hide an uncertain native turn or clear its cleanup flag',async t=>{
  const {root,native,workflow,attemptDir}=await fixture(t);
  const connection=mockConnection(method=>{if(method==='thread/read')return {thread:{status:{type:'idle'}}};if(method==='turn/start')throw new Error('native submission outcome unknown');return {};});
  const windowMonitorFactory=async()=>({check:async()=>{},close:async()=>{throw new Error('observer still exiting');}});
  const adapter=native.createNativeStageAdapter({root,windowMonitorFactory,connectionFactory:async()=>connection});
  await assert.rejects(adapter({agent:workflow.agents[0],prompt:'work',attemptDir}),error=>{assert.equal(error.cleanupRequired,true);assert.match(error.message,/native submission outcome unknown/);assert.match(error.monitorCleanupError,/observer still exiting/);return true;});
  assert.ok(!connection.calls.some(call=>call.method==='turn/interrupt'));
});

test('an observer kill error is not evidence that its spawned helper exited', {skip:process.platform!=='win32'},async t=>{
  const {native,metadata}=await fixture(t);const child=new EventEmitter();let killCalls=0;
  Object.assign(child,{pid:2147483647,exitCode:null,signalCode:null,stdout:new PassThrough(),stderr:new PassThrough(),stdin:new Writable({write(chunk,encoding,callback){callback();}}),kill(){killCalls++;child.emit('error',new Error('mock helper kill denied'));return false;}});
  t.after(()=>{child.stdout.destroy();child.stderr.destroy();child.stdin.destroy();});
  const monitor=await native.createWindowsWindowMonitor({sessions:metadata.agents,spawnProcess:()=>{queueMicrotask(()=>child.stdout.write('{"type":"ready"}\n'));return child;}});
  await assert.rejects(monitor.close(),/could not confirm its own exit/);assert.equal(killCalls,1);
});

test('a helper spawn failure has no process to reap and preserves the actual startup error', {skip:process.platform!=='win32'},async t=>{
  const {native,metadata}=await fixture(t);const child=new EventEmitter();let killCalls=0;
  Object.assign(child,{pid:undefined,exitCode:null,signalCode:null,stdout:new PassThrough(),stderr:new PassThrough(),stdin:new Writable({write(chunk,encoding,callback){callback();}}),kill(){killCalls++;return false;}});
  t.after(()=>{child.stdout.destroy();child.stderr.destroy();child.stdin.destroy();});
  await assert.rejects(native.createWindowsWindowMonitor({sessions:metadata.agents,spawnProcess:()=>{queueMicrotask(()=>child.emit('error',new Error('mock spawn unavailable')));return child;}}),/mock spawn unavailable/);assert.equal(killCalls,0);
});
