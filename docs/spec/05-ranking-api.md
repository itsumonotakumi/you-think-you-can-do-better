# 05. ランキング API 仕様

対象: `functions/`（Cloudflare Pages Functions）、`migrations/`（D1 のスキーマ）、`wrangler.toml`、`src/app/ranking/`（ブラウザ側）。

ランキングは **Cloudflare 版だけ** で動く。GitHub Pages 版はビルド時に `VITE_API_BASE` を渡さないので、ランキング関連の画面と通信を一切出さない。

## 1. 全体像

```
ブラウザ（src/app/ranking）
  │  POST /api/plays      選択の記録を送る（点数は送らない）
  │  DELETE /api/plays    この端末の記録を消す
  │  GET /api/ranking     上位 50 件
  │  GET /api/stats       判断ごとの選択率
  ▼
Cloudflare Pages Functions（functions/api/*.ts）
  ├─ Turnstile siteverify（ボット対策）
  ├─ エンジンで選択を再生して点数を計算（functions/_lib/replay.ts → src/engine）
  ├─ D1（SQLite）: plays / rate_limits / daily_writes / ip_registrations
  └─ Cache API: 読み取りを 60 秒キャッシュ
```

基本方針:

- **点数はクライアントから受け取らない。** サーバーが同じエンジンで選択の並びを再生し、点数とランクを決める。
- **登録は初回だけ。** 同じ端末 ID・シナリオ・ロール・モードの 2 件目以降は登録せず、保存済みの記録の順位だけを返す。
- **有料機能を使わない。** D1・Cache API・Turnstile の無料範囲に収める。優先順位は「開発コスト（無料枠）＞ セキュリティ ＞ 品質 ＞ 開発速度」（[07-development-guide.md](07-development-guide.md) 2 節）。
- **生の IP アドレスを保存しない。** 秘密鍵で HMAC-SHA256 にした値だけを、最長 48 時間持つ。

## 2. エンドポイント

すべての応答は JSON。失敗時は `{ "ok": false, "error": "<コード>" }`。すべてのエンドポイントは `Origin` ヘッダがあるとき、リクエスト URL と同じオリジンでなければ 403 `cross_origin` を返す（`Origin` が無いリクエストは通す）。

### 2.1 `POST /api/plays` — 記録の登録

リクエスト本文（上限 64 KiB）:

| フィールド | 型・制約 |
| --- | --- |
| `scenarioId` | 文字列。`^[A-Za-z0-9_-]{1,80}$` |
| `scenarioVersion` | 文字列。32 文字以内。サーバーのシナリオの版と一致すること |
| `role` | `executive` / `officer` / `lead` / `analyst` |
| `mode` | `normal` / `hard` |
| `choices` | `{ pointId, choiceId }` の配列。選んだ順。最大 200 件 |
| `drafts` | `{ draftKey, slotId, optionId }` の配列。最大 100 件。自動で決まる枠（`auto`）は送らない |
| `press` | `{ questionId, answerId }` の配列。`answerId` は `null`（時間切れ）可。最大 50 件 |
| `nickname` | 文字列。正規化後 1〜16 文字（3 節） |
| `clientId` | 端末ごとの乱数 ID。`^[A-Za-z0-9_-]{8,64}$` |
| `turnstileToken` | 文字列。4096 文字以内 |
| `deleteKey` | 任意。`^[A-Za-z0-9_-]{32,64}$`。サーバーは SHA-256 のハッシュだけを保存する |

処理順と失敗時の応答:

