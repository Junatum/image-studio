// SPDX-License-Identifier: GPL-3.0-or-later
// Latest-only, debounced processing. Only one request may use the WASM worker.
export class LivePreview {
 constructor(run, publish, delay=120) {
  this.run=run;this.publish=publish;this.delay=delay;
  this.generation=0;this.timer=null;this.active=null;this.queued=null;
 }
 schedule(image,op,params) {
  this.invalidate();
  const job={image,op,params,generation:this.generation};
  this.publish({state:'pending',job});
  this.timer=setTimeout(()=>{this.timer=null;this.queued=job;this.pump();},this.delay);
 }
 invalidate() {
  this.generation++;
  clearTimeout(this.timer);this.timer=null;this.queued=null;
 }
 clear() {
  this.invalidate();
  this.publish({state:'idle'});
 }
 pump() {
  if(this.active||!this.queued)return;
  const job=this.queued;this.queued=null;
  this.active=Promise.resolve().then(()=>this.run(job.op,job.image,job.params)).then(
   result=>{if(job.generation===this.generation)this.publish({state:'ready',job,result});},
   error=>{if(job.generation===this.generation)this.publish({state:'error',job,error});}
  ).finally(()=>{this.active=null;this.pump();});
 }
 async drain() {while(this.active)await this.active;}
}
