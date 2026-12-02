# 배포 (Fly.io + Postgres + Redis)

시연용 단일 머신 배포. Tokyo(`nrt`) 리전. DB 는 D-169 부터 sideinfra Supabase(무료)의 `mirboard` 스키마, Redis 는 D-171 부터 앱이 켜져
있을 때만 켜진다 — Fly 요금은 앱·Redis 머신이 켜져 있는 시간만큼이다(2026-10 청구 $6.84 — 그때는 Fly Postgres·상시 Redis 포함).
`fly.toml` 은 `min_machines_running=0` + `auto_stop_machines="stop"` 이라 유휴 시 머신이
멈춥니다 — **첫 접속에 콜드 스타트 약 5초**가 걸리는 대신 비용이 거의 들지 않습니다.
D-197 — 2026-11 실측 콜드 스타트는 약 30초다(깨어 있을 때 방 만들기 0.2초). 상시 가동 대신 클라가 메인 화면이 다시 보일 때·`online` 에 방 목록을
한 번 받아 미리 깨우고, 방 만들기·[참여하기]가 2초를 넘기면 버튼에 "서버 깨우는 중… (최대 30초)"를 띄운다(숨은 탭은 깨우지 않는다 — 요금 그대로).

### 0. 사용자 사전 셋업 (한 번)

```bash
# 1) Fly.io
brew install flyctl                      # macOS
flyctl auth signup                       # 또는 flyctl auth login
flyctl apps create mirboard              # 앱 이름은 fly.toml 의 app= 값과 일치 (전역 유니크)

# 2) Postgres — D-169 부터 운영은 sideinfra Supabase 의 mirboard 스키마(아래 "운영 DB (D-169)").
#    새로 셋업할 때 Fly Postgres 를 쓴다면 (예전 방식) — Tokyo, dev preset:
flyctl postgres create --name mirboard-db --region nrt --initial-cluster-size 1 \
        --vm-size shared-cpu-1x --volume-size 1
flyctl postgres attach --app mirboard mirboard-db
#    → 자동으로 DATABASE_URL secret 이 셋됨. 본 앱은 별도 명명을 쓰므로 아래
#       MIRBOARD_DB_URL 로 다시 설정한다 (Postgres URI → jdbc URL 변환).

# 3) Redis — Fly 자체 앱 (D-114). 설정은 ops/redis/ 에 있다. D-171 — Flycast 사설 주소로만 받고 앱이 잠들면 같이 멈춘다.
#    배포는 GitHub Actions "Redis" 워크플로(action=deploy)가 사설 IP 할당까지 한다. 손으로 할 때:
#    (Upstash 무료 DB 는 방치 중 삭제됐고, 종량제는 D-96 폴링 때문에 요금이 튈 수 있어 택하지 않음)
flyctl apps create mirboard-redis -o personal
openssl rand -hex 32 > /tmp/redis-pw && chmod 600 /tmp/redis-pw
flyctl secrets set REDIS_PASSWORD="$(cat /tmp/redis-pw)" -a mirboard-redis --stage
flyctl ips allocate-v6 --private -a mirboard-redis
(cd ops/redis && flyctl deploy --remote-only --ha=false --no-public-ips)
```

### 1. Secret 셋업

```bash
# JWT 시크릿 (32바이트 이상)
flyctl secrets set MIRBOARD_JWT_SECRET="$(openssl rand -hex 32)"

# Postgres — 운영(D-169)은 ops/db/migrate-to-supabase.sh 가 아래 넷을 넣는다. 직접 넣는다면:
flyctl secrets set \
  MIRBOARD_DB_URL="jdbc:postgresql://<pg-host>:5432/<db>?sslmode=require" \
  MIRBOARD_DB_USER="<user>" \
  MIRBOARD_DB_PASSWORD="<password>" \
  MIRBOARD_DB_SCHEMA="<schema, 기본 public>"

# Redis (D-171 — Flycast 사설 주소, TLS 없음). 비밀번호는 위 3) 과 같은 값.
# .internal 은 프록시를 안 거쳐 멈춘 Redis 를 깨우지 못한다 — 반드시 .flycast
flyctl secrets set \
  MIRBOARD_REDIS_HOST="mirboard-redis.flycast" \
  MIRBOARD_REDIS_PORT="6379" \
  MIRBOARD_REDIS_PASSWORD="$(cat /tmp/redis-pw)" \
  MIRBOARD_REDIS_SSL="false" && rm /tmp/redis-pw
```

### 2. 첫 배포

```bash
# 리포 루트에서:
flyctl deploy

# 헬스 체크
flyctl status
flyctl logs

# 도메인 (기본 https://mirboard.fly.dev) 접속해 회원가입 → 게임 시작.
```

### 3. 로컬에서 prod jar 검증 (옵션)

Docker 빌드 없이도 Spring Boot 의 정적 서빙을 한 번에 검증할 수 있다:

```bash
# 클라 번들 + Spring bootJar 같이 빌드 (단일 jar 안에 React 포함)
./gradlew :server:bootJar -PbundleClient

# 실행
SPRING_PROFILES_ACTIVE=prod \
MIRBOARD_DB_URL="jdbc:postgresql://127.0.0.1:5432/mirboard" \
MIRBOARD_REDIS_SSL=false \
MIRBOARD_JWT_SECRET="$(openssl rand -hex 32)" \
java -jar server/build/libs/server-0.1.0-SNAPSHOT.jar
# → http://localhost:8080 에 React + REST + STOMP 모두 같은 origin
```

**배포 이미지 그대로 검증** — `flyctl deploy` 가 빌드하는 것과 같은 `Dockerfile` 을 로컬
compose 의 Postgres/Redis 에 붙여 띄운다. 첫 배포 전에 한 번 돌려 두면 실패 원인이 Fly
설정인지 이미지인지 갈라진다(2026-10-03 실측: 헬스 UP ~9s, Flyway 10개 검증).

```bash
docker build -t mirboard:deploy-check .
docker run --rm -d --name mirboard-deploycheck -p 18080:8080 \
  -e MIRBOARD_JWT_SECRET="$(openssl rand -hex 32)" \
  -e MIRBOARD_DB_URL=jdbc:postgresql://host.docker.internal:5432/mirboard \
  -e MIRBOARD_DB_USER=mirboard -e MIRBOARD_DB_PASSWORD=mirboardpw \
  -e MIRBOARD_REDIS_HOST=host.docker.internal -e MIRBOARD_REDIS_PORT=6379 \
  -e MIRBOARD_REDIS_SSL=false -e MIRBOARD_ALLOWED_ORIGINS=http://localhost:18080 \
  mirboard:deploy-check
curl -s localhost:18080/actuator/health          # → {"status":"UP",...}
curl -s -o /dev/null -w '%{http_code}\n' localhost:18080/api/games   # → 401 (인증 필요)
docker stop mirboard-deploycheck
```


---

## 허브 서비스 토큰 (D-170)

허브 서버가 `/api/admin/**`(신고 목록·정지·강제 종료)를 서버끼리 부를 때 쓰는 토큰입니다. **두 값이 모두
있어야 켜지고**(기본 꺼짐), 값은 Fly secrets 와 허브의 비밀 환경변수에만 둡니다 — `fly.toml`·코드·문서·파일에 적지 않습니다.

