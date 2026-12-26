import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Cat,
  CircleDot,
  Gamepad2,
  Grid2X2,
  HelpCircle,
  RotateCcw,
  Volume2,
  VolumeX,
} from 'lucide-react';

type PlayableGameId = '2048' | 'magic-cat' | 'hole-io' | 'trivia-crack';
type GameState = 'TITLE_MENU' | 'PLAYING' | 'GAME_OVER';

const HIGH_SCORES_KEY = 'starlight_playables_highscores_v1';

function loadBestScores(): Record<PlayableGameId, number> {
  try {
    const raw = localStorage.getItem(HIGH_SCORES_KEY);
    if (raw) return JSON.parse(raw) as Record<PlayableGameId, number>;
  } catch {
    // Ignore storage issues
  }
  return { '2048': 0, 'magic-cat': 0, 'hole-io': 0, 'trivia-crack': 0 };
}

function saveBestScore(gameId: PlayableGameId, score: number) {
  try {
    const prev = loadBestScores();
    if (score > (prev[gameId] || 0)) {
      localStorage.setItem(HIGH_SCORES_KEY, JSON.stringify({ ...prev, [gameId]: score }));
    }
  } catch {
    // Ignore storage issues
  }
}

function playBeep(freq: number, durationMs: number, enabled: boolean, type: OscillatorType = 'sine') {
  if (!enabled || typeof window === 'undefined') return;
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + durationMs / 1000);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + durationMs / 1000);
    window.setTimeout(() => ctx.close().catch(() => {}), durationMs + 50);
  } catch {
    // Ignore audio context blocks
  }
}

// ============================================================================
// 1. 2048 FUSION
// ============================================================================
function createInitial2048Board(): number[][] {
  const board = Array.from({ length: 4 }, () => [0, 0, 0, 0]);
  spawn2048Tile(board);
  spawn2048Tile(board);
  return board;
}

function spawn2048Tile(board: number[][]) {
  const empty: Array<[number, number]> = [];
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (board[r][c] === 0) empty.push([r, c]);
    }
  }
  if (empty.length === 0) return;
  const [r, c] = empty[Math.floor(Math.random() * empty.length)];
  board[r][c] = Math.random() < 0.85 ? 2 : 4;
}

function slideRowLeft(row: number[]): { row: number[]; gained: number } {
  const compact = row.filter((x) => x !== 0);
  const out: number[] = [];
  let gained = 0;
  for (let i = 0; i < compact.length; i++) {
    if (i + 1 < compact.length && compact[i] === compact[i + 1]) {
      const merged = compact[i] * 2;
      out.push(merged);
      gained += merged;
      i++;
    } else {
      out.push(compact[i]);
    }
  }
  while (out.length < 4) out.push(0);
  return { row: out, gained };
}

function hasMovesLeft(board: number[][]): boolean {
  for (let r = 0; r < 4; r++) {
    for (let c = 0; c < 4; c++) {
      if (board[r][c] === 0) return true;
      if (r < 3 && board[r][c] === board[r + 1][c]) return true;
      if (c < 3 && board[r][c] === board[r][c + 1]) return true;
    }
  }
  return false;
}

const TILE_COLORS: Record<number, string> = {
  0: 'bg-[#0D1017] text-transparent border-white/5',
  2: 'bg-[#1D2432] text-white border-white/10',
  4: 'bg-[#263145] text-white border-white/15',
  8: 'bg-[#B45309] text-white border-[#F59E0B]/40',
  16: 'bg-[#D97706] text-black border-[#FBBF24]/50',
  32: 'bg-[#F59E0B] text-black border-[#FDE68A]/60',
  64: 'bg-[#EA580C] text-white border-orange-300/40',
  128: 'bg-[#E11D48] text-white border-rose-300/40',
  256: 'bg-[#2563EB] text-white border-blue-300/40',
  512: 'bg-[#059669] text-white border-emerald-300/40',
  1024: 'bg-[#7C3AED] text-white border-violet-300/40',
  2048: 'bg-white text-black border-[#F59E0B]',
};

