package com.mirboard.domain.lobby.room;

import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.game.core.RoomOption;
import com.mirboard.domain.lobby.auth.BotUserRegistry;
import com.mirboard.infra.metrics.MirboardMetrics;
import java.security.SecureRandom;
import java.time.Clock;
import java.time.Instant;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Optional;
import java.util.Random;
import java.util.UUID;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Service;

@Service
public class RoomService {

    private static final Logger log = LoggerFactory.getLogger(RoomService.class);

    private final RoomRepository repository;
    private final GameRegistry games;
    private final Clock clock;
    /** D-116 — 로컬 발행만. GameStartingEvent 가 다른 인스턴스에서 또 처리되면 라운드를 재딜링한다. */
    private final ApplicationEventPublisher events;
    private final MirboardMetrics metrics;
    private final Random random;
    private final BotUserRegistry bots;

    @Autowired
    public RoomService(RoomRepository repository,
                       GameRegistry games,
                       Clock clock,
                       ApplicationEventPublisher events,
                       MirboardMetrics metrics,
                       BotUserRegistry bots) {
        this(repository, games, clock, events, metrics, bots, new SecureRandom());
    }

    /** Phase 8C — 테스트에서 시드 고정 Random 을 주입할 수 있도록 분리한 생성자. */
    public RoomService(RoomRepository repository,
                       GameRegistry games,
                       Clock clock,
                       ApplicationEventPublisher events,
                       MirboardMetrics metrics,
                       BotUserRegistry bots,
                       Random random) {
        this.repository = repository;
        this.games = games;
        this.clock = clock;
        this.events = events;
        this.metrics = metrics;
        this.bots = bots;
        this.random = random;
    }

    /** Phase 12 — 기본 목표점수 (방 생성 시 미지정 시). */
    public static final int DEFAULT_TARGET_SCORE = 1000;
    /** Phase 13D — 기본 턴 제한 (0=끔). */
    public static final int DEFAULT_TURN_SECONDS = 0;
    /** D-81 — 기본 판돈 (0=내기 없음). */
    public static final int DEFAULT_STAKE = 0;
    /** D-81 — 허용 판돈(가상 칩). 0=내기 없음. 임의값/음수 차단. */
    public static final java.util.Set<Integer> ALLOWED_STAKES =
            java.util.Set.of(0, 10, 50, 100, 500);

    /**
     * 인원을 받지 않는 짧은 오버로드들은 "생략"의 뜻이 둘로 갈린다 — 받지 않은 턴 제한은 {@link #DEFAULT_TURN_SECONDS}
     * (0=끔)를 <b>명시</b>해 넘기고, 인원은 null(게임 선언 {@code defaultPlayers()}, D-131)로 넘긴다. 턴 제한까지 게임 선언
     * ({@code defaultTurnSeconds()})을 따르려면 마지막 오버로드에 null 을 넘긴다(운영 호출자 {@code RoomController} 가 그렇게
     * 한다 — REST 요청에서 필드를 뺀 것이 "생략"이다). 짧은 오버로드는 테스트용이라 바꾸지 않았다(null 이면 원카드 테스트에
     * 선언값 30초 턴이 생긴다, {@code docs/plans/onecard.md} §9).
     */
    public Room createRoom(long hostUserId, String name, String gameType) {
        return createRoom(hostUserId, name, gameType, TeamPolicy.SEQUENTIAL, false,
                DEFAULT_TARGET_SCORE, DEFAULT_TURN_SECONDS);
    }

    public Room createRoom(long hostUserId, String name, String gameType, TeamPolicy teamPolicy) {
        return createRoom(hostUserId, name, gameType, teamPolicy, false, DEFAULT_TARGET_SCORE,
                DEFAULT_TURN_SECONDS);
    }

    public Room createRoom(long hostUserId, String name, String gameType,
                           TeamPolicy teamPolicy, boolean fillWithBots) {
        return createRoom(hostUserId, name, gameType, teamPolicy, fillWithBots,
                DEFAULT_TARGET_SCORE, DEFAULT_TURN_SECONDS);
    }

    public Room createRoom(long hostUserId, String name, String gameType,
                           TeamPolicy teamPolicy, boolean fillWithBots, int targetScore) {
        return createRoom(hostUserId, name, gameType, teamPolicy, fillWithBots, targetScore,
                DEFAULT_TURN_SECONDS);
    }

    public Room createRoom(long hostUserId, String name, String gameType,
                           TeamPolicy teamPolicy, boolean fillWithBots, int targetScore,
                           int turnSeconds) {
        return createRoom(hostUserId, name, gameType, teamPolicy, fillWithBots, targetScore,
                turnSeconds, DEFAULT_STAKE);
    }

    public Room createRoom(long hostUserId, String name, String gameType,
                           TeamPolicy teamPolicy, boolean fillWithBots, int targetScore,
                           int turnSeconds, int stake) {
        return createRoom(hostUserId, name, gameType, teamPolicy, fillWithBots, targetScore,
                turnSeconds, stake, null);
    }

