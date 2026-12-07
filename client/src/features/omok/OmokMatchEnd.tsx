import { useId } from "react";
import { MatchEndCard } from "@/components/game/MatchEndCard";
import { matchEndTitle } from "@/components/game/matchEnd";
import type { OmokMatchResult, OmokMode } from "@/types/omok";
import { OmokDefs, StoneBody, artId } from "./OmokArt";

const REASON_TEXT: Record<OmokMatchResult["reason"], string> = {
  FIVE: "5목",
  RESIGN: "기권",
  TIMEOUT: "시간 초과 두 번",
  DESERTED: "나감",
  BOARD_FULL: "판이 가득 참",
  NO_LEGAL_MOVE: "흑이 둘 곳이 금수뿐",
};

const FIVE = [0, 1, 2, 3, 4];

interface Props {
  result: OmokMatchResult;
  /** 판에 5목 줄이 그어지는 중 — 줄이 다 그어진 뒤에 카드가 뜬다(D-192, 연출 줄이기면 바로). */
  afterWinLine?: boolean;
  mode: OmokMode | null;
  mySeat: number;
  /** 이 판에 앉지 않은 사람(관전자) — 제목이 "판이 끝났어요". */
  spectator?: boolean;
  nameOf: (seat: number) => string;
  showNumbers: boolean;
  onToggleNumbers: () => void;
  /** [나가기] — 게임판의 나가기 경로(확인 창 포함)를 그대로 받는다. */
  onExit?: () => void;
  /** [대기실로] — 대기실 복귀가 있는 판(D-153)만. 없으면 [나가기]가 주 버튼이다. */
  onBackToRoom?: () => void;
}

/**
 * 판 결과 (룰 §10). 판은 그대로 보이고(승리 줄·수 번호) 이 카드가 아래에 붙는다. D-192 — 놋쇠 테를 두른 나무 현판.
 * D-340 — 제목·버튼 이름은 공용 표(D-336 `matchEndTitle`·`MATCH_END_*`): 1:1·2:2 팀전 모두 순위전이 아니고 won = 내 편 승리.
 * 상세 줄은 한 줄로 — 5목이면 "흑 5목 — 이긴 사람", 그 밖은 "흑 승 — 이긴 사람" + 사유(누가 기권 등).
 */
export function OmokMatchEnd({
  result,
  afterWinLine = false,
  mode,
  mySeat,
  spectator = false,
  nameOf,
  showNumbers,
  onToggleNumbers,
  onExit,
  onBackToRoom,
}: Props) {
  const id = artId(useId());
  const draw = result.winnerColor === null;
  const seated = !spectator && mySeat >= 0;
  const iWon = !draw && seated && result.winnerSeats.includes(mySeat);
  const iLost = !draw && seated && !iWon;
  const colorName = result.winnerColor === "BLACK" ? "흑" : "백";
  const headline = matchEndTitle({
    spectator: !seated,
    draw,
    ranked: false,
    won: iWon,
    rank: null,
  });
  const winners = result.winnerSeats.map(nameOf).join(" · ");
  const team = mode === "TEAMS_2V2" ? " 팀" : "";
  const five = !draw && result.reason === "FIVE";
  const detail = five
    ? `${colorName}${team} 5목 — ${winners}`
    : draw
      ? null
      : `${colorName}${team} 승 — ${winners}`;
  const cause = five
    ? null
    : result.causeSeat >= 0 &&
        (result.reason === "RESIGN" ||
          result.reason === "TIMEOUT" ||
          result.reason === "DESERTED")
      ? `${nameOf(result.causeSeat)} — ${REASON_TEXT[result.reason]}`
      : REASON_TEXT[result.reason]; // 비김은 제목이 "비겼어요"라 사유(판이 가득 참 등)만 한 줄

  return (
    <MatchEndCard
      className={`om-end${afterWinLine ? " om-end-after-line" : ""}${iLost ? " om-end-lost" : ""}${
        draw
          ? " om-end-draw"
          : result.reason === "FIVE"
            ? " om-end-five"
            : " om-end-quiet"
      }`}
      titleClassName="om-end-title"
      role="status"
      title={headline}
      art={
        <>
          {/* 현판 장식 — 이긴 색 돌 다섯 개와 금 상감 줄(5목으로 끝났을 때), 아니면 흑백 한 쌍. 그림 조각이라 기본 테마에서는 안 보인다. */}
          {result.winnerColor && result.reason === "FIVE" ? (
            <svg
              className="om-art om-end-art"
              viewBox="-0.6 -0.6 5.2 1.2"
              aria-hidden="true"
            >
              <OmokDefs id={id} />
              <line className="om-end-inlay" x1={0} y1={0} x2={4} y2={0} />
              {FIVE.map((i) => (
                <g
                  key={i}
                  className={`om-stone om-stone-${result.winnerColor === "BLACK" ? "black" : "white"}`}
                  transform={`translate(${i} 0)`}
                >
                  <StoneBody id={id} color={result.winnerColor!} seed={i + 1} />
                </g>
              ))}
            </svg>
          ) : (
            <svg
              className="om-art om-end-art om-end-art-pair"
              viewBox="-0.6 -0.6 2.1 1.2"
              aria-hidden="true"
            >
              <OmokDefs id={id} />
              {/* D-194 — 기권·시간 초과·나감으로 끝났으면 진 색 돌이 흐리다(무승부는 둘 다 그대로). */}
              <g
                className={`om-stone om-stone-black${result.winnerColor === "WHITE" ? " om-end-stone-lost" : ""}`}
                transform="translate(0 0)"
              >
                <StoneBody id={id} color="BLACK" />
              </g>
              <g
                className={`om-stone om-stone-white${result.winnerColor === "BLACK" ? " om-end-stone-lost" : ""}`}
                transform="translate(0.9 0)"
              >
                <StoneBody id={id} color="WHITE" seed={2} />
              </g>
            </svg>
          )}
        </>
      }
      onBackToRoom={onBackToRoom}
      onExit={onExit}
      extraActions={
        <button
          type="button"
          className="game-btn"
          onClick={onToggleNumbers}
          aria-pressed={showNumbers}
        >
          {showNumbers ? "수 번호 숨기기" : "수 번호 보기"}
        </button>
      }
    >
      {detail && <p className="om-end-line">{detail}</p>}
      {cause && <p className="om-end-line om-end-muted">{cause}</p>}
    </MatchEndCard>
  );
}
