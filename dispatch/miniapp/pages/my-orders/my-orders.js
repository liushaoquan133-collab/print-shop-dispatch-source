
const api = require('../../utils/api.js');
const orderView = require('../../utils/order-view.js');
const app = getApp();

Page({
  data: { tab: 'active', all: [], list: [] },

  onShow() {
    if (!app.isLoggedIn()) { wx.reLaunch({ url: '/pages/login/login' }); return; }
    this.load();
    if (!this._subscribed) {
      this._subscribed = true;
      api.on('order:updated', () => this.load());
    }
    if (!this._countdownTimer) {
      this._countdownTimer = setInterval(() => this.applyTab(), 1000);
    }
    if (!this._refreshTimer) {
      this._refreshTimer = setInterval(() => this.load(), 15000);
    }
  },

  onHide() {
    this.stopTimers();
  },

  onUnload() {
    this.stopTimers();
  },

  stopTimers() {
    if (this._countdownTimer) clearInterval(this._countdownTimer);
    if (this._refreshTimer) clearInterval(this._refreshTimer);
    this._countdownTimer = null;
    this._refreshTimer = null;
  },

  async load() {
    try {
      const r = await api.get('/api/my-orders');
      this.setData({ all: r.orders });
      this.applyTab();
      wx.stopPullDownRefresh();
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
      wx.stopPullDownRefresh();
    }
  },

  onPullDownRefresh() { this.load(); },

  setTab(e) { this.setData({ tab: e.currentTarget.dataset.tab }); this.applyTab(); },

  applyTab() {
    const { tab, all } = this.data;
    let list = all;
    if (tab === 'active') list = all.filter(o => o.status === 'ACCEPTED' || o.status === 'DELIVERING');
    if (tab === 'done') list = all.filter(o => o.status === 'DELIVERED' || o.status === 'CANCELLED');
    this.setData({ list: list.map(o => orderView.prepareMyOrder(o)) });
  },

  async doAction(e) {
    const { id, action } = e.currentTarget.dataset;
    if (action === 'deliver') {
      this.chooseDeliveryPhoto(id);
      return;
    }
    try {
      await api.post('/api/orders/' + id + '/' + action);
      wx.showToast({ title: action === 'delivering' ? '开始配送' : '已确认送达 🎉', icon: 'none' });
      this.load();
    } catch (err) {
      wx.showToast({ title: err.message || '操作失败', icon: 'none' });
      this.load();
    }
  },

  chooseDeliveryPhoto(id) {
    wx.chooseImage({
      count: 1,
      sizeType: ['compressed'],
      sourceType: ['camera', 'album'],
      success: res => {
        const filePath = res.tempFilePaths[0];
        wx.showLoading({ title: '正在上传照片', mask: true });
        wx.getFileSystemManager().readFile({
          filePath,
          encoding: 'base64',
          success: async file => {
            try {
              await api.post('/api/orders/' + id + '/deliver', { photo: 'data:image/jpeg;base64,' + file.data });
              wx.hideLoading();
              wx.showToast({ title: '照片已上传，送达成功 🎉', icon: 'none' });
              this.load();
            } catch (err) {
              wx.hideLoading();
              wx.showToast({ title: err.message || '上传失败', icon: 'none' });
            }
          },
          fail: () => {
            wx.hideLoading();
            wx.showToast({ title: '读取照片失败，请重试', icon: 'none' });
          },
        });
      },
    });
  },
});
