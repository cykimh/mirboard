# 윷마당 — 열한 번째 게임 설계 (S0)

> 상태: S0·S1 승인(2026-12-02) · S2 서버 연결(D-348·D-349) · S3 클라(D-350) · **S4 공개 준비(D-351 — 기본 `AVAILABLE`, 되돌리기 `MIRBOARD_YUTMADANG_STATUS=COMING_SOON`)** · 작성 2026-12-02 · main 병합·운영 공개는 관제가 한다(이 세션은 PR 까지).
> 결정: D-344(채택·자원 예약) · D-345(룰 v1) · D-346(카드 v1). 룰 정본 `docs/rules-yutmadang.md`.
> 근거: 초안 페이지(전통 윷놀이 + Mirboard 원작 카드 16장, 2026-12-02 사용자 승인 — "이대로 진행, 수치는 봇 시뮬레이션 뒤") · 포트 계약
> `docs/game-port.md` · 선례 얏추(차례 전체 마감 D-183·흔들기 미리보기 D-268)·오목(2:2 `TEAM_MODE` D-176)·담바둑(단계 흐름 D-274~D-281)·
> 원카드(비공개 손패 이벤트 순번 없음 D-129).
>
> **베끼지 않는다.** 출발점은 사용자가 넣고 싶어 한 스팀의 상용 카드 윷놀이 게임이지만, 그 게임의 이름·증강 목록·문구·그림·카드 얻는 방식
> (정해진 라운드에 고르기)·투표·판정 같은 끼어들기는 쓰지 않는다. 그 게임 이름은 저장소 어디에도 적지 않는다(문서·코드·주석·문구).
> 바탕은 누구의 것도 아닌 전통 윷놀이, 카드 16장은 정월 대보름 민속에서 새로 지었다. 외부 에셋은 MIT·CC0·CC-BY 만, `CREDITS.md`.

## 0. 한눈에

| 항목 | 값 |
| --- | --- |
| 한 줄 | 전통 윷놀이(빽도·업기·잡기·지름길) + 내 차례에 쓰는 대보름 카드 16장, 손 2장 |
| 인원 | 개인전 2~4(기본 정원 4) · 2:2 팀전(편이 말 한 벌) · 봇 가능 |
| 말 | 2인 4 · 3~4인 3 · 2:2 편당 4 |
| 끝 | 개인전은 첫 완주자, 2:2 는 편의 말 4개 |
| 숨는 정보 | 손의 카드 이름·제시된 카드뿐(공개 뷰는 장수 + 장마다 갈래 — D-379) |
| 시간 | 차례 전체 마감 = 엔진 타이머(끔·30·45·60, 기본 45) · 시작 카드 고르기 20초 |
| 미리보기 | 윷 흔들기 `SHAKE` → 공개·순번 없음 `YUT_SHAKING`(얏추 D-268 모양) |
| 포트 확장 | **0건** 목표(메서드·`RoomOption` 상수·인프라 게임 이름 모두 0) |
| 판 길이 목표 | 20분 안쪽 — S1 시뮬레이션으로 확인, 넘치면 말 수를 사용자에게 다시 묻는다 |

### 0.1 예약한 이름·번호 (D-344)

| 자원 | 값 | 확인 |
| --- | --- | --- |
| 게임 ID(`gameType`) | `YUT_MADANG` | 저장소 grep `yut` 0건(2026-12-02) |
| 서버 패키지 | `com.mirboard.domain.game.yutmadang` | |
| 클라 | `client/src/features/yutmadang`, 게임판 `pages/gameTables` 지연 로딩 | |
| CSS | `client/src/styles/parts/31-yutmadang-table.css`, 접두 **`.ym-`** | 30 은 관제 몫(예약), `.ym-` 0건 |
| Flyway | **V27** `V27__yut_madang.sql`(매치 기록) | 지금 마지막 V26, 관제 쪽은 V 를 쓰지 않는다 |
| 결정 번호 | **D-344~D-359** | 관제는 D-331~D-343 |
| 공개 설정 | `mirboard.yutmadang.status` = `MIRBOARD_YUTMADANG_STATUS`, 공개 전까지 기본 `DISABLED` | 담바둑·낱말 온도와 같은 방식(setter `@Value`, 빈 값이면 기동 실패) |
| 문서 | `docs/rules-yutmadang.md` · `docs/plans/yutmadang.md` | |
| 화면 이름 | **윷마당** (사용자 결정 2026-12-02) | |

