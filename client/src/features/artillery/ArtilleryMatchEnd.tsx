import { MatchEndCard } from '@/components/game/MatchEndCard';
import { matchEndTitle } from '@/components/game/matchEnd';
import type { MatchResult } from '@/types/artillery';
import { teamName } from './delay';

const REASON_TEXT: Record<MatchResult['reason'], string> = {
  LAST_STANDING: '마지막까지 남은 화분이 이겼습니다.',
  ALL_DOWN: '남은 화분이 한꺼번에 떨어졌습니다.',
  NO_HUMANS: '사람이 모두 떨어져 판이 끝났습니다.',
};

interface Props {
  result: MatchResult;
  mySeat: number;
  nameOf: (seat: number) => string;
  onExit?: () => void;
  onBackToRoom?: () => void;
}

/** D-225 — 팀전 결과 문구. */
const TEAM_REASON_TEXT: Record<MatchResult['reason'], string> = {
  LAST_STANDING: '한 팀만 남았습니다.',
  ALL_DOWN: '두 팀이 한꺼번에 떨어졌습니다 — 떨어지기 직전 체력 합으로 가렸어요.',
  NO_HUMANS: '사람이 모두 떨어져 남은 화분 수·체력으로 가렸습니다.',
};

/**
 * 순위 카드 — 게임판을 유지한 채 보여 준다(D-120·D-153). 팀전이면 이긴 팀·무승부(D-225).
 * D-375 — 제목은 공용 표(D-336 `matchEndTitle` — 1:1·팀전 "이겼어요!"/"졌어요", 3인 이상 개인전 "1위!"/"N위"), 틀·버튼은 `MatchEndCard`.
 * 팀전의 이긴 팀 이름은 끝난 까닭 줄 앞에 둔다(관전자도 누가 이겼는지 보게).
 */
export function ArtilleryMatchEnd({ result, mySeat, nameOf, onExit, onBackToRoom }: Props) {
  const teams = result.teams === true;
  const winnerTeam = result.winnerTeam ?? null;
  const me = result.placements.find((p) => p.seat === mySeat);
  const iWon = teams
    ? winnerTeam !== null && mySeat >= 0 && mySeat % 2 === winnerTeam && !me?.deserted
    : !!me && me.rank === 1 && !me.deserted;
  const title = matchEndTitle({
    spectator: !me,
    draw: teams && winnerTeam === null,
    ranked: !teams && result.placements.length >= 3,
    won: iWon,
    rank: me && !me.deserted ? me.rank : null,
  });
  const why = (teams ? TEAM_REASON_TEXT : REASON_TEXT)[result.reason];
  const reason = teams && winnerTeam !== null ? `${teamName(winnerTeam)} 승리 · ${why}` : why;
  return (
    <MatchEndCard
      className="ar-end"
      ariaLabel="게임 결과"
      title={title}
      reason={reason}
      onBackToRoom={onBackToRoom}
      onExit={onExit}
    >
      <ol className="ar-end-list">
        {result.placements.map((p) => (
          <li key={p.seat} className={`ar-end-row${p.seat === mySeat ? ' ar-end-me' : ''}`}>
            <span className="ar-end-rank">
              {p.deserted
                ? '탈주'
                : teams
                  ? winnerTeam === null
                    ? '무'
                    : p.seat % 2 === winnerTeam
                      ? '승'
                      : '패'
                  : `${p.rank}위`}
            </span>
            {teams && <span className={`ar-team-chip ar-team-${p.seat % 2}`}>{teamName(p.seat % 2)}</span>}
            <span className="ar-end-name">
              {nameOf(p.seat)}
              {p.seat === mySeat ? ' (나)' : ''}
            </span>
            <span className="ar-end-hp">체력 {p.hp}</span>
          </li>
        ))}
      </ol>
    </MatchEndCard>
  );
}
