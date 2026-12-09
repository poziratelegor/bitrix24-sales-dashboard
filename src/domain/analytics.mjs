const DAY = 86_400_000;
export const timestamp = value => { const t = typeof value === 'number' ? value : Date.parse(value); return Number.isFinite(t) && new Date(t).getUTCFullYear() < 2100 ? t : null; };
export const completed = value => [true, 'Y', 1, '1'].includes(value);
export function quantile(values, p) {
  const a = values.filter(Number.isFinite).sort((a,b)=>a-b);
  if (!a.length) return null;
  const i = (a.length-1)*p, lo=Math.floor(i), hi=Math.ceil(i);
  return a[lo]+(a[hi]-a[lo])*(i-lo);
}
export function stageStatistics(history) {
  const groups = new Map(), stats = new Map();
  for (const row of new Map(history.map(x=>[String(x.id),x])).values()) {
    if(timestamp(row.createdAt)===null) continue;
    const id=String(row.ownerId); if(!groups.has(id))groups.set(id,[]); groups.get(id).push(row);
  }
  for(const rows of groups.values()) {
    rows.sort((a,b)=>timestamp(a.createdAt)-timestamp(b.createdAt)||Number(a.id)-Number(b.id));
    const visits=[];
    for(const row of rows) {const prev=visits.at(-1); if(!prev||prev.stageId!==row.stageId||String(prev.categoryId)!==String(row.categoryId))visits.push(row);}
    for(let i=0;i<visits.length-1;i++) {
      const x=visits[i]; if(x.stageSemanticId!=='P')continue;
      const duration=(timestamp(visits[i+1].createdAt)-timestamp(x.createdAt))/DAY;
      if(duration<0)continue; const key=JSON.stringify([String(x.categoryId),x.stageId]);
      if(!stats.has(key))stats.set(key,[]);stats.get(key).push(duration);
    }
  }
  return new Map([...stats].map(([key,v])=>[key,{count:v.length,median:quantile(v,.5),mean:v.reduce((a,b)=>a+b,0)/v.length}]));
}
export function buildQueue({deals,activities=[],tasks=[],history=[],now=Date.now(),mode='current',currentDays=30,categoryId=null,currency=null,assignedById=null,complete={deals:true,activities:true,tasks:true,history:true}}) {
  const open=deals.filter(d=>d.stageSemanticId==='P');
  const activityBy=new Map(), taskBy=new Map(), historyBy=new Map();
  const put=(map,id,row)=>{id=String(id);if(!map.has(id))map.set(id,[]);map.get(id).push(row);};
  for(const a of activities)put(activityBy,a.ownerId,a);
  for(const t of tasks)for(const link of Array.isArray(t.ufCrmTask)?t.ufCrmTask:[])if(/^D_\d+$/.test(link))put(taskBy,link.slice(2),t);
  for(const h of history)put(historyBy,h.ownerId,h);
  const amounts=new Map();
  for(const d of open){const key=JSON.stringify([String(d.categoryId),d.currency]);if(!amounts.has(key))amounts.set(key,[]);if(Number(d.amount)>0)amounts.get(key).push(Number(d.amount));}
  const stats=stageStatistics(history), rows=[]; let currentCount=0,backlogCount=0,unknownActivityCount=0;
  const thresholds=new Map([...amounts].map(([key,values])=>[key,quantile(values,.75)]));
  for(const d of open) {
    if(categoryId!==null&&String(d.categoryId)!==String(categoryId)||currency!==null&&d.currency!==currency||assignedById!==null&&String(d.assignedById)!==String(assignedById))continue;
    const acts=activityBy.get(String(d.id))??[], linked=taskBy.get(String(d.id))??[];
    const hist=(historyBy.get(String(d.id))??[]).filter(h=>timestamp(h.createdAt)!==null).sort((a,b)=>timestamp(a.createdAt)-timestamp(b.createdAt)||Number(a.id)-Number(b.id));
    const activityDates=[timestamp(d.updatedAt),...acts.map(a=>timestamp(a.updatedAt)),...hist.map(h=>timestamp(h.createdAt)),...linked.map(t=>timestamp(t.changedDate))].filter(t=>t!==null);
    const lastActivity=activityDates.length?Math.max(...activityDates):null;
    const activityKnown=complete.activities&&complete.tasks&&complete.history&&lastActivity!==null;
    const bucket=lastActivity!==null&&lastActivity>=now-currentDays*DAY?'current':'backlog';
    if(!activityKnown)unknownActivityCount++; else if(bucket==='current')currentCount++;else backlogCount++;
    if(mode!=='all'&&(!activityKnown||mode!==bucket))continue;
    const contributions=[], add=(code,points,details)=>contributions.push({code,points,...details});
    const pending=acts.filter(a=>!completed(a.completed)),pendingTasks=linked.filter(t=>![5,7].includes(Number(t.status)));
    const overdueActivities=pending.filter(a=>timestamp(a.deadline)!==null&&timestamp(a.deadline)<now),overdueTasks=pendingTasks.filter(t=>timestamp(t.deadline)!==null&&timestamp(t.deadline)<now);
    const deadlines=[...overdueActivities,...overdueTasks].map(x=>timestamp(x.deadline));
    if(deadlines.length){const oldestDeadline=Math.min(...deadlines),overdueDays=Math.floor((now-oldestDeadline)/DAY);add('overdue',40+Math.min(20,overdueDays),{days:overdueDays,activityCount:overdueActivities.length,taskCount:overdueTasks.length,oldestDeadline,provisional:!complete.activities||!complete.tasks});}
    else if(complete.activities&&complete.tasks&&!pending.length&&!pendingTasks.length)add('no-next-action',30,{});
    const latest=hist.at(-1);let stageEntry=null;
    if(latest&&latest.stageId===d.stageId&&String(latest.categoryId)===String(d.categoryId)) {
      let i=hist.length-1;while(i>0&&hist[i-1].stageId===d.stageId&&String(hist[i-1].categoryId)===String(d.categoryId))i--;stageEntry=timestamp(hist[i].createdAt);
    }
    const stat=stats.get(JSON.stringify([String(d.categoryId),d.stageId]));
    if(complete.history&&stageEntry!==null&&stat?.count>=10&&stat.median>0){const age=(now-stageEntry)/DAY;if(age>stat.median)add('stage-delay',age>2*stat.median?30:20,{days:age,medianDays:stat.median,sampleCount:stat.count});}
    const q=thresholds.get(JSON.stringify([String(d.categoryId),d.currency]))??null;
    if(complete.deals&&Number(d.amount)>0&&q!==null&&Number(d.amount)>=q)add('high-amount',10,{threshold:q,currency:d.currency});
    const score=contributions.reduce((sum,c)=>sum+c.points,0);
    if(score>0)rows.push({...d,score,contributions,lastActivity,activityKnown,bucket:activityKnown?bucket:'unknown',stageEntry});
  }
  rows.sort((a,b)=>b.score-a.score||(a.currency===b.currency?Number(b.amount||0)-Number(a.amount||0):String(a.currency).localeCompare(String(b.currency)))||(timestamp(a.updatedAt)??0)-(timestamp(b.updatedAt)??0)||String(a.id).localeCompare(String(b.id),undefined,{numeric:true}));
  return {rows:rows.slice(0,20),remaining:Math.max(0,rows.length-20),total:rows.length,currentCount,backlogCount,unknownActivityCount,complete:Object.values(complete).every(Boolean)};
}
export function summarize(deals,{from=null,to=null}={}) {
  const start=from?timestamp(from):-Infinity,end=to?timestamp(to):Infinity;
  if(start===null||end===null||start>=end)throw new Error('Invalid period');
  const result={currencies:{},stages:{},openStages:{},latest:[],closedDateBasis:'closedAt'};
  for(const d of deals){const created=timestamp(d.createdAt),close=timestamp(d.closedAt);const inPeriod=created!==null&&created>=start&&created<end;
    const c=result.currencies[d.currency]??={openAmount:0,wonCount:0,wonAmount:0,average:null,missingOpen:0,missingWon:0};
    const amountKnown=d.amount!==null&&d.amount!==undefined&&d.amount!==''&&Number.isFinite(Number(d.amount));if(d.stageSemanticId==='P'){if(amountKnown)c.openAmount+=Number(d.amount);else c.missingOpen++;}
    if(d.stageSemanticId==='S'&&close!==null&&close>=start&&close<end){c.wonCount++;if(amountKnown)c.wonAmount+=Number(d.amount);else c.missingWon++;}
    const key=JSON.stringify([String(d.categoryId),d.stageId,d.currency]);
    if(d.stageSemanticId==='P'){const open=result.openStages[key]??={count:0,amount:0,missing:0};open.count++;if(amountKnown)open.amount+=Number(d.amount);else open.missing++;}
    if(inPeriod){const s=result.stages[key]??={count:0,amount:0,missing:0};s.count++;if(amountKnown)s.amount+=Number(d.amount);else s.missing++;result.latest.push(d);}
  }
  for(const c of Object.values(result.currencies))c.average=c.wonCount&&!c.missingWon?c.wonAmount/c.wonCount:null;
  result.latest.sort((a,b)=>timestamp(b.createdAt)-timestamp(a.createdAt)||Number(b.id)-Number(a.id));result.latest=result.latest.slice(0,20);return result;
}
