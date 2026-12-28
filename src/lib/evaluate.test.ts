import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { ScanData } from '../types';
import { evaluateTracked, evaluateUntracked } from './evaluate';
import { decodeMask } from './quality';

const data: ScanData = JSON.parse(readFileSync('public/data.json', 'utf8'));

/** These guard the published figures: a change here changes a number shown on the page. */
describe('published figures at the default threshold (0.50)', () => {
  const tracked = evaluateTracked(data, 0.5);
  const untracked = evaluateUntracked(data, 0.5);

  it('alerts on 33 of 37 lesion videos', () => {
    expect([tracked.found, tracked.videos]).toEqual([33, 37]);
  });

  it('raises 2 false alerts with tracking and 10 without, over 3.1 minutes', () => {
    expect([tracked.falseAlerts, untracked.falseAlerts]).toEqual([2, 10]);
    expect(tracked.normalMinutes).toBeCloseTo(3.1, 1);
    expect(tracked.falsePerMinute).toBeCloseTo(0.65, 2);
    expect(untracked.falsePerMinute).toBeCloseTo(3.2, 1);
  });

  it('keeps the shadow figures and their denominators', () => {
    const q = data.quality_metrics;
    expect([Math.round(q.real_band_detected * q.real_band_frames), q.real_band_frames]).toEqual([173, 182]);
    expect([Math.round(q.clean_flagged * q.real_clear_frames), q.real_clear_frames]).toEqual([56, 585]);
  });
});

it('decodes the obscured mask most significant bit first', () => {
  const cells = decodeMask('8001' + '0'.repeat(60));
  expect([cells[0], cells[1], cells[14], cells[15]]).toEqual([1, 0, 0, 1]);
});
