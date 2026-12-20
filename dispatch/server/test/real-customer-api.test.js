 'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),net=require('node:net');
const {spawn}=require('node:child_process'),{once}=require('node:events');
const PHOTO='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0N8AAAAASUVORK5CYII=';
const address={area:'大一',building:'B栋',room:'302',name:'联调测试',phone:'13800000000'};
async function launch(dataDir){const probe=net.createServer();probe.listen(0,'127.0.0.1');await once(probe,'listening');const port=probe.address().port;await new Promise(r=>probe.close(r));const bootstrap=path.join(dataDir,'test-bootstrap.js');await fs.writeFile(bootstrap,`const api=require(${JSON.stringify(path.resolve(__dirname,'../lib/customer-api'))});const old=api.createCustomerApi;api.createCustomerApi=opts=>old({...opts,paymentProvider:{async createPayment(o,p){require(${JSON.stringify(path.resolve(__dirname,'../lib/customer-payments'))}).recordPayment({orderId:o.id,quoteVersion:p.quoteVersion,amountCents:o.totalCents,transactionId:'test-'+o.id});return{};},async queryPayment(){return null;}}});require(${JSON.stringify(path.resolve(__dirname,'../server.js'))});`);const child=spawn(process.execPath,[bootstrap],{env:{...process.env,PORT:String(port),DISPATCH_DATA_DIR:dataDir},stdio:['ignore','pipe','pipe'],windowsHide:true});let output='';child.stderr.on('data',d=>{output+=d;});await new Promise((resolve,reject)=>{const t=setTimeout(()=>reject(Error('start timeout '+output)),10000);child.stdout.on('data',d=>{if(String(d).includes('本机访问:')){clearTimeout(t);resolve();}});child.once('exit',code=>{clearTimeout(t);reject(Error('exit '+code+' '+output));});});return{child,base:'http://127.0.0.1:'+port};}
async function stop(child){if(child&&child.exitCode===null){const done=once(child,'exit');child.kill();await done;}}
test('real customer ownership, trusted payment provider and existing dispatch bridge complete three services',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'real-customer-api-'));let run;try{
 run=await launch(dir);
 async function request(route,token,body,extra={}){const res=await fetch(run.base+route,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...extra},body:body===undefined?undefined:JSON.stringify(body)});return {status:res.status,data:await res.json()};}
 const badOrigin=await request('/api/customer/session','',{}, {Origin:'https://unrelated.example'});assert.equal(badOrigin.status,403);
 const raw=await request('/api/customer/session','',{});assert.equal(raw.status,201);const c1=raw.data.token;assert.match(c1,/^[a-f0-9]{64}$/);
 const c2=(await request('/api/customer/session','',{})).data.token;
 const malformed=await fetch(run.base+'/api/customer/orders',{method:'POST',headers:{Authorization:'Bearer '+c1,'Content-Type':'application/json'},body:'{'});assert.equal(malformed.status,400);
 assert.equal((await request('/api/customer/orders?token='+c1)).status,401,'customer token query is rejected');
 const admin=(await request('/api/login','',{role:'admin',username:'admin',password:'123456'})).data.token;
 const admin2=(await request('/api/login','',{role:'admin',username:'admin2',password:process.env.DISPATCH_ADMIN2_PASSWORD||'QAZwsx123456'})).data.token;
 const rider=(await request('/api/login','',{role:'rider',username:'rider1',password:'123456'})).data.token;
 assert.equal((await request('/api/rider/duty',rider,{event:'start',sessionId:'customer-test-duty-111111111'})).status,200);
 const otherRider=(await request('/api/login','',{role:'rider',username:'rider2',password:'123456'})).data.token;
 await request('/api/rider/duty',rider,{event:'start',sessionId:'real-customer-integration-session'});
 const payload={service:'food',address,pickup:'食堂北门',code:'取餐测试码',urgent:true};
 assert.equal((await request('/api/customer/orders','',payload,{'Idempotency-Key':'unauthed-order'})).status,401);
 let food=(await request('/api/customer/orders',c1,payload,{'Idempotency-Key':'food-integration-1'})).data.order;assert.equal(food.totalCents,300);assert.equal(food.paymentStatus,'UNPAID');assert.equal(food.status,'awaiting_payment');assert.equal(food.paidAt,undefined);
 const repeat=await request('/api/customer/orders',c1,payload,{'Idempotency-Key':'food-integration-1'});assert.equal(repeat.data.order.id,food.id);
 assert.equal((await request('/api/customer/orders',c1,{...payload,urgent:false},{'Idempotency-Key':'food-integration-1'})).status,409);
 assert.equal((await request('/api/customer/orders/'+food.id,c2)).status,404);
 assert.equal((await request('/api/customer/orders',c2)).data.orders.length,0);
 assert.equal((await request('/api/customer/orders/'+food.id+'/actions',c1,{action:'pay'})).status,409);
 assert.equal((await request('/api/admin/customer-orders',c1)).status,401);
 const adminAction=async(id,body)=>{if(body.action==='quote')body={...body,expectedUpdatedAt:(await request('/api/admin/customer-orders/'+id,admin)).data.order.updatedAt};return request('/api/admin/customer-orders/'+id+'/actions',admin,body);};
 const customerAction=async(id,action)=>{const current=(await request('/api/customer/orders/'+id,c1)).data.order;return request('/api/customer/orders/'+id+(action==='confirm_quote'?'/payment':'/actions'),c1,{action,quoteVersion:current.quoteVersion});};
 assert.equal((await adminAction(food.id,{action:'dispatch',riderAmountCents:175,fromAddr:'食堂北门'})).status,409);
 assert.equal((await request('/api/customer/orders/'+food.id+'/actions',c1,{action:'confirm_quote'})).status,409);
 assert.equal((await request('/api/customer/orders/'+food.id+'/actions',c1,{action:'confirm_quote',quoteVersion:0})).status,409);
 food=(await customerAction(food.id,'confirm_quote')).data.order;assert.equal(food.quoteConfirmed,false);assert.equal(food.paymentStatus,'PAID');
 assert.equal((await request('/api/admin/customer-orders/'+food.id,admin2)).status,404);
 food=(await adminAction(food.id,{action:'dispatch',riderAmountCents:175,fromAddr:'食堂北门'})).data.order;const deliveryId=food.dispatchOrderId;assert.ok(deliveryId);
 assert.equal((await adminAction(food.id,{action:'dispatch',riderAmountCents:999,fromAddr:'其他'})).data.order.dispatchOrderId,deliveryId);
 const hall=(await request('/api/hall',rider)).data.orders;const job=hall.find(o=>o.id===deliveryId);assert.equal(job.amount,1.75);assert.equal(job.customerService,'food');assert.ok(!JSON.stringify(job).includes('取餐测试码'));assert.ok(!JSON.stringify(job).includes(address.phone));
 {const grabbed=await request('/api/orders/'+deliveryId+'/grab',rider,{});assert.equal(grabbed.status,200,JSON.stringify(grabbed.data));}
 assert.equal((await request('/api/rider/customer-orders/'+deliveryId,otherRider)).status,404);
 assert.equal((await request('/api/rider/customer-orders/'+deliveryId,rider)).data.order.code,'取餐测试码');
 assert.equal((await request('/api/orders/'+deliveryId+'/delivering',rider,{})).status,200);
 assert.equal((await request('/api/orders/'+deliveryId+'/deliver',rider,{photo:PHOTO})).status,200);
 food=(await request('/api/customer/orders/'+food.id,c1)).data.order;assert.equal(food.workflowStatus,'DELIVERED');assert.ok(food.photos.delivery.url);
 const denied=await fetch(run.base+food.photos.delivery.url,{headers:{Authorization:'Bearer '+c2}});assert.equal(denied.status,404);
 const photo=await fetch(run.base+food.photos.delivery.url,{headers:{Authorization:'Bearer '+c1}});assert.equal(photo.status,200);assert.equal(photo.headers.get('content-type'),'image/png');
 assert.equal((await customerAction(food.id,'confirm_received')).status,409);const appeal=await request('/api/customer/orders/'+food.id+'/actions',c1,{action:'appeal',reason:'测试售后'});assert.equal(appeal.data.order.appeal.status,'OPEN');
 assert.equal((await request('/api/my-orders',rider)).data.orders.find(o=>o.id===deliveryId).status,'DELIVERED');
 let parcel=(await request('/api/customer/orders',c1,{service:'parcel',address,pickup:'快递站',code:'P-123'},{'Idempotency-Key':'parcel-integration-1'})).data.order;
 parcel=(await adminAction(parcel.id,{action:'dispatch',riderAmountCents:125,fromAddr:'快递站'})).data.order;const pd=parcel.dispatchOrderId;
 await request('/api/orders/'+pd+'/grab',rider,{});
 assert.equal((await request('/api/orders/'+pd+'/delivering',rider,{})).status,409);
 assert.equal((await request('/api/rider/customer-orders/'+pd+'/actions',rider,{action:'depart'})).status,200);
 assert.equal((await request('/api/rider/customer-orders/'+pd+'/actions',rider,{action:'pickup',photo:PHOTO})).status,200);
 
 parcel=(await adminAction(parcel.id,{action:'quote',parcelSize:'medium',amountCents:420})).data.order;assert.equal(parcel.workflowStatus,'AWAITING_CONFIRMATION');
 assert.equal((await request('/api/orders/'+pd+'/delivering',rider,{})).status,409);
 await customerAction(parcel.id,'confirm_quote');await request('/api/orders/'+pd+'/delivering',rider,{});await request('/api/orders/'+pd+'/deliver',rider,{photo:PHOTO});
 parcel=(await customerAction(parcel.id,'confirm_received')).data.order;assert.equal(parcel.workflowStatus,'RECEIVED');assert.equal(parcel.paymentStatus,'PAID');
 // Office bytes are preserved; only merchant-supplied page review can establish the quote.
 const form=new FormData();form.append('file',new Blob([Buffer.from('office test bytes')]),'test.docx');form.append('name','联调文件.docx');
 const up=await fetch(run.base+'/api/customer/files',{method:'POST',headers:{Authorization:'Bearer '+c1},body:form});assert.equal(up.status,201);const file=(await up.json()).file;assert.equal(file.pages,null);
 const cross=await request('/api/customer/orders',c2,{service:'print',address,files:[{...file,pages:3,copies:1,duplex:true}]},{'Idempotency-Key':'cross-upload-1'});assert.equal(cross.status,403);
 const forged=await request('/api/customer/orders',c1,{service:'print',address,files:[{id:'forged',name:'fake.pdf',pages:3,copies:1,duplex:true,sample:true}]},{'Idempotency-Key':'fake-file-1'});assert.equal(forged.status,400);
 let print=(await request('/api/customer/orders',c1,{service:'print',address,files:[{...file,pages:999,copies:1,duplex:true}]},{'Idempotency-Key':'print-integration-1'})).data.order;assert.equal(print.files[0].pages,null);assert.equal(print.status,'review');
 print=(await adminAction(print.id,{action:'quote',wpsConfirmed:true,pages:[{id:print.files[0].id,pages:3}],deliveryFeeCents:200})).data.order;assert.equal(print.totalCents,320);assert.equal(print.quote.printCents,120);assert.equal(print.quote.deliveryFeeCents,200);
 await customerAction(print.id,'confirm_quote');await adminAction(print.id,{action:'accept'});await adminAction(print.id,{action:'start_print'});await adminAction(print.id,{action:'finish_print'});
 print=(await adminAction(print.id,{action:'dispatch',riderAmountCents:150,fromAddr:'打印店'})).data.order;
 print=(await request('/api/customer/orders/'+print.id,c1)).data.order;
 const original=await fetch(run.base+print.files[0].downloadUrl,{headers:{Authorization:'Bearer '+c1}});assert.equal(Buffer.from(await original.arrayBuffer()).toString(),'office test bytes');
 assert.equal((await fetch(run.base+print.files[0].downloadUrl,{headers:{Authorization:'Bearer '+c2}})).status,404);
 await request('/api/orders/'+print.dispatchOrderId+'/grab',rider,{});await request('/api/orders/'+print.dispatchOrderId+'/delivering',rider,{});await request('/api/orders/'+print.dispatchOrderId+'/deliver',rider,{photo:PHOTO});await customerAction(print.id,'confirm_received');
 const saved=JSON.parse(await fs.readFile(path.join(dir,'dispatch.json'),'utf8'));assert.equal(saved.customerOrders.length,3);assert.equal(saved.orders.length,3);assert.ok(saved.customers.every(c=>!c.token&&c.tokenHash));assert.ok(!JSON.stringify(saved).includes(c1));
 const stats=(await request('/api/rider/stats',rider)).data.stats;assert.equal(stats.totalEarn,4.5,'only explicit rider rewards enter wallet');
 await stop(run.child);run=await launch(dir);assert.equal((await request('/api/customer/orders',c1)).data.orders.length,3,'customer token and orders survive restart');
 }finally{await stop(run&&run.child);await fs.rm(dir,{recursive:true,force:true});}
});

