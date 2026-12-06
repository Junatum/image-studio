// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
const read=p=>readFile(new URL('../'+p,import.meta.url),'utf8');
test('패키지와 화면 버전이 일치한다',async()=>{const pkg=JSON.parse(await read('package.json')),mk=await read('Makefile'),html=await read('dist/index.html');const v=mk.match(/^PKG_VERSION:=(.+)$/m)[1],r=mk.match(/^PKG_RELEASE:=(.+)$/m)[1];assert.equal(pkg.version,v);assert.match(r,/^[1-9]\d*$/);assert.match(html,/class="footer-links"[^>]*>[\s\S]*?<span>v[^<]+<\/span>/);assert.ok(html.includes(`<span>v${v}</span>`));assert.ok(!html.includes(`<span>v${v}-r${r}</span>`));assert.ok(html.includes('<span>by SmartSafeHub</span>'));const legal=await read('dist/legal.html'),bundle=await read('dist/editor.js');assert.ok(legal.includes(`v${pkg.version}`));assert.ok(bundle.includes(`v${v}`));assert.ok(!bundle.includes(`v${v}-r${r}`));for(const output of [html,legal,bundle])assert.doesNotMatch(output,/__APP_(?:DISPLAY_)?VERSION__/);assert.equal(pkg.engines.node,'>=24 <25');});
test('배포 파일은 승인된 브라우저 파일만 포함한다',async()=>{const policy=JSON.parse(await read('license-policy.json'));const files=(await readdir(new URL('../dist/',import.meta.url))).sort();assert.deepEqual(files,[...new Set([...policy.payloadFiles.map(p=>p.split('/')[0]),'sbom.spdx.json'])].sort());for(const name of files.filter(f=>f.endsWith('.js')&&f!=='editor.js')){const s=await read('dist/'+name);assert.doesNotMatch(s,/https?:\/\/|XMLHttpRequest|sendBeacon|WebSocket/);if(name!=='worker.js')assert.doesNotMatch(s,/\bfetch\s*\(/);}});
test('앱은 기존 웹 서버를 사용하며 새로운 CGI 또는 포트를 설치하지 않는다',async()=>{const mk=await read('Makefile'),html=await read('web/index.html');assert.match(mk,/PKGARCH:=all/);assert.match(mk,/\/www\/image-studio/);assert.doesNotMatch(mk,/cgi-bin|init\.d|firewall/);assert.match(html,/default-src 'none'/);assert.match(html,/connect-src 'self'/);assert.match(html,/worker-src 'self'/);});

test('통합 Preact UI는 기존 컨트롤 ID를 유지한다',async()=>{const base=await read('web/index.html'),preview=await read('frontend/main.tsx');for(const m of base.matchAll(/\bid="([^"]+)"/g))assert.ok(preview.includes(`id="${m[1]}"`),m[1]);assert.match(preview,/import \{ render \} from 'preact'/);assert.match(preview,/data-action="gaussian"/);assert.match(base,/gaussian/);assert.match(base,/src="editor.js"/);assert.doesNotMatch(preview,/AIBackgroundPanel/);assert.ok(!(await read('package.json')).includes('preview:')); });


test('macOS에서는 Homebrew LLVM과 LLD를 자동 선택한다',async()=>{
 const {resolveToolchain}=await import('../scripts/build.mjs');
 const {delimiter}=await import('node:path');
 for(const prefix of ['/opt/homebrew/opt','/usr/local/opt']) {
  const result=resolveToolchain({platform:'darwin',env:{PATH:'/usr/bin'},run:(_cmd,args)=>({status:0,stdout:`${prefix}/${args[1]}\n`}),exists:()=>true});
  assert.equal(result.clang,`${prefix}/llvm/bin/clang`);
  assert.equal(result.env.PATH,[`${prefix}/llvm/bin`,`${prefix}/lld/bin`,'/usr/bin'].join(delimiter));
 }
});
test('명시적 CLANG 설정은 우선하며 Linux에서는 Homebrew를 호출하지 않는다',async()=>{
 const {resolveToolchain}=await import('../scripts/build.mjs');
 const env={PATH:'/usr/bin',CLANG:'/custom/clang'};
 assert.deepEqual(resolveToolchain({platform:'linux',env,run:()=>assert.fail('unexpected brew')}),{clang:'/custom/clang',env});
 const result=resolveToolchain({platform:'darwin',env,run:(_cmd,args)=>({status:0,stdout:`/opt/homebrew/opt/${args[1]}`}),exists:()=>true});
 assert.equal(result.clang,env.CLANG);
});
test('Homebrew가 없으면 기존 PATH의 clang을 사용한다',async()=>{
 const {resolveToolchain}=await import('../scripts/build.mjs');
 const env={PATH:'/usr/bin'};
 assert.deepEqual(resolveToolchain({platform:'darwin',env,run:()=>({status:null,error:new Error('ENOENT')}),exists:()=>false}),{clang:'clang',env});
});

test('오프라인 배포물 및 서버에는 제거된 런타임이나 모델 중계가 없다',async()=>{
 const policy=JSON.parse(await read('license-policy.json')),sbom=JSON.parse(await read('dist/sbom.spdx.json'));
 assert.deepEqual(sbom.packages.map(p=>p.name),['smartsafehub-app-image-studio','uhttpd','preact']);
 assert.ok(policy.payloadFiles.every(p=>!/^(?:ort\/|ai-|opencv|enhance-)|\.onnx$/i.test(p)));
 const html=await read('dist/index.html'),bundle=await read('dist/editor.js');
 for(const s of [html,bundle,await read('dist/app.js')])assert.doesNotMatch(s,/ai-tools|ai-model|object-auto|upscale-run|opencv-worker|huggingface\.co/i);
 assert.match(html,/connect-src 'self';/);
 const {createStudioServer}=await import('../scripts/serve.mjs');const server=createStudioServer(new URL('../dist/',import.meta.url).pathname);
 await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));const origin='http://127.0.0.1:'+server.address().port;
 try{const response=await fetch(origin+'/');assert.equal(response.status,200);assert.match(response.headers.get('content-security-policy'),/connect-src 'self';/);for(const p of ['/ort/ort.min.mjs','/opencv.js','/ai-worker.js','/api/model','/model-relay'])assert.equal((await fetch(origin+p)).status,404);assert.equal((await fetch(origin+'/',{method:'POST'})).status,405);}finally{await new Promise(resolve=>server.close(resolve));}
});
