import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

type StorageModule = typeof import('../../../src/storage/index.ts');

class FakeStorage implements Storage {
  readonly data = new Map<string, string>();
  get length(): number { return this.data.size; }
  clear(): void { this.data.clear(); }
  getItem(key: string): string | null { return this.data.get(key) ?? null; }
  key(index: number): string | null { return [...this.data.keys()][index] ?? null; }
  removeItem(key: string): void { this.data.delete(key); }
  setItem(key: string, value: string): void { this.data.set(key, value); }
}

let fake: FakeStorage;
let storage: StorageModule;

beforeEach(async () => {
  vi.resetModules();
  fake = new FakeStorage();
  vi.stubGlobal('localStorage', fake);
  storage = await import('../../../src/storage/index.ts');
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('案内を見終えた印の検証（parseTutorialSeen）', () => {
  it('seen が true の記録だけを「見た」と認める', () => {
    expect(storage.parseTutorialSeen({ seen: true })).toBe(true);
  });

  it.each([
    undefined, null, true, 1, 'seen', [], [true],
    {}, { seen: false }, { seen: 'true' }, { seen: 1 }, { seen: null }, { Seen: true },
  ])('信用しない値 %j は「見ていない」', (value) => {
    expect(storage.parseTutorialSeen(value)).toBe(false);
  });
});

describe('案内の印の保存', () => {
  it('キーは ytcdb:v1:tutorial で、SESSION_KEYS にある', () => {
    expect(storage.SESSION_KEYS.tutorial).toBe('ytcdb:v1:tutorial');
  });

  it('何も保存していなければ「見ていない」', () => {
    expect(storage.loadTutorialSeen()).toBe(false);
  });

  it('保存すると「見た」になり、消すと戻る', () => {
    storage.saveTutorialSeen();
    expect(fake.data.get('ytcdb:v1:tutorial')).toBe('{"seen":true}');
    expect(storage.loadTutorialSeen()).toBe(true);
    storage.clearTutorialSeen();
    expect(fake.data.has('ytcdb:v1:tutorial')).toBe(false);
    expect(storage.loadTutorialSeen()).toBe(false);
  });

  it('壊れた JSON や想定外の形は「見ていない」', () => {
    for (const raw of ['{oops', '', 'null', '[]', '"seen"', '{"seen":"yes"}', '{"seen":false}']) {
      fake.data.set('ytcdb:v1:tutorial', raw);
      expect(storage.loadTutorialSeen(), raw).toBe(false);
    }
  });

  it('「データを消す」（clearAll）で消える', () => {
    storage.saveTutorialSeen();
    storage.clearAll();
    expect(fake.data.has('ytcdb:v1:tutorial')).toBe(false);
    expect(storage.loadTutorialSeen()).toBe(false);
  });
});

describe('localStorage が使えない環境', () => {
  it('例外を出さず、メモリ上で「見た」を覚える', async () => {
    vi.resetModules();
    vi.stubGlobal('localStorage', undefined);
    const mod = await import('../../../src/storage/index.ts');
    expect(mod.loadTutorialSeen()).toBe(false);
    expect(() => mod.saveTutorialSeen()).not.toThrow();
    expect(mod.loadTutorialSeen()).toBe(true);
    mod.clearTutorialSeen();
    expect(mod.loadTutorialSeen()).toBe(false);
  });

  it('書き込みで例外が出ても、メモリ上で動く', async () => {
    vi.resetModules();
    const broken = new FakeStorage();
    broken.setItem = () => {
      throw new Error('quota');
    };
    vi.stubGlobal('localStorage', broken);
    const mod = await import('../../../src/storage/index.ts');
    expect(() => mod.saveTutorialSeen()).not.toThrow();
    expect(mod.loadTutorialSeen()).toBe(true);
  });
});
