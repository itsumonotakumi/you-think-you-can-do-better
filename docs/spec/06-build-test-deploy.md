# 06. ビルド・テスト・デプロイ

## 1. 準備

| 必要なもの | 内容 |
| --- | --- |
| Node.js | CI は 24 を使う。検査・ビルドのツールが `node --experimental-strip-types`（TypeScript を直接実行する機能）を使うので、この機能を持つ版が必要 |
| npm | 依存の導入は `npm ci` |
| Playwright のブラウザ | E2E を動かすときだけ。`npx playwright install chromium` |
| wrangler | Cloudflare 版を動かす・デプロイするときだけ。`npx wrangler …` で実行（依存には入れていない） |

クローン直後の手順:

```sh
npm ci
YTCDB_AUDIO=optional npm run build:data   # 音声ファイルが無いクローンでは必須（C22 を免除する）
YTCDB_AUDIO=optional npm run dev          # 開発サーバー（build:data を内側で実行する）
```

公開リポジトリに音声ファイルは入っていないため、`YTCDB_AUDIO=optional` を付けないと `build:data` が C22 で止まる（5 節）。

## 2. npm スクリプト

| コマンド | 内容 | 目安 |
| --- | --- | --- |
| `npm run validate` | シナリオなどの全検査（C01〜C26。経路検査を含む） | 約 2 分半 |
| `npm run build:data` | 検査（経路検査を除く）をしてから YAML を JSON に変換 | 約 1.5 秒 |
| `npm run dev` | `build:data` の後、Vite の開発サーバー | |
| `npm run build` | `validate` → `build:data` → `vite build` → 音声ファイルを `dist/audio/` にコピー | |
| `npm run preview` | `dist/` を確認用に配信 | |
| `npm run check` | `svelte-check`（型検査） | |
| `npm test` | 単体テスト（Vitest） | |
| `npm run test:e2e` | E2E テスト（Playwright） | |

変更後の確認（CI と同じ内容）:

```sh
YTCDB_AUDIO=optional npm run validate && YTCDB_AUDIO=optional npm run build:data && npm test && npm run check && npx vite build
```

- `YTCDB_AUDIO=optional`: 音声ファイルが手元に無くても、検査 C22 をエラーにしない。**手元と通常の CI では必ず付ける。** 付けないと、台帳にある音声ファイルが 1 つでも無ければ `validate`・`build:data`・`npm run build` が失敗する。`&&` でつなぐときは、C22 を通るコマンドそれぞれに付ける（先頭に 1 つ書いても後ろのコマンドには効かない）。
- シナリオや文言を変えたら、`npm test` の前に `npm run build:data` をやり直す（テストは生成された JSON を読む）。

## 3. テスト

### 3.1 単体テスト（Vitest）

- 設定は `vite.config.ts`。対象は `tests/unit/**/*.test.ts`、実行環境は `node`（DOM なし）。
- Svelte のコンポーネントは mount しない。画面のロジックは `.ts` に切り出して関数として試し、`.svelte` はソースの文字列を読んで確認するテストがある（`*/source.test.ts`）。画面の動きは E2E で確認する。
- 記録上の件数は 1855 件（2026-11-14 時点。その後の変更で増えている）。

守るべきテスト:

| ファイル | 役割 |
| --- | --- |
| `tests/fixtures/scenario.ts` | 共有のテスト用シナリオ。30 以上のテストが使う。**書き換えると広範囲に影響する** |
| `tests/unit/golden/golden.test.ts` | エンジンのゴールデンテスト（回数係数、ランクのしきい値、良い対応の走行、致命的な失点の走行、臆病ゲージと期限切れ、メモが要る回答、決定性、演出キューに正誤を入れない）。**エンジンの仕様そのもの。期待値を変えるのは仕様を変えるときだけ** |

`tests/unit/` のフォルダ名は、多くが開発時の作業単位の名前である（規則を定めた文書は無い）。

| 名前の形 | 対象 |
| --- | --- |
| `engine-core`、`engine-read`、`golden`、`hard-mode`、`tune-ranks` | エンジン |
| `validate`、`validate-paths`、`validate-bias` | 検査ツール（本体、経路検査、C23〜C25） |
| `rank-api`、`rank-auto`、`rank-ui`、`fix-rank-api` | ランキング（API、自動登録と削除、ブラウザ側、レビュー指摘の修正） |
| `screens-a` / `-b` / `-c`、`ui-play`、`ui-review`、`s07-captions`、`reload-keep`、`theme`、`share`、`headline`、`achievements`、`illust`、`scene-illust`、`storage-i18n`、`audio-fx` など | 画面と付加機能 |
| `noNN-<名前>`、`noNN-<ロール>`、`noNN-review`、`scNN`、`scenario-noN`、`rNN-<ロール>`、`officer/`・`lead/`・`analyst/` | シナリオごと・ロールごとの内容の検査（レビュー指摘の再発防止を含む） |
| `fix-*`、`fix-sec-*` | 不具合・脆弱性検査の指摘を直したときの再発防止テスト |

