import type {
  DataPoint, GrowthStrategy, MacroCategory, StoredOptimizationScenario, TreeCategory,
  WorldModel, WorldModelTreeType, NRData, DSDecision, DEDecision, DistributionDifference,
} from '../types/api.ts';

const round = (n: number) => Math.round(n * 1e4) / 1e4;
const pct = (part: number, whole: number, digits = 2) =>
  whole === 0 ? 'N/A' : `${part >= 0 ? '+' : ''}${((part / whole) * 100).toFixed(digits)}%`;

/** Groups cells into Group → Row → Period, with every total worked out from the cells. */
function treeFromPoints(
  cells: { group: string; row: string; point: DataPoint }[],
  egr: { target: number; final: number; converged: boolean },
): WorldModelTreeType {
  const originalTotal = cells.reduce((a, c) => a + c.point.original_value, 0);
  const finalTotal = cells.reduce((a, c) => a + c.point.final_value, 0);
  const sums = (original: number, final: number) => ({
    original_value: round(original),
    final_value: round(final),
    delta: round(final - original),
    change_pct: pct(final - original, original),
    egr_contribution_pct: pct(final - original, originalTotal, 4),
  });

  const groups = new Map<string, Map<string, DataPoint[]>>();
  cells.forEach(({ group, row, point }) => {
    const rows = groups.get(group) ?? new Map<string, DataPoint[]>();
    rows.set(row, [...(rows.get(row) ?? []), { ...point, egr_contribution_pct: pct(point.delta, originalTotal, 4) }]);
    groups.set(group, rows);
  });

  const add = (pts: DataPoint[], key: 'original_value' | 'final_value') => pts.reduce((a, p) => a + p[key], 0);
  const macros: MacroCategory[] = [...groups.entries()].map(([group, rows]) => {
    const categories: TreeCategory[] = [...rows.entries()].map(([row, points]) => ({
      type: 'category' as const,
      label: row,
      ...sums(add(points, 'original_value'), add(points, 'final_value')),
      data_points_count: points.length,
      data_points: points,
    })).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));
    const all = [...rows.values()].flat();
    return {
      type: 'macro_category' as const,
      label: group,
      ...sums(add(all, 'original_value'), add(all, 'final_value')),
      categories_count: categories.length,
      categories,
    };
  }).sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta));

  const metric = (p: DataPoint) => ({
    label: p.label, column: p.column, delta: p.delta, change_pct: p.change_pct, egr_contribution_pct: p.egr_contribution_pct,
  });
  const points = macros.flatMap(m => m.categories.flatMap(c => c.data_points));
  const byDelta = [...points].sort((a, b) => b.delta - a.delta);
  const fixed = points.filter(p => p.status === 'fixed').map(p => p.vector_index).sort((a, b) => a - b);

  return {
    type: 'egr_root',
    label: 'Expected Growth Rate',
    target_egr: egr.target,
    final_egr: egr.final,
    target_egr_pct: `${((egr.target - 1) * 100).toFixed(2)}%`,
    final_egr_pct: `${((egr.final - 1) * 100).toFixed(2)}%`,
    converged: egr.converged,
    original_total: round(originalTotal),
    final_total: round(finalTotal),
    total_delta: round(finalTotal - originalTotal),
    total_change_pct: pct(finalTotal - originalTotal, originalTotal),
    hierarchy_schema: {
      is_semantic: true,
      levels: [
        { level: 'total', label: 'Grand Total', description: 'Sum of all data' },
        { level: 'macro_category', label: 'Group', description: "Grouped by 'Group'" },
        { level: 'category', label: 'Row', description: "Grouped by 'Dimension'" },
        { level: 'data_point', label: 'Period', description: 'One cell of the table' },
      ],
      macro_field: 'Group',
      category_field: 'Dimension',
    },
    relationships: {
      achieves_target_via: 'newton_raphson_optimization',
      influenced_by: macros.map(m => m.label),
      top_growth_drivers: byDelta.slice(0, 5).filter(p => p.delta > 1e-9).map(metric),
      top_laggards: [...byDelta].reverse().slice(0, 5).filter(p => p.delta < -1e-9).map(metric),
      macro_growth_ranking: [...macros].sort((a, b) => b.delta - a.delta).map(m => ({
        label: m.label, delta: m.delta, egr_contribution_pct: m.egr_contribution_pct,
        role: m.delta > 1e-9 ? 'driver' as const : m.delta < -1e-9 ? 'laggard' as const : 'neutral' as const,
        change_pct: m.change_pct, original_value: m.original_value, final_value: m.final_value,
      })),
      fixed_points_count: fixed.length,
      fixed_points_held_constant: fixed,
    },
    macro_categories: macros,
  };
}

