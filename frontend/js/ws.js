/* HelloChat WebSocket 客户端：心跳 + 指数退避重连 + 状态回调 */
(() => {
  'use strict';

  class WSClient {
    constructor(options = {}) {
      this.onFrame = options.onFrame || (() => {});
      this.onStatus = options.onStatus || (() => {});
      this.onOpen = options.onOpen || (() => {});
      this.onAuthLost = options.onAuthLost || (() => {});
      this.status = 'offline';
      this.attempt = 0;
      this.closedByUser = false;
      this.ws = null;
      this.heartbeat = null;
      this.reconnectTimer = null;
    }

    connect() {
      if (this.closedByUser) return;
      if (!window.HCApi.hasSession()) {
        this.setStatus('offline');
        return;
      }
      this.setStatus('connecting');
      const proto = location.protocol === 'https:' ? 'wss' : 'ws';
      const token = window.HCApi.getToken();
      const url = proto + '://' + location.host + '/ws?token=' + encodeURIComponent(token);

      let ws;
      try {
        ws = new WebSocket(url);
      } catch (e) {
        this.scheduleReconnect();
        return;
      }
      this.ws = ws;

      ws.onopen = () => { /* 等待 CONNECTED 帧 */ };

      ws.onmessage = (event) => {
        let frame;
        try { frame = JSON.parse(event.data); } catch (e) { return; }
        if (frame.type === 'CONNECTED') {
          this.attempt = 0;
          this.setStatus('online');
          this.startHeartbeat();
          try { this.onOpen(); } catch (e) { /* ignore */ }
          return;
        }
        if (frame.type === 'PONG') return;
        try { this.onFrame(frame); } catch (e) { /* ignore */ }
      };

      ws.onclose = () => {
        this.stopHeartbeat();
        if (this.closedByUser) return;
        this.setStatus('offline');
        this.scheduleReconnect();
      };

      ws.onerror = () => {
        try { ws.close(); } catch (e) { /* ignore */ }
      };
    }

    scheduleReconnect() {
      if (this.closedByUser) return;
      clearTimeout(this.reconnectTimer);
      const delay = Math.min(10000, 1000 * Math.pow(2, Math.min(this.attempt, 4)));
      this.attempt += 1;
      this.reconnectTimer = setTimeout(async () => {
        try {
          await window.HCApi.ensureToken();
          this.connect();
        } catch (e) {
          if (window.HCApi.isAuthError(e)) {
            this.onAuthLost();
          } else {
            this.setStatus('offline');
            this.scheduleReconnect();
          }
        }
      }, delay);
    }

    startHeartbeat() {
      this.stopHeartbeat();
      this.heartbeat = setInterval(() => {
        if (this.ws && this.ws.readyState === WebSocket.OPEN) {
          this.ws.send(JSON.stringify({ type: 'PING' }));
        }
      }, 25000);
    }

    stopHeartbeat() {
      if (this.heartbeat) {
        clearInterval(this.heartbeat);
        this.heartbeat = null;
      }
    }

    send(frame) {
      if (this.ws && this.ws.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify(frame));
        return true;
      }
      return false;
    }

    isOnline() {
      return this.status === 'online';
    }

    reconnect() {
      this.closedByUser = false;
      this.attempt = 0;
      if (this.ws) {
        try { this.ws.close(); } catch (e) { /* ignore */ }
      }
      this.connect();
    }

    close() {
      this.closedByUser = true;
      clearTimeout(this.reconnectTimer);
      this.stopHeartbeat();
      try { if (this.ws) this.ws.close(); } catch (e) { /* ignore */ }
      this.ws = null;
      this.setStatus('offline');
    }

    setStatus(status) {
      if (this.status === status) return;
      this.status = status;
      try { this.onStatus(status); } catch (e) { /* ignore */ }
    }
  }

  window.HCWs = {
    create: (options) => new WSClient(options)
  };
})();
