# 기여 가이드

Mirboard 를 로컬에서 돌리고 검증하는 방법. 프로젝트가 무엇인지는 [README](README.md),
설계 배경은 [docs/architecture.md](docs/architecture.md) 를 먼저 보세요.

> 검증 환경: macOS (Apple Silicon). Gradle wrapper(`gradlew`)와 `build.gradle.kts` 는
> 리포에 포함돼 있습니다.

## 런타임 요구사항

| 구성 요소 | 버전 |
| --- | --- |
| JDK | **Java 25 (LTS)** |
| Build | Gradle 9.4.1 (wrapper 동봉, Kotlin DSL) |
| Backend | Spring Boot **4.0.1** (Jakarta EE 11 / Spring Framework 7) |
| Frontend | **Node 20+**, Vite + React 18 + TypeScript |
| Infra | PostgreSQL 16, Redis 7 (docker-compose 제공) |

Virtual Threads 가 기본 활성(`spring.threads.virtual.enabled=true`)이고 sealed
interface + pattern-switch 를 적극 쓴다. 모든 import 는 `jakarta.*` — `javax.*` 금지.

---

### 1. JDK 25 LTS 설치

```bash
brew install --cask corretto@25       # 또는 SDKMAN, foojay 등
# 확인
/usr/libexec/java_home -V             # corretto-25.0.3 가 보여야 함
export JAVA_HOME="$(/usr/libexec/java_home -v 25)"
```

### 2. 컨테이너 런타임 (OrbStack 권장)

**OrbStack (권장):**
```bash
brew install --cask orbstack
open -a OrbStack                       # 최초 1회 기동
docker version                         # Client + Server 둘 다 OK 출력
```

**Colima (대안):**
```bash
brew install colima docker docker-compose
mkdir -p ~/.docker && cat > ~/.docker/config.json <<'EOF'
{
  "cliPluginsExtraDirs": [
    "/opt/homebrew/lib/docker/cli-plugins"
  ]
}
EOF
colima start --cpu 2 --memory 4 --disk 20
docker version                         # Client + Server 둘 다 OK 출력
```

`scripts/dev.sh` · `scripts/check.sh` 는 `DOCKER_HOST` 미설정 시
OrbStack(`~/.orbstack/run/docker.sock`) → Colima(`~/.colima/default/docker.sock`)
순으로 소켓을 자동 감지한다 (D-72). Docker Desktop 은 기본 context 로 그대로 동작.
둘 다 떠 있으면 OrbStack 이 우선이며, Colima 를 강제하려면
`export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"`.

### 3. 인프라 + 마이그레이션

```bash
cd /path/to/mirboard
docker compose up -d postgres redis    # Postgres 16 + Redis 7 기동
docker compose --profile migrate run --rm flyway  # V1__init.sql 적용
```

### 4. 환경변수

JWT 시크릿은 32바이트 이상 필요:

```bash
export MIRBOARD_JWT_SECRET="local-dev-secret-must-be-at-least-32-bytes-long-please"
```

### 5. (옵션) Gradle wrapper 재생성

리포에 `gradlew` 가 이미 있지만 손상 시:

```bash
gradle wrapper --gradle-version 9.4.1   # 또는 기존 wrapper 사용
```

JDK 25 가 로컬에 없으면 Gradle 의 foojay 리졸버가 자동으로 받아온다 (인터넷 필요).

---

## 빠른 실행 — `scripts/dev.sh`

아래 "서버 빌드 / 실행"의 수동 절차를 감싼 래퍼. 어느 디렉터리에서 실행해도 repo 루트로
이동하고, dev 환경변수(JWT/DB/Redis)는 `application.yml` 기본값이 들어 있어 추가 export 가
필요 없다.

| 서브커맨드 | 하는 일 |
| --- | --- |
| `up` | postgres+redis 기동 + Flyway 마이그레이션. 멱등 |
| `server` | `up` 보장 후 `./gradlew :server:bootRun` (:8080) |
| `client` | Vite dev (:5173, `/api`·`/ws` → :8080 proxy) |
| `bundled` | React 번들 동봉 **단일 프로세스** — :8080 만으로 prod 유사 확인 |
| `all` | `up` + 서버(백그라운드 로그) + 클라(포그라운드). Ctrl-C 로 정리 |
| `down [--purge]` | 컨테이너 중지(데이터 보존). `--purge` 면 볼륨까지 삭제 = **DB 초기화** |

```bash
./scripts/dev.sh all            # 로컬 풀스택 한 방에
./scripts/dev.sh bundled        # localhost:8080 단독 확인
./scripts/dev.sh down --purge   # DB 초기화 후 처음부터
```

