// シェア画像の描画。canvas は fake にして、呼び出し内容だけを確かめる。
import { describe, expect, it } from 'vitest';
import {
  SHARE_IMAGE_HEIGHT,
  SHARE_IMAGE_WIDTH,
  SHARE_SQUARE_SIZE,
  canvasToBlob,
  drawShareImage,
  fitText,
  renderShareCanvas,
  shareImageSize,
  truncateByWidth,
  wrapByWidth,
} from '../../../src/app/share/image';
import { makeCard } from './fixtures';

interface Call {
  name: string;
  args: unknown[];
}

interface FakeContext {
  ctx: CanvasRenderingContext2D;
  calls: Call[];
}

function fakeContext(charWidth = 20): FakeContext {
  const calls: Call[] = [];
  const props: Record<string, unknown> = {
    globalAlpha: 1,
    fillStyle: '',
    strokeStyle: '',
    font: '',
    textAlign: '',
    textBaseline: '',
    lineWidth: 1,
  };
  const proxy = new Proxy(props, {
    get(target, prop) {
      if (prop in target) return target[prop as string];
      if (prop === 'measureText') {
        return (text: string) => ({ width: Array.from(text).length * charWidth });
      }
      if (typeof prop === 'string') {
        return (...args: unknown[]) => {
          calls.push({ name: prop, args });
        };
      }
      return undefined;
    },
    set(target, prop, value) {
      target[prop as string] = value;
      return true;
    },
  });
  return { ctx: proxy as unknown as CanvasRenderingContext2D, calls };
}

function texts(calls: Call[]): string[] {
  return calls
    .filter((call) => call.name === 'fillText')
    .map((call) => String(call.args[0]));
}

const measure = (text: string, size: number): number => Array.from(text).length * size;

describe('drawShareImage', () => {
  it('紙の背景を塗り、題字・見出し・ランク・点数・タグ・URL・誘い文句を描く', () => {
    const { ctx, calls } = fakeContext();
    drawShareImage(ctx, makeCard({ headline: '大障害', elapsedHours: 36 }));

    expect(calls.some((call) => call.name === 'fillRect'
      && call.args[0] === 0 && call.args[1] === 0
      && call.args[2] === SHARE_IMAGE_WIDTH && call.args[3] === SHARE_IMAGE_HEIGHT)).toBe(true);

    const drawn = texts(calls);
    expect(drawn).toContain('インシデント日報');
    expect(drawn).toContain('大障害');
    expect(drawn).toContain('発生から36時間');
    expect(drawn).toContain('【ネビュラクラウド】');
    expect(drawn).toContain('経営者 / 2回目');
    expect(drawn).toContain('公式スコア 880点');
    expect(drawn).toContain('A');
    expect(drawn).toContain('#じゃあなたがやってみて');
    expect(drawn).toContain('https://example.com/ytcdb');
    expect(drawn).toContain('あなたなら、もっとうまくやれる？');
  });

  it('称号があれば描く。見出しが無ければシナリオ名を大見出しにする', () => {
    const { ctx, calls } = fakeContext();
    drawShareImage(ctx, makeCard({ achievement: '初動の達人' }));
    const drawn = texts(calls);
    expect(drawn).toContain('称号: 初動の達人');
    expect(drawn).toContain('ネビュラクラウド');
  });

  it('挿絵があるときだけ drawImage を呼ぶ', () => {
    const plain = fakeContext();
    drawShareImage(plain.ctx, makeCard());
    expect(plain.calls.some((call) => call.name === 'drawImage')).toBe(false);

    const withImage = fakeContext();
    const image = { width: 1200, height: 630 } as unknown as CanvasImageSource;
    drawShareImage(withImage.ctx, makeCard(), { illustration: image });
    expect(withImage.calls.filter((call) => call.name === 'drawImage')).toHaveLength(1);
  });

  it('英語の文言を使う', () => {
    const { ctx, calls } = fakeContext();
    drawShareImage(ctx, makeCard({ lang: 'en', headline: 'Outage', elapsedHours: 5 }));
    expect(texts(calls)).toContain('THE INCIDENT DAILY');
    expect(texts(calls)).toContain('Think you could do better?');
    expect(texts(calls)).toContain('Official score 880');
    expect(texts(calls)).toContain('5 hours after the incident');
  });

  it('正方形でも描ける', () => {
    const { ctx, calls } = fakeContext();
    drawShareImage(ctx, makeCard({ headline: '大障害' }), {
      width: SHARE_SQUARE_SIZE, height: SHARE_SQUARE_SIZE,
    });
    expect(texts(calls)).toContain('大障害');
  });

  it('save と restore の数が合う', () => {
    const { ctx, calls } = fakeContext();
    const image = { width: 100, height: 100 } as unknown as CanvasImageSource;
    drawShareImage(ctx, makeCard(), { illustration: image });
    const saves = calls.filter((call) => call.name === 'save').length;
    const restores = calls.filter((call) => call.name === 'restore').length;
    expect(saves).toBe(restores);
  });
});

