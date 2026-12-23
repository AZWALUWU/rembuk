import { applyAction } from '../shared/reducer'
import {
  BOARD_TTL_DAYS, MAX_NAME_CHARS, createBoardState,
  type Action, type Actor, type Attachment, type BoardState, type ClientMessage, type Member, type ServerMessage,
} from '../shared/protocol'

const DAY_MS = 86_400_000
const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')

async function sha256Hex(value: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))
  return hex(new Uint8Array(digest))
}

function sameString(a: string, b: string): boolean {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i)
  return diff === 0
}

const jsonResponse = (data: unknown, status = 200) => new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json' } })

export class BoardRoom {
  ctx: any
  env: unknown
  private closing = new WeakSet<object>()

  constructor(ctx: any, env: unknown) {
    this.ctx = ctx
    this.env = env
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (request.method === 'POST' && url.pathname.endsWith('/init')) return this.init(await request.json().catch(() => null))
    if (request.method === 'GET' && url.pathname.endsWith('/ws')) return this.openSocket(request)
    if (request.method === 'GET') {
      const state = await this.loadState()
      return state ? jsonResponse({ state }) : jsonResponse({ error: 'Board not found or expired.' }, 404)
    }
    return jsonResponse({ error: 'Not found.' }, 404)
  }

  async alarm(): Promise<void> {
    await this.ctx.storage.deleteAll()
  }

  private async init(body: any): Promise<Response> {
    const existing = await this.ctx.storage.get('state')
    if (existing) return jsonResponse({ error: 'Board id already in use.' }, 409)
    if (!body || typeof body.id !== 'string' || typeof body.title !== 'string' || typeof body.adminHash !== 'string') {
      return jsonResponse({ error: 'Bad request.' }, 400)
    }
    const state = createBoardState(body.id, body.title)
    await this.ctx.storage.put('state', state)
    await this.ctx.storage.put('adminHash', body.adminHash)
    await this.ctx.storage.setAlarm(Date.now() + BOARD_TTL_DAYS * DAY_MS)
    return jsonResponse({ ok: true }, 201)
  }

  private async loadState(): Promise<BoardState | null> {
    return (await this.ctx.storage.get('state')) ?? null
  }

  private async openSocket(request: Request): Promise<Response> {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return jsonResponse({ error: 'Expected a WebSocket upgrade.' }, 426)
    const state = await this.loadState()
    if (!state) return jsonResponse({ error: 'Board not found or expired.' }, 404)
    const [client, server] = Object.values(new WebSocketPair()) as WebSocket[]
    this.ctx.acceptWebSocket(server)
    return new Response(null, { status: 101, webSocket: client } as any)
  }

  private sockets(): any[] {
    return this.ctx.getWebSockets()
  }

  private broadcast(message: ServerMessage): void {
    const data = JSON.stringify(message)
    for (const socket of this.sockets()) {
      try { socket.send(data) } catch { /* socket already closing */ }
    }
  }

  private send(socket: any, message: ServerMessage): void {
    try { socket.send(JSON.stringify(message)) } catch { /* socket already closing */ }
  }

  private async broadcastPresence(): Promise<void> {
    const members = new Map<string, Member>()
    for (const socket of this.sockets()) {
      if (this.closing.has(socket)) continue
      const attachment = socket.deserializeAttachment() as Attachment | null
      if (attachment?.memberId && !members.has(attachment.memberId)) {
        members.set(attachment.memberId, { memberId: attachment.memberId, name: attachment.name })
      }
    }
    this.broadcast({ type: 'presence', members: [...members.values()] })
  }

  async webSocketMessage(ws: any, raw: string | ArrayBuffer): Promise<void> {
    let message: ClientMessage
    try {
      message = JSON.parse(typeof raw === 'string' ? raw : new TextDecoder().decode(raw))
    } catch {
      return this.send(ws, { type: 'error', message: 'Messages must be JSON.' })
    }
    if (!message || typeof message !== 'object') return this.send(ws, { type: 'error', message: 'Unknown message.' })

    if (message.type === 'join') {
      const memberId = typeof message.memberId === 'string' && /^[a-z0-9-]{8,64}$/i.test(message.memberId) ? message.memberId : null
      const name = typeof message.name === 'string' ? message.name.trim().replace(/\s+/g, ' ').slice(0, MAX_NAME_CHARS) : ''
      if (!memberId || !name) return this.send(ws, { type: 'error', message: 'Tell us your name to join (up to 40 characters).' })
      let admin = false
      if (typeof message.adminToken === 'string' && message.adminToken.length >= 16) {
        const stored = await this.ctx.storage.get('adminHash')
        if (typeof stored === 'string') admin = sameString(stored, await sha256Hex(`rembuk:${message.adminToken}`))
      }
      const attachment: Attachment = { memberId, name, admin }
      ws.serializeAttachment(attachment)
      this.send(ws, { type: 'joined', admin })
      const state = await this.loadState()
      if (state) this.send(ws, { type: 'state', state })
      await this.broadcastPresence()
      return
    }

    if (message.type === 'action') {
      const attachment = ws.deserializeAttachment() as Attachment | null
      if (!attachment?.memberId) return this.send(ws, { type: 'error', message: 'Join the board before adding anything.' })
      const action = message.action as Action
      if (!action || typeof action !== 'object' || typeof action.type !== 'string') return this.send(ws, { type: 'error', message: 'Unknown action.' })
      const state = await this.loadState()
      if (!state) return this.send(ws, { type: 'error', message: 'This board has expired.' })
      const actor: Actor = { memberId: attachment.memberId, name: attachment.name, admin: attachment.admin }
      const result = applyAction(state, actor, action)
      if (!result.ok) return this.send(ws, { type: 'error', message: result.error })
      if (result.state !== state) {
        await this.ctx.storage.put('state', result.state)
        this.broadcast({ type: 'state', state: result.state })
      }
      return
    }

    this.send(ws, { type: 'error', message: 'Unknown message.' })
  }

  async webSocketClose(ws: any, code: number, reason: string): Promise<void> {
    this.closing.add(ws)
    try { ws.close(code === 1006 ? 1000 : code, reason || 'closed') } catch { /* already closed */ }
    await this.broadcastPresence()
  }

  async webSocketError(_ws: any, _error: unknown): Promise<void> {
    await this.broadcastPresence()
  }
}
