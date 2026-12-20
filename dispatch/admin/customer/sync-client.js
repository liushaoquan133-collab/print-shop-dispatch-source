(function(root){
  'use strict';
  async function request(path,body,role='customer'){
    const response=await fetch('/api/preview'+path,{method:body===undefined?'GET':'POST',headers:{'Content-Type':'application/json','X-Preview-Role':role},body:body===undefined?undefined:JSON.stringify(body),cache:'no-store'});
    let result;try{result=await response.json();}catch{throw new Error('本地同步服务没有返回有效数据，请确认预览服务已启动');}
    if(!response.ok)throw new Error(result.error||'同步操作失败');return result;
  }
  function subscribe(onChange){
    const source=new EventSource('/api/preview/events');
    source.onmessage=()=>onChange();
    // Re-read after reconnect, including any changes made while this tab was offline.
    source.onopen=()=>onChange();
    const onVisible=()=>{if(!document.hidden)onChange();};
    document.addEventListener('visibilitychange',onVisible);
    return ()=>{source.close();document.removeEventListener('visibilitychange',onVisible);};
  }
  function createRefreshQueue(fetchValue,applyValue){
    let running=null,requested=0,completed=0,revision=0;
    async function run(){
      while(completed<requested){
        const target=requested,startRevision=revision;
        const value=await fetchValue();
        if(startRevision===revision)applyValue(value);
        else requested=Math.max(requested,target+1);
        completed=target;
      }
    }
    return {
      refresh(){requested++;if(!running)running=run().finally(()=>{running=null;});return running;},
      invalidate(){revision++;},
    };
  }
  root.CustomerSync={request,subscribe,createRefreshQueue};
})(window);
