import test from 'node:test';import assert from 'node:assert/strict';import {createApp}from '../src/server/http.mjs';import {Sessions,cookie,cookieId}from '../src/server/sessions.mjs';
async function withServer(config,fn){const app=createApp(config);await new Promise(r=>app.listen(0,'127.0.0.1',r));try{await fn('http://127.0.0.1:'+app.address().port);}finally{await new Promise(r=>app.close(r));}}
test('unauthenticated requests cannot read CRM and tokens never reach browser',async()=>withServer({},async base=>{const r=await fetch(base+'/api/snapshot');assert.equal(r.status,401);assert.equal((await r.json()).error,'LOGIN_REQUIRED');assert.equal((await fetch(base+'/health')).status,200);}));
test('demo returns only synthetic snapshot and serves UI',async()=>withServer({demo:true},async base=>{const r=await fetch(base+'/api/snapshot');const d=await r.json();assert.equal(d.demo,true);assert.equal(d.deals.length,28);const html=await(await fetch(base+'/')).text();assert.ok(html.includes('Пульс продаж'));assert.equal((await fetch(base+'/analytics.mjs')).status,200);assert.equal((await fetch(base+'/../../.env')).status,404);}));
test('server rejects writes',async()=>withServer({demo:true},async base=>assert.equal((await fetch(base+'/api/snapshot',{method:'POST'})).status,405)));
test('session storage isolates users and expires',()=>{let now=0;const store=new Sessions({now:()=>now});const a=store.create(),b=store.create();a.token='first';assert.equal(b.token,null);assert.notEqual(a.id,b.id);now=86400001;assert.equal(store.get(a.id),null);});
test('cookie is opaque, httpOnly, and iframe-compatible only over HTTPS',()=>{const c=cookie('synthetic',true);assert.ok(c.includes('HttpOnly'));assert.ok(c.includes('Secure'));assert.ok(c.includes('SameSite=None'));assert.equal(cookieId(c),'synthetic');assert.ok(cookie('x',false).includes('SameSite=Lax'));});
test('OAuth startup redirects to provider without exposing app key',async()=>withServer({appKey:'vibe_'+'app_'+'synthetic',fetchImpl:async url=>{assert.equal(url.searchParams.get('app_key'),'vibe_'+'app_'+'synthetic');return{status:302,headers:new Headers({location:'https://example.com/authorize'})};}},async base=>{const r=await fetch(base+'/auth/start',{redirect:'manual'});assert.equal(r.status,302);assert.equal(r.headers.get('location'),'https://example.com/authorize');assert.ok(r.headers.get('set-cookie').includes('HttpOnly'));}));

test('unsolicited authorization code cannot replace current session',async()=>withServer({appKey:'vibe_'+'app_'+'synthetic',fetchImpl:()=>{throw Error('Must not exchange unsolicited code');}},async base=>{const r=await fetch(base+'/?code=untrusted',{redirect:'manual'});assert.equal(r.status,303);assert.equal(r.headers.get('set-cookie'),null);assert.equal(r.headers.get('location'),'/');}));

const gatewayToken=name=>'vibe_'+'session_'+name;
const appKey='vibe_'+'app_'+'synthetic';
function syntheticProvider(counter){return async(url,options)=>{
 if(url.pathname.endsWith('/oauth/authorize'))return{status:302,headers:new Headers({location:'https://example.com/authorize'})};
 if(url.pathname.endsWith('/oauth/poll'))return Response.json({status:'complete',access_token:gatewayToken('manual'),expires_in:86400});
 const token=options.headers.Authorization;
 counter.push({path:url.pathname,token});
 const data=url.pathname.endsWith('/deals')?[{id:token.endsWith('alpha')?101:202,title:'Синтетическая сделка',stageSemanticId:'P',categoryId:0,stageId:'NEW',amount:100,currency:'RUB'}]:[];
 return Response.json({success:true,data,meta:{hasMore:false,total:data.length}});
};}
async function ready(base,headers){for(let i=0;i<30;i++){const r=await fetch(base+'/api/snapshot',{headers});assert.equal(r.status,200);const body=await r.json();if(body.status!=='loading')return body;await new Promise(r=>setTimeout(r,5));}throw Error('Snapshot not ready');}