| 順 | 処理 | 失敗時 |
| --- | --- | --- |
| 1 | メソッド確認 | 405 `method_not_allowed` |
| 2 | 同一オリジン確認 | 403 `cross_origin` |
| 3 | `IP_HASH_SECRET` の有無 | 503 `ip_hash_not_configured` |
| 4 | 本文の読み取り | 413 `body_too_large` / 400 `body_unreadable` / 400 `invalid_json` |
| 5 | 形の検査（`parseSubmission`） | 400 `invalid_body` / `invalid_scenario` / `invalid_scenario_version` / `invalid_role` / `invalid_mode` / `nickname_required` / `invalid_client_id` / `invalid_turnstile_token` / `invalid_delete_key` / `invalid_choices` / `invalid_drafts` / `invalid_press` |
| 6 | ニックネームの検査 | 400 `nickname_required` / `nickname_too_long` / `nickname_invalid` / `nickname_url` / `nickname_denied` |
| 7 | Turnstile の検証 | 503 `turnstile_not_configured` / 403 `turnstile_missing` / `turnstile_failed` / `turnstile_host_mismatch` / `turnstile_action_mismatch` |
| 8 | シナリオの確認 | 404 `unknown_scenario` / 409 `scenario_version_mismatch` |
| 9 | エンジンで再生 | 422 `{ ok: false, error: "invalid_play", reason: "<理由>" }`（4 節） |
| 10 | レート制限（IP ハッシュ単位、1 分 10 回） | 429 `rate_limited` |
| 11 | 登録済みか確認 | 登録済みなら 200 で保存済みの記録を返す（`registered: false`） |
| 12 | 同じ IP ハッシュの 1 日の登録件数（既定 20 件） | 429 `too_many_registrations` |
| 13 | 日次上限の範囲で登録（既定 20,000 件） | 503 `write_limit_reached` |
| 14 | 日次カウンタを +1、古い行を確率的に掃除 | 掃除の失敗は応答に影響しない |

レート制限は、**検証を通った送信だけ** を数える（無効な投稿や Turnstile の失敗で書き込みを増やさないため）。

成功時の応答（200）:

```json
{ "ok": true, "score": 1320, "rank": "S", "position": 3, "total": 128, "percentile": 3, "registered": true }
```

- `position`: 自分より上の件数 + 1。同点は先に登録した方が上。
- `percentile`: `ceil(position / total × 100)`（上限 100）。「上位 ◯%」。
- `registered`: 今回登録したなら `true`。登録済みで順位だけ返したなら `false`（このとき `score` と `rank` は保存済みの値）。

### 2.2 `DELETE /api/plays` — 記録の削除

本文は `{ "clientId": "...", "deleteKey": "..." }`。`client_id` と `delete_key_hash`（鍵の SHA-256）が両方一致する行をすべて消す（その端末が登録した全シナリオ・全ロール・全モード）。

| 失敗 | 応答 |
| --- | --- |
| 形が不正 | 400 `invalid_delete_request` |
| レート制限 | 429 `rate_limited` |
| `IP_HASH_SECRET` 未設定 | 503 `ip_hash_not_configured` |

成功時: `{ "ok": true, "deleted": <消した件数> }`。一致する行が無くても `ok: true`、`deleted: 0`。Turnstile は要求しない。

### 2.3 `GET /api/ranking` — 上位一覧

| クエリ | 値 |
| --- | --- |
| `scenario` | シナリオ ID（必須）。不明なら 404 `unknown_scenario` |
| `role` | 必須。不正なら 400 `invalid_role` |
| `mode` | 省略時 `normal`。不正なら 400 `invalid_mode` |
| `period` | `week`（直近 7 日）/ `all`。省略時 `all`。不正なら 400 `invalid_period` |
| `clientId` | 任意。渡すと `self`（自分の順位）を返す |

応答:

```json
{
  "scenarioId": "no01-nebula", "role": "executive", "mode": "normal", "period": "all",
  "entries": [{ "position": 1, "nickname": "…", "score": 1500, "rank": "S", "at": "2026-11-14T03:00:00.000Z" }],
  "total": 128,
  "self": null
}
```

- `entries` は上位 50 件。並びは `score DESC, created_at ASC`。
- `self` は `{ position, total, percentile }`。順位は期間にかかわらず **全期間** で出す。
- 上位一覧は共有キャッシュに 60 秒載せる。`self` を含む応答は `cache-control: no-store`。
- 現在のブラウザ側（`fetchRanking`）は `clientId` を送っていない。自分の順位は `POST /api/plays` の応答を使う。

### 2.4 `GET /api/stats` — 判断ごとの選択率

クエリは `scenario`、`role`、`mode`（`/api/ranking` と同じ検査）。

```json
{ "scenarioId": "no01-nebula", "role": "executive", "points": { "p-ex-01": { "p-ex-01-a": 62, "p-ex-01-b": 38 } }, "total": 128 }
```

- その区分（シナリオ・ロール・モード）の **新しい 1000 件** の `choices_json` を集計する。
- 判断ごとに、回答の合計が **20 件未満なら返さない**（少数の回答から個人を推測されないため）。
- 値は百分率（四捨五入）。60 秒キャッシュ。
- 画面では振り返り（S09）でだけ表示する。本編で出すと正誤のヒントになるため。