const Game2048Fusion: React.FC<{
  soundOn: boolean;
  onReportBest: (score: number) => void;
}> = ({ soundOn, onReportBest }) => {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [board, setBoard] = useState<number[][]>(() => createInitial2048Board());
  const [score, setScore] = useState(0);

  function startNew() {
    setBoard(createInitial2048Board());
    setScore(0);
    setGameState('PLAYING');
  }

  const move = useCallback(
    (dir: 'left' | 'right' | 'up' | 'down') => {
      if (gameState !== 'PLAYING') return;
      const clone = board.map((r) => [...r]);
      let changed = false;
      let totalGained = 0;

      const applyTransform = (getLine: (i: number) => number[], setLine: (i: number, line: number[]) => void) => {
        for (let i = 0; i < 4; i++) {
          const line = getLine(i);
          const { row, gained } = slideRowLeft(line);
          if (row.some((v, idx) => v !== line[idx])) changed = true;
          totalGained += gained;
          setLine(i, row);
        }
      };

      if (dir === 'left') {
        applyTransform((r) => clone[r], (r, row) => { clone[r] = row; });
      } else if (dir === 'right') {
        applyTransform((r) => [...clone[r]].reverse(), (r, row) => { clone[r] = [...row].reverse(); });
      } else if (dir === 'up') {
        applyTransform(
          (c) => [clone[0][c], clone[1][c], clone[2][c], clone[3][c]],
          (c, row) => {
            for (let r = 0; r < 4; r++) clone[r][c] = row[r];
          }
        );
      } else {
        applyTransform(
          (c) => [clone[3][c], clone[2][c], clone[1][c], clone[0][c]],
          (c, row) => {
            const rev = [...row].reverse();
            for (let r = 0; r < 4; r++) clone[r][c] = rev[r];
          }
        );
      }

      if (!changed) return;
      spawn2048Tile(clone);
      const nextScore = score + totalGained;
      setBoard(clone);
      setScore(nextScore);
      onReportBest(nextScore);
      playBeep(totalGained > 0 ? 520 : 280, 70, soundOn);
      if (!hasMovesLeft(clone)) {
        setGameState('GAME_OVER');
      }
    },
    [board, gameState, onReportBest, score, soundOn]
  );

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (gameState !== 'PLAYING') return;
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement) return;
      if (e.key === 'ArrowLeft' || e.key === 'a') { e.preventDefault(); move('left'); }
      else if (e.key === 'ArrowRight' || e.key === 'd') { e.preventDefault(); move('right'); }
      else if (e.key === 'ArrowUp' || e.key === 'w') { e.preventDefault(); move('up'); }
      else if (e.key === 'ArrowDown' || e.key === 's') { e.preventDefault(); move('down'); }
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gameState, move]);

  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <div className="text-xs text-zinc-400">
          Slide matching numbers with Arrow keys, WASD, or directional buttons.
        </div>
        <div className="flex items-center gap-4 text-sm font-mono tabular-nums">
          <span className="text-white">Score: {score}</span>
          <button
            type="button"
            onClick={startNew}
            className="min-h-[38px] px-3 py-1.5 rounded-lg bg-white/8 hover:bg-white/15 text-white text-xs font-sans font-medium flex items-center gap-1.5"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>Restart</span>
          </button>
        </div>
      </div>

      {gameState === 'TITLE_MENU' ? (
        <div className="max-w-md mx-auto py-12 text-center space-y-4">
          <h3 className="text-2xl font-semibold text-white">2048 Fusion</h3>
          <p className="text-sm text-zinc-400">
            Combine matching numbered tiles on a 4x4 grid to reach 2048 and push your high score.
          </p>
          <button
            type="button"
            onClick={startNew}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
          >
            Start Game
          </button>
        </div>
      ) : (
        <div className="max-w-sm mx-auto space-y-4">
          <div className="relative p-3 rounded-2xl bg-[#08090C] border border-white/10 grid grid-cols-4 gap-2.5">
            {board.flatMap((row, r) =>
              row.map((val, c) => (
                <div
                  key={`${r}-${c}`}
                  className={`aspect-square rounded-xl border flex items-center justify-center font-mono font-bold text-xl tabular-nums transition-transform duration-150 ${
                    TILE_COLORS[val] || 'bg-[#F59E0B] text-black border-white/30'
                  }`}
                >
                  {val > 0 ? val : ''}
                </div>
              ))
            )}

            {gameState === 'GAME_OVER' && (
              <div className="absolute inset-0 bg-black/80 backdrop-blur-sm rounded-2xl flex flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-lg font-semibold text-white">No Moves Left</p>
                <p className="text-sm font-mono text-[#F59E0B] tabular-nums">Final Score: {score}</p>
                <button
                  type="button"
                  onClick={startNew}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
                >
                  Play Again
                </button>
              </div>
            )}
          </div>

          {/* Touch / Click D-Pad */}
          <div className="flex flex-col items-center gap-1.5">
            <button
              type="button"
              onClick={() => move('up')}
              aria-label="Slide Up"
              className="min-h-[44px] min-w-[56px] rounded-xl bg-[#181B22] border border-white/10 hover:border-[#F59E0B] flex items-center justify-center text-white"
            >
              <ArrowUp className="w-4 h-4" />
            </button>
            <div className="flex gap-1.5">
              <button
                type="button"
                onClick={() => move('left')}
                aria-label="Slide Left"
                className="min-h-[44px] min-w-[56px] rounded-xl bg-[#181B22] border border-white/10 hover:border-[#F59E0B] flex items-center justify-center text-white"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => move('down')}
                aria-label="Slide Down"
                className="min-h-[44px] min-w-[56px] rounded-xl bg-[#181B22] border border-white/10 hover:border-[#F59E0B] flex items-center justify-center text-white"
              >
                <ArrowDown className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => move('right')}
                aria-label="Slide Right"
                className="min-h-[44px] min-w-[56px] rounded-xl bg-[#181B22] border border-white/10 hover:border-[#F59E0B] flex items-center justify-center text-white"
              >
                <ArrowRight className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 2. MAGIC CAT ACADEMY (Canvas Spell-Casting Ghost Defense)
