# 02. ゲームエンジン仕様

対象: `src/engine/`。ゲームの進行と採点を決める純粋な計算部分。ブラウザ（画面）とサーバー（ランキング API の再生）の両方が同じコードを使う。

型の正本は `src/engine/types.ts`。本書と食い違ったら **コードが正しい**。

## 1. 設計上の約束

| 約束 | 内容 |
| --- | --- |
| 純関数 | 公開関数は引数の `PlayState` を変更しない。`structuredClone` で複製して新しい状態を返す |
| 決定的 | 乱数と `Date.now()` を使わない。同じ入力なら必ず同じ結果になる（サーバー再生とゴールデンテストの前提） |
| 正誤を漏らさない | 演出キュー（`Cue`）に `misleading`・`type`・点数を入れない。正誤は振り返り画面（S09）でだけ見せる |
| DOM に触らない | 画面・音・保存を知らない。画面は `Cue` の配列を受け取って演出する |
| 共有契約 | `types.ts` は全モジュールの契約。変更すると画面・保存・API・検査ツール・テストすべてに波及する |

## 2. 公開 API（`src/engine/index.ts`）

| 関数 | 定義場所 | 役割 |
| --- | --- | --- |
| `startPlay(scenario, role, playCount, prologue, startedAt, refs, mode='normal')` | `state.ts` | プレイを開始し、最初の判断ポイントを表示する `StepResult` を返す |
| `currentPoint(state, scenario)` | `state.ts` | いま表示中の判断ポイント。無ければ `null` |
| `addNote(state, note)` | `state.ts` | プレイヤーの記録（メモ）を追加。同じ `id` は上書き |
| `choose(state, scenario, choiceId)` | `choices.ts` | 選択肢を適用する |
| `submitDraft(state, scenario, selections)` | `choices.ts` | 文案作成（報告書）の選択を適用する。`selections` は `{ スロットID: 選択肢ID }` |
| `startPress(state, scenario)` | `press.ts` | 記者会見を開始する |
| `answerPress(state, scenario, answerId, _multiplierSeconds?)` | `press.ts` | 記者会見に回答する。`answerId = null` は時間切れ。第4引数は未使用 |
| `availableAnswers(state, scenario)` | `press.ts` | いまの質問で選べる回答 |
| `finalizeBeforeEnding(state, scenario)` | `deadlines.ts` | エンディング計算の前処理（後述 9 節） |
| `computeResult(state, scenario)` | `scoring.ts` | 素点・係数・公式スコア・ランク・売上見通しを計算 |
| `multiplierFor(playCount)` / `rankFor(official, fatal)` | `scoring.ts` | 回数係数 / ランク判定 |
| `buildReport(state, scenario)` | `report.ts` | 振り返りレポートを組み立てる |
| `HARD_SECONDS` / `decisionSeconds(scale)` / `timeoutChoice(point)` | `mode.ts` | 本番モード（hard）の制限時間と時間切れ時の選択 |

`index.ts` に含まれない補助: `endingFor`（`ending.ts`。ランクに対応する文章と BGM）、`pressQuestions` / `currentQuestion`（`press.ts`）、`allDetailItems`（`report.ts`）、`conditionMet`（`events.ts`）、`salesForecast`（`scoring.ts`。売上見通しだけを計算。`ending.ts` からも再公開）。画面や検査ツールは個別ファイルから直接 import している。

`StepResult` は `{ state, cues, next }`。`next` は次に画面が出すもの。

| `next` | 意味 |
| --- | --- |
| `point` | 次の判断ポイント（S05） |
| `draft` | 文案作成（S06）。`state.pendingDraft` に文案のキーが入る |
| `press` | 記者会見（S07） |
| `ending` | エンディング（S08） |

## 3. 基本の値

| 項目 | 値 |
| --- | --- |
| ロール `RoleId` | `executive`（経営者）/ `officer`（役員・グループ会社社長）/ `lead`（セキュリティ部門長）/ `analyst`（セキュリティ担当者） |
| フェーズ `PHASES`（この並び順が意味を持つ） | `detect` → `contain` → `organize` → `investigate` → `notify` → `recover` → `after` |
| ゲージ `Gauges` | `damage`（被害）/ `flame`（炎上）/ `trust`（信頼）/ `stamina`（体力）。すべて 0〜100 に丸める |
| 時計 `GameTime` | `{ day, minutes }`。`minutes` は 0:00 からの分。1440 以上で `day` を繰り上げる |
| 深夜帯 | 22:00〜6:00（`minutes >= 1320` または `< 360`） |
| 選択肢の区分 `Category` と点数の範囲 | `increase` 200〜500 / `recover` 50〜150 / `maintain` 10〜30 / `hurt` −150〜−30 / `fatal` −300〜−200（範囲は検査ツールが確認する） |
| 細目の評価軸 `Axis` | `time` / `order` / `wording` / `content` / `record` / `care` |
| 声の媒体 `Media` | `sns` / `news` / `board` / `chat` / `boss` / `vendor` / `attacker` |

