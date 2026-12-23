import { useState, type FormEvent } from 'react'
import { api } from './api'
import { Mark } from './Mark'

function BoardPreview() {
  const columns = [
    { title: 'Went well', bar: 'bg-[#4f8a5b]', notes: [{ text: 'Deploys stopped surprising us', votes: 4, bg: 'bg-sage', rot: '-1.6deg' }, { text: 'Design review caught it early', votes: 2, bg: 'bg-sage', rot: '1.2deg' }] },
    { title: 'To improve', bar: 'bg-berry', notes: [{ text: 'Handoffs get lost in DMs', votes: 3, bg: 'bg-blush', rot: '1.5deg' }, { text: 'Staging was stale again', votes: 1, bg: 'bg-blush', rot: '-1deg' }] },
    { title: 'Action items', bar: 'bg-[#b9821a]', notes: [{ text: 'Pair on the next migration', votes: 5, bg: 'bg-butter', rot: '-1.2deg' }, { text: 'One shared handoff template', votes: 3, bg: 'bg-butter', rot: '1.6deg' }] },
  ]
  return (
    <div className="relative mx-auto w-full max-w-[470px]" aria-hidden="true">
      <div className="absolute inset-x-6 -bottom-4 h-full rotate-[2.5deg] rounded-[22px] border border-line bg-[#efe6d3]" />
      <div className="card relative rotate-[-.6deg] overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line bg-paper px-4 py-3">
          <div className="flex items-center gap-2.5">
            <Mark className="h-6 w-6" />
            <span className="font-display text-[1.05rem] font-bold tracking-tight">Sprint 14 retro</span>
          </div>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-[#bfe0c6] bg-[#e9f6ec] px-2.5 py-1 text-[.68rem] font-bold uppercase tracking-[.08em] text-[#22683a]">
            <span className="live-dot h-1.5 w-1.5 rounded-full bg-[#2f9a4d]" />Live · 5 here
          </span>
        </div>
        <div className="grid grid-cols-3 gap-2.5 bg-[#f3ecde] p-3.5">
          {columns.map(col => (
            <div key={col.title} className="min-w-0 rounded-xl border border-line/80 bg-white/45 p-2">
              <div className="mb-2 flex items-center gap-1.5 px-0.5">
                <span className={`h-1.5 w-1.5 rounded-full ${col.bar}`} />
                <span className="truncate text-[.64rem] font-bold uppercase tracking-[.07em] text-muted">{col.title}</span>
              </div>
              <div className="space-y-2">
                {col.notes.map(note => (
                  <div key={note.text} className={`rounded-[5px] border border-black/5 p-1.5 shadow-[0_6px_10px_-7px_rgba(36,28,51,.45)] ${note.bg}`} style={{ transform: `rotate(${note.rot})` }}>
                    <p className="text-[.66rem] leading-snug font-semibold text-ink">{note.text}</p>
                    <div className="mt-1 flex justify-end">
                      <span className="inline-flex items-center gap-0.5 rounded-full bg-ink px-1.5 py-px text-[.58rem] font-bold text-white">
                        <span className="h-1.5 w-1.5 rounded-full bg-current" />{note.votes}
                      </span>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
      </div>
      <div className="relative mt-7 flex flex-wrap justify-center gap-2 text-[11px] font-semibold text-ink/65 sm:mt-8">
        <span className="rounded-full border border-line bg-paper px-2.5 py-1">Only you can edit your card</span>
        <span className="rounded-full border border-line bg-paper px-2.5 py-1">One vote per person, per card</span>
        <span className="rounded-full border border-line bg-paper px-2.5 py-1">Votes update live</span>
      </div>
    </div>
  )
}

const steps = [
  { n: '01', time: '10 seconds', title: 'Name the retro', body: 'Type a title and press start. You are the facilitator automatically, and the facilitator key stays in your browser.' },
  { n: '02', time: 'one link', title: 'Everyone sticks notes', body: 'Teammates open the link, type a name and post under Went well, To improve and Action items. Every card lands on every screen at once.' },
  { n: '03', time: 'the last 15 minutes', title: 'Dot-vote, then commit', body: 'Tap the dot on any card to spend a vote. When time is up, lock the board so notes stop moving, then copy the top Action items into your next sprint.' },
]

const details = [
  { title: 'Votes that cannot be stuffed', body: 'One vote per card, per person. Tap again to take it back. Totals move on every screen the moment anyone votes.' },
  { title: 'A lock, not a lecture', body: 'When the timer runs out the facilitator freezes the board, so notes and votes hold still while you decide what to keep.' },
  { title: 'Cards remember their author', body: 'Only the author edits or deletes a note; the facilitator can remove anything off-topic. Names live in the browser, not in an account database.' },
  { title: 'Quiet when nobody is typing', body: 'Each board is one Cloudflare Durable Object with WebSocket hibernation. Idle boards cost nothing and need no server to babysit.' },
]

export function Landing({ navigate }: { navigate: (to: string) => void }) {
  const [title, setTitle] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  const scrollToForm = () => {
    document.getElementById('new-board')?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    document.getElementById('board-title')?.focus({ preventScroll: true })
  }

  const create = async (e: FormEvent) => {
    e.preventDefault()
    const clean = title.trim()
    if (!clean) { setError('Give the retro a title first.'); return }
    setBusy(true)
    setError('')
    try {
      const res = await api<{ id: string; adminToken: string }>('/api/boards', { method: 'POST', body: JSON.stringify({ title: clean }) })
      navigate(`/r/${res.id}?admin=${encodeURIComponent(res.adminToken)}`)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create the board. Please try again.')
      setBusy(false)
    }
  }

  return (
    <div className="flex min-h-screen flex-col">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-lg focus:bg-ink focus:px-4 focus:py-2 focus:text-white">Skip to content</a>

      <header className="border-b border-line/70">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <a href="/" className="flex items-center gap-2 no-underline">
            <Mark className="h-7 w-7" />
            <span className="font-display text-[1.45rem] leading-none font-bold tracking-tight">Rembuk<span className="text-berry">.</span></span>
          </a>
          <nav aria-label="Main" className="flex items-center gap-1.5 sm:gap-2">
            <a href="#how" className="hidden min-h-[44px] items-center rounded-lg px-3 text-sm font-semibold text-muted hover:text-ink sm:inline-flex">How it works</a>
            <button type="button" className="btn btn-sm min-h-[40px] btn-primary" onClick={scrollToForm}>Start a board</button>
          </nav>
        </div>
      </header>

      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 sm:px-6">
        <section className="grid items-center gap-12 pt-10 pb-16 lg:grid-cols-[minmax(0,1.04fr)_minmax(0,.96fr)] lg:pt-16 lg:pb-20">
          <div>
            <p className="eyebrow mb-3.5">Realtime retrospectives · no sign-up</p>
            <h1 className="font-display text-[2.6rem] leading-[1.02] font-bold tracking-[-.02em] sm:text-[4.1rem]">
              The retro board that keeps up with the room.
            </h1>
            <p className="mt-5 max-w-xl text-lg leading-relaxed text-muted">
              Rembuk is a shared wall of sticky notes for team retrospectives. Open a board, send one link, and watch cards, votes and action items land live — no accounts, no whiteboard licence, no setup.
            </p>

            <form id="new-board" onSubmit={create} className="mt-7 max-w-xl" noValidate>
              <label htmlFor="board-title" className="label">Name your retrospective</label>
              <div className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  id="board-title"
                  className="input min-h-[48px] flex-1 text-base"
                  maxLength={80}
                  value={title}
                  onChange={e => { setTitle(e.target.value); if (error) setError('') }}
                  placeholder="e.g. Sprint 14 retro"
                  autoComplete="off"
                  aria-describedby={error ? 'board-title-error' : undefined}
                  aria-invalid={Boolean(error)}
                />
                <button type="submit" className="btn btn-primary min-h-[48px] px-6 text-base" disabled={busy}>
                  {busy ? 'Opening the wall…' : 'Start a board'}
                </button>
              </div>
              {error && <p id="board-title-error" role="alert" className="mt-2 text-sm font-semibold text-berry">{error}</p>}
              <p className="mt-3 text-sm leading-relaxed text-muted">
                Free to run · No sign-up for you or your team · Boards clear themselves after 7 days
              </p>
            </form>
          </div>
          <BoardPreview />
        </section>

        <section id="how" aria-labelledby="how-title" className="scroll-mt-6 border-t border-line/80 pt-14 pb-16">
          <div className="mb-8 max-w-2xl">
            <p className="eyebrow mb-2">How a retro runs</p>
            <h2 id="how-title" className="font-display text-3xl font-bold tracking-tight sm:text-[2.6rem] sm:leading-[1.06]">Fifteen minutes, three moves.</h2>
          </div>
          <div className="grid gap-4 md:grid-cols-3">
            {steps.map(step => (
              <article key={step.n} className="card flex flex-col p-6">
                <div className="flex items-center justify-between gap-3">
                  <span className="font-mono text-sm font-bold text-violet">{step.n}</span>
                  <span className="rounded-full border border-line bg-ivory/70 px-2.5 py-1 text-[.68rem] font-bold uppercase tracking-[.08em] text-muted">{step.time}</span>
                </div>
                <h3 className="mt-5 font-display text-[1.55rem] leading-tight font-bold tracking-tight">{step.title}</h3>
                <p className="mt-2.5 text-[.96rem] leading-relaxed text-muted">{step.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section aria-labelledby="details-title" className="border-t border-line/80 pt-14 pb-16">
          <div className="mb-8 max-w-2xl">
            <p className="eyebrow mb-2">Small details</p>
            <h2 id="details-title" className="font-display text-3xl font-bold tracking-tight sm:text-[2.6rem] sm:leading-[1.06]">Things that keep a retro moving.</h2>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            {details.map(item => (
              <article key={item.title} className="rounded-2xl border border-line bg-paper/80 p-5 sm:p-6">
                <h3 className="font-display text-[1.3rem] font-bold tracking-tight">{item.title}</h3>
                <p className="mt-2 text-[.95rem] leading-relaxed text-muted">{item.body}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="mb-16 overflow-hidden rounded-[22px] bg-ink px-6 py-8 text-white sm:px-10 sm:py-10">
          <div className="flex flex-col gap-8 lg:flex-row lg:items-center lg:justify-between">
            <div className="max-w-xl">
              <p className="text-[.72rem] font-bold uppercase tracking-[.14em] text-[#cdbdf9]">Under the hood</p>
              <h2 className="mt-2 font-display text-3xl font-bold tracking-tight sm:text-4xl">One Durable Object per board. One socket per person.</h2>
              <p className="mt-3 leading-relaxed text-white/75">
                Every board is its own SQLite-backed Durable Object. Notes are validated by a shared reducer, saved before they are broadcast, and every open screen gets the new state in the same instant. When a laptop sleeps, the socket hibernates instead of burning CPU.
              </p>
            </div>
            <ul className="grid shrink-0 grid-cols-2 gap-x-8 gap-y-2.5 font-mono text-sm text-white/90">
              {['React 19', 'Hono', 'Cloudflare Workers', 'Durable Objects', 'WebSocket hibernation', 'TypeScript', 'Tailwind CSS'].map(item => (
                <li key={item} className="flex items-center gap-2"><span className="text-[#cdbdf9]">/</span>{item}</li>
              ))}
            </ul>
          </div>
        </section>

        <section className="flex flex-col items-center gap-4 pb-16 text-center">
          <h2 className="max-w-2xl font-display text-3xl font-bold tracking-tight sm:text-[2.6rem] sm:leading-[1.06]">Your next retro could be three sticky notes away.</h2>
          <p className="max-w-lg text-muted">No import, no invite emails, no admin console. Name it and send the link.</p>
          <button type="button" className="btn btn-primary mt-1" onClick={scrollToForm}>Start a board</button>
        </section>
      </main>

      <footer className="border-t border-line/80">
        <div className="mx-auto flex max-w-6xl flex-col gap-1.5 px-4 py-6 text-xs text-muted sm:flex-row sm:items-center sm:justify-between sm:px-6">
          <p className="m-0">Rembuk — realtime retrospectives for small teams. A portfolio project by Azwa Luwu.</p>
          <p className="m-0 font-mono">React · Hono · Cloudflare Workers · Durable Objects · free tier only</p>
        </div>
      </footer>
    </div>
  )
}
