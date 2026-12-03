package com.mirboard.domain.game.core;

/**
 * Test-only stub implementation of {@link GameDefinition}. 인원 2~4, 방 옵션 없음.
 *
 * <p>D-364 — 공개 상태별 동작(DISABLED 게임의 진행 중인 방 등)을 다른 패키지 테스트에서도 실제 {@link GameRegistry} 로 보려고
 * 공개했다. 엔진을 넘기면 {@link #newEngine} 이 그것을 돌려준다(안 넘기면 예전처럼 던진다).
 */
public final class FakeGameDefinition implements GameDefinition {

    private final String id;
    private final String displayName;
    private final GameStatus status;
    private final GameEngine engine;

    public FakeGameDefinition(String id, String displayName, GameStatus status) {
        this(id, displayName, status, null);
    }

    public FakeGameDefinition(String id, String displayName, GameStatus status, GameEngine engine) {
        this.id = id;
        this.displayName = displayName;
        this.status = status;
        this.engine = engine;
    }

    @Override
    public String id() {
        return id;
    }

    @Override
    public String displayName() {
        return displayName;
    }

    @Override
    public String shortDescription() {
        return "(test stub)";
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
    public GameEngine newEngine(GameContext ctx) {
        if (engine == null) {
            throw new UnsupportedOperationException("Fake — no engine");
        }
        return engine;
    }
}
