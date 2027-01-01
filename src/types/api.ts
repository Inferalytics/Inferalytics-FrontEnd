// Inferalytics Backend API Types (from frontend_guide (1).md)

// ─── Auth ───────────────────────────────────────────────────────────────────

export interface UserResponse {
  id: number;
  clerk_user_id: string;
  email: string;
  username: string | null;
  organization_id: number | null;
  clerk_org_id: string | null;
  org_role: string | null;
  is_admin: boolean;
  created_at: string; // ISO 8601
}

// ─── Standard Envelope ───────────────────────────────────────────────────────

export interface ApiResponse<T> {
  success: boolean;
  message: string;
  data: T;
}

// ─── Batching ────────────────────────────────────────────────────────────────

export interface Batch {
  batch_id: string;
  batch_name: string;
  user_id: number;
  created_at: string;
}

export type ApiBatch = Batch;

export type CreateBatchResponse  = ApiResponse<Batch>;
export type SwitchBatchResponse  = ApiResponse<Batch>;
export type ListBatchResponse    = ApiResponse<{ batches: Batch[]; total_count: number }>;
export type DeleteBatchResponse  = ApiResponse<{ batch_id: string; deleted: boolean }>;

// ─── Data Population ─────────────────────────────────────────────────────────

export interface PopulatedDataRecord {
  id: number;
  file_name: string;
  file_type: string;
  data_source: string;
  row_count: number;
  column_count: number;
  data_content?: Record<string, unknown>[];
  created_at: string;
}

export interface DataUploadData extends PopulatedDataRecord {
  user_id: number;
  batch_id: string;
}

export type DataUploadResponse = ApiResponse<DataUploadData>;
export type RetrieveDataResponse = ApiResponse<{
  batch_id: string;
  batch_name: string;
  records: PopulatedDataRecord[];
  total_count: number;
}>;

// ─── Vectorisation ───────────────────────────────────────────────────────────

export interface VectorisedRecord {
  id: number;
  source_data_id: number;
  vector_data: number[];
  vector_length: number;
  column_mapping: Record<string, string>;
  created_at: string;
}

export type VectorisationResponse = ApiResponse<{
  batch_id: string;
  batch_name: string;
  vectorised_records: VectorisedRecord[];
  total_vectors: number;
  total_elements: number;
}>;

// ─── Aggregation ─────────────────────────────────────────────────────────────

export interface AggregatedRecord {
  id: number;
  source_vectorised_id: number;
  subcategory_vector: number[];
  category_vector: number[];
  macro_category_vector: number[];
  total_vector: number[];
  aggregation_matrices: Record<string, unknown>;
  hierarchy_mapping: Record<string, string[]>;
}

export type AggregationResponse = ApiResponse<{
  batch_id: string;
  batch_name: string;
  total_records: number;
  aggregation_results: AggregatedRecord[];
}>;

// ─── EGR ─────────────────────────────────────────────────────────────────────

export interface EgrData {
  batch_id: string;
  egr_value: number; // multiplier: 1.15 = 15% growth
  created_at: string;
  updated_at: string;
}

export type EgrResponse         = ApiResponse<EgrData & { id: number; user_id: number }>;
export type RetrieveEgrResponse = ApiResponse<EgrData>;

// ─── Fixed Values ────────────────────────────────────────────────────────────

export interface FixedValueItem {
  id: number;
  user_id: number;
  batch_id: string;
  source_vectorised_id: number | null;
  vector_index: number;
  row_number: number | null;
  column_number: number | null;
  fixed_value: number;
  original_value: number | null;
  created_at: string;
  updated_at: string;
}

export type FixedValuesResponse = ApiResponse<{
  batch_id: string;
  total_fixed: number;
  fixed_values: FixedValueItem[];
}>;

// ─── Data Time ───────────────────────────────────────────────────────────────

export interface TimeData {
  batch_id: string;
  start_time: string;
  end_time: string;
  period_type: string | null;
  created_at: string;
  updated_at: string;
}

export type DataTimeResponse    = ApiResponse<TimeData & { id: number; user_id: number }>;
export type GetDataTimeResponse = ApiResponse<TimeData>;

// ─── Growth Time ─────────────────────────────────────────────────────────────

