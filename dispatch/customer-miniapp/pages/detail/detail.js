const service = require('../../utils/service');
const { orderView } = require('../../utils/view-model');

Page({
  data: { order: null, loggedIn: false, loading: false, busy: false, error: '', mode: 'demo' },
  onLoad(options) { this._id = options.id || ''; this._seq = 0; },
  onShow() {
    this._visible = true;
    const loggedIn = service.isLoggedIn();
    const mode = service.getMode();
    this.setData({ loggedIn, mode, error: '', order: null, busy: false, loading: false });
    this.reload();
    this.stopPoll();
    if ((mode === 'local' || mode === 'connected') && loggedIn) this._timer = setInterval(() => this.reload(true), 3000);
  },
  onHide() { this._visible = false; this._seq++; this._activeFetch = 0; this.stopPoll(); },
  onUnload() { this._visible = false; this._seq++; this._activeFetch = 0; this.stopPoll(); },
  stopPoll() { if (this._timer) clearInterval(this._timer); this._timer = null; },
  onPullDownRefresh() { this.reload().finally(() => wx.stopPullDownRefresh()); },
  async reload(silent) {
    if (!this._visible || !this.data.loggedIn || this.data.busy || this._activeFetch) return;
    const seq = ++this._seq;
    this._activeFetch = seq;
    if (!silent) this.setData({ loading: true });
    try {
      let order = await service.getOrder(this._id);
      if (order && this.data.mode === 'connected' && service.hydratePhotos) {
        try { order = await service.hydratePhotos(order); } catch (photoError) { order = Object.assign({}, order, { photoError: photoError.message || '照片加载失败，请重试' }); }
      }
      if (!this._visible || seq !== this._seq) return;
      this.setData({ order: order ? orderView(order, this.data.mode) : null, error: order ? '' : '订单不存在，或你无权查看此订单' });
    } catch (err) {
      if (this._visible && seq === this._seq) this.setData({ error: err.message || '订单加载失败，请重试' });
    } finally {
      if (this._activeFetch === seq) this._activeFetch = 0;
      if (this._visible && seq === this._seq) this.setData({ loading: false });
    }
  },
  async runAction(action, payload) {
    if (this.data.busy || !this.data.order) return;
    const seq = ++this._seq;
    this._activeFetch = 0;
    this.setData({ busy: true, loading: false });
    try {
      let order = action === 'demo' ? await service.demoAdvance(this._id) : await service.act(this._id, action, payload);
      if (this.data.mode === 'connected' && service.hydratePhotos) {
        try { order = await service.hydratePhotos(order); } catch (photoError) { order = Object.assign({}, order, { photoError: photoError.message || '照片加载失败，请重试' }); }
      }
      if (this._visible && seq === this._seq) this.setData({ order: orderView(order, this.data.mode), error: '' });
    } catch (err) {
      if (this._visible && seq === this._seq) { wx.showToast({ title: err.message || '操作失败，请重试', icon: 'none' }); this._refreshAfterAction = this.data.mode === 'connected'; }
    } finally {
      if (this._visible && seq === this._seq) { this.setData({ busy: false }); if (this._refreshAfterAction) { this._refreshAfterAction = false; this.reload(true); } }
    }
  },
  pay() {
    if (this.data.busy || this._modalOpen || !this.data.order || !this.data.order.canPay) return;
    if (this.data.mode !== 'connected') return wx.showModal({title:'模拟付款',content:'仅本机演示，不会扣款。',success:r=>{if(r.confirm)this.runAction('pay');}});
    const quoteVersion=this.data.order.quoteVersion,amount=this.data.order.amountText;
    this._modalOpen=true;
    wx.showModal({title:'支付订单',content:'本次应付 '+amount+'。未开通支付时不会扣款，付款结果以后台核实为准。',confirmText:'去付款',success:r=>{this._modalOpen=false;if(r.confirm)this.runPayment(quoteVersion);},fail:()=>{this._modalOpen=false;}});
  },
  async runPayment(quoteVersion) {
    if(this.data.busy)return;
    const seq=++this._seq;this._activeFetch=0;this.setData({busy:true,loading:false});
    const active=()=>this._visible&&seq===this._seq;
    try {
      const result=await service.payOrder(this._id,quoteVersion);
      if(!active())return;
      if(result.paymentParams)await new Promise((resolve,reject)=>wx.requestPayment(Object.assign({},result.paymentParams,{success:resolve,fail:()=>reject(new Error('付款未完成，请查询订单状态后重试'))})));
      else if(result.paymentStatus!=='PAID'&&(!result.order||result.order.paymentStatus!=='PAID'))throw new Error('支付暂不可用，请稍后重试');
      if(!active())return;
      const checked=await service.getPaymentStatus(this._id);
      let order=checked.order||await service.getOrder(this._id);
      if(service.hydratePhotos)try{order=await service.hydratePhotos(order);}catch(e){order=Object.assign({},order,{photoError:e.message});}
      if(!active())return;
      this.setData({order:orderView(order,'connected'),error:''});
      wx.showToast({title:order.paymentStatus==='PAID'?'付款已确认':'付款结果确认中，请稍后刷新',icon:'none'});
    }catch(e){if(active()){wx.showToast({title:e.message||'付款未完成，请重试',icon:'none'});this._refreshAfterAction=true;}}
    finally{if(active()){this.setData({busy:false});if(this._refreshAfterAction){this._refreshAfterAction=false;this.reload(true);}}}
  },
  async queryPayment() {
    if(this.data.busy||!this.data.order)return;
    const seq=++this._seq;this._activeFetch=0;this.setData({busy:true});
    try{const result=await service.getPaymentStatus(this._id);let order=result.order||await service.getOrder(this._id);if(service.hydratePhotos)try{order=await service.hydratePhotos(order);}catch(e){order=Object.assign({},order,{photoError:e.message});}if(this._visible&&seq===this._seq)this.setData({order:orderView(order,'connected')});}
    catch(e){if(this._visible&&seq===this._seq)wx.showToast({title:e.message||'查询失败，请重试',icon:'none'});}
    finally{if(this._visible&&seq===this._seq)this.setData({busy:false});}
  },
  cancelOrder() {
    if(this.data.busy||this._modalOpen||!this.data.order||!this.data.order.canCancel)return;
    this._modalOpen=true;
    const paid=this.data.order.paymentStatus==='PAID';
    wx.showModal({title:paid?'取消并申请退款':'取消订单',content:paid?'订单取消后通知老板和骑手；退款需老板审核，到账后显示退款成功。已取物品请配合交接。':'未付款订单直接取消，不发起退款。',editable:true,placeholderText:'取消原因（选填）',confirmText:'确认取消',success:r=>{this._modalOpen=false;if(r.confirm)this.runAction('cancel',{reason:(r.content||'客户取消订单').trim()});},fail:()=>{this._modalOpen=false;}});
  },
  appeal() {
    if(this.data.busy||this._modalOpen||!this.data.order||!this.data.order.canAppeal)return;
    this._modalOpen=true;
    wx.showModal({title:'订单申诉',content:'请填写遇到的问题，老板会在后台处理。',editable:true,placeholderText:'例如未收到、物品不符',confirmText:'提交申诉',success:r=>{this._modalOpen=false;if(r.confirm){const reason=(r.content||'').trim();if(!reason)return wx.showToast({title:'请填写申诉内容',icon:'none'});this.runAction('appeal',{reason});}},fail:()=>{this._modalOpen=false;}});
  },
  confirmReceived() {
    if (this.data.busy || !this.data.order || !this.data.order.canConfirm) return;
    wx.showModal({ title: '确认已收到', content: '请确认已经拿到物品。确认后订单将标记为已完成。', confirmText: '已收到', success: result => { if (result.confirm) this.runAction('confirm_received'); } });
  },
  advance() {
    if (this.data.mode !== 'demo' || this.data.busy || !this.data.order || !this.data.order.canDemoAdvance) return;
    this.runAction('demo');
  },
  preview(e) {
    const order = this.data.order;
    const urls = [order.pickupPhotoUrl, order.deliveryPhotoUrl].filter(Boolean);
    if (urls.length) wx.previewImage({ current: e.currentTarget.dataset.url, urls });
  },
  openOriginal(e) {
    if (!['local', 'connected'].includes(service.getMode()) || !this.data.order) return;
    const sourceMode = service.getMode();
    const file = (this.data.order.files || []).find(f => f.id === e.currentTarget.dataset.id);
    if (!file || !file.downloadUrl) return;
    const fail = error => wx.showToast({ title: error && error.message || '原文件打开失败，请重试', icon: 'none' });
    let url;
    try { url = service.getFileUrl(file.downloadUrl); } catch (error) { return fail(error); }
    wx.downloadFile({ url, header: service.getDownloadHeaders ? service.getDownloadHeaders() : { 'X-Preview-Role': 'customer' }, timeout: 30000, success: result => {
      if (result.statusCode !== 200 || !result.tempFilePath) return fail(new Error('原文件下载失败，请重试'));
      if (service.getMode() !== sourceMode) return fail(new Error('模式已切换，请返回订单后重试'));
      if (/\.(jpe?g|png)$/i.test(file.name)) wx.previewImage({ current: result.tempFilePath, urls: [result.tempFilePath], fail: () => fail(new Error('图片打开失败')) });
      else wx.openDocument({ filePath: result.tempFilePath, fileType: String(file.name).split('.').pop().toLowerCase(), showMenu: true, fail: () => fail(new Error('当前微信无法打开此原文件，请稍后重试')) });
    }, fail: () => fail(new Error('未连上订单服务，原文件未下载')) });
  },
  login() { wx.switchTab({ url: '/pages/profile/profile' }); },
  retry() { this.reload(); }
});
