import { useEffect, useRef, useState, type PointerEvent } from "react";
import { useI18n } from "./i18n";

export interface Series {
  label: string;
  /** A CSS colour, normally var(--series-1) or var(--series-2). */
  color: string;
  values: (number | null)[];
}

const HEIGHT = 220;
const MARGIN = { top: 12, right: 16, bottom: 28, left: 44 };

/** 1, 2 or 5 times a power of ten: the smallest one at least `raw`. */
function niceStep(raw: number) {
  const power = 10 ** Math.floor(Math.log10(raw));
  return [1, 2, 5, 10].map((m) => m * power).find((step) => step >= raw)!;
}

/** Lets a label inside the left-to-right chart keep its own direction, so Arabic reads correctly. */
const isolate = (text: string) => `\u2068${text}\u2069`;

function lastIndex(values: (number | null)[]) {
  for (let i = values.length - 1; i >= 0; i--) if (values[i] !== null) return i;
  return -1;
}

/**
 * A small line chart with one y-axis, a legend for two or more lines, direct labels when there is room,
 * a crosshair and tooltip on hover or touch, and the numbers as a table underneath.
 */
export function LineChart({
  title,
  labels,
  series,
  format,
  threshold,
}: {
  title: string;
  labels: string[];
  series: Series[];
  format: (value: number) => string;
  threshold?: { value: number; label: string };
}) {
  const { t } = useI18n();
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(640);
  const [hover, setHover] = useState<number | null>(null);

  useEffect(() => {
    const element = box.current!;
    const observer = new ResizeObserver(() => setWidth(element.clientWidth));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const directLabels = series.length > 1 && width >= 480;
  const right = directLabels ? 130 : MARGIN.right;
  const innerWidth = Math.max(width - MARGIN.left - right, 10);
  const innerHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const n = labels.length;

  const all = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const max = Math.max(4, threshold?.value ?? 0, ...all);
  const step = niceStep(max / 4);
  const top = Math.ceil(max / step) * step;
  const ticks = Array.from({ length: Math.round(top / step) + 1 }, (_, i) => i * step);

  const x = (i: number) => MARGIN.left + (n > 1 ? (i * innerWidth) / (n - 1) : innerWidth / 2);
  const y = (v: number) => MARGIN.top + innerHeight - (v / top) * innerHeight;
  const labelEvery = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(innerWidth / 64))));

  function path(values: (number | null)[]) {
    let d = "";
    let drawing = false;
    values.forEach((v, i) => {
      if (v === null) {
        drawing = false;
        return;
      }
      d += `${drawing ? "L" : "M"}${x(i)},${y(v)}`;
      drawing = true;
    });
    return d;
  }

  // Direct labels sit at each line's last point, nudged apart so they never overlap.
  const ends = series
    .map((s, k) => ({ k, i: lastIndex(s.values) }))
    .filter((e) => e.i >= 0)
    .map((e) => ({ ...e, y: y(series[e.k].values[e.i]!) }))
    .sort((a, b) => a.y - b.y);
  for (let j = 1; j < ends.length; j++) ends[j].y = Math.max(ends[j].y, ends[j - 1].y + 14);

  function onPointer(event: PointerEvent<SVGRectElement>) {
    const offset = event.clientX - event.currentTarget.getBoundingClientRect().left;
    const i = n > 1 ? Math.round((offset * (n - 1)) / innerWidth) : 0;
    setHover(Math.min(n - 1, Math.max(0, i)));
  }

  return (
    <figure className="chart">
      <figcaption>{title}</figcaption>
      {series.length > 1 && (
        <ul className="legend">
          {series.map((s) => (
            <li key={s.label}>
              <span className="swatch" style={{ background: s.color }} />
              {s.label}
            </li>
          ))}
        </ul>
      )}
      <div className="plot" ref={box} dir="ltr">
        <svg width={width} height={HEIGHT} role="img" aria-label={title}>
          {ticks.map((t) => (
            <g key={t}>
              <line className="grid" x1={MARGIN.left} x2={MARGIN.left + innerWidth} y1={y(t)} y2={y(t)} />
              <text className="tick" x={MARGIN.left - 8} y={y(t)} textAnchor="end" dominantBaseline="middle">
                {format(t)}
              </text>
            </g>
          ))}
          {labels.map((label, i) =>
            i % labelEvery === 0 ? (
              <text key={i} className="tick" x={x(i)} y={HEIGHT - 8} textAnchor="middle">
                {label}
              </text>
            ) : null,
          )}
          {threshold && (
            <g>
              <line
                className="threshold"
                x1={MARGIN.left}
                x2={MARGIN.left + innerWidth}
                y1={y(threshold.value)}
                y2={y(threshold.value)}
              />
              <text className="threshold-label" x={MARGIN.left + 4} y={y(threshold.value) - 5}>
                {isolate(threshold.label)}
              </text>
            </g>
          )}
          {hover !== null && (
            <line className="crosshair" x1={x(hover)} x2={x(hover)} y1={MARGIN.top} y2={MARGIN.top + innerHeight} />
          )}
          {series.map((s) => (
            <g key={s.label}>
              <path d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" />
              {s.values.map((v, i) =>
                v === null ? null : (
                  <circle key={i} className="marker" cx={x(i)} cy={y(v)} r={hover === i ? 5 : 4} fill={s.color} />
                ),
              )}
            </g>
          ))}
          {directLabels &&
            ends.map((e) => (
              <text key={e.k} className="direct" x={x(e.i) + 10} y={e.y} dominantBaseline="middle">
                {isolate(series[e.k].label)}
              </text>
            ))}
          <rect
            x={MARGIN.left - 10}
            y={MARGIN.top}
            width={innerWidth + 20}
            height={innerHeight}
            fill="transparent"
            onPointerMove={onPointer}
            onPointerDown={onPointer}
            onPointerLeave={() => setHover(null)}
          />
        </svg>
        {hover !== null && (
          <div className="tooltip" style={{ left: Math.max(0, Math.min(x(hover) + 12, width - 180)), top: MARGIN.top }}>
            <strong>{labels[hover]}</strong>
            {series.map((s) => (
              <div key={s.label}>
                <span className="swatch" style={{ background: s.color }} />
                {s.label}: {s.values[hover] === null ? "–" : format(s.values[hover]!)}
              </div>
            ))}
          </div>
        )}
      </div>
      <details className="proof">
        <summary>{t("chart.showNumbers")}</summary>
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>{t("chart.weekOf")}</th>
                {series.map((s) => (
                  <th key={s.label}>{s.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {labels.map((label, i) => (
                <tr key={i}>
                  <td>{label}</td>
                  {series.map((s) => (
                    <td key={s.label}>{s.values[i] === null ? "–" : format(s.values[i]!)}</td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </figure>
  );
}
