package com.mirboard.domain.sound;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.time.Instant;
import java.time.ZoneOffset;
import java.util.List;
import java.util.Set;
import java.util.stream.LongStream;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;

/** D-388 — 시그니처 사운드: 크기·형식 검증(앞머리 바이트), 덮어쓰기, 버전 조회 상한. */
class VoiceSignatureServiceTest {

    private UserVoiceSignatureRepository repo;
    private VoiceSignatureService service;

    @BeforeEach
    void setUp() {
        repo = mock(UserVoiceSignatureRepository.class);
        when(repo.save(any())).thenAnswer(inv -> inv.getArgument(0));
        Clock clock = Clock.fixed(Instant.parse("2026-12-09T03:00:00.123456Z"), ZoneOffset.UTC);
        service = new VoiceSignatureService(repo, clock);
    }

    private static byte[] webm(int size) {
        byte[] d = new byte[size];
        d[0] = 0x1A;
        d[1] = 0x45;
        d[2] = (byte) 0xDF;
        d[3] = (byte) 0xA3;
        return d;
    }

    private static byte[] mp4(int size) {
        byte[] d = new byte[size];
        byte[] ftyp = "ftypM4A ".getBytes(StandardCharsets.US_ASCII);
        System.arraycopy(ftyp, 0, d, 4, ftyp.length);
        return d;
    }

    @Test
    void stores_browser_recordings_with_sniffed_type_and_millis_version() {
        UserVoiceSignature saved = service.store(7L, webm(2_000));
        assertThat(saved.getUserId()).isEqualTo(7L);
        assertThat(saved.getContentType()).isEqualTo("audio/webm");
        assertThat(saved.getByteSize()).isEqualTo(2_000);
        assertThat(saved.getUpdatedAt()).isEqualTo(Instant.parse("2026-12-09T03:00:00.123Z"));

        // iOS Safari 녹음(mp4/aac)도 받는다.
        assertThat(service.store(7L, mp4(2_000)).getContentType()).isEqualTo("audio/mp4");
    }

    @Test
    void rejects_empty_too_large_and_unknown_formats() {
        assertThatThrownBy(() -> service.store(7L, new byte[0]))
                .isInstanceOfSatisfying(InvalidSoundClipException.class, e -> assertThat(e.code()).isEqualTo("INVALID_SOUND"));
        assertThatThrownBy(() -> service.store(7L, webm(VoiceSignatureService.MAX_BYTES + 1)))
                .isInstanceOfSatisfying(InvalidSoundClipException.class, e -> assertThat(e.code()).isEqualTo("VOICE_TOO_LARGE"));
        assertThatThrownBy(() -> service.store(7L, new byte[64]))
                .isInstanceOfSatisfying(InvalidSoundClipException.class,
                        e -> assertThat(e.code()).isEqualTo("UNSUPPORTED_SOUND_TYPE"));
        verify(repo, never()).save(any());
        // 상한 바로 아래는 받는다.
        assertThat(service.store(7L, webm(VoiceSignatureService.MAX_BYTES)).getByteSize())
                .isEqualTo(VoiceSignatureService.MAX_BYTES);
    }

    @Test
    void versions_maps_only_users_with_a_voice_and_caps_the_query() {
        UserVoiceSignatureRepository.Version v = new UserVoiceSignatureRepository.Version() {
            @Override
            public Long getUserId() {
                return 3L;
            }

            @Override
            public Instant getUpdatedAt() {
                return Instant.ofEpochMilli(1234L);
            }
        };
        when(repo.findVersions(any())).thenReturn(List.of(v));
        assertThat(service.versions(Set.of(3L, 4L))).containsExactly(java.util.Map.entry(3L, 1234L));
        assertThat(service.versions(Set.of())).isEmpty();

        List<Long> tooMany = LongStream.rangeClosed(1, VoiceSignatureService.MAX_QUERY_USERS + 1).boxed().toList();
        assertThatThrownBy(() -> service.versions(tooMany))
                .isInstanceOfSatisfying(InvalidSoundClipException.class, e -> assertThat(e.code()).isEqualTo("TOO_MANY_USERS"));
    }

    @Test
    void delete_is_quiet_when_missing() {
        when(repo.existsById(9L)).thenReturn(false);
        service.delete(9L);
        verify(repo, never()).deleteById(9L);
        when(repo.existsById(9L)).thenReturn(true);
        service.delete(9L);
        verify(repo).deleteById(9L);
    }
}
