import React, { useEffect, useRef, useState } from 'react';
import { Mic, MicOff, PhoneOff, Send, Volume2 } from 'lucide-react';

interface VoiceOption {
  id: string;
  displayName: string;
  description?: string;
}

interface TranscriptEntry {
  id: string;
  speaker: 'you' | 'host';
  text: string;
}

function pcmToBase64(float32: Float32Array): string {
  const buffer = new ArrayBuffer(float32.length * 2);
  const view = new DataView(buffer);
  for (let i = 0; i < float32.length; i++) {
    const s = Math.max(-1, Math.min(1, float32[i]));
    view.setInt16(i * 2, s < 0 ? s * 0x8000 : s * 0x7fff, true);
  }
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

function base64ToFloat32(base64: string): Float32Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  const view = new DataView(bytes.buffer);
  const samples = new Float32Array(bytes.byteLength / 2);
  for (let i = 0; i < samples.length; i++) {
    samples[i] = view.getInt16(i * 2, true) / 0x8000;
  }
  return samples;
}

export const VoiceLounge: React.FC = () => {
  const [voices, setVoices] = useState<VoiceOption[]>([
    { id: 'Zephyr', displayName: 'Zephyr', description: 'Warm studio co-host' },
    { id: 'Puck', displayName: 'Puck', description: 'Bright & upbeat' },
    { id: 'Charon', displayName: 'Charon', description: 'Calm film analyst' },
    { id: 'Kore', displayName: 'Kore', description: 'Crisp narrator' },
  ]);
  const [selectedVoice, setSelectedVoice] = useState('Zephyr');
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [micActive, setMicActive] = useState(false);
  const [transcripts, setTranscripts] = useState<TranscriptEntry[]>([]);
  const [textInput, setTextInput] = useState('');
  const [error, setError] = useState<string | null>(null);

  const wsRef = useRef<WebSocket | null>(null);
  const inputCtxRef = useRef<AudioContext | null>(null);
  const outputCtxRef = useRef<AudioContext | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const processorRef = useRef<ScriptProcessorNode | null>(null);
  const nextStartTimeRef = useRef<number>(0);
  const activeSourcesRef = useRef<AudioBufferSourceNode[]>([]);
  const micActiveRef = useRef(false);

  useEffect(() => {
    fetch('/api/gemini/voices')
      .then((r) => r.json())
      .then((data) => {
        if (Array.isArray(data.voices) && data.voices.length > 0) {
          setVoices(data.voices.slice(0, 12));
        }
      })
      .catch(() => {});

    return () => {
      disconnectSession();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function clearAudioQueue() {
    for (const src of activeSourcesRef.current) {
      try {
        src.stop();
      } catch {
        // Ignore stopped sources
      }
    }
    activeSourcesRef.current = [];
    if (outputCtxRef.current) {
      nextStartTimeRef.current = outputCtxRef.current.currentTime;
    }
  }

  function playPcm24kChunk(base64Audio: string) {
    const ctx = outputCtxRef.current;
    if (!ctx) return;
    if (ctx.state === 'suspended') {
      void ctx.resume();
    }
    const samples = base64ToFloat32(base64Audio);
    const buffer = ctx.createBuffer(1, samples.length, 24000);
    buffer.getChannelData(0).set(samples);

    const source = ctx.createBufferSource();
    source.buffer = buffer;
    source.connect(ctx.destination);

    const startAt = Math.max(ctx.currentTime, nextStartTimeRef.current);
    source.start(startAt);
    nextStartTimeRef.current = startAt + buffer.duration;
    activeSourcesRef.current.push(source);
    source.onended = () => {
      activeSourcesRef.current = activeSourcesRef.current.filter((s) => s !== source);
    };
  }

  function disconnectSession() {
    micActiveRef.current = false;
    setMicActive(false);
    setConnected(false);
    setConnecting(false);
    clearAudioQueue();

    if (processorRef.current) {
      processorRef.current.disconnect();
      processorRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
    if (inputCtxRef.current) {
      void inputCtxRef.current.close();
      inputCtxRef.current = null;
    }
    if (outputCtxRef.current) {
      void outputCtxRef.current.close();
      outputCtxRef.current = null;
    }
    if (wsRef.current) {
      wsRef.current.close();
      wsRef.current = null;
    }
  }

  async function startSession() {
    setConnecting(true);
    setError(null);
    setTranscripts([]);

    const inputCtx = new AudioContext({ sampleRate: 16000 });
    const outputCtx = new AudioContext({ sampleRate: 24000 });
    inputCtxRef.current = inputCtx;
    outputCtxRef.current = outputCtx;
    nextStartTimeRef.current = outputCtx.currentTime;

    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws/gemini-live?voice=${encodeURIComponent(selectedVoice)}`);
    wsRef.current = ws;

    ws.onmessage = (event) => {
      try {
        const msg = JSON.parse(event.data);
        if (msg.ready) {
          setConnected(true);
          setConnecting(false);
        }
        if (msg.error) {
          setError(msg.hint ? `${msg.error} — ${msg.hint}` : msg.error);
          setConnecting(false);
        }
        if (msg.audio) {
          playPcm24kChunk(msg.audio);
        }
        if (msg.interrupted) {
          clearAudioQueue();
        }
        if (msg.inputTranscript) {
          setTranscripts((prev) => [
            ...prev,
            { id: `u_${Date.now()}_${Math.random()}`, speaker: 'you', text: msg.inputTranscript },
          ]);
        }
        if (msg.outputTranscript) {
          setTranscripts((prev) => [
            ...prev,
            { id: `h_${Date.now()}_${Math.random()}`, speaker: 'host', text: msg.outputTranscript },
          ]);
        }
        if (msg.closed) {
          disconnectSession();
        }
      } catch {
        // Ignore parse failures
      }
    };

    ws.onerror = () => {
      setError('Unable to reach the Live Voice WebSocket.');
      setConnecting(false);
    };

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      streamRef.current = stream;
      const source = inputCtx.createMediaStreamSource(stream);
      const processor = inputCtx.createScriptProcessor(4096, 1, 1);
      processorRef.current = processor;
      source.connect(processor);
      processor.connect(inputCtx.destination);
      micActiveRef.current = true;
      setMicActive(true);

      processor.onaudioprocess = (e) => {
        if (!micActiveRef.current || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
        const base64 = pcmToBase64(e.inputBuffer.getChannelData(0));
        wsRef.current.send(JSON.stringify({ audio: base64 }));
      };
    } catch {
      micActiveRef.current = false;
      setMicActive(false);
      // User can still send text messages and receive real-time spoken 24kHz audio responses!
    }
  }

  function toggleMic() {
    micActiveRef.current = !micActiveRef.current;
    setMicActive(micActiveRef.current);
  }

  function sendTextTurn(e: React.FormEvent) {
    e.preventDefault();
    if (!textInput.trim() || !wsRef.current || wsRef.current.readyState !== WebSocket.OPEN) return;
    const text = textInput.trim();
    wsRef.current.send(JSON.stringify({ text }));
    setTranscripts((prev) => [...prev, { id: `t_${Date.now()}`, speaker: 'you', text }]);
    setTextInput('');
  }

  return (
    <div className="max-w-[1120px] mx-auto px-4 md:px-8 py-8 space-y-8">
      <div className="bg-[#111318] border border-white/10 rounded-2xl p-6 md:p-8 space-y-6">
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="space-y-1">
            <p className="text-xs font-semibold text-[#F59E0B]">Real-Time Voice Conversation · Gemini 4 Live</p>
            <h1 className="text-2xl md:text-3xl font-semibold text-white tracking-tight">
              Star Light Voice Co-Host
            </h1>
            <p className="text-sm text-zinc-400">
              Speak naturally in real time to brainstorm scripts, riff on video ideas, or chat while streaming.
            </p>
          </div>

          <div className="flex items-center gap-3">
            {!connected ? (
              <button
                type="button"
                onClick={() => void startSession()}
                disabled={connecting}
                className="min-h-[44px] px-5 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold flex items-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap shrink-0"
              >
                <Volume2 className="w-4 h-4" />
                <span>{connecting ? 'Connecting...' : 'Start Voice Session'}</span>
              </button>
            ) : (
              <>
                <button
                  type="button"
                  onClick={toggleMic}
                  className={`min-h-[44px] px-4 py-2.5 rounded-xl text-xs font-semibold flex items-center gap-2 border transition-colors ${
                    micActive
                      ? 'bg-[#181B22] border-[#F59E0B] text-[#F59E0B]'
                      : 'bg-[#181B22] border-white/15 text-zinc-300'
                  }`}
                >
                  {micActive ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
                  <span>{micActive ? 'Mic Live' : 'Mic Muted'}</span>
                </button>
                <button
                  type="button"
                  onClick={disconnectSession}
                  className="min-h-[44px] px-4 py-2.5 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-semibold flex items-center gap-2 transition-colors"
                >
                  <PhoneOff className="w-4 h-4" />
                  <span>End</span>
                </button>
              </>
            )}
          </div>
        </div>

        {/* Voice Selection */}
        <div className="space-y-2">
          <label htmlFor="voice-select" className="block text-xs font-medium text-zinc-400">
            Co-Host Voice Persona
          </label>
          <select
            id="voice-select"
            value={selectedVoice}
            disabled={connected}
            onChange={(e) => setSelectedVoice(e.target.value)}
            className="w-full md:w-80 min-h-[42px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white disabled:opacity-60"
          >
            {voices.map((v) => (
              <option key={v.id} value={v.id}>
                {v.displayName} {v.description ? `— ${v.description}` : ''}
              </option>
            ))}
          </select>
        </div>

        {error && (
          <div className="p-4 rounded-xl bg-red-500/10 border border-red-500/25 text-xs text-red-300 leading-relaxed">
            {error}
          </div>
        )}

        {/* Live Transcript Feed */}
        <div className="h-[340px] bg-[#08090C] border border-white/8 rounded-xl p-4 overflow-y-auto space-y-3">
          {transcripts.length === 0 ? (
            <div className="h-full flex flex-col items-center justify-center text-center space-y-2">
              <Volume2 className="w-8 h-8 text-zinc-600" />
              <p className="text-sm text-zinc-300">
                {connected
                  ? 'Listening — speak into your microphone or type a message below.'
                  : 'Click Start Voice Session to open a real-time spoken conversation.'}
              </p>
            </div>
          ) : (
            transcripts.map((entry) => (
              <div
                key={entry.id}
                className={`p-3 rounded-xl max-w-[85%] text-sm leading-relaxed ${
                  entry.speaker === 'you'
                    ? 'ml-auto bg-[#181B22] border border-white/10 text-white'
                    : 'mr-auto bg-[#F59E0B]/12 border border-[#F59E0B]/25 text-zinc-100'
                }`}
              >
                <p className="text-[11px] font-semibold text-zinc-400 mb-1">
                  {entry.speaker === 'you' ? 'You' : `${selectedVoice} · Live`}
                </p>
                <p>{entry.text}</p>
              </div>
            ))
          )}
        </div>

        {/* Text Prompt Fallback during Live Session */}
        <form onSubmit={sendTextTurn} className="flex gap-2">
          <input
            type="text"
            value={textInput}
            disabled={!connected}
            onChange={(e) => setTextInput(e.target.value)}
            placeholder={connected ? 'Type a follow-up to hear spoken reply...' : 'Start voice session to chat...'}
            className="flex-1 min-h-[42px] px-4 py-2 rounded-xl bg-[#08090C] border border-white/10 text-sm text-white placeholder:text-zinc-500 disabled:opacity-50"
          />
          <button
            type="submit"
            disabled={!connected || !textInput.trim()}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-xs font-semibold flex items-center gap-1.5 disabled:opacity-50"
          >
            <Send className="w-3.5 h-3.5" />
            <span>Send</span>
          </button>
        </form>
      </div>
    </div>
  );
};
