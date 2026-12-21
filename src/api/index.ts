import axiosClient from './axiosClient.ts';
import { pendingSwitchTo, serverIsOn, setSwitcher, trackSwitch, wantBatch } from './serverBatch.ts';
import { streamAgentChat, type AgentStreamHandlers } from './agentStream.ts';
import type {
  ScenariosListResponse,
  BatchSessionResponse,
  CreateBatchResponse,
  ListBatchResponse,
  SwitchBatchResponse,
  DeleteBatchResponse,
  DataUploadResponse,
  RetrieveDataResponse,
  VectorisationResponse,
  AggregationResponse,
  EgrResponse,
  RetrieveEgrResponse,
  FixedValuesResponse,
  DataTimeResponse,
  GetDataTimeResponse,
  GrowthTimeResponse,
  GetGrowthTimeResponse,
  NewtonRaphsonResponse,
  RetrieveNewtonRaphsonResponse,
  ListModelsResponse,
  ForecastResponse,
  GetForecastResponse,
  ForecastScenariosResponse,
  OptimizationCompareResponse,
  AgentRequest,
  AgentResponse,
  DatasetDesign,
  DesignTemplateInfo,
  DesignCellEdit,
} from '../types/api.ts';

export const api = {
  // ─── Health Check ─────────────────────────────────────────────────────────
  healthCheck: async () => {
    const res = await axiosClient.get<{ message: string; status: string }>('/');
    return res.data;
  },

  // ─── Auth Exchange Token ──────────────────────────────────────────────────
  exchangeToken: async (name?: string, clerkJwt?: string) => {
    const headers: Record<string, string> = {};
    if (clerkJwt) {
      headers['Authorization'] = `Bearer ${clerkJwt}`;
    }
    const res = await axiosClient.post<{
      access_token: string;
      token_type: string;
      expires_in: number;
      refresh_token: string;
      refresh_token_expires_in: number;
      message: string;
    }>(
      '/auth/exchange-token',
      { name },
      { headers }
    );
    return res.data;
  },

  // ─── Batching ─────────────────────────────────────────────────────────────
  getBatchSession: async () => {
    const res = await axiosClient.get<BatchSessionResponse>('/batching/session');
    return res.data;
  },

  createBatch: async (batchName: string) => {
    const res = await axiosClient.post<CreateBatchResponse>('/batching/create', { batch_name: batchName });
    return res.data;
  },

  listBatches: async () => {
    const res = await axiosClient.get<ListBatchResponse>('/batching/list');
    return res.data;
  },

  switchBatch: (batchId: string) => trackSwitch(batchId, async () => {
    const res = await axiosClient.post<SwitchBatchResponse>('/batching/switch', { batch_id: batchId });
    return res.data;
  }),

  /** Make sure the server is on this workspace; does nothing when it already is. */
  ensureBatch: async (batchId: string) => {
    wantBatch(batchId);
    if (serverIsOn(batchId)) return;
    const running = pendingSwitchTo(batchId);
    if (running) { await running; if (serverIsOn(batchId)) return; }
    await api.switchBatch(batchId);
  },

  deleteBatch: async (batchId: string) => {
    const res = await axiosClient.delete<DeleteBatchResponse>('/batching/delete', { data: { batch_id: batchId } });
    return res.data;
  },

  getBatchModel: async (batchId: string) => {
    const res = await axiosClient.get<{
      batch_id: string;
      model_id: string;
      model_name: string;
      status: string;
    }>(`/batching/${batchId}/model`);
    return res.data;
  },

  setBatchModel: async (batchId: string, modelId: string) => {
    const res = await axiosClient.post<{
      batch_id: string;
      model_id: string;
      model_name: string;
      status: string;
      message: string;
    }>(`/batching/${batchId}/model`, { model_id: modelId });
    return res.data;
  },

  // ─── Data Population ──────────────────────────────────────────────────────
  /**
   * The upload endpoints write to the server's active batch. That pointer is shared by every
   * session of the account, so pass the open workspace to re-point it right before uploading.
   */
  uploadFile: async (file: File, batchId?: string | null) => {
    if (batchId) {
      try { await api.switchBatch(batchId); } catch { /* upload anyway */ }
    }
    if (file.name.toLowerCase().endsWith('.json')) {
      const text = await file.text();
      const parsedData = JSON.parse(text);
      const res = await axiosClient.post<DataUploadResponse>(
        '/optimization/data-population/upload-json',
        { data: parsedData }
      );
      return res.data;
    }

    const formData = new FormData();
    formData.append('file', file);
    const res = await axiosClient.post<DataUploadResponse>(
      '/optimization/data-population/upload-file',
      formData,
      { headers: { 'Content-Type': 'multipart/form-data' } }
    );
    return res.data;
  },

  uploadJson: async (data: Record<string, unknown>) => {
    const res = await axiosClient.post<DataUploadResponse>(
      '/optimization/data-population/upload-json',
      { data }
    );
    return res.data;
  },

  retrieveData: async () => {
    const res = await axiosClient.get<RetrieveDataResponse>('/optimization/data-retrieval/retrieve');
    return res.data;
  },

  // ─── Pipeline ─────────────────────────────────────────────────────────────
  vectorise: async () => {
    const res = await axiosClient.post<VectorisationResponse>('/optimization/vectorisation/vectorise');
    return res.data;
  },

  aggregate: async () => {
    const res = await axiosClient.post<AggregationResponse>('/optimization/aggregation/aggregate');
    return res.data;
  },

  // ─── Target & Parameters Configuration ────────────────────────────────────
  setEgr: async (egrValue: number) => {
    const res = await axiosClient.post<EgrResponse>('/optimization/egr/create', { egr_value: egrValue });
    return res.data;
  },

  getEgr: async () => {
    const res = await axiosClient.get<RetrieveEgrResponse>('/optimization/egr/retrieve');
    return res.data;
  },

  setFixedValues: async (fixedValues: { row_number: number; column_number: number; fixed_value: number }[]) => {
    const res = await axiosClient.post<FixedValuesResponse>('/optimization/fixed-values/fix', { fixed_values: fixedValues });
    return res.data;
  },

  getFixedValues: async () => {
    const res = await axiosClient.get<FixedValuesResponse>('/optimization/fixed-values/retrieve');
    return res.data;
  },

  setDataTime: async (startTime: string, endTime: string, periodType?: string) => {
    const res = await axiosClient.post<DataTimeResponse>('/optimization/data-time/set', {
      start_time: startTime,
      end_time: endTime,
      period_type: periodType ?? 'quarterly',
    });
    return res.data;
  },

  getDataTime: async () => {
    const res = await axiosClient.get<GetDataTimeResponse>('/optimization/data-time/get');
    return res.data;
  },

  setGrowthTime: async (targetTime: string) => {
    const res = await axiosClient.post<GrowthTimeResponse>('/optimization/growth-time/set', { target_time: targetTime });
    return res.data;
  },

  getGrowthTime: async () => {
    const res = await axiosClient.get<GetGrowthTimeResponse>('/optimization/growth-time/get');
    return res.data;
  },

  // ─── Optimization & Forecast ──────────────────────────────────────────────
  listModels: async () => {
    const res = await axiosClient.get<ListModelsResponse>('/optimization/models');
    return res.data;
  },

  optimize: async () => {
    const res = await axiosClient.post<NewtonRaphsonResponse>('/optimization/newton-raphson/optimize');
    return res.data;
  },

  retrieveOptimization: async () => {
    const res = await axiosClient.get<RetrieveNewtonRaphsonResponse>('/optimization/newton-raphson/retrieve');
    return res.data;
  },

  forecast: async (params?: { alpha?: number; beta?: number; gamma?: number }) => {
    const res = await axiosClient.post<ForecastResponse>('/optimization/forecast/calculate', params ?? {});
    return res.data;
  },

  getForecast: async () => {
    const res = await axiosClient.get<GetForecastResponse>('/optimization/forecast/get');
    return res.data;
  },

  getForecastScenarios: async () => {
    const res = await axiosClient.get<ForecastScenariosResponse>('/optimization/forecast/scenarios');
    return res.data;
  },

  /** Every optimisation and forecast scenario stored for the active batch (summary only, no tree). */
  listScenarios: async () => {
    const res = await axiosClient.get<ScenariosListResponse>('/optimization/scenarios');
    return res.data;
  },

  /** Two optimisation scenarios side by side, by scenario number (works for any session's scenarios). */
  compareScenarios: async (a: number, b: number) => {
    const res = await axiosClient.get<OptimizationCompareResponse>('/optimization/scenarios/compare', { params: { a, b } });
    return res.data;
  },

  // ─── Data Ops AI Agent ─────────────────────────────────────────────────────
  // Streams over SSE (/api/data-ops-agent/chat/stream) and resolves with the final
  // AgentResponse. Pass handlers to render text and tool progress as they arrive.
  agentChat: async (req: AgentRequest, handlers?: AgentStreamHandlers): Promise<AgentResponse> => {
    return streamAgentChat(req, handlers);
  },

  // ─── Dataset Design ────────────────────────────────────────────────────────
  /** The batch's design table, or null if the design step has not started. */
  getDatasetDesign: async (batchId: string) => {
    const res = await axiosClient.get<DatasetDesign | null>('/api/data-ops-agent/dataset-design', {
      params: { batch_id: batchId },
    });
    return res.data;
  },

  /** Save cells edited in the table. 409 = the table changed since `version`; 400 = invalid edit. */
  /** The starting structures offered on the new-workspace page. */
  getDesignTemplates: async () => {
    const res = await axiosClient.get<DesignTemplateInfo[]>('/api/data-ops-agent/dataset-design/templates');
    return res.data;
  },

  patchDatasetDesignCells: async (batchId: string, version: number, edits: DesignCellEdit[]) => {
    const res = await axiosClient.patch<DatasetDesign>('/api/data-ops-agent/dataset-design/cells', {
      batch_id: batchId,
      version,
      edits,
    });
    return res.data;
  },

  /** Turn optimisation on or off for one row. 409 = the table changed since `version`. */
  patchDatasetDesignDimension: async (batchId: string, version: number, dimension: string, optimise: boolean) => {
    const res = await axiosClient.patch<DatasetDesign>('/api/data-ops-agent/dataset-design/dimensions', {
      batch_id: batchId,
      version,
      dimension,
      optimise,
    });
    return res.data;
  },
};

setSwitcher(id => api.ensureBatch(id));

export default api;
