// SPDX-License-Identifier: GPL-3.0-or-later
import {decodeFile,decodeRasterBlob,encodeRaster} from './codecs.js';
import {crc32} from './batch.js';
const LIMIT=40*1024*1024;
const ascii=(b,o,n)=>String.fromCharCode(...b.subarray(o,o+n));
const error=()=>Error('지원하지 않거나 손상된 이미지 구조입니다.');
const concat=parts=>{const b=new Uint8Array(parts.reduce((n,p)=>n+p.length,0));let o=0;for(const p of parts){b.set(p,o);o+=p.length;}return b;};
const PNG=Uint8Array.of(137,80,78,71,13,10,26,10);
export function imageMime(b){if(PNG.every((v,i)=>b[i]===v))return 'image/png';if(b[0]===255&&b[1]===216)return 'image/jpeg';if(ascii(b,0,4)==='RIFF'&&ascii(b,8,4)==='WEBP')return 'image/webp';throw Error('최적화는 정지 PNG, JPEG, WebP만 지원합니다.');}
// Preserve only rendering-critical chunks. Remove textual, EXIF, ICC and
// private chunks. Pixel comparison below rejects changes in orientation/color.
export function stripMetadata(b){
 const mime=imageMime(b),v=new DataView(b.buffer,b.byteOffset,b.byteLength);
 if(mime==='image/png'){
  const parts=[b.subarray(0,8)];let o=8,header=false,data=false;
  while(o+12<=b.length){const n=v.getUint32(o),end=o+12+n,t=ascii(b,o+4,4);if(end>b.length||!/^[A-Za-z]{4}$/.test(t)||crc32(b.subarray(o+4,end-4))!==v.getUint32(end-4))throw error();
   if(!header&&t!=='IHDR'||t==='IHDR'&&(header||n!==13))throw error();
   if(['acTL','fcTL','fdAT'].includes(t))throw Error('애니메이션은 최적화할 수 없습니다.');
   if(t==='IHDR')header=true;if(t==='IDAT')data=true;
   if(['IHDR','PLTE','tRNS','IDAT','IEND'].includes(t))parts.push(b.subarray(o,end));else if(t[0]===t[0].toUpperCase())throw error();
   o=end;if(t==='IEND'){if(n!==0||!data||o!==b.length)throw error();return concat(parts);}
  }throw error();
 }
 if(mime==='image/webp'){
  if(b.length<12||v.getUint32(4,true)!==b.length-8)throw error();const parts=[];let o=12,images=0;
  while(o+8<=b.length){const t=ascii(b,o,4),n=v.getUint32(o+4,true),end=o+8+n+(n&1);if(end>b.length)throw error();
   if(t==='ANIM'||t==='ANMF')throw Error('애니메이션은 최적화할 수 없습니다.');
   if(t==='VP8X'){if(n!==10||o!==12||(b[o+8]&2))throw error();const chunk=b.slice(o,end);chunk[8]&=0x10;chunk.fill(0,9,12);parts.push(chunk);}
   else if(['VP8 ','VP8L','ALPH'].includes(t)){if(t!=='ALPH')images++;const chunk=b.slice(o,end);if(n&1)chunk[chunk.length-1]=0;parts.push(chunk);}
   o=end;
  }if(o!==b.length||images!==1)throw error();const out=concat([b.subarray(0,12),...parts]);new DataView(out.buffer).setUint32(4,out.length-8,true);return out;
 }
 // JPEG: scan all marker segments, including metadata between progressive
 // scans. Stuffed FF00 and restart markers remain in the entropy stream.
 const parts=[b.subarray(0,2)];let o=2,scan=false,seen=false;
 while(o<b.length){
  if(scan){const start=o;while(o<b.length){if(b[o++]!==255)continue;const marker=o-1;while(b[o]===255)o++;if(b[o]===0||(b[o]>=0xd0&&b[o]<=0xd7)){o++;continue;}o=marker;break;}parts.push(b.subarray(start,o));scan=false;}
  if(b[o]!==255)throw error();while(b[o]===255)o++;const m=b[o++];
  if(m===0xd9){if(!seen||o!==b.length)throw error();parts.push(Uint8Array.of(255,m));return concat(parts);}
  if(o+2>b.length)throw error();const n=v.getUint16(o),end=o+n;if(n<2||end>b.length)throw error();
  if([0xc0,0xc1,0xc2,0xc4,0xdb,0xdd,0xda].includes(m)){parts.push(Uint8Array.of(255,m),b.subarray(o,end));if(m===0xda){scan=true;seen=true;}}
  else if(m===0xee&&n===14&&ascii(b,o+2,5)==='Adobe'){ // retain only the technical color transform marker, not arbitrary APP14 data
   const transform=b[end-1];if(transform>2)throw error();parts.push(Uint8Array.of(255,0xee,0,14,65,100,111,98,101,0,100,0,0,0,0,transform));
  }else if(!(m>=0xe0&&m<=0xef||m===0xfe))throw error();
  o=end;
 }throw error();
}
export function comparePixels(a,b){if(a.width!==b.width||a.height!==b.height||a.pixels.length!==b.pixels.length)return {exact:false,acceptable:false};let sum=0,max=0,exact=true;for(let i=0;i<a.pixels.length;i+=4){if(a.pixels[i+3]!==b.pixels[i+3])return {exact:false,acceptable:false};for(let k=0;k<3;k++){const d=Math.abs(a.pixels[i+k]-b.pixels[i+k]);if(d)exact=false;sum+=d*d;max=Math.max(max,d);}}const mse=sum/(a.pixels.length/4*3);return {exact,acceptable:mse<=10.3&&max<=48};}
function chunk(name,data){const b=new Uint8Array(data.length+12),v=new DataView(b.buffer);v.setUint32(0,data.length);b.set([...name].map(c=>c.charCodeAt(0)),4);b.set(data,8);v.setUint32(b.length-4,crc32(b.subarray(4,-4)));return b;}
// Indexed PNG, no palette approximation in exact mode. Abort early if >256
// RGBA colors. Native zlib compression avoids a new binary dependency.
export async function indexedPng(im,step=1){if(typeof CompressionStream!=='function')return null;const {width:w,height:h,pixels:p}=im,colors=new Map(),palette=[],alpha=[],rows=new Uint8Array((w+1)*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++){const i=(y*w+x)*4,q=k=>Math.min(255,Math.round(p[i+k]/step)*step),r=q(0),g=q(1),b=q(2),a=p[i+3],key=((r<<24)|(g<<16)|(b<<8)|a)>>>0;let index=colors.get(key);if(index===undefined){index=colors.size;if(index===256)return null;colors.set(key,index);palette.push(r,g,b);alpha.push(a);}rows[y*(w+1)+1+x]=index;}
 const head=new Uint8Array(13),v=new DataView(head.buffer);v.setUint32(0,w);v.setUint32(4,h);const depth=colors.size<=2?1:colors.size<=4?2:colors.size<=16?4:8;head[8]=depth;head[9]=3;const stride=Math.ceil(w*depth/8)+1,packed=new Uint8Array(stride*h);for(let y=0;y<h;y++)for(let x=0;x<w;x++)packed[y*stride+1+Math.floor(x*depth/8)]|=rows[y*(w+1)+1+x]<<(8-depth-(x*depth)%8);const compressed=new Uint8Array(await new Response(new Blob([packed]).stream().pipeThrough(new CompressionStream('deflate'))).arrayBuffer());while(alpha.at(-1)===255)alpha.pop();return new Blob([PNG,chunk('IHDR',head),chunk('PLTE',Uint8Array.from(palette)),...(alpha.length?[chunk('tRNS',Uint8Array.from(alpha))]:[]),chunk('IDAT',compressed),chunk('IEND',new Uint8Array())],{type:'image/png'});}
