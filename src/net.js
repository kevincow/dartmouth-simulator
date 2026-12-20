// Thin WebSocket client with auto-reconnect. Without a server the game keeps running in solo mode.

function defaultUrl() {
  const env = import.meta.env.VITE_SERVER_URL;
  if (env) return env;
  const proto = location.protocol === 'https:' ? 'wss' : 'ws';
  return `${proto}://${location.host}/ws`;
}

export class Net {
  constructor(url = defaultUrl()) {
    this.url = url;
    this.handlers = new Map();
    this.connected = false;
    this.id = null;
    this._retry = 1000;
    this._hello = null;
  }

  on(type, fn) {
    if (!this.handlers.has(type)) this.handlers.set(type, []);
    this.handlers.get(type).push(fn);
  }

  _emit(type, msg) {
    for (const fn of this.handlers.get(type) || []) fn(msg);
  }

  connect(hello) {
    this._hello = hello;
    let ws;
    try { ws = new WebSocket(this.url); } catch { this._scheduleReconnect(); return; }
    this.ws = ws;
    ws.onopen = () => {
      this.connected = true;
      this._retry = 1000;
      this.send({ t: 'hello', ...this._hello });
      this._emit('status', { connected: true });
    };
    ws.onmessage = (ev) => {
      let msg;
      try { msg = JSON.parse(ev.data); } catch { return; }
      if (msg.t === 'welcome') this.id = msg.id;
      this._emit(msg.t, msg);
    };
    ws.onclose = () => {
      const was = this.connected;
      this.connected = false;
      this.id = null;
      if (was) this._emit('status', { connected: false });
      this._scheduleReconnect();
    };
    ws.onerror = () => {};
  }

  _scheduleReconnect() {
    clearTimeout(this._timer);
    this._timer = setTimeout(() => this.connect(this._hello), this._retry);
    this._retry = Math.min(15000, this._retry * 1.7);
  }

  send(obj) {
    if (this.connected && this.ws.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(obj));
  }
}
