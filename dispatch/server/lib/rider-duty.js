'use strict';
const LEASE_MS = 60 * 1000;

function view(rider, now = Date.now()) {
  const duty = rider.duty;
  let dutyStatus = 'unknown';
  if (duty && duty.state === 'stopped') dutyStatus = 'stopped';
  if (duty && duty.state === 'started') {
    const age = now - Date.parse(duty.lastSeenAt);
    dutyStatus = Number.isFinite(age) && age >= -10000 && age <= LEASE_MS ? 'accepting' : 'offline';
  }
  return { dutyStatus, acceptingOrders: dutyStatus === 'accepting', dutyChangedAt: duty?.changedAt || null, dutyLastSeenAt: duty?.lastSeenAt || null };
}

function update(rider, event, sessionId, now = Date.now()) {
  if (!['start', 'heartbeat', 'stop'].includes(event) || typeof sessionId !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(sessionId)) return { ok: false, code: 400, error: '接单状态参数不正确' };
  const old = rider.duty;
  const before = view(rider, now).dutyStatus;
  if (event !== 'start' && (!old || old.sessionId !== sessionId)) return { ok: false, code: 409, error: '接单会话已变更，请重新开始接单' };
  if ((event === 'heartbeat' || event === 'start') && old?.sessionId === sessionId && old.state === 'stopped') return { ok: false, code: 409, error: '本次接单已停止，请重新开始接单' };
  const stamp = new Date(now).toISOString();
  const state = event === 'stop' ? 'stopped' : 'started';
  const changed = !old || old.sessionId !== sessionId || old.state !== state || before !== (state === 'stopped' ? 'stopped' : 'accepting');
  rider.duty = { state, sessionId, changedAt: changed ? stamp : old.changedAt, lastSeenAt: stamp };
  return { ok: true, changed, ...view(rider, now) };
}
module.exports = { LEASE_MS, view, update };
