import katex from 'katex'
import { useMemo } from 'react'

interface MathTexProps {
  tex: string
  block?: boolean
  className?: string
}

/** Renders a LaTeX expression using KaTeX. */
export function MathTex({ tex, block = false, className = '' }: MathTexProps) {
  const html = useMemo(
    () =>
      katex.renderToString(tex, {
        displayMode: block,
        throwOnError: false,
      }),
    [tex, block],
  )

  return (
    <span
      className={className}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  )
}
