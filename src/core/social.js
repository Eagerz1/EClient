'use strict';
// Client for the EClient friends/chat server (server/social-server.js).
const { EventEmitter } = require('events');

const REQUESTS = new Set(['friend.add', 'friend.accept', 'friend.decline', 'friend.cancel', 'friend.remove', 'presence',
  'chat.dm', 'chat.create', 'chat.add', 'chat.rename', 'chat.leave', 'chat.send', 'chat.history']);

class SocialClient extends EventEmitter {
  /**
   * @param {object} o
   * @param {string} o.url  ws:// or wss:// address of the server
   * @param {(serverId:string)=>Promise<{mode:'msa'|'offline', name:string}>} o.identify  proves who we are
   */
  constructor({ url, identify, WebSocketImpl = globalThis.WebSocket, reconnect = true }) {
    super();
    this.url = url; this.identify = identify; this.WS = WebSocketImpl; this.reconnect = reconnect;
    this.ws = null; this.state = null; this.status = 'idle'; this.lastError = null;
    this.pending = new Map(); this.nextId = 1; this.retry = 0; this.timer = null; this.closed = false;
  }

  setStatus(status, error = null) { this.status = status; this.lastError = error; this.emit('status', { status, error }); }

  connect() {
    this.closed = false;
    clearTimeout(this.timer);
    if (!/^wss?:\/\//.test(this.url || '')) return this.setStatus('error', 'Set a friends server address in Settings.');
    this.setStatus('connecting');
    let ws;
    try { ws = new this.WS(this.url); } catch (e) { return this.fail(e.message); }
    this.ws = ws;
    ws.onmessage = (ev) => this.onMessage(ev.data);
    ws.onclose = () => this.onClose(ws);
    ws.onerror = () => {};
  }

  async onMessage(raw) {
    let msg;
    try { msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString()); } catch { return; }
    switch (msg.t) {
      case 'challenge':
        try { this.ws.send(JSON.stringify({ t: 'auth', ...(await this.identify(msg.serverId)) })); }
        catch (e) { this.reconnectBlocked = true; this.fail(e.message); this.ws.close(); }
        break;
      case 'auth-failed': this.reconnectBlocked = true; this.setStatus('error', msg.message); break;
      case 'ready': this.retry = 0; this.reconnectBlocked = false; this.state = msg.state; this.setStatus('online'); this.emit('state', this.state); break;
      case 'state': this.state = msg.state; this.emit('state', this.state); break;
      case 'message': this.emit('message', { chatId: msg.chatId, msg: msg.msg }); break;
      case 'reply': {
        const p = this.pending.get(msg.reqId);
        if (!p) break;
        this.pending.delete(msg.reqId);
        if (msg.ok) p.resolve(msg.result); else p.reject(new Error(msg.error));
        break;
      }
      default: break;
    }
  }

  fail(message) { this.setStatus('error', message); }

  onClose(ws) {
    if (ws !== this.ws) return;
    for (const p of this.pending.values()) p.reject(new Error('Disconnected from the friends server.'));
    this.pending.clear();
    this.ws = null;
    if (this.closed) return this.setStatus('idle');
    if (this.status !== 'error') this.setStatus('offline', "Can't reach the friends server.");
    if (this.reconnect && !this.reconnectBlocked) {
      const delay = Math.min(30000, 1000 * 2 ** this.retry++);
      this.timer = setTimeout(() => this.connect(), delay);
    }
  }

  request(t, data = {}) {
    if (!REQUESTS.has(t)) return Promise.reject(new Error('Unknown request.'));
    if (!this.ws || this.status !== 'online') return Promise.reject(new Error('Not connected to the friends server.'));
    const reqId = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(reqId, { resolve, reject });
      this.ws.send(JSON.stringify({ t, reqId, data }));
    });
  }

  close() { this.closed = true; clearTimeout(this.timer); if (this.ws) this.ws.close(); }
}

module.exports = { SocialClient, REQUESTS };
