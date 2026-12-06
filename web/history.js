// SPDX-License-Identifier: GPL-3.0-or-later
import {layerBytes} from './layers.js';
export class History {
 constructor(limit=64*1024*1024,steps=20){this.limit=limit;this.steps=steps;this.reset(null);}
 reset(image){this.current=image;this.past=[];this.future=[];}
 commit(image){if(this.current)this.past.push(this.current);this.current=image;this.future=[];while(this.past.length>this.steps||this.past.reduce((n,i)=>n+i.pixels.byteLength+layerBytes(i.layers),0)>this.limit)this.past.shift();}
 undo(){if(this.past.length){this.future.push(this.current);this.current=this.past.pop();}return this.current;}
 redo(){if(this.future.length){this.past.push(this.current);this.current=this.future.pop();}return this.current;}
}
