'use strict';
const fs=require('node:fs/promises'),path=require('node:path'),crypto=require('node:crypto');
const {execFile}=require('node:child_process');const {promisify}=require('node:util');const run=promisify(execFile);
const MAX_FILE=20*1024*1024,MAX_BODY=22*1024*1024;
const UUID='[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}';
const uuid=new RegExp('^'+UUID+'$');
const MIME={'.pdf':'application/pdf','.doc':'application/msword','.docx':'application/vnd.openxmlformats-officedocument.wordprocessingml.document','.jpg':'image/jpeg','.jpeg':'image/jpeg','.png':'image/png'};
function error(message,statusCode=400){return Object.assign(new Error(message),{statusCode});}
function validName(name){return typeof name==='string'&&name.length>0&&name.length<=200&&name.trim()===name&&!/[\\/\x00-\x1f\x7f]/.test(name)&&name!=='.'&&name!=='..'&&!name.includes(':');}
async function multipart(req){
  const match=/^multipart\/form-data\s*;\s*boundary=(?:"([A-Za-z0-9'()+_,.\/:=? -]{1,70})"|([A-Za-z0-9'()+_,.\/:=?-]{1,70}))\s*$/i.exec(req.headers['content-type']||'');
  if(!match)throw error('请使用有效的 multipart/form-data',415);
  const chunks=[];let size=0,large=false;
  for await(const chunk of req){size+=chunk.length;if(size>MAX_BODY){large=true;chunks.length=0;}else if(!large)chunks.push(chunk);}
  if(large)throw error('上传请求不能超过 22 MB',413);
  const body=Buffer.concat(chunks),boundary=Buffer.from('--'+(match[1]||match[2])),delimiter=Buffer.concat([Buffer.from('\r\n'),boundary]);let cursor=0,file,name;
  if(!body.subarray(0,boundary.length).equals(boundary))throw error('上传表单格式无效');cursor=boundary.length;
  while(true){
    if(body.subarray(cursor,cursor+2).toString()==='--'){cursor+=2;if(body.subarray(cursor).length&&!body.subarray(cursor).equals(Buffer.from('\r\n')))throw error('上传表单格式无效');break;}
    if(body.subarray(cursor,cursor+2).toString()!=='\r\n')throw error('上传表单格式无效');cursor+=2;
    const end=body.indexOf('\r\n\r\n',cursor);if(end<0||end-cursor>8192)throw error('上传表单格式无效');
    const lines=body.toString('utf8',cursor,end).split('\r\n');const headers={};
    for(const line of lines){const colon=line.indexOf(':');if(colon<1)throw error('上传表单格式无效');const key=line.slice(0,colon).toLowerCase();if(headers[key])throw error('上传表单格式无效');headers[key]=line.slice(colon+1).trim();}
    const disposition=/^form-data;\s*name="(file|name)"(?:;\s*filename="([^"\r\n]*)")?$/.exec(headers['content-disposition']||'');
    if(!disposition)throw error('仅支持 file 和 name 上传字段');
    const next=body.indexOf(delimiter,end+4);if(next<0)throw error('上传表单未完整结束');const bytes=body.subarray(end+4,next);
    if(disposition[1]==='file'){
      if(file||disposition[2]===undefined)throw error('每次只能上传一个文件');
      if(!validName(disposition[2]))throw error('文件名无效');
      if(!bytes.length)throw error('不能上传空文件');if(bytes.length>MAX_FILE)throw error('文件不能超过 20 MB',413);file=bytes;
    }else{if(name!==undefined||disposition[2]!==undefined||bytes.length>800)throw error('文件名字段无效');try{name=new TextDecoder('utf-8',{fatal:true}).decode(bytes);}catch{throw error('文件名必须为 UTF-8');}}
    cursor=next+delimiter.length;
  }
  if(!file||!validName(name))throw error('请上传文件并提供有效原始文件名');
  const extension=path.extname(name).toLowerCase();if(!MIME[extension])throw error('不支持此文件类型',415);
  if(extension==='.pdf'&&file.subarray(0,5).toString('ascii')!=='%PDF-')throw error('文件内容不是 PDF');
  return{bytes:file,name,extension};
}
function createFileStore(dataDir){
  const dir=path.join(dataDir,'uploads'),index=path.join(dir,'files.json');
  async function all(){try{const result=JSON.parse(await fs.readFile(index,'utf8'));if(!Array.isArray(result))throw Error();return result;}catch(e){if(e.code==='ENOENT')return[];throw error('本地上传记录读取失败',500);}}
  async function save(records){const temp=index+'.'+crypto.randomUUID()+'.tmp';try{await fs.writeFile(temp,JSON.stringify(records,null,2),{flag:'wx'});await fs.rename(temp,index);}finally{await fs.unlink(temp).catch(()=>{});}}
  function publicFile(f){return{id:f.id,uploadId:f.id,name:f.name,pages:f.pages,copies:1,duplex:false,sample:false,sizeLabel:f.sizeLabel,verified:f.verified,verification:f.verification,estimatedPages:f.estimatedPages,reviewReason:f.reviewReason,uploaded:true};}
  async function upload(input,ownerId){
    const records=await all();const mine=records.filter(f=>f.ownerId===ownerId);if(mine.length>=100||mine.reduce((n,f)=>n+(f.byteSize||0),0)+input.bytes.length>100*1024*1024)throw error('本设备原件存储已达到100MB或100个文件限制，请联系商家',413);if(records.reduce((n,f)=>n+(f.byteSize||0),0)+input.bytes.length>5*1024*1024*1024)throw error('商家原件存储空间不足，请联系商家',507);const id=crypto.randomUUID(),storedName=crypto.randomUUID()+input.extension,filename=path.join(dir,storedName);await fs.mkdir(dir,{recursive:true});
    try{
      await fs.writeFile(filename,input.bytes,{flag:'wx'});
      let inspection={pages:null,reviewReason:'自动核页环境暂不可用，请商家人工核实页数'};
      try{const {stdout}=await run(process.env.DISPATCH_CUSTOMER_PYTHON||process.env.PREVIEW_PYTHON||'python',[path.resolve(__dirname,'customer-inspect-print-file.py'),filename,input.extension],{timeout:10000,maxBuffer:32768,windowsHide:true});inspection=JSON.parse(stdout);}catch{}
      if(inspection.invalid)throw error('图片内容与格式不符或无法读取');
      const estimatedPages=Number.isInteger(inspection.pages)&&inspection.pages>0&&inspection.pages<=10000?inspection.pages:null;
      const result=['.png','.jpg','.jpeg'].includes(input.extension)?{pages:estimatedPages,verified:estimatedPages===1,verification:estimatedPages===1?'image':'review',reviewReason:estimatedPages===1?'':'图片核验未完成，请老板检查原件'}:await require('./customer-wps').inspectWps(filename,input.extension);
      const pages=Number.isInteger(result.pages)&&result.pages>0&&result.pages<=10000?result.pages:null;
      const f={id,ownerId,byteSize:input.bytes.length,storedName,name:input.name,pages,estimatedPages,verified:result.verified===true,verification:result.verification,reviewReason:result.reviewReason||'',sizeLabel:input.bytes.length>=1048576?(input.bytes.length/1048576).toFixed(2)+' MB':Math.max(1,Math.ceil(input.bytes.length/1024))+' KB',mime:MIME[input.extension]};
      await save([...records,f]);return publicFile(f);
    }catch(e){await fs.unlink(filename).catch(()=>{});throw e;}
  }
  async function resolveFiles(files,ownerId){
    if(!Array.isArray(files)||files.length<1||files.length>20)throw error('每单需要1～20个真实打印文件');
    const records=await all();const ids=new Set();return files.map(f=>{if(!f||typeof f!=='object'||typeof f.uploadId!=='string'||!uuid.test(f.uploadId))throw error('请上传真实原件后下单');if(ids.has(f.uploadId))throw error('文件编号重复');ids.add(f.uploadId);const record=records.find(x=>x.id===f.uploadId);if(!record||record.ownerId!==ownerId)throw error('无权使用此上传原件',403);if(!Number.isInteger(f.copies)||f.copies<1||f.copies>999)throw error('份数必须为1～999的整数');return{...publicFile(record),copies:f.copies,duplex:f.duplex===true};});
  }
  async function download(id){const record=(await all()).find(f=>f.id===id);if(!record||!uuid.test(record.id)||!new RegExp('^'+UUID+'\\.(?:pdf|docx?|xlsx?|pptx?|jpe?g|png)$').test(record.storedName))throw error('附件不存在',404);let bytes;try{bytes=await fs.readFile(path.join(dir,record.storedName));}catch(e){if(e.code==='ENOENT')throw error('附件不存在',404);throw e;}return{record,bytes};}
  return{upload,resolveFiles,download};
}
module.exports={multipart,createFileStore,UUID};
