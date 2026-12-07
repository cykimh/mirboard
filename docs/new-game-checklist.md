# 새 게임 체크리스트

새 게임을 붙일 때 **게임 폴더 밖에서** 고치는 곳의 정본이다(D-360). 계획서(`docs/plans/{game}.md`)는 이 표를 옮겨 적지 말고 링크한다.

- 근거: 구름항로·씨앗포·담바둑·별자리 수판·낱말 온도 S3 커밋과 윷마당 S2·S3 브랜치가 실제로 고친 파일(2026-12 main 기준).
- 마지막 칸은 **빠뜨렸을 때 무엇이 잡는가**다. 테스트 이름이 있으면 그 테스트가 빨개진다. **테스트 없음**이면 사람이 챙겨야 한다 — 리뷰 때 이 줄들을 먼저 본다.
- "(새로 씀)"은 그 게임이 직접 만드는 테스트다. 쓰지 않으면 그 줄도 테스트 없음이 된다.
- 이 표에 없는 공용 파일을 고쳤다면 같은 PR 에서 여기에 한 줄 더한다. 검사 테스트가 생겨 사람이 챙길 일이 없어지면 그 줄을 "잡음"으로 바꾸거나 지운다.

## 고치지 않는 곳

서버 REST/WS 컨트롤러·스케줄러·브로드캐스터·로비, `domain.game.core`·`domain.game.scoring`, 클라 `useStompRoom`·허브·대기실은 게임 이름을 모른다
(서버 `ArchitectureBoundaryTest`·클라 `features/sharedBoundary.test` 가 지킨다 — 아래 "단계마다 완료 조건").
카탈로그·방 만들기·인게임 디스패치·봇·타임아웃·resync 는 `GameDefinition` Bean 하나로 저절로 붙는다(D-98·D-102). 여기를 고쳐야 한다면 그것은
새 게임 작업이 아니라 설계 변경이다 — D 번호와 `docs/game-port.md` 를 먼저 고친다(아래 "포트·방 옵션을 넓힐 때").

## S0 룰·설계

| 파일 | 무엇을 | 빠뜨리면 무엇이 잡나 |
| --- | --- | --- |
| `docs/rules-{game}.md` | 룰 정본(서버 계산·은닉할 정보·시간 초과 수) | **테스트 없음** |
| `docs/plans/{game}.md` | 설계·단계·위험. 이 체크리스트 링크 한 줄 | **테스트 없음** |
| `docs/decisions.md` | 단계별 D 번호(관제가 정한 예약 범위 안에서) | **테스트 없음** |

## S1 순수 엔진

게임 폴더(`server/.../domain/game/{game}/`) 안에서 끝난다 — 공용 파일 0.

| 파일 | 무엇을 | 빠뜨리면 무엇이 잡나 |
| --- | --- | --- |
| 시뮬레이션·봇 강도 테스트 | 기본 `./gradlew :server:test` 에서 클래스당 CI 기준 10초 안. 큰 판 수는 `MIRBOARD_BOT_EVAL=1` 같은 환경 변수 게이트 뒤로 | **테스트 없음** — CI 서버 잡(30분 타임아웃)만 느려진다 |

## S2 서버 연결

