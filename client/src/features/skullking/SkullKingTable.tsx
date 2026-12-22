import type { Tier } from '@/api/users';
import { GameEndedNote } from '@/components/game/MatchEndCard';
import { GameHeaderTitle, SpectatingBadge } from '@/components/game/GameHeaderBadges';
import { TierBadge } from '@/components/TierBadge';
import { useEffect, useMemo, useRef, useState } from 'react';
import { useAuthStore } from '@/features/auth/authStore';
import { useStompRoom } from '@/ws/useStompRoom';
import { ReconnectBanner } from '@/components/ReconnectBanner';
import { ErrorNotice } from '@/components/notice/FloatingNotice';
import { GameMenu } from '@/components/GameMenu';
import { RoomChat } from '@/features/chat/RoomChat';
import { useRoomChatStore } from '@/features/chat/roomChatStore';
import { skullkingRoomSink } from './skullkingRoomSink';
import { useLinger } from '@/components/game/useLinger';
import { useEndHold } from '@/components/game/useEndHold';
import { matchOutcomeCue } from '@/components/game/matchEnd';
import { playTableSfx } from '@/features/sound/tableSfx';
import { useSfx } from '@/features/sound/useSfx';
import { bidsRevealed, lastRoundResult, useSkullKingStore } from './skullkingStore';
import { tableLayout, type TableSide } from '@/components/seatOrder';
import { leadSuitOf, nextTurnSeat, seatAccent, seatMinWidth } from './seatLayout';
import { SkullSeatCard } from './SkullSeatCard';
import { SkullTrickRow } from './SkullTrickRow';
import { SkullCardChip } from './SkullCardChip';
import { SkullHandPanel } from './SkullHandPanel';
import { BidPanel } from './BidPanel';
import { SkullMatchEndPanel, SkullRoundResultPanel, skullMatchEndView } from './SkullScorePanels';
import { SkullRoundHistoryModal } from './SkullRoundHistoryModal';
import { TutorialDialog } from '@/features/tutorial/TutorialDialog';
import { useTutorialGate } from '@/features/tutorial/useTutorialGate';
import { useVoiceChat, voiceStatusOf } from '@/features/voice/useVoiceChat';
import { useTurnTitleAlert } from '@/features/notify/useTurnTitleAlert';
import { useSeatChatLines } from '@/features/chat/useSeatChatLines';
import { SKULL_KING_TUTORIAL } from './tutorial/skullkingTutorial';
import { cabinTheme, skThemeClass } from './skullKingTheme';
import { SKULL_ROUND_HOLD_MS, useBidReveal } from './skullFx';

interface Props {
  roomId: string;
  playerIds: number[];
  myUserId: number;
  spectator?: boolean;
  botSeats?: number[];
  usernames?: Record<number, string>;
  turnSeconds?: number;
  spectatorCount?: number;
  onExit?: () => void;
  /**
   * D-120 — 방이 이미 FINISHED 인데 이 세션이 IN_GAME→FINISHED 전이를 봐서 게임판을
   * 유지하는 중. 입력을 숨기고, 나가기에 탈주 확인을 묻지 않는다.
   */
  roomFinished?: boolean;
  /** D-136 — 봇과 연습 방(방의 fillWithBots). 머리 줄에 "🤖 혼자 연습". */
  practice?: boolean;
  /** D-153 — 판이 끝나 방이 대기실로 돌아왔다(이 세션이 전이를 봐 결과 화면을 유지하는 중). [대기실로]가 부른다. */
  onBackToRoom?: () => void;
  /** D-135 — 방장 강제 종료(확인은 호출 측). RoomPage 가 방장이고 나머지가 모두 봇일 때만 넘긴다 — 없으면 버튼도 없다. */
  onAbort?: () => void;
  /** D-162 — 방장만: 끊긴 사람을 내보낸다(확인은 부르는 쪽이). */
  onKick?: (userId: number) => void;
  /** D-166 — userId → 이 게임 계급(봇·게스트 없음). 좌석 이름 옆 아이콘. */
  tiers?: Record<number, Tier>;
}

const signed = (n: number) => (n > 0 ? `+${n}` : `${n}`);

