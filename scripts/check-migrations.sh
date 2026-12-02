#!/usr/bin/env bash
# D-360 — Flyway 번호 순서 검사.
#
#   ./scripts/check-migrations.sh <base 커밋> [head 커밋, 기본 HEAD]
#
# 운영은 out-of-order 를 켜지 않았다(application.yml flyway 블록). 운영 DB 에 V{N} 이 이미 적용된 뒤 더 낮은 번호가
# 들어오면 기동 때 validateOnMigrate 가 실패해 앱이 뜨지 않는다. CI 의 IT 는 매번 빈 DB 라 이 경우를 못 잡으므로,
# base → head 사이에 새로 생긴 V*.sql 이 모두 base 트리의 최대 번호보다 큰지 본다(이름 바꾸기도 새 파일로 센다).
# head 트리 안의 같은 번호 둘(한 푸시에 두 브랜치의 V{N} 이 같이 들어옴)도 Flyway 가 거절하므로 막는다.
#
# base 가 비었거나(수동 실행) 0000…(새 브랜치)이거나 저장소에 없으면(강제 푸시로 사라짐) 경고만 하고 건너뛴다.
# 호출: deploy.yml(main 푸시 — base = github.event.before) · ci.yml(PR — base = 대상 브랜치 커밋).
# 이 스크립트의 검사: scripts/check-scripts.test.sh

set -euo pipefail

BASE="${1:-}"
HEAD="${2:-HEAD}"
DIR="server/src/main/resources/db/migration"

if [ -z "$BASE" ] || [[ "$BASE" =~ ^0+$ ]]; then
    echo "마이그레이션 번호 검사 건너뜀 — 비교할 base 커밋이 없다('${BASE}')"
    exit 0
fi
if ! git cat-file -e "${BASE}^{commit}" 2>/dev/null; then
    echo "::warning::마이그레이션 번호 검사 건너뜀 — base 커밋 ${BASE} 를 저장소에서 찾을 수 없다(강제 푸시?)"
    exit 0
fi

BAD=0

# V<정수>__<설명>.sql 의 정수. 반복 마이그레이션(R__)·다른 파일은 대상이 아니다.
versions() { sed -nE 's#^(.*/)?V([0-9]+)__[^/]*\.sql$#\2#p'; }

# 새로 생긴 V 파일 중 이 저장소의 꼴(V<정수>__)이 아닌 것 — 번호를 읽지 못하면 순서를 보장할 수 없다.
ADDED="$(git diff --name-only --no-renames --diff-filter=A "$BASE" "$HEAD" -- "$DIR")"
ODD="$(printf '%s\n' "$ADDED" | grep -E '/V[^/]*$' | grep -vE '/V[0-9]+__[^/]*\.sql$' || true)"
if [ -n "$ODD" ]; then
    echo "ERROR: 새 마이그레이션 이름이 V<정수>__<설명>.sql 꼴이 아니다 —"
    printf '  %s\n' $ODD
    BAD=1
fi

MAX="$(git ls-tree -r --name-only "$BASE" -- "$DIR" | versions | sort -n | tail -1)"
MAX="${MAX:-0}"
for V in $(printf '%s\n' "$ADDED" | versions | sort -n); do
    if [ "$V" -le "$MAX" ]; then
        echo "ERROR: V${V} 은 이미 있는 V${MAX} 보다 낮거나 같다 — 다음 번호는 V$((MAX + 1))"
        echo "       (운영 DB 에 V${MAX} 까지 적용돼 있으면 Flyway 검증이 실패해 앱이 뜨지 않는다. 파일 이름의 번호만 바꾼다)"
        BAD=1
    fi
done

DUPS="$(git ls-tree -r --name-only "$HEAD" -- "$DIR" | versions | sort -n | uniq -d)"
for V in $DUPS; do
    echo "ERROR: V${V} 이 둘 이상 있다 —"
    git ls-tree -r --name-only "$HEAD" -- "$DIR" | grep -E "/V${V}__" | sed 's/^/  /'
    BAD=1
done

if [ $BAD -ne 0 ]; then
    exit 1
fi
echo "마이그레이션 번호 순서 통과 (base 최대 V${MAX}, 새 파일 $(printf '%s\n' "$ADDED" | versions | wc -l | tr -d ' ')개)"
