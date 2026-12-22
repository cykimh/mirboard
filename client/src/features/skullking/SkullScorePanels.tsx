import type { CompletedRoundView, MatchEndedPayload } from '@/types/skullking';
import { MatchEndCard } from '@/components/game/MatchEndCard';
import { matchEndTitle, type MatchEndView } from '@/components/game/matchEnd';
import { SkullRoundHistoryTable } from './SkullRoundHistoryTable';
import { TreasureChestArt } from './SkullCardArt';
import { cabinTheme } from './skullKingTheme';

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

interface RoundResultProps {
  round: CompletedRoundView;
  /** 이 라운드까지의 누적 — 다음 라운드 예측 중이면 스토어의 누적이 곧 그 값이다. */
  cumulativeScores: Record<number, number>;
  mySeat: number;
  nameOf: (seat: number) => string;
  onOpenHistory: () => void;
  onDismiss: () => void;
}

/**
 * 직전 라운드 결과 (§10, §11, D-120). 적중/실패와 **보너스가 왜 0인지**가 읽혀야 한다 —
 * 예측을 놓치면 획득 카드와 무관하게 보너스가 전부 소멸하는 게 이 게임의 핵심 긴장이다(§11).
 *
 * 서버는 라운드 사이에 멈추지 않으므로 이 패널은 **다음 라운드 예측 중**에 뜬다. 그래서
 * 입력을 막지 않는다 — 예측 패널·손패 아래에 놓이고, 닫을 수 있다.
 */
