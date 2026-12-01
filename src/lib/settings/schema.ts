// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * Settings registry – the single source of truth for every user-tunable value.
 *
 * Two levels exist:
 *  • global settings (`scope: 'global'`) apply everywhere;
 *  • tool settings live under `tools.<tool>.<key>`. A tool setting with an
 *    `inherits` link starts as "follow global" and can be overridden per tool.
 *    This is the bridge between both levels: the UI shows the inherited value,
 *    lets the user override it, and offers "reset to global".
 *
 * Labels and technical explanations come from i18n: `set.<id>.label` / `set.<id>.help`.
 */

export type SettingType = 'bool' | 'int' | 'float' | 'select' | 'text' | 'list' | 'order' | 'color' | 'provider' | 'code';

export interface Option {
  value: string;
  /** i18n key; defaults to `opt.<value>` */
  label?: string;
}

export interface SettingDef {
  /** Path in the settings object, e.g. `scan.recursive` or `tools.duplicates.imageMaxDistance`. */
  path: string;
  /** Stable i18n id (path with dots → underscores for tool keys). */
  id: string;
  type: SettingType;
  default: unknown;
  section: string;
  min?: number;
  max?: number;
  step?: number;
  unit?: string;
  options?: Option[];
  /** Global path this tool setting inherits from (bridge). */
  inherits?: string;
  advanced?: boolean;
  /** Shown only when another setting is truthy / equals a value / is one of `in`. */
  when?: { path: string; equals?: unknown; in?: unknown[] };
  /** Shown in the simple mode of a tool next to the quality presets. */
  basic?: boolean;
  /** Only in the "Custom" mode (model ids, workflows, raw parameters). */
  custom?: boolean;
  /** For `provider`: the setting whose value is the provider kind (engine). */
  engineFrom?: string;
  /** Rendered by a dedicated control (e.g. the UltraFast card), not in setting lists. */
  hidden?: boolean;
}

const g = (path: string, type: SettingType, def: unknown, section: string, extra: Partial<SettingDef> = {}): SettingDef => ({
  path,
  id: path.replace(/\./g, '_'),
  type,
  default: def,
  section,
  ...extra,
});

const opts = (...v: string[]): Option[] => v.map((value) => ({ value }));

export const GLOBAL: SettingDef[] = [
  // general
  g('general.language', 'select', 'auto', 'general', { options: opts('auto', 'de', 'en', 'es', 'fr', 'pt', 'zh', 'ar') }),
  g('general.theme', 'select', 'system', 'general', { options: opts('system', 'light', 'dark') }),
  g('general.seed', 'color', '#6750A4', 'general'),
  g('general.schemeVariant', 'select', 'tonalSpot', 'general', { options: opts('tonalSpot', 'vibrant', 'expressive', 'neutral', 'fidelity', 'monochrome'), advanced: true }),
  g('general.contrast', 'float', 0, 'general', { min: -1, max: 1, step: 0.5, advanced: true }),
  g('general.useSystemAccent', 'bool', true, 'general'),
  g('general.reduceMotion', 'bool', false, 'general', { advanced: true }),
  g('general.explanations', 'bool', true, 'general'),
  g('general.confirmResults', 'bool', true, 'general'),

  // scan
  g('scan.recursive', 'bool', true, 'scan'),
  g('scan.includeHidden', 'bool', false, 'scan'),
  g('scan.followSymlinks', 'bool', false, 'scan', { advanced: true }),
  g('scan.minSizeKb', 'int', 0, 'scan', { min: 0, max: 1_000_000, step: 1, unit: 'KB' }),
  g('scan.maxSizeMb', 'int', 0, 'scan', { min: 0, max: 1_000_000, step: 1, unit: 'MB', advanced: true }),
  g('scan.exclude', 'list', ['@eaDir', '.thumbnails', 'Thumbs.db', '/cache/'], 'scan'),
  g('scan.threads', 'int', 0, 'scan', { min: 0, max: 64, step: 1, advanced: true }),

  // video decoding
  g('video.decoder', 'select', 'auto', 'video', { options: opts('auto', 'ffmpeg', 'webview') }),
  g('video.ffmpegPath', 'text', '', 'video', { advanced: true }),
  g('video.frames', 'int', 12, 'video', { min: 2, max: 64, step: 1 }),
  g('video.skipStart', 'float', 5, 'video', { min: 0, max: 40, step: 1, unit: '%' }),
  g('video.skipEnd', 'float', 5, 'video', { min: 0, max: 40, step: 1, unit: '%' }),

  // AI (mode + providers are edited on the AI page, the tuning values here)
  g('ai.imageMaxSide', 'int', 512, 'ai', { min: 128, max: 2048, step: 64, unit: 'px' }),
  g('ai.jpegQuality', 'int', 70, 'ai', { min: 30, max: 95, step: 5 }),
  g('ai.sheetFrames', 'int', 4, 'ai', { min: 1, max: 9, step: 1 }),
  g('ai.batchSize', 'int', 40, 'ai', { min: 5, max: 120, step: 5 }),
  g('ai.cache', 'bool', true, 'ai'),
  g('ai.maxTokensPerJob', 'int', 200_000, 'ai', { min: 0, max: 10_000_000, step: 10_000 }),
  g('ai.language', 'select', 'auto', 'ai', { options: opts('auto', 'de', 'en', 'es', 'fr', 'pt', 'zh', 'ar') }),
  g('ai.double.vision', 'select', 'local', 'double', { options: opts('local', 'local2', 'both', 'remote') }),
  g('ai.double.reason', 'select', 'remote', 'double', { options: opts('local', 'local2', 'both', 'remote') }),
  g('ai.double.verify', 'select', 'cascade', 'double', { options: opts('local', 'local2', 'both', 'remote', 'cascade') }),
  g('ai.double.parallel', 'int', 2, 'double', { min: 2, max: 8, step: 1 }),
  g('ai.double.escalateBelow', 'float', 0.6, 'double', { min: 0, max: 1, step: 0.05 }),
  g('ai.double.escalateImages', 'bool', false, 'double'),

  // files
  g('trash.mode', 'select', 'os', 'files', { options: opts('os', 'app') }),
];

