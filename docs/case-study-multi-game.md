# 케이스 스터디 — 두 번째 게임을 붙이기까지

티츄 하나만 돌아가던 시점, 인프라 **10개 파일**이 티츄를 직접 알고 있었습니다.
포트를 뽑고 두 번째 게임(스컬킹)을 붙였더니 REST/WS 컨트롤러·스케줄러·브로드캐스터·로비는
한 줄도 바뀌지 않았고, 인프라 변경은 **포트 계약 확장 1건**뿐이었습니다.

그 1건이 이 글의 주제입니다. 추상이 어디서 샜는지 말할 수 있다는 것이 "처음부터 완벽했다"
보다 강한 증거라고 봅니다.

> 검증 손잡이: `grep -rn skullking server/src/main/java/com/mirboard/infra/` → **0건**

각 절은 `문제 / 후보 / 선택 / 배제 논거 / 대가` 로 쪼개고, 끝에 `코드·테스트·결정` 앵커를
답니다. 한 절만 읽은 사람도 그 자리에서 검증할 수 있게 하려는 것입니다.

---

## §0 출발점 — 문서가 코드보다 앞서 있었다

D-06/D-11 은 1일차에 *"새 게임 = 패키지 + `GameDefinition` Bean 등록"* 을 약속했습니다.
D-97 에서 실제로 재보니 그건 **카탈로그(`GET /api/games`)까지만 사실**이었습니다.

| 문서의 주장 | 실측 |
| --- | --- |
| `GameEngine`·`GameAction`·`GameEvent` 가 포트다 | 메서드 **0개** 빈 마커 |
| `GameDefinition.newEngine()` 으로 엔진을 얻는다 | 호출부 **0건** — 죽은 코드 |
| 인프라는 게임을 모른다 | infra **10파일**이 티츄를 직접 참조 |

이 절의 값은 기술이 아니라 태도입니다 — **설계 문서가 틀렸다는 걸 자기 손으로 측정해
적었습니다.** `game-port.md` 는 "CLAUDE.md 의 그 문구가 언제부터 참이 되는가"까지
못박아 뒀습니다.

`코드:` `domain/game/core/GameDefinition.java` · `문서:` [game-port.md](game-port.md) §0 ·
`결정:` D-06 · D-11 · D-97

---

## §1 종이에서 표면을 확정한다 (코드 변경 0)

**문제** — 포트를 잘못 잡으면 두 게임을 다 고쳐야 합니다.

**후보** — (a) 지금 바로 일반화 (b) 두 번째 게임을 짜면서 동시에 추출
(c) 종이에서 표면 확정 → 동작 무변경 추출 → 그다음 게임

**선택** — (c). D-97 은 산출물이 문서뿐인 결정입니다(커밋 제목에 "코드 0" 명시).

**배제 논거** — (b) 는 리팩터에 룰 변경이 섞여 이후 회귀의 원인 분리가 불가능해집니다.

표면을 **두 번째가 아니라 세 번째 게임 기준으로** 잡은 것이 이 절의 핵심입니다.
`game-port.md` §1 표에는 "요트가 깨는 지점" 열이 있습니다. 거기서 나온 판단 셋:

1. **팀을 포트에서 뺀다** — 티츄는 2:2 고정이지만 스컬킹·요트는 개인전입니다. 점수를
   `Map<Team,Integer>` 가 아니라 좌석별 `Map<Integer,Integer>` 로 다루고, 팀 합산은 티츄
   내부 관심사로 내렸습니다.
2. **`privateView` 는 Optional** — 요트에는 손패가 없습니다. State Hiding 은 "비공개가
   있으면 반드시 본인 큐로만"이지 "반드시 비공개가 있다"가 아닙니다.
3. **매치 종료 판정을 엔진이 소유** — 티츄 1000점 / 스컬킹 10라운드 고정 / 요트 12칸.
   종료 조건이 전부 달라 인프라가 알면 안 됩니다.

**대가** — 코드가 한 줄도 나오지 않은 커밋 하나를 감수했습니다.

`문서:` [game-port.md](game-port.md) §1 · `결정:` D-97

---

## §2 추출 — 티츄를 포트 뒤로, 룰은 한 줄도 안 고치고

D-98 / 머지 `34c0ec7`. `server/src` 27파일 +1,229/−403, 서버 412건 전량 그린.

**① 2계층 분리의 근거는 아키텍처가 아니라 피드백 루프였습니다.** 순수 `TichuEngine`(539줄,
저장소 없음)과 포트 어댑터 `TichuGameEngine`(323줄)을 합치면 룰 단위 테스트가 Redis 를
끌고 옵니다. 이 분리가 나중에 값을 냅니다(§3 마지막 줄).

**② 인프라의 유일한 진입점** — `GameEngineProvider.forRoom(room)` →
`GameRegistry.require(gameType).newEngine(ctx)`. 죽어 있던 `newEngine()` 이 드디어 호출부를
갖습니다.

**③ 종이 설계에서 구현이 고친 3곳:**

| 설계(D-97) | 구현(D-98) | 이유 |
| --- | --- | --- |
| `isMatchOver(state, MatchProgress)` | `isMatchOver()` 무인자 | 티츄 매치 상태는 팀 점수 + MVP 기여도라 게임 중립 타입으로 무손실 표현이 안 됨 |
| `pendingSeat` 단수 | `pendingSeats` 복수 | 단수면 Dealing/Passing 에서 봇이 사람 좌석의 선언을 기다리며 멈춤 |
| `initialState(seatCount, seed)` | 미채택 | 호출부가 0건이 될 메서드였고, 그게 정확히 D-97 이 `newEngine` 에서 지적한 실패 모드 |

**④ 정직 항목 둘** — Spring Framework 7 의 STOMP 컨버터가 Jackson 3 기반이라 Jackson 2
`JsonNode` 를 `@Payload` 로 받지 못했습니다(`MessageConversionException` 실측). `Map<String,
Object>` 로 우회했고, 부수 효과로 액션 역직렬화와 Redis 직렬화가 같은 매퍼를 쓰게 됐습니다.
그리고 유일한 동작 변경(존재하지 않는 방 rematch 가 409 → 404)을 스스로 기록했습니다.

**결과** — infra → `domain.game.tichu` 의존이 **10파일 → 1파일**. 잔여 1파일의 이유도
적어 뒀습니다: 칩 정산은 "어느 팀이 이겼는가"에 묶여 있어, 방금 포트에서 뺀 팀 개념을
도로 끌어올려야 합니다.

`코드:` `domain/game/core/GameEngine.java`(149줄 — 스컬킹을 붙인 시점(D-102), D-131 기준 184줄은 §8) · `infra/ws/GameEngineProvider.java` ·
`테스트:` `TichuGameEngine*Test` · `결정:` D-98

---

## §3 두 번째 게임 — 명세부터, 그리고 Docker 없이

S3(D-100) 룰 명세 → S4(D-101) 순수 엔진.

**① 명세가 침묵할 때 무엇을 하는가.** 원문(집단 편집 위키, 2021년판에서 최대 인원 6→8)이
답하지 않는 **20건**을 "확정 + 원문 근거" 표로 남겼습니다([rules-skullking.md](rules-skullking.md) §13).
하나만 인용하면 — 0예측 실패 시 일반칙(차이 × 10)과 특칙(라운드 × 10)이 문면상 **둘 다**
적용되는데 원문에 우선순위가 없습니다. "더 좁은 조건이 우선하고, **합산은 어느 문장으로도
지지되지 않으므로 배제**"로 확정했습니다.

해석이 갈리면 숫자가 갈리는 두 지점은 **판별 테스트**로 못박았습니다 —
`라운드 3, bid=0, won=1 → −30`(일반칙 해석이면 −10),
`3자 트릭 인어 승 = 40점`(포함 기준 해석이면 90점).

출처 신뢰도 경고도 문서 머리에 스스로 달았습니다.

**② 비추이적 순환을 6단 사다리로.** 해적 > 인어 > 스컬킹 > 해적 은 3자 순환이라
`Comparator` 로 표현할 수 없고, "셋 다 나오면 인어" 예외가 얹힙니다.

```java
private record Rung(Predicate<Context> applies, ToIntFunction<Context> pick) {}
```

`LADDER` 6단은 `스컬킹&인어 → 인어` / `스컬킹` / `해적` / `인어` / `색상` / `전부 탈출`.
백미는 **동점 처리를 분기로 두지 않은 것**입니다 — 모든 단의 selector 가 `firstOfKind` 라
"승자 종류가 정해진 뒤 그 종류를 먼저 낸 사람"이 공짜로 성립합니다. 검증은 스컬킹·해적·인어
존재 여부 **8조합 전수 대조**입니다.

**③ 검증 자체를 검증했습니다.** 안 터지는 체커는 아무것도 보장하지 않습니다.
`SkullKingInvariantChecker` 를 통과 케이스뿐 아니라 **고의로 위반시킨 상태 8건**
(+ 오탐 방지 통과 2건)으로 검출 능력 자체를 테스트했습니다.

**여기 한 줄만 숫자를 씁니다** — 서버 테스트 **2849건 중 2466건(87%)이 Docker 불필요**합니다(D-386 시점 2026-12-09, 부록 (6) — D-351 시점 2832건 중 2444건, D-360 시점 2770건 중 2391건, D-223 시점 1971건 중 1690건, 같은 86%).
자랑이 아니라 §2 의 2계층 분리가 값을 냈다는 인과 증거입니다.

`코드:` `skullking/trick/TrickResolver.java` · `skullking/invariant/SkullKingInvariantChecker.java` ·
`테스트:` `TrickResolverTest`(8조합 전수) · `DealerTest`(2~8인 × 1~10R 전수 70건) ·
`결정:` D-100 · D-101

