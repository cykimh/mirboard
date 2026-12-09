# Mirboard REST API 명세

본 문서는 로비/인증/방 관리/재접속에 대한 REST 엔드포인트 계약이다. 인게임 실시간
이벤트는 STOMP 채널에서 처리되며 `docs/stomp-protocol.md` 를 참조한다.

> 정본(계약). 2026-07-30 컨트롤러 전수 대조로 정합화(T0) — 응답 형태는 서버 record
> 및 클라 `types/api.ts`·`types/tichu.ts` 미러와 1:1 이다. 코드생성기가 없어 미러가
> 수동이므로, 계약 변경은 **서버 DTO + 클라 타입 + 본 문서를 같은 커밋**으로 처리한다
> (`docs/plans/parallel-tracks.md` 직렬화 지점 4).

## 공통

- Base path: `/api`
- Content-Type: `application/json; charset=UTF-8`
- 인증: `Authorization: Bearer <accessToken>` (JWT, HS256, 12h)
- 시각: 응답의 모든 timestamp는 `epochMillis` (number) — 클라가 로케일 변환.

### 에러 응답 (공통)
```json
{
  "error": {
    "code": "ROOM_FULL",
    "message": "Room capacity exceeded",
    "details": { "roomId": "8f1e..." }
  }
}
```
대표 코드: `INVALID_INPUT`, `UNAUTHORIZED`, `FORBIDDEN`, `NOT_FOUND`,
`USERNAME_TAKEN`, `BAD_CREDENTIALS`, `ROOM_FULL`, `ROOM_NOT_FOUND`,
`ALREADY_IN_ROOM`, `NOT_IN_ROOM`, `GAME_ALREADY_STARTED`,
`GAME_NOT_AVAILABLE`, `RESYNC_NOT_AVAILABLE`,
`TOO_MANY_REQUESTS` (429, 레이트리밋 초과), `ACCOUNT_LOCKED` (423, 로그인 실패 누적 잠금) *(D-84)*,
`GUEST_FORBIDDEN` (403, 게스트 금지 행위), `GUEST_DISABLED` (403, 게스트 생성 꺼짐),
`GUEST_UNAVAILABLE` (503, 게스트 일일 상한) *(D-117)*.

429 응답의 `Retry-After` 는 그 버킷의 **윈도 길이(초)** 다 *(D-117 — 예전엔 고정 60)*. 예:
`auth` 60, `guest` 86400.

---

## 인증

### POST `/api/auth/register`
회원가입. 개인정보는 username/password 외 일체 받지 않는다.

요청
```json
{ "username": "철수", "password": "s3cret-pass" }
```
- `username`(화면 이름 "별명", D-149): `^[가-힣A-Za-z0-9]{2,10}$` — 한글(완성형)·영문·숫자 2~10자. 서버가 NFC 로 맞춰 저장·조회(로그인도 같다).
- `password`: 4~64자(D-156 — 문자 종류 제한 없음)

응답 `201`
```json
{ "userId": 17, "username": "철수" }
```

에러: `USERNAME_TAKEN`, `INVALID_INPUT`.

### POST `/api/auth/login`
요청
```json
{ "username": "철수", "password": "s3cret-pass" }
```
응답 `200`
```json
{
  "accessToken": "eyJhbGciOi...",
  "tokenType": "Bearer",
  "expiresAt": 1715600000000,
  "user": { "userId": 17, "username": "철수", "guest": false }
}
```
`user.guest` *(D-117, 가산)* — 게스트 계정이면 `true`(아래 `/api/auth/guest`). 로그인은 언제나 `false`.

에러: `BAD_CREDENTIALS`, `ACCOUNT_LOCKED` (423 — 실패 누적 잠금, D-84),
`TOO_MANY_REQUESTS` (429 — IP 레이트리밋 초과, D-84),
`ACCOUNT_SUSPENDED` (403 — 어드민 정지, D-86).

### POST `/api/auth/guest` *(D-117 — 가입 없는 체험)*
인증 불필요. 방문자마다 **일회용 게스트 계정**(`users` 행 1개)을 만들고 로그인 응답을 바로
준다. 공유 데모 계정(D-105)을 대체한다 — 같은 userId 를 여러 사람이 쓰면 좌석 탈취·손패
유출이 생기기 때문이다.

요청: `Content-Type: application/json` **필수**, 본문은 `{}` 이거나 비어 있다(읽지 않음).
그 밖의 Content-Type 은 `415`. JSON 을 요구하는 이유는 크로스사이트 simple request(text/plain
폼 전송)를 막고 브라우저가 프리플라이트를 하게 해 CORS 화이트리스트(D-83)에 걸리게 하려는 것.

응답 `201` — 로그인과 같은 형태
```json
{
  "accessToken": "eyJhbGciOi...",
  "tokenType": "Bearer",
  "expiresAt": 1715600000000,
  "user": { "userId": 812, "username": "guest-k7m2xq9p", "guest": true }
}
```
- 게스트는 컬럼이 아니라 **규약**으로 식별한다(`users` 화이트리스트 불변, D-02):
  username `guest-[a-hjkmnp-z2-9]{8}` (하이픈은 가입 정책 밖이라 위조 불가) + 로그인 불가
  해시 + `is_bot=false`. 같은 username 으로 로그인은 항상 `401 BAD_CREDENTIALS`.
- 토큰은 12h. 게스트는 비밀번호가 없으므로 로그아웃·만료 뒤 같은 신원으로 돌아올 수 없다.
- 게스트 제한: 비밀번호 변경·아바타 업로드/삭제 `403 GUEST_FORBIDDEN`, 랭킹 제외, **게스트 본인의 레이팅은 저장하지 않는다**(늘 1000 —
  승패·탈주는 기록). 게스트가 낀 매치도 가입한 사람의 ELO 는 사람끼리 판처럼 움직인다(D-299 덧붙임 — 봇이 낀 매치는 1/4 만). 채팅은 정회원과 같다.
- 한 판도 끝내지 않은 게스트 행은 48h 뒤 서버가 지운다(끝낸 게스트는 전적 보존 때문에 남음).

에러:
- `TOO_MANY_REQUESTS` (429) — IP(IPv6 는 /64) 당 하루 10회(`guest` 버킷). `Retry-After: 86400`.
  토큰을 실어도 IP 키다.
- `GUEST_UNAVAILABLE` (503) — UTC 하루 전역 상한(기본 200) 소진, 또는 상한을 판정할 수 없음
  (Redis 장애 — fail-closed). `Retry-After` = 다음 UTC 자정까지 남은 초.
- `GUEST_DISABLED` (403) — 운영 킬스위치(`MIRBOARD_GUEST_ENABLED=false`).

### GET `/api/me`
응답 `200`
```json
{ "userId": 17, "username": "철수", "winCount": 3, "loseCount": 4, "admin": false }
```
> D-265: `admin` 은 `admin_roles` 등록 여부다. 클라가 관리 화면(게임 음성) 버튼을 보일지 정하는 데만 쓴다 —
> 권한 판정은 `/api/admin/**` 가 매 요청 한다.
>
> D-82: 내기 칩은 계정에 두지 않는다(방 단위 테이블 칩 — `room:{id}:chips`). `/api/me`
> 응답에 칩 잔액 없음.
>
> D-115: `winCount`/`loseCount` 는 **전 게임 합**이다. 게임별 값은
> `GET /api/users/{userId}/stats` 의 `games[]`.

### PUT `/api/me/password` *(D-85 — 본인 비밀번호 변경, D-304 — 현재 비밀번호를 묻지 않는다)*
요청 (인증 필요)
```json
{ "newPassword": "new-pass-12" }
```
`PasswordPolicy`(4~64자, D-156) 검증 → BCrypt 재해시 후 `users.password_hash` 갱신. 로그인한 본인(Bearer)이면
현재 비밀번호 없이 바꾼다(D-304 — 옛 클라가 보내는 `currentPassword` 는 무시). **스키마 무변경**. 응답 `204`.
변경 후 기존 발급 JWT 는 만료(12h)까지 유지된다(D-85).
에러: `INVALID_INPUT` (400 — 새 비번 정책 위반), `GUEST_FORBIDDEN` (403 — 게스트 계정, D-117).

---

## 게임 카탈로그 (Game Hub)

### GET `/api/games`
로그인 후 Game Hub 화면에서 표시할 보드게임 목록. 진실 공급원은 서버의
`GameRegistry` 빈. 신규 게임은 백엔드에 `GameDefinition` Bean 추가만으로 자동 노출.

응답 `200`
```json
{
  "games": [
    {
      "id": "SKULL_KING",
      "displayName": "스컬킹",
      "shortDescription": "2~8인 트릭테이킹. 매 라운드 자기 승수를 예측한다.",
      "minPlayers": 2,
      "maxPlayers": 8,
      "status": "AVAILABLE",
      "supportedRoomOptions": [],
      "defaultPlayers": 8,
      "defaultTurnSeconds": 0,
      "turnSecondsChoices": [0, 30, 60, 90],
      "playerCounts": [2, 3, 4, 5, 6, 7, 8]
    },
    {
      "id": "OMOK",
      "displayName": "오목",
      "shortDescription": "19×19 바둑판에 다섯 개를 먼저 잇는다. 1:1 이나 2:2 팀전(같은 팀이 같은 색을 번갈아), 렌주 금수를 고를 수 있다.",
      "minPlayers": 2,
      "maxPlayers": 4,
      "status": "AVAILABLE",
      "supportedRoomOptions": ["TEAM_MODE", "OMOK_RULE", "BOT_LEVEL"],
      "defaultPlayers": 2,
      "defaultTurnSeconds": 30,
      "turnSecondsChoices": [0, 15, 30, 60],
      "roomOptionChoices": [
        { "option": "TEAM_MODE", "values": ["SOLO", "TEAMS_2V2"], "defaultValue": "SOLO" },
        { "option": "OMOK_RULE", "values": ["RENJU", "DOUBLE_THREE_ONLY", "FREESTYLE"], "defaultValue": "RENJU" },
        { "option": "BOT_LEVEL", "values": ["EASY", "NORMAL", "HARD"], "defaultValue": "NORMAL" }
      ],
      "playerCounts": [2, 4]
    },
    {
      "id": "YACHT",
      "displayName": "요트",
      "shortDescription": "1~4인 주사위 게임. 주사위 5개를 세 번까지 굴려 12칸 점수표를 채운다.",
      "minPlayers": 1,
      "maxPlayers": 4,
      "status": "AVAILABLE",
      "supportedRoomOptions": [],
      "defaultPlayers": 4,
      "defaultTurnSeconds": 45,
      "turnSecondsChoices": [0, 20, 30, 45, 60],
      "playerCounts": [1, 2, 3, 4]
    },
    {
      "id": "ONE_CARD",
      "displayName": "원카드",
      "shortDescription": "2~6인 손패 털기. 공격을 쌓아 넘기고, 한 장 남으면 누구보다 먼저 \"원카드!\"를 외친다.",
      "minPlayers": 2,
      "maxPlayers": 6,
      "status": "AVAILABLE",
      "supportedRoomOptions": [],
      "defaultPlayers": 4,
      "defaultTurnSeconds": 30,
      "turnSecondsChoices": [0, 5, 10, 20, 30],
      "playerCounts": [2, 3, 4, 5, 6]
    },
    {
      "id": "TICHU",
      "displayName": "티츄",
      "shortDescription": "4인 파트너 카드 게임. 56장 덱과 4장의 특수카드.",
      "minPlayers": 4,
      "maxPlayers": 4,
      "status": "AVAILABLE",
      "supportedRoomOptions": ["TARGET_SCORE", "TEAMS", "BETTING"],
      "defaultPlayers": 4,
      "defaultTurnSeconds": 0,
      "turnSecondsChoices": [0, 30, 60, 90],
      "roomOptionChoices": [],
      "playerCounts": [4]
    }
  ]
}
```
- D-176 — `roomOptionChoices` 는 게임이 선언한 **값을 가진 방 옵션**(`TEAM_MODE`·`OMOK_RULE`·`BOT_LEVEL`·D-215 `MATCH_LENGTH`·D-202 `TURN_MODE`)의 선택지와 기본값이다
  (`[{ "option": "TEAM_MODE", "values": ["SOLO", "TEAMS_2V2"], "defaultValue": "SOLO" }]`, enum 선언 순서). 세 게임은 빈 배열이다.
  대기실은 이것만 보고 설정 줄을 그린다. 방의 값은 Room 의 `options`.
