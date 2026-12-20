'use strict';
const W=require('./workflow');
const config=require('../config');
const P=require('./pricing');
function date(value){if(!value)return '';const d=new Date(value);if(!Number.isFinite(d.getTime()))return '';const pad=n=>String(n).padStart(2,'0');return (d.getMonth()+1)+'月'+d.getDate()+'日 '+pad(d.getHours())+':'+pad(d.getMinutes());}
function photoUrl(photo){const url=photo&&photo.url;if(!url)return '';if(url.indexOf('/api/preview/')===0)return config.localBase+url;return url;}
function costView(order){
  const q=order.quote||{},lines=[];const add=(label,cents)=>{if(Number.isSafeInteger(cents)&&cents>=0)lines.push({label,amountText:'¥'+P.formatMoney(cents)});};
  if(Number.isSafeInteger(order.totalCents)){
    if(order.service==='print'){add('打印费',q.printCents);add('配送费',q.deliveryFeeCents);}
    if(order.service==='food'){add('跑腿费',q.baseCents);add('加急费',q.urgentCents);}
    if(order.service==='parcel')add(({small:'小件',medium:'中件',large:'大件'}[order.parcelSize||q.parcelSize]||'快递')+'代取费',q.totalCents);
  }
  const printSummary=order.service==='print'&&Number.isInteger(q.sheets)?q.sheets+'张纸 · '+q.singleSheets+'张单面 / '+q.doubleSheets+'张双面 · '+(q.tier&&q.tier.label||''):'';
  return{costLines:lines,printSummary};
}
function orderView(order,mode){
  const connected=mode==='connected';
  const progress=connected?(order.progress||{label:'已提交',description:'等待商家处理',steps:[],index:0}):W.getProgress(order),actions=connected?(order.actions||[]):W.availableActions(order,'customer');
  const demoActions=mode==='demo'?['merchant','rider'].reduce(function(all,role){return all.concat(W.availableActions(order,role));},[]).filter(function(item){return !item.pagesRequired;}):[];
  const next=demoActions[0],a=order.address||{};
  return Object.assign({},order,costView(order),{appealLabel:order.appeal?(order.appeal.status==='RESOLVED'?'申诉已处理':'申诉处理中，等待老板处理'):'',appealTimeText:date(order.appeal&&order.appeal.at),appealResolvedText:date(order.appeal&&order.appeal.resolvedAt),handoffPending:!!order.handoffRequired&&(!order.handoff||order.handoff.status!=='RESOLVED'),serviceLabel:{print:'文件打印',food:'外卖跑腿',parcel:'快递代取'}[order.service],paymentLabel:connected?({PAID:'已付款',REFUNDED:'已退款',REFUNDING:'已付款，退款处理中',PENDING:'支付结果确认中',UNPAID:'待付款',NOT_CONFIGURED:'支付暂未开通',NOT_INTEGRATED:'支付暂未开通'}[order.paymentStatus]||'待付款'):{unpaid:'待模拟付款',paid:'已模拟付款',review:'待人工核价',cancelled:'已取消'}[order.status]||order.status,
    statusLabel:progress.label,description:progress.description,amountText:order.totalCents===null||order.totalCents===undefined?'待核价':'¥'+P.formatMoney(order.totalCents),
    addressText:[a.area+'寝室',a.building,a.room+'室'].join(' · '),createdText:date(order.createdAt),
    steps:progress.steps.map(function(step,index){return Object.assign({},step,{atText:date(step.at),done:index<progress.index,current:index===progress.index});}),
    pickupPhotoUrl:connected?(order.localPhotos&&order.localPhotos.pickup||''):photoUrl(order.photos&&order.photos.pickup),deliveryPhotoUrl:connected?(order.localPhotos&&order.localPhotos.delivery||''):photoUrl(order.photos&&order.photos.delivery),
    canConfirmQuote:false,canCancel:connected&&actions.some(item=>item.action==='cancel'),canAppeal:connected&&actions.some(item=>item.action==='appeal'),refundLabel:connected&&order.refund&&order.refund.status!=='NONE'?({PENDING_REVIEW:'退款处理中，等待老板审核',APPROVED:'退款已获批准，等待处理',PROCESSING:'退款处理中',SUCCEEDED:'退款成功',REJECTED:'退款审核未通过',FAILED:'退款异常，等待老板处理'}[order.refund.status]||'退款状态待核实'):'',refundAmountText:order.refund&&Number.isSafeInteger(order.refund.amountCents)?'¥'+P.formatMoney(order.refund.amountCents):'',estimatedAmountText:!Number.isSafeInteger(order.totalCents)&&Number.isSafeInteger(order.estimatedTotalCents)?'预计¥'+P.formatMoney(order.estimatedTotalCents):'',
    canPay:actions.some(function(item){return item.action==='pay';}),canConfirm:!(connected&&order.service==='food')&&actions.some(function(item){return item.action==='confirm_received';}),
    canDemoAdvance:!!next,demoNextLabel:next?(next.quoteRequired?'模拟核价（中件3元）':'模拟'+next.label):'',confirmed:order.workflowStatus==='RECEIVED'||(connected&&order.service==='food'&&order.workflowStatus==='DELIVERED')});
}
module.exports={orderView:orderView};
