 'use strict';
// Customer business orders share dispatch.json with their delivery jobs. No simulated payments.
const crypto=require('node:crypto'),store=require('./store'),P=require('./customer-pricing');
const PATHS={food:['SUBMITTED','ACCEPTED','DELIVERING','DELIVERED'],print:['SUBMITTED','ACCEPTED','PRINTING','READY_FOR_DELIVERY','DELIVERING','DELIVERED','RECEIVED'],parcel:['SUBMITTED','ACCEPTED','TO_STATION','VALUATING','AWAITING_CONFIRMATION','READY_FOR_DELIVERY','DELIVERING','DELIVERED','RECEIVED']};
const LABELS={SUBMITTED:'已发单',ACCEPTED:'骑手已接单',TO_STATION:'骑手正在赶往快递站',VALUATING:'骑手已拿到快递，正在估价',AWAITING_CONFIRMATION:'估价完成，等待付款',PRINTING:'正在打印',READY_FOR_DELIVERY:'等待配送',DELIVERING:'正在配送到寝室',DELIVERED:'已送到，等待客户确认',RECEIVED:'客户已确认收到',PICKUP_RETAKE:'取件照片待补拍',CANCELLED:'已取消'};
function fail(message,statusCode=400){throw Object.assign(new Error(message),{statusCode});}
function text(value,max=500){if(value===undefined||value===null)return '';if(typeof value!=='string'||value.length>max)fail('文字字段格式不正确');return value.trim();}
function cents(value,allowZero=false){if(!Number.isSafeInteger(value)||value<(allowZero?0:1)||value>10000000)fail('请输入有效金额（整数分）');return value;}
function db(){const d=store.load();if(!Array.isArray(d.customers))d.customers=[];if(!Array.isArray(d.customerOrders))d.customerOrders=[];return d;}
function transaction(fn){const d=db(),snapshot=JSON.parse(JSON.stringify(d));try{const value=fn();store.saveNow();return value;}catch(e){for(const k of Object.keys(d))delete d[k];Object.assign(d,snapshot);throw e;}}
function event(o,status,by){o.workflowStatus=status;o.updatedAt=new Date(Math.max(Date.now(),(Date.parse(o.updatedAt)||0)+1)).toISOString();o.events.push({status,at:o.updatedAt,by});}
function issueSession(){return transaction(()=>{const token=crypto.randomBytes(32).toString('hex'),customer={id:crypto.randomUUID(),name:'访客客户',tokenHash:crypto.createHash('sha256').update(token).digest('hex'),createdAt:store.now()};db().customers.push(customer);return{token,customer:{id:customer.id,name:customer.name}};});}
function verify(token){if(typeof token!=='string'||!/^[a-f0-9]{64}$/.test(token))return null;const hash=crypto.createHash('sha256').update(token).digest('hex');return db().customers.find(c=>c.tokenHash===hash)||null;}
function get(id){return db().customerOrders.find(o=>o.id===id)||null;}
function own(id,customer){const o=get(id);if(!o||o.customerId!==customer.id)fail('订单不存在',404);return o;}
function canManage(o,user){return !!o&&!!user&&user.role==='admin'&&(user.id==='a1'||o.createdByAdminId===user.id);}
function managed(id,user){const o=get(id);if(!canManage(o,user))fail('订单不存在',404);return o;}
function associated(job){return job&&job.customerOrderId?get(job.customerOrderId):null;}
function actions(o,role){
 const a=[];const add=(action,label,extra)=>a.push({action,label,...extra});if(role==='merchant'&&o.refund&&o.refund.status==='PENDING_REVIEW'){add('approve_refund','同意退款');add('reject_refund','拒绝退款');}if(role==='merchant'&&o.refund&&['APPROVED','FAILED'].includes(o.refund.status))add('retry_refund','发起或重试退款');if(role==='merchant'&&o.appeal&&o.appeal.status==='OPEN')add('resolve_appeal','处理申诉');if(role==='merchant'&&o.status==='cancelled'&&o.handoffRequired&&(!o.handoff||o.handoff.status!=='RESOLVED'))add('resolve_handoff','记录物品交接完成');if(o.status==='cancelled'){if(role==='customer'&&!o.appeal)add('appeal','订单申诉');return a;}
 const s=o.workflowStatus;
 if(role==='customer'){if(o.status==='awaiting_payment'&&o.totalCents>0&&o.paymentStatus!=='PAID')add('pay','立即付款');if(s!=='RECEIVED'&&!(o.service==='food'&&s==='DELIVERED'))add('cancel',o.paymentStatus==='PAID'?'取消订单并申请退款':'取消订单');if(s==='DELIVERED'&&o.service!=='food')add('confirm_received','确认已收到');if((s==='DELIVERED'||s==='RECEIVED')&&!o.appeal)add('appeal','订单申诉');}
 if(role==='merchant'){
  if(s!=='RECEIVED'&&!(o.service==='food'&&s==='DELIVERED'))add('cancel',o.paymentStatus==='PAID'?'取消订单并申请退款':'取消订单');
  if(o.service==='print'){
   if(s==='SUBMITTED'&&!(o.paymentStatus==='PAID'))add('quote','核页与配送费报价',{pagesRequired:true});
   if(s==='SUBMITTED'&&(o.paymentStatus==='PAID'))add('accept','接单');
   if(s==='ACCEPTED')add('start_print','开始打印');if(s==='PRINTING')add('finish_print','打印完成');
  }
  if(o.service==='parcel'&&s==='VALUATING'){add('quote','确认包裹大小与报价',{quoteRequired:true});add('request_retake','退回骑手补拍');}
  if(!o.dispatchOrderId&&((o.service==='food'&&(o.paymentStatus==='PAID'))||(o.service==='print'&&s==='READY_FOR_DELIVERY')||(o.service==='parcel'&&s==='SUBMITTED')))add('dispatch','安排骑手配送',{dispatchRequired:true});
 }
 if(role==='rider'){
  if(o.service==='parcel'&&s==='ACCEPTED')add('depart','出发前往快递站');
  if(o.service==='parcel'&&['TO_STATION','PICKUP_RETAKE'].includes(s))add('pickup',s==='PICKUP_RETAKE'?'重新拍摄取件照片':'上传取件照片',{photoRequired:true});
  if((o.service==='food'&&s==='ACCEPTED')||(o.service!=='food'&&s==='READY_FOR_DELIVERY'))add('delivering',o.service==='food'?'已拿到外卖，开始配送':'开始配送');
  if(s==='DELIVERING')add('deliver','拍照并确认送达',{photoRequired:true});
 }
 return a;
}
function label(o){if(o.status==='cancelled')return '已取消';if(o.service==='food'&&o.workflowStatus==='DELIVERED')return '已送到，订单完成';if(o.workflowStatus==='SUBMITTED'){if(o.status==='review')return o.service==='print'?'等待老板核页与配送费报价':'已发单，等待安排骑手';if(o.status==='awaiting_payment')return '等待付款';if(o.service==='food')return Date.now()-Date.parse(o.paidAt||o.createdAt)>20*60000?'暂时无人接单':'等待骑手接单';}
 if(o.service==='food'&&o.workflowStatus==='ACCEPTED')return '外卖员已接单';if(o.service==='food'&&o.workflowStatus==='DELIVERING')return '外卖员已拿到外卖，正在配送';if(o.service==='print'&&o.workflowStatus==='ACCEPTED')return '老板已接单';if(o.service==='print'&&o.workflowStatus==='READY_FOR_DELIVERY'){const job=o.dispatchOrderId&&require('./orders').getOrder(o.dispatchOrderId);if(job&&job.riderId)return '骑手已接单，等待取打印资料';if(job)return Date.now()-Date.parse(job.createdAt)>20*60000?'暂时无人接单':'等待骑手接单';return '打印完成，等待发布配送任务';}return LABELS[o.workflowStatus]||'已发单';}
