(function(root,factory){
  'use strict';
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;
  else root.CustomerDelivery=api;
})(typeof globalThis!=='undefined'?globalThis:this,function(){
  'use strict';
  const STEPS=[
    {status:'WAITING',label:'暂时无人接单',description:'正在等待外卖员接单。'},
    {status:'ACCEPTED',label:'外卖员已接单',description:'外卖员正在前往取餐点。'},
    {status:'PICKED_UP',label:'外卖员已拿到外卖',description:'外卖员已取餐，正在送往寝室。'},
    {status:'DELIVERED',label:'外卖员已送到',description:'外卖已送到指定寝室。'},
  ];
  function getFoodProgress(order){
    const enabled=order?.service==='food'&&order.status==='paid';
    const index=enabled?Math.max(0,STEPS.findIndex(s=>s.status===order.deliveryStatus)):-1;
    const events=Array.isArray(order?.deliveryEvents)?order.deliveryEvents:[];
    const current=STEPS[index];
    return {
      enabled,index,status:current?.status||null,
      label:current?.label||(order?.status==='cancelled'?'订单已取消':order?.service==='food'?'待付款后安排配送':'此订单不适用外卖配送'),
      description:current?.description||(order?.status==='cancelled'?'该体验订单已取消，不会安排配送。':'模拟付款后，可体验接单、取餐和送到的进度。'),
      next:enabled&&index<STEPS.length-1?STEPS[index+1].status:null,
      steps:STEPS.map((step,i)=>({...step,at:i<=index?(events.find(e=>e.status===step.status)?.at||(i===0?(order.paidAt||order.createdAt):null)):null})),
    };
  }
  function advanceFoodDelivery(order,nextStatus,at=new Date().toISOString()){
    const progress=getFoodProgress(order);
    if(!progress.enabled)throw new Error('仅已模拟付款的外卖体验单可演示配送进度');
    const nextIndex=STEPS.findIndex(s=>s.status===nextStatus);
    if(nextIndex<0)throw new Error('无效的配送状态');
    if(nextIndex===progress.index)return order;
    if(nextStatus!==progress.next)throw new Error('请按接单、取餐、送到的顺序演示');
    if(typeof at!=='string'||!Number.isFinite(Date.parse(at)))throw new Error('无效的配送时间');
    const deliveryEvents=progress.steps.slice(0,progress.index+1).map(step=>({status:step.status,at:step.at}));
    deliveryEvents.push({status:nextStatus,at});
    return {...order,deliveryStatus:nextStatus,deliveryEvents};
  }
  return {getFoodProgress,advanceFoodDelivery};
});
