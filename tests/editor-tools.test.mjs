// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {newLayer,updateLayer,moveLayer,validateLayers,layerBytes} from '../web/layers.js';
import {History} from '../web/history.js';
import {drawingBrush,paintStroke,strokeBounds,applyDrawingMask} from '../web/drawing.js';
import {encodeProject,decodeProject} from '../web/project.js';
import {bmp,tiff,readTiff,FORMATS,lossy,opaque} from '../web/codecs.js';
import {fitSize,uniqueName,crc32,zipFiles,workspaceFiles,workspaceView,fileSizeLabel,optimizationSavings} from '../web/batch.js';
const im={width:2,height:2,pixels:new Uint8ClampedArray([255,0,0,255,0,255,0,0,0,0,255,255,20,30,40,128])};
test('레이어 설정은 이전 스냅샷을 변경하지 않고 실행 취소 및 다시 실행된다',()=>{const h=new History(),l=newLayer('text',1,200,100);h.reset(im);h.commit({...im,layers:[l]});const edited=updateLayer(h.current.layers,1,{x:12,text:'안녕하세요',opacity:30});h.commit({...im,layers:edited});assert.equal(l.x,100);assert.equal(h.undo().layers[0].text,'텍스트');assert.equal(h.redo().layers[0].text,'안녕하세요');assert.equal(h.current.pixels,im.pixels);});
test('레이어 순서와 숨김을 수정하고 잘못된 범위 및 최대 개수를 제한한다',()=>{const a=newLayer('rect',1,200,100),b=newLayer('ellipse',2,200,100);assert.deepEqual(moveLayer([a,b],1,1).map(l=>l.id),[2,1]);assert.equal(updateLayer([a,b],2,{visible:false})[1].visible,false);assert.throws(()=>updateLayer([a],1,{opacity:101}));assert.throws(()=>updateLayer([a],1,{text:'a'.repeat(501)}));assert.throws(()=>validateLayers(Array(21).fill(a)));assert.equal(layerBytes([newLayer('image',3,200,100,im)]),16);});
test('BMP는 패딩과 하단 우선 BGR 및 흰색 투명 배경을 보존한다',()=>{const b=bmp(im),v=new DataView(b.buffer);assert.equal(v.getUint32(2,true),70);assert.equal(v.getUint16(28,true),24);assert.deepEqual([...b.slice(54,57)],[255,0,0]);assert.deepEqual([...b.slice(62,68)],[0,0,255,255,255,255]);});
test('TIFF는 RGB와 알파를 그대로 왕복하며 손상되거나 압축된 파일을 거부한다',()=>{const b=tiff(im);assert.deepEqual(readTiff(b),im);assert.throws(()=>readTiff(b.slice(0,-1)));const wrong=b.slice();new DataView(wrong.buffer).setUint16(8+2+3*12+8,5,true);assert.throws(()=>readTiff(wrong),/TIFF/);});
test('일괄 크기는 비율을 유지하며 확대하지 않는다',()=>{assert.deepEqual(fitSize(400,200,100),[100,50]);assert.deepEqual(fitSize(40,20,100),[40,20]);assert.throws(()=>fitSize(40,20,0));});
test('일괄 출력 파일명은 충돌과 경로 문자를 제거한다',()=>{const used=new Set();assert.equal(uniqueName('a.png','image/jpeg',used),'a.jpg');assert.equal(uniqueName('A.webp','image/jpeg',used),'A-2.jpg');assert.equal(uniqueName('../x.png','image/png',used),'_x.png');});
test('ZIP의 CRC, UTF-8 이름, 중앙 디렉터리와 파일 데이터가 일치한다',async()=>{const blob=new Blob(['123456789']),zip=await zipFiles([{name:'한글.png',blob}]),b=new Uint8Array(await zip.arrayBuffer()),v=new DataView(b.buffer),n=v.getUint16(26,true),central=30+n+blob.size;assert.equal(crc32(new TextEncoder().encode('123456789')),0xcbf43926);assert.equal(v.getUint32(0,true),0x04034b50);assert.equal(v.getUint16(6,true),0x800);assert.equal(v.getUint32(14,true),0xcbf43926);assert.equal(new TextDecoder().decode(b.slice(30,30+n)),'한글.png');assert.equal(v.getUint32(central,true),0x02014b50);assert.equal(v.getUint32(b.length-22,true),0x06054b50);assert.equal(v.getUint32(b.length-6,true),central);});
test('코덱별 압축 및 투명도 정책을 구분한다',()=>{assert.equal(FORMATS['image/tiff'],'tiff');assert.equal(lossy('image/avif'),true);assert.equal(lossy('image/tiff'),false);assert.equal(opaque('image/bmp'),true);assert.equal(opaque('image/tiff'),false);});


test('파일 도구 선택 제한은 초과 파일을 자르지 않고 거부하며 순서를 유지한다',()=>{
 const files=Array.from({length:50},(_,i)=>({name:`${i}.png`,size:1024+i}));
 assert.deepEqual(workspaceFiles('opt',[files[0]]),[files[0]]);
 assert.deepEqual(workspaceFiles('batch',files),files);
 assert.notEqual(workspaceFiles('batch',files),files);
 assert.deepEqual(workspaceFiles('batch',[]),[]);
 assert.throws(()=>workspaceFiles('opt',files),/한 장/);
 assert.throws(()=>workspaceFiles('batch',[...files,files[0]]),/50개/);
 assert.equal(fileSizeLabel(12),'12 B');assert.equal(fileSizeLabel(1024),'1.0 KiB');assert.equal(fileSizeLabel(2*1024*1024),'2.00 MiB');
});