| 파일 | 무엇을 | 빠뜨리면 무엇이 잡나 |
| --- | --- | --- |
| `domain/game/{game}/{Game}GameDefinition.java` | `@Component`, `ID`, 상태 `@Value("${mirboard.{game}.status:DISABLED}")` — 공개(S4) 전까지 `DISABLED`(카탈로그에서 빠진다) | `{Game}GameDefinitionTest`(새로 씀 — `DambadukGameDefinitionTest` 의 "두 곳 기본값" 꼴로 `@Value` 와 `application.yml` 을 대조). 정의 정합성(id 대문자 스네이크·인원 범위·기본 인원·기본 턴 ∈ 선택지·옵션 조합마다 시작 인원 ≤ 정원)은 `GameRegistry` 기동 검사가 잡는다 — 어기면 어느 컨텍스트 테스트든 기동이 멈춘다(D-360) |
| `server/src/main/resources/application.yml` | `mirboard.{game}.status: ${MIRBOARD_{GAME}_STATUS:DISABLED}` — 들여쓰기는 다른 게임 블록과 같게 | 위 정의 테스트(yml 을 읽으므로 들여쓰기가 틀리면 키를 못 찾는다). 그 테스트가 없으면 **테스트 없음**. 게임 설정 키를 더 두면 `mirboard.{game}:` 블록 아래에 — 다른 블록에 들어가 아무도 안 읽는 키는 `GameConfigKeysTest` 가 잡는다(D-360) |
| 포트 어댑터 `{Game}GameEngine` + 순수 엔진 | 2계층(D-98). 봇은 `botAction` override(D-118), 미리보기 ⑧은 필요할 때만(D-229). 비공개 이벤트는 `privateSeat()` 만 — 순번 없음·JSON 의 `"private"` 빼기는 포트 기본값(D-365). 봇 수가 실패하면 인프라가 `botFallbackAction`(기본 `timeoutAction`)을 한 번 둔다 — 시간 초과 수를 세어 벌을 주는 게임은 보통 수로 override(D-365) | 컴파일 + 게임 폴더 테스트. 비공개인데 순번을 쓰면 브로드캐스터 WARN |
| `lifecycle/{Game}RoundStarter.java` | `GameStartingEvent` 리스너로 판 상태 저장. 인원 밖이면 건너뛰지 말고 `IllegalStateException`(D-364 — `RoomService` 가 방을 FINISHED 로 정리) | 서버 경로 IT(새로 씀 — 아래). 없으면 **테스트 없음**(시작해도 판 상태가 생기지 않는다) |
| `persistence/{Game}MatchRecorder.java` | `docs/game-port.md` "매치 기록기 계약" 1~3(배율은 `RatedMatchPolicy`, 증감은 `record` 한 곳) | `infra/ws/{Game}RecorderFailureTest`(새로 씀 — 기록 실패가 진행 경로로 새지 않음). **이 테스트 파일 자체를 빠뜨리면 테스트 없음** — 별자리 수판이 지금 없다 |
| `db/migration/V{N}__{game}.sql` | 번호는 전역이다 — 병렬 작업과 겹치면 관제가 병합 순서대로 파일 이름만 고친다(V18 머리 주석). 매치 표 이름은 `…_match_results`·`…_match_participants` 로 끝나게(참가자 표가 `users` 를 가리킨다) | 아무 IT 기동(Flyway 적용 + `ddl-auto: validate`). 표 이름 규칙을 지키면 회원 초기화(`ops/db/reset-members.sql`)가 저절로 지운다. 규칙 밖 이름이면 **테스트 없음**(운영자가 초기화할 때 FK 로 멈추고 롤백) |
| 매치 밖 용도로 `users` 를 가리키는 새 표(신고·역할 같은) | `ops/db/reset-members.sql` 에 `DELETE` 한 줄 + `UserRepository.findExpiredGuestIds` 에 `NOT EXISTS` | **테스트 없음**(`GuestAccountSweeperIT` 는 기존 표만 본다) |
| `HeadToHeadSource` | 상대 전적 — 정의를 만드는 S2 부터 필요(DISABLED 도 검사 대상). `gameType()` 은 정의의 `ID` 상수 | `GameCatalogIntegrationTest`(등록된 게임마다 정확히 하나 — 상대 전적이 뜻 없는 게임은 테스트 안 예외 목록에 이유와 함께). `gameType` 오타는 `HeadToHeadService` 기동 검사(D-360) |
| 선택 빈 `BestScoreSource`·`GameFeedbackSource` | 개인 최고 점수·운영자 신고 조회(쓰는 게임만). `gameType()` 은 정의의 `ID` 상수 | 빠뜨리는 것은 **테스트 없음**(그 화면에 이 게임만 안 나온다). `BestScoreSource` 의 `gameType` 오타는 `BestScoreService` 기동 검사(D-360) |
| `test/.../core/GameEnginePreviewDefaultTest.java` | 새 어댑터를 손 목록에 — 미리보기를 안 쓰면 첫 목록, 쓰면 둘째 목록 | **테스트 없음**(빠뜨리면 이 게임의 미리보기 옵트인 검사만 빠진다) |
| `test/.../infra/bot/{Game}ServerFlowIT`(또는 `…BotMatchSimulationIT`) | 봇 판 완주·탈주·차례 마감·resync(새로 씀) | — |
| 문서 | `docs/stomp-protocol.md`(이벤트·액션·비공개 큐), `docs/redis-keys.md`(`room:{id}:state` 모양·새 키 — 없으면 "새 키 없음"), `docs/deploy.md`("게임 공개 상태" 표에 `MIRBOARD_{GAME}_STATUS` 한 줄 — 게임별 절을 새로 만들지 않는다, D-364), `CLAUDE.md`(테스트 명령 한 줄) | **테스트 없음** |

