import { useEffect, useState, useSyncExternalStore } from 'react';
import { ClockMap } from '../components/ClockMap';
import { AlertList, CorrectionList } from '../components/Findings';
import { Report } from '../components/Report';
import { ScanScreen } from '../components/ScanScreen';
import { ScoreCard } from '../components/ScoreCard';
import type { ExamEngine } from '../lib/exam';
import type { ScanData } from '../types';

export function ExamSection({ data, engine }: { data: ScanData; engine: ExamEngine }) {
  const state = useSyncExternalStore(engine.subscribe, engine.getState);
  const [reportOpen, setReportOpen] = useState(false);
  const library = data.videos.filter((v) => v.id.startsWith('v'));
  const [selected, setSelected] = useState(library[0].id);
  const sweep = state.mode === 'sweep';

  useEffect(() => {
    if (state.finished && sweep) setReportOpen(true);
  }, [state.finished, sweep]);

  const openVideo = (id: string) => {
    setSelected(id);
    engine.openVideo(id);
  };

  return (
    <section className="band dark" id="exam">
      <div className="wrap">
        <p className="part">الجزء الثاني · فكرة تطويرية</p>
        <h2>SonoGuard AI: عين إضافية على جودة الفحص</h2>
        <p className="intro">
          من التحديات اللي فوق جت الفكرة: نظام يقيّم وضوح الرؤية أثناء الفحص ويقترح إعادة التقييم، ومعه تنبيه على
          الكتل المحتملة. التجربة تحت على فيديوهات بحثية عامة، وليست فيديوهات هذه الحالة.
        </p>

        <div className="modes">
          <div className="switch" role="group" aria-label="وضع العرض">
            <button aria-pressed={sweep} onClick={engine.openSweep}>
              محاكاة فحص كامل (الثدي الأيسر)
            </button>
            <button aria-pressed={!sweep} onClick={() => openVideo(selected)}>
              مكتبة الفيديوهات ({library.length})
            </button>
          </div>
          {!sweep && (
            <select aria-label="اختر فيديو" value={selected} onChange={(e) => openVideo(e.target.value)}>
              {library.map((v) => (
                <option key={v.id} value={v.id}>
                  {v.id} · {v.kind === 'malignant' ? 'خبيثة' : 'حميدة'} · {v.n} فريم
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="console">
          <ScanScreen data={data} engine={engine} state={state} />
          <aside>
            <ScoreCard score={state.score} episode={state.episode} />
            {sweep && <ClockMap state={state} onSelect={engine.goTo} />}
          </aside>
        </div>
        <div className="findings">
          <CorrectionList state={state} />
          <AlertList
            state={state}
            engine={engine}
            onFinish={() => {
              engine.finish();
              setReportOpen(true);
            }}
          />
        </div>
      </div>
      <Report state={state} open={reportOpen} onClose={() => setReportOpen(false)} />
    </section>
  );
}
