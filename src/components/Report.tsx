import { useEffect, useRef, useState } from 'react';
import { Copy, Printer, X } from 'lucide-react';
import { GUIDANCE } from '../content/guidance';
import { ALL_HOURS, hourScore, hourStatus, type ExamState } from '../lib/exam';
import { hourName, percent, score as formatScore } from '../lib/format';
import { STATUS_LABEL } from './ClockMap';
import { Stat } from './ui';

function summarise(state: ExamState) {
  const { hours, alerts } = state;
  const scanned = ALL_HOURS.filter((h) => hours[h]?.scanned);
  const unscanned = ALL_HOURS.filter((h) => !hours[h]?.scanned);
  const limited = scanned.filter((h) => hours[h].open);
  const pending = alerts.filter((a) => !a.reviewed);
  const frames = scanned.reduce((n, h) => n + hours[h].count, 0);
  const total = scanned.reduce((n, h) => n + hours[h].sum, 0);
  return {
    scanned,
    average: frames ? Math.round(total / frames) : 0,
    posterior: scanned.filter((h) => hours[h].posterior),
    zones: new Set([...unscanned, ...limited, ...pending.map((a) => a.hour)]).size,
    todo: [
      ...unscanned.map((h) => `${hourName(h)}: لم تُفحص`),
      ...limited.map((h) => `${hourName(h)}: رؤية محدودة لم تُصحح`),
      ...pending.map((a) => `${hourName(a.hour!)}: كتلة مشتبهة لم تراجعها الفاحصة`),
    ],
  };
}

function ReportBody({ state }: { state: ExamState }) {
  const report = summarise(state);
  return (
    <>
      <div className="stats four">
        <Stat value={formatScore(report.average)}>متوسط درجة الرؤية التقديرية من النموذج</Stat>
        <Stat value={`${report.scanned.length}/12`}>تغطية اتجاهات الساعة</Stat>
        <Stat value={String(state.fixes.length)}>مشاكل جودة صُححت (تصحيح مُحاكى)</Stat>
        <Stat value={String(report.zones)}>مناطق تحتاج إعادة تقييم</Stat>
      </div>

      {report.todo.length ? (
        <div className="callout">
          <b>قبل إنهاء الفحص، أعد تقييم:</b>
          <ul>
            {report.todo.map((line, i) => (
              <li key={i}>{line}</li>
            ))}
          </ul>
        </div>
      ) : (
        <p className="callout ok">كل المناطق فُحصت بجودة كافية.</p>
      )}

      <h3>درجة الرؤية التقديرية لكل ساعة</h3>
      <ul className="hours">
        {ALL_HOURS.map((hour) => {
          const score = hourScore(state.hours[hour]);
          const status = hourStatus(state, hour);
          const corrected = status === 'good' && state.hours[hour].fixed;
          return (
            <li key={hour}>
              <span>{hour}</span>
              <div className="meter">
                <i className={status} style={{ width: `${score ?? 0}%` }} />
              </div>
              <b>{score === null ? '—' : formatScore(score)}</b>
              <em>{corrected ? 'تم التصحيح' : STATUS_LABEL[status]}</em>
            </li>
          );
        })}
      </ul>

      {state.fixes.length > 0 && (
        <>
          <h3>التصحيحات (قبل وبعد)</h3>
          <table>
            <thead>
              <tr>
                <th>الموقع</th>
                <th>المشكلة</th>
                <th>قبل</th>
                <th>بعد</th>
              </tr>
            </thead>
            <tbody>
              {state.fixes.map((fix) => (
                <tr key={fix.id}>
                  <td>{hourName(fix.hour!)}</td>
                  <td>{GUIDANCE[fix.kind].name}</td>
                  <td>{formatScore(fix.worst)}</td>
                  <td>{fix.after && formatScore(fix.after.score)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}

      <h3>الملاحظات</h3>
      <table>
        <thead>
          <tr>
            <th>الموقع</th>
            <th>الملاحظة</th>
            <th>الحالة</th>
          </tr>
        </thead>
        <tbody>
          {state.alerts.map((a) => (
            <tr key={a.id}>
              <td>{hourName(a.hour!)}</td>
              <td>كتلة مشتبهة (ثقة {percent(a.box[4])})</td>
              <td>{a.reviewed ? 'تم التحقق' : 'بانتظار التحقق'}</td>
            </tr>
          ))}
          {report.posterior.map((hour) => (
            <tr key={hour}>
              <td>{hourName(hour)}</td>
              <td>ظل خلف كتلة (Posterior shadowing)</td>
              <td>يوثَّق بعد مراجعة الفاحصة</td>
            </tr>
          ))}
          {!state.alerts.length && !report.posterior.length && (
            <tr>
              <td colSpan={3}>لا توجد</td>
            </tr>
          )}
        </tbody>
      </table>
      <p className="source">
        التقرير يوثق جودة الفحص وتغطيته حسب تقدير النموذج، ولا يمثل تشخيصًا ولا تصنيف BI-RADS. مشاكل الساعات 3 و5 و7
        وتصحيحها محاكاة.
      </p>
    </>
  );
}

export function Report({ state, open, onClose }: { state: ExamState; open: boolean; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const [copied, setCopied] = useState('');

  useEffect(() => {
    if (open) dialog.current?.showModal();
    else dialog.current?.close();
    setCopied('');
  }, [open]);

  const copy = () =>
    navigator.clipboard
      .writeText(`SonoGuard AI – تقرير جودة الفحص\n${body.current?.innerText ?? ''}`)
      .then(() => setCopied('تم النسخ'))
      .catch(() => setCopied('النسخ غير متاح هنا'));

  return (
    <dialog ref={dialog} className="report" aria-labelledby="report-title" onClose={onClose}>
      <header>
        <h2 id="report-title">تقرير نهاية الفحص</h2>
        <button className="button icon" aria-label="إغلاق" onClick={onClose}>
          <X size={20} aria-hidden="true" />
        </button>
      </header>
      <div ref={body}>{open && <ReportBody state={state} />}</div>
      <footer>
        <button className="button primary" onClick={() => window.print()}>
          <Printer size={18} aria-hidden="true" /> طباعة أو حفظ PDF
        </button>
        <button className="button" onClick={copy}>
          <Copy size={18} aria-hidden="true" /> {copied || 'نسخ التقرير كنص'}
        </button>
      </footer>
    </dialog>
  );
}
