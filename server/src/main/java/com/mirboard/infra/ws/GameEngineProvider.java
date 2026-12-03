package com.mirboard.infra.ws;

import com.mirboard.domain.game.core.GameContext;
import com.mirboard.domain.game.core.GameDefinition;
import com.mirboard.domain.game.core.GameEngine;
import com.mirboard.domain.game.core.GameNotFoundException;
import com.mirboard.domain.game.core.GameRegistry;
import com.mirboard.domain.lobby.room.Room;
import com.mirboard.domain.lobby.room.RoomService;
import org.springframework.stereotype.Component;

/**
 * D-98 — 인게임 디스패치의 <b>유일한</b> 진입점. 방 → gameType → {@link GameEngine} 로
 * 가는 경로를 여기 하나로 모아 컨트롤러·스케줄러가 게임 이름을 직접 쓰지 않게 한다.
 *
 * <p>D-97 이 지적한 "{@code newEngine()} 호출부 0건"이 해소되는 지점이다. 새 게임을
 * 추가할 때 본 클래스는 손대지 않는다 — {@code GameDefinition} 빈만 등록하면
 * {@link GameRegistry} 가 자동 수집한다 (D-06/D-11 의 약속).
 */
@Component
public class GameEngineProvider {

    private final GameRegistry games;

    public GameEngineProvider(GameRegistry games) {
        this.games = games;
    }

    /**
     * 이 방의 per-room 엔진. 방 설정(목표점수·판돈·봇 좌석·옵션·턴 제한)을 {@link GameContext} 에 실어
     * 엔진이 매치 종료를 스스로 판정할 수 있게 한다. D-183 — 턴 제한은 한 차례가 여러 액션인 게임이 차례 전체 마감을 엔진 타이머로 걸 때 쓴다.
     *
     * <p>D-176 — 방 옵션 값은 <b>게임이 선언한 것만</b> 싣는다({@link RoomService#effectiveOptions} — 선언한 옵션은 늘 값이 있고
     * 저장돼 있어도 선언하지 않은 옵션은 빠진다). 옵션을 안 쓰는 게임은 빈 맵이다.
     *
     * <p>D-364 — 공개 상태와 상관없이(DISABLED 포함) 등록된 게임이면 엔진을 준다. 공개 상태는 새 방 만들기·시작만 막는다 — 예전엔
     * {@code require} 가 DISABLED 에서 던져 진행 중인 방의 액션·resync·봇·타이머·'나가기'가 모두 방 해시 TTL(6시간)까지 멈췄다.
     *
     * @throws GameNotFoundException 등록되지 않은 게임
     */
    public GameEngine forRoom(Room room) {
        GameDefinition def = games.find(room.gameType())
                .orElseThrow(() -> new GameNotFoundException(room.gameType()));
        return def.newEngine(new GameContext(
                room.roomId(),
                room.playerIds(),
                room.targetScore(),
                room.stake(),
                room.botSeats(),
                RoomService.effectiveOptions(def, room),
                room.turnSeconds()));
    }
}
