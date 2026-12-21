export * from './api.ts';

export type ModelType = 'Newton-Raphson' | 'Holt-Winters' | 'Monte Carlo' | 'auto';

export interface Batch {
  id: string;
  name: string;
  status: 'active' | 'idle' | 'archived';
  meta?: string;
  createdAt?: string;   // ISO, from the server
}

export type PipelinePhase = 'idle' | 'design' | 'data' | 'prepare' | 'configure' | 'optimise' | 'result';

export interface ConfigureStepState {
  items: import('./api').LockableItem[];
  locked: string[];
  egrPct: number;                      // growth target in percent (15 = +15%)
  strategy: import('./api').GrowthStrategy;
  submitting: boolean;
}

export interface Message {
  role: 'ai' | 'user';
  content: string;
  chips?: string[];
  banner?: {
    label: string;
    buttonText: string;
    actionType: string;
  };
  isTyping?: boolean;
  id?: string;
  /** A message without an answer yet, or one whose answer did not arrive. Answered messages have none. */
  status?: 'pending' | 'failed' | 'interrupted';
  statusNote?: string;
  /** What was sent along with the text, so it can be sent again. */
  retryText?: string;
  request?: { silent?: boolean; optimizationSettings?: import('./api').OptimizationSettings; datasetAction?: import('./api').DatasetAction };
}

export interface SetupState {
  focalPoint: string;
  timeGranularity: string;
  timeRange: string;
  segments: string[];
  parameters: string[];
  sources: { name: string; fields: number; rows: number }[];
}

export interface Relationship {
  a: string;
  op: '→' | '↔';
  b: string;
  note: string;
  confirmed: boolean;
}

export interface GrowthRate {
  segment: string;
  q1: string;
  q2: string;
  q3: string;
  q4Proj: string;
  yoy: string;
}

export interface DimensionCard {
  id: string;
  name: string;
  type: 'numeric' | 'categorical' | 'date';
  samples: string[];
  status: 'ok' | 'busy' | 'pinned';
  x: number;
  y: number;
  selected?: boolean;
  pinned?: boolean;
  dim?: boolean;
}

export interface Scenario {
  id: string;
  label: string;
  revenue: string;
  yoy: string;
  egr: string;
  sparkColor: 'blue' | 'green';
  sparkData: number[];
  checked: boolean;
}

export interface OptimisationResultRow {
  name: string;
  value: string;
  delta: string;
  deltaDir: 'up' | 'down' | 'flat';
}

export interface OptimisationResult {
  method: string;
  timestamp: string;
  durationMs: number;
  converged: boolean;
  rows: OptimisationResultRow[];
  egrAchieved: number;
  target: number;
}

export interface TableRowItem {
  id: string;
  name: string;
  section: string;
  unit?: string;
  isCurrency?: boolean;
  values: Record<string, number>;
}

export interface VisualTableWorkspaceState {
  years: {
    historical: string[];
    projected: string[];
  };
  rows: TableRowItem[];
  growthMultiplier: number;
  highlightedRowId?: string | null;
  activeScenarioName: string;
  /** When true, syncBackendState will NOT overwrite projected values — set after addWorldModel runs */
  scenarioLocked?: boolean;
}

export interface GlobalState {
  screen: number;
  batches: Batch[];
  /** true once the workspace list has come back from the server (or failed to) */
  batchesLoaded?: boolean;
  activeBatchId: string;
  model: ModelType;
  conversation: Message[];
  /** Per-batch conversation history, persisted to localStorage (last 30 msgs each) */
  perBatchConversations: Record<string, Message[]>;
  setup: SetupState;
  relationships: Relationship[];
  growthRates: GrowthRate[];
  dimensions: DimensionCard[];
  egrTarget: number;
  scenarios: Scenario[];
  optimisationResult: OptimisationResult | null;
  dataBatchId: string | null;
  latestForecast: import('./api').ForecastData | null;
  setLatestForecast: (data: import('./api').ForecastData | null) => void;
  /** Per-batch forecast, persisted to localStorage */
  perBatchForecasts: Record<string, import('./api').ForecastData>;
  forecastScenarios: import('./api').ForecastScenario[];
  addForecastScenario: (s: import('./api').ForecastScenario) => void;
  setForecastScenarios: (scenarios: import('./api').ForecastScenario[]) => void;
  clearForecastScenarios: () => void;
  /** Per-batch forecast scenarios, persisted to localStorage */
  perBatchForecastScenarios: Record<string, import('./api').ForecastScenario[]>;
  /** Latest ranked scenario comparison, so the Compare view survives navigation and other views can read it */
  scenarioCompare: import('./api').ScenarioCompareResponse | null;
  setScenarioCompare: (data: import('./api').ScenarioCompareResponse | null) => void;
  /** Per-batch scenario comparison, persisted to localStorage */
  perBatchScenarioCompare: Record<string, import('./api').ScenarioCompareResponse>;
  worldModels: import('./api').WorldModel[];
  /** Scenarios stored on the server for a workspace; null until they have been read */
  stored: { batchId: string; optimization: import('./api').StoredOptimizationScenario[]; forecast: import('./api').StoredForecastScenario[] } | null;
  /** The newest records uploaded or committed for a workspace, as the server has them */
  records: { batchId: string; fileName: string; rows: Record<string, unknown>[] } | null;
  syncing: boolean;
  /** Set when the workspace in the link no longer exists (or is not this account's) */
  missingBatchId: string | null;
  addWorldModel: (wm: import('./api').WorldModel) => void;
  selectedProvenanceMetric: string | null;
  setSelectedProvenanceMetric: (metric: string | null) => void;
  provenanceConversations: Record<string, Message[]>;
  addProvenanceMessage: (metric: string, message: Message) => void;
  workspaceMetrics: { name: string; value: string; delta: string; dir: 'up' | 'down' | 'flat' }[];
  updateWorkspaceMetric: (name: string, value: string) => void;
  
