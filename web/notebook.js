"use strict";

const cards = new Map();
let deck = [], cursor=0, mastered=0;
const cardKey = h => [privateMode?"personal":"demo",h.id,h.page,h.block].join("/");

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
  $("cards").hidden=false;
  $("quiz").hidden=true;
  $("quiz").replaceChildren();
  $("badge").textContent=cards.size || "";
  $("start").disabled=$("exportNotes").disabled=!cards.size;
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
    return;
  }
  el.insertAdjacentHTML("beforeend",`<h2>${esc(c.question)}</h2>
    <button id="reveal" class="primary">Révéler la réponse</button>
    <div id="answer" hidden><blockquote>${esc(c.text)}</blockquote><p>${esc(citation(c))}</p><p>${esc(c.note)}</p>
    <div class="actions"><button id="again">À revoir</button><button id="known">Je savais</button></div></div>`);
  $("reveal").onclick=()=>{$("reveal").hidden=true;$("answer").hidden=false;};
  $("known").onclick=()=>{mastered++;cursor++;review();};
  $("again").onclick=()=>{cursor++;review();};
}
$("start").onclick=()=>{
  deck=Array.from(cards.values());
  cursor=mastered=0;
  review();
};
refreshCards();
setMode(false);