## 4. 進行

### 4.1 次の判断ポイントの決め方（`findNextPoint`）

1. ロールの `points` を配列順に見る。
2. 現在のポイントより後ろで、`when` を満たす最初のポイントが次の判断。
3. 無ければ、`pressEnabled` が真なら記者会見（`press`）、偽ならエンディング（`ending`）。

条件 `when` は旗（`flags`）の一致だけ。**未設定の旗は `false` とみなす**。したがって `when: { flags: { x: false } }` は「旗 x が立っていない間」を意味する。

### 4.2 判断ポイントの表示（`presentPoint`）

1. ポイントに `at` があり、時計がそれより前なら `at` まで時計を進める（通過した時刻イベントを発火）。
2. `state.phase` をポイントの `phase` にする。`PHASES` の番号が増えたときだけ「フェーズが変わった」とみなし、期日が来た遅れて来る効果を適用し、BGM を `bgmByPhase[phase]`（無ければ `bgmDefault`）に切り替える。
3. `state.pointId` を更新する。
4. ポイントの `voices` のうち、trigger が `point` の声を発火する。
5. ポイントの `sound.se` を鳴らす。
6. 旗条件の声（6 節）と法定期限（7 節）を確認する。

### 4.3 プレイ開始（`startPlay`）

- 時計を `scenario.start`、ゲージを `scenario.initialGauges`、旗を空にして開始する。
- 開始時刻が深夜帯なら `fx:night on` を出し、BGM を `night` にする。それ以外は最初のポイントのフェーズの BGM。
- ロールの台本（`scenario.roles[role]`）が無ければ例外を投げる。

### 4.4 時計と時刻イベント（`advanceClock`）

- 選択肢の `minutes` だけ時計を進め、`clock` キュー（開始と終了の時刻）を出す。
- ロールの `events` を時刻順に見て、**`from < at <= to`** の範囲にあり、未発火で、`when` を満たすものを、その時刻で発火する。
- 発火したイベントは `state.flags['ev:<id>'] = true` で記録する（一度だけ）。
- 通過時に `when` を満たさなかったイベントは、その後も発火しない。開始時刻ちょうどのイベントも発火しない（`at <= from` のため）。
- イベントの効果: `setFlags`、`gauges`、`voices`、`sound.se`、`caption`（字幕）。
- 深夜帯の出入りで `fx:night on/off` を出す。

## 5. 選択の適用（`choose`）

処理順（コードの順番どおり）:

1. **方針点**: `choice.points`。ただし「すでに致命的な失点をした（`state.fatal`）状態で `increase` を選んだ」場合は `fatalAlternate`（無ければ `points`）を使う。
2. **致命的な失点**: 区分が `fatal` なら `state.fatal = true`。
3. **旗**: `setFlags` を反映する。
4. **ゲージ**: `gauges` を加算して 0〜100 に丸める。深夜帯は `stamina` の減少だけ 1.5 倍（`Math.floor`）。
5. **細目**: `choice.items` はすべて獲得扱い。点数（±）を合計し、`itemsEarned` に id を入れる。
6. **素点**: `rawScore += 方針点 + 細目点`。
7. **臆病ゲージ**: `coward: true` の選択なら `cowardStreak` を +1、それ以外は 0 に戻す。連続 2 回で −10、3 回で −20、4 回以上は毎回 −40 を素点に加え、`cowardVoices` の対応する声を発火する。
8. **遅れて来る効果の予約**: `delayed` の各項目を予約する（8 節）。
9. **履歴**: `history` に `{ pointId, choiceId, at（選択前の時刻）, policyPoints, itemPoints, voicesBefore }` を積む。`voicesBefore` は、このポイントで選択前に表示された声の id。
10. **選択後の声**: trigger が `after` の声を発火する。
11. **時計**: `minutes` だけ進める。120 分以上なら `fx:fastforward`。
12. **法定期限**を更新する。
13. **演出**: `stamina < 20` で `fx:blur`、この選択で `flame` が 15 以上増えたら `fx:avalanche`。
14. **旗条件の声**を確認する。
15. `detail` があれば `pendingDraft` に入れて `next: 'draft'` を返す。無ければ次のポイントへ進む。