export async function optimizeFile(file,mode,{decode=decodeFile,encode=encodeRaster,indexed=indexedPng,cancelled=()=>false}={}){
 if(!['lossless','smart','metadata'].includes(mode)||file.size>LIMIT)throw Error('최적화 설정 또는 파일 크기 오류 (최대 40 MiB).');
 const bytes=new Uint8Array(await file.arrayBuffer()),mime=imageMime(bytes),clean=stripMetadata(bytes);
 const asFile=blob=>new File([blob],`image.${mime.split('/')[1]}`,{type:mime});
 const base=await decode(asFile(new Blob([bytes],{type:mime})));let best=null;
 const consider=async (blob,allowLoss=mode==='smart')=>{if(cancelled())throw Error('취소했습니다.');if(!blob||blob.type!==mime||!blob.size||blob.size>LIMIT)return;const stripped=new Blob([stripMetadata(new Uint8Array(await blob.arrayBuffer()))],{type:mime});if(stripped.size>file.size||best&&stripped.size>=best.blob.size)return;const metrics=comparePixels(base,await decode(asFile(stripped)));if(metrics.exact||allowLoss&&metrics.acceptable)best={blob:stripped,exact:metrics.exact,mime};};
 await consider(new Blob([clean],{type:mime}),false);
 const optional=async fn=>{try{await consider(await fn());}catch(e){if(cancelled())throw e;}};
 // Do not reduce 16-bit PNG samples to the browser's 8-bit canvas.
 if(mode!=='metadata'&&!(mime==='image/png'&&bytes[24]===16)){
  if(mime==='image/png'){
   await optional(()=>indexed(base));
   await optional(async()=>(await encode(base,mime,100)).blob);
   if(mode==='smart')for(const step of [4,8]){
    if(cancelled())throw Error('취소했습니다.');
    await optional(async()=>{const palette=await indexed(base,step);if(palette)return palette;const pixels=new Uint8ClampedArray(base.pixels);for(let i=0;i<pixels.length;i++)if(i%4!==3)pixels[i]=Math.min(255,Math.round(pixels[i]/step)*step);return (await encode({...base,pixels},mime,100)).blob;});
   }
  }else if(mode==='smart')for(const quality of [95,90,85,80]){if(cancelled())throw Error('취소했습니다.');await optional(async()=>(await encode(base,mime,quality)).blob);}
 }
 if(cancelled())throw Error('취소했습니다.');
 if(!best)throw Error('방향 또는 색상 변화 없이 메타데이터를 제거할 수 없습니다. 일반 변환에서 PNG로 저장하세요.');
 return best;
}

