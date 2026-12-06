<script lang="ts">
  // S05 上部バー: n回目・時計・発生からの時間・期限の札・4ゲージ・臆病ゲージ（数値と文字で必ず出す）
  // 演出は「時間の重み」と「ゲージの変化」だけ。点数・正誤・増減の数字は出さない。
  import { onDestroy, untrack, type Snippet } from 'svelte';
  import type { GameTime, PlayState, Scenario } from '../../engine/types';
  import { t, loc } from '../../i18n';
  import { deadlineViews, elapsedHours, formatClock, gaugeViews, interpolateClock, remainingRatio } from './logic';
  import { motionReduced } from './motion';
  import { clockFrom, gaugesFrom, rememberClock, rememberGauges } from './warRoomMemory';

  let { play, scenario, lead, trail }: {
    play: PlayState;
    scenario: Scenario;
    /** 先頭に置くもの（人物画など） */
    lead?: Snippet;
    /** 末尾に置くもの（中断ボタンなど） */
    trail?: Snippet;
  } = $props();

  /** 時計の数字を前の時刻から新しい時刻まで早回しする時間（ミリ秒） */
  const ROLL_MS = 800;
  /** ゲージの強調を付けておく時間（ミリ秒） */
  const PULSE_MS = 1400;

  const gauges = $derived(gaugeViews(play.gauges));
  const deadlines = $derived(deadlineViews(play, scenario));
  const coward = $derived(Math.min(4, Math.max(0, play.cowardStreak)));
  const hours = $derived(elapsedHours(scenario.start, play.clock));

  // ---- 時計の早回し。本物の数字（.time）は常に新しい時刻で、早回しの数字は上に重ねるだけ ----
  let rollClock = $state<GameTime | null>(null);
  let lastClockSig = '';
  let rollFrame = 0;

  $effect(() => {
    const target = play.clock;
    const key = play.startedAt;
    const reduced = $motionReduced;
    const sig = `${key}:${target.day}:${target.minutes}`;
    if (reduced && untrack(() => rollClock) !== null) {
      cancelAnimationFrame(rollFrame);
      rollClock = null;
    }
    if (sig === lastClockSig) return;
    lastClockSig = sig;
    const from = clockFrom(key);
    rememberClock(key, target);
    if (reduced || !from || (from.day === target.day && from.minutes === target.minutes)) {
      rollClock = null;
      return;
    }
    cancelAnimationFrame(rollFrame);
    const startedAt = performance.now();
    const step = (now: number): void => {
      const progress = (now - startedAt) / ROLL_MS;
      if (progress >= 1) {
        rollClock = null;
        return;
      }
      // 終わりに向かって減速する（早回しが止まる感じ）
      rollClock = interpolateClock(from, target, 1 - (1 - progress) ** 3);
      rollFrame = requestAnimationFrame(step);
    };
    rollClock = from;
    rollFrame = requestAnimationFrame(step);
  });

  // ---- ゲージの変化の強調。上がっても下がっても同じ見た目にする ----
  let pulsing = $state<Record<string, boolean>>({});
  let pulseTimer: ReturnType<typeof setTimeout> | null = null;

  $effect(() => {
    const now: Record<string, number> = { coward };
    for (const g of gauges) now[g.key] = g.value;
    const before = gaugesFrom(play.startedAt);
    rememberGauges(play.startedAt, now);
    if (!before || $motionReduced) return;
    const changed: Record<string, boolean> = {};
    for (const [key, value] of Object.entries(now)) {
      if (before[key] !== undefined && before[key] !== value) changed[key] = true;
    }
    if (Object.keys(changed).length === 0) return;
    pulsing = changed;
    if (pulseTimer !== null) clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
      pulsing = {};
      pulseTimer = null;
    }, PULSE_MS);
  });

  onDestroy(() => {
    cancelAnimationFrame(rollFrame);
    if (pulseTimer !== null) clearTimeout(pulseTimer);
  });
</script>

