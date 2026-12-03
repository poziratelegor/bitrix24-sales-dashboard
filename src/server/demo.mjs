export function demoSnapshot(now=Date.now()){
 const day=86400000,iso=days=>new Date(now-days*day).toISOString();
 const categories=[{id:1,name:'Демонстрационная воронка'}],stages=[{categoryId:1,statusId:'NEW',name:'Новая',sort:10},{categoryId:1,statusId:'PROPOSAL',name:'Предложение',sort:20},{categoryId:1,statusId:'WON',name:'Выиграна',sort:30}];
 const deals=Array.from({length:28},(_,i)=>({id:i+1,title:['Поставка оборудования','Продление сервиса','Внедрение системы','Сопровождение проекта'][i%4]+' · пример '+(i+1),categoryId:1,stageId:i>24?'WON':i%2?'PROPOSAL':'NEW',stageSemanticId:i>24?'S':'P',currency:'RUB',amount:i%5===0?0:(i+1)*12500,createdAt:iso(45-i),updatedAt:iso(i<12?i+1:60+i),closedAt:iso(i>24?2:10),assignedById:i%2+1}));
 const activities=deals.filter((_,i)=>i%3===0).map((d,i)=>({id:i+1,ownerId:d.id,completed:false,deadline:iso(i+2),updatedAt:iso(i+1)}));
 const history=[];for(let i=0;i<12;i++){history.push({id:i*2+1,ownerId:100+i,categoryId:1,stageId:'NEW',stageSemanticId:'P',createdAt:iso(90+i)},{id:i*2+2,ownerId:100+i,categoryId:1,stageId:'PROPOSAL',stageSemanticId:'P',createdAt:iso(85+i)});}
 for(const d of deals)history.push({id:1000+d.id,ownerId:d.id,categoryId:1,stageId:d.stageId,stageSemanticId:d.stageSemanticId,createdAt:iso(d.id<13?10:80)});
 return{deals,activities,tasks:[],history,categories,stages,users:[{id:1,name:'Менеджер',lastName:'А'},{id:2,name:'Менеджер',lastName:'Б'}],coverage:Object.fromEntries(['deals','activities','tasks','history','categories'].map(k=>[k,{complete:true,total:null,loaded:k==='deals'?deals.length:0}])),demo:true};
}
