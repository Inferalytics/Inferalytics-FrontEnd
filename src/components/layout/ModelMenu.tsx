import { useEffect, useState } from 'react';
import { Check, ChevronDown, Cpu } from 'lucide-react';
import api from '../../api';
import { useStore } from '../../store/useStore';
import type { ModelType, OptimizationEngineModel } from '../../types';
import { Menu } from '../v4/Menu';
import { toast } from '../v4/Toast';

interface Choice { value: ModelType; label: string; desc: string; more: string; needsData: boolean }

// Plain wording of our own: the server's descriptions are written for engineers ("vector values", "EGR")
const PLAIN: Record<string, { desc: string; more: string }> = {
  auto: { desc: 'Picks the right model for each question', more: 'Reads what you ask and forecasts or works towards a goal to match.' },
  'Holt-Winters': { desc: 'Forecasting: continues trends and seasons', more: 'Works from your history, so more past periods give a steadier forecast.' },
  'Newton-Raphson': { desc: 'Optimising: finds the values that reach your goal', more: 'Changes only the values it may change and keeps locked cells as they are.' },
};

const DEFAULTS: Choice[] = (['auto', 'Holt-Winters', 'Newton-Raphson'] as ModelType[]).map(value => ({
  value, label: value === 'auto' ? 'Auto-Select' : value, ...PLAIN[value], needsData: true,
}));

const typeOf = (m: OptimizationEngineModel): ModelType =>
  m.id === 'newton_raphson' || m.name.includes('Newton') ? 'Newton-Raphson'
    : m.id === 'holt_winters' || m.name.includes('Holt') ? 'Holt-Winters'
    : m.id === 'monte_carlo' || m.name.includes('Monte') ? 'Monte Carlo'
    : 'auto';

// The workspace model endpoint accepts exactly: newton-raphson | holt-winters | auto-select
const toId = (m: ModelType) => (m === 'Newton-Raphson' ? 'newton-raphson' : m === 'Holt-Winters' ? 'holt-winters' : 'auto-select');
const fromId = (id?: string | null): ModelType => {
  const k = (id ?? '').replace(/_/g, '-');
  return k === 'newton-raphson' ? 'Newton-Raphson' : k === 'holt-winters' ? 'Holt-Winters' : 'auto';
};

/** The model this workspace calculates with. Stored per workspace on the server. */
export default function ModelMenu() {
  const activeBatchId = useStore(s => s.activeBatchId);
  const model = useStore(s => s.model);
  const setModel = useStore(s => s.setModel);
  const [choices, setChoices] = useState(DEFAULTS);
  const [saving, setSaving] = useState(false);
  // Every model works on the table's values: say so only where there are none yet
  const hasData = useStore(s => {
    const cells = s.datasetDesign?.cells;
    return (!!cells && Object.values(cells).some(row => Object.values(row ?? {}).some(c => c?.value != null)))
      || (s.visualTable?.rows?.length ?? 0) > 0;
  });

  useEffect(() => {
    if (!activeBatchId) return;
    let stale = false;
    api.getBatchModel(activeBatchId)
      .then(res => { if (!stale && res?.model_id) setModel(fromId(res.model_id)); })
      .catch(() => { /* the server keeps its default */ });
    return () => { stale = true; };
  }, [activeBatchId, setModel]);

  const load = async () => {
    try {
      const list = ((await api.listModels())?.data?.models ?? [])
        .map(m => {
          const value = typeOf(m);
          const plain = PLAIN[value] ?? { desc: m.type || '', more: '' };
          return { value, label: value === 'auto' ? 'Auto-Select' : m.name.split('(')[0].trim(), ...plain, needsData: (m.requires ?? []).length > 0 };
        });
      if (!list.length) return;
      const all = list.some(m => m.value === 'auto') ? list : [DEFAULTS[0], ...list];
      // only models a workspace can be set to (see toId)
      setChoices(all.filter((m, i) => m.value !== 'Monte Carlo' && all.findIndex(x => x.value === m.value) === i));
    } catch { /* keep the defaults */ }
  };

  const choose = async (m: Choice) => {
    const before = model;
    if (m.value === before || !activeBatchId) return;
    setModel(m.value);
    setSaving(true);
    try {
      await api.setBatchModel(activeBatchId, toId(m.value));
      toast(`Model set to ${m.label}`);
    } catch {
      if (useStore.getState().activeBatchId === activeBatchId) setModel(before);
      toast('Could not change the model. Please try again.', { tone: 'err' });
    } finally { setSaving(false); }
  };

  const label = model === 'auto' ? 'Auto-Select' : model;
  return (
    <Menu
      align="right"
      width={330}
      trigger={({ toggle, open }) => (
        <button
          className={`v-pill ${open ? 'on' : ''}`}
          onClick={() => { if (!open) void load(); toggle(); }}
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={`Model: ${label}`}
          title="Model used for forecasts and goals"
          data-testid="model-menu"
        >
          {saving ? <span className="v-spin" /> : <Cpu />}
          <span className="hidden sm:inline">{label}</span>
          <ChevronDown />
        </button>
      )}
    >
      {close => (
        <div>
          <div className="v-mh">Model</div>
          {choices.map(m => (
            <button key={m.value} role="menuitemradio" aria-checked={m.value === model} className={`v-mi ${m.value === model ? 'on' : ''}`} onClick={() => { close(); void choose(m); }} data-testid={`model-${toId(m.value)}`}>
              <Cpu />
              <span className="min-w-0">
                <span className="block font-medium">{m.label}</span>
                {m.desc && <span className="ms">{m.desc}</span>}
                {m.more && <span className="ms block mt-0.5" data-testid="model-more">{m.more}</span>}
                {m.needsData && !hasData && <span className="ms block mt-0.5 text-warn" data-testid="model-needs">Needs data in your table first</span>}
              </span>
              {m.value === model && <Check className="ck" />}
            </button>
          ))}
        </div>
      )}
    </Menu>
  );
}
