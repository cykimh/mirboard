# 시그니처 사운드 — D-388

> 상태: 구현(브랜치 `control/signature-voice`). 결정 이력은 `docs/decisions.md` D-388.

## 1. 무엇을

가입한 사람이 **짧은 시그니처 사운드 하나**(최대 2초)를 녹음해 두면, 게임에서 **그 사람이 주인공인 잘 된 순간**에 기본 음성 대신 그 시그니처 사운드가
모두에게 나온다. 복잡하면 안 하니까 **시그니처 사운드 하나**(순간마다 다른 녹음 없음 — 사용자 결정).

- **누가 녹음**: 가입한 사람만. 게스트는 403(`GuestPolicy`), 봇은 없다.
- **녹음 창**: 회원가입 직후 첫 메인 화면에서 한 번 "시그니처 사운드 녹음하기" 창이 뜬다. [건너뛰기]·[저장] 어느 쪽이든 이 브라우저·이
  계정 기준으로 다시 안 뜬다(`localStorage` `mirboard.signature.prompt.{userId}`). 내 프로필의 "시그니처 사운드" 칸에서 다시 녹음·듣기·지우기.
- **녹음 방법**: [꾹 눌러 녹음] 을 누르는 동안 `MediaRecorder` 로 녹음, 떼거나 2초가 되면 멈춤 → 들어 보기 → [저장]/[다시].
  마이크 권한 거부·`MediaRecorder` 미지원은 토스트로 알리고 조용히 넘어간다(D-157).
- **듣는 쪽**: 게임판 ⋮ 메뉴(공용 `GameMenu`)의 "다른 사람 시그니처 사운드"(기본 켬, `localStorage` `mirboard.voice.others`). 끄면 남의 시그니처 사운드
  대신 지금 그대로(기본 음성 또는 무음). 내 시그니처 사운드는 이 설정과 무관하다. 효과음 끄기(`mirboard.sfxMuted`)면 전부 꺼진다.
- **없을 때**: 꺼져 있거나 시그니처 사운드가 없거나 불러오기·재생이 실패하면 지금 그대로 — `voiceClips.playVoice` 의 기본 음성(올린 파일 →
  `speechSynthesis` → 무음). 기본 음성 키가 없던 순간(티츄 폭탄 등)은 시그니처 사운드가 있을 때만 나오고 없으면 무음(기존 효과음은 그대로).

## 2. 서버

### 2.1 테이블 — `V29__user_voice_signatures.sql`

`users` 에 컬럼을 더하지 않는다(CLAUDE.md 개인정보 원칙 — 아바타 `user_avatars` V5·D-80 과 같은 모양).

| 열 | 형 | 비고 |
|---|---|---|
| `user_id` | BIGINT PK | `users(id)` FK, ON DELETE CASCADE |
| `content_type` | VARCHAR(32) | 앞머리 바이트로 판정한 값(요청의 Content-Type 을 믿지 않는다) |
| `data` | BYTEA | 50KB 이하(서버 검증) — 엔티티는 `@JdbcTypeCode(SqlTypes.VARBINARY)` |
| `byte_size` | INTEGER | 목록용(바이트를 읽지 않고) |
| `updated_at` | TIMESTAMP | 버전(ms) — 재생 주소 `?v=` |

### 2.2 엔드포인트

| 메서드·경로 | 누가 | 하는 일 |
|---|---|---|
| `POST /api/me/voice` (multipart `file`) | 본인(게스트 403) | 올리기(덮어쓰기) → `{version}`. 버킷 `expensive-write` |
| `DELETE /api/me/voice` | 본인(게스트 403) | 지우기 → 204 |
| `GET /api/voices?userIds=1,2,3` | 로그인 | 그중 시그니처 사운드가 있는 사람 → `{voices: {"1": 버전}}`. 한 번에 최대 16명 |
| `GET /voices/{userId}` | 공개(비-`/api`) | 파일. ETag·60초 재검증, `Resource` 본문이라 Range 206(iOS `<audio>`) |
| `GET /api/admin/voices` | 운영자 | 사람별 목록(별명·크기·형식·바뀐 시각) |
| `DELETE /api/admin/voices/{userId}` | 운영자 | 지우기 → 204 |

검증(크기·형식)은 `domain.sound.VoiceSignatureService` — 형식 판정은 D-265 `SoundClipService.sniff` 를 그대로 쓴다(webm·ogg opus,
mp4/aac — iOS Safari 녹음 포함, mp3·wav 도 받는다). 오류 코드: `VOICE_TOO_LARGE`, `INVALID_SOUND`, `UNSUPPORTED_SOUND_TYPE`(400).
재생 시간(2초)은 서버가 재지 않는다 — 크기 50KB 가 상한(64kbps 2초 ≈ 16KB, iOS AAC 2초 ≈ 32KB).

## 3. 게임별 순간

순간 → 주인공 좌석은 게임 폴더의 `*Signature.ts` 한 파일(순수 함수, sink 가 공개 이벤트를 적용한 뒤 부른다). 좌석 → userId 는 방
화면(`RoomPage`)이 등록한 좌석 표, 재생은 공용 `features/sound/signatureVoice.playSignatureMoments` 하나.

