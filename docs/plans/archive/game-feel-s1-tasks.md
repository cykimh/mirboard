# 게임 손맛 1단계 — 공통 부품 (D-336) Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 여섯 게임이 2단계에서 가져다 쓸 공통 부품 네 가지(마지막 3·2·1, 시간 초과 안내, 판 끝 제목·승패음·붙잡기, 결과음 우선권 규칙)를 만들고 얏추를 첫 사용처로 옮긴다.

**Architecture:** 게임 중립 부품은 `client/src/components/game/` 한 폴더에 둔다(게임 스토어를 import 하지 않는다 — 남은 초·결과 여부는 게임이 넘긴다). 큰 숫자 모양은 `28-game-surface.css` 의 `.game-final-count`(색·크기는 CSS 변수로 게임이 덮어쓴다), 동작 줄이기는 `17-responsive.css` 의 블록 + motion-off 짝. 서버 변경 없음.

**Tech Stack:** React 18 + TS, Zustand(게임 스토어는 건드리지 않음), Vitest + RTL, Web Audio(`tableSfx`).

**Spec:** `docs/plans/game-feel.md` §5 (1단계). 2·3단계는 이 계획 밖이다.

## Global Constraints

- 작업 브랜치 `control/game-feel`(워크트리 `.claude/worktrees/game-feel`), 커밋 전 `scripts/check.sh fast` 통과.
- 결정 기록 먼저: `docs/decisions.md` 끝에 **D-336** 한 항목, 그다음 코드(CLAUDE.md "작업 체크리스트").
- 마지막 3초: 남은 초는 게임의 시계 배지와 같은 값이 들어온다, 같은 `turnKey` 의 같은 숫자는 한 번만 울린다(모듈 기록, 주인은 울릴 때만 바뀜, 판이 끝나면 비움), 소리는 음소거만 따르고 움직임은 연출 설정을 따른다(D-293).
- **턴 제한 10초 미만(`turnSeconds < 10`)이면 숫자·소리 없음**, `FINAL_COUNT_SECONDS = 3`.
- 소리는 `clock.tick`(3·2)·`clock.last`(1) 기존 큐만 쓴다 — 새 합성음 없음(D-271).
- 시간 초과 안내 문구(정확히): `시간이 지나 자동으로 {did}` + 마지막 기회면 ` — 한 번 더 넘기면 져요` 또는 ` — 한 번 더 넘기면 빠져요`. `FloatingNotice tone="warning"`, 6초 뒤 닫힘(`NOTICE_AUTO_CLOSE_MS`).
- 판 끝 제목(정확히): 관전자 "판이 끝났어요" · 비김 "비겼어요" · 1:1·팀전 "이겼어요!"/"졌어요" · 3인 이상 순위전 "1위!"/"N위" · 순위 없음 "판이 끝났어요". 버튼 이름 "대기실로"·"나가기".
- 승패음: 1:1·팀전 이김 `match.win`·짐 `match.lose`, 순위전 1위 `match.win`·2위 이하 `match.draw`, 비김 `match.draw`, 관전자 `null`(게임이 정한다).
- 붙잡기 상한 `END_HOLD_MAX_MS = 2000`.
- 우선권(`TableCueCall.priority`)의 뜻: "지금 해야 하는 알림" + "방금 일어난 결과의 주인공 소리" — 상한을 건너뛰고 버려지지 않는다, 한 이벤트에 우선권 소리는 하나(소리 표 작성 규칙).
- CSS: `28-game-surface.css` 는 미디어 쿼리 0개 유지, 동작 줄이기 블록은 `:root:not(.motion-forced)` 로 시작 + 바로 뒤 `:root.motion-off` 짝(`motionForced.test` 가 대조).
- 레이팅 카드(D-331, `control/fx-common`)는 아직 main 밖 — 이 계획은 건드리지 않는다. 두 브랜치가 main 에 모이면 관제가 "판 끝 2.4초 이후" 상수를 맞춘다(spec §5.5).

## Review Focus