/**
 * 스컬킹 게임판 조립 루트 (D-103, S6). 티츄 `GameTable` 과 같은 구조로 자기 소켓을 소유하고
 * 자기 sink 를 주입한다 — 그래서 두 게임의 코드 경로가 겹치지 않는다.
 *
 * <p>기하는 **테이블 격자**다(D-132): 상대 좌석은 내 기준 왼쪽 옆줄 → 윗줄(5인 이상은 위쪽 반원) → 오른쪽 옆줄에 시계
 * 방향으로 앉고(`tableLayout`), 가운데 칸에 재생순 트릭 레일(D-103 — 카드는 좌석 앞이 아니라 레일에)과 진행 방향 화살표를
 * 둔다. 폭 미디어 없이 옆줄 폭만 줄인다. 좌석 수의 권위값은 `tableView.seats.length`(스토어의 `seats`)이며 `playerIds` 는
 * 이름·아바타 조회용이다.
 */
export function SkullKingTable({
  roomId,
  playerIds,
  myUserId,
  spectator = false,
  botSeats = [],
  usernames = {},
  turnSeconds = 0,
  spectatorCount = 0,
  onExit,
  roomFinished = false,
  onBackToRoom,
  onAbort,
  onKick,
  tiers = {},
  practice = false,
}: Props) {
  const token = useAuthStore((s) => s.token);
  const { connected, sendAction, sendChat, sendVoice, subscribeVoice, chatPanelOpenRef } = useStompRoom(
    roomId,
    token,
    skullkingRoomSink,
  );
  // D-156 — 음성 대화(무료 P2P, D-155 와 같은 훅).
  const voice = useVoiceChat({ myUserId, connected, send: sendVoice, subscribe: subscribeVoice });
  const [chatOpen, setChatOpen] = useState(false);
  const chatUnread = useRoomChatStore((s) => s.unreadCount);
  // D-120 — 점수표 모달·결과 패널 닫기는 서버 상태가 아니라 이 화면의 로컬 상태다.
  const [historyOpen, setHistoryOpen] = useState(false);
  const [dismissedRound, setDismissedRound] = useState<number | null>(null);
  // D-121 — 게임판에서는 수동으로만 연다(자동 노출 없음). 입찰·턴 타이머가 계속 흐른다.
  const rules = useTutorialGate(SKULL_KING_TUTORIAL.seenKey, false);

  const live = useSkullKingStore();
  // D-394 — 라운드의 마지막 트릭. 스토어(서버 상태)는 이미 다음 라운드지만 잠깐 동안 지난 모습을 그린다. 그동안 차례도 입력도 없다.
  // 판이 끝났으면 결과 카드 뒤 판에도 그 트릭을 남긴다(손패·점수는 최종값 그대로).
  const held = useLinger(live.roundTail, SKULL_ROUND_HOLD_MS);
  const endTail = live.matchEnded && live.roundTail?.roundNumber === live.roundNumber ? live.roundTail : null;
  const s = useMemo(() => {
    if (held) {
      const { roundNumber, handSize, settled, seats, cumulativeScores } = held;
      const past = { roundNumber, handSize, settledTrick: settled, seats, cumulativeScores };
      return { ...live, ...past, phase: 'PLAYING' as const, trick: [], hand: [], currentTurnSeat: -1 };
    }
    return endTail ? { ...live, phase: 'PLAYING' as const, trick: [], settledTrick: endTail.settled } : live;
  }, [live, held, endTail]);
  const { muted, toggleMute, playChime } = useSfx();
  const revealed = bidsRevealed(s);
  const seatCount = s.seats.length || playerIds.length;
  const mySeat = spectator ? -1 : s.mySeat;
  const { bottomSeat, slots } = tableLayout(seatCount, mySeat);
  // D-163 — 보낸 사람 좌석(나는 "(나)" 줄) 위에 최근 채팅 한 줄.
  const chatLines = useSeatChatLines(playerIds);
  const leadSuit = leadSuitOf(s.trick);
  // D-132 후속 m2 — 강제 종료는 결과 없이 방만 끝나 스토어의 차례가 남는다. 끝난 판에는 차례(테두리·"다음"·"내 차례")가 없다.
  const turnSeat = roomFinished ? -1 : s.currentTurnSeat;
  const myTurn = !spectator && mySeat >= 0 && turnSeat === mySeat;
  // D-132 — 일반 진행 기준 다음 차례(입찰·라운드 정리·트릭의 마지막 사람이면 없음). 트릭이 막 끝나(TRICK_TAKEN) 승자의
  // 리드(TURN_CHANGED)를 기다리는 동안은 currentTurnSeat 가 방금 낸 마지막 사람이다 — 다음 리드는 승자라 아직 다음을 모른다.
  // (마지막 사람이 승자면 그 사람이 곧 리드하므로 그대로 계산한다.) 후속 m3 — 지금 차례가 그 트릭의 마지막으로 낸 사람일
  // 때만 기다리는 중이다. resync 는 settledTrick 을 남기므로, 놓친 이벤트 뒤 다음 트릭의 리드 차례로 들어오면 남은 것은 지난
  // 트릭이다 — 승자만 비교하면 리드 전까지 "다음"이 빈다.
  const settled = s.settledTrick;
  const awaitingLead =
    s.trick.length === 0 &&
    settled !== null &&
    settled.cards[settled.cards.length - 1]?.seat === turnSeat && // .at() 은 iOS 15.4 미만에 없다(빌드가 보완하지 않음)
    settled.winnerSeat !== turnSeat;
  const nextSeat = awaitingLead ? -1 : nextTurnSeat(turnSeat, seatCount, s.trick.length);

  // D-394 — 내 차례 알림(다른 게임과 같은 소리).
  const wasMyTurn = useRef(myTurn);
  useEffect(() => {
    if (myTurn && !wasMyTurn.current) playChime();
    wasMyTurn.current = myTurn;
  }, [myTurn, playChime]);

  // D-394 — 판 끝: 마지막 트릭을 보인 뒤 결과 카드, 그 박자에 승패음 하나(공용 표). 붙잡을 트릭이 없으면(탈주) 바로.
  const endShown = useEndHold(live.matchEnded !== null, held ? SKULL_ROUND_HOLD_MS : 0, live.matchEndedFresh);
  const cuedMatch = useRef<unknown>(null);
  useEffect(() => {
    const match = live.matchEnded;
    // 마운트 직후의 렌더는 지난 판의 값을 들고 있을 수 있다(스토어는 첫 effect 에서 비운다) — 지금 값과 같을 때만.
    if (!endShown || !match || !live.matchEndedFresh || cuedMatch.current === match) return;
    if (useSkullKingStore.getState().matchEnded !== match) return;
    cuedMatch.current = match;
    const view = skullMatchEndView(match, mySeat, live.desertedSeats);
    const cue = matchOutcomeCue(view);
    if (cue) playTableSfx(cue);
    else if (view.spectator) playTableSfx('match.win', { gain: 0.8 });
  }, [endShown, live.matchEnded, live.matchEndedFresh, live.desertedSeats, mySeat]);

  // D-231 — 연출 전용 파생값(화면만). 방금 끝난 트릭의 승자(다음 카드가 나오면 사라진다)·예측 공개 순간·좌석이 앉은 쪽.
  const wonSeat = s.phase === 'PLAYING' && s.trick.length === 0 && settled ? settled.winnerSeat : -1;
  const revealRound = useBidReveal(s.phase, s.roundNumber);
  const sideOfSeat = (seat: number) =>
    seat === bottomSeat || seat === mySeat ? 'bottom' : slots.find((x) => x.seat === seat)?.side;

  const nameOf = (seat: number) => {
    const uid = playerIds[seat];
    if (botSeats.includes(seat)) return usernames[uid] ?? `봇 ${seat}`;
    return usernames[uid] ?? `#${uid ?? seat}`;
  };

  const seatAt = (seat: number, side: TableSide | 'bottom', slot: number) => {
    const view = s.seats.find((x) => x.seat === seat);
    if (!view) return null;
    return (
      <SkullSeatCard
        key={seat}
        seat={view}
        userId={playerIds[seat]}
        username={usernames[playerIds[seat]]}
        isBot={botSeats.includes(seat)}
        isTurn={turnSeat === seat}
        isNext={nextSeat === seat}
        isDeserted={s.desertedSeats.includes(seat)}
        isDisconnected={s.disconnectedSeats.has(seat)}
        onKick={onKick && !roomFinished && seat !== mySeat ? () => onKick(playerIds[seat]) : undefined}
        bidsRevealed={revealed}
        side={side}
        slot={slot}
        voice={voiceStatusOf(voice, playerIds[seat])}
        chat={chatLines[seat]}
        tier={tiers[playerIds[seat]]}
        justWon={wonSeat === seat}
      />
    );
  };
  // 옆줄마다 묶는다 — 좌석 DOM 순서가 slots 순서(= 진행 순서)다.
  const sideRow = (side: TableSide) => {
    const row = slots.filter((x) => x.side === side);
    if (row.length === 0) return null;
    return <div className={`sk-felt-${side}`}>{row.map((x) => seatAt(x.seat, side, x.index))}</div>;
  };

  const mySeatView = s.seats.find((x) => x.seat === mySeat) ?? null;
  // D-332 — 다른 탭에 가 있는 동안 내가 할 일이 오면 탭 제목이 깜빡인다: 예측 단계에서 아직 안 냈거나, 플레이 차례가 나.
  const myBidPending = s.phase === 'BIDDING' && !(mySeatView?.hasBid ?? false) && s.myBid === null;
  useTurnTitleAlert(
    !spectator &&
      mySeat >= 0 &&
      !roomFinished &&
      s.matchEnded === null &&
      !s.desertedSeats.includes(mySeat) &&
      (myBidPending || (s.phase === 'PLAYING' && myTurn)),
  );
  const completedTricks = s.seats.reduce((n, x) => n + x.tricksWon, 0);
  const pendingBids = s.seats.filter((x) => !x.hasBid).length;
  const allSeats = Array.from({ length: seatCount }, (_, i) => i);

  // D-120 — 직전 라운드 결과. 서버는 라운드 사이에 멈추지 않으므로 다음 라운드 예측 중에
  // 보여 준다. 닫은 라운드는 다시 띄우지 않는다(다음 라운드 결과는 새로 뜬다).
  const lastResult = lastRoundResult(s);
  const showResult = lastResult !== null && lastResult.roundNumber !== dismissedRound;
  const myLast = lastResult && mySeat >= 0 ? lastResult.scores[mySeat] : undefined;

  const placeBid = (bid: number) => sendAction({ '@action': 'PLACE_BID', bid });

  const playSelected = () => {
    if (s.selectedIndex === null) return;
    const card = s.hand[s.selectedIndex];
    if (!card) return;
    sendAction({
      '@action': 'PLAY_CARD',
      card,
      ...(card.special === 'TIGRESS' && s.tigressDeclaration
        ? { declaredAs: s.tigressDeclaration }
        : {}),
    });
  };

  // D-154 — 손패 더블클릭으로 바로 내기(티그리스는 손패가 거른다 — 정체를 골라야 한다). 따르기 규칙은 서버가 판정한다.
  const playIndex = (index: number) => {
    const card = s.hand[index];
    if (card) sendAction({ '@action': 'PLAY_CARD', card });
  };

  // D-110 — 진행 중 나가기는 되돌릴 수 없는 탈주다(유령 좌석 자동조종, D-104).
  // 관전자·매치 종료 후·방 종료 후(D-120)는 잃을 것이 없어 묻지 않는다.
  const exit = () => {
    if (!onExit) return;
    if (
      !spectator &&
      !s.matchEnded &&
      !roomFinished &&
      !window.confirm(
        '게임 중에 나가면 탈주로 처리되고, 내 자리는 남은 라운드 동안 자동으로 플레이됩니다. 나가시겠습니까?',
      )
    ) {
      return;
    }
    onExit();
  };

  return (
    <div
      className={`sk-table${skThemeClass}`}
      style={{ ['--sk-seat-min' as string]: seatMinWidth(seatCount) }}
    >
      <header className="sk-header gm-header">
        <div className="sk-header-badges gm-header-info">
          <GameHeaderTitle gameId="SKULL_KING" name="스컬킹" />
          <span className="gm-badge">
            라운드 {s.roundNumber} / 10
          </span>
          {spectator && <SpectatingBadge />}
        </div>
        <div className="sk-header-badges gm-header-actions">
          <button
            type="button"
            className="gm-badge"
            onClick={() => setChatOpen((v) => !v)}
          >
            채팅{chatUnread > 0 ? ` (${chatUnread})` : ''}
          </button>
          {/* D-186 — 방 정보·규칙·점수표·게임 종료·나가기는 ⋮ 메뉴로(머리 줄 한 줄 고정). */}
          <GameMenu
            triggerClassName="gm-badge"
            info={[
              `${seatCount}인`,
              `손패 ${s.handSize}장`,
              practice && '봇과 연습',
              turnSeconds > 0 && `턴 ${turnSeconds}초`,
              spectatorCount > 0 && `관전 ${spectatorCount}명`,
              connected ? '연결됨' : '연결 끊김',
            ]}
            onRules={rules.show}
            sound={{ muted, onToggle: toggleMute }}
            views={[{ key: 'history', label: '점수표', onSelect: () => setHistoryOpen(true) }]}
            voice={voice}
            onAbort={onAbort && !roomFinished ? onAbort : undefined}
            onExit={onExit ? exit : undefined}
          />
        </div>
      </header>

      <ReconnectBanner connected={connected} />
      <ErrorNotice message={s.errorMessage} seq={s.errorSeq} sticky={s.errorSticky} onClose={() => s.setError(null)} />

      {/* D-132 — 테이블. 내 자리는 아래(아래의 "나" 줄)이고, 관전자는 좌석 0 을 아래 칸에 일반 좌석으로 둔다. */}
      <div className="sk-felt" role="group" aria-label="좌석 배치">
        {sideRow('left')}
        {sideRow('top')}
        {sideRow('right')}

        <div className="sk-felt-center">
          {/* 스컬킹은 늘 시계 방향(+1)이다. 글리프는 읽지 않고 글자로 읽는다. */}
          <span className="sk-badge sk-felt-dir">
            <span className="sk-felt-dir-arrow" aria-hidden="true">
              ↻
            </span>{' '}
            시계 방향
          </span>
          {s.phase === 'PLAYING' && (
            <SkullTrickRow
              trick={s.trick}
              settled={s.settledTrick}
              currentTurnSeat={turnSeat}
              handSize={s.handSize}
              completedTricks={completedTricks}
              nameOf={nameOf}
              fromOf={sideOfSeat}
            />
          )}
        </div>

        {/* D-231 — 예측 공개: 양피지가 펼쳐지며 모든 예측이 한꺼번에 뒤집힌다. 꾸밈이라 읽지 않고(값은 좌석에 있다) 누르기도
            통과시킨다. 글자는 CSS attr() 로 그린다 — 좌석의 같은 이름·숫자와 DOM 에서 겹치지 않게. */}
        {cabinTheme && revealRound !== null && (
          <div key={revealRound} className="sk-fx-reveal" aria-hidden data-title="예측 공개">
            <div className="sk-fx-reveal-row">
              {s.seats.map((x) => (
                <span
                  key={x.seat}
                  className="sk-fx-reveal-seal"
                  style={{ ['--sk-accent' as string]: seatAccent(x.seat) }}
                  data-bid={x.bid ?? '?'}
                  data-name={nameOf(x.seat)}
                />
              ))}
            </div>
          </div>
        )}

        {bottomSeat !== null && <div className="sk-felt-bottom">{seatAt(bottomSeat, 'bottom', 0)}</div>}
      </div>

      {endShown && s.matchEnded && (
        <SkullMatchEndPanel
          match={s.matchEnded}
          mySeat={mySeat}
          nameOf={nameOf}
          onExit={onExit}
          onBackToRoom={onBackToRoom}
          completedRounds={s.completedRounds}
          seats={allSeats}
          desertedSeats={s.desertedSeats}
        />
      )}

      {/* D-120 — 방은 끝났는데 매치 결과가 없다: 호스트 강제 종료이거나, MATCH_ENDED 가
          도착하기 직전의 찰나다. */}
      {roomFinished && !s.matchEnded && !held && (
        <GameEndedNote className="sk-match-end sk-finished-note" onExit={onExit ? exit : undefined} />
      )}

      {!spectator && mySeat >= 0 && (
        <>
          <div
            className={`sk-me${myTurn ? ' sk-me-turn' : ''}${wonSeat === mySeat ? ' sk-seat-won' : ''}`}
            style={{ ['--sk-accent' as string]: seatAccent(mySeat) }}
          >
            {tiers[playerIds[mySeat]] && <TierBadge tier={tiers[playerIds[mySeat]]} size={18} />}
            <strong>{nameOf(mySeat)} (나)</strong>
            {chatLines[mySeat] && (
              <span key={chatLines[mySeat].id} className="sk-seat-chat" title={chatLines[mySeat].text}>
                {chatLines[mySeat].text}
              </span>
            )}
            <span className="sk-stat">
              <span className="sk-stat-key">예측</span>
              <span className="sk-stat-val">
                {revealed
                  ? (mySeatView?.bid ?? '—')
                  : (s.myBid ?? '미제출')}
              </span>
            </span>
            <span className="sk-stat">
              <span className="sk-stat-key">획득</span>
              <span className="sk-stat-val">{mySeatView?.tricksWon ?? 0}</span>
            </span>
            <span className="sk-stat">
              <span className="sk-stat-key">누적</span>
              <span className="sk-stat-val">{s.cumulativeScores[mySeat] ?? 0}</span>
            </span>
            {/* D-120 — 결과 패널이 화면 아래로 밀려도 내 직전 결과는 여기서 바로 보인다. */}
            {s.phase === 'BIDDING' && lastResult && myLast && (
              <span className="sk-stat" title={`라운드 ${lastResult.roundNumber} 결과`}>
                <span className="sk-stat-key">직전</span>
                <span
                  className={`sk-stat-val ${
                    myLast.bid === myLast.won ? 'sk-history-hit' : 'sk-history-miss'
                  }`}
                >
                  R{lastResult.roundNumber} {signed(myLast.total)}{' '}
                  {myLast.bid === myLast.won ? '✓' : '✗'}
                </span>
              </span>
            )}
            {myTurn && <span className="sk-badge">내 차례</span>}
            {nextSeat === mySeat && <span className="sk-badge sk-seat-next">다음</span>}
          </div>

          {s.phase === 'BIDDING' && !roomFinished && (
            <BidPanel
              handSize={s.handSize}
              myBid={s.myBid}
              pendingCount={pendingBids}
              onPlaceBid={placeBid}
            />
          )}

          {s.phase === 'PLAYING' && !roomFinished && (
            <SkullHandPanel
              hand={s.hand}
              selectedIndex={s.selectedIndex}
              tigressDeclaration={s.tigressDeclaration}
              leadSuit={leadSuit}
              myTurn={myTurn}
              onSelect={s.selectCard}
              onDeclare={s.setTigressDeclaration}
              onPlay={playSelected}
              onPlayCard={playIndex}
            />
          )}

          {s.phase === 'BIDDING' && s.hand.length > 0 && (
            <section className="my-hand sk-hand" aria-label="내 손패 (예측 중)">
              <div className="hand-cards overlap sk-hand-cards" style={{ ['--sk-hand-n' as string]: s.hand.length }}>
                {s.hand.map((card, i) => (
                  <SkullCardChip key={i} card={card} />
                ))}
              </div>
            </section>
          )}
        </>
      )}

      {/* D-120 — 입력·손패 **아래**. 입력 동선을 밀어내지 않고, 관전자에게는 좌석 바로 아래다. */}
      {showResult && lastResult && (
        <SkullRoundResultPanel
          round={lastResult}
          cumulativeScores={s.cumulativeScores}
          mySeat={mySeat}
          nameOf={nameOf}
          onOpenHistory={() => setHistoryOpen(true)}
          onDismiss={() => setDismissedRound(lastResult.roundNumber)}
        />
      )}

      <SkullRoundHistoryModal
        open={historyOpen}
        onOpenChange={setHistoryOpen}
        rounds={s.completedRounds}
        seats={allSeats}
        totals={s.cumulativeScores}
        mySeat={mySeat}
        nameOf={nameOf}
        desertedSeats={s.desertedSeats}
      />

      {chatOpen && (
        <RoomChat
          myUserId={myUserId}
          sendChat={sendChat}
          panelOpenRef={chatPanelOpenRef}
          onClose={() => setChatOpen(false)}
          roomId={roomId}
        />
      )}

      <TutorialDialog tutorial={SKULL_KING_TUTORIAL} open={rules.open} onClose={rules.close} />
    </div>
  );
}
