// Cost lens (§8.9): monthly cost per component with editable unit prices.
import { CARD_NAMES } from '../../content/names';
import { costBasisLabel, costBreakdown, eventDaysFor, OBSERVABILITY_PER_MILLION_EVENTS, totalMonthly } from '../../edu/cost';
import type { ComponentId } from '../../model/ids';
import type { UnitPrices } from '../../model/types';
import { useCostOptions, useUi } from '../../store/uiStore';
import { NumberField, Toggle } from '../common/NumberField';

const usd = (v: number) => `$${Math.round(v).toLocaleString('en-US')}`;
const OTHER: Array<[Exclude<keyof UnitPrices, 'nodeHour'>, string]> = [
  ['cdnEgressPerGB', 'CDN egress $/GB'],
  ['objectStorePerGBMonth', 'Object store $/GB-month'],
  ['objectStoreEgressPerGB', 'Object store egress $/GB'],
  ['auditPerGBMonth', 'Audit log $/GB-month'],
  ['smsPerMsg', 'SMS $/message'],
  ['paymentsPerTx', 'Payments $/transaction'],
  ['identityPerLogin', 'Identity $/login'],
  ['llmPer1kTokens', 'LLM $/1K tokens'],
];

export function CostTab() {
  const scenario = useUi((s) => s.scenario);
  const edit = useUi((s) => s.edit);
  const lens = useUi((s) => s.costLens);
  const setLens = useUi((s) => s.setCostLens);
  const opts = useCostOptions();
  const worst = useUi((s) => s.costWorstCase);
  const days = useUi((s) => s.costDays);
  const setBasis = useUi((s) => s.setCostBasis);
  const lines = costBreakdown(scenario, opts);
  const total = totalMonthly(lines);
  const max = Math.max(1, ...lines.map((l) => l.monthly));
  return (
    <div className="insights-grid">
      <div>
        <h3>
          Monthly cost: <span data-testid="cost-total">{usd(total)}</span>
        </h3>
        <Toggle label="Show cost on cards" checked={lens} onChange={setLens} />
        <Toggle label="Worst case: a whole month at peak" checked={worst} onChange={(v) => setBasis(v, days)} />
        {!worst && (
          <NumberField
            label="Event days per month"
            value={days ?? eventDaysFor(scenario)}
            min={1}
            max={31}
            integer
            hint={`Preset default ${eventDaysFor(scenario)}: days a month on which this traffic happens.`}
            onChange={(v) => setBasis(worst, v === null || v === eventDaysFor(scenario) ? null : v)}
          />
        )}
        <p className="muted" data-testid="cost-basis">
          Basis: {costBasisLabel(scenario, opts)}{opts.avgNodes ? ' (time-weighted nodes from this run)' : ''}. Observability is assumed at ${OBSERVABILITY_PER_MILLION_EVENTS} per million events.
        </p>
        <ul className="plain cost-bars">
          {lines.map((l) => (
            <li key={l.id} title={l.parts.join('\n')}>
              <span className="cost-name">{CARD_NAMES[l.id]}</span>
              <span className="cost-bar">
                <span style={{ width: `${(l.monthly / max) * 100}%` }} />
              </span>
              <span className="num">{usd(l.monthly)}</span>
            </li>
          ))}
        </ul>
      </div>
      <div>
        <h3>Unit prices</h3>
        <div className="settings-grid">
          {(Object.entries(scenario.prices.nodeHour) as Array<[ComponentId, number]>).map(([id, v]) => (
            <NumberField key={id} label={`${CARD_NAMES[id]} $/node-hour`} value={v} min={0} onChange={(x) => edit((s) => void (s.prices.nodeHour[id] = x ?? 0))} />
          ))}
          {OTHER.map(([k, label]) => (
            <NumberField key={k} label={label} value={scenario.prices[k]} min={0} onChange={(x) => edit((s) => void (s.prices[k] = x ?? 0))} />
          ))}
        </div>
      </div>
    </div>
  );
}