- D-196 — `playerCounts` 는 **할 수 있는 인원**(오름차순, 중복 없음)이다. 게임이 선언한 맵 옵션의 값 조합마다 시작 인원(`playersToStart`)~정원
  (`capacityFor`)을 모은 합집합이라, 모드가 정원을 정하는 오목은 `[2, 4]`(3명 없음)이고 맵 옵션이 없는 게임은 `minPlayers..maxPlayers` 그대로다.
  메인 게임 카드가 이것으로 "2~4인"(이어짐)·"2·4인"(끊김)을 고른다. `minPlayers`·`maxPlayers` 는 그대로 남는다(가산 필드).
- D-154 — `turnSecondsChoices` 는 방 만들기의 턴 제한 선택지(초, 0 = 끔)를 게임이 선언한 것이다. 서버는 선택지 밖 값을 거절하지 않는다(화면 목록).
- D-286 — `turnLimitLabel`·`turnLimitZeroLabel` 은 대기실 턴 제한 줄의 이름과 값 0 의 이름이다(게임 선언, 기본 `"턴 제한"`·`"끔"`).
  별자리 수판은 `"퍼즐 제한"`·`"자동"`(0 = 난이도별 권장 제한). 위 예시에는 생략했다 — 모든 게임이 싣는다.
- `status` 값: `AVAILABLE` (플레이 가능) / `COMING_SOON` (UI에서 비활성화 표시) /
  `DISABLED` (응답에서 제외).
- 정렬: `AVAILABLE` 우선, 그 안에서 displayName 가나다 순 — 네 게임이 모두 공개면(D-131·D-200) 스컬킹·요트·원카드·티츄(운영은 D-168 로 티츄·스컬킹이 `COMING_SOON` 이라 요트·원카드 뒤). 요트는 처음으로 `minPlayers` 1 — 방장 혼자 "1명으로 시작"할 수 있다(D-181, 1인 판은 승패·전적 없음 — 총점만 개인 최고 점수로, D-201).
- `supportedRoomOptions`(D-106): 이 게임이 **실제로 쓰는** 방 설정. 값은
  `TARGET_SCORE`·`TEAMS`·`BETTING` 이고 enum 선언 순서로 정렬된다. 방 만들기 UI 와
  대기실은 여기 있는 것만 노출하고, 서버도 같은 집합으로 검증한다
  (`UNSUPPORTED_ROOM_OPTION`). **기본은 빈 배열** — 게임이 선언하지 않으면 안 쓰는
  것이므로, 새 게임은 아무것도 안 써도 무관한 설정이 화면에 뜨지 않는다.
  모든 게임에 통하는 설정(방 이름·`capacity`·`turnSeconds`·`fillWithBots`)은 여기
  들어가지 않는다.
- `defaultPlayers`·`defaultTurnSeconds`(D-130): 방 만들기 모달의 **처음 선택**(사용자는 바꿀 수 있다). 게임이
  선언하며(`GameDefinition.defaultPlayers()`·`defaultTurnSeconds()`) 기본은 `maxPlayers`·`0`(끔) — 티츄·스컬킹은
  지금까지와 같다. 원카드만 4명·30초다. **D-131 — 방 만들기에서 `capacity`·`turnSeconds` 를 생략해도 서버가 이 값을
  쓴다**(아래 방 만들기) — 모달의 처음 선택과 생략한 요청이 같은 방을 연다.

### GET `/api/games/{gameId}`
단일 게임 상세. 응답은 위 항목 형식과 동일하되 룰 요약 등 추가 필드가 들어갈 수 있다
(MVP에서는 카탈로그와 동일 페이로드).

에러: 404 `GAME_NOT_AVAILABLE` — 등록되지 않았거나 `DISABLED` 인 gameId.

---

## 방 (Lobby)

### GET `/api/rooms`
쿼리:
- `gameType` (선택, 미지정 시 모든 게임 — 일반적으로 클라이언트는 항상 명시).
- `status` (선택, 기본 `WAITING`).
  - `WAITING` — 대기 중인 방(`rooms:open`).
  - `IN_GAME` — **게임 중인 방**(D-298, `rooms:playing`, 시작한 순서). 메인의 [관전] 목록용이다. 봇과 연습 방(`fillWithBots`)은
    들어 있지 않다. 방 키가 만료됐거나 이미 IN_GAME 이 아닌 항목은 서버가 걸러 낸다. D-298 배포 전에 시작된 방은 없다.
  - `FINISHED` — 늘 빈 목록.

`gameType` 값은 `GameRegistry` 에 등록된 ID여야 하며, 미등록 값이면 `INVALID_INPUT`
응답.

응답 `200` — `{ "rooms": Room[] }`.

**`Room` 형태** (서버 `Room` record 전체 — 목록·상세·join·ready 등 Room 을 돌려주는
모든 응답이 동일):
```json
{
  "roomId": "8f1e...",
  "name": "티츄 한 판",
  "gameType": "TICHU",
  "hostId": 17,
  "status": "WAITING",
  "capacity": 4,
  "playerCount": 2,
  "playerIds": [17, 18],
  "spectatorIds": [],
  "teamPolicy": "SEQUENTIAL",
  "createdAt": 1715599900000,
  "fillWithBots": false,
  "botSeats": [],
  "targetScore": 1000,
  "turnSeconds": 0,
  "stake": 0,
  "readyUserIds": [],
  "raceButtonSize": "MEDIUM",
  "raceButtonVisibility": "NORMAL"
}
```
- `raceButtonSize`(D-161) 는 원카드 "원카드!/잡기!" 버튼 크기다. 방 설정이고 원카드 외 게임에서는 늘 `MEDIUM` 이다.
- `raceButtonVisibility`(D-165) 는 같은 버튼의 찾기 난이도다. `NORMAL`·`HARD`(60%)·`VERY_HARD`(35%) 중 하나이고, 원카드 외 게임에서는 늘 `NORMAL` 이다.
- 좌석(seat)은 `playerIds` 의 인덱스다 — STOMP 이벤트의 `seat` 와 같은 축.
- `botSeats` 는 `playerIds` 인덱스 기준 봇 좌석(D-50).

### POST `/api/rooms`
요청
```json
{ "name": "티츄 한 판", "gameType": "TICHU", "stake": 100 }
```
- `gameType` 은 `GameRegistry` 에 등록되고 `status==AVAILABLE` 인 ID여야 한다.
- 선택: `teamPolicy`, `fillWithBots`, `targetScore`, `turnSeconds`, `stake`(D-81),
  `capacity`(D-99).
- **`fillWithBots`(D-136 — 봇과 연습)**: `true` 면 **연습 방**이다 — 방장 + 봇으로 정원을 채우고 방장 준비까지 서버가 넣어
  **응답 방이 이미 `IN_GAME`**(대기실·초대 없음), `rooms:open`(대기 중인 방 목록)에 한 번도 오르지 않는다. 관전은 막지 않는다.
  `false`(기본)면 대기실이 있는 방이다. **D-174** — 클라는 더 이상 `fillWithBots` 를 보내지 않는다(방 종류 선택 없음). 봇은 대기실에서
  방장이 `POST /api/rooms/{roomId}/bots` 로 앉힌다. `fillWithBots` 는 API 호환으로만 남는다.
- `capacity`(D-99): 방 인원. **생략하면 게임 선언 `defaultPlayers`**(D-131 — 카탈로그와 같은 값, 티츄 4·스컬킹 8·원카드 4. 예전
  생략 기본 `maxPlayers` 와는 원카드만 다르다). 게임이 정한
  `minPlayers() <= capacity <= maxPlayers()` 를 벗어나면 `INVALID_CAPACITY`. 인원이
  고정된 게임(티츄는 `min=max=4`)은 그 값 하나만 통과하므로 사실상 생략과 동일하다 —
  클라는 `minPlayers === maxPlayers` 인 게임에서 이 필드를 아예 보내지 않는다.
  `fillWithBots` 의 좌석 채우기도 확정된 `capacity` 를 따른다(봇 풀 8명 — 스컬킹 8인 연습은 방장 + 봇 7).
- `turnSeconds`(Phase 13D): 개인 턴 제한(초, 0=끔). **생략하면 게임 선언 `defaultTurnSeconds`**(D-131 — 티츄·스컬킹 0,
  원카드 30). 턴 제한이 있는 방의 resync 는 지금 턴의 남은 시간을 싣는다(`turnRemainingMs`, 아래 resync).
- `stake`(D-81): 판돈(가상 칩). 허용값 `{0,10,50,100,500}`(기본 0=내기 없음). 생성 시
  고정·불변. **stake>0 이면 `fillWithBots` 불가**(봇=무한 잔액 → 칩 파밍 방지).
- **게임별 옵션 게이팅(D-106)**: `targetScore`·`stake` 는 게임의 `supportedRoomOptions`
  에 그 옵션이 있을 때만 쓸 수 있다. 없는데 **기본값이 아닌 값**(`targetScore != 1000`,
  `stake != 0`)을 보내면 `UNSUPPORTED_ROOM_OPTION`. 기본값은 통과한다 — 옛 클라가 늘
  `targetScore:1000` 을 보냈고 그 방은 정상이기 때문. D-106 이후 클라는 미지원 옵션을
  아예 생략한다.
- **`teamPolicy` 는 게이팅 대상이 아니다**(D-106 정정). 이름과 달리 실체는 **좌석 순서
  정책**이고 게임을 가리지 않는다 — `RANDOM` 은 게임 시작 직전 좌석을 섞을 뿐이라
  개인전에서도 유효하다(좌석 순서 = 턴 순서). `TEAMS` 는 클라 라벨("팀 배정" vs
  "좌석 순서")만 가른다.

