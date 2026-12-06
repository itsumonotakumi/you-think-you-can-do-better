<script lang="ts">
  // タイトルの「遊び方」。ゲームの流れを 1 画面で説明する（称号一覧と同じ <dialog> の重ね方）。
  // 本編の案内をもう一度出すための印の消去もここで行う。正誤は書かない。
  import { onMount } from 'svelte';
  import { RANK_THRESHOLDS } from '../../engine/types';
  import { t } from '../../i18n';
  import { clearTutorialSeen } from '../../storage';

  let { onBack = () => {} }: { onBack?: () => void } = $props();

  const FLOW = [1, 2, 3, 4, 5, 6] as const;
  const RANKS = ['S', 'A', 'B', 'C'] as const;

  let dialogEl: HTMLDialogElement | undefined = $state();
  let headingEl: HTMLHeadingElement | undefined = $state();
  let replayReady = $state(false);
  /** 開く前にフォーカスがあった要素。閉じたら戻す */
  let opener: HTMLElement | null = null;

  onMount(() => {
    const active = document.activeElement;
    opener = active instanceof HTMLElement ? active : null;
    if (dialogEl && !dialogEl.open) dialogEl.showModal();
    // 最初に見えるのは先頭（見出し）にする。最初のボタンへ飛んで、途中から始まらないように
    headingEl?.focus({ preventScroll: true });
    dialogEl?.scrollTo(0, 0);
    return () => {
      if (dialogEl?.open) dialogEl.close();
      opener?.focus();
      opener = null;
    };
  });

  function handleCancel(event: Event): void {
    event.preventDefault();
    onBack();
  }

  function replayTour(): void {
    clearTutorialSeen();
    replayReady = true;
  }
</script>

<dialog
  bind:this={dialogEl}
  class="howto"
  data-part="howto"
  aria-labelledby="howto-heading"
  oncancel={handleCancel}
>
  <section class="screen screen--narrow">
    <header class="screen-head">
      <h1 id="howto-heading" tabindex="-1" bind:this={headingEl}>{t('tut.howto.title')}</h1>
    </header>

    <section class="block">
      <h2>{t('tut.howto.goal.heading')}</h2>
      <p>{t('tut.howto.goal.body')}</p>
    </section>

    <section class="block">
      <h2>{t('tut.howto.flow.heading')}</h2>
      <ol class="flow">
        {#each FLOW as n (n)}
          <li>{t(`tut.howto.flow.${n}`)}</li>
        {/each}
      </ol>
    </section>

    <section class="block">
      <h2>{t('tut.howto.modes.heading')}</h2>
      <ul class="plain">
        <li>{t('tut.howto.modes.normal')}</li>
        <li>{t('tut.howto.modes.hard')}</li>
      </ul>
    </section>

    <section class="block">
      <h2>{t('tut.howto.rank.heading')}</h2>
      <p>{t('tut.howto.rank.body')}</p>
      <ul class="plain ranks">
        {#each RANKS as rank (rank)}
          <li>{t(`tut.howto.rank.${rank}`, { points: RANK_THRESHOLDS[rank] })}</li>
        {/each}
        <li>{t('tut.howto.rank.D')}</li>
      </ul>
      <p class="note">{t('tut.howto.rank.note')}</p>
    </section>

    <section class="block">
      <h2>{t('tut.howto.replay.heading')}</h2>
      <p>{t('tut.howto.replay.body')}</p>
      <button type="button" class="btn" data-howto-replay disabled={replayReady} onclick={replayTour}>
        {t('tut.howto.replay.button')}
      </button>
      {#if replayReady}
        <p class="note" role="status" data-howto-replay-done>{t('tut.howto.replay.done')}</p>
      {/if}
    </section>

    <div class="actions">
      <button type="button" class="btn btn--primary" onclick={onBack}>{t('tut.howto.close')}</button>
    </div>
  </section>
</dialog>

<style>
  .howto {
    position: fixed;
    inset: 0;
    z-index: 40;
    width: 100%;
    height: 100%;
    max-width: none;
    max-height: none;
    margin: 0;
    padding: 0;
    border: 0;
    overflow-y: auto;
    background: var(--bg);
    color: var(--text);
  }
  #howto-heading:focus {
    outline: none;
  }
  .block {
    margin: 0 0 1rem;
    padding: 0.7rem 0.85rem;
    border: 1px solid var(--line);
    border-radius: 8px;
    background: var(--bg-soft);
  }
  .block h2 {
    margin: 0 0 0.4rem;
    font-size: 1rem;
  }
  .block p {
    margin: 0.3rem 0;
    line-height: 1.7;
  }
  .flow,
  .plain {
    margin: 0.3rem 0;
    padding-left: 1.3rem;
    line-height: 1.7;
  }
  .flow li,
  .plain li {
    margin: 0.2rem 0;
  }
  .ranks {
    list-style: none;
    padding-left: 0;
  }
  .note {
    color: var(--muted);
    font-size: 0.85em;
  }
  .block .btn {
    margin-top: 0.4rem;
  }
  .actions {
    display: flex;
    justify-content: flex-end;
    margin-top: 1rem;
  }
  @media (max-width: 639px) {
    .actions .btn {
      width: 100%;
    }
  }
</style>
