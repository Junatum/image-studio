// SPDX-License-Identifier: GPL-3.0-or-later
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {inflateSync} from 'node:zlib';
import {stripMetadata,indexedPng,comparePixels,optimizeFile,imageMime,stripExportMetadata,exportMetadataPolicy} from '../web/optimize.js';
import {crc32} from '../web/batch.js';
const image={width:4,height:2,pixels:new Uint8ClampedArray([255,0,0,255,0,0,0,0,255,0,0,255,0,0,0,0,255,0,0,255,255,0,0,255,0,0,0,0,0,0,0,0])};
const chunk=(type,payload)=>{const data=Buffer.concat([Buffer.from(type),Buffer.from(payload)]),b=Buffer.alloc(data.length+8);b.writeUInt32BE(payload.length);data.copy(b,4);b.writeUInt32BE(crc32(data),b.length-4);return b;};
const bytes=async blob=>Buffer.from(await blob.arrayBuffer());
const png=async()=>bytes(await indexedPng(image));
const addText=b=>Buffer.concat([b.subarray(0,33),chunk('tEXt',Buffer.from('GPS\0secret')),b.subarray(33)]);
const jpegMarker=(m,p)=>Buffer.concat([Buffer.from([255,m,0,p.length+2]),Buffer.from(p)]);
const riffChunk=(name,p)=>{const b=Buffer.alloc(8+p.length+(p.length&1));b.write(name);b.writeUInt32LE(p.length,4);Buffer.from(p).copy(b,8);return b;};
const riff=(...chunks)=>{const b=Buffer.concat([Buffer.from('RIFF\0\0\0\0WEBP'),...chunks]);b.writeUInt32LE(b.length-8,4);return b;};
test('indexed PNG packs palette indices and preserves transparent colors',async()=>{const b=await png();assert.equal(b[24],1);assert.equal(b[25],3);let o=8,idat;while(o<b.length){const n=b.readUInt32BE(o),t=b.toString('ascii',o+4,o+8);if(t==='IDAT')idat=b.subarray(o+8,o+8+n);o+=n+12;}assert.deepEqual([...inflateSync(idat)],[0,0x50,0,0x30]);assert.deepEqual(Buffer.from(stripMetadata(b)),b);});
test('PNG text EXIF ICC and unknown ancillary data are removed without changing IDAT',async()=>{const b=await png(),extra=Buffer.concat([chunk('eXIf',Buffer.from('GPS')),chunk('iCCP',Buffer.from('profile')),chunk('vpAg',Buffer.from('private'))]);const raw=Buffer.concat([b.subarray(0,33),extra,addText(b).subarray(33)]);assert.deepEqual(Buffer.from(stripMetadata(raw)),b);const bad=raw.slice();bad[41]^=1;assert.throws(()=>stripMetadata(bad));assert.throws(()=>stripMetadata(Buffer.concat([b.subarray(0,33),chunk('acTL',Buffer.alloc(8)),b.subarray(33)])),/애니메이션/);assert.throws(()=>stripMetadata(Buffer.concat([b,Buffer.from('extra')])));});
test('JPEG removes APP and COM between progressive scans, keeps stuffed data',()=>{const scan=jpegMarker(0xda,[1,2]),data=Buffer.from([42,255,0,255,0xd0,88]),end=Buffer.from([255,217]),start=Buffer.from([255,216]);const raw=Buffer.concat([start,jpegMarker(0xe1,[1,2]),scan,data,jpegMarker(0xfe,[3,4]),scan,data,end]);assert.deepEqual(Buffer.from(stripMetadata(raw)),Buffer.concat([start,scan,data,scan,data,end]));assert.throws(()=>stripMetadata(raw.subarray(0,-1)));});
test('WebP removes metadata and clears VP8X flags, rejects animation',()=>{const x=Buffer.alloc(10);x[0]=0x3c;const raw=riff(riffChunk('VP8X',x),riffChunk('ICCP',[1,2]),riffChunk('EXIF',[3]),riffChunk('XMP ',[4]),riffChunk('VP8L',[5]));x[0]=0x10;assert.deepEqual(Buffer.from(stripMetadata(raw)),riff(riffChunk('VP8X',x),riffChunk('VP8L',[5])));assert.throws(()=>stripMetadata(riff(riffChunk('ANIM',[1]),riffChunk('VP8L',[5]))),/애니메이션/);assert.throws(()=>stripMetadata(raw.subarray(0,-1)));assert.throws(()=>imageMime(Buffer.from('invalid')));});
test('quality comparison rejects alpha or geometry change and large RGB error',()=>{assert.deepEqual(comparePixels(image,image),{exact:true,acceptable:true});const b={...image,pixels:image.pixels.slice()};b.pixels[0]--;assert.deepEqual(comparePixels(image,b),{exact:false,acceptable:true});b.pixels[0]=0;assert.equal(comparePixels(image,b).acceptable,false);b.pixels[3]=0;assert.equal(comparePixels(image,b).acceptable,false);assert.equal(comparePixels(image,{...image,width:8}).exact,false);});
test('metadata-only strips without re-encoding, and rejects orientation changes',async()=>{const b=await png(),f=new File([addText(b)],'test.png',{type:'image/png'});let count=0;const r=await optimizeFile(f,'metadata',{decode:async()=>image,encode:()=>{throw Error('must not encode');}});assert.equal(r.exact,true);assert.deepEqual(await bytes(r.blob),b);await assert.rejects(optimizeFile(f,'metadata',{decode:async()=>++count===1?image:{...image,width:2,height:4}}),/방향/);});
test('lossless candidate selects smaller exact output, rejects altered pixels',async()=>{const b=await png(),f=new File([addText(b)],'test.png',{type:'image/png'});const r=await optimizeFile(f,'lossless',{decode:async()=>image,indexed:async()=>null,encode:async()=>{throw Error('optional encoder unavailable');}});assert.equal(r.exact,true);assert.equal(r.blob.size,b.length);await assert.rejects(optimizeFile(f,'smart',{decode:async()=>image,cancelled:()=>true}),/취소/);});
test('smart selects a smaller verified candidate but lossless rejects changed pixels',async()=>{
 const base={width:64,height:64,pixels:new Uint8ClampedArray(64*64*4)};for(let i=0;i<base.pixels.length;i+=4){base.pixels[i]=(i/4)%2?101:103;base.pixels[i+3]=255;}
 const changed={...base,pixels:base.pixels.slice()};for(let i=0;i<changed.pixels.length;i+=4)changed.pixels[i]=100;
 const original=await bytes(await indexedPng(base)),candidate=await indexedPng(changed);assert.ok(candidate.size<original.length);
 const f=new File([addText(original)],'test.png',{type:'image/png'}),decode=async blob=>blob.size===candidate.size?changed:base;
 const options={decode,indexed:async()=>candidate,encode:async()=>({blob:candidate})};
 const exact=await optimizeFile(f,'lossless',options);assert.equal(exact.blob.size,original.length);assert.equal(exact.exact,true);
 const smart=await optimizeFile(f,'smart',options);assert.equal(smart.blob.size,candidate.size);assert.equal(smart.exact,false);
});


