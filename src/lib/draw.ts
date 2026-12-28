import type { Box, Detection, FrameQuality } from '../types';
import { percent } from './format';
import { decodeMask, GRID, hasIssue } from './quality';

/** Overlay colours. They carry meaning, so they stay the same everywhere. */
export const SIGNAL = { obscured: '#ffc94a', lesion: '#ff5a4e', expert: '#2ec4b6' };

type Ctx = CanvasRenderingContext2D;

export function paintObscured(ctx: Ctx, quality: FrameQuality, w: number, h: number) {
  if (!hasIssue(quality)) return;
  const cw = w / GRID;
  const ch = h / GRID;
  let any = false;
  ctx.fillStyle = 'rgba(255,201,74,0.36)';
  decodeMask(quality[3]).forEach((obscured, i) => {
    if (!obscured) return;
    any = true;
    // Whole pixels, so neighbouring cells meet without a visible seam.
    const x = Math.round((i % GRID) * cw);
    const y = Math.round(Math.floor(i / GRID) * ch);
    ctx.fillRect(x, y, Math.round(((i % GRID) + 1) * cw) - x, Math.round((Math.floor(i / GRID) + 1) * ch) - y);
  });
  if (!any) {
    // The whole frame is affected (wrong gain), so outline it instead.
    ctx.lineWidth = 6;
    ctx.strokeStyle = 'rgba(255,201,74,0.9)';
    ctx.strokeRect(3, 3, w - 6, h - 6);
  }
}

export function strokeBox(ctx: Ctx, box: Box | Detection, w: number, h: number) {
  ctx.strokeRect(box[0] * w, box[1] * h, (box[2] - box[0]) * w, (box[3] - box[1]) * h);
}

export function paintExperts(ctx: Ctx, boxes: Box[], w: number, h: number) {
  ctx.save();
  ctx.setLineDash([6, 5]);
  ctx.strokeStyle = SIGNAL.expert;
  ctx.lineWidth = 2;
  boxes.forEach((b) => strokeBox(ctx, b, w, h));
  ctx.restore();
}

export function paintLesions(ctx: Ctx, boxes: Detection[], w: number, h: number) {
  ctx.font = '600 13px "IBM Plex Sans Arabic", sans-serif';
  ctx.direction = 'rtl';
  ctx.textAlign = 'left';
  for (const b of boxes) {
    const x = b[0] * w;
    const y = b[1] * h;
    ctx.strokeStyle = SIGNAL.lesion;
    ctx.lineWidth = 3;
    strokeBox(ctx, b, w, h);
    const label = `مشتبه ${percent(b[4])}`;
    ctx.fillStyle = SIGNAL.lesion;
    ctx.fillRect(x - 1.5, Math.max(0, y - 23), ctx.measureText(label).width + 12, 23);
    ctx.fillStyle = '#2a0500';
    ctx.fillText(label, x + 5, Math.max(16, y - 7));
  }
}

/** Matches the canvas resolution to its size on screen and returns a cleared context. */
export function prepareCanvas(canvas: HTMLCanvasElement) {
  const ctx = canvas.getContext('2d');
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  if (!ctx || !w || !h) return null;
  const ratio = window.devicePixelRatio || 1;
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  return { ctx, w, h };
}

const SNAP = 240;

/** A still of the current video frame with its overlay, as a JPEG data URL. */
export function snapshot(video: HTMLVideoElement, overlay: { quality?: FrameQuality; box?: Detection }): string {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = SNAP;
  const ctx = canvas.getContext('2d');
  if (!ctx) return '';
  ctx.drawImage(video, 0, 0, SNAP, SNAP);
  if (overlay.quality) paintObscured(ctx, overlay.quality, SNAP, SNAP);
  if (overlay.box) {
    ctx.strokeStyle = SIGNAL.lesion;
    ctx.lineWidth = 4;
    strokeBox(ctx, overlay.box, SNAP, SNAP);
  }
  try {
    return canvas.toDataURL('image/jpeg', 0.82);
  } catch {
    return '';
  }
}
