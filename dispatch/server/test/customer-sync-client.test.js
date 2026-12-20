'use strict';
const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
function factory(){const context={window:{}};vm.runInNewContext(fs.readFileSync(path.resolve(__dirname,'../../admin/customer/sync-client.js'),'utf8'),context);return context.window.CustomerSync.createRefreshQueue;}
function deferred(){let resolve;const promise=new Promise(r=>{resolve=r;});return{promise,resolve};}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
test('overlapping refreshes are serialized and the newest state wins',async()=>{
  const create=factory();assert.equal(typeof create,'function');const first=deferred(),second=deferred(),applied=[];let reads=0;
  const queue=create(()=>{reads++;return reads===1?first.promise:second.promise;},value=>applied.push(value));
  const a=queue.refresh(),b=queue.refresh();assert.equal(reads,1);
  first.resolve('DELIVERING');await tick();assert.equal(reads,2);
  second.resolve('DELIVERED');await Promise.all([a,b]);assert.equal(applied.at(-1),'DELIVERED');
});
test('a stale GET cannot overwrite a newer POST result',async()=>{
  const create=factory();assert.equal(typeof create,'function');const first=deferred();let current='DELIVERED',reads=0;const applied=[];
  const queue=create(()=>{reads++;return reads===1?first.promise:Promise.resolve('DELIVERED');},value=>{applied.push(value);current=value;});
  const done=queue.refresh();queue.invalidate();first.resolve('DELIVERING');await done;
  assert.equal(current,'DELIVERED');assert.equal(applied.includes('DELIVERING'),false);assert.equal(reads,2);
});
