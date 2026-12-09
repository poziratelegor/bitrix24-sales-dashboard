import fs from 'node:fs';
import {execFileSync} from 'node:child_process';
import {inspectFile} from './check.mjs';

// Print object IDs and rule names only; never print matching secret contents.
const git=args=>execFileSync('git',args,{maxBuffer:64*1024*1024});
const objects=git(['rev-list','--objects','--all']).toString('utf8').trim().split(/\r?\n/).filter(Boolean).map(line=>({id:line.slice(0,40),name:line.slice(41)}));
const input=objects.map(x=>x.id).join('\n')+'\n';
const output=execFileSync('git',['cat-file','--batch'],{input,maxBuffer:64*1024*1024});
const knownFile=process.argv.indexOf('--known-secret-file');
const known=knownFile<0?[]:(fs.readFileSync(process.argv[knownFile+1],'utf8').match(/vibe_(?:api|app|live|session)_[A-Za-z0-9_-]{20,}/g)??[]);
let position=0,blobs=0,commits=0;const findings=[];
for(const object of objects){
 const end=output.indexOf(10,position);if(end<0)throw Error('INCOMPLETE_GIT_RESPONSE');
 const [id,type,sizeText]=output.subarray(position,end).toString('utf8').split(' '),size=Number(sizeText);
 if(id!==object.id||!Number.isSafeInteger(size)||size<0)throw Error('INVALID_GIT_RESPONSE');
 const content=output.subarray(end+1,end+1+size).toString('utf8');position=end+1+size+1;
 if(type==='blob')blobs++;if(type==='commit')commits++;
 if(!['blob','commit','tag'].includes(type))continue;
 const codes=inspectFile(type==='blob'?object.name:'',content);
 if(/vibe_session_[A-Za-z0-9_-]{20,}|-----BEGIN (?:DSA )PRIVATE KEY-----/.test(content))codes.push('session-or-private-key');
 if(known.some(secret=>content.includes(secret)))codes.push('known-secret');
 if(codes.length)findings.push({object:id,rules:[...new Set(codes)]});
}
console.log(JSON.stringify({scope:'all reachable local refs; fetch all remote refs before auditing',commits,blobs,knownSecretsCompared:known.length,findings},null,2));
if(findings.length)process.exitCode=1;
