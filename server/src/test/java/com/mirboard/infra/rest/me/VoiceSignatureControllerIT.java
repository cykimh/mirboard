package com.mirboard.infra.rest.me;

import static org.assertj.core.api.Assertions.assertThat;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.multipart;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.content;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.header;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

import com.mirboard.domain.admin.AdminRole;
import com.mirboard.domain.admin.AdminRoleRepository;
import com.mirboard.domain.lobby.auth.GuestPolicy;
import com.mirboard.domain.lobby.auth.JwtService;
import com.mirboard.domain.lobby.auth.User;
import com.mirboard.domain.lobby.auth.UserRepository;
import com.mirboard.domain.sound.UserVoiceSignatureRepository;
import com.mirboard.domain.sound.VoiceSignatureService;
import java.nio.charset.StandardCharsets;
import java.time.Clock;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.boot.test.context.SpringBootTest;
import org.springframework.boot.testcontainers.service.connection.ServiceConnection;
import org.springframework.boot.webmvc.test.autoconfigure.AutoConfigureMockMvc;
import org.springframework.mock.web.MockMultipartFile;
import org.springframework.security.crypto.password.PasswordEncoder;
import org.springframework.test.context.DynamicPropertyRegistry;
import org.springframework.test.context.DynamicPropertySource;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.web.servlet.MockMvc;
import org.springframework.test.web.servlet.RequestBuilder;
import org.testcontainers.containers.GenericContainer;
import org.testcontainers.containers.PostgreSQLContainer;
import org.testcontainers.junit.jupiter.Container;
import org.testcontainers.junit.jupiter.Testcontainers;
import org.testcontainers.utility.DockerImageName;

/**
 * D-388 — 시그니처 사운드: 본인 올리기 → 버전 조회 → 공개 재생(ETag·Range) → 지우기 왕복, 게스트 403, 크기·형식 검증, 운영자 목록·지우기.
 * 풀 컨텍스트 기동이 V29 적용 + Hibernate 스키마 대조(BYTEA 매핑)도 검증한다.
 */
@SpringBootTest
@AutoConfigureMockMvc
@Testcontainers
@TestPropertySource(properties = {
        "mirboard.jwt.secret=voice-signature-controller-test-secret-32-bytes",
        // 올리기 버킷(EXPENSIVE_WRITE)이 테스트 여러 개를 막지 않게.
        "mirboard.ratelimit.enabled=false"
})
class VoiceSignatureControllerIT {

    @Container
    @ServiceConnection
    static final PostgreSQLContainer<?> POSTGRES = new PostgreSQLContainer<>("postgres:16-alpine");

    @Container
    static final GenericContainer<?> REDIS =
            new GenericContainer<>(DockerImageName.parse("redis:7-alpine")).withExposedPorts(6379);

    @DynamicPropertySource
    static void wireRedis(DynamicPropertyRegistry registry) {
        registry.add("spring.data.redis.host", REDIS::getHost);
        registry.add("spring.data.redis.port", REDIS::getFirstMappedPort);
    }

    private static final AtomicInteger SEQ = new AtomicInteger();

    @Autowired MockMvc mockMvc;
    @Autowired UserRepository userRepo;
    @Autowired AdminRoleRepository adminRoleRepo;
    @Autowired UserVoiceSignatureRepository voiceRepo;
    @Autowired JwtService jwtService;
    @Autowired PasswordEncoder passwordEncoder;
    @Autowired Clock clock;

    @BeforeEach
    void clean() {
        voiceRepo.deleteAll();
    }

    private User newUser(boolean admin) {
        User u = userRepo.save(User.create("vox" + SEQ.incrementAndGet(),
                passwordEncoder.encode("validpass1"), clock));
        if (admin) {
            adminRoleRepo.save(new AdminRole(u.getId(), clock.instant()));
        }
        return u;
    }

    private User newGuest() {
        return userRepo.save(User.create(GuestPolicy.PREFIX + "vx" + SEQ.incrementAndGet(),
                GuestPolicy.NO_LOGIN_HASH, clock));
    }

    private String bearer(User u) {
        return "Bearer " + jwtService.issue(u.getId(), u.getUsername()).token();
    }

    /** 앞머리가 webm(EBML) 인 가짜 녹음. */
    private static byte[] webm(int size) {
        byte[] d = new byte[size];
        d[0] = 0x1A;
        d[1] = 0x45;
        d[2] = (byte) 0xDF;
        d[3] = (byte) 0xA3;
        d[size - 1] = 7;
        return d;
    }

    private RequestBuilder upload(byte[] data, User as) {
        var req = multipart("/api/me/voice")
                .file(new MockMultipartFile("file", "voice.webm", "audio/webm;codecs=opus", data));
        if (as != null) {
            req.header("Authorization", bearer(as));
        }
        return req;
    }

