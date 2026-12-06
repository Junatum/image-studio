// SPDX-License-Identifier: GPL-3.0-or-later
import {dimensions} from './engine.js';
import {drawingBrush,paintStroke,strokeBounds,applyDrawingMask} from './drawing.js';
import {decodeFile,encodeRaster,FORMATS,lossy,opaque,safeName,avifAvailable} from './codecs.js';
import {newLayer,updateLayer,moveLayer,validateLayers,composite} from './layers.js';
import {fitSize,uniqueName,zipFiles,BATCH_LIMIT,workspaceFiles,workspaceView,fileSizeLabel,optimizationSavings} from './batch.js';
import {optimizeFile,exportMetadataPolicy,stripExportMetadata} from './optimize.js';
import {encodeProject,decodeProject} from './project.js';
import {History} from './history.js';
import {handleShortcut} from './shortcuts.js';
import {LivePreview} from './live-preview.js';
import {backgroundPreviewHint} from './background-ui.js';
const $=id=>document.getElementById(id), num=id=>Number($(id).value), canvas=$('canvas'), overlay=$('overlay'), ctx=canvas.getContext('2d',{willReadFrequently:true}), oc=overlay.getContext('2d'), area=$('canvas-area'), stage=$('stage'), history=new History();
let worker, pending, seq=0, ready=false,busy=false, tool='geometry',mode='',gesture=null,fit=true,filename='image';
let original=null, displayed=null, draft=null, compare='result';
const enhanceOp=op=>op==='object-rect';
let layerId=0, selectedLayer=null, batchJob=null,optJob=null;
const fileViews={opt:[],batch:[]};
const fileKind=()=>tool==='optimize'?'opt':tool==='batch'?'batch':null;
let thumbnailRunning=false;
const layers=()=>history.current?.layers||[];
const hasLayers=()=>layers().length>0;
const fields=['x','y','width','height','rotation','opacity','fontSize'];
let backgroundTab='color',drawingMode='draw-pen';
const isDrawing=m=>m==='draw-pen'||m==='draw-eraser';
const editorMode=()=>tool==='draw'&&history.current&&!hasLayers()&&compare==='result'?drawingMode:'';
const live=new LivePreview(request,updatePreview);
function status(s,error=false){$('status').textContent=s;$('status').classList.toggle('error',error);}
function backgroundDraft(){return draft?.job.op==='background'?draft:null;}
function syncColorPreviewSummary(){
 const value=($('key-color').value||'#ffffff').toUpperCase();
 if($('key-color-value').textContent!==`선택한 색상: ${value}`)$('key-color-value').textContent=`선택한 색상: ${value}`;
 const hint=backgroundPreviewHint({hasImage:!!history.current,draft:backgroundDraft()});
 if($('background-preview-title').textContent!==hint.title)$('background-preview-title').textContent=hint.title;
 if($('background-preview-detail').textContent!==hint.detail)$('background-preview-detail').textContent=hint.detail;
 $('background-preview-note').dataset.tone=hint.tone;
 $('background-cancel-preview').hidden=hint.cancelHidden;
 $('background-cancel-preview').disabled=busy||hint.cancelHidden;
 $('background-apply').classList.toggle('primary',backgroundDraft()?.state==='ready');
}
function refresh(){
 const disabled=busy||!ready,has=!!history.current;
 $('open').disabled=$('empty-open').disabled=disabled;
 syncFileWorkspace(disabled,has);
 for(const field of document.querySelectorAll('[data-edit-controls]'))field.disabled=disabled||!has||hasLayers();
 for(const tab of document.querySelectorAll('[data-bg-tab]'))tab.disabled=disabled;
 $('undo').disabled=disabled||!!fileKind()||!history.past.length;$('redo').disabled=disabled||!!fileKind()||!history.future.length;$('export').disabled=disabled||!!fileKind()||!has||!!draft;$('compare').disabled=disabled||!has;$('cancel-preview').hidden=!draft;$('cancel-preview').disabled=disabled;$('compare-before').disabled=!draft;$('fit').disabled=$('actual').disabled=disabled||!has;overlay.classList.toggle('active',has&&!disabled&&!!mode&&compare==='result'&&!draft);
 refreshExtras(disabled,has);refreshEnhance(disabled,has);syncColorPreviewSummary();
 $('draw-color').disabled=disabled||!has||hasLayers()||drawingMode==='draw-eraser';
 syncDrawingPalette();

}
function selectBackgroundTab(next){
 backgroundTab=next;
 for(const tab of document.querySelectorAll('[data-bg-tab]')){tab.setAttribute('aria-pressed',String(tab.dataset.bgTab===next));}
 for(const panel of document.querySelectorAll('[data-bg-panel]'))panel.hidden=panel.dataset.bgPanel!==next;
}