function progressView(o){
 const path=PATHS[o.service]||[],events=o.events||[];
 const milestones=events.filter((e,i)=>i===0||e.status!==events[i-1].status);
 const stepLabel=status=>status==='DELIVERED'&&o.service==='food'?'已送到，订单完成':status==='ACCEPTED'&&o.service==='print'?'老板已接单':LABELS[status]||status;
 let steps=path.map(status=>({status,label:stepLabel(status),at:[...milestones].reverse().find(e=>e.status===status)?.at||null}));
 let index=Math.max(0,path.indexOf(o.workflowStatus));
 if(o.workflowStatus==='PICKUP_RETAKE'){
  const at=steps.findIndex(x=>x.status==='VALUATING');
  steps.splice(at+1,0,{status:'PICKUP_RETAKE',label:LABELS.PICKUP_RETAKE,at:o.pickupReview&&o.pickupReview.requestedAt});index=at+1;
 }
 let description=o.workflowStatus==='DELIVERED'?(o.service==='food'?'订单已送达，有问题可发起订单申诉。':'骑手已上传送达照片，请检查后确认收货。'):o.status==='awaiting_payment'?'请支付订单费用；未配置支付服务时无法付款。':label(o);
 if(o.status==='cancelled'){
  const seen=new Set();steps=events.filter(e=>LABELS[e.status]&&!seen.has(e.status)&&(seen.add(e.status),true)).map(e=>({status:e.status,label:stepLabel(e.status),at:e.at}));
  if(!seen.has('CANCELLED'))steps.push({status:'CANCELLED',label:'已取消',at:o.updatedAt});index=steps.findIndex(x=>x.status==='CANCELLED');
  description=o.paymentStatus==='PAID'?'订单已取消，退款按老板审核和支付渠道结果处理。':'订单已取消；未付款无需退款。';
 }
 return{label:label(o),description,steps,index};
}
function serialize(o,role='customer'){
 const result=JSON.parse(JSON.stringify(o));delete result.customerId;delete result.idempotencyKey;delete result.inputHash;delete result.paid;
 const prefix=role==='reviewer'?'/api/rider/reviews/':role==='admin'?'/api/admin/customer-orders/':role==='rider'?'/api/rider/customer-orders/'+o.dispatchOrderId+'/':'/api/customer/orders/';
 result.files=(o.files||[]).map(f=>({...f,downloadUrl:(role==='rider'?prefix:prefix+o.id+'/')+'files/'+f.uploadId}));
 result.photos={};for(const kind of ['pickup','delivery'])if(o.photos[kind])result.photos[kind]={at:o.photos[kind].at,url:(role==='rider'?prefix:prefix+o.id+'/')+'photos/'+kind};
 const progress=progressView(o);result.progress=progress;
 result.actions=actions(o,'customer');if(role==='admin')result.merchantActions=actions(o,'merchant');if(role==='rider')result.riderActions=actions(o,'rider');
 result.paymentStatus=o.paymentStatus||'UNPAID';result.refund=o.refund||{status:'NONE'};result.payment={configured:false};return result;
}
function create(customer,input,key){
 if(typeof key!=='string'||!/^[A-Za-z0-9_-]{8,100}$/.test(key))fail('请提供8～100位有效幂等编号');
 const inputHash=crypto.createHash('sha256').update(JSON.stringify(input)).digest('hex');const old=db().customerOrders.find(o=>o.customerId===customer.id&&o.idempotencyKey===key);if(old){if(old.inputHash!==inputHash)fail('此下单编号已用于不同内容，请刷新后重试',409);return old;}
 if(!input||typeof input!=='object'||!Object.hasOwn(PATHS,input.service))fail('请选择有效服务');
 const a=input.address;if(!a||!['大一','大二'].includes(a.area)||!({'大一':['A栋','B栋'],'大二':['B栋','C栋','D栋']}[a.area]).includes(a.building)||!text(a.room,50)||!text(a.name,50)||!/^1[3-9]\d{9}$/.test(a.phone))fail('请填写完整寝室地址和手机号');
 const pickup=text(input.pickup,200),code=text(input.code,500);if(input.service!=='print'&&(!pickup||!code))fail('请填写取件位置及取件信息');
 const files=input.service==='print'?input.files:[];if(input.service==='print'&&(!Array.isArray(files)||!files.length||files.some(f=>!f.uploadId||f.sample)))fail('请上传真实原件');
 const quote=input.service==='food'?P.quoteErrand(input.urgent===true):input.service==='print'&&files.every(f=>f.pages!==null)?{...P.quotePrint(files),printCents:P.quotePrint(files).totalCents,deliveryFeeCents:null}:null;
 const estimatedQuote=input.service==='print'&&files.every(f=>Number.isInteger(f.pages||f.estimatedPages))?{...P.quotePrint(files.map(f=>({...f,pages:f.pages||f.estimatedPages}))),estimated:true}:null;
 const now=store.now(),id=crypto.randomUUID();const o={id,no:'KH'+Date.now().toString()+id.slice(0,4),customerId:customer.id,createdByAdminId:'a1',service:input.service,address:{area:a.area,building:a.building,room:a.room.trim(),name:a.name.trim(),phone:a.phone},pickup,code,note:text(input.note,1000),urgent:input.service==='food'&&input.urgent===true,files:files||[],quote,estimatedQuote,estimatedTotalCents:estimatedQuote?estimatedQuote.totalCents:null,totalCents:input.service==='food'?quote.totalCents:null,status:input.service==='food'?'awaiting_payment':'review',quoteConfirmed:false,quoteVersion:input.service==='food'?1:0,paymentStatus:'UNPAID',refund:{status:'NONE'},workflowStatus:'SUBMITTED',createdAt:now,updatedAt:now,photos:{},events:[{status:'SUBMITTED',by:'customer',at:now}],dispatchOrderId:null,idempotencyKey:key,inputHash};
 return transaction(()=>{db().customerOrders.unshift(o);return o;});
}
function cancel(o,by,reason){
 if(o.status==='cancelled')return o;
 o.handoffRequired=!!(o.photos.pickup||['PRINTING','READY_FOR_DELIVERY','DELIVERING'].includes(o.workflowStatus));
 const job=o.dispatchOrderId&&require('./orders').getOrder(o.dispatchOrderId);
 if(job&&job.status!=='DELIVERED'){job.status='CANCELLED';job.cancelledAt=store.now();job.dueAt=null;job.events.push({at:store.now(),by,action:'取消',detail:'客户订单取消，停止配送并联系老板交接'});for(const p of job.penaltyRecords||[])if(p.status==='ACTIVE'){p.status='WAIVED';p.waivedAt=store.now();p.waiveReason='客户取消订单';}}
 if(o.handoffRequired)o.handoff={status:'PENDING',requestedAt:store.now()};o.status='cancelled';o.cancelReason=text(reason,500);event(o,'CANCELLED',by);
 if(o.paymentStatus==='PAID')require('./customer-payments').ensureRefund(o);return o;
}
function customerAction(id,customer,action,payload={}){return transaction(()=>{const o=own(id,customer);if(action==='cancel'&&o.status==='cancelled')return o;if(action==='confirm_received'&&o.workflowStatus==='RECEIVED'&&o.service!=='food')return o;
 if(!actions(o,'customer').some(a=>a.action===action)||action==='pay')fail('当前状态不允许此操作',409);
 if(action==='cancel')return cancel(o,'customer',payload.reason);
 if(action==='appeal'){const reason=text(payload.reason,1000);if(!reason)fail('请填写申诉原因');if(o.appeal&&o.appeal.status==='OPEN')return o;o.appeal={status:'OPEN',reason,at:store.now()};event(o,o.workflowStatus,'customer');}
 else event(o,'RECEIVED','customer');return o;});}
