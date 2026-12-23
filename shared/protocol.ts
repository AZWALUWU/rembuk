export const BOARD_ID_PATTERN = /^[a-z0-9]{8}$/
export const MAX_CARD_CHARS = 280
export const MAX_NAME_CHARS = 40
export const MAX_TITLE_CHARS = 80
export const BOARD_TTL_DAYS = 7

export const COLUMN_TEMPLATES = [
  { id: 'went-well', title: 'Went well', tint: 'sage', hint: 'What worked? What should we keep doing?' },
  { id: 'to-improve', title: 'To improve', tint: 'blush', hint: 'What slowed us down or felt unclear?' },
  { id: 'actions', title: 'Action items', tint: 'butter', hint: 'One concrete step for next sprint.' },
] as const

export type Column = { id: string; title: string }

export type Card = {
  id: string
  columnId: string
  text: string
  authorId: string
  authorName: string
  createdAt: number
  editedAt: number | null
  votes: string[]
}

export type BoardState = {
  id: string
  title: string
  columns: Column[]
  cards: Card[]
  locked: boolean
  createdAt: number
  updatedAt: number
}

export type Actor = { memberId: string; name: string; admin: boolean }
export type Member = { memberId: string; name: string }
export type Attachment = Member & { admin: boolean }

export type Action =
  | { type: 'add'; columnId: string; text: string }
  | { type: 'edit'; cardId: string; text: string }
  | { type: 'delete'; cardId: string }
  | { type: 'vote'; cardId: string }
  | { type: 'setLocked'; locked: boolean }

export type ActionResult = { ok: true; state: BoardState } | { ok: false; error: string }

export type ClientMessage =
  | { type: 'join'; memberId: string; name: string; adminToken?: string }
  | { type: 'action'; action: Action }

export type ServerMessage =
  | { type: 'joined'; admin: boolean }
  | { type: 'state'; state: BoardState }
  | { type: 'presence'; members: Member[] }
  | { type: 'error'; message: string }

export function createBoardState(id: string, title: string, now = Date.now()): BoardState {
  return {
    id,
    title: title.trim().replace(/\s+/g, ' ').slice(0, MAX_TITLE_CHARS) || 'Untitled retro',
    columns: COLUMN_TEMPLATES.map(({ id: columnId, title: columnTitle }) => ({ id: columnId, title: columnTitle })),
    cards: [],
    locked: false,
    createdAt: now,
    updatedAt: now,
  }
}
