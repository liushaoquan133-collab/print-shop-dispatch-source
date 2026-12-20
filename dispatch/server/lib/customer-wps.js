'use strict';
// Adapter for a locally configured WPS rendering worker. Never substitutes another engine.
const {execFile}=require('node:child_process');
const {promisify}=require('node:util');
const execute=promisify(execFile);
async function inspectWps(filename,extension,options={}){
 const fallback={pages:null,verified:false,verification:'wps-review',reviewReason:'等待按WPS打印预览核验页数，当前仅可显示预计价格'};
 const worker=options.worker===undefined?process.env.DISPATCH_WPS_WORKER:options.worker;
 if(!worker)return fallback;
 if(!['.pdf','.doc','.docx'].includes(extension))return fallback;
 try{
  const result=await (options.execute||execute)(worker,[filename,extension],{timeout:30000,maxBuffer:16384,windowsHide:true,shell:false});
  const data=JSON.parse(result.stdout);
  if(data.engine!=='wps'||!Number.isInteger(data.pages)||data.pages<1||data.pages>10000)return {...fallback,reviewReason:'WPS核验返回无效，请老板人工核实'};
  return{pages:data.pages,verified:true,verification:'wps',reviewReason:''};
 }catch{return {...fallback,reviewReason:'WPS自动核验未完成，请老板按WPS打印预览人工核实'};}
}
module.exports={inspectWps};
