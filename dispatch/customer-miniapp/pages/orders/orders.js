const service = require('../../utils/service');
const { orderView } = require('../../utils/view-model');

Page({
  data: { loggedIn: false, loading: false, error: '', orders: [], visibleOrders: [], filter: 'all', mode: 'demo', filters: [{ key: 'all', label: '全部' }, { key: 'active', label: '进行中' }, { key: 'confirm', label: '待确认' }, { key: 'done', label: '已完成' }] },
  onLoad() { this._seq = 0; },
  onShow() {
    this._visible = true;
    const mode = service.getMode();
    const loggedIn = service.isLoggedIn();
    this.setData({ mode, loggedIn, orders: [], visibleOrders: [], error: '' });
    this.reload();
    this.stopPoll();
    if ((mode === 'local' || mode === 'connected') && loggedIn) this._timer = setInterval(() => this.reload(true), 3000);
  },
  onHide() { this._visible = false; this._seq++; this._activeFetch = 0; this.stopPoll(); },
  onUnload() { this._visible = false; this._seq++; this._activeFetch = 0; this.stopPoll(); },
  stopPoll() { if (this._timer) clearInterval(this._timer); this._timer = null; },
  onPullDownRefresh() { this.reload().finally(() => wx.stopPullDownRefresh()); },
  async reload(silent) {
    if (!this.data.loggedIn || !this._visible || this._activeFetch) return;
    const seq = ++this._seq;
    this._activeFetch = seq;
    if (!silent) this.setData({ loading: true });
    try {
      const result = await service.listOrders();
      if (!this._visible || seq !== this._seq) return;
      const orders = result.map(order => orderView(order, this.data.mode));
      this.setData({ orders, error: '' });
      this.applyFilter();
    } catch (err) {
      if (this._visible && seq === this._seq) this.setData({ error: err.message || '订单加载失败，请重试' });
    } finally {
      if (this._activeFetch === seq) this._activeFetch = 0;
      if (this._visible && seq === this._seq) this.setData({ loading: false });
    }
  },
  chooseFilter(e) { this.setData({ filter: e.currentTarget.dataset.key }); this.applyFilter(); },
  applyFilter() {
    const { orders, filter } = this.data;
    const visibleOrders = orders.filter(order => {
      const status = order.workflowStatus || order.status;
      if (filter === 'confirm') return status === 'DELIVERED' && !order.confirmed && order.service !== 'food';
      if (filter === 'done') return order.confirmed || status === 'RECEIVED';
      if (filter === 'active') return !order.confirmed && !['DELIVERED', 'RECEIVED', 'CANCELLED'].includes(status);
      return true;
    });
    this.setData({ visibleOrders });
  },
  openOrder(e) { wx.navigateTo({ url: '/pages/detail/detail?id=' + encodeURIComponent(e.currentTarget.dataset.id) }); },
  login() { wx.switchTab({ url: '/pages/profile/profile' }); },
  retry() { this.reload(); }
});
