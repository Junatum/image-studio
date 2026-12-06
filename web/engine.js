// SPDX-License-Identifier: GPL-3.0-or-later
export const MAX_PIXELS = 12_000_000;
export const MAX_SIDE = 8192;
export function dimensions(w,h) { if(!Number.isInteger(w)||!Number.isInteger(h)||w<1||h<1||w>MAX_SIDE||h>MAX_SIDE||w*h>MAX_PIXELS) throw new Error('이미지는 최대 8,192px / 1,200만 픽셀까지 지원합니다.'); }
function integer(v,min,max){if(!Number.isInteger(v)||v<min||v>max)throw new Error('편집 값이 범위를 벗어났습니다.');return v;}
function color(v){if(typeof v!=='string'||!/^#[0-9a-f]{6}$/i.test(v))throw new Error('색상 값이 잘못되었습니다.');return [1,3,5].map(i=>parseInt(v.slice(i,i+2),16));}
export class Engine {
 constructor(exports){this.e=exports;this.base=(Number(exports.__heap_base.value)+15)&~15;}
 run({width:w,height:h,pixels},op,p={}){
  dimensions(w,h);if(!(pixels instanceof Uint8ClampedArray)||pixels.length!==w*h*4)throw new Error('이미지 데이터가 잘못되었습니다.');
  let nw=w,nh=h;const n=w*h,bytes=n*4,a=this.base,b=a+bytes;let end=b,result=a;
  if(op==='resize'||op==='crop'){nw=p.width;nh=p.height;dimensions(nw,nh);}
  if(op==='rotate'){[nw,nh]=[h,w];}
  const separate=['resize','crop','rotate','flip','pixelate','filter','gaussian','edges','threshold'].includes(op);
  if(separate){end=b+nw*nh*4;result=b;}
  const quality=p.method==='quality';
  if(op==='resize'&&p.method!==undefined&&!['quality','fast'].includes(p.method))throw new Error('지원하지 않는 리사이즈 방식입니다.');
  const scratch=end;
  if(op==='threshold')end+=w*4;
  if(op==='resize'&&quality&&w!==nw&&h!==nh)end+=Math.min(nw*h,w*nh)*4;
  const seen=b,queue=(seen+n+3)&~3;if(op==='background')end=queue+n*4;
  if(end>this.e.memory.buffer.byteLength)this.e.memory.grow(Math.ceil((end-this.e.memory.buffer.byteLength)/65536));
  new Uint8Array(this.e.memory.buffer,a,bytes).set(pixels);const e=this.e;let changed=null;
  switch(op){
   case 'resize':if(quality)e.resize_quality(a,b,scratch,w,h,nw,nh);else e.resize(a,b,w,h,nw,nh);break;
   case 'crop':if(!e.crop(a,b,w,h,integer(p.x,0,w-1),integer(p.y,0,h-1),nw,nh))throw new Error('크롭 영역이 이미지 밖에 있습니다.');break;
   case 'rotate':e.transform(a,b,w,h,integer(p.direction,0,1));break;
   case 'flip':e.transform(a,b,w,h,integer(p.direction,2,3));break;
   case 'adjust':e.adjust(a,n,integer(p.brightness,-100,100),integer(p.contrast,-100,100),integer(p.saturation,-100,100),integer(p.effect,0,3));break;
   case 'background':changed=e.remove_background(a,w,h,...color(p.color),integer(p.tolerance,0,255),integer(p.feather,0,255),p.connected?1:0,seen,queue);break;
   case 'brush':{const r=integer(p.radius,1,256),s=integer(p.strength,1,100);if(!Array.isArray(p.points)||p.points.length<1||p.points.length>4096)throw new Error('브러시 경로가 잘못되었습니다.');const pts=p.points.map(([x,y])=>[integer(x,0,w-1),integer(y,0,h-1)]);if(pts.length===1)e.brush(a,w,h,...pts[0],...pts[0],r,s);else for(let i=1;i<pts.length;i++)e.brush(a,w,h,...pts[i-1],...pts[i],r,s);break;}
   case 'pixelate':e.pixelate(a,b,w,h,integer(p.block,2,64));break;
   case 'filter':e.filter(a,b,w,h,integer(p.mode,0,1));break;
   case 'gaussian':case 'edges':case 'threshold':e.advanced_filter(a,b,w,h,['gaussian','edges','threshold'].indexOf(op),scratch);break;
   case 'flatten':e.flatten(a,n,...color(p.color));break;
   default:throw new Error('지원하지 않는 편집입니다.');
  }
  return {width:nw,height:nh,pixels:new Uint8ClampedArray(this.e.memory.buffer,result,nw*nh*4).slice(),changed};
 }
}