---

## §4 계약이 새는 곳 — 정확히 한 군데

**문제** — 스컬킹은 개인전이라 티츄식 탈주 처리(D-75, 상대팀 승리로 즉시 종료)를 옮길 수
없습니다.

**후보** — (a) 좌석 즉시 제거 (b) 라운드 경계에서 좌석 축소 (c) 매치 무효
(d) 유령 좌석 + 자동조종

**선택** — (d). 좌석을 지우지 않고 `desertedSeats` 표식만 남긴 뒤, 엔진이 그 좌석의 차례를
대신 둡니다(미제출 예측 0 고정, 카드는 최약수 전순서, 티그리스는 탈출 선언 —
`timeoutAction` 과 정책 공유).

**배제 논거** (이 절의 본론) — `seatCount` 가 트릭 완성 판정(`played.size() >= seatCount`)·
턴 모듈러 산술·카드 보존 불변식(`handSize × seatCount`)·좌석==인덱스 전제에 **동시에**
묶여 있습니다. 좌석을 빼는 순간 조용한 오판정 표면이 코드 전역에 생깁니다. 유령은 정상
`apply` 경로만 타므로 판정 로직·불변식 체커·기존 테스트가 전부 무변경입니다.

**대가** — 사용 계약이 하나 늘었습니다. 사람 액션 뒤와 라운드 시작 뒤에 유령 차례를
드레인해야 합니다. `applyAndDrain`/`startRoundAndDrain` 이 이를 봉인하고, 2-인자 불변식
체커가 "탈주 좌석이 대기 좌석에 남아 있지 않다"로 누락을 검출합니다.

### 그리고 이 룰 결정이 포트 계약을 바꿨다

`boolean desert(...)` 는 "매치를 강제 종료했는가"라는 2치라서 "남은 사람끼리 계속"을
표현할 수 없었습니다. 3치로 확장했습니다:

```java
enum DesertOutcome { NOT_APPLICABLE, MATCH_CONTINUES, MATCH_ENDED }
```

인프라 쪽 변화는 `DesertionService` 한 곳입니다 — `MATCH_ENDED` 면 기존대로 방을
FINISHED 로, `MATCH_CONTINUES` 면 방을 IN_GAME 으로 유지한 채 봇/타임아웃만 재무장합니다
(락 해제 후 실행 — `BotScheduler` 는 호출자가 락을 쥐지 않은 상태를 요구합니다).

**티츄만 있을 때 이 계약은 완벽해 보였습니다.**

`코드:` `SkullKingEngine.java`(desert/applyAndDrain/startRoundAndDrain) ·
`infra/ws/DesertionService.java` · `테스트:` `SkullKingDesertionTest`(탈주 포함 풀매치 완주) ·
`결정:` D-104 · D-102

---

## §5 붙였을 때 실제로 뭐가 바뀌었나

`git diff --name-status 725a9ad^ 7ab7171 -- server/src/main/java`

**신규 6** — 전부 `domain/game/skullking/*`: `SkullKingGameDefinition`,
`SkullKingGameEngine`, `lifecycle/SkullKingRoundStarter`, `persistence/SkullKingMatchStateStore`,
`persistence/SkullKingStateStore`, `state/SkullKingStateMapper`

**수정 5**

| 파일 | 변경 | 성격 |
| --- | --- | --- |
| `core/GameEngine.java` | +19/−4 | 포트 계약 3치화 |
| `infra/ws/DesertionService.java` | +32/−7 | **인프라 유일** |
| `lobby/auth/BotUserRegistry.java` | +14/−11 | 시드 봇 4→8 (8인 방을 못 채우던 제약은 티츄 4인에선 도달 불가였다) |
| `tichu/TichuGameEngine.java` | +3/−3 | 새 enum 반환 |
| `skullking/card/SkullCard.java` | +3/−5 | skullking 내부 |

**안 바뀐 것을 같은 비중으로 적습니다** — `GameStompController` · `GameEventBroadcaster` ·
`BotScheduler` · `TurnTimeoutScheduler` · `RoomController`(resync) · `MatchProgressService` ·
로비 전체 · Lua 스크립트 9개 · STOMP 목적지.

결정타 두 줄:

- `grep -rniE 'skullking' server/src/main/java/com/mirboard/infra` → **0건**.
  인프라가 두 번째 게임의 이름을 어디서도 모릅니다.
- infra 의 티츄 참조는 **10파일 → 6파일 11행**, 그중 실코드는 **2파일 6행**뿐입니다 —
  `RoomChipService`(문서화된 예외)와 `MirboardMetrics`(`.tag("gameType","TICHU")` —
  **문서화되지 않은 잔재**). 나머지 4파일은 "왜 이렇게 됐는지"를 적은 javadoc 입니다.

규모 대비로 보면, 포트 `domain/game/core` 전체 390줄(그중 `GameEngine.java` 149줄) 뒤에
티츄 4,042줄과 스컬킹 2,919줄이 꽂혀 있습니다.

`검증:` 아래 §부록 명령 · `결정:` D-102

---

## §6 클라이언트에도 같은 수술

D-103 / 머지 `95b4bc6`. 29파일 **+3,583/−62** — 기존 코드 수정이 62줄뿐입니다.

**문제** — `useStompRoom` 이 `useTichuStore` 를 하드코딩(import + 셀렉터 6개 + 비공개 큐
3분기)하고 있어 두 번째 게임의 이벤트를 받을 자리가 없었습니다.

**선택** — 훅의 이름·위치·반환을 그대로 두고 **입력만** `RoomEventSink` 주입으로 확장.
훅은 게임 스토어를 import 하지 않고, 게임별 sink 파일이 스토어에 꽂습니다.

**배제 논거** — 대안은 `useRoomSocket` 을 새로 추출하고 `useStompRoom` 을 티츄 전용
어댑터로 남기는 것이었습니다. 두 안의 메커니즘은 같지만 **옮기는 코드량이 다릅니다**.
그리고 기존 `GameTable.test` 가 `useStompRoom` 을 인자 무시 팩토리로 모킹하고 있어서
**이 수술은 기존 144건이 검증해주지 못합니다** — 즉 옮긴 줄 수가 곧 미검증 위험량이고,
적은 쪽이 옳습니다. 부족한 안전망은 신규 테스트 2종으로 메웠습니다.

**대가** — 훅이 sink 를 ref 로 잡아 effect 의존성에서 빼기 때문에 stale closure 위험이
생깁니다. "sink 는 모듈 상수 + 각 메서드는 호출 시점에 `getState()`" 를 규약으로 못박고
주석에 이유를 적었습니다.

`grep -rn 'tichu|skullking' client/src/ws/useStompRoom.ts` → **0건**.

`코드:` `client/src/ws/roomEventSink.ts` · `client/src/ws/useStompRoom.ts` ·
`테스트:` `useStompRoom.sink.test.tsx` · `tichuRoomSink.test.ts` · `결정:` D-103

---

## §7 남은 것 — 스스로 공개하는 부채

포트가 **완성됐다고 주장하지 않습니다.** 세 번째 게임 원카드가 붙어(§8 — D-131 공개) 검증한 게임이 셋이 됐을 뿐입니다.
원래 후보였던 요트는 `game-port.md` §4 가 "종이 통과도 남은 과제"로 적어 둔 채 뒤로 밀렸습니다.

- ~~**`MirboardMetrics:33` 의 `.tag("gameType","TICHU")` 하드코딩**~~ — §5 에서 실코드 잔여를
  "2파일"이라고 쓴 이유입니다. 칩 정산과 달리 이건 문서화된 예외가 아니라 잔재였습니다.
  *해소(D-107): 메트릭이 게임 id 를 태그로 받는다.*
- ~~**스컬킹 매치 결과·ELO 미영속**~~ — `users.rating` 을 게임별로 나눌지가 선행 결정(D-02
  스키마 원칙과 충돌)이라 의도적으로 보류했습니다. *해소(D-115): 게임별 전적·레이팅 테이블
  `user_game_stats`.*
- **끊김 유예(120s) 구간의 정지** — 탈주 확정 전이라 유령 자동조종이 켜지지 않습니다.
- ~~**seq 판정 중복**~~ — `tichuStore` 분리가 이월(D-95)이라 판정 로직 ~40줄이 두 스토어에
  중복돼 있었습니다. *해소(D-124): 판정은 `useStompRoom` 의 `judgeSeq` 한 곳에서 하고, 두
  스토어는 순번을 모르는 순수 리듀서가 됐습니다.*

---

## §8 세 번째 게임 — 시간이 흐르는 게임 (원카드, D-123~D-131)

**문제** — 원카드의 "원카드!/잡기!"는 **아무도 행동하지 않아도** 상태가 바뀝니다. 1장 남은 순간 서버가 경쟁 창을 열고,
봇은 추첨한 반응 시간에 누르고, 아무도 안 누르면 창이 저절로 닫힙니다. 포트는 "누가 행동하면 상태가 바뀐다"만 말할 수
있었습니다 — 시간은 인프라(턴 타임아웃)의 것이었고, 게임은 `timeoutAction` 으로 "무엇을"만 답했습니다.

**후보와 배제**

- 시스템 전이를 액션(`CloseRace`)으로 — 액션 계층은 클라 JSON 에서 역직렬화되므로 **클라가 창 닫기를 위조**할 수 있다.
- 게임이 자기 스케줄러를 소유 — 인프라를 우회해 다중 인스턴스 인계(D-96 데드라인 큐)·세대 가드·IN_GAME 가드를 다시 만든다.
- **선택: 포트에 `timer(state)`/`onTimer(state)`**(기본 없음 — 티츄·스컬킹 0줄). 무장은 이미 액션·봇·타임아웃·탈주·라운드
  시작 5곳이 부르는 `onTurnAdvanced` 에 얹어 **호출 지점이 늘지 않았고**, 발화는 턴 타임아웃과 같은 가드를 공유합니다.

