import React, { useState, useRef, useEffect, useCallback } from 'react';
import { flushSync } from 'react-dom';
import { useStore, buildVisualTableFromContent, setForecastPageCache } from '../../store/useStore';
import { Send, Paperclip, ArrowRight, Loader2 } from 'lucide-react';
import { useNavigate } from 'react-router-dom';
import ProvenanceInspector from './ProvenanceInspector';
import api from '../../api';
import {
  getRouteForTools,
  detectFlow,
  shouldRefreshForecast,
  isFullScenarioRequest,
  hasExplicitPipelineParams,
  buildFullScenarioPrompt,
} from '../../lib/agentNavigation';
import { mergeWebTableWithFileData } from '../../lib/workspaceTableUtils';
import type { WorkspaceTableRow } from '../../types/api';
import type { ConversationTurn } from '../../types/api';
import DataSourceModal from './panels/DataSourceModal';
import { toolProgressLabel } from '../../lib/agentStream';
import { addTurnText, beginTurn, clearTurnText, endTurn, setActivity, turnDelivered, useTurn } from '../../lib/turn';
import { turnFailure } from '../../lib/turnFailure';
import { answerIsStep, keepAnswer, takeAnswer } from '../../lib/answers';
import { MessageStatus, TurnLine, TurnStatus } from './TurnStatus';
import { BUILD_WORLD_MODEL_EVENT } from './panels/ConfigureBar';
import { DATASET_ACTION_EVENT } from './panels/DatasetDesignTable';
import { useWorkspaceProgress } from './useWorkspaceProgress';
import { useUi } from '../../store/useUi';
import { RESET_CONVERSATION_EVENT } from './TopBar';
import { columnsOf } from '../../lib/columns';
import { failureText, type FileRow } from '../../lib/fileRows';
import { uploadTable } from '../../lib/uploadTable';
import { typedConflicts } from '../../lib/fileConflicts';
import { cleanAgentReply, streamingText } from '../../lib/agentReply';
import { CHOOSE_DATA_EVENT, PICK_FILE_EVENT, useGo, useTab, viewNow, viewPath } from '../../lib/links';
import { usePresence, useReopened } from '../../lib/motion';
import { toast } from '../v4/Toast';
import FloatingReply from './FloatingReply';
import { setFloatBase } from '../../lib/floating';
import { authFetch } from '../../api/axiosClient';
import { closeWebLookup, resumeWebLookup, runWebLookup, WEB_DECIDED_EVENT } from '../../lib/webLookup';
import { rejected, type WebValue } from '../../lib/webReview';
import { takePendingStart } from '../../lib/pendingStart';
import { splitDetails } from '../../lib/chatDetails';
import { ChevronsLeft, Trash2, Copy, Check as CheckIcon } from 'lucide-react';
import type { AgentResponse, DatasetAction, DesignTemplate, OptimizationSettings } from '../../types/api';
import { confidenceLevel } from '../../lib/runInfo';
import type { Message, PipelinePhase } from '../../types';

/** The first message of a workspace started from a template alone. */
const TEMPLATE_START: Record<DesignTemplate, string> = {
  market: 'Start a market model',
  financial: 'Start a financial model',
  blank: 'Start a blank table',
};

// Which pipeline step a running tool belongs to (drives the step strip)
const TOOL_PHASE: Record<string, PipelinePhase> = {
  edit_dataset_design: 'design',
  collect_web_data: 'data',
  upload_data: 'data',
  prepare_data: 'prepare',
  vectorise_data: 'prepare',
  run_aggregation: 'prepare',
  run_full_pipeline: 'optimise',
  run_scenario: 'optimise',
  run_optimization: 'optimise',
  run_complete_scenario: 'optimise',
};

const STRATEGY_LABEL: Record<string, string> = {
  balanced: 'balanced', leader_led: 'leader-led', catch_up: 'catch-up',
  front_loaded: 'front-loaded', back_loaded: 'back-loaded',
};

