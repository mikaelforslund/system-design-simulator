// Persistence (DESIGN §9): localStorage autosave, JSON export/import (zod + migrate), share by URL.
import { exportScenarioJson, importScenarioJson, migrate } from '../model/migrate';
import type { Scenario } from '../model/types';

export const LS_SCENARIO = 'sds:v1:scenario';
export const LS_PRESET = 'sds:v1:presetKey';
export const LS_PREFS = 'sds:v1:prefs';
export const SHARE_PREFIX = '#s1=';
export const SHARE_WARN_CHARS = 8000;

export function loadSaved(): { scenario: Scenario; presetKey: string | null } | null {
  try {
    const raw = localStorage.getItem(LS_SCENARIO);
    if (!raw) return null;
    const r = importScenarioJson(raw);
    if (!r.ok) return null;
    return { scenario: r.scenario, presetKey: localStorage.getItem(LS_PRESET) };
  } catch {
    return null;
  }
}

let timer: ReturnType<typeof setTimeout> | null = null;
/** Autosave, debounced 500 ms. */
export function autosave(s: Scenario, presetKey: string | null): void {
  if (timer) clearTimeout(timer);
  timer = setTimeout(() => {
    try {
      localStorage.setItem(LS_SCENARIO, exportScenarioJson(s));
      if (presetKey) localStorage.setItem(LS_PRESET, presetKey);
      else localStorage.removeItem(LS_PRESET);
    } catch {
      // storage full or disabled: autosave is best effort
    }
  }, 500);
}

export function downloadJson(s: Scenario): void {
  const blob = new Blob([exportScenarioJson(s)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `${(s.name || 'scenario').replace(/[^\w-]+/g, '-').toLowerCase()}.json`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export async function readJsonFile(file: File): Promise<{ ok: true; scenario: Scenario } | { ok: false; errors: string[] }> {
  const text = await file.text();
  return importScenarioJson(text);
}

// ---- share by URL: #s1= + base64url(deflate-raw(JSON)) ----

function toBase64Url(bytes: Uint8Array): string {
  let bin = '';
  for (let i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]!);
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4);
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

async function pipe(bytes: Uint8Array, stream: CompressionStream | DecompressionStream): Promise<Uint8Array> {
  const body = new Blob([bytes as BlobPart]).stream().pipeThrough(stream);
  return new Uint8Array(await new Response(body).arrayBuffer());
}

export async function encodeShare(s: Scenario): Promise<string> {
  const json = new TextEncoder().encode(JSON.stringify({ schemaVersion: s.schemaVersion, scenario: s }));
  return SHARE_PREFIX + toBase64Url(await pipe(json, new CompressionStream('deflate-raw')));
}

export async function decodeShare(hash: string): Promise<{ ok: true; scenario: Scenario } | { ok: false; errors: string[] }> {
  if (!hash.startsWith(SHARE_PREFIX)) return { ok: false, errors: ['not a share link'] };
  try {
    const bytes = await pipe(fromBase64Url(hash.slice(SHARE_PREFIX.length)), new DecompressionStream('deflate-raw'));
    return migrate(JSON.parse(new TextDecoder().decode(bytes)));
  } catch (e) {
    return { ok: false, errors: [`could not read the share link: ${(e as Error).message}`] };
  }
}
