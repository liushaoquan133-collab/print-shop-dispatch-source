const service = require('../../utils/service');
const pricing = require('../../utils/pricing');
const MODES = { demo: '演示模式', local: '本地联调', connected: '业务联调', production: '正式模式' };
function remoteMode(mode) { return mode === 'local' || mode === 'connected'; }
Page({
  data: { service: 'print', address: null, files: [], urgent: false, pickup: '', code: '', note: '', busy: false, uploading: false, mode: 'demo', modeLabel: '演示模式', quoteView: '请选择打印文件', quoteHint: '文件仅在本机选择，尚未上传', serviceName: '资料打印' },
  onShow() {
    const mode = service.getMode();
    let files = this.data.files;
    if (mode !== this.data.mode) {
      this._uploadEpoch = (this._uploadEpoch || 0) + 1;
      files = files.filter(f => mode !== 'connected' || !f.sample).map(f => f.sample ? f : Object.assign({}, f, { uploadId: null, uploaded: false, verified: false, pages: mode === 'demo' && /\.(jpe?g|png)$/i.test(f.name) ? 1 : null, uploadStatus: remoteMode(mode) ? 'failed' : 'local', uploadError: remoteMode(mode) ? '切换了模式，请重新上传到当前服务后再下单' : '', reviewReason: '' }));
    }
    this.setData({ address: service.getAddress(), mode, files, modeLabel: MODES[mode] || '演示模式' }); this.refreshQuote();
  },
  selectService(e) { const key = e.currentTarget.dataset.service; this.setData({ service: key, serviceName: {print: '资料打印', food: '外卖代取', parcel: '快递代取'}[key] }); this.refreshQuote(); },
  editAddress() { wx.navigateTo({ url: '/pages/address/address' }); },
  inputField(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value }); },
  toggleUrgent(e) { this.setData({ urgent: e.detail.value }); this.refreshQuote(); },
  chooseFiles() {
    if (this.data.busy || this.data.uploading) return this.toast('请等待当前文件上传完成');
    if (!service.isLoggedIn()) return wx.navigateTo({ url: '/pages/login/login' });
    if (!this.data.address) return wx.showModal({ title: '先填写寝室地址', content: '请先保存配送地址，再选择打印文件。', confirmText: '填写地址', success: r => { if (r.confirm) this.editAddress(); } });
    if (this.data.files.length >= 20) return this.toast('每单最多选择20个文件');
    wx.chooseMessageFile({ count: 20 - this.data.files.length, type: 'file', extension: ['pdf','doc','docx','jpg','jpeg','png'], success: result => {
      const allowed = /\.(pdf|docx?|jpe?g|png)$/i;
      const valid = (result.tempFiles || []).filter(f => allowed.test(f.name) && f.size > 0 && f.size <= 20 * 1024 * 1024);
      const stamp = Date.now();
      const mode = service.getMode();
      const additions = valid.map((f, i) => ({ id: 'file-' + stamp + '-' + i, clientKey: 'file-' + stamp + '-' + i, name: f.name, pages: mode === 'demo' && /\.(jpe?g|png)$/i.test(f.name) ? 1 : null, copies: 1, duplex: false, sample: false, sizeLabel: (f.size / 1024 / 1024).toFixed(2) + ' MB', tempPath: f.path, size: f.size, uploaded: false, uploadStatus: remoteMode(mode) ? 'queued' : 'local', uploadProgress: 0, uploadError: '' }));
      this.setData({ mode, modeLabel: MODES[mode], files: this.data.files.concat(additions).slice(0, 20) }); this.refreshQuote();
      if (remoteMode(mode)) this.uploadFiles(additions);
      if (valid.length !== (result.tempFiles || []).length) this.toast('已排除不支持、空白或超过20MB的文件');
    }, fail: error => { if (!/cancel/i.test(error.errMsg || '')) this.toast('选择文件失败，请重试'); } });
  },
  updateFile(key, changes) {
    this.setData({ files: this.data.files.map(f => (f.clientKey || f.id) === key ? Object.assign({}, f, changes) : f) }); this.refreshQuote();
  },
  async uploadFiles(files) {
    const epoch = this._uploadEpoch || 0;
    const mode = service.getMode();
    for (const original of files) {
      if (epoch !== (this._uploadEpoch || 0) || service.getMode() !== mode || !remoteMode(mode)) return;
      const key = original.clientKey || original.id;
      if (!this.data.files.some(f => (f.clientKey || f.id) === key)) continue;
      this.updateFile(key, { uploadStatus: 'uploading', uploadProgress: 0, uploadError: '' });
      try {
        const uploaded = await service.uploadFile(original, progress => {
          if (epoch === (this._uploadEpoch || 0) && service.getMode() === mode && remoteMode(mode)) this.updateFile(key, { uploadProgress: Math.min(100, Math.max(0, Number(progress) || 0)) });
        });
        if (epoch !== (this._uploadEpoch || 0) || service.getMode() !== mode || !remoteMode(mode)) return;
        if (!uploaded.uploadId || !uploaded.uploaded) throw new Error('后台未确认上传，请重试');
        const current = this.data.files.find(f => (f.clientKey || f.id) === key);
        if (!current) continue;
        this.updateFile(key, Object.assign({}, uploaded, { copies: current.copies, duplex: current.duplex, tempPath: current.tempPath, clientKey: key, uploadStatus: 'uploaded', uploadProgress: 100, uploadError: '' }));
      } catch (e) {
        if (epoch !== (this._uploadEpoch || 0) || service.getMode() !== mode || !remoteMode(mode)) return;
        this.updateFile(key, { uploaded: false, uploadId: null, pages: null, uploadStatus: 'failed', uploadError: e.message || '上传失败，请重试' });
      }
    }
  },
  async retryUpload(e) {
    if (this.data.busy || this.data.uploading) return;
    if (!remoteMode(service.getMode())) return this.toast('演示模式仅保留本机文件，未上传');
    const file = this.data.files.find(f => f.id === e.currentTarget.dataset.id);
    if (file && !file.sample) await this.uploadFiles([file]);
  },
  addSample() {
    if (service.getMode() === 'connected') return this.toast('业务订单请上传实际文件');
    if (!this.data.address) return this.toast('请先填写寝室地址');
    if (this.data.files.length >= 20) return this.toast('每单最多20个文件');
    this.setData({ files: this.data.files.concat([{id:'sample-' + Date.now(),name:'课程讲义（演示样例）.pdf',pages:3,copies:1,duplex:true,sample:true,sizeLabel:'演示文件'}]) }); this.refreshQuote();
  },
  removeFile(e) { this.setData({ files: this.data.files.filter(f => f.id !== e.currentTarget.dataset.id) }); this.refreshQuote(); },
  changeFile(e) {
    const {id, field} = e.currentTarget.dataset;
    const files = this.data.files.map(f => { if (f.id !== id || (field === 'pages' && !f.sample)) return f; const value = Number(e.detail.value); return Object.assign({}, f, { [field]: field === 'duplex' ? Boolean(e.detail.value) : Math.min(field === 'pages' ? 10000 : 999, Math.max(1, Math.floor(value || 1))) }); });
    this.setData({ files }); this.refreshQuote();
  },
  refreshQuote() {
    const uploading = this.data.files.some(f => ['queued', 'uploading'].includes(f.uploadStatus));
    this.setData({ uploading });
    if (this.data.service === 'parcel') return this.setData({ quoteView: '待核价', quoteHint: this.data.mode === 'connected' ? '快递取件拍照后由审核员或老板核价，付款后配送' : '快递按件数、体积核价，确认后再付款' });
    if (this.data.service === 'food') { const q = pricing.quoteErrand(this.data.urgent); return this.setData({ quoteView: '¥' + pricing.formatMoney(typeof q === 'number' ? q : q.totalCents), quoteHint: this.data.mode === 'connected' ? (this.data.urgent ? '加急代取3元，下单后付款' : '普通代取2元，下单后付款') : (this.data.urgent ? '加急代取，演示运费3元' : '普通代取，演示运费2元') }); }
    if (!this.data.files.length) return this.setData({ quoteView: '请选择打印文件', quoteHint: '支持PDF、Word和图片，每个文件不超过20MB' });
    if (uploading) return this.setData({ quoteView: '正在上传文件', quoteHint: '后台核实文件和页数后再计算报价，请等待上传完成' });
    if (service.getMode && remoteMode(service.getMode()) && this.data.files.some(f => !f.sample && (!f.uploadId || f.uploadStatus === 'failed'))) return this.setData({ quoteView: '有文件未上传', quoteHint: '请重试失败文件或移除后再下单，未上传文件不会作为订单附件' });
    const estimateFiles=this.data.files.map(f=>Object.assign({},f,{pages:f.pages||f.estimatedPages||null}));
    const pending = estimateFiles.some(f => !f.pages);
    const quote = pending ? null : pricing.quotePrint(estimateFiles);
    this.setData({ quoteView: pending ? '待WPS核页报价' : (this.data.mode==='connected'?'预计 ¥':'¥') + pricing.formatMoney(quote.totalCents), quoteHint: pending ? (remoteMode(this.data.mode) ? '预计页数仅供参考；Word、加密或异常文件待WPS核页，最终以WPS打印预览为准' : '演示文件未上传，PDF与Office待店家核页') : quote.sheets + '张纸 · ' + quote.singleSheets + '张单面 / ' + quote.doubleSheets + '张双面 · ' + quote.tier.label + (quote.savedCents ? ' · 已省¥' + pricing.formatMoney(quote.savedCents) : '') + ' · 仅打印费，配送费待确认' });
  },
  showHelp() { if (this.data.mode === 'connected') return wx.showModal({ title: '校园服务说明', content: '订单会发送到业务后台。当前使用本设备访客身份，尚未接入微信登录与在线收款。支持PDF、Word和图片打印，不会自动合页。预计价格仅供参考，最终以WPS核验页数与配送费计算；请在详情直接付款，未开通支付时不会扣款。快递取件后由有权限的审核员或老板核价。', showCancel: false }); wx.showModal({ title: '校园服务说明', content: '体验登录、下单与付款不产生真实交易。' + (this.data.mode === 'local' ? '本地联调会把实际文件上传到当前电脑的演示后台，PDF自动核页，Office、加密或异常文件待店家核页；图片由后台核实。' : '演示模式文件仅保留本机，未上传；PDF和Office待核页，图片按1页演示。') + '样例文件仅用于体验报价。打印满20张、50张按实际纸张计价，最终价格请在订单详情确认。', showCancel: false }); },
  toast(title) { wx.showToast({ title, icon: 'none' }); },
  async submitOrder() {
    if (this.data.busy) return;
    if (!service.isLoggedIn()) return wx.navigateTo({ url: '/pages/login/login' });
    if (!this.data.address) return this.toast('请先填写完整寝室地址');
    if (this.data.service === 'print' && service.getMode && service.getMode() === 'connected' && this.data.files.some(f => f.sample)) return this.toast('业务订单请上传实际文件，不能提交演示样例');
    if (this.data.service === 'print' && !this.data.files.length) return this.toast('请至少选择一个打印文件');
    if (this.data.service === 'print' && this.data.files.some(f => ['queued', 'uploading', 'failed'].includes(f.uploadStatus))) return this.toast('请等待上传完成，失败文件请重试或移除');
    if (this.data.service === 'print' && service.getMode && remoteMode(service.getMode()) && this.data.files.some(f => !f.sample && !f.uploadId)) return this.toast('请先把实际文件上传到当前后台');
    if (this.data.service !== 'print' && (!this.data.pickup.trim() || !this.data.code.trim())) return this.toast('请填写取件地点和取件信息');
    this.setData({ busy: true });
    try {
      const files = this.data.files.map(f => { const {tempPath, ...metadata} = f; return metadata; });
      const order = await service.createOrder({ service: this.data.service, address: this.data.address, files, urgent: this.data.service === 'food' && this.data.urgent, pickup: this.data.pickup.trim(), code: this.data.code.trim(), note: this.data.note.trim() });
      this.setData({ files: [], pickup: '', code: '', note: '', urgent: false });
      this.refreshQuote();
      wx.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(order.id), fail: () => this.toast('订单已创建，请到订单页查看') });
    } catch (e) { this.toast(e.message || '暂时无法创建订单'); } finally { this.setData({ busy: false }); }
  }
});
