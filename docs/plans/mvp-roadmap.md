# Mirboard - 보드게임 플랫폼 MVP 계획

## Context
- **목표**: 웹 기반 턴제 보드게임 **플랫폼** MVP. 여러 보드게임을 호스팅할 수 있는
  공통 허브를 갖추되, 첫 출시 게임으로 티츄를 구현한다.
- **현재 상태**: `C:\workspace\mirboard\` 는 비어있는 그린필드. 모든 코드 신규 작성.
- **핵심 비기능 요구**:
  - Server-Authoritative: 클라는 입력기/뷰어. 셔플/분배/족보검증/점수계산은 전부 서버.
  - State Hiding: 본인 손패는 본인 큐로만, 공개 정보는 토픽으로.
  - 개인정보 최소: `username`, `password_hash`, 전적만. email/phone/실명 등 컬럼 추가 금지.
  - **게임 확장성**: 새 보드게임을 추가하려면 `domain.game.{newgame}` 패키지만 추가하고
    `GameDefinition` Bean을 등록하면 카탈로그/방 생성/룰 디스패치가 자동으로 연결되어야
    한다. 로비/허브 코드는 수정 불필요.

## 0. 사용자 플로우 (UX Flow)

> **아래는 최초 설계안이고 현행이 아니다** — Phase 16 에서 게임별 로비 페이지가 폐지되어
> 허브·로비가 미르보드카페(`/games`) 한 화면으로 합쳐졌고(#1), 게임 시작 조건이 "정원
> 자동 시작"에서 "정원 + 전원 준비"로 바뀌었으며(#2), 게임은 티츄·스컬킹·원카드 3종이다(D-131).
> 현행 플로우는 `CLAUDE.md` §사용자 플로우 가 정본. 이 절은 이력으로 남긴다.

```
[Login]
   ↓ (성공 → JWT 저장)
[Game Hub]      ← /api/games 로 카탈로그 표시 (티츄: AVAILABLE, 그 외: COMING_SOON)
   ↓ (게임 카드 클릭)
[Game Lobby]    ← /api/rooms?gameType=TICHU&status=WAITING — 방 목록 + 생성 + 통합 채팅
   ↓ (방 입장 또는 생성)
[Waiting Room]  ← 4/4 모이면 자동으로 게임 시작
   ↓
[Game Table]    ← 티츄 플레이
```

- **Game Hub** 는 "어떤 게임을 할지" 선택하는 단일 화면. 카탈로그는 서버의
  `GameRegistry` 가 진실 공급원.
- **Game Lobby** 는 선택된 게임 타입으로 필터된 방 목록 화면. URL: `/games/tichu/lobby`.
- **통합 대기실 채팅** (`/topic/lobby/chat`) 은 Hub/Lobby 어느 화면에서든 동일하게
  보이는 플랫폼 전역 채팅. 게임별 격리 채팅은 MVP 범위 밖.

## 1. 기술 스택 결정 (defaults — 이의 없으면 채택)

| 영역 | 선택 | 이유 |
| --- | --- | --- |
| Build | **Gradle (Kotlin DSL) 8.10+** | Spring Boot 4.0 + Java 25 toolchain 지원 |
| Backend | **Java 25 (LTS), Spring Boot 4.0.1** (Web, WebSocket, Security, Data JPA, Data Redis), `lettuce` | Jakarta EE 11 / Spring Framework 7 베이스 |
| Auth | JWT (HS256, 12h), BCrypt | stateless, REST/WS 양쪽 재사용 |
| Migration | **Flyway** | JPA `ddl-auto`는 처음부터 금지 |
| Frontend | **Vite + React 18 + TS** (SPA) | 게임에 SSR 불필요, 빠른 HMR |
| WS Client | `@stomp/stompjs` + SockJS fallback | Spring STOMP와 표준 |
| DnD | `@dnd-kit` | 지침 명시 |
| 상태관리 | Zustand + React Query | 보일러플레이트 최소 |
| Test (BE) | JUnit 5 + Mockito + Testcontainers(PostgreSQL/Redis), Spring Boot Test 4.0 | Java 25 toolchain 동일 |
| Test (FE) | Vitest + React Testing Library | |
| Local Dev | **docker-compose** (PostgreSQL 16, Redis 7) | 1 명령으로 의존성 기동 |

### 1.1 Java 25 / Spring Boot 4.0 활용 포인트 (Phase 2~3 구현 가이드)

- **Virtual Threads 기본 활성화** — `spring.threads.virtual.enabled=true`. STOMP
  메시지 핸들러와 REST 컨트롤러 모두 가상 스레드 위에서 실행되어 동시 게임 수가
  늘어도 OS 스레드 풀 고갈 없이 처리. (`Tomcat` 도 가상 스레드 executor 지원.)
- **Sealed types + pattern switch (Java 21+ 표준화)** — `HandType`, `GameAction`,
  `GameEvent` 는 `sealed interface` 로 모델링하고 `switch` 표현식의 패턴 매칭으로
  분기. 룰 엔진의 누락 케이스를 컴파일러가 잡아준다.
  ```java
  return switch (action) {
    case PlayCardAction p -> apply(state, p);
    case PassAction      _ -> applyPass(state);
    case DeclareTichu    d -> declareTichu(state, d);
    // 새 액션 추가 시 컴파일 에러로 강제 검출
  };
  ```
- **Records + with-pattern** — `TichuState`, `TrickState`, `Card` 는 record로.
  불변 상태 전이 (`state.withTurn(next)`) 패턴이 자연스럽게 적용된다.
- **Jakarta EE 11 baseline** — 모든 import는 `jakarta.*`. `javax.*` 사용 금지
  (Spring Boot 4.x 는 처음부터 jakarta 만 지원).
- **Spring Security 7** — `SecurityFilterChain` lambda DSL 의 deprecation 정리됨.
  `httpSecurity.with(new MyConfigurer(), Customizer.withDefaults())` 형태 사용.
- **`RestClient` / `HttpServiceProxyFactory`** — 외부 호출이 생기면 `RestTemplate`
  대신 사용. (현재 MVP 범위에선 외부 호출 없음.)

## 2. 디렉토리 구조 (초기 스캐폴드)

```
mirboard/
├── docker-compose.yml          # postgres, redis
├── README.md
├── server/
│   ├── build.gradle.kts
│   └── src/
│       ├── main/java/com/mirboard/
│       │   ├── MirboardApplication.java
│       │   ├── domain/
│       │   │   ├── lobby/           # 회원/방/채팅
│       │   │   │   ├── auth/        # JwtService, AuthService, UserEntity
│       │   │   │   ├── room/        # RoomService, RoomRepository(Redis)
│       │   │   │   └── chat/        # LobbyChatController
│       │   │   └── game/
│       │   │       ├── core/        # GameDefinition, GameRegistry,
│       │   │       │                  GameEngine, TurnManager, ActionValidator,
│       │   │       │                  GameAction, GameEvent (sealed interfaces)
│       │   │       └── tichu/       # TichuGameDefinition (@Component) + TichuEngine + 룰
│       │   │           ├── card/    # Card, Deck, SpecialCard
│       │   │           ├── hand/    # HandType, HandDetector, HandComparator
│       │   │           ├── state/   # TichuState, TrickState, PrivateHand, TableView
│       │   │           ├── scoring/ # ScoreCalculator
│       │   │           └── action/  # PlayCardAction, PassAction, ... + validators
│       │   └── infra/
│       │       ├── config/          # SecurityConfig, WebSocketConfig, RedisConfig
│       │       ├── rest/            # AuthController, GameCatalogController,
│       │       │                      RoomController, StatsController
│       │       ├── ws/              # GameStompController, EventPublisher
│       │       └── persistence/     # JpaRepositories, Flyway migrations
│       └── test/java/...            # 도메인별 단위 테스트
└── client/
    ├── package.json, vite.config.ts, tsconfig.json
    └── src/
        ├── app/                     # Router, App shell
        ├── pages/                   # LoginPage, GameHubPage, LobbyPage,
        │                              RoomPage, GamePage
        ├── features/
        │   ├── auth/                # api, store, hooks
        │   ├── games/               # 카탈로그 fetch, 게임 카드 UI
        │   ├── lobby/               # 방 목록/생성/채팅 (게임별)
        │   └── tichu/               # board, hand, controls, dnd
        ├── ws/                      # useStompRoom, useLobbyStomp
        ├── api/                     # REST client (fetch wrapper + JWT)
        └── types/                   # 서버와 공유하는 이벤트 페이로드 타입
```

**경계 규칙**
- `domain.lobby` ↛ `domain.game.tichu` 직접 의존 금지. 게임 디스패치는 반드시
  `domain.game.core.GameRegistry` 를 통한다.
- `domain.game.tichu` 는 `domain.game.core` 의 인터페이스만 의존.
- `infra/ws/*` 컨트롤러는 도메인 서비스를 호출하기만 함 (룰 로직 금지).
- 새 게임 추가 절차: [new-game-checklist.md](../new-game-checklist.md)(D-360 — 단계별 공용 접점과 빠뜨리면 무엇이 잡는지).

## 2.1 GameRegistry / GameDefinition 패턴

```java
public sealed interface GameDefinition
        permits TichuGameDefinition /* future games here */ {
    String id();                       // "TICHU", "GO", ...
    String displayName();              // "티츄"
    String shortDescription();
    int minPlayers();
    int maxPlayers();
    GameStatus status();               // AVAILABLE | COMING_SOON | DISABLED
    GameEngine newEngine(GameContext ctx);
}