存在しない `choiceId`、または表示中のポイントが無い場合は例外を投げる。

## 6. 世間の声（`voices.ts`）

声はロールごとの `voices` に定義する。発火すると `voicesShown` に記録し、`voice` キューと媒体ごとの効果音（`MEDIA_SE`）を出す。発火時に `flame >= 70` なら `fx:shake` も出す。

| trigger | 発火の時機 |
| --- | --- |
| `{ at: point }` | 判断ポイントの `voices` に id が並んでいて、そのポイントが表示されたとき |
| `{ at: after, choice?: 選択肢ID }` | 選択の直後。`choice` があれば一致したときだけ。**`choice` が無い声は、どの選択の後にも毎回発火する** |
| `{ flags: {...} }` | 旗の条件が真になったとき。一度だけ（`voicesShown` に同じ id があれば出さない） |
| `{ at: manual }` | 他から呼ばれたときだけ（臆病ゲージ `cowardVoices`、時刻イベントの `voices`） |

`misleading`（誤対応を誘う声か）と `type`（13 種類。`MISLEADING_TYPES`）は振り返り専用。演出キューには入れない。

## 7. 法定期限（`deadlines.ts`）

- ロールの `deadlines` に `{ id, ref, label, points, doneFlag }` を書く。
- 期限の時刻は `scenario.start + references[ref].deadlineHours`。**時間の数値はシナリオに書かず、根拠データ（`references.yaml`）にだけ書く**。`deadlineHours` を持たない根拠を指した期限は無視される。
- 時計が進むたびに判定する。

| 状態 | 条件 | 効果 |
| --- | --- | --- |
| `done` | `doneFlag` の旗が立った | 以後は判定しない |
| `warned` | 残り 12 時間（720 分）未満 | `se:deadline_warn` と `fx:deadline`。一度だけ |
| `over` | 期限を過ぎた（残りが負） | `rawScore += points`（減点は負の値で書く）、`se:deadline_over`。一度だけ |

## 8. 遅れて来る効果（`delayed.ts`）

- 予約時に `dueAtPhaseIndex = 予約時のフェーズ番号 + afterPhases` を決める。
- フェーズ番号が増えたとき、`dueAtPhaseIndex <= 現在のフェーズ番号` の未適用分をすべて適用する。
- 適用: `rawScore += points`、ゲージ加算、`delayedHit` キュー（理由の文章）、`se:delayed_hit`。炎上の急増で `fx:avalanche`、体力不足で `fx:blur`。
- エンディング計算の前に、未適用分を演出なしですべて適用する。

## 9. エンディング前処理（`finalizeBeforeEnding`）

1. 未適用の遅れて来る効果をすべて適用する。
2. `done` でも `over` でもない期限を `over` にして `points` を加える（「最後まで手を付けなかった期限」は超過扱い）。
3. `finished = true` にする。

何度呼んでも結果は変わらない（適用済み・超過済みの印があるため）。記者会見があるロールは、最後の回答で `answerPress` が内部で呼ぶ。サーバーの再生（`functions/_lib/replay.ts`）は、最後に必ずもう一度呼ぶ。

> ⚠️ 現在の全 64 ロールは `pressEnabled: true` で、前処理は必ず記者会見の終了時に走る。画面側（`src/app/`）には `finalizeBeforeEnding` を直接呼ぶ箇所が無い。**`pressEnabled: false` のロールを作る場合は、画面がエンディング前にこの前処理を通るかを先に確認すること**（通らないと、画面の点数とサーバーの点数が食い違う）。

## 10. 文案作成（`submitDraft`）

文案（`Draft`）は複数の枠（`slots`）を持つ。枠は 2 種類ある。

| 枠の種類 | 決まり方 |
| --- | --- |
| 自動（`auto: true`、`items` を持つ） | 経過時間（`時計 − scenario.start`）で自動的に決まる。`items` を配列順に見て、`withinHours` を満たす最初のもの。無ければ `otherwise: true` のもの |
| 選択（`options` を持つ） | プレイヤーが選ぶ。`selections[枠ID]` の id に一致するもの。未選択なら何も取れない |

- 選ばれた項目の点数を素点に加え、`itemsEarned` に入れる。同じ枠の選ばれなかった項目は `itemsMissed` に入れる。
- 選ばれた選択肢に `delayed` があれば予約する。
- 文案の点数は、直前の選択の履歴（`history` の該当レコード）の `itemPoints` に足す。
- 終わったら `pendingDraft = null` にして次のポイントへ進む。

## 11. 記者会見（`press.ts`）