응답 `201` — Room (위 형식과 동일, 본인이 host로 자동 join 됨).
에러: `GAME_NOT_AVAILABLE` 404 (gameType 미등록 또는 COMING_SOON/DISABLED 상태 — `OneCardClosedIntegrationTest`),
`INVALID_CAPACITY` (게임 허용 인원 범위 밖 — `details` 에 `capacity`/`minPlayers`/
`maxPlayers`), `INVALID_STAKE` (허용값 외 판돈), `STAKED_ROOM_NO_BOTS` (판돈 방 + 봇
동시 요청), `UNSUPPORTED_ROOM_OPTION` (게임이 안 쓰는 방 설정 — `TARGET_SCORE`/`BETTING`
둘뿐, `details` 에 `gameType`/`option`, D-106).

### POST `/api/rooms/{roomId}/join`
응답 `200` — Room 갱신본. D-137 — 관전자가 부르면(대기실의 [자리에 앉기]) 같은 원자 구간에서 관전자 목록에서도 빠진다(플레이어·관전자
이중 소속 없음).
에러: `ROOM_FULL`, `ROOM_NOT_FOUND`, `ALREADY_IN_ROOM`, `GAME_ALREADY_STARTED`, `KICKED_FROM_ROOM`(403 — D-290, 방장이 방금 내보낸 사람.
`join-or-reconnect`·`spectate` 도 같다).

### ~~POST `/api/rooms/{roomId}/rematch`~~ *(D-82 → D-153 폐기)*
'한 판 더'(리매치)는 없앴다. 사람만의 방은 매치가 정상으로 끝나면 서버가 방을 **WAITING** 으로 돌린다(정원 = 게임 최대 인원, 준비
비움, 관전자를 들어온 순서대로 빈자리에 자동 착석, 방 목록 재등록 — `room_return_waiting.lua`). 다음 판은 방장의
`POST /api/rooms/{roomId}/start`(D-143). 탈주 종료·강제 종료는 그대로 FINISHED(D-174 — 봇이 낀 방도 정상 종료면 대기실로). 봇과 연습(`fillWithBots`) 방은 FINISHED. 방 칩은 이어진다.

성공 시 서버는 `/topic/lobby/rooms` 로 `ROOM_UPDATED` 브로드캐스트.