@Component
public class GameRegistry {
    private final Map<String, GameDefinition> byId;
    GameRegistry(List<GameDefinition> defs) {
        this.byId = defs.stream()
            .collect(toUnmodifiableMap(GameDefinition::id, identity()));
    }
    public List<GameDefinition> available()   { /* status==AVAILABLE 만 */ }
    public List<GameDefinition> catalog()     { /* COMING_SOON 포함 전체 */ }
    public GameDefinition require(String id)  { /* missing → NOT_FOUND */ }
}
```

- 방 생성 시 `RoomService` 는 `gameType` 을 `GameRegistry.require()` 로 검증 후
  capacity = `definition.maxPlayers()` 로 설정.
- 게임 시작 시 `definition.newEngine(ctx)` 로 엔진 인스턴스 생성.
- 카탈로그 정렬: AVAILABLE 먼저, 그 안에서 displayName 알파벳/가나다 순.

---

## Phase 1 — DB / API / 프로토콜 설계

### 1.1 MySQL 스키마 (Flyway `V1__init.sql`)

```sql
CREATE TABLE users (
  id            BIGINT      PRIMARY KEY AUTO_INCREMENT,
  username      VARCHAR(20) NOT NULL UNIQUE,        -- ID 겸 닉네임 (영숫자 3~20)
  password_hash VARCHAR(72) NOT NULL,                -- BCrypt
  win_count     INT         NOT NULL DEFAULT 0,
  lose_count    INT         NOT NULL DEFAULT 0,
  created_at    TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TABLE tichu_match_results (
  id           BIGINT      PRIMARY KEY AUTO_INCREMENT,
  room_id      VARCHAR(36) NOT NULL,
  finished_at  TIMESTAMP   NOT NULL DEFAULT CURRENT_TIMESTAMP,
  team_a_score INT         NOT NULL,
  team_b_score INT         NOT NULL,
  payload_json JSON        NOT NULL                   -- 참가자/세부 점수 등 (정규화는 추후)
);

CREATE TABLE tichu_match_participants (
  match_id BIGINT NOT NULL,
  user_id  BIGINT NOT NULL,
  team     CHAR(1) NOT NULL,                          -- 'A' | 'B'
  is_win   BOOLEAN NOT NULL,
  PRIMARY KEY (match_id, user_id),
  FOREIGN KEY (match_id) REFERENCES tichu_match_results(id),
  FOREIGN KEY (user_id)  REFERENCES users(id)
);
```

**절대 추가 금지**: `email`, `phone`, `real_name`, `birth_date`, `address`.

### 1.2 Redis 키 설계 (모두 `EXPIRE` 적용)

| 키 | 타입 | TTL | 설명 |
| --- | --- | --- | --- |
| `room:{id}` | HASH | 6h | `hostId, gameType, status(WAITING/IN_GAME/FINISHED), capacity, createdAt` |
| `room:{id}:players` | LIST(순서) | 6h | 입장 순서 (4명 cap) |
| `rooms:open` | ZSET | - | 대기방 목록 (score = createdAt) |
| `room:{id}:state` | STRING(JSON) | 6h | TichuState 전체 마스터 스냅샷 (서버만 접근) |
| `room:{id}:hand:{userId}` | STRING(JSON) | 6h | 해당 유저 손패 (서버만 접근, 클라엔 큐로 push) |
| `room:{id}:lock` | STRING | 30s | 입장/액션 원자화용 (SETNX) |
| `session:{userId}` | HASH | 30m | `currentRoomId, lastSeenAt, wsSessionId` |
| `presence:lobby` | SET | - | 로비 접속자 |

방 입장은 **Redis Lua 스크립트**로 원자화: capacity 체크 → `players` push → `room:{id}` 갱신을 한 트랜잭션.

> *(Phase 1 설계 시점 표. 정본은 `docs/redis-keys.md` — `session:{userId}`·`presence:lobby`
> 는 끝내 구현되지 않았고, 세션→방은 D-96 의 `presence:room:*`/`presence:session:*` 이
> 대신한다.)*

### 1.3 REST API 명세

| Method | Path | Body / Query | 응답 | 인증 |
| --- | --- | --- | --- | --- |
| POST | `/api/auth/register` | `{username, password}` | `{userId, username}` | × |
| POST | `/api/auth/login` | `{username, password}` | `{accessToken, expiresAt}` | × |
| GET  | `/api/me` | - | `{userId, username, winCount, loseCount}` | ○ |
| GET  | `/api/games` | - | `Game[]` (카탈로그, status 포함) | ○ |
| GET  | `/api/rooms` | `?gameType=TICHU&status=WAITING` | `Room[]` (요약) | ○ |
| POST | `/api/rooms` | `{name, gameType:"TICHU"}` | `Room` | ○ |
| POST | `/api/rooms/{id}/join` | - | `Room` | ○ |
| POST | `/api/rooms/{id}/leave` | - | 204 | ○ |
| GET  | `/api/rooms/{id}/resync` | - | `{tableView, privateHand, phase, currentTurnUserId, eventSeq}` | ○ (참여자만) |

### 1.4 STOMP 페이로드 규격

- **구독 토픽**
  - `/topic/lobby/chat` — 로비 채팅 (텍스트)
  - `/topic/lobby/rooms` — 방 목록 변경 알림
  - `/topic/room/{roomId}` — 방 내 공개 이벤트
  - `/user/queue/room/{roomId}` — 본인 전용 (손패, 권한 에러)
- **클라이언트 발행**
  - `/app/lobby/chat` — `{message}`
  - `/app/room/{roomId}/chat` — `{message}`
  - `/app/room/{roomId}/action` — 게임 액션
- **공통 envelope**
  ```json
  { "eventId": "uuid", "seq": 42, "type": "PLAYED", "ts": 1715600000,
    "payload": { ... } }
  ```
- **이벤트 타입 (서버→클라 공개)**: `ROOM_UPDATED`, `GAME_STARTED`, `HAND_DEALT_COUNT`, `CARDS_PASSED`, `PLAYED`, `PASSED`, `TURN_CHANGED`, `TRICK_TAKEN`, `WISH_MADE`, `TICHU_DECLARED`, `ROUND_ENDED`, `GAME_ENDED`, `PLAYER_DISCONNECTED`, `PLAYER_RECONNECTED`, `ERROR`.
- **이벤트 타입 (서버→클라 비공개)**: `HAND_DEALT`(8장), `HAND_DEALT_FULL`(14장), `RESYNC`.
- **액션 타입 (클라→서버)**: `DECLARE_GRAND_TICHU`, `DECLARE_TICHU`, `PASS_CARDS`(좌/우/파트너 각 1장), `PLAY_CARD`, `PASS`, `MAKE_WISH`(소원), `GIVE_DRAGON_TRICK`(상대팀 지정).

**Phase 1 산출물 = 본 섹션 + `docs/api.md`, `docs/stomp-protocol.md`, `docs/redis-keys.md`** 작성하고 사용자 승인 요청.

---

## Phase 2 — 로비 모듈

- **회원가입**: username 정규식 `^[A-Za-z0-9_]{3,20}$`, password 길이 8~64. BCrypt cost 10.
- **로그인**: JWT (`sub=userId`, `username`, `iat`, `exp`). 시크릿은 `application.yml` 외부 (`MIRBOARD_JWT_SECRET`).
- **Spring Security**: `SecurityFilterChain` stateless + JWT 필터 + STOMP `ChannelInterceptor`로 CONNECT 시 토큰 검증.
- **RoomService**
  - `createRoom`, `joinRoom`, `leaveRoom`: 모두 Lua 스크립트 원자 처리.
  - 4번째 입장 시 `status=IN_GAME` 으로 전이 + `GameEngine.start(roomId)` 호출.
  - 호스트 퇴장 시 다음 입장자 승격, 전원 퇴장 시 `room:*` 삭제.
- **통합 대기실 채팅**: 단순 STOMP relay, 메모리/Redis Pub-Sub 채널 선택은 단일 인스턴스 가정으로 in-memory.

**검증**: 4명 동시 입장 요청을 보내 capacity 5 이상 들어가는 케이스 0건 (통합 테스트, Testcontainers Redis).

### Phase 2 — 단계별 구현 로드맵 (review-able chunks)

Phase 2 는 한 번에 모든 파일을 만들지 않고 **검토 가능한 5개 청크**로 쪼개서 진행한다.
각 청크 종료 시 사용자에게 요약 보고 + 다음 청크 진입 동의.

#### Phase 2a — Gradle / Spring Boot 부트스트랩  ✅ 완료
- **목표**: `gradle :server:bootRun` 으로 빈 Spring Boot 가 떠서 MySQL/Flyway/Redis
  와 정상 통신함을 확인. 도메인 로직 0.
- **신규 파일**
  - `settings.gradle.kts` (root) — `rootProject.name="mirboard"`, `include("server")`
  - `server/build.gradle.kts` — Spring Boot 4.0.1, Java 25 toolchain, 필요한 starter
    (`web`, `websocket`, `security`, `data-jpa`, `data-redis`, `validation`,
    `flyway-core`, `flyway-mysql`, `mysql-connector-j`, `jjwt 0.12.x`).
  - `server/gradle.properties` — `org.gradle.parallel=true`, caching 옵션.
  - `server/src/main/java/com/mirboard/MirboardApplication.java`
  - `server/src/main/resources/application.yml` — DataSource/Redis/Flyway/JWT/가상스레드.
  - (선택) `gradle/wrapper/gradle-wrapper.properties` — 8.10 명시.
- **부트스트랩 메모**: `gradle-wrapper.jar` 는 바이너리라 본 도구로 생성 불가. 사용자가
  한 번 `gradle wrapper --gradle-version 8.10` 실행 (또는 Docker로
  `docker run --rm -v $PWD/server:/w -w /w gradle:8.10.0 gradle wrapper`).
- **검증**: `gradle :server:bootRun` → `Started MirboardApplication`, Flyway 가
  `flyway_schema_history` 갱신. Actuator 없이도 8080 떠야 함.

#### Phase 2b — 인증 (Auth)  ✅ 완료
- **목표**: `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/me` 가
  실제로 동작. BCrypt 해시 검증. JWT 발급/파싱.
- **패키지 / 신규 파일**
  - `com.mirboard.domain.lobby.auth/`
    - `User.java` — `@Entity`, fields: id, username, passwordHash, winCount,
      loseCount, createdAt. 정적 팩토리 `User.create(username, passwordHash)`.
    - `UserRepository.java` — `extends JpaRepository<User, Long>`, `findByUsername`.
    - `UsernamePolicy.java` — 정규식 검증 (`^[A-Za-z0-9_]{3,20}$`).
    - `PasswordPolicy.java` — 길이 8~64.
    - `AuthService.java` — `register(username, password)`, `login(username, password)
      → AuthenticatedUser`. 예외: `UsernameTakenException`,
      `BadCredentialsException`.
    - `JwtService.java` — `issue(userId, username) → token`,
      `parse(token) → AuthPrincipal`. HS256, exp = `mirboard.jwt.expiresInSeconds`.
    - `AuthPrincipal.java` — `record AuthPrincipal(long userId, String username)`.
  - `com.mirboard.infra.rest.auth/`
    - `AuthController.java` — `/api/auth/register`, `/api/auth/login` 핸들러 +
      요청/응답 DTO.
    - `MeController.java` — `/api/me`.
  - `com.mirboard.infra.config/`
    - `SecurityConfig.java` — stateless `SecurityFilterChain`. `/api/auth/**` 와
      `/api/games` (다음 청크) 만 permitAll, 나머지는 authenticated.
    - `JwtAuthFilter.java` — `OncePerRequestFilter`, `Authorization: Bearer ...`
      파싱 → SecurityContext에 `AuthPrincipal` 셋팅.
  - `com.mirboard.infra.web/`
    - `GlobalExceptionHandler.java` — `@RestControllerAdvice`, 도메인 예외 →
      `docs/api.md` 의 `{error:{code,message,details}}` 포맷.
  - 테스트
    - `AuthServiceTest` — 정책 위반, 중복 username, 인증 성공/실패.
    - `JwtServiceTest` — 발급→파싱 round-trip, 만료 토큰, 잘못된 서명.
    - `AuthControllerIntegrationTest` — `@SpringBootTest` + Testcontainers MySQL.
      `/register` → `/login` → `/me` 시나리오.
- **검증**: 위 통합 테스트 통과 + `curl` 시나리오 README 에 추가.

#### Phase 2c — 게임 카탈로그 (GameRegistry + Tichu stub)  ✅ 완료
- **목표**: `GET /api/games` 가 티츄(AVAILABLE) 만 반환. Phase 3 에서 채울 엔진은
  스텁이지만 메타데이터는 진짜.
- **신규 파일**
  - `com.mirboard.domain.game.core/`
    - `GameDefinition.java` — `sealed interface` (현재는 `permits
      TichuGameDefinition`).
    - `GameStatus.java` — enum `AVAILABLE | COMING_SOON | DISABLED`.
    - `GameRegistry.java` — `@Component`, 생성자 주입 `List<GameDefinition>` →
      `Map<String, GameDefinition>`. `available()`, `catalog()`, `require(id)`.
    - `GameEngine.java`, `GameContext.java`, `GameAction.java`, `GameEvent.java`
      — Phase 3 에서 채울 sealed interface 빈 골격만.
  - `com.mirboard.domain.game.tichu/`
    - `TichuGameDefinition.java` — `@Component` (sealed permit), 메타값 하드코딩.
      `newEngine` 는 `UnsupportedOperationException` 로 마킹 ("Phase 3 에서 구현").
  - `com.mirboard.infra.rest.games/`
    - `GameCatalogController.java` — `/api/games`, `/api/games/{id}`.
  - 테스트
    - `GameRegistryTest` — 빈 수집/정렬/`require` 미존재 케이스.
    - `GameCatalogControllerTest` — `@WebMvcTest`, 카탈로그 응답 형식 검증.

#### Phase 2d — 방 (Room) + Redis 원자성  ✅ 완료
- **목표**: 4명 동시 입장 시 capacity 위반 0건. `/api/rooms` 전체 동작.
- **신규 파일**
  - `com.mirboard.domain.lobby.room/`
    - `RoomStatus.java` — enum WAITING/IN_GAME/FINISHED.
    - `Room.java` — record (메타 DTO).
    - `RoomService.java` — create/list/join/leave/get/resync(stub).
    - `RoomRepository.java` — Redis 접근 추상화. `RedisTemplate<String,String>` 위에
      Lua 스크립트 실행.
    - 리소스: `server/src/main/resources/lua/room_join.lua`,
      `room_leave.lua`. `DefaultRedisScript<String>` 로 로드.
  - `com.mirboard.infra.config/RedisConfig.java` — String/Hash serializer 명시.
  - `com.mirboard.infra.rest.rooms/RoomController.java` — `/api/rooms` 모음.
  - 테스트
    - `RoomServiceConcurrencyIT` — Testcontainers Redis, 10개 스레드가 한 방에 join
      시도해도 capacity(=4) 초과 0건.
    - `RoomControllerIntegrationTest` — 생성/입장/조회/퇴장 시나리오, JWT 필요.
- **수정 파일**: `SecurityConfig` — `/api/games`, `/api/rooms/**`, `/api/me`,
  `/api/me/stats` 등의 authenticated 룰 정리.

#### Phase 2e — WebSocket / STOMP + 로비 채팅  ✅ 완료
- **목표**: 로그인한 유저가 STOMP 로 CONNECT 하고 `/topic/lobby/chat`,
  `/topic/lobby/rooms` 를 구독/발행.
- **신규 파일**
  - `com.mirboard.infra.config/WebSocketConfig.java` — `@EnableWebSocketMessageBroker`,
    SimpleBroker(`/topic`, `/user/queue`), app prefix `/app`, user prefix `/user`,
    SockJS endpoint `/ws`.
  - `com.mirboard.infra.ws/StompAuthChannelInterceptor.java` — CONNECT 시 JWT 헤더
    검증, `Principal` 셋팅.
  - `com.mirboard.infra.ws.lobby/LobbyStompController.java` — `/app/lobby/chat` 핸들러.
  - `com.mirboard.infra.ws.rooms/RoomLobbyEventPublisher.java` — Room 변경 시
    `/topic/lobby/rooms` 브로드캐스트.
  - 테스트
    - `WebSocketAuthIntegrationTest` — JWT 없는 CONNECT 거절.
    - `LobbyChatIntegrationTest` — 두 클라이언트가 채팅 송수신.

### Phase 2 완료 (Done) 정의
1. `gradle :server:test` 전체 통과.
2. `gradle :server:bootRun` 후 위 모든 엔드포인트가 `curl` / Postman 으로 동작.
3. 4명 동시 입장 부하 테스트(`RoomServiceConcurrencyIT`)에서 capacity 위반 0건.
4. `docs/decisions.md` 에 Phase 2 진입/구현 결정 항목 추가.
5. README 의 명령 카탈로그에 `gradle :server:bootRun`, `gradle :server:test --tests
   ...` 예시 보강.

---

## Phase 3 — 티츄 코어 (룰 엔진)

### Phase 3 — 청크 분해 (review-able chunks)

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 3a | `card/` 패키지 — Suit/Special/Card record + Deck (SecureRandom + 시드 고정 테스트) | ✅ 완료 |
| 3b | `hand/` 패키지 — HandType enum, HandDetector(Phoenix 미고려), HandComparator | ✅ 완료 |
| 3c | Phoenix 와일드 + Mahjong 소원 + 특수카드 룰 (Wish, PlayContext) | ✅ 완료 |
| 3d | `state/` + `action/` — TichuState sealed, TichuAction sealed, TurnManager, ActionValidator | ✅ 완료 |
| 3e | `scoring/` — ScoreCalculator (트릭 점수, 1등 클리어, 더블 빅토리, 티츄 ±100/±200) | ✅ 완료 |
| 3f | TichuEngine 통합 + `TichuGameDefinition.newEngine` 실구현 | ✅ 완료 |

각 청크 끝에 변경 요약 + 다음 청크 진입 동의.



### 3.1 카드 모델
```java
enum Suit { JADE, SWORD, PAGODA, STAR }            // 일반 4슈트
enum Special { MAHJONG, DOG, PHOENIX, DRAGON }      // 4장의 특수카드
record Card(Suit suit, int rank /*2-14*/, Special special /* nullable */)
```
- 총 56장 = 일반 13×4 + 특수 4.
- `Deck.shuffled(SecureRandom)` 로 셔플.

### 3.2 분배
1. 각자 8장 → `HAND_DEALT` 큐로 전송 → Grand Tichu 선언 기회.
2. 각자 +6장 (총 14) → `HAND_DEALT_FULL` → Tichu 선언 기회.
3. 카드 패스: 좌/우/파트너에게 각 1장 → 동시 공개.

### 3.3 족보 판별 (`HandDetector`)
- 검출 종류: `SINGLE`, `PAIR`, `TRIPLE`, `FULL_HOUSE`, `STRAIGHT(≥5)`, `CONSECUTIVE_PAIRS(≥3쌍)`, `BOMB(four-of-a-kind)`, `STRAIGHT_FLUSH_BOMB(≥5, 동일 슈트)`.
- 비교 (`HandComparator`): 같은 타입·길이 안에서만 일반 비교. BOMB은 임의 타입을 끊을 수 있고, BOMB끼리는 길이 우선 → 랭크.
- Phoenix 와일드 처리: SINGLE 단독 시 현재 트릭 최강 +0.5, 콤보 안에서는 일반 카드 대체 (Bomb/Straight-Flush-Bomb 구성에는 사용 불가). 검출기가 가능한 해석을 모두 생성하고 가장 강한 합법 해석을 선택.

### 3.4 특수 카드 룰
- **Mahjong(1)**: 보유자가 첫 트릭 리드. 카드 낼 때 2~14 중 하나를 소원으로 지정 가능. 소원이 살아있는 동안 가능한 한 해당 랭크를 포함한 합법 플레이를 강제.
- **Dog**: 단독으로만 플레이. 즉시 파트너 차례로 이동. 점수 0.
- **Dragon**: 최강 싱글. 트릭을 가져가면 +25점. 본 트릭을 **상대 팀 둘 중 하나에게 양도** 필수 (`GIVE_DRAGON_TRICK`).
- **Phoenix**: 1/4 점수 카드 아니면 -25, 보유자에게 마이너스.

### 3.5 점수 계산 (`ScoreCalculator`)
- 카드 점수: 5(5점), 10(10점), K(10점), Dragon(+25), Phoenix(-25).
- 한 라운드 종료 조건: 한 팀의 두 명이 모두 카드를 모두 소진(=더블 빅토리, +200) 또는 마지막 한 명 남을 때까지.
- 1등 클리어(혼자 손패 0) → 본인 트릭 점수 + 상대팀 트릭 점수 모두 본인 팀, 남은 손패는 상대팀 다른 한 명에게.
- 티츄 ±100, 그랜드 티츄 ±200 (성공/실패).

### 3.6 액션 검증 (`ActionValidator`)
- 차례 검증, 보유 카드 검증, 족보 적법성, 소원 강제, Phoenix 사용 제한, Dragon 양도 대상 검증.
- 위반 시 본인 큐로 `ERROR` 발행, 상태 변경 없음.

### 3.7 단위 테스트 (필수)
- 각 족보 인식 (양성/음성 케이스 각 ≥3).
- 비교: 동일 타입 비교, BOMB 우선, BOMB vs BOMB, STRAIGHT_FLUSH_BOMB 최강.
- Phoenix 엣지: 페어/스트레이트/풀하우스 대체, 봉황+에이스 단독.
- 소원 강제 활성/해제 시 카드 강제 선택 검증.
- Dog 즉시 파트너 턴.
- Dragon 트릭 양도 검증.
- 점수: 단일 라운드, 더블 빅토리, 티츄 성공/실패, 그랜드 티츄 성공/실패.
- **목표 커버리지**: `domain.game.tichu` 의 hand/scoring 패키지 라인 ≥ 90%.

---

## Phase 4 — 통합 (WS + 클라이언트 + 재접속)

### Phase 4 — 청크 분해 (review-able chunks)

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 4a | 게임 lifecycle: `GameStartingEvent`, `TichuGameStateStore`, `TichuRoundStarter`, RoomService 트리거 + IT | ✅ 완료 |
| 4b | STOMP 게임 액션 핸들러 (`GameStompController`), 락 + 액션 디스패치, 공개/비공개 이벤트 발행 | ✅ 완료 |
| 4c | TableView/PrivateHand 매퍼 + `/api/rooms/{id}/resync` 실구현 | ✅ 완료 |
| 4d | 프론트엔드 스캐폴드: Vite + React + Auth + GameHub + Lobby 페이지 | ✅ 완료 |
| 4e | 프론트엔드 GameTable + `useStompRoom` 훅 + 카드 클릭 선택 (dnd-kit 보류) | ✅ 완료 |
| 4f | 재접속 동기화 + 1게임 시연 검증 (강제 종료 후 복원) | ✅ 완료 |

### 4.1 WebSocket 컨트롤러 1
```
@MessageMapping("/room/{roomId}/action")
public void onAction(@DestinationVariable String roomId,
                     @Payload ActionEnvelope env,
                     Principal principal) {
  // 1) 락 획득 (room:{id}:lock, 짧은 TTL)
  // 2) 현재 상태 로드 → ActionValidator → GameEngine.apply()
  // 3) 새 상태 저장 → 공개 이벤트는 /topic/room/{id}, 비공개는 /user/queue
  // 4) 락 해제
}
```
- 이벤트 시퀀스 번호(`seq`)는 `room:{id}:seq` INCR 로 단조 증가.

### 4.2 상태 은닉
- `TableView` (공개): 각자의 손패 **장수만**, 트릭 히스토리, 현재 턴, 점수, 티츄 선언 상태.
- `PrivateHand` (본인만): 실제 카드 배열, 가능한 합법 플레이 힌트(선택).

### 4.3 React 훅 `useStompRoom(roomId)`
- CONNECT 시 JWT 헤더 전달.
- `/topic/room/{roomId}` + `/user/queue/room/{roomId}` 동시 구독.
- 자동 재접속(지수 백오프) + 재접속 직후 `GET /api/rooms/{id}/resync` 호출하여 상태 복원.
- 수신 이벤트는 Zustand 스토어에 reducer 패턴으로 반영.

### 4.4 재접속 동기화
- `/api/rooms/{id}/resync`: 인증된 사용자가 해당 방의 참여자임을 확인 → `room:{id}:state` + `room:{id}:hand:{userId}` 반환.
- 클라는 자체 `seq` 보다 큰 이벤트만 적용 (idempotent).

### 4.5 UI 흐름
- Login → Lobby (방 목록 + 생성 + 채팅) → Room (4/4 모이면 자동 시작) → GameTable.
- GameTable: 본인 손패 정렬·드래그(`@dnd-kit`), 선택 셋 → 클라에서 족보 후보 표시(UX 힌트만, 권한은 서버) → "Play" 버튼.
- 특수 인터랙션 모달: 소원 선택, 드래곤 양도 대상 선택, 카드 패스 단계.

---

## 검증 (단계별 Done 정의)

| Phase | Done 기준 |
| --- | --- |
| 1 | `docs/*.md` 3종 사용자 승인. `docker-compose up` 으로 mysql/redis 기동 확인. Flyway V1 적용 성공. |
| 2 | 회원가입/로그인 e2e 통과, 방 4인 동시 입장 동시성 테스트(capacity 위반 0건), 통합 대기실 채팅 양방향. |
| 3 | 룰 단위 테스트 ≥ 90% (hand/scoring), 모든 특수카드 시나리오 통과. |
| 4 | 4명 한 게임 전체 플레이 성공, 임의 1명 강제 종료 후 5초 내 재접속하면 UI 상태 완전 복원, 잘못된 액션 시 본인만 ERROR 수신·다른 플레이어 상태 불변. |

---

## 작업 순서 (사용자 승인 게이트)
1. **Phase 1 설계 산출물** → 사용자 검토 → 승인 후 Phase 2. ✅
2. **Phase 2 로비 모듈 + 통합테스트** → 사용자 검토 → 승인 후 Phase 3. ✅ (2a/2b/2c/2d/2e 모두 완료, 사용자 검증 대기)
3. **Phase 3 티츄 코어 + 단위테스트 리포트** → 사용자 검토 → 승인 후 Phase 4. ✅ (3a~3f 모두 완료, 사용자 검증 대기)
4. **Phase 4 통합 + 시연** → 최종 검증. ✅ (4a~4f 모두 완료, README 시연 플로우 정리)

---

## Phase 5 — Post-MVP Follow-up

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 5a | 매치 결과 영속화 + win/lose 카운트 + 방 FINISHED 전이 | ✅ 완료 |
| 5b | Dealing/Passing 프리뤼드 (Grand Tichu, Tichu, 카드 패스) | ✅ 완료 |
| 5c | 멀티 라운드 누적 점수 + 1000점 매치 종료 | ✅ 완료 |
| 5d | 라이브 patch (seq 기반 부분 갱신, /resync polling 축소) | ✅ 완료 |
| 5e | UI polish + @dnd-kit 손패 정렬 + i18n 베이스 | ✅ 완료 |

각 Phase 종료 시 변경사항 요약 + 다음 Phase 진입 동의를 사용자에게 요청.

---

## Phase 6 — Post-MVP 확장 (E → A → C → D)

사용자 결정 (D-33): MVP 룰 UX 마감(E) → 운영성/관전(A) → 디자인 토큰/공용 컴포넌트(C) →
멀티 인스턴스(D) 순. **Option B (새 게임 추가) 는 본 사이클에서 제외** — 별도 사이클.
외부 브로커 채택: Redis Pub/Sub.

### Phase 6E — 티츄 룰 UX 마감

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 6E-1 | `MakeWishModal` — Mahjong 카드 플레이 시 rank 2~14 선택 | ✅ 완료 (`bacaf34`) |
| 6E-2 | `GiveDragonTrickModal` — Dragon 트릭 양도 좌석 선택 | ✅ 완료 (`3642655`) |
| 6E-3 | Phoenix 단독 SINGLE 표시 — currentTop 영역 배지 + 툴팁 | ✅ 완료 (`f31bb26`) |
| 6E-4 | 이벤트 리듀서 회귀 테스트 — TRICK_TAKEN 후 activeWishRank 유지 / DRAGON_GIVEN seq-only | ✅ 완료 |

**Done 기준**: 4탭 모의 게임에서 Mahjong 소원/Dragon 양도/Phoenix 단독 SINGLE 전부
정상 UX. `npm --prefix client run test` 그린.

### Phase 6A — 운영 강화 + 관전 모드

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 6A-1 | MDC (userId/roomId/eventId) + 로그 패턴 자동 부착 | ✅ 완료 (`3128a61`) |
| 6A-2 | 도메인 이벤트 감사 로그 | ✅ 완료 (`0ad15b6`) |
| 6A-3 | Actuator + Micrometer + Prometheus endpoint | ✅ 완료 (`70de3e3`) |
| 6A-4 | 도메인 카운터 6개 (Micrometer) | ✅ 완료 (`bddece9`) |
| 6A-5 | 관전 모드 — Room.spectatorIds, `/api/rooms/{id}/spectate`, resync 검증 확장 | ✅ 완료 (`da23dc7`) |
| 6A-6 | 클라 관전 — RoomPage spectator 감지 + GameTable spectator UI + LobbyPage 방 ID 관전 입력 | ✅ 완료 |
| (보류) | LobbyPage 의 IN_GAME 방 자동 목록 — 서버 측 별도 추적 ZSET 필요 (별도 사이클) | 보류 |

**Done 기준**: `/actuator/prometheus` 에 도메인 카운터 노출. 관전자 통합 테스트 (TableView O,
PrivateHand X, 액션 송신 거절). 로그 MDC 일관성 확인.

### Phase 6C — UI 디자인 토큰 + 공용 컴포넌트

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 6C-1 | CSS 디자인 토큰 (`tokens.css`) + 핵심 16색 var() 치환 | ✅ 완료 (`48d0806`) |
| 6C-2 + 6C-3 | 공용 컴포넌트 (Button/Input/Modal/Stack/Badge) + Login/Register/Room/모달 리팩토링 | ✅ 완료 (`b81a1c1`) |
| 6C-4 | 모바일 @media (720px/480px) 좌석 그리드/패스 슬롯/wish grid 적응 | ✅ 완료 |
| (보류) | 잔여 21색 (페이지 특수 톤) 토큰화 — 별도 사이클 | 보류 |

**Done 기준**: `styles.css` 의 hardcode 색상 0건. `npm run build` 통과. Chrome 모바일
시뮬레이터 화면 깨짐 없음.

### Phase 6D — 멀티 인스턴스 (Redis Pub/Sub)

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 6D-1 | `MessageGateway` + Redis/InMemory 구현체 + 단위 테스트 | ✅ 완료 |
| 6D-2 | STOMP broadcast 멀티인스턴스화 (StompPublisher/Relay/Route) | ✅ 완료 |
| 6D-3 | `DomainEventBus` — local + Redis Pub/Sub fan-out + instanceId self-skip | ✅ 완료 → D-116 에서 폐기(리스너 중복 실행) |
| 6D-4 | README 분산 시연 가이드 + application.yml gateway 토글 | ✅ 완료 |
| (보류) | docker-compose `multi` 프로파일 — Dockerfile 추가 후 별도 사이클 | 보류 |

**Done 기준**: 기존 통합 테스트 그린 + 두 인스턴스 분산 시연 시 양쪽 동기화. eventId 중복
처리 0건.

---

## Phase 7 — 친구 시연 배포 (Fly.io + Postgres + Upstash Redis)

D-39 의 결정에 따라 RDB 를 Postgres 로 통일하고 Fly.io Tokyo 리전 + Upstash Redis
(Tokyo) 위에 단일 머신 1대로 띄운다. 친구 5~10 명 수준 시연이 목표라 cost
$5~10/mo 이내. Spring Boot 의 정적 리소스 핸들러로 React 번들까지 같이 서빙해
nginx sidecar 불필요.

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 7-1 | V1 마이그레이션 Postgres 문법 + JDBC 드라이버 교체 + Testcontainers (9 IT) + docker-compose | ✅ 완료 (D-39) |
| 7-2 | 서버 Dockerfile (multi-stage: Gradle → JRE 25) + `fly.toml` (Tokyo, 1 machine, 256MB?) + env 스펙 | 대기 |
| 7-3 | Upstash Redis (TLS) 접속 설정 + `application-prod.yml` profile 분기 + CORS + Spring static + SPA fallback | 대기 |
| 7-4 | 클라 Vite 빌드 → `server/src/main/resources/static/` 복사 Gradle task + README 배포 섹션 | 대기 |
| 7-5 | 사용자가 Fly/Upstash 셋업 → `flyctl deploy` → 동작 검증 (회원가입/방/게임) | 대기 |

**Done 기준**: 친구가 도메인으로 접속해 회원가입 → 4탭 게임이 끝까지 진행됨. 운영
카운터 + MDC 로그가 prod 환경에서도 노출. 비용 알람 셋업 (Fly $20/월 한도).

---

## Phase 8 — 포스트-배포 UX/기능 확장 (D-40)

Phase 7 배포 직후 사용자가 요청한 10개 항목 (보드 풍 레이아웃, 트럼프 카드 비주얼,
ELO 등급, 팀 옵션, 재접속/직접 링크, 인-게임 채팅, AI 생성 자산, 하이핸드 이펙트)
을 의존성·위험 순서로 7개 sub-phase 로 분할. Phase 6 패턴 답습 — 각 청크 끝
사용자 검토/승인 후 다음 진입.

### 결정된 정책 (D-40)
- AI 이미지: 사전 생성 → `client/public/{cards,characters,board}/*.webp` 정적 번들.
- 등급: ELO + 6단계 티어. `users.rating INT DEFAULT 1000` V2 마이그레이션. K-factor
  32 (신규 < 30 게임: K=40). 티어 derived (BRONZE <1100 / SILVER 1100-1249 / GOLD
  1250-1399 / PLATINUM 1400-1549 / DIAMOND 1550-1699 / MASTER ≥1700).
- 카드 룩: 트럼프 비주얼 (둥근 모서리/흰 배경/코너 랭크/큰 슈트) + Tichu 4슈트 도메인
  enum 유지. 특수 4종 일러스트.
- 채팅: 인메모리 (영속화 없음, 로비 채팅 패턴 동일).
- Disconnect: 무한 재접속 대기 + 호스트 수동 abort.

### 진입 조건
Phase 7-5 (배포 검증) 그린 후 8A 시작.

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 8A | 재접속 UX 배너 + 직접 링크 `joinOrReconnect` 분기 (IN_GAME 방 reconnect vs spectator) + 호스트 abort | ✅ 완료 (D-41) |
| 8B | 인-게임 채팅 (`/app/room/{id}/chat` + `RoomChat` 패널 + 안 읽은 카운트 뱃지) | ✅ 완료 (D-42) |
| 8C | 팀 옵션 — `Room.teamPolicy` enum (SEQUENTIAL/RANDOM/MANUAL) + 대기실 `SeatingPanel` UI | ✅ 완료 (D-43, MANUAL 드래그 보류) |
| 8D | ELO + 티어 — V2 마이그레이션 + `EloCalculator` + `MatchResultRecorder` 통합 + 프로필 `TierBadge` | ✅ 완료 (D-44) |
| 8E | 보드 풍 레이아웃 — 좌석 본인 시점 회전 (하/상/좌/우) + 손패 부채꼴 + 모바일 가로 일렬 폴백 | ✅ 완료 (D-45) |
| 8F | AI 이미지 — 마스터 prompt + 4장 PoC → 56 + 캐릭터 4 + 보드 1 + `CardChip` 이미지화 | ✅ 완료 (D-46, 실제 자산은 사용자 채움) |
| 8G | 하이핸드 이펙트 — BOMB/STRAIGHT_FLUSH_BOMB SVG 애니메이션 + 사운드 + mute 토글 | ✅ 완료 (D-47, 실제 mp3 는 사용자 채움) |

### 핵심 위험
1. **8A 분기 오류** = 손패 노출 (State Hiding 위반). Phase 8 최대 위험. 4명 게임 +
   5번째 사용자 직접 링크 진입 케이스로 통합 테스트 필수.
2. **8E 모바일 반응형 붕괴** — `@media (max-width: 640px)` 폴백 명시.
3. **8F 톤 일관성** — 4장 PoC 사용자 승인 후 나머지 52장.
4. **8G 자동재생 차단** — 첫 사용자 클릭 후 `AudioContext.resume()`.

**Done 기준**: 7개 sub-phase 각각 검증 통과 + Fly.io 배포 환경에서 4탭 풀 시나리오
시연 (보드 풍 + 트럼프 카드 + 채팅 + 재접속 + ELO 갱신).

각 sub-phase 의 영향 파일·청크 상세 표는 사용자 plan 스크래치
(`/Users/yupchang/.claude/plans/abstract-marinating-mochi.md` Phase 8 섹션) 참고.

---

## Phase 9 — 솔로 모드 (봇 3명) + 코드 수정 검증 자동화

진입 조건: Phase 8 완료. 목적: (1) 친구 3명 없이 1명으로 풀 게임 시연 가능, (2) 코드
수정 시 회귀를 catch 하는 자동화 layer 구축.

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 9A | V3 마이그레이션 `users.is_bot BOOLEAN` + 시드 봇 4명 + `BotUserRegistry` @Component | ✅ 완료 (D-49) |
| 9B | `Room.fillWithBots` + `botSeats` derived + `RoomService.createRoom` 자동 봇 join | ✅ 완료 (D-50) |
| 9C | `LegalActionEnumerator` + `RandomBotPolicy` + `BotScheduler` + `MatchProgressService` 추출 + 봇 매치 ELO 우회 | ✅ 완료 (D-51) |
| 9D | 클라 — 토글 / 솔로 배지 / `SeatAvatar` 봇 표시 / GameTable 솔로 배너 | ✅ 완료 (D-55) |
| 9E | `BotMatchSimulationIT` (1+10회) — Dog 완주-파트너 leader 엔진 버그 fix | ✅ 완료 (D-52) |
| 9F | `.husky/pre-commit` — 클라 tsc + vitest + 서버 컴파일 | ✅ 완료 (D-53) |
| 9G | `.github/workflows/ci.yml` — server / client / bundle-jar 3 job | ✅ 완료 (D-54) |

**Done 기준**: 방 생성 시 "🤖 빈 좌석 봇으로 채우기" 체크 → 즉시 IN_GAME → 봇 자동 진행
매치 완주. `./gradlew :server:test` + `npm --prefix client run test` 그린. CI workflow
+ pre-commit hook 활성화.

---

## Phase 10 — 티츄 룰 검증 보강 + 명세 문서

진입 조건: Phase 9 완료. 목적: (1) 코드와 룰의 1:1 mapping 문서 정착, (2) 특수 카드
결정적 시나리오 + Wish follow 강제 + Rule invariant 로 검증 갭 해소.

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 10A | `docs/rules-tichu.md` 14 섹션 명세 (카드/라이프사이클/선언/패스/핸드/Phoenix/비교/특수4종/wish/BOMB/트릭/라운드/점수/매치) | ✅ 완료 (D-56) |
| 10B | `TichuSpecialCardScenarioTest` 15 결정적 시나리오 (Mahjong wish 4 / Dog 3 / Dragon 3 / Phoenix 3 / BOMB 2) | ✅ 완료 (D-57) |
| 10C | `WishFulfillmentChecker` + ActionValidator wish follow 강제 마감 (line 82 "deferred" 주석 제거) | ✅ 완료 (D-58) |
| 10D | `TichuInvariantChecker` (카드 보존/finishedOrder/턴/wish) + BotMatchSimulationIT 통합. **Dog 카드 보존 엔진 버그 catch + fix** | ✅ 완료 (D-59) |

**Done 기준**: 위 4 청크 그린 + 전체 서버 회귀 1m20s 그린 + `docs/rules-tichu.md` 가
모든 룰 코드 mapping single source of truth 로 동작.

---

## Phase 11 — 검증 자동화 wrapper (D-60)

`scripts/check.sh` 7 서브커맨드 (fast/rules/server/client/all/bot-stress/infra) +
Colima Docker socket 자동 감지 + `.husky/pre-commit` 위임. 기존 raw gradle/npm
명령 그대로 유지, CI 미수정 (의도적).

## Phase 12 — 배포 시연 버그 픽스 + UX 보강 (D-61~64)

`mirboard.fly.dev` 첫 실배포 시연에서 발견된 4 이슈.

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 12A | SecurityConfig 비-API default-permit — 정적 자산/SPA 401 픽스 (route-drift 버그 클래스 제거) | ✅ 완료 (D-61) |
| 12B | `applyPlayCard` 가 Played 직후 HandDealt 재발행 — 낸 패 손에서 제거 | ✅ 완료 (D-62) |
| 12C | 클라 경량 판별기 `handType.ts` — 선택 카드 조합명 hint (서버가 진실공급원) | ✅ 완료 (D-63) |
| 12D | 티츄 선언자 한국어 pill 배지 강화 (데이터 흐름 변경 X, 표시 레이어만) | ✅ 완료 (D-64) |

**Done 기준**: 12A+12B 배포 후 게임 플레이 가능 (카드 이미지 200, 낸 패 사라짐).
12C/12D 시연에서 조합명·선언 배지 표시. 전체 회귀 그린.

## Phase 13 — 시연 UX/기능 7건 (D-66)

| 청크 | 내용 | 상태 |
| --- | --- | --- |
| 13A | #2 MakeWish J/Q/K/A · #4 내기버튼 유효조합 · #5 기본 랭크정렬+버튼제거 · #7 Dragon 즉시양도 | ✅ 완료 |
| 13B | #1 패스 카드 UX 뒤집기 (카드 먼저 → 슬롯) | ✅ 완료 |
| 13C | #3 RoomPage 폴링 → per-room meta WS (`useRoomMeta`) | ✅ 완료 |
| 13D | #6 개인 턴 타이머 + 자동 진행 (`TurnTimeoutScheduler`/`TimeoutActionPolicy`) | ✅ 완료 |

**Done 기준**: 7건 시연 동작. 서버 전체 회귀 + bot-stress + 클라 그린.
TurnTimeoutSchedulerIT 로 타임아웃 자동진행 매치 완주 검증. turnSeconds=0 시
기존 동작 완전 호환.

## Phase 14 — 로컬 실행 wrapper (D-68, D-69)

`scripts/dev.sh` (up/server/client/bundled/all/down) 로 로컬 풀스택을 단축.
기능 무변경, 오케스트레이션 편의. Colima→OrbStack socket 자동 감지(D-69).

## Phase 15 — 시연 UX 6건 (D-70, 전부 클라 전용)

| 항목 | 내용 | 상태 |
| --- | --- | --- |
| #1 | 매치 종료 화면(승리팀+라운드별 표+최종점수) + 게임 중 상시 스코어보드 | ✅ 완료 |
| #2 | 패스카드 — 줄 사람 클릭 시 그 카드/선택지 제거 | ✅ 완료 |
| #3 | 경기장 센터 낸 카드 비겹침 (CSS) | ✅ 완료 |
| #4 | 티츄/그랜드 선언 중앙 대형 배너 이펙트 | ✅ 완료 |
| #5 | 경기장 채팅 말풍선(좌석 근처 ~5s) + 우측 패널 유지 | ✅ 완료 |
| #6 | 턴 제한 클라 로컬 카운트다운 | ✅ 완료 |

**Done 기준**: 솔로 1판 풀 플레이로 6건 확인. 서버/프로토콜/스키마 무변경.
클라 build(tsc)+test 그린, `check.sh fast` 회귀 그린. #1 라운드 표는 클라
`ROUND_ENDED` 누적 → 게임 중 재접속 시 표 비움(누적 totals 는 복구) 한계 수용.

## Phase 16 — 준비-시작 + 메인 재구성 + 랭킹 + 화면 정리 (D-71, 9건)

| 항목 | 내용 | 상태 |
| --- | --- | --- |
| #1 | 상단 "현재 차례" 표시 제거 | ✅ |
| #2 | 대기실 전원 준비 시 자동 시작(봇 자동준비) — `room_ready.lua` 신규, `room_join.lua` 자동시작 폐기, `POST /api/rooms/{id}/ready`, `room:{id}:ready` SET | ✅ |
| #3 | 매치 종료 결과 후 "메인으로" 복귀 버튼 | ✅ |
| #4 | 봇 포함 매치도 win/lose 기록, ELO 만 제외 | ✅ |
| #5 | `GET /api/users/ranking` + 메인 랭킹 섹션 | ✅ |
| #6 | 로비 채팅을 메인페이지로 이동 | ✅ |
| #7 | 메인페이지 통합(소개+방생성+방목록+관전), 게임별 로비 페이지 제거 | ✅ |
| #8 | "내 손패" 문구 제거 (카드만) | ✅ |
| #9 | 액션 버튼을 경기장 내 남쪽 좌석 아래로 | ✅ |

**Done 기준**: 클라 build(tsc)+test 그린. 영향 서버 IT(ready 전환,
capacity 미시작, 봇매치 전적, 랭킹, fillWithBots→ready→start, 재접속/
resync/team-policy/STOMP/bot-sim) 그린. 시작 트리거를 capacity→전원 ready
로 이동했으므로 다수 IT 가 ready 단계 추가로 갱신됨.

## Phase 17 — 연속 페어 보정 + 액션 버튼 정리 (D-73, 3건)

| 항목 | 내용 | 상태 |
| --- | --- | --- |
| #1 | 연속 페어(CONSECUTIVE_PAIRS) 최소 길이 3페어→2페어(4장) 서버/클라 동기 | ✅ |
| #2 | "선택 해제" 버튼 제거 | ✅ |
| #3 | 티츄 선언 버튼은 가능할 때(14장+미선언)만 노출 | ✅ |

## Phase 18 — 재입장 버그 + 방 만들기 모달 + 메인 카페 UI (D-74, 3건)

| 항목 | 내용 | 상태 |
| --- | --- | --- |
| #1 | 메인 입장 `join`→`join-or-reconnect` 멱등화(ALREADY_IN_ROOM 재입장 버그 제거) + `room_leave.lua` 빈 방 destroy 시 `room:{id}:ready` 정리 + 회귀 IT | ✅ |
| #2 | 방 만들기 인라인 폼 → 버튼 + 모달(`Modal` 재사용) | ✅ |
| #3 | 메인 제목 "미르보드카페", 게임 카드 선택 버튼 제거, 요약+외부 위키 "자세히" 링크(위키 URL 클라 하드코딩) | ✅ |

**Done 기준**: `check.sh fast` 그린, `RoomJoinOrReconnectIntegrationTest`/
`RoomControllerIntegrationTest`(leave→재입장 케이스 포함) 그린, 클라
build(tsc)+test 그린. 스키마/STOMP/REST 계약 무변경(`room_finish.lua` 불변).

## Phase 19 — WS 끊김 빈방 정리 + 게임중 탈주 패널티 + 패스 UI 통합 (D-75, 3건)

| 항목 | 내용 | 상태 |
| --- | --- | --- |
| #1 | STOMP Subscribe/Disconnect 후킹(WsSessionRegistry) — WAITING 끊김 즉시 leave(*D-134 에서 플레이어는 준비 해제 + 120s 유예로 변경*), 빈 방·관전자0 방 소멸, `room_leave`/`room_delete.lua` spectators 정리 | ✅ |
| #2 | 패스 카드 선택 UI 를 `arena-actions`(액션 버튼 영역)로 통합 — 상태/제출 로직 불변 | ✅ |
| #3 | 게임중 탈주(명시 leave / 끊김 후 미복귀 30s) → desert_count+1·lose+1·ELO−, 상대팀 승리. `V4__desert_count.sql`, 합성 TichuMatchCompleted 재사용 | ✅ |

**Done 기준**: `check.sh fast` 그린, Desertion/Disconnect IT + 유닛 +
회귀 IT 그린, 클라 build(tsc)+test 그린. D-02 재확인(desert_count 게임
스탯). in-memory 세션 레지스트리 단일 인스턴스 전제.

## Phase 20 — shadcn/ui + Tailwind(Slate) + 라이트/다크 토글 (D-76, 클라 전체 단계적)

| 단계 | 내용 | 상태 |
| --- | --- | --- |
| 20a | 기반: Tailwind v3(preflight off)+shadcn(slate,cssvars)+theme.css 라이트/다크+themeStore 토글+ui 프리미티브 (어댑터화는 20f 로 연기) | ✅ |
| 20b | 메인 GameHubPage + CreateRoomModal shadcn 재디자인 | ✅ |
| 20c | LoginPage / RegisterPage | ✅ |
| 20d | RoomPage / 대기실 | ✅ |
| 20e | GameTable + 게임 모달 (기하 CSS 보존, 컨트롤/모달만 shadcn) | ✅ |
| 20f | 정리(레거시 컴포넌트 제거+RoomChat ui Button)+문서. styles.css 잔존 dead 규칙은 무해 — 후속 점진 정리 | ✅ |
| 20g (D-77) | styles.css dead 규칙 제거(1218→660줄). 페이지-레벨 미참조 규칙(hub-*/auth-page/modal/btn-*/badge-*/wish-rank/dragon-seat/phoenix-badge/ranking-table/target-score-* 등) 삭제, GameTable 기하/카드/오버레이 보존 | ✅ |

