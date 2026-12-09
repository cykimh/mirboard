package com.mirboard.domain.sound;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import java.time.Instant;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

/**
 * D-388 — 나만의 한마디(시그니처 음성). {@code users} 와 분리된 테이블(아바타 D-80 과 같은 모양)에 사람당 한 개, 올리면 덮어쓴다.
 */
@Entity
@Table(name = "user_voice_signatures")
public class UserVoiceSignature {

    @Id
    @Column(name = "user_id")
    private Long userId;

    @Column(name = "content_type", nullable = false, length = 32)
    private String contentType;

    // PostgreSQL bytea 로 명시 — 기본 byte[] 매핑(oid)이면 ddl-auto:validate 가 V29 의 BYTEA 와 어긋나 기동이 실패한다.
    @JdbcTypeCode(SqlTypes.VARBINARY)
    @Column(nullable = false)
    private byte[] data;

    @Column(name = "byte_size", nullable = false)
    private int byteSize;

    @Column(name = "updated_at", nullable = false)
    private Instant updatedAt;

    protected UserVoiceSignature() {
        // for JPA
    }

    public UserVoiceSignature(Long userId, String contentType, byte[] data, Instant updatedAt) {
        this.userId = userId;
        this.contentType = contentType;
        this.data = data;
        this.byteSize = data.length;
        this.updatedAt = updatedAt;
    }

    public Long getUserId() {
        return userId;
    }

    public String getContentType() {
        return contentType;
    }

    public byte[] getData() {
        return data;
    }

    public int getByteSize() {
        return byteSize;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }
}
