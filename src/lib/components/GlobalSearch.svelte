<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { onMount, tick } from 'svelte';
  import { nav, type Page } from '../stores/nav.svelte';
  import Icon from './Icon.svelte';
  import { t } from '../i18n/index.svelte';
  import AiTag from './AiTag.svelte';

  let query = $state('');
  let open = $state(false);
  let selectedIndex = $state(0);
  let inputRef = $state<HTMLInputElement | null>(null);

  interface SearchItem {
    id: string;
    type: 'tool' | 'setting' | 'system';
    title: string;
    subtitle: string;
    icon: string;
    page: Page;
    tab?: string;
    tier?: 'none' | 'enhanced' | 'required';
    keywords?: string;
  }

  // Pre-indexed items. Titles/subtitles are i18n keys (translated at render and search time);
  // `keywords` are technical terms that should match in every language.
  const TOOLS: SearchItem[] = [
    { id: 'duplicates', type: 'tool', title: 'tools.duplicates.title', subtitle: 'tools.duplicates.short', icon: 'content_copy', page: 'duplicates', tier: 'none' },
    { id: 'rename', type: 'tool', title: 'tools.rename.title', subtitle: 'tools.rename.short', icon: 'drive_file_rename_outline', page: 'rename', tier: 'none' },
    { id: 'privacy', type: 'tool', title: 'tools.privacy.title', subtitle: 'tools.privacy.short', icon: 'location_off', page: 'privacy', tier: 'none' },
    { id: 'maintenance', type: 'tool', title: 'tools.maintenance.title', subtitle: 'tools.maintenance.short', icon: 'healing', page: 'maintenance', tier: 'none' },
    { id: 'storage', type: 'tool', title: 'tools.storage.title', subtitle: 'tools.storage.short', icon: 'pie_chart', page: 'storage', tier: 'none' },
    { id: 'intro', type: 'tool', title: 'tools.intro.title', subtitle: 'tools.intro.short', icon: 'content_cut', page: 'intro', tier: 'none' },
    { id: 'sort', type: 'tool', title: 'tools.sort.title', subtitle: 'tools.sort.short', icon: 'auto_awesome_motion', page: 'sort', tier: 'enhanced' },
    { id: 'persons', type: 'tool', title: 'tools.persons.title', subtitle: 'tools.persons.short', icon: 'face', page: 'persons', tier: 'enhanced' },
    { id: 'montage', type: 'tool', title: 'tools.montage.title', subtitle: 'tools.montage.short', icon: 'movie_edit', page: 'montage', tier: 'enhanced' },
    { id: 'quality', type: 'tool', title: 'tools.quality.title', subtitle: 'tools.quality.short', icon: 'blur_on', page: 'quality', tier: 'enhanced' },
    { id: 'cover', type: 'tool', title: 'tools.cover.title', subtitle: 'tools.cover.short', icon: 'photo_frame', page: 'cover', tier: 'enhanced' },
    { id: 'bgremove', type: 'tool', title: 'tools.bgremove.title', subtitle: 'tools.bgremove.short', icon: 'background_replace', page: 'bgremove', tier: 'enhanced' },
    { id: 'upscale', type: 'tool', title: 'tools.upscale.title', subtitle: 'tools.upscale.short', icon: 'hd', page: 'upscale', tier: 'enhanced' },
    { id: 'img2video', type: 'tool', title: 'tools.img2video.title', subtitle: 'tools.img2video.short', icon: 'animated_images', page: 'img2video', tier: 'enhanced' },
    { id: 'redact', type: 'tool', title: 'tools.redact.title', subtitle: 'tools.redact.short', icon: 'shield_lock', page: 'redact', tier: 'enhanced' },
    { id: 'editor', type: 'tool', title: 'tools.editor.title', subtitle: 'tools.editor.short', icon: 'imagesearch_roller', page: 'editor', tier: 'required' },
    { id: 'library', type: 'tool', title: 'tools.library.title', subtitle: 'tools.library.short', icon: 'photo_library', page: 'library', tier: 'none' },
  ];

  const SETTINGS_SECTIONS: SearchItem[] = [
    { id: 's-general', type: 'setting', title: 'ui.settings.tabGeneral', subtitle: '', icon: 'palette', page: 'settings', tab: 'general', keywords: 'language theme accent animation sprache' },
    { id: 's-scan', type: 'setting', title: 'ui.settings.tabScan', subtitle: '', icon: 'folder_managed', page: 'settings', tab: 'scan', keywords: 'recursive hidden threads ordner' },
    { id: 's-video', type: 'setting', title: 'ui.settings.tabVideo', subtitle: '', icon: 'movie', page: 'settings', tab: 'video', keywords: 'decoder ffmpeg fps' },
    { id: 's-ai', type: 'setting', title: 'ui.settings.tabAi', subtitle: '', icon: 'neurology', page: 'settings', tab: 'ai', keywords: 'image size cache tokens double power' },
    { id: 's-files', type: 'setting', title: 'ui.settings.tabFiles', subtitle: '', icon: 'delete_sweep', page: 'settings', tab: 'files', keywords: 'trash papierkorb' },
    { id: 's-data', type: 'setting', title: 'ui.settings.tabData', subtitle: '', icon: 'database', page: 'settings', tab: 'data', keywords: 'cache index reset' },
    { id: 's-history', type: 'setting', title: 'ui.settings.tabHistory', subtitle: '', icon: 'history', page: 'settings', tab: 'history', keywords: 'undo' },
    { id: 's-providers', type: 'setting', title: 'page.ai', subtitle: '', icon: 'hub', page: 'ai', keywords: 'ollama omlx openai anthropic comfyui lm studio' },
    { id: 's-permissions', type: 'setting', title: 'page.permissions', subtitle: '', icon: 'shield', page: 'permissions', keywords: 'network gps location' },
  ];

  const ALL_ITEMS = [...TOOLS, ...SETTINGS_SECTIONS];

  const filtered = $derived.by(() => {
    const q = query.trim().toLowerCase();
    if (!q) return [];
    return ALL_ITEMS.filter((item) =>
      t(item.title).toLowerCase().includes(q) ||
      (item.subtitle && t(item.subtitle).toLowerCase().includes(q)) ||
      (item.keywords ?? '').includes(q) ||
      item.id.toLowerCase().includes(q)
    ).slice(0, 8);
  });

  $effect(() => {
    // Reset selected index when results change
    void filtered;
    selectedIndex = 0;
  });

  onMount(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        open = true;
        tick().then(() => inputRef?.focus());
      }
      // Esc is handled by the shared back stack (App), like Android Back.
    };
    window.addEventListener('keydown', handler);
    return () => window.removeEventListener('keydown', handler);
  });

  function selectItem(item: SearchItem) {
    open = false;
    query = '';
    nav.go(item.page, item.tab ?? '');
  }

  function handleKeydown(e: KeyboardEvent) {
    if (!filtered.length) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      selectedIndex = (selectedIndex + 1) % filtered.length;
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      selectedIndex = (selectedIndex - 1 + filtered.length) % filtered.length;
    } else if (e.key === 'Enter') {
      e.preventDefault();
      if (filtered[selectedIndex]) {
        selectItem(filtered[selectedIndex]);
      }
    }
  }

  $effect(() => {
    if (open) return layers.push('dialog', () => (open = false));
  });
