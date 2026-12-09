import http from 'node:http';import fs from 'node:fs/promises';import {fileURLToPath}from 'node:url';import {randomBytes}from 'node:crypto';import {VibeReader}from './vibe-reader.mjs';import {Sessions,cookie,cookieId}from './sessions.mjs';import {demoSnapshot}from './demo.mjs';
const BASE='https://vibecode.bitrix24.tech/v1';
export function createApp({appKey=process.env.VIBE_APP_KEY,appUrl=process.env.APP_URL,demo=process.env.DEMO_MODE==='true',portalOrigin=process.env.PORTAL_ORIGIN,trustGateway=process.env.VIBE_TRUST_GATEWAY==='true',fetchImpl=fetch}={}){
 const sessions=new Sessions(),secure=!!appUrl?.startsWith('https://');const portal=(()=>{try{const u=new URL(portalOrigin);return u.protocol==='https:'&&u.origin===portalOrigin?u.origin:null;}catch{return null;}})();
 const send=(res,status,body)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});res.end(JSON.stringify(body));};
 const api=async(path,body)=>{let r=await fetchImpl(BASE+path,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body),redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('AUTH_FAILED');const data=await r.json();if(!data.access_token)throw Error('AUTH_FAILED');return data;};
 return http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff');res.setHeader('Referrer-Policy','no-referrer');res.setHeader('Cache-Control','no-store');
  const url=new URL(req.url,'http://local');let session=sessions.get(cookieId(req.headers.cookie));
  if(session?.source==='gateway')session=null;
  // Enable only behind the Black Hole Gateway, which strips client-supplied platform headers.
  // External API calls carry no user identity and must not inherit a browser's session.
  if(trustGateway){
   const authorization=req.headers['x-vibe-authorization'];
   if(req.headers['x-vibe-caller-kind']==='external-api')session=null;
   else if(authorization!==undefined||req.headers['x-vibe-user-id']!==undefined){
    const token=typeof authorization==='string'?/^Bearer (vibe_session_[A-Za-z0-9_-]{1,256})$/.exec(authorization)?.[1]:null;
    session=token?sessions.fromGateway(token):null;
   }
  }
  const ensure=()=>{if(!session){session=sessions.create();res.setHeader('Set-Cookie',cookie(session.id,secure));}return session;};
  try{
   if(req.method!=='GET'){send(res,405,{error:'METHOD_NOT_ALLOWED'});return;}
   if(url.pathname==='/health'){send(res,200,{ok:true});return;}
   if(url.pathname==='/auth/start'){
    if(!appKey?.startsWith('vibe_app_')){send(res,503,{error:'APP_KEY_NOT_CONFIGURED'});return;}
    ensure();session.state=randomBytes(32).toString('hex');session.stateExpires=Date.now()+600000;
    const auth=new URL(BASE+'/oauth/authorize');auth.searchParams.set('app_key',appKey);auth.searchParams.set('state',session.state);
    const r=await fetchImpl(auth,{redirect:'manual',signal:AbortSignal.timeout(30000)});const location=r.headers.get('location');
    if(r.status!==302||!location||!location.startsWith('https://'))throw Error('AUTH_FAILED');res.writeHead(302,{Location:location});res.end();return;
   }
   if(url.pathname==='/auth/poll'){
    if(!session?.state||session.stateExpires<Date.now()){send(res,401,{error:'LOGIN_REQUIRED'});return;}
    const target=new URL(BASE+'/oauth/poll');target.searchParams.set('app_key',appKey);target.searchParams.set('state',session.state);
    const r=await fetchImpl(target,{redirect:'error',signal:AbortSignal.timeout(30000)});if(!r.ok)throw Error('AUTH_FAILED');const data=await r.json();
    if(data.status==='complete'&&data.access_token){session.token=data.access_token;session.expires=Date.now()+Math.min(Number(data.expires_in)||86400,86400)*1000;session.state=null;send(res,200,{status:'complete'});}else send(res,200,{status:'pending'});return;
   }
   if(url.pathname==='/'&&url.searchParams.has('code')){
    // Unsolicited placement codes are not session-bound: use the state-bound poll flow instead.
    res.writeHead(303,{Location:'/'});res.end();return;
   }
   if(url.pathname==='/api/snapshot'){
    if(demo){send(res,200,demoSnapshot());return;}
    if(!session?.token){send(res,401,{error:'LOGIN_REQUIRED'});return;}
    const snapshotStartedAt=Date.now();const snapshotRequestId=randomBytes(4).toString('hex');const snapshotReply=(status,body,state)=>{console.log(JSON.stringify({event:'snapshot_response',requestId:snapshotRequestId,loadId:session.snapshotLoadId??null,status,state,elapsedMs:Date.now()-snapshotStartedAt}));send(res,status,body);};
    console.log(JSON.stringify({event:'snapshot_request',requestId:snapshotRequestId,refresh:url.searchParams.get('refresh')==='1',cached:!!session.snapshot,loading:!!session.snapshotPromise}));
    if(url.searchParams.get('refresh')==='1'&&!session.snapshotPromise){session.snapshot=null;session.snapshotError=null;}
    if(!session.snapshot&&!session.snapshotPromise&&!session.snapshotError){
     const reader=new VibeReader({appKey,sessionToken:session.token,fetchImpl,onTiming:timing=>console.log(JSON.stringify({event:'snapshot_source_finished',loadId:session.snapshotLoadId,...timing}))});
     const loadId=randomBytes(4).toString('hex');const loadStartedAt=Date.now();session.snapshotLoadId=loadId;console.log(JSON.stringify({event:'snapshot_load_started',loadId}));
     session.snapshotPromise=reader.load().then(snapshot=>{
      const sourceErrors=Object.fromEntries(Object.entries(snapshot.coverage).filter(([,v])=>!v.complete).map(([key,v])=>[key,String(v.error??'INCOMPLETE').replace(/[^A-Z0-9_,:]/g,'')]));console.log(JSON.stringify({event:'snapshot_load_finished',loadId,elapsedMs:Date.now()-loadStartedAt,incompleteSources:Object.keys(sourceErrors),sourceErrors}));
      if(snapshot.coverage.deals.error==='UPSTREAM_401'){session.token=null;session.snapshotError={status:401,code:'SESSION_EXPIRED'};}
      else session.snapshot=snapshot;
      session.snapshotPromise=null;
     }).catch(error=>{
      const code=typeof error?.code==='string'&&/^[A-Z0-9_]+$/.test(error.code)?error.code:error?.name==='TypeError'?'TYPE_ERROR':'REQUEST_FAILED';
      console.error(JSON.stringify({event:'snapshot_load_failed',loadId,elapsedMs:Date.now()-loadStartedAt,code}));session.snapshotError={status:502,code,requestId:loadId};session.snapshotPromise=null;
     });
    }
    if(session.snapshotError){const error=session.snapshotError;if(error.status===401){snapshotReply(401,{error:error.code},'session_expired');return;}snapshotReply(502,{error:'REQUEST_FAILED',code:error.code,requestId:error.requestId},'failed');return;}
    if(session.snapshot){snapshotReply(200,{...session.snapshot,demo:false,portalOrigin:portal},'ready');return;}
    snapshotReply(200,{status:'loading'},'loading');return;
   }
   const assets={'/rules':['rules.html','text/html; charset=utf-8'],'/':['index.html','text/html; charset=utf-8'],'/app.js':['app.js','text/javascript; charset=utf-8'],'/style.css':['style.css','text/css; charset=utf-8'],'/analytics.mjs':['../../src/domain/analytics.mjs','text/javascript; charset=utf-8']};
   const asset=assets[url.pathname];if(!asset){send(res,404,{error:'NOT_FOUND'});return;}
   const filename=asset[0].startsWith('../../')?new URL('../domain/analytics.mjs',import.meta.url):new URL('../../public/'+asset[0],import.meta.url);
   const body=await fs.readFile(filename);res.writeHead(200,{'Content-Type':asset[1]});res.end(body);
  }catch(error){const requestId=randomBytes(4).toString('hex');const code=typeof error?.code==='string'&&/^[A-Z0-9_]+$/.test(error.code)?error.code:error?.name==='TypeError'?'TYPE_ERROR':'REQUEST_FAILED';console.error(JSON.stringify({event:'request_failed',requestId,path:url.pathname,code}));send(res,502,{error:'REQUEST_FAILED',code,requestId,message:'Не удалось получить данные. Повторите запрос или войдите заново.'});}
 });
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){const app=createApp();app.listen(Number(process.env.PORT)||3000,'0.0.0.0',()=>console.log('Pulse server started'));}
