'use strict';
// Run the actual dispatch backend with isolated acceptance data, never production data.
const path=require('node:path');
const {spawn}=require('node:child_process');
const root=path.resolve(__dirname,'..');
const child=spawn(process.execPath,[path.join(root,'dispatch/server/server.js')],{
  cwd:root,windowsHide:true,stdio:'inherit',
  env:{...process.env,PORT:'8911',DISPATCH_HOST:'127.0.0.1',DISPATCH_DATA_DIR:path.join(root,'.customer-business-data')}
});
for(const event of ['SIGINT','SIGTERM'])process.on(event,()=>child.kill());
child.on('error',e=>{console.error(e.message);process.exitCode=1;});
child.on('exit',code=>{process.exitCode=code||0;});