**결과** — 서버 통합 머지(`36d99e0`)에서 바뀐 공용 코드는 포트 `GameEngine.java` 와 인프라 3파일(`EngineTimerScheduler` 신규,
`TurnTimeoutScheduler` 무장 한 곳, `DeadlineQueue`)뿐입니다. 비공개 손패 이벤트의 순번 문제는 티츄 결함 수정(D-126)이 같은 포트
확장(`GameEvent.sequenced()`)을 먼저 들여와 원카드는 재정의만 했습니다. 클라 머지(`27910d1`)는 37파일 +4,948/−45 인데 공용 파일은
`RoomPage`(게임판 분기)·게임 id 매핑 두 곳(튜토리얼·위키 링크 각 한 항목)·CSS 진입점(`@import` 와 `17-responsive` 의 터치 하한)·좌석
순서 공용화뿐이고(원카드 전용 신규 파일 `types/onecard.ts`·`19-onecard-table.css` 와 테스트는 빼고) `useStompRoom` 은 0줄입니다.

- `grep -rniE 'onecard|one_card|원카드' server/src/main/java/com/mirboard/infra` → **0건**.
- 포트 `domain/game/core` 515줄(그중 `GameEngine.java` 184줄) 뒤에 티츄 6,009줄 · 스컬킹 3,766줄 · 원카드 2,612줄
  (`wc -l`, D-131 기준 — 부록 (8). §5 의 수치는 스컬킹을 붙인 시점).

**대가 — 시간은 인프라의 가정을 건드렸습니다.** "포트 확장 1건"은 맞지만, 처음으로 *시간에 기대는* 게임이 붙자 기존 가정 셋이
드러났습니다.

1. **세대 번호는 "상태 무변경"을 보장하지 않는다**(S3 최종 리뷰). 진행 경로가 락을 푼 뒤에 세대를 올려 그 틈에 만기된 옛 타이머가
   가드를 통과했습니다 → 발화 쪽이 락 안에서 `timer(state)` 를 다시 묻는 것이 마지막 방어선입니다(D-128).
2. **메모리의 봇 루프와 유실될 수 있는 타이머에만 기대면 멈춘다**(D-130). 재기동 뒤 봇 차례에서 매치가 영구 정지하는 결함은
   티츄·스컬킹에도 있었지만, 경쟁 창은 타이머가 한 번 사라지면 영원히 열려 있어 드러났습니다 → 클라가 판을 다시 볼 때의 진행 킥.
3. **resync 와 재무장의 순서**(D-131). 턴 카운트다운을 위해 resync 에 남은 턴 시간을 싣자, 상태는 락 안에서 읽는데 다음 턴
   데드라인은 락을 푼 뒤에 걸려 **새 상태 + 이전 턴의 남은 시간**이 나갈 수 있었습니다 → 락을 쥔 진행 경로의 재무장을 락 안으로.
   덤으로 1번의 틈도 그 경로에서는 닫혔습니다.

셋 다 게임 중립으로 고쳤고(인프라에 게임 이름 0), 티츄·스컬킹도 같은 수정의 덕을 봅니다. 두 번째 게임이 계약의 **모양**
(2치 → 3치)을 고쳤다면 세 번째 게임은 인프라의 **시간 모델**을 고쳤습니다.

`코드:` `domain/game/core/GameEngine.java`(`timer`·`onTimer`) · `infra/bot/EngineTimerScheduler.java` · `infra/bot/GameProgressKick.java` ·
`infra/bot/TurnTimeoutScheduler.java`(`turnRemaining`) · `테스트:` `EngineTimerSchedulerTest` · `OneCardRaceIT`(경쟁 창 서버 경로) ·
`GameProgressKickScenarioTest` · `TurnRemainingTest` · `결정:` D-123 · D-126 · D-128 · D-130 · D-131

---

## §9 네 번째 게임 — 한 차례가 여러 액션인 게임 (요트, D-181~D-183·D-200)

**예상** — `multi-game.md` 는 처음부터 요트를 "포트가 티츄 모양으로 굳었는지 드러내는 게임"으로 남겨 두었고, §1 표에 깨질 곳 셋을
적었습니다: 비공개 뷰 없음, 12칸을 채우면 종료, 합법 액션의 조합 폭발(주사위 고정 2⁵ × 남은 칸).

**실제** — 셋 다 이미 포트에 들어 있었습니다. 비공개 뷰는 처음부터 `Optional`(포트 설계 판단 2), 종료 판정은 엔진 소유
(판단 3), 합법 액션은 홀드와 기록이 별개 액션이라 곱이 아니라 합 — **최대 45개**였습니다. 깨진 것은 표에 없던 가정 하나입니다:
**"액션 하나 = 차례 하나."** 진행 경로는 성공한 액션마다 턴 데드라인을 처음부터 다시 거는데, 요트의 한 차례는 굴림·홀드·기록이라
홀드만 계속 바꿔도 30초 제한이 끝없이 늘어납니다.

**후보와 배제**

- 홀드 변경 횟수 상한 — 포트는 그대로지만 "30초 제한"이 실제로는 몇 배가 되고 설명할 수 없다.
- 여러 입력을 한 액션에 싣기(포격 기획의 선택 — 이동을 발사에 싣는다) — 요트는 홀드를 실시간으로 보여 주기로 해(D-181, 기다림을
  구경으로) 이 길이 막혔다.
- **선택: `GameContext.turnSeconds`**(D-183) — 방의 턴 제한을 엔진에 넘기고, 엔진이 차례 시작 시각을 상태에 두어 원카드가 들여온 엔진
  타이머(⑦)로 차례 전체 마감을 건다. 인프라 턴 데드라인(마지막 액션 + T)은 늘 더 늦어 폴백으로만 남는다.

**결과** — 공용 서버 변경은 `GameContext` 필드 하나와 `GameEngineProvider` 의 인자 한 줄입니다(같은 날 들어온 오목의 `options` 뒤에
붙였다 — D-176 이 "방 설정을 더 실을 때는 끝에 붙이고 짧은 생성자를 남긴다"고 적어 둔 그 모양). 인프라 코드는 0줄,
`grep -rniE 'yacht|요트' …/infra` → **0건**. 클라는 `RoomPage` 분기 한 줄·지연 로딩 한 줄·튜토리얼·위키 한 항목·CSS 진입점이 전부이고
`useStompRoom` 은 0줄입니다. 요트 도메인 2,170줄(부록 (8)).

**대가 — 브라우저에서만 보인 것.** 단위 테스트는 다 통과했는데, 실제로 주사위 두 개를 빠르게 누르자 두 번째 `HOLD` 가 방 액션 락에
걸려 `BUSY` 로 버려졌습니다. 한 차례 = 한 액션인 게임에서는 사람이 같은 차례에 연달아 보낼 일이 거의 없어 드러나지 않던 락 경합입니다.
클라에서 풀었습니다 — 홀드는 마지막 탭 뒤 250ms 에 마스크 전체를 한 번 보내고, 굴리기는 지금 홀드를 실어 보내며(서버가 먼저 적용),
`ROLL`·`SCORE` 가 `BUSY` 면 한 번 다시 보냅니다(D-200). 세 번째 게임이 인프라의 **시간 모델**을 고쳤다면, 네 번째 게임은 "차례"라는 낱말에
숨은 **입력 모델**(한 차례에 몇 번 말할 수 있는가)을 드러냈습니다.

`코드:` `domain/game/core/GameContext.java`(`turnSeconds`) · `domain/game/yacht/YachtGameEngine.java`(`timer`·`onTimer`) ·
`client/src/features/yacht/YachtTable.tsx`(홀드 모아 보내기·BUSY 재전송) · `테스트:` `YachtGameEngineTest` · `YachtBotMatchSimulationIT`
(손 놓은 사람이 차례 전체 타이머로 끝까지 — 1인 판 12.8초) · `YachtTable.test` · `결정:` D-181 · D-182 · D-183 · D-200

---

## §10 다섯 번째 게임 — 방 설정이 정원과 룰을 정하는 게임 (오목, D-175~D-180·D-190)

**문제** — 오목은 방장이 대기실에서 모드(1:1 / 2:2 팀전)·룰(렌주 / 삼삼만 금지 / 자유 오목)·봇 난이도를 고릅니다(D-175·D-177·D-179).
그런데 엔진에 들어가는 방 설정은 `GameContext(roomId, playerIds, targetScore, stake, botSeats)` 뿐이었고, 정원은 카탈로그의 상수
(`maxPlayers`)였습니다. 모드가 정원을 정하는 게임 — 1:1 이면 2명, 2:2 면 4명, 3명으로는 시작할 수 없다 — 을 포트가 말할 수 없었습니다.

**후보와 배제**

- 옵션마다 `Room` 필드 추가(원카드 버튼 크기·찾기 난이도가 그랬다) — 옵션 하나에 Redis 필드·Lua·REST·클라 타입이 같이 는다. 세 개면 세 배.
- 로비가 오목 모드를 알고 정원을 정한다 — `domain.lobby` → 게임 직접 의존 금지(도메인 경계) 위반.
- **선택: 게임 중립 확장 3건**(D-176) — ① 값을 가진 옵션은 `Room.options` 맵(`opt:<NAME>`) 하나에, ② 정원·시작 인원은
  `GameDefinition.capacityFor/playersToStart(options)`(기본 `maxPlayers`·`minPlayers` — 다른 게임 0줄), ③ 엔진은 `GameContext.options` 로
  선언한 옵션 값만 받는다. 상수 이름도 게임 중립(`TEAM_MODE`·`BOT_LEVEL`, 오목 전용은 `OMOK_RULE` 하나)이라 다음 게임이 그대로 선언하면 됩니다.

