import { useEffect, useRef, useState } from 'react';
import { ArrowDown } from 'lucide-react';
import { paintObscured, prepareCanvas } from '../lib/draw';
import { GOOD_SCORE } from '../lib/quality';
import type { ScanData } from '../types';

const CLIP = 's03';

/** A looping clip with its live visibility score: the idea of the product in one picture. */
function ScanPreview({ data }: { data: ScanData | null }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [score, setScore] = useState<number | null>(null);

  useEffect(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const quality = data?.videos.find((v) => v.id === CLIP)?.qa;
    if (!data || !video || !canvas || !quality) return;
    const still = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (still) video.currentTime = quality.findIndex((q) => q[0] < GOOD_SCORE + 1) / data.fps;
    const watcher = new IntersectionObserver(([entry]) => {
      if (entry.isIntersecting && !still) void video.play().catch(() => undefined);
      else video.pause();
    });
    watcher.observe(video);
    let raf = 0;
    const loop = () => {
      const q = quality[Math.min(quality.length - 1, Math.max(0, Math.floor(video.currentTime * data.fps)))];
      const target = prepareCanvas(canvas);
      if (target) paintObscured(target.ctx, q, target.w, target.h);
      setScore(q[0]);
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(raf);
      watcher.disconnect();
    };
  }, [data]);

  return (
    <figure className="preview">
      <div className="frame">
        <video ref={videoRef} src={`media/${CLIP}.mp4`} muted loop playsInline preload="auto" aria-label="مقطع ألتراساوند يظهر فيه ظل ثم يختفي" />
        <canvas ref={canvasRef} />
        <p className={score !== null && score < GOOD_SCORE + 1 ? 'reading low' : 'reading'}>
          <b>{score === null ? '…' : `${score}%`}</b> درجة رؤية تقديرية من النموذج
        </p>
      </div>
      <figcaption>ظل مُحاكى على فريمات حقيقية. الأصفر هو النسيج المحجوب حسب النموذج.</figcaption>
    </figure>
  );
}

export const Hero = ({ data }: { data: ScanData | null }) => (
  <section className="band dark hero">
    <div className="wrap">
      <div>
        <h1 dir="ltr">SonoGuard AI</h1>
        <p className="identity" dir="ltr" lang="en">
          AI for Scan Quality, Not Just Lesion Detection
        </p>
        <p className="lede">
          يقيّم جودة الفحص نفسه فريم بفريم: يحدد بالأصفر الأنسجة المحجوبة بسبب الظل أو ضعف التلامس أو إعدادات
          التصوير، يقترح التصحيح، ويعيد التقييم بعده. ومعه كشف لحظي للكتل المحتملة وخريطة لاتجاهات الساعة توضح وش
          انفحص بجودة كافية ووش يحتاج إعادة تقييم.
        </p>
        <a className="button primary" href="#exam">
          جرّب محاكاة الفحص <ArrowDown size={18} aria-hidden="true" />
        </a>
        <p className="notice">
          <b>نموذج أولي</b> يساعد الفاحصة على تقييم جودة الرؤية واقتراح إعادة التقييم. مخرجاته لا تمثل تشخيصًا ولا
          تصنيف BI-RADS، وكل اقتراح منه يخضع لمراجعة الفاحصة وقرارها.
        </p>
      </div>
      <ScanPreview data={data} />
    </div>
  </section>
);
