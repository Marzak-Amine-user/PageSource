const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");
const code = ["web/data.js","web/retrieval.js"].map(p=>fs.readFileSync(p,"utf8")).join("\n");
const {retrieve, metrics}=vm.runInNewContext(code+"\n;({retrieve,metrics:DEMO.metrics})");
for(const [mode, report] of Object.entries(metrics)){
  for(const test of report.results) {
    const ids=Array.from(retrieve(test.question,mode).slice(0,3), h=>h.id+".txt:"+h.page+":"+h.block);
    assert.deepEqual(ids,Array.from(test.ids),test.question);
    const strict=Array.from(retrieve(test.question,mode,"",true).slice(0,3), h=>h.id+".txt:"+h.page+":"+h.block);
    assert.deepEqual(strict,Array.from(test.strict_ids),test.question);
  }
}
assert.equal(retrieve("zoologie australienne","hybrid").length,0);
console.log("Top-three rankings match Python for all three methods.");
for(const [mode,report] of Object.entries(metrics)){
  for(const q of report.unsupported) {
    assert.ok(retrieve(q,mode).length>0);
    assert.equal(retrieve(q,mode,"",true).length>0,report.strict.unsupported.includes(q));
  }
}
