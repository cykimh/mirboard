import { t } from '@/i18n/messages';
import { MatchEndCard } from '@/components/game/MatchEndCard';
import { matchEndTitle } from '@/components/game/matchEnd';
import { SeatAvatar } from './SeatAvatar';
import { RoundHistoryTable } from './RoundHistoryTable';
import type { TichuRoomState } from './tichuStore';

interface MatchEndedPanelProps {
  matchEnded: NonNullable<TichuRoomState['matchEnded']>;
  roundHistory: TichuRoomState['roundHistory'];
  playerIds: number[];
  myUserId: number;
  /** playerIds 내 내 좌석. 관전자는 -1 → 중립 문구. */
  mySeat: number;
  myTeam: 'A' | 'B';
  usernames: Record<number, string>;
  botSeats: number[];
  /** 판돈(0=내기 없음). >0 일 때만 칩 정산 표를 렌더. */
  stake: number;
  chips: Record<number, number>;
  chipDeltas: Record<number, number>;
  spectator: boolean;
  onExit?: () => void;
  /** D-153 — 판이 끝나 방이 대기실로 돌아왔다(결과 화면 유지 중). [대기실로]가 부른다. 없으면 나가기만. */
  onBackToRoom?: () => void;
}

/**
 * 매치 종료 결과 패널 — 승패 헤드라인, 최종 점수, 칩 정산(내기 방), MVP,
 * 라운드별 점수표, 그리고 [대기실로](D-153 — '한 판 더' 대신)·[나가기] 액션.
 *
 * D-87 에서 GameTable 에서 분리. D-375 — 틀·제목·버튼은 공용 MatchEndCard(다른 게임과 같은 말 — "메인으로" 대신 "나가기").
 */
export function MatchEndedPanel({
  matchEnded,
  roundHistory,
  playerIds,
  myUserId,
  mySeat,
  myTeam,
  usernames,
  botSeats,
  stake,
  chips,
  chipDeltas,
  onExit,
  onBackToRoom,
}: MatchEndedPanelProps) {
  // D-375 — 제목은 공용 표(D-336 — 2:2 팀전 "이겼어요!"/"졌어요", 관전 "판이 끝났어요"), 이긴 팀은 끝난 까닭 줄. 틀·버튼은 MatchEndCard.
  const title = matchEndTitle({
    spectator: mySeat < 0,
    draw: false,
    ranked: false,
    won: matchEnded.winningTeam === myTeam,
    rank: null,
  });
  return (
    <MatchEndCard
      className="match-ended"
      ariaLabel="매치 종료"
      title={title}
      reason={`Team ${matchEnded.winningTeam} ${t('match.ended.titleSuffix')}`}
      onBackToRoom={onBackToRoom}
      onExit={onExit}
    >
      <p>
        {t('match.ended.finalScore')} A {matchEnded.finalScores.A ?? 0} : {matchEnded.finalScores.B ?? 0} B
      </p>
      {stake > 0 && (
        <div className="match-chip-board">
          {mySeat >= 0 && (chipDeltas[myUserId] ?? 0) !== 0 && (
            <p
              className={`match-chip-delta ${
                (chipDeltas[myUserId] ?? 0) >= 0 ? 'win' : 'lose'
              }`}
            >
              {(chipDeltas[myUserId] ?? 0) >= 0
                ? `💰 +${chipDeltas[myUserId]}칩`
                : `💸 ${chipDeltas[myUserId]}칩`}
            </p>
          )}
          <table className="chip-standings">
            <tbody>
              {playerIds
                .map((uid) => ({ uid, c: chips[uid] ?? 0, d: chipDeltas[uid] ?? 0 }))
                .sort((a, b) => b.c - a.c)
                .map((row, i) => (
                  <tr key={row.uid} className={row.uid === myUserId ? 'me' : ''}>
                    <td>{i + 1}</td>
                    <td>{usernames[row.uid] ?? `#${row.uid}`}</td>
                    <td>💰 {row.c.toLocaleString()}</td>
                    <td className={row.d >= 0 ? 'win' : 'lose'}>
                      {row.d > 0 ? `+${row.d}` : row.d < 0 ? `${row.d}` : '—'}
                    </td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      )}
      {matchEnded.mvpUserId != null && (() => {
        const mvpId = matchEnded.mvpUserId;
        const mvpSeat = playerIds.indexOf(mvpId);
        return (
          <div className="match-mvp">
            <span className="mvp-label">🏅 MVP</span>
            <SeatAvatar
              seat={mvpSeat >= 0 ? mvpSeat : 0}
              userId={mvpId}
              size={44}
              isBot={botSeats.includes(mvpSeat)}
            />
            <span className="mvp-name">
              {usernames[mvpId] ?? `#${mvpId}`}
              {mvpId === myUserId ? ' (나!)' : ''}
            </span>
            {matchEnded.mvpStat && (
              <span className="mvp-stat">{matchEnded.mvpStat}</span>
            )}
          </div>
        );
      })()}
      {roundHistory.length > 0 && (
        // D-108 — 표는 공용 컴포넌트로. 이 패널은 Team A/B 관점을 유지한다
        // (첫 완주자 배지는 게임판 모달 전용 — 여기 마크업은 이동 전과 동일).
        <RoundHistoryTable
          rows={roundHistory.map((r, i) => ({
            round: i + 1,
            left: r.teamAScore,
            right: r.teamBScore,
            doubleVictory: r.doubleVictory,
          }))}
          labels={{ left: 'Team A', right: 'Team B' }}
          totals={{
            left: matchEnded.finalScores.A ?? 0,
            right: matchEnded.finalScores.B ?? 0,
          }}
        />
      )}
      <p>
        {t('match.ended.roundsPlayed')}: {matchEnded.roundsPlayed}
      </p>
      {onBackToRoom && <p className="hint">대기실에서 방장이 시작하면 다음 판이에요.</p>}
    </MatchEndCard>
  );
}
