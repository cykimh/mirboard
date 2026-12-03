package com.mirboard.domain.game.core;

/**
 * 카탈로그에 노출되는 게임의 정적 메타데이터 + 엔진 팩토리. 새 게임을 추가할 때는
 * 본 인터페이스를 구현한 클래스를 @Component 로 만들면 된다. {@link GameRegistry} 가
 * Spring DI 로 자동 수집한다. (의도적으로 non-sealed: 게임 추가 절차의 friction을
 * 줄이고 테스트에서 fake 정의를 만들 수 있도록.)
 */
public interface GameDefinition {

    /** ID 는 영문 대문자 스네이크. 예: "TICHU". */
    String id();

    /** UI에 표시될 이름. 예: "티츄". */
    String displayName();

    /** 한두 문장 소개. */
    String shortDescription();

    int minPlayers();

    int maxPlayers();

    GameStatus status();

    /**
     * 이 게임이 실제로 쓰는 방 설정 (D-106). 방 생성 UI·대기실이 이걸 보고 무엇을 노출할지
     * 정하고, 서버는 미지원 옵션에 기본값 아닌 값이 오면 거절한다.
     *
     * <p><b>기본은 빈 집합 — 옵트인이다.</b> 새 게임은 한 줄도 쓰지 않아도 자기가 안 쓰는
     * 설정이 화면에 뜨지 않는다. "새 게임 = 패키지 + `GameDefinition` Bean"(D-102) 약속을
     * 깨지 않으려는 것이고, 반대 방향(기본 전체 허용)이면 새 게임마다 이 결함이 재생산된다.
     */
    default java.util.Set<RoomOption> supportedRoomOptions() {
        return java.util.EnumSet.noneOf(RoomOption.class);
    }

    /**
     * D-130 — 방 만들기 모달이 처음 고르는 인원. <b>기본은 {@link #maxPlayers()}</b> — 지금까지의 동작 그대로라 재정의하지
     * 않은 게임은 바뀌지 않는다. {@code minPlayers()..maxPlayers()} 안이어야 한다.
     *
     * <p>D-131 — 서버의 capacity 생략 기본({@code RoomService})도 이 값이다. 클라 모달의 처음 선택과 요청에서 인원을 뺀
     * 방이 같은 인원으로 열린다.
     */
    default int defaultPlayers() {
        return maxPlayers();
    }

    /**
     * D-130 — 방 만들기 모달이 처음 고르는 턴 제한(초). <b>기본은 0(끔)</b> — {@code RoomService.DEFAULT_TURN_SECONDS} 와
     * 같다. 모달의 선택지({@link #turnSecondsChoices()}) 중 하나여야 처음부터 선택돼 보인다. D-131 — 요청에서 턴 제한을 뺀 방도 이 값으로 열린다
     * ({@code RoomService} 의 생략 기본).
     */
    default int defaultTurnSeconds() {
        return 0;
    }

    /**
     * D-154 — 방 만들기 모달의 턴 제한 선택지(초, 0 = 끔). <b>기본은 끔·30·60·90</b>. {@link #defaultTurnSeconds()} 는 이 안에
     * 있어야 한다. 서버는 선택지 밖 값을 거절하지 않는다(테스트의 짧은 턴 등) — 화면이 고르는 목록일 뿐이다.
     */
    default java.util.List<Integer> turnSecondsChoices() {
        return java.util.List.of(0, 30, 60, 90);
    }

    /**
     * D-286 — 대기실에서 턴 제한 줄의 이름. <b>기본은 "턴 제한"</b>(지금 화면 그대로). 한 차례가 아니라 다른 단위에 시간이 걸리는 게임이
     * 바꾼다(별자리 수판 "퍼즐 제한" — 모두가 같은 퍼즐을 동시에 푼다).
     */
    default String turnLimitLabel() {
        return "턴 제한";
    }

