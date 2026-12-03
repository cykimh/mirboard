#!/usr/bin/env bash
# D-360 — 지킴이 스크립트 자체의 검사. 안 터지는 체커는 아무것도 보장하지 않으므로, 일부러 어긴 입력에서 실패하는지 본다.
#
#   ./scripts/check-scripts.test.sh
#
# 대상: `scripts/check.sh decisions`(decisions.md D 번호 중복·충돌 표식) · `scripts/check-migrations.sh`(Flyway 번호 순서).
# 임시 폴더·임시 git 저장소만 쓰고 저장소는 건드리지 않는다. CI 는 `.github/workflows/docs.yml` 이 돌린다.

set -u

REPO_ROOT="$(cd "$(dirname "$0")/.." && pwd)"
CHECK="$REPO_ROOT/scripts/check.sh"
MIGRATIONS="$REPO_ROOT/scripts/check-migrations.sh"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

pass=0
fail=0

# expect <ok|fail> <설명> <출력에 있어야 할 글(없으면 "", 앞에 ! 를 붙이면 없어야 할 글)> <명령...>
expect() {
    local want=$1 name=$2 needle=$3
    shift 3
    local out code good
    out=$("$@" 2>&1)
    code=$?
    good=1
    if [ "$want" = ok ] && [ $code -ne 0 ]; then good=0; fi
    if [ "$want" = fail ] && [ $code -eq 0 ]; then good=0; fi
    if [ -n "$needle" ]; then
        if [ "${needle#!}" != "$needle" ]; then
            if printf '%s' "$out" | grep -qF -- "${needle#!}"; then good=0; fi
        elif ! printf '%s' "$out" | grep -qF -- "$needle"; then
            good=0
        fi
    fi
    if [ $good -eq 1 ]; then
        pass=$((pass + 1))
        echo "  ok   $name"
    else
        fail=$((fail + 1))
        echo "  FAIL $name (exit $code, 기대 $want${needle:+, 출력에 '$needle'})"
        printf '%s\n' "$out" | sed 's/^/       /'
    fi
}

# ── decisions.md ──
echo "check.sh decisions"
D="$TMP/decisions"
mkdir -p "$D"
cat > "$D/clean.md" <<'EOF'
# 설계 결정 이력

## D-11 (2026-05-13) — 하나

문단.

## D-12 (2026-05-13) — 둘

제목 밑줄
=======
EOF
cp "$D/clean.md" "$D/dup.md"
printf '\n## D-12 (2026-12-03) — 다른 브랜치가 같은 번호\n\n문단.\n' >> "$D/dup.md"
cp "$D/clean.md" "$D/ours.md"
printf '\n<<<<<<< HEAD\n## D-13 (2026-12-03) — 셋\n' >> "$D/ours.md"
cp "$D/clean.md" "$D/theirs.md"
printf '\n## D-14 (2026-12-03) — 넷\n>>>>>>> feature\n' >> "$D/theirs.md"

expect ok   "중복·표식 없음(setext 밑줄 ======= 은 통과)" "" "$CHECK" decisions "$D/clean.md"
expect fail "같은 D 번호 머리 둘 — 두 줄을 다 보인다" "다른 브랜치가 같은 번호" "$CHECK" decisions "$D/dup.md"
expect fail "같은 D 번호 머리 둘 — 상관없는 머리는 안 보인다" "!D-11 (" "$CHECK" decisions "$D/dup.md"
expect fail "충돌 표식 <<<<<<<" "<<<<<<<" "$CHECK" decisions "$D/ours.md"
expect fail "충돌 표식 >>>>>>>" ">>>>>>>" "$CHECK" decisions "$D/theirs.md"
expect fail "없는 파일" "" "$CHECK" decisions "$D/none.md"
expect ok   "저장소의 docs/decisions.md" "" "$CHECK" decisions