新しいテストは、対象が分かる名前のフォルダに置けばよい（既存の名前に合わせる必要はない）。

### 3.2 E2E テスト（Playwright）

設定は `playwright.config.ts`。

| 項目 | 値 |
| --- | --- |
| 対象 | `tests/e2e/` |
| サーバー | `npm run build:data && npx vite --port 5179 --strictPort` を自動で起動（手元では起動済みのものを再利用） |
| プロジェクト | `pc`（1280×800）、`mobile`（390×844、タッチあり）。どちらも Chromium |
| ロケール | `ja-JP`、`Asia/Tokyo` |
| 再試行 | CI では 1 回、手元では 0 回 |

- 画面の判定は `data-screen` 属性で行う（文言に依存しない。`tests/e2e/helpers.ts`）。
- 手元に音声ファイルが無い場合は `YTCDB_AUDIO=optional npm run test:e2e` とする（自動起動する `build:data` が C22 で止まるため）。
- ランキングの E2E は API をモックする。開発サーバーでは `globalThis.__YTCDB_API_BASE__` で API の向き先を差し替えられる。
- 記録上の件数は 52 件（2026-11-14 時点）。

| spec | 確認すること |
| --- | --- |
| `title` | タイトルと注記 |
| `playthrough` | 最後まで遊んで、エンディングと振り返りまで |
| `replay` | 2 回目のプレイの表示 |
| `language` | 英語への切り替え |
| `resume` | 中断と「続きから」 |
| `console` | 一通り操作してコンソールのエラーが 0 件 |
| `hard-mode` | 本番モード（残り時間、時間切れ、振り返り、プレイ回数） |
| `ranking` | ランキングの導線、自動登録、削除 |
| `reload-keep` | 再読み込みしても画面・進行・結果が消えない |
| `share` | シェア画像と投稿文 |
| `illustrations`、`scene-illust` | 挿絵（無くても壊れない） |
| `mute`、`theme` | ミュートボタン、配色 |
| `scroll-top`、`scroll-situation` | 画面遷移時と選択後のスクロール |
| `ui-play`、`fix-ui-features` | プレイ画面の改善、レビュー指摘の確認 |

## 4. CI（`.github/workflows/ci.yml`）

- きっかけ: すべてのプルリクエストと、`main` への push。
- 全体に `YTCDB_AUDIO=optional`。

| ジョブ | 実行する条件 | 内容 |
| --- | --- | --- |
| `test` | 常に | `npm ci` → `npm run validate` → `npm run build:data` → `npm test` → `npm run check` → `npx vite build` → `npm audit --omit=dev --audit-level=low` |
| `e2e` | `main` への push のときだけ（`test` の後） | Chromium を入れて `npx playwright test` |

守っていること:

- GitHub Actions は **コミットの SHA で固定** している（タグではなく）。更新は Dependabot（`.github/dependabot.yml`。npm と Actions を毎週）。
- 権限は `contents: read` だけ。checkout は `persist-credentials: false`。
- ワークフローの設定そのものにも単体テストがある（`tests/unit/fix-build/workflows.test.ts`、`tests/unit/fix-sec-tools/workflows.test.ts`）。ワークフローを変えるとこれらが落ちることがある。

## 5. 音声ファイルの扱い

音声ファイル（mp3）は、各配布元の規約で素材単体の再配布が禁止されている。そのため公開リポジトリには置かない（`.gitignore` で `audio/bgm/*` と `audio/se/*` を除外）。

| 場面 | 音声ファイル | 対応 |
| --- | --- | --- |
| 手元の開発 | 無い | `YTCDB_AUDIO=optional` を付ける。アプリは無音で動く |
| 通常の CI | 無い | 同上 |
| GitHub Pages への配信 | 非公開リポジトリ `itsumonotakumi/ytcdb-audio` から取る | ワークフローが `secrets.AUDIO_REPO_TOKEN`（Contents の読み取りだけ）で取得して `audio/` に置く。`YTCDB_AUDIO` を付けないので、欠けがあれば配信が失敗する |
| Cloudflare 版のビルド | 手元に置く必要がある | 非公開リポジトリから `audio/bgm/`・`audio/se/` にコピーしてからビルドする。置かずに `YTCDB_AUDIO=optional` でビルドすると、無音の版ができる |

