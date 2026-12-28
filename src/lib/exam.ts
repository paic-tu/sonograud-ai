import type { Detection, FrameQuality, ScanData, ScanVideo, Segment } from '../types';
import { paintExperts, paintLesions, paintObscured, prepareCanvas, snapshot } from './draw';
import { DEFAULT_THRESHOLD } from './evaluate';
import { FRAMES_TO_CLOSE, FRAMES_TO_RAISE, GOOD_SCORE, hasIssue, shadowBelow, visibleDetections } from './quality';
import { sounds, unlockSound } from './sound';
import { createTracker, iou, type FrameTracker } from './tracker';

export type Mode = 'sweep' | 'library';
/** Quality issue classes from the model, plus shadow that belongs to a finding. */
export const POSTERIOR_SHADOW = 9;

export interface LesionAlert {
  id: number;
  segment: number;
  frame: number;
  hour: number | null;
  video: string;
  box: Detection;
  seconds: number;
  image: string;
  reviewed: boolean;
}

export interface QualityEpisode {
  id: number;
  segment: number;
  hour: number | null;
  video: string;
  kind: number;
  worst: number;
  before: string;
  after: { score: number; image: string } | null;
}

export interface HourState {
  scanned: boolean;
  sum: number;
  count: number;
  /** A quality problem is still waiting for a correction. */
  open: boolean;
  fixed: boolean;
  posterior: boolean;
}

export interface ExamState {
  mode: Mode;
  segments: Segment[];
  index: number;
  frame: number;
  playing: boolean;
  started: boolean;
  finished: boolean;
  score: number;
  threshold: number;
  episode: QualityEpisode | null;
  alarm: boolean;
  corrected: QualityEpisode | null;
  alerts: LesionAlert[];
  fixes: QualityEpisode[];
  hours: Record<number, HourState>;
}

export interface OverlayOptions {
  obscured: boolean;
  experts: boolean;
  sound: boolean;
}

export const ALL_HOURS = Array.from({ length: 12 }, (_, i) => i + 1);
const NEW_HOUR: HourState = { scanned: false, sum: 0, count: 0, open: false, fixed: false, posterior: false };
const ALARM_MS = 1800;
const TOAST_MS = 3200;

export const hourScore = (h?: HourState) => (h?.scanned && h.count ? h.sum / h.count : null);

export type HourStatus = 'unscanned' | 'lesion' | 'limited' | 'reviewed' | 'good';

export function hourStatus(state: ExamState, hour: number): HourStatus {
  const h = state.hours[hour];
  if (!h?.scanned) return 'unscanned';
  const alerts = state.alerts.filter((a) => a.hour === hour);
  if (alerts.some((a) => !a.reviewed)) return 'lesion';
  if (h.open) return 'limited';
  return alerts.length ? 'reviewed' : 'good';
}

const freshExam = () => ({
  index: 0,
  frame: 0,
  playing: false,
  started: false,
  finished: false,
  episode: null,
  alarm: false,
  corrected: null,
  alerts: [],
  fixes: [],
  hours: {},
});

/**
 * Runs the exam: follows the video frame by frame, applies the tracking and quality rules to the
 * precomputed model results, and publishes a new immutable state for React after each change.
 */
export class ExamEngine {
  private state: ExamState;
  private listeners = new Set<() => void>();
  private readonly videos: Map<string, ScanVideo>;
  private video: HTMLVideoElement | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private overlay: OverlayOptions = { obscured: true, experts: false, sound: true };
  private raf = 0;
  private nextId = 1;

  // Per-clip counters. They restart with every clip.
  private lastFrame = -1;
  private tracker: FrameTracker = createTracker(DEFAULT_THRESHOLD);
  private badRun = 0;
  private goodRun = 0;
  private recentLesions: [frame: number, box: Detection][] = [];
  private alarmAt = 0;
  private toastAt = 0;

  constructor(private readonly data: ScanData) {
    this.videos = new Map(data.videos.map((v) => [v.id, v]));
    this.state = {
      ...freshExam(),
      mode: 'sweep',
      segments: data.sweep,
      threshold: DEFAULT_THRESHOLD,
      score: this.videos.get(data.sweep[0].video)?.qa?.[0][0] ?? 0,
    };
  }

