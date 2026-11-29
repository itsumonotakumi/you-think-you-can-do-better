# 07. 開発継続ガイド

このリポジトリの開発を引き継ぐ人・AI エージェント向け。最初にこの文書を読み、作業の種類に応じて他の仕様書を開く。

## 1. 最初の 10 分

```sh
npm ci
YTCDB_AUDIO=optional npm run build:data   # 生成データを作る（必須）
npm test                                  # 単体テストが通ることを確認
YTCDB_AUDIO=optional npm run dev          # 画面を見る
```

公開リポジトリに音声ファイルは入っていない。`YTCDB_AUDIO=optional` を付けないと `validate`・`build:data` が C22 で止まる（[06-build-test-deploy.md](06-build-test-deploy.md) 5 節）。

読む順番:

1. [01-overview.md](01-overview.md) — 全体像と用語
2. `src/engine/types.ts` — 全モジュールの共有契約（465 行。冒頭のコメントに進行の決め事がある）
3. 作業に関係する仕様書（下の表）

| やりたいこと | 読む文書 | 主に触る場所 |
| --- | --- | --- |
| シナリオを足す・直す | [03-scenario-format.md](03-scenario-format.md) | `scenarios/`、`references/`、`tools/validate/denylist.yaml`、`functions/_lib/scenarios.ts` |
| 進行・採点を変える | [02-engine.md](02-engine.md) | `src/engine/`、`tests/unit/golden/` |
| 画面を変える | [04-frontend.md](04-frontend.md) | `src/app/`、`locales/` |
| ランキングを変える | [05-ranking-api.md](05-ranking-api.md) | `functions/`、`migrations/`、`src/app/ranking/` |
| 検査項目を足す | [03-scenario-format.md](03-scenario-format.md) 7 節 | `tools/validate/checks.ts` |
| 公開する | [06-build-test-deploy.md](06-build-test-deploy.md) | `.github/workflows/`、`wrangler.toml` |

## 2. 守ること（設計の原則）

優先順位は **開発コスト（無料枠で動くこと）＞ セキュリティ ＞ 品質 ＞ 開発速度**。

| 原則 | 具体的には |
| --- | --- |
| エンジンは純関数で決定的 | 乱数・現在時刻・DOM・保存に触らない。サーバーが同じコードで点数を再計算するため、ここが崩れるとランキングが壊れる |
| 本編で正誤を漏らさない | 点数、`misleading`、`explain`、選択率は、振り返り（S09）でだけ見せる。演出キューにも入れない |
| 実在の企業・人物を出さない | 会社・人物・数字はすべて架空。禁止語リストで機械的に検査する。元の事件が特定できる組み合わせ（年 × 業種 × 特徴）も避ける |
| 「悪いのは犯罪者」 | 被害に遭った企業を責める内容にしない。注記 `criminal` を必ず出す（検査 C19） |
| 保存データを信用しない | `localStorage` から読んだ値は、型と範囲を確認してから使う |
| サーバーは点数を受け取らない | 選択の並びだけを受け取り、再生して点数を決める |
| 個人情報を持たない | 生の IP を保存しない。ニックネームに本名を入れないよう案内する |
| 無料枠を超えない | 有料の機能を足さない。書き込み・読み取りの回数に上限を設ける |
| 実行時の依存を増やさない | 現在 0 個。足す前に、自作で済まないかを考える |
| 文言を直書きしない | `locales/ja` と `locales/en` の両方に足す |
| 素材が無くても動く | 音声ファイル・挿絵が無くても、画面は壊れない |

## 3. 変更の手順（種類別）

### 3.1 シナリオを足す

[03-scenario-format.md](03-scenario-format.md) の 9 節。**忘れやすいのは `functions/_lib/scenarios.ts` への import の追加**（テストが検出する）。

### 3.2 既存のシナリオの配点・分岐を変える

1. YAML を直す。
2. `scenario.yaml` の `version` を上げる。上げると次のことが起きる。
   - 途中まで遊んでいた人の「続きから」は使えなくなり、「はじめから」になる（旧版の進行は引き継がない設計）。
   - 古い版のまま送られたランキング登録は 409 で拒否される。
   - **すでにランキングに登録された点数は、旧配点のまま残る。** 配点を大きく変えるなら、そのシナリオのランキングを消すかどうかを人が判断する（README に「シナリオを入れ替えたときに、まとめて削除することがある」と書いてある）。
