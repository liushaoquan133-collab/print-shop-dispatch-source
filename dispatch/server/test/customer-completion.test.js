'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),os=require('node:os'),path=require('node:path');
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'customer-completion-'));process.env.DISPATCH_DATA_DIR=dir;
const C=require('../lib/customer'),orders=require('../lib/orders'),{orderView}=require('../../customer-miniapp/utils/view-model');
const boss={role:'admin',id:'a1',name:'老板'},rider={role:'rider',id:'r1',name:'骑手'},reviewer={role:'rider',id:'r2',name:'审核员'};
const customer=C.verify(C.issueSession().token),address={area:'大一',building:'A栋',room:'101',name:'测试',phone:'13800000000'};
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0N8AAAAASUVORK5CYII=';
let n=0;
const make=(service='parcel')=>C.create(customer,{service,address,pickup:'快递站',code:'测试码'},'completion-key-'+(++n));
function picked(){let o=make();o=C.adminAction(o.id,boss,{action:'dispatch',fromAddr:'快递站',riderAmountCents:100});assert.equal(orders.grabOrder(o.dispatchOrderId,rider).ok,true);C.riderAction(o.dispatchOrderId,rider,{action:'depart'});return C.riderAction(o.dispatchOrderId,rider,{action:'pickup',photo});}

