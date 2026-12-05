<script module lang="ts">
  import type { PlayState, Rank, Scenario } from '../../engine/types';

  /** ランクの見た目用クラス */
  export function rankClass(rank: Rank): string {
    return `rank-${rank.toLowerCase()}`;
  }

  /** 最初の「通知・公表」の判断を終えた時刻までの時間（時間単位）。無ければ null */
  export function publicationHours(state: PlayState, scenario: Scenario): number | null {
    const role = scenario.roles[state.role];
    if (!role) return null;
    for (const record of state.history) {
      const point = role.points.find((item) => item.id === record.pointId);
      if (!point || point.phase !== 'notify') continue;
      const choice = point.choices.find((item) => item.id === record.choiceId);
      if (!choice) continue;
      const minutes = (record.at.day - scenario.start.day) * 1440
        + (record.at.minutes - scenario.start.minutes) + choice.minutes;
      return Math.max(0, minutes) / 60;
    }
    return null;
  }
</script>

<script lang="ts">
  // S08 エンディング: 結果を一度だけ記録し、ランクと売上見通しを出す
  import { onMount } from 'svelte';
  import { computeResult } from '../../engine';
  import { audio } from '../../audio';
  import { loc, notice, t } from '../../i18n';
  import { loadPlays, loadProcessed, markAchievements, markRanking, markRecorded, recordResult, saveLastPlay, saveProgress } from '../../storage';
  import { loadIndex } from '../../data/loader';
  import { play, scenario, screen, settings } from '../store';
  import {
    buildRankingSubmission, canSubmitRanking, ensureDeleteKey, ensureRankingProfile,
    isRankingEnabled, isValidNickname, loadRankingProfile, mountTurnstile, RANKING_KEYS,
    saveRankingProfile, submitPlay, submissionInput, turnstileSiteKey,
  } from '../ranking';
  import { runFx } from '../effects';
  import { minutesBetween } from '../parts/logic';
  import { headlineFor } from '../headline';
  import { localizedFor } from '../share/data';
  import ShareButton from '../parts/ShareButton.svelte';
  import Headline from '../parts/Headline.svelte';
  import '../effects/effects.css';

  let recorded = false;
  const rankingEnabled = isRankingEnabled();
  import { grantAchievements, representativeTitle } from '../achievements';
  import type { Achievement, SubmissionResult } from '../../engine/types';
  /** このプレイで新しく獲得した称号（#9） */
  let newAchievements = $state<Achievement[]>([]);

  // #7 ランキング: 結果画面で自動送信する。同意チェックや送信ボタンは置かない
  type RankingStatus = 'hidden' | 'waiting' | 'sending' | 'done' | 'failed'
    | 'optout' | 'notfirst' | 'nickname';
  const siteKey = turnstileSiteKey();
  let rankingStatus = $state<RankingStatus>('hidden');
  let rankingResult = $state<SubmissionResult | null>(null);
  let rankingAlready = $state(false);
  let turnstileHost = $state<HTMLDivElement | null>(null);
  let turnstileNonce = $state(0);
  let posting = false;

  function prepareRanking(state: PlayState, current: Scenario): void {
    if (!rankingEnabled) return;
    const processed = loadProcessed();
    const mark = processed?.startedAt === state.startedAt ? processed.ranking : 'none';
    // 一度送ろうとして失敗したまま再読み込みしたときは、自動で送り直さず再送ボタンを出す
    if (mark === 'attempted') {
      rankingStatus = 'failed';
      return;
    }
    if (mark === 'sent') {
      rankingAlready = true;
      rankingStatus = 'done';
      return;
    }
    if (!canSubmitRanking(state, current)) {
      rankingStatus = state.playCount > 1 ? 'notfirst' : 'hidden';
      return;
    }
    const saved = loadRankingProfile();
    if (saved.optOut) {
      rankingStatus = 'optout';
      return;
    }
    if (!isValidNickname(saved.nickname)) {
      rankingStatus = 'nickname';
      return;
    }
    if (saved.lastSubmittedAt !== '' && saved.lastSubmittedAt === state.startedAt) {
      rankingAlready = true;
      rankingStatus = 'done';
      return;
    }
    // 送信に使う端末 ID をここで用意する（初回だけ作られる）
    ensureRankingProfile();
    if (siteKey === '') {
      rankingStatus = 'sending';
      void sendRanking('');
      return;
    }
    rankingStatus = 'waiting';
  }

  async function sendRanking(token: string): Promise<void> {
    if (posting || rankingStatus === 'done') return;
    const state = $play;
    const current = $scenario;
    if (!state || !current) return;
    posting = true;
    rankingStatus = 'sending';
    // 送ろうとしたことを記録する。失敗したまま再読み込みしても自動では送り直さない
    markRanking(state.startedAt, 'attempted');
    try {
      const profile = ensureRankingProfile();
      const deleteKey = ensureDeleteKey();
      const payload = buildRankingSubmission(state, current, {
        ...submissionInput(profile, token),
        ...(deleteKey !== '' ? { deleteKey } : {}),
      });
      if (!payload) {
        rankingStatus = 'failed';
        return;
      }
      const response = await submitPlay(payload);
      if (response.ok) {
        rankingResult = response;
        const next = { ...profile, lastSubmittedAt: state.startedAt };
        saveRankingProfile(next);
        markRanking(state.startedAt, 'sent');
        rankingAlready = false;
        rankingStatus = 'done';
      } else {
        rankingStatus = 'failed';
      }
    } catch {
      rankingStatus = 'failed';
    } finally {
      posting = false;
    }
  }

  function retryRanking(): void {
    if (rankingStatus !== 'failed') return;
    rankingResult = null;
    if (siteKey === '') {
      void sendRanking('');
      return;
    }
    turnstileNonce += 1;
    rankingStatus = 'waiting';
  }

  const result = $derived($play && $scenario ? computeResult($play, $scenario) : null);
  const ending = $derived(result && $scenario ? $scenario.endings[result.rank] : null);
  const prologue = $derived($play?.prologue ?? null);
  const publishedHours = $derived($play && $scenario ? publicationHours($play, $scenario) : null);
  const elapsedHours = $derived(
    $play && $scenario ? Math.max(0, minutesBetween($scenario.start, $play.clock)) / 60 : 0,
  );
  const shownHours = $derived(publishedHours ?? elapsedHours);
  const headlineSource = $derived($play && $scenario ? { state: $play, scenario: $scenario } : null);
  /** シェアに渡す見出しと称号。画面と同じ内容にする */
  const shareHeadline = $derived(
    $play && $scenario ? localizedFor(headlineFor($play, $scenario), $settings.lang) : '',
  );
  const shareTitle = $derived.by(() => {
    const picked = representativeTitle(newAchievements);
    return picked ? localizedFor(picked.title, $settings.lang) : '';
  });

  $effect(() => {
    audio.setVolumes({ bgm: $settings.bgmVolume, se: $settings.seVolume, muted: $settings.muted });
  });

  $effect(() => {
    // ボット対策のウィジェットは、トークン待ちのときだけ描画する
    const host = turnstileHost;
    const status = rankingStatus;
    void turnstileNonce;
    if (!host || status !== 'waiting' || siteKey === '') return;

    let cancelled = false;
    let cleanup: (() => void) | null = null;
    void mountTurnstile(
      host,
      siteKey,
      (token) => {
        if (!cancelled && token !== '') void sendRanking(token);
      },
      $settings.lang === 'en' ? 'en' : 'ja',
    ).then((done) => {
      if (cancelled) {
        done?.();
        return;
      }
      cleanup = done;
    });
    return () => {
      cancelled = true;
      cleanup?.();
      cleanup = null;
    };
  });

  onMount(() => {
    const state = $play;
    const current = $scenario;
    const value = result;
    if (!state || !current || !value) return;

    const startedAt = state.startedAt;
    const processed = loadProcessed();
    const done = processed?.startedAt === startedAt ? processed : null;

    // 再読み込みで結果を出せるよう、進行中のプレイを閉じる前に「最後に終えたプレイ」を残す
    saveLastPlay(state);

    // 結果の記録はこのプレイで一度だけ（再読み込みで記録・回数を増やさない）
    if (!done?.recorded && !recorded) {
      recorded = true;
      recordResult(state.scenarioId, state.role, {
        rank: value.rank,
        score: value.official,
        raw: value.raw,
        playCount: value.playCount,
        at: new Date().toISOString(),
      }, state.mode === 'hard' ? 'hard' : 'normal');
      markRecorded(startedAt);
    }
    saveProgress(null);

    // 称号（#9）: 1回のプレイで決まるものと、積み重ねで決まるものをまとめて判定する。
    // 同じプレイでは二度判定しない（再読み込みで増えないように）
    if (!done?.achievements) {
      const at = new Date().toISOString();
      const grant = (scenarioIds?: string[]): Achievement[] => grantAchievements({
        state, scenario: current, result: value, plays: loadPlays(), scenarioIds, at,
      });
      newAchievements = grant();
      // 全シナリオ制覇は公開中のシナリオ一覧が要る。読み込めたときだけ追加で判定する
      void loadIndex()
        .then((list) => {
          const more = grant(list.map((item) => item.id));
          if (more.length > 0) newAchievements = [...newAchievements, ...more];
        })
        .catch(() => {
          // 一覧が読めなくても、その他の称号は判定済み
        })
        .finally(() => markAchievements(startedAt));
    }

    audio.playBgm(current.endings[value.rank].bgm);
    audio.playSe('stamp');
    runFx('stamp');

    // #7: 初回の結果は自動でランキングに登録する（同意チェックはしない）
    prepareRanking(state, current);
  });

  function hoursText(hours: number): string {
    return Number.isInteger(hours) ? String(hours) : hours.toFixed(1);
  }
