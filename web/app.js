"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const local = !inBrowser;
const prompts = ["Comment calculer la marge totale ?", "WHERE ou HAVING ?", "Dijsktra", "Recette des crêpes"];
const citation = h => h.name + " · p. " + h.page + " · § " + h.block + (h.ocr?" · OCR":"");
const quoteText = h => "« " + h.text + " »\n— " + citation(h);
let privateMode = false, docs = [], hits = [], generation = 0, lastQuestion = "";
let fileUrl = null;
const message = text => { $("notice").textContent = text; };

async function api(path, method="GET", body) {
  const headers = {"X-PageSource":"1"};
  if (typeof body === "string") headers["Content-Type"]="application/json";
  const res = await fetch("/api/"+path, {method, headers, body});
  if (!res.ok) {
    const error = await res.json().catch(()=>({}));
    throw new Error(typeof error.detail === "string" ? error.detail : "Requête impossible. Vérifiez le serveur local.");
  }
  return res;
}
function download(blob,name) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(a.href),10000);
}
function clearFile() {
  if (fileUrl) URL.revokeObjectURL(fileUrl);
  fileUrl = null;
}
function tab(id) {
  for (const b of document.querySelectorAll("nav button")) {
    $(b.dataset.tab).hidden = b.dataset.tab !== id;
    if (b.dataset.tab === id) b.setAttribute("aria-current","page");
    else b.removeAttribute("aria-current");
  }
  if(id==="notes") {
    $("cards").hidden=false;
    refreshCards();
  }
  message("");
}
document.querySelectorAll("nav button").forEach(b=>b.onclick=()=>tab(b.dataset.tab));

function highlighted(text,q) {
  const terms = new Set(words(q).map(correct));
  return text.split(/([\p{L}\p{N}]+)/u).map(w =>
    terms.has(words(w)[0]) ? "<mark>"+esc(w)+"</mark>" : esc(w)).join("");
}
function show(index) {
  const h = hits[index];
  readerVersion++;
  clearFile();
  document.querySelectorAll(".hit").forEach((el,i)=>el.setAttribute("aria-pressed",i===index));
  $("reader").innerHTML = `<div class="citation"><b class="tag">${h.ocr?"OCR · vérifier sur le PDF":"Extrait original"}</b><span>PAGE ${h.page} / ${docs.find(x=>x.id===h.id).pages}</span></div>
    <h2>${esc(h.name)}</h2><blockquote>${highlighted(h.text,lastQuestion)}</blockquote>
    ${coverage(h)}<div class="actions"><button id="pin"></button><button id="copy">Copier la citation</button>
    ${privateMode ? '<button id="original">Consulter le fichier</button>' :
       '<button id="browse">Feuilleter le cours</button>'}</div>
    <div id="source"></div>
    <details><summary>Comment lire ce résultat ?</summary><p>Le score mesure une similarité avec la question. Un extrait peut partager des mots sans répondre au fond. Les citations reprennent le texte extrait, avec des espaces normalisés. Le numéro désigne la page physique du PDF ou la section du texte.</p></details>`;
  pin(h);
  $("reader").dataset.card=cardKey(h);
  $("copy").onclick = async () => {
    try {
      await navigator.clipboard.writeText(quoteText(h));
      $("copy").textContent="Citation copiée";
    } catch { message("Copiez le passage manuellement depuis la fiche."); }
  };
  if (!privateMode) {
    $("browse").onclick = () => {
      $("source").innerHTML = DEMO.rows.filter(r=>r.id===h.id).map(r =>
        `<details ${r.page===h.page?"open":""}><summary>Page ${r.page}</summary><p>${esc(r.text)}</p></details>`).join("");
    };
  } else if (inBrowser) {
    $("original").textContent="Voir la page";
    $("original").onclick = ()=>previewPage(h);
    previewPage(h);
  } else {
    $("source").innerHTML = `<details><summary>Texte complet de la page ${h.page}</summary><p>${esc(h.context)}</p></details>`;
    $("original").onclick = async event => {
      const target=event.currentTarget;
      const version = generation;
      try {
        const response = await api("documents/"+h.id);
        const blob = await response.blob();
        if (version!==generation || hits[index]!==h || !$("original") || $("original")!==target) return;
        clearFile();
        fileUrl = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href=fileUrl+"#page="+h.page;
        a.target="_blank";
        a.rel="noopener noreferrer";
        a.textContent="Ouvrir l’original ↗";
        $("original").replaceWith(a);
      } catch(e) {message(e.message);}
    };
  }
}
function results() {
  clearFile();
  $("save").disabled = !hits.length;
  $("count").textContent = hits.length+" passage"+(hits.length===1?"":"s");
  $("hits").innerHTML = hits.map((h,i) => `<button class="hit" data-row="${i}">
    <span class="citation"><b class="tag">${esc(h.name)} · p. ${h.page}</b><span>${h.score.toFixed(3).replace(".",",")}</span></span>
    <p>${esc(h.text)}</p></button>`).join("");
  if (hits.length) show(0);
  else $("reader").textContent = lastQuestion ?
    ($("strict").checked ? "Aucun passage ne réunit tous les mots clés au seuil demandé. Décochez le filtre ou raccourcissez la question." :
    "Aucun passage suffisamment proche. Essayez un autre terme ou retirez le filtre.") :
    "Posez une question pour retrouver le texte et sa page.";
}
$("hits").onclick = e => {
  const b = e.target.closest(".hit");
  if (b) {
    show(+b.dataset.row);
    if (innerWidth<=820) $("reader").scrollIntoView({block:"start"});
  }
};
$("save").onclick = () => download(new Blob([lastQuestion+"\n\n"+hits.map(quoteText).join("\n\n")],
  {type:"text/plain;charset=utf-8"}),"citations.txt");