test('공통 시작 창은 선택한 파일이 없을 때 모든 도구에서 유지된다',()=>{
 for(const hasImage of [false,true]){
  for(const kind of ['opt','batch']){
   assert.equal(workspaceView(kind,hasImage,0),'empty');
   assert.equal(workspaceView(kind,hasImage,1),kind);
   assert.equal(workspaceView(kind,hasImage,0),'empty');
  }
  assert.equal(workspaceView(null,hasImage,0),hasImage?'canvas':'empty');
 }
});


test('최적화 절감률과 용량은 실제 바이트로 계산하고 절감 없는 경우를 구분한다',()=>{
 const r=optimizationSavings(10000,6090);
 assert.equal(r.percent,39.1);assert.equal(r.percentLabel,'39.1% 절감');
 assert.equal(r.savedLabel,'3.8 KiB 절약');assert.equal(r.original,'9.8 KiB');assert.equal(r.optimized,'5.9 KiB');assert.equal(r.reduced,true);
 const same=optimizationSavings(1024,1024);
 assert.equal(same.percent,0);assert.equal(same.percentLabel,'0.0% 절감');assert.equal(same.savedLabel,'용량 변화 없음');assert.equal(same.reduced,false);
 assert.equal(optimizationSavings(10000,9999).percentLabel,'<0.1% 절감');
 for(const [before,after] of [[0,0],[100,101],[100,-1],[NaN,10],[10.5,5]])assert.throws(()=>optimizationSavings(before,after),/용량 정보/);
});


test('펜은 투명 및 불투명 픽셀에 색을 합성하고 마스크 밖 원본을 보존한다',()=>{
 const base={width:3,height:1,pixels:new Uint8ClampedArray([200,100,50,255,77,88,99,0,5,6,7,0])};
 const brush=drawingBrush('draw-pen',12,'#0000ff');
 const out=applyDrawingMask(base,{x:0,y:0,width:2,height:1},new Uint8ClampedArray([0,0,0,128,0,0,0,255]),brush);
 assert.deepEqual([...out.pixels],[100,50,153,255,0,0,255,255,5,6,7,0]);
 assert.deepEqual([...base.pixels],[200,100,50,255,77,88,99,0,5,6,7,0]);
 assert.notEqual(out.pixels,base.pixels);
});
test('지우개는 마스크의 알파를 사용하고 이미 투명한 픽셀과 무변화 획을 보존한다',()=>{
 const brush=drawingBrush('draw-eraser',2,'#000000');
 const base={width:3,height:1,pixels:new Uint8ClampedArray([200,100,50,255,77,88,99,128,5,6,7,0])};
 const rect={x:0,y:0,width:3,height:1};
 const out=applyDrawingMask(base,rect,new Uint8ClampedArray([0,0,0,128,0,0,0,255,0,0,0,255]),brush);
 assert.deepEqual([...out.pixels],[200,100,50,127,0,0,0,0,5,6,7,0]);
 assert.equal(applyDrawingMask(base,rect,new Uint8ClampedArray(12),brush),base);
 assert.equal(applyDrawingMask(base,{x:2,y:0,width:1,height:1},new Uint8ClampedArray([0,0,0,255]),brush),base);
 assert.throws(()=>applyDrawingMask(base,{x:-1,y:0,width:3,height:1},new Uint8ClampedArray(12),brush));
});
test('그리기 굵기와 색상 제한, 이미지 모서리의 마스크 범위를 검증한다',()=>{
 for(const args of [['unknown',12,'#ffffff'],['draw-pen',0,'#ffffff'],['draw-pen',129,'#ffffff'],['draw-pen',2,'red']])assert.throws(()=>drawingBrush(...args));
 assert.deepEqual(strokeBounds([[0,0],[9,9]],10,10,128),{x:0,y:0,width:10,height:10});
 assert.deepEqual(strokeBounds([[5,5]],20,20,2),{x:3,y:3,width:5,height:5});
});
test('단일 클릭은 원형 점, 드래그는 둥근 연결 경로를 그린다',()=>{
 const calls=[],ctx=Object.fromEntries(['save','restore','setLineDash','beginPath','arc','fill','moveTo','lineTo','stroke'].map(k=>[k,(...args)=>calls.push([k,...args])]));
 const brush=drawingBrush('draw-pen',8,'#abcdef');paintStroke(ctx,[[1,2]],brush);
 assert.deepEqual(calls.find(c=>c[0]==='arc'),['arc',1.5,2.5,4,0,Math.PI*2]);assert.equal(ctx.lineCap,'round');assert.equal(ctx.fillStyle,'#abcdef');
 calls.length=0;paintStroke(ctx,[[1,2],[3,4]],brush);assert.deepEqual(calls.find(c=>c[0]==='lineTo'),['lineTo',3.5,4.5]);assert.ok(calls.some(c=>c[0]==='stroke'));
});
test('그리기 획은 실행 취소와 다시 실행, 프로젝트 저장 및 복원에 그대로 반영된다',async()=>{
 const h=new History(),brush=drawingBrush('draw-pen',4,'#00ff00'),base={width:1,height:1,pixels:new Uint8ClampedArray([10,20,30,255])};h.reset(base);
 const stroke=applyDrawingMask(base,{x:0,y:0,width:1,height:1},new Uint8ClampedArray([0,0,0,255]),brush);h.commit(stroke);
 assert.equal(h.past.length,1);assert.equal(h.undo(),base);assert.equal(h.redo(),stroke);
 const project=await decodeProject(encodeProject({original:base,current:stroke}));assert.deepEqual(project.original.pixels,base.pixels);assert.deepEqual(project.current.pixels,stroke.pixels);
});
