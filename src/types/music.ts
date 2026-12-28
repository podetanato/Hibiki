export type ViewId = 'home' | 'explore' | 'search' | 'library' | 'playlist';

export type NowPlayingTab = 'queue' | 'lyrics' | 'related';

export type PlaybackMode = 'audio' | 'video';

export type EmbedMode = 'direct' | 'education' | 'nocookie' | 'youtube';

export type RepeatMode = 'off' | 'all' | 'one';

export type LibraryTab = 'liked' | 'playlists' | 'history';

export interface Track {
  id: string;
  videoId: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  isLive?: boolean;
  thumbnail: string;
  genre: string;
  year?: number;
  accentColor: string;
  source: 'curated' | 'youtube' | 'youtube_music' | 'direct';
}

export interface EqSettings {
  enabled: boolean;
  presetId: string;
  preampDb: number;
  bands: [number, number, number, number, number];
}

export interface Playlist {
  id: string;
  title: string;
  description: string;
  cover?: string;
  accentColor: string;
  trackIds: string[];
  createdAt: number;
  updatedAt: number;
  isCurated?: boolean;
}

export interface LyricsLine {
  timeSec: number;
  text: string;
}

export interface LyricsResult {
  syncedLyrics: string | null;
  plainLyrics: string | null;
  found: boolean;
}

export interface LibrarySnapshot {
  version: 1;
  exportedAt: string;
  playlists: Playlist[];
  likedTrackIds: string[];
  historyTracks: Track[];
  savedTracks: Track[];
}
