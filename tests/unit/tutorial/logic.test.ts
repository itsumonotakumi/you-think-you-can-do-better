import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import jaRaw from '../../../locales/ja/ui/tutorial.yaml?raw';
import enRaw from '../../../locales/en/ui/tutorial.yaml?raw';
import { RANK_THRESHOLDS } from '../../../src/engine/types';
import {
  cardWidth, intersect, placeCard, scrollDelta, tourSteps, type Box,
} from '../../../src/app/parts/tutorial';

const ja = parse(jaRaw) as Record<string, string>;
const en = parse(enRaw) as Record<string, string>;

describe('案内の歩（tourSteps）', () => {
  it('通常モードは 7 歩で、記録を含み、制限時間を含まない', () => {
    const ids = tourSteps('normal').map((s) => s.id);
    expect(ids).toEqual(['clock', 'deadline', 'gauges', 'situation', 'voices', 'notes', 'choices']);
  });

  it('本番モードは 7 歩で、記録を含まず、制限時間を含む', () => {
    const ids = tourSteps('hard').map((s) => s.id);
    expect(ids).toEqual(['clock', 'deadline', 'gauges', 'timer', 'situation', 'voices', 'choices']);
  });

  it('歩数は 5〜7 歩で、すべて文言と対象のセレクタを持つ', () => {
    for (const mode of ['normal', 'hard'] as const) {
      const steps = tourSteps(mode);
      expect(steps.length).toBeGreaterThanOrEqual(5);
      expect(steps.length).toBeLessThanOrEqual(7);
      for (const step of steps) {
        expect(step.selector).toMatch(/^\[data-tour="[a-z]+"\]$/);
        expect(ja[step.titleKey], step.titleKey).toBeTypeOf('string');
        expect(ja[step.bodyKey], step.bodyKey).toBeTypeOf('string');
        expect(en[step.titleKey], step.titleKey).toBeTypeOf('string');
        expect(en[step.bodyKey], step.bodyKey).toBeTypeOf('string');
      }
    }
  });
});

describe('案内の文言', () => {
  it('日英で同じキーを持ち、空の文言が無く、キーは tut. で始まる', () => {
    expect(Object.keys(en).sort()).toEqual(Object.keys(ja).sort());
    for (const [key, value] of [...Object.entries(ja), ...Object.entries(en)]) {
      expect(key.startsWith('tut.'), key).toBe(true);
      expect(String(value).trim(), key).not.toBe('');
    }
  });

  it('1 歩の説明は 3 文まで', () => {
    for (const [key, value] of Object.entries(ja)) {
      if (!/^tut\.step\..+\.body$/.test(key)) continue;
      const sentences = value.split('。').filter((s) => s.trim() !== '');
      expect(sentences.length, key).toBeLessThanOrEqual(3);
    }
  });

  it('ランクの文言は、エンジンの境界の点数を差し込める', () => {
    for (const rank of ['S', 'A', 'B', 'C'] as const) {
      expect(ja[`tut.howto.rank.${rank}`]).toContain('{points}');
      expect(en[`tut.howto.rank.${rank}`]).toContain('{points}');
      expect(RANK_THRESHOLDS[rank]).toBeTypeOf('number');
    }
  });

  it('正誤を示す語を使っていない', () => {
    const banned = /(正解|不正解|誘導の声は|ミスリード|最善|ベスト)/;
    for (const [key, value] of Object.entries(ja)) expect(value, key).not.toMatch(banned);
  });
});

