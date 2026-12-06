// UI-side client for the simulation worker.
import type { FromWorker, ToWorker } from './protocol';

export type Listener = (msg: FromWorker) => void;

export class SimClient {
  private readonly worker: Worker;
  private readonly listeners = new Set<Listener>();

  constructor() {
    this.worker = new Worker(new URL('./sim.worker.ts', import.meta.url), { type: 'module' });
    this.worker.onmessage = (ev: MessageEvent<FromWorker>) => {
      for (const l of this.listeners) l(ev.data);
    };
  }

  send(msg: ToWorker): void {
    this.worker.postMessage(msg);
  }

  on(l: Listener): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  terminate(): void {
    this.worker.terminate();
  }
}
