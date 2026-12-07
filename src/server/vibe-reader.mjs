const BASE='https://vibecode.bitrix24.tech/v1';
export class ApiError extends Error{constructor(status,code,upstreamCode=null){super('Vibe API request failed');this.status=status;this.code=code;this.upstreamCode=upstreamCode;}}
const READ_PATH=/^\/(?:deals|activities|tasks|users|deal-categories|stage-history|statuses)(?:\/\d+(?:\/stages)?)?$/;
export class VibeReader {
 constructor({appKey,sessionToken,fetchImpl=fetch}){if(!appKey?.startsWith('vibe_app_')||!sessionToken)throw new ApiError(401,'SESSION_REQUIRED');this.key=appKey;this.token=sessionToken;this.fetch=fetchImpl;}
 async get(path,params={}){
  if(!READ_PATH.test(path))throw new ApiError(400,'READ_ROUTE_NOT_ALLOWED');
  const url=new URL(BASE+path);for(const[k,v]of Object.entries(params))if(v!==null&&v!==undefined)url.searchParams.set(k,String(v));
  const headers={'X-Api-Key':this.key,Authorization:'Bearer '+this.token,Accept:'application/json'};let response,crmApiV2Fallback=false;
  while(true){try{response=await this.fetch(url,{method:'GET',headers:{...headers,...(crmApiV2Fallback?{'X-Crm-Api':'v2'}:{})},redirect:'error',signal:AbortSignal.timeout(60000)});}catch{throw new ApiError(502,'UPSTREAM_UNAVAILABLE');}if(response.ok)break;let failure=null;try{failure=await response.json();}catch{}const candidate=failure?.error?.code;const retryWith=failure?.error?.details?.retryWith;if(path==='/activities'&&!crmApiV2Fallback&&candidate==='CRM_V3_UNSUPPORTED'&&retryWith?.header==='X-Crm-Api'&&retryWith?.value==='v2'){crmApiV2Fallback=true;continue;}let upstreamCode=null;const message=String(failure?.error?.message??'').toLowerCase();if(typeof candidate==='string'&&/^[A-Z0-9_]+$/.test(candidate)){const kind=/filter/.test(message)?'FILTER':/order|sort/.test(message)?'ORDER':/select|field/.test(message)?'FIELD':/permission|access|scope/.test(message)?'ACCESS':'';upstreamCode=candidate+(kind?'_'+kind:'');}throw new ApiError(response.status,'UPSTREAM_'+response.status,upstreamCode);}
  let result;try{result=await response.json();}catch{throw new ApiError(502,'INVALID_RESPONSE');}
  if(result.success!==true)throw new ApiError(502,'UNSUCCESSFUL_RESPONSE');return result;
 }
 async list(path,{params={},maxPages=100,pageSize=50,offset=false}={}){
  const unique=new Map();let cursor=0,total=null;
  for(let page=0;page<maxPages;page++){
   let result;try{result=await this.get(path,{...params,limit:pageSize,...(offset?{offset:page*pageSize}:{'order[id]':'asc',...(cursor?{'filter[>id]':cursor}:{})})});}catch(error){return{rows:[...unique.values()],complete:false,total,error:(error.code??'LOAD_FAILED')+(error.upstreamCode?':'+error.upstreamCode:'')};}
   if(!Array.isArray(result.data))return{rows:[...unique.values()],complete:false,total,error:'INVALID_COLLECTION'};
   if(page===0&&Number.isFinite(result.meta?.total))total=result.meta.total;
   let next=cursor;for(const row of result.data){if(row.id===null||row.id===undefined)return{rows:[...unique.values()],complete:false,total,error:'MISSING_ID'};unique.set(String(row.id),row);next=Math.max(next,Number(row.id)||0);}
   const more=result.meta?.hasMore;
   if(more===false)return{rows:[...unique.values()],complete:total===null||unique.size>=total,total,error:total!==null&&unique.size<total?'COUNT_MISMATCH':null};
   if(more!==true||!result.data.length||!offset&&next<=cursor)return{rows:[...unique.values()],complete:false,total,error:'PAGINATION_STALLED'};
   cursor=next;
  }
  return{rows:[...unique.values()],complete:false,total,error:'PAGE_LIMIT'};
 }
 async load(){
  const [deals,activities,tasks,history,categories]=await Promise.all([
   this.list('/deals',{params:{select:'id,title,categoryId,stageId,stageSemanticId,amount,currency,createdAt,updatedAt,closedAt,assignedById'}}),
   this.list('/activities',{params:{select:'id,ownerTypeId,ownerId,completed,deadline,updatedAt'}}),
   this.list('/tasks',{params:{select:'id,status,ufCrmTask,changedDate,deadline'}}),
   this.list('/stage-history',{params:{entityType:'deal'},offset:true}),this.list('/deal-categories')]);
  const ids=[...new Set(deals.rows.map(d=>d.assignedById).filter(Boolean))];const users=[];
  for(let i=0;i<ids.length;i+=5){const batch=await Promise.all(ids.slice(i,i+5).map(async id=>{try{const r=await this.get('/users/'+Number(id)),user=r.data;if(!user||String(user.id)!==String(id))return{id,name:'Сотрудник #'+id,lastName:''};return{id,name:user.name??'',lastName:user.lastName??''};}catch{return{id,name:'Сотрудник #'+id,lastName:''};}}));users.push(...batch);}
  const stageCategories=categories.rows.some(c=>Number(c.id)===0)?categories.rows:[{id:0,name:'Общая'},...categories.rows];let stageFailures=0;const stageErrors=new Set();const stages=[];for(const c of stageCategories){const entityId=Number(c.id)===0?'DEAL_STAGE':'DEAL_STAGE_'+Number(c.id);try{const r=await this.get('/statuses',{'filter[entityId]':entityId,'order[sort]':'asc'});stages.push(...(r.data??[]).map(s=>({...s,categoryId:c.id})));}catch(error){stageFailures++;stageErrors.add((error.code??'STAGE_LOAD_FAILED')+(error.upstreamCode?':'+error.upstreamCode:''));}}
  const stageCoverage={rows:stages,complete:categories.complete&&stageFailures===0,total:null,error:stageFailures?'STAGE_METADATA_FAILED:'+([...stageErrors].sort().join(',')):null};const visible=new Set(deals.rows.map(d=>String(d.id)));const refs=t=>Array.isArray(t.ufCrmTask)?t.ufCrmTask.filter(x=>typeof x==='string'):typeof t.ufCrmTask==='string'?t.ufCrmTask.split(/[;,\s]+/).filter(Boolean):[];const malformedTaskBindings=tasks.rows.some(t=>t.ufCrmTask!==null&&t.ufCrmTask!==undefined&&!Array.isArray(t.ufCrmTask)&&typeof t.ufCrmTask!=='string');const taskCoverage={...tasks,complete:tasks.complete&&!malformedTaskBindings,error:malformedTaskBindings?'INVALID_TASK_BINDING':tasks.error};const visibleTasks=tasks.rows.map(t=>({...t,ufCrmTask:refs(t).filter(ref=>/^D_\d+$/.test(ref)&&visible.has(ref.slice(2)))})).filter(t=>t.ufCrmTask.length>0);return{deals:deals.rows,activities:activities.rows.filter(a=>Number(a.ownerTypeId)===2&&visible.has(String(a.ownerId))),tasks:visibleTasks,history:history.rows.filter(h=>visible.has(String(h.ownerId))),categories:categories.rows,users,stages,coverage:Object.fromEntries(Object.entries({deals,activities,tasks:taskCoverage,history,categories,stages:stageCoverage}).map(([k,v])=>[k,{loaded:v.rows.length,total:v.total,complete:v.complete,error:v.error}]))};
 }
}
