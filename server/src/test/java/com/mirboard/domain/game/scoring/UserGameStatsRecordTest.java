package com.mirboard.domain.game.scoring;

import static org.mockito.ArgumentMatchers.anyInt;
import static org.mockito.ArgumentMatchers.anyLong;
import static org.mockito.ArgumentMatchers.anyString;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.mock;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;

import com.mirboard.domain.lobby.auth.GuestPolicy;
import com.mirboard.domain.lobby.auth.User;
import com.mirboard.domain.lobby.auth.UserRepository;
import java.time.Clock;
import java.util.List;
import java.util.Optional;
import java.util.SplittableRandom;
import org.junit.jupiter.api.Test;

/**
 * D-376 — 메인 랭킹은 리셋 없는 누적 전적이라, 누적 전적을 쓰는 한 곳({@code record}·{@code recordDraw})이 게임 행과 통합 행에
 * 최근 결과 한 글자(W·L·D)까지 같이 쌓는다. 기간(달·해)이 없다.
 */
class UserGameStatsRecordTest {

    @Test
    void recording_appends_the_result_to_the_game_row_and_the_all_games_row() {
        UserGameStatsRepository repo = mock(UserGameStatsRepository.class);
        UserRepository users = mock(UserRepository.class);
        when(users.findById(7L)).thenReturn(Optional.empty());
        UserGameStatsService service = new UserGameStatsService(repo, users, new HonoraryTierPolicy(List.of()));

        service.record(7L, "ONE_CARD", true, 16, false, RatedMatchPolicy.UNRATED);
        // D-305 — 증감(+16)을 게임 행과 통합 행에 같이.
        verify(repo).record(7L, "ONE_CARD", 16, 1, 0, 0, "W");
        verify(repo).record(7L, UserGameStats.ALL_GAMES, 16, 1, 0, 0, "W");

        service.record(7L, "ONE_CARD", false, null, true, RatedMatchPolicy.UNRATED);
        verify(repo).record(7L, "ONE_CARD", 0, 0, 1, 1, "L");
        verify(repo).record(7L, UserGameStats.ALL_GAMES, 0, 0, 1, 1, "L");

        service.recordDraw(7L, "OMOK", RatedMatchPolicy.UNRATED);
        verify(repo).record(7L, "OMOK", 0, 0, 0, 0, "D");
        verify(repo).record(7L, UserGameStats.ALL_GAMES, 0, 0, 0, 0, "D");
    }

    @Test
    void a_guest_keeps_the_game_row_with_its_result_but_no_all_games_row() {
        UserGameStatsRepository repo = mock(UserGameStatsRepository.class);
        UserRepository users = mock(UserRepository.class);
        User guest = User.create(GuestPolicy.newUsername(new SplittableRandom(1)), GuestPolicy.NO_LOGIN_HASH,
                Clock.systemUTC());
        when(users.findById(9L)).thenReturn(Optional.of(guest));
        UserGameStatsService service = new UserGameStatsService(repo, users, new HonoraryTierPolicy(List.of()));

        service.record(9L, "ONE_CARD", true, 16, false, RatedMatchPolicy.UNRATED);

        verify(repo).record(9L, "ONE_CARD", 0, 1, 0, 0, "W");
        verify(repo, never()).record(anyLong(), eq(UserGameStats.ALL_GAMES), anyInt(), anyInt(), anyInt(), anyInt(),
                anyString());
    }
}
