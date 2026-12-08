const fs=require('node:fs'),path=require('node:path');
const src=path.join(__dirname,'src'), dest=path.join(__dirname,'public');
fs.mkdirSync(dest,{recursive:true});
fs.writeFileSync(path.join(dest,'sentinel-ai.html'),fs.readFileSync(path.join(src,'template.html'),'utf8').replace('/*ENGINE*/',()=>fs.readFileSync(path.join(src,'engine.js'),'utf8')));
