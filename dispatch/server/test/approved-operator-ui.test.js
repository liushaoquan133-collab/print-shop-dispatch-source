const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path');
const ui=require('../../admin/customer-orders');
test('verified WPS page labels use reviewed pages instead of an outdated estimate',()=>{assert.equal(ui.filePageLabel({pages:5,estimatedPages:3,verified:true,verification:'wps-manual'}),'5页（WPS已核实）');assert.equal(ui.filePageLabel({pages:4,verification:'wps-verified'}),'4页（WPS已核实）');assert.equal(ui.filePageLabel({estimatedPages:3}),'预计3页（待WPS核实）');assert.equal(ui.filePageLabel({pages:2,verification:'pdf-estimated'}),'2页（待WPS核实）');assert.equal(ui.filePageLabel({}),'待WPS核页');});
test('print quotes require explicit WPS confirmation and include review concurrency version',()=>{
 const o={service:'print',updatedAt:'revision-1',files:[{id:'f1'}]};
 assert.throws(()=>ui.quotePayload(o,{pages:['3'],deliveryFee:'0',wpsConfirmed:false}),/WPS/);
 const q=ui.quotePayload(o,{pages:['3'],deliveryFee:'0',wpsConfirmed:true});assert.equal(q.wpsConfirmed,true);assert.equal(q.inspectionSource,'wps-manual');assert.equal(q.expectedUpdatedAt,'revision-1');
});
test('payment and refund labels never confuse approval with actual refund success',()=>{
 assert.equal(ui.paymentLabel({paymentStatus:'PAID'}),'已付款');assert.equal(ui.paymentLabel({paymentStatus:'UNPAID',payment:{configured:false}}),'未付款 · 支付尚未配置');
 assert.match(ui.refundLabel({status:'PENDING_REVIEW'}),/审核/);assert.match(ui.refundLabel({status:'APPROVED'}),/待|等待/);assert.equal(ui.refundLabel({status:'SUCCEEDED'}),'退款成功');
});
test('rejecting refunds requires reason and preserves version',()=>{assert.throws(()=>ui.actionPayload({updatedAt:'v1'},'reject_refund',{}),/原因/);assert.deepEqual(ui.actionPayload({updatedAt:'v1'},'reject_refund',{reason:'物品交接后处理'}),{action:'reject_refund',reason:'物品交接后处理',expectedUpdatedAt:'v1'});});
test('reviewer navigation is permission dependent and quotes use authenticated review route',()=>{
 const html=fs.readFileSync(path.resolve(__dirname,'../../admin/rider.html'),'utf8');
 assert.match(html,/review-permission/);assert.match(html,/data-t="review"/);assert.match(html,/\/api\/rider\/reviews/);assert.match(html,/expectedUpdatedAt/);assert.match(html,/handoffRequired/);
});

const vm=require('node:vm');
function riderEnv(){const toggles=[],fields={};const noop=()=>{};const document={hidden:false,getElementById:id=>fields[id]||(fields[id]={value:'',textContent:'',classList:{toggle:(name,on)=>toggles.push({id,name,on}),add:noop,remove:noop,contains:()=>true},click:noop}),querySelectorAll:()=>[],addEventListener:noop};const ctx={console,localStorage:{getItem:()=>'',setItem:noop,removeItem:noop},location:{origin:'http://localhost',protocol:'http:',host:'localhost',reload:noop},document,window:{addEventListener:noop},setInterval:noop,setTimeout:noop,fetch:noop,alert:noop,URL:{revokeObjectURL:noop},Date};vm.createContext(ctx);vm.runInContext(fs.readFileSync(path.resolve(__dirname,'../../admin/rider.html'),'utf8').match(/<script>([\s\S]*)<\/script>/)[1],ctx);return{ctx,toggles};}
test('revoking reviewer access hides fourth tab and exits review immediately',()=>{const {ctx,toggles}=riderEnv();let switched;ctx.switchTab=t=>{switched=t;};vm.runInContext("currentTab='review';setReviewPermission(true);setReviewPermission(false);",ctx);assert.equal(switched,'hall');assert.deepEqual(toggles.at(-1),{id:'reviewNav',name:'hidden',on:true});});
test('late old permission response cannot restore revoked reviewer permission',async()=>{const {ctx}=riderEnv();const callbacks=[];ctx.api=()=>new Promise(r=>callbacks.push(r));vm.runInContext("TOKEN='rider-token';",ctx);const first=ctx.loadReviewPermission(),second=ctx.loadReviewPermission();callbacks[1]({canReview:false});await second;callbacks[0]({canReview:true});await first;assert.equal(vm.runInContext('canReview',ctx),false);});

