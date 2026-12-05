<script lang="ts">
  // 本編（S05）の通知の割り込み。新しく届いた世間の声を、画面の端に 1 件ずつ時間差で差し込む。
  // 電話（上司・取引先）は着信画面ふう、それ以外は通知ふう。誘導の声かどうかでは見た目を変えない。
  // 深夜帯に入ったとき・朝になったときの短い帯もここに出す。操作は妨げない（pointer-events: none）。
  // 一覧（世間の声の欄）には残る。字幕は別に読み上げるので、この通知は読み上げ対象にしない。
  import { onDestroy, untrack } from 'svelte';
  import { t, loc, setLang } from '../../i18n';
  import { cues, play, scenario, settings } from '../store';
  import {
    formatClock, mediaGlyph, mediaLabelKey, nightBanner, toastKind, voiceViews, type VoiceItem,
  } from './logic';
  import { claimBannerCues, takeNewVoiceStart } from './warRoomMemory';

  /** 通知を 1 件出してから次を出すまでの間隔（ミリ秒） */
  const STAGGER_MS = 1100;
  /** 1 件を出しておく時間（ミリ秒） */
  const SHOW_MS = 4800;
  /** 同時に出す最大件数 */
  const MAX_VISIBLE = 2;
  /** 深夜・夜明けの帯を出しておく時間（ミリ秒） */
  const BANNER_MS = 4500;

  interface Toast { key: string; voice: VoiceItem }

  let visible = $state<Toast[]>([]);
  let banner = $state<'enter' | 'dawn' | null>(null);
  const pending: Toast[] = [];
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let feeding = false;
  let seq = 0;
  let bannerTimer: ReturnType<typeof setTimeout> | null = null;

  function later(fn: () => void, ms: number): ReturnType<typeof setTimeout> {
    const id = setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
    return id;
  }

  function feed(): void {
    if (feeding) return;
    feeding = true;
    const next = (): void => {
      const toast = pending.shift();
      if (!toast) {
        feeding = false;
        return;
      }
      visible = [...visible, toast].slice(-MAX_VISIBLE);
      later(() => {
        visible = visible.filter((v) => v !== toast);
      }, SHOW_MS);
      later(next, STAGGER_MS);
    };
    next();
  }

  $effect(() => {
    const state = $play;
    const current = $scenario;
    if (!state || !current) return;
    const items = voiceViews(state, current);
    const from = takeNewVoiceStart(state.startedAt, items.length);
    const fresh = items.slice(from);
    if (fresh.length === 0) return;
    for (const voice of fresh) {
      seq += 1;
      pending.push({ key: `${voice.id}:${seq}`, voice });
    }
    untrack(feed);
  });

  $effect(() => {
    const list = $cues;
    if (!claimBannerCues(list)) return;
    const kind = nightBanner(list);
    if (!kind) return;
    banner = kind;
    if (bannerTimer !== null) clearTimeout(bannerTimer);
    bannerTimer = setTimeout(() => {
      banner = null;
      bannerTimer = null;
    }, BANNER_MS);
  });

  onDestroy(() => {
    for (const id of timers) clearTimeout(id);
    timers.clear();
    if (bannerTimer !== null) clearTimeout(bannerTimer);
  });

  /** 同時に出すのは最大 2 件（深夜・夜明けの帯が出ている間は 1 件） */
  const shown = $derived(visible.slice(banner ? -1 : -MAX_VISIBLE));

  const labelOf = $derived.by(() => {
    setLang($settings.lang);
    const role = $play?.role;
    return (voice: VoiceItem): string => {
      const who = t(mediaLabelKey(voice.media, role));
      if (voice.media === 'boss' || voice.media === 'vendor') return t('sb.caption.call', { who });
      if (voice.media === 'attacker') return t('sb.caption.mail', { who });
      return t('sb.caption.notify', { media: who });
    };
  });
</script>

