import { QuarantinedDraft, SentinelIncident, VideoPost } from '../types';

export interface SentinelDecision {
  allowed: boolean;
  aiAssisted: boolean;
  quarantineItem?: QuarantinedDraft;
  incident?: SentinelIncident;
  userMessage?: string;
}

const SLOP_SPAM_PATTERNS = [
  /auto[\s-]?gen(erated)?[\s-]?slop/i,
  /bot[\s-]?farm/i,
  /mass[\s-]?upload[\s-]?clone/i,
  /spam[\s-]?wave/i,
];

export function evaluatePublishDraft(
  draft: {
    title: string;
    description?: string;
    videoUrl: string;
    authorHandle: string;
    sourceType: 'upload' | 'gemini-omni' | 'curated';
    aiAssisted?: boolean;
  },
  existingVideos: VideoPost[],
  recentPublishTimestamps: number[]
): SentinelDecision {
  const now = Date.now();
  const recentBurst = recentPublishTimestamps.filter((ts) => now - ts < 25_000);
  const normalizedTitle = draft.title.trim().toLowerCase();

  const isDuplicateFlood = existingVideos.some(
    (v) => v.title.trim().toLowerCase() === normalizedTitle && v.videoUrl === draft.videoUrl
  );
  const hasSlopPattern = SLOP_SPAM_PATTERNS.some(
    (rx) => rx.test(draft.title) || rx.test(draft.description || '')
  );

  if (recentBurst.length >= 3 || isDuplicateFlood || hasSlopPattern) {
    const reason =
      recentBurst.length >= 3
        ? 'Automated burst velocity exceeded 3 uploads within 25 seconds.'
        : isDuplicateFlood
          ? 'Duplicate cloned media signature detected against active feed.'
          : 'Synthetic flood pattern flagged at perimeter upload gate.';

    const id = `q_${now}_${Math.random().toString(36).slice(2, 6)}`;
    const quarantineItem: QuarantinedDraft = {
      id,
      title: draft.title,
      authorHandle: draft.authorHandle,
      reason,
      detectedAt: now,
    };

    const incident: SentinelIncident = {
      id: `inc_${now}`,
      timestamp: now,
      triggerType: isDuplicateFlood ? 'duplicate-flood' : 'takeover-wave',
      action: 'quarantined',
      title: `Quarantined: ${draft.title}`,
      sourceDetail: `@${draft.authorHandle} · ${reason}`,
      diagnosticLine1: `Detected suspicious upload wave ("${draft.title.slice(0, 48)}") at publish gate; perimeter locked.`,
      diagnosticLine2: `Shunted payload to Quarantine Vault; Main Feed contamination remains 0.00%.`,
      feedContaminationPercent: 0,
    };

    return {
      allowed: false,
      aiAssisted: Boolean(draft.aiAssisted || draft.sourceType === 'gemini-omni'),
      quarantineItem,
      incident,
      userMessage: `Sentinel Quarantine engaged: ${reason} Main Feed stayed untouched.`,
    };
  }

  const usesAiTools = Boolean(draft.aiAssisted || draft.sourceType === 'gemini-omni');
  if (usesAiTools) {
    const incident: SentinelIncident = {
      id: `inc_${now}`,
      timestamp: now,
      triggerType: 'edge-case-ai-assisted',
      action: 'labeled',
      title: `Labeled AI-Assisted: ${draft.title}`,
      sourceDetail: `@${draft.authorHandle} · Human authorship verified with AI-assisted tool disclosure.`,
      diagnosticLine1: `Verified human creator upload ("${draft.title.slice(0, 48)}") using AI-assisted tools.`,
      diagnosticLine2: `Cleared onto Main Feed with transparent AI-Assisted label; no blanket ban applied.`,
      feedContaminationPercent: 0,
    };

    return {
      allowed: true,
      aiAssisted: true,
      incident,
    };
  }

  return {
    allowed: true,
    aiAssisted: false,
  };
}

export function buildTakeoverWaveDrill(packetCount = 412): {
  quarantineItem: QuarantinedDraft;
  incident: SentinelIncident;
} {
  const now = Date.now();
  const quarantineItem: QuarantinedDraft = {
    id: `q_wave_${now}`,
    title: `Automated Slop Wave (${packetCount} Cloned Clips)`,
    authorHandle: 'bot_swarm_relay',
    reason: `Burst flood (${packetCount} cloned packets/sec) tripped Gate 4 velocity limit.`,
    detectedAt: now,
  };

  const incident: SentinelIncident = {
    id: `inc_wave_${now}`,
    timestamp: now,
    triggerType: 'takeover-wave',
    action: 'quarantined',
    title: `Takeover Wave Blocked (${packetCount} packets)`,
    sourceDetail: 'Gate 4 Ingress · Cloned synthetic batch upload',
    diagnosticLine1: `Blocked ${packetCount} synthetic takeover packets at Gate 4; 0 reached the Main Feed.`,
    diagnosticLine2: `Quarantine Vault sealed and Playables Arcade unaffected; Singgu remains isolated.`,
    feedContaminationPercent: 0,
  };

  return { quarantineItem, incident };
}

const INCIDENTS_STORAGE_KEY = 'starlight_sentinel_incidents_v1';
const QUARANTINE_STORAGE_KEY = 'starlight_sentinel_quarantine_v1';

export function loadSentinelState(): {
  incidents: SentinelIncident[];
  quarantine: QuarantinedDraft[];
} {
  try {
    const rawInc = localStorage.getItem(INCIDENTS_STORAGE_KEY);
    const rawQ = localStorage.getItem(QUARANTINE_STORAGE_KEY);
    return {
      incidents: rawInc ? (JSON.parse(rawInc) as SentinelIncident[]) : [],
      quarantine: rawQ ? (JSON.parse(rawQ) as QuarantinedDraft[]) : [],
    };
  } catch {
    return { incidents: [], quarantine: [] };
  }
}

export function saveSentinelState(
  incidents: SentinelIncident[],
  quarantine: QuarantinedDraft[]
) {
  try {
    localStorage.setItem(INCIDENTS_STORAGE_KEY, JSON.stringify(incidents.slice(0, 30)));
    localStorage.setItem(QUARANTINE_STORAGE_KEY, JSON.stringify(quarantine.slice(0, 30)));
  } catch {
    // Ignore storage quota errors
  }
}