const t = (tool: string, key: string, type: SettingType, def: unknown, extra: Partial<SettingDef> = {}): SettingDef => ({
  path: `tools.${tool}.${key}`,
  id: `${tool}_${key}`,
  type,
  default: def,
  section: tool,
  ...extra,
});

/** Engines that run on a configured provider (the others work on-device). */
export const CLOUD = ['comfyui', 'replicate', 'fal', 'openai'];

/** Custom-mode fields shared by the generative tools. */
function customDefs(tool: string, ownOnnx: boolean): SettingDef[] {
  const cloud = { path: `tools.${tool}.engine`, in: CLOUD };
  return [
    ...(ownOnnx ? [t(tool, 'onnxModel', 'text', '', { custom: true })] : []),
    t(tool, 'model', 'text', '', { custom: true, when: { path: cloud.path, in: ['replicate', 'fal', 'openai'] } }),
    t(tool, 'imageField', 'text', '', { custom: true, when: { path: cloud.path, in: ['replicate', 'fal'] } }),
    t(tool, 'extra', 'code', '', { custom: true, when: cloud }),
    t(tool, 'workflow', 'code', '', { custom: true, when: { path: cloud.path, equals: 'comfyui' } }),
  ];
}

/**
 * UltraFast: an algorithmic fast path per tool that gives a rough result quickly
 * (e.g. a cheap face pre-check so only photos with faces get the full model).
 * The value is the recommended default – on where the speed-up costs almost no
 * accuracy, off where the rough result would be noticeably worse.
 */
export const ULTRA_FAST: Record<string, boolean> = {
  duplicates: false,
  sort: true,
  persons: true,
  intro: false,
  montage: true,
  maintenance: false,
  bgremove: false,
  upscale: false,
  img2video: false,
  editor: false,
  cover: true,
};

