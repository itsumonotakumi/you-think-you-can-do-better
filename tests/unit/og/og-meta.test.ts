// SNS に URL を貼ったときの画像（OGP）の設定を確かめる。
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const html = readFileSync('index.html', 'utf8');

function meta(key: string): string {
  const re = new RegExp(`<meta\\s+(?:property|name)="${key}"\\s+content="([^"]*)"`);
  return html.match(re)?.[1] ?? '';
}

describe('OGP', () => {
  it('画像は https の絶対 URL で、1200×630 の PNG を指す', () => {
    expect(meta('og:image')).toMatch(/^https:\/\/[^/]+\/og\.png$/);
    expect(meta('twitter:image')).toBe(meta('og:image'));
    expect(meta('og:image:width')).toBe('1200');
    expect(meta('og:image:height')).toBe('630');
    const png = readFileSync('public/og.png');
    const view = new DataView(png.buffer, png.byteOffset, png.byteLength);
    expect(String.fromCharCode(...png.subarray(1, 4))).toBe('PNG');
    expect(view.getUint32(16)).toBe(1200);
    expect(view.getUint32(20)).toBe(630);
  });

  it('必要なメタタグがそろっている', () => {
    for (const key of ['description', 'og:title', 'og:description', 'og:type', 'og:url', 'og:image:alt', 'og:locale', 'twitter:title', 'twitter:description']) {
      expect(meta(key), key).not.toBe('');
    }
    expect(meta('twitter:card')).toBe('summary_large_image');
  });
});
