'use strict';
const assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),vm=require('node:vm');
const html=fs.readFileSync(path.join(__dirname,'../../admin/rider.html'),'utf8');
const functions=html.slice(html.indexOf('async function loadHall('),html.indexOf('// ---- 我的订单 ----'));
const permission=html.match(/function canGrabOrders\(\) \{[^\n]+\}/)[0];
let accepting=false;const requests=[],alerts=[],content={innerHTML:''};
const context=vm.createContext({window:{},document:{getElementById:()=>content},alert:x=>alerts.push(x),
 api:async(route,opts)=>{requests.push({route,opts});return route==='/api/hall'?{acceptingOrders:accepting,orders:[{id:'job',no:'TEST',amount:2,deliveryMinutes:30,penaltyAmount:1}]}:{};},
 esc:String,fmtTime:()=>'',orderNoteHtml:()=>'',loadMyOrders:()=>{}});
vm.runInContext("let hallOrders=[],hallAccepting=false,grabbing={},currentTab='hall';"+permission+'\n'+functions,context);
(async()=>{
 await vm.runInContext('loadHall()',context);
 assert.match(content.innerHTML,/disabled[^>]*onclick="grab/);
 assert.match(content.innerHTML,/开始接单后可抢单/);
 await vm.runInContext("grab('job')",context);
 assert.equal(requests.filter(x=>x.opts?.method==='POST').length,0,'停止时点击不能发出抢单请求');
 accepting=true;context.window.riderNativeCanGrab=false;
 await vm.runInContext('loadHall()',context);
 await vm.runInContext("grab('job')",context);
 assert.equal(requests.filter(x=>x.opts?.method==='POST').length,0,'后台旧状态不能覆盖本机停止状态');
 context.window.riderNativeCanGrab=true;
 await vm.runInContext('loadHall()',context);
 assert.doesNotMatch(content.innerHTML,/disabled[^>]*onclick="grab/);
 await vm.runInContext("grab('job')",context);
 assert.equal(requests.filter(x=>x.opts?.method==='POST').length,1,'确认开始后允许抢单请求');
 console.log('PASS: stopped hall visible, disabled button, direct call blocked, native stop wins, started grab allowed');
})().catch(e=>{console.error(e);process.exitCode=1;});