const TOOL_SETTINGS_BASE: Record<string, SettingDef[]> = {
  duplicates: [
    t('duplicates', 'images', 'bool', true),
    t('duplicates', 'videos', 'bool', true),
    t('duplicates', 'exactOnly', 'bool', false),
    t('duplicates', 'algorithm', 'select', 'phash', { options: opts('phash', 'phash16', 'dhash', 'ahash', 'combined') }),
    t('duplicates', 'imageMaxDistance', 'int', 6, { min: 0, max: 32, step: 1 }),
    t('duplicates', 'rotationInvariant', 'bool', false),
    t('duplicates', 'aspectTolerance', 'float', 3, { min: 0, max: 50, step: 0.5, unit: '%' }),
    t('duplicates', 'colorTolerance', 'float', 30, { min: 0, max: 255, step: 5, advanced: true }),
    t('duplicates', 'sizeTolerancePct', 'float', 0, { min: 0, max: 500, step: 1, unit: '%', advanced: true }),
    t('duplicates', 'videoMaxDistance', 'int', 10, { min: 0, max: 32, step: 1 }),
    t('duplicates', 'videoMinMatch', 'float', 70, { min: 10, max: 100, step: 5, unit: '%' }),
    t('duplicates', 'durationToleranceS', 'float', 2, { min: 0, max: 120, step: 0.5, unit: 's' }),
    t('duplicates', 'durationTolerancePct', 'float', 2, { min: 0, max: 50, step: 0.5, unit: '%' }),
    t('duplicates', 'videoSizeTolerancePct', 'float', 0, { min: 0, max: 500, step: 1, unit: '%' }),
    t('duplicates', 'alignment', 'select', 'best', { options: opts('best', 'aligned'), advanced: true }),
    t('duplicates', 'ignoreFlatFrames', 'bool', true, { advanced: true }),
    t('duplicates', 'flatThreshold', 'float', 6, { min: 0, max: 40, step: 1, advanced: true }),
    t('duplicates', 'aiVerify', 'bool', false),
    t('duplicates', 'aiBand', 'int', 4, { min: 1, max: 16, step: 1, when: { path: 'tools.duplicates.aiVerify' } }),
    t('duplicates', 'keepRules', 'order', ['resolution', 'size', 'metadata', 'oldest'], {
      options: opts('preferred', 'resolution', 'size', 'smallest', 'bitrate', 'sharpness', 'metadata', 'oldest', 'newest', 'shortpath'),
    }),
    t('duplicates', 'preferredFolders', 'list', [], { advanced: true }),
    t('duplicates', 'frames', 'int', 12, { min: 2, max: 64, step: 1, inherits: 'video.frames' }),
    t('duplicates', 'skipStart', 'float', 5, { min: 0, max: 40, step: 1, unit: '%', inherits: 'video.skipStart' }),
    t('duplicates', 'skipEnd', 'float', 5, { min: 0, max: 40, step: 1, unit: '%', inherits: 'video.skipEnd' }),
    t('duplicates', 'recursive', 'bool', true, { inherits: 'scan.recursive' }),
  ],
  sort: [
    t('sort', 'useAi', 'bool', true),
    t('sort', 'categoriesMode', 'select', 'auto', { options: opts('auto', 'custom', 'none') }),
    t('sort', 'categoryCount', 'int', 12, { min: 2, max: 80, step: 1, when: { path: 'tools.sort.categoriesMode', equals: 'auto' } }),
    t('sort', 'customCategories', 'list', [], { when: { path: 'tools.sort.categoriesMode', equals: 'custom' } }),
    t('sort', 'hint', 'text', '', { when: { path: 'tools.sort.categoriesMode', equals: 'auto' } }),
    t('sort', 'allowOther', 'bool', true),
    t('sort', 'template', 'text', '{category}/{year}', {}),
    t('sort', 'keepName', 'bool', true),
    t('sort', 'mode', 'select', 'copy', { options: opts('copy', 'move'), basic: true }),
    t('sort', 'unknown', 'text', '_Unsorted'),
    t('sort', 'ocr', 'bool', true, { advanced: true }),
    t('sort', 'landmarks', 'bool', true, { advanced: true }),
    t('sort', 'maxTags', 'int', 8, { min: 1, max: 20, step: 1, advanced: true }),
    t('sort', 'includeFilename', 'bool', false, { advanced: true }),
    t('sort', 'geocode', 'bool', false),
    t('sort', 'imageMaxSide', 'int', 512, { min: 128, max: 2048, step: 64, unit: 'px', inherits: 'ai.imageMaxSide' }),
    t('sort', 'sheetFrames', 'int', 4, { min: 1, max: 9, step: 1, inherits: 'ai.sheetFrames' }),
    t('sort', 'batchSize', 'int', 40, { min: 5, max: 120, step: 5, inherits: 'ai.batchSize' }),
    t('sort', 'recursive', 'bool', true, { inherits: 'scan.recursive' }),
  ],
  persons: [
    t('persons', 'detector', 'select', 'ssd', { options: opts('ssd', 'tiny', 'customModel') }),
    t('persons', 'modelDir', 'text', '', { when: { path: 'tools.persons.detector', equals: 'customModel' } }),
    t('persons', 'minScore', 'float', 0.6, { min: 0.1, max: 0.99, step: 0.05 }),
    t('persons', 'inputSize', 'int', 416, { min: 128, max: 608, step: 32, advanced: true, when: { path: 'tools.persons.detector', equals: 'tiny' } }),
    t('persons', 'threshold', 'float', 0.5, { min: 0.3, max: 0.8, step: 0.01 }),
    t('persons', 'minFaces', 'int', 1, { min: 1, max: 50, step: 1 }),
    t('persons', 'minFacePx', 'int', 40, { min: 16, max: 300, step: 4, advanced: true }),
    t('persons', 'videoFrames', 'int', 8, { min: 1, max: 60, step: 1 }),
    t('persons', 'keepNamed', 'bool', true),
    t('persons', 'speechNames', 'bool', false),
    t('persons', 'useLlmNames', 'bool', true, { when: { path: 'tools.persons.speechNames' } }),
    t('persons', 'speechWindow', 'float', 4, { min: 0.5, max: 30, step: 0.5, unit: 's', when: { path: 'tools.persons.speechNames' } }),
    t('persons', 'maxAudioSeconds', 'int', 600, { min: 30, max: 7200, step: 30, unit: 's', when: { path: 'tools.persons.speechNames' } }),
    t('persons', 'overwriteNames', 'bool', false, { when: { path: 'tools.persons.speechNames' } }),
    t('persons', 'recursive', 'bool', true, { inherits: 'scan.recursive' }),
  ],
  intro: [
    t('intro', 'mode', 'select', 'series', { options: opts('series', 'single') }),
    t('intro', 'window', 'int', 180, { min: 20, max: 900, step: 10, unit: 's' }),
    t('intro', 'interval', 'float', 1, { min: 0.25, max: 5, step: 0.25, unit: 's' }),
    t('intro', 'maxDistance', 'int', 10, { min: 0, max: 32, step: 1 }),
    t('intro', 'minIntro', 'float', 4, { min: 1, max: 120, step: 1, unit: 's' }),
    t('intro', 'maxIntro', 'float', 120, { min: 5, max: 600, step: 5, unit: 's' }),
    t('intro', 'minSupport', 'float', 50, { min: 10, max: 100, step: 5, unit: '%', when: { path: 'tools.intro.mode', equals: 'series' } }),
    t('intro', 'blackLuma', 'float', 24, { min: 1, max: 80, step: 1, when: { path: 'tools.intro.mode', equals: 'single' } }),
    t('intro', 'cutMode', 'select', 'copy', { options: opts('copy', 'reencode') }),
    t('intro', 'crf', 'int', 18, { min: 10, max: 35, step: 1, when: { path: 'tools.intro.cutMode', equals: 'reencode' } }),
    t('intro', 'suffix', 'text', '_nointro', { basic: true }),
  ],
  montage: [
    t('montage', 'targetSeconds', 'int', 60, { min: 5, max: 1800, step: 5, unit: 's' }),
    t('montage', 'imageSeconds', 'float', 3, { min: 0.5, max: 15, step: 0.5, unit: 's' }),
    t('montage', 'clipMaxSeconds', 'float', 6, { min: 1, max: 120, step: 1, unit: 's' }),
    t('montage', 'useAi', 'bool', true),
    t('montage', 'maxCandidates', 'int', 80, { min: 5, max: 300, step: 5 }),
    t('montage', 'chronological', 'bool', false),
    t('montage', 'format', 'select', '1920x1080', { options: opts('1920x1080', '1280x720', '1080x1920', '1080x1080', '1440x1080', '3840x2160') }),
    t('montage', 'fps', 'int', 30, { min: 15, max: 60, step: 1 }),
    t('montage', 'transition', 'float', 0.5, { min: 0, max: 3, step: 0.1, unit: 's' }),
    t('montage', 'audio', 'select', 'original', { options: opts('none', 'original', 'music'), basic: true }),
    t('montage', 'crf', 'int', 20, { min: 12, max: 35, step: 1, advanced: true }),
    t('montage', 'renderer', 'select', 'auto', { options: opts('auto', 'ffmpeg', 'webview'), inherits: 'video.decoder' }),
  ],
  maintenance: [
    t('maintenance', 'decode', 'bool', true),
    t('maintenance', 'extension', 'bool', true),
    t('maintenance', 'empty', 'bool', true),
    t('maintenance', 'dates', 'bool', true),
    t('maintenance', 'gps', 'bool', false),
    t('maintenance', 'deepVideo', 'bool', false),
    t('maintenance', 'dateToleranceH', 'float', 24, { min: 0, max: 8760, step: 1, unit: 'h', advanced: true }),
    t('maintenance', 'replaceOriginals', 'bool', false, { basic: true }),
    t('maintenance', 'suffix', 'text', '_repaired'),
    t('maintenance', 'xmp', 'bool', false),
  ],
  quality: [
    t('quality', 'sharpnessMax', 'float', 60, { min: 1, max: 500, step: 1 }),
    t('quality', 'darkMax', 'float', 35, { min: 0, max: 128, step: 1 }),
    t('quality', 'brightMin', 'float', 235, { min: 128, max: 255, step: 1 }),
    t('quality', 'minMegapixels', 'float', 0, { min: 0, max: 24, step: 0.1, unit: 'MP' }),
  ],
  rename: [
    t('rename', 'pattern', 'text', '{date}_{time}_{counter}'),
    t('rename', 'start', 'int', 1, { min: 0, max: 100000, step: 1 }),
    t('rename', 'pad', 'int', 4, { min: 1, max: 8, step: 1 }),
    t('rename', 'order', 'select', 'date', { options: opts('date', 'name', 'none') }),
    t('rename', 'unknown', 'text', 'unknown'),
  ],
  privacy: [
    t('privacy', 'gpsOnly', 'bool', false),
    t('privacy', 'keepIcc', 'bool', true),
    t('privacy', 'asCopy', 'bool', true, { basic: true }),
  ],

  bgremove: [
    t('bgremove', 'engine', 'select', 'onnx', { options: opts('onnx', 'comfyui', 'replicate', 'fal') }),
    t('bgremove', 'provider', 'provider', '', { engineFrom: 'tools.bgremove.engine', when: { path: 'tools.bgremove.engine', in: CLOUD } }),
    t('bgremove', 'refine', 'select', 'tta', { options: opts('none', 'tta'), when: { path: 'tools.bgremove.engine', equals: 'onnx' } }),
    t('bgremove', 'threshold', 'float', 0.05, { min: 0, max: 0.9, step: 0.05, advanced: true }),
    t('bgremove', 'feather', 'float', 1, { min: 0, max: 12, step: 0.5, unit: 'px' }),
    t('bgremove', 'background', 'select', 'transparent', { options: opts('transparent', 'color', 'blur'), basic: true }),
    t('bgremove', 'bgColor', 'color', '#ffffff', { basic: true, when: { path: 'tools.bgremove.background', equals: 'color' } }),
    t('bgremove', 'format', 'select', 'png', { options: opts('png', 'webp', 'jpg'), basic: true }),
    t('bgremove', 'suffix', 'text', '_nobg'),
    ...customDefs('bgremove', true),
  ],
  upscale: [
    t('upscale', 'engine', 'select', 'esrgan', { options: opts('esrgan', 'classic', 'comfyui', 'replicate', 'fal') }),
    t('upscale', 'provider', 'provider', '', { engineFrom: 'tools.upscale.engine', when: { path: 'tools.upscale.engine', in: CLOUD } }),
    t('upscale', 'factor', 'select', '2', { options: opts('2', '3', '4'), basic: true }),
    t('upscale', 'maxInput', 'int', 1200, { min: 256, max: 4096, step: 64, unit: 'px', when: { path: 'tools.upscale.engine', equals: 'esrgan' } }),
    t('upscale', 'tile', 'int', 192, { min: 64, max: 512, step: 32, unit: 'px', advanced: true, when: { path: 'tools.upscale.engine', equals: 'esrgan' } }),
    t('upscale', 'sharpen', 'float', 0, { min: 0, max: 2, step: 0.1 }),
    t('upscale', 'format', 'select', 'png', { options: opts('png', 'jpg', 'webp'), basic: true }),
    t('upscale', 'quality', 'int', 92, { min: 60, max: 100, step: 1, advanced: true, when: { path: 'tools.upscale.format', in: ['jpg', 'webp'] } }),
    t('upscale', 'suffix', 'text', '_upscaled'),
    ...customDefs('upscale', true),
  ],
  img2video: [
    t('img2video', 'engine', 'select', 'kenburns', { options: opts('kenburns', 'comfyui', 'replicate', 'fal') }),
    t('img2video', 'provider', 'provider', '', { engineFrom: 'tools.img2video.engine', when: { path: 'tools.img2video.engine', in: CLOUD } }),
    t('img2video', 'prompt', 'text', '', { basic: true, when: { path: 'tools.img2video.engine', in: CLOUD } }),
    t('img2video', 'motion', 'select', 'auto', { options: opts('auto', 'zoomIn', 'zoomOut', 'panLeft', 'panRight', 'panUp', 'panDown'), basic: true, when: { path: 'tools.img2video.engine', equals: 'kenburns' } }),
    t('img2video', 'seconds', 'float', 6, { min: 2, max: 30, step: 0.5, unit: 's' }),
    t('img2video', 'intensity', 'float', 0.15, { min: 0.02, max: 0.5, step: 0.01, when: { path: 'tools.img2video.engine', equals: 'kenburns' } }),
    t('img2video', 'format', 'select', '1920x1080', { options: opts('source', '1280x720', '1920x1080', '1080x1920', '1080x1080', '3840x2160') }),
    t('img2video', 'fps', 'int', 30, { min: 12, max: 60, step: 1 }),
    t('img2video', 'bitrate', 'int', 8, { min: 1, max: 60, step: 1, unit: 'Mbit/s', advanced: true, when: { path: 'tools.img2video.engine', equals: 'kenburns' } }),
    t('img2video', 'easing', 'select', 'ease', { options: opts('linear', 'ease'), advanced: true, when: { path: 'tools.img2video.engine', equals: 'kenburns' } }),
    t('img2video', 'motionBucket', 'int', 127, { min: 1, max: 255, step: 1, advanced: true, when: { path: 'tools.img2video.engine', equals: 'comfyui' } }),
    t('img2video', 'suffix', 'text', '_video'),
    ...customDefs('img2video', false),
  ],
  editor: [
    t('editor', 'engine', 'select', 'comfyui', { options: opts('comfyui', 'openai', 'replicate', 'fal') }),
    t('editor', 'provider', 'provider', '', { engineFrom: 'tools.editor.engine', basic: true }),
    t('editor', 'strength', 'float', 0.6, { min: 0.05, max: 1, step: 0.05, when: { path: 'tools.editor.engine', equals: 'comfyui' } }),
    t('editor', 'steps', 'int', 25, { min: 4, max: 80, step: 1, when: { path: 'tools.editor.engine', equals: 'comfyui' } }),
    t('editor', 'cfg', 'float', 6, { min: 1, max: 15, step: 0.5, advanced: true, when: { path: 'tools.editor.engine', equals: 'comfyui' } }),
    t('editor', 'negative', 'text', 'blurry, low quality, artifacts, watermark', { advanced: true, when: { path: 'tools.editor.engine', equals: 'comfyui' } }),
    t('editor', 'size', 'select', 'auto', { options: opts('auto', '1024x1024', '1536x1024', '1024x1536'), when: { path: 'tools.editor.engine', equals: 'openai' } }),
    t('editor', 'maxSide', 'int', 1536, { min: 512, max: 4096, step: 64, unit: 'px', advanced: true }),
    t('editor', 'format', 'select', 'png', { options: opts('png', 'jpg', 'webp'), basic: true }),
    t('editor', 'suffix', 'text', '_edit'),
    t('editor', 'checkpoint', 'text', 'sd_xl_base_1.0.safetensors', { custom: true, when: { path: 'tools.editor.engine', equals: 'comfyui' } }),
    ...customDefs('editor', false),
  ],
  cover: [
    t('cover', 'picker', 'select', 'local', { options: opts('local', 'ai'), basic: true }),
    t('cover', 'candidates', 'int', 16, { min: 4, max: 48, step: 1 }),
    t('cover', 'hint', 'text', '', { basic: true, when: { path: 'tools.cover.picker', equals: 'ai' } }),
    t('cover', 'faces', 'bool', true, { when: { path: 'tools.cover.picker', equals: 'local' } }),
    t('cover', 'enhance', 'select', 'none', { options: opts('none', 'sharpen', 'esrgan', 'ai'), basic: true }),
    t('cover', 'prompt', 'text', 'Make this video thumbnail more vivid and crisp, keep the content unchanged', { when: { path: 'tools.cover.enhance', equals: 'ai' } }),
    t('cover', 'embed', 'bool', true),
    t('cover', 'quality', 'int', 90, { min: 60, max: 100, step: 1, advanced: true }),
    t('cover', 'suffix', 'text', '_cover', { when: { path: 'tools.cover.embed' } }),
    t('cover', 'skipStart', 'float', 5, { min: 0, max: 40, step: 1, unit: '%', inherits: 'video.skipStart' }),
    t('cover', 'skipEnd', 'float', 5, { min: 0, max: 40, step: 1, unit: '%', inherits: 'video.skipEnd' }),
  ],
};