    /**
     * D-286 — 턴 제한 0 의 이름. <b>기본은 "끔"</b>. 0 이 끔이 아닌 게임이 바꾼다(별자리 수판 "자동" — 난이도별 권장 제한).
     */
    default String turnLimitZeroLabel() {
        return "끔";
    }

    /**
     * D-176 — 이 방 옵션일 때의 정원. <b>기본은 {@link #maxPlayers()}</b>(지금 동작). 방 만들기·대기실 복귀·설정 변경으로 정원을
     * 정할 때 서버가 부른다. {@code options} 는 이 게임이 선언한 맵 옵션의 실제 값이다({@link RoomOption#resolve} — 선언한 옵션은
     * 늘 값이 있다). {@code minPlayers()..maxPlayers()} 안이어야 한다. 예: 오목은 {@code TEAM_MODE} 에 따라 2 또는 4.
     */
    default int capacityFor(java.util.Map<RoomOption, String> options) {
        return maxPlayers();
    }

    /**
     * D-176 — 이 방 옵션일 때 방장이 시작할 수 있는 최소 인원. <b>기본은 {@link #minPlayers()}</b>(지금 동작). 방장 시작
     * ({@code room_start_now.lua} 의 최소 인원 인자)이 이 값을 쓴다. 정원과 같게 돌려주면 "정확히 그 인원"이다(오목 2:2 는 4명만).
     */
    default int playersToStart(java.util.Map<RoomOption, String> options) {
        return minPlayers();
    }

    /**
     * D-196 — 이 게임을 실제로 할 수 있는 인원(오름차순, 중복 없음). 카탈로그가 실어 메인 카드가 "2~4인"·"2·4인"을 고른다.
     * 선언한 맵 옵션의 값 조합마다 {@link #playersToStart}..{@link #capacityFor} 를 모은 합집합이라 게임 이름을 몰라도 된다 —
     * 맵 옵션이 없으면 {@code minPlayers()..maxPlayers()}(지금 동작). 오목은 1:1 → 2, 2:2 → 4 라 [2, 4].
     */
    default java.util.List<Integer> playerCounts() {
        java.util.SortedSet<Integer> counts = new java.util.TreeSet<>();
        for (java.util.Map<RoomOption, String> options : optionCombinations(supportedRoomOptions())) {
            for (int n = playersToStart(options); n <= capacityFor(options); n++) {
                counts.add(n);
            }
        }
        return java.util.List.copyOf(counts);
    }

    /**
     * D-196·D-360 — 선언한 맵 옵션({@link RoomOption#valued()})의 값 조합 전부(선언 순서·선택지 순서, 읽기 전용 맵). 맵 옵션이 없으면 빈 맵
     * 하나. {@link #playerCounts()} 와 {@code GameRegistry} 의 기동 검사가 같은 조합을 본다.
     */
    static java.util.List<java.util.Map<RoomOption, String>> optionCombinations(java.util.Set<RoomOption> supported) {
        java.util.List<RoomOption> valued = supported.stream().filter(RoomOption::valued).sorted().toList();
        java.util.List<java.util.Map<RoomOption, String>> combos = new java.util.ArrayList<>();
        combos.add(new java.util.EnumMap<>(RoomOption.class));
        for (RoomOption option : valued) {
            java.util.List<java.util.Map<RoomOption, String>> next = new java.util.ArrayList<>();
            for (java.util.Map<RoomOption, String> partial : combos) {
                for (String value : option.choices()) {
                    java.util.Map<RoomOption, String> combo = new java.util.EnumMap<>(RoomOption.class);
                    combo.putAll(partial);
                    combo.put(option, value);
                    next.add(combo);
                }
            }
            combos = next;
        }
        return combos.stream().map(java.util.Collections::unmodifiableMap).toList();
    }

    /** Phase 3 에서 게임 시작 시 호출. 현재는 미구현 게임이면 throws. */
    GameEngine newEngine(GameContext ctx);
}