function adminAction(id,admin,payload){return transaction(()=>{const o=managed(id,admin),action=payload.action;
 if(action==='dispatch'&&o.dispatchOrderId)return o;
 if(!actions(o,'merchant').some(a=>a.action===action))fail('当前状态不允许此操作',409);
 if(action==='cancel'){if(payload.expectedUpdatedAt!==o.updatedAt)fail('订单已变化，请刷新后重新取消',409);const reason=text(payload.reason,500);if(!reason)fail('请填写取消原因');return cancel(o,'merchant',reason);}
 if(['approve_refund','reject_refund'].includes(action)&&o.refund&&o.refund.status!=='PENDING_REVIEW'){if(action==='approve_refund'&&['APPROVED','PROCESSING','SUCCEEDED'].includes(o.refund.status))return o;fail('退款已审核',409);}
 if(action==='approve_refund'){o.refund.status='APPROVED';o.refund.reviewedBy={id:admin.id,name:admin.name};o.refund.reviewedAt=store.now();event(o,o.workflowStatus,'merchant');return o;}if(action==='reject_refund'){const reason=text(payload.reason,500);if(!reason)fail('请填写拒绝原因');o.refund.status='REJECTED';o.refund.reviewReason=reason;event(o,o.workflowStatus,'merchant');return o;}if(action==='retry_refund')return o;if(action==='resolve_appeal'){const reason=text(payload.reason,1000);if(!reason)fail('请填写处理说明');o.appeal.status='RESOLVED';if(payload.expectedUpdatedAt!==undefined&&payload.expectedUpdatedAt!==o.updatedAt)fail('订单已变化，请刷新后处理',409);o.appeal.result=reason;o.appeal.resolvedAt=store.now();o.appeal.reviewedBy={id:admin.id,name:admin.name};event(o,o.workflowStatus,'merchant');return o;}
 if(action==='resolve_handoff'){
  if(payload.expectedUpdatedAt!==o.updatedAt)fail('订单已变化，请刷新后处理交接',409);
  const reason=text(payload.reason,1000);if(!reason)fail('请填写交接处理说明');
  o.handoff={...(o.handoff||{}),status:'RESOLVED',result:reason,resolvedAt:store.now(),reviewedBy:{id:admin.id,name:admin.name}};
  event(o,o.workflowStatus,'merchant');o.events.at(-1).label='物品交接已完成';return o;
 }
 if(action==='request_retake'){
  if(payload.expectedUpdatedAt!==o.updatedAt)fail('审核信息已变化，请刷新',409);
  const reason=text(payload.reason,500);if(!reason)fail('请填写补拍原因');
  o.pickupReview={status:'RETAKE_REQUESTED',reason,requestedAt:store.now(),reviewedBy:{id:admin.id,name:admin.name,role:'admin'}};
  event(o,'PICKUP_RETAKE','merchant');return o;
 }
 if(action==='quote'){if(payload.expectedUpdatedAt!==o.updatedAt)fail('订单报价已变化，请刷新后重新审核',409);if(o.paymentStatus==='PENDING'||o.paymentStatus==='PAID')fail('支付处理中或已支付，不可修改报价',409);
  if(o.service==='print'){
   if(payload.wpsConfirmed!==true&&payload.inspectionSource!=='wps-manual')fail('请先用WPS核实打印页数');
   if(!Array.isArray(payload.pages)||payload.pages.length!==o.files.length||new Set(payload.pages.map(p=>p&&p.id)).size!==o.files.length)fail('请核实所有文件页数');
   o.files=o.files.map(f=>{const row=payload.pages.find(p=>p&&p.id===f.id);if(!row||!Number.isInteger(row.pages)||row.pages<1||row.pages>10000)fail('页数必须为1～10000的整数');return{...f,pages:row.pages,verified:true,verification:'wps-manual'};});
   const print=P.quotePrint(o.files),fee=cents(payload.deliveryFeeCents,true);o.quote={...print,printCents:print.totalCents,deliveryFeeCents:fee,totalCents:print.totalCents+fee};o.totalCents=o.quote.totalCents;
  }else{if(!['small','medium','large'].includes(payload.parcelSize))fail('请选择包裹大小');o.parcelSize=payload.parcelSize;o.totalCents=cents(payload.amountCents);o.quote={parcelSize:o.parcelSize,totalCents:o.totalCents};event(o,'AWAITING_CONFIRMATION','merchant');}
  o.reviewedBy={id:admin.id,name:admin.name,role:'admin',at:store.now()};o.quoteVersion++;o.quoteConfirmed=false;o.status='awaiting_payment';event(o,o.workflowStatus,'merchant');
 }else if(action==='dispatch'){
  const reward=cents(payload.riderAmountCents),fromAddr=text(payload.fromAddr,200);if(!fromAddr)fail('请填写骑手取件位置');
  const result=require('./orders').createOrder({fromAddr,toAddr:[o.address.area,o.address.building,o.address.room+'室'].join(' · '),note:'客户订单 '+o.no,amount:reward/100,urgent:o.urgent,deliveryMinutes:payload.deliveryMinutes,penaltyAmount:payload.penaltyAmount,adminId:o.createdByAdminId,adminName:admin.name});if(!result.ok)fail(result.error);
  result.order.customerOrderId=o.id;o.dispatchOrderId=result.order.id;o.riderAmountCents=reward;event(o,o.workflowStatus,'merchant');
 }else event(o,{accept:'ACCEPTED',start_print:'PRINTING',finish_print:'READY_FOR_DELIVERY'}[action],'merchant');return o;});}
