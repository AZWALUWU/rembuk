import { useCallback, useEffect, useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { api, ApiError, avatarColor, initials, storage, tilt } from './api'
import { Mark } from './Mark'
import {
  MAX_CARD_CHARS,
  type Action, type BoardState, type Card, type ClientMessage, type Column as BoardColumn,
  type Member, type ServerMessage,
} from '../shared/protocol'

type Conn = 'connecting' | 'live' | 'reconnecting'

type ColumnStyle = { panel: string; note: string; tape: string; dot: string }

const COLUMN_STYLE: Record<string, ColumnStyle> = {
  'went-well': { panel: 'border-[#c6dbc0] bg-[#eaf2e5]', note: 'border-[#b8d1ae] bg-[#d9ead3]', tape: 'bg-[#f8f3e3]/85', dot: 'bg-[#4f8a5b]' },
  'to-improve': { panel: 'border-[#e8c3cd] bg-[#fbeef1]', note: 'border-[#e5b0be] bg-[#f8d7de]', tape: 'bg-[#f8f3e3]/85', dot: 'bg-berry' },
  actions: { panel: 'border-[#e8d49a] bg-[#fbf4e0]', note: 'border-[#e3cb7d] bg-[#fbe9b2]', tape: 'bg-[#f8f3e3]/85', dot: 'bg-[#b9821a]' },
}
const FALLBACK_STYLE: ColumnStyle = { panel: 'border-line bg-ivory/70', note: 'border-line bg-paper', tape: 'bg-[#f8f3e3]/85', dot: 'bg-muted' }
const COLUMN_HINTS: Record<string, string> = {
  'went-well': 'What worked? What should we keep doing?',
  'to-improve': 'What slowed us down or felt unclear?',
  actions: 'One concrete step for next sprint.',
}

function getMemberId(): string {
  const saved = storage.get('rembuk:memberId')
  if (saved && /^[a-z0-9-]{8,64}$/i.test(saved)) return saved
  const created = crypto.randomUUID()
  storage.set('rembuk:memberId', created)
  return created
}

// Moves the facilitator key out of the address bar (so it is not shared by accident) and remembers it.
function takeAdminToken(id: string): string {
  const key = `rembuk:admin:${id}`
  try {
    const params = new URLSearchParams(window.location.search)
    const fromUrl = params.get('admin')
    if (fromUrl) {
      storage.set(key, fromUrl)
      params.delete('admin')
      const query = params.toString()
      window.history.replaceState({}, '', `${window.location.pathname}${query ? `?${query}` : ''}`)
    }
  } catch { /* ignore malformed URLs */ }
  return storage.get(key) ?? ''
}

function IconPencil() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M13.6 3.6a2 2 0 0 1 2.8 2.8L7.2 15.6 3.5 16.5l.9-3.7 9.2-9.2Z" /></svg>
}
function IconTrash() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6h12M8 6V4.5h4V6m-6 0 .7 9.2a1.3 1.3 0 0 0 1.3 1.2h4a1.3 1.3 0 0 0 1.3-1.2L14 6M8.5 9v4.5M11.5 9v4.5" /></svg>
}
function IconLock({ open }: { open: boolean }) {
  return <svg aria-hidden="true" viewBox="0 0 20 20" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round"><rect x="4" y="9" width="12" height="8" rx="2" /><path d={open ? 'M7 9V6.5a3 3 0 0 1 5.8-1' : 'M7 9V6.5a3 3 0 0 1 6 0V9'} /></svg>
}

function BrandLink() {
  return (
    <a href="/" className="inline-flex items-center gap-2 no-underline" aria-label="Rembuk home">
      <Mark className="h-7 w-7" />
      <span className="font-display text-[1.4rem] leading-none font-bold tracking-tight">Rembuk<span className="text-berry">.</span></span>
    </a>
  )
}

function StatusPill({ conn }: { conn: Conn }) {
  if (conn === 'live') {
    return (
      <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bfe0c6] bg-[#e9f6ec] px-2.5 py-1 text-[.7rem] font-bold uppercase tracking-[.07em] text-[#22683a]">
        <span className="live-dot h-1.5 w-1.5 rounded-full bg-[#2f9a4d]" aria-hidden="true" />Live
      </span>
    )
  }
  return (
    <span role="status" className="inline-flex items-center gap-1.5 rounded-full border border-[#ecd9a5] bg-[#fdf3d8] px-2.5 py-1 text-[.7rem] font-bold uppercase tracking-[.07em] text-[#6b4d10]">
      <span className="h-1.5 w-1.5 rounded-full bg-[#c28a1c]" aria-hidden="true" />{conn === 'connecting' ? 'Connecting…' : 'Reconnecting…'}
    </span>
  )
}

