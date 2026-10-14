import {copyFile,lstat,mkdir,open,readdir,realpath,rename,rmdir,unlink,writeFile} from 'node:fs/promises';
import {constants} from 'node:fs';
import path from 'node:path';
import {randomUUID} from 'node:crypto';
import {fileURLToPath,pathToFileURL} from 'node:url';

const defaultRoot=fileURLToPath(new URL('../',import.meta.url));
const forbiddenDirectories=new Set(['node_modules','artifacts','runtime','server','dist','dist-static']);
const forbiddenFiles=/^(?:\.env(?:\..*)?|credentials?(?:\..*)?|secrets?(?:\..*)?|tokens?(?:\..*)?|_worker\.[cm]?js|project\.json|package(?:-lock)?\.json|pnpm-lock\.yaml|wrangler\..*)$/i;
const forbiddenExtensions=/\.(?:key|pem|p12|pfx|sqlite3?|db|log)$/i;

function contained(base,target) {
  const relative=path.relative(base,target);
  if(!relative||relative==='..'||relative.startsWith('..'+path.sep)||path.isAbsolute(relative))throw new Error('Static export path must remain strictly inside its declared directory.');
  return target;
}
async function entry(file) {
  try{return await lstat(file);}catch(error){if(error.code==='ENOENT')return null;throw error;}
}
async function directory(file) {
  const value=await entry(file);
  if(!value?.isDirectory()||value.isSymbolicLink()||await realpath(file)!==file)throw new Error('Static export directories must be real local directories without symbolic links: '+file);
}
async function safeTarget(output,relative) {
  await directory(output);
  const target=contained(output,path.resolve(output,relative));
  const parts=path.relative(output,target).split(path.sep);let current=output;
  for(const part of parts){current=path.join(current,part);const value=await entry(current);if(value?.isSymbolicLink())throw new Error('Static export refuses symbolic links in its output: '+current);}
  return target;
}
function publicName(relative,isDirectory) {
  const parts=relative.split(path.sep),name=parts.at(-1);
  if(parts.some(part=>part.startsWith('.')&&part!=='.nojekyll')||parts.some(part=>forbiddenDirectories.has(part.toLowerCase()))||forbiddenFiles.test(name)||forbiddenExtensions.test(name)||isDirectory&&name==='.nojekyll')throw new Error('Non-public or sensitive path found in public assets: '+relative);
}
async function inventory(base,{publicAssets=false}={}) {
  await directory(base);const files=new Map(),directories=[];
  async function visit(relative='') {
    const folder=relative?contained(base,path.join(base,relative)):base;
    for(const name of (await readdir(folder)).sort()) {
      const child=path.join(relative,name),file=contained(base,path.join(base,child)),value=await lstat(file);
      if(value.isSymbolicLink()||!value.isDirectory()&&!value.isFile())throw new Error('Static export accepts only regular files and directories: '+child);
      if(publicAssets)publicName(child,value.isDirectory());
      if(value.isDirectory()){directories.push(child);await visit(child);}else files.set(child,file);
    }
  }
  await visit();return {files,directories};
}

/** Export only the browser assets. Generated CLI source templates are public assets;
 * actual project configuration, credentials, server code and artifacts are outside public/.
 * The destination is fixed; callers cannot redirect cleanup to another folder.
 */
export async function exportStatic({projectRoot=defaultRoot}={}) {
  const root=await realpath(path.resolve(projectRoot)),source=contained(root,path.join(root,'public')),output=contained(root,path.join(root,'dist-static'));
  await directory(root);await directory(source);
  const lockPath=contained(root,path.join(root,'.dist-static-export.lock'));let lock;
  try{lock=await open(lockPath,'wx',0o600);}catch(error){if(error.code==='EEXIST')throw new Error('Another static export is active. Inspect .dist-static-export.lock if its process has ended.');throw error;}
  try{
    await lock.writeFile(JSON.stringify({pid:process.pid}));
    const desired=await inventory(source,{publicAssets:true});
    if(!desired.files.has('index.html'))throw new Error('Static export requires public/index.html.');
    if(!desired.files.has('.nojekyll'))desired.files.set('.nojekyll',null);
    const prior=await entry(output);
    if(prior)await directory(output);else await mkdir(output);
    const existing=await inventory(output);
    // Never recursively delete or move a computed directory. Every stale file
    // and empty directory is rechecked inside the fixed export before removal.
    for(const relative of existing.files.keys())if(!desired.files.has(relative))await unlink(await safeTarget(output,relative));
    for(const relative of existing.directories.sort((a,b)=>b.split(path.sep).length-a.split(path.sep).length))if(!desired.directories.includes(relative))await rmdir(await safeTarget(output,relative));
    for(const relative of desired.directories){const target=await safeTarget(output,relative);await mkdir(target,{recursive:true});await directory(target);}
    for(const [relative,original] of desired.files) {
      const target=await safeTarget(output,relative),temporary=await safeTarget(output,relative+'.'+randomUUID()+'.tmp');
      try{
        if(original){const value=await lstat(original);if(!value.isFile()||value.isSymbolicLink()||await realpath(original)!==original)throw new Error('A public asset changed during export: '+relative);await copyFile(original,temporary,constants.COPYFILE_EXCL);}
        else await writeFile(temporary,'',{flag:'wx'});
        await safeTarget(output,relative);await rename(temporary,target);
      }finally{await unlink(await safeTarget(output,path.relative(output,temporary))).catch(error=>{if(error.code!=='ENOENT')throw error;});}
    }
    return {outputDir:output,files:[...desired.files.keys()].map(file=>file.split(path.sep).join('/')).sort()};
  }finally{await lock.close();await unlink(lockPath);}
}

if(process.argv[1]&&pathToFileURL(path.resolve(process.argv[1])).href===import.meta.url) {
  if(process.argv.length!==2){console.error('Usage: node scripts/export-static.mjs');process.exitCode=1;}
  else try{const result=await exportStatic();console.log('Static export: '+result.files.length+' public files → '+result.outputDir);}
  catch(error){console.error('Static export failed: '+error.message);process.exitCode=1;}
}
