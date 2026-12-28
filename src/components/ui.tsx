import { useSyncExternalStore, type ReactNode } from 'react';
import type { ExamEngine } from '../lib/exam';

/** Marks a detail that is not known yet, so nothing is invented in its place. */
export const Todo = ({ children }: { children: ReactNode }) => <span className="todo">يُضاف: {children}</span>;

export const Stat = ({ value, lead, children }: { value: string; lead?: boolean; children: ReactNode }) => (
  <div className={lead ? 'stat lead' : 'stat'}>
    <b>{value}</b>
    <span>{children}</span>
  </div>
);

export function ThresholdControl({ engine, id }: { engine: ExamEngine; id: string }) {
  const threshold = useSyncExternalStore(engine.subscribe, () => engine.getState().threshold);
  return (
    <div className="threshold">
      <label htmlFor={id}>
        عتبة التنبيه <output htmlFor={id}>{threshold.toFixed(2)}</output>
      </label>
      <input
        id={id}
        type="range"
        min={10}
        max={75}
        step={5}
        value={Math.round(threshold * 100)}
        onChange={(e) => engine.setThreshold(Number(e.target.value) / 100)}
      />
      <span className="ends" aria-hidden="true">
        <span>تنبيهات أكثر</span>
        <span>تنبيهات أقل</span>
      </span>
    </div>
  );
}
