import { t } from '@/i18n/messages';
import { Button } from '@/components/ui/button';
import type { Card, PrivateHand, TichuDeclaration } from '@/types/tichu';
import { CardChip } from './CardChip';
import { SortableHand } from './SortableHand';
import { getSelectedKeys } from './gameTableSelection';
import type { PassSlot } from './tichuStore';
import { PASS_DIRECTIONS, VIEW_POS_LABEL, passTargetSeat, viewPosOf } from './seatView';

/**
 * 패 넘기기 칸 머리 (D-387) — 방향 화살표 + 받는 사람 이름. 칸 순서(왼쪽·파트너·오른쪽)가 화면의 좌석 자리와 같고,
 * 이름 색은 좌석 명패와 같다(파트너 = 우리, 좌·우 = 상대).
 */
function PassSlotHead({ slot, mySeat, nameOf }: { slot: PassSlot; mySeat: number; nameOf?: (seat: number) => string }) {
  const seat = passTargetSeat(slot, mySeat);
  const pos = viewPosOf(seat, mySeat);
  const { label, arrow } = VIEW_POS_LABEL[pos];
  const name = nameOf?.(seat);
  return (
    <div className={`slot-label tc-pass-head tc-${slot === 'partner' ? 'us' : 'them'}`}>
      <span className="tc-pass-arrow" aria-hidden="true">
        {arrow}
      </span>
      <span className="tc-pass-dir">{label}</span>
      {name && <span className="tc-pass-who">{name}</span>}
    </div>
  );
}

interface MyHandPanelProps {
  privateHand: PrivateHand | null;
  /** 실제로 그릴 손패 (패스 단계에서 배정된 카드는 제외된 상태). */
  handCards: Card[];
  selectedCardKeys: Set<string>;
  passSelection: Record<PassSlot, string | null>;
  pendingPassCardKey: string | null;
  passCardsBySlot: Record<PassSlot, Card | null>;
  selectedCards: Card[];
  /** 선택 조합명 hint (표시용 — 서버가 실제 검증). */
  selectedCombo: string;
  selectedPlayable: boolean;
  isInDealing: boolean;
  isInPassing: boolean;
  isInPlaying: boolean;
  iAmReady: boolean;
  iAmPassSubmitted: boolean;
  dealingCardCount: number;
  myDeclaration: TichuDeclaration;
  onCardClick: (c: Card) => void;
  onReorder: (fromKey: string, toKey: string) => void;
  onAssignPassSlot: (slot: PassSlot) => void;
  onClearPassSelection: () => void;
  onDeclareTichu: () => void;
  onDeclareGrandTichu: () => void;
  onReady: () => void;
  /** D-387 — 플레이 단계의 패스·내기도 이 막대에 있다(버튼 자리는 한 곳). */
  myTurn?: boolean;
  canPass?: boolean;
  onPass?: () => void;
  onPlay?: () => void;
  /** D-387 — 패 넘기기 칸이 받는 사람을 가리키게: 내 좌석과 좌석 → 이름. 없으면 방향 말만 보인다. */
  mySeat?: number;
  nameOf?: (seat: number) => string;
  /** D-394 — 끝난 라운드의 마지막 모습을 보여 주는 중(서버는 이미 다음 라운드). 고르기·선언을 받지 않는다. */
  roundOver?: boolean;
}

/**
 * 내 손패(.my-hand) + 단계별 액션 바(.action-bar).
 *
 * 액션 바는 딜링(선언/준비)·패스(슬롯 배정)·플레이(안내 줄 + 패스·티츄 선언·내기)에서 렌더한다.
 * D-387 — 버튼 자리는 이 막대 한 곳이다(예전에는 패스·내기가 경기장 안 내 좌석 양옆에 있어 명패와 겹치고 버튼이 두 곳으로 갈렸다).
 * 휴대폰에서는 막대가 화면 아래에 붙는다(엄지 자리).
 *
 * 관전자에게는 호출부가 아예 렌더하지 않는다.
 *
 * D-87 에서 GameTable 에서 분리. 마크업·클래스명·조건 모두 이동 전과 동일하다.
 */
