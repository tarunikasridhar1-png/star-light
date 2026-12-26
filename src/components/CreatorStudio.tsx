import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  Brain,
  Camera,
  ExternalLink,
  Film,
  Globe,
  Image as ImageIcon,
  Music2,
  Play,
  Sparkles,
  Square,
  Upload,
  Video,
} from 'lucide-react';
import { AspectRatio, MusicTrack, SearchSource, VideoAnalysis, VideoPost } from '../types';

interface CreatorStudioProps {
  user: User | null;
  videos: VideoPost[];
  musicTracks: MusicTrack[];
  initialDraftNote?: string;
  onPublishVideo: (
    video: Omit<VideoPost, 'id' | 'likesCount' | 'commentsCount' | 'viewsCount' | 'createdAtMs'>
  ) => Promise<{ blockedMessage?: string }>;
  onSaveMusicTrack: (track: Omit<MusicTrack, 'id' | 'createdAtMs'>) => Promise<void>;
  onRequireAuth: () => void;
}

type StudioTab = 'record' | 'upload' | 'animate' | 'music' | 'analyze' | 'intelligence';

function fileToBase64(file: File): Promise<{ base64: string; mimeType: string; dataUrl: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      const [, base64] = dataUrl.split(',');
      resolve({ base64: base64 || '', mimeType: file.type || 'image/jpeg', dataUrl });
    };
    reader.onerror = () => reject(new Error('Failed to read file.'));
    reader.readAsDataURL(file);
  });
}

async function captureVideoPoster(blob: Blob): Promise<{ posterBlob: Blob | null; durationSec: number }> {
  return new Promise((resolve) => {
    const url = URL.createObjectURL(blob);
    const vid = document.createElement('video');
    vid.preload = 'metadata';
    vid.muted = true;
    vid.playsInline = true;
    vid.src = url;

    const cleanup = () => URL.revokeObjectURL(url);

    vid.onloadeddata = () => {
      const dur = Number.isFinite(vid.duration) && vid.duration > 0 ? Math.round(vid.duration) : 8;
      vid.currentTime = Math.min(0.4, (vid.duration || 1) / 2);
      vid.onseeked = () => {
        try {
          const canvas = document.createElement('canvas');
          canvas.width = vid.videoWidth || 720;
          canvas.height = vid.videoHeight || 1280;
          const ctx = canvas.getContext('2d');
          ctx?.drawImage(vid, 0, 0, canvas.width, canvas.height);
          canvas.toBlob(
            (posterBlob) => {
              cleanup();
              resolve({ posterBlob, durationSec: dur });
            },
            'image/jpeg',
            0.85
          );
        } catch {
          cleanup();
          resolve({ posterBlob: null, durationSec: dur });
        }
      };
    };

    vid.onerror = () => {
      cleanup();
      resolve({ posterBlob: null, durationSec: 8 });
    };
  });
}

