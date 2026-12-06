// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {shortcutCommand,handleShortcut} from '../web/shortcuts.js';
const event=(key,options={})=>({key,ctrlKey:true,metaKey:false,shiftKey:false,altKey:false,target:{},preventDefault(){this.defaultPrevented=true;},...options});
test('Windows/Linux 및 macOS 단축키를 기존 버튼에 연결한다',()=>{
 for(const mods of [{ctrlKey:true,metaKey:false},{ctrlKey:false,metaKey:true}]){
  for(const [key,shiftKey,command] of [['o',false,'open'],['s',false,'export'],['S',true,'project-save'],['z',false,'undo'],['Z',true,'redo']])assert.equal(shortcutCommand(event(key,{...mods,shiftKey})),command);
 }
 assert.equal(shortcutCommand(event('y')),'redo');
 assert.equal(shortcutCommand(event('y',{shiftKey:true})),null);
});
test('입력란, 콘텐츠 편집 영역은 기본 실행 취소 및 다시 실행을 유지한다',()=>{
 for(const target of [{closest:()=>({})},{isContentEditable:true}])for(const key of ['z','y']){
  const e=event(key,{target});assert.equal(handleShortcut(e,{control:()=>assert.fail()}),false);assert.ok(!e.defaultPrevented);
 }
});
test('IME, 열린 대화상자, 다른 수정키 조합 및 이미 처리된 이벤트를 무시한다',()=>{
 for(const options of [{isComposing:true},{keyCode:229},{defaultPrevented:true},{altKey:true},{ctrlKey:false},{metaKey:true}])assert.equal(shortcutCommand(event('s',options)),null);
 assert.equal(shortcutCommand(event('s'),{modal:true}),null);
 assert.equal(shortcutCommand(event('o',{shiftKey:true})),null);
});
test('중복 입력, 비활성 버튼, 처리 중, 드래그 중 및 파일 작업 영역은 실행하지 않는다',()=>{
 let clicks=[];const control=id=>({disabled:false,click:()=>clicks.push(id)});
 for(const [e,state] of [[event('s',{repeat:true}),{}],[event('z'),{blocked:true}],[event('s'),{fileWorkspace:true}],[event('s',{shiftKey:true}),{fileWorkspace:true}],[event('z'),{control:()=>({disabled:true,click:()=>assert.fail()})}]]){
  assert.equal(handleShortcut(e,{control,...state}),true);assert.equal(e.defaultPrevented,true);
 }
 assert.deepEqual(clicks,[]);
 handleShortcut(event('o'),{control,fileWorkspace:true});handleShortcut(event('s'),{control});handleShortcut(event('s',{shiftKey:true}),{control});handleShortcut(event('z'),{control});
 assert.deepEqual(clicks,['open','export','project-save','undo']);
});
test('두 UI의 단축키 힌트와 컨트롤러의 상태 제한을 유지한다',()=>{
 const read=path=>readFileSync(new URL('../'+path,import.meta.url),'utf8');
 for(const path of ['frontend/main.tsx','web/index.html'])for(const [id,key] of [['open','O'],['export','S'],['undo','Z'],['redo','Shift+Z'],...(path.startsWith('frontend')?[['project-save','Shift+S']]:[])]){
  const button=read(path).match(new RegExp(`<button id="${id}"[^>]*>`))[0];assert.ok(button.includes(`aria-keyshortcuts="Control+${key} Meta+${key}`));assert.ok(button.includes('title='));
 }
 assert.match(read('web/app.js'),/handleShortcut\(e,\{modal:!!document.querySelector\('dialog\[open\]'\),blocked:busy\|\|!ready\|\|!!gesture,fileWorkspace:!!fileKind\(\),control:\$\}\)/);
});
