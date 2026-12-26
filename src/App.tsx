import { useCallback, useEffect, useState } from 'react';
import { onAuthStateChanged, User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  increment,
  limit,
  query,
  serverTimestamp,
  setDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from './lib/firebase';
import {
  buildTakeoverWaveDrill,
  evaluatePublishDraft,
  loadSentinelState,
  saveSentinelState,
} from './lib/sentinel';
import { AppSection, MusicTrack, QuarantinedDraft, SentinelIncident, VideoComment, VideoPost } from './types';
import { ErrorBoundary } from './components/ErrorBoundary';
import { AuthModal } from './components/AuthModal';
import { VerticalFeed } from './components/VerticalFeed';
import { WatchTheater } from './components/WatchTheater';
import { LiveStreamHub } from './components/LiveStreamHub';
import { PlayablesArcade } from './components/PlayablesArcade';
import { CreatorStudio } from './components/CreatorStudio';
import { SingguWorkspace } from './components/SingguWorkspace';
import { VideoAnalysisDrawer } from './components/VideoAnalysisDrawer';

function StarLightApp() {
  const [section, setSection] = useState<AppSection>('feed');
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);

  const [videos, setVideos] = useState<VideoPost[]>([]);
  const [loadingVideos, setLoadingVideos] = useState(true);
  const [musicTracks, setMusicTracks] = useState<MusicTrack[]>([]);
  const [likedIds, setLikedIds] = useState<Set<string>>(new Set());
  const [localComments, setLocalComments] = useState<Record<string, VideoComment[]>>({});
  const [studioDraftNote, setStudioDraftNote] = useState<string>('');

  const [sentinelState, setSentinelState] = useState<{
    incidents: SentinelIncident[];
    quarantine: QuarantinedDraft[];
  }>(() => loadSentinelState());
  const [recentPublishTimestamps, setRecentPublishTimestamps] = useState<number[]>([]);

  const [drawerState, setDrawerState] = useState<{
    video: VideoPost | null;
    tab: 'analysis' | 'search';
    seekFn?: (sec: number) => void;
  }>({ video: null, tab: 'analysis' });

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, (u) => {
      setUser(u);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    if (!authReady) return;

    async function loadFirestoreCatalog() {
      setLoadingVideos(true);
      try {
        const videoQuery = query(
          collection(db, 'videos'),
          where('visibility', '==', 'public'),
          limit(40)
        );
        const snap = await getDocs(videoQuery);
        const remoteVideos: VideoPost[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              authorId: data.authorId,
              authorName: data.authorName,
              authorHandle: data.authorHandle,
              title: data.title,
              description: data.description,
              format: data.format,
              aspectRatio: data.aspectRatio,
              category: data.category,
              videoUrl: data.videoUrl,
              posterUrl: data.posterUrl,
              audioTrackTitle: data.audioTrackTitle,
              durationSec: data.durationSec ?? 10,
              sourceType: data.sourceType ?? 'upload',
              visibility: data.visibility ?? 'public',
              likesCount: data.likesCount ?? 0,
              commentsCount: data.commentsCount ?? 0,
              viewsCount: data.viewsCount ?? 0,
              aiAnalysisSummary: data.aiAnalysisSummary,
              aiAssisted: Boolean(data.aiAssisted),
              createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
            } as VideoPost;
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);

        setVideos(remoteVideos);
      } catch {
        setVideos([]);
      } finally {
        setLoadingVideos(false);
      }

      try {
        const musicQuery = query(
          collection(db, 'musicTracks'),
          where('visibility', '==', 'public'),
          limit(24)
        );
        const musicSnap = await getDocs(musicQuery);
        const tracks = musicSnap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              authorId: data.authorId,
              authorName: data.authorName,
              title: data.title,
              prompt: data.prompt,
              model: data.model,
              mimeType: data.mimeType,
              audioUrl: data.audioUrl,
              lyrics: data.lyrics,
              interactionId: data.interactionId,
              visibility: data.visibility ?? 'public',
              createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
            } as MusicTrack;
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setMusicTracks(tracks);
      } catch {
        // Keep current music tracks if query unavailable
      }
    }

    void loadFirestoreCatalog();
  }, [authReady, user?.uid]);

  const handleToggleLike = useCallback(
    async (video: VideoPost) => {
      const wasLiked = likedIds.has(video.id);
      const nextSet = new Set(likedIds);
      if (wasLiked) nextSet.delete(video.id);
      else nextSet.add(video.id);
      setLikedIds(nextSet);

      setVideos((prev) =>
        prev.map((v) =>
          v.id === video.id
            ? { ...v, likesCount: Math.max(0, v.likesCount + (wasLiked ? -1 : 1)) }
            : v
        )
      );

      if (user) {
        const likeRef = doc(db, 'videos', video.id, 'likes', user.uid);
        const videoRef = doc(db, 'videos', video.id);
        const batch = writeBatch(db);
        if (wasLiked) {
          batch.delete(likeRef);
          batch.update(videoRef, { likesCount: increment(-1), updatedAt: serverTimestamp() });
        } else {
          batch.set(likeRef, { userId: user.uid, videoId: video.id, createdAt: serverTimestamp() });
          batch.update(videoRef, { likesCount: increment(1), updatedAt: serverTimestamp() });
        }
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `videos/${video.id}/likes/${user.uid}`);
        }
      }
    },
    [likedIds, user]
  );

  const handleLoadComments = useCallback(
    async (videoId: string): Promise<VideoComment[]> => {
      const local = localComments[videoId] || [];
      try {
        const q = query(
          collection(db, 'videos', videoId, 'comments'),
          where('videoId', '==', videoId),
          limit(50)
        );
        const snap = await getDocs(q);
        const remote: VideoComment[] = snap.docs
          .map((d) => {
            const data = d.data();
            return {
              id: d.id,
              videoId: data.videoId,
              authorId: data.authorId,
              authorName: data.authorName,
              text: data.text,
              createdAtMs: data.createdAt?.toMillis?.() ?? Date.now(),
            };
          })
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        return [...local, ...remote.filter((r) => !local.some((l) => l.id === r.id))];
      } catch {
        return local;
      }
    },
    [localComments]
  );

  const handleAddComment = useCallback(
    async (video: VideoPost, text: string): Promise<VideoComment | null> => {
      const commentId = `c_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const item: VideoComment = {
        id: commentId,
        videoId: video.id,
        authorId: user?.uid || 'guest',
        authorName: user?.displayName || 'Guest Viewer',
        text,
        createdAtMs: Date.now(),
      };

      setLocalComments((prev) => ({
        ...prev,
        [video.id]: [item, ...(prev[video.id] || [])],
      }));
      setVideos((prev) =>
        prev.map((v) => (v.id === video.id ? { ...v, commentsCount: v.commentsCount + 1 } : v))
      );

      if (user) {
        const batch = writeBatch(db);
        batch.set(doc(db, 'videos', video.id, 'comments', commentId), {
          id: commentId,
          videoId: video.id,
          authorId: user.uid,
          authorName: (user.displayName || 'Creator').slice(0, 80),
          text: text.slice(0, 500),
          createdAt: serverTimestamp(),
        });
        batch.update(doc(db, 'videos', video.id), {
          commentsCount: increment(1),
          updatedAt: serverTimestamp(),
        });
        try {
          await batch.commit();
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `videos/${video.id}/comments/${commentId}`);
        }
      }

      return item;
    },
    [user]
  );

  const recordSentinelUpdate = useCallback(
    (incident?: SentinelIncident, quarantineItem?: QuarantinedDraft) => {
      setSentinelState((prev) => {
        const nextIncidents = incident ? [incident, ...prev.incidents].slice(0, 30) : prev.incidents;
        const nextQuarantine = quarantineItem
          ? [quarantineItem, ...prev.quarantine].slice(0, 30)
          : prev.quarantine;
        saveSentinelState(nextIncidents, nextQuarantine);
        return { incidents: nextIncidents, quarantine: nextQuarantine };
      });
    },
    []
  );

  const handlePublishVideo = useCallback(
    async (
      draft: Omit<VideoPost, 'id' | 'likesCount' | 'commentsCount' | 'viewsCount' | 'createdAtMs'>
    ): Promise<{ blockedMessage?: string }> => {
      const decision = evaluatePublishDraft(draft, videos, recentPublishTimestamps);
      if (decision.incident || decision.quarantineItem) {
        recordSentinelUpdate(decision.incident, decision.quarantineItem);
      }

      if (!decision.allowed) {
        return { blockedMessage: decision.userMessage };
      }

      const now = Date.now();
      setRecentPublishTimestamps((prev) => [...prev.filter((t) => now - t < 60_000), now]);

      const videoId = `vid_${now}_${Math.random().toString(36).slice(2, 6)}`;
      const newPost: VideoPost = {
        ...draft,
        aiAssisted: decision.aiAssisted,
        id: videoId,
        likesCount: 0,
        commentsCount: 0,
        viewsCount: 1,
        createdAtMs: now,
      };
      setVideos((prev) => [newPost, ...prev]);

      if (user) {
        try {
          await setDoc(doc(db, 'videos', videoId), {
            id: videoId,
            authorId: user.uid,
            authorName: draft.authorName.slice(0, 80),
            authorHandle: draft.authorHandle.slice(0, 40),
            title: draft.title.slice(0, 140),
            description: (draft.description || '').slice(0, 1000),
            format: draft.format,
            aspectRatio: draft.aspectRatio,
            category: draft.category.slice(0, 40),
            videoUrl: draft.videoUrl.slice(0, 500),
            posterUrl: draft.posterUrl.slice(0, 500),
            audioTrackTitle: (draft.audioTrackTitle || 'Original Sound').slice(0, 120),
            durationSec: draft.durationSec,
            sourceType: draft.sourceType,
            aiAssisted: decision.aiAssisted,
            visibility: 'public',
            likesCount: 0,
            commentsCount: 0,
            viewsCount: 0,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `videos/${videoId}`);
        }
      }
      setSection(draft.format === 'vertical' ? 'feed' : 'watch');
      return {};
    },
    [user, videos, recentPublishTimestamps, recordSentinelUpdate]
  );

  const handleTriggerTakeoverDrill = useCallback(() => {
    const { quarantineItem, incident } = buildTakeoverWaveDrill(412);
    recordSentinelUpdate(incident, quarantineItem);
  }, [recordSentinelUpdate]);

  const handleTriggerEdgeCaseCheck = useCallback(() => {
    const now = Date.now();
    const incident: SentinelIncident = {
      id: `inc_edge_${now}`,
      timestamp: now,
      triggerType: 'edge-case-ai-assisted',
      action: 'labeled',
      title: 'Edge-Case Verified: Human Short with AI Denoiser',
      sourceDetail: '@human_filmmaker · Verified authorship + tool disclosure',
      diagnosticLine1: 'Detected AI-assisted audio cleanup inside a verified human-shot short.',
      diagnosticLine2: 'Cleared onto Main Feed with transparent AI-Assisted label; no blanket ban.',
      feedContaminationPercent: 0,
    };
    recordSentinelUpdate(incident);
  }, [recordSentinelUpdate]);

  const handleClearQuarantine = useCallback((id: string) => {
    setSentinelState((prev) => {
      const nextQuarantine = prev.quarantine.filter((q) => q.id !== id);
      saveSentinelState(prev.incidents, nextQuarantine);
      return { ...prev, quarantine: nextQuarantine };
    });
  }, []);

  const handleSaveMusicTrack = useCallback(
    async (draft: Omit<MusicTrack, 'id' | 'createdAtMs'>) => {
      const trackId = `trk_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const track: MusicTrack = { ...draft, id: trackId, createdAtMs: Date.now() };
      setMusicTracks((prev) => [track, ...prev]);

      if (user) {
        try {
          await setDoc(doc(db, 'musicTracks', trackId), {
            id: trackId,
            authorId: user.uid,
            authorName: draft.authorName.slice(0, 80),
            title: draft.title.slice(0, 120),
            prompt: draft.prompt.slice(0, 600),
            model: draft.model.slice(0, 40),
            mimeType: draft.mimeType.slice(0, 40),
            audioUrl: draft.audioUrl.slice(0, 500),
            lyrics: (draft.lyrics || '').slice(0, 3000),
            interactionId: (draft.interactionId || '').slice(0, 200),
            visibility: 'public',
            createdAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `musicTracks/${trackId}`);
        }
      }
    },
    [user]
  );

  const navItems: Array<{ id: AppSection; label: string }> = [
    { id: 'feed', label: 'Feed' },
    { id: 'watch', label: 'Watch' },
    { id: 'live', label: 'Live' },
    { id: 'playables', label: 'Playables' },
    { id: 'studio', label: 'Studio' },
    { id: 'singgu', label: 'Singgu' },
  ];

  return (
    <div className="min-h-screen bg-[#08090C] text-[#F4F4F5] flex flex-col">
      {/* Strict 3-Zone Top Bar Contract */}
      <header className="sticky top-0 z-40 h-16 bg-[#08090C]/90 backdrop-blur-md border-b border-white/10 px-4 md:px-8 flex items-center justify-between gap-8">
        <button
          type="button"
          onClick={() => setSection('feed')}
          className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          Star Light
        </button>

        <nav className="flex items-center gap-5 md:gap-7 overflow-x-auto no-scrollbar">
          {navItems.map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setSection(item.id)}
              className={`min-h-[40px] text-sm font-medium transition-colors whitespace-nowrap shrink-0 border-b-2 ${
                section === item.id
                  ? 'text-white border-[#F59E0B]'
                  : 'text-zinc-400 border-transparent hover:text-white'
              }`}
            >
              {item.label}
            </button>
          ))}
        </nav>

        <div className="shrink-0">
          <button
            type="button"
            onClick={() => setAuthModalOpen(true)}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold transition-colors whitespace-nowrap shrink-0"
          >
            {user ? user.displayName?.split(' ')[0] || 'Account' : 'Sign In'}
          </button>
        </div>
      </header>

      <main className="flex-1">
        {section === 'feed' && (
          <VerticalFeed
            videos={videos}
            loading={loadingVideos}
            likedIds={likedIds}
            onToggleLike={handleToggleLike}
            onOpenAnalyze={(video, tab) => setDrawerState({ video, tab })}
            onLoadComments={handleLoadComments}
            onAddComment={handleAddComment}
            onNavigateStudio={() => setSection('studio')}
          />
        )}

        {section === 'watch' && (
          <WatchTheater
            videos={videos}
            loading={loadingVideos}
            likedIds={likedIds}
            onToggleLike={handleToggleLike}
            onOpenAnalyze={(video, tab, seekFn) => setDrawerState({ video, tab, seekFn })}
            onLoadComments={handleLoadComments}
            onAddComment={handleAddComment}
            onNavigateStudio={() => setSection('studio')}
          />
        )}

        {section === 'live' && (
          <LiveStreamHub user={user} onRequireAuth={() => setAuthModalOpen(true)} />
        )}

        {section === 'playables' && <PlayablesArcade />}

        {section === 'studio' && (
          <CreatorStudio
            user={user}
            videos={videos}
            musicTracks={musicTracks}
            initialDraftNote={studioDraftNote}
            onPublishVideo={handlePublishVideo}
            onSaveMusicTrack={handleSaveMusicTrack}
            onRequireAuth={() => setAuthModalOpen(true)}
          />
        )}

        {section === 'singgu' && (
          <SingguWorkspace
            incidents={sentinelState.incidents}
            quarantine={sentinelState.quarantine}
            onTriggerTakeoverDrill={handleTriggerTakeoverDrill}
            onTriggerEdgeCaseCheck={handleTriggerEdgeCaseCheck}
            onClearQuarantine={handleClearQuarantine}
            onSendDraftToStudio={(text) => {
              setStudioDraftNote(text.slice(0, 900));
              setSection('studio');
            }}
          />
        )}
      </main>

      <AuthModal open={authModalOpen} user={user} onClose={() => setAuthModalOpen(false)} />

      <VideoAnalysisDrawer
        video={drawerState.video}
        initialTab={drawerState.tab}
        onClose={() => setDrawerState({ video: null, tab: 'analysis' })}
        onSeekTimestamp={drawerState.seekFn}
      />
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <StarLightApp />
    </ErrorBoundary>
  );
}
