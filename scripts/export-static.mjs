// `npm run build`: publishes web/ as it is (dist/) and writes dist/_headers. What web/ may hold is fixed file by
// file in tests/stage1-boundary.test.mjs, which runs before the build on Cloudflare (npm test && npm run build).
import {cp,rm,writeFile} from 'node:fs/promises';
import {siteHeadersFile} from './site-headers.mjs';

const dist=new URL('../dist',import.meta.url);
await rm(dist,{recursive:true,force:true});
await cp(new URL('../web',import.meta.url),dist,{recursive:true});
// 'wx' fails when web/ holds a _headers of its own: the rules come from site-headers.mjs only.
await writeFile(new URL('../dist/_headers',import.meta.url),siteHeadersFile(),{flag:'wx'});
