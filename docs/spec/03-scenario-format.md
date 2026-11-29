# 03. シナリオデータと検査

対象: `scenarios/`、`references/references.yaml`、`locales/`、`audio/audio-manifest.yaml`、`tools/validate/`、`tools/build-data/`。

シナリオは YAML で書く。エンジンのコードに手を入れずに、シナリオの追加・差し替えができる。型の正本は `src/engine/types.ts`（`Scenario`・`RoleScript` など）。YAML と、ビルドで作る JSON は同じ形である。

## 1. ファイルの分担

```
scenarios/<id>/
  scenario.yaml        シナリオ共通（会社、開始時刻、記者会見、エンディング、売上モデルなど）
  roles/
    executive.yaml     経営者の台本
    officer.yaml       役員・グループ会社社長の台本
    lead.yaml          セキュリティ部門長の台本
    analyst.yaml       セキュリティ担当者の台本
```

- ビルド時に `scenario.yaml` と `roles/*.yaml` を結合して 1 つの `Scenario` にする。
- `scenario.yaml` に `roles` キーを書くとエラー。ロールは必ず `roles/` に分ける（並行して書けるようにするため）。
- `roles/` のファイル名（拡張子を除く）がロール ID になる。4 種類以外の名前はエラー。
- **`_` で始まるフォルダとファイルは読み飛ばす**（`scenarios/_draft/` や `roles/_memo.yaml` は検査にもビルドにも入らない）。
- フォルダ名と `id` は一致させる。id の形式は `^no[0-9]{2}-[a-z0-9-]+$` または `^[a-z0-9-]+$`（ビルド時に確認）。

> `scenarios/no03-yamabiko/` にある `_apply.mjs`・`_check.mjs`・`_data-*.mjs` は、過去の一括修正に使った一時スクリプトである。検査・ビルド・テストのどこからも参照されていない。

## 2. `scenario.yaml` の項目

| キー | 必須 | 型・制約 |
| --- | --- | --- |
| `id` | ○ | フォルダ名と同じ文字列 |
| `version` | ○ | 文字列（例 `'1.0.0'`）。進行や採点に影響する変更をしたら上げる |
| `status` | ○ | `latest` / `standard` / `retired`。`retired` はシナリオ選択の一覧に出ない |
| `published` | ○ | 文字列（日付） |
| `sourcePeriod` | ○ | Localized。元事件の時期。**年を特定しない書き方にする**（権利面の配慮） |
| `difficulty` | ○ | 1〜5 の整数 |
| `languages` | ○ | 本文がそろっている言語。現在は全シナリオ `[ja]` |
| `referencesVersion`、`legalPack` | ○ | 文字列（例 `'2026-11-08'`、`jp`） |
| `title`、`tagline` | ○ | Localized |
| `company` | ○ | `name`・`industry`・`size`（Localized）と `people[]`（`id`・`name`・`title`） |
| `start` | ○ | 開始時刻 `{ day, minutes }` |
| `initialGauges` | ○ | `damage`・`flame`・`trust`・`stamina`。各 0〜100 |
| `audio` | ○ | `bgmDefault`（BGM の id）。`bgmByPhase` は任意（フェーズごとの BGM） |
| `endings` | ○ | `S`・`A`・`B`・`C`・`D` それぞれに `text`（Localized）と `bgm` |
| `salesModel` | ○ | `base`・`trustWeight`・`fatalPenalty`・`min`・`max`（数値、`min <= max`） |
| `press` | 任意 | 記者会見（下記 2.1） |
| `headlines` | 任意 | 翌朝の新聞見出し。ランクごとの Localized。無ければ共通の雛形を使う |
| `illustrations` | 任意 | `id`・`file`・`alt`・`credit` の配列。判断ポイントの `illustration` から id で指すと、本編画面に図として出る。**現在どのシナリオも使っていない**（収録済みの挿絵はすべてファイル名の規約で探す別の仕組み。[04-frontend.md](04-frontend.md) 8 節） |

共通の型:

- **Localized**: `{ ja: '…', en: '…' }`。`languages` に含まれる言語は空にできない。含まれない言語は空文字でよい（現在の本文はすべて `en: ''`）。
- **時刻**: `{ day: 0 以上の整数, minutes: 0〜1439 の整数で 15 の倍数 }`。
- **文章に HTML と実体参照（`<b>`、`&amp;` など）を書いてはいけない**（検査 C17）。

### 2.1 記者会見（`press`）

```yaml
press:
  questions:
    - id: q-cause
      seconds: 30            # 任意。20〜45
      timeoutPoints: -30     # 時間切れの点数。省略時 -30
      text: { ja: '…', en: '' }
      answers:
        - { id: a-1, text: {…}, points: -30 }
        - { id: a-2, text: {…}, points: 80, requiresNote: note-cause }       # このメモを持つときだけ選べる
        - { id: a-3, text: {…}, points: 80, when: { flags: { paid: true } } } # 旗の条件を満たすときだけ選べる
  extraQuestions:
    - when: { flags: { silenced: true } }   # 条件を満たしたときだけ追加される質問
      question: { id: q-extra, … }
```

- 各質問に、**条件なしで選べる回答（`when` も `requiresNote` も無い）が 1 つ以上** 必要。
- 事実と違う回答に高い点を付けない。事実に依存する回答は `when` で出し分ける（過去のレビューで「身代金を払ったのに『支払っていません』と答えると高得点」という抜け穴が見つかり、`when` を追加した経緯がある）。

## 3. `roles/<role>.yaml` の項目

| キー | 必須 | 内容 |
| --- | --- | --- |
| `estimateMinutes` | ○ | 目安のプレイ時間（分） |
| `intro` | ○ | 導入の文章（Localized） |
| `pressEnabled` | ○ | 最後に記者会見をするか。現在は全ロール `true`（`false` にする場合は [02-engine.md](02-engine.md) 9 節の注意を参照） |
| `cowardVoices` | ○ | `'2'`・`'3'`・`'4'` に声の id。臆病な選択を連続したときに出す声 |
| `points` | ○ | 判断ポイントの配列。**配列の順番が進行の順番** |
| `voices` | ○ | 世間の声の配列 |
| `drafts` | 任意 | 文案作成。キーは選択肢の `detail` から指す |
| `events` | 任意 | 時刻で起きる出来事 |
| `deadlines` | 任意 | 法定期限 |

### 3.1 判断ポイント（`points[]`）

| キー | 必須 | 内容 |
| --- | --- | --- |
| `id` | ○ | ロール内で重複しない |
| `phase` | ○ | フェーズ |
| `text` | ○ | 状況の文章 |
| `choices` | ○ | 選択肢（1 つ以上） |
| `at` | 任意 | この時刻まで時計を進めてから表示する |
| `when` | 任意 | `{ flags: { 旗: true/false } }`。満たさないポイントは飛ばす。未設定の旗は `false` 扱い |
| `voices` | 任意 | 表示時に出す声の id（trigger が `point` のもの） |
| `notable` | 任意 | プレイヤーがメモに残せる事実 `{ id, text }`。記者会見の `requiresNote` と対応する |
| `sound` | 任意 | `{ se: [効果音の id] }` |
| `illustration` | 任意 | `scenario.yaml` の `illustrations` の id。現在は未使用 |
| `popular` | 任意 | `{ choiceId, percent }`。型と検査はあるが **現在の画面は表示しない** |
| `lesson` | 任意 | 振り返り用の「この場面でどうあるべきか」。目安 80〜200 字。無いと警告（C25） |

### 3.2 選択肢（`choices[]`）