const field = (labels: Record<string, string> | undefined, name: string) => {
  const key = Object.keys(labels ?? {}).find(k => k.toLowerCase() === name);
  return key ? labels![key] : undefined;
};

/**
 * The engine groups a designed table by whichever text columns it finds, which can be the
 * source columns ("file", "estimated") instead of the rows. Every cell still carries its real
 * row, group and period, so put the tree back in the table's own shape.
 */
export function normaliseTree(tree: WorldModelTreeType): WorldModelTreeType {
  const points = (tree.macro_categories ?? []).flatMap(m => (m.categories ?? []).flatMap(c => c.data_points ?? []));
  if (points.length === 0 || !points.every(p => field(p.row_labels, 'dimension') && field(p.row_labels, 'period'))) return tree;
  const cells = [...points].sort((a, b) => a.vector_index - b.vector_index).map(p => {
    const row = field(p.row_labels, 'dimension')!, period = field(p.row_labels, 'period')!;
    return { group: field(p.row_labels, 'group') || 'All rows', row, point: { ...p, column: period, label: `${row} · ${period.replace(/^FY/, '').replace(/_/g, ' ')}` } };
  });
  return treeFromPoints(cells, { target: tree.target_egr, final: tree.final_egr, converged: tree.converged });
}

/** Cells in the order the engine turns records into its vector: row by row, numbers only, no _columns. */
function cellsOfRecords(records: Record<string, unknown>[]) {
  return records.flatMap(rec => {
    const entries = Object.entries(rec).filter(([k]) => !k.startsWith('_'));
    const asNumber = (v: unknown) => (typeof v === 'number' ? v : typeof v === 'string' && v.trim() !== '' ? Number(v) : NaN);
    const labels = Object.fromEntries(entries.filter(([, v]) => v != null && String(v).trim() !== '' && !Number.isFinite(asNumber(v))).map(([k, v]) => [k, String(v)]));
    return entries.filter(([, v]) => Number.isFinite(asNumber(v))).map(([column, v]) => ({ column, labels, value: asNumber(v), rec }));
  });
}

/**
 * The newest scenario, rebuilt from what the server stores: the solved values, the records they
 * were solved from and the scenario's own settings. Returns null when those no longer belong
 * together (the table changed after the run), because any breakdown would then be a guess.
 */
