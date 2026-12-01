import type { RowComputation } from '../domain/types'
import { chartDirection, displaySymbol, faceLabel, pathLabel, SYMBOL_LABEL, STITCH_SPEC } from '../domain/stitches'
import { StitchGlyph } from './StitchGlyph'

interface ChartProps {
  row: RowComputation
  /** Number of confirmed operations. Cells below are "done"; the one at this index is "current". */
  confirmed?: number
  onSelectOp?: (flatIndex: number) => void
  maxCells?: number
}

const COLOR_DONE = '#4f7a4a'
const COLOR_CURRENT = '#b0553f'

function bandTint(index: number, active: boolean): { fill: string; stroke: string } {
  if (active) return { fill: 'rgba(176, 85, 63, 0.22)', stroke: '#b0553f' }
  const palette = [
    { fill: 'rgba(181, 138, 60, 0.16)', stroke: 'rgba(181, 138, 60, 0.55)' },
    { fill: 'rgba(63, 100, 125, 0.14)', stroke: 'rgba(63, 100, 125, 0.5)' },
    { fill: 'rgba(95, 122, 90, 0.14)', stroke: 'rgba(95, 122, 90, 0.5)' },
  ]
  return palette[index % palette.length]
}

export function Chart({ row, confirmed = 0, onSelectOp, maxCells = 900 }: ChartProps) {
  const ops = row.ops
  const face = row.face
  const dir = chartDirection(face)
  const n = row.oldCount
  const m = ops.length
  const truncated = m > maxCells
  const shownOps = truncated ? ops.slice(0, maxCells) : ops

  const cellW = m > 60 || n > 60 ? 32 : m > 30 || n > 30 ? 40 : 50
  const pad = 26
  const innerW = Math.max(n, m, 1) * cellW
  const width = innerW + pad * 2
  const outStep = m > 0 ? innerW / m : cellW
  const oldStep = n > 0 ? innerW / n : cellW

  const marginTop = 52
  const outH = cellW
  const yOut = marginTop
  const yBand = yOut + outH
  const bandH = 34
  const yOld = yBand + bandH
  const oldH = Math.max(34, cellW - 8)
  const yBottom = yOld + oldH
  const height = yBottom + 40

  // Physical column for an old-stitch working index. RS works right-to-left.
  const oldPhys = (j: number) => (dir === 'rtl' ? n - 1 - j : j)
  const outPhys = (i: number) => (dir === 'rtl' ? m - 1 - i : i)
  const oldXc = (j: number) => pad + (oldPhys(j) + 0.5) * oldStep
  const outXc = (i: number) => pad + (outPhys(i) + 0.5) * outStep

  const gapX = (workingIndex: number) => {
    // Boundary between old stitch workingIndex-1 and workingIndex.
    if (n === 0) return pad + innerW / 2
    const j = workingIndex
    if (dir === 'rtl') {
      // working order right-to-left: gap before stitch j is at its right edge region
      return pad + (n - j) * oldStep
    }
    return pad + j * oldStep
  }

  const arrowY = marginTop - 24
  const arrowPath =
    dir === 'rtl'
      ? `M${pad + innerW - 6} ${arrowY} L${pad + 6} ${arrowY}`
      : `M${pad + 6} ${arrowY} L${pad + innerW - 6} ${arrowY}`
  // Arrowhead apex sits at the reading end; the two base corners trail behind it.
  const arrowHead =
    dir === 'rtl'
      ? // points left: apex at far left, base to its right
        `M${pad + 6} ${arrowY} L${pad + 17} ${arrowY - 6} L${pad + 17} ${arrowY + 6} Z`
      : // points right: apex at far right, base to its left
        `M${pad + innerW - 6} ${arrowY} L${pad + innerW - 17} ${arrowY - 6} L${pad + innerW - 17} ${arrowY + 6} Z`

  if (m === 0) {
    return (
      <div className="empty-state">
        这一行还没有任何操作。
      </div>
    )
  }

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`第 ${row.rowIndex + 1} 行 ${faceLabel(face)} 图解，${dir === 'rtl' ? '从右往左' : '从左往右'}读，共 ${m} 个操作`}
      style={{ display: 'block' }}
    >
      <defs>
        <marker id="chartArrow" markerWidth="4" markerHeight="4" refX="2" refY="2" orient="auto">
          <path d="M0,0 L4,2 L0,4 Z" fill="#8a7d70" />
        </marker>
      </defs>

      {/* Reading-direction arrow + label */}
      <g>
        <path d={arrowPath} stroke="#8a7d70" strokeWidth={1.4} strokeDasharray="3 4" fill="none" />
        <path d={arrowHead} fill="#8a7d70" />
        <text
          x={width / 2}
          y={marginTop - 30}
          textAnchor="middle"
          fontSize={12}
          fill="#6f6459"
          fontFamily="var(--mono)"
        >
          {faceLabel(face)} · {dir === 'rtl' ? '从右往左读 ←' : '从左往右读 →'}
        </text>
      </g>

      {/* Old-stitch strip (bottom) */}
      <g>
        {Array.from({ length: n }).map((_, j) => {
          const x = oldXc(j) - oldStep / 2 + 2
          const consumedByDone = j < doneConsumedMax(shownOps, confirmed)
          const inCurrent = currentOldRange(shownOps, confirmed)
          const isCurrentRange = inCurrent && j >= inCurrent[0] && j <= inCurrent[1]
          const fill = isCurrentRange
            ? 'rgba(176,85,63,0.18)'
            : consumedByDone
              ? 'rgba(79,122,74,0.13)'
              : '#fbf6ec'
          return (
            <g key={`old-${j}`}>
              <rect
                x={x}
                y={yOld}
                width={oldStep - 4}
                height={oldH}
                rx={5}
                fill={fill}
                stroke={isCurrentRange ? '#b0553f' : '#cdbfa8'}
                strokeWidth={isCurrentRange ? 1.6 : 1}
              />
              <text
                x={x + (oldStep - 4) / 2}
                y={yOld + oldH / 2 + 4}
                textAnchor="middle"
                fontSize={Math.max(9, cellW * 0.24)}
                fill={isCurrentRange ? '#7c3726' : '#5a4f45'}
                fontFamily="var(--mono)"
              >
                #{j + 1}
              </text>
            </g>
          )
        })}
      </g>

      {/* Consumption bands */}
      <g>
        {shownOps.map((op, i) => {
          const active = i === confirmed
          const done = i < confirmed
          const tint = bandTint(i, active)
          const xOut = outXc(i)
          const halfOut = Math.min(outStep, cellW) / 2 - 3
          if (op.consume === 0) {
            const gx = gapX(op.consumedStart)
            return (
              <g key={`band-${op.flatIndex}`} opacity={done ? 0.5 : 1}>
                <path
                  d={`M${xOut - halfOut} ${yBand} L${xOut + halfOut} ${yBand} L${gx + 2} ${yOld} L${gx - 2} ${yOld} Z`}
                  fill="none"
                  stroke={active ? COLOR_CURRENT : '#b9a98f'}
                  strokeWidth={active ? 1.8 : 1.1}
                  strokeDasharray="4 3"
                />
                <circle cx={gx} cy={yOld - 6} r={3.5} fill={active ? COLOR_CURRENT : '#c9bda6'} />
              </g>
            )
          }
          const p1 = oldXc(op.consumedStart)
          const p2 = oldXc(op.consumedEnd)
          const left = Math.min(p1, p2) - oldStep / 2 + 3
          const right = Math.max(p1, p2) + oldStep / 2 - 3
          return (
            <g key={`band-${op.flatIndex}`} opacity={done ? 0.42 : 1}>
              <path
                d={`M${xOut - halfOut} ${yBand} L${xOut + halfOut} ${yBand} L${right} ${yOld} L${left} ${yOld} Z`}
                fill={tint.fill}
                stroke={tint.stroke}
                strokeWidth={active ? 1.8 : 1}
              />
              {op.consume > 1 ? (
                <text
                  x={(left + right) / 2}
                  y={yBand + bandH / 2 + 4}
                  textAnchor="middle"
                  fontSize={10}
                  fill={active ? '#7c3726' : '#6f6459'}
                  fontFamily="var(--mono)"
                >
                  ×{op.consume}
                </text>
              ) : null}
            </g>
          )
        })}
      </g>

      {/* Output strip (top) */}
      <g>
        {shownOps.map((op, i) => {
          const active = i === confirmed
          const done = i < confirmed
          const symbol = displaySymbol(face, op.kind)
          const x = outXc(i) - Math.min(outStep, cellW) / 2 + 2
          const w = Math.min(outStep, cellW) - 4
          const headerH = Math.max(12, cellW * 0.32)
          const glyphSize = Math.min(w - 8, outH - headerH - 6)
          const kindLabel = op.kind
          return (
            <g
              key={`out-${op.flatIndex}`}
              onClick={onSelectOp ? () => onSelectOp(op.flatIndex) : undefined}
              style={onSelectOp ? { cursor: 'pointer' } : undefined}
            >
              <title>
                {`第 ${op.flatIndex + 1} 针：${STITCH_SPEC[op.kind].name} ${op.kind}` +
                  `（${SYMBOL_LABEL[symbol]}，${pathLabel(op.path)}，` +
                  `${op.consume === 0 ? '不消耗旧针' : `消耗旧针 #${op.consumedStart + 1}${op.consumedEnd > op.consumedStart ? `–#${op.consumedEnd + 1}` : ''}`}）`}
              </title>
              <rect
                x={x}
                y={yOut}
                width={w}
                height={outH}
                rx={7}
                fill={active ? 'rgba(176,85,63,0.1)' : done ? 'rgba(79,122,74,0.08)' : '#fffefb'}
                stroke={active ? COLOR_CURRENT : done ? COLOR_DONE : '#cdbfa8'}
                strokeWidth={active ? 2.2 : 1}
              />
              {/* header band carries the op index + kind */}
              <rect
                x={x + 1}
                y={yOut + 1}
                width={w - 2}
                height={headerH}
                rx={6}
                fill={
                  active
                    ? 'rgba(176,85,63,0.18)'
                    : done
                      ? 'rgba(79,122,74,0.16)'
                      : 'rgba(205,191,168,0.28)'
                }
              />
              <text
                x={x + w / 2}
                y={yOut + headerH - Math.max(1, headerH * 0.18)}
                textAnchor="middle"
                fontSize={Math.max(8, Math.min(headerH * 0.66, w * 0.4))}
                fill={active ? '#7c3726' : done ? COLOR_DONE : '#5a4f45'}
                fontFamily="var(--mono)"
                fontWeight={700}
              >
                {op.flatIndex + 1}
                {w > 32 ? ` ${kindLabel}` : ''}
              </text>
              <g transform={`translate(${x + w / 2 - glyphSize / 2}, ${yOut + headerH + 2})`}>
                <StitchGlyph symbol={symbol} size={glyphSize} />
              </g>
              {done ? (
                <text x={x + w - 4} y={yOut + headerH + 11} textAnchor="end" fontSize={10} fill={COLOR_DONE} fontWeight={700}>
                  ✓
                </text>
              ) : null}
            </g>
          )
        })}
      </g>

      {/* Captions */}
      <text x={pad} y={yOut - 10} fontSize={11} fill="#8a7d70" fontFamily="var(--mono)">
        产出的新针（每格一次操作，编号＝本行第几针）
      </text>
      <text x={pad} y={yBottom + 18} fontSize={11} fill="#8a7d70" fontFamily="var(--mono)">
        旧针序列（进入本行 {n} 针，按工作顺序编号 {dir === 'rtl' ? '#1 在最右' : '#1 在最左'}）
      </text>

      {truncated ? (
        <text x={pad} y={height - 4} fontSize={11} fill="#a83327" fontFamily="var(--mono)">
          操作过多，仅显示前 {maxCells} 个，共 {m} 个
        </text>
      ) : null}
    </svg>
  )
}

function doneConsumedMax(ops: RowComputation['ops'], confirmed: number): number {
  let max = 0
  for (let i = 0; i < confirmed && i < ops.length; i += 1) {
    if (ops[i].consume > 0) max = Math.max(max, ops[i].consumedEnd + 1)
  }
  return max
}

function currentOldRange(ops: RowComputation['ops'], confirmed: number): [number, number] | null {
  const op = ops[confirmed]
  if (!op || op.consume === 0) return null
  return [op.consumedStart, op.consumedEnd]
}
