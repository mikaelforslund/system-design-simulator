// Keyboard help dialog (DESIGN §6 accessibility).
import { useEffect, useRef } from 'react';
import { useUi } from '../../store/uiStore';

const KEYS: Array<[string, string]> = [
  ['Space', 'Start / pause'],
  ['.', 'Step 0.1 s (paused)'],
  ['Esc', 'Close the drawer, or stop'],
  ['1 / 2', 'Speed 1× / 1 day per minute'],
  ['Arrow keys', 'Move between cards'],
  ['Enter', 'Open the focused card'],
  ['T', 'Toggle the focused card on or off'],
  ['+ / −', 'Add or remove a node'],
  ['F', 'Failure menu for the focused card'],
  ['?', 'This help'],
];

export function Help() {
  const open = useUi((s) => s.helpOpen);
  const setOpen = useUi((s) => s.setHelpOpen);
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} className="help" aria-label="Keyboard shortcuts" onClose={() => setOpen(false)}>
      <h2>Keyboard shortcuts</h2>
      <table className="mini">
        <tbody>
          {KEYS.map(([k, v]) => (
            <tr key={k}>
              <th scope="row">
                <kbd>{k}</kbd>
              </th>
              <td>{v}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <p className="muted">External services are simulated in the engine; nothing is called over the network.</p>
      <button type="button" className="btn primary" onClick={() => setOpen(false)}>
        Close
      </button>
    </dialog>
  );
}