export function MyHandPanel({
  privateHand,
  handCards,
  selectedCardKeys,
  passSelection,
  pendingPassCardKey,
  passCardsBySlot,
  selectedCards,
  selectedCombo,
  selectedPlayable,
  isInDealing,
  isInPassing,
  isInPlaying,
  iAmReady,
  iAmPassSubmitted,
  dealingCardCount,
  myDeclaration,
  onCardClick,
  onReorder,
  onAssignPassSlot,
  onClearPassSelection,
  onDeclareTichu,
  onDeclareGrandTichu,
  onReady,
  myTurn = false,
  canPass = false,
  onPass,
  onPlay,
  mySeat = 0,
  nameOf,
  roundOver = false,
}: MyHandPanelProps) {
  const showActionBar = isInDealing || isInPassing || isInPlaying;
  const canDeclare = !roundOver && myDeclaration === 'NONE' && (privateHand?.cards.length ?? 0) === 14;

  return (
    <>
      <div
        className={`my-hand${
          isInPassing && !iAmPassSubmitted && !pendingPassCardKey ? ' pick-emphasis' : ''
        }`}
      >
        {privateHand ? (
          <SortableHand
            cards={handCards}
            selectedKeys={getSelectedKeys(
              selectedCardKeys,
              passSelection,
              isInPassing,
              pendingPassCardKey,
            )}
            onCardClick={roundOver ? () => {} : onCardClick}
            onReorder={onReorder}
            // 플레이 단계만 겹침 허용(공간 남으면 안 겹침, #1). 패스/딜링은 펼침(#2).
            overlap={isInPlaying}
          />
        ) : (
          <p>{t('hand.loading')}</p>
        )}
      </div>

      {showActionBar && (
        <div
          className={`action-bar${isInPassing ? ' passing' : ''}${isInPlaying ? ' tc-bar-play' : ''}${
            isInPlaying && myTurn ? ' tc-bar-myturn' : ''
          }`}
        >
          {isInDealing && !iAmReady && (
            <>
              {dealingCardCount === 8 && myDeclaration === 'NONE' && (
                <Button type="button" size="sm" variant="secondary" className="tc-btn tc-btn-seal" onClick={onDeclareGrandTichu}>
                  {t('dealing.declareGrand')}
                </Button>
              )}
              {dealingCardCount === 14 && myDeclaration === 'NONE' && (
                <Button type="button" size="sm" variant="secondary" className="tc-btn tc-btn-seal" onClick={onDeclareTichu}>
                  {t('dealing.declareTichu')}
                </Button>
              )}
              <Button type="button" size="sm" className="tc-btn tc-btn-gold" onClick={onReady}>
                {myDeclaration === 'NONE'
                  ? t('dealing.skip.noDeclare')
                  : t('dealing.skip.declared')}
              </Button>
            </>
          )}
          {isInDealing && iAmReady && <p className="hint">{t('dealing.waiting')}</p>}

          {isInPassing && !iAmPassSubmitted && privateHand && (
            <div className="arena-pass">
              <p className="pass-hint">
                {pendingPassCardKey
                  ? '카드를 골랐어요 — 줄 사람 칸을 누르세요'
                  : '손패에서 카드를 고른 뒤 줄 사람 칸을 누르세요 (한 사람에 한 장)'}
              </p>
              <div className="pass-slots">
                {PASS_DIRECTIONS.map((slot) => {
                  const c = passCardsBySlot[slot];
                  // Phase 15(#2) — 배정된 줄 사람은 선택지(버튼) 없애고 정적
                  // 칩으로 고정. 잘못 골랐으면 "초기화" 로 다시.
                  if (c) {
                    return (
                      <div key={slot} className={`pass-slot filled tc-pass-${slot}`}>
                        <PassSlotHead slot={slot} mySeat={mySeat} nameOf={nameOf} />
                        <span className="tc-pass-well">
                          <CardChip card={c} />
                          <span className="slot-done" aria-label="정함">
                            ✓
                          </span>
                        </span>
                      </div>
                    );
                  }
                  return (
                    <button
                      type="button"
                      key={slot}
                      className={`pass-slot tc-pass-${slot} ${pendingPassCardKey ? 'droppable' : ''}`}
                      onClick={() => onAssignPassSlot(slot)}
                      disabled={!pendingPassCardKey}
                    >
                      <PassSlotHead slot={slot} mySeat={mySeat} nameOf={nameOf} />
                      <span className="tc-pass-well">
                        <span className="slot-empty">{pendingPassCardKey ? '여기에' : t('pass.slot.empty')}</span>
                      </span>
                    </button>
                  );
                })}
              </div>
              <Button type="button" size="sm" variant="outline" className="tc-btn" onClick={onClearPassSelection}>
                {t('pass.clear')}
              </Button>
            </div>
          )}
          {isInPassing && iAmPassSubmitted && (
            <div className="arena-pass tc-pass-sent">
              {/* D-387 — 낸 뒤에도 무엇을 누구에게 줬는지 남긴다(교환이 끝나 손패에서 빠지면 사라진다). */}
              {passCardsBySlot.left && passCardsBySlot.partner && passCardsBySlot.right && (
                <div className="pass-slots" aria-label="넘긴 카드">
                  {PASS_DIRECTIONS.map((slot) => (
                    <div key={slot} className={`pass-slot filled tc-pass-${slot}`}>
                      <PassSlotHead slot={slot} mySeat={mySeat} nameOf={nameOf} />
                      <span className="tc-pass-well">
                        <CardChip card={passCardsBySlot[slot] as Card} />
                      </span>
                    </div>
                  ))}
                </div>
              )}
              <p className="hint">{t('pass.waiting')}</p>
            </div>
          )}

          {isInPlaying && (
            <>
              {/* 안내 줄은 늘 한 줄 — 고른 조합이 생겨도 막대 높이가 바뀌지 않는다. */}
              <span className={`combo-hint${selectedCards.length === 0 ? ' tc-hint-idle' : ''}`} aria-live="polite">
                {roundOver ? (
                  '라운드 끝'
                ) : selectedCards.length > 0 ? (
                  <>
                    선택: {selectedCombo}
                    {' '}({selectedCards.length}{t('seat.handCardsSuffix')})
                    {selectedCombo !== '?' && !selectedPlayable && (
                      <span className="combo-illegal"> · 지금 낼 수 없음</span>
                    )}
                  </>
                ) : myTurn ? (
                  '내 차례 — 낼 카드를 고르세요'
                ) : (
                  '차례를 기다리는 중'
                )}
              </span>
              <div className="tc-play-actions" aria-label="내 차례 액션">
                <Button
                  type="button"
                  className="seat-action-btn pass"
                  variant="secondary"
                  onClick={onPass}
                  disabled={!canPass}
                >
                  {t('play.action.pass')}
                </Button>
                {canDeclare && (
                  <Button type="button" size="sm" variant="outline" className="tc-btn tc-btn-seal" onClick={onDeclareTichu}>
                    {t('play.action.declareTichu')}
                  </Button>
                )}
                <Button
                  type="button"
                  className="seat-action-btn play"
                  onClick={onPlay}
                  disabled={!myTurn || !selectedPlayable}
                >
                  {t('play.action.play')}
                  {selectedCards.length > 0 ? ` (${selectedCards.length}${t('seat.handCardsSuffix')})` : ''}
                </Button>
              </div>
            </>
          )}
        </div>
      )}
    </>
  );
}
