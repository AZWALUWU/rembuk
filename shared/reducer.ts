import { MAX_CARD_CHARS, type Action, type ActionResult, type Actor, type BoardState, type Card } from './protocol.ts'

const lockedError = 'The board is locked. Ask the facilitator to unlock it.'
const cleanText = (value: unknown) => (typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : '')

function validText(value: unknown): string | null {
  const text = cleanText(value)
  return text.length >= 1 && text.length <= MAX_CARD_CHARS ? text : null
}

export function applyAction(state: BoardState, actor: Actor, action: Action, now = Date.now()): ActionResult {
  switch (action.type) {
    case 'add': {
      if (state.locked) return { ok: false, error: lockedError }
      if (!state.columns.some(column => column.id === action.columnId)) return { ok: false, error: 'That column does not exist.' }
      const text = validText(action.text)
      if (!text) return { ok: false, error: `Cards need 1 to ${MAX_CARD_CHARS} characters.` }
      if (state.cards.length >= 500) return { ok: false, error: 'This board is full (500 cards). Start a new retro.' }
      const card: Card = {
        id: crypto.randomUUID(), columnId: action.columnId, text,
        authorId: actor.memberId, authorName: actor.name, createdAt: now, editedAt: null, votes: [],
      }
      return { ok: true, state: { ...state, cards: [...state.cards, card], updatedAt: now } }
    }
    case 'edit': {
      if (state.locked) return { ok: false, error: lockedError }
      const card = state.cards.find(c => c.id === action.cardId)
      if (!card) return { ok: false, error: 'That card was already deleted.' }
      if (card.authorId !== actor.memberId) return { ok: false, error: 'You can only edit your own cards.' }
      const text = validText(action.text)
      if (!text) return { ok: false, error: `Cards need 1 to ${MAX_CARD_CHARS} characters.` }
      return {
        ok: true,
        state: { ...state, cards: state.cards.map(c => c.id === card.id ? { ...c, text, editedAt: now } : c), updatedAt: now },
      }
    }
    case 'delete': {
      if (state.locked) return { ok: false, error: lockedError }
      const card = state.cards.find(c => c.id === action.cardId)
      if (!card) return { ok: false, error: 'That card was already deleted.' }
      if (!actor.admin && card.authorId !== actor.memberId) return { ok: false, error: 'You can only delete your own cards.' }
      return { ok: true, state: { ...state, cards: state.cards.filter(c => c.id !== card.id), updatedAt: now } }
    }
    case 'vote': {
      if (state.locked) return { ok: false, error: lockedError }
      const card = state.cards.find(c => c.id === action.cardId)
      if (!card) return { ok: false, error: 'That card was already deleted.' }
      const votes = card.votes.includes(actor.memberId)
        ? card.votes.filter(id => id !== actor.memberId)
        : [...card.votes, actor.memberId]
      return {
        ok: true,
        state: { ...state, cards: state.cards.map(c => c.id === card.id ? { ...c, votes } : c), updatedAt: now },
      }
    }
    case 'setLocked': {
      if (!actor.admin) return { ok: false, error: 'Only the facilitator can lock or unlock the board.' }
      if (state.locked === Boolean(action.locked)) return { ok: true, state }
      return { ok: true, state: { ...state, locked: Boolean(action.locked), updatedAt: now } }
    }
    default:
      return { ok: false, error: 'Unknown action.' }
  }
}