// ============================================================================
type SpellGlyph = '—' | '|' | '^' | 'Z';
const SPELLS: Array<{ glyph: SpellGlyph; label: string; color: string; key: string }> = [
  { glyph: '—', label: 'Horizontal', color: '#F59E0B', key: '1' },
  { glyph: '|', label: 'Vertical', color: '#38BDF8', key: '2' },
  { glyph: '^', label: 'Chevron', color: '#A78BFA', key: '3' },
  { glyph: 'Z', label: 'Bolt', color: '#34D399', key: '4' },
];

interface GhostUnit {
  id: number;
  x: number;
  y: number;
  speed: number;
  runes: SpellGlyph[];
}

const GameMagicCatAcademy: React.FC<{
  soundOn: boolean;
  onReportBest: (score: number) => void;
}> = ({ soundOn, onReportBest }) => {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [hp, setHp] = useState(3);
  const [wave, setWave] = useState(1);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const ghostsRef = useRef<GhostUnit[]>([]);
  const scoreRef = useRef(0);
  const hpRef = useRef(3);
  const waveRef = useRef(1);
  const nextIdRef = useRef(1);
  const strokeRef = useRef<Array<{ x: number; y: number }>>([]);
  const drawingRef = useRef(false);
  const burstMsgRef = useRef<{ glyph: SpellGlyph; expires: number } | null>(null);

  const castSpell = useCallback(
    (glyph: SpellGlyph) => {
      if (gameState !== 'PLAYING') return;
      let hitAny = false;
      const survivors: GhostUnit[] = [];
      let pointsEarned = 0;

      for (const g of ghostsRef.current) {
        if (g.runes[0] === glyph) {
          hitAny = true;
          g.runes.shift();
          if (g.runes.length === 0) {
            pointsEarned += 100;
          } else {
            pointsEarned += 25;
            survivors.push(g);
          }
        } else {
          survivors.push(g);
        }
      }

      ghostsRef.current = survivors;
      burstMsgRef.current = { glyph, expires: Date.now() + 250 };

      if (hitAny) {
        scoreRef.current += pointsEarned;
        setScore(scoreRef.current);
        onReportBest(scoreRef.current);
        waveRef.current = 1 + Math.floor(scoreRef.current / 500);
        setWave(waveRef.current);
        playBeep(660, 80, soundOn, 'triangle');
      } else {
        playBeep(180, 60, soundOn);
      }
    },
    [gameState, onReportBest, soundOn]
  );

  function startGame() {
    ghostsRef.current = [];
    scoreRef.current = 0;
    hpRef.current = 3;
    waveRef.current = 1;
    setScore(0);
    setHp(3);
    setWave(1);
    setGameState('PLAYING');
  }

  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (gameState !== 'PLAYING') return;
      if (e.key === '1') castSpell('—');
      else if (e.key === '2') castSpell('|');
      else if (e.key === '3') castSpell('^');
      else if (e.key === '4') castSpell('Z');
    }
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [gameState, castSpell]);

  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    let raf = 0;
    let lastTime = performance.now();
    let spawnAccum = 1100;

    function spawnGhost(width: number, height: number) {
      const edge = Math.floor(Math.random() * 4);
      let x = 0;
      let y = 0;
      if (edge === 0) { x = Math.random() * width; y = -20; }
      else if (edge === 1) { x = width + 20; y = Math.random() * height; }
      else if (edge === 2) { x = Math.random() * width; y = height + 20; }
      else { x = -20; y = Math.random() * height; }

      const count = waveRef.current >= 3 ? 2 : 1;
      const runes: SpellGlyph[] = [];
      for (let i = 0; i < count; i++) {
        runes.push(SPELLS[Math.floor(Math.random() * SPELLS.length)].glyph);
      }

      ghostsRef.current.push({
        id: nextIdRef.current++,
        x,
        y,
        speed: 44 + waveRef.current * 8 + Math.random() * 14,
        runes,
      });
    }

    function loop(now: number) {
      const dt = Math.min(0.05, (now - lastTime) / 1000);
      lastTime = now;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const W = canvas.width;
      const H = canvas.height;
      const cx = W / 2;
      const cy = H / 2;

      spawnAccum += dt * 1000;
      const interval = Math.max(700, 1700 - waveRef.current * 140);
      if (spawnAccum >= interval) {
        spawnAccum = 0;
        spawnGhost(W, H);
      }

      // Move ghosts toward Momo at center
      const remaining: GhostUnit[] = [];
      for (const g of ghostsRef.current) {
        const dx = cx - g.x;
        const dy = cy - g.y;
        const dist = Math.hypot(dx, dy) || 1;
        g.x += (dx / dist) * g.speed * dt;
        g.y += (dy / dist) * g.speed * dt;

        if (dist < 28) {
          hpRef.current = Math.max(0, hpRef.current - 1);
          setHp(hpRef.current);
          playBeep(140, 150, soundOn, 'sawtooth');
          if (hpRef.current <= 0) {
            setGameState('GAME_OVER');
            return;
          }
        } else {
          remaining.push(g);
        }
      }
      ghostsRef.current = remaining;

      // Render arena
      ctx.fillStyle = '#0A0D16';
      ctx.fillRect(0, 0, W, H);

      // Magic circle around Momo
      ctx.strokeStyle = 'rgba(245, 158, 11, 0.25)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(cx, cy, 42, 0, Math.PI * 2);
      ctx.stroke();

      // Wizard Cat Momo
      ctx.fillStyle = '#1E293B';
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#F59E0B';
      ctx.beginPath();
      ctx.moveTo(cx - 12, cy - 12);
      ctx.lineTo(cx, cy - 30);
      ctx.lineTo(cx + 12, cy - 12);
      ctx.closePath();
      ctx.fill();

      // Spell flash
      if (burstMsgRef.current && Date.now() < burstMsgRef.current.expires) {
        ctx.fillStyle = 'rgba(245, 158, 11, 0.9)';
        ctx.font = 'bold 20px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(burstMsgRef.current.glyph, cx, cy - 46);
      }

      // Ghosts & Runes
      for (const g of ghostsRef.current) {
        ctx.fillStyle = '#E2E8F0';
        ctx.beginPath();
        ctx.arc(g.x, g.y, 14, 0, Math.PI * 2);
        ctx.fill();

        const runeBar = g.runes.join(' ');
        ctx.fillStyle = '#08090C';
        ctx.fillRect(g.x - 18, g.y - 34, 36, 18);
        ctx.strokeStyle = 'rgba(255,255,255,0.25)';
        ctx.strokeRect(g.x - 18, g.y - 34, 36, 18);

        const headColor = SPELLS.find((s) => s.glyph === g.runes[0])?.color || '#FFFFFF';
        ctx.fillStyle = headColor;
        ctx.font = 'bold 13px monospace';
        ctx.textAlign = 'center';
        ctx.fillText(runeBar, g.x, g.y - 21);
      }

      // Draw active pointer wand stroke
      if (strokeRef.current.length > 1) {
        ctx.strokeStyle = '#F59E0B';
        ctx.lineWidth = 3;
        ctx.beginPath();
        ctx.moveTo(strokeRef.current[0].x, strokeRef.current[0].y);
        for (let i = 1; i < strokeRef.current.length; i++) {
          ctx.lineTo(strokeRef.current[i].x, strokeRef.current[i].y);
        }
        ctx.stroke();
      }

      raf = requestAnimationFrame(loop);
    }

    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [gameState, soundOn]);

  function recognizeDrawnStroke(pts: Array<{ x: number; y: number }>) {
    if (pts.length < 4) return;
    let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;
    for (const p of pts) {
      if (p.x < minX) minX = p.x;
      if (p.x > maxX) maxX = p.x;
      if (p.y < minY) minY = p.y;
      if (p.y > maxY) maxY = p.y;
    }
    const w = maxX - minX;
    const h = maxY - minY;
    if (w < 12 && h < 12) return;
    if (w > h * 2.2) castSpell('—');
    else if (h > w * 2.2) castSpell('|');
    else {
      // Distinguish chevron ^ vs Z by horizontal direction reversals
      let flips = 0;
      let prevDx = 0;
      for (let i = 1; i < pts.length; i++) {
        const dx = pts[i].x - pts[i - 1].x;
        if (Math.abs(dx) > 2) {
          if (prevDx !== 0 && Math.sign(dx) !== Math.sign(prevDx)) flips++;
          prevDx = dx;
        }
      }
      castSpell(flips >= 2 ? 'Z' : '^');
    }
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
        <span className="text-zinc-300">
          HP: {hp}/3 · Wave {wave} · Score: {score}
        </span>
        <span className="text-zinc-400 font-sans">
          Draw shapes on the arena OR tap/press keys 1–4 matching ghost runes.
        </span>
      </div>

      {gameState === 'TITLE_MENU' ? (
        <div className="max-w-md mx-auto py-12 text-center space-y-4">
          <h3 className="text-2xl font-semibold text-white">Magic Cat Academy</h3>
          <p className="text-sm text-zinc-400">
            Protect the library as Momo the wizard cat. Cast matching spell glyphs to banish incoming ghosts.
          </p>
          <button
            type="button"
            onClick={startGame}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
          >
            Start Game
          </button>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#0A0D16]">
            <canvas
              ref={canvasRef}
              width={640}
              height={340}
              onPointerDown={(e) => {
                const rect = e.currentTarget.getBoundingClientRect();
                drawingRef.current = true;
                strokeRef.current = [
                  {
                    x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
                    y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
                  },
                ];
              }}
              onPointerMove={(e) => {
                if (!drawingRef.current) return;
                const rect = e.currentTarget.getBoundingClientRect();
                strokeRef.current.push({
                  x: ((e.clientX - rect.left) / rect.width) * e.currentTarget.width,
                  y: ((e.clientY - rect.top) / rect.height) * e.currentTarget.height,
                });
              }}
              onPointerUp={() => {
                if (!drawingRef.current) return;
                drawingRef.current = false;
                recognizeDrawnStroke(strokeRef.current);
                strokeRef.current = [];
              }}
              className="w-full h-[320px] object-contain cursor-crosshair touch-none block"
            />

            {gameState === 'GAME_OVER' && (
              <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 text-center">
                <p className="text-lg font-semibold text-white">The Ghosts Overwhelmed the Library</p>
                <p className="text-sm font-mono text-[#F59E0B] tabular-nums">
                  Wave {wave} · Final Score: {score}
                </p>
                <button
                  type="button"
                  onClick={startGame}
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
                >
                  Play Again
                </button>
              </div>
            )}
          </div>

          <div className="grid grid-cols-4 gap-2">
            {SPELLS.map((sp) => (
              <button
                key={sp.glyph}
                type="button"
                onClick={() => castSpell(sp.glyph)}
                className="min-h-[48px] px-3 py-2 rounded-xl bg-[#08090C] border border-white/10 hover:border-[#F59E0B] flex items-center justify-center gap-2 text-sm font-mono text-white transition-colors"
              >
                <span style={{ color: sp.color }} className="text-lg font-bold">
                  {sp.glyph}
                </span>
                <span className="text-xs font-sans text-zinc-400">[{sp.key}]</span>
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 3. HOLE.IO (Canvas Swallow & Grow Blitz)
// ============================================================================
interface ArenaProp {
  x: number;
  y: number;
  size: number;
  points: number;
  color: string;
}

const GameHoleIo: React.FC<{
  soundOn: boolean;
  onReportBest: (score: number) => void;
}> = ({ soundOn, onReportBest }) => {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [score, setScore] = useState(0);
  const [timeLeft, setTimeLeft] = useState(40);
  const [radiusDisplay, setRadiusDisplay] = useState(18);

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const playerRef = useRef({ x: 320, y: 170, radius: 18, tx: 320, ty: 170 });
  const propsRef = useRef<ArenaProp[]>([]);
  const scoreRef = useRef(0);

  function seedProps(W: number, H: number): ArenaProp[] {
    const items: ArenaProp[] = [];
    const tiers = [
      { size: 6, points: 10, color: '#F59E0B', count: 28 },
      { size: 12, points: 25, color: '#38BDF8', count: 16 },
      { size: 22, points: 60, color: '#10B981', count: 10 },
      { size: 34, points: 140, color: '#F43F5E', count: 6 },
    ];
    for (const tier of tiers) {
      for (let i = 0; i < tier.count; i++) {
        items.push({
          x: 24 + Math.random() * (W - 48),
          y: 24 + Math.random() * (H - 48),
          size: tier.size,
          points: tier.points,
          color: tier.color,
        });
      }
    }
    return items;
  }

  function startGame() {
    playerRef.current = { x: 320, y: 170, radius: 18, tx: 320, ty: 170 };
    propsRef.current = seedProps(640, 340);
    scoreRef.current = 0;
    setScore(0);
    setTimeLeft(40);
    setRadiusDisplay(18);
    setGameState('PLAYING');
  }

  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    const timer = window.setInterval(() => {
      setTimeLeft((t) => {
        if (t <= 1) {
          setGameState('GAME_OVER');
          return 0;
        }
        return t - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [gameState]);

  useEffect(() => {
    if (gameState !== 'PLAYING') return;
    let raf = 0;
    const keys = new Set<string>();
    const onDown = (e: KeyboardEvent) => keys.add(e.key.toLowerCase());
    const onUp = (e: KeyboardEvent) => keys.delete(e.key.toLowerCase());
    window.addEventListener('keydown', onDown);
    window.addEventListener('keyup', onUp);

    function tick() {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const p = playerRef.current;
      const kbSpeed = 3.2;
      if (keys.has('arrowleft') || keys.has('a')) p.tx = Math.max(20, p.x - kbSpeed * 6);
      if (keys.has('arrowright') || keys.has('d')) p.tx = Math.min(canvas.width - 20, p.x + kbSpeed * 6);
      if (keys.has('arrowup') || keys.has('w')) p.ty = Math.max(20, p.y - kbSpeed * 6);
      if (keys.has('arrowdown') || keys.has('s')) p.ty = Math.min(canvas.height - 20, p.y + kbSpeed * 6);

      p.x += (p.tx - p.x) * 0.14;
      p.y += (p.ty - p.y) * 0.14;

      const remaining: ArenaProp[] = [];
      for (const item of propsRef.current) {
        const dist = Math.hypot(item.x - p.x, item.y - p.y);
        if (dist < p.radius && p.radius >= item.size + 3) {
          p.radius = Math.min(62, p.radius + item.size * 0.085);
          scoreRef.current += item.points;
          setScore(scoreRef.current);
          setRadiusDisplay(Math.round(p.radius));
          onReportBest(scoreRef.current);
          playBeep(300 + item.points * 2, 55, soundOn);
        } else {
          remaining.push(item);
        }
      }
      propsRef.current = remaining;
      if (propsRef.current.length < 18) {
        propsRef.current.push(...seedProps(canvas.width, canvas.height).slice(0, 12));
      }

      // Draw city floor
      ctx.fillStyle = '#0B101B';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      ctx.strokeStyle = 'rgba(255,255,255,0.04)';
      ctx.lineWidth = 1;
      for (let gx = 0; gx < canvas.width; gx += 40) {
        ctx.beginPath(); ctx.moveTo(gx, 0); ctx.lineTo(gx, canvas.height); ctx.stroke();
      }
      for (let gy = 0; gy < canvas.height; gy += 40) {
        ctx.beginPath(); ctx.moveTo(0, gy); ctx.lineTo(canvas.width, gy); ctx.stroke();
      }

      // Props
      for (const item of propsRef.current) {
        ctx.fillStyle = item.color;
        ctx.beginPath();
        ctx.roundRect(item.x - item.size / 2, item.y - item.size / 2, item.size, item.size, 4);
        ctx.fill();
      }

      // Player black hole
      ctx.fillStyle = '#000000';
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.radius, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#F59E0B';
      ctx.lineWidth = 3;
      ctx.stroke();

      raf = requestAnimationFrame(tick);
    }

    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.removeEventListener('keydown', onDown);
      window.removeEventListener('keyup', onUp);
    };
  }, [gameState, onReportBest, soundOn]);

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-mono tabular-nums">
        <span className="text-zinc-300">
          Time: {timeLeft}s · Radius: {radiusDisplay}px · Score: {score}
        </span>
        <span className="text-zinc-400 font-sans">
          Move your pointer or use Arrow/WASD keys to swallow smaller city blocks.
        </span>
      </div>

      {gameState === 'TITLE_MENU' ? (
        <div className="max-w-md mx-auto py-12 text-center space-y-4">
          <h3 className="text-2xl font-semibold text-white">Hole.io</h3>
          <p className="text-sm text-zinc-400">
            Absorb smaller props to grow your void so you can swallow larger structures before the 40s clock runs out.
          </p>
          <button
            type="button"
            onClick={startGame}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
          >
            Start Game
          </button>
        </div>
      ) : (
        <div className="relative rounded-2xl overflow-hidden border border-white/10 bg-[#0B101B]">
          <canvas
            ref={canvasRef}
            width={640}
            height={340}
            onPointerMove={(e) => {
              const rect = e.currentTarget.getBoundingClientRect();
              playerRef.current.tx = ((e.clientX - rect.left) / rect.width) * e.currentTarget.width;
              playerRef.current.ty = ((e.clientY - rect.top) / rect.height) * e.currentTarget.height;
            }}
            className="w-full h-[320px] object-contain cursor-none touch-none block"
          />

          {gameState === 'GAME_OVER' && (
            <div className="absolute inset-0 bg-black/80 backdrop-blur-sm flex flex-col items-center justify-center gap-3 p-6 text-center">
              <p className="text-lg font-semibold text-white">Time Up</p>
              <p className="text-sm font-mono text-[#F59E0B] tabular-nums">
                Final Score: {score} · Peak Radius: {radiusDisplay}px
              </p>
              <button
                type="button"
                onClick={startGame}
                className="min-h-[42px] px-5 py-2 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
              >
                Play Again
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
};

// ============================================================================
// 4. TRIVIA CRACK
// ============================================================================
const TRIVIA_BANK = [
  {
    category: 'Science',
    question: 'Which planet in our solar system rotates on its side at nearly 98 degrees?',
    options: ['Uranus', 'Neptune', 'Venus', 'Saturn'],
    answerIndex: 0,
  },
  {
    category: 'Art',
    question: 'Which Dutch artist painted "The Night Watch" in 1642?',
    options: ['Johannes Vermeer', 'Rembrandt van Rijn', 'Vincent van Gogh', 'Frans Hals'],
    answerIndex: 1,
  },
  {
    category: 'Geography',
    question: 'Which river passes through the most sovereign countries?',
    options: ['Nile', 'Amazon', 'Danube', 'Mekong'],
    answerIndex: 2,
  },
  {
    category: 'Entertainment',
    question: 'Which studio created the animated film "Spirited Away"?',
    options: ['Kyoto Animation', 'Pixar', 'Studio Ghibli', 'Cartoon Saloon'],
    answerIndex: 2,
  },
  {
    category: 'History',
    question: 'In what year was the Rosetta Stone discovered in Egypt?',
    options: ['1799', '1842', '1905', '1751'],
    answerIndex: 0,
  },
  {
    category: 'Sports',
    question: 'How many minutes is a regulation basketball quarter in the NBA?',
    options: ['10 minutes', '12 minutes', '15 minutes', '8 minutes'],
    answerIndex: 1,
  },
];

const GameTriviaCrack: React.FC<{
  soundOn: boolean;
  onReportBest: (score: number) => void;
}> = ({ soundOn, onReportBest }) => {
  const [gameState, setGameState] = useState<GameState>('TITLE_MENU');
  const [idx, setIdx] = useState(0);
  const [score, setScore] = useState(0);
  const [streak, setStreak] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);

  function startGame() {
    setIdx(0);
    setScore(0);
    setStreak(0);
    setPicked(null);
    setGameState('PLAYING');
  }

  const current = TRIVIA_BANK[idx];

  function chooseOption(optIdx: number) {
    if (picked !== null) return;
    setPicked(optIdx);
    const correct = optIdx === current.answerIndex;
    if (correct) {
      const nextStreak = streak + 1;
      const nextScore = score + 100 + streak * 25;
      setStreak(nextStreak);
      setScore(nextScore);
      onReportBest(nextScore);
      playBeep(720, 90, soundOn, 'triangle');
    } else {
      setStreak(0);
      playBeep(190, 120, soundOn, 'sawtooth');
    }

    window.setTimeout(() => {
      if (idx + 1 >= TRIVIA_BANK.length) {
        setGameState('GAME_OVER');
      } else {
        setIdx((i) => i + 1);
        setPicked(null);
      }
    }, 950);
  }

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between text-xs font-mono tabular-nums text-zinc-300">
        <span>
          Question {Math.min(idx + 1, TRIVIA_BANK.length)}/{TRIVIA_BANK.length} · Streak: {streak} · Score: {score}
        </span>
      </div>

      {gameState === 'TITLE_MENU' ? (
        <div className="max-w-md mx-auto py-12 text-center space-y-4">
          <h3 className="text-2xl font-semibold text-white">Trivia Crack</h3>
          <p className="text-sm text-zinc-400">
            Test your streak across Science, Art, Geography, Entertainment, History, and Sports.
          </p>
          <button
            type="button"
            onClick={startGame}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
          >
            Start Game
          </button>
        </div>
      ) : gameState === 'GAME_OVER' ? (
        <div className="max-w-md mx-auto py-12 text-center space-y-4">
          <h3 className="text-xl font-semibold text-white">Round Complete</h3>
          <p className="text-sm font-mono text-[#F59E0B] tabular-nums">Final Score: {score}</p>
          <button
            type="button"
            onClick={startGame}
            className="min-h-[44px] px-6 py-2.5 rounded-xl bg-[#F59E0B] hover:bg-[#FBBF24] text-black text-sm font-semibold"
          >
            Play Again
          </button>
        </div>
      ) : (
        <div className="max-w-xl mx-auto p-6 rounded-2xl bg-[#08090C] border border-white/10 space-y-5">
          <div className="text-xs font-medium text-[#F59E0B]">{current.category}</div>
          <h3 className="text-lg font-semibold text-white leading-snug">{current.question}</h3>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            {current.options.map((opt, oIdx) => {
              const isPicked = picked === oIdx;
              const isCorrect = oIdx === current.answerIndex;
              let btnClass = 'bg-[#111318] border-white/10 text-white hover:border-[#F59E0B]';
              if (picked !== null) {
                if (isCorrect) btnClass = 'bg-emerald-500/20 border-emerald-400 text-emerald-200';
                else if (isPicked) btnClass = 'bg-red-500/20 border-red-400 text-red-200';
                else btnClass = 'bg-[#111318] border-white/5 text-zinc-500';
              }
              return (
                <button
                  key={opt}
                  type="button"
                  disabled={picked !== null}
                  onClick={() => chooseOption(oIdx)}
                  className={`min-h-[48px] px-4 py-3 rounded-xl border text-left text-sm font-medium transition-colors ${btnClass}`}
                >
                  {opt}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};

// ============================================================================
// MAIN ARCADE WING HUB
// ============================================================================
const PLAYABLE_CABINETS: Array<{
  id: PlayableGameId;
  title: string;
  genre: string;
  summary: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  {
    id: '2048',
    title: '2048 Fusion',
    genre: 'Puzzle',
    summary: 'Slide and merge matching tiles to climb toward 2048.',
    icon: Grid2X2,
  },
  {
    id: 'magic-cat',
    title: 'Magic Cat Academy',
    genre: 'Arcade',
    summary: 'Cast matching spell runes as Momo to banish incoming ghosts.',
    icon: Cat,
  },
  {
    id: 'hole-io',
    title: 'Hole.io',
    genre: 'Action',
    summary: 'Absorb city props to grow your void in a 40-second blitz.',
    icon: CircleDot,
  },
  {
    id: 'trivia-crack',
    title: 'Trivia Crack',
    genre: 'Trivia',
    summary: 'Build streaks across six rapid-fire knowledge categories.',
    icon: HelpCircle,
  },
];

export const PlayablesArcade: React.FC = () => {
  const [selected, setSelected] = useState<PlayableGameId>('2048');
  const [soundOn, setSoundOn] = useState(true);
  const [bestScores, setBestScores] = useState<Record<PlayableGameId, number>>(() => loadBestScores());

  function handleReportBest(gameId: PlayableGameId, score: number) {
    saveBestScore(gameId, score);
    setBestScores((prev) => (score > (prev[gameId] || 0) ? { ...prev, [gameId]: score } : prev));
  }

  return (
    <div className="max-w-[1440px] mx-auto px-4 md:px-8 py-8 space-y-8">
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 border-b border-white/10 pb-6">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2">
            <Gamepad2 className="w-6 h-6 text-[#F59E0B]" />
            <h1 className="text-3xl font-semibold text-white tracking-tight">Playables Arcade</h1>
          </div>
          <p className="text-sm text-zinc-400 max-w-2xl">
            Curated mini-game hub alongside the human video feed, featuring confirmed favorites like 2048 Fusion, Magic Cat Academy, Hole.io, and Trivia Crack. The full YouTube Playables catalog is not exported as one static list.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSoundOn((s) => !s)}
          className="min-h-[40px] px-4 py-2 rounded-xl bg-[#111318] border border-white/10 hover:border-white/25 text-xs font-medium text-white flex items-center gap-2 self-start lg:self-auto whitespace-nowrap shrink-0"
        >
          {soundOn ? <Volume2 className="w-4 h-4 text-[#F59E0B]" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
          <span>{soundOn ? 'Arcade Sound On' : 'Arcade Sound Muted'}</span>
        </button>
      </div>

      {/* Confirmed Playables Shelf */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {PLAYABLE_CABINETS.map((game) => {
          const Icon = game.icon;
          const active = selected === game.id;
          return (
            <button
              key={game.id}
              type="button"
              onClick={() => setSelected(game.id)}
              className={`p-5 rounded-2xl border text-left space-y-3 transition-colors ${
                active
                  ? 'bg-[#151922] border-[#F59E0B]'
                  : 'bg-[#111318] border-white/10 hover:border-white/25'
              }`}
            >
              <div className="flex items-center justify-between">
                <Icon className={`w-5 h-5 ${active ? 'text-[#F59E0B]' : 'text-zinc-400'}`} />
                <span className="text-xs font-mono text-zinc-400 tabular-nums">
                  Best: {bestScores[game.id] || 0}
                </span>
              </div>
              <div className="space-y-1">
                <h2 className="text-base font-semibold text-white">{game.title}</h2>
                <p className="text-xs text-zinc-400 leading-relaxed">{game.summary}</p>
              </div>
              <div className="text-xs text-zinc-500">
                {game.genre} · Instant Browser Play
              </div>
            </button>
          );
        })}
      </div>

      {/* Active Arcade Cabinet */}
      <section className="bg-[#111318] border border-white/10 rounded-2xl p-6">
        {selected === '2048' && (
          <Game2048Fusion soundOn={soundOn} onReportBest={(s) => handleReportBest('2048', s)} />
        )}
        {selected === 'magic-cat' && (
          <GameMagicCatAcademy soundOn={soundOn} onReportBest={(s) => handleReportBest('magic-cat', s)} />
        )}
        {selected === 'hole-io' && (
          <GameHoleIo soundOn={soundOn} onReportBest={(s) => handleReportBest('hole-io', s)} />
        )}
        {selected === 'trivia-crack' && (
          <GameTriviaCrack soundOn={soundOn} onReportBest={(s) => handleReportBest('trivia-crack', s)} />
        )}
      </section>
    </div>
  );
};
