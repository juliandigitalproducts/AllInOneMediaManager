<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { nav, type Page } from '../stores/nav.svelte';
  import { settings } from '../stores/settings.svelte';
  import { tour } from '../tour/tourState.svelte';
  import { toasts } from '../stores/toast.svelte';
  import { capabilities } from '../services/capabilities.svelte';
  import { type FeatureAiTier } from '../services/aiTier';
  import Icon from './Icon.svelte';
  import { t } from '../i18n/index.svelte';
  import AiTag from './AiTag.svelte';

  let {
    open = $bindable(false),
  }: {
    open: boolean;
  } = $props();

  interface NavItem {
    page: Page;
    tab?: string;
    label: string;
    icon: string;
    tier?: FeatureAiTier;
    specialAction?: () => void;
  }

  interface NavGroup {
    title: string;
    icon: string;
    items: NavItem[];
  }

  const GROUPS: NavGroup[] = [
    {
      title: 'ui.nav.organise',
      icon: 'folder_managed',
      items: [
        { page: 'rename', label: 'page.rename', icon: 'drive_file_rename_outline', tier: 'none' },
        { page: 'sort', label: 'page.sort', icon: 'auto_awesome_motion', tier: 'enhanced' },
        { page: 'duplicates', label: 'page.duplicates', icon: 'content_copy', tier: 'none' },
        { page: 'persons', label: 'page.persons', icon: 'face', tier: 'enhanced' },
        { page: 'library', label: 'page.library', icon: 'photo_library', tier: 'none' },
        { page: 'montage', label: 'page.montage', icon: 'movie_edit', tier: 'enhanced' },
        { page: 'quality', label: 'page.quality', icon: 'blur_on', tier: 'enhanced' },
        { page: 'intro', label: 'page.intro', icon: 'theaters', tier: 'none' },
      ],
    },
    {
      title: 'ui.nav.studio',
      icon: 'palette',
      items: [
        { page: 'videoeditor', label: 'page.videoeditor', icon: 'content_cut', tier: 'none' },
        { page: 'editor', label: 'page.editor', icon: 'imagesearch_roller', tier: 'required' },
        { page: 'bgremove', label: 'page.bgremove', icon: 'background_replace', tier: 'enhanced' },
        { page: 'upscale', label: 'page.upscale', icon: 'hd', tier: 'enhanced' },
        { page: 'img2video', label: 'page.img2video', icon: 'animated_images', tier: 'enhanced' },
        { page: 'cover', label: 'page.cover', icon: 'photo_frame', tier: 'enhanced' },
      ],
    },
    {
      title: 'ui.nav.cleanup',
      icon: 'shield',
      items: [
        { page: 'privacy', label: 'page.privacy', icon: 'location_off', tier: 'none' },
        { page: 'redact', label: 'page.redact', icon: 'shield_lock', tier: 'enhanced' },
        { page: 'maintenance', label: 'page.maintenance', icon: 'healing', tier: 'none' },
        { page: 'storage', label: 'page.storage', icon: 'pie_chart', tier: 'none' },
      ],
    },
    {
      title: 'ui.nav.system',
      icon: 'settings',
      items: [
        { page: 'settings', label: 'page.settings', icon: 'settings' },
        { page: 'ai', label: 'page.ai', icon: 'neurology' },
        { page: 'permissions', label: 'page.permissions', icon: 'shield' },
        { page: 'about', label: 'page.about', icon: 'info' },
      ],
    },
  ];

  async function navigate(item: NavItem) {
    open = false;
    if (item.specialAction) {
      item.specialAction();
      return;
    }
    const targetTool = item.page === 'videoeditor' ? 'intro' : item.page;
    const ok = await capabilities.verifyToolAccess(targetTool);
    if (ok) {
      nav.go(item.page, item.tab ?? '');
    }
  }

  $effect(() => {
    if (open) return layers.push('drawer', () => (open = false));
  });
</script>