서비스 사용자는 새 계정이 아니라 **운영자 본인의 계정**입니다(이미 `admin_roles` 에 있는 userId).

1. 내 userId 가 `admin_roles` 에 있는지 **현재 운영 DB** 에서 읽기 전용으로 확인합니다. 운영 DB 는 Fly Postgres(`mirboard-db`)에서
   공유 Supabase 프로젝트의 `mirboard` 스키마로 옮겨가는 중이라(sideinfra `e89f9ec`, `sideinfra/CLAUDE.md`), 지금 앱이 붙어 있는 쪽에 접속합니다.
   - Fly Postgres: `flyctl postgres connect -a mirboard-db -d mirboard`
   - Supabase: 대시보드 SQL editor 또는 `psql` 로 접속하고 `SET search_path TO mirboard;` 를 먼저 실행합니다.

```sql
-- psql 에서 (읽기 전용)
SELECT u.id, u.username FROM users u JOIN admin_roles a ON a.user_id = u.id WHERE u.username = '<내 별명>';
```

한 줄이 나오면 그 `id` 가 서비스 사용자 id 입니다. 안 나오면 이 절차를 멈추고 어드민 부여부터 확인합니다.

2. 토큰을 **셸 변수에 한 번만** 만들어 Fly 와 허브(Vercel)에 같은 값을 넣습니다. 파일에 쓰거나 `echo` 하지 않습니다.

```bash
TOKEN=$(openssl rand -hex 32)
# Fly — 값이 프로세스 목록(ps)에 안 보이게 stdin 으로. 머신 재시작됨
printf 'MIRBOARD_ADMIN_SERVICE_TOKEN=%s\nMIRBOARD_ADMIN_SERVICE_USER_ID=%s\n' "$TOKEN" "<1번에서 확인한 내 userId>" \
  | flyctl secrets import -a mirboard
# 허브 프로젝트 디렉터리에서 — Sensitive 로 저장
printf %s "$TOKEN" | vercel env add MIRBOARD_ADMIN_SERVICE_TOKEN production --sensitive
unset TOKEN
```

허브가 mirboard 를 부를 주소도 같은 Vercel 프로젝트에 넣습니다. 비밀이 아니라 Sensitive 가 아니어도 됩니다.
**이 값이 없으면 허브가 503(「mirboard 연동이 설정되지 않았어요」)을 돌려주고 mirboard 를 호출하지 않습니다.**
운영(`NODE_ENV=production`)에서는 `https://` 가 아니면 같은 503 입니다(토큰이 평문으로 나가지 않게).

```bash
printf %s "https://mirboard.fly.dev" | vercel env add MIRBOARD_API_URL production
```

허브는 환경변수를 배포 시점에 읽으므로, 값을 넣은 뒤 허브를 **재배포**해야 반영됩니다.

허브 쪽 복사본은 Vercel **Sensitive** 환경변수이면서 서버 전용(`MIRBOARD_ADMIN_SERVICE_TOKEN`)이어야 합니다 —
`NEXT_PUBLIC_` 접두를 절대 붙이지 않습니다(브라우저 번들에 실립니다).

중간 단계가 실패하면 옛 값을 되살리려 하지 말고 **새 토큰을 만들어 양쪽을 다시 설정**합니다(교체).
교체로 허브 값을 다시 넣을 때는 이미 있는 변수라 `add` 가 "already exists" 로 실패하므로, 먼저 지웁니다.

```bash
vercel env rm MIRBOARD_ADMIN_SERVICE_TOKEN production --yes
# 이어서 2번의 TOKEN 생성 → flyctl secrets import → vercel env add 를 다시 실행
```

서비스 주체의 userId 가 운영자 본인이라 허브 호출은 운영자의 사용자별 레이트리밋 버킷을 같이 씁니다(운영자 1명이라 허용).
교체는 두 쪽 값을 같이 바꾸고 재시작합니다. 끄려면 `flyctl secrets unset MIRBOARD_ADMIN_SERVICE_TOKEN -a mirboard`.

---

## 게임 음성 올리기 (D-265)

얏추 족보("풀하우스!")·원카드 외침("원카드!"·"잡기!")의 음성은 저장소에 없고 **운영자가 화면에서 올립니다**. 올리지 않은 키는
브라우저가 문구를 읽어 줍니다(기본 음성).

1. 관리자 계정(`admin_roles` 에 있는 계정)으로 로그인하면 메인 오른쪽 위에 설정(톱니) 버튼이 보입니다 → **게임 음성 관리**(`/admin/sounds`).
2. 키마다 [올리기]로 파일을 고릅니다 — mp3·ogg·wav·m4a·aac·webm, **파일 하나에 500KB 이하**(짧은 한마디면 충분합니다).
   올리면 바로 저장되고 [듣기]로 확인합니다. [바꾸기]는 덮어쓰기, [지우기]는 기본 음성으로 되돌리기.
3. 게임 중인 사람에게는 **최대 5분 안에**(또는 새로고침하면 바로) 바뀐 음성이 나옵니다.

- 올리는 파일의 저작권·사용 허락은 올리는 사람이 책임집니다. 남의 음원을 그대로 올리지 마세요.
- 파일은 운영 DB 의 `sound_clips` 테이블(V20)에 들어갑니다 — 최대 7개 × 500KB 라 Supabase 무료 범위에 영향이 없습니다.
- 화면 없이 올리려면: `curl -X PUT -H "Authorization: Bearer <관리자 JWT>" -F "file=@call.mp3" https://<앱 주소>/api/admin/sounds/onecard.call`.
  키 목록·에러 코드는 `docs/api.md` "게임 음성 클립".
- 관리자 버튼이 안 보이면 그 계정이 `admin_roles` 에 없는 것입니다(회원 초기화를 하면 지워집니다 — 아래 "회원 초기화").

## 게스트 체험 (D-117)

로그인 화면의 「게스트로 바로 체험하기」(`POST /api/auth/guest`)는 **기본 켜짐**이라 새
시크릿이 필요 없습니다. 방문자마다 일회용 게스트 계정을 만듭니다 — D-105 의 공유 데모
계정(`DemoAccountSeeder`)은 같은 userId 를 여러 사람이 써서 좌석 탈취·손패 유출이 생겨
**삭제**했습니다.

| 환경 변수 | 기본 | 뜻 |
| --- | --- | --- |
| `MIRBOARD_GUEST_ENABLED` | `true` | 킬스위치. `false` 면 생성이 403 `GUEST_DISABLED` |
| `MIRBOARD_GUEST_DAILY_CAP` | `200` | UTC 하루 전역 생성 상한(비용 상한). 넘으면 503 `GUEST_UNAVAILABLE` |
| `MIRBOARD_RATELIMIT_GUEST_LIMIT` | `10` | IP(IPv6 /64) 당 하루 생성 한도. 넘으면 429 |
| `MIRBOARD_CLIENT_IP_HEADER` | `Fly-Client-IP` | 레이트리밋 IP 를 읽을 신뢰 헤더(prod 프로필만). 클라가 위조할 수 있는 `X-Forwarded-For` 대신 Fly 프록시가 채우는 값을 쓴다 |

남용 시 긴급 차단(머신 재시작됨):