| 게임 | 순간(공개 이벤트) | 주인공 | 시그니처 사운드가 없으면 |
|---|---|---|---|
| 얏추 | 굴림에서 요트·포카드·라지 스트레이트(`DICE_ROLLED` 후보 점수) | 굴린 사람 | 내 굴림만 기본 음성 `yacht.made.*`(D-265 그대로), 남의 굴림은 무음 |
| 원카드 | "원카드!" 외침(`RACE_RESOLVED` CALLED) | 누른 사람 | 기본 음성 `onecard.call`(모두) |
| 윷마당 | 윷·모(`YUT_THROWN`·`THROWS_OFFERED`·다시 던지기 카드) | 던진 사람 | 기본 음성 `yutmadang.throw.*`(모두) |
| 티츄 | 폭탄(`PLAYED` BOMB·STRAIGHT_FLUSH_BOMB) | 낸 사람 | 무음 |
| 티츄 | 티츄·그랜드 티츄 선언자가 1등으로 나감(`PLAYER_FINISHED` 첫째) | 나간 사람 | 무음 |
| 스컬킹 | 스컬킹으로 해적 잡기(`TRICK_TAKEN` 이긴 카드 스컬킹 + 트릭에 해적·해적 티그리스) | 트릭을 딴 사람 | 무음 |
| 구름항로 | 남의 땅 인수(`TAKEN_OVER`) | 산 사람 | 무음 |
| 씨앗포 | 남을 탈락시킨 한 발(`SHOT_RESOLVED` 의 `eliminated` 에 다른 편) | 쏜 사람 | 무음 — 재생 연출 길이(`durationMs`) 뒤 |
| 별자리 수판 | 퍼즐 1등 완성(`SOLVED` place 1) | 푼 사람 | 무음 |
| 낱말 온도 | 정답 맞힘(`GUESSES_REVEALED` correct) | 맞힌 사람(여럿이면 시그니처 사운드 있는 첫 사람) | 무음 |
| 오목 | 5목 완성 = 판 끝(아래 공통 순간, 5목을 만든 `causeSeat` 먼저) | 이긴 사람 | 무음 |
| 담바둑 | 판 끝 1위(아래 공통 순간) | 1위 | 무음 |
| **공통** | **판 끝 1위**(`MATCH_ENDED`) — 팀전은 이긴 팀(티츄 MVP 먼저), 비김·혼자 판은 없음 | 1위 | 무음 |

- **판 끝 1위**는 승패음(`matchOutcomeCue`)이 결과 카드와 함께 울린 뒤에 나오게 `MATCH_ENDED` 를 받은 때부터
  `END_SIGNATURE_DELAY_MS`(= 판 끝 붙잡기 상한 `END_HOLD_MAX_MS` 2초 + 승패음 길이 1.1초) 뒤에 낸다.
- **한 순간에 한 번만**: 순간 id(`방:순번:종류`)를 모듈 기록에 적고 같은 id 는 다시 내지 않는다(resync·다시 그리기·다시 마운트에도 —
  스냅샷은 sink 의 이벤트 길을 지나지 않는다). 같은 사람의 시그니처 사운드는 4초 안에 다시 내지 않는다(별자리 1등 완성 직후 판 끝 1위 등).
- 공용 코드는 게임 폴더를 import 하지 않는다(`sharedBoundary.test`) — 게임 sink 가 공용 함수를 부른다. 모든 게임 sink 가 부르는지는
  `features/sound/signatureCoverage.test` 가 원문으로 본다.

## 4. 클라 부품

- `api/voices.ts` — 위 엔드포인트.
- `features/sound/signatureVoice.ts` — 좌석 표 등록(`useSignatureSeats`, 방 화면 한 곳), 미리 받기(판 시작·앉은 사람이 바뀔 때 한 번
  `GET /api/voices` → `<audio preload>`), 재생(`playSignatureMoments`·`playSignature`), "다른 사람 시그니처 사운드" 설정 스토어.
- `features/profile/SignatureRecorder.tsx` — 녹음 창(꾹 눌러 녹음·들어 보기·저장·다시), `SignatureVoicePanel`(프로필 칸),
  `SignaturePrompt`(가입 직후 첫 메인 한 번).
- 운영자: `/admin/sounds` 맨 아래 "시그니처 사운드" 칸 — 사람별 듣기·지우기.

## 5. 남은 위험

- **남이 듣는 소리**다 — 욕설·불쾌한 소리를 녹음할 수 있다. 대응: 운영자 삭제(`/admin/sounds` 의 사람별 목록), 듣는 쪽 끄기(메뉴
  "다른 사람 시그니처 사운드"), 길이 2초·크기 50KB 상한. 신고 버튼은 아직 없다(필요해지면 채팅 신고 D-93 처럼).
- 녹음 형식은 브라우저마다 다르다(Chrome·Firefox webm/ogg opus, Safari mp4/aac). Safari 녹음을 Chrome 이 듣는 것은 되지만
  옛 Safari 가 webm 을 못 트는 경우가 있다 — 그때는 재생 실패로 기본 음성으로 넘어간다.
- 첫 소리는 브라우저 자동 재생 규칙에 막힐 수 있다(사용자 동작 전) — 기본 음성과 같이 조용히 넘어간다.
- 휴대폰 실기기(iOS Safari·Android Chrome) 마이크 녹음·재생은 사람이 확인해야 한다.