function startWorker(){worker=new Worker('./worker.js',{type:'module'});worker.onmessage=({data:m})=>{if(!pending||m.id!==pending.id)return;const p=pending;pending=null;m.error?p.reject(new Error(m.error)):p.resolve(m.result??m.ready);};worker.onerror=()=>{if(pending){pending.reject(new Error('편집 엔진이 중단되었습니다.'));pending=null;}ready=false;live.clear();status('편집 엔진 오류. 페이지를 새로고침하세요.',true);refresh();};}
function request(op,image,params){return new Promise((resolve,reject)=>{if(pending){reject(new Error('다른 편집이 진행 중입니다.'));return;}pending={id:++seq,resolve,reject};try{worker.postMessage({id:seq,op,image,params});}catch(e){pending=null;reject(e);}});}
function setMode(m){gesture=null;mode=m;for(const [id,v] of [['crop-select','crop'],['sample','sample'],['erase','erase'],['layer-drag','layer-drag'],['object-select','object-rect'],['draw-pen','draw-pen'],['draw-eraser','draw-eraser']])$(id).setAttribute('aria-pressed',String(mode===v));overlay.classList.toggle('drawing-eraser',mode==='draw-eraser');refresh();drawOverlay();}
function fitCanvas(){const im=displayed;if(!im||area.hidden)return;const scale=fit?Math.min(1,Math.max(1,area.clientWidth-48)/im.width,Math.max(1,area.clientHeight-48)/im.height):1;stage.style.width=`${Math.max(1,im.width*scale)}px`;stage.style.height=`${Math.max(1,im.height*scale)}px`;area.classList.toggle('actual',!fit);}
// The original and committed images are immutable snapshots. Only display state
// changes during comparison; exports and worker inputs always use history.current.
function paint(){
 const im=compare==='original'?original:compare==='before'?history.current:(draft?.result||history.current);
 if(!im)return;
 if(displayed!==im){displayed=im;canvas.width=overlay.width=im.width;canvas.height=overlay.height=im.height;const view=composite(im);ctx.putImageData(new ImageData(view.pixels,view.width,view.height),0,0);}
 $('image-info').textContent=`${im.width.toLocaleString()} × ${im.height.toLocaleString()} px`;
 $('compare').value=compare;
 $('preview-state').textContent=compare==='original'?'원본 · 내보내기는 편집 결과':compare==='before'?'편집 전':draft?.state==='pending'?'미리보기 처리 중…':draft?.state==='error'?'미리보기 실패':draft?'미리보기 · 적용 전':'편집 결과';
 fitCanvas();drawOverlay();refresh();
}
function updatePreview(event){
 if(event.state==='idle'){if(enhanceOp(draft?.job.op))$('enhance-status').textContent='';draft=null;if(compare==='before')compare='result';}
 else {
  // Keep the previous preview visible during slider motion; never reuse it for commit.
  const previous=event.state==='pending'&&draft?.job.image===event.job.image&&draft.job.op===event.job.op?draft.result:null;
  draft={...event,result:event.result||previous};
  if(enhanceOp(event.job.op))$('enhance-status').textContent=event.state==='ready'?'미리보기 완료 · 적용 또는 취소':event.state==='error'?event.error.message:'처리 준비 중…';
  if(event.state==='error'){status(event.error.message||'미리보기 실패',true);}else if(event.state==='ready')status('미리보기가 준비되었습니다. 적용하거나 취소하세요.');
 }
 paint();
}
function resetAdjust(){for(const id of ['brightness','contrast','saturation']){$(id).value=0;$(`${id}-value`).value=0;}}
function discardPreview(){const hadDraft=!!draft;live.clear();compare='result';resetAdjust();paint();if(hadDraft)status('미리보기를 취소했습니다.');}
function render(){const im=history.current;if(!im)return;syncLayers();compare='result';$('resize-w').value=$('crop-w').value=im.width;$('resize-h').value=$('crop-h').value=im.height;$('crop-x').value=$('crop-y').value=0;$('object-x').value=$('object-y').value=0;$('object-w').value=Math.max(1,Math.floor(im.width/4));$('object-h').value=Math.max(1,Math.floor(im.height/4));setMode(editorMode());paint();}
function backgroundParams(){return {color:$('key-color').value,tolerance:num('tolerance'),feather:num('feather'),connected:$('connected').checked};}
function preview(op,params){if(busy||!ready||!history.current||hasLayers())return;compare='result';setMode('');live.schedule(history.current,op,params);}
function point(e){const r=overlay.getBoundingClientRect(),im=history.current;return [Math.max(0,Math.min(im.width-1,Math.floor((e.clientX-r.left)*im.width/r.width))),Math.max(0,Math.min(im.height-1,Math.floor((e.clientY-r.top)*im.height/r.height)))];}
function drawOverlay(){oc.clearRect(0,0,overlay.width,overlay.height);if(!history.current||compare!=='result'||draft)return;const im=history.current,unit=Math.max(1,im.width/Math.max(1,overlay.clientWidth));if(isDrawing(mode)&&gesture){paintStroke(oc,gesture.points,gesture.brush);}else if(mode==='crop'||mode==='object-rect'){const prefix=mode==='crop'?'crop':'object';const x=num(prefix+'-x'),y=num(prefix+'-y'),w=num(prefix+'-w'),h=num(prefix+'-h');if([x,y,w,h].every(Number.isFinite)&&w>0&&h>0){oc.fillStyle='#0007';oc.fillRect(0,0,im.width,im.height);oc.clearRect(x,y,w,h);oc.strokeStyle='#fff';oc.lineWidth=unit*2;oc.strokeRect(x+unit/2,y+unit/2,w-unit,h-unit);oc.setLineDash([unit*5,unit*4]);oc.strokeStyle='#375bd2';oc.strokeRect(x+unit/2,y+unit/2,w-unit,h-unit);oc.setLineDash([]);}}else if(mode==='layer-drag'){const l=layers().find(x=>x.id===selectedLayer);if(l){const dx=gesture?(gesture.points.at(-1)[0]-gesture.points[0][0]):0,dy=gesture?(gesture.points.at(-1)[1]-gesture.points[0][1]):0;oc.save();oc.translate(l.x+dx,l.y+dy);oc.rotate(l.rotation*Math.PI/180);oc.strokeStyle='#375bd2';oc.lineWidth=unit*2;oc.setLineDash([unit*5,unit*4]);oc.strokeRect(-l.width/2,-l.height/2,l.width,l.height);oc.restore();}}else if(mode==='erase'&&gesture){const radius=num('radius');oc.lineWidth=radius*2;oc.lineCap='round';oc.lineJoin='round';oc.strokeStyle=oc.fillStyle='#ef647aaa';const p=gesture.points;oc.beginPath();oc.arc(p[0][0],p[0][1],radius,0,Math.PI*2);oc.fill();oc.beginPath();oc.moveTo(...p[0]);for(const q of p.slice(1))oc.lineTo(...q);oc.stroke();}}
async function load(file){if(!file||busy||!ready)return;if(/\.sshimg$/i.test(file.name)){await openProject(file);return;}busy=true;discardPreview();refresh();status('이미지 읽는 중…');try{original=await decodeFile(file);history.reset(original);selectedLayer=null;filename=file.name.replace(/\.[^.]+$/,'')||'image';fit=true;render();status('이미지를 열었습니다.');}catch(e){status(e.message||'이미지 열기 실패',true);}finally{busy=false;refresh();$('file').value='';}}
async function edit(op,params){
 if(busy||!ready||!history.current)return;
 if(hasLayers()){status('픽셀 편집 전에 레이어를 합쳐 주세요.',true);return;}
 const base=history.current;
 const cached=draft?.state==='ready'&&draft.job.image===base&&draft.job.op===op&&JSON.stringify(draft.job.params)===JSON.stringify(params)?draft.result:null;
 busy=true;discardPreview();refresh();status('이미지 처리 중…');
 try{await live.drain();const result=cached||await request(op,base,params);if(result.changed===0){status('선택한 배경색과 일치하는 영역이 없습니다.');return;}history.commit(result);render();status(result.changed===null?'편집을 적용했습니다.':`${result.changed.toLocaleString()}개 픽셀의 배경을 제거했습니다.`);}catch(e){status(e.message,true);}finally{busy=false;refresh();}
}
const open=()=>{const kind=fileKind();$(kind==='opt'?'opt-file':kind==='batch'?'batch-files':'file').click();};$('open').onclick=$('empty-open').onclick=open;$('file').onchange=e=>load(e.target.files[0]);const ws=document.querySelector('.workspace');
let dragDepth=0;
const fileDrag=e=>Array.from(e.dataTransfer?.types||[]).includes('Files');
function clearDrag(){dragDepth=0;ws.classList.remove('dragging');}
ws.addEventListener('dragenter',e=>{e.preventDefault();if(!fileDrag(e))return;dragDepth++;if(ready&&!busy)ws.classList.add('dragging');});
ws.addEventListener('dragover',e=>{e.preventDefault();if(!fileDrag(e))return;const allowed=ready&&!busy;e.dataTransfer.dropEffect=allowed?'copy':'none';ws.classList.toggle('dragging',allowed);});
ws.addEventListener('dragleave',e=>{if(!fileDrag(e)&&!dragDepth)return;dragDepth=Math.max(0,dragDepth-1);if(!dragDepth||e.relatedTarget&&!ws.contains(e.relatedTarget))clearDrag();});
ws.addEventListener('drop',e=>{e.preventDefault();clearDrag();if(!ready||busy||!e.dataTransfer?.files.length)return;const kind=fileKind();if(kind)selectWorkspaceFiles(kind,e.dataTransfer?.files);else load(e.dataTransfer?.files[0]);});
// The status bar is not a drop target. Suppress the browser's default file navigation there.
const workspaceFooter=document.querySelector('.workspace-footer');
for(const type of ['dragenter','dragover','drop'])workspaceFooter.addEventListener(type,e=>{
 if(!fileDrag(e)&&!(type==='drop'&&e.dataTransfer?.files.length))return;
 e.preventDefault();clearDrag();if(type!=='drop')e.dataTransfer.dropEffect='none';
});
window.addEventListener('blur',()=>{clearDrag();if(gesture?.brush){gesture=null;drawOverlay();}});
for(const b of document.querySelectorAll('[data-tool]'))b.onclick=()=>{if(busy||tool===b.dataset.tool)return;discardPreview();tool=b.dataset.tool;for(const x of document.querySelectorAll('[data-tool]'))x.setAttribute('aria-pressed',String(x===b));for(const p of document.querySelectorAll('[data-panel]'))p.hidden=p.dataset.panel!==tool;setMode(editorMode());if(!fileKind())paint();};
selectBackgroundTab(backgroundTab);
for(const tab of document.querySelectorAll('[data-bg-tab]'))tab.onclick=()=>{if(busy||tab.dataset.bgTab===backgroundTab)return;discardPreview();setMode('');selectBackgroundTab(tab.dataset.bgTab);};
for(const id of ['brightness','contrast','saturation','tolerance','feather','radius','strength','block','quality'])$(id).oninput=()=>{$(`${id}-value`).value=$(id).value;if(['brightness','contrast','saturation'].includes(id))preview('adjust',adjust(0));else if(['tolerance','feather'].includes(id))preview('background',backgroundParams());else if(id==='block')preview('pixelate',{block:num('block')});};
$('reset-adjust').onclick=()=>discardPreview();
$('key-color').oninput=$('connected').onchange=()=>preview('background',backgroundParams());
$('fill-color').oninput=()=>preview('flatten',{color:$('fill-color').value});
$('background-cancel-preview').onclick=()=>{if(backgroundDraft()&&!busy)discardPreview();};
$('cancel-preview').onclick=()=>{discardPreview();status('미리보기를 취소했습니다.');};
$('compare').onchange=()=>{compare=$('compare').value;if(compare==='before'&&!draft)compare='result';setMode(editorMode());paint();};
for(const id of ['crop-x','crop-y','crop-w','crop-h'])$(id).oninput=()=>{if(compare!=='result'||draft)discardPreview();if(mode!=='crop')setMode('crop');else drawOverlay();};
$('resize-w').oninput=()=>{if($('lock').checked&&history.current)$('resize-h').value=Math.max(1,Math.round(num('resize-w')*history.current.height/history.current.width));};$('resize-h').oninput=()=>{if($('lock').checked&&history.current)$('resize-w').value=Math.max(1,Math.round(num('resize-h')*history.current.width/history.current.height));};
for(const [id,m] of [['crop-select','crop'],['sample','sample'],['erase','erase']])$(id).onclick=()=>{discardPreview();setMode(mode===m?'':m);};
for(const id of ['draw-pen','draw-eraser'])$(id).onclick=()=>{if(busy||!history.current||hasLayers())return;drawingMode=id;discardPreview();setMode(editorMode());};
// The native color picker remains the single source of truth for the brush.
function syncDrawingPalette(){
 const input=$('draw-color'),color=input.value.toLowerCase();
 for(const button of document.querySelectorAll('[data-draw-color]')){
  button.disabled=input.disabled;
  button.setAttribute('aria-pressed',String(button.dataset.drawColor===color));
 }
}
$('draw-color').oninput=$('draw-color').onchange=syncDrawingPalette;
for(const button of document.querySelectorAll('[data-draw-color]'))button.onclick=()=>{
 if(button.disabled||$('draw-color').disabled)return;
 $('draw-color').value=button.dataset.drawColor;
 syncDrawingPalette();
};
$('draw-width').oninput=()=>{$('draw-width-value').value=$('draw-width').value;};
function appendStrokePoint(g,p){const prev=g.points.at(-1);if(p[0]!==prev[0]||p[1]!==prev[1])g.points.push(p);}
function finishDrawing(g,p){
 try{
  if(busy||draft||compare!=='result'||tool!=='draw'||hasLayers()||history.current!==g.base)return;
  appendStrokePoint(g,p);drawOverlay();
  const rect=strokeBounds(g.points,g.base.width,g.base.height,g.brush.width);
  const mask=oc.getImageData(rect.x,rect.y,rect.width,rect.height).data;
  const result=applyDrawingMask(g.base,rect,mask,g.brush);
  gesture=null;
  if(result!==g.base){history.commit(result);paint();status('그리기를 적용했습니다.');}
 }catch(e){status(e.message||'그리기 실패',true);}
 finally{gesture=null;drawOverlay();refresh();}
}
function updateCrop(a,b){const prefix=mode==='object-rect'?'object':'crop';$(prefix+'-x').value=Math.min(a[0],b[0]);$(prefix+'-y').value=Math.min(a[1],b[1]);$(prefix+'-w').value=Math.abs(a[0]-b[0])+1;$(prefix+'-h').value=Math.abs(a[1]-b[1])+1;drawOverlay();}
overlay.onpointerdown=e=>{if(busy||draft||compare!=='result'||!mode||!history.current||gesture||e.button!==0)return;const p=point(e);if(mode==='sample'){const i=4*(p[1]*history.current.width+p[0]);$('key-color').value='#'+Array.from(history.current.pixels.slice(i,i+3),v=>v.toString(16).padStart(2,'0')).join('');preview('background',backgroundParams());return;}let brush;if(isDrawing(mode)){if(hasLayers())return;brush=drawingBrush(mode,num('draw-width'),$('draw-color').value);}overlay.setPointerCapture(e.pointerId);gesture={id:e.pointerId,points:[p],...(brush?{brush,base:history.current}:{})};if(mode==='crop'||mode==='object-rect')updateCrop(p,p);else drawOverlay();};
overlay.onpointermove=e=>{if(gesture?.id!==e.pointerId)return;const p=point(e);if(mode==='crop'||mode==='object-rect')updateCrop(gesture.points[0],p);else if(mode==='layer-drag'){gesture.points=[gesture.points[0],p];drawOverlay();}else if(isDrawing(mode)){appendStrokePoint(gesture,p);drawOverlay();}else if(mode==='erase'&&gesture.points.length<4096){const prev=gesture.points.at(-1);if(p[0]!==prev[0]||p[1]!==prev[1])gesture.points.push(p);drawOverlay();}};
overlay.onpointerup=e=>{if(gesture?.id!==e.pointerId)return;const g=gesture,p=point(e);if(isDrawing(mode)){finishDrawing(g,p);return;}gesture=null;if(mode==='crop'||mode==='object-rect')updateCrop(g.points[0],p);else if(mode==='layer-drag'){const l=layers().find(x=>x.id===selectedLayer);if(l)changeLayers(()=>updateLayer(layers(),l.id,{x:Math.max(-16384,Math.min(16384,l.x+p[0]-g.points[0][0])),y:Math.max(-16384,Math.min(16384,l.y+p[1]-g.points[0][1]))}));}else if(mode==='erase'){if(g.points.length<4096&&(p[0]!==g.points.at(-1)[0]||p[1]!==g.points.at(-1)[1]))g.points.push(p);edit('brush',{points:g.points,radius:num('radius'),strength:num('strength')}).then(()=>{if(tool==='background'&&backgroundTab==='manual')setMode('erase');});}drawOverlay();};overlay.onpointercancel=e=>{if(gesture?.id===e.pointerId){gesture=null;drawOverlay();}};overlay.onlostpointercapture=overlay.onpointercancel;
const adjust=effect=>({brightness:effect?0:num('brightness'),contrast:effect?0:num('contrast'),saturation:effect?0:num('saturation'),effect});
const actions={resize:()=>edit('resize',{width:num('resize-w'),height:num('resize-h'),method:$('resize-method').value}),crop:()=>edit('crop',{x:num('crop-x'),y:num('crop-y'),width:num('crop-w'),height:num('crop-h')}),'rotate-left':()=>edit('rotate',{direction:1}),'rotate-right':()=>edit('rotate',{direction:0}),'flip-h':()=>edit('flip',{direction:2}),'flip-v':()=>edit('flip',{direction:3}),adjust:()=>edit('adjust',adjust(0)),gray:()=>edit('adjust',adjust(1)),sepia:()=>edit('adjust',adjust(2)),invert:()=>edit('adjust',adjust(3)),background:()=>edit('background',backgroundParams()),flatten:()=>edit('flatten',{color:$('fill-color').value}),blur:()=>edit('filter',{mode:0}),sharpen:()=>edit('filter',{mode:1}),pixelate:()=>edit('pixelate',{block:num('block')}),'gaussian':()=>edit('gaussian',{}),'edges':()=>edit('edges',{}),'threshold':()=>edit('threshold',{})};
for(const b of document.querySelectorAll('[data-action]'))b.onclick=actions[b.dataset.action];function travel(redo){if(busy||fileKind()||!history.current)return;if(!(redo?history.future:history.past).length)return;discardPreview();redo?history.redo():history.undo();render();status(redo?'다시 실행했습니다.':'실행 취소했습니다.');}$('undo').onclick=()=>travel(false);$('redo').onclick=()=>travel(true);document.addEventListener('keydown',e=>{if(e.defaultPrevented||e.isComposing||e.keyCode===229)return;if(e.key==='Escape'&&gesture?.brush){gesture=null;drawOverlay();return;}if(e.key==='Escape'&&draft&&!busy&&!$('export-dialog').open){discardPreview();return;}handleShortcut(e,{modal:!!document.querySelector('dialog[open]'),blocked:busy||!ready||!!gesture,fileWorkspace:!!fileKind(),control:$});});
$('fit').onclick=()=>{fit=true;fitCanvas();drawOverlay();};$('actual').onclick=()=>{fit=false;fitCanvas();drawOverlay();};new ResizeObserver(()=>{fitCanvas();drawOverlay();}).observe(area);
function downloadBlob(blob,name){const url=URL.createObjectURL(blob),a=document.createElement('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),30000);}
$('export').onclick=()=>{if(!history.current||busy||draft)return;$('export-name').value=filename+'-edited';syncExportOptions();$('export-dialog').showModal();};$('cancel-export').onclick=()=>$('export-dialog').close();function syncExportOptions(){const mime=$('format').value;$('quality-label').hidden=!lossy(mime);$('jpeg-note').hidden=!opaque(mime);$('target-label').hidden=!lossy(mime);$('target-kib').disabled=!lossy(mime);const policy=exportMetadataPolicy(mime);$('export-strip-metadata').disabled=policy!=='strip';$('export-metadata-note').textContent=policy==='strip'?'출력 파일의 불필요한 메타데이터를 제거합니다. 편집한 이미지는 원본 촬영 정보를 복사하지 않습니다.':policy==='clean'?'이 형식은 편집된 픽셀과 필수 구조 정보만 저장합니다.':'AVIF는 별도 메타데이터 제거를 지원하지 않습니다. 원본 촬영 정보는 복사하지 않습니다.';}
$('format').onchange=syncExportOptions;
$('export-form').onsubmit=async e=>{e.preventDefault();if(busy||!history.current||draft)return;busy=true;refresh();$('export-dialog').close();status('내보내는 중…');try{const mime=$('format').value,target=!lossy(mime)||!$('target-kib').value?null:num('target-kib')*1024;const removeMetadata=!$('export-strip-metadata').disabled&&$('export-strip-metadata').checked;const encoded=await encodeRaster(composite(history.current),mime,num('quality'),target);const blob=await stripExportMetadata(encoded.blob,mime,removeMetadata),quality=encoded.quality;const name=safeName($('export-name').value.trim().replace(/\.(png|jpe?g|webp|avif|bmp|tiff?)$/i,''));downloadBlob(blob,`${name}.${FORMATS[mime]}`);status(`이미지 다운로드: ${(blob.size/1024).toFixed(1)} KiB${lossy(mime)?` · 품질 ${quality}%`:''}`);}catch(err){status(err.message,true);}finally{busy=false;refresh();}};
function refreshExtras(disabled,has){$('layer-block-note').hidden=!hasLayers()||['layers','batch','optimize','project'].includes(tool);$('layer-controls').disabled=disabled||!has;$('layer-properties').disabled=!layers().some(l=>l.id===selectedLayer);for(const id of ['layer-up','layer-down','layer-toggle','layer-delete'])$(id).disabled=!layers().some(l=>l.id===selectedLayer);$('layer-merge').disabled=!hasLayers();$('batch-mode').disabled=$('batch-files').disabled=$('batch-format').disabled=$('batch-max').disabled=$('batch-quality').disabled=disabled;$('batch-run').disabled=disabled||!fileViews.batch.length;$('batch-cancel').hidden=!batchJob;$('opt-file').disabled=$('opt-mode').disabled=busy;$('opt-run').disabled=disabled||!fileViews.opt.length;$('opt-cancel').hidden=!optJob;$('opt-cancel').disabled=!!optJob?.cancelled;}
function syncLayers(){const list=$('layer-list'),ls=layers();if(!ls.some(l=>l.id===selectedLayer))selectedLayer=ls.at(-1)?.id??null;list.replaceChildren(...ls.slice().reverse().map(l=>{const opt=document.createElement('option');opt.value=String(l.id);opt.textContent=`${l.visible?'':'[숨김] '}${l.name}${l.kind==='text'||l.kind==='watermark'?' · '+l.text.slice(0,35):''}`;return opt;}));if(selectedLayer!==null)list.value=String(selectedLayer);const l=ls.find(l=>l.id===selectedLayer);if(l){for(const key of fields) $('layer-'+key).value=String(l[key]);$('layer-text').value=l.text;$('layer-color').value=l.color;const text=l.kind==='text'||l.kind==='watermark';$('layer-text-label').hidden=$('layer-fontSize-label').hidden=!text;$('layer-height-label').hidden=text;$('layer-color-label').hidden=l.kind==='image';}refresh();}
function changeLayers(fn){if(busy||!history.current)return;try{const next=validateLayers(fn());discardPreview();history.commit({...history.current,layers:next});render();status('레이어를 변경했습니다.');}catch(e){status(e.message,true);}}
function addLayer(kind,image){changeLayers(()=>{const im=history.current,l=newLayer(kind,++layerId,im.width,im.height,image);const next=validateLayers([...layers(),l]);selectedLayer=l.id;return next;});}
for(const kind of ['text','watermark','rect','ellipse'])$('layer-add-'+kind).onclick=()=>addLayer(kind);
$('layer-add-image').onclick=()=>$('layer-file').click();$('layer-file').onchange=async()=>{const f=$('layer-file').files[0];if(!f||busy||!history.current)return;busy=true;refresh();let image;try{image=await decodeFile(f);}catch(e){status(e.message,true);}finally{busy=false;$('layer-file').value='';refresh();}if(image)addLayer('image',image);};
$('layer-list').onchange=()=>{selectedLayer=Number($('layer-list').value);setMode('');syncLayers();};
$('layer-up').onclick=()=>changeLayers(()=>moveLayer(layers(),selectedLayer,1));$('layer-down').onclick=()=>changeLayers(()=>moveLayer(layers(),selectedLayer,-1));$('layer-delete').onclick=()=>changeLayers(()=>layers().filter(l=>l.id!==selectedLayer));$('layer-toggle').onclick=()=>changeLayers(()=>updateLayer(layers(),selectedLayer,{visible:!layers().find(l=>l.id===selectedLayer).visible}));
$('layer-update').onclick=()=>changeLayers(()=>updateLayer(layers(),selectedLayer,{...Object.fromEntries(fields.map(k=>[k,num('layer-'+k)])),text:$('layer-text').value,color:$('layer-color').value}));$('layer-drag').onclick=()=>{if(selectedLayer!==null){discardPreview();setMode(mode==='layer-drag'?'':'layer-drag');}};
$('layer-merge').onclick=()=>{if(!hasLayers()||busy)return;try{const im=composite(history.current);history.commit(im);selectedLayer=null;render();status('표시된 레이어를 합쳤습니다. 숨긴 레이어도 제거됩니다. 실행 취소할 수 있습니다.');}catch(e){status(e.message,true);}};
// The file workspaces own only input files and small preview canvases. They never
// replace history.current. One decode at a time limits temporary raster memory.
function syncFileWorkspace(disabled,has){
 const kind=fileKind(),view=workspaceView(kind,has,kind?fileViews[kind].length:0);
 $('empty').hidden=view!=='empty';area.hidden=view!=='canvas';
 $('image-info').hidden=$('preview-state').hidden=!!kind;
 $('file-info').hidden=!kind;document.querySelector('.workspace-actions').hidden=!!kind;
 $('open').textContent=kind?'이미지 선택':'이미지 열기';
 for(const k of ['opt','batch']){
  $(k+'-workspace').hidden=k!==view;
  for(const suffix of ['choose','choose-center'])$(k+'-'+suffix).disabled=disabled;
  $(k+'-clear').disabled=disabled||!fileViews[k].length;
 }
 if(kind){$('file-info').textContent=fileSummary(kind);void pumpThumbnails();}
}
function fileSummary(kind){
 const items=fileViews[kind];return items.length?`${items.length}개 이미지 · ${fileSizeLabel(items.reduce((n,item)=>n+item.file.size,0))}`:'선택한 이미지 없음';
}
function selectWorkspaceFiles(kind,files){
 if(busy||!ready)return;
 let selected;const error=$(kind+'-selection-error');
 try{selected=workspaceFiles(kind,files);}catch(e){error.textContent=e.message;error.hidden=false;status(e.message,true);return;}
 error.hidden=true;error.textContent='';
 const grid=$(kind+'-cards');grid.replaceChildren();
 fileViews[kind]=selected.map(file=>{
  const card=document.createElement('article');card.className='file-card';card.setAttribute('role','listitem');
  const frame=document.createElement('div');frame.className='file-thumbnail';
  const thumb=document.createElement('canvas');thumb.hidden=true;thumb.setAttribute('aria-label','이미지 미리보기');
  const placeholder=document.createElement('span');placeholder.textContent='미리보기 준비 중';frame.append(thumb,placeholder);
  const name=document.createElement('strong');name.className='file-name';name.textContent=file.name;name.title=file.name;
  const info=document.createElement('span');info.className='file-details';info.textContent=fileSizeLabel(file.size);
  const result=document.createElement('div');result.className='file-card-result';result.hidden=true;
  card.append(frame,name,info,result);grid.append(card);
  return {file,thumb,placeholder,info,result,loaded:false};
 });
 grid.hidden=!selected.length;
 $(kind+'-selection').textContent=fileSummary(kind);
 const label=$(kind+'-file-label');label.textContent=kind==='opt'&&selected.length?`${selected[0].name} · ${fileSizeLabel(selected[0].size)}`:fileSummary(kind);
 if(kind==='opt')resetOptimization();else{for(const id of ['batch-errors','batch-results'])$(id).replaceChildren();$('batch-status').textContent='';}
 refresh();
}
async function pumpThumbnails(){
 if(thumbnailRunning||busy)return;
 thumbnailRunning=true;
 try{
  while(!busy&&fileKind()){
   const kind=fileKind(),item=fileViews[kind].find(x=>!x.loaded);
   if(!item)break;item.loaded=true;
   try{
    const im=await decodeFile(item.file);
    if(!fileViews[kind].includes(item))continue;
    const cap=kind==='opt'?1200:192,scale=Math.min(1,cap/Math.max(im.width,im.height));
    const source=document.createElement('canvas');source.width=im.width;source.height=im.height;
    source.getContext('2d').putImageData(new ImageData(im.pixels,im.width,im.height),0,0);
    item.thumb.width=Math.max(1,Math.round(im.width*scale));item.thumb.height=Math.max(1,Math.round(im.height*scale));
    item.thumb.getContext('2d').drawImage(source,0,0,item.thumb.width,item.thumb.height);source.width=source.height=0;
    item.info.textContent=`${fileSizeLabel(item.file.size)} · ${im.width} × ${im.height} px`;
    item.thumb.hidden=false;item.placeholder.hidden=true;
   }catch{item.placeholder.textContent='미리보기 없음';}
   // Allow user input / rendering between files.
   await new Promise(resolve=>setTimeout(resolve,0));
  }
 }finally{thumbnailRunning=false;}
}
for(const kind of ['opt','batch']){
 const input=$(kind==='opt'?'opt-file':'batch-files');
 for(const suffix of ['choose','choose-center'])$(kind+'-'+suffix).onclick=()=>input.click();
 input.onchange=()=>{selectWorkspaceFiles(kind,input.files);input.value='';};
 $(kind+'-clear').onclick=()=>{input.value='';selectWorkspaceFiles(kind,[]);};
}
function cardResult(item,message){item.result.textContent=message;item.result.hidden=!message;}
function showOptimizationSavings(savings,exact){
 const panel=$('opt-result');
 panel.dataset.reduced=String(savings.reduced);
 $('opt-result-percent').textContent=savings.percentLabel;
 $('opt-result-saved').textContent=savings.savedLabel;
 $('opt-result-original').textContent=savings.original;
 $('opt-result-size').textContent=savings.optimized;
 $('opt-result-detail').textContent=exact?'픽셀 일치':'고품질 압축';
 $('opt-result-bar').value=savings.percent;
 panel.hidden=false;
}
// Standalone optimization never changes the committed editor image or history.
function resetOptimization(){for(const item of fileViews.opt)cardResult(item,''); $('opt-result').hidden=true;$('opt-status').textContent='';refresh(); }
$('opt-mode').onchange=resetOptimization;
$('opt-cancel').onclick=()=>{if(optJob){optJob.cancelled=true;$('opt-status').textContent='취소 중…';refresh();}};
$('opt-run').onclick=async()=>{
 const item=fileViews.opt[0],file=item?.file;if(busy||!ready||!file)return;
 const mode=$('opt-mode').value,job={cancelled:false};optJob=job;busy=true;resetOptimization();$('opt-progress').hidden=false;$('opt-status').textContent='이미지를 최적화하는 중…';
 try{
  // Let the browser paint the busy state before potentially expensive work.
  await new Promise(resolve=>setTimeout(resolve,0));
  const result=await optimizeFile(file,mode,{cancelled:()=>job.cancelled});
  if(job.cancelled)return;
  const name=safeName(file.name.replace(/\.[^.]+$/,''))+'-optimized.'+FORMATS[result.mime];
  const savings=optimizationSavings(file.size,result.blob.size);
  downloadBlob(result.blob,name);
  showOptimizationSavings(savings,result.exact);$('opt-status').textContent='최적화한 이미지를 다운로드했습니다.';
 }catch(e){if(!job.cancelled){$('opt-status').textContent=e.message||'최적화 실패';cardResult(item,$('opt-status').textContent);}}
 finally{if(job.cancelled)$('opt-status').textContent='취소했습니다. 파일을 저장하지 않았습니다.';optJob=null;busy=false;$('opt-progress').hidden=true;refresh();}
};
$('batch-mode').onchange=()=>{const convert=$('batch-mode').value==='convert';$('batch-convert-controls').hidden=!convert;$('batch-opt-note').hidden=convert;$('batch-run').textContent=convert?'변환 후 ZIP 저장':'최적화 후 ZIP 저장';};$('batch-format').onchange=()=>{$('batch-quality-label').hidden=!lossy($('batch-format').value);};$('batch-cancel').onclick=()=>{if(batchJob){batchJob.cancelled=true;$('batch-status').textContent='현재 파일 처리가 끝나면 취소합니다.';}};
$('batch-run').onclick=async()=>{if(busy||!ready)return;const mode=$('batch-mode').value,items=fileViews.batch,files=items.map(item=>item.file),mime=$('batch-format').value,max=$('batch-max').value?num('batch-max'):null,quality=num('batch-quality');if(!files.length||files.length>50){$('batch-status').textContent='1~50개의 파일을 선택하세요.';return;}if(mode==='convert'&&(max!==null&&(!Number.isInteger(max)||max<1||max>8192)||lossy(mime)&&(!Number.isInteger(quality)||quality<10||quality>100))){ $('batch-status').textContent='크기 또는 품질 설정을 확인하세요.';return; }const job={cancelled:false},entries=[],used=new Set();let bytes=0;batchJob=job;busy=true;discardPreview();refresh();$('batch-progress').hidden=false;$('batch-progress').value=0;$('batch-errors').replaceChildren();$('batch-results').replaceChildren();let inputBytes=0;for(const item of items)cardResult(item,'대기 중');try{await live.drain();for(let i=0;i<files.length&&!job.cancelled;i++){const f=files[i],item=items[i];cardResult(item,'처리 중…');$('batch-status').textContent=`${i+1}/${files.length} · ${f.name}`;try{if(mode!=='convert'){const result=await optimizeFile(f,mode,{cancelled:()=>job.cancelled});if(job.cancelled)break;if(bytes+result.blob.size>BATCH_LIMIT)throw Error('출력 용량 제한 초과');entries.push({name:uniqueName(f.name,result.mime,used),blob:result.blob});bytes+=result.blob.size;inputBytes+=f.size;const li=document.createElement('li');li.textContent=`${f.name}: ${(f.size/1024).toFixed(1)} → ${(result.blob.size/1024).toFixed(1)} KiB · ${result.exact?'픽셀 일치':'고품질 압축'} · ${((1-result.blob.size/f.size)*100).toFixed(1)}% 절감`;$('batch-results').append(li);cardResult(item,`${fileSizeLabel(f.size)} → ${fileSizeLabel(result.blob.size)} · ${result.exact?'픽셀 일치':'고품질 압축'}`);}else{let im=await decodeFile(f);if(max!==null){const [width,height]=fitSize(im.width,im.height,max);if(width!==im.width||height!==im.height)im=await request('resize',im,{width,height,method:'quality'});}if(job.cancelled)break;const {blob}=await encodeRaster(im,mime,lossy(mime)?quality:90);if(bytes+blob.size>BATCH_LIMIT)throw Error('출력 용량 제한 초과');entries.push({name:uniqueName(f.name,mime,used),blob});bytes+=blob.size;cardResult(item,`${fileSizeLabel(f.size)} → ${fileSizeLabel(blob.size)} · 변환 완료`);}}catch(e){cardResult(item,`실패 · ${e.message}`);const li=document.createElement('li');li.textContent=`${f.name}: ${e.message}`;$('batch-errors').append(li);} $('batch-progress').value=(i+1)/files.length*100;}if(job.cancelled){$('batch-status').textContent='취소했습니다. 파일을 저장하지 않았습니다.';return;}if(!entries.length){$('batch-status').textContent='변환된 파일이 없습니다.';return;}const zip=await zipFiles(entries);if(!job.cancelled){downloadBlob(zip,mode==='convert'?'image-studio-batch.zip':'image-studio-optimized.zip');$('batch-status').textContent=mode==='convert'?`${entries.length}/${files.length}개 변환 완료 · ZIP 저장`:`${entries.length}/${files.length}개 완료 · 전체 ${((1-bytes/inputBytes)*100).toFixed(1)}% 절감 (ZIP 헤더 제외)`; }else $('batch-status').textContent='취소했습니다.';}catch(e){$('batch-status').textContent=e.message;}finally{if(job.cancelled)for(const item of items)cardResult(item,'취소 · 저장하지 않음');batchJob=null;busy=false;refresh();$('batch-progress').hidden=true;}};
void avifAvailable().then(ok=>{for(const id of ['export-avif','batch-avif'])$(id).disabled=!ok;}).catch(()=>{});
function refreshEnhance(disabled,has){
 const active=enhanceOp(draft?.job.op),pending=active&&draft.state==='pending';
 for(const id of ['object-run','object-select','object-x','object-y','object-w','object-h'])$(id).disabled=disabled||!has||hasLayers()||pending;
 $('enhance-actions').hidden=!active||draft.state==='error';$('enhance-apply').disabled=disabled||!active||draft.state!=='ready';$('enhance-apply').hidden=pending;$('enhance-cancel').disabled=disabled;
 $('project-open').disabled=disabled;$('project-save').disabled=disabled||!has||!!draft;
}
$('object-run').onclick=()=>{if(busy||!history.current||hasLayers())return;discardPreview();preview('object-rect',{x:num('object-x'),y:num('object-y'),width:num('object-w'),height:num('object-h')});};
$('object-select').onclick=()=>{const next=mode==='object-rect'?'':'object-rect';discardPreview();setMode(next);};
for(const id of ['object-x','object-y','object-w','object-h'])$(id).oninput=()=>{discardPreview();setMode('object-rect');};
$('enhance-cancel').onclick=()=>discardPreview();$('enhance-apply').onclick=()=>{if(enhanceOp(draft?.job.op)&&draft.state==='ready')edit(draft.job.op,draft.job.params);};
async function openProject(file){if(!file||busy||!ready)return;if(history.current&&!globalThis.confirm('현재 편집을 닫고 프로젝트를 열까요?'))return;busy=true;refresh();status('프로젝트 읽는 중…');try{const project=await decodeProject(file);discardPreview();original=project.original;history.reset(project.current);filename=project.filename;layerId=Math.max(0,...layers().map(l=>l.id));selectedLayer=null;displayed=null;fit=true;render();status('프로젝트를 열었습니다.');}catch(e){status(e.message||'프로젝트 열기 실패',true);}finally{busy=false;refresh();$('project-file').value='';}}
$('project-open').onclick=()=>$('project-file').click();$('project-file').onchange=()=>{const f=$('project-file').files[0];$('project-file').value='';void openProject(f);};
$('project-save').onclick=()=>{if(busy||draft||!history.current)return;try{downloadBlob(encodeProject({original,current:history.current,filename}),safeName(filename)+'.sshimg');status('프로젝트 파일을 저장했습니다.');}catch(e){status(e.message,true);}};
refresh();try{startWorker();await request('ready');ready=true;status('편집 엔진 준비 완료');}catch(e){status(e.message,true);}refresh();
