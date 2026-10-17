/** Stage-1 templates (docs/STAGE1_DESIGN.md 3.4). The shipped list stays empty until the user
 * supplies the template contents; `npm test` checks every shipped entry with validateTemplates.
 * Role text rules live here because custom mode (stage1-config.mjs) applies the same ones. */
export const STAGE1_TEMPLATES=Object.freeze([]);

export const TEMPLATE_ID_PATTERN=/^[a-z][a-z0-9-]{0,63}$/;
export const ROLE_NAME_MAX=40;
export const TEXT_MAX=100000;
// Common instructions live in the ZIP's AGENTS.md, which Codex reads only up to 32 KiB in all (larger is cut
// silently) and every CLI session loads; 5,000 characters keep it under 24 KiB (tests/stage1-documents.test.mjs).
export const COMMON_MAX=5000;
// C0/C1 controls, lone surrogates, line/paragraph separators and bidi controls: menu.txt prints role names verbatim.
const CONTROL=/[\p{Cc}\p{Cs}\u2028\u2029\u202a-\u202e\u2066-\u2069]/u;
const LINE_BREAK=/[\r\n\u2028\u2029]/;
// U+FFFD and lone surrogates (TextEncoder writes both as EF BF BD): launch.ps1 refuses U+FFFD as invalid UTF-8.
const BROKEN=/[\uFFFD\p{Cs}]/u;
export const BROKEN_NOTE='깨진 문자(\uFFFD)';

export const hasControlCharacter=text=>CONTROL.test(text);
export const hasBrokenCharacter=text=>BROKEN.test(text);
export const codePointLength=text=>[...text].length;

/** null when valid; otherwise a Korean message about `label` (a noun ending in 이름). */
export function roleNameError(name,label='역할 이름'){
  if(typeof name!=='string'||!name.trim())return `${label}을 입력해주세요.`;
  if(LINE_BREAK.test(name))return `${label}은 한 줄로 입력해주세요.`;
  if(hasControlCharacter(name))return `${label}에는 제어 문자를 쓸 수 없습니다.`;
  if(hasBrokenCharacter(name))return `${label}에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`;
  if(codePointLength(name.trim())>ROLE_NAME_MAX)return `${label}은 ${ROLE_NAME_MAX}자 이하로 입력해주세요.`;
  return null;
}
/** null when valid; otherwise a Korean message about `label` (a noun ending in 문서). */
export function roleDocumentError(text,label='역할 문서'){
  if(typeof text!=='string'||!text.trim())return `${label}를 입력해주세요.`;
  if(text.length>TEXT_MAX)return `${label}는 100,000자 이하로 입력해주세요.`;
  if(hasBrokenCharacter(text))return `${label}에 ${BROKEN_NOTE}가 있습니다. 그 문자를 지워주세요.`;
  return null;
}

/** Korean error strings for a template list; empty when every template is usable. */
export function validateTemplates(list){
  if(!Array.isArray(list))return ['템플릿 목록은 배열이어야 합니다.'];
  const errors=[],ids=new Set();
  list.forEach((template,index)=>{
    const label=`템플릿 ${index+1}${typeof template?.id==='string'&&template.id?`(${template.id})`:''}`;
    if(!template||typeof template!=='object'||Array.isArray(template)){errors.push(`${label}: 템플릿은 객체여야 합니다.`);return;}
    if(typeof template.id!=='string'||!TEMPLATE_ID_PATTERN.test(template.id))errors.push(`${label}: id는 영문 소문자로 시작하고 영문 소문자·숫자·-만 쓰는 64자 이하여야 합니다.`);
    else if(ids.has(template.id))errors.push(`${label}: id가 다른 템플릿과 겹칩니다.`);
    else ids.add(template.id);
    if(typeof template.name!=='string'||!template.name.trim()||template.name.length>100||LINE_BREAK.test(template.name)||hasControlCharacter(template.name))errors.push(`${label}: 이름은 제어 문자 없는 한 줄 1~100자여야 합니다.`);
    else if(hasBrokenCharacter(template.name))errors.push(`${label}: 이름에 ${BROKEN_NOTE}가 있습니다.`);
    if(template.description!==undefined&&(typeof template.description!=='string'||template.description.length>300))errors.push(`${label}: 설명은 300자 이하여야 합니다.`);
    else if(template.description!==undefined&&hasBrokenCharacter(template.description))errors.push(`${label}: 설명에 ${BROKEN_NOTE}가 있습니다.`);
    if(template.commonInstructions!==undefined&&(typeof template.commonInstructions!=='string'||template.commonInstructions.length>COMMON_MAX))errors.push(`${label}: 공통 지침은 5,000자 이하여야 합니다.`);
    else if(template.commonInstructions!==undefined&&hasBrokenCharacter(template.commonInstructions))errors.push(`${label}: 공통 지침에 ${BROKEN_NOTE}가 있습니다.`);
    const agents=template.agents;
    if(!Array.isArray(agents)||agents.length<1||agents.length>4){errors.push(`${label}: 담당은 1~4명이어야 합니다.`);return;}
    agents.forEach((agent,position)=>{
      const id='ABCD'[position];
      if(agent?.id!==id){errors.push(`${label}: ${position+1}번째 담당의 id는 ${id}여야 합니다.`);return;}
      const name=roleNameError(agent.roleName,`${id} 담당 역할 이름`),document=roleDocumentError(agent.roleDocument,`${id} 담당 역할 문서`);
      for(const message of [name,document])if(message)errors.push(`${label}: ${message}`);
    });
  });
  return errors;
}