**결과** — 확장 커밋(`333feef`)의 공용 서버 변경은 core 3파일(`GameContext`·`GameDefinition`·`RoomOption`)·로비 5파일(방 저장·설정 변경·
`TOO_MANY_PLAYERS`)·인프라 3파일(카탈로그가 선택지를 싣고, 오류 코드 한 줄, `GameEngineProvider` 가 옵션을 넘김)이고, 인프라에 게임 이름
분기는 없습니다 — `grep -rniE 'omok|오목' …/infra` → **0건**. 같은 날 붙은 요트의 `turnSeconds` 는 이 레코드 끝에 붙였습니다(§9).
비공개 뷰는 `Optional.empty()` 입니다. D-175 는 "요트 가정으로만 있던 비공개 뷰 없음을 처음 실제로 쓴다"고 적었지만, 같은 날 구름항로·요트
어댑터가 각각 42분·17분 먼저 main 에 들어가 세 게임이 함께 실증했습니다 — 포트 판단 2(`privateView` 는 Optional)가 손대지 않고 통과한 셈입니다.
클라 머지(`6ad51b8`)는 30파일 +2,490/−20 이고 공용 파일은 `RoomPage`(분기·종료 뒤 게임판 유지·2:2 면 "팀 배정" 라벨)·지연 로딩 한 줄·
튜토리얼·위키 한 항목·CSS 진입점·대기실 설정 패널(옵션 문구 표)·방 만들기 창이고, `useStompRoom` 은 0줄입니다. 오목 도메인 2,838줄(부록 (8)).

**대가 — 옵션이 닿아야 할 길이 하나 더 있었다.** 확장 3건은 "엔진이 옵션을 받는다"를 풀었지만, 포트 밖에서 정원·시작을 정하던 길 두 곳이
남아 있었습니다. ① 판 시작(색·첫 수 추첨 후 `startMatch`)은 엔진이 아니라 `GameStartingEvent` 를 받는 스타터가 해서, 모드·룰이 판 시작에 닿지 않았습니다 —
시작 이벤트에도 같은 값을 실었습니다(D-176 S3b 보정, 4인자 생성자는 빈 맵으로 유지). ② 단위 테스트를 다 통과한 뒤 브라우저에서 오목 방을
만들자 "허용되지 않은 방 인원"으로 거절됐습니다 — 방 만들기 창이 정원으로 게임 최대 인원(4)을 보냈는데 오목 기본 설정(1:1)의 정원은 2입니다.
가짜 게임 테스트는 방 만들기 창을 거치지 않아 잡지 못했습니다 → 값을 가진 옵션을 선언한 게임은 정원을 보내지 않습니다(서버 기본 = 기본
설정의 정원). 세 번째 게임이 **시간 모델**을, 네 번째 게임이 **입력 모델**을 고쳤다면 다섯 번째 게임은 정원이 상수라는 **방 모델**을 고쳤습니다.

**봇 — 측정 방법부터 고쳤다.** 봇이 결정적이라 여는 두 수가 판을 정합니다. 흑·백에 서로 다른 여는 수를 주자 같은 봇끼리도 0.36 이 나와,
여는 수 하나로 흑백을 바꿔 두 판씩 두는 듀플리케이트로 쟀습니다(200판). 보통 대 무작위 1.000 · 보통 대 쉬움 0.925 · **어려움 대 보통 0.700**
— 목표 0.8 에 못 미쳐 테스트 기준을 0.65 로 두고 부채로 남겼습니다(노드 상한을 15만 → 30만으로 올려도 0.718 — 예산이 아니라 탐색 구조의
한계). 봇은 방 액션 락(2초 TTL) 안에서 계산하므로 시간이 아니라 **노드 수**로 상한을 둡니다(같은 국면 같은 수). 로컬 국면 1,000개에서 어려움
p99 46.5ms · 최대 노드 88,356.

`코드:` `domain/game/core/GameDefinition.java`(`capacityFor`·`playersToStart`) · `domain/game/core/RoomOption.java`(`TEAM_MODE`·`OMOK_RULE`·
`BOT_LEVEL`) · `domain/game/core/GameStartingEvent.java`(`options`) · `domain/game/omok/OmokGameDefinition.java` · `domain/game/omok/bot/` ·
`client/src/features/lobby/CreateRoomModal.tsx` · `테스트:` `OmokGameDefinitionTest` · `OmokServerFlowIT`(2:2 설정 → 정원 4 → 봇 완주 ·
시간 초과 두 번째에 팀 시간패 · resync 에 `privateHand` 없음) · `OmokBotStrengthTest`·`OmokBotBudgetTest` · `CreateRoomModal.test` ·
`결정:` D-175 · D-176 · D-177 · D-178 · D-179 · D-180 · D-190

---

## §11 여섯 번째 게임 — 한 차례에 결정이 여럿인 게임 (구름항로, D-210~D-214)

주사위·부동산 장르의 독창 게임(이름·판·카드 새로 만듦)을 붙였습니다. 이 장르는 한 차례에 결정이 여럿입니다 — 굴린 뒤 살지, 몇
단계까지 지을지, 통행료를 낸 뒤 인수할지, 축제를 어디에 열지. 포트는 "좌석이 액션 하나를 낸다"만 알고, 인프라는 성공한 액션마다 턴
데드라인을 새로 겁니다.

**포트를 넓히지 않았습니다.** 게임 상태에 "지금 기다리는 결정"(`Pending`, sealed 7종) 하나를 두고 액션 하나가 결정 하나를 풉니다.
결정이 없는 처리(이동·통행료·청산·다음 좌석)는 그 액션 안에서 끝까지 진행하므로 "차례 끝내기" 액션이 없고, `pendingSeats` 는 늘 차례
좌석 하나입니다. 턴 타이머는 결정마다 다시 걸리는데, 이것을 계약 결함이 아니라 게임의 성질로 받아들였습니다(결정은 보통 1~2개). 같은
때 붙인 요트는 "한 차례 전체"에 제한을 거는 확장(`GameContext.turnSeconds`, D-183)을 택했습니다 — 같은 문제를 두 게임이 다르게 푼
셈이고, 둘 다 인프라에 게임 이름을 늘리지 않았습니다.

- `grep -rni cloudroute server/src/main/java/com/mirboard/infra` → **0건**. 비공개 뷰는 empty(손패가 없다), 엔진 타이머 없음.
- 클라 공용 변경은 `RoomPage`(종료 화면 유지 목록·분기 한 줄)·`gameTables`·튜토리얼 목록·CSS 진입점뿐(D-213).
- 검증은 이벤트 거울: 시뮬레이션이 이벤트만으로 그린 공개 상태를 매 전이 엔진 상태와 대조합니다(인원별 2,000판). 탈락 때
  `FestivalCleared` 발행 한 줄을 지우면 바로 실패합니다 — "공개 상태가 바뀌는 곳마다 이벤트가 있다"(D-126 교훈)를 기계로 지킵니다.

**드러난 것 — 규칙의 우세 전략.** 봇을 만들다 "현금을 남기는" 정책이 "다 쓰는" 단순 정책에 지는 것을 봤습니다(4인 0.17). 총자산에서
건물을 절반만 세도 그대로라 원인은 자산 계산이 아니라 통행료 수입이었고, 장르의 성격으로 받아들였습니다(D-214). 포트가 아니라 **게임
설계**의 결함을 시뮬레이션이 찾은 사례입니다.

---

## §12 일곱 번째 게임 — 물리가 있는 게임 (씨앗포, D-220~D-223)

**문제** — 각도·힘·바람·지형 파괴가 있는 턴제 포격(이름·맵·그림은 새로 만든 독창 게임). 물리가 들어오면 Server-Authoritative 가 흔들리기
쉽습니다 — 흔한 길은 클라가 탄도를 계산하고 서버는 결과만 받거나, 서버가 틱마다 도는 실시간 루프를 두는 것입니다. 앞엣것은 클라를 믿는 것이고,
뒤엣것은 빈 방에도 CPU 를 쓰며 무료 서버(shared-cpu-1x, C1 JIT 만) 예산을 넘습니다. 그리고 포트는 여전히 "좌석이 액션 하나를 낸다"뿐입니다.

**선택 — 한 발에 한 번, 정수로.** 서버가 `FIRE` 를 적용하는 순간 탄도·구멍·피해·낙하를 끝까지 계산하고 결과를 **대본**(궤적 점열·구멍·
피해·낙하 경로·연출 길이)으로 보냅니다. 클라는 대본을 시간축에 맞춰 재생만 하고 물리를 계산하지 않습니다(조준 궤적 미리보기도 없다). 계산은
전부 정수 — 좌표 Q16, 0~180° 삼각 정수표, 자체 SplitMix64 — 라 어느 인스턴스·테스트에서도 같은 비트이고(골든 테스트·봇이 보는 결과 = 실제
결과), 상태는 (시드, 구멍 목록)만 저장해 지형을 다시 만듭니다. 시드는 공개 뷰에 싣지 않습니다(알면 앞으로의 바람을 계산할 수 있다). 실측 한 발
**0.064ms**(구멍 60개, 지형 재구성 포함)·맵 생성 0.34ms — 설계 추정(≤ 6ms)보다 두 자릿수 작고, 상시 루프가 없으니 빈 방은 0 입니다.