3. `YTCDB_AUDIO=optional npm run validate` で、全ランクに到達できること（C11）と、致命的な失点で S に届かないこと（C12）を確認する。
4. そのシナリオのテスト（`tests/unit/noNN-*` など）を直す。

文章だけの修正（誤字、言い回し）で、id・点数・分岐・時刻を変えないなら、版を上げなくてよい。

### 3.3 エンジンを変える

1. `src/engine/types.ts` の型と、冒頭の「決め事」のコメントを直す。
2. 実装を直す。
3. `tests/unit/golden/golden.test.ts` が通ることを確認する。期待値を変えるのは、仕様を意図して変えるときだけ。
4. 採点が変わるなら、**全シナリオの `version` を上げる**（サーバー再生の点数が変わるため）。3.2 と同じ影響が全シナリオに出る。
5. `PlayState` に項目を足したら、`src/storage/index.ts` の `isPlayState` を直す。古い保存を読めるよう、新しい項目は省略可にする。
6. `YTCDB_AUDIO=optional npm run validate`（経路検査）と `npm test` を通す。

### 3.4 画面・文言を変える

1. 文言は `locales/ja/ui/*.yaml` と `locales/en/ui/*.yaml` の両方に足す。
2. `YTCDB_AUDIO=optional npm run build:data` をやり直す（文言は生成された JSON から読む）。
3. `npm run check`（型検査）と `npm test` を通す。画面の動きを変えたら `npm run test:e2e` も通す。
4. E2E は `data-screen` 属性と画面の構造に依存している。属性や主要なボタンの構造を変えたら `tests/e2e/helpers.ts` を直す。
5. `.svelte` のソースの文字列を確認している単体テスト（`*/source.test.ts`）がある。リファクタリングで落ちたら、テストの意図（何を保証したかったか）を読んでから直す。

### 3.5 ランキング API を変える

1. スキーマを変えるなら、`migrations/` に新しい番号のファイルを足す（既存のファイルは書き換えない）。
2. `functions/_lib/db.ts` に SQL を集めてある。テストは同じ SQL を解釈する簡易モック（`tests/unit/rank-api/mock-d1.ts`）を使うので、**新しい形の SQL を書いたらモックも直す**。
3. リクエストの形を変えたら、`functions/_lib/submission.ts`（サーバーの検査）と `src/app/ranking/submission.ts`（ブラウザの組み立て）を合わせる。
4. 無料枠への影響（1 リクエストあたりの読み書きの行数）を確認する。
5. README の「ランキング」の節は利用者への説明である。保存する内容・期間・制限を変えたら、README も直す。
6. 本番への適用とデプロイは、人の承認を得てから行う。

### 3.6 検査項目を足す

1. `tools/validate/checks.ts` に `checkCNN` を書き、`CHECKS` 配列に足す。
2. 既存の 16 シナリオで何件出るかを先に見る。大量に出るなら、まず警告（`severity: 'warning'`）で入れる。
3. `tests/unit/validate*/` にテストを足す。
4. [03-scenario-format.md](03-scenario-format.md) の検査項目の表に足す。

## 4. 落とし穴

実際に起きた不具合と、起きやすい間違い。