# ── Flyway 번호 순서 ──
echo "check-migrations.sh"
R="$TMP/repo"
MDIR=server/src/main/resources/db/migration
git init -q "$R"
(
    cd "$R" || exit 1
    git config user.email t@example.invalid
    git config user.name t
    git config commit.gpgsign false
    mkdir -p "$MDIR"
    echo "-- 1" > "$MDIR/V1__init.sql"
    echo "-- 2" > "$MDIR/V2__two.sql"
    echo "-- 10" > "$MDIR/V10__ten.sql"
    echo "x" > README.md
    git add -A && git commit -qm base && git tag base

    echo "y" >> README.md
    git commit -qam docs-only && git tag docs-only

    git checkout -q -b next base
    echo "-- 11" > "$MDIR/V11__next.sql"
    git add -A && git commit -qm next && git tag next

    git checkout -q -b low base
    echo "-- 9" > "$MDIR/V9__late.sql"
    git add -A && git commit -qm low && git tag low

    git checkout -q -b same base
    echo "-- 10b" > "$MDIR/V10__other.sql"
    git add -A && git commit -qm same && git tag same

    git checkout -q -b renamed base
    git mv "$MDIR/V10__ten.sql" "$MDIR/V3__ten.sql"
    git commit -qm renamed && git tag renamed

    git checkout -q -b twin base
    echo "-- 11a" > "$MDIR/V11__a.sql"
    echo "-- 11b" > "$MDIR/V11__b.sql"
    git add -A && git commit -qm twin && git tag twin

    git checkout -q -b odd base
    echo "-- 11.1" > "$MDIR/V11_1__odd.sql"
    git add -A && git commit -qm odd && git tag odd

    git checkout -q -b repeatable base
    echo "-- r" > "$MDIR/R__view.sql"
    git add -A && git commit -qm repeatable && git tag repeatable
) >/dev/null 2>&1

in_repo() { (cd "$R" && "$@"); }
sha() { git -C "$R" rev-parse "refs/tags/$1"; }

expect ok   "새 번호가 기존 최대(V10)보다 큼" "" in_repo "$MIGRATIONS" "$(sha base)" "$(sha next)"
expect ok   "마이그레이션 변경 없음" "" in_repo "$MIGRATIONS" "$(sha base)" "$(sha docs-only)"
expect ok   "반복 마이그레이션(R__)은 번호가 없다" "" in_repo "$MIGRATIONS" "$(sha base)" "$(sha repeatable)"
expect fail "낮은 번호가 늦게 들어옴(V9 < V10)" "다음 번호는 V11" in_repo "$MIGRATIONS" "$(sha base)" "$(sha low)"
expect fail "같은 번호(V10) 다른 이름" "V10" in_repo "$MIGRATIONS" "$(sha base)" "$(sha same)"
expect fail "이름 바꾸기로 낮은 번호(V10 → V3)" "V3" in_repo "$MIGRATIONS" "$(sha base)" "$(sha renamed)"
expect fail "한 푸시에 같은 번호 둘(V11 ×2)" "V11" in_repo "$MIGRATIONS" "$(sha base)" "$(sha twin)"
expect fail "V<정수>__ 꼴이 아님" "V11_1__odd.sql" in_repo "$MIGRATIONS" "$(sha base)" "$(sha odd)"
expect ok   "base 없음(수동 실행) — 건너뜀" "건너뜀" in_repo "$MIGRATIONS" "" "$(sha low)"
expect ok   "base 0000…(새 브랜치) — 건너뜀" "건너뜀" in_repo "$MIGRATIONS" "0000000000000000000000000000000000000000" "$(sha low)"
expect ok   "base 커밋을 못 찾음(강제 푸시로 사라짐) — 건너뜀" "건너뜀" in_repo "$MIGRATIONS" "1111111111111111111111111111111111111111" "$(sha low)"

echo ""
echo "통과 $pass · 실패 $fail"
[ $fail -eq 0 ]
