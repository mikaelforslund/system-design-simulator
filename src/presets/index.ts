// Preset registry: 11 presets + Blank.
import type { PresetId } from '../model/ids';
import type { ComponentId } from '../model/ids';
import type { Scenario } from '../model/types';
import { aiPreset } from './ai';
import { blankPreset } from './blank';
import { bookingPreset } from './booking';
import { cachePreset } from './cache';
import { chatPreset } from './chat';
import { feedPreset } from './feed';
import { filesPreset } from './files';
import { payoutPreset } from './payout';
import { pushPreset } from './push';
import { ratePreset } from './rate';
import { urlPreset } from './url';
import { videoPreset } from './video';

export const PRESETS: Record<PresetId, () => Scenario> = {
  blank: blankPreset,
  url: urlPreset,
  rate: ratePreset,
  chat: chatPreset,
  video: videoPreset,
  cache: cachePreset,
  push: pushPreset,
  feed: feedPreset,
  files: filesPreset,
  payout: payoutPreset,
  booking: bookingPreset,
  ai: aiPreset,
};

export function loadPreset(id: PresetId): Scenario {
  return PRESETS[id]();
}

/** The designated weak-spot card of each preset: red at its peak (B4). Blank and URL have none. */
export const WEAK_SPOT: Record<PresetId, ComponentId | null> = {
  blank: null,
  url: null,
  rate: 'cache',
  chat: 'rtEdge',
  video: 'rtEdge',
  cache: 'cache',
  push: 'queue', // workers pull at full rate (amber); the queue backlog is the weak spot
  feed: 'queue',
  files: 'cdn',
  payout: 'identity',
  booking: 'primaryDb',
  ai: 'llm',
};

/** Cards allowed to be red at peak (B4). */
export const ALLOWED_RED: Record<PresetId, ComponentId[]> = {
  blank: ['app'],
  url: ['replicas'],
  rate: ['cache'],
  chat: ['rtEdge'],
  video: ['rtEdge'],
  cache: ['cache'],
  push: ['queue'],
  feed: ['queue'],
  files: ['cdn'],
  payout: ['identity', 'payments'],
  booking: ['primaryDb'],
  ai: ['llm', 'queue'],
};

/** Simulated seconds from the preset's start to its traffic peak (for weak-spot checks). */
export const PEAK_AT_S: Record<PresetId, number> = {
  blank: 10,
  url: 1800,
  rate: 10,
  chat: 1800,
  video: 90,
  cache: 10,
  push: 335,
  feed: 1800,
  files: 1800,
  payout: 635,
  booking: 335,
  ai: 1800,
};
