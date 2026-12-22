import type { PointerEvent as ReactPointerEvent } from 'react'
import { MathTex } from '../components/MathTex'
import type { SandboxCard } from './sessionState'

interface EquationCardProps {
  card: SandboxCard
  isSelected: boolean
  isDragging: boolean
  panMode: boolean
  onPointerDown: (e: ReactPointerEvent<HTMLDivElement>, card: SandboxCard) => void
}

export function EquationCard({
  card,
  isSelected,
  isDragging,
  panMode,
  onPointerDown,
}: EquationCardProps) {
  return (
    <div
      data-sandbox-card=""
      data-card-id={card.id}
      onPointerDown={(e) => onPointerDown(e, card)}
      style={{
        transform: `translate(${card.x}px, ${card.y}px) translate(-50%, -50%)`,
      }}
      className={`absolute left-0 top-0 inline-flex select-none flex-nowrap items-center whitespace-nowrap rounded-3xl border-2 bg-[#F9EFE3] px-5 py-4 transition-shadow duration-150 ${
        isDragging
          ? 'z-20 cursor-grabbing border-[#7482C4] ring-2 ring-[#7482C4]'
          : isSelected
            ? 'z-10 cursor-grab border-[#7482C4] ring-2 ring-[#7482C4]'
            : panMode
              ? 'cursor-grab border-[#303030]/15'
              : 'cursor-grab border-[#303030]/15 hover:border-[#303030]/60'
      }`}
    >
      <div className="pointer-events-none px-2 py-1 text-2xl font-bold text-[#303030] sm:text-4xl">
        <MathTex tex={card.latex} />
      </div>
    </div>
  )
}
