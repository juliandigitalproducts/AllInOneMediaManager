<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { settings } from '../stores/settings.svelte';
  import { i18n, t, LANGUAGES } from '../i18n/index.svelte';
  import { api } from '../services/api';
  import { PERMISSIONS } from '../settings/schema';
  import { addDiscovered, type Found } from '../services/providers';
  import ModeSwitch from '../components/ModeSwitch.svelte';
  import Icon from '../components/Icon.svelte';

  const STEPS = ['welcome', 'language', 'look', 'ai', 'permissions', 'ready'] as const;
  let step = $state(0);
  let found = $state<Found[] | null>(null);
  let searching = $state(false);

  async function discover() {
    searching = true;
    try {
      found = await api.call<Found[]>('ai_discover', { lan: false });
      for (const f of found) addDiscovered(f);
    } catch {
      found = [];
    }
    searching = false;
  }

  function finish() {
    settings.set('onboarded', true);
  }

  const SWATCHES = ['#6750A4', '#006A6A', '#B3261E', '#7D5260', '#386A20', '#0061A4', '#8B5000', '#4A4458'];

  // Mandatory: Back must not leave it (nor navigate behind it).
  $effect(() => layers.push('dialog', () => {}));
</script>

<div class="scrim" style="z-index: 80">
  <div class="sheet large" role="dialog" aria-modal="true" aria-labelledby="ob-title">
    <div class="row" aria-hidden="true">
      {#each STEPS as s, i (s)}
        <div style="flex: 1; height: 4px; border-radius: 2px; background: {i <= step ? 'var(--md-sys-color-primary)' : 'var(--md-sys-color-surface-container-highest)'}"></div>
      {/each}
    </div>

    {#if STEPS[step] === 'welcome'}
      <div style="text-align: center" class="stack">
        <img src="icon.png" alt="" width="96" height="96" style="margin: 0 auto; border-radius: 24px" />
        <h2 id="ob-title" class="headline-s">{t('onboarding.welcome.title')}</h2>
        <p class="body-l muted">{t('onboarding.welcome.text')}</p>
      </div>
      <div class="grid-2">
        {#each ['privacy', 'local', 'open'] as k (k)}
          <div class="card filled row" style="flex-wrap: nowrap; align-items: flex-start">
            <Icon name={k === 'privacy' ? 'shield_lock' : k === 'local' ? 'computer' : 'code'} />
            <div><div class="title-s">{t(`onboarding.welcome.${k}`)}</div><div class="body-s muted">{t(`onboarding.welcome.${k}Text`)}</div></div>
          </div>
        {/each}
      </div>
    {:else if STEPS[step] === 'language'}
      <h2 id="ob-title">{t('onboarding.language.title')}</h2>
      <div class="tiles" style="grid-template-columns: repeat(auto-fill, minmax(150px, 1fr))">
        {#each Object.entries(LANGUAGES) as [code, label] (code)}
          <button class="tile" style="min-height: 72px; justify-content: center" class:hero={i18n.lang === code}
            onclick={() => { settings.set('general.language', code); i18n.setLang(code); }}>
            <span class="title-m">{label}</span>
          </button>
        {/each}
      </div>
    {:else if STEPS[step] === 'look'}
      <h2 id="ob-title">{t('onboarding.look.title')}</h2>
      <p class="body-m muted">{t('onboarding.look.text')}</p>
      <div class="segmented" role="radiogroup">
        {#each ['system', 'light', 'dark'] as m (m)}
          <button role="radio" aria-checked={settings.value.general.theme === m} class:on={settings.value.general.theme === m} onclick={() => settings.set('general.theme', m)}>
            <Icon name={m === 'system' ? 'brightness_auto' : m === 'light' ? 'light_mode' : 'dark_mode'} />{t(`opt.${m}`)}
          </button>
        {/each}
      </div>
      <label class="row"><md-switch selected={settings.value.general.useSystemAccent} onchange={(e: Event) => settings.set('general.useSystemAccent', (e.target as any).selected)}></md-switch>{t('set.general_useSystemAccent.label')}</label>
      <div class="row">
        {#each SWATCHES as c (c)}
          <button aria-label={c} onclick={() => (settings.set('general.seed', c), settings.set('general.useSystemAccent', false))}
            style="width: 44px; height: 44px; border-radius: 50%; border: 3px solid {settings.value.general.seed === c ? 'var(--md-sys-color-on-surface)' : 'transparent'}; background: {c}; cursor: pointer"></button>
        {/each}
        <input type="color" aria-label={t('set.general_seed.label')} value={settings.value.general.seed} oninput={(e) => (settings.set('general.seed', (e.target as HTMLInputElement).value), settings.set('general.useSystemAccent', false))} />
      </div>
    {:else if STEPS[step] === 'ai'}
      <h2 id="ob-title">{t('onboarding.ai.title')}</h2>
      <p class="body-m muted">{t('onboarding.ai.text')}</p>
      <ModeSwitch />
      <div class="row">
        <md-filled-tonal-button onclick={discover} disabled={searching}><Icon slot="icon" name="radar" />{t('ai.discover')}</md-filled-tonal-button>
        {#if searching}<md-circular-progress indeterminate style="--md-circular-progress-size: 28px"></md-circular-progress>{/if}
        {#if found}<span class="body-m">{found.length ? t('ai.foundN', { n: found.length }) : t('ai.foundNone')}</span>{/if}
      </div>
      {#each found ?? [] as f (f.baseUrl)}
        <div class="badge ok"><Icon name="check" />{f.name} – {f.models.length} {t('ai.models')}</div>
      {/each}
    {:else if STEPS[step] === 'permissions'}
      <h2 id="ob-title">{t('onboarding.permissions.title')}</h2>
      <p class="body-m muted">{t('onboarding.permissions.text')}</p>
      <div class="list">
        {#each PERMISSIONS as p (p)}
          <label class="list-item" style="cursor: pointer">
            <div class="grow"><div class="title-s">{t(`perm.${p}.label`)}</div><div class="body-s muted">{t(`perm.${p}.help`)}</div></div>
            <md-switch selected={settings.value.permissions[p]} onchange={(e: Event) => settings.set(`permissions.${p}`, (e.target as any).selected)}></md-switch>
          </label>
        {/each}
      </div>
    {:else}
      <div style="text-align: center" class="stack">
        <Icon name="celebration" size={56} />
        <h2 id="ob-title" class="headline-s">{t('onboarding.ready.title')}</h2>
        <p class="body-l muted">{t('onboarding.ready.text')}</p>
      </div>
    {/if}

    <div class="actions">
      {#if step > 0}<md-text-button onclick={() => step--}>{t('tour.back')}</md-text-button>{/if}
      <span class="grow"></span>
      {#if step < STEPS.length - 1}
        <md-text-button onclick={finish}>{t('tour.skip')}</md-text-button>
        <md-filled-button onclick={() => step++}>{t('tour.next')}</md-filled-button>
      {:else}
        <md-filled-button onclick={finish}><Icon slot="icon" name="rocket_launch" />{t('onboarding.start')}</md-filled-button>
      {/if}
    </div>
  </div>
</div>
