// Teaching demo explanation card (§7): three lines and what to toggle next.
import { DEMO_CARDS } from '../../content/demos';
import { useUi } from '../../store/uiStore';

export function DemoCard() {
  const key = useUi((s) => s.presetKey);
  const d = key ? DEMO_CARDS[key] : undefined;
  if (!d) return null;
  return (
    <section className="demo-card" aria-label={`Demo: ${d.title}`} data-testid="demo-card">
      <h3>Demo: {d.title}</h3>
      <ol>
        {d.lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ol>
      <p className="demo-next">{d.next}</p>
    </section>
  );
}