describe('shareImageSize', () => {
  it('形ごとの大きさを返す', () => {
    expect(shareImageSize('wide')).toEqual({ width: 1200, height: 630 });
    expect(shareImageSize('square')).toEqual({ width: 1080, height: 1080 });
  });
});

describe('wrapByWidth', () => {
  it('幅に収まるよう1文字ずつ折り返す', () => {
    expect(wrapByWidth(measure, 'abcdefghij', 10, 50)).toEqual(['abcde', 'fghij']);
    expect(wrapByWidth(measure, 'あいうえおかきくけこ', 10, 50)).toEqual(['あいうえお', 'かきくけこ']);
  });

  it('英単語は語の途中で割らない', () => {
    expect(wrapByWidth(measure, 'big data leak', 10, 90)).toEqual(['big data', 'leak']);
  });

  it('行頭に句読点が来ないよう直前の文字を一緒に送る', () => {
    expect(wrapByWidth(measure, 'あいうえお、かき', 10, 50)).toEqual(['あいうえ', 'お、かき']);
  });

  it('1語が幅より長ければ文字で割る', () => {
    expect(wrapByWidth(measure, 'abcdefghij', 10, 40)).toEqual(['abcd', 'efgh', 'ij']);
  });

  it('改行はそのまま改行として扱う', () => {
    expect(wrapByWidth(measure, 'ab\ncd', 10, 100)).toEqual(['ab', 'cd']);
  });
});

describe('truncateByWidth', () => {
  it('幅に収まればそのまま、超えたら「…」を付ける', () => {
    expect(truncateByWidth(measure, 'abc', 10, 50)).toBe('abc');
    expect(truncateByWidth(measure, 'abcdefghij', 10, 50)).toBe('abcd…');
  });
});

describe('fitText', () => {
  const base = { maxWidth: 200, maxHeight: 200, maxSize: 40, minSize: 10, maxLines: 3, lineHeight: 1.2 };

  it('短い文は最大サイズのまま', () => {
    const fit = fitText(measure, 'あいうえ', base);
    expect(fit.size).toBe(40);
    expect(fit.lines).toEqual(['あいうえ']);
  });

  it('長い文は行数と高さに収まる最大のサイズまで縮める', () => {
    const text = 'あ'.repeat(30);
    const fit = fitText(measure, text, base);
    expect(fit.lines.length).toBeLessThanOrEqual(3);
    expect(fit.lines.length * fit.size * 1.2).toBeLessThanOrEqual(200);
    for (const line of fit.lines) expect(measure(line, fit.size)).toBeLessThanOrEqual(200);
    // 1つ大きいサイズでは収まらない
    const bigger = wrapByWidth(measure, text, fit.size + 2, 200);
    expect(bigger.length > 3 || bigger.length * (fit.size + 2) * 1.2 > 200).toBe(true);
  });

  it('最小サイズでも収まらなければ末尾を「…」で切る', () => {
    const fit = fitText(measure, 'あ'.repeat(200), { ...base, maxLines: 2 });
    expect(fit.size).toBe(10);
    expect(fit.lines).toHaveLength(2);
    expect(fit.lines[1]!.endsWith('…')).toBe(true);
    for (const line of fit.lines) expect(measure(line, fit.size)).toBeLessThanOrEqual(200);
  });
});

describe('renderShareCanvas / canvasToBlob', () => {
  it('canvas に描いて PNG を作れる', async () => {
    const { ctx, calls } = fakeContext();
    const canvas = {
      width: SHARE_IMAGE_WIDTH,
      height: SHARE_IMAGE_HEIGHT,
      getContext: () => ctx,
    } as unknown as HTMLCanvasElement;

    await renderShareCanvas(canvas, makeCard({ illustrationUrl: '' }));
    expect(texts(calls)).toContain('ネビュラクラウド');

    const blob = new Blob(['png'], { type: 'image/png' });
    const fakeCanvas = {
      toBlob: (callback: (value: Blob | null) => void) => callback(blob),
    } as unknown as HTMLCanvasElement;
    expect(await canvasToBlob(fakeCanvas)).toBe(blob);
  });

  it('getContext が無ければ例外、toBlob が無ければ null', async () => {
    const invalid = { width: 1, height: 1, getContext: () => null } as unknown as HTMLCanvasElement;
    await expect(renderShareCanvas(invalid, makeCard({ illustrationUrl: '' }))).rejects.toThrow();
    expect(await canvasToBlob({} as HTMLCanvasElement)).toBeNull();
  });
});
