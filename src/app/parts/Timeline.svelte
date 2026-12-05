<script lang="ts">
  // 事件の年表: これまでの自分の判断を時刻つきで並べる。点数・正誤は出さない。畳める。
  import type { Scenario, PlayState } from '../../engine/types';
  import { t, loc } from '../../i18n';
  import { formatClock, timelineItems } from './logic';

  let { play, scenario }: { play: PlayState; scenario: Scenario } = $props();

  const items = $derived(timelineItems(play, scenario));
</script>

<details class="timeline" data-part="timeline">
  <summary>{t('sb.timeline.heading', { count: items.length })}</summary>
  {#if items.length === 0}
    <p class="empty">{t('sb.timeline.empty')}</p>
  {:else}
    <ol class="list">
      {#each items as item, index (item.pointId + ':' + index)}
        <li>
          <span class="when">{t('sb.clock.day', { day: item.at.day })} {formatClock(item.at)}</span>
          <span class="what">{item.text ? loc(item.text) : t('sb.timeline.unknown')}</span>
        </li>
      {/each}
    </ol>
  {/if}
</details>

<style>
  .timeline {
    margin-top: 0.6rem;
    padding: 0.4rem 0.6rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg-soft);
  }
  summary {
    cursor: pointer;
    color: var(--text-soft);
    font-size: 0.85rem;
    font-weight: 600;
  }
  summary:focus-visible {
    outline: 2px solid var(--focus);
    outline-offset: 2px;
  }
  .list {
    display: grid;
    gap: 0.4rem;
    margin: 0.5rem 0 0;
    padding: 0 0 0 0.9rem;
    border-left: 2px solid var(--line-strong);
    list-style: none;
  }
  li {
    display: grid;
    gap: 0.05rem;
  }
  .when {
    color: var(--muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  .what {
    font-size: 0.85rem;
    line-height: 1.55;
  }
  .empty {
    margin: 0.4rem 0 0;
    color: var(--muted);
    font-size: 0.85rem;
  }
</style>
