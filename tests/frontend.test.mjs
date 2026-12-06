// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync,writeFileSync,cpSync,mkdirSync,mkdtempSync,rmSync,existsSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createHash} from 'node:crypto';
import {verifyBrowserModules} from '../frontend/vite.config.mjs';
import {validateFrontendLock,frontendRuntime,integrateFrontend,renderAppVersion} from '../scripts/frontend.mjs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url));
const manifest=JSON.parse(read('frontend/package.json'));
function fixture(){
 const packages={'':{name:manifest.name,license:manifest.license,dependencies:manifest.dependencies,devDependencies:manifest.devDependencies}};
 for(const [name,pin] of Object.entries(frontendRuntime))packages['node_modules/'+name]={...pin,resolved:`https://registry.npmjs.org/${name}/-/${name.split('/').at(-1)}-${pin.version}.tgz`};
 for(const [name,version] of Object.entries(manifest.devDependencies))packages['node_modules/'+name]={version,dev:true,license:'MIT',resolved:`https://registry.npmjs.org/${name}/-/${name}-${version}.tgz`,integrity:'sha512-'+Buffer.alloc(64).toString('base64')};
 return {lockfileVersion:3,packages};
}
test('프론트엔드 잠금 파일은 고정된 런타임을 검증한다',()=>assert.doesNotThrow(()=>validateFrontendLock(fixture(),manifest)));
test('런타임 무결성 및 라이선스 변경을 차단한다',()=>{
 for(const field of ['version','license','integrity']){const lock=fixture();lock.packages['node_modules/preact'][field]='invalid';assert.throws(()=>validateFrontendLock(lock,manifest));}
});
test('새 런타임 의존성과 외부 레지스트리 및 링크를 차단한다',()=>{
 for(const mutate of [l=>{l.packages['node_modules/new']={...l.packages['node_modules/preact']};},l=>{l.packages['node_modules/preact'].resolved='https://example.com/test.tgz';},l=>{l.packages['node_modules/preact'].link=true;},l=>{l.packages['node_modules/vite'].license='GPL-2.0-only';}]){const lock=fixture();mutate(lock);assert.throws(()=>validateFrontendLock(lock,manifest));}
});
test('통합 UI는 자체 고급 필터를 동일한 컨트롤러에 연결한다',()=>{
 const source=read('frontend/main.tsx').toString(),app=read('web/app.js').toString();
 for(const name of ['gaussian','edges','threshold']){assert.ok(source.includes(`data-action="${name}"`));assert.ok(app.includes(`'${name}'`));}
 assert.match(source,/import\(\/\* @vite-ignore \*\/ controller\)/);assert.match(source,/const controller = '\.\/app\.js'/);
});
test('빌드 결과에 프론트엔드 출처와 실제 파일 해시가 포함된다',()=>{
 const lock=JSON.parse(read('dist/frontend-lock.json'));validateFrontendLock(lock,manifest);
 const provenance=JSON.parse(read('dist/frontend-provenance.json'));assert.deepEqual(provenance.runtime,frontendRuntime);
 for(const [key,path] of Object.entries({lockSha256:'frontend-lock.json',bundleSha256:'editor.js'}))assert.equal(provenance[key],createHash('sha256').update(read('dist/'+path)).digest('hex'));
 const sbom=JSON.parse(read('dist/sbom.spdx.json'));for(const name of Object.keys(frontendRuntime))assert.ok(sbom.packages.some(p=>p.name===name));
});

