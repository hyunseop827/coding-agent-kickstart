// Helpers for the browser end-to-end tests: a throwaway static server for ../dist that sends the site's
// response headers (scripts/site-headers.mjs), page observers (including Content-Security-Policy
// violations), an axe-core check and failure evidence. Node built-ins only; the browser comes from the pinned
// `playwright` package of this folder and the accessibility rules from its pinned `axe-core` package.
import http from 'node:http';
import {mkdir, readFile, readdir, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {SITE_HEADERS} from '../scripts/site-headers.mjs';

export const distRoot = fileURLToPath(new URL('../dist', import.meta.url));
export const resultsRoot = fileURLToPath(new URL('./test-results/', import.meta.url));

export const siteHeaders = Object.fromEntries(SITE_HEADERS);
const contentTypes = {'.html':'text/html; charset=utf-8', '.css':'text/css; charset=utf-8', '.mjs':'text/javascript; charset=utf-8', '.js':'text/javascript; charset=utf-8', '.woff2':'font/woff2'};

/** Serves the files of dist/ the way the static host does on a random loopback port: `/` is index.html, any other path
 * that is not a file is a 404, _headers is not served, and every response has the site's headers. */
export async function startStaticServer() {
  const files = new Map();
  for (const item of await readdir(distRoot, {recursive:true, withFileTypes:true})) if (item.isFile() && item.name !== '_headers') {
    const file = path.join(item.parentPath, item.name);
    files.set('/' + path.relative(distRoot, file).split(path.sep).join('/'), await readFile(file));
  }
  const server = http.createServer(({url}, response) => {
    const name = url === '/' ? '/index.html' : url;
    response.writeHead(files.has(name) ? 200 : 404, {'cache-control':'no-store', ...siteHeaders, 'content-type':contentTypes[path.extname(name)] ?? 'text/plain; charset=utf-8'});
    response.end(files.get(name) ?? 'Not found');
  });
  await new Promise((resolve, reject) => { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  return {origin:`http://127.0.0.1:${server.address().port}`, close:() => new Promise(resolve => { server.closeAllConnections?.(); server.close(() => resolve()); })};
}

/** Collects what a page did: console errors, uncaught errors, failed or error responses,
 * every requested URL and Content-Security-Policy violations. Chromium
 * also logs a violation as a console error; the `securitypolicyviolation` event is kept as
 * well so the evidence names the directive and the blocked resource. Call before page.goto. */
export async function observe(page, origin) {
  const log = {console:[], errors:[], failed:[], requests:[], csp:[]};
  page.on('console', message => log.console.push({type:message.type(), text:message.text(), location:message.location()?.url}));
  page.on('pageerror', error => log.errors.push(String(error?.stack || error)));
  page.on('request', request => log.requests.push({method:request.method(), url:request.url()}));
  page.on('requestfailed', request => log.failed.push({url:request.url(), failure:request.failure()?.errorText}));
  page.on('response', response => { if (response.status() >= 400) log.failed.push({url:response.url(), status:response.status()}); });
  // A binding and an init script are added through the DevTools protocol, outside the page's CSP.
  await page.exposeFunction('__e2eReportCspViolation', violation => log.csp.push(violation));
  await page.addInitScript(() => document.addEventListener('securitypolicyviolation', event => window.__e2eReportCspViolation({
    directive:event.effectiveDirective, blocked:event.blockedURI, source:event.sourceFile, line:event.lineNumber, sample:event.sample, disposition:event.disposition,
  })));
  return {
    log,
    consoleErrors:() => log.console.filter(item => item.type === 'error'),
    cspViolations:() => log.csp,
    // Chromium reports a header it could not apply (an unknown Permissions-Policy feature, a
    // malformed policy) as a console warning, not an error.
    headerWarnings:() => log.console.filter(item => /Permissions-Policy|Content[- ]Security[- ]Policy|Cross-Origin-(?:Opener|Resource)-Policy|Referrer[- ]Policy|X-Frame-Options/i.test(item.text)),
    // No exception for /favicon.ico: index.html names an inline SVG icon, so the browser does not ask for one.
    failures:() => log.failed,
    foreignRequests:() => log.requests.filter(item => /^https?:/.test(item.url) && new URL(item.url).origin !== origin),
  };
}

let axeSource;
/** Runs axe-core on the whole current page and returns its violations and the checks it could
 * not decide ("incomplete", to be reviewed by hand), each with the CSS selectors of the nodes.
 * An undecided node also carries why axe could not decide (`reason`, its message key such as
 * "nonBmp"), where it is (`place`: topbar, dialog, file-tree or page) and whether it is inside an
 * aria-hidden element (`hidden`).
 * The script goes in through the DevTools protocol, so the page's CSP does not block it. */
export async function runAxe(page) {
  axeSource ??= await readFile(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  if (!(await page.evaluate(() => typeof window.axe === 'object'))) await page.evaluate(axeSource);
  return page.evaluate(async () => {
    const result = await window.axe.run(document, {resultTypes:['violations', 'incomplete']});
    const brief = rules => rules.map(rule => ({id:rule.id, impact:rule.impact, help:rule.help, nodes:rule.nodes.map(node => node.target.join(' '))}));
    const why = node => {
      const element = node.target.length === 1 ? document.querySelector(node.target[0]) : null;
      const place = element?.closest('.topbar') ? 'topbar' : element?.closest('dialog') ? 'dialog' : element?.closest('#file-tree') ? 'file-tree' : 'page';
      return {target:node.target.join(' '), reason:[...node.any, ...node.all, ...node.none].find(check => check.data?.messageKey)?.data.messageKey ?? null,
        place, hidden:Boolean(element?.closest('[aria-hidden="true"]'))};
    };
    return {version:window.axe.version, violations:brief(result.violations), incomplete:result.incomplete.map(rule => ({...brief([rule])[0], why:rule.nodes.map(why)}))};
  });
}

/** Saves a screenshot and the page log for a failed test under e2e/test-results/. */
export async function saveFailureEvidence(name, page, observer, error) {
  const base = path.join(resultsRoot, name.replace(/[^A-Za-z0-9가-힣._-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 120) || 'failure');
  await mkdir(resultsRoot, {recursive:true});
  const saved = [];
  try { await page.screenshot({path:base + '.png', fullPage:true, timeout:10000}); saved.push(base + '.png'); } catch (screenshotError) { saved.push('screenshot failed: ' + screenshotError.message); }
  const report = {test:name, url:(() => { try { return page.url(); } catch { return null; } })(), error:String(error?.stack || error), ...(observer?.log ?? {})};
  await writeFile(base + '.json', JSON.stringify(report, null, 2) + '\n');
  saved.push(base + '.json');
  return saved;
}
