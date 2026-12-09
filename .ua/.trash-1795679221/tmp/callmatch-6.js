const fs = require('fs');
const r = JSON.parse(fs.readFileSync('D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/tmp/ua-file-extract-results-6.json', 'utf8'));
const input = JSON.parse(fs.readFileSync('D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/tmp/batch-input-6.json', 'utf8'));
const neighborMap = input.neighborMap;
const importData = input.batchImportData;
for (const f of r.results) {
  const cg = f.callGraph || [];
  if (!cg.length) continue;
  const imported = new Set(importData[f.path] || []);
  const neighbors = (neighborMap[f.path] || []).filter((n) => imported.has(n.path));
  const symToFile = {};
  for (const n of neighbors) for (const s of n.symbols) if (!(s in symToFile)) symToFile[s] = n.path;
  const hits = {};
  for (const c of cg) {
    // callee like "getRetagJob" or "prisma.x.findMany" or "foo.bar"
    const segs = c.callee.split('.');
    const last = segs[segs.length - 1];
    // only bare (non-member) calls reliably map to an imported named symbol
    if (segs.length === 1 && symToFile[last]) {
      const key = symToFile[last] + ' -> ' + last;
      hits[key] = (hits[key] || 0) + 1;
    }
  }
  console.log('=== ' + f.path);
  console.log('  ' + Object.entries(hits).map(([k, v]) => k + ' x' + v).join('; '));
}
