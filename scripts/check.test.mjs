import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectFile} from './check.mjs';
test('credentials are detected without printing their contents',()=>{for(const prefix of ['vibe_'+'api_','vibe_'+'app_','gh'+'p_'])assert.ok(inspectFile('example.txt',prefix+'a'.repeat(30)).includes('secret'));});
test('portal addresses are excluded',()=>assert.ok(inspectFile('README.md','https://'+'synthetic'+'.bitrix24.ru').includes('portal-domain')));
test('sensitive files remain forbidden even if tracked',()=>{for(const name of ['APIKEY/key.txt','.env.production','exports/example.csv','data/cache.sqlite'])assert.ok(inspectFile(name,'').includes('forbidden-file'));});
test('generic documentation and example configuration are allowed',()=>{assert.deepEqual(inspectFile('docs/STATUS.md','Требования на согласовании'),[]);assert.deepEqual(inspectFile('.env.example','VIBE_API_KEY='),[]);});
