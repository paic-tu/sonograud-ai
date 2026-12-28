import { ALL_HOURS, hourScore, hourStatus, type ExamState, type HourStatus } from '../lib/exam';
import { hourName } from '../lib/format';

export const STATUS_LABEL: Record<HourStatus, string> = {
  unscanned: 'لم يُفحص',
  good: 'فُحص بجودة كافية',
  limited: 'رؤية محدودة، يحتاج إعادة',
  lesion: 'كتلة بانتظار التحقق',
  reviewed: 'تم التحقق',
};

const OUTER = 122;
const INNER = 30;

function point(degrees: number, radius: number) {
  const a = (degrees * Math.PI) / 180;
  return `${(radius * Math.sin(a)).toFixed(1)} ${(-radius * Math.cos(a)).toFixed(1)}`;
}

function wedge(hour: number) {
  const from = hour * 30 - 15;
  const to = hour * 30 + 15;
  return `M${point(from, INNER)}L${point(from, OUTER)}A${OUTER} ${OUTER} 0 0 1 ${point(to, OUTER)}L${point(to, INNER)}A${INNER} ${INNER} 0 0 0 ${point(from, INNER)}Z`;
}

export function ClockMap({ state, onSelect }: { state: ExamState; onSelect: (index: number) => void }) {
  const current = state.segments[state.index].hour;
  return (
    <section className="clock">
      <h3>خريطة الثدي الأيسر حسب الساعة</h3>
      <svg viewBox="-130 -130 260 260" role="img" aria-label={`خريطة اتجاهات الساعة، الموقع الحالي ${hourName(current ?? 12)}`}>
        {[...ALL_HOURS].sort((a, b) => Number(a === current) - Number(b === current)).map((hour) => {
          const score = hourScore(state.hours[hour]);
          const index = state.segments.findIndex((s) => s.hour === hour);
          const status = hourStatus(state, hour);
          const [x, y] = point(hour * 30, score === null ? 84 : 102).split(' ').map(Number);
          const [sx, sy] = point(hour * 30, 72).split(' ').map(Number);
          return (
            <g
              key={hour}
              className={`${status}${hour === current ? ' current' : ''}${index >= 0 ? ' playable' : ''}`}
              onClick={index >= 0 ? () => onSelect(index) : undefined}
            >
              <title>{`${hourName(hour)}: ${STATUS_LABEL[status]}`}</title>
              <path d={wedge(hour)} />
              <text x={x} y={y + 6} className="hour">
                {hour}
              </text>
              {score !== null && (
                <text x={sx} y={sy + 4}>
                  {Math.round(score)}%
                </text>
              )}
            </g>
          );
        })}
        <circle r="22" className="areola" />
        <circle r="8" className="nipple" />
      </svg>
      <ul className="legend">
        {(Object.keys(STATUS_LABEL) as HourStatus[]).map((status) => (
          <li key={status}>
            <i className={`key ${status}`} /> {STATUS_LABEL[status]}
          </li>
        ))}
      </ul>
      <p className="hint">الرقم داخل كل ساعة = متوسط درجة الرؤية التقديرية فيها.</p>
    </section>
  );
}
