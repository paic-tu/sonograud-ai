import { memo } from 'react';
import { Check, CornerUpRight, FileText } from 'lucide-react';
import { GUIDANCE } from '../content/guidance';
import { POSTERIOR_SHADOW, type ExamEngine, type ExamState, type QualityEpisode } from '../lib/exam';
import { hourName, percent, score } from '../lib/format';

const place = ({ hour, video }: { hour: number | null; video: string }) => (hour ? hourName(hour) : video);

const Correction = memo(({ item }: { item: QualityEpisode }) => (
  <li className="correction">
    <div className="title">
      <b>
        {place(item)} · {GUIDANCE[item.kind].name}
      </b>
      {item.after ? (
        <span className="up">
          {score(item.worst)} ← {score(item.after.score)}{item.hour ? ' · محاكاة' : ''}
        </span>
      ) : (
        <span className="wait">بانتظار التصحيح</span>
      )}
    </div>
    <div className="pair">
      <figure>
        <img src={item.before} alt="قبل التصحيح" />
        <figcaption>قبل · {score(item.worst)}</figcaption>
      </figure>
      <figure>
        {item.after ? (
          <>
            <img src={item.after.image} alt="بعد التصحيح" />
            <figcaption>بعد · {score(item.after.score)}</figcaption>
          </>
        ) : (
          <p className="pending">يُعاد التقييم تلقائيًا بعد التصحيح</p>
        )}
      </figure>
    </div>
  </li>
));

export function CorrectionList({ state: { episode, fixes } }: { state: ExamState }) {
  const open = episode && episode.kind !== POSTERIOR_SHADOW ? [episode] : [];
  const items = [...open, ...[...fixes].reverse()];
  return (
    <section>
      <h3>قبل وبعد التصحيح {fixes.length > 0 && <span className="count">{fixes.length}</span>}</h3>
      <p className="hint">
        في المحاكاة، مشاكل الساعات 3 و5 و7 وتصحيحها محاكاة على فريمات حقيقية، وليست نتيجة تحقق سريري.
      </p>
      {items.length ? (
        <ul className="list">
          {items.map((item) => (
            <Correction key={item.id} item={item} />
          ))}
        </ul>
      ) : (
        <p className="empty">
          لما يكتشف النظام مشكلة جودة وتُصحَّح، تظهر هنا صورة قبل وبعد مع درجة الرؤية التقديرية.
        </p>
      )}
    </section>
  );
}

interface AlertListProps {
  state: ExamState;
  engine: ExamEngine;
  onFinish: () => void;
}

export function AlertList({ state: { alerts, mode }, engine, onFinish }: AlertListProps) {
  return (
    <section>
      <h3>الكتل المشتبهة {alerts.length > 0 && <span className="count">{alerts.length}</span>}</h3>
      <p className="hint">كل تنبيه يحتاج تأكيد الفاحصة قبل ما يعتبر مُراجَع.</p>
      {alerts.length ? (
        <ul className="list">
          {[...alerts].reverse().map((alert) => (
            <li key={alert.id} className={alert.reviewed ? 'alert reviewed' : 'alert'}>
              <img src={alert.image} alt={`لقطة التنبيه، ${place(alert)}`} />
              <div>
                <b>{place(alert)}</b>
                <p>
                  ثقة {percent(alert.box[4])} · ثانية {alert.seconds.toFixed(1)}
                </p>
                <div className="actions">
                  <button className="button small" onClick={() => engine.returnTo(alert)}>
                    <CornerUpRight size={16} aria-hidden="true" /> ارجع للمنطقة
                  </button>
                  {alert.reviewed ? (
                    <span className="done">
                      <Check size={16} aria-hidden="true" /> تم التحقق من الفاحصة
                    </span>
                  ) : (
                    <button className="button small" onClick={() => engine.review(alert.id)}>
                      <Check size={16} aria-hidden="true" /> تم التحقق
                    </button>
                  )}
                </div>
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="empty">ما فيه كتل مشتبهة للحين.</p>
      )}
      {mode === 'sweep' && (
        <button className="button" onClick={onFinish}>
          <FileText size={18} aria-hidden="true" /> إنهاء الفحص وعرض التقرير
        </button>
      )}
    </section>
  );
}