export interface GrowthTimeData {
  batch_id: string;
  target_time: string;
  created_at: string;
  updated_at: string;
}

export type GrowthTimeResponse    = ApiResponse<GrowthTimeData & { id: number; user_id: number }>;
export type GetGrowthTimeResponse = ApiResponse<GrowthTimeData>;

// ─── Newton-Raphson ───────────────────────────────────────────────────────────

export interface NRData {
  batch_id: string;
  optimized_vector: number[];
  iterations: number;
  /** Multiplier: 1.15 = 15% growth target */
  target_egr: number;
  /** Multiplier: 1.1499 = 14.99% achieved. Display as: (final_egr - 1) * 100 */
  final_egr: number;
  converged: 0 | 1;
  convergence_error: number;
  fixed_indices: number[];
  optimized_indices: number[];
}

export type NewtonRaphsonResponse         = ApiResponse<NRData>;
export type RetrieveNewtonRaphsonResponse = ApiResponse<NRData & { vector_length: number; created_at: string }>;

// ─── Optimization Models ─────────────────────────────────────────────────────

export interface OptimizationEngineModel {
  id: string;
  name: string;
  type: string;
  status: string;
  description: string;
  use_case: string;
  requires: string[];
}

export type ListModelsResponse = ApiResponse<{
  models: OptimizationEngineModel[];
  total: number;
  available_count: number;
}>;

// ─── Forecast ────────────────────────────────────────────────────────────────

export interface ForecastData {
  batch_id: string;
  data_range: { start_time: string; end_time: string };
  target_time: string;
  forecasted_value: number;
  last_known_value: number;
  predicted_growth_rate: number;
  predicted_growth_rate_percentage: string;
  holt_winters_parameters: { alpha: number; beta: number; gamma: number };
  components: { level: number; trend: number; seasonal: number[] };
  periods_ahead: number;
  /** Worked out from other numbers than the table holds now, so it must not be reused as a target */
  outdated?: boolean;
}

export type ForecastResponse    = ApiResponse<ForecastData>;
export type GetForecastResponse = ApiResponse<Pick<ForecastData,
  "batch_id" | "target_time" | "forecasted_value" | "last_known_value" |
  "predicted_growth_rate" | "predicted_growth_rate_percentage"
> & { id: number; created_at: string }>;

export interface ForecastScenario {
  scenario_number: number;
  target_time: string;
  forecasted_value: number;
  last_known_value?: number;
  predicted_growth_rate_percentage: string;
  predicted_growth_rate?: number;
  data_range?: { start_time: string; end_time: string };
  holt_winters_parameters?: { alpha: number; beta: number; gamma: number };
  base_effect_warning?: string;
  // Per-row comparison fields from multi_period responses
  comparison_period?: string;
  comparison_value?: number;
  // Set to true when the backend could not compute this period (e.g. loop limit)
  blocked?: boolean;
  blocked_reason?: string;
}

/** One entry from a multi_period forecast tool result */
export interface MultiForecastEntry {
  scenario_number: number;
  target_period: string;
  forecasted_value: number;
  predicted_growth_rate: number;     // decimal, e.g. 0.511 = 51.1%
  comparison_period: string;
  comparison_value: number;
}

/** Shape of forecast_result on AgentResponse */
export interface AgentForecastResult {
  multi_period: boolean;
  forecasts: MultiForecastEntry[];
  // Also present on single-period results
  target_time?: string;
  forecasted_value?: number;
  last_known_value?: number;
  predicted_growth_rate_percentage?: string;
  data_range?: { start_time: string; end_time: string };
  holt_winters_parameters?: { alpha: number; beta: number; gamma: number };
}

// ─── Scenario Results ─────────────────────────────────────────────────────────

/** Parameters stored per scenario for what-if comparison */
export interface ScenarioParams {
  egr_value?: number;
  egr_percentage?: string;
  fixed_positions?: string[];
  fixed_indices_count?: number;
  target_period?: string;
  periods_ahead?: number;
  [key: string]: unknown;
}

