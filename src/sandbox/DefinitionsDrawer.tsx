import { useState } from 'react'
import { MathTex } from '../components/MathTex'
import type { VarDefinition } from './variables'

interface DefinitionsDrawerProps {
  definitions: VarDefinition[]
  onInsertName: (name: string) => void
}

export function DefinitionsDrawer({
  definitions,
  onInsertName,
}: DefinitionsDrawerProps) {
  const [open, setOpen] = useState(false)

  return (
    <div
      className="pointer-events-auto absolute right-4 top-4 z-30 flex flex-col items-end gap-1.5"
      onPointerDown={(e) => e.stopPropagation()}
    >
      <button
        type="button"
        onClick={() => setOpen((prev) => !prev)}
        aria-expanded={open}
        className="cursor-pointer rounded-full border-2 border-[#303030]/15 bg-[#F9EFE3] px-3 py-1 text-xs font-bold text-[#303030] transition-colors hover:border-[#303030]/50"
      >
        {open ? 'Hide defs' : `Defs (${definitions.length})`}
      </button>

      {open && (
        <div className="min-w-[160px] max-w-[260px] rounded-2xl border-2 border-[#303030]/15 bg-[#F9EFE3] p-2">
          {definitions.length === 0 ? (
            <p className="px-2 py-1 text-xs font-medium text-[#303030]/55">
              No definitions yet. Try <span className="font-bold">let f = x^2</span>
            </p>
          ) : (
            <ul className="flex flex-col gap-1">
              {definitions.map((d) => (
                <li key={d.key}>
                  <button
                    type="button"
                    onClick={() => onInsertName(d.name)}
                    title={`Insert ${d.name}`}
                    className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-2.5 py-1.5 text-left text-sm font-bold text-[#303030] transition-colors hover:bg-[#FBB04C]/25"
                  >
                    <MathTex tex={`${d.name} := ${d.body}`} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