export const TOOL_SETTINGS: Record<string, SettingDef[]> = Object.fromEntries(
  Object.entries(TOOL_SETTINGS_BASE).map(([tool, defs]) => [tool, tool in ULTRA_FAST ? [t(tool, 'ultraFast', 'bool', ULTRA_FAST[tool], { hidden: true }), ...defs] : defs]),
);

/**
 * Simple mode of the generative tools: four presets from fast to best quality.
 * A preset is "active" while all of its values match the current settings.
 */
export const QUALITY_PRESETS = ['fast', 'balanced', 'quality', 'max'] as const;
export const TOOL_PRESETS: Record<string, Record<(typeof QUALITY_PRESETS)[number], Record<string, unknown>>> = {
  bgremove: {
    fast: { engine: 'onnx', refine: 'none', feather: 0, threshold: 0 },
    balanced: { engine: 'onnx', refine: 'none', feather: 1, threshold: 0.05 },
    quality: { engine: 'onnx', refine: 'tta', feather: 1, threshold: 0.05 },
    max: { engine: 'onnx', refine: 'tta', feather: 2, threshold: 0.15 },
  },
  upscale: {
    fast: { engine: 'classic', factor: '2', sharpen: 0.6 },
    balanced: { engine: 'esrgan', factor: '2', maxInput: 1200, tile: 192, sharpen: 0 },
    quality: { engine: 'esrgan', factor: '4', maxInput: 1600, tile: 192, sharpen: 0 },
    max: { engine: 'esrgan', factor: '4', maxInput: 3000, tile: 256, sharpen: 0.2 },
  },
  img2video: {
    fast: { engine: 'kenburns', format: '1280x720', fps: 24, seconds: 4, bitrate: 4 },
    balanced: { engine: 'kenburns', format: '1920x1080', fps: 30, seconds: 6, bitrate: 8 },
    quality: { engine: 'kenburns', format: 'source', fps: 60, seconds: 8, bitrate: 16 },
    max: { engine: 'kenburns', format: '3840x2160', fps: 60, seconds: 10, bitrate: 40 },
  },
  editor: {
    fast: { steps: 12, strength: 0.45, cfg: 5, maxSide: 1024 },
    balanced: { steps: 25, strength: 0.6, cfg: 6, maxSide: 1536 },
    quality: { steps: 35, strength: 0.65, cfg: 6.5, maxSide: 2048 },
    max: { steps: 50, strength: 0.7, cfg: 7, maxSide: 3072 },
  },
  cover: {
    fast: { picker: 'local', candidates: 8, enhance: 'none' },
    balanced: { picker: 'local', candidates: 16, enhance: 'sharpen' },
    quality: { picker: 'ai', candidates: 24, enhance: 'sharpen' },
    max: { picker: 'ai', candidates: 36, enhance: 'esrgan' },
  },
};

