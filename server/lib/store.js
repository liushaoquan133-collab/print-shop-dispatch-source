'use strict';

/**
 * 极简 JSON 文件持久化：零依赖、原子写入（先写临时文件再改名）。
 * 数据文件损坏或不存在时回退为空数据，不阻塞使用。
 */

var fs = require('fs');
var path = require('path');

function Store(file) {
  this.file = file;
  this.data = { buildings: [], orders: [], plans: [] };
  this.isNew = false;
  this.load();
}

Store.prototype.load = function () {
  var raw;
  try {
    raw = fs.readFileSync(this.file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') {
      console.error('[store] 读取数据失败，使用空数据：' + err.message);
    }
    this.isNew = true;
    this.data = { buildings: [], orders: [], plans: [] };
    return;
  }
  try {
    var parsed = JSON.parse(raw);
    this.data = {
      buildings: Array.isArray(parsed.buildings) ? parsed.buildings : [],
      orders: Array.isArray(parsed.orders) ? parsed.orders : [],
      plans: Array.isArray(parsed.plans) ? parsed.plans : []
    };
  } catch (err) {
    console.error('[store] 数据文件损坏，使用空数据：' + err.message);
    this.isNew = true;
    this.data = { buildings: [], orders: [], plans: [] };
  }
};

Store.prototype.save = function () {
  var dir = path.dirname(this.file);
  fs.mkdirSync(dir, { recursive: true });
  var tmp = this.file + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(this.data, null, 2), 'utf8');
  fs.renameSync(tmp, this.file);
};

module.exports = { Store: Store };