function photoData(value){if(typeof value!=='string')fail('请上传照片');const m=/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);if(!m||m[2].length%4!==0)fail('照片格式无效');const bytes=Buffer.from(m[2],'base64');if(bytes.length>5*1024*1024)fail('照片不能超过5MB',413);const valid=m[1]==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):m[1]==='jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';if(!valid)fail('照片内容与格式不符');return{bytes,type:'image/'+m[1]};}
function forRider(dispatchId,rider){const job=require('./orders').getOrder(dispatchId);const o=associated(job);if(!job||job.riderId!==rider.id||!o)fail('订单不存在',404);return o;}
function riderAction(dispatchId,rider,payload){const o=forRider(dispatchId,rider),action=payload.action;if(action==='delivering'||action==='start_delivery'){const result=require('./orders').riderUpdate(dispatchId,rider,'delivering');if(!result.ok)fail(result.error,409);return get(o.id);}return transaction(()=>{if(!actions(o,'rider').some(a=>a.action===action))fail('当前状态不允许此操作',409);if(action==='pickup'){photoData(payload.photo);o.photos.pickup={data:payload.photo,at:store.now()};if(o.pickupReview)o.pickupReview={...o.pickupReview,status:'RESUBMITTED',resubmittedAt:store.now()};event(o,'VALUATING','rider');}else if(action==='depart')event(o,'TO_STATION','rider');return o;});}
function beforeDispatch(job,action,photo){const o=associated(job);if(!o)return null;if(o.status==='cancelled')return{ok:false,error:'客户订单已取消'};
 if(action==='grab')return null;
 if(action==='cancel')return null;
 if(action==='republish')return{ok:false,error:'关联客户单不能从旧派单入口重新发布，请在客户工作台处理'};
 if(!actions(o,'rider').some(a=>a.action===action))return{ok:false,error:'客户订单当前阶段不允许配送操作'};
 if(action==='deliver')try{photoData(photo);}catch(e){return{ok:false,error:e.message};}return null;
}
function onDispatch(job,action,photo){const o=associated(job);if(!o)return;
 if(action==='grab'){if(o.service!=='print')event(o,'ACCEPTED','rider');}
 if(action==='delivering')event(o,'DELIVERING','rider');
 if(action==='deliver'){o.photos.delivery={data:photo,at:store.now()};event(o,'DELIVERED','rider');}
 if(action==='cancel')cancel(o,'merchant','老板取消订单');
}
function dispatchView(job){const o=associated(job);return o?{customerOrderId:o.id,handoffRequired:o.handoffRequired===true,handoffPending:o.handoffRequired===true&&(!o.handoff||o.handoff.status!=='RESOLVED'),handoff:o.handoff,customerPickupReview:o.pickupReview,customerService:o.service,customerWorkflowStatus:o.workflowStatus,customerStatusLabel:label(o),customerActions:job.riderId?actions(o,'rider'):[]}:{};}
function pausePenalty(job){const o=associated(job);return !!o&&o.service==='parcel'&&job.status!=='DELIVERING'&&job.status!=='DELIVERED';}

