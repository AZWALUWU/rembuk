import { Hono } from 'hono'
import { BoardRoom } from './board-room'
import { BOARD_ID_PATTERN, MAX_TITLE_CHARS } from '../shared/protocol'

export { BoardRoom }

type Bindings = { BOARD: DurableObjectNamespace }
const app = new Hono<{ Bindings: Bindings }>()
const alphabet = 'abcdefghijklmnopqrstuvwxyz0123456789'

const randomToken = (length: number) => {
  const bytes = crypto.getRandomValues(new Uint8Array(length))
  return [...bytes].map(b => alphabet[b % alphabet.length]).join('')
}
const hex = (bytes: Uint8Array) => [...bytes].map(b => b.toString(16).padStart(2, '0')).join('')
const sha256Hex = async (value: string) => hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value))))

app.get('/api/health', c => c.json({ ok: true }))

app.post('/api/boards', async c => {
  const body = await c.req.json().catch(() => null) as { title?: unknown } | null
  const title = typeof body?.title === 'string' ? body.title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE_CHARS) : ''
  if (!title) return c.json({ error: 'Give the retro a title (up to 80 characters).' }, 400)
  const adminToken = randomToken(32)
  const adminHash = await sha256Hex(`rembuk:${adminToken}`)
  for (let attempt = 0; attempt < 5; attempt++) {
    const id = randomToken(8)
    const stub = c.env.BOARD.get(c.env.BOARD.idFromName(id))
    const res = await stub.fetch('https://board/init', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ id, title, adminHash }),
    })
    if (res.status === 409) continue
    if (!res.ok) return c.json({ error: 'Could not create the board. Please try again.' }, 500)
    return c.json({ id, title, adminToken }, 201)
  }
  return c.json({ error: 'Could not allocate a board id. Please try again.' }, 503)
})

app.get('/api/boards/:id', async c => {
  const id = c.req.param('id')
  if (!BOARD_ID_PATTERN.test(id)) return c.json({ error: 'Board not found or expired.' }, 404)
  const stub = c.env.BOARD.get(c.env.BOARD.idFromName(id))
  return stub.fetch(c.req.raw)
})

app.get('/api/boards/:id/ws', async c => {
  const id = c.req.param('id')
  if (!BOARD_ID_PATTERN.test(id)) return c.json({ error: 'Board not found or expired.' }, 404)
  const stub = c.env.BOARD.get(c.env.BOARD.idFromName(id))
  return stub.fetch(c.req.raw)
})

app.notFound(c => c.json({ error: 'Not found.' }, 404))
app.onError((error, c) => {
  console.error(error)
  return c.json({ error: 'Request failed. Please try again.' }, 500)
})

export default app