## 3. ニックネームの検査（`functions/_lib/nickname.ts`）

1. NFKC で正規化し、前後の空白を除き、連続する空白を 1 つにする。
2. 空なら `nickname_required`。
3. 16 文字（コードポイント数）を超えたら `nickname_too_long`。
4. 制御文字・書式文字（改行、ゼロ幅文字など）を含む、または文字・数字・記号（絵文字など）を 1 つも含まないなら `nickname_invalid`。
5. URL らしい文字列（`http://`、`www.`、`example.com` の形）は `nickname_url`。
6. 拒否語リスト（日本語と英語の小さなリスト）に部分一致したら `nickname_denied`。

拒否語のすり抜けは完全には防げない前提の、最低限の検査である。

## 4. 再生による検証（`functions/_lib/replay.ts`）

送られた選択を、プレイ回数 1（回数係数 1.2）としてエンジンで最初から再生する。次のいずれかで 422 `invalid_play` を返し、`reason` に理由を入れる。

| `reason` | 意味 |
| --- | --- |
| `unknown_role_script` | そのロールの台本が無い |
| `choices_out_of_order` | 次に来るはずの判断と、送られた `pointId` が合わない（または選択が足りない） |
| `unknown_point` / `unknown_choice` | 存在しない判断・選択肢 |
| `draft_state` / `unknown_draft` / `draft_missing` | 文案の状態が不正・文案が無い・文案の選択が送られていない |
| `unknown_slot` / `auto_slot_selected` / `unknown_option` / `duplicate_slot` | 文案の枠・選択肢が不正 |
| `press_out_of_order` / `press_answer_unavailable` | 記者会見の質問の順序が合わない・選べないはずの回答 |
| `extra_choices` / `extra_drafts` / `extra_press` | 余分な選択が付いている |
| `too_many_steps` / `unexpected_step` / `replay_failed` | 再生が 500 手で終わらない・想定外・エンジンが例外を投げた |

このほか `replaySubmission` は `scenario_version_mismatch` も返しうるが、`plays.ts` がその前に版を照合して 409 を返すため、HTTP の応答としては現れない。

シナリオのデータは `functions/_lib/scenarios.ts` が `src/data/scenarios/*.json` を静的に import する。**シナリオを追加したら、このファイルに import を 1 行足す必要がある**（Pages Functions は esbuild で束ねるので `import.meta.glob` を使えない。足し忘れは `tests/unit/fix-rank-api/scenarios.test.ts` が検出する）。

## 5. Turnstile（`functions/_lib/turnstile.ts`）

- `https://challenges.cloudflare.com/turnstile/v0/siteverify` に `secret`・`response`（トークン）・`remoteip` を送る。
- `success` が真でも、次を満たさなければ拒否する。
  - 応答の `hostname` が許可リスト（`ALLOWED_HOSTS`）に入っている。先頭が `.` の項目はサブドメイン一致。
  - 応答の `action` が `submit-play` である（別用途のトークンの転用を防ぐ）。
- `TURNSTILE_SECRET` が未設定のとき、`ALLOW_NO_TURNSTILE=true` なら検証を省略して通す。そうでなければ 503 `turnstile_not_configured`。

ブラウザ側（`src/app/ranking/turnstile.ts`）は `api.js?render=explicit` を読み込み、action `submit-play` でウィジェットを描画する。`index.html` の CSP で `script-src` と `frame-src` に `https://challenges.cloudflare.com` を許可している。

## 6. データベース（D1、`migrations/`）

データベース名は `yattemite-ranking`、バインディング名は `DB`。

### `plays` — 登録した記録

| 列 | 型 | 内容 |
| --- | --- | --- |
| `id` | INTEGER PRIMARY KEY AUTOINCREMENT | |
| `client_id` | TEXT NOT NULL | 端末ごとの乱数 ID |
| `scenario_id` / `role` / `mode` | TEXT NOT NULL | 区分 |
| `nickname` | TEXT NOT NULL | 正規化済み |
| `score` | INTEGER NOT NULL | サーバーが再生して計算した公式スコア |
| `rank` | TEXT NOT NULL | S / A / B / C / D |
| `choices_json` | TEXT NOT NULL | `choices` の JSON（選択率の集計に使う） |
| `delete_key_hash` | TEXT NOT NULL DEFAULT '' | 削除用の鍵の SHA-256（16 進）。空の行は画面から削除できない |
| `created_at` | INTEGER NOT NULL | 登録時刻（ミリ秒） |