**포트 확장 0건.** 남은 두 문제를 이미 있는 것으로 풀었습니다.

- 액션마다 턴 데드라인이 다시 걸린다(§9 요트가 깬 그 가정) → 이동을 따로 보내지 않고 **`FIRE` 에 싣는다**. 대가: 남에게 내 이동이 실시간으로
  보이지 않고 대본 앞부분으로 재생된다(실시간 공유가 필요해지면 포트 확장을 검토 — 후속).
- 발사 뒤 연출이 끝날 때까지 다음 차례를 열면 안 된다 → 원카드가 넣은 **엔진 타이머**(⑦, D-128)의 `RESOLVING` 단계. 상태는 발사 순간 이미
  결과이고 연출 대기는 "다음 차례를 언제 여는가"만 정한다 — 그 사이 resync 하면 결과 상태를 받는다. 대기 중 `pendingSeats` 는 비어 봇 루프·턴
  타이머가 끼지 않는다.

비공개 뷰는 empty, 인프라 코드 0줄 — `grep -rni artillery …/infra` → **0건**. 서버 통합(`0666aeb`)의 게임 밖 변경은 `application.yml` 의 상태
설정과 마이그레이션 `V16` 뿐이고, 클라(`666a26c`, 24파일 +2,991/−4)의 공용 파일은 `RoomPage`·지연 로딩·튜토리얼 목록·CSS 진입점입니다.
`useStompRoom` 은 0줄. 씨앗포 도메인 2,654줄(S3) → S4(D-224 — 포대 3종 고르기·특수탄·아이템) 뒤 3,337줄 → S5(D-225·D-226 — 2:2 팀전·포트리스식
딜레이 차례) 뒤 3,756줄(부록 (8)). S4 도 포트·인프라 0줄이다 — 판 시작 "전원 동시 고르기 15초"는 인프라 턴 데드라인(고를 때마다 다시 걸림) 대신
같은 엔진 타이머로 마감을 걸었다. S5 도 0줄 — 팀전은 오목이 만든 게임 중립 맵 옵션 `TEAM_MODE` 를 선언만 했고, 차례 규칙을 바꾼 딜레이는
엔진 안의 "다음 차례 주인" 한 함수다(인프라는 `pendingSeats` 만 본다). 게임 밖 변경은 마이그레이션 `V18`(참가자 `team` 열)과 대기실 옵션 문구 한 줄.

**봇도 같은 엔진으로.** 봇은 순수 엔진으로 후보 발사를 시뮬레이션하고(예산은 시간이 아니라 **시뮬레이션 900회** — 부하와 무관하게 같은 상태면
같은 수, 오목 노드 상한과 같은 이유) 결정적 오차 ±2°·±2 를 얹습니다. 물리가 정수라 봇이 보는 결과가 곧 실제 결과입니다. 한 수 평균 2ms,
무작위 상대 60/60 승. **드러난 것** — 봇끼리 IT 가 시작하자마자 끝났습니다. "사람이 모두 탈락하면 끝"(`NO_HUMANS`)이 처음부터 사람이 없는
판에도 걸렸던 것이라, 사람이 있던 판에서만으로 룰 정본을 고쳤습니다(D-222).

`코드:` `domain/game/artillery/physics/`(정수 탄도·지형 마스크·맵 생성) · `domain/game/artillery/ArtilleryGameEngine.java`(`timer`·`onTimer`) ·
`client/src/features/artillery/`(Canvas 전장·대본 재생) · `테스트:` `ArtilleryCostTest`(한 발 비용) · `ArtillerySimulationTest`(2~6인 무작위) ·
`ArtilleryGoldenTest`(골든 해시) · `ArtilleryBotMatchSimulationIT` · `ArtilleryTable.test` · `결정:` D-220 · D-221 · D-222 · D-223

## §13 여덟 번째 게임 — 담과 땅 (담바둑, D-274~D-281)

**문제** — 7×7 판에서 돌을 옮기고 담을 하나씩 쌓아 내 돌만 있는 땅(집)을 두르는 2~3인 게임(예능 프로그램의 벽 게임에서 일반 메커니즘만 따르고
이름·그림은 새로 만든 독창 게임). 한 차례가 "옮기기"와 "담 세우기" 두 단계이고, 끝(섞인 땅이 없어짐)이 판 전체 모양에 달려 있습니다.

**포트 확장 0건, 인프라 0줄.**

- 한 차례 = 액션 하나 — 옮김과 담을 `MOVE_STONE{stoneId, path, wall, jump}` 하나로 묶었습니다(§12 씨앗포가 이동을 `FIRE` 에 실은 것과 같은 수).
  인프라 턴 데드라인이 그대로 차례 제한이라 엔진 타이머가 필요 없고, 클라는 돌 → 칸 → 담 면을 고르는 동안 아무것도 보내지 않습니다.
- 숨길 것이 없어 비공개 뷰는 empty(§10 오목과 같다). 대신 **판정은 전부 서버**입니다 — 갈 수 있는 칸·담 자리(`options`)와 터·점수(`territory`)를
  `TURN_CHANGED` 에 실어 보내고, 클라의 유일한 "기하"는 면 번호 → 선분(그림 좌표)입니다.
- 서버 통합(`8bbdf98`)의 게임 밖 변경은 `application.yml` 의 상태 설정과 마이그레이션 `V21` 뿐. 클라(`34f66c1`~`2ad622d`, 31파일 +4,273/−6)의
  공용 파일은 `RoomPage`·지연 로딩·튜토리얼 목록·CSS 진입점·게임 아이콘·효과음 목록(+3)이고, **공용 훅 한 줄**이 바뀌었습니다 —
  `useStompRoom.sendAction` 이 보냈는지(boolean)를 돌려줍니다(끊긴 사이에 누른 수에 "응답 대기"를 걸지 않으려고 — S3 리뷰. 다른 게임은 반환값을
  쓰지 않아 바뀐 것이 없다).

**드러난 것 — 원작이 비운 칸과 "끝"의 정의.**

- S0 — 계획의 "담 세울 면이 없는 칸으로는 못 간다"는 규칙은 일어날 수 없었습니다(마지막 걸음이 지난 면이 늘 비어 있다). 규칙 대신 불변식으로.
- S1 시뮬레이션 — 섞인 땅의 돌이 모두 갇혀도 판이 끝나지 않으면 남은 사람은 제 집을 깎는 수만 둡니다. "굳음(`FROZEN`)" 끝을 더했고, 탐욕 판의
  5~6% 가 실제로 이렇게 끝납니다.
- S2 리뷰 — 봇이 끝난 판을 따로 셈해(집 합계만·굳음 모름·값으로 끝 거르기) 엔진과 어긋났습니다. 끝 판정을 엔진 한 곳(`DambadukEngine.endOf`)으로
  묶고 봇은 엔진 순위로 매깁니다(D-280).
- S3 e2e — 3인 판에서 담을 넘어야만 움직이는 돌이 "고를 수 있음"으로 떠서 막혔습니다. 고를 수 있는 돌 = 지금 모드에서 갈 칸이 있는 돌.

**봇** — 영향권(담을 따라 잰 최단 거리) + 집으로 평가, 어려움은 상위 40수에 다음 사람의 응수까지, 시간이 아니라 평가 횟수 상한 2만(결정적).
200판: 2인 쉬움 대 무작위 0.96·보통 대 쉬움 0.89·어려움 대 보통 0.82, 3인 0.82·0.71·0.40(기준선 0.33), 어려움 한 수 p99 28ms.

`코드:` `domain/game/dambaduk/`(엔진·`rules/`·`bot/`·어댑터) · `client/src/features/dambaduk/`(판 세 겹 — 그림 SVG·돌 DOM·누르는 칸) · `테스트:`
`DambadukMatchSimulationTest`(2·3인 각 2,000판 — 불변식·이벤트 거울·받아들여짐 ⇔ 합법 수) · `DambadukBotTerminalTest` · `DambadukServerFlowIT` ·
`DambadukTable.test` · e2e `dambaduk.e2e.ts` · `결정:` D-274 ~ D-281

## §14 아홉 번째 게임 — 모두가 같은 퍼즐을 동시에 (별자리 수판, D-282~D-288)

**문제** — 마방진(1~N² 을 한 번씩 넣어 모든 줄의 합을 같게)은 원래 혼자 푸는 퍼즐입니다. 여럿이 같은 퍼즐을 동시에 푸는 레이스로 바꾸면
지금까지와 다른 세 가지가 한꺼번에 옵니다 — 차례가 없고(모두가 동시에 수십 번 고친다), **서버만 아는 정답**과 **남에게 숨길 각자의 판**이 있고,
퍼즐을 풀거나 만드는 계산이 무료 서버(shared-cpu-1x)와 방 락 2초 안에 들어와야 합니다.

**선택 — 계산은 미리, 입력은 판 전체로.**

- 퍼즐은 런타임에 풀거나 만들지 않습니다. 저장소 안 생성 도구(테스트 소스)가 무작위 마방진에서 단서를 고르고 풀이기로 재서 **자원 파일**(4띠, 약 140KB)로
  두고, 서버는 꺼내서 대칭 16가지(회전·반사 8 × 보수 2 — 모두 마방진 성질 보존) 중 하나만 입힙니다. 판정은 "우리 정답과 같나"가 아니라 "단서와 맞는
  마방진인가"(해가 여럿이라).
