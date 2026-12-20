const fs=require('fs'),assert=require('assert');
const html=fs.readFileSync('dispatch/admin/rider.html','utf8');
assert.match(html,/rider-web-duty.js/,'网页必须加载接单开关模块');
const vm=require('vm');
const source=fs.readFileSync('dispatch/admin/rider-web-duty.js','utf8');
function fixture(native=false){
 let button={},card=null,requests=[],timers=[],fail=false,clock=100000;
 const ctx={TOKEN:'test-token',currentTab:'hall',navigator:{userAgent:native?'Android; wv)':'Chrome'},window:{addEventListener(){}},crypto:{randomUUID:()=> '12345678-1234-1234-1234-123456789abc'},Date:{now:()=>clock},esc:String,
 document:{hidden:false,addEventListener(){},getElementById:id=>id==='webDuty'?card:{prepend:c=>card=c},createElement:()=>({innerHTML:'',querySelector:()=>button})},
 setInterval:fn=>timers.push(fn),api:async(p,o)=>{requests.push(JSON.parse(o.body));if(fail)throw Object.assign(new Error('network'),{status:409});return {acceptingOrders:JSON.parse(o.body).event!=='stop'};},renderHall:()=>ctx.window.renderWebDuty?.(),loadHall:async()=>{}};
 vm.runInNewContext(source,ctx);
 return {ctx,requests,timers,click:()=>button.onclick(),card:()=>card,fail:v=>fail=v,time:v=>clock=v};
}
(async()=>{
 const f=fixture();assert.match(f.card().innerHTML,/开始接单/);assert.equal(f.ctx.window.riderWebCanGrab,false);
 await f.click();assert.equal(f.requests[0].event,'start');assert.equal(f.ctx.window.riderWebCanGrab,true);assert.match(f.card().innerHTML,/停止接单/);
 await f.timers[0]();assert.equal(f.requests[1].event,'heartbeat');
 await f.click();assert.equal(f.requests[2].event,'stop');assert.equal(f.ctx.window.riderWebCanGrab,false);
 f.fail(true);await f.click();assert.equal(f.ctx.window.riderWebCanGrab,false);assert.match(f.card().innerHTML,/同步失败/);
 f.fail(false);await f.click();f.time(200000);f.ctx.window.renderWebDuty();assert.equal(f.ctx.window.riderWebCanGrab,false,'陈旧心跳不能放行');
 f.fail(true);await f.timers[0]();assert.equal(f.ctx.window.riderWebCanGrab,false);assert.match(f.card().innerHTML,/开始接单/);
 const a=fixture(true);assert.equal(a.card(),null,'APP保留原生控制');assert.equal(a.timers.length,0);
 console.log('PASS: web start/stop, confirmation, heartbeat, failure, expiry, conflict, Android isolation');
})().catch(e=>{console.error(e);process.exitCode=1});
