<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { nav, type Page } from '../stores/nav.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { capabilities } from '../services/capabilities.svelte';
  import type { FeatureAiTier } from '../services/aiTier';
  import ModeSwitch from '../components/ModeSwitch.svelte';
  import Icon from '../components/Icon.svelte';
  import AiTag from '../components/AiTag.svelte';

  interface Tile {
    page: Page;
    icon: string;
    hero?: boolean;
    bg?: string;
    fg?: string;
    tier: FeatureAiTier;
    customTitle?: string;
  }

  // Group 1: Medien organisieren
  const ORGANISE: Tile[] = [
    { page: 'rename', icon: 'drive_file_rename_outline', tier: 'none', bg: 'var(--md-sys-color-secondary-container)', fg: 'var(--md-sys-color-on-secondary-container)' },
    { page: 'sort', icon: 'auto_awesome_motion', hero: true, tier: 'enhanced', bg: 'var(--md-sys-color-primary-container)', fg: 'var(--md-sys-color-on-primary-container)' },
    { page: 'duplicates', icon: 'content_copy', tier: 'none' },
    { page: 'persons', icon: 'face', tier: 'enhanced', bg: 'var(--md-sys-color-tertiary-container)', fg: 'var(--md-sys-color-on-tertiary-container)' },
    { page: 'library', icon: 'photo_library', tier: 'none', bg: 'var(--md-sys-color-secondary-container)', fg: 'var(--md-sys-color-on-secondary-container)' },
    { page: 'montage', icon: 'movie_edit', tier: 'enhanced' },
    { page: 'quality', icon: 'blur_on', tier: 'enhanced' },
    { page: 'intro', icon: 'theaters', tier: 'none' },
  ];

  // Group 2: Studio & Bearbeitung
  const STUDIO: Tile[] = [
    { page: 'videoeditor', icon: 'content_cut', hero: true, tier: 'none', customTitle: 'ui.shell.videoEditor' },
    { page: 'editor', icon: 'imagesearch_roller', tier: 'required', bg: 'var(--md-sys-color-primary-container)', fg: 'var(--md-sys-color-on-primary-container)' },
    { page: 'bgremove', icon: 'background_replace', tier: 'enhanced', bg: 'var(--md-sys-color-tertiary-container)', fg: 'var(--md-sys-color-on-tertiary-container)' },
    { page: 'upscale', icon: 'hd', tier: 'enhanced', bg: 'var(--md-sys-color-secondary-container)', fg: 'var(--md-sys-color-on-secondary-container)' },
    { page: 'img2video', icon: 'animated_images', tier: 'enhanced' },
    { page: 'cover', icon: 'photo_frame', tier: 'enhanced', bg: 'var(--md-sys-color-tertiary-container)', fg: 'var(--md-sys-color-on-tertiary-container)' },
  ];

  // Group 3: Bereinigung & Datenschutz
  const PRIVACY: Tile[] = [
    { page: 'privacy', icon: 'location_off', tier: 'none', bg: 'var(--md-sys-color-tertiary-container)', fg: 'var(--md-sys-color-on-tertiary-container)' },
    { page: 'redact', icon: 'shield_lock', hero: true, tier: 'enhanced', bg: 'var(--md-sys-color-primary-container)', fg: 'var(--md-sys-color-on-primary-container)' },
    { page: 'maintenance', icon: 'healing', tier: 'none', bg: 'var(--md-sys-color-secondary-container)', fg: 'var(--md-sys-color-on-secondary-container)' },
    { page: 'storage', icon: 'pie_chart', tier: 'none' },
  ];

  let stats = $state<Awaited<ReturnType<typeof api.overview>> | null>(null);

  onMount(() => {
    api.overview().then((s) => (stats = s)).catch(() => {});
  });

  async function openTile(tile: Tile) {
    const ok = await capabilities.verifyToolAccess(tile.page === 'videoeditor' ? 'intro' : tile.page);
    if (ok) {
      nav.go(tile.page);
    }
  }
</script>

<div class="page">
  {#if platform.info?.os === 'web'}
    <div class="notice info body-m">
      <Icon name="public" />
      <span>{t('web.banner')} <a href="../#download">{t('web.download')}</a></span>
    </div>
  {/if}

  <ModeSwitch />

  {#snippet grid(list: Tile[], offset: number)}
    {#each list as tile, i (tile.page)}
      <button
        class="tile rise"
        class:hero={tile.hero}
        style:--i={i + offset}
        style:--tile-bg={tile.bg}
        style:--tile-fg={tile.fg}
        onclick={() => openTile(tile)}
      >
        <div class="tile-top-row">
          <span class="tile-icon"><Icon name={tile.icon} /></span>
          <AiTag tier={tile.tier} compact />
        </div>
        <h3>{tile.customTitle ? t(tile.customTitle) : t(`tools.${tile.page}.title`)}</h3>
        <p>{t(`tools.${tile.page}.short`)}</p>
      </button>
    {/each}
  {/snippet}

  <!-- Section 1: Medien organisieren -->
  <h2 class="section-title"><Icon name="folder_managed" />{t('ui.nav.organise')}</h2>
  <section class="tiles" data-tour="tiles" aria-label={t('ui.nav.organise')}>
    {@render grid(ORGANISE, 0)}
  </section>

  <!-- Section 2: Studio & Bearbeitung -->
  <h2 class="section-title"><Icon name="palette" />{t('ui.nav.studio')}</h2>
  <section class="tiles" data-tour="studio" aria-label={t('ui.nav.studio')}>
    {@render grid(STUDIO, ORGANISE.length)}
  </section>

  <!-- Section 3: Bereinigung & Datenschutz -->
  <h2 class="section-title"><Icon name="shield" />{t('ui.nav.cleanup')}</h2>
  <section class="tiles" data-tour="privacy" aria-label={t('ui.nav.cleanup')}>
    {@render grid(PRIVACY, ORGANISE.length + STUDIO.length)}
  </section>

  <!-- Section 4: Bibliothek-Status -->
  <section class="card" data-tour="library-stats">
    <div class="card-head"><Icon name="insights" /><h2>{t('home.library')}</h2></div>
    {#if stats && stats.media > 0}
      <div class="row" style="gap: 24px; flex-wrap: wrap">
        {#each [['image', stats.images], ['movie', stats.videos], ['groups', stats.persons], ['auto_awesome', stats.analysed]] as [icon, n], i (i)}
          <div class="row">
            <Icon name={String(icon)} />
            <span class="title-l">{i18n.number(Number(n))}</span>
            <span class="muted body-s">{t(`home.stat${i}`)}</span>
          </div>
        {/each}
      </div>
    {:else}
      <p class="body-m muted" style="margin: 0">{t('home.emptyLibrary')}</p>
    {/if}
  </section>

  <footer class="row body-s muted" style="justify-content: center; gap: 16px; padding: 8px">
    <a href="#/imprint">{t('page.imprint')}</a>
    <a href="#/privacyPolicy">{t('page.privacyPolicy')}</a>
    <a href="#/permissions">{t('page.permissions')}</a>
    <a href="#/transfers">{t('page.transfers')}</a>
    <a href="#/licenses">{t('page.licenses')}</a>
  </footer>
</div>

<style>
  .tile-top-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
    width: 100%;
    margin-bottom: 8px;
  }
</style>
