import { useId, useState } from 'react';
import { CardFrame } from './CardFrame';
import type { TrendCardData } from '@/types';

/** 趋势折线配色（emerald / sky / amber / rose / cyan） */
const SERIES_COLORS = ['#10b981', '#0ea5e9', '#f59e0b', '#f43f5e', '#06b6d4'];

/** 数值格式化：千分位 + 保留 1 位小数 */
function fmt(n: number): string {
  if (Math.abs(n) >= 1000) return n.toLocaleString('en-US', { maximumFractionDigits: 1 });
  return String(Math.round(n * 10) / 10);
}

/** 横轴含义兜底推断：根据时间标签格式判断 */
function inferXAxisLabel(xs: string[]): string {
  if (!xs.length) return '';
  if (xs.every((x) => /^\d{4}$/.test(x))) return '年份';
  if (xs.every((x) => /^\d{4}-Q[1-4]$/.test(x))) return '季度';
  if (xs.every((x) => /^\d{4}-\d{2}$/.test(x))) return '月份';
  if (xs.every((x) => /^\d{4}-\d{2}-\d{2}$/.test(x))) return '日期';
  return '';
}

interface PlotPoint {
  px: number;
  py: number;
  x: string;
  y: number;
}

interface SeriesPlot {
  color: string;
  label: string;
  points: PlotPoint[];
  path: string;
}

