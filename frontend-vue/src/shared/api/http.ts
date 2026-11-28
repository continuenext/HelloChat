export const AUTH_STORAGE_KEY = 'hellochat_auth_v1'
const API_BASE = '/api/v1'

export interface AuthSession {
  accessToken: string
  refreshToken: string
  expiresAt: number
}

export interface ApiEnvelope<T> {
  code: number
  message?: string
  data: T
  traceId?: string
}

export class AuthError extends Error {
  status = 401
  constructor(message = '登录已过期，请重新登录') {
    super(message)
    this.name = 'AuthError'
  }
}

export class HttpError extends Error {
  status?: number
  code?: number
  constructor(message: string, status?: number, code?: number) {
    super(message)
    this.name = 'HttpError'
    this.status = status
    this.code = code
  }
}

let session: AuthSession | null = loadSession()
let refreshPromise: Promise<AuthSession> | null = null

function loadSession(): AuthSession | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw) as Partial<AuthSession>
    if (!parsed.accessToken || !parsed.refreshToken) return null
    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: Number(parsed.expiresAt || 0)
    }
  } catch {
    return null
  }
}

function persist() {
  try {
    if (session) localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(session))
    else localStorage.removeItem(AUTH_STORAGE_KEY)
  } catch {
    // storage 不可用时只保留内存态
  }
}

export function setSessionTokens(data: {
  accessToken: string
  refreshToken: string
  expiresIn: number
}): AuthSession {
  session = {
    accessToken: data.accessToken,
    refreshToken: data.refreshToken,
    expiresAt: Date.now() + (Number(data.expiresIn) || 900) * 1000
  }
  persist()
  return session
}

export function clearSession() {
  session = null
  persist()
}

export function getSession(): AuthSession | null {
  return session
}

export function hasSession(): boolean {
  return Boolean(session)
}

export function syncSessionFromStorage(): boolean {
  session = loadSession()
  return Boolean(session)
}

async function rawRequest(path: string, options: RequestInit) {
  const response = await fetch(API_BASE + path, options)
  let json: ApiEnvelope<unknown> | null = null
  try {
    json = (await response.json()) as ApiEnvelope<unknown>
  } catch {
    // 204 / 空响应
  }
  return { response, json }
}

async function refreshSession(): Promise<AuthSession> {
  if (!session) throw new AuthError()
  if (!refreshPromise) {
    refreshPromise = (async () => {
      const { response, json } = await rawRequest('/auth/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ refreshToken: session?.refreshToken })
      })
      if (!response.ok || !json || json.code !== 0 || !json.data) {
        clearSession()
        throw new AuthError()
      }
      const data = json.data as { accessToken: string; refreshToken: string; expiresIn: number }
      return setSessionTokens(data)
    })().finally(() => {
      refreshPromise = null
    })
  }
  return refreshPromise
}

export async function ensureToken(): Promise<string> {
  if (!session) throw new AuthError()
  if (!session.expiresAt || Date.now() > session.expiresAt - 60_000) {
    await refreshSession()
  }
  return session.accessToken
}

export interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown
  auth?: boolean
  retry?: boolean
}