| キー | 必須 | 内容 |
| --- | --- | --- |
| `id` | ○ | ポイント内で重複しない |
| `text` | ○ | 選択肢の文章 |
| `minutes` | ○ | 時計を進める分。正の 15 の倍数 |
| `category` | ○ | `increase` / `recover` / `maintain` / `hurt` / `fatal` |
| `points` | ○ | 方針点。区分ごとの範囲に収める（`increase` 200〜500、`recover` 50〜150、`maintain` 10〜30、`hurt` −150〜−30、`fatal` −300〜−200） |
| `refs` | ○ | 根拠の id（1 つ以上。`references.yaml` に存在するもの） |
| `gauges` | 任意 | ゲージの増減 |
| `coward` | 任意 | 臆病な選択（様子見・先送り）なら `true` |
| `setFlags` | 任意 | 立てる旗 |
| `delayed` | 任意 | 遅れて来る効果の配列 `{ afterPhases（1 以上）, points?, gauges?, reason }` |
| `detail` | 任意 | 選んだ後に開く文案（`drafts` のキー） |
| `fatalAlternate` | 任意 | 致命的な失点の後に `increase` を選んだときの代わりの点数 |
| `items` | 任意 | 細目 `{ id, points（±1〜20 の整数）, axis, refs }` |
| `explain` | 任意 | 振り返り用の「なぜこの点数か」。目安 40〜120 字。本編では表示しない。無いと警告（C25） |

### 3.3 世間の声（`voices[]`）

```yaml
- { id: v-01, media: boss, misleading: true, type: boss-pressure, text: {…}, trigger: { at: point } }
```

| キー | 内容 |
| --- | --- |
| `media` | `sns` / `news` / `board` / `chat` / `boss` / `vendor` / `attacker` |
| `misleading` | 誤対応を誘う声なら `true`。振り返りでだけ明かす |
| `type` | `misleading: true` のとき必須。13 種類: `public-opinion`（世論）/ `coward-critique`（臆病批判）/ `fake-expert`（自称専門家）/ `well-meant-field`（善意の現場）/ `boss-pressure`（上司の圧力）/ `law-ish`（それっぽい法律）/ `vendor-interest`（ベンダーの都合）/ `attacker-shake`（攻撃者の揺さぶり）/ `fake-insider`（偽の内部告発）/ `bold-buzz`（強気でウケる）/ `past-success`（前回の成功体験）/ `flattery`（褒め言葉）/ `popular`（みんなもそうしてる） |
| `trigger` | `{ at: point }` / `{ at: after, choice?: 選択肢ID }` / `{ flags: {…} }` / `{ at: manual }`。動きは [02-engine.md](02-engine.md) 6 節 |

### 3.4 文案作成（`drafts`）

```yaml
drafts:
  draft-apology:
    title: { ja: '会員のみなさまへのお詫び', en: '' }
    slots:
      - id: timing
        label: {…}
        auto: true                      # 経過時間で自動的に決まる枠
        items:
          - { id: t-24h, when: { withinHours: 24 }, points: 10, axis: time, refs: [...] }
          - { id: t-late, when: { otherwise: true }, points: -15, axis: time, refs: [...] }
      - id: subject
        label: {…}
        options:                        # プレイヤーが選ぶ枠
          - { id: s-a, text: {…}, points: 8, axis: wording, refs: [...], explain: {…} }
          - { id: s-b, text: {…}, points: -10, axis: wording, refs: [...], delayed: { afterPhases: 1, points: -20, reason: {…} } }
```

- 1 つの枠には `items`（自動）か `options`（選択）の **どちらか一方だけ** を書く。
- 自動の枠は `items` を上から順に判定するので、`withinHours` の小さい順に並べ、最後に `otherwise: true` を置く。
- `options` の `delayed` は配列ではなく 1 件のオブジェクト（選択肢の `delayed` は配列。形が違うことに注意）。

### 3.5 時刻イベント（`events[]`）と法定期限（`deadlines[]`）

```yaml
events:
  - id: ev-press
    at: { day: 0, minutes: 900 }
    when: { flags: {…} }          # 任意
    voices: [v-ev-press]          # 任意（trigger が manual の声）
    gauges: { flame: 5 }          # 任意
    setFlags: {…}                 # 任意
    sound: { se: [phone_ring] }   # 任意
    caption: { ja: '…', en: '' }  # 任意（字幕）
deadlines:
  - { id: dl-prelim, ref: ppc-report-prelim, label: {…}, points: -100, doneFlag: reportFiled }
```

