<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { settings } from './lib/stores/settings.svelte';
  import { jobs } from './lib/stores/jobs.svelte';
  import { platform } from './lib/stores/platform.svelte';
  import { toasts } from './lib/stores/toast.svelte';
  import { api } from './lib/services/api';
  import { sharedModelsFrom } from './lib/settings/sharedModel';
  import { nav, type Page } from './lib/stores/nav.svelte';
  import { i18n, t } from './lib/i18n/index.svelte';
  import { applyTheme } from './lib/services/theme';
  import { tour } from './lib/tour/tourState.svelte';
  import { TOURS } from './lib/tour/steps';
  import { capabilities } from './lib/services/capabilities.svelte';
  import Icon from './lib/components/Icon.svelte';
  import Dialogs from './lib/components/Dialogs.svelte';
  import Toasts from './lib/components/Toasts.svelte';
  import Tour from './lib/tour/Tour.svelte';
  import UnifiedSetupDialog from './lib/components/UnifiedSetupDialog.svelte';
  import AiTag from './lib/components/AiTag.svelte';
  import AiStartupDialog from './lib/components/AiStartupDialog.svelte';
  import CapabilityModal from './lib/components/CapabilityModal.svelte';
  import GlobalSearch from './lib/components/GlobalSearch.svelte';
  import { handleBack, layers } from './lib/stores/layers';
  import { dialogs } from './lib/stores/dialog.svelte';
  import NavDrawer from './lib/components/NavDrawer.svelte';
  import Home from './lib/pages/Home.svelte';
  import Duplicates from './lib/pages/Duplicates.svelte';
  import Sort from './lib/pages/Sort.svelte';
  import Persons from './lib/pages/Persons.svelte';
  import Intro from './lib/pages/Intro.svelte';
  import Montage from './lib/pages/Montage.svelte';
  import Maintenance from './lib/pages/Maintenance.svelte';
  import Quality from './lib/pages/Quality.svelte';
  import Rename from './lib/pages/Rename.svelte';
  import Privacy from './lib/pages/Privacy.svelte';
  import Storage from './lib/pages/Storage.svelte';
  import Library from './lib/pages/Library.svelte';
  import Redact from './lib/pages/Redact.svelte';
  import BgRemove from './lib/pages/BgRemove.svelte';
  import Upscale from './lib/pages/Upscale.svelte';
  import Img2Video from './lib/pages/Img2Video.svelte';
  import Editor from './lib/pages/Editor.svelte';
  import Cover from './lib/pages/Cover.svelte';
  import VideoEditor from './lib/pages/VideoEditor.svelte';
  import Settings from './lib/pages/Settings.svelte';
  import AiSettings from './lib/pages/AiSettings.svelte';
  import Permissions from './lib/pages/Permissions.svelte';
  import Transfers from './lib/pages/Transfers.svelte';
  import Legal from './lib/pages/Legal.svelte';

  const PAGES: Record<Page, any> = {
    home: Home,
    duplicates: Duplicates,
    sort: Sort,
    persons: Persons,
    intro: Intro,
    montage: Montage,
    maintenance: Maintenance,
    quality: Quality,
    rename: Rename,
    privacy: Privacy,
    storage: Storage,
    library: Library,
    redact: Redact,
    bgremove: BgRemove,
    upscale: Upscale,
    img2video: Img2Video,
    editor: Editor,
    cover: Cover,
    videoeditor: VideoEditor,
    settings: Settings,
    ai: AiSettings,
    permissions: Permissions,
    transfers: Transfers,
    imprint: Legal,
    privacyPolicy: Legal,
    licenses: Legal,
    about: Legal,
  };

  const NAV: { page: Page; icon: string }[] = [
    { page: 'home', icon: 'home' },
    { page: 'library', icon: 'photo_library' },
    { page: 'sort', icon: 'auto_awesome_motion' },
    { page: 'editor', icon: 'palette' },
    { page: 'settings', icon: 'settings' },
  ];

  let aiDialogOpen = $state(false);
  let drawerOpen = $state(false);

  const activeAiTier = $derived(
    Number(settings.value?.aiTier ?? (settings.value?.ai?.mode === 'off' ? 4 : settings.value?.ai?.mode === 'remote' ? 3 : 1))
  );

  const aiChipInfo = $derived(
    activeAiTier === 1
      ? { label: t('ui.shell.tier1'), icon: 'devices' }
      : activeAiTier === 2
        ? { label: t('ui.shell.tier2'), icon: 'dns' }
        : activeAiTier === 3
          ? { label: t('ui.shell.tier3'), icon: 'cloud' }
          : { label: t('ui.shell.tier4'), icon: 'power_settings_new' }
  );

  // V2: Android Back (MainActivity) and desktop Esc share one back stack.
  const back = () =>
    handleBack({
      layers,
      page: () => nav.page,
      back: () => nav.back(),
      confirmDiscard: () => dialogs.ask({ icon: 'edit_off', title: t('common.discardTitle'), body: '', confirm: t('common.discard'), cancel: t('common.keepEditing') }),
    });
  (window as any).__aiommBack = back;

  function editable(el: Element | null): boolean {
    const path = el ? [el, ...(el.shadowRoot?.activeElement ? [el.shadowRoot.activeElement] : [])] : [];
    return path.some((x) => x instanceof HTMLElement && (x.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(x.tagName) || /-(text-field|select)$/i.test(x.tagName)));
  }

  function onKey(e: KeyboardEvent) {
    if (e.key !== 'Escape' || e.repeat) return;
    // After all other handlers: one that used Esc itself (e.g. deselecting a clip) prevents the default.
    setTimeout(() => {
      if (e.defaultPrevented) return;
      // In a text field without an open overlay, Esc does not leave the page.
      if (!layers.top() && editable(document.activeElement)) return;
      if (layers.top() || nav.page !== 'home') back();
    });
  }

  onMount(async () => {
    await Promise.all([settings.load(), platform.load(), jobs.start()]);

    // Interactive browser capabilities check on startup
    capabilities.runCheck().catch(() => {});

    if (platform.info?.os && platform.info.os !== 'web') {
      const models = sharedModelsFrom(settings.value.ai.sharedModels);
      let missing = false;
      for (const m of models) {
        const found = await api.call<{ ok: boolean }>('ondevice_check', { path: m.path, uri: m.uri, name: m.name }).catch(() => null);
        if (found && !found.ok) missing = true;
      }
      if (missing) toasts.show(t('phone.missingStartup'), 'error', { label: t('phone.reselect'), run: () => nav.go('ai') });
    }
    if (platform.info?.os === 'android') {
      document.documentElement.style.setProperty('--inset-top', '28px');
      document.documentElement.style.setProperty('--inset-bottom', '16px');
    }
    const mq = matchMedia('(prefers-color-scheme: dark)');
    mq.addEventListener('change', () => theme());
  });

  function theme() {
    const g = settings.value.general;
    applyTheme({ mode: g.theme, seed: g.seed, variant: g.schemeVariant, contrast: g.contrast, useSystemAccent: g.useSystemAccent });
  }

  $effect(() => {
    const g = settings.value.general;
    void [g.theme, g.seed, g.schemeVariant, g.contrast, g.useSystemAccent];
    theme();
    document.documentElement.dataset.reduceMotion = String(!!g.reduceMotion);
  });

  $effect(() => i18n.setLang(settings.value.general.language));

  $effect(() => {
    if (tour.page && tour.page !== nav.page) tour.page = null;
    if (settings.loaded) tour.maybeAutoStart(nav.page);
  });

  const Current = $derived(PAGES[nav.page] ?? Home);
  const active = (p: Page) =>
    nav.page === p ||
    (p === 'home' && !NAV.some((n) => n.page === nav.page) && !['ai', 'permissions', 'transfers'].includes(nav.page)) ||
    (p === 'settings' && ['ai', 'permissions', 'transfers'].includes(nav.page));