export interface OptimizationScenario {
  scenario_number: number;
  /** User-friendly label, e.g. "Aggressive Growth" */
  scenario_label?: string;
  /** Multiplier: 1.15 = 15% target */
  target_egr: number;
  target_egr_percentage: string;       // e.g. "+15.00%"
  /** Multiplier: 1.1499 = 14.99% achieved */
  final_egr: number;
  final_egr_percentage: string;        // e.g. "+14.99%"
  gap_from_target: number | null;
  converged: boolean;
  iterations: number;
  fixed_periods_locked: number;
  /** Which positions were locked for THIS scenario */
  fixed_positions?: string[];
  /** Full parameter set used for this scenario */
  parameters_used?: ScenarioParams;
}

export interface ScenarioComparisonResult {
  success: boolean;
  total_scenarios: number;
  scenarios: OptimizationScenario[];
  best_scenario: number;               // scenario_number of the winner
  best_scenario_label?: string;
  best_final_egr_percentage: string;
  /** Human-readable summaries of what changed between scenarios */
  parameter_differences?: string[];
  recommendation: string;              // Human-readable explanation
}

export interface ForecastScenarioEntry {
  scenario_number: number;
  scenario_label?: string;
  target_period: string;
  forecasted_value: number;
  predicted_growth_rate: number | null;
  predicted_growth_rate_percentage: string | null;
  comparison_period?: string | null;
  comparison_value?: number | null;
  periods_ahead?: number;
  parameters_used?: ScenarioParams;
}

export interface ForecastScenarioComparisonResult {
  success: boolean;
  total_scenarios: number;
  scenarios: ForecastScenarioEntry[];
  best_scenario: number;
  best_scenario_label?: string | null;
  best_target_period?: string;
  best_forecasted_value?: number;
  recommendation: string;
}

export interface ForecastScenarioResult {
  scenario_number: number;
  scenario_label?: string;
  target_period: string;
  forecasted_value: number;
  predicted_growth_rate: number;
  predicted_growth_rate_percentage: string;
  comparison_period: string;
  comparison_value: number;
  periods_ahead: number;
  created_at: string;
}

export interface HistoricalValues {
  start_period: string;
  end_period: string;
  values: number[];
}

export interface ForecastScenariosMetadata {
  total_scenarios: number;
  periods_forecasted: string[];
  batch_id: string;
  /** current backend: where the history starts and ends */
  data_range?: { start_time: string; end_time: string; period_type?: string };
}

export interface ForecastScenariosResponse {
  has_results: boolean;
  scenarios: ForecastScenarioResult[];
  /** older backend: an object; current backend: every uploaded cell, row by row (rows × periods) */
  historical_values: HistoricalValues | number[] | null;
  metadata: ForecastScenariosMetadata;
  latest_forecast: {
    scenario_number: number;
    scenario_label: string;
    target_period: string;
    forecasted_value: number;
    predicted_growth_rate_percentage: string | null;
  } | null;
}

export interface ForecastPipelineResult {
  success: boolean;
  steps_executed: string[];
  scenario: ForecastScenarioResult | null;
  comparison: ScenarioCompareResponse | null;
  forecast_skipped?: boolean;
  warnings?: string[];
}

// ─── Forecast Scenario Compare ────────────────────────────────────────────────

export interface ScenarioCompareResult {
  rank: number;
  scenario_number: number;
  scenario_label: string;
  target_period: string;
  forecasted_value: number;
  predicted_growth_rate: number;
  predicted_growth_rate_percentage: string;
  comparison_period: string;
  comparison_value: number;
  periods_ahead: number;
}

export interface ScenarioCompareResponse {
  success: boolean;
  total_scenarios: number;
  multi_period: boolean;
  rank_basis: 'forecasted_value' | 'predicted_growth_rate';
  unique_periods: string[];
  scenarios: ScenarioCompareResult[];
  best_scenario: number;
  best_scenario_label: string;
  best_target_period: string;
  best_forecasted_value: number;
  best_growth_rate_percentage: string;
  recommendation: string;
}

// ─── Batch Session ───────────────────────────────────────────────────────────

export interface SessionBatch {
  batch_id: string;
  batch_name: string;
  created_at: string;
  is_active: boolean;
}

export interface BatchSessionResponse {
  success: boolean;
  message?: string;
  has_batches: boolean;
  requires_onboarding: boolean;
  active_batch: SessionBatch | null;
  batches: SessionBatch[];
  total_count: number;
}

