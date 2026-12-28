import { GUIDANCE } from '../content/guidance';
import { POSTERIOR_SHADOW, type QualityEpisode } from '../lib/exam';
import { GOOD_SCORE } from '../lib/quality';

export function ScoreCard({ score, episode }: { score: number; episode: QualityEpisode | null }) {
  const guidance = episode && GUIDANCE[episode.kind];
  const finding = episode?.kind === POSTERIOR_SHADOW;
  const clear = score >= GOOD_SCORE && (!episode || finding);
  const level = clear ? 'good' : score >= 60 ? 'limited' : 'poor';
  return (
    <section className={`score ${level}`}>
      <h3>درجة رؤية تقديرية من النموذج</h3>
      <b className="value">{score}%</b>
      <div className="meter">
        <i style={{ width: `${score}%` }} />
      </div>
      <div className={guidance ? (finding ? 'guide finding' : 'guide limited') : 'guide'} aria-live="polite">
        <b>{guidance ? guidance.name : 'الأنسجة واضحة'}</b>
        <p>
          {guidance
            ? `${finding ? '' : 'اقتراح: '}${guidance.advice}`
            : 'ما فيه ظل أو ضعف تلامس أو مشكلة إعدادات.'}
        </p>
      </div>
      <details>
        <summary>كيف تُحسب الدرجة؟</summary>
        <p>
          نقسم الصورة 16×16 مربع. الدرجة = 100 × (1 − نسبة المربعات اللي يعتبرها الموديل محجوبة) × (1 − 0.7 × احتمال
          خطأ الـGain حسب الموديل). تقدير من الموديل، وليست قياسًا سريريًا معتمدًا.
        </p>
      </details>
    </section>
  );
}
