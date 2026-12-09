package com.mirboard.infra.rest.me;

import static org.springframework.http.HttpStatus.UNAUTHORIZED;

import com.mirboard.domain.admin.AdminAuthorization;
import com.mirboard.domain.lobby.auth.AuthPrincipal;
import com.mirboard.domain.lobby.auth.GuestPolicy;
import com.mirboard.domain.sound.InvalidSoundClipException;
import com.mirboard.domain.sound.UserVoiceSignature;
import com.mirboard.domain.sound.UserVoiceSignatureRepository;
import com.mirboard.domain.sound.VoiceSignatureService;
import java.io.IOException;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.TimeUnit;
import org.springframework.core.io.ByteArrayResource;
import org.springframework.core.io.Resource;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.context.request.WebRequest;
import org.springframework.web.multipart.MultipartFile;
import org.springframework.web.server.ResponseStatusException;

/**
 * D-388 — 시그니처 사운드. 올리기·지우기는 본인({@code /api/me/voice}, 게스트 403 — D-117), 누구에게 있는지는 로그인한
 * 화면이 판 시작 때 한 번 묻고({@code /api/voices?userIds=}), 재생은 공개 비-{@code /api} 경로({@code /voices/{userId}} —
 * {@code <audio>} 는 Bearer 를 못 싣는다, 아바타 D-80·음성 클립 D-265 와 같은 이유), 운영자는 사람별 목록·지우기
 * ({@code /api/admin/voices}). 검증은 {@link VoiceSignatureService} 가 한다(컨트롤러에 룰 로직 없음).
 */
@RestController
public class VoiceSignatureController {

    private final VoiceSignatureService voices;
    private final AdminAuthorization adminAuth;

    public VoiceSignatureController(VoiceSignatureService voices, AdminAuthorization adminAuth) {
        this.voices = voices;
        this.adminAuth = adminAuth;
    }

    /** 올리기 — multipart {@code file}. 같은 사람은 덮어쓴다. 돌려주는 버전을 재생 주소에 붙인다. */
    @PostMapping("/api/me/voice")
    public MyVoiceResponse upload(@AuthenticationPrincipal AuthPrincipal me,
                                  @RequestParam("file") MultipartFile file) {
        requireMember(me);
        byte[] data;
        try {
            data = file == null ? null : file.getBytes();
        } catch (IOException e) {
            throw new InvalidSoundClipException("INVALID_SOUND", "녹음을 읽을 수 없어요");
        }
        UserVoiceSignature saved = voices.store(me.userId(), data);
        return new MyVoiceResponse(saved.getUpdatedAt().toEpochMilli(), saved.getContentType(), saved.getByteSize());
    }

    @DeleteMapping("/api/me/voice")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void delete(@AuthenticationPrincipal AuthPrincipal me) {
        requireMember(me);
        voices.delete(me.userId());
    }

    /** 물은 사람 중 시그니처 사운드가 있는 사람 → 버전(ms). 방 화면이 판 시작 때 앉은 사람들 것을 한 번 묻는다. */
    @GetMapping("/api/voices")
    public VoicesResponse versions(@AuthenticationPrincipal AuthPrincipal me,
                                   @RequestParam(name = "userIds", required = false) List<Long> userIds) {
        requireUserId(me);
        Set<Long> ids = userIds == null ? Set.of() : new LinkedHashSet<>(userIds);
        Map<String, Long> out = new LinkedHashMap<>();
        voices.versions(ids).forEach((id, version) -> out.put(String.valueOf(id), version));
        return new VoicesResponse(out);
    }

    /**
     * 공개 — 시그니처 사운드 파일. ETag 가 같으면 304. 본문을 {@code Resource} 로 돌려줘야 Spring 이 Range 요청에 206 으로 답한다 — Safari·iOS 의
     * {@code <audio>} 는 {@code Range: bytes=0-1} 로 먼저 묻고 206 이 아니면 재생하지 못한다(D-265 와 같다).
     */
    @GetMapping("/voices/{userId}")
    public ResponseEntity<Resource> play(@PathVariable long userId, WebRequest request) {
        UserVoiceSignature voice = voices.find(userId).orElse(null);
        if (voice == null) {
            return ResponseEntity.notFound().build();
        }
        String etag = "\"" + voice.getUpdatedAt().toEpochMilli() + "-" + voice.getByteSize() + "\"";
        CacheControl cache = CacheControl.maxAge(60, TimeUnit.SECONDS).mustRevalidate();
        if (request.checkNotModified(etag)) {
            return ResponseEntity.status(HttpStatus.NOT_MODIFIED).eTag(etag).cacheControl(cache).build();
        }
        return ResponseEntity.ok()
                .contentType(MediaType.parseMediaType(voice.getContentType()))
                .eTag(etag)
                .cacheControl(cache)
                .body(new ByteArrayResource(voice.getData()));
    }

    /** 운영자 — 사람별 목록(별명·형식·크기·버전). */
    @GetMapping("/api/admin/voices")
    public AdminVoicesResponse adminList(@AuthenticationPrincipal AuthPrincipal me) {
        adminAuth.requireAdmin(requireUserId(me));
        return new AdminVoicesResponse(
                voices.list().stream().map(VoiceSignatureController::view).toList(),
                VoiceSignatureService.MAX_BYTES);
    }

    /** 운영자 — 남이 듣는 소리라 불쾌한 녹음은 지운다(D-388 남은 위험). */
    @DeleteMapping("/api/admin/voices/{userId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void adminDelete(@AuthenticationPrincipal AuthPrincipal me, @PathVariable long userId) {
        adminAuth.requireAdmin(requireUserId(me));
        voices.delete(userId);
    }

    private static AdminVoiceView view(UserVoiceSignatureRepository.Summary s) {
        return new AdminVoiceView(s.getUserId(), s.getUsername(), s.getContentType(), s.getByteSize(),
                s.getUpdatedAt().toEpochMilli());
    }

    private static void requireMember(AuthPrincipal me) {
        requireUserId(me);
        // D-117 — 게스트(익명 일회용 신원)에게는 남이 듣는 소리를 올리는 표면을 열지 않는다.
        GuestPolicy.requireNotGuest(me);
    }

    private static long requireUserId(AuthPrincipal me) {
        if (me == null) {
            throw new ResponseStatusException(UNAUTHORIZED);
        }
        return me.userId();
    }

    public record MyVoiceResponse(long version, String contentType, int byteSize) {
    }

    public record VoicesResponse(Map<String, Long> voices) {
    }

    public record AdminVoiceView(long userId, String username, String contentType, int byteSize, long updatedAt) {
    }

    public record AdminVoicesResponse(List<AdminVoiceView> voices, int maxBytes) {
    }
}
