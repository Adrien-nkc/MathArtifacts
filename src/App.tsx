import { useEffect, useState } from 'react'
import { ARTIFACTS } from './artifacts/registry'
import { EquationGame } from './game/EquationGame'

function isGameRoute(): boolean {
  return window.location.pathname === '/game'
}

export function App() {
  const [onGamePage, setOnGamePage] = useState(isGameRoute)
  const [activeId, setActiveId] = useState(ARTIFACTS[0].id)

  useEffect(() => {
    const sync = () => setOnGamePage(isGameRoute())
    window.addEventListener('popstate', sync)
    return () => {
      window.removeEventListener('popstate', sync)
    }
  }, [])

  if (onGamePage) {
    return <EquationGame />
  }

  const active = ARTIFACTS.find((a) => a.id === activeId) ?? ARTIFACTS[0]
  const ActiveComponent = active.component

  return (
    <div className="min-h-screen bg-[#191919] px-4 py-8 text-[#efefef] sm:px-6">
      <div className="mx-auto max-w-7xl">
        <header className="mb-6 flex flex-wrap items-center justify-between gap-4">
          <div>
            <h1 className="text-xl font-semibold tracking-tight text-[#efefef]">
              Math Artifacts
            </h1>
            <p className="text-xs text-[#9c9c9c]">
              React + TailwindCSS + Mafs + KaTeX
            </p>
          </div>

          <nav className="flex flex-wrap items-center gap-2" aria-label="Artifacts">
            {ARTIFACTS.map((artifact) => {
              const isActive = artifact.id === active.id
              return (
                <button
                  key={artifact.id}
                  type="button"
                  onClick={() => setActiveId(artifact.id)}
                  className={`cursor-pointer rounded-lg px-3 py-1.5 text-sm font-medium transition ${
                    isActive
                      ? 'border border-[#185FA5] bg-[#185FA5] text-white'
                      : 'border border-white/15 bg-[#1f1f1f] text-[#9c9c9c] hover:text-[#efefef]'
                  }`}
                >
                  {artifact.title}
                </button>
              )
            })}
            <a
              href="/game"
              className="rounded-lg border border-white/15 bg-[#1f1f1f] px-3 py-1.5 text-sm font-medium text-[#FBB04C] transition hover:text-[#efefef]"
            >
              Equation Game →
            </a>
          </nav>
        </header>

        <main>
          <ActiveComponent />
        </main>
      </div>
    </div>
  )
}

export default App
