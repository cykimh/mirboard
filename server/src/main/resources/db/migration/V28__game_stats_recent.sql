-- D-376 — 메인 랭킹을 리셋 없는 누적 전적으로. 랭킹은 누적 전적(user_game_stats, D-115 — 서비스 시작부터의 모든 판, 전체 행
-- game_type='*' 는 D-305 통합 행)을 그대로 읽는다. 표에 없던 것은 "최근 5경기" 하나라 그 열만 더한다.
-- 이번 달 전적(user_monthly_stats, V19·D-209)은 이 배포로 읽기·쓰기를 멈춘다 — 표는 지우지 않는다(DROP 은 운영 확인 뒤 별도).
--
-- PRIVACY POLICY 재확인 (D-02): 최근 결과(W·L·D)는 게임 활동 집계라 식별/연락 정보가 아니다. users 가 아니라 user_game_stats 에
-- 두므로 users 컬럼 화이트리스트는 그대로다.
--
-- recent = 최근 결과, 오래된 것 → 최근 순으로 최대 5글자(W 승 · L 패 · D 무). 게임 행은 그 게임, '*' 행은 게임을 넘나든 순서.
-- 스키마 이름을 적지 않는다 — Flyway 기본 스키마(운영 MIRBOARD_DB_SCHEMA, D-169)를 따른다.

ALTER TABLE user_game_stats ADD COLUMN recent VARCHAR(5) NOT NULL DEFAULT '';

-- 채우기: 월간 행(V19 뒤로만 있다)의 최근 결과를 달 순서로 이어 끝 5글자. 같은 달 행이 이미 그 달의 순서를 갖고 있으므로
-- 달을 이으면 V19 이후 전체의 순서가 된다. 월간 행이 없는 행(V19 전 판만 한 사람)은 '' — 다음 판부터 쌓인다.
-- 다시 돌려도 같은 값이다(월간 행은 이 배포 뒤로 늘지 않는다). 단, 그 사이 판으로 쌓인 최근 결과를 덮으므로 손으로 다시 돌리지 말 것.
UPDATE user_game_stats s
   SET recent = m.recent
  FROM (SELECT user_id, game_type, RIGHT(string_agg(recent, '' ORDER BY stat_month), 5) AS recent
          FROM user_monthly_stats
         GROUP BY user_id, game_type) m
 WHERE m.user_id = s.user_id
   AND m.game_type = s.game_type;

-- 랭킹 조회: 그 게임(또는 '*')의 승수 내림차순.
CREATE INDEX idx_game_stats_wins ON user_game_stats (game_type, win_count DESC);
