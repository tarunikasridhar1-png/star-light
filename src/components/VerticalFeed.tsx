import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronDown,
  ChevronUp,
  Film,
  Globe,
  Heart,
  MessageSquare,
  Music2,
  Pause,
  Play,
  Send,
  Share2,
  Sparkles,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { VideoComment, VideoPost } from '../types';
import { formatCompactCount } from '../lib/starterCatalog';

interface VerticalFeedProps {
  videos: VideoPost[];
  loading: boolean;
  likedIds: Set<string>;
  onToggleLike: (video: VideoPost) => void;
  onOpenAnalyze: (video: VideoPost, tab: 'analysis' | 'search') => void;
  onLoadComments: (videoId: string) => Promise<VideoComment[]>;
  onAddComment: (video: VideoPost, text: string) => Promise<VideoComment | null>;
  onNavigateStudio: () => void;
}

export const VerticalFeed: React.FC<VerticalFeedProps> = ({
  videos,
  loading,
  likedIds,
  onToggleLike,
  onOpenAnalyze,
  onLoadComments,
  onAddComment,
  onNavigateStudio,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const videoRefs = useRef<Map<string, HTMLVideoElement>>(new Map());
  const [activeIndex, setActiveIndex] = useState(0);
  const [muted, setMuted] = useState(true);
  const [pausedMap, setPausedMap] = useState<Record<string, boolean>>({});
  const [progressMap, setProgressMap] = useState<Record<string, number>>({});
  const [commentDrawerVideo, setCommentDrawerVideo] = useState<VideoPost | null>(null);
  const [comments, setComments] = useState<VideoComment[]>([]);
  const [commentText, setCommentText] = useState('');
  const [loadingComments, setLoadingComments] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  const orderedVideos = React.useMemo(() => {
    const vertical = videos.filter((v) => v.format === 'vertical');
    const rest = videos.filter((v) => v.format !== 'vertical');
    return [...vertical, ...rest];
  }, [videos]);

  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting && entry.intersectionRatio >= 0.65) {
            const idxStr = entry.target.getAttribute('data-index');
            if (idxStr !== null) {
              setActiveIndex(Number(idxStr));
            }
          }
        }
      },
      { root, threshold: [0.65] }
    );

    const slides = root.querySelectorAll('[data-slide="true"]');
    slides.forEach((s) => observer.observe(s));
    return () => observer.disconnect();
  }, [orderedVideos.length]);

  useEffect(() => {
    orderedVideos.forEach((v, idx) => {
      const el = videoRefs.current.get(v.id);
      if (!el) return;
      if (idx === activeIndex && !pausedMap[v.id]) {
        el.play().catch(() => {});
      } else {
        el.pause();
      }
    });
  }, [activeIndex, orderedVideos, pausedMap]);

  function scrollToIndex(idx: number) {
    const clamped = Math.max(0, Math.min(orderedVideos.length - 1, idx));
    const root = containerRef.current;
    if (!root) return;
    const target = root.querySelector(`[data-index="${clamped}"]`);
    target?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  useEffect(() => {
    function onKeyDown(e: KeyboardEvent) {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowDown') {
        e.preventDefault();
        scrollToIndex(activeIndex + 1);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        scrollToIndex(activeIndex - 1);
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeIndex, orderedVideos.length]);

  function togglePlay(videoId: string) {
    const el = videoRefs.current.get(videoId);
    if (!el) return;
    if (el.paused) {
      setPausedMap((prev) => ({ ...prev, [videoId]: false }));
      el.play().catch(() => {});
    } else {
      setPausedMap((prev) => ({ ...prev, [videoId]: true }));
      el.pause();
    }
  }

  async function openComments(video: VideoPost) {
    setCommentDrawerVideo(video);
    setLoadingComments(true);
    try {
      const loaded = await onLoadComments(video.id);
      setComments(loaded);
    } finally {
      setLoadingComments(false);
    }
  }

  async function submitComment(e: React.FormEvent) {
    e.preventDefault();
    if (!commentDrawerVideo || !commentText.trim()) return;
    const created = await onAddComment(commentDrawerVideo, commentText.trim());
    if (created) {
      setComments((prev) => [created, ...prev]);
      setCommentText('');
    }
  }

  function handleShare(video: VideoPost) {
    const shareUrl = `${window.location.origin}/?v=${video.id}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    setCopiedId(video.id);
    setTimeout(() => setCopiedId((curr) => (curr === video.id ? null : curr)), 1800);
  }

  if (loading) {
    return (
      <div className="h-[calc(100dvh-4rem)] w-full bg-[#08090C] flex items-center justify-center p-6">
        <p className="text-sm text-zinc-400">Loading Star Light feed...</p>
      </div>
    );
  }

  if (orderedVideos.length === 0) {
    return (
      <div className="h-[calc(100dvh-4rem)] w-full bg-[#08090C] flex items-center justify-center p-6">
        <div className="max-w-md w-full bg-[#111318] border border-white/10 rounded-2xl p-8 text-center space-y-5">
          <div className="w-12 h-12 rounded-2xl bg-[#181B22] border border-white/10 flex items-center justify-center mx-auto text-[#F59E0B]">
            <Film className="w-6 h-6" />
          </div>
          <div className="space-y-2">
            <h1 className="text-xl font-semibold text-white">No shorts or videos yet</h1>
            <p className="text-sm text-zinc-400 leading-relaxed">
              The feed is ready for original clips. Record a short with your camera, upload a video, or animate a photo into a reel in Creator Studio.
            </p>
          </div>
          <button
            type="button"
            onClick={onNavigateStudio}
            className="w-full min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold transition-colors"
          >
            Create a Short or Video
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="relative h-[calc(100dvh-4rem)] w-full bg-[#08090C] overflow-hidden">
      <div
        ref={containerRef}
        className="h-full w-full overflow-y-scroll snap-y snap-mandatory no-scrollbar"
      >
        {orderedVideos.map((video, idx) => {
          const isLiked = likedIds.has(video.id);
          const isPaused = Boolean(pausedMap[video.id]);
          const progress = progressMap[video.id] || 0;

          return (
            <section
              key={video.id}
              data-slide="true"
              data-index={idx}
              className="h-[calc(100dvh-4rem)] w-full snap-start snap-always flex items-center justify-center relative px-0 md:px-6 py-0 md:py-4"
            >
              <div className="relative h-full w-full md:w-auto md:aspect-[9/16] max-h-[860px] bg-black md:rounded-2xl overflow-hidden border-0 md:border md:border-white/10 shadow-2xl">
                <video
                  ref={(el) => {
                    if (el) videoRefs.current.set(video.id, el);
                    else videoRefs.current.delete(video.id);
                  }}
                  src={video.videoUrl}
                  poster={video.posterUrl}
                  loop
                  playsInline
                  muted={muted}
                  onClick={() => togglePlay(video.id)}
                  onTimeUpdate={(e) => {
                    const vid = e.currentTarget;
                    if (vid.duration > 0) {
                      setProgressMap((prev) => ({
                        ...prev,
                        [video.id]: (vid.currentTime / vid.duration) * 100,
                      }));
                    }
                  }}
                  className="h-full w-full object-cover cursor-pointer"
                />

                {/* Top gradient & sound button */}
                <div className="absolute top-0 inset-x-0 p-4 bg-gradient-to-b from-black/70 via-black/25 to-transparent flex items-center justify-between pointer-events-none">
                  <span className="text-xs font-medium text-white/90 tracking-wide">
                    {video.category} · {video.aspectRatio}
                    {(video.aiAssisted || video.sourceType === 'gemini-omni') && ' · AI-Assisted'}
                  </span>
                  <button
                    type="button"
                    onClick={() => setMuted((m) => !m)}
                    aria-label={muted ? 'Unmute video' : 'Mute video'}
                    className="pointer-events-auto min-h-[40px] min-w-[40px] rounded-full bg-black/50 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/70 transition-colors"
                  >
                    {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
                  </button>
                </div>

                {/* Center Pause Indicator */}
                {isPaused && (
                  <button
                    type="button"
                    onClick={() => togglePlay(video.id)}
                    aria-label="Play video"
                    className="absolute inset-0 flex items-center justify-center bg-black/20"
                  >
                    <span className="w-16 h-16 rounded-full bg-black/60 backdrop-blur-md border border-white/20 flex items-center justify-center text-white">
                      <Play className="w-7 h-7 fill-white ml-0.5" />
                    </span>
                  </button>
                )}

                {/* Bottom Contrast Scrim & Metadata */}
                <div className="absolute bottom-0 inset-x-0 p-4 pr-20 bg-gradient-to-t from-black/90 via-black/50 to-transparent space-y-2 pointer-events-none">
                  <div className="flex items-center gap-2 text-xs text-zinc-200">
                    <span className="font-semibold text-white">@{video.authorHandle}</span>
                    <span aria-hidden="true">·</span>
                    <span>{video.authorName}</span>
                    {(video.aiAssisted || video.sourceType === 'gemini-omni') && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="text-[#F59E0B] font-medium">AI-Assisted</span>
                      </>
                    )}
                  </div>
                  <h2 className="text-base font-semibold text-white leading-snug">
                    {video.title}
                  </h2>
                  {video.description && (
                    <p className="text-xs text-zinc-300 line-clamp-2">{video.description}</p>
                  )}
                  <div className="flex items-center gap-1.5 text-xs text-zinc-300 pt-0.5">
                    <Music2 className="w-3.5 h-3.5 text-[#F59E0B] shrink-0" />
                    <span className="truncate">{video.audioTrackTitle || 'Original Sound'}</span>
                  </div>
                </div>

                {/* Right Vertical Action Rail */}
                <div className="absolute right-3 bottom-5 flex flex-col items-center gap-4">
                  <button
                    type="button"
                    onClick={() => togglePlay(video.id)}
                    aria-label={isPaused ? 'Play' : 'Pause'}
                    className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:bg-black/75 transition-colors"
                  >
                    {isPaused ? <Play className="w-5 h-5" /> : <Pause className="w-5 h-5" />}
                  </button>

                  <button
                    type="button"
                    onClick={() => onToggleLike(video)}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span
                      className={`min-h-[44px] min-w-[44px] rounded-full backdrop-blur-md border flex items-center justify-center transition-colors ${
                        isLiked
                          ? 'bg-[#F59E0B] border-[#F59E0B] text-black'
                          : 'bg-black/55 border-white/15 text-white group-hover:bg-black/75'
                      }`}
                    >
                      <Heart className={`w-5 h-5 ${isLiked ? 'fill-black' : ''}`} />
                    </span>
                    <span className="text-[11px] font-mono text-white tabular-nums">
                      {formatCompactCount(video.likesCount)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => void openComments(video)}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white group-hover:bg-black/75 transition-colors">
                      <MessageSquare className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] font-mono text-white tabular-nums">
                      {formatCompactCount(video.commentsCount)}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenAnalyze(video, 'analysis')}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 backdrop-blur-md border border-[#F59E0B]/40 flex items-center justify-center text-[#F59E0B] group-hover:bg-[#F59E0B] group-hover:text-black transition-colors">
                      <Sparkles className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] text-zinc-200">Analyze</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenAnalyze(video, 'search')}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white group-hover:bg-black/75 transition-colors">
                      <Globe className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] text-zinc-200">Context</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleShare(video)}
                    className="flex flex-col items-center gap-1 group"
                  >
                    <span className="min-h-[44px] min-w-[44px] rounded-full bg-black/55 backdrop-blur-md border border-white/15 flex items-center justify-center text-white group-hover:bg-black/75 transition-colors">
                      <Share2 className="w-5 h-5" />
                    </span>
                    <span className="text-[11px] text-zinc-200">
                      {copiedId === video.id ? 'Copied' : 'Share'}
                    </span>
                  </button>
                </div>

                {/* Progress Bar */}
                <div className="absolute bottom-0 inset-x-0 h-1 bg-white/15">
                  <div
                    className="h-full bg-[#F59E0B] transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
              </div>
            </section>
          );
        })}
      </div>

      {/* Desktop Up/Down Stepper */}
      <div className="hidden md:flex flex-col gap-2 fixed right-6 top-1/2 -translate-y-1/2 z-20">
        <button
          type="button"
          onClick={() => scrollToIndex(activeIndex - 1)}
          disabled={activeIndex === 0}
          aria-label="Previous video"
          className="min-h-[44px] min-w-[44px] rounded-full bg-[#111318] border border-white/10 flex items-center justify-center text-white hover:border-[#F59E0B] disabled:opacity-30 transition-colors"
        >
          <ChevronUp className="w-5 h-5" />
        </button>
        <div className="text-center font-mono text-xs text-zinc-400 tabular-nums py-1">
          {activeIndex + 1}/{orderedVideos.length}
        </div>
        <button
          type="button"
          onClick={() => scrollToIndex(activeIndex + 1)}
          disabled={activeIndex >= orderedVideos.length - 1}
          aria-label="Next video"
          className="min-h-[44px] min-w-[44px] rounded-full bg-[#111318] border border-white/10 flex items-center justify-center text-white hover:border-[#F59E0B] disabled:opacity-30 transition-colors"
        >
          <ChevronDown className="w-5 h-5" />
        </button>
      </div>

      {/* Comments Drawer */}
      {commentDrawerVideo && (
        <div className="fixed inset-0 z-50 bg-black/70 backdrop-blur-sm flex justify-end">
          <div className="w-full max-w-md h-full bg-[#111318] border-l border-white/10 flex flex-col">
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <div>
                <h3 className="text-sm font-semibold text-white">Comments</h3>
                <p className="text-xs text-zinc-400 truncate max-w-[280px]">
                  {commentDrawerVideo.title}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCommentDrawerVideo(null)}
                aria-label="Close comments"
                className="min-h-[40px] min-w-[40px] rounded-lg flex items-center justify-center text-zinc-400 hover:text-white hover:bg-white/5"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-3">
              {loadingComments ? (
                <p className="text-xs text-zinc-400">Loading comments...</p>
              ) : comments.length === 0 ? (
                <p className="text-xs text-zinc-400">No comments yet. Start the conversation below.</p>
              ) : (
                comments.map((c) => (
                  <div key={c.id} className="p-3 rounded-xl bg-[#181B22] border border-white/6 space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="font-medium text-white">{c.authorName}</span>
                      <span className="text-zinc-500 font-mono">
                        {new Date(c.createdAtMs).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                      </span>
                    </div>
                    <p className="text-sm text-zinc-200">{c.text}</p>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={submitComment} className="p-4 border-t border-white/10 flex gap-2">
              <input
                type="text"
                value={commentText}
                onChange={(e) => setCommentText(e.target.value)}
                placeholder="Add a comment..."
                maxLength={500}
                className="flex-1 min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
              />
              <button
                type="submit"
                className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-1.5"
              >
                <Send className="w-3.5 h-3.5" />
                <span>Post</span>
              </button>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
