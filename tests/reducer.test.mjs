import assert from 'node:assert/strict'
import { applyAction } from '../shared/reducer.ts'
import { COLUMN_TEMPLATES, MAX_CARD_CHARS, createBoardState } from '../shared/protocol.ts'

const alice = { memberId: 'alice-0001', name: 'Alice', admin: false }
const bob = { memberId: 'bob-00001', name: 'Bob', admin: true }
const base = createBoardState('abcd1234', '  Sprint 14   retro  ', 1000)
assert.equal(base.title, 'Sprint 14 retro')
assert.deepEqual(base.columns.map(c => c.id), ['went-well', 'to-improve', 'actions'])
assert.deepEqual(base.columns.map(c => c.title), COLUMN_TEMPLATES.map(c => c.title))
assert.equal(base.locked, false)
assert.equal(createBoardState('abcd1234', '   ').title, 'Untitled retro')

const add = (state, actor, columnId, text, now = 2000) => applyAction(state, actor, { type: 'add', columnId, text }, now)

// Add: trims and collapses whitespace, leaves the old state untouched.
let res = add(base, alice, 'went-well', '  Deploys   were boring  ')
assert.equal(res.ok, true)
const card = res.state.cards[0]
assert.equal(card.text, 'Deploys were boring')
assert.equal(card.authorId, 'alice-0001')
assert.equal(card.authorName, 'Alice')
assert.deepEqual(card.votes, [])
assert.equal(card.createdAt, 2000)
assert.equal(card.editedAt, null)
assert.equal(res.state.updatedAt, 2000)
assert.equal(base.cards.length, 0, 'reducer does not mutate the input state')
assert.notEqual(res.state, base)

// Add validation
assert.equal(add(base, alice, 'nope', 'Hello').ok, false)
assert.equal(add(base, alice, 'went-well', '   ').ok, false)
assert.equal(add(base, alice, 'went-well', 'x'.repeat(MAX_CARD_CHARS)).ok, true)
assert.equal(add(base, alice, 'went-well', 'x'.repeat(MAX_CARD_CHARS + 1)).ok, false)
assert.equal(add(base, alice, 'went-well', 42).ok, false)
assert.match(add(base, alice, 'nope', 'Hello').error, /column/i)

const one = res.state

// Edit: only the author can edit, and editedAt is stamped.
res = applyAction(one, alice, { type: 'edit', cardId: card.id, text: 'Deploys were calm' }, 3000)
assert.equal(res.ok, true)
assert.equal(res.state.cards[0].text, 'Deploys were calm')
assert.equal(res.state.cards[0].editedAt, 3000)
assert.equal(res.state.cards[0].createdAt, 2000)
assert.equal(one.cards[0].text, 'Deploys were boring')
assert.equal(applyAction(one, bob, { type: 'edit', cardId: card.id, text: 'Hijacked' }).ok, false, 'even an admin cannot rewrite someone else’s words')
assert.equal(applyAction(one, alice, { type: 'edit', cardId: 'missing', text: 'Hi' }).ok, false)
assert.equal(applyAction(one, alice, { type: 'edit', cardId: card.id, text: '' }).ok, false)
assert.equal(applyAction(one, alice, { type: 'edit', cardId: card.id, text: 'y'.repeat(MAX_CARD_CHARS + 1) }).ok, false)

// Votes toggle per member and never duplicate.
res = applyAction(one, alice, { type: 'vote', cardId: card.id })
assert.deepEqual(res.state.cards[0].votes, ['alice-0001'])
res = applyAction(res.state, bob, { type: 'vote', cardId: card.id })
assert.deepEqual(res.state.cards[0].votes, ['alice-0001', 'bob-00001'])
res = applyAction(res.state, alice, { type: 'vote', cardId: card.id })
assert.deepEqual(res.state.cards[0].votes, ['bob-00001'])
assert.equal(applyAction(one, alice, { type: 'vote', cardId: 'missing' }).ok, false)

// Delete: own card or any card as admin.
assert.equal(applyAction(one, alice, { type: 'delete', cardId: card.id }).state.cards.length, 0)
res = applyAction(one, bob, { type: 'delete', cardId: card.id })
assert.equal(res.ok, true)
assert.equal(res.state.cards.length, 0)
assert.equal(applyAction(one, bob, { type: 'delete', cardId: 'missing' }).ok, false)

// Lock: only admin toggles it; while locked every card action is refused.
assert.equal(applyAction(one, alice, { type: 'setLocked', locked: true }).ok, false)
const locked = applyAction(one, bob, { type: 'setLocked', locked: true }, 4000).state
assert.equal(locked.locked, true)
assert.equal(locked.updatedAt, 4000)
for (const action of [
  { type: 'add', columnId: 'actions', text: 'Try again' },
  { type: 'edit', cardId: card.id, text: 'Try again' },
  { type: 'delete', cardId: card.id },
  { type: 'vote', cardId: card.id },
]) {
  const blocked = applyAction(locked, bob, action)
  assert.equal(blocked.ok, false, `${action.type} must be refused while locked`)
  assert.match(blocked.error, /locked/i)
}
assert.equal(applyAction(locked, bob, { type: 'setLocked', locked: true }).state, locked, 'locking twice is a no-op')
const unlocked = applyAction(locked, bob, { type: 'setLocked', locked: false }).state
assert.equal(unlocked.locked, false)
assert.equal(add(unlocked, alice, 'actions', 'Back to work').ok, true)

// Unknown action types fail closed.
assert.equal(applyAction(one, bob, { type: 'dropDatabase' }).ok, false)

console.log('Rembuk reducer checks passed')