  // ---------- store ----------
  getState = () => this.state;
  subscribe = (listener: () => void) => {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  };
  private set(patch: Partial<ExamState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l());
  }
  private setHour(hour: number | null, patch: Partial<HourState>) {
    if (!hour) return;
    const { hours } = this.state;
    this.set({ hours: { ...hours, [hour]: { ...NEW_HOUR, ...hours[hour], ...patch } } });
  }

  // ---------- wiring ----------
  attach(video: HTMLVideoElement, canvas: HTMLCanvasElement) {
    this.video = video;
    this.canvas = canvas;
    video.addEventListener('ended', this.onEnded);
    this.load(this.state.index, this.state.frame);
    const loop = () => {
      this.tick();
      this.raf = requestAnimationFrame(loop);
    };
    loop();
    return () => {
      cancelAnimationFrame(this.raf);
      video.removeEventListener('ended', this.onEnded);
      video.pause();
      this.video = this.canvas = null;
    };
  }
  setOverlay(options: OverlayOptions) {
    this.overlay = options;
  }

  // ---------- controls ----------
  togglePlay = () => {
    if (this.state.playing) this.pause();
    else this.play();
  };
  private play() {
    if (this.state.finished) this.restart();
    unlockSound();
    this.set({ playing: true, started: true });
    void this.video?.play().catch(() => this.set({ playing: false }));
  }
  pause = () => {
    this.video?.pause();
    if (this.state.playing) this.set({ playing: false });
  };
  restart = () => {
    this.video?.pause();
    this.set(freshExam());
    this.load(0, 0);
  };
  goTo = (index: number) => {
    this.leaveClip();
    this.set({ finished: false });
    this.load(index, 0);
    if (this.state.playing) void this.video?.play().catch(() => this.set({ playing: false }));
  };
  returnTo = (alert: LesionAlert) => {
    this.pause();
    this.leaveClip();
    this.set({ finished: false });
    this.load(alert.segment, alert.frame);
  };
  review = (id: number) =>
    this.set({ alerts: this.state.alerts.map((a) => (a.id === id ? { ...a, reviewed: true } : a)) });
  setThreshold = (threshold: number) => {
    this.tracker = createTracker(threshold);
    this.set({ threshold });
  };
  openSweep = () => this.switchTo('sweep', this.data.sweep);
  openVideo = (id: string) => this.switchTo('library', [{ hour: null, video: id, type: 'lesion' }]);
  private switchTo(mode: Mode, segments: Segment[]) {
    this.video?.pause();
    this.set({ ...freshExam(), mode, segments });
    this.load(0, 0);
  }
  /** Ends the exam, so an uncorrected problem in the current clip stays marked in the report. */
  finish = () => {
    this.pause();
    this.leaveClip();
  };

  // ---------- clips ----------
  private current() {
    const segment = this.state.segments[this.state.index];
    const video = this.videos.get(segment.video);
    if (!video) throw new Error(`Unknown video ${segment.video}`);
    return { segment, video };
  }
  private load(index: number, frame: number) {
    this.lastFrame = frame - 1;
    this.tracker = createTracker(this.state.threshold);
    this.badRun = this.goodRun = 0;
    this.recentLesions = [];
    this.set({ index, frame, episode: null });
    const { video } = this.current();
    this.set({ score: video.qa?.[frame][0] ?? 0 });
    if (!this.video) return;
    const src = `media/${video.id}.mp4`;
    if (!this.video.src.endsWith(src)) this.video.src = src;
    this.video.currentTime = frame / this.data.fps + 0.001;
  }
  private leaveClip() {
    const { episode } = this.state;
    if (episode && episode.kind !== POSTERIOR_SHADOW) this.setHour(episode.hour, { open: true });
    this.set({ episode: null });
  }
  private onEnded = () => {
    this.advance(this.current().video.n - 1);
    this.leaveClip();
    if (this.state.index < this.state.segments.length - 1) {
      this.load(this.state.index + 1, 0);
      void this.video?.play().catch(() => this.set({ playing: false }));
    } else {
      this.set({ playing: false, finished: true });
    }
  };

  // ---------- per frame ----------
  private tick() {
    if (!this.video) return;
    const { video, segment } = this.current();
    const frame = Math.min(video.n - 1, Math.floor(this.video.currentTime * this.data.fps));
    if (this.state.playing && !this.video.paused) this.advance(frame);
    else if (frame !== this.state.frame) this.set({ frame, score: video.qa?.[frame][0] ?? 0 });

    if (segment.hour && !this.state.hours[segment.hour]?.scanned && frame >= video.n * 0.6) {
      this.setHour(segment.hour, { scanned: true });
    }
    const now = performance.now();
    if (this.state.alarm && now - this.alarmAt > ALARM_MS) this.set({ alarm: false });
    if (this.state.corrected && now - this.toastAt > TOAST_MS) this.set({ corrected: null });
    this.draw(video, frame);
  }

  /** Processes every frame up to `frame`, so none is skipped on a slow screen. */
  private advance(frame: number) {
    if (frame <= this.lastFrame) return;
    const { video, segment } = this.current();
    const visible = visibleDetections(video);
    let sum = 0;
    let count = 0;
    for (let f = this.lastFrame + 1; f <= frame; f++) {
      const box = this.tracker(visible[f]);
      const known = this.state.alerts.filter((a) => a.segment === this.state.index);
      if (box && known.every((a) => iou(a.box, box) < 0.1)) this.raiseAlert(f, video, segment, box);
      const top = visible[f].find((d) => d[4] >= this.state.threshold);
      if (top) this.recentLesions.push([f, top]);
      if (this.recentLesions.length > 40) this.recentLesions.shift();
      const quality = video.qa?.[f];
      if (!quality) continue;
      this.assess(f, video, segment, quality);
      sum += quality[0];
      count++;
    }
    this.lastFrame = frame;
    if (segment.hour) {
      const h = this.state.hours[segment.hour] ?? NEW_HOUR;
      this.setHour(segment.hour, { sum: h.sum + sum, count: h.count + count });
    }
    this.set({ frame, score: video.qa?.[frame][0] ?? 0 });
  }

  private raiseAlert(frame: number, video: ScanVideo, segment: Segment, box: Detection) {
    if (!this.video) return;
    const alert: LesionAlert = {
      id: this.nextId++,
      segment: this.state.index,
      frame,
      hour: segment.hour,
      video: video.id,
      box,
      seconds: frame / this.data.fps,
      image: snapshot(this.video, { box }),
      reviewed: false,
    };
    this.alarmAt = performance.now();
    this.set({ alerts: [...this.state.alerts, alert], alarm: true });
    if (this.overlay.sound) sounds.lesion();
    navigator.vibrate?.([120, 60, 120]);
  }

  private assess(frame: number, video: ScanVideo, segment: Segment, quality: FrameQuality) {
    if (!this.video) return;
    const bad = hasIssue(quality);
    this.badRun = bad ? this.badRun + 1 : 0;
    this.goodRun = !bad && quality[0] >= GOOD_SCORE ? this.goodRun + 1 : 0;

    if (!this.state.episode && this.badRun >= FRAMES_TO_RAISE) {
      let kind = quality[1] || 1;
      // Shadow under a tracked finding is a sign to document, not a technique error.
      const underFinding = this.recentLesions.some(([f, b]) => frame - f < 30 && shadowBelow(b, quality) > 0.3);
      if (kind === 1 && underFinding) kind = POSTERIOR_SHADOW;
      const episode: QualityEpisode = {
        id: this.nextId++,
        segment: this.state.index,
        hour: segment.hour,
        video: video.id,
        kind,
        worst: quality[0],
        before: snapshot(this.video, { quality }),
        after: null,
      };
      this.setHour(segment.hour, kind === POSTERIOR_SHADOW ? { posterior: true } : { open: true });
      this.set({ episode });
      if (kind !== POSTERIOR_SHADOW && this.overlay.sound) sounds.quality();
    }

    const { episode } = this.state;
    if (!episode) return;
    if (this.goodRun >= FRAMES_TO_CLOSE) {
      if (episode.kind !== POSTERIOR_SHADOW) {
        const fix = { ...episode, after: { score: quality[0], image: snapshot(this.video, {}) } };
        // Replaying a clip replaces its earlier entry instead of counting it twice.
        const others = this.state.fixes.filter((x) => x.segment !== fix.segment || x.kind !== fix.kind);
        this.toastAt = performance.now();
        this.setHour(segment.hour, { open: false, fixed: true });
        this.set({ fixes: [...others, fix], corrected: fix });
        if (this.overlay.sound) sounds.corrected();
      }
      this.set({ episode: null });
    } else if (quality[0] < episode.worst - 4) {
      this.set({ episode: { ...episode, worst: quality[0], before: snapshot(this.video, { quality }) } });
    }
  }

  private draw(video: ScanVideo, frame: number) {
    const target = this.canvas && prepareCanvas(this.canvas);
    if (!target) return;
    const { ctx, w, h } = target;
    const quality = video.qa?.[frame];
    if (this.overlay.obscured && quality) paintObscured(ctx, quality, w, h);
    if (this.overlay.experts) paintExperts(ctx, video.gt[frame], w, h);
    paintLesions(ctx, visibleDetections(video)[frame].filter((d) => d[4] >= this.state.threshold), w, h);
  }
}