// Edited exports never copy source metadata. Opt-in stripping operates on the
// actual encoded output, not the source raster (which may be lossy/flattened).
export function exportMetadataPolicy(mime){
 if(['image/png','image/jpeg','image/webp'].includes(mime))return 'strip';
 if(['image/bmp','image/tiff'].includes(mime))return 'clean';
 return 'unsupported';
}
export async function stripExportMetadata(blob,mime,enabled,{decode=decodeRasterBlob}={}){
 if(!enabled||exportMetadataPolicy(mime)==='clean')return blob;
 if(exportMetadataPolicy(mime)!=='strip')throw Error('이 형식은 메타데이터 제거를 지원하지 않습니다.');
 const bytes=new Uint8Array(await blob.arrayBuffer());
 if(blob.type!==mime||imageMime(bytes)!==mime)throw Error('내보내기 형식 오류');
 const clean=stripMetadata(bytes);
 if(clean.length===bytes.length&&clean.every((v,i)=>v===bytes[i]))return blob;
 const output=new Blob([clean],{type:mime});
 if(!comparePixels(await decode(blob),await decode(output)).exact)throw Error('색상 또는 방향을 유지하면서 메타데이터를 제거할 수 없습니다. 옵션을 해제하거나 다른 형식을 선택하세요.');
 return output;
}
