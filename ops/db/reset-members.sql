-- D-149 — 회원 초기화(운영). 사람 계정과 그에 딸린 기록을 모두 지우고 시드 봇(is_bot=true)만 남긴다.
-- 되돌릴 수 없다. 사용자가 직접 실행한다(docs/deploy.md "회원 초기화").
--   Supabase 대시보드 SQL 편집기(D-169)에서 첫 줄에 `set search_path = mirboard;` 를 두고 이 파일 내용을 붙여 넣는다.
--   로컬에서 확인할 때는 임시 스키마에 Flyway 로 최신 스키마를 올리고 같은 `set search_path = <임시 스키마>;` 를 앞에 붙여 돌린다
--   (public 에 그대로 돌리면 로컬 개발 회원도 지워진다).
-- 매치 기록은 참가자가 users 를 가리켜(ON DELETE 없음) 회원보다 먼저 지운다. 봇 매치도 함께 지운다(전적·랭킹 전부 초기화).
-- D-360 — 게임 목록을 적지 않는다. 지금 스키마(current_schema())에서 이름 규칙으로 찾는다: `*_match_participants` 를 먼저,
-- `*_match_results` 를 그다음(참가자가 결과를 가리킨다). 새 게임의 매치 표는 저절로 들어간다.
-- 이름 규칙 밖의 표가 users 를 가리키면 마지막 DELETE FROM users 가 FK 로 실패하고 전체가 롤백된다 — 그 표를 위에 한 줄 더한다.
-- 레이팅 백업 표(user_game_stats_backup_d300·d305)는 FK 가 없어 남는다(해롭지 않다 — docs/deploy.md "레이팅 일괄 올리기").
BEGIN;
DELETE FROM chat_reports;
DELETE FROM admin_roles;
DO $$
DECLARE
    t text;
BEGIN
    FOR t IN
        SELECT table_name FROM information_schema.tables
         WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
           AND table_name LIKE '%\_match\_participants'
         ORDER BY table_name
    LOOP
        EXECUTE format('DELETE FROM %I.%I', current_schema(), t);
        RAISE NOTICE 'cleared %', t;
    END LOOP;
    FOR t IN
        SELECT table_name FROM information_schema.tables
         WHERE table_schema = current_schema() AND table_type = 'BASE TABLE'
           AND table_name LIKE '%\_match\_results'
         ORDER BY table_name
    LOOP
        EXECUTE format('DELETE FROM %I.%I', current_schema(), t);
        RAISE NOTICE 'cleared %', t;
    END LOOP;
END $$;
DELETE FROM user_game_stats;
DELETE FROM user_monthly_stats;
DELETE FROM user_avatars;
DELETE FROM users WHERE is_bot = false;
SELECT count(*) AS remaining_users, count(*) FILTER (WHERE is_bot) AS bots FROM users;
COMMIT;