| 落とし穴 | 内容 |
| --- | --- |
| `src/data/*.json` が無い・古い | 画面もテストも `functions/` も、生成された JSON を読む。YAML を変えたら `npm run build:data` |
| 音声ファイルが無くて `validate`・`build:data` が失敗 | `YTCDB_AUDIO=optional` を付ける（C22 の免除。公開リポジトリに音声は入っていない） |
| `$state` のプロキシをエンジンに渡す | `structuredClone` が失敗する。`$state.snapshot()` を通す |
| i18n の初期化の順番 | `main.ts` で mount より前に初期化する。順番を崩すと全文言が「未翻訳」になる |
| YAML の引用符 | 文章に `:` や `#`、先頭の `-` などがあると、意図しない解釈になる。迷ったら引用符で囲む。`version: '1.0.0'` も文字列にする |
| `references.yaml` の重複 | `merge=union` のため、マージで同じ id が二重に入ることがある（C01 で検出） |
| 選択肢の `delayed` と文案の `delayed` の形の違い | 選択肢は配列、文案の `options` は 1 件のオブジェクト |
| 条件 `when: { flags: { x: false } }` | 「x が立っていない」を意味する。未設定の旗は `false` 扱い |
| trigger が `{ at: after }` で `choice` の無い声 | どの選択の後にも毎回出る |
| シナリオを足したのにランキング登録が 404 | `functions/_lib/scenarios.ts` に import を足していない |
| ランキングのエラーが全部 `network` になる | ブラウザ側が 2xx 以外の応答を一律に `null` として扱うため（[05-ranking-api.md](05-ranking-api.md) 8 節） |
| `wrangler` の D1 操作が 7403・7404 で失敗する | 別のアカウントでログインしている。D1 は takulog のアカウントにある（[05-ranking-api.md](05-ranking-api.md) 10 節）。ふだんのブラウザが別アカウントでログイン済みだと `wrangler login` がそちらに紐づくので、`wrangler login --browser=false` で出た URL をシークレットウィンドウで開く |
| `ALLOW_NO_TURNSTILE` を `wrangler.toml` に書く | 本番でボット対策が無効になる。`.dev.vars` にだけ書く |
| `wrangler.toml` の `REQUIRE_TURNSTILE` を `false` にしても変わらない | コードが参照していない |
| `pressEnabled: false` のロール | エンディング前処理が画面側で走らない可能性がある（[02-engine.md](02-engine.md) 9 節） |
| 設定画面の「データを消す」でランキングの削除用の鍵は消えない | `clearAll()` の対象外。仕様として意図したものかは記録が無い |
| 英語表示でシナリオ本文が「Untranslated」 | 本文の英語は未作成。不具合ではない |
| エージェントが作業用フォルダの外に書き込む | `tools/dev/run-agent.sh` を使った並行開発で一度起きた。マージ前に `main` で `git status` を確認する |

## 5. 現在の状態（2026-11-29 時点）

- 収録: 16 シナリオ × 4 ロール。画面 S01〜S13。日本語・英語の画面文言。
- 実装済みの追加機能: シェア（#6）、ランキング（#7）、新聞見出し（#8）、称号（#9）、本番モード（#10）、新シナリオ 6 本（#14〜#19）、ミュートボタン、再読み込みでの復元、場面の挿絵。
- 公開: GitHub Pages 版（ランキング無し）、Cloudflare 版（`yattemite.pages.dev`、ランキング有り）。
- 最新のコミットは仕様書（`docs/`）の追加。作業ツリーの状態は人によって違うので `git status` で確認する。

## 6. 残っている作業

### 6.1 未実装の機能（GitHub の Issue）

| Issue | 内容 | 設計のメモ（Issue の本文より） |
| --- | --- | --- |
| #11 | 情報収集の駆け引き | 判断の前に「調べる」を選べる。調べると時計が進み、追加の事実（メモに残せる）が手に入る。`types.ts` に調査の項目（所要時間・得られる事実・条件）を足し、検査ツールに整合性の検査を足す。まず 1 シナリオから |
| #12 | ロールをまたぐ真相 | 同じシナリオを複数のロールで遊ぶと、隠れた事実がつながって「真相」の画面が開く。ロールごとの「手がかり」を端末内に保存し、4 ロールでそろうと読める。まず 1 シナリオから |
| #13 | 今日の事件 | 毎日同じ条件の短い 1 場面（判断 3〜5 回）に全員が挑み、その日のランキングを出す。場面はシナリオから抜き出した短編データ（日付で決まる）。ランキング無しの版でも遊べる |

#11 はエンジン・契約・検査ツール・サーバー再生（`functions/_lib/replay.ts` と送信データの形）のすべてに影響する。#13 は検査 C02（判断 15 個以上）・C03（細目 80 個以上）の対象外にする仕組みと、ランキングの区分（現在はシナリオ・ロール・モード）の拡張が要る。

