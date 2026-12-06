// SPDX-License-Identifier: GPL-3.0-or-later
import {dimensions} from './engine.js';
import {validateLayers,updateLayer} from './layers.js';
import {crc32} from './batch.js';
const MAGIC='SSHIMG01', MAX_HEADER=128*1024;
export const MAX_PROJECT=160*1024*1024+MAX_HEADER+12;
const encoder=new TextEncoder(),decoder=new TextDecoder('utf-8',{fatal:true});
function raster(im){dimensions(im.width,im.height);if(!(im.pixels instanceof Uint8ClampedArray)||im.pixels.length!==im.width*im.height*4)throw Error('잘못된 프로젝트 이미지');return im;}
function meta(im){return {width:im.width,height:im.height,crc32:crc32(im.pixels)};}
function layerMeta(l){const {id,kind,name,text,x,y,width,height,rotation,opacity,color,fontSize,visible}=l;return {id,kind,name,text,x,y,width,height,rotation,opacity,color,fontSize,visible,...(kind==='image'?{image:meta(raster(l.image))}:{})};}
function validateMetadata(layers){if(!Array.isArray(layers)||layers.length>20)throw Error('잘못된 프로젝트 레이어');const ids=new Set();for(const l of layers){if(!l||!Number.isSafeInteger(l.id)||l.id<1||l.id>1e9||ids.has(l.id)||!['text','watermark','rect','ellipse','image'].includes(l.kind)||typeof l.name!=='string'||l.name.length>120||typeof l.visible!=='boolean'||(l.kind==='image')!==!!l.image)throw Error('잘못된 프로젝트 레이어');ids.add(l.id);updateLayer([l],l.id,{});}return layers;}
export function encodeProject({original,current,filename='image'}){
 raster(original);raster(current);const layers=validateLayers(current.layers||[]);validateMetadata(layers);
 const metadata={version:1,filename:String(filename).slice(0,120),original:meta(original),current:meta(current),layers:layers.map(layerMeta)};
 const header=encoder.encode(JSON.stringify(metadata));if(header.length>MAX_HEADER)throw Error('프로젝트 메타데이터 크기 초과');
 const prefix=new Uint8Array(12);prefix.set(encoder.encode(MAGIC));new DataView(prefix.buffer).setUint32(8,header.length,true);
 const blob=new Blob([prefix,header,original.pixels,current.pixels,...layers.filter(l=>l.kind==='image').map(l=>raster(l.image).pixels)],{type:'application/octet-stream'});if(blob.size>MAX_PROJECT)throw Error('프로젝트 크기 초과');return blob;
}
export async function decodeProject(blob){
 if(!blob||blob.size<12||blob.size>MAX_PROJECT)throw Error('프로젝트 파일 크기가 잘못되었습니다.');
 const prefix=await blob.slice(0,12).arrayBuffer(),u=new Uint8Array(prefix);if(decoder.decode(u.subarray(0,8))!==MAGIC)throw Error('지원하지 않는 프로젝트 형식');
 const len=new DataView(prefix).getUint32(8,true);if(!len||len>MAX_HEADER||12+len>blob.size)throw Error('프로젝트 헤더 오류');
 const m=JSON.parse(decoder.decode(await blob.slice(12,12+len).arrayBuffer()));if(!m||m.version!==1||typeof m.filename!=='string'||m.filename.length>120)throw Error('지원하지 않는 프로젝트 버전');
 // Validate dimensions and complete byte budget before allocating any raster.
 const count=im=>{if(!im||!Number.isInteger(im.crc32)||im.crc32<0||im.crc32>0xffffffff)throw Error('프로젝트 이미지 체크섬 오류');dimensions(im.width,im.height);return im.width*im.height*4;};
 if(!Array.isArray(m.layers)||m.layers.length>20)throw Error('프로젝트 레이어 제한 초과');
 let layerSize=0;for(const l of m.layers){if(!l||typeof l!=='object')throw Error('프로젝트 레이어 오류');if(l.kind==='image')layerSize+=count(l.image);}
 if(layerSize>64*1024*1024||12+len+count(m.original)+count(m.current)+layerSize!==blob.size)throw Error('프로젝트 데이터 크기 불일치');
 let offset=12+len;const read=async im=>{const n=count(im),pixels=new Uint8ClampedArray(await blob.slice(offset,offset+n).arrayBuffer());offset+=n;if(crc32(pixels)!==im.crc32)throw Error('프로젝트 픽셀 체크섬 불일치');return {width:im.width,height:im.height,pixels};};
 const original=await read(m.original),current=await read(m.current),layers=[];
 for(const raw of m.layers){const l={...raw};if(l.kind==='image')l.image=await read(l.image);layers.push(l);}
 validateMetadata(layers);current.layers=validateLayers(layers.map(l=>({...layerMeta(l),...(l.kind==='image'?{image:l.image}:{})})));return {original,current,filename:m.filename||'image'};
}
