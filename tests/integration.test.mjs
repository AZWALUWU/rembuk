import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { setTimeout as delay } from 'node:timers/promises'

const wrangler = 'node_modules/wrangler/bin/wrangler.js'
if (!existsSync('dist/index.html')) {
  mkdirSync('dist', { recursive: true })
  writeFileSync('dist/index.html', '<!doctype html><title>Rembuk</title>')
}
const persist = mkdtempSync(join(tmpdir(), 'rembuk-test-'))
const port = 8900 + Math.floor(Math.random() * 400)
const child = spawn(process.execPath, [wrangler, 'dev', '--ip', '127.0.0.1', '--port', String(port), '--persist-to', persist], { stdio: 'ignore' })
const base = `http://127.0.0.1:${port}`
const post = body => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

function openBoard(id) {
  const ws = new WebSocket(`ws://127.0.0.1:${port}/api/boards/${id}/ws`)
  const seen = []
  const waiters = []
  const queued = []
  let connected = false
  ws.addEventListener('open', () => {
    connected = true
    for (const data of queued.splice(0)) ws.send(data)
  })
  ws.addEventListener('error', () => {})
  ws.addEventListener('message', event => {
    const message = JSON.parse(String(event.data))
    for (let i = waiters.length - 1; i >= 0; i--) {
      if (waiters[i].pred(message)) {
        const waiter = waiters.splice(i, 1)[0]
        clearTimeout(waiter.timer)
        waiter.resolve(message)
      }
    }
    seen.push(message)
  })
  // fresh (default) only matches messages that arrive after the call; history also scans earlier ones.
  const waitFor = (pred, label, { history = false } = {}) => {
    if (history) {
      const hit = seen.find(pred)
      if (hit) return Promise.resolve(hit)
    }
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`Timed out waiting for ${label}; saw: ${seen.map(m => m.type).join(', ')}`)), 8000)
      waiters.push({ pred, resolve, timer })
    })
  }
  const send = message => {
    const data = typeof message === 'string' ? message : JSON.stringify(message)
    if (connected) ws.send(data)
    else queued.push(data)
  }
  return { waitFor, send, close: () => { try { ws.close() } catch { /* already closed */ } } }
}

