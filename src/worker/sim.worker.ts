/// <reference lib="webworker" />
// The engine's Web Worker: wires the loop to postMessage with a MessageChannel self-post scheduler.
import { SimLoop } from './loop';
import type { FromWorker, ToWorker } from './protocol';

const ctx = self as unknown as DedicatedWorkerGlobalScope;
const channel = new MessageChannel();
let pending: (() => void) | null = null;
channel.port1.onmessage = () => {
  const fn = pending;
  pending = null;
  fn?.();
};

const loop = new SimLoop({
  now: () => performance.now(),
  schedule: (fn) => {
    pending = fn;
    channel.port2.postMessage(0);
  },
  scheduleLater: (fn, ms) => {
    setTimeout(fn, ms);
  },
  post: (msg: FromWorker) => ctx.postMessage(msg),
});

ctx.onmessage = (ev: MessageEvent<ToWorker>) => loop.handle(ev.data);
