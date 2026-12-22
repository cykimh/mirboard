import { useMemo, useState } from 'react';
import { t } from '@/i18n/messages';
import type { Card } from '@/types/tichu';
import { cardKey } from '@/types/tichu';
import { comboLabel, isSelectionPlayable } from './handType';
import { useLinger } from '@/components/game/useLinger';
import { sortedHand, useTichuStore } from './tichuStore';
import { TICHU_ROUND_HOLD_MS, TICHU_ROUND_SWEEP_MS } from './tichuRoundTail';

interface UseGameTableModelArgs {
  playerIds: number[];
  myUserId: number;
}

/**
 * 게임판 뷰 모델 — tichuStore 구독과 거기서 나오는 파생값을 한곳에 모은다.
 *
 * GameTable 이 조립 루트로만 남게 하려고 D-87 에서 추가했다. 여기서 나가는 값은
 * 전부 store + props 의 함수이고 부수효과는 없다(부수효과는 useGameTableEffects).
 * 유일한 예외가 소원 모달의 대기 플레이(pendingWishPlay)인데, 모달 표시 여부를
 * 여기서 계산하므로 같은 자리에 둔다.
 *
 * phaseLabel/arenaTint 는 tableView 가 null 이면 의미가 없다 — 호출부가 로딩
 * 분기에서 걸러내므로 그때 값은 쓰이지 않는다.
 */