- 期限の **時間の数値は書かない**。`ref` で指した根拠の `deadlineHours` を使う（`hours` などを直接書くと C15 エラー）。
- `points` は期限を過ぎたときに素点へ足す値（減点は負の値）。

## 4. 根拠データ（`references/references.yaml`）

トップレベルは配列。現在 37 件。

| キー | 内容 |
| --- | --- |
| `id` | シナリオの `refs` から指す id |
| `title`、`issuer`、`section`、`summary` | Localized（日本語と英語の両方が入っている） |
| `version`、`checkedAt`、`legalPack` | 文字列 |
| `url` | 任意 |
| `deadlineHours` | 任意。法定期限を持つ根拠だけ。現在は `ppc-report-prelim`（72）、`ppc-report-final`（720）、`ppc-report-final-malicious`（1440）の 3 件 |

- `.gitattributes` で `merge=union` を指定している（並行して追記してもマージで衝突しないため）。**同じ id を二重に足さないよう注意**（重複は C01 エラー）。
- 内容（条文番号・版・日付）は **人が原典で確認する前提**。未完了の作業として [07-development-guide.md](07-development-guide.md) に載せている。

## 5. 画面の文言（`locales/`）

```
locales/<lang>/notices.yaml          注記 6 種（criminal, fiction, score, purpose, voices, replay）
locales/<lang>/ui/*.yaml             画面の文言（achievements, common, headline, ranking, screens-a, screens-b, screens-c, share）
```

- `<lang>` は `ja` と `en`。**両方に同じキーが必要**（片方だけだと C14 エラー）。
- ネストしたキーは `a.b.c` の形に平坦化される。別ファイルに同じキーがあるとエラー（C17）。
- `notices.yaml` のキーは `criminal` の形で書く（`notice.criminal` のように `notice.` を付けてもよい。ビルド時に先頭の `notice.` を外す）。

## 6. 音声素材の台帳（`audio/audio-manifest.yaml`）

トップレベルは配列。現在 28 件（BGM 13、効果音 15）。

| キー | 内容 |
| --- | --- |
| `id` | BGM は `BGM_IDS`、効果音は `SE_IDS`（`src/engine/types.ts`）の id |
| `kind` | `bgm` / `se` / `ambience` |
| `file` | `audio/` からの相対パス（例 `se/notify_sns.mp3`） |
| `loop` | 真偽値 |
| `title`、`author`、`site`、`url`、`termsUrl` | 出典 |
| `termsCheckedAt` | 利用規約を確認した日（`YYYY-MM-DD`）。**365 日を超えるとエラー**（定期的な再確認を強制する仕組み） |
| `conditions` | `game`・`free`・`themeOk` は `true` であること。`modify`・`creditRequired`（真偽値）、`creditText`（`creditRequired` が真なら必須）、`redistribution`（文字列） |

音声ファイル本体は公開リポジトリに置かない（各配布元の規約で素材単体の再配布が禁止のため）。扱いは [06-build-test-deploy.md](06-build-test-deploy.md) を参照。

## 7. 検査ツール（`npm run validate`）

`tools/validate/index.ts` がすべての YAML を読み、下の検査を実行する。

- エラーが 1 件でもあれば終了コード 1。出力は `ファイル:行: [コード] メッセージ`。
- 警告だけなら `validate: OK（警告 N 件）` で終了コード 0。
- YAML 1 ファイルの上限は 2 MiB、エイリアスの展開は 100 個まで。

### 7.1 検査項目