export function worldModelFromServer(input: {
  batchId: string;
  run: Pick<NRData, 'optimized_vector' | 'iterations' | 'target_egr' | 'final_egr' | 'converged' | 'convergence_error'>;
  records: Record<string, unknown>[];
  scenarios: StoredOptimizationScenario[];
  fixedIndices: number[];
}): WorldModel | null {
  const { batchId, run, records, scenarios, fixedIndices } = input;
  const cells = cellsOfRecords(records);
  const solved = run.optimized_vector ?? [];
  if (cells.length === 0 || cells.length !== solved.length) return null;
  const before = cells.reduce((a, c) => a + c.value, 0), after = solved.reduce((a, b) => a + b, 0);
  if (before === 0 || Math.abs(after / before - run.final_egr) > 1e-3) return null;

  const scenario = [...scenarios]
    .sort((a, b) => b.scenario_number - a.scenario_number)
    .find(s => s.final_egr != null && Math.abs(s.final_egr - run.final_egr) < 1e-9 && (s.iterations == null || s.iterations === run.iterations));
  if (scenarios.length > 0 && !scenario) return null;

  // Cells locked by label are stored only as a count: they are the ones the run left untouched
  const untouched = solved.map((v, i) => (v === cells[i].value ? i : -1)).filter(i => i >= 0);
  const fixed = new Set(fixedIndices.length ? fixedIndices : scenario?.fixed_indices_count === untouched.length ? untouched : []);

  const tree = treeFromPoints(cells.map((c, i) => {
    const period = field(c.labels, 'period') ?? field(c.labels, 'quarter') ?? field(c.labels, 'year') ?? field(c.labels, 'date') ?? c.column;
    const names = Object.entries(c.labels).filter(([k]) => !['period', 'quarter', 'year', 'date', 'group'].includes(k.toLowerCase())).map(([, v]) => v);
    const row = field(c.labels, 'dimension') ?? (names.join(' · ') || c.column);
    const delta = solved[i] - c.value;
    const source = c.rec._source_type;
    return {
      group: field(c.labels, 'group') ?? 'All rows',
      row,
      point: {
        type: 'data_point' as const,
        vector_index: i,
        label: `${row} · ${period.replace(/^FY/, '').replace(/_/g, ' ')}`,
        column: period,
        row_labels: c.labels,
        original_value: round(c.value),
        final_value: round(solved[i]),
        delta: round(delta),
        change_pct: pct(delta, c.value),
        egr_contribution_pct: '',
        status: fixed.has(i) ? 'fixed' as const : delta > 1e-9 ? 'increased' as const : delta < -1e-9 ? 'decreased' as const : 'unchanged' as const,
        ...(typeof source === 'string' && source ? {
          provenance: {
            source_type: source,
            ...(typeof c.rec._source_name === 'string' ? { source_name: c.rec._source_name } : {}),
            ...(typeof c.rec._source_url === 'string' ? { source_url: c.rec._source_url } : {}),
          },
        } : {}),
      },
    };
  }), { target: run.target_egr, final: run.final_egr, converged: !!run.converged });

  const p = (scenario?.parameters ?? {}) as Record<string, unknown>;
  const strategy = (typeof p.growth_strategy === 'string' ? p.growth_strategy : 'balanced') as GrowthStrategy;
  const ds = p.ds_decision as DSDecision | null | undefined;
  const de = p.de_decision as DEDecision | null | undefined;
  const estimated = cells.filter(c => ['estimated', 'interpolated'].includes(String(c.rec._source_type))).length;
  const number = scenario?.scenario_number ?? 1;

  return {
    scenario_id: `stored-${batchId}-${number}`,
    scenario_number: number,
    scenario_label: scenario?.scenario_label ?? `Scenario ${number}`,
    batch_id: batchId,
    from_server: true,
    egr_target: run.target_egr,
    egr_target_percentage: scenario?.target_egr_percentage ?? pct(run.target_egr - 1, 1),
    growth_strategy: strategy,
    optimization_method: 'newton_raphson',
    optimization_params: {
      learning_rate: Number(p.learning_rate ?? 0.01),
      scale_factor: Number(p.scale_factor ?? 1),
      max_iterations: 0,
      tolerance: 0.0001,
    },
    ds_decision: ds ?? null,
    de_decision: de ?? null,
    reasoning_summary: typeof p.reasoning_summary === 'string' ? p.reasoning_summary : null,
    optimization_result: {
      final_egr: run.final_egr,
      final_egr_percentage: scenario?.final_egr_percentage ?? pct(run.final_egr - 1, 1),
      iterations: run.iterations,
      convergence_error: run.convergence_error,
      converged: !!run.converged,
    },
    status: run.converged ? 'converged' : 'not_converged',
    distribution_difference: (p.vector_difference as DistributionDifference | null | undefined) ?? null,
    changes_from_previous: null,
    comparison: null,
    world_model_tree: tree,
    data_basis: records.some(r => r._source_type) ? { source: 'dataset_design', estimated_share: estimated / cells.length } : null,
  };
}

/** A stored scenario without its row values: enough to compare targets, strategies and steps. */
export function storedAsModel(batchId: string, s: StoredOptimizationScenario): WorldModel {
  const p = (s.parameters ?? {}) as Record<string, unknown>;
  const num = (v: unknown, fallback: number) => (typeof v === 'number' ? v : fallback);
  return {
    scenario_id: `stored-${batchId}-${s.scenario_number}`,
    scenario_number: s.scenario_number,
    scenario_label: s.scenario_label ?? `Scenario ${s.scenario_number}`,
    batch_id: batchId,
    egr_target: num(s.target_egr, 1),
    egr_target_percentage: s.target_egr_percentage ?? '',
    growth_strategy: (typeof p.growth_strategy === 'string' ? p.growth_strategy : 'balanced') as WorldModel['growth_strategy'],
    optimization_method: 'newton_raphson',
    optimization_params: { learning_rate: num(p.learning_rate, 0.01), scale_factor: num(p.scale_factor, 1) } as WorldModel['optimization_params'],
    ds_decision: (p.ds_decision ?? null) as WorldModel['ds_decision'],
    de_decision: (p.de_decision ?? null) as WorldModel['de_decision'],
    reasoning_summary: typeof p.reasoning_summary === 'string' ? p.reasoning_summary : null,
    optimization_result: {
      final_egr: num(s.final_egr, 1), final_egr_percentage: s.final_egr_percentage ?? '', iterations: s.iterations ?? 0,
      converged: !!s.converged, convergence_error: s.gap_from_target == null ? null : Math.abs(s.gap_from_target),
    } as WorldModel['optimization_result'],
    status: s.converged ? 'converged' : 'not_converged',
    distribution_difference: null, changes_from_previous: null, comparison: null, world_model_tree: null, from_server: true,
  };
}
