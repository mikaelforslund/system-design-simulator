// Share by URL (DESIGN §9): #s1= + base64url(deflate-raw) round trip; preset scenarios stay short.
import { describe, expect, it } from 'vitest';
import { decodeShare, encodeShare, SHARE_PREFIX, SHARE_WARN_CHARS } from '../../src/store/persistence';
import { PRESETS } from '../../src/presets';
import { PRESET_IDS } from '../../src/model/ids';

describe('share links', () => {
  it('round-trips every preset unchanged', async () => {
    for (const id of PRESET_IDS) {
      const s = PRESETS[id]();
      const hash = await encodeShare(s);
      expect(hash.startsWith(SHARE_PREFIX)).toBe(true);
      expect(hash).toMatch(/^#s1=[A-Za-z0-9_-]+$/);
      expect(hash.length).toBeLessThan(SHARE_WARN_CHARS);
      const r = await decodeShare(hash);
      if (!r.ok) throw new Error(r.errors.join('; '));
      expect(r.scenario).toEqual(s);
    }
  });

  it('rejects a damaged link with a message', async () => {
    const r = await decodeShare('#s1=not-really-deflate');
    expect(r.ok).toBe(false);
  });
});