| コード | 内容 | 重大度 |
| --- | --- | --- |
| C01 | 必須項目と型（2・3 節の表）。id の重複、未知のロール名、`scenario.yaml` の `roles` キー、id や旗の名前に `__proto__`・`constructor`・`prototype` を使っていないか | エラー |
| C02 | 判断ポイント数。ロールごとに 15〜25 個、`executive` だけ 15〜18 個（条件つきのポイントも数える） | エラー |
| C03 | 細目の数（選択肢の `items` ＋ 文案の `items`・`options`）がロールごとに 80 個以上 | エラー |
| C04 | 細目の点数は整数で、絶対値 1〜20 | エラー |
| C05 | 選択肢の点数が区分の範囲内 | エラー |
| C06 | 選択肢・細目・文案の `refs` が空でなく、すべて `references.yaml` に存在する | エラー |
| C07 | 誤誘導の声（`misleading: true`）を含む判断ポイントが半数以上 | エラー |
| C08 | 誤誘導の声に `type` がある。シナリオ全体で 8 種類以上の `type` を使う | エラー |
| C09 | `coward: true` の選択肢が 1 つ以上ある。`cowardVoices` の 3 つが `voices` に存在する | エラー |
| C10 | 点数が正の選択肢の直後に出る批判の声（trigger が `after`）がある（正しい対応をしても叩かれる、という設計の確認） | エラー |
| C11 | 経路の走行で到達できないランクがある | S・D はエラー、A・B・C は警告 |
| C12 | 致命的な失点をした走行が S に到達する | エラー |
| C13 | 走行が例外で失敗する（500 手で終わらない、選べる候補が無い、など） | エラー |
| C14 | シナリオの Localized に `languages` の各言語が入っている。`locales` の `ja` と `en` でキーがそろい、値が空でない | エラー |
| C15 | `deadlineHours` が正の数。期限の時間をシナリオに直接書いていない。`ref` の根拠に `deadlineHours` がある | エラー |
| C16 | 禁止語（実在の企業名・サービス名・国名など）の混入 | エラー |
| C17 | YAML の書式エラー、ファイルの不足、文章中の HTML・実体参照、文言キーの重複 | エラー |
| C18 | `estimateMinutes` が見積もり（日本語の文字数 ÷ 500 ＋ ポイント数）と 2 倍以上ずれている | 警告 |
| C19 | シナリオの各言語に注記 `criminal`（悪いのは犯罪者）がある | エラー |
| C20 | 実在企業との比較表現（例「◯◯社より早い」） | エラー |
| C21 | `scenario.yaml` に `notices` を書いていない。各言語に注記 `score` がある | エラー |
| C22 | 音声素材の台帳（6 節）。台帳にあるファイルの実在、台帳に無い音声ファイル | エラー |
| C23 | 最高点の選択肢（文案の選択枠も含む）の文章が、他の選択肢の最長の 1.3 倍以上（長さで正解が分かってしまう） | 警告 |
| C24 | 最高点の選択肢（文案の選択枠も含む）の位置が同じ番号に 50% 以上集まっている（位置で正解が分かってしまう） | 警告 |
| C25 | `lesson`・`explain` の日本語が欠けている | 警告 |
| C26 | `headlines` のキーが S〜D で、値が Localized | エラー |

C22 の「台帳にあるファイルの実在」は、環境変数 `YTCDB_AUDIO=optional` を付けると免除される（手元や通常の CI には音声ファイルが無いため）。

### 7.2 経路検査（C11〜C13）

実際のエンジンで台本を最後まで走らせ、ランクの到達と破綻を確認する。

- 決定的な走行: 方針 4 種（最高点を選ぶ / 最低点を選ぶ / 致命的な選択を避ける / 一度だけ致命的な選択をする）× 5 通りのずらし方 = 20 本。
- ランダムな走行: 1 台本あたり 2000 本。乱数の種は `<シナリオID>/<ロール>` から決まるので、**毎回同じ結果になる**。
- 記録では全体で約 2 分半かかる。`npm run build:data` はこの 3 項目だけを省略する（約 1.5 秒）。

配点を変えたら、C11（全ランクに到達できるか）と C12（致命的な失点で S に届かないか）を必ず確認すること。

### 7.3 禁止語リスト（`tools/validate/denylist.yaml`）

