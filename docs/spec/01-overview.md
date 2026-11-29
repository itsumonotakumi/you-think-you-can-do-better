# 01. システム概要

## 1. これは何か

インシデント対応シミュレーター「じゃ、あなたがやってみて」（英語名 You Think You Can Do Better?）。実在のセキュリティ事件の **構造だけ** を下敷きにした架空の会社で、同じ事件を 4 つの立場（ロール）から追体験する、テキスト型のゲームである。

- 目的: インシデントレスポンス（事件が起きたときの対応）への理解を促す。実在の企業を批判するものではない。
- 遊び方: 状況の文章と「世間の声」を読み、選択肢を選ぶ。選択に応じて時計が進み、信頼スコアが増減する。最後に記者会見、エンディング、振り返りがある。
- 規模: 16 シナリオ × 4 ロール = 64 本の台本。台本ごとの目安時間（`estimateMinutes`）は 12〜50 分。

企画の背景・トーン・権利面の配慮は [../plan/requirements-ja.md](../plan/requirements-ja.md)（初期の企画書）にある。

## 2. 提供形態

同じ `dist/` を 2 か所に置いている。違いはビルド時の環境変数だけ。

| 版 | URL | ランキング | 配信方法 |
| --- | --- | --- | --- |
| GitHub Pages 版 | `https://itsumonotakumi.github.io/you-think-you-can-do-better/` | 無し | `.github/workflows/pages.yml`（手動起動） |
| Cloudflare 版 | `https://yattemite.pages.dev` | 有り（Pages Functions + D1） | `wrangler` で手動デプロイ |

サーバーが必要なのはランキングだけ。それ以外はすべてブラウザ内で動き、プレイの記録は `localStorage` に保存する。

## 3. 構成

```
┌─────────────── ビルド時 ───────────────┐
│ scenarios/**/*.yaml  ─┐                 │
│ references/*.yaml     ├→ tools/validate（検査）
│ locales/**/*.yaml     │                 │
│ audio/audio-manifest  ─┴→ tools/build-data → src/data/*.json（生成物。git 管理外）
└─────────────────────────────────────────┘
                 │ vite build
                 ▼
┌─────────────── ブラウザ ───────────────┐
│ src/main.ts → src/app/App.svelte        │
│   ├ src/app/screens  画面 S01〜S13      │
│   ├ src/app/store.ts 画面遷移と状態     │
│   ├ src/engine       進行と採点（純関数）│
│   ├ src/storage      localStorage        │
│   ├ src/i18n         文言（日・英）      │
│   ├ src/audio        BGM・効果音         │
│   └ src/app/ranking  API 呼び出し        │
└─────────────────────────────────────────┘
                 │ /api/*（Cloudflare 版だけ）
                 ▼
┌─────── Cloudflare Pages Functions ─────┐
│ functions/api/{plays,ranking,stats}.ts  │
│   ├ src/engine を再利用して点数を再計算 │
│   └ D1（migrations/）                   │
└─────────────────────────────────────────┘
```

## 4. 技術スタック

| 分類 | 採用 | 版（`package.json`） |
| --- | --- | --- |
| 言語 | TypeScript | ~5.9.0 |
| 画面 | Svelte 5（runes: `$state` など） | 5.57.3 |
| ビルド | Vite | 8.3.6 |
| 単体テスト | Vitest（`environment: node`） | 5.1.0 |
| E2E テスト | Playwright | 1.65.0 |
| YAML の読み込み | `yaml` | 2.9.1 |
| 型検査 | `svelte-check` | 4.7.8 |
| サーバー | Cloudflare Pages Functions + D1 + Turnstile + Cache API | `wrangler`（`npx` で実行。依存には入れていない） |

- **実行時の依存パッケージは 0 個**（すべて `devDependencies`）。画面に配るのは自作コードと Svelte のランタイムだけ。
- 検査・ビルドのツールは `node --experimental-strip-types` で TypeScript を直接実行する。この機能を持つ Node.js が必要（CI で使っている版は [06-build-test-deploy.md](06-build-test-deploy.md) を参照）。
- パッケージ管理は npm（`package-lock.json`）。

## 5. ディレクトリ

| パス | 内容 | git 管理 |
| --- | --- | --- |
| `scenarios/<id>/scenario.yaml` | シナリオの共通部分（会社、記者会見、エンディングなど） | ○ |
| `scenarios/<id>/roles/<role>.yaml` | ロールごとの台本（判断ポイント、声、文案など） | ○ |
| `references/references.yaml` | 採点の根拠データ（ガイドライン・法令） | ○ |
| `locales/<lang>/ui/*.yaml`、`locales/<lang>/notices.yaml` | 画面の文言（`ja`・`en`） | ○ |
| `audio/audio-manifest.yaml` | 音声素材の台帳（出典・利用条件） | ○ |
| `audio/bgm/`、`audio/se/` | 音声ファイル本体 | ✕（再配布禁止のため。非公開リポジトリで管理） |
| `public/illustrations/` | 挿絵（WebP、177 枚） | ○ |
| `src/engine/` | ゲームエンジン。`types.ts` が全体の共有契約 | ○ |
| `src/app/` | 画面（Svelte）、store、称号、見出し、シェア、ランキングのクライアント | ○ |
| `src/storage/`、`src/i18n/`、`src/audio/`、`src/data/loader.ts` | 保存、文言、音、生成データの読み込み | ○ |
| `src/data/*.json`、`src/data/scenarios/*.json` | `build:data` の生成物 | ✕ |
| `functions/` | ランキング API（Cloudflare Pages Functions） | ○ |
| `migrations/` | D1 のスキーマ | ○ |
| `tools/validate/` | シナリオ検査ツール | ○ |
| `tools/build-data/` | YAML → JSON の変換 | ○ |
| `tools/dev/run-agent.sh` | 開発用: git worktree ごとにコーディングエージェントを走らせるスクリプト | ○ |
| `tests/unit/`、`tests/e2e/`、`tests/fixtures/` | テスト | ○ |
| `docs/` | 文書（[../README.md](../README.md)） | ○ |
| `dist/`、`.worktrees/`、`.wrangler/`、`test-results/`、`node_modules/` | 生成物・作業用 | ✕ |

