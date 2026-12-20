
const api = require('../../utils/api.js');
const orderView = require('../../utils/order-view.js');
const app = getApp();

Page({
  data: { orders: [], grabbingIds: {}, wsOn: null },

  onShow() {
    if (!app.isLoggedIn()) { wx.reLaunch({ url: '/pages/login/login' }); return; }
    api.connectWs();
    this.loadOrders();
    if (!this._subscribed) {
      this._subscribed = true;
      api.on('order:new', () => this.loadOrders());
      api.on('order:grabbed', () => this.loadOrders());
      api.on('order:updated', () => this.loadOrders());
      api.on('ws:status', on => this.setData({ wsOn: on }));
    }
    // 15 秒轮询兜底：即使 WebSocket 断线，新单也能刷新出来
    if (!this._timer) {
      this._timer = setInterval(() => this.loadOrders(), 15000);
    }
  },
  onHide() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  },
  onUnload() {
    if (this._timer) { clearInterval(this._timer); this._timer = null; }
  },

  async loadOrders() {
    try {
      const r = await api.get('/api/hall');
      const orders = (r.orders || []).map(orderView.prepareHallOrder);
      this.setData({ orders });
      wx.stopPullDownRefresh();
    } catch (e) {
      wx.showToast({ title: e.message || '加载失败', icon: 'none' });
      wx.stopPullDownRefresh();
    }
  },

  onPullDownRefresh() { this.loadOrders(); },

  async grab(e) {
    const id = e.currentTarget.dataset.id;
    if (this.data.grabbingIds[id]) return;
    this.setData({ ['grabbingIds.' + id]: true });
    try {
      await api.post('/api/orders/' + id + '/grab');
      wx.showToast({ title: '🎉 抢单成功！', icon: 'none' });
      this.loadOrders();
      setTimeout(() => wx.switchTab({ url: '/pages/my-orders/my-orders' }), 800);
    } catch (err) {
      wx.showToast({ title: err.message || '抢单失败', icon: 'none' });
      this.loadOrders();
    }
    this.setData({ ['grabbingIds.' + id]: false });
  },
});
