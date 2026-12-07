// Convert local PDFs into bounded, static image files. No viewer, links, forms or scripting.
const root=new URL('../assets/pdfjs/',import.meta.url);
export const MAX_PDF_BYTES=32*1024*1024, MAX_PDF_PAGES=50;
export function isPdf(file){return file?.type==='application/pdf'||/\.pdf$/i.test(file?.name||'');}
export async function rasterizePdf(file,{maxPages=MAX_PDF_PAGES,maxBytes=256*1024*1024,progress=()=>{}}={}){
 if(!file.size||file.size>MAX_PDF_BYTES)throw Error('PDF-Dateigröße: maximal 32 MiB.');
 const bytes=new Uint8Array(await file.arrayBuffer());
 if(!new TextDecoder().decode(bytes.subarray(0,1024)).includes('%PDF-'))throw Error('Ungültige PDF-Datei.');
 const pdfjs=await import(new URL('pdf.mjs',root).href);
 if(pdfjs.version!=='6.5.438')throw Error('Unerwartete PDF.js-Version.');
 pdfjs.GlobalWorkerOptions.workerSrc=new URL('pdf.worker.mjs',root).href;
 const task=pdfjs.getDocument({data:bytes,isEvalSupported:false,enableScripting:false,enableXfa:false,
  cMapUrl:new URL('cmaps/',root).href,cMapPacked:true,standardFontDataUrl:new URL('standard_fonts/',root).href,
  wasmUrl:new URL('wasm/',root).href,iccUrl:new URL('iccs/',root).href,maxImageSize:16*1024*1024});
 task.onPassword=()=>{void task.destroy();};
 const slides=[];let total=0;
 try{
  const pdf=await task.promise;
  if(pdf.numPages<1||pdf.numPages>Math.min(MAX_PDF_PAGES,maxPages))throw Error('PDF enthält zu viele Seiten (max. 50 bzw. verbleibende Medienplätze).');
  for(let n=1;n<=pdf.numPages;n++){
   progress(n,pdf.numPages);
   const page=await pdf.getPage(n);const original=page.getViewport({scale:1});
   if(!Number.isFinite(original.width)||!Number.isFinite(original.height)||original.width<=0||original.height<=0)throw Error('Ungültige Seitengröße.');
   const viewport=page.getViewport({scale:Math.min(1920/original.width,1080/original.height)});
   const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.floor(viewport.width));canvas.height=Math.max(1,Math.floor(viewport.height));
   try{
    await page.render({canvas,canvasContext:canvas.getContext('2d',{alpha:false}),viewport,annotationMode:pdfjs.AnnotationMode.DISABLE,background:'#fff'}).promise;
    const blob=await new Promise((resolve,reject)=>canvas.toBlob(b=>b?resolve(b):reject(Error('PDF-Seite konnte nicht gespeichert werden.')),'image/webp',0.92));
    total+=blob.size;if(total>maxBytes)throw Error('Speicherlimit für zusätzliche Medien erreicht.');
    const ext=blob.type==='image/webp'?'webp':'png';
    slides.push(new File([blob],file.name.replace(/\.pdf$/i,'')+' – Seite '+n+'.'+ext,{type:blob.type}));
   }finally{canvas.width=canvas.height=0;page.cleanup();}
  }
  return slides;
 }finally{await task.destroy().catch(()=>{});}
}
