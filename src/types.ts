export type VideoFormat = 'vertical' | 'cinema';
export type AspectRatio = '9:16' | '16:9';

export interface VideoPost {
  id: string;
  authorId: string;
  authorName: string;
  authorHandle: string;
  title: string;
  description?: string;
  format: VideoFormat;
  aspectRatio: AspectRatio;
  category: string;
  videoUrl: string;
  posterUrl: string;
  audioTrackTitle?: string;
  durationSec: number;
  sourceType: 'upload' | 'gemini-omni' | 'curated';
  visibility: 'public' | 'private';
  likesCount: number;
  commentsCount: number;
  viewsCount: number;
  aiAnalysisSummary?: string;
  aiAssisted?: boolean;
  createdAtMs: number;
}

export interface VideoComment {
  id: string;
  videoId: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAtMs: number;
}

export interface MusicTrack {
  id: string;
  authorId: string;
  authorName: string;
  title: string;
  prompt: string;
  model: string;
  mimeType: string;
  audioUrl: string;
  lyrics?: string;
  interactionId?: string;
  visibility: 'public' | 'private';
  createdAtMs: number;
}

export interface VideoAnalysisChapter {
  timestamp: string;
  title: string;
  detail: string;
}

export interface VideoAnalysis {
  summary: string;
  visualStyle: string;
  mood: string;
  hooks: string[];
  topics: string[];
  chapters: VideoAnalysisChapter[];
  creatorTip: string;
}

export interface SearchSource {
  url: string;
  title?: string;
}

export interface LiveRoomSummary {
  streamId: string;
  title: string;
  hostName: string;
  category: string;
  viewerCount: number;
  latestFrame: string | null;
  startedAt: number;
}

export interface LiveChatMessage {
  id: string;
  senderName: string;
  text: string;
  timestamp: number;
}

export interface SentinelIncident {
  id: string;
  timestamp: number;
  triggerType: 'takeover-wave' | 'duplicate-flood' | 'edge-case-ai-assisted';
  action: 'quarantined' | 'labeled';
  title: string;
  sourceDetail: string;
  diagnosticLine1: string;
  diagnosticLine2: string;
  feedContaminationPercent: number;
}

export interface QuarantinedDraft {
  id: string;
  title: string;
  authorHandle: string;
  reason: string;
  detectedAt: number;
}

export type AppSection = 'feed' | 'watch' | 'live' | 'playables' | 'studio' | 'singgu';