## 1. 포트 적합성 (`docs/game-port.md` 항목별)

| 포트 | 윷마당 | 선례 |
| --- | --- | --- |
| ① `apply` | `PICK_CARD`·`THROW`·`PICK_THROW`·`MOVE`·`USE_CARD`. 윷 가락은 어댑터가 넘긴 `Random` 으로 순수 엔진 안에서 | 얏추 `DiceRoller` |
| ② 상태 | `room:{id}:state` JSON 하나(§3). 손 카드도 상태 안 — 뷰 함수가 가른다(별도 손패 키 없음) | 낱말 온도·별자리 수판 |
| ③ 뷰 | `publicView` = 판·말·결과·장수·보호·장승·떠넘김, `privateView(seat)` = 내 손 + 내게 제시된 카드 | 원카드 |
| ④ 단계·대기 좌석 | `DRAFT` 는 아직 안 고른 **사람** 좌석(봇 제외 — 봇은 엔진 타이머), `PLAYING` 은 차례 좌석(사람이면) | 별자리 수판, 원카드 |
| ⑤ `advance`·`desert` | 끝은 엔진 안에서, 종료 이벤트 발행. `desert` → 2인·2:2 `MATCH_ENDED` / 3~4인 `MATCH_CONTINUES` / 끝난 판 `NOT_APPLICABLE` | 담바둑 |
| ⑥ 봇·타임아웃 | `botAction` = 정책(차례 안 액션 하나씩), `timeoutAction` = 멱등 마감 액션(실제 마감은 ⑦) | 얏추 |
| ⑦ 엔진 타이머 | 셋 중 가장 이른 것 — 카드 고르기 20초 · 차례 전체 마감(`turnStartedAt + turnSeconds`) · 봇 고르기 시각(DRAFT) | D-128·D-183 |
| ⑧ 미리보기 | `SHAKE{shaking, n}` → `YUT_SHAKING{seat, shaking, n}`(공개·순번 없음, 지금 던질 수 있는 좌석만) | 얏추 D-268 |
| 방 옵션 | `supportedRoomOptions = {TEAM_MODE, BOT_LEVEL}` — 둘 다 기존 상수(오목과 같은 조합 — `TEAMS` 라벨 옵션은 오목처럼 쓰지 않는다) | 오목 D-176 |
| 정의값 | `minPlayers 2`·`maxPlayers 4`·`capacityFor(SOLO)=4`·`playersToStart(SOLO)=2`·`TEAMS_2V2 → 4/4`·`defaultPlayers 4`·`turnSecondsChoices [0,30,45,60]`·`defaultTurnSeconds 45`·`turnLimitLabel "차례 제한"` | D-130·D-154·D-176·D-286 |
| 시작 | `GameStartingEvent` 리스너(라운드 스타터)가 선·제시 카드를 뽑아 첫 상태를 만든다 — 저장 뒤 판 시작 알림(D-329) | 모든 게임 |

- 봇 차례는 원카드·얏추처럼 인프라 봇 루프가 `botAction` 을 차례 안에서 여러 번 부른다(한 번에 액션 하나 — 던지기·고르기·옮기기).
- 2인 봇 판은 D-290(봇 한 명씩·정원 조절)로 화면에서 연다 — 담바둑 S0 의 갭은 이미 닫혔다.
- **왜 0건으로 되는가**: 새 요구는 "한 차례 여러 액션"(⑦ + `GameContext.turnSeconds` — 얏추가 이미 넓힘), "동시 고르기 단계"(④ 여러 대기 좌석 —
  티츄 Dealing·스컬킹 BIDDING 선례), "흔들기 보이기"(⑧ — 씨앗포·얏추)뿐이다. 모두 포트에 이미 있다.

