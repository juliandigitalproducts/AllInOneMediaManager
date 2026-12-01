// SPDX-License-Identifier: GPL-3.0-or-later
// Copyright (C) 2026 Julian Digital Products
/**
 * AI Tagging and Tier definitions for AIOMM.
 *
 * Feature classification:
 * - 'none': (ohne KI) Purely algorithmic, works without any AI models.
 * - 'enhanced': (KI verbessert) Algorithmic base, enhanced when AI is configured.
 * - 'required': (KI erforderlich) Requires an active AI model (e.g. AI Image Editor).
 */

export type FeatureAiTier = 'none' | 'enhanced' | 'required';

export interface FeatureTierInfo {
  tier: FeatureAiTier;
  label: string;
  shortLabel: string;
  badgeClass: string;
  icon: string;
}

export const FEATURE_AI_TIERS: Record<string, FeatureAiTier> = {
  // (ohne KI)
  duplicates: 'none',
  rename: 'none',
  privacy: 'none',
  maintenance: 'none',
  storage: 'none',
  intro: 'none',
  videoeditor: 'none',
  'video-editor': 'none',

  // (KI verbessert)
  persons: 'enhanced',
  quality: 'enhanced',
  cover: 'enhanced',
  bgremove: 'enhanced',
  upscale: 'enhanced',
  img2video: 'enhanced',
  redact: 'enhanced',

  // (KI erforderlich) - ohne KI nicht lauffähig
  sort: 'required',
  montage: 'required',
  editor: 'required',

  // Neutral tools / info
  library: 'none',
};

export const AI_TIER_META: Record<FeatureAiTier, { label: string; badgeClass: string; icon: string }> = {
  none: {
    label: 'ui.aiTag.none', // i18n key
    badgeClass: 'ai-tag-none',
    icon: 'code',
  },
  enhanced: {
    label: 'ui.aiTag.enhanced', // i18n key
    badgeClass: 'ai-tag-enhanced',
    icon: 'auto_awesome',
  },
  required: {
    label: 'ui.aiTag.required', // i18n key
    badgeClass: 'ai-tag-required',
    icon: 'neurology',
  },
};

export function getFeatureAiTier(toolOrPage: string): FeatureAiTier {
  return FEATURE_AI_TIERS[toolOrPage] ?? 'none';
}

export function getFeatureAiMeta(toolOrPage: string): FeatureTierInfo {
  const tier = getFeatureAiTier(toolOrPage);
  const meta = AI_TIER_META[tier];
  return {
    tier,
    label: meta.label,
    shortLabel: meta.label,
    badgeClass: meta.badgeClass,
    icon: meta.icon,
  };
}

export type StartupAiTier = 1 | 2 | 3 | 4;

export interface StartupAiTierInfo {
  tier: StartupAiTier;
  mode: 'local' | 'remote' | 'off';
  titleKey: string;
  subtitleKey: string;
  descKey: string;
  badgeKey: string;
  icon: string;
}

export const STARTUP_AI_TIERS: StartupAiTierInfo[] = [
  {
    tier: 1,
    mode: 'local',
    titleKey: 'aiTier.tier1Title',
    subtitleKey: 'aiTier.tier1Subtitle',
    descKey: 'aiTier.tier1Desc',
    badgeKey: 'aiTier.tier1Badge',
    icon: 'devices',
  },
  {
    tier: 2,
    mode: 'local',
    titleKey: 'aiTier.tier2Title',
    subtitleKey: 'aiTier.tier2Subtitle',
    descKey: 'aiTier.tier2Desc',
    badgeKey: 'aiTier.tier2Badge',
    icon: 'dns',
  },
  {
    tier: 3,
    mode: 'remote',
    titleKey: 'aiTier.tier3Title',
    subtitleKey: 'aiTier.tier3Subtitle',
    descKey: 'aiTier.tier3Desc',
    badgeKey: 'aiTier.tier3Badge',
    icon: 'cloud',
  },
  {
    tier: 4,
    mode: 'off',
    titleKey: 'aiTier.tier4Title',
    subtitleKey: 'aiTier.tier4Subtitle',
    descKey: 'aiTier.tier4Desc',
    badgeKey: 'aiTier.tier4Badge',
    icon: 'power_settings_new',
  },
];