test('rider cancellation interrupts pending delivery and notifies only once',()=>{const {ctx}=riderEnv();const messages=[];ctx.alert=m=>messages.push(m);let closed=false;ctx.closePhotoModal=()=>{closed=true;};vm.runInContext("proof.id='d1'",ctx);const old=[{id:'d1',status:'DELIVERING'}],next=[{id:'d1',no:'QA1',customerOrderId:'c1',status:'CANCELLED',handoffRequired:true}];ctx.notifyCancelledOrders(old,next);ctx.notifyCancelledOrders(old,next);assert.equal(messages.length,1);assert.match(messages[0],/已取消.*交接/);assert.equal(closed,true);assert.doesNotMatch(ctx.customerOrderControls({...next[0],customerActions:[{action:'deliver'}]}),/onclick/);});

test('retake and resolved handoff show actionable rider messages',()=>{
 const {ctx}=riderEnv();
 assert.match(ctx.customerOrderControls({id:'j1',customerService:'parcel',customerWorkflowStatus:'PICKUP_RETAKE',customerPickupReview:{reason:'拍全包裹'},customerActions:[{action:'pickup',label:'重新拍摄取件照片'}]}),/拍全包裹/);
 const html=ctx.customerOrderControls({id:'j1',status:'CANCELLED',handoffRequired:true,handoffPending:false,handoff:{status:'RESOLVED',result:'已退回快递站'}});
 assert.match(html,/交接已完成/);assert.doesNotMatch(html,/需联系老板/);
});
test('reviewer retake requires reason and sends current order version',async()=>{
 const {ctx}=riderEnv();const sent=[];ctx.api=async(p,o)=>{sent.push({p,method:o.method,...JSON.parse(o.body)});return{};};ctx.loadReviews=async()=>true;
 vm.runInContext('canReview=true',ctx);
 const err={textContent:''},button={disabled:false};let reason='';
 const form={elements:{namedItem:()=>({value:reason})},querySelector:selector=>selector==='button'?button:err,isConnected:true};
 const event={preventDefault(){},currentTarget:form};
 assert.equal(typeof ctx.requestParcelRetake,'function');
 await ctx.requestParcelRetake(event,{id:'c1',updatedAt:'v1'});assert.equal(sent.length,0);assert.match(err.textContent,/原因/);
 reason='照片模糊';await ctx.requestParcelRetake(event,{id:'c1',updatedAt:'v1'});assert.deepEqual(sent,[{p:'/api/rider/reviews/c1/actions',action:'request_retake',reason:'照片模糊',expectedUpdatedAt:'v1',method:'POST'}]);
});
test('workbench requires reasons for retakes and completed handoffs',()=>{
 for(const action of ['request_retake','resolve_handoff']){assert.throws(()=>ui.actionPayload({updatedAt:'v1'},action,{}),/原因/);assert.equal(ui.actionPayload({updatedAt:'v1'},action,{reason:'已处理'}).reason,'已处理');}
});
test('photo callback from a closed order cannot attach to a different order',()=>{
 const {ctx}=riderEnv();const reads=[];
 ctx.FileReader=class{readAsDataURL(){reads.push(this);}};
 vm.runInContext("proof={id:'old',data:null,action:'pickup'}",ctx);
 ctx.onPhotoSelected({target:{files:[{type:'image/png',size:100}]}});
 vm.runInContext("proof={id:'new',data:null,action:'pickup'}",ctx);
 let images=0;ctx.Image=class{constructor(){images++;}};
 reads[0].result='data:image/png;base64,old';reads[0].onload();
 assert.equal(images,0);assert.equal(vm.runInContext('proof.data',ctx),null);
});
test('selecting an invalid replacement clears the previously selected photo',()=>{
 const {ctx}=riderEnv();vm.runInContext("proof={id:'j1',data:'old-photo',action:'pickup'}",ctx);
 ctx.onPhotoSelected({target:{files:[{type:'text/plain',size:100}]}});
 assert.equal(vm.runInContext('proof.data',ctx),null);
});
test('late workbench photo and errors cannot replace a newer render of the same order',async()=>{
 assert.equal(typeof ui.loadCurrentPhoto,'function');
 let generation=1,oldResolve,lateReject;const shown=[],discarded=[],errors=[];
 const old=ui.loadCurrentPhoto(()=>new Promise(r=>oldResolve=r),()=>generation===1,x=>shown.push(x),e=>errors.push(e.message),x=>discarded.push(x));
 const failed=ui.loadCurrentPhoto(()=>new Promise((r,j)=>lateReject=j),()=>generation===1,x=>shown.push(x),e=>errors.push(e.message),x=>discarded.push(x));
 generation=2;await ui.loadCurrentPhoto(async()=>'new-photo',()=>generation===2,x=>shown.push(x),e=>errors.push(e.message),x=>discarded.push(x));
 oldResolve('old-photo');lateReject(Error('old error'));await Promise.all([old,failed]);
 assert.deepEqual(shown,['new-photo']);assert.deepEqual(discarded,['old-photo']);assert.deepEqual(errors,[]);
});
