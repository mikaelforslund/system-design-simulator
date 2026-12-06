// UI state (zustand). The scenario lives here; the engine runs in the worker and posts snapshots.
// While stopped, the canvas shows the static plan ("planned (peak)", R14).
import { nameOf } from '../content/names';
import { create } from 'zustand';
import type { EngineEvent, SimSnapshot } from '../engine/types';
import { cloneScenario, setLinkedCapacity } from '../model/defaults';
import type { ComponentId } from '../model/ids';
import type { FailureEvent, Scenario } from '../model/types';
import type { FromWorker, Speed, Status, ToWorker } from '../worker/protocol';
import { avgNodesOfRun, clearHistory, recordSnapshot, runPeaks } from './history';
import type { LogEntry } from '../edu/sessionLog';
import { summarize, type RunRecord } from '../edu/compare';
import { autosave } from './persistence';
import { planSnapshot } from './planSnapshot';
import { CATALOG_BY_KEY } from './presetCatalog';

const LS_ASK_BECAUSE = 'sds:v1:askBecause';
function readAskBecause(): boolean {
  try {
    return localStorage.getItem(LS_ASK_BECAUSE) === '1';
  } catch {
    return false;
  }
}

export type DrawerSection = 'settings' | 'failures' | 'autoscale' | 'formula' | 'resilience';
export type InsightsTab = 'bottleneck' | 'events' | 'challenge' | 'guided' | 'compare' | 'cost' | 'log';
export interface InterviewState {
  /** performance.now() at start, minus paused time */
  startedAt: number;
  finished: boolean;
}
export type MobileTab = 'inputs' | 'canvas' | 'details' | 'insights';

export interface UiState {
  scenario: Scenario;
  presetKey: string | null;
  /** the scenario differs from the preset it was loaded from */
  modified: boolean;
  status: Status;
  speed: Speed;
  actualSpeed: number;
  live: SimSnapshot | null;
  plan: SimSnapshot;
  events: EngineEvent[];
  selected: ComponentId | 'rejected' | null;
  drawerOpen: boolean;
  drawerSection: DrawerSection;
  view: 'canvas' | 'table';
  zoom: number;
  insightsOpen: boolean;
  mobileTab: MobileTab;
  helpOpen: boolean;
  toast: string | null;
  workerReady: boolean;
  insightsTab: InsightsTab;
  /** challenge mode: derived numbers and node recommendations are masked (§8.1) */
  challengeMode: boolean;
  /** cost lens: monthly cost on cards (§8.9) */
  costLens: boolean;
  /** cost lens: price a whole month at peak */
  costWorstCase: boolean;
  /** cost lens: event days per month override (null = the preset's) */
  costDays: number | null;
  sessionLog: LogEntry[];
  /** card just turned on, waiting for a "because" (§8.2) */
  becauseFor: ComponentId | null;
  /** opt-in: ask "because…" on every card turned on (always asked in challenge and interview mode) */
  askBecause: boolean;
  runs: RunRecord[];
  interview: InterviewState | null;
  /** edge whose resilience editor should be expanded in the drawer */
  edgeFocus: string | null;
}

export interface UiActions {
  edit(fn: (s: Scenario) => void): void;
  replaceScenario(s: Scenario, presetKey: string | null): void;
  loadPreset(key: string): void;
  resetToPreset(): void;
  start(): void;
  pause(): void;
  resume(): void;
  togglePlay(): void;
  step(): void;
  stop(): void;
  setSpeed(sp: Speed): void;
  skipTo(tS: number): void;
  inject(componentId: ComponentId, kind: FailureEvent['kind'], durationS: number | null): void;
  schedule(f: Omit<FailureEvent, 'id'>): void;
  restore(id: ComponentId): void;
  select(id: ComponentId | 'rejected' | null, section?: DrawerSection): void;
  closeDrawer(): void;
  setView(v: 'canvas' | 'table'): void;
  setZoom(z: number): void;
  setInsightsOpen(v: boolean): void;
  setMobileTab(t: MobileTab): void;
  setHelpOpen(v: boolean): void;
  showToast(msg: string): void;
  toggleCard(id: ComponentId): void;
  nudgeNodes(id: ComponentId, delta: number): void;
  setCapacity(id: ComponentId, cap: number | null): void;
  setInsightsTab(t: InsightsTab): void;
  setChallengeMode(v: boolean): void;
  setCostLens(v: boolean): void;
  setCostBasis(worstCase: boolean, days: number | null): void;
  addLog(action: string, componentId?: string, reason?: string): void;
  answerBecause(reason: string | null): void;
  setAskBecause(on: boolean): void;
  clearLog(): void;
  saveRun(name: string): void;
  deleteRun(id: string): void;
  startInterview(): void;
  finishInterview(summary: Record<string, string> | null): void;
  openEdge(edgeId: string): void;
}