로컬 개발 자격증명(개발 한정): Postgres `mirboard / mirboardpw`, DB `mirboard`, :5432 /
Redis 비밀번호 없음, :6379. 검증·테스트는 `scripts/check.sh` 가 담당한다.

### 여러 작업을 동시에 띄우기

작업 세션 여럿이 한 컴퓨터에서 실제 판을 확인할 때는 포트와 Redis DB 번호를 나눈다(같은 Redis 의 마감 스케줄을 다른 서버가 가져가면 화면이 멈춘 것처럼 보인다).

```bash
MIRBOARD_PORT=8181 MIRBOARD_REDIS_DATABASE=1 MIRBOARD_ALLOWED_ORIGINS=http://localhost:5281 ./gradlew :server:bootRun
VITE_PORT=5281 MIRBOARD_DEV_API=http://localhost:8181 npm --prefix client run dev
```

`MIRBOARD_ALLOWED_ORIGINS` 는 클라 포트에 맞춘다 — 서버 origin 화이트리스트(D-83) 기본값이 5173·8080 뿐이라, 빼면 브라우저의 로그인·게스트 발급(POST)이 403 이다.

### 관측 스택 (선택, D-107)

```bash
docker compose --profile observability up -d
```

Prometheus(:9090) + Grafana(:3000)가 뜬다. Grafana 는 익명 열람이라 로그인 없이
바로 보이고, 대시보드는 `ops/grafana/dashboards/*.json` 에서 프로비저닝된다 —
화면을 손으로 고쳐도 컨테이너를 지우면 사라지므로, 남길 변경은 JSON 에 반영할 것.

Prometheus 는 컨테이너에서 `host.docker.internal:8080` 을 긁으므로 **서버는 호스트에서**
돌고 있어야 한다(`./scripts/dev.sh server`). 게임별 카운터가 갈리는지 보려면
서로 다른 게임으로 방을 만들고 "누적 방 생성 (게임별)" 패널을 확인한다.

---

## 서버 빌드 / 실행

```bash
# (필수) 인프라가 떠 있어야 함
docker compose up -d postgres redis

# (필수) JWT 시크릿
export MIRBOARD_JWT_SECRET="local-dev-secret-must-be-at-least-32-bytes-long-please"

# 서버 기동 (port 8080, dev 환경)
./gradlew :server:bootRun

# 별도 터미널 — 클라이언트 dev (port 5173, /api & /ws 는 8080 으로 proxy)
npm --prefix client install     # 처음 한 번
npm --prefix client run dev
```