</script>

<div class="search-container">
  <div class="search-input-box" class:focused={open}>
    <Icon name="search" size={18} />
    <input
      bind:this={inputRef}
      type="search"
      placeholder={t('ui.search.placeholder')}
      bind:value={query}
      onfocus={() => (open = true)}
      onkeydown={handleKeydown}
    />
    {#if query}
      <button class="clear-btn" type="button" aria-label={t('ui.search.clear')} onclick={() => (query = '')}>
        <Icon name="close" size={16} />
      </button>
    {:else}
      <kbd class="shortcut">⌘K</kbd>
    {/if}
  </div>

  {#if open && query.trim()}
    <!-- svelte-ignore a11y_click_events_have_key_events -->
    <!-- svelte-ignore a11y_no_static_element_interactions -->
    <div class="backdrop" onclick={() => (open = false)}></div>
    <div class="results-dropdown">
      {#if filtered.length}
        <div class="result-list">
          {#each filtered as item, i (item.id)}
            <button
              type="button"
              class="result-item"
              class:active={selectedIndex === i}
              onclick={() => selectItem(item)}
              onmouseenter={() => (selectedIndex = i)}
            >
              <div class="item-icon">
                <Icon name={item.icon} size={20} />
              </div>
              <div class="item-details">
                <div class="item-title">
                  <span>{t(item.title)}</span>
                  {#if item.tier}
                    <AiTag tier={item.tier} compact />
                  {/if}
                  {#if item.type === 'setting'}
                    <span class="badge subtle">{t('ui.search.setting')}</span>
                  {/if}
                </div>
                {#if item.subtitle}<div class="item-sub">{t(item.subtitle)}</div>{/if}
              </div>
              <span class="arrow">
                <Icon name="arrow_forward" size={16} />
              </span>
            </button>
          {/each}
        </div>
      {:else}
        <div class="no-results">
          <Icon name="search_off" size={24} />
          <span>{t('ui.search.none')}</span>
        </div>
      {/if}
    </div>
  {/if}
</div>

<style>
  .search-container {
    position: relative;
    max-width: 460px;
    width: 100%;
    margin: 0 12px;
  }

  @media (max-width: 599px) {
    .search-container {
      flex: 1 1 120px;
      min-width: 96px;
      margin: 0 4px;
    }
    .search-input-box {
      overflow: hidden;
    }
    .search-input-box .shortcut { display: none; }
    .search-input-box input {
      min-width: 0;
      width: 100%;
      overflow: hidden;
      white-space: nowrap;
      text-overflow: ellipsis;
    }
  }

  .search-input-box {
    display: flex;
    align-items: center;
    gap: 8px;
    height: 38px;
    padding: 0 12px;
    border-radius: 20px;
    background: var(--md-sys-color-surface-container, #f3edf7);
    color: var(--md-sys-color-on-surface, #1d1b20);
    border: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
    transition: all 0.2s ease;
  }

  .search-input-box.focused {
    border-color: var(--md-sys-color-primary, #6750a4);
    background: var(--md-sys-color-surface, #fff);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.1);
  }

  input {
    all: unset;
    flex: 1;
    font-size: 13px;
    color: inherit;
  }

  input::placeholder {
    color: var(--md-sys-color-on-surface-variant, #49454f);
    opacity: 0.7;
  }

  .clear-btn {
    all: unset;
    cursor: pointer;
    display: grid;
    place-items: center;
    opacity: 0.6;
  }
  .clear-btn:hover { opacity: 1; }

  .shortcut {
    font-size: 11px;
    font-family: inherit;
    font-weight: 600;
    padding: 2px 6px;
    border-radius: 6px;
    background: var(--md-sys-color-surface-variant, #e7e0ec);
    color: var(--md-sys-color-on-surface-variant, #49454f);
    border: 1px solid rgba(0, 0, 0, 0.08);
  }

  .backdrop {
    position: fixed;
    inset: 0;
    z-index: 99;
  }

  .results-dropdown {
    position: absolute;
    top: calc(100% + 6px);
    left: 0;
    right: 0;
    background: var(--md-sys-color-surface-container-high, #ece6f0);
    border-radius: 16px;
    box-shadow: 0 8px 24px rgba(0, 0, 0, 0.16);
    border: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
    overflow: hidden;
    z-index: 100;
    max-height: 420px;
    overflow-y: auto;
  }

  .result-list {
    display: flex;
    flex-direction: column;
    padding: 6px;
  }

  .result-item {
    all: unset;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 12px;
    border-radius: 12px;
    box-sizing: border-box;
    transition: background 0.15s ease;
  }

  .result-item:hover,
  .result-item.active {
    background: var(--md-sys-color-surface-container-highest, #e6e0e9);
  }

  .item-icon {
    width: 36px;
    height: 36px;
    border-radius: 10px;
    display: grid;
    place-items: center;
    background: var(--md-sys-color-surface, #fff);
    color: var(--md-sys-color-primary, #6750a4);
    flex-shrink: 0;
  }

  .item-details {
    flex: 1;
    min-width: 0;
  }

  .item-title {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 13.5px;
    font-weight: 600;
    margin-bottom: 2px;
    color: var(--md-sys-color-on-surface, #1d1b20);
  }

  .item-sub {
    font-size: 12px;
    color: var(--md-sys-color-on-surface-variant, #49454f);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .arrow {
    opacity: 0.4;
    transition: transform 0.15s ease;
  }
  .result-item:hover .arrow,
  .result-item.active .arrow {
    opacity: 1;
    transform: translateX(2px);
  }

  .badge.subtle {
    font-size: 10px;
    padding: 1px 6px;
    background: var(--md-sys-color-surface-variant, #e7e0ec);
    color: var(--md-sys-color-on-surface-variant, #49454f);
  }

  .no-results {
    display: flex;
    align-items: center;
    justify-content: center;
    gap: 10px;
    padding: 24px;
    font-size: 13px;
    color: var(--md-sys-color-on-surface-variant, #49454f);
  }
</style>