## S3 클라

| 파일 | 무엇을 | 빠뜨리면 무엇이 잡나 |
| --- | --- | --- |
| `client/src/pages/gameTables.ts` | `imports` 표에 `import('@/features/{game}/{Game}Table')` + `export const {Game}Table = boardLazy(…)` 한 줄(정적 import 금지 D-141, 오류 경계 D-360) | `gameTables.test` — 게임 폴더(`*RoomSink.ts` 가 있는 `features/*`)마다 동적 import·export 는 `boardLazy`. 카탈로그에 뜨는 게임(DISABLED 아님)이면 `games/registryCompleteness.test` 도 |
| `client/src/pages/RoomPage.tsx` | `gameTables` import, `BOARD_HELD_GAMES` 집합, 게임판 삼항 한 줄 | **테스트 없음** — 집합에 없으면 티츄 게임판, 집합에만 있고 삼항에 없으면 스컬킹 게임판이 뜬다(`RoomPage.test` 는 몇 게임만 본다). 공개(S4) 뒤 practice e2e 에 이 게임 줄이 있으면 그것이 잡는다 |
| `client/src/features/tutorial/gameTutorials.ts` | `GAME_TUTORIAL_LOADERS` 한 줄 — `{ID}: () => import('@/features/{game}/tutorial/{game}Tutorial').then((m) => m.{GAME}_TUTORIAL)`(튜토리얼은 `features/{game}/tutorial`, 정적 import 금지 D-363 — `gameTutorials.test` 가 꼴을 본다) | `games/registryCompleteness.test` — 서버 상태 기본값이 DISABLED 가 아니게 되는 순간(S4) 잡는다. DISABLED 동안은 **테스트 없음** |
| `client/src/components/GameIcon.tsx` + `GameIcon.test.tsx` 의 `GAMES` | 아이콘 그림 + 테스트 손 목록 | 그림만 넣으면 `GameIcon.test` 가 잡는다. 둘 다 빠뜨리면 `games/registryCompleteness.test` 가 공개(S4) 때 잡는다(DISABLED 동안은 기본 아이콘) |
| `client/src/styles/parts/NN-{game}-table.css` | 새 part — 번호는 다른 part 와 겹치지 않게, 접두 `.xx-` 전용, 폭 미디어 0개, 스코프에서 `box-sizing` 명시, `font-family` 금지 | `{game}CssNamespace.test.ts`(새로 씀) |
| `client/src/styles/index.css` | `@import` 한 줄 — `17-responsive.css` 앞(17 은 계속 마지막) | 위 namespace 테스트의 import 단정(새로 씀) — **존재와 순서를 같이**: 앞 part `> -1`, 앞 part < 새 part < 17(`dambadukCssNamespace`·`wordtempCssNamespace` 꼴). `indexOf(새) < indexOf(17)` 만 쓰면 import 가 없을 때 -1 이라 늘 통과한다. 그 단정이 없으면 **테스트 없음**(스타일이 안 붙는다) |
| `client/src/styles/cssSources.ts` | `{game}CssSource` 한 줄(테스트 전용) | namespace 테스트가 import 하므로 `tsc` |
| `client/src/styles/parts/17-responsive.css` | `.xx-` 폭 블록, 동작 줄이기는 `:root:not(.motion-forced)` 로 시작하고 바로 뒤에 같은 규칙의 `:root.motion-off` 짝(D-291) | 짝·접두는 `motionForced.test`(모든 CSS 를 훑는다). 폭 블록을 빠뜨리는 것은 **테스트 없음**(390×844 스크린샷으로 본다) |
| `client/src/features/sound/tableSfx.ts` + `tableSfx.test.ts` 의 `ALL_CUES` | 새 소리가 필요할 때만: `TableCue` 유니온 + `RECIPES`(D-271 톤). 이벤트 → 소리 표는 게임 폴더의 `{game}Sfx.ts` | 유니온 ↔ `RECIPES` 짝은 `tsc`. `ALL_CUES` 는 손 목록이라 **테스트 없음** |
| 게임판 루트(게임 폴더) — 공용 계약 | `ErrorNotice`·`ReconnectBanner`(D-269), 턴 제한이 있으면 멈춘 차례 복구 `components/game/turnClock.useStaleTurnRecovery`(D-360), `features/notify/useTurnTitleAlert(myTurn)`(D-332 병합 뒤 — 2026-12-03 main 에는 아직 없다), sink 는 모듈 상수·메서드마다 `getState()`(D-103) | `ErrorNotice`·`ReconnectBanner` 는 `pages/boardContract.test`(게임판 루트 = `gameTables` 의 동적 import). 나머지는 **테스트 없음** |
| 게임판 판 밖 꼴(게임 폴더) — B2 공용 부품(D-375) | 머리 줄 배지는 `.gm-badge`(게임 이름 `GameHeaderTitle`·관전 `SpectatingBadge`, ⋮ 메뉴 `triggerClassName="gm-badge"`), 판 끝 결과 카드는 `components/game/MatchEndCard`(제목 `matchEndTitle`, 색은 `--game-end-*` 변수만), 결과 없이 끝난 방은 `GameEndedNote`, 판 밖 결과·안내·패널 버튼은 `.game-btn`(판 안 손맛 버튼은 게임 꼴) — 게임별 배지·카드 틀·버튼 꼴을 새로 만들지 말 것 | 머리 줄은 `components/game/GameHeaderBadges.test`, 결과 카드·안내는 `components/game/MatchEndCard.test` 의 게임 목록(새 게임 줄을 넣을 것 — 넣지 않으면 **테스트 없음**) |
| `client/src/features/lobby/gameWiki.ts` | 바깥 위키 문서가 있는 기존 게임만(독창 게임은 해당 없음) | **테스트 없음** |
| `client/src/features/lobby/gameGroups.ts` | 메인 게임 소개 묶음 `GAME_GROUPS` 한 곳에 id 한 줄(D-361 — 가볍게 한 판·머리 쓰는 판·눈치와 팀전). 아직 다듬는 중이면 `UNRELEASED`("미출시", D-366)에 | 빠뜨려도 메인 "새로 나온 게임" 묶음(미출시 앞)에 뜬다(**테스트 없음**). 서버가 공개하지 않은 게임(`status` ≠ AVAILABLE)은 표와 무관하게 미출시 묶음. 서버에 없는 id(오타)는 `games/registryCompleteness.test` |
| `client/src/types/{game}.ts` | 공개 뷰·이벤트·액션 타입(새 파일) | `tsc` |
| `client/e2e/{game}.e2e.ts` | 봇 판 끝까지(새로 씀). 스크린샷 도구 `.mjs` 는 선택 | — |
| 문서 | `docs/stomp-protocol.md`(클라가 읽는 payload 가 바뀌면), `CLAUDE.md`(part 번호·클라 테스트 명령) | **테스트 없음** |

