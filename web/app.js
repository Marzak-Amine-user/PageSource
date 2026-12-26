"use strict";
const $ = id => document.getElementById(id);
const esc = s => String(s).replaceAll("&","&amp;").replaceAll("<","&lt;")
  .replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;");
const local = ["localhost","127.0.0.1"].includes(location.hostname) && location.protocol === "http:";
const prompts = ["Comment calculer la marge totale ?", "WHERE ou HAVING ?", "Dijsktra", "Recette des crêpes"];
const citation = h => h.name + " · p. " + h.page + " · ` " + h.block;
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
  clearFile();
  document.querySelectorAll(".hit").forEach((el,i)=>el.setAttribute("aria-pressed",i===index));
  $("reader").innerHTML = `<div class="citation"><b class="tag">Extrait original</b><span>PAGE ${h.page} / ${docs.find(x=>x.id===h.id).pages}</span></div>
    <h2>${esc(h.name)}</h2><blockquote>${highlighted(h.text,lastQuestion)}</blockquote>
    <div class="actions"><button id="copy">Copier la citation</button>
    ${privateMode ? '<button id="original">Consulter le fichier</button>' :
       '<button id="browse">Feuilleter le cours</button>'}</div>
    <div id="source"></div>
    <details><summary>Comment lire ce résultat ?</summary><p>Le score mesure une similarité avec la question. Un extrait peut partager des mots sans répondre au fond. Les citations reprennent le texte extrait, avec des espaces normalisés. Le numéro désigne la page physique du PDF ou la section du texte.</p></details>`;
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
  } else {
    $("source").innerHTML = `<details><summary>Texte complet de la page ${h.page}</summary><p>${esc(h.context)}</p></details>`;
    $("original").onclick = async () => {
      const version = generation;
      try {
        const response = await api("documents/"+h.id);
        const blob = await response.blob();
        if (version!==generation || hits[index]!==h || $("original")?.disabled) return;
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
    "Aucun passage suffisamment proche. Essayez un autre terme ou retirez le filtre." :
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
  const question = $("q").value.trim();
  if (!question) return;
  const version = ++generation;
  const mode = $("mode").value, document = $("document").value;
  message("");
  $("submit").disabled = true;
  $("grid").hidden = true;
  $("save").disabled = true;
  $("count").textContent="Recherche en cours…";
  $("submit").textContent="Recherche…";
  try {
    const rows = privateMode ? await (await api("search","POST",
      JSON.stringify({question,mode,document}))).json() : retrieve(question,mode,document);
    if (version!==generation) return;
    hits=rows;
    lastQuestion=question;
    results();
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
$("mode").onchange=$("document").onchange=ask;

function shelf() {
  $("scope").textContent = (privateMode?"Base locale":"Démonstration")+" · "+docs.length+
    " documents · "+docs.reduce((n,d)=>n+d.pages,0)+" pages";
  $("document").innerHTML = '<option value="">Tous les documents</option>'+docs.map(d=>
    `<option value="${esc(d.id)}">${esc(d.name)}</option>`).join("");
  $("shelf").innerHTML=docs.map(d=>`<div class="book"><div><b>${esc(d.name)}</b>
    <p class="sub">${d.pages} page(s) ${d.blank?" · "+d.blank+" sans texte":""}</p></div>
    <button data-filter="${d.id}">Rechercher</button>
    ${privateMode?`<button data-remove="${d.id}">Supprimer</button>`:""}</div>`).join("");
  $("importer").hidden=!privateMode;
  $("libraryNote").textContent=privateMode ?
    "Stockage SQLite sur cette machine. Utilisez des documents de confiance. Les scans nécessitent un OCR préalable." :
    "Fiches originales de démonstration. Chaque section correspond à une page. L’import de documents privés nécessite le serveur local.";
  $("switch").textContent=privateMode?"Voir la démo":local?"Mes documents locaux":"Installer pour mes PDF ↗";
}
async function setMode(usePrivate) {
  ++generation;
  privateMode=usePrivate;
  docs=[];
  $("mode").innerHTML='<option value="hybrid">Hybride</option><option value="words">Mots exacts</option>'+
    (privateMode?'<option value="semantic">Sémantique · Ollama</option><option value="reader">Sélection IA · Ollama</option>':"");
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
    const rows=privateMode ? await (await api("documents")).json():DEMO.docs;
    if (privateMode!==usePrivate) return;
    docs=rows;
    shelf();
    if (!privateMode) await ask();
  } catch(e) { message(e.message); }
}
$("switch").onclick=()=>{
  if (!local) location.href="https://github.com/Marzak-Amine-user/PageSource#installation";
  else setMode(!privateMode);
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
      await api("documents/"+remove,"DELETE");
      if(privateMode) await setMode(true);
    } catch(err) { message(err.message); }
  }
};
$("files").onchange=async e=>{
  const files=Array.from(e.target.files), errors=[];
  $("switch").disabled=e.target.disabled=true;
  let added=0;
  for (const file of files) {
    message("Import · "+file.name);
    const form=new FormData();
    form.append("file",file);
    try {
      await api("documents","POST",form);
      added++;
    } catch(err) { errors.push(file.name+" — "+err.message); }
  }
  e.target.value="";
  $("switch").disabled=e.target.disabled=false;
  await setMode(true);
  message(added+" document(s) ajouté(s).\n"+errors.join("\n"));
};
function example(q) {
  tab("search");
  $("q").value=q;
  $("document").value="";
  ask();
}
$("examples").onclick=e=>{
  if(e.target.dataset.prompt!==undefined) example(prompts[+e.target.dataset.prompt]);
};
$("metrics").innerHTML=Object.entries(DEMO.metrics).map(([k,r])=>
  `<div class="metric"><span class="tag">${k==="words"?"Mots exacts":"Hybride"}</span><b>${r.top1} / ${r.n}</b>
  Premier passage correct<br>MRR@3 · ${r.mrr.toFixed(3)}<br>Questions hors sujet écartées · ${r.negatives-r.false_hits.length} / ${r.negatives}</div>`).join("");
const misses=DEMO.metrics.hybrid.results.filter(r=>r.rank!==1);
$("misses").innerHTML=misses.map((r,i)=>`<button data-miss="${i}">${esc(r.question)} ↗</button>`).join("");
$("misses").onclick=async e=>{
  if(e.target.dataset.miss===undefined)return;
  if(privateMode) await setMode(false);
  $("mode").value="hybrid";
  example(misses[+e.target.dataset.miss].question);
};
setMode(false);