test('통합 빌드는 타입 검사와 Vite 실행 후 고지 및 잠금 파일을 복사한다',()=>{
 const dir=mkdtempSync(join(tmpdir(),'studio-frontend-'));
 try{
  const root=fileURLToPath(new URL('../',import.meta.url)),dist=join(dir,'dist');
  mkdirSync(join(dir,'frontend'));for(const file of ['main.tsx','package.json','package-lock.json','tsconfig.json','vite.config.mjs'])cpSync(join(root,'frontend',file),join(dir,'frontend',file));
  mkdirSync(join(dir,'frontend/node_modules/local-cache'),{recursive:true});writeFileSync(join(dir,'frontend/node_modules/local-cache/marker'),'not source');writeFileSync(join(dir,'package.json'),JSON.stringify({...JSON.parse(read('package.json')),version:'2.3.4'}));mkdirSync(dist);
  const calls=[];
  integrateFrontend(dir,dist,{install(stage,args){
   calls.push(args[0]);
   for(const [name,pin] of Object.entries(frontendRuntime)){
    const target=join(stage,'node_modules',name);mkdirSync(join(target,'dist'),{recursive:true});
    writeFileSync(join(target,'package.json'),JSON.stringify({name,...pin}));
    writeFileSync(join(target,'LICENSE'),(pin.license==='MIT'?'Permission is hereby granted':'Apache License')+' test notice '.repeat(20));
   }
  },compile(source,args){
   assert.ok(!existsSync(join(source,'node_modules')),'Local frontend cache must not be copied');
   if(args[0].endsWith('/tsc')){calls.push('tsc');const main=readFileSync(join(source,'main.tsx'),'utf8');assert.doesNotMatch(main,/__APP_(?:DISPLAY_)?VERSION__/);assert.ok(main.includes('<span>v2.3.4</span>'));assert.ok(!main.includes('v2.3.4-r99'));assert.ok(main.includes('<span>by SmartSafeHub</span>'));}
   else {calls.push('vite');mkdirSync(join(source,'../bundle'));writeFileSync(join(source,'../bundle/editor.js'),'test bundle');}
  }});
  assert.deepEqual(calls,['ci','tsc','vite']);
  for(const path of ['editor.js','LICENSES/preact.txt','frontend-lock.json','frontend-provenance.json'])assert.ok(existsSync(join(dist,path)),path);
  assert.ok(!existsSync(join(dist,'node_modules')));
 }finally{rmSync(dir,{recursive:true,force:true});}
});

test('내보내기 파일명 최대 길이는 Preact 숫자 속성으로 전달한다',()=>{
 const source=read('frontend/main.tsx').toString();
 const input=source.match(/<input\b[^>]*\bid="export-name"[^>]*\/>/);
 assert.ok(input,'Missing export filename input');
 assert.match(input[0],/\bmaxLength=\{120\}/,'Preact maxLength requires a numeric expression');
});