test('export metadata checkbox strips encoded output only when selected',async()=>{
 const b=await png(),blob=new Blob([addText(b)],{type:'image/png'});let decoded=0;
 const decode=async()=>{decoded++;return image;};
 assert.equal(await stripExportMetadata(blob,'image/png',false,{decode}),blob);assert.equal(decoded,0);
 const stripped=await stripExportMetadata(blob,'image/png',true,{decode});
 assert.deepEqual(await bytes(stripped),b);assert.equal(decoded,2);
 assert.equal(await stripExportMetadata(stripped,'image/png',true,{decode}),stripped);assert.equal(decoded,2);
});
test('export stripping fails safely on rendered pixel change and unsupported format',async()=>{
 const b=await png(),blob=new Blob([addText(b)],{type:'image/png'});let count=0;
 await assert.rejects(stripExportMetadata(blob,'image/png',true,{decode:async()=>++count===1?image:{...image,width:1}}),/색상 또는 방향/);
 await assert.rejects(stripExportMetadata(blob,'image/jpeg',true),/형식 오류/);
 assert.equal(exportMetadataPolicy('image/avif'),'unsupported');
 await assert.rejects(stripExportMetadata(blob,'image/avif',true),/지원하지/);
 for(const mime of ['image/bmp','image/tiff']){assert.equal(exportMetadataPolicy(mime),'clean');const clean=new Blob(['test'],{type:mime});assert.equal(await stripExportMetadata(clean,mime,true),clean);}
});
