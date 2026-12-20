'use strict';
const fs = require('fs');
const path = require('path');
const duty = require('./rider-duty');
const dataDir = process.env.DISPATCH_DATA_DIR || path.join(__dirname, '..', '..', 'data');
const file = path.join(dataDir, 'rider-duty.json');
let registry;
function load() {
  if (registry) return registry;
  try { registry = JSON.parse(fs.readFileSync(file, 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; registry = {}; }
  return registry;
}
function get(riderId) { return duty.view({ duty: load()[riderId] }); }
function apply(riderId, body) {
  const all = load();
  const rider = { duty: all[riderId] };
  const result = duty.update(rider, body.event, body.sessionId);
  if (result.ok) {
    all[riderId] = rider.duty;
    fs.mkdirSync(dataDir, { recursive: true });
    fs.writeFileSync(file + '.tmp', JSON.stringify(all), { mode: 0o600 });
    fs.renameSync(file + '.tmp', file);
  }
  return result;
}
module.exports = { get, apply };
