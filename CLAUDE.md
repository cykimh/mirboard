# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 프로젝트 현황

**Mirboard** — 웹 기반 턴제 보드게임 플랫폼. 공통 허브/로비 + **게임 11종**: 티츄(4인 2:2 팀전), 스컬킹(2~8인 개인전), 원카드(2~6인 개인전 + "원카드!/잡기!" 실시간 경쟁, D-123~D-131), 얏추(화면 이름 — 코드 이름은 `YACHT`·`yacht`·"요트" 그대로, D-207. 1~4인 개인전 — 주사위 5개·12칸, 순차 진행·혼자 하기, D-181~D-183·D-200 공개), 오목(2인 1:1·4인 2:2 팀전 — 렌주·삼삼만·자유 룰, 봇 3단계, D-175~D-180·D-190 공개), 구름항로(2~4인 주사위·부동산 독창 게임 — 포트 확장 0건, D-210~D-214 공개), 씨앗포(2~4인 턴제 포격 독창 게임 — 서버 Q16 정수 탄도·Canvas 재생, 2:2 팀전·포트리스식 딜레이 차례, D-220~D-223 공개, D-224~D-226. S6 실시간 이동·조준 공유 — 걷기 확정 `MOVE`·차례 전체 마감·조준 미리보기, 포트 선택 확장 ⑧ `preview` 1건 D-228·D-229·D-250, 클라 D-251), 담바둑(2~3인 돌 옮기기·담 세우기 독창 게임 — 7×7 판, 옮김+담 한 액션, 갈 수 있는 칸·집·점수는 서버 계산, 포트 확장 0건, D-274~D-280, D-281 공개 준비 — `MIRBOARD_DAMBADUK_STATUS`), 별자리 수판(1~4인 마방진 동시 풀기 — 같은 퍼즐 레이스, 퍼즐은 오프라인 자원 + 대칭 16가지, 판 전체 `SYNC`(로컬 우선·0.4초 모아 보내기)·정답·남의 판 은닉, 준비·마감·결과 보기·봇 페이스는 엔진 타이머, 포트 변경 0 — 게임 중립 맵 옵션 `DIFFICULTY`·카탈로그 `turnLimitLabel`(대기실 "퍼즐 제한"·0 = "자동"), D-282~D-287 공개), 낱말 온도(3~6인 낱말 연상 추리 — 출제자가 힌트를 내면 서버가 정답과의 온도(유사도)를 매겨 모두에게 공개, 기준 온도를 넘기면 추리, 미리 만든 유사도 표 + 표 밖 힌트만 실시간 AI 채점(방 잠금 밖·엔진 타이머로 반영), 포트 변경 0, D-310~D-330 공개 — `MIRBOARD_WORD_TEMP_STATUS`), 윷마당(2~4인·2:2 — 전통 윷놀이 + 원작 대보름 카드 16장, 손 카드만 비공개, 한 차례 여러 액션이라 차례 전체 마감·시작 카드 고르기는 엔진 타이머, 갈 곳·쓸 카드는 서버가 매 전이 `TURN_OPTIONS`·`CARD_OPTIONS` 로, 흔들기 미리보기 ⑧, 포트 변경 0, D-344~D-351 공개 — `MIRBOARD_YUTMADANG_STATUS`).

현재는 **동작하는 MVP** 상태이며 상용화 트랙(A/C/D/E/G) 진행 중이다(설계 Phase 1 ~ 클라 통합·UI 리디자인 Phase 20 완료, 이후 M0~M7 전부 완료, 결정 이력 D-172까지). 로비/방 → 세 게임 풀게임 → 점수·ELO 영속(게임별, D-115) → 봇과 연습(D-136) → 재접속/탈주 → 라이트/다크 UI 까지 end-to-end로 연결되어 있다. 멀티게임(트랙 E)은 **완료** — 포트 추출(D-98) 후 스컬킹을 룰 명세(D-100)·순수 엔진(D-101)·탈주(D-104)·인게임 배선(D-102)·클라 게임판(D-103)까지 붙였다. 스컬킹 매치 영속·ELO 는 게임별 전적 테이블(`user_game_stats`, D-115)로 해소. 세 번째 게임 원카드는 `GameEngine` 포트 확장 1건(엔진 타이머 `timer`/`onTimer`, D-128)과 D-126 의 `sequenced()` 재정의만으로 붙었고(카탈로그 정의 `GameDefinition` 의 방 만들기 처음 선택 기본값 2개 `defaultPlayers()`·`defaultTurnSeconds()` 는 별도 — D-130, 기본 구현이 기존 동작. 인프라 grep `onecard` 0건) D-131 에서 공개됐다(`MIRBOARD_ONECARD_STATUS` 로 되돌림 — `docs/deploy.md`).

- **서버** `server/` (Spring Boot 4 / Java 25, Gradle): 도메인 `domain.lobby`·`domain.game.{core,tichu,skullking,onecard,yacht,omok,cloudroute,artillery,scoring}`, 인프라 `infra.{rest,ws,bot,messaging,metrics,config,web}`.
- **클라이언트** `client/` (Vite + React 18 + TS, Zustand, @stomp/stompjs, Tailwind+shadcn).
- **계약 문서(정본)**: `docs/api.md`(REST), `docs/stomp-protocol.md`(STOMP), `docs/redis-keys.md`(Redis), `docs/rules-tichu.md`(룰), `docs/game-port.md`(`GameEngine` 포트), `server/src/main/resources/db/migration/V*.sql`(Flyway V1~).
- **현황 단일 진실원**: `docs/implementation-status.md`(기능별 ✅ 표). 이력 `docs/decisions.md`, 로드맵 `docs/plans/mvp-roadmap.md`.
- **쇼케이스 문서(D-105)**: `README.md`(진입점), `docs/case-study-multi-game.md`(포트 서사).
  둘 다 **수치를 인용하고 재현 명령을 싣는다** — 코드가 바뀌어 수치가 흔들리면 두 문서를
  같이 고칠 것(케이스 스터디 §부록 명령을 돌려 대조). 실무 절차는 `CONTRIBUTING.md`(환경·
  테스트)·`docs/deploy.md`(배포)·`docs/qa-scenarios.md`(수동 검증).

상용화(포트폴리오 쇼케이스) 후속은 트랙 A(티츄 완성도)·C(운영 하드닝)·D(수평 확장성)·E(멀티게임)·G(문서·데모)의 마일스톤으로 진행 중 — `docs/plans/mvp-roadmap.md` 참조.

## Phase Gate 작업 규칙

**각 작업 단위(마일스톤) 완료 시 반드시 사용자 검토/승인을 받은 후 다음 단계로 진입한다.** 단계를 임의로 건너뛰지 말 것. 설계 변경을 동반하면 아래 "작업 체크리스트"의 docs-선행 절차(decisions.md D-NN 먼저)를 따른다.

초기 4-Phase(1 설계 → 2 로비 → 3 룰엔진 → 4 WS/클라)는 **전부 완료**, 이후 Phase 5~20(영속·배포·재접속·UI 등)까지 진행됐다(이력 `docs/decisions.md`, 현황 `docs/implementation-status.md`). 현재 후속은 상용화 트랙(A/C/D/E/G) 마일스톤으로 진행되며 동일한 Phase Gate 규칙을 적용한다. 상세는 `docs/plans/mvp-roadmap.md`.

## 절대 원칙 (위반 시 설계 무효)

### Server-Authoritative
- 셔플, 분배, 족보 판별, 점수 계산, 차례 결정은 **전부 서버**가 한다.
- 클라이언트가 보내는 `seq`, `capacity`, `cards` 등은 **검증 대상**이지 신뢰 대상이 아니다.
- 클라가 보낸 envelope의 `seq` 는 무시하고 서버는 `room:{id}:seq` INCR 결과를 단조 증가 카운터로 사용.

### State Hiding (상태 은닉)
- 본인 손패는 **`/user/queue/room/{roomId}` 큐로만** 전송. 절대 `/topic/room/{roomId}` 로 새지 않도록 한다.
- 직렬화 타입 자체를 분리한다: `TableView` (공개) vs `PrivateHand` (본인만). 같은 객체를 두 경로로 쓰지 말 것.
- 공개 상태에는 각자의 손패 **장수(int)만** 노출. 카드 목록 금지.
- 브로커 prefix 는 `/topic`·`/queue`(D-126). 클라는 `/user/queue/...` 로 구독하고 Spring 이 본인 세션 목적지
  `/queue/...-user{세션}` 으로 바꾼다 — `/queue/...` **직접 구독은 인터셉터가 거절**(남의 손패 엿보기 방지).
  예전 `/user/queue` prefix 에서는 본인 큐가 한 번도 배달되지 않았는데 매 플레이 resync 가 가렸다.

### 개인정보 최소화 (Schema-Level)
- `users` 테이블에 **추가 절대 금지** 컬럼: `email`, `phone`, `real_name`, `birth_date`, `address`, 기타 식별/연락 정보.
- 현재 허용 컬럼: `id`, `username`, `password_hash`, `win_count`, `lose_count`, `rating`(V2, D-02), `is_bot`(V3), `desert_count`(V4), `created_at`. `rating`/`is_bot`/`desert_count` 는 게임 성적·행동 집계용 derived 값이라 화이트리스트 추가 허용(`tier` 는 컬럼 아님 — rating 구간에서 계산). **게임 재화(칩)는 계정에 두지 않는다** — `chip_balance` 컬럼은 D-81 에서 추가했다가 V7 에서 DROP, 방 단위 테이블 칩(D-82)도 판돈과 함께 D-386 에서 걷었다. **D-115**: 승패·레이팅·탈주는 게임별 별도 테이블 `user_game_stats`(V11, PK `user_id+game_type` — D-305 의 통합 레이팅도 이 표의 `'*'` 행)로 옮겼다 — `users` 의 `win_count`/`lose_count`/`rating`/`desert_count` 는 이관 후 **읽지도 쓰지도 않으며** 운영 확인 뒤 별도 마이그레이션으로 DROP 예정(다시 쓰는 코드를 만들지 말 것).
- 로그인/회원가입 엔드포인트도 헤더/쿠키 식별자를 기록하지 않는다 (IP는 인프라 레벨만).
- 선택적 코스메틱 아바타는 `users` 가 아니라 **별도 테이블 `user_avatars`**(V5, BYTEA 128px PNG)에 저장(D-80). `users` 화이트리스트는 불변. 조회는 공개 `GET /avatars/{userId}`, 업로드/삭제는 `POST`/`DELETE /api/me/avatar`(본인).
- **가입 이름은 별명(D-149)** — `UsernamePolicy` 한글·영문·숫자 2~10자, NFC 로 저장·조회(컬럼·API 필드는 `username` 그대로). 회원 초기화는 운영자가 `docs/deploy.md` "회원 초기화"로(배포로 자동 실행 금지).
- **게스트 계정(D-117)은 컬럼이 아니라 규약으로 식별한다** — username `guest-` 접두(하이픈은 `UsernamePolicy` 밖 문자라 가입으로 위조 불가) + 로그인 불가 sentinel 해시 `__guest_no_login__` + `is_bot=false`. 판정은 `domain.lobby.auth.GuestPolicy` 한 곳. 게스트는 비번 변경·아바타 403, 랭킹 제외, **게스트가 낀 매치도 ELO 를 적용한다**(D-299 덧붙임 — 예전 D-117 은 전원 미적용. 가입한 사람은 사람끼리 판과 똑같이 움직이고, **게스트 본인의 레이팅은 저장하지 않는다** — 전적 행은 승패만, rating 은 늘 1000 이고 계산에도 1000: `UserGameStatsService.record(…, eloFactor)` 가 게스트면 rating 을 쓰지 않는다), **봇이 낀 매치는 ELO 를 1/4 만**(D-299 — `RatedMatchPolicy.eloFactor` 한 곳: 봇 `EloCalculator.BOT_MATCH_FACTOR` 0.25·그 밖 1, 봇+게스트는 봇 판 규칙. 봇은 1000 으로 계산만 하고 저장하지 않는다. 기록기는 이 값을 `applyMatch`·`applyFreeForAll` 에 넘길 것 — 조건을 기록기에 따로 쓰지 말 것). 깎일 때는 절반(D-297 `LOSS_FACTOR`), D-300 일괄 +40 은 V23 한 번(백업 `user_game_stats_backup_d300`). **참가 점수(D-301)** — 레이팅이 적용되는 판을 끝까지 마치면 결과와 상관없이 사람끼리 +6·봇 판 +2(탈주·게스트 본인 0, 무승부도 받음): 판정 `EloCalculator.participationBonus`, 더하는 곳은 `UserGameStatsService.record(…, eloFactor)`·`recordDraw(…, eloFactor)` 한 곳 — 기록기는 배율을 넘기기만 한다(배율 없는 `record`·`recordDraw` 는 없다 — 미적용 판은 `RatedMatchPolicy.UNRATED`, D-360). 레이트리밋: `/api/auth/**` 는 Bearer 와 무관하게 항상 IP 키, IP 는 `mirboard.ratelimit.client-ip-header`(운영 `Fly-Client-IP`), 버킷 판정은 원본 URI 가 아니라 디코딩·contextPath 제외 경로.