### 6.2 Issue の整理

実装済みの Issue #6〜#10 と #14〜#19 は 2026-11-29 に閉じた。open なのは未実装の #11〜#13 だけである。

### 6.3 人の判断・作業が要るもの

| 項目 | 内容 |
| --- | --- |
| 根拠データの原典確認 | `references/references.yaml` の条文番号・版・日付を、人が原典で確認する（全 37 件。`checkedAt` は作成日のままである） |
| 内容の最終通読 | No.1〜No.10 は AI によるレビュー（`docs/reviews/`）と修正を実施済み。人による最終の通読は未実施。**No.11〜No.16 はレビューの記録が無い** |
| プレイテスト | 配点の手触り、所要時間の確認（[../plan/test-plan-ja.md](../plan/test-plan-ja.md) 9 章） |
| 音声素材の規約の再確認 | 2027-11-08 までに全 28 件（[06-build-test-deploy.md](06-build-test-deploy.md) 5 節） |
| 英語の本文 | 未作成。作る場合は各シナリオの `languages` に `en` を足し、すべての Localized の `en` を埋める（C14 が欠けを検出する） |
| クリックジャッキング対策 | GitHub Pages ではレスポンスヘッダを付けられない。Cloudflare 版は `_headers` ファイルで対応できるが未対応 |
| ランキングの運用 | 不適切なニックネームの削除、削除用の鍵を持たない記録の削除依頼への対応は、D1 を直接操作する手作業である（管理画面は無い） |

### 6.4 掃除の候補（急がない）

| 対象 | 内容 |
| --- | --- |
| `scenarios/no03-yamabiko/_*.mjs` | 一時スクリプト 4 本。どこからも参照されていない |
| `src/engine/index.ts` の `@ts-ignore` | 並行開発の名残り。実装はそろっているので外せる |
| `answerPress` の第 4 引数 | 未使用 |
| `REQUIRE_TURNSTILE` | `wrangler.toml` と型定義にあるが未使用 |
| `Scenario.illustrations`、`DecisionPoint.popular` | 型と検査はあるが、どのシナリオも使っていない（`popular` は画面にも出ない） |
| `STORAGE_KEYS.ranking` のコメント | `types.ts` では `consent` を含む形と書いてあるが、実際は `nickname`・`optOut`・`clientId`・`lastSubmittedAt` |
| `agent/*` ブランチと `.worktrees/` | 並行開発で作ったローカルのブランチと作業用フォルダが多数残っている |
| `tools/build-data/build.ts` の冒頭コメント | 「C01〜C22」とあるが、実際は C11〜C13 を除く C01〜C26 |

## 7. 開発の進め方の記録

このリポジトリは、複数の AI エージェントを並行して走らせる方法で作られた（詳細は [../archive/development-log.md](../archive/development-log.md)）。

- `src/engine/types.ts` を先に「共有契約」として固定し、エンジン・画面・検査ツール・シナリオを別々のエージェントが同時に書いた。
- 各エージェントは `tools/dev/run-agent.sh <名前> <指示書>` で、git worktree（`.worktrees/<名前>`）とブランチ `agent/<名前>` の中で動く。指示書は `.worktrees/_prompts/`（git 管理外）に置く。
- 終わったら `main` に `--no-ff` でマージし、`YTCDB_AUDIO=optional npm run validate && YTCDB_AUDIO=optional npm run build:data && npx vitest run && npx svelte-check && npx vite build` で確認する。

この方法を続ける必要はない。1 人（1 エージェント）で順に進めてもよい。その場合も、[06-build-test-deploy.md](06-build-test-deploy.md) 2 節の確認コマンドは変更のたびに通すこと。

## 8. コミットと公開の決まり

- コミットメッセージは日本語で、何を変えたかを 1 行で書く。Issue に対応する変更は末尾に `(#番号)` を付ける（既存の履歴に合わせる）。
- `main` への push で CI（E2E を含む）が走る。
- GitHub Pages への配信は手動起動、Cloudflare へのデプロイは手元からの手作業。どちらも人の承認を得てから行う。
- `.env`、`.dev.vars`、音声ファイル、`src/data/*.json`、`dist/` はコミットしない。
