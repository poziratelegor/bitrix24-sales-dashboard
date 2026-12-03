import fs from 'node:fs';import path from 'node:path';import {execFileSync}from 'node:child_process';import {inspectFile}from './check.mjs';
const files=['package.json','README.md','PRODUCT.md','DESIGN.md','src/domain/analytics.mjs','src/server/http.mjs','src/server/vibe-reader.mjs','src/server/sessions.mjs','src/server/demo.mjs','public/index.html','public/app.js','public/style.css','docs/DEPLOYMENT.md','docs/SUBMISSION.md'];
for(const f of files)if(inspectFile(f,fs.readFileSync(f,'utf8')).length)throw Error('Package safety check failed: '+f);
fs.mkdirSync('.artifacts',{recursive:true});execFileSync('tar',['-czf',path.resolve('.artifacts/dashboard.tar.gz'),...files],{stdio:'inherit'});console.log('Created .artifacts/dashboard.tar.gz from '+files.length+' explicitly listed files.');