```bash
flyctl secrets set MIRBOARD_GUEST_ENABLED=false -a mirboard
```

한도만 조이려면:

```bash
flyctl secrets set MIRBOARD_GUEST_DAILY_CAP=100 MIRBOARD_RATELIMIT_GUEST_LIMIT=5 -a mirboard
```

전역 상한의 첫 거절은 ERROR 로그(= Sentry 이벤트, D-107)로, 70% 도달은 WARN 으로 남습니다.

### 배포 후 실측

**IP 위조 내성** — 게스트 할당량을 쓰지 않으려고 로그인 버킷(분당 20)으로 잽니다. 1~20번은
`401`, **21번째는 `429`** 여야 합니다. 21번째도 `401` 이면 `Fly-Client-IP` 를 클라가 위조할 수
있다는 뜻입니다(그때는 XFF 오른쪽 끝 홉을 쓰는 해석기로 바꿔야 함).

```bash
for i in $(seq 1 21); do curl -s -o /dev/null -w "$i %{http_code}\n" -X POST https://mirboard.fly.dev/api/auth/login -H 'Content-Type: application/json' -H "X-Forwarded-For: 10.0.0.$i" -H "Forwarded: for=10.0.1.$i" -H "Fly-Client-IP: 10.0.2.$i" -d "{\"username\":\"ipcheck_$i\",\"password\":\"x\"}"; done
```

**경로 변형 우회 내성** — 같은 로그인 버킷을 경로 문자열만 바꿔 잽니다. Fly 프록시가 경로를
정규화하는지는 확인되지 않았으므로 서버가 직접 막는지 봅니다. 세 루프가 같은 버킷을 쓰므로 앞
루프의 카운트가 넘어오지 않게 **루프마다 1분 간격**을 둡니다. 둘 다 1~20번 `401`, **21번째
`429`** 여야 합니다(21번째도 `401` 이면 필터가 그 변형을 건너뛰거나 다른 버킷을 탄다는 뜻).

```bash
# 인코딩 경로 (/api/auth/login 과 같은 컨트롤러)
for i in $(seq 1 21); do curl -s -o /dev/null -w "$i %{http_code}\n" -X POST 'https://mirboard.fly.dev/api/%61uth/login' -H 'Content-Type: application/json' -d "{\"username\":\"pathcheck_$i\",\"password\":\"x\"}"; done
# X-Forwarded-Prefix (framework 전략이 contextPath 로 바꾼다)
for i in $(seq 1 21); do curl -s -o /dev/null -w "$i %{http_code}\n" -X POST https://mirboard.fly.dev/api/auth/login -H 'Content-Type: application/json' -H 'X-Forwarded-Prefix: /zz' -d "{\"username\":\"prefixcheck_$i\",\"password\":\"x\"}"; done
```

