const fs = require('fs');
const src = JSON.parse(fs.readFileSync('D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/tmp/batch-input-29.json', 'utf8'));
const out = {
  projectRoot: 'D:/MBA/OutsourcingProject/winin/project/wrong-notebook',
  batchFiles: src.files,
  batchImportData: src.batchImportData
};
fs.writeFileSync('D:/MBA/OutsourcingProject/winin/project/wrong-notebook/.ua/tmp/ua-file-analyzer-input-29.json', JSON.stringify(out, null, 2));
console.log('written', out.batchFiles.length);
