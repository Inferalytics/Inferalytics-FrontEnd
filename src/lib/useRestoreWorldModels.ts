import { useEffect } from 'react';
import { useStore, getWorldModelsCache } from '../store/useStore';
import type { WorldModel } from '../types/api';

/**
 * World models live in memory; after a route change or reload this puts them back
 * from the module cache or sessionStorage (with their trees) for the active batch.
 */
export function useRestoreWorldModels() {
  const { worldModels, activeBatchId, addWorldModel } = useStore();
  useEffect(() => {
    if (worldModels.length === 0) {
      // Try module-level cache first (has full tree)
      const cached = getWorldModelsCache();
      if (cached.length > 0) {
        cached.forEach(wm => addWorldModel(wm));
        return;
      }
    }
    // Always re-attach trees from sessionStorage for any model missing its tree
    if (activeBatchId) {
      try {
        const raw = sessionStorage.getItem(`wm_batch_${activeBatchId}`);
        if (raw) {
          const stored: WorldModel[] = JSON.parse(raw);
          const withTrees = stored.map(wm => {
            try {
              const treeRaw = sessionStorage.getItem(`wm_tree_${wm.scenario_id}`);
              return treeRaw ? { ...wm, world_model_tree: JSON.parse(treeRaw) } : wm;
            } catch { return wm; }
          });
          withTrees.forEach(wm => addWorldModel(wm));
        }
      } catch { /* ignore parse errors */ }
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBatchId]);

}
