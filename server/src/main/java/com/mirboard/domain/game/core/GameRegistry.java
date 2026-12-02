package com.mirboard.domain.game.core;

import java.util.Collections;
import java.util.Comparator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Optional;
import java.util.Set;
import java.util.regex.Pattern;
import org.springframework.stereotype.Component;

/**
 * Spring 이 수집한 모든 {@link GameDefinition} 빈을 ID로 인덱싱한다. 카탈로그의
 * 진실 공급원이며, 새 게임은 본 클래스를 수정하지 않고 도메인 패키지에 새
 * GameDefinition 구현체를 추가하는 것만으로 자동 노출된다.
 */
@Component
public class GameRegistry {

    private static final Comparator<GameDefinition> CATALOG_ORDER =
            Comparator.comparing(GameDefinition::status)
                    .thenComparing(GameDefinition::displayName, Comparator.naturalOrder());

    /** {@link GameDefinition#id()} — 영문 대문자 스네이크. 방 해시·Redis 키·카탈로그 응답에 그대로 쓰인다. */
    private static final Pattern ID_FORMAT = Pattern.compile("^[A-Z][A-Z0-9_]*$");

    /** {@link RoomOption#BETTING} 을 선언할 수 있는 유일한 게임(D-82 — 칩 정산 {@code RoomChipService} 가 티츄를 직접 참조한다). */
    private static final String BETTING_GAME = "TICHU";

    private final Map<String, GameDefinition> byId;

    public GameRegistry(List<GameDefinition> defs) {
        Map<String, GameDefinition> map = new LinkedHashMap<>();
        for (GameDefinition d : defs) {
            validate(d);
            if (map.putIfAbsent(d.id(), d) != null) {
                throw new IllegalStateException("Duplicate GameDefinition id: " + d.id());
            }
        }
        this.byId = Collections.unmodifiableMap(map);
    }

    /**
     * D-360 — 정의끼리 맞아야 하는 조건을 기동 때 검사한다. 모두 코드에서만 나오는 값이라(설정이 아님) 운영 기동만 깨지는 일은 없고,
     * 새 게임 작성자가 조건을 몰라도 테스트 컨텍스트가 바로 멈춘다. 어기면 게임 id 를 담은 {@link IllegalStateException}.
     */
    static void validate(GameDefinition d) {
        String id = d.id();
        if (id == null || !ID_FORMAT.matcher(id).matches()) {
            throw invalid(id, "id 는 영문 대문자 스네이크(" + ID_FORMAT.pattern() + ")여야 한다");
        }
        int min = d.minPlayers();
        int max = d.maxPlayers();
        if (min < 1 || min > max) {
            throw invalid(id, "인원은 1 ≤ minPlayers(" + min + ") ≤ maxPlayers(" + max + ") 여야 한다");
        }
        int defaultPlayers = d.defaultPlayers();
        if (defaultPlayers < min || defaultPlayers > max) {
            throw invalid(id, "defaultPlayers(" + defaultPlayers + ")가 " + min + "~" + max + " 밖이다");
        }
        List<Integer> choices = d.turnSecondsChoices();
        if (choices == null || !choices.contains(d.defaultTurnSeconds())) {
            throw invalid(id, "defaultTurnSeconds(" + d.defaultTurnSeconds() + ")가 turnSecondsChoices" + choices + " 에 없다");
        }
        Set<RoomOption> options = d.supportedRoomOptions();
        if (options.contains(RoomOption.BETTING) && !BETTING_GAME.equals(id)) {
            // 칩 정산(RoomChipService)이 티츄 팀 승패에 묶여 있다 — 다른 게임이 선언하면 판돈이 정산되지 않는다.
            throw invalid(id, "BETTING 은 " + BETTING_GAME + " 만 선언할 수 있다(칩 정산이 티츄 팀 승패에 묶여 있다)");
        }
        for (Map<RoomOption, String> combo : GameDefinition.optionCombinations(options)) {
            int toStart = d.playersToStart(combo);
            int capacity = d.capacityFor(combo);
            if (toStart < min || toStart > capacity || capacity > max) {
                throw invalid(id, "옵션 " + combo + " 에서 " + min + " ≤ playersToStart(" + toStart + ") ≤ capacityFor("
                        + capacity + ") ≤ " + max + " 가 아니다");
            }
        }
    }

    private static IllegalStateException invalid(String id, String reason) {
        return new IllegalStateException("GameDefinition '" + id + "': " + reason);
    }

    /** UI에 보일 카탈로그: AVAILABLE 우선, 그 안에서 displayName 순. DISABLED 는 제외. */
    public List<GameDefinition> catalog() {
        return byId.values().stream()
                .filter(d -> d.status() != GameStatus.DISABLED)
                .sorted(CATALOG_ORDER)
                .toList();
    }

    /** 실제로 플레이 가능한 게임만. */
    public List<GameDefinition> available() {
        return byId.values().stream()
                .filter(d -> d.status() == GameStatus.AVAILABLE)
                .sorted(CATALOG_ORDER)
                .toList();
    }

    public Optional<GameDefinition> find(String id) {
        return Optional.ofNullable(byId.get(id));
    }

    /**
     * D-360 — 게임별 선택 빈(상대 전적·최고 점수 소스 등)이 내는 {@code gameType} 이 등록된 게임 id 인지 본다(공개 전 DISABLED 도 등록된
     * id 다 — {@link #find} 기준). 오타면 모으는 쪽 필터에서 조용히 빠지므로 기동을 멈춘다.
     *
     * @param kind 오류 문구에 쓸 소스 종류(예: "HeadToHeadSource")
     */
    public void requireRegisteredGameType(String gameType, String kind, Object source) {
        if (gameType == null || !byId.containsKey(gameType)) {
            throw new IllegalStateException(kind + " " + source.getClass().getName() + " 의 gameType '" + gameType
                    + "' 은 등록된 게임 id 가 아니다 — 등록된 id: " + byId.keySet());
        }
    }

    public GameDefinition require(String id) {
        var def = byId.get(id);
        if (def == null || def.status() == GameStatus.DISABLED) {
            throw new GameNotFoundException(id);
        }
        return def;
    }
}