- 남은 3초 중 resync·게임판 다시 붙기로 `seconds` 가 3→4→3 으로 흔들려도 같은 숫자를 다시 울리지 않아야 한다 → Task 2 테스트 `does_not_ring_again_when_clock_steps_back`.
- 판이 끝난 뒤 같은 방 다음 판(D-153)의 같은 좌석·라운드 키에서 3·2·1 이 다시 울려야 한다 → Task 2 테스트 `rings_again_in_next_match_after_ended`.
- 결과를 스냅샷으로 받은 경우(판이 끝난 뒤 resync·늦게 들어옴)에는 붙잡지 않고 바로 결과를 보여야 한다 → Task 5 테스트 `shows_immediately_when_result_was_already_there_at_mount`.
- 자동 처리가 연달아 두 번 오면 안내가 6초를 다시 잰다 → Task 3 테스트 `restarts_close_timer_on_new_seq`.
- 순위가 없는 사람(탈주·빠짐으로 rank null)의 제목이 "null위" 가 되지 않는다 → Task 4 테스트 `ranked_without_rank_says_match_over`.

---

### Task 1: D-336 결정 기록 + 우선권 뜻 넓히기

**Files:**
- Modify: `docs/decisions.md`(끝에 D-336), `CLAUDE.md`(D-328 줄의 priority 설명 + 새 D-336 줄), `client/src/features/sound/tableSfx.ts:84-93`(priority 주석), `docs/implementation-status.md`(공통 부품 한 줄)
- Test: `client/src/features/sound/tableSfx.test.ts`

**Interfaces:**
- Produces: 규칙 문장만 — 코드 시그니처 변화 없음.

- [ ] **Step 1: D-336 항목을 `docs/decisions.md` 끝에 추가** — 제목 "게임 손맛 1단계 — 공통 부품(마지막 3초·시간 초과 안내·판 끝 제목·붙잡기·결과음 우선권)", 2~4문장: 무엇(네 부품, `components/game/`)·왜(점검 보고서의 세 가지 반복 문제)·10초 미만 무표시·우선권 뜻 확장·레이팅 카드 순서는 §5.5 로 미룸. 설계 `docs/plans/game-feel.md` 링크.
- [ ] **Step 2: CLAUDE.md** — D-328 줄의 "사람이 지금 해야 한다는 알림에만 쓸 것" → "지금 해야 하는 알림과 그 순간 결과의 주인공 소리 하나에만(D-336)". D-332 줄 아래에 D-336 한 줄: 공통 부품 위치(`components/game/`)·마지막 3초는 `FinalCount`(10초 미만 없음)·시간 초과는 `TimeoutNotice` 문구 표·판 끝 제목은 `matchEndTitle`·승패음 `matchOutcomeCue`·붙잡기 `useEndHold`(2초 상한) — "게임마다 따로 만들지 말 것".
- [ ] **Step 3: `tableSfx.ts` priority 주석**을 같은 뜻으로 고친다(한 이벤트에 하나 규칙 포함).
- [ ] **Step 4: 테스트 추가** `D-336 — priority 결과음은 상한이 차 있어도 울린다` — 상한(3)을 채운 뒤 `playTableSfx('score.commit', { priority: true })` → `true`, 같은 조건에서 priority 없이 → `false`.
- [ ] **Step 5: 실행** `npm --prefix client run test -- tableSfx` → PASS.
- [ ] **Step 6: Commit** `docs(D-336): 게임 손맛 1단계 결정 기록 — 결과음 우선권 뜻 넓히기`

### Task 2: `FinalCount` — 마지막 3·2·1

**Files:**
- Create: `client/src/components/game/FinalCount.tsx`
- Create: `client/src/components/game/FinalCount.test.tsx`
- Modify: `client/src/styles/parts/28-game-surface.css`(끝에 `.game-final-count` 구역), `client/src/styles/parts/17-responsive.css`(D-293 `.yt-final` 블록·짝을 `.game-final-count` 로 교체는 Task 6 — 여기서는 새 블록·짝 추가만)

