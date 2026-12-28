import type { Box, Detection, FrameQuality, ScanVideo } from '../types';

export const GRID = 16;
/** An issue must last this many frames before guidance is raised. */
export const FRAMES_TO_RAISE = 6;
/** Good frames in a row needed to close an issue (the re-assessment). */
export const FRAMES_TO_CLOSE = 10;
export const GOOD_SCORE = 80;
/** A "lesion" lying this much inside obscured tissue is the shadow itself. */
const OBSCURED_LIMIT = 0.35;

const maskCache = new Map<string, Uint8Array>();

export function decodeMask(hex: string): Uint8Array {
  const cached = maskCache.get(hex);
  if (cached) return cached;
  const cells = new Uint8Array(GRID * GRID);
  for (let i = 0; i < hex.length / 2; i++) {
    const byte = parseInt(hex.slice(i * 2, i * 2 + 2), 16);
    for (let bit = 0; bit < 8; bit++) cells[i * 8 + bit] = (byte >> (7 - bit)) & 1;
  }
  maskCache.set(hex, cells);
  return cells;
}

export const hasIssue = ([score, issue, probability]: FrameQuality) =>
  (issue !== 0 && probability >= 0.6) || score < 70;

function obscuredShare(mask: string, x0: number, x1: number, y0: number, y1: number): number {
  const cells = decodeMask(mask);
  let hit = 0;
  let total = 0;
  for (let y = y0; y < Math.min(GRID, y1); y++) {
    for (let x = x0; x < Math.min(GRID, x1); x++) {
      total++;
      hit += cells[y * GRID + x];
    }
  }
  return total ? hit / total : 0;
}

export function boxObscuredShare(box: Box | Detection, quality: FrameQuality): number {
  const x0 = Math.floor(box[0] * GRID);
  const y0 = Math.floor(box[1] * GRID);
  const x1 = Math.max(x0 + 1, Math.ceil(box[2] * GRID));
  const y1 = Math.max(y0 + 1, Math.ceil(box[3] * GRID));
  return obscuredShare(quality[3], x0, x1, y0, y1);
}

/** Share of the tissue below a box that the quality model marks as obscured. */
export function shadowBelow(box: Detection, quality: FrameQuality): number {
  return obscuredShare(
    quality[3],
    Math.floor(box[0] * GRID),
    Math.ceil(box[2] * GRID),
    Math.min(GRID - 1, Math.ceil(box[3] * GRID)),
    GRID,
  );
}

const visibleCache = new WeakMap<ScanVideo, Detection[][]>();

/** Detections per frame, without the boxes that are really shadow. */
export function visibleDetections(video: ScanVideo): Detection[][] {
  let frames = visibleCache.get(video);
  if (!frames) {
    const { qa } = video;
    frames = qa
      ? video.det.map((dets, f) => dets.filter((d) => boxObscuredShare(d, qa[f]) < OBSCURED_LIMIT))
      : video.det;
    visibleCache.set(video, frames);
  }
  return frames;
}

/** Frame ranges with limited visibility, for the timeline. */
export function issueSpans(video: ScanVideo): [start: number, end: number][] {
  const spans: [number, number][] = [];
  let run = 0;
  video.qa?.forEach((q, f) => {
    run = hasIssue(q) ? run + 1 : 0;
    if (run === FRAMES_TO_RAISE) spans.push([f - FRAMES_TO_RAISE + 1, f]);
    else if (run > FRAMES_TO_RAISE) spans[spans.length - 1][1] = f;
  });
  return spans;
}
