// Preset and demo catalogue for the control bar.
import type { PresetId } from '../model/ids';
import type { Scenario } from '../model/types';
import { PRESETS } from '../presets';
import { breakerDemo, flappingDemo, rateLimitDemo, retryBackoffDemo, retryStormDemo } from '../presets/demos';

export interface CatalogEntry {
  key: string;
  label: string;
  group: 'Presets' | 'Teaching demos';
  make: () => Scenario;
}

const PRESET_LABELS: Record<PresetId, string> = {
  blank: 'Custom',
  url: 'URL shortener',
  rate: 'Rate limiter',
  chat: 'Chat',
  video: 'Video conferencing',
  cache: 'Distributed cache',
  push: 'Notification platform',
  feed: 'News feed',
  files: 'File storage',
  payout: 'Grant payout',
  booking: 'Clinic booking',
  ai: 'AI helpline',
};

export const CATALOG: CatalogEntry[] = [
  ...(Object.keys(PRESETS) as PresetId[]).map((id) => ({
    key: id,
    label: PRESET_LABELS[id],
    group: 'Presets' as const,
    make: PRESETS[id],
  })),
  { key: 'demo:retryStorm', label: 'Demo 1: retry storm', group: 'Teaching demos', make: retryStormDemo },
  { key: 'demo:retryBackoff', label: 'Demo 1b: storm with backoff', group: 'Teaching demos', make: retryBackoffDemo },
  { key: 'demo:breaker', label: 'Demo 2: breaker saves the day', group: 'Teaching demos', make: breakerDemo },
  { key: 'demo:flapping', label: 'Demo 3: flapping autoscaler', group: 'Teaching demos', make: () => flappingDemo(false) },
  { key: 'demo:rateLimitOn', label: 'Demo 4: rate limit on', group: 'Teaching demos', make: () => rateLimitDemo(true) },
  { key: 'demo:rateLimitOff', label: 'Demo 4b: rate limit off', group: 'Teaching demos', make: () => rateLimitDemo(false) },
];

export const CATALOG_BY_KEY = new Map(CATALOG.map((e) => [e.key, e]));