    @Test
    void member_uploads_queries_plays_and_deletes() throws Exception {
        User me = newUser(false);
        User other = newUser(false);
        byte[] data = webm(4096);

        // 처음엔 아무에게도 없다.
        mockMvc.perform(get("/api/voices").param("userIds", me.getId() + "," + other.getId())
                        .header("Authorization", bearer(other)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.voices").isEmpty());
        mockMvc.perform(get("/voices/" + me.getId())).andExpect(status().isNotFound());

        // 올린다 — 선언 형식(codecs 가 붙은 이름)과 무관하게 앞머리로 webm.
        mockMvc.perform(upload(data, me))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.version").isNumber())
                .andExpect(jsonPath("$.contentType").value("audio/webm"))
                .andExpect(jsonPath("$.byteSize").value(4096));

        // 다른 사람이 판 시작 때 묻는다 — 시그니처 사운드가 있는 사람만 버전과 함께.
        mockMvc.perform(get("/api/voices").param("userIds", me.getId() + "," + other.getId())
                        .header("Authorization", bearer(other)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.voices['" + me.getId() + "']").isNumber())
                .andExpect(jsonPath("$.voices['" + other.getId() + "']").doesNotExist());
        // 조회는 로그인해야 한다.
        mockMvc.perform(get("/api/voices").param("userIds", String.valueOf(me.getId())))
                .andExpect(status().isUnauthorized());

        // 공개 재생(인증 없음) — 바이트·형식·ETag·캐시·Range 206.
        String etag = mockMvc.perform(get("/voices/" + me.getId()).param("v", "1"))
                .andExpect(status().isOk())
                .andExpect(content().contentType("audio/webm"))
                .andExpect(content().bytes(data))
                .andExpect(header().string("Cache-Control", "max-age=60, must-revalidate"))
                .andReturn().getResponse().getHeader("ETag");
        assertThat(etag).isNotBlank();
        mockMvc.perform(get("/voices/" + me.getId()).header("Range", "bytes=0-1"))
                .andExpect(status().isPartialContent())
                .andExpect(header().string("Content-Range", "bytes 0-1/" + data.length));
        mockMvc.perform(get("/voices/" + me.getId()).header("If-None-Match", etag))
                .andExpect(status().isNotModified());

        // 다시 녹음하면 덮어쓴다(사람당 하나).
        mockMvc.perform(upload(webm(1024), me)).andExpect(status().isOk());
        assertThat(voiceRepo.count()).isEqualTo(1);

        // 지우면 공개 경로에서 사라진다. 또 지워도 조용하다.
        mockMvc.perform(delete("/api/me/voice").header("Authorization", bearer(me))).andExpect(status().isNoContent());
        mockMvc.perform(delete("/api/me/voice").header("Authorization", bearer(me))).andExpect(status().isNoContent());
        mockMvc.perform(get("/voices/" + me.getId())).andExpect(status().isNotFound());
    }

    @Test
    void guests_and_anonymous_cannot_upload() throws Exception {
        User guest = newGuest();
        mockMvc.perform(upload(webm(256), guest))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("GUEST_FORBIDDEN"));
        mockMvc.perform(delete("/api/me/voice").header("Authorization", bearer(guest)))
                .andExpect(status().isForbidden());
        mockMvc.perform(upload(webm(256), null)).andExpect(status().isUnauthorized());
        assertThat(voiceRepo.count()).isZero();
    }

    @Test
    void oversize_empty_and_non_audio_are_rejected() throws Exception {
        User me = newUser(false);
        mockMvc.perform(upload(webm(VoiceSignatureService.MAX_BYTES + 1), me))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("VOICE_TOO_LARGE"));
        mockMvc.perform(upload(new byte[0], me))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("INVALID_SOUND"));
        byte[] text = "<html><script>alert(1)</script></html>".getBytes(StandardCharsets.UTF_8);
        mockMvc.perform(upload(text, me))
                .andExpect(status().isBadRequest())
                .andExpect(jsonPath("$.error.code").value("UNSUPPORTED_SOUND_TYPE"));
        assertThat(voiceRepo.count()).isZero();
    }

    @Test
    void admin_lists_and_deletes_anyones_voice() throws Exception {
        User admin = newUser(true);
        User user = newUser(false);
        mockMvc.perform(upload(webm(512), user)).andExpect(status().isOk());

        // 운영자가 아니면 403.
        mockMvc.perform(get("/api/admin/voices").header("Authorization", bearer(user)))
                .andExpect(status().isForbidden())
                .andExpect(jsonPath("$.error.code").value("NOT_ADMIN"));
        mockMvc.perform(delete("/api/admin/voices/" + user.getId()).header("Authorization", bearer(user)))
                .andExpect(status().isForbidden());

        mockMvc.perform(get("/api/admin/voices").header("Authorization", bearer(admin)))
                .andExpect(status().isOk())
                .andExpect(jsonPath("$.voices.length()").value(1))
                .andExpect(jsonPath("$.voices[0].userId").value(user.getId()))
                .andExpect(jsonPath("$.voices[0].username").value(user.getUsername()))
                .andExpect(jsonPath("$.voices[0].byteSize").value(512))
                .andExpect(jsonPath("$.maxBytes").value(VoiceSignatureService.MAX_BYTES));

        mockMvc.perform(delete("/api/admin/voices/" + user.getId()).header("Authorization", bearer(admin)))
                .andExpect(status().isNoContent());
        mockMvc.perform(get("/voices/" + user.getId())).andExpect(status().isNotFound());
        assertThat(voiceRepo.count()).isZero();
    }
}