</script>

<section class="screen screen--narrow ending" data-screen="S08Ending">
  <header class="ending-head">
    <p class="eyebrow">{t('sc.ending.title')}</p>
    <h1>{t('sc.ending.title')}</h1>
    {#if result}
      <p class="play-count">{t('sc.playCount', { n: result.playCount })}</p>
    {/if}
  </header>

  {#if headlineSource}
    <Headline state={headlineSource.state} scenario={headlineSource.scenario} />
  {/if}

  {#if result}
    <div class="stamp-wrap">
      <p class="stamp-label">{t('sc.ending.rank')}</p>
      <p
        class="stamp {rankClass(result.rank)}"
        data-fx="stamp"
        aria-label={`${t('sc.ending.rank')}: ${result.rank}`}
      >{result.rank}</p>
    </div>

    {#if ending}
      <p class="ending-text">{loc(ending.text)}</p>
    {/if}

    {#if result.fatal}
      <p class="notice notice--warn">{t('sc.ending.fatalNote')}</p>
    {/if}

    <section class="panel" aria-labelledby="ending-score-heading">
      <h2 id="ending-score-heading">{t('sc.ending.summaryHeading')}</h2>
      <dl class="score-grid">
        <div>
          <dt>{t('sc.ending.raw')}</dt>
          <dd>{result.raw}</dd>
        </div>
        <div>
          <dt>{t('sc.ending.multiplier')}</dt>
          <dd>×{result.multiplier}</dd>
        </div>
        <div>
          <dt>{t('sc.ending.official')}</dt>
          <dd>{result.official}</dd>
        </div>
        <div>
          <dt>{t('sc.ending.sales')}</dt>
          <dd>{t('sc.ending.salesValue', { percent: result.sales })}</dd>
        </div>
      </dl>
      <p class="hint">{t('sc.ending.salesNote')}</p>
    </section>

    {#if newAchievements.length > 0}
      <section class="panel achievements" aria-labelledby="ending-achievements-heading">
        <h2 id="ending-achievements-heading">{t('ach.newHeading')}</h2>
        <ul>
          {#each newAchievements as item (item.id)}
            <li>
              <strong>{loc(item.title)}</strong>
              <span>{loc(item.description)}</span>
            </li>
          {/each}
        </ul>
        <p class="hint">{t('ach.newNote')}</p>
      </section>
    {/if}

    <section class="panel" aria-labelledby="ending-prologue-heading">
      <h2 id="ending-prologue-heading">{t('sc.ending.prologueHeading')}</h2>
      <p class="label">{t('sc.ending.prologueComment')}</p>
      {#if prologue && prologue.comment.trim() !== ''}
        <blockquote class="quote">{prologue.comment}</blockquote>
      {:else}
        <p class="muted">{t('sc.ending.prologueEmpty')}</p>
      {/if}

      <dl class="time-grid">
        <div>
          <dt>{t('sc.ending.predicted')}</dt>
          <dd>
            {#if prologue && prologue.predictedHours !== null}
              {t('sc.ending.predictedValue', { hours: prologue.predictedHours })}
            {:else}
              {t('sc.ending.predictedNone')}
            {/if}
          </dd>
        </div>
        <div>
          <dt>{publishedHours !== null ? t('sc.ending.published') : t('sc.ending.elapsed')}</dt>
          <dd>{t('sc.ending.elapsedValue', { hours: hoursText(shownHours) })}</dd>
        </div>
      </dl>
      <p class="hint">{t('sc.ending.compareNote')}</p>
    </section>

    <div class="notice-stack">
      {#if result.playCount >= 2}
        <p class="notice notice--warn">{notice('replay')}</p>
      {/if}
      <p class="notice">{notice('criminal')}</p>
      <p class="notice">{notice('score')}</p>
    </div>

    {#if rankingEnabled && rankingStatus !== 'hidden'}
      <section
        class="panel ranking-panel"
        aria-labelledby="ending-ranking-heading"
        data-ranking-panel
        data-ranking-status={rankingStatus}
      >
        <h2 id="ending-ranking-heading">{t('rk.status.heading')}</h2>

        {#if rankingStatus === 'notfirst'}
          <p class="hint">{t('rk.status.notFirst')}</p>
        {:else if rankingStatus === 'optout'}
          <p class="hint">{t('rk.status.optOut')}</p>
        {:else if rankingStatus === 'nickname'}
          <p class="hint">{t('rk.status.nicknameMissing')}</p>
          <button type="button" class="btn btn--ghost" data-ranking-link onclick={() => screen.set('S12')}>
            {t('rk.status.setNickname')}
          </button>
        {:else}
          {#if rankingStatus === 'waiting'}
            <p class="hint" role="status">{t('rk.status.waiting')}</p>
            {#if siteKey !== ''}
              <div class="turnstile-host" bind:this={turnstileHost}></div>
            {/if}
          {:else if rankingStatus === 'sending'}
            <p class="hint" role="status">{t('rk.status.sending')}</p>
          {:else if rankingStatus === 'done'}
            <p class="result-line" role="status">
              {rankingAlready ? t('rk.status.already') : t('rk.status.done')}
            </p>
            {#if rankingResult?.ok}
              {#if typeof rankingResult.position === 'number' && typeof rankingResult.total === 'number'}
                <p class="result-line">{t('rk.status.position', { position: rankingResult.position, total: rankingResult.total })}</p>
              {/if}
              {#if typeof rankingResult.percentile === 'number'}
                <p class="result-line">{t('rk.status.percentile', { percentile: rankingResult.percentile })}</p>
              {/if}
              {#if typeof rankingResult.score === 'number' && rankingResult.rank}
                <p class="result-line">{t('rk.status.score', { score: rankingResult.score, rank: rankingResult.rank })}</p>
              {/if}
            {/if}
          {:else if rankingStatus === 'failed'}
            <p class="error-text" role="alert">{t('rk.status.failed')}</p>
            <button type="button" class="btn btn--ghost" data-ranking-retry onclick={retryRanking}>
              {t('rk.status.retry')}
            </button>
          {/if}

          <button type="button" class="btn btn--ghost" data-ranking-join onclick={() => screen.set('S12')}>
            {t(RANKING_KEYS.endingJoin)}
          </button>
        {/if}
      </section>
    {/if}

    <div class="actions">
      <button type="button" class="btn btn--ghost" onclick={() => screen.set('S01')}>
        {t('sc.ending.titleButton')}
      </button>
      <button type="button" class="btn btn--primary" onclick={() => screen.set('S09')}>
        {t('sc.ending.next')}
      </button>
      {#if $play && $scenario}
        <ShareButton
          scenario={$scenario}
          playState={$play}
          result={result}
          headline={shareHeadline}
          achievement={shareTitle}
          elapsedHours={shownHours}
        />
      {/if}
    </div>
  {:else}
    <div class="panel stack">
      <p>{t('sc.ending.missing')}</p>
      <button type="button" class="btn" onclick={() => screen.set('S01')}>
        {t('sc.ending.titleButton')}
      </button>
    </div>
  {/if}
</section>

<style>
  .ending {
    display: grid;
    gap: 0.9rem;
  }
  .ending-head {
    text-align: center;
  }
  .ending-head h1 {
    margin: 0.1rem 0 0.3rem;
    font-size: 1.6em;
  }
  .eyebrow {
    margin: 0;
  }
  .play-count {
    margin: 0;
    color: var(--muted);
  }
  .stamp-wrap {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 0.2rem;
    margin: 0.2rem 0;
  }
  .stamp-label {
    margin: 0;
    color: var(--muted);
    font-size: 0.85em;
  }
  .stamp {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 4.2em;
    height: 4.2em;
    margin: 0;
    border: 4px solid currentColor;
    border-radius: 50%;
    font-size: 2.2em;
    font-weight: 800;
    line-height: 1;
    transform: rotate(-6deg);
  }
  .rank-s {
    color: var(--warn);
  }
  .rank-a {
    color: var(--accent);
  }
  .rank-b {
    color: var(--ok);
  }
  .rank-c {
    color: var(--text-soft);
  }
  .rank-d {
    color: var(--danger);
  }
  .ending-text {
    margin: 0;
    padding: 0.9rem 1rem;
    border-left: 3px solid var(--accent);
    border-radius: 0 8px 8px 0;
    background: var(--bg-soft);
    font-size: 1.05em;
    line-height: 1.9;
  }
  .panel {
    margin: 0;
  }
  .panel h2 {
    margin: 0 0 0.6rem;
    font-size: 0.9em;
    color: var(--muted);
    font-weight: 600;
  }
  .score-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(9rem, 1fr));
    gap: 0.6rem;
    margin: 0;
  }
  .score-grid div,
  .time-grid div {
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg-soft);
  }
  .score-grid dt,
  .time-grid dt,
  .label {
    margin: 0;
    color: var(--muted);
    font-size: 0.8em;
  }
  .score-grid dd,
  .time-grid dd {
    margin: 0.15rem 0 0;
    font-size: 1.1em;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .time-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(11rem, 1fr));
    gap: 0.6rem;
    margin: 0.6rem 0 0;
  }
  .quote {
    margin: 0.4rem 0 0;
    padding: 0.6rem 0.8rem;
    border-left: 3px solid var(--line-strong);
    background: var(--bg-soft);
    color: var(--text-soft);
    line-height: 1.8;
  }
  .achievements ul {
    display: grid;
    gap: 0.4rem;
    margin: 0;
    padding: 0;
    list-style: none;
  }
  .achievements li {
    display: grid;
    gap: 0.15rem;
    padding: 0.5rem 0.6rem;
    border: 1px solid var(--line);
    border-radius: 6px;
    background: var(--bg-soft);
  }
  .achievements strong {
    color: var(--accent);
  }
  .achievements span {
    color: var(--text-soft);
    font-size: 0.9em;
  }
  .ranking-panel {
    display: grid;
    gap: 0.45rem;
    justify-items: start;
  }
  .ranking-panel .btn {
    justify-self: end;
  }
  .turnstile-host {
    min-height: 2rem;
    width: 100%;
  }
  .result-line {
    margin: 0;
    font-weight: 700;
    font-variant-numeric: tabular-nums;
  }
  .actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: flex-end;
    gap: 0.5rem;
  }
  @media (max-width: 639px) {
    .actions {
      flex-direction: column-reverse;
    }
    .actions .btn {
      width: 100%;
    }
  }
  /* 印刷は紙面（白背景）を前提にするため、テーマ変数ではなく固定色を使う */
  @media print {
    :global(html),
    :global(body) {
      background: #fff;
      color: #000;
    }
    .actions {
      display: none;
    }
    .ending {
      padding: 0;
      color: #000;
    }
    .panel,
    .ending-text,
    .quote,
    .score-grid div,
    .time-grid div {
      border-color: #999;
      background: #fff;
    }
    .stamp {
      color: #000;
      border-color: #000;
    }
    .notice {
      border-left-color: #666;
      background: #f4f4f4;
      color: #000;
    }
  }
</style>
