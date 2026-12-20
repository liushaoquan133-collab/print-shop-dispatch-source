(function(root,factory){
  'use strict';
  if(typeof module==='object'&&module.exports)module.exports=factory(require('./pricing'),require('./id'));
  else root.CustomerWorkflow=factory(root.CustomerPricing,root.crypto);
})(typeof globalThis!=='undefined'?globalThis:this,function(P,crypto){
  'use strict';
  const paths={food:['SUBMITTED','ACCEPTED','DELIVERING','DELIVERED','RECEIVED'],print:['SUBMITTED','ACCEPTED','PRINTING','READY_FOR_DELIVERY','DELIVERING','DELIVERED','RECEIVED'],parcel:['SUBMITTED','ACCEPTED','TO_STATION','VALUATING','AWAITING_PAYMENT','DELIVERING','DELIVERED','RECEIVED']};
  const labels={
    food:{SUBMITTED:'暂时无人接单',ACCEPTED:'外卖员已接单',DELIVERING:'外卖员已拿到外卖，正在配送',DELIVERED:'外卖员已送到，等待客户确认',RECEIVED:'客户已确认收到'},
    print:{SUBMITTED:'已发单',ACCEPTED:'老板已接单',PRINTING:'正在打印',READY_FOR_DELIVERY:'打印完成，等待配送',DELIVERING:'正在配送',DELIVERED:'已送到，等待客户确认',RECEIVED:'客户已确认收到'},
    parcel:{SUBMITTED:'已发单',ACCEPTED:'骑手已接单',TO_STATION:'骑手正在赶往快递站',VALUATING:'骑手已拿到快递，正在估价',AWAITING_PAYMENT:'估价完成，等待付款',DELIVERING:'正在配送到寝室',DELIVERED:'已送到，等待客户确认',RECEIVED:'客户已确认收到'}
  };
  function fail(message,status=400){const e=new Error(message);e.statusCode=status;throw e;}
  function timestamp(at){const date=new Date(at===undefined?Date.now():at);if(!Number.isFinite(date.getTime()))fail('时间无效');return date.toISOString();}
  function text(value,max=500){if(value===undefined||value===null)return '';if(typeof value!=='string'||value.length>max)fail('文字字段格式不正确');return value.trim();}
  function createOrder(input,at){
    if(!input||typeof input!=='object'||Array.isArray(input)||!Object.prototype.hasOwnProperty.call(paths,input.service))fail('请选择有效服务');
    const a=input.address;
    if(!a||!['大一','大二'].includes(a.area)||!({'大一':['A栋','B栋'],'大二':['B栋','C栋','D栋']}[a.area]).includes(a.building)||!text(a.room,50)||!text(a.name,50)||!/^1[3-9]\d{9}$/.test(a.phone))fail('请填写完整寝室地址和手机号');
    const service=input.service,pickup=text(input.pickup,200),code=text(input.code,500);
    if(service!=='print'&&!pickup)fail('请填写取件位置');
    if(service!=='print'&&!code)fail(service==='food'?'请填写取餐信息':'请填写取件码');
    let files=[],quote=null;
    if(service==='print'){
      if(!Array.isArray(input.files)||!input.files.length||input.files.length>20)fail('每单需要 1～20 个打印文件');
      const ids=new Set();
      files=input.files.map((f,i)=>{if(!f||typeof f!=='object')fail('打印文件无效');const id=text(f.id,100)||'file-'+i;if(ids.has(id))fail('文件编号重复');ids.add(id);const name=text(f.name,200);if(!name)fail('文件名为空');if(f.pages!==null&&(!Number.isInteger(f.pages)||f.pages<1||f.pages>10000))fail('页数必须为 1～10000 的整数');if(!Number.isInteger(f.copies)||f.copies<1||f.copies>999)fail('份数必须为 1～999 的整数');return{id,name,pages:f.pages,copies:f.copies,duplex:f.duplex===true,sample:f.sample===true,sizeLabel:text(f.sizeLabel,50)};});
      if(files.every(f=>f.pages!==null))quote=P.quotePrint(files);
    }else if(service==='food')quote=P.quoteErrand(input.urgent===true);
    const now=timestamp(at),id=crypto.randomUUID();
    return{id,no:'TY'+Date.parse(now).toString().slice(-10)+id.slice(0,4),service,status:quote?'unpaid':'review',totalCents:quote?quote.totalCents:null,quote,address:{area:a.area,building:a.building,room:a.room.trim(),name:a.name.trim(),phone:a.phone},files,urgent:input.urgent===true,pickup,code,note:text(input.note,1000),createdAt:now,paidAt:null,shared:true,workflowStatus:'SUBMITTED',events:[{status:'SUBMITTED',at:now,by:'customer'}],photos:{},parcelSize:null,updatedAt:now};
  }
  function availableActions(o,role){
    if(!o||!paths[o.service]||o.status==='cancelled'||o.workflowStatus==='RECEIVED')return[];
    const s=o.workflowStatus, actions=[];
    const add=(action,label,extra)=>actions.push({action,label,...extra});
    if(role==='customer'){
      if(o.status==='unpaid'&&o.totalCents>0&&((o.service==='parcel'&&s==='AWAITING_PAYMENT')||(o.service!=='parcel'&&s==='SUBMITTED')))add('pay','模拟付款');
      if(s==='DELIVERED')add('confirm_received','确认收货');
    }
    if(role==='merchant'){
      if(o.service==='print'){
        if(s==='SUBMITTED'&&o.status==='review')add('quote','核实页数并报价',{pagesRequired:true});
        if(s==='SUBMITTED'&&o.status==='paid')add('accept','接单');
        if(s==='ACCEPTED')add('start_print','开始打印');
        if(s==='PRINTING')add('finish_print','打印完成');
      }
      if(o.service==='parcel'&&s==='VALUATING')add('quote','确认大小并核价',{quoteRequired:true});
    }
    if(role==='rider'){
      if(s==='SUBMITTED'&&(o.service==='parcel'||(o.service==='food'&&o.status==='paid')))add('accept','接单');
      if(o.service==='food'&&s==='ACCEPTED')add('pickup','已取餐，开始配送');
      if(o.service==='parcel'&&s==='ACCEPTED')add('depart','出发前往驿站');
      if(o.service==='parcel'&&s==='TO_STATION')add('pickup','上传取件照片',{photoRequired:true});
      if(o.service==='print'&&s==='READY_FOR_DELIVERY')add('start_delivery','开始配送');
      if(s==='DELIVERING')add('deliver','上传送达照片',{photoRequired:true});
    }
    return actions;
  }
  function transition(order,role,action,payload={},at){
    if(!['customer','merchant','rider'].includes(role))fail('演示角色无效',403);
    const option=availableActions(order,role).find(x=>x.action===action);
    if(!option)fail('当前角色或状态不允许此操作',409);
    if(!payload||typeof payload!=='object'||Array.isArray(payload))fail('操作参数无效');
    const o=JSON.parse(JSON.stringify(order)),now=timestamp(at);
    if(option.photoRequired){if(typeof payload.photo!=='string'||!/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+=*$/.test(payload.photo))fail('请上传 JPEG、PNG 或 WebP 照片');o.photos[action==='deliver'?'delivery':'pickup']={url:payload.photo,at:now};}
    if(action==='quote'){
      if(o.service==='print'){
        if(!Array.isArray(payload.pages)||payload.pages.length!==o.files.length)fail('请填写所有文件页数');
        const ids=new Set(payload.pages.map(p=>p&&p.id));if(ids.size!==o.files.length)fail('文件编号无效');
        o.files=o.files.map(f=>{const p=payload.pages.find(p=>p&&p.id===f.id);if(!p)fail('缺少文件页数');if(!Number.isInteger(p.pages)||p.pages<1||p.pages>10000)fail('页数必须为 1～10000 的整数');return{...f,pages:p.pages};});
        o.quote=P.quotePrint(o.files);o.totalCents=o.quote.totalCents;
      }else{if(!['small','medium','large'].includes(payload.parcelSize)||!Number.isSafeInteger(payload.amountCents)||payload.amountCents<=0||payload.amountCents>10000000)fail('请输入有效包裹大小和金额');o.parcelSize=payload.parcelSize;o.totalCents=payload.amountCents;o.quote={parcelSize:o.parcelSize,totalCents:o.totalCents};o.workflowStatus='AWAITING_PAYMENT';}
      o.status='unpaid';
    }else if(action==='pay'){o.status='paid';o.paidAt=now;if(o.service==='parcel')o.workflowStatus='DELIVERING';}
    else{o.workflowStatus=({accept:'ACCEPTED',depart:'TO_STATION',start_print:'PRINTING',finish_print:'READY_FOR_DELIVERY',start_delivery:'DELIVERING',deliver:'DELIVERED',confirm_received:'RECEIVED',pickup:o.service==='parcel'?'VALUATING':'DELIVERING'})[action];}
    o.updatedAt=now;o.events.push({status:o.workflowStatus,at:now,by:role});return o;
  }
  function getProgress(o){
    if(!o||!paths[o.service])return{label:'未知订单',description:'',steps:[],index:0};
    const steps=paths[o.service].map(status=>({status,label:labels[o.service][status],at:(o.events||[]).find(e=>e.status===status)?.at||null}));
    let label=labels[o.service][o.workflowStatus]||'已提交';
    if(o.workflowStatus==='SUBMITTED'&&o.status==='unpaid')label='等待模拟付款';
    if(o.workflowStatus==='SUBMITTED'&&o.status==='review')label=o.service==='print'?'等待人工核页':'等待骑手接单';
    const description=o.workflowStatus==='DELIVERED'?'骑手已上传送达照片，请检查后确认收货。':o.workflowStatus==='RECEIVED'?'客户已确认收到，本单完成。':o.workflowStatus==='AWAITING_PAYMENT'?'商家已核价，模拟付款后骑手继续配送。':label;
    return{label,description,steps,index:Math.max(0,paths[o.service].indexOf(o.workflowStatus))};
  }
  return{createOrder,transition,availableActions,getProgress};
});