<header class="topbar" aria-label={t('sb.main.aria')}>
  <div class="primary">
    {@render lead?.()}
    <span class="play-count">{t('sb.play.count', { n: play.playCount })}</span>
    <span class="clock-group" data-tour="clock">
      <span class="clock">
        <span class="day">{t('sb.clock.day', { day: play.clock.day })}</span>
        <span class="time-wrap">
          <span class="time" class:is-rolling={rollClock !== null}>{formatClock(play.clock)}</span>
          {#if rollClock}
            <span class="time-roll" aria-hidden="true">{formatClock(rollClock)}</span>
          {/if}
        </span>
      </span>
      <span class="phase">{t(`sb.phase.${play.phase}`)}</span>
      <span class="elapsed" data-elapsed>{t('sb.elapsed', { hours })}</span>
    </span>
    <span class="trail">{@render trail?.()}</span>
  </div>

  <div class="lower">
    <div class="deadlines" aria-label={t('sb.deadline.heading')} data-tour="deadlines">
      {#if deadlines.length === 0}
        <span class="deadline safe">{t('sb.deadline.none')}</span>
      {/if}
      {#each deadlines as d (d.id)}
        {@const ratio = remainingRatio(scenario.start, play.deadlines.find((x) => x.id === d.id)?.dueAt ?? play.clock, play.clock)}
        <div class="deadline {d.status}" data-status={d.status}>
          <span class="deadline-label" title={d.label ? loc(d.label) : undefined}>
            {d.label ? t('sb.deadline.label', { label: loc(d.label) }) : t('sb.deadline.fallback')}
          </span>
          <span class="deadline-text">{t(d.textKey, d.vars)}</span>
          <span class="deadline-bar" aria-hidden="true"><span class="deadline-fill" style="width: {Math.round(ratio * 100)}%"></span></span>
        </div>
      {/each}
    </div>

    <div class="gauges" aria-label={t('sb.gauge.section')} data-tour="gauges">
      {#each gauges as g (g.key)}
        <div class="gauge" data-gauge={g.key} class:is-pulse={pulsing[g.key]}>
          <span class="gauge-text">
            {t(g.labelKey)} <strong>{g.value}</strong>／<span class="level">{t(g.levelKey)}</span>
          </span>
          <span class="meter" aria-hidden="true"><span class="fill" style="width: {g.value}%"></span></span>
        </div>
      {/each}
      <div class="gauge coward" data-gauge="coward" class:is-pulse={pulsing.coward}>
        <span class="gauge-text">{t('sb.gauge.coward')} <strong>{coward}</strong>／4</span>
        <span class="meter" aria-hidden="true"><span class="fill" style="width: {coward * 25}%"></span></span>
      </div>
    </div>
  </div>
</header>

<style>
  .topbar {
    display: grid;
    gap: 0.45rem 1rem;
    padding: 0.55rem 0.8rem;
    border: 1px solid var(--line-strong);
    border-radius: 8px;
    background: var(--panel);
    color: var(--text);
    font-size: 0.9rem;
  }
  .primary {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.9rem;
  }
  /* 案内で「時計と経過時間」をひとまとまりで指すための枠 */
  .clock-group {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 0.3rem 0.9rem;
  }
  .play-count {
    font-weight: 700;
    color: var(--accent);
  }
  .clock {
    display: inline-flex;
    gap: 0.5rem;
    align-items: baseline;
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
  }
  .clock .day {
    font-size: 1.05rem;
    font-weight: 700;
  }
  .time-wrap {
    position: relative;
    display: inline-block;
  }
  .clock .time,
  .clock .time-roll {
    font-size: 2.1rem;
    line-height: 1.1;
    font-weight: 700;
    letter-spacing: 0.04em;
  }
  /* 早回し中は、本物の数字を見えなくして、同じ位置に回っている数字を重ねる */
  .clock .time.is-rolling {
    visibility: hidden;
  }
  .clock .time-roll {
    position: absolute;
    inset: 0;
    color: var(--accent-strong);
  }
  .phase {
    color: var(--muted);
    border: 1px solid var(--line-strong);
    border-radius: 999px;
    padding: 0 0.5rem;
    font-size: 0.8rem;
    white-space: nowrap;
  }
  .elapsed {
    color: var(--text-soft);
    font-size: 0.85rem;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
  }
  .trail {
    margin-left: auto;
  }
  .trail :global(.abort) {
    white-space: nowrap;
  }
  .lower {
    display: grid;
    gap: 0.45rem 1rem;
  }
  /* 期限の札: 名前・大きな残り時間・残りを示す棒。色だけでなく太さと文字でも伝える */
  .deadlines {
    display: flex;
    flex-wrap: wrap;
    gap: 0.4rem 0.6rem;
  }
  .deadline {
    display: grid;
    gap: 0.1rem;
    min-width: 9.5rem;
    flex: 1 1 9.5rem;
    max-width: 18rem;
    padding: 0.3rem 0.6rem;
    border: 1px solid var(--line-strong);
    border-radius: 6px;
    background: var(--bg-soft);
    color: var(--muted);
  }
  .deadline.safe:only-child {
    flex: 0 1 auto;
  }
  .deadline-label {
    font-size: 0.78rem;
    font-weight: 600;
    overflow-wrap: anywhere;
  }
  .deadline-text {
    color: var(--text);
    font-size: 1.15rem;
    line-height: 1.3;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .deadline-bar {
    display: block;
    height: 6px;
    overflow: hidden;
    border-radius: 3px;
    background: var(--line);
  }
  .deadline-fill {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.6s ease;
  }
  /* 期限の赤: 点滅させずに色と太さで伝える（10.4） */
  .deadline[data-status='warn'] {
    border-color: var(--warn);
    border-width: 2px;
    color: var(--warn);
  }
  .deadline[data-status='warn'] .deadline-text {
    color: var(--warn);
    font-weight: 800;
  }
  .deadline[data-status='warn'] .deadline-fill {
    background: var(--warn);
  }
  .deadline[data-status='over'] {
    border-color: var(--danger);
    border-width: 3px;
    background: var(--danger-dim);
    color: var(--danger);
  }
  .deadline[data-status='over'] .deadline-text {
    color: var(--danger);
    font-weight: 900;
  }
  .deadline[data-status='over'] .deadline-label {
    font-weight: 800;
  }
  .deadline[data-status='over'] .deadline-fill {
    background: var(--danger);
  }
  .gauges {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(8.5rem, 1fr));
    gap: 0.35rem 0.8rem;
  }
  .gauge {
    display: grid;
    gap: 0.2rem;
    min-width: 0;
    padding: 0.1rem 0.25rem;
    border-radius: 4px;
  }
  .gauge-text {
    font-size: 0.82rem;
    line-height: 1.4;
    overflow-wrap: anywhere;
  }
  .gauge-text strong {
    font-variant-numeric: tabular-nums;
  }
  .level {
    color: var(--muted);
  }
  .meter {
    display: block;
    height: 8px;
    border-radius: 4px;
    background: var(--line);
    overflow: hidden;
  }
  .fill {
    display: block;
    height: 100%;
    background: var(--accent);
    transition: width 0.7s ease;
  }
  .gauge[data-gauge='flame'] .fill {
    background: var(--gauge-flame);
  }
  .gauge[data-gauge='trust'] .fill {
    background: var(--gauge-trust);
  }
  .gauge[data-gauge='stamina'] .fill {
    background: var(--gauge-stamina);
  }
  .coward .fill {
    background: var(--gauge-coward);
  }
  /* 変わったゲージの強調。上がっても下がっても同じ中立の見た目で、1回だけ（点滅しない） */
  .gauge.is-pulse {
    animation: gauge-pulse 1.4s ease-out 1;
  }
  @keyframes gauge-pulse {
    0% { background: var(--pulse); box-shadow: 0 0 0 2px var(--pulse); }
    100% { background: transparent; box-shadow: 0 0 0 2px transparent; }
  }
  :global(.reduce-motion) .gauge.is-pulse {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .gauge.is-pulse {
      animation: none;
    }
    .fill,
    .deadline-fill {
      transition: none;
    }
  }

  /* PC: 上の段に時計、下の段は左に期限、右にゲージ */
  @media (min-width: 1024px) {
    .lower {
      grid-template-columns: minmax(0, 1fr) minmax(0, 1.25fr);
      align-items: start;
    }
    .gauges {
      grid-template-columns: repeat(3, minmax(0, 1fr));
    }
  }

  /* スマートフォン: 小さくまとめる（上に貼り付くので高さを抑える） */
  @media (max-width: 639px) {
    .topbar {
      gap: 0.3rem;
      padding: 0.35rem 0.5rem;
      font-size: 0.8rem;
    }
    .primary {
      display: grid;
      grid-template-columns: auto auto 1fr;
      grid-template-areas:
        'count clock trail'
        'phase elapsed elapsed';
      align-items: center;
      gap: 0.1rem 0.6rem;
    }
    .primary > :global(.game-bar__portrait) {
      display: none;
    }
    .play-count { grid-area: count; }
    .clock { grid-area: clock; }
    .phase { grid-area: phase; justify-self: start; }
    .elapsed { grid-area: elapsed; }
    .trail { grid-area: trail; justify-self: end; margin-left: 0; }
    .trail :global(.abort) {
      padding: 0.15rem 0.45rem;
      font-size: 0.68rem;
    }
    .clock .day {
      font-size: 0.85rem;
    }
    .clock .time,
    .clock .time-roll {
      font-size: 1.5rem;
    }
    .phase {
      font-size: 0.7rem;
    }
    .elapsed {
      font-size: 0.75rem;
    }
    .play-count {
      font-size: 0.75rem;
    }
    .lower {
      gap: 0.3rem;
    }
    .deadlines {
      flex-wrap: nowrap;
      gap: 0.3rem;
    }
    .deadline {
      min-width: 0;
      flex: 1 1 0;
      max-width: none;
      padding: 0.15rem 0.4rem;
    }
    .deadline-label {
      overflow: hidden;
      font-size: 0.62rem;
      line-height: 1.3;
      text-overflow: ellipsis;
      white-space: nowrap;
    }
    .deadline-text {
      font-size: 0.9rem;
    }
    .deadline-bar {
      height: 4px;
    }
    .gauges {
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 0.15rem 0.4rem;
    }
    .gauge {
      padding: 0;
    }
    .gauge-text {
      font-size: 0.68rem;
      line-height: 1.25;
    }
    .meter {
      height: 6px;
    }
  }
</style>
