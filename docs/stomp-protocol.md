# Mirboard WebSocket / STOMP 프로토콜

> 정본(계약). 2026-07-30 코드 전수 대조로 정합화(T0) — 이벤트/토픽/페이로드는
> 서버 `TichuEvent`·`GameEventBroadcaster`·각 Publisher, 클라 `useStompRoom`·
> `tichuStore.applyEvent` 와 1:1 이다. 변경 시 서버 DTO·클라 미러와 같은 커밋으로.

## 연결

- 엔드포인트: `ws://<host>/ws` (Spring STOMP + SockJS fallback)
- 헤더: `Authorization: Bearer <JWT>` — `StompAuthChannelInterceptor` 가 CONNECT
  단계에서 검증(정지 계정 차단 포함, D-86), 실패 시 `ERROR` 프레임 후 연결 종료.
- 클라는 CONNECT 직후 자기 큐 `/user/queue/...` 와 필요한 토픽을 구독한다.
- 하트비트(D-158): 서버 CONNECTED `heart-beat:10000,10000`(단순 브로커 + `messageBrokerTaskScheduler`). 클라도 10초/10초를 청하고
  하트비트를 놓치면 소켓을 버리고 2초 뒤 다시 붙는다(`discardWebsocketOnCommFailure`). 그 전엔 서버가 0,0 으로 답해 꺼져 있었다.
- Phase 19(#1·#3, D-75): 서버가 `SessionSubscribeEvent`(`/topic/room/{id}`
  `/meta` `/chat` 정규식 매칭)로 세션→방을 `RoomPresence`(Redis 세션 카운터 —
  인스턴스 간 공유, D-96)에 기록하고, `SessionDisconnectEvent` 시
  `RoomDisconnectHandler` 가 처리한다 — **WAITING**(D-134): 플레이어는 준비 해제 +
  `WaitingLeaveGraceScheduler` 유예(`mirboard.waiting.grace-seconds`, 기본 120s) 뒤 미복귀면 leave
  (마지막이면 방 소멸), 같은 방 라이브 세션이 남으면 아무것도 안 함, 관전자는 즉시 stopSpectating
  (관전자0 방 소멸). 방 토픽 재구독이 대기실 유예를 조용히 취소한다(`RECONNECTED` 없음). **IN_GAME**:
  `DesertionGraceScheduler` 가 `mirboard.desertion.grace-seconds`(기본
  **180s**, D-79·D-158) 후 재접속 없으면 탈주 확정(상대팀 승리, `desert_count`+1·
  lose+1·ELO−). **FINISHED**: no-op.
- **D-130 — 진행 킥.** 게임 토픽 그 자체(`/topic/room/{id}` — `/meta`·`/chat`·`/reaction` 은 아님)를 구독할 때와
  REST resync 응답 뒤에, 그 방의 **참가자·관전자**이면 서버가 그 방의 멈춘 진행을 다시 건다: 봇 차례인데 그
  인스턴스에 봇 루프가 없으면 루프를, 상태가 선언한 엔진 타이머가 큐에 없으면 그 타이머를(남은 시간 그대로 — 큐에
  **없을 때만** 더하는 ZADD NX 라 걸린 무장을 덮지 않는다). 턴 데드라인은 건드리지 않는다 — resync 를 반복해도 시간
  초과가 밀리지 않는다. 재기동(배포·자동 정지) 뒤에도 판이 멈춘 채 남지 않게 하려는 것이다.

## 토픽 / 큐 카탈로그

> D-146 — 로비 채팅(`/topic/lobby/chat`·`/app/lobby/chat`)은 없앴다. 방 채팅만 남는다.
> D-155 — 음성 대화 신호는 다음과 같다.
> - 클라 → 서버: `/app/room/{id}/voice` 로 `{ type: JOIN|LEAVE|OFFER|ANSWER|ICE, to?, data? }` 를 보낸다.
> - JOIN·LEAVE: `/topic/room/{id}/voice` 로 `VOICE{ type, from }` 를 공지한다.
> - OFFER·ANSWER·ICE: `/user/queue/room/{id}/voice` 로 `VOICE{ type, from, data }` 를 받는 사람에게만 보낸다.
> - `data` 는 SDP·ICE JSON 문자열이고 서버는 해석하지 않는다(≤16KB).
> - 소리는 P2P 라 서버를 거치지 않는다.
> D-153 — 사람만의 방은 매치 정상 종료 뒤 `/topic/room/{id}/meta` 의 `ROOM_META_UPDATED` 가 `status: WAITING`(IN_GAME→WAITING)을 싣는다(관전자가 자동으로 앉은 `playerIds`). 다음 `IN_GAME` 은 방장 시작.

| 종류 | 목적지 | 흐름 | 내용 |
| --- | --- | --- | --- |
| TOPIC | `/topic/lobby/rooms` | 서버→전체 | 방 목록 변경 (`ROOM_UPDATED`, `ROOM_DESTROYED`) |
| TOPIC | `/topic/room/{roomId}` | 서버→방 | 게임 공개 이벤트 + `PLAYER_DIS/RECONNECTED` + `CHIPS_SETTLED` |
| TOPIC | `/topic/room/{roomId}/meta` | 서버→방 | 대기실 메타 (`ROOM_META_UPDATED`, `ROOM_DESTROYED`, D-290 `ROOM_MEMBER_KICKED`, D-333 `ROOM_START_COUNTDOWN`) — Phase 13C, RoomPage 폴링 대체 |
| TOPIC | `/topic/room/{roomId}/chat` | 서버→방 | 인-게임 채팅 (`CHAT`) — 참가자+관전자 |
| TOPIC | `/topic/room/{roomId}/reaction` | 서버→방 | 이모지 반응 (`REACTION`) |
| QUEUE | `/user/queue/room/{roomId}` | 서버→본인 | `HAND_DEALT`, `CARDS_RECEIVED`(티츄), `HAND_UPDATED`(원카드), `ERROR` |
| APP   | `/app/room/{roomId}/chat` | 클라→서버 | `{ message }` (≤500자, 참가자·관전자만) |
| APP   | `/app/room/{roomId}/reaction` | 클라→서버 | `{ emoji }` (서버 화이트리스트 8종) |
| APP   | `/app/room/{roomId}/action` | 클라→서버 | 게임 액션 (아래 `@action` 판별) |
| APP   | `/app/room/{roomId}/preview` | 클라→서버 | 상태를 바꾸지 않는 미리보기 (D-229 — 포트 ⑧, 씨앗포 `PREVIEW`·얏추 `SHAKE` D-268). 받아들일 수 없는 프레임은 조용히 버리고(ERROR 없음), 게임이 걸러 준 **순번 없는** 공개 이벤트만 `/topic/room/{roomId}` 로. 락·턴 시계와 무관, 버킷 `game-preview` |

## Envelope (서버 → 클라 공통)

```json
{
  "eventId": "9d6f-...",     // 서버가 생성 (dedup 용)
  "seq":     142,             // 방 단위 단조 증가 (room:{id}:seq INCR) — 게임 이벤트만
  "type":    "PLAYED",
  "ts":      1715600000000,
  "payload": { ... }
}
```

- `seq` 는 **순번을 쓰는 게임 이벤트**(`GameEvent.sequenced()` true — `/topic/room/{id}`
  의 엔진 발행분)에만 부여된다. 메타/채팅/반응/프레즌스/`CHIPS_SETTLED`/`ERROR` 는 `seq: null`.
  클라(`useStompRoom`, D-124)는 `seq <= lastSeq` 인 공개 이벤트를 버린다(idempotent). 본인 큐
  이벤트의 seq 는 판정에 쓰지 않는다.
- **D-126 — 비공개 이벤트는 공개 순번을 쓰지 않는다.** 남의 비공개 이벤트가 번호를 쓰면 그
  이벤트를 받지 않는 클라에게 다음 공개 이벤트가 **항상 구멍**으로 보여 resync 를 부른다 — 티츄는
  카드를 낼 때마다 4명 전원이 resync 했다. 그래서 티츄 `HAND_DEALT`/`CARDS_RECEIVED` 와 원카드
  `HAND_DEALT`/`HAND_UPDATED`(D-129)는 `seq: null` 이다. 스컬킹 `HAND_DEALT` 는 아직 순번을 쓴다(라운드당 1회 구멍, D-103 수용).
- **클라 → 서버는 envelope 을 쓰지 않는다.** 액션은 `@action` 판별자를 가진
  bare JSON, 채팅/반응은 `{message}`/`{emoji}` 를 그대로 발행한다. 서버는 클라가
  보낸 어떤 seq 도 신뢰하지 않고 자체 카운터만 쓴다.
- **Phase 5d (클라 리듀서 계약)**: reducer 가 정의된 이벤트(PLAYED, PASSED,
  TURN_CHANGED, TRICK_TAKEN, PLAYER_FINISHED, TICHU_DECLARED, WISH_MADE, WISH_CLEARED,
  DRAGON_GIVEN, PLAYER_READY, PASSING_SUBMITTED, ROUND_ENDED, MATCH_ENDED,
  PLAYER_DISCONNECTED, PLAYER_RECONNECTED, CHIPS_SETTLED) 는 store 부분 패치로
  직접 반영하고, 라이프사이클 이벤트(DEALING_PHASE_STARTED, PASSING_STARTED,
  CARDS_PASSED, PLAYING_STARTED, ROUND_STARTED) 또는 seq gap
  (`seq > lastSeq + 1`) 에서만 REST `/resync` 로 권위 스냅샷을 재취득한다.
  초기 mount 및 STOMP onConnect 직후 `/resync` 는 유지 — onConnect 에서는 **구독을 모두 보낸 뒤에**
  resync 한다(D-130 — 먼저 보내면 서버가 스냅샷을 읽은 뒤·구독을 등록하기 전에 낸 이벤트가 스냅샷에도 프레임에도 없다).
  이 순서는 틈을 **좁힐 뿐 보장은 아니다** — SUBSCRIBE 등록은 서버에서 비동기이고 단순 브로커는 SUBSCRIBE 영수증을
  주지 않는다. 남은 틈은 다음 이벤트의 구멍 판정·탭 복귀 resync·(원카드) 해소 없는 창 resync 가 메운다.
  **순번 판정은 훅만 한다(D-124)** — 기준점은 resync 의 `eventSeq`, 판정은
  `client/src/ws/seqGate.ts`. 게임 스토어는 판정이 끝난 이벤트만 받아 `applied`/`unhandled`/
  `ignored` 만 돌려준다.
- **D-126 — resync 스냅샷과 `eventSeq` 는 같은 시점이다.** `/resync` 는 방 액션 락 안에서
  상태·순번·뷰를 읽는다. 액션은 같은 락 안에서 저장→브로드캐스트(순번 발급)를 끝내므로,
  스냅샷에 반영된 이벤트는 정확히 `seq <= eventSeq` 다 — 그 뒤 이벤트를 두 번 적용하거나
  놓치지 않는다. 락을 약 3초 안에 못 잡으면 예전처럼 잠금 없이 읽는다.
- **D-130 — 기준점보다 낡은 resync 응답은 클라가 버린다.** 서버가 같은 시점으로 읽어도 REST 응답과 STOMP 프레임의
  **도착** 순서는 정해져 있지 않다 — 그 뒤 프레임이 먼저 닿아 반영됐는데 응답을 적용하면 공개 상태와 기준점이
  되돌아간다(사람 차례면 다음 이벤트가 오지 않아 판이 멈춘다). 그래서 클라(`useStompRoom`)는 응답의 `eventSeq` 가
  지금 기준점보다 **작으면** 버리고, 같거나 크면 적용한다. 서버 순번은 방이 살아 있는 동안 줄지 않는다(`RoomSeq`).
  **방이 바뀐 뒤 도착한 이전 방의 응답도 버린다** — 클라는 방 전환(reset)마다 세대를 올리고, 요청 때 잡은 세대와 다른
  응답은 적용하지 않는다(안 그러면 이전 방 응답이 새 방의 기준점을 올려 새 방 스냅샷을 '낡음'으로 버린다).
  **정리된 이전 소켓의 콜백(구독·닫힘)도 무시한다**(D-130) — `deactivate()` 는 비동기라 DISCONNECT 영수증이 올 때까지 그
  소켓의 핸들러가 계속 돌아, 걸러내지 않으면 이전 방의 resync 가 이 세대 검사를 통과하고 늦은 영수증·닫힘이 새 소켓의
  `connected` 를 내린다. 언마운트도 세대를 올려 직전에 보낸 resync 의 늦은 응답을 닫는다.