## 2. 서버 구조 (2계층)

```
domain.game.yutmadang
├─ YutMadangGameDefinition     @Component — 카탈로그·옵션·시간 선언, 공개 상태 설정(DISABLED)
├─ YutMadangGameEngine         포트 어댑터 — 상태 저장, 뷰, 타이머 합성, 미리보기, 매치 종료 이벤트
├─ YutMadangEngine             순수 룰(저장소·시계·네트워크 없음 — 시각·Roller·Dealer 를 인자로)
├─ board/   Node·Route·Position·Board(길 표·꺾기·걸음)
├─ yut/     Sticks·YutResult·YutRoller
├─ card/    Card(16, 등급·때)·CardDealer(가중치·꼴찌)·CardEffects
├─ rules/   Movement(앞·뒤·꺾기·업기·잡기)·TurnFlow·Standings·TimeoutPlay
├─ state/   YutMadangState·Side·Piece·TurnState·Pending·Totem·PublicView·PrivateView (record, with*)
├─ action/  YutMadangAction(sealed)·RejectionReason
├─ event/   YutMadangEvent(sealed)·YutMadangMatchCompleted
├─ invariant/ YutMadangInvariantChecker
├─ bot/     YutMadangBotPolicy·BotView·BotLevel
├─ lifecycle/ YutMadangRoundStarter
└─ persistence/ StateStore·MatchRecorder(V27)·HeadToHead
```

- 인프라·공용 코드에 게임 이름 0: `ArchitectureBoundaryTest`(D-360) 통과가 S2 완료 조건(`grep -rn '윷' server/src/main/java/com/mirboard/infra` 0건도).

## 3. 상태 스케치

```
YutMadangState
  config      { mode: SOLO|TEAMS_2V2, seats, piecesPerSide, turnSeconds, botLevel }
  seats[]     { userId, bot, side, out, hand[≤2], offer[](제시 — 비공개), drafted }
  sides[]     { pieces[]: { state: HOME|BOARD|DONE, route, index, charmBy?, hiddenBy? } }
  totems[]    { node, seat, turnsLeft }
  phase       DRAFT | PLAYING | ENDED
  phaseStartedAt, firstSeat
  turn        { seat, no, startedAt, throwsLeft, results[], thrown, movedSinceThrow, cardUsed, bokTaken,
                jwibul(쥐불놀이 켜짐), pending?: { kind: OGOKBAP{results[2]} | BOK{options[2]} } }
  handover?   { toSeat, result }   더위팔기 떠넘김
  botPlan[]   { seat, at }          DRAFT 의 봇 고르기 시각
  log         끝난 판 요약·카드 쓰임 통계(기록용)
  endReason?, standings?
```

- JSON 으로 영속되는 record — 필드를 더할 때 compact constructor 에서 null 정규화.
- 크기: 4인 기준 수 KB. 이벤트 로그는 상태에 쌓지 않는다(통계 카운터만).

## 4. 차례 흐름 (서버)

```
TURN_STARTED (만료: 부적 떼기 → 숨김 풀기 → 장승 줄이기)
  │ USE_CARD(던지기 전)? ── 효과
  ▼
THROW ×N  (윷·모·쥐불 걸·잡기 → throwsLeft+1, 떠넘김이면 첫 결과 고정, 오곡밥이면 PICK_THROW)
  ▼
throwsLeft == 0 ─ USE_CARD(더위팔기)? / MOVE{…, card?}(연날리기·지름길 열쇠·참먹이)
  ▼
MOVE ×k  (잡기 → throwsLeft+1 → 다시 THROW, 복 칸 → pending BOK → PICK_CARD)
  ▼
results 빔 & throwsLeft 0 & pending 없음 → 다음 좌석  /  편 말 모두 났음 → ENDED
```

