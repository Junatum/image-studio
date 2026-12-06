// SPDX-License-Identifier: GPL-3.0-or-later
import {cpSync,mkdirSync,rmSync,readFileSync,writeFileSync,existsSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {join,resolve,delimiter} from 'node:path';
import {checkLicense,writeLicenseArtifacts} from './license.mjs';
import {integrateFrontend,renderAppVersion} from './frontend.mjs';
// Keep explicit compiler overrides; otherwise prefer Homebrew LLVM on macOS.
export function resolveToolchain({platform=process.platform,env=process.env,run=spawnSync,exists=existsSync}={}) {
 const result={...env};
 let clang=env.CLANG||'clang';
 if(platform==='darwin') {
  const prefix=name=>{
   const probe=run('brew',['--prefix',name],{encoding:'utf8',timeout:5000,env});
   return probe.status===0 && typeof probe.stdout==='string' ? probe.stdout.trim() : '';
  };
  const llvm=prefix('llvm'),lld=prefix('lld');
  const bins=[];
  if(llvm && exists(join(llvm,'bin','clang'))) {
   bins.push(join(llvm,'bin'));
   if(!env.CLANG)clang=join(llvm,'bin','clang');
  }
  if(lld && exists(join(lld,'bin','wasm-ld')))bins.push(join(lld,'bin'));
  if(bins.length)result.PATH=[...bins,env.PATH].filter(Boolean).join(delimiter);
 }
 return {clang,env:result};
}

export function build(root=fileURLToPath(new URL('..',import.meta.url)), frontend=integrateFrontend) {
const dist=join(root,'dist');
rmSync(dist,{recursive:true,force:true});
const {pkg}=checkLicense(root);
mkdirSync(dist);cpSync(join(root,'web'),dist,{recursive:true});
const toolchain=resolveToolchain();
const r=spawnSync(toolchain.clang,['--target=wasm32','-std=c11','-O3','-Wall','-Wextra','-Werror','-ffreestanding','-fno-builtin','-nostdlib','-Wl,--no-entry','-Wl,--export-memory','-Wl,--export=__heap_base','-Wl,--export=crop','-Wl,--export=transform','-Wl,--export=resize','-Wl,--export=resize_quality','-Wl,--export=adjust','-Wl,--export=remove_background','-Wl,--export=brush','-Wl,--export=pixelate','-Wl,--export=filter','-Wl,--export=advanced_filter','-Wl,--export=flatten','-Wl,--max-memory=268435456','-Wl,--strip-all',join(root,'src/engine.c'),'-o',join(dist,'engine.wasm')],{stdio:'inherit',env:toolchain.env});if(r.error||r.status!==0){rmSync(dist,{recursive:true,force:true});if(process.platform==='darwin')console.error('WASM requires Homebrew LLVM and LLD: brew install llvm lld; unset CLANG (or set CLANG to the Homebrew clang).');throw r.error||new Error(`WASM compile failed (${toolchain.clang})`);}
try {
 for (const name of ['index.html','legal.html']) {
  const html=join(dist,name);writeFileSync(html,renderAppVersion(readFileSync(html,'utf8'),pkg.version));
 }
 frontend(root,dist);
 writeLicenseArtifacts(root,dist);
} catch(error) {rmSync(dist,{recursive:true,force:true});throw error;}
console.log('Built Image Studio '+pkg.version);
}

if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url))build();
