import React, { useEffect, useMemo, useRef, useState } from 'react';

function useContainerWidth(defaultWidth = 600): [React.RefObject<HTMLDivElement | null>, number] {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(defaultWidth);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      const next = Math.round(el.getBoundingClientRect().width);
      if (next > 80) setWidth(next);
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return [ref, width];
}

function niceTicks(minVal: number, maxVal: number, count = 4): number[] {
  if (!Number.isFinite(minVal) || !Number.isFinite(maxVal)) return [0, 100];
  let lo = minVal;
  let hi = maxVal;
  if (lo === hi) {
    lo = lo === 0 ? 0 : lo - Math.abs(lo) * 0.2;
    hi = hi === 0 ? 100 : hi + Math.abs(hi) * 0.2;
  }
  const range = hi - lo;
  const rawStep = range / Math.max(1, count);
  const mag = Math.pow(10, Math.floor(Math.log10(rawStep || 1)));
  const norm = rawStep / mag;
  const niceNorm = norm <= 1 ? 1 : norm <= 2 ? 2 : norm <= 5 ? 5 : 10;
  const step = niceNorm * mag;
  const start = Math.floor(lo / step) * step;
  const end = Math.ceil(hi / step) * step;
  const ticks: number[] = [];
  for (let v = start; v <= end + step * 0.001; v += step) {
    ticks.push(Math.round(v * 1000) / 1000);
    if (ticks.length > 10) break;
  }
  return ticks.length >= 2 ? ticks : [lo, hi];
}

function clamp(v: number, lo: number, hi: number): number {
  return Math.max(lo, Math.min(hi, v));
}

export interface BarSeriesConfig<T> {
  key: keyof T & string;
  name: string;
  color: string;
  stackId?: string;
  getColor?: (row: T) => string;
  getOpacity?: (row: T) => number;
}

export interface SvgBarChartProps<T extends object> {
  data: T[];
  xKey: keyof T & string;
  bars: BarSeriesConfig<T>[];
  yFormatter?: (val: number) => string;
  tooltipFormatter?: (val: number, seriesName: string) => string;
  renderTooltip?: (row: T) => React.ReactNode;
  onBarClick?: (row: T, index: number) => void;
  showLegend?: boolean;
  referenceZero?: boolean;
  maxBarWidth?: number;
  height?: number;
}

