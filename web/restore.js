// SPDX-License-Identifier: GPL-3.0-or-later
import {dimensions} from './engine.js';
export function validateRaster(im){dimensions(im.width,im.height);if(!(im.pixels instanceof Uint8ClampedArray)||im.pixels.length!==im.width*im.height*4)throw Error('이미지 데이터 오류');}
export function rectangleMask(image,{x,y,width,height}){validateRaster(image);if(![x,y,width,height].every(Number.isInteger)||x<0||y<0||width<1||height<1||x+width>image.width||y+height>image.height)throw Error('제거 영역을 확인하세요.');const mask=new Uint8Array(image.width*image.height);for(let j=y;j<y+height;j++)mask.fill(1,j*image.width+x,j*image.width+x+width);return mask;}
// Boundary propagation, not generative synthesis. Restricted to small selections.
export function inpaint(image,mask){validateRaster(image);const w=image.width,h=image.height,n=w*h;if(!(mask instanceof Uint8Array)||mask.length!==n)throw Error('제거 마스크 오류');let count=0;for(const v of mask){if(v>1)throw Error('제거 마스크 오류');count+=v;}if(!count||count>Math.min(Math.floor(n/4),1000000))throw Error('객체 제거는 이미지의 25% 및 100만 픽셀 이하 영역만 지원합니다.');
 const out=image.pixels.slice(),state=mask.slice(),queue=new Uint32Array(count);let head=0,tail=0;
 function neighbors(k,fn){const x=k%w,y=Math.floor(k/w);if(x)fn(k-1);if(x+1<w)fn(k+1);if(y)fn(k-w);if(y+1<h)fn(k+w);}
 function enqueue(k){if(state[k]!==1)return;state[k]=2;queue[tail++]=k;}
 for(let k=0;k<n;k++)if(state[k]===1)neighbors(k,j=>{if(state[j]===0)enqueue(k);});
 while(head<tail){const k=queue[head++],sum=[0,0,0,0];let c=0;neighbors(k,j=>{if(state[j]===0){for(let a=0;a<4;a++)sum[a]+=out[j*4+a];c++;}});if(!c)throw Error('제거 영역을 채울 수 없습니다.');for(let a=0;a<4;a++)out[k*4+a]=sum[a]/c;state[k]=0;neighbors(k,enqueue);}
 if(tail!==count)throw Error('제거 영역을 채울 수 없습니다.');return {width:w,height:h,pixels:out,changed:null};
}
