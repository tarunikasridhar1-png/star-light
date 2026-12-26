import React, { useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  FileText,
  Globe,
  MessageSquare,
  Mic,
  Send,
  ShieldAlert,
  ShieldCheck,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { QuarantinedDraft, SearchSource, SentinelIncident } from '../types';
import { VoiceLounge } from './VoiceLounge';

interface SingguWorkspaceProps {
  incidents: SentinelIncident[];
  quarantine: QuarantinedDraft[];
  onTriggerTakeoverDrill: () => void;
  onTriggerEdgeCaseCheck: () => void;
  onClearQuarantine: (id: string) => void;
  onSendDraftToStudio: (text: string) => void;
}

type SingguSubTab = 'assistant' | 'sentinel' | 'voice';
type AssistantTool = 'outline' | 'script' | 'qa' | 'factcheck' | 'incident';

interface AssistantTurn {
  id: string;
  role: 'user' | 'singgu';
  tool: AssistantTool;
  text: string;
  model?: string;
  sources?: SearchSource[];
  timestamp: number;
}

const TOOL_PRESETS: Record<AssistantTool, { label: string; placeholder: string; starter: string }> = {
  outline: {
    label: 'Outline',
    placeholder: 'Topic for a calm, structured video outline...',
    starter: 'Outline a 60-second short explaining how Star Light keeps its feed 100% human-curated.',
  },
  script: {
    label: 'Script',
    placeholder: 'Scene idea, tone, and target length for your human-voiced script...',
    starter: 'Write a 45-second documentary narration about building late-night analog synths.',
  },
  qa: {
    label: 'Q&A',
    placeholder: 'Ask Singgu a focused production or technical question...',
    starter: 'What audio loudness and framing tips make vertical 9:16 documentaries feel cinematic?',
  },
  factcheck: {
    label: 'Fact Check',
    placeholder: 'Claim or current topic to verify with live Google Search...',
    starter: 'Verify the current world record for longest continuous solar-powered flight.',
  },
  incident: {
    label: 'Incident Log',
    placeholder: 'Paste flood or upload details for a clean 2-line diagnostic...',
    starter: '412 cloned synthetic shorts hit Gate 4 in 1 second; quarantined before Main Feed.',
  },
};

export const SingguWorkspace: React.FC<SingguWorkspaceProps> = ({
  incidents,
  quarantine,
  onTriggerTakeoverDrill,
  onTriggerEdgeCaseCheck,
  onClearQuarantine,
  onSendDraftToStudio,
}) => {
  const [subTab, setSubTab] = useState<SingguSubTab>('assistant');
  const [tool, setTool] = useState<AssistantTool>('outline');
  const [input, setInput] = useState('');
  const [turns, setTurns] = useState<AssistantTurn[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  async function submitPrompt(promptOverride?: string) {
    const queryText = (promptOverride ?? input).trim();
    if (!queryText || loading) return;

    const userTurn: AssistantTurn = {
      id: `u_${Date.now()}`,
      role: 'user',
      tool,
      text: queryText,
      timestamp: Date.now(),
    };

    const nextTurns = [...turns, userTurn];
    setTurns(nextTurns);
    if (!promptOverride) setInput('');
    setLoading(true);
    setError(null);

    try {
      const priorContext = nextTurns
        .slice(-6, -1)
        .map((t) => `${t.role === 'user' ? 'Creator' : 'Singgu'}: ${t.text}`)
        .join('\n\n');

      if (tool === 'factcheck') {
        const res = await fetch('/api/gemini/search-grounding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: queryText }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Fact check failed.');
        }
        setTurns((prev) => [
          ...prev,
          {
            id: `s_${Date.now()}`,
            role: 'singgu',
            tool,
            text: data.answer || 'No verified summary returned.',
            model: data.model || 'gemini-helium',
            sources: Array.isArray(data.sources) ? data.sources : [],
            timestamp: Date.now(),
          },
        ]);
      } else {
        const res = await fetch('/api/gemini/intelligence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            taskType: tool,
            prompt: queryText,
            context: priorContext || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Request failed.');
        }
        setTurns((prev) => [
          ...prev,
          {
            id: `s_${Date.now()}`,
            role: 'singgu',
            tool,
            text: data.result || '',
            model: data.model || 'gemini-helium',
            timestamp: Date.now(),
          },
        ]);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to reach Singgu right now.');
    } finally {
      setLoading(false);
    }
  }

  function handleCopy(id: string, text: string) {
    navigator.clipboard?.writeText(text).catch(() => {});
    setCopiedId(id);
    setTimeout(() => setCopiedId((c) => (c === id ? null : c)), 1600);
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-6">
      {/* Header & Strict Isolation Boundary */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div className="space-y-1.5">
          <h1 className="text-3xl font-semibold text-white tracking-tight">Singgu</h1>
          <p className="text-xs text-zinc-400">
            Isolated Opt-In Workspace · Never Auto-Posts · Never Alters Feed Recommendations
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 p-1 bg-[#111318] rounded-xl border border-white/10">
          {[
            { id: 'assistant', label: 'Assistant Workspace', icon: Sparkles },
            { id: 'sentinel', label: 'Sentinel Firewall', icon: ShieldCheck },
            { id: 'voice', label: 'Live Voice', icon: Mic },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSubTab(item.id as SingguSubTab)}
                className={`min-h-[40px] px-4 py-2 rounded-lg text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0 ${
                  subTab === item.id ? 'bg-[#F59E0B] text-black font-semibold' : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* SUB-TAB 1: STRUCTURED ASSISTANT WORKSPACE */}
      {subTab === 'assistant' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Rail: Modes & Rules */}
          <aside className="lg:col-span-4 bg-[#111318] border border-white/10 rounded-2xl p-5 space-y-5">
            <div className="space-y-1">
              <h2 className="text-sm font-semibold text-white">Structured Modes</h2>
              <p className="text-xs text-zinc-400">
                Choose a focused workflow. Singgu replies cleanly and leaves every publish action to you.
              </p>
            </div>

            <div className="space-y-1.5">
              {(Object.keys(TOOL_PRESETS) as AssistantTool[]).map((key) => (
                <button
                  key={key}
                  type="button"
                  onClick={() => setTool(key)}
                  className={`w-full min-h-[42px] px-3.5 py-2 rounded-xl text-left text-xs font-medium flex items-center justify-between transition-colors ${
                    tool === key
                      ? 'bg-[#F59E0B] text-black font-semibold'
                      : 'bg-[#08090C] text-zinc-300 border border-white/8 hover:text-white'
                  }`}
                >
                  <span>{TOOL_PRESETS[key].label}</span>
                  <span className={`text-[11px] font-mono ${tool === key ? 'text-black/75' : 'text-zinc-500'}`}>
                    {key === 'script'
                      ? 'Carbon'
                      : key === 'factcheck'
                        ? 'Search'
                        : 'Helium'}
                  </span>
                </button>
              ))}
            </div>

            <div className="pt-3 border-t border-white/10 space-y-2">
              <p className="text-xs font-medium text-zinc-300">Starter Prompt</p>
              <p className="text-xs text-zinc-400 leading-relaxed">{TOOL_PRESETS[tool].starter}</p>
              <button
                type="button"
                onClick={() => void submitPrompt(TOOL_PRESETS[tool].starter)}
                disabled={loading}
                className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-white/8 hover:bg-white/12 text-white text-xs font-medium transition-colors disabled:opacity-50"
              >
                Run Starter Prompt
              </button>
            </div>
          </aside>

          {/* Right Area: Conversation Canvas */}
          <div className="lg:col-span-8 bg-[#111318] border border-white/10 rounded-2xl flex flex-col min-h-[540px] overflow-hidden">
            <div className="px-5 py-3.5 border-b border-white/10 flex items-center justify-between">
              <div className="flex items-center gap-2 text-xs text-zinc-300">
                <MessageSquare className="w-4 h-4 text-[#F59E0B]" />
                <span className="font-medium text-white">{TOOL_PRESETS[tool].label}</span>
                <span aria-hidden="true">·</span>
                <span className="text-zinc-400">Opt-in session</span>
              </div>
              {turns.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setTurns([]);
                    setError(null);
                  }}
                  className="text-xs text-zinc-400 hover:text-white transition-colors"
                >
                  Clear Thread
                </button>
              )}
            </div>

            <div className="flex-1 p-5 space-y-4 overflow-y-auto max-h-[520px]">
              {turns.length === 0 ? (
                <div className="h-full min-h-[300px] flex flex-col items-center justify-center text-center space-y-2 px-4">
                  <FileText className="w-7 h-7 text-[#F59E0B]" />
                  <h3 className="text-base font-semibold text-white">Calm, structured studio help</h3>
                  <p className="text-xs text-zinc-400 max-w-md leading-relaxed">
                    Draft outlines, tighten scripts, verify facts with Google Search, or generate 2-line Sentinel incident summaries without touching the human video feed.
                  </p>
                </div>
              ) : (
                turns.map((turn) => (
                  <div
                    key={turn.id}
                    className={`p-4 rounded-xl space-y-2.5 ${
                      turn.role === 'user'
                        ? 'bg-[#181B22] border border-white/10 ml-6'
                        : 'bg-[#08090C] border border-white/8 mr-2'
                    }`}
                  >
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="font-semibold text-white">
                        {turn.role === 'user' ? 'You' : 'Singgu'}
                      </span>
                      <div className="flex items-center gap-2">
                        <span>{TOOL_PRESETS[turn.tool].label}</span>
                        {turn.model && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">{turn.model}</span>
                          </>
                        )}
                      </div>
                    </div>

                    <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">{turn.text}</p>

                    {turn.sources && turn.sources.length > 0 && (
                      <div className="pt-2 border-t border-white/8 flex flex-wrap gap-3">
                        {turn.sources.map((s, idx) => (
                          <a
                            key={idx}
                            href={s.url}
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1.5 text-xs text-[#F59E0B] hover:underline"
                          >
                            <Globe className="w-3 h-3" />
                            <span>{s.title || new URL(s.url).hostname}</span>
                            <ExternalLink className="w-3 h-3" />
                          </a>
                        ))}
                      </div>
                    )}

                    {turn.role === 'singgu' && (
                      <div className="pt-1 flex flex-wrap items-center gap-3">
                        <button
                          type="button"
                          onClick={() => handleCopy(turn.id, turn.text)}
                          className="text-xs text-zinc-400 hover:text-white inline-flex items-center gap-1.5 transition-colors"
                        >
                          {copiedId === turn.id ? <Check className="w-3.5 h-3.5 text-[#F59E0B]" /> : <Copy className="w-3.5 h-3.5" />}
                          <span>{copiedId === turn.id ? 'Copied' : 'Copy'}</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => onSendDraftToStudio(turn.text)}
                          className="text-xs text-[#F59E0B] hover:underline transition-colors"
                        >
                          Open Creator Studio to publish manually
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}

              {loading && (
                <div className="p-4 rounded-xl bg-[#08090C] border border-white/8 text-xs text-zinc-400">
                  Singgu is structuring a response...
                </div>
              )}

              {error && (
                <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                  {error}
                </div>
              )}
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                void submitPrompt();
              }}
              className="p-4 border-t border-white/10 flex gap-2 bg-[#0B0D12]"
            >
              <input
                type="text"
                value={input}
                onChange={(e) => setInput(e.target.value)}
                placeholder={TOOL_PRESETS[tool].placeholder}
                className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-[#111318] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
              />
              <button
                type="submit"
                disabled={loading || !input.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-40 whitespace-nowrap shrink-0"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Ask Singgu</span>
              </button>
            </form>
          </div>
        </div>
      )}

      {/* SUB-TAB 2: SENTINEL FIREWALL & QUARANTINE LOOP */}
      {subTab === 'sentinel' && (
        <div className="space-y-6">
          {/* Top Metrics & Controls */}
          <div className="bg-[#111318] border border-white/10 rounded-2xl p-6 flex flex-col lg:flex-row lg:items-center justify-between gap-6">
            <div className="space-y-1.5 max-w-2xl">
              <div className="flex items-center gap-2 text-sm font-semibold text-white">
                <ShieldCheck className="w-4 h-4 text-[#F59E0B]" />
                <span>Star Light Sentinel Defense Loop</span>
              </div>
              <p className="text-xs text-zinc-400 leading-relaxed">
                Detect automated AI takeover waves, lock the perimeter into Quarantine before anything hits the Main Feed, log a clean 2-line Singgu diagnostic, and label AI-assisted human drafts rather than blanket-banning real creators.
              </p>
              <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-zinc-300 font-mono tabular-nums">
                <span>Main Feed: 100% Human</span>
                <span aria-hidden="true">·</span>
                <span>Quarantined Items: {quarantine.length}</span>
                <span aria-hidden="true">·</span>
                <span>Incident Entries: {incidents.length}</span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 shrink-0">
              <button
                type="button"
                onClick={onTriggerTakeoverDrill}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
              >
                Test Takeover Wave
              </button>
              <button
                type="button"
                onClick={onTriggerEdgeCaseCheck}
                className="min-h-[42px] px-4 py-2 rounded-xl bg-white/8 hover:bg-white/15 text-white border border-white/10 text-xs font-medium transition-colors whitespace-nowrap shrink-0"
              >
                Test AI-Assisted Label
              </button>
            </div>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
            {/* Quarantine Vault */}
            <div className="lg:col-span-5 bg-[#111318] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Quarantine Vault</h2>
                <span className="text-xs font-mono text-zinc-400 tabular-nums">{quarantine.length} held</span>
              </div>

              {quarantine.length === 0 ? (
                <p className="text-xs text-zinc-400 leading-relaxed py-4">
                  No synthetic floods or duplicate bot drafts are currently quarantined. Use Test Takeover Wave or attempt a rapid duplicate upload in Studio to see the lock engage.
                </p>
              ) : (
                <div className="space-y-3">
                  {quarantine.map((item) => (
                    <div key={item.id} className="p-3.5 rounded-xl bg-[#08090C] border border-red-500/25 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-center gap-1.5 text-xs font-medium text-red-300">
                          <ShieldAlert className="w-3.5 h-3.5 shrink-0" />
                          <span>{item.title}</span>
                        </div>
                        <button
                          type="button"
                          onClick={() => onClearQuarantine(item.id)}
                          aria-label={`Discard ${item.title}`}
                          className="text-zinc-500 hover:text-white transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      <p className="text-xs text-zinc-400">
                        @{item.authorHandle} · {new Date(item.detectedAt).toLocaleTimeString()}
                      </p>
                      <p className="text-xs text-zinc-300">{item.reason}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Singgu 2-Line Incident Log */}
            <div className="lg:col-span-7 bg-[#111318] border border-white/10 rounded-2xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-white">Singgu 2-Line Diagnostic Log</h2>
                <span className="text-xs text-zinc-400">Read-only perimeter audit</span>
              </div>

              {incidents.length === 0 ? (
                <p className="text-xs text-zinc-400 leading-relaxed py-4">
                  Perimeter clear. Whenever Sentinel quarantines an automated wave or verifies an AI-assisted human draft, Singgu writes a crisp 2-line summary here.
                </p>
              ) : (
                <div className="space-y-3">
                  {incidents.map((inc) => (
                    <div key={inc.id} className="p-4 rounded-xl bg-[#08090C] border border-white/8 space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                        <span className="font-semibold text-white">{inc.title}</span>
                        <span className="font-mono text-zinc-400 tabular-nums">
                          {inc.action === 'quarantined' ? 'Quarantined' : 'Labeled AI-Assisted'} ·{' '}
                          {new Date(inc.timestamp).toLocaleTimeString()}
                        </span>
                      </div>
                      <div className="text-xs font-mono text-zinc-200 space-y-1">
                        <p>1/2: {inc.diagnosticLine1}</p>
                        <p className="text-[#F59E0B]">2/2: {inc.diagnosticLine2}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* SUB-TAB 3: LIVE VOICE CO-HOST */}
      {subTab === 'voice' && <VoiceLounge />}
    </div>
  );
};
