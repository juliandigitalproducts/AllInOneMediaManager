<!-- SPDX-License-Identifier: GPL-3.0-or-later
     Copyright (C) 2026 Julian Digital Products -->
<script lang="ts">
  import { layers } from '../stores/layers';
  import { onMount } from 'svelte';
  import { api, type MediaItem } from '../services/api';
  import { mediaUrl } from '../services/media';
  import { nav } from '../stores/nav.svelte';
  import { settings } from '../stores/settings.svelte';
  import { t, i18n } from '../i18n/index.svelte';
  import MediaThumb from '../components/MediaThumb.svelte';
  import Icon from '../components/Icon.svelte';
  import WikiLookup from '../components/WikiLookup.svelte';
  import CategoryPickerSheet from '../components/CategoryPickerSheet.svelte';
  import { longpress } from '../actions/longpress';
  import { toasts } from '../stores/toast.svelte';
  import { storageAccess } from '../stores/storageAccess.svelte';
  import StorageAccessState from '../components/StorageAccessState.svelte';

  interface PersonItem { id: number; name: string | null; faces: number; media: number }

  let items = $state<MediaItem[]>([]);
  let text = $state('');
  let kind = $state('');
  let category = $state('');
  let categories = $state<string[]>([]);
  let persons = $state<PersonItem[]>([]);
  let selectedPerson = $state<number | null>(null);
  let open = $state<MediaItem | null>(null);
  let limit = $state(200);
  // Default: only what is selected under "Files & folders"; the switch shows everything indexed.
  let wholeLibrary = $state(!(settings.value.lastSources ?? []).length);
  const effectivePerson = $derived(selectedPerson ?? (nav.tab.startsWith('person-') ? Number(nav.tab.slice(7)) : undefined));
  let timer: ReturnType<typeof setTimeout>;

  async function loadPersons() {
    try {
      const roots = wholeLibrary ? [] : (settings.value.lastSources ?? []);
      const list = await api.call<PersonItem[]>('persons_list', { samples: 1, roots });
      persons = (list ?? []).filter((p) => p.faces > 0);
    } catch (e) {
      console.warn('Could not load persons:', e);
    }
  }

  async function load() {
    const roots = wholeLibrary ? [] : (settings.value.lastSources ?? []);
    items = await api.mediaList({ text, kind, category, person: effectivePerson, limit, roots });
  }

  onMount(async () => {
    const o = await api.overview();
    categories = Object.keys(o.categories).sort();
    await loadPersons();
    await load();
  });

  // V5: load by itself once access is granted (e.g. after coming back from the system settings).
  let hadAccess = storageAccess.granted;
  $effect(() => {
    const now = storageAccess.granted;
    if (now && !hadAccess) (loadPersons(), load());
    hadAccess = now;
  });

  function debounced() {
    clearTimeout(timer);
    timer = setTimeout(load, 250);
  }

  function handleScopeChange(val: boolean) {
    wholeLibrary = val;
    loadPersons();
    load();
  }

  $effect(() => {
    if (open) return layers.push('dialog', () => (open = null));
  });

  // V3: change the category by hand – in the detail view (chip) or for a multi-selection (action bar).
  let selected = $state<number[]>([]);
  let catPicker = $state<{ ids: number[]; current: string | null } | null>(null);
  const allCategories = $derived([...new Set([...categories, ...((settings.value.tools as any)?.sort?.customCategories ?? [])])].filter(Boolean).sort((a, b) => a.localeCompare(b)));
  const toggle = (id: number) => (selected = selected.includes(id) ? selected.filter((x) => x !== id) : [...selected, id]);

  $effect(() => {
    if (selected.length) return layers.push('browser', () => (selected = []));
  });

  function pickFor(ids: number[]) {
    const cats = new Set(items.filter((m) => ids.includes(m.id)).map((m) => m.category ?? null));
    catPicker = { ids, current: cats.size === 1 ? [...cats][0] : null };
  }

  async function setCategory(category: string | null) {
    const target = catPicker;
    catPicker = null;
    if (!target) return;
    try {
      await api.call('media_set_category', { ids: target.ids, category });
      for (const m of items) if (target.ids.includes(m.id)) (m.category = category ?? undefined), (m.categoryManual = !!category);
      if (open && target.ids.includes(open.id)) open = { ...open, category: category ?? undefined, categoryManual: !!category };
      if (category && !categories.includes(category)) categories = [...categories, category].sort();
      toasts.show(t('library.categorySetN', { n: target.ids.length }), 'success');
      selected = [];
    } catch (e) {
      toasts.error(e);
    }
  }
