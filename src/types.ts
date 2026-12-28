/** Normalised box: x0, y0, x1, y1, each 0 to 1. */
export type Box = readonly [number, number, number, number];
/** A box followed by the model's confidence. */
export type Detection = readonly [number, number, number, number, number];
/** Visibility score (0 to 100), issue class, class probability, obscured 16x16 mask as hex. */
export type FrameQuality = readonly [score: number, issue: number, probability: number, mask: string];

export interface ScanVideo {
  id: string;
  kind: string;
  /** Number of frames. */
  n: number;
  /** Expert boxes per frame. */
  gt: Box[][];
  /** Model detections per frame. */
  det: Detection[][];
  /** Scan quality per frame. Missing on the clips used only to count false alerts. */
  qa?: FrameQuality[];
}

export type SegmentType = 'clean' | 'shadow' | 'contact' | 'gain_low' | 'lesion';

export interface Segment {
  hour: number | null;
  video: string;
  type: SegmentType;
}

export interface ScanData {
  videos: ScanVideo[];
  sweep: Segment[];
  fps: number;
  image_metrics: { map50: number; n: number; ms_per_frame: number };
  quality_metrics: {
    real_clear_frames: number;
    real_band_frames: number;
    real_band_detected: number;
    real_band_iou: number;
    n_frames: number;
    clean_flagged: number;
    detect_rate: { shadow: number; contact: number; gain_low: number; gain_high: number };
  };
}
