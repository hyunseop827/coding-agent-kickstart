import {cp, mkdir, mkdtemp, readFile, writeFile} from 'node:fs/promises';
import {createRequire} from 'node:module';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {exportStatic} from './export-static.mjs';

// Reuse the existing portable server and database for a shorter Pages hostname.
// Each build gets a fresh ignored directory; secrets never enter the asset tree.
const root = fileURLToPath(new URL('../', import.meta.url));
const personal = JSON.parse(await readFile(path.join(root, '.portable/wrangler.personal.jsonc'), 'utf8'));
if (personal.name !== 'workflow-studio-personal' || !personal.account_id || !personal.d1_databases?.[0]?.database_id) {
  throw new Error('The existing personal Worker configuration is required.');
}
const assets = await exportStatic({projectRoot:root});
await mkdir(path.join(root, '.portable'), {recursive:true});
const staging = await mkdtemp(path.join(root, '.portable/pages-build-'));
const output = path.join(staging, 'dist');
await cp(assets.outputDir, output, {recursive:true, errorOnExist:true, force:false});
const requireWrangler = createRequire(import.meta.resolve('wrangler/package.json'));
const {build} = requireWrangler('esbuild');
await build({entryPoints:[path.join(root, 'portable-worker.mjs')], outfile:path.join(output, '_worker.js'), bundle:true, format:'esm', platform:'browser', target:'es2022', sourcemap:false, logLevel:'silent'});
await writeFile(path.join(output, '_routes.json'), JSON.stringify({version:1, include:['/api/*','/mcp'], exclude:[]}, null, 2));
await writeFile(path.join(staging, 'wrangler.json'), JSON.stringify({
  name:personal.name,
  pages_build_output_dir:'./dist',
  compatibility_date:personal.compatibility_date,
  d1_databases:personal.d1_databases.map(({binding,database_name,database_id})=>({binding,database_name,database_id})),
}, null, 2));
// Keep Pages config discovery inside this build instead of inheriting the
// framework deployment redirect from the parent checkout.
await mkdir(path.join(staging, '.wrangler/deploy'), {recursive:true});
await writeFile(path.join(staging, '.wrangler/deploy/config.json'), JSON.stringify({configPath:'../../wrangler.json'}));
console.log(JSON.stringify({staging, output, accountId:personal.account_id, project:personal.name, assets:assets.files.length, usesExistingDatabase:true}));