{#if open}
  <!-- svelte-ignore a11y_click_events_have_key_events -->
  <!-- svelte-ignore a11y_no_static_element_interactions -->
  <div class="drawer-scrim" onclick={() => (open = false)}></div>
  <div class="drawer-panel" role="dialog" aria-modal="true" aria-label={t('ui.nav.aria')}>
    <div class="drawer-header">
      <div class="brand">
        <img src="icon.png" alt="AIOMM Logo" class="brand-logo" />
        <div>
          <div class="brand-title">All-in-One Media Manager</div>
          <div class="brand-sub">{t('ui.nav.brandSub')}</div>
        </div>
      </div>
      <md-icon-button aria-label={t('ui.nav.close')} onclick={() => (open = false)}>
        <Icon name="close" />
      </md-icon-button>
    </div>

    <div class="drawer-content">
      <button
        type="button"
        class="home-btn"
        class:active={nav.page === 'home'}
        onclick={() => (open = false, nav.go('home'))}
      >
        <Icon name="home" size={20} />
        <span>{t('ui.nav.home')}</span>
      </button>

      {#each GROUPS as group (group.title)}
        <div class="group-section">
          <div class="group-header">
            <Icon name={group.icon} size={18} />
            <span>{t(group.title)}</span>
          </div>
          <div class="group-list">
            {#each group.items as item (item.label)}
              {@const isActive = nav.page === item.page}
              <button
                type="button"
                class="drawer-item"
                class:active={isActive}
                onclick={() => navigate(item)}
              >
                <span class="item-icon-pill">
                  <Icon name={item.icon} size={18} />
                </span>
                <span class="item-label">{t(item.label)}</span>
                {#if item.tier}
                  <AiTag tier={item.tier} compact />
                {/if}
              </button>
            {/each}
          </div>
        </div>
      {/each}
    </div>

    <div class="drawer-footer">
      <label class="tour-toggle-row">
        <Icon name="help_outline" size={20} />
        <span class="grow">{t('ui.misc.tips')}</span>
        <md-switch
          selected={settings.value.showTourHints !== false}
          onchange={(e: Event) => {
            const val = (e.target as any).selected;
            settings.set('showTourHints', val);
            settings.save();
            if (!val) tour.end();
            toasts.show(val ? t('ui.misc.tipsOn') : t('ui.misc.tipsOff'), 'info');
          }}
        ></md-switch>
      </label>
    </div>
  </div>
{/if}

<style>
  .drawer-scrim {
    position: fixed;
    inset: 0;
    background: rgba(0, 0, 0, 0.4);
    z-index: 1000;
    backdrop-filter: blur(2px);
  }

  .drawer-panel {
    position: fixed;
    top: 0;
    bottom: 0;
    left: 0;
    width: 340px;
    max-width: 85vw;
    background: var(--md-sys-color-surface, #ffffff);
    color: var(--md-sys-color-on-surface, #1d1b20);
    z-index: 1001;
    display: flex;
    flex-direction: column;
    box-shadow: 4px 0 24px rgba(0, 0, 0, 0.2);
    animation: slideIn 0.2s cubic-bezier(0, 0, 0.2, 1);
  }

  @keyframes slideIn {
    from { transform: translateX(-100%); }
    to { transform: translateX(0); }
  }

  .drawer-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 16px 20px;
    border-bottom: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
  }

  .brand {
    display: flex;
    align-items: center;
    gap: 12px;
  }

  .brand-logo {
    width: 36px;
    height: 36px;
    border-radius: 10px;
  }

  .brand-title {
    font-size: 15px;
    font-weight: 700;
  }

  .brand-sub {
    font-size: 11px;
    color: var(--md-sys-color-on-surface-variant, #49454f);
  }

  .drawer-content {
    flex: 1;
    overflow-y: auto;
    padding: 12px 16px;
    display: flex;
    flex-direction: column;
    gap: 16px;
  }

  .home-btn {
    all: unset;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 12px;
    padding: 10px 14px;
    border-radius: 12px;
    font-size: 14px;
    font-weight: 600;
    background: var(--md-sys-color-surface-container, #f3edf7);
    color: var(--md-sys-color-on-surface, #1d1b20);
    transition: background 0.15s ease;
  }

  .home-btn:hover {
    background: var(--md-sys-color-surface-container-high, #ece6f0);
  }

  .home-btn.active {
    background: var(--md-sys-color-secondary-container, #e8def8);
    color: var(--md-sys-color-on-secondary-container, #1d192b);
  }

  .group-section {
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .group-header {
    display: flex;
    align-items: center;
    gap: 8px;
    font-size: 12px;
    font-weight: 700;
    text-transform: uppercase;
    letter-spacing: 0.6px;
    color: var(--md-sys-color-primary, #6750a4);
    padding: 4px 8px;
    margin-bottom: 2px;
  }

  .group-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
  }

  .drawer-item {
    all: unset;
    cursor: pointer;
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 8px 12px;
    border-radius: 10px;
    font-size: 13.5px;
    font-weight: 500;
    color: var(--md-sys-color-on-surface-variant, #49454f);
    transition: all 0.15s ease;
    box-sizing: border-box;
  }

  .drawer-item:hover {
    background: var(--md-sys-color-surface-container, #f3edf7);
    color: var(--md-sys-color-on-surface, #1d1b20);
  }

  .drawer-item.active {
    background: var(--md-sys-color-secondary-container, #e8def8);
    color: var(--md-sys-color-on-secondary-container, #1d192b);
    font-weight: 600;
  }

  .item-icon-pill {
    display: grid;
    place-items: center;
    width: 28px;
    height: 28px;
    border-radius: 8px;
  }

  .item-label {
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .drawer-footer {
    padding: 12px 16px;
    border-top: 1px solid var(--md-sys-color-outline-variant, #cac4d0);
    background: var(--md-sys-color-surface-container-low, #f7f2fa);
  }

  .tour-toggle-row {
    display: flex;
    align-items: center;
    gap: 12px;
    font-size: 13.5px;
    font-weight: 500;
    cursor: pointer;
    color: var(--md-sys-color-on-surface, #1d1b20);
    user-select: none;
  }

  .tour-toggle-row .grow {
    flex: 1;
  }
</style>
