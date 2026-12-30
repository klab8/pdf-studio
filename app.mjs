import * as pdfjs from './vendor/pdfjs/pdf.min.mjs';
pdfjs.GlobalWorkerOptions.workerSrc = new URL('./vendor/pdfjs/pdf.worker.min.mjs',import.meta.url).href;
const $ = id => document.getElementById(id);
const {PDFDocument,degrees} = window.PDFLib;
const docs = new Map();
let pages=[], selected=new Set(), history=[], nextId=1, busy=false, dragId=null, observer, previewToken=0;
const norm=n=>((n%360)+360)%360;
const buttons=['selectAll','clearSelection','rotateLeft','rotateRight','moveLeft','moveRight','deletePages','undo','save','extract'];
const status=(message='',error=false)=>{$('status').hidden=!message;$('status').textContent=message;$('status').classList.toggle('error',error)};
const snapshot=()=>{history.push({pages:pages.map(p=>({...p})),selected:[...selected]});if(history.length>30)history.shift()};
const cleanSelection=()=>{const ids=new Set(pages.map(p=>p.id));selected=new Set([...selected].filter(id=>ids.has(id)))};
const create=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el};
const pdfOptions=bytes=>({data:bytes.slice(),cMapUrl:new URL('./vendor/pdfjs/cmaps/',import.meta.url).href,cMapPacked:true,standardFontDataUrl:new URL('./vendor/pdfjs/standard_fonts/',import.meta.url).href,wasmUrl:new URL('./vendor/pdfjs/wasm/',import.meta.url).href,iccUrl:new URL('./vendor/pdfjs/iccs/',import.meta.url).href,isEvalSupported:false,enableXfa:false});
function sync(){
 cleanSelection();
 const total=pages.length,n=selected.size;
 $('pagePill').textContent=total+' ページ';$('summary').textContent=total+' ページ';$('selectedSummary').textContent=n+' ページ選択中';
 $('subtitle').textContent=total?'ページを選択して編集。ドラッグまたは前へ・後ろへで並べ替え。':'PDFを追加して編集を始めよう。';
 $('empty').hidden=total>0||busy;
 for(const id of buttons)$(id).disabled=busy||({selectAll:!total||n===total,clearSelection:!n,undo:!history.length,save:!total,extract:!n}[id]??!n);
 for(const id of ['addTop','addSide','addEmpty','demo'])$(id).disabled=busy;
 $('filename').disabled=busy;
 document.querySelectorAll('.page').forEach(el=>{const yes=selected.has(Number(el.dataset.id));el.classList.toggle('selected',yes);el.querySelector('.check').checked=yes});
}
function setBusy(value){busy=value;sync()}
function renderSources(){
 const ids=[...new Set(pages.map(p=>p.source))];$('fileCount').textContent=ids.length+' 件';$('sources').replaceChildren();
 for(const id of ids){const doc=docs.get(id);const el=create('div','source');el.append(create('span','source-icon','PDF'));const data=create('div');data.append(create('strong','',doc.name),create('small','',pages.filter(p=>p.source===id).length+' ページ'));el.append(data);
 const b=create('button','','×');b.title='このPDFのページをすべて削除';b.setAttribute('aria-label',doc.name+' を削除');b.onclick=()=>{if(busy)return;snapshot();pages=pages.filter(p=>p.source!==id);render();status('ファイルのページを削除しました。')};el.append(b);$('sources').append(el)}
}
async function draw(page,box,large=false){
 const doc=docs.get(page.source);
 try{
 const pdf=await doc.view;const src=await pdf.getPage(page.index+1);
 const base=src.getViewport({scale:1,rotation:norm(src.rotate+page.turn)});
 const width=large?Math.min(innerWidth*.82,700):280,height=large?900:360;
 const scale=Math.min(width/base.width,height/base.height,large?2:1.5);
 const viewport=src.getViewport({scale,rotation:norm(src.rotate+page.turn)});
 const canvas=create('canvas');canvas.width=Math.max(1,Math.ceil(viewport.width));canvas.height=Math.max(1,Math.ceil(viewport.height));
 await src.render({canvas,canvasContext:canvas.getContext('2d'),viewport}).promise;
 if(box.isConnected)box.replaceChildren(canvas);
 }catch(e){if(box.isConnected)box.replaceChildren(create('span','fallback','プレビューを表示できません。PDFの保存は試せます。'))}
}
function render(){
 const retained=new Set(pages.map(p=>p.source));
 for(const h of history)for(const p of h.pages)retained.add(p.source);
 for(const [id,doc] of docs)if(!retained.has(id)){docs.delete(id);doc.view.then(v=>v.destroy()).catch(()=>{})}
 observer?.disconnect();
 observer=new IntersectionObserver((entries,current)=>{for(const e of entries){if(e.isIntersecting&&e.target.isConnected){current.unobserve(e.target);const p=pages.find(p=>p.id===Number(e.target.parentElement.dataset.id));if(p)draw(p,e.target)}}},{rootMargin:'200px'});
 $('pages').replaceChildren();renderSources();
 for(const [index,p] of pages.entries()){
  const el=create('article','page');el.dataset.id=p.id;el.draggable=true;
  const thumb=create('div','thumb');thumb.append(create('span','fallback','読込中…'));
  const check=create('input','check');check.type='checkbox';check.setAttribute('aria-label','ページ '+(index+1)+' を選択');check.onclick=e=>{e.stopPropagation();toggle(p.id)};
  const grip=create('span','grip','⠿');grip.title='ドラッグで移動';grip.setAttribute('aria-hidden','true');
  const info=create('div','page-info');const meta=create('div');meta.append(create('strong','','ページ '+(index+1)),create('small','',docs.get(p.source).name+' · '+(p.index+1)));
  const preview=create('button','preview-btn','拡大');preview.onclick=e=>{e.stopPropagation();openPreview(p,index)};info.append(meta,preview);el.append(thumb,check,grip,info);
  el.onclick=()=>toggle(p.id);
  el.ondragstart=e=>{if(busy){e.preventDefault();return}dragId=p.id;e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(p.id))};
  el.ondragover=e=>{if(dragId!==null&&dragId!==p.id){e.preventDefault();e.dataTransfer.dropEffect='move';el.classList.add('dragover')}};
  el.ondragleave=()=>el.classList.remove('dragover');
  el.ondrop=e=>{if(dragId===null)return;e.preventDefault();e.stopPropagation();el.classList.remove('dragover');const from=pages.findIndex(x=>x.id===dragId),to=pages.findIndex(x=>x.id===p.id);dragId=null;if(from<0||to<0||from===to)return;snapshot();const [m]=pages.splice(from,1);pages.splice(to,0,m);render();status('ページを移動しました。')};
  el.ondragend=()=>{dragId=null;document.querySelectorAll('.dragover').forEach(x=>x.classList.remove('dragover'))};
  $('pages').append(el);observer.observe(thumb);
 }
 sync();
}
function toggle(id){if(busy)return;selected.has(id)?selected.delete(id):selected.add(id);sync()}
async function openPreview(p,index){if(busy)return;const token=++previewToken;$('previewTitle').textContent='ページ '+(index+1);const host=create('div');host.append(create('span','fallback','読込中…'));$('previewBody').replaceChildren(host);$('preview').showModal();await draw(p,host,true);if(token!==previewToken)host.remove()}
$('closePreview').onclick=()=>{$('preview').close();previewToken++};
$('preview').onclick=e=>{if(e.target===$('preview'))$('preview').close()};
const MiB=1024*1024;
const limits={single:25*MiB,total:50*MiB,pages:300,batch:30};
async function importFiles(files){
 if(busy||!files.length)return;
 if(files.length>limits.batch){status('一度に追加できるのは30ファイルまでです。',true);return}
 let bytesUsed=0, pagesUsed=0;
 for(const doc of docs.values()){bytesUsed+=doc.size;pagesUsed+=doc.count}
 setBusy(true);status('PDFを読み込んでいます…');let added=0;const errors=[];let saved=false;
 for(const file of files){
  try{
   if(!/\.pdf$/i.test(file.name)&&file.type!=='application/pdf')throw Error('PDF形式ではありません');
   if(file.size>limits.single){errors.push(file.name+'：25 MiBを超えています');continue}
   if(bytesUsed+file.size>limits.total){errors.push(file.name+'：履歴を含めて合計50 MiBまでです');continue}
   if(pagesUsed>=limits.pages){errors.push(file.name+'：履歴を含めて300ページまでです');continue}
   const data=new Uint8Array(await file.arrayBuffer());const edit=await PDFDocument.load(data);
   const count=edit.getPageCount();if(!count)throw Error('ページがありません');
   if(!Number.isSafeInteger(count)||count<1||pagesUsed+count>limits.pages){errors.push(file.name+'：履歴を含めて300ページまでです');continue}
   const id=nextId++;
   const view=pdfjs.getDocument(pdfOptions(data)).promise;view.catch(()=>{});
   docs.set(id,{name:file.name,edit,view,count,size:file.size});bytesUsed+=file.size;pagesUsed+=count;
   if(!saved){snapshot();saved=true}
   for(let i=0;i<count;i++)pages.push({id:nextId++,source:id,index:i,turn:0});
   added+=count;
  }catch(e){errors.push(file.name+'：'+(/encrypt|password/i.test(e.message)?'パスワード保護されたPDFには未対応です':'読み込みできません'))}
 }
 setBusy(false);render();status([added?added+' ページを追加しました。':'',...errors].filter(Boolean).join(' / '),errors.length>0);
}
for(const id of ['addTop','addSide','addEmpty'])$(id).onclick=()=>$('picker').click();
$('picker').onchange=()=>{const files=[...$('picker').files];$('picker').value='';importFiles(files)};
let dragDepth=0;
document.addEventListener('dragenter',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();dragDepth++;document.body.classList.add('drop-active')}});
document.addEventListener('dragover',e=>{if(e.dataTransfer.types.includes('Files')){e.preventDefault();e.dataTransfer.dropEffect='copy'}});
document.addEventListener('dragleave',e=>{if(e.dataTransfer.types.includes('Files')&&--dragDepth<=0){dragDepth=0;document.body.classList.remove('drop-active')}});
document.addEventListener('drop',e=>{if(e.dataTransfer.files.length){e.preventDefault();dragDepth=0;document.body.classList.remove('drop-active');importFiles([...e.dataTransfer.files])}});
$('selectAll').onclick=()=>{selected=new Set(pages.map(p=>p.id));sync()};
$('clearSelection').onclick=()=>{selected.clear();sync()};
function rotate(delta){if(busy||!selected.size)return;snapshot();pages=pages.map(p=>selected.has(p.id)?{...p,turn:norm(p.turn+delta)}:p);render();status('選択ページを回転しました。')}
$('rotateLeft').onclick=()=>rotate(-90);$('rotateRight').onclick=()=>rotate(90);
function move(dir){if(busy||!selected.size)return;const before=pages.map(p=>p.id).join(',');const next=pages.slice();if(dir<0){for(let i=1;i<next.length;i++)if(selected.has(next[i].id)&&!selected.has(next[i-1].id))[next[i-1],next[i]]=[next[i],next[i-1]]}else{for(let i=next.length-2;i>=0;i--)if(selected.has(next[i].id)&&!selected.has(next[i+1].id))[next[i+1],next[i]]=[next[i],next[i+1]]}if(before===next.map(p=>p.id).join(','))return;snapshot();pages=next;render();status('選択ページを移動しました。')}
$('moveLeft').onclick=()=>move(-1);$('moveRight').onclick=()=>move(1);
$('deletePages').onclick=()=>{if(busy||!selected.size)return;snapshot();pages=pages.filter(p=>!selected.has(p.id));selected.clear();render();status('選択ページを削除しました。')};
$('undo').onclick=()=>{if(busy||!history.length)return;const state=history.pop();pages=state.pages;selected=new Set(state.selected);render();status('変更を元に戻しました。')};
async function save(selectionOnly){
 const targets=pages.filter(p=>!selectionOnly||selected.has(p.id));if(!targets.length||busy)return;
 setBusy(true);status('PDFを書き出しています…');
 try{
 const out=await PDFDocument.create();const grouped=new Map();
 for(const p of targets){if(!grouped.has(p.source))grouped.set(p.source,[]);grouped.get(p.source).push(p)}
 const copied=new Map();
 for(const [id,group] of grouped){const copies=await out.copyPages(docs.get(id).edit,group.map(p=>p.index));group.forEach((p,i)=>copied.set(p.id,copies[i]))}
 for(const p of targets){const page=copied.get(p.id);page.setRotation(degrees(norm(page.getRotation().angle+p.turn)));out.addPage(page)}
 const bytes=await out.save();const blob=new Blob([bytes],{type:'application/pdf'});const url=URL.createObjectURL(blob);const a=create('a');let name=$('filename').value.trim().replace(/[\\/:*?"<>|]/g,'_').replace(/\.pdf$/i,'')||'edited-document';a.download=name+(selectionOnly?'-selected':'')+'.pdf';a.href=url;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),60000);status(targets.length+' ページのPDFを出力しました。');
 }catch(e){status('PDFの書き出しに失敗しました。ファイルや端末の空きメモリを確認してください。',true)}finally{setBusy(false)}
}
$('demo').onclick=async()=>{
 if(busy)return;
 try {
  const demo=await PDFDocument.create();
  const font=await demo.embedFont(window.PDFLib.StandardFonts.HelveticaBold);
  for(let i=1;i<=3;i++){
   const p=demo.addPage([595,842]);
   p.drawRectangle({x:0,y:692,width:595,height:150,color:window.PDFLib.rgb(.08,.30,.29)});
   p.drawText('PDF STUDIO',{x:45,y:760,size:28,font,color:window.PDFLib.rgb(1,1,1)});
   p.drawText('Sample page '+i,{x:45,y:620,size:32,font});
   for(let j=0;j<5;j++)p.drawRectangle({x:45,y:550-j*40,width:450-j*35,height:8,color:window.PDFLib.rgb(.83,.87,.86)});
   p.drawText(String(i),{x:280,y:45,size:18,font});
  }
  await importFiles([new File([await demo.save()],'sample.pdf',{type:'application/pdf'})]);
 }catch(e){status('サンプルの生成に失敗しました。',true)}
};
$('save').onclick=()=>save(false);$('extract').onclick=()=>save(true);
render();

// KLAB8 public links. No input or result is included in a share URL.
;(()=>{
 const host=document.querySelector('#empty');
 if(!host)return;
 const url='https://klab8.github.io/pdf-studio/';
 const name=document.title.split(/[｜|]/)[0].trim();
 const make=(tag,label,parent)=>{
  const el=document.createElement(tag);
  el.textContent=label;
  if(tag==='button')el.type='button';
  parent.append(el);return el
 };
 const open=make('button','URLを共有',host);
 open.className='kl-share';open.setAttribute('aria-haspopup','dialog');
 const box=make('dialog','',document.body);
 box.id='kl-links';box.setAttribute('aria-labelledby','kl-title');
 const close=make('button','閉じる',box);close.onclick=()=>box.close();
 make('h2','公開URLを共有',box).id='kl-title';
 make('p','入力内容や結果は共有されません。',box);
 const field=make('input','',box);field.readOnly=true;field.value=url;field.setAttribute('aria-label','公開URL');
 const row=make('div','',box);
 const copy=make('button','コピー',row);
 for(const [label,prefix] of [['X','https://twitter.com/intent/tweet?url='],['LINE','https://social-plugins.line.me/lineit/share?url=']]){
  const a=make('a',label,row);a.href=prefix+encodeURIComponent(url);a.target='_blank';a.rel='noopener noreferrer'
 }
 const status=make('p','',box);status.setAttribute('role','status');
 copy.onclick=async()=>{try{await navigator.clipboard.writeText(url);status.textContent='コピーしました。'}catch{field.select();status.textContent='選択したURLをコピーしてください。'}};
 const show=()=>{status.textContent='';box.showModal()};
 open.onclick=show;

})();
