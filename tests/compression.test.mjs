// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {encodeImage} from '../web/compression.js';
const mime='image/webp';
test('목표 크기 이하의 실제 압축 결과만 선택한다',async()=>{let calls=0;const result=await encodeImage(async q=>{calls++;return {type:mime,size:Math.round(q*10000)};},mime,90,3000);assert.equal(result.quality,30);assert.ok(result.blob.size<=3000);assert.ok(calls<=9);});
test('이미 목표 이하인 결과는 다시 인코딩하지 않는다',async()=>{let calls=0;const result=await encodeImage(async()=>{calls++;return {type:mime,size:1024};},mime,90,2048);assert.equal(result.quality,90);assert.equal(calls,1);});
test('압축 불가 및 브라우저 포맷 대체를 거부한다',async()=>{await assert.rejects(encodeImage(async()=>({type:mime,size:5000}),mime,90,1024),/목표/);await assert.rejects(encodeImage(async()=>({type:'image/png',size:10}),mime,90),/지원/);await assert.rejects(encodeImage(async()=>null,'image/png',90,2048),/설정|크기/);});