test('드롭 안내와 메뉴 아이콘은 통합 UI 및 HTML 원본에서 일관된다',()=>{
 const source=read('frontend/main.tsx').toString(),html=read('web/index.html').toString(),css=read('web/style.css').toString();
 const tools=['geometry','adjust','background','effects','layers','batch','enhance','project','optimize','draw'];
 const shapes=[];
 for(const name of tools){
  const icon=source.match(new RegExp(`<button data-tool="${name}"[^>]*>(<svg[^>]*>[\\s\\S]*?</svg>)`));
  assert.ok(icon,name);assert.match(icon[1],/className="tool-icon"/);assert.match(icon[1],/aria-hidden="true"/);shapes.push(icon[1]);
  const colors=[...css.matchAll(new RegExp(`\\[data-tool="${name}"\\]\\{--tool-color:(#[0-9a-f]{6})\\}`,'g'))];
  assert.equal(colors.length,2,name);assert.notEqual(colors[0][1],colors[1][1]);
  if(tools.indexOf(name)<4||name==='optimize'||name==='draw')assert.match(html,new RegExp(`<button data-tool="${name}"[^>]*><svg class="tool-icon"`));
 }
 assert.equal(new Set(shapes).size,tools.length);
 for(const ui of [source,html]){
  assert.match(ui,/drop-card/);assert.match(ui,/이미지를 여기에 끌어다 놓으세요/);assert.match(ui,/이미지를 놓아 편집을 시작하세요/);
  assert.match(ui,/<button id="empty-open">/);assert.match(ui,/드래그 앤 드롭으로 바로 편집을 시작하세요/);
 }
 assert.match(css,/\.workspace\.dragging \.drop-active\{display:inline/);
 assert.match(css,/\.workspace\.dragging \.drop-idle\{display:none/);
});

test('실행 취소·다시 실행 및 회전 버튼은 방향별 SVG와 접근 가능한 이름을 유지한다',()=>{
 const source=read('frontend/main.tsx').toString(),html=read('web/index.html').toString(),css=read('web/style.css').toString();
 const controls=[['id="undo"','실행 취소'],['id="redo"','다시 실행'],['data-action="rotate-left"','왼쪽 90°'],['data-action="rotate-right"','오른쪽 90°']];
 const shapes=[];
 for(const ui of [source,html]){
  const current=[];
  for(const [selector,label] of controls){
   const button=ui.match(new RegExp(`<button ${selector}[^>]*>([\\s\\S]*?)</button>`));assert.ok(button,selector);
   const svg=button[1].match(/<svg\b[^>]*>([\s\S]*?)<\/svg>/);assert.ok(svg,selector);
   assert.match(button[0],/class(?:Name)?="icon-action"/);
   assert.match(svg[0],/class(?:Name)?="action-icon"/);assert.match(svg[0],/stroke="currentColor"/);
   assert.match(svg[0],/aria-hidden="true"/);assert.match(svg[0],/focusable="false"/);
   assert.ok(button[1].includes(`<span>${label}</span>`));assert.doesNotMatch(button[1],/[↶↷]/);
   if(selector.startsWith('id=')){assert.ok(button[0].includes(`aria-label="${label}"`));assert.match(button[0],/ disabled>/);assert.doesNotMatch(svg[1],/<rect/);}
   else assert.match(svg[1],/<rect/);
   current.push(svg[1]);
  }
  assert.equal(new Set(current).size,4);shapes.push(current);
 }
 assert.deepEqual(shapes[0],shapes[1]);
 assert.match(css,/button\.icon-action\{display:inline-flex;align-items:center;justify-content:center/);
 assert.match(css,/\.action-icon\{width:18px;height:18px;flex:none\}/);
});

test('브랜드 문구와 표시 버전은 두 화면 원본에 적용하고 라이선스는 전체 버전을 유지한다',()=>{
 for(const name of ['web/index.html','frontend/main.tsx']){
  const ui=read(name).toString();
  assert.ok(ui.includes('<h1>Image Studio</h1><span>by SmartSafeHub</span>'));
  assert.ok(ui.includes('<span>v__APP_DISPLAY_VERSION__</span>'));
  assert.ok(!ui.includes('<span>v__APP_VERSION__</span>'));
 }
 assert.match(read('web/legal.html').toString(),/v__APP_VERSION__/);
});

// Verify release metadata and actual source template expansion without a build.
test('출시 버전은 패키지와 문서, 두 화면 원본 및 라이선스에 일관되게 반영된다',()=>{
 const {version}=JSON.parse(read('package.json'));
 const display=version;
 const make=read('Makefile').toString();
 assert.equal(version,make.match(/^PKG_VERSION:=(.+)$/m)[1]);assert.match(make,/^PKG_RELEASE:=[1-9]\d*$/m);
 assert.equal(read('CHANGELOG.md').toString().match(/^## (.+)$/m)[1],version);
 assert.ok(read('QA.md').toString().startsWith(`# Image Studio ${version} QA`));
 const readme=read('README.md').toString();
 assert.ok(readme.includes(`- 앱 표시 버전: \`${display}\``));
 assert.ok(readme.includes(`- OpenWrt 패키지 버전: \`${version}\``));
 for(const path of ['web/index.html','frontend/main.tsx']){
  const ui=renderAppVersion(read(path).toString(),version);
  assert.ok(ui.includes(`<span>v${display}</span>`),path);
  assert.doesNotMatch(ui,/<span>v\d+\.\d+\.\d+-r\d+<\/span>/);
  assert.doesNotMatch(ui,/__APP_(?:DISPLAY_)?VERSION__/);
 }
 const legal=renderAppVersion(read('web/legal.html').toString(),version);
 assert.ok(legal.includes(`SmartSafeHub 공식 앱 · v${version}`));
 assert.doesNotMatch(legal,/__APP_(?:DISPLAY_)?VERSION__/);
 assert.equal(renderAppVersion('__APP_VERSION__','1.0.0'),'1.0.0');assert.throws(()=>renderAppVersion('__APP_VERSION__','1.0.0-r4'));
});

test('이미지 작업 영역과 상태 표시줄은 서로 독립적인 형제 요소이다',()=>{
 for(const file of ['frontend/main.tsx','web/index.html']){
  const ui=read(file).toString();
  assert.match(ui,/<div class(?:Name)?="workspace-column"><section class(?:Name)?="workspace"[\s\S]*?<\/section><div class(?:Name)?="workspace-footer" role="group"/);
 }
 const app=read('web/app.js').toString();
 assert.match(app,/const ws=document.querySelector\('\.workspace'\)/);
 assert.match(app,/workspaceFooter.addEventListener/);
});


test('용량 최적화는 독립 메뉴로 표시되고 일괄 처리 옵션도 유지한다',()=>{
 const source=read('frontend/main.tsx').toString(),html=read('web/index.html').toString();
 for(const ui of [source,html]){
  assert.match(ui,/<nav[^>]*>[\s\S]*?<button data-tool="optimize"/);
  assert.match(ui,/<section data-panel="optimize" hidden>[\s\S]*?id="opt-file"[\s\S]*?id="opt-run"/);
  assert.match(ui,/<form id="export-form">[\s\S]*?id="export-strip-metadata" type="checkbox" (?:defaultChecked|checked)/);
 }
 assert.match(source,/<select id="batch-mode">[\s\S]*?value="smart"[\s\S]*?value="lossless"[\s\S]*?value="metadata"/);
 const app=read('web/app.js').toString();
 assert.match(app,/stripExportMetadata\(encoded.blob,mime,removeMetadata\)/);
 const handler=app.slice(app.indexOf("$('opt-run').onclick="),app.indexOf("$('batch-mode').onchange="));
 assert.match(handler,/optimizeFile\(file,mode/);assert.match(handler,/downloadBlob\(result.blob,name\)/);
 assert.doesNotMatch(handler,/history\.|discardPreview\(|zipFiles\(/);
});

// The exact supplied lock includes host-only MPL native packages on all platforms.
test('Vite 8 Lightning CSS는 검토된 빌드 전용 패키지만 허용한다',()=>{
 const lock=JSON.parse(read('frontend/package-lock.json'));
 const mpl=Object.entries(lock.packages).filter(([,entry])=>entry.license==='MPL-2.0');
 assert.equal(mpl.length,12);assert.ok(mpl.every(([,entry])=>entry.dev===true&&entry.version==='1.33.0'));
 assert.doesNotThrow(()=>validateFrontendLock(lock,manifest));
 for(const [path] of mpl){
  for(const change of [{dev:false},{dev:'true'},{version:'1.34.0'}]){
   const changed=structuredClone(lock);Object.assign(changed.packages[path],change);assert.throws(()=>validateFrontendLock(changed,manifest),/Unreviewed frontend dependency license/);
  }
 }
 const extra=structuredClone(lock);extra.packages['node_modules/lightningcss-unreviewed']={...lock.packages['node_modules/lightningcss']};
 assert.throws(()=>validateFrontendLock(extra,manifest),/Unreviewed frontend dependency license/);
});
test('브라우저 번들에서 빌드 도구 및 검토하지 않은 npm 모듈을 차단한다',()=>{
 const bundle=(...paths)=>({editor:{type:'chunk',modules:Object.fromEntries(paths.map(path=>[path,{}]))}});
 assert.doesNotThrow(()=>verifyBrowserModules(bundle('/stage/frontend/main.tsx','/stage/node_modules/preact/dist/preact.mjs','/stage/node_modules/preact/jsx-runtime/dist/jsxRuntime.mjs')));
 for(const path of ['/stage/node_modules/lightningcss/node/index.mjs','/stage/node_modules/lightningcss-darwin-arm64/lightningcss.node','/stage/node_modules/vite/dist/node/index.js','/stage/node_modules/preact/node_modules/unknown/index.js'])assert.throws(()=>verifyBrowserModules(bundle(path)),/Unreviewed bundled browser dependency/);
});


test('파일 도구는 중앙 작업 영역과 편집 캔버스를 분리하고 동일한 선택 경로를 사용한다',()=>{
 const ui=read('frontend/main.tsx').toString(),app=read('web/app.js').toString();
 assert.match(ui,/<FileWorkspace kind="opt" \/><FileWorkspace kind="batch" \/><\/section>/);
 assert.match(ui,/className="file-cards" role="list"/);
 assert.match(app,/view=workspaceView\(kind,has,kind\?fileViews\[kind\]\.length:0\)/);
 assert.match(app,/\$\('empty'\)\.hidden=view!=='empty';area.hidden=view!=='canvas'/);
 assert.match(app,/\$\(k\+'-workspace'\)\.hidden=k!==view/);
 assert.equal((ui.match(/className="drop-card"/g)||[]).length,1);
 assert.doesNotMatch(ui,/file-empty|choose-empty/);
 assert.match(app,/error.hidden=false;status\(e.message,true\)/);
 assert.match(app,/if\(kind\)selectWorkspaceFiles\(kind,e.dataTransfer\?\.files\);else load/);
 assert.match(app,/selectWorkspaceFiles\(kind,input.files\)/);
 assert.match(app,/fileViews\[kind\]\.includes\(item\)/);
 assert.match(app,/name.textContent=file.name/);
 assert.match(app,/thumbnailRunning\|\|busy/);
 assert.doesNotMatch(app.slice(app.indexOf('function selectWorkspaceFiles'),app.indexOf('function cardResult')),/history\.(reset|commit)|\.innerHTML/);
});


test('편집 도구 순서와 프로젝트 앞 구분선을 유지한다',()=>{
 const order=['geometry','adjust','background','draw','effects','layers','enhance','optimize','batch','project'];
 const source=read('frontend/main.tsx').toString(),html=read('web/index.html').toString(),css=read('web/style.css').toString();
 const nav=ui=>ui.match(/<nav[^>]*>([\s\S]*?)<\/nav>/)[1];
 const names=ui=>Array.from(nav(ui).matchAll(/<button data-tool="([^"]+)"/g),m=>m[1]);
 assert.deepEqual(names(source),order);
 assert.deepEqual(names(html),order.filter(name=>names(html).includes(name)));
 assert.match(nav(source),/<button data-tool="batch"[^>]*>[\s\S]*?<\/button><span className="tool-divider" aria-hidden="true" \/><button data-tool="project"/);
 assert.match(css,/\.tools \.tool-divider\{[^}]*height:1px/);
 assert.match(css,/@media\(max-width:900px\)\{\.tools \.tool-divider\{[^}]*width:1px/);
});

test('절감 결과는 오른쪽 설정 영역에만 표시한다',()=>{
 for(const file of ['frontend/main.tsx','web/index.html']){
  const ui=read(file).toString();
  for(const id of ['opt-result-percent','opt-result-saved','opt-result-bar','opt-result-original','opt-result-size','opt-result-detail'])assert.ok(ui.includes(`id="${id}"`),id);
  assert.match(ui,/<div id="opt-result"[^>]*role="status"[^>]*hidden>/);
 }
 const app=read('web/app.js').toString(),css=read('web/style.css').toString();
 assert.match(app,/optimizationSavings\(file.size,result.blob.size\)/);
 assert.match(app,/showOptimizationSavings\(savings,result.exact\)/);
 const render=app.slice(app.indexOf('function showOptimizationSavings('),app.indexOf('// Standalone optimization'));
 assert.match(render,/panel.hidden=false/);
 assert.doesNotMatch(render,/cloneNode|item\.result|cardResult/);
 assert.doesNotMatch(css,/\.file-card-result\.savings-result/);
 assert.match(css,/\.savings-percent\{[^}]*font-size:clamp/);
 assert.match(css,/\.savings-result\[data-reduced=true\] \.savings-percent/);
});


test('용량 최적화 아이콘은 동일한 선형 압축 모양과 접근성 속성을 유지한다',()=>{
 const path='M4 10h16M4 14h16M12 2v5m-3-3 3 3 3-3M12 22v-5m-3 3 3-3 3 3';
 for(const file of ['frontend/main.tsx','web/index.html']){
  const icon=read(file).toString().match(/<button data-tool="optimize"[^>]*>(<svg[^>]*>[\s\S]*?<\/svg>)/);
  assert.ok(icon,file);
  assert.match(icon[1],/viewBox="0 0 24 24"/);
  assert.match(icon[1],/fill="none" stroke="currentColor"/);
  assert.match(icon[1],/stroke(?:Width|-width)="1\.8"/);
  assert.match(icon[1],/stroke(?:Linecap|-linecap)="round"/);
  assert.match(icon[1],/stroke(?:Linejoin|-linejoin)="round"/);
  assert.match(icon[1],/aria-hidden="true" focusable="false"/);
  assert.equal(icon[1].match(/<path d="([^"]+)"/)[1],path);
  assert.doesNotMatch(icon[1],/M4 4h5v5/);
 }
});

test('새 앱 아이콘은 로컬 SVG를 공유하며 외부 리소스 없이 표시된다',()=>{
 const icon=read('web/icon.svg').toString();
 assert.match(icon,/SPDX-License-Identifier: GPL-3\.0-or-later/);
 assert.match(icon,/<svg\b[^>]*viewBox="0 0 64 64"/);
 assert.match(icon,/<linearGradient id="tile"/);
 assert.match(icon,/rotate\(-48\)/);
 assert.doesNotMatch(icon,/<(?:image|script|foreignObject)\b|\b(?:href|src)\s*=/i);
 for(const path of ['frontend/main.tsx','web/index.html'])assert.match(read(path).toString(),/<img src="icon\.svg"/);
 assert.match(read('web/index.html').toString(),/<link rel="icon" href="icon\.svg"/);
});
test('루트 npm 이름만 정리하고 OpenWrt 패키지 식별자는 유지한다',()=>{
 const pkg=JSON.parse(read('package.json'));
 assert.equal(pkg.name,'image-studio');assert.equal(pkg.private,true);
 assert.match(read('Makefile').toString(),/^PKG_NAME:=smartsafehub-app-image-studio$/m);
 assert.deepEqual(manifest,JSON.parse(read('license-policy.json')).frontendManifest);
});


test('그리기 도구는 공통 캔버스와 편집 이력에 연결되고 레이어 제한을 유지한다',()=>{
 for(const f of ['frontend/main.tsx','web/index.html']){
  const ui=read(f).toString();
  assert.match(ui,/<section data-panel="draw" hidden><fieldset data-edit-controls disabled>/);
  for(const id of ['draw-pen','draw-eraser','draw-color','draw-width','draw-width-value'])assert.equal((ui.match(new RegExp(`id="${id}"`,'g'))||[]).length,1,id);
  assert.match(ui,/id="draw-width" type="range" min="1" max="128"/);
 }
 const app=read('web/app.js').toString();
 assert.match(app,/tool==='draw'&&history.current&&!hasLayers\(\)&&compare==='result'/);
 const finish=app.slice(app.indexOf('function finishDrawing('),app.indexOf('function updateCrop('));
 assert.match(finish,/history.current!==g.base/);
 assert.match(finish,/applyDrawingMask\(g.base,rect,mask,g.brush\)/);
 assert.match(finish,/if\(result!==g.base\)\{history.commit\(result\)/);
 assert.equal((finish.match(/history.commit/g)||[]).length,1);
 assert.match(app,/overlay.onlostpointercapture=overlay.onpointercancel/);
 assert.match(app,/e.key==='Escape'&&gesture\?\.brush/);
 assert.match(app,/setMode\(editorMode\(\)\)/);
});

test('그리기 기본 색상 12개는 두 화면 원본과 CSS에서 일치한다',()=>{
 const css=read('web/style.css').toString(),expected=['#000000','#ffffff','#808080','#ef4444','#f97316','#facc15','#22c55e','#14b8a6','#0ea5e9','#375bd2','#9333ea','#ec4899'];
 for(const f of ['frontend/main.tsx','web/index.html']){
  const ui=read(f).toString();const buttons=[...ui.matchAll(/<button type="button" data-draw-color="(#[0-9a-f]{6})" aria-label="[^"]+" title="[^"]+" aria-pressed="(true|false)"><\/button>/g)];
  assert.deepEqual(buttons.map(m=>m[1]),expected);assert.deepEqual(buttons.filter(m=>m[2]==='true').map(m=>m[1]),['#375bd2']);
  assert.match(ui,/id="draw-color"[^>]*\/?>(?:<\/label>)<div class(?:Name)?="draw-palette"/);
 }
 for(const color of expected)assert.ok(css.includes(`[data-draw-color="${color}"]{--swatch:${color}`));
 assert.match(css,/\.draw-palette button\[aria-pressed=true\]::after/);
});

test('기본 색상과 사용자 지정 색상을 동기화하고 비활성 상태에서는 선택하지 않는다',()=>{
 const app=read('web/app.js').toString();
 const source=app.slice(app.indexOf('function syncDrawingPalette(){'),app.indexOf("$('draw-width').oninput="));
 assert.ok(source.includes('syncDrawingPalette'));
 const input={value:'#375bd2',disabled:false},buttons=['#375bd2','#ef4444'].map(color=>({dataset:{drawColor:color},setAttribute(k,v){this[k]=v;}}));
 const $=id=>{assert.equal(id,'draw-color');return input;};
 const document={querySelectorAll(selector){assert.equal(selector,'[data-draw-color]');return buttons;}};
 const sync=new Function('$','document',source+'\nreturn syncDrawingPalette;')($,document);
 sync();assert.equal(buttons[0]['aria-pressed'],'true');assert.equal(buttons[1]['aria-pressed'],'false');
 buttons[1].onclick();assert.equal(input.value,'#ef4444');assert.equal(buttons[1]['aria-pressed'],'true');assert.equal(buttons[0]['aria-pressed'],'false');
 input.value='#abcdef';input.oninput();assert.ok(buttons.every(b=>b['aria-pressed']==='false'));
 input.value='#375bd2';input.onchange();assert.equal(buttons[0]['aria-pressed'],'true');
 input.disabled=true;sync();assert.ok(buttons.every(b=>b.disabled));buttons[1].onclick();assert.equal(input.value,'#375bd2');
 input.disabled=false;sync();assert.ok(buttons.every(b=>!b.disabled));buttons[1].onclick();assert.equal(input.value,'#ef4444');
 assert.match(app,/\$\('draw-color'\)\.disabled=disabled\|\|!has\|\|hasLayers\(\)\|\|drawingMode==='draw-eraser';\s*syncDrawingPalette\(\)/);
});