// ─── World Model ─────────────────────────────────────────────────────────────

export type GrowthStrategy =
  | "balanced"
  | "leader_led"
  | "catch_up"
  | "front_loaded"
  | "back_loaded";

export interface OptimizationParams {
  learning_rate: number;
  scale_factor: number;
  max_iterations: number;
  tolerance: number;
}

export interface DSDecision {
  reasoning: string;
  strategy_chosen: GrowthStrategy;
  data_insight: string;
}

export interface DEDecision {
  reasoning: string;
  learning_rate_chosen: number;
  vector_modification: string;
}

export interface OptimizationResult {
  iterations: number;
  converged: boolean;
  convergence_error: number | null;
  final_egr: number;
  final_egr_percentage: string;
}

export interface DistributionDifference {
  mard: number;
  mard_percentage: string;
  cosine_similarity: number;
  cosine_distance: number;
  top_quartile_share_delta: number;
  bottom_quartile_share_delta: number;
  is_meaningfully_different: boolean;
  retry_was_needed: boolean;
  scale_factor_used: number;
  validation_verdict: string;
}

export interface ChangesFromPrevious {
  egr_target_delta: number;
  previous_scenario_number: number;
  previous_scenario_label: string | null;
}

export interface ComparisonScenario {
  scenario_number: number;
  scenario_label: string | null;
  target_egr: number;
  target_egr_percentage: string;
  final_egr: number;
  final_egr_percentage: string;
  converged: boolean;
  iterations: number;
  variance_from_target: string;
}

export interface ScenarioComparison {
  success: boolean;
  batch_id: string;
  total_scenarios: number;
  scenarios: ComparisonScenario[];
  recommendation: string | null;
}

// ─── World Model Tree ─────────────────────────────────────────────────────────

export interface HierarchyLevel {
  level: "total" | "macro_category" | "category" | "data_point";
  label: string;
  description: string;
}

export interface HierarchySchema {
  is_semantic: boolean;
  levels: HierarchyLevel[];
  macro_field?: string;
  category_field?: string;
}

export interface DataPointMetric {
  label: string;
  column: string;
  delta: number;
  change_pct: string;
  egr_contribution_pct: string;
}

export interface MacroMetric {
  label: string;
  delta: number;
  egr_contribution_pct: string;
  role: "driver" | "laggard" | "neutral";
  change_pct?: string;
  original_value?: number;
  final_value?: number;
}

export interface TreeRelationships {
  achieves_target_via: string;
  influenced_by: string[];
  top_growth_drivers: DataPointMetric[];
  top_laggards: DataPointMetric[];
  macro_growth_ranking: MacroMetric[];
  fixed_points_count: number;
  fixed_points_held_constant: number[];
}

export interface DataPointProvenance {
  source_type: "web" | "not_found" | "user_edit" | string;
  source_url?: string;
  source_name?: string;
  collected_at?: string;
  confidence?: number;
  edited_by?: string;
  previous_value?: number;
}

export interface DataPoint {
  type: "data_point";
  vector_index: number;
  label: string;
  column: string;
  row_labels: Record<string, string>;
  original_value: number;
  final_value: number;
  delta: number;
  change_pct: string;
  egr_contribution_pct: string;
  status: "increased" | "decreased" | "unchanged" | "fixed";
  provenance?: DataPointProvenance;
}

export interface TreeCategory {
  type: "category";
  label: string;
  original_value: number;
  final_value: number;
  delta: number;
  change_pct: string;
  egr_contribution_pct: string;
  data_points_count: number;
  data_points: DataPoint[];
}

export interface MacroCategory {
  type: "macro_category";
  label: string;
  original_value: number;
  final_value: number;
  delta: number;
  change_pct: string;
  egr_contribution_pct: string;
  categories_count: number;
  categories: TreeCategory[];
}

export interface WorldModelTreeType {
  type: "egr_root";
  label: string;
  target_egr: number;
  final_egr: number;
  target_egr_pct: string;
  final_egr_pct: string;
  converged: boolean;
  original_total: number;
  final_total: number;
  total_delta: number;
  total_change_pct: string;
  hierarchy_schema: HierarchySchema;
  relationships: TreeRelationships;
  macro_categories: MacroCategory[];
}

