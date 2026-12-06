// SPDX-License-Identifier: GPL-3.0-or-later
import assert from 'node:assert/strict';
import {cpSync,mkdirSync,readFileSync,writeFileSync,rmSync,readdirSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {join} from 'node:path';
import {createHash} from 'node:crypto';

// Runtime archives are independently pinned, not just version ranges.
export const frontendRuntime=Object.freeze({
 preact:{version:'11.3.0',license:'MIT',integrity:'sha512-wVrk8JgYg6prRFvdGssPI+ZDFNKc5sAlihtovQ/9ZiLYgqctQMGCzlXuPUeYuAO7WwjTPLhvsrD+xMrHZqdKfg=='}
});
const allowed=new Set(['MIT','ISC','BSD-2-Clause','BSD-3-Clause','Apache-2.0','0BSD','Zlib','MIT OR Apache-2.0','Apache-2.0 OR MIT']);
// MPL is approved only for the reviewed Vite 8 host-side Lightning CSS packages.
const lightningCssBuildPaths=new Set([
 'node_modules/lightningcss',
 'node_modules/lightningcss-android-arm64',
 'node_modules/lightningcss-darwin-arm64',
 'node_modules/lightningcss-darwin-x64',
 'node_modules/lightningcss-freebsd-x64',
 'node_modules/lightningcss-linux-arm-gnueabihf',
 'node_modules/lightningcss-linux-arm64-gnu',
 'node_modules/lightningcss-linux-arm64-musl',
 'node_modules/lightningcss-linux-x64-gnu',
 'node_modules/lightningcss-linux-x64-musl',
 'node_modules/lightningcss-win32-arm64-msvc',
 'node_modules/lightningcss-win32-x64-msvc',
]);
const reviewedLightningCss=(path,entry)=>entry.dev===true && entry.license==='MPL-2.0' && entry.version==='1.33.0' && lightningCssBuildPaths.has(path);
const frontendSourceFiles=['main.tsx','package.json','package-lock.json','tsconfig.json','vite.config.mjs'];
const json=p=>JSON.parse(readFileSync(p,'utf8'));
const sha=b=>createHash('sha256').update(b).digest('hex');
// Both the loading HTML and Preact UI use the same version formatting.
export function renderAppVersion(source,version){
 assert.match(version,/^\d+\.\d+\.\d+$/);
 return source.replaceAll('__APP_VERSION__',version).replaceAll('__APP_DISPLAY_VERSION__',version);
}
export function validateFrontendLock(lock,manifest){
 assert.equal(lock.lockfileVersion,3,'Frontend requires npm lockfile v3');
 assert.equal(lock.packages?.['']?.name,manifest.name);
 assert.deepEqual(lock.packages[''].dependencies,manifest.dependencies);
 assert.deepEqual(lock.packages[''].devDependencies,manifest.devDependencies);
 assert.equal(lock.packages[''].license,manifest.license);
 for(const [path,entry] of Object.entries(lock.packages)){
  if(!path)continue;
  assert.match(path,/^node_modules\/(?:@[-\w.]+\/)?[-\w.]+(?:\/node_modules\/(?:@[-\w.]+\/)?[-\w.]+)*$/,'Invalid frontend dependency path');
  assert(!entry.link && !entry.inBundle,'Unexpected frontend dependency link or bundle');
  const url=new URL(entry.resolved);assert.equal(url.origin,'https://registry.npmjs.org','Unapproved frontend registry');
  assert(!url.username&&!url.password&&!url.search&&!url.hash&&url.pathname.endsWith('.tgz'),'Invalid frontend archive URL');
  assert.match(entry.integrity,/^sha512-[A-Za-z0-9+/]{86}==$/,'Missing frontend SHA-512 integrity');
  assert(allowed.has(entry.license)||reviewedLightningCss(path,entry),`Unreviewed frontend dependency license: ${path} (${entry.license})`);
  // Only the approved runtime package may be a non-dev dependency. Its
  // bundled notice is preserved; new runtime dependencies require review.
  if(entry.dev!==true)assert(Object.hasOwn(frontendRuntime,path.slice('node_modules/'.length)),`Unreviewed browser dependency: ${path}`);
 }
 for(const [name,version] of Object.entries({...manifest.dependencies,...manifest.devDependencies}))assert.equal(lock.packages['node_modules/'+name]?.version,version,`Unexpected frontend version: ${name}`);
 for(const [name,pin] of Object.entries(frontendRuntime)){
  const entry=lock.packages['node_modules/'+name];
  for(const key of ['version','license','integrity'])assert.equal(entry[key],pin[key],`Unexpected ${name} ${key}`);
 }
 return lock;
}
const npm=(cwd,args)=>execFileSync('npm',[...args,'--registry=https://registry.npmjs.org','--ignore-scripts','--no-audit','--no-fund','--fetch-retries=1','--fetch-timeout=60000'],{cwd,stdio:'inherit',timeout:240000});
const run=(cwd,args)=>execFileSync(process.execPath,args,{cwd,stdio:'inherit',timeout:180000});
export function integrateFrontend(root,dist,{install=npm,compile=run}={}){
 // The root remains a dependency-free package. Installation and compiler
 // output are isolated from the authored source inventory and APK payload.
 const stage=join(root,'.preview','frontend'),source=join(stage,'frontend');
 mkdirSync(stage,{recursive:true});
 const manifestPath=join(root,'frontend/package.json'),manifest=json(manifestPath),lockPath=join(stage,'package-lock.json');
 const old=join(stage,'package.json');
 cpSync(manifestPath,old);
 cpSync(join(root,'frontend/package-lock.json'),lockPath);
 const lock=validateFrontendLock(json(lockPath),manifest);
 install(stage,['ci']); // npm verifies archive integrity from the validated lock.
 assert.deepEqual(json(lockPath),lock,'Frontend lock changed during npm ci');
 rmSync(source,{recursive:true,force:true});mkdirSync(source,{recursive:true});
 for(const file of frontendSourceFiles)cpSync(join(root,'frontend',file),join(source,file));
 const pkg=json(join(root,'package.json')),main=join(source,'main.tsx');
 writeFileSync(main,renderAppVersion(readFileSync(main,'utf8'),pkg.version));
 compile(source,[join(stage,'node_modules/typescript/bin/tsc'),'-p','tsconfig.json']);
 compile(source,[join(stage,'node_modules/vite/bin/vite.js'),'build']);
 const bundle=join(stage,'bundle');assert.deepEqual(readdirSync(bundle),['editor.js'],'Unexpected Vite output');
 cpSync(join(bundle,'editor.js'),join(dist,'editor.js'));
 mkdirSync(join(dist,'LICENSES'),{recursive:true});
 for(const [name,pin] of Object.entries(frontendRuntime)){
  const dir=join(stage,'node_modules',name),actual=json(join(dir,'package.json'));
  assert.equal(actual.name,name);assert.equal(actual.version,pin.version);assert.equal(actual.license,pin.license);
  const license=readFileSync(join(dir,'LICENSE'),'utf8');
  assert(license.length>100 && (pin.license==='MIT'?license.includes('Permission is hereby granted'):license.includes('Apache License')),`Invalid ${name} license`);
  const label='preact';
  writeFileSync(join(dist,'LICENSES',label+'.txt'),license);
  // These exact archive inventories have no standalone NOTICE.
  // Reject unexpected notice paths rather than omit them from the payload.
  for(const file of readdirSync(dir))if(/^notice(?:\.|$)/i.test(file))throw Error(`New ${name} NOTICE requires inventory review: ${file}`);
 }
 cpSync(lockPath,join(dist,'frontend-lock.json'));
 writeFileSync(join(dist,'frontend-provenance.json'),JSON.stringify({runtime:frontendRuntime,lockSha256:sha(readFileSync(lockPath)),bundleSha256:sha(readFileSync(join(dist,'editor.js'))),status:'Pinned Preact runtime and build dependency lock; retain reviewed archive and license.'},null,2)+'\n');
}
