import { useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, Volume2, VolumeX } from 'lucide-react';
import { SOURCE_LABEL } from '../content/guidance';
import { POSTERIOR_SHADOW, type ExamEngine, type ExamState } from '../lib/exam';
import { hourName, score } from '../lib/format';
import { issueSpans } from '../lib/quality';
import { trackedAlerts } from '../lib/tracker';
import type { ScanData } from '../types';
import { ThresholdControl } from './ui';

interface Props {
  data: ScanData;
  engine: ExamEngine;
  state: ExamState;
}

export function ScanScreen({ data, engine, state }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [obscured, setObscured] = useState(true);
  const [experts, setExperts] = useState(false);
  const [sound, setSound] = useState(true);

  useEffect(() => engine.attach(videoRef.current!, canvasRef.current!), [engine]);
  useEffect(() => engine.setOverlay({ obscured, experts, sound }), [engine, obscured, experts, sound]);

  const { segments, index, episode, corrected, playing } = state;
  const segment = segments[index];
  const video = data.videos.find((v) => v.id === segment.video)!;
  const limited = episode !== null && episode.kind !== POSTERIOR_SHADOW;

  return (
    <div className="scan">
      <div className={state.alarm ? 'screen alarm' : 'screen'}>
        <video ref={videoRef} muted playsInline preload="auto" aria-label="فيديو الألتراساوند" />
        <canvas ref={canvasRef} />
        <div className="hud">
          <b>
            {segment.hour
              ? hourName(segment.hour)
              : `فيديو: كتلة ${video.kind === 'malignant' ? 'خبيثة' : 'حميدة'} (حسب المصدر)`}
          </b>
          <span>{SOURCE_LABEL[segment.type]}</span>
        </div>
        <div className="banners" role="status">
          {corrected?.after && (
            <p className="corrected">
              تمت إعادة التقييم{corrected.hour ? ' (تصحيح مُحاكى)' : ''}: درجة الرؤية التقديرية ارتفعت من{' '}
              {score(corrected.worst)} إلى {score(corrected.after.score)}
            </p>
          )}
          {limited && <p className="limited">رؤية محدودة: المنطقة الصفراء غير واضحة. اتبع اقتراح التصحيح.</p>}
          {state.alarm && <p className="lesion">تنبيه: منطقة مشتبهة، ارجع لها وتأكد</p>}
        </div>
      </div>

      <Timeline data={data} engine={engine} state={state} />

      <div className="controls">
        <button className="button primary" onClick={engine.togglePlay}>
          {playing ? <Pause size={18} aria-hidden="true" /> : <Play size={18} aria-hidden="true" />}
          {playing ? 'إيقاف مؤقت' : state.started ? 'متابعة' : 'ابدأ الفحص'}
        </button>
        <button className="button" onClick={engine.restart}>
          <RotateCcw size={18} aria-hidden="true" /> إعادة
        </button>
        <button className="button icon" aria-pressed={sound} aria-label="صوت التنبيهات" onClick={() => setSound(!sound)}>
          {sound ? <Volume2 size={20} aria-hidden="true" /> : <VolumeX size={20} aria-hidden="true" />}
        </button>
        <label className="check">
          <input type="checkbox" checked={obscured} onChange={(e) => setObscured(e.target.checked)} />
          <i className="key obscured" /> المناطق المحجوبة
        </label>
        <label className="check">
          <input type="checkbox" checked={experts} onChange={(e) => setExperts(e.target.checked)} />
          <i className="key expert" /> تحديد الخبراء
        </label>
      </div>
      <ThresholdControl engine={engine} id="threshold-exam" />
      <p className="hint">
        كل تنبيه أو اقتراح يحتاج مراجعة الفاحصة. تنبيه الكتلة يطلع مرة وحدة لكل كتلة بعد تتبعها 12 من آخر 18 فريم.
      </p>
    </div>
  );
}

/** One block per clip: yellow for limited visibility, red where a lesion alert fires. */
function Timeline({ data, engine, state }: Props) {
  const { segments, threshold, index, frame } = state;
  const clips = useMemo(
    () =>
      segments.map((segment) => {
        const video = data.videos.find((v) => v.id === segment.video)!;
        const share = (f: number) => `${(f / video.n) * 100}%`;
        return {
          segment,
          frames: video.n,
          limited: issueSpans(video).map(([a, b]) => ({ insetInlineStart: share(a), width: share(b - a + 1) })),
          alerts: trackedAlerts(video, threshold).map(([f]) => ({ insetInlineStart: share(f) })),
        };
      }),
    [data, segments, threshold],
  );

  return (
    <div className="timeline" role="group" aria-label="شريط الفحص حسب الساعة">
      {clips.map(({ segment, frames, limited, alerts }, i) => (
        <button
          key={segment.video}
          aria-current={i === index}
          aria-label={segment.hour ? hourName(segment.hour) : `الفيديو ${segment.video}`}
          onClick={() => engine.goTo(i)}
        >
          {i === index && <i className="progress" style={{ width: `${(frame / (frames - 1)) * 100}%` }} />}
          {limited.map((style) => (
            <i key={style.insetInlineStart} className="limited" style={style} />
          ))}
          {alerts.map((style) => (
            <i key={style.insetInlineStart} className="lesion" style={style} />
          ))}
          <span>{segment.hour ?? segment.video}</span>
        </button>
      ))}
    </div>
  );
}
