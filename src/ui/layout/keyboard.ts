// Global keyboard shortcuts (DESIGN §6) and spatial arrow-key movement between cards.
import type { ComponentId } from '../../model/ids';
import { useUi } from '../../store/uiStore';
import { SPEEDS } from '../../worker/protocol';
import { CARDS } from '../canvas/layout';

function isTyping(t: EventTarget | null): boolean {
  if (!(t instanceof HTMLElement)) return false;
  return t.isContentEditable || ['INPUT', 'SELECT', 'TEXTAREA'].includes(t.tagName);
}

function focusedCard(): ComponentId | 'rejected' | null {
  const el = document.activeElement;
  const id = el instanceof Element ? el.closest('[data-card]')?.getAttribute('data-card') : null;
  return (id as ComponentId | 'rejected' | null) ?? null;
}

function focusCard(id: string): void {
  document.querySelector<SVGGElement>(`[data-card="${id}"]`)?.focus();
}

/** Nearest card in the arrow's direction, by centre distance weighted against sideways offset. */
export function neighbour(from: string, dir: 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight'): string | null {
  const a = CARDS.find((c) => c.id === from);
  if (!a) return null;
  const ax = a.x + a.w / 2;
  const ay = a.y + a.h / 2;
  let best: string | null = null;
  let bestScore = Infinity;
  for (const c of CARDS) {
    if (c.id === from) continue;
    const dx = c.x + c.w / 2 - ax;
    const dy = c.y + c.h / 2 - ay;
    const along = dir === 'ArrowRight' ? dx : dir === 'ArrowLeft' ? -dx : dir === 'ArrowDown' ? dy : -dy;
    // sideways: the gap between the two cards' spans (0 when they overlap), so wide cards such as
    // the gateway step to the card directly below; ties go to the one nearest the left edge
    const horiz = dir === 'ArrowRight' || dir === 'ArrowLeft';
    const gap = horiz
      ? Math.max(0, c.y - (a.y + a.h), a.y - (c.y + c.h))
      : Math.max(0, c.x - (a.x + a.w), a.x - (c.x + c.w));
    if (along <= 1) continue;
    const score = along + gap * 2 + 0.01 * Math.abs(horiz ? c.y - a.y : c.x - a.x);
    if (score < bestScore) {
      bestScore = score;
      best = c.id;
    }
  }
  return best;
}

export function onGlobalKey(e: KeyboardEvent): void {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (isTyping(e.target)) return;
  const s = useUi.getState();
  const card = focusedCard();
  switch (e.key) {
    case ' ':
      if (e.target instanceof HTMLButtonElement) return;
      e.preventDefault();
      s.togglePlay();
      return;
    case '.':
      s.step();
      return;
    case 'Escape':
      if (s.helpOpen) return;
      if (s.drawerOpen) s.closeDrawer();
      else if (s.status !== 'stopped') s.stop();
      return;
    case '1':
    case '2':
      s.setSpeed(SPEEDS[Number(e.key) - 1]!);
      return;
    case '?':
      s.setHelpOpen(true);
      return;
    case 'ArrowUp':
    case 'ArrowDown':
    case 'ArrowLeft':
    case 'ArrowRight': {
      if (!card) {
        if (e.target === document.body) {
          e.preventDefault();
          focusCard('clients');
        }
        return;
      }
      e.preventDefault();
      const n = neighbour(card, e.key);
      if (n) focusCard(n);
      return;
    }
    case 't':
    case 'T':
      if (card && card !== 'rejected') {
        e.preventDefault(); // the "because" prompt takes focus: don't type the T into it
        s.toggleCard(card);
      }
      return;
    case '+':
    case '=':
      if (card && card !== 'rejected') s.nudgeNodes(card, 1);
      return;
    case '-':
    case '_':
      if (card && card !== 'rejected') s.nudgeNodes(card, -1);
      return;
    case 'f':
    case 'F':
      if (card && card !== 'rejected') s.select(card, 'failures');
      return;
  }
}
