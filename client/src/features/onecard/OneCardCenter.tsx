import {
  SUIT_LABEL,
  SUIT_SYMBOL,
  cardKey,
  cardLabel,
  rankLabel,
  type OneCardCard,
  type OneCardSuit,
} from '@/types/onecard';
import type { LastRace } from './onecardStore';
import { OneCardCardChip, toneOf } from './OneCardCardChip';
import { drawCount } from './onecardRules';
import { SUIT_CLASS } from './OneCardFace';
import { attackLevel } from './useOneCardFx';

/** D-340 — 잡히면 창 주인이 먹는 장수(룰 §9.1). */
export const CATCH_PENALTY = 1;

/**
 * 방금 닫힌 경쟁의 안내 — 화면은 줄마다(D-340 — 잡기는 두 줄: 잡은 사람 / 잡힌 사람과 벌칙, 이름이 길어도 한 줄에 몰려 잘리지 않게),
 * 스크린리더 알림은 줄을 이은 한 문장({@link raceResultText}).
 */
export function raceResultLines(race: LastRace, nameOf: (seat: number) => string): string[] {
  switch (race.outcome) {
    case 'CALLED':
      return [`원카드! ${nameOf(race.bySeat)} 안전`];
    case 'CAUGHT':
      // 창 주인을 모르면(다른 창의 해소) 잡은 사람만.
      return race.ownerSeat >= 0
        ? [`${nameOf(race.bySeat)} 잡기 성공!`, `${nameOf(race.ownerSeat)} +${CATCH_PENALTY}장`]
        : [`${nameOf(race.bySeat)} 잡기 성공!`];
    case 'EXPIRED':
      return ['시간 초과'];
    case 'CANCELLED':
      return ['탈주로 경쟁이 취소됐습니다'];
  }
}

export function raceResultText(race: LastRace, nameOf: (seat: number) => string): string {
  return raceResultLines(race, nameOf).join(' — ');
}

interface Props {
  topCard: OneCardCard | null;
  declaredSuit: OneCardSuit | null;
  attackStack: number;
  drawPileCount: number;
  /** 지금 차례인 사람 이름, 없으면 null. */
  turnName: string | null;
  /** D-262 — 내 차례. 가운데 배지가 내 이름 대신 "내 차례"라고 한다(내 자리에는 차례 배지가 없다). */
  myTurn?: boolean;
  raceOpen: boolean;
  lastRace: LastRace | null;
  late: boolean;
  nameOf: (seat: number) => string;
  /**
   * D-139 후속 — 방금 낸 카드가 날아오는 중이면 내기 전 맨 위 카드(와 지정 무늬). 날아온 카드가 다 덮을 때까지 가운데는 이전 카드를
   * 그대로 보이고, 내려앉으면(null) 새 맨 위 카드로 바뀐다.
   */
  landingUnder?: { card: OneCardCard | null; declaredSuit: OneCardSuit | null } | null;
  /** D-152 — 내 차례면 더미를 눌러 먹는다(아래 "먹기" 버튼과 같은 일). 없으면 더미는 그림이다. */
  onDraw?: () => void;
  /** D-144 — 맨 위 바로 전에 낸 카드들(최근 것이 앞). D-150 — 맨 위 옆에 작게 겹친다. */
  discardTrail?: OneCardCard[];
}

/**
 * 가운데 — 뽑을 더미, 맨 위 카드와 지정 무늬, 공격 누적, 차례, 경쟁 결과. 모두 공개 정보다. D-139 — 진행 방향과 남은 턴 시간은 경기장
 * 맨 위 상태 줄(`OneCardTable`)로 옮겼다.
 */