- 마감(⑦)은 `turn.startedAt + turnSeconds` — 액션마다 다시 세지 않는다. 마감이면 `onTimer` 가 `TimeoutPlay`(룰 §11)로 차례를 끝까지 둔다.
- 봇: 차례 좌석이 봇이면 `pendingSeats` 에 그 좌석을 넣어 인프라 봇 루프가 액션을 하나씩 받는다(얏추와 같다). DRAFT 의 봇은 엔진 타이머.

## 5. 봇 (S2)

- 방 옵션 `BOT_LEVEL`. 공개 정보 + 자기 손만 담은 `YutMadangBotView`. 결정적(`random` 미사용 — 동점은 상태 해시).
- 이동 평가 = 진행(나기까지 걸음 감소) + 잡기 가치(잡힌 말의 진행) + 업기 + 지름길 진입 + 위험(상대 말뭉치 뒤 1~5칸 안에 서면 그 거리의 윷 확률 × 내 말 가치)
  − 참먹이 앞 맴돌기. 쉬움 = 진행·잡기만, 보통 = 위험까지, 어려움 = 남은 결과 순서 조합 전수(결과 ≤ 4 — 순열 24) + 카드 쓰기 판단.
- 카드 정책: 카드마다 "쓸 만한 때" 규칙(예: 부적 — 위험 큰 말뭉치가 있을 때, 줄다리기 — 나기까지 걸음이 가장 적은 상대 말뭉치, 참먹이 — 쓸 수 있으면 곧바로).
  쉬움은 카드를 무작위 시점에, 보통·어려움은 규칙대로.
- 정책 예외·비합법 수 → ERROR 로그 후 시간 초과 수(보통 액션 꼴, D-118).
- 시뮬레이션 통계(S1): 카드별 승률·판 길이 → 가중치·수치 조정.

## 6. Flyway V27 (`V27__yut_madang.sql`) — S2

- `yut_madang_match_results`(모드·좌석 수·끝 사유·차례 수·판 요약 JSON), `yut_madang_match_participants`(좌석·편·순위·난 말·남은 걸음·
  쓴 카드 수·승·탈주). `users` 무변경. 레이팅은 윷마당 하나(`game_type='YUT_MADANG'`) — 개인전·팀전을 나누지 않는다.
- ELO: 개인전 `freeForAllDeltas`(1위 승·나머지 순위), 2:2 `matchDeltas`(팀 평균) — 통합 레이팅(D-305)·참가 점수(D-301)·봇 1/4(D-299)는 기록기 공통 경로.
- 상대 전적(`HeadToHeadSource`): 개인전은 순위, 2:2 는 상대 편만.

## 7. 클라 설계 (S3 — 시각 디자인·효과음은 Fable 5.2)

- `features/yutmadang/`: `yutMadangStore`(순수 리듀서, `lastSeq` 없음) · `yutMadangSink`(모듈 상수 `RoomEventSink`, 메서드마다 `getState()`) ·
  `YutMadangTable`(자기 소켓 소유) · `tutorial/`(`gameTutorials.ts` 에 한 줄) · 게임판은 `pages/gameTables` 지연 로딩.
- 화면(휴대폰 390×844 우선): 위 좌석 띠(편 색·남은 말·손 장수·차례) → **내 손 카드 2장**(D-385 — 윷판 바로 위 한 줄, 쓸 수 있으면 흔들림·빛 + 카드 위 [쓰기],
  카드를 누르면 설명 창) → 가운데 **윷판**(29칸, 정사각, 말뭉치는 겹친 말 + 숫자 배지, 같이 선 칸은
  나란히) → 아래 **멍석**(윷가락 넷 + [던지기] 꾹 눌러 흔들며 힘 모으기 — D-382, 나온 결과 칩 줄).
