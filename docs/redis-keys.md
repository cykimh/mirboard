# Mirboard Redis 키 설계 (Phase 1)

## 원칙

- **모든 키는 `EXPIRE` 한다.** 좀비 방 누적 방지 + 메모리 한도 보호.
- **민감/마스터 상태(`*:state`, `*:hand:*`)는 서버 코드에서만 접근**한다. 클라이언트 측
  Redis 직접 노출 금지(애초에 노출 경로가 없도록 인프라 분리).
- **Set과 Read는 분리**한다. 트랜잭션/원자성이 필요한 경로는 Lua 스크립트.

## 키 카탈로그

| 키 | 타입 | TTL | 필드 / 값 | 비고 |
| --- | --- | --- | --- | --- |
| `room:{roomId}` | HASH | 6h | `hostId`, `name`, `gameType`, `status`, `capacity`, `createdAt`, `updatedAt`, `teamPolicy`, `fillWithBots`, `targetScore`, `turnSeconds`, `stake`, `raceButtonSize`, `raceButtonVisibility`, `opt:<NAME>`, `capMin`, `capMax`, `lobbyCapacity` | 메타. D-290 — `capMin`·`capMax`=방장이 고를 수 있는 정원 범위(게임이 지금 방 옵션으로 정한 시작 인원~정원 — 만들 때와 옵션이 범위를 바꿀 때 쓴다, 없으면 지금 정원 한 점), `lobbyCapacity`=시작 직전의 정원(`room_start_now.lua` 가 쓰고 `room_return_waiting.lua` 가 그 값으로 되돌린 뒤 지운다). `capacity` 는 대기실에서 방장이 `PUT …/settings` 로 바꾼다. `opt:<NAME>`(D-176)=값을 가진 방 옵션(`RoomOption.valued()` — `opt:TEAM_MODE` 등), 만들 때 게임이 선언한 옵션의 기본값을 쓰고 대기실 설정으로 바뀐다. 모르는 이름은 읽을 때 건너뛴다. D-176 — 옵션으로 정원이 바뀌면(`capacityFor`) `room_update_settings.lua` 가 `capacity` 도 같이 쓴다. `stake`(D-81)=판돈(가상 칩, 0=내기없음), 생성 시 고정·불변. `capacity`(D-99)=방 인원, 생성 시 게임의 `minPlayers()..maxPlayers()` 안에서 확정 — 바뀌는 것은 D-136 "지금 N명으로 시작"(`room_start_now.lua`)에서 현재 인원으로 한 번 줄 때뿐. `fillWithBots`=D-136 봇과 연습 방 |
| `room:{roomId}:players` | LIST | 6h (FINISHED 후 600s) | 입장 순서대로 `userId` push (`LLEN` ≤ `capacity`) | 자리 = index. **D-122: 게임이 시작된 뒤 좌석 인덱스는 불변** — FINISHED 방 leave 는 목록을 건드리지 않는다(`room_leave.lua`) |
| `rooms:open` | ZSET | — | member=roomId, score=createdAt | 대기방 목록 표시 (status==WAITING 만 포함). D-136 — 봇과 연습 방(`fillWithBots=true`)은 `room_create.lua` 가 넣지 않는다 |
| `rooms:playing` | ZSET | — | member=roomId, score=시작 시각(ms) | D-298 — 게임 중인 방 목록(메인 [관전], `GET /api/rooms?status=IN_GAME`). `room_start_now.lua` 가 `ZREM rooms:open` 과 같은 원자 구간에서 넣고(봇과 연습 방은 넣지 않는다), `room_finish`·`room_return_waiting`·`room_delete`·`room_leave`(빈 방 소멸)가 뺀다. 방 키가 TTL 로 사라진 항목은 읽을 때 걸러 내며 ZREM 한다 |
| `room:{roomId}:state` | STRING(JSON) | 6h | 마스터 `TichuState` 전체 (덱 잔여, 손패 포함). 원카드는 `OneCardState`(손패·뽑을 더미 순서·경쟁 창·봇 누름 포함 — 서버 전용, 1판 = 1매치라 `match:` 키 없음, D-128). 요트는 `YachtState`(점수표·주사위·홀드·차례 시작 시각 — 숨길 것이 없고 **미래 눈·시드를 두지 않는다**, D-182, 1판 = 1매치). 오목은 `OmokState`(수순·흑 팀·첫 수 좌석·좌석별 연속 시간 초과 수·결과 — 숨길 정보 없음, 판은 수순에서 다시 만든다, D-175). 씨앗포는 `ArtilleryState`(매치 시드·구멍 목록·포대·차례·바람·구름 수면·연출 대기 끝 시각·마지막 대본 — **지형 비트는 저장하지 않고** 시드 + 구멍 목록으로 다시 만든다, 시드는 서버 전용, D-220·D-221) | 직렬화 책임은 GameEngine. 원카드는 모르는 필드를 무시한다(`@JsonIgnoreProperties(ignoreUnknown)`, 롤백 안전) |
| `room:{roomId}:hand:{userId}` | STRING(JSON) | 6h | 해당 유저 손패 캐시 | resync 빠른 응답 용 (state로부터 파생 가능) |
| `match:{roomId}:state` | STRING(JSON) | 6h | 티츄 `TichuMatchState` — 누적 점수/라운드 번호/라운드별 RoundScore. 스컬킹 `SkullKingMatchState` — `roundNumber`·`startSeat`·`cumulativeScores`(좌석→누적)·`desertedSeats`·`completedRounds`(`[{roundNumber, scores:{seat:{bid,won,base,bonus}}}]`, 정산 끝난 라운드만, D-120)·`roundsPlayed`(완주 라운드 수, 매치가 끝날 때 확정 — 진행 중·구 JSON 은 `null`, D-122) | Phase 5c 추가, 라운드 전환 시 유지. 방당 게임 하나라 키 공유. 스컬킹은 필드 부재 구 JSON 을 빈 값으로 읽고 모르는 필드는 무시(`@JsonIgnoreProperties(ignoreUnknown)`, D-120 — 다음 필드 추가부터 롤백 안전) |
| `room:{roomId}:ready` | SET | 6h (FINISHED 후 600s) | 대기실 준비 완료 `userId` (봇은 join 시 자동 추가) | Phase 16(#2). 전원 ready+정원 → IN_GAME. D-74: 빈 방 leave 시 `room_leave.lua` 가 함께 삭제 |
| `room:{roomId}:chips` | HASH | 6h | 방 단위 테이블 칩 `userId`→칩(D-82) | 내기 방만. 게임 시작 시 전원 동일 칩 init(다음 판 — D-153 대기실 복귀 뒤 — 에도 유지, 새로 앉은 사람은 재바이인), 매치 종료마다 `RoomChipService` 정산. 계정 아님 — 방 소멸 시 TTL 정리 |
| `room:{roomId}:spectators` | SET | 6h (FINISHED 후 600s) | 관전자 `userId` | D-75: 빈 방 destroy(`room_leave.lua`) 및 `room_delete.lua` 가 함께 삭제 — 고아 키 방지 |
| `room:{roomId}:kicked:{userId}` | STRING | 60s | `"1"` | D-290. 방장이 대기실에서 내보낸 사람의 재입장 금지. `room_remove_member.lua` 가 좌석 빼기와 같은 원자 구간에서 `SET … EX 60`. 살아 있는 동안 `room_join.lua` 가 `-5`(KICKED), 관전은 서비스가 거절 |
| `room:{roomId}:kicked_log` | SET | 6h | 이 방에서 강퇴된 `userId` | D-290. `room_remove_member.lua` 가 강퇴 때 `SADD`. 방 화면의 자동 재입장(`join-or-reconnect?auto=true`)이 이 기록이 있으면 거절한다(60초 금지가 지났어도). 그 사람이 직접 다시 들어오면 `SREM`. 방이 먼저 사라져도 TTL 로 지워진다 |
| `room:{roomId}:spectators_since` | ZSET | 6h | member=관전자 `userId`, score=관전 시작 `epochMillis` | D-153. 다음 판 자동 착석 순서. `addSpectator` 가 `ZADD`(다시 관전하면 시각 갱신). 나간 관전자는 지우지 않고 `room_return_waiting.lua` 가 SET 과 맞춰 거른다(순서 기록 없는 관전자는 뒤에 userId 순). 앉으면 `ZREM` |
| `room:{roomId}:seq` | STRING(INTEGER) | 6h | 이벤트 단조 카운터 | `room_seq_next.lua`(INCR+EXPIRE)로만 변경. TTL 은 **이벤트 발행마다 갱신**(슬라이딩) — 활동 중인 방에서 만료돼 1부터 다시 시작하면 클라 seq gap 판정이 깨진다 |
| `room:{roomId}:lock` | STRING | 2s | 액션 직렬화 락 — 값은 획득 때의 무작위 토큰 | `SET key token NX EX 2`. D-140: 해제는 `room_lock_release.lua`(`GET == token` 일 때만 `DEL`) — TTL 이 지나 남이 잡은 락을 늦게 돌아온 스레드가 지우지 않는다 |
| `presence:room:{roomId}` | HASH | 6h | `userId` → 해당 방을 보고 있는 **세션 수** | D-96(D-111 보정). `RoomPresence`. 방 토픽 SUBSCRIBE 시 `presence_join.lua` 로 **세션당 1회만** `HINCRBY +1`, DISCONNECT 시 `presence_leave.lua` 로 −1(0 이면 `HDEL`, 빈 HASH 면 키 자체 `DEL`). **boolean 이 아니라 카운터** — 탭 두 개 중 하나만 닫아도 접속 중이어야 탈주 오판이 없다. 탈주 유예 만료 시 "재접속했는가"(`hasLiveSession`) 판정의 근거 |
| `presence:session:{sessionId}` | STRING | 6h | `"{userId}:{roomId}"` | D-96(D-111 보정). `RoomPresence`. 역할 둘: ① DISCONNECT 이벤트는 sessionId 만 주므로 역방향 조회, ② **"이 세션을 이미 셌는가" 표식** — `SET NX` 성공 시에만 카운터를 올려 한 세션의 구독 여러 개가 중복 계수되지 않게 한다. leave 시 `DEL` |
| `deadlines:{kind}` | ZSET | 12h | member=페이로드, score=만료 `epochMillis` | D-96. `DeadlineQueue`. `kind`=`turn`(member `{roomId}#{generation}`, `TurnTimeoutScheduler`) · `game`(D-128 엔진 타이머 — 같은 member 형식·같은 세대 번호, 무장은 `TurnTimeoutScheduler`, 발화는 `EngineTimerScheduler`) · `desertion`(member `{roomId}:{userId}`, `DesertionGraceScheduler`) · `waiting-leave`(D-134 대기실 끊김 유예 — member `{roomId}:{userId}`, `WaitingLeaveGraceScheduler`, 기본 120s `mirboard.waiting.grace-seconds`). 모든 인스턴스가 폴링(`mirboard.scheduling.poll-interval-millis`, 기본 250ms)하고 만료분 pop 은 `deadline_poll.lua` 로 원자화 — 한 항목은 정확히 한 인스턴스에만 간다. 같은 member 재등록 = score 갱신(= 기존 타이머 취소+재등록). `schedule()` 마다 EXPIRE 갱신. D-131 — resync 가 `turn` 의 지금 세대 항목을 `ZSCORE` 로 읽어 남은 턴 시간(`turnRemainingMs`)을 준다(읽기만) |
| `login:fail:{username}` | STRING(INTEGER) | 윈도(기본 15m) | 로그인 연속 실패 횟수 | D-84. `INCR`+첫 실패 시 EXPIRE. 임계 초과 시 lock 설정, 성공 시 DEL |
| `lock:login:{username}` | STRING | 잠금(기본 15m) | 잠금 마커 | D-84. 존재 시 423 ACCOUNT_LOCKED. users 스키마 비침범(휘발) |
| `ratelimit:{bucket}:{subject}` | STRING(INTEGER) | 윈도(TTL) | 버킷별 요청 카운터 | D-90(D-84 확장). `bucket`=`auth`·`guest`(D-117, 24h)·`api-default`·`room-create`·`expensive-write`·`game-action`·`chat`·`reaction`·`voice`(D-155, 300/10s)·`stomp-default`. `subject`=인증 시 `u:{userId}`, 아니면 `ip:{ip}`(NAT 오탐 회피). **D-117: `/api/auth/**`(`auth`·`guest`)는 Bearer 를 실어도 항상 `ip:` 키**. IP 는 신뢰 헤더 `mirboard.ratelimit.client-ip-header`(운영 `Fly-Client-IP`, 없으면 remoteAddr)에서 읽고 IPv6 는 `x:x:x:x::/64` 로 묶는다(예: `ratelimit:guest:ip:2001:db8:1:2::/64`). `bucket` 은 원본 URI 가 아니라 MVC·Security 가 매칭하는 정규화 경로(디코딩·contextPath/`X-Forwarded-Prefix` 제외)로 고른다 — 인코딩 변형으로 버킷을 갈아타지 못하게(D-117 보정). Lua 원자 고정 윈도(`INCR`+`EXPIRE`). HTTP 초과=429(`Retry-After`=윈도 초), STOMP 초과=드롭(액션만 본인 큐 `ERROR(RATE_LIMITED)`). 클라 IP 는 휘발 카운터 키(영속 로그 아님) |
| `guest:issued:{yyyy-MM-dd}` | STRING(INTEGER) | 48h | 그날(UTC) 발급한 게스트 수 | D-117. `GuestAccountService` 가 생성마다 `guest_daily_issue.lua` 로 `INCR`+첫 발급 `EXPIRE 48h` 를 한 번에(원자 — 다중 인스턴스에서도 상한 초과 발급 없고, TTL 없는 날짜 키가 남지 않음). `mirboard.guest.daily-cap`(기본 200) 초과면 503 `GUEST_UNAVAILABLE`. Redis 장애면 판정 불가로 **fail-closed**(레이트리밋의 fail-open 과 반대 — 전역 상한은 비용 상한이라). 70% 도달 WARN, 첫 거절 ERROR(Sentry) |
| `guest:sweep:lock` | STRING | 10m | 게스트 정리 스로틀 락 | D-117. `SET NX EX 600` 을 잡은 인스턴스만 `GuestAccountSweeper.sweepOnce()` 실행 — 생성 경로에서 10분에 1회 |
| `guest:sweep:cursor` | STRING(INTEGER) | 7d | 정리 커서(마지막으로 본 users.id) | D-117. 배치가 가득 차면 마지막 id 로 전진, 덜 차면 0 으로 되돌림 — FK 위반으로 못 지우는 행(독 행)이 배치 크기 이상 쌓여도 정리가 같은 자리에서 멈추지 않는다 |
| `chatlog:lobby` / `chatlog:room:{roomId}` | LIST(JSON) | 2h | 최근 채팅 100개 `{eventId,userId,username,message,ts}` | D-93. **신고 시 서버가 원문·작성자를 확정하기 위한 근거** — 클라가 본문을 제출하면 무고가 가능하므로(Server-Authoritative). 상시 채팅 로그 영속화가 아니다: 여기서 휘발되고 **신고된 것만** `chat_reports`(V9)로 승격. `message` 는 D-86 마스킹 적용 후 본문 |
| `suspend:user:{userId}` | STRING | 정지 기간(TTL) | 어드민 유저 정지 마커 | D-86. 존재 시 로그인/CONNECT 차단(403 ACCOUNT_SUSPENDED). users 스키마 비침범(휘발) |

> **담바둑(D-276·D-278)**: `room:{roomId}:state` 는 `DambadukState`(돌·담 면 번호·남은 배치 순서·담 넘기 남음·좌석별 연속 시간 초과 수·
> 빠진 좌석·결과) — 숨길 정보가 없고 수순은 남기지 않는다. 1판 = 1매치라 `match:` 키 없음. 새 키는 없다.

> **윷마당(D-348)**: `room:{roomId}:state` 는 `YutMadangState`(편별 말 자리·보호·숨김, 장승, 좌석별 손·제시 카드, 지금 차례의 남은 결과·던지기,
> 떠넘김, 결과) — 손·제시 카드는 상태 안에 있고 공개 뷰가 장수·갈래만 내보낸다(D-379)(비공개 손패 키 없음, 별자리 수판·낱말 온도와 같다). 1판 = 1매치. 새 키는 없다.

> **낱말 온도(D-316)**: `room:{roomId}:state` 는 `WordTempState`(좌석별 후보·고른 낱말·점수, 출제 순서, 이번 출제 차례의 정답 낱말·힌트 전부와
> 온도·채점 중 표시, 공개 전 추리 답, 봇 행동 시각, 끝난 차례 요약, 판의 실시간 채점 횟수, 씨앗) — **서버 전용**이다(정답·후보·미공개 힌트·
> 공개 전 추리가 들어 있다). 1판 = 1매치라 `match:{roomId}:state` 는 쓰지 않고, 비공개 손패 키(`hand:*`)도 없다 — 비밀은 상태 안에 있고 뷰 함수가
> 가른다. 실시간 채점의 결과함·진행 중 작업은 **Redis 가 아니라** 인스턴스 메모리이고(잃으면 폴링이 다시 건다), 점수 캐시는 Postgres
> `word_temp_live_scores`(V25)다 — 운영 Redis 는 저장하지 않아 캐시로 쓰지 않는다(D-312).

> **D-96**: 세션→방 매핑은 Redis `presence:*` 다. D-75 가 도입했던 in-memory
> `WsSessionRegistry` 는 **삭제됐고**(클래스 없음), 같은 역할을 `RoomPresence` 가
> Redis 로 수행한다. 단일 인스턴스 전제(D-03)는 D-96 이 번복 — 인스턴스 A 에 붙은
> 재접속을 B 가 못 봐서 **재접속을 탈주로 오판**하던 것이 전환 이유다.
> 설계 단계의 placeholder 였던 `session:{userId}`·`presence:lobby` 행은 **구현되지
> 않은 채 남아 있어 삭제**했다(코드 전수 검색 0건). 세션→방은 위 `presence:*` 가,
> 방별 접속자 조회는 `RoomPresence.viewers(roomId)` 가 대신한다.

> **왜 등록이 멱등해야 하나 (D-111)**: `WsSessionLifecycleListener.onSubscribe` 는
> `^/topic/room/([^/]+)(?:/.*)?$` 에 매칭되는 **구독마다** 호출되는데(클라 `useStompRoom`
> 은 한 세션에서 `/topic/room/{id}`·`/chat`·`/reaction` **3개**를 구독한다), `onDisconnect`
> 는 세션당 **한 번만** 호출된다. 등록이 세션당 1회로 접히지 않으면 `+3 / −1` 로 잔여
> 카운터가 남아 `hasLiveSession` 이 끊긴 뒤에도 참이 되고, 탈주 유예가 만료돼도
> "재접속함"으로 판정돼 **탈주가 확정되지 않는다**. 리스너가 아니라 `RoomPresence` 쪽에서
> 접는 이유는, 구독 목적지가 클라가 보내는 값이라 매칭 규칙을 신뢰 기준으로 삼을 수 없기
> 때문이다(Server-Authoritative).

> `rooms:open` 은 TTL이 없는 대신, 방이 `IN_GAME`/`FINISHED` 가 되거나 삭제되면
> ZREM 으로 동기 제거된다. `rooms:playing`(D-298)도 TTL 이 없다 — 방이 IN_GAME 을 벗어나는 모든 Lua 가 ZREM 하고,
> Lua 가 돌지 않는 TTL 만료분은 목록을 읽을 때(`RoomService.listPlayingRooms`) 걸러 내며 지운다.

## 원자성 보증 (Lua 스크립트)

### `room_create.lua`
입력: `KEYS = [room:{id}, room:{id}:players, rooms:open]`,
`ARGV = [roomId, hostId, name, gameType, capacity, createdAt, teamPolicy,
fillWithBots, targetScore, turnSeconds, stake, (field, value)...]` — D-176: 12번째부터는 추가 해시 필드 짝(맵 방 옵션 `opt:<NAME>`), 없으면 예전과 같다.

방 메타 HASH + 호스트 `RPUSH` + `rooms:open` ZADD 를 한 덩어리로 생성(양쪽 EXPIRE 6h). D-136 — `fillWithBots="true"`(연습 방)면 ZADD 하지 않는다.
UUID 라 충돌은 없어야 하지만 기존 키를 덮지 않도록 `EXISTS` 시 `-10`(ROOM_ID_COLLISION).
성공 `1`.

### `room_join.lua`
입력: `KEYS[1]=room:{id}`, `KEYS[2]=room:{id}:players`, `KEYS[3]=rooms:open`, `KEYS[4]=room:{id}:spectators`(D-137),
`KEYS[5]=room:{id}:kicked:{userId}`(D-290), `ARGV[1]=userId`, `ARGV[2]=now`. 앉으면 같은 원자 구간에서 `SREM spectators userId`(관전자가 자리에 앉기).
D-290 — 좌석 확인 뒤 `EXISTS KEYS[5]` 면 `-5`(방장이 방금 내보낸 사람).

처리:
1. `HGET room status` 검사 → `WAITING` 아니면 `"NOT_WAITING"` 반환.
2. `HGET room capacity` 와 `LLEN players` 비교 → 같으면 `"FULL"`.
3. `LRANGE players` 에 userId 있으면 `"ALREADY_IN"`.
4. `RPUSH players userId`, `HSET room ... lastUpdatedAt=now` → `"OK"`.

모든 단계가 단일 원자 트랜잭션. 4명이 동시 입장해도 capacity 위반 0건 보장.
**Phase 16(#2)**: 정원 도달 시 IN_GAME 자동전이 블록을 제거했다. 시작은
WAITING→IN_GAME 전이는 `room_ready.lua`(정원 + 전원 준비 — D-143 뒤로는 봇과 연습 방의 내부 시작만) 또는 `room_start_now.lua`(D-136·D-143 — 친구와 하기의 방장 시작) 두 곳뿐이다.

### `room_ready.lua` *(Phase 16 #2)*
입력: `KEYS = [room:{id}, room:{id}:players, room:{id}:ready, rooms:open]`,
`ARGV = [userId, ready('1'|'0'), roomId]`.

처리:
1. 방 없음 → `-1`. status≠WAITING → `-2`. players 에 userId 없음 → `-3`.
2. ready='1' 이면 `SADD ready userId`, '0' 이면 `SREM ready userId` (+EXPIRE).
3. `LLEN players >= capacity` **and** 앉은 사람 **모두** `SISMEMBER ready` 이면
   `HSET room status IN_GAME` + `ZREM rooms:open` → `1`(started), 아니면 `0`.
   BY-3 — 예전엔 `SCARD ready >= capacity` 로 세어 좌석에 없는 준비(떠난 사람의 남은 준비)로도 조기 시작될 수 있었다.

단일 원자 트랜잭션 — 다수 플레이어가 동시에 마지막 ready 를 눌러도 `1`(start)
은 정확히 한 번만 반환되어 GameStartingEvent 중복 발행 0건.

### `room_start_now.lua` *(D-136, D-143)*
입력: `KEYS = [room:{id}, room:{id}:players, room:{id}:ready, rooms:open, rooms:playing]`, `ARGV = [hostId, minPlayers, roomId]`.
D-298 — 시작하면 같은 구간에서 `ZADD rooms:playing <Redis TIME ms> roomId`(`fillWithBots` 방은 넣지 않는다).

처리: 방 없음 `-1`, status≠WAITING `-2`, 방장이 players 에 없음 `-3`, `LLEN < minPlayers` `-4` → 아니면 앉은 사람 모두 `SADD ready`(상태 맞춤) +
`HSET lobbyCapacity=<지금 capacity>`(D-290 — 대기실로 돌아갈 때 되돌릴 정원) + `HSET capacity=LLEN status=IN_GAME` + `ZREM rooms:open` → `1`. D-143 — 준비는 조건이 아니고 정원이 다 찼어도 이 길로 시작한다(예전 `-5`
준비 안 됨·`-6` 정원 다 참은 없앴다). `room_join.lua` 와 같은 키를 원자적으로 다뤄 확인과 시작 사이에 입장이 끼지 않는다. 방장 확인은 자바가 먼저 한다.

### `room_update_settings.lua` *(D-161, D-176)*
입력: `KEYS = [room:{id}, room:{id}:players]`, `ARGV = [maxSeated, field1, value1, ...]`.

처리: 방 없음 `-1`, status≠WAITING `-2`, `maxSeated ≥ 0` 이고 `LLEN players > maxSeated` 면 `-3`(TOO_MANY_PLAYERS — 아무것도 안 씀) → 아니면
`HSET` 짝들 → `1`. 정원이 바뀌는 설정(D-176)만 `maxSeated` = 새 정원을 넘기고(`capacity` 필드도 짝에 들어 있다), 나머지는 `-1`(확인 안 함).
`room_join.lua` 와 같은 해시의 `capacity` 를 원자적으로 다뤄 확인과 쓰기 사이에 입장이 끼지 않는다.

### `room_bot_add.lua` *(D-290)*
입력: `KEYS = [room:{id}, room:{id}:players]`, `ARGV = [hostId, now, count(-1 = 정원까지), botId...]`.

처리: 방 없음 `-1`, status≠WAITING `-2`, `hostId` 가 방장이 아님 `-3`, `stake > 0` `-4` → 아니면 후보 봇을 순서대로 보며 이미 앉은 봇은
건너뛰고 `LLEN < capacity` 이고 `count` 를 채우지 않은 동안 `RPUSH players botId` → 앉힌 수(0 이상). `room_join.lua` 와 같은 키를 원자적으로
다뤄 확인과 앉히기 사이에 누가 들어와 정원을 넘는 일이 없다. 봇은 준비 집합에 넣지 않는다.

### `room_remove_member.lua` *(D-290)*
입력: `KEYS = [room:{id}, room:{id}:players, room:{id}:ready, room:{id}:kicked:{targetId}, room:{id}:kicked_log]`, `ARGV = [hostId, targetId, banSeconds]`.

처리: 방 없음 `-1`, status≠WAITING `-2`, `hostId` 가 방장이 아님 `-3`, 대상이 방장 자신이거나 좌석에 없음 `-4` → 아니면 `LREM players`·
`SREM ready` 하고 `banSeconds > 0`(강퇴)이면 `SET kicked 1 EX banSeconds` + `SADD kicked_log targetId`(6h) → 남은 좌석 수. 봇 빼기(`banSeconds=0`)와 대기실 강퇴(60)가 같이
쓴다. WAITING 확인과 `LREM` 이 한 번이라 확인 뒤 시작된 판의 좌석이 당겨지지 않는다(D-122) — 예전 봇 빼기는 `room_leave.lua` 라 그 틈이 있었다.
방장은 대상이 될 수 없어 방이 비거나 방장이 바뀌는 일이 없다.

### `room_leave.lua`
입력: `KEYS = [room, players, rooms:open, room:{id}:ready,
room:{id}:spectators, rooms:playing]`, `ARGV = [userId, roomId]`. D-298 — 빈 방 소멸 때 `ZREM rooms:playing` 도 한다.

처리:
0. **D-122 — `status=FINISHED` 면 좌석을 고정한다.** players 에 userId 가 없으면 `-2`,
   있으면 `SREM ready userId`·`SREM spectators userId` 만 하고 **현재 좌석 수**(불변)를
   반환한다. `LREM`·호스트 승격·빈 방 파괴를 하지 않는다 — 방은 `room_finish.lua` 가 건
   600s TTL 로 사라진다. 이유: 좌석 번호 = 목록 인덱스라 `LREM` 이 남은 사람의 `indexOf` 를
   다른 좌석으로 당겼다(종료 패널 이름 밀림, resync 가 남의 비공개 뷰를 반환). 나간 사람은
   목록에 남지만 `ALREADY_IN_ROOM` 은 방 단위 검사라 다른 방 입장에는 영향이 없다.
   아래 1~4 는 WAITING·IN_GAME 만 탄다(동작 불변).
1. `LREM players 0 userId` (없으면 `-2` NOT_IN_ROOM) + 같은 원자 구간에서 `SREM ready userId`
   (BY-3 — 예전엔 자바가 스크립트 뒤에 따로 지워, 그 사이 준비 토글이 떠난 사람의 준비까지 셌다).
2. `players` 빈 리스트면 `DEL room players ready spectators` 및
   `ZREM rooms:open` → `0`(방 파괴). D-74: ready, D-75: spectators 도
   함께 삭제(고아 키 방지).
3. 호스트가 떠났다면 `LINDEX players 0` 으로 새 호스트 지정 후 `HSET room hostId`.
   (state/hand/seq 키는 게임별 cleanup·TTL 로 소멸 — leave 스크립트 비관여.)
4. 남은 인원 수(또는 `0`) 반환.

> IN_GAME 의 `LREM` 은 스크립트에 남아 있지만, 호출 측이 **매치가 끝난 방에서만** 여기로
> 보낸다(D-122). `RoomController.leave` 는 IN_GAME 플레이어의 탈주가 처리되지 않았을 때(이미
> 탈주한 좌석의 재요청·락 획득 실패) 엔진 포트의 `isMatchOver()` 가 false 면 스크립트를 부르지
> 않는다 — 진행 중 매치의 좌석 인덱스는 STOMP 좌석 판정·비공개 이벤트 라우팅이 쓴다. 남는
> 경로는 둘이다. ① 티츄 사람만의 리매치 대기 방(D-82)의 leave — 리매치 흐름과 얽혀 별건.
> ② 대기실(WAITING) 나가기·끊김과 마지막 준비(`room_ready.lua` 의 IN_GAME 전이)가 몇 ms 안에 겹치는
> 경합 — 컨트롤러 검사가 원자적이지 않아 이 스크립트의 IN_GAME `LREM` 이 실행될 수 있다(기존 경합,
> 후속: 스크립트가 IN_GAME 에서 거절하고 리매치 대기 폴백만 플래그로 허용). 두 경우에 대비해 resync 는
> 좌석 목록이 정원보다 줄었으면 비공개 뷰를 주지 않는다(`api.md` resync).

### `room_delete.lua` *(Phase 19 #1, D-75)*
입력: `KEYS = [room, players, room:{id}:ready, room:{id}:spectators,
rooms:open, rooms:playing]`, `ARGV = [roomId]`. D-298 — `ZREM rooms:playing` 도 한다.
멤버십 검사 없이 방을 무조건 원자 소멸 — `DEL room players ready
spectators` + `ZREM rooms:open`. "플레이어 0 && 관전자 0"(관전자만 남았다가
마지막 관전자가 나간 경우)을 `RoomService.destroyIfEmpty` 가 정리할 때
호출. 방 존재 시 `1`, 없으면 `0` 반환.

### `room_finish.lua`
입력: `KEYS = [room:{id}, rooms:open, room:{id}:players, room:{id}:ready,
room:{id}:spectators, rooms:playing]`, `ARGV = [roomId, now]`. D-298 — `ZREM rooms:playing` 도 한다.
`status=FINISHED` + `ZREM rooms:open` + 방 메타 TTL 을 **600s 로 단축**(결과 화면이
머무를 시간만 남기고 자연 만료). D-122: players·ready·spectators 도 같은 600s 로 줄인다 —
FINISHED 방은 마지막 leave 로 파괴되지 않으므로(좌석 고정) 그대로 두면 6h 남는다. 방 없으면
`-1`, 성공 `1`. state/hand 정리는 호출자(게임별 cleanup) 몫.

### `presence_join.lua` *(D-111)*
입력: `KEYS = [presence:room:{roomId}, presence:session:{sessionId}]`,
`ARGV = [userId, roomId, ttlSeconds]`.

세션 키를 `SET NX` 로 잡아 **성공했을 때만** `HINCRBY +1`, 실패(= 이미 등록된 세션)면
TTL 만 갱신. 반환은 이 호출로 카운터가 올라갔으면 `1`, 건너뛰었으면 `0`.
**"이 세션을 이미 셌는가" 판정과 증가가 한 원자 단위**여야 하는 이유: 한 세션의 SUBSCRIBE
프레임 3개가 동시에 처리되면 검사-후-증가가 갈라져 카운터가 2~3까지 올라가고, 그만큼
DISCONNECT 후에도 잔여가 남아 **탈주가 확정되지 않는다**.
(세션이 다른 방으로 재사용된 경우는 `RoomPresence.join` 이 옛 방 `leave` 를 먼저 태운다 —
옛 방 HASH 는 `KEYS` 밖이라 스크립트가 건드릴 수 없다.)

### `presence_leave.lua` *(D-96)*
입력: `KEYS[1] = presence:room:{roomId}`, `ARGV = [userId, ttlSeconds]`.

`HINCRBY -1` 후 0 이하면 `HDEL` 로 필드를 지워 "접속 없음"으로 만들고, HASH 가 비면
키 자체를 `DEL`(아니면 EXPIRE 갱신). 반환값은 남은 세션 수.
**감소·삭제·TTL 갱신이 한 원자 단위**여야 하는 이유: 탭 여러 개가 동시에 닫힐 때
읽고-쓰기가 갈라지면 카운터가 음수로 새거나 살아 있는 세션이 지워져 **재접속을 탈주로
오판**한다.

### `deadline_poll.lua` *(D-96)*
입력: `KEYS[1] = deadlines:{kind}`, `ARGV = [nowMillis, maxCount]`.

`ZRANGEBYSCORE (-inf, now] LIMIT 0 maxCount` + 가져온 것만 `ZREM` 을 한 덩어리로 묶는다.
**모든 인스턴스가 같은 ZSET 을 폴링**하므로 pop 이 원자적이지 않으면 두 인스턴스가 같은
타이머를 동시에 발화한다. 원자 pop 이라 한 항목은 정확히 한 인스턴스에만 가고, 인스턴스가
죽어도 ZSET 이 남아 다른 인스턴스가 자동 인계한다(리더 선출 불필요 — 리더 부재라는 장애
모드를 만들지 않으려는 선택). `LIMIT` 은 한 인스턴스가 폭주분을 독점하지 않게 하는 상한.
반환: 만료된 member 배열.

### `rate_limit_fixed_window.lua` *(D-84)*
입력: `KEYS[1] = ratelimit:{bucket}:{subject}`, `ARGV = [limit, windowSeconds]`.
`INCR` 후 카운트가 1(=윈도 첫 요청)일 때만 `EXPIRE` — 두 단계가 갈라지면 TTL 없는
카운터가 영구 잔존해 해당 subject 가 영구 차단된다. 한도 초과 `0`, 허용 `1`.

### `guest_daily_issue.lua` *(D-117)*
입력: `KEYS[1] = guest:issued:{UTC yyyy-MM-dd}`, `ARGV[1] = ttl 초(48h)`.
`INCR` 후 순번이 1(=그날 첫 발급)일 때만 `EXPIRE`, 새 순번을 반환한다(상한 비교·경보는
`GuestAccountService`). `rate_limit_fixed_window.lua` 와 같은 이유로 묶는다 — `INCR` 뒤
`EXPIRE` 가 실패하거나 프로세스가 죽으면 TTL 없는 날짜 키가 영구히 남고, 이후 요청은 순번이
2 이상이라 다시 걸지 않는다.

### `room_seq_next.lua`
입력: `KEYS[1]=room:{id}:seq`, `ARGV[1]=ttl 초(6h)`. `INCR` 후 `EXPIRE` 하고 새 seq 를
반환한다.

두 명령을 굳이 원자로 묶는 이유는 두 가지다. (1) 발행 경로는 이벤트마다 도는
핫패스라 왕복을 늘리고 싶지 않다. (2) 나눠 보내면 그 사이에 죽었을 때 TTL 없는 고아
카운터가 남는다 — 실제로 순수 `INCR` 이던 시절 방 하나당 카운터 하나가 영구히
적립됐다(문서는 처음부터 6h 였고 코드만 어긋나 있었다). 묶어두면 "카운터가 있으면
TTL 도 있다" 가 항상 참이다.

**매번** EXPIRE 하는 것도 의도다. 첫 발행에만 걸면 6h 를 넘기는 방에서 카운터가 매치
도중 만료돼 `INCR` 이 1부터 다시 시작하고, 클라의 seq gap 판정이 깨진다. 정리 Lua 로
지우지 않는 이유도 같다(위 `room_leave.lua` 3번 참고) — 방이 살아있는 동안 사라지면
안 되는 키라, 삭제가 아니라 TTL 로만 사그라들게 둔다.

### `room_action_seq.lua` (선택)
액션 처리 직후 `INCR seq` + 이벤트 페이로드를 Pub/Sub 으로 동시 발행. 단일 인스턴스
배포에서는 굳이 필요 없고 Spring 측 `convertAndSend` 로 충분.

## 직렬화 포맷

- JSON (`MappingJackson2HttpMessageConverter` 와 같은 ObjectMapper 인스턴스 사용).
- 손패는 `cardRef` 배열로 직렬화 (`{suit,rank}` 또는 `{special}`).
- `TichuState` 는 internal-only 타입이며 클라에 절대 노출되지 않는다.

## 키 청소

- 게임 종료(`GAME_ENDED` 처리) 시 `room:{id}:state`, `room:{id}:hand:*` 즉시 DEL.
- 방 메타(`room:{id}`, `players`) 는 잔류 인원이 잠시 결과 화면에 머무를 수 있도록
  TTL 10분으로 단축한 뒤 자연 만료.
- `presence:session:{sessionId}` 는 DISCONNECT 시 즉시 `DEL`,
  `presence:room:{roomId}` 는 `presence_leave.lua` 가 카운터를 내리고 0 이면 필드를 지운다
  (마지막 세션이 나가면 키까지 `DEL`). 탈주 유예는 이 프레즌스와 별개로
  `deadlines:desertion` 에 걸리며 기본 120s(D-79, `mirboard.desertion.grace-seconds`).
  대기실(WAITING) 끊김 유예(D-134)는 `deadlines:waiting-leave` — 만료 때 방을 다시 읽어 WAITING·플레이어·라이브 세션
  없음일 때만 leave(`mirboard.waiting.grace-seconds`, 기본 120s). 방 토픽 재구독이 `ZREM` 으로 취소한다.
- `RoomPresence.clearRoom` 은 현재 **호출부가 없다** — 정상 경로에서는 마지막 DISCONNECT 가
  카운터를 0 으로 만들며 키까지 지우므로(D-111 이후) 고아는 남지 않는다. 다만 세션이 끊김
  없이 방만 사라지는 경로에서는 TTL(6h)까지 잔류할 수 있다.

## 멀티 인스턴스 (D-96 이후 — 더 이상 범위 밖 아님)

- 단일 인스턴스 전제(D-03)는 **D-96 에서 번복**됐다. 인스턴스에 묶여 있던 세 가지
  (`WsSessionRegistry` · `TurnTimeoutScheduler` · `DesertionGraceScheduler`)가 위
  `presence:*` / `deadlines:{kind}` 로 옮겨졌고, 2-인스턴스 통합 테스트
  (`TwoInstanceHandoffIT`)가 데드라인 인계·중복 실행 0·교차 프레즌스 조회를 검증한다.
- STOMP 브로커는 여전히 Spring 내장 `SimpleBroker` 지만, fan-out 은 `MessageGateway`
  추상화 뒤에 있다(Phase 6D). `MIRBOARD_MESSAGING_GATEWAY=redis` 로 켜면 STOMP
  broadcast(`stomp:routes` 채널, `StompMessageRelay`)가 Redis Pub/Sub 위로 흐르므로
  **sticky session 없이** 작동한다. 기본값은 `in-memory`. 도메인 이벤트는 이 채널을 타지
  않는다 — 발행한 인스턴스에서만 처리한다(D-116, 구 `domain:event` 채널 폐기).

## `room_return_waiting.lua` (D-153)

정상 종료한 사람만의 방을 대기실로 돌린다. 매치 진행(`MatchProgressService.advance`)이 방 액션 락 안에서 부른다.

- 입력:
  - `KEYS[1]=room:{id}`
  - `KEYS[2]=room:{id}:players`
  - `KEYS[3]=room:{id}:ready`
  - `KEYS[4]=room:{id}:spectators`
  - `KEYS[5]=room:{id}:spectators_since`
  - `KEYS[6]=rooms:open`
  - `KEYS[7]=rooms:playing`(D-298 — 대기실로 돌아가면 게임 중 목록에서 뺀다)
  - `ARGV=[maxPlayers, roomId, now, botId...]`(D-290 — 봇 user id 전체)
- IN_GAME 일 때만 한 번에 처리한다.
  - 준비를 지운다(`DEL ready`).
  - 정원을 정한다(D-290): `lobbyCapacity`(시작 직전에 방장이 정해 둔 정원)가 있으면 그 값, 없으면 `maxPlayers` — `maxPlayers` 를 넘지 않고
    지금 앉은 인원보다 작지 않게.
  - **기다리던 관전자가 한 명이라도 앉게 되면(사람 수 < 정원) 봇을 모두 `LREM` 한다**(D-290 "사람이 오면 봇 모두 빼기" — 앉을
    관전자가 없으면 봇은 그대로 돌아온다, 사람은 빼지 않는다).
  - 관전자를 들어온 순서대로 그 정원까지 `RPUSH players`·`SREM`·`ZREM` 한다.
  - `status=WAITING`, `capacity=<그 정원>` 으로 두고 `HDEL lobbyCapacity`.
  - `ZADD rooms:open now roomId` 로 방 목록에 다시 올리고, 메타·좌석 TTL 을 6h 로 되돌린다.
- 반환:
  - `n` = 돌아간 뒤 좌석 수
  - `-1` = 방 없음
  - `-2` = IN_GAME 아님(그대로 둔다)