## S4 공개 준비

| 파일 | 무엇을 | 빠뜨리면 무엇이 잡나 |
| --- | --- | --- |
| `{Game}GameDefinition.java` + `application.yml` | 상태 기본값 `DISABLED` → `AVAILABLE`(두 곳 같이) | `{Game}GameDefinitionTest` |
| 카탈로그 IT 셋 — `GameCatalogIntegrationTest`·`OneCardClosedIntegrationTest`·`OnlyOneCardOpenIntegrationTest` | 고칠 곳 없음 — `games[N]` 위치가 아니라 레지스트리 순서·id 로 본다(D-360). 게임별 값은 `{Game}GameDefinitionTest` 에 둔다 | — |
| `client/e2e/practice.e2e.ts` 의 `GAMES` | `{ id, name, board }` 한 줄 | 같은 파일의 "서버 카탈로그의 공개 게임이 이 파일의 GAMES 표와 같다"(CI e2e — 카탈로그 AVAILABLE ↔ 표, D-360) |
| `docs/deploy.md` | "게임 공개 상태" 표의 그 게임 줄 기본값(`DISABLED` → `AVAILABLE`, 되돌리기는 `COMING_SOON`) | **테스트 없음** |
| `docs/implementation-status.md`·`README.md`·`docs/case-study-multi-game.md` | 게임 표 한 줄, 테스트 수·코드 규모 수치는 case-study 부록 (6)·(8) 명령으로 같은 날 한꺼번에(D-105) | **테스트 없음** |
| `CLAUDE.md` | 프로젝트 현황 줄(게임 목록·되돌리기 손잡이) | **테스트 없음** |
| `docs/api.md` | 카탈로그·REST 응답 필드가 바뀌었을 때만 | **테스트 없음** |
| `ops/db/reset-members.sql` | 고칠 곳 없음 — 매치 표를 이름 규칙으로 찾는다(S2 의 표 이름 규칙만 지키면) | — |

