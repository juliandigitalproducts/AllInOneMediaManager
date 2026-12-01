<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { settings } from '../stores/settings.svelte';
  import { nav } from '../stores/nav.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { dialogs } from '../stores/dialog.svelte';
  import { platform } from '../stores/platform.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import { GLOBAL, type SettingDef } from '../settings/schema';
  import ModeSwitch from '../components/ModeSwitch.svelte';
  import SettingsPanel from '../components/SettingsPanel.svelte';
  import Icon from '../components/Icon.svelte';

  const TABS = [
    { id: 'general', label: 'ui.settings.tabGeneral', icon: 'palette' },
    { id: 'scan', label: 'ui.settings.tabScan', icon: 'folder_managed' },
    { id: 'video', label: 'ui.settings.tabVideo', icon: 'movie' },
    { id: 'ai', label: 'ui.settings.tabAi', icon: 'neurology' },
    { id: 'files', label: 'ui.settings.tabFiles', icon: 'delete_sweep' },
    { id: 'data', label: 'ui.settings.tabData', icon: 'database' },
    { id: 'history', label: 'ui.settings.tabHistory', icon: 'history' },
  ] as const;

  type TabId = (typeof TABS)[number]['id'];

  let activeTab = $state<TabId>((nav.tab as TabId) || 'general');
  let searchQuery = $state('');
  let journal = $state<Awaited<ReturnType<typeof api.journal>>>([]);

  $effect(() => {
    if (nav.tab && TABS.some((tab) => tab.id === nav.tab)) {
      activeTab = nav.tab as TabId;
    }
  });

  onMount(async () => {
    journal = await api.journal().catch(() => []);
  });

  function selectTab(id: TabId) {
    activeTab = id;
    nav.go('settings', id);
  }

  // Filtered settings for live search
  const searchResults = $derived.by(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return [];
    return GLOBAL.filter((d) => {
      const label = t(`set.${d.id}.label`).toLowerCase();
      const help = t(`set.${d.id}.help`).toLowerCase();
      const path = d.path.toLowerCase();
      const sec = d.section.toLowerCase();
      return label.includes(q) || help.includes(q) || path.includes(q) || sec.includes(q);
    });
  });

  async function confirmThen(key: string, fn: () => Promise<unknown>) {
    const ok = await dialogs.ask({
      icon: 'warning',
      title: t(`data.${key}`),
      body: t(`data.${key}Body`),
      confirm: t('common.confirm'),
      cancel: t('common.cancel'),
    });
    if (!ok) return;
    try {
      await fn();
      toasts.show(t('common.done'), 'success');
    } catch (e) {
      toasts.error(e);
    }
  }

  function getDefsForTab(tab: TabId): SettingDef[] {
    if (tab === 'ai') {
      return GLOBAL.filter((d) => d.section === 'ai' || d.section === 'double');
    }
    return GLOBAL.filter((d) => d.section === tab);
  }
</script>