- 액션은 **내 판 전체**를 싣는 `SYNC` 하나 — 버전을 달아 멱등이고 마지막 판이 이깁니다. 클라는 로컬이 먼저고 0.4초에 한 번까지 모아 보내므로 칸마다
  방 락을 잡지 않고, 하나가 빠져도 다음 보내기가 메웁니다. 4명이 한꺼번에 입력하는 e2e 에서 `BUSY` 4번이 났고 클라가 다시 보내 넷 모두 서버 판 = 화면 판.
  §13 담바둑이 바꾼 `sendAction` 반환값(보냈는지)도 씁니다 — 나가지 않은 판은 다시 보낼 것으로 되돌리고, 죽은 소켓으로 나가 닿지 않은 판은
  연결마다 오는 resync 의 버전이 메웁니다(서버가 모르는 내 입력만 서버 판을 이긴다 — D-288).
- 은닉은 **타입 분리**로 — 공개 뷰·이벤트 타입에 정답·남의 판 필드 자체가 없고(진행도 수 둘만), 내 판은 비공개 뷰로만. 끝난 퍼즐만 모두의 판과 정답을 공개.
- 시간(준비 3초·첫 완성 뒤 15초 마감(D-294)·퍼즐 제한·결과 보기 8초)과 봇은 전부 **엔진 타이머**(⑦) 하나. 봇은 수를 고르지 않는 **페이스 모델** — 퍼즐마다
  완성 시각을 정해 정답 칸을 이정표마다 채우므로 "공개 정보만 본다"는 봇 원칙과 부딪힐 일이 없습니다. 대기 좌석(④)은 미완성 사람만이라 봇 루프·턴
  데드라인이 끼지 않습니다.

**포트 확장 0건.** 게임 밖 변경은 게임 중립 맵 옵션 상수 `RoomOption.DIFFICULTY` 하나(§10 오목이 만든 길), 대기실 시간 줄의 이름을 게임이 정하는
카탈로그 필드 둘(`GameDefinition.turnLimitLabel`·`turnLimitZeroLabel` — 기본 "턴 제한"·"끔", 별자리 수판 "퍼즐 제한"·"자동"), 마이그레이션 `V22` 뿐이고,
인프라에 게임 이름 0줄(`grep -rniE 'starsquare|star_square|별자리' …/infra` → **0건**). 별자리 수판 도메인 3,173줄(부록 (8)).

**드러난 것.** 풀이기 노드 수는 사람 난이도를 가르지 못했습니다 — 줄 합 범위로 가지치기하면 4×4·5×5 모두 수십 노드에 끝납니다. 사람에게 맞는 자는
"빈 칸이 하나 남은 줄을 되풀이해 채워지는 칸의 비율"(줄 채우기 비율)이었고, 난이도 띠를 단서 수 + 그 비율로 정했습니다(D-284). 사람 측정은 표본 1판
(4×4 쉬움 77초)이라 나머지 띠는 외삽했고 운영 뒤 다시 맞춥니다(D-285).

`코드:` `domain/game/starsquare/puzzle/`(판정·대칭·풀이기·은행) · `StarSquareEngine`(동시 진행·마감·페이스 봇) · `StarSquareGameEngine`(`timer`·`onTimer`·
비공개 뷰) · `client/src/features/starsquare/`(로컬 우선 판·`useSyncSender`) · `테스트:` `MagicCheckExhaustiveTest`(3×3 9! 전수) · `SymmetryTest` ·
`PuzzleBankTest`(자원 재검증·재현) · `StarSquareMatchSimulationTest`(1~4인 각 1,000매치) · `StarSquareBotMatchSimulationIT` · `client/e2e/starsquare.e2e.ts` ·
`결정:` D-282 · D-283 · D-284 · D-285 · D-286 · D-287 · D-288

## §15 열 번째 게임 — 판정이 규칙이 아니라 감각인 게임 (낱말 온도, D-310~D-330)

**문제** — 출제자가 숨긴 정답 낱말에 힌트를 내면 서버가 "정답과 얼마나 가까운가"를 **온도 0~100** 으로 매겨 모두에게 공개하고, 나머지는 공개된
힌트와 온도를 보고 정답을 맞히는 3~6인 게임입니다. 지금까지 아홉 게임의 판정은 전부 결정적 규칙(족보·물리·마방진)이었는데, 이번에는 판정 자체가
언어 모델의 감각입니다 — 한 번 묻는 데 수 초가 걸려 방 락(2초) 안에서 부를 수 없고, 같은 쌍은 늘 같은 온도여야 하고, 비용·장애가 판을 멈추면
안 됩니다. 숨길 것도 셋(정답 낱말·안 쓴 후보·공개 전 답)입니다.

**선택 — 대부분은 미리, 나머지는 잠금 밖에서.**

- 정답 은행(351낱말)마다 나올 법한 힌트를 Message Batches 로 한 번 매겨 **유사도 표**(110,114쌍, gzip 약 490KB)를 서버 자원으로 싣고, 기동 때
  정렬 배열로 읽습니다(조회는 이진 탐색·할당 0, 힙 약 1.4MB — `server/build/wordtemp-heap.txt`). 힌트 대부분은 표에서 바로 온도가 나옵니다.
- 표 밖 힌트만 Claude 가 실시간으로 매깁니다. 엔진은 그 힌트를 "채점 중"으로 상태에 넣고, 실제 호출은 **방 잠금 밖** 가상 스레드 작업(Postgres
  캐시 → 하루 상한 → 동시 실행 2 → 모델 → 캐시에 먼저 쓴 값이 정본)이 합니다. 결과를 판에 넣는 길은 원카드가 만든 **엔진 타이머**(⑦) 그대로 —
  어댑터의 `timer` 가 결과함을 엿봐 "와 있으면 0, 아니면 250ms"를 돌려주고, 0 이면 `onTimer` 가 반영합니다(8초 상한이면 무효·개수 반환).
  포트 문서에는 쓰임 한 단락만 더했습니다.
- 끄기 스위치(기본 꺼짐)·하루 상한·판 상한 — 어느 것에 걸려도 표 밖 힌트는 거절되고 게임은 **표만으로** 계속됩니다. CI·로컬은 호출 0 입니다.
- 은닉은 **타입 분리**로(§14 와 같다) — 공개 뷰·이벤트 타입에 정답·후보·공개 전 답 필드가 없고, 전이마다 공개 JSON 에 비밀 문자열이 없는지 3~6인으로
  검사합니다. 봇의 단서도 표 힌트만이고 실시간 점수 지도는 봇에게 주지 않습니다(정답이 샌다 — D-325).

**포트 확장 0건.** 새 `RoomOption` 0(판 길이·봇 강도 재사용), 시간 줄 이름은 §14 가 만든 `turnLimitLabel`("힌트 제한"). 게임 밖 변경은 `application.yml`,
마이그레이션 `V25`(매치·실시간 캐시)·`V26`(온도 신고 — 낱말·방향·온도·횟수뿐, 사용자 열 없음), 빌드의 공식 Anthropic Java SDK(저장소의 첫 외부 API
클라이언트), 그리고 운영자 조회용 **게임 중립 선택 포트** `GameFeedbackSource`(상대 전적·최고 점수 포트와 같은 꼴) + 기존 `AdminController` 의
`GET /api/admin/games/{gameType}/feedback` 하나입니다. 신고 자체는 REST 가 아니라 게임 액션(`FLAG_TEMP`)으로 받았습니다 — REST 로 받으면 인프라가
게임 이름을 알거나 "방·좌석 → 이 판의 정답"을 푸는 새 포트가 필요했습니다. 인프라에 게임 이름 0줄
(`grep -rniE 'wordtemp|word_temp|낱말' …/infra` → **0건**). 낱말 온도 도메인 5,364줄(부록 (8)). 클라(`6c0c41c`, 34파일 +5,636/−5)의 공용 파일은
`RoomPage`·지연 로딩·튜토리얼 목록·CSS 진입점·반응형 CSS·게임 아이콘·효과음 목록(+테스트) 10개입니다.

**드러난 것.**

- 모델의 온도 감각이 생각보다 짰습니다 — 1차 기준 70° 부터 "아주 밀접한 낱말"만 통과했습니다. 기준 온도를 코드 상수에서 설정
  (`mirboard.wordtemp.floors`)으로 옮기고(D-321), 기준문을 후하게 고쳐 표를 다시 매긴 뒤 같은 난이도가 되는 60~80 으로 맞췄습니다(D-322·D-324).
  판을 시작할 때 기준을 상태에 적어 판 도중 설정이 바뀌어도 그 판은 그대로 갑니다(D-325).
- **시작 틈** — 방이 IN_GAME 이 됐다는 알림이 판 상태 저장보다 먼저 나가, 그 알림을 받고 붙은 게임판의 첫 resync 가 빈손일 수 있었습니다. 낱말 온도는
  스타터가 저장 뒤 공개 프레임 하나를 내 메웠고(D-319), 같은 틈에 담바둑 E2E 가 막히면서 결국 플랫폼 쪽 순서를 고쳤습니다(D-329 —
  `RoomService.onGameStart`). 게임 하나가 아니라 플랫폼의 순서 문제였습니다.
- **다음 판** — 결과를 띄워 둔 채 방장이 다음 판을 시작하면 같은 게임판이 그대로 붙어 있어 reset·resync 가 돌지 않았습니다. 결과를 유지하는
  게임판 전부의 결함이라 `RoomPage` 가 게임판을 새로 붙이게 고쳤습니다(D-327 — `<Suspense key={boardGen}>`).

**봇** — 출제 봇은 표에서 기준 ~ 기준+5° 힌트로 통과하고 그 앞에 강도별로 낮은 힌트를 섞습니다. 추리 봇은 공개된 모든 힌트·온도와 표가 맞는 정답을
(아는 은행 안에서) 거꾸로 찾습니다. 차수당 적중률 쉬움 약 2%·보통 약 8%·어려움 약 24%(시뮬레이션). 봇의 행동 시각은 상태에 두고 엔진 타이머가
실행해 인프라 봇 루프가 끼지 않습니다.

