import { useEffect, useState } from 'react';
import { ExamEngine } from './lib/exam';
import { AboutSections } from './sections/About';
import { CaseSection } from './sections/Case';
import { ExamSection } from './sections/Exam';
import { Hero } from './sections/Hero';
import { ResultsSection } from './sections/Results';
import { ShadowSection } from './sections/Shadows';
import type { ScanData } from './types';

interface Loaded {
  data: ScanData;
  engine: ExamEngine;
}

const LINKS = [
  ['#case', 'الحالة'],
  ['#exam', 'محاكاة الفحص'],
  ['#results', 'النتائج'],
  ['#how', 'كيف يشتغل'],
  ['#limits', 'القيود'],
];

export function App() {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    fetch('data.json', { signal: request.signal })
      .then((r) => (r.ok ? (r.json() as Promise<ScanData>) : Promise.reject(new Error(String(r.status)))))
      .then((data) => setLoaded({ data, engine: new ExamEngine(data) }))
      .catch(() => !request.signal.aborted && setFailed(true));
    return () => request.abort();
  }, []);

  return (
    <>
      <header className="topbar">
        <div className="wrap">
          <a className="brand" href="#top" dir="ltr">
            <span className="caliper" aria-hidden="true" />
            SonoGuard AI
          </a>
          <nav aria-label="أقسام الصفحة">
            {LINKS.map(([href, label]) => (
              <a key={href} href={href}>
                {label}
              </a>
            ))}
          </nav>
        </div>
      </header>
      <main id="top">
        <Hero data={loaded?.data ?? null} />
        <CaseSection />
        {loaded ? (
          <>
            <ExamSection {...loaded} />
            <ResultsSection {...loaded} />
          </>
        ) : (
          <section className="band dark loading" role="status">
            {failed ? 'تعذر تحميل البيانات. حدّث الصفحة وجرّب مرة ثانية.' : 'جاري تحميل البيانات…'}
          </section>
        )}
        <ShadowSection />
        <AboutSections />
      </main>
      <footer className="band dark">
        <div className="wrap">SonoGuard AI · نموذج أولي للعرض البحثي، غير معتمد للاستخدام السريري.</div>
      </footer>
    </>
  );
}
