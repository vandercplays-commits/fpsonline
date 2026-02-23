export class NetClient {
  constructor(url) {
    this.url = url;
    this.ws = null;
    this.id = null;
    this.handlers = new Map();
    this.connected = false;
  }

  on(type, fn) { this.handlers.set(type, fn); }

  connect() {
    return new Promise((resolve, reject) => {
      this.ws = new WebSocket(this.url);
      this.ws.onopen = () => { this.connected = true; resolve(); };
      this.ws.onerror = (e) => reject(e);

      this.ws.onmessage = (ev) => {
        let msg;
        try { msg = JSON.parse(ev.data); } catch { return; }
        if (msg.t === "hello") this.id = msg.id;

        const fn = this.handlers.get(msg.t);
        if (fn) fn(msg);
      };

      this.ws.onclose = () => { this.connected = false; };
    });
  }

  send(obj) {
    if (!this.ws || this.ws.readyState !== WebSocket.OPEN) return;
    this.ws.send(JSON.stringify(obj));
  }
}