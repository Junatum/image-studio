// SPDX-License-Identifier: GPL-3.0-or-later
import {dimensions} from './engine.js';

export function drawingBrush(mode,width,color){
 if(!['draw-pen','draw-eraser'].includes(mode)||!Number.isInteger(width)||width<1||width>128||!/^#[0-9a-f]{6}$/i.test(color))throw Error('그리기 설정을 확인하세요.');
 return {erase:mode==='draw-eraser',width,color};
}

// The overlay is both the visible stroke and the antialiased coverage mask.
export function paintStroke(ctx,points,brush){
 if(!points.length)return;
 ctx.save();ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
 ctx.lineWidth=brush.width;ctx.lineCap='round';ctx.lineJoin='round';ctx.setLineDash([]);
 ctx.strokeStyle=ctx.fillStyle=brush.erase?'#ef647a':brush.color;
 const [x,y]=points[0];ctx.beginPath();
 if(points.length===1){ctx.arc(x+.5,y+.5,brush.width/2,0,Math.PI*2);ctx.fill();}
 else{ctx.moveTo(x+.5,y+.5);for(let i=1;i<points.length;i++)ctx.lineTo(points[i][0]+.5,points[i][1]+.5);ctx.stroke();}
 ctx.restore();
}

export function strokeBounds(points,width,height,brushWidth){
 let left=width,top=height,right=0,bottom=0;
 for(const [x,y] of points){left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);}
 const pad=Math.ceil(brushWidth/2)+1;
 const x=Math.max(0,left-pad),y=Math.max(0,top-pad);
 return {x,y,width:Math.min(width,right+pad+1)-x,height:Math.min(height,bottom+pad+1)-y};
}

// Blend only covered pixels. Keep the previous snapshot, including untouched
// transparent RGB values, intact. Return the original object for a no-op.
export function applyDrawingMask(image,rect,mask,brush){
 const {width,height,pixels}=image;dimensions(width,height);
 const {x,y,width:w,height:h}=rect;
 if(!(pixels instanceof Uint8ClampedArray)||pixels.length!==width*height*4||![x,y,w,h].every(Number.isInteger)||x<0||y<0||w<1||h<1||x+w>width||y+h>height||!(mask instanceof Uint8ClampedArray)||mask.length!==w*h*4)throw Error('그리기 영역이 잘못되었습니다.');
 const rgb=[1,3,5].map(i=>parseInt(brush.color.slice(i,i+2),16));
 let out=null;
 for(let row=0;row<h;row++)for(let col=0;col<w;col++){
  const a=mask[(row*w+col)*4+3];if(!a)continue;
  const i=((y+row)*width+x+col)*4,oldA=pixels[i+3];
  let alpha,r,g,b;
  if(brush.erase){
   if(!oldA)continue;
   alpha=Math.round(oldA*(255-a)/255);
   if(!alpha)r=g=b=0;else [r,g,b]=pixels.subarray(i,i+3);
  }else{
   const remain=oldA*(255-a)/255,total=a+remain;
   alpha=Math.round(total);
   r=Math.round((rgb[0]*a+pixels[i]*remain)/total);
   g=Math.round((rgb[1]*a+pixels[i+1]*remain)/total);
   b=Math.round((rgb[2]*a+pixels[i+2]*remain)/total);
  }
  if(r===pixels[i]&&g===pixels[i+1]&&b===pixels[i+2]&&alpha===oldA)continue;
  out??=pixels.slice();out[i]=r;out[i+1]=g;out[i+2]=b;out[i+3]=alpha;
 }
 return out?{...image,pixels:out}:image;
}
