package com.mirboard.domain.game.yutmadang;

import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameStatus;
import com.mirboard.domain.game.core.RoomOption;
import com.mirboard.domain.game.yutmadang.persistence.YutMadangStateStore;
import java.security.SecureRandom;
import java.time.Clock;
import java.util.EnumSet;
import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.Set;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

/**
 * 윷마당의 카탈로그 메타데이터 + 엔진 팩토리 (D-344·D-348). {@code GameRegistry} 가 자동 수집한다.
 *
 * <p><b>공개 상태는 설정이다</b>({@code mirboard.yutmadang.status} = {@code MIRBOARD_YUTMADANG_STATUS}, 기본 {@code AVAILABLE} — D-351 공개,
 * 그전까지 {@code DISABLED}). 되돌리기는 운영 시크릿 {@code COMING_SOON}(`docs/deploy.md` "게임 공개 상태").
 * 기본값은 {@code application.yml} 과 아래 {@code @Value} 두 곳에 있고 같아야 한다({@code YutMadangGameDefinitionTest}).
 *
 * <p>개인전 2~4인(정원 4, 방장이 [N명으로 시작]) / 2:2 팀전(정확히 4) — 방 설정 {@code TEAM_MODE}(D-176, 오목과 같은 옵션)와 봇 난이도
 * {@code BOT_LEVEL}. 차례 제한은 차례 전체(엔진 타이머, D-183) — 끔·30·45·60, 기본 45초, 대기실 라벨 "차례 제한".
 */
@Component
public final class YutMadangGameDefinition implements GameDefinition {

    public static final String ID = "YUT_MADANG";

    private final YutMadangStateStore stateStore;
    private final Clock clock;
    private final ApplicationEventPublisher publisher;
    private final GameStatus status;
    private final SecureRandom random = new SecureRandom();

    public YutMadangGameDefinition(YutMadangStateStore stateStore,
                                   Clock clock,
                                   ApplicationEventPublisher publisher,
                                   @Value("${mirboard.yutmadang.status:AVAILABLE}") GameStatus status) {
        this.stateStore = stateStore;
        this.clock = clock;
        this.publisher = publisher;
        this.status = Objects.requireNonNull(status,
                "mirboard.yutmadang.status(환경 변수 MIRBOARD_YUTMADANG_STATUS)가 비어 있다 — "
                        + "AVAILABLE, COMING_SOON, DISABLED 중 하나여야 한다");
    }

    @Override
    public String id() {
        return ID;
    }

    @Override
    public String displayName() {
        return "윷마당";
    }

    @Override
    public String shortDescription() {
        return "전통 윷놀이에 대보름 카드 16장을 더했다. 빽도·업기·잡기·지름길, 손에 든 카드 두 장으로 판을 뒤집는다. 2~4인·2:2.";
    }

    @Override
    public int minPlayers() {
        return 2;
    }

    @Override
    public int maxPlayers() {
        return 4;
    }

    @Override
    public GameStatus status() {
        return status;
    }

    @Override
    public Set<RoomOption> supportedRoomOptions() {
        return EnumSet.of(RoomOption.TEAM_MODE, RoomOption.BOT_LEVEL);
    }

    /** 개인전 정원 4·2:2 정원 4 — 둘 다 4라 정원은 같고 시작 인원만 다르다. */
    @Override
    public int capacityFor(Map<RoomOption, String> options) {
        return 4;
    }

    @Override
    public int playersToStart(Map<RoomOption, String> options) {
        return YutMadangSettings.from(options).mode() == com.mirboard.domain.game.yutmadang.state.Mode.TEAMS_2V2 ? 4 : 2;
    }

    @Override
    public int defaultTurnSeconds() {
        return 45;
    }

    @Override
    public List<Integer> turnSecondsChoices() {
        return List.of(0, 30, 45, 60);
    }

    @Override
    public String turnLimitLabel() {
        return "차례 제한";
    }

    @Override
    public GameEngine newEngine(GameContext ctx) {
        return new YutMadangGameEngine(ctx, stateStore, clock, random, publisher);
    }
}