    /**
     * Phase 9B — `fillWithBots=true` 면 createRoom 직후 capacity 가 찰 때까지 시드 봇을
     * 자동 join. capacity 도달 시 일반 joinRoom 흐름과 동일하게 IN_GAME 전이 +
     * GameStartingEvent 발행.
     *
     * Phase 12 — `targetScore` 매치 종료 목표점수 (기본 1000).
     * Phase 13D — `turnSeconds` 개인 턴 제한 (0=끔). 타이머는 매치 상태가 아니라
     * 방 메타라 TichuMatchState 까진 흘리지 않고 스케줄러가 room 으로 참조.
     * D-81 — `stake` 판돈(가상 칩, 0=내기 없음). 허용값 외/음수는 거절하고,
     * stake>0 이면 봇 채우기 금지(봇=무한 잔액 → 칩 파밍 방지).
     * D-99 — `requestedCapacity` 방 인원. 게임이 정한 `minPlayers()..maxPlayers()` 를 벗어나면
     * InvalidCapacityException. 티츄는 min=max=4 라 4 또는 미지정만 통과한다.
     * D-131 — 생략(null)한 인원·턴 제한은 게임 선언 `def.defaultPlayers()`·`def.defaultTurnSeconds()` 다(방 만들기 모달의
     * 처음 선택과 같은 값, D-130). 티츄·스컬킹은 선언이 예전 생략 기본(최대 인원·끔)과 같아 동작이 바뀌지 않는다.
     */
    public Room createRoom(long hostUserId, String name, String gameType,
                           TeamPolicy teamPolicy, boolean fillWithBots, int targetScore,
                           Integer requestedTurnSeconds, int stake, Integer requestedCapacity) {
        GameDefinition def = games.require(gameType);
        if (def.status() != GameStatus.AVAILABLE) {
            throw new com.mirboard.domain.game.core.GameNotFoundException(gameType);
        }
        if (!ALLOWED_STAKES.contains(stake)) {
            throw new InvalidStakeException(stake);
        }
        if (stake > 0 && fillWithBots) {
            throw new StakedRoomNoBotsException();
        }
        requireSupportedRoomOptions(def, targetScore, stake);
        // D-176 — 게임이 선언한 맵 옵션은 기본값으로 시작한다(값은 늘 맵에 있다 — 봇을 나중에 채워도 그 값을 쓴다).
        // 정원 상한은 그 옵션일 때의 정원이다(기본 maxPlayers — 세 게임은 그대로).
        java.util.Map<RoomOption, String> options = RoomOption.resolve(def.supportedRoomOptions(), java.util.Map.of());
        int maxCapacity = capacityOf(def, options);
        int capacity = requestedCapacity == null ? Math.min(def.defaultPlayers(), maxCapacity) : requestedCapacity;
        int turnSeconds = requestedTurnSeconds == null ? def.defaultTurnSeconds() : requestedTurnSeconds;
        if (capacity < def.minPlayers() || capacity > maxCapacity) {
            throw new InvalidCapacityException(capacity, def.minPlayers(), maxCapacity);
        }
        String roomId = UUID.randomUUID().toString();
        long now = Instant.now(clock).toEpochMilli();
        java.util.Map<String, String> optionFields = new java.util.LinkedHashMap<>();
        options.forEach((option, value) -> optionFields.put(option.hashField(), value));
        // D-290 — 방장이 대기실에서 고를 수 있는 정원 범위(화면이 게임 규칙 없이 "최대 인원" 조절을 그린다).
        optionFields.put(CAP_MIN_FIELD, Integer.toString(def.playersToStart(options)));
        optionFields.put(CAP_MAX_FIELD, Integer.toString(maxCapacity));
        repository.create(roomId, hostUserId, name, gameType, capacity, now, teamPolicy,
                fillWithBots, targetScore, turnSeconds, stake, optionFields);
        Room room = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(room));
        metrics.roomOpened(gameType);
        log.info("Room created: roomId={} gameType={} hostUserId={} capacity={} teamPolicy={} fillWithBots={} targetScore={} turnSeconds={} stake={}",
                roomId, gameType, hostUserId, capacity, teamPolicy, fillWithBots,
                targetScore, turnSeconds, stake);