`코드:` `domain/game/wordtemp/`(엔진·`rules/`·`words/PackedSimilarityTable`·`scoring/AsyncLiveHintScorer`·`bot/`·어댑터) · `client/src/features/wordtemp/`
(유리 온도계 판) · `테스트:` `WordTempMatchSimulationTest` · `WordTempSecrecyTest`·`WordTempAdapterSecrecyTest`(공개 JSON 은닉) · `WordTempEngineLiveScoreTest` ·
`WordTempRealDataTest`(진짜 표·모든 정답) · `WordTempBotMatchSimulationIT`(봇 3~6인 완주·실시간 채점 전 갈래) · `WordTempRecorderFailureTest` ·
e2e `wordtemp.e2e.ts`(선택 실행) · `결정:` D-310 ~ D-330

## §16 열한 번째 게임 — 전통 놀이에 카드를 얹다 (윷마당, D-344~D-351)

사용자가 넣고 싶어 한 것은 스팀의 한 상용 카드 윷놀이였습니다. 특정 게임의 이름·증강 목록·문구를 옮기는 복제는 하지 않기로 하고, 누구의 것도 아닌
**전통 윷놀이** 위에 정월 대보름 민속에서 새로 지은 카드 16장을 얹었습니다 — 카드를 얻는 때(시작 1장 + 복 칸에 멈추면 2장 중 1장)·쓰는 때(내 차례 1장,
남의 차례에 끼어들지 않음)도 원작과 다르게 짰습니다. 판·윷·말 수·팀전 규칙은 룰 정본(`docs/rules-yutmadang.md`)이 닫았습니다.

- **포트 확장 0건.** 한 차례가 던지기 → (윷·모·잡기면 또) → 결과를 말에 나눠 쓰기 → 카드·복 칸 고르기의 여러 액션이라, 얏추(D-183)처럼 차례 시작 시각을
  상태에 두고 엔진 타이머 하나가 시작 카드 고르기 20초·봇 고르기·차례 전체 마감 중 가장 이른 것을 맡습니다. 윷 흔들기는 씨앗포·얏추가 쓴 미리보기 ⑧ 의
  세 번째 구현입니다. 인프라·공용 코드의 게임 이름은 D-360 의 `ArchitectureBoundaryTest` 가 0으로 지킵니다(손 grep 대신).
- **포트가 아니라 프로토콜이 샜습니다.** S2 는 서버가 계산한 "지금 갈 수 있는 곳"과 "쓸 수 있는 카드"를 resync 뷰에만 실었습니다 — 그러면 클라는 매 수
  resync(D-126 이 없앤 모양)하거나 길을 스스로 계산(Server-Authoritative 위반)해야 했습니다. 관제 검토가 잡았고, 진행 중 전이마다 끝에 공개
  `TURN_OPTIONS`·비공개 `CARD_OPTIONS` 를 싣는 것으로 닫았습니다(D-350). 담바둑 `TURN_CHANGED{options}`·얏추 `DICE_ROLLED{candidates}` 와 같은 결이고,
  같은 검토에서 "공개 뷰가 바뀐 액션은 공개 이벤트를 하나 이상 낸다"는 이벤트 거울 불변식을 퍼징(4설정 × 300판)에 넣었습니다.
- **운의 천장.** 봇 시뮬레이션(4설정 × 2,000판)으로 판 길이(어림 p50 2인 5.6분 · 4인 8.8분)와 "카드 한 장의 힘"(시작 카드로 쥐었을 때 승률 −4.0~+0.3%p)을 재
  말 수·카드 수치를 그대로 두었습니다(D-347). 어려움 봇에 공격·위험 항을 더해 봤지만 보통과 51% 를 넘지 못했습니다 — 윷은 결과가 운이라 한 수 평가가 이미
  둘 수 있는 수의 대부분을 고릅니다. 더한 항은 걷었습니다(D-349).

윷마당 도메인 3,864줄(부록 (8)), 도메인 테스트는 부록 (15).

## 부록 — 재현 명령