/**
 * Simple mode of the other tools: a few ready-made setups named after what they
 * are for (not a quality scale). The `recommended` one is what the global simple
 * mode applies; like the quality presets, a preset is "active" while all of its
 * values match. Labels: `presets.<tool>.<id>.title` / `.desc`.
 */
export interface UsePreset {
  id: string;
  icon: string;
  recommended?: boolean;
  values: Record<string, unknown>;
}
export const TOOL_USE_PRESETS: Record<string, UsePreset[]> = {
  duplicates: [
    { id: 'exact', icon: 'content_copy', values: { exactOnly: true, aiVerify: false } },
    { id: 'similar', icon: 'photo_library', recommended: true, values: { exactOnly: false, algorithm: 'phash', imageMaxDistance: 6, rotationInvariant: false, aspectTolerance: 3, videoMaxDistance: 10, videoMinMatch: 70, aiVerify: false } },
    { id: 'edited', icon: 'auto_fix_high', values: { exactOnly: false, algorithm: 'combined', imageMaxDistance: 10, rotationInvariant: true, aspectTolerance: 10, videoMaxDistance: 14, videoMinMatch: 55, aiVerify: true } },
  ],
  sort: [
    { id: 'byDate', icon: 'calendar_month', values: { useAi: false, categoriesMode: 'none', template: '{year}/{month}', geocode: false } },
    { id: 'byTopic', icon: 'category', recommended: true, values: { useAi: true, categoriesMode: 'auto', categoryCount: 12, template: '{category}/{year}', ocr: true, landmarks: true, maxTags: 8, geocode: false } },
    { id: 'byPlace', icon: 'travel_explore', values: { useAi: true, categoriesMode: 'auto', categoryCount: 24, template: '{country}/{place}/{year}', ocr: true, landmarks: true, maxTags: 12, geocode: true } },
  ],
  persons: [
    { id: 'quick', icon: 'bolt', values: { detector: 'tiny', minScore: 0.6, videoFrames: 4, speechNames: false } },
    { id: 'standard', icon: 'face', recommended: true, values: { detector: 'ssd', minScore: 0.6, videoFrames: 8, speechNames: false } },
    { id: 'thorough', icon: 'record_voice_over', values: { detector: 'ssd', minScore: 0.5, videoFrames: 20, speechNames: true } },
  ],
  intro: [
    { id: 'series', icon: 'video_library', recommended: true, values: { mode: 'series', interval: 1, cutMode: 'copy' } },
    { id: 'single', icon: 'movie', values: { mode: 'single', interval: 1, cutMode: 'copy' } },
    { id: 'exact', icon: 'content_cut', values: { mode: 'series', interval: 0.5, cutMode: 'reencode', crf: 18 } },
  ],
  montage: [
    { id: 'social', icon: 'smartphone', values: { targetSeconds: 30, format: '1080x1920', fps: 30, imageSeconds: 2, clipMaxSeconds: 4, transition: 0.3, chronological: false } },
    { id: 'recap', icon: 'movie', recommended: true, values: { targetSeconds: 60, format: '1920x1080', fps: 30, imageSeconds: 3, clipMaxSeconds: 6, transition: 0.5, chronological: false } },
    { id: 'film', icon: 'theaters', values: { targetSeconds: 300, format: '3840x2160', fps: 30, imageSeconds: 4, clipMaxSeconds: 10, transition: 0.8, chronological: true } },
  ],
  maintenance: [
    { id: 'quick', icon: 'bolt', values: { decode: false, extension: true, empty: true, dates: true, gps: false, deepVideo: false } },
    { id: 'standard', icon: 'build', recommended: true, values: { decode: true, extension: true, empty: true, dates: true, gps: false, deepVideo: false } },
    { id: 'deep', icon: 'manage_search', values: { decode: true, extension: true, empty: true, dates: true, gps: true, deepVideo: true } },
  ],
  quality: [
    { id: 'lenient', icon: 'sentiment_satisfied', values: { sharpnessMax: 30, darkMax: 20, brightMin: 245, minMegapixels: 0 } },
    { id: 'balanced', icon: 'balance', recommended: true, values: { sharpnessMax: 60, darkMax: 35, brightMin: 235, minMegapixels: 0 } },
    { id: 'strict', icon: 'filter_alt', values: { sharpnessMax: 120, darkMax: 50, brightMin: 225, minMegapixels: 2 } },
  ],
  rename: [
    { id: 'dateTime', icon: 'schedule', recommended: true, values: { pattern: '{date}_{time}_{counter}', order: 'date', pad: 4 } },
    { id: 'datePrefix', icon: 'label', values: { pattern: '{date}_{name}', order: 'date' } },
    { id: 'monthly', icon: 'calendar_month', values: { pattern: '{year}-{month}_{counter}', order: 'date', pad: 3 } },
  ],
  privacy: [
    { id: 'location', icon: 'location_off', values: { gpsOnly: true, keepIcc: true } },
    { id: 'all', icon: 'shield', recommended: true, values: { gpsOnly: false, keepIcc: true } },
    { id: 'max', icon: 'security', values: { gpsOnly: false, keepIcc: false } },
  ],
};

