// E2E の共通の準備。本編の案内（コーチマーク）は初回に自動で出て操作を塞ぐので、
// 既存の E2E では開始前に「案内は見た」印を入れておく。案内そのものを確かめる E2E は
// `test.use({ tutorialSeen: false })` で印を入れない。
import { test as base } from '@playwright/test';

export * from '@playwright/test';

/** 案内を見終えた印（src/storage の SESSION_KEYS.tutorial と同じキー） */
export const TUTORIAL_KEY = 'ytcdb:v1:tutorial';

export const test = base.extend<{ tutorialSeen: boolean }>({
  tutorialSeen: [true, { option: true }],
  page: async ({ page, tutorialSeen }, use) => {
    if (tutorialSeen) {
      await page.addInitScript((key) => {
        try {
          // 「データを消す」などで消した後の再読み込みでも、案内を出さずに済ませる
          if (window.localStorage.getItem(key) === null) {
            window.localStorage.setItem(key, JSON.stringify({ seen: true }));
          }
        } catch {
          // 保存できない環境では、何もしない
        }
      }, TUTORIAL_KEY);
    }
    await use(page);
  },
});