- **D-329 — 시작 알림은 판 상태 저장 뒤, 클라는 스냅샷 전 이벤트를 적용하지 않는다.** 서버(`RoomService.onGameStart`)는
  방이 IN_GAME 이 됐다는 `ROOM_META_UPDATED`·`ROOM_UPDATED` 를 `GameStartingEvent`(라운드 시작기가 판 상태 저장)를 처리한
  **뒤에** 낸다 — 알림을 보고 붙은 게임판의 첫 resync 가 저장 전에 닿아 `RESYNC_NOT_AVAILABLE`(404)이 되던 틈. 시작기가 던지면
  방을 FINISHED 로 돌린 알림 하나만 나간다(D-364). REST 로 방을
  읽는 길에는 그 틈이 남으므로 클라(`useStompRoom`)는 `RESYNC_NOT_AVAILABLE` 을 250·500·1000·2000·4000ms 로 다시 묻고(타이머는
  하나), 끝내 실패한 resync 는 `errorText` 의 한국어 문구로 알린다(서버 영어 원문 금지). 같은 세대에서 스냅샷이 기준점을 세우기
  전에 온 **순번 있는** 이벤트는 스토어에 적용하지 않고 resync 를 청한다(그 이벤트 뒤에 읽은 스냅샷이 그것을 담는다). 순번 없는
  메타 이벤트는 그대로 넘긴다.

---

## 서버 → 클라 (공개) — `/topic/room/{roomId}`

좌석 식별은 전부 **seat(`playerIds` 인덱스, 0 ~ 정원−1)** 기준이다 — 티츄 0~3, 스컬킹·원카드는 방 인원만큼
(아래 게임별 절). userId 가 필요한 화면은 `Room.playerIds` 로 매핑한다.

**게임 이벤트 (seq 있음)** — 서버 `TichuEvent.envelopeType()` 과 1:1:

| type | payload | 의미 |
| --- | --- | --- |
| `DEALING_PHASE_STARTED` | `{ phaseCardCount: 8\|14 }` | Dealing 단계 시작/전환 (Phase 5b) |
| `PLAYER_READY` | `{ seat }` | 좌석이 Dealing 윈도우 결정을 마침 |
| `PASSING_STARTED` | `{}` | Dealing(14) 마감, 카드 패스 단계 진입 |
| `PASSING_SUBMITTED` | `{ seat }` | 좌석의 패스 카드 제출 완료 |
| `CARDS_PASSED` | `{}` | 4명 모두 제출 후 동시 스왑 완료 (실제 카드는 비공개 큐 `CARDS_RECEIVED`) |
| `PLAYING_STARTED` | `{ leadSeat }` | Playing 단계 진입, Mahjong 보유자 리드 |
| `ROUND_STARTED` | `{ roundNumber, cumulativeScores: {A,B} }` | 새 라운드 시작 (Phase 5c) |
| `PLAYED` | `{ seat, hand: { type, cards, rank, length, phoenixSingle? } }` | 카드 플레이 결과 |
| `PASSED` | `{ seat }` | 트릭 패스 |
| `TURN_CHANGED` | `{ currentTurnSeat }` | 턴 전환 (만료 시각 필드 없음 — 카운트다운은 클라 로컬 근사, Phase 15#6) |
| `TRICK_TAKEN` | `{ takerSeat, trickPoints }` | 트릭 종료/획득 |
| `TICHU_DECLARED` | `{ seat, kind: "TICHU"\|"GRAND_TICHU" }` | 선언 알림 |
| `WISH_MADE` | `{ rank }` | Mahjong 소원 (해소는 `WISH_CLEARED`) |
| `WISH_CLEARED` | `{ rank }` | 활성 소원이 사라짐 — 소원 숫자가 나왔거나 용 트릭 양도(`rules-tichu.md` §9 (b)). D-126 |
| `DRAGON_GIVEN` | `{ fromSeat, toSeat }` | 드래곤 트릭 양도 결과 |
| `PLAYER_FINISHED` | `{ seat, order }` | 좌석 완주 (order 1~) |
| `ROUND_ENDED` | `{ score: { teamAScore, teamBScore, firstFinisherSeat, doubleVictory } }` | 라운드 점수 |
| `MATCH_ENDED` | `{ winningTeam, finalScores: {A,B}, roundsPlayed, mvpUserId?, mvpStat? }` | 매치 종료 (한 팀 ≥목표점 + 점수 다름) |

**메타 이벤트 (seq: null)**:

| type | payload | 의미 |
| --- | --- | --- |
| `PLAYER_DISCONNECTED` | `{ seat }` | 연결 끊김 (D-75) |
| `PLAYER_RECONNECTED` | `{ seat }` | 재접속 완료 |
| `CHIPS_SETTLED` | `{ stacks:{userId:칩}, deltas:{userId:±} }` | D-82 방 단위 테이블 칩(게임 시작 init·매치 종료 정산). 칩 스택은 `/resync` 의 `chips` 로도 제공 |

**별도 토픽의 메타 이벤트**: `ROOM_UPDATED`(방 요약, `/topic/lobby/rooms`),
`ROOM_META_UPDATED`(방 요약, `/topic/room/{id}/meta`), `ROOM_DESTROYED`
(`{ roomId }`, 위 두 토픽 모두), `ROOM_START_COUNTDOWN`(D-333 — `{ roomId, seconds }`, `/topic/room/{id}/meta` 만. 방장이 [N명으로 시작]을 눌렀다 — 화면이 3·2·1 을 띄우고
방장 화면이 끝나면 `/start` 를 부른다. 상태 변화는 뒤따르는 `ROOM_META_UPDATED`), `ROOM_MEMBER_KICKED`(D-290 — `{ roomId, userId }`, `/topic/room/{id}/meta` 만. 방장이
대기실에서 사람을 내보냈다 — `userId` 가 자기면 클라는 "방장이 내보냈어요"를 띄우고 메인으로 간다. 좌석 변화는 뒤따르는
`ROOM_META_UPDATED` 가 싣는다), `CHAT`(`{ userId, username, message }`),
`REACTION`(`{ fromSeat, emoji }`).

---

## 서버 → 클라 (비공개) — `/user/queue/room/{roomId}`

| type | payload | 의미 |
| --- | --- | --- |
| `HAND_DEALT` | `{ seat, cards, phaseCardCount: 8\|14 }` | 8장(Dealing 진입) 또는 14장(전환 후) 손패 스냅샷, 카드를 낸 뒤 남은 손패(D-62). seq: null (D-126) |
| `CARDS_RECEIVED` | `{ seat, received: [{ card, fromSeat }] }` | 패스로 받은 3장 + 출처 (스왑 직후). seq: null (D-126) |
| `ERROR` | `{ code, message }` | 본인의 잘못된 액션 (seq: null) |
| `HAND_UPDATED` | `{ seat, hand, received, handVersion }` | 원카드 — 손패 전체(아래 원카드 절). seq: null (D-129) |

> **D-126 — 본인 큐 배달.** 클라는 늘 `/user/queue/room/{id}` 를 구독하고, Spring 이 이를 본인 세션 목적지
> `/queue/room/{id}-user{세션}` 으로 바꾼다. 그래서 브로커 prefix 는 `/queue` 여야 한다(예전 `/user/queue` 설정에서는
> 바뀐 목적지가 버려져 본인 큐가 한 번도 배달되지 않았고, 매 플레이 resync 가 그걸 가렸다). 클라가 `/queue/...` 를
> **직접** 구독하는 것은 서버가 거절한다(남의 세션 큐 엿보기 방지).

> 재접속 상태 복원은 WS 이벤트가 아니라 **REST `GET /api/rooms/{id}/resync`**
> (docs/api.md) 다. 본인 큐의 메시지는 절대 `/topic` 으로 누출되어선 안 되며,
> 서버 측 직렬화 시 `PrivateHand` 와 `TableView` DTO 를 분리된 타입으로 다룬다.

> **D-108 — 라운드 내역의 진실원**: `ROUND_ENDED` 는 클라 라운드 내역에 한 건을
> **append** 하는 라이브 패치이고, 권위값은 resync 의 `TableView.completedRounds` 다
> (클라가 통째로 **교체**). 라이브만 믿으면 새로고침·재접속·두 번째 기기에서 내역이
> 비므로 둘 다 필요하다 — 어긋나면 다음 resync 가 교정한다.

---

## 클라 → 서버 — `/app/room/{roomId}/action`

envelope 없이 **`@action` 판별자를 가진 bare JSON** 을 보낸다(Jackson
`@JsonTypeInfo(property = "@action")`). 잘못된 액션은 본인 큐 `ERROR` 로만
회신되고 다른 플레이어 상태는 변하지 않는다.

목적지는 게임별로 갈리지 않는다 — 서버가 방의 `gameType` 으로 역직렬화 대상 타입을
고른다(D-98). 아래 표는 **티츄**의 `@action` 목록이며, 알 수 없는 판별자는
`ERROR(INVALID_ACTION)` 으로 회신된다.

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `DECLARE_GRAND_TICHU` | — | Dealing(phaseCardCount=8), 아직 ready 아닐 때만 |
| `DECLARE_TICHU` | — | Dealing(14) 또는 Playing 첫 플레이 전까지 |
| `READY` | — | Dealing 단계 "다음 단계로" 신호 (Phase 5b) |
| `PASS_CARDS` | `toLeft, toPartner, toRight` (각 Card) | Passing 단계, 좌석당 1회 |
| `PLAY_CARD` | `cards: Card[]`, `wishRank?: 2..14` | 일반 플레이 (Phoenix 해석은 서버가 결정). `wishRank` 는 낸 카드에 Mahjong 이 포함될 때만 허용 — 소원은 마작을 내는 액션에 동봉한다(D-109) |
| `PASS_TRICK` | — | 트릭 패스 (리드 차례에는 불가) |
| `GIVE_DRAGON_TRICK` | `toSeat` | Dragon 트릭 획득 직후 — 상대팀 좌석 |

`Card` 직렬화 (서버 `Card` record 와 동일):
```json
{ "suit": "JADE", "rank": 9,  "special": null }
{ "suit": null,   "rank": 0,  "special": "PHOENIX" }
```

---

## 스컬킹 (gameType=SKULL_KING, D-102)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (2~8 가변, D-99).

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `PLACE_BID` | `bid: 0..handSize` | Bidding 단계, 좌석당 1회 (변경 불가) |
| `PLAY_CARD` | `card: SkullCard`, `declaredAs?: "PIRATE"\|"ESCAPE"` | 단수 카드. `declaredAs` 는 티그리스에만 (없으면 `INVALID_TIGRESS_DECLARATION`) |

`SkullCard` 직렬화: `{ "suit": "GREEN"|"PURPLE"|"YELLOW"|"BLACK", "rank": 1..14, "special": null }`
또는 `{ "suit": null, "rank": 0, "special": "PIRATE"|"MERMAID"|"SKULL_KING"|"TIGRESS"|"ESCAPE" }`.

**서버 → 클라 (공개)** — `SkullKingEvent.envelopeType()` 과 1:1:

| type | payload | 의미 |
| --- | --- | --- |
| `BIDDING_STARTED` | `{ roundNumber, handSize }` | 라운드 진입 (handSize = 이 라운드 트릭 수·예측 상한) |
| `BID_SUBMITTED` | `{ seat }` | 예측 제출 사실만 — **값 없음** (§5 동시 공개) |
| `BIDS_REVEALED` | `{ bids: {seat: bid} }` | 전원 제출 → 값 동시 공개 |
| `PLAYING_STARTED` | `{ leadSeat }` | 플레이 단계 진입 |
| `CARD_PLAYED` | `{ seat, card, declaredAs? }` | 카드 제출 (티그리스 선언 포함 — 판정 근거) |
| `TURN_CHANGED` | `{ currentTurnSeat }` | 턴 전환 |
| `TRICK_TAKEN` | `{ winnerSeat, winningCard, trickNumber }` | 트릭 종료 — 이긴 카드 명시(비추이적 판정 표시용) |
| `ROUND_ENDED` | `{ roundNumber, scores: {seat: {bid,won,base,bonus}}, cumulativeScores: {seat: 점수} }` | 라운드 정산 |
| `SEAT_DESERTED` | `{ seat }` | 탈주 확정 (D-104) — 이후 그 좌석은 자동조종 |
| `MATCH_ENDED` | `{ winners: [seat], finalScores: {seat: 점수}, roundsPlayed }` | 10라운드 완주 또는 탈주 조기 종료 (winners 는 공동 승리 가능, 탈주 좌석 제외) |

**서버 → 클라 (비공개)**: `HAND_DEALT` `{ seat, cards: SkullCard[], roundNumber }` —
라운드마다 손패 장수가 다르다(§4). `ERROR` 는 티츄와 공통이며 스컬킹 고유 코드:
`NOT_IN_BIDDING_PHASE`·`NOT_IN_PLAYING_PHASE`·`ALREADY_BID`·`BID_OUT_OF_RANGE`·
`NOT_YOUR_TURN`·`CARD_NOT_OWNED`·`INVALID_TIGRESS_DECLARATION`·`MUST_FOLLOW_LEAD_SUIT`·
`INVALID_STATE_FOR_ACTION`·`SEAT_DESERTED`.

> 이벤트 type 문자열은 게임 간 재사용된다(`TURN_CHANGED` 등) — 토픽이 방 단위이고 방이
> 게임을 하나만 가지므로 충돌이 없다. 클라(S6)는 방의 `gameType` 으로 스토어를 고른다.

> **D-120 — 라운드 사이에 서버는 멈추지 않는다.** `ROUND_ENDED` 직후 **같은 배치**로 다음
> 라운드의 `BIDDING_STARTED`(+ 비공개 `HAND_DEALT`)가 나간다. 그래서 클라는 직전 라운드
> 결과를 `ROUND_END` 단계가 아니라 **다음 라운드 Bidding 동안** 비차단 패널로 보여 준다.
> `ROUND_ENDED` 는 클라 점수표에 라운드 번호 기준으로 **upsert** 하는 라이브 패치이고,
> 권위값은 resync 의 `tableView.completedRounds` 다(통째 교체). `MATCH_ENDED` 의 권위값은
> `tableView.matchResult` — 둘 다 payload 는 그대로이고 진실원만 명시한 것이다. 봇 방은
> 매치 종료 직후 방 메타가 `FINISHED` 로 바뀌는데(메타 토픽과 게임 토픽은 순서가 보장되지
> 않는다), 클라는 이 세션에서 본 IN_GAME→FINISHED 전이면 게임판을 내리지 않는다.

### 액션 처리 단계 (서버)
1. 방 조회 → 좌석 도출(비참가자는 `ERROR(NOT_IN_ROOM)`), `gameType` 으로 엔진 획득
   (`GameEngineProvider.forRoom`). **D-122: 방이 IN_GAME 이 아니면 적용하지 않는다** —
   WAITING 은 `ERROR(GAME_NOT_STARTED)`, FINISHED(탈주 조기 종료·강제 종료 뒤)는
   `ERROR(GAME_NOT_IN_PROGRESS)`. 끝난 방의 상태는 resync 용으로 남아 있어 막지 않으면 늦게
   온 액션이 버려진 라운드를 진행시켰다.
2. `engine.actionType()` 으로 payload 역직렬화 — 실패 시 `ERROR(INVALID_ACTION)`.
3. 방 락 획득 (`SET NX room:{id}:lock TTL=2s`) — 실패 시 본인 큐 `ERROR(BUSY)`.
   락을 잡은 뒤 방 상태를 **다시** 확인한다(D-122 — 탈주 MATCH_ENDED 는 이 락 안에서 방을
   FINISHED 로 만든다).
4. `engine.loadState()` (`room:{id}:state` JSON 역직렬화). 없으면 `ERROR(GAME_NOT_STARTED)`.
5. `engine.apply(state, seat, action)` — 룰 위반 시 `GameActionRejectedException.code()`
   를 그대로 본인 큐 `ERROR` 코드로, 락 해제.
6. 새 상태 저장, `engine.advance(...)` 로 라운드/매치 진행 이벤트 합류,
   순번을 쓰는 이벤트마다 `room:{id}:seq` INCR(D-126 — `sequenced()` false 면 건너뜀),
   envelope 을 공개/비공개로 분기 전송.
7. 재무장(`TurnTimeoutScheduler.onTurnAdvanced` — 세대를 올려 이전 항목을 지우고, 엔진 타이머는 턴 제한과 무관하게(D-128),
   다음 턴 데드라인은 턴 제한이 있을 때만 건다) — D-131 부터
   **락 안**(방송 뒤). resync 가 같은 락 안에서 `turnRemainingMs` 를 읽는다. 재무장이 던져도 잡아 ERROR 로 남기고 다음
   단계로 간다(액션은 이미 저장·방송됐다).
8. 락 해제 후 봇 스케줄(`BotScheduler`) — 쥔 채 걸면 봇 루프가 이 락과 부딪쳐 재시도한다.

> **D-122 — 끝난 방은 진행하지 않는다.** 봇 루프와 턴 타임아웃 발화(D-128 부터 엔진 타이머 발화도)도 위
> 1·3 과 같은 방 상태 가드(락 전·락 안)를 거친다 — 게임 중립 판정이라 엔진 상태로는 매치가 안 끝난 강제
> 종료도 막힌다. 매치를 액션 경로 밖에서 끝내는 쪽(탈주 `MATCH_ENDED`, 호스트·어드민 abort)은
> 턴 데드라인을 취소한다(generation 증가 + `deadlines:turn` 항목 제거 — D-128 부터 엔진 타이머의
> `deadlines:game` 항목도 함께 지운다). 그래서 매치가 끝난 뒤 `CARD_PLAYED`·`TURN_CHANGED` 등이 더 나오지 않는다.
>
> 둘 다 **같은 방 락 안에서** FINISHED 전이와 취소를 한다(락을 최대 약 3초 재시도해 잡는다).
> 락 안 재확인은 락을 쥔 쪽끼리만 직렬화하므로, 락 밖에서 전이하면 "IN_GAME 확인 → apply"
> 사이에 끼어 액션 1건(스컬킹이면 그 액션이 끝낸 라운드의 정산·다음 라운드 시작까지)이 FINISHED
> 뒤에 적용됐다. 예외 하나: abort 는 끊긴 사람이 안 돌아올 때의 탈출구라, 재시도 끝에도 락을 못
> 잡으면(비정상 경합) 거절하지 않고 락 없이 끝낸다 — 그때만 진행 중이던 액션 1건이 FINISHED 뒤에
> 적용될 수 있고, 그 뒤는 위 가드로 멈춘다.

> **D-128 — 엔진 타이머의 해상도.** 시간이 지나면 저절로 일어나는 전이(원카드의 봇 누름·창 만료)는
> `deadlines:game` 에 걸려 **폴링 주기 단위**(`mirboard.scheduling.poll-interval-millis`, 기본 250ms)로 깬다 —
> 만기 시각에 정확히 깨지 않고 다음 폴링에서 발견되며, 락 경합이면 200ms 뒤에 재시도한다. 폴러가 단일 스레드로
> 종류(`turn`·`game`·`desertion`)를 차례로 처리하므로 다른 핸들러가 느리면 그만큼 더 늦는다. 정본은
> `docs/game-port.md` §2.

---

## 원카드 (gameType=ONE_CARD, D-128)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (2~6). 룰 정본은 `docs/rules-onecard.md`.
D-131 부터 공개(`AVAILABLE`)다 — 되돌리기는 설정 `mirboard.onecard.status`(운영 런북 `docs/deploy.md`).

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `PLAY_CARD` | `card: PlayingCard`, `declaredSuit?: Suit` | `declaredSuit` 는 7 에만, 7 이면 필수(아니면 `INVALID_SUIT_DECLARATION`) |
| `DRAW` | — | 공격받는 중이면 누적 장수, 아니면 1장. 낼 수 있어도 먹을 수 있다(§4) |
| `CALL_ONE_CARD` | `raceId` | 경쟁 창 주인만 — "원카드!" |
| `CATCH` | `raceId` | 주인이 아닌 살아 있는 좌석 — "잡기!" |

`PlayingCard` 직렬화: `{ "suit": "SPADE"|"HEART"|"DIAMOND"|"CLUB", "rank": 1..13, "joker": null }`
(A=1, J=11, Q=12, K=13) 또는 `{ "suit": null, "rank": 0, "joker": "BLACK"|"COLOR" }`.

**서버 → 클라 (공개)** — payload 는 증감이 아니라 **결과값**이다(같은 이벤트를 두 번 적용해도 같고, 하나가
빠져도 다음 이벤트에서 맞춰진다):

| type | payload | 의미 |
| --- | --- | --- |
| `MATCH_STARTED` | `{ firstSeat, startCard, handSize, drawPileCount }` | **타입만 정의 — 서버는 시작 때 보내지 않는다**(스컬킹의 첫 라운드와 같다). 시작 상태(분배 직후, §3)는 게임판 진입 resync 의 `tableView` 로 받는다 |
| `CARD_PLAYED` | `{ seat, card, declaredSuit?, handCount, attackStack, direction }` | 낸 뒤의 손패 장수·공격 누적·방향 |
| `CARDS_DRAWN` | `{ seat, count, reason, handCount, drawPileCount, timedOut }` | **장수만**. `reason`: `TURN`·`ATTACK`·`PENALTY`. `timedOut`(D-340): 턴 제한이 지나 서버가 대신 먹었으면 true(구 서버는 없음 = false). 클라는 보낼 수 없다 — 서버 `timeoutAction` 전용 액션 |
| `PILE_RESHUFFLED` | `{ drawPileCount }` | 버린 더미를 섞어 다시 채움(§7.1) |
| `TURN_CHANGED` | `{ seat, direction, attackStack }` | 차례 — `attackStack > 0` 이면 공격받는 중 |
| `RACE_OPENED` | `{ raceId, ownerSeat, slot, jitterX, jitterY, windowMillis }` | 외치기 경쟁 창 — 전원에게 같은 위치. **봇 반응 시각은 싣지 않는다** |
| `RACE_RESOLVED` | `{ raceId, outcome, bySeat }` | `CALLED`·`CAUGHT`·`EXPIRED`·`CANCELLED`(창 중 탈주). 아무도 안 눌렀으면 `bySeat` −1 |
| `PLAYER_ELIMINATED` | `{ seat, reason, cardsHeld, drawPileCount }` | `BANKRUPT`·`DESERTED`. `drawPileCount` 는 손패를 더미에 넣은 뒤 장수(최종값) |
| `MATCH_ENDED` | `{ reason, standings: [{seat, rank, cardsLeft, status}] }` | `reason`: `FINISHED`·`LAST_STANDING`·`NO_HUMANS`·`STALEMATE`. 순위는 1, 1, 3 식. `status`: `FINISHED`(마지막 카드를 냄)·`ALIVE`(끝까지 살아 있음)·`BANKRUPT`·`DESERTED` — `cardsLeft` 는 살아 있으면 남은 장수, 탈락했으면 탈락 순간의 장수 |

**서버 → 클라 (비공개)**: `HAND_DEALT` `{ seat, hand, handVersion }`, `HAND_UPDATED`
`{ seat, hand, received, handVersion }` — 손패 **전체**를 싣는다. `HAND_UPDATED` 는 내기·먹기·벌칙·탈락마다
나간다. `HAND_DEALT` 는 `MATCH_STARTED` 처럼 **타입만 정의**돼 있고 서버는 시작 때 보내지 않는다(1판 = 1라운드라
이후에도 나갈 자리가 없다) — 시작 손패는 게임판 진입 resync 의 `privateHand`(`handVersion` 1)로 받는다.
`handVersion` 은 상태 버전이라 좌석마다 단조 증가하고 resync 의 `privateHand.handVersion` 과 같은 축이다 —
클라는 가진 것보다 낮은 버전을 버린다. `received` 는 이번에 새로 받은 카드(애니메이션용). `ERROR` 원카드
고유 코드: `MATCH_OVER`·`PLAYER_ELIMINATED`·`RACE_IN_PROGRESS`·`NOT_YOUR_TURN`·`CARD_NOT_OWNED`·
`INVALID_SUIT_DECLARATION`·`CARD_NOT_PLAYABLE`·`COUNTER_REQUIRED`·`NO_RACE`·`NOT_RACE_OWNER`·
`OWNER_CANNOT_CATCH`.

**경쟁 창(§9)**:
- `slot` 은 `0..13` — 슬롯 14개(D-161, 예전 8개)는 클라가 화면(뷰포트) 기준 좌표로 정의하는 **프로토콜 상수**다(`client/src/features/onecard/raceSlots.ts`, D-129). `jitterX`·`jitterY` 는
  `−100..100`(슬롯 반경의 백분율). 창 길이 기본 3000ms(`mirboard.onecard.race-window-millis`).
- 창이 열린 동안 `PLAY_CARD`·`DRAW` 는 `RACE_IN_PROGRESS`. `raceId` 가 지금 창과 다르면(이미 닫힘 포함) `NO_RACE`
  — 클라는 "늦었어요" 정도로 보여 주면 된다. 서버가 먼저 처리한 누름이 이기고, 창 끝·봇 시각 직후에 처리된
  누름도 인정한다(D-128). 락 경합으로 `BUSY` 를 받으면 창이 열려 있는 동안 짧게 재시도한다.
- 봇은 창을 열 때 추첨한 반응 시간에 누르고, 아무도 안 누르면 창 끝에 닫힌다 — 둘 다 **엔진 타이머**(D-128,
  `docs/game-port.md` §2)가 서버에서 처리하므로 클라가 보낼 것은 없다.
- **D-130 — 해소 이벤트가 끝내 안 오는 창.** 서버 타이머가 사라졌거나(무장·발화 실패) 해소를 저장한 뒤 방송이 실패하면
  `RACE_RESOLVED` 가 오지 않는다. 클라는 창이 마감 + 1.5초가 지나도 열려 있거나, 그 창을 기다리던 누름이 창이 열린
  채 `NO_RACE` 로 거절되면 **창마다 한 번** resync 한다 — 서버 resync 는 진행 킥으로 사라진 타이머를 다시 건다.
  resync 스냅샷을 받으면 기다리던 누름 표식은 같은 창이라도 비운다(끊긴 사이 보낸 누름은 버려졌을 수 있다). 그 뒤
  늦게 온 그 누름의 `BUSY` 는 창이 열려 있으면 조용히 삼킨다(창 동안 내기·먹기는 막혀 있어 그 `BUSY` 는 누름의 것이다).
- **D-131 — 턴 카운트다운.** 턴 제한이 있는 방이면 게임판이 차례 옆에 남은 시간을 센다. 기준은 서버다 — resync 의
  `turnRemainingMs`(지금 세대 턴 데드라인까지, `docs/api.md`)로 맞추고, 서버가 턴 데드라인을 처음부터 다시 거는 순간의 공개
  이벤트에서 방의 턴 제한부터 다시 센다: `TURN_CHANGED`, 그리고 `PLAYER_ELIMINATED`(차례가 그대로인 탈주 뒤에도 서버는
  데드라인을 다시 건다 — 창이 열려 있지 않을 때). `CARD_PLAYED` 에서 멈추고 창이 열린 동안은 숨긴다(다음 차례가 멈춰 있다 —
  서버도 기다리는 좌석이 없으면 `turnRemainingMs` 를 null 로 준다). 0 이 되면 서버의 시간 초과(먹기)가 다음 이벤트를 낸다.
- **D-130 — 경쟁 결과 로그.** 창이 닫힐 때마다 서버가 INFO 한 줄(`OneCard race resolved: … outcome via owner… by…
  latencyMs windowMs lateMs`)을 남긴다. 사용자별 값이라 메트릭이 아니라 로그로만 둔다. PRESS·TIMER 줄은 저장 전에 찍혀(DESERTION
  은 저장 뒤) 저장 실패 뒤 같은 창이 두 번 찍힐 수 있으므로 `room`+`raceId` 의 마지막 줄이 정본이다(`docs/deploy.md`).

**resync**: `tableView` = `{ phase, seats: [{seat, handCount, eliminated}], topCard, declaredSuit, attackStack,
direction, turnSeat, drawPileCount, race, result }` — `phase` 는 `PLAYING`·`RACE`·`ENDED`, `seats[].eliminated` 는
boolean 이 아니라 탈락 사유 `"BANKRUPT"`·`"DESERTED"` 이고 살아 있으면 `null`, `race` 는
`{ raceId, ownerSeat, slot, jitterX, jitterY, windowMillis, remainingMillis }`(창 끝까지 남은 시간 — 봇 시각 아님),
`result` 는 `MATCH_ENDED` 와 같은 모양. `privateHand` = `{ seat, hand, handVersion }`.

> **순번**: 비공개 `HAND_*` 는 방 순번(`seq`)을 쓰지 않는다(D-129 — D-126 의 `GameEvent.sequenced()` 를 false 로 재정의).
> 받지 않는 좌석에 구멍을 만들지 않으며, 손패의 순서는 `handVersion` 이 지킨다.

## 요트 (gameType=YACHT, 요트 S3)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (1~4). 룰 정본은 `docs/rules-yacht.md`, 설계 `docs/plans/yacht.md`.
D-200 부터 공개(`AVAILABLE`) — 되돌리기는 설정 `mirboard.yacht.status`(운영 런북 `docs/deploy.md`).

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `ROLL` | `held?: boolean[5]` | 홀드 안 한 주사위를 굴린다. `held` 를 실으면 먼저 적용(첫 굴림은 모두 false 여야 한다) |
| `HOLD` | `held: boolean[5]` | 굴림 1·2번째 뒤에만. 지금과 같으면 `HOLD_UNCHANGED` |
| `SCORE` | `category` | `ONES`·`TWOS`·`THREES`·`FOURS`·`FIVES`·`SIXES`·`CHOICE`·`FOUR_OF_A_KIND`·`FULL_HOUSE`·`SMALL_STRAIGHT`·`LARGE_STRAIGHT`·`YACHT` |

`held` 길이가 5 가 아니거나 모르는 칸이면 역직렬화 실패 → `INVALID_ACTION`. 주사위 직렬화는 정수 5개 배열(`[3,3,4,1,5]`).

**클라 → 서버 미리보기**(`/app/room/{roomId}/preview`, D-268 — 액션 아님): `{ "@action": "SHAKE", "shaking": true|false, "n": 번호 }` — 컵을 흔들기
시작했다·멈췄다. 흔드는 동안 1.5초마다 `shaking:true` 를 다시 보낸다(유지). `n` 은 보낸 쪽이 **프레임마다 올리는** 정수(1 ~ 2^53−1, 클라는
시각에서 시작) — 인바운드 채널이 수신 순서를 보장하지 않아 받는 쪽이 낡은 프레임을 버리는 기준이다. 서버는 범위만 보고 그대로 실어 보낸다
(기억하지 않는다, 빠졌거나 범위 밖이면 버림). 시작·유지는 그 좌석이 **지금 굴릴 수 있을 때만**(둘 차례 —
모두 같이면 아직 기록하지 않은 각자 — 이고 굴림이 남았고 다섯 개를 다 고정하지 않음) `DICE_SHAKING` 이 나가고, 멈춤은 살아 있는 좌석이면
나간다. 그 밖에는 조용히 버려진다. `/action` 으로 보내면 `INVALID_ACTION`.

클라(S4)는 `HOLD` 를 탭마다 보내지 않고 마지막 탭 뒤 250ms 에 마스크 전체를 한 번 보낸다 — 탭마다 보내면 방 액션 락 경합으로 뒤의 것이 `BUSY` 로 버려졌다. `ROLL` 은 지금 홀드를 `held` 에 실어 바로 보낸다.

**서버 → 클라 (공개)** — 전부 결과값이고 `DICE_SHAKING` 말고는 모두 방 순번을 쓴다. 요트에는 **엔진의 비공개 이벤트가 없다**(숨길 정보 없음 — `ERROR` 만 본인 큐):

| type | payload | 의미 |
| --- | --- | --- |
| `TURN_CHANGED` | `{ seat, round, turnSeconds }` | 차례 시작 — 주사위 비움·홀드 풀림. `turnSeconds` 는 차례 **전체** 제한(0 = 끔, D-183). 시작 직후 첫 차례는 이벤트 없이 resync 로 |
| `ROUND_STARTED` | `{ round, turnSeconds }` | **D-202 동시 진행**의 라운드 시작 — 살아 있는 모두의 주사위가 빈다(차례대로 진행의 `TURN_CHANGED` 자리). `turnSeconds` 는 라운드 전체 제한 |
| `DICE_HELD` | `{ seat, held }` | 홀드 실시간 공개(D-181) |
| `DICE_ROLLED` | `{ seat, dice, held, rolls, candidates }` | `rolls` 1~3. `candidates` = 그 좌석의 빈 칸 → 지금 주사위 점수(0 포함, 서버 계산 — 클라는 점수를 계산하지 않는다) |
| `DICE_SHAKING` | `{ seat, shaking, n }` | D-268 — 그 좌석이 컵을 흔드는 중(포트 ⑧ 미리보기). **순번 없음**(`seq` 필드 없음, 상태 무변경, resync `tableView` 에 없음). 받는 쪽은 멈춤(`shaking:false`)·그 좌석의 `DICE_ROLLED`·`SCORED`·차례 넘어감에 걷고, 4초 동안 소식이 없으면 스스로 걷는다. 좌석별 마지막 `n` 보다 크지 않은 프레임은 버리고(순서 역전), 그 좌석의 `DICE_ROLLED` 뒤 0.8초 동안은 시작을 받지 않는다(굴림보다 늦게 닿은 그 전의 시작) |
| `SCORED` | `{ seat, category, points, upperSubtotal, bonus, total, auto }` | 기록 뒤 그 좌석의 소계·보너스·총점. `auto` 는 차례 제한 만기 자동 기록 |
| `PLAYER_ELIMINATED` | `{ seat, total }` | 탈주 — 점수표가 멈춘다. 그 좌석의 차례였으면 뒤에 `TURN_CHANGED` 가 온다 |
| `MATCH_ENDED` | `{ reason, placements: [{seat, rank, total, deserted}] }` | `reason`: `FINISHED`·`NO_HUMANS`·`ACTION_LIMIT`. 순위는 1, 1, 3 식, 탈주자는 모두 같은 최하위 |

`ERROR` 요트 코드: `NOT_YOUR_TURN`·`MATCH_OVER`·`NO_ROLLS_LEFT`·`NOTHING_TO_ROLL`·`HOLD_NOT_ALLOWED`·`HOLD_UNCHANGED`·
`NOT_ROLLED_YET`·`CATEGORY_FILLED`·`INVALID_ACTION`.

- **차례 전체 제한(D-183).** 인프라 턴 데드라인은 액션마다 처음부터 다시 걸리므로 요트는 엔진 타이머로 "차례 시작 + `turnSeconds`" 에
  마감을 건다. 만기면 서버가 (안 굴렸으면 한 번 굴리고) 점수가 가장 높은 빈 칸에 기록한다 — `DICE_ROLLED`(필요하면) → `SCORED{auto:true}` →
  `TURN_CHANGED`. 그래서 resync 의 바깥 `turnRemainingMs`(마지막 액션 기준)는 요트에서 쓰지 말고 `tableView.turnRemainingMs`(차례 기준)를 쓴다.
- **동시 진행(D-202, 방 옵션 `TURN_MODE=SIMULTANEOUS`).** 모두가 같은 라운드를 동시에 두므로 `DICE_*`·`SCORED` 가 좌석을 섞어 온다(`seat` 로
  가른다). 다른 좌석이 아직이면 기록 뒤에 아무것도 없고, 마지막 사람이 기록하면 `ROUND_STARTED`. 만기는 아직인 사람 모두
  `DICE_ROLLED`(필요하면)·`SCORED{auto:true}` 를 좌석 순으로 → `ROUND_STARTED`. resync `tableView` 에 `simultaneous: true`, `turnSeat: −1`,
  위쪽 `dice`·`held`·`rolls`·`candidates` 는 비고 좌석별 주사위는 `turns: [{ seat, dice, held, rolls, pending, candidates }]`,
  `turnRemainingMs` 는 라운드 기준. 차례대로 방은 `simultaneous: false`, `turns: []`.

**resync**: `tableView` = `{ phase, seats: [{seat, scores, upperSubtotal, bonus, total, deserted}], round, turnSeat, dice, held, rolls,
candidates, turnRemainingMs, result }` — `phase` 는 `PLAYING`·`ENDED`, `scores` 는 채운 칸만(칸 → 점수), `dice` 는 첫 굴림 전 null,
`turnRemainingMs` 는 제한이 꺼졌거나 끝났으면 null, `result` 는 `MATCH_ENDED` 와 같은 모양. `privateHand` 는 늘 null(비공개 뷰 없음).

---

## 오목 (gameType=OMOK, D-175)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** — 1:1 은 2, 2:2 는 4(팀 = `seat % 2`, 좌석 0·2 대 1·3). 룰 정본은
`docs/rules-omok.md`. D-190 로 공개(설정 `mirboard.omok.status` 기본 `AVAILABLE`).

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `PLACE_STONE` | `x`, `y` (0..18 — 19줄 바둑판, D-193), `slam?` (boolean, 기본 false) | 내 차례만. 흑 금수 자리는 `FORBIDDEN_MOVE`. `slam: true` 는 강하게 두기(D-193·D-195 — 연출 전용, 횟수 제한 없음; 화면은 [두기] 길게 누르기) |
| `RESIGN` | — | 차례와 무관. 2:2 는 팀 패 |

시간 초과 자동 수(`TimeoutPlace`)는 서버 내부 액션이라 **클라가 보낼 수 없다** — Jackson 하위 타입에 등록돼 있지 않다.

**서버 → 클라 (공개)** — 숨길 정보가 없어 **이벤트가 전부 공개**이고 모두 방 순번을 쓴다. payload 는 결과값이다:

| type | payload | 의미 |
| --- | --- | --- |
| `MATCH_STARTED` | `{ firstSeat, seatColors }` | **타입만 정의 — 서버는 시작 때 보내지 않는다.** 시작 상태는 resync 로 |
| `STONE_PLACED` | `{ seat, color, x, y, moveNumber, timedOut, slam }` | `moveNumber` 는 1부터 — 같은 수를 두 번 받아도 같은 판. `timedOut` 은 시간 초과 자동 수. `slam` 은 강하게 두기(D-193) — 받은 모든 화면이 강한 착수 연출을 보여 준다 |
| `TURN_CHANGED` | `{ seat, color, forbidden: [{x, y, kind}] }` | 착수마다 낸다(턴 카운트다운의 기준, D-131). 흑 차례면 그 판의 금수 자리 — `kind`: `DOUBLE_THREE`·`DOUBLE_FOUR`·`OVERLINE`(서버가 계산, 클라 판정 금지) |
| `MATCH_ENDED` | `{ winnerColor, winnerSeats, reason, causeSeat, winLine, totalMoves }` | `reason`: `FIVE`·`RESIGN`·`TIMEOUT`·`DESERTED`·`BOARD_FULL`·`NO_LEGAL_MOVE`. 무승부면 `winnerColor` null·`winnerSeats` []. `causeSeat` 은 기권·시간패·탈주를 만든 좌석(그 밖 −1), `winLine` 은 5목일 때 5점 |

**서버 → 클라 (비공개)**: `ERROR` 뿐 — 오목 고유 코드 `MATCH_OVER`·`NOT_YOUR_TURN`·`OUT_OF_BOARD`·`OCCUPIED`·`FORBIDDEN_MOVE`
(금수 종류는 클라가 이미 받은 `forbidden` 목록에서 읽는다).

**resync**: `tableView` = `{ mode, rule, seatColors, moves: [{seat, x, y, timedOut}], turnSeat, forbidden, timeouts, result, boardSize }` —
`moves` 는 수순 전체(짝수 번째가 흑), `timeouts` 는 좌석별 연속 시간 초과 수, `boardSize` 는 판 줄 수(19, D-193 — 이전 15), `result` 는 `MATCH_ENDED` 와 같은 값(`{ winnerColor,
winnerSeats, reason, causeSeat, winLine }`). **`privateHand` 는 없다** — 비공개 뷰가 없는 첫 게임이다(`docs/game-port.md` §1 설계 판단 2).

## 구름항로 (gameType=CLOUD_ROUTE, D-212·D-213)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (2~4). 룰 정본은 `docs/rules-cloudroute.md`. D-214 로 공개(설정
`mirboard.cloudroute.status` 기본 `AVAILABLE`).