/**
 * Token-efficiency profiles. Each one is a preset for the manual values below;
 * "manual" keeps whatever the user set. Changing any of these values by hand
 * switches the profile to "manual".
 */
export const AI_PROFILES = ['extreme', 'fast', 'balanced', 'thorough', 'manual'] as const;
export type AiProfile = (typeof AI_PROFILES)[number];
export const PROFILE_VALUES: Record<Exclude<AiProfile, 'manual'>, Record<string, unknown>> = {
  extreme: { 'ai.imageMaxSide': 256, 'ai.jpegQuality': 50, 'ai.sheetFrames': 2, 'ai.batchSize': 100, 'video.frames': 6, 'tools.sort.maxTags': 4, 'tools.sort.ocr': false, 'tools.sort.landmarks': false },
  fast: { 'ai.imageMaxSide': 384, 'ai.jpegQuality': 60, 'ai.sheetFrames': 3, 'ai.batchSize': 60, 'video.frames': 8, 'tools.sort.maxTags': 6, 'tools.sort.ocr': false, 'tools.sort.landmarks': true },
  balanced: { 'ai.imageMaxSide': 512, 'ai.jpegQuality': 70, 'ai.sheetFrames': 4, 'ai.batchSize': 40, 'video.frames': 12, 'tools.sort.maxTags': 8, 'tools.sort.ocr': true, 'tools.sort.landmarks': true },
  thorough: { 'ai.imageMaxSide': 1024, 'ai.jpegQuality': 85, 'ai.sheetFrames': 9, 'ai.batchSize': 15, 'video.frames': 24, 'tools.sort.maxTags': 15, 'tools.sort.ocr': true, 'tools.sort.landmarks': true },
};
export const PROFILE_KEYS = Object.keys(PROFILE_VALUES.balanced);

