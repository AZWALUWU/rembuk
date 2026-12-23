import { useEffect, useState, type MouseEvent } from 'react'
import { Board } from './Board'
import { Landing } from './Landing'
import { Mark } from './Mark'

function usePath() {
  const [path, setPath] = useState(() => window.location.pathname)
  useEffect(() => {
    const onPop = () => setPath(window.location.pathname)
    window.addEventListener('popstate', onPop)
    return () => window.removeEventListener('popstate', onPop)
  }, [])
  const navigate = (to: string) => {
    window.history.pushState({}, '', to)
    setPath(new URL(to, window.location.origin).pathname)
    window.scrollTo(0, 0)
  }
  return [path, navigate] as const
}

function NotFound({ navigate }: { navigate: (to: string) => void }) {
  const goHome = (e: MouseEvent) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return
    e.preventDefault()
    navigate('/')
  }
  return (
    <div className="flex min-h-screen flex-col">
      <header className="px-4 py-4 sm:px-6">
        <a href="/" onClick={goHome} className="inline-flex items-center gap-2 no-underline">
          <Mark className="h-7 w-7" />
          <span className="font-display text-[1.4rem] leading-none font-bold tracking-tight">Rembuk<span className="text-berry">.</span></span>
        </a>
      </header>
      <main id="main" className="flex flex-1 items-center justify-center px-4 py-10">
        <div className="card w-full max-w-md p-8 text-center">
          <p className="eyebrow mb-2">404</p>
          <h1 className="font-display text-3xl font-bold tracking-tight">This page is not on the wall.</h1>
          <p className="mt-2.5 text-sm leading-relaxed text-muted">The link may be mistyped, or the retro already wrapped up.</p>
          <button type="button" className="btn btn-primary mt-6" onClick={() => navigate('/')}>Go to Rembuk</button>
        </div>
      </main>
    </div>
  )
}

export function App() {
  const [path, navigate] = usePath()
  const board = path.match(/^\/r\/([a-z0-9]{8})\/?$/)

  if (board) return <Board key={board[1]} id={board[1]} navigate={navigate} />
  if (path === '/' || path === '/index.html') return <Landing navigate={navigate} />
  return <NotFound navigate={navigate} />
}