test('F5 with gateway identity keeps user and cached CRM without app cookies or another OAuth login',async()=>{
 const counter=[];await withServer({appKey,trustGateway:true,fetchImpl:syntheticProvider(counter)},async base=>{
  const headers={'X-Vibe-Authorization':'Bearer '+gatewayToken('alpha')};
  assert.equal((await ready(base,headers)).deals[0].id,101);
  const count=counter.length;
  for(let i=0;i<3;i++){const page=await fetch(base+'/',{headers});assert.equal(page.status,200);assert.equal(page.headers.get('set-cookie'),null);assert.ok(!(await page.text()).includes(gatewayToken('alpha')));assert.equal((await ready(base,headers)).deals[0].id,101);}
  assert.equal(counter.length,count);assert.ok(counter.every(c=>c.token==='Bearer '+gatewayToken('alpha')));
 });
});
test('gateway token overrides another user cookie; two users cannot share snapshots',async()=>{
 const counter=[];await withServer({appKey,trustGateway:true,fetchImpl:syntheticProvider(counter)},async base=>{
  const start=await fetch(base+'/auth/start',{redirect:'manual'}),cookie=start.headers.get('set-cookie').split(';')[0];
  assert.equal((await fetch(base+'/auth/poll',{headers:{cookie}})).status,200);
  assert.equal((await ready(base,{cookie})).deals[0].id,202);
  assert.equal((await ready(base,{cookie,'X-Vibe-Authorization':'Bearer '+gatewayToken('alpha')})).deals[0].id,101);
  assert.equal((await ready(base,{'X-Vibe-Authorization':'Bearer '+gatewayToken('beta')})).deals[0].id,202);
  for(const headers of [{cookie,'X-Vibe-User-Id':'synthetic'},{cookie,'X-Vibe-Authorization':'Bearer invalid'},{cookie,'X-Vibe-Caller-Kind':'external-api','X-Vibe-Authorization':'Bearer '+gatewayToken('alpha')}])assert.equal((await fetch(base+'/api/snapshot',{headers})).status,401);
 });
});
test('platform identity headers are ignored without explicit trusted gateway configuration',async()=>withServer({trustGateway:false},async base=>assert.equal((await fetch(base+'/api/snapshot',{headers:{'X-Vibe-Authorization':'Bearer '+gatewayToken('alpha')}})).status,401)));
test('manual OAuth cookie also survives ordinary page reloads',async()=>{
 const counter=[];await withServer({appKey,fetchImpl:syntheticProvider(counter)},async base=>{
  const start=await fetch(base+'/auth/start',{redirect:'manual'}),cookie=start.headers.get('set-cookie').split(';')[0];
  await fetch(base+'/auth/poll',{headers:{cookie}});await ready(base,{cookie});
  const count=counter.length;
  for(let i=0;i<3;i++){assert.equal((await fetch(base+'/',{headers:{cookie}})).headers.get('set-cookie'),null);await ready(base,{cookie});}
  assert.equal(counter.length,count);
 });
});
test('gateway state expires after 24 hours, does not slide on F5, and can be restored by a new process',()=>{
 let now=0;const store=new Sessions({now:()=>now});const token=gatewayToken('alpha');const first=store.fromGateway(token);first.snapshot={synthetic:true};
 now=3600000;assert.equal(store.fromGateway(token),first);assert.equal(first.expires,86400000);
 now=86400001;assert.equal(store.get(first.id),null);assert.equal(store.fromGateway(token).snapshot,undefined);
 const restarted=new Sessions();assert.equal(restarted.fromGateway(token).token,token);assert.notEqual(restarted.fromGateway(gatewayToken('beta')).id,restarted.fromGateway(token).id);
});