export const ALL_DEFS: SettingDef[] = [...GLOBAL, ...Object.values(TOOL_SETTINGS).flat()];

/** Permissions – each one opt-in. Order = display order. */
export const PERMISSIONS = [
  'network',
  'remoteAi',
  'lanDiscovery',
  'sendImages',
  'sendAudio',
  'sendFilenames',
  'sendGps',
  'internetLookup',
  'modifyFiles',
  'deleteFiles',
] as const;
export type Permission = (typeof PERMISSIONS)[number];

export interface ProviderConfig {
  id: string;
  name: string;
  kind: 'openai' | 'ollama' | 'anthropic' | 'whispercpp' | 'comfyui' | 'replicate' | 'fal' | 'ondevice';
  baseUrl: string;
  model: string;
  visionModel: string;
  sttModel: string;
  jsonMode: boolean;
  imageDetail: 'low' | 'high' | 'auto';
  timeoutS: number;
  /** USD per 1M tokens – only for the cost estimate. */
  priceIn: number;
  priceOut: number;
  preset?: string;
}

/** Ready-made connection presets. Users can add any OpenAI-compatible endpoint. */
export const PROVIDER_PRESETS: (Partial<ProviderConfig> & { preset: string; needsKey: boolean; local: boolean })[] = [
  { preset: 'ollama', name: 'Ollama', kind: 'ollama', baseUrl: 'http://127.0.0.1:11434', needsKey: false, local: true },
  { preset: 'omlx', name: 'oMLX (Apple Silicon)', kind: 'openai', baseUrl: 'http://127.0.0.1:1060/v1', needsKey: true, local: true },
  { preset: 'lmstudio', name: 'LM Studio (GGUF/MLX)', kind: 'openai', baseUrl: 'http://127.0.0.1:1234/v1', needsKey: false, local: true },
  { preset: 'mlx', name: 'MLX server (mlx_lm / mlx-vlm)', kind: 'openai', baseUrl: 'http://127.0.0.1:8080/v1', needsKey: false, local: true },
  { preset: 'llamacpp', name: 'llama.cpp server', kind: 'openai', baseUrl: 'http://127.0.0.1:8080/v1', needsKey: false, local: true },
  { preset: 'vllm', name: 'vLLM / LocalAI / Jan', kind: 'openai', baseUrl: 'http://127.0.0.1:8000/v1', needsKey: false, local: true },
  { preset: 'whispercpp', name: 'whisper.cpp server', kind: 'whispercpp', baseUrl: 'http://127.0.0.1:8081', needsKey: false, local: true },
  { preset: 'openai', name: 'OpenAI', kind: 'openai', baseUrl: 'https://api.openai.com/v1', needsKey: true, local: false },
  { preset: 'anthropic', name: 'Anthropic Claude', kind: 'anthropic', baseUrl: 'https://api.anthropic.com', model: 'claude-haiku-5-5', needsKey: true, local: false },
  { preset: 'gemini', name: 'Google Gemini', kind: 'openai', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, local: false },
  { preset: 'mistral', name: 'Mistral AI', kind: 'openai', baseUrl: 'https://api.mistral.ai/v1', needsKey: true, local: false },
  { preset: 'openrouter', name: 'OpenRouter', kind: 'openai', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, local: false },
  { preset: 'groq', name: 'Groq', kind: 'openai', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, local: false },
  { preset: 'azure', name: 'Azure OpenAI', kind: 'openai', baseUrl: 'https://<resource>.openai.azure.com/openai/deployments/<deployment>', needsKey: true, local: false },
  { preset: 'comfyui', name: 'ComfyUI (Bild/Video)', kind: 'comfyui', baseUrl: 'http://127.0.0.1:8188', needsKey: false, local: true },
  { preset: 'replicate', name: 'Replicate (Bild/Video)', kind: 'replicate', baseUrl: 'https://api.replicate.com/v1', needsKey: true, local: false },
  { preset: 'fal', name: 'fal.ai (Bild/Video)', kind: 'fal', baseUrl: 'https://queue.fal.run', needsKey: true, local: false },
  { preset: 'custom', name: 'OpenAI-compatible', kind: 'openai', baseUrl: 'https://', needsKey: true, local: false },
];

