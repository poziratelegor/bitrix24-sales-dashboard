import {buildQueue,summarize,stageStatistics,timestamp}from '/analytics.mjs?v=20261209';
const $=id=>document.getElementById(id);let snapshot=null,pollTimer=null,refreshTimer=null,loadingTimer=null,loadErrorCode="CLIENT_RENDER_FAILED";const loadingMessages=['Получаем данные CRM…','Загрузка продолжается — дождитесь ответа CRM…','Для большого объёма данных потребуется больше времени…'];const money=(n,c)=>n===null||n===undefined||n===''||!Number.isFinite(Number(n))?'Не указано':new Intl.NumberFormat('ru-RU',{style:'currency',currency:c||'RUB',maximumFractionDigits:0}).format(n||0);const date=d=>timestamp(d)===null?'—':new Intl.DateTimeFormat('ru-RU').format(new Date(d));
function text(tag,value,className){const el=document.createElement(tag);el.textContent=value;if(className)el.className=className;return el;}
function stage(d){return snapshot.stages.find(s=>String(s.categoryId)===String(d.categoryId)&&(String(s.statusId??'')===String(d.stageId)||String(s.id)===String(d.stageId)))?.name??d.stageId;}
function owner(d){const u=snapshot.users.find(x=>String(x.id)===String(d.assignedById));return u?[u.name,u.lastName].filter(Boolean).join(' '):'Сотрудник #'+(d.assignedById??'не указан');}
function ownerLink(d){const id=d.assignedById,el=text(snapshot.portalOrigin&&id!==null&&id!==undefined&&String(id)!=='0'?'a':'span',owner(d)+' · ID '+(id??'не указан'));if(el.tagName==='A'){el.href=snapshot.portalOrigin+'/company/personal/user/'+encodeURIComponent(id)+'/';el.target='_blank';el.rel='noopener noreferrer';}return el;}
function dealTitle(d){const el=text(snapshot.portalOrigin?'a':'span',d.title||'Сделка #'+d.id,'dealname');if(snapshot.portalOrigin){el.href=snapshot.portalOrigin+'/crm/deal/details/'+encodeURIComponent(d.id)+'/';el.target='_blank';el.rel='noopener noreferrer';}return el;}
function notice(message,type=''){const el=$('notice');el.textContent=message;el.className=type;el.hidden=!message;}
function startLoading(){if(loadingTimer)return;let index=0;$('loading').hidden=false;$('loading-message').textContent=loadingMessages[index];$('notice').hidden=true;loadingTimer=setInterval(()=>{index=(index+1)%loadingMessages.length;$('loading-message').textContent=loadingMessages[index];},5000);}
function stopLoading(){if(loadingTimer){clearInterval(loadingTimer);loadingTimer=null;}$('loading').hidden=true;}
function options(id,rows,label){const el=$(id),current=el.value;el.replaceChildren();if(label)el.append(new Option(label,''));for(const row of rows)el.append(new Option(row.name,String(row.id)));if([...el.options].some(o=>o.value===current))el.value=current;}
async function load(refresh=false){
 $('refresh').disabled=true;loadErrorCode='CLIENT_RENDER_FAILED';startLoading();let waiting=false;
 try{
  const endpoint='/api/snapshot'+(refresh?'?refresh=1':'');const r=await fetch(endpoint,{credentials:'same-origin',cache:'no-store'});
  if(r.status===401){$('login').hidden=false;$('dashboard').hidden=true;notice('Для просмотра данных войдите через Битрикс24.');return;}
  if(r.status===202){waiting=true;clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>load(),1500);return;}
  if(!r.ok){const e=await r.json().catch(()=>({}));loadErrorCode=typeof e.requestId==='string'&&/^[a-f0-9]{8}$/.test(e.requestId)?(e.code??'REQUEST_FAILED')+' ('+e.requestId+')':typeof e.code==='string'&&/^[A-Z0-9_]+$/.test(e.code)?e.code:'HTTP_'+r.status;throw Error();}
  const result=await r.json();if(result.status==='loading'){waiting=true;clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>load(),1500);return;}clearTimeout(refreshTimer);snapshot=result;$('login').hidden=true;$('dashboard').hidden=false;options('category',snapshot.categories,'Все воронки');options('owner',snapshot.users.map(u=>({id:u.id,name:[u.name,u.lastName].filter(Boolean).join(' ')})),'Все доступные');options('currency',[...new Set(snapshot.deals.map(d=>d.currency))].map(id=>({id,name:id})));$('updated').textContent='Обновлено '+new Intl.DateTimeFormat('ru-RU',{hour:'2-digit',minute:'2-digit'}).format(new Date());render();
 }catch{clearTimeout(refreshTimer);notice('Не удалось загрузить данные. Код: '+loadErrorCode,'error');}finally{if(!waiting){stopLoading();$('refresh').disabled=false;}}
}
function render(){
 if(!snapshot)return;
 const from=$('from').value,to=$('to').value;
 if(!from||!to||from>to){notice('Укажите корректные границы периода.','warning');return;}
 const end=new Date(to+'T00:00:00');end.setDate(end.getDate()+1);
 const category=$('category').value,assigned=$('owner').value,currency=$('currency').value;
 const filtered=snapshot.deals.filter(d=>(!category||String(d.categoryId)===category)&&(!assigned||String(d.assignedById)===assigned)&&d.currency===currency);
 const complete=Object.fromEntries(['deals','activities','tasks','history'].map(k=>[k,snapshot.coverage[k]?.complete===true]));
 const warnings=Object.entries(snapshot.coverage).filter(([,v])=>!v.complete).map(([k,v])=>k+': загружено '+v.loaded+(v.total!==null?' из '+v.total:'')+(v.error?' ('+v.error+')':''));
 notice(warnings.length?'Неполные данные. '+warnings.join('; '):snapshot.demo?'Демонстрационный режим. Все сделки и сотрудники вымышлены.':'',warnings.length?'warning':'');
 const wonDates=new Map();
 for(const h of snapshot.history)if(h.stageSemanticId==='S'&&timestamp(h.createdAt)!==null){const id=String(h.ownerId);if(!wonDates.has(id)||timestamp(h.createdAt)>timestamp(wonDates.get(id)))wonDates.set(id,h.createdAt);}
 const forSummary=filtered.map(d=>({...d,closedAt:wonDates.get(String(d.id))??null}));
 const summary=summarize(forSummary,{from:new Date(from+'T00:00:00').toISOString(),to:end.toISOString()});
 const metric=summary.currencies[currency]??{openAmount:0,wonCount:0,wonAmount:0,average:null,missingOpen:0,missingWon:0};
 const metricRows=[
  ['Открытый портфель',complete.deals?money(metric.openAmount,currency)+(metric.missingOpen?' · неполно: '+metric.missingOpen+' без суммы':''):'Неполные данные'],
  ['Выиграно за период',complete.deals&&complete.history?String(metric.wonCount):'Неполные данные'],
  ['Сумма побед',complete.deals&&complete.history?money(metric.wonAmount,currency)+(metric.missingWon?' · неполно: '+metric.missingWon+' без суммы':''):'Неполные данные'],
  ['Средний чек',!complete.deals||!complete.history?'Неполные данные':metric.average!==null?money(metric.average,currency):metric.wonCount===0?'Нет побед в периоде':'Неполно: '+metric.missingWon+' без суммы']
 ];
 $('metrics').replaceChildren();
 for(const[label,value]of metricRows){const div=document.createElement('div');div.append(text('dt',label),text('dd',value));$('metrics').append(div);}
 const queue=buildQueue({...snapshot,now:Date.now(),mode:$('mode').value,categoryId:category||null,currency,assignedById:assigned||null,complete});
 $('queuecount').textContent='Актуальное: '+queue.currentCount+' · Накопленный хвост: '+queue.backlogCount+(queue.unknownActivityCount?' · Неполная история активности: '+queue.unknownActivityCount:'');
 $('queue').replaceChildren();
 const reason=r=>r.code==='overdue'?'Просрочено CRM-дел: '+r.activityCount+'; задач: '+r.taskCount+'. Самый ранний срок: '+date(r.oldestDeadline)+' ('+r.days+' дн. просрочки). Приоритет: '+r.points+' баллов':r.code==='no-next-action'?'Нет незавершённых CRM-дел и задач: +30':r.code==='high-amount'?'Сумма в верхней четверти (порог '+money(r.threshold,r.currency)+'): +10':'Стадия: '+r.days.toFixed(1)+' дн. при медиане '+r.medianDays.toFixed(1)+' дн. по '+r.sampleCount+' прохождениям; '+(r.points===30?'20 + 10 за превышение 2×':'20')+' баллов';
 const shortReason=r=>r.code==='overdue'?'просроченное дело':r.code==='no-next-action'?'отсутствие следующего действия':r.code==='high-amount'?'крупную сумму':'задержку стадии';
 for(const d of queue.rows){
  const li=document.createElement('li'),score=text('div',d.score,'score');score.append(text('small','баллов'));
  const info=document.createElement('div'),metadata=document.createElement('div');
  info.append(dealTitle(d));metadata.className='dealmeta';metadata.append(text('span','Стадия: '+stage(d)+' · Ответственный в CRM: '),ownerLink(d),text('span',' · '+(d.activityKnown?'активность '+date(d.lastActivity):'активность известна не полностью')));info.append(metadata);
  info.append(text('div','Расчёт: '+d.contributions.map(r=>r.points+' баллов за '+shortReason(r)).join(' + ')+' = '+d.score+' баллов','score-breakdown'));
  const reasons=text('div','','reasons');for(const r of d.contributions)reasons.append(text('span',reason(r)+(r.provisional?' · данные неполные':''),'reason'));
  info.append(reasons);li.append(score,info,text('div',money(d.amount,currency),'money'));$('queue').append(li);
 }
 if(!queue.rows.length)$('queue').append(text('li','В этом режиме нет сделок с подтверждёнными признаками. Переключите режим или фильтры.','empty'));
 $('remaining').textContent='Ещё '+queue.remaining+' сделок с признаками';
 const open=filtered.filter(d=>d.stageSemanticId==='P');
 $('quality').textContent='Открытых: '+open.length+' · С нулевой или незаполненной суммой: '+open.filter(d=>!Number(d.amount)).length+' · Плановая дата закрытия прошла: '+open.filter(d=>timestamp(d.closedAt)!==null&&timestamp(d.closedAt)<Date.now()).length+'. Эти признаки не считаются оценкой работы сотрудника.';
 const stats=stageStatistics(snapshot.history);$('stages').replaceChildren();
 $('stages-title').textContent=snapshot.coverage.stages?.complete===false?'Воронка и скорость стадий · справочник неполный':'Воронка и скорость стадий';
 const stageRows=snapshot.stages.filter(s=>!category||String(s.categoryId)===category).sort((a,b)=>Number(a.categoryId)-Number(b.categoryId)||(Number(a.sort)||0)-(Number(b.sort)||0));
 const stageKeys=new Set(stageRows.map(s=>JSON.stringify([String(s.categoryId),s.statusId??s.id])));
 const unmappedOpen=open.filter(d=>!stageKeys.has(JSON.stringify([String(d.categoryId),d.stageId]))).length;
 for(const s of stageRows){
  const id=s.statusId??s.id,key=JSON.stringify([String(s.categoryId),id,currency]);
  const current=summary.openStages[key]??{count:0,amount:0,missing:0},created=summary.stages[key]??{count:0,amount:0,missing:0};
  const stat=stats.get(JSON.stringify([String(s.categoryId),id])),cat=snapshot.categories.find(x=>String(x.id)===String(s.categoryId)),tr=document.createElement('tr');
  const currentCount=complete.deals?current.count:'Неполные данные',currentAmount=complete.deals?money(current.amount,currency)+(current.missing?' · неполно: '+current.missing+' без суммы':''):'Неполные данные';
  const createdCount=complete.deals?created.count:'Неполные данные',createdAmount=complete.deals?money(created.amount,currency)+(created.missing?' · неполно: '+created.missing+' без суммы':''):'Неполные данные';
  for(const value of [(cat?.name??'Воронка')+' / '+s.name,currentCount,currentAmount,createdCount,createdAmount,stat?stat.median.toFixed(1)+' дн.':'—',stat?stat.mean.toFixed(1)+' дн.':'—',!complete.history?'Неполная история':stat?.count>=10?stat.count:((stat?.count??0)+' · мало данных')])tr.append(text('td',value));
  $('stages').append(tr);
 }
 if(stageRows.length){
  const createdGroups=Object.values(summary.stages),createdCount=createdGroups.reduce((n,g)=>n+g.count,0),createdAmount=createdGroups.reduce((n,g)=>n+g.amount,0),createdMissing=createdGroups.reduce((n,g)=>n+(g.missing??0),0),tr=document.createElement('tr');
  tr.className='total-row';
  const totalCurrentCount=complete.deals?String(open.length)+(unmappedOpen?' · '+unmappedOpen+' стадий не в справочнике':''):'Неполные данные';
  const totalCurrentAmount=complete.deals?money(metric.openAmount,currency)+(metric.missingOpen?' · неполно: '+metric.missingOpen+' без суммы':''):'Неполные данные';
  const totalCreatedCount=complete.deals?createdCount:'Неполные данные',totalCreatedAmount=complete.deals?money(createdAmount,currency)+(createdMissing?' · неполно: '+createdMissing+' без суммы':''):'Неполные данные';
  for(const value of ['Итого',totalCurrentCount,totalCurrentAmount,totalCreatedCount,totalCreatedAmount,'—','—','—'])tr.append(text('td',value));$('stages').append(tr);
 }
 if(!stageRows.length){const tr=document.createElement('tr'),td=text('td','Справочник стадий недоступен.');td.colSpan=8;tr.append(td);$('stages').append(tr);}
 $('stage-note').textContent=unmappedOpen?'Открытых сделок без совпавшей стадии в справочнике: '+unmappedOpen+'. В итог по портфелю они включены.':'';
 $('latest').replaceChildren();
 for(const d of summary.latest){const tr=document.createElement('tr'),titleCell=document.createElement('td'),ownerCell=document.createElement('td');titleCell.append(dealTitle(d));ownerCell.append(ownerLink(d));tr.append(titleCell);for(const value of [money(d.amount,currency),stage(d)])tr.append(text('td',value));tr.append(ownerCell,text('td',date(d.createdAt)));$('latest').append(tr);}
 if(!summary.latest.length){const tr=document.createElement('tr'),td=text('td','За выбранный период сделок нет.');td.colSpan=5;tr.append(td);$('latest').append(tr);}
}
$('refresh').addEventListener('click',load);$('filters').addEventListener('submit',e=>e.preventDefault());$('filters').addEventListener('change',render);$('mode').addEventListener('change',render);$('signin').addEventListener('click',()=>{$('loginstatus').textContent='Завершите вход в открывшейся вкладке. Здесь данные появятся автоматически.';clearInterval(pollTimer);let attempts=0;pollTimer=setInterval(async()=>{if(++attempts>200){clearInterval(pollTimer);$('loginstatus').textContent='Время входа истекло. Нажмите «Войти» ещё раз.';return;}try{const r=await fetch('/auth/poll',{cache:'no-store'});const d=await r.json();if(d.status==='complete'){clearInterval(pollTimer);load();}}catch{}},3000);});const today=new Date(),start=new Date(today.getFullYear(),today.getMonth(),1),local=d=>[d.getFullYear(),String(d.getMonth()+1).padStart(2,'0'),String(d.getDate()).padStart(2,'0')].join('-');$('from').value=local(start);$('to').value=local(today);load();
$('timezone').textContent='Часовой пояс периода: '+Intl.DateTimeFormat().resolvedOptions().timeZone;