- 옮기기: 결과 칩을 고르면 서버가 보낸 "갈 수 있는 곳"(공개 뷰 `moves` — 말마다 결과별 도착 칸)을 판에 표시, 말을 누르면 `MOVE`. 클라는 길을 계산하지 않는다.
- 테마 후보 "대보름 마당": 멍석 결·한지 판·먹선, 편 색은 색 + 모양(색약). 정확한 시각 언어는 Fable 5.2 가 정한다.
- 소리: `tableSfx` 톤(D-271) — 가락 흔들기·떨어짐(결과별)·말 놓기·업기·잡기·남·카드 쓰기·복 칸. 연출은 이 세션이 받은 이벤트에만.
- CSS: `31-yutmadang-table.css`, 접두 `.ym-`, 공용 클래스 재정의 금지, 스코프에서 `box-sizing` 명시, 반응형은 `17-responsive.css` 의 `.ym-` 블록,
  동작 줄이기는 `:root:not(.motion-forced)` + `:root.motion-off` 짝(D-291), 글꼴 지정 없음, 게임판 글자 선택 막기는 공용(D-292).
- 튜토리얼(자동 노출 없음, D-154): 6~7장 — 목표 / 윷 결과와 빽도 / 업기·잡기·한 번 더 / 지름길 / 카드 얻기 / 카드 쓰기 / (2:2) 편.
- 경고·오류는 `FloatingNotice`(D-269), 버튼 뒤 짧은 안내는 토스트(D-157). 연출 여부는 `cardAnimStore`(D-291).

**S3 결과(D-350)** — 위 설계대로 붙였다. 달라진 것·덧붙인 것만:
- 조작은 "결과 칩 고르기"가 아니라 **말 먼저 → 판에 뜬 도착 표시**(결과 이름·카드 이름이 적힌 알약, 나기는 참먹이 아래 띠). 같은 칸으로 가는 결과는 한 표시로 묶는다.
- 서버가 진행 중 전이마다 공개 `TURN_OPTIONS`·비공개 `CARD_OPTIONS` 를 싣는다 — 클라는 길·카드 대상을 계산하지 않는다(S2 리뷰 지적과 같은 고침).
- 테마 "대보름 마당"(Fable 5.2): 방은 보름달, 복 칸은 꽃 무늬, 편 말은 색 + 모양(●▲■★), 윷가락은 등(나무)·배(X 무늬)·빽도 가락 붉은 띠, 카드 16종 인라인 SVG 문양.
  소리는 `tableSfx` 에 `yut.shake`·`yut.land`(결과마다 다른 가락)·`piece.step`·`piece.stack`·`piece.capture`·`piece.home`·`piece.finish`·`card.use`·`bok.open`, 이벤트 → 소리 표는 `yutMadangSfx.ts` 머리 주석.
- 공용 부품: 게임판 등록 `boardLazy`·튜토리얼 로더(D-360·D-363), 멈춘 차례 복구 `turnClock.useStaleTurnRecovery`, 마지막 3초 `FinalCount`, 판 끝 `useEndHold`·결과 표(D-336), 탭 제목 알림 `useTurnTitleAlert`(D-332). 메인 묶음은 "가볍게 한 판".
- 남은 아쉬움(S4 시험판에서 볼 것): 장승 대상 고르기 때 빈 칸 표시가 많다, 부적·숨바꼭질·장승이 선 판·잡기 연출·900px 2단은 스크린샷으로 아직 못 봤다, 소리는 합성 테스트만.