</script>

<div class="shell">
  <!-- Desktop Navigation Rail -->
  <nav class="rail" aria-label={t('nav.main')} data-tour="nav">
    <button class="menu-rail-btn" onclick={() => (drawerOpen = true)} title={t('ui.shell.openMenu')}>
      <img class="logo" src="icon.png" alt="AIOMM" />
      <span class="menu-label"><Icon name="menu" size={16} /> {t('ui.shell.menu')}</span>
    </button>

    {#each NAV as n (n.page)}
      <button class="nav-item" class:active={active(n.page)} aria-current={active(n.page) ? 'page' : undefined} onclick={() => nav.go(n.page)}>
        <span class="pill"><Icon name={n.icon} /></span>{t(`page.${n.page}`)}
      </button>
    {/each}

    <span class="rail-spacer"></span>
    <a class="nav-item" href="https://allinonemediamanager.de/aiomm/" title={t('ui.shell.aiommWebsite')} style="text-decoration:none">
      <span class="pill"><Icon name="arrow_back" /></span>{t('ui.shell.website')}
    </a>
    <button class="nav-item" onclick={() => nav.go('about')}><span class="pill"><Icon name="info" /></span>{t('page.about')}</button>
  </nav>

  <div class="main-col">
    <!-- Topbar with Search, AI Tier, Capabilities and Back button -->
    <header class="topbar">
      <md-icon-button aria-label={t('ui.shell.openMenuAria')} title={t('ui.shell.menuTitle')} onclick={() => (drawerOpen = true)}>
        <Icon name="menu" />
      </md-icon-button>

      {#if nav.page !== 'home'}
        <md-icon-button aria-label={t('common.back')} onclick={() => nav.back()}>
          <span class="rtl-flip"><Icon name="arrow_back" /></span>
        </md-icon-button>
      {/if}

      <div class="topbar-title-wrap">
        <h1>{nav.page === 'home' ? 'All-in-One Media Manager' : (nav.page === 'videoeditor' ? t('ui.shell.videoEditor') : t(`page.${nav.page}`))}</h1>
        {#if nav.page !== 'home'}
          <AiTag tool={nav.page === 'videoeditor' ? 'intro' : nav.page} />
        {/if}
      </div>

      <!-- Global Search Bar -->
      <GlobalSearch />

      <a class="chip hide-mobile" href="https://allinonemediamanager.de/aiomm/" title={t('ui.shell.aiommWebsite')} style="text-decoration:none">
        <Icon name="arrow_back" size={18} />
        <span>{t('ui.shell.aiommWebsite')}</span>
      </a>

      <!-- AI Tier Selection Chip -->
      <button
        class="chip ai-mode-chip"
        onclick={() => (aiDialogOpen = true)}
        title={t('ui.shell.aiModeTitle')}
        aria-label={t('ui.shell.aiModeAria', { mode: aiChipInfo.label })}
      >
        <Icon name={aiChipInfo.icon} size={18} />
        <span>{aiChipInfo.label}</span>
      </button>

      <!-- Capability Quick Status Check -->
      <button
        class="chip cap-check-chip hide-mobile"
        onclick={() => capabilities.runCheck().then(() => toasts.show(capabilities.results?.allOk ? t('ui.shell.checkOk') : t('ui.shell.checkLimited'), capabilities.results?.allOk ? 'success' : 'info'))}
        title={t('ui.shell.checkTitle')}
      >
        <Icon name={capabilities.results?.allOk ? 'verified' : 'fact_check'} size={18} />
        <span>{t('ui.shell.system')}</span>
      </button>

      {#if TOURS[nav.page]}
        <md-icon-button aria-label={t('tour.start')} title={t('tour.start')} onclick={() => tour.start(nav.page)}>
          <Icon name="help" />
        </md-icon-button>
      {/if}
    </header>

    <main>
      {#if settings.loaded}
        {#key nav.page}<Current />{/key}
      {:else}
        <div class="empty"><md-circular-progress indeterminate></md-circular-progress></div>
      {/if}
    </main>
  </div>

  <!-- Mobile Bottombar -->
  <nav class="bottombar" aria-label={t('nav.main')}>
    <button class="nav-item" onclick={() => (drawerOpen = true)}>
      <span class="pill"><Icon name="menu" /></span><span class="nav-label">{t('ui.shell.menu')}</span>
    </button>
    {#each NAV as n (n.page)}
      <button class="nav-item" class:active={active(n.page)} aria-current={active(n.page) ? 'page' : undefined} onclick={() => nav.go(n.page)}>
        <span class="pill"><Icon name={n.icon} /></span><span class="nav-label">{t(`page.${n.page}`)}</span>
      </button>
    {/each}
  </nav>
</div>

<svelte:window onkeydown={onKey} />
<NavDrawer bind:open={drawerOpen} />
<AiStartupDialog bind:open={aiDialogOpen} />
<CapabilityModal />

<Dialogs />
<Toasts />
<Tour />
{#if settings.loaded && !settings.value.onboarded}
  <UnifiedSetupDialog open={true} />
{/if}

<style>
  .menu-rail-btn {
    all: unset;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 4px;
    margin-bottom: 12px;
  }

  .menu-label {
    display: flex;
    align-items: center;
    gap: 2px;
    font-size: 11px;
    font-weight: 600;
    color: var(--md-sys-color-primary, #6750a4);
  }

  .topbar-title-wrap {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex-shrink: 0;
  }

  .topbar-title-wrap h1 {
    margin: 0;
    font-size: 20px;
    font-weight: 600;
    white-space: nowrap;
  }

  .ai-mode-chip {
    background: var(--md-sys-color-secondary-container, #e8def8);
    color: var(--md-sys-color-on-secondary-container, #1d192b);
    border: 1px solid rgba(103, 80, 164, 0.2);
    font-weight: 600;
  }

  .cap-check-chip {
    background: var(--md-sys-color-surface-container, #f3edf7);
  }

  @media (max-width: 839px) {
    .hide-mobile {
      display: none !important;
    }
    .topbar-title-wrap h1 {
      font-size: 17px;
    }
  }

  /* Phones: the title may shorten (ellipsis) so the search field keeps a usable width. */
  @media (max-width: 599px) {
    .topbar-title-wrap {
      flex-shrink: 1;
    }
    .topbar-title-wrap h1 {
      overflow: hidden;
      text-overflow: ellipsis;
    }
    /* The AI badge shows only its icon, so the page title keeps the space. */
    .topbar-title-wrap :global(.ai-tag-text) {
      display: none;
    }
  }
</style>
