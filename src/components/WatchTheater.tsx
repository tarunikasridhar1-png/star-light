import React, { useEffect, useRef, useState } from 'react';
import {
  ArrowLeft,
  ExternalLink,
  Film,
  Globe,
  Heart,
  Play,
  Search,
  Send,
  Sparkles,
} from 'lucide-react';
import { SearchSource, VideoComment, VideoPost } from '../types';
import { formatCompactCount, formatDuration } from '../lib/starterCatalog';

interface WatchTheaterProps {
  videos: VideoPost[];
  loading: boolean;
  likedIds: Set<string>;
  onToggleLike: (video: VideoPost) => void;
  onOpenAnalyze: (video: VideoPost, tab: 'analysis' | 'search', seekFn?: (sec: number) => void) => void;
  onLoadComments: (videoId: string) => Promise<VideoComment[]>;
  onAddComment: (video: VideoPost, text: string) => Promise<VideoComment | null>;
  onNavigateStudio: () => void;
}

const CATEGORIES = ['All', 'Cinema', 'Documentary', 'Music', 'Motion', 'Craft', 'Adventure'];

export const WatchTheater: React.FC<WatchTheaterProps> = ({
  videos,
  loading,
  likedIds,
  onToggleLike,
  onOpenAnalyze,
  onLoadComments,
  onAddComment,
  onNavigateStudio,
}) => {
  const [selectedCategory, setSelectedCategory] = useState('All');
  const [searchTerm, setSearchTerm] = useState('');
  const [activeVideo, setActiveVideo] = useState<VideoPost | null>(null);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);

  const [webSearchAnswer, setWebSearchAnswer] = useState<string | null>(null);
  const [webSearchSources, setWebSearchSources] = useState<SearchSource[]>([]);
  const [webSearching, setWebSearching] = useState(false);
  const [webSearchError, setWebSearchError] = useState<string | null>(null);

  const playerRef = useRef<HTMLVideoElement>(null);

  const filteredVideos = React.useMemo(() => {
    const q = searchTerm.trim().toLowerCase();
    return videos.filter((v) => {
      const catOk = selectedCategory === 'All' || v.category.toLowerCase() === selectedCategory.toLowerCase();
      const qOk =
        !q ||
        v.title.toLowerCase().includes(q) ||
        v.authorName.toLowerCase().includes(q) ||
        v.category.toLowerCase().includes(q);
      return catOk && qOk;
    });
  }, [videos, selectedCategory, searchTerm]);

  useEffect(() => {
    if (!activeVideo) return;
    setLoadingComments(true);
    onLoadComments(activeVideo.id)
      .then((list) => setComments(list))
      .finally(() => setLoadingComments(false));
  }, [activeVideo, onLoadComments]);

  async function handleWebSearch(e: React.FormEvent) {
    e.preventDefault();
    if (!searchTerm.trim()) return;
    setWebSearching(true);
    setWebSearchError(null);
    try {
      const res = await fetch('/api/gemini/search-grounding', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: searchTerm.trim() }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Search failed.');
      }
      setWebSearchAnswer(data.answer || '');
      setWebSearchSources(Array.isArray(data.sources) ? data.sources : []);
    } catch (err) {
      setWebSearchError(err instanceof Error ? err.message : 'Unable to search Google right now.');
    } finally {
      setWebSearching(false);
    }
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeVideo || !commentText.trim()) return;
    const created = await onAddComment(activeVideo, commentText.trim());
    if (created) {
      setComments((prev) => [created, ...prev]);
      setCommentText('');
    }
  }

  function seekTo(seconds: number) {
    if (playerRef.current) {
      playerRef.current.currentTime = seconds;
      playerRef.current.play().catch(() => {});
    }
  }

  if (activeVideo) {
    const isLiked = likedIds.has(activeVideo.id);
    const upNext = videos.filter((v) => v.id !== activeVideo.id);

    return (
      <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-6 space-y-6">
        <button
          type="button"
          onClick={() => setActiveVideo(null)}
          className="min-h-[40px] inline-flex items-center gap-2 text-sm text-zinc-300 hover:text-white transition-colors"
        >
          <ArrowLeft className="w-4 h-4" />
          <span>Back to Watch Catalog</span>
        </button>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-8 space-y-4">
            <div className="w-full aspect-video bg-black rounded-2xl overflow-hidden border border-white/10">
              <video
                ref={playerRef}
                key={activeVideo.id}
                src={activeVideo.videoUrl}
                poster={activeVideo.posterUrl}
                controls
                autoPlay
                playsInline
                className="w-full h-full object-contain bg-black"
              />
            </div>

            <div className="space-y-3 pt-1">
              <h1 className="text-2xl font-semibold text-white tracking-tight">
                {activeVideo.title}
              </h1>

              <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-white/10">
                <div className="flex flex-wrap items-center gap-2 text-xs text-zinc-400">
                  <span className="text-sm font-medium text-white">{activeVideo.authorName}</span>
                  <span aria-hidden="true">·</span>
                  <span>@{activeVideo.authorHandle}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatCompactCount(activeVideo.viewsCount)} views</span>
                  <span aria-hidden="true">·</span>
                  <span>{activeVideo.category}</span>
                  {(activeVideo.aiAssisted || activeVideo.sourceType === 'gemini-omni') && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#F59E0B] font-medium">AI-Assisted</span>
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => onToggleLike(activeVideo)}
                    className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-2 border transition-colors whitespace-nowrap shrink-0 ${
                      isLiked
                        ? 'bg-[#F59E0B] text-black border-[#F59E0B]'
                        : 'bg-[#111318] text-white border-white/10 hover:border-white/25'
                    }`}
                  >
                    <Heart className={`w-4 h-4 ${isLiked ? 'fill-black' : ''}`} />
                    <span className="font-mono tabular-nums">{formatCompactCount(activeVideo.likesCount)}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenAnalyze(activeVideo, 'analysis', seekTo)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Sparkles className="w-4 h-4" />
                    <span>Analyze Video</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenAnalyze(activeVideo, 'search', seekTo)}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-[#111318] hover:bg-white/10 text-white border border-white/10 text-xs font-medium flex items-center gap-2 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Globe className="w-4 h-4" />
                    <span>Web Context</span>
                  </button>
                </div>
              </div>

              {activeVideo.description && (
                <p className="text-sm text-zinc-300 leading-relaxed">{activeVideo.description}</p>
              )}
            </div>

            {/* Comments */}
            <div className="pt-4 space-y-4">
              <h2 className="text-base font-semibold text-white">
                Discussion <span className="text-zinc-400 font-mono text-sm ml-1">({comments.length})</span>
              </h2>
              <form onSubmit={submitComment} className="flex gap-2">
                <input
                  type="text"
                  value={commentText}
                  onChange={(e) => setCommentText(e.target.value)}
                  placeholder="Share a thought on this film..."
                  maxLength={500}
                  className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#111318] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
                />
                <button
                  type="submit"
                  className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-1.5"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Comment</span>
                </button>
              </form>

              {loadingComments ? (
                <p className="text-xs text-zinc-400">Loading comments...</p>
              ) : (
                <div className="space-y-3">
                  {comments.map((c) => (
                    <div key={c.id} className="p-3.5 rounded-xl bg-[#111318] border border-white/8 space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-white">{c.authorName}</span>
                        <span className="text-zinc-500 font-mono">
                          {new Date(c.createdAtMs).toLocaleDateString()}
                        </span>
                      </div>
                      <p className="text-sm text-zinc-200">{c.text}</p>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* Up Next Rail */}
          <aside className="lg:col-span-4 space-y-3">
            <h2 className="text-sm font-semibold text-zinc-300">Up Next</h2>
            {upNext.length === 0 ? (
              <p className="text-xs text-zinc-500">No additional videos queued yet.</p>
            ) : (
              <div className="space-y-3">
                {upNext.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => setActiveVideo(item)}
                    className="w-full text-left flex gap-3 p-2 rounded-xl hover:bg-white/5 transition-colors group"
                  >
                    <div className="w-36 aspect-video rounded-lg overflow-hidden bg-[#181B22] relative shrink-0 border border-white/8">
                      <img
                        src={item.posterUrl}
                        alt={item.title}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                      <span className="absolute bottom-1 right-1 px-1.5 py-0.5 rounded bg-black/80 text-[10px] font-mono text-white tabular-nums">
                        {formatDuration(item.durationSec)}
                      </span>
                    </div>
                    <div className="min-w-0 space-y-1">
                      <p className="text-sm font-medium text-white line-clamp-2 group-hover:text-[#F59E0B] transition-colors">
                        {item.title}
                      </p>
                      <p className="text-xs text-zinc-400 truncate">
                        {item.authorName} · {formatCompactCount(item.viewsCount)} views
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-8">
      {/* Search + Category Toolbar */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-1 lg:pb-0">
          {CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              onClick={() => setSelectedCategory(cat)}
              className={`min-h-[40px] px-4 py-2 rounded-xl text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                selectedCategory === cat
                  ? 'bg-white text-black'
                  : 'bg-[#111318] text-zinc-300 border border-white/8 hover:text-white'
              }`}
            >
              {cat}
            </button>
          ))}
        </div>

        <form onSubmit={handleWebSearch} className="flex items-center gap-2 w-full lg:w-auto lg:min-w-[420px]">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-zinc-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Filter videos or search live Google trends..."
              className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-xl bg-[#111318] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
            />
          </div>
          <button
            type="submit"
            disabled={webSearching || !searchTerm.trim()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-1.5 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Globe className="w-3.5 h-3.5" />
            <span>{webSearching ? 'Searching...' : 'Web Search'}</span>
          </button>
        </form>
      </div>

      {/* Live Google Search Grounding Result Panel */}
      {(webSearchAnswer || webSearchError) && (
        <div className="p-5 rounded-2xl bg-[#111318] border border-white/10 space-y-3">
          <div className="flex items-center justify-between">
            <p className="text-xs font-semibold text-[#F59E0B]">Live Web Search Result · Gemini Helium</p>
            <button
              type="button"
              onClick={() => {
                setWebSearchAnswer(null);
                setWebSearchSources([]);
                setWebSearchError(null);
              }}
              className="text-xs text-zinc-400 hover:text-white"
            >
              Dismiss
            </button>
          </div>
          {webSearchError ? (
            <p className="text-xs text-red-300">{webSearchError}</p>
          ) : (
            <>
              <p className="text-sm text-zinc-200 leading-relaxed whitespace-pre-wrap">{webSearchAnswer}</p>
              {webSearchSources.length > 0 && (
                <div className="flex flex-wrap gap-3 pt-1">
                  {webSearchSources.map((s, idx) => (
                    <a
                      key={idx}
                      href={s.url}
                      target="_blank"
                      rel="noreferrer"
                      className="inline-flex items-center gap-1.5 text-xs text-[#F59E0B] hover:underline"
                    >
                      <span>{s.title || new URL(s.url).hostname}</span>
                      <ExternalLink className="w-3 h-3" />
                    </a>
                  ))}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Video Grid */}
      {loading ? (
        <div className="p-12 rounded-2xl bg-[#111318] border border-white/8 text-center">
          <p className="text-sm text-zinc-400">Loading videos...</p>
        </div>
      ) : videos.length === 0 ? (
        <div className="p-12 rounded-2xl bg-[#111318] border border-white/8 text-center space-y-4">
          <Film className="w-8 h-8 text-[#F59E0B] mx-auto" />
          <div className="space-y-1.5">
            <p className="text-lg font-semibold text-white">No videos have been published yet</p>
            <p className="text-sm text-zinc-400 max-w-md mx-auto">
              Record a clip, upload your own video, or animate a photo in Creator Studio to populate Star Light.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateStudio}
            className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold transition-colors"
          >
            Open Creator Studio
          </button>
        </div>
      ) : filteredVideos.length === 0 ? (
        <div className="p-12 rounded-2xl bg-[#111318] border border-white/8 text-center space-y-2">
          <p className="text-base font-medium text-white">No matching videos in the catalog</p>
          <p className="text-sm text-zinc-400">
            Try another category or click Web Search to explore live topics with Google Search.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {filteredVideos.map((video) => (
            <article key={video.id} className="group space-y-3">
              <button
                type="button"
                onClick={() => setActiveVideo(video)}
                className="w-full text-left block"
              >
                <div className="relative aspect-video rounded-2xl overflow-hidden bg-[#111318] border border-white/8">
                  <img
                    src={video.posterUrl}
                    alt={video.title}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover group-hover:scale-[1.03] transition-transform duration-200"
                  />
                  <div className="absolute inset-0 bg-gradient-to-t from-black/70 via-transparent to-transparent opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center">
                    <span className="w-12 h-12 rounded-full bg-[#F59E0B] text-black flex items-center justify-center shadow-lg">
                      <Play className="w-5 h-5 fill-black ml-0.5" />
                    </span>
                  </div>
                  <span className="absolute bottom-2.5 right-2.5 px-2 py-0.5 rounded bg-black/80 text-xs font-mono text-white tabular-nums">
                    {formatDuration(video.durationSec)}
                  </span>
                </div>
              </button>

              <div className="space-y-1 px-0.5">
                <div className="flex items-start justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => setActiveVideo(video)}
                    className="text-left text-base font-semibold text-white group-hover:text-[#F59E0B] transition-colors line-clamp-2"
                  >
                    {video.title}
                  </button>
                  <button
                    type="button"
                    onClick={() => onOpenAnalyze(video, 'analysis')}
                    title="Analyze video with Gemini Neon"
                    aria-label={`Analyze ${video.title}`}
                    className="min-h-[36px] min-w-[36px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-[#F59E0B] hover:bg-white/5 shrink-0 transition-colors"
                  >
                    <Sparkles className="w-4 h-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5 text-xs text-zinc-400">
                  <span>{video.authorName}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">{formatCompactCount(video.viewsCount)} views</span>
                  <span aria-hidden="true">·</span>
                  <span>{video.category}</span>
                  {(video.aiAssisted || video.sourceType === 'gemini-omni') && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="text-[#F59E0B]">AI-Assisted</span>
                    </>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}
    </div>
  );
};