- 質問は `scenario.press.questions` に、条件を満たす `extraQuestions` を後ろに足したもの。**質問はシナリオ単位（全ロール共通）**、会見をするかどうかはロール単位（`pressEnabled`）。
- 開始時に `state.press = { questionIds, index: 0, answers: [] }` を作る。質問が 0 件なら即エンディング。
- 選べる回答は次の両方を満たすもの。
  - `requiresNote` が無い、またはその id のメモを `state.notes` に持っている。
  - `when` の旗条件を満たす（例: 身代金を払ったときだけ「支払った」と答えられる）。
- 回答の点数を素点に加える。`answerId` が `null`（時間切れ）または選べない回答なら、`question.timeoutPoints`（既定 −30）を加える。
- 質問ごとに `se:shutter` と `fx:flash` を出す。
- 制限時間（`seconds`）の計測は画面（S07）が行う。エンジンは時間を数えない。

## 12. 採点とランク（`scoring.ts`）

```
素点 raw      = state.rawScore
回数係数      = 1 回目 1.2 / 2 回目 1.0 / 3 回目 0.8 / 4 回目以降 0.6
公式スコア    = raw > 0 のとき round(raw × 回数係数)、raw <= 0 のとき raw のまま
```

| ランク | 条件（上から順に判定） |
| --- | --- |
| S | 致命的な失点が無く、公式スコア 1200 以上 |
| A | 600 以上（致命的な失点があって 1200 以上の場合も A） |
| B | 200 以上 |
| C | 0 以上 |
| D | 0 未満 |

売上見通し（事件前比 %）:

```
sales = salesModel.base + (最終の trust − 50) × salesModel.trustWeight
致命的な失点があれば sales −= salesModel.fatalPenalty
salesModel.min 〜 salesModel.max に収めて四捨五入
```

エンディングの文章と BGM は `scenario.endings[ランク]`（`endingFor`）。

## 13. 本番モード（`mode.ts`、`PlayMode = 'hard'`）

- 1 判断あたりの制限時間は 60 秒 × 設定の倍率（`pressTimeScale`: 1 / 1.5 / 2）。
- **時間の計測は画面が行う。** エンジンは時間切れのときに選ぶ選択肢だけを決める（`timeoutChoice`）。
  - `coward: true` の選択肢があれば、その中で点数が最小のもの。
  - 無ければ全体で点数が最小のもの。
  - 同点は配列順で先のもの。
- モードは `PlayState.mode` に持つ（省略時は `normal`）。プレイ回数とランキングはモード別に数える。
- エンジンの採点ロジックはモードで変わらない。

## 14. 演出キュー（`Cue`）

| kind | 内容 | 出す場面 |
| --- | --- | --- |
| `bgm` | BGM の id | 開始時、フェーズが進んだとき |
| `se` | 効果音の id | 声、ポイントの `sound`、期限、遅れて来る効果、記者会見 |
| `fx` | 画面演出（`avalanche` 通知の雪崩 / `shake` 揺れ / `night` 深夜 / `fastforward` 早送り / `deadline` 期限警告 / `flash` フラッシュ / `blur` ぼかし / `stamp` 判子） | 上記各節のとおり |
| `voice` | 声の id と媒体 | 声の発火 |
| `caption` | 字幕の文章 | 時刻イベント |
| `delayedHit` | 理由の文章 | 遅れて来る効果の適用 |
| `clock` | 開始と終了の時刻 | 時計が進んだとき |

`FLAME_BGM`（炎上度による BGM の切り替えしきい値。上げ 40・70、下げ 35・65）はエンジンではなく `src/audio/index.ts` が使う。

## 15. 振り返りレポート（`buildReport`）

- 履歴の各選択に、根拠（`refs`）、選択前に見た声（`movedBy`: 誤誘導かどうかと種類）、その選択が原因の遅れて来る効果（`delayedHits`）を付ける。
- `itemsEarned`: 獲得した細目。`itemsMissed`: **点数が正で、獲得していない細目すべて**（到達しなかった分岐の細目も含む）。
- 保存データが壊れていても例外を投げないよう、すべての値を型確認してから使う。

## 16. 変更するときの注意

- 進行や採点を変えると、**サーバー再生の点数・ゴールデンテスト・経路検査（全ランク到達の確認）** に影響する。`npm run validate` と `npm test` の両方を通すこと。
- 進行に影響する変更をしたら、影響を受けるシナリオの `version` を上げる。ランキング API は版が一致しない送信を 409 で拒否する（[05-ranking-api.md](05-ranking-api.md)）。
- 既定の挙動を変える変更は、`types.ts` 冒頭の「設計書の穴を埋める決め事」コメントも合わせて直す。
