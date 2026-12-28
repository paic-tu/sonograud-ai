import { useDeferredValue, useMemo, useSyncExternalStore } from 'react';
import { CurveChart } from '../components/CurveChart';
import { Stat, ThresholdControl, Todo } from '../components/ui';
import { evaluateTracked, evaluateUntracked, isNormal, THRESHOLDS } from '../lib/evaluate';
import type { ExamEngine } from '../lib/exam';
import { milliseconds, percent, rate } from '../lib/format';
import { FRAMES_TO_RAISE } from '../lib/quality';
import type { ScanData } from '../types';

export function ResultsSection({ data, engine }: { data: ScanData; engine: ExamEngine }) {
  return (
    <section className="band" id="results">
      <div className="wrap">
        <h2>النتائج على بيانات ما شافها الموديل أثناء التدريب</h2>
        <p className="intro">
          نتائج جودة الفحص منفصلة عن نتائج اكتشاف الكتل، لأن كل موديل اختُبر بطريقة مختلفة. الأرقام من فيديوهات ومقاطع
          بحثية عامة، وليست تحققًا سريريًا.
        </p>
        <QualityResults data={data} />
        <LesionResults data={data} engine={engine} />
        <div className="callout">
          <b>أعداد غير متوفرة، تُضاف قبل أي عرض رسمي:</b>
          <ul>
            <li>
              <Todo>عدد المريضات خلف الـ37 فيديو</Todo> وهل كل فيديو من مريضة مختلفة. المصدر ما يذكر هذا لكل فيديو.
            </li>
            <li>
              <Todo>عدد المريضات خلف الـ506 صورة</Todo> اللي حُسب عليها mAP50.
            </li>
            <li>
              <Todo>مقاطع فحص طبيعية حقيقية</Todo>، لأن التنبيهات الكاذبة مقاسة على مقاطع خالية من الكتل مقصوصة من نفس
              الفيديوهات.
            </li>
          </ul>
        </div>
      </div>
    </section>
  );
}

function QualityResults({ data }: { data: ScanData }) {
  const q = data.quality_metrics;
  const detected = Math.round(q.real_band_detected * q.real_band_frames);
  const flagged = Math.round(q.clean_flagged * q.real_clear_frames);
  const rates = q.detect_rate;
  return (
    <article className="result">
      <h3>أ. جودة الفحص: اكتشاف الظلال</h3>
      <p className="intro">{q.n_frames} فريم (كل سادس فريم) من 37 فيديو مستبعدة من التدريب.</p>
      <div className="stats">
        <Stat lead value={percent(q.real_band_detected)}>
          من فريمات الظل الحقيقية اكتشفها الموديل ({detected} من {q.real_band_frames} فريم)
        </Stat>
        <Stat value={`نحو ${percent(q.clean_flagged)}`}>
          تنبيه خاطئ على الفريمات الواضحة ({flagged} من {q.real_clear_frames} فريم، {percent(q.clean_flagged, 1)})، لكل
          فريم وقبل اشتراط استمرار المشكلة {FRAMES_TO_RAISE} فريمات
        </Stat>
        <Stat value={percent(q.real_band_iou)}>تطابق المنطقة الصفراء مع منطقة الظل المرجعية (IoU)</Stat>
      </div>
      <p className="source">
        المرجع لفريمات الظل قاعدة آلية تحدد الأعمدة الداكنة الممتدة لأسفل الصورة، وليس تصنيف مختصين. والفريم "الواضح"
        هو اللي ما فيه عمود داكن حسب نفس القاعدة. على عيوب مُحاكاة مضافة لنفس الفريمات: ظل {percent(rates.shadow)}، ضعف
        تلامس {percent(rates.contact)}، Gain {percent((rates.gain_low + rates.gain_high) / 2)}؛ هذا اختبار على بيانات
        مصطنعة وليس دليلًا سريريًا. <Todo>عدد المريضات</Todo>
      </p>
    </article>
  );
}

