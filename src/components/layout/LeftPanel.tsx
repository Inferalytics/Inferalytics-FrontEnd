import React, { useState, useRef, useEffect } from 'react';
import { flushSync } from 'react-dom';
import { useAuth } from '@clerk/clerk-react';
import { useStore, buildVisualTableFromContent, setForecastPageCache } from '../../store/useStore';
import { Send, Paperclip, ArrowRight, Loader2 } from 'lucide-react';
import { useNavigate, useParams } from 'react-router-dom';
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
import { BUILD_WORLD_MODEL_EVENT } from './panels/ConfigureBar';
import { DATASET_ACTION_EVENT } from './panels/DatasetDesignTable';
import { useWorkspaceProgress } from './useWorkspaceProgress';
import { useUi } from '../../store/useUi';
import { RESET_CONVERSATION_EVENT, PREFILL_COMPOSER_EVENT } from './TopBar';
import { takePendingStart } from '../../lib/pendingStart';
import { PanelLeftClose, Trash2, Copy, Check as CheckIcon } from 'lucide-react';
import type { DatasetAction, OptimizationSettings } from '../../types/api';
import type { PipelinePhase } from '../../types';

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

const cleanAgentReply = (rawText: string): string => {
  if (!rawText) return '';
  if (
    /^(THINK|CLARIFY|PLAN|EXECUTE|\s*zation request)/i.test(rawText.trim()) ||
    rawText.includes('zation request') ||
    rawText.includes('How far forward would you like to forecast?') ||
    rawText.includes('Current data spans')
  ) {
    return '';
  }
  return rawText
    .replace(/━━━\s*PHASE\s*\d.*?━━━/gis, '')
    .replace(/PHASE\s*\d\s*[—–-]\s*(THINK|CLARIFY|PLAN|EXECUTE).*?(?=\n\n|\n[A-Z]|\Z)/gis, '')
    .replace(/──\s*DATA\s*(SCIENTIST|ENGINEER)\s*LENS\s*──.*?(?=\n\n|\n[A-Z]|\Z)/gis, '')
    .replace(/DATA\s*(SCIENTIST|ENGINEER)\s*LENS:.*?(?=\n\n|\n[A-Z]|\Z)/gis, '')
    .replace(/\*Executed:\*.*$/gm, '')
    .replace(/Vectorising \d+\s*\/\s*\d+ fields/gi, '')
    .replace(/Running pipeline step \d+/gi, '')
    .trim();
};

