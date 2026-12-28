import { useEffect, useRef, useState } from 'react';

interface Props {
  title: string;
  points: { threshold: number; value: number }[];
  current: number;
  max: number;
  format: (value: number) => string;
  tone: 'expert' | 'lesion';
}

const HEIGHT = 200;
const PAD = { left: 16, right: 16, top: 34, bottom: 30 };

/** One measure against the alert threshold. Reads right to left: more alerts on the right. */
export function CurveChart({ title, points, current, max, format, tone }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(480);

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(box.current!);
    return () => observer.disconnect();
  }, []);

  const first = points[0].threshold;
  const span = points[points.length - 1].threshold - first;
  const x = (t: number) => width - PAD.right - ((t - first) / span) * (width - PAD.left - PAD.right);
  const y = (v: number) => PAD.top + (1 - v / max) * (HEIGHT - PAD.top - PAD.bottom);
  const line = points.map((p, i) => `${i ? 'L' : 'M'}${x(p.threshold).toFixed(1)} ${y(p.value).toFixed(1)}`).join('');
  const base = HEIGHT - PAD.bottom;
  const now = points.find((p) => Math.abs(p.threshold - current) < 0.001) ?? points[0];
  const labelX = Math.min(width - 34, Math.max(34, x(now.threshold)));

  return (
    <figure className={`curve ${tone}`} ref={box}>
      <figcaption>{title}</figcaption>
      <svg width={width} height={HEIGHT} role="img" aria-label={`${title}: ${format(now.value)} عند عتبة ${current.toFixed(2)}`}>
        <path className="area" d={`${line}L${x(points[points.length - 1].threshold)} ${base}L${x(first)} ${base}Z`} />
        <line className="axis" x1={PAD.left} x2={width - PAD.right} y1={base} y2={base} />
        <path className="line" d={line} />
        {[0.1, 0.3, 0.5, 0.7].map((t) => (
          <text key={t} x={x(t)} y={HEIGHT - 8} className="tick">
            {t.toFixed(1)}
          </text>
        ))}
        <line className="now" x1={x(now.threshold)} x2={x(now.threshold)} y1={y(now.value)} y2={base} />
        <circle cx={x(now.threshold)} cy={y(now.value)} r="6" />
        <text x={labelX} y={y(now.value) - 13} className="value">
          {format(now.value)}
        </text>
      </svg>
    </figure>
  );
}