export function SkullRoundResultPanel({
  round,
  cumulativeScores,
  mySeat,
  nameOf,
  onOpenHistory,
  onDismiss,
}: RoundResultProps) {
  const seats = Object.keys(round.scores)
    .map(Number)
    .sort((a, b) => a - b);
  const title = `라운드 ${round.roundNumber} 결과`;

  return (
    <section className="sk-round-result" aria-label={title}>
      <h3>{title}</h3>
      <div className="sk-history-scroll">
        <table className="sk-score-table">
          <thead>
            <tr>
              <th>플레이어</th>
              <th>예측</th>
              <th>획득</th>
              <th>기본</th>
              <th>보너스</th>
              <th>합계</th>
              <th>누적</th>
            </tr>
          </thead>
          <tbody>
            {seats.map((seat) => {
              const s = round.scores[seat];
              const hit = s.bid === s.won;
              const mine = seat === mySeat;
              return (
                <tr
                  key={seat}
                  className={`${hit ? 'sk-history-hit' : 'sk-history-miss'}${
                    mine ? ' sk-round-result-me' : ''
                  }`}
                >
                  <td>
                    <span className="sk-round-result-name" title={nameOf(seat)}>
                      {nameOf(seat)}
                    </span>
                    {mine && <span className="sk-history-tag">(나)</span>}
                  </td>
                  <td>{s.bid}</td>
                  <td>{s.won}</td>
                  <td>{signed(s.base)}</td>
                  <td>{s.bonus > 0 ? `+${s.bonus}` : hit ? '0' : '—'}</td>
                  <td>
                    {/* D-231 — 정산 연출: 적중은 금화가 튀고 실패는 물이 튄다(꾸밈). */}
                    {cabinTheme && <span className={hit ? 'sk-fx-coin' : 'sk-fx-splash'} aria-hidden />}
                    <strong>
                      {signed(s.total)} {hit ? '✓' : '✗'}
                    </strong>
                  </td>
                  <td>{cumulativeScores[seat] ?? 0}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="sk-round-note">예측을 맞히지 못하면 보너스는 전부 소멸합니다.</p>
      <div className="sk-round-result-actions">
        {/* D-375 — 판 밖 공용 버튼(.game-btn) */}
        <button type="button" className="game-btn" aria-haspopup="dialog" onClick={onOpenHistory}>
          점수표 전체
        </button>
        <button type="button" className="game-btn game-btn-primary" onClick={onDismiss}>
          닫기
        </button>
      </div>
    </section>
  );
}

/**
 * D-375 — 판 끝을 공용 표(D-336)로 읽는다(제목·승패음이 같은 값을 쓴다): 2인 1:1 "이겼어요!"/"졌어요", 3인 이상 "1위!"/"N위"(공동 승리도
 * "1위!"), 모두 승자면 "비겼어요". 순위 = 나보다 점수가 높은 사람 수 + 1(탈주 좌석은 순위 밖).
 */
export function skullMatchEndView(match: MatchEndedPayload, mySeat: number, desertedSeats: number[]): MatchEndView {
  const seats = Object.keys(match.finalScores).map(Number);
  const won = match.winners.includes(mySeat);
  const seated = mySeat >= 0 && match.finalScores[mySeat] !== undefined;
  const above = seats.filter((seat) => match.finalScores[seat] > match.finalScores[mySeat]).length;
  return {
    spectator: !seated,
    draw: seats.length > 1 && match.winners.length === seats.length,
    ranked: seats.length >= 3,
    won,
    rank: !seated || desertedSeats.includes(mySeat) ? null : won ? 1 : Math.max(2, 1 + above),
  };
}

interface MatchEndProps {
  match: MatchEndedPayload;
  mySeat: number;
  nameOf: (seat: number) => string;
  onExit?: () => void;
  /** D-153 — 판이 끝나 방이 대기실로 돌아왔다(이 세션이 전이를 봐 결과 화면을 유지하는 중). [대기실로]가 부른다. */
  onBackToRoom?: () => void;
  /** 라운드 표용 (D-120). 합계는 `match.finalScores` 를 쓴다. */
  completedRounds?: CompletedRoundView[];
  seats?: number[];
  desertedSeats?: number[];
}

/** 매치 종료 (§12). 공동 승리가 가능하고(§13-⑰) 탈주 좌석은 후보에서 빠진다(§13-⑳). */
export function SkullMatchEndPanel({
  match,
  mySeat,
  nameOf,
  onExit,
  onBackToRoom,
  completedRounds = [],
  seats = [],
  desertedSeats = [],
}: MatchEndProps) {
  const ranked = Object.keys(match.finalScores)
    .map(Number)
    .sort((a, b) => match.finalScores[b] - match.finalScores[a]);
  const iWon = match.winners.includes(mySeat);
  const tableSeats =
    seats.length > 0 ? seats : Object.keys(match.finalScores).map(Number).sort((a, b) => a - b);
  const title = matchEndTitle(skullMatchEndView(match, mySeat, desertedSeats));

  return (
    <MatchEndCard
      className={`sk-match-end${iWon ? ' sk-match-won' : ''}`}
      ariaLabel="매치 종료"
      art={
        /* D-231 — 매치 승리 축하: 보물 상자와 금화 비(꾸밈). D-394 — 이긴 사람의 화면에만(예전엔 꼴찌에게도 내렸다). */
        cabinTheme &&
        iWon && (
          <div className="sk-fx-treasure" aria-hidden>
            <span className="sk-fx-rain">
              {Array.from({ length: 12 }, (_, i) => (
                <i key={i} style={{ ['--sk-i' as string]: i }} />
              ))}
            </span>
            <TreasureChestArt />
          </div>
        )
      }
      title={title}
      reason={
        match.winners.length === 0
          ? '승자 없음'
          : `${match.winners.map(nameOf).join(', ')} — ${match.roundsPlayed}라운드`
      }
      onBackToRoom={onBackToRoom}
      onExit={onExit}
    >
      <ol className="sk-final-scores">
        {ranked.map((seat) => (
          <li key={seat} className={match.winners.includes(seat) ? 'sk-winner' : ''}>
            <span>{nameOf(seat)}</span>
            <strong>{match.finalScores[seat]}</strong>
          </li>
        ))}
      </ol>

      {match.roundsPlayed < 10 && (
        <p className="sk-round-note">
          탈주로 조기 종료된 매치입니다 ({match.roundsPlayed}라운드 완주).
        </p>
      )}

      {completedRounds.length > 0 && (
        <details className="sk-match-history">
          <summary>라운드별 점수</summary>
          <SkullRoundHistoryTable
            rounds={completedRounds}
            seats={tableSeats}
            totals={match.finalScores}
            mySeat={mySeat}
            nameOf={nameOf}
            desertedSeats={desertedSeats}
          />
        </details>
      )}

      {onBackToRoom && <p className="sk-match-next">대기실에서 방장이 시작하면 다음 판이에요.</p>}
    </MatchEndCard>
  );
}