export function defaultSettings(): Record<string, any> {
  const s: Record<string, any> = {
    version: 1,
    onboarded: false,
    tourSeen: {},
    lastSources: [],
    /** When on, profile, tool presets and overrides are the balanced simple set and roles follow the connections. */
    simpleMode: false,
    ai: { mode: 'local', profile: 'balanced', providers: [], localProvider: '', localProvider2: '', remoteProvider: '', sttProvider: '', sharedModels: [] as { name: string; path: string; uri: string }[] },
    permissions: Object.fromEntries(PERMISSIONS.map((p) => [p, false])),
    overrides: {} as Record<string, boolean>,
    toolModes: {} as Record<string, 'simple' | 'advanced' | 'custom'>,
  };
  for (const d of ALL_DEFS) setPath(s, d.path, structuredClone(d.default));
  return s;
}

export function getPath(obj: any, path: string): any {
  return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
}

export function setPath(obj: any, path: string, value: unknown): void {
  const keys = path.split('.');
  let o = obj;
  for (const k of keys.slice(0, -1)) {
    if (typeof o[k] !== 'object' || o[k] === null) o[k] = {};
    o = o[k];
  }
  o[keys[keys.length - 1]] = value;
}

/** Deep merge of stored settings over defaults (new settings get their defaults). */
export function mergeDefaults(stored: any, defaults: any): any {
  if (Array.isArray(defaults) || typeof defaults !== 'object' || defaults === null) return stored === undefined ? defaults : stored;
  const out: any = { ...defaults };
  for (const [k, v] of Object.entries(stored ?? {})) out[k] = k in defaults ? mergeDefaults(v, defaults[k]) : v;
  return out;
}

/**
 * Effective value of a setting: an inheriting tool setting follows its global
 * counterpart unless the user explicitly overrode it for this tool.
 */
export function effective(settings: any, def: SettingDef): any {
  if (def.inherits && !settings.overrides?.[def.path]) return getPath(settings, def.inherits);
  return getPath(settings, def.path);
}

/** Evaluates a setting's `when` condition against the current settings. */
export function isVisible(d: SettingDef, values: any = settingsRef()): boolean {
  if (!d.when) return true;
  const v = getPath(values, d.when.path);
  if (d.when.in) return d.when.in.includes(v);
  return d.when.equals === undefined ? !!v : v === d.when.equals;
}
let settingsRef: () => any = () => ({});
/** The settings store registers itself here so `isVisible` can be used without arguments. */
export const bindSettingsRef = (fn: () => any) => (settingsRef = fn);

export function toolValues(settings: any, tool: string): Record<string, any> {
  const out: Record<string, any> = {};
  for (const d of TOOL_SETTINGS[tool] ?? []) out[d.path.split('.').pop()!] = effective(settings, d);
  return out;
}