### 도메인 경계 (Modular Monolith)
- `domain.lobby` → `domain.game.tichu` 직접 의존 **금지**.
- **경계는 테스트가 지킨다 (D-360)**: `ArchitectureBoundaryTest` ① 게임 패키지는 그 게임 밖에서 참조 0 ② 게임끼리 0 ③ `domain.game`→`infra` 0 ④ 게임 이름(패키지명·`ID`·한글 이름)을 게임 패키지 밖 코드에 안 씀 — 예외는 테스트 안. 정의는 `GameRegistry` 기동 검사를 통과하고, H2H·최고 점수 소스 `gameType()` 은 `ID` 상수, yml 게임 키는 `mirboard.<패키지>:` 아래(`GameConfigKeysTest`).
- 게임 디스패치는 반드시 `domain.game.core.GameRegistry` 를 거친다 (`GameDefinition` Bean 자동 수집).
- `domain.game.tichu` 는 `domain.game.core` 인터페이스만 의존.
- `infra/ws/*`, `infra/rest/*` 컨트롤러는 도메인 서비스를 호출만 한다. **룰 로직 금지**.
- **인게임은 `GameEngine` 포트만 본다 (D-98)**: 인프라는 `GameEngineProvider.forRoom(room)` →
  `GameRegistry.find(gameType).newEngine(ctx)` 한 경로로 엔진을 얻고 게임 이름을 쓰지 않는다(D-364 — 공개 상태는 새 방·시작만
  막는다, `DISABLED` 게임도 진행 중인 판은 끝까지).
  포트 계약 정본은 `docs/game-port.md`. 게임별 구현은 **2계층** — 순수 룰 엔진(`TichuEngine`,
  저장소 없음)을 포트 어댑터(`TichuGameEngine`)가 감싼다. 룰 단위 테스트가 Redis 를 끌고
  오지 않게 하려는 분리이므로 새 게임도 이 형태를 따를 것.
  예외는 없다 — 티츄를 직접 참조하던 칩 정산 `RoomChipService` 는 판돈과 함께 걷었다(D-386).
- **도메인 이벤트는 로컬 발행만 (D-116)**: `ApplicationEventPublisher` 로 발행하고 다른
  인스턴스로 재발행하지 않는다. 리스너 부수효과(매치 기록·ELO·라운드 딜링)는 공유
  저장소에 쓰이고 클라 프레임은 `StompPublisher` 가 이미 모든 인스턴스로 fan-out 하므로,
  다른 인스턴스에서 또 돌면 중복 기록이 된다(구 `DomainEventBus` 의 결함).
- **실시간 미리보기는 포트 ⑧ `preview` (D-229)**: 상태를 바꾸지 않는 표시(씨앗포 포신 각도·탄, 얏추 컵 흔들기 D-268)는 `/app/room/{id}/preview` →
  게임 중립 `infra.ws.GamePreviewController`(락·저장·턴 시계 없음, 버킷 `game-preview`) → 엔진 `preview`(기본 empty). 돌려주는 이벤트는
  **공개·순번 없음**이어야 한다(어기면 WARN 후 버림), 받을 수 없는 프레임은 ERROR 없이 버린다. 상태를 바꾸는 것은 미리보기가 아니라 액션이다
  (씨앗포 걷기 `MOVE` — 한 차례가 여러 액션이 되면 차례 전체 마감은 D-183 처럼 엔진 타이머로).
- **방 옵션도 게임이 선언한다 (D-106)**: `GameDefinition.supportedRoomOptions()` →
  `Set<RoomOption>`(`TARGET_SCORE`·`TEAMS`·원카드 버튼·맵 옵션 — 판돈 `BETTING` 은 D-386 에서 걷었다). **기본은 빈 집합(옵트인)**이라 새 게임은
  아무것도 안 써야 맞다 — 안 쓰는 설정이 방 만들기·대기실에 뜨지 않는다. 티츄는 `TARGET_SCORE`·`TEAMS`.
  서버도 같은 집합으로 검증한다(미지원 옵션에 기본값 아닌 값 → `UNSUPPORTED_ROOM_OPTION`).
  모든 게임에 통하는 설정(인원·턴 제한·봇 채우기·**좌석 순서 정책**)은 여기 넣지 말 것 —
  `TEAMS` 는 예외적으로 게이트가 아니라 **라벨 결정자**다(팀전 "팀 배정" / 개인전
  "좌석 순서"). `teamPolicy` 는 게임을 가리지 않으며 서버도 거절하지 않는다.
- 새 게임 추가: 게임 폴더 밖에서 고치는 곳(서버·클라·운영·문서)과 빠뜨리면 무엇이 잡는지는 [`docs/new-game-checklist.md`](docs/new-game-checklist.md) 가 정본(D-360). 서버 REST/WS 컨트롤러·스케줄러·로비·`domain.game.core` 는 고칠 곳 0(D-102 스컬킹이 실증 — 인프라 게임 이름 분기 0, 이제 규칙 ④가 검사).
- **클라 인게임도 게임 중립 (D-103)**: `useStompRoom` 은 게임 스토어를 import 하지 않고
  `RoomEventSink` 를 주입받는다(게임별 sink 파일이 스토어에 꽂는다). sink 는 **모듈 상수**여야
  하고 각 메서드는 **호출 시점에 `getState()`** 를 읽어야 한다(훅이 sink 를 ref 로 잡아
  effect deps 에서 빼기 때문). 게임판 분기는 `RoomPage` 의 IN_GAME 한 곳뿐이고(게임판은 `pages/gameTables` 의 지연 로딩으로만 — D-141, 정적 import 금지, export 는 오류 경계를 씌우는 `boardLazy` 로만 — D-360. 열 게임 모두 이
  세션에서 본 IN_GAME→FINISHED 직후에도 게임판을 유지하고 `roomFinished` 를 넘긴다, D-120·D-129·D-240 티츄), 각
  게임판이 자기 소켓·sink 를 소유해 다른 게임의 코드 경로는 실행되지 않는다. 공개 이벤트의 순번
  판정(중복·구멍)은 훅만 한다(D-124) — 게임 스토어는 `lastSeq` 없는 순수 리듀서다. D-360 — 공용 코드는 게임 폴더(`*RoomSink.ts` 가 있는 `features/*`)를 import 하지 않는다(`sharedBoundary.test`, 예외 gameTables·gameTutorials), 게임판·튜토리얼·아이콘 등록은 `registryCompleteness.test` 가 서버와 대조.
  멈춘 차례 복구는 공용 훅 `components/game/turnClock.useStaleTurnRecovery`(`isStillSame` 은 `getState()`, 마감·남은 초도 이 파일 — 복사 금지, 오목·얏추·담바둑은 2단계).
- **좌석은 시계 방향 테이블 (D-132)**: 진행 +1 이 내 **왼쪽**이다. 가변 좌석 게임판(원카드·스컬킹)은
  `components/seatOrder.tableLayout` 으로 왼쪽 옆줄 → 윗줄 → 오른쪽 옆줄에 앉히고(관전자는 좌석 0 이 아래), 티츄 본인 시점 매핑은
  `features/tichu/seatView.viewPosOf` 한 곳뿐이다(+1 → `seat-e` 왼쪽 — 좌석·비행·말풍선·이모지가 같이 쓴다).
- **튜토리얼도 게임이 선언한다 (D-121)**: 각 게임이 `features/{game}/tutorial` 에
  `GameTutorial{steps, description, seenKey, bodyClassName?}` 을 두고, 게임 id 매핑은
  `features/tutorial/gameTutorials.ts` 한 곳뿐이다 — 값은 게임 id → 동적 import 로더(`GAME_TUTORIAL_LOADERS`, D-363 — 정적 import 면
  첫 화면에 게임 코드가 섞인다). 허브·대기실은 동기 `hasTutorial` 과 `LazyTutorialDialog`(열 때 받음, 대기실은 입장 때 `preloadTutorial`)만 본다
  (게임 튜토리얼 폴더 직접 import 금지 — `gameTutorials.test` 가 원문 검사). D-154 — 자동 노출은 없다
  (대기실 "게임 방법"·게임판 '규칙' 버튼으로만 연다). 다이얼로그는 body 포털이라 게임판 스코프
  밖이므로 게임 토큰은 `bodyClassName` 으로 푼다(스컬킹 `.sk-tokens`, 원카드 `.oc-tokens`).
- **시작된 게임의 좌석은 불변 (D-122)**: 좌석 인덱스가 STOMP 좌석 판정·비공개 이벤트 라우팅·resync 의
  기준이라, 진행 중 매치에서 탈주로 처리되지 않은 leave 는 no-op, FINISHED 방 leave 는 좌석 목록을
  건드리지 않는다. 매치를 액션 경로 밖에서 끝내는 쪽(탈주 MATCH_ENDED·강제 종료)은 방 액션 락 안에서
  FINISHED 전이 + 턴 데드라인 취소(`infra.ws.GameAbortService`). **D-153** — 사람만의 방이 정상 종료하면 FINISHED 대신
  `RoomService.returnToWaiting`(`room_return_waiting.lua`)으로 대기실 복귀(정원 = 게임 최대, 관전자 자동 착석, 끊긴 플레이어는 D-134 유예).
  리매치('한 판 더'·`supportsRematch`)는 없앴다. 봇과 연습·탈주·강제 종료는 FINISHED.
- **봇 정책은 게임이 소유한다 (D-118·D-119)**: 어댑터가 포트 `botAction` 을 override 해 공개 정보만
  담은 뷰를 받는 결정적 정책에 위임한다(티츄 `HeuristicBotPolicy`, 스컬킹 `SkullKingBotPolicy`).
  정책이 예외·비합법 수를 내면 ERROR 로그 후 `timeoutAction` 으로 폴백 — `timeoutAction`·탈주 유령
  자동조종(최약수)은 봇 정책과 섞지 않는다. 그래도 봇 수가 던지거나 거절되면 `BotScheduler` 가 포트 `botFallbackAction`(기본
  `timeoutAction` — 시간 초과 수를 세는 게임은 보통 수로 override)을 한 번 두고, 그것도 실패하면 ERROR 후 루프를 끝낸다(D-365).
- 정적·이미지 서빙 엔드포인트는 `/api/**` **밖**에 둔다 — `<img>`/브라우저 직접 요청은 Bearer 토큰(localStorage JWT)을 못 싣고, SecurityConfig 가 비-`/api` 를 default-permit. 민감 API 는 여전히 `/api/**` 하위(예: 아바타 조회 `/avatars/{userId}` 공개, 업로드 `/api/me/avatar` 인증).

## 기술 스택 결정사항

| 영역        | 결정                                                                                         |
|-----------|--------------------------------------------------------------------------------------------|
| JDK       | **Java 25 (LTS)** — Virtual Threads 기본 활성화 (`spring.threads.virtual.enabled=true`)         |
| Backend   | **Spring Boot 4.0.1** (Jakarta EE 11 / Spring Framework 7). `javax.*` 금지, `jakarta.*` 만 사용 |
| Build     | Gradle 9.4.1 (wrapper), Kotlin DSL                                                                   |
| Auth      | JWT HS256 12h, BCrypt. 시크릿은 `MIRBOARD_JWT_SECRET` 환경변수                                     |
| Migration | **Flyway** — JPA `ddl-auto` 사용 금지. 새 번호 = main 최대+1(운영 out-of-order 끔 — `check-migrations.sh` 가 막는다, D-360) |
| Frontend  | Vite + React 18 + TypeScript, `@stomp/stompjs` + SockJS, `@dnd-kit`, Zustand. **Phase 20(D-76)**: Tailwind v3(`preflight:false`)+shadcn/ui(slate, CSS vars), 라이트/다크 토글(`themeStore`, `<html>.dark`, 기본 light — D-146). shadcn 화면은 `.app-shell` 로 감싼다(스코프 base). 게임판 기하는 `styles/parts/*` 유지(D-94 분할). **게임별 게임판 CSS 는 신규 part + 접두 네임스페이스**(스컬킹 `.sk-` D-103, 원카드 `.oc-` D-129, 요트 `.yt-` 20·오목 `.om-` 21·구름항로 `.cr-` 22·씨앗포 `.ar-` 23·담바둑 `.db-` 26·윷마당 `.ym-` 31 번 part — 번호는 불러오는 순서, 겹치지 않게) — 공용 클래스 재정의 금지, `17-responsive.css` 는 계속 마지막. 게임판은 `.app-shell` 밖이라 tailwind border-box 리셋이 안 닿으니 스코프에서 명시할 것. 전역 `button` hover 는 명시도 (0,0,1)이라 클래스 하나면 이긴다 — 게임별 재선언 불필요(D-360) |
| Data      | PostgreSQL 16 (영속, Phase 7-1 부터 D-39), Redis 7 (실시간 세션/방 상태)                                        |
| Test      | JUnit 5 + Mockito + Testcontainers / Vitest + RTL                                          |

### Java 25 / Spring Boot 4.0 활용 패턴
- `HandType`, `GameAction`, `GameEvent` 는 **sealed interface** 로 정의 → `switch` 표현식 패턴 매칭으로 누락 케이스를 컴파일러가 강제 검출.
- 상태 객체 (`TichuState`, `TrickState`, `Card`) 는 **record** + `with*` 메서드로 불변 전이.
- WebSocket/STOMP 핸들러는 가상 스레드 위에서 실행되어 동시 게임 수 증가 시에도 스레드 풀 고갈 없음.
- JPA `byte[]` 컬럼은 PostgreSQL 에서 `@JdbcTypeCode(SqlTypes.VARBINARY)` 명시(미지정 시 oid/Large Object 매핑 → `ddl-auto: validate` 기동 실패).
- JSON 으로 영속되는 record(예: `TichuMatchState`)에 필드 추가 시 compact constructor 에서 null 정규화(구 JSON 역직렬화 호환).

## 사용자 플로우

```
[로그인] → [메인(/games)] → [Room(대기실: 준비)] → [Game Table]
            └─ 게임 소개(요약 — 외부 위키는 게임 방법 팝업 안, D-374) + 방 만들기 버튼/모달(게임 선택)
               + 열린 방 목록/입장 + 랭킹(GET /api/users/ranking)
```

