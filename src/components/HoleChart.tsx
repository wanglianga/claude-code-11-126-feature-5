import type { GenOp, HoleFillProblem } from '../domain/holeFill'
import { StitchGlyph } from './StitchGlyph'
import type { DisplaySymbol } from '../domain/types'

interface HoleChartProps {
  problem: HoleFillProblem
  ops: GenOp[]
}

const HOLE = '#3f647d'
const D_TINT = 'rgba(176, 85, 63, 0.2)'
const D_STROKE = '#b0553f'
const PROTECT = '#b58a3c'

function symbolFor(kind: GenOp['kind']): DisplaySymbol {
  if (kind === 'K') return 'knit'
  if (kind === 'P') return 'purl'
  if (kind === 'YO') return 'yo'
  return 'dec'
}

/**
 * Synthesis diagram: old-stitch strip with every hole drawn on its gap, the
 * generated operations above, D consumption bands (×2) and dashed yarn-over
 * links to the gap. Protected stitches are tinted and carry a "受保护→K" badge,
 * so their destination is visible, not implied.
 */
export function HoleChart({ problem, ops }: HoleChartProps) {
  const N = problem.oldCount
  const m = ops.length
  const cellW = N > 40 || m > 40 ? 26 : N > 24 ? 32 : 42
  const pad = 26
  const innerW = Math.max(N + 1, m, 1) * cellW
  const width = innerW + pad * 2
  const oldStep = innerW / (N + 1)
  const outStep = m > 0 ? innerW / m : cellW

  const marginTop = 46
  const outH = cellW
  const yOut = marginTop
  const yBand = yOut + outH
  const bandH = 30
  const yOld = yBand + bandH
  const oldH = Math.max(34, cellW - 6)
  const yGap = yOld - 15
  const yBottom = yOld + oldH
  const height = yBottom + 42

  // Working order left→right: old stitch j (1-based) centred between gaps j-1 and j.
  const stitchXc = (j: number) => pad + (j - 0.5) * oldStep
  const gapX = (g: number) => pad + g * oldStep
  const outXc = (i: number) => pad + (i + 0.5) * outStep

  const hasResult = ops.length > 0

  return (
    <svg
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      role="img"
      aria-label={`镂空合成图解：${N} 根旧针，${problem.holes.length} 个孔，${ops.length} 个操作`}
      style={{ display: 'block' }}
    >
      {/* gap axis: holes sit on their gap between old stitches */}
      <g>
        {problem.holes.map((g) => (
          <g key={`hole-${g}`}>
            <line x1={gapX(g)} y1={yGap} x2={gapX(g)} y2={yOld} stroke={HOLE} strokeWidth={1} strokeDasharray="2 3" />
            <circle cx={gapX(g)} cy={yGap} r={4.5} fill="#fffdf8" stroke={HOLE} strokeWidth={1.6} />
            <text
              x={gapX(g)}
              y={yGap - 7}
              textAnchor="middle"
              fontSize={9}
              fill={HOLE}
              fontFamily="var(--mono)"
            >
              孔{g}
            </text>
          </g>
        ))}
      </g>

      {/* old-stitch strip */}
      <g>
        {Array.from({ length: N }).map((_, idx) => {
          const j = idx + 1
          const isProtected = problem.protectedSet.has(j)
          const x = stitchXc(j) - oldStep / 2 + 1
          return (
            <g key={`old-${j}`}>
              <rect
                x={x}
                y={yOld}
                width={oldStep - 2}
                height={oldH}
                rx={5}
                fill={isProtected ? 'rgba(181,138,60,0.18)' : '#fbf6ec'}
                stroke={isProtected ? PROTECT : '#cdbfa8'}
                strokeWidth={isProtected ? 1.8 : 1}
              />
              <text
                x={x + (oldStep - 2) / 2}
                y={yOld + oldH / 2 + 4}
                textAnchor="middle"
                fontSize={Math.max(9, cellW * 0.3)}
                fill={isProtected ? '#7a5a1e' : '#5a4f45'}
                fontFamily="var(--mono)"
              >
                #{j}
              </text>
            </g>
          )
        })}
      </g>

      {/* consumption bands */}
      {hasResult
        ? ops.map((op) => {
            const xOut = outXc(op.flatIndex)
            const halfOut = Math.min(outStep, cellW) / 2 - 3
            if (op.kind === 'YO') {
              const gx = gapX(op.hole ?? 0)
              return (
                <path
                  key={`band-${op.flatIndex}`}
                  d={`M${xOut - halfOut} ${yBand} L${xOut + halfOut} ${yBand} L${gx + 2} ${yOld} L${gx - 2} ${yOld} Z`}
                  fill="none"
                  stroke={HOLE}
                  strokeWidth={1.2}
                  strokeDasharray="4 3"
                />
              )
            }
            if (op.kind === 'D') {
              const p1 = stitchXc(op.consumedStart + 1)
              const p2 = stitchXc(op.consumedEnd + 1)
              const left = Math.min(p1, p2) - oldStep / 2 + 2
              const right = Math.max(p1, p2) + oldStep / 2 - 2
              return (
                <g key={`band-${op.flatIndex}`}>
                  <path
                    d={`M${xOut - halfOut} ${yBand} L${xOut + halfOut} ${yBand} L${right} ${yOld} L${left} ${yOld} Z`}
                    fill={D_TINT}
                    stroke={D_STROKE}
                    strokeWidth={1.2}
                  />
                  <text x={(left + right) / 2} y={yBand + bandH / 2 + 4} textAnchor="middle" fontSize={10} fill="#7c3726" fontFamily="var(--mono)">
                    ×2
                  </text>
                </g>
              )
            }
            // K (possibly protected)
            const xc = stitchXc(op.consumedStart + 1)
            return (
              <g key={`band-${op.flatIndex}`}>
                <path
                  d={`M${xOut - halfOut} ${yBand} L${xOut + halfOut} ${yBand} L${xc + oldStep / 3} ${yOld} L${xc - oldStep / 3} ${yOld} Z`}
                  fill={op.protectedStitch ? 'rgba(181,138,60,0.18)' : 'rgba(63,100,125,0.1)'}
                  stroke={op.protectedStitch ? PROTECT : '#cdbfa8'}
                  strokeWidth={1}
                />
                {op.protectedStitch ? (
                  <text x={xc} y={yBand + bandH / 2 + 4} textAnchor="middle" fontSize={9} fill="#7a5a1e" fontFamily="var(--mono)">
                    保护→K
                  </text>
                ) : null}
              </g>
            )
          })
        : null}

      {/* output strip */}
      {hasResult
        ? ops.map((op) => {
            const x = outXc(op.flatIndex) - Math.min(outStep, cellW) / 2 + 2
            const w = Math.min(outStep, cellW) - 4
            const headerH = Math.max(11, cellW * 0.3)
            const glyphSize = Math.min(w - 8, outH - headerH - 6)
            return (
              <g key={`out-${op.flatIndex}`}>
                <title>
                  {`第 ${op.flatIndex + 1} 针：${op.kind}` +
                    (op.kind === 'YO'
                      ? `（孔 ${op.hole} 的挂针）`
                      : op.kind === 'D'
                        ? `（消耗旧针 #${op.consumedStart + 1}–#${op.consumedEnd + 1}）`
                        : op.protectedStitch
                          ? `（受保护旧针 #${op.protectedStitch} 织 K）`
                          : `（消耗旧针 #${op.consumedStart + 1}）`)}
                </title>
                <rect x={x} y={yOut} width={w} height={outH} rx={7} fill="#fffefb" stroke={op.kind === 'D' ? D_STROKE : op.kind === 'YO' ? HOLE : '#cdbfa8'} strokeWidth={1} />
                <rect x={x + 1} y={yOut + 1} width={w - 2} height={headerH} rx={6} fill="rgba(205,191,168,0.24)" />
                <text
                  x={x + w / 2}
                  y={yOut + headerH - 2}
                  textAnchor="middle"
                  fontSize={Math.max(8, Math.min(headerH * 0.66, w * 0.5))}
                  fill="#5a4f45"
                  fontFamily="var(--mono)"
                  fontWeight={700}
                >
                  {w > 30 ? `${op.flatIndex + 1} ${op.kind}` : op.kind}
                </text>
                <g transform={`translate(${x + w / 2 - glyphSize / 2}, ${yOut + headerH + 2})`}>
                  <StitchGlyph symbol={symbolFor(op.kind)} size={glyphSize} />
                </g>
              </g>
            )
          })
        : null}

      <text x={pad} y={yOut - 10} fontSize={11} fill="#8a7d70" fontFamily="var(--mono)">
        生成操作（K 下针 · YO 挂针 · D 并针）
      </text>
      <text x={pad} y={yBottom + 18} fontSize={11} fill="#8a7d70" fontFamily="var(--mono)">
        旧针序列 #{'1'}–#{N}（工作顺序左→右）；孔画在旧针间隙上，圆点=YO 位置，×2=并针合并两根旧针
      </text>
      {!hasResult ? (
        <text x={pad} y={height - 6} fontSize={11} fill="#a83327" fontFamily="var(--mono)">
          暂无已证最优结果，仅显示孔位与旧针。
        </text>
      ) : null}
    </svg>
  )
}
