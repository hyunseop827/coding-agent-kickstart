import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {WEB_RECORDS_AVAILABLE} from '../web/features.mjs';

// Stage 1 (MVP) scope of the generator page: the stage-2 "작업 현황" dashboard and
// the "웹 기록" option stay in the code but are not offered.
// The page script runs against a minimal in-memory DOM; no server or browser is used.

const html = await readFile(new URL('../web/index.html', import.meta.url), 'utf8');

function openingTag(pattern) {
  const match = html.match(pattern);
  assert.ok(match, 'element not found: ' + pattern);
  return match[1];
}

test('the generator page ships with the dashboard menu, web-records option and sign-in hidden', () => {
  assert.equal(WEB_RECORDS_AVAILABLE, false, 'the stage-2 switch in web/features.mjs stays off in stage 1');
  const nav = openingTag(/(<nav\b[^>]*>)(?:(?!<\/nav>)[\s\S])*id="view-records"/);
  assert.match(nav, /\shidden[\s>]/, '작업 현황 menu (and its 점검 예정 label) must start hidden');
  const option = openingTag(/(<details\b[^>]*>)(?:(?!<\/details>)[\s\S])*id="include-web-records"/);
  assert.match(option, /\shidden[\s>]/, '웹 기록 함께 사용 option must start hidden');
  assert.match(openingTag(/(<section\b[^>]*id="records-panel"[^>]*>)/), /\shidden[\s>]/);
  assert.match(openingTag(/(<a\b[^>]*id="web-signin"[^>]*>)/), /\shidden[\s>]/);
  // The user guide describes only the stage-1 flow.
  const guide = openingTag(/(<dialog id="guide-dialog">[\s\S]*?<\/dialog>)/);
  assert.doesNotMatch(guide, /작업 현황|웹 기록|대시보드|CLI 연결/);
});

class FakeElement {
  constructor(tag = 'div') { Object.assign(this, {tagName:tag.toUpperCase(), children:[], dataset:{}, listeners:{}, attributes:{}, style:{}, options:[], hiddenWrites:[], isHidden:false}); this.classList = {add(){}, remove(){}, toggle(){}, contains:() => false}; }
  get hidden() { return this.isHidden; }
  set hidden(value) { this.hiddenWrites.push(Boolean(value)); this.isHidden = Boolean(value); }
  get firstChild() { return this.children[0]; }
  append(...nodes) { this.children.push(...nodes); }
  replaceChildren(...nodes) { this.children = nodes; }
  setAttribute(name, value) { this.attributes[name] = String(value); }
  getAttribute(name) { return this.attributes[name] ?? null; }
  removeAttribute(name) { delete this.attributes[name]; }
  addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); }
  removeEventListener() {}
  querySelector() { return null; }
  querySelectorAll() { return []; }
  insertAdjacentElement() {} click() {} remove() {} focus() {} scrollIntoView() {} showModal() {} close() {}
}

let scenario = 0;
async function openPage(t, {stored = {}, hash = ''} = {}) {
  const elements = new Map(), downloads = [], requests = [], replaced = [];
  const storage = new Map(Object.entries(stored));
  const originals = Object.fromEntries(['document', 'window', 'location', 'history', 'localStorage', 'fetch', 'confirm', 'setTimeout'].map(name => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  const createObjectURL = URL.createObjectURL, revokeObjectURL = URL.revokeObjectURL, nativeTimeout = globalThis.setTimeout;
  const element = selector => { if (!elements.has(selector)) elements.set(selector, new FakeElement()); return elements.get(selector); };
  const location = new URL('https://generator.example/' + hash);
  const define = (name, value) => Object.defineProperty(globalThis, name, {value, configurable:true, writable:true});
  define('document', {
    body:new FakeElement('body'), hidden:false, listeners:{},
    querySelector:selector => selector.startsWith('#') ? element(selector) : null,
    querySelectorAll:() => [],
    createElement:tag => new FakeElement(tag), createTextNode:text => ({text}), createDocumentFragment:() => new FakeElement('fragment'),
    addEventListener(type, listener) { (this.listeners[type] ??= []).push(listener); },
  });
  define('window', {addEventListener() {}});
  define('location', location);
  define('history', {replaceState(state, title, url) { replaced.push(String(url)); const next = new URL(url, location.href); location.hash = next.hash; location.search = next.search; location.pathname = next.pathname; }});
  define('localStorage', {getItem:key => storage.has(key) ? storage.get(key) : null, setItem:(key, value) => storage.set(key, String(value)), removeItem:key => storage.delete(key)});
  define('fetch', async route => { requests.push(String(route)); throw new TypeError('Failed to fetch'); });
  define('confirm', () => true);
  // Toast and object-URL timers must not keep the test process alive.
  define('setTimeout', (callback, ms, ...args) => { const timer = nativeTimeout(callback, ms, ...args); timer.unref?.(); return timer; });
  URL.createObjectURL = blob => { downloads.push(blob); return 'blob:fixture-' + downloads.length; };
  URL.revokeObjectURL = () => {};
  t.after(() => {
    for (const [name, descriptor] of Object.entries(originals)) { if (descriptor) Object.defineProperty(globalThis, name, descriptor); else delete globalThis[name]; }
    URL.createObjectURL = createObjectURL; URL.revokeObjectURL = revokeObjectURL;
  });
  await import(`../web/app.mjs?scenario=${++scenario}`);
  for (let i = 0; i < 20; i++) await Promise.resolve();
  const fire = async (selector, type, event = {}) => { for (const listener of element(selector).listeners[type] ?? []) await listener(event); };
  return {element, downloads, requests, replaced, storage, location, fire};
}

test('opening #records directly stays on the generator, removes the hash and makes no record-server request', async t => {
  const page = await openPage(t, {hash:'#records'});
  assert.equal(page.location.hash, '');
  assert.deepEqual(page.replaced, ['/']);
  assert.equal(page.element('#records-panel').hiddenWrites.includes(false), false, 'dashboard panel must not open');
  assert.equal(page.element('#builder-workspace').hiddenWrites.includes(true), false, 'generator must stay visible');
  for (const selector of ['#view-tabs', '#view-records', '#records-option', '#web-signin']) assert.equal(page.element(selector).hiddenWrites.includes(false), false, selector + ' must stay hidden');
  assert.deepEqual(page.requests, [], 'the static generator never contacts a record server');
});
