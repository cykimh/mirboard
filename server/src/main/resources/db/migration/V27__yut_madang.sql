-- D-348 (윷마당 S2) — 윷마당 매치 결과. 담바둑 dambaduk_match_* 와 같은 2테이블 구조이고,
-- 게임별 전적은 user_game_stats(game_type = 'YUT_MADANG')에 쌓인다.
-- 이 파일은 윷마당 테이블만 새로 만든다(다른 마이그레이션의 객체를 바꾸지 않음 — FK 대상 users 는 V1 부터 있다).
-- 버전 번호는 관제가 병합 순서에 맞춰 바꿀 수 있다(파일 이름 밖에서 번호를 참조하지 말 것).
--
-- PRIVACY POLICY 재확인 (D-02): 순위·난 말 수·편은 게임 결과일 뿐 식별/연락 정보가 아니다. users 컬럼 화이트리스트 불변.
--
-- mode: SOLO / TEAMS_2V2. end_reason: FINISHED / DESERTED / LAST_STANDING (`docs/rules-yutmadang.md` §13).
-- payload_json 은 끝난 판 상태(말·장승·결과 — 손 카드는 끝나면 남지 않는 정보라 그대로 둔다) — 끝난 판 보기를 서버 변경 없이 붙이려고.

CREATE TABLE yut_madang_match_results (
    id            BIGINT       GENERATED ALWAYS AS IDENTITY,
    room_id       VARCHAR(36)  NOT NULL,
    finished_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    mode          VARCHAR(16)  NOT NULL,
    seat_count    INT          NOT NULL,
    end_reason    VARCHAR(16)  NOT NULL,
    turns         INT          NOT NULL,
    payload_json  TEXT         NOT NULL,
    PRIMARY KEY (id)
);
CREATE INDEX idx_yut_madang_match_finished_at ON yut_madang_match_results (finished_at);

-- side: 편(개인전 = 좌석, 2:2 = seat % 2). final_rank: 1부터, 동순위 다음은 건너뛴다(§13).
-- finished: 그 편의 난 말 수, remaining: 남은 걸음 합(대기 말 21).
CREATE TABLE yut_madang_match_participants (
    match_id       BIGINT       NOT NULL,
    user_id        BIGINT       NOT NULL,
    seat           INT          NOT NULL,
    side           INT          NOT NULL,
    final_rank     INT          NOT NULL,
    finished       INT          NOT NULL,
    remaining      INT          NOT NULL,
    is_win         BOOLEAN      NOT NULL,
    deserted       BOOLEAN      NOT NULL,
    PRIMARY KEY (match_id, user_id),
    CONSTRAINT fk_yut_madang_participant_match FOREIGN KEY (match_id) REFERENCES yut_madang_match_results(id),
    CONSTRAINT fk_yut_madang_participant_user  FOREIGN KEY (user_id)  REFERENCES users(id)
);
CREATE INDEX idx_yut_madang_participant_user ON yut_madang_match_participants (user_id);