索引: `plays_first`（UNIQUE: `client_id, scenario_id, role, mode`。初回だけ登録する仕組みの本体）、`plays_ranking`（`scenario_id, role, mode, score DESC, created_at ASC`）、`plays_recent`（`scenario_id, role, mode, created_at DESC`）。

### 補助の表

| 表 | 列 | 用途 |
| --- | --- | --- |
| `rate_limits` | `ip_hash, window_start`（主キー）, `count` | 1 分単位のレート制限。`window_start` は「エポックからの分」 |
| `daily_writes` | `day`（主キー）, `count` | 1 日の登録件数。`day` は「エポックからの日数」（UTC） |
| `ip_registrations` | `ip_hash, day`（主キー）, `count` | 同じ IP ハッシュの 1 日の登録件数 |

### マイグレーション

| ファイル | 内容 |
| --- | --- |
| `0001_init.sql` | `plays`、`rate_limits` と索引 |
| `0002_ranking_hardening.sql` | `plays_recent`、`daily_writes`、`ip_registrations` を追加。未使用の `plays_created` を削除 |
| `0003_play_delete.sql` | `plays.delete_key_hash` を追加 |

適用: `npx wrangler d1 migrations apply yattemite-ranking --local`（開発）/ `--remote`（本番）。スキーマを変えるときは **新しい番号のファイルを足す**（既存ファイルは書き換えない）。

### 同時実行への備え

- レート制限と IP ごとの登録件数は、判定と加算を 1 つの SQL 文（`INSERT ... ON CONFLICT DO UPDATE ... WHERE count < ? RETURNING count`）で行う。行が返らなければ上限超過。
- 登録は、日次上限の判定と挿入を 1 つの SQL 文（`INSERT ... SELECT ... WHERE (日次件数) < ? ON CONFLICT DO NOTHING`）で行う。同時投稿で重複した場合は保存済みの記録を返す。
- 日次上限は同時実行で数件だけ超えうる（安全装置としての余裕を見た設定）。
- 古い行の掃除は、時刻（分）が 50 の倍数のときだけ行う（乱数を使わない。約 2%）。`rate_limits` は 48 時間より古い行、`ip_registrations` は 2 日より古い行を消す。

## 7. 設定

### 7.1 サーバー側の環境変数（`wrangler.toml` の `[vars]`）

| 名前 | 既定 | 用途 |
| --- | --- | --- |
| `REQUIRE_TURNSTILE` | `true` | `wrangler.toml` に定義があるが、**現在のコードは参照していない**（型定義だけ）。Turnstile の要否は `TURNSTILE_SECRET` と `ALLOW_NO_TURNSTILE` で決まる |
| `ALLOWED_HOSTS` | `.yattemite.pages.dev,localhost` | siteverify が返す hostname の許可リスト。**本番ドメインを変えたら必ず更新する** |
| `DAILY_WRITE_LIMIT` | `20000` | 1 日の登録件数上限。1 登録で 4〜5 行を書くので、D1 無料枠（書き込み 10 万行/日）に収まる値 |
| `MAX_REGISTRATIONS_PER_IP` | `20` | 同じ IP ハッシュが 1 日に登録できる件数 |

### 7.2 秘密鍵（`npx wrangler pages secret put <名前> --project-name yattemite`）

| 名前 | 用途 | 未設定のとき |
| --- | --- | --- |
| `TURNSTILE_SECRET` | Turnstile の siteverify | 書き込みは 503 `turnstile_not_configured` |
| `IP_HASH_SECRET` | IP の HMAC-SHA256 の鍵。変えるとレート制限の履歴がリセットされる | 書き込みと削除は 503 `ip_hash_not_configured` |

`ALLOW_NO_TURNSTILE="true"` は **ローカル開発専用**。`.dev.vars` にだけ書き、`wrangler.toml` には書かない（書くと本番で検証を省略してしまう）。

### 7.3 ブラウザ側のビルド時変数

| 名前 | 用途 |
| --- | --- |
| `VITE_API_BASE` | API のベース URL。空ならランキング無効。同じオリジンに送るなら `/` |
| `VITE_TURNSTILE_SITEKEY` | Turnstile のサイトキー（公開値） |