## 포트·방 옵션을 넓힐 때

새 게임 작업이 아니라 설계 변경이다. D 번호를 먼저 쓰고 같은 PR 에서 문서를 고친다.

| 파일 | 무엇을 | 빠뜨리면 무엇이 잡나 |
| --- | --- | --- |
| `domain/game/core/GameEngine.java`·`GameDefinition.java` | 기본 구현이 지금 동작인 확장만(옵트인) | 다른 게임 테스트 |
| `domain/game/core/RoomOption.java` + `client/src/features/lobby/RoomSettingsPanel.tsx`(+test) | 새 방 옵션(게임이 `supportedRoomOptions()` 로 선언, D-106) | `RoomSettingsPanel.test`(새로 씀) |
| `client/src/types/api.ts` 의 `RoomOption` 유니언 | 새 방 옵션 값 한 줄(별자리 수판 `DIFFICULTY`, D-283) | `tsc`(패널·게임판이 그 값을 쓸 때) |
| `GameDefinition` 에 카탈로그 필드 추가 → `infra/rest/games/GameCatalogController`(DTO) + `client/src/types/api.ts`(`GameSummary`) + `docs/api.md` | 별자리 수판 `turnLimitLabel`·`turnLimitZeroLabel`(D-286) | DTO 누락은 `GameCatalogIntegrationTest` 가 그 필드를 단정할 때만 잡는다. `GameSummary` 는 화면이 쓰면 `tsc`, `docs/api.md` 는 **테스트 없음** |
| `docs/game-port.md`·`docs/api.md` | 포트·카탈로그 계약 | **테스트 없음** |

## 단계마다 완료 조건

- `./scripts/check.sh fast` 통과(pre-commit 훅이 같은 것을 돈다)와 CI 녹색.
- 경계 — 테스트가 잡는다(D-360). 서버 `ArchitectureBoundaryTest`: ① 게임 패키지는 그 게임 밖에서 참조 0 ② 게임끼리 0 ③ `domain.game`→`infra` 0
  ④ 게임 이름(패키지명·`ID` 상수·`displayName()` 한글 이름)을 게임 패키지 밖 코드의 문자열·식별자에 쓰지 않음(주석 제외, 허용 목록은 테스트 안).
  클라 `features/sharedBoundary.test`: 공용 파일(테스트 제외)은 게임 폴더를 import 하지 않음(예외 `gameTables.ts`·`gameTutorials.ts`).
- 테스트가 보지 않는 **짧은 이름**(한글 이름의 한 글자 — 윷마당이면 `윷`, 영문 줄임말)만 아래 grep 으로 본다(`{짧은 이름}` 자리).
  **코드 줄 기준**이다 — 마지막 `grep -v` 가 줄 전체가 주석인 줄(`*`·`//`·`/*` 로 시작)을 뺀다. 코드 뒤 꼬리 주석은 걸린다.

  ```bash
  # 서버: 인프라·로비·core·scoring 코드에 짧은 이름이 없다 → 0건(주석 줄 제외)
  grep -rniE '{짧은 이름}' server/src/main/java/com/mirboard/infra \
    server/src/main/java/com/mirboard/domain/lobby server/src/main/java/com/mirboard/domain/game/core \
    server/src/main/java/com/mirboard/domain/game/scoring \
    | grep -vE '^[^:]+:([0-9]+:)?[[:space:]]*(\*|//|/\*)'
  ```
