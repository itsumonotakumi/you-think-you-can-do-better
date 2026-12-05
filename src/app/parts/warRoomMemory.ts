// 作戦室の演出が「もう見せたもの」を覚えておく（画面を離れて戻っても、再読み込みしても二重に出さない）
import type { Cue, GameTime, PlayState } from '../../engine/types';

let voiceKey = '';
let voiceCount = 0;

/** 再読み込みで復元した進行の声は「見せ済み」にする（同じ通知をもう一度出さない） */
export function sealVoices(state: PlayState): void {
  voiceKey = state.startedAt;
  voiceCount = state.voicesShown.length;
}

/** まだ通知にしていない声の件数を数え、見せ済みに進める。先頭から数えて何件目以降が新しいかを返す */
export function takeNewVoiceStart(startedAt: string, total: number): number {
  const from = voiceKey === startedAt ? Math.min(voiceCount, total) : 0;
  voiceKey = startedAt;
  voiceCount = total;
  return from;
}

let clockKey = '';
let clockSeen: GameTime | null = null;

/** 時計の早回しの出発点。同じプレイで前に見せた時刻があればそれ、無ければ null */
export function clockFrom(startedAt: string): GameTime | null {
  return clockKey === startedAt ? clockSeen : null;
}

export function rememberClock(startedAt: string, clock: GameTime): void {
  clockKey = startedAt;
  clockSeen = { ...clock };
}

let bannerCues: Cue[] | null = null;

/** 深夜・夜明けのバナーを、同じ演出キューでは一度しか出さない */
export function claimBannerCues(cues: Cue[]): boolean {
  if (bannerCues === cues) return false;
  bannerCues = cues;
  return true;
}

let gaugeKey = '';
let gaugeSeen: Record<string, number> | null = null;

/** ゲージの強調の比べる元。同じプレイで前に見せた値があればそれ、無ければ null */
export function gaugesFrom(startedAt: string): Record<string, number> | null {
  return gaugeKey === startedAt ? gaugeSeen : null;
}

export function rememberGauges(startedAt: string, values: Record<string, number>): void {
  gaugeKey = startedAt;
  gaugeSeen = { ...values };
}