**Interfaces:**
- Produces:
  - `export const FINAL_COUNT_SECONDS = 3`
  - `export const FINAL_COUNT_MIN_TURN_SECONDS = 10`
  - `export function resetFinalCount(): void`
  - `export interface FinalCountArgs { seconds: number | null; turnSeconds: number; active: boolean; turnKey: string; ended: boolean }`
  - `export function useFinalCountCue(a: FinalCountArgs): number | null` — 지금 보일 숫자(3·2·1) 또는 null, 숫자마다 한 번 `playTableSfx(count === 1 ? 'clock.last' : 'clock.tick')`.
  - `export function FinalCount(props: FinalCountArgs & { animate: boolean; className?: string }): JSX.Element | null` — `<span key={count} aria-hidden="true" className="game-final-count[ game-final-count-live][ game-final-count-last][ {className}]">{count}</span>`.
  - CSS 변수(게임이 덮어씀): `--game-final-color`(기본 `#ffe9a8`), `--game-final-last-color`(기본 `#ffb3a4`), `--game-final-size`(기본 `clamp(96px, 30vw, 190px)`), `--game-final-z`(기본 6).

- [ ] **Step 1: 실패 테스트** — `playTableSfx` 를 `vi.mock`(얏추 `YachtFinalCount.test.tsx` 와 같은 방식)하고 `seconds` 를 props 로 바꿔 가며:
  - `rings_tick_tick_last_once_each` — seconds 4→3→2→1→0: 큐 `['clock.tick','clock.tick','clock.last']`, 1 일 때 `.game-final-count-last`.
  - `does_not_ring_again_when_clock_steps_back` — 3→4→3 (같은 turnKey): `clock.tick` 1번.
  - `does_not_ring_again_on_remount` — 3 에서 unmount→mount(같은 turnKey): 추가 큐 없음.
  - `rings_again_in_next_match_after_ended` — 3·2·1 뒤 `ended: true` 렌더 → `ended: false`·같은 turnKey 로 3: `clock.tick` 다시 울림.
  - `silent_below_ten_second_turns` — `turnSeconds: 5`, seconds 3: 요소 없음·큐 없음.
  - `silent_when_inactive_or_no_clock` — `active: false` 또는 `seconds: null`: 요소·큐 없음.
  - `animate_false_drops_live_class_keeps_sound` — `animate: false`: `.game-final-count-live` 없음, 큐는 그대로.
- [ ] **Step 2: 실행** `npm --prefix client run test -- FinalCount` → FAIL(모듈 없음).
- [ ] **Step 3: 구현** — 모듈 기록 `{ key, seconds:Set }` 은 얏추 `YachtTurnCountdown.tsx:69-112` 의 규칙 그대로 옮긴다(키는 울릴 때만 교체, `ended` 가 true 가 되면 `resetFinalCount()`).
- [ ] **Step 4: CSS** — 28 끝에 "D-336 마지막 3초 큰 숫자" 구역: `.game-final-count`(지금 `.yt-final` 의 값을 변수 기본값으로)·`.game-final-count-last`·`.game-final-count-live` + `@keyframes game-final-pop`(지금 `yt-final-pop` 과 같은 키프레임). 17 의 D-293 블록 바로 아래에 같은 모양의 `.game-final-count.game-final-count-live` 동작 줄이기 블록 + motion-off 짝(`animation: none; opacity: 0.3`).
- [ ] **Step 5: 실행** `npm --prefix client run test -- FinalCount motionForced` → PASS.
- [ ] **Step 6: Commit** `feat(D-336): 공용 마지막 3초 FinalCount — 10초 미만 턴은 세지 않음`

### Task 3: `TimeoutNotice` — 시간 초과 안내

**Files:**
- Create: `client/src/components/game/TimeoutNotice.tsx`
- Create: `client/src/components/game/TimeoutNotice.test.tsx`