**게스트 생성** — 이 IP 의 하루 10회 중 1회를 씁니다. `201` 이어야 합니다.

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST https://mirboard.fly.dev/api/auth/guest -H 'Content-Type: application/json' -d '{}'
```

### 데모 계정 잔재 정리 (D-105 를 운영에서 켠 적이 있을 때만)

`flyctl secrets list -a mirboard` 에 `MIRBOARD_DEMO_*` 가 보이면 지웁니다(이제 아무도 읽지 않음).

```bash
flyctl secrets unset MIRBOARD_DEMO_ENABLED MIRBOARD_DEMO_USERNAME MIRBOARD_DEMO_PASSWORD -a mirboard
```

비밀번호가 공개됐던 `demo` 행이 운영 DB 에 남아 있으면 로그인 불가 해시로 봉인합니다. 데모를
켠 적이 없다면 실제 사용자의 `demo` 계정일 수 있으니 건드리지 않습니다.

```sql
SELECT id, created_at FROM users WHERE username = 'demo';
UPDATE users SET password_hash = '__retired_no_login__' WHERE username = 'demo';
```

---

## 원카드 공개 상태 (`MIRBOARD_ONECARD_STATUS`, D-128)

원카드의 카탈로그 상태는 설정이다(`mirboard.onecard.status`, 코드 기본값은 `application.yml` — **D-131 부터 `AVAILABLE`**, 공개).
운영에서는 시크릿으로만 덮어쓴다 — `fly.toml` 의 `[env]` 에 같은 키를 두지 않는다(두 곳에 있으면 어느 값이 이기는지 헷갈린다).
평소에는 시크릿을 **두지 않는다**(코드 기본값 그대로 공개). 공개 전(D-131 이전)에 `AVAILABLE` 로 열어 둔 시크릿이 남아 있으면
지운다 — 아래 "지금 값 확인".

| 값 | 허브 카탈로그 | 새 원카드 방 | 진행 중인 원카드 방 |
| --- | --- | --- | --- |
| `AVAILABLE` | 보인다 | 만들 수 있다 | 정상 |
| `COMING_SOON` | "Coming Soon" | 404 `GAME_NOT_AVAILABLE` | **끝까지 정상 진행** |
| `DISABLED` | 안 보인다 | 404 `GAME_NOT_AVAILABLE` | **멈춘다** — 액션은 `GAME_NOT_AVAILABLE`, resync 404, 봇·턴·경쟁 타이머가 오류로 멈추고 '나가기'도 404. 방은 마지막 입장부터 6시간(방 해시 TTL)까지 IN_GAME 으로 남고 결과는 기록되지 않는다 |

**D-200 — 요트도 같은 손잡이가 있다**: `MIRBOARD_YACHT_STATUS`(코드 기본 `AVAILABLE` — 공개). 되돌리기·확인은 아래 원카드 명령에서
이름만 바꾼다(`flyctl secrets set MIRBOARD_YACHT_STATUS=COMING_SOON -a mirboard`, 다시 열기는 `unset`). 진행 중인 판은 끝까지 간다.

**D-214 — 구름항로도 같은 손잡이**: `MIRBOARD_CLOUDROUTE_STATUS`(기본값 `AVAILABLE` — `application.yml` 과 정의의 `@Value` 두 곳, 같아야 한다). 운영 `fly.toml` 에는 덮어쓰기 줄을 두지 않는다.
되돌리기·다시 열기·값 확인은 아래 원카드 명령에서 키 이름만 바꾼다. 표의 동작(진행 중인 판·`DISABLED` 의 멈춤)도 같다.

**D-168 — 티츄·스컬킹도 같은 손잡이가 있다**: `MIRBOARD_TICHU_STATUS`·`MIRBOARD_SKULLKING_STATUS`. 2026-10-30~11-09 에는 원카드만 하려고
`fly.toml [env]` 에 둘 다 `COMING_SOON` 이었고, **D-184(2026-11-09)로 그 두 줄을 지워 다시 열었다**. 지금 운영 `fly.toml` 에는 게임 공개 상태
덮어쓰기가 없다 — 모든 게임이 코드 기본값을 따른다. 다시 숨기려면 `MIRBOARD_<GAME>_STATUS = "COMING_SOON"` 을 넣고 배포한다(시크릿이 아니라 공개
설정이라 배포로 바뀐다).

**되돌리기는 `COMING_SOON` 으로만 한다.** 새 방만 막고 진행 중인 판은 끝까지 간다. 이미 열려 있던 WAITING 원카드 방은
허브 목록에 남고 입장·준비·시작이 된다(막는 것은 방 만들기뿐이다).

```bash
# 끄기(되돌리기) — 머신이 재시작된다
flyctl secrets set MIRBOARD_ONECARD_STATUS=COMING_SOON -a mirboard
# 다시 열기 — 시크릿을 지우면 코드 기본값(AVAILABLE)으로 돌아간다. 이것도 머신 재시작이다
flyctl secrets unset MIRBOARD_ONECARD_STATUS -a mirboard
# 지금 값 확인 — 이름과 digest 만 보인다(값은 안 보인다). 목록에 MIRBOARD_ONECARD_STATUS 가 없으면 코드 기본값(공개)이다.
# 있으면 실제 상태는 허브 카탈로그로 본다(로그인 뒤 원카드 카드에 'Coming Soon' 이 붙었는가). 공개 전에 AVAILABLE 로
# 열어 둔 것이면 위 unset 으로 지워 코드 기본값을 따르게 한다.
flyctl secrets list -a mirboard
```

- **`DISABLED` 는 진행 중인 원카드 방도 대기 중인 방도 없을 때만.** 경과 시간으로는 보장되지 않는다 — `COMING_SOON` 뒤에도 남은
  WAITING 방은 입장·준비·시작될 수 있고, 방 해시 TTL(6시간)은 **입장할 때마다** 다시 걸린다(게임 상태 키는 저장할 때마다
  6시간씩 밀린다). Redis 에서 직접 확인한 뒤에만 바꾼다 — 아래 출력에 `IN_GAME` 줄도 `WAITING` 줄도 없을 때(빈 출력이거나
  `FINISHED` 만):

  ```bash
  flyctl ssh console -a mirboard-redis
  # 머신 안(sh)에서 — REDISCLI_AUTH 에 Redis 비밀번호(시크릿 REDIS_PASSWORD)를 넣는다
  export REDISCLI_AUTH="$REDIS_PASSWORD"
  redis-cli --scan --pattern 'room:*' | while read -r k; do
    [ "$(redis-cli TYPE "$k")" = hash ] && [ "$(redis-cli HGET "$k" gameType)" = ONE_CARD ] && echo "$k $(redis-cli HGET "$k" status)"
  done
  ```

  (`room:*` 키 가운데 해시이고 `gameType` 이 `ONE_CARD` 인 것만 — 방 해시다. `redis-cli` 7.4 의 `--scan` 에는 `--type` 이
  없어서 키마다 `TYPE` 을 본다. 스크립트는 `redis:7-alpine` 에서 검증했다 — 운영 머신 셸에 `REDIS_PASSWORD` 가 보이는지는
  처음 쓸 때 한 번 확인한다.)

  `WAITING` 방은 `DISABLED` 뒤에도 입장·준비·시작되고(시작 경로에 게임 상태 검사가 없다) 시작하는 순간 위 표의 '멈춘다'가
  된다. `COMING_SOON` 은 새 방을 막으므로 `IN_GAME`·`WAITING` 줄은 늘지 않는다 — 비워질 때까지 기다린다.
- **잘못된 값은 앱 전체 기동 실패다**(빈 값·오타 — 의도된 fail-fast). 사고 중에 쓰는 손잡이이므로 값은 위 명령을
  그대로 복사한다(대문자).
- **시크릿 변경은 앱 전체 재시작이다** — 다른 게임의 진행 중 방도 끊긴다. 콜드 스타트 ~100초가 탈주 유예 180초(D-158) 안쪽이지만 넉넉하지 않다
  (`fly.toml`·`mirboard.desertion.grace-seconds`) — 진행 중인 방이 많으면 피하고, 바꾼 뒤 재접속을 확인한다. 대기실도 끊김 유예가
  120초다(D-134, `mirboard.waiting.grace-seconds`) — 재시작으로 끊긴 대기실 사람은 준비가 풀리고, 기동이 유예보다 길면 다시 붙기 전에
  내보내진다(혼자면 방 소멸). 재시작 순간 봇
  차례였던 방은 클라가 다시 붙을 때(resync·게임 토픽 구독) 진행 킥이 봇 루프와 사라진 경쟁 타이머를 다시 건다(D-130) — 판이
  멈춘 채 남지 않는다.
- **머신은 1대로 둔다**(`fly scale count 1`). 진행 킥은 **이 인스턴스의** 봇 루프만 보고(다른 인스턴스의 루프 위에 겹쳐 걸면
  봇이 지연 없이 연달아 둔다), 같은 방 킥 합치기(D-131)도 인스턴스 메모리다. 엔진 타이머·턴 데드라인은 Redis 라 인계되지만,
  원카드 경쟁 창의 정확도는 단일 폴러 지연을 그대로 받는다(`docs/plans/onecard.md` §8 남은 후속 — 봇 차례도 데드라인으로).

**경쟁 튜닝**(룰 §9). 환경 변수 이름은 설정 키에서 나온다(Spring relaxed binding). 잘못된 조합(최소 > 최대, 창 ≤ 0)도
기동 실패다(`RaceSettings`). 봇 반응 구간을 바꾸면 튜토리얼의 "1.0~2.5초"(`onecardTutorialSteps.tsx`·`ReactionPractice.tsx`),
창 길이를 바꾸면 "3초"(같은 두 파일, `PRACTICE_WINDOW_MS`)도 같은 배포에서 고친다.

| 환경 변수 | 기본 | 뜻 |
| --- | --- | --- |
| `MIRBOARD_ONECARD_RACE_WINDOW_MILLIS` | `3000` | "원카드!/잡기!" 경쟁 창 길이 |
| `MIRBOARD_ONECARD_BOT_REACTION_OWNER_MIN_MILLIS` · `..._OWNER_MAX_MILLIS` | `1000` · `2500` | 1장 남은 봇이 "원카드!"를 누르는 반응 시간 구간 |
| `MIRBOARD_ONECARD_BOT_REACTION_CATCHER_MIN_MILLIS` · `..._CATCHER_MAX_MILLIS` | `1000` · `2500` | 다른 봇이 "잡기!"를 누르는 반응 시간 구간 |

튜닝 근거는 경쟁 결과 로그다(D-130) — 창이 닫힐 때마다 INFO 한 줄. 사용자별 값이라 메트릭이 아니라 로그로만 남긴다.

```bash
flyctl logs -a mirboard | grep "OneCard race resolved"
# OneCard race resolved: room=… raceId=… outcome=CAUGHT via=PRESS ownerSeat=0 ownerUser=… ownerBot=true
#   bySeat=2 byUser=… byBot=false latencyMs=420 windowMs=3000 lateMs=-
```

`flyctl logs` 는 실시간 스트림이라 기간 분포를 보려면 파일로 받아 둔다(`… | grep "OneCard race resolved" > race-$(date +%F).log`).

`outcome` 은 CALLED·CAUGHT·EXPIRED·CANCELLED, `via` 는 PRESS(사람 누름)·TIMER(봇 누름·창 만료)·DESERTION(창 중 탈주).
`latencyMs` 는 창을 연 뒤 처리까지(누름이면 반응 + 왕복 시간 — 창이 열리자마자의 누름이 반복되는 계정은 자동화를
의심한다), `lateMs` 는 타이머 경로가 정해 둔 마감보다 늦게 처리된 시간(단일 폴러 지연)이다. **집계는 `room`+`raceId` 로
묶어 마지막 줄을 정본으로 센다** — PRESS·TIMER 줄은 저장 전에 찍히므로(DESERTION 은 어댑터가 저장한 뒤에 찍는다), 저장이
실패한 뒤 같은 창이 다른 경로(타이머·킥이 다시 건 타이머)로 닫히면 같은 창이 두 번(다른 결과로) 찍힐 수 있다.

**매치 기록 실패**(D-130·D-131, 세 게임 공통). 매치가 끝날 때 전적·ELO 기록(DB)이 실패해도 판은 정상으로 끝난다(마지막 방송·
FINISHED 전이·티츄 칩 정산과 리매치 대기). 대신 Sentry 에 ERROR 가 남는다 —
`Tichu|SkullKing|OneCard match record failed, the match still ends: room=… players=… …`(결과값과 스택 포함). 이 줄이 보이면 그 매치의
`*_match_results`·참가자 행과 `user_game_stats`(승패·레이팅·탈주)가 **통째로 빠졌다**(한 트랜잭션이라 일부만 남지 않는다).
자동 재시도는 없다 — 로그의 room·players·결과로 영향 범위(누구의 전적이 빠졌는가)를 확인하고, 같은 시각의 DB 장애 원인부터
본다. 수동 복구(빠진 행 다시 넣기)는 별건이다.

**공개 직후 확인**(D-131 병합·배포 직후 한 번). 위 절들을 묶은 점검표다.

1. `flyctl scale show -a mirboard` — app 머신이 **1대**다(위 "머신은 1대로 둔다". Fly 는 첫 배포 때 HA 기본으로 2대를 만들기도 한다 —
   2대면 `flyctl scale count 1 -a mirboard`).
2. `flyctl secrets list -a mirboard` — `MIRBOARD_ONECARD_STATUS` 가 **없다**(있으면 위 "지금 값 확인"대로 지운다).
3. 허브의 원카드 카드에 'Coming Soon' 이 없고, 원카드 4인 봇 채우기 방 한 판이 끝까지 간다 — 내 차례 카운트다운이 줄고
   0 에서 자동으로 먹으며, 1장 남으면 경쟁 버튼이 뜬다(`docs/qa-scenarios.md` "원카드 게임판 확인").
4. 그 판이 끝난 뒤 `flyctl logs -a mirboard --no-tail | grep "OneCard race resolved"` 가 1줄 이상 나온다(위 "경쟁 튜닝" — `--no-tail` 없이
   쓰면 실시간 스트림이라 끝나지 않으니, 판을 하는 동안 띄워 두는 용도로만 쓴다).
5. Sentry·로그에 `match record failed` ERROR 가 0건이다(위 "매치 기록 실패" — 있으면 그 절대로 영향 범위부터 본다).

---


## 오목 공개 상태 (`MIRBOARD_OMOK_STATUS`, D-190)

원카드와 같은 손잡이다 — 코드 기본값 `AVAILABLE`(공개), 운영에서는 시크릿으로만 덮어쓰고 `fly.toml [env]` 에는 두지 않는다. 값의 뜻도 같다
(`COMING_SOON` — 카탈로그 "준비 중"·새 방 거절, `DISABLED` — 카탈로그에서도 뺌, 진행 중인 방은 그대로 끝까지).

```bash
# 되돌리기(새 오목 방 막기)
flyctl secrets set MIRBOARD_OMOK_STATUS=COMING_SOON -a mirboard
# 다시 열기(시크릿을 지워 코드 기본값 — 공개)
flyctl secrets unset MIRBOARD_OMOK_STATUS -a mirboard
```

## 씨앗포 공개 상태 (`MIRBOARD_ARTILLERY_STATUS`, D-223)

오목과 같은 손잡이다 — 코드 기본값 `AVAILABLE`(공개), 운영에서는 시크릿으로만 덮어쓰고 `fly.toml [env]` 에는 두지 않는다(`COMING_SOON` — 카탈로그
"준비 중"·새 방 거절, `DISABLED` — 카탈로그에서도 뺌, 진행 중인 방은 끝까지). 매치 테이블은 `V16__artillery_match.sql`(배포 때 Flyway 가 적용).

```bash
# 되돌리기(새 씨앗포 방 막기)
flyctl secrets set MIRBOARD_ARTILLERY_STATUS=COMING_SOON -a mirboard
# 다시 열기(시크릿을 지워 코드 기본값 — 공개)
flyctl secrets unset MIRBOARD_ARTILLERY_STATUS -a mirboard
```
## 담바둑 공개 상태 (`MIRBOARD_DAMBADUK_STATUS`, D-274·D-281)

오목·씨앗포와 같은 손잡이다 — 코드 기본값 `AVAILABLE`(공개, D-281 — 그전까지 `DISABLED`), 운영에서는 시크릿으로만 덮어쓰고 `fly.toml [env]` 에는
두지 않는다(`COMING_SOON` — 카탈로그 "준비 중"·새 방 거절, `DISABLED` — 카탈로그에서도 뺌, 진행 중인 방은 끝까지). 매치 테이블은
`V21__dambaduk_match.sql`(배포 때 Flyway 가 적용).

```bash
# 되돌리기(새 담바둑 방 막기)
flyctl secrets set MIRBOARD_DAMBADUK_STATUS=COMING_SOON -a mirboard
# 다시 열기(시크릿을 지워 코드 기본값 — 공개)
flyctl secrets unset MIRBOARD_DAMBADUK_STATUS -a mirboard
```
## 별자리 수판 공개 상태 (`MIRBOARD_STAR_SQUARE_STATUS`, D-287)

오목·씨앗포와 같은 손잡이다 — 코드 기본값 `AVAILABLE`(공개 — `application.yml` 과 `StarSquareGameDefinition` 의 `@Value`, 테스트가 둘을 대조한다),
운영에서는 시크릿으로만 덮어쓰고 `fly.toml [env]` 에는 두지 않는다(`COMING_SOON` — 카탈로그 "준비 중"·새 방 거절, `DISABLED` — 카탈로그에서도 뺌,
진행 중인 방은 끝까지). 매치 테이블은 `V22__star_square_match.sql`(배포 때 Flyway 가 적용), 퍼즐은 서버 jar 안의 자원 4개(약 140KB — 기동 때 읽고 하나라도
없으면 기동 실패). 시간 배율 `mirboard.starsquare.time-scale` 은 운영 1.0 그대로(통합 테스트 전용).

```bash
# 되돌리기(새 별자리 수판 방 막기)
flyctl secrets set MIRBOARD_STAR_SQUARE_STATUS=COMING_SOON -a mirboard
# 다시 열기(시크릿을 지워 코드 기본값 — 공개)
flyctl secrets unset MIRBOARD_STAR_SQUARE_STATUS -a mirboard
```
## 낱말 온도 — 공개 상태·실시간 채점 (`MIRBOARD_WORD_TEMP_STATUS`·`ANTHROPIC_API_KEY`, D-310·D-316·D-317·D-330)

**공개 상태**: 코드 기본값 **`AVAILABLE`**(공개, D-330 — 그전까지 `DISABLED`. `application.yml` 과 `WordTempGameDefinition` 의 `@Value`,
테스트가 둘을 대조한다). 오목·씨앗포·담바둑·별자리 수판과 같은 손잡이다 — 운영에서는 시크릿으로만 덮어쓰고 `fly.toml [env]` 에는 두지 않는다
(`COMING_SOON` — 카탈로그 "준비 중"·새 방 거절, `DISABLED` — 카탈로그에서도 뺌, 진행 중인 방은 끝까지). 공개 전에 미리 열려고 넣어 둔 운영 시크릿
`MIRBOARD_WORD_TEMP_STATUS=AVAILABLE` 은 이 기본값이 배포된 뒤에는 지워도 된다(값이 같다).

```bash
# 공개 배포 뒤 정리(코드 기본값과 같은 시크릿 지우기 — 선택)
flyctl secrets unset MIRBOARD_WORD_TEMP_STATUS -a mirboard
# 되돌리기(새 낱말 온도 방 막기)
flyctl secrets set MIRBOARD_WORD_TEMP_STATUS=COMING_SOON -a mirboard
# 다시 열기(시크릿을 지워 코드 기본값 — 공개)
flyctl secrets unset MIRBOARD_WORD_TEMP_STATUS -a mirboard
```

매치·캐시 테이블은 `V25__word_temp.sql`(배포 때 Flyway 가 적용), 낱말 자원(은행 351·표 v2 약 490KB·금칙어·기준문)은 서버 jar 안에 있고 기동 때 읽는다
(힙 약 1.4MB — 하나라도 없거나 어긋나면 기동 실패). 시간 배율 `mirboard.wordtemp.time-scale` 은 운영 1.0 그대로(통합 테스트 전용).

**실시간 채점**(표 밖 힌트만 Claude 가 매긴다 — "운영 무료" 원칙의 이 게임 한정 예외, D-312): 두 가지가 **다 있어야** 켜진다.

| 무엇 | 어디 | 값 |
| --- | --- | --- |
| 끄기 스위치 | `fly.toml [env]` `MIRBOARD_WORD_TEMP_LIVE_SCORING` | `"true"`(저장소에 들어 있다). 코드 기본값은 false — 로컬·테스트는 호출 0 |
| API 키 | **Fly 시크릿** `ANTHROPIC_API_KEY` | 운영자가 넣는다. 저장소·로그·문서에 값을 남기지 않는다 |
| 모델 | `MIRBOARD_WORD_TEMP_MODEL`(선택) | 기본 `claude-sonnet-5-5`. 바꾸면 캐시 키가 갈려 새로 매긴다 |
| 하루 상한 | `MIRBOARD_WORD_TEMP_DAILY_CAP`(선택) | 기본 600회(Asia/Seoul 하루, 최악 약 $1.3) — 닿으면 그날 새 낱말은 표만으로(이미 매긴 낱말은 계속, D-325) |

```bash
# 켜기 — 키만 넣으면 된다(스위치는 fly.toml 에 이미 true)
flyctl secrets set ANTHROPIC_API_KEY=<키> -a mirboard
# 급히 끄기(배포 없이) — 시크릿이 fly.toml [env] 를 덮는다. 다시 켜려면 unset
flyctl secrets set MIRBOARD_WORD_TEMP_LIVE_SCORING=false -a mirboard
flyctl secrets unset MIRBOARD_WORD_TEMP_LIVE_SCORING -a mirboard
# 키 빼기(= 끄기)
flyctl secrets unset ANTHROPIC_API_KEY -a mirboard
```

- 꺼져 있거나 키가 없거나 하루 상한에 닿으면 표 밖 힌트는 "아직 모르는 낱말이에요"(`UNKNOWN_WORD`), 판 상한(120)에 닿으면 `LIVE_LIMIT` 으로
  거절되고 **게임은 표만으로 계속된다**. 한 번 유효하게 매긴 쌍은 메모리 지도(판에서 처음 표 밖 힌트가 나올 때 캐시 표를 한 번 읽는다 — 로그
  `Word temperature live scores loaded into memory: N pairs`)로 바로 같은 온도가 나온다 — 꺼짐·상한과 상관없다(D-325).
  기동 로그 한 줄이 상태를 말한다: `Word temperature live scoring is ON …` / `… is OFF …` / `… enabled but ANTHROPIC_API_KEY is not set`.
- 키가 틀리거나(401) 모델 이름이 틀리면(400·404) ERROR `Word temperature live scoring SUSPENDED on this instance` 뒤 그 인스턴스는 표만으로
  돈다 — 고친 뒤 재배포·재시작하면 풀린다.
- **Anthropic Console 에서 월 지출 한도를 건다**(상한의 마지막 줄 — Console → Settings → Limits). 어림: 월 약 $2(표 밖 30% 가정).
- 보내는 것은 낱말뿐이다(정답·뜻풀이·힌트 — 사용자·방 식별자 없음). 응답은 `word_temp_live_scores` 에 낱말·점수·횟수로 남는다(다음 표의 재료):
  `SELECT answer, hint, valid, score, hits FROM mirboard.word_temp_live_scores ORDER BY hits DESC LIMIT 50;`
- 사용자가 "온도가 이상해요"로 알린 쌍(D-323, V26 `word_temp_feedback` — 낱말·방향·온도·횟수뿐): 어드민 `GET /api/admin/games/WORD_TEMP/feedback`
  또는 `SELECT answer, hint, direction, temp, table_version, count FROM mirboard.word_temp_feedback ORDER BY count DESC LIMIT 50;`
- 사내망에서는 로컬 `flyctl` 이 막힌다 — 시크릿은 Fly 대시보드(Secrets)에서 넣어도 된다.
- 로컬에서 실제 키로 한 번 확인(약 $0.02, CI 에서는 돌지 않는다):
  `MIRBOARD_WORDTEMP_LIVE_SMOKE=1 ANTHROPIC_API_KEY=… ./gradlew :server:test --rerun --tests "com.mirboard.domain.game.wordtemp.scoring.ClaudeHintJudgeLiveSmokeTest"`
- 서버 jar 는 SDK 때문에 약 47MB 늘었다(82MB → 130MB).
- **무효 판정은 캐시하지 않는다(D-325)** — 예전에 쓴 `valid=false` 행은 읽을 때 없는 것으로 보고, 다시 유효로 매기면 그 행을 올린다. 그래서
  지울 필요는 없지만, 표를 정리하고 싶으면 운영자가 한 번(배포로 자동 실행하지 않는다):
  `DELETE FROM mirboard.word_temp_live_scores WHERE valid = false;`
- **기준문 프롬프트 캐시(D-325)** — 로그 줄 `Word temperature live score: … cacheRead=N cacheWrite=M` 으로 적중을 본다. 1~2주 뒤 `cacheRead` 가
  거의 늘 0 이면(표 밖 힌트가 5분보다 드물게 나와 매번 쓰기만 하면 25% 더 비싸다) `ClaudeHintJudge.params` 의 캐시 표식을 걷는다.
- 판이 시작될 때 실시간 채점이 켜져 있으면 SDK 클라이언트를 미리 만든다(API 호출 0 — 콜드 스타트 뒤 첫 표 밖 힌트가 8초 상한에 덜 걸리게).

## 운영 Redis (D-171)

`mirboard-redis` 는 Flycast 사설 주소(`mirboard-redis.flycast:6379`)로만 받고, Fly 프록시가 연결이 없으면 머신을 멈춘다. 앱이 켜지며
연결하면 Redis 도 켜진다(첫 연결 1~2초). 멈추면 방·대기열·로그인 실패 기록이 지워진다 — 원래 영속 없는 휘발 상태(D-114)다.

- 배포·상태: GitHub → Actions → **Redis** → Run workflow. `status` 는 두 앱 머신 상태만, `deploy` 는 열린 방(IN_GAME·WAITING)이 있으면 멈춘다
  (`force` 로 무시 — 그 방들은 사라진다). 로컬 flyctl 이 되는 네트워크면 위 3) 의 손 명령도 같다
- 잘 도는지: 아무도 없을 때 몇 분 뒤 `status` 에서 두 앱 모두 `stopped`
- 구독 연결은 30초 하트비트로 유지된다(D-172). 로그에 `Redis pub/sub heartbeat silent … resubscribing` 이 보이면 프록시가 연결을 끊었다가 다시 붙은 것
- 되돌리기(상시 가동): `ops/redis/fly.toml` 의 `[[services]]` 를 지워 배포 → `flyctl secrets set MIRBOARD_REDIS_HOST=mirboard-redis.internal -a mirboard`

## 운영 DB (D-169)

운영 DB 는 sideinfra Supabase 프로젝트(`bonkcrwavdzqaedlktzi`, 서울)의 **`mirboard` 스키마**다. 스키마와 로그인 역할 `mirboard_app` 은
sideinfra 마이그레이션이 만들고, 테이블은 이 저장소 Flyway 가 앱 기동 때 관리한다. Data API 에는 노출하지 않는다.

- 접속: 세션 풀러 `aws-0-ap-northeast-2.pooler.supabase.com:5432`, 사용자 `mirboard_app.bonkcrwavdzqaedlktzi`, `sslmode=require`,
  `MIRBOARD_DB_SCHEMA=mirboard`. 직접 연결 호스트(`db.<ref>.supabase.co`)는 IPv6 전용이라 쓰지 않는다
- 연결 한도: 역할 `connection limit 15`(Hikari 최대 8). 프로젝트는 다른 앱과 공유 — DB 500MB·풀러 200 연결이 전 앱 합산이다
- 백업: Supabase 무료는 자동 백업이 없다 → `sideinfra/scripts/backup.sh`(전 앱 스키마 포함)
- 비밀번호 바꾸기: 새 값을 SQL 편집기에서 `alter role mirboard_app with password '…'` 로 넣고 `flyctl secrets set MIRBOARD_DB_PASSWORD=…`

**한 번만 — Fly Postgres 에서 옮기기:** 저장소 루트에서 `bash ops/db/migrate-to-supabase.sh`. 지금 접속 정보를 `~/.mirboard-db-rollback.env` 에
보관 → 새 비밀번호 설정 → 앱 머신 내리기 → 덤프 → 스키마 이름 변경 → 한 트랜잭션 복원 → 행 수 대조 → 접속 정보 교체 → 같은 이미지로 다시 배포.
앱이 몇 분 멈추므로 게임이 없을 때. 1주일 문제없으면 `flyctl apps destroy mirboard-db`(되돌릴 수 없다)와 보관 파일 두 개를 지운다.

## 레이팅 일괄 올리기 (D-300)

`V23__rating_raise_d300.sql` 이 배포 때 **한 번** 돈다(Flyway). 사람 계정(봇·게스트 제외)의 한 판 이상 한 `user_game_stats` 행을 +40 올리고,
올리기 전 값을 `user_game_stats_backup_d300`(`rating` = 올리기 전 값, `raised_by` = 올린 점수 0 또는 40)에 남긴다. 배포 뒤 확인:

```sql
set search_path = mirboard;
select count(*) filter (where raised_by > 0) as raised, count(*) as backed_up from user_game_stats_backup_d300;
```

**되돌리기** — Supabase SQL 편집기에서, 첫 줄에 `set search_path = mirboard;`. 앱을 내릴 필요는 없다(계급은 레이팅에서 바로 계산된다).

- (가) 올린 만큼만 빼기(권장 — 그 뒤 판으로 바뀐 레이팅은 지킨다). 둘을 한 번에 실행한다. 다시 실행해도 또 빠지지 않는다.
  ```sql
  begin;
  update user_game_stats s set rating = s.rating - b.raised_by
    from user_game_stats_backup_d300 b
   where b.user_id = s.user_id and b.game_type = s.game_type and b.raised_by > 0;
  update user_game_stats_backup_d300 set raised_by = 0 where raised_by > 0;
  commit;
  ```
- (나) 백업 시점 값으로 통째 복원(그 뒤 판의 레이팅 변화도 사라진다 — 배포 직후에만).
  ```sql
  update user_game_stats s set rating = b.rating
    from user_game_stats_backup_d300 b
   where b.user_id = s.user_id and b.game_type = s.game_type;
  ```

문제없으면 백업 테이블은 `drop table user_game_stats_backup_d300;` 으로 지워도 된다(앱은 읽지 않는다). 회원 초기화(아래)를 해도 백업 행은
남는다(FK 없음 — 해롭지 않다). 봇 판 배율(D-299)·참가 점수(D-301)는 데이터가 아니라 코드라 되돌리려면 `EloCalculator.BOT_MATCH_FACTOR`·
`PARTICIPATION_BONUS`·`BOT_MATCH_PARTICIPATION_BONUS` 를 고쳐 배포한다(이미 쌓인 점수는 그대로 남는다).

## 통합 레이팅 (D-305)

`V24__unified_rating_d305.sql` 이 배포 때 **한 번** 돈다(Flyway). 사람 계정(봇·게스트 제외)마다 `user_game_stats` 에 `game_type='*'`
행(통합 레이팅)을 만든다 — 시작값은 게임별 레이팅을 **판 수(승+패)로 가중 평균**해 반올림한 값(승·패가 0 인 사람은 가진 행의 단순 평균,
전적 행이 없으면 행을 만들지 않고 앱이 1000 으로 읽는다), 승·패·탈주는 모든 게임 합이다. 그때의 게임별 레이팅 전부와 만든 통합 시작값을
`user_game_stats_backup_d305`(`game_type` = 게임 id 또는 `'*'`)에 남긴다. 계급은 이 뒤로 통합 레이팅에서만 나온다. 배포 뒤 확인:

```sql
set search_path = mirboard;
select u.username, s.rating, s.win_count, s.lose_count
  from user_game_stats s join users u on u.id = s.user_id
 where s.game_type = '*' order by s.rating desc limit 20;
