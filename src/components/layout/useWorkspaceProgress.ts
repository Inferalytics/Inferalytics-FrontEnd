import { useStore } from '../../store/useStore';
import { isWebBenchmarkRow, isFileDataRow } from '../../lib/workspaceTableUtils';

/**
 * What the active workspace has produced so far, counting what the server stores as well as
 * what this session built, so a workspace looks the same in a new tab or on another computer.
 */
export function useWorkspaceProgress() {
  const { workspaceTable, worldModels, activeBatchId, stored, datasetDesign, forecastScenarios, latestForecast, records } = useStore();
  const here = stored?.batchId === activeBatchId ? stored : null;

  const designRows = datasetDesign?.dimensions.length ?? 0;
  const tableRows = (workspaceTable?.rows ?? []).filter(r => isWebBenchmarkRow(r) || isFileDataRow(r)).length;
  const recordRows = records?.batchId === activeBatchId ? records.rows.length : 0;
  const dataRows = designRows || tableRows || recordRows;

  const numbers = new Set([
    ...worldModels.filter(w => !activeBatchId || !w.batch_id || w.batch_id === activeBatchId).map(w => w.scenario_number),
    ...(here?.optimization ?? []).map(s => s.scenario_number),
  ]);
  const forecastCount = here?.forecast.length || forecastScenarios.length || (latestForecast?.batch_id === activeBatchId ? 1 : 0);

  return { dataRows, scenarioCount: numbers.size, forecastCount };
}