export default function LeftPanel() {
  const { getToken } = useAuth();

  const {
    conversation,
    addMessage,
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

  const { tab } = useParams<{ tab: string }>();
  const navigate = useNavigate();
  const { scenarioCount } = useWorkspaceProgress();
  const [inputVal, setInputVal] = useState('');
  const [isOptimizing, setIsOptimizing] = useState(false);
  const [isStreaming, setIsStreaming] = useState(false);
  // Live agent output while a chat turn streams; replaced by the final reply when it completes
  const [streamingReply, setStreamingReply] = useState('');
  const [agentActivity, setAgentActivity] = useState<string | null>(null);
  const [showDataSourceModal, setShowDataSourceModal] = useState(false);
  const threadEndRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const pipelineFileRef = useRef<HTMLInputElement>(null);
  const historyRef = useRef<ConversationTurn[]>([]);

  // Parse CSV string helper
  const parseCsvString = (csvText: string): Record<string, any>[] => {
    const lines = csvText.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
    if (lines.length < 2) return [];

    const parseLine = (line: string): string[] => {
      const res: string[] = [];
      let current = '';
      let inQuotes = false;
      for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') {
          inQuotes = !inQuotes;
        } else if (char === ',' && !inQuotes) {
          res.push(current.trim());
          current = '';
        } else {
          current += char;
        }
      }
      res.push(current.trim());
      return res.map(s => s.replace(/^"|"$/g, '').trim());
    };

    const headers = parseLine(lines[0]);
    const rows: Record<string, any>[] = [];

    for (let i = 1; i < lines.length; i++) {
      const vals = parseLine(lines[i]);
      if (vals.length === 0 || (vals.length === 1 && !vals[0])) continue;
      const rowObj: Record<string, any> = {};
      headers.forEach((h, idx) => {
        const v = vals[idx] ?? '';
        const num = parseFloat(v.replace(/[$,]/g, ''));
        rowObj[h] = (!isNaN(num) && !isNaN(Number(v.replace(/[$,]/g, '')))) ? num : v;
      });
      rows.push(rowObj);
    }

    return rows;
  };

  const streamWebBenchmarks = async (streamUrl: string) => {
    const SKEL = 'skel_';

    // If backend returns a relative URL, prepend the API base
    const base = (import.meta as any).env?.VITE_API_URL || 'http://localhost:8000';
    const fullUrl = streamUrl.startsWith('http') ? streamUrl : `${base}${streamUrl}`;
    console.log('[SSE] connecting to', fullUrl);

    // Get auth token — same priority as axiosClient (stored key first, then Clerk JWT)
    const storedKey = localStorage.getItem('ips_api_key');
    const token = storedKey || await getToken().catch(() => null);
    const headers: Record<string, string> = { Accept: 'text/event-stream' };
    if (token) headers['Authorization'] = `Bearer ${token}`;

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
        { id: 'confidence',  name: 'Confidence', type: 'number' },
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
      const res = await fetch(fullUrl, { headers });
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
              source_name: evt.source_name, confidence: evt.confidence,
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

  const handleModalNo = () => {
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
    const intoDesign = useStore.getState().datasetDesign?.status === 'approved';
    addMessage({ role: 'user', content: `Uploading: ${file.name}` });
    addMessage({ role: 'ai', content: intoDesign
      ? `Reading ${file.name} and matching it to the rows and periods of your table…`
      : `Processing ${file.name} and combining with web benchmark data...` });
    setIsOptimizing(true);

    try {
      const text = await file.text();
      const parsedRows = parseCsvString(text);
      try { await api.uploadFile(file, useStore.getState().activeBatchId); } catch {}

      const currentTable = useStore.getState().workspaceTable;
      if (parsedRows.length > 0 && currentTable?.columns?.length) {
        setWorkspaceTable(mergeWebTableWithFileData(currentTable, parsedRows, file.name));
      }
      await sendMessage('upload_success', true);
    } catch {
      await sendMessage('upload_success', true);
    }
  };

  const sendMessage = async (
    userText: string,
    silent = false,
    opts: { optimizationSettings?: OptimizationSettings; datasetAction?: DatasetAction } = {},
  ) => {
    if (!userText.trim()) return;
    const settings = opts.optimizationSettings;
    const datasetAction = opts.datasetAction;

    // ── Full scenario: step through Forecast → IPS Engine → World Model ─────
    if (!settings && !datasetAction && isFullScenarioRequest(userText)) {
      addMessage({ role: 'user', content: userText });
      setIsOptimizing(true);

      let targetBatchId = activeBatchId;
      const isUuid = targetBatchId && /^[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}$/.test(targetBatchId);
      if (!isUuid) {
        if (createBatchApi) {
          const defaultName = `Batch ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          targetBatchId = await createBatchApi(defaultName);
        } else {
          const defaultName = `Batch ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          const createRes = await api.createBatch(defaultName);
          targetBatchId = createRes.data.batch_id;
          await api.switchBatch(targetBatchId);
        }
      }

      const batchQ = targetBatchId ? `?batch=${targetBatchId}` : '';
      const batchSep = batchQ ? '&' : '?';
      const wait = (ms: number) => new Promise<void>(r => setTimeout(r, ms));
      const batchModelsBefore = worldModels.filter(wm => wm.batch_id === targetBatchId);
      const batchForecast = (latestForecast?.batch_id === targetBatchId) ? latestForecast : null;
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

      try {
        setPipelineStage('forecast');
        navigate(`/dashboard/forecast${batchQ}`);

        const apiCall = api.agentChat({ message: agentPrompt, batch_id: targetBatchId, conversation_history: historyRef.current });
        const [res] = await Promise.all([apiCall, wait(3000)]);

        const wm = res.world_model ?? null;
        if (wm) addWorldModel(wm);
        const replyText = res.reply || '';
        historyRef.current = [...historyRef.current, { role: 'user', content: userText }, { role: 'assistant', content: replyText }];
        addMessage({ role: 'ai', content: replyText });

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

        navigate(`/dashboard/ips-engine${batchQ}`);
        await wait(2500);

        navigate(`/dashboard/world-model${batchQ}`);

        const totalAfter = batchModelsBefore.length + (wm ? 1 : 0);
        if (totalAfter > 1) {
          await wait(2500);
          navigate(`/dashboard/world-model${batchQ}${batchSep}view=compare`);
        }
      } catch (err: any) {
        setPipelineStage(null);
        const detail = err?.response?.data?.detail || err?.message || 'Full scenario failed';
        addMessage({ role: 'ai', content: `Error: ${detail}` });
      } finally {
        setIsOptimizing(false);
      }
      return;
    }
    // ────────────────────────────────────────────────────────────────────────

    if (!silent) addMessage({ role: 'user', content: userText });

    try {
      setIsOptimizing(true);

      let targetBatchId = activeBatchId;
      const isUuid = targetBatchId && /^[0-9a-fA-F]{8}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{4}-?[0-9a-fA-F]{12}$/.test(targetBatchId);

      if (!isUuid) {
        if (createBatchApi) {
          const defaultName = `Batch ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          targetBatchId = await createBatchApi(defaultName);
        } else {
          const defaultName = `Batch ${new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}`;
          const createRes = await api.createBatch(defaultName);
          targetBatchId = createRes.data.batch_id;
          await api.switchBatch(targetBatchId);
        }
      }

      // The dataset design table is the Conversation tab's spreadsheet; bring the user
      // there (once) whenever the table is being shaped or needs approving again.
      let onSpreadsheet = !tab || tab === 'conversation';
      const showSpreadsheet = () => {
        setTableWorkspaceViewMode('grid');
        if (!onSpreadsheet) {
          onSpreadsheet = true;
          navigate(`/dashboard/conversation?batch=${targetBatchId}`);
        }
      };

      const res = await api.agentChat(
        {
          message: userText,
          batch_id: targetBatchId,
          conversation_history: historyRef.current,
          optimization_settings: settings,
          dataset_action: datasetAction,
        },
        {
          onTextDelta: (text) => setStreamingReply(prev => prev + text),
          // Text written before a tool call is preamble; show the tool's progress instead
          onToolStart: (name) => {
            setStreamingReply('');
            setAgentActivity(toolProgressLabel(name));
            const phase = TOOL_PHASE[name];
            if (phase) setPipelinePhase(phase);
          },
          onToolEnd: () => setAgentActivity(null),
          onWorkspaceTable: (table) => {
            if (table.columns && table.columns.length > 0) setWorkspaceTable(table);
          },
          // The design table fills in live while the agent shapes it
          onDatasetDesign: (design) => {
            setDatasetDesign(design);
            showSpreadsheet();
          },
        },
      );
      setStreamingReply('');
      setAgentActivity(null);

      const reply = res.reply || res.error || 'No response from agent.';
      const replyContent = cleanAgentReply(reply) || reply;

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
        setIsStreaming(true);
        streamWebBenchmarks(res.ui_command!.stream_url!);
        return;
      }

      if (showUploadModal) {
        // Don't show reply text — the modal IS the prompt
        setPipelinePhase('data');
        setTableWorkspaceViewMode('grid');
        setIsAwaitingDataSelection(true);
        setShowDataSourceModal(true);
        return;
      }

      addMessage({ role: 'ai', content: replyContent });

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

      // A table being designed, or changed since its data was prepared, is approved or
      // edited on the spreadsheet — take the user there instead of leaving them elsewhere.
      const designIsDraft = (res.dataset_design ?? useStore.getState().datasetDesign)?.status === 'draft';
      if (pipelineStep === 'designing_dataset' || (designIsDraft && !wm)) {
        showSpreadsheet();
        return;
      }

      if (pipelineStep === 'world_model_ready') {
        setTableWorkspaceViewMode('world_model');
        setWorldModelSubView('tree');
      } else if (uiCmd !== 'configure_optimization' && !settings) {
        // Never leave the spreadsheet while the user is configuring or a build just failed
        const isExplicitWorldModelRequest = userText.toLowerCase().includes('world model') || userText.toLowerCase().includes('causal tree') || userText.toLowerCase().includes('driver matrix');
        if (isExplicitWorldModelRequest) {
          setTableWorkspaceViewMode('world_model');
        }
      }

      // The Configure step lives on the conversation spreadsheet
      if (uiCmd === 'configure_optimization') {
        if (tab && tab !== 'conversation') {
          navigate(`/dashboard/conversation${activeBatchId ? `?batch=${activeBatchId}` : ''}`);
        }
        return;
      }

      // If user is not on conversation tab, navigate to the page that shows this turn's result
      if (tab && tab !== 'conversation') {
        const batchQ = activeBatchId ? `?batch=${activeBatchId}` : '';
        let navRoute: string | null = null;
        if (flow === 'C' || flow === 'B' || wm) {
          navRoute = `/dashboard/world-model${batchQ}`;
        } else {
          const base = getRouteForTools(toolsUsed);
          if (base) {
            const sep = base.includes('?') ? '&' : '?';
            navRoute = activeBatchId ? `${base}${sep}batch=${activeBatchId}` : base;
          }
        }
        if (navRoute) navigate(navRoute);
      }
    } catch (err: any) {
      console.warn('Agent call error in LeftPanel:', err);
      const detail = err?.response?.data?.detail || err?.message || 'Something went wrong. Please try again.';
      addMessage({ role: 'ai', content: `Error: ${detail}` });
      if (settings) {
        updateConfigureStep({ submitting: false });
        setPipelinePhase('configure');
      }
    } finally {
      setStreamingReply('');
      setAgentActivity(null);
      setIsOptimizing(false);
    }
  };

  // Configure step "Build world model" → submit settings through the agent.
  // Re-subscribed every render so the handler always calls the current sendMessage.
  useEffect(() => {
    const handleBuild = (e: Event) => {
      const s = (e as CustomEvent<OptimizationSettings>).detail;
      if (!s) return;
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
  }, [activeBatchId, worldModels, latestForecast, egrTarget]);

  const isBannerActionDone = (actionType: string) => {
    if (actionType === 'upload-data') return screen > 2;
    if (actionType === 'build-world-model') return screen > 3;
    if (actionType === 'run-optimisation') return screen > 5;
    if (actionType === 'run-scenario-b') return screen > 6;
    return false;
  };

  // Auto scroll to bottom of the conversation thread
  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [conversation, isOptimizing, streamingReply, agentActivity]);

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
      navigate('/dashboard/blueprint/general');
    } else if (actionType === 'build-world-model') {
      navigate('/dashboard/ecr-build/dimensions');
    } else if (actionType === 'run-optimisation') {
      setIsOptimizing(true);
      runOptimisation(() => {
        setIsOptimizing(false);
        navigate('/dashboard/workspace/summary');
      });
    } else if (actionType === 'run-scenario-b') {
      setIsOptimizing(true);
      runScenarioB(() => {
        setIsOptimizing(false);
        navigate('/dashboard/world-model');
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await ingestFile(file);
  };

  const ingestFile = async (file: File) => {
    // A workspace with an approved table design takes files through the agent so they
    // are matched into the design (same as "Upload my data file" in the data step)
    if (useStore.getState().datasetDesign?.status === 'approved') {
      await uploadIntoPipeline(file);
      return;
    }

    // Capture existing web benchmark data BEFORE clearing state
    const existingWebTable = useStore.getState().workspaceTable;
    const hasWebData = existingWebTable?.rows?.some(
      r => typeof r.id === 'string' && r.id.startsWith('web_')
    ) ?? false;

    try {
      setIsOptimizing(true);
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

      let parsedRows: Record<string, any>[] = [];
      try {
        const text = await file.text();
        parsedRows = parseCsvString(text);
      } catch (parseErr) {
        console.warn('Client CSV parse notice:', parseErr);
      }

      const res = await api.uploadFile(file, useStore.getState().activeBatchId);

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
          const keys = Object.keys(parsedRows[0]);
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

      const rowCount = res?.data?.row_count || parsedRows.length;
      const colCount = res?.data?.column_count || (parsedRows[0] ? Object.keys(parsedRows[0]).length : 0);

      const aiReply = `# Dataset Ingested: ${file.name} ✓\n\nI have loaded **${file.name}** (${rowCount} records, ${colCount} data dimensions) into your live workspace.\n\n- **Zero Leftover Data**: Workspace initialized from your uploaded file.\n- **Metrics**: Formatted by categories and time periods.\n\n### Recommended Actions:\n- Ask *"What do you think?"* to review top drivers.\n- Ask *"What if growth shifts +5%?"* to test expansion assumptions.`;

      addMessage({
        role: 'ai',
        content: aiReply,
        chips: [
          `Forecast +5%`,
          `Optimize +10%`,
          `Forecast -5%`,
          `What do you think?`,
        ],
      });
    } catch (err: any) {
      const detail = err?.response?.data?.detail || err?.message || 'File upload failed';
      addMessage({
        role: 'ai',
        content: `File upload notice: ${detail}`,
      });
    } finally {
      setIsOptimizing(false);
      if (fileInputRef.current) fileInputRef.current.value = '';
    }
  };

  const isThinking = conversation.some((m) => m.isTyping) || isOptimizing;

  // Next step navigation target
  // One shortcut in the chat header to the most useful next view (the rail has all of them)
  const getNextStepInfo = (): { label: string; target: string } | null => {
    const batchQ = activeBatchId ? `?batch=${activeBatchId}` : '';
    if (!tab || tab === 'conversation') {
      if (scenarioCount > 0) return { label: 'Results', target: `/dashboard/world-model${batchQ}` };
      return null;
    }
    if (tab === 'world-model' && scenarioCount > 1) return { label: 'Scenarios', target: `/dashboard/learning${batchQ}` };
    return { label: 'Table', target: `/dashboard/conversation${batchQ}` };
  };

  const nextStep = getNextStepInfo();

  // Share "the advisor is working" with the shell (status pill, chat rail dot)
  const setUiBusy = useUi(s => s.setBusy);
  useEffect(() => { setUiBusy(isThinking || isStreaming); }, [isThinking, isStreaming, setUiBusy]);

  // Top bar → More → Clear conversation
  useEffect(() => {
    const onReset = () => {
      useStore.setState({ conversation: [] });
      historyRef.current = [];
    };
    window.addEventListener(RESET_CONVERSATION_EVENT, onReset);
    return () => window.removeEventListener(RESET_CONVERSATION_EVENT, onReset);
  }, []);

  // Other views can put a question in the chat box ("Ask for a forecast" etc.)
  useEffect(() => {
    const onPrefill = (e: Event) => {
      const text = (e as CustomEvent<string>).detail;
      if (typeof text !== 'string') return;
      setLeftSidebarOpen(true);
      setInputVal(text);
      requestAnimationFrame(() => (document.querySelector('[data-testid=composer]') as HTMLTextAreaElement | null)?.focus());
    };
    window.addEventListener(PREFILL_COMPOSER_EVENT, onPrefill);
    return () => window.removeEventListener(PREFILL_COMPOSER_EVENT, onPrefill);
  }, [setLeftSidebarOpen]);

  // Start screen hands over a first question and/or file for the new workspace
  const startedRef = useRef(false);
  useEffect(() => {
    if (startedRef.current || !activeBatchId) return;
    const pending = takePendingStart(activeBatchId);
    if (!pending) return;
    startedRef.current = true;
    void (async () => {
      if (pending.file) await ingestFile(pending.file);
      // tell the assistant the file is already in the workspace so it shapes the table from it
      const q = pending.question || (pending.file ? 'Build my table from the attached file' : '');
      let note = '';
      if (pending.file) {
        note = `\n\nI attached ${pending.file.name}; it is already uploaded to this workspace. Use its rows and periods.`;
        // CSV: spell out the shape so the table is designed to match the file
        if (/\.csv$/i.test(pending.file.name)) {
          try {
            const rows = parseCsvString(await pending.file.text());
            const cols = rows.length ? Object.keys(rows[0]) : [];
            if (cols.length) {
              const names = rows.map(r => String(r[cols[0]] ?? '').trim()).filter(Boolean).slice(0, 25);
              note += `\nColumns: ${cols.join(', ')}.`;
              if (names.length) note += `\nRows (${cols[0]}): ${names.join(', ')}${rows.length > names.length ? ', …' : ''}.`;
            }
          } catch { /* the note above is enough */ }
        }
      }
      if (q) await sendMessage(q + note);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeBatchId]);

  const [copied, setCopied] = useState<number | null>(null);
  const copyMessage = (idx: number, text: string) => {
    void navigator.clipboard.writeText(text);
    setCopied(idx);
    setTimeout(() => setCopied(c => (c === idx ? null : c)), 1400);
  };

  const asideClass = `fixed lg:static top-[52px] lg:top-0 bottom-0 left-0 z-40 w-[360px] xl:w-[400px] max-w-[88vw] lg:h-full bg-white border-r border-line flex flex-col isolate shrink-0 transition-transform duration-300 ease-out ${
    leftSidebarOpen ? 'translate-x-0 shadow-[var(--sh2)] lg:shadow-none' : '-translate-x-full lg:hidden'
  }`;

  if (selectedProvenanceMetric !== null) {
    return (
      <aside className={asideClass}>
        <ProvenanceInspector />
      </aside>
    );
  }

  // Goal shortcuts only make sense once the table holds data the engine can use
  const canRunGoals = scenarioCount > 0 || livePhase === 'configure' || livePhase === 'result';
  const suggestions = canRunGoals ? ['Forecast +5%', 'Optimize +10%', 'Forecast -5%', 'Recommend'] : [];

  return (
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
          onClick={() => { useStore.setState({ conversation: [] }); historyRef.current = []; }}
        >
          <Trash2 />
        </button>
        <button className="v-ib sm" title="Hide (Ctrl+.)" aria-label="Hide conversation" onClick={() => setLeftSidebarOpen(false)} data-testid="chat-hide">
          <PanelLeftClose />
        </button>
      </div>

      {/* Thread */}
      <div className="flex-1 overflow-y-auto px-4 pt-4 pb-2 flex flex-col gap-4 custom-scrollbar min-h-0" aria-live="polite">
        {conversation.length === 0 && (
          <div className="my-auto text-center px-4 py-8 flex flex-col items-center gap-2">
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
              <div key={idx} className="v-msg-u select-text">
                {renderFormattedText(msg.content, false)}
              </div>
            );
          }
          return (
            <div key={idx} className="v-msg-a group">
              <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
              <div className="mb select-text">
                {renderFormattedText(msg.content, false)}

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
              </div>
              <button
                className="v-ib sm absolute -right-1.5 -top-1 opacity-0 group-hover:opacity-100 focus:opacity-100"
                title="Copy"
                aria-label="Copy message"
                onClick={() => copyMessage(idx, msg.content || '')}
              >
                {copied === idx ? <CheckIcon /> : <Copy />}
              </button>
            </div>
          );
        })}

        {isStreaming && (
          <div className="v-msg-a">
            <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
            <div className="mb flex items-center gap-2 text-ink-muted pt-1"><span className="v-spin" />Researching figures on the web…</div>
          </div>
        )}
        {streamingReply && (
          <div className="v-msg-a">
            <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
            <div className="mb select-text">{renderFormattedText(streamingReply, false)}</div>
          </div>
        )}
        {isThinking && !streamingReply && (
          <div className="v-msg-a" data-testid="thinking">
            <span className="av"><img src="/brand/inferalytics-icon.svg" alt="" /></span>
            <div className="mb flex items-center gap-2 text-ink-muted pt-1"><span className="v-spin" />{agentActivity ?? 'Thinking…'}</div>
          </div>
        )}

        <div ref={threadEndRef} />
      </div>

      {/* Footer: suggestions + composer */}
      <div className="shrink-0 px-3 pb-3 pt-2 flex flex-col gap-2">
        {suggestions.length > 0 && <div className="flex flex-wrap gap-1.5">
          {suggestions.map(chip => (
            <button key={chip} className="v-chip" style={{ height: 28, fontSize: 12, padding: '0 10px' }} onClick={() => void sendMessage(chip)} disabled={isThinking}>
              {chip}
            </button>
          ))}
        </div>}

        <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".csv,.xlsx,.xls,.docx,.doc,.json" className="hidden" />

        <div className="border border-line rounded-[10px] bg-white focus-within:border-[#B9CCEA] focus-within:shadow-[var(--sh2)] transition-all flex items-end gap-1 p-1.5 pl-1">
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
            placeholder={isThinking ? (agentActivity ?? 'Working…') : 'Ask, or describe a change…'}
            aria-label="Message"
            data-testid="composer"
            className="flex-1 min-w-0 border-0 resize-none bg-transparent text-[14px] leading-[1.45] text-ink placeholder:text-faint outline-none py-1.5 max-h-36 field-sizing-content disabled:opacity-60"
          />
          <button
            onClick={handleSend}
            disabled={!inputVal.trim() || isThinking}
            className="v-btn primary sm !w-8 !px-0"
            aria-label="Send"
            data-testid="send"
          >
            {isThinking ? <Loader2 className="animate-spin" /> : <Send />}
          </button>
        </div>
      </div>

      <input ref={pipelineFileRef} type="file" accept=".csv,.xlsx,.xls,.json" className="hidden" onChange={handlePipelineFileInput} />
      {showDataSourceModal && (
        <DataSourceModal
          onYes={handleModalYes}
          onNo={handleModalNo}
          onEstimates={datasetDesign?.status === 'approved' ? handleModalEstimates : undefined}
        />
      )}
    </aside>
  );
}