**Interfaces:**
- Consumes: `FloatingNotice`(`components/notice/FloatingNotice.tsx`) — `tone`, `onClose`, `autoCloseMs`, `restartKey`.
- Produces:
  - `export type LastChance = 'lose' | 'out' | null`
  - `export function timeoutNoticeText(did: string, lastChance: LastChance): string`
  - `export function TimeoutNotice(props: { seq: number | null; did: string; lastChance: LastChance; onClose: () => void }): JSX.Element | null` — `seq === null` 이면 아무것도 그리지 않는다.

- [ ] **Step 1: 실패 테스트**
  - `text_without_last_chance` — `timeoutNoticeText('1장 먹었어요', null)` === `'시간이 지나 자동으로 1장 먹었어요'`.
  - `text_lose` — `('뒀어요','lose')` === `'시간이 지나 자동으로 뒀어요 — 한 번 더 넘기면 져요'`.
  - `text_out` — `('옮겼어요','out')` === `'시간이 지나 자동으로 옮겼어요 — 한 번 더 넘기면 빠져요'`.
  - `renders_warning_and_closes_after_6s` — 가짜 시계: 문구가 `#floating-notices` 층에 보이고 `NOTICE_AUTO_CLOSE_MS` 뒤 `onClose` 1번.
  - `restarts_close_timer_on_new_seq` — seq 1 로 4초 → seq 2 로 다시 렌더 → 4초 더: `onClose` 0번, 2초 더: 1번.
  - `renders_nothing_without_seq` — `seq: null` → 층이 비어 있음.
- [ ] **Step 2: 실행** `npm --prefix client run test -- TimeoutNotice` → FAIL.
- [ ] **Step 3: 구현** — `FloatingNotice tone="warning" restartKey={seq} onClose={onClose}` 안에 `timeoutNoticeText(did, lastChance)`.
- [ ] **Step 4: 실행** → PASS.
- [ ] **Step 5: Commit** `feat(D-336): 공용 시간 초과 안내 TimeoutNotice — 문구 표 하나`

### Task 4: 판 끝 제목·버튼 이름·승패음 — `matchEnd.ts`

**Files:**
- Create: `client/src/components/game/matchEnd.ts`
- Create: `client/src/components/game/matchEnd.test.ts`

**Interfaces:**
- Produces:
  - `export interface MatchEndView { spectator: boolean; draw: boolean; ranked: boolean; won: boolean; rank: number | null }` — `ranked` = 3인 이상 순위전(1:1·팀전은 false).
  - `export function matchEndTitle(v: MatchEndView): string`
  - `export type OutcomeCue = 'match.win' | 'match.lose' | 'match.draw'`
  - `export function matchOutcomeCue(v: MatchEndView): OutcomeCue | null`
  - `export const MATCH_END_BACK = '대기실로'`, `export const MATCH_END_EXIT = '나가기'`

- [ ] **Step 1: 실패 테스트(표 하나를 `it.each` 로)** — Global Constraints 의 제목·승패음 표 전 행 + :
  - `ranked_without_rank_says_match_over` — `{ranked:true, rank:null, won:false, draw:false, spectator:false}` → 제목 "판이 끝났어요", 소리 `null`.
  - `spectator_wins_over_everything` — `spectator:true, draw:true` → "판이 끝났어요", `null`.
  - `draw_wins_over_rank` — `ranked:true, rank:1, draw:true` → "비겼어요", `match.draw`.
- [ ] **Step 2: 실행** `npm --prefix client run test -- matchEnd` → FAIL.
- [ ] **Step 3: 구현** — 판정 순서: spectator → draw → ranked(rank 1 / N / null) → won.
- [ ] **Step 4: 실행** → PASS.
- [ ] **Step 5: Commit** `feat(D-336): 판 끝 제목·승패음 표 matchEndTitle·matchOutcomeCue`

### Task 5: 판 끝 붙잡기 — `useEndHold`

**Files:**
- Create: `client/src/components/game/useEndHold.ts`
- Create: `client/src/components/game/useEndHold.test.tsx`

**Interfaces:**
- Produces:
  - `export const END_HOLD_MAX_MS = 2000`
  - `export function useEndHold(resultArrived: boolean, holdMs: number): boolean` — 결과 카드를 지금 보여도 되면 true.