開発時（`import.meta.env.DEV`）だけ、`globalThis.__YTCDB_API_BASE__` で API のベース URL を差し替えられる（E2E 用。本番ビルドでは読まない）。

## 8. ブラウザ側（`src/app/ranking/`）

| ファイル | 役割 |
| --- | --- |
| `config.ts` | `isRankingEnabled()`（`VITE_API_BASE` が空でないか）、`apiBase()`、`turnstileSiteKey()`、`apiUrl()` |
| `profile.ts` | `RankingProfile`（`nickname` / `optOut` / `clientId` / `lastSubmittedAt`）の保存。キーは `ytcdb:v1:ranking`。端末 ID は `crypto.randomUUID()` で作る |
| `delete-key.ts` | 削除用の鍵（32 バイトの乱数、16 進 64 文字）。キーは `ytcdb:v1:ranking:delete-key` |
| `submission.ts` | `PlayState` から送信データを組み立てる。送れる条件は `finished` かつ `playCount === 1` かつシナリオの版が一致 |
| `api.ts` | `submitPlay` / `deletePlays` / `fetchRanking` / `fetchChoiceStats`。タイムアウト 10 秒。応答の形を確認してから使う |
| `turnstile.ts` | Turnstile のスクリプト読み込みとウィジェット描画 |
| `stats.ts` | 選択率の取り出し（`choicePercent`） |
| `i18n.ts` | ランキング画面の文言キー |

注意点:

- `api.ts` の `requestJson` は、**HTTP の状態が 2xx 以外だと `null` を返す**。そのため 4xx・5xx のエラーコードは画面まで届かず、`submitPlay` は `{ ok: false, error: 'network' }` を返す。エラーの種類を画面で出し分けたい場合は、ここを変える必要がある。
- 文案の選択は `PlayState` に直接残っていないので、`itemsEarned` と「到達した文案のキー」から復元している（`collectDraftChoices`）。
- 保存に失敗する環境（プライベートブラウズなど）ではメモリ上で動く。

画面の流れ（ニックネーム入力、自動登録、削除）は [04-frontend.md](04-frontend.md) を参照。

## 9. 既知の限界（設計上の割り切り）

| 限界 | 内容 |
| --- | --- |
| 端末 ID の付け替え | `clientId` は端末が作る値。作り直せば別人として登録できる。初回限定は目安で、IP あたり 1 日 20 件の上限で悪用を減らす |
| 時間の検証 | 各判断の所要時間は送っていない。本番モード（hard）で制限時間を守ったかは保証できない |
| 削除できない記録 | `delete_key_hash` が空の記録（削除機能より前の登録）と、端末の保存データを消した後の記録は、画面から削除できない。README で Issue による依頼を案内している |
| 反映の遅れ | 読み取りは 60 秒キャッシュ。README では「最大 5 分ほど」と案内している |
| 日次上限の超過 | 同時実行で数件だけ上限を超えうる |
| プレビュー URL | `ALLOWED_HOSTS` の `.yattemite.pages.dev` はサブドメイン一致なので、プレビュー URL でも動く |

## 10. 本番環境の現状（2026-11-14 時点の記録）

- Cloudflare Pages のプロジェクト名: `yattemite`。公開 URL: `https://yattemite.pages.dev`
- D1 `yattemite-ranking`（APAC）作成済み。`database_id` は `wrangler.toml` に設定済み
- `0001`〜`0003` は本番に適用済み（2026-11-29 に本番の `d1_migrations` テーブルで確認。`0001`・`0002` は 2026-11-14 01:06:58、`0003` は 2026-11-14 14:28:15 に適用）
- D1 は **Takumin@takulog.info のアカウント（`4e2215db3bdd1bfd1813527f75792e34`）** にある。別のアカウントで `wrangler` にログインしていると 7403・7404 で止まる。**`wrangler.toml` に `account_id` は書けない**（Pages の設定ファイルが対応しておらず、`wrangler pages deploy` が止まる。2026-12-06 に確認）。アカウントを固定したいときは環境変数 `CLOUDFLARE_ACCOUNT_ID` で渡す
- `TURNSTILE_SECRET`・`IP_HASH_SECRET` 設定済み。Turnstile のサイトキー作成済み

デプロイ手順は [06-build-test-deploy.md](06-build-test-deploy.md) を参照。