**클라 → 서버 `@action`** — 클라가 보내는 것은 **선택**뿐이다(주사위·가격·통행료는 서버가 정한다). 지금 기다리는 결정과 다른
행동은 `WRONG_DECISION`:

| @action | 추가 필드 | 기다리는 결정(`pending.kind`) |
| --- | --- | --- |
| `ROLL` | — | `ROLL`, `WHIRLPOOL`(더블이면 탈출) |
| `PAY_ESCAPE` · `USE_BUOY` | — | `WHIRLPOOL` |
| `BUY` · `DECLINE` | `buildTo: 0..maxLevel`(BUY) | `PURCHASE` |
| `BUILD` | `buildTo: minLevel..maxLevel` | `BUILD` |
| `TAKEOVER` | — | `TAKEOVER` |
| `HOST_FESTIVAL` | `tile`(후보 안) | `FESTIVAL` |
| `FLY` | `tile`(후보 안) | `FLIGHT` |
| `GIFT_BUILD` | `tile`(후보 안) | `GIFT`(D-216 등불 선물) |
| `SELL` | `tile`(후보 안) | `SALE`(D-217 수동 매각 — 그 칸의 다음 단위를 반값에) |
| `SKIP` | — | `BUILD`·`TAKEOVER`·`FESTIVAL`·`FLIGHT`(선물 `GIFT` 은 건너뛸 수 없다) |

