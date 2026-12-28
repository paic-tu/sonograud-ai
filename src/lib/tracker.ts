import type { Box, Detection, ScanVideo } from '../types';
import { visibleDetections } from './quality';

/** A finding must be seen in HITS of the last WINDOW frames of one track. */
export const HITS = 12;
export const WINDOW = 18;
const KEEP_CONFIDENCE = 0.2;
const MAX_MISSED = 12;

type AnyBox = Box | Detection;

export function iou(a: AnyBox, b: AnyBox): number {
  const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0]));
  const h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1]));
  const inter = w * h;
  const area = (r: AnyBox) => (r[2] - r[0]) * (r[3] - r[1]);
  return inter / (area(a) + area(b) - inter + 1e-9);
}

interface Track {
  box: Detection;
  last: number;
  hits: boolean[];
  alerted: boolean;
}

export type FrameTracker = (detections: Detection[]) => Detection | null;

/** Feed it one frame at a time. Returns a box when a finding is confirmed, once per lesion. */
export function createTracker(threshold: number): FrameTracker {
  let tracks: Track[] = [];
  const alerted: Detection[] = [];
  let frame = -1;

  return (detections) => {
    frame++;
    const candidates = detections
      .filter((d) => d[4] >= Math.min(threshold, KEEP_CONFIDENCE))
      .sort((a, b) => b[4] - a[4]);
    const used = new Set<number>();

    for (const track of tracks) {
      let best = -1;
      let bestIou = 0.2;
      candidates.forEach((c, i) => {
        const overlap = used.has(i) ? 0 : iou(track.box, c);
        if (overlap >= bestIou) {
          bestIou = overlap;
          best = i;
        }
      });
      if (best >= 0) {
        used.add(best);
        track.box = candidates[best];
        track.last = frame;
        track.hits.push(candidates[best][4] >= threshold);
      } else {
        track.hits.push(false);
      }
      if (track.hits.length > WINDOW) track.hits.shift();
    }

    candidates.forEach((c, i) => {
      if (!used.has(i)) tracks.push({ box: c, last: frame, hits: [c[4] >= threshold], alerted: false });
    });

    let confirmed: Detection | null = null;
    for (const track of tracks) {
      if (track.alerted || track.hits.filter(Boolean).length < HITS) continue;
      track.alerted = true;
      if (alerted.every((box) => iou(track.box, box) < 0.1)) {
        alerted.push(track.box);
        confirmed = track.box;
      }
    }
    tracks = tracks.filter((t) => frame - t.last <= MAX_MISSED);
    return confirmed;
  };
}

export type Alert = [frame: number, box: Detection];

export function trackedAlerts(video: ScanVideo, threshold: number): Alert[] {
  const next = createTracker(threshold);
  const alerts: Alert[] = [];
  visibleDetections(video).forEach((dets, f) => {
    const box = next(dets);
    if (box) alerts.push([f, box]);
  });
  return alerts;
}

/** The first version's rule (3 of 5 frames, no tracking), kept only for comparison. */
export function untrackedAlerts(video: ScanVideo, threshold: number): Alert[] {
  const alerts: Alert[] = [];
  const recent: boolean[] = [];
  video.det.forEach((dets, f) => {
    const hits = dets.filter((d) => d[4] >= threshold).sort((a, b) => b[4] - a[4]);
    recent.push(hits.length > 0);
    if (recent.length > 5) recent.shift();
    const top = hits[0];
    if (top && recent.filter(Boolean).length >= 3 && alerts.every(([, box]) => iou(top, box) < 0.05)) {
      alerts.push([f, top]);
    }
  });
  return alerts;
}
