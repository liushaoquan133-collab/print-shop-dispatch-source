 'use strict';
const path=require('node:path'),C=require('./customer'),{multipart,createFileStore,UUID}=require('./customer-files');
function fail(message,statusCode=400){throw Object.assign(new Error(message),{statusCode});}
async function body(req){if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))fail('请使用application/json',415);let size=0,large=false;const chunks=[];for await(const chunk of req){size+=chunk.length;if(size>8*1024*1024){large=true;chunks.length=0;}else if(!large)chunks.push(chunk);}if(large)fail('请求不能超过8MB',413);let value;try{value=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{fail('JSON格式无效');}if(!value||typeof value!=='object'||Array.isArray(value))fail('请求参数必须为对象');return value;}
function createCustomerApi({requireAuth,sendJson,broadcast=()=>{},paymentProvider}){
 const payments=require('./customer-payments').createPayments(paymentProvider);
 function dto(o,role){const value=C.serialize(o,role);value.payment={configured:payments.configured};return value;}

 const fileStore=createFileStore(path.join(process.env.DISPATCH_DATA_DIR||path.resolve(__dirname,'../../data'),'customer')),limits=new Map();let uploadQueue=Promise.resolve();
 function limit(key,max,windowMs=60000){const now=Date.now();if(limits.size>10000)for(const [k,v] of limits)if(v.until<=now)limits.delete(k);let row=limits.get(key);if(!row||row.until<=now){row={count:0,until:now+windowMs};limits.set(key,row);}if(++row.count>max)fail('操作过于频繁，请稍后重试',429);}
 function token(req){const h=req.headers.authorization||'';return h.startsWith('Bearer ')?h.slice(7):'';}
 function identify(req,role){if(role==='customer'){const customer=C.verify(token(req));if(!customer)fail('本机访问凭证无效，请重新建立访客身份',401);return customer;}const result=requireAuth(req,role);if(result.error)fail(result.error,result.code);return result.user;}
 function changed(o){broadcast({type:'customer:updated',orderId:o.id});if(o.dispatchOrderId)broadcast({type:'order:updated',orderId:o.dispatchOrderId});}
 function attachment(res,record,bytes){const name=encodeURIComponent(record.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());res.writeHead(200,{'Content-Type':record.mime,'Content-Length':bytes.length,'Content-Disposition':'attachment; filename="download"; filename*=UTF-8\'\''+name,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);}
 return async function handle(req,res){let pathname;try{pathname=new URL(req.url,'http://x').pathname;}catch{return false;}
  const customer=pathname.startsWith('/api/customer/'),admin=pathname.startsWith('/api/admin/customer-orders'),rider=pathname.startsWith('/api/rider/customer-orders'),reviews=pathname.startsWith('/api/rider/reviews'),permission=pathname==='/api/rider/review-permission',reviewers=pathname.startsWith('/api/admin/customer-reviewers');if(!customer&&!admin&&!rider&&!reviews&&!permission&&!reviewers)return false;
  try{
   if(!['GET','POST'].includes(req.method))fail('请求方法不支持',405);
   if(req.headers.origin){let origin;try{origin=new URL(req.headers.origin);}catch{fail('请求来源无效',403);}if(origin.host!==req.headers.host||!['http:','https:'].includes(origin.protocol))fail('仅允许同源请求',403);}
   const ip=req.socket.remoteAddress||'unknown';
   if(pathname==='/api/customer/session'&&req.method==='POST'){limit('session:'+ip,50);await body(req);sendJson(res,201,C.issueSession());return true;}
   if(permission||reviews){const user=identify(req,'rider');if(permission){sendJson(res,200,{canReview:C.canReview(user)});return true;}if(!C.canReview(user))fail('没有审核权限',403);if(pathname==='/api/rider/reviews'&&req.method==='GET'){sendJson(res,200,{orders:C.db().customerOrders.filter(o=>o.service==='parcel'&&o.workflowStatus==='VALUATING'&&o.status!=='cancelled').map(o=>{const d=dto(o,'reviewer');d.reviewActions=[{action:'quote',label:'审核包裹与报价'},{action:'request_retake',label:'退回骑手补拍'}];return d;})});return true;}const m=/^\/api\/rider\/reviews\/([^/]+)\/(actions|photos)(?:\/(pickup|delivery))?$/.exec(pathname);if(!m)fail('接口不存在',404);const o=C.get(m[1]);if(!o||o.service!=='parcel'||o.workflowStatus!=='VALUATING'||o.status==='cancelled')fail('当前订单不可审核',409);if(m[2]==='actions'&&req.method==='POST'){const next=C.reviewAction(o.id,user,await body(req));changed(next);sendJson(res,200,{order:dto(next,'reviewer')});return true;}if(m[2]==='photos'&&req.method==='GET'&&o.photos[m[3]]){const data=C.photoData(o.photos[m[3]].data);res.writeHead(200,{'Content-Type':data.type,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data.bytes);return true;}fail('接口不存在',404);}
   if(reviewers){const user=identify(req,'admin');if(user.id!=='a1')fail('只有老板可以管理审核权限',403);if(pathname==='/api/admin/customer-reviewers'&&req.method==='GET'){sendJson(res,200,{riders:C.db().riders.map(r=>({id:r.id,name:r.name,canReview:r.canReview===true}))});return true;}const m=/^\/api\/admin\/customer-reviewers\/([^/]+)$/.exec(pathname);if(!m||req.method!=='POST')fail('接口不存在',404);const value=await body(req);const result=C.setReviewer(user,m[1],value.canReview);broadcast({type:'review-permission:updated',riderId:m[1]});sendJson(res,200,{rider:result});return true;}
   const role=customer?'customer':admin?'admin':'rider',user=identify(req,role);const base=customer?'/api/customer/orders':admin?'/api/admin/customer-orders':'/api/rider/customer-orders';
   if(customer&&pathname==='/api/customer/files'&&req.method==='POST'){
    limit('upload:'+user.id,30);limit('upload-ip:'+ip,200);const input=await multipart(req);const operation=uploadQueue.then(()=>fileStore.upload(input,user.id));uploadQueue=operation.catch(()=>{});sendJson(res,201,{file:await operation});return true;
   }
   if(pathname===base){
    if(req.method==='GET'){const list=C.db().customerOrders.filter(o=>role==='customer'?o.customerId===user.id:role==='admin'?C.canManage(o,user):false);sendJson(res,200,{orders:list.map(o=>dto(o,role))});return true;}
    if(role!=='customer')fail('请求方法不支持',405);limit('order:'+user.id,30);const input=await body(req);let resolved=input;
    if(input.service==='print')resolved={...input,files:await fileStore.resolveFiles(input.files,user.id)};
    const o=C.create(user,resolved,req.headers['idempotency-key']);changed(o);sendJson(res,201,{order:C.serialize(o)});return true;
   }
   const match=new RegExp('^'+base+'/([^/]+)(?:/(actions|files|photos|payment)(?:/([^/]+))?)?$').exec(pathname);if(!match)fail('接口不存在',404);
   const id=match[1],kind=match[2],attachmentId=match[3];if(role!=='rider'&&!new RegExp('^'+UUID+'$').test(id))fail('订单不存在',404);
   const o=role==='customer'?C.own(id,user):role==='admin'?C.managed(id,user):C.forRider(id,user);
   if(kind==='payment'&&role==='customer'&&!attachmentId){const result=await payments.payment(o,req.method==='POST'?await body(req):{},req.method==='GET');changed(C.get(o.id));result.order=dto(C.get(o.id));sendJson(res,200,result);return true;}
   if(!kind&&req.method==='GET'){sendJson(res,200,{order:dto(o,role)});return true;}
   if(kind==='actions'&&!attachmentId&&req.method==='POST'){
    limit('action:'+role+':'+user.id,120);const payload=await body(req);const next=role==='customer'?C.customerAction(id,user,payload.action,payload):role==='admin'?C.adminAction(id,user,payload):C.riderAction(id,user,payload);if(role==='admin'&&['approve_refund','retry_refund'].includes(payload.action)&&payments.configured){await payments.refund(next);}changed(C.get(next.id));sendJson(res,200,{order:dto(C.get(next.id),role)});return true;
   }
   if(kind==='files'&&attachmentId&&req.method==='GET'){
    if(!new RegExp('^'+UUID+'$').test(attachmentId)||!o.files.some(f=>f.uploadId===attachmentId))fail('附件不存在',404);const data=await fileStore.download(attachmentId);attachment(res,data.record,data.bytes);return true;
   }
   if(kind==='photos'&&['pickup','delivery'].includes(attachmentId)&&req.method==='GET'){
    const photo=o.photos[attachmentId];if(!photo)fail('照片不存在',404);const data=C.photoData(photo.data);res.writeHead(200,{'Content-Type':data.type,'Content-Length':data.bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(data.bytes);return true;
   }
   fail('接口不存在',404);
  }catch(e){if(!res.headersSent)sendJson(res,e.statusCode||500,{error:e.statusCode?e.message:'订单服务暂时无法处理，请重试'});else res.end();}return true;
 };
}
module.exports={createCustomerApi};
