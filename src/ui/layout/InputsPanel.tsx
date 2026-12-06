// Left panel (DESIGN §6): every global input. DAU has a log slider and a number box; napkin/exact
// toggle; retention with a unit switch; traffic shape picker.
import { DemoCard } from './DemoCard';
import type { GlobalInputs, RetentionUnit } from '../../model/types';
import { useUi } from '../../store/uiStore';
import { LogSlider } from '../common/LogSlider';
import { NumberField, Select } from '../common/NumberField';
import { TrafficShape } from './TrafficShape';

export function InputsPanel() {
  const i = useUi((s) => s.scenario.inputs);
  const edit = useUi((s) => s.edit);
  const set = <K extends keyof GlobalInputs>(k: K, v: GlobalInputs[K]) => edit((s) => void (s.inputs[k] = v));
  const num = (k: keyof GlobalInputs) => (v: number | null) => v !== null && set(k, v as never);
  return (
    <aside className="inputs" aria-label="Global inputs">
      <DemoCard />
      <h2>Inputs</h2>
      <LogSlider label="Daily active users" value={i.dau} min={100} max={1e10} onChange={(v) => set('dau', v)} />
      <NumberField label="Requests per user per day" value={i.reqPerUser} min={0} onChange={num('reqPerUser')} />
      <NumberField label="Read : write ratio (R)" value={i.readWriteRatio} min={0} onChange={num('readWriteRatio')} hint="R reads for every write" />
      <div className="settings-grid two">
        <NumberField label="Read size" unit="KB" value={i.readKB} min={0} onChange={num('readKB')} />
        <NumberField label="Write size" unit="KB" value={i.writeKB} min={0} onChange={num('writeKB')} />
        <NumberField label="Peak factor" unit="×" value={i.peakFactor} min={1} onChange={num('peakFactor')} />
        <NumberField label="Burst factor" unit="×" value={i.burstFactor} min={1} onChange={num('burstFactor')} />
      </div>
      <div className="field">
        <span className="label">Seconds per day</span>
        <div className="seg-row" role="radiogroup" aria-label="Seconds per day">
          {([
            [100000, 'Napkin 10⁵'],
            [86400, 'Exact 86,400'],
          ] as const).map(([v, l]) => (
            <button key={v} type="button" role="radio" aria-checked={i.secondsPerDay === v} className={`btn seg ${i.secondsPerDay === v ? 'on' : ''}`} onClick={() => set('secondsPerDay', v)}>
              {l}
            </button>
          ))}
        </div>
      </div>
      <fieldset className="group inline">
        <legend>Retention</legend>
        <NumberField label="Value" value={i.retention.value} min={0} onChange={(v) => edit((s) => void (s.inputs.retention.value = v ?? 0))} />
        <Select<RetentionUnit>
          label="Unit"
          value={i.retention.unit}
          options={[
            ['years', 'years'],
            ['days', 'days'],
            ['hours', 'hours'],
          ]}
          onChange={(u) => edit((s) => void (s.inputs.retention.unit = u))}
        />
      </fieldset>
      <div className="settings-grid two">
        <NumberField label="Copies" value={i.copies} min={1} integer onChange={num('copies')} />
        <NumberField label="Cache hit rate" percent value={i.cacheHitRate} min={0} max={0.99} onChange={num('cacheHitRate')} />
        <NumberField label="Target utilisation" percent value={i.targetUtil} min={0.3} max={0.9} onChange={num('targetUtil')} />
        <NumberField label="Connections per user" value={i.connsPerUser} min={0} max={3} onChange={num('connsPerUser')} />
      </div>
      <TrafficShape />
    </aside>
  );
}