const renderFormattedText = (content: string | undefined | null, isUser = false) => {
  if (!content) return null;
  const rawLines = content.split('\n');

  const processInline = (text: string) => {
    const boldParts = text.split(/\*\*(.*?)\*\*/g);
    return boldParts.map((bPart, bIdx) => {
      if (bIdx % 2 === 1) {
        return (
          <strong
            key={`b-${bIdx}`}
            className={`font-bold ${isUser ? 'text-white' : 'text-warm-text'}`}
          >
            {bPart}
          </strong>
        );
      }

      const codeParts = bPart.split(/`([^`]+)`/g);
      return codeParts.map((cPart, cIdx) => {
        if (cIdx % 2 === 1) {
          return (
            <code
              key={`c-${cIdx}`}
              className={`px-1.5 py-0.5 mx-0.5 rounded text-[11.5px] font-mono font-semibold ${
                isUser
                  ? 'bg-white/20 text-white border border-white/20'
                  : 'bg-white border border-warm-border text-warm-text'
              }`}
            >
              {cPart}
            </code>
          );
        }

        const italicParts = cPart.split(/\*([^*]+)\*/g);
        return italicParts.map((iPart, iIdx) => {
          if (iIdx % 2 === 1) {
            return (
              <em
                key={`i-${iIdx}`}
                className={`italic ${isUser ? 'text-white/90' : 'text-warm-text/90'}`}
              >
                {iPart}
              </em>
            );
          }
          return iPart;
        });
      });
    });
  };

  type Block =
    | { type: 'code'; language?: string; text: string }
    | { type: 'table'; headers: string[]; rows: string[][] }
    | { type: 'h1'; text: string }
    | { type: 'h2'; text: string }
    | { type: 'h3'; text: string }
    | { type: 'section-header'; text: string }
    | { type: 'hr' }
    | { type: 'bullet'; text: string }
    | { type: 'numbered'; n: string; text: string }
    | { type: 'quote'; text: string }
    | { type: 'paragraph'; text: string }
    | { type: 'spacer' };

  const blocks: Block[] = [];

  const isAsciiBoxLine = (line: string) => {
    const t = line.trim();
    if (!t) return false;
    if (/[┌└├│─┼┬┴┐┘═║╔╗╚╝╠╣╦╩╬]/.test(t)) return true;
    if (/^[+|][-=_+]{3,}[+|]?$/.test(t)) return true;
    if (/^\s*[|]?\s*(?:[↓⬇→←↑▲▼]|-->|==>|v|\|\s*v\s*\|)\s*[|]?\s*$/.test(t)) return true;
    if (
      t.startsWith('|') &&
      (t.endsWith('|') ||
        t.includes('| •') ||
        t.includes('| -') ||
        t.includes('INPUT:') ||
        t.includes('VECTORISATION') ||
        t.includes('STRATEGY') ||
        t.includes('OUTPUT:') ||
        t.includes('Baseline Total:') ||
        t.includes('Flatten hierarchical') ||
        t.includes('Identify bottom'))
    ) {
      return true;
    }
    return false;
  };

  let i = 0;
  while (i < rawLines.length) {
    const raw = rawLines[i];
    const trimmed = raw.trim();

    // 1. Fenced code block ```
    if (trimmed.startsWith('```')) {
      const language = trimmed.slice(3).trim();
      const codeLines: string[] = [];
      i++;
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        codeLines.push(rawLines[i]);
        i++;
      }
      if (i < rawLines.length) i++;
      blocks.push({ type: 'code', language: language || 'text', text: codeLines.join('\n') });
      continue;
    }

    // 2. Markdown table
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && i + 1 < rawLines.length) {
      const nextTrimmed = rawLines[i + 1].trim();
      if (nextTrimmed.startsWith('|') && nextTrimmed.includes('---')) {
        const headerCells = trimmed
          .split('|')
          .slice(1, -1)
          .map(c => c.trim());

        const tableRows: string[][] = [];
        i += 2;

        while (
          i < rawLines.length &&
          rawLines[i].trim().startsWith('|') &&
          rawLines[i].trim().endsWith('|')
        ) {
          const rowCells = rawLines[i]
            .trim()
            .split('|')
            .slice(1, -1)
            .map(c => c.trim());
          tableRows.push(rowCells);
          i++;
        }

        blocks.push({ type: 'table', headers: headerCells, rows: tableRows });
        continue;
      }
    }

    // 3. Unfenced ASCII diagram / pipeline box block
    if (isAsciiBoxLine(raw)) {
      const diagramLines: string[] = [];
      while (
        i < rawLines.length &&
        (isAsciiBoxLine(rawLines[i]) ||
          (!rawLines[i].trim() && i + 1 < rawLines.length && isAsciiBoxLine(rawLines[i + 1])))
      ) {
        diagramLines.push(rawLines[i]);
        i++;
      }
      if (diagramLines.length > 0) {
        blocks.push({ type: 'code', language: 'diagram', text: diagramLines.join('\n') });
        continue;
      }
    }

    // 4. Section headers like "6. FULL WORLD MODEL SUMMARY" or "### Header"
    if (/^\d+\.\s+[A-Z0-9\s—–:-]{3,}$/.test(trimmed)) {
      blocks.push({ type: 'section-header', text: trimmed });
    } else if (trimmed === '---' || trimmed === '***' || trimmed === '___') {
      blocks.push({ type: 'hr' });
    } else if (trimmed.startsWith('# ')) {
      blocks.push({ type: 'h1', text: trimmed.slice(2) });
    } else if (trimmed.startsWith('## ')) {
      blocks.push({ type: 'h2', text: trimmed.slice(3) });
    } else if (trimmed.startsWith('### ')) {
      blocks.push({ type: 'h3', text: trimmed.slice(4) });
    } else if (trimmed.startsWith('- ') || trimmed.startsWith('* ') || trimmed.startsWith('• ')) {
      blocks.push({ type: 'bullet', text: trimmed.slice(2) });
    } else if (trimmed.startsWith('>')) {
      // consecutive "> " lines form one quote
      const prev = blocks[blocks.length - 1];
      const text = trimmed.replace(/^>\s?/, '');
      if (prev && prev.type === 'quote') prev.text += `\n${text}`;
      else blocks.push({ type: 'quote', text });
    } else if (/^\d+[.)]\s+/.test(trimmed)) {
      const m = trimmed.match(/^(\d+)[.)]\s+(.*)$/)!;
      blocks.push({ type: 'numbered', n: m[1], text: m[2] });
    } else if (!trimmed) {
      blocks.push({ type: 'spacer' });
    } else {
      blocks.push({ type: 'paragraph', text: rawLines[i] });
    }

    i++;
  }

  return blocks.map((block, bIdx) => {
    if (block.type === 'hr') {
      return (
        <hr
          key={`hr-${bIdx}`}
          className={`my-3 ${isUser ? 'border-white/20' : 'border-warm-border/60'}`}
        />
      );
    }
    if (block.type === 'spacer') {
      return <div key={`sp-${bIdx}`} className="h-1.5" />;
    }
    if (block.type === 'code') {
      return (
        <div
          key={`code-${bIdx}`}
          className={`my-2.5 rounded-xl border overflow-hidden shadow-2xs select-text ${
            isUser ? 'border-white/20 bg-white/10' : 'border-warm-border bg-[#F8FAFD]'
          }`}
        >
          {block.language && block.language !== 'text' && block.language !== 'diagram' && (
            <div
              className={`px-3 py-1 border-b text-[9.5px] font-mono font-bold uppercase ${
                isUser ? 'bg-white/10 border-white/20 text-white/80' : 'bg-warm-bg/70 border-warm-border/50 text-warm-muted'
              }`}
            >
              {block.language}
            </div>
          )}
          <pre
            className={`p-3 font-mono text-[11px] leading-relaxed overflow-x-auto whitespace-pre font-medium custom-scrollbar ${
              isUser ? 'text-white' : 'text-warm-text'
            }`}
          >
            <code>{block.text}</code>
          </pre>
        </div>
      );
    }
    if (block.type === 'section-header') {
      return (
        <div
          key={`sh-${bIdx}`}
          className={`text-[13px] font-semibold mt-3 mb-1 pt-2 border-t ${
            isUser ? 'text-white border-white/20' : 'text-warm-text border-warm-border/40'
          }`}
        >
          {processInline(block.text)}
        </div>
      );
    }
    if (block.type === 'h1') {
      const isResults = block.text.includes('RESULTS');
      return (
        <div key={`h1-${bIdx}`} className="flex items-center gap-2 mt-2.5 mb-1.5">
          {isResults && <span className="h-2.5 w-2.5 rounded-full bg-[#0F7F4B] animate-pulse shrink-0" />}
          <h3 className={`text-[14px] font-semibold ${isUser ? 'text-white' : 'text-ink'}`}>
            {processInline(block.text)}
          </h3>
        </div>
      );
    }
    if (block.type === 'h2') {
      return (
        <h4 key={`h2-${bIdx}`} className={`text-[13px] font-bold mt-2 mb-1 font-sans ${isUser ? 'text-white' : 'text-warm-text'}`}>
          {processInline(block.text)}
        </h4>
      );
    }
    if (block.type === 'h3') {
      return (
        <h5 key={`h3-${bIdx}`} className={`text-[12px] font-bold mt-1.5 mb-0.5 font-sans ${isUser ? 'text-white' : 'text-warm-text'}`}>
          {processInline(block.text)}
        </h5>
      );
    }
    if (block.type === 'quote') {
      return (
        <div key={`q-${bIdx}`} className={`my-2 rounded-md px-3 py-2 text-[12.5px] leading-relaxed border-l-[3px] ${
          isUser ? 'border-white/50 bg-white/10 text-white' : 'border-[#E2B45F] bg-[#FFF6E3] text-ink'}`}>
          {block.text.split('\n').map((l, li) => <div key={li}>{processInline(l)}</div>)}
        </div>
      );
    }
    if (block.type === 'numbered') {
      return (
        <div key={`n-${bIdx}`} className="flex items-start gap-2 my-1 pl-1">
          <span className={`${isUser ? 'text-white/80' : 'text-btn'} font-semibold select-none text-[12px] leading-relaxed tabular-nums min-w-[14px]`}>{block.n}.</span>
          <div className={`flex-1 text-[12.5px] leading-relaxed ${isUser ? 'text-white/95' : 'text-ink'}`}>{processInline(block.text)}</div>
        </div>
      );
    }
    if (block.type === 'bullet') {
      return (
        <div key={`b-${bIdx}`} className="flex items-start gap-2 my-1 pl-1">
          <span className={`${isUser ? 'text-white/80' : 'text-[#0E6BD8]'} font-bold select-none text-[12px] leading-tight`}>•</span>
          <div className={`flex-1 text-[12px] leading-relaxed ${isUser ? 'text-white/95' : 'text-warm-text/90'}`}>
            {processInline(block.text)}
          </div>
        </div>
      );
    }
    if (block.type === 'table') {
      return (
        <div key={`tbl-${bIdx}`} className={`my-2.5 overflow-x-auto rounded-xl border ${isUser ? 'border-white/20 bg-white/10' : 'border-warm-border bg-white'} shadow-2xs`}>
          <table className="w-full text-left border-collapse text-[11px] font-sans">
            <thead>
              <tr className={`${isUser ? 'bg-white/10 border-white/20 text-white' : 'bg-[#F8FAFD] border-warm-border text-warm-text'} border-b text-[10px] font-mono uppercase font-bold`}>
                {block.headers.map((h, hIdx) => (
                  <th key={hIdx} className={`py-2 px-2.5 ${hIdx > 0 ? 'text-right' : 'text-left'}`}>
                    {processInline(h)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className={isUser ? "divide-y divide-white/10" : "divide-y divide-warm-border/30"}>
              {block.rows.map((row, rIdx) => (
                <tr key={rIdx} className={isUser ? "hover:bg-white/10 transition-colors" : "hover:bg-[#EAF2FE]/25 transition-colors"}>
                  {row.map((cell, cIdx) => (
                    <td
                      key={cIdx}
                      className={`py-1.5 px-2.5 ${isUser ? 'text-white' : 'text-warm-text'} ${
                        cIdx > 0 ? 'text-right font-mono font-medium' : 'text-left font-sans'
                      }`}
                    >
                      {cell.includes('✓') ? (
                        <span className={`inline-flex items-center gap-1 font-bold ${isUser ? 'text-emerald-300' : 'text-[#0F7F4B]'}`}>
                          {processInline(cell)}
                        </span>
                      ) : cell.startsWith('+') ? (
                        <span className={`font-bold ${isUser ? 'text-emerald-300' : 'text-[#0F7F4B]'}`}>{processInline(cell)}</span>
                      ) : (
                        processInline(cell)
                      )}
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    }
    return (
      <div key={`p-${bIdx}`} className={`text-[12.5px] leading-relaxed ${isUser ? 'text-white' : 'text-warm-text'}`}>
        {processInline(block.text)}
      </div>
    );
  });
};

/** Button presses the advisor receives as commands, in the words the user saw. */
const COMMAND_TEXT: Record<string, string> = {
  proceed_with_estimates: 'Continue with the values in the table',
  proceed_without_data: 'Use web data',
  web_data_ready: 'Web data is ready',
  upload_success: 'File uploaded',
};

/** What the user sees of their own message: without the file details that are added for the advisor. */
const userMessageText = (content: string) => {
  const attached = content.match(/\n\nI attached (.+?); it is already uploaded/);
  if (attached) return `${content.slice(0, attached.index)}\n\nAttached: **${attached[1]}**`;
  return COMMAND_TEXT[content.trim()] ?? content;
};

export default function LeftPanel({ hidden = false }: { hidden?: boolean }) {

  const {
    conversation,
    addMessage,
    addMessageTo,
    removeMessage,
    setMessageStatus,
    selectedProvenanceMetric,
    runOptimisation,
    runScenarioB,
    screen,
    activeBatchId,
    syncBackendState,
    createBatchApi,
    addWorldModel,
    worldModels,
    setLatestForecast,
    setForecastScenarios,
    latestForecast,
    egrTarget,
    setPipelineStage,
    setVisualTable,
    setWorkspaceTable,
    datasetDesign,
    setDatasetDesign,
    loadDatasetDesign,
    setTableWorkspaceViewMode,
    setScenarioCompare,
    setIsAwaitingDataSelection,
    setWorldModelSubView,
    leftSidebarOpen,
    setLeftSidebarOpen,
    setPipelinePhase,
    setConfigureStep,
    updateConfigureStep,
  } = useStore();
  const livePhase = useStore(s => s.pipelinePhase);

  const tab = useTab();
  const navigate = useNavigate();
  const { scenarioCount } = useWorkspaceProgress();
  const [inputVal, setInputVal] = useState('');
  // The answer being worked on lives outside this panel, so it survives leaving the page
  const turn = useTurn(s => s.turn);
  const isOptimizing = !!turn;
  const turnHere = turn?.batchId === activeBatchId;
  const shownTurn = turnHere ? turn : null;
  const [isStreaming, setIsStreaming] = useState(false);
  const [showDataSourceModal, setShowDataSourceModal] = useState(false);
  const [dataReopened, setDataReopened] = useState(false);
  const estimatedCells = datasetDesign
    ? Object.values(datasetDesign.cells).flatMap(r => Object.values(r)).filter(c => c.status === 'estimated' || c.status === 'interpolated').length
    : 0;
  const threadEndRef = useRef<HTMLDivElement>(null);
  const scrolledBatch = useRef<string | null>(null);
  const go = useGo();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pipelineFileRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<ConversationTurn[]>([]);

  // Work goes on when the user opens another workspace or the start page. What it brings may only
  // change the screen while its own workspace is the one being looked at.
  const isHere = (batchId: string) => useStore.getState().activeBatchId === batchId;
  const isOnScreen = (batchId: string) => isHere(batchId) && window.location.pathname.startsWith('/dashboard');
  const tellElsewhere = (batchId: string, text: string) => {
    const name = useStore.getState().batches.find(b => b.id === batchId)?.name;
    toast(name ? `${text} in “${name}”` : text, { tone: 'info', action: { label: 'Open', fn: () => navigate(`/dashboard/table?batch=${batchId}`) } });
  };

  /** The message has its answer, or will not get one: `note` says why. */
  const settleMessage = (batchId: string, note?: string, interrupted = false) => {
    const id = useTurn.getState().turn?.messageId;
    if (id) setMessageStatus(batchId, id, note ? (interrupted ? 'interrupted' : 'failed') : undefined, note);
    return !!id;
  };
  const failTurn = (batchId: string, note: string, interrupted: boolean, text: string, request: Message['request']) => {
    // a step the app took by itself has no message of the user to mark
    if (!settleMessage(batchId, note, interrupted)) {
      addMessageTo(batchId, { role: 'ai', id: crypto.randomUUID(), content: note, status: interrupted ? 'interrupted' : 'failed', statusNote: note, request: { ...request, silent: true }, retryText: text });
    }
    if (!isOnScreen(batchId)) tellElsewhere(batchId, 'A message was not answered');
  };

  const ensureWorkspace = async (): Promise<string> => {
    const id = useStore.getState().activeBatchId;
    if (/^[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}$/.test(id ?? '')) return id;
    const name = `Workspace ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
    if (createBatchApi) return createBatchApi(name);
    const created = (await api.createBatch(name)).data.batch_id;
    await api.switchBatch(created);
    return created;
  };

  const streamWebBenchmarks = async (streamUrl: string) => {
    const SKEL = 'skel_';

    // If backend returns a relative URL, prepend the API base
    // Ensure the spreadsheet is visible immediately with skeleton rows so user sees activity
    setTableWorkspaceViewMode('grid');
    const PLACEHOLDER_COUNT = 8;
    const placeholderRows: import('../../types/api').WorkspaceTableRow[] = Array.from(
      { length: PLACEHOLDER_COUNT },
      (_, i) => ({ id: `${SKEL}placeholder_${i}`, item: '', _type: 'skeleton' } as import('../../types/api').WorkspaceTableRow)
    );
    setWorkspaceTable({
      columns: [
        { id: 'item',        name: 'Metric',     type: 'text'   },
        { id: 'Value',       name: 'Value',      type: 'number' },
        { id: 'Unit',        name: 'Unit',       type: 'text'   },
        { id: 'Domain',      name: 'Domain',     type: 'text'   },
        { id: 'source_name', name: 'Source',     type: 'text'   },
        { id: 'confidence',  name: 'Confidence', type: 'text'   },
      ],
      rows: placeholderRows,
      version: 1,
      updated_at: new Date().toISOString(),
    });

    const applyRows = (updater: (rows: import('../../types/api').WorkspaceTableRow[]) => import('../../types/api').WorkspaceTableRow[]) => {
      const cur = useStore.getState().workspaceTable;
      if (!cur) return;
      const next = { ...cur, rows: updater(cur.rows), version: cur.version + 1, updated_at: new Date().toISOString() };
      try {
        // flushSync bypasses React 18 automatic batching so each row paints individually
        flushSync(() => setWorkspaceTable(next));
      } catch {
        setWorkspaceTable(next); // fallback if flushSync throws (edge case)
      }
    };

    try {
      const res = await authFetch(streamUrl, { headers: { Accept: 'text/event-stream' } });
      if (!res.ok || !res.body) throw new Error(`Stream ${res.status}`);

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let streamDone = false;

      let pendingEventType = '';
      outer: while (!streamDone) {
        const { done, value } = await reader.read();
        streamDone = done;
        buf += decoder.decode(value ?? new Uint8Array(), { stream: !done });

        // SSE uses \r\n line endings; split on \n and trim \r
        const lines = buf.split('\n');
        buf = lines.pop() ?? ''; // keep last incomplete line for next chunk

        for (const line of lines) {
          const trimmed = line.trim(); // trims \r from CRLF
          if (!trimmed || trimmed.startsWith(':')) continue; // empty / SSE ping comment

          // SSE "event:" line sets the type for the following "data:" line
          if (trimmed.startsWith('event:')) {
            pendingEventType = trimmed.slice(6).trim();
            continue;
          }

          const raw = trimmed.startsWith('data:') ? trimmed.slice(5).trim() : trimmed;
          if (!raw || raw === '[DONE]') { pendingEventType = ''; continue; }

          let evt: Record<string, any>;
          try { evt = JSON.parse(raw); } catch { pendingEventType = ''; continue; }

          // Use SSE event: line type first, then JSON body fallback
          const type = pendingEventType || evt.type || evt.event || '';
          // researching events use lowercase "metric"; benchmark events use capital "Metric"
          const metricName: string = evt.Metric || evt.metric || '';
          pendingEventType = ''; // consume after use

          if (type === 'researching') {
            applyRows(rows => {
              const skelId = `${SKEL}${metricName}`;
              if (rows.some(r => r.id === skelId)) return rows;
              // Replace first generic placeholder → named skeleton so position is preserved
              const phIdx = rows.findIndex(r => r.id.startsWith(`${SKEL}placeholder_`));
              const named = { id: skelId, item: `Fetching ${metricName}…`, _type: 'skeleton' } as import('../../types/api').WorkspaceTableRow;
              if (phIdx >= 0) { const u = [...rows]; u[phIdx] = named; return u; }
              return [...rows, named];
            });

          } else if (type === 'benchmark') {
            // With a dataset design the backend writes each found value into the design table
            if (useStore.getState().datasetDesign) void loadDatasetDesign();
            const rowId = `web_${(metricName || String(Math.random())).toLowerCase().replace(/[^a-z0-9]/g, '_')}`;
            const row: import('../../types/api').WorkspaceTableRow = {
              id: rowId, item: metricName,
              Value: evt.Value, Unit: evt.Unit, Domain: evt.Domain,
              source_name: evt.source_name, confidence: confidenceLevel(typeof evt.confidence === 'number' ? evt.confidence : null) ?? '',
            };
            applyRows(rows => {
              const without = rows.filter(r => r.id !== row.id);
              const skelIdx = without.findIndex(r => r.id === `${SKEL}${metricName}`);
              if (skelIdx >= 0) { const u = [...without]; u[skelIdx] = row; return u; }
              return [...without, row];
            });

          } else if (type === 'not_found') {
            applyRows(rows => rows.filter(r => r.id !== `${SKEL}${metricName}`));

          } else if (type === 'complete' || type === 'done' || type === 'end') {
            applyRows(rows => rows.filter(r => !r.id.startsWith(SKEL)));
            setIsStreaming(false);
            void sendMessage('web_data_ready', true);
            break outer;
          }
        }
      }

      // Safety net: stream closed without explicit 'complete' event
      applyRows(rows => rows.filter(r => !r.id.startsWith(SKEL)));
      setIsStreaming(false);
      void sendMessage('web_data_ready', true);
    } catch (err) {
      console.error('[stream] error:', err);
      setIsStreaming(false);
      void sendMessage('web_data_ready', true);
    }
  };

  // Approved table: look its rows up directly. Left to the advisor, the lookup was sometimes skipped,
  // and the values it finds have to be checked before they are used.
  const lookUpOnWeb = async (domain?: string) => {
    const { datasetDesign: design, activeBatchId: batchId } = useStore.getState();
    if (!design) return;
    const group = design.dimensions.find(d => d.kind === 'input' && d.group && d.group !== 'General')?.group ?? '';
    setShowDataSourceModal(false);
    setIsAwaitingDataSelection(false);
    setPipelinePhase('data');
    setTableWorkspaceViewMode('grid');
    beginTurn(batchId);
    turnDelivered();
    setActivity('Looking on the web…');
    const outcome = await runWebLookup(batchId, design, domain || group, setActivity);
    endTurn();
    if (isHere(batchId)) await useStore.getState().loadDatasetDesign();
    if (!isOnScreen(batchId)) tellElsewhere(batchId, outcome === 'review' ? 'Web values are ready to check' : 'The web lookup has finished');
    if (outcome === 'review') {
      addMessageTo(batchId, { role: 'ai', content: 'I found some values on the web. Check them above the table and choose which ones to use.' });
      return;
    }
    addMessageTo(batchId, { role: 'ai', content: outcome === 'none'
      ? 'I found no new values on the web for these rows, so your table has not changed. You can add a file or go on with the values you have.'
      : 'The web lookup did not work this time, so your table has not changed. You can try again, add a file, or go on with the values you have.' });
    if (!isOnScreen(batchId)) return;
    setDataReopened(true);
    setShowDataSourceModal(true);
  };

  const applyWebValues = async (values: WebValue[]) => {
    const { datasetDesign: design, activeBatchId: batchId } = useStore.getState();
    if (!design || isOptimizing) return;
    const edits = rejected(values);
    if (edits.length) {
      beginTurn(batchId);
      turnDelivered();
      setActivity('Saving your choice…');
      try {
        // putting a value back reopens the table, so approve it again as it was
        setDatasetDesign(await api.patchDatasetDesignCells(batchId, design.version, edits));
        const res = await api.agentChat({ message: 'Approve structure', batch_id: batchId, conversation_history: [], dataset_action: { type: 'approve' } });
        if (!isHere(batchId)) return;
        if (res.dataset_design) setDatasetDesign(res.dataset_design);
      } catch {
        await useStore.getState().loadDatasetDesign();
        toast('Could not save your choice. Please try again.', { tone: 'err' });
        return;
      } finally {
        endTurn();
      }
    }
    closeWebLookup();
    await sendMessage('web_data_ready', true);
  };
  useEffect(() => {
    const onDecided = (e: Event) => void applyWebValues((e as CustomEvent<WebValue[]>).detail);
    window.addEventListener(WEB_DECIDED_EVENT, onDecided);
    return () => window.removeEventListener(WEB_DECIDED_EVENT, onDecided);
  });
  useEffect(() => { if (activeBatchId) void resumeWebLookup(activeBatchId); }, [activeBatchId]);

  const handleModalNo = () => {
    if (useStore.getState().datasetDesign?.status === 'approved') {
      addMessage({ role: 'user', content: 'Use web data' });
      void lookUpOnWeb();
      return;
    }
    setShowDataSourceModal(false);
    setIsAwaitingDataSelection(false);
    void sendMessage('proceed_without_data');
  };

  const handleModalYes = () => {
    pipelineFileRef.current?.click();
    setShowDataSourceModal(false);
    setIsAwaitingDataSelection(false);
  };

  // Approved dataset design: build from its estimates without uploading or web research
  const handleModalEstimates = () => {
    setShowDataSourceModal(false);
    setIsAwaitingDataSelection(false);
    void sendMessage('proceed_with_estimates');
  };

  const handlePipelineFileInput = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (pipelineFileRef.current) pipelineFileRef.current.value = '';
    await uploadIntoPipeline(file);
  };

  // Upload a file for the agent's pipeline: the server matches it into the approved design
  const uploadIntoPipeline = async (file: File) => {
    const { datasetDesign: design, activeBatchId: batchId } = useStore.getState();
    const intoDesign = design?.status === 'approved';
    const id = crypto.randomUUID();
    beginTurn(batchId, id);
    setActivity(`Uploading ${file.name}…`);
    addMessage({ role: 'user', id, status: 'pending', content: `Uploading: ${file.name}` });

    let parsedRows: FileRow[];
    try {
      parsedRows = (await uploadTable(file, batchId)).rows;
    } catch (err) {
      // nothing arrived, so the advisor must not go on as if it had
      failTurn(batchId, `I could not read ${file.name}. ${failureText(err)}`, false, '', undefined);
      endTurn();
      return;
    }
    turnDelivered();
    setActivity(intoDesign ? 'Matching it to your table…' : 'Adding it to your table…');
    const edits = intoDesign && design ? typedConflicts(design, parsedRows) : [];
    useUi.getState().setFileConflict(edits.length ? { batchId, fileName: file.name, edits } : null);

    const currentTable = useStore.getState().workspaceTable;
    if (isHere(batchId) && parsedRows.length > 0 && currentTable?.columns?.length) {
      setWorkspaceTable(mergeWebTableWithFileData(currentTable, parsedRows, file.name));
    }
    await sendMessage('upload_success', true, { batchId });
  };

  const sendMessage = async (
    userText: string,
    silent = false,
    opts: { optimizationSettings?: OptimizationSettings; datasetAction?: DatasetAction; batchId?: string; designTemplate?: DesignTemplate } = {},
  ) => {
    if (!userText.trim()) return;
    // one answer at a time; only the app's own next step may follow in the same turn
    if (useTurn.getState().turn && !silent) {
      toast('Still working on the last message.', { tone: 'info' });
      return;
    }
    const settings = opts.optimizationSettings;
    const datasetAction = opts.datasetAction;

    // ── Full scenario: step through Forecast → IPS Engine → World Model ─────
    if (!settings && !datasetAction && isFullScenarioRequest(userText)) {
      const id = crypto.randomUUID();
      beginTurn(activeBatchId, id);
      let targetBatchId = activeBatchId;
      try {
        targetBatchId = await ensureWorkspace();
      } catch (err) {
        endTurn();
        setInputVal(userText);
        toast(turnFailure(err, false, navigator.onLine), { tone: 'err' });
        return;
      }
      beginTurn(targetBatchId, id);
      addMessageTo(targetBatchId, { role: 'user', id, status: 'pending', content: userText });

      const batchQ = targetBatchId ? `?batch=${targetBatchId}` : '';
      const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
      const batchModelsBefore = worldModels.filter(wm => wm.batch_id === targetBatchId);
      const batchForecast = (latestForecast?.batch_id === targetBatchId && !latestForecast.outdated) ? latestForecast : null;
      const lastWM = batchModelsBefore[batchModelsBefore.length - 1];

      const agentPrompt = hasExplicitPipelineParams(userText)
        ? userText
        : buildFullScenarioPrompt({
            hasForecast: !!batchForecast,
            forecastValue: batchForecast?.forecasted_value,
            forecastPeriod: batchForecast?.target_time,
            lastStrategy: lastWM?.growth_strategy,
            egrTarget,
          });

      const visit = (path: string) => { if (isOnScreen(targetBatchId)) navigate(path); };
      try {
        setPipelineStage('forecast');
        visit(`/dashboard/forecast${batchQ}`);

        const apiCall = api.agentChat({ message: agentPrompt, batch_id: targetBatchId, conversation_history: historyRef.current }, {
          onOpen: turnDelivered,
          onToolStart: name => setActivity(toolProgressLabel(name)),
          onToolEnd: () => setActivity(null),
        });
        const [res] = await Promise.all([apiCall, wait(3000)]);

        if (res.error && res.error !== 'TIMEOUT') {
          setPipelineStage(null);
          failTurn(targetBatchId, res.reply, false, userText, undefined);
          return;
        }
        const wm = res.world_model ?? null;
        if (wm) addWorldModel(wm);
        const replyText = res.reply || '';
        historyRef.current = [...historyRef.current, { role: 'user', content: userText }, { role: 'assistant', content: replyText }];
        settleMessage(targetBatchId);
        addMessageTo(targetBatchId, { role: 'ai', content: replyText });
        if (!isOnScreen(targetBatchId)) {
          setPipelineStage(null);
          tellElsewhere(targetBatchId, 'Your answer is ready');
          return;
        }

        if (syncBackendState) await syncBackendState();

        try {
          const saved = await api.getForecastScenarios();
          if (saved?.has_results && saved.scenarios?.length > 0) {
            setForecastScenarios(saved.scenarios as any);
            setForecastPageCache(saved as any);
          }
        } catch {}

        setPipelineStage(null);
        await wait(2500);

        visit(`/dashboard/optimiser${batchQ}`);
        await wait(2500);

        visit(`/dashboard/results${batchQ}`);

        const totalAfter = batchModelsBefore.length + (wm ? 1 : 0);
        if (totalAfter > 1) {
          await wait(2500);
          visit(`/dashboard/scenarios${batchQ}`);
        }
      } catch (err: any) {
        setPipelineStage(null);
        const delivered = !!useTurn.getState().turn?.delivered;
        failTurn(targetBatchId, turnFailure(err, delivered, navigator.onLine), delivered, userText, undefined);
      } finally {
        endTurn();
      }
      return;
    }
    // ────────────────────────────────────────────────────────────────────────

    const id = silent ? null : crypto.randomUUID();
    const startedIn = opts.batchId ?? activeBatchId;
    beginTurn(startedIn, id);
    let targetBatchId = startedIn;
    try {
      if (!opts.batchId) targetBatchId = await ensureWorkspace();
    } catch (err) {
      endTurn();
      if (!silent) setInputVal(userText);
      toast(turnFailure(err, false, navigator.onLine), { tone: 'err' });
      return;
    }
    if (targetBatchId !== startedIn) beginTurn(targetBatchId, id);
    const request = settings || datasetAction ? { optimizationSettings: settings, datasetAction } : undefined;
    if (id) addMessageTo(targetBatchId, { role: 'user', id, status: 'pending', content: userText, request });

    try {
      // The dataset design table is the Conversation tab's spreadsheet; bring the user
      // there (once) whenever the table is being shaped or needs approving again.
      let onSpreadsheet = tab === 'table';
      const showSpreadsheet = () => {
        if (!isOnScreen(targetBatchId)) return;
        setTableWorkspaceViewMode('grid');
        if (!onSpreadsheet) {
          onSpreadsheet = true;
          navigate(`/dashboard/table?batch=${targetBatchId}`);
        }
      };

      const res = await api.agentChat(
        {
          message: userText,
          batch_id: targetBatchId,
          conversation_history: historyRef.current,
          optimization_settings: settings,
          dataset_action: datasetAction,
          // the server refuses a template alongside an action
          design_template: settings || datasetAction ? undefined : opts.designTemplate,
        },
        {
          onOpen: turnDelivered,
          onTextDelta: addTurnText,
          // Text written before a tool call is preamble; show the tool's progress instead
          onToolStart: (name) => {
            clearTurnText();
            setActivity(toolProgressLabel(name));
            const phase = TOOL_PHASE[name];
            if (phase && isHere(targetBatchId)) setPipelinePhase(phase);
          },
          onToolEnd: () => setActivity(null),
          onWorkspaceTable: (table) => {
            if (isHere(targetBatchId) && table.columns && table.columns.length > 0) setWorkspaceTable(table);
          },
          // The design table fills in live while the agent shapes it
          onDatasetDesign: (design) => {
            if (!isHere(targetBatchId)) return;
            setDatasetDesign(design);
            showSpreadsheet();
          },
        },
      );
      clearTurnText();
      setActivity(null);

      // the service said why it could not answer; nothing of this turn was kept
      if (res.error && res.error !== 'TIMEOUT' && res.error !== 'INVALID_SETTINGS') {
        failTurn(targetBatchId, cleanAgentReply(res.reply) || 'The server had a problem and did not answer.', false, userText, request);
        if (settings && isHere(targetBatchId)) { updateConfigureStep({ submitting: false }); setPipelinePhase('configure'); }
        return;
      }
      settleMessage(targetBatchId);
      if (!isOnScreen(targetBatchId)) {
        if (!answerIsStep(res)) addMessageTo(targetBatchId, { role: 'ai', content: cleanAgentReply(res.reply) || 'Done. Have a look at the table.' });
        keepAnswer(targetBatchId, { res, text: userText, settings });
        tellElsewhere(targetBatchId, 'Your answer is ready');
        return;
      }
      await applyAnswer(targetBatchId, res, userText, settings, false);
    } catch (err) {
      console.warn('Agent call error in LeftPanel:', err);
      const delivered = !!useTurn.getState().turn?.delivered;
      failTurn(targetBatchId, turnFailure(err, delivered, navigator.onLine), delivered, userText, request);
      if (isHere(targetBatchId)) {
        if (settings) { updateConfigureStep({ submitting: false }); setPipelinePhase('configure'); }
        // the server may have changed the table before the connection was lost
        if (delivered) void syncBackendState?.();
      }
    } finally {
      endTurn();
    }
  };

  /** Show what an answer brought: its text, the table, a question about the data, a finished model. */
  const applyAnswer = async (batchId: string, res: AgentResponse, userText: string, settings: OptimizationSettings | undefined, replied: boolean) => {
      const showSpreadsheet = () => {
        setTableWorkspaceViewMode('grid');
        if (viewNow() !== 'table') navigate(`/dashboard/table?batch=${batchId}`);
      };
      const reply = res.reply || res.error || 'No response from agent.';
      const replyContent = cleanAgentReply(reply) || 'Done. Have a look at the table.';

      historyRef.current = [
        ...historyRef.current,
        { role: 'user', content: userText },
        { role: 'assistant', content: replyContent },
      ];

      const toolsUsed = res.tools_used || [];
      const flow = detectFlow(toolsUsed);
      const pipelineStep = res.pipeline_step ?? null;
      const uiCmd = res.ui_command?.action ?? null;
      const showUploadModal = uiCmd === 'render_upload_modal' || pipelineStep === 'awaiting_file_decision';

      const wm = res.world_model ?? null;
      if (wm) addWorldModel(wm);

      if (res?.workspace_table && res.workspace_table.columns && res.workspace_table.columns.length > 0) {
        setWorkspaceTable(res.workspace_table);
      }
      if (res?.forecast?.comparison) {
        setScenarioCompare(res.forecast.comparison);
      }
      // Only some responses carry the design; a missing one never clears it (syncBackendState reloads it)
      if (res.dataset_design) setDatasetDesign(res.dataset_design);
      if (pipelineStep === 'designing_dataset') {
        setPipelinePhase('design');
        setTableWorkspaceViewMode('grid');
      }

      if (uiCmd === 'configure_optimization') {
        // Data is prepared — open the Configure step on the spreadsheet
        const cmd = res.ui_command!;
        const egr = cmd.egr_value;
        setConfigureStep({
          items: cmd.lockable_items ?? [],
          locked: cmd.locked_labels ?? [],
          egrPct: typeof egr === 'number' ? Number(((egr - 1) * 100).toFixed(2)) : (egrTarget || 10),
          strategy: cmd.growth_strategy ?? 'balanced',
          submitting: false,
        });
        setPipelinePhase('configure');
        setTableWorkspaceViewMode('grid');
      } else if (settings) {
        // Submitted settings but no world model came back: let the user adjust and retry
        if (pipelineStep !== 'world_model_ready') {
          updateConfigureStep({ submitting: false });
          setPipelinePhase('configure');
        }
      }
      if (pipelineStep === 'world_model_ready') {
        setConfigureStep(null);
        setPipelinePhase('result');
      }

      if (uiCmd === 'stream_web_data') {
        // Don't show reply — stream rows live into the spreadsheet
        setPipelinePhase('data');
        if (useStore.getState().datasetDesign?.status === 'approved') {
          const domain = res.ui_command!.domain;
          setTimeout(() => void lookUpOnWeb(domain), 0);   // after this turn has ended
          return;
        }
        setIsStreaming(true);
        streamWebBenchmarks(res.ui_command!.stream_url!);
        return;
      }

      if (showUploadModal) {
        // Don't show reply text — the modal IS the prompt
        setPipelinePhase('data');
        setTableWorkspaceViewMode('grid');
        setIsAwaitingDataSelection(true);
        setDataReopened(false);
        setShowDataSourceModal(true);
        return;
      }

      if (!replied) addMessageTo(batchId, { role: 'ai', content: replyContent });
      setActivity('Updating your pages…');

      if (syncBackendState) {
        await syncBackendState();
      }

      if (shouldRefreshForecast(toolsUsed, res.forecast?.forecast_skipped)) {
        try {
          const saved = await api.getForecastScenarios();
          if (saved.has_results && saved.scenarios.length > 0) {
            setForecastScenarios(saved.scenarios.map(s => ({
              scenario_number: s.scenario_number,
              target_time: s.target_period,
              forecasted_value: s.forecasted_value,
              last_known_value: s.comparison_value ?? undefined,
              predicted_growth_rate_percentage: s.predicted_growth_rate_percentage ?? '',
              predicted_growth_rate: s.predicted_growth_rate ?? undefined,
              comparison_period: s.comparison_period ?? undefined,
              comparison_value: s.comparison_value ?? undefined,
            })) as any);
            setLatestForecast(undefined as any);
          }
        } catch {}
      }

      if (!isOnScreen(batchId)) return;   // left while the workspace was being refreshed

      // A table being designed, or changed since its data was prepared, is approved or
      // edited on the spreadsheet — take the user there instead of leaving them elsewhere.
      const designIsDraft = (res.dataset_design ?? useStore.getState().datasetDesign)?.status === 'draft';
      if (pipelineStep === 'designing_dataset' || (designIsDraft && !wm)) {
        showSpreadsheet();
        return;
      }

      // The world model has one home: the Results view
      const openResults = () => { if (viewNow() !== 'results') navigate(viewPath('results', batchId || null)); };
      if (pipelineStep === 'world_model_ready') {
        setWorldModelSubView('tree');
        openResults();
        return;
      } else if (uiCmd !== 'configure_optimization' && !settings) {
        // Never leave the spreadsheet while the user is configuring or a build just failed
        const isExplicitWorldModelRequest = userText.toLowerCase().includes('world model') || userText.toLowerCase().includes('causal tree') || userText.toLowerCase().includes('driver matrix');
        if (isExplicitWorldModelRequest) {
          // "Build a world model" on a new workspace starts the design step (the advisor asks
          // what the model is about first), so the table is the place to be until one exists
          const hasWorldModel = !!wm || useStore.getState().worldModels.some(m => m.batch_id === batchId);
          if (hasWorldModel) openResults();
          else showSpreadsheet();
          return;
        }
      }

      // The Configure step lives on the conversation spreadsheet
      if (uiCmd === 'configure_optimization') {
        if (viewNow() !== 'table') {
          navigate(`/dashboard/table${batchId ? `?batch=${batchId}` : ''}`);
        }
        return;
      }

      // If user is not on conversation tab, navigate to the page that shows this turn's result
      if (viewNow() !== 'table') {
        const batchQ = batchId ? `?batch=${batchId}` : '';
        let navRoute: string | null = null;
        if (flow === 'C' || flow === 'B' || wm) {
          navRoute = `/dashboard/results${batchQ}`;
        } else {
          const base = getRouteForTools(toolsUsed);
          if (base) {
            const sep = base.includes('?') ? '&' : '?';
            navRoute = batchId ? `${base}${sep}batch=${batchId}` : base;
          }
        }
        // already there: keep the tab, the row and the scenario the user has open
        if (navRoute && (wm || navRoute.split('?')[0] !== window.location.pathname)) navigate(navRoute);
      }
  };

  // Back in a workspace whose answer arrived in the meantime
  useEffect(() => {
    const waiting = activeBatchId ? takeAnswer(activeBatchId) : undefined;
    if (!waiting) return;
    void (async () => {
      await useStore.getState().loadDatasetDesign();
      if (isOnScreen(activeBatchId)) await applyAnswer(activeBatchId, waiting.res, waiting.text, waiting.settings, true);
      else keepAnswer(activeBatchId, waiting);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBatchId]);

  // A message still marked as on its way without any work going on: the page was closed or reloaded
  useEffect(() => {
    for (const m of conversation) {
      if (m.status === 'pending' && m.id && useTurn.getState().turn?.messageId !== m.id) {
        setMessageStatus(activeBatchId, m.id, 'interrupted', 'The page was closed before the answer arrived. The work may still finish, so check your table before you ask again.');
      }
    }
  }, [conversation, activeBatchId, setMessageStatus]);

  const retryMessage = (msg: Message) => {
    if (!msg.id || useTurn.getState().turn) return;
    if (msg.content.startsWith('Uploading: ')) { fileInputRef.current?.click(); return; }
    removeMessage(activeBatchId, msg.id);
    if (msg.request?.optimizationSettings) { setPipelinePhase('optimise'); updateConfigureStep({ submitting: true }); }
    void sendMessage(msg.retryText ?? msg.content, msg.request?.silent, { optimizationSettings: msg.request?.optimizationSettings, datasetAction: msg.request?.datasetAction });
  };

  // Configure step "Build world model" → submit settings through the agent.
  // Re-subscribed every render so the handler always calls the current sendMessage.
  useEffect(() => {
    const handleBuild = (e: Event) => {
      const s = (e as CustomEvent<OptimizationSettings>).detail;
      if (!s || useTurn.getState().turn) return;
      const pct = (s.egr_value - 1) * 100;
      const lockedText = s.locked_labels.length
        ? `${s.locked_labels.length} row${s.locked_labels.length === 1 ? '' : 's'} locked`
        : 'nothing locked';
      setPipelinePhase('optimise');
      void sendMessage(
        `Build world model: ${pct >= 0 ? '+' : ''}${Number(pct.toFixed(2))}% growth target, ${STRATEGY_LABEL[s.growth_strategy] ?? s.growth_strategy} strategy, ${lockedText}`,
        false,
        { optimizationSettings: s },
      );
    };
    window.addEventListener(BUILD_WORLD_MODEL_EVENT, handleBuild);
    return () => window.removeEventListener(BUILD_WORLD_MODEL_EVENT, handleBuild);
  });

  // Design table "Approve structure" / "Edit structure" → applied by the backend without the LLM.
  useEffect(() => {
    const handleDatasetAction = (e: Event) => {
      const action = (e as CustomEvent<DatasetAction>).detail;
      if (!action || isOptimizing) return;
      void sendMessage(
        action.type === 'approve' ? 'Approve structure' : 'Edit the table structure',
        false,
        { datasetAction: action },
      );
    };
    window.addEventListener(DATASET_ACTION_EVENT, handleDatasetAction);
    return () => window.removeEventListener(DATASET_ACTION_EVENT, handleDatasetAction);
  });

  // Support listening to custom events from other components (e.g. VisualTableWorkspace onWhatIfPrompt)
  useEffect(() => {
    const handleCustomPrompt = (e: CustomEvent<string>) => {
      if (e.detail) {
        void sendMessage(e.detail);
      }
    };
    window.addEventListener('advisor-send-message' as any, handleCustomPrompt);
    return () => window.removeEventListener('advisor-send-message' as any, handleCustomPrompt);
  });

  const isBannerActionDone = (actionType: string) => {
    if (actionType === 'upload-data') return screen > 2;
    if (actionType === 'build-world-model') return screen > 3;
    if (actionType === 'run-optimisation') return screen > 5;
    if (actionType === 'run-scenario-b') return screen > 6;
    return false;
  };

  // Auto scroll to bottom of the conversation thread
  useEffect(() => {
    // a conversation that was just opened starts at its end; after that new messages scroll into view
    const opened = scrolledBatch.current !== activeBatchId;
    threadEndRef.current?.scrollIntoView({ behavior: opened ? 'auto' : 'smooth', block: 'end' });
    if (conversation.length > 0) scrolledBatch.current = activeBatchId;
  }, [conversation, shownTurn, activeBatchId]);

  const handleSend = () => {
    if (!inputVal.trim() || isOptimizing) return;
    const text = inputVal.trim();
    setInputVal('');
    void sendMessage(text);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSend();
    }
  };

  const handleBannerAction = (actionType: string) => {
    if (actionType === 'upload-data') {
      fileInputRef.current?.click();
    } else if (actionType === 'build-world-model') {
      go('structure');
    } else if (actionType === 'run-optimisation') {
      beginTurn(activeBatchId);
      runOptimisation(() => {
        endTurn();
        go('results');
      });
    } else if (actionType === 'run-scenario-b') {
      beginTurn(activeBatchId);
      runScenarioB(() => {
        endTurn();
        go('results');
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await ingestFile(file);
  };

  const ingestFile = async (file: File, announce = true): Promise<FileRow[] | null> => {
    if (useTurn.getState().turn) return null;
    let fileRows: FileRow[] | null = null;
    // A workspace with an approved table design takes files through the agent so they
    // are matched into the design (same as "Upload my data file" in the data step)
    if (useStore.getState().datasetDesign?.status === 'approved') {
      await uploadIntoPipeline(file);
      return null;
    }

    // Capture existing web benchmark data BEFORE clearing state
    const existingWebTable = useStore.getState().workspaceTable;
    const hasWebData = existingWebTable?.rows?.some(
      r => typeof r.id === 'string' && r.id.startsWith('web_')
    ) ?? false;

    const batchId = useStore.getState().activeBatchId;
    const id = announce ? crypto.randomUUID() : null;
    beginTurn(batchId, id);
    setActivity(`Uploading ${file.name}…`);
    if (id) addMessage({ role: 'user', id, status: 'pending', content: `Uploading: ${file.name}` });
    try {
      // upload first: if the file cannot be read, what is on screen stays as it is
      const { rows: parsedRows, rowCount, columnCount: colCount } = await uploadTable(file, batchId);
      fileRows = parsedRows;
      turnDelivered();
      settleMessage(batchId);
      const loaded = parsedRows.length
        ? `I loaded **${file.name}**: ${rowCount} rows and ${colCount} columns. They are in your table now.\n\nAsk what stands out, or tell me the growth you want to reach.`
        : `I saved **${file.name}**. It holds text and no table, so your table has not changed. Ask me about it, or tell me what to build from it.`;
      if (!isHere(batchId)) {
        addMessageTo(batchId, { role: 'ai', content: loaded });
        tellElsewhere(batchId, `${file.name} is loaded`);
        return fileRows;
      }
      setActivity('Adding it to your table…');

      // a text without a table only adds to what the advisor knows
      if (parsedRows.length) {
        useStore.setState({
          worldModels: [],
          optimisationResult: null,
          scenarios: [],
          visualTable: {
            years: { historical: [], projected: [] },
            growthMultiplier: 1.0,
            activeScenarioName: `Ingesting ${file.name}...`,
            rows: [],
          },
          workspaceTable: null,
        });
      }

      if (syncBackendState) {
        await syncBackendState();
      }

      if (parsedRows.length > 0) {
        const directVisualTable = buildVisualTableFromContent(parsedRows, file.name);
        setVisualTable(directVisualTable);

        if (hasWebData && existingWebTable) {
          // Merge file data below the existing web benchmark data
          setWorkspaceTable(mergeWebTableWithFileData(existingWebTable, parsedRows, file.name));
        } else {
          // No web data — build a standalone file workspace table
          const keys = columnsOf(parsedRows[0]);
          const itemKey = keys.find(k => ['item', 'period', 'quarter', 'year', 'date', 'region', 'segment', 'metric', 'indicator', 'name'].includes(k.toLowerCase())) || keys[0];
          const valKeys = keys.filter(k => k !== itemKey);
          const safeBase = file.name.replace(/[^a-z0-9]/gi, '_').replace(/\.[^.]+$/, '').toLowerCase();

          setWorkspaceTable({
            columns: [
              { id: 'item', name: itemKey.charAt(0).toUpperCase() + itemKey.slice(1), type: 'text' },
              ...valKeys.map(k => ({
                id: `file_${k}`,
                name: k.replace(/_/g, ' ').replace(/\b\w/g, l => l.toUpperCase()),
                type: 'mixed' as const,
              })),
            ],
            rows: [
              { id: `_sep_file_${safeBase}`, item: `── Uploaded File: ${file.name} ──`, _type: 'separator' },
              ...parsedRows.map((r, idx) => {
                const label = String(r[itemKey] ?? `Record ${idx + 1}`);
                const row: WorkspaceTableRow = {
                  id: `file_${safeBase}_${label.replace(/[^a-z0-9]/gi, '_').toLowerCase()}_${idx}`,
                  item: label,
                };
                valKeys.forEach(k => { row[`file_${k}`] = r[k]; });
                return row;
              }),
            ],
            version: 1,
            updated_at: new Date().toISOString(),
          });
        }
      }

      setTableWorkspaceViewMode('grid');

      addMessage({
        role: 'ai',
        content: loaded,
        chips: !parsedRows.length ? [] : [
          `Forecast +5%`,
          `Optimise +10%`,
          `Forecast -5%`,
          `What do you think?`,
        ],
      });
    } catch (err) {
      const note = `I could not read ${file.name}. ${failureText(err)}`;
      if (id) failTurn(batchId, note, false, '', undefined);
      else addMessageTo(batchId, { role: 'ai', content: note });
    } finally {
      endTurn();
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
    return fileRows;
  };

  const isThinking = conversation.some((m) => m.isTyping) || isOptimizing;
  const isThinkingHere = isThinking && (!turn || turnHere);
  const elsewhere = useStore(s => (turn && !turnHere ? s.batches.find(b => b.id === turn.batchId)?.name ?? 'another workspace' : null));

  // Next step navigation target
  // One shortcut in the chat header to the most useful next view (the rail has all of them)
  const getNextStepInfo = (): { label: string; target: string } | null => {
    const batchQ = activeBatchId ? `?batch=${activeBatchId}` : '';
    if (tab === 'table') {
      if (scenarioCount > 0) return { label: 'Results', target: `/dashboard/results${batchQ}` };
      return null;
    }
    if (tab === 'results' && scenarioCount > 1) return { label: 'Scenarios', target: `/dashboard/scenarios${batchQ}` };
    return { label: 'Table', target: `/dashboard/table${batchQ}` };
  };

  const nextStep = getNextStepInfo();

  // Share "the advisor is working" with the shell (status pill, chat rail dot)
  const setUiBusy = useUi(s => s.setBusy);
  useEffect(() => { setUiBusy(isThinking || isStreaming); return () => setUiBusy(false); }, [isThinking, isStreaming, setUiBusy]);

  const clearConversation = useCallback(() => {
    // a reply still being written is not restored: its turn would never finish
    const before = useStore.getState().conversation.filter(m => !m.isTyping);
    if (!before.length) return;
    const history = historyRef.current;
    const batch = useStore.getState().activeBatchId;
    useStore.setState({ conversation: [] });
    historyRef.current = [];
    toast('Conversation cleared', {
      action: {
        label: 'Undo',
        fn: () => {
          // only into the same workspace, and keep anything said since
          if (useStore.getState().activeBatchId !== batch) return;
          useStore.setState({ conversation: [...before, ...useStore.getState().conversation] });
          historyRef.current = [...history, ...historyRef.current];
        },
      },
    });
  }, []);

  // Top bar → More → Clear conversation
  useEffect(() => {
    window.addEventListener(RESET_CONVERSATION_EVENT, clearConversation);
    return () => window.removeEventListener(RESET_CONVERSATION_EVENT, clearConversation);
  }, [clearConversation]);

  // Other views open the file picker or the question where the values come from
  useEffect(() => {
    const onPick = () => fileInputRef.current?.click();
    const onChoose = () => { setDataReopened(true); setShowDataSourceModal(true); };
    window.addEventListener(PICK_FILE_EVENT, onPick);
    window.addEventListener(CHOOSE_DATA_EVENT, onChoose);
    return () => {
      window.removeEventListener(PICK_FILE_EVENT, onPick);
      window.removeEventListener(CHOOSE_DATA_EVENT, onChoose);
    };
  }, []);

  // Start screen hands over a first question and/or file for the new workspace
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current || !activeBatchId) return;
    const pending = takePendingStart(activeBatchId);
    if (!pending) return;
    startedRef.current = true;
    void (async () => {
      const rows = pending.file ? await ingestFile(pending.file, false) : null;
      // the reason is already in the conversation; the question still goes ahead
      const arrived = pending.file && rows ? pending.file : null;
      if (pending.file && !arrived && !pending.question) return;
      // tell the assistant the file is already in the workspace so it shapes the table from it
      const q = pending.question || (pending.file ? 'Build my table from the attached file' : pending.template ? TEMPLATE_START[pending.template] : '');
      let note = '';
      if (arrived && rows) {
        note = `\n\nI attached ${arrived.name}; it is already uploaded to this workspace. ${rows.length ? 'Use its rows and periods.' : 'It is a text, so base the table on what it says.'}`;
        // spell out the shape so the table is designed to match the file
        const cols = rows.length ? columnsOf(rows[0]) : [];
        if (cols.length) {
          note += `\nColumns: ${cols.join(', ')}.`;
          // the values too when the file is small, so the table starts from them instead of estimates
          const small = rows.length * cols.length <= 400;
          const list = rows.slice(0, small ? rows.length : 25).map(r => (small ? cols.map(c => `${r[c] ?? ''}`).join(', ') : `${r[cols[0]] ?? ''}`)).filter(Boolean);
          if (list.length) note += small ? `\nRows:\n${list.join('\n')}\nThese come from the file, so enter them as estimates: the file itself is matched in once the table is approved.` : `\nRows (${cols[0]}): ${list.join(', ')}${rows.length > list.length ? ', …' : ''}.`;
        }
      }
      if (q) await sendMessage(q + note, false, { designTemplate: pending.template ?? undefined });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBatchId]);

  const [copied, setCopied] = useState<number | null>(null);
  // Floating reply card (chat closed): hidden until the next reply arrives
  const [hiddenReply, setHiddenReply] = useState<string | null>(null);
  // The reply card is for answers given while the page is open, not for the last one of an earlier visit
  const [talked, setTalked] = useState(false);
  if (isThinkingHere && !talked) setTalked(true);
  const copyMessage = (idx: number, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(idx);
    setTimeout(() => setCopied(c => (c === idx ? null : c)), 1400);
  };

  // The panel slides out before it is hidden; focus mode hides the panel and the floating box
  const open = leftSidebarOpen && !hidden;
  const panel = usePresence(open || null, 240);
  const entering = useReopened(open);

  // Latest finished reply, shown above the floating composer while the panel is closed
  let lastReplyIdx = -1;
  for (let i = conversation.length - 1; i >= 0; i--) {
    if (conversation[i].role === 'ai' && !conversation[i].isTyping) { lastReplyIdx = i; break; }
  }
  const lastReply = conversation[lastReplyIdx]?.content ?? '';
  // what is being answered, for when the conversation is closed
  const question = userMessageText(conversation.find(m => m.id && m.id === shownTurn?.messageId)?.content ?? '').split('\n')[0];
  const writing = streamingText(shownTurn?.text ?? '');
  const last = conversation[conversation.length - 1];
  // its answer is in the conversation already; only the pages are still being brought up to date
  const answered = !!shownTurn?.messageId && conversation.some(m => m.id === shownTurn.messageId && !m.status) && last?.role === 'ai';
  const unanswered = last?.status === 'failed' || last?.status === 'interrupted' ? last : null;
  const floatingReply = writing || (talked && lastReply !== hiddenReply ? lastReply : '');
  const float = usePresence((!leftSidebarOpen && !hidden) || null, 200);
  const reply = usePresence(floatingReply || isThinkingHere || unanswered ? { text: isThinkingHere && !writing && !answered ? '' : floatingReply, unanswered } : null, 200, (a, b) => a.text === b.text && a.unanswered === b.unanswered);

  const asideClass = `v-aside ${panel.closing ? 'closing' : entering ? 'entering' : ''} fixed lg:static top-[52px] lg:top-0 bottom-0 left-0 z-40 w-[360px] xl:w-[400px] max-w-[88vw] lg:h-full bg-white border-r border-line flex flex-col isolate shrink-0 transition-transform duration-300 ease-out ${
    open ? 'translate-x-0 shadow-[var(--sh2)] lg:shadow-none' : `-translate-x-full lg:translate-x-0 ${panel.closing ? '' : 'lg:hidden'}`
  }`;

  // Tell the page how much room the input and the suggestions take
  const floatBase = useCallback((el: HTMLDivElement | null) => {
    if (!el) return;
    const ro = new ResizeObserver(() => setFloatBase(el.offsetHeight));
    ro.observe(el);
    return () => { ro.disconnect(); setFloatBase(0); };
  }, []);

  if (selectedProvenanceMetric !== null) {
    return (
      <aside className={asideClass}>
        <ProvenanceInspector />
      </aside>
    );
  }

  // Goal shortcuts only make sense once the table holds data the engine can use
  const canRunGoals = scenarioCount > 0 || livePhase === 'configure' || livePhase === 'result';
  const suggestions = canRunGoals ? ['Forecast +5%', 'Optimise +10%', 'Forecast -5%', 'Recommend'] : [];

  const chips = suggestions.length > 0 && <div className="flex flex-wrap gap-1.5">
          {suggestions.map(chip => (
            <button key={chip} className="v-chip" style={{ height: 28, fontSize: 12, padding: '0 10px' }} onClick={() => void sendMessage(chip)} disabled={isThinking}>
              {chip}
            </button>
          ))}
        </div>;

  // `live` is false for the copy that is fading out
  const renderComposer = (live: boolean) => (
        <div className={`border border-line rounded-[10px] bg-white focus-within:border-[#B9CCEA] focus-within:shadow-[var(--sh3)] transition-all flex items-end gap-1 p-1.5 pl-1 ${leftSidebarOpen ? '' : 'shadow-[var(--sh2)]'}`}>
          <button
            type="button"
            className="v-ib sm"
            onClick={() => fileInputRef.current?.click()}
            disabled={isThinking}
            title="Attach CSV, Excel or JSON"
            aria-label="Attach a data file"
          >
            <Paperclip />
          </button>
          <textarea
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            onKeyDown={handleKeyDown}
            disabled={isThinking}
            rows={1}
            placeholder={elsewhere ? `Still answering in “${elsewhere}”…` : isThinking ? 'Working on it…' : 'Ask, or describe a change…'}
            aria-label="Message"
            data-testid={live ? 'composer' : undefined}
            className="flex-1 min-w-0 border-0 resize-none bg-transparent text-[14px] leading-[1.45] text-ink placeholder:text-faint outline-none py-1.5 max-h-36 field-sizing-content disabled:opacity-60"
          />
          <button
            onClick={handleSend}
            disabled={!inputVal.trim() || isThinking}
            className="v-btn primary sm !w-8 !px-0"
            aria-label="Send"
            data-testid={live ? 'send' : undefined}
          >
            {isThinking ? <Loader2 className="animate-spin" /> : <Send />}
          </button>
        </div>
  );

  const floating = float.shown && (
    <div className={`v-float ${float.closing ? 'closing' : ''}`} inert={float.closing} data-testid={float.closing ? undefined : 'floating-composer'}>
      {reply.shown && (
        <FloatingReply
          key={conversation.filter(m => m.role === 'user').length}
          closing={reply.closing}
          onOpenChat={() => setLeftSidebarOpen(true)}
          footer={isThinkingHere && reply.shown.text ? <TurnLine /> : undefined}
          onHide={!isThinking && lastReplyIdx >= 0 ? () => setHiddenReply(lastReply) : undefined}
        >
          {reply.shown.unanswered
            ? <MessageStatus msg={reply.shown.unanswered} onRetry={() => retryMessage(reply.shown!.unanswered!)} disabled={isThinking} />
            : reply.shown.text
              ? renderFormattedText(reply.shown.text, false)
              : (
                <span className="flex flex-col gap-1">
                  {question && <span className="truncate font-medium text-ink" data-testid="floating-question">{question}</span>}
                  <TurnLine />
                </span>
              )}
        </FloatingReply>
      )}
      <div ref={floatBase} className="v-float-base">
        {chips}
        {renderComposer(!float.closing)}
      </div>
    </div>
  );

  return (
    <>
    <aside className={asideClass} aria-label="Conversation" data-testid="conversation">
      {/* Header */}
      <div className="h-[50px] shrink-0 flex items-center gap-1.5 pl-4 pr-2 border-b border-line2">
        <b className="flex-1 text-[14px] text-ink">Conversation</b>
        {nextStep && (
          <button className="v-btn ghost sm" onClick={() => navigate(nextStep.target)} title={`Open ${nextStep.label}`}>
            {nextStep.label}<ArrowRight />
          </button>
        )}
        <button
          className="v-ib sm"
          title="Clear conversation (the table stays)"
          aria-label="Clear conversation"
          onClick={clearConversation}
        >
          <Trash2 />
        </button>
        <button className="v-ib sm" title="Hide (Ctrl+.)" aria-label="Hide conversation" onClick={() => setLeftSidebarOpen(false)} data-testid="chat-hide">
          <ChevronsLeft />
        </button>
      </div>

      {/* Thread */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-2 flex flex-col gap-4 custom-scrollbar min-h-0" aria-live="polite">
        {conversation.length === 0 && (
          <div className="v-fade-in my-auto text-center px-4 py-8 flex flex-col items-center gap-2">
            <img src="/brand/inferalytics-icon.svg" alt="" className="w-9 h-9 mb-1" />
            <div className="text-[15px] font-semibold text-ink">What do you want to work out?</div>
            <div className="text-[13px] text-ink-muted max-w-[280px]">Describe a decision or a plan. I'll sketch the table while we talk.</div>
          </div>
        )}

        {conversation.map((msg, idx) => {
          const isAI = msg.role === 'ai';
          if (msg.isTyping) {
            return (
              <div key={idx} className="v-msg-a">
                <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
                <div className="mb flex items-center gap-1 pt-2">
                  {[0, 150, 300].map(d => <span key={d} className="h-1.5 w-1.5 bg-blue rounded-full animate-typing-dot" style={{ animationDelay: `${d}ms` }} />)}
                </div>
              </div>
            );
          }
          if (!isAI) {
            return (
              <React.Fragment key={msg.id ?? idx}>
                <div className="v-msg-u select-text">{renderFormattedText(userMessageText(msg.content), false)}</div>
                <MessageStatus msg={msg} onRetry={() => retryMessage(msg)} disabled={isThinking} />
              </React.Fragment>
            );
          }
          if (msg.status) return <MessageStatus key={msg.id ?? idx} msg={msg} onRetry={() => retryMessage(msg)} disabled={isThinking} />;
          return (
            <div key={idx} className="v-msg-a group">
              <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
              <div className="mb select-text">
                {(() => {
                  const { said, details } = splitDetails(msg.content);
                  return (
                    <>
                      {renderFormattedText(said, false)}
                      {details && (
                        <details className="v-more" data-testid="message-details">
                          <summary>Details</summary>
                          <div className="v-more-body">{renderFormattedText(details, false)}</div>
                        </details>
                      )}
                    </>
                  );
                })()}

                {msg.chips && msg.chips.length > 0 && (
                  <div className="flex flex-wrap gap-1.5 mt-2.5">
                    {msg.chips.map((chip, cIdx) => (
                      <button key={cIdx} className="v-chip" style={{ height: 30, fontSize: 12.5 }} onClick={() => void sendMessage(chip.replace(/^\+\s*/, ''))}>
                        {chip.replace(/^\+\s*/, '')}
                      </button>
                    ))}
                  </div>
                )}

                {msg.banner && (() => {
                  const isDone = isBannerActionDone(msg.banner.actionType);
                  return (
                    <div className="mt-2.5 p-3 border border-line rounded-[10px] bg-page flex flex-col gap-2">
                      <span className="text-[12.5px] font-semibold text-ink">{msg.banner.label}</span>
                      <button
                        onClick={() => handleBannerAction(msg.banner!.actionType)}
                        disabled={isThinking || isDone}
                        className={`v-btn sm ${isDone ? 'sec' : 'primary'}`}
                      >
                        {isThinking && !isDone && <span className="v-spin" />}
                        {isDone ? `Done: ${msg.banner.buttonText.replace(' →', '')}` : msg.banner.buttonText}
                      </button>
                    </div>
                  );
                })()}
                {/* On its own line below the answer, reaching into the gap before the next message */}
                <button
                  className="v-ib sm !flex items-center justify-center -ml-1.5 mt-0.5 -mb-3 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
                  title="Copy"
                  aria-label="Copy message"
                  onClick={() => copyMessage(idx, msg.content || '')}
                >
                  {copied === idx ? <CheckIcon /> : <Copy />}
                </button>
              </div>
            </div>
          );
        })}

        {isStreaming && (
          <div className="v-msg-a">
            <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
            <div className="mb flex items-center gap-2 text-ink-muted pt-1"><span className="v-spin" />Researching figures on the web…</div>
          </div>
        )}
        {writing && (
          <div className="v-msg-a">
            <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
            <div className="mb select-text">{renderFormattedText(writing, false)}</div>
          </div>
        )}
        {shownTurn && <TurnStatus brief={!!writing || answered} />}

        <div ref={threadEndRef} />
      </div>

      {/* Footer: suggestions + composer */}
      <div className="shrink-0 px-3 pb-3 pt-2 flex flex-col gap-2">
        {panel.shown && chips}
        <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".csv,.xlsx,.xls,.docx,.doc,.json" className="hidden" />

        {panel.shown && renderComposer(open)}
      </div>

      <input ref={pipelineFileRef} type="file" accept=".csv,.xlsx,.xls,.json" className="hidden" onChange={handlePipelineFileInput} />
      {showDataSourceModal && (
        <DataSourceModal
          onYes={handleModalYes}
          onNo={handleModalNo}
          onEstimates={datasetDesign?.status === 'approved' ? handleModalEstimates : undefined}
          estimated={estimatedCells}
          onClose={dataReopened ? () => setShowDataSourceModal(false) : undefined}
        />
      )}
    </aside>
    {floating}
    </>
  );
}