<div class="notice-layer" data-notice-layer>
  {#if banner}
    <p class="time-banner" data-time-banner={banner} role="status">
      {t(banner === 'enter' ? 'sb.night.enter' : 'sb.night.dawn')}
    </p>
  {/if}
  <div class="toasts" aria-hidden="true">
    {#each shown as toast (toast.key)}
      <div class="toast toast--{toastKind(toast.voice.media)}" data-media={toast.voice.media} data-toast>
        <span class="toast-glyph">{mediaGlyph(toast.voice.media)}</span>
        <span class="toast-label">{labelOf(toast.voice)}</span>
        <span class="toast-text">{loc(toast.voice.text)}</span>
        <time class="toast-time">{formatClock(toast.voice.at)}</time>
      </div>
    {/each}
  </div>
</div>

<style>
  /* PC: 右列の上端に確保した通知欄（世間の声の一覧を覆わない）。1 件は 1 行の細い帯 */
  .notice-layer {
    grid-column: 1 / -1;
    display: grid;
    align-content: start;
    gap: 0.3rem;
    min-height: 4.6rem;
    pointer-events: none;
  }
  .toasts {
    display: grid;
    gap: 0.3rem;
  }
  .time-banner {
    display: flex;
    align-items: center;
    height: 2.1rem;
    margin: 0;
    padding: 0 0.7rem;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-left: 6px solid var(--accent);
    border-radius: 6px;
    background: var(--panel);
    color: var(--text);
    font-size: 0.9rem;
    font-weight: 700;
    white-space: nowrap;
    text-overflow: ellipsis;
    animation: notice-in 0.35s ease-out both;
  }
  .time-banner[data-time-banner='dawn'] {
    border-left-color: var(--warn);
  }
  .toast {
    display: flex;
    align-items: center;
    gap: 0.5rem;
    height: 2.1rem;
    padding: 0 0.6rem;
    overflow: hidden;
    border: 1px solid var(--line-strong);
    border-left: 5px solid var(--card-question-line);
    border-radius: 6px;
    background: var(--card-question);
    color: var(--text);
    font-size: 0.82rem;
    animation: notice-in 0.35s ease-out both;
  }
  /* 媒体ごとの面と左線。色だけに頼らず、媒体名と種類（着信・通知）を文字でも出す */
  .toast[data-media='sns'] { border-left-color: var(--card-sns-line); background: var(--card-sns); }
  .toast[data-media='news'] { border-left-color: var(--card-news-line); background: var(--card-news); }
  .toast[data-media='board'] { border-left-color: var(--card-board-line); background: var(--card-board); }
  .toast[data-media='chat'] { border-left-color: var(--card-chat-line); background: var(--card-chat); }
  .toast[data-media='boss'] { border-left-color: var(--card-phone-line); background: var(--card-phone); }
  .toast[data-media='vendor'] { border-left-color: var(--card-mail-line); background: var(--card-mail); }
  .toast[data-media='attacker'] { border-left-color: var(--card-attacker-line); background: var(--card-attacker); }
  .toast-glyph {
    flex: 0 0 auto;
    min-width: 1.3rem;
    border: 1px solid var(--line-strong);
    border-radius: 3px;
    text-align: center;
    font-weight: 700;
    line-height: 1.4;
  }
  .toast-label {
    flex: 0 0 auto;
    font-weight: 700;
    white-space: nowrap;
  }
  .toast-text {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    color: var(--text-soft);
    text-overflow: ellipsis;
    white-space: nowrap;
  }
  .toast-time {
    flex: 0 0 auto;
    color: var(--muted);
    font-size: 0.75rem;
    font-variant-numeric: tabular-nums;
  }
  /* 着信画面ふう: 同じ高さのまま、枠と文字を太く目立たせる */
  .toast--call {
    border-width: 2px;
    border-left-width: 8px;
    font-size: 0.9rem;
  }
  .toast--call .toast-label {
    font-size: 1rem;
    font-weight: 800;
  }
  .toast--call .toast-text {
    color: var(--text);
    font-weight: 600;
  }
  .toast--call .toast-glyph {
    min-width: 1.6rem;
    border-width: 2px;
    border-radius: 50%;
    font-size: 0.95rem;
  }
  @keyframes notice-in {
    from { transform: translateX(24px); opacity: 0; }
    to { transform: translateX(0); opacity: 1; }
  }
  :global(.reduce-motion) .toast,
  :global(.reduce-motion) .time-banner {
    animation: none;
  }
  @media (prefers-reduced-motion: reduce) {
    .toast,
    .time-banner {
      animation: none;
    }
  }
  /* スマートフォン: 画面の下（字幕の位置）に 1 件だけ 1 行で出す。状況の本文と選択肢は隠さない。
     字幕の「いま起きたこと」（声の分）は、この通知と同じ内容なので見えなくしている */
  @media (max-width: 639px) {
    .notice-layer {
      position: fixed;
      right: 0.5rem;
      bottom: 3rem;
      left: 0.5rem;
      z-index: 36;
      min-height: 0;
      gap: 0.25rem;
    }
    .toast:not(:last-child) {
      display: none;
    }
    .time-banner {
      height: 1.8rem;
      font-size: 0.8rem;
    }
    .toast {
      height: 2rem;
    }
  }
  @media print {
    .notice-layer {
      display: none;
    }
  }
</style>