// ---- worker connection (browser only; tests and SSR never create one) ----
type Port = { send(msg: ToWorker): void };
let port: Port | null = null;

export function connectWorker(p: Port): void {
  port = p;
  const s = useUi.getState();
  p.send({ type: 'init', scenario: s.scenario });
  p.send({ type: 'setSpeed', speed: s.speed });
}

const send = (msg: ToWorker) => port?.send(msg);

// updateScenario at most 10/s while dragging (§8.5), trailing edge always sent
let lastSent = 0;
let pending: ReturnType<typeof setTimeout> | null = null;
function pushScenario(): void {
  const flush = () => {
    pending = null;
    lastSent = performance.now();
    send({ type: 'updateScenario', scenario: useUi.getState().scenario, reason: 'edit' });
  };
  const wait = 100 - (performance.now() - lastSent);
  if (wait <= 0) flush();
  else if (!pending) pending = setTimeout(flush, wait);
}

let toastTimer: ReturnType<typeof setTimeout> | null = null;

/** Below this window height the drawer and the expanded insights panel are mutually exclusive. */
export const SHORT_VIEWPORT_PX = 800;
const LS_LOG = 'sds:v1:log';
const LS_RUNS = 'sds:v1:runs';
function loadJson<T>(key: string, fallback: T): T {
  try {
    const raw = typeof localStorage === 'undefined' ? null : localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}
function saveJson(key: string, v: unknown): void {
  try {
    localStorage.setItem(key, JSON.stringify(v));
  } catch {
    // storage full or unavailable: keep in memory only
  }
}

export const useUi = create<UiState & UiActions>()((set, get) => {
  const initial = CATALOG_BY_KEY.get('blank')!.make();
  const afterEdit = (scenario: Scenario, extra: Partial<UiState> = {}) => {
    set({ scenario, plan: planSnapshot(scenario), modified: get().presetKey !== null, ...extra });
    autosave(scenario, get().presetKey);
    pushScenario();
  };
  return {
    scenario: initial,
    presetKey: 'blank',
    modified: false,
    status: 'stopped',
    speed: 1,
    actualSpeed: 0,
    live: null,
    plan: planSnapshot(initial),
    events: [],
    selected: 'clients', // user request: start with Clients selected so the drawer is visible
    drawerOpen: true,
    drawerSection: 'settings',
    view: 'canvas',
    zoom: 1,
    insightsOpen: false, // user request: insights docked at the bottom, collapsed by default
    mobileTab: 'canvas',
    helpOpen: false,
    toast: null,
    workerReady: false,
    insightsTab: 'bottleneck',
    challengeMode: false,
    costLens: false,
    costWorstCase: false,
    costDays: null,
    sessionLog: loadJson<LogEntry[]>(LS_LOG, []),
    becauseFor: null,
    askBecause: readAskBecause(),
    runs: loadJson<RunRecord[]>(LS_RUNS, []),
    interview: null,
    edgeFocus: null,

    edit(fn) {
      const next = cloneScenario(get().scenario);
      fn(next);
      afterEdit(next);
    },
    replaceScenario(s, presetKey) {
      const scenario = cloneScenario(s);
      set({ presetKey, modified: false, live: null, events: [], status: 'stopped' });
      clearHistory();
      set({ scenario, plan: planSnapshot(scenario) });
      autosave(scenario, presetKey);
      send({ type: 'init', scenario });
      send({ type: 'setSpeed', speed: get().speed });
    },
    loadPreset(key) {
      const e = CATALOG_BY_KEY.get(key);
      if (!e) return;
      get().replaceScenario(e.make(), key);
    },
    resetToPreset() {
      const k = get().presetKey;
      if (k) get().loadPreset(k);
    },
    start() {
      if (get().status === 'running') return;
      set({ status: 'running' });
      send({ type: get().status === 'paused' ? 'resume' : 'start' });
    },
    pause() {
      if (get().status !== 'running') return;
      set({ status: 'paused' });
      send({ type: 'pause' });
    },
    resume() {
      set({ status: 'running' });
      send({ type: 'resume' });
    },
    togglePlay() {
      const st = get().status;
      if (st === 'running') get().pause();
      else if (st === 'paused') get().resume();
      else {
        set({ status: 'running' });
        send({ type: 'start' });
      }
    },
    step() {
      if (get().status === 'running') return;
      set({ status: 'paused' });
      send({ type: 'step' });
    },
    stop() {
      set({ status: 'stopped', live: null, events: [] });
      clearHistory();
      // manual injections are cleared by Stop (R9)
      const s = get().scenario;
      if (s.failures.some((f) => f.manual)) {
        const next = cloneScenario(s);
        next.failures = next.failures.filter((f) => !f.manual);
        set({ scenario: next, plan: planSnapshot(next) });
      }
      send({ type: 'stop' });
    },
    setSpeed(speed) {
      set({ speed });
      send({ type: 'setSpeed', speed });
    },
    skipTo(tS) {
      if (get().status === 'stopped') set({ status: 'paused' });
      send({ type: 'skipTo', tS });
    },
    inject(componentId, kind, durationS) {
      send({ type: 'inject', failure: { componentId, kind, durationS } });
      if (get().status === 'stopped') set({ status: 'paused' });
    },
    schedule(f) {
      get().edit((s) => {
        s.failures.push({ ...f, id: `sched-${s.failures.length + 1}-${Math.round(f.atS)}` });
      });
    },
    restore(id) {
      send({ type: 'restore', componentId: id });
    },
    select(id, section) {
      // short windows: the drawer and the expanded insights panel take turns
      const short = typeof innerHeight === 'number' && innerHeight < SHORT_VIEWPORT_PX;
      set({ selected: id, drawerOpen: id !== null, drawerSection: section ?? 'settings', mobileTab: id ? 'details' : get().mobileTab, ...(short && id !== null ? { insightsOpen: false } : {}) });
    },
    closeDrawer() {
      const card = get().selected;
      set({ drawerOpen: false });
      // Return focus to the card the drawer was opened from.
      if (card) requestAnimationFrame(() => document.querySelector<SVGGElement>(`[data-card="${card}"]`)?.focus());
    },
    setView(view) {
      set({ view });
    },
    setZoom(zoom) {
      set({ zoom: Math.max(0.6, Math.min(2.5, zoom)) });
    },
    setInsightsOpen(insightsOpen) {
      const short = typeof innerHeight === 'number' && innerHeight < SHORT_VIEWPORT_PX;
      set({ insightsOpen, ...(short && insightsOpen ? { drawerOpen: false } : {}) });
    },
    setMobileTab(mobileTab) {
      set({ mobileTab });
    },
    setHelpOpen(helpOpen) {
      set({ helpOpen });
    },
    showToast(toast) {
      set({ toast });
      if (toastTimer) clearTimeout(toastTimer);
      toastTimer = setTimeout(() => set({ toast: null }), 4000);
    },
    toggleCard(id) {
      if (id === 'clients') return;
      const turningOn = !get().scenario.components[id].enabled;
      get().edit((s) => {
        s.components[id].enabled = !s.components[id].enabled;
      });
      // The "because" prompt only appears in challenge or interview mode, or when the learner opted in.
      const st = get();
      if (turningOn && (st.askBecause || st.challengeMode || st.interview)) set({ becauseFor: id });
      else get().addLog(turningOn ? 'turned on' : 'turned off', id);
    },
    setInsightsTab(insightsTab) {
      set({ insightsTab });
      get().setInsightsOpen(true);
    },
    setChallengeMode(challengeMode) {
      set({ challengeMode });
      get().addLog(challengeMode ? 'challenge mode on' : 'challenge mode off');
    },
    setCostLens(costLens) {
      set({ costLens });
    },
    setCostBasis(costWorstCase, costDays) {
      set({ costWorstCase, costDays });
    },
    addLog(action, componentId, reason) {
      const st = get();
      const snap = st.status !== 'stopped' && st.live ? st.live : st.plan;
      const entry: LogEntry = {
        wallTime: new Date().toISOString(),
        simT: st.status === 'stopped' ? 0 : snap.t,
        action,
        keyMetrics: {
          success: `${(snap.headlineLive.successRate * 100).toFixed(1)}%`,
          p99: `${snap.headlineLive.p99.toFixed(0)} ms`,
          bottleneck: snap.bottleneck ? nameOf(snap.bottleneck.id) : 'none',
        },
      };
      if (componentId) entry.componentId = componentId;
      if (reason) entry.reason = reason;
      const sessionLog = [...st.sessionLog, entry].slice(-500);
      set({ sessionLog });
      saveJson(LS_LOG, sessionLog);
    },
    setAskBecause(askBecause) {
      set({ askBecause });
      try {
        localStorage.setItem(LS_ASK_BECAUSE, askBecause ? '1' : '0');
      } catch {
        /* storage unavailable */
      }
    },
    answerBecause(reason) {
      const id = get().becauseFor;
      set({ becauseFor: null });
      if (id) get().addLog('turned on', id, reason ?? undefined);
    },
    clearLog() {
      set({ sessionLog: [] });
      saveJson(LS_LOG, []);
    },
    saveRun(name) {
      const st = get();
      const snap = st.status !== 'stopped' && st.live ? st.live : st.plan;
      const rec: RunRecord = {
        id: `run-${Date.now().toString(36)}`,
        name,
        savedAt: new Date().toISOString(),
        scenario: cloneScenario(st.scenario),
        summary: summarize(st.scenario, snap, st.live ? { ...runPeaks(), avgNodes: avgNodesOfRun() } : {}),
      };
      const runs = [...st.runs, rec].slice(-20);
      set({ runs });
      saveJson(LS_RUNS, runs);
      get().addLog(`saved run "${name}"`);
    },
    deleteRun(id) {
      const runs = get().runs.filter((r) => r.id !== id);
      set({ runs });
      saveJson(LS_RUNS, runs);
    },
    startInterview() {
      set({ interview: { startedAt: performance.now(), finished: false } });
      get().addLog('interview started');
    },
    finishInterview(summary) {
      const iv = get().interview;
      if (!iv) return;
      if (summary) {
        get().addLog('interview: four-part closing summary', undefined, Object.entries(summary).map(([k, v]) => `${k}: ${v.trim() || '(left blank)'}`).join(' / '));
        set({ interview: null });
      } else set({ interview: { ...iv, finished: true } });
    },
    openEdge(edgeId) {
      const e = get().scenario.edges.find((x) => x.id === edgeId);
      if (!e || !e.resilience) return;
      const caller = (e.from in get().scenario.components ? e.from : e.to) as ComponentId;
      set({ edgeFocus: edgeId });
      get().select(caller, 'resilience');
    },
    nudgeNodes(id, delta) {
      get().edit((s) => {
        const c = s.components[id];
        c.nodes = Math.max(id === 'clients' ? 0 : 1, c.nodes + delta);
      });
    },
    setCapacity(id, cap) {
      get().edit((s) => {
        if ((id === 'app' || id === 'workers') && cap !== null && cap > 0) setLinkedCapacity(s.components, id, cap);
        else s.components[id].capacityPerNode = cap;
      });
    },
  };
});

/** Feed worker messages into the store. */
export function onWorkerMessage(msg: FromWorker): void {
  const st = useUi.getState();
  switch (msg.type) {
    case 'ready':
      useUi.setState({ workerReady: true });
      return;
    case 'snapshot':
      if (msg.s.tickCount === 0 && st.status === 'stopped') {
        useUi.setState({ live: null });
        return;
      }
      recordSnapshot(msg.s);
      useUi.setState({ live: msg.s });
      return;
    case 'status':
      useUi.setState({ actualSpeed: msg.actualSpeed, status: msg.status });
      return;
    case 'events':
      useUi.setState({ events: [...st.events, ...msg.items].slice(-200) });
      return;
    case 'injected': {
      // keep the UI's scenario in step so export replays the injection (R9)
      const s = cloneScenario(st.scenario);
      if (!s.failures.some((f) => f.id === msg.failure.id)) s.failures.push(msg.failure);
      useUi.setState({ scenario: s });
      autosave(s, st.presetKey);
      return;
    }
    case 'error':
      st.showToast(`Simulation error: ${msg.message}`);
      return;
    case 'headlessResult':
      return;
  }
}

/** Cost-lens options from the UI state (§8.9): basis, event days and the run's time-weighted nodes. */
export function useCostOptions(): import('../edu/cost').CostOptions {
  const worstCase = useUi((s) => s.costWorstCase);
  const days = useUi((s) => s.costDays);
  const live = useUi((s) => s.live);
  const o: import('../edu/cost').CostOptions = { worstCase };
  if (days !== null) o.daysPerMonth = days;
  const avg = live ? avgNodesOfRun() : undefined;
  if (avg) o.avgNodes = avg;
  return o;
}

/** The snapshot to render: live while running or paused, the plan while stopped. */
export function useView(): { snap: SimSnapshot; planned: boolean } {
  const live = useUi((s) => s.live);
  const plan = useUi((s) => s.plan);
  const status = useUi((s) => s.status);
  if (status !== 'stopped' && live) return { snap: live, planned: false };
  return { snap: plan, planned: true };
}
