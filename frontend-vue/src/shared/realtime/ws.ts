import { ensureToken, getSession } from '@/shared/api/http'

export type WsStatus = 'offline' | 'connecting' | 'online'
export type WsFrame = Record<string, unknown> & { type?: string }

interface Options {
  onFrame?: (frame: WsFrame) => void
  onStatus?: (status: WsStatus) => void
  onOpen?: () => void
  onAuthLost?: () => void
}

export class WSClient {
  private ws: WebSocket | null = null
  private attempt = 0
  private closedByUser = false
  private heartbeat: number | null = null
  private reconnectTimer: number | null = null
  private status: WsStatus = 'offline'

  constructor(private readonly options: Options = {}) {}

  connect() {
    if (this.closedByUser) return
    if (!getSession()) {
      this.setStatus('offline')
      return
    }
    this.setStatus('connecting')
    const proto = location.protocol === 'https:' ? 'wss' : 'ws'
    const token = getSession()?.accessToken || ''
    const url = `${proto}://${location.host}/ws?token=${encodeURIComponent(token)}`

    let socket: WebSocket
    try {
      socket = new WebSocket(url)
    } catch {
      this.scheduleReconnect()
      return
    }
    this.ws = socket

    socket.onmessage = (event) => {
      let frame: WsFrame
      try {
        frame = JSON.parse(String(event.data)) as WsFrame
      } catch {
        return
      }
      if (frame.type === 'CONNECTED') {
        this.attempt = 0
        this.setStatus('online')
        this.startHeartbeat()
        this.options.onOpen?.()
        return
      }
      if (frame.type === 'PONG') return
      this.options.onFrame?.(frame)
    }

    socket.onclose = () => {
      this.stopHeartbeat()
      if (this.closedByUser) return
      this.setStatus('offline')
      this.scheduleReconnect()
    }

    socket.onerror = () => {
      try {
        socket.close()
      } catch {
        // ignore
      }
    }
  }

  private scheduleReconnect() {
    if (this.closedByUser) return
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer)
    const delay = Math.min(10_000, 1000 * 2 ** Math.min(this.attempt, 4))
    this.attempt += 1
    this.reconnectTimer = window.setTimeout(async () => {
      try {
        await ensureToken()
        this.connect()
      } catch {
        this.options.onAuthLost?.()
      }
    }, delay)
  }

  private startHeartbeat() {
    this.stopHeartbeat()
    this.heartbeat = window.setInterval(() => {
      if (this.ws?.readyState === WebSocket.OPEN) {
        this.ws.send(JSON.stringify({ type: 'PING' }))
      }
    }, 25_000)
  }

  private stopHeartbeat() {
    if (this.heartbeat) {
      window.clearInterval(this.heartbeat)
      this.heartbeat = null
    }
  }

  send(frame: Record<string, unknown>) {
    if (this.ws?.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(frame))
      return true
    }
    return false
  }

  reconnect() {
    this.closedByUser = false
    this.attempt = 0
    try {
      this.ws?.close()
    } catch {
      // ignore
    }
    this.connect()
  }

  close() {
    this.closedByUser = true
    if (this.reconnectTimer) window.clearTimeout(this.reconnectTimer)
    this.stopHeartbeat()
    try {
      this.ws?.close()
    } catch {
      // ignore
    }
    this.ws = null
    this.setStatus('offline')
  }

  private setStatus(status: WsStatus) {
    if (this.status === status) return
    this.status = status
    this.options.onStatus?.(status)
  }
}
