// ws.js —— 零依赖 WebSocket 服务端（RFC6455，支持文本帧，用于实时推单）
'use strict';
const crypto = require('crypto');

class WsServer {
  constructor() { this.clients = new Set(); }

  // 处理 HTTP upgrade 请求；成功返回 true
  handleUpgrade(req, socket) {
    const key = req.headers['sec-websocket-key'];
    if (!key) { socket.destroy(); return false; }
    const accept = crypto.createHash('sha1')
      .update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11')
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
      'Upgrade: websocket\r\n' +
      'Connection: Upgrade\r\n' +
      'Sec-WebSocket-Accept: ' + accept + '\r\n\r\n'
    );
    const client = { socket, alive: true };
    this.clients.add(client);
    socket.on('data', buf => this._onData(client, buf));
    socket.on('error', () => this._drop(client));
    socket.on('close', () => this._drop(client));
    socket.on('end', () => this._drop(client));
    return true;
  }

  _drop(client) { this.clients.delete(client); try { client.socket.destroy(); } catch (e) {} }

  _onData(client, buf) {
    let offset = 0;
    while (offset + 2 <= buf.length) {
      const b0 = buf[offset], b1 = buf[offset + 1];
      const opcode = b0 & 0x0f;
      let len = b1 & 0x7f;
      let head = 2;
      if (len === 126) { len = buf.readUInt16BE(offset + 2); head = 4; }
      else if (len === 127) { len = Number(buf.readBigUInt64BE(offset + 2)); head = 10; }
      const masked = (b1 & 0x80) !== 0;
      let mask = null;
      if (masked) { mask = buf.slice(offset + head, offset + head + 4); head += 4; }
      const payloadStart = offset + head;
      if (payloadStart + len > buf.length) break; // 数据不完整，等下一块
      let payload = Buffer.from(buf.slice(payloadStart, payloadStart + len));
      if (masked) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i % 4];
      }
      if (opcode === 0x8) { // close 帧
        this._drop(client); return;
      } else if (opcode === 0x9) { // ping → pong
        this._sendFrame(client, 0xA, payload);
      } else if (opcode === 0x1 || opcode === 0x2) { // text/binary
        const text = payload.toString('utf8');
        try {
          const msg = JSON.parse(text);
          this.onMessage && this.onMessage(client, msg);
        } catch (e) { /* 忽略非 JSON 消息 */ }
      }
      offset = payloadStart + len;
    }
  }

  _sendFrame(client, opcode, payloadBuf) {
    if (!client.socket.writable) return;
    const len = payloadBuf.length;
    let header;
    if (len < 126) { header = Buffer.from([0x80 | opcode, len]); }
    else if (len < 65536) {
      header = Buffer.alloc(4); header[0] = 0x80 | opcode; header[1] = 126;
      header.writeUInt16BE(len, 2);
    } else {
      header = Buffer.alloc(10); header[0] = 0x80 | opcode; header[1] = 127;
      header.writeBigUInt64BE(BigInt(len), 2);
    }
    try { client.socket.write(Buffer.concat([header, payloadBuf])); } catch (e) {}
  }

  send(client, obj) {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    this._sendFrame(client, 0x1, payload);
  }

  // 广播给所有已连接客户端
  broadcast(obj) {
    const payload = Buffer.from(JSON.stringify(obj), 'utf8');
    for (const c of this.clients) this._sendFrame(c, 0x1, payload);
  }
}

module.exports = WsServer;