```bash
# (1) 인프라가 두 번째 게임의 이름을 아는가
grep -rniE 'skullking' server/src/main/java/com/mirboard/infra   # → 0건

# (2) 인프라의 티츄 잔여 참조 → 스컬킹 통합 시점 6파일 11행, 그중 실코드 2파일 6행
#     (-i 필수: MirboardMetrics 는 대문자 문자열 "TICHU" 라 대소문자 구분 grep 이 놓친다)
#     D-131 시점 → 7파일 16행, 실코드 2파일 6행: RoomChipService 5행(문서화된 예외) + UserController 의
#     LEGACY_GAME="TICHU" 1행(D-115 구 클라 호환). MirboardMetrics 의 하드코딩은 D-107 에서 해소돼 javadoc 만 남았다
#     D-386 시점 → 6파일 9행, 실코드 1파일 1행(UserController 의 LEGACY_GAME) — 판돈을 걷으며 RoomChipService 가 사라졌다
grep -rniE 'tichu' server/src/main/java/com/mirboard/infra --include='*.java'

# (3) 스컬킹 통합에서 실제로 바뀐 파일
git diff --name-status 725a9ad^ 7ab7171 -- server/src/main/java

# (4) 클라 통합 규모
git diff --stat d1c5ca1^ 95b4bc6 -- client/src | tail -1

# (5) 룰 테스트는 Docker 없이 돈다
./scripts/check.sh rules

# (6) 서버 테스트 수·Docker 불필요 비율(§3) + 클라 테스트 수 — scripts/metrics.sh(D-360) 하나로. 서버 단위·통합 태스크를 --rerun 으로
#     다시 돌리고(check.sh server 는 빌드 캐시로 FROM-CACHE 에 끝나 실측이 안 될 수 있다) XML 을 센다. 클래스는 XML 파일 이름의 바깥
#     클래스로 센다 — @DisplayName 을 단 @Nested 는 스위트 이름이 표시 이름이 된다. Docker 불필요 = 바깥 클래스 이름이 IT·IntegrationTest 로
#     끝나지 않는 것(= :server:unitTest). 출력은 README 머리·§3 한 줄·implementation-status §13 에 같은 날 한꺼번에 옮긴다.
./scripts/metrics.sh
# → 서버 tests=2849 skipped=10 failed=0 dockerfree=2466 (87%) classes=357 · 클라 tests=2847 files=209   (D-386 시점 2026-12-09 — 티츄 판돈 테스트를 걷은 뒤. 그 전 → 아래)
#   서버 tests=2832 dockerfree=2444 classes=357 · 클라 2522 / 195   (D-351 시점 2026-12-03 — 열한 게임, 윷마당 도메인 65 / 62)
#   서버 tests=2770 dockerfree=2391 classes=345 · 클라 2358 / 177   (D-360 시점 — 열 게임 + 윷마당 순수 계층(S1))
#   tests=2691 skipped=10 failed=0 dockerfree=2315 (86%)   (D-330 시점 — 열 게임, 낱말 온도 도메인 278 / 272. D-288 시점 2353 / 2014 — 아홉 게임, 별자리 수판 도메인 68 / 68. D-281 시점 2302 / 1990 — 여덟 게임, 담바둑 도메인 111 / 106. D-223 시점 1971 / 1690 — 일곱 게임 공개 뒤, 씨앗포 도메인 51 / 49. D-196 시점 1955 / 1679 — 오목 도메인 144 / 138. D-200 시점 1825 / 1567, D-165 시점 1495 / 1253, D-162 시점 1489 / 1248, D-161 시점 1482 / 1242, D-160 시점 1471 / 1233, D-158 시점 1470 / 1233, D-156 시점 1469 / 1233, D-155 시점 1460 / 1224, D-149 시점 1452 / 1221, D-131 시점 1327 / 1121)

# (7) 세 번째 게임(§8) — 인프라가 이름을 아는가 / 서버 통합에서 바뀐 공용 파일 / 클라 통합 규모
grep -rniE 'onecard|one_card|원카드' server/src/main/java/com/mirboard/infra   # → 0건
git diff --name-status 36d99e0^1 36d99e0 -- server/src/main/java/com/mirboard/infra server/src/main/java/com/mirboard/domain/game/core
git diff --stat 27910d1^1 27910d1 -- client/src | tail -1
git diff --name-only 27910d1^1 27910d1 -- client/src | grep -v features/onecard   # 공용 파일(원카드 전용 신규·테스트 포함 목록)

# (8) 포트 뒤 게임별 코드 규모(§8~§15) — main 소스 줄 수
for d in core tichu skullking onecard yacht omok cloudroute artillery dambaduk starsquare wordtemp yutmadang; do echo $d $(find server/src/main/java/com/mirboard/domain/game/$d -name '*.java' | xargs cat | wc -l); done
wc -l server/src/main/java/com/mirboard/domain/game/core/GameEngine.java
# → core 916 · tichu 6050 · skullking 4813 · onecard 2647 · yacht 2517 · omok 3753 · cloudroute 3106 · artillery 4018 · dambaduk 3035 · starsquare 3258 · wordtemp 5577 · yutmadang 3864, GameEngine.java 226   (D-351 시점 — 열한 게임, D-360·D-365 뒤)
# 그 전 → core 821 · tichu 6048 · skullking 4803 · onecard 2647 · yacht 2517 · omok 3736 · cloudroute 3106 · artillery 4018 · dambaduk 3018 · starsquare 3258 · wordtemp 5364, GameEngine.java 204   (D-330 시점 — 열 게임 공개)
# 그 전 → core 803 · tichu 6048 · skullking 4802 · onecard 2647 · yacht 2518 · omok 3735 · cloudroute 3106 · artillery 4017 · dambaduk 3017 · starsquare 3173, GameEngine.java 204   (D-288 시점 — 아홉 게임 병합 뒤)
# 그 전 → core 782 · tichu 6048 · skullking 4802 · onecard 2647 · yacht 2518 · omok 3735 · cloudroute 3106 · artillery 4017 · dambaduk 3017, GameEngine.java 204   (D-281 시점. D-226 시점 core 733 · skullking 3815 · yacht 2170 · omok 2838 · cloudroute 2840 · artillery 3756, GameEngine.java 184. D-196 시점 — D-214 시점 core 702, D-200 시점 core 684, D-131 시점 core 515 · tichu 6009 · skullking 3766 · onecard 2612)

# (9) 네 번째 게임(§9) — 인프라가 이름을 아는가 / 서버 통합에서 바뀐 공용 파일(요트 S3 커밋) / 클라 공용 파일(요트 S4 커밋)
grep -rniE 'yacht|요트' server/src/main/java/com/mirboard/infra   # → 0건
git diff --stat 5d36395^ 5d36395 -- server/src/main/java/com/mirboard/infra server/src/main/java/com/mirboard/domain/game/core
git diff --name-only 26f011f^ 26f011f -- client/src | grep -vE 'features/yacht|types/yacht|20-yacht|yachtCss'

# (10) 다섯 번째 게임(§10) — 인프라가 이름을 아는가 / 게임 중립 확장(S3a)의 공용 서버 파일 / S3b 의 공용 파일 / 클라 통합 규모·공용 파일(S4)
grep -rniE 'omok|오목' server/src/main/java/com/mirboard/infra   # → 0건
git diff --stat 333feef^ 333feef -- server/src/main/java | tail -1   # → 11 files (core 3 · lobby 5 · infra 3)
git diff --name-status 3e407c0^ 3e407c0 -- server/src/main | grep -v domain/game/omok   # → GameStartingEvent·UserGameStatsService·RoomService·application.yml·마이그레이션
git diff --stat 6ad51b8^ 6ad51b8 -- client/src | tail -1   # → 30 files changed, 2490 insertions(+), 20 deletions(-)
git diff --name-only 6ad51b8^ 6ad51b8 -- client/src | grep -vE 'features/omok|types/omok|20-omok|omokCss'
./gradlew :server:test --tests 'com.mirboard.domain.game.omok.*'   # → 오목 도메인 144건(Docker 불필요 138 — Docker 는 OmokMatchRecorderIT 6건만, 봇 강도 듀플리케이트 200판 포함)
npm --prefix client run test -- omok   # → 33건(게임판·스토어·판 입력·튜토리얼 28 + CSS 네임스페이스 5)

# (11) 일곱 번째 게임(§12) — 인프라가 이름을 아는가 / 서버 통합(S2)의 게임 밖 변경 / 클라 통합 규모·공용 파일(S3)
grep -rniE 'artillery|씨앗포' server/src/main/java/com/mirboard/infra   # → 0건
git diff --name-status 0666aeb^ 0666aeb -- server/src/main | grep -v domain/game/artillery   # → application.yml · V16__artillery_match.sql
git diff --stat 666a26c^ 666a26c -- client/src | tail -1   # → 24 files changed, 2991 insertions(+), 4 deletions(-)
git diff --name-only 666a26c^ 666a26c -- client/src | grep -vE 'features/artillery|types/artillery|artillery-table|artilleryCss'
./gradlew :server:test --tests 'com.mirboard.domain.game.artillery.*'   # → 씨앗포 도메인 90건(Docker 불필요 86 — Docker 는 ArtilleryMatchRecorderIT 만) + 서버 경로 IT 4(ArtilleryBotMatchSimulationIT)·기록 실패 격리 1   (D-226 시점 — D-224 때 71 / 69, S3 때 51 / 49)
npm --prefix client run test -- artillery   # → 42건 (D-226 시점 — D-224 때 36, S3 때 26)

# (12) 여덟 번째 게임(§13) — 인프라가 이름을 아는가 / 서버 통합(S2)의 게임 밖 변경 / 클라 통합 규모·공용 파일(S3)
grep -rniE 'dambaduk|담바둑' server/src/main/java/com/mirboard/infra   # → 0건
git diff --name-status 8bbdf98^ 8bbdf98 -- server/src/main | grep -v domain/game/dambaduk   # → application.yml · V21__dambaduk_match.sql
git diff --stat 34f66c1^ 2ad622d -- client/src | tail -1   # → 31 files changed, 4273 insertions(+), 6 deletions(-)
git diff --name-only 34f66c1^ 2ad622d -- client/src | grep -vE 'features/dambaduk|types/dambaduk|dambaduk-table|dambadukCss'   # → 공용 11파일(useStompRoom 포함)
./gradlew :server:test --tests 'com.mirboard.domain.game.dambaduk.*'   # → 담바둑 도메인 111건(Docker 불필요 106 — Docker 는 DambadukMatchRecorderIT 만)
npm --prefix client run test -- dambaduk   # → 38건(게임판·스토어·효과음·튜토리얼 32 + CSS 네임스페이스 6)
# (13) 아홉 번째 게임 별자리 수판(§14) — 인프라가 이름을 아는가 / 도메인 테스트 / 클라 테스트
grep -rniE 'starsquare|star_square|별자리' server/src/main/java/com/mirboard/infra   # → 0건
./gradlew :server:test --tests 'com.mirboard.domain.game.starsquare.*'   # → 68건(전부 Docker 불필요) + 서버 경로 IT(StarSquareBotMatchSimulationIT)
npm --prefix client run test -- starsquare   # → 59건 (D-294 시점, D-288 은 52 — 게임판·스토어·보내기·연출 소리·튜토리얼 54 + CSS 네임스페이스 5)
# (14) 열 번째 게임 낱말 온도(§15) — 인프라가 이름을 아는가 / 서버 통합(S2)·신고(D-323)의 게임 밖 변경 / 클라 통합 규모·공용 파일(S3) / 도메인 테스트 / 클라 테스트
grep -rniE 'wordtemp|word_temp|낱말' server/src/main/java/com/mirboard/infra   # → 0건
git diff --name-status 4b277a1^ 4b277a1 -- server/src/main server/build.gradle.kts | grep -v domain/game/wordtemp   # → build.gradle.kts(Anthropic SDK) · application.yml · V25__word_temp.sql · 기준문 자원
git diff --name-status 2690535^ 2690535 -- server/src/main | grep -v domain/game/wordtemp   # → GameFeedbackSource(게임 중립 선택 포트) · AdminController · V26__word_temp_feedback.sql
git diff --stat 6c0c41c^ 6c0c41c -- client/src | tail -1   # → 34 files changed, 5636 insertions(+), 5 deletions(-)
git diff --name-only 6c0c41c^ 6c0c41c -- client/src | grep -vE 'features/wordtemp|types/wordtemp|wordtemp-table|wordtempCss'   # → 공용 10파일
./gradlew :server:test --tests 'com.mirboard.domain.game.wordtemp.*'   # → 278건(Docker 불필요 272 — Docker 는 WordTempMatchRecorderIT 만) + 서버 경로 IT(WordTempBotMatchSimulationIT)·기록 실패 격리(WordTempRecorderFailureTest)
npm --prefix client run test -- wordtemp   # → 200건 (D-330 시점)
# (15) 열한 번째 게임 윷마당(§16) — 인프라·공용 코드가 이름을 아는가 / 도메인 테스트 / 클라 테스트
./gradlew :server:test --tests 'com.mirboard.ArchitectureBoundaryTest'   # 게임 이름은 게임 패키지 밖 코드에 0(D-360)
grep -rn '윷' server/src/main/java/com/mirboard/infra   # → 0건
./gradlew :server:test --tests 'com.mirboard.domain.game.yutmadang.*'   # → 65건(Docker 불필요 62 — Docker 는 YutMadangMatchRecorderIT 만) + 서버 경로 IT 6(YutMadangServerFlowIT)·기록 실패 격리 1
npm --prefix client run test -- yutmadang   # → 23건 (D-351 시점)
```

관련 문서: [game-port.md](game-port.md)(포트 계약 정본) ·
[rules-skullking.md](rules-skullking.md)(룰 ↔ 코드 1:1) ·
[rules-onecard.md](rules-onecard.md) · [plans/onecard.md](plans/onecard.md)(세 번째 게임 설계·단계) ·
[rules-yacht.md](rules-yacht.md) · [plans/yacht.md](plans/yacht.md)(네 번째 게임) ·
[rules-omok.md](rules-omok.md) · [plans/omok.md](plans/omok.md)(다섯 번째 게임) ·
[rules-artillery.md](rules-artillery.md) · [plans/artillery.md](plans/artillery.md)(일곱 번째 게임) ·
[rules-dambaduk.md](rules-dambaduk.md) · [plans/wall-magic-games.md](plans/wall-magic-games.md)(여덟 번째 게임) ·
[rules-starsquare.md](rules-starsquare.md) · [plans/wall-magic-games.md](plans/wall-magic-games.md)(별자리 수판) ·
[rules-wordtemp.md](rules-wordtemp.md) · [plans/wordtemp.md](plans/wordtemp.md)(열 번째 게임 낱말 온도) ·
[decisions.md](decisions.md)(D-97 ~ D-104, D-123 ~ D-131, D-175 ~ D-183, D-190, D-196, D-200, D-220 ~ D-223, D-274 ~ D-281, D-282 ~ D-288, D-310 ~ D-330)
