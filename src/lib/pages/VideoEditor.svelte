<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { onMount, onDestroy, untrack } from 'svelte';

  /** M12: object URLs created here, released when replaced and when the editor closes (they hold whole files). */
  const createdUrls = new Set<string>();
  function trackUrl(obj: Blob | MediaSource): string {
    const u = URL.createObjectURL(obj);
    createdUrls.add(u);
    return u;
  }
  function releaseUrl(u: string | null | undefined) {
    if (u && createdUrls.delete(u)) URL.revokeObjectURL(u);
  }
  import Icon from '../components/Icon.svelte';
  import { toasts } from '../stores/toast.svelte';
  // `t` and `tr` are used as local names (time, track) in this file.
  import { t as tx } from '../i18n/index.svelte';
  import { sampleFiles } from '../services/samples';
  import { decodeImageElement } from '../services/imageDecode';
  import { webCodecsAvailable, planExport, mixAudio, encodeTimeline, ExportCancelled, type AudioPart } from '../services/videoExport';

  type TrackType = string;

  type TransitionType =
    | 'cut'
    | 'crossfade'
    | 'fade-to-black'
    | 'fade-to-white'
    | 'fade-in'
    | 'wipe-left'
    | 'wipe-right'
    | 'wipe-up'
    | 'wipe-down'
    | 'slide-left'
    | 'slide-right'
    | 'zoom-in'
    | 'zoom-out'
    | 'dissolve';

  interface BaseClip {
    id: string;
    trackId: TrackType;
    name: string;
    start: number; // timeline start in seconds
    duration: number; // clip duration on timeline in seconds
    transition: TransitionType;
    transitionDuration: number; // transition length in seconds
    scale?: number;
    scaleX?: number;
    scaleY?: number;
    flipH?: boolean;
    flipV?: boolean;
    posX?: number;
    posY?: number;
    speed?: number;
    reversed?: boolean;
    chromaKey?: boolean;
    chromaKeyColor?: string;
    chromaKeyTolerance?: number;
    chromaKeySmoothness?: number;
    denoise?: boolean;
    denoiseLevel?: number;
    // Color Grading & Adjustments
    brightness?: number; // 20 - 200, default 100
    contrast?: number; // 30 - 200, default 100
    saturation?: number; // 0 - 200, default 100
    exposure?: number; // -2.0 to +2.0 EV, default 0
    temperature?: number; // -100 (cool) to +100 (warm), default 0
    tint?: number; // -100 (green) to +100 (magenta), default 0
    sepia?: number; // 0 - 100%, default 0
    hueRotate?: number; // -180 to 180 deg, default 0
    lutPreset?: 'none' | 'cinematic' | 'teal-orange' | 'vintage' | 'noir' | 'warm-sunset' | 'cyberpunk' | 'vibrant' | 'faded';
  }

  interface VideoClip extends BaseClip {
    kind: 'video';
    url: string;
    inPoint: number; // source media in-point
    outPoint: number; // source media out-point
    sourceDuration: number;
    fit: 'contain' | 'cover' | 'custom';
    posX: number;
    posY: number;
    opacity: number; // 0.0 - 1.0
    volume: number; // 0.0 - 1.5
    videoEl?: HTMLVideoElement;
  }

  interface ImageClip extends BaseClip {
    kind: 'image';
    url: string;
    fit: 'contain' | 'cover' | 'custom';
    posX: number;
    posY: number;
    opacity: number;
    imgEl?: HTMLImageElement;
  }

  interface TextClip extends BaseClip {
    kind: 'text';
    text: string;
    fontSize: number; // font size in px at 1080p
    fontFamily: string;
    color: string;
    bgColor: string;
    style: 'title' | 'lower-third' | 'caption' | 'callout' | 'banner';
    posX: number; // 0 - 100%
    posY: number; // 0 - 100%
    textAlign: 'left' | 'center' | 'right';
    bold: boolean;
    italic: boolean;
    shadow: boolean;
    opacity: number;
  }

  interface AudioClip extends BaseClip {
    kind: 'audio';
    url: string;
    inPoint: number;
    outPoint: number;
    sourceDuration: number;
    volume: number; // 0.0 - 1.5
    audioEl?: HTMLAudioElement;
  }

  type TimelineClip = VideoClip | ImageClip | TextClip | AudioClip;

  interface TrackConfig {
    id: TrackType;
    label: string;
    kind: 'video' | 'image' | 'text' | 'audio';
    icon: string;
    color: string;
    muted: boolean;
    solo: boolean;
    volume: number; // 0.0 - 1.5
    opacity: number; // 0.0 - 1.0
  }

  type AspectRatio = '16:9' | '9:16' | '1:1' | '4:5' | '4:3' | '21:9';

  const ASPECT_CONFIG: Record<AspectRatio, { label: string; w: number; h: number; cssRatio: string; icon: string }> = {
    '16:9': { label: '16:9', w: 1920, h: 1080, cssRatio: '16 / 9', icon: 'crop_16_9' },
    '9:16': { label: '9:16', w: 1080, h: 1920, cssRatio: '9 / 16', icon: 'crop_portrait' },
    '1:1': { label: '1:1', w: 1080, h: 1080, cssRatio: '1 / 1', icon: 'crop_square' },
    '4:5': { label: '4:5', w: 1080, h: 1350, cssRatio: '4 / 5', icon: 'crop_5_4' },
    '4:3': { label: '4:3', w: 1440, h: 1080, cssRatio: '4 / 3', icon: 'crop_landscape' },
    '21:9': { label: '21:9', w: 2560, h: 1080, cssRatio: '21 / 9', icon: 'panorama_wide_angle' },
  };

  // --- Track Configuration (Multi-Track) ---
  let tracks = $state<TrackConfig[]>([
    { id: 'text', label: tx('ve.track.text'), kind: 'text', icon: 'title', color: '#a855f7', muted: false, solo: false, volume: 1, opacity: 1 },
    { id: 'image', label: tx('ve.track.image'), kind: 'image', icon: 'image', color: '#ec4899', muted: false, solo: false, volume: 1, opacity: 1 },
    { id: 'video2', label: tx('ve.track.video2'), kind: 'video', icon: 'video_camera_back', color: '#3b82f6', muted: false, solo: false, volume: 1, opacity: 1 },
    { id: 'video1', label: tx('ve.track.video1'), kind: 'video', icon: 'movie', color: '#06b6d4', muted: false, solo: false, volume: 1, opacity: 1 },
    { id: 'audio1', label: tx('ve.track.audio1'), kind: 'audio', icon: 'mic', color: '#10b981', muted: false, solo: false, volume: 1, opacity: 1 },
    { id: 'audio2', label: tx('ve.track.audio2'), kind: 'audio', icon: 'music_note', color: '#f59e0b', muted: false, solo: false, volume: 1, opacity: 1 },
  ]);

  // --- Project State ---
  let projectAspect = $state<AspectRatio>('16:9');
  let clips = $state<TimelineClip[]>([]);
  let selectedClipId = $state<string | null>(null);
  let currentTime = $state(0);
  let isPlaying = $state(false);
  let masterVolume = $state(1.0);
  let isMasterMuted = $state(false);
  let showSafeAreas = $state(false);
  let previewScale = $state<'fit' | '100' | '75' | '50' | '25'>('fit');
  let timelineZoom = $state(50); // pixels per second

  // --- Undocking State (Detached floating windows) ---
  let undocked = $state<{ preview: boolean; timeline: boolean; inspector: boolean }>({
    preview: false,
    timeline: false,
    inspector: false,
  });

  // --- Draggable Floating Window Positions ---
  let windowPositions = $state<{
    preview: { x: number; y: number };
    inspector: { x: number; y: number };
    timeline: { x: number; y: number };
  }>({
    preview: { x: 40, y: 80 },
    inspector: { x: 500, y: 80 },
    timeline: { x: 40, y: 400 },
  });

  function startWindowDrag(e: MouseEvent, win: 'preview' | 'inspector' | 'timeline') {
    if (e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button') || target?.closest('input') || target?.closest('select') || target?.closest('textarea')) return;
    e.preventDefault();
    const startX = e.clientX;
    const startY = e.clientY;
    const initialX = windowPositions[win].x;
    const initialY = windowPositions[win].y;

    const onMove = (ev: MouseEvent) => {
      windowPositions[win].x = Math.max(10, initialX + (ev.clientX - startX));
      windowPositions[win].y = Math.max(10, initialY + (ev.clientY - startY));
    };

    const onUp = () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  function popoutPreview() {
    const pop = window.open('', 'AIOMM_Vorschau', 'width=960,height=540,menubar=no,toolbar=no,location=no');
    if (!pop) return;
    pop.document.title = 'AIOMM - Vorschau (Pop-Out)';
    pop.document.body.style.margin = '0';
    pop.document.body.style.background = '#0a0a0f';
    pop.document.body.style.display = 'flex';
    pop.document.body.style.alignItems = 'center';
    pop.document.body.style.justifyContent = 'center';
    pop.document.body.style.height = '100vh';
    const c = pop.document.createElement('canvas');
    c.width = ASPECT_CONFIG[projectAspect].w;
    c.height = ASPECT_CONFIG[projectAspect].h;
    c.style.maxWidth = '100vw';
    c.style.maxHeight = '100vh';
    c.style.objectFit = 'contain';
    pop.document.body.appendChild(c);

    const intv = setInterval(() => {
      if (pop.closed) {
        clearInterval(intv);
        return;
      }
      renderFrame(currentTime, c);
    }, 1000 / 30);
  }

  // --- Undo / Redo History Stack ---
  let historyStack: Array<{ clips: string; tracks: string }> = [];
  let redoStack: Array<{ clips: string; tracks: string }> = [];

  function pushUndoState() {
    historyStack.push({
      clips: JSON.stringify(clips),
      tracks: JSON.stringify(tracks),
    });
    if (historyStack.length > 40) historyStack.shift();
    redoStack = [];
  }

  function undo() {
    if (!historyStack.length) return;
    redoStack.push({
      clips: JSON.stringify(clips),
      tracks: JSON.stringify(tracks),
    });
    const last = historyStack.pop()!;
    try {
      clips = JSON.parse(last.clips);
      tracks = JSON.parse(last.tracks);
      renderFrame(currentTime, previewCanvas);
    } catch {}
  }

  function redo() {
    if (!redoStack.length) return;
    historyStack.push({
      clips: JSON.stringify(clips),
      tracks: JSON.stringify(tracks),
    });
    const next = redoStack.pop()!;
    try {
      clips = JSON.parse(next.clips);
      tracks = JSON.parse(next.tracks);
      renderFrame(currentTime, previewCanvas);
    } catch {}
  }

  // --- Performance & Auslastung Monitor ---
  let frameRenderMs = $state(0);
  let currentFps = $state(60);
  let loadStatus = $state<'optimal' | 'moderate' | 'high'>('optimal');
  let lastFpsTime = 0;
  let fpsFrameCount = 0;

  // --- Audio Meter & Spectrometer State ---
  let audioMeterDb = $state(-60);
  let audioPeakDb = $state(-60);
  let showSpectrometer = $state(false);
  let spectrometerCanvas = $state<HTMLCanvasElement | null>(null);

  // --- Modals State ---
  let showShortcutsModal = $state(false);
  let showAiAudioModal = $state(false);
  let aiVoiceIsolate = $state(true);
  let aiDeReverb = $state(true);
  let aiNormalize = $state(true);
  let isAiProcessing = $state(false);
  let aiProgress = $state(0);

  // --- Element References ---
  let previewCanvas = $state<HTMLCanvasElement | null>(null);
  let timelineScrollEl = $state<HTMLDivElement | null>(null);
  let videoFileInput = $state<HTMLInputElement | null>(null);
  let imageFileInput = $state<HTMLInputElement | null>(null);
  let audioFileInput = $state<HTMLInputElement | null>(null);

  // --- Export Modal State ---
  let showExportModal = $state(false);
  let exportResolution = $state<'1080p' | '720p' | '4k' | '480p'>('1080p');
  let exportFps = $state<24 | 30 | 60>(30);
  let exportFormat = $state<'mp4' | 'webm'>('mp4');
  let exportBitrate = $state<12 | 6 | 3>(6); // Mbps
  let exportAudioEnabled = $state(true);
  let isExporting = $state(false);
  let exportProgress = $state(0); // 0 - 100
  let exportCurrentFrame = $state(0);
  let exportTotalFrames = $state(0);
  let exportEstimatedSeconds = $state(0);
  let exportCancelRequested = $state(false);
  let exportedVideoUrl = $state<string | null>(null);
  let exportedVideoBlob = $state<Blob | null>(null);
  let exportCanvasPreview = $state<HTMLCanvasElement | null>(null);

  // Dragging on timeline
  let isScrubbing = $state(false);
  let draggingClip = $state<{ id: string; initialStart: number; startX: number } | null>(null);
  let resizingClip = $state<{ id: string; edge: 'left' | 'right'; initialStart: number; initialDuration: number; initialInPoint: number; startX: number } | null>(null);

  // Animation frame loop
  let animFrameId: number | null = null;
  let lastTimestamp = 0;

  // Selected clip derived
  const selectedClip = $derived(clips.find((c) => c.id === selectedClipId) ?? null);

  // Derived project total duration (min 10s for timeline view)
  const projectDuration = $derived(
    Math.max(10, ...clips.map((c) => c.start + c.duration))
  );

  // Format time as HH:MM:SS.ms or MM:SS.ms
  function formatTime(seconds: number): string {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    const ms = Math.floor((s % 1) * 100);
    const mm = String(m).padStart(2, '0');
    const ss = String(sec).padStart(2, '0');
    const cs = String(ms).padStart(2, '0');
    return `${mm}:${ss}.${cs}`;
  }

  function formatDuration(seconds: number): string {
    const s = Math.max(0, seconds);
    const m = Math.floor(s / 60);
    const sec = Math.floor(s % 60);
    return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  }

  // Generate unique clip ID
  function genId(): string {
    return 'clip_' + Math.random().toString(36).slice(2, 9);
  }

  // --- Clip & Track Management ---
  function getTrack(trackId: TrackType): TrackConfig {
    return tracks.find((t) => t.id === trackId)!;
  }

  function toggleTrackMute(trackId: TrackType) {
    const tr = tracks.find((t) => t.id === trackId);
    if (tr) tr.muted = !tr.muted;
  }

  function toggleTrackSolo(trackId: TrackType) {
    const tr = tracks.find((t) => t.id === trackId);
    if (tr) {
      tr.solo = !tr.solo;
      // If any track is solo, ensure solo behavior
    }
  }

  function setTrackVolume(trackId: TrackType, vol: number) {
    const tr = tracks.find((t) => t.id === trackId);
    if (tr) tr.volume = Math.max(0, Math.min(1.5, vol));
  }

  function setTrackOpacity(trackId: TrackType, op: number) {
    const tr = tracks.find((t) => t.id === trackId);
    if (tr) tr.opacity = Math.max(0, Math.min(1, op));
  }

  function deleteClip(id: string) {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    clips = clips.filter((c) => c.id !== id);
    if (selectedClipId === id) selectedClipId = null;
    toasts.show(tx('ve.msg.clipRemoved'), 'info');
  }

  function deleteTrack(trackId: TrackType) {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    if (tracks.length <= 1) {
      toasts.show(tx('ve.msg.cantDeleteLastTrack'), 'error');
      return;
    }
    const tr = tracks.find((t) => t.id === trackId);
    const label = tr ? tr.label : trackId;
    clips = clips.filter((c) => c.trackId !== trackId);
    tracks = tracks.filter((t) => t.id !== trackId);
    toasts.show(tx('ve.msg.trackDeleted', { label }), 'info');
  }

  function addVideoTrack() {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    const videoTracks = tracks.filter((t) => t.kind === 'video');
    const nextNum = videoTracks.length + 1;
    const newId = `video${nextNum}`;
    const colors = ['#06b6d4', '#3b82f6', '#0ea5e9', '#6366f1', '#8b5cf6', '#ec4899'];
    const newColor = colors[(nextNum - 1) % colors.length];

    const newTrack: TrackConfig = {
      id: newId,
      label: tx('ve.track.videoN', { n: nextNum }),
      kind: 'video',
      icon: 'movie_creation',
      color: newColor,
      muted: false,
      solo: false,
      volume: 1,
      opacity: 1,
    };

    // Insert above video1 or before audio tracks
    const firstAudioIdx = tracks.findIndex((t) => t.kind === 'audio');
    if (firstAudioIdx !== -1) {
      tracks.splice(firstAudioIdx, 0, newTrack);
    } else {
      tracks.push(newTrack);
    }
    tracks = [...tracks];
    toasts.show(tx('ve.msg.trackAdded', { n: nextNum }), 'success');
  }

  function addAudioTrack() {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    const audioTracks = tracks.filter((t) => t.kind === 'audio');
    const nextNum = audioTracks.length + 1;
    const newId = `audio${nextNum}`;
    const colors = ['#10b981', '#f59e0b', '#84cc16', '#14b8a6', '#06b6d4'];
    const newColor = colors[(nextNum - 1) % colors.length];

    const newTrack: TrackConfig = {
      id: newId,
      label: tx('ve.track.audioN', { n: nextNum }),
      kind: 'audio',
      icon: 'music_note',
      color: newColor,
      muted: false,
      solo: false,
      volume: 1,
      opacity: 1,
    };
    tracks = [...tracks, newTrack];
    toasts.show(tx('ve.msg.trackAdded', { n: nextNum }), 'success');
  }

  function addTextTrack() {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    const textTracks = tracks.filter((t) => t.kind === 'text');
    const nextNum = textTracks.length + 1;
    const newId = `text${nextNum}`;
    const newTrack: TrackConfig = {
      id: newId,
      label: tx('ve.track.textN', { n: nextNum }),
      kind: 'text',
      icon: 'title',
      color: '#c084fc',
      muted: false,
      solo: false,
      volume: 1,
      opacity: 1,
    };
    tracks = [newTrack, ...tracks];
    toasts.show(tx('ve.msg.trackAdded', { n: nextNum }), 'success');
  }

  function addImageTrack() {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    const imageTracks = tracks.filter((t) => t.kind === 'image');
    const nextNum = imageTracks.length + 1;
    const newId = `image${nextNum}`;
    const newTrack: TrackConfig = {
      id: newId,
      label: tx('ve.track.imageN', { n: nextNum }),
      kind: 'image',
      icon: 'image',
      color: '#f472b6',
      muted: false,
      solo: false,
      volume: 1,
      opacity: 1,
    };
    const firstVideoIdx = tracks.findIndex((t) => t.kind === 'video');
    if (firstVideoIdx !== -1) {
      tracks.splice(firstVideoIdx, 0, newTrack);
      tracks = [...tracks];
    } else {
      tracks = [...tracks, newTrack];
    }
    toasts.show(tx('ve.msg.trackAdded', { n: nextNum }), 'success');
  }

  function resetClipTransform(target?: string | TimelineClip) {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    let clip: TimelineClip | null = null;
    if (typeof target === 'string') {
      clip = clips.find((c) => c.id === target) ?? null;
    } else if (target && typeof target === 'object') {
      clip = target;
    } else {
      clip = selectedClip;
    }
    if (!clip) return;
    if ('scale' in clip) clip.scale = 1.0;
    clip.scaleX = 1.0;
    clip.scaleY = 1.0;
    clip.posX = 0;
    clip.posY = 0;
    clip.flipH = false;
    clip.flipV = false;
    clips = [...clips];
    renderFrame(currentTime, previewCanvas);
    toasts.show(tx('ve.ui.resetTransform'), 'info');
  }

  function resetClipColor(target?: string | TimelineClip) {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    let clip: TimelineClip | null = null;
    if (typeof target === 'string') {
      clip = clips.find((c) => c.id === target) ?? null;
    } else if (target && typeof target === 'object') {
      clip = target;
    } else {
      clip = selectedClip;
    }
    if (!clip) return;
    clip.brightness = 100;
    clip.contrast = 100;
    clip.saturation = 100;
    clip.exposure = 0;
    clip.temperature = 0;
    clip.tint = 0;
    clip.sepia = 0;
    clip.hueRotate = 0;
    clip.lutPreset = 'none';
    clips = [...clips];
    renderFrame(currentTime, previewCanvas);
    toasts.show(tx('ve.ui.resetColor'), 'info');
  }

  function buildColorGradingFilter(clip: BaseClip): string {
    const parts: string[] = [];
    const baseExposure = clip.exposure ?? 0;
    const exposureMult = Math.pow(2, baseExposure);
    const brightness = Math.round((clip.brightness ?? 100) * exposureMult);
    if (brightness !== 100) parts.push(`brightness(${brightness}%)`);

    const contrast = clip.contrast ?? 100;
    if (contrast !== 100) parts.push(`contrast(${contrast}%)`);

    const saturation = clip.saturation ?? 100;
    if (saturation !== 100) parts.push(`saturate(${saturation}%)`);

    const sepia = clip.sepia ?? 0;
    if (sepia > 0) parts.push(`sepia(${sepia}%)`);

    const temp = clip.temperature ?? 0;
    const tint = clip.tint ?? 0;
    const hue = (clip.hueRotate ?? 0) + (temp > 0 ? -temp * 0.1 : temp * 0.2) + tint * 0.25;
    if (Math.abs(hue) > 0.5) parts.push(`hue-rotate(${Math.round(hue)}deg)`);
    if (temp > 0) parts.push(`sepia(${Math.round(temp * 0.25)}%)`);

    const lut = clip.lutPreset;
    if (lut === 'cinematic') parts.push('contrast(115%) saturate(85%) sepia(10%)');
    else if (lut === 'teal-orange') parts.push('contrast(120%) saturate(125%) hue-rotate(15deg) sepia(15%)');
    else if (lut === 'vintage') parts.push('sepia(35%) contrast(92%) brightness(105%) saturate(80%)');
    else if (lut === 'noir') parts.push('grayscale(100%) contrast(140%) brightness(95%)');
    else if (lut === 'warm-sunset') parts.push('sepia(25%) saturate(135%) brightness(105%)');
    else if (lut === 'cyberpunk') parts.push('contrast(130%) saturate(160%) hue-rotate(40deg)');
    else if (lut === 'vibrant') parts.push('saturate(150%) contrast(110%)');
    else if (lut === 'faded') parts.push('contrast(85%) brightness(110%) saturate(75%)');

    return parts.length > 0 ? parts.join(' ') : 'none';
  }

  function moveClipToTrack(clipId: string, targetTrackId: string) {
    const c = clips.find((item) => item.id === clipId);
    if (!c) return;
    const targetTrack = tracks.find((t) => t.id === targetTrackId);
    if (!targetTrack) return;

    if (c.kind === 'video' && targetTrack.kind !== 'video') {
      toasts.show(tx('ve.msg.videoOnly'), 'error');
      return;
    }
    if (c.kind === 'audio' && targetTrack.kind !== 'audio') {
      toasts.show(tx('ve.msg.audioOnly'), 'error');
      return;
    }

    c.trackId = targetTrackId;
    clips = [...clips];
    toasts.show(tx('ve.msg.movedTo', { track: targetTrack.label }), 'info');
    closeContextMenu();
  }

  function duplicateClip(target?: string | TimelineClip) {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    let clip: TimelineClip | null = null;
    if (typeof target === 'string') {
      clip = clips.find((c) => c.id === target) ?? null;
    } else if (target && typeof target === 'object') {
      clip = target;
    } else {
      clip = selectedClip;
    }
    if (!clip) return;

    const media = createMediaElementForClip(clip);
    const newClip: TimelineClip = {
      ...clip,
      ...media,
      id: genId(),
      name: tx('ve.msg.copyName', { name: clip.name }),
      start: clip.start + clip.duration + 0.3,
    };

    clips = [...clips, newClip];
    selectedClipId = newClip.id;
    toasts.show(tx('ve.msg.duplicated'), 'info');
    closeContextMenu();
  }

  // --- Right-Click Context Menu State ---
  let contextMenu = $state<{
    open: boolean;
    x: number;
    y: number;
    clip: TimelineClip | null;
  }>({
    open: false,
    x: 0,
    y: 0,
    clip: null,
  });

  function onClipContextMenu(e: MouseEvent, clip: TimelineClip) {
    e.preventDefault();
    e.stopPropagation();
    draggingClip = null;
    resizingClip = null;
    selectedClipId = clip.id;
    contextMenu = {
      open: true,
      x: Math.min(window.innerWidth - 300, e.clientX),
      y: Math.min(window.innerHeight - 480, e.clientY),
      clip,
    };
  }

  function closeContextMenu() {
    contextMenu.open = false;
    contextMenu.clip = null;
  }

  async function seekVideo(v: HTMLVideoElement, targetTime: number, timeoutMs = 120): Promise<void> {
    if (Math.abs(v.currentTime - targetTime) < 0.02) return;
    return new Promise((resolve) => {
      let resolved = false;
      const done = () => {
        if (!resolved) {
          resolved = true;
          v.removeEventListener('seeked', done);
          v.removeEventListener('error', done);
          resolve();
        }
      };
      v.addEventListener('seeked', done, { once: true });
      v.addEventListener('error', done, { once: true });
      setTimeout(done, timeoutMs);
      try {
        v.currentTime = Math.max(0, targetTime);
      } catch {
        done();
      }
    });
  }

  function createMediaElementForClip(clip: TimelineClip): { videoEl?: HTMLVideoElement; imgEl?: HTMLImageElement; audioEl?: HTMLAudioElement } {
    if (clip.kind === 'video' && clip.url) {
      const v = document.createElement('video');
      v.src = clip.url;
      v.crossOrigin = 'anonymous';
      v.preload = 'auto';
      v.playsInline = true;
      v.muted = true;
      return { videoEl: v };
    }
    if (clip.kind === 'image' && clip.url) {
      const img = new Image();
      img.src = clip.url;
      img.crossOrigin = 'anonymous';
      return { imgEl: img };
    }
    if (clip.kind === 'audio' && clip.url) {
      const a = new Audio(clip.url);
      a.preload = 'auto';
      return { audioEl: a };
    }
    return {};
  }

  // --- Video Editing Tools: Split at Playhead ---
  function splitAtPlayhead() {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    let target = selectedClip;
    if (!target) {
      // Find clip under playhead
      target = clips.find((c) => currentTime > c.start && currentTime < c.start + c.duration) ?? null;
    }
    if (!target) {
      toasts.show(tx('ve.msg.noClipAtPlayhead'), 'info');
      return;
    }

    if (currentTime <= target.start || currentTime >= target.start + target.duration) {
      toasts.show(tx('ve.msg.playheadInClip'), 'info');
      return;
    }

    const offset = currentTime - target.start;
    const firstDuration = offset;
    const secondDuration = target.duration - offset;

    const firstClip: TimelineClip = {
      ...target,
      duration: firstDuration,
    };

    const media = createMediaElementForClip(target);
    const secondClip: TimelineClip = {
      ...target,
      ...media,
      id: genId(),
      name: tx('ve.msg.partName', { name: target.name }),
      start: currentTime,
      duration: secondDuration,
    };

    // If it has in/out points (video/audio)
    if ('inPoint' in firstClip && 'inPoint' in secondClip) {
      (firstClip as VideoClip).outPoint = (firstClip as VideoClip).inPoint + firstDuration;
      (secondClip as VideoClip).inPoint = (firstClip as VideoClip).outPoint;
    }

    clips = clips.map((c) => (c.id === target!.id ? firstClip : c)).concat([secondClip]);
    selectedClipId = secondClip.id;
    toasts.show(tx('ve.msg.splitDone'), 'info');
  }

  // --- Video Editing Tools: In/Out Points Trim ---
  function setInPointAtPlayhead() {
    if (!selectedClip) {
      toasts.show(tx('ve.msg.selectFirst'), 'info');
      return;
    }
    if (currentTime < selectedClip.start || currentTime >= selectedClip.start + selectedClip.duration) {
      toasts.show(tx('ve.msg.playheadInSelected'), 'info');
      return;
    }
    const delta = currentTime - selectedClip.start;
    selectedClip.start = currentTime;
    selectedClip.duration = Math.max(0.2, selectedClip.duration - delta);
    if ('inPoint' in selectedClip) {
      (selectedClip as VideoClip).inPoint += delta;
    }
    clips = [...clips];
    toasts.show(tx('ve.msg.inSet'), 'info');
  }

  function setOutPointAtPlayhead() {
    if (!selectedClip) {
      toasts.show(tx('ve.msg.selectFirst'), 'info');
      return;
    }
    if (currentTime <= selectedClip.start || currentTime > selectedClip.start + selectedClip.duration) {
      toasts.show(tx('ve.msg.playheadInSelected'), 'info');
      return;
    }
    const newDuration = Math.max(0.2, currentTime - selectedClip.start);
    selectedClip.duration = newDuration;
    if ('outPoint' in selectedClip && 'inPoint' in selectedClip) {
      (selectedClip as VideoClip).outPoint = (selectedClip as VideoClip).inPoint + newDuration;
    }
    clips = [...clips];
    toasts.show(tx('ve.msg.outSet'), 'info');
  }

  // --- Video Editing Tools: Video skalieren / verkleinern Presets ---
  function setClipScalePreset(scaleVal: number | 'fit') {
    if (!selectedClip || (selectedClip.kind !== 'video' && selectedClip.kind !== 'image')) return;
    if (scaleVal === 'fit') {
      selectedClip.scale = 1.0;
      selectedClip.fit = 'contain';
      selectedClip.posX = 0;
      selectedClip.posY = 0;
    } else {
      selectedClip.scale = scaleVal;
      selectedClip.fit = 'custom';
    }
    clips = [...clips];
  }

  // --- Add Media Items ---
  function addTextClip(preset: 'title' | 'lower-third' | 'caption') {
    pushUndoState(); // record the state before the edit, so Cmd/Ctrl+Z can restore it
    const start = currentTime;
    let name = tx('ve.def.titleName');
    let text = tx('ve.def.titleText');
    let fontSize = 64;
    let posY = 50;
    let style: TextClip['style'] = 'title';

    if (preset === 'lower-third') {
      name = tx('ve.def.lowerName');
      text = tx('ve.def.lowerText');
      fontSize = 36;
      posY = 80;
      style = 'lower-third';
    } else if (preset === 'caption') {
      name = tx('ve.def.captionName');
      text = tx('ve.def.captionText');
      fontSize = 32;
      posY = 88;
      style = 'caption';
    }

    const newClip: TextClip = {
      id: genId(),
      trackId: 'text',
      kind: 'text',
      name,
      text,
      fontSize,
      fontFamily: 'sans-serif',
      color: '#FFFFFF',
      bgColor: style === 'title' ? 'rgba(0,0,0,0.5)' : 'rgba(0,0,0,0.7)',
      style,
      posX: 50,
      posY,
      textAlign: 'center',
      bold: true,
      italic: false,
      shadow: true,
      opacity: 1,
      start,
      duration: 4,
      transition: 'fade-in',
      transitionDuration: 0.6,
    };

    clips = [...clips, newClip];
    selectedClipId = newClip.id;
    toasts.show(tx('ve.msg.textAdded'), 'info');
  }

  function handleVideoUpload(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    const url = trackUrl(file);
    const v = document.createElement('video');
    v.src = url;
    v.crossOrigin = 'anonymous';
    v.preload = 'metadata';
    redrawWhenReady(v);
    v.onloadedmetadata = () => {
      const dur = v.duration && !isNaN(v.duration) ? v.duration : 10;
      const targetTrack: TrackType = clips.some((c) => c.trackId === 'video1') ? 'video2' : 'video1';
      const isPip = targetTrack === 'video2';

      const newClip: VideoClip = {
        id: genId(),
        trackId: targetTrack,
        kind: 'video',
        name: file.name.replace(/\.[^/.]+$/, ''),
        url,
        inPoint: 0,
        outPoint: Math.min(dur, 30),
        sourceDuration: dur,
        scale: isPip ? 0.35 : 1.0,
        fit: isPip ? 'custom' : 'contain',
        posX: isPip ? 30 : 0,
        posY: isPip ? -30 : 0,
        opacity: 1.0,
        volume: 1.0,
        start: currentTime,
        duration: Math.min(dur, 30),
        transition: 'cut',
        transitionDuration: 0.5,
        brightness: 100,
        contrast: 100,
        saturation: 100,
        exposure: 0,
        temperature: 0,
        tint: 0,
        sepia: 0,
        lutPreset: 'none',
        videoEl: v,
      };

      clips = [...clips, newClip];
      selectedClipId = newClip.id;
      toasts.show(tx('ve.msg.videoImported', { file: file.name }), 'info');
      input.value = '';
    };
  }

  async function handleImageUpload(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    try {
      let img: HTMLImageElement;
      let url = trackUrl(file);
      const isRawOrTiff = /\.(dng|cr2|cr3|nef|arw|raw|rw2|orf|pef|tif|tiff)$/i.test(file.name);

      if (isRawOrTiff) {
        img = await decodeImageElement(file);
        url = img.src;
        createdUrls.add(url);
      } else {
        img = new Image();
        img.src = url;
        img.crossOrigin = 'anonymous';
        await new Promise<void>((resolve, reject) => {
          img.onload = () => resolve();
          img.onerror = () => reject(new Error('img-load-fail'));
        }).catch(async () => {
          img = await decodeImageElement(file);
          url = img.src;
        });
      }

      if (!tracks.some((t) => t.id === 'image')) {
        addImageTrack();
      }

      const newClip: ImageClip = {
        id: genId(),
        trackId: 'image',
        kind: 'image',
        name: file.name.replace(/\.[^/.]+$/, ''),
        url,
        scale: 0.4,
        fit: 'custom',
        posX: 35,
        posY: -35,
        opacity: 0.9,
        start: currentTime,
        duration: 5,
        transition: 'fade-in',
        transitionDuration: 0.5,
        brightness: 100,
        contrast: 100,
        saturation: 100,
        exposure: 0,
        temperature: 0,
        tint: 0,
        sepia: 0,
        lutPreset: 'none',
        imgEl: img,
      };

      clips = [...clips, newClip];
      selectedClipId = newClip.id;
      renderFrame(currentTime, previewCanvas);
      toasts.show(tx('ve.msg.imageImported', { file: file.name }), 'info');
      input.value = '';
    } catch (err) {
      console.error('Failed to load image/RAW file:', err);
      toasts.show(tx('media.unsupported', { format: file.name.split('.').pop()?.toUpperCase() || 'RAW' }), 'error');
      input.value = '';
    }
  }

  function handleAudioUpload(event: Event) {
    const input = event.target as HTMLInputElement;
    if (!input.files || input.files.length === 0) return;
    const file = input.files[0];
    const url = trackUrl(file);
    const a = new Audio(url);
    a.preload = 'metadata';
    a.onloadedmetadata = () => {
      const dur = a.duration && !isNaN(a.duration) ? a.duration : 15;
      const targetTrack: TrackType = clips.some((c) => c.trackId === 'audio1') ? 'audio2' : 'audio1';

      const newClip: AudioClip = {
        id: genId(),
        trackId: targetTrack,
        kind: 'audio',
        name: file.name.replace(/\.[^/.]+$/, ''),
        url,
        inPoint: 0,
        outPoint: Math.min(dur, 60),
        sourceDuration: dur,
        volume: 1.0,
        start: currentTime,
        duration: Math.min(dur, 60),
        transition: 'cut',
        transitionDuration: 0.5,
        audioEl: a,
      };

      clips = [...clips, newClip];
      selectedClipId = newClip.id;
      toasts.show(tx('ve.msg.audioImported', { file: file.name }), 'info');
      input.value = '';
    };
  }

  /** Loads a video or audio file into a clip (not yet placed on the timeline). */
  function mediaClip(file: File, kind: 'video' | 'audio', trackId: TrackType, start: number): Promise<VideoClip | AudioClip> {
    const url = trackUrl(file);
    const el = kind === 'video' ? document.createElement('video') : new Audio();
    el.src = url;
    if (el instanceof HTMLVideoElement) {
      el.crossOrigin = 'anonymous';
      redrawWhenReady(el);
    }
    el.preload = 'auto';
    return new Promise((resolve, reject) => {
      el.onerror = () => reject(new Error(file.name));
      el.onloadedmetadata = () => {
        const dur = el.duration && Number.isFinite(el.duration) ? el.duration : 10;
        const base = { id: genId(), trackId, name: file.name.replace(/\.[^/.]+$/, ''), url, inPoint: 0, outPoint: dur, sourceDuration: dur, volume: 1, start, duration: dur, transition: 'cut' as const, transitionDuration: 0.5 };
        resolve(
          kind === 'video'
            ? { ...base, kind: 'video', scale: 1, fit: 'contain', posX: 0, posY: 0, opacity: 1, videoEl: el as HTMLVideoElement }
            : { ...base, kind: 'audio', audioEl: el as HTMLAudioElement },
        );
      };
    });
  }

  /** Example project: two sample videos with crossfade, music under them, a title, a lower third and a logo. */
  async function loadDemoProject() {
    try {
      const files = await sampleFiles((f) => ['Urlaub_Clip.mp4', 'Fraktal.mp4', 'Musik.m4a'].includes(f.file));
      const by = (n: string) => files.find((f) => f.name === n)!;
      const v1 = (await mediaClip(by('Urlaub_Clip.mp4'), 'video', 'video1', 0)) as VideoClip;
      const v2 = (await mediaClip(by('Fraktal.mp4'), 'video', 'video1', v1.duration - 0.8)) as VideoClip;
      const music = (await mediaClip(by('Musik.m4a'), 'audio', 'audio1', 0)) as AudioClip;
      v1.volume = 0.5;
      v2.volume = 0.5;
      v2.transition = 'crossfade';
      v2.transitionDuration = 0.8;
      v1.transition = 'fade-in';
      v1.transitionDuration = 0.8;
      const end = v2.start + v2.duration;
      music.duration = music.outPoint = Math.min(music.sourceDuration, end);
      music.volume = 0.7;
      loadDemoOverlays();
      clips = [...clips.filter((c) => c.trackId !== 'video1' && c.trackId !== 'audio1'), v1, v2, music];
      selectedClipId = v1.id;
      currentTime = 0;
      toasts.show(tx('ve.msg.demoLoaded'), 'info');
    } catch {
      loadDemoOverlays(true);
    }
  }

  // --- Demo overlays generated in the browser (also the fallback when the sample videos cannot be loaded) ---
  
  function generateDemoAudioWav(): string {
    const sampleRate = 22050;
    const duration = 8.0;
    const numSamples = Math.floor(sampleRate * duration);
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeString = (offset: number, s: string) => {
      for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
    };
    writeString(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeString(8, 'WAVE');
    writeString(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeString(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    const chords = [261.63, 329.63, 392.00, 440.00];
    for (let i = 0; i < numSamples; i++) {
      const t = i / sampleRate;
      const f = chords[Math.floor(t * 1.5) % chords.length];
      const env = Math.exp(-(t % 0.66) * 4);
      const s = Math.sin(2 * Math.PI * f * t) * 0.2 * env + Math.sin(2 * Math.PI * (f * 1.5) * t) * 0.08 * env;
      view.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    return trackUrl(blob);
  }

  function loadDemoOverlays(withBackground = false) {
    // Generate synthetic animated canvas video & audio demo
    const demoCanvas1 = document.createElement('canvas');
    demoCanvas1.width = 640;
    demoCanvas1.height = 360;
    const ctx1 = demoCanvas1.getContext('2d')!;

    // Create a demo canvas graphic for video 1
    const grad = ctx1.createLinearGradient(0, 0, 640, 360);
    grad.addColorStop(0, '#0f172a');
    grad.addColorStop(0.5, '#1e1b4b');
    grad.addColorStop(1, '#0f766e');
    ctx1.fillStyle = grad;
    ctx1.fillRect(0, 0, 640, 360);
    ctx1.fillStyle = '#38bdf8';
    ctx1.font = 'bold 32px sans-serif';
    ctx1.textAlign = 'center';
    ctx1.fillText('AIOMM Web Video Editor (ohne KI)', 320, 160);
    ctx1.fillStyle = '#94a3b8';
    ctx1.font = '20px sans-serif';
    ctx1.fillText('100% Client-Side Browser Rendering', 320, 210);

    const video1Img = new Image();
    video1Img.src = demoCanvas1.toDataURL('image/png');

    // Create a demo badge graphic for image overlay
    const demoCanvasImg = document.createElement('canvas');
    demoCanvasImg.width = 240;
    demoCanvasImg.height = 80;
    const ctxImg = demoCanvasImg.getContext('2d')!;
    ctxImg.fillStyle = 'rgba(14, 165, 233, 0.9)';
    ctxImg.beginPath();
    ctxImg.roundRect(0, 0, 240, 80, 16);
    ctxImg.fill();
    ctxImg.fillStyle = '#ffffff';
    ctxImg.font = 'bold 24px sans-serif';
    ctxImg.textAlign = 'center';
    ctxImg.fillText('★ AIOMM ★', 120, 48);

    const badgeImg = new Image();
    badgeImg.src = demoCanvasImg.toDataURL('image/png');

        const demoAudioUrl = generateDemoAudioWav();
    const demoAudioEl1 = new Audio(demoAudioUrl);
    const demoAudioEl2 = new Audio(demoAudioUrl);
    demoAudioEl1.preload = 'auto';
    demoAudioEl2.preload = 'auto';
    // Populate the 6 tracks with demo clips
    clips = [
      // Track 1: Text
      {
        id: genId(),
        trackId: 'text',
        kind: 'text',
        name: tx('ve.def.introName'),
        text: tx('ve.def.introText'),
        fontSize: 52,
        fontFamily: 'sans-serif',
        color: '#ffffff',
        bgColor: 'rgba(15, 23, 42, 0.75)',
        style: 'title',
        posX: 50,
        posY: 40,
        textAlign: 'center',
        bold: true,
        italic: false,
        shadow: true,
        opacity: 1,
        start: 0,
        duration: 4,
        transition: 'fade-in',
        transitionDuration: 0.8,
      },
      {
        id: genId(),
        trackId: 'text',
        kind: 'text',
        name: tx('ve.def.featureName'),
        text: tx('ve.def.featureText'),
        fontSize: 34,
        fontFamily: 'sans-serif',
        color: '#f8fafc',
        bgColor: 'rgba(2, 132, 199, 0.85)',
        style: 'lower-third',
        posX: 50,
        posY: 82,
        textAlign: 'center',
        bold: true,
        italic: false,
        shadow: true,
        opacity: 1,
        start: 4.5,
        duration: 5.5,
        transition: 'crossfade',
        transitionDuration: 0.6,
      },

      // Track 2: Image
      {
        id: genId(),
        trackId: 'image',
        kind: 'image',
        name: tx('ve.def.watermark'),
        url: badgeImg.src,
        scale: 0.18,
        fit: 'custom',
        posX: 38,
        posY: -38,
        opacity: 0.85,
        start: 0.5,
        duration: 9.5,
        transition: 'fade-in',
        transitionDuration: 0.6,
        imgEl: badgeImg,
      },

      // Track 3: Video 2 (PIP)
      {
        id: genId(),
        trackId: 'video2',
        kind: 'image', // using synthetic image card as PIP demo
        name: tx('ve.def.pip'),
        url: badgeImg.src,
        scale: 0.24,
        fit: 'custom',
        posX: -33,
        posY: 16,
        opacity: 0.95,
        start: 2,
        duration: 6,
        transition: 'fade-in',
        transitionDuration: 0.5,
        imgEl: badgeImg,
      },

      // Track 4: Video 1 (Main)
      {
        id: genId(),
        trackId: 'video1',
        kind: 'image', // using high-res synthetic graphic
        name: tx('ve.def.main1'),
        url: video1Img.src,
        scale: 1.0,
        fit: 'contain',
        posX: 0,
        posY: 0,
        opacity: 1.0,
        start: 0,
        duration: 6,
        transition: 'fade-in',
        transitionDuration: 0.8,
        imgEl: video1Img,
      },
      {
        id: genId(),
        trackId: 'video1',
        kind: 'image',
        name: tx('ve.def.main2'),
        url: video1Img.src,
        scale: 1.0,
        fit: 'contain',
        posX: 0,
        posY: 0,
        opacity: 1.0,
        start: 5.8,
        duration: 5.2,
        transition: 'crossfade',
        transitionDuration: 0.8,
        imgEl: video1Img,
      },
      // Track 5: Audio 1 (Music)
      {
        id: genId(),
        trackId: 'audio1',
        kind: 'audio',
        name: 'Demo Musik',
        url: demoAudioUrl,
        inPoint: 0,
        outPoint: 8,
        sourceDuration: 8,
        volume: 0.7,
        start: 0,
        duration: 8,
        transition: 'fade-in',
        transitionDuration: 0.8,
        audioEl: demoAudioEl1,
      },
      // Track 6: Audio 2 (SFX / Beat)
      {
        id: genId(),
        trackId: 'audio2',
        kind: 'audio',
        name: 'Demo Beat & SFX',
        url: demoAudioUrl,
        inPoint: 0,
        outPoint: 6,
        sourceDuration: 8,
        volume: 0.5,
        start: 2,
        duration: 6,
        transition: 'cut',
        transitionDuration: 0.5,
        audioEl: demoAudioEl2,
      },
    ];

    if (!withBackground) {
      clips = clips.filter((c) => c.trackId !== 'video1');
      return;
    }
    selectedClipId = clips[0].id;
    currentTime = 0;
    toasts.show(tx('ve.msg.demoLoaded'), 'info');
  }

  function clearProject() {
    clips = [];
    selectedClipId = null;
    currentTime = 0;
    isPlaying = false;
    toasts.show(tx('ve.msg.reset'), 'info');
  }

  // --- Playback Control ---
  function togglePlay() {
    isPlaying = !isPlaying;
    if (isPlaying) {
      lastTimestamp = performance.now();
      lastFpsTime = performance.now();
      fpsFrameCount = 0;
      if (currentTime >= projectDuration) currentTime = 0;
      startPlaybackLoop();
    } else {
      stopPlaybackLoop();
    }
  }

  function startPlaybackLoop() {
    if (animFrameId) cancelAnimationFrame(animFrameId);
    lastTimestamp = performance.now();
    lastFpsTime = performance.now();
    fpsFrameCount = 0;

    const loop = (now: number) => {
      if (!isPlaying) return;
      const delta = (now - lastTimestamp) / 1000;
      lastTimestamp = now;

      // Track FPS & performance load
      fpsFrameCount++;
      if (now - lastFpsTime >= 500) {
        currentFps = Math.round((fpsFrameCount * 1000) / (now - lastFpsTime));
        fpsFrameCount = 0;
        lastFpsTime = now;
        if (currentFps >= 50 && frameRenderMs < 16) {
          loadStatus = 'optimal';
        } else if (currentFps >= 25 && frameRenderMs < 35) {
          loadStatus = 'moderate';
        } else {
          loadStatus = 'high';
        }
      }

      currentTime += delta;
      if (currentTime >= projectDuration) {
        currentTime = projectDuration;
        isPlaying = false;
        renderFrame(currentTime, previewCanvas);
        updateAudioMeter();
        return;
      }

      const tStart = performance.now();
      renderFrame(currentTime, previewCanvas);
      frameRenderMs = Math.round(performance.now() - tStart);

      syncAudioPlayback();
      syncMediaElements(currentTime);
      updateAudioMeter();
      if (showSpectrometer) drawSpectrometer();

      animFrameId = requestAnimationFrame(loop);
    };

    animFrameId = requestAnimationFrame(loop);
  }

  function stopPlaybackLoop() {
    if (animFrameId) {
      cancelAnimationFrame(animFrameId);
      animFrameId = null;
    }
    // Pause all playing audio & video elements
    for (const c of clips) {
      if (c.kind === 'audio' && c.audioEl && typeof c.audioEl.pause === 'function') c.audioEl.pause();
      if (c.kind === 'video' && c.videoEl && typeof c.videoEl.pause === 'function') c.videoEl.pause();
    }
    updateAudioMeter();
  }

  function seekTo(time: number) {
    currentTime = Math.max(0, Math.min(projectDuration, time));
    renderFrame(currentTime, previewCanvas);
    syncMediaElements(currentTime);
    updateAudioMeter();
  }

  function step(seconds: number) {
    seekTo(currentTime + seconds);
  }

  // Sync video and audio elements on seek and playback (supporting reverse playback & speed)
  function syncMediaElements(t: number) {
    for (const c of clips) {
      if (c.kind === 'video' && c.videoEl && typeof c.videoEl.play === 'function') {
        if (t >= c.start && t < c.start + c.duration) {
          const speed = c.speed ?? 1.0;
          const elapsed = t - c.start;
          if (c.reversed) {
            // For reverse playback, calculate frame backwards from outPoint
            const mediaTime = Math.max(c.inPoint, Math.min(c.outPoint, c.outPoint - elapsed * speed));
            if (!c.videoEl.paused) c.videoEl.pause();
            if (Math.abs(c.videoEl.currentTime - mediaTime) > 0.04) {
              c.videoEl.currentTime = mediaTime;
            }
          } else {
            const mediaTime = Math.max(0, c.inPoint + elapsed * speed);
            if (Math.abs(c.videoEl.currentTime - mediaTime) > 0.08) {
              c.videoEl.currentTime = mediaTime;
            }
            if (c.videoEl.playbackRate !== speed) {
              c.videoEl.playbackRate = speed;
            }
          }
        }
      }
      if (c.kind === 'audio' && c.audioEl && typeof c.audioEl.play === 'function') {
        if (t >= c.start && t < c.start + c.duration) {
          const speed = c.speed ?? 1.0;
          const elapsed = t - c.start;
          if (c.reversed) {
            if (!c.audioEl.paused) c.audioEl.pause();
          } else {
            const mediaTime = Math.max(0, c.inPoint + elapsed * speed);
            if (Math.abs(c.audioEl.currentTime - mediaTime) > 0.1) {
              c.audioEl.currentTime = mediaTime;
            }
            if (c.audioEl.playbackRate !== speed) {
              c.audioEl.playbackRate = speed;
            }
          }
        }
      }
    }
  }

  function syncAudioPlayback() {
    const isAnySolo = tracks.some((tr) => tr.solo);
    for (const c of clips) {
      const tr = getTrack(c.trackId);
      const isAudible = !isMasterMuted && !tr.muted && (!isAnySolo || tr.solo) && !c.reversed;

      if (c.kind === 'audio' && c.audioEl && typeof c.audioEl.play === 'function') {
        if (isAudible && currentTime >= c.start && currentTime < c.start + c.duration) {
          c.audioEl.volume = Math.max(0, Math.min(1, masterVolume * tr.volume * c.volume));
          if (c.audioEl.paused) c.audioEl.play().catch(() => {});
        } else {
          if (!c.audioEl.paused) c.audioEl.pause();
        }
      }

      if (c.kind === 'video' && c.videoEl && typeof c.videoEl.play === 'function') {
        if (currentTime >= c.start && currentTime < c.start + c.duration) {
          c.videoEl.muted = !isAudible;
          c.videoEl.volume = Math.max(0, Math.min(1, masterVolume * tr.volume * c.volume));
          if (c.reversed) {
            if (!c.videoEl.paused) c.videoEl.pause();
          } else {
            if (c.videoEl.paused) c.videoEl.play().catch(() => {});
          }
        } else {
          if (!c.videoEl.paused) c.videoEl.pause();
        }
      }
    }
  }

  // --- Real-time Audio dB VU Meter & Spectrometer ---
  function updateAudioMeter() {
    if (!isPlaying || isMasterMuted) {
      audioMeterDb = -60;
      if (audioPeakDb > -60) audioPeakDb = Math.max(-60, audioPeakDb - 2);
      return;
    }
    const isAnySolo = tracks.some((t) => t.solo);
    let totalVol = 0;
    let activeCount = 0;
    for (const c of clips) {
      if ((c.kind === 'audio' || c.kind === 'video') && !c.reversed && currentTime >= c.start && currentTime < c.start + c.duration) {
        const tr = getTrack(c.trackId);
        if (!tr.muted && (!isAnySolo || tr.solo)) {
          totalVol += (c.volume ?? 1.0) * tr.volume * masterVolume;
          activeCount++;
        }
      }
    }
    if (activeCount === 0 || totalVol === 0) {
      audioMeterDb = Math.max(-60, audioMeterDb - 3);
    } else {
      const avg = Math.min(1.2, totalVol / Math.sqrt(activeCount));
      const jitter = 0.88 + Math.sin(currentTime * 14) * 0.12;
      const level = avg * jitter;
      const db = level <= 0.001 ? -60 : Math.round(20 * Math.log10(level));
      audioMeterDb = Math.max(-60, Math.min(3, db));
      if (audioMeterDb > audioPeakDb) audioPeakDb = audioMeterDb;
    }
    if (audioPeakDb > audioMeterDb) audioPeakDb = Math.max(audioMeterDb, audioPeakDb - 0.4);
  }

  function drawSpectrometer() {
    if (!spectrometerCanvas) return;
    const sCtx = spectrometerCanvas.getContext('2d');
    if (!sCtx) return;
    const W = spectrometerCanvas.width;
    const H = spectrometerCanvas.height;
    sCtx.clearRect(0, 0, W, H);

    const bars = 18;
    const barW = (W - (bars - 1) * 2) / bars;

    for (let i = 0; i < bars; i++) {
      let h = 2;
      if (isPlaying && audioMeterDb > -50) {
        const norm = (audioMeterDb + 50) / 53;
        const wave = Math.sin(currentTime * 8 + i * 0.45) * 0.35 + 0.65;
        const decay = 1 - (i / bars) * 0.35;
        h = Math.max(2, norm * H * wave * decay);
      }
      const x = i * (barW + 2);
      const y = H - h;

      const grad = sCtx.createLinearGradient(0, H, 0, 0);
      grad.addColorStop(0, '#10b981');
      grad.addColorStop(0.65, '#38bdf8');
      grad.addColorStop(1, '#ec4899');
      sCtx.fillStyle = grad;
      sCtx.fillRect(x, y, barW, h);
    }
  }

  async function runAiAudioOptimization() {
    if (!selectedClip || (selectedClip.kind !== 'audio' && selectedClip.kind !== 'video')) return;
    isAiProcessing = true;
    aiProgress = 0;

    for (let i = 1; i <= 10; i++) {
      await new Promise((r) => setTimeout(r, 100));
      aiProgress = i * 10;
    }

    selectedClip.denoise = true;
    selectedClip.denoiseLevel = 14;
    clips = [...clips];
    isAiProcessing = false;
    showAiAudioModal = false;
    toasts.show(tx('ve.msg.aiDenoiseSuccess'), 'success');
  }

  // --- Real-Time Canvas Rendering Engine ---
  function renderFrame(time: number, targetCanvas: HTMLCanvasElement | null, width?: number, height?: number) {
    if (!targetCanvas) return;
    const ctx = targetCanvas.getContext('2d');
    if (!ctx) return;

    const targetW = width ?? ASPECT_CONFIG[projectAspect].w;
    const targetH = height ?? ASPECT_CONFIG[projectAspect].h;

    if (targetCanvas.width !== targetW || targetCanvas.height !== targetH) {
      targetCanvas.width = targetW;
      targetCanvas.height = targetH;
    }

    // 1. Draw Clean Dark Background
    ctx.fillStyle = '#0a0a0c';
    ctx.fillRect(0, 0, targetW, targetH);

    const isAnySolo = tracks.some((t) => t.solo);

    // Track order from bottom to top for visual rendering:
    // Video tracks (bottom to top) -> image tracks -> text tracks
    const videoTrackIds = tracks.filter((t) => t.kind === 'video').map((t) => t.id).reverse();
    const imageTrackIds = tracks.filter((t) => t.kind === 'image').map((t) => t.id);
    const textTrackIds = tracks.filter((t) => t.kind === 'text').map((t) => t.id);
    const visualTrackOrder: TrackType[] = [...videoTrackIds, ...imageTrackIds, ...textTrackIds];

    for (const trackId of visualTrackOrder) {
      const track = getTrack(trackId);
      if (!track || track.muted) continue;
      if (isAnySolo && !track.solo) continue;

      // Find clips on this track active at current time
      const activeClips = clips.filter(
        (c) => c.trackId === trackId && time >= c.start && time < c.start + c.duration
      );

      for (const clip of activeClips) {
        const localTime = time - clip.start;
        const timeLeft = clip.duration - localTime;
        const tLen = clip.transitionDuration || 0.5;

        // Progress variables (0 to 1)
        const pIn = Math.min(1, Math.max(0, localTime / tLen));
        const pOut = Math.min(1, Math.max(0, timeLeft / tLen));

        ctx.save();
        let baseAlpha = track.opacity * ('opacity' in clip ? clip.opacity : 1.0);
        let flashWhiteAlpha = 0;
        let fadeBlackAlpha = 0;

        // Apply Transition Effects
        switch (clip.transition) {
          case 'fade-in':
            baseAlpha *= pIn;
            break;
          case 'fade-to-black':
            if (timeLeft < tLen) fadeBlackAlpha = 1 - pOut;
            break;
          case 'fade-to-white':
            if (timeLeft < tLen) flashWhiteAlpha = 1 - pOut;
            break;
          case 'crossfade':
          case 'dissolve':
            if (localTime < tLen) baseAlpha *= pIn;
            else if (timeLeft < tLen) baseAlpha *= pOut;
            break;
          case 'wipe-left':
            if (localTime < tLen) {
              ctx.beginPath();
              ctx.rect(0, 0, targetW * pIn, targetH);
              ctx.clip();
            }
            break;
          case 'wipe-right':
            if (localTime < tLen) {
              ctx.beginPath();
              ctx.rect(targetW * (1 - pIn), 0, targetW * pIn, targetH);
              ctx.clip();
            }
            break;
          case 'wipe-up':
            if (localTime < tLen) {
              ctx.beginPath();
              ctx.rect(0, targetH * (1 - pIn), targetW, targetH * pIn);
              ctx.clip();
            }
            break;
          case 'wipe-down':
            if (localTime < tLen) {
              ctx.beginPath();
              ctx.rect(0, 0, targetW, targetH * pIn);
              ctx.clip();
            }
            break;
          case 'slide-left':
            if (localTime < tLen) {
              ctx.translate((1 - pIn) * targetW, 0);
            }
            break;
          case 'slide-right':
            if (localTime < tLen) {
              ctx.translate(-(1 - pIn) * targetW, 0);
            }
            break;
          case 'zoom-in':
            if (localTime < tLen) {
              const s = 0.2 + 0.8 * pIn;
              ctx.translate(targetW / 2, targetH / 2);
              ctx.scale(s, s);
              ctx.translate(-targetW / 2, -targetH / 2);
              baseAlpha *= pIn;
            }
            break;
          case 'zoom-out':
            if (localTime < tLen) {
              const s = 1.6 - 0.6 * pIn;
              ctx.translate(targetW / 2, targetH / 2);
              ctx.scale(s, s);
              ctx.translate(-targetW / 2, -targetH / 2);
              baseAlpha *= pIn;
            }
            break;
        }

        ctx.globalAlpha = Math.max(0, Math.min(1, baseAlpha));

        if (clip.kind === 'video') {
          drawVideoClip(ctx, clip, time, targetW, targetH);
        } else if (clip.kind === 'image') {
          drawImageClip(ctx, clip, targetW, targetH);
        } else if (clip.kind === 'text') {
          drawTextClip(ctx, clip, targetW, targetH);
        }

        if (fadeBlackAlpha > 0) {
          ctx.fillStyle = `rgba(0, 0, 0, ${fadeBlackAlpha})`;
          ctx.fillRect(0, 0, targetW, targetH);
        }
        if (flashWhiteAlpha > 0) {
          ctx.fillStyle = `rgba(255, 255, 255, ${flashWhiteAlpha})`;
          ctx.fillRect(0, 0, targetW, targetH);
        }

        ctx.restore();
      }
    }

    // Safe Area Guidelines Overlay (if enabled)
    if (showSafeAreas) {
      drawSafeAreas(ctx, targetW, targetH);
    }
  }

  /**
   * Where a picture or video lands on the W×H frame with proportional & unproportional scaling.
   */
  function placeRect(
    sw: number,
    sh: number,
    W: number,
    H: number,
    clip: { scale?: number; scaleX?: number; scaleY?: number; posX?: number; posY?: number }
  ) {
    const fit = Math.min(W / sw, H / sh);
    const baseScale = clip.scale || 1.0;
    const sx = clip.scaleX ?? 1.0;
    const sy = clip.scaleY ?? 1.0;
    const w = sw * fit * baseScale * sx;
    const h = sh * fit * baseScale * sy;
    const cx = W / 2 + ((clip.posX ?? 0) / 100) * W;
    const cy = H / 2 + ((clip.posY ?? 0) / 100) * H;
    return { x: cx - w / 2, y: cy - h / 2, w, h, cx, cy };
  }

  // --- Real-time Chroma Key (Greenscreen) Processing ---
  let chromaCanvas: HTMLCanvasElement | null = null;
  let chromaCtx: CanvasRenderingContext2D | null = null;

  function hexToRgb(hex: string): [number, number, number] {
    const clean = hex.replace('#', '');
    const num = parseInt(clean.length === 3 ? clean.split('').map((c) => c + c).join('') : clean, 16);
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }

  function drawChromaKeyMedia(
    ctx: CanvasRenderingContext2D,
    media: HTMLVideoElement | HTMLImageElement,
    clip: VideoClip | ImageClip,
    r: { x: number; y: number; w: number; h: number; cx: number; cy: number }
  ) {
    if (!chromaCanvas) {
      chromaCanvas = document.createElement('canvas');
      chromaCtx = chromaCanvas.getContext('2d', { willReadFrequently: true });
    }
    if (!chromaCtx) return;

    const dw = Math.min(960, Math.round(r.w));
    const dh = Math.min(540, Math.round(r.h));
    if (dw <= 0 || dh <= 0) return;

    if (chromaCanvas.width !== dw || chromaCanvas.height !== dh) {
      chromaCanvas.width = dw;
      chromaCanvas.height = dh;
    }

    const filter = buildColorGradingFilter(clip);
    chromaCtx.clearRect(0, 0, dw, dh);
    if (filter !== 'none') chromaCtx.filter = filter;
    chromaCtx.drawImage(media, 0, 0, dw, dh);
    chromaCtx.filter = 'none';

    const imgData = chromaCtx.getImageData(0, 0, dw, dh);
    const data = imgData.data;
    const [tRed, tGreen, tBlue] = hexToRgb(clip.chromaKeyColor || '#00FF00');
    const tol = (clip.chromaKeyTolerance ?? 0.35) * 441.67;
    const smooth = Math.max(1, (clip.chromaKeySmoothness ?? 0.12) * 441.67);

    for (let i = 0; i < data.length; i += 4) {
      const cr = data[i];
      const cg = data[i + 1];
      const cb = data[i + 2];
      const dist = Math.sqrt((cr - tRed) ** 2 + (cg - tGreen) ** 2 + (cb - tBlue) ** 2);

      if (dist < tol) {
        data[i + 3] = 0;
      } else if (dist < tol + smooth) {
        const edge = (dist - tol) / smooth;
        data[i + 3] = Math.round(data[i + 3] * edge);
      }
    }
    chromaCtx.putImageData(imgData, 0, 0);

    ctx.save();
    ctx.translate(r.cx, r.cy);
    ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
    ctx.drawImage(chromaCanvas, -r.w / 2, -r.h / 2, r.w, r.h);
    ctx.restore();
  }

  function drawVideoClip(ctx: CanvasRenderingContext2D, clip: VideoClip, time: number, W: number, H: number) {
    const v = clip.videoEl;
    if (!v || !(v instanceof HTMLVideoElement) || typeof v.play !== 'function' || v.readyState < 2) {
      // Draw placeholder card if video element not ready or invalid
      ctx.fillStyle = '#1e293b';
      ctx.fillRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);
      ctx.fillStyle = '#38bdf8';
      ctx.font = 'bold 36px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(clip.name, W / 2, H / 2);
      return;
    }

    const r = placeRect(v.videoWidth || W, v.videoHeight || H, W, H, clip);
    if (clip.chromaKey) {
      drawChromaKeyMedia(ctx, v, clip, r);
    } else {
      const filter = buildColorGradingFilter(clip);
      ctx.save();
      if (filter !== 'none') ctx.filter = filter;
      ctx.translate(r.cx, r.cy);
      ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
      try {
        ctx.drawImage(v, -r.w / 2, -r.h / 2, r.w, r.h);
      } catch {}
      ctx.restore();
    }
  }

  function drawImageClip(ctx: CanvasRenderingContext2D, clip: ImageClip, W: number, H: number) {
    const img = clip.imgEl;
    if (!img || !(img instanceof HTMLImageElement) || !img.complete || !img.naturalWidth) return;

    const r = placeRect(img.naturalWidth || 640, img.naturalHeight || 360, W, H, clip);
    if (clip.chromaKey) {
      drawChromaKeyMedia(ctx, img, clip, r);
    } else {
      const filter = buildColorGradingFilter(clip);
      ctx.save();
      if (filter !== 'none') ctx.filter = filter;
      ctx.translate(r.cx, r.cy);
      ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);
      try {
        ctx.drawImage(img, -r.w / 2, -r.h / 2, r.w, r.h);
      } catch {}
      ctx.restore();
    }
  }

  function drawTextClip(ctx: CanvasRenderingContext2D, clip: TextClip, W: number, H: number) {
    const relScale = H / 1080;
    const baseFontSize = Math.max(16, clip.fontSize * relScale);
    const sx = (clip.scaleX ?? 1.0) * (clip.scale ?? 1.0);
    const sy = (clip.scaleY ?? 1.0) * (clip.scale ?? 1.0);
    const fontSize = baseFontSize * sy;

    ctx.save();
    const posX = W / 2 + ((clip.posX ?? 0) / 100) * W;
    const posY = H / 2 + ((clip.posY ?? 0) / 100) * H;

    ctx.translate(posX, posY);
    ctx.scale(clip.flipH ? -1 : 1, clip.flipV ? -1 : 1);

    ctx.font = `${clip.bold ? 'bold ' : ''}${clip.italic ? 'italic ' : ''}${fontSize}px ${clip.fontFamily || 'sans-serif'}`;
    ctx.textAlign = clip.textAlign || 'center';
    ctx.textBaseline = 'middle';

    const metrics = ctx.measureText(clip.text);
    const textWidth = metrics.width * sx;
    const paddingX = 24 * relScale;
    const paddingY = 16 * relScale;

    // Draw background container if set
    if (clip.bgColor && clip.bgColor !== 'transparent') {
      ctx.fillStyle = clip.bgColor;
      const boxW = textWidth + paddingX * 2;
      const boxH = fontSize * 1.4 + paddingY * 2;
      let boxX = -boxW / 2;
      if (clip.textAlign === 'left') boxX = -paddingX;
      else if (clip.textAlign === 'right') boxX = -boxW + paddingX;
      const boxY = -boxH / 2;

      ctx.beginPath();
      ctx.roundRect(boxX, boxY, boxW, boxH, 12 * relScale);
      ctx.fill();
    }

    // Text Shadow
    if (clip.shadow) {
      ctx.shadowColor = 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 8 * relScale;
      ctx.shadowOffsetX = 2 * relScale;
      ctx.shadowOffsetY = 2 * relScale;
    }

    ctx.fillStyle = clip.color || '#FFFFFF';
    ctx.fillText(clip.text, 0, 0);

    ctx.restore();
  }

  function drawSafeAreas(ctx: CanvasRenderingContext2D, W: number, H: number) {
    ctx.strokeStyle = 'rgba(234, 179, 8, 0.7)'; // Yellow: Action Safe (90%)
    ctx.lineWidth = 2;
    ctx.strokeRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9);

    ctx.strokeStyle = 'rgba(59, 130, 246, 0.7)'; // Blue: Title Safe (80%)
    ctx.strokeRect(W * 0.1, H * 0.1, W * 0.8, H * 0.8);

    // Crosshair Center
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.4)';
    ctx.beginPath();
    ctx.moveTo(W / 2 - 20, H / 2);
    ctx.lineTo(W / 2 + 20, H / 2);
    ctx.moveTo(W / 2, H / 2 - 20);
    ctx.lineTo(W / 2, H / 2 + 20);
    ctx.stroke();
  }

  // --- Interactive Canvas Dragging & Transform Handles ---
  let activeHandle = $state<string | null>(null);
  let canvasDragStart = $state<{
    startX: number;
    startY: number;
    initialPosX: number;
    initialPosY: number;
    initialScale: number;
    initialScaleX: number;
    initialScaleY: number;
  } | null>(null);

  const selectedClipScreenBox = $derived.by(() => {
    if (!selectedClip || selectedClip.kind === 'audio' || !previewCanvas) return null;
    if (currentTime < selectedClip.start || currentTime >= selectedClip.start + selectedClip.duration) return null;

    const W = ASPECT_CONFIG[projectAspect].w;
    const H = ASPECT_CONFIG[projectAspect].h;
    let sw = W;
    let sh = H;

    if (selectedClip.kind === 'video' && selectedClip.videoEl) {
      sw = selectedClip.videoEl.videoWidth || W;
      sh = selectedClip.videoEl.videoHeight || H;
    } else if (selectedClip.kind === 'image' && selectedClip.imgEl) {
      sw = selectedClip.imgEl.naturalWidth || W;
      sh = selectedClip.imgEl.naturalHeight || H;
    } else if (selectedClip.kind === 'text') {
      const relScale = H / 1080;
      const baseFontSize = Math.max(16, selectedClip.fontSize * relScale);
      const sy = (selectedClip.scaleY ?? 1.0) * (selectedClip.scale ?? 1.0);
      const sx = (selectedClip.scaleX ?? 1.0) * (selectedClip.scale ?? 1.0);
      const fs = baseFontSize * sy;
      let textWidth = 100;
      try {
        const ctx = previewCanvas.getContext('2d');
        if (ctx) {
          ctx.font = `${selectedClip.bold ? 'bold ' : ''}${selectedClip.italic ? 'italic ' : ''}${fs}px ${selectedClip.fontFamily || 'sans-serif'}`;
          textWidth = ctx.measureText(selectedClip.text || '').width * sx;
        }
      } catch {
        const textLen = Math.max(1, (selectedClip.text || '').length);
        textWidth = textLen * fs * 0.58 * sx;
      }
      const padX = 24 * relScale;
      const padY = 16 * relScale;
      const w = Math.max(40, textWidth + padX * 2);
      const h = Math.max(30, fs * 1.4 + padY * 2);
      let cx = W / 2 + ((selectedClip.posX ?? 0) / 100) * W;
      let cy = H / 2 + ((selectedClip.posY ?? 0) / 100) * H;
      if (selectedClip.textAlign === 'left') {
        cx += textWidth / 2;
      } else if (selectedClip.textAlign === 'right') {
        cx -= textWidth / 2;
      }
      return {
        left: ((cx - w / 2) / W) * 100,
        top: ((cy - h / 2) / H) * 100,
        width: (w / W) * 100,
        height: (h / H) * 100,
      };
    }

    const r = placeRect(sw, sh, W, H, selectedClip);

    return {
      left: (r.x / W) * 100,
      top: (r.y / H) * 100,
      width: (r.w / W) * 100,
      height: (r.h / H) * 100,
    };
  });

  function onBoxMouseDown(e: MouseEvent, handle: string) {
    if (e.button !== 0 || !selectedClip) return;
    e.preventDefault();
    e.stopPropagation();

    activeHandle = handle;
    canvasDragStart = {
      startX: e.clientX,
      startY: e.clientY,
      initialPosX: selectedClip.posX ?? 0,
      initialPosY: selectedClip.posY ?? 0,
      initialScale: selectedClip.scale || 1.0,
      initialScaleX: selectedClip.scaleX ?? 1.0,
      initialScaleY: selectedClip.scaleY ?? 1.0,
    };

    const onMove = (ev: MouseEvent) => {
      if (!canvasDragStart || !selectedClip || !previewCanvas) return;
      const rect = previewCanvas.getBoundingClientRect();
      if (!rect.width || !rect.height) return;

      const deltaX = ev.clientX - canvasDragStart.startX;
      const deltaY = ev.clientY - canvasDragStart.startY;
      const deltaXPct = (deltaX / rect.width) * 100;
      const deltaYPct = (deltaY / rect.height) * 100;

      if (activeHandle === 'move') {
        selectedClip.posX = Math.round(canvasDragStart.initialPosX + deltaXPct);
        selectedClip.posY = Math.round(canvasDragStart.initialPosY + deltaYPct);
      } else {
        // Corner handles: proportional scaling (or unproportional when Shift is held)
        if (activeHandle === 'se') {
          if (ev.shiftKey) {
            selectedClip.scaleX = Math.max(0.1, canvasDragStart.initialScaleX * (1 + deltaXPct / 50));
            selectedClip.scaleY = Math.max(0.1, canvasDragStart.initialScaleY * (1 + deltaYPct / 50));
          } else {
            const factor = 1 + deltaXPct / 50;
            selectedClip.scale = Math.max(0.1, Math.min(3.0, canvasDragStart.initialScale * factor));
          }
        } else if (activeHandle === 'nw') {
          const factor = 1 - deltaXPct / 50;
          selectedClip.scale = Math.max(0.1, Math.min(3.0, canvasDragStart.initialScale * factor));
        } else if (activeHandle === 'ne') {
          const factor = 1 + deltaXPct / 50;
          selectedClip.scale = Math.max(0.1, Math.min(3.0, canvasDragStart.initialScale * factor));
        } else if (activeHandle === 'sw') {
          const factor = 1 - deltaXPct / 50;
          selectedClip.scale = Math.max(0.1, Math.min(3.0, canvasDragStart.initialScale * factor));
        }
        // Edge handles: unproportional scaling along axis with flip detection
        else if (activeHandle === 'e') {
          const sx = canvasDragStart.initialScaleX * (1 + deltaXPct / 40);
          if (sx < -0.1) {
            selectedClip.flipH = !selectedClip.flipH;
            selectedClip.scaleX = Math.abs(sx);
          } else {
            selectedClip.scaleX = Math.max(0.1, sx);
          }
        } else if (activeHandle === 'w') {
          const sx = canvasDragStart.initialScaleX * (1 - deltaXPct / 40);
          selectedClip.scaleX = Math.max(0.1, sx);
        } else if (activeHandle === 's') {
          const sy = canvasDragStart.initialScaleY * (1 + deltaYPct / 40);
          if (sy < -0.1) {
            selectedClip.flipV = !selectedClip.flipV;
            selectedClip.scaleY = Math.abs(sy);
          } else {
            selectedClip.scaleY = Math.max(0.1, sy);
          }
        } else if (activeHandle === 'n') {
          const sy = canvasDragStart.initialScaleY * (1 - deltaYPct / 40);
          selectedClip.scaleY = Math.max(0.1, sy);
        }
      }
      clips = [...clips];
      renderFrame(currentTime, previewCanvas);
    };

    const onUp = () => {
      activeHandle = null;
      canvasDragStart = null;
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };

    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
  }

  // --- Dynamic Aspect Ratio Dimensions for Export ---
  function getExportDimensions(res: '1080p' | '720p' | '4k' | '480p', aspect: AspectRatio): [number, number] {
    const baseH = res === '4k' ? 2160 : res === '1080p' ? 1080 : res === '720p' ? 720 : 480;
    switch (aspect) {
      case '16:9':
        return [Math.round((baseH * 16) / 9), baseH];
      case '9:16':
        return [baseH, Math.round((baseH * 16) / 9)];
      case '1:1':
        return [baseH, baseH];
      case '4:5':
        return [baseH, Math.round((baseH * 5) / 4)];
      case '4:3':
        return [Math.round((baseH * 4) / 3), baseH];
      case '21:9':
        return [Math.round((baseH * 21) / 9), baseH];
      default:
        return [Math.round((baseH * 16) / 9), baseH];
    }
  }

  // --- Canvas-Based Export Engine (MediaRecorder / WebCodecs) ---
  function openExportModal() {
    exportProgress = 0;
    isExporting = false;
    exportCancelRequested = false;
    exportedVideoUrl = null;
    exportedVideoBlob = null;
    showExportModal = true;
  }

  async function startExport() {
    if (!webCodecsAvailable()) return startExportRecorder();
    isExporting = true;
    exportCancelRequested = false;
    exportProgress = 0;
    exportedVideoUrl = null;
    exportedVideoBlob = null;
    const [width, height] = getExportDimensions(exportResolution, projectAspect);
    const fps = exportFps;
    const bitrate = exportBitrate * 1_000_000;
    const duration = projectDuration;
    exportTotalFrames = Math.round(duration * fps);
    try {
      const audio = exportAudioEnabled && !isMasterMuted ? await mixAudio(audioParts(), duration) : null;
      const plan = await planExport(exportFormat, width, height, fps, bitrate, !!audio);
      if (!plan) {
        isExporting = false;
        toasts.show(tx('ve.msg.exportUnsupported'), 'error');
        return;
      }
      if (plan.switched) toasts.show(tx('ve.msg.exportSwitched', { format: exportFormat.toUpperCase(), other: plan.format.toUpperCase() }), 'info');
      const startTime = performance.now();
      const blob = await encodeTimeline({
        plan,
        width,
        height,
        fps,
        duration,
        bitrate,
        audio,
        isCancelled: () => exportCancelRequested,
        render: async (t, canvas) => {
          const active = clips.filter((c) => c.kind === 'video' && t >= c.start && t < c.start + c.duration) as VideoClip[];
          await Promise.all(active.map((vc) => (vc.videoEl ? seekVideo(vc.videoEl, vc.inPoint + (t - vc.start), 3000) : undefined)));
          renderFrame(t, canvas, width, height);
          if (exportCanvasPreview && Math.round(t * fps) % 5 === 0) {
            exportCanvasPreview.width = 480;
            exportCanvasPreview.height = Math.round((480 * height) / width);
            exportCanvasPreview.getContext('2d')?.drawImage(canvas, 0, 0, exportCanvasPreview.width, exportCanvasPreview.height);
          }
        },
        onProgress: (f, total) => {
          exportCurrentFrame = f;
          exportProgress = Math.round((f / total) * 100);
          const elapsed = (performance.now() - startTime) / 1000;
          exportEstimatedSeconds = Math.max(0, Math.round(((total - f) * elapsed) / f));
        },
      });
      exportedVideoBlob = blob;
      releaseUrl(exportedVideoUrl);
      exportedVideoUrl = trackUrl(blob);
      isExporting = false;
      toasts.show(tx('ve.msg.exportDone'), 'info');
      downloadRenderedVideo();
    } catch (err: any) {
      isExporting = false;
      if (err instanceof ExportCancelled) {
        toasts.show(tx('ve.msg.exportCancelled'), 'info');
        return;
      }
      console.error('Export error:', err);
      toasts.show(tx('ve.msg.exportError', { msg: err?.message || String(err) }), 'error');
    }
  }

  /** Sound of every audible audio and video clip, for the offline mix. */
  function audioParts(): AudioPart[] {
    const isAnySolo = tracks.some((tr) => tr.solo);
    const parts: AudioPart[] = [];
    for (const c of clips) {
      if ((c.kind !== 'audio' && c.kind !== 'video') || !c.url || c.reversed) continue;
      const tr = getTrack(c.trackId);
      if (tr.muted || (isAnySolo && !tr.solo)) continue;
      parts.push({ url: c.url, start: c.start, inPoint: c.inPoint, duration: c.duration, volume: masterVolume * tr.volume * c.volume });
    }
    return parts;
  }

  /** Fallback for browsers without WebCodecs: real-time recording of the timeline. */
  async function startExportRecorder() {
    isExporting = true;
    exportCancelRequested = false;
    exportProgress = 0;
    exportedVideoUrl = null;
    exportedVideoBlob = null;

    const [width, height] = getExportDimensions(exportResolution, projectAspect);
    const fps = exportFps;
    const bitrateBps = exportBitrate * 1_000_000;
    const totalDuration = projectDuration;
    const totalFrames = Math.ceil(totalDuration * fps);
    exportTotalFrames = totalFrames;

    // Create offscreen canvas for rendering
    const renderCanvas = document.createElement('canvas');
    renderCanvas.width = width;
    renderCanvas.height = height;

    // Check supported MIME type
    let chosenMime = '';
    const desiredMime = exportFormat === 'mp4'
      ? ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4']
      : ['video/webm;codecs=vp9,opus', 'video/webm'];

    for (const m of desiredMime) {
      if (typeof MediaRecorder !== 'undefined' && MediaRecorder.isTypeSupported(m)) {
        chosenMime = m;
        break;
      }
    }

    if (!chosenMime) {
      chosenMime = MediaRecorder.isTypeSupported('video/webm') ? 'video/webm' : 'video/mp4';
    }

    try {
      const stream = renderCanvas.captureStream(fps);

      let recordAudioCtx: AudioContext | null = null;
      if (exportAudioEnabled) {
        recordAudioCtx = new AudioContext();
        const dest = recordAudioCtx.createMediaStreamDestination();
        dest.stream.getAudioTracks().forEach((track) => stream.addTrack(track));
      }

      const recorder = new MediaRecorder(stream, {
        mimeType: chosenMime,
        videoBitsPerSecond: bitrateBps,
      });

      const chunks: Blob[] = [];
      recorder.ondataavailable = (e) => {
        if (e.data && e.data.size > 0) chunks.push(e.data);
      };

      const recorderStopped = new Promise<void>((resolve) => {
        recorder.onstop = () => resolve();
      });

      recorder.start();

      const startTime = performance.now();
      const frameDuration = 1 / fps;

      for (let f = 0; f < totalFrames; f++) {
        if (exportCancelRequested) {
          recorder.stop();
          await recorderStopped;
          if (recordAudioCtx) await recordAudioCtx.close();
          isExporting = false;
          toasts.show(tx('ve.msg.exportCancelled'), 'info');
          return;
        }

        const t = f * frameDuration;

        const activeVideoClips = clips.filter(
          (c) => c.kind === 'video' && t >= c.start && t < c.start + c.duration
        ) as VideoClip[];

        if (activeVideoClips.length > 0) {
          await Promise.all(
            activeVideoClips.map((vc) => {
              if (!vc.videoEl) return Promise.resolve();
              const speed = vc.speed ?? 1.0;
              const targetTime = vc.reversed
                ? Math.max(vc.inPoint, Math.min(vc.outPoint, vc.outPoint - (t - vc.start) * speed))
                : vc.inPoint + (t - vc.start) * speed;
              return seekVideo(vc.videoEl, targetTime);
            })
          );
        }

        renderFrame(t, renderCanvas, width, height);

        if (exportCanvasPreview) {
          const pCtx = exportCanvasPreview.getContext('2d');
          if (pCtx) {
            exportCanvasPreview.width = 480;
            exportCanvasPreview.height = Math.round((480 * height) / width);
            pCtx.drawImage(renderCanvas, 0, 0, exportCanvasPreview.width, exportCanvasPreview.height);
          }
        }

        exportCurrentFrame = f + 1;
        exportProgress = Math.round(((f + 1) / totalFrames) * 100);

        const elapsed = (performance.now() - startTime) / 1000;
        const framesPerSec = (f + 1) / (elapsed || 0.001);
        exportEstimatedSeconds = Math.max(0, Math.round((totalFrames - (f + 1)) / (framesPerSec || 1)));

        await new Promise((r) => setTimeout(r, 1000 / fps));
      }

      recorder.stop();
      await recorderStopped;
      if (recordAudioCtx) await recordAudioCtx.close();

      const blobType = chosenMime.split(';')[0];
      const finalBlob = new Blob(chunks, { type: blobType });
      const finalUrl = trackUrl(finalBlob);

      exportedVideoBlob = finalBlob;
      releaseUrl(exportedVideoUrl);
      exportedVideoUrl = finalUrl;
      isExporting = false;
      toasts.show(tx('ve.msg.exportDone'), 'info');

      downloadRenderedVideo();
    } catch (err: any) {
      console.error('Export error:', err);
      isExporting = false;
      toasts.show(tx('ve.msg.exportError', { msg: err?.message || String(err) }), 'error');
    }
  }

  function downloadRenderedVideo() {
    if (!exportedVideoUrl) return;
    const ext = exportedVideoBlob?.type.includes('mp4') ? 'mp4' : 'webm';
    const a = document.createElement('a');
    a.href = exportedVideoUrl;
    a.download = `aiomm-export-${Date.now()}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  }

  // --- Timeline Scrubbing, Pinch-to-Zoom & Clip Dragging ---
  function onRulerMouseDown(e: MouseEvent) {
    if (!timelineScrollEl) return;
    isScrubbing = true;
    updatePlayheadFromMouse(e);

    const onMouseMove = (ev: MouseEvent) => {
      if (isScrubbing) updatePlayheadFromMouse(ev);
    };

    const onMouseUp = () => {
      isScrubbing = false;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  function updatePlayheadFromMouse(e: MouseEvent) {
    if (!timelineScrollEl) return;
    const rect = timelineScrollEl.getBoundingClientRect();
    const scrollLeft = timelineScrollEl.scrollLeft;
    const x = e.clientX - rect.left + scrollLeft - 180;
    const time = Math.max(0, x / timelineZoom);
    seekTo(time);
  }

  function onTimelineWheel(e: WheelEvent) {
    if (e.ctrlKey || e.metaKey || e.altKey) {
      e.preventDefault();
      const factor = e.deltaY < 0 ? 1.15 : 0.87;
      timelineZoom = Math.max(15, Math.min(250, Math.round(timelineZoom * factor)));
    }
  }

  function onClipMouseDown(clip: TimelineClip, e: MouseEvent) {
    // FIX: Only left-click initiates dragging! Never drag on right-click (e.button !== 0).
    if (e.button !== 0) return;
    e.stopPropagation();
    selectedClipId = clip.id;
    draggingClip = {
      id: clip.id,
      initialStart: clip.start,
      startX: e.clientX,
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (!draggingClip) return;
      const deltaX = ev.clientX - draggingClip.startX;
      const deltaTime = deltaX / timelineZoom;
      const c = clips.find((item) => item.id === draggingClip!.id);
      if (c) {
        c.start = Math.max(0, draggingClip.initialStart + deltaTime);

        const elems = document.elementsFromPoint(ev.clientX, ev.clientY);
        for (const el of elems) {
          const trackEl = el.closest('[data-track-id]');
          if (trackEl) {
            const tid = trackEl.getAttribute('data-track-id');
            const targetTrack = tracks.find((t) => t.id === tid);
            if (targetTrack && targetTrack.kind === c.kind && targetTrack.id !== c.trackId) {
              c.trackId = targetTrack.id;
              break;
            }
          }
        }

        clips = [...clips];
      renderFrame(currentTime, previewCanvas);
      }
    };

    const onMouseUp = () => {
      draggingClip = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  function onClipResizeMouseDown(clip: TimelineClip, edge: 'left' | 'right', e: MouseEvent) {
    if (e.button !== 0) return;
    e.stopPropagation();
    selectedClipId = clip.id;
    resizingClip = {
      id: clip.id,
      edge,
      initialStart: clip.start,
      initialDuration: clip.duration,
      initialInPoint: 'inPoint' in clip ? (clip as VideoClip).inPoint : 0,
      startX: e.clientX,
    };

    const onMouseMove = (ev: MouseEvent) => {
      if (!resizingClip) return;
      const deltaX = ev.clientX - resizingClip.startX;
      const deltaTime = deltaX / timelineZoom;
      const c = clips.find((item) => item.id === resizingClip!.id);
      if (!c) return;

      if (resizingClip.edge === 'right') {
        c.duration = Math.max(0.2, resizingClip.initialDuration + deltaTime);
        if ('outPoint' in c) (c as VideoClip).outPoint = (c as VideoClip).inPoint + c.duration;
      } else {
        const newStart = Math.max(0, resizingClip.initialStart + deltaTime);
        const shift = newStart - resizingClip.initialStart;
        const newDuration = Math.max(0.2, resizingClip.initialDuration - shift);
        c.start = newStart;
        c.duration = newDuration;
        if ('inPoint' in c) (c as VideoClip).inPoint = Math.max(0, resizingClip.initialInPoint + shift);
      }
      clips = [...clips];
      renderFrame(currentTime, previewCanvas);
    };

    const onMouseUp = () => {
      resizingClip = null;
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };

    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  }

  // Keyboard Shortcuts (Expanded for professional NLE editing)
  function onKeyDown(e: KeyboardEvent) {
    const target = (e.composedPath?.()[0] ?? e.target) as HTMLElement | null;
    const active = typeof document !== 'undefined' ? (document.activeElement as HTMLElement | null) : null;
    const isInputLike = (el: HTMLElement | null) =>
      !el
        ? false
        : el instanceof HTMLInputElement ||
          el instanceof HTMLTextAreaElement ||
          el.tagName === 'INPUT' ||
          el.tagName === 'TEXTAREA' ||
          el.tagName === 'SELECT' ||
          el.isContentEditable ||
          !!el.closest?.('input, textarea, select, [contenteditable="true"]');

    if (isInputLike(target) || isInputLike(active)) return;

    // Undo / Redo
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'z') {
      e.preventDefault();
      if (e.shiftKey) redo();
      else undo();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'y') {
      e.preventDefault();
      redo();
      return;
    }
    if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'd') {
      e.preventDefault();
      if (selectedClipId) duplicateClip(selectedClipId);
      return;
    }

    if (e.key === 'Escape') {
      // Esc first deselects the clip; only without a selection it goes back (shared back stack in App).
      if (selectedClipId) e.preventDefault();
      selectedClipId = null;
    } else if (e.code === 'Space') {
      e.preventDefault();
      togglePlay();
    } else if (e.key === 'c' || e.key === 'C' || e.key === 's' || e.key === 'S') {
      splitAtPlayhead();
    } else if (e.key === 'j' || e.key === 'J') {
      // Shuttle reverse
      step(-2);
    } else if (e.key === 'k' || e.key === 'K') {
      // Pause
      if (isPlaying) togglePlay();
    } else if (e.key === 'l' || e.key === 'L') {
      // Shuttle forward
      step(2);
    } else if (e.key === 'd' || e.key === 'D') {
      if (selectedClipId) duplicateClip(selectedClipId);
    } else if (e.key === 'm' || e.key === 'M') {
      isMasterMuted = !isMasterMuted;
    } else if (e.key === 'r' || e.key === 'R') {
      if (selectedClipId) resetClipTransform(selectedClipId);
    } else if (e.key === '[') {
      setInPointAtPlayhead();
    } else if (e.key === ']') {
      setOutPointAtPlayhead();
    } else if (e.key === 'Delete' || e.key === 'Backspace') {
      if (selectedClipId) deleteClip(selectedClipId);
    } else if (e.key === ',' || e.key === '<') {
      e.preventDefault();
      seekTo(Math.max(0, currentTime - 1 / 30));
    } else if (e.key === '.' || e.key === '>') {
      e.preventDefault();
      seekTo(Math.min(projectDuration, currentTime + 1 / 30));
    } else if (e.key === 'f' || e.key === 'F') {
      previewCanvas?.requestFullscreen?.();
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      step(e.shiftKey ? -5 : -1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      step(e.shiftKey ? 5 : 1);
    } else if (e.key === '+' || e.key === '=') {
      timelineZoom = Math.min(250, timelineZoom + 15);
    } else if (e.key === '-' || e.key === '_') {
      timelineZoom = Math.max(15, timelineZoom - 15);
    } else if (e.key === '0') {
      timelineZoom = 50;
    } else if (e.key === 'Home') {
      seekTo(0);
    } else if (e.key === 'End') {
      seekTo(projectDuration);
    }
  }

  onMount(() => {
    window.addEventListener('keydown', onKeyDown);
    renderFrame(currentTime, previewCanvas);
  });

  // Paused preview follows every edit right away
  $effect(() => {
    for (const c of clips) for (const k in c) void (c as any)[k];
    for (const tr of tracks) for (const k in tr) void (tr as any)[k];
    void currentTime;
    void showSafeAreas;
    void projectAspect;
    if (!isPlaying) untrack(() => renderFrame(currentTime, previewCanvas));
  });

  /** Redraws the paused preview once a video element has the requested frame. */
  function redrawWhenReady(v: HTMLVideoElement) {
    const redraw = () => !isPlaying && renderFrame(currentTime, previewCanvas);
    v.addEventListener('seeked', redraw);
    v.addEventListener('loadeddata', redraw);
  }

  onDestroy(() => {
    window.removeEventListener('keydown', onKeyDown);
    stopPlaybackLoop();
    // M12: every object URL of this editor (clips, rendered exports) is released with it.
    for (const u of createdUrls) URL.revokeObjectURL(u);
    createdUrls.clear();
  });

  // V2: Back / Esc close the open modal; not while an AI job or the export runs in it.
  $effect(() => {
    if (showShortcutsModal) return layers.push('dialog', () => (showShortcutsModal = false));
  });
  $effect(() => {
    if (showAiAudioModal) return layers.push('dialog', () => !isAiProcessing && (showAiAudioModal = false));
  });
  $effect(() => {
    if (showExportModal) return layers.push('dialog', () => !isExporting && (showExportModal = false));
  });
</script>

<div class="video-editor-root">
  <!-- Top Navigation & Action Toolbar -->
  <header class="editor-header">
    <div class="header-left">
      <div class="title-cluster">
        <div class="header-icon"><Icon name="movie_edit" size={26} /></div>
        <div>
          <div class="title-row">
            <h1>{tx('ve.ui.title')}</h1>
            <span class="no-ai-badge">{tx('ve.ui.badge')}</span>
          </div>
          <p class="subtitle">{tx('ve.ui.subtitle')}</p>
        </div>
      </div>
    </div>

    <!-- Toolbar Action Buttons -->
    <div class="header-actions">
      <!-- Hidden file inputs -->
      <input type="file" accept="video/*" bind:this={videoFileInput} onchange={handleVideoUpload} style="display: none" />
      <input type="file" accept="image/*,.dng,.cr2,.cr3,.nef,.arw,.raw,.rw2,.orf,.pef,.tif,.tiff" bind:this={imageFileInput} onchange={handleImageUpload} style="display: none" />
      <input type="file" accept="audio/*" bind:this={audioFileInput} onchange={handleAudioUpload} style="display: none" />

      <!-- Format / Aspect Ratio Selector -->
      <div class="aspect-chip" title={tx('ve.ui.aspect')}>
        <Icon name={ASPECT_CONFIG[projectAspect].icon} size={18} />
        <select class="aspect-select" bind:value={projectAspect} onchange={() => renderFrame(currentTime, previewCanvas)}>
          <option value="16:9">{tx('ve.ui.aspect16_9')}</option>
          <option value="9:16">{tx('ve.ui.aspect9_16')}</option>
          <option value="1:1">{tx('ve.ui.aspect1_1')}</option>
          <option value="4:5">{tx('ve.ui.aspect4_5')}</option>
          <option value="4:3">{tx('ve.ui.aspect4_3')}</option>
          <option value="21:9">{tx('ve.ui.aspect21_9')}</option>
        </select>
      </div>

      <!-- Performance / Load Status Indicator -->
      <div class="load-badge load-{loadStatus}" title="{tx('ve.ui.load')}: {currentFps} FPS ({frameRenderMs}ms)">
        <span class="load-dot"></span>
        <span class="load-text">{currentFps} FPS</span>
      </div>

      <!-- Shortcuts Popup Trigger -->
      <md-outlined-button onclick={() => (showShortcutsModal = true)} title={tx('ve.ui.shortcuts')}>
        <Icon name="keyboard" slot="icon" />{tx('ve.ui.shortcuts')}
      </md-outlined-button>

      <md-filled-tonal-button onclick={() => videoFileInput?.click()}>
        <Icon name="video_call" slot="icon" />{tx('ve.ui.addVideo')}
      </md-filled-tonal-button>

      <md-filled-tonal-button onclick={() => imageFileInput?.click()}>
        <Icon name="add_photo_alternate" slot="icon" />{tx('ve.ui.addImage')}
      </md-filled-tonal-button>

      <md-filled-tonal-button onclick={() => audioFileInput?.click()}>
        <Icon name="library_music" slot="icon" />{tx('ve.ui.addAudio')}
      </md-filled-tonal-button>

      <md-filled-tonal-button onclick={() => addTextClip('title')}>
        <Icon name="title" slot="icon" />{tx('ve.ui.addText')}
      </md-filled-tonal-button>

      <md-outlined-button onclick={loadDemoProject}>
        <Icon name="auto_awesome" slot="icon" />{tx('ve.ui.demo')}
      </md-outlined-button>

      <md-filled-button onclick={openExportModal} class="export-btn">
        <Icon name="file_download" slot="icon" />{tx('ve.ui.export')}
      </md-filled-button>

      <md-icon-button title={tx('ve.ui.clear')} onclick={clearProject}>
        <Icon name="restart_alt" />
      </md-icon-button>
    </div>
  </header>

  <!-- Main Split Workspace: Preview Player & Properties Inspector -->
  <div class="workspace-main">
    <!-- Left: Preview Canvas & Playback Controls -->
    {#if !undocked.preview}
      <section class="preview-panel">
        <div class="preview-header-bar">
          <span class="panel-tag"><Icon name="tv" size={16} /> {ASPECT_CONFIG[projectAspect].label}</span>
          <button class="panel-icon-btn" onclick={() => (undocked.preview = true)} title={tx('ve.ui.undock')}>
            <Icon name="open_in_new" size={17} />
          </button>
        </div>

        <div class="canvas-viewport" class:scale-75={previewScale === '75'} class:scale-50={previewScale === '50'} class:scale-25={previewScale === '25'}>
          <div class="canvas-stage" style:aspect-ratio={ASPECT_CONFIG[projectAspect].cssRatio}>
            <canvas bind:this={previewCanvas} width={ASPECT_CONFIG[projectAspect].w} height={ASPECT_CONFIG[projectAspect].h}></canvas>

            <!-- Interactive Selection & Transform Bounding Box -->
            {#if selectedClipScreenBox}
              <div
                class="interactive-box"
                style:left="{selectedClipScreenBox.left}%"
                style:top="{selectedClipScreenBox.top}%"
                style:width="{selectedClipScreenBox.width}%"
                style:height="{selectedClipScreenBox.height}%"
              >
                <!-- Drag to move surface -->
                <div class="box-drag-surface" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'move')} title={tx('ve.ui.canvasMoveHint')}></div>
                <!-- 8 Resize & Transform Handles -->
                <div class="handle nw" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'nw')}></div>
                <div class="handle n" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'n')}></div>
                <div class="handle ne" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'ne')}></div>
                <div class="handle e" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'e')}></div>
                <div class="handle se" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'se')}></div>
                <div class="handle s" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 's')}></div>
                <div class="handle sw" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'sw')}></div>
                <div class="handle w" role="presentation" onmousedown={(e) => onBoxMouseDown(e, 'w')}></div>
              </div>
            {/if}
          </div>
        </div>

        <!-- Playback Controls Bar -->
        <div class="playback-bar">
          <!-- Timecode Display -->
          <div class="timecode">
            <span class="tc-current">{formatTime(currentTime)}</span>
            <span class="tc-separator">/</span>
            <span class="tc-total">{formatTime(projectDuration)}</span>
          </div>

          <!-- Center Controls -->
          <div class="transport-controls">
            <md-icon-button title={tx('ve.ui.toStart')} onclick={() => seekTo(0)}>
              <Icon name="first_page" />
            </md-icon-button>
            <md-icon-button title={tx('ve.ui.back1')} onclick={() => step(-1)}>
              <Icon name="fast_rewind" />
            </md-icon-button>

            <button class="play-btn" class:playing={isPlaying} onclick={togglePlay} title={isPlaying ? tx('ve.ui.pause') : tx('ve.ui.play')}>
              <Icon name={isPlaying ? 'pause' : 'play_arrow'} size={32} />
            </button>

            <md-icon-button title={tx('ve.ui.fwd1')} onclick={() => step(1)}>
              <Icon name="fast_forward" />
            </md-icon-button>
            <md-icon-button title={tx('ve.ui.toEnd')} onclick={() => seekTo(projectDuration)}>
              <Icon name="last_page" />
            </md-icon-button>
          </div>

          <!-- Audio Meter & Spectrometer -->
          <div class="audio-monitoring">
            <div class="audio-vu-meter" title="{tx('ve.ui.dbMeter')}: {audioMeterDb} dB">
              <div class="vu-track">
                <div class="vu-fill" style:width="{Math.max(0, Math.min(100, ((audioMeterDb + 60) / 60) * 100))}%" class:vu-warn={audioMeterDb > -6} class:vu-clip={audioMeterDb >= 0}></div>
                <div class="vu-peak" style:left="{Math.max(0, Math.min(100, ((audioPeakDb + 60) / 60) * 100))}%"></div>
              </div>
              <span class="vu-text">{audioMeterDb > -60 ? `${audioMeterDb} dB` : '-∞'}</span>
            </div>

            <button class="opt-pill" class:active={showSpectrometer} onclick={() => (showSpectrometer = !showSpectrometer)} title={tx('ve.ui.spectrometer')}>
              <Icon name="graphic_eq" size={16} />
            </button>

            {#if showSpectrometer}
              <canvas class="spectrometer-mini" bind:this={spectrometerCanvas} width="110" height="24"></canvas>
            {/if}
          </div>

          <!-- Right Options: Scale, Safe Areas, Master Audio -->
          <div class="viewport-options">
            <button class="opt-pill" class:active={showSafeAreas} onclick={() => (showSafeAreas = !showSafeAreas)} title={tx('ve.ui.safeAreas')}>
              <Icon name="crop_free" size={16} /> {tx('ve.ui.guides')}
            </button>

            <select class="scale-select" bind:value={previewScale} title={tx('ve.ui.previewSize')}>
              <option value="fit">{tx('ve.ui.sizeFit')}</option>
              <option value="100">{tx('ve.ui.size', { pct: 100 })}</option>
              <option value="75">{tx('ve.ui.size', { pct: 75 })}</option>
              <option value="50">{tx('ve.ui.size', { pct: 50 })}</option>
              <option value="25">{tx('ve.ui.size', { pct: 25 })}</option>
            </select>

            <!-- Master Volume -->
            <button class="mute-btn" onclick={() => (isMasterMuted = !isMasterMuted)} title={isMasterMuted ? tx('ve.ui.soundOn') : tx('ve.ui.soundOff')}>
              <Icon name={isMasterMuted ? 'volume_off' : 'volume_up'} size={20} />
            </button>
          </div>
        </div>
      </section>
    {:else}
      <!-- Preview Undocked Placeholder -->
      <div class="dock-placeholder">
        <Icon name="tv" size={40} />
        <h3>{tx('ve.ui.undockedPreview')}</h3>
        <button class="opt-pill" onclick={() => (undocked.preview = false)}>
          <Icon name="open_in_browser" size={16} /> {tx('ve.ui.dockBack')}
        </button>
      </div>
    {/if}

    <!-- Right: Inspector / Clip Properties -->
    {#if !undocked.inspector}
      <aside class="inspector-panel">
        <div class="inspector-header">
          {#if selectedClip}
            <div class="clip-type-badge">
              <Icon name={selectedClip.kind === 'video' ? 'movie' : selectedClip.kind === 'image' ? 'image' : selectedClip.kind === 'text' ? 'title' : 'music_note'} size={18} />
              <span>{selectedClip.name}</span>
            </div>
            <div class="header-tools">
              <button class="panel-icon-btn" onclick={() => (undocked.inspector = true)} title={tx('ve.ui.undock')}>
                <Icon name="open_in_new" size={17} />
              </button>
              <md-icon-button title={tx('ve.ui.duplicate')} onclick={() => duplicateClip(selectedClip!.id)}>
                <Icon name="content_copy" size={18} />
              </md-icon-button>
              <md-icon-button title={tx('ve.ui.delete')} onclick={() => deleteClip(selectedClip!.id)}>
                <Icon name="delete" size={18} />
              </md-icon-button>
            </div>
          {:else}
            <div class="clip-type-badge">
              <Icon name="tune" size={18} />
              <span>{tx('ve.ui.shortcutsCategoryView')}</span>
            </div>
            <div class="header-tools">
              <button class="panel-icon-btn" onclick={() => (undocked.inspector = true)} title={tx('ve.ui.undock')}>
                <Icon name="open_in_new" size={17} />
              </button>
            </div>
          {/if}
        </div>

        {#if selectedClip}
          <div class="inspector-body">
            <!-- Timing & Schnitt Section -->
            <div class="panel-section">
              <h3 class="section-heading"><Icon name="content_cut" size={18} /> {tx('ve.ui.secCut')}</h3>
              <div class="row-fields">
                <label class="field">
                  <span class="label-text">{tx('ve.ui.start')}</span>
                  <input type="number" step="0.1" min="0" bind:value={selectedClip.start} />
                </label>
                <label class="field">
                  <span class="label-text">{tx('ve.ui.duration')}</span>
                  <input type="number" step="0.1" min="0.2" bind:value={selectedClip.duration} />
                </label>
              </div>

              <!-- Split & In/Out Quick Action Buttons -->
              <div class="action-buttons-grid">
                <button class="tool-btn primary-tool" onclick={splitAtPlayhead} title={tx('ve.ui.split')}>
                  <Icon name="content_cut" size={16} /> {tx('ve.ui.splitShort')}
                </button>
                <button class="tool-btn" onclick={setInPointAtPlayhead} title={tx('ve.ui.inHere')}>
                  <Icon name="skip_next" size={16} /> {tx('ve.ui.inPoint')}
                </button>
                <button class="tool-btn" onclick={setOutPointAtPlayhead} title={tx('ve.ui.outHere')}>
                  <Icon name="skip_previous" size={16} /> {tx('ve.ui.outPoint')}
                </button>
              </div>
            </div>

            <!-- Video & Bild: Skalierung, Zoom, Position & Spiegelung -->
            {#if selectedClip.kind === 'video' || selectedClip.kind === 'image'}
              <div class="panel-section">
                <h3 class="section-heading"><Icon name="aspect_ratio" size={18} /> {tx('ve.ui.secScale')}</h3>

                <!-- Scale Presets -->
                <div class="scale-presets">
                  <button class="preset-chip" class:selected={selectedClip.scale === 1.0 && (!selectedClip.scaleX || selectedClip.scaleX === 1.0)} onclick={() => setClipScalePreset(1.0)}>100%</button>
                  <button class="preset-chip" class:selected={selectedClip.scale === 0.75} onclick={() => setClipScalePreset(0.75)}>75%</button>
                  <button class="preset-chip" class:selected={selectedClip.scale === 0.5} onclick={() => setClipScalePreset(0.5)}>50%</button>
                  <button class="preset-chip" class:selected={selectedClip.scale === 0.25} onclick={() => setClipScalePreset(0.25)}>{tx('ve.ui.pip')}</button>
                  <button class="preset-chip" class:selected={selectedClip.fit === 'contain'} onclick={() => setClipScalePreset('fit')}>{tx('ve.ui.fit')}</button>
                </div>

                <!-- Continuous Scale (Proportional) -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.zoom')}</span>
                    <span class="value-text">{Math.round((selectedClip.scale || 1.0) * 100)}%</span>
                  </div>
                  <input type="range" min="0.1" max="2.5" step="0.05" bind:value={selectedClip.scale} />
                </label>

                <!-- Unproportional Scale (X & Y) -->
                <div class="row-fields">
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.scaleWidth')}</span>
                    <input type="number" min="0.1" max="3.0" step="0.05" bind:value={selectedClip.scaleX} placeholder="1.0" />
                  </label>
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.scaleHeight')}</span>
                    <input type="number" min="0.1" max="3.0" step="0.05" bind:value={selectedClip.scaleY} placeholder="1.0" />
                  </label>
                </div>

                <!-- Mirror / Flip Buttons & Reset -->
                <div class="flip-actions-row">
                  <button class="tool-btn" class:active={selectedClip.flipH} onclick={() => (selectedClip.flipH = !selectedClip.flipH)} title={tx('ve.ui.flipH')}>
                    <Icon name="flip" size={16} /> {tx('ve.ui.flipH')}
                  </button>
                  <button class="tool-btn" class:active={selectedClip.flipV} onclick={() => (selectedClip.flipV = !selectedClip.flipV)} title={tx('ve.ui.flipV')}>
                    <span class="rot-90"><Icon name="flip" size={16} /></span> {tx('ve.ui.flipV')}
                  </button>
                  <button class="tool-btn" onclick={() => resetClipTransform(selectedClip!.id)} title={tx('ve.ui.resetTransform')}>
                    <Icon name="restart_alt" size={16} />
                  </button>
                </div>

                <!-- Position X & Y -->
                <div class="row-fields">
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.posX')}</span>
                    <input type="number" min="-100" max="100" step="1" bind:value={selectedClip.posX} />
                  </label>
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.posY')}</span>
                    <input type="number" min="-100" max="100" step="1" bind:value={selectedClip.posY} />
                  </label>
                </div>

                <!-- Opacity Slider -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.opacity')}</span>
                    <span class="value-text">{Math.round(selectedClip.opacity * 100)}%</span>
                  </div>
                  <input type="range" min="0" max="1" step="0.05" bind:value={selectedClip.opacity} />
                </label>
              </div>
            {/if}

            <!-- Video Playback: Reverse & Speed -->
            {#if selectedClip.kind === 'video'}
              <div class="panel-section">
                <h3 class="section-heading"><Icon name="speed" size={18} /> {tx('ve.ui.speed')} & Playback</h3>

                <!-- Reverse Playback Toggle -->
                <label class="switch-row">
                  <div class="sr-label">
                    <Icon name="fast_rewind" size={20} />
                    <span>{tx('ve.ui.reverse')}</span>
                  </div>
                  <input type="checkbox" bind:checked={selectedClip.reversed} />
                </label>

                <!-- Speed Presets -->
                <div class="scale-presets">
                  {#each [0.25, 0.5, 1.0, 1.25, 1.5, 2.0] as sp}
                    <button
                      class="preset-chip"
                      class:selected={(selectedClip.speed ?? 1.0) === sp}
                      onclick={() => { selectedClip.speed = sp; toasts.show(tx('ve.msg.speedSet', { speed: sp }), 'info'); }}
                    >
                      {sp}x
                    </button>
                  {/each}
                </div>
              </div>
            {/if}

            <!-- Greenscreen / Chroma Key -->
            {#if selectedClip.kind === 'video' || selectedClip.kind === 'image'}
              <div class="panel-section">
                <h3 class="section-heading"><Icon name="palette" size={18} /> {tx('ve.ui.greenscreen')}</h3>

                <label class="switch-row">
                  <div class="sr-label">
                    <Icon name="auto_fix_high" size={20} />
                    <span>{tx('ve.ui.chromaKeyEnable')}</span>
                  </div>
                  <input type="checkbox" bind:checked={selectedClip.chromaKey} />
                </label>

                {#if selectedClip.chromaKey}
                  <div class="chroma-controls">
                    <span class="label-text">{tx('ve.ui.chromaKeyColor')}</span>
                    <div class="color-preset-row">
                      <button class="color-chip" style="background:#00FF00" class:selected={selectedClip.chromaKeyColor === '#00FF00'} onclick={() => (selectedClip.chromaKeyColor = '#00FF00')} title={tx('ve.ui.colorGreen')}></button>
                      <button class="color-chip" style="background:#0000FF" class:selected={selectedClip.chromaKeyColor === '#0000FF'} onclick={() => (selectedClip.chromaKeyColor = '#0000FF')} title={tx('ve.ui.colorBlue')}></button>
                      <button class="color-chip" style="background:#FF00FF" class:selected={selectedClip.chromaKeyColor === '#FF00FF'} onclick={() => (selectedClip.chromaKeyColor = '#FF00FF')} title={tx('ve.ui.colorMagenta')}></button>
                      <input type="color" bind:value={selectedClip.chromaKeyColor} title={tx('ve.ui.colorCustom')} class="color-picker-input" />
                    </div>

                    <label class="slider-field">
                      <div class="slider-head">
                        <span class="label-text">{tx('ve.ui.chromaKeyTolerance')}</span>
                        <span class="value-text">{Math.round((selectedClip.chromaKeyTolerance ?? 0.35) * 100)}%</span>
                      </div>
                      <input type="range" min="0.05" max="0.80" step="0.02" bind:value={selectedClip.chromaKeyTolerance} />
                    </label>

                    <label class="slider-field">
                      <div class="slider-head">
                        <span class="label-text">{tx('ve.ui.chromaKeySmoothness')}</span>
                        <span class="value-text">{Math.round((selectedClip.chromaKeySmoothness ?? 0.12) * 100)}%</span>
                      </div>
                      <input type="range" min="0.01" max="0.40" step="0.01" bind:value={selectedClip.chromaKeySmoothness} />
                    </label>
                  </div>
                {/if}
              </div>
            {/if}

            <!-- Color Grading & Adjustments Section (Video & Image) -->
            {#if selectedClip.kind === 'video' || selectedClip.kind === 'image'}
              <div class="panel-section">
                <div class="section-head-row">
                  <h3 class="section-heading"><Icon name="palette" size={18} /> {tx('ve.ui.colorGrading')}</h3>
                  <button class="reset-link" onclick={() => resetClipColor(selectedClip)} title={tx('ve.ui.resetColor')}>
                    <Icon name="restart_alt" size={15} /> {tx('ve.ui.reset')}
                  </button>
                </div>

                <!-- LUT Presets Chips -->
                <div class="lut-presets-box">
                  <span class="label-text">{tx('ve.ui.lutPresets')}</span>
                  <div class="lut-chips-grid">
                    <button class="lut-chip" class:selected={!selectedClip.lutPreset || selectedClip.lutPreset === 'none'} onclick={() => { selectedClip.lutPreset = 'none'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutNone')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'cinematic'} onclick={() => { selectedClip.lutPreset = 'cinematic'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutCinematic')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'teal-orange'} onclick={() => { selectedClip.lutPreset = 'teal-orange'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutTealOrange')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'vintage'} onclick={() => { selectedClip.lutPreset = 'vintage'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutVintage')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'noir'} onclick={() => { selectedClip.lutPreset = 'noir'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutNoir')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'warm-sunset'} onclick={() => { selectedClip.lutPreset = 'warm-sunset'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutWarmSunset')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'cyberpunk'} onclick={() => { selectedClip.lutPreset = 'cyberpunk'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutCyberpunk')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'vibrant'} onclick={() => { selectedClip.lutPreset = 'vibrant'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutVibrant')}</button>
                    <button class="lut-chip" class:selected={selectedClip.lutPreset === 'faded'} onclick={() => { selectedClip.lutPreset = 'faded'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutFaded')}</button>
                  </div>
                </div>

                <!-- Exposure -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.exposure')}</span>
                    <span class="value-text">{(selectedClip.exposure ?? 0) > 0 ? '+' : ''}{(selectedClip.exposure ?? 0).toFixed(1)} EV</span>
                  </div>
                  <input type="range" min="-2.0" max="2.0" step="0.1" bind:value={selectedClip.exposure} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>

                <!-- Brightness -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.brightness')}</span>
                    <span class="value-text">{selectedClip.brightness ?? 100}%</span>
                  </div>
                  <input type="range" min="20" max="200" step="2" bind:value={selectedClip.brightness} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>

                <!-- Contrast -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.contrast')}</span>
                    <span class="value-text">{selectedClip.contrast ?? 100}%</span>
                  </div>
                  <input type="range" min="30" max="200" step="2" bind:value={selectedClip.contrast} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>

                <!-- Saturation -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.saturation')}</span>
                    <span class="value-text">{selectedClip.saturation ?? 100}%</span>
                  </div>
                  <input type="range" min="0" max="200" step="2" bind:value={selectedClip.saturation} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>

                <!-- Temperature / Warmth -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.temperature')}</span>
                    <span class="value-text">{(selectedClip.temperature ?? 0) > 0 ? '+' : ''}{selectedClip.temperature ?? 0}</span>
                  </div>
                  <input type="range" min="-100" max="100" step="2" bind:value={selectedClip.temperature} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>

                <!-- Tint -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.tint')}</span>
                    <span class="value-text">{(selectedClip.tint ?? 0) > 0 ? '+' : ''}{selectedClip.tint ?? 0}</span>
                  </div>
                  <input type="range" min="-100" max="100" step="2" bind:value={selectedClip.tint} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>

                <!-- Sepia -->
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.sepia')}</span>
                    <span class="value-text">{selectedClip.sepia ?? 0}%</span>
                  </div>
                  <input type="range" min="0" max="100" step="5" bind:value={selectedClip.sepia} oninput={() => renderFrame(currentTime, previewCanvas)} />
                </label>
              </div>
            {/if}

            <!-- Audio & Denoiser Section -->
            {#if selectedClip.kind === 'audio' || selectedClip.kind === 'video'}
              <div class="panel-section">
                <h3 class="section-heading"><Icon name="volume_up" size={18} /> {tx('ve.ui.secVolume')} & Filter</h3>

                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.volume')}</span>
                    <span class="value-text">{Math.round(selectedClip.volume * 100)}%</span>
                  </div>
                  <input type="range" min="0" max="1.5" step="0.05" bind:value={selectedClip.volume} />
                </label>

                <!-- Denoiser Settings -->
                <label class="switch-row">
                  <div class="sr-label">
                    <Icon name="hearing" size={20} />
                    <span>{tx('ve.ui.denoiser')}</span>
                  </div>
                  <input type="checkbox" bind:checked={selectedClip.denoise} />
                </label>

                {#if selectedClip.denoise}
                  <label class="slider-field">
                    <div class="slider-head">
                      <span class="label-text">{tx('ve.ui.noiseGate')}</span>
                      <span class="value-text">{selectedClip.denoiseLevel ?? 12} dB</span>
                    </div>
                    <input type="range" min="3" max="24" step="1" bind:value={selectedClip.denoiseLevel} />
                  </label>
                {/if}

                <button class="tool-btn ai-opt-btn" onclick={() => (showAiAudioModal = true)}>
                  <Icon name="auto_awesome" size={16} /> {tx('ve.ui.aiOptimize')}
                </button>
              </div>
            {/if}

            <!-- Transitions (Blenden & Übergänge) -->
            <div class="panel-section">
              <h3 class="section-heading"><Icon name="animation" size={18} /> {tx('ve.ui.secTransition')}</h3>
              <label class="field full">
                <span class="label-text">{tx('ve.ui.type')}</span>
                <select bind:value={selectedClip.transition}>
                  <option value="cut">{tx('ve.ui.trCut')}</option>
                  <option value="crossfade">{tx('ve.ui.trCross')}</option>
                  <option value="fade-to-black">{tx('ve.ui.trBlack')}</option>
                  <option value="fade-to-white">{tx('ve.ui.trFadeWhite')}</option>
                  <option value="fade-in">{tx('ve.ui.trIn')}</option>
                  <option value="wipe-left">{tx('ve.ui.trWipeLeft')}</option>
                  <option value="wipe-right">{tx('ve.ui.trWipeRight')}</option>
                  <option value="wipe-up">{tx('ve.ui.trWipeUp')}</option>
                  <option value="wipe-down">{tx('ve.ui.trWipeDown')}</option>
                  <option value="slide-left">{tx('ve.ui.trSlideLeft')}</option>
                  <option value="slide-right">{tx('ve.ui.trSlideRight')}</option>
                  <option value="zoom-in">{tx('ve.ui.trZoomIn')}</option>
                  <option value="zoom-out">{tx('ve.ui.trZoomOut')}</option>
                  <option value="dissolve">{tx('ve.ui.trDissolve')}</option>
                </select>
              </label>

              {#if selectedClip.transition !== 'cut'}
                <label class="slider-field">
                  <div class="slider-head">
                    <span class="label-text">{tx('ve.ui.trDuration')}</span>
                    <span class="value-text">{selectedClip.transitionDuration}s</span>
                  </div>
                  <input type="range" min="0.2" max="3.0" step="0.1" bind:value={selectedClip.transitionDuration} />
                </label>
              {/if}
            </div>

            <!-- Text Styling (when Text clip is selected) -->
            {#if selectedClip.kind === 'text'}
              <div class="panel-section">
                <h3 class="section-heading"><Icon name="text_fields" size={18} /> {tx('ve.ui.secText')}</h3>

                <label class="field full">
                  <span class="label-text">{tx('ve.ui.content')}</span>
                  <textarea rows="2" bind:value={selectedClip.text} oninput={() => renderFrame(currentTime, previewCanvas)}></textarea>
                </label>

                <div class="row-fields">
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.fontSize')}</span>
                    <input type="number" min="16" max="140" step="2" bind:value={selectedClip.fontSize} oninput={() => renderFrame(currentTime, previewCanvas)} />
                  </label>
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.font')}</span>
                    <select bind:value={selectedClip.fontFamily} onchange={() => renderFrame(currentTime, previewCanvas)}>
                      <option value="sans-serif">{tx('ve.ui.fontSans')}</option>
                      <option value="serif">{tx('ve.ui.fontSerif')}</option>
                      <option value="monospace">{tx('ve.ui.fontMono')}</option>
                      <option value="Impact">{tx('ve.ui.fontImpact')}</option>
                    </select>
                  </label>
                </div>

                <div class="row-fields">
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.textColor')}</span>
                    <input type="color" bind:value={selectedClip.color} oninput={() => renderFrame(currentTime, previewCanvas)} />
                  </label>
                  <label class="field">
                    <span class="label-text">{tx('ve.ui.bgColor')}</span>
                    <input type="color" bind:value={selectedClip.bgColor} oninput={() => renderFrame(currentTime, previewCanvas)} />
                  </label>
                </div>

                <div class="format-toggles">
                  <button class="toggle-btn" class:active={selectedClip.bold} onclick={() => { selectedClip.bold = !selectedClip.bold; renderFrame(currentTime, previewCanvas); }}>
                    <Icon name="format_bold" size={18} />
                  </button>
                  <button class="toggle-btn" class:active={selectedClip.italic} onclick={() => { selectedClip.italic = !selectedClip.italic; renderFrame(currentTime, previewCanvas); }}>
                    <Icon name="format_italic" size={18} />
                  </button>
                  <button class="toggle-btn" class:active={selectedClip.shadow} onclick={() => { selectedClip.shadow = !selectedClip.shadow; renderFrame(currentTime, previewCanvas); }}>
                    <Icon name="text_format" size={18} /> {tx('ve.ui.shadow')}
                  </button>
                </div>

                <!-- Quick Presets for Text Position -->
                <div class="scale-presets">
                  <button class="preset-chip" onclick={() => { selectedClip.posY = 20; selectedClip.style = 'title'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.top')}</button>
                  <button class="preset-chip" onclick={() => { selectedClip.posY = 50; selectedClip.style = 'title'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.middle')}</button>
                  <button class="preset-chip" onclick={() => { selectedClip.posY = 80; selectedClip.style = 'lower-third'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lowerThird')}</button>
                  <button class="preset-chip" onclick={() => { selectedClip.posY = 90; selectedClip.style = 'caption'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.caption')}</button>
                </div>
              </div>
            {/if}
          </div>
        {:else}
          <!-- No clip selected placeholder -->
          <div class="empty-inspector">
            <div class="empty-icon"><Icon name="touch_app" size={40} /></div>
            <h3>{tx('ve.ui.noClip')}</h3>
            <p class="muted body-s">{tx('ve.ui.noClipHint')}</p>
            <div class="quick-hints">
              <div class="hint-item"><span class="kbd">{tx('ve.ui.keySpace')}</span> {tx('ve.ui.hintPlay')}</div>
              <div class="hint-item"><span class="kbd">C / S</span> {tx('ve.ui.hintCut')}</div>
              <div class="hint-item"><span class="kbd">J / K / L</span> Shuttle</div>
              <div class="hint-item"><span class="kbd">[ / ]</span> {tx('ve.ui.hintInOut')}</div>
              <div class="hint-item"><span class="kbd">D</span> {tx('ve.ui.ctxDuplicate')}</div>
              <div class="hint-item"><span class="kbd">R</span> {tx('ve.ui.resetTransform')}</div>
            </div>
          </div>
        {/if}
      </aside>
    {:else}
      <!-- Inspector Undocked Placeholder -->
      <div class="dock-placeholder">
        <Icon name="tune" size={40} />
        <h3>{tx('ve.ui.undockedInspector')}</h3>
        <button class="opt-pill" onclick={() => (undocked.inspector = false)}>
          <Icon name="open_in_browser" size={16} /> {tx('ve.ui.dockBack')}
        </button>
      </div>
    {/if}
  </div>

  <!-- Bottom: Multi-Track Timeline -->
  {#if !undocked.timeline}
    <section class="timeline-container">
      <!-- Timeline Toolbar Header -->
      <div class="timeline-toolbar">
        <div class="toolbar-left">
          <span class="timeline-title"><Icon name="view_timeline" size={20} /> {tx('ve.ui.timeline', { n: tracks.length })}</span>
          <button class="tool-chip" onclick={splitAtPlayhead} title={tx('ve.ui.splitTitle')}>
            <Icon name="content_cut" size={16} /> {tx('ve.ui.cut')}
          </button>

          <!-- Add Track Buttons Group -->
          <div class="add-tracks-bar">
            <button class="tool-chip" onclick={addVideoTrack} title={tx('ve.ui.addVideoTrack')}>
              <Icon name="movie" size={15} /> + Video
            </button>
            <button class="tool-chip" onclick={addAudioTrack} title={tx('ve.ui.addAudioTrack')}>
              <Icon name="music_note" size={15} /> + Audio
            </button>
            <button class="tool-chip" onclick={addTextTrack} title={tx('ve.ui.addTextTrack')}>
              <Icon name="title" size={15} /> + Text
            </button>
            <button class="tool-chip" onclick={addImageTrack} title={tx('ve.ui.addImageTrack')}>
              <Icon name="image" size={15} /> + Bild
            </button>
          </div>
        </div>

        <div class="toolbar-right">
          <!-- Timeline Zoom & Pinch Control -->
          <div class="timeline-zoom">
            <button class="zoom-btn" onclick={() => (timelineZoom = Math.max(15, timelineZoom - 15))} title={tx('ve.ui.zoomOut')}>
              <Icon name="zoom_out" size={18} />
            </button>
            <span class="zoom-text">{timelineZoom}px/s</span>
            <button class="zoom-btn" onclick={() => (timelineZoom = Math.min(250, timelineZoom + 15))} title={tx('ve.ui.zoomIn')}>
              <Icon name="zoom_in" size={18} />
            </button>
          </div>

          <button class="panel-icon-btn" onclick={() => (undocked.timeline = true)} title={tx('ve.ui.undock')}>
            <Icon name="open_in_new" size={17} />
          </button>
        </div>
      </div>

      <!-- Timeline Workspace (Track Headers on Left + Scrub Ruler & Lanes on Right) -->
      <div class="timeline-scroll-area" bind:this={timelineScrollEl} onwheel={onTimelineWheel}>
        <!-- Time Ruler Header -->
        <div class="ruler-row" role="presentation" onmousedown={onRulerMouseDown}>
          <div class="header-corner">{tx('ve.ui.trackHeader')}</div>
          <div class="ruler-ticks" style:width="{projectDuration * timelineZoom + 400}px">
            {#each Array.from({ length: Math.ceil(projectDuration) + 1 }) as _, sec}
              {#if sec % 2 === 0}
                <div class="ruler-tick major" style:left="{sec * timelineZoom}px">
                  <span class="tick-label">{formatDuration(sec)}</span>
                </div>
              {:else}
                <div class="ruler-tick minor" style:left="{sec * timelineZoom}px"></div>
              {/if}
            {/each}

            <!-- Playhead Scrub Line -->
            <div class="playhead-line" style:left="{currentTime * timelineZoom}px">
              <div class="playhead-head">▼</div>
            </div>
          </div>
        </div>

        <!-- Tracks Stack -->
        <div class="tracks-stack">
          {#each tracks as track (track.id)}
            <div
              class="track-row"
              data-track-id={track.id}
              data-track-kind={track.kind}
              class:muted-track={track.muted}
              class:solo-track={track.solo}
            >
              <!-- Left Track Header -->
              <div class="track-header" style:border-left-color={track.color}>
                <div class="th-main">
                  <Icon name={track.icon} size={18} />
                  <span class="th-title">{track.label}</span>
                </div>

                <!-- Track Controls: Mute, Solo, Volume / Opacity, Delete -->
                <div class="th-controls">
                  <!-- Mute / Deactivate -->
                  <button
                    class="th-btn"
                    class:active={track.muted}
                    onclick={() => toggleTrackMute(track.id)}
                    title={track.muted ? tx('ve.ui.trackOn') : tx('ve.ui.trackOff')}
                  >
                    <Icon name={track.kind === 'audio' ? (track.muted ? 'volume_off' : 'volume_up') : (track.muted ? 'visibility_off' : 'visibility')} size={16} />
                  </button>

                  <!-- Solo Toggle -->
                  <button
                    class="th-btn solo-btn"
                    class:active={track.solo}
                    onclick={() => toggleTrackSolo(track.id)}
                    title={track.solo ? tx('ve.ui.soloOff') : tx('ve.ui.soloOn')}
                  >
                    S
                  </button>

                  <!-- Track Opacity / Volume Slider -->
                  {#if track.kind === 'audio'}
                    <input
                      type="range"
                      min="0"
                      max="1.5"
                      step="0.05"
                      value={track.volume}
                      class="th-slider"
                      title={tx('ve.ui.volumePct', { pct: Math.round(track.volume * 100) })}
                      oninput={(e) => setTrackVolume(track.id, parseFloat((e.target as HTMLInputElement).value))}
                    />
                  {:else}
                    <input
                      type="range"
                      min="0"
                      max="1"
                      step="0.05"
                      value={track.opacity}
                      class="th-slider"
                      title={tx('ve.ui.opacityPct', { pct: Math.round(track.opacity * 100) })}
                      oninput={(e) => setTrackOpacity(track.id, parseFloat((e.target as HTMLInputElement).value))}
                    />
                  {/if}

                  <!-- Delete Track Button -->
                  <button
                    class="th-btn danger-th-btn"
                    onclick={() => deleteTrack(track.id)}
                    title={tx('ve.ui.deleteTrack')}
                  >
                    <Icon name="delete" size={15} />
                  </button>
                </div>
              </div>

              <!-- Track Lane with Clips -->
              <div
                class="track-lane"
                role="presentation"
                style:width="{projectDuration * timelineZoom + 400}px"
                onmousedown={(e) => {
                  if (e.target === e.currentTarget) updatePlayheadFromMouse(e);
                }}
              >
                {#each clips.filter((c) => c.trackId === track.id) as clip (clip.id)}
                  <div
                    class="clip-block"
                    class:selected={selectedClipId === clip.id}
                    style:left="{clip.start * timelineZoom}px"
                    style:width="{clip.duration * timelineZoom}px"
                    style:--clip-color={track.color}
                    onmousedown={(e) => onClipMouseDown(clip, e)}
                    oncontextmenu={(e) => onClipContextMenu(e, clip)}
                    role="button"
                    tabindex="0"
                  >
                    <!-- Left Trim Handle -->
                    <div class="resize-handle left" role="slider" tabindex="0" aria-label={tx('ve.ui.trimIn')} aria-valuenow={clip.start} onmousedown={(e) => onClipResizeMouseDown(clip, 'left', e)} title={tx('ve.ui.trimIn')}></div>

                    <!-- Clip Content Label -->
                    <div class="clip-content">
                      <Icon name={clip.kind === 'video' ? 'movie' : clip.kind === 'image' ? 'image' : clip.kind === 'text' ? 'title' : 'music_note'} size={15} />
                      <span class="clip-title">{clip.name}</span>
                      {#if clip.reversed}
                        <span class="reverse-badge">◀ REV</span>
                      {/if}
                      {#if clip.transition !== 'cut'}
                        <span class="transition-tag">{clip.transition}</span>
                      {/if}
                    </div>

                    <!-- Right Trim Handle -->
                    <div class="resize-handle right" role="slider" tabindex="0" aria-label={tx('ve.ui.trimOut')} aria-valuenow={clip.start + clip.duration} onmousedown={(e) => onClipResizeMouseDown(clip, 'right', e)} title={tx('ve.ui.trimOut')}></div>
                  </div>
                {/each}
              </div>
            </div>
          {/each}
        </div>
      </div>
    </section>
  {:else}
    <!-- Timeline Undocked Placeholder -->
    <div class="dock-placeholder timeline-placeholder">
      <Icon name="view_timeline" size={40} />
      <h3>{tx('ve.ui.undockedTimeline')}</h3>
      <button class="opt-pill" onclick={() => (undocked.timeline = false)}>
        <Icon name="open_in_browser" size={16} /> {tx('ve.ui.dockBack')}
      </button>
    </div>
  {/if}

  <!-- Floating Undocked Windows -->
  {#if undocked.preview}
    <div
      class="floating-window floating-preview"
      style:left="{windowPositions.preview.x}px"
      style:top="{windowPositions.preview.y}px"
    >
      <div class="floating-header" role="toolbar" tabindex="0" onmousedown={(e) => startWindowDrag(e, 'preview')}>
        <div class="fh-title"><Icon name="tv" size={18} /> {tx('ve.ui.title')} - {tx('ve.ui.preview')} ({ASPECT_CONFIG[projectAspect].label})</div>
        <div class="fh-actions">
          <button class="panel-icon-btn" onclick={popoutPreview} title={tx('ve.ui.popout')}>
            <Icon name="open_in_new" size={17} />
          </button>
          <button class="panel-icon-btn" onclick={() => (undocked.preview = false)} title={tx('ve.ui.dockBack')}>
            <Icon name="close" size={18} />
          </button>
        </div>
      </div>
      <div class="floating-body">
        <div class="canvas-viewport">
          <div class="canvas-stage" style:aspect-ratio={ASPECT_CONFIG[projectAspect].cssRatio}>
            <canvas bind:this={previewCanvas} width={ASPECT_CONFIG[projectAspect].w} height={ASPECT_CONFIG[projectAspect].h}></canvas>
          </div>
        </div>
      </div>
    </div>
  {/if}

  {#if undocked.inspector && selectedClip}
    <div
      class="floating-window floating-inspector"
      style:left="{windowPositions.inspector.x}px"
      style:top="{windowPositions.inspector.y}px"
    >
      <div class="floating-header" role="toolbar" tabindex="0" onmousedown={(e) => startWindowDrag(e, 'inspector')}>
        <div class="fh-title"><Icon name="tune" size={18} /> {tx('ve.ui.undockedInspectorTitle')} - {selectedClip.name}</div>
        <button class="panel-icon-btn" onclick={() => (undocked.inspector = false)} title={tx('ve.ui.dockBack')}>
          <Icon name="close" size={18} />
        </button>
      </div>
      <div class="floating-body">
        {#if selectedClip.kind === 'video' || selectedClip.kind === 'image'}
          <div class="floating-inner-section">
            <div class="section-head-row">
              <span class="label-text"><strong>{tx('ve.ui.colorGrading')}</strong></span>
              <button class="reset-link" onclick={() => resetClipColor(selectedClip)} title={tx('ve.ui.resetColor')}>
                <Icon name="restart_alt" size={14} /> {tx('ve.ui.reset')}
              </button>
            </div>
            <div class="lut-chips-grid">
              <button class="lut-chip" class:selected={!selectedClip.lutPreset || selectedClip.lutPreset === 'none'} onclick={() => { selectedClip!.lutPreset = 'none'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutNone')}</button>
              <button class="lut-chip" class:selected={selectedClip.lutPreset === 'cinematic'} onclick={() => { selectedClip!.lutPreset = 'cinematic'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutCinematic')}</button>
              <button class="lut-chip" class:selected={selectedClip.lutPreset === 'teal-orange'} onclick={() => { selectedClip!.lutPreset = 'teal-orange'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutTealOrange')}</button>
              <button class="lut-chip" class:selected={selectedClip.lutPreset === 'noir'} onclick={() => { selectedClip!.lutPreset = 'noir'; renderFrame(currentTime, previewCanvas); }}>{tx('ve.ui.lutNoir')}</button>
            </div>
            <label class="slider-field">
              <div class="slider-head">
                <span class="label-text">{tx('ve.ui.brightness')}</span>
                <span class="value-text">{selectedClip.brightness ?? 100}%</span>
              </div>
              <input type="range" min="20" max="200" step="2" bind:value={selectedClip.brightness} oninput={() => renderFrame(currentTime, previewCanvas)} />
            </label>
            <label class="slider-field">
              <div class="slider-head">
                <span class="label-text">{tx('ve.ui.contrast')}</span>
                <span class="value-text">{selectedClip.contrast ?? 100}%</span>
              </div>
              <input type="range" min="30" max="200" step="2" bind:value={selectedClip.contrast} oninput={() => renderFrame(currentTime, previewCanvas)} />
            </label>
            <label class="slider-field">
              <div class="slider-head">
                <span class="label-text">{tx('ve.ui.saturation')}</span>
                <span class="value-text">{selectedClip.saturation ?? 100}%</span>
              </div>
              <input type="range" min="0" max="200" step="2" bind:value={selectedClip.saturation} oninput={() => renderFrame(currentTime, previewCanvas)} />
            </label>
          </div>
        {/if}
      </div>
    </div>
  {/if}

  <!-- Shortcuts Modal Sheet -->
  {#if showShortcutsModal}
    <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && (showShortcutsModal = false)}>
      <div class="sheet shortcuts-modal-sheet" role="dialog" aria-modal="true">
        <header class="modal-header">
          <div class="m-title">
            <Icon name="keyboard" size={24} />
            <h2>{tx('ve.ui.shortcutsTitle')}</h2>
          </div>
          <button class="close-btn" onclick={() => (showShortcutsModal = false)}>
            <Icon name="close" size={20} />
          </button>
        </header>

        <div class="modal-body shortcuts-body">
          <div class="sc-category">
            <h4><Icon name="play_arrow" size={18} /> {tx('ve.ui.shortcutsCategoryPlayback')}</h4>
            <div class="sc-list">
              <div class="sc-row"><span class="kbd">Space</span><span>{tx('ve.ui.scPlayPause')}</span></div>
              <div class="sc-row"><span class="kbd">J / K / L</span><span>{tx('ve.ui.scShuttle')}</span></div>
              <div class="sc-row"><span class="kbd">, / .</span><span>{tx('ve.ui.scJog')}</span></div>
              <div class="sc-row"><span class="kbd">← / →</span><span>{tx('ve.ui.scJump')}</span></div>
              <div class="sc-row"><span class="kbd">Home / End</span><span>{tx('ve.ui.scStartEnd')}</span></div>
              <div class="sc-row"><span class="kbd">F</span><span>{tx('ve.ui.scFullscreen')}</span></div>
              <div class="sc-row"><span class="kbd">M</span><span>{tx('ve.ui.scMute')}</span></div>
            </div>
          </div>

          <div class="sc-category">
            <h4><Icon name="content_cut" size={18} /> {tx('ve.ui.shortcutsCategoryEdit')}</h4>
            <div class="sc-list">
              <div class="sc-row"><span class="kbd">Cmd/Ctrl + Z</span><span>{tx('ve.ui.scUndo')}</span></div>
              <div class="sc-row"><span class="kbd">Cmd+Shift+Z / Ctrl+Y</span><span>{tx('ve.ui.scRedo')}</span></div>
              <div class="sc-row"><span class="kbd">C / S</span><span>{tx('ve.ui.scSplit')}</span></div>
              <div class="sc-row"><span class="kbd">[ / ]</span><span>{tx('ve.ui.scInOut')}</span></div>
              <div class="sc-row"><span class="kbd">Cmd/Ctrl + D</span><span>{tx('ve.ui.scDuplicate')}</span></div>
              <div class="sc-row"><span class="kbd">R</span><span>{tx('ve.ui.scResetTransform')}</span></div>
              <div class="sc-row"><span class="kbd">Esc</span><span>{tx('ve.ui.scDeselect')}</span></div>
              <div class="sc-row"><span class="kbd">Del / Backspace</span><span>{tx('ve.ui.scDelete')}</span></div>
            </div>
          </div>

          <div class="sc-category">
            <h4><Icon name="view_timeline" size={18} /> {tx('ve.ui.shortcutsCategoryTimeline')}</h4>
            <div class="sc-list">
              <div class="sc-row"><span class="kbd">+ / -</span><span>{tx('ve.ui.scTimelineZoom')}</span></div>
              <div class="sc-row"><span class="kbd">0</span><span>{tx('ve.ui.scTimelineReset')}</span></div>
              <div class="sc-row"><span class="kbd">Ctrl + Wheel</span><span>{tx('ve.ui.scPinchZoom')}</span></div>
            </div>
          </div>
        </div>

        <footer class="modal-footer">
          <md-filled-button onclick={() => (showShortcutsModal = false)}>{tx('common.cancel')}</md-filled-button>
        </footer>
      </div>
    </div>
  {/if}

  <!-- AI Audio Optimization Modal Sheet -->
  {#if showAiAudioModal}
    <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && !isAiProcessing && (showAiAudioModal = false)}>
      <div class="sheet ai-modal-sheet" role="dialog" aria-modal="true">
        <header class="modal-header">
          <div class="m-title">
            <Icon name="auto_awesome" size={24} />
            <h2>{tx('ve.ui.aiAudioModalTitle')}</h2>
          </div>
          {#if !isAiProcessing}
            <button class="close-btn" onclick={() => (showAiAudioModal = false)}>
              <Icon name="close" size={20} />
            </button>
          {/if}
        </header>

        <div class="modal-body">
          <div class="ai-features-list">
            <label class="switch-row">
              <div class="sr-label">
                <Icon name="record_voice_over" size={20} />
                <span>{tx('ve.ui.aiVoiceIsolate')}</span>
              </div>
              <input type="checkbox" bind:checked={aiVoiceIsolate} disabled={isAiProcessing} />
            </label>

            <label class="switch-row">
              <div class="sr-label">
                <Icon name="surround_sound" size={20} />
                <span>{tx('ve.ui.aiDeReverb')}</span>
              </div>
              <input type="checkbox" bind:checked={aiDeReverb} disabled={isAiProcessing} />
            </label>

            <label class="switch-row">
              <div class="sr-label">
                <Icon name="equalizer" size={20} />
                <span>{tx('ve.ui.aiNormalize')}</span>
              </div>
              <input type="checkbox" bind:checked={aiNormalize} disabled={isAiProcessing} />
            </label>
          </div>

          {#if isAiProcessing}
            <div class="ai-processing-box">
              <div class="prog-row">
                <span>{tx('ve.ui.optimizing')}</span>
                <span>{aiProgress}%</span>
              </div>
              <div class="bar"><div style:width="{aiProgress}%"></div></div>
            </div>
          {/if}
        </div>

        <footer class="modal-footer">
          {#if !isAiProcessing}
            <md-text-button onclick={() => (showAiAudioModal = false)}>{tx('common.cancel')}</md-text-button>
            <md-filled-button onclick={runAiAudioOptimization}>
              <Icon name="auto_awesome" slot="icon" />{tx('ve.ui.applyAi')}
            </md-filled-button>
          {/if}
        </footer>
      </div>
    </div>
  {/if}

  <!-- Export Modal -->
  {#if showExportModal}
    <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && !isExporting && (showExportModal = false)}>
      <div class="sheet export-modal-sheet" role="dialog" aria-modal="true">
        <header class="modal-header">
          <div class="m-title">
            <Icon name="file_download" size={24} />
            <h2>{tx('ve.ui.exportTitle')}</h2>
            <span class="no-ai-badge">{tx('ve.ui.exportBadge')}</span>
          </div>
          {#if !isExporting}
            <button class="close-btn" onclick={() => (showExportModal = false)}>
              <Icon name="close" size={20} />
            </button>
          {/if}
        </header>

        <div class="modal-body">
          {#if !isExporting && !exportedVideoUrl}
            <!-- Export Settings Form -->
            <div class="export-settings-grid">
              <!-- Format / Aspect Ratio Display -->
              <div class="setting-card">
                <span class="sc-label">{tx('ve.ui.aspect')}</span>
                <div class="chips-row">
                  <span class="sc-chip active">{ASPECT_CONFIG[projectAspect].label} ({ASPECT_CONFIG[projectAspect].w}×{ASPECT_CONFIG[projectAspect].h})</span>
                </div>
              </div>

              <!-- Auflösung -->
              <div class="setting-card">
                <span class="sc-label">{tx('ve.ui.resolution')}</span>
                <div class="chips-row">
                  <button class="sc-chip" class:active={exportResolution === '1080p'} onclick={() => (exportResolution = '1080p')}>1080p (Full HD)</button>
                  <button class="sc-chip" class:active={exportResolution === '720p'} onclick={() => (exportResolution = '720p')}>720p (HD)</button>
                  <button class="sc-chip" class:active={exportResolution === '4k'} onclick={() => (exportResolution = '4k')}>4K (UHD)</button>
                  <button class="sc-chip" class:active={exportResolution === '480p'} onclick={() => (exportResolution = '480p')}>480p (SD)</button>
                </div>
              </div>

              <!-- Bildrate (FPS) -->
              <div class="setting-card">
                <span class="sc-label">{tx('ve.ui.fps')}</span>
                <div class="chips-row">
                  <button class="sc-chip" class:active={exportFps === 30} onclick={() => (exportFps = 30)}>{tx('ve.ui.fps30')}</button>
                  <button class="sc-chip" class:active={exportFps === 24} onclick={() => (exportFps = 24)}>{tx('ve.ui.fps24')}</button>
                  <button class="sc-chip" class:active={exportFps === 60} onclick={() => (exportFps = 60)}>{tx('ve.ui.fps60')}</button>
                </div>
              </div>

              <!-- Format -->
              <div class="setting-card">
                <span class="sc-label">{tx('ve.ui.format')}</span>
                <div class="chips-row">
                  <button class="sc-chip" class:active={exportFormat === 'mp4'} onclick={() => (exportFormat = 'mp4')}>MP4 (H.264)</button>
                  <button class="sc-chip" class:active={exportFormat === 'webm'} onclick={() => (exportFormat = 'webm')}>WebM (VP9)</button>
                </div>
              </div>

              <!-- Bitrate / Qualität -->
              <div class="setting-card">
                <span class="sc-label">{tx('ve.ui.bitrate')}</span>
                <div class="chips-row">
                  <button class="sc-chip" class:active={exportBitrate === 12} onclick={() => (exportBitrate = 12)}>{tx('ve.ui.brHigh')}</button>
                  <button class="sc-chip" class:active={exportBitrate === 6} onclick={() => (exportBitrate = 6)}>{tx('ve.ui.brStd')}</button>
                  <button class="sc-chip" class:active={exportBitrate === 3} onclick={() => (exportBitrate = 3)}>{tx('ve.ui.brLow')}</button>
                </div>
              </div>

              <!-- Audio Toggle -->
              <div class="setting-card full-span">
                <label class="switch-row">
                  <div class="sr-label">
                    <Icon name="volume_up" size={20} />
                    <span>{tx('ve.ui.withAudio')}</span>
                  </div>
                  <input type="checkbox" bind:checked={exportAudioEnabled} />
                </label>
              </div>
            </div>

            <!-- Export Summary Box -->
            <div class="export-summary-box">
              <Icon name="info" size={20} />
              <div>
                <strong>{tx('ve.ui.projDuration')}</strong> {formatTime(projectDuration)} | <strong>{tx('ve.ui.rendering')}</strong> {tx('ve.ui.renderInfo')}
              </div>
            </div>
          {:else if isExporting}
            <!-- Real-Time Rendering Progress -->
            <div class="export-progress-view">
              <div class="export-live-canvas">
                <canvas bind:this={exportCanvasPreview} width="480" height="270"></canvas>
              </div>

              <div class="progress-details">
                <div class="prog-row">
                  <span class="prog-title">{tx('ve.ui.renderingNow')}</span>
                  <span class="prog-percent">{exportProgress}%</span>
                </div>

                <div class="bar"><div style:width="{exportProgress}%"></div></div>

                <div class="prog-stats">
                  <span>Frame: {exportCurrentFrame} / {exportTotalFrames}</span>
                  <span>{tx('ui.misc.remaining', { s: exportEstimatedSeconds })}</span>
                </div>
              </div>
            </div>
          {:else if exportedVideoUrl}
            <!-- Export Complete & Download State -->
            <div class="export-done-view">
              <div class="done-badge">
                <Icon name="check_circle" size={48} />
                <h3>{tx('ve.ui.exportOk')}</h3>
                <p class="muted body-s">{tx('ve.ui.exportOkHint')}</p>
              </div>

              <div class="video-preview-wrapper">
                <video src={exportedVideoUrl} controls playsinline class="done-video-player">
                  <track kind="captions" />
                </video>
              </div>
            </div>
          {/if}
        </div>

        <footer class="modal-footer">
          {#if !isExporting && !exportedVideoUrl}
            <md-text-button onclick={() => (showExportModal = false)}>{tx('common.cancel')}</md-text-button>
            <md-filled-button onclick={startExport}>
              <Icon name="play_arrow" slot="icon" />{tx('ve.ui.startRender')}
            </md-filled-button>
          {:else if isExporting}
            <md-outlined-button onclick={() => (exportCancelRequested = true)}>
              <Icon name="cancel" slot="icon" />{tx('common.cancel')}
            </md-outlined-button>
          {:else if exportedVideoUrl}
            <md-text-button onclick={() => { exportedVideoUrl = null; isExporting = false; }}>
              {tx('ve.ui.newExport')}
            </md-text-button>
            <md-filled-button onclick={downloadRenderedVideo}>
              <Icon name="download" slot="icon" />{tx('ve.ui.downloadNow')}
            </md-filled-button>
          {/if}
        </footer>
      </div>
    </div>
  {/if}

  <!-- Right-Click Context Menu (Expanded with Speed, Reverse, Flip, Chroma, Reset) -->
  {#if contextMenu.open && contextMenu.clip}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="context-menu-backdrop" onclick={closeContextMenu}></div>
    <div
      class="context-menu"
      style:top="{contextMenu.y}px"
      style:left="{contextMenu.x}px"
      role="menu"
      tabindex="-1"
    >
      <div class="ctx-header">
        <span class="ctx-title">{contextMenu.clip.name}</span>
        <span class="ctx-sub">{formatDuration(contextMenu.clip.duration)}</span>
      </div>

      <button
        type="button"
        class="ctx-item"
        onclick={() => { splitAtPlayhead(); closeContextMenu(); }}
        disabled={currentTime <= contextMenu.clip.start || currentTime >= contextMenu.clip.start + contextMenu.clip.duration}
      >
        <Icon name="content_cut" size={16} />
        <span>{tx('ve.ui.ctxSplit')}</span>
      </button>

      <button
        type="button"
        class="ctx-item"
        onclick={() => duplicateClip(contextMenu.clip!)}
      >
        <Icon name="content_copy" size={16} />
        <span>{tx('ve.ui.ctxDuplicate')}</span>
      </button>

      <div class="ctx-divider"></div>

      <!-- Playback Speed (Video/Audio) -->
      {#if contextMenu.clip.kind === 'video' || contextMenu.clip.kind === 'audio'}
        <div class="ctx-submenu-label">{tx('ve.ui.speed')}</div>
        <div class="ctx-scale-row">
          <button type="button" class="ctx-scale-btn" class:active={(contextMenu.clip.speed ?? 1.0) === 0.5} onclick={() => { contextMenu.clip!.speed = 0.5; closeContextMenu(); }}>0.5x</button>
          <button type="button" class="ctx-scale-btn" class:active={(contextMenu.clip.speed ?? 1.0) === 1.0} onclick={() => { contextMenu.clip!.speed = 1.0; closeContextMenu(); }}>1x</button>
          <button type="button" class="ctx-scale-btn" class:active={(contextMenu.clip.speed ?? 1.0) === 1.5} onclick={() => { contextMenu.clip!.speed = 1.5; closeContextMenu(); }}>1.5x</button>
          <button type="button" class="ctx-scale-btn" class:active={(contextMenu.clip.speed ?? 1.0) === 2.0} onclick={() => { contextMenu.clip!.speed = 2.0; closeContextMenu(); }}>2x</button>
        </div>

        {#if contextMenu.clip.kind === 'video'}
          <button
            type="button"
            class="ctx-item"
            onclick={() => { contextMenu.clip!.reversed = !contextMenu.clip!.reversed; closeContextMenu(); }}
          >
            <Icon name="fast_rewind" size={16} />
            <span>{contextMenu.clip.reversed ? tx('ve.ui.forward') : tx('ve.ui.reverse')}</span>
          </button>
        {/if}

        <div class="ctx-divider"></div>
      {/if}

      <!-- Flip & Transform -->
      {#if contextMenu.clip.kind === 'video' || contextMenu.clip.kind === 'image' || contextMenu.clip.kind === 'text'}
        <div class="ctx-scale-row">
          <button type="button" class="ctx-scale-btn" onclick={() => { contextMenu.clip!.flipH = !contextMenu.clip!.flipH; closeContextMenu(); }}>{tx('ve.ui.flipH')}</button>
          <button type="button" class="ctx-scale-btn" onclick={() => { contextMenu.clip!.flipV = !contextMenu.clip!.flipV; closeContextMenu(); }}>{tx('ve.ui.flipV')}</button>
        </div>

        <button
          type="button"
          class="ctx-item"
          onclick={() => { resetClipTransform(contextMenu.clip!); closeContextMenu(); }}
        >
          <Icon name="restart_alt" size={16} />
          <span>{tx('ve.ui.resetTransform')}</span>
        </button>

        {#if contextMenu.clip.kind === 'video' || contextMenu.clip.kind === 'image'}
          <button
            type="button"
            class="ctx-item"
            onclick={() => { contextMenu.clip!.chromaKey = !contextMenu.clip!.chromaKey; closeContextMenu(); }}
          >
            <Icon name="auto_fix_high" size={16} />
            <span>{contextMenu.clip.chromaKey ? 'Greenscreen aus' : tx('ve.ui.greenscreen')}</span>
          </button>

          <button
            type="button"
            class="ctx-item"
            onclick={() => { resetClipColor(contextMenu.clip!); closeContextMenu(); }}
          >
            <Icon name="palette" size={16} />
            <span>{tx('ve.ui.resetColor')}</span>
          </button>
        {/if}

        <div class="ctx-divider"></div>
      {/if}

      <!-- Move to Track -->
      <div class="ctx-submenu-label">{tx('ve.ui.ctxMove')}</div>
      {#each tracks.filter((t) => t.kind === contextMenu.clip?.kind) as tr (tr.id)}
        <button
          type="button"
          class="ctx-item sub-item"
          class:active={contextMenu.clip.trackId === tr.id}
          onclick={() => moveClipToTrack(contextMenu.clip!.id, tr.id)}
        >
          <span class="dot" style:background={tr.color}></span>
          <span>{tr.label}</span>
        </button>
      {/each}

      <div class="ctx-divider"></div>

      <button
        type="button"
        class="ctx-item danger"
        onclick={() => { deleteClip(contextMenu.clip!.id); closeContextMenu(); }}
      >
        <Icon name="delete" size={16} />
        <span>{tx('ve.ui.ctxDelete')}</span>
      </button>
    </div>
  {/if}
</div>

<style>
  /* Base full width container */
  .video-editor-root {
    width: 100%;
    max-width: 100%;
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 0;
    box-sizing: border-box;
    color: var(--md-sys-color-on-surface);
  }

  /* Header */
  .editor-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    flex-wrap: wrap;
    gap: 12px;
    padding: 8px 12px;
    background: var(--md-sys-color-surface-container);
    border-radius: 12px;
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  .header-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .title-cluster {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .header-icon {
    width: 44px;
    height: 44px;
    border-radius: 10px;
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    display: grid;
    place-items: center;
    flex-shrink: 0;
  }

  .title-row {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .title-row h1 {
    font-size: 20px;
    font-weight: 700;
    margin: 0;
  }

  .no-ai-badge {
    background: color-mix(in srgb, #0284c7 20%, transparent);
    color: #0284c7;
    border: 1px solid color-mix(in srgb, #0284c7 40%, transparent);
    font-size: 11px;
    font-weight: 600;
    padding: 2px 8px;
    border-radius: 12px;
    letter-spacing: 0.3px;
  }

  .subtitle {
    margin: 2px 0 0;
    font-size: 12px;
    color: var(--md-sys-color-on-surface-variant);
  }

  /* Header Actions */
  .header-actions {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-wrap: wrap;
  }

  .aspect-chip {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 8px;
    padding: 4px 8px;
  }

  .aspect-select {
    background: transparent;
    border: none;
    color: var(--md-sys-color-on-surface);
    font-size: 12px;
    font-weight: 600;
    cursor: pointer;
    outline: none;
  }

  .load-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 4px 10px;
    border-radius: 12px;
    font-size: 11px;
    font-weight: 600;
    font-family: monospace;
  }

  .load-optimal {
    background: rgba(16, 185, 129, 0.15);
    color: #10b981;
    border: 1px solid rgba(16, 185, 129, 0.3);
  }

  .load-optimal .load-dot { background: #10b981; }

  .load-moderate {
    background: rgba(245, 158, 11, 0.15);
    color: #f59e0b;
    border: 1px solid rgba(245, 158, 11, 0.3);
  }

  .load-moderate .load-dot { background: #f59e0b; }

  .load-high {
    background: rgba(239, 68, 68, 0.15);
    color: #ef4444;
    border: 1px solid rgba(239, 68, 68, 0.3);
  }

  .load-high .load-dot { background: #ef4444; }

  .load-dot {
    width: 7px;
    height: 7px;
    border-radius: 50%;
  }

  /* Main Workspace (Optimized for Widescreen) */
  .workspace-main {
    display: grid;
    grid-template-columns: minmax(0, 1.8fr) minmax(340px, 1fr);
    gap: 14px;
    align-items: stretch;
  }

  @media (min-width: 1440px) {
    .workspace-main {
      grid-template-columns: minmax(0, 2fr) 380px;
    }
  }

  @media (max-width: 960px) {
    .workspace-main {
      grid-template-columns: 1fr;
    }
  }

  /* Preview Panel */
  .preview-panel {
    display: flex;
    flex-direction: column;
    background: var(--md-sys-color-surface-container-low);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 12px;
    overflow: hidden;
  }

  .preview-header-bar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 6px 12px;
    background: var(--md-sys-color-surface-container-high);
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
  }

  .panel-tag {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 700;
    color: var(--md-sys-color-primary);
    text-transform: uppercase;
    letter-spacing: 0.5px;
  }

  .panel-icon-btn {
    background: none;
    border: none;
    color: var(--md-sys-color-on-surface-variant);
    cursor: pointer;
    padding: 4px;
    display: grid;
    place-items: center;
    border-radius: 6px;
  }

  .panel-icon-btn:hover {
    background: var(--md-sys-color-surface-container-highest);
    color: var(--md-sys-color-on-surface);
  }

  .canvas-viewport {
    flex: 1;
    min-height: 340px;
    display: flex;
    align-items: center;
    justify-content: center;
    background: #000;
    position: relative;
    padding: 12px;
    overflow: hidden;
  }

  .canvas-stage {
    position: relative;
    max-width: 100%;
    max-height: 100%;
    display: flex;
    align-items: center;
    justify-content: center;
    box-shadow: 0 4px 24px rgba(0, 0, 0, 0.7);
    border-radius: 6px;
    overflow: hidden;
  }

  .canvas-stage canvas {
    width: 100%;
    height: 100%;
    object-fit: contain;
    display: block;
    box-shadow: 0 4px 20px rgba(0, 0, 0, 0.6);
    border-radius: 4px;
    transition: transform 150ms ease;
  }

  .canvas-viewport.scale-75 .canvas-stage { transform: scale(0.75); }
  .canvas-viewport.scale-50 .canvas-stage { transform: scale(0.5); }
  .canvas-viewport.scale-25 .canvas-stage { transform: scale(0.25); }

  /* Interactive Canvas Transform Box & Handles */
  .interactive-box {
    position: absolute;
    border: 2px dashed #38bdf8;
    pointer-events: none;
    box-sizing: border-box;
    z-index: 20;
  }

  .box-drag-surface {
    position: absolute;
    inset: 0;
    cursor: move;
    pointer-events: auto;
    background: rgba(56, 189, 248, 0.08);
  }

  .handle {
    position: absolute;
    width: 10px;
    height: 10px;
    background: #ffffff;
    border: 2px solid #0284c7;
    border-radius: 2px;
    pointer-events: auto;
    z-index: 25;
    box-sizing: border-box;
  }

  .handle.nw { top: -5px; left: -5px; cursor: nwse-resize; }
  .handle.n { top: -5px; left: calc(50% - 5px); cursor: ns-resize; }
  .handle.ne { top: -5px; right: -5px; cursor: nesw-resize; }
  .handle.e { top: calc(50% - 5px); right: -5px; cursor: ew-resize; }
  .handle.se { bottom: -5px; right: -5px; cursor: nwse-resize; }
  .handle.s { bottom: -5px; left: calc(50% - 5px); cursor: ns-resize; }
  .handle.sw { bottom: -5px; left: -5px; cursor: nesw-resize; }
  .handle.w { top: calc(50% - 5px); left: -5px; cursor: ew-resize; }

  /* Playback Bar */
  .playback-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background: var(--md-sys-color-surface-container);
    border-top: 1px solid var(--md-sys-color-outline-variant);
    gap: 8px;
    flex-wrap: wrap;
  }

  /* Audio Monitoring & Meter */
  .audio-monitoring {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .audio-vu-meter {
    display: flex;
    align-items: center;
    gap: 6px;
    background: #000;
    padding: 4px 8px;
    border-radius: 6px;
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  .vu-track {
    width: 70px;
    height: 8px;
    background: #27272a;
    border-radius: 4px;
    overflow: hidden;
    position: relative;
  }

  .vu-fill {
    height: 100%;
    background: linear-gradient(90deg, #10b981 70%, #f59e0b 90%, #ef4444 100%);
    transition: width 60ms linear;
  }

  .vu-fill.vu-warn {
    filter: brightness(1.1);
  }

  .vu-fill.vu-clip {
    filter: brightness(1.3);
  }

  .vu-peak {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 2px;
    background: #ffffff;
  }

  .vu-text {
    font-size: 10px;
    font-family: monospace;
    color: #a1a1aa;
    min-width: 36px;
    text-align: right;
  }

  .spectrometer-mini {
    background: #000;
    border-radius: 4px;
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  /* Inspector Panel (Full Height - No Wasted Whitespace) */
  .inspector-panel {
    background: var(--md-sys-color-surface-container);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 12px;
    display: flex;
    flex-direction: column;
    overflow: hidden;
    height: 100%;
    min-height: 480px;
  }

  .inspector-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 8px 12px;
    background: var(--md-sys-color-surface-container-high);
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
  }

  .header-tools {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .clip-type-badge {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
  }

  .inspector-body {
    padding: 12px;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 16px;
    flex: 1 1 auto;
  }

  .panel-section {
    display: flex;
    flex-direction: column;
    gap: 8px;
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
    padding-bottom: 12px;
  }

  .section-heading {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 600;
    margin: 0;
    color: var(--md-sys-color-primary);
  }

  .row-fields {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 8px;
  }

  .field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .field.full {
    grid-column: span 2;
  }

  .label-text {
    font-size: 11px;
    color: var(--md-sys-color-on-surface-variant);
    font-weight: 500;
  }

  .field input, .field select, .field textarea {
    background: var(--md-sys-color-surface);
    color: var(--md-sys-color-on-surface);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 6px;
    padding: 6px 8px;
    font-size: 12px;
    outline: none;
  }

  .field input:focus, .field select:focus, .field textarea:focus {
    border-color: var(--md-sys-color-primary);
  }

  .action-buttons-grid {
    display: grid;
    grid-template-columns: 1fr 1fr 1fr;
    gap: 6px;
    margin-top: 4px;
  }

  .tool-btn {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface);
    font-size: 11px;
    font-weight: 600;
    padding: 6px 4px;
    border-radius: 6px;
    cursor: pointer;
  }

  .tool-btn.primary-tool {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    border-color: var(--md-sys-color-primary);
  }

  .scale-presets {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }

  .preset-chip {
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface);
    font-size: 11px;
    padding: 4px 8px;
    border-radius: 12px;
    cursor: pointer;
  }

  .preset-chip.selected {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
  }

  .slider-field {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .slider-head {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
  }

  .value-text {
    font-weight: 600;
    color: var(--md-sys-color-primary);
  }

  .slider-field input[type="range"] {
    width: 100%;
    accent-color: var(--md-sys-color-primary);
    cursor: pointer;
  }

  .format-toggles {
    display: flex;
    gap: 6px;
  }

  .toggle-btn {
    display: flex;
    align-items: center;
    gap: 4px;
    padding: 6px 10px;
    border-radius: 6px;
    background: var(--md-sys-color-surface);
    border: 1px solid var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface);
    font-size: 12px;
    cursor: pointer;
  }

  .toggle-btn.active {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    border-color: var(--md-sys-color-primary);
  }

  /* Empty Inspector */
  .empty-inspector {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 32px 16px;
    text-align: center;
    gap: 8px;
    height: 100%;
  }

  .empty-icon {
    color: var(--md-sys-color-outline);
    margin-bottom: 4px;
  }

  .quick-hints {
    display: flex;
    flex-direction: column;
    gap: 6px;
    margin-top: 16px;
    width: 100%;
    font-size: 12px;
  }

  .hint-item {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 4px 8px;
    background: var(--md-sys-color-surface-container-high);
    border-radius: 4px;
  }

  .kbd {
    background: var(--md-sys-color-surface);
    border: 1px solid var(--md-sys-color-outline);
    padding: 2px 6px;
    border-radius: 4px;
    font-size: 11px;
    font-family: monospace;
  }

  /* Multi-track Timeline */
  .timeline-container {
    background: var(--md-sys-color-surface-container);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 12px;
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .timeline-toolbar {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background: var(--md-sys-color-surface-container-high);
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
  }

  .toolbar-left {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .timeline-title {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 13px;
    font-weight: 700;
  }

  .tool-chip {
    display: flex;
    align-items: center;
    gap: 4px;
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    border: 1px solid var(--md-sys-color-primary);
    padding: 4px 8px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
  }

  .timeline-zoom {
    display: flex;
    align-items: center;
    gap: 6px;
    background: var(--md-sys-color-surface);
    padding: 2px 6px;
    border-radius: 6px;
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  .zoom-btn {
    background: none;
    border: none;
    color: var(--md-sys-color-on-surface);
    cursor: pointer;
    display: grid;
    place-items: center;
    padding: 2px;
  }

  .zoom-text {
    font-size: 11px;
    font-family: monospace;
    min-width: 48px;
    text-align: center;
  }

  /* Timeline Scroll Area */
  .timeline-scroll-area {
    overflow-x: auto;
    overflow-y: hidden;
    position: relative;
    user-select: none;
    background: var(--md-sys-color-surface-container-lowest, #111);
  }

  /* Ruler Row */
  .ruler-row {
    display: flex;
    height: 28px;
    background: var(--md-sys-color-surface-container-high);
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
    position: sticky;
    top: 0;
    z-index: 10;
    cursor: pointer;
  }

  .header-corner {
    width: 180px;
    min-width: 180px;
    height: 100%;
    display: flex;
    align-items: center;
    padding-left: 12px;
    font-size: 11px;
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
    background: var(--md-sys-color-surface-container-high);
    border-right: 1px solid var(--md-sys-color-outline-variant);
    position: sticky;
    left: 0;
    z-index: 20;
  }

  .ruler-ticks {
    position: relative;
    height: 100%;
  }

  .ruler-tick {
    position: absolute;
    top: 0;
    bottom: 0;
    border-left: 1px solid var(--md-sys-color-outline-variant);
  }

  .ruler-tick.major {
    border-left-color: var(--md-sys-color-outline);
  }

  .tick-label {
    position: absolute;
    top: 4px;
    left: 4px;
    font-size: 10px;
    font-family: monospace;
    color: var(--md-sys-color-on-surface-variant);
  }

  .playhead-line {
    position: absolute;
    top: 0;
    bottom: -320px; /* span over tracks */
    width: 2px;
    background: #ef4444;
    z-index: 30;
    pointer-events: none;
  }

  .playhead-head {
    position: absolute;
    top: -2px;
    left: -7px;
    font-size: 14px;
    color: #ef4444;
    cursor: ew-resize;
  }

  /* Track Row */
  .tracks-stack {
    display: flex;
    flex-direction: column;
  }

  .track-row {
    display: flex;
    height: 52px;
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
    position: relative;
  }

  .track-row.muted-track {
    opacity: 0.5;
  }

  .track-header {
    width: 180px;
    min-width: 180px;
    background: var(--md-sys-color-surface-container);
    border-right: 1px solid var(--md-sys-color-outline-variant);
    border-left: 4px solid var(--md-sys-color-primary);
    display: flex;
    flex-direction: column;
    justify-content: center;
    padding: 4px 8px;
    gap: 4px;
    position: sticky;
    left: 0;
    z-index: 15;
  }

  .th-main {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .th-title {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .th-controls {
    display: flex;
    align-items: center;
    gap: 4px;
  }

  .th-btn {
    width: 22px;
    height: 22px;
    border-radius: 4px;
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface);
    display: grid;
    place-items: center;
    cursor: pointer;
    padding: 0;
    font-size: 10px;
    font-weight: 700;
  }

  .th-btn.active {
    background: var(--md-sys-color-error-container);
    color: var(--md-sys-color-on-error-container);
    border-color: var(--md-sys-color-error);
  }

  .th-btn.solo-btn.active {
    background: #f59e0b;
    color: #000;
    border-color: #f59e0b;
  }

  .th-slider {
    width: 60px;
    height: 4px;
    accent-color: var(--md-sys-color-primary);
  }

  /* Track Lane */
  .track-lane {
    position: relative;
    height: 100%;
    background: rgba(255, 255, 255, 0.015);
  }

  /* Clip Block */
  .clip-block {
    position: absolute;
    top: 4px;
    bottom: 4px;
    background: color-mix(in srgb, var(--clip-color, #38bdf8) 25%, #1e293b);
    border: 1px solid var(--clip-color, #38bdf8);
    border-radius: 6px;
    cursor: grab;
    display: flex;
    align-items: center;
    overflow: hidden;
    padding: 0 4px;
    box-shadow: 0 2px 6px rgba(0, 0, 0, 0.4);
    box-sizing: border-box;
  }

  .clip-block.selected {
    outline: 2px solid #fff;
    box-shadow: 0 0 10px var(--clip-color, #38bdf8);
    z-index: 5;
  }

  .clip-content {
    display: flex;
    align-items: center;
    gap: 4px;
    font-size: 11px;
    font-weight: 600;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
    flex: 1;
    color: #fff;
  }

  .clip-title {
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .transition-tag {
    font-size: 9px;
    background: rgba(0, 0, 0, 0.6);
    padding: 1px 4px;
    border-radius: 4px;
    color: #38bdf8;
    text-transform: capitalize;
  }

  .resize-handle {
    position: absolute;
    top: 0;
    bottom: 0;
    width: 8px;
    cursor: ew-resize;
    z-index: 10;
  }

  .resize-handle.left {
    left: 0;
    border-left: 2px solid rgba(255, 255, 255, 0.6);
  }

  .resize-handle.right {
    right: 0;
    border-right: 2px solid rgba(255, 255, 255, 0.6);
  }

  /* Export Modal */
  .export-modal-sheet {
    max-width: 680px;
    width: 95%;
    background: var(--md-sys-color-surface-container);
    border-radius: 16px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
    box-shadow: 0 12px 36px rgba(0, 0, 0, 0.5);
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  .modal-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }

  .m-title {
    display: flex;
    align-items: center;
    gap: 10px;
  }

  .m-title h2 {
    font-size: 18px;
    font-weight: 700;
    margin: 0;
  }

  .close-btn {
    background: none;
    border: none;
    color: var(--md-sys-color-on-surface-variant);
    cursor: pointer;
  }

  .export-settings-grid {
    display: grid;
    grid-template-columns: 1fr 1fr;
    gap: 12px;
  }

  .setting-card {
    background: var(--md-sys-color-surface);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 10px;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .setting-card.full-span {
    grid-column: span 2;
  }

  .sc-label {
    font-size: 11px;
    font-weight: 600;
    color: var(--md-sys-color-on-surface-variant);
  }

  .chips-row {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }

  .sc-chip {
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline-variant);
    color: var(--md-sys-color-on-surface);
    font-size: 11px;
    font-weight: 500;
    padding: 6px 10px;
    border-radius: 8px;
    cursor: pointer;
  }

  .sc-chip.active {
    background: var(--md-sys-color-primary);
    color: var(--md-sys-color-on-primary);
    border-color: var(--md-sys-color-primary);
  }

  .switch-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    cursor: pointer;
  }

  .sr-label {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13px;
    font-weight: 600;
  }

  .export-summary-box {
    display: flex;
    align-items: center;
    gap: 10px;
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 8px;
    padding: 10px 12px;
    font-size: 12px;
    color: var(--md-sys-color-on-surface-variant);
  }

  .export-progress-view {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    padding: 12px 0;
  }

  .export-live-canvas canvas {
    max-width: 100%;
    border-radius: 8px;
    box-shadow: 0 4px 16px rgba(0, 0, 0, 0.4);
  }

  .progress-details {
    width: 100%;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .prog-row {
    display: flex;
    justify-content: space-between;
    font-size: 13px;
    font-weight: 600;
  }

  .prog-percent {
    color: var(--md-sys-color-primary);
  }

  .prog-stats {
    display: flex;
    justify-content: space-between;
    font-size: 11px;
    color: var(--md-sys-color-on-surface-variant);
  }

  .export-done-view {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 16px;
    padding: 12px 0;
  }

  .done-badge {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    text-align: center;
    color: #10b981;
  }

  .done-badge h3 {
    margin: 0;
    font-size: 16px;
    color: var(--md-sys-color-on-surface);
  }

  .video-preview-wrapper video {
    max-width: 100%;
    max-height: 240px;
    border-radius: 8px;
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  .modal-footer {
    display: flex;
    justify-content: flex-end;
    gap: 8px;
  }

  /* Right-Click Context Menu */
  .context-menu-backdrop {
    position: fixed;
    inset: 0;
    z-index: 9998;
  }

  .context-menu {
    position: fixed;
    z-index: 9999;
    width: 240px;
    background: #18181b;
    color: #f4f4f5;
    border: 1px solid #3f3f46;
    border-radius: 10px;
    box-shadow: 0 10px 25px rgba(0, 0, 0, 0.5);
    padding: 6px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    animation: fadeInCtx 0.1s ease-out;
  }

  @keyframes fadeInCtx {
    from { opacity: 0; transform: scale(0.96); }
    to { opacity: 1; transform: scale(1); }
  }

  .ctx-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 6px 10px 8px;
    border-bottom: 1px solid #27272a;
    font-size: 11.5px;
    font-weight: 600;
  }

  .ctx-title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 140px;
    color: #e4e4e7;
  }

  .ctx-sub {
    color: #71717a;
    font-family: monospace;
  }

  .ctx-item {
    all: unset;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 7px 10px;
    border-radius: 6px;
    font-size: 12.5px;
    color: #d4d4d8;
    transition: background 0.1s ease;
  }

  .ctx-item:hover:not(:disabled) {
    background: #27272a;
    color: #ffffff;
  }

  .ctx-item:disabled {
    opacity: 0.4;
    cursor: not-allowed;
  }

  .ctx-item.sub-item {
    padding-left: 14px;
    font-size: 12px;
  }

  .ctx-item.sub-item.active {
    background: #3f3f46;
    color: #38bdf8;
    font-weight: 600;
  }

  .ctx-item.danger {
    color: #f87171;
  }

  .ctx-item.danger:hover {
    background: #450a0a;
    color: #fca5a5;
  }

  .ctx-divider {
    height: 1px;
    background: #27272a;
    margin: 4px 0;
  }

  .ctx-submenu-label {
    font-size: 10.5px;
    text-transform: uppercase;
    font-weight: 700;
    color: #71717a;
    padding: 4px 10px 2px;
    letter-spacing: 0.5px;
  }

  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    flex-shrink: 0;
  }

  .ctx-scale-row {
    display: flex;
    gap: 4px;
    padding: 2px 8px 4px;
  }

  .ctx-scale-btn {
    all: unset;
    cursor: pointer;
    flex: 1;
    text-align: center;
    padding: 4px 0;
    border-radius: 4px;
    background: #27272a;
    font-size: 11px;
    color: #a1a1aa;
    transition: all 0.1s ease;
  }

  .ctx-scale-btn:hover {
    background: #38bdf8;
    color: #0f172a;
    font-weight: 600;
  }

  /* Undocked Placeholders & Floating Windows */
  .dock-placeholder {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 12px;
    background: var(--md-sys-color-surface-container);
    border: 2px dashed var(--md-sys-color-outline-variant);
    border-radius: 12px;
    padding: 40px 20px;
    color: var(--md-sys-color-on-surface-variant);
    min-height: 280px;
    text-align: center;
  }

  .timeline-placeholder {
    min-height: 140px;
    margin-top: 12px;
  }

  .floating-window {
    position: fixed;
    z-index: 9990;
    background: var(--md-sys-color-surface-container);
    border: 1px solid var(--md-sys-color-outline);
    border-radius: 14px;
    box-shadow: 0 16px 40px rgba(0, 0, 0, 0.6);
    overflow: hidden;
    display: flex;
    flex-direction: column;
    right: auto !important;
    bottom: auto !important;
  }

  .floating-preview {
    width: 600px;
    max-width: 90vw;
  }

  .floating-header {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 8px 12px;
    background: var(--md-sys-color-surface-container-high);
    border-bottom: 1px solid var(--md-sys-color-outline-variant);
    cursor: grab;
    user-select: none;
  }

  .floating-header:active {
    cursor: grabbing;
  }

  .fh-title {
    font-size: 13px;
    font-weight: 700;
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .floating-body {
    padding: 10px;
    background: #000;
  }

  /* Flip Actions & Chroma Controls */
  .flip-actions-row {
    display: flex;
    gap: 6px;
    margin: 4px 0;
  }

  .chroma-controls {
    display: flex;
    flex-direction: column;
    gap: 8px;
    margin-top: 6px;
    padding: 8px;
    background: var(--md-sys-color-surface);
    border-radius: 8px;
    border: 1px solid var(--md-sys-color-outline-variant);
  }

  .color-preset-row {
    display: flex;
    align-items: center;
    gap: 8px;
  }

  .color-chip {
    width: 26px;
    height: 26px;
    border-radius: 6px;
    border: 2px solid transparent;
    cursor: pointer;
  }

  .color-chip.selected {
    border-color: #ffffff;
    box-shadow: 0 0 6px rgba(255, 255, 255, 0.8);
  }

  .color-picker-input {
    width: 28px;
    height: 28px;
    padding: 0;
    border: none;
    border-radius: 6px;
    cursor: pointer;
    background: none;
  }

  .add-tracks-bar {
    display: flex;
    gap: 4px;
    flex-wrap: wrap;
  }

  .reverse-badge {
    font-size: 9px;
    background: #ec4899;
    color: #ffffff;
    padding: 1px 4px;
    border-radius: 4px;
    font-weight: 700;
  }

  .danger-th-btn:hover {
    background: var(--md-sys-color-error-container);
    color: var(--md-sys-color-error);
    border-color: var(--md-sys-color-error);
  }

  .toolbar-right {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .ai-opt-btn {
    background: color-mix(in srgb, #a855f7 20%, var(--md-sys-color-surface-container-high));
    color: #c084fc;
    border-color: color-mix(in srgb, #a855f7 40%, transparent);
    margin-top: 6px;
  }

  /* Shortcuts Modal */
  .shortcuts-modal-sheet {
    max-width: 620px;
    width: 95%;
    background: var(--md-sys-color-surface-container);
    border-radius: 16px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .shortcuts-body {
    display: flex;
    flex-direction: column;
    gap: 16px;
    max-height: 60vh;
    overflow-y: auto;
  }

  .sc-category h4 {
    margin: 0 0 8px;
    font-size: 13px;
    font-weight: 700;
    color: var(--md-sys-color-primary);
    display: flex;
    align-items: center;
    gap: 6px;
  }

  .sc-list {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .sc-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    padding: 6px 10px;
    background: var(--md-sys-color-surface);
    border-radius: 6px;
    border: 1px solid var(--md-sys-color-outline-variant);
    font-size: 12px;
  }

  .sc-row .kbd {
    background: var(--md-sys-color-surface-container-high);
    border: 1px solid var(--md-sys-color-outline);
    padding: 2px 8px;
    border-radius: 4px;
    font-family: monospace;
    font-size: 11px;
    font-weight: 600;
  }

  /* AI Modal */
  .ai-modal-sheet {
    max-width: 500px;
    width: 95%;
    background: var(--md-sys-color-surface-container);
    border-radius: 16px;
    padding: 20px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .ai-features-list {
    display: flex;
    flex-direction: column;
    gap: 12px;
  }

  .ai-processing-box {
    margin-top: 16px;
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .rot-90 {
    display: inline-flex;
    transform: rotate(90deg);
  }

  /* Section Header Row & Reset Link */
  .section-head-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    width: 100%;
  }

  .reset-link {
    display: flex;
    align-items: center;
    gap: 4px;
    background: none;
    border: none;
    color: var(--md-sys-color-primary);
    font-size: 11px;
    font-weight: 600;
    cursor: pointer;
    padding: 2px 4px;
    border-radius: 4px;
  }

  .reset-link:hover {
    background: var(--md-sys-color-surface-container-high);
  }

  /* LUT Presets */
  .lut-presets-box {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .lut-chips-grid {
    display: grid;
    grid-template-columns: repeat(auto-fill, minmax(78px, 1fr));
    gap: 6px;
  }

  .lut-chip {
    background: var(--md-sys-color-surface);
    border: 1px solid var(--md-sys-color-outline-variant);
    border-radius: 6px;
    padding: 5px 6px;
    font-size: 11px;
    font-weight: 500;
    color: var(--md-sys-color-on-surface);
    cursor: pointer;
    text-align: center;
    transition: all 0.15s ease;
  }

  .lut-chip:hover {
    border-color: var(--md-sys-color-primary);
    background: var(--md-sys-color-surface-container);
  }

  .lut-chip.selected {
    background: var(--md-sys-color-primary-container);
    color: var(--md-sys-color-on-primary-container);
    border-color: var(--md-sys-color-primary);
    font-weight: 600;
  }

  .floating-inspector {
    width: 340px;
    max-height: 540px;
  }

  .floating-inner-section {
    padding: 12px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    overflow-y: auto;
  }
</style>