export const CreatorStudio: React.FC<CreatorStudioProps> = ({
  user,
  videos,
  musicTracks,
  initialDraftNote,
  onPublishVideo,
  onSaveMusicTrack,
  onRequireAuth,
}) => {
  const [tab, setTab] = useState<StudioTab>('record');

  // 0. Camera Recorder (make your own shorts & videos)
  const [recFormat, setRecFormat] = useState<'vertical' | 'cinema'>('vertical');
  const [recTitle, setRecTitle] = useState('');
  const [recCategory, setRecCategory] = useState('Motion');
  const [recDesc, setRecDesc] = useState(initialDraftNote || '');
  const [recAiAssisted, setRecAiAssisted] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [recordedBlob, setRecordedBlob] = useState<Blob | null>(null);
  const [recordedPreviewUrl, setRecordedPreviewUrl] = useState<string | null>(null);
  const [recError, setRecError] = useState<string | null>(null);
  const [publishingRec, setPublishingRec] = useState(false);

  const previewVideoRef = useRef<HTMLVideoElement>(null);
  const recStreamRef = useRef<MediaStream | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const recChunksRef = useRef<Blob[]>([]);
  const recTimerRef = useRef<number | null>(null);

  // 1. Animate Image -> Video (gemini-omni-1.2-flash)
  const [sourcePhoto, setSourcePhoto] = useState<{ base64: string; mimeType: string; dataUrl: string } | null>(null);
  const [motionPrompt, setMotionPrompt] = useState(
    'Slow cinematic dolly forward, gentle wind movement, warm filmic lighting.'
  );
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('9:16');
  const [duration, setDuration] = useState('8s');
  const [animating, setAnimating] = useState(false);
  const [animateError, setAnimateError] = useState<string | null>(null);
  const [generatedVideoUrl, setGeneratedVideoUrl] = useState<string | null>(null);
  const [omniTitle, setOmniTitle] = useState('Animated Moment');
  const [omniCategory, setOmniCategory] = useState('Motion');
  const [publishingOmni, setPublishingOmni] = useState(false);

  // 2. Music Studio (lyria-4 / lyria-3.5 / lyria-3-clip-preview)
  const [musicModel, setMusicModel] = useState<'lyria-4' | 'lyria-3.5' | 'lyria-3-clip-preview'>('lyria-4');
  const [musicFormat, setMusicFormat] = useState<'mp3' | 'wav'>('mp3');
  const [musicPrompt, setMusicPrompt] = useState(
    'A 90-second warm atmospheric synth-pop soundtrack with analog bass, crisp drums, and hopeful electric guitar hooks.'
  );
  const [musicTitle, setMusicTitle] = useState('Starlight Nocturne');
  const [musicImage, setMusicImage] = useState<{ base64: string; mimeType: string; dataUrl: string } | null>(null);
  const [audioRefFile, setAudioRefFile] = useState<File | null>(null);
  const [editInstruction, setEditInstruction] = useState('');
  const [lastMusicResult, setLastMusicResult] = useState<{
    audioUrl: string;
    mimeType: string;
    lyrics: string;
    interactionId?: string;
    model: string;
  } | null>(null);
  const [generatingMusic, setGeneratingMusic] = useState(false);
  const [musicError, setMusicError] = useState<string | null>(null);

  // 3. Video Analyzer (gemini-4-neon)
  const [selectedAnalyzeUrl, setSelectedAnalyzeUrl] = useState<string>(videos[0]?.videoUrl || '');
  const [analyzeUploadFile, setAnalyzeUploadFile] = useState<File | null>(null);
  const [analyzeQuestion, setAnalyzeQuestion] = useState('');
  const [analyzingVideo, setAnalyzingVideo] = useState(false);
  const [analyzeResult, setAnalyzeResult] = useState<VideoAnalysis | null>(null);
  const [analyzeError, setAnalyzeError] = useState<string | null>(null);

  // 4. Intelligence & Google Search Grounding
  const [intelMode, setIntelMode] = useState<'search' | 'storyboard' | 'caption' | 'critique'>('search');
  const [intelPrompt, setIntelPrompt] = useState('');
  const [intelLoading, setIntelLoading] = useState(false);
  const [intelAnswer, setIntelAnswer] = useState<string | null>(null);
  const [intelSources, setIntelSources] = useState<SearchSource[]>([]);
  const [intelModelUsed, setIntelModelUsed] = useState<string>('');
  const [intelError, setIntelError] = useState<string | null>(null);

  // 5. Direct Video Upload
  const [uploadFile, setUploadFile] = useState<File | null>(null);
  const [uploadTitle, setUploadTitle] = useState('');
  const [uploadDesc, setUploadDesc] = useState(initialDraftNote || '');
  const [uploadFormat, setUploadFormat] = useState<'vertical' | 'cinema'>('vertical');
  const [uploadCategory, setUploadCategory] = useState('Cinema');
  const [uploadAiAssisted, setUploadAiAssisted] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [uploadStatus, setUploadStatus] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedAnalyzeUrl && videos.length > 0) {
      setSelectedAnalyzeUrl(videos[0].videoUrl);
    }
  }, [videos, selectedAnalyzeUrl]);

  useEffect(() => {
    return () => {
      stopRecorderStreams();
      if (recordedPreviewUrl) URL.revokeObjectURL(recordedPreviewUrl);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopRecorderStreams() {
    if (recTimerRef.current) {
      window.clearInterval(recTimerRef.current);
      recTimerRef.current = null;
    }
    if (recStreamRef.current) {
      recStreamRef.current.getTracks().forEach((t) => t.stop());
      recStreamRef.current = null;
    }
  }

  async function startRecording() {
    setRecError(null);
    setRecordedBlob(null);
    if (recordedPreviewUrl) {
      URL.revokeObjectURL(recordedPreviewUrl);
      setRecordedPreviewUrl(null);
    }

    try {
      const constraints: MediaStreamConstraints = {
        video: recFormat === 'vertical' ? { width: 720, height: 1280 } : { width: 1280, height: 720 },
        audio: true,
      };
      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      recStreamRef.current = stream;

      if (previewVideoRef.current) {
        previewVideoRef.current.srcObject = stream;
        previewVideoRef.current.play().catch(() => {});
      }

      const mimeType = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : 'video/webm';
      const recorder = new MediaRecorder(stream, { mimeType });
      recChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) recChunksRef.current.push(ev.data);
      };
      recorder.onstop = () => {
        const blob = new Blob(recChunksRef.current, { type: 'video/webm' });
        setRecordedBlob(blob);
        const url = URL.createObjectURL(blob);
        setRecordedPreviewUrl(url);
        stopRecorderStreams();
      };

      mediaRecorderRef.current = recorder;
      recorder.start(250);
      setRecording(true);
      setRecSeconds(0);
      recTimerRef.current = window.setInterval(() => {
        setRecSeconds((s) => s + 1);
      }, 1000);
    } catch {
      setRecError(
        'Camera or microphone permission was unavailable. Allow camera access or switch to Upload Video to publish a clip.'
      );
    }
  }

  function stopRecording() {
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== 'inactive') {
      mediaRecorderRef.current.stop();
    }
    setRecording(false);
  }

  async function publishRecordedClip(e: React.FormEvent) {
    e.preventDefault();
    if (!recordedBlob || !recTitle.trim()) return;
    setPublishingRec(true);
    setRecError(null);
    try {
      const fd = new FormData();
      fd.append('file', recordedBlob, `recording_${Date.now()}.webm`);
      const res = await fetch('/api/upload/media', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');

      const { posterBlob, durationSec } = await captureVideoPoster(recordedBlob);
      let posterUrl = data.url;
      if (posterBlob) {
        const pfd = new FormData();
        pfd.append('file', posterBlob, 'poster.jpg');
        const pRes = await fetch('/api/upload/media', { method: 'POST', body: pfd });
        const pData = await pRes.json();
        if (pRes.ok && pData.url) posterUrl = pData.url;
      }

      const result = await onPublishVideo({
        authorId: user?.uid || 'guest_creator',
        authorName: user?.displayName || 'Star Light Creator',
        authorHandle: (user?.displayName || 'creator').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'creator',
        title: recTitle.trim(),
        description: recDesc.trim(),
        format: recFormat,
        aspectRatio: recFormat === 'vertical' ? '9:16' : '16:9',
        category: recCategory,
        videoUrl: data.url,
        posterUrl,
        audioTrackTitle: 'Original Camera Audio',
        durationSec: recSeconds || durationSec,
        sourceType: 'upload',
        aiAssisted: recAiAssisted,
        visibility: 'public',
      });
      if (result.blockedMessage) {
        setRecError(result.blockedMessage);
      }
    } catch (err) {
      setRecError(err instanceof Error ? err.message : 'Unable to publish recording.');
    } finally {
      setPublishingRec(false);
    }
  }

  async function handleAnimateImage(e: React.FormEvent) {
    e.preventDefault();
    if (!sourcePhoto) {
      setAnimateError('Please upload a source photo first.');
      return;
    }
    setAnimating(true);
    setAnimateError(null);
    try {
      const res = await fetch('/api/gemini/animate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          imageBase64: sourcePhoto.base64,
          mimeType: sourcePhoto.mimeType,
          prompt: motionPrompt,
          aspectRatio,
          duration,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Video generation failed.');
      }
      setGeneratedVideoUrl(data.videoUrl);
    } catch (err) {
      setAnimateError(err instanceof Error ? err.message : 'Unable to animate image.');
    } finally {
      setAnimating(false);
    }
  }

  async function publishOmniVideo() {
    if (!generatedVideoUrl || !sourcePhoto) return;
    setPublishingOmni(true);
    try {
      const uploadPosterRes = await fetch('/api/upload/media', {
        method: 'POST',
        body: (() => {
          const fd = new FormData();
          const byteStr = atob(sourcePhoto.base64);
          const arr = new Uint8Array(byteStr.length);
          for (let i = 0; i < byteStr.length; i++) arr[i] = byteStr.charCodeAt(i);
          fd.append('file', new Blob([arr], { type: sourcePhoto.mimeType }), 'poster.jpg');
          return fd;
        })(),
      });
      const posterData = await uploadPosterRes.json();
      const posterUrl = posterData.url || sourcePhoto.dataUrl;

      const result = await onPublishVideo({
        authorId: user?.uid || 'guest_creator',
        authorName: user?.displayName || 'Star Light Creator',
        authorHandle: (user?.displayName || 'creator').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'creator',
        title: omniTitle.trim() || 'Animated Scene',
        description: motionPrompt,
        format: aspectRatio === '9:16' ? 'vertical' : 'cinema',
        aspectRatio,
        category: omniCategory,
        videoUrl: generatedVideoUrl,
        posterUrl,
        audioTrackTitle: lastMusicResult ? musicTitle : 'Omni Motion Audio',
        durationSec: parseInt(duration, 10) || 8,
        sourceType: 'gemini-omni',
        aiAssisted: true,
        visibility: 'public',
      });
      if (result.blockedMessage) {
        setAnimateError(result.blockedMessage);
      }
    } finally {
      setPublishingOmni(false);
    }
  }

  async function handleGenerateMusic(isEditTurn = false) {
    setGeneratingMusic(true);
    setMusicError(null);
    try {
      if (audioRefFile && musicModel === 'lyria-4' && !isEditTurn) {
        const fd = new FormData();
        fd.append('audio', audioRefFile);
        fd.append('prompt', musicPrompt);
        const res = await fetch('/api/gemini/music-with-reference', { method: 'POST', body: fd });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Music generation failed.');
        }
        setLastMusicResult(data);
      } else {
        const activePrompt = isEditTurn ? editInstruction : musicPrompt;
        const res = await fetch('/api/gemini/generate-music', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            prompt: activePrompt,
            model: musicModel,
            outputFormat: musicFormat,
            imageBase64: musicImage?.base64,
            imageMimeType: musicImage?.mimeType,
            previousInteractionId: isEditTurn ? lastMusicResult?.interactionId : undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Music generation failed.');
        }
        setLastMusicResult(data);
        if (isEditTurn) setEditInstruction('');
      }
    } catch (err) {
      setMusicError(err instanceof Error ? err.message : 'Unable to generate music.');
    } finally {
      setGeneratingMusic(false);
    }
  }

  async function saveCurrentTrack() {
    if (!lastMusicResult) return;
    await onSaveMusicTrack({
      authorId: user?.uid || 'guest_creator',
      authorName: user?.displayName || 'Star Light Creator',
      title: musicTitle.trim() || 'Generated Track',
      prompt: musicPrompt,
      model: lastMusicResult.model,
      mimeType: lastMusicResult.mimeType,
      audioUrl: lastMusicResult.audioUrl,
      lyrics: lastMusicResult.lyrics,
      interactionId: lastMusicResult.interactionId,
      visibility: 'public',
    });
  }

  async function handleAnalyzeVideo(e: React.FormEvent) {
    e.preventDefault();
    if (!analyzeUploadFile && !selectedAnalyzeUrl) {
      setAnalyzeError('Upload a video file or publish a video first.');
      return;
    }
    setAnalyzingVideo(true);
    setAnalyzeError(null);
    try {
      let res: Response;
      if (analyzeUploadFile) {
        const fd = new FormData();
        fd.append('video', analyzeUploadFile);
        if (analyzeQuestion.trim()) fd.append('question', analyzeQuestion.trim());
        res = await fetch('/api/gemini/analyze-uploaded-video', { method: 'POST', body: fd });
      } else {
        res = await fetch('/api/gemini/analyze-video', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ videoUrl: selectedAnalyzeUrl, question: analyzeQuestion }),
        });
      }
      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Analysis failed.');
      }
      setAnalyzeResult(data.analysis as VideoAnalysis);
    } catch (err) {
      setAnalyzeError(err instanceof Error ? err.message : 'Video analysis failed.');
    } finally {
      setAnalyzingVideo(false);
    }
  }

  async function handleRunIntelligence(e: React.FormEvent) {
    e.preventDefault();
    if (!intelPrompt.trim()) return;
    setIntelLoading(true);
    setIntelError(null);
    try {
      if (intelMode === 'search') {
        const res = await fetch('/api/gemini/search-grounding', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ query: intelPrompt }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Search failed.');
        }
        setIntelAnswer(data.answer || '');
        setIntelSources(Array.isArray(data.sources) ? data.sources : []);
        setIntelModelUsed(data.model || 'gemini-helium');
      } else {
        const res = await fetch('/api/gemini/intelligence', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ taskType: intelMode, prompt: intelPrompt }),
        });
        const data = await res.json();
        if (!res.ok) {
          throw new Error(data.hint ? `${data.message} — ${data.hint}` : data.error || data.message || 'Request failed.');
        }
        setIntelAnswer(data.result || '');
        setIntelSources([]);
        setIntelModelUsed(data.model || '');
      }
    } catch (err) {
      setIntelError(err instanceof Error ? err.message : 'Request failed.');
    } finally {
      setIntelLoading(false);
    }
  }

  async function handleDirectUpload(e: React.FormEvent) {
    e.preventDefault();
    if (!uploadFile || !uploadTitle.trim()) return;
    setUploading(true);
    setUploadStatus(null);
    try {
      const fd = new FormData();
      fd.append('file', uploadFile);
      const res = await fetch('/api/upload/media', { method: 'POST', body: fd });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Upload failed.');

      const { posterBlob, durationSec } = await captureVideoPoster(uploadFile);
      let posterUrl = data.url;
      if (posterBlob) {
        const pfd = new FormData();
        pfd.append('file', posterBlob, 'poster.jpg');
        const pRes = await fetch('/api/upload/media', { method: 'POST', body: pfd });
        const pData = await pRes.json();
        if (pRes.ok && pData.url) posterUrl = pData.url;
      }

      const result = await onPublishVideo({
        authorId: user?.uid || 'guest_creator',
        authorName: user?.displayName || 'Star Light Creator',
        authorHandle: (user?.displayName || 'creator').toLowerCase().replace(/[^a-z0-9_]/g, '_') || 'creator',
        title: uploadTitle.trim(),
        description: uploadDesc.trim(),
        format: uploadFormat,
        aspectRatio: uploadFormat === 'vertical' ? '9:16' : '16:9',
        category: uploadCategory,
        videoUrl: data.url,
        posterUrl,
        audioTrackTitle: 'Original Upload Audio',
        durationSec,
        sourceType: 'upload',
        aiAssisted: uploadAiAssisted,
        visibility: 'public',
      });
      if (result.blockedMessage) {
        setUploadStatus(result.blockedMessage);
      } else {
        setUploadTitle('');
        setUploadDesc('');
        setUploadFile(null);
        setUploadStatus('Video published to Star Light feed.');
      }
    } catch (err) {
      setUploadStatus(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploading(false);
    }
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-8">
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div className="space-y-1">
          <h1 className="text-3xl font-semibold text-white tracking-tight">Creator Studio</h1>
          <p className="text-sm text-zinc-400">
            Record or upload your own shorts and videos, animate photos, compose original tracks, and publish to Star Light.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-1.5 bg-[#111318] p-1 rounded-xl border border-white/8">
          {[
            { id: 'record', label: 'Record Clip', icon: Camera },
            { id: 'upload', label: 'Upload Video', icon: Upload },
            { id: 'animate', label: 'Animate Photo', icon: Film },
            { id: 'music', label: 'Music Lab', icon: Music2 },
            { id: 'analyze', label: 'Video Analyzer', icon: Video },
            { id: 'intelligence', label: 'Trends & Scripts', icon: Brain },
          ].map((item) => {
            const Icon = item.icon;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id as StudioTab)}
                className={`min-h-[40px] px-3.5 py-2 rounded-lg text-xs font-medium flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                  tab === item.id ? 'bg-[#F59E0B] text-black font-semibold' : 'text-zinc-300 hover:text-white'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* TAB 0: RECORD CAMERA CLIP */}
      {tab === 'record' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-7 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-lg font-semibold text-white">Camera Recorder</h2>
                <p className="text-xs text-zinc-400 mt-0.5">
                  Shoot a vertical 9:16 short or 16:9 widescreen video directly from your device.
                </p>
              </div>
              <div className="flex items-center gap-1.5 p-1 bg-[#08090C] rounded-xl border border-white/10">
                {(['vertical', 'cinema'] as const).map((fmt) => (
                  <button
                    key={fmt}
                    type="button"
                    disabled={recording}
                    onClick={() => setRecFormat(fmt)}
                    className={`min-h-[36px] px-3 rounded-lg text-xs font-medium transition-colors ${
                      recFormat === fmt ? 'bg-[#F59E0B] text-black font-semibold' : 'text-zinc-300 hover:text-white'
                    }`}
                  >
                    {fmt === 'vertical' ? '9:16 Short' : '16:9 Video'}
                  </button>
                ))}
              </div>
            </div>

            <div className="w-full max-h-[460px] bg-black rounded-xl overflow-hidden border border-white/10 flex items-center justify-center relative">
              {recordedPreviewUrl && !recording ? (
                <video
                  src={recordedPreviewUrl}
                  controls
                  playsInline
                  className={recFormat === 'vertical' ? 'h-[420px] aspect-[9/16] object-cover' : 'w-full aspect-video object-cover'}
                />
              ) : (
                <video
                  ref={previewVideoRef}
                  muted
                  playsInline
                  className={recFormat === 'vertical' ? 'h-[420px] aspect-[9/16] object-cover bg-[#08090C]' : 'w-full aspect-video object-cover bg-[#08090C]'}
                />
              )}

              {recording && (
                <span className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-red-600 text-white text-xs font-mono tabular-nums">
                  REC {recSeconds}s
                </span>
              )}
            </div>

            {recError && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {recError}
              </div>
            )}

            <div className="flex gap-3">
              {!recording ? (
                <button
                  type="button"
                  onClick={() => void startRecording()}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Camera className="w-4 h-4" />
                  <span>{recordedBlob ? 'Record Again' : 'Start Recording'}</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={stopRecording}
                  className="flex-1 min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
                >
                  <Square className="w-4 h-4 fill-white" />
                  <span>Stop Recording</span>
                </button>
              )}
            </div>
          </div>

          <form
            onSubmit={publishRecordedClip}
            className="lg:col-span-5 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-white">Publish Recording</h2>
            <div>
              <label htmlFor="rec-title" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Title
              </label>
              <input
                id="rec-title"
                type="text"
                value={recTitle}
                onChange={(e) => setRecTitle(e.target.value)}
                placeholder="Give your short or video a title"
                required
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
              />
            </div>

            <div>
              <label htmlFor="rec-category" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Category
              </label>
              <select
                id="rec-category"
                value={recCategory}
                onChange={(e) => setRecCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
              >
                <option value="Motion">Motion</option>
                <option value="Cinema">Cinema</option>
                <option value="Music">Music</option>
                <option value="Documentary">Documentary</option>
                <option value="Craft">Craft</option>
                <option value="Adventure">Adventure</option>
              </select>
            </div>

            <div>
              <label htmlFor="rec-desc" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Description
              </label>
              <textarea
                id="rec-desc"
                rows={3}
                value={recDesc}
                onChange={(e) => setRecDesc(e.target.value)}
                placeholder="Optional notes or behind-the-scenes context"
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
              />
            </div>

            <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
              <input
                type="checkbox"
                checked={recAiAssisted}
                onChange={(e) => setRecAiAssisted(e.target.checked)}
                className="mt-0.5 accent-[#F59E0B]"
              />
              <span>
                Used AI-assisted tools (e.g., denoiser, color, or script outline). Published with an AI-Assisted label instead of a ban.
              </span>
            </label>

            <button
              type="submit"
              disabled={!recordedBlob || !recTitle.trim() || publishingRec}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 text-sm font-semibold transition-colors disabled:opacity-40"
            >
              {publishingRec ? 'Publishing...' : 'Publish to Star Light'}
            </button>
          </form>
        </div>
      )}

      {/* TAB 1: ANIMATE PHOTO -> VIDEO (gemini-omni-1.2-flash) */}
      {tab === 'animate' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleAnimateImage}
            className="lg:col-span-6 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5"
          >
            <div>
              <h2 className="text-lg font-semibold text-white">Animate Image into Video</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Powered by Gemini Omni 1.2 Flash · Outputs 9:16 vertical shorts or 16:9 cinema clips.
              </p>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-2">Source Photo</label>
              <label className="flex flex-col items-center justify-center gap-2 p-6 rounded-xl border border-dashed border-white/20 bg-[#08090C] hover:border-[#F59E0B]/60 cursor-pointer transition-colors">
                {sourcePhoto ? (
                  <img
                    src={sourcePhoto.dataUrl}
                    alt="Selected frame"
                    className="max-h-48 rounded-lg object-contain"
                  />
                ) : (
                  <>
                    <ImageIcon className="w-7 h-7 text-zinc-500" />
                    <span className="text-xs text-zinc-400">Click to upload PNG or JPG photo</span>
                  </>
                )}
                <input
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setSourcePhoto(await fileToBase64(f));
                  }}
                />
              </label>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">Aspect Ratio</label>
                <div className="grid grid-cols-2 gap-2 p-1 bg-[#08090C] rounded-xl border border-white/10">
                  {(['9:16', '16:9'] as AspectRatio[]).map((ar) => (
                    <button
                      key={ar}
                      type="button"
                      onClick={() => setAspectRatio(ar)}
                      className={`min-h-[38px] rounded-lg text-xs font-medium transition-colors ${
                        aspectRatio === ar ? 'bg-[#F59E0B] text-black font-semibold' : 'text-zinc-300 hover:text-white'
                      }`}
                    >
                      {ar} {ar === '9:16' ? 'Short' : 'Cinema'}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label htmlFor="omni-duration" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Duration
                </label>
                <select
                  id="omni-duration"
                  value={duration}
                  onChange={(e) => setDuration(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white focus:outline-none focus:border-[#F59E0B]"
                >
                  <option value="5s">5 seconds</option>
                  <option value="8s">8 seconds</option>
                  <option value="10s">10 seconds</option>
                  <option value="15s">15 seconds</option>
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="omni-prompt" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Motion Direction
              </label>
              <textarea
                id="omni-prompt"
                rows={3}
                value={motionPrompt}
                onChange={(e) => setMotionPrompt(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white focus:outline-none focus:border-[#F59E0B]"
              />
            </div>

            {animateError && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 leading-relaxed">
                {animateError}
              </div>
            )}

            <button
              type="submit"
              disabled={animating}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <Sparkles className="w-4 h-4" />
              <span>{animating ? 'Generating Video (Omni Flash)...' : 'Animate into Video'}</span>
            </button>
          </form>

          <div className="lg:col-span-6 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5">
            <h2 className="text-lg font-semibold text-white">Video Output & Publish</h2>
            {generatedVideoUrl ? (
              <div className="space-y-4">
                <div className="w-full max-h-[420px] bg-black rounded-xl overflow-hidden border border-white/10 flex justify-center">
                  <video
                    src={generatedVideoUrl}
                    controls
                    autoPlay
                    loop
                    playsInline
                    className="max-h-[420px] object-contain"
                  />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <input
                    type="text"
                    value={omniTitle}
                    onChange={(e) => setOmniTitle(e.target.value)}
                    placeholder="Video title"
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
                  />
                  <select
                    value={omniCategory}
                    onChange={(e) => setOmniCategory(e.target.value)}
                    className="min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
                  >
                    <option value="Motion">Motion</option>
                    <option value="Cinema">Cinema</option>
                    <option value="Music">Music</option>
                    <option value="Adventure">Adventure</option>
                  </select>
                </div>
                <button
                  type="button"
                  onClick={() => void publishOmniVideo()}
                  disabled={publishingOmni}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-white text-black hover:bg-zinc-200 text-sm font-semibold transition-colors"
                >
                  {publishingOmni ? 'Publishing...' : 'Publish to Star Light Feed'}
                </button>
              </div>
            ) : (
              <div className="aspect-video rounded-xl bg-[#08090C] border border-white/8 flex flex-col items-center justify-center p-6 text-center space-y-2">
                <Film className="w-8 h-8 text-zinc-500" />
                <p className="text-sm text-zinc-300">Your generated video will appear here</p>
                <p className="text-xs text-zinc-500 max-w-sm">
                  Upload any photo and choose 9:16 for the Vertical Feed or 16:9 for Watch Theater.
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 2: MUSIC STUDIO (lyria-4 / lyria-3.5 / lyria-3-clip-preview) */}
      {tab === 'music' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <div className="lg:col-span-6 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5">
            <div>
              <h2 className="text-lg font-semibold text-white">Lyria Music Lab</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Compose full songs with Lyria 4, image-inspired scores with Lyria 3.5, or 30s loops with Lyria 3 Clip.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2 p-1 bg-[#08090C] rounded-xl border border-white/10">
              {[
                { id: 'lyria-4', label: 'Lyria 4 (Full)' },
                { id: 'lyria-3.5', label: 'Lyria 3.5 (Image)' },
                { id: 'lyria-3-clip-preview', label: 'Lyria Clip (30s)' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setMusicModel(m.id as typeof musicModel)}
                  className={`min-h-[38px] px-2 rounded-lg text-xs font-medium transition-colors ${
                    musicModel === m.id ? 'bg-[#F59E0B] text-black font-semibold' : 'text-zinc-300 hover:text-white'
                  }`}
                >
                  {m.label}
                </button>
              ))}
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="music-title" className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Track Title
                </label>
                <input
                  id="music-title"
                  type="text"
                  value={musicTitle}
                  onChange={(e) => setMusicTitle(e.target.value)}
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
                />
              </div>

              {musicModel === 'lyria-4' && (
                <div>
                  <label className="block text-xs font-medium text-zinc-300 mb-1.5">Audio Format</label>
                  <div className="grid grid-cols-2 gap-2 p-1 bg-[#08090C] rounded-xl border border-white/10">
                    {(['mp3', 'wav'] as const).map((fmt) => (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setMusicFormat(fmt)}
                        className={`min-h-[34px] rounded-lg text-xs font-mono uppercase transition-colors ${
                          musicFormat === fmt ? 'bg-white text-black font-semibold' : 'text-zinc-300'
                        }`}
                      >
                        {fmt}
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <div>
              <label htmlFor="music-prompt" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Musical Direction & Mood
              </label>
              <textarea
                id="music-prompt"
                rows={3}
                value={musicPrompt}
                onChange={(e) => setMusicPrompt(e.target.value)}
                className="w-full px-3.5 py-2.5 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white focus:outline-none focus:border-[#F59E0B]"
              />
            </div>

            {(musicModel === 'lyria-3.5' || musicModel === 'lyria-3-clip-preview') && (
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Optional Inspiration Image (Image-to-Music)
                </label>
                <input
                  type="file"
                  accept="image/*"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (f) setMusicImage(await fileToBase64(f));
                  }}
                  className="text-xs text-zinc-400"
                />
              </div>
            )}

            {musicModel === 'lyria-4' && (
              <div>
                <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                  Optional Instrumental Audio Reference (WAV/MP3, 3s–5m)
                </label>
                <input
                  type="file"
                  accept="audio/wav,audio/mpeg,audio/mp3"
                  onChange={(e) => setAudioRefFile(e.target.files?.[0] || null)}
                  className="text-xs text-zinc-400"
                />
              </div>
            )}

            {musicError && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {musicError}
              </div>
            )}

            <button
              type="button"
              onClick={() => void handleGenerateMusic(false)}
              disabled={generatingMusic}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              <Music2 className="w-4 h-4" />
              <span>{generatingMusic ? 'Composing Soundtrack...' : 'Generate Music'}</span>
            </button>
          </div>

          <div className="lg:col-span-6 space-y-6">
            <div className="bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-4">
              <h2 className="text-lg font-semibold text-white">Playback & Multi-Turn Stem Edits</h2>
              {lastMusicResult ? (
                <div className="space-y-4">
                  <div className="p-4 rounded-xl bg-[#08090C] border border-white/8 space-y-3">
                    <div className="flex items-center justify-between text-xs text-zinc-400">
                      <span className="font-medium text-white">{musicTitle}</span>
                      <span className="font-mono">{lastMusicResult.model}</span>
                    </div>
                    <audio controls src={lastMusicResult.audioUrl} className="w-full" />
                  </div>

                  {lastMusicResult.lyrics && (
                    <div className="p-3.5 rounded-xl bg-[#08090C] border border-white/8 text-xs text-zinc-300 max-h-40 overflow-y-auto whitespace-pre-wrap">
                      {lastMusicResult.lyrics}
                    </div>
                  )}

                  {lastMusicResult.model === 'lyria-4' && lastMusicResult.interactionId && (
                    <div className="flex gap-2">
                      <input
                        type="text"
                        value={editInstruction}
                        onChange={(e) => setEditInstruction(e.target.value)}
                        placeholder="Edit turn: e.g. Between 0:20 and 0:40, add warm cello strings..."
                        className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-xs text-white"
                      />
                      <button
                        type="button"
                        onClick={() => void handleGenerateMusic(true)}
                        disabled={generatingMusic || !editInstruction.trim()}
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-white/10 hover:bg-white/15 text-white text-xs font-medium disabled:opacity-50"
                      >
                        Remix Section
                      </button>
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      if (!user) onRequireAuth();
                      else void saveCurrentTrack();
                    }}
                    className="w-full min-h-[42px] px-4 py-2 rounded-xl bg-white text-black hover:bg-zinc-200 text-xs font-semibold transition-colors"
                  >
                    {user ? 'Save Track to Star Light Library' : 'Sign in to Save Track'}
                  </button>
                </div>
              ) : (
                <p className="text-sm text-zinc-400">
                  Generate a track on the left to audition it here, edit stems, or save it to your library.
                </p>
              )}
            </div>

            {musicTracks.length > 0 && (
              <div className="bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-3">
                <h3 className="text-sm font-semibold text-white">Saved Soundtracks</h3>
                <div className="space-y-2.5">
                  {musicTracks.map((t) => (
                    <div key={t.id} className="p-3 rounded-xl bg-[#08090C] border border-white/8 space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-white">{t.title}</span>
                        <span className="text-zinc-500 font-mono">{t.model}</span>
                      </div>
                      <audio controls src={t.audioUrl} className="w-full h-9" />
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* TAB 3: VIDEO ANALYZER (gemini-4-neon) */}
      {tab === 'analyze' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleAnalyzeVideo}
            className="lg:col-span-5 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <div>
              <h2 className="text-lg font-semibold text-white">Video Understanding</h2>
              <p className="text-xs text-zinc-400 mt-0.5">
                Powered by Gemini 4 Neon · Extracts chapters, visual pacing, hooks, and retention insights.
              </p>
            </div>

            <div>
              <label htmlFor="pick-feed-video" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Select Published Star Light Video
              </label>
              <select
                id="pick-feed-video"
                value={selectedAnalyzeUrl}
                onChange={(e) => {
                  setSelectedAnalyzeUrl(e.target.value);
                  setAnalyzeUploadFile(null);
                }}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
              >
                {videos.length === 0 ? (
                  <option value="">No published videos yet — upload a clip below</option>
                ) : (
                  videos.map((v) => (
                    <option key={v.id} value={v.videoUrl}>
                      {v.title} ({v.aspectRatio})
                    </option>
                  ))
                )}
              </select>
            </div>

            <div>
              <label className="block text-xs font-medium text-zinc-300 mb-1.5">
                Upload Local Video File (MP4/WebM)
              </label>
              <input
                type="file"
                accept="video/*"
                onChange={(e) => setAnalyzeUploadFile(e.target.files?.[0] || null)}
                className="text-xs text-zinc-400"
              />
            </div>

            <div>
              <label htmlFor="analyze-q" className="block text-xs font-medium text-zinc-300 mb-1.5">
                Optional Focus Question
              </label>
              <input
                id="analyze-q"
                type="text"
                value={analyzeQuestion}
                onChange={(e) => setAnalyzeQuestion(e.target.value)}
                placeholder="e.g. Identify the pacing shifts and opening hook..."
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
              />
            </div>

            {analyzeError && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {analyzeError}
              </div>
            )}

            <button
              type="submit"
              disabled={analyzingVideo}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold transition-colors disabled:opacity-60"
            >
              {analyzingVideo ? 'Analyzing Video with Gemini Neon...' : 'Analyze Video Content'}
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5">
            <h2 className="text-lg font-semibold text-white">Structured Video Breakdown</h2>
            {analyzeResult ? (
              <div className="space-y-4">
                <p className="text-sm text-zinc-100 leading-relaxed">{analyzeResult.summary}</p>
                <div className="grid grid-cols-2 gap-3">
                  <div className="p-3.5 rounded-xl bg-[#08090C] border border-white/8">
                    <p className="text-xs text-zinc-400">Visual Style</p>
                    <p className="text-xs text-zinc-200 mt-1">{analyzeResult.visualStyle}</p>
                  </div>
                  <div className="p-3.5 rounded-xl bg-[#08090C] border border-white/8">
                    <p className="text-xs text-zinc-400">Mood</p>
                    <p className="text-xs text-zinc-200 mt-1">{analyzeResult.mood}</p>
                  </div>
                </div>
                {analyzeResult.chapters?.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-zinc-400">Timestamped Chapters</h3>
                    <div className="space-y-2">
                      {analyzeResult.chapters.map((c, idx) => (
                        <div key={idx} className="p-3 rounded-xl bg-[#08090C] border border-white/8 flex gap-3">
                          <span className="font-mono text-xs text-[#F59E0B] shrink-0 flex items-center gap-1">
                            <Play className="w-3 h-3" />
                            {c.timestamp}
                          </span>
                          <div>
                            <p className="text-xs font-medium text-white">{c.title}</p>
                            <p className="text-xs text-zinc-400 mt-0.5">{c.detail}</p>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
                {analyzeResult.creatorTip && (
                  <div className="p-4 rounded-xl bg-[#F59E0B]/10 border border-[#F59E0B]/25 text-xs text-zinc-200">
                    <span className="font-semibold text-[#F59E0B] block mb-1">Creator Tip</span>
                    {analyzeResult.creatorTip}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-zinc-400">
                Choose a published video or upload a file to extract scenes, chapters, and pacing insights.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 4: TRENDS & INTELLIGENCE (gemini-helium + google_search, gemini-4-carbon, gemini-4-neon, gemini-3.5-flash-lite) */}
      {tab === 'intelligence' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
          <form
            onSubmit={handleRunIntelligence}
            className="lg:col-span-5 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-4"
          >
            <h2 className="text-lg font-semibold text-white">Creator Intelligence Desk</h2>

            <div className="grid grid-cols-2 gap-2">
              {[
                { id: 'search', label: 'Google Search Trends', sub: 'Gemini Helium' },
                { id: 'storyboard', label: 'Deep Storyboard', sub: 'Gemini Carbon' },
                { id: 'critique', label: 'Format Remix', sub: 'Gemini Neon' },
                { id: 'caption', label: 'Instant Titles & Tags', sub: 'Flash Lite' },
              ].map((m) => (
                <button
                  key={m.id}
                  type="button"
                  onClick={() => setIntelMode(m.id as typeof intelMode)}
                  className={`p-3 rounded-xl text-left border transition-colors ${
                    intelMode === m.id
                      ? 'bg-[#F59E0B]/15 border-[#F59E0B] text-white'
                      : 'bg-[#08090C] border-white/10 text-zinc-300 hover:border-white/25'
                  }`}
                >
                  <p className="text-xs font-semibold">{m.label}</p>
                  <p className="text-[11px] text-zinc-400 mt-0.5">{m.sub}</p>
                </button>
              ))}
            </div>

            <textarea
              rows={4}
              value={intelPrompt}
              onChange={(e) => setIntelPrompt(e.target.value)}
              placeholder={
                intelMode === 'search'
                  ? 'e.g. What camera trends and short-form editing styles are trending this week?'
                  : 'Describe your video concept, script idea, or rough notes...'
              }
              className="w-full px-3.5 py-2.5 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white focus:outline-none focus:border-[#F59E0B]"
            />

            {intelError && (
              <div className="p-3.5 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300">
                {intelError}
              </div>
            )}

            <button
              type="submit"
              disabled={intelLoading}
              className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
            >
              {intelMode === 'search' ? <Globe className="w-4 h-4" /> : <Sparkles className="w-4 h-4" />}
              <span>{intelLoading ? 'Thinking...' : 'Run Assistant'}</span>
            </button>
          </form>

          <div className="lg:col-span-7 bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h2 className="text-lg font-semibold text-white">Output</h2>
              {intelModelUsed && <span className="text-xs font-mono text-zinc-400">{intelModelUsed}</span>}
            </div>
            {intelAnswer ? (
              <div className="space-y-4">
                <div className="p-4 rounded-xl bg-[#08090C] border border-white/8 text-sm text-zinc-200 whitespace-pre-wrap leading-relaxed">
                  {intelAnswer}
                </div>
                {intelSources.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs font-semibold text-zinc-400">Google Search Grounding Sources</h3>
                    <div className="flex flex-wrap gap-2">
                      {intelSources.map((s, idx) => (
                        <a
                          key={idx}
                          href={s.url}
                          target="_blank"
                          rel="noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#08090C] border border-white/10 hover:border-[#F59E0B] text-xs text-zinc-200"
                        >
                          <span>{s.title || s.url}</span>
                          <ExternalLink className="w-3 h-3" />
                        </a>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <p className="text-sm text-zinc-400">
                Select a mode on the left to research live web trends, outline deep storyboards, or draft fast hooks.
              </p>
            )}
          </div>
        </div>
      )}

      {/* TAB 5: DIRECT VIDEO UPLOAD */}
      {tab === 'upload' && (
        <form
          onSubmit={handleDirectUpload}
          className="max-w-2xl bg-[#111318] border border-white/10 rounded-2xl p-6 space-y-5"
        >
          <div>
            <h2 className="text-lg font-semibold text-white">Upload Video to Star Light</h2>
            <p className="text-xs text-zinc-400 mt-0.5">
              Publish an MP4 or WebM clip directly to the vertical feed or widescreen watch catalog.
            </p>
          </div>

          <input
            type="file"
            accept="video/mp4,video/webm,video/quicktime"
            onChange={(e) => setUploadFile(e.target.files?.[0] || null)}
            className="block w-full text-xs text-zinc-300"
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <input
              type="text"
              value={uploadTitle}
              onChange={(e) => setUploadTitle(e.target.value)}
              placeholder="Video title"
              required
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
            />
            <select
              value={uploadFormat}
              onChange={(e) => setUploadFormat(e.target.value as 'vertical' | 'cinema')}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
            >
              <option value="vertical">Vertical Short (9:16)</option>
              <option value="cinema">Widescreen Cinema (16:9)</option>
            </select>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <select
              value={uploadCategory}
              onChange={(e) => setUploadCategory(e.target.value)}
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
            >
              <option value="Cinema">Cinema</option>
              <option value="Motion">Motion</option>
              <option value="Music">Music</option>
              <option value="Documentary">Documentary</option>
              <option value="Craft">Craft</option>
              <option value="Adventure">Adventure</option>
            </select>
            <input
              type="text"
              value={uploadDesc}
              onChange={(e) => setUploadDesc(e.target.value)}
              placeholder="Short description (optional)"
              className="min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white"
            />
          </div>

          <label className="flex items-start gap-2.5 text-xs text-zinc-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={uploadAiAssisted}
              onChange={(e) => setUploadAiAssisted(e.target.checked)}
              className="mt-0.5 accent-[#F59E0B]"
            />
            <span>
              Used AI-assisted tools (editing, audio cleanup, or visual effects). Cleared onto Main Feed with an AI-Assisted label.
            </span>
          </label>

          {uploadStatus && (
            <div className="p-3 rounded-xl bg-[#181B22] border border-white/10 text-xs text-zinc-200">
              {uploadStatus}
            </div>
          )}

          <button
            type="submit"
            disabled={uploading || !uploadFile || !uploadTitle.trim()}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold transition-colors disabled:opacity-50"
          >
            {uploading ? 'Uploading...' : 'Upload & Publish'}
          </button>
        </form>
      )}
    </div>
  );
};
