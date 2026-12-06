// SPDX-License-Identifier: GPL-3.0-or-later
import {rectangleMask,inpaint} from './restore.js';
import {Engine} from './engine.js';
let engine;
self.onmessage=async ({data:m})=>{
 try{
  if(!engine){const response=await fetch('./engine.wasm',{credentials:'same-origin'});if(!response.ok)throw new Error('WASM 엔진을 불러올 수 없습니다.');engine=new Engine((await WebAssembly.instantiate(await response.arrayBuffer(),{})).instance.exports);}
  if(m.op==='ready'){self.postMessage({id:m.id,ready:true});return;}
  const result=m.op==='object-rect'?inpaint(m.image,rectangleMask(m.image,m.params)):engine.run(m.image,m.op,m.params);self.postMessage({id:m.id,result},[result.pixels.buffer]);
 }catch(error){self.postMessage({id:m.id,error:error.message||'편집 엔진 오류'});}
};
