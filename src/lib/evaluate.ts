import type { ScanData, ScanVideo } from '../types';
import { iou, trackedAlerts, untrackedAlerts, type Alert } from './tracker';

export interface Evaluation {
  /** Lesion videos alerted in the right place, out of `videos`. */
  found: number;
  videos: number;
  falseAlerts: number;
  falsePerMinute: number;
  normalMinutes: number;
  /** Median seconds to the first correct alert. */
  medianSeconds: number | null;
}

export const isLesion = (v: ScanVideo) => v.kind === 'benign' || v.kind === 'malignant';
export const isNormal = (v: ScanVideo) => v.kind === 'normal-eval';

function evaluate(data: ScanData, alertsFor: (v: ScanVideo) => Alert[]): Evaluation {
  const lesions = data.videos.filter(isLesion);
  const times: number[] = [];
  for (const v of lesions) {
    const correct = alertsFor(v).find(([f, box]) => v.gt[f].some((g) => iou(g, box) >= 0.3));
    if (correct) times.push(correct[0] / data.fps);
  }
  times.sort((a, b) => a - b);

  let falseAlerts = 0;
  let frames = 0;
  for (const v of data.videos.filter(isNormal)) {
    falseAlerts += alertsFor(v).length;
    frames += v.n;
  }
  const normalMinutes = frames / data.fps / 60;
  return {
    found: times.length,
    videos: lesions.length,
    falseAlerts,
    falsePerMinute: falseAlerts / normalMinutes,
    normalMinutes,
    medianSeconds: times.length ? times[Math.floor(times.length / 2)] : null,
  };
}

export const evaluateTracked = (data: ScanData, threshold: number) =>
  evaluate(data, (v) => trackedAlerts(v, threshold));

export const evaluateUntracked = (data: ScanData, threshold: number) =>
  evaluate(data, (v) => untrackedAlerts(v, threshold));

/** Alert thresholds offered in the interface: 0.10 to 0.75 in steps of 0.05. */
export const THRESHOLDS = Array.from({ length: 14 }, (_, i) => (10 + i * 5) / 100);
export const DEFAULT_THRESHOLD = 0.5;