        if (fillWithBots) {
            int seatsToFill = capacity - 1;  // host 1 명 이미 들어가 있음.
            // 호스트가 봇일 수 있으므로 (테스트용 all-bot 시나리오) — 호스트와 다른 봇만 선택.
            List<Long> botIds = bots.getBotIds().stream()
                    .filter(id -> id != hostUserId)
                    .limit(seatsToFill)
                    .toList();
            if (botIds.size() < seatsToFill) {
                throw new IllegalStateException(
                        "Not enough distinct bots to fill " + seatsToFill + " seats");
            }
            log.info("Auto-joining bots: roomId={} botIds={}", roomId, botIds);
            for (long botId : botIds) {
                room = joinRoom(roomId, botId);
            }
            // Phase 16(#2) — 봇은 자동 ready. all-bot 시나리오(호스트도 봇)면 마지막 봇 ready 에서 전원 ready → 자동 시작.
            for (long pid : getRoom(roomId).playerIds()) {
                if (bots.isBot(pid)) {
                    room = setReady(roomId, pid, true);
                }
            }
            // D-136 — 봇과 연습 방은 대기실이 없다. 사람 방장의 준비까지 넣어 기존 시작 길(room_ready.lua → onGameStart)로 곧바로 시작.
            if (room.status() == RoomStatus.WAITING) {
                room = setReady(roomId, hostUserId, true);
            }
        }
        return room;
    }

    /**
     * D-106 — 게임이 쓰지 않는 방 설정에 <b>기본값 아닌 값</b>이 오면 거절한다.
     *
     * <p>기본값은 통과시킨다. 클라가 늘 `targetScore:1000` 을 보내던 시절의 호출부와
     * 기존 테스트를 깨지 않으면서, "의도적으로 설정한 값"만 잡기 위해서다. 예컨대 스컬킹
     * 방에 stake=100 이 오면 여기서 막힌다 — 예전엔 통과한 뒤 `RoomChipService` 가 조용히
     * return 해서 칩 없이 봇만 금지된 방이 만들어졌다.
     *
     * <p><b>`teamPolicy` 는 검사하지 않는다</b>(D-106 정정). 좌석 정책은 게임 중립이다 —
     * `domain.game` 에 `TeamPolicy` 참조가 0건이고, `RANDOM` 은 {@link #onGameStart} 에서
     * 좌석 순서를 섞을 뿐이다. 개인전에서도 좌석 순서 = 턴 순서라 의미가 있으므로,
     * `TEAMS` 는 UI 라벨("팀 배정" vs "좌석 순서")만 가른다.
     */
    private static void requireSupportedRoomOptions(GameDefinition def, int targetScore,
                                                    int stake) {
        var supported = def.supportedRoomOptions();
        if (targetScore != DEFAULT_TARGET_SCORE && !supported.contains(RoomOption.TARGET_SCORE)) {
            throw new UnsupportedRoomOptionException(def.id(), RoomOption.TARGET_SCORE);
        }
        if (stake != DEFAULT_STAKE && !supported.contains(RoomOption.BETTING)) {
            throw new UnsupportedRoomOptionException(def.id(), RoomOption.BETTING);
        }
    }

    /**
     * D-176 — 이 방이 실제로 쓰는 맵 옵션 값(게임이 선언한 것만, 없으면 기본값). 정원·시작 인원 계산과 엔진 전달이 같은 값을 본다.
     */
    public static java.util.Map<RoomOption, String> effectiveOptions(GameDefinition def, Room room) {
        return RoomOption.resolve(def.supportedRoomOptions(), room.options());
    }

    /** D-290 — 방 해시의 정원 범위 필드(게임이 지금 방 옵션으로 정한 시작 인원·정원). */
    static final String CAP_MIN_FIELD = "capMin";
    static final String CAP_MAX_FIELD = "capMax";
    /** D-290 — 대기실에서 내보낸 사람의 그 방 재입장 금지(초). 링크를 다시 눌러 곧바로 돌아오는 것만 막는다. */
    public static final int KICK_REJOIN_BLOCK_SECONDS = 60;

    /** D-176 — 게임이 정한 정원. 게임 정의가 범위 밖 값을 내면 정의 버그라 바로 드러낸다. */
    private static int capacityOf(GameDefinition def, java.util.Map<RoomOption, String> options) {
        int capacity = def.capacityFor(options);
        if (capacity < def.minPlayers() || capacity > def.maxPlayers()) {
            throw new IllegalStateException(def.id() + ".capacityFor out of " + def.minPlayers() + ".."
                    + def.maxPlayers() + ": " + capacity);
        }
        return capacity;
    }

    /**
     * Phase 8C — WAITING 중 호스트가 좌석 정책을 변경. IN_GAME 이후엔 호출 불가.
     *
     * <p>이름은 `teamPolicy` 지만 실제로는 <b>좌석 순서 정책</b>이라 게임을 가리지 않는다
     * (D-106 정정) — 개인전에서도 좌석 순서 = 턴 순서이므로 셔플이 의미 있다. 팀 유무는
     * 클라의 라벨("팀 배정" vs "좌석 순서")만 바꾼다.
     */
    public Room updateTeamPolicy(String roomId, long requesterId, TeamPolicy newPolicy) {
        Room room = getRoom(roomId);
        if (room.hostId() != requesterId) {
            throw new NotHostException(roomId);
        }
        if (room.status() != RoomStatus.WAITING) {
            throw new GameAlreadyStartedException(roomId);
        }
        repository.updateTeamPolicy(roomId, newPolicy);
        Room updated = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(updated));
        log.info("Team policy updated: roomId={} requesterId={} newPolicy={}",
                roomId, requesterId, newPolicy);
        return updated;
    }

    /** D-161 — 대기실 설정 범위(턴 제한 초·목표 점수). 화면 선택지는 게임이 선언하고, 서버는 범위만 본다(D-154 와 같다). */
    static final int MAX_TURN_SECONDS = 600;
    static final int MIN_TARGET_SCORE = 100;
    static final int MAX_TARGET_SCORE = 10_000;

    /**
     * D-161 — 대기실에서 방장이 게임 설정을 바꾼다(부분 갱신 — null 은 그대로). 검증은 만들 때와 같다: 게임이 선언한 방 설정만
     * (D-106), 판돈 허용값·봇 방 판돈 금지. 시작 여부 확인과 쓰기는 {@code room_update_settings.lua} 한 번이라 확인 뒤 시작된
     * 방의 설정은 바뀌지 않는다. 다른 사람 화면은 메타 갱신({@link RoomChangedEvent})으로 바로 바뀐다.
     */
    public Room updateSettings(String roomId, long requesterId, RoomSettingsUpdate update) {
        Room room = getRoom(roomId);
        if (room.hostId() != requesterId) {
            throw new NotHostException(roomId);
        }
        if (room.status() != RoomStatus.WAITING) {
            throw new GameAlreadyStartedException(roomId);
        }
        GameDefinition def = definitionOf(room); // D-364 — 설정은 시작이 아니다(DISABLED 대기실도 바꿀 수 있다)
        var supported = def.supportedRoomOptions();
        java.util.Map<String, String> fields = new java.util.LinkedHashMap<>();
        if (update.turnSeconds() != null) {
            int v = update.turnSeconds();
            if (v < 0 || v > MAX_TURN_SECONDS) {
                throw new InvalidRoomSettingException("turnSeconds", v);
            }
            fields.put("turnSeconds", Integer.toString(v));
        }
        if (update.targetScore() != null) {
            int v = update.targetScore();
            if (!supported.contains(RoomOption.TARGET_SCORE)) {
                throw new UnsupportedRoomOptionException(def.id(), RoomOption.TARGET_SCORE);
            }
            if (v < MIN_TARGET_SCORE || v > MAX_TARGET_SCORE) {
                throw new InvalidRoomSettingException("targetScore", v);
            }
            fields.put("targetScore", Integer.toString(v));
        }
        if (update.stake() != null) {
            int v = update.stake();
            if (!supported.contains(RoomOption.BETTING)) {
                throw new UnsupportedRoomOptionException(def.id(), RoomOption.BETTING);
            }
            if (!ALLOWED_STAKES.contains(v)) {
                throw new InvalidStakeException(v);
            }
            // D-174 — 대기실에서 봇으로 채운 방도 판돈을 걸 수 없다(봇 = 무한 잔액, D-81).
            if (v > 0 && (room.fillWithBots() || !room.botSeats().isEmpty())) {
                throw new StakedRoomNoBotsException();
            }
            fields.put("stake", Integer.toString(v));
        }
        if (update.raceButtonSize() != null) {
            String v = update.raceButtonSize();
            if (!supported.contains(RoomOption.RACE_BUTTON_SIZE)) {
                throw new UnsupportedRoomOptionException(def.id(), RoomOption.RACE_BUTTON_SIZE);
            }
            if (!Room.RACE_BUTTON_SIZES.contains(v)) {
                throw new InvalidRoomSettingException("raceButtonSize", v);
            }
            fields.put("raceButtonSize", v);
        }
        if (update.raceButtonVisibility() != null) {
            String v = update.raceButtonVisibility();
            if (!supported.contains(RoomOption.RACE_BUTTON_VISIBILITY)) {
                throw new UnsupportedRoomOptionException(def.id(), RoomOption.RACE_BUTTON_VISIBILITY);
            }
            if (!Room.RACE_BUTTON_VISIBILITIES.contains(v)) {
                throw new InvalidRoomSettingException("raceButtonVisibility", v);
            }
            fields.put("raceButtonVisibility", v);
        }
        int newCapacity = putOptionFields(def, room, update.options(), update.capacity(), fields);
        if (fields.isEmpty()) {
            return room;
        }
        if (newCapacity >= 0 && room.playerIds().size() > newCapacity) {
            throw new TooManyPlayersException(roomId, newCapacity);
        }
        int code = newCapacity < 0
                ? repository.updateSettings(roomId, fields)
                : repository.updateSettings(roomId, fields, newCapacity);
        switch (code) {
            case 1 -> { }
            case -1 -> throw new RoomNotFoundException(roomId);
            case -2 -> throw new GameAlreadyStartedException(roomId);
            // D-176 — 서비스 확인 뒤 누가 앉아 새 정원을 넘었다(Lua 가 같은 원자 구간에서 다시 본다).
            case -3 -> throw new TooManyPlayersException(roomId, newCapacity);
            default -> throw new IllegalStateException("room_update_settings.lua returned unexpected code");
        }
        Room updated = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(updated));
        log.info("Room settings updated: roomId={} host={} fields={}", roomId, requesterId, fields);
        return updated;
    }

    /**
     * D-176 — 맵 옵션 갱신을 검증해 {@code fields} 에 {@code opt:<NAME>} 로 담는다. 모르는 이름·값을 갖지 않는 옵션·허용값 밖은
     * {@code INVALID_ROOM_SETTING}, 게임이 선언하지 않은 옵션은 기본값이면 무시하고 아니면 {@code UNSUPPORTED_ROOM_OPTION}(D-106 과
     * 같은 규칙). 바꾼 옵션으로 게임의 정원이 달라지면 {@code capacity} 도 담고 새 정원을 돌려준다(아니면 -1). 준비 표시는 풀지 않는다.
     *
     * <p>D-290 — 방장이 정원을 직접 고르면({@code requestedCapacity}) 바뀐 뒤의 옵션이 허용하는 범위(시작 인원~정원) 안인지 보고
     * {@code capacity} 로 담는다(범위 밖은 {@code INVALID_CAPACITY}). 옵션이 정원 범위를 바꾸면 범위 필드도 같이 쓴다. 옵션으로 정원이
     * 달라졌는데 정원을 같이 고르지 않았으면 예전처럼 게임이 정한 정원으로 돌아간다.
     */
    private static int putOptionFields(GameDefinition def, Room room, java.util.Map<String, String> requested,
                                       Integer requestedCapacity, java.util.Map<String, String> fields) {
        if (requested.isEmpty() && requestedCapacity == null) {
            return -1;
        }
        var supported = def.supportedRoomOptions();
        java.util.Map<RoomOption, String> current = effectiveOptions(def, room);
        java.util.Map<RoomOption, String> next = new java.util.EnumMap<>(RoomOption.class);
        next.putAll(current);
        // 응답·로그가 실행마다 흔들리지 않게 이름 순으로.
        for (var entry : new java.util.TreeMap<>(requested).entrySet()) {
            String name = entry.getKey();
            String value = entry.getValue();
            RoomOption option;
            try {
                option = RoomOption.valueOf(name);
            } catch (IllegalArgumentException unknown) {
                throw new InvalidRoomSettingException("options." + name, value);
            }
            if (!option.valued()) {
                // 목표 점수·판돈·버튼 크기 등은 자기 필드로 바꾼다.
                throw new InvalidRoomSettingException("options." + name, value);
            }
            if (!supported.contains(option)) {
                if (option.defaultValue().equals(value)) {
                    continue;
                }
                throw new UnsupportedRoomOptionException(def.id(), option);
            }
            if (!option.accepts(value)) {
                throw new InvalidRoomSettingException("options." + name, value);
            }
            next.put(option, value);
            fields.put(option.hashField(), value);
        }
        int before = capacityOf(def, current);
        int after = capacityOf(def, next);
        int minBefore = def.playersToStart(current);
        int minAfter = def.playersToStart(next);
        if (after != before || minAfter != minBefore) {
            fields.put(CAP_MIN_FIELD, Integer.toString(minAfter));
            fields.put(CAP_MAX_FIELD, Integer.toString(after));
        }
        if (requestedCapacity != null) {
            int wanted = requestedCapacity;
            if (wanted < minAfter || wanted > after) {
                throw new InvalidCapacityException(wanted, minAfter, after);
            }
            if (wanted == room.capacity() && after == before) {
                return -1;
            }
            fields.put("capacity", Integer.toString(wanted));
            return wanted;
        }
        // 옵션으로 게임의 정원이 달라지면 그 정원으로(D-176). 정원은 같은데 시작 인원만 올라 지금 정원이 범위 아래로 떨어지면
        // (씨앗포 정원 2·3 에서 2:2 팀전 — 시작 인원 4) 범위 안으로 끌어올린다 — 그대로 두면 채울 수도 시작할 수도 없는 방이 된다.
        int adjusted = after != before ? after : Math.max(room.capacity(), minAfter);
        if (adjusted == room.capacity() && after == before) {
            return -1;
        }
        fields.put("capacity", Integer.toString(adjusted));
        return adjusted;
    }

    public Room getRoom(String roomId) {
        return repository.findById(roomId).orElseThrow(() -> new RoomNotFoundException(roomId));
    }

    /**
     * D-364 — 이미 있는 방의 게임 정의(공개 상태와 상관없이 — DISABLED 포함). 공개 상태는 새 방 만들기({@link #createRoom})와
     * 시작({@link #setReady}·{@link #startNow}·{@link #announceStartCountdown} 의 {@code games.require})만 막는다.
     */
    private GameDefinition definitionOf(Room room) {
        return games.find(room.gameType())
                .orElseThrow(() -> new com.mirboard.domain.game.core.GameNotFoundException(room.gameType()));
    }

    public Room joinRoom(String roomId, long userId) {
        long now = Instant.now(clock).toEpochMilli();
        repository.join(roomId, userId, now);
        Room room = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(room));
        metrics.roomJoined();
        log.info("Room join: roomId={} userId={} occupancy={}/{} status={}",
                roomId, userId, room.playerIds().size(), room.capacity(), room.status());
        // Phase 16(#2) — join 은 더 이상 게임을 시작하지 않음. 시작은 setReady.
        return room;
    }

    /**
     * Phase 16(#2) — 대기실 준비 토글. 전원 ready 가 되면 (room_ready.lua 가
     * WAITING→IN_GAME 원자 전이) 게임 시작 절차를 수행한다. 멤버가 아니면
     * NotInRoomException, 이미 시작/종료된 방이면 GameAlreadyStartedException.
     */
    public Room setReady(String roomId, long userId, boolean ready) {
        Room before = getRoom(roomId); // 존재 확인 (없으면 RoomNotFound).
        if (ready) {
            // D-364 — 방장 시작처럼 Lua 전에 공개 상태를 본다(DISABLED 면 GAME_NOT_AVAILABLE). 준비로 판이 시작되는 것은 봇과 연습 방뿐이지만
            // (room_ready.lua), 시작할 수 없는 방의 준비 표시도 받지 않는다. 준비 풀기는 막지 않는다(대기실 끊김 D-134 도 이 길).
            games.require(before.gameType());
        }
        // D-82 — 방 단위 테이블 칩: ready 전 계정 잔액 검증 없음(게임 시작 시 전원 동일 칩).
        int code = repository.setReady(roomId, userId, ready);
        Room room = getRoom(roomId);
        log.info("Room ready toggle: roomId={} userId={} ready={} started={}",
                roomId, userId, ready, code == 1);
        if (code == 1) {
            return onGameStart(room); // D-329 — IN_GAME 알림(RoomChangedEvent)은 판 상태를 저장한 뒤에 onGameStart 가 낸다
        }
        events.publishEvent(RoomChangedEvent.updated(room));
        return room;
    }

    /** D-333 — 대기실 시작 카운트다운 길이(초). 방장 화면이 이만큼 기다린 뒤 {@link #startNow} 를 부른다. */
    public static final int START_COUNTDOWN_SECONDS = 3;

    /**
     * D-333 — 방장이 [N명으로 시작]을 눌렀다: 지금 시작할 수 있는지만 확인하고(방장·대기실·최소 인원 — {@link #startNow} 와 같은 거절)
     * 방 메타 토픽으로 카운트다운을 알린다. 상태를 바꾸지 않는다 — 실제 시작은 카운트다운 뒤 방장 화면의 {@link #startNow}.
     */
    public void announceStartCountdown(String roomId, long hostUserId) {
        Room room = getRoom(roomId);
        if (room.hostId() != hostUserId) {
            throw new NotHostException(roomId);
        }
        if (room.status() != RoomStatus.WAITING) {
            throw new GameAlreadyStartedException(roomId);
        }
        GameDefinition def = games.require(room.gameType());
        int minPlayers = def.playersToStart(effectiveOptions(def, room));
        if (room.playerIds().size() < minPlayers) {
            throw new NotEnoughPlayersException(roomId, minPlayers);
        }
        events.publishEvent(new RoomStartCountdownEvent(roomId, START_COUNTDOWN_SECONDS));
    }

    /**
     * D-136·D-143 — 친구와 하기 대기실의 방장 시작. 방장만, 게임 최소 인원 이상이면 정원을 현재 인원으로 줄이고 시작한다(room_start_now.lua
     * 한 번 — 준비는 조건이 아니고 정원이 다 차도 이 길로 시작한다). 시작 뒤는 전원 준비로 시작할 때와 같은 절차({@link #onGameStart}).
     */
    public Room startNow(String roomId, long hostUserId) {
        Room room = getRoom(roomId);
        if (room.hostId() != hostUserId) {
            throw new NotHostException(roomId);
        }
        // D-176 — 시작 인원은 방 옵션에 따라 게임이 정한다(기본 minPlayers). 정원과 같으면 "그 이상"이 곧 "정확히"다 — Lua 무변경.
        GameDefinition def = games.require(room.gameType());
        int minPlayers = def.playersToStart(effectiveOptions(def, room));
        int code = repository.startNow(roomId, hostUserId, minPlayers);
        switch (code) {
            case 1 -> { }
            case -1 -> throw new RoomNotFoundException(roomId);
            case -2 -> throw new GameAlreadyStartedException(roomId);
            case -3 -> throw new NotInRoomException(roomId);
            case -4 -> throw new NotEnoughPlayersException(roomId, minPlayers);
            default -> throw new IllegalStateException("room_start_now.lua returned unexpected: " + code);
        }
        Room started = getRoom(roomId);
        log.info("Room started now: roomId={} host={} players={}", roomId, hostUserId, started.playerIds());
        return onGameStart(started); // D-329 — IN_GAME 알림은 판 상태를 저장한 뒤에(onGameStart)
    }

    /**
     * Phase 8C/16 — WAITING→IN_GAME 전이 직후 절차: RANDOM 정책이면 좌석 셔플,
     * GameStartingEvent 발행, metrics. (예전 joinRoom 의 capacity 자동시작
     * 분기에서 추출. 이제 전원 ready 시점에 한 번만 실행.)
     *
     * <p>D-329 — 방이 IN_GAME 이 됐다는 알림({@link RoomChangedEvent} → 방 메타 토픽·로비)은 {@code GameStartingEvent} 를
     * 처리한 **뒤에** 낸다. 그 리스너(게임별 라운드 시작기)가 판 상태를 저장하는데, 알림이 먼저 나가면 그 알림을 받고 게임판을 붙인
     * 클라의 첫 resync 가 상태 저장 전에 닿아 404(RESYNC_NOT_AVAILABLE)가 됐다 — 차가운 JVM 에서 자주 그랬다(CI 담바둑 E2E 막힘).
     * 이 전에 방 상태를 IN_GAME 으로 보는 길은 REST 조회뿐이고 그 틈은 클라 resync 가 다시 시도해 메운다.
     *
     * <p>D-364 — 리스너(라운드 시작기·칩 정산)는 동기 {@code @EventListener} 라 예외가 여기로 올라온다. 그러면 방은 판 상태 없이
     * IN_GAME 으로 남아 탈주·나가기·resync 가 모두 헛돈다(방장 강제 종료로만 풀렸다). 그래서 던지면 ERROR 를 남기고 방을 FINISHED 로
     * 돌린 뒤(room_finish — {@code rooms:playing} 정리 D-298 도 같은 원자 구간) 그 상태로 한 번 알리고 예외를 다시 던진다.
     */
    private Room onGameStart(Room room) {
        String roomId = room.roomId();
        if (room.teamPolicy() == TeamPolicy.RANDOM) {
            List<Long> shuffled = new ArrayList<>(room.playerIds());
            Collections.shuffle(shuffled, random);
            repository.replacePlayerOrder(roomId, shuffled);
            room = getRoom(roomId);
            log.info("Seats shuffled (RANDOM): roomId={} newOrder={}", roomId, shuffled);
        }
        try {
            events.publishEvent(new com.mirboard.domain.game.core.GameStartingEvent(
                    room.roomId(), room.gameType(), room.playerIds(), room.targetScore(),
                    effectiveOptions(definitionOf(room), room))); // D-364 — 공개 상태는 시작 전(Lua 앞)에 이미 봤다
        } catch (RuntimeException e) {
            if (matchStateExists(room)) {
                // 판 상태는 저장됐고 뒷단(봇 예약·턴 재무장·칩 방송)이 던졌다 — 판은 살린다(resync·다음 킥이 다시 돌린다, D-131 꼴).
                log.error("Game start listener failed after the match state was saved — keeping the match: roomId={} gameType={}",
                        roomId, room.gameType(), e);
            } else {
                log.error("Game start failed — finishing the room: roomId={} gameType={} players={}",
                        roomId, room.gameType(), room.playerIds(), e);
                finishFailedStart(room, e);
                throw e;
            }
        }
        events.publishEvent(RoomChangedEvent.updated(room));
        metrics.gameStarted(room.gameType());
        log.info("Game starting: roomId={} gameType={} players={}",
                roomId, room.gameType(), room.playerIds());
        return room;
    }

    /**
     * D-364 — 시작에 실패한 방을 FINISHED 로 돌리고 알린다. 정리·알림이 또 실패해도 시작 실패의 예외를 가리지 않게 {@code cause} 에
     * 덧붙이기만 한다(정리가 실패하면 알림은 IN_GAME 그대로 — 예전 동작).
     */
    /**
     * D-364 — 시작 리스너가 던졌을 때 판 상태가 이미 저장됐는지 포트({@code loadState})로 본다. 저장됐으면 실패는 뒷단이라 판을 살린다.
     * 확인마저 실패하면 상태 없음으로 본다(정리 쪽 — 상태 없는 IN_GAME 방을 남기지 않는 것이 먼저).
     */
    private boolean matchStateExists(Room room) {
        try {
            GameDefinition def = definitionOf(room);
            com.mirboard.domain.game.core.GameEngine engine = def.newEngine(new com.mirboard.domain.game.core.GameContext(
                    room.roomId(), room.playerIds(), room.targetScore(), room.stake(), room.botSeats(),
                    effectiveOptions(def, room), room.turnSeconds()));
            return engine != null && engine.loadState().isPresent();
        } catch (RuntimeException e) {
            log.warn("Could not check the match state after a failed start: roomId={}", room.roomId(), e);
            return false;
        }
    }

    private void finishFailedStart(Room room, RuntimeException cause) {
        Room after = room;
        try {
            repository.markFinished(room.roomId(), Instant.now(clock).toEpochMilli());
            after = repository.findById(room.roomId()).orElse(room);
        } catch (RuntimeException e) {
            cause.addSuppressed(e);
            log.error("Failed to finish the room after a failed start: roomId={}", room.roomId(), e);
        }
        try {
            events.publishEvent(RoomChangedEvent.updated(after));
        } catch (RuntimeException e) {
            cause.addSuppressed(e);
        }
    }

    public void leaveRoom(String roomId, long userId) {
        repository.leave(roomId, userId); // BY-3 — 준비 플래그도 스크립트가 같은 원자 구간에서 지운다.
        settleBotsAfterHumanChange(roomId);
        Optional<Room> remaining = repository.findById(roomId);
        events.publishEvent(remaining
                .map(RoomChangedEvent::updated)
                .orElseGet(() -> RoomChangedEvent.destroyed(roomId)));
        log.info("Room leave: roomId={} userId={} destroyed={}",
                roomId, userId, remaining.isEmpty());
    }

    /**
     * D-153 — 정상 종료한 친구 방을 대기실로 돌린다(관전자 자동 착석, 방 목록 재등록). 진행 중이 아니면 그대로
     * 돌려준다. 방장이 다시 시작하면({@link #startNow}) 다음 판이다.
     *
     * <p>D-290 — 정원은 게임 최대가 아니라 시작 전에 방장이 정해 둔 정원으로 돌아가고(여기서 넘기는 값은 그 상한), 기다리던 관전자는
     * 봇보다 먼저 앉는다(빈자리가 모자라면 뒤쪽 봇부터 뺀다 — {@code room_return_waiting.lua}).
     */
    public Room returnToWaiting(String roomId) {
        Room room = getRoom(roomId);
        // D-176 — 돌아갈 정원도 방 옵션에 따라 게임이 정한다(기본 maxPlayers). D-364 — DISABLED 게임의 진행 중이던 판도 끝나면 돌아간다.
        GameDefinition def = definitionOf(room);
        int max = capacityOf(def, effectiveOptions(def, room));
        int seated = repository.returnToWaiting(roomId, max, Instant.now(clock).toEpochMilli());
        if (seated == -1) {
            throw new RoomNotFoundException(roomId);
        }
        settleBotsAfterHumanChange(roomId);
        Room after = getRoom(roomId);
        if (seated >= 0) {
            events.publishEvent(RoomChangedEvent.updated(after));
            log.info("Room back to waiting: roomId={} players={} spectators={}",
                    roomId, after.playerIds(), after.spectatorIds());
        }
        return after;
    }

    /**
     * D-174 — 대기실에서 정원까지 봇으로 채운다(API 호환 — D-290 뒤로 화면은 {@link #addBots} 로 한 명씩 앉힌다).
     */
    public Room fillBots(String roomId, long hostUserId) {
        return addBots(roomId, hostUserId, null);
    }

    /**
     * D-290 — 대기실에서 방장이 봇을 앉힌다. {@code count} 명(생략 = 정원까지)을 방에 없는 봇으로 채운다 — 준비는 넣지 않는다(친구 방의
     * 준비는 사람만 센다, D-161). 방장·WAITING·판돈 0(D-81)·정원 확인과 앉히기는 {@code room_bot_add.lua} 한 번이라 확인 뒤 사람이
     * 마지막 자리에 먼저 앉아도 정원을 넘지 않는다. 한 명도 못 앉혔으면: 수를 정했을 때는 {@code ROOM_FULL}, 정원까지 채우기는 그대로 둔다.
     */
    public Room addBots(String roomId, long hostUserId, Integer count) {
        Room room = requireHostWhileWaiting(roomId, hostUserId);
        if (room.stake() > 0) {
            throw new StakedRoomNoBotsException();
        }
        if (count != null && count < 1) {
            throw new InvalidRoomSettingException("count", count);
        }
        long now = Instant.now(clock).toEpochMilli();
        int code = repository.addBots(roomId, hostUserId, count == null ? -1 : count, bots.getBotIds(), now);
        switch (code) {
            case -1 -> throw new RoomNotFoundException(roomId);
            case -2 -> throw new GameAlreadyStartedException(roomId);
            case -3 -> throw new NotHostException(roomId);
            case -4 -> throw new StakedRoomNoBotsException();
            default -> {
                if (code < 0) {
                    throw new IllegalStateException("room_bot_add.lua returned unexpected: " + code);
                }
            }
        }
        if (code == 0) {
            if (count != null) {
                throw new RoomFullException(roomId);
            }
            return room;
        }
        Room after = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(after));
        log.info("Room bots added: roomId={} host={} added={} botSeats={}", roomId, hostUserId, code, after.botSeats());
        return after;
    }

    /** D-290 — 대기실에서 방장이 봇 하나를 뺀다(사람 좌석 순서는 그대로). 봇이 아니거나 앉아 있지 않으면 {@code NOT_IN_ROOM}. */
    public Room removeBot(String roomId, long hostUserId, long botUserId) {
        requireHostWhileWaiting(roomId, hostUserId);
        if (!bots.isBot(botUserId)) {
            throw new NotInRoomException(roomId);
        }
        removeSeat(roomId, hostUserId, botUserId, 0);
        Room after = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(after));
        log.info("Room bot removed: roomId={} host={} bot={}", roomId, hostUserId, botUserId);
        return after;
    }

    /** D-174 — 대기실에서 봇을 모두 뺀다(API 호환 — D-290 뒤로 화면은 {@link #removeBot} 으로 하나씩 뺀다). 방장만, WAITING 에서만. */
    public Room removeBots(String roomId, long hostUserId) {
        Room room = requireHostWhileWaiting(roomId, hostUserId);
        List<Long> seatedBots = room.playerIds().stream().filter(bots::isBot).toList();
        if (seatedBots.isEmpty()) {
            return room;
        }
        for (long botId : seatedBots) {
            try {
                removeSeat(roomId, hostUserId, botId, 0);
            } catch (NotInRoomException alreadyGone) {
                // 읽은 뒤 다른 요청이 먼저 뺐다 — 할 일이 없다.
            }
        }
        Room after = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(after));
        log.info("Room bots removed: roomId={} host={} removed={}", roomId, hostUserId, seatedBots);
        return after;
    }

    /**
     * D-290 — 대기실 강퇴. 방장이 WAITING 방의 사람 참가자를 내보내고, 그 사람은 {@link #KICK_REJOIN_BLOCK_SECONDS} 초 동안 이 방에
     * 앉지도 관전하지도 못한다(같은 Lua 가 좌석 빼기와 금지 키를 한 번에). 방장 자신·봇(봇은 {@link #removeBot})·앉아 있지 않은 사람은
     * {@code NOT_IN_ROOM}. 게임 중 강퇴(D-162 — 끊긴 사람 탈주 처리)는 {@code HostKickService} 가 따로 한다.
     */
    public Room kickFromLobby(String roomId, long hostUserId, long targetUserId) {
        Room room = requireHostWhileWaiting(roomId, hostUserId);
        if (targetUserId == hostUserId || bots.isBot(targetUserId) || !room.playerIds().contains(targetUserId)) {
            throw new NotInRoomException(roomId);
        }
        removeSeat(roomId, hostUserId, targetUserId, KICK_REJOIN_BLOCK_SECONDS);
        // 내보낸 사람의 화면이 먼저 이유를 알게(좌석 메타보다 앞).
        events.publishEvent(new RoomMemberKickedEvent(roomId, targetUserId));
        Room after = getRoom(roomId);
        events.publishEvent(RoomChangedEvent.updated(after));
        log.info("Room lobby kick: roomId={} host={} target={} blockSec={}",
                roomId, hostUserId, targetUserId, KICK_REJOIN_BLOCK_SECONDS);
        return after;
    }

    /** room_remove_member.lua 의 반환 코드를 예외로 옮긴다. */
    private void removeSeat(String roomId, long hostUserId, long targetUserId, int banSeconds) {
        int code = repository.removeMember(roomId, hostUserId, targetUserId, banSeconds);
        switch (code) {
            case -1 -> throw new RoomNotFoundException(roomId);
            case -2 -> throw new GameAlreadyStartedException(roomId);
            case -3 -> throw new NotHostException(roomId);
            case -4 -> throw new NotInRoomException(roomId);
            default -> {
                if (code < 1) {
                    throw new IllegalStateException("room_remove_member.lua returned unexpected: " + code);
                }
            }
        }
    }

    private Room requireHostWhileWaiting(String roomId, long userId) {
        Room room = getRoom(roomId);
        if (room.hostId() != userId) {
            throw new NotHostException(roomId);
        }
        if (room.status() != RoomStatus.WAITING) {
            throw new GameAlreadyStartedException(roomId);
        }
        return room;
    }

    /**
     * D-174 — 사람이 빠지거나(나가기) 대기실로 돌아온 뒤, 대기실에 봇만 남았으면 봇을 모두 빼 방을 없애고(마지막 leave 가 방을 지운다),
     * 방장이 봇이면 앞 좌석의 사람에게 넘긴다. 봇 방장은 시작·설정·봇 채우기를 할 사람이 없다. 사람만의 방은 아무것도 하지 않는다.
     */
    private void settleBotsAfterHumanChange(String roomId) {
        Optional<Room> found = repository.findById(roomId);
        if (found.isEmpty() || found.get().status() != RoomStatus.WAITING) {
            return;
        }
        Room room = found.get();
        List<Long> humans = room.playerIds().stream().filter(id -> !bots.isBot(id)).toList();
        if (humans.size() == room.playerIds().size()) {
            return;
        }
        if (humans.isEmpty()) {
            for (long botId : room.playerIds()) {
                repository.leave(roomId, botId);
            }
            log.info("Room left with only bots — removed: roomId={}", roomId);
        } else if (bots.isBot(room.hostId())) {
            repository.setHost(roomId, humans.get(0));
            log.info("Room host handed from bot to human: roomId={} newHost={}", roomId, humans.get(0));
        }
    }

    public void markFinished(String roomId) {
        repository.markFinished(roomId, Instant.now(clock).toEpochMilli());
        repository.findById(roomId)
                .ifPresent(room -> events.publishEvent(RoomChangedEvent.updated(room)));
        log.info("Room finished: roomId={}", roomId);
    }

    /**
     * Phase 8A — 직접 링크 진입 시 자동 분기. 플레이어 재접속 / 신규 입장 / 관전자
     * 추가를 한 endpoint 에서 결정. capacity 가 차 있고 본인이 원래 플레이어가
     * 아니면 자동으로 관전자로 흡수 (손패 노출 방지의 1차 방어선).
     */
    public JoinOrReconnectResult joinOrReconnect(String roomId, long userId) {
        return joinOrReconnect(roomId, userId, false);
    }

    /**
     * D-290 — {@code auto} 는 사용자가 누르지 않은 입장이다(방 화면의 재동기화 — 다시 연결·다시 보임, D-134). 소켓이 끊긴 사이 방장이
     * 내보낸 사람은 알림을 못 받았으므로, 재입장 금지(60초)가 풀린 뒤 화면으로 돌아와도 자동 입장이 조용히 다시 앉히면 강퇴가
     * 물러진다. 그래서 방 수명 동안 남는 강퇴 기록이 있으면 자동 입장은 {@code KICKED_FROM_ROOM} 이다. 사용자가 링크를 직접 열어
     * 들어오는 입장({@code auto=false})은 금지가 풀린 뒤 허용하고 그때 기록을 지운다 — 그 뒤의 재동기화는 다시 평소대로다(유예가 지나
     * 자리를 잃은 사람이 다시 앉는 D-134 동작은 강퇴 기록이 없으므로 그대로).
     */
    public JoinOrReconnectResult joinOrReconnect(String roomId, long userId, boolean auto) {
        Room room = getRoom(roomId);
        if (room.playerIds().contains(userId)) {
            log.info("Room reconnect: roomId={} userId={} status={}",
                    roomId, userId, room.status());
            return new JoinOrReconnectResult(JoinOrReconnectResult.Mode.RECONNECTED, room);
        }
        if (room.spectatorIds().contains(userId)) {
            return new JoinOrReconnectResult(JoinOrReconnectResult.Mode.SPECTATING, room);
        }
        if (auto && repository.wasKicked(roomId, userId)) {
            throw new KickedFromRoomException(roomId);
        }
        JoinOrReconnectResult result = enter(room, userId);
        if (!auto) {
            repository.clearKickLog(roomId, userId);
        }
        return result;
    }

    private JoinOrReconnectResult enter(Room room, long userId) {
        String roomId = room.roomId();
        if (room.status() == RoomStatus.WAITING && room.playerCount() < room.capacity()) {
            try {
                Room joined = joinRoom(roomId, userId);
                return new JoinOrReconnectResult(JoinOrReconnectResult.Mode.JOINED, joined);
            } catch (AlreadyInRoomException race) {
                // D-133 — 같은 사람의 동시 이중 요청(두 탭·개발 StrictMode 의 이중 effect)이 둘 다 "플레이어 아님"을 읽고
                // 입장으로 왔다. 먼저 간 요청이 앉혔으면 이 요청은 재접속이다(D-74 멱등). 경합 ROOM_FULL·
                // GAME_ALREADY_STARTED 는 잡지 않는다 — 클라 방 화면이 그 코드로 "관전할까요?" 패널을 띄운다(결정 A).
                Room seated = getRoom(roomId);
                if (!seated.playerIds().contains(userId)) {
                    throw race;
                }
                log.info("Room reconnect (concurrent join): roomId={} userId={}", roomId, userId);
                return new JoinOrReconnectResult(JoinOrReconnectResult.Mode.RECONNECTED, seated);
            }
        }
        Room spectated = spectate(roomId, userId);
        return new JoinOrReconnectResult(JoinOrReconnectResult.Mode.SPECTATING, spectated);
    }

    /**
     * D-122 — 호스트 강제 종료의 사전 검증(방 액션 락을 잡기 전). 호스트가 아니거나 진행 중이
     * 아니면 던진다. 락 안의 {@link #abortGame} 이 같은 검사를 다시 한다(그 사이 상태가 바뀔 수
     * 있다) — 이 메서드는 남의 방 락을 쥐는 요청을 막는 문지기일 뿐이다.
     */
    public void checkHostAbort(String roomId, long userId) {
        Room room = getRoom(roomId);
        if (room.hostId() != userId) {
            throw new NotHostException(roomId);
        }
        if (room.status() != RoomStatus.IN_GAME) {
            throw new GameNotInProgressException(roomId);
        }
        // D-135 — 방장 말고 모두 봇인 판만. 강제 종료는 매치 기록·레이팅을 남기지 않아 사람 판에서는 판 깨기가 된다
        // (사람 판의 끊김은 탈주 유예, 멈춘 판은 운영자 강제 종료 — adminAbortGame 은 이 검사를 거치지 않는다).
        List<Long> players = room.playerIds();
        for (int seat = 0; seat < players.size(); seat++) {
            if (players.get(seat) != userId && !room.botSeats().contains(seat)) {
                throw new HumanPlayersPresentException(roomId);
            }
        }
    }

    /**
     * Phase 8A — 호스트가 IN_GAME 방을 수동 종료. 무한 재접속 정책 하에서 끊긴
     * 플레이어가 돌아오지 않을 때 빠져나오는 유일한 경로.
     */
    public void abortGame(String roomId, long userId) {
        checkHostAbort(roomId, userId);
        repository.markFinished(roomId, Instant.now(clock).toEpochMilli());
        repository.findById(roomId)
                .ifPresent(updated -> events.publishEvent(RoomChangedEvent.updated(updated)));
        log.warn("Room aborted by host: roomId={} hostUserId={}", roomId, userId);
    }

    /**
     * D-86 — 어드민이 진행 중 매치를 강제 종료. {@link #abortGame} 과 달리 host 검증이 없다.
     * 권한 검사는 호출 측(AdminController → AdminAuthorization)이 수행한다(규칙#4).
     */
    public void adminAbortGame(String roomId) {
        Room room = getRoom(roomId);
        if (room.status() != RoomStatus.IN_GAME) {
            throw new GameNotInProgressException(roomId);
        }
        repository.markFinished(roomId, Instant.now(clock).toEpochMilli());
        repository.findById(roomId)
                .ifPresent(updated -> events.publishEvent(RoomChangedEvent.updated(updated)));
        log.warn("Room aborted by admin: roomId={}", roomId);
    }

    /** 관전 추가. 이미 플레이어로 입장한 사용자는 거절. */
    public Room spectate(String roomId, long userId) {
        Room room = getRoom(roomId);
        if (room.playerIds().contains(userId)) {
            throw new AlreadyInRoomException(roomId);
        }
        // D-290 — 방장이 방금 내보낸 사람은 금지가 풀릴 때까지 관전으로도 돌아오지 못한다(앉기는 room_join.lua 가 막는다).
        if (repository.isKicked(roomId, userId)) {
            throw new KickedFromRoomException(roomId);
        }
        boolean added = repository.addSpectator(roomId, userId);
        log.info("Room spectate: roomId={} userId={} newcomer={}", roomId, userId, added);
        return getRoom(roomId);
    }

    /** 관전 종료. 등록 안 되어 있어도 idempotent. */
    public void stopSpectating(String roomId, long userId) {
        boolean removed = repository.removeSpectator(roomId, userId);
        log.info("Room stop spectating: roomId={} userId={} wasPresent={}",
                roomId, userId, removed);
        destroyIfEmpty(roomId);
    }

    /**
     * Phase 19(#1, D-75) — 플레이어 0 && 관전자 0 이면 방을 즉시 소멸시킨다.
     * 관전자만 남았다가 마지막 관전자가 나간 방을 정리. 플레이어 leave 의 빈 방
     * 소멸은 room_leave.lua 가 이미 처리하므로 여기서는 관전자-only 케이스 담당.
     */
    private void destroyIfEmpty(String roomId) {
        repository.findById(roomId).ifPresent(room -> {
            if (room.playerIds().isEmpty() && room.spectatorIds().isEmpty()
                    && repository.deleteRoom(roomId)) {
                events.publishEvent(RoomChangedEvent.destroyed(roomId));
                log.info("Room destroyed (empty — no players/spectators): roomId={}", roomId);
            }
        });
    }

    /** 참여자 또는 관전자 여부. */
    public boolean isParticipantOrSpectator(String roomId, long userId) {
        Room room = getRoom(roomId);
        return room.playerIds().contains(userId) || room.spectatorIds().contains(userId);
    }

    public List<Room> listWaitingRooms(String gameTypeFilter) {
        return repository.openRoomIds().stream()
                .map(repository::findById)
                .flatMap(Optional::stream)
                .filter(r -> gameTypeFilter == null || gameTypeFilter.equals(r.gameType()))
                .toList();
    }

    /**
     * D-298 — 게임 중인 방(봇과 연습 방 제외). {@code rooms:playing} 은 IN_GAME 을 벗어나는 Lua 가 모두 비우지만, 방 키가 TTL 로
     * 사라진 항목은 남는다 — 방이 없거나 IN_GAME 이 아니면 걸러 내고 그 자리에서 목록에서도 뺀다.
     */
    public List<Room> listPlayingRooms(String gameTypeFilter) {
        List<Room> result = new ArrayList<>();
        for (String roomId : repository.playingRoomIds()) {
            Optional<Room> found = repository.findById(roomId);
            if (found.isEmpty() || found.get().status() != RoomStatus.IN_GAME) {
                repository.dropPlaying(roomId);
                continue;
            }
            Room room = found.get();
            if (room.fillWithBots()) {
                continue;
            }
            if (gameTypeFilter == null || gameTypeFilter.equals(room.gameType())) {
                result.add(room);
            }
        }
        return result;
    }
}