</script>

<div class="page">
  {#if !storageAccess.granted}
    <!-- "Check again" re-reads the permission; the effect above then loads the content. -->
    <StorageAccessState />
  {:else}
  <div class="row" data-tour="search">
    <md-outlined-text-field class="grow" label={t('library.search')} value={text} oninput={(e: Event) => ((text = (e.target as any).value), debounced())}>
      <span slot="leading-icon" class="material-symbols-rounded">search</span>
    </md-outlined-text-field>
  </div>

  {#if persons.length}
    <div class="row" style="gap: 6px; flex-wrap: wrap; margin-bottom: 4px; align-items: center">
      <span class="body-s muted" style="display: flex; align-items: center; gap: 4px; margin-right: 4px">
        <Icon name="face" size={16} />{t('tools.persons.title')}:
      </span>
      {#each persons as p (p.id)}
        <button
          class="chip"
          class:tonal={effectivePerson === p.id}
          onclick={() => {
            selectedPerson = effectivePerson === p.id ? null : p.id;
            load();
          }}
        >
          <Icon name="face" size={16} />
          <span>{p.name || t('persons.unnamedN', { n: p.id })}</span>
          <span class="person-count">{p.media}</span>
        </button>
      {/each}
      {#if effectivePerson != null}
        <button class="chip" onclick={() => { selectedPerson = null; if (nav.tab.startsWith('person-')) nav.go('library'); else load(); }}>
          <Icon name="close" size={14} />
          <span>{t('common.reset')}</span>
        </button>
      {/if}
    </div>
  {/if}

  <div class="row" data-tour="filters">
    <div class="segmented" role="radiogroup">
      {#each ['', 'image', 'video'] as k (k)}
        <button role="radio" aria-checked={kind === k} class:on={kind === k} onclick={() => ((kind = k), load())}>{t(`dup.filter.${k || 'all'}`)}</button>
      {/each}
    </div>
    {#each categories as c (c)}
      <button class="chip" class:tonal={category === c} onclick={() => ((category = category === c ? '' : c), load())}><Icon name="label" size={16} /><span>{c}</span></button>
    {/each}
    <label class="row body-m"><md-switch selected={wholeLibrary} onchange={(e: Event) => handleScopeChange((e.target as any).selected)}></md-switch>{t('scope.wholeLibrary')}</label>
    {#if effectivePerson != null}<span class="chip tonal"><Icon name="face" size={16} /><span>{t('library.personFilter')}</span><button aria-label={t('common.remove')} onclick={() => { selectedPerson = null; nav.go('library'); }}><Icon name="close" size={16} /></button></span>{/if}
  </div>

  {#if items.length}
    <div class="thumbs">
      {#each items as m (m.id)}
        <div class="sel-wrap" use:longpress={() => toggle(m.id)}>
          <MediaThumb path={m.path} kind={m.kind} selected={selected.includes(m.id)} onclick={() => (selected.length ? toggle(m.id) : (open = m))}>
            {#snippet corner()}
              <button class="sel-box" role="checkbox" aria-checked={selected.includes(m.id)} aria-label={t('library.select')} onclick={(e) => (e.stopPropagation(), toggle(m.id))}><Icon name={selected.includes(m.id) ? 'check_box' : 'check_box_outline_blank'} size={20} /></button>
            {/snippet}
            {m.caption ?? m.path.split(/[\\/]/).pop()}
          </MediaThumb>
        </div>
      {/each}
    </div>
    {#if selected.length}
      <div class="selection-bar" role="toolbar" aria-label={t('library.selectedN', { n: selected.length })}>
        <md-icon-button aria-label={t('common.deselectAll')} onclick={() => (selected = [])}><Icon name="close" /></md-icon-button>
        <span class="title-s grow">{t('library.selectedN', { n: selected.length })}</span>
        <md-filled-tonal-button onclick={() => pickFor(selected)}><Icon slot="icon" name="category" />{t('library.changeCategory')}</md-filled-tonal-button>
      </div>
    {/if}
    {#if items.length >= limit}<md-outlined-button onclick={() => ((limit += 200), load())}>{t('common.showMore', { n: '…' })}</md-outlined-button>{/if}
  {:else}
    <div class="empty"><Icon name="photo_library" /><span>{t('library.empty')}</span></div>
  {/if}
  {/if}
</div>

{#if open}
  <div class="scrim" role="presentation" onclick={(e) => e.target === e.currentTarget && (open = null)}>
    <div class="sheet large" role="dialog" aria-modal="true" aria-label={open.path}>
      {#if open.kind === 'video'}
        <!-- svelte-ignore a11y_media_has_caption -->
        <video src={mediaUrl(open.path)} controls style="width: 100%; max-height: 60vh; border-radius: 12px; background: #000"></video>
      {:else}
        <img src={mediaUrl(open.path)} alt={open.caption ?? ''} style="width: 100%; max-height: 60vh; object-fit: contain; border-radius: 12px" />
      {/if}
      <div class="stack body-m">
        <div class="title-m">{open.caption ?? open.path.split(/[\\/]/).pop()}</div>
        <div class="row">{#each open.tags as tag (tag)}<span class="chip"><span>{tag}</span></span>{/each}</div>
        <table class="data">
          <tbody>
            <tr><th>{t('common.file')}</th><td class="mono" style="word-break: break-all">{open.path}</td></tr>
            <tr><th>{t('privacy.date')}</th><td>{open.takenAt ? i18n.takenDate(open.takenAt) : i18n.date(open.mtime)}</td></tr>
            <tr><th>{t('library.size')}</th><td>{[i18n.bytes(open.size), open.width && open.height ? `${open.width}×${open.height}` : '', open.duration ? i18n.duration(open.duration) : ''].filter(Boolean).join(' · ')}</td></tr>
            {#if open.camera}<tr><th>{t('privacy.camera')}</th><td>{open.camera}</td></tr>{/if}
            {#if open.lens}<tr><th>{t('privacy.lens')}</th><td>{open.lens}</td></tr>{/if}
            {#if open.place}<tr><th>{t('library.place')}</th><td>{open.place}</td></tr>{/if}
            <tr>
              <th>{t('sort.category')}</th>
              <td>
                {#if open}{@const o = open}
                  <button class="chip" class:tonal={!!o.category} title={t('library.changeCategory')} onclick={() => pickFor([o.id])}>
                    <Icon name="category" size={16} /><span>{o.category ?? t('library.noCategory')}</span>
                    {#if o.categoryManual}<span class="manual body-s">{t('library.manual')}</span>{/if}
                    <Icon name="edit" size={16} />
                  </button>
                {/if}
              </td>
            </tr>
            {#if open.persons && open.persons.length}
              <tr>
                <th>{t('tools.persons.title')}</th>
                <td>
                  <div class="row" style="gap: 6px; flex-wrap: wrap">
                    {#each open.persons as name (name)}
                      <span class="chip tonal"><Icon name="face" size={16} /><span>{name}</span></span>
                    {/each}
                  </div>
                </td>
              </tr>
            {/if}
            {#if open.ocr}<tr><th>{t('library.ocr')}</th><td>{open.ocr}</td></tr>{/if}
          </tbody>
        </table>
        {#if open.place}<WikiLookup query={open.place.split(',')[0]} />{/if}
      </div>
      <div class="actions"><md-filled-button onclick={() => (open = null)}>{t('common.close')}</md-filled-button></div>
    </div>
  </div>
{/if}

{#if catPicker}
  <CategoryPickerSheet count={catPicker.ids.length} categories={allCategories} current={catPicker.current} onpick={setCategory} onclose={() => (catPicker = null)} />
{/if}

<style>
  .sel-wrap { display: contents; }
  .sel-box { all: unset; cursor: pointer; display: grid; place-items: center; width: 28px; height: 28px; border-radius: 6px; background: color-mix(in srgb, var(--md-sys-color-surface) 80%, transparent); color: var(--md-sys-color-on-surface); }
  .chip .manual { padding: 0 6px; border-radius: 8px; background: var(--md-sys-color-tertiary-container); color: var(--md-sys-color-on-tertiary-container); font-size: 11px; }
  .person-count {
    font-size: 11px;
    font-weight: bold;
    padding: 1px 6px;
    border-radius: 10px;
    background: var(--md-sys-color-surface-container-highest);
    margin-left: 2px;
  }
</style>