function LesionResults({ data, engine }: { data: ScanData; engine: ExamEngine }) {
  const threshold = useDeferredValue(useSyncExternalStore(engine.subscribe, () => engine.getState().threshold));
  const curve = useMemo(
    () => THRESHOLDS.map((t) => ({ threshold: t, tracked: evaluateTracked(data, t), untracked: evaluateUntracked(data, t) })),
    [data],
  );
  const { tracked, untracked } = curve.find((c) => Math.abs(c.threshold - threshold) < 0.001) ?? curve[0];
  const drop = untracked.falseAlerts ? 1 - tracked.falseAlerts / untracked.falseAlerts : 0;
  const image = data.image_metrics;
  const count = (kind: string) => data.videos.filter((v) => v.kind === kind).length;
  const maxFalse = Math.max(1, ...curve.map((c) => c.tracked.falsePerMinute));

  return (
    <article className="result">
      <h3>ب. اكتشاف الكتل مع تتبعها عبر الفريمات</h3>
      <p className="intro">حرّك العتبة وتتغير الأرقام. الإعداد الافتراضي 0.50.</p>
      <ThresholdControl engine={engine} id="threshold-results" />
      <div className="stats">
        <Stat lead value={`${tracked.found}/${tracked.videos}`}>
          فيديو فيه كتلة نبّه عليه النظام في المكان الصحيح ({percent(tracked.found / tracked.videos, 1)} على مستوى
          الفيديو)
        </Stat>
        <Stat value={rate(tracked.falsePerMinute)}>
          تنبيه كاذب بالدقيقة مع التتبع، مقابل {rate(untracked.falsePerMinute)} بدون تتبع ({tracked.falseAlerts} مقابل{' '}
          {untracked.falseAlerts} تنبيه، انخفاض نحو {percent(drop)})
        </Stat>
        <Stat value={tracked.medianSeconds === null ? '—' : `${tracked.medianSeconds.toFixed(2)} ث`}>
          الوقت حتى أول تنبيه صحيح (الوسيط)
        </Stat>
      </div>
      <div className="curves">
        <CurveChart
          title="نسبة فيديوهات الكتل المكتشفة"
          points={curve.map((c) => ({ threshold: c.threshold, value: c.tracked.found / c.tracked.videos }))}
          current={threshold}
          max={1}
          format={(v) => percent(v)}
          tone="expert"
        />
        <CurveChart
          title="تنبيهات كاذبة بالدقيقة"
          points={curve.map((c) => ({ threshold: c.threshold, value: c.tracked.falsePerMinute }))}
          current={threshold}
          max={maxFalse}
          format={rate}
          tone="lesion"
        />
      </div>
      <p className="hint">المحور الأفقي في الرسمين: عتبة التنبيه (يمين = تنبيه أكثر).</p>
      <div className="stats two">
        <Stat value={percent(image.map50)}>mAP50 على {image.n} صورة ثابتة محجوزة من التدريب</Stat>
        <Stat value={milliseconds(image.ms_per_frame)}>زمن تحليل الفريم على معالج عادي بدون GPU</Stat>
      </div>
      <p className="source">
        الـ{tracked.videos} فيديو كلها فيها كتلة ({count('malignant')} خبيثة و{count('benign')} حميدة حسب المصدر)،
        ومستبعدة كاملة من التدريب. ما نسمي {tracked.found}/{tracked.videos} "حساسية" لأننا ما تأكدنا إنها من{' '}
        {tracked.videos} مريضة مختلفة. التنبيهات الكاذبة على {data.videos.filter(isNormal).length} مقطع خالٍ من الكتل
        مجموعها {tracked.normalMinutes.toFixed(1)} دقيقة، مقصوصة من نفس الفيديوهات. {untracked.found}/{untracked.videos}{' '}
        فيديو بدون تتبع أيضًا عند نفس العتبة. <Todo>عدد المريضات</Todo>
      </p>
    </article>
  );
}
