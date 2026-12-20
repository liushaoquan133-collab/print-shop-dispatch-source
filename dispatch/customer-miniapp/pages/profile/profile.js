const service = require('../../utils/service');
const config = require('../../config');
const LABELS = { connected: '业务联调', local: '本地联调', demo: '演示模式' };
Page({
  data: { loggedIn: false, name: '一起把小事办好', address: null, modeName: 'connected', modeLabel: '业务联调', domain: '' },
  onShow() { const modeName = service.getMode(); const loggedIn = service.isLoggedIn(); const profile = service.getProfile(); this.setData({modeName, loggedIn, name: loggedIn && profile ? profile.name : '一起把小事办好', address: service.getAddress(), modeLabel: LABELS[modeName] || '未知模式', domain: modeName === 'connected' ? service.getConnectedBase() : config.productionBase }); },
  login() { wx.navigateTo({url:'/pages/login/login'}); },
  editAddress() { wx.navigateTo({url:'/pages/address/address'}); },
  orders() { wx.switchTab({url:'/pages/orders/orders'}); },
  logout() { const connected = service.getMode() === 'connected'; wx.showModal({title:connected?'暂时退出设备身份':'退出体验身份',content:connected?'设备访问凭证仍保留在本机，再次开始使用可回到原订单。请勿清除小程序数据；当前未接入微信登录，清除数据后无法找回访客订单。':'退出后可重新体验登录，订单和地址按当前模式保存在本机。',success:r=>{if(r.confirm){service.logout();this.onShow();}}}); },
  mode() { wx.showActionSheet({itemList:['演示模式（本机模拟）','本地联调（演示后台）','业务联调（真实派单服务）'],success: result => { const next = ['demo','local','connected'][result.tapIndex]; if(!next || next === service.getMode()) return; const content = next === 'connected' ? '连接真实派单接口，订单会发送给该业务服务。当前尚未接入微信登录和在线收款，使用设备访客身份。三种模式的订单来源分开。' : next === 'local' ? '连接127.0.0.1:8920演示服务，只用于电脑模拟器的沙箱联调，不发送到真实派单系统。' : '演示订单保存在本机，可模拟老板和骑手步骤，不产生真实配送或扣款。'; wx.showModal({title:'切换到'+LABELS[next],content,confirmText:'切换模式',success:r=>{if(r.confirm){try{service.setMode(next);this.onShow();wx.showToast({title:'模式已切换',icon:'success'});}catch(e){wx.showToast({title:e.message||'切换失败',icon:'none'});}}}}); } }); },
  help() { const connected = service.getMode() === 'connected'; wx.showModal({title:'关于校园服务',content:connected?'下单与文件会发送至业务后台，由老板审核处理、骑手配送。设备访问凭证用于查询自己的订单，不是微信实名登录；在线收款尚未接入，付款状态以后台核实结果为准。常用地址与设备凭证保存在本机，清除小程序数据后无法恢复原访客订单。':'演示模式只在本机模拟；本地联调连接电脑的独立演示后台。此两种模式均不产生真实配送或扣款。本地联调可上传原件，PDF及图片自动核页，Office需人工核页。',showCancel:false}); }
});