async function ask() {
  $("draft").hidden=true;
  $("draft").replaceChildren();
  const question = $("q").value.trim();
  if (!question) {
    generation++;
    $("grid").hidden=false;
    $("submit").disabled=false;
    $("submit").textContent="Rechercher";
    lastQuestion="";
    hits=[];
    results();
    $("comparison").hidden=true;
    return;
  }
  const strict = $("strict").checked;
  const version = ++generation;
  readerVersion++;
  clearFile();
  $("comparison").hidden=true;
  $("comparison").replaceChildren();
  $("comparison").onclick=null;
  delete $("comparison").dataset.query;
  const mode = $("mode").value, document = $("document").value;
  message("");
  $("submit").disabled = true;
  $("grid").hidden = true;
  $("save").disabled = true;
  $("count").textContent="Recherche en cours…";
  $("submit").textContent="Recherche…";
  try {
    const useAI=privateMode && local && $("synthesize").checked;
    const payload = privateMode && local ? await (await api(useAI?"answer":"search","POST",
      JSON.stringify({question,mode,document,strict}))).json() : retrieve(question,mode,document,strict);
    const rows=useAI ? payload.sources : payload;
    if (version!==generation) return;
    hits=rows;
    lastQuestion=question;
    results();
    if(useAI) renderDraft(payload.claims);
    $("grid").hidden=false;
  } catch(e) {
    if (version===generation) message(e.message);
  } finally {
    if(version===generation) {
      $("submit").disabled=false;
      $("submit").innerHTML="Rechercher <span>↵</span>";
    }
  }
}
$("form").onsubmit=e=>{e.preventDefault();ask();};
$("strict").onchange=$("mode").onchange=$("document").onchange=ask;