function Presence({ members, myId }: { members: Member[]; myId: string }) {
  const shown = members.slice(0, 5)
  const extra = members.length - shown.length
  return (
    <ul className="m-0 flex list-none items-center p-0" aria-label={`${members.length} ${members.length === 1 ? 'person' : 'people'} on this board`}>
      {shown.map(member => {
        const self = member.memberId === myId
        return (
          <li key={member.memberId} className="-ml-1.5 first:ml-0" title={`${member.name}${self ? ' (you)' : ''}`}>
            <span role="img" aria-label={`${member.name}${self ? ' (you)' : ''}`} className={`grid h-8 w-8 place-items-center rounded-full text-[11px] font-bold text-white ${self ? 'ring-2 ring-violet' : 'ring-2 ring-ivory'}`} style={{ backgroundColor: avatarColor(member.memberId) }}>
              {initials(member.name)}
            </span>
          </li>
        )
      })}
      {extra > 0 && <li className="-ml-1.5 grid h-8 w-8 place-items-center rounded-full bg-ink/10 text-[11px] font-bold text-ink ring-2 ring-ivory" title={members.slice(5).map(m => m.name).join(', ')}>+{extra}</li>}
    </ul>
  )
}

type NoteProps = {
  card: Card
  style: ColumnStyle
  myId: string
  isAdmin: boolean
  canEdit: boolean
  locked: boolean
  onAction: (action: Action) => void
  onError: (message: string) => void
}

function NoteCard({ card, style, myId, isAdmin, canEdit, locked, onAction, onError }: NoteProps) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(card.text)
  const editRef = useRef<HTMLTextAreaElement>(null)
  const mine = card.authorId === myId
  const voted = card.votes.includes(myId)

  useEffect(() => {
    if (editing) { editRef.current?.focus(); editRef.current?.select() }
  }, [editing])

  const startEdit = () => { setDraft(card.text); setEditing(true) }
  const saveEdit = () => {
    const clean = draft.trim().replace(/\s+/g, ' ')
    if (!clean) { onError('Cards need at least one character.'); return }
    onAction({ type: 'edit', cardId: card.id, text: clean })
    setEditing(false)
  }
  const remove = () => {
    if (!window.confirm('Delete this card? This cannot be undone.')) return
    onAction({ type: 'delete', cardId: card.id })
  }
  const onEditKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); saveEdit() }
    if (e.key === 'Escape') setEditing(false)
  }
  const voteLabel = `${card.votes.length} ${card.votes.length === 1 ? 'vote' : 'votes'}`

  return (
    <li className="note relative" style={{ transform: `rotate(${tilt(card.id)}deg)` }}>
      <span aria-hidden="true" className={`absolute -top-2 left-1/2 z-10 h-4 w-11 -translate-x-1/2 -rotate-2 rounded-[2px] ${style.tape} shadow-[0_1px_2px_rgba(36,28,51,.14)] ring-1 ring-black/5`} />
      <article className={`rounded-[10px] border px-3.5 pt-3.5 pb-0 shadow-[0_10px_18px_-12px_rgba(36,28,51,.55)] ${style.note}`}>
        {editing ? (
          <div>
            <label htmlFor={`edit-${card.id}`} className="sr-only">Edit card</label>
            <textarea
              id={`edit-${card.id}`} ref={editRef} rows={3}
              className="input min-h-[84px] resize-y bg-white/75 text-[.95rem] leading-snug"
              maxLength={MAX_CARD_CHARS} value={draft}
              onChange={e => setDraft(e.target.value)} onKeyDown={onEditKey}
            />
            <p className="mt-1 text-right font-mono text-[11px] text-ink/50">{draft.length}/{MAX_CARD_CHARS}</p>
            <div className="mt-1 flex flex-wrap items-center justify-end gap-2 pb-2.5">
              <button type="button" className="btn btn-sm border-black/10 bg-white/55" onClick={() => setEditing(false)}>Cancel</button>
              <button type="button" className="btn btn-sm btn-primary" onClick={saveEdit} disabled={!draft.trim()}>Save</button>
            </div>
          </div>
        ) : (
          <p className="whitespace-pre-wrap break-words text-[.96rem] leading-snug font-medium">{card.text}</p>
        )}
        {!editing && (
          <div className="mt-3 flex items-center justify-between gap-1.5 border-t border-black/[.07] py-1.5">
            <div className="flex min-w-0 items-center gap-1.5" title={card.authorName}>
              <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-[9px] font-bold text-white" style={{ backgroundColor: avatarColor(card.authorId) }} aria-hidden="true">{initials(card.authorName)}</span>
              <span className="truncate text-xs font-semibold text-ink/65">{mine ? 'You' : card.authorName}</span>
              {card.editedAt && <span className="shrink-0 text-[10px] text-ink/45" title="Edited after posting">· edited</span>}
            </div>
            <div className="flex shrink-0 items-center gap-0.5">
              {canEdit && mine && (
                <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-ink/55 transition-colors hover:bg-black/5 hover:text-ink" onClick={startEdit} aria-label={`Edit your card: ${card.text.slice(0, 40)}`} title="Edit">
                  <IconPencil />
                </button>
              )}
              {canEdit && (mine || isAdmin) && (
                <button type="button" className="grid h-9 w-9 place-items-center rounded-full text-ink/55 transition-colors hover:bg-black/5 hover:text-berry" onClick={remove} aria-label={`Delete card by ${mine ? 'you' : card.authorName}: ${card.text.slice(0, 40)}`} title="Delete">
                  <IconTrash />
                </button>
              )}
              <button
                type="button"
                className={`inline-flex h-9 min-w-[48px] items-center justify-center gap-1.5 rounded-full border px-2.5 text-xs font-bold transition-colors ${voted ? 'border-violet bg-violet text-white' : 'border-black/10 bg-white/55 text-ink hover:bg-white'}`}
                onClick={() => onAction({ type: 'vote', cardId: card.id })}
                disabled={!canEdit}
                aria-pressed={voted}
                aria-label={voted ? `Remove your vote on “${card.text.slice(0, 40)}” (${voteLabel})` : `Vote for “${card.text.slice(0, 40)}” (${voteLabel})`}
                title={voted ? 'You voted — click to remove' : locked ? 'Board is locked' : 'Vote for this card'}
              >
                <span className={`h-2 w-2 rounded-full ${voted ? 'bg-white' : 'border-[1.5px] border-current bg-transparent'}`} aria-hidden="true" />
                {card.votes.length}
              </button>
            </div>
          </div>
        )}
      </article>
    </li>
  )
}

