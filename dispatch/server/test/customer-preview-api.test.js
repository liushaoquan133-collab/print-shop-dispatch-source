const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');const os=require('node:os');const path=require('node:path');const http=require('node:http');
let createPreviewApi;try{({createPreviewApi}=require('../../../scripts/lib/customer-preview-api'));}catch{}
const photo='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+aS1sAAAAASUVORK5CYII=';
const draft={service:'food',address:{area:'大一',building:'A栋',room:'101',name:'测试',phone:'13800138000'},pickup:'食堂',code:'1234'};
async function setup(t){assert.equal(typeof createPreviewApi,'function');const dir=await fs.mkdtemp(path.join(os.tmpdir(),'preview-api-'));let handler=createPreviewApi({dataDir:dir});const server=http.createServer((req,res)=>handler(req,res).then(found=>{if(!found){res.writeHead(404);res.end();}}));await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(async()=>{server.closeAllConnections();await new Promise(r=>server.close(r));await fs.rm(dir,{recursive:true,force:true});});const base='http://127.0.0.1:'+server.address().port;const req=async(url,body,role='customer',extra={})=>fetch(base+url,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Preview-Role':role,...extra},body:body===undefined?undefined:JSON.stringify(body)});return{dir,base,req,reload:()=>{handler=createPreviewApi({dataDir:dir});}};}
test('API persists shared orders, verifies roles/origin and stores delivered photo bytes',async t=>{
 const s=await setup(t);let r=await s.req('/api/preview/orders',draft,'rider');assert.equal(r.status,403);
 r=await s.req('/api/preview/orders',draft,'customer',{Origin:'https://other.test'});assert.equal(r.status,403);
 r=await s.req('/api/preview/orders',{...draft,totalCents:1});assert.equal(r.status,201);let {order}=await r.json();assert.equal(order.totalCents,200);
 const action=async(role,action,payload={})=>{const r=await s.req('/api/preview/orders/'+order.id+'/actions',{action,...payload},role);assert.equal(r.status,200,await r.clone().text());order=(await r.json()).order;};
 await action('customer','pay');await action('rider','accept');await action('rider','pickup');
 r=await s.req('/api/preview/orders/'+order.id+'/actions',{action:'deliver',photo:'data:image/png;base64,bm90cG5n'},'rider');assert.equal(r.status,400);
 await action('rider','deliver',{photo});assert.match(order.photos.delivery.url,/\/photos\/delivery$/);assert.equal(JSON.stringify(order).includes('base64'),false);
 r=await s.req(order.photos.delivery.url);assert.equal(r.headers.get('content-type'),'image/png');assert.deepEqual(Buffer.from(await r.arrayBuffer()),Buffer.from(photo.split(',')[1],'base64'));
 s.reload();r=await s.req('/api/preview/orders');assert.equal((await r.json()).orders[0].workflowStatus,'DELIVERED');
 await action('customer','confirm_received');
});
test('API rejects malformed JSON, non JSON, unknown methods and oversized bodies',async t=>{
 const s=await setup(t);for(const [body,type,status] of [['{','application/json',400],['{}','text/plain',415],['x'.repeat(5*1024*1024+1),'application/json',413]]){const r=await fetch(s.base+'/api/preview/orders',{method:'POST',headers:{'X-Preview-Role':'customer','Content-Type':type},body});assert.equal(r.status,status);}
 const r=await fetch(s.base+'/api/preview/orders',{method:'DELETE'});assert.equal(r.status,405);
});
test('SSE announces saved writes and concurrent creates are preserved',async t=>{
 const s=await setup(t);const controller=new AbortController();t.after(()=>controller.abort());
 const stream=await fetch(s.base+'/api/preview/events',{signal:controller.signal});const reader=stream.body.getReader();
 await reader.read();
 const pending=reader.read();const results=await Promise.all([s.req('/api/preview/orders',draft),s.req('/api/preview/orders',draft)]);
 assert.deepEqual(results.map(r=>r.status),[201,201]);const event=await pending;assert.match(Buffer.from(event.value).toString(),/orders:changed/);
 controller.abort();const r=await s.req('/api/preview/orders');assert.equal((await r.json()).orders.length,2);
});
test('failed JSON persistence leaves state unchanged and removes uploaded photo',async t=>{
 const s=await setup(t);let order=(await(await s.req('/api/preview/orders',draft)).json()).order;
 for(const [role,action]of [['customer','pay'],['rider','accept'],['rider','pickup']])order=(await(await s.req('/api/preview/orders/'+order.id+'/actions',{action},role)).json()).order;
 const rename=t.mock.method(fs,'rename',async()=>{throw new Error('simulated disk write failure');});
 const r=await s.req('/api/preview/orders/'+order.id+'/actions',{action:'deliver',photo},'rider');assert.equal(r.status,500);
 rename.mock.restore();assert.deepEqual(await fs.readdir(path.join(s.dir,'photos')),[]);
 const current=(await(await s.req('/api/preview/orders')).json()).orders[0];assert.equal(current.workflowStatus,'DELIVERING');assert.deepEqual(current.photos,{});
});
test('partial photo write failure can be retried without advancing the order',async t=>{
 const s=await setup(t);let order=(await(await s.req('/api/preview/orders',draft)).json()).order;
 for(const [role,action]of [['customer','pay'],['rider','accept'],['rider','pickup']])order=(await(await s.req('/api/preview/orders/'+order.id+'/actions',{action},role)).json()).order;
 const write=fs.writeFile;
 const mock=t.mock.method(fs,'writeFile',async function(file,...args){if(String(file).includes(path.sep+'photos'+path.sep)){await write(file,Buffer.from('partial'));throw new Error('disk full');}return write(file,...args);});
 let r=await s.req('/api/preview/orders/'+order.id+'/actions',{action:'deliver',photo},'rider');assert.equal(r.status,500);mock.mock.restore();
 r=await s.req('/api/preview/orders/'+order.id+'/actions',{action:'deliver',photo},'rider');assert.equal(r.status,200);
});