function threePagePdf(){const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R 4 0 R 5 0 R] /Count 3 >>',...Array.from({length:3},()=> '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] >>')];let data='%PDF-1.4\n';const offsets=[0];objects.forEach((value,i)=>{offsets.push(Buffer.byteLength(data));data+=(i+1)+' 0 obj\n'+value+'\nendobj\n';});const xref=Buffer.byteLength(data);data+='xref\n0 6\n0000000000 65535 f \n'+offsets.slice(1).map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n';return Buffer.from(data);}
test('real uploads count PDF pages, enforce attachment roles and reject malformed/oversized inputs',async()=>{
 const dir=await fs.mkdtemp(path.join(os.tmpdir(),'real-customer-files-'));let run;try{
 run=await launch(dir);const post=async(route,token,body,extra={})=>{const res=await fetch(run.base+route,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{}),...extra},body:JSON.stringify(body)});return {status:res.status,data:await res.json()};};
 const token=(await post('/api/customer/session','',{})).data.token;
 const admin=(await post('/api/login','',{role:'admin',username:'admin',password:'123456'})).data.token;
 const rider=(await post('/api/login','',{role:'rider',username:'rider1',password:'123456'})).data.token;
 async function upload(name,bytes,as=token){const f=new FormData();f.append('file',new Blob([bytes]),name);f.append('name',name);const res=await fetch(run.base+'/api/customer/files',{method:'POST',headers:{Authorization:'Bearer '+as},body:f});return{status:res.status,data:await res.json()};}
 assert.equal((await upload('../escape.pdf',threePagePdf())).status,400);
 assert.equal((await upload('bad.exe',Buffer.from('bad'))).status,415);
 assert.equal((await upload('fake.png',Buffer.from('notpng'))).status,400);
 assert.equal((await upload('wrong-role.pdf',threePagePdf(),admin)).status,401);
 const pdf=threePagePdf(),uploaded=await upload('three-pages.pdf',pdf);assert.equal(uploaded.status,201);assert.equal(uploaded.data.file.pages,null);assert.equal(uploaded.data.file.estimatedPages,3);assert.equal(uploaded.data.file.verified,false);
 const file=uploaded.data.file;const created=await post('/api/customer/orders',token,{service:'print',address,files:[{...file,pages:999,name:'spoof.pdf',copies:1,duplex:true}]},{'Idempotency-Key':'real-pdf-order-1'});assert.equal(created.status,201);const order=created.data.order;assert.equal(order.files[0].pages,null);assert.equal(order.files[0].name,'three-pages.pdf');assert.equal(order.totalCents,null,'printing delivery fee still requires merchant approval');assert.equal(order.estimatedTotalCents,120);
 const route='/api/admin/customer-orders/'+order.id+'/files/'+file.uploadId;
 const denied=await fetch(run.base+route,{headers:{Authorization:'Bearer '+rider}});assert.equal(denied.status,403);
 const original=await fetch(run.base+route,{headers:{Authorization:'Bearer '+admin}});assert.equal(original.status,200);assert.equal(original.headers.get('x-content-type-options'),'nosniff');assert.match(original.headers.get('content-disposition'),/attachment/);assert.deepEqual(Buffer.from(await original.arrayBuffer()),pdf);
 const oversized=await fetch(run.base+'/api/customer/orders',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json'},body:'x'.repeat(8*1024*1024+1)});assert.equal(oversized.status,413);
 const missingFee=await post('/api/admin/customer-orders/'+order.id+'/actions',admin,{action:'quote',expectedUpdatedAt:order.updatedAt,wpsConfirmed:true,pages:[{id:file.id,pages:3}]});assert.equal(missingFee.status,400);
 // Anonymous issuance and action limits return errors rather than allowing unbounded calls.
 let last;for(let i=0;i<50;i++)last=await post('/api/customer/session','',{});assert.equal(last.status,429);
 }finally{await stop(run&&run.child);await fs.rm(dir,{recursive:true,force:true});}
});