function shelf() {
  $("scope").textContent = (privateMode?(local?"Base locale":"Session privée"):"Démonstration")+" · "+docs.length+
    " documents · "+docs.reduce((n,d)=>n+d.pages,0)+" pages";
  $("document").innerHTML = '<option value="">Tous les documents</option>'+docs.map(d=>
    `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
  $("shelf").innerHTML=docs.map(d=>`<div class="book"><div><b>${esc(d.name)}</b>
    <p class="sub">${d.pages} page(s) ${d.scanned?.length?" · "+d.scanned.length+" OCR":""} ${d.blank?" · "+d.blank+" sans texte":""}</p></div>
    <button data-filter="${d.id}">Rechercher</button>
    ${privateMode?`<button data-remove="${d.id}">Supprimer</button>`:""}</div>`).join("");
  $("importer").hidden=!privateMode;
  $("ocrOption").hidden=!local;
  $("clear").hidden=!(inBrowser && privateMode && docs.length);
  $("libraryNote").textContent=privateMode && inBrowser ?
    "Lecture dans cet onglet uniquement. Aucun fichier envoyé au serveur. Vos documents disparaissent après rechargement. Les scans nécessitent un OCR." : privateMode ?
    "Stockage SQLite sur cette machine. Utilisez des documents de confiance. Pour les scans, activez la reconnaissance avant de choisir vos fichiers." :
    "Fiches originales de démonstration. Chaque section correspond à une page. Cliquez sur le bouton d’import en haut pour ouvrir votre propre bibliothèque.";
  $("switch").textContent=privateMode?"Voir la démo":local?"Mes documents locaux":pdfAvailable?"＋ Importer mes PDF":"＋ Importer mes TXT";
}
async function setMode(usePrivate) {
  ++generation;
  privateMode=usePrivate;
  $("strict").checked=false;
  $("aiOption").hidden=!(local && privateMode);
  $("synthesize").checked=false;
  $("draft").hidden=true;
  $("draft").replaceChildren();
  docs=[];
  $("comparison").hidden=true;
  $("comparison").replaceChildren();
  $("comparison").onclick=null;
  delete $("comparison").dataset.query;
  corpus=demoCorpus;
  $("mode").innerHTML='<option value="hybrid">Hybride</option><option value="words">Mots exacts</option><option value="bm25">BM25</option>'+
    (privateMode && local?'<option value="semantic">Sémantique · Ollama</option><option value="reader">Sélection IA · Ollama</option>':"");
  $("files").accept=inBrowser && !pdfAvailable?".txt":".pdf,.txt";
  $("examples").innerHTML = privateMode?"":prompts.map((q,i)=>`<button data-prompt="${i}">${esc(q)}</button>`).join("");
  $("q").value=privateMode?"":prompts[0];
  $("submit").disabled=false;
  $("submit").innerHTML="Rechercher <span>↵</span>";
  hits=[];lastQuestion="";
  $("grid").hidden=false;
  results();
  shelf();
  tab(privateMode?"library":"search");
  try {
    const rows=privateMode ? (local ? await (await api("documents")).json() : loadSession()) : DEMO.docs;
    if (privateMode!==usePrivate) return;
    docs=rows;
    shelf();
    if (!privateMode) await ask();
  } catch(e) { message(e.message); }
}
$("switch").onclick=()=>{
  setMode(!privateMode);
};
$("shelf").onclick=async e=>{
  const {filter,remove}=e.target.dataset;
  if (filter) {
    tab("search");
    $("document").value=filter;
    $("q").focus();
    if ($("q").value.trim()) ask();
  }
  if (remove && confirm("Supprimer cette copie locale et son index ?")) {
    try {
      if(local) await api("documents/"+remove,"DELETE");
      else await forgetBrowser(remove);
      forgetCards(remove);
      if(privateMode) await setMode(true);
    } catch(err) { message(err.message); }
  }
};
$("files").onchange=async e=>{
  const files=Array.from(e.target.files), errors=[];
  $("switch").disabled=e.target.disabled=true;
  document.querySelector("nav").inert=true;
  $("importer").setAttribute("aria-busy","true");
  $("shelf").inert=true;
  $("clear").disabled=true;
  let added=0;
  const scan=$("scan").checked;
  for (const file of files) {
    message("Import · "+file.name);
    const form=new FormData();
    form.append("file",file);
    try {
      if(local) await api("documents?scan="+scan,"POST",form);
      else await importBrowser(file);
      added++;
    } catch(err) { errors.push(file.name+" — "+err.message); }
  }
  e.target.value="";
  $("switch").disabled=e.target.disabled=false;
  document.querySelector("nav").inert=false;
  $("importer").removeAttribute("aria-busy");
  $("shelf").inert=false;
  $("clear").disabled=false;
  await setMode(true);
  if(added && !errors.length) {tab("search");$("q").focus();}
  message(added+" document(s) ajouté(s).\n"+errors.join("\n"));
};
function example(q) {
  tab("search");
  $("strict").checked=false;
  $("q").value=q;
  $("document").value="";
  ask();
}
$("examples").onclick=e=>{
  if(e.target.dataset.prompt!==undefined) example(prompts[+e.target.dataset.prompt]);
};
$("metrics").innerHTML=Object.entries(DEMO.metrics).map(([k,r])=>
  `<div class="metric"><span class="tag">${k==="words"?"Mots exacts":k==="bm25"?"BM25":"Hybride"}</span><b>${r.top1} / ${r.n}</b>
  <div class="barTrack"><span style="width:${100*r.top1/r.n}%"></span></div>Premier passage correct<br>MRR@3 · ${r.mrr.toFixed(3)}<br>Questions hors sujet écartées · ${r.negatives-r.false_hits.length} / ${r.negatives}</div>`).join("");
const misses=DEMO.metrics.hybrid.results.filter(r=>r.rank!==1);
$("misses").innerHTML=misses.map((r,i)=>`<button data-miss="${i}">${esc(r.question)} ↗</button>`).join("");
$("misses").onclick=async e=>{
  if(e.target.dataset.miss===undefined)return;
  if(privateMode) await setMode(false);
  $("mode").value="hybrid";
  example(misses[+e.target.dataset.miss].question);
};

$("clear").onclick=async()=>{
  if (!inBrowser || !confirm("Retirer tous les fichiers et leurs fiches de cet onglet ?")) return;
  for(const id of [...sessionDocs.keys()]) {
    await forgetBrowser(id);
    forgetCards(id);
  }
  await setMode(true);
};

const engines = {words:"Mots exacts",hybrid:"Hybride",bm25:"BM25"};
$("compare").onclick=async()=>{
  const question=$("q").value.trim();
  if(!question) { $("q").focus(); return; }
  const strict=$("strict").checked;
  const doc=$("document").value;
  const panel=$("comparison");
  const version=generation;
  if (!panel.hidden && panel.dataset.query===question) {panel.hidden=true;return;}
  panel.dataset.query=question;
  panel.hidden=false;
  panel.textContent="Calcul des classements…";
  try {
    const groups=await Promise.all(Object.entries(engines).map(async ([mode,label])=>{
      const list=privateMode && local ? await (await api("search","POST",
        JSON.stringify({question,mode,document:doc,strict}))).json():retrieve(question,mode,doc,strict);
      return `<div><b>${label}</b>${list.length?list.slice(0,3).map((r,i)=>
        `<button data-engine="${mode}" data-rank="${i}">${i+1}. ${esc(r.name)} · p. ${r.page}
        <small>${esc(r.text.slice(0,75))}…</small></button>`).join(""):"<p>Aucun résultat</p>"}</div>`;
    }));
    if(version!==generation) return;
    panel.innerHTML=`<p>Classements pour « ${esc(question)} ». Sélectionnez un passage pour l’afficher. Les scores des moteurs ont des échelles différentes.</p><div class="columns">${groups.join("")}</div>`;
    panel.onclick=async e=>{
      const button=e.target.closest("[data-engine]");
      if(!button) return;
      $("mode").value=button.dataset.engine;
      $("q").value=question;
      await ask();
      if(hits[+button.dataset.rank]) show(+button.dataset.rank);
    };
  } catch(e) { if(version===generation) panel.textContent=e.message; }
};
$("q").addEventListener("input",()=>{
  ++generation;
  ++readerVersion;
  hits=[];
  lastQuestion="";
  $("grid").hidden=false;
  $("submit").disabled=false;
  $("submit").textContent="Rechercher";
  for(const id of ["comparison","draft"]) {
    $(id).hidden=true;
    $(id).replaceChildren();
  }
  $("comparison").onclick=null;
  delete $("comparison").dataset.query;
  message("");
  results();
});
if (inBrowser && !pdfAvailable) $("files").accept=".txt";
$("files").onfocus=()=>message("");
document.addEventListener("keydown",e=>{
  if($("files").disabled || e.target.matches("input,textarea,select") || e.ctrlKey || e.altKey || e.metaKey)return;
  if (e.key==="/") {
    e.preventDefault();
    tab("search");
    $("q").focus();
    $("q").select();
  }
});

function renderDraft(claims) {
  const box=$("draft");
  box.hidden=false;
  box.innerHTML='<span class="tag">Synthèse IA locale · à vérifier</span>';
  if (!claims.length) {
    box.insertAdjacentHTML("beforeend","<p>Aucune synthèse suffisamment sourcée. Consultez les extraits ci-dessous.</p>");
    return;
  }
  for(const item of claims){
    const source=hits[item.source-1];
    const section=document.createElement("section");
    const explanation=document.createElement("p");
    explanation.textContent=item.statement;
    const excerpt=document.createElement("q");
    excerpt.textContent=item.quote;
    const link=document.createElement("button");
    link.textContent=citation(source);
    link.onclick=()=>{show(item.source-1);$("reader").scrollIntoView();};
    section.append(explanation,excerpt,link);
    box.append(section);
  }
  box.insertAdjacentHTML("beforeend","<p class='sub'>Les citations sont contrôlées mot pour mot. Vérifiez le raisonnement avec les pages indiquées.</p>");
}

const hybrid=DEMO.metrics.hybrid;
const stress=hybrid.unsupported;
$("strictReport").textContent=`Avec « Tous les mots clés », le moteur hybride exige chaque terme significatif dans le même passage. Sur ce corpus, il renvoie un passage pour ${hybrid.strict.unsupported.length} des ${hybrid.distractors} questions pièges. En contrepartie, le premier passage est correct pour ${hybrid.strict.top1} questions sur ${hybrid.n}, contre ${hybrid.top1} sans filtre. Les synonymes peuvent être écartés.`;
$("hardCases").textContent=stress.length+" questions sur "+DEMO.metrics.hybrid.distractors+
  " sans réponse mais proches des cours ont fait remonter un passage en mode hybride. Un résultat pertinent pour le thème peut omettre le fait demandé. Essayez ces exemples.";
for(const q of stress) {
  const b=document.createElement("button");
  b.textContent=q;
  b.onclick=async()=>{
    if(privateMode) await setMode(false);
    $("mode").value="hybrid";
    example(q);
  };
  $("stress").append(b);
}

function coverage(h) {
  const terms=[...new Set(words(lastQuestion))];
  const present=new Set(words(h.text));
  const missing=terms.filter(t=>!present.has(t));
  if(!missing.length || !terms.length) return "";
  return '<div class="coverage"><b>Mots absents de l’extrait</b> · '+
    esc(missing.slice(0,8).join(", "))+(missing.length>8?"…":"")+
    '<p>Vérifiez que la page répond bien à la question. Les variantes et synonymes peuvent aussi expliquer cet écart.</p></div>';
}
