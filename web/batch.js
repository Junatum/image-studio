// SPDX-License-Identifier: GPL-3.0-or-later
import {FORMATS,safeName} from './codecs.js';
export const BATCH_LIMIT=128*1024*1024;
// Select a complete new set; never silently truncate a multi-file drop.
export function workspaceFiles(kind,files){
 const list=Array.from(files||[]),limit=kind==='opt'?1:50;
 if(list.length>limit)throw Error(kind==='opt'?'최적화할 이미지를 한 장만 선택하세요.':'최대 50개의 이미지를 선택하세요.');
 return list;
}
// Exactly one central view is visible. An empty file tool must not expose the
// editor canvas, even when a committed edit exists in another workspace.
export function workspaceView(kind,hasImage,selectedCount){
 if(kind==='opt'||kind==='batch')return selectedCount>0?kind:'empty';
 return hasImage?'canvas':'empty';
}
export function fileSizeLabel(bytes){
 if(bytes<1024)return `${bytes} B`;
 if(bytes<1024*1024)return `${(bytes/1024).toFixed(1)} KiB`;
 return `${(bytes/(1024*1024)).toFixed(2)} MiB`;
}
// Optimization never selects a larger result. Keep the display derived from
// actual byte counts, not from rounded size labels.
export function optimizationSavings(before,after){
 if(!Number.isSafeInteger(before)||before<=0||!Number.isSafeInteger(after)||after<0||after>before)throw Error('최적화 용량 정보 오류');
 const saved=before-after,percent=saved/before*100;
 return {percent,percentLabel:saved&&percent<0.1?'<0.1% 절감':`${percent.toFixed(1)}% 절감`,savedLabel:saved?`${fileSizeLabel(saved)} 절약`:'용량 변화 없음',original:fileSizeLabel(before),optimized:fileSizeLabel(after),reduced:saved>0};
}
const table=Uint32Array.from({length:256},(_,i)=>{for(let k=0;k<8;k++)i=(i&1)?0xedb88320^(i>>>1):i>>>1;return i>>>0;});
export function crc32(bytes){let c=0xffffffff;for(const b of bytes)c=table[(c^b)&255]^(c>>>8);return (c^0xffffffff)>>>0;}
export function fitSize(w,h,max){if(!Number.isInteger(max)||max<1||max>8192)throw Error('최대 크기는 1~8192px입니다.');const s=Math.min(1,max/Math.max(w,h));return [Math.max(1,Math.round(w*s)),Math.max(1,Math.round(h*s))];}
export function uniqueName(name,mime,used){const base=safeName(name.replace(/\.[^.]+$/,'')),ext=FORMATS[mime];if(!ext)throw Error('지원하지 않는 형식입니다.');let out=`${base}.${ext}`,i=2;while(used.has(out.toLowerCase()))out=`${base}-${i++}.${ext}`;used.add(out.toLowerCase());return out;}
// ZIP store method, UTF-8 names; no external dependency, ZIP32 bounded size.
export async function zipFiles(entries){let offset=0,centralSize=0;const local=[],central=[];if(!entries.length||entries.length>50)throw Error('일괄 파일 수 오류');for(const {name,blob} of entries){if(offset+blob.size>BATCH_LIMIT)throw Error('일괄 출력은 최대 128 MiB입니다.');const file=new TextEncoder().encode(name),crc=crc32(new Uint8Array(await blob.arrayBuffer())),a=new Uint8Array(30+file.length),b=new Uint8Array(46+file.length),v=new DataView(a.buffer),c=new DataView(b.buffer);v.setUint32(0,0x04034b50,true);v.setUint16(4,20,true);v.setUint16(6,0x800,true);v.setUint16(12,33,true);v.setUint32(14,crc,true);v.setUint32(18,blob.size,true);v.setUint32(22,blob.size,true);v.setUint16(26,file.length,true);a.set(file,30);c.setUint32(0,0x02014b50,true);c.setUint16(4,20,true);c.setUint16(6,20,true);c.setUint16(8,0x800,true);c.setUint16(14,33,true);c.setUint32(16,crc,true);c.setUint32(20,blob.size,true);c.setUint32(24,blob.size,true);c.setUint16(28,file.length,true);c.setUint32(42,offset,true);b.set(file,46);local.push(a,blob);central.push(b);offset+=a.length+blob.size;centralSize+=b.length;}const end=new Uint8Array(22),v=new DataView(end.buffer);v.setUint32(0,0x06054b50,true);v.setUint16(8,entries.length,true);v.setUint16(10,entries.length,true);v.setUint32(12,centralSize,true);v.setUint32(16,offset,true);return new Blob([...local,...central,end],{type:'application/zip'});}