**서버 → 클라 (공개)** — 이벤트가 **전부 공개**다(숨길 손패가 없다). payload 는 결과값(뒤 현금 등):

| type | payload |
| --- | --- |
| `DICE_ROLLED` | `{ seat, die1, die2, doubles, doublesThisTurn }` |
| `TOKEN_MOVED` | `{ seat, from, to, kind: ROLL·FLY·LETTER·WHIRLPOOL, salary, cash }` |
| `LAND_BOUGHT` · `BUILT` | `{ seat, tile, level, paid, cash }` |
| `TOLL_PAID` | `{ payer, owner, tile, amount, monopoly, festival, payerCash, ownerCash }` |
| `TAKEN_OVER` | `{ buyer, seller, tile, price, buyerCash, sellerCash }` |
| `LETTER_DRAWN` | `{ seat, letter, deckCount, reshuffled }` — 더미 **순서는 싣지 않는다**(장수만) |
| `MONEY_CHANGED` | `{ seat, delta, reason: CUSTOMS·LETTER·ESCAPE·FLIGHT, cash }` — 은행과의 돈 |
| `MONEY_TRANSFERRED` | `{ from, to, amount, reason: ISLAND_FEAST·WIND_SHARE, fromCash, toCash }` |
| `WHIRLPOOL_ENTERED` · `ESCAPE_FAILED` · `WHIRLPOOL_LEFT` | `{ seat }` · `{ seat, failedEscapes }` · `{ seat, method: DOUBLES·PAID·BUOY·SERVED }` |
| `FESTIVAL_HOSTED` · `FESTIVAL_CLEARED` | `{ seat, tile }` · `{ tile }` |
| `ASSETS_LIQUIDATED` | `{ seat, sales: [{ tile, land, levelAfter, received }], cash }` — 자동 청산(§10) |
| `PLAYER_ELIMINATED` | `{ seat, reason: BANKRUPT·DESERTED, creditor, returnedTiles, cashForfeited }` |
| `TURN_CHANGED` | `{ seat, round }` |
| `DECISION_REQUIRED` | `{ seat, pending }` — 결정이 바뀔 때마다. `pending` 은 `kind` 판별자(`ROLL`·`WHIRLPOOL{canPay,canUseBuoy}`·`PURCHASE{tile,maxLevel}`·`BUILD{tile,minLevel,maxLevel}`·`TAKEOVER{tile,owner,price}`·`FESTIVAL{candidates}`·`FLIGHT{candidates,free}`·`GIFT{candidates}`·`SALE{debt,creditor,reason,tile,monopoly,festival,candidates}` — D-216: `free` 는 정류장 무료권, D-217: 매각 결정은 내 차례에 낼 돈이 모자랄 때) |
| `MATCH_ENDED` | `{ result: { reason: LAST_STANDING·NO_HUMANS·ROUND_LIMIT, rounds, standings: [{seat, rank, totalAssets, cash, status}] } }` |

**서버 → 클라 (비공개)**: `ERROR` 만. 고유 코드 `MATCH_OVER`·`PLAYER_ELIMINATED`·`NOT_YOUR_TURN`·`WRONG_DECISION`·
`INVALID_LEVEL`·`INVALID_TILE`·`INSUFFICIENT_FUNDS`·`NO_BUOY`.

**턴 시계**: 서버는 성공한 전이마다 턴 데드라인을 처음부터 다시 건다 — 한 차례에 결정이 여럿이면 결정마다 다시 센다. 클라는
`DECISION_REQUIRED`·`PLAYER_ELIMINATED` 에서 방의 턴 제한부터 다시 세고, resync 의 `turnRemainingMs` 로 맞춘다(D-131 과 같은 기준).

**resync**: `tableView` = `{ phase, seats: [{seat, cash, position, trapped, failedEscapes, holdsBuoy, eliminated, totalAssets}],
tiles: [{tile, owner, level}], festivalTile, round, roundLimit, turnSeat, doublesThisTurn, pending, lastDice, deckCount, discard,
result }`. `privateHand` 는 늘 `null`(본인 전용 정보가 없다 — 내 좌석은 방의 좌석 목록에서 찾는다).

---

## 씨앗포 (gameType=ARTILLERY, D-220~D-229)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (2~4, 엔진은 6까지). 룰 정본은 `docs/rules-artillery.md`, 설계
`docs/plans/artillery.md`. 완성(S3 공개) 전에는 `DISABLED` — 카탈로그에도 안 보인다(설정 `mirboard.artillery.status`).
방 설정 `TEAM_MODE`(D-225) 가 `TEAMS_2V2` 면 4인 2:2 팀전(팀 = 좌석 홀짝). 차례는 개인전·팀전 모두 **누적 딜레이가 가장 작은 포대**(D-226).

**클라 → 서버 `@action`** — 차례 주인은 `MOVE` 를 여러 번 보낸 뒤 `FIRE`·`SKIP` 하나로 차례를 끝낸다(D-228 — 걸으면 바로 확정. `FIRE.moveDx`
도 그대로 — 봇·옛 클라는 `FIRE` 하나로 걷고 쏜다). 서버는 같은 세션의 프레임 순서를 보장하지 않으므로 클라는 `MOVE` 를 **한 번에 하나만**
보내고(내 좌석의 `UNIT_MOVED`·`ERROR` 가 와야 다음), `FIRE` 도 응답 안 온 `MOVE` 뒤에 보낸다. `BUSY` 면 한 번 다시 보낸다. 판 시작에는 고르기
단계(`PICKING`, D-224)가 있다:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `PICK` | `unit`(`SPROUT`·`ACORN`·`DANDELION`) | 고르기 단계에서만, 좌석마다 한 번. 전원이 동시에 — 15초 안에 안 고르면 새싹포(엔진 타이머) |
| `FIRE` | `moveDx`(−130~130, 0 = 안 움직임) · `angle`(0~180, 0 = 오른쪽 · 90 = 위) · `power`(0~100) · `shell`(`PEA`·`PUMPKIN`·내 고유 특수탄 `VINE`/`CHESTNUT`/`SPORE`, 생략하면 `PEA`) · `item`(`WATERING_CAN`·`PINWHEEL`·`TWIN_SEED`, 생략 가능 — 한 차례 하나) | 서버가 (물뿌리개) → 이동 → 탄도 → 폭발 → 낙하를 한 번에 계산한다(겹씨앗이면 탄도~낙하 한 번 더) |
| `MOVE` | `dx`(−130~130, 0 아님) | D-228 — 그 자리에서 걷고 확정(`UNIT_MOVED`). 한 걸음도 못 가면 `CANNOT_MOVE`. 차례는 계속(걷다 탈락하면 끝) |
| `SKIP` | — | 차례 넘기기(시간 초과도 같다). 딜레이 80 + 이번 차례 `MOVE` 로 쓴 연료의 이동 딜레이 |

**클라 → 서버 미리보기**(`/app/room/{roomId}/preview`, D-229 — 액션 아님): `{ "@action": "PREVIEW", angle, shell, n }` — 포신 각도 0~180, 고른 탄
(생략 가능), `n` 은 그 차례 안에서 1씩 올리는 번호. **힘은 필드가 없다**(실어 보내도 버린다). 차례 주인·`AIMING` 일 때만 `AIM_PREVIEW` 가 나가고
그 밖은 조용히 버린다. `/action` 으로 보내면 `INVALID_ACTION`. 클라(D-251): 바뀌었을 때 250ms 마다 + 2초마다 유지(resync 뒤를 메운다), `MOVE` 는 250ms 박자로 한 번에 하나.

**서버 → 클라 (공개)** — 숨길 정보가 없어 전부 공개, `AIM_PREVIEW` 말고는 모두 방 순번을 쓴다. payload 는 결과값이다:

