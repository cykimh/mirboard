package com.mirboard.domain.game.yutmadang.state;

import com.fasterxml.jackson.annotation.JsonAutoDetect;
import com.fasterxml.jackson.annotation.JsonAutoDetect.Visibility;
import com.fasterxml.jackson.annotation.JsonIgnoreProperties;
import com.mirboard.domain.game.core.GameState;
import java.util.List;

/**
 * 윷마당 한 판의 전체 상태 (`docs/plans/yutmadang.md` §3). 1판 = 1매치. 손·제시 카드는 여기 있고 뷰 함수가 가른다(§12.1).
 * 미래 결과(난수 씨앗)는 두지 않는다.
 *
 * @param sides       편마다 말 목록
 * @param firstSeat   선 좌석
 * @param turn        지금 차례(DRAFT·ENDED 면 null)
 * @param turnCount   지금까지 시작된 차례 수
 * @param actionCount 성공한 액션 수(무한 루프 방지 상한)
 * @param stats       시뮬레이션·기록용 카드 쓰임 수(카드 이름 → 횟수). 공개 정보만 센다
 */
@JsonAutoDetect(isGetterVisibility = Visibility.NONE)
@JsonIgnoreProperties(ignoreUnknown = true)
public record YutMadangState(Mode mode,
                             List<SeatState> seats,
                             List<List<Piece>> sides,
                             List<Totem> totems,
                             Phase phase,
                             long phaseStartedAt,
                             int firstSeat,
                             TurnState turn,
                             Handover handover,
                             int turnCount,
                             int actionCount,
                             MatchResult result) implements GameState {

    public YutMadangState {
        seats = List.copyOf(seats);
        sides = sides.stream().map(List::copyOf).toList();
        totems = totems == null ? List.of() : List.copyOf(totems);
    }

    public int seatCount() {
        return seats.size();
    }

    public boolean ended() {
        return phase == Phase.ENDED;
    }

    public SeatState seat(int seat) {
        return seats.get(seat);
    }

    public List<Piece> side(int side) {
        return sides.get(side);
    }

    public int sideOf(int seat) {
        return mode.sideOf(seat);
    }
}