**Done 기준(각 단계)**: `npm run build`(tsc+vite)+`test`(vitest 66)+
`check.sh fast` 그린, 라이트/다크 토글·미전환 화면 무회귀, Phase 게이트
사용자 검토 후 다음 단계. 서버/스키마/프로토콜 무변경.

---

## 상용화(포트폴리오 쇼케이스) 로드맵 — 트랙 A/C/D/E/G

MVP(Phase 1~20) 완료 후, **포트폴리오/기술 쇼케이스**를 목표로 한 후속 작업.
타깃은 지인+소규모 KR 커뮤니티(다국어·실수익·법무 제외). 핵심 서사는 "분산 전환을
실제로 증명한 서버-권위적 실시간 게임 서버". 선택 트랙: A(티츄 완성도)·C(운영 하드닝)·
D(수평 확장성)·E(멀티게임)·G(문서·데모). 제외: B(리텐션·소셜)·F(법무).

각 마일스톤은 독립 출시 가능하며 동일 Phase Gate(설계변경 시 decisions.md D-NN 선행)를 따른다.

| M | 트랙 | 내용 | 상태 |
| --- | --- | --- | --- |
| M0 | C·G | 보안 기저: CORS 화이트리스트+보안헤더(D-83), 로그인 brute-force 잠금+인증 레이트리밋 Redis(D-84). CLAUDE.md 현행화, `.env.example` | ✅ |
| M1 | A | 티츄 제품 완성도: 카드 이미지(특수4종 SVG 선행)·온보딩 튜토리얼·모바일 반응형·프로필/비번변경(설계변경)·접근성 + 게임판 UX 폴리시(A6 헤더/오버레이/팀칩, A7 카드 가독성·좌석스택·버튼) | ✅ |
| M2 | C | 운영 하드닝 심화: 레이트리밋 완성(전역/STOMP)·Sentry+Grafana·어드민/모더레이션(역할 별도테이블)·백업런북·k6 | ✅ C1·C3·C4·C5 완료 |
| M3 | D | 수평 확장성: WsSessionRegistry/TurnTimeout/DesertionGrace → Redis presence/deadline, 2-인스턴스 IT·failover(**D-03 전제 번복**). M0 이연분 포함 | ✅ |
| M4 | G | 쇼케이스 마감: README 리뉴얼·데모 GIF·케이스 스터디·데모 계정·라이브 배포·CD | ✅ D-105: README·케이스 스터디·스크린샷·데모 계정 시더·CD 워크플로. **라이브 배포 2026-10-03**(https://mirboard.fly.dev) — 첫 재배포에서 5월의 Upstash Redis 소멸을 발견해 Fly 자체 Redis 로 교체(D-114), `FLY_API_TOKEN` 등록으로 main 푸시 = 자동 배포. GIF 는 정적 스크린샷으로 대체 |
| M5 | E | 멀티게임: 포트 졸업 → 디스패치 seam 포트화 → 스컬킹(2~8인) | ✅ S0~S6 완료(D-97~D-104): 포트·인원 가변·룰 명세·순수 엔진(305건)·탈주(유령 좌석)·인게임 배선(봇 풀매치 IT)·클라 게임판(Row-Flow, 실측 완료). 실행 단위 `docs/plans/multi-game-sessions.md`. **잔여 별건**: 스컬킹 매치 영속·ELO(D-02 게임별 rating 분리 선행), 끊김 유예 구간 정지(D-104 한계), 요트/할리갈리 |
| M6 | E·A | 스컬킹 완성도: ① 게임별 전적·레이팅(매치 영속·개인전 ELO·게임별 랭킹) ② 라운드 점수표 ③ 봇 휴리스틱 ④ 튜토리얼 | ✅ ① D-115 게임별 전적·레이팅 · ② D-120 라운드 결과(다음 라운드 예측 중 비차단)·점수표·종료 후 게임판 유지 · ③ D-119 봇 휴리스틱(공개 정보 뷰 + `TrickResolver` 승률) · ④ D-121 게임별 튜토리얼 레지스트리 + 스컬킹 13단계·퀴즈 (2026-10-03). 후속: ~~봇 상대 모델링(8인 대 최약수 대등)~~ ✅ D-230(8인 대 최약수 −3 → +248, 2~8인 대 기존 봇 +126~+213), ~~티츄 봇 방 종료 화면 유지~~ ✅ D-240 (2026-11-10) |
| M7 | E | 세 번째 게임 원카드: 표준 기본형 룰 + "원카드!/잡기!" 실시간 경쟁(무작위 위치 버튼, 봇 반응 시간) + 포트 엔진 타이머 확장 | ✅ 설계 승인(D-123, `docs/plans/onecard.md`) · **S0 완료**(D-124 순번 판정을 훅으로) · **S1 완료**(D-125 `docs/rules-onecard.md`) · **S2 완료**(D-127 순수 엔진, 테스트 134건) · **S3 완료**(D-128 포트 엔진 타이머 + 어댑터·휴리스틱 봇·기록 V12, 경쟁 창 IT, 서버 1219건). **S4 완료**(D-129 클라 게임판·경쟁 버튼·튜토리얼 + 비공개 이벤트 비순번, 클라 594건). **S5 완료**(D-130 공개 전 보강 — 진행 킥·훅 정리·경쟁 결과 로그·기록 격리·방 만들기 처음 선택 4명·30초 / D-131 **공개(AVAILABLE)** — resync 남은 턴 시간·원카드 턴 카운트다운·매치 기록 실패 격리 3게임·같은 방 킥 합치기·생략 기본 정렬, 서버 1327건·클라 660건). 배포·운영 스모크는 병합 뒤. 후속은 `docs/plans/onecard.md` §8·§9 남은 후속 |
| M8 | E | 오목(후보): 1:1·2:2 팀전(같은 색 번갈아), 렌주·삼삼만·자유 룰과 봇 3단계를 대기실 방 설정으로 + 방 설정이 엔진에 닿는 게임 중립 확장 3건(D-176) | ✅ 설계 채택(D-175, `docs/plans/omok.md`) · **S0 완료**(D-177~D-180, 룰 명세 `docs/rules-omok.md`) · **S1 완료**(순수 엔진, 테스트 93건 — 금수 국면 31·시뮬레이션 18,000판) · **S3a 완료**(D-176 확장 3건, 병합본 서버 1,640건 통과) · **S2 완료**(봇 3단계 — 보통 대 쉬움 0.925, 어려움 대 보통 0.700 → D-191 로 1.000, 어려움 p99 36.7ms) · **S3b 완료**(어댑터·라운드 시작·기록·상대 전적, 기본 `DISABLED`) · **S4 완료**(클라 게임판·두 단계 확정·대기실 설정 문구·튜토리얼, 390px 실측) · **공개**(D-190, 기본 AVAILABLE). 남은 것: 문서 수치 정리 |
| M9 | E | 요트(D-200 공개): 주사위 5개·12칸 공용 룰, 순차 1~4인(혼자 하기 허용) + 굴림·홀드 실시간 공개 + 포트 확장 1건 `GameContext.turnSeconds`(차례 전체 제한, D-183) | ✅ 설계 채택(D-181, `docs/plans/yacht.md`) · **S0 완료**(D-181~D-183) · **S1 완료**(룰 명세 `docs/rules-yacht.md`, D-182 보정) · **S2 완료**(순수 엔진 `domain.game.yacht`, 테스트 85건 — 점수 전수·1~4인 시뮬레이션 각 2,000판, 액션 상한 도달 0). · **S3 완료**(포트 확장 `GameContext.turnSeconds` + 어댑터·차례 전체 타이머·휴리스틱 봇(1인 평균 177점)·기록 테이블·상대 전적, 정의 기본 `DISABLED`(완성 전 카탈로그 비노출), Docker IT 4건). · **S4 완료**(클라 게임판 — 주사위 판·점수표·후보 점수·차례 카운트다운·튜토리얼, 클라 1,109건, 브라우저 실측). S3·S4 는 오목 S3a(D-176) 위로 다시 올렸다 — `GameContext` 는 `options` 뒤에 `turnSeconds`. · **S5 완료**(D-200 공개 — 기본 `AVAILABLE`, 운영은 원카드·요트, 공개 전 보강·e2e·문서 수치). ✅ |
| M10 | E | 구름항로: 독창 주사위·부동산 2~4인(라운드 상한·인수·자동 청산), 포트 확장 0건 | ✅ 설계·룰 채택(D-210, `docs/plans/property-board.md`·`docs/rules-cloudroute.md`) · **S1 완료**(D-211 순수 엔진, 74건 — 인원별 2,000판·돈 장부·이벤트 거울) · **S2 완료**(D-212 어댑터·봇·기록, 서버 1,712건) · **S3 완료**(D-213 클라 게임판, 클라 1,132건, 375px 브라우저 실측) · **S4 공개**(D-214 `AVAILABLE`, 라운드 상한·규칙 유지). 배포·운영 스모크는 병합 뒤 |
| M11 | E | 씨앗포(턴제 포격, D-220): 하늘 정원 화분 포대, 2~4인 개인전, 서버 정수 물리(한 발에 한 번)·클라 대본 재생, 포트 변경 0 | ✅ 기획 `docs/plans/artillery.md` · **S0**(룰 정본 `docs/rules-artillery.md`, D-220) · **S1**(순수 엔진·Q16 물리·대칭 맵, 2~6인 시뮬레이션 1,000판, D-221) · **S2**(어댑터·봇 보통·기록 V16, D-222) · **S3**(Canvas 게임판·터치 조작·튜토리얼 + 공개, D-223). 후속: 유닛 3종·아이템·팀전·실시간 이동(기획 §9 S4~S6) |
| M12 | E | 담바둑(독창 2~3인 돌 옮기기·담 세우기, D-274): 7×7 판·곧은돌/꺾은돌·담 넘기(3인), 서버가 갈 수 있는 칸·집·점수 계산, 포트 변경 0 | ✅ 계획 `docs/plans/wall-magic-games.md` · **S0**(룰 정본, D-274·D-275) · **S1**(순수 엔진·2·3인 각 2,000판, D-276) · **S2**(어댑터·봇 3단계·기록 V21, D-277·D-278·D-280) · **S3**(클라 판·클래식 테마·e2e, D-279) · **S4 공개 준비**(D-281 `AVAILABLE` 커밋 — 배포는 사용자 허락 뒤) |
| M13 | E | 낱말 온도(유사도 온도를 보며 하는 낱말 맞히기, D-310): 3~6인·봇, 미리 만든 유사도 표 + 표 밖만 Claude 실시간 채점(방 잠금 밖·엔진 타이머 반영, D-312), 포트 변경 0 목표 | ✅ 설계 `docs/plans/wordtemp.md` · 검토 `docs/plans/word-temperature-review.md` · **S0**(룰 정본 `docs/rules-wordtemp.md`, D-310~D-312) · **S1b 순수 엔진·봇 정책·시뮬레이션**(D-315 — 사용자 검토 대기, 통계 `server/build/wordtemp-sim-stats.txt`) · **S1a 데이터**(은행 327·표 v1 97,867쌍, D-313 — 사용자 검수 대기) · **S2 서버 연결**(D-316 어댑터·정의·시작·표 싣기 힙 1.1MB / D-317 실시간 채점기 — Anthropic Java SDK·V25 캐시·끄기 스위치·하루 상한·기준문 `score-v2` / D-318 기록 V25 — 포트 변경 0·인프라 게임 이름 0, 사용자 검토 대기) · **S3 클라**(D-319 — 게임판 "겨울 창가의 유리 온도계"·튜토리얼 6단계·연출·효과음 `temp.*`, 추리자 화면 비밀 테스트·조합 중 Enter 테스트, e2e 봇 판 완주·375×812 스크린샷 `client/e2e/wordtemp-shots/`, 사용자 검토 대기) · **룰 v2**(D-320 — 5차·기준 70/75/80/85/90·힌트 즉시 공개) · **사용자 의견**(D-323 — 버튼은 낼 수 있을 때만·"명사" 문구 없앰·"온도가 이상해요" V26) · **S4 공개**(D-330 — 코드 기본값 `AVAILABLE`·카탈로그 순서·문서 수치, 되돌리기 `MIRBOARD_WORD_TEMP_STATUS=COMING_SOON` — 병합·배포는 관제) |
| M14 | E | 윷마당(전통 윷놀이 + 원작 대보름 카드 16장, D-344): 2~4인·2:2(편이 말 한 벌)·봇, 포트 변경 0 | ✅ 설계 `docs/plans/yutmadang.md` · **S0**(룰 정본 `docs/rules-yutmadang.md`, D-344~D-346) · **S1 순수 엔진·시뮬레이션**(D-347 — 판 p50 5.6~8.8분, 카드 한 장의 힘 ±4%p) · **S2 서버 연결**(D-348·D-349 — 어댑터·기록 V27·봇) · **S3 클라**(D-350 — 대보름 마당 테마·효과음, `TURN_OPTIONS`·`CARD_OPTIONS`) · **S4 공개 준비**(D-351 — 코드 기본값 `AVAILABLE`, 되돌리기 `MIRBOARD_YUTMADANG_STATUS=COMING_SOON` — 병합·배포는 관제) |

**M0 상세(완료)**: D-83(`SecurityConfig`/`WebSocketConfig` origin 화이트리스트+헤더),
D-84(`LoginAttemptService`·`AuthRateLimiter`·`rate_limit_fixed_window.lua`, 전부 Redis 휘발 —
users 스키마 비침범). M0 범위에서 빠진 TurnTimeoutScheduler in-memory 누수 수정은 M3(스케줄러
분산 재작성)로 이연. 검증: `SecurityHeadersAndCorsIntegrationTest`·`LoginAttemptServiceIT`·
`AuthAbuseIntegrationTest` + 전체 서버 스위트·클라(tsc/build/vitest) 그린.

**M1 상세(완료)**: A1 카드 이미지(`CardChip` img+onError 글리프 폴백, 특수 4종 SVG 신규),
A2 온보딩 튜토리얼(`TutorialModal`/`PairPractice`/`useTutorialGate`), A3 모바일(손패 겹침
`computeHandOverlap` 단위테스트 + 터치타겟 + `mobile-responsive-checklist.md`), A4 비밀번호
변경/프로필(D-85, `PUT /api/me/password` + `/profile`), A5 접근성(색약 모드 토글·키보드 손패
재배열·DialogDescription). 클라 vitest 120·서버 IT 그린.

**M1 후속 게임판 UX 폴리시(A6/A7, 클라 전용·스키마/프로토콜 무변경)**: 실제 플레이
스크린샷 검토에서 드러난 게임판 UX 결함을 다듬음.
- **A6 (UX-1~4)**: 헤더 reflow 고정·점수 중복 제거·내부 용어(STOMP/내 시트) 제거 +
  연결 점 표시, 채팅 좁은폭 바텀시트 + 데스크톱 우하단 도크(좌석 비침범), 카드 패스
  슬롯 컴팩트 + 손패 픽업 강조, 좌석 역할 칩(나/파트너/상대)로 2:2 즉시 식별.
- **A7 (설계 워크플로 선택 메뉴 기반)**: 카드를 직관적 숫자+슈트 문양으로(트럼프 핍
  SVG 대체, 좌측 정렬이라 겹쳐도 가독 · 색약 글리프 강조), 좌석 손패 스택 중앙
  지향(좌·우 상대 ±90° 세로, 파트너 아래 부채), 내기/패스/취소 정밀 정제(좌석 비침범·
  내기 활성 시 골드링·터치 ≥48px).
- **A7 후속(방 만들기 모달)**: 목표점수/턴제한 옵션 선택 상태를 채움(primary)으로
  가시화(hover 유지), 판돈을 5단 금액 선택 → on/off 토글(`Switch` 신규, ON=기본 100칩)로 단순화.

검증: Playwright로 딜링/패스/플레이 × 좁은폭(600)/와이드(1366) + 방 만들기 모달 시각
검증, CardChip/SeatCardStack 단위테스트. 클라 vitest 123·tsc·`check:fast` 그린.
`mobile-responsive-checklist.md`에 A6/A7·모달 항목 추가.

**M2 진행(C4 완료)**: D-86 어드민/모더레이션 — 역할 별도 테이블 `admin_roles`(Flyway V8,
규칙#3), `/api/admin/**` 어드민 전용. 매치 강제종료(`adminAbortGame`), 유저 정지
(`suspend:user:{id}` Redis TTL → 로그인/CONNECT 403), 채팅 금칙어 마스킹
(`ChatModerationService`). 검증: `AdminControllerIT`·`AdminUserSuspensionIT`·`ChatModerationServiceTest`.
**M2 진행(C1 완료)**: D-90 전역/STOMP 레이트리밋 — 범용 `RateLimiter`(버킷 카탈로그 +
기존 Lua 재사용) 위에 HTTP 필터·STOMP 인터셉터 2 어댑터. 키는 인증되면 userId/아니면 IP,
라우팅 표 + 기본 버킷 fallback 으로 route-drift 차단. 최대 위험이던 게임 경로는 포함하되
관대한 한도(30/10s)로 두고 `BotMatchSimulationIT` + 라이브 실주행으로 무영향 확인.
`AuthRateLimiter` 흡수. 검증: `RateLimitRoutingTest`·`HttpRateLimitIntegrationTest`·
`StompRateLimitIntegrationTest`.

**M2 진행(C5 완료)**: D-92 백업 런북 + k6 — `scripts/backup.sh`(dump/restore/list/verify/
prune, 덤프 직후 자동 무결성 검증)와 `docs/runbooks/backup-restore.md`(절차보다 **복구 불가
범위**를 먼저 명시 — 진행 중 방/게임/칩은 Redis 휘발이라 소실이 정상, 단 유저 정지만 예외).
`scripts/k6/smoke.js` 는 REST 담당이고 인게임 부하는 기존 `bot-stress` 가 담당한다(STOMP 는
xk6 확장 빌드가 필요해 제외). 임계값은 실측 역산. 서버 자바 소스 무변경.
검증: dump→파괴→restore 왕복으로 전량 복원 확인.

**M2 진행(채팅 신고 완료)**: D-93 — 채팅이 인메모리 broadcast 라 서버에 원문이 없던 문제를,
broadcast 시 Redis 링버퍼(`chatlog:*`, 최근 100개·TTL 2h) 보관으로 풀었다. 신고는 `eventId`
만 지목하고 원문·작성자는 **서버가 확정**한다(클라 본문 제출은 무고 가능 — Server-Authoritative).
신고된 것만 `chat_reports`(V9)로 승격돼 상시 로그 영속화가 아니다. `POST /api/chat/reports` +
어드민 `GET /api/admin/chat-reports`. 처리 상태(resolve)는 범위 밖.

**M2 완료(C3, D-107)**: 관측성 마감. 핵심은 기능 추가가 아니라 **메트릭이 거짓말을 하고
있었다는 발견**이다 — `gameStarted` 에 `tag("gameType","TICHU")` 가 상수로 박혀 스컬킹
게임이 티츄로 집계됐다(C1 이 "`MirboardMetrics` 공유 파일이라 C3 로 위임"한 그 지점).
게임 활동 카운터 4종을 실제 차원으로 바꾸고 기동 시 전 게임 조합을 미리 등록한다.

실측이 설계를 두 번 바꿨다: (1) Sentry 공식 스타터는 Boot 4 비호환 — 붙여서 띄우면
Sentry 자신이 `!Incompatible Spring Boot Version detected!` 를 낸다. 컴파일·기동은
통과하므로 추측했으면 넘어갔을 것이고, `sentry-logback` 어펜더로 우회했다.
(2) `mirboard.room.created` 는 `mirboard_room_total` 로 노출된다 — OpenMetrics 가
`_created` 를 예약어로 쓴다. 스택을 실제로 띄워 대시보드 패널이 비는 것을 보고 발견해
`room.opened` 로 개명했다.

Sentry 는 DSN 없으면 Bean 자체가 없고(옵트인), Grafana 는 SaaS 대신
`docker compose --profile observability` 로컬 스택 + JSON 대시보드 7패널이다.

**M3 완료(D-96)**: 단일 인스턴스 전제 3곳(`WsSessionRegistry`·`TurnTimeoutScheduler`·
`DesertionGraceScheduler`)을 모두 Redis 로 이전. 프레즌스는 세션 카운터 HASH, 타이머는
ZSET + Lua 원자 pop + 전 인스턴스 폴링(**리더 선출 없음** — 리더 사망이 곧 전체 타이머
정지라서). 두 방어가 서로 다른 경합을 담당한다: 원자 pop 이 "두 인스턴스가 같은 타이머를
잡는 것"을, Redis generation 이 "pop 과 락 획득 사이 행동"을 막는다. M0 이연 누수는 TTL 로
원천 해소. 증명은 `TwoInstanceHandoffIT`(독립 컨텍스트 2개, **A 종료 후 B 인계** 포함).
트레이드오프로 폴링 지연이 생겨 기본 주기를 250ms 로 잡았다 — 상세는 D-96.

**M4 진행(D-105)**: README 615줄 → 198줄 재편(진입점화) + 밀려난 런북을 성격별로 분리
(`CONTRIBUTING.md`·`docs/deploy.md`·`docs/qa-scenarios.md`). `docs/case-study-multi-game.md`
신규 — 포트 추출부터 두 번째 게임까지를 `문제/후보/선택/배제 논거/대가` 로 쪼개고 절마다
`코드:/테스트:/결정:` 앵커를 달았다. 부록 재현 명령은 전량 실행해 본문 수치와 대조했다.
데모 계정은 마이그레이션이 아니라 `mirboard.demo.enabled` **기본 false** 시더(로컬·CI 무영향),
CD 는 `FLY_API_TOKEN` 미설정 시 잡이 스스로 건너뛴다. *(데모 시더는 D-117 게스트 체험으로 대체·삭제.)*

이 작업에서 **기존 문서의 사실 오류 4건을 실측으로 잡았다** — CLAUDE.md 의 "인프라 코드
수정 0"(실제로는 `DesertionService` +32/−7), 로드맵 M5 미반영, `HAND_DEALT_FULL` 죽은 참조,
Gradle 버전 표기 드리프트(8.10.2 → 실제 wrapper 9.4.1). 쇼케이스 문서가 검증 가능성을
파는 이상, 인용 수치는 전부 명령으로 재현되어야 한다.

**남은 M4**: 라이브 배포 1건. `flyctl auth token` → `gh secret set FLY_API_TOKEN` 은
계정 소유자만 할 수 있고 배포 자체가 되돌리기 어려운 외부 행위라, 워크플로만 준비하고
실행은 사용자에게 남긴다.

**작업 분리 계획**: 트랙 경계·직렬화 지점·세션/서브에이전트 운영 수칙은
`docs/plans/parallel-tracks.md`(T0·T1·T3·T4·T6 완료, T5 1차 완료).

**트랙 외 기술부채(완료, D-87)**: A6/A7 폴리시가 쌓이며 915줄까지 커졌던
`GameTable.tsx` 단일 컴포넌트를 **동작·시각 무변경**으로 분해했다(2026-07-29).
프레젠테이션 4개(`GameTableHeader`·`TableArena`·`MyHandPanel`·`MatchEndedPanel`) +
훅 3개(`useGameTableModel`·`useGameTableEffects`·`useGameActions`) + 순수 함수
1개(`gameTableSelection`)로 나누고 `GameTable` 은 조립 루트(278줄)만 남겼다.
추출 **전에** 특성화 테스트를 붙였고(`GameTable.test.tsx` 11건), 검증은 육안이 아니라
전후 커밋의 렌더 DOM 17시나리오 덤프 비교(`class` 공백 정규화 후 **바이트 일치**).
계획 대비 보정 2건(계획에 없던 `useGameTableModel` 추가 · "200줄 이하" 기준을 "조립
루트만 남을 것"으로 재정의)은 D-87 에 기록. 계획서는 `docs/plans/gametable-refactor.md`.
마일스톤 번호는 붙이지 않았다. **잔여**: 성능 최적화(memo/useCallback)는 별건으로 미착수.
직후 라이브 401px 실측에서 나온 게임판 결함 4건은 D-88 에서 보정.

**트랙 외 룰 결함(D-109)**: 로컬 실플레이(2026-08-04)에서 마작 소원(MAKE_WISH)이 실사용
불가로 드러났다. 소원 창이 "마작이 아직 트릭 top 인 동안"으로만 열려 있어 다음 플레이어가
카드를 내는 순간 닫혔고(봇 방 기준 700ms), 봇은 소원 후보를 아예 만들지 않아 봇이 마작을
리드하면 소원이 영구히 발생하지 않았다. 원 티츄 룰대로 **소원을 `PLAY_CARD` 에 동봉**하고
별도 `MAKE_WISH` 액션을 폐기해 경합을 모델에서 제거했다. 콤보 속 마작도 소원 가능해져
`rules-tichu.md` §8.1 갭이 함께 닫혔고, `GameEngine` 포트·infra 는 무변경이라 D-98 포트
추출의 회귀 검증도 된다. 설계는 `docs/plans/tichu-wish-with-playcard.md`,
실행 계획은 `docs/plans/archive/tichu-wish-with-playcard-tasks.md`.
병렬 브랜치에서 D-108 로 매겨져 main 의 D-108(라운드별 점수 내역)과 충돌했고, 7주 방치 끝에
2026-10-03 D-109 로 정정해 병합했다(병합 트리 서버 769 / 클라 271 통과).

**트랙 외 UX 결함(D-110, 2026-10-03)**: 공백 후 실사용 점검에서 스컬킹 게임 중 '나가기'가 확인
없이 즉시 탈주로 처리되는 것과 대기실 헤더의 enum 원문(`SKULL_KING · WAITING`) 노출을 고쳤다.
"방 만들기 기본 게임 = 티츄" 는 D-106 게임 중립 원칙상 기각.

**트랙 외 정리(D-111·D-112, 2026-10-03)**: 8월 세션들이 코드·테스트까지 쓰고 커밋하지 않은 채
worktree 에 남긴 수정 2건을 정리해 병합했다. D-111 은 프레즌스를 구독마다 세던 결함(끊긴 사용자의
탈주가 확정되지 않음), D-112 는 TTL 없이 영구 적립되던 방 seq 카운터다.

**트랙 외 CI 복구(D-113, 2026-10-03)**: GitHub CI 서버 잡이 첫 실행부터 21회 전부 실패하고 있었다.
IT 4개가 자체 컨테이너 없이 개발자 머신의 compose Postgres/Redis 에 붙어 로컬에서만 통과했고, 그중
`TwoInstanceHandoffIT` 는 매 테스트 개발 Redis 를 `flushDb` 했다. 밀폐화 + 테스트 기본 주소
`*.invalid` 가드로 재발을 막았다.

**트랙 G 후속 — 게스트 체험(D-117, 2026-10-03)**: 공유 데모 계정을 켜는 대신 방문자별 일회용 게스트
(`POST /api/auth/guest`, 로그인 화면 「게스트로 바로 체험하기」). 공유 계정은 두 방문자가 같은 좌석·
같은 손패 큐를 공유해 State Hiding 이 깨지기 때문이다. 이 과정에서 D-90 레이트리밋 결함 3개(인증
경로 Bearer 연쇄 우회·XFF 위조·인코딩/prefix 경로 우회)를 함께 보정했다. 배포 후 실측 대기.
후속: 대기실 '게스트 포함' 표시, 게스트→정회원 전환, 매치를 끝낸 게스트 행 장기 정리.

**M6 통합 리뷰(D-122, 2026-10-03)**: 다섯 항목(D-117~D-121)을 합친 뒤 항목 간 상호작용을 따로 리뷰해 결함
5건을 확인·수정했다. 핵심은 원래 있던 두 서버 결함이 D-120 의 종료 후 게임판 유지로 드러난 것이다 — 시작된
게임에서 나가면 좌석 목록이 당겨져 종료 화면이 오귀속되고 resync 가 남의 비공개 뷰를 줄 수 있던 경로(State
Hiding), 끝난 방에서도 타이머·봇이 계속 진행하던 경로. 좌석 불변·종료 방 정지·리매치 선언으로 막았다.
후속: `room_leave.lua` 원자화(대기실 나가기 ↔ 게임 시작 경합), 티츄 리매치 대기 방 leave.

**트랙 A 후속 — 티츄 봇 휴리스틱(D-118, 2026-10-03)**: 랜덤 봇을 공개 정보 기반 결정적
`HeuristicBotPolicy` 로 교체. 순수 엔진 시뮬레이션으로 랜덤 상대 100/100, 그리디 기준선 상대
듀플리케이트 200딜 143/186(단측 p<0.01), 선언 문턱은 보정 시드로 고른 뒤 보정 밖 검증 시드로 확인
(티츄 0.729·그랜드 0.778). 설계 중 **엔진 룰 갭 4건**(용 양도 대기·양도 시 소원 소멸·패스 후 재진입
불가·용으로 라운드 종료 시 무양도)을 찾아 `rules-tichu.md` 에 기록 — 수정은 별도 D(봇 재보정 동반).

**트랙 A·C — 티츄 매 플레이 resync 제거(D-126, 2026-10-04)**: 비공개 `HAND_DEALT` 가 방 순번을 써서 카드를
낼 때마다 4명 전원이 resync 하던 결함. 포트 `GameEvent.sequenced()`(원카드 §4.5b 를 앞당김)로 비공개 이벤트는
순번을 쓰지 않게 하고, 그 resync 에 숨어 기대던 소원 해제를 `WISH_CLEARED` 로 옮기고, resync 를 방 액션 락
안에서 읽게 했다. 클라는 S0(D-124)의 순수 리듀서 위에서 resync 가 우연히 고쳐 주던 화면 상태(라운드 종료 뷰·
종료 표시 유지·에러 문구)를 리듀서로 옮겼다. 봇 매치 모델 실측 클라 1명당 resync/플레이 1.263 → 0.036(남은 것은
라운드 경계뿐). 실제 브라우저 검증에서 **본인 큐가 한 번도 배달되지 않았다**는 것(브로커 prefix `/user/queue`)을
찾아 같이 고쳤다 — 손패는 resync 로만 맞고 에러 문구는 뜨지 않았다. 부수 효과로 정상 종료 때 뜨지 않던 티츄 종료
패널(리매치 버튼)이 뜬다. `docs/plans/tichu-resync-d126.md`.

**트랙 외 잠복 결함(D-116, 2026-10-03)**: `DomainEventBus`(6D-3)가 도메인 이벤트를 다른 인스턴스에서
다시 발행해, redis 게이트웨이 + 2대 이상이면 매치 기록·ELO·칩 정산과 라운드 딜링이 인스턴스마다
반복됐다. 리스너 부수효과는 공유 저장소에, 클라 프레임은 이미 `stomp:routes` 로 퍼지므로 fan-out 을
없애고 로컬 발행으로 바꿨다. `DomainEventSingleDeliveryIT` 가 2-인스턴스에서 1회 처리를 고정한다.

---

각 Phase 종료 시 변경사항 요약 + 다음 Phase 진입 동의를 사용자에게 요청.