- [ ] **Step 1: 실패 테스트(가짜 시계, `renderHook`)**
  - `holds_then_shows_after_hold` — false 로 마운트 → true 로 바뀜: 즉시 false, `holdMs`(1200) 뒤 true.
  - `caps_hold_at_two_seconds` — holdMs 5000 → 2000ms 뒤 true.
  - `shows_immediately_when_result_was_already_there_at_mount` — true 로 마운트 → 바로 true.
  - `resets_when_result_goes_away` — true(보임) → false(다음 판) → 다시 true: 또 붙잡는다.
  - `zero_hold_is_immediate` — holdMs 0 → 바뀐 즉시 true.
- [ ] **Step 2: 실행** `npm --prefix client run test -- useEndHold` → FAIL.
- [ ] **Step 3: 구현** — 첫 렌더의 `resultArrived` 를 ref 로 기억해 "마운트 때 이미 결과"를 가른다, 타이머는 `Math.min(Math.max(holdMs, 0), END_HOLD_MAX_MS)`.
- [ ] **Step 4: 실행** → PASS.
- [ ] **Step 5: Commit** `feat(D-336): 판 끝 붙잡기 useEndHold — 마지막 수 연출 뒤 결과, 2초 상한`

### Task 6: 얏추를 `FinalCount` 로 옮기기

**Files:**
- Modify: `client/src/features/yacht/YachtTurnCountdown.tsx:65-112`(`YachtFinalCount` 를 공용 부품 감싸기로), `client/src/features/yacht/YachtFinalCount.test.tsx`(선택자 `.yt-final*` → `.game-final-count*`), `client/src/styles/parts/20-yacht-table.css:403-450`(`.yt-final*`·`yt-final-pop` 삭제), `client/src/styles/parts/17-responsive.css`(D-293 `.yt-final` 블록·짝 삭제 — Task 2 의 새 블록이 대신한다)

**Interfaces:**
- Consumes: Task 2 의 `FinalCount`, `FINAL_COUNT_SECONDS`, `resetFinalCount`.
- Produces: `YachtFinalCount({ turnSeconds, active, turnKey, animate })` 시그니처 그대로(`YachtTable.tsx:997` 무변경), `FINAL_COUNT_SECONDS`·`resetFinalCount` 는 공용 것을 다시 내보낸다(기존 import 유지).

- [ ] **Step 1: 테스트 선택자만 바꾸고 실행** `npm --prefix client run test -- YachtFinalCount` → FAIL(아직 `.yt-final`).
- [ ] **Step 2: 구현** — `YachtFinalCount` 는 `useTurnSecondsLeft(turnSeconds)` 와 `useYachtStore(s => s.result !== null)` 를 읽어 `<FinalCount seconds turnSeconds active turnKey ended animate />` 를 그린다. 얏추 색·크기는 지금 값이 공용 기본값과 같아 변수 덮어쓰기 불필요.
- [ ] **Step 3: 실행** `npm --prefix client run test -- yacht motionForced FinalCount` → PASS(얏추 기존 테스트 전부).
- [ ] **Step 4: 화면 확인** — 로컬에서 얏추 봇 판 휴대폰 390×844, 내 차례 마지막 3초 스크린샷 1장(크기·색이 이전과 같음).
- [ ] **Step 5: Commit** `refactor(D-336): 얏추 마지막 3초를 공용 FinalCount 로`

### Task 7: 전체 확인 · PR · main

- [ ] **Step 1:** `scripts/check.sh fast` → 통과.
- [ ] **Step 2:** `docs/plans/game-feel.md` §5 에 "1단계 완료(PR 번호)" 한 줄, `docs/implementation-status.md` 갱신 확인.
- [ ] **Step 3:** push → PR(`control/game-feel` → main) → CI 녹색 → main 병합(관제 규칙: 녹색이면 묻지 않고 병합) → 배포 확인.
- [ ] **Step 4:** 2단계 세션 4개 시작(spec §6 표 그대로, 각 세션 브리프에 D-번호·자기 파일 범위·공통 부품 이름 목록).