  // Visual Data Table Workspace
  visualTable: VisualTableWorkspaceState;
  perBatchVisualTables: Record<string, VisualTableWorkspaceState>;
  setVisualTable: (table: VisualTableWorkspaceState) => void;
  updateTableCell: (rowId: string, year: string, value: number) => void;
  resetTableData: () => void;
  addTableRow: (row: TableRowItem) => void;

  // Conversational Workspace Table from Backend (FRONTEND_INTEGRATION)
  workspaceTable: import('./api').WorkspaceTable | null;
  perBatchWorkspaceTables: Record<string, import('./api').WorkspaceTable | null>;
  setWorkspaceTable: (table: import('./api').WorkspaceTable | null) => void;

  // Dataset design: the periods × rows table built with the agent before any data is fetched.
  // The backend owns it; this is the latest copy (null until the design step starts).
  datasetDesign: import('./api').DatasetDesign | null;
  perBatchDatasetDesigns: Record<string, import('./api').DatasetDesign | null>;
  setDatasetDesign: (design: import('./api').DatasetDesign | null) => void;
  /** Fetch the active batch's design from the backend */
  loadDatasetDesign: () => Promise<void>;
  tableWorkspaceViewMode: 'grid' | 'world_model' | 'compare';
  setTableWorkspaceViewMode: (mode: 'grid' | 'world_model' | 'compare') => void;
  worldModelLoading: boolean;
  setWorldModelLoading: (loading: boolean) => void;
  isAwaitingDataSelection: boolean;
  setIsAwaitingDataSelection: (v: boolean) => void;
  worldModelSubView: 'matrix' | 'tree';
  setWorldModelSubView: (v: 'matrix' | 'tree') => void;

  // Guided pipeline: Data → Prepare → Configure → Optimise → Result
  pipelinePhase: PipelinePhase;
  setPipelinePhase: (phase: PipelinePhase) => void;
  /** Configure step (set after the backend prepares the data); null when not configuring */
  configureStep: ConfigureStepState | null;
  setConfigureStep: (state: ConfigureStepState | null) => void;
  updateConfigureStep: (patch: Partial<ConfigureStepState>) => void;
  toggleConfigureLock: (label: string) => void;

  // Per-batch Setup & Dimension State
  perBatchSetups: Record<string, SetupState>;
  perBatchGrowthRates: Record<string, GrowthRate[]>;
  perBatchDimensions: Record<string, DimensionCard[]>;
  perBatchWorldModels: Record<string, import('./api').WorldModel[]>;

  setScreen: (screen: number) => void;
  setActiveBatch: (id: string) => void;
  setModel: (model: ModelType) => void;
  addMessage: (msg: Message) => void;
  /** Add to the conversation of a given workspace, open or not. */
  addMessageTo: (batchId: string, msg: Message) => void;
  removeMessage: (batchId: string, id: string) => void;
  setMessageStatus: (batchId: string, id: string, status: Message['status'], statusNote?: string) => void;
  toggleSegment: (segment: string) => void;
  toggleParameter: (param: string) => void;
  setFocalPoint: (val: string) => void;
  setTimeGranularity: (val: string) => void;
  toggleRelationshipConfirmed: (index: number) => void;
  setDimensionSelected: (id: string) => void;
  toggleDimensionToBatcher: (id: string) => void;
  setEgrTarget: (val: number) => void;
  toggleScenarioChecked: (id: string) => void;
  runOptimisation: (callback: () => void) => void;
  runScenarioB: (callback: () => void) => void;
  resetAll: () => void;
  leftSidebarOpen: boolean;
  rightSidebarOpen: boolean;
  setLeftSidebarOpen: (open: boolean) => void;
  /** Whether the user last chose to have the conversation open on a wide screen; this is what is remembered. */
  chatOpenPref: boolean;
  setRightSidebarOpen: (open: boolean) => void;

  /** Tracks which stage of the full-scenario pipeline is actively running */
  pipelineStage: 'forecast' | 'ips' | null;
  setPipelineStage: (stage: 'forecast' | 'ips' | null) => void;

  // Async API Action helpers
  fetchBatchesFromApi?: () => Promise<void>;
  createBatchApi?: (name: string) => Promise<string>;
  switchBatchApi?: (id: string) => Promise<void>;
  /** Resolves to false when the server could not delete it (it is then only removed from this list). */
  deleteBatchApi?: (id: string) => Promise<boolean>;
  syncBackendState?: () => Promise<void>;

  /** End-to-end pipeline: Forecast → IPS Optimisation → World Model */
  runFullScenario?: (opts: {
    navigate: (path: string) => void;
    triggerToast?: (msg: string) => void;
    batchQuery?: string;
  }) => Promise<void>;
}