> **Phase 16(#2)**: join 은 더 이상 정원 도달로 게임을 시작하지 않는다. **D-143**: 친구와 하기 방의 시작은 방장의
> `/start` 뿐이다. **D-161**: 대기실에 [준비]가 돌아왔지만 표시만 한다 — `/ready` 의 전원 준비 시작은 봇과 연습 방(`fillWithBots`)에서만 일어난다.

### POST `/api/rooms/{roomId}/ready` *(Phase 16 #2)*
대기실 준비 토글. body `{ "ready": true|false }`. 응답 `200` — Room 갱신본
(`readyUserIds` 포함). 좌석에 앉은 플레이어만 호출 가능. 정원이 모두 모이고
전원 ready(봇은 join 시 서버가 자동 ready) 가 되면 서버가 원자적으로
WAITING→IN_GAME 전이 + 게임 시작. 에러: `ROOM_NOT_FOUND`,
`GAME_ALREADY_STARTED`(이미 시작/종료), `NOT_IN_ROOM`(미착석), `GAME_NOT_AVAILABLE`(404 — D-364, `ready:true` 인데 게임이 `DISABLED`. 준비 풀기는 막지 않는다). **D-161**: 정원+전원 준비로 시작하는 것은 봇과 연습 방(`fillWithBots`)뿐이다
(`room_ready.lua` 가 방 해시를 본다). 친구 방의 준비는 대기실 표시만 하고(손님의 [준비]/[준비 취소]) 시작은 늘 방장의 `/start` 다.

### PUT `/api/rooms/{roomId}/settings` *(D-161 — 대기실 게임 설정, 방장 전용)*
친구 방 대기실에서 방장이 게임 설정을 바꾼다. **부분 갱신** — 보낸 항목만 바꾼다.
```json
{ "turnSeconds": 10, "targetScore": 500, "stake": 100, "raceButtonSize": "LARGE", "raceButtonVisibility": "HARD",
  "options": { "TEAM_MODE": "TEAMS_2V2" }, "capacity": 4 }
```
- `capacity`(D-290) 는 최대 인원(정원)이다. 범위는 게임이 지금 방 옵션으로 정한 시작 인원~정원(`playersToStart`~`capacityFor`)이고 Room
  응답의 `minCapacity`·`maxCapacity` 가 그 범위다(둘이 같으면 고를 것이 없다 — 티츄·오목). 범위 밖은 `INVALID_CAPACITY`(400), 지금 앉은
  인원(봇 포함)보다 작으면 `TOO_MANY_PLAYERS`(409 — 봇을 저절로 빼지 않는다). `options` 와 같이 보내면 바뀐 뒤 옵션의 범위로 본다. 바꾼
  정원은 곧바로 방 목록·입장(`ROOM_FULL`)·`join-or-reconnect` 의 관전 판정에 닿고, 시작이 현재 인원으로 줄였다가(D-143) 판이 끝나 대기실로
  돌아올 때 이 값으로 되돌아온다(`lobbyCapacity`).
- D-290 — `options` 가 정원 범위를 바꾸는데 `capacity` 를 같이 보내지 않으면: 게임 정원이 달라지면 그 정원으로(D-176), 시작 인원만 올라
  지금 정원이 범위 아래가 되면 새 시작 인원으로 끌어올린다(씨앗포 정원 2 → 2:2 팀전이면 4).
- `turnSeconds` 는 0~600 이다. 화면 선택지는 게임이 선언한 `turnSecondsChoices` 다.
- `targetScore` 는 100~10000 이고 `TARGET_SCORE` 게임만 쓴다.
- `stake` 는 허용값 `{0,10,50,100,500}` 이고 `BETTING` 게임만 쓴다. 봇 방이면 0 만 된다.
- `raceButtonSize` 는 `SMALL`·`MEDIUM`·`LARGE` 이고 `RACE_BUTTON_SIZE` 게임(원카드)만 쓴다.
- `raceButtonVisibility`(D-165) 는 `NORMAL`·`HARD`·`VERY_HARD` 이고 `RACE_BUTTON_VISIBILITY` 게임(원카드)만 쓴다.
- 게임이 안 쓰는 항목을 보내면 값과 상관없이 `UNSUPPORTED_ROOM_OPTION` 이다. 만들 때와 달리 기본값도 통과하지 않는다.
- `options`(D-176) 는 값을 가진 방 옵션 이름 → 값이고 적은 것만 바꾼다. 게임이 선언한 옵션만 받는다 — 선언하지 않은 옵션은 기본값이면 무시,
  아니면 `UNSUPPORTED_ROOM_OPTION`. 모르는 이름·허용값 밖(카탈로그 `roomOptionChoices`)·자기 필드가 있는 옵션(`TARGET_SCORE` 등)은
  `INVALID_ROOM_SETTING`(details `setting` = `options.<NAME>`).
- 바꾼 옵션으로 게임의 정원(`capacityFor`)이 달라지면 `capacity` 도 같이 바뀐다(예: 1:1 → 2:2 면 2 → 4). 지금 앉은 인원이 새 정원보다 많으면
  `TOO_MANY_PLAYERS`(409, details `capacity` = 바꾸려던 정원, 메시지 "N명만 남기고 바꿔 주세요") — 방장이 [봇 빼기] 등으로 줄인 뒤 바꾼다. 준비 표시는 풀지 않는다.
- `room_update_settings.lua` 가 WAITING 확인과 쓰기를 한 번에 한다. 성공하면 방 메타 갱신(`ROOM_UPDATED`)으로 다른 사람 화면도 바뀐다.

응답 `200` — 갱신된 Room. 에러는 아래와 같다.
- `NOT_HOST`(403)
- `GAME_ALREADY_STARTED`(409)
- `UNSUPPORTED_ROOM_OPTION`·`INVALID_STAKE`·`INVALID_ROOM_SETTING`(400 — details `setting`)
- `INVALID_CAPACITY`(400 — D-290, details `capacity`·`minPlayers`·`maxPlayers` = 허용 범위)
- `TOO_MANY_PLAYERS`(409 — D-176·D-290, details `roomId`·`capacity`)
- `ROOM_NOT_FOUND`

### POST `/api/rooms/{roomId}/start-countdown` *(D-333 — 시작 카운트다운 알림, 방장 전용)*

방장이 [N명으로 시작]을 누르면 화면이 먼저 이것을 부른다 — `/start` 와 같은 확인(방장 `NOT_HOST`·대기실 `GAME_ALREADY_STARTED`·최소 인원
`NOT_ENOUGH_PLAYERS`)만 하고 **상태를 바꾸지 않은 채** 방 메타 토픽에 `ROOM_START_COUNTDOWN{roomId, seconds:3}` 을 낸다(204). 방 안 모두가
3·2·1 을 보고, 카운트다운이 끝나면 방장 화면이 `/start` 를 부른다(그 사이 누가 나가면 그때 인원·규칙으로 시작하거나 거절된다).

### POST `/api/rooms/{roomId}/start` *(D-136·D-143 — 방장 시작, 방장 전용)*
친구와 하기 대기실의 유일한 시작. 조건: 방장, WAITING, 사람이 게임 `minPlayers` 이상(D-176 — 정확히는 방 옵션에 따른
`playersToStart(options)`, 기본 `minPlayers`. 오목 2:2 처럼 정원과 같으면 정확히 그 인원) — **준비는 조건이 아니고 정원이 다 찼어도 이 길로
시작한다**(D-143, 티츄 포함). `room_start_now.lua` 가 정원을 현재 인원으로 줄이고 WAITING→IN_GAME 을 한 번에 한다(`ZREM rooms:open`) — 이후는
전원 준비로 시작할 때와 같다(좌석 섞기·게임 시작). 친구와 하기의 정원은 처음에 게임 최대 인원이다(클라가 `capacity=maxPlayers`).
응답 `200` — 시작된 Room(`capacity` = 인원). 에러: `NOT_HOST`(403), `GAME_ALREADY_STARTED`(409), `NOT_ENOUGH_PLAYERS`(409, details
`minPlayers`), `NOT_IN_ROOM`, `ROOM_NOT_FOUND`, `GAME_NOT_AVAILABLE`(404 — 게임이 `DISABLED`, `/start-countdown` 도 같다. D-364). (`PLAYERS_NOT_READY`·`ROOM_ALREADY_FULL` 은 D-143 에서 없앴다.)
전이 뒤 판 시작(게임 시작 리스너)이 판 상태를 저장하기 전에 실패하면 코드 없는 `500` 이고 방은 그때 FINISHED 로 정리돼 다시 시작할 수 없다(D-364, `/ready` 의 시작도 같다). 판 상태를 저장한 뒤의 실패(봇 예약·턴 재무장)는 ERROR 로그만 남고 판은 그대로 시작된다.

### POST `/api/rooms/{roomId}/bots?count=N` *(D-174·D-290 — 봇 앉히기, 방장 전용)*
대기실(WAITING)에 봇을 `count` 명 앉힌다 — 화면의 [봇 추가]는 `count=1`. `count` 를 생략하면 예전처럼 정원까지 채운다. 이미 앉은 봇은 그대로
두고 다른 봇을 고른다. 봇은 준비 표시를 하지 않고(준비는 사람만 센다), 시작은 그대로 방장의 `/start` 다. 방장·WAITING·판돈 0·정원 확인과
앉히기는 `room_bot_add.lua` 한 번이라 정원을 넘지 않는다(남은 자리가 `count` 보다 적으면 그만큼만).
응답 `200` — 갱신된 Room(`botSeats` 포함). 에러: `NOT_HOST`(403), `GAME_ALREADY_STARTED`(409), `STAKED_ROOM_NO_BOTS`(400 — 판돈 방),
`ROOM_FULL`(409 — `count` 를 줬는데 한 명도 못 앉힘. 생략했으면 오류 없이 그대로), `INVALID_ROOM_SETTING`(400 — `count` < 1), `ROOM_NOT_FOUND`.

### DELETE `/api/rooms/{roomId}/bots/{userId}` *(D-290 — 봇 하나 빼기, 방장 전용)*
대기실의 그 봇만 뺀다(다른 좌석 순서는 그대로). 방장·WAITING 확인과 좌석 빼기는 `room_remove_member.lua` 한 번이다.
응답 `200` — 갱신된 Room. 에러: `NOT_HOST`(403), `GAME_ALREADY_STARTED`(409), `NOT_IN_ROOM`(409 — 봇이 아니거나 앉아 있지 않음),
`ROOM_NOT_FOUND`.

### DELETE `/api/rooms/{roomId}/bots` *(D-174 — 봇 모두 빼기, 방장 전용)*
대기실의 봇을 모두 뺀다(사람 좌석 순서는 그대로). 봇이 없으면 아무것도 하지 않는다. D-290 뒤로 화면은 쓰지 않는다(봇 카드의 [✕]로 하나씩).
응답 `200` — 갱신된 Room. 에러: `NOT_HOST`(403), `GAME_ALREADY_STARTED`(409), `ROOM_NOT_FOUND`.

> **D-174 — 봇이 있는 대기실의 나가기.** 사람이 나가 봇만 남으면 방을 없앤다(`ROOM_REMOVED`). 방장이 나가면 방장은 남은 **사람** 중 가장
> 앞 좌석에게 넘어간다(봇 방장 없음). 봇이 낀 판도 정상 종료면 대기실로 돌아간다(봇 자리 유지 — D-153 의 FINISHED 예외를 없앴다).

### POST `/api/rooms/{roomId}/join-or-reconnect` *(Phase 8A)*
직접 링크 진입 시나리오. 본인 상태에 따라 자동 분기:
- `JOINED` — WAITING 방 + 빈 자리 있을 때 새로 입장.
- `RECONNECTED` — 이미 본인이 `playerIds` 에 있음 (Redis 변경 없음, 좌석 보존).
- `SPECTATING` — IN_GAME 방에 들어왔거나 capacity 가 찬 경우 자동 관전.

D-133 — 방을 읽은 뒤(빈자리 있음) 실제로 앉기 전에 마지막 자리가 차거나 게임이 시작되면 `ROOM_FULL`·`GAME_ALREADY_STARTED`(409)가 관전으로
바뀌지 않고 그대로 나간다 — 클라 방 화면은 "자리가 없어요 — 관전할까요?" 패널. 같은 사람의 동시 이중 요청(두 탭)은 늦은 쪽도 `ALREADY_IN_ROOM`
대신 `RECONNECTED` 다.

응답 `200`
```json
{ "mode": "JOINED" | "RECONNECTED" | "SPECTATING", "room": { ... } }
```
D-290 — 쿼리 `auto=true` 는 사용자가 누르지 않은 입장(방 화면의 재동기화 — 다시 연결·다시 보임)이다. 이 방에서 강퇴된 기록이 있고 그 뒤
스스로 다시 들어온 적이 없으면 `KICKED_FROM_ROOM`(403)으로 거절한다(금지 60초가 지났어도 — 소켓이 끊긴 사이 강퇴된 사람을 조용히 다시 앉히지
않게). 이미 앉아 있거나 관전 중이면 `auto` 와 상관없이 평소대로 답한다.

에러: `ROOM_NOT_FOUND`, `KICKED_FROM_ROOM`(403 — 금지 60초 안, 또는 `auto=true` 에 강퇴 기록), `ROOM_FULL`·`GAME_ALREADY_STARTED`(위 경합). 손패 노출 방지 차원에서 비-참여자는 절대 player 로 흡수되지 않음.

### GET `/api/users/{userId}/stats` *(Phase 8D, 통합 레이팅 D-305)*
통합 레이팅 + 파생 tier + 게임별 전적 반환. 식별 정보 (email/phone 등) 노출 0건 — D-02
schema constraint 유지.

응답 `200`
```json
{
  "userId": 17,
  "username": "alice",
  "winCount": 5,
  "loseCount": 3,
  "rating": 1126,
  "tier": "GOLD_STAR",
  "desertCount": 1,
  "games": [
    { "gameType": "TICHU", "rating": 1120, "tier": "GOLD_STAR",
      "winCount": 5, "loseCount": 3, "desertCount": 1 },
    { "gameType": "SKULL_KING", "rating": 985, "tier": "GOLD_STAR",
      "winCount": 0, "loseCount": 2, "desertCount": 0, "bestScore": null },
    { "gameType": "YACHT", "rating": 1000, "tier": "GOLD_STAR",
      "winCount": 0, "loseCount": 0, "desertCount": 0, "bestScore": 231 }
  ],
  "fixedTier": null
}
```

**D-305 — 계급은 통합 레이팅 하나다.** 최상위 `rating` 은 **통합 레이팅**(모든 게임의 판이 움직인다 — 저장소
`user_game_stats` 의 `game_type='*'` 행, 한 판도 안 했거나 게스트면 1000), 최상위 `tier` 는 그 계급이다. 계급을 그릴 때는
이 `tier` 하나를 쓴다. `games[].tier` 도 같은 통합 계급이고(게임마다 다르지 않다), `games[].rating` 은 그 게임에서 얻고 잃은
점수가 쌓인 **기록용** 값이라 계급에 쓰지 않는다.

**D-115 — 전적(승·패·탈주)은 게임별이다.** `games[]` 는 한 판이라도 한 게임만 싣는다(통합 행 `'*'` 는 싣지 않는다).
최상위 `winCount`·`loseCount`·`desertCount` 는 D-115 이전 클라 호환용으로 **TICHU 값**을 그대로 둔다(안 해 봤으면 0).

**D-201 — `bestScore`**: 개인 최고 점수. 점수를 겨루는 게임(`BestScoreSource` 를 둔 게임 — 지금은 요트)만 값이 있고 나머지·기록 없음·게스트·봇은
`null`. 요트는 혼자 끝까지 친 판(`yacht_solo_scores`)과 탈주 없이 끝까지 친 여럿 판의 총점 중 최고다. 최고 점수만 있는 게임(혼자만 한 요트)도
`games[]` 에 0승 0패 줄(기본 레이팅·계급)로 들어간다 — "한 판이라도 한 게임"에 혼자 한 판이 더해진 셈이다.

`desertCount` (Phase 19#3, D-75): IN_GAME 탈주(명시 '나가기' / 끊김 후 유예
미복귀) 누적. 게임행동 derived — D-02 위반 아님.

tier 는 derived 값이다(D-164·D-167 — 포트리스2식 16단계, 서버 `Tier`). 점수 구간은 아래와 같다.

| 계급 | 점수 |
|---|---|
| `SKULL` | <940 |
| `BULLET` | 940 |
| `MISSILE` | 1000(시작) |
| `BRONZE_STAR`·`SILVER_STAR`·`GOLD_STAR` | 1040·1080·1120 |
| `BRONZE_MEDAL`·`SILVER_MEDAL`·`GOLD_MEDAL` | 1160·1200·1250 |
| `BRONZE_BADGE`·`SILVER_BADGE`·`GOLD_BADGE` | 1300·1350·1400 |

금훈장(1400+)이면 **통합 레이팅 순위**(봇·게스트 제외, D-305)로 왕관이 된다: 1위 `STAR_CROWN`, 2~3위 `GOLD_CROWN`, 4~10위
`SILVER_CROWN`, 11~30위 `BRONZE_CROWN`. 순위 = 나보다 통합 레이팅이 높은 사람 수 + 1(전적·랭킹 모두 같은 셈).

**D-198 — 명예 계급**: 설정 `mirboard.tier.honorary-usernames`(기본 `창엽2`, NFC 비교, 게스트·봇 제외)에 든 계정은 모든 게임에서
`tier` 가 명예 계급(`SKULL`, D-335 — 예전 D-263 `GOLD_MEDAL`)이다 — 전적 `games[]`·최상위 `tier`·랭킹 `entries[].tier` 모두. 레이팅·랭킹 순서·다른 사람의 왕관 순위는 그대로다.
전적 응답의 `fixedTier` 는 그런 계정이면 `"SKULL"`(D-335), 아니면 `null` — D-305 뒤로는 최상위 `tier` 가 이미 같은 값이라 옛 클라용으로만 남긴다.

### GET `/api/users/ranking` *(Phase 16 #5, 게임별 D-115, D-199, 리셋 없는 누적 D-376)*
**리셋 없는 누적 전적** 랭킹(서비스 시작부터의 모든 판 — D-209 의 "이번 달"은 D-376 으로 걷었다). 쿼리 `limit` (기본 20, 1~100 clamp), `gameType` — 생략 또는
`ALL` 이면 **전체**(모든 게임 합), 게임 id 면 그 게임만(대소문자 무시). 등록되지 않은 `gameType` 은 `404 GAME_NOT_AVAILABLE`.
봇·게스트(D-117) 제외, **한 판이라도 기록된 사람만** 싣는다(승·패 또는 무승부). 순서는 누적 **승수 → 승률 → 판수**(끝까지 같으면 id 오름차순).
username 외 식별 정보 노출 0건 — D-02 constraint.

- `winCount`·`loseCount`·`desertCount`·`winRate`·`recent` 는 **누적** 값이다(`user_game_stats`, 전체는 통합 행 `'*'`). `winRate` 는 % 반올림(승·패가 없으면 `null` — 무승부만 한 경우).
- `recent` 는 최근 결과를 **오래된 것 → 최근** 순으로 최대 5글자(`W` 승 · `L` 패 · `D` 무). 전체에서는 게임을 넘나든 순서다(V28 이전 판은 V19 월간 기록이 있던 것만 — 그 뒤로는 모든 판).
- `tier`·`rating` 은 게임과 상관없이 **통합 레이팅**에서 온다(D-305 — D-164 왕관 순위·D-198 명예 계급 포함). 전체든 게임별이든
  같은 사람은 같은 값이다(`tierGameType` 필드는 D-305 에서 없앴다).
- 기간이 없어 D-209 의 `month` 필드는 없앴다(D-376).

응답 `200`
```json
{
  "gameType": "ALL",
  "entries": [
    { "rank": 1, "userId": 17, "username": "alice", "rating": 1240,
      "tier": "GOLD_MEDAL",
      "winCount": 12, "loseCount": 4, "desertCount": 0, "winRate": 75, "recent": "WWLWW" }
  ]
}
```

### GET `/api/users/ranking/games` *(D-160 — 랭킹 게임 선택지 순서)*
게임별 판수(`user_game_stats` 의 승+패 합, 봇 제외)를 많이 한 게임부터 준다. 한 판도 없는 게임은 싣지 않는다(클라가 카탈로그 순서로 뒤에
붙인다). 한 매치를 여러 사람이 하므로 "사람-판" 수다 — 순서를 정하는 데 쓴다. 누적 판수다(D-199 의 선택 상자가
"전체" 다음에 이 순서로 게임을 늘어놓는다).

응답 `200`
```json
{ "games": [ { "gameType": "ONE_CARD", "plays": 120 }, { "gameType": "TICHU", "plays": 48 } ] }
```

### GET `/api/users/{userId}/head-to-head` *(D-154 — 상대 전적)*
쿼리 `gameType`(선택 — 주면 그 게임만). 기존 매치 기록에서 계산한다. 게임마다 `HeadToHeadSource` 가 셈법을 정한다:
- 티츄: 상대 팀 사람만 센다. 내 팀이 이기면 승이다.
- 스컬킹: 최종 점수를 비교한다.
- 원카드: 최종 순위를 비교한다(동순위면 무).

상대가 게스트·봇이면 뺀다. 많이 붙어 본 상대부터 준다.
```json
{ "entries": [ { "gameType": "ONE_CARD", "opponentId": 17, "opponentName": "영희", "wins": 3, "losses": 2, "draws": 0 } ] }
```

### GET `/api/users/names` *(A6 — 좌석 닉네임 표시)*
쿼리 `ids` (userId 콤마 목록, 중복 제거 후 최대 50). 존재하지 않는 id 는 조용히
누락 — 클라는 `#id` 폴백.

응답 `200`
```json
{ "names": [ { "userId": 17, "username": "alice" } ] }
```

### PUT `/api/rooms/{roomId}/team-policy` *(Phase 8C — 호스트 전용)*
WAITING 방의 **좌석 순서 정책**을 변경. IN_GAME / FINISHED 방은 거절.
**게임을 가리지 않는다**(D-106 정정) — `RANDOM` 은 좌석을 섞을 뿐이고 개인전에서도
좌석 순서 = 턴 순서라 의미가 있다. 팀 유무(`supportedRoomOptions` 의 `TEAMS`)는 클라가
라벨을 "팀 배정"/"좌석 순서" 중 무엇으로 부를지만 정한다.

요청
```json
{ "teamPolicy": "SEQUENTIAL" | "RANDOM" | "MANUAL" }
```

응답 `200` — Room 갱신본. 에러: `NOT_HOST` (403), `GAME_ALREADY_STARTED` (409),
`ROOM_NOT_FOUND` (404).

본 청크 (Phase 8C) 에서는 `RANDOM` 만 서버 동작 분기 (4번째 join 직후 좌석 셔플).
`MANUAL` 은 enum 만 예약, 서버 동작은 `SEQUENTIAL` 과 동일 — 후속 청크에서 호스트
좌석 드래그 UI 도입 시 분기 추가.

### POST `/api/rooms/{roomId}/kick` *(D-162 — 끊긴 사람 내보내기 · D-290 — 대기실 강퇴, 방장 전용)*
body는 `{ "userId": 18 }` 이다. 방 상태로 갈린다.

**대기실(WAITING) — D-290.** 방장이 사람 참가자를 좌석에서 뺀다(연결돼 있어도 된다 — 탈주 기록 없음). 같은 Lua(`room_remove_member.lua`)가
`room:{id}:kicked:{userId}` 를 60초 걸어, 그동안 그 사람의 `join`·`join-or-reconnect`·`spectate` 를 `KICKED_FROM_ROOM`(403)으로 거절한다
(만료되면 다시 들어올 수 있다). 방 메타 토픽에 `ROOM_MEMBER_KICKED { roomId, userId }` 가 먼저 나가고 좌석 변화(`ROOM_META_UPDATED`)가
뒤따른다. 대상이 방장 자신·봇(봇은 `DELETE …/bots/{userId}`)·앉아 있지 않은 사람이면 `NOT_IN_ROOM`. 관전자는 대상이 아니다.
강퇴 기록은 방 수명 동안 남아(`room:{id}:kicked_log`) **자동 재입장**(`join-or-reconnect?auto=true` — 방 화면의 재동기화)을 60초 뒤에도
`KICKED_FROM_ROOM` 으로 거절한다. 사용자가 링크를 직접 열어 들어오는 입장(`auto` 없음)은 60초 뒤 허용하고 그때 기록을 지운다.

**게임 중(IN_GAME) — D-162.** 연결이 끊긴 사람을 방장이 바로 탈주 처리한다. 3분 유예(D-158)를 기다리지 않는다.
- 대상은 방장 자신이 아닌, 이 판의 사람 플레이어여야 한다.
- 그 방에 라이브 세션이 남아 있으면 거절한다(`RoomPresence` — 유예 만료와 같은 판정).
- 통과하면 걸린 유예를 지우고 `DesertionService.processDesertion` 을 부른다.
- 기록과 게임별 결과는 유예 만료와 같다. 원카드·스컬킹은 남은 사람끼리 계속하고, 티츄는 상대 팀 승리로 끝난다.
- 이미 탈주한 좌석이면 아무것도 하지 않는다(그래도 204).

응답은 `204` 다. 에러는 아래와 같다.
- `NOT_HOST`(403)
- `GAME_NOT_IN_PROGRESS`(끝난 방)
- `NOT_IN_ROOM`(409 — 자기 자신·봇·이 판 사람 아님)
- `PLAYER_CONNECTED`(409 — 아직 연결돼 있음, details `userId`)
- `ROOM_NOT_FOUND`

### POST `/api/rooms/{roomId}/abort` *(Phase 8A — 호스트 전용, D-135 — 봇과 하는 판만)*
IN_GAME 방을 강제 종료. **방장 말고 모두 봇인 판에서만** 허용한다(D-135) — 강제 종료는 매치 기록·레이팅을 남기지 않아
사람 판에서는 판 깨기가 된다. 사람 판에서 끊긴 사람은 탈주 유예(D-75·D-79)가 정리하고, 멈춘 판은 운영자 강제 종료
(`POST /api/admin/rooms/{id}/abort`)가 맡는다. 클라는 게임판 머리 줄의 "게임 종료"(같은 조건에서만 보인다).

응답 `204`. 에러: `NOT_HOST` (403), `GAME_NOT_IN_PROGRESS` (409), `HUMAN_PLAYERS_PRESENT` (409 — 방장 말고 사람이 있음, D-135),
`ROOM_NOT_FOUND` (404).
방 status → `FINISHED`, `/topic/lobby/rooms` 로 `ROOM_UPDATED` 브로드캐스트. D-122: 턴
데드라인을 취소하고, 이후 액션·봇·턴 타임아웃은 방 상태 가드로 적용되지 않는다(버려진
라운드가 더 진행되지 않음). 전이와 취소는 **방 액션 락 안에서** 한다 — 진행 중인 액션이
있으면 그것이 끝날 때까지(최대 약 3초) 기다린 뒤 종료한다. 재시도 끝에도 락을 못 잡으면
거절하지 않고 락 없이 종료한다(탈출구 보장, `stomp-protocol.md` 액션 처리 단계 참고).

### POST `/api/rooms/{roomId}/leave`
응답 `204`.
- 호스트가 떠나면 잔존 인원 중 가장 먼저 입장한 사용자가 호스트 승격.
- 마지막 인원이 떠나면 방 삭제(`room_leave.lua` 가 players/ready/spectators
  정리). 관전자만 남았다가 0이 되면 `room_delete.lua` 로 즉시 소멸.
- **D-122 — FINISHED 방은 좌석을 고정한다.** 나가도 `playerIds`·`hostId` 가 그대로이고
  마지막 사람이 나가도 방이 지워지지 않는다(FINISHED 후 600s TTL 로 사라짐). 좌석 번호 =
  `playerIds` 인덱스라, 목록을 당기면 남은 사람의 좌석·종료 화면 이름·resync 비공개 뷰가
  다른 좌석으로 밀렸다. 나간 사람은 그 방에 묶이지 않는다 — 허브·다른 방 입장 정상
  (`ALREADY_IN_ROOM` 은 방 단위 검사).
- Phase 19(#3, D-75): 방이 **IN_GAME** 이고 호출자가 플레이어면 명시적
  leave 는 **탈주**로 처리 — 상대팀 승리로 매치 즉시 종료, 탈주자
  `desert_count`+1 · `lose_count`+1 · ELO 차감(봇 포함 매치는 1/4 만 — D-299,
  탈주자는 참가 점수 없음 — D-301). WAITING/FINISHED 이거나 관전자면 일반 leave/stopSpectating.
- **D-122 — 진행 중 매치의 좌석도 고정한다.** IN_GAME 플레이어의 leave 가 탈주로 처리되지
  않으면(이미 탈주한 좌석의 재요청 — 더블클릭이나 유예 탈주 뒤 재접속해 '나가기', 또는 방 락
  획득 실패) 매치가 진행 중인 한 **아무것도 하지 않고** `204` 다(`playerIds` 불변). 끊김은 유예
  탈주가 처리한다. 일반 leave 로 넘기는 것은 매치가 이미 끝난 방(티츄 사람만의 리매치 대기,
  D-82 — 이 경로의 좌석 당김은 별건)과, 그 사이 방이 FINISHED 가 된 경우뿐이다. 진행 중에
  목록을 당기면 STOMP 액션의 좌석 판정과 비공개 이벤트(`HAND_DEALT` 등) 라우팅이 남의 좌석을
  가리켰다.
- WS 끊김(새로고침/탭닫기)은 서버 SessionDisconnect 후킹이 처리: WAITING
  플레이어는 준비 해제 + 유예(`mirboard.waiting.grace-seconds`, 기본 **120s**, D-134) 후
  미복귀 시 leave(같은 방 라이브 세션이 남아 있으면 아무것도 안 함), WAITING 관전자는 즉시
  관전 종료, IN_GAME 은 유예(`mirboard.desertion.grace-seconds`, 기본 **180s**, D-79·D-158) 후
  미복귀 시 탈주. 이 `/leave` 자체(명시적 '나가기')는 유예 없이 즉시다.

### GET `/api/rooms/{roomId}`
응답 `200` — 단일 Room 상세.

### POST `/api/rooms/{roomId}/spectate` *(Phase 6A-5 — 관전 진입)*
응답 `200` — Room (spectatorIds 에 본인 추가). 플레이어로 이미 참가 중이면 에러.

### DELETE `/api/rooms/{roomId}/spectate`
관전 종료. 등록 안 되어 있어도 `204`.

### GET `/api/rooms/{roomId}/resync` *(인게임 재접속·관전 동기화)*
**참가자 + 관전자** 호출 가능(그 외 `NOT_IN_ROOM`). 관전자는 `privateHand: null`
— 본인 손패는 참가자 본인에게만 (State Hiding).

응답 `200` (필드는 서버 `ResyncResponse`/`TableView`/`PrivateHand` record,
클라 `types/tichu.ts` 미러와 1:1)
```json
{
  "roomId": "8f1e...",
  "phase": "PLAYING",
  "eventSeq": 142,
  "tableView": {
    "phase": "PLAYING",
    "dealingCardCount": 14,
    "readySeats": [],
    "passingSubmittedSeats": [],
    "currentTurnSeat": 2,
    "handCounts": { "0": 5, "1": 8, "2": 11, "3": 9 },
    "currentTop": { "type": "PAIR", "cards": [/* Card[] */], "rank": 7,
                    "length": 2, "phoenixSingle": false },
    "currentTopSeat": 1,
    "declarations": { "0": "TICHU", "3": "GRAND_TICHU" },
    "roundScores": { "A": 40, "B": 15 },
    "matchScores": { "A": 240, "B": 100 },
    "roundNumber": 3,
    "finishingOrder": [],
    "activeWishRank": 7,
    "completedRounds": [
      { "teamAScore": 100, "teamBScore": 0, "firstFinisherSeat": 0, "doubleVictory": false },
      { "teamAScore": 140, "teamBScore": 100, "firstFinisherSeat": 3, "doubleVictory": false }
    ]
  },
  "privateHand": { "seat": 0, "cards": [
    { "suit": "JADE", "rank": 9, "special": null },
    { "suit": null, "rank": 0, "special": "PHOENIX" }
  ]},
  "disconnectedSeats": [3],
  "chips": { "17": 1000, "18": 900, "19": 1100, "20": 1000 },
  "turnRemainingMs": 17450
}
```
- 좌석 식별은 **seat(0~3, playerIds 인덱스)**, `handCounts`/`declarations` 키도 seat.
- `eventSeq`: 이 스냅샷에 반영된 마지막 공개 이벤트의 순번. D-126 부터 서버는 방 액션 락
  안에서 상태·`eventSeq`·뷰를 함께 읽으므로, 클라는 `seq <= eventSeq` 이벤트를 버리고 그
  다음부터 이어 붙이면 된다(락을 약 3초 안에 못 잡으면 예전처럼 잠금 없이 읽는다).
  **D-130 — 응답이 그 뒤 프레임보다 늦게 닿으면 클라가 버린다**: `eventSeq` 가 클라 기준점(이미 반영한 마지막
  순번)보다 작으면 적용하지 않는다(같거나 크면 적용). 서버 순번은 방이 살아 있는 동안 줄지 않는다. 방이 바뀐 뒤 도착한
  이전 방의 응답도 버린다(클라가 방 전환마다 올리는 세대 — `docs/stomp-protocol.md`). 정리된 이전 소켓의 콜백도 무시한다.
- **D-130 — 진행 킥.** 응답을 만든 뒤(락 해제 뒤, 비동기라 응답을 늦추지 않는다) 서버는 그 방의 멈춘 진행을 다시
  건다 — 봇 차례인데 봇 루프가 없으면 루프를, 상태가 선언한 엔진 타이머가 큐에 없으면 그 타이머를(없을 때만 더한다 —
  ZADD NX). 턴 데드라인은 건드리지 않는다(resync 를 반복해도 시간 초과가 밀리지 않는다). 게임 토픽 구독 때도 같고, 둘 다
  그 방의 참가자·관전자일 때만이다(`docs/stomp-protocol.md`).
- `disconnectedSeats`: 현재 끊긴 플레이어 좌석(재접속 배지 즉시 반영, D-75).
- `chips`: D-82 방 단위 테이블 칩(userId→칩). 내기 없는 방은 빈 맵.
- `turnRemainingMs`(D-131, 게임 중립): 지금 턴이 시간 초과로 끝나기까지 남은 ms(0 이상) — 서버가 실제로 발화할 턴 데드라인
  (지금 세대의 `deadlines:turn` 항목) − 지금. 재접속 직후에도 카운트다운이 맞게 하려는 값이다. **null** 이면 세지 않는다: 턴
  제한 끔(`turnSeconds` 0)·IN_GAME 아님·기다리는 좌석 없음(원카드 경쟁 창·끝난 매치 — 걸린 데드라인이 발화해도 아무 일이
  없다)·지금 세대의 데드라인 없음. 스냅샷과 **같은 락 안에서** 읽는다 — 진행 경로가 저장·방송·다음 턴 데드라인 재무장을 모두
  그 락 안에서 끝내므로 함께 읽은 상태의 턴 값이다(락을 약 3초 못 잡아 잠금 없이 읽은 응답과 매치 시작 직후 ms 단위 틈은
  예외 — null 이나 이전 값일 수 있고 다음 `TURN_CHANGED` 가 바로잡는다). 만기 순간에도 짧게 null 일 수 있다 — 폴러가 만기
  항목을 꺼낸(원자 pop) 뒤 발화가 락을 못 잡아(이 resync 가 쥐고 있다) 200ms 뒤로 다시 걸기 전까지는 큐에 항목이 없다(클라는
  0 에서 카운트다운을 숨겼다가 곧 오는 `TURN_CHANGED` 로 다시 센다). 대기 좌석이 여럿인 단계(티츄 Dealing·Passing,
  스컬킹 BIDDING)에서는 첫 대기 좌석(`pendingSeat`)의 자동 처리까지 남은 시간이다 — 시간 초과는 그 좌석 하나만 처리하고
  다시 처음부터 걸며, 다른 좌석의 행동도 다시 처음부터 건다(각 좌석의 남은 시간으로 보이면 안 된다). 지금은 원카드 게임판만
  쓴다(원카드는 대기 좌석이 늘 0~1개).
- `completedRounds`: D-108 **끝난 라운드들의** 점수(순서 = 라운드 1..N). 바로 위
  `roundScores` 와 혼동 주의 — 그쪽은 **현재 라운드**의 팀별 점수다. 클라는 이 값으로
  라운드 내역을 통째로 교체하므로(append 아님), 재접속·새 기기에서도 내역이 온전하다.
  끝난 라운드가 없으면 `[]`.

**스컬킹(`gameType=SKULL_KING`)의 `tableView`** — 봉투(`roomId`·`phase`·`eventSeq`·
`disconnectedSeats`·`chips`)는 같고 `tableView`/`privateHand` 모양만 게임별로 다르다(D-98).
서버 `SkullKingStateMapper.TableView`, 클라 `types/skullking.ts` 미러와 1:1. 아래는
라운드 3 이 끝나고 라운드 4 를 예측하는 중이다.
```json
{
  "phase": "BIDDING",
  "roundNumber": 4,
  "handSize": 4,
  "startSeat": 1,
  "currentTurnSeat": -1,
  "seats": [
    { "seat": 0, "handCount": 4, "hasBid": true,  "bid": null, "tricksWon": 0 },
    { "seat": 1, "handCount": 4, "hasBid": false, "bid": null, "tricksWon": 0 }
  ],
  "trick": [],
  "cumulativeScores": { "0": 50, "1": -10 },
  "desertedSeats": [],
  "roundScores": {},
  "completedRounds": [
    { "roundNumber": 1, "scores": {
        "0": { "bid": 0, "won": 0, "base": 10, "bonus": 0, "total": 10 },
        "1": { "bid": 1, "won": 0, "base": -10, "bonus": 0, "total": -10 } } },
    { "roundNumber": 2, "scores": { "0": { "bid": 1, "won": 1, "base": 20, "bonus": 0, "total": 20 },
                                    "1": { "bid": 0, "won": 0, "base": 20, "bonus": 0, "total": 20 } } },
    { "roundNumber": 3, "scores": { "0": { "bid": 1, "won": 1, "base": 20, "bonus": 0, "total": 20 },
                                    "1": { "bid": 2, "won": 0, "base": -20, "bonus": 0, "total": -20 } } }
  ],
  "matchResult": null
}
```
- `seats[].bid`: 전원 제출 전(BIDDING)에는 항상 `null` — 제출 여부만 `hasBid` 로 공개(§5).
  본인 값은 `privateHand.myBid`(`{ seat, hand: SkullCard[], myBid }`)로만 온다.
- `completedRounds`: D-120 **정산이 끝난 라운드** 기록(순서 = 라운드 1..N). 진행 중 라운드는
  절대 담기지 않으므로 공개 전 예측값이 이 경로로 새지 않는다. 바로 위 `roundScores` 와
  혼동 주의 — 그쪽은 **현재 라운드**의 정산 내역이고 `ROUND_END` 에만 채워진다. 클라는 이
  값으로 점수표를 통째로 교체한다. 끝난 라운드가 없으면 `[]`. D-120 이전에 시작된 매치는
  앞선 라운드가 빠질 수 있다(합계는 권위값 `cumulativeScores` 를 쓴다).
- `matchResult`: D-120 매치가 끝난 뒤에만 `{ winners: [seat], finalScores: {seat: 점수},
  roundsPlayed }`, 그 전에는 `null`. `MATCH_ENDED` payload 와 같은 모양이라 재접속·탭 전환
  뒤에도 종료 패널이 복원된다. `roundsPlayed` 는 **매치가 끝날 때 매치 상태에 저장한 값**
  (D-122)이라 `MATCH_ENDED`·DB 기록과 같다 — 탈주 조기 종료면 10 미만이다. 라운드 상태에서
  역산하지 않는다(종료 뒤 상태가 바뀌어도 흔들리지 않게). 값이 없는 구 매치만 예전 역산.
- 방이 `FINISHED` 여도 방 해시가 살아 있는 동안(`room_finish.lua` 가 TTL 을 600s 로 줄인다)
  마지막 상태를 돌려준다. 종료 전이 직후 스컬킹 게임판을 유지하는 클라(D-120)가 이 구간에
  resync 한다.

**원카드(`gameType=ONE_CARD`)의 `tableView`** — 서버 `OneCardStateMapper.TableView`, 클라 `types/onecard.ts` 미러와
1:1(실제 MVC 직렬화로 대조, D-130 프로토콜 리뷰). 아래는 4인 방에서 좌석 3 이 탈주했고 좌석 0 이 1장이 되어 경쟁 창이
열린 순간이다.
```json
{
  "phase": "RACE",
  "seats": [
    { "seat": 0, "handCount": 1, "eliminated": null },
    { "seat": 1, "handCount": 5, "eliminated": null },
    { "seat": 2, "handCount": 7, "eliminated": null },
    { "seat": 3, "handCount": 0, "eliminated": "DESERTED" }
  ],
  "topCard": { "suit": "HEART", "rank": 9, "joker": null },
  "declaredSuit": null,
  "attackStack": 0,
  "direction": 1,
  "turnSeat": -1,
  "drawPileCount": 23,
  "race": { "raceId": 41, "ownerSeat": 0, "slot": 5, "jitterX": -32, "jitterY": 18,
            "windowMillis": 3000, "remainingMillis": 1840 },
  "result": null
}
```
- `phase`: `PLAYING`·`RACE`·`ENDED`. 경쟁 창이 열렸거나 끝났으면 `turnSeat` 은 −1.
- `seats[].eliminated`: 살아 있으면 `null`, 탈락했으면 사유 `"BANKRUPT"`·`"DESERTED"`(boolean 아님).
- `race.remainingMillis`: 창 끝까지 남은 시간 — 봇이 누를 시각은 어디에도 싣지 않는다. 창이 없으면 `race: null`.
- `result`: 끝났으면 `MATCH_ENDED` payload 와 같은 `{ reason, standings: [{seat, rank, cardsLeft, status}] }`.
- `privateHand` = `{ "seat": 0, "hand": [{ "suit": "CLUB", "rank": 3, "joker": null }], "handVersion": 41 }` —
  손패 전체와 상태 버전. 클라는 가진 것보다 낮은 `handVersion` 의 손패를 버린다(비공개 `HAND_UPDATED` 와 같은 축).
  `chips` 는 늘 `{}`(내기 미지원). 위 예시(경쟁 창)의 봉투 `turnRemainingMs` 는 null 이다 — 창이 열린 동안은 기다리는 좌석이
  없다. 창이 닫히면 `TURN_CHANGED` 와 함께 다음 차례의 턴 데드라인이 처음부터 걸린다(카운트다운 — `docs/stomp-protocol.md`).

- **`privateHand` 는 요청자가 실제로 앉은 좌석에만**(D-122 심층 방어, 모든 게임 공통). 좌석은
  `playerIds` 의 인덱스인데, 게임이 시작된 뒤 목록이 정원(`capacity`)보다 줄었다면 인덱스가
  당겨져 남의 좌석을 가리킬 수 있으므로 `privateHand: null`(관전자 뷰)을 준다. 목록에 없는
  사람(관전자 포함)도 관전자 뷰다. FINISHED 방은 좌석을 고정하므로 정상 경로에서는 해당 없음.

에러: `NOT_IN_ROOM`, `RESYNC_NOT_AVAILABLE` (게임 진행 중이 아님 — 방이 막 IN_GAME 이 되어 판 상태를 아직 저장하지
않은 순간도 포함. 서버는 시작 알림을 저장 뒤로 미루고, 클라는 잠시 뒤 다시 묻는다 — D-329).

---

## 사용자 통계

본인 전적은 별도 엔드포인트가 아니라 `GET /api/users/{userId}/stats` 를 본인 id 로
호출한다(위). 매치 이력 목록(`lastMatches`) 은 **미구현** — `tichu_match_results` /
`tichu_match_participants` 에 적재는 되고 있으나 조회 API 는 없다.

---

## 아바타 *(D-80 — 선택적 코스메틱, 별도 테이블 `user_avatars`)*

### POST `/api/me/avatar`
multipart `file` — 서버가 128px PNG 로 정규화해 BYTEA 저장(upsert). 응답 `204`.
에러: `INVALID_AVATAR` (빈 파일/미지원 형식), 업로드 크기 초과, `GUEST_FORBIDDEN` (403 — 게스트, D-117).

### DELETE `/api/me/avatar`
응답 `204` (없어도 204). 에러: `GUEST_FORBIDDEN` (403 — 게스트, D-117).

### GET `/avatars/{userId}` *(공개, 비-`/api`)*
`image/png` 바이너리 (`Cache-Control: max-age=60`), 없으면 `404`. `<img>` 직접
요청은 Bearer 를 못 실으므로 의도적으로 `/api/**` 밖(D-61 default-permit) —
`users` 화이트리스트 불변(D-02).

---

## 게임 음성 클립 *(D-265 — 운영자가 올리는 음성·효과음, 별도 테이블 `sound_clips`)*

얏추 족보·원카드 외침의 음성 파일과, D-372 의 **효과음 칸**. 키는 서버 허용 목록(`SoundClipKey`)뿐이다 —
음성 `yacht.made.SMALL_STRAIGHT`·`yacht.made.FULL_HOUSE`·`yacht.made.LARGE_STRAIGHT`·`yacht.made.FOUR_OF_A_KIND`·`yacht.made.YACHT`·
`onecard.call`·`onecard.catch`·`yutmadang.throw.YUT`·`yutmadang.throw.MO`·`yutmadang.throw.BACK_DO`(D-371). 올린 파일이 없는 음성 키는 클라가 브라우저 읽어 주기(`speechSynthesis`)로 대신한다.

효과음 칸(D-372)은 `<소속>.sfx.<소리 id>` 꼴이다 — 소속은 게임 id 를 소문자로·밑줄을 뺀 것(`YUT_MADANG` → `yutmadang`)이거나 게임 무관
`common`, 소리 id 는 클라 효과음 큐 이름(`yut.land`·`card.play` 등)이나 합성 함수 몫(`turn`·`roll`·`stone.slam`·`five`·`bomb`·`straight-flush`).
예: `common.sfx.turn`·`yutmadang.sfx.yut.land`·`tichu.sfx.straight-flush`. 전체 목록은 `SoundClipKey`·클라 `features/sound/soundSlots.ts`.
올린 파일이 없는 칸은 클라가 지금 합성음을 낸다(재생할 때 지금 방 게임의 칸 → `common` 칸 순서로 찾는다). 관리 화면은 키 접두어로 게임별 영역을 나눈다.

### GET `/sounds` *(공개, 비-`/api`)*
올라와 있는 키 → 버전(바뀐 시각 ms). `Cache-Control: no-cache`. 클라는 버전을 재생 주소에 붙인다(`/sounds/{key}?v=<버전>`).
```json
{ "clips": { "onecard.call": 1731456000000 } }
```

### GET `/sounds/{key}` *(공개, 비-`/api`)*
오디오 바이너리(`Content-Type` 은 저장된 형식). `ETag` + `Cache-Control: max-age=60, must-revalidate` — `If-None-Match` 가 같으면
`304`. 없는 키·모르는 키는 `404`. `<audio>` 요청은 Bearer 를 못 실으므로 `/api/**` 밖(아바타와 같은 이유).

### GET `/api/admin/sounds` *(어드민)*
```json
{
  "keys": ["common.sfx.turn", "onecard.call", "onecard.catch", "yacht.made.FOUR_OF_A_KIND", "yutmadang.sfx.yut.land", "..."],
  "clips": [ { "key": "onecard.call", "contentType": "audio/mpeg", "byteSize": 20480, "updatedAt": 1731456000000 } ],
  "maxBytes": 512000
}
```

### PUT `/api/admin/sounds/{key}` *(어드민)*
multipart `file`. 같은 키는 덮어쓴다(키마다 하나). 응답 `200` — 위 `clips[]` 한 항목과 같은 모양.
형식은 요청의 Content-Type 이 아니라 **파일 앞머리 바이트**로 판정해 저장한다 — mp3(`audio/mpeg`)·ogg(`audio/ogg`)·
wav(`audio/wav`)·m4a(`audio/mp4`)·aac(`audio/aac`)·webm(`audio/webm`). 레이트리밋 버킷은 고비용 쓰기.

에러(모두 400): `UNKNOWN_SOUND_KEY`(허용 목록 밖), `INVALID_SOUND`(빈 파일), `SOUND_TOO_LARGE`(500KB 초과),
`UNSUPPORTED_SOUND_TYPE`(오디오가 아니거나 모르는 형식). 비어드민 `NOT_ADMIN` (403).

### DELETE `/api/admin/sounds/{key}` *(어드민)*
응답 `204`(없어도 204) — 기본 음성(읽어 주기)·기본 합성음으로 돌아간다. 에러: `UNKNOWN_SOUND_KEY` (400), `NOT_ADMIN` (403).

---

## 나만의 한마디 *(D-388 — 가입한 사람의 2초 시그니처 음성, 별도 테이블 `user_voice_signatures`)*

한 사람에 하나, 50KB 이하, 형식은 앞머리 바이트로 판정(D-265 와 같은 판정기 — webm·ogg·mp4/m4a·mp3·wav). `users` 테이블은 건드리지 않는다.
게스트는 올리기·지우기 `GUEST_FORBIDDEN`(403), 봇은 쓰지 않는다. 버전 = 바꾼 시각 ms(재생 주소의 `?v=`).

### POST `/api/me/voice`
`multipart/form-data` `file`. 있으면 덮어쓴다. 응답 `200 {version, contentType, byteSize}`. 레이트리밋 `EXPENSIVE_WRITE`.
에러: `INVALID_SOUND`(빈 파일, 400), `VOICE_TOO_LARGE`(50KB 초과, 400), `UNSUPPORTED_SOUND_TYPE`(400), `GUEST_FORBIDDEN`(403).

### DELETE `/api/me/voice`
응답 `204`(없어도 204). 게스트 `GUEST_FORBIDDEN`(403). 레이트리밋 `EXPENSIVE_WRITE`.

### GET `/api/voices?userIds=1,2,3`
판 시작 때 좌석 사람들의 한마디 버전을 한 번에 묻는다(인증). 응답 `200 {voices: {"<userId>": <version>}}` — 없는 사람은 빠진다.
한 번에 16명까지(`TOO_MANY_USERS`, 400).

### GET `/voices/{userId}` *(공개, 비-`/api`)*
녹음 바이트(저장한 `Content-Type`). `ETag` = 버전, `Cache-Control: max-age=60, must-revalidate`, `If-None-Match` 가 같으면 `304`, 없으면 `404`.
`Range` 를 받는다(206 — Safari `<audio>`). 클라는 `/voices/{userId}?v=<버전>` 으로 부른다.

### GET `/api/admin/voices` *(어드민)*
응답 `200 {voices: [{userId, username, contentType, byteSize, updatedAt}], maxBytes}` — 바꾼 시각 최신순. 비어드민 `NOT_ADMIN`(403).

### DELETE `/api/admin/voices/{userId}` *(어드민)*
응답 `204`(없어도 204). 불쾌한 녹음을 운영자가 지운다. 비어드민 `NOT_ADMIN`(403).

---

## 방 초대 미리보기 *(D-133 — 공개 HTML, REST 아님)*

### GET `/rooms/{roomId}` *(공개, 비-`/api`)*
초대 링크는 방 주소 그대로다. 브라우저에게는 SPA(`index.html`)이고, 카톡 같은 스크래퍼(자바스크립트를 실행하지 않는다)에게는 그 방의
링크 미리보기다 — 서버가 빌드된 `classpath:static/index.html` 의 `<!--og:start-->`…`<!--og:end-->` 구간(사이트 공통 미리보기)을 그 방의
Open Graph 로 바꿔 준다(`infra.web.RoomPagePreviewController`, 렌더러 `RoomPreviewRenderer`).

- 응답 `200` `text/html;charset=UTF-8`, `Cache-Control: no-cache`(방마다 내용이 달라 공유 캐시 금지). 요청의 `Accept` 와 무관하다 — 협상하지 않는다
  (`produces` 를 걸면 `Accept` 가 HTML 이 아닌 스크래퍼가 406 빈 본문을 받는다). 인증 없음(`/api` 밖 default-permit — 스크래퍼는 토큰이 없다),
  레이트리밋 없음(`/api/**` 전용).
- 넣는 값: `<title>{제목}</title>`(D-145 — 사이트 이름 꼬리 없음), `description`·`og:description` = "{방장}님이 초대했어요 · {정원}인 방 · 누르면 바로 입장",
  `og:title` = "{게임 표시 이름} · {방 이름}"(방 이름이 비면 "{방장}님의 방"), `og:url`(요청 절대 주소 — forwarded 헤더 반영, 쿼리 없음),
  `og:type=website`, `og:site_name=티츄·스컬킹·원카드`, `og:locale=ko_KR`, D-138 — `og:image`(= 방 주소의 출처 + `/og-image.jpg`, 1200×630 카드 테이블 그림,
  `og:image:width`·`height`·`alt`) + `twitter:card=summary_large_image`(방 주소를 못 읽으면 이미지 없이 `summary`). **현재 인원은 넣지 않는다**(카톡이 미리보기를
  저장해 낡은 숫자가 보인다 — 정원만). 방 이름 40글자·방장 20글자(그래핌 — 사람이 보는 글자, ZWJ 이모지·NFD 한글을 가르지 않는다)에서 자르고 공백을 접은 뒤 전부 HTML 이스케이프.
- 방이 없거나(`ROOM_NOT_FOUND`) 조회가 실패하면 틀 그대로 `200`(공통 미리보기의 SPA — 클라가 "방이 없어졌어요"). 방 ID 모양
  (`[A-Za-z0-9-]{1,64}`)이 아니면 저장소를 보지 않는다. 틀이 없으면(클라 번들을 동봉하지 않은 개발·테스트 빌드) `404`.
- 새로 드러나는 정보 없음 — 방 이름·방장·게임·정원은 로비 목록(`GET /api/rooms`)에 이미 있다. 방 ID 는 UUID(추측 불가).

---

## 채팅 신고 *(D-93)*

### POST `/api/chat/reports`
채팅 메시지 신고. **본문(message)을 보내지 않는다** — `eventId` 로 "어느 메시지"만
지목하고 원문·작성자는 서버가 Redis 링버퍼(`chatlog:*`, TTL 2h·최근 100개) 보관분에서
확정한다. 클라가 본문을 제출하면 "상대가 이런 말을 했다"를 위조할 수 있기 때문
(Server-Authoritative). 신고된 메시지만 `chat_reports`(V9)로 승격되며 상시 채팅 로그는
영속화하지 않는다.

요청
```json
{ "eventId": "9d6f-...", "scope": "ROOM", "roomId": "8f1e..." }
```
- `eventId`: STOMP `CHAT` envelope 의 `eventId` (클라 `roomChatStore` 가 보관 중)
- `scope`: `"ROOM"` | `"LOBBY"` (대소문자 무시). `ROOM` 이면 `roomId` 필수.

응답 `201`
```json
{ "reportId": 12, "eventId": "9d6f-..." }
```

에러:
- `CHAT_MESSAGE_NOT_FOUND` (404) — 링버퍼에 없음. 대개 너무 오래된 메시지(TTL 2h·100개 초과).
- `SELF_REPORT` (400) — 자기 메시지 신고.
- `DUPLICATE_REPORT` (409) — 같은 사람이 같은 메시지 재신고(`UNIQUE(event_id, reporter_user_id)`).
- `TOO_MANY_REQUESTS` (429) — D-90 `expensive-write` 버킷.

---

## 어드민 / 모더레이션 *(D-86 — 어드민만)*

`/api/admin/**` 은 `admin_roles` 에 등록된 사용자만 접근(매 요청 조회). 비어드민은
`NOT_ADMIN` (403). 어드민 부여는 DB insert(운영 스크립트)로만.

**인증 방식 두 가지** *(D-170)*:
- 사람(어드민 계정): 로그인 JWT — `Authorization: Bearer <JWT>`.
- 허브 서버(서버끼리): 서비스 토큰 — `Authorization: Bearer <서비스 토큰>`. `/api/admin/` 로 시작하는
  경로에서만 받고(디코딩·`..` 정리 후 판정), 설정값(`MIRBOARD_ADMIN_SERVICE_TOKEN`)과 상수 시간 비교로
  같으면 `MIRBOARD_ADMIN_SERVICE_USER_ID` 사용자(이름 `hub-service`)로 인증된다. 그 사용자도
  `admin_roles` 에 있어야 하며 없으면 `NOT_ADMIN` (403). 토큰이 비었거나 사용자 id 가 0 이하면
  꺼진다. 어드민 경로가 아니거나 값이 다르면 일반 JWT 로 해석하다 실패해 `UNAUTHORIZED` (401).

### POST `/api/admin/rooms/{roomId}/abort`
어드민이 진행 중(IN_GAME) 매치를 강제 종료. host 검증 없음(host용 `/api/rooms/{id}/abort`
와 분리). 응답 `204`. 에러: `NOT_ADMIN` (403), `GAME_NOT_IN_PROGRESS` (409), `ROOM_NOT_FOUND` (404).
호스트 abort 와 같이 방 액션 락 안에서 종료하고 턴 데드라인을 취소한다(D-122).

### POST `/api/admin/users/{userId}/suspend`
유저 정지. 본문 `{ "minutes": 60 }`(선택, 기본 60분, 1~525600 클램프). 정지 상태는 Redis
TTL(`suspend:user:{id}`)에만 둔다(users 스키마 비침범). 정지된 유저는 로그인·STOMP CONNECT
차단(`ACCOUNT_SUSPENDED` 403). 기존 발급 토큰의 활성 소켓은 만료까지 유지. 응답 `204`.
에러: `NOT_ADMIN` (403).

### DELETE `/api/admin/users/{userId}/suspend`
유저 정지 해제. 응답 `204`. 에러: `NOT_ADMIN` (403).

### GET `/api/admin/games/{gameType}/feedback` *(D-323)*
게임이 모은 사용자 신고 가운데 **많이 알려진 것부터**. 게임 중립 — 게임이 선택 포트 `GameFeedbackSource` 를 구현했을 때만 줄이 있고(지금은
낱말 온도의 "온도가 이상해요"), 없는 게임은 빈 목록이다. 쿼리 `limit` 기본 50, 1~200 clamp. 에러: `NOT_ADMIN` (403).

응답 `200` (낱말 온도 — 줄의 모양은 게임이 정한다. **사용자·방·좌석 식별자는 없다**)
```json
{
  "gameType": "WORD_TEMP",
  "items": [
    { "answer": "바다", "hint": "여름", "direction": "LOW", "temp": 58, "version": "v1",
      "count": 3, "firstSeen": "2026-11-27T04:10:00Z", "lastSeen": "2026-11-27T05:02:11Z" }
  ]
}
```
`direction`: `LOW`(너무 낮다)·`HIGH`(너무 높다)·`UNSURE`. `version`: 표 힌트면 표 버전, 실시간 채점 힌트면 `live`.

### GET `/api/admin/chat-reports` *(D-93)*
채팅 신고 목록(최신순). 쿼리 `limit` 기본 50, 1~200 clamp.
각 항목에 피신고자의 **누적 신고 수**(`totalAgainstReported`)를 함께 실어 정지 판단을
한 화면에서 할 수 있게 한다.

응답 `200`
```json
{
  "reports": [
    {
      "reportId": 12,
      "eventId": "9d6f-...",
      "scope": "ROOM",
      "roomId": "8f1e...",
      "reportedUserId": 18,
      "reporterUserId": 17,
      "message": "신고된 메시지 본문",
      "messageAt": 1715600000000,
      "createdAt": 1715600030000,
      "totalAgainstReported": 3
    }
  ]
}
```
- `message` 는 broadcast 된 본문 그대로다 — D-86 금칙어 마스킹이 이미 적용된 상태.
  어드민이 보는 것과 사용자가 본 것을 일치시키기 위함.
- 처리 상태(resolve/dismiss)는 **미구현**(D-93 범위 밖).

에러: `NOT_ADMIN` (403).

---

## 보안 / 운영 메모

- JWT 시크릿은 환경변수 `MIRBOARD_JWT_SECRET` 로만 주입. 코드/리포에 하드코딩 금지.
- 로그인/회원가입 엔드포인트는 username/password 외 일체의 헤더/쿠키 식별자를
  기록하지 않는다 (IP 로깅은 운영 보안 차원에서 인프라 레이어에서만).
- 모든 응답 헤더에 `Cache-Control: no-store` (인증/방 조회).
- *(D-83)* CORS origin 은 `mirboard.security.allowed-origins` 화이트리스트로 고정
  (전면 개방 `*` 폐지). 보안 헤더 `X-Content-Type-Options=nosniff`,
  `X-Frame-Options=DENY`, `Referrer-Policy=strict-origin-when-cross-origin`, HSTS(HTTPS 한정).
- *(D-84)* 로그인 brute-force 잠금 + 인증 엔드포인트 IP 레이트리밋. 잠금/카운터는
  전부 Redis(휘발, TTL)에 두어 `users` 스키마 불변(D-02 준수). 레이트리밋 버킷 키에
  쓰는 클라이언트 IP 는 TTL 휘발값이며 영속 로그가 아니다(위 IP 비기록 원칙과 일관).
- *(D-117)* `/api/auth/**` 는 Bearer 유무와 무관하게 **항상 IP 키**로 레이트리밋한다(토큰을
  이어 붙여 버킷을 갈아타는 우회 차단). IP 는 `X-Forwarded-For`·`Forwarded`(클라 위조 가능)가
  아니라 신뢰 헤더 `mirboard.ratelimit.client-ip-header`(운영 `Fly-Client-IP`)에서 읽고,
  IPv6 는 /64 로 묶는다. 게스트 생성 로그에도 IP 를 남기지 않는다. 버킷·대상 판정은 원본
  URI 가 아니라 MVC·Security 가 매칭하는 경로(디코딩·`;` 파라미터 제거·contextPath 제외)로
  한다 — `/api/auth/%67uest`·`/%61pi/auth/guest`·`X-Forwarded-Prefix` 처럼 같은 엔드포인트에
  닿는 변형도 같은 버킷·같은 IP 키를 쓴다. 해석할 수 없거나 `%` 가 섞인 경로는 제외하지 않고
  기본 버킷을 적용한다.