test('cancelled timeline ends at cancellation rather than submitted or future delivery',()=>{
 const o=make('food');C.customerAction(o.id,customer,'cancel',{reason:'不用了'});
 const dto=C.serialize(C.get(o.id)),view=orderView(dto,'connected');
 assert.equal(dto.progress.steps.at(-1).status,'CANCELLED');assert.equal(view.steps.at(-1).current,true);
 assert.equal(dto.progress.steps.length,2);assert.match(dto.progress.description,/未付款|未支付/);assert.equal(view.confirmed,false);
});
test('open appeal cannot be submitted again and resolved result remains visible',()=>{
 let o=make('food');o=C.customerAction(o.id,customer,'cancel',{});o=C.customerAction(o.id,customer,'appeal',{reason:'咨询取消'});
 assert.equal(C.serialize(o).actions.some(a=>a.action==='appeal'),false);
 o=C.adminAction(o.id,boss,{action:'resolve_appeal',reason:'已联系说明',expectedUpdatedAt:o.updatedAt});
 const view=orderView(C.serialize(o),'connected');assert.equal(view.appealLabel,'申诉已处理');assert.equal(view.appeal.result,'已联系说明');assert.ok(o.appeal.resolvedAt);
});
test('appeals do not change delivery milestone while resubmission starts a new valuation milestone',()=>{
 const o=make('food');o.workflowStatus='DELIVERED';o.events.push({status:'DELIVERED',at:'2026-11-08T02:00:00Z',by:'rider'},{status:'DELIVERED',at:'2026-11-08T03:00:00Z',by:'customer'});
 assert.equal(C.serialize(o).progress.steps.find(x=>x.status==='DELIVERED').at,'2026-11-08T02:00:00Z');
 const parcel=make();parcel.workflowStatus='VALUATING';parcel.events.push({status:'VALUATING',at:'2026-11-08T02:00:00Z'},{status:'PICKUP_RETAKE',at:'2026-11-08T03:00:00Z'},{status:'VALUATING',at:'2026-11-08T04:00:00Z'},{status:'VALUATING',at:'2026-11-08T05:00:00Z'});
 assert.equal(C.serialize(parcel).progress.steps.find(x=>x.status==='VALUATING').at,'2026-11-08T04:00:00Z');
});
test('actual print cost breakdown overrides estimate, includes zero delivery fee and odd tail',()=>{
 const P=require('../lib/customer-pricing');const dto={service:'print',status:'awaiting_payment',paymentStatus:'UNPAID',workflowStatus:'SUBMITTED',address,files:[],totalCents:120,estimatedTotalCents:500,quote:{...P.quotePrint([{pages:3,copies:1,duplex:true}]),printCents:120,deliveryFeeCents:0},actions:[],progress:{label:'等待付款',steps:[],index:0}};
 const view=orderView(dto,'connected');assert.equal(view.estimatedAmountText,'');assert.ok(view.costLines.some(x=>x.label==='打印费'&&x.amountText==='¥1.20'));assert.ok(view.costLines.some(x=>x.label==='配送费'&&x.amountText==='¥0.00'));assert.match(view.printSummary,/1张单面.*1张双面/);
 const food=orderView({...dto,service:'food',totalCents:300,quote:P.quoteErrand(true)},'connected');assert.deepEqual(food.costLines.map(x=>x.amountText),['¥2.00','¥1.00']);
});
test('printed job waits for rider, changes after twenty minutes and shows actual rider acceptance',()=>{
 let o=C.create(customer,{service:'print',address,files:[{id:'f1',uploadId:'f1',name:'讲义.pdf',pages:3,copies:1,duplex:true}]},'completion-print-wait');
 o=C.adminAction(o.id,boss,{action:'quote',wpsConfirmed:true,pages:[{id:'f1',pages:3}],deliveryFeeCents:200,expectedUpdatedAt:o.updatedAt});
 require('../lib/customer-payments').recordPayment({orderId:o.id,quoteVersion:o.quoteVersion,amountCents:o.totalCents,transactionId:'completion-print-paid'});
 for(const action of ['accept','start_print','finish_print'])o=C.adminAction(o.id,boss,{action});
 o=C.adminAction(o.id,boss,{action:'dispatch',fromAddr:'打印店',riderAmountCents:100});const job=orders.getOrder(o.dispatchOrderId);
 assert.equal(C.serialize(o).progress.label,'等待骑手接单');job.createdAt=new Date(Date.now()-21*60000).toISOString();assert.equal(C.serialize(o).progress.label,'暂时无人接单');
 assert.equal(orders.grabOrder(job.id,rider).ok,true);assert.match(C.serialize(C.get(o.id)).progress.label,/骑手已接单/);
});
test('boss can return parcel photo, original rider retakes, stale quote cannot win',()=>{
 let o=picked();const old=o.updatedAt,job=o.dispatchOrderId;
 assert.ok(C.serialize(o,'admin').merchantActions.some(a=>a.action==='request_retake'));
 o=C.adminAction(o.id,boss,{action:'request_retake',reason:'请拍全包裹',expectedUpdatedAt:old});
 assert.equal(o.workflowStatus,'PICKUP_RETAKE');assert.ok(o.photos.pickup);assert.equal(o.pickupReview.reason,'请拍全包裹');
 assert.deepEqual(C.serialize(o,'rider').riderActions.map(a=>a.action),['pickup']);assert.equal(C.pausePenalty(orders.getOrder(job)),true);
 assert.equal(orders.riderUpdate(job,rider,'delivering').ok,false);
 assert.throws(()=>C.adminAction(o.id,boss,{action:'quote',parcelSize:'small',amountCents:200,expectedUpdatedAt:old}),e=>e.statusCode===409);
 o=C.riderAction(job,rider,{action:'pickup',photo});assert.equal(o.workflowStatus,'VALUATING');assert.equal(o.pickupReview.status,'RESUBMITTED');
 o=C.adminAction(o.id,boss,{action:'quote',parcelSize:'medium',amountCents:300,expectedUpdatedAt:o.updatedAt});assert.equal(o.totalCents,300);assert.equal(o.paymentStatus,'UNPAID');
});
test('retake authorization and version checked, cancel during retake retains handoff',()=>{
 let o=picked();const old=o.updatedAt;
 assert.throws(()=>C.reviewAction(o.id,reviewer,{action:'request_retake',reason:'模糊',expectedUpdatedAt:old}),e=>e.statusCode===403);
 C.setReviewer(boss,'r2',true);assert.throws(()=>C.reviewAction(o.id,reviewer,{action:'request_retake',reason:'',expectedUpdatedAt:old}));
 o=C.reviewAction(o.id,reviewer,{action:'request_retake',reason:'模糊',expectedUpdatedAt:old});assert.equal(o.pickupReview.reviewedBy.id,'r2');
 assert.throws(()=>C.riderAction(o.dispatchOrderId,{...rider,id:'r2'},{action:'pickup',photo}),e=>e.statusCode===404);
 o=C.customerAction(o.id,customer,'cancel',{});assert.equal(o.handoffRequired,true);assert.equal(o.handoff.status,'PENDING');
 assert.throws(()=>C.adminAction(o.id,{role:'admin',id:'a2'},{action:'resolve_handoff',reason:'已退回',expectedUpdatedAt:o.updatedAt}),e=>e.statusCode===404);
 assert.throws(()=>C.adminAction(o.id,boss,{action:'resolve_handoff',reason:'已退回',expectedUpdatedAt:old}),e=>e.statusCode===409);
 o=C.adminAction(o.id,boss,{action:'resolve_handoff',reason:'已退回快递站',expectedUpdatedAt:o.updatedAt});
 assert.equal(o.handoff.status,'RESOLVED');assert.equal(o.status,'cancelled');assert.equal(o.refund.status,'NONE');assert.equal(o.handoff.result,'已退回快递站');
 assert.equal(C.serialize(o,'admin').merchantActions.some(a=>a.action==='resolve_handoff'),false);assert.equal(C.dispatchView(orders.getOrder(o.dispatchOrderId)).handoffPending,false);
});
test.after(async()=>{await new Promise(r=>setTimeout(r,600));fs.rmSync(dir,{recursive:true,force:true});});
