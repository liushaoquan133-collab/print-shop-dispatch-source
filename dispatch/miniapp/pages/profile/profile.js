
const api = require('../../utils/api.js');
const orderView = require('../../utils/order-view.js');
const app = getApp();

Page({
  data: {
    user: {},
    stats: {},
    withdrawals: [],
    apiBase: '',
    wsOn: false,
    advancedOpen: false,
    walletOpen: false,
    walletLoading: false,
    withdrawSubmitting: false,
    withdrawAmount: '',
    withdrawNote: '',
    withdrawError: '',
  },

  toggleAdvanced() {
    this.setData({ advancedOpen: !this.data.advancedOpen });
  },

  onShow() {
    if (!app.isLoggedIn()) { wx.reLaunch({ url: '/pages/login/login' }); return; }
    const savedUser = wx.getStorageSync('dsp_rider_user') || {};
    this.setData({
      user: savedUser,
      apiBase: app.getApiBase(),
    });
    if (!savedUser.username && app.globalData.user && app.globalData.user.username) {
      this.setData({ 'user.username': app.globalData.user.username });
      wx.setStorageSync('dsp_rider_user', { ...savedUser, username: app.globalData.user.username });
    }
    api.connectWs();
    if (!this._subscribed) {
      this._subscribed = true;
      api.on('ws:status', on => this.setData({ wsOn: on }));
      api.on('order:updated', () => this.loadWalletData(false));
      api.on('finance:updated', event => this.refreshFinanceEvent(event));
      api.on('withdrawal:reviewed', event => this.refreshFinanceEvent(event));
    }
    this.loadWalletData(false);
  },

  refreshFinanceEvent(event) {
    const user = app.globalData.user || {};
    if (!event || !event.riderId || event.riderId === user.id) this.loadWalletData(false);
  },

  formatWithdrawal(record) {
    const status = record.status || 'APPROVED';
    const statusMap = {
      PENDING: { text: '待审核', className: 'pending' },
      APPROVED: { text: '已通过', className: 'approved' },
      REJECTED: { text: '不通过', className: 'rejected' },
    };
    const display = statusMap[status] || statusMap.APPROVED;
    return {
      ...record,
      statusText: display.text,
      statusClass: display.className,
      createdAtText: orderView.formatDateTime(record.createdAt),
      reviewedAtText: orderView.formatDateTime(record.reviewedAt),
      noteText: record.note || '无备注',
    };
  },

  async loadWalletData(showLoading) {
    if (showLoading) this.setData({ walletLoading: true, withdrawError: '' });
    try {
      const results = await Promise.all([
        api.get('/api/rider/stats'),
        api.get('/api/rider/withdrawals'),
        api.get('/api/my-orders'),
      ]);
      const stats = results[0].stats || {};
      stats.todayEarn = orderView.dailyDeliveredAmount(results[2].orders || []);
      this.setData({
        stats,
        withdrawals: (results[1].records || []).map(record => this.formatWithdrawal(record)),
      });
    } catch (e) {
      if (showLoading) this.setData({ withdrawError: e.message || '加载失败' });
    }
    if (showLoading) this.setData({ walletLoading: false });
  },

  openWallet() {
    this.setData({ walletOpen: true, withdrawError: '' });
    this.loadWalletData(true);
  },

  closeWallet() {
    if (this.data.withdrawSubmitting) return;
    this.setData({ walletOpen: false, withdrawError: '' });
  },

  noop() {},

  onWithdrawAmount(e) { this.setData({ withdrawAmount: e.detail.value }); },
  onWithdrawNote(e) { this.setData({ withdrawNote: e.detail.value }); },

  async submitWithdrawal() {
    const amount = Number(this.data.withdrawAmount);
    if (!Number.isFinite(amount) || amount < 30) {
      this.setData({ withdrawError: '每次最低提现金额为 30 元' });
      return;
    }
    if (amount > Number(this.data.stats.availableBalance || 0)) {
      this.setData({ withdrawError: '可提现余额不足，当前可申请 ¥' + (this.data.stats.availableBalance || 0) });
      return;
    }

    this.setData({ withdrawSubmitting: true, withdrawError: '' });
    try {
      await api.post('/api/rider/withdrawals', {
        amount,
        note: this.data.withdrawNote.trim(),
      });
      this.setData({ withdrawAmount: '', withdrawNote: '' });
      await this.loadWalletData(false);
      wx.showToast({ title: '提现申请已提交', icon: 'success' });
    } catch (e) {
      this.setData({ withdrawError: e.message || '提交失败' });
    }
    this.setData({ withdrawSubmitting: false });
  },

  onBase(e) { this.setData({ apiBase: e.detail.value }); },

  // 一键恢复云端默认地址（清除本地保存的旧地址）
  resetBase() {
    const def = require('../../config.js').apiBase;
    wx.removeStorageSync('dsp_api_base');
    app.globalData.apiBase = def;
    this.setData({ apiBase: def });
    api.connectWs();
    wx.showToast({ title: '已恢复默认云端地址', icon: 'none' });
    setTimeout(() => this.loadWalletData(false), 500);
  },

  saveBase() {
    let base = this.data.apiBase.trim().replace(/\/+$/, '');
    if (!/^https?:\/\//.test(base)) { wx.showToast({ title: '地址要以 http:// 开头', icon: 'none' }); return; }
    app.globalData.apiBase = base;
    wx.setStorageSync('dsp_api_base', base);
    api.connectWs();
    wx.showToast({ title: '已保存，正在重连…', icon: 'none' });
    setTimeout(() => this.onShow(), 500);
  },

  doLogout() {
    wx.showModal({
      title: '退出登录',
      content: '确定要退出吗？',
      success: res => {
        if (res.confirm) {
          app.logout();
          wx.reLaunch({ url: '/pages/login/login' });
        }
      },
    });
  },
});