| type | payload | 의미 |
| --- | --- | --- |
| `UNIT_PICKED` | `{ seat }` | 고르기 단계 — 그 좌석이 골랐다(**무엇을** 골랐는지는 없음, 다 고를 때까지 숨김) |
| `UNITS_REVEALED` | `{ units: [UnitView] }` | 고르기 끝(마지막 선택·마감·탈주) — 전원의 `kind`·체력·특수탄·아이템. 바로 뒤에 첫 `TURN_CHANGED` |
| `TURN_CHANGED` | `{ seat, turnNo, wind, cloudLevel, delays, queue }` | 차례 시작 — 연료는 그 포대 종류의 가득(`units[].fuel`). `wind` −10~10(양수 = 오른쪽). `delays` 좌석 순 누적 딜레이, `queue` 앞으로의 차례 순서(살아 있는 좌석, 지금 차례 주인부터 — D-226) |
| `SHOT_RESOLVED` | `{ report }` | 발사 대본 하나 — 아래. 이 뒤 `report.durationMs` 동안 **아무의 차례도 아니다**(연출 대기, 엔진 타이머) |
| `TURN_SKIPPED` | `{ seat, reason }` | `SKIP`·`TIMEOUT`(차례 전체 마감 — 엔진 타이머, D-228). 바로 뒤에 `TURN_CHANGED` |
| `UNIT_MOVED` | `{ seat, turn, path: [x, y …], toX, toY, fuelLeft, fall, hpAfter, eliminated }` | D-228 — `MOVE` 확정(순번 있음, 결과값). `path` 걸음마다 발 칸(출발점 제외), `fall` = `{seat, x, fromY, toY, damage, hpAfter, intoCloud}` | null, `eliminated` = `KNOCKED_OUT`·`CLOUD_SEA` | null — 탈락이면 그 차례 끝: 판이 끝나면 바로 `MATCH_ENDED`, 아니면 연출 대기(`RESOLVING`, `lastShot` 없음) 뒤 `TURN_CHANGED` |
| `AIM_PREVIEW` | `{ seat, turn, angle, shell, n }` | D-229 — **순번 없음**(상태 무변경, `seq` 필드 없음). `shell` 은 그 포대가 지금 쏠 수 있는 탄일 때만(아니면 null), 힘·위치 없음. 받는 쪽은 `turn` 이 지금 차례이고 `n` 이 지금까지 본 최대보다 클 때만 쓴다(락 없이 읽어 `SHOT_RESOLVED` 뒤에 올 수 있다) |
| `UNIT_ELIMINATED` | `{ seat, cause, cloudLevel }` | 발사 밖의 탈락 — `CLOUD_SEA`(구름 밀물)·`DESERTED`. 발사로 인한 탈락은 대본 안에 |
| `MATCH_ENDED` | `{ reason, placements: [{seat, rank, hp, deserted}], teams, winnerTeam }` | `reason`: `LAST_STANDING`·`ALL_DOWN`·`NO_HUMANS`. 순위는 1, 1, 3 식, 탈주자는 모두 같은 최하위. 팀전(`teams`)이면 이긴 팀(좌석 홀짝 0·1) 전원 1위·`winnerTeam`, 무승부면 `winnerTeam` null(D-225). 판을 끝낸 발사면 `SHOT_RESOLVED` 바로 뒤(연출 대기 없음) |

`report` = `{ seat, angle, power, shell, item, wind, heal, move, stages, eliminated, units, durationMs }` (S4 — D-224 에서 `shot`·`damages`·`falls` 가 `stages` 로 들어갔다):

- `item` 은 쓴 아이템(없으면 null), `heal` = `{ amount, hpAfter }` 물뿌리개로 오른 체력(안 썼으면 null — 재생 시작에 바로 반영).
- `move` = `{ path: [x, y, x, y …], toX, toY, fuelLeft, fall }` — 걸음마다 발 칸. 서버가 실제로 걸은 결과라 클라 미리보기와 다를 수 있다(서버가 이긴다). `fall` 은 걷다 떨어졌을 때만.
- `stages` = 발 하나마다 `{ shots, damages, falls }` — 보통 1개, 겹씨앗이면 2개(두 번째는 첫 단계가 바꾼 지형·자리에서), 걷다 탈락하면 빈 목록.
  - `shots` = `[{ path: [x, y …], end, impactX, impactY, crater, hitSeat, startTick, ticks }]` — `path` 는 출발점부터 2틱(1/30초)마다 한 칸 좌표 + 끝점,
    `startTick` 은 단계 시작부터의 출발 틱, `ticks` 는 이 씨앗이 난 틱 수. `end`: `TERRAIN`·`UNIT`(직격 `hitSeat`)·`OUT`·`CLOUD`·`EXPIRED`·`SPLIT`.
    홀씨탄은 `[갈라지기 전(SPLIT, crater 없음), 씨앗 셋(startTick = 갈라진 틱)]`.
  - `crater` = `{ x, y, r, fill, spare }` | null — 지형 연산. `fill` 이 거짓이면 원을 지우고, 참(덩굴탄)이면 원을 채우되 `spare`(몸 중심 x, y …)
    마다 반경 7 안은 비운다. 클라는 대본의 연산을 **단계 → 씨앗 순서대로** 서버와 같은 정수 원으로 적용한다.
  - `damages` = `[{seat, amount, hpAfter, direct}]`(씨앗 피해의 합), `falls` = `[{seat, x, fromY, toY, damage, hpAfter, intoCloud}]`.
- `eliminated` = `[{seat, cause}]`(`KNOCKED_OUT`·`CLOUD_SEA` — 두 단계여도 한 순간), `units` = 해소 뒤 전체 `[{seat, x, footY, hp, alive}]`.

**서버 → 클라 (비공개)**: `ERROR` 뿐 — 씨앗포 코드 `NOT_YOUR_TURN`(연출 대기 중·고르기 중 `PICK` 밖 액션·두 번째 `PICK` 포함)·`MATCH_OVER`·`OUT_OF_RANGE`(`MOVE.dx` 0 포함)·`NO_AMMO`(남의 특수탄 포함)·`NO_ITEM`·`CANNOT_MOVE`(D-228)·`INVALID_ACTION`(`/action` 의 `PREVIEW` 포함).

**resync**: `tableView` = `{ phase, seatCount, width, height, units: [UnitView], terrain, turnSeat, turnNo, wind, cloudLevel, suddenDeathTurn,
fuel, resolveRemainingMs, pickRemainingMs, lastShot, result, teams, turnOrder, queue, delays, turnRemainingMs }` — `UnitView` = `{seat, x, footY, hp, pumpkins, alive, outCause, kind, picked, maxHp,
fuel, special, specials, items, team, delay}`(`team` 팀전이면 좌석 홀짝·개인전이면 좌석, `delay` 누적 딜레이 — D-225·D-226; 고르기 중엔 `kind`·`special` 이 null 이고 `picked` 만 보인다), `phase` 는 `PICKING`·`AIMING`·`RESOLVING`·`ENDED`,
`terrain` 은 640열 각각의 흙 구간 `[시작, 끝, 시작, 끝 …]`(위에서부터, 양끝 포함 — 약 15KB), `resolveRemainingMs`·`lastShot` 은 연출 대기
중에만(다시 들어온 클라가 재생 중인 장면의 끝을 맞춘다), `pickRemainingMs` 는 고르기 중에만. `turnOrder` 는 `DELAY`(배포 전 판은 `SEAT`),
`queue` 는 고르기·끝 밖에서 앞으로의 차례 순서, `delays` = `{ shells: {PEA: 100, …}, items: {…}, skip, fuelPerDelay }` 딜레이 표(화면 안내용 — 판정은 서버). `fuel` 은 지금 차례 포대의 **남은** 연료(이번 차례 `MOVE` 로 쓴 만큼 줄어 있다 — D-228), `turnRemainingMs` 는
`AIMING` 차례 전체 마감까지 남은 시간(엔진 계산 — `MOVE` 를 해도 차례 시작 기준, 차례 시계가 없는 옛 판은 null). 바깥 `turnRemainingMs`(인프라 — 마지막 액션
기준)는 `MOVE` 뒤에 틀리므로 씨앗포 클라는 `tableView.turnRemainingMs` 를 쓴다. **매치 시드는 싣지 않는다**(다음 바람을 계산할 수 있다).
`privateHand` 는 고르기 중 내가 골랐을 때만 `{ pickedKind }`, 그 밖에는 null.

---

## 담바둑 (gameType=DAMBADUK, D-274~D-278)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (2~3). 룰 정본은 `docs/rules-dambaduk.md`. **아직 공개 전** — 설정
`mirboard.dambaduk.status` 기본 `DISABLED`(S4 에서 `AVAILABLE`). 좌표 `(x, y)` 는 0..6, 담은 면 번호 0..83(0~41 = 가로 이웃 사이 `y·6+x`,
42~83 = 세로 이웃 사이 `42+y·7+x`), 방향은 `UP`·`RIGHT`·`DOWN`·`LEFT`.

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `PLACE_STONE` | `kind` (`STRAIGHT`·`BENT`), `x`, `y` | 배치 단계, 내 차례만. 2인은 `STRAIGHT` 만(꺾은돌은 고정 칸에서 시작) |
| `MOVE_STONE` | `stoneId`, `path` (방향 1~2개), `wall` (도착 칸 기준 방향), `jump?` (boolean, 기본 false) | 옮기고 담 세우기 — 떼어 보낼 수 없는 한 액션. `jump` 는 3인으로 시작한 판에서 사람마다 1번 |

시간 초과 자동 수(`TimeoutAct`)는 서버 내부 액션이라 **클라가 보낼 수 없다** — Jackson 하위 타입에 등록돼 있지 않다.

**서버 → 클라 (공개)** — 숨길 정보가 없어 **이벤트가 전부 공개**이고 모두 방 순번을 쓴다. 터·점수·고를 수 있는 수는 **서버가 계산해 싣는다**(클라 판정 금지):

| type | payload | 의미 |
| --- | --- | --- |
| `STONE_PLACED` | `{ seat, stoneId, kind, x, y, timedOut }` | 배치. `timedOut` 은 시간 초과 자동 배치 |
| `STONE_MOVED` | `{ seat, stoneId, path, fromX, fromY, toX, toY, wall, wallFace, jumpedFace, timedOut }` | 옮김 + 담. `jumpedFace` 는 담 넘기로 없앤 면(없으면 −1) — 같은 차례에 그 면에 다시 세울 수 있어 `wallFace == jumpedFace` 일 수 있다 |
| `TURN_CHANGED` | `{ seat, phase, territory, placeKinds, options }` | 액션마다 낸다(턴 카운트다운의 기준, D-131). `territory` = `{ regions: [{cells, kind, owner, seats}], scores, largest }`(`kind`: `HOME`·`CONTESTED`·`EMPTY`), 배치 단계면 `placeKinds`, 옮김 단계면 `options: [{stoneId, path, toX, toY, jump, jumpedFace, walls}]` |
| `TURN_SKIPPED` | `{ seat }` | 옮길 수 있는 수가 없어 그 차례를 건너뜀 |
| `SEAT_OUT` | `{ seat, reason, removedStoneIds }` | 빠짐(`reason`: `TIMEOUT` 연속 2번째 시간 초과 · `DESERTED`). 3인이면 그 돌을 치웠다(담은 그대로) — 뒤에 같은 좌석이라도 `TURN_CHANGED` 가 다시 온다. 2인은 바로 `MATCH_ENDED` |
| `MATCH_ENDED` | `{ reason, standings: [{seat, score, largest, rank, exit}], winners, draw, causeSeat, territory, moveCount }` | `reason`: `SEPARATED`·`FROZEN`·`LAST_STANDING`·`TIMEOUT`·`DESERTED`. 무승부면 `winners` [] |

**서버 → 클라 (비공개)**: `ERROR` 뿐 — 담바둑 고유 코드 `MATCH_OVER`·`NOT_YOUR_TURN`·`WRONG_PHASE`·`OUT_OF_BOARD`·`NO_STONE_LEFT`·`OCCUPIED`·
`NOT_YOUR_STONE`·`BAD_PATH`·`JUMP_UNAVAILABLE`·`PATH_BLOCKED`·`WALL_IN_PATH`·`JUMP_WITHOUT_WALL`·`WALL_SIDE_TAKEN`(이 순서로 판정, 룰 §4.5).

**resync**: `phase` = `PLACING`·`PLAYING`·`ENDED`, `tableView` = `{ seatCount, firstSeat, seatColors, phase, stones: [{id, seat, kind, x, y}], walls,
placementQueue, turnSeat, jumpsLeft, timeouts, exits, moveCount, territory, placeKinds, options, result }` — `seatColors` 는 좌석별 색 번호(0 흑 · 1 백 · 2 셋째),
`result` 는 `MATCH_ENDED` 의 `{reason, standings, winners, draw, causeSeat}`. **`privateHand` 는 없다**(오목과 같다).

## 별자리 수판 (gameType=STAR_SQUARE, D-282~D-287, D-294)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (1~4). 룰 정본은 `docs/rules-starsquare.md`. 모두가 **같은 퍼즐을 동시에** 푼다 — 차례가 없다.
판은 길이 N² 정수 배열(0 = 빈 칸, 칸 번호 `행 × N + 열`), N = 3·4·5. 시간은 남은 ms 로 싣는다(절대 시각 아님).

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `SYNC` | `puzzle`(지금 퍼즐 번호), `version`(퍼즐마다 올리는 번호), `grid`(내 판 전체, 단서 칸 포함) | 0.4초에 한 번까지 모아 보낸다(완성처럼 보이면 바로). 멱등·마지막 판이 이김 — 같은 버전·같은 판은 받되 무변화 |