```

**되돌리기** — Supabase SQL 편집기에서, 첫 줄에 `set search_path = mirboard;`.

- (가) 통합 레이팅만 시작값으로 다시 맞추기(코드는 그대로). 통합 행을 지운 뒤 `V24` 파일의 `WITH fresh AS (…)` 문장을 그대로 다시
  실행한다 — **지금의** 게임별 레이팅으로 다시 평균한다(백업의 `'*'` 값은 처음 것 그대로 남는다).
  ```sql
  delete from user_game_stats where game_type = '*';
  ```
- (나) 게임별 계급으로 돌아가기 — **코드를 D-305 이전으로 먼저 배포**한 뒤(옛 코드는 `'*'` 행을 게임 줄로 읽는다), 통합 행을 지우고
  게임별 레이팅을 백업 시점 값으로 되돌린다(그 뒤 판의 레이팅 변화는 사라진다 — 승·패 수는 그대로).
  ```sql
  begin;
  delete from user_game_stats where game_type = '*';
  update user_game_stats s set rating = b.rating
    from user_game_stats_backup_d305 b
   where b.user_id = s.user_id and b.game_type = s.game_type and b.game_type <> '*';
  commit;
  ```
  백업 뒤에 처음 한 게임의 행은 백업에 없어 그대로 남는다.

문제없으면 `drop table user_game_stats_backup_d305;`(앱은 읽지 않는다). 위 "레이팅 일괄 올리기"의 되돌리기 (가)·(나)는 게임별 행만
고치므로 D-305 뒤에는 계급에 영향이 없다 — 통합 레이팅에서 +40 을 빼려면 `'*'` 행을 직접 고친다.

## 회원 초기화 (D-149)

사람 계정과 그에 딸린 기록(전적·랭킹·매치 기록·아바타·신고·관리자 권한, 게스트 포함)을 모두 지우고 시드 봇 8명만 남긴다. **되돌릴 수 없다.**
운영자가 직접, 아래 순서로 한다.

1. DB — Supabase 대시보드 SQL 편집기(D-169 — 예전에는 `flyctl postgres connect -a mirboard-db`)에서 첫 줄에 `set search_path = mirboard;` 를 두고
   [`ops/db/reset-members.sql`](../ops/db/reset-members.sql) 내용을 붙여 넣는다. 끝에 `remaining_users = bots = 8` 이 찍히면 된다.
2. Redis — `flyctl apps restart mirboard-redis`. 저장을 끈 Redis 라(`--save ''`) 다시 켜면 방·대기열·로그인 실패 기록이 비워진다.
3. 로그인 풀기 — `flyctl secrets set MIRBOARD_JWT_SECRET="$(openssl rand -hex 32)" -a mirboard`. 지워진 계정의 토큰이 남은 브라우저가
   다시 로그인하게 한다(앱이 다시 시작된다).

관리자 권한(`admin_roles`)도 지워지므로 필요하면 새 계정에 다시 준다.

## CD (GitHub Actions)

`.github/workflows/deploy.yml` — `main` 푸시 + 수동 실행(`workflow_dispatch`).
**`FLY_API_TOKEN` 시크릿이 없으면 잡이 스스로 건너뜁니다**(미설정을 실패로 만들지 않음).

```bash
flyctl auth token
```

```bash
gh secret set FLY_API_TOKEN --body "<위 명령의 출력>"
```

배포 전 게이트는 마이그레이션 번호 순서(아래) + 클라 `tsc`+`vitest` + 서버 컴파일까지입니다. 전체 통합 테스트는 CI
워크플로가 담당합니다 — 배포 경로에서 Testcontainers 를 또 돌리면 배포가 20분씩 걸립니다.
`concurrency: deploy-production` + `cancel-in-progress: false` 로 배포 중간 취소를 막습니다.

### 마이그레이션 번호 순서 (D-360)

`deploy.yml` 의 '마이그레이션 번호 순서' 단계가 빌드 전에 `scripts/check-migrations.sh` 로 새 `V*.sql` 이 모두 **마지막으로 성공한 배포
커밋**(없으면 푸시 전 커밋)의 최대 번호보다 큰지 본다(같은 번호 둘·`V<정수>__<설명>.sql` 꼴이 아닌 이름도 막는다). 운영 Flyway 는
out-of-order 를 켜지 않아, 운영 DB 에 V{N} 이 적용된 뒤 더 낮은 번호가 들어오면 기동 검증이 실패해 앱이 뜨지 않는다 — CI 의 IT 는
매번 빈 DB 라 못 잡는다. PR CI 도 대상 브랜치를 기준으로 같은 검사를 한다.

막혔을 때(로그 `ERROR: V… 은 이미 있는 V… 보다 낮거나 같다 — 다음 번호는 V…`):

1. 그 파일의 **번호만** 로그가 말한 다음 번호(main 최대 + 1)로 바꾼다 — `git mv` 로 이름만, 내용은 그대로(막힌 배포는 운영 DB 에 아무것도
   적용하지 않았다). 같은 번호를 쓰는 다른 작업이 있으면 그쪽 번호와도 겹치지 않게.
2. **새 커밋**으로 main 에 푸시한다 — 그 푸시가 다시 배포다. 되돌리기·강제 푸시는 필요 없다(기준이 마지막 성공 배포 커밋이라 막힌 커밋은
   기준이 되지 않는다). 수동으로 다시 돌리려면 Actions → Deploy → Run workflow(같은 기준).

로컬에서 미리 보기: `./scripts/check-migrations.sh origin/main HEAD`.

---

## 환경 변수

단일 진실원은 [.env.example](../.env.example) 입니다. 배포 시 필요한 시크릿은 위
"Secret 셋업" 절 참조.

---

## Sentry 오류 리포팅 (D-107, 선택)

DSN 을 주지 않으면 `SentryConfig` Bean 자체가 만들어지지 않는다 — 로컬·CI 는 영향이 없다.
배포 환경에서만 켠다:

```bash
flyctl secrets set SENTRY_DSN="https://<key>@<org>.ingest.sentry.io/<project>" \
                   SENTRY_ENVIRONMENT=production \
                   SENTRY_RELEASE="$(git rev-parse --short HEAD)"
