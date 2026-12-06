// 本編の案内（コーチマーク）の純粋な処理。DOM には触らない（位置の計算だけ）。
// 正誤は一切示さない。文言は locales の tut.* に置く。
import type { PlayMode } from '../../engine/types';

export type TourStepId =
  | 'clock' | 'deadline' | 'gauges' | 'timer' | 'situation' | 'voices' | 'notes' | 'choices';

export interface TourStep {
  id: TourStepId;
  /** 目立たせる部品の CSS セレクタ（S05 側の data-tour 属性） */
  selector: string;
  titleKey: string;
  bodyKey: string;
}

const STEP_DEFS: readonly (TourStep & { only?: PlayMode })[] = [
  { id: 'clock', selector: '[data-tour="clock"]', titleKey: 'tut.step.clock.title', bodyKey: 'tut.step.clock.body' },
  { id: 'deadline', selector: '[data-tour="deadlines"]', titleKey: 'tut.step.deadline.title', bodyKey: 'tut.step.deadline.body' },
  { id: 'gauges', selector: '[data-tour="gauges"]', titleKey: 'tut.step.gauges.title', bodyKey: 'tut.step.gauges.body' },
  { id: 'timer', selector: '[data-tour="timer"]', titleKey: 'tut.step.timer.title', bodyKey: 'tut.step.timer.body', only: 'hard' },
  { id: 'situation', selector: '[data-tour="situation"]', titleKey: 'tut.step.situation.title', bodyKey: 'tut.step.situation.body' },
  { id: 'voices', selector: '[data-tour="voices"]', titleKey: 'tut.step.voices.title', bodyKey: 'tut.step.voices.body' },
  // 本番モードには記録の欄が無いので、この歩は出さない
  { id: 'notes', selector: '[data-tour="notes"]', titleKey: 'tut.step.notes.title', bodyKey: 'tut.step.notes.body' },
  { id: 'choices', selector: '[data-tour="choices"]', titleKey: 'tut.step.choices.title', bodyKey: 'tut.step.choices.body' },
];

/** モードに合わせた歩の一覧。通常は 7 歩、本番は 7 歩（制限時間を足し、記録を外す） */
export function tourSteps(mode: PlayMode): TourStep[] {
  return STEP_DEFS
    .filter((step) => (step.id === 'notes' ? mode !== 'hard' : step.only === undefined || step.only === mode))
    .map(({ id, selector, titleKey, bodyKey }) => ({ id, selector, titleKey, bodyKey }));
}

export interface Box {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface Size {
  width: number;
  height: number;
}

export type CardSide = 'below' | 'above' | 'left' | 'right' | 'bottom' | 'center';

export interface CardPlacement {
  left: number;
  top: number;
  side: CardSide;
  /** 画面内に収めた目立たせる枠（吹き出しと重ならないよう、必要なら下を切る）。対象が無ければ null */
  spot: Box | null;
}

/** 吹き出しの幅。画面が狭いときは左右の余白を引いた幅に収める */
export function cardWidth(viewportWidth: number, margin = 12, max = 352): number {
  return Math.max(0, Math.min(max, viewportWidth - margin * 2));
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(max, Math.max(min, value));
}

/** 2 つの箱の重なり。重ならなければ null */
export function intersect(a: Box, b: Box): Box | null {
  const left = Math.max(a.left, b.left);
  const top = Math.max(a.top, b.top);
  const right = Math.min(a.left + a.width, b.left + b.width);
  const bottom = Math.min(a.top + a.height, b.top + b.height);
  if (right <= left || bottom <= top) return null;
  return { left, top, width: right - left, height: bottom - top };
}

/**
 * 吹き出しの位置を決める。対象の下 → 上 → 左 → 右の順に、画面に収まる所を選ぶ。
 * どこにも収まらない（対象が画面いっぱい）ときは、画面の下に置き、枠は吹き出しの手前で切る。
 */
export function placeCard(
  target: Box | null,
  card: Size,
  viewport: Size,
  options: { margin?: number; gap?: number } = {},
): CardPlacement {
  const margin = options.margin ?? 12;
  const gap = options.gap ?? 12;
  const view: Box = { left: 0, top: 0, width: viewport.width, height: viewport.height };
  const maxLeft = viewport.width - card.width - margin;
  const maxTop = viewport.height - card.height - margin;
  const spot = target ? intersect(target, view) : null;
  if (!spot) {
    return {
      left: clamp((viewport.width - card.width) / 2, margin, maxLeft),
      top: clamp((viewport.height - card.height) / 2, margin, maxTop),
      side: 'center',
      spot: null,
    };
  }
  const spotRight = spot.left + spot.width;
  const spotBottom = spot.top + spot.height;
  // 横の位置は、対象の左端にそろえて画面内に収める
  const alignedLeft = clamp(spot.left, margin, maxLeft);
  if (spotBottom + gap + card.height <= viewport.height - margin) {
    return { left: alignedLeft, top: spotBottom + gap, side: 'below', spot };
  }
  if (spot.top - gap - card.height >= margin) {
    return { left: alignedLeft, top: spot.top - gap - card.height, side: 'above', spot };
  }
  const alignedTop = clamp(spot.top, margin, maxTop);
  if (spot.left - gap - card.width >= margin) {
    return { left: spot.left - gap - card.width, top: alignedTop, side: 'left', spot };
  }
  if (spotRight + gap + card.width <= viewport.width - margin) {
    return { left: spotRight + gap, top: alignedTop, side: 'right', spot };
  }
  // 収まる所が無い: 吹き出しを画面の下に置き、枠は吹き出しにかからない所まで
  const top = Math.max(margin, maxTop);
  const trimmedBottom = Math.min(spotBottom, top - gap);
  const trimmed: Box | null = trimmedBottom - spot.top >= 24
    ? { ...spot, height: trimmedBottom - spot.top }
    : spot;
  return { left: clamp(spot.left, margin, maxLeft), top, side: 'bottom', spot: trimmed };
}

/**
 * 対象を見える所へ動かすためのスクロール量（正なら下へ）。
 * 上に貼り付く上部バーの下に対象の上端を置く。吹き出しが下に収まるなら、その分の余白も残す。
 */
export function scrollDelta(
  rect: Box,
  viewportHeight: number,
  barBottom: number,
  cardReserve: number,
  pad = 8,
): number {
  const top = barBottom + pad;
  const room = viewportHeight - top - pad;
  const reserve = rect.height + cardReserve <= room ? cardReserve : pad;
  const bottom = rect.top + rect.height;
  if (rect.top >= top - 1 && bottom <= viewportHeight - reserve + 1) return 0;
  const delta = Math.round(rect.top - top);
  return Math.abs(delta) < 2 ? 0 : delta;
}
