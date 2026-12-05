// シェア画像を「新聞の一面」ふうに、端末内の canvas で描く。担当: f-share。
// 外部サービス・外部フォント・乱数・現在時刻は使わない。挿絵が読めなければ挿絵なしで成立させる。
import type { Lang, Rank } from '../../engine/types';
import type { ShareCard } from './data';

export const SHARE_IMAGE_WIDTH = 1200;
export const SHARE_IMAGE_HEIGHT = 630;
export const SHARE_SQUARE_SIZE = 1080;

export type ShareImageShape = 'wide' | 'square';
export const SHARE_IMAGE_SHAPES: readonly ShareImageShape[] = ['wide', 'square'];

/** 形ごとの canvas の大きさ */
export function shareImageSize(shape: ShareImageShape): { width: number; height: number } {
  return shape === 'square'
    ? { width: SHARE_SQUARE_SIZE, height: SHARE_SQUARE_SIZE }
    : { width: SHARE_IMAGE_WIDTH, height: SHARE_IMAGE_HEIGHT };
}

// システムに入っている明朝・ゴシックだけを使う（外部フォントは読み込まない）
const SERIF = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", "Times New Roman", serif';
const SANS = '"Hiragino Sans", "Yu Gothic", "Meiryo", "Noto Sans JP", sans-serif';
const PAPER = '#f2e8d2';
const PAPER_EDGE = '#d9c9a6';
const INK = '#1c1812';
const INK_SOFT = '#4a4236';
const STAMP_RED = '#c1272d';
const PHOTO_TINT = 'rgba(160, 120, 60, 0.16)';

interface ImageLabels {
  nameplate: string;
  extra: string;
  elapsed: (hours: string) => string;
  score: (score: number) => string;
  playCount: (count: number) => string;
  achievement: string;
  stampTop: string;
  lure: string;
}

const LABELS: Record<Lang, ImageLabels> = {
  ja: {
    nameplate: 'インシデント日報',
    extra: '号外',
    elapsed: (hours) => `発生から${hours}時間`,
    score: (score) => `公式スコア ${score}点`,
    playCount: (count) => `${count}回目`,
    achievement: '称号',
    stampTop: '対応判定',
    lure: 'あなたなら、もっとうまくやれる？',
  },
  en: {
    nameplate: 'THE INCIDENT DAILY',
    extra: 'EXTRA',
    elapsed: (hours) => `${hours} hours after the incident`,
    score: (score) => `Official score ${score}`,
    playCount: (count) => `Play ${count}`,
    achievement: 'Title',
    stampTop: 'VERDICT',
    lure: 'Think you could do better?',
  },
};

export interface DrawOptions {
  width?: number;
  height?: number;
  /** 写真ふうに枠へ入れる挿絵。null / 未指定なら挿絵なし */
  illustration?: CanvasImageSource | null;
}

// ---- 純関数（文字幅の測り方を差し替えられる。単体テスト用）----

export type Measure = (text: string, size: number) => number;

/** 行頭に置かない文字（句読点・閉じ括弧など） */
const NO_LINE_START = new Set(Array.from('、。，．,.・：；:;！？!?）」』】〕〉》ー々ゝゞ”’)]}'));

