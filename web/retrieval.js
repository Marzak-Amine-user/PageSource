"use strict";

const STOP = new Set(DEMO.stop);
function words(text) {
  const clean = text.toLowerCase().normalize("NFKD").replace(/\p{M}/gu, "");
  return (clean.match(/[a-z0-9]{2,}/g) || []).filter(w => !STOP.has(w));
}
function grams(text) {
  return words(text).flatMap(w => Array.from(w, (_, i) => ("_"+w+"_").slice(i,i+3)));
}

// The same smooth IDF, raw term counts and L2 normalisation as in main.py.
function buildIndex(analyzer) {
  const rows = DEMO.rows.map(r => analyzer(r.text));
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
const lexical = buildIndex(words), fragments = buildIndex(grams);
function correct(w) {
  if (lexical.df.has(w) || w.length < 6) return w;
  const found = new Set();
  for (let i=0;i<w.length-1;i++) {
    const s = w.slice(0,i) + w[i+1] + w[i] + w.slice(i+2);
    if (lexical.df.has(s)) found.add(s);
  }
  return found.size === 1 ? [...found][0] : w;
}
function retrieve(q, mode, doc="") {
  const weight = mode === "hybrid" ? .35 : 0;
  if (weight) q = words(q).map(correct).join(" ");
  const a = lexical.score(q), b = fragments.score(q);
  return DEMO.rows.map((r,i) => ({...r,score:(1-weight)*a[i]+weight*b[i]}))
    .filter(r => (!doc || r.id===doc) && r.score>=.12)
    .sort((a,b) => b.score-a.score).slice(0,5);
}
