-- D-388 — 나만의 한마디(시그니처 음성). 가입한 사람이 녹음한 짧은 한마디(최대 2초)를 사람당 한 개 둔다.
--
-- PRIVACY POLICY (D-02·D-80 과 같은 모양): users 화이트리스트를 건드리지 않고 별도 테이블에 둔다. 녹음은 본인이 고르는
-- 코스메틱이고 언제든 지울 수 있다(본인 DELETE /api/me/voice, 운영자 DELETE /api/admin/voices/{userId}). 계정을 지우면 같이 지워진다.
-- 파일은 50KB 이하(서버 검증)라 BYTEA 한 칸에 둔다. 형식은 서버가 앞머리 바이트로 판정한 값(D-265 판정 재사용).
CREATE TABLE user_voice_signatures (
    user_id      BIGINT       NOT NULL,
    content_type VARCHAR(32)  NOT NULL,
    data         BYTEA        NOT NULL,
    byte_size    INTEGER      NOT NULL,
    updated_at   TIMESTAMP    NOT NULL DEFAULT CURRENT_TIMESTAMP,
    PRIMARY KEY (user_id),
    CONSTRAINT fk_voice_signature_user FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
);
