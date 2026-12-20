'use strict';
// Local demo sandbox. X-Preview-Role is self-declared, never production authentication.
const fs=require('node:fs/promises');const path=require('node:path');const crypto=require('node:crypto');
const W=require('../../dispatch/admin/customer/workflow');
const {multipart,createFileStore,UUID}=require('./preview-files');
const MAX_BODY=5*1024*1024,MAX_PHOTO=2*1024*1024;
function error(message,statusCode=400){return Object.assign(new Error(message),{statusCode});}
function decodePhoto(value){
  if(typeof value!=='string')throw error('请上传照片');
  const match=/^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/]+={0,2})$/.exec(value);
  if(!match||match[2].length%4!==0)throw error('照片必须为 JPEG、PNG 或 WebP');
  const bytes=Buffer.from(match[2],'base64');if(bytes.length>MAX_PHOTO)throw error('照片不能超过 2 MB',413);
  const type=match[1];const valid=type==='png'?bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):type==='jpeg'?bytes[0]===255&&bytes[1]===216&&bytes[2]===255:bytes.toString('ascii',0,4)==='RIFF'&&bytes.toString('ascii',8,12)==='WEBP';
  if(!valid)throw error('照片内容与格式不符');return{bytes,type};
}
async function readBody(req){
  if(!/^application\/json(?:\s*;|$)/i.test(req.headers['content-type']||''))throw error('请使用 application/json',415);
  const chunks=[];let size=0,tooLarge=false;
  for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY){tooLarge=true;chunks.length=0;}else if(!tooLarge)chunks.push(chunk);}
  if(tooLarge)throw error('请求内容不能超过 5 MB',413);
  let body;try{body=JSON.parse(Buffer.concat(chunks).toString('utf8'));}catch{throw error('JSON 格式错误');}
  if(!body||typeof body!=='object'||Array.isArray(body))throw error('请求必须为 JSON 对象');return body;
}
function createPreviewApi({dataDir=path.resolve(__dirname,'../../.customer-preview-data')}={}){
  const fileStore=createFileStore(dataDir);
  const store=path.join(dataDir,'orders.json'),photoDir=path.join(dataDir,'photos');const clients=new Set();let queue=Promise.resolve();
  async function orders(){try{const result=JSON.parse(await fs.readFile(store,'utf8'));if(!Array.isArray(result))throw error('演示订单数据损坏',500);return result;}catch(e){if(e.code==='ENOENT')return[];throw e;}}
  async function save(value){await fs.mkdir(dataDir,{recursive:true});const temp=store+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(temp,JSON.stringify(value,null,2),{flag:'wx'});await fs.rename(temp,store);}finally{await fs.unlink(temp).catch(()=>{});}}
  function broadcast(){for(const res of clients){if(res.destroyed){clients.delete(res);continue;}res.write('data: {"type":"orders:changed"}\n\n');}}
  function send(res,status,value){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value));}
  return async function handle(req,res){
    let pathname;try{pathname=new URL(req.url,'http://localhost').pathname;}catch{return false;}
    if(!pathname.startsWith('/api/preview/'))return false;
    const collection=pathname==='/api/preview/orders',events=pathname==='/api/preview/events',upload=pathname==='/api/preview/files';
    const attachment=new RegExp('^/api/preview/orders/('+UUID+')/files/('+UUID+')$').exec(pathname);
    const action=/^\/api\/preview\/orders\/([a-f0-9-]+)\/actions$/.exec(pathname),photo=/^\/api\/preview\/orders\/([a-f0-9-]+)\/photos\/(pickup|delivery)$/.exec(pathname);
    if(!collection&&!events&&!action&&!photo&&!upload&&!attachment)return false;
    try{
      if((events||photo||attachment)&&req.method!=='GET'||(action||upload)&&req.method!=='POST'||collection&&!['GET','POST'].includes(req.method))throw error('请求方法不支持',405);
      if(attachment){const order=(await orders()).find(o=>o.id===attachment[1]);if(!order?.files?.some(f=>f.uploadId===attachment[2]))throw error('附件不存在',404);const {record,bytes}=await fileStore.download(attachment[2]);const encoded=encodeURIComponent(record.name).replace(/['()*]/g,c=>'%'+c.charCodeAt(0).toString(16).toUpperCase());res.writeHead(200,{'Content-Type':record.mime,'Content-Length':bytes.length,'Content-Disposition':'attachment; filename="download"; filename*=UTF-8\'\''+encoded,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);return true;}
      if(events){res.writeHead(200,{'Content-Type':'text/event-stream','Cache-Control':'no-cache','Connection':'keep-alive'});res.write(': preview demo connected\n\n');clients.add(res);const timer=setInterval(()=>{if(!res.destroyed)res.write(': heartbeat\n\n');},20000);timer.unref();res.on('close',()=>{clients.delete(res);clearInterval(timer);});return true;}
      if(photo){const all=await orders();const o=all.find(o=>o.id===photo[1]);const metadata=o?.photos?.[photo[2]];if(!metadata)throw error('照片不存在',404);const filename=path.join(photoDir,o.id+'-'+photo[2]);let bytes;try{bytes=await fs.readFile(filename);}catch(e){if(e.code==='ENOENT')throw error('照片不存在',404);throw e;}const type=decodePhoto('data:image/'+(bytes[0]===137?'png':bytes[0]===255?'jpeg':'webp')+';base64,'+bytes.toString('base64')).type;res.writeHead(200,{'Content-Type':'image/'+type,'Content-Length':bytes.length,'Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(bytes);return true;}
      if(req.method==='GET'){send(res,200,{orders:await orders()});return true;}
      if(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)throw error('仅允许同源演示请求',403);
      const role=req.headers['x-preview-role'];if(!['customer','merchant','rider'].includes(role))throw error('请选择有效演示角色',403);
      if(collection&&role!=='customer')throw error('只有客户演示端可创建订单',403);
      if(upload){if(role!=='customer')throw error('只有客户演示端可上传原件',403);const input=await multipart(req);const operation=queue.then(()=>fileStore.upload(input));queue=operation.catch(()=>{});send(res,201,{file:await operation});return true;}
      const body=await readBody(req);
      const operation=queue.then(async()=>{
        const all=await orders();let o,filename;
        if(collection){let input=body;if(body.service==='print'&&Array.isArray(body.files))input={...body,files:await fileStore.resolveFiles(body.files)};o=W.createOrder(input);if(o.service==='print')o.files=o.files.map((f,i)=>{const source=input.files[i];return{...f,uploadId:source.uploadId,uploaded:source.uploaded===true,verified:source.verified===true,verification:source.verified===true?'verified':source.sample===true?'sample':'review',reviewReason:source.reviewReason||'',...(source.uploadId?{downloadUrl:'/api/preview/orders/'+o.id+'/files/'+source.uploadId}:{})};});all.unshift(o);}else{
          const index=all.findIndex(o=>o.id===action[1]);if(index<0)throw error('订单不存在',404);
          o=W.transition(all[index],role,body.action,body);
          const kind=body.action==='deliver'?'delivery':body.action==='pickup'&&o.service==='parcel'?'pickup':null;
          if(kind){const {bytes}=decodePhoto(body.photo);await fs.mkdir(photoDir,{recursive:true});filename=path.join(photoDir,o.id+'-'+kind);try{await fs.writeFile(filename,bytes,{flag:'wx'});}catch(e){if(e.code!=='EEXIST')await fs.unlink(filename).catch(()=>{});throw e;}o.photos[kind]={url:'/api/preview/orders/'+o.id+'/photos/'+kind,at:o.photos[kind].at};}
          all[index]=o;
        }
        try{await save(all);}catch(e){if(filename)await fs.unlink(filename).catch(()=>{});throw e;}
        broadcast();return o;
      });queue=operation.catch(()=>{});
      send(res,collection?201:200,{order:await operation});
    }catch(e){if(!res.headersSent)send(res,e.statusCode||500,{error:e.statusCode?e.message:'本地演示保存失败，请重试'});else res.end();}
    return true;
  };
}
module.exports={createPreviewApi};
