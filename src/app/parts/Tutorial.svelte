<script lang="ts">
  // 本編（S05）の案内（コーチマーク）。部品を 1 つずつ目立たせ、近くに短い説明を出す。
  // 正誤は示さない。フォーカスは案内の中に閉じ込め、Esc でスキップ、Enter / → で次へ進む。
  import { onMount, tick, untrack } from 'svelte';
  import { t } from '../../i18n';
  import { motionReduced } from './motion';
  import { cardWidth, placeCard, scrollDelta, type Box, type TourStep } from './tutorial';

  let { steps, onstep, onclose }: {
    steps: TourStep[];
    /** 歩が変わったとき（部品が隠れていたら、呼び出し側が表示を切り替える） */
    onstep?: (step: TourStep) => void;
    /** 閉じたとき。最後まで見たら completed、スキップなら false */
    onclose: (completed: boolean) => void;
  } = $props();

  const MARGIN = 12;

  let index = $state(0);
  let target = $state<Box | null>(null);
  let viewport = $state({ width: 0, height: 0 });
  let cardHeight = $state(0);
  let ready = $state(false);
  let root: HTMLDivElement | undefined = $state();
  let nextButton: HTMLButtonElement | undefined = $state();

  const step = $derived(steps[index] ?? steps[0]);
  const total = $derived(steps.length);
  const isLast = $derived(index >= total - 1);
  const width = $derived(cardWidth(viewport.width, MARGIN));
  const placement = $derived(placeCard(target, { width, height: cardHeight }, viewport, { margin: MARGIN }));

  let opener: HTMLElement | null = null;
  let frame = 0;
  let targetEl: Element | null = null;

  function measure(): void {
    viewport = { width: document.documentElement.clientWidth, height: window.innerHeight };
    const el = targetEl;
    if (!el) {
      target = null;
      return;
    }
    const r = el.getBoundingClientRect();
    target = r.width > 0 && r.height > 0
      ? { left: r.left, top: r.top, width: r.width, height: r.height }
      : null;
  }

  function schedule(): void {
    if (frame) return;
    frame = requestAnimationFrame(() => {
      frame = 0;
      measure();
    });
  }

  /** 上に貼り付く上部バーの下端。対象をその下に出すための基準 */
  function barBottom(): number {
    const bar = document.querySelector('.game-bar');
    return bar ? bar.getBoundingClientRect().bottom : 0;
  }

  async function focusStep(): Promise<void> {
    const current = steps[index];
    if (!current) return;
    onstep?.(current);
    await tick();
    targetEl = document.querySelector(current.selector);
    measure();
    if (targetEl && !targetEl.closest('.game-bar')) {
      const r = targetEl.getBoundingClientRect();
      const delta = scrollDelta(
        { left: r.left, top: r.top, width: r.width, height: r.height },
        window.innerHeight,
        barBottom(),
        cardHeight + MARGIN * 2,
      );
      if (delta !== 0) {
        window.scrollBy({ top: delta, behavior: $motionReduced ? 'auto' : 'smooth' });
      }
    }
    measure();
    ready = true;
    // 「戻る」が使えなくなったときなどにフォーカスが外れたら、案内の中へ戻す
    await tick();
    if (root && !root.contains(document.activeElement)) nextButton?.focus();
  }

  // 歩が変わるたびに、対象を探し直して見える所へ動かす
  $effect(() => {
    void index;
    untrack(() => {
      void focusStep();
    });
  });

  // 対象の大きさが変わったとき（文章が 1 文字ずつ出るなど）も枠を合わせ直す
  $effect(() => {
    void index;
    const el = targetEl;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(() => schedule());
    observer.observe(el);
    return () => observer.disconnect();
  });

  function go(delta: number): void {
    const next = index + delta;
    if (next < 0) return;
    if (next >= total) {
      onclose(true);
      return;
    }
    index = next;
  }

  function focusables(): HTMLElement[] {
    return root ? [...root.querySelectorAll<HTMLElement>('button:not(:disabled)')] : [];
  }

  function handleKey(event: KeyboardEvent): void {
    if (event.metaKey || event.ctrlKey || event.altKey) return;
    const stop = (): void => {
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    switch (event.key) {
      case 'Escape':
        stop();
        onclose(false);
        return;
      case 'ArrowRight':
        stop();
        go(1);
        return;
      case 'ArrowLeft':
        stop();
        go(-1);
        return;
      case 'Enter':
        // ボタンにフォーカスがあるときは、そのボタンの操作に任せる
        if (event.target instanceof HTMLButtonElement) return;
        stop();
        go(1);
        return;
      case 'Tab': {
        const items = focusables();
        const first = items[0];
        const last = items[items.length - 1];
        if (!first || !last) return;
        const active = document.activeElement;
        if (!root?.contains(active)) {
          stop();
          first.focus();
        } else if (event.shiftKey && active === first) {
          stop();
          last.focus();
        } else if (!event.shiftKey && active === last) {
          stop();
          first.focus();
        }
        return;
      }
      default:
        // 数字キーなどは、案内が出ている間は本編へ渡さない
        if (/^[0-9]$/.test(event.key)) stop();
    }
  }

  onMount(() => {
    const active = document.activeElement;
    opener = active instanceof HTMLElement && active !== document.body ? active : null;
    measure();
    nextButton?.focus();
    window.addEventListener('keydown', handleKey, true);
    window.addEventListener('resize', schedule);
    window.addEventListener('scroll', schedule, true);
    return () => {
      window.removeEventListener('keydown', handleKey, true);
      window.removeEventListener('resize', schedule);
      window.removeEventListener('scroll', schedule, true);
      if (frame) cancelAnimationFrame(frame);
      if (opener?.isConnected) opener.focus();
      opener = null;
    };
  });
</script>

<div
  bind:this={root}
  class="tour"
  class:is-veil={!placement.spot}
  role="dialog"
  aria-modal="true"
  aria-labelledby="tour-title"
  aria-describedby="tour-body"
  data-tour-dialog
  data-tour-step={step?.id}
>
  {#if placement.spot}
    <div
      class="tour__spot"
      aria-hidden="true"
      style={`left:${placement.spot.left - 4}px;top:${placement.spot.top - 4}px;width:${placement.spot.width + 8}px;height:${placement.spot.height + 8}px`}
    ></div>
  {/if}

  <div
    class="tour__card"
    class:is-ready={ready}
    data-side={placement.side}
    style={`left:${placement.left}px;top:${placement.top}px;width:${width}px`}
    bind:clientHeight={cardHeight}
  >
    <p class="tour__count" aria-label={t('tut.progress.label', { n: index + 1, total })}>
      <span aria-hidden="true">{t('tut.progress', { n: index + 1, total })}</span>
    </p>
    {#if step}
      <h2 id="tour-title" class="tour__title">{t(step.titleKey)}</h2>
      <p id="tour-body" class="tour__body">{t(step.bodyKey)}</p>
    {/if}
    <div class="tour__actions">
      <button type="button" class="btn btn--small btn--ghost" disabled={index === 0} onclick={() => go(-1)}>
        {t('tut.back')}
      </button>
      <button type="button" class="btn btn--small btn--ghost" onclick={() => onclose(false)}>
        {t('tut.skip')}
      </button>
      <button
        type="button"
        class="btn btn--small btn--primary"
        bind:this={nextButton}
        onclick={() => go(1)}
      >{isLast ? t('tut.done') : t('tut.next')}</button>
    </div>
  </div>
</div>

<style>
  .tour {
    position: fixed;
    inset: 0;
    z-index: 60;
    color: var(--text);
  }
  /* 対象が無いときは、全体を暗くするだけ */
  .tour.is-veil {
    background: var(--overlay);
  }
  /* 対象の周りを暗くし、対象を枠で囲む（点滅はしない） */
  .tour__spot {
    position: fixed;
    border: 3px solid var(--accent);
    border-radius: 10px;
    box-shadow: 0 0 0 200vmax var(--overlay);
    pointer-events: none;
  }
  .tour__card {
    position: fixed;
    box-sizing: border-box;
    padding: 0.8rem 0.9rem;
    border: 1px solid var(--line-strong);
    border-radius: 10px;
    background: var(--panel);
    box-shadow: 0 6px 24px rgba(0, 0, 0, 0.28);
    visibility: hidden;
  }
  .tour__card.is-ready {
    visibility: visible;
  }
  .tour__count {
    margin: 0 0 0.2rem;
    color: var(--muted);
    font-size: 0.8rem;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .tour__title {
    margin: 0 0 0.35rem;
    color: var(--text);
    font-size: 1rem;
    font-weight: 700;
  }
  .tour__body {
    margin: 0 0 0.7rem;
    color: var(--text-soft);
    font-size: 0.9rem;
    line-height: 1.7;
  }
  .tour__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.4rem;
  }
  /* 狭い画面でも、3 つのボタンを 1 行に並べる（汎用の小ボタンは全幅になるため上書きする） */
  .tour__actions .btn {
    flex: 1 1 auto;
    width: auto;
  }
  .tour__actions .btn:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
</style>
