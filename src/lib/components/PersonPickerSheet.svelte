<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { onMount } from 'svelte';
  import { api } from '../services/api';
  import { layers } from '../stores/layers';
  import { t } from '../i18n/index.svelte';
  import FaceCrop from './FaceCrop.svelte';
  import Icon from './Icon.svelte';

  interface PersonRow { id: number; name?: string | null; faces: number; samples: { path: string; kind: string; t: number; x: number; y: number; w: number; h: number }[] }

  /** V3: "Assign to another person" – pick an existing person or create a new one. */
  let { count, current, onpick, onclose }: { count: number; current?: number | null; onpick: (personId: number | null, newName?: string) => void; onclose: () => void } = $props();

  let persons = $state<PersonRow[]>([]);
  let query = $state('');
  let creating = $state(false);
  let newName = $state('');
  let nameField = $state<HTMLElement>();
  const label = (p: PersonRow) => p.name || t('persons.unnamedN', { n: p.id });
  const shown = $derived(persons.filter((p) => p.id !== current && label(p).toLowerCase().includes(query.trim().toLowerCase())));

  onMount(async () => {
    persons = (await api.call<PersonRow[]>('persons_list', { samples: 1, roots: [] }).catch(() => [])) ?? [];
  });

  // A typed but not yet saved name counts as unsaved input: Back asks before discarding it.
  $effect(() => layers.push('dialog', () => onclose(), () => creating && newName.trim() !== ''));

  function startNew() {
    creating = true;
    newName = query.trim();
    setTimeout(() => (nameField as any)?.focus?.());
  }
</script>

<div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && onclose()}>
  <div class="sheet" role="dialog" aria-modal="true" aria-labelledby="pp-title">
    <h2 id="pp-title">{t('persons.assignTitle', { n: count })}</h2>
    {#if creating}
      <md-outlined-text-field bind:this={nameField} label={t('persons.newName')} value={newName} oninput={(e: Event) => (newName = (e.target as any).value)} onkeydown={(e: KeyboardEvent) => e.key === 'Enter' && newName.trim() && onpick(null, newName.trim())}></md-outlined-text-field>
      <div class="actions">
        <md-text-button onclick={() => ((creating = false), (newName = ''))}>{t('common.cancel')}</md-text-button>
        <md-filled-button disabled={!newName.trim()} onclick={() => onpick(null, newName.trim())}>{t('persons.assign')}</md-filled-button>
      </div>
    {:else}
      <md-outlined-text-field label={t('persons.searchPerson')} value={query} oninput={(e: Event) => (query = (e.target as any).value)}>
        <span slot="leading-icon" class="material-symbols-rounded">search</span>
      </md-outlined-text-field>
      <div class="list">
        <button class="row-btn" onclick={startNew}><span class="avatar new"><Icon name="person_add" /></span><span class="title-s">{t('persons.newPerson')}</span></button>
        {#each shown as p (p.id)}
          <button class="row-btn" onclick={() => onpick(p.id)}>
            {#if p.samples[0]}{@const s = p.samples[0]}<FaceCrop path={s.path} kind={s.kind} t={s.t} x={s.x} y={s.y} w={s.w} h={s.h} size={40} />{:else}<span class="avatar"><Icon name="face" /></span>{/if}
            <span class="grow body-l ellipsis">{label(p)}</span>
            <span class="body-s muted">{t('persons.facesN', { n: p.faces })}</span>
          </button>
        {:else}
          {#if query.trim()}<div class="body-m muted" style="padding: 8px 16px">{t('persons.noMatch')}</div>{/if}
        {/each}
        {#if current != null}
          <button class="row-btn" onclick={() => onpick(null)}><span class="avatar"><Icon name="person_remove" /></span><span class="body-l">{t('persons.noPerson')}</span></button>
        {/if}
      </div>
      <div class="actions"><md-text-button onclick={onclose}>{t('common.cancel')}</md-text-button></div>
    {/if}
  </div>
</div>

<style>
  .list { display: flex; flex-direction: column; max-height: 50vh; overflow: auto; margin: 0 -8px; }
  .row-btn { all: unset; box-sizing: border-box; display: flex; align-items: center; gap: 12px; min-height: 56px; padding: 8px; border-radius: 12px; cursor: pointer; }
  .row-btn:hover, .row-btn:focus-visible { background: color-mix(in srgb, var(--md-sys-color-on-surface) 8%, transparent); }
  .row-btn :global(canvas) { border-radius: 50%; }
  .avatar { width: 40px; height: 40px; border-radius: 50%; display: grid; place-items: center; background: var(--md-sys-color-surface-container-highest); flex: none; }
  .avatar.new { background: var(--md-sys-color-primary-container); color: var(--md-sys-color-on-primary-container); }
</style>