export default function TrendCard({ data }: { data: TrendCardData }) {
  const id = useId();
  const series = (data.trends ?? []).filter(s => s.points?.length);
  const [hover, setHover] = useState<{ s: number; p: number } | null>(null);

  // ===== 坐标系计算 =====
  const VW = 360;
  const VH = 210;
  const PAD = { l: 56, r: 16, t: 18, b: 44 };
  const plotX0 = PAD.l;
  const plotX1 = VW - PAD.r;
  const plotY0 = PAD.t;
  const plotY1 = VH - PAD.b;
  const plotW = plotX1 - plotX0;
  const plotH = plotY1 - plotY0;

  // 收集全局 X 轴标签（数值型按数值排序，否则按首次出现顺序）
  const allX: string[] = [];
  for (const s of series) {
    for (const p of s.points) {
      if (!allX.includes(p.x)) allX.push(p.x);
    }
  }
  const allNumeric = allX.every((x) => Number.isFinite(Number(x)));
  if (allNumeric && allX.length > 1) {
    allX.sort((a, b) => parseFloat(a) - parseFloat(b));
  }

  else if (allX.every(x => /^\d{4}[-/]/.test(x))) allX.sort();

  // 坐标轴说明（后端提供，缺失时按数据格式兜底推断）
  const xLabel = data.xLabel?.trim() || inferXAxisLabel(allX);
  const yLabel =
    data.yLabel?.trim() ||
    (series.length === 1 ? series[0].label : series.length > 1 ? '数值' : '');

  // Y 轴范围
  const allY = series.flatMap((s) => s.points.map((p) => p.y));
  let yMin = Math.min(...allY);
  let yMax = Math.max(...allY);
  if (yMin === yMax) {
    yMin -= 1;
    yMax += 1;
  }
  const yPad = (yMax - yMin) * 0.12;
  yMin -= yPad;
  yMax += yPad;

  const xToPx = (x: string): number => {
    const idx = allX.indexOf(x);
    if (allX.length <= 1) return plotX0 + plotW / 2;
    return plotX0 + (idx / (allX.length - 1)) * plotW;
  };
  const yToPy = (y: number): number =>
    plotY1 - ((y - yMin) / (yMax - yMin)) * plotH;

  // 构建每条趋势的路径与点位
  const plots: SeriesPlot[] = series.map((s, si) => {
    const pts: PlotPoint[] = [...s.points].sort((a,b) => allX.indexOf(a.x) - allX.indexOf(b.x)).map((p) => ({
      px: xToPx(p.x),
      py: yToPy(p.y),
      x: p.x,
      y: p.y,
    }));
    const path = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.px.toFixed(1)} ${p.py.toFixed(1)}`)
      .join(' ');
    return { color: SERIES_COLORS[si % SERIES_COLORS.length], label: s.label, points: pts, path };
  });

  // Y 轴刻度（5 档）
  const yTicks = Array.from({ length: 5 }, (_, i) => yMin + ((yMax - yMin) * i) / 4);

  // X 轴标签密度控制（最多显示 8 个）
  const limit = allX.some(x => x.length > 5) ? 3 : 6;
  const xStep = Math.ceil(allX.length / limit);
  const xLabels = allX.filter((_, i) => i % xStep === 0);

  if (!series.length) return null;

  return (
    <CardFrame type="trends" data={data}>
      {/* 折线图主体 */}
      <div className="relative z-10 mt-3 flex-1 flex flex-col">
        <svg viewBox={`0 0 ${VW} ${VH}`} className="w-full h-auto max-h-[320px]" role="img" aria-label={series.map(s => s.label).join("、")} preserveAspectRatio="xMidYMid meet">
          <defs>
            {plots.map((pl, i) => (
              <linearGradient key={`grad-${i}`} id={`${id}-area-${i}`} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" stopColor={pl.color} stopOpacity="0.22" />
                <stop offset="100%" stopColor={pl.color} stopOpacity="0" />
              </linearGradient>
            ))}
          </defs>

          {/* Y 轴网格线 + 刻度标签 */}
          {yTicks.map((t, i) => {
            const py = yToPy(t);
            return (
              <g key={`ygrid-${i}`}>
                <line
                  x1={plotX0}
                  y1={py}
                  x2={plotX1}
                  y2={py}
                  stroke="#ffffff"
                  strokeOpacity={i === 0 ? 0.08 : 0.04}
                  strokeWidth="0.5"
                  strokeDasharray={i === 0 ? '' : '2 3'}
                />
                <text
                  x={plotX0 - 6}
                  y={py + 2.5}
                  textAnchor="end"
                  className="fill-zinc-400"
                  style={{ fontSize: '8px', fontFamily: 'monospace' }}
                >
                  {fmt(t)}
                </text>
              </g>
            );
          })}

          {/* Y 轴标题（纵轴含义） */}
          {yLabel && (
            <text
              x={12}
              y={(plotY0 + plotY1) / 2}
              textAnchor="middle"
              transform={`rotate(-90 12 ${(plotY0 + plotY1) / 2})`}
              className="fill-zinc-400"
              style={{ fontSize: '8px', fontFamily: 'monospace', letterSpacing: '0.05em' }}
            >
              {yLabel}
            </text>
          )}

          {/* X 轴线 */}
          <line x1={plotX0} y1={plotY1} x2={plotX1} y2={plotY1} stroke="#ffffff" strokeOpacity="0.1" strokeWidth="0.6" />

          {/* X 轴标签 */}
          {xLabels.map((x) => {
            const px = xToPx(x);
            return (
              <text
                key={`xlabel-${x}`}
                x={px}
                y={plotY1 + 14}
                textAnchor="middle"
                className="fill-zinc-400"
                style={{ fontSize: '8px', fontFamily: 'monospace' }}
              >
                {x}
              </text>
            );
          })}

          {/* X 轴标题（横轴含义） */}
          {xLabel && (
            <text
              x={(plotX0 + plotX1) / 2}
              y={VH - 4}
              textAnchor="middle"
              className="fill-zinc-400"
              style={{ fontSize: '8px', fontFamily: 'monospace', letterSpacing: '0.05em' }}
            >
              {xLabel}
            </text>
          )}

          {/* 趋势线 + 数据点 */}
          {plots.map((pl, si) => (
            <g key={`series-${si}`}>
              {/* 填充区域 */}
              {pl.points.length > 1 && (
                <path
                  d={`${pl.path} L ${pl.points[pl.points.length - 1].px.toFixed(1)} ${plotY1.toFixed(1)} L ${pl.points[0].px.toFixed(1)} ${plotY1.toFixed(1)} Z`}
                  fill={`url(#${id}-area-${si})`}
                />
              )}
              {/* 折线 */}
              <path
                d={pl.path}
                fill="none"
                stroke={pl.color}
                strokeWidth="1.6"
                strokeLinejoin="round"
                strokeLinecap="round"
              />
              {/* 数据点 */}
              {pl.points.map((p, pi) => {
                const isHover = hover && hover.s === si && hover.p === pi;
                return (
                  <g key={`pt-${si}-${pi}`}>
                    <circle
                      cx={p.px}
                      cy={p.py}
                      r={isHover ? 3.2 : 2}
                      fill={isHover ? pl.color : '#09090b'}
                      stroke={pl.color}
                      strokeWidth="1.2"
                      style={{ transition: 'r 0.15s ease' }}
                    />
                    {/* 透明命中区，便于 hover */}
                    <circle
                      cx={p.px}
                      cy={p.py}
                      r="7"
                      fill="transparent"
                      style={{ cursor: 'pointer' }}
                      tabIndex={0}
                      aria-label={`${pl.label} ${p.x} ${p.y}`}
                      onFocus={() => setHover({ s: si, p: pi })}
                      onBlur={() => setHover(null)}
                      onClick={() => setHover({ s: si, p: pi })}
                      onMouseEnter={() => setHover({ s: si, p: pi })}
                      onMouseLeave={() => setHover(null)}
                    />
                  </g>
                );
              })}
            </g>
          ))}

          {/* Tooltip */}
          {hover &&
            (() => {
              const pl = plots[hover.s];
              const p = pl.points[hover.p];
              const tw = 74;
              const th = 24;
              let tx = p.px - tw / 2;
              tx = Math.max(plotX0, Math.min(plotX1 - tw, tx));
              let ty = p.py - th - 5;
              if (ty < plotY0) ty = p.py + 5;
              return (
                <g style={{ pointerEvents: 'none' }}>
                  <rect
                    x={tx}
                    y={ty}
                    width={tw}
                    height={th}
                    rx={3}
                    fill="#000000"
                    fillOpacity="0.88"
                    stroke={pl.color}
                    strokeOpacity="0.6"
                    strokeWidth="0.6"
                  />
                  <text
                    x={tx + tw / 2}
                    y={ty + 9}
                    textAnchor="middle"
                    className="fill-zinc-400"
                    style={{ fontSize: '6.5px', fontFamily: 'monospace' }}
                  >
                    {p.x}
                  </text>
                  <text
                    x={tx + tw / 2}
                    y={ty + 18.5}
                    textAnchor="middle"
                    fill={pl.color}
                    style={{ fontSize: '8px', fontFamily: 'monospace', fontWeight: 700 }}
                  >
                    {p.y.toLocaleString('zh-CN', { maximumFractionDigits: 8 })}
                  </text>
                </g>
              );
            })()}
        </svg>

        <div className="mt-3 flex flex-wrap gap-x-4 gap-y-2">
          {plots.map(pl => <span key={pl.color} className="flex items-center gap-2 text-sm text-zinc-300">
            <span className="h-2 w-2 rounded-full" style={{background: pl.color}} />{pl.label}
          </span>)}
        </div>
        <details className="mt-3 text-sm text-zinc-400">
          <summary className="cursor-pointer text-xs hover:text-white">查看原始数据</summary>
          <div className="mt-3 overflow-x-auto">
            <table className="w-full text-left">
              <thead><tr><th>{xLabel || '时间'}</th>{series.map((s,i) => <th key={i}>{s.label}</th>)}</tr></thead>
              <tbody>{allX.map(x => <tr key={x} className="border-t border-white/10">
                <td className="py-1">{x}</td>{series.map((s,i) => <td key={i}>{s.points.find(p => p.x === x)?.y ?? '—'}</td>)}
              </tr>)}</tbody>
            </table>
          </div>
        </details>
      </div>
    </CardFrame>
  );
}