export interface WorldModel {
  scenario_id: string;
  scenario_number: number;
  scenario_label: string;
  batch_id: string;

  egr_target: number;
  egr_target_percentage: string;

  growth_strategy: GrowthStrategy;
  optimization_method: "newton_raphson";

  optimization_params: OptimizationParams;
  ds_decision: DSDecision | null;
  de_decision: DEDecision | null;
  reasoning_summary: string | null;

  optimization_result: OptimizationResult;
  status: "converged" | "not_converged";

  distribution_difference: DistributionDifference | null;
  changes_from_previous: ChangesFromPrevious | null;
  comparison: ScenarioComparison | null;
  world_model_tree: WorldModelTreeType | null;
  /** Rebuilt from the server's stored run rather than returned by this session's assistant */
  from_server?: boolean;
  /** Present when the scenario was built from a dataset design */
  data_basis?: { source: 'dataset_design'; estimated_share: number } | null;
}

// ─── Workspace Table (Conversational Table) ──────────────────────────────────

export interface WorkspaceTableColumn {
  id: string;        // stable key, e.g. "item", "data_source", "config", "scenario_1", "forecast_1"
  name: string;      // human label, e.g. "Item", "Data Source", "Configuration", "Scenario 1 — 15% Growth"
  type: "text" | "number" | "boolean" | "datetime" | "mixed";
}

export interface WorkspaceTableRow {
  id: string;              // stable row identifier
  item: string;            // row label shown in first column
  _type?: "separator" | string; // present only on separator rows
  [colId: string]: any;    // cell values keyed by column id
}

export interface WorkspaceTable {
  columns: WorkspaceTableColumn[];   // ordered — "item" is always index 0
  rows: WorkspaceTableRow[];         // each row is { id, item, [colId]: value, ... }
  version: number;                   // increments on every update
  updated_at: string | null;         // ISO-8601
}

// ─── Dataset Design (table built with the agent before any data is fetched) ──

export type DesignGranularity = 'yearly' | 'quarterly';
/** Where a cell's value came from; 'derived' cells are calculated by the backend from a formula. */
export type DesignCellStatus = 'estimated' | 'interpolated' | 'user' | 'web' | 'file' | 'derived';

export interface DesignPeriod {
  key: string;        // stable key: "FY2024" (yearly) or "Q1_2024" (quarterly)
  label: string;      // column header: "2024" or "Q1 2024"
  projected: boolean; // the period has not finished yet
}

export interface DesignFormula {
  op: 'product' | 'sum' | 'difference' | 'ratio' | 'yoy';
  of: string[];       // input dimension ids
  scale: number;
}

export interface DesignDimension {
  id: string;
  name: string;
  unit: string;
  group: string;
  kind: 'input' | 'derived';
  formula: DesignFormula | null;
  optimise: boolean;
}

export interface DesignCell {
  value: number;
  status: DesignCellStatus;
  source_url?: string | null;
  source_name?: string | null;
  confidence?: number | null;
}

export type SummaryMeasure = 'cagr' | 'change' | 'average' | 'total';

/** A column after the periods, e.g. "CAGR 2024–2027", calculated over start..end for the rows in `dimensions`. */
export interface DesignSummary {
  id: string;
  label: string;
  measure: SummaryMeasure;
  start: string;
  end: string;
  dimensions: string[];
  /** row id → value; a row in `dimensions` without a value cannot be calculated */
  values: Record<string, number>;
  /** The default CAGR column over the whole table; the server keeps it in step with periods and rows */
  auto?: boolean;
  /** Rows the user took out of the default column */
  hidden?: string[];
}

/** A label over a run of periods, e.g. "Actuals" over FY2020–FY2023. */
export interface PeriodGroup {
  label: string;
  start: string;
  end: string;
}

export type DesignTemplate = 'market' | 'financial' | 'blank';

/** A starting structure offered on the new-workspace page. */
export interface DesignTemplateInfo {
  id: DesignTemplate;
  title: string;
  description: string;
}

