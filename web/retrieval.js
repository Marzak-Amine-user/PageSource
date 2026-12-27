"use strict";

const STOP = new Set(DEMO.stop);
function words(text) {
  const clean = text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  return (clean.match(/[\p{L}\p{N}]{2,}/gu) || []).filter(w => !STOP.has(w));
}
function grams(text) {
  return words(text).flatMap(w => Array.from(w, (_, i) => ("_"+w+"_").slice(i,i+3)));
}

// The same smooth IDF, raw term counts and L2 normalisation as in main.py.
function buildIndex(analyzer, passages) {
  const rows = passages.map(r => analyzer(r.text));
  const df = new Map();
  for (const row of rows) {
    for (const word of new Set(row)) df.set(word, (df.get(word) || 0) + 1);
  }
  function vector(row) {
    const v = new Map();
    for (const w of row) if (df.has(w)) v.set(w,(v.get(w)||0)+1);
    let norm = 0;
    for (const [w,n] of v) {
      const x = n * (1 + Math.log((1+rows.length)/(1+df.get(w))));
      norm += x*x;
      v.set(w,x);
    }
    for (const [w,x] of v) v.set(w,x/Math.sqrt(norm));
    return v;
  }
  const vectors = rows.map(vector);
  return {
    df,
    score(text) {
      const q = vector(analyzer(text));
      return vectors.map(v => {
        let score = 0;
        for (const [word,x] of q) score += x*(v.get(word)||0);
        return score;
      });
    }
  };
}
function makeCorpus(rows) {
  const bags = rows.map(r => words(r.text));
  const lengths = bags.map(b => b.length);
  const mean = lengths.reduce((a,b) => a+b,0)/rows.length;
  const postings = new Map();
  bags.forEach((tokens,i) => {
    for (const token of tokens) {
      if (!postings.has(token)) postings.set(token, new Map());
      const list = postings.get(token);
      list.set(i,(list.get(i)||0)+1);
    }
  });
  return {rows, lexical:buildIndex(words,rows), fragments:buildIndex(grams,rows),
          lengths,mean,postings};
}
const demoCorpus = makeCorpus(DEMO.rows);
let corpus = demoCorpus;

function bm25(text) {
  const {rows, lengths, mean, postings} = corpus;
  const scores = new Float64Array(rows.length);
  for (const word of [...new Set(words(text).map(correct))].sort()) {
    const list = postings.get(word);
    if (!list) continue;
    const idf = Math.log((rows.length+1)/(list.size+.5));
    for (const [i,freq] of list) {
      const norm = .25 + .75 * lengths[i]/mean;
      scores[i] += idf * freq * 2.5/(freq+1.5*norm);
    }
  }
  return scores;
}
function correct(w) {
  if (corpus.lexical.df.has(w) || w.length < 6) return w;
  const found = new Set();
  for (let i=0;i<w.length-1;i++) {
    const s = w.slice(0,i) + w[i+1] + w[i] + w.slice(i+2);
    if (corpus.lexical.df.has(s)) found.add(s);
  }
  return found.size === 1 ? [...found][0] : w;
}
function retrieve(q, mode, doc="", strict=false) {
  const required = strict ? [...new Set(words(q).map(w=>mode==="words"?w:correct(w)))] : [];
  if (strict && (!required.length || required.some(w=>!corpus.postings.has(w)))) return [];
  let scores;
  if (mode==="bm25") scores=bm25(q);
  else {
    const w=mode==="hybrid" ? .35 : 0;
    if (w) q=words(q).map(correct).join(" ");
    const a=corpus.lexical.score(q);
    const b=w ? corpus.fragments.score(q) : [];
    scores=a.map((value,i)=> w ? (1-w)*value+w*b[i] : value);
  }
  return corpus.rows.map((r,i) => ({...r,score:scores[i]}))
    .filter((r,i) => (!doc || r.id===doc) && required.every(w=>corpus.postings.get(w).has(i)) && r.score >= (mode==="bm25" ? 1e-8 : .12))
    .sort((a,b) => b.score-a.score).slice(0,5);
}
