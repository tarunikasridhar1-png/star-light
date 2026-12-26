import React, { useEffect, useRef, useState } from 'react';
import { User } from 'firebase/auth';
import {
  addDoc,
  collection,
  doc,
  serverTimestamp,
  setDoc,
  updateDoc,
} from 'firebase/firestore';
import {
  Camera,
  CameraOff,
  Flame,
  Heart,
  Radio,
  Send,
  Sparkles,
  Square,
  ThumbsUp,
  Users,
  Video,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { LiveChatMessage, LiveRoomSummary } from '../types';

interface LiveStreamHubProps {
  user: User | null;
  onRequireAuth: () => void;
}

interface FloatingReaction {
  id: string;
  kind: string;
  leftPct: number;
}

export const LiveStreamHub: React.FC<LiveStreamHubProps> = ({ user, onRequireAuth }) => {
  const [rooms, setRooms] = useState<LiveRoomSummary[]>([]);
  const [mode, setMode] = useState<'lobby' | 'broadcast' | 'watch'>('lobby');
  const [activeRoomId, setActiveRoomId] = useState<string | null>(null);
  const [roomMeta, setRoomMeta] = useState<{
    title: string;
    hostName: string;
    category: string;
    viewerCount: number;
  } | null>(null);

  const [streamTitle, setStreamTitle] = useState('Late Night Synth & Film Session');
  const [streamCategory, setStreamCategory] = useState('Music');
  const [usingCanvasFallback, setUsingCanvasFallback] = useState(false);
  const [latestFrame, setLatestFrame] = useState<string | null>(null);
  const [messages, setMessages] = useState<LiveChatMessage[]>([]);
  const [chatText, setChatText] = useState('');
  const [reactions, setReactions] = useState<FloatingReaction[]>([]);
  const [statusError, setStatusError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const localVideoRef = useRef<HTMLVideoElement>(null);
  const captureCanvasRef = useRef<HTMLCanvasElement>(null);
  const mediaStreamRef = useRef<MediaStream | null>(null);
  const frameIntervalRef = useRef<number | null>(null);
  const broadcastIdRef = useRef<string | null>(null);

  useEffect(() => {
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/live`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.type === 'rooms:list' && Array.isArray(msg.rooms)) {
          setRooms(msg.rooms);
        } else if (msg.type === 'room:sync') {
          setRoomMeta({
            title: msg.title,
            hostName: msg.hostName,
            category: msg.category,
            viewerCount: msg.viewerCount ?? 1,
          });
          setLatestFrame(msg.latestFrame || null);
          setMessages(Array.isArray(msg.messages) ? msg.messages : []);
        } else if (msg.type === 'stream:frame') {
          setLatestFrame(msg.frame || null);
        } else if (msg.type === 'room:viewers') {
          setRoomMeta((prev) => (prev ? { ...prev, viewerCount: msg.viewerCount ?? 1 } : prev));
        } else if (msg.type === 'chat:message' && msg.message) {
          setMessages((prev) => {
            if (prev.some((m) => m.id === msg.message.id)) return prev;
            return [...prev.slice(-80), msg.message];
          });
        } else if (msg.type === 'reaction:burst') {
          const item: FloatingReaction = {
            id: msg.id || `${Date.now()}`,
            kind: msg.kind || 'star',
            leftPct: 15 + Math.random() * 70,
          };
          setReactions((prev) => [...prev, item]);
          setTimeout(() => {
            setReactions((prev) => prev.filter((r) => r.id !== item.id));
          }, 1900);
        } else if (msg.type === 'stream:ended') {
          setMode('lobby');
          setActiveRoomId(null);
          setRoomMeta(null);
          setLatestFrame(null);
          setStatusError('The live broadcast has ended.');
        }
      } catch {
        // Ignore malformed packets
      }
    };

    return () => {
      stopMediaBroadcast();
      ws.close();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function stopMediaBroadcast() {
    if (frameIntervalRef.current) {
      window.clearInterval(frameIntervalRef.current);
      frameIntervalRef.current = null;
    }
    if (mediaStreamRef.current) {
      mediaStreamRef.current.getTracks().forEach((t) => t.stop());
      mediaStreamRef.current = null;
    }
  }

  async function startBroadcast() {
    if (!streamTitle.trim()) return;
    setStatusError(null);
    const streamId = `live_${Date.now()}`;
    broadcastIdRef.current = streamId;
    const hostName = user?.displayName || 'Star Light Host';

    let hasCamera = false;
    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: { width: 640, height: 360 },
        audio: false,
      });
      mediaStreamRef.current = stream;
      hasCamera = true;
      setUsingCanvasFallback(false);
    } catch {
      hasCamera = false;
      setUsingCanvasFallback(true);
    }

    setMode('broadcast');
    setActiveRoomId(streamId);
    setMessages([]);
    setRoomMeta({
      title: streamTitle.trim(),
      hostName,
      category: streamCategory,
      viewerCount: 1,
    });

    wsRef.current?.send(
      JSON.stringify({
        type: 'host:start',
        streamId,
        title: streamTitle.trim(),
        hostName,
        category: streamCategory,
      })
    );

    if (user) {
      try {
        await setDoc(doc(db, 'liveStreams', streamId), {
          id: streamId,
          hostId: user.uid,
          hostName: hostName.slice(0, 80),
          title: streamTitle.trim().slice(0, 140),
          category: streamCategory.slice(0, 40),
          status: 'live',
          viewerCount: 1,
          startedAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.WRITE, `liveStreams/${streamId}`);
      }
    }

    setTimeout(() => {
      if (hasCamera && localVideoRef.current && mediaStreamRef.current) {
        localVideoRef.current.srcObject = mediaStreamRef.current;
        localVideoRef.current.play().catch(() => {});
      }

      let tick = 0;
      frameIntervalRef.current = window.setInterval(() => {
        const canvas = captureCanvasRef.current;
        if (!canvas || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const ctx = canvas.getContext('2d');
        if (!ctx) return;

        if (hasCamera && localVideoRef.current && localVideoRef.current.readyState >= 2) {
          ctx.drawImage(localVideoRef.current, 0, 0, canvas.width, canvas.height);
        } else {
          tick += 1;
          ctx.fillStyle = '#0B0D12';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          const cx = canvas.width / 2 + Math.sin(tick * 0.08) * 90;
          const cy = canvas.height / 2 + Math.cos(tick * 0.06) * 40;
          const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, 200);
          grad.addColorStop(0, 'rgba(245, 158, 11, 0.35)');
          grad.addColorStop(1, 'rgba(11, 13, 18, 0)');
          ctx.fillStyle = grad;
          ctx.fillRect(0, 0, canvas.width, canvas.height);

          ctx.fillStyle = '#F4F4F5';
          ctx.font = '600 22px Outfit, sans-serif';
          ctx.fillText(streamTitle.trim().slice(0, 38), 32, 165);
          ctx.fillStyle = '#A1A1AA';
          ctx.font = '400 14px Plus Jakarta Sans, sans-serif';
          ctx.fillText(`Live Studio · ${hostName} · ${new Date().toLocaleTimeString()}`, 32, 198);
        }

        const frameData = canvas.toDataURL('image/jpeg', 0.55);
        wsRef.current.send(JSON.stringify({ type: 'host:frame', frame: frameData }));
      }, 140);
    }, 80);
  }

  async function stopBroadcast() {
    const streamId = broadcastIdRef.current;
    stopMediaBroadcast();
    wsRef.current?.send(JSON.stringify({ type: 'host:stop' }));
    if (user && streamId) {
      try {
        await updateDoc(doc(db, 'liveStreams', streamId), {
          status: 'ended',
          updatedAt: serverTimestamp(),
        });
      } catch {
        // Ignore if stream doc was not created
      }
    }
    broadcastIdRef.current = null;
    setMode('lobby');
    setActiveRoomId(null);
    setRoomMeta(null);
  }

  function joinRoom(streamId: string) {
    setStatusError(null);
    setActiveRoomId(streamId);
    setMode('watch');
    wsRef.current?.send(JSON.stringify({ type: 'viewer:join', streamId }));
  }

  function leaveWatchRoom() {
    wsRef.current?.send(JSON.stringify({ type: 'viewer:leave' }));
    setMode('lobby');
    setActiveRoomId(null);
    setRoomMeta(null);
    setLatestFrame(null);
  }

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!activeRoomId || !chatText.trim()) return;
    const text = chatText.trim().slice(0, 300);
    const id = `msg_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const senderName = user?.displayName || 'Guest Viewer';

    wsRef.current?.send(
      JSON.stringify({
        type: 'chat:send',
        streamId: activeRoomId,
        id,
        senderName,
        text,
      })
    );
    setChatText('');

    if (user) {
      try {
        await addDoc(collection(db, 'liveStreams', activeRoomId, 'messages'), {
          id,
          streamId: activeRoomId,
          senderId: user.uid,
          senderName: senderName.slice(0, 80),
          text,
          createdAt: serverTimestamp(),
        });
      } catch {
        // Live WebSocket already delivered message; ignore Firestore permission if stream was host-local
      }
    }
  }

  function sendReaction(kind: string) {
    if (!activeRoomId) return;
    wsRef.current?.send(JSON.stringify({ type: 'reaction:send', streamId: activeRoomId, kind }));
  }

  if (mode === 'broadcast' || mode === 'watch') {
    const isHost = mode === 'broadcast';
    return (
      <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-6 space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md bg-red-600 text-white text-xs font-semibold tracking-wide">
              <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
              LIVE
            </span>
            <div>
              <h1 className="text-lg font-semibold text-white">{roomMeta?.title || streamTitle}</h1>
              <p className="text-xs text-zinc-400">
                {roomMeta?.hostName} · {roomMeta?.category}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="px-3 py-1.5 rounded-lg bg-[#111318] border border-white/10 text-xs font-mono text-zinc-200 flex items-center gap-1.5 tabular-nums">
              <Users className="w-3.5 h-3.5 text-[#F59E0B]" />
              <span>{roomMeta?.viewerCount ?? 1} watching</span>
            </div>

            {isHost ? (
              <button
                type="button"
                onClick={() => void stopBroadcast()}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Square className="w-3.5 h-3.5 fill-white" />
                <span>End Broadcast</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={leaveWatchRoom}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-[#111318] hover:bg-white/10 text-white border border-white/10 text-xs font-medium"
              >
                Leave Stream
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
          {/* Video Stage */}
          <div className="lg:col-span-8 relative aspect-video bg-[#0B0D12] rounded-2xl overflow-hidden border border-white/10">
            {isHost ? (
              <>
                <video
                  ref={localVideoRef}
                  muted
                  playsInline
                  className={`w-full h-full object-cover ${usingCanvasFallback ? 'hidden' : 'block'}`}
                />
                <canvas
                  ref={captureCanvasRef}
                  width={640}
                  height={360}
                  className={`w-full h-full object-cover ${usingCanvasFallback ? 'block' : 'hidden'}`}
                />
                <div className="absolute top-3 left-3 px-2.5 py-1 rounded-md bg-black/65 backdrop-blur-sm text-xs text-zinc-200 flex items-center gap-1.5">
                  {usingCanvasFallback ? <CameraOff className="w-3.5 h-3.5" /> : <Camera className="w-3.5 h-3.5" />}
                  <span>{usingCanvasFallback ? 'Studio Canvas Broadcast' : 'Webcam Live'}</span>
                </div>
              </>
            ) : latestFrame ? (
              <img
                src={latestFrame}
                alt={roomMeta?.title || 'Live broadcast'}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover"
              />
            ) : (
              <div className="w-full h-full flex items-center justify-center text-sm text-zinc-400">
                Connecting to live video stream...
              </div>
            )}

            {/* Floating Reactions */}
            <div className="pointer-events-none absolute inset-0 overflow-hidden">
              {reactions.map((rx) => (
                <div
                  key={rx.id}
                  style={{ left: `${rx.leftPct}%` }}
                  className="absolute bottom-6 animate-float-up text-[#F59E0B]"
                >
                  {rx.kind === 'flame' && <Flame className="w-7 h-7 fill-orange-500 text-orange-400" />}
                  {rx.kind === 'heart' && <Heart className="w-7 h-7 fill-rose-500 text-rose-400" />}
                  {rx.kind === 'clap' && <ThumbsUp className="w-7 h-7 fill-amber-400 text-amber-300" />}
                  {rx.kind === 'star' && <Sparkles className="w-7 h-7 fill-[#F59E0B] text-[#F59E0B]" />}
                </div>
              ))}
            </div>

            {/* Reaction Controls */}
            <div className="absolute bottom-3 right-3 flex items-center gap-2">
              {[
                { kind: 'star', icon: Sparkles, label: 'Star' },
                { kind: 'flame', icon: Flame, label: 'Fire' },
                { kind: 'heart', icon: Heart, label: 'Love' },
                { kind: 'clap', icon: ThumbsUp, label: 'Applause' },
              ].map((btn) => {
                const Icon = btn.icon;
                return (
                  <button
                    key={btn.kind}
                    type="button"
                    onClick={() => sendReaction(btn.kind)}
                    aria-label={btn.label}
                    className="min-h-[40px] min-w-[40px] rounded-full bg-black/65 hover:bg-black/85 backdrop-blur-md border border-white/15 flex items-center justify-center text-white hover:text-[#F59E0B] transition-colors"
                  >
                    <Icon className="w-4 h-4" />
                  </button>
                );
              })}
            </div>
          </div>

          {/* Live Chat Rail */}
          <aside className="lg:col-span-4 bg-[#111318] border border-white/10 rounded-2xl flex flex-col h-[420px] lg:h-auto lg:max-h-[540px]">
            <div className="p-4 border-b border-white/10 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-white">Live Chat</h2>
              <span className="text-xs text-zinc-400">Real-time room</span>
            </div>

            <div className="flex-1 overflow-y-auto p-4 space-y-2.5">
              {messages.length === 0 ? (
                <p className="text-xs text-zinc-500">Say hello to everyone in the stream.</p>
              ) : (
                messages.map((m) => (
                  <div key={m.id} className="text-sm leading-snug">
                    <span className="font-semibold text-[#F59E0B] mr-2">{m.senderName}</span>
                    <span className="text-zinc-200">{m.text}</span>
                  </div>
                ))
              )}
            </div>

            <form onSubmit={sendChat} className="p-3 border-t border-white/10 flex gap-2">
              <input
                type="text"
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Send a live message..."
                maxLength={300}
                className="flex-1 min-h-[40px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white placeholder:text-zinc-500 focus:outline-none focus:border-[#F59E0B]"
              />
              <button
                type="submit"
                aria-label="Send message"
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center justify-center"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
          </aside>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-8">
      {/* Start a Broadcast Card */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch bg-[#111318] border border-white/10 rounded-2xl p-6 md:p-8">
        <div className="lg:col-span-7 space-y-4">
          <p className="text-xs font-semibold text-[#F59E0B]">Live Streaming Studio</p>
          <h1 className="text-3xl font-semibold text-white tracking-tight text-balance">
            Broadcast live video, chat, and reactions in real time.
          </h1>
          <p className="text-sm text-zinc-400 max-w-xl leading-relaxed">
            Go live directly from your browser camera or studio canvas. Viewers connected to Star Light see your stream frames, live viewer count, and real-time chat instantaneously.
          </p>
          {!user && (
            <button
              type="button"
              onClick={onRequireAuth}
              className="text-xs text-[#F59E0B] hover:underline"
            >
              Sign in with Google to persist your broadcast metadata in your creator history
            </button>
          )}
        </div>

        <div className="lg:col-span-5 bg-[#08090C] border border-white/10 rounded-xl p-5 space-y-4 flex flex-col justify-between">
          <div className="space-y-3">
            <div>
              <label htmlFor="live-title" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Stream Title
              </label>
              <input
                id="live-title"
                type="text"
                value={streamTitle}
                onChange={(e) => setStreamTitle(e.target.value)}
                maxLength={140}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#111318] border border-white/10 text-sm text-white focus:outline-none focus:border-[#F59E0B]"
              />
            </div>

            <div>
              <label htmlFor="live-category" className="block text-xs font-medium text-zinc-400 mb-1.5">
                Category
              </label>
              <select
                id="live-category"
                value={streamCategory}
                onChange={(e) => setStreamCategory(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-[#111318] border border-white/10 text-sm text-white focus:outline-none focus:border-[#F59E0B]"
              >
                <option value="Music">Music & Synths</option>
                <option value="Cinema">Film & Editing</option>
                <option value="Q&A">Creator Q&A</option>
                <option value="Gaming">Interactive Play</option>
                <option value="Craft">Studio Craft</option>
              </select>
            </div>
          </div>

          <button
            type="button"
            onClick={() => void startBroadcast()}
            className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold flex items-center justify-center gap-2 transition-colors"
          >
            <Radio className="w-4 h-4" />
            <span>Go Live Now</span>
          </button>
        </div>
      </section>

      {statusError && (
        <div className="p-4 rounded-xl bg-[#111318] border border-white/10 text-xs text-zinc-300">
          {statusError}
        </div>
      )}

      {/* Active Live Streams */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-white">Active Broadcasts</h2>
          <span className="text-xs font-mono text-zinc-400 tabular-nums">
            {rooms.length} live now
          </span>
        </div>

        {rooms.length === 0 ? (
          <div className="p-10 rounded-2xl bg-[#111318] border border-white/8 text-center space-y-2">
            <Video className="w-8 h-8 text-zinc-500 mx-auto" />
            <p className="text-sm font-medium text-white">No live broadcasts at this moment</p>
            <p className="text-xs text-zinc-400">
              Click Go Live Now above to start a real-time broadcast room that others can join immediately.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {rooms.map((room) => (
              <button
                key={room.streamId}
                type="button"
                onClick={() => joinRoom(room.streamId)}
                className="text-left group bg-[#111318] border border-white/10 hover:border-[#F59E0B]/60 rounded-2xl overflow-hidden transition-colors"
              >
                <div className="aspect-video bg-[#08090C] relative overflow-hidden">
                  {room.latestFrame ? (
                    <img
                      src={room.latestFrame}
                      alt={room.title}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-xs text-zinc-500">
                      Live stream starting...
                    </div>
                  )}
                  <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 px-2 py-0.5 rounded bg-red-600 text-white text-[11px] font-semibold">
                    <span className="w-1.5 h-1.5 rounded-full bg-white animate-pulse" />
                    LIVE
                  </span>
                  <span className="absolute bottom-3 right-3 px-2 py-0.5 rounded bg-black/75 text-xs font-mono text-white tabular-nums">
                    {room.viewerCount} watching
                  </span>
                </div>
                <div className="p-4 space-y-1">
                  <p className="text-sm font-semibold text-white group-hover:text-[#F59E0B] transition-colors truncate">
                    {room.title}
                  </p>
                  <p className="text-xs text-zinc-400">
                    {room.hostName} · {room.category}
                  </p>
                </div>
              </button>
            ))}
          </div>
        )}
      </section>
    </div>
  );
};