**D-370(사용자 요청)** — 판 위치 고정: 좌석 카드 높이 고정(차례 시계는 이름 줄 오른쪽 고정 자리), 머리 줄·안내 줄 한 줄, 멍석은 가락 칸 + 결과 줄 | 버튼 자리(높이 고정),
내 손은 늘 두 칸(빈 칸 자리표시·설명 세 줄). 윷가락 1.5배·던지기 연출(솟아 돌고 떨어져 튀고 도장 쾅, 윷·모 빛 번짐·불티, 답 기다리는 동안 들린 가락) —
박자 상수는 `YutSticks`(`YUT_LAND_MS` 등), 소리 박자 맞추기는 D-371.

**D-382·D-383(사용자 요청, `control/yut-feel`)** — [던지기]를 꾹 누르면 버튼 위에 **힘 게이지**(0→1→0, 한 왕복 1.4초, 0.8 이상 "낙 위험" 빨간 띠 —
`YutMadangTable.gaugeAt`)가 오가고 떼는 순간의 값으로 `THROW{power}`(톡은 power 없음). 게이지는 인라인 값이라 연출 끄기에도 움직인다. 누르는 동안의 흔들림은
`YutSticks.shakeOffset`(가락마다 다른 진폭·주기·가끔 툭, 힘이 클수록 세게)을 프레임마다, 받은 `power` 는 솟는 높이·도는 양·공중 쏠림만 키운다(D-377 패턴·박자 불변).
`YUT_NAK` 은 순번으로 고른 가락 하나가 멍석 밖으로 튕겨 나가고 빨간 "낙!" 도장·`yut.nak`·상태 줄 "낙! 던지기 하나를 잃었어요". 윷가락은 등 원통 음영·배 나뭇결·
양 끝 단면·옆면(그라데이션 id 는 `useId`). 내 손의 카드는 쓸 수 있게 되는 순간 한 번 흔들리고 은은하게 빛나며 "지금!" 표(D-383, 내 차례만).

**D-385(사용자 요청, `control/yut-hand-top`)** — 내 카드 줄을 좌석 띠 바로 아래·윷판 위로(휴대폰도 한 줄 두 칸, 칸 높이 56px 고정). 쓸 수 있는 카드는 카드 위 큰
[쓰기](42px — 설명 창 없이 바로: 대상 없음 → `USE_CARD`, 대상 카드 → 대상 고르기, 옮길 때 카드 → **들기** `holding`: 그 카드로 갈 수 있는 말만 빛나고 말을 누르면
그 카드의 갈 곳만 — 서버 `cardMoves` 만), 설명 창의 [쓰기]와 같은 `pickCard` 한 경로. 대상 고르기·들기 동안 카드 줄 자리에 안내 띠("줄다리기 — 당길 상대 말을 누르세요"
+ [그만]) — 판을 가리지 않게 판이 아닌 카드 줄을 덮는다. 쓸 수 있게 되는 순간 칸 전체가 크게 한 번 흔들리고 칸 테두리 빛 맥박, 카드 줄과 판 사이에 "카드를 쓸 수 있어요!" 띠
(3초 뒤 작아짐), `card.again` 한 번(같은 차례·던진 수·창이면 다시 안 울림, 0.35초 뒤)·진동 덤. "지금!" 표는 [쓰기]가 대신한다.

## 8. 단계 (Phase Gate — 단계마다 PR 하나, `scripts/check.sh fast`·CI 녹색, 병합은 관제)

