"use strict";

const cards = new Map();
let deck = [], missed=[], cursor=0, mastered=0;
const cardKey = (h,personal=privateMode) => [personal?"personal":"demo",h.id,h.page,h.block].join("/");

function pin(h) {
  const key=cardKey(h);
  const button=$("pin");
  function sync() {
    button.textContent=cards.has(key)?"Retirer du carnet":"＋ Ajouter au carnet";
    button.setAttribute("aria-pressed",cards.has(key));
    $("badge").textContent=cards.size || "";
  }
  button.onclick=()=>{
    if(cards.has(key)) cards.delete(key);
    else cards.set(key,{id:h.id,name:h.name,page:h.page,block:h.block,text:h.text,ocr:h.ocr,
      question:lastQuestion,note:"",personal:privateMode});
    refreshCards();
    sync();
  };
  sync();
}
function forgetCards(id) {
  for(const [key,c] of cards) if(c.personal && c.id===id) cards.delete(key);
  refreshCards();
}
function refreshCards() {
  deck=[];
  missed=[];
  $("cards").hidden=false;
  $("quiz").hidden=true;
  $("quiz").replaceChildren();
  $("badge").textContent=cards.size || "";
  $("start").disabled=$("backup").disabled=$("exportNotes").disabled=!cards.size;
  $("cards").innerHTML=Array.from(cards,([key,c])=>
    `<article class="note"><div class="citation"><span class="tag">${esc(citation(c))}</span>
    <button data-drop="${esc(key)}" aria-label="Retirer la fiche">Retirer</button></div>
    <h2>${esc(c.question)}</h2><p>${esc(c.text)}</p>
    <label>Ma note<textarea data-note="${esc(key)}" maxlength="1600" placeholder="Reformuler la notion avec mes mots…">${esc(c.note)}</textarea></label></article>`
  ).join("") || '<div class="empty">Depuis un résultat, cliquez sur « Ajouter au carnet » pour créer une fiche de révision.</div>';
}
$("cards").oninput=e=>{
  const c=cards.get(e.target.dataset.note);
  if(c) c.note=e.target.value;
};
$("cards").onclick=e=>{
  if(!e.target.dataset.drop)return;
  cards.delete(e.target.dataset.drop);
  refreshCards();
  if($("pin") && $("reader").dataset.card===e.target.dataset.drop) {
    $("pin").textContent="＋ Ajouter au carnet";
    $("pin").setAttribute("aria-pressed","false");
  }
};
$("exportNotes").onclick=()=>{
  const text=Array.from(cards.values(),(c,i)=>
    `${i+1}. ${c.question}\n\n${quoteText(c)}${c.note?"\n\nMa note — "+c.note:""}`).join("\n\n──────────\n\n");
  download(new Blob([text],{type:"text/plain;charset=utf-8"}),"PageSource-fiches.txt");
};
function review() {
  const el=$("quiz");
  el.hidden=false;
  $("cards").hidden=true;
  const c=deck[cursor];
  el.innerHTML=`<div class="citation"><b class="tag">Révision · ${cursor} / ${deck.length}</b><button id="leave">Fermer</button></div>
    <progress max="${deck.length}" value="${cursor}"></progress>`;
  $("leave").onclick=()=>{el.hidden=true;$("cards").hidden=false;};
  if(!c) {
    el.insertAdjacentHTML("beforeend",`<h2>${mastered} / ${deck.length} fiches maîtrisées</h2><p>Autoévaluation terminée. Relancez une série pour vous entraîner.</p>`);
    if(missed.length) {
      el.insertAdjacentHTML("beforeend",`<button class="primary" id="retry">Reprendre les fiches à revoir (${missed.length})</button>`);
      $("retry").onclick=()=>startReview(missed);
    }
    return;
  }
  el.insertAdjacentHTML("beforeend",`<h2>${esc(c.question)}</h2>
    <button id="reveal" class="primary">Révéler la réponse</button>
    <div id="answer" hidden><blockquote>${esc(c.text)}</blockquote><p>${esc(citation(c))}</p><p>${esc(c.note)}</p>
    <div class="actions"><button id="again">À revoir</button><button id="known">Je savais</button></div></div>`);
  $("reveal").onclick=()=>{$("reveal").hidden=true;$("answer").hidden=false;};
  $("known").onclick=()=>{mastered++;cursor++;review();};
  $("again").onclick=()=>{missed.push(c);cursor++;review();};
}
$("start").onclick=()=>startReview(Array.from(cards.values()));
function startReview(list) {
  deck=list;
  missed=[];
  cursor=mastered=0;
  review();
}

const maxBytes=5*1024*1024;
function readCards(data) {
  if(data?.format!=="PageSource" || data.version!==1 || !Array.isArray(data.cards) ||
     !data.cards.length || data.cards.length>1000) throw Error("Format inconnu ou nombre de fiches invalide.");
  const incoming=new Map();
  for(const row of data.cards) {
    const {id,name,page,block,text,ocr=false,question,note,personal}=row || {};
    const valid=(v,n)=>typeof v==="string" && v.trim() && v.length<=n;
    if(!valid(id,256) || id.includes("/") || !valid(name,1024) ||
       ![page,block].every(n=>Number.isSafeInteger(n) && n>0) ||
       !valid(question,500) || !valid(text,100000) || typeof note!=="string" ||
       note.length>1600 || typeof personal!=="boolean" || typeof ocr!=="boolean")
      throw Error("Fiche invalide. Import annulé.");
    const card={id,name,page,block,text,ocr,question,note,personal};
    const key=cardKey(card,personal);
    if(!cards.has(key) && !incoming.has(key)) incoming.set(key,card);
  }
  if(cards.size+incoming.size>1000) throw Error("Limite de 1 000 fiches dépassée.");
  return incoming;
}
const statusNote=text=>{$("archiveStatus").textContent=text;};
$("backup").onclick=()=>{
  const data={format:"PageSource",version:1,cards:Array.from(cards.values())};
  const blob=new Blob([JSON.stringify(data)],{type:"application/json"});
  try {
    if(blob.size>maxBytes) throw Error();
    readCards(data);
    download(blob,"PageSource-carnet.json");
    statusNote("Sauvegarde créée sur cet appareil.");
  } catch { statusNote("Carnet trop volumineux ou incompatible. Utilisez l’export texte."); }
};
$("restore").onclick=()=>$("archive").click();
$("archive").onchange=async event=>{
  const file=event.target.files[0];
  event.target.value="";
  if(!file) return;
  try {
    if(file.size>maxBytes) throw Error("Fichier trop volumineux (5 Mio maximum).");
    const data=JSON.parse(await file.text());
    const incoming=readCards(data);
    for(const [key,c] of incoming) cards.set(key,c);
    refreshCards();
    if($("pin") && cards.has($("reader").dataset.card)) {
      $("pin").textContent="Retirer du carnet";
      $("pin").setAttribute("aria-pressed","true");
    }
    statusNote(`${incoming.size} fiche(s) ajoutée(s) · ${data.cards.length-incoming.size} doublon(s) ignoré(s).`);
  } catch(e) { statusNote(e instanceof SyntaxError?"JSON illisible. Import annulé.":e.message); }
};
refreshCards();
setMode(false);
