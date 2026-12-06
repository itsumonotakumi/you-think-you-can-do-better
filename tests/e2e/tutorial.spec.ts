// 遊び方の案内: 本編の案内（コーチマーク）と、タイトルの「遊び方」。
// 案内を確かめるので、既存の E2E と違い「案内は見た」印を入れない。
import { expect, test, TUTORIAL_KEY, type Page } from './fixtures';
import { openTitle, startNewPlay, waitForScreen } from './helpers';

test.use({ tutorialSeen: false });

const DIALOG = '[data-tour-dialog]';
const PROGRESS_KEY = 'ytcdb:v1:progress';

interface Rect { left: number; top: number; right: number; bottom: number }

async function readKey(page: Page, key: string): Promise<string | null> {
  return page.evaluate((k) => localStorage.getItem(k), key);
}

async function historyLength(page: Page): Promise<number> {
  return page.evaluate((key) => {
    const raw = localStorage.getItem(key);
    if (!raw) return -1;
    const state = JSON.parse(raw) as { history?: unknown[] };
    return state.history?.length ?? -1;
  }, PROGRESS_KEY);
}

/** 案内の吹き出しと枠が、画面内に収まり、重ならず、対象が見えているか */
async function layoutProblems(page: Page): Promise<string[]> {
  return page.evaluate((dialogSel) => {
    const vw = document.documentElement.clientWidth;
    const vh = window.innerHeight;
    const rectOf = (el: Element | null): Rect | null => {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      return { left: r.left, top: r.top, right: r.right, bottom: r.bottom };
    };
    const problems: string[] = [];
    const dialog = document.querySelector(dialogSel);
    const card = rectOf(dialog?.querySelector('.tour__card') ?? null);
    const spot = rectOf(dialog?.querySelector('.tour__spot') ?? null);
    const stepId = dialog?.getAttribute('data-tour-step') ?? '';
    if (!card) return ['吹き出しが無い'];
    if (card.left < -0.5 || card.top < -0.5 || card.right > vw + 0.5 || card.bottom > vh + 0.5) {
      problems.push(`吹き出しが画面からはみ出す ${JSON.stringify(card)} vp=${vw}x${vh}`);
    }
    if (!spot) {
      problems.push('対象の枠が無い');
      return problems;
    }
    const visibleHeight = Math.min(spot.bottom, vh) - Math.max(spot.top, 0);
    const visibleWidth = Math.min(spot.right, vw) - Math.max(spot.left, 0);
    if (visibleHeight < 20 || visibleWidth < 20) problems.push(`枠が画面に見えない ${stepId}`);
    const overlapX = Math.min(card.right, spot.right) - Math.max(card.left, spot.left);
    const overlapY = Math.min(card.bottom, spot.bottom) - Math.max(card.top, spot.top);
    if (overlapX > 1 && overlapY > 1) problems.push(`吹き出しが枠に重なる ${stepId}`);
    return problems;
  }, DIALOG);
}

async function expectLayoutOk(page: Page): Promise<void> {
  await expect.poll(() => layoutProblems(page), { timeout: 5_000 }).toEqual([]);
}