| 단계 | 하는 일 | 완료 조건 |
| --- | --- | --- |
| **S0** 룰·설계 | 이 문서·룰 정본·D-344~D-346 | 사용자 승인 |
| **S1** 순수 엔진 | `board`·`yut`·`card`·`rules`·`state`·`action`·`event`·`invariant` + 단순 봇(시뮬레이션용) + 시뮬레이션 | 룰 §17 불변식·경계 사례 · 2·3·4인·2:2 각 2,000판 완주 · `server/build/yutmadang-sim-stats.txt`(판 길이·카드 승률) · 수치 조정 결정(D-347) · Docker 없이 |
| **S2** 서버 연결 | 어댑터(뷰·타이머·미리보기·`desert`)·스타터·정의(`DISABLED`)·봇 3단계·기록기 V27·상대 전적 | 인프라 grep 0·포트 변경 0·새 `RoomOption` 0 · 은닉 직렬화 테스트 · 봇 판 완주 IT(2·4인·2:2) · 기록 실패 격리 · 봇 강도 표 · `stomp-protocol`·`redis-keys`·`deploy` 갱신 |
| **S3** 클라 | §7 전부(시각·소리 Fable 5.2) | vitest(스토어·튜토리얼·CSS 네임스페이스·`gameTutorials.test`) · e2e 봇 판 끝까지 · 스크린샷 390×844(라이트·다크) · 동작 줄이기 짝 검사 |
| **S4** 공개 준비 | 기본 `AVAILABLE` 로 바꾸는 PR(배포는 관제·사용자 허락 뒤) | README·case-study·implementation-status·CLAUDE.md 수치 · 되돌리기 `MIRBOARD_YUTMADANG_STATUS` 문서화 |

- 결정 번호 예정: S1 D-347 · S2 D-348·D-349 · S3 D-350 · S4 D-351, 남는 번호(~D-359)는 리뷰 보정용.
- **S1 결과(D-347)**: 구조는 §2 그대로이되 `rules/` 는 한 작업대 `Table`(전이 전부)로 모았다 — 카드 효과가 이동·잡기·차례 흐름과 얽혀 파일을 나누면 상태를
  주고받는 코드가 더 많아졌다. 합법 수는 후보를 만들어 실제로 적용해 보고 거른다(`YutMadangEngine.legalActions` — 카드 대상까지 정확, 판이 작아 비용이 작다).
  판 길이·카드 표는 룰 §17.1. 말 수·가중치 그대로, 어려움 봇 보강은 S2.
- **S2 결과(D-348·D-349)**: §1 표 그대로 붙었다 — 포트 변경 0·인프라 grep 0·새 `RoomOption` 0·새 Redis 키 0, 시작 이벤트 없음(resync). 봇 좌석 판별은
  스타터가 `BotUserRegistry` 로(시작 고르기의 봇 시각 때문에 상태에 `bot` 을 적는다). 어려움 봇 보강은 효과가 없어 걷었다(D-349 — 운의 천장).
  Docker 테스트: 서버 경로 6건·기록기 3건, Docker 없이: 정의 4·어댑터 6·기록 실패 격리 1.

## 9. 위험

| # | 위험 | 대응 |
| --- | --- | --- |
| R1 | 판이 길다(3~4인, 카드 고르기·흔들기 연출) | S1 판 길이 통계, 차례 마감 45초, 복 칸 카드 한 차례 1번 — 넘치면 말 수를 다시 묻는다 |
| R2 | 카드 하나가 판을 쥔다(강강술래·고싸움·참먹이) | 카드별 승률 표로 가중치·수치 조정(D-347) |
| R3 | 카드 상호작용 빈칸(부적 + 고싸움, 숨바꼭질 + 강강술래 …) | 룰 §6·§9 에 정본으로 닫고 경계 사례 테스트, 불변식 검사기 |
| R4 | 한 차례 액션이 많아 `BUSY`(방 락) | 클라는 응답 전 다음 액션을 보내지 않음·`BUSY` 한 번 재전송(얏추와 같다) |
| R5 | 2:2 에서 팀원 차례에 내 말이 움직임 — 헷갈림 | 편 색으로 말 표시, 좌석 띠에 "우리 편" |
| R6 | 상용 게임과 닮아 보임 | 이름·카드·문구·카드 얻는 방식 모두 다르게(초안 비교표), 저장소에 그 게임 이름 0건을 S3·S4 완료 조건에 |
| R7 | 손 카드 누출 | 공개 뷰 타입 분리 + 직렬화 은닉 테스트(S2), 제시된 카드는 고른 뒤에도 비공개 |