준비 끝·마감·봇 진행·결과 보기 끝은 서버 엔진 타이머다(클라가 보낼 수 없다).

**서버 → 클라 (공개)** — 전부 순번 있음. **푸는 중인 남의 판 숫자와 정답은 어디에도 없다**(진행도 수만 — 끝난 퍼즐만 모두의 판·정답 공개):

| type | payload | 의미 |
| --- | --- | --- |
| `PUZZLE_STARTED` | `{ index, count, size, magicSum, clues, limitMs, filled, lines }` | 퍼즐 공개(준비 3초 뒤 모두 동시). `filled`·`lines` 는 단서 판의 진행도 |
| `PROGRESS` | `{ seat, filled, lines }` | 진행도가 바뀜(한 번만 쓰인 값만 셈 — 룰 §5.1) |
| `SOLVED` | `{ seat, place, elapsedMs }` | 완성. 그 좌석 진행도는 N²·2N+2 |
| `CLOSING` | `{ remainingMs }` | 첫 완성으로 마감이 당겨짐(15초 또는 퍼즐 제한 중 이른 쪽 — D-294) |
| `PUZZLE_ENDED` | `{ index, reason, results: [{seat, rank, points, solved, elapsedMs, filled, lines, deserted}], grids, solution, totals, nextInMs }` | `reason`: `ALL_SOLVED`·`CLOSED`·`TIME_UP`. 마지막 퍼즐이면 `nextInMs` 0 이고 곧바로 `MATCH_ENDED` |
| `SEAT_DESERTED` | `{ seat }` | 탈주 |
| `MATCH_ENDED` | `{ reason, placements: [{seat, rank, points, firsts, deserted}] }` | `reason`: `FINISHED`·`NO_HUMANS`·`LAST_SEAT` |

**서버 → 클라 (비공개)**: `PEER_BOARD` `{ viewer, puzzle, seat, grid }`(D-294 — **순번 없음**) — 아직 푸는 좌석 `seat` 의 판. **이 퍼즐을 완성한 살아 있는 사람 좌석의
본인 큐로만** 간다(아직 푸는 좌석·봇·탈주한 좌석·방 관전자에게는 가지 않는다). 그 좌석의 판이 바뀐 전이(받아들인 `SYNC`·봇 이정표)와, 받는 좌석이 완성한 전이(남은 판 전부)에
덧붙는다. 그리고 `ERROR` — 별자리 수판 고유 코드 `MATCH_OVER`·`NOT_IN_PLAY`·`PUZZLE_CLOSED`·`STALE_SYNC`·`ALREADY_SOLVED`·`BAD_GRID`·`CLUE_CHANGED`
(이 순서로 판정, 룰 §7.1). `PUZZLE_CLOSED`·`STALE_SYNC`·`ALREADY_SOLVED` 와 인프라 `BUSY` 는 클라가 문구 없이 처리한다(`BUSY` → 150ms 뒤 지금 판을 새 버전으로).

**resync**: `phase` = `INTRO`·`PLAYING`·`RESULT`·`ENDED`, `tableView` = `{ phase, puzzleIndex, puzzleCount, size, magicSum, clues, remainingMs, closing,
seats: [{seat, filled, lines, solved, solvePlace, elapsedMs, points, firsts, deserted}], lastPuzzle, result }` — 준비 단계는 퍼즐을 숨긴다(`size` 0, `clues` null).
`lastPuzzle` 은 방금 끝난 퍼즐(결과 보기·끝)의 `{index, reason, results, grids, solution}`. **`privateHand` = 내 판** `{ puzzleIndex, grid, version, solved, peers: [{seat, grid}] }`
(준비 단계·봇·관전자는 없음) — 재접속한 클라는 이 버전보다 큰 번호부터 보낸다. `peers` 는 내가 이 퍼즐을 완성했을 때만 아직 푸는 좌석들의 판이고(D-294), 그 밖에는 빈 목록이다.

## 낱말 온도 (gameType=WORD_TEMP, D-310~D-330 — D-330 공개, 되돌리기 `MIRBOARD_WORD_TEMP_STATUS`)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (3~6). 룰 정본은 `docs/rules-wordtemp.md`(§12 가 표의 정본). 시간은 남은 ms 로 싣는다.
`round`·`turnNo`·`attempt` 는 늦게 도착한 프레임을 거르는 기준이다(지금과 다르면 `NOT_YOUR_PHASE`).

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `SELECT_WORD` | `round`, `index`(내 후보 번호 0 부터) | 모두, `WORD_SELECT`. 한 번 고르면 못 바꾼다 |
| `SUBMIT_HINT` | `turnNo`, `attempt`, `text` | 출제자, `HINT`. 서버가 NFC·공백 제거·한글 1~10자 검사 |
| `END_HINTS` | `turnNo`, `attempt` | 출제자, 힌트 1개 이상·채점 중 아님 |
| `SUBMIT_GUESS` | `turnNo`, `attempt`, `text`(빈 문자열 = 패스) | 추리자, `GUESS`. 한 번만 |
| `FLAG_TEMP` | `text`(힌트 낱말), `direction?`(`LOW`·`HIGH`·`UNSURE` — 없으면 `UNSURE`) | D-323 "온도가 이상해요" — 판에 앉은 사람, 이 출제 차례에 온도가 확정된 힌트. 판을 바꾸지 않는다. 좌석당 한 판 10번·힌트당 한 번 |
| `SKIP_WAIT` | `turnNo`, `attempt`, `phase` | D-330 [다음으로] — 판에 앉은 사람, `ATTEMPT_RESULT`·`TURN_END` 동안. 두 번째부터는 무변경(거절 없음). 판에 남은 사람(봇 제외)이 모두 누르면 마감을 기다리지 않고 다음 단계 |
| `TICK` | `turnNo`, `attempt`, `phase` | 서버 `timeoutAction` 용 — 그 단계의 마감이 지났을 때만 엔진 타이머와 같은 전이, 아니면 무변경(클라가 보내도 해가 없다) |

단계 마감·봇의 힌트와 추리·**실시간 채점 결과 반영**은 서버 엔진 타이머다(클라가 보낼 수 없다).

**서버 → 클라 (공개)** — 전부 순번 있음. **후보·진행 중인 정답·공개 전 추리는 어디에도 없다.** 힌트와 온도는 D-320 뒤로 비밀이 아니다 — 낼 때마다 공개 이벤트로 온다:

| type | payload | 의미 |
| --- | --- | --- |
| `WORD_SELECT_STARTED` | `{ round, remainingMs }` | 낱말 고르기 시작. **판 시작 때도 온다**(D-319 — 상태를 저장한 뒤에 방송한다. 첫 resync 가 저장보다 빨라 빈손인 클라가 이것을 받고 다시 resync 한다) |
| `WORD_SELECTED` | `{ seat }` | 골랐다(무엇인지는 없다). 마감 때 안 고른 좌석·봇도 한꺼번에 |
| `TURN_STARTED` | `{ turnNo, round, setterSeat }` | 출제 차례 시작 |
| `HINT_PHASE_STARTED` | `{ turnNo, attempt, remainingMs }` | 힌트 단계 |
| `HINT_COUNT` | `{ count, max }` | 이번 차수 힌트 개수(확정 + 채점 중, 최대 10). 무효가 되면 줄어든 값이 다시 온다 |
| `HINT_SCORED` | `{ seat, text, temp, count }` | **힌트 하나가 모두에게 공개됐다**(D-320 — `seat` 는 출제자). 표 힌트·이미 실시간으로 매긴 힌트(D-325 메모리 지도)는 `SUBMIT_HINT` 에 바로, 처음 보는 표 밖 힌트는 채점 뒤(보통 2~3초). `temp` 가 이번 차수의 기준 온도 이상이면 곧바로 `HINT_REVEALED`·`GUESS_PHASE_STARTED` 가 뒤따른다 |
| `HINT_PENDING` | `{ seat, text }` | 표 밖 낱말이 채점 중이다(낱말은 모두에게 보인다). 풀릴 때까지 새 힌트·[그만 내기]는 `SCORING_IN_PROGRESS` |
| `HINT_VOID` | `{ seat, text, reason, count }` | 채점 중이던 낱말이 무효가 됐다 — `NOT_A_NOUN`(채점기가 힌트로 쓸 수 없다고 본 낱말 — 옛 이름, 화면은 "명사가 아니다"라고 하지 않는다 D-323)·`SCORING_FAILED`(8초·실패·거절). 개수를 돌려준다. 출제 차례가 끝나며 버려진 채점 중 낱말에는 오지 않는다(`TURN_ENDED` 때 지운다) |
| `HINT_REVEALED` | `{ attempt, text, temp, floor, floorMet }` | **힌트 단계 끝**(D-320) — 그 차수의 가장 높은 힌트(`text`·`temp`, 힌트가 없었으면 null·−1), 기준 온도 `floor`, 넘겼는지 `floorMet`. 못 넘겼어도 추리로 간다 — 전원 오답이면 출제자는 그 차수 0점. **확정 힌트가 0개(`text` null)면 추리 없이 곧바로 `TURN_ENDED{NO_HINTS}`** 가 뒤따른다(D-325 — `GUESS_PHASE_STARTED` 없음) |
| `GUESS_PHASE_STARTED` | `{ attempt, remainingMs, seats }` | 추리 단계, 추리할 좌석들 |
| `GUESS_SUBMITTED` | `{ seat }` | 냈다(내용 없음) |
| `GUESSES_REVEALED` | `{ attempt, guesses: [{seat, text, pass, correct, masked}], setterSeat, setterGain, guessGain, scores: [{seat, delta, total}], remainingMs }` | 동시 공개. 금칙어를 품은 답은 `text` 가 `···`(원문 없음). `setterGain` = 출제자가 받은 점수(차수 점수 1·1·2·2·3 × 라운드, 아무도 못 맞히고 기준을 넘겼을 때만), `guessGain` = 맞힌 사람마다 받은 점수(정답 점수 4·4·3·3·2 × 라운드, D-367 — 없으면 0), 둘 다 `scores` 의 증감과 같은 값. resync 공개 뷰의 `attempts[]` 도 같은 `setterGain`·`guessGain` 을 싣는다 |
| `TURN_ENDED` | `{ turnNo, answer, hints: [{attempt, text, temp, revealed}], reason, totals, remainingMs }` | 정답 공개와 그 차례의 확정 힌트 전체(`revealed` = 기준을 넘긴 힌트). `reason`: `SOLVED`·`ALL_ATTEMPTS`(마지막 차수까지 못 맞힘)·`NO_HINTS`(D-325 — 확정 힌트 0개로 힌트 단계가 끝남, 출제자 그 차수 0점)·`SETTER_OUT` — `THREE_ATTEMPTS` 는 옛 판(룰 v1)의 기록에만 남는다. 결과 보기 5초·차례 끝 7초(D-330, 예전 8·10초) |
| `WAIT_SKIPPED` | `{ seat, count, needed }` | D-330 — [다음으로]를 눌렀다(`count`/`needed` = 누른 사람 / 판에 남은 사람). 모두 눌렀으면 바로 뒤에 다음 단계 이벤트가 온다. resync 공개 뷰의 `skips`·`skipNeeded` |
| `SEAT_OUT` | `{ seat }` | 탈주·강퇴 |
| `MATCH_ENDED` | `{ result: { endReason, standings: [{seat, rank, total, setterPoints, guessPoints, out}], draw } }` | `endReason`: `FINISHED`·`LAST_SEAT`·`NO_HUMANS`. 안 쓴 후보는 없다 |

**서버 → 클라 (비공개)** — 전부 **순번 없음**(D-126), 살아 있는 사람 한 좌석의 본인 큐로만(봇·빠진 좌석·관전자에게는 없다):

| type | 받는 사람 | payload |
| --- | --- | --- |
| `WORD_CANDIDATES` | 각자(2라운드부터 — 1라운드의 후보는 resync 의 비공개 뷰) | `{ seat, round, candidates: [{index, word, category, gloss, available}] }` — `category` 는 범주의 화면 이름(한글), `gloss` 는 뜻풀이 한 줄(D-319) |
| `GUESS_ACCEPTED` | 낸 추리자 | `{ seat, text }` |
| `FLAG_ACCEPTED` | 알린 사람(D-323) | `{ seat, text, temp, direction, left }` — `left` 는 이 판에서 더 알릴 수 있는 횟수. 정답은 싣지 않는다 |

