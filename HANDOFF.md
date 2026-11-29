# HANDOFF

最終更新: 2026-11-29

開発を引き継ぐための入口。詳しい内容は `docs/` にある。

## まず読むもの

1. [docs/spec/07-development-guide.md](docs/spec/07-development-guide.md) — 原則、変更の手順、落とし穴、残っている作業
2. [docs/README.md](docs/README.md) — 文書の目次
3. `src/engine/types.ts` — 全モジュールの共有契約

## 動かす

```sh
npm ci
YTCDB_AUDIO=optional npm run build:data   # 音声ファイルが無いクローンでは必須
YTCDB_AUDIO=optional npm run dev
```

変更後の確認:

```sh
YTCDB_AUDIO=optional npm run validate && YTCDB_AUDIO=optional npm run build:data && npm test && npm run check && npx vite build
```

## 現在の状態

- 16 シナリオ × 4 ロール。画面 S01〜S13。
- GitHub Pages 版（ランキング無し）と Cloudflare 版（`yattemite.pages.dev`、ランキング有り）を公開済み。
- `main` に統合済み: シェア（#6）、ランキング（#7）、新聞見出し（#8）、称号（#9）、本番モード（#10）、新シナリオ（#14〜#19）。

## 次にやること

- 未実装: #11 情報収集の駆け引き、#12 ロールをまたぐ真相、#13 今日の事件
- 人の判断・作業が要るもの: 根拠データの原典確認、内容の最終通読、プレイテスト、本番 D1 のマイグレーション `0003` の適用確認

一覧は [docs/spec/07-development-guide.md](docs/spec/07-development-guide.md) の 6 章。

## 過去の経過

2026-11-08〜11-15 の作業記録（体制、作業の波、本番設定の作業）は [docs/archive/development-log.md](docs/archive/development-log.md)。