export interface DatasetDesign {
  version: number;
  status: 'draft' | 'approved';
  granularity: DesignGranularity;
  periods: DesignPeriod[];
  dimensions: DesignDimension[];
  /** dimension id → period key → cell; a missing entry is an empty cell */
  cells: Record<string, Record<string, DesignCell>>;
  /** Missing on designs saved before summary columns existed */
  summaries?: DesignSummary[];
  period_groups?: PeriodGroup[];
  /** False once the user removed the default CAGR column */
  auto_cagr?: boolean;
  template?: DesignTemplate | null;
  /** dimension ids added or changed by the most recent edit */
  last_changed: string[];
  updated_at: string | null;
}

/** Sent by the "Approve structure" button, or to reopen an approved table. */
export interface DatasetAction {
  type: 'approve' | 'reopen';
}

export interface DesignCellEdit {
  dimension: string;   // dimension id
  period: string;      // period key
  value: number | null;
}

// ─── AI Agent ─────────────────────────────────────────────────────────────────

export interface ConversationTurn {
  role: "user" | "assistant";
  content: string;
}

/** A spreadsheet row the user can lock before optimization (label = the row's Item value). */
export interface LockableItem {
  label: string;
  cells: number;
  total: number;
}

/** Settings submitted from the Configure step; the backend applies them before optimizing. */
export interface OptimizationSettings {
  egr_value: number;            // 1.15 = +15%
  growth_strategy: GrowthStrategy;
  locked_labels: string[];
}

export interface AgentRequest {
  message: string;
  batch_id: string;
  clear_history?: boolean;
  conversation_history?: ConversationTurn[];
  optimization_settings?: OptimizationSettings;
  dataset_action?: DatasetAction;
  /** Only with a workspace's first message, and never with optimization_settings or dataset_action */
  design_template?: DesignTemplate;
}

export interface AgentResponse {
  reply: string;
  iterations: number;
  tools_used: string[];
  error: string | null;
  world_model: WorldModel | null;
  forecast: ForecastPipelineResult | null;
  workspace_table?: WorkspaceTable | null;
  /** Pipeline step signal from backend — drives interactive web→upload→world-model flow */
  pipeline_step?: 'designing_dataset' | 'streaming_web_data' | 'awaiting_file_decision' | 'awaiting_file_upload' | 'awaiting_optimization_settings' | 'world_model_ready' | null;
  /** Explicit UI command from backend — e.g. show the data-source modal or stream benchmarks */
  ui_command?: {
    action: 'render_upload_modal' | 'stream_web_data' | 'configure_optimization' | string;
    target?: string;
    stream_url?: string;
    domain?: string;
    // configure_optimization
    lockable_items?: LockableItem[];
    locked_labels?: string[];
    egr_value?: number | null;
    growth_strategy?: GrowthStrategy;
  } | null;
  /** The batch's dataset design; null until the design step has started */
  dataset_design?: DatasetDesign | null;
}

// ── GET /optimization/scenarios ──
export interface StoredOptimizationScenario {
  scenario_number: number;
  scenario_label: string | null;
  scenario_type: string;
  target_egr: number | null;
  target_egr_percentage: string | null;
  final_egr: number | null;
  final_egr_percentage: string | null;
  gap_from_target: number | null;
  converged: boolean | null;
  iterations: number | null;
  fixed_indices_count: number | null;
  parameters: Record<string, unknown>;
  created_at: string;
}
export interface StoredForecastScenario {
  scenario_number: number;
  scenario_label: string | null;
  scenario_type: string;
  target_period: string | null;
  forecasted_value: number | null;
  predicted_growth_rate: number | null;
  predicted_growth_rate_percentage: string | null;
  comparison_period: string | null;
  comparison_value: number | null;
  periods_ahead: number | null;
  parameters: Record<string, unknown>;
  created_at: string;
}
/** /optimization/scenarios/compare — two stored optimisation scenarios. */
export interface OptimizationCompareResponse {
  batch_id: string;
  scenario_a: StoredOptimizationScenario;
  scenario_b: StoredOptimizationScenario;
  delta_egr: number | null;
  delta_egr_pp: string | null;
  winner: number;
  winner_label: string | null;
}
export interface ScenariosListResponse {
  batch_id: string;
  optimization_scenarios: StoredOptimizationScenario[];
  forecast_scenarios: StoredForecastScenario[];
  total_optimization: number;
  total_forecast: number;
  best_optimization_scenario: number | null;
  best_optimization_label: string | null;
}
