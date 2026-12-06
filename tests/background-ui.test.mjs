// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {backgroundPreviewHint} from '../web/background-ui.js';
test('배경 제거 색상 방식의 미리보기 안내 상태를 구분한다',()=>{
 const empty=backgroundPreviewHint({hasImage:false,draft:null});
 assert.equal(empty.tone,'info');assert.equal(empty.cancelHidden,true);assert.match(empty.title,/이미지를 열면/);
 const idle=backgroundPreviewHint({hasImage:true,draft:null});
 assert.equal(idle.tone,'info');assert.equal(idle.cancelHidden,true);assert.match(idle.detail,/배경 제거 적용/);
 const pending=backgroundPreviewHint({hasImage:true,draft:{state:'pending',job:{op:'background'}}});
 assert.equal(pending.tone,'progress');assert.equal(pending.cancelHidden,false);assert.match(pending.detail,/적용되지 않았습니다/);
 const ready=backgroundPreviewHint({hasImage:true,draft:{state:'ready',job:{op:'background'}}});
 assert.equal(ready.tone,'ready');assert.equal(ready.cancelHidden,false);assert.match(ready.detail,/실제 편집 결과/);
 const failed=backgroundPreviewHint({hasImage:true,draft:{state:'error',job:{op:'background'}}});
 assert.equal(failed.tone,'error');assert.equal(failed.cancelHidden,false);
});
test('통합 화면에 배경 제거 미리보기 안내와 패널 취소 버튼이 존재한다',()=>{
 const source=readFileSync(new URL('../frontend/main.tsx',import.meta.url),'utf8');
 for(const id of ['key-color-value','background-preview-note','background-preview-title','background-preview-detail','background-apply','background-cancel-preview'])assert.match(source,new RegExp(`id=\"${id}\"`));
 assert.match(source,/선택한 색상: #FFFFFF/);
 assert.match(source,/미리보기 취소/);
});

test('배경 제거는 색상 및 수동 방식만 제공한다',()=>{for(const path of ['frontend/main.tsx','web/index.html']){const source=readFileSync(new URL('../'+path,import.meta.url),'utf8');for(const tab of ['color','manual'])assert.match(source,new RegExp(`data-bg-tab="${tab}"`));assert.doesNotMatch(source,/data-bg-tab="ai"|ai-tools/);}});