브라우저로 http://localhost:5173 접속 → 회원가입 → 방 만들기 → **정원이 차고 전원이 준비**를
누르면 시작한다. 빈 좌석은 봇이 채우고 봇은 입장 즉시 자동 준비되므로, 혼자서도 준비만
누르면 바로 시작된다. (정원만 차면 자동 시작하던 방식은 Phase 16(#2)에서 폐기됐다.)

포트가 이미 쓰이는 중이면 `MIRBOARD_PORT` 로 서버 포트를, `npm --prefix client run dev --
--port 5174` 로 클라 포트를 바꾼다. Gradle 데몬이 옛 설정을 물고 있으면 `./gradlew --stop`.

### 테스트

```bash
# 단위 테스트 (Docker 불필요) — 이름이 IT·IntegrationTest 로 끝나지 않는 클래스 전부(D-360, 새 게임도 저절로 들어간다)
./gradlew :server:unitTest
# 한 게임·한 클래스만
./gradlew :server:test --tests "com.mirboard.domain.game.omok.*"

# 통합 테스트 (Testcontainers). IT 는 각자 Postgres/Redis 컨테이너를 띄우므로 compose 는
# 필요 없다 — 테스트 기본 주소가 *.invalid 로 막혀 있어 컨테이너를 빠뜨린 IT 는 즉시
# 실패한다(D-113). scripts/check.sh 가 Colima/OrbStack socket 을
# 자동 감지하므로 wrapper 사용 시 아래 export 불필요. raw gradlew 직접 호출 시만:
export DOCKER_HOST="unix://$HOME/.orbstack/run/docker.sock"   # Colima: ~/.colima/default/docker.sock
export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE="/var/run/docker.sock"
./gradlew :server:integrationTest   # 이름이 IT·IntegrationTest 로 끝나는 클래스만
./gradlew :server:test              # 단위 + 통합 전부(위 두 태스크를 합친 것과 같다)

# 클라이언트
npm --prefix client run test
```

#### 화면 자동 점검 (E2E, D-142)

`client/e2e/*.e2e.ts`(Playwright) — 게스트로 들어가 허브를 보고, 공개 게임을 모두 "봇과 연습"으로 열어 게임판이 뜨는지·게임 종료 뒤 허브로
나오는지 데스크톱·휴대폰(Pixel 7) 두 화면으로 돈다. 서버·클라를 띄워 둔 채 돌린다(기본 `http://localhost:5173` — `scripts/dev.sh up`).
로컬은 깔린 Chrome 을 쓰므로 브라우저를 따로 받지 않는다. CI 는 `bundle-jar` 잡이 묶은 jar 를 띄워 같은 테스트를 돈다(배포와는 별개 —
실패해도 배포를 막지 않는다).

```bash
npm --prefix client run e2e
# 다른 곳(스테이징·운영)에 돌릴 때 — 게스트 계정이 하나 생긴다(12시간 뒤 정리). 운영은 사람이 직접 고른다.
E2E_BASE_URL=https://<호스트> npm --prefix client run e2e
```

연출·소리·판 끝을 게임째로 재려면 `client/e2e/fxAudit.mjs`(수동 — 봇 판을 끝까지 두며 이벤트·소리·프레임을 기록한다. 계측 빌드
`fxAudit.vite.mjs` 와 짝이고 쓰는 법은 두 파일 머리 주석).

### 코드 수정 검증 흐름

**`scripts/check.sh` wrapper** (Phase 11 — D-60) — 자주 쓰는 검증 명령 단축 +
Colima/OrbStack Docker socket 자동 감지 (`DOCKER_HOST=...` prefix 불필요).

시간은 로컬 실측(2026-12-03, Apple M4 Pro 12코어 — 다른 세션이 같이 돌던 중. 서버 2742건 / 클라 2294건 시점).

```bash
./scripts/check.sh fast              # 빠른 회귀 (decisions + 클라 tsc·vitest + 서버 compile, ~15s, pre-commit 과 동일)
./scripts/check.sh rules             # 서버 단위 전부 = :server:unitTest (~3m30s, Docker 불필요 — 시뮬레이션·봇 강도 포함)
./scripts/check.sh server            # 서버 풀 = unitTest + integrationTest (~13m, Docker 필요 — 통합만 ~10m)
./scripts/check.sh client            # 클라 풀 (build:check + test + build, ~25s)
./scripts/check.sh all               # server + client (~14m)
./scripts/check.sh decisions         # decisions.md D 번호 중복·충돌 표식 (D-360, 즉시)
./scripts/check.sh bot-stress 50     # 봇 시뮬레이션 50 매치
./scripts/check.sh infra             # docker compose + Postgres/Redis 헬스
./scripts/check.sh --help
```

**3 단계 자동화**:

| 단계 | 트리거 | 범위 | 시간 |
| --- | --- | --- | --- |
| pre-commit | `git commit` | `check fast` 위임 | ~15s |
| 로컬 풀 검증 | 수동 | `check server` / `check all` / `check bot-stress N` | ~13~15m |
| GitHub Actions CI(`ci.yml`) | main push / PR — **문서만 바뀐 것(`docs/**`·루트 `*.md`)은 건너뜀** | `Server (unit)` · `Server (IT)` · `Client` · `Bundled jar + E2E`(클라만 기다림) 병렬 + PR 은 `Flyway 번호 순서` | 나누기 전 서버 한 잡 21~29분(2026-11-30~12-02 main 성공 run, 한도 30분) — 나눈 뒤는 첫 main run 에서 잰다 |
| GitHub Actions Docs(`docs.yml`) | main push / PR 모두(경로 필터 없음) | decisions.md D 번호 중복·충돌 표식 + 지킴이 스크립트 자체 검사 | 수 초 |
| 배포(`deploy.yml`) | main push(CI 를 기다리지 않음) | 클라 tsc·단위 + 서버 compile + **Flyway 번호 순서(마지막 성공 배포 대비)** → Fly 배포 | — |

**pre-commit 활성화** (repo clone 후 한 번만):
```bash
git config core.hooksPath .husky
chmod +x .husky/pre-commit scripts/check.sh

# 우회 (긴급 수정 시)
git commit --no-verify
```

기존 raw 명령 (`./gradlew :server:test --tests "..."` / `npm --prefix client run test`)
은 그대로 유지 — wrapper 가 위에 얇게 얹힌 형태. 디버깅 시 직접 호출 가능.

---

## 작업 규칙

- 설계 변경(스키마·계약·`docs/*.md`)은 **코드보다 먼저** `docs/decisions.md` 에
  D-NN 항목을 추가합니다. 근거와 번복 이력을 남기는 것이 이 프로젝트의 규약입니다.
- 커밋 게이트는 `./scripts/check.sh fast` (pre-commit 훅과 동일 로직).
- 자세한 행동 규칙은 [CLAUDE.md](CLAUDE.md) 참조.