describe('吹き出しの位置（placeCard）', () => {
  const viewport = { width: 390, height: 844 };
  const card = { width: 300, height: 160 };

  function inside(left: number, top: number, size = card, vp = viewport): boolean {
    return left >= 0 && top >= 0 && left + size.width <= vp.width && top + size.height <= vp.height;
  }

  it('対象が無ければ画面の中央に置く', () => {
    const p = placeCard(null, card, viewport);
    expect(p.side).toBe('center');
    expect(p.spot).toBeNull();
    expect(inside(p.left, p.top)).toBe(true);
  });

  it('下に余地があれば対象の下に置く', () => {
    const target: Box = { left: 20, top: 100, width: 200, height: 80 };
    const p = placeCard(target, card, viewport);
    expect(p.side).toBe('below');
    expect(p.top).toBeGreaterThanOrEqual(180);
    expect(inside(p.left, p.top)).toBe(true);
  });

  it('下に余地が無ければ上に置く', () => {
    const target: Box = { left: 20, top: 600, width: 200, height: 200 };
    const p = placeCard(target, card, viewport);
    expect(p.side).toBe('above');
    expect(p.top + card.height).toBeLessThanOrEqual(600);
  });

  it('対象が画面いっぱいの狭い画面では、画面の下に置き、枠は吹き出しの手前で切る', () => {
    const target: Box = { left: 10, top: 10, width: 370, height: 900 };
    const p = placeCard(target, card, viewport);
    expect(p.side).toBe('bottom');
    expect(inside(p.left, p.top)).toBe(true);
    expect(p.spot).not.toBeNull();
    expect(p.spot!.top + p.spot!.height).toBeLessThanOrEqual(p.top);
  });

  it('広い画面で縦に長い対象は、横に置く', () => {
    const wide = { width: 1280, height: 800 };
    const target: Box = { left: 700, top: 80, width: 520, height: 720 };
    const p = placeCard(target, { width: 352, height: 180 }, wide);
    expect(p.side).toBe('left');
    expect(p.left + 352).toBeLessThanOrEqual(700);
    expect(inside(p.left, p.top, { width: 352, height: 180 }, wide)).toBe(true);
  });

  it('画面の外にはみ出した対象は、画面内の部分だけを枠にする', () => {
    const target: Box = { left: -50, top: -30, width: 200, height: 100 };
    const p = placeCard(target, card, viewport);
    expect(p.spot).toEqual({ left: 0, top: 0, width: 150, height: 70 });
  });

  it('どの組み合わせでも、吹き出しは画面から出ない', () => {
    const sizes = [{ width: 390, height: 844 }, { width: 1280, height: 900 }, { width: 320, height: 568 }];
    for (const vp of sizes) {
      const c = { width: cardWidth(vp.width), height: 170 };
      for (const left of [0, 50, vp.width - 60]) {
        for (const top of [0, 100, vp.height / 2, vp.height - 40]) {
          for (const w of [60, vp.width / 2, vp.width]) {
            for (const h of [30, 300, vp.height]) {
              const p = placeCard({ left, top, width: w, height: h }, c, vp);
              expect(inside(p.left, p.top, c, vp), JSON.stringify({ vp, left, top, w, h, p })).toBe(true);
            }
          }
        }
      }
    }
  });
});

describe('補助の計算', () => {
  it('cardWidth は狭い画面で左右の余白を引く', () => {
    expect(cardWidth(1280)).toBe(352);
    expect(cardWidth(390)).toBe(352);
    expect(cardWidth(360)).toBe(336);
    expect(cardWidth(320)).toBe(296);
  });

  it('intersect は重ならなければ null', () => {
    expect(intersect({ left: 0, top: 0, width: 10, height: 10 }, { left: 20, top: 0, width: 5, height: 5 })).toBeNull();
    expect(intersect({ left: 0, top: 0, width: 10, height: 10 }, { left: 5, top: 5, width: 10, height: 10 }))
      .toEqual({ left: 5, top: 5, width: 5, height: 5 });
  });

  it('scrollDelta: すでに見えていれば動かさない', () => {
    expect(scrollDelta({ left: 0, top: 300, width: 300, height: 100 }, 844, 200, 200)).toBe(0);
  });

  it('scrollDelta: 上部バーに隠れていれば戻し、下に外れていれば引き上げる', () => {
    expect(scrollDelta({ left: 0, top: 100, width: 300, height: 100 }, 844, 200, 200)).toBe(-108);
    expect(scrollDelta({ left: 0, top: 700, width: 300, height: 100 }, 844, 200, 200)).toBe(492);
  });
});
