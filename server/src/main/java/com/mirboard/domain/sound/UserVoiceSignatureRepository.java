package com.mirboard.domain.sound;

import java.time.Instant;
import java.util.Collection;
import java.util.List;
import org.springframework.data.jpa.repository.JpaRepository;
import org.springframework.data.jpa.repository.Query;
import org.springframework.data.repository.query.Param;

/** D-388 — 시그니처 사운드 저장소. 조회용 투영은 파일 바이트를 읽지 않는다. */
public interface UserVoiceSignatureRepository extends JpaRepository<UserVoiceSignature, Long> {

    /** 버전 조회용 — 물은 사람 중 시그니처 사운드가 있는 사람만. */
    @Query("select v.userId as userId, v.updatedAt as updatedAt from UserVoiceSignature v where v.userId in :userIds")
    List<Version> findVersions(@Param("userIds") Collection<Long> userIds);

    /** 운영자 목록 — 별명을 붙인다. 최근 바뀐 것부터. */
    @Query("select v.userId as userId, u.username as username, v.contentType as contentType, v.byteSize as byteSize, "
            + "v.updatedAt as updatedAt from UserVoiceSignature v, com.mirboard.domain.lobby.auth.User u "
            + "where u.id = v.userId order by v.updatedAt desc")
    List<Summary> findSummaries();

    interface Version {
        Long getUserId();

        Instant getUpdatedAt();
    }

    interface Summary {
        Long getUserId();

        String getUsername();

        String getContentType();

        int getByteSize();

        Instant getUpdatedAt();
    }
}
