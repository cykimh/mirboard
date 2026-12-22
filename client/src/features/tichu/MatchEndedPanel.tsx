import { t } from '@/i18n/messages';
import { MatchEndCard } from '@/components/game/MatchEndCard';
import { matchEndTitle, type MatchEndView } from '@/components/game/matchEnd';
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
  spectator: boolean;
  onExit?: () => void;
  /** D-153 — 판이 끝나 방이 대기실로 돌아왔다(결과 화면 유지 중). [대기실로]가 부른다. 없으면 나가기만. */
  onBackToRoom?: () => void;
}

/** 판 끝을 공용 표(D-336)로 읽는다 — 결과 카드 제목과 승패음이 같은 값을 쓴다. */
export function tichuEndView(
  match: NonNullable<TichuRoomState['matchEnded']>,
  mySeat: number,
  myTeam: 'A' | 'B',
): MatchEndView {
  return { spectator: mySeat < 0, draw: false, ranked: false, won: match.winningTeam === myTeam, rank: null };
}

/**
 * 매치 종료 결과 패널 — 승패 헤드라인, 최종 점수, MVP,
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
  onExit,
  onBackToRoom,
}: MatchEndedPanelProps) {
  // D-375 — 제목은 공용 표(D-336 — 2:2 팀전 "이겼어요!"/"졌어요", 관전 "판이 끝났어요"), 이긴 팀은 끝난 까닭 줄. 틀·버튼은 MatchEndCard.
  const title = matchEndTitle(tichuEndView(matchEnded, mySeat, myTeam));
  // D-394 — 앉은 사람에게는 점수판과 같은 우리/상대(우리가 왼쪽), 관전자에게는 1팀/2팀 + 이긴 사람 이름.
  const spectating = mySeat < 0;
  const leftTeam = spectating ? 'A' : myTeam;
  const rightTeam = leftTeam === 'A' ? 'B' : 'A';
  const labels = spectating ? { left: '1팀', right: '2팀' } : { left: '우리', right: '상대' };
  const totals = { left: matchEnded.finalScores[leftTeam] ?? 0, right: matchEnded.finalScores[rightTeam] ?? 0 };
  const winnerLabel = matchEnded.winningTeam === leftTeam ? labels.left : labels.right;
  const winnerNames = playerIds
    .filter((_, seat) => (seat % 2 === 0 ? 'A' : 'B') === matchEnded.winningTeam)
    .map((id) => usernames[id] ?? `#${id}`)
    .join('·');
  return (
    <MatchEndCard
      className="match-ended"
      ariaLabel="매치 종료"
      title={title}
      reason={`${winnerLabel}${spectating ? `(${winnerNames})` : ' 팀'} ${t('match.ended.titleSuffix')}`}
      onBackToRoom={onBackToRoom}
      onExit={onExit}
    >
      <p>
        {t('match.ended.finalScore')} {labels.left} {totals.left} : {totals.right} {labels.right}
      </p>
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
        // D-108 — 표는 공용 컴포넌트로(첫 완주자 배지는 게임판 모달 전용).
        <RoundHistoryTable
          rows={roundHistory.map((r, i) => ({
            round: i + 1,
            left: leftTeam === 'A' ? r.teamAScore : r.teamBScore,
            right: leftTeam === 'A' ? r.teamBScore : r.teamAScore,
            doubleVictory: r.doubleVictory,
          }))}
          labels={labels}
          totals={totals}
        />
      )}
      <p>
        {t('match.ended.roundsPlayed')}: {matchEnded.roundsPlayed}
      </p>
      {onBackToRoom && <p className="hint">대기실에서 방장이 시작하면 다음 판이에요.</p>}
    </MatchEndCard>
  );
}