export async function request<T>(path: string, options: RequestOptions = {}): Promise<T> {
  const auth = options.auth !== false
  const retry = options.retry !== false
  const headers = new Headers(options.headers || {})
  if (auth) headers.set('Authorization', `Bearer ${await ensureToken()}`)

  const isForm = options.body instanceof FormData
  if (options.body !== undefined && !isForm) headers.set('Content-Type', 'application/json')

  let result
  try {
    result = await rawRequest(path, {
      method: options.method || 'GET',
      headers,
      body: options.body === undefined
        ? undefined
        : (isForm ? options.body as FormData : JSON.stringify(options.body)),
      signal: options.signal
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new HttpError('网络异常，请检查连接')
  }

  if (result.response.status === 401 && auth && retry) {
    await refreshSession()
    return request<T>(path, { ...options, retry: false })
  }

  const json = result.json as ApiEnvelope<T> | null
  if (!result.response.ok || (json && json.code !== 0)) {
    if (result.response.status === 401) clearSession()
    throw new HttpError(
      json?.message || `请求失败 HTTP ${result.response.status}`,
      result.response.status,
      json?.code
    )
  }
  return (json ? json.data : null) as T
}

export interface StreamEvent {
  event: string
  data: unknown
}

export async function streamRequest(
  path: string,
  body: unknown,
  onEvent: (event: string, data: unknown) => void,
  options: { signal?: AbortSignal; auth?: boolean; retry?: boolean } = {}
): Promise<void> {
  const auth = options.auth !== false
  const headers = new Headers({
    'Content-Type': 'application/json',
    Accept: 'text/event-stream'
  })
  if (auth) headers.set('Authorization', `Bearer ${await ensureToken()}`)

  let response: Response
  try {
    response = await fetch(API_BASE + path, {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: options.signal
    })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') throw error
    throw new HttpError('网络异常，请检查连接')
  }

  if (response.status === 401 && auth && options.retry !== false) {
    await refreshSession()
    return streamRequest(path, body, onEvent, { ...options, retry: false })
  }
  if (!response.ok) {
    let payload: ApiEnvelope<unknown> | null = null
    try {
      payload = (await response.json()) as ApiEnvelope<unknown>
    } catch {
      // ignore
    }
    throw new HttpError(
      payload?.message || `请求失败 HTTP ${response.status}`,
      response.status,
      payload?.code
    )
  }
  if (!response.body) throw new HttpError('当前浏览器不支持流式响应')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const dispatch = (block: string) => {
    let event = 'message'
    const dataLines: string[] = []
    block.split(/\r?\n/).forEach((line) => {
      if (line.startsWith('event:')) event = line.slice(6).trim()
      else if (line.startsWith('data:')) dataLines.push(line.slice(5).trimStart())
    })
    if (!dataLines.length) return
    const raw = dataLines.join('\n')
    let payload: unknown = raw
    try {
      payload = JSON.parse(raw)
    } catch {
      // plain text event
    }
    onEvent(event, payload)
  }

  while (true) {
    const { value, done } = await reader.read()
    buffer += decoder.decode(value || new Uint8Array(), { stream: !done })
    buffer = buffer.replace(/\r\n/g, '\n')
    let boundary = buffer.indexOf('\n\n')
    while (boundary >= 0) {
      const block = buffer.slice(0, boundary)
      buffer = buffer.slice(boundary + 2)
      if (block.trim()) dispatch(block)
      boundary = buffer.indexOf('\n\n')
    }
    if (done) break
  }
  if (buffer.trim()) dispatch(buffer)
}

export function deviceInfo() {
  let deviceId = ''
  try {
    deviceId = localStorage.getItem('hellochat_device_id') || ''
    if (!deviceId) {
      deviceId = (window.crypto?.randomUUID?.() || `dev_${Date.now().toString(36)}`)
        .replace(/-/g, '')
      localStorage.setItem('hellochat_device_id', deviceId)
    }
  } catch {
    deviceId = 'dev_anonymous'
  }
  const ua = navigator.userAgent || ''
  const browser = /Edg\//.test(ua) ? 'Edge'
    : /Chrome\//.test(ua) ? 'Chrome'
      : /Firefox\//.test(ua) ? 'Firefox'
        : /Safari/.test(ua) ? 'Safari' : '浏览器'
  const platform = /Android/.test(ua) ? 'Android'
    : /iPhone|iPad|iPod/.test(ua) ? 'iOS'
      : /Windows/.test(ua) ? 'Windows'
        : /Mac OS/.test(ua) ? 'macOS'
          : /Linux/.test(ua) ? 'Linux' : 'Web'
  return { deviceId, deviceName: `${browser} · ${platform}` }
}

export async function loginRequest(account: string, password: string) {
  const data = await request<{ accessToken: string; refreshToken: string; expiresIn: number }>(
    '/auth/login',
    { method: 'POST', auth: false, body: { account, password, ...deviceInfo() } }
  )
  return setSessionTokens(data)
}

export async function registerRequest(username: string, password: string, nickname: string) {
  const data = await request<{ accessToken: string; refreshToken: string; expiresIn: number }>(
    '/auth/register',
    { method: 'POST', auth: false, body: { username, password, nickname, ...deviceInfo() } }
  )
  return setSessionTokens(data)
}

export async function logoutRequest() {
  try {
    if (session) {
      await request('/auth/logout', {
        method: 'POST',
        body: { refreshToken: session.refreshToken },
        retry: false
      })
    }
  } catch {
    // 本地退出优先
  } finally {
    clearSession()
  }
}

export function isAuthError(error: unknown): boolean {
  return error instanceof AuthError || (error instanceof HttpError && error.status === 401)
}
