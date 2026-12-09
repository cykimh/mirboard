package com.mirboard.domain.sound;

import java.time.Clock;
import java.time.Instant;
import java.time.temporal.ChronoUnit;
import java.util.Collection;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import org.springframework.stereotype.Service;

/**
 * D-388 — 시그니처 사운드 저장·검증. 사람당 한 개(덮어쓰기), 크기는 {@link #MAX_BYTES} 이하, 형식은 요청이 선언한 Content-Type 을 믿지 않고
 * <b>파일 앞머리 바이트</b>로 판정한다(D-265 {@link SoundClipService#sniff} 재사용 — 브라우저 녹음 webm·ogg opus, iOS Safari mp4/aac).
 * 게스트 금지는 인증 주체를 아는 컨트롤러가 {@code GuestPolicy} 로 막는다.
 */
@Service
public class VoiceSignatureService {

    /** 시그니처 사운드 최대 크기. 2초 녹음(opus 64kbps ≈ 16KB, Safari AAC ≈ 32KB)에 넉넉하다. */
    public static final int MAX_BYTES = 50 * 1024;

    /** 한 번에 물을 수 있는 사람 수 — 한 방 최대 인원의 두 배쯤. */
    public static final int MAX_QUERY_USERS = 16;

    private final UserVoiceSignatureRepository voices;
    private final Clock clock;

    public VoiceSignatureService(UserVoiceSignatureRepository voices, Clock clock) {
        this.voices = voices;
        this.clock = clock;
    }

    /** 올리기(같은 사람은 덮어쓴다). 저장한 시그니처 사운드를 돌려준다. */
    public UserVoiceSignature store(long userId, byte[] data) {
        if (data == null || data.length == 0) {
            throw new InvalidSoundClipException("INVALID_SOUND", "녹음이 비어 있어요");
        }
        if (data.length > MAX_BYTES) {
            throw new InvalidSoundClipException("VOICE_TOO_LARGE", "녹음이 너무 커요(최대 50KB)");
        }
        String contentType = SoundClipService.sniff(data);
        if (contentType == null) {
            throw new InvalidSoundClipException("UNSUPPORTED_SOUND_TYPE", "지원하지 않는 녹음 형식이에요");
        }
        // 버전(= updated_at 밀리초)이 저장 정밀도에 잘려 달라지지 않게 밀리초로 맞춘다.
        Instant now = Instant.now(clock).truncatedTo(ChronoUnit.MILLIS);
        // user_id 가 assigned PK 라 save() 는 upsert.
        return voices.save(new UserVoiceSignature(userId, contentType, data, now));
    }

    /** 지우기. 없어도 조용히 지나간다. */
    public void delete(long userId) {
        if (voices.existsById(userId)) {
            voices.deleteById(userId);
        }
    }

    public Optional<UserVoiceSignature> find(long userId) {
        return voices.findById(userId);
    }

    /**
     * 물은 사람 중 시그니처 사운드가 있는 사람 → 버전(바뀐 시각 ms). 없는 사람은 빠진다. {@link #MAX_QUERY_USERS} 명을 넘기면 거절한다.
     */
    public Map<Long, Long> versions(Collection<Long> userIds) {
        if (userIds.size() > MAX_QUERY_USERS) {
            throw new InvalidSoundClipException("TOO_MANY_USERS",
                    "한 번에 최대 " + MAX_QUERY_USERS + "명까지 물을 수 있어요");
        }
        Map<Long, Long> out = new LinkedHashMap<>();
        if (userIds.isEmpty()) {
            return out;
        }
        for (UserVoiceSignatureRepository.Version v : voices.findVersions(userIds)) {
            out.put(v.getUserId(), v.getUpdatedAt().toEpochMilli());
        }
        return out;
    }

    /** 운영자 목록. */
    public List<UserVoiceSignatureRepository.Summary> list() {
        return voices.findSummaries();
    }
}