ビルドの最後に `tools/build-data/copy-audio.ts` が、`audio/bgm/` と `audio/se/` のうち名前が `^[a-z0-9_]+\.mp3$` に合うファイルを `dist/audio/` へコピーする。

台帳（`audio/audio-manifest.yaml`）の `termsCheckedAt` が 365 日を超えると、検査 C22 がエラーになる。**現在の値は全件 `2026-11-08` なので、2027-11-08 を過ぎると `validate` が失敗する。それまでに全件の規約を再確認して日付を更新すること。**

## 6. デプロイ

### 6.1 GitHub Pages 版（ランキング無し）

`.github/workflows/pages.yml`。**手動起動だけ**（Actions の画面から「Deploy to GitHub Pages」を実行）。`main` ブランチ以外では動かない。

1. 非公開リポジトリから音声ファイルを取得する。
2. `npm ci` → `npm run build`（`VITE_SITE_URL=https://itsumonotakumi.github.io/you-think-you-can-do-better`。`VITE_API_BASE` は渡さない）。
3. `npm test`。
4. `dist/` を Pages に配信する。

リポジトリ側の設定: Pages の Source は「GitHub Actions」、`github-pages` 環境は `main` だけ配信可、シークレット `AUDIO_REPO_TOKEN`。

### 6.2 Cloudflare 版（ランキング有り）

自動化していない。手元から `wrangler` で行う。設定は `wrangler.toml`（プロジェクト名 `yattemite`、出力 `dist`、D1 のバインディング `DB`）。

```sh
# 1. 音声ファイルを audio/bgm・audio/se に置く（5 節）

# 2. スキーマの変更があれば、先に本番の D1 に適用する
npx wrangler d1 migrations list yattemite-ranking --remote
npx wrangler d1 migrations apply yattemite-ranking --remote

# 3. ランキングを有効にしてビルドする
VITE_SITE_URL=https://yattemite.pages.dev \
VITE_API_BASE=/ \
VITE_TURNSTILE_SITEKEY=<Turnstile のサイトキー> \
npm run build

# 4. デプロイする
npx wrangler pages deploy dist --project-name yattemite
```

- 手順 4 のコマンドは wrangler の標準の使い方で、過去の作業記録には残っていない。実行前に `npx wrangler pages deploy --help` で確認すること。`functions/` は `wrangler` がリポジトリのルートから自動で束ねる。
- Turnstile のサイトキーは公開値。値は [../archive/development-log.md](../archive/development-log.md) の 2026-11-14 の記録にある。
- 秘密鍵（`TURNSTILE_SECRET`、`IP_HASH_SECRET`）は設定済み。作り直すときは `npx wrangler pages secret put <名前> --project-name yattemite`。
- ドメインを変えたら、`wrangler.toml` の `ALLOWED_HOSTS` と、ビルド時の `VITE_SITE_URL` を両方直す。
- **本番へのデプロイと本番 D1 への適用は、取り消しにくい操作である。実行前に必ず人の承認を得ること。**

### 6.3 Cloudflare 版を手元で動かす

```sh
YTCDB_AUDIO=optional npm run build:data
npx wrangler d1 migrations apply yattemite-ranking --local

# .dev.vars（git 管理外）に次を書く
#   ALLOW_NO_TURNSTILE="true"
#   IP_HASH_SECRET="任意の文字列"

VITE_API_BASE=/ npx vite build
npx wrangler pages dev dist
```

`ALLOW_NO_TURNSTILE` は `.dev.vars` にだけ書く。`wrangler.toml` に書くと、本番で Turnstile の検証を省略してしまう。

## 7. 依存の管理

- 実行時の依存は 0 個。`npm audit --omit=dev` は 0 件を保つ（CI で確認）。
- 既知: `deepmerge`（`@sveltejs/vite-plugin-svelte` 経由、重大度 low、修正版なし、ビルド時だけ）。
- 版は `package.json` で固定（`typescript` だけ `~`）。更新は Dependabot のプルリクエストで行う。
- シークレットの混入検査（gitleaks）を過去に実施し、漏えいなしを確認している。CI には入っていない。