function canReview(user){return !!user&&user.role==='rider'&&!!db().riders.find(r=>r.id===user.id&&r.canReview===true);}
function setReviewer(admin,id,value){if(!admin||admin.role!=='admin'||admin.id!=='a1')fail('只有老板可以设置审核权限',403);if(typeof value!=='boolean')fail('审核权限无效');return transaction(()=>{const r=db().riders.find(r=>r.id===id);if(!r)fail('骑手不存在',404);r.canReview=value;return{id:r.id,name:r.name,canReview:r.canReview};});}
function reviewAction(id,user,payload){if(!canReview(user))fail('没有审核权限',403);return transaction(()=>{const o=get(id);if(!o||o.service!=='parcel'||o.workflowStatus!=='VALUATING')fail('当前订单不可审核',409);if(!['quote','request_retake'].includes(payload.action)||payload.expectedUpdatedAt!==o.updatedAt)fail('审核信息已变化，请刷新',409);const priorEvents=o.events.length;const result=adminAction(id,{role:'admin',id:'a1',name:user.name},payload);result.events.slice(priorEvents).forEach(e=>{e.by='reviewer';});if(payload.action==='request_retake')result.pickupReview.reviewedBy={id:user.id,name:user.name,role:'rider'};else result.reviewedBy={id:user.id,name:user.name,role:'rider',at:store.now()};return result;});}

module.exports={cancel,canReview,setReviewer,reviewAction,db,transaction,issueSession,verify,get,own,managed,canManage,serialize,create,customerAction,adminAction,forRider,riderAction,photoData,beforeDispatch,onDispatch,dispatchView,pausePenalty};
