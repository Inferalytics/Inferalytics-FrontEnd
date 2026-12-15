import { useMemo } from 'react';
import type { WorldModel } from '../types/api.ts';
import { useStore } from '../store/useStore.ts';
import { storedAsModel } from './worldModelFromServer.ts';
import { bestScenario } from './scenarioRules.ts';

/** Every scenario of the open workspace, oldest first: the ones with row values here, the rest as the server stored them. */
export function useAllScenarios(): { all: WorldModel[]; best: WorldModel | null } {
  const { worldModels, stored, activeBatchId } = useStore();
  return useMemo(() => {
    const mine = worldModels.filter(w => !w.batch_id || w.batch_id === activeBatchId);
    const have = new Set(mine.map(w => w.scenario_number));
    const rest = stored?.batchId === activeBatchId ? stored.optimization.filter(s => !have.has(s.scenario_number)) : [];
    const all = [...mine, ...rest.map(s => storedAsModel(activeBatchId, s))].sort((a, b) => a.scenario_number - b.scenario_number);
    return { all, best: bestScenario(all) };
  }, [worldModels, stored, activeBatchId]);
}