<div class="page">
  <ModeSwitch compact />

  <div class="settings-layout">
    <!-- Left Navigation / Sidebar on Desktop -->
    <aside class="settings-sidebar">
      <!-- Live Search Bar -->
      <div class="settings-search-box">
        <Icon name="search" size={20} />
        <input
          type="search"
          placeholder={t('ui.settings.filter')}
          bind:value={searchQuery}
          aria-label={t('ui.settings.searchAria')}
        />
        {#if searchQuery}
          <button type="button" class="clear-btn" onclick={() => (searchQuery = '')} aria-label={t('ui.settings.clearSearch')}>
            <Icon name="close" size={18} />
          </button>
        {/if}
      </div>

      <!-- Categorized Tabs Navigation -->
      <nav class="tabs-nav" aria-label={t('ui.settings.categories')}>
        {#each TABS as tab (tab.id)}
          <button
            type="button"
            class="tab-btn"
            class:active={!searchQuery.trim() && activeTab === tab.id}
            onclick={() => { searchQuery = ''; selectTab(tab.id); }}
          >
            <Icon name={tab.icon} size={18} />
            <span>{t(tab.label)}</span>
          </button>
        {/each}
        <div class="nav-divider"></div>
        <a class="tab-btn ext" href="#/ai">
          <Icon name="hub" size={18} />
          <span>{t('ui.settings.aiKeys')}</span>
        </a>
        <a class="tab-btn ext" href="#/permissions">
          <Icon name="shield" size={18} />
          <span>{t('ui.settings.permissions')}</span>
        </a>
      </nav>
    </aside>

    <!-- Main Content Panel -->
    <div class="settings-main">
      {#if searchQuery.trim()}
        <!-- Search Results View -->
        <section class="card">
          <div class="card-head">
            <Icon name="filter_list" />
            <h2>{t('ui.settings.results', { n: searchResults.length })}</h2>
          </div>
          {#if searchResults.length > 0}
            <p class="body-s muted" style="margin-top: 0">
              {t('ui.settings.hits', { q: searchQuery })}
            </p>
            <SettingsPanel defs={searchResults} />
          {:else}
            <div class="empty" style="padding: 24px 0">
              <Icon name="search_off" size={32} />
              <span>{t('ui.settings.noMatch', { q: searchQuery })}</span>
              <md-text-button onclick={() => (searchQuery = '')}>{t('ui.settings.resetFilter')}</md-text-button>
            </div>
          {/if}
        </section>
      {:else}
        <!-- Tab Content -->
        {#if activeTab === 'general'}
          <section class="card">
            <div class="card-head"><Icon name="palette" /><h2>{t('ui.settings.general')}</h2></div>
            <div class="notice info body-s" style="margin-bottom: 12px">
              <Icon name="account_tree" />
              <span>{t('bridge.globalExplain')}</span>
            </div>
            <SettingsPanel defs={getDefsForTab('general')} />
          </section>
        {:else if activeTab === 'scan'}
          <section class="card">
            <div class="card-head"><Icon name="folder_managed" /><h2>{t('ui.settings.scanTitle')}</h2></div>
            <p class="body-s muted" style="margin-top: 0">{t('ui.settings.scanDesc')}</p>
            <SettingsPanel defs={getDefsForTab('scan')} />
          </section>
        {:else if activeTab === 'video'}
          <section class="card">
            <div class="card-head"><Icon name="movie" /><h2>{t('ui.settings.videoTitle')}</h2></div>
            <div class="notice body-s" style="margin-bottom: 12px">
              <Icon name={platform.hasFfmpeg ? 'check_circle' : 'info'} />
              <span>
                {platform.hasFfmpeg
                  ? t('settings.ffmpegFound', { v: platform.info?.ffmpeg?.version ?? '' })
                  : t(platform.mobile ? 'settings.ffmpegMobile' : 'settings.ffmpegMissing')}
              </span>
            </div>
            <SettingsPanel defs={getDefsForTab('video')} />
          </section>
        {:else if activeTab === 'ai'}
          <section class="card">
            <div class="card-head">
              <Icon name="neurology" />
              <h2>{t('ui.settings.aiTitle')}</h2>
              <md-text-button onclick={() => nav.go('ai')}>
                <Icon slot="icon" name="hub" />
                {t('ui.settings.openServers')}
              </md-text-button>
            </div>
            <p class="body-s muted" style="margin-top: 0">
              {t('ui.settings.aiDesc')} <a href="#/ai">{t('ui.settings.aiLink')}</a>.
            </p>
            <SettingsPanel defs={getDefsForTab('ai')} />
          </section>
        {:else if activeTab === 'files'}
          <section class="card">
            <div class="card-head"><Icon name="delete_sweep" /><h2>{t('ui.settings.filesTitle')}</h2></div>
            <p class="body-s muted" style="margin-top: 0">{t('ui.settings.filesDesc')}</p>
            <SettingsPanel defs={getDefsForTab('files')} />
          </section>
        {:else if activeTab === 'data'}
          <section class="card">
            <div class="card-head"><Icon name="database" /><h2>{t('ui.settings.dataTitle')}</h2></div>
            <p class="body-s muted" style="margin-top: 0">{t('data.where', { dir: platform.info?.dataDir ?? '' })}</p>
            <div class="row" style="flex-wrap: wrap; gap: 8px;">
              <md-outlined-button onclick={() => confirmThen('prune', () => api.mediaPrune())}>
                <Icon slot="icon" name="cleaning_services" />
                {t('data.prune')}
              </md-outlined-button>
              <md-outlined-button onclick={() => confirmThen('clearCache', () => api.call('ai_cache_clear'))}>
                <Icon slot="icon" name="cached" />
                {t('data.clearCache')}
              </md-outlined-button>
              <md-outlined-button onclick={() => confirmThen('clearAll', () => api.indexClear(true, true))}>
                <Icon slot="icon" name="delete_forever" />
                {t('data.clearAll')}
              </md-outlined-button>
              <md-outlined-button onclick={() => confirmThen('resetSettings', async () => settings.reset())}>
                <Icon slot="icon" name="restart_alt" />
                {t('data.resetSettings')}
              </md-outlined-button>
              <md-outlined-button onclick={() => (settings.set('onboarded', false), settings.set('tourSeen', {}), toasts.show(t('ui.settings.tourReset'), 'success'))}>
                <Icon slot="icon" name="school" />
                {t('data.replayOnboarding')}
              </md-outlined-button>
            </div>
          </section>
        {:else if activeTab === 'history'}
          <section class="card">
            <div class="card-head"><Icon name="history" /><h2>{t('settings.history')}</h2></div>
            <p class="body-s muted" style="margin-top: 0">{t('ui.settings.historyDesc')}</p>
            {#each journal as b (b.batch)}
              <div class="row body-m" style="padding: 6px 0; border-bottom: 1px solid var(--md-sys-color-outline-variant, #cac4d0)">
                <span class="grow">{i18n.date(b.ts)} · {b.ops} · {t('ui.misc.filesN', { n: b.count })}</span>
                {#if b.undoable}
                  <md-text-button onclick={async () => {
                    const r = await api.undo(b.batch);
                    toasts.show(t('common.undoneN', { n: r.ok }), 'success');
                    journal = await api.journal();
                  }}>
                    <Icon slot="icon" name="undo" />
                    {t('common.undo')}
                  </md-text-button>
                {/if}
              </div>
            {:else}
              <div class="empty" style="padding: 24px 0">
                <Icon name="history_toggle_off" size={28} />
                <span class="body-m muted">{t('settings.noHistory')}</span>
              </div>
            {/each}
          </section>
        {/if}
      {/if}
    </div>
  </div>

  <section class="row body-s muted" style="justify-content: center; gap: 8px; margin-top: 24px;">
    <a href="#/imprint">{t('page.imprint')}</a> ·
    <a href="#/privacyPolicy">{t('page.privacyPolicy')}</a> ·
    <a href="#/licenses">{t('page.licenses')}</a> ·
    <a href="#/transfers">{t('page.transfers')}</a>
  </section>
</div>

<style>
  .settings-search-box {
    display: flex;
    align-items: center;
    gap: 12px;
    height: 44px;
    padding: 0 16px;
    border-radius: 22px;
    background: var(--md-sys-color-surface-container, #f3edf7);
    color: var(--md-sys-color-on-surface, #1d1b20);
    border: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
    margin-bottom: 16px;
    transition: all 0.2s ease;
  }

  .settings-search-box:focus-within {
    border-color: var(--md-sys-color-primary, #6750a4);
    background: var(--md-sys-color-surface, #fff);
    box-shadow: 0 2px 8px rgba(0, 0, 0, 0.08);
  }

  .settings-search-box input {
    all: unset;
    flex: 1;
    font-size: 14px;
    color: inherit;
  }

  .settings-search-box input::placeholder {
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

  .settings-layout {
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .settings-sidebar {
    display: flex;
    flex-direction: column;
  }

  .settings-main {
    flex: 1;
    min-width: 0;
  }

  .tabs-nav {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    margin-bottom: 16px;
  }

  .nav-divider {
    display: none;
  }

  .tab-btn {
    all: unset;
    cursor: pointer;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    padding: 8px 14px;
    border-radius: 12px;
    font-size: 13.5px;
    font-weight: 500;
    background: var(--md-sys-color-surface-container-low, #f7f2fa);
    color: var(--md-sys-color-on-surface-variant, #49454f);
    border: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
    transition: all 0.15s ease;
    box-sizing: border-box;
  }

  .tab-btn:hover {
    background: var(--md-sys-color-surface-container, #f3edf7);
    color: var(--md-sys-color-on-surface, #1d1b20);
  }

  .tab-btn.active {
    background: var(--md-sys-color-primary, #6750a4);
    color: var(--md-sys-color-on-primary, #ffffff);
    border-color: var(--md-sys-color-primary, #6750a4);
    font-weight: 600;
  }

  .tab-btn.ext {
    text-decoration: none;
    background: transparent;
    border-style: dashed;
  }
  .tab-btn.ext:hover {
    background: var(--md-sys-color-surface-container, #f3edf7);
  }

  /* Desktop 2-Column Split Layout */
  @media (min-width: 900px) {
    .settings-layout {
      flex-direction: row;
      align-items: flex-start;
      gap: 24px;
    }

    .settings-sidebar {
      width: 260px;
      flex-shrink: 0;
      position: sticky;
      top: 16px;
    }

    .tabs-nav {
      flex-direction: column;
      flex-wrap: nowrap;
      gap: 6px;
      margin-bottom: 0;
    }

    .tab-btn {
      width: 100%;
      padding: 10px 14px;
      border-radius: 10px;
      font-size: 14px;
      justify-content: flex-start;
    }

    .nav-divider {
      display: block;
      height: 1px;
      background: var(--md-sys-color-outline-variant, #cac4d0);
      margin: 8px 0;
    }
  }
</style>
