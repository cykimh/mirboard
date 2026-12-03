#!/usr/bin/env bash
# D-360 — 문서가 인용하는 테스트 수를 한 번에 잰다(D-105: 쇼케이스 문서는 수치를 인용하고 재현 명령을 싣는다).
#
#   ./scripts/metrics.sh            # 서버 단위·통합 테스트를 다시 돌리고(--rerun, 약 10~15분 · Docker 필요) 클라 테스트를 돌려 센다
#   ./scripts/metrics.sh --no-run   # 이미 있는 결과만 센다(server/build/test-results/{unitTest,integrationTest} + 클라는 다시 돈다)
#
# 출력 한 묶음을 README.md(머리의 "서버 테스트 N건 / 클라 N건")·docs/case-study-multi-game.md(§3 한 줄 + 부록 (6))·
# docs/implementation-status.md(§13)에 **같은 날 한꺼번에** 옮긴다. 셋이 서로 다른 날의 수를 들고 있지 않게.
#
# 셈법은 case-study 부록 (6)과 같다 — 클래스는 XML 파일 이름의 바깥 클래스로 센다(@DisplayName 을 단 @Nested 는 스위트
# 이름이 표시 이름이 된다), "Docker 불필요" = 바깥 클래스 이름이 IT·IntegrationTest 로 끝나지 않는 것(= :server:unitTest).
# check.sh server 는 빌드 캐시로 FROM-CACHE 에 끝나 실측이 안 될 수 있어 --rerun 으로 돈다.

set -euo pipefail

REPO_ROOT="$(git rev-parse --show-toplevel)"
cd "$REPO_ROOT"

# Docker socket 자동 감지(check.sh 와 같다 — OrbStack/Colima)
if [ -z "${DOCKER_HOST:-}" ]; then
    if [ -S "$HOME/.orbstack/run/docker.sock" ]; then
        export DOCKER_HOST="unix://$HOME/.orbstack/run/docker.sock"
        export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE="/var/run/docker.sock"
    elif [ -S "$HOME/.colima/default/docker.sock" ]; then
        export DOCKER_HOST="unix://$HOME/.colima/default/docker.sock"
        export TESTCONTAINERS_DOCKER_SOCKET_OVERRIDE="/var/run/docker.sock"
    fi
fi

if [ "${1:-}" != "--no-run" ]; then
    echo "── 서버 단위·통합 테스트 (--rerun)" >&2
    ./gradlew :server:unitTest --rerun :server:integrationTest --rerun -q >&2
fi

echo "── 서버 결과 집계" >&2
SERVER="$(python3 - <<'EOF'
import glob, os, re, xml.etree.ElementTree as ET
t = s = f = d = 0
classes = set()
for task in ('unitTest', 'integrationTest'):
    paths = glob.glob(f'server/build/test-results/{task}/TEST-*.xml')
    if not paths:
        raise SystemExit(f'결과 없음: server/build/test-results/{task} — --no-run 없이 다시 돌릴 것')
    for p in paths:
        r = ET.parse(p).getroot(); n = int(r.get('tests'))
        outer = os.path.basename(p)[5:-4].split('$')[0]
        classes.add(outer)
        t += n; s += int(r.get('skipped')); f += int(r.get('failures')) + int(r.get('errors'))
        if not re.search(r'(IT|IntegrationTest)$', outer): d += n
print(f"tests={t} skipped={s} failed={f} dockerfree={d} ({d/t:.0%}) classes={len(classes)}")
EOF
)"

echo "── 클라 테스트 (vitest)" >&2
OUT="$(mktemp)"
trap 'rm -f "$OUT"' EXIT
npm --prefix client run test -- --reporter=json --outputFile="$OUT" >/dev/null 2>&1 || true
CLIENT="$(python3 - "$OUT" <<'EOF'
import json, sys
r = json.load(open(sys.argv[1]))
print(f"tests={r['numTotalTests']} passed={r['numPassedTests']} failed={r['numFailedTests']} skipped={r['numPendingTests'] + r.get('numTodoTests', 0)} files={len(r['testResults'])}")
EOF
)"

echo "날짜 $(date +%F) · 커밋 $(git rev-parse --short HEAD)"
echo "서버 $SERVER"
echo "클라 $CLIENT"
