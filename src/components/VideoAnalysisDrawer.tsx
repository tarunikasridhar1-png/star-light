import React, { useEffect, useState } from 'react';
import { ExternalLink, Globe, Play, Send, Video, X } from 'lucide-react';
import { SearchSource, VideoAnalysis, VideoPost } from '../types';

interface VideoAnalysisDrawerProps {
  video: VideoPost | null;
  initialTab?: 'analysis' | 'search';
  onClose: () => void;
  onSeekTimestamp?: (seconds: number) => void;
}

function parseTimestampSeconds(ts: string): number {
  const parts = ts.split(':').map((p) => parseInt(p.replace(/[^0-9]/g, ''), 10));
  if (parts.length === 2 && !Number.isNaN(parts[0]) && !Number.isNaN(parts[1])) {
    return parts[0] * 60 + parts[1];
  }
  if (parts.length === 1 && !Number.isNaN(parts[0])) {
    return parts[0];
  }
  return 0;
}

export const VideoAnalysisDrawer: React.FC<VideoAnalysisDrawerProps> = ({
  video,
  initialTab = 'analysis',
  onClose,
  onSeekTimestamp,
}) => {
  const [activeTab, setActiveTab] = useState<'analysis' | 'search'>(initialTab);
  const [analysis, setAnalysis] = useState<VideoAnalysis | null>(null);
  const [analyzing, setAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState<string | null>(null);
  const [customQuestion, setCustomQuestion] = useState('');

  const [searchQuery, setSearchQuery] = useState('');
  const [searchAnswer, setSearchAnswer] = useState<string | null>(null);
  const [searchSources, setSearchSources] = useState<SearchSource[]>([]);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState<string | null>(null);

  useEffect(() => {
    setActiveTab(initialTab);
    setAnalysis(null);
    setAnalysisError(null);
    setSearchAnswer(null);
    setSearchSources([]);
    setSearchError(null);
    if (video) {
      setSearchQuery(`${video.title} ${video.category}`);
      if (initialTab === 'analysis') {
        void runVideoAnalysis(video.videoUrl);
      } else {
        void runWebSearch(`${video.title} ${video.category}`);
      }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [video?.id, initialTab]);

  if (!video) return null;

  async function runVideoAnalysis(videoUrl: string, question?: string) {
    setAnalyzing(true);
    setAnalysisError(null);
    try {
      const res = await fetch('/api/gemini/analyze-video', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ videoUrl, question }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Analysis failed.');
      }
      setAnalysis(data.analysis as VideoAnalysis);
    } catch (err) {
      setAnalysisError(err instanceof Error ? err.message : 'Unable to analyze video.');
    } finally {
      setAnalyzing(false);
    }
  }

  async function runWebSearch(query: string) {
    if (!query.trim()) return;
    setSearching(true);
    setSearchError(null);
    try {
      const res = await fetch('/api/gemini/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Search failed.');
      }
      setSearchAnswer(data.answer || '');
      setSearchSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Unable to search web context.');
    } finally {
      setSearching(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
      <div className="w-full max-w-lg h-full bg-[#111318] border-l border-white/10 flex flex-col">
        <div className="p-5 border-b border-white/10 flex items-start justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-[#F59E0B] font-medium">Star Light Intelligence</p>
            <h3 className="text-base font-semibold text-white truncate mt-0.5">{video.title}</h3>
            <p className="text-xs text-zinc-400 mt-0.5">@{video.authorHandle}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close intelligence drawer"
            className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-lg text-zinc-400 hover:text-white hover:bg-white/5 transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <div className="px-5 pt-3 pb-2 border-b border-white/8 flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setActiveTab('analysis');
              if (!analysis && !analyzing) void runVideoAnalysis(video.videoUrl);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'analysis' ? 'bg-[#F59E0B] text-black' : 'bg-white/5 text-zinc-300 hover:text-white'
            }`}
          >
            <Video className="w-3.5 h-3.5" />
            <span>Video Breakdown</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveTab('search');
              if (!searchAnswer && !searching) void runWebSearch(searchQuery);
            }}
            className={`px-3 py-1.5 text-xs font-medium rounded-lg flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
              activeTab === 'search' ? 'bg-[#F59E0B] text-black' : 'bg-white/5 text-zinc-300 hover:text-white'
            }`}
          >
            <Globe className="w-3.5 h-3.5" />
            <span>Web Context</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {activeTab === 'analysis' ? (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runVideoAnalysis(video.videoUrl, customQuestion);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={customQuestion}
                  onChange={(e) => setCustomQuestion(e.target.value)}
                  placeholder="Ask Gemini Neon about scenes, pacing, or details..."
                  className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
                />
                <button
                  type="submit"
                  disabled={analyzing}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Ask</span>
                </button>
              </form>

              {analyzing && (
                <div className="p-4 rounded-xl bg-[#181B22] border border-white/8 text-sm text-zinc-300">
                  Analyzing video frames and audio with Gemini Neon...
                </div>
              )}

              {analysisError && (
                <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 leading-relaxed">
                  {analysisError}
                </div>
              )}

              {analysis && !analyzing && (
                <div className="space-y-5">
                  <section className="space-y-1.5">
                    <h4 className="text-xs font-semibold text-zinc-400">Summary</h4>
                    <p className="text-sm text-zinc-100 leading-relaxed">{analysis.summary}</p>
                  </section>

                  <section className="grid grid-cols-2 gap-3">
                    <div className="p-3.5 rounded-xl bg-[#181B22] border border-white/8 space-y-1">
                      <p className="text-xs text-zinc-400">Visual Style</p>
                      <p className="text-xs text-zinc-200 leading-relaxed">{analysis.visualStyle}</p>
                    </div>
                    <div className="p-3.5 rounded-xl bg-[#181B22] border border-white/8 space-y-1">
                      <p className="text-xs text-zinc-400">Mood & Tone</p>
                      <p className="text-xs text-zinc-200 leading-relaxed">{analysis.mood}</p>
                    </div>
                  </section>

                  {analysis.chapters?.length > 0 && (
                    <section className="space-y-2">
                      <h4 className="text-xs font-semibold text-zinc-400">Key Moments</h4>
                      <div className="divide-y divide-white/8 border border-white/8 rounded-xl overflow-hidden">
                        {analysis.chapters.map((ch, idx) => (
                          <button
                            key={`${ch.timestamp}-${idx}`}
                            type="button"
                            onClick={() => onSeekTimestamp?.(parseTimestampSeconds(ch.timestamp))}
                            className="w-full text-left p-3 hover:bg-white/5 transition-colors flex items-start gap-3"
                          >
                            <span className="font-mono text-xs text-[#F59E0B] shrink-0 mt-0.5 flex items-center gap-1">
                              <Play className="w-3 h-3" />
                              {ch.timestamp}
                            </span>
                            <div className="min-w-0">
                              <p className="text-xs font-medium text-white">{ch.title}</p>
                              <p className="text-xs text-zinc-400 mt-0.5">{ch.detail}</p>
                            </div>
                          </button>
                        ))}
                      </div>
                    </section>
                  )}

                  {analysis.hooks?.length > 0 && (
                    <section className="space-y-1.5">
                      <h4 className="text-xs font-semibold text-zinc-400">Attention Hooks</h4>
                      <ul className="space-y-1.5 text-xs text-zinc-300">
                        {analysis.hooks.map((hook, i) => (
                          <li key={i} className="p-2.5 rounded-lg bg-[#181B22] border border-white/6">
                            {hook}
                          </li>
                        ))}
                      </ul>
                    </section>
                  )}

                  {analysis.topics?.length > 0 && (
                    <section className="space-y-1">
                      <h4 className="text-xs font-semibold text-zinc-400">Detected Topics</h4>
                      <p className="text-xs text-zinc-300">{analysis.topics.join(' · ')}</p>
                    </section>
                  )}

                  {analysis.creatorTip && (
                    <section className="p-3.5 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/25 space-y-1">
                      <h4 className="text-xs font-semibold text-[#F59E0B]">Creator Retention Tip</h4>
                      <p className="text-xs text-zinc-200 leading-relaxed">{analysis.creatorTip}</p>
                    </section>
                  )}
                </div>
              )}
            </>
          ) : (
            <>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  void runWebSearch(searchQuery);
                }}
                className="flex gap-2"
              >
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Verify facts or explore live web trends..."
                  className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
                />
                <button
                  type="submit"
                  disabled={searching}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold transition-colors disabled:opacity-50"
                >
                  Search
                </button>
              </form>

              {searching && (
                <div className="p-4 rounded-xl bg-[#181B22] border border-white/8 text-sm text-zinc-300">
                  Searching live Google results with Gemini Helium...
                </div>
              )}

              {searchError && (
                <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                  {searchError}
                </div>
              )}

              {searchAnswer && !searching && (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#181B22] border border-white/8 text-sm text-zinc-100 leading-relaxed whitespace-pre-wrap">
                    {searchAnswer}
                  </div>
                  {searchSources.length > 0 && (
                    <div className="space-y-2">
                      <h4 className="text-xs font-semibold text-zinc-400">Grounded Sources</h4>
                      <div className="space-y-1.5">
                        {searchSources.map((src, idx) => (
                          <a
                            key={`${src.url}-${idx}`}
                            href={src.url}
                            target="_blank"
                            rel="noreferrer"
                            className="flex items-center justify-between gap-2 p-2.5 rounded-lg bg-[#08090C] border border-white/8 hover:border-[#F59E0B]/50 text-xs text-zinc-300 hover:text-white transition-colors"
                          >
                            <span className="truncate">{src.title || src.url}</span>
                            <ExternalLink className="w-3.5 h-3.5 shrink-0 text-zinc-400" />
                          </a>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </>
          )}
        </div>
      </div>
    </div>
  );
};
