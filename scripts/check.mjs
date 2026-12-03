import fs from 'node:fs';
import path from 'node:path';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
export function inspectFile(name,text){
 const errors=[];
 if(/(^|\/)(APIKEY|secrets|data|exports|node_modules)(\/|$)/i.test(name)||/(^|\/)\.env(?:$|\.)/.test(name)&&!name.endsWith('.env.example')||/\.(?:sqlite(?:-.*)?|db|log|xlsx|csv)$/i.test(name))errors.push('forbidden-file');
 if(/vibe_(?:api|app|live)_[A-Za-z0-9_-]{20,}|gh[pousr]_[A-Za-z0-9]{20,}|github_pat_[A-Za-z0-9_]{20,}|-----BEGIN (?:OPENSSH |RSA |EC )?PRIVATE KEY-----/.test(text))errors.push('secret');
 if(/https?:\/\/[^\s/"'<>]+\.bitrix24\.(?:ru|com|kz|by|de|eu)/i.test(text))errors.push('portal-domain');
 return errors;
}
export function check(root){
 const files=execFileSync('git',['ls-files','--cached','--others','--exclude-standard','-z'],{cwd:root,encoding:'utf8'}).split('\0').filter(Boolean);
 const errors=[];const required=['AGENTS.md','docs/STATUS.md','docs/REQUIREMENTS.md','docs/ARCHITECTURE.md','docs/ACCEPTANCE.md','docs/WORKFLOW.md','docs/plans/ACTIVE.md'];
 for(const name of required)if(!fs.existsSync(path.join(root,name)))errors.push(name+': missing');
 for(const name of files){const full=path.join(root,name);if(!fs.existsSync(full))continue;const text=fs.readFileSync(full,'utf8');for(const code of inspectFile(name,text))errors.push(name+': '+code);
 if(name.endsWith('.md'))for(const m of text.matchAll(/\[[^\]]*\]\(([^)]+)\)/g)){const target=m[1].split('#')[0];if(!target||/^(?:https?:|mailto:)/.test(target))continue;if(!fs.existsSync(path.resolve(path.dirname(full),target)))errors.push(name+': broken-link');}}
 return errors;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){const errors=check(process.cwd());if(errors.length){console.error(errors.join('\n'));process.exitCode=1;}else console.log('Harness checks passed (not application acceptance).');}