export function OneCardCenter({
  topCard,
  declaredSuit,
  attackStack,
  drawPileCount,
  turnName,
  myTurn = false,
  raceOpen,
  lastRace,
  late,
  nameOf,
  landingUnder = null,
  discardTrail = [],
  onDraw,
}: Props) {
  const shownTop = landingUnder ? landingUnder.card : topCard;
  const shownSuit = landingUnder ? landingUnder.declaredSuit : declaredSuit;
  // 날아오는 동안 맨 위 자리는 이전 카드(= 이전 카드 줄의 첫 장)다 — 같은 카드를 두 번 두지 않는다.
  const beneath = landingUnder ? discardTrail.slice(1) : discardTrail;
  return (
    <section className="oc-center" aria-label="테이블">
      <div className="oc-piles">
        {/* D-151 — 작은 뒷면 몇 겹 위에 장수만. 전체 문장은 보조기기·마우스 오버로. D-152 — 내 차례면 눌러서 먹는 버튼. */}
        {onDraw ? (
          <button
            type="button"
            className="oc-pile oc-pile-draw"
            aria-label={`먹기 (${drawCount(attackStack)}장) — 뽑을 더미 ${drawPileCount}장`}
            title={`눌러서 먹기 (${drawCount(attackStack)}장)`}
            data-empty={drawPileCount === 0 ? '' : undefined}
            onClick={onDraw}
          >
            <span className="oc-pile-count" aria-hidden="true">
              {drawPileCount}
            </span>
          </button>
        ) : (
          <div
            className="oc-pile"
            role="img"
            aria-label={`뽑을 더미 ${drawPileCount}장`}
            title={`뽑을 더미 ${drawPileCount}장`}
            data-empty={drawPileCount === 0 ? '' : undefined}
          >
            <span className="oc-pile-count" aria-hidden="true">
              {drawPileCount}
            </span>
          </div>
        )}
        {/* D-260 — 공격 누적 단계(1~4). 네온 테마가 맨 위 카드에 불꽃 테두리를 두른다(기본 모습은 쓰지 않는다). */}
        <div className="oc-top" data-attack={attackStack > 0 ? attackLevel(attackStack) : undefined}>
          {shownTop ? (
            <OneCardCardChip card={shownTop} />
          ) : (
            <span className="oc-top-empty">—</span>
          )}
          {/* D-154 — 자리를 늘 둔다(비면 보이지만 않게) — 7 을 낼 때마다 칸 높이가 바뀌어 게임판이 흔들렸다. */}
          <span
            className={`oc-badge oc-declared${shownSuit ? ` ${SUIT_CLASS[shownSuit]}` : ''}`}
            data-empty={shownSuit ? undefined : ''}
            aria-hidden={shownSuit ? undefined : true}
          >
            {shownSuit ? `지정 ${SUIT_SYMBOL[shownSuit]} ${SUIT_LABEL[shownSuit]}` : '지정'}
          </span>
        </div>
        {/* D-154 — 비어도 자리(폭)를 둔다 — 첫 카드를 낼 때 줄이 옆으로 밀렸다. */}
        {beneath.length === 0 && <div className="oc-trail" aria-hidden="true" />}
        {beneath.length > 0 && (
          // D-150 — 맨 위 옆에 바로 전 카드들을 작게 겹친다. 위에서부터 오래된 순이라 맨 아래(맨 앞)가 바로 전 카드고, 위 카드들은
          // 귀퉁이의 숫자·무늬만 보인다. 보조기기에는 한 줄로(최근 것부터).
          <div
            className="oc-trail"
            role="img"
            aria-label={`이전에 낸 카드: ${beneath.map(cardLabel).join(', ')}`}
          >
            {[...beneath].reverse().map((card) => (
              <span key={cardKey(card)} className={`oc-trail-card ${toneOf(card)}${card.suit ? ` ${SUIT_CLASS[card.suit]}` : ''}`} aria-hidden="true">
                {card.joker ? '★' : `${SUIT_SYMBOL[card.suit!]}${rankLabel(card.rank)}`}
              </span>
            ))}
          </div>
        )}
      </div>

      <div className="oc-center-info">
        {attackStack > 0 && (
          <span className="oc-badge oc-attack" data-level={attackLevel(attackStack)}>
            공격 +{attackStack}
          </span>
        )}
        {raceOpen ? (
          <span className="oc-badge oc-race-status">원카드 경쟁 중</span>
        ) : (
          turnName && (
            <span className={`oc-badge${myTurn ? ' oc-badge-turn' : ''}`}>{myTurn ? '내 차례' : `${turnName} 차례`}</span>
          )
        )}
      </div>

      {/* D-154 — 경쟁 결과 줄도 자리를 둔다(한 줄). */}
      <div className="oc-race-line">
        {lastRace &&
          !raceOpen &&
          raceResultLines(lastRace, nameOf).map((line, i) => (
            <p key={i} className={`oc-race-result${i > 0 ? ' oc-race-result-sub' : ''}`}>
              {line}
            </p>
          ))}
        {late && <p className="oc-race-late">늦었어요 — 이미 끝난 경쟁입니다</p>}
      </div>
    </section>
  );
}