try {
  let ready = false
  for (let i = 0; i < 80; i++) {
    try { const r = await fetch(`${base}/api/health`); ready = r.ok; if (ready) break } catch { await delay(500) }
  }
  assert.ok(ready, 'Worker dev server starts')

  // Board creation
  assert.equal((await fetch(`${base}/api/boards`, post({ title: '  ' }))).status, 400)
  let res = await fetch(`${base}/api/boards`, post({ title: 'Sprint 14 retro' }))
  assert.equal(res.status, 201, await res.clone().text())
  const board = await res.json()
  assert.match(board.id, /^[a-z0-9]{8}$/)
  assert.equal(board.title, 'Sprint 14 retro')
  assert.equal(board.adminToken.length, 32)

  res = await fetch(`${base}/api/boards/${board.id}`)
  assert.equal(res.status, 200)
  let state = (await res.json()).state
  assert.equal(state.title, 'Sprint 14 retro')
  assert.deepEqual(state.columns.map(c => c.id), ['went-well', 'to-improve', 'actions'])
  assert.deepEqual(state.cards, [])
  assert.equal((await fetch(`${base}/api/boards/zzzzzzzz`)).status, 404, 'unknown board')
  assert.equal((await fetch(`${base}/api/boards/nope`)).status, 404, 'malformed board id')
  assert.equal((await fetch(`${base}/api/boards/${board.id}/ws`)).status, 426, 'plain GET on the socket route is refused')

  const alice = openBoard(board.id)
  const bob = openBoard(board.id)
  const carol = openBoard(board.id)
  const expectAfter = (socket, send, pred, label) => {
    const waiter = socket.waitFor(pred, label)
    send()
    return waiter
  }
  const act = (socket, action) => socket.send({ type: 'action', action })

  // Alice joins as facilitator (valid admin token).
  res = await expectAfter(alice, () => alice.send({ type: 'join', memberId: 'alice-0001', name: 'Alice', adminToken: board.adminToken }), m => m.type === 'joined', 'alice joined')
  assert.deepEqual(res, { type: 'joined', admin: true })
  res = await alice.waitFor(m => m.type === 'state', 'alice state', { history: true })
  assert.equal(res.state.id, board.id)
  assert.deepEqual((await alice.waitFor(m => m.type === 'presence', 'alice presence', { history: true })).members, [{ memberId: 'alice-0001', name: 'Alice' }])

  // Bob joins with a wrong admin token: treated as an ordinary member.
  res = await expectAfter(bob, () => bob.send({ type: 'join', memberId: 'bob-00001', name: '  Bob  ', adminToken: 'wrong-token-wrong-token-wrong-token' }), m => m.type === 'joined', 'bob joined')
  assert.deepEqual(res, { type: 'joined', admin: false })
  res = await bob.waitFor(m => m.type === 'presence' && m.members.length === 2, 'two members present', { history: true })
  assert.deepEqual(res.members.map(m => m.name).sort(), ['Alice', 'Bob'])

  // Messages before joining and malformed messages are rejected without touching state.
  res = await expectAfter(carol, () => act(carol, { type: 'add', columnId: 'went-well', text: 'Sneaky' }), m => m.type === 'error', 'unjoined error')
  assert.match(res.message, /join/i)
  res = await expectAfter(carol, () => carol.send('not json at all'), m => m.type === 'error', 'bad json error')
  assert.match(res.message, /JSON/i)
  res = await expectAfter(carol, () => carol.send({ type: 'join', memberId: 'carol-0001', name: '' }), m => m.type === 'error', 'nameless join error')
  assert.match(res.message, /name/i)
  assert.equal((await fetch(`${base}/api/boards/${board.id}`).then(r => r.json())).state.cards.length, 0)
  res = await expectAfter(carol, () => carol.send({ type: 'join', memberId: 'carol-0001', name: 'Carol' }), m => m.type === 'joined', 'carol joined')
  assert.deepEqual(res, { type: 'joined', admin: false })
  res = await carol.waitFor(m => m.type === 'presence' && m.members.length === 3, 'three members present', { history: true })
  assert.deepEqual(res.members.map(m => m.name).sort(), ['Alice', 'Bob', 'Carol'])

  // Add: broadcast to everyone, with trimmed text.
  res = await expectAfter(alice, () => act(alice, { type: 'add', columnId: 'went-well', text: '  Deploys   were boring  ' }), m => m.type === 'state' && m.state.cards.length === 1, 'first card on alice')
  const first = res.state.cards[0]
  assert.equal(first.text, 'Deploys were boring')
  assert.equal(first.authorName, 'Alice')
  assert.equal(first.columnId, 'went-well')
  assert.match(first.id, /^[0-9a-f-]{36}$/)
  res = await bob.waitFor(m => m.type === 'state' && m.state.cards.length === 1, 'first card on bob', { history: true })
  assert.equal(res.state.cards[0].id, first.id)
  res = await carol.waitFor(m => m.type === 'state' && m.state.cards.length === 1, 'first card on carol', { history: true })
  assert.equal(res.state.cards[0].id, first.id)

  res = await expectAfter(alice, () => act(alice, { type: 'add', columnId: 'actions', text: 'Add a smoke test to CI' }), m => m.type === 'state' && m.state.cards.length === 2, 'second card')
  const second = res.state.cards[1]

  // Validation errors only go back to the sender.
  res = await expectAfter(alice, () => act(alice, { type: 'add', columnId: 'nope', text: 'Hello' }), m => m.type === 'error', 'bad column')
  assert.match(res.message, /column/i)
  res = await expectAfter(alice, () => act(alice, { type: 'add', columnId: 'actions', text: 'z'.repeat(281) }), m => m.type === 'error', 'too long')
  assert.match(res.message, /280/)
  res = await expectAfter(alice, () => act(alice, { type: 'add', columnId: 'actions', text: '   ' }), m => m.type === 'error', 'empty text')
  assert.ok(res.message.length > 0)
  res = await expectAfter(alice, () => act(alice, { type: 'explode' }), m => m.type === 'error', 'unknown action')
  assert.match(res.message, /unknown/i)
  res = await expectAfter(alice, () => alice.send({ type: 'hello' }), m => m.type === 'error', 'unknown message')
  assert.match(res.message, /unknown/i)

  // Votes toggle per member and broadcast to every socket.
  res = await expectAfter(bob, () => act(bob, { type: 'vote', cardId: first.id }), m => m.type === 'state' && m.state.cards[0].votes.length === 1, 'bob vote')
  assert.deepEqual(res.state.cards[0].votes, ['bob-00001'])
  res = await expectAfter(alice, () => act(alice, { type: 'vote', cardId: first.id }), m => m.type === 'state' && m.state.cards[0].votes.length === 2, 'alice vote')
  assert.deepEqual(res.state.cards[0].votes, ['bob-00001', 'alice-0001'])
  res = await expectAfter(bob, () => act(bob, { type: 'vote', cardId: first.id }), m => m.type === 'state' && m.state.cards[0].votes.join() === 'alice-0001', 'bob unvote')
  assert.deepEqual(res.state.cards[0].votes, ['alice-0001'])
  res = await expectAfter(bob, () => act(bob, { type: 'vote', cardId: 'no-such-card' }), m => m.type === 'error', 'vote missing card')
  assert.match(res.message, /deleted/i)

  // Ownership: members edit/delete only their own cards; the author can edit theirs.
  res = await expectAfter(bob, () => act(bob, { type: 'edit', cardId: first.id, text: 'Bob was here' }), m => m.type === 'error', 'edit other’s card')
  assert.match(res.message, /own/i)
  res = await expectAfter(bob, () => act(bob, { type: 'delete', cardId: first.id }), m => m.type === 'error', 'delete other’s card')
  assert.match(res.message, /own/i)
  res = await expectAfter(alice, () => act(alice, { type: 'edit', cardId: first.id, text: 'Deploys were calm' }), m => m.type === 'state' && m.state.cards[0].text === 'Deploys were calm', 'own edit')
  assert.ok(res.state.cards[0].editedAt > 0)
  assert.equal(res.state.cards[0].createdAt, first.createdAt)
  res = await bob.waitFor(m => m.type === 'state' && m.state.cards[0]?.text === 'Deploys were calm', 'edit reaches bob', { history: true })
  assert.ok(res.state.cards[0].editedAt > 0)

  // Lock: only the facilitator toggles it; every card action is refused while locked.
  res = await expectAfter(bob, () => act(bob, { type: 'setLocked', locked: true }), m => m.type === 'error', 'non-admin lock')
  assert.match(res.message, /facilitator/i)
  res = await expectAfter(bob, () => alice.send({ type: 'action', action: { type: 'setLocked', locked: true } }), m => m.type === 'state' && m.state.locked === true, 'locked broadcast')
  assert.equal(res.state.locked, true)
  res = await expectAfter(bob, () => act(bob, { type: 'add', columnId: 'actions', text: 'Too late' }), m => m.type === 'error', 'locked add')
  assert.equal(res.message, 'The board is locked. Ask the facilitator to unlock it.')
  res = await expectAfter(bob, () => act(bob, { type: 'vote', cardId: second.id }), m => m.type === 'error', 'locked vote')
  assert.equal(res.message, 'The board is locked. Ask the facilitator to unlock it.')
  res = await expectAfter(alice, () => act(alice, { type: 'delete', cardId: second.id }), m => m.type === 'error', 'locked delete by admin')
  assert.match(res.message, /locked/i)
  res = await expectAfter(bob, () => act(bob, { type: 'edit', cardId: first.id, text: 'Nope' }), m => m.type === 'error', 'locked edit')
  assert.match(res.message, /locked/i)

  // Unlock, then exercise member delete-own and admin delete-anyone on live sockets.
  res = await expectAfter(bob, () => act(alice, { type: 'setLocked', locked: false }), m => m.type === 'state' && m.state.locked === false, 'unlocked broadcast')
  assert.equal(res.state.locked, false)
  res = await expectAfter(bob, () => act(bob, { type: 'add', columnId: 'actions', text: 'Smoke test on every PR' }), m => m.type === 'state' && m.state.cards.length === 3, 'bob adds a card')
  const bobCard = res.state.cards.find(c => c.authorId === 'bob-00001')
  assert.equal(bobCard.text, 'Smoke test on every PR')
  assert.equal(bobCard.authorName, 'Bob')
  res = await expectAfter(alice, () => act(bob, { type: 'delete', cardId: bobCard.id }), m => m.type === 'state' && m.state.cards.length === 2 && !m.state.locked, 'bob deletes own card')
  assert.equal(res.state.cards.some(c => c.id === bobCard.id), false)
  assert.ok(res.state.cards.some(c => c.id === second.id), 'other cards stay')
  res = await expectAfter(bob, () => act(bob, { type: 'add', columnId: 'to-improve', text: 'Standups ran long' }), m => m.type === 'state' && m.state.cards.length === 3, 'bob adds another card')
  const bobCard2 = res.state.cards.find(c => c.authorId === 'bob-00001')
  res = await expectAfter(bob, () => act(alice, { type: 'delete', cardId: bobCard2.id }), m => m.type === 'state' && m.state.cards.length === 2, 'admin deletes someone else’s card')
  assert.equal(res.state.cards.some(c => c.id === bobCard2.id), false)

  // Presence drops when a socket leaves.
  const presenceWithoutBob = alice.waitFor(m => m.type === 'presence' && m.members.length === 2 && !m.members.some(x => x.memberId === 'bob-00001'), 'presence after bob leaves')
  bob.close()
  res = await presenceWithoutBob
  assert.deepEqual(res.members.map(m => m.name).sort(), ['Alice', 'Carol'])

  // Durable state survives the disconnect and is readable over plain HTTP.
  res = await fetch(`${base}/api/boards/${board.id}`)
  state = (await res.json()).state
  assert.equal(state.locked, false)
  assert.deepEqual(state.cards.map(c => c.text), ['Deploys were calm', 'Add a smoke test to CI'])
  assert.deepEqual(state.cards[0].votes, ['alice-0001'])

  // Another member still cannot rewrite Alice's card after the reconnect window.
  res = await expectAfter(carol, () => act(carol, { type: 'edit', cardId: first.id, text: 'Carol rewrites history' }), m => m.type === 'error', 'carol cannot edit alice’s card')
  assert.match(res.message, /own/i)

  // SPA shell is served for board links.
  res = await fetch(`${base}/r/${board.id}`)
  assert.equal(res.status, 200)
  assert.match(await res.text(), /Rembuk/)
  assert.equal((await fetch(`${base}/api/unknown`)).status, 404)

  console.log('Rembuk API + WebSocket integration checks passed')
} catch (error) {
  console.error(error)
  process.exitCode = 1
} finally {
  child.kill()
  await delay(300)
  try { rmSync(persist, { recursive: true, force: true }) } catch { /* Windows may keep the sqlite file open briefly */ }
}
