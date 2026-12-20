const service = require('../../utils/service');
Page({
  data: { busy: false, error: '', mode: 'connected', modeLabel: '业务联调' },
  onShow() { const mode=service.getMode(); this.setData({ mode, modeLabel: {connected:'业务联调',local:'本地联调',demo:'演示模式'}[mode] || '未知模式' }); },
  async login() { if (this.data.busy) return; this.setData({ busy: true, error: '' }); try { if(service.getMode()==='connected') await service.loginConnected(); else await service.loginDemo(); wx.showToast({title:service.getMode()==='connected'?'设备身份已就绪':'体验登录成功',icon:'success'}); this.back(); } catch (e) { this.setData({error:e.message || '暂时无法进入，请重试'}); } finally { this.setData({busy:false}); } },
  back() { if (getCurrentPages().length > 1) wx.navigateBack(); else wx.switchTab({ url: '/pages/home/home' }); }
});
