import {
  forwardRef,
  useEffect,
  useImperativeHandle,
  useRef,
  useState,
} from 'react'
import type { MathfieldElement } from 'mathlive'
import { ChatInputShell, ChatSendIcon } from '../components/ChatCustomLayout'
import { MathLiveInput } from '../game/EquationGame'

export interface SandboxInputHandle {
  insertAtCursor: (latex: string) => void
  focus: () => void
}

interface SandboxInputProps {
  onAdd: (latex: string) => void
}

export const SandboxInput = forwardRef<SandboxInputHandle, SandboxInputProps>(
  function SandboxInput({ onAdd }, ref) {
    const [value, setValue] = useState('')
    const [clearKey, setClearKey] = useState(0)
    const fieldWrapRef = useRef<HTMLDivElement | null>(null)

    useEffect(() => {
      const mf = fieldWrapRef.current?.querySelector(
        'math-field',
      ) as MathfieldElement | null
      if (!mf) return
      // In the Sandbox input only, turn "let" into upright "let" + thin space.
      mf.inlineShortcuts = {
        ...mf.inlineShortcuts,
        let: '\\mathrm{let}\\,',
      }
    }, [])

    useImperativeHandle(
      ref,
      () => ({
        insertAtCursor(latex: string) {
          const mf = fieldWrapRef.current?.querySelector(
            'math-field',
          ) as MathfieldElement | null
          if (!mf) return
          mf.focus()
          if (typeof mf.executeCommand === 'function') {
            mf.executeCommand(['insert', latex])
          } else {
            mf.value = `${mf.value}${latex}`
          }
          setValue(mf.value)
        },
        focus() {
          const mf = fieldWrapRef.current?.querySelector(
            'math-field',
          ) as MathfieldElement | null
          mf?.focus()
        },
      }),
      [],
    )

    const handleSubmit = () => {
      const trimmed = value.trim()
      if (!trimmed) return
      onAdd(trimmed)
      setValue('')
      setClearKey((k) => k + 1)
    }

    const canSubmit = value.trim().length > 0

    return (
      <div className="pointer-events-none fixed inset-x-0 bottom-0 z-30 flex justify-center px-4 pb-5 pt-2 sm:px-8">
        <div className="pointer-events-auto w-full max-w-3xl">
          <ChatInputShell>
            <div
              ref={fieldWrapRef}
              className="flex min-h-10 flex-1 items-center px-3 py-1"
            >
              <MathLiveInput
                value={value}
                onChange={setValue}
                onSubmit={handleSubmit}
                compact
                clearKey={clearKey}
              />
            </div>
            <button
              type="button"
              onClick={handleSubmit}
              disabled={!canSubmit}
              aria-label="Add card"
              className="flex size-10 shrink-0 cursor-pointer items-center justify-center rounded-full bg-[#303030] text-[#F9EFE3] transition-transform duration-150 hover:scale-105 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:scale-100"
            >
              <ChatSendIcon />
            </button>
          </ChatInputShell>
        </div>
      </div>
    )
  },
)
