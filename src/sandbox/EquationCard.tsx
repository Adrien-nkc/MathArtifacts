import {
  useEffect,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react'
import type { MathfieldElement } from 'mathlive'
import { MathTex } from '../components/MathTex'
import { MathLiveInput } from '../game/EquationGame'
import type { SandboxCard } from './sessionState'

interface EquationCardProps {
  card: SandboxCard
  isSelected: boolean
  isDragging: boolean
  isDropTarget: boolean
  isEditing: boolean
  panMode: boolean
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>, card: SandboxCard) => void
  onDoubleClick: (card: SandboxCard) => void
  onCommitEdit: (card: SandboxCard, nextLatex: string) => void
  onCancelEdit: () => void
}

function InlineCardEditor({
  initialValue,
  onCommit,
  onCancel,
}: {
  initialValue: string
  onCommit: (nextLatex: string) => void
  onCancel: () => void
}) {
  const [draft, setDraft] = useState(initialValue)
  const editWrapRef = useRef<HTMLDivElement | null>(null)
  const doneRef = useRef(false)
  const onCommitRef = useRef(onCommit)
  const onCancelRef = useRef(onCancel)

  useEffect(() => {
    onCommitRef.current = onCommit
    onCancelRef.current = onCancel
  }, [onCommit, onCancel])

  useEffect(() => {
    const wrap = editWrapRef.current
    const mf = wrap?.querySelector('math-field') as MathfieldElement | null
    if (!mf) return
    mf.inlineShortcuts = {
      ...mf.inlineShortcuts,
      let: '\\mathrm{let}\\,',
    }
    // Match KaTeX's 1.21em display scale relative to the card's text-2xl sm:text-4xl.
    mf.style.fontSize = '1.21em'
    mf.menuItems = []
    let ready = false
    const raf = requestAnimationFrame(() => {
      ready = true
      mf.focus()
    })
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault()
        e.stopPropagation()
        doneRef.current = true
        onCancelRef.current()
      }
    }
    const handleBlur = (e: FocusEvent) => {
      if (!ready || doneRef.current) return
      const nextTarget = e.relatedTarget as Node | null
      if (nextTarget && wrap?.contains(nextTarget)) return
      doneRef.current = true
      onCommitRef.current(mf.value)
    }
    mf.addEventListener('keydown', handleKeyDown)
    mf.addEventListener('blur', handleBlur)
    mf.focus()
    return () => {
      cancelAnimationFrame(raf)
      mf.removeEventListener('keydown', handleKeyDown)
      mf.removeEventListener('blur', handleBlur)
    }
  }, [])

  const commit = () => {
    if (doneRef.current) return
    doneRef.current = true
    onCommit(draft)
  }

  return (
    <div
      ref={editWrapRef}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      className="min-w-[140px] max-w-[640px] select-text px-1 py-0.5 text-2xl font-bold text-[#303030] sm:text-4xl"
    >
      <MathLiveInput
        value={draft}
        onChange={setDraft}
        onSubmit={commit}
        compact
      />
    </div>
  )
}

export function EquationCard({
  card,
  isSelected,
  isDragging,
  isDropTarget,
  isEditing,
  panMode,
  onPointerDown,
  onDoubleClick,
  onCommitEdit,
  onCancelEdit,
}: EquationCardProps) {
  const initialEditValue = card.def
    ? `\\mathrm{let}\\,${card.def.name} = ${card.def.body}`
    : card.latex

  const outlineClass = isEditing
    ? 'z-30 cursor-text border-[#7482C4]'
    : isDropTarget
      ? 'z-10 cursor-grab border-[#FBB04C]'
      : isDragging
        ? 'z-20 cursor-grabbing border-[#7482C4]'
        : isSelected
          ? 'z-10 cursor-grab border-[#7482C4]'
          : panMode
            ? 'cursor-grab border-transparent'
            : 'cursor-grab border-transparent hover:border-[#303030]/35'

  const tex = card.def ? `${card.def.name} := ${card.def.body}` : card.latex

  return (
    <div
      data-sandbox-card=""
      data-card-id={card.id}
      onPointerDown={(e) => {
        if (isEditing) {
          e.stopPropagation()
          return
        }
        onPointerDown(e, card)
      }}
      onDoubleClick={(e) => {
        e.stopPropagation()
        if (!isEditing) onDoubleClick(card)
      }}
      style={{
        transform: `translate(${card.x}px, ${card.y}px) translate(-50%, -50%)`,
      }}
      className={`absolute left-0 top-0 inline-flex select-none flex-col items-start whitespace-nowrap rounded-2xl border-2 bg-transparent px-3 py-2 transition-colors duration-150 ${outlineClass}`}
    >
      {isEditing ? (
        <InlineCardEditor
          initialValue={initialEditValue}
          onCommit={(nextLatex) => onCommitEdit(card, nextLatex)}
          onCancel={onCancelEdit}
        />
      ) : (
        <>
          {card.def && (
            <span className="pointer-events-none mb-0.5 px-1 text-xs font-bold tracking-wide text-[#303030]/55">
              let
            </span>
          )}
          <div className="pointer-events-none px-1 py-0.5 text-2xl font-bold text-[#303030] sm:text-4xl">
            <MathTex tex={tex} />
          </div>
        </>
      )}
    </div>
  )
}