| キー | 内容 | 最低件数 |
| --- | --- | --- |
| `companies` | 実在の企業名 | 5 |
| `services` | 実在の製品・サービス名 | 5 |
| `people` | 実在の人名（現在 0 件） | 0 |
| `countries` | 国名（攻撃者の国籍を名指ししないため） | 5 |
| `comparisons` | 比較表現の正規表現 | 1 |

- 全角・半角、大文字・小文字、空白、記号の違いを吸収して部分一致で調べる。
- 最低件数を下回るとエラー（リストを空にして検査を無効化できないようにするため）。
- 根拠データの `title`・`issuer`、音声素材の `author`・`creditText`、画面の製品名（`sa.title.product`）は実名が入るので対象外（根拠データの `summary` は対象）。
- **新しいシナリオで、下敷きにした実在の事件の社名や製品名があれば、このリストに足す。**

## 8. ビルド（`npm run build:data`）

`tools/build-data/` が YAML を検査（C11〜C13 を除く）してから JSON に変換する。エラーがあれば止まる。出力先は `src/data/`（git 管理外）。

| 出力 | 内容 |
| --- | --- |
| `src/data/index.json` | シナリオ選択用の要約（`ScenarioSummary[]`）。`retired` を除く。id 順 |
| `src/data/scenarios/<id>.json` | シナリオ全体。毎回フォルダを消して作り直す |
| `src/data/references.json` | 根拠データ |
| `src/data/locales.json` | `{ ja: { strings, notices }, en: { strings, notices } }` |
| `src/data/audio.json` | 音声素材の台帳 |

**`src/data/*.json` が無いと、画面・単体テスト・`functions/` のどれも動かない。** クローンした直後は、まず `YTCDB_AUDIO=optional npm run build:data` を実行する（音声ファイルが無いため）。

## 9. シナリオを追加する手順

1. `scenarios/noNN-<名前>/scenario.yaml` と `roles/` の 4 ファイルを作る（既存のシナリオを写して直すのが早い。入門編の `no16-hajime` が最も短い）。
2. 新しい根拠が要るなら `references/references.yaml` に足す。
3. 下敷きにした事件の実名を `tools/validate/denylist.yaml` に足す。
4. `YTCDB_AUDIO=optional npm run validate` を通す（エラー 0 件。警告は内容を見て判断する）。
5. **`functions/_lib/scenarios.ts` に import を 1 行足し、`ALL` 配列に入れる**（足さないと、そのシナリオのランキング登録が 404 になる）。
6. 挿絵を足すなら `public/illustrations/` に規約どおりの名前で置く（[04-frontend.md](04-frontend.md)）。無くても動く。
7. シナリオ用の単体テストを `tests/unit/noNN-<名前>/` に足す（既存の `tests/unit/no16-hajime/` などが手本）。
8. `YTCDB_AUDIO=optional npm run build:data && npm test && npm run check` を通す。
9. 内容のレビュー（法令・権利・名誉毀損の観点）を行い、結果を `docs/reviews/<id>.md` に残す。観点は [../plan/test-plan-ja.md](../plan/test-plan-ja.md) の 7・8 章。

## 10. シナリオの内容で守ること

過去のレビュー（`docs/reviews/`）で繰り返し指摘された点。

| 守ること | 理由 |
| --- | --- |
| 会社・人物・サービス・数字・地名はすべて架空にする | 実在の企業の評価・批判にしない |
| 年・業種・特徴の組み合わせで元の事件が特定できないようにする | 時期の明記を外し、組み合わせを崩す |
| 攻撃者の国籍を名指ししない | 禁止語リストで検査 |
| 嘘の発表・隠ぺいに高い点を付けない | 記者会見の回答は `when` で事実と合わせる |
| 法令の期限は根拠データに従う | 個人情報保護委員会への確報は、過失 30 日・不正目的のおそれ 60 日。速報はゲーム内で 72 時間 |
| ロール間で時刻・人数・曜日を食い違わせない | 同じ事件を 4 つの立場で見るため |
| 最高点の選択肢を、長さや位置で見分けられないようにする | C23・C24 |
