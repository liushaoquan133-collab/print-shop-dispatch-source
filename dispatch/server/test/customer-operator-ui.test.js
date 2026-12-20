'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const base=path.resolve(__dirname,'../../admin');
test('merchant validates explicit delivery/rider charges and preserves integer-cent pricing',()=>{
 const ui=require(path.join(base,'customer-orders.js'));
 assert.equal(ui.amountCents('0',true),0);assert.equal(ui.amountCents('1.20'),120);assert.throws(()=>ui.amountCents('',true));assert.throws(()=>ui.amountCents('1.234'));
 assert.deepEqual(ui.quotePayload({service:'print',files:[{id:'f1'}]},{pages:['3'],deliveryFee:'0.50',wpsConfirmed:true}),{pages:[{id:'f1',pages:3}],deliveryFeeCents:50,wpsConfirmed:true,inspectionSource:'wps-manual',expectedUpdatedAt:undefined});
 assert.deepEqual(ui.quotePayload({service:'parcel'},{parcelSize:'medium',amount:'3'}),{parcelSize:'medium',amountCents:300,expectedUpdatedAt:undefined});
 assert.throws(()=>ui.dispatchPayload({riderAmount:'',fromAddr:'打印店'}));assert.equal(ui.dispatchPayload({riderAmount:'2',fromAddr:'打印店'}).riderAmountCents,200);
});
test('merchant binary paths are authenticated order-specific routes and reject external destinations',()=>{
 const ui=require(path.join(base,'customer-orders.js'));const order={id:'8b888071-afc4-4d20-9242-9228b7adb07d'};
 assert.equal(ui.binaryPath(order,'photos','pickup'),'/api/admin/customer-orders/'+order.id+'/photos/pickup');
 assert.throws(()=>ui.binaryPath({id:'../../login'},'photos','delivery'));assert.throws(()=>ui.binaryPath(order,'photos','https://evil.test'));
});
function riderContext(){const source=fs.readFileSync(path.join(base,'rider.html'),'utf8').match(/<script>([\s\S]*)<\/script>/)[1];const noop=()=>{};const field=()=>({value:'',textContent:'',disabled:false,classList:{add:noop,remove:noop,toggle:noop},click:noop});const fields={};const ctx={console,localStorage:{getItem:()=>'',setItem:noop,removeItem:noop},location:{origin:'http://localhost',protocol:'http:',host:'localhost',reload:noop},document:{hidden:false,getElementById:id=>fields[id]||(fields[id]=field()),querySelectorAll:()=>[],addEventListener:noop},window:{addEventListener:noop},setInterval:noop,setTimeout:noop,fetch:noop,alert:noop};vm.createContext(ctx);vm.runInContext(source,ctx);return ctx;}
test('rider customer controls distinguish parcel milestones and do not allow early delivery',()=>{
 const ctx=riderContext();assert.equal(typeof ctx.customerOrderControls,'function');
 const detail={id:'o1',customerOrderId:'c1',status:'ACCEPTED',customerService:'parcel',customerWorkflowStatus:'ACCEPTED',customerActions:[{action:'depart',label:'出发前往快递站'}]};
 assert.match(ctx.customerOrderControls(detail),/depart/);assert.doesNotMatch(ctx.customerOrderControls({...detail,customerWorkflowStatus:'VALUATING',customerActions:[]}),/onclick=.*delivering/);
 assert.match(ctx.customerOrderControls({...detail,customerWorkflowStatus:'RECEIVED',customerActions:[]}),/客户已确认收到/);
});
test('rider pickup photo reuses camera-compatible modal IDs and submits to business action endpoint',()=>{
 const ctx=riderContext();ctx.openPhotoModal('dispatch-1','pickup');assert.equal(vm.runInContext('proof.action',ctx),'pickup');
 const html=fs.readFileSync(path.join(base,'rider.html'),'utf8');assert.match(html,/id="photoInput"/);assert.match(html,/id="photoSubmitBtn"/);assert.match(html,/customer:updated/);
});

test('rider routes parcel pickup photos to customer action and keeps ordinary deliver endpoint',async()=>{
 for(const action of ['pickup','deliver']){const ctx=riderContext(),calls=[];ctx.api=async(p,o)=>{calls.push({p,o});return{};};ctx.loadMyOrders=()=>{};ctx.openPhotoModal('dispatch-1',action);vm.runInContext("proof.data='data:image/jpeg;base64,/9j/';",ctx);await ctx.submitDeliveryPhoto();assert.equal(calls[0].p,action==='pickup'?'/api/rider/customer-orders/dispatch-1/actions':'/api/orders/dispatch-1/deliver');assert.equal(JSON.parse(calls[0].o.body).action,action==='pickup'?'pickup':undefined);}
});
test('rider actions send depart to business route and map start delivery to legacy route',async()=>{
 const ctx=riderContext(),calls=[];ctx.api=async(p,o)=>{calls.push(p);return{};};ctx.loadMyOrders=()=>{};await ctx.customerAct('dispatch-2','depart');assert.equal(calls[0],'/api/rider/customer-orders/dispatch-2/actions');let delivered;ctx.act=async(id,action)=>{delivered={id,action};};await ctx.customerAct('dispatch-2','start_delivery');assert.deepEqual(delivered,{id:'dispatch-2',action:'delivering'});
});

test('merchant history labels use Chinese progress labels and never expose unknown state keys',()=>{
 const ui=require(path.join(base,'customer-orders.js'));
 assert.equal(ui.eventLabel({progress:{steps:[{status:'SUBMITTED',label:'已发单'}]}},{status:'SUBMITTED'}),'已发单');
 assert.equal(ui.eventLabel({}, {status:'PRINTING'}),'正在打印');
 assert.equal(ui.eventLabel({}, {action:'confirm_quote'}),'客户已确认报价');
 assert.equal(ui.eventLabel({}, {status:'INTERNAL_NEW_STATE'}),'订单更新');
});
