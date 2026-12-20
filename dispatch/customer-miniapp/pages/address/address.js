const service = require('../../utils/service');
const AREAS = ['大一', '大二'];
const BUILDINGS = { '大一': ['A栋','B栋'], '大二': ['B栋','C栋','D栋'] };
Page({
  data: { areas: AREAS, buildings: [], area: '', building: '', room: '', name: '', phone: '', areaIndex: 0, buildingIndex: 0, error: '', saving: false },
  onLoad() { const address = service.getAddress(); if (address) this.setData(Object.assign({}, address, { areas: AREAS, buildings: BUILDINGS[address.area] || [], areaIndex: Math.max(0, AREAS.indexOf(address.area)), buildingIndex: Math.max(0, (BUILDINGS[address.area] || []).indexOf(address.building)) })); },
  chooseArea(e) { const areaIndex = Number(e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index : e.detail.value); if (!Number.isInteger(areaIndex) || !AREAS[areaIndex]) return; const area = AREAS[areaIndex]; this.setData({ areaIndex, area, buildings: BUILDINGS[area], building: '', buildingIndex: 0, error: '' }); },
  chooseBuilding(e) { const buildingIndex = Number(e.currentTarget && e.currentTarget.dataset ? e.currentTarget.dataset.index : e.detail.value); if (!Number.isInteger(buildingIndex) || !this.data.buildings[buildingIndex]) return; this.setData({ buildingIndex, building: this.data.buildings[buildingIndex], error: '' }); },
  inputField(e) { this.setData({ [e.currentTarget.dataset.field]: e.detail.value, error: '' }); },
  save() {
    if (this.data.saving) return;
    const address = { area: this.data.area, building: this.data.building, room: this.data.room.trim(), name: this.data.name.trim(), phone: this.data.phone.trim() };
    if (!address.area || !address.building || !address.room || !address.name || !address.phone) return this.setData({ error: '请选择区域、楼栋，并填写寝室号、姓名和手机号。' });
    if (!/^1[3-9]\d{9}$/.test(address.phone)) return this.setData({ error: '请填写正确的11位手机号。' });
    this.setData({ saving: true });
    try { service.saveAddress(address); wx.showToast({ title: '地址已保存', icon: 'success' }); if (getCurrentPages().length > 1) wx.navigateBack(); else wx.switchTab({ url: '/pages/home/home' }); }
    catch (e) { this.setData({ error: e.message || '保存失败，请重试' }); }
    finally { this.setData({ saving: false }); }
  }
});