/** 折り返しの単位。英数字の語は1単位、日本語は1文字ずつ */
function tokenize(text: string): string[] {
  return text.match(/[A-Za-z0-9][A-Za-z0-9'’\-.,:;!?]*|\s+|[\s\S]/gu) ?? [];
}

/** 幅に収まるよう折り返す。日本語は禁則（行頭の句読点）に配慮し、長すぎる語は文字で割る */
export function wrapByWidth(
  measure: Measure,
  text: string,
  size: number,
  maxWidth: number,
): string[] {
  const rows: string[][] = [[]];
  const widthOf = (tokens: string[]): number => measure(tokens.join(''), size);
  const pushToken = (token: string): void => {
    let row = rows[rows.length - 1]!;
    if (/^\s+$/.test(token)) {
      if (row.length > 0) row.push(' ');
      return;
    }
    if (widthOf([...row, token]) <= maxWidth || row.length === 0) {
      row.push(token);
      return;
    }
    // 改行する。行の途中に空白があれば、そこで切る（語の途中で割らない）
    const carry: string[] = [];
    const space = row.lastIndexOf(' ');
    if (space > 0) {
      carry.push(...row.splice(space + 1));
      row.pop();
    } else if (NO_LINE_START.has(token) && row.length > 1) {
      // 行頭に置けない文字なら、直前の1文字も一緒に下げる
      carry.push(row.pop()!);
    }
    while (row.length > 0 && row[row.length - 1] === ' ') row.pop();
    row = [...carry, token];
    rows.push(row);
  };
  for (const token of tokenize(text)) {
    if (token.includes('\n')) {
      rows.push([]);
      continue;
    }
    if (measure(token, size) > maxWidth && token.length > 1) {
      for (const char of Array.from(token)) pushToken(char);
    } else {
      pushToken(token);
    }
  }
  const lines = rows.map((row) => row.join('').trim()).filter((line, index, all) => line !== '' || all.length === 1);
  return lines.length > 0 ? lines : [''];
}

/** 幅に収まるよう末尾を「…」で切る */
export function truncateByWidth(
  measure: Measure,
  text: string,
  size: number,
  maxWidth: number,
): string {
  if (measure(text, size) <= maxWidth) return text;
  let out = '';
  for (const char of Array.from(text)) {
    if (measure(`${out}${char}…`, size) > maxWidth) break;
    out += char;
  }
  return out === '' ? '…' : `${out}…`;
}

/** 行数は変えずに幅を詰めて、最終行だけが極端に短くなるのを防ぐ（見出しの泣き別れ対策） */
export function balanceLines(
  measure: Measure,
  text: string,
  size: number,
  maxWidth: number,
  lines: string[],
): string[] {
  if (lines.length < 2) return lines;
  const last = lines[lines.length - 1] ?? '';
  if (measure(last, size) >= maxWidth * 0.5) return lines;
  let low = maxWidth * 0.5;
  let high = maxWidth;
  let best = lines;
  for (let i = 0; i < 14; i += 1) {
    const mid = (low + high) / 2;
    const tried = wrapByWidth(measure, text, size, mid);
    if (tried.length === lines.length) {
      best = tried;
      high = mid;
    } else {
      low = mid;
    }
  }
  return best;
}

export interface FitOptions {
  maxWidth: number;
  maxHeight: number;
  maxSize: number;
  minSize: number;
  maxLines: number;
  /** 行の高さ（文字サイズの倍率） */
  lineHeight: number;
}

export interface FitResult {
  size: number;
  lines: string[];
}

/** 枠（幅・高さ・行数）に収まる最大の文字サイズを探す。最小でも収まらなければ末尾を「…」で切る */
export function fitText(measure: Measure, text: string, options: FitOptions): FitResult {
  for (let size = options.maxSize; size >= options.minSize; size -= 2) {
    const lines = wrapByWidth(measure, text, size, options.maxWidth);
    if (lines.length <= options.maxLines && lines.length * size * options.lineHeight <= options.maxHeight) {
      return { size, lines: balanceLines(measure, text, size, options.maxWidth, lines) };
    }
  }
  const size = options.minSize;
  const lines = wrapByWidth(measure, text, size, options.maxWidth);
  const rowsByHeight = Math.max(1, Math.floor(options.maxHeight / (size * options.lineHeight)));
  const limit = Math.min(options.maxLines, rowsByHeight);
  if (lines.length <= limit) return { size, lines };
  const kept = lines.slice(0, limit);
  const rest = lines.slice(limit - 1).join('');
  kept[limit - 1] = truncateByWidth(measure, rest, size, options.maxWidth);
  return { size, lines: kept };
}

function drawCover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  x: number,
  y: number,
  width: number,
  height: number,
): void {
  const size = image as { width?: number; height?: number };
  const iw = size.width ?? 0;
  const ih = size.height ?? 0;
  if (iw <= 0 || ih <= 0) {
    ctx.drawImage(image, x, y, width, height);
    return;
  }
  const scale = Math.max(width / iw, height / ih);
  const dw = iw * scale;
  const dh = ih * scale;
  ctx.drawImage(image, x + (width - dw) / 2, y + (height - dh) / 2, dw, dh);
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function hRule(ctx: CanvasRenderingContext2D, x1: number, x2: number, y: number, weight: number): void {
  ctx.fillStyle = INK;
  ctx.fillRect(x1, y - weight / 2, x2 - x1, weight);
}

/** 判子ふうのランク。赤い二重丸を斜めに押す */
function drawStamp(
  ctx: CanvasRenderingContext2D,
  card: ShareCard,
  labels: ImageLabels,
  cx: number,
  cy: number,
  radius: number,
): void {
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate((-14 * Math.PI) / 180);
  ctx.globalAlpha = 0.9;
  ctx.strokeStyle = STAMP_RED;
  ctx.fillStyle = STAMP_RED;
  ctx.lineWidth = radius * 0.1;
  ctx.beginPath();
  ctx.arc(0, 0, radius, 0, Math.PI * 2);
  ctx.stroke();
  ctx.lineWidth = radius * 0.03;
  ctx.beginPath();
  ctx.arc(0, 0, radius * 0.84, 0, Math.PI * 2);
  ctx.stroke();
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const topSize = Math.round(radius * 0.19);
  ctx.font = `800 ${topSize}px ${SERIF}`;
  const measure = (text: string, size: number): number => {
    ctx.font = `800 ${size}px ${SERIF}`;
    return ctx.measureText(text).width;
  };
  const top = fitText(measure, labels.stampTop, {
    maxWidth: radius * 1.2, maxHeight: radius, maxSize: topSize, minSize: 10, maxLines: 1, lineHeight: 1,
  });
  ctx.font = `800 ${top.size}px ${SERIF}`;
  ctx.fillText(top.lines[0] ?? '', 0, -radius * 0.56);
  ctx.font = `900 ${Math.round(radius * 1.15)}px ${SERIF}`;
  ctx.fillText(card.rank, 0, radius * 0.08);
  ctx.font = `800 ${topSize}px ${SERIF}`;
  ctx.fillText('RANK', 0, radius * 0.66);
  ctx.restore();
}

/** 新聞の一面を描く。canvas の確保と挿絵の読み込みは呼び出し側が行う */
export function drawShareImage(
  ctx: CanvasRenderingContext2D,
  card: ShareCard,
  options: DrawOptions = {},
): void {
  const width = options.width ?? SHARE_IMAGE_WIDTH;
  const height = options.height ?? SHARE_IMAGE_HEIGHT;
  const wide = width / height > 1.3;
  const labels = LABELS[card.lang];
  const m = Math.round(width * (wide ? 0.034 : 0.04));
  const left = m;
  const right = width - m;
  const inner = right - left;

  const measureAt = (weight: number | string, family: string) => (text: string, size: number): number => {
    ctx.font = `${weight} ${size}px ${family}`;
    return ctx.measureText(text).width;
  };
  /** 1行に収まる最大サイズで描く（最小でも収まらなければ「…」で切る） */
  const lineFit = (
    text: string, weight: number | string, family: string, maxSize: number, minSize: number, maxWidth: number,
  ): { text: string; size: number } => {
    const fit = fitText(measureAt(weight, family), text, {
      maxWidth, maxHeight: maxSize * 2, maxSize, minSize, maxLines: 1, lineHeight: 1,
    });
    return { text: fit.lines[0] ?? '', size: fit.size };
  };

  ctx.save();
  ctx.globalAlpha = 1;
  ctx.textBaseline = 'alphabetic';
  ctx.textAlign = 'left';
  ctx.fillStyle = PAPER_EDGE;
  ctx.fillRect(0, 0, width, height);
  ctx.fillStyle = PAPER;
  ctx.fillRect(6, 6, width - 12, height - 12);

  // ---- 題字の帯 ----
  const plateSize = wide ? 54 : 66;
  const top = wide ? 30 : 40;
  hRule(ctx, left, right, top, 4);
  hRule(ctx, left, right, top + 7, 1.5);
  const plate = lineFit(labels.nameplate, 900, SERIF, plateSize, 24, inner - 20);
  ctx.font = `900 ${plate.size}px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.fillStyle = INK;
  const plateBase = top + 12 + Math.round(plateSize * 0.95);
  ctx.fillText(plate.text, width / 2, plateBase);

  const dateTop = plateBase + (wide ? 14 : 18);
  hRule(ctx, left, right, dateTop, 3);
  const dateSize = wide ? 20 : 25;
  const dateBase = dateTop + 8 + dateSize + 4;
  // 左: 号外の札と経過時間 / 右: 製品名
  ctx.textAlign = 'left';
  ctx.font = `800 ${dateSize}px ${SANS}`;
  const tagW = Math.ceil(ctx.measureText(labels.extra).width) + 18;
  ctx.fillStyle = STAMP_RED;
  ctx.fillRect(left, dateBase - dateSize - 2, tagW, dateSize + 10);
  ctx.fillStyle = PAPER;
  ctx.fillText(labels.extra, left + 9, dateBase + 1);
  ctx.fillStyle = INK;
  let dateTextX = left + tagW + 14;
  if (card.elapsedHours !== undefined) {
    const hours = Number.isInteger(card.elapsedHours) ? String(card.elapsedHours) : card.elapsedHours.toFixed(1);
    ctx.font = `700 ${dateSize}px ${SANS}`;
    const text = labels.elapsed(hours);
    ctx.fillText(text, dateTextX, dateBase);
    dateTextX += ctx.measureText(text).width + 24;
  }
  ctx.textAlign = 'right';
  const productFit = lineFit(card.product, 600, SANS, dateSize, 12, Math.max(40, right - dateTextX));
  ctx.font = `600 ${productFit.size}px ${SANS}`;
  ctx.fillStyle = INK_SOFT;
  ctx.fillText(productFit.text, right, dateBase);
  const mastEnd = dateBase + 12;
  hRule(ctx, left, right, mastEnd, 1.5);

  // ---- 下の帯（誘い文句・ハッシュタグ・URL）----
  const footBase = height - (wide ? 24 : 34);
  const footSize = wide ? 18 : 24;
  const bandH = wide ? 46 : 66;
  const bandY = footBase - footSize - 12 - bandH;
  ctx.fillStyle = INK;
  ctx.fillRect(left, bandY, inner, bandH);
  const lure = lineFit(labels.lure, 900, SERIF, wide ? 32 : 46, 16, inner - 40);
  ctx.font = `900 ${lure.size}px ${SERIF}`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = PAPER;
  ctx.fillText(lure.text, width / 2, bandY + bandH / 2 + 1);
  ctx.textBaseline = 'alphabetic';
  ctx.font = `700 ${footSize}px ${SANS}`;
  ctx.textAlign = 'left';
  ctx.fillStyle = INK;
  const urlMax = card.url ? Math.round(inner * 0.5) : 0;
  const tagFit = lineFit(card.hashtag, 700, SANS, footSize, 12, inner - urlMax - (card.url ? 20 : 0));
  ctx.font = `700 ${tagFit.size}px ${SANS}`;
  ctx.fillText(tagFit.text, left, footBase);
  if (card.url) {
    const urlFit = lineFit(card.url, 600, SANS, footSize, 12, urlMax);
    ctx.font = `600 ${urlFit.size}px ${SANS}`;
    ctx.textAlign = 'right';
    ctx.fillStyle = INK_SOFT;
    ctx.fillText(urlFit.text, right, footBase);
  }

  // ---- 大見出し ----
  const headlineText = (card.headline && card.headline.trim()) || card.title;
  const bodyH = wide ? 176 : 352;
  const bodyTop = bandY - 14 - bodyH;
  const headBox: Box = {
    x: left,
    y: mastEnd + (wide ? 10 : 16),
    w: inner,
    h: bodyTop - 12 - (mastEnd + (wide ? 10 : 16)),
  };
  const headLH = 1.16;
  const fit = fitText(measureAt(900, SERIF), headlineText, {
    maxWidth: headBox.w,
    maxHeight: headBox.h,
    maxSize: wide ? 92 : 124,
    minSize: wide ? 34 : 44,
    maxLines: wide ? 3 : 4,
    lineHeight: headLH,
  });
  ctx.font = `900 ${fit.size}px ${SERIF}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  const used = fit.lines.length * fit.size * headLH;
  let lineY = headBox.y + Math.max(0, (headBox.h - used) / 2) + fit.size * 0.96;
  for (const line of fit.lines) {
    ctx.fillText(line, headBox.x, lineY);
    lineY += fit.size * headLH;
  }
  hRule(ctx, left, right, bodyTop - 7, 3);

  // ---- 本文の段: 写真 / 小さな記事 / 判子 ----
  const body: Box = { x: left, y: bodyTop, w: inner, h: bodyH };
  const photoW = wide ? 288 : 560;
  const photoH = wide ? bodyH - 6 : Math.round(photoW * 0.6);
  let textX = body.x;
  if (options.illustration) {
    const px = body.x;
    const py = body.y + 2;
    ctx.fillStyle = '#fbf6ea';
    ctx.fillRect(px, py, photoW, photoH);
    ctx.strokeStyle = INK;
    ctx.lineWidth = 2;
    ctx.strokeRect(px + 0.5, py + 0.5, photoW - 1, photoH - 1);
    const pad = wide ? 6 : 8;
    ctx.save();
    ctx.beginPath();
    ctx.rect(px + pad, py + pad, photoW - pad * 2, photoH - pad * 2);
    ctx.clip();
    drawCover(ctx, options.illustration, px + pad, py + pad, photoW - pad * 2, photoH - pad * 2);
    ctx.fillStyle = PHOTO_TINT;
    ctx.fillRect(px + pad, py + pad, photoW - pad * 2, photoH - pad * 2);
    ctx.restore();
    textX = body.x + photoW + (wide ? 22 : 24);
  }

  const radius = wide ? 70 : 80;
  const colRight = right;
  const textW = Math.max(120, (wide ? colRight - (radius * 2 + 20) : colRight) - textX);
  const st = wide ? { title: 28, line: 22, small: 20 } : { title: 30, line: 24, small: 22 };
  let y = body.y + 2 + st.title * 0.95;
  // シナリオ名（2行まで）
  const titleFit = fitText(measureAt(900, SERIF), `【${card.title}】`, {
    maxWidth: textW, maxHeight: st.title * 2.4, maxSize: st.title, minSize: 18, maxLines: 2, lineHeight: 1.2,
  });
  ctx.font = `900 ${titleFit.size}px ${SERIF}`;
  ctx.fillStyle = INK;
  ctx.textAlign = 'left';
  for (const line of titleFit.lines) {
    ctx.fillText(line, textX, y);
    y += titleFit.size * 1.2;
  }
  const rows: Array<{ text: string; weight: number; color: string; size: number }> = [
    { text: `${card.role} / ${labels.playCount(card.playCount)}`, weight: 700, color: INK, size: st.line },
    { text: labels.score(card.score), weight: 700, color: INK, size: st.line },
  ];
  if (card.achievement) {
    rows.push({ text: `${labels.achievement}: ${card.achievement}`, weight: 700, color: STAMP_RED, size: st.small });
  }
  y += 4;
  for (const row of rows) {
    const rowFit = lineFit(row.text, row.weight, SANS, row.size, 12, textW);
    ctx.font = `${row.weight} ${rowFit.size}px ${SANS}`;
    ctx.fillStyle = row.color;
    ctx.fillText(rowFit.text, textX, y);
    y += rowFit.size * 1.4;
  }

  // 判子（横長は右端、正方形は右下の段の端）
  const stampX = right - radius - 4;
  const stampY = wide ? body.y + bodyH / 2 : body.y + bodyH - radius - 6;
  drawStamp(ctx, card, labels, stampX, stampY, radius);

  // 紙面の外枠
  ctx.strokeStyle = INK;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(14.5, 14.5, width - 29, height - 29);

  ctx.restore();
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  if (!src || typeof Image === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    const image = new Image();
    image.onload = () => resolve(image);
    image.onerror = () => resolve(null);
    image.src = src;
  });
}

/** 画面の canvas に描く。挿絵は読めなければ無視する */
export async function renderShareCanvas(
  canvas: HTMLCanvasElement,
  card: ShareCard,
): Promise<void> {
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas 2d is not available');
  const illustration = await loadImage(card.illustrationUrl);
  drawShareImage(ctx, card, {
    width: canvas.width || SHARE_IMAGE_WIDTH,
    height: canvas.height || SHARE_IMAGE_HEIGHT,
    illustration,
  });
}

/** 保存・共有用の PNG */
export function canvasToBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  if (typeof canvas.toBlob !== 'function') return Promise.resolve(null);
  return new Promise((resolve) => {
    canvas.toBlob((blob) => resolve(blob), 'image/png');
  });
}