type ColumnProps = {
  column: BoardColumn
  cards: Card[]
  style: ColumnStyle
  myId: string
  isAdmin: boolean
  conn: Conn
  locked: boolean
  onAction: (action: Action) => void
  onError: (message: string) => void
}

function Column({ column, cards, style, myId, isAdmin, conn, locked, onAction, onError }: ColumnProps) {
  const [open, setOpen] = useState(false)
  const [text, setText] = useState('')
  const composerRef = useRef<HTMLTextAreaElement>(null)
  const online = conn === 'live'
  const canEdit = online && !locked

  useEffect(() => {
    if (open) composerRef.current?.focus()
  }, [open])

  const submit = () => {
    const clean = text.trim().replace(/\s+/g, ' ')
    if (!clean || !canEdit) return
    onAction({ type: 'add', columnId: column.id, text: clean })
    setText('')
    composerRef.current?.focus()
  }
  const onComposerKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); submit() }
    if (e.key === 'Escape' && !text) setOpen(false)
  }

  return (
    <section aria-labelledby={`col-${column.id}`} className={`min-w-0 rounded-[20px] border p-1.5 shadow-[0_18px_36px_-30px_rgba(36,28,51,.6)] ${style.panel}`}>
      <div className="flex items-start justify-between gap-3 px-3 pt-3.5 pb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${style.dot}`} aria-hidden="true" />
            <h2 id={`col-${column.id}`} className="font-display text-[1.35rem] leading-none font-bold tracking-tight">{column.title}</h2>
          </div>
          <p className="mt-1.5 text-[.82rem] leading-snug text-ink/60">{COLUMN_HINTS[column.id] ?? 'Sticky notes for this column.'}</p>
        </div>
        <span className="shrink-0 rounded-full bg-white/65 px-2.5 py-1 text-xs font-bold text-ink/65" aria-label={`${cards.length} ${cards.length === 1 ? 'card' : 'cards'}`}>{cards.length}</span>
      </div>

      {cards.length > 0 ? (
        <ul className="m-0 flex list-none flex-col gap-3.5 px-2.5 pt-3 pb-1">
          {cards.map(card => (
            <NoteCard key={card.id} card={card} style={style} myId={myId} isAdmin={isAdmin} canEdit={canEdit} locked={locked} onAction={onAction} onError={onError} />
          ))}
        </ul>
      ) : (
        <div className="mx-2.5 mt-2.5 rounded-xl border border-dashed border-ink/15 px-3 py-5 text-center">
          <p className="text-sm font-semibold text-ink/60">Nothing here yet.</p>
          <p className="mt-0.5 text-xs text-ink/45">The first sticky note is the hardest.</p>
        </div>
      )}

      <div className="px-2.5 pt-2.5 pb-2.5">
        {locked ? (
          <p className="rounded-xl border border-black/[.06] bg-white/45 px-3 py-2.5 text-center text-xs font-medium text-ink/55">Board locked — new cards are paused.</p>
        ) : !online ? (
          <p className="rounded-xl border border-black/[.06] bg-white/45 px-3 py-2.5 text-center text-xs font-medium text-ink/55" aria-live="polite">Reconnecting — hold on…</p>
        ) : open ? (
          <div className="rounded-xl bg-white/60 p-2 ring-1 ring-black/[.06]">
            <label htmlFor={`add-${column.id}`} className="sr-only">Add a card to {column.title}</label>
            <textarea
              id={`add-${column.id}`} ref={composerRef} rows={3}
              className="input min-h-[84px] resize-y bg-white text-[.95rem] leading-snug"
              placeholder="Type a sticky note…" maxLength={MAX_CARD_CHARS} value={text}
              onChange={e => setText(e.target.value)} onKeyDown={onComposerKey}
            />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="font-mono text-[11px] text-ink/50">{text.length}/{MAX_CARD_CHARS} · Enter to add</span>
              <div className="flex items-center gap-1.5">
                <button type="button" className="btn btn-sm border-black/10 bg-white/70" onClick={() => { setOpen(false); setText('') }}>Close</button>
                <button type="button" className="btn btn-sm btn-primary" onClick={submit} disabled={!text.trim()}>Add card</button>
              </div>
            </div>
          </div>
        ) : (
          <button type="button" className="flex min-h-[46px] w-full items-center justify-center gap-1.5 rounded-xl border border-dashed border-ink/25 bg-white/40 text-sm font-bold text-ink/70 transition-colors hover:border-violet/50 hover:bg-white/75 hover:text-violet" onClick={() => setOpen(true)}>
            <span aria-hidden="true" className="text-base leading-none">+</span>Add a card
          </button>
        )}
      </div>
    </section>
  )
}

