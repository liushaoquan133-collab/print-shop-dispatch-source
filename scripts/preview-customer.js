'use strict';
// Standalone static preview: never loads the dispatch backend or business data.
const http=require('node:http');
const fs=require('node:fs');
const path=require('node:path');
const {createPreviewApi}=require('./lib/customer-preview-api');
const root=path.resolve(__dirname,'../dispatch/admin');
const port=Number(process.env.CUSTOMER_PREVIEW_PORT)||8920;
const types={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8'};
const allowed=new Set(['customer.html','miniapp-preview.html','operator-preview.html','sync-preview.html','customer/app.js','customer/style.css','customer/pricing.js','customer/miniapp.css','customer/preview.css','customer/preview.js','customer/delivery.js','customer/delivery.css','customer/workflow.js','customer/sync-client.js','customer/operator.js','customer/operator.css','customer/sync-preview.css','customer/sync-preview.js']);
const previewApi=createPreviewApi();
const server=http.createServer(async(req,res)=>{
  try{if(await previewApi(req,res))return;}catch(error){console.error('Preview API error:',error.message);if(!res.headersSent)res.writeHead(500,{'Content-Type':'application/json; charset=utf-8'});res.end(JSON.stringify({error:'本地演示服务暂时无法处理请求'}));return;}
  if(!['GET','HEAD'].includes(req.method)){res.writeHead(405,{'Allow':'GET, HEAD'});res.end();return;}
  let file;
  try{const url=new URL(req.url,'http://localhost');file=decodeURIComponent(url.pathname).replace(/^\//,'')||'customer.html';}catch{res.writeHead(400);res.end();return;}
  if(!allowed.has(file)){res.writeHead(404);res.end('Not found');return;}
  fs.readFile(path.join(root,file),(err,bytes)=>{
    if(err){res.writeHead(404);res.end('Not found');return;}
    res.writeHead(200,{'Content-Type':types[path.extname(file)],'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; img-src 'self' data:; style-src 'self'; script-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'self'"});
    res.end(req.method==='HEAD'?undefined:bytes);
  });
});
server.on('error',err=>{console.error('Customer preview:',err.message);process.exitCode=1;});
server.listen(port,'127.0.0.1',()=>console.log(`Customer preview: http://127.0.0.1:${port}/customer.html`));
