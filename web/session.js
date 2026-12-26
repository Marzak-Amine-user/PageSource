"use strict";

// Browser sessions are memory-only. The Python server uses its own SQLite library.
const sessionDocs = new Map();
const inBrowser = document.body.dataset.site === "static";
const pdfAvailable = inBrowser && location.protocol !== "file:";
let sessionIndex = null;
let readerVersion = 0;
const sessionRows = () => [...sessionDocs.values()].flatMap(d=>d.rows);

function chunkPages(name,id,pages) {
  const rows=[];
  pages.forEach((text,i)=>{
    let block=0;
    for (const paragraph of text.split(/\n\s*\n/)) {
      const parts=paragraph.trim().split(/\s+/);
      for (let first=0;first<parts.length;first+=90) {
        const part=parts.slice(first,first+110).join(" ");
        if(words(part).length) rows.push({id,name,page:i+1,block:++block,text:part});
        if(first+110>=parts.length) break;
      }
    }
  });
  return rows;
}

async function parsePdf(buffer,name) {
  if (!pdfAvailable) throw Error("Pour un PDF, ouvrez le site ou lancez le serveur Python.");
  const pdfjs = await import("./vendor/pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc=new URL("./vendor/pdf.worker.min.mjs",location.href).href;
  const task = pdfjs.getDocument({data:buffer, isEvalSupported:false, useWasm:false,
    enableXfa:false, useSystemFonts:true, stopAtErrors:false});
  try {
    const pdf=await task.promise;
    if(pdf.numPages>500) throw Error("Limite de 500 pages par PDF dans le navigateur.");
    const pages=[];
    let size=0;
    for(let n=1;n<=pdf.numPages;n++){
      message(`Lecture de ${name} · page ${n} sur ${pdf.numPages}`);
      const page=await pdf.getPage(n);
      const {items}=await page.getTextContent();
      const text=items.filter(v=>typeof v.str==="string")
        .map(v=>v.str+(v.hasEOL?"\n":" ")).join("").trim();
      size+=text.length;
      if(size>1500000) throw Error("Texte trop long pour le navigateur. Utilisez le serveur local.");
      pages.push(text);
      page.cleanup();
    }
    return {pages,pdf};
  } catch(e) {
    await task.destroy();
    if(e.name==="PasswordException") throw Error("Le PDF est protégé par mot de passe.");
    throw e;
  }
}

async function importBrowser(file) {
  if (!/\.(txt|pdf)$/i.test(file.name)) throw Error("PDF ou TXT requis.");
  if(file.size>20*1024*1024) throw Error("Limite de 20 Mio par fichier.");
  if(sessionDocs.size>=25) throw Error("Limite de 25 documents par session.");
  const raw=await file.arrayBuffer();
  const id=Array.from(new Uint8Array(await crypto.subtle.digest("SHA-256",raw)),
    n=>n.toString(16).padStart(2,"0")).join("");
  if(sessionDocs.has(id) || [...sessionDocs.values()].some(d=>d.name===file.name))
    throw Error("Document ou nom déjà présent.");
  const {pages,pdf}=/\.pdf$/i.test(file.name) ? await parsePdf(raw,file.name) :
    {pages:new TextDecoder("utf-8",{fatal:true}).decode(raw).split("\f")};
  try {
    const size=pages.reduce((n,p)=>n+p.length,0);
    if(pages.length>500 || size+[...sessionDocs.values()].reduce((n,d)=>n+d.size,0)>1500000)
      throw Error("Limite de 500 pages par fichier et 1,5 million de caractères par session.");
    const rows=chunkPages(file.name,id,pages);
    if(!rows.length) throw Error("Aucun texte indexable. Les scans nécessitent un OCR.");
    if(sessionRows().length+rows.length>6000) throw Error("Trop de passages. Utilisez la version locale.");
    sessionDocs.set(id,{id,name:file.name,pages:pages.length,blank:pages.filter(p=>!p.trim()).length,
      content:pages,rows,pdf,size});
    sessionIndex=null;
  } catch(e) {
    await pdf?.destroy();
    throw e;
  }
}

async function forgetBrowser(id) {
  const entry=sessionDocs.get(id);
  sessionDocs.delete(id);
  sessionIndex=null;
  readerVersion++;
  await entry?.pdf?.destroy();
}

function loadSession() {
  if (!sessionIndex) sessionIndex=makeCorpus(sessionRows());
  corpus=sessionIndex;
  return Array.from(sessionDocs.values());
}

async function previewPage(h, number=h.page) {
  const current=++readerVersion;
  const doc=sessionDocs.get(h.id);
  if(!doc) return;
  const panel=$("source");
  panel.innerHTML=`<div class="pageNav"><button id="prev" aria-label="Page précédente" ${number===1?"disabled":""}>←</button>
    <span>Page ${number} / ${doc.pages}</span>
    <button id="next" aria-label="Page suivante" ${number===doc.pages?"disabled":""}>→</button>
    <button id="returnPage" ${number===h.page?"hidden":""}>Revenir à la citation</button></div>
    <div id="paper"></div><details><summary>Texte extrait de la page ${number}</summary>
    <p>${highlighted(doc.content[number-1],lastQuestion)||"Aucun texte sur cette page."}</p></details>`;
  $("prev").onclick=()=>previewPage(h,number-1);
  $("next").onclick=()=>previewPage(h,number+1);
  $("returnPage").onclick=()=>previewPage(h);
  const paper=$("paper");
  if(!doc.pdf) {
    paper.textContent=doc.content[number-1];
    return;
  }
  paper.textContent="Affichage de la page…";
  try {
    const page=await doc.pdf.getPage(number);
    if(current!==readerVersion) return;
    const base=page.getViewport({scale:1});
    const scale=Math.min(1500/base.width,2200/base.height);
    const viewport=page.getViewport({scale});
    const canvas=document.createElement("canvas");
    canvas.width=Math.ceil(viewport.width);
    canvas.height=Math.ceil(viewport.height);
    canvas.setAttribute("aria-label","Page "+number+" de "+doc.name);
    await page.render({canvasContext:canvas.getContext("2d"),viewport}).promise;
    if(current===readerVersion) paper.replaceChildren(canvas);
  } catch {
    paper.textContent="Aperçu indisponible. Le texte extrait reste accessible ci-dessous.";
  }
}
