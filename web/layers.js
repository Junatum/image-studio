// SPDX-License-Identifier: GPL-3.0-or-later
import {dimensions} from './engine.js';
export const MAX_LAYERS=20, MAX_LAYER_BYTES=64*1024*1024;
export function layerBytes(layers=[]){return layers.reduce((n,l)=>n+(l.image?.pixels.byteLength||0),0);}
export function validateLayers(layers){
 if(layers.length>MAX_LAYERS||layerBytes(layers)>MAX_LAYER_BYTES)throw Error('레이어는 최대 20개 / 이미지 데이터 64 MiB까지 지원합니다.');
 return layers;
}
export function newLayer(kind,id,w,h,image){
 const scale=image?Math.min(w/3/image.width,h/3/image.height,1):1;
 const width=image?Math.max(1,Math.round(image.width*scale)):Math.max(1,Math.round(w/3)),height=image?Math.max(1,Math.round(image.height*scale)):Math.max(1,Math.round(h/5));
 return {id,kind,name:{text:'텍스트',watermark:'워터마크',rect:'사각형',ellipse:'타원',image:'이미지'}[kind],text:kind==='watermark'?'Watermark':'텍스트',x:w/2,y:h/2,width,height,rotation:0,opacity:kind==='watermark'?40:100,color:kind==='watermark'?'#ffffff':'#375bd2',fontSize:Math.max(1,Math.min(512,Math.round(h/12))),visible:true,...(image?{image}:{})};
}
export function updateLayer(layers,id,changes){return validateLayers(layers.map(l=>{
 if(l.id!==id)return l;
 const next={...l,...changes};
 for(const [k,min,max] of [['x',-16384,16384],['y',-16384,16384],['width',1,8192],['height',1,8192],['rotation',-360,360],['opacity',0,100],['fontSize',1,512]])if(!Number.isFinite(next[k])||next[k]<min||next[k]>max)throw Error('레이어 설정 범위를 확인하세요.');
 if(typeof next.text!=='string'||next.text.length>500||!/^#[0-9a-f]{6}$/i.test(next.color))throw Error('텍스트 또는 색상 설정이 잘못되었습니다.');
 return next;
}));}
export function moveLayer(layers,id,offset){const next=layers.slice(),i=next.findIndex(l=>l.id===id),j=i+offset;if(i>=0&&j>=0&&j<next.length)[next[i],next[j]]=[next[j],next[i]];return next;}
export function drawLayer(ctx,l){if(!l.visible||l.opacity===0)return;ctx.save();try{
 ctx.globalAlpha=l.opacity/100;ctx.translate(l.x,l.y);ctx.rotate(l.rotation*Math.PI/180);ctx.fillStyle=l.color;
 if(l.kind==='text'||l.kind==='watermark'){ctx.font=`${l.fontSize}px sans-serif`;ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(l.text,0,0,l.width);}
 else if(l.kind==='rect')ctx.fillRect(-l.width/2,-l.height/2,l.width,l.height);
 else if(l.kind==='ellipse'){ctx.beginPath();ctx.ellipse(0,0,l.width/2,l.height/2,0,0,2*Math.PI);ctx.fill();}
 else if(l.kind==='image'){const c=document.createElement('canvas');c.width=l.image.width;c.height=l.image.height;c.getContext('2d').putImageData(new ImageData(l.image.pixels,c.width,c.height),0,0);ctx.drawImage(c,-l.width/2,-l.height/2,l.width,l.height);}
 }finally{ctx.restore();}}
export function composite(image){if(!image.layers?.length)return image;dimensions(image.width,image.height);const c=document.createElement('canvas');c.width=image.width;c.height=image.height;const ctx=c.getContext('2d',{willReadFrequently:true});ctx.putImageData(new ImageData(image.pixels,c.width,c.height),0,0);for(const l of image.layers)drawLayer(ctx,l);return {width:c.width,height:c.height,pixels:ctx.getImageData(0,0,c.width,c.height).data};}