export function SvgBarChart<T extends object>({
  data,
  xKey,
  bars,
  yFormatter = (v) => String(v),
  tooltipFormatter,
  renderTooltip,
  onBarClick,
  showLegend = false,
  referenceZero = false,
  maxBarWidth = 44,
  height = 260,
}: SvgBarChartProps<T>) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [containerRef, measuredW] = useContainerWidth(600);

  const vbW = Math.max(260, measuredW);
  const vbH = Math.max(150, height);
  const padL = 56;
  const padR = 14;
  const padT = 14;
  const padB = 28;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const { stackGroups, minY, maxY, ticks } = useMemo(() => {
    const groups: BarSeriesConfig<T>[][] = [];
    const stackMap = new Map<string, BarSeriesConfig<T>[]>();
    for (const b of bars) {
      if (b.stackId) {
        let arr = stackMap.get(b.stackId);
        if (!arr) {
          arr = [];
          stackMap.set(b.stackId, arr);
          groups.push(arr);
        }
        arr.push(b);
      } else {
        groups.push([b]);
      }
    }

    let minVal = 0;
    let maxVal = 0;
    for (const row of data) {
      for (const g of groups) {
        if (g.length > 1) {
          let posSum = 0;
          let negSum = 0;
          for (const b of g) {
            const v = Number((row as Record<string, unknown>)[b.key] ?? 0);
            if (v >= 0) posSum += v;
            else negSum += v;
          }
          if (posSum > maxVal) maxVal = posSum;
          if (negSum < minVal) minVal = negSum;
        } else {
          const v = Number((row as Record<string, unknown>)[g[0].key] ?? 0);
          if (v > maxVal) maxVal = v;
          if (v < minVal) minVal = v;
        }
      }
    }
    if (maxVal === 0 && minVal === 0) maxVal = 10;
    const t = niceTicks(minVal, maxVal, 4);
    return {
      stackGroups: groups,
      minY: t[0],
      maxY: t[t.length - 1],
      ticks: t,
    };
  }, [data, bars]);

  const yScale = (v: number) => {
    const span = maxY - minY || 1;
    return padT + plotH - ((v - minY) / span) * plotH;
  };
  const zeroY = yScale(0);
  const slotW = data.length > 0 ? plotW / data.length : plotW;
  const groupCount = Math.max(1, stackGroups.length);
  const barGap = groupCount > 1 ? 3 : 0;
  const rawBarW = (slotW * 0.72 - barGap * (groupCount - 1)) / groupCount;
  const barW = clamp(rawBarW, Math.min(3, slotW / groupCount), maxBarWidth);
  const totalGroupW = barW * groupCount + barGap * (groupCount - 1);

  const hoveredRow = hoveredIdx !== null ? data[hoveredIdx] : null;
  const hoveredLeftPct =
    hoveredIdx !== null && data.length > 0
      ? clamp(((padL + (hoveredIdx + 0.5) * slotW) / vbW) * 100, 14, 86)
      : 50;

  return (
    <div className="w-full h-full flex flex-col">
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <svg
          viewBox={`0 0 ${vbW} ${vbH}`}
          className="w-full h-full overflow-visible select-none"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Horizontal grid & Y labels */}
          {ticks.map((t) => {
            const y = yScale(t);
            return (
              <g key={t}>
                <line
                  x1={padL}
                  x2={vbW - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                <text
                  x={padL - 8}
                  y={y + 3.5}
                  textAnchor="end"
                  fontSize={10.5}
                  fill="var(--text-muted)"
                >
                  {yFormatter(t)}
                </text>
              </g>
            );
          })}

          {(referenceZero || minY < 0) && (
            <line
              x1={padL}
              x2={vbW - padR}
              y1={zeroY}
              y2={zeroY}
              stroke="var(--border-strong)"
              strokeDasharray="3 3"
              strokeWidth={1.2}
            />
          )}

          {/* Hover band */}
          {hoveredIdx !== null && (
            <rect
              x={padL + hoveredIdx * slotW + 2}
              y={padT}
              width={Math.max(4, slotW - 4)}
              height={plotH}
              fill="var(--accent-soft)"
              rx={4}
            />
          )}

          {/* Bars */}
          {data.map((row, idx) => {
            const centerX = padL + (idx + 0.5) * slotW;
            const startX = centerX - totalGroupW / 2;
            const xLabel = String((row as Record<string, unknown>)[xKey] ?? '');

            return (
              <g
                key={idx}
                style={{ cursor: onBarClick ? 'pointer' : 'default' }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onClick={() => onBarClick?.(row, idx)}
              >
                {/* Invisible hit target for easy hovering */}
                <rect
                  x={padL + idx * slotW}
                  y={padT}
                  width={slotW}
                  height={plotH + padB}
                  fill="transparent"
                />

                {stackGroups.map((group, gIdx) => {
                  const x = startX + gIdx * (barW + barGap);
                  let posAcc = 0;
                  let negAcc = 0;
                  return (
                    <g key={gIdx}>
                      {group.map((bar, bIdx) => {
                        const val = Number((row as Record<string, unknown>)[bar.key] ?? 0);
                        if (!Number.isFinite(val) || val === 0) return null;
                        const fill = bar.getColor ? bar.getColor(row) : bar.color;
                        const opacity = bar.getOpacity ? bar.getOpacity(row) : 1;

                        let yTop: number;
                        let yBot: number;
                        if (group.length > 1) {
                          if (val >= 0) {
                            yBot = yScale(posAcc);
                            posAcc += val;
                            yTop = yScale(posAcc);
                          } else {
                            yTop = yScale(negAcc);
                            negAcc += val;
                            yBot = yScale(negAcc);
                          }
                        } else {
                          yTop = val >= 0 ? yScale(val) : zeroY;
                          yBot = val >= 0 ? zeroY : yScale(val);
                        }
                        const rectH = Math.max(1.5, Math.abs(yBot - yTop));
                        const isTopPiece = bIdx === group.length - 1;
                        return (
                          <rect
                            key={bar.key}
                            x={x}
                            y={Math.min(yTop, yBot)}
                            width={barW}
                            height={rectH}
                            rx={isTopPiece ? 3 : 0}
                            fill={fill}
                            fillOpacity={opacity}
                          />
                        );
                      })}
                    </g>
                  );
                })}

                <text
                  x={centerX}
                  y={vbH - 8}
                  textAnchor="middle"
                  fontSize={11}
                  fontWeight={600}
                  fill="var(--text-secondary)"
                >
                  {xLabel.length > 14 ? `${xLabel.slice(0, 12)}…` : xLabel}
                </text>
              </g>
            );
          })}
        </svg>

        {hoveredRow && (
          <div
            className="pointer-events-none absolute top-2 z-20 -translate-x-1/2"
            style={{ left: `${hoveredLeftPct}%` }}
          >
            {renderTooltip ? (
              renderTooltip(hoveredRow)
            ) : (
              <div
                className="rounded-xl border px-3 py-2 shadow-lg text-xs min-w-[160px]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div className="font-bold mb-1">
                  {String((hoveredRow as Record<string, unknown>)[xKey] ?? '')}
                </div>
                {bars.map((b) => {
                  const v = Number((hoveredRow as Record<string, unknown>)[b.key] ?? 0);
                  return (
                    <div key={b.key} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                        <span className="w-2 h-2 rounded-xs shrink-0" style={{ backgroundColor: b.color }} />
                        <span>{b.name}</span>
                      </span>
                      <span className="font-mono-num font-semibold">
                        {tooltipFormatter ? tooltipFormatter(v, b.name) : yFormatter(v)}
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {showLegend && bars.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-2 text-[11px]">
          {bars.map((b) => (
            <span key={b.key} className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="w-2.5 h-2.5 rounded-xs shrink-0" style={{ backgroundColor: b.color }} />
              <span>{b.name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export interface LineSeriesConfig<T> {
  key: keyof T & string;
  name: string;
  color: string;
  axis?: 'left' | 'right';
  dashed?: boolean;
  dotRadius?: number;
}

export interface LineReferenceSpec {
  y: number;
  axis?: 'left' | 'right';
  color: string;
  label?: string;
  dashed?: boolean;
}

export interface SvgLineChartProps<T extends object> {
  data: T[];
  xKey: keyof T & string;
  series: LineSeriesConfig<T>[];
  leftFormatter?: (val: number) => string;
  rightFormatter?: (val: number) => string;
  leftDomain?: [number, number];
  referenceLines?: LineReferenceSpec[];
  renderTooltip?: (row: T) => React.ReactNode;
  showLegend?: boolean;
  height?: number;
}

export function SvgLineChart<T extends object>({
  data,
  xKey,
  series,
  leftFormatter = (v) => String(v),
  rightFormatter = (v) => `${v}%`,
  leftDomain,
  referenceLines = [],
  renderTooltip,
  showLegend = false,
  height = 260,
}: SvgLineChartProps<T>) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [containerRef, measuredW] = useContainerWidth(600);

  const hasRightAxis = series.some((s) => s.axis === 'right');
  const hasLeftAxis = series.some((s) => (s.axis ?? 'left') === 'left');

  const vbW = Math.max(260, measuredW);
  const vbH = Math.max(145, height);
  const padL = hasLeftAxis ? 54 : 18;
  const padR = hasRightAxis ? 46 : 18;
  const padT = 16;
  const padB = 26;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const { leftTicks, rightTicks, leftMin, leftMax, rightMin, rightMax } = useMemo(() => {
    const computeAxis = (axis: 'left' | 'right', fixedDomain?: [number, number]) => {
      if (fixedDomain) {
        const t = niceTicks(fixedDomain[0], fixedDomain[1], 4);
        return { ticks: t, min: fixedDomain[0], max: fixedDomain[1] };
      }
      const vals: number[] = [];
      for (const row of data) {
        for (const s of series) {
          if ((s.axis ?? 'left') === axis) {
            const v = Number((row as Record<string, unknown>)[s.key]);
            if (Number.isFinite(v)) vals.push(v);
          }
        }
      }
      for (const r of referenceLines) {
        if ((r.axis ?? 'left') === axis) vals.push(r.y);
      }
      if (vals.length === 0) return { ticks: [0, 100], min: 0, max: 100 };
      const lo = Math.min(...vals);
      const hi = Math.max(...vals);
      const pad = (hi - lo || Math.abs(hi) || 10) * 0.08;
      const t = niceTicks(lo - (lo < 0 ? pad : 0), hi + pad, 4);
      return { ticks: t, min: t[0], max: t[t.length - 1] };
    };

    const left = computeAxis('left', leftDomain);
    const right = computeAxis('right');
    return {
      leftTicks: left.ticks,
      leftMin: left.min,
      leftMax: left.max,
      rightTicks: right.ticks,
      rightMin: right.min,
      rightMax: right.max,
    };
  }, [data, series, referenceLines, leftDomain]);

  const xAt = (idx: number) => {
    if (data.length <= 1) return padL + plotW / 2;
    return padL + (idx / (data.length - 1)) * plotW;
  };
  const yAt = (val: number, axis: 'left' | 'right' = 'left') => {
    const min = axis === 'right' ? rightMin : leftMin;
    const max = axis === 'right' ? rightMax : leftMax;
    const span = max - min || 1;
    return padT + plotH - ((val - min) / span) * plotH;
  };

  const hoveredRow = hoveredIdx !== null ? data[hoveredIdx] : null;
  const hoveredLeftPct =
    hoveredIdx !== null && data.length > 0
      ? clamp((xAt(hoveredIdx) / vbW) * 100, 16, 84)
      : 50;

  return (
    <div className="w-full h-full flex flex-col">
      <div ref={containerRef} className="relative flex-1 min-h-0 w-full">
        <svg
          viewBox={`0 0 ${vbW} ${vbH}`}
          className="w-full h-full overflow-visible select-none"
          onMouseLeave={() => setHoveredIdx(null)}
        >
          {/* Grid & Left Y ticks */}
          {(hasLeftAxis ? leftTicks : rightTicks).map((t) => {
            const y = yAt(t, hasLeftAxis ? 'left' : 'right');
            return (
              <g key={`l-${t}`}>
                <line
                  x1={padL}
                  x2={vbW - padR}
                  y1={y}
                  y2={y}
                  stroke="var(--border-subtle)"
                  strokeDasharray="3 3"
                  strokeWidth={1}
                />
                {hasLeftAxis && (
                  <text
                    x={padL - 8}
                    y={y + 3.5}
                    textAnchor="end"
                    fontSize={10.5}
                    fill="var(--text-muted)"
                  >
                    {leftFormatter(t)}
                  </text>
                )}
              </g>
            );
          })}

          {/* Right Y ticks */}
          {hasRightAxis &&
            rightTicks.map((t) => {
              const y = yAt(t, 'right');
              return (
                <text
                  key={`r-${t}`}
                  x={vbW - padR + 6}
                  y={y + 3.5}
                  textAnchor="start"
                  fontSize={10.5}
                  fill="var(--text-muted)"
                >
                  {rightFormatter(t)}
                </text>
              );
            })}

          {/* Reference Lines */}
          {referenceLines.map((ref, idx) => {
            const y = yAt(ref.y, ref.axis ?? 'left');
            if (y < padT - 4 || y > padT + plotH + 4) return null;
            return (
              <g key={`ref-${idx}`}>
                <line
                  x1={padL}
                  x2={vbW - padR}
                  y1={y}
                  y2={y}
                  stroke={ref.color}
                  strokeDasharray={ref.dashed === false ? undefined : '4 4'}
                  strokeWidth={1.2}
                />
                {ref.label && (
                  <text
                    x={vbW - padR - 4}
                    y={y - 4}
                    textAnchor="end"
                    fontSize={9.5}
                    fontWeight={600}
                    fill={ref.color}
                  >
                    {ref.label}
                  </text>
                )}
              </g>
            );
          })}

          {/* Hover vertical hairline */}
          {hoveredIdx !== null && (
            <line
              x1={xAt(hoveredIdx)}
              x2={xAt(hoveredIdx)}
              y1={padT}
              y2={padT + plotH}
              stroke="var(--border-strong)"
              strokeDasharray="3 3"
              strokeWidth={1}
            />
          )}

          {/* Series paths & points */}
          {series.map((s) => {
            const pts = data.map((row, idx) => {
              const val = Number((row as Record<string, unknown>)[s.key] ?? 0);
              return { x: xAt(idx), y: yAt(val, s.axis ?? 'left'), val };
            });
            const pathD = pts
              .map((p, idx) => `${idx === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`)
              .join(' ');
            const r = s.dotRadius ?? 3.8;
            return (
              <g key={s.key}>
                {pts.length > 1 && (
                  <path
                    d={pathD}
                    fill="none"
                    stroke={s.color}
                    strokeWidth={2.4}
                    strokeDasharray={s.dashed ? '5 4' : undefined}
                    strokeLinejoin="round"
                    strokeLinecap="round"
                  />
                )}
                {pts.map((p, idx) => (
                  <circle
                    key={idx}
                    cx={p.x}
                    cy={p.y}
                    r={hoveredIdx === idx ? r + 2 : r}
                    fill={s.color}
                    stroke="#FFFFFF"
                    strokeWidth={1.6}
                  />
                ))}
              </g>
            );
          })}

          {/* X-axis labels & hover hit zones */}
          {data.map((row, idx) => {
            const cx = xAt(idx);
            const sliceW = data.length > 1 ? plotW / (data.length - 1) : plotW;
            const label = String((row as Record<string, unknown>)[xKey] ?? '');
            return (
              <g key={idx} onMouseEnter={() => setHoveredIdx(idx)}>
                <rect
                  x={cx - sliceW / 2}
                  y={padT}
                  width={sliceW}
                  height={plotH + padB}
                  fill="transparent"
                />
                <text
                  x={cx}
                  y={vbH - 6}
                  textAnchor="middle"
                  fontSize={10.5}
                  fontWeight={600}
                  fill="var(--text-secondary)"
                >
                  {label}
                </text>
              </g>
            );
          })}
        </svg>

        {hoveredRow && (
          <div
            className="pointer-events-none absolute top-2 z-20 -translate-x-1/2"
            style={{ left: `${hoveredLeftPct}%` }}
          >
            {renderTooltip ? (
              renderTooltip(hoveredRow)
            ) : (
              <div
                className="rounded-xl border px-3 py-2 shadow-lg text-xs min-w-[165px]"
                style={{
                  backgroundColor: 'var(--bg-surface)',
                  borderColor: 'var(--border-strong)',
                }}
              >
                <div className="font-bold mb-1">
                  {String((hoveredRow as Record<string, unknown>)[xKey] ?? '')}
                </div>
                {series.map((s) => {
                  const v = Number((hoveredRow as Record<string, unknown>)[s.key] ?? 0);
                  const fmt = s.axis === 'right' ? rightFormatter(v) : leftFormatter(v);
                  return (
                    <div key={s.key} className="flex items-center justify-between gap-3">
                      <span className="flex items-center gap-1.5" style={{ color: 'var(--text-muted)' }}>
                        <span className="w-2 h-2 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
                        <span>{s.name}</span>
                      </span>
                      <span className="font-mono-num font-semibold">{fmt}</span>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>

      {showLegend && series.length > 0 && (
        <div className="flex flex-wrap items-center justify-center gap-x-4 gap-y-1 pt-2 text-[11px]">
          {series.map((s) => (
            <span key={s.key} className="inline-flex items-center gap-1.5" style={{ color: 'var(--text-secondary)' }}>
              <span className="w-3 h-0.5 rounded-full shrink-0" style={{ backgroundColor: s.color }} />
              <span>{s.name}</span>
            </span>
          ))}
        </div>
      )}
    </div>
  );
}

export interface SvgScatterChartProps<T extends object> {
  data: T[];
  xKey: keyof T & string;
  yKey: keyof T & string;
  zKey?: keyof T & string;
  labelKey: keyof T & string;
  getColor: (row: T) => string;
  xFormatter?: (val: number) => string;
  yFormatter?: (val: number) => string;
  referenceX?: { value: number; label?: string; color?: string };
  referenceY?: Array<{ value: number; label?: string; color?: string }>;
  renderTooltip?: (row: T) => React.ReactNode;
  onPointClick?: (row: T) => void;
  height?: number;
}

export function SvgScatterChart<T extends object>({
  data,
  xKey,
  yKey,
  zKey,
  labelKey,
  getColor,
  xFormatter = (v) => String(v),
  yFormatter = (v) => `${v}%`,
  referenceX,
  referenceY = [],
  renderTooltip,
  onPointClick,
  height = 245,
}: SvgScatterChartProps<T>) {
  const [hoveredIdx, setHoveredIdx] = useState<number | null>(null);
  const [containerRef, measuredW] = useContainerWidth(560);

  const vbW = Math.max(260, measuredW);
  const vbH = Math.max(180, height);
  const padL = 50;
  const padR = 24;
  const padT = 22;
  const padB = 28;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const { xTicks, yTicks, xMin, xMax, yMin, yMax, zMin, zMax } = useMemo(() => {
    const xs = data.map((d) => Number((d as Record<string, unknown>)[xKey] ?? 0));
    const ys = data.map((d) => Number((d as Record<string, unknown>)[yKey] ?? 0));
    const zs = zKey
      ? data.map((d) => Number((d as Record<string, unknown>)[zKey] ?? 1))
      : [1];
    if (referenceX) xs.push(referenceX.value);
    for (const r of referenceY) ys.push(r.value);

    const xt = niceTicks(Math.min(0, ...xs), Math.max(10, ...xs) * 1.12, 4);
    const yt = niceTicks(Math.min(...ys, 0) - 5, Math.max(...ys, 25) + 8, 4);
    return {
      xTicks: xt,
      yTicks: yt,
      xMin: xt[0],
      xMax: xt[xt.length - 1],
      yMin: yt[0],
      yMax: yt[yt.length - 1],
      zMin: Math.min(...zs),
      zMax: Math.max(...zs),
    };
  }, [data, xKey, yKey, zKey, referenceX, referenceY]);

  const xAt = (v: number) => padL + ((v - xMin) / (xMax - xMin || 1)) * plotW;
  const yAt = (v: number) => padT + plotH - ((v - yMin) / (yMax - yMin || 1)) * plotH;
  const rAt = (z: number) => {
    if (!zKey || zMax === zMin) return 8;
    const norm = (z - zMin) / (zMax - zMin);
    return 6.5 + norm * 8.5;
  };

  const hoveredRow = hoveredIdx !== null ? data[hoveredIdx] : null;
  const hoveredLeftPct =
    hoveredRow
      ? clamp((xAt(Number((hoveredRow as Record<string, unknown>)[xKey] ?? 0)) / vbW) * 100, 18, 82)
      : 50;

  return (
    <div ref={containerRef} className="relative w-full h-full">
      <svg
        viewBox={`0 0 ${vbW} ${vbH}`}
        className="w-full h-full overflow-visible select-none"
        onMouseLeave={() => setHoveredIdx(null)}
      >
        {/* Grid */}
        {yTicks.map((t) => {
          const y = yAt(t);
          return (
            <g key={`gy-${t}`}>
              <line x1={padL} x2={vbW - padR} y1={y} y2={y} stroke="var(--border-subtle)" strokeDasharray="3 3" />
              <text x={padL - 8} y={y + 3.5} textAnchor="end" fontSize={10.5} fill="var(--text-muted)">
                {yFormatter(t)}
              </text>
            </g>
          );
        })}
        {xTicks.map((t) => {
          const x = xAt(t);
          return (
            <g key={`gx-${t}`}>
              <line x1={x} x2={x} y1={padT} y2={padT + plotH} stroke="var(--border-subtle)" strokeDasharray="3 3" />
              <text x={x} y={vbH - 8} textAnchor="middle" fontSize={10.5} fill="var(--text-muted)">
                {xFormatter(t)}
              </text>
            </g>
          );
        })}

        {/* Reference X */}
        {referenceX && (
          <g>
            <line
              x1={xAt(referenceX.value)}
              x2={xAt(referenceX.value)}
              y1={padT}
              y2={padT + plotH}
              stroke={referenceX.color ?? 'var(--border-strong)'}
              strokeDasharray="4 4"
              strokeWidth={1.2}
            />
            {referenceX.label && (
              <text
                x={xAt(referenceX.value) + 4}
                y={padT + 10}
                fontSize={9.5}
                fontWeight={600}
                fill={referenceX.color ?? 'var(--text-muted)'}
              >
                {referenceX.label}
              </text>
            )}
          </g>
        )}

        {/* Reference Y */}
        {referenceY.map((ref, idx) => {
          const y = yAt(ref.value);
          return (
            <g key={`ry-${idx}`}>
              <line
                x1={padL}
                x2={vbW - padR}
                y1={y}
                y2={y}
                stroke={ref.color ?? 'var(--border-strong)'}
                strokeDasharray="4 4"
                strokeWidth={1.2}
              />
              {ref.label && (
                <text
                  x={padL + 6}
                  y={y - 4}
                  fontSize={9.5}
                  fontWeight={600}
                  fill={ref.color ?? 'var(--text-muted)'}
                >
                  {ref.label}
                </text>
              )}
            </g>
          );
        })}

        {/* Points with collision-free labels */}
        {(() => {
          const placedLabels: Array<{ x: number; y: number }> = [];
          return data.map((row, idx) => {
            const xv = Number((row as Record<string, unknown>)[xKey] ?? 0);
            const yv = Number((row as Record<string, unknown>)[yKey] ?? 0);
            const zv = zKey ? Number((row as Record<string, unknown>)[zKey] ?? 1) : 1;
            const cx = xAt(xv);
            const cy = yAt(yv);
            const r = rAt(zv);
            const fill = getColor(row);
            const label = String((row as Record<string, unknown>)[labelKey] ?? '');
            const isHov = hoveredIdx === idx;
            const lx = cx;
            const ly = cy - r - 4;
            const collides = placedLabels.some(
              (p) => Math.abs(p.x - lx) < 56 && Math.abs(p.y - ly) < 13
            );
            const showLabel = isHov || !collides;
            if (showLabel && !isHov) placedLabels.push({ x: lx, y: ly });

            return (
              <g
                key={idx}
                style={{ cursor: onPointClick ? 'pointer' : 'default' }}
                onMouseEnter={() => setHoveredIdx(idx)}
                onClick={() => onPointClick?.(row)}
              >
                <circle
                  cx={cx}
                  cy={cy}
                  r={isHov ? r + 2.5 : r}
                  fill={fill}
                  fillOpacity={0.9}
                  stroke="#FFFFFF"
                  strokeWidth={2}
                />
                {showLabel && (
                  <text
                    x={lx}
                    y={ly}
                    textAnchor="middle"
                    fontSize={10}
                    fontWeight={600}
                    fill="var(--text-secondary)"
                  >
                    {label}
                  </text>
                )}
              </g>
            );
          });
        })()}
      </svg>

      {hoveredRow && renderTooltip && (
        <div
          className="pointer-events-none absolute top-2 z-20 -translate-x-1/2"
          style={{ left: `${hoveredLeftPct}%` }}
        >
          {renderTooltip(hoveredRow)}
        </div>
      )}
    </div>
  );
}
