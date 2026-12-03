import { MATCH_END_BACK, MATCH_END_EXIT, matchEndTitle, matchOutcomeCue, type MatchEndView } from '@/components/game/matchEnd';
import type { DambadukMatchResult } from '@/types/dambaduk';
import { COLOR_KEY, COLOR_NAME } from './dambadukTheme';

export const END_REASON_TEXT: Record<DambadukMatchResult['reason'], string> = {
  SEPARATED: '모두 담으로 갈라졌어요',
  FROZEN: '섞인 땅이 더는 바뀔 수 없어요',
  LAST_STANDING: '한 사람만 남았어요',
  TIMEOUT: '시간 초과로 끝났어요',
  DESERTED: '나가서 끝났어요',
};

const EXIT_TEXT = { TIMEOUT: '시간 초과로 빠짐', DESERTED: '나감' } as const;

/**
 * D-336·D-338 — 담바둑 결과를 공용 판 끝 표(`matchEndTitle`·`matchOutcomeCue`)의 말로. 2인은 1:1(이김/짐), 3인은 순위전(1위!/N위 —
 * 2위 이하는 패배음 대신 마침음). 순위·승패는 서버가 정한 값이다.
 */
export function dambadukEndView(result: DambadukMatchResult, mySeat: number, seatCount: number): MatchEndView {
  const mine = result.standings.find((st) => st.seat === mySeat);
  return {
    spectator: mySeat < 0,
    draw: result.draw,
    ranked: seatCount >= 3,
    won: mySeat >= 0 && result.winners.includes(mySeat),
    rank: mine?.rank ?? null,
  };
}

/** 판 끝 승패음 — 관전자는 작은 승리음(예전 그대로). */
export function dambadukOutcomeCue(view: MatchEndView) {
  const cue = matchOutcomeCue(view);
  return cue ? { cue, gain: 1 } : { cue: 'match.win' as const, gain: 0.7 };
}

interface Props {
  result: DambadukMatchResult;
  seatColors: number[];
  seatCount: number;
  mySeat: number;
  nameOf: (seat: number) => string;
  onExit?: () => void;
  onBackToRoom?: () => void;
}

/**
 * 판 결과 (룰 §6·§7) — 순위표(집·가장 큰 집·빠짐). 판은 그대로 보이고(집 번짐) 이 현판이 아래에 붙는다. 제목·버튼 이름은 D-336 표,
 * [대기실로](주) + [나가기](보조) — 대기실 복귀가 없는 판은 [나가기] 하나가 주.
 */
export function DambadukMatchEnd({ result, seatColors, seatCount, mySeat, nameOf, onExit, onBackToRoom }: Props) {
  const view = dambadukEndView(result, mySeat, seatCount);
  const cue = matchOutcomeCue(view);
  const won = cue === 'match.win';
  const lost = cue === 'match.lose';
  const headline = matchEndTitle(view);
  const rows = [...result.standings].sort((a, b) => a.rank - b.rank || a.seat - b.seat);

  return (
    <section
      className={`db-end${won ? ' db-end-won' : ''}${lost ? ' db-end-lost' : ''}${cue === 'match.draw' ? ' db-end-draw' : ''}`}
      aria-label="판 결과"
      role="status"
    >
      <p className="db-end-title">{headline}</p>
      <p className="db-end-line db-end-muted">{END_REASON_TEXT[result.reason]}</p>
      <table className="db-end-table">
        <thead>
          <tr>
            <th scope="col">순위</th>
            <th scope="col">이름</th>
            <th scope="col">집</th>
            <th scope="col">가장 큰 집</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((st) => (
            <tr
              key={st.seat}
              className={`${st.seat === mySeat ? 'db-end-me' : ''}${
                result.winners.includes(st.seat) ? ' db-end-winner' : ''
              }${st.exit ? ' db-end-out' : ''}`.trim() || undefined}
            >
              <td>{st.rank}</td>
              <td>
                <span className={`db-dot db-c-${COLOR_KEY[seatColors[st.seat] ?? 0]}`} aria-hidden="true" />
                <span className="db-sr">{COLOR_NAME[seatColors[st.seat] ?? 0]} </span>
                {nameOf(st.seat)}
                {st.seat === mySeat ? ' (나)' : ''}
                {st.exit && <span className="db-end-exit"> · {EXIT_TEXT[st.exit]}</span>}
              </td>
              <td>{st.score}칸</td>
              <td>{st.largest}칸</td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="db-end-actions">
        {onBackToRoom && (
          <button type="button" className="db-primary" onClick={onBackToRoom}>
            {MATCH_END_BACK}
          </button>
        )}
        {onExit && (
          <button type="button" className={onBackToRoom ? 'db-secondary' : 'db-primary'} onClick={onExit}>
            {MATCH_END_EXIT}
          </button>
        )}
      </div>
    </section>
  );
}