export function Board({ id, navigate }: { id: string; navigate: (to: string) => void }) {
  const [adminToken] = useState(() => takeAdminToken(id))
  const [memberId] = useState(getMemberId)
  const [load, setLoad] = useState<'checking' | 'ready' | 'missing'>('checking')
  const [loadError, setLoadError] = useState('')
  const [title, setTitle] = useState('')
  const [state, setState] = useState<BoardState | null>(null)
  const [members, setMembers] = useState<Member[]>([])
  const [isAdmin, setIsAdmin] = useState(false)
  const [joinName, setJoinName] = useState<string | null>(null)
  const [nameDraft, setNameDraft] = useState('')
  const [joinError, setJoinError] = useState('')
  const [conn, setConn] = useState<Conn>('connecting')
  const [toast, setToast] = useState('')
  const [copied, setCopied] = useState(false)
  const wsRef = useRef<WebSocket | null>(null)
  const toastTimer = useRef<number | undefined>(undefined)
  const wsUrl = `${window.location.protocol === 'https:' ? 'wss:' : 'ws:'}//${window.location.host}/api/boards/${encodeURIComponent(id)}/ws`

  const showToast = useCallback((message: string) => {
    setToast(message)
    if (toastTimer.current) window.clearTimeout(toastTimer.current)
    toastTimer.current = window.setTimeout(() => setToast(''), 4200)
  }, [])

  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current) }, [])

  // Load the board once so an expired link fails clearly, then let the socket take over.
  useEffect(() => {
    let active = true
    setLoad('checking')
    api<{ state: BoardState }>(`/api/boards/${encodeURIComponent(id)}`).then(res => {
      if (!active) return
      setState(res.state)
      setTitle(res.state.title)
      setLoad('ready')
      const saved = storage.get('rembuk:name')?.trim()
      if (saved) setJoinName(saved.slice(0, 40))
    }).catch(err => {
      if (!active) return
      setLoadError(err instanceof ApiError ? err.message : 'Could not open the board.')
      setLoad('missing')
    })
    return () => { active = false }
  }, [id])

  useEffect(() => {
    if (!joinName || load !== 'ready') return
    let disposed = false
    let socket: WebSocket | null = null
    let timer: number | undefined
    let attempts = 0

    const open = () => {
      if (disposed) return
      socket = new WebSocket(wsUrl)
      wsRef.current = socket
      socket.onopen = () => {
        const hello: ClientMessage = { type: 'join', memberId, name: joinName, ...(adminToken ? { adminToken } : {}) }
        socket?.send(JSON.stringify(hello))
      }
      socket.onmessage = event => {
        let message: ServerMessage
        try { message = JSON.parse(String(event.data)) as ServerMessage } catch { return }
        if (message.type === 'joined') {
          attempts = 0
          setIsAdmin(message.admin)
          setConn('live')
        } else if (message.type === 'state') {
          setState(message.state)
        } else if (message.type === 'presence') {
          setMembers(message.members)
        } else if (message.type === 'error') {
          showToast(message.message)
        }
      }
      socket.onclose = () => {
        if (disposed) return
        if (wsRef.current === socket) wsRef.current = null
        setConn('reconnecting')
        const wait = Math.min(8000, 600 * 2 ** attempts)
        attempts += 1
        timer = window.setTimeout(open, wait)
      }
      socket.onerror = () => { /* onclose handles the retry */ }
    }

    setConn('connecting')
    open()
    return () => {
      disposed = true
      if (timer) window.clearTimeout(timer)
      wsRef.current = null
      if (socket) {
        socket.onopen = null
        socket.onmessage = null
        socket.onclose = null
        socket.onerror = null
        try { socket.close() } catch { /* already closed */ }
      }
    }
  }, [joinName, load, wsUrl, memberId, adminToken, showToast])

  const sendAction = (action: Action) => {
    const socket = wsRef.current
    if (!socket || socket.readyState !== WebSocket.OPEN) {
      showToast('You are offline. Hold on while the board reconnects.')
      return
    }
    const message: ClientMessage = { type: 'action', action }
    socket.send(JSON.stringify(message))
  }

  const join = (e: FormEvent) => {
    e.preventDefault()
    const clean = nameDraft.trim().replace(/\s+/g, ' ').slice(0, 40)
    if (!clean) { setJoinError('Type a name so teammates know who wrote what.'); return }
    setJoinError('')
    storage.set('rembuk:name', clean)
    setJoinName(clean)
  }

  const copyLink = async () => {
    const url = `${window.location.origin}/r/${id}`
    try {
      await navigator.clipboard.writeText(url)
      setCopied(true)
      window.setTimeout(() => setCopied(false), 1800)
    } catch {
      showToast('Could not copy automatically. Copy the address-bar URL instead.')
    }
  }

  if (load === 'checking') {
    return (
      <div className="flex min-h-screen items-center justify-center px-4">
        <p className="text-muted" aria-live="polite">Opening the board…</p>
      </div>
    )
  }

  if (load === 'missing') {
    return (
      <div className="flex min-h-screen flex-col">
        <header className="px-4 py-4 sm:px-6"><BrandLink /></header>
        <main id="main" className="flex flex-1 items-center justify-center px-4 py-10 sm:px-6">
          <div className="card w-full max-w-md p-7 text-center sm:p-9">
            <p className="eyebrow mb-2">Board unavailable</p>
            <h1 className="font-display text-3xl font-bold tracking-tight">This board is gone.</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted">
              {loadError} Boards clear themselves 7 days after they are created, or the link may be incomplete.
            </p>
            <button type="button" className="btn btn-primary mt-6" onClick={() => navigate('/')}>Start a new board</button>
          </div>
        </main>
      </div>
    )
  }

  if (joinName === null) {
    return (
      <div className="flex min-h-screen flex-col">
        <header className="px-4 py-4 sm:px-6"><BrandLink /></header>
        <main id="main" className="flex flex-1 items-center justify-center px-4 py-8 sm:px-6">
          <div className="card w-full max-w-md p-6 sm:p-8">
            <div className="flex items-start gap-3.5">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-violet/10"><Mark className="h-7 w-7" /></span>
              <div className="min-w-0">
                <p className="eyebrow">You’re invited</p>
                <h1 className="mt-1 font-display text-[1.7rem] leading-[1.1] font-bold tracking-tight break-words">{title}</h1>
              </div>
            </div>
            <p className="mt-4 text-sm leading-relaxed text-muted">
              Add your name to join the wall. No account, no email — it is only there so teammates know whose sticky note is whose.
            </p>
            <form onSubmit={join} className="mt-5 space-y-3" noValidate>
              <div>
                <label htmlFor="join-name" className="label">Your name</label>
                <input
                  id="join-name" className="input" required maxLength={40} autoComplete="given-name" autoFocus
                  value={nameDraft} onChange={e => { setNameDraft(e.target.value); if (joinError) setJoinError('') }}
                  placeholder="e.g. Rani" aria-invalid={Boolean(joinError)} aria-describedby={joinError ? 'join-error' : undefined}
                />
              </div>
              {joinError && <p id="join-error" role="alert" className="text-sm font-semibold text-berry">{joinError}</p>}
              <button type="submit" className="btn btn-primary w-full">Join the board</button>
            </form>
            <p className="mt-4 text-xs leading-relaxed text-muted">Your name is remembered on this device. Everything posted here is visible to anyone with the link.</p>
          </div>
        </main>
      </div>
    )
  }

  const locked = state?.locked ?? false
  const online = conn === 'live'

  return (
    <div className="min-h-screen">
      <header className="sticky top-0 z-30 border-b border-line/80 bg-ivory/85 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-x-4 gap-y-2.5 px-4 py-3 sm:px-6">
          <BrandLink />
          <div className="order-3 flex w-full min-w-0 items-center gap-2 md:order-none md:w-auto md:flex-1">
            <h1 className="truncate font-display text-xl leading-tight font-bold tracking-tight sm:text-2xl">{title}</h1>
            {isAdmin && <span className="shrink-0 rounded-full border border-violet/25 bg-violet/10 px-2 py-0.5 text-[.64rem] font-bold uppercase tracking-[.08em] text-violet">Facilitator</span>}
          </div>
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2 md:ml-0">
            <StatusPill conn={conn} />
            {members.length > 0 && <Presence members={members} myId={memberId} />}
            <button type="button" className="btn btn-sm" onClick={copyLink} aria-live="polite">{copied ? 'Copied!' : 'Copy link'}</button>
            {isAdmin && (
              <button type="button" className={`btn btn-sm ${locked ? 'btn-primary' : 'btn-ink'}`} disabled={!online} onClick={() => sendAction({ type: 'setLocked', locked: !locked })}>
                <IconLock open={locked} />{locked ? 'Unlock board' : 'Lock board'}
              </button>
            )}
          </div>
        </div>
      </header>

      <main id="main" className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {locked && (
          <div role="status" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-[#ecd9a5] bg-[#fdf3d8] px-4 py-3 text-sm text-[#6b4d10]">
            <span className="flex items-center gap-2.5"><IconLock open={false} /><span><strong>Board locked.</strong> Cards and votes are frozen while the facilitator wraps up.</span></span>
            {isAdmin && <button type="button" className="btn btn-sm min-h-[36px]" disabled={!online} onClick={() => sendAction({ type: 'setLocked', locked: false })}>Unlock board</button>}
          </div>
        )}

        {state ? (
          <div className="grid items-start gap-5 lg:grid-cols-3">
            {state.columns.map(column => {
              const style = COLUMN_STYLE[column.id] ?? FALLBACK_STYLE
              return (
                <Column
                  key={column.id} column={column} style={style} myId={memberId} isAdmin={isAdmin}
                  conn={conn} locked={locked} onAction={sendAction} onError={showToast}
                  cards={state.cards.filter(card => card.columnId === column.id)}
                />
              )
            })}
          </div>
        ) : (
          <p className="py-20 text-center text-muted" aria-live="polite">Loading the wall…</p>
        )}

        <p className="mt-9 text-center text-xs leading-relaxed text-muted">
          Anyone with this link can read and add cards · Boards clear themselves 7 days after creation · <span className="mono">/{id}</span>
        </p>
      </main>

      {toast && (
        <div role="status" aria-live="polite" className="rise fixed bottom-5 left-1/2 z-50 w-max max-w-[calc(100vw-2rem)] -translate-x-1/2 rounded-xl bg-ink px-4 py-2.5 text-sm font-medium text-white shadow-[0_18px_40px_-14px_rgba(36,28,51,.7)]">
          {toast}
        </div>
      )}
    </div>
  )
}