- Phase 16(#7): 게임별 로비 페이지(`/games/:id/lobby`) 폐지 — 메인페이지로
  통합. 방 생성/입장/관전/랭킹/로비채팅이 모두 `/games` 한 화면.
- Phase 16(#2): 게임 시작 = 정원 4 + **전원 준비**(`POST /api/rooms/{id}/ready`,
  봇은 join 시 서버가 자동 ready). capacity 자동시작 폐기. **D-143 으로 친구와 하기는 방장 시작만** — D-161 로 [준비]가 돌아왔지만 표시만(전원 준비 자동 시작은 `fillWithBots` 방만, `room_ready.lua`).
- D-136(*D-174 로 변경 — 방 종류 없음*): 방 만들기 = **친구와 하기**(기본, 게스트 포함 — 사람만, 봇 없음) / **봇과 연습**(`fillWithBots=true` — 방장 + 봇, 만들자마자
  IN_GAME, `rooms:open` 에 안 오름, 초대 없음). D-143 — 친구와 하기는 인원을 고르지 않는다(정원 = 게임 최대 인원). D-161 — 친구와 하기 모달은 방 종류·게임·이름만, 턴 제한·목표 점수·원카드! 버튼 크기(`RoomOption.RACE_BUTTON_SIZE`)는 대기실 `RoomSettingsPanel` → `PUT /api/rooms/{id}/settings`(방장, WAITING).
  사람이 최소 인원 이상이면 방장이 **"N명으로 시작"**(`POST /api/rooms/{id}/start`, `room_start_now.lua` — 정원을 현재 인원으로 줄이고 시작,
  정원이 다 차도 자동 시작 없음, 티츄도 같다). 봇과 연습만 봇 수를 정하려고 인원을 고른다.
- D-160: 원카드 차례 강조(좌석 "차례" 표시·맥박, 내 차례면 진동 1회 — 빛은 D-173 로 경기장 테두리), 원카드 손패 **최대 2줄**(`OneCardHand.handRows` — 8장까지 한 줄, 넘치면 겹침), 랭킹 탭은 **전체에서 많이 한 게임부터**(`GET /api/users/ranking/games` — *D-199 로 탭은 선택 상자가 됐다. 순서는 그대로, 맨 앞은 "전체"*). 후속 묶음 B·C 계획은 `docs/plans/table-lobby-polish.md`.
- D-159: 음성 대화는 **한동안 끔**(`features/voice/voiceSwitch.VOICE_ENABLED = false` — 🎧·🎙 비활성 버튼, 다시 켤 땐 이 한 줄).
- D-158: 연결 끊김 개선 — STOMP **하트비트 10초**(서버 `messageBrokerTaskScheduler`, 클라 두 소켓 + `discardWebsocketOnCommFailure`), JVM SerialGC·힙 35%(D-389 — 55% 에서 낮춤)·C1 만(`Dockerfile`), 탈주 유예 **180s**, 음성 동시 참여 **4명**(`MAX_VOICE_MEMBERS`).
- D-291: **얏추 PC 넓은 화면 2단** — 1024px 이상이면 왼쪽 좌석 띠 + 주사위 판, 오른쪽 점수표(sticky, 넘치면 그 칸만 스크롤). 규칙은 `17-responsive.css` 의 D-291 블록 하나(게임판 루트의 직계 자식 배치 — 루트에 새 자식을 넣으면 칸을 정해 줄 것). **연출을 보일지는 `cardAnimStore` 한 곳이 정한다** — 메뉴 '연출'(공용 `GameMenu`, 티츄는 "카드 애니메이션")을 직접 켜면(저장값 1) OS '동작 줄이기'여도 보이고(`forced` → `<html>.motion-forced`), 저장값이 없으면 OS 를 따르고, 직접 끄면 항상 꺼진다. CSS 의 `@media (prefers-reduced-motion: reduce)` 안 선택자는 **전부 `:root:not(.motion-forced)` 로 시작**하고(다른 꼴의 동작 줄이기 미디어 금지), 블록 바로 뒤에 **같은 규칙의 `:root.motion-off` 짝**(`motion-off:begin`~`end`)을 둔다 — 연출이 꺼져 있으면 `<html>.motion-off` 라 스토어를 읽지 않는 게임판의 CSS 연출도 꺼진다(블록을 고치면 짝도 똑같이). JS 는 `matchMedia` 를 직접 읽지 말고 `motionReduced()` 로 묻고, 연출 가능 여부를 마운트 때 한 번만 읽지 말 것(스토어 구독 — 구름항로). `motionForced.test` 가 원문 검사.
- D-292: **게임판은 글자가 선택되지 않는다** — `RoomPage` 의 게임판 `<main class="room-page game-surface">`, 규칙은 `28-game-surface.css` 한 곳(`.game-` 접두, 게임별 part 에 `user-select` 를 새로 흩지 말 것). 복사가 필요한 곳은 입력란이거나 `game-selectable` 을 붙인다(방 채팅 목록). **얏추 흔들기는 판 밖으로 나가면 취소** — `DiceTray.trackPress`(누름을 시작한 포인터가 `.yt-felt` 밖 → `cancelPress(true)`: 굴리지 않음·`shaking:false`·다시 들어와도 버린 누름), 키보드 누름·휴대폰 흔들기는 대상 아님.
- D-293: **얏추 마지막 3초** — 내 차례(모두 같이면 라운드) 마감 3초 전부터 주사위 판에 큰 3·2·1(`YachtFinalCount`, `pointer-events: none`) + `tableSfx` `clock.tick`(3·2)·`clock.last`(1). 남은 초는 시계 배지와 같은 `useTurnSecondsLeft` 로만 읽고, 같은 차례(`방:좌석:라운드`)의 같은 숫자는 한 번만 울린다(모듈 기록 — resync·다시 그리기에도. 기록의 주인은 울릴 때만 바뀌고 판이 끝나면 비운다 — 차례 키가 바뀔 때마다 비우지 말 것). 소리는 음소거만, 큰 숫자의 움직임은 연출 설정·동작 줄이기를 따른다. 남의 차례·턴 제한 끔에는 없다.
- D-298: **메인 "열린 방" = 대기 중 + 게임 중** — 게임 중인 방은 ZSET `rooms:playing`(`room_start_now.lua` 가 넣고 `room_finish`·`room_return_waiting`·`room_delete`·`room_leave` 소멸이 뺀다, 봇과 연습 방 제외, TTL 만료분은 읽을 때 걸러 내며 ZREM), `GET /api/rooms?status=IN_GAME`(`RoomService.listPlayingRooms`). 방을 IN_GAME 으로 만들거나 벗어나게 하는 새 Lua 를 만들면 이 목록도 같은 원자 구간에서 맞출 것. 허브는 한 목록(대기 위·게임 중 아래, `data-room-kind`)에 그리고 [관전]은 방 ID 관전과 같은 `spectateRoom`(D-133 안내 생략 표시), 내가 앉은 판은 [돌아가기](`join-or-reconnect`). 스크린샷 도구 `client/e2e/hubPlayingShots.mjs`.
- D-273: **숨긴 탭은 연결을 끊는다** — 운영 앱·Redis 는 연결이 0 일 때만 잠든다(D-171). 탭이 계속 숨겨진 채 10분(`ws/hiddenIdle.HIDDEN_IDLE_MS`, 진행 중인 판에 앉은 자리는 60분 — `RoomPage` 가 `setHiddenIdleInGame`)이면 `useStompRoom`·`useRoomMeta` 가 `deactivate`, 다시 보이면 기존 복귀 경로(`activate` + resync)로 붙는다. 허브 방 목록 폴링도 숨긴 동안은 쉰다. 새 소켓·폴링을 만들면 이 규칙(`watchHiddenIdle`)을 거칠 것.
- D-269: **경고·오류 안내는 화면 위에 띄운다** — 재연결 배너·게임판 거절 안내는 공용 `components/notice/FloatingNotice`(body 의 `#floating-notices` 층 포털, 토스트도 같은 층)로만 그린다. 게임 스토어 `setError` 는 `errorNoticePatch`(`errorSeq`·`errorSticky`)로, 게임판은 `ErrorNotice` 로. 안내 본문은 눌림 통과([×] 만 눌림), 닫기는 문구만 지운다(씨앗포 `dismissError` — pending 불변). 게임판 흐름에 안내 줄을 끼우거나 게임별 `.xx-error` 를 다시 만들지 말 것. 대기실 버튼 결과 오류는 `showToast(…, 'error')`.
- D-157: 버튼을 누른 뒤의 짧은 안내(마이크 오류·초대 링크 복사됨)는 **토스트**(`components/toast` — `showToast`, 앱에 `Toaster` 하나). 버튼 줄에 글을 끼우지 말 것.
- D-156: 음성 대화를 **티츄·스컬킹에도**(공용 `features/voice/VoiceControls`·`voiceStatusOf`). 비밀번호는 **4~64자면 무엇이든**(`PasswordPolicy`).
- D-170: **허브 서비스 토큰** — 허브 서버가 `/api/admin/**` 를 `Authorization: Bearer <서비스 토큰>` 으로 부르면 운영자 본인 userId(`mirboard.admin.service-user-id`, `admin_roles` 에 있어야 함)로 인증한다. `JwtAuthFilter` 안의 분기(상수 시간 비교, `/api/admin/` 밖·토큰 미설정이면 꺼짐). 값은 Fly secrets 로만 — `docs/deploy.md` "허브 서비스 토큰".
- D-336: **게임 손맛 공통 부품** — 게임판의 마지막 3초·시간 초과 안내·판 끝 제목·승패음·판 끝 붙잡기는 `components/game/` 한 곳: `FinalCount`(남은 초는 게임 시계 배지와 같은 값을 넘기고, 턴 제한 10초 미만이면 숫자·소리 없음, 큰 숫자 모양은 `28-game-surface.css` 의 `.game-final-count` + CSS 변수), `TimeoutNotice`(문구 "시간이 지나 자동으로 …[ — 한 번 더 넘기면 져요/빠져요]"), `matchEndTitle`·`matchOutcomeCue`(1:1·팀전 "이겼어요!"/"졌어요", 3인 이상 "1위!"/"N위" — 2위 이하는 `match.draw`, 버튼 "대기실로"·"나가기"), `useEndHold(arrived, holdMs, fromEvent)`(마지막 수 연출 뒤 결과 카드, 결과가 온 때부터 2초 상한 — 스냅샷으로 받은 결과는 `fromEvent=false` 로 바로. 게임판은 마운트 뒤 스토어를 비우고 결과를 비동기로 받으니 출처는 스토어가 알려 줄 것). 게임마다 따로 만들지 말 것. 설계 `docs/plans/game-feel.md`. **D-384** — 결과 카드(`MatchEndCard`·`GameEndedNote`)는 화면 아래 고정 시트(접으면 제목 + 버튼 한 줄, 층 z 48 — 다이얼로그 아래)라 게임 CSS 의 `.xx-end` 는 색 변수·안쪽 줄만(자리·등장·`scrollIntoView` 금지 — `gameSurfaceCss.test`), 등장을 늦출 땐 `--game-end-delay`.
- D-397: **소리·결과는 화면에서 그 일이 일어나는 때에** — 서버 상태는 바로 적용하고 **보여 주는 것만** 늦춘다(할 수 있는 일은 서버 상태를 따른다. 연출 꺼짐·스냅샷·다음 연출 이벤트면 붙잡지 않는다). 구름항로 소리는 연출 감독의 박자(`cloudRouteCues`, 감독이 없으면 `cloudRouteSummaryCues`)이고 도착 질문은 `useHeldQuestion`(상한 5초·턴 제한의 20%)으로만 붙잡는다 — 굴리기는 붙잡지 말 것. 씨앗포는 탄 재생 시계(`artilleryShotCues` = `fxScript` 와 같은 시각), 좌석 띠는 재생 뒤에 새 값. 윷마당 결과 칩·안내는 `THROW_REVEAL_MS` 뒤, 잡기 표시는 겹침 층(`.ym-capture`·`.ym-seat-capture`). 승패음은 sink 가 아니라 게임판이 결과 카드가 뜰 때 한 번.
- D-375: **게임판 바깥은 B2 꼴** — 판 그림(게임별 테마)은 그대로, 판 밖만 허브·대기실과 같은 꼴: 바탕은 `styles/game-pop.css`(머리 `html:has(.game-surface)` — 크림/다크 남보라 단색, 게임 중 shadcn 창도 B2. app-pop.css 의 `html:not(:has(.game-surface))` 머리와 섞지 말 것), 머리 줄 배지는 `.gm-badge`(24 — `GameHeaderTitle`·`SpectatingBadge`), 판 끝 결과 카드는 `components/game/MatchEndCard`(틀·Jua 제목·[대기실로]/[나가기], 게임은 `--game-end-*` 색 변수만 — 오목만 결과 제목 명조), 결과 없이 끝난 방은 `GameEndedNote`, 판 밖 결과·안내·패널 버튼은 `.game-btn`(28, 색은 `--game-btn-*`). **새 게임판도 이 세 부품을 쓸 것** — 게임별 배지·카드 틀·버튼 꼴을 다시 만들지 말 것(`GameHeaderBadges.test`·`MatchEndCard.test` 가 원문 검사). 판 안 손맛 버튼(원카드!·발사·굴리기·던지기)은 게임 꼴 그대로.
- D-394: **티츄·스컬킹 마지막 트릭** — 서버는 마지막 카드부터 다음 라운드까지 몇 ms 안에 보낸다. 상태는 바로 반영하고 스토어의 `roundTail`(이벤트로만 생김, 라운드 직후 resync 에는 같은 참조 유지)을 게임판이 공용 `components/game/useLinger` 로 잠깐 더 그린다 — 이벤트 적용을 늦추지 말 것. 라운드 결과음은 `ROUND_ENDED` 가 아니라 다음 라운드를 여는 이벤트(`ROUND_STARTED`·`BIDDING_STARTED`)에 붙잡는 시간만큼 늦춰 낸다(판 끝 승패음과 안 겹치게).
- D-331·D-333: **앱 공통 연출** — 판 끝 레이팅 카드(`features/stats/MatchRatingChange` — 서버 무변경, 화면이 내 통합 레이팅·판 수를 판 전후로 견줘 바뀌었을 때만, 계급 상승은 `TIER_ORDER` 비교 + `tier.up`), 대기실 입장 팝(`ParticipantCard fresh` → `fx-pop-in` + `lobby.join`), 방장 시작 3·2·1(`POST /api/rooms/{id}/start-countdown` 확인만 → 메타 `ROOM_START_COUNTDOWN` → 방장 화면이 3초 뒤 `/start` — 서버는 시작을 미루지 않는다). 오버레이는 `RoomPage` 의 `withLiveRegion` 안이라 모든 분기에 붙는다. D-384 — 레이팅 카드는 결과 시트가 있으면 그 바로 위(시트가 `<html>` 에 쓰는 `--game-end-sheet-h`), 없으면 위쪽 가운데. CSS 는 `30-app-fx.css`(`.fx-`, 미디어 0개 — 동작 줄이기는 17 의 `.fx-` 블록 + motion-off 짝).
- D-332: **숨긴 탭 내 차례 알림** — `features/notify/useTurnTitleAlert(myTurn)` 하나를 게임판마다 자기 "지금 내가 할 일" 값으로 부른다(제목 "● 내 차례" 깜빡임, 보이면·차례 끝·언마운트에 원래 제목). 새 게임판도 부를 것.
- D-368: **서버비 후원은 두 곳뿐** — 메인 맨 아래 한 줄과, 판을 끝까지 마치고 [대기실로] 돌아온 대기실 아래쪽 한 줄 카드(앉아서 한 판만 세어 이 브라우저 3판째부터, [다음에]·창 열기 뒤 14일 숨김, 저장소를 못 쓰면 안 보임 — `features/support/supportPrompt`). 링크는 `supportLink.KAKAOPAY_SUPPORT_URL` 한 곳(계좌번호 노출 금지), 창 본문(`SupportBody` — PC QR·휴대폰 송금 버튼)은 열 때 받는 조각이라 `qrcode-generator` 를 정적으로 부르지 말 것(`supportSource.test`). 게임판·떠 있는 버튼·전면 팝업·후원 보상·클릭 기록은 두지 않는다.
- D-330: **낱말 온도 공개 + 힌트 판·[다음으로]** — 코드 기본 `AVAILABLE`(되돌리기 `MIRBOARD_WORD_TEMP_STATUS=COMING_SOON`). 온도계 판은 **최신이 위**(지금 차수 → 1차, 차수 안에서도 방금 낸 힌트가 위)이고 지난 차수도 접지 않는다 — 판이 길어지므로 출제·추리 입력 칸은 판 **위**(휴대폰). 결과 보기 5초·정답 공개 7초 + [다음으로](`SKIP_WAIT` → 공개 `WAIT_SKIPPED{seat, count, needed}`): 판에 남은 사람(봇 제외)이 모두 누르면 엔진이 마감과 같은 전이(`onDeadline`)를 바로 한다(한 사람이 남을 끊지 않게 전원). 상태 `skips` 는 그 두 단계에만 — 엔진은 단계를 바꿀 때마다 비운다(`d.phase =` 옆 `d.skips.clear()`, 새 전이를 만들면 같이). 클라는 자동 보냄(`send(…, true)`)이라 마감과 엇갈린 거절은 조용하다.
- D-328: **낱말 온도 연출·소리** — 소리는 `wordTempSfx.wordTempCues` 한 곳(이벤트 → 소리 표는 그 머리 주석), 연출은 스토어 `fresh*`(이 세션이 받은 이벤트에만 서고 스냅샷은 비운다 — 줄·칸의 `key` 를 `fxSeq` 에 묶지 말 것)로만 건다. 기준 통과는 `temp.pass` **하나**(뒤따르는 `HINT_REVEALED` 는 그 힌트면 조용), 추리 시작 `temp.call` 은 `TableCueCall.priority`(동시 재생 상한에 걸려도 울림 — 사람이 지금 해야 한다는 알림과, D-336 부터 그 순간 결과의 주인공 소리 하나에만 쓸 것)이고 추리자에게는 끓는 소리를 뺀다. **마지막 3초는 판 위 큰 숫자가 아니라 시계가 커진다**(`WordTempFinalCount` — 입력란을 가리지 않게 `transform`·색만, 지금 해야 할 사람만 `finalCountActive`, 숫자마다 한 번은 얏추 D-293 의 모듈 기록 규칙). 새 움직임은 `.wt-anim` 아래 transform·opacity 만(`WordTempFx.test` 가 원문 검사), 사라지는 연출(`.wt-pass-stamp`)은 17 의 동작 줄이기 블록과 motion-off 짝에서 `display: none`. 진동은 덤(iOS 없음) — 알림은 소리 + 화면만으로 서야 한다. 무대(`.wt-stage`)에 직계 자식을 넣으면 17 의 900px 격자에 칸을 정할 것.
- D-323: **낱말 온도 입력·신고** — [힌트 내기]·[답 내기]는 `wordTempMath.checkWord`(서버 `WordNormalizer` 와 같은 규칙)가 통과하고 잠기지 않았을 때만 켜지고, 꺼진 까닭은 입력란 아래 한 줄(`WordInput` 의 `lockedReason`)로 말한다 — 화면이 서버가 받는 낱말을 막지 말 것(품사·고유 명사를 화면에서 가리지 않는다, 문구에 "명사" 금지). "온도가 이상해요"는 게임 액션 `FLAG_TEMP` → 비공개 `FLAG_ACCEPTED`(좌석당 한 판 10번), 저장은 V26 `word_temp_feedback` — **낱말·방향·온도·횟수뿐**(사용자·방·좌석 열을 넣지 말 것). 운영자 조회는 게임 중립 포트 `GameFeedbackSource` + `GET /api/admin/games/{gameType}/feedback`.
- D-294: **별자리 수판 은닉** — 푸는 중인 남의 판은 공개 토픽·공개 뷰에 없다. 이 퍼즐을 **완성한 좌석만** 본인 큐로 받는다(비공개·순번 없는 `PEER_BOARD` + 비공개 뷰 `peers`, 대상·받는 좌석은 `StarSquareState.peerSeats` 한 곳). 아직 푸는 좌석·봇·탈주·방 관전자에게는 보내지 않는다 — 판을 내보내는 새 경로를 만들면 이 함수를 거칠 것. 첫 완성 뒤 마감 15초, 칸 크기는 `27-starsquare-table.css` 의 식(폭·높이·상한)과 17 의 `.sq-` 블록 값.
- D-325: **낱말 온도 서버 규칙** — 확정 힌트 0개로 힌트 단계가 끝나면 차례 끝(`NO_HINTS`), 결과 8초·정답 공개 10초. 판의 기준 온도는 시작 때 `WordTempState.floors` 에 적고 엔진·뷰·불변식은 그 값(`floorsOr`)을 본다 — 설정(`mirboard.wordtemp.floors`)을 직접 읽어 판 도중 기준을 바꾸지 말 것. 추리 봇의 단서는 표 힌트(`HintSource.TABLE`)만, 실시간 점수의 메모리 지도(`KnownLiveScores`)는 엔진만 보고 봇 정책에 넘기지 말 것(정답이 샌다). 실시간 채점의 무효 판정은 캐시하지 않는다. 온도 신고 저장은 잠금 밖(`TempFeedbackWriter`) — `apply` 안에서 DB 를 기다리지 말 것. 같은 말 포함 규칙(§5.2)은 `HintRules`·`scripts/wordtemp-data/lib.mjs`·`validate.mjs` 세 곳이 같은 뜻.
- D-200: **요트 공개** — 운영은 원카드·요트(D-168 의 "원카드만"을 바꿈), 되돌리기 `MIRBOARD_YACHT_STATUS`. D-183 — **`GameContext.turnSeconds`**: 인프라 턴 데드라인은
  액션마다 다시 걸리므로(한 차례 = 한 액션 가정) 한 차례가 여러 액션인 게임은 차례 시작 시각을 상태에 두고 엔진 타이머로 **차례 전체 마감**을 건다(요트 — 만기면
  최고점 칸 자동 기록). 요트 클라는 `HOLD` 를 마지막 탭 뒤 250ms 에 모아 보내고 `ROLL` 에 홀드를 싣는다(탭마다 보내면 방 락 `BUSY`), `ROLL`·`SCORE` 의 `BUSY` 는 한 번 재전송.
  요트 1인 판은 기록·전적을 남기지 않는다(D-181) — 끝까지 친 판의 총점만 개인 최고 점수 `yacht_solo_scores`(V17)에, 최고 = 1인 판 + 끝까지 친 여럿 판(게스트·봇 제외, 포트 `BestScoreSource` → stats `games[].bestScore`, D-201).
- D-207: **화면 이름 "얏추"** — 코드 이름(`YACHT`·`yacht`·`.yt-`·`MIRBOARD_YACHT_STATUS`)과 점수표 "요트" 칸(다섯 개 같은 눈)은 그대로, 카탈로그가 이름순이라 오목 앞. 요트 칸 축하음은 `useSfx.playYacht(mine)`(Web Audio 합성 — 내 것 팡파르·남의 것 작은 두 음, 박자 상수 `YACHT_SFX_*` 는 CSS `yt-fx-dice-five` 지연과 같은 값). 소리는 음소거만 따르고 연출 끄기·동작 줄이기와 무관.
- D-388: **시그니처 사운드** — 가입한 사람의 2초 녹음은 **`users` 가 아니라 `user_voice_signatures`(V29)**, 올리기·지우기 `/api/me/voice`(게스트 403), 버전 묻기 `GET /api/voices?userIds=`, 재생은 공개 **`/voices/{userId}?v=`(비-`/api`)**, 운영자 삭제 `/api/admin/voices`. 순간 → 주인공 좌석은 게임마다 `features/*/*Signature.ts` 한 곳, sink 가 `applied` 뒤 **공용 `features/sound/signatureVoice.playSignatureMoments` 하나**로 낸다(한 순간 한 번 — id 는 공개 순번, 같은 사람 4초 간격, 효과음 끄기면 전부 무음, 남의 것만 끄는 설정은 없다 — 없음·실패면 그 순간의 기본 음성 `playVoice` 또는 무음, 판 끝 1위는 승패음 뒤 3.1초). 좌석 → 사람 표는 `RoomPage` 가 `useSignatureSeats` 로 한 번 등록(봇 좌석 제외). 게임 폴더에서 `voiceSrc`·`/voices/` 를 직접 쓰지 말고 새 게임도 `*Signature.ts` + sink 연결(`signatureCoverage.test`).
- D-265: **게임 음성 클립** — 음성은 `features/sound/voiceClips.playVoice(key)` 한 곳으로만 낸다(올린 파일 → 없으면 `speechSynthesis` ko-KR → 없으면 무음, 음소거 `mirboard.sfxMuted`). 파일은 저장소에 싣지 않고 운영자가 `/admin/sounds`(관리자에게만 메인 위쪽 설정 버튼 — `GET /api/me` 의 `admin`)에서 올린다: `sound_clips`(V20), 어드민 `/api/admin/sounds`, 공개 재생 `/sounds`·`/sounds/{key}`(비-`/api`). 키는 서버 `SoundClipKey` 허용 목록과 클라 `VOICE_CLIPS`(음성)·`soundSlots.SFX_SLOTS`(효과음 칸)를 **같이** 고친다(`voiceClips.test` 가 서버 원문과 대조 — D-360. 음성은 지금 `yacht.made.*` 5·`onecard.call`·`onecard.catch`·D-371 `yutmadang.throw.{YUT,MO,BACK_DO}`), 형식은 앞머리 바이트로 판정·500KB. 얏추는 내 굴림만(D-208 알림음 0.3초 뒤), 원카드 외침은 모두가 듣는다. **D-372 — 효과음 칸**: 키 `<소속>.sfx.<소리 id>`(소속 = 게임 id 소문자·밑줄 뺌 또는 `common`, 관리 화면은 이 접두어로 게임별 영역 + 음성/효과음). 올린 파일로 합성음을 덮어쓰는 곳은 `features/sound/sfxFiles.playSfxFile` 한 곳 — `tableSfx.playTableSfx`·`useSfx` 의 합성 함수가 먼저 부르고(지금 방 게임 칸 → 공용 칸, 게임은 `RoomPage` 가 `setSfxGame`), 비었거나 아직 안 풀렸으면 합성음. 목록 캐시는 음성과 같은 `clipVersions`. 칸은 실제로 울리는 소리만(`sfxFiles.test` 가 그 큐를 내는 코드를 찾는다) — 게임마다 따로 분기하지 말 것. **D-371** — 윷마당 소리는 나무 가락·장구(`tableSfx` 의 `yut.*`·`piece.*`, 착지 박자 `YUT_LAND_*_SEC` 는 CSS `ym-stick-drop`·`ym-stamp` 와 같은 값 — 한쪽을 고치면 같이), 외침은 윷·모·빽도만 모두가 듣는다(`yutMadangSfx.yutMadangVoice` → sink).
- D-270: **얏추 굴리기 막음** — `ROLL` 을 보내면 스토어 `rollInFlight` 가 켜지고(`noteSent`), 내 `DICE_ROLLED`·기록·차례/라운드 넘어감·오류 문구(`setError`)·스냅샷이 끄며 소식이 없으면 `ROLL_GUARD_MS`(3초) 뒤 게임판이 푼다(BUSY 한 번 재전송 동안은 유지). 그 동안 `canRoll` 이 꺼지고 `roll`·`toggleHold`·`score` 는 **스토어의 지금 값**으로 한 번 더 막는다 — 굴리기를 보내는 새 경로를 만들면 이 막음을 거칠 것. 버튼은 `disabled` 가 아니라 `aria-disabled`("굴리는 중…", 이때 시작한 누름은 버린 누름으로 기억), 컵은 `yt-cup-wait`. 흔드는 동안 버튼 글 "흔드는 중…"(`yt-roll-shaking`, 떨림은 `-live`). 세 번째 굴림 뒤 다섯 개 모두 고정 **모습**(`DiceTray`·`SeatDice` 의 `finalLock` — 표시만, `held`·`aria-pressed` 는 그대로).
- D-295: **얏추 내 차례 맥박은 겹침 층** — 초록 판(`.yt-felt`)의 `box-shadow`·`filter` 를 애니메이션하지 말 것(프레임마다 판 전체를 다시 그린다 — 내 차례 내내 굴림·흔들기와 겹쳤다). 맥박은 판을 감싸는 `.yt-felt-wrap` 안의 `.yt-felt-glow` 가 **투명도만** 움직인다(판은 `overflow: hidden` 이라 판 밖 빛은 나란히 둔 층이 그린다, 넓은 화면 격자 자리도 감싸는 칸이 받는다). 재는 도구 `client/e2e/yachtPerf.mjs`. **후보 점수는 내 차례의 내 열에만**(`YachtScorecard` — 남의 차례·남의 판 구경·관전에는 어느 열에도 없다, 서버·스토어는 그대로).
- D-296: **얏추 스킨(내 화면만)** — 주사위 5·경기판 5, ⋮ 메뉴 "주사위·판 꾸미기"(`YachtSkinPicker`). 값은 `features/yacht/yachtSkins` 스토어 한 곳이 `localStorage`(`mirboard.yacht.skin.dice`·`.board`)에 기억하고 서버로 보내지 않는다. 경기판 = 게임판 루트 `yt-board-*` 클래스(판·레일 토큰 + `--yt-board-pattern` 한 겹 — 층마다 `padding-box`, 20 맨 끝 "스킨" 구역), 주사위 = `YachtDie` 가 `DICE_PALETTES` 로 칠한다(CSS 로 주사위 색을 바꾸지 말 것). 새 스킨은 목록·이름·색표(또는 토큰 라이트/다크)를 같이 넣고, 눈·몸통 명암비(4.5/작은 주사위 7 — `yachtSkins.test`)와 "판 가운데는 어두운 쪽"(판 위 밝은 글자) 규칙을 지킬 것. 그림은 인라인 SVG·CSS 그라데이션만.
- D-264: **얏추 손맛** — 주사위 1 눈도 검정, 살롱 명조 글꼴 걷고 앱 기본 글꼴 하나(`20-yacht-table.css` 에 `font-family` 금지 — `yachtCssNamespace.test`). 굴림 소리 `useSfx.playRoll`(박자 상수 `ROLL_SFX_*` 는 CSS `yt-salon-throw` 착지와 같은 값)은 가운데 판의 굴림만(내 것 또렷·남의 것 작게·모두 같이의 좌석 띠 굴림 무음). **흔들어 굴리기** = [굴리기] 꾹 눌렀다 떼기(D-268 로 버튼을 합침) 또는 ⋮ 메뉴 "휴대폰 흔들어 굴리기"(`useDeviceShake`, iOS 는 그 항목에서 권한) — 둘 다 굴리기 버튼과 같은 `onRoll` 한 번, 눈은 서버.
- D-268: **얏추 굴리기 버튼 하나** — 톡 = 굴림, `DiceTray.SHAKE_HOLD_MS` 넘게 누르면 흔들다 **떼는 순간 한 번** 굴림(누름 한 번은 `startPress`/`finishPress` — 뒤따르는 click 은 삼키고, 누르는 사이 새 굴림이 오면 그 누름은 버린다. 이 가드를 풀지 말 것). 남은 굴림 수는 둥근 숫자 표(`.yt-roll-left`, 이름은 `aria-label="굴리기, N번 남음"`). 버튼 딸깍은 `tableSfx` 의 `die.hold`·`die.release`·`score.commit`·`ui.tap` — 게임판 루트의 `onClickCapture` 가 일반 버튼에 `ui.tap` 을 내고, 제 소리가 있는 버튼은 `data-yt-quiet` 로 뺀다. **흔들기는 남들도 본다** — 포트 ⑧ 두 번째 구현: `SHAKE{shaking, n}` → 순번 없는 공개 `DICE_SHAKING{seat, shaking, n}`(굴릴 수 있는 좌석만. `n` = 보낸 쪽이 프레임마다 올리는 번호 — 서버는 그대로 전달, 받는 쪽이 낡은 프레임을 버림), 스토어 `shaking`(남의 좌석만, 유지 `SHAKE_KEEPALIVE_MS`·만기 `SHAKE_STALE_MS`), 좌석 명패 `.yt-seat-cup` + 가운데 판 `remoteShake`. 남의 흔들기는 소리 없음.
- D-271: **효과음은 캐주얼 게임 톤** — `tableSfx` 소리는 둥근 사인 "뽁"·마림바풍 "통"·미끄럼 휘파람만(흰 잡음·sawtooth·square 금지 — `tableSfx.test`), 합성음은 전부 `useSfx.sfxOut(ctx)`(압축기 출구, 약 +3dB)로 내보낸다 — `ctx.destination` 에 직접 잇지 말 것. 박자 상수(`ROLL_SFX_*`·`YACHT_SFX_*`·오목 `WIN_*`)와 이벤트→소리 표는 그대로.
- D-199·D-376: **메인 랭킹 = 리셋 없는 누적 전적**(D-209 의 "이번 달"은 걷었다) — 오른쪽 위 선택 상자(기본 "전체" = 모든 게임 합, 그다음 많이 한 게임부터), 순서는 누적 승수 → 승률 → 판수, 칸은 등수·유저(계급 아이콘이 별명 왼쪽 — 계급은 통합 레이팅 D-305)·전적·승률·최근 5경기, 설명 문구 "누적 전적"(기간 말 금지). `GET /api/users/ranking?gameType=`(생략·`ALL` = 전체, 응답에 기간 없음). 랭킹은 `user_game_stats`("전체" = 통합 행 `'*'`)를 그대로 읽고(`UserGameStatsService.ranking`), 최근 5경기는 그 표의 `recent`(V28)를 `record`·`recordDraw` 의 upsert 가 **같은 문장에서** 쌓는다(따로 쓰는 경로를 만들지 말 것). `user_monthly_stats`(V19)는 읽기·쓰기를 멈췄고 표만 남았다(DROP 은 운영 확인 뒤 별도). 메인 목록 카드(랭킹 표·대기 중인 방)는 **높이 고정 + 안쪽 스크롤**(`features/lobby/hubScroll.HUB_SCROLL`) — 목록 길이로 아래 카드를 밀지 말 것(휴대폰에서 비었을 때만 한 줄, D-393).
- D-241: 티츄 **"옻칠 찻집" 테마 층** — `features/tichu/tichuTheme.TICHU_THEME`(되돌리기 `'classic'` 한 줄), 꾸밈은 `25-tichu-lacquer.css`(`.tc-` 접두·미디어 0개, 폭·동작 줄이기는 17 의 `.tc-` 블록 — 스컬킹 맨 끝 두 블록 앞). 카드·특수 카드 그림은 인라인 SVG(`tichuArt.tsx`, id 금지), 경기장 연출은 `effectStore.arenaFx` 줄 → `ArenaFxLayer`(화면만, 좌석 방향은 `viewPosOf` + 컨테이너 단위).
- D-387: 티츄 **꼴 토큰 한 벌·이번 트릭 이력** — 좌석 명패·상태 표·쟁반·액션 바·패 넘기기 칸·버튼(`tc-btn`)은 `.tc-theme-lacquer` 의 `--tc-r-*`·`--tc-line`·`--tc-panel-*`·`--tc-well`·`--tc-us`/`--tc-them` 만 쓴다(판 위에 앱 표면색·새 색을 들이지 말 것, 팀 색은 글자·점으로만). 소원·용 창은 공용 B2 창(D-375) 그대로. 트릭 이력은 서버 무변경 — 공개 `PLAYED`·`PASSED`·`TRICK_TAKEN` 을 순수 함수 `trickLog` 가 모으고 스냅샷은 `reconcileTrickLog`(맨 위 조합이 같으면 유지), 표시는 `TrickHistory`(가운데 "앞서" 줄·좌석 앞 표·직전 트릭 한 줄). 패 넘기기 칸의 방향·받는 사람은 `seatView.passTargetSeat`("좌" = +1 = 화면 왼쪽) 한 곳. 손패 hover 들림은 17 의 `(hover: hover)` 에만. **자리 규칙** — 플레이 버튼([패스]·[티츄 선언]·[내기])은 손패 아래 막대(`MyHandPanel` 의 `.tc-play-actions`) 한 곳뿐이고 경기장 안에 버튼을 두지 말 것, 걸린 소원은 쟁반 머리 줄(`.tc-wish-tile`), 좌석 앞 표는 좌석 상자 안, 쟁반 `max-width` 는 좌·우 좌석을 덮지 않는 값(좌·우 더미·장수는 768px 이하에서 명패 아래 줄) — 겹침은 `tichuShots.mjs` 가 잰다. 검토 표 `docs/plans/tichu-table-polish.md`, 스크린샷 `client/e2e/tichuShots.mjs`.
- D-290: **대기실 방장 기능** — 봇은 **한 명씩**([＋ 봇 추가] = `POST /api/rooms/{id}/bots?count=1`, 봇 카드 [✕] = `DELETE …/bots/{userId}` — 화면의 일괄 버튼은 없다), **대기실 강퇴**(사람 카드 [✕] → 게임 중과 같은 `POST …/kick` 이 방 상태로 갈린다. `room:{id}:kicked:{userId}` 60초 동안 앉기·관전 `KICKED_FROM_ROOM`, 메타 토픽 `ROOM_MEMBER_KICKED` → 내보내진 화면은 토스트 + 메인), **정원 조절**(설정 "최대 인원 −/＋" = `PUT …/settings` 의 `capacity`, 범위는 방 응답 `minCapacity`~`maxCapacity` — 화면이 게임 규칙으로 범위를 셈하지 말 것, [N명으로 시작]의 최소 인원도 `minCapacity` D-363). 대기실에서 좌석을 바꾸는 것은 Lua 한 번으로(`room_bot_add.lua`·`room_remove_member.lua` — 방장·WAITING 확인 + 좌석 변경. `room_leave.lua` 를 방장 기능에 쓰지 말 것, 시작된 판의 좌석을 당긴다). 대기실 복귀(D-153)는 **방장이 정한 정원**(`lobbyCapacity`)으로 돌아가고 **기다리던 관전자가 한 명이라도 앉게 되면 봇을 모두 뺀다**(`room_return_waiting.lua` — 앉을 관전자가 없으면 봇은 같이 돌아온다. 대기실 입장에서는 봇이 비켜 주지 않는다, D-133 그대로). 방 화면의 재동기화 입장은 `join-or-reconnect?auto=true`(자동) — 강퇴 기록(`room:{id}:kicked_log`)이 있으면 60초 뒤에도 거절한다. 사용자가 누르지 않은 입장 경로를 새로 만들면 `auto` 를 붙일 것. 옵션이 정원 범위를 바꾸면 정원도 범위 안으로 맞춘다(`putOptionFields`).
- D-174: **방 종류 없음** — 방 만들기는 게임·이름만, 봇은 대기실에서 방장이 **[빈자리 봇으로 채우기]**(`POST /api/rooms/{id}/bots`, 정원까지·준비 없음)·**[봇 빼기]**(`DELETE …/bots`). 봇이 낀 판도 정상 종료면 **봇과 함께 대기실로**(`MatchProgressService` — `fillWithBots` 방만 FINISHED, 봇에겐 끊김 유예 없음). 봇만 남으면 방 소멸·방장은 사람에게(`RoomService.settleBotsAfterHumanChange`). 대기실 시작 줄은 문구 왼쪽·버튼 오른쪽, 참가자 카드 계급은 이름 왼쪽, 원카드! 버튼은 원형.
- D-262: 원카드 **판은 내용 높이**(늘어나는 행·휴대폰 최소 높이 없음), **내 자리는 판 안 아래 칸의 좌석 이름표**(`OneCardSeat me` — 표식 `.oc-me` 는 카드 비행·연출 기준점이라 유지), **손패도 판 안 맨 아래 행**(`--oc-hand-bg`). 공격 누적은 가운데 "공격 +N" 만, 내 차례는 테두리 빛 + 가운데 "내 차례" 만(내 자리에 차례·공격 배지 금지).
- D-173: 원카드 **내 차례 빛은 경기장(`.oc-felt-myturn`) 테두리**(손패 칸·나 줄 빛 제거), **2인 Q 는 상대 차례**(한 번 더는 K·2인 J 만 — `TurnOrder.afterPlay`), 상대 좌석 손패는 **뒷면 최대 3장 뭉치 + "×N"**(`OneCardSeat`).
- D-172: **Redis 구독 연결 하트비트** — `RedisMessageGateway` 가 `mirboard.messaging.redis-heartbeat`(기본 30s)마다 `mirboard:pubsub-heartbeat` 에 발행, 3번 연속 안 돌아오면 구독 재연결(프록시가 조용한 연결을 끊어도 STOMP 방송이 멈추지 않게).
- D-171: **운영 Redis 도 쓸 때만 켠다** — `ops/redis/fly.toml` `[[services]]` tcp 자동 정지 + Flycast 사설 주소, 앱은 `MIRBOARD_REDIS_HOST=mirboard-redis.flycast`(`.internal` 은 멈춘 Redis 를 못 깨운다). 배포·상태는 GitHub Actions `Redis` 워크플로(수동). `docs/deploy.md` "운영 Redis".
- D-169: **운영 DB 는 sideinfra Supabase 의 `mirboard` 스키마**(Fly Postgres 비용 제거) — 스키마·역할 `mirboard_app` 은 sideinfra 마이그레이션, 테이블은 계속 Flyway. `MIRBOARD_DB_SCHEMA`(기본 `public`)가 Hikari `schema`·Flyway `schemas`·Hibernate `default_schema` 를 정한다(로컬·테스트는 public). 이전 절차 `ops/db/migrate-to-supabase.sh`, `docs/deploy.md` "운영 DB".
- D-168(*D-184 로 되돌림 — 티츄·스컬킹 다시 공개, 운영 fly.toml 덮어쓰기 없음*): **당분간 원카드만** — 티츄·스컬킹은 운영 `fly.toml [env]` 의 `MIRBOARD_TICHU_STATUS`·`MIRBOARD_SKULLKING_STATUS=COMING_SOON`(코드 기본 AVAILABLE, setter `@Value`). 다시 열기는 그 두 줄을 지우고 배포.
- D-166: 계급은 **색 그림 아이콘만**(`components/TierIcon` — 금속 그라데이션 SVG, 총알·미사일은 개수), 이름은 title·aria-label 로만(프로필 전적만 `TierBadge detailed`). **세 게임판 좌석·(나) 줄에도 계급**(`features/stats/playerTiers` — 봇·`guest-` 제외, RoomPage 가 대기실·게임 중 stats 로 받아 `tiers` 로 넘김).
- D-297: **레이팅은 깎일 때 절반만** — `EloCalculator.LOSS_FACTOR`(0.5)를 내려가는 몫에만 곱한다(팀전·개인전·탈주 모두, 오를 때는 그대로). 제로섬이 아니라 평균이 조금씩 오른다(친구 모임에서 계급이 오르게). 레이팅을 계산하는 새 경로를 만들면 이 계산기를 거칠 것.
- D-305: **계급은 통합 레이팅 하나** — `user_game_stats` 의 `game_type='*'` 행(`UserGameStats.ALL_GAMES`, 시작값 V24 = 게임별 레이팅의 판 수 가중 평균, 게스트·봇은 행 없음 = 1000). 기록기는 ELO 입력을 `UserGameStatsService.ratingInput(userId)` 에서 읽고(게임별 `stats.get` 으로 계산하지 말 것) **증감**(`EloCalculator.matchDeltas`·`freeForAllDeltas`)을 넘기면 `record`·`recordDraw` 한 곳이 통합 행·게임 행에 **같은 증감을 더한다**(절대값 저장·기록 시점 재조회 금지 — 동시에 끝난 두 판이 서로를 덮는다. 전적 쓰기 루프는 `seatsInUserIdOrder` 순서 — 교착 방지). 계급 출구는 `tierOf(user)` 하나(왕관 = 통합 순위), 전적 응답 최상위 `rating`·`tier` 가 통합 값이고 클라는 어디서든 `stats.tier` 를 그린다(`gameRecordOf` 가 게임 줄에 실어 준다 — "○○ 기준" 문구·게임별 계급을 다시 만들지 말 것). 게임별 `rating` 은 기록용. 게임 목록을 내는 조회는 `'*'` 를 뺀다(`findGamesOf`·`countPlaysByGame`).
- D-308: **로그인 카드는 부제·게스트 캡션 없이**, "계정이 없나요? 회원가입"은 [로그인] 바로 아래(폼 안). **새 방 만들기는 게임만** — 방 이름 = 만드는 사람의 별명(없으면 "새 방"), 입력란·안내 문구 없음, 인원은 선택지 오른쪽에 작게.
- D-303·D-304·D-306: 내 프로필은 **아바타를 눌러서만** 이미지 바꾸기(게스트는 토스트), 머리에 통합 계급 + 레이팅 숫자, 게임별·상대 전적은 한 줄 칩 2열. 비밀번호 변경은 **새 비밀번호만**(`PUT /api/me/password` `{newPassword}`). 메인 랭킹 설명은 "누적 전적" 한 마디(D-376).
- D-198: **명예 계급** — `mirboard.tier.honorary-usernames`(기본 `창엽2`, NFC 비교)에 든 계정은 모든 게임에서 `SKULL`(D-335 — D-263 `GOLD_MEDAL`, 처음엔 `STAR_CROWN`) 으로 **보이기만** 한다(레이팅·순위·ELO 불변, 게스트·봇 제외). 덮어쓰기는 `scoring.HonoraryTierPolicy` 한 곳 — 계급을 내보내는 출구는 전부 `UserGameStatsService`(`tierOf`·`ranking`·`fixedTier`)를 거칠 것. D-305 뒤로 전적 응답 `tier` 가 이미 명예 계급이라 `fixedTier` 는 옛 클라용.
- D-163·D-164·D-165: 원카드·스컬킹 **채팅 좌석 위 한 줄**(`features/chat/useSeatChatLines`, 받은 시각 기준 5초). **계급은 포트리스2식 16단계**(D-167 — 그림 여러 개짜리 계급 뺌. 해골<940→총알→미사일(1000 시작)→동·은·금별(1040·1080·1120)→메달(1160·1200·1250)→훈장(1300·1350·1400), 금훈장 이상은 통합 레이팅 순위로 왕관 4종(D-305) — 서버 `Tier.fromRating`/`withRank`, 아이콘은 직접 그린 SVG `TierBadge` — 나무위키 원본 그림 금지). 원카드! 버튼 지터 ±14·±9%, **찾기 난이도**(`RoomOption.RACE_BUTTON_VISIBILITY` — 보통/어려움 60%/매우 어려움 35%, 대기실 방장 설정).
- D-162: 게임 중 **끊긴 사람은 방장이 [내보내기]**(`POST /api/rooms/{id}/kick` → `infra.ws.HostKickService` — 라이브 세션 없을 때만, 유예 지우고 `processDesertion` 즉시. 티츄는 판 종료라 확인 창에 알림).
- D-155: 원카드 **음성 대화**(무료 P2P WebRTC, 공개 STUN 만) — 서버는 `/app/room/{id}/voice` 신호만 중계(`VoiceSignalController`, 방 공지
  JOIN·LEAVE / 본인 큐 OFFER·ANSWER·ICE, 저장 없음). 클라 `features/voice/useVoiceChat`(게임 중립) — 🎧 참여(듣기)·🎙 마이크(처음 켤 때 권한).
- D-154·D-393: 메인 순서는 넓은 화면 랭킹 → 열린 방(왼쪽 단) | 게임 소개(오른쪽 단), **휴대폰(1024px 아래) 열린 방([새 방 만들기]) → 게임 소개 → 랭킹** — CSS `order` 가 아니라 DOM 을 폭에 맞춰 그린다. 휴대폰에서 방이 없으면 열린 방은 접힌 한 줄(제목을 누르면 방 ID 관전 — 이 펼침은 기억하지 않는다), 받는 중·"전체" 기록 없음이면 랭킹도 한 줄(`RankingCard collapseEmpty`). 방 목록 첫 답 전에는 게임 자리에 자리표시, 화면 위로 지나간 열린 방의 높이 변화는 `useKeepScroll` 이 메운다(사파리). 위쪽은 아바타(→ 내 프로필, 이미지 설정도 프로필에서). 상대 전적
  (`GET /api/users/{id}/head-to-head`, 게임별 `HeadToHeadSource`, 게스트·봇 제외)은 프로필과 대기실 카드. 턴 제한 선택지는
  `GameDefinition.turnSecondsChoices()`(원카드 끔·5·10·20·30). **D-361** — 앱 화면 꼴(B2 캐주얼 팝)은 `styles/app-pop.css` 한 곳이 게임판이 없는 화면의
  `.app-shell` 에만 입힌다(`:root` shadcn 변수·게임판 불변), 제목·버튼은 `font-display`(Jua), 메인 게임 묶음은 `features/lobby/gameGroups` 표(없으면 "새로 나온 게임", 맨 끝은 "미출시" `UNRELEASED` + 공개 안 된 게임 — D-366). D-366 — 휴대폰 메인은 "열린 방"·묶음 제목 줄을 눌러 접는다(`features/lobby/HubFold`, 넓은 화면은 접지 않음, 말림 `.hub-fold` 는 17 의 동작 줄이기·motion-off 짝).
  Jua 는 첫 화면 CSS(`styles/index.css`)에 싣지 않는다 — `styles/fonts.ts` 를 `main.tsx` 가 그린 뒤 불러오고, 글꼴은 CSS 에 끼워 넣지 않으며(`vite.config` `assetsInlineLimit`) woff 는 걷는다(`fontsourceWoff2Only`).
  내려앉는 버튼(`.ui-btn:active` translate)은 누르는 동안 위쪽 빈자리를 투명 층(`::before`)으로 메운다 — 위 끝을 누른 click 이 사라지지 않게(`appPopCss.test`·e2e `practice`).
  **D-362** — 대기실도 B2: 참가자 스티커(`ParticipantCard tone` → `.room-sticker[data-tone]`)·목록 끝 빈자리 칸 하나(그 안에 [＋ 봇 추가] — 자리 없을 때만 머리 줄)·좌석 순서는 `RoomSettingsPanel` 의 `seatPolicy`·시작 칸은 휴대폰 sticky. 토스트·떠 있는 안내는
  표식 `ui-toast`·`ui-notice` 로 게임판이 없을 때만 B2 — app-pop.css 의 꼴 규칙은 전부 `html:not(:has(.game-surface))` 머리로 시작한다(`appPopCss.test` 원문 검사).
- D-153: **다음 판** — 친구 방은 판이 끝나면 대기실로 돌아가고, 판 도중 링크로 들어와 관전하던 사람은 그때 자동으로 앉는다
  (`spectators_since` 순서, 게임 최대 인원까지). 클라는 이 세션이 IN_GAME→WAITING 을 보면 결과 화면을 유지하고 [대기실로](`onBackToRoom`)로
  넘어간다(세 게임 공통). 그 사이 방이 다시 IN_GAME 이 되면(방장이 다음 판 시작) 유지를 풀고 게임판을 **새로 붙인다**(D-327 — `RoomPage` 의 `boardGen` 이 `<Suspense key>`, 같은 게임판을 그대로 두면 reset·resync 가 돌지 않아 지난 결과에 멈춘다). 진행 중 방의 관전 안내는 "이 판이 끝나면 다음 판에 함께해요".
- D-272(*일부 변경 → D-362*): **대기실은 촘촘하게** — 휴대폰 참가자 카드는 가로 배치 2열(`ParticipantCard` — 아바타 왼쪽, 계급·이름 줄 + 봇/준비·전적 줄 — D-362: lg 만 세로 카드 4열), **방장 표시는 방장 카드 맨 위 띠**(`host-strip` — 이름 아래 배지 금지), "참가자 N/정원" 은 한 줄(D-362 — [＋ 봇 추가]는 목록 끝 빈자리 칸 안, 자리가 없을 때만 이 줄 오른쪽에 잠김), 좌석 정책·게임 설정은 "이름 왼쪽·선택지 오른쪽" 한 줄씩(손님은 값만 한 줄 요약), 준비 수는 시작 줄 안. 대기실에서 누르는 것은 높이 40px(`h-10`) 이상 — 휴대폰 폭을 `Separator`·세로 쌓기로 되돌리지 말 것.
- D-146: 로비(메인) 채팅·색약 모드·메인 헤더 전적 합계 제거. 기본 테마 light. 대기실 참가자는 카드(이 방 게임의 계급·전적 —
  `GET /api/users/{id}/stats` 를 사람마다), 초대 링크는 위쪽 버튼 줄의 버튼 하나. 채팅은 방 안 채팅(`/topic/room/{id}/chat`)만.
- Phase 18(D-74): 메인 입장은 `join-or-reconnect`(멱등) — 나갔다 재입장
  ALREADY_IN_ROOM 버그 제거. `room_leave.lua` 가 빈 방 destroy 시
  `room:{id}:ready` 도 정리. 방 만들기는 버튼+모달. 메인 제목
  "미르보드카페"(**D-145 로 화면의 사이트 이름 전부 제거** — 메인 제목은 보조기기용 `sr-only` "티츄·스컬킹·원카드", 탭·미리보기도 같은 문구), 게임 카드는 요약+외부 위키 "자세히" 링크(*D-374 로 게임 방법 팝업의 "자세한 규칙"으로 옮김*, 위키 URL 클라
  하드코딩, 카탈로그 API 무변경).
- Phase 19(D-75): 서버 STOMP Subscribe/Disconnect 후킹(in-memory
  `WsSessionRegistry`, 단일 인스턴스 전제). WAITING 끊김=즉시 leave(빈 방·
  관전자0 방 즉시 소멸 — **D-134 로 플레이어는 준비 해제 + 유예 뒤 leave**, 관전자는 그대로 즉시). IN_GAME 탈주(명시 '나가기' / 끊김 후
  `mirboard.desertion.grace-seconds` 기본 180s(D-158; D-79 120s, 구 30s) 미복귀)=상대팀 승리로
  매치 종료 + 탈주자 `desert_count`+1·lose+1·ELO−(봇 매치는 1/4 만 — D-299,
  예전 D-71 은 제외). 탈주는 합성 `TichuMatchCompleted` 로 기존 `MatchResultRecorder`
  재사용. 패스 카드 선택 UI 는 `arena-actions` 로 통합(로직 불변).
- D-386(D-81·D-82 폐기): **티츄 판돈(방 단위 테이블 칩 내기) 없음** — 사용자 판단("무의미"). `RoomOption.BETTING`·`RoomChipService`·
  `room:{id}:chips`·`CHIPS_SETTLED`·`GameContext`/`Room`/`TichuMatchCompleted` 의 `stake`·`INVALID_STAKE`·`STAKED_ROOM_NO_BOTS` 를
  모두 걷었다. 옛 클라가 보내는 `stake` 는 모르는 필드라 무시하고, Redis 에 남은 방 해시 `stake`·`:chips` 는 읽지 않는다(방 소멸·TTL).
  다시 만들지 말 것 — 내기를 다시 열려면 새 결정부터.
- D-133: **초대 링크 = 방 주소 그대로**(`/rooms/{id}`). 대기실 "초대 링크"가 공유창 → 복사 → 선택된 입력란, 서버 `GET /rooms/{id}`(공개 HTML,
  `infra.web.RoomPagePreviewController`)가 빌드된 `index.html` 의 `<!--og:start-->`…`<!--og:end-->` 를 그 방의 미리보기로 바꾼다(표식을 지우지 말 것).
  로그인 안 된 친구는 보호 경로가 실은 `state.from` 으로 로그인·게스트·가입 뒤 그 방으로(`safeReturnPath` — 사이트 안 경로만).
  꽉 찬 대기실(봇 자리 포함)·시작된 방은 `join-or-reconnect` 가 지금처럼 관전으로 받고 방 화면 위에 "…관전으로 들어왔어요"(`SpectateNotice`, 탭에서
  한 번). **봇은 사람에게 자리를 비켜 주지 않는다**(기각 — 사람과 할 때는 봇을 없앤다).
- D-134: **대기실 끊김 유예** — 휴대폰 방장이 초대 링크를 카톡으로 보내고 기다려도 방이 남게, WAITING 플레이어 끊김은 준비를 풀고
  (`setReady false`) `WaitingLeaveGraceScheduler`(`deadlines:waiting-leave`, `mirboard.waiting.grace-seconds` 기본 120s) 유예를 건다.
  방 토픽 재구독이면 취소(알림·준비 복원 없음), 만료 때 WAITING·플레이어·라이브 세션 없음일 때만 leave. 같은 방 라이브 세션이 남으면
  아무것도 안 한다(두 탭 중 하나 닫기 — IN_GAME 과 같은 가드). 대기실 화면은 `useRoomMeta` 의 `onResync`(다시 연결·다시 보임·online)로
  `join-or-reconnect` 를 다시 불러 맞춘다(방 없음 → "방이 없어졌어요"). 명시적 '나가기'·IN_GAME 갈래는 그대로.

## 자주 쓰는 명령

### 인프라 (현재 사용 가능)
```bash
# Postgres + Redis 기동
docker compose up -d postgres redis

# Flyway 마이그레이션 적용 (스키마 변경 시마다)
docker compose --profile migrate run --rm flyway

# 스키마 확인
docker compose exec postgres psql -U mirboard -d mirboard -c "\dt"
```

기본 자격증명 (개발 한정): Postgres `mirboard / mirboardpw`, DB `mirboard`, 포트 5432, Redis 비밀번호 없음.

### 서버 (Phase 2a~ 사용 가능)
```bash
./gradlew :server:bootRun
./gradlew :server:test
./gradlew :server:unitTest          # 단위 전부(이름이 IT·IntegrationTest 로 안 끝남, Docker 불필요, ~3m30s) = check.sh rules·CI server-unit (D-360)
./gradlew :server:integrationTest   # 통합만(~10m) = CI server-it. 둘을 합치면 :server:test
./scripts/metrics.sh                # 문서가 인용하는 테스트 수 — README·case-study·implementation-status 를 같은 날 같이 (D-360)
./scripts/check-migrations.sh <base> [head]   # Flyway 새 번호 > base 최대 (D-360 — deploy.yml·PR CI)
./gradlew :server:compileJava -q   # 테스트 없이 빠른 컴파일 확인 (편집 중 점검)
# 커밋 시 pre-commit 훅 check:fast(decisions.md 검사 + 클라 tsc + vitest + 서버 compile)가 자동 게이트.
# CI 는 `docs/**`·루트 `*.md` 만 바뀐 푸시·PR 을 건너뛴다 — 테스트가 그런 파일을 읽으면 paths-ignore 에 `!` 예외(`**/*.md` 금지 — wordtemp 프롬프트).
# 새 마이그레이션/엔티티는 IT 1개(예: AuthFlowIntegrationTest) 기동으로 검증 —
# 풀 컨텍스트가 Flyway 적용 + Hibernate ddl-auto:validate 스키마 대조.
./gradlew :server:test --tests "com.mirboard.domain.lobby.auth.JwtServiceTest" --tests "com.mirboard.domain.lobby.auth.AuthServiceTest"
./gradlew :server:test --tests "com.mirboard.ArchitectureBoundaryTest" --tests "com.mirboard.domain.game.core.GameConfigKeysTest" --tests "com.mirboard.domain.game.core.GameRegistryTest"   # 경계 규칙 ①~④·yml 게임 키·정의 기동 검사 (D-360, Docker 불필요)
./gradlew :server:test --tests "com.mirboard.domain.lobby.room.RoomServiceConcurrencyIT"
./gradlew :server:test --tests "com.mirboard.infra.rest.auth.AuthFlowIntegrationTest"
./gradlew :server:test --tests "com.mirboard.infra.rest.games.GameCatalogIntegrationTest"
./gradlew :server:test --tests "com.mirboard.infra.rest.rooms.RoomControllerIntegrationTest"
./gradlew :server:test --tests "com.mirboard.infra.ws.StompLobbyIntegrationTest"
./gradlew :server:test --tests "com.mirboard.domain.game.tichu.card.*" --tests "com.mirboard.domain.game.tichu.hand.*" --tests "com.mirboard.domain.game.tichu.action.*" --tests "com.mirboard.domain.game.tichu.scoring.*"
./gradlew :server:test --tests "com.mirboard.domain.game.tichu.TichuEngineRoundSimulationTest"
./gradlew :server:test --tests "com.mirboard.domain.game.tichu.TichuGameEngine*Test"   # 포트 어댑터 (D-98)
./gradlew :server:test --tests "com.mirboard.domain.game.tichu.bot.*"       # 티츄 봇 정책·순수 시뮬레이션 (D-118, Docker 불필요)
./gradlew :server:test --tests "com.mirboard.domain.game.skullking.bot.*"   # 스컬킹 봇 정책·규칙 거울·강도 평가 (D-119·D-230, Docker 불필요, ~15s)
MIRBOARD_BOT_EVAL=1 ./gradlew :server:test --rerun --tests "com.mirboard.domain.game.skullking.bot.SkullKingBotEvaluationTest"   # 스컬킹 봇 대형 평가 표 → server/build/skullking-bot-strength.txt (~1m40s)
./gradlew :server:test --tests "com.mirboard.domain.game.onecard.*Test"     # 원카드 엔진·어댑터·봇 (D-127/D-128, Docker 불필요)
./gradlew :server:test --tests "com.mirboard.domain.game.yacht.*"            # 요트 점수 전수·엔진·시뮬레이션·어댑터·봇 (D-181~D-183, Docker 불필요, ~10s)
./gradlew :server:test --tests "com.mirboard.infra.bot.YachtBotMatchSimulationIT"   # 요트 봇 판·차례 전체 타이머·1인 판 무기록 (Docker)
./gradlew :server:test --tests "com.mirboard.domain.game.cloudroute.*"   # 구름항로 엔진·불변식·시뮬레이션·어댑터·봇 강도 + 길이 통계 → server/build/cloudroute-sim-stats.txt (D-211·D-212, 기록기 IT 만 Docker)
./gradlew :server:test --tests "com.mirboard.infra.bot.CloudRouteBotMatchSimulationIT"   # 구름항로 봇 완주 2·3·4인 + 손 놓은 사람 (D-212, Docker, ~40s)
./gradlew :server:test --tests "com.mirboard.domain.game.dambaduk.*"   # 담바둑 엔진·불변식·2·3인 각 2,000판 시뮬레이션·어댑터·봇 + 길이 통계 → server/build/dambaduk-sim-stats.txt (D-276~D-280, 기록기 IT 만 Docker)
MIRBOARD_BOT_EVAL=1 ./gradlew :server:test --rerun --tests "com.mirboard.domain.game.dambaduk.bot.DambadukBotStrengthTest"   # 담바둑 봇 강도 200판 표 → server/build/dambaduk-bot-strength.txt (D-277·D-280)
./gradlew :server:test --tests "com.mirboard.infra.bot.DambadukServerFlowIT" --tests "com.mirboard.infra.ws.DambadukRecorderFailureTest"   # 담바둑 서버 경로(봇 판 완주 2·3인·탈주) + 기록 실패 격리 (D-278, IT 만 Docker)
./gradlew :server:test --tests "com.mirboard.domain.game.wordtemp.*"   # 낱말 온도 엔진·어댑터·은닉·진짜 표(힙 → server/build/wordtemp-heap.txt)·채점기(가짜 모델)·시뮬레이션 (D-315~D-318, 기록기 IT 만 Docker, ~1m30s)
./gradlew :server:test --tests "com.mirboard.infra.bot.WordTempBotMatchSimulationIT" --tests "com.mirboard.infra.ws.WordTempRecorderFailureTest"   # 낱말 온도 서버 경로(봇 3~6인 완주·실시간 채점 전 갈래) + 기록 실패 격리 (IT 만 Docker, ~1m)
./gradlew :server:test --tests "com.mirboard.domain.game.yutmadang.*"   # 윷마당 엔진·카드·퍼징·봇 판 4설정 × 2,000판 통계 → server/build/yutmadang-sim-stats.txt (D-347, 기록기 IT 만 Docker, ~10s)
MIRBOARD_BOT_EVAL=1 ./gradlew :server:test --rerun --tests "com.mirboard.domain.game.yutmadang.*"   # + 시작 카드 실험·봇 강도 표 → server/build/yutmadang-bot-strength.txt (~40s)
./gradlew :server:test --tests "com.mirboard.infra.bot.YutMadangServerFlowIT" --tests "com.mirboard.infra.ws.YutMadangRecorderFailureTest"   # 윷마당 서버 경로(봇 2·4인·2:2 완주·탈주·차례 마감·resync 은닉) + 기록 실패 격리 (D-348, IT 만 Docker, ~25s)
./gradlew :server:test --tests "com.mirboard.infra.bot.EngineTimerSchedulerTest"   # 포트 엔진 타이머 무장·발화 (D-128)
./gradlew :server:test --tests "com.mirboard.infra.bot.TurnRemainingTest"   # resync 남은 턴 시간·재무장을 락 안에서 (D-131)
./gradlew :server:test --tests "com.mirboard.infra.ws.*RecorderFailureTest"   # 매치 기록 실패 격리 3게임 (D-130·D-131)
./gradlew :server:test --tests "com.mirboard.infra.bot.OneCardRaceIT"   # 원카드 경쟁 창 서버 경로 (D-128, Docker)
./gradlew :server:test --tests "com.mirboard.infra.web.*"   # 방 초대 미리보기 렌더러·틀·컨트롤러 + IT 1개 (D-133, IT 만 Docker)
./gradlew :server:test --tests "com.mirboard.infra.ws.WaitingLeaveGraceSchedulerTest" --tests "com.mirboard.infra.ws.RoomDisconnectHandlerTest"   # 대기실 끊김 유예·준비 해제·같은 방 세션 가드 (D-134, Docker 불필요)
./gradlew :server:test --tests "com.mirboard.infra.ws.TichuEventStreamIT"   # 티츄 공개 순번 무구멍 + 플레이당 resync 측정 → server/build/d126-resync-stats.txt (D-126, Docker)
MIRBOARD_BOT_EVAL=1 ./gradlew :server:test --rerun --tests "com.mirboard.domain.game.tichu.bot.HeuristicBotEvaluationTest"   # 티츄 봇 대형 평가 (~1m30s)
./gradlew :server:test --tests "com.mirboard.domain.game.tichu.DealingLifecycleTest" --tests "com.mirboard.domain.game.tichu.persistence.TichuMatchStateTest" --tests "com.mirboard.domain.game.tichu.lifecycle.TichuRoundStarterIT"
./gradlew :server:test --tests "com.mirboard.infra.ws.GameStompControllerIntegrationTest"
./gradlew :server:test --tests "com.mirboard.infra.rest.rooms.RoomResyncIntegrationTest"
./gradlew :server:test --tests "com.mirboard.domain.game.tichu.persistence.MatchResultRecorderIT"
```
통합 테스트는 Docker 가 떠 있어야 함 (Testcontainers 가 PostgreSQL 16 컨테이너를 띄움).

### 클라이언트 (Phase 4d~ 사용 가능)
```bash
# 처음 한 번
npm --prefix client install

# 개발 서버 (Vite, 기본 포트 5173, /api 와 /ws 는 8080 으로 proxy)
npm --prefix client run dev

# 타입 체크 + 프로덕션 빌드
npm --prefix client run build

# 단위 테스트 (Vitest + jsdom)
npm --prefix client run test

# 화면 자동 점검 (Playwright, D-142) — 서버·클라를 띄워 둔 채. 다른 곳은 E2E_BASE_URL
npm --prefix client run e2e
npm --prefix client run test -- authStore   # 특정 테스트만
npm --prefix client run test -- onecard     # 원카드 게임판·스토어·튜토리얼 (D-129)
npm --prefix client run test -- yacht       # 요트 게임판·스토어·튜토리얼·CSS 네임스페이스
npm --prefix client run test -- yutmadang   # 윷마당 스토어·소리 표·튜토리얼·CSS 네임스페이스 (D-350)
E2E_YUTMADANG=1 npm --prefix client run e2e -- yutmadang --project=phone   # 윷마당 한 판(약 1분이라 선택 실행 — 게임판이 뜨는지는 practice e2e 가 늘 본다)
```

## STOMP envelope 규약 (자주 참조됨)

```json
{ "eventId": "uuid", "seq": 42, "type": "PLAYED", "ts": 1715600000000,
  "payload": { ... } }
```

목적지는 게임별로 갈리지 않는다 — 서버가 방의 `gameType` 으로 역직렬화 타입을 고른다(D-98).
**이벤트 type 문자열은 게임 간 재사용된다**(`TURN_CHANGED` 등) — 토픽이 방 단위이고 방이
게임을 하나만 가지므로 충돌이 없다.

**비공개 이벤트는 순번을 쓰지 않는다 (D-126)** — `GameEvent.sequenced()` 기본값이 `!isPrivate()`(D-365 — `privateSeat()` 만 선언하면 된다, `isPrivate()` 는 `@JsonIgnore`).
`seq` 는 클라가 공개 토픽에서 구멍을 찾는 기준이라, 비공개 이벤트가 쓰면 다른 클라에게 다음 공개
이벤트가 항상 구멍이 된다(티츄는 카드를 낼 때마다 전원 resync 했다). 스컬킹만 `SkullKingEvent` 가 true 로 고정(브로드캐스터가 타입마다 한 번 WARN). 공개 상태가 바뀌면 **반드시 공개 이벤트로** 알릴 것 — resync 가 우연히 고쳐 주는 것에 기대지
말 것(소원 해제가 그랬다 → `WISH_CLEARED`). resync 는 방 액션 락 안에서 상태·`eventSeq` 를 함께 읽는다.
D-131 — 남은 턴 시간(`turnRemainingMs`)도 같은 락 안에서 읽으므로 진행 경로는 다음 턴 데드라인 재무장(`onTurnAdvanced`)을
락을 풀기 전에 한다(실패는 잡아 ERROR — 봇 스케줄은 해제 뒤 그대로).
D-329 — 방이 IN_GAME 이 됐다는 알림(`RoomChangedEvent`)은 `RoomService.onGameStart` 가 `GameStartingEvent`(판 상태 저장)
**뒤에** 낸다 — 방을 IN_GAME 으로 만드는 새 길도 이 함수를 거칠 것(먼저 알리면 첫 resync 가 404). 시작기가 판 상태 저장 전에 던지면 방을 FINISHED 로 돌려 알리고
예외를 다시 던진다(저장 뒤의 실패는 ERROR 만 — 판은 산다. D-364 — 인원 밖도 warn 후 return 이 아니라 `IllegalStateException`). 클라 `useStompRoom` 은
`RESYNC_NOT_AVAILABLE` 을 잠시 뒤 다시 묻고, 스냅샷이 기준점을 세우기 전의 순번 있는 이벤트는 적용하지 않는다(resync 를 청한다).

- 서버 → 클라 공개 `/topic/room/{roomId}`
  - 티츄: `PLAYED`, `PASSED`, `TURN_CHANGED`, `TRICK_TAKEN`, `TICHU_DECLARED`, `WISH_MADE`, `WISH_CLEARED`(D-126), `ROUND_ENDED`, `MATCH_ENDED` 등
  - 스컬킹(D-102): `BIDDING_STARTED`, `BID_SUBMITTED`(값 없음), `BIDS_REVEALED`, `PLAYING_STARTED`, `CARD_PLAYED`, `TURN_CHANGED`, `TRICK_TAKEN`, `ROUND_ENDED`, `SEAT_DESERTED`, `MATCH_ENDED`
  - 원카드(D-128·D-129, D-131 공개): `MATCH_STARTED`(타입만 정의 — 시작 때 발행하지 않는다, 시작 상태는 resync 로), `CARD_PLAYED`, `CARDS_DRAWN`(장수만), `PILE_RESHUFFLED`, `TURN_CHANGED`, `RACE_OPENED`, `RACE_RESOLVED`, `PLAYER_ELIMINATED`, `MATCH_ENDED` — payload 는 결과값
  - 요트(D-181~D-183): `TURN_CHANGED`(차례 전체 `turnSeconds`), `ROUND_STARTED`(D-202 동시 진행 — 방 옵션 `TURN_MODE`, 라운드마다 모두 같이·제한은 라운드 전체), `DICE_HELD`, `DICE_ROLLED`(서버 계산 후보 점수 `candidates`), `SCORED`(`auto` = 만기 자동 기록), `PLAYER_ELIMINATED`, `MATCH_ENDED` — 전부 공개·결과값, 비공개 뷰 없음(`privateHand` null). `DICE_SHAKING`(D-268 — 컵 흔드는 중, 포트 ⑧ 미리보기라 **순번 없음**·resync 에 없음)
  - 담바둑(D-278): `STONE_PLACED`, `STONE_MOVED`(`path`·`wall`·`jump`), `TURN_CHANGED`(서버 계산 `options`·`territory`), `TURN_SKIPPED`, `SEAT_OUT`, `MATCH_ENDED` — 전부 공개·결과값, 비공개 뷰 없음
- 서버 → 클라 비공개 `/user/queue/room/{roomId}`
  - 티츄: `HAND_DEALT`, `CARDS_RECEIVED`, `ERROR`
  - 스컬킹: `HAND_DEALT`, `ERROR`
  - 원카드: `HAND_UPDATED`(손패 전체 + `handVersion`, 순번 없음 — D-129), `ERROR` — `HAND_DEALT` 는 타입만 정의돼 시작 때 보내지 않는다(시작 손패는 resync 의 `privateHand`)
  - 요트: `ERROR` 만(인프라가 거절 예외 코드로 — 엔진의 비공개 이벤트 0종)
  - 담바둑: `ERROR` 만
- 클라 → 서버 `/app/room/{roomId}/action`
  - 티츄: `DECLARE_GRAND_TICHU`, `DECLARE_TICHU`, `READY`, `PASS_CARDS`, `PLAY_CARD`(마작 포함 시 `wishRank` 동봉, D-109), `PASS_TRICK`, `GIVE_DRAGON_TRICK`
  - 스컬킹: `PLACE_BID`, `PLAY_CARD`(티그리스는 `declaredAs`)
  - 원카드: `PLAY_CARD`(7 은 `declaredSuit`), `DRAW`, `CALL_ONE_CARD`·`CATCH`(`raceId`). 봇 누름·창 만료는 서버의 엔진 타이머(D-128)
  - 요트: `ROLL`(`held?`), `HOLD`(`held`), `SCORE`(`category`). 차례 만기 자동 기록은 서버의 엔진 타이머(D-183). 미리보기 `/app/room/{id}/preview` 로 `SHAKE`(`shaking`, D-268 — 액션 아님)
  - 담바둑: `PLACE_STONE`(`kind`·`x`·`y`), `MOVE_STONE`(`stoneId`·`path`·`wall`·`jump`) — 옮김과 담이 한 액션이라 인프라 턴 데드라인이 그대로 차례 제한

전체 카탈로그: `docs/stomp-protocol.md`.

## Redis 키 / 원자성

- `room:{id}` (HASH), `room:{id}:players` (LIST), `room:{id}:ready` (SET, Phase 16#2), `room:{id}:state` (JSON), `room:{id}:hand:{userId}` (JSON, 서버만), `room:{id}:seq` (INCR), `room:{id}:lock` (SET NX EX 2s).
- 방 입장/퇴장은 **Lua 스크립트로 원자화** — capacity 위반 0건 보장이 Phase 2 검증 기준.
- Phase 16(#2): 게임 시작은 `room_ready.lua`(정원+전원 ready 시에만 WAITING→IN_GAME 원자 전이, 중복 start 0건 — D-143 뒤로는 봇과 연습 내부용) 또는 D-136·D-143 `room_start_now.lua`(친구와 하기의 방장 시작 — 최소 인원 이상이면 정원을 현재 인원으로 줄이고 전이, 준비 조건 없음) 둘뿐. `room_join.lua` 의 capacity 자동시작 제거.
- 액션 처리는 `room:{id}:lock` 으로 직렬화.

전체 표: `docs/redis-keys.md`.

## Plan / Memory / 이력관리 워크플로우

본 프로젝트는 초기 설계 변경이 잦아 추적을 형식화한다. 미래 Claude 세션은 아래 규칙을 따른다.

### 플랜 파일 — canonical 은 프로젝트 내부

- **단일 진실 공급원**: `docs/plans/mvp-roadmap.md` (그 외 새 플랜이 생기면 `docs/plans/` 아래 의미 있는 이름으로 추가).
- Plan Mode 가 자동 생성하는 `%USERPROFILE%\.claude\plans\*.md` 는 **임시 스크래치 패드** — 그대로 두면 다음 세션이 헷갈리므로, `ExitPlanMode` 직후 변경분을 `docs/plans/` 의 canonical 파일에 동기화한다.
- 새 Plan Mode 세션 시작 시 먼저 `docs/plans/mvp-roadmap.md` 를 읽고 현 상태를 파악한 뒤 스크래치에서 작업.
- 끝난 작업서(`*-tasks.md`)는 `docs/plans/archive/` 로 옮긴다(D-360 — 이력, 검색 기본 제외, 보려면 `rg -uu`·git).

### Plan 모드를 쓰는 시점

- **Phase 전환 직전** (Phase N 완료 → N+1 진입).
- **설계 변경**: `docs/*.md` 또는 스키마(`V1__init.sql`) 수정을 동반하는 작업.
- **새 게임 도메인 추가** (`domain.game.{newgame}` 신설).
- **번복**: 이미 docs/CLAUDE.md/플랜에 적힌 결정을 뒤집어야 할 때.

단순 typo/한 줄 수정은 Plan 모드 불필요.

### Task 추적 (TaskCreate)

- 3개 이상의 명확한 단계가 보이는 작업은 **반드시 TaskCreate 로 분해**한다.
- 단계 시작 시 `in_progress`, 끝나는 즉시 `completed` (배치 처리 금지). 막혔으면 `in_progress` 유지 + 차단 사유를 새 task로 추가.

### Memory 사용 정책

- **저장 안 함**: docs/CLAUDE.md/README/decisions.md/플랜에 이미 적힌 모든 사실. 코드/git 으로 도출 가능한 사실.
- **사용자 메모리(user)**: 응답 스타일, 한국어 선호, 보고 톤 등의 개인 선호가 명확히 드러날 때.
- **피드백 메모리(feedback)**: 사용자가 명시적으로 교정하거나 비표준 접근을 승인했을 때 (이유와 함께).
- **프로젝트 메모리(project)**: 마감, 진행 중인 Phase 상태, 의사결정 백로그 등 docs로 만들기 애매한 휘발성 컨텍스트.

### 이력 관리 (Decision Log) — 단순 포맷

- 위치: `docs/decisions.md`.
- 형식: `## D-NN (YYYY-MM-DD) — 제목` + **짧은 문단(2~4문장)**. "무엇/왜" 가 한 문단에 같이.
- 번복/폐기는 항목 끝에 `*폐기 → D-XX*` 또는 `*변경 → D-XX*` 한 줄 추가 (삭제 금지).
- ID 는 단조 증가 (D-01, D-02, ...) — 범위를 `docs/decision-reservations.md` 에 먼저 예약(D-360). 코드 작업 **전에** 항목을 먼저 추가.
- decisions.md 는 `merge=union`(로컬 git 병합만) — 같은 D 번호·충돌 표식은 `./scripts/check.sh decisions`(pre-commit·CI `docs.yml`)가 막지만, **같은 옛 줄을 양쪽이 고치면 두 줄이 다 남으니**(예: 같은 항목에 `*변경 → D-XX*` 각자) 병합 뒤 diff 를 볼 것.

### 작업 체크리스트 (설계 변경 동반 시)

1. `docs/decisions.md` 에 새 항목 추가 (또는 기존 항목에 폐기/변경 마커).
2. 영향받는 `docs/*.md` / `CLAUDE.md` / `README.md` / `docs/plans/*.md` 갱신.
3. (해당 시) 스키마/코드 변경.
4. TaskList 정리 (완료/폐기), 사용자에게 변경 요약 보고.

## 기타 운영 메모

- 한국어 사용자 — 응답/주석/문서는 한국어로 작성.
- 환경: macOS (`/Users/yupchang/Developer/mirboard`). 셸은 zsh, Bash 작업디렉토리는 호출 간 유지되므로 `npm --prefix client` 등은 repo 루트 절대경로에서 실행.
- 라우트 가드(ProtectedRoute)가 읽는 시작 상태는 `main.tsx` 에서 **렌더 전 동기** 복원(`init()`/`loadFromStorage()`) — useEffect 복원은 첫 렌더에서 `/login` 으로 튕기는 레이스. zustand 토글 스토어(theme/cardAnim/auth) 공통.
- Phase 1 산출물(`docs/*.md`, `V1__init.sql`)을 변경하려면 그 자체가 설계 변경. 코드보다 먼저 docs를 고치고 사용자 승인을 받을 것.