그리고 `ERROR` — 낱말 온도 고유 코드 `MATCH_OVER`·`INVALID_ACTION`·`NOT_YOUR_PHASE`·`BAD_CHOICE`·`ALREADY_CHOSEN`·`HINT_FORMAT`·`HINT_IS_ANSWER`·
`HINT_INSIDE_ANSWER`·`HINT_BLOCKED`·`HINT_DUPLICATE`·`HINT_LIMIT`·`SCORING_IN_PROGRESS`·`UNKNOWN_WORD`·`LIVE_LIMIT`·`NO_HINTS_YET`·`GUESS_FORMAT`·
`ALREADY_GUESSED`·`FLAG_UNKNOWN_HINT`·`FLAG_DUPLICATE`·`FLAG_LIMIT`(룰 §5).
`UNKNOWN_WORD` 는 표에 없는(실시간으로 매긴 적도 없는) 낱말인데 실시간 채점이 꺼져 있거나(끄기 스위치·API 키 없음) 하루 상한에 닿은 것,
`LIVE_LIMIT`(D-325)은 이 판의 실시간 채점 한도(판 상한)를 다 쓴 것이다 — 둘 다 개수는 줄지 않는다.

**resync**: `phase` = `WORD_SELECT`·`HINT`·`GUESS`·`ATTEMPT_RESULT`·`TURN_END`·`FINISHED`, `tableView` = `{ phase, round, rounds, turnNo, setterSeat,
attempt, phaseRemainingMs, hintCount, maxHints, floors, hints: [{text, attempt, status, temp}], revealed, guessedSeats, attempts, seats: [{seat, alive, bot, setterPoints, guessPoints, total, chosen}],
order, history, turnReveal, result }` — `turnReveal`(정답·힌트 전체)은 `TURN_END` 동안만, 그 밖에는 null. 화면의 남은 시간은 `phaseRemainingMs` 를 쓴다
(바깥 `turnRemainingMs` 는 이 게임에서 단계 시간이 아니다). **`privateHand`** = `{ seat, candidates, chosen, answer, hints: [{text, attempt, status, temp}], myGuess }` —
`answer` 는 출제자만, `myGuess` 는 추리 단계의 내 답(비공개 뷰에 `hints` 는 없다 — D-320). 공개 뷰의 `hints` 는 이 출제 차례의 힌트 전부(확정 `SCORED`·채점 중 `PENDING`, 무효 제외, 낸 순서)이고 `revealed` 는 끝난 힌트 단계마다의 요약 `{attempt, text, temp, floor, floorMet}` 이다. `floors` 는 차수별 기준 온도(개수 = 차수 수 — 운영 60·65·70·75·80, D-324). **판 시작 때 상태에 적힌 값**이라 판 내내 같다(D-325). `maxHints` 는 10.
`GUESSES_REVEALED`·`TURN_ENDED` 의 `remainingMs` 는 결과 보기·차례 끝 단계의 남은 시간이다(D-319).
**판 시작 때는 공개 `WORD_SELECT_STARTED` 하나만 보낸다**(저장 뒤) — 내 후보는 resync 의 비공개 뷰로 받는다(시작 때 비공개 이벤트 없음).

## 윷마당 (gameType=YUT_MADANG, D-344~D-350)

같은 목적지·같은 envelope 를 쓴다. 좌석은 **0 ~ seatCount−1** (2~4), 편(`side`)은 개인전이면 좌석, 2:2 면 `seat % 2`(편이 말 한 벌을 함께 쓴다).
룰 정본은 `docs/rules-yutmadang.md`. **아직 공개 전** — 설정 `mirboard.yutmadang.status` 기본 `DISABLED`. 칸은 번호 0~28(룰 §1 그림),
말의 자리는 `(route, index)` — `route` 는 `OUTER`·`MO`·`DWIMO`·`BANG`. 윷 결과는 `BACK_DO`·`DO`·`GAE`·`GEOL`·`YUT`·`MO`, 카드 id 는 룰 §9.

**클라 → 서버 `@action`**:

| @action | 추가 필드 | 비고 |
| --- | --- | --- |
| `PICK_CARD` | `card`, `discard?` | 시작 고르기(3장 중 하나, null 불가 — 모두 동시에) · 복 칸(2장 중 하나, `card: null` = 안 받기, 손이 찼으면 `discard`) |
| `THROW` | `power?` (0~1) | 내 차례, `throwsLeft > 0`. `power` = 꾹 눌렀다 뗄 때의 힘(D-381 — 클라가 고른 값, 서버는 범위만 맞춘다: 없음·null·NaN → 0, [0,1] 로 자름). 세면 윷·모 맞춤 확률 0.10·p, 0.8 을 넘기면 낙(룰 §2.1) |
| `PICK_THROW` | `index` (0·1) | 오곡밥 두 결과 중 하나 |
| `MOVE` | `piece`, `result` (남은 결과 자리), `card?` | 대기 말이면 그 말 하나, 판 위 말이면 그 칸의 말뭉치 전체. `card` 는 연날리기·지름길 열쇠·참먹이(던진 뒤 첫 이동). 상대 장승에 첫 걸음부터 막히면 `BAD_PIECE`(D-373 — 갈 곳은 `TURN_OPTIONS` 가 이미 거른다) |
| `USE_CARD` | `card`, `piece?`, `piece2?`, `targetSide?`, `targetPiece?`, `node?`, `targetSeat?` | 이동에 붙이지 않는 카드 — 대상은 룰 §9. 널뛰기는 `piece`(내 말뭉치) + `targetSide`·`targetPiece`(상대 말뭉치, D-373), `piece2` 는 지금 쓰는 카드 없음(보내도 무시) |

미리보기 `/app/room/{roomId}/preview` 로 `SHAKE` `{shaking, n}`(액션 아님 — `/action` 으로 오면 `INVALID_ACTION`).

**서버 → 클라 (공개, 순번 있음)** — 판을 바꾸는 이벤트는 판 스냅샷 `board` = `{ sides: [[{piece, where, node, route, index, charmed, hidden}]], totems: [{node, seat, turnsLeft}] }` 를 결과값으로 싣는다:

| type | payload | 의미 |
| --- | --- | --- |
| `DRAFT_PICKED` | `{ seat, handGroups }` | 시작 카드를 골랐다(이름은 비공개, 갈래는 공개 — D-379) |
| `TURN_STARTED` | `{ seat, turnNo, turnSeconds, board, handover }` | 차례 시작 — 그 좌석의 부적·숨김·장승 만료가 반영된 판. `handover` = 받을 떠넘김 `{toSeat, result}` |
| `YUT_THROWN` | `{ seat, sticks, result, forced, throwsLeft, results, power }` | 던짐. `sticks` 비트 i = 가락 i 젖혀짐(가락 0 이 빽도 표시), `forced` = 떠넘겨 받은 결과. `power` = 정규화한 힘(D-381 — 연출용, 자동 던지기 0) |
| `YUT_NAK` | `{ seat, power, throwsLeft, results }` | 낙(D-381) — 가락이 멍석 밖으로, 결과 없이 던지기 하나를 잃음. `results` 는 그대로, 던질 것도 결과도 없으면 바로 뒤에 다음 `TURN_STARTED`(쓸 수 없는 결과만 남았으면 `RESULT_DISCARDED` 뒤) |
| `THROWS_OFFERED` | `{ seat, sticks[2], results[2], power }` | 오곡밥 — 두 결과(고르는 중). 낙 없음, `power` 는 연출용(D-381) |
| `THROW_CHOSEN` | `{ seat, index, result, throwsLeft, results }` | 오곡밥 고르기 끝 |
| `PIECE_MOVED` | `{ seat, side, pieces, result, card, path, to, captured: [[side, piece]], warded, bok, throwsLeft, results, board, handCount, handGroups }` | 이동. `to` −1 = 났음, `bok` = 복 칸 카드 고르는 중. `handCount`·`handGroups` = 옮긴 좌석의 손(붙인 카드가 빠진 뒤, D-379) |
| `RESULT_DISCARDED` | `{ seat, result, results }` | 쓸 말이 없는 결과를 버림 |
| `CARD_USED` | `{ seat, card, targetSeat, node, handover, rethrow, rethrowSticks, sentHome, warded, throwsLeft, results, board, handCounts, seatHandGroups }` | 카드 쓰기(쓴 카드는 공개). `seatHandGroups` = 좌석마다 손의 갈래(`handCounts` 와 같은 자리, D-379) |
| `CARD_GAINED` | `{ seat, handCount, took, handGroups }` | 복 칸 고르기 끝 — `took` 이면 한 장 받음(이름은 비공개, 갈래는 `handGroups` 로 — D-379), 아니면 안 받음(D-350) |
| `CARD_DISCARDED` | `{ seat, card, reason, handCount, handGroups }` | 버린 카드 공개 — `FULL_HAND`·`MAGPIE`(까치 소식)·`WARD`(액막이가 저절로). `handGroups` = 버린 뒤의 손 갈래 |
| `SEAT_OUT` | `{ seat, board }` | 탈주로 빠짐(3~4인은 판 계속) — 그 좌석의 손은 비운다(장수 0·갈래 없음) |
| `MATCH_ENDED` | `{ result: { reason, winnerSide, standings: [{seat, side, rank, finished, remaining, out}] } }` | `reason`: `FINISHED`·`DESERTED`·`LAST_STANDING` |
| `TURN_OPTIONS` | `{ seat, turnNo, moves: [{piece, result, value, to, card}] }` | D-350 — 진행 중 전이마다 맨 끝에. 차례인 사람이 지금 할 수 있는 이동(카드 없이, `to` −1 = 나기). 공개 뷰 `moves` 와 같은 값 — 클라는 길을 계산하지 않는다 |
| `YUT_SHAKING` | `{ seat, shaking, n }` | **순번 없음**·resync 에 없음(포트 ⑧) — 받는 쪽이 좌석별 `n` 보다 낡은 프레임을 버린다 |

**서버 → 클라 (비공개, 순번 없음)**: `CARD_OFFER` `{ seat, options }`(복 칸 2장 — 시작 3장은 resync 로) · `HAND_UPDATED` `{ seat, hand }`(내 손 전체) · `CARD_OPTIONS` `{ seat, cardMoves, cardUses }`(D-350 — 차례인 사람에게 진행 중 전이마다, 지금 쓸 수 있는 카드 = 비공개 뷰와 같은 값) ·
`ERROR` — 윷마당 고유 코드 `MATCH_OVER`·`NOT_YOUR_TURN`·`WRONG_PHASE`·`PENDING_CHOICE`·`NO_CHOICE`·`MUST_THROW`·`NO_THROW_LEFT`·`BAD_RESULT`·
`BAD_PIECE`·`BAD_PICK`·`CARD_NOT_IN_HAND`·`CARD_TIMING`·`CARD_ALREADY_USED`·`CARD_TARGET`·`INVALID_ACTION`.

**resync**: `phase` = `DRAFT`·`PLAYING`·`ENDED`, `tableView` = `{ phase, mode, piecesPerSide, firstSeat, seats: [{seat, side, bot, out, handCount, choosing, handGroups}],
board, turn: {seat, no, throwsLeft, results, thrown, cardUsed, bokTaken, jwibul, ogokbap, throwChoice, choiceSticks, bokPending, afterThrowWindow}, handover,
turnSeconds, turnRemainingMs(차례 전체 — 바깥 값과 다르다, D-183), draftRemainingMs, moves: [{piece, result, value, to}], result }` — 카드 이름 없음. `handGroups`(D-379) = 손의 갈래
`THROW`·`MOVE`·`BLOCK`·`GUARD`·`COMEBACK`(룰 §9 의 던지기·움직임·방해·지키기·역전), 장마다 하나·갈래 순서로 정렬(손 순서가 새지 않게) — 위 손이 바뀌는 공개 이벤트가 같은 값을 싣는다.
`privateHand` = `{ seat, hand, offer, cardMoves, cardUses }` — 지금 쓸 수 있는 카드와 대상(서버가 거르고 보낸다, 클라 판정 금지).

## 보안 검토 체크리스트

- [x] 본인 큐 페이로드가 토픽으로 발행되지 않는지 통합 테스트로 검증.
- [x] 비참가자 액션은 `NOT_IN_ROOM` 으로 거부(공개 토픽에는 공개 정보만 흐른다 —
      State Hiding 은 발행 시점에 강제).
- [x] 클라가 보낸 어떤 `seq` 도 서버는 신뢰하지 않고 자체 카운터를 사용.
- [x] 본인 큐가 실제로 배달되는지(`HAND_DEALT`·`ERROR`)와, `/queue/...` 직접 구독이 거절되는지 테스트로
      검증(D-126 — `GameStompControllerIntegrationTest`, `StompAuthChannelInterceptorTest`).