test.describe('本編の案内', () => {
  test('初めて本編に入ると自動で出て、最後まで進められる', async ({ page }) => {
    await openTitle(page);
    await startNewPlay(page);

    const dialog = page.locator(DIALOG);
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute('role', 'dialog');
    await expect(dialog).toHaveAttribute('aria-modal', 'true');
    await expect(dialog.locator('.tour__count')).toHaveText('1/7');

    // フォーカスは案内の中にある
    const focusInside = (): Promise<boolean> =>
      page.evaluate((sel) => document.querySelector(sel)?.contains(document.activeElement) ?? false, DIALOG);
    expect(await focusInside()).toBe(true);

    // 案内が出ている間は、数字キーで選べない
    await page.keyboard.press('1');
    await page.keyboard.press('2');
    expect(await historyLength(page)).toBe(0);
    await expect(dialog).toBeVisible();

    // Tab を押しても、案内の外に出ない
    for (let i = 0; i < 5; i += 1) await page.keyboard.press('Tab');
    expect(await focusInside()).toBe(true);

    const expectedSteps = ['clock', 'deadline', 'gauges', 'situation', 'voices', 'notes', 'choices'];
    for (let i = 0; i < expectedSteps.length; i += 1) {
      await expect(dialog).toHaveAttribute('data-tour-step', expectedSteps[i]!);
      await expect(dialog.locator('.tour__count')).toHaveText(`${i + 1}/7`);
      await expectLayoutOk(page);
      await dialog.locator('.btn--primary').click();
    }

    // 最後まで見たら閉じ、印が残る
    await expect(dialog).toHaveCount(0);
    expect(JSON.parse((await readKey(page, TUTORIAL_KEY)) ?? 'null')).toEqual({ seen: true });

    // 閉じた後は、数字キーで選べる
    await page.keyboard.press('1');
    await expect.poll(() => historyLength(page)).toBe(1);
  });

  test('戻る・スキップ・キー操作（→ Enter ← Esc）ができる', async ({ page }) => {
    await openTitle(page);
    await startNewPlay(page);
    const dialog = page.locator(DIALOG);
    await expect(dialog).toBeVisible();

    // 最初の歩では「戻る」を押せない
    await expect(dialog.getByRole('button', { name: '戻る' })).toBeDisabled();

    await page.keyboard.press('ArrowRight');
    await expect(dialog.locator('.tour__count')).toHaveText('2/7');
    await page.keyboard.press('Enter');
    await expect(dialog.locator('.tour__count')).toHaveText('3/7');
    await page.keyboard.press('ArrowLeft');
    await expect(dialog.locator('.tour__count')).toHaveText('2/7');
    await dialog.getByRole('button', { name: '戻る' }).click();
    await expect(dialog.locator('.tour__count')).toHaveText('1/7');

    // Esc でスキップ。印は残り、本編は進んでいない
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    expect(JSON.parse((await readKey(page, TUTORIAL_KEY)) ?? 'null')).toEqual({ seen: true });
    expect(await historyLength(page)).toBe(0);
  });

  test('「スキップ」のボタンでも閉じ、再読み込みしても自動では出ない', async ({ page }) => {
    await openTitle(page);
    await startNewPlay(page);
    const dialog = page.locator(DIALOG);
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'スキップ' }).click();
    await expect(dialog).toHaveCount(0);

    await page.reload();
    await waitForScreen(page, 'S05Main');
    await expect(page.locator('[data-screen="S05Main"]')).toBeVisible();
    await expect(page.locator(DIALOG)).toHaveCount(0);
  });

  test('本編の「?」ボタンで、いつでも出し直せる', async ({ page }) => {
    await openTitle(page);
    await startNewPlay(page);
    await page.keyboard.press('Escape');
    await expect(page.locator(DIALOG)).toHaveCount(0);

    const help = page.locator('[data-tour-help]');
    await help.click();
    await expect(page.locator(DIALOG)).toBeVisible();
    await expect(page.locator(`${DIALOG} .tour__count`)).toHaveText('1/7');
    await page.keyboard.press('Escape');
    await expect(page.locator(DIALOG)).toHaveCount(0);
    // 閉じたら「?」へフォーカスが戻る
    await expect(help).toBeFocused();
  });

  test('タイトルの「遊び方」から説明を出し、案内を出し直す印を作れる', async ({ page }) => {
    await openTitle(page);
    // 印を入れた状態から始める
    await page.evaluate((key) => localStorage.setItem(key, JSON.stringify({ seen: true })), TUTORIAL_KEY);

    await page.locator('[data-howto-open]').click();
    const howto = page.locator('[data-part="howto"]');
    await expect(howto).toBeVisible();
    await expect(howto).toContainText('目的');
    await expect(howto).toContainText('ゲームの流れ');
    await expect(howto).toContainText('通常モードと本番モード');
    await expect(howto).toContainText('ランクの見方');
    // 開いたときは先頭（見出し）が見えている
    await expect(howto.locator('h1')).toBeInViewport();

    await howto.locator('[data-howto-replay]').click();
    await expect(howto.locator('[data-howto-replay-done]')).toBeVisible();
    expect(await readKey(page, TUTORIAL_KEY)).toBeNull();

    // Esc で閉じる
    await page.keyboard.press('Escape');
    await expect(howto).toHaveCount(0);

    // 次のプレイで、案内がもう一度出る
    await startNewPlay(page);
    await expect(page.locator(DIALOG)).toBeVisible();
  });

  test('壊れた印は信用せず、案内を出す', async ({ page }) => {
    await openTitle(page);
    await page.evaluate((key) => localStorage.setItem(key, '{"seen":"yes"}'), TUTORIAL_KEY);
    await startNewPlay(page);
    await expect(page.locator(DIALOG)).toBeVisible();
  });
});

test.describe('本編の案内（本番モード）', () => {
  test('制限時間の歩が入り、記録の歩は出ない。出ている間は時間が止まる', async ({ page }) => {
    await page.clock.install();
    await page.goto('/');
    await waitForScreen(page, 'S01Title');
    await page.locator('[data-screen="S01Title"] button.btn--primary').first().click();
    await waitForScreen(page, 'S03ScenarioSelect');
    await page.locator('[data-screen="S03ScenarioSelect"] .scenario-card button.btn--primary').first().click();
    await waitForScreen(page, 'S04RoleSelect');
    await page.locator('[data-screen="S04RoleSelect"] input[type="radio"][value="hard"]').check();
    await page.locator('[data-screen="S04RoleSelect"] .role-card button.btn--primary').first().click();
    await waitForScreen(page, 'S02Prologue');
    await page.locator('[data-screen="S02Prologue"] button.btn--primary').click();
    await waitForScreen(page, 'S05Main');

    const dialog = page.locator(DIALOG);
    await expect(dialog).toBeVisible();
    await expect(dialog.locator('.tour__count')).toHaveText('1/7');

    // 案内が出ている間に 2 分たっても、時間切れにならない
    await page.clock.fastForward(120_000);
    expect(await historyLength(page)).toBe(0);
    await expect(page.locator('[data-screen="S05Main"] [role="timer"]')).toContainText('60');

    const seen: string[] = [];
    for (let i = 0; i < 7; i += 1) {
      seen.push((await dialog.getAttribute('data-tour-step')) ?? '');
      await expectLayoutOk(page);
      await dialog.locator('.btn--primary').click();
    }
    expect(seen).toEqual(['clock', 'deadline', 'gauges', 'timer', 'situation', 'voices', 'choices']);
    await expect(dialog).toHaveCount(0);
  });
});