```

- **공식 Spring Boot 스타터는 쓰지 않는다.** `sentry-spring-boot-starter-jakarta` 는
  Boot 3 대상이고, Boot 4 에 붙이면 Sentry 자신이 `!Incompatible Spring Boot Version
  detected!` 를 낸다. 대신 `sentry-logback` 어펜더를 코드로 붙인다 — ERROR 로그가
  이벤트로, INFO 는 breadcrumb 으로 올라간다. Boot 4 지원 스타터가 나오면 재검토.
- **PII 는 보내지 않는다**(`send-default-pii=false`). `users` 화이트리스트로 개인정보를
  스키마에서 막아 놓고 예외 리포트로 흘리면 원칙이 무의미하다. MDC 의 userId 는 내부
  식별자라 태그로 붙는다.
- 성능 트레이싱은 기본 끔(`SENTRY_TRACES_SAMPLE_RATE=0.0`). 스타터를 포기해 요청
  트레이싱이 없으므로 켜도 얻는 것이 적다 — 무료 쿼터를 오류 리포트에 쓰는 편이 낫다.

Grafana 는 SaaS 를 붙이지 않았다. 로컬 스택(`--profile observability`)이 정본이고,
프로덕션 메트릭을 보려면 `/actuator/prometheus` 를 외부 Prometheus 가 긁게 하면 된다
(엔드포인트는 `/api/**` 밖이라 인증이 없으니, 공개 배포 시 네트워크 레벨로 막을 것).
