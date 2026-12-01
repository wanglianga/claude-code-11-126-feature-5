import type { DisplaySymbol, StitchKind } from '../domain/types'

interface GlyphProps {
  symbol: DisplaySymbol
  size?: number
  title?: string
}

/** Lace-chart symbols drawn as inline SVG so they scale crisply in the chart. */
export function StitchGlyph({ symbol, size = 22, title }: GlyphProps) {
  const half = size / 2
  const stroke = size >= 20 ? 1.6 : 1.3
  const common = {
    stroke: '#3a3129',
    strokeWidth: stroke,
    fill: 'none',
    strokeLinecap: 'round' as const,
    strokeLinejoin: 'round' as const,
  }
  let shape: React.ReactNode = null
  switch (symbol) {
    case 'knit':
      // Vertical oval / knit st: two slanting lines forming a "V" + stem
      shape = (
        <>
          <path d={`M${half} ${size * 0.2} L${size * 0.72} ${size * 0.5} L${half} ${size * 0.8} L${size * 0.28} ${size * 0.5} Z`} {...common} />
        </>
      )
      break
    case 'purl':
      // Horizontal bar with a small tick: purl bump
      shape = (
        <>
          <line x1={size * 0.22} y1={size * 0.5} x2={size * 0.78} y2={size * 0.5} {...common} />
          <path d={`M${size * 0.34} ${size * 0.5} L${size * 0.5} ${size * 0.34} L${size * 0.66} ${size * 0.5}`} {...common} />
        </>
      )
      break
    case 'yo':
      // Hollow circle: yarn over
      shape = (
        <>
          <circle cx={half} cy={half} r={size * 0.22} {...common} />
        </>
      )
      break
    case 'dec':
      // Right-leaning decrease: a triangle/arrow pointing right
      shape = (
        <>
          <path d={`M${size * 0.26} ${size * 0.24} L${size * 0.72} ${half} L${size * 0.26} ${size * 0.76}`} {...common} />
          <line x1={size * 0.22} y1={size * 0.5} x2={size * 0.42} y2={size * 0.5} {...common} />
        </>
      )
      break
  }
  return (
    <svg
      className="glyph"
      width={size}
      height={size}
      viewBox={`0 0 ${size} ${size}`}
      role={title ? 'img' : undefined}
      aria-hidden={title ? undefined : true}
      aria-label={title}
    >
      {title ? <title>{title}</title> : null}
      {shape}
    </svg>
  )
}

const KIND_TO_SYMBOL_RS: Record<StitchKind, DisplaySymbol> = {
  K: 'knit',
  P: 'purl',
  YO: 'yo',
  D: 'dec',
}

/** Glyph for a stitch kind assuming it is shown worked on a right-side row. */
export function StitchKindGlyph({ kind, size = 22 }: { kind: StitchKind; size?: number }) {
  return <StitchGlyph symbol={KIND_TO_SYMBOL_RS[kind]} size={size} />
}
