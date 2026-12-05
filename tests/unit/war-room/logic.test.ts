import { describe, expect, it } from 'vitest';
import { parse } from 'yaml';
import type { Cue, PlayState, Scenario } from '../../../src/engine/types';
import {
  elapsedHours, flameGlowLevel, interpolateClock, nightBanner, relatedPostCount, remainingRatio,
  timelineItems, toastKind,
} from '../../../src/app/parts/logic';
import {
  claimBannerCues, clockFrom, rememberClock, sealVoices, takeNewVoiceStart,
} from '../../../src/app/parts/warRoomMemory';

describe('関連する投稿の数', () => {
  it('炎上度が上がるほど必ず増える（単調増加）', () => {
    let prev = -1;
    for (let flame = 0; flame <= 100; flame += 1) {
      const n = relatedPostCount(flame);
      expect(n).toBeGreaterThan(prev);
      prev = n;
    }
  });

  it('同じ炎上度なら同じ数（乱数を使わない）', () => {
    expect(relatedPostCount(63)).toBe(relatedPostCount(63));
    expect(relatedPostCount(0)).toBe(0);
  });

  it('範囲外・不正な値は 0〜100 に丸める', () => {
    expect(relatedPostCount(-5)).toBe(relatedPostCount(0));
    expect(relatedPostCount(500)).toBe(relatedPostCount(100));
    expect(relatedPostCount(Number.NaN)).toBe(0);
  });
});

describe('炎上度のにじみの段階', () => {
  it('40 未満は無し、そこから段階的に濃くなる', () => {
    expect(flameGlowLevel(0)).toBe(0);
    expect(flameGlowLevel(39)).toBe(0);
    expect(flameGlowLevel(40)).toBe(1);
    expect(flameGlowLevel(59)).toBe(1);
    expect(flameGlowLevel(60)).toBe(2);
    expect(flameGlowLevel(80)).toBe(3);
    expect(flameGlowLevel(100)).toBe(3);
  });
});

describe('時間の表示', () => {
  it('発生からの経過時間は切り捨て', () => {
    const start = { day: 0, minutes: 9 * 60 };
    expect(elapsedHours(start, { day: 0, minutes: 9 * 60 + 59 })).toBe(0);
    expect(elapsedHours(start, { day: 1, minutes: 9 * 60 + 30 })).toBe(24);
    expect(elapsedHours(start, { day: 0, minutes: 0 })).toBe(0);
  });

  it('時計の早回しは出発点から到着点まで、日をまたいでも進む', () => {
    const from = { day: 0, minutes: 22 * 60 };
    const to = { day: 1, minutes: 2 * 60 };
    expect(interpolateClock(from, to, 0)).toEqual(from);
    expect(interpolateClock(from, to, 0.5)).toEqual({ day: 1, minutes: 0 });
    expect(interpolateClock(from, to, 1)).toEqual(to);
    expect(interpolateClock(from, to, 9)).toEqual(to);
  });

  it('期限の残りの割合は 0〜1、超過は 0', () => {
    const start = { day: 0, minutes: 0 };
    const due = { day: 3, minutes: 0 };
    expect(remainingRatio(start, due, start)).toBe(1);
    expect(remainingRatio(start, due, { day: 1, minutes: 12 * 60 })).toBeCloseTo(0.5, 5);
    expect(remainingRatio(start, due, { day: 3, minutes: 1 })).toBe(0);
    expect(remainingRatio(start, start, start)).toBe(0);
  });
});

describe('通知・帯', () => {
  it('電話（boss・vendor）だけが着信ふう', () => {
    expect(toastKind('boss')).toBe('call');
    expect(toastKind('vendor')).toBe('call');
    for (const media of ['sns', 'news', 'chat', 'board', 'attacker'] as const) {
      expect(toastKind(media)).toBe('notice');
    }
  });

  it('深夜・夜明けの帯は night の演出キューだけで決まる', () => {
    const on: Cue[] = [{ kind: 'se', id: 'x' }, { kind: 'fx', id: 'night', on: true }];
    const off: Cue[] = [{ kind: 'fx', id: 'night', on: false }];
    expect(nightBanner(on)).toBe('enter');
    expect(nightBanner(off)).toBe('dawn');
    expect(nightBanner([{ kind: 'fx', id: 'shake' }])).toBeNull();
    expect(nightBanner([])).toBeNull();
  });
});

describe('見せ済みの記憶', () => {
  it('再読み込みで復元した声は通知にしない。新しい声だけ出す', () => {
    sealVoices({ startedAt: 'play-a', voicesShown: [{}, {}, {}] } as unknown as PlayState);
    expect(takeNewVoiceStart('play-a', 3)).toBe(3);
    expect(takeNewVoiceStart('play-a', 5)).toBe(3);
    expect(takeNewVoiceStart('play-a', 5)).toBe(5);
  });

  it('新しいプレイは最初の声から通知にする', () => {
    takeNewVoiceStart('play-b', 4);
    expect(takeNewVoiceStart('play-c', 2)).toBe(0);
  });

  it('同じ演出キューの帯は一度しか出さない', () => {
    const cues: Cue[] = [];
    expect(claimBannerCues(cues)).toBe(true);
    expect(claimBannerCues(cues)).toBe(false);
    expect(claimBannerCues([])).toBe(true);
  });

  it('時計の出発点は同じプレイのときだけ返す', () => {
    rememberClock('play-d', { day: 1, minutes: 30 });
    expect(clockFrom('play-d')).toEqual({ day: 1, minutes: 30 });
    expect(clockFrom('play-e')).toBeNull();
  });
});

describe('事件の年表', () => {
  const scenario = {
    roles: {
      executive: {
        points: [{
          id: 'p1',
          choices: [{ id: 'c1', text: { ja: '調べる', en: 'Investigate' } }],
        }],
      },
    },
  } as unknown as Scenario;
  const state = {
    role: 'executive',
    history: [
      { pointId: 'p1', choiceId: 'c1', at: { day: 0, minutes: 600 }, policyPoints: 99, itemPoints: 5, voicesBefore: [] },
      { pointId: 'p9', choiceId: 'zz', at: { day: 0, minutes: 700 }, policyPoints: 1, itemPoints: 0, voicesBefore: [] },
    ],
  } as unknown as PlayState;

  it('判断を時刻つきで並べる。点数や正誤は含めない', () => {
    const items = timelineItems(state, scenario);
    expect(items).toHaveLength(2);
    expect(items[0]).toEqual({ pointId: 'p1', at: { day: 0, minutes: 600 }, text: { ja: '調べる', en: 'Investigate' } });
    expect(items[1]?.text).toBeNull();
    expect(Object.keys(items[0]!).sort()).toEqual(['at', 'pointId', 'text']);
  });
});

const yamls = import.meta.glob<string>('/locales/*/ui/screens-b.yaml', {
  query: '?raw', import: 'default', eager: true,
});

describe('追加した文言は日本語と英語の両方にある', () => {
  const keys = [
    'elapsed', 'night.enter', 'night.dawn', 'breaking.tag', 'breaking.phase',
    'timeline.heading', 'timeline.empty', 'timeline.unknown', 'voices.related',
  ];
  for (const lang of ['ja', 'en']) {
    it(lang, () => {
      const path = Object.keys(yamls).find((k) => k.includes(`/${lang}/`))!;
      let node: unknown = (parse(yamls[path]!) as { sb: unknown }).sb;
      for (const key of keys) {
        let cur = node;
        for (const part of key.split('.')) cur = (cur as Record<string, unknown>)?.[part];
        expect(typeof cur, `${lang}: sb.${key}`).toBe('string');
      }
    });
  }
});