## 6. 用語

| 用語 | 意味 |
| --- | --- |
| シナリオ | 1 つの事件。`no01-nebula` のような id を持つ |
| ロール | プレイヤーの立場。`executive`（経営者）/ `officer`（役員・グループ会社社長）/ `lead`（セキュリティ部門長）/ `analyst`（セキュリティ担当者） |
| 判断ポイント（point） | 状況の文章と選択肢のひとまとまり |
| フェーズ | 事件対応の段階。`detect`（検知）→ `contain`（封じ込め）→ `organize`（体制）→ `investigate`（調査）→ `notify`（通知・公表）→ `recover`（復旧）→ `after`（事後） |
| ゲージ | `damage`（被害）/ `flame`（炎上）/ `trust`（信頼）/ `stamina`（体力）。0〜100 |
| 方針点 | 選択肢そのものの点数 |
| 細目 | 選択肢や文案に付く小さな加点・減点（±1〜20）。評価軸（時間・順序・言い回し・内容・記録・配慮）を持つ |
| 素点（raw） | 方針点・細目・ペナルティなどの合計 |
| 公式スコア（official） | 素点にプレイ回数の係数を掛けたもの。ランクとランキングに使う |
| ランク | S / A / B / C / D |
| 世間の声（voice） | SNS・報道・上司・ベンダー・攻撃者などの発言。誤対応を誘う声（ミスリード）が混ざる |
| 臆病ゲージ | 「様子を見る」系の選択（`coward`）を続けると減点される仕組み |
| 遅れて来る効果（delayed） | 選択の結果が、数フェーズ後に点数やゲージに現れる仕組み |
| 文案作成（draft） | お詫び文や報告書の部品を選ぶ場面（画面 S06） |
| 記者会見（press） | 最後に制限時間つきで質問に答える場面（画面 S07） |
| メモ（note） | 本編で記録に残した事実。記者会見で、メモがあるときだけ選べる回答がある |
| 根拠（reference） | 採点の裏付けになる公開資料。`references.yaml` に id で登録する |
| 本番モード（hard） | 判断ごとに制限時間があり、解説を最後にまとめて見るモード |
| 通常モード（normal） | 制限時間なし |
| 旗（flag） | 選択やイベントで立つ真偽値。分岐の条件に使う |
| 演出キュー（Cue） | エンジンが画面に渡す「鳴らす音・出す演出」の一覧 |
| `ytcdb` | 保存キーなどに使う接頭辞（You Think you Can Do Better の略） |
| `yattemite` | Cloudflare 側のプロジェクト名 |

## 7. 現在の収録内容

| id | 題 | 難易度（1〜5） |
| --- | --- | --- |
| `no01-nebula` | 安全を売る会社が、安全でなかった | 5 |
| `no02-paybridge` | 注意喚起を読んだ日に、もう入られていた | 3 |
| `no03-yamabiko` | 予算も人もない。あるのは社長の甥だけ | 2 |
| `no04-goride` | 退会したはずのあなたの免許証が、まだここにある | 4 |
| `no05-kogane` | システムが止まっても、酒場は待ってくれない | 4 |
| `no06-amatsu` | 今年いちばん優秀な新人は、存在しなかった | 5 |
| `no07-connectcall` | 10年間、誰も気づかなかった | 3 |
| `no08-kaname` | うちが止まると、取引先のラインが止まる | 3 |
| `no09-hamakaze` | カルテが開かない。急患は来る | 4 |
| `no10-nexus` | 漏らしたのは、一番真面目な社員だった | 3 |
| `no11-hinata` | 店は開いている。荷物が届かない | 3 |
| `no12-sorano` | 誰でも見られる場所に、会員の名前があった | 4 |
| `no13-tsumugi` | 預かったデータが、外に出た | 4 |
| `no14-poppo` | 残高は消えた。アプリは動いている | 3 |
| `no15-kotonoha` | 顧客の設計書が、外部のAIの中にあった | 2 |
| `no16-hajime` | そのメール、全員に届いています（入門編） | 1 |

すべて版 `1.0.0`、`status: latest`、4 ロールそろい。シナリオ本文は日本語のみ（`languages: [ja]`、英語欄は空文字）。画面の文言は日本語と英語。