export function useGameTableModel({ playerIds, myUserId }: UseGameTableModelArgs) {
  // D-394 — 라운드의 마지막 패. 스토어(서버 상태)는 이미 다음 라운드지만 잠깐 동안 지난 모습(`held`)을 그린다. 차례가 없어(−1) 낼 수도
  // 넘길 수도 없다. `sweeping` 은 그 뒷부분 — 가운데 패가 가져간 좌석으로 쓸려 가는 동안.
  const roundTail = useTichuStore((s) => s.roundTail);
  const held = useLinger(roundTail, TICHU_ROUND_HOLD_MS);
  const sweeping = useLinger(roundTail, TICHU_ROUND_SWEEP_MS) === null ? held : null;
  const liveTable = useTichuStore((s) => s.tableView);
  const liveHand = useTichuStore((s) => s.privateHand);
  const tableView = held ? held.table : liveTable;
  const privateHand = held ? held.privateHand : liveHand;
  const selectedCardKeys = useTichuStore((s) => s.selectedCardKeys);
  const toggleCardSelection = useTichuStore((s) => s.toggleCardSelection);
  const clearSelection = useTichuStore((s) => s.clearSelection);
  const passSelection = useTichuStore((s) => s.passSelection);
  const pendingPassCardKey = useTichuStore((s) => s.pendingPassCardKey);
  const selectPassCard = useTichuStore((s) => s.selectPassCard);
  const assignPassSlot = useTichuStore((s) => s.assignPassSlot);
  const clearPassSelection = useTichuStore((s) => s.clearPassSelection);
  const reorderHand = useTichuStore((s) => s.reorderHand);
  const orderedHand = useTichuStore((s) => sortedHand(held ? { ...s, privateHand: held.privateHand } : s));
  const errorMessage = useTichuStore((s) => s.errorMessage);
  const errorSeq = useTichuStore((s) => s.errorSeq);
  const errorSticky = useTichuStore((s) => s.errorSticky);
  const roundEnded = useTichuStore((s) => s.roundEnded);
  const matchEnded = useTichuStore((s) => s.matchEnded);
  const roundHistory = useTichuStore((s) => s.roundHistory);
  const disconnectedSeats = useTichuStore((s) => s.disconnectedSeats);
  const lastReceived = useTichuStore((s) => s.lastReceived);
  const liveTrickPlays = useTichuStore((s) => s.trickPlays);
  const trickPlays = held ? held.trickPlays : liveTrickPlays;
  const lastTrick = useTichuStore((s) => s.lastTrick);
  const clearReceived = useTichuStore((s) => s.clearReceived);
  const setError = useTichuStore((s) => s.setError);
  const setRoundEnded = useTichuStore((s) => s.setRoundEnded);

  const mySeat = playerIds.indexOf(myUserId);
  const myTeam: 'A' | 'B' = mySeat >= 0 && mySeat % 2 === 1 ? 'B' : 'A';
  // D-109 — 마작이 포함된 플레이는 소원 모달을 먼저 거친다. 여기 담겨 있는 동안은
  // 아직 서버로 나가지 않은 상태이고, 모달을 취소하면 그대로 폐기된다.
  const [pendingWishPlay, setPendingWishPlay] = useState<Card[] | null>(null);

  const phase = tableView?.phase ?? null;
  const dealingCardCount = tableView?.dealingCardCount ?? 0;
  const isInDealing = phase === 'DEALING';
  const isInPassing = phase === 'PASSING';
  const isInPlaying = phase === 'PLAYING';
  const iAmReady = isInDealing && (tableView?.readySeats ?? []).includes(mySeat);
  const iAmPassSubmitted =
    isInPassing && (tableView?.passingSubmittedSeats ?? []).includes(mySeat);
  const myDeclaration = tableView?.declarations?.[mySeat] ?? 'NONE';
  const myTurn = isInPlaying && tableView !== null && tableView.currentTurnSeat === mySeat;

  // Dragon 양도 강제 상태: Dragon 단독으로 내가 받았고, 서버가 TrickTaken 대신
  // TurnChanged(taker=mySeat) 만 발행해서 currentTurnSeat 가 다시 본인.
  const mustGiveDragon =
    isInPlaying &&
    tableView !== null &&
    tableView.currentTopSeat === mySeat &&
    tableView.currentTurnSeat === mySeat &&
    tableView.currentTop !== null &&
    tableView.currentTop.cards.length === 1 &&
    tableView.currentTop.cards[0].special === 'DRAGON';

  const selectedCards = useMemo<Card[]>(() => {
    if (!privateHand) return [];
    return privateHand.cards.filter((c) => selectedCardKeys.has(cardKey(c)));
  }, [privateHand, selectedCardKeys]);

  // Phase 12C/#2 — 선택 카드 조합명 ("페어2" 형식, 표시용 hint. 서버가 실제 검증).
  const selectedCombo = useMemo(
    () => comboLabel(selectedCards),
    [selectedCards],
  );

  // 선택한 패를 "지금 진짜로 낼 수 있는지" — 서버 HandComparator 미러로 좁게 판정.
  // 확실히 불가일 때만 false → 내기 버튼 비활성(거짓 비활성 회피, 위시는 서버 판정).
  const selectedPlayable = useMemo(
    () => isInPlaying && isSelectionPlayable(selectedCards, tableView?.currentTop ?? null),
    [isInPlaying, selectedCards, tableView?.currentTop],
  );

  const passCardsBySlot = useMemo(() => {
    if (!privateHand) return { left: null, partner: null, right: null };
    const findByKey = (key: string | null): Card | null =>
      key ? privateHand.cards.find((c) => cardKey(c) === key) ?? null : null;
    return {
      left: findByKey(passSelection.left),
      partner: findByKey(passSelection.partner),
      right: findByKey(passSelection.right),
    };
  }, [privateHand, passSelection]);

  // Phase 15(#2) — 줄 사람에게 배정된 카드는 손패에서 제거(시각적으로도 사라짐).
  const assignedPassKeys = useMemo(
    () => new Set(Object.values(passSelection).filter((v): v is string => v !== null)),
    [passSelection],
  );
  const handCards = useMemo(
    () =>
      // D-387 — 낸 뒤에도 넘긴 세 장은 손패에서 빼 둔다(아래 "넘긴 카드" 칸에 보인다 — 같은 카드가 두 곳에 보이지 않게).
      isInPassing ? orderedHand.filter((c) => !assignedPassKeys.has(cardKey(c))) : orderedHand,
    [orderedHand, isInPassing, assignedPassKeys],
  );

  const phaseLabel =
    phase === 'DEALING'
      ? `${t('game.phase.dealing')} (${dealingCardCount}${t('seat.handCardsSuffix')})`
      : phase === 'PASSING'
      ? t('game.phase.passing')
      : phase === 'PLAYING'
      ? t('game.phase.playing')
      : t('game.phase.roundEnd');

  // P3(8) — 티츄 선언 시 경기장 틴트: 그랜드=빨강 우선, 일반=파랑(라운드 동안 지속).
  const declValues = Object.values(tableView?.declarations ?? {});
  const arenaTint = declValues.includes('GRAND_TICHU')
    ? 'arena-tint-grand'
    : declValues.includes('TICHU')
    ? 'arena-tint-tichu'
    : '';

  return {
    held,
    sweeping,
    // 스토어 값
    tableView,
    privateHand,
    selectedCardKeys,
    passSelection,
    pendingPassCardKey,
    errorMessage,
    errorSeq,
    errorSticky,
    roundEnded,
    matchEnded,
    roundHistory,
    disconnectedSeats,
    lastReceived,
    trickPlays,
    lastTrick,
    // 스토어 액션
    toggleCardSelection,
    clearSelection,
    selectPassCard,
    assignPassSlot,
    clearPassSelection,
    reorderHand,
    clearReceived,
    setError,
    setRoundEnded,
    // 파생
    mySeat,
    myTeam,
    phase,
    dealingCardCount,
    isInDealing,
    isInPassing,
    isInPlaying,
    iAmReady,
    iAmPassSubmitted,
    myDeclaration,
    myTurn,
    pendingWishPlay,
    setPendingWishPlay,
    mustGiveDragon,
    selectedCards,
    selectedCombo,
    selectedPlayable,
    passCardsBySlot,
    handCards,
    phaseLabel,
    arenaTint,
  };
}
