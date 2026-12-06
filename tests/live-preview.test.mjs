// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {LivePreview} from '../web/live-preview.js';
import {History} from '../web/history.js';
import {Engine} from '../web/engine.js';
import {readFile} from 'node:fs/promises';
const tick=()=>new Promise(resolve=>setTimeout(resolve,10));
function fixture(){
 const events=[],requests=[];
 const live=new LivePreview((op,image,params)=>new Promise((resolve,reject)=>requests.push({op,image,params,resolve,reject})),e=>events.push(e),0);
 return {live,events,requests};
}
const image=n=>({width:1,height:1,pixels:new Uint8ClampedArray([n,0,0,255])});
test('빠른 설정 변경은 마지막 값만 처리한다',async()=>{
 const {live,requests,events}=fixture(),base=image(1);
 for(let n=0;n<20;n++)live.schedule(base,'adjust',{n});
 await tick();assert.equal(requests.length,1);assert.equal(requests[0].params.n,19);
 requests[0].resolve(image(20));await live.drain();assert.equal(events.at(-1).result.pixels[0],20);
});
test('처리 중인 이전 미리보기는 표시하지 않고 최신 요청만 순차 처리한다',async()=>{
 const {live,requests,events}=fixture(),base=image(1);
 live.schedule(base,'adjust',{n:1});await tick();live.schedule(base,'adjust',{n:2});await tick();
 live.schedule(base,'adjust',{n:3});await tick();assert.equal(requests.length,1);
 requests[0].resolve(image(2));await tick();assert.equal(requests.length,2);assert.equal(requests[1].params.n,3);
 assert.ok(!events.some(e=>e.state==='ready'));requests[1].resolve(image(4));await live.drain();assert.equal(events.at(-1).result.pixels[0],4);
});
test('취소는 대기 및 실행 중인 작업을 무효화하고 적용 전 worker 종료를 기다린다',async()=>{
 const {live,requests,events}=fixture(),base=image(1);
 live.schedule(base,'adjust',{});live.clear();await tick();assert.equal(requests.length,0);
 live.schedule(base,'adjust',{});await tick();live.schedule(base,'background',{});await tick();live.clear();
 let drained=false;const done=live.drain().then(()=>{drained=true;});await tick();assert.equal(drained,false);
 requests[0].resolve(image(2));await done;assert.equal(requests.length,1);assert.equal(events.at(-1).state,'idle');
});
test('미리보기 실패는 최신 작업에만 전달되며 다음 작업을 방해하지 않는다',async()=>{
 const {live,requests,events}=fixture(),base=image(1);
 live.schedule(base,'adjust',{});await tick();live.schedule(base,'background',{});await tick();
 requests[0].reject(new Error('stale'));await tick();assert.ok(!events.some(e=>e.state==='error'));
 requests[1].reject(new Error('current'));await live.drain();assert.equal(events.at(-1).error.message,'current');
 live.schedule(base,'adjust',{});await tick();requests[2].resolve(image(3));await live.drain();assert.equal(events.at(-1).state,'ready');
});
test('미리보기는 편집 기록을 수정하지 않고 적용 시에만 한 단계가 추가된다',async()=>{
 const {live,requests,events}=fixture(),history=new History(4,1),original=image(1);history.reset(original);
 live.schedule(history.current,'adjust',{});await tick();requests[0].resolve(image(2));await live.drain();
 assert.equal(history.current,original);assert.equal(history.past.length,0);history.commit(events.at(-1).result);live.clear();
 assert.equal(history.past.length,1);history.undo();assert.equal(history.current,original);history.redo();assert.equal(history.current.pixels[0],2);
 history.commit(image(3));assert.equal(history.past.length,1);assert.equal(original.pixels[0],1);
});

test('실제 WASM 미리보기는 동일한 원본에서 계산하고 적용 결과와 픽셀이 일치한다',async()=>{
 const wasm=await readFile(new URL('../dist/engine.wasm',import.meta.url));
 const engine=new Engine((await WebAssembly.instantiate(wasm,{})).instance.exports);
 const original={width:2,height:1,pixels:new Uint8ClampedArray([255,255,255,255,100,40,20,255])};
 const originalPixels=original.pixels.slice(),history=new History();history.reset(original);
 let result;
 const live=new LivePreview((op,base,params)=>engine.run(base,op,params),e=>{if(e.state==='ready')result=e.result;},0);
 const cases=[['adjust',{brightness:35,contrast:0,saturation:0,effect:0}],['background',{color:'#ffffff',tolerance:0,feather:0,connected:true}],['pixelate',{block:2}],['flatten',{color:'#112233'}]];
 for(const [op,params] of cases){
  live.schedule(history.current,op,params);await tick();await live.drain();
  assert.deepEqual(result,engine.run(original,op,params));assert.deepEqual(original.pixels,originalPixels);assert.equal(history.past.length,0);
 }
 live.schedule(original,'background',cases[1][1]);await tick();await live.drain();history.commit(result);live.clear();
 assert.equal(history.current.pixels[3],0);assert.equal(original.pixels[3],255);assert.equal(history.undo(),original);
});
