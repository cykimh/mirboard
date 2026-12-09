import { queryMenuItem, getMenuItem, clickMenuItem, menuInfoText } from '@/test/gameMenu';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Card, PrivateHand, Suit, TableView } from '@/types/tichu';

/**
 * D-87 특성화 테스트 — GameTable 분해 **전에** 현재 동작을 고정하는 안전망.
 *
 * 목적은 "무엇이 옳은가"가 아니라 "지금 무엇을 하는가"를 못 박는 것이다. 분해 중
 * 이 파일이 빨개지면 리팩토링이 동작을 바꿨다는 뜻이므로, 테스트를 고치지 말고
 * 추출을 되돌린다. (기대값 자체를 바꿔야 한다면 그건 별도 결정 사항이다.)
 *
 * STOMP 만 모킹한다 — 나머지(store/SortableHand/CardChip/좌석)는 실물로 렌더해야
 * 조립 결과를 검증할 수 있기 때문.
 */
const { sendAction, sendChat, sendReaction, sendVoice, voice } = vi.hoisted(() => ({
  sendVoice: vi.fn(),
  voice: { handler: null as ((m: unknown) => void) | null },
  sendAction: vi.fn(),
  sendChat: vi.fn(),
  sendReaction: vi.fn(),
}));

// D-159 — 음성 대화는 스위치로 꺼 두었다. 여기선 켜진 흐름(D-155·D-156)을 계속 본다 — 꺼진 모양은 VoiceControls.test.
vi.mock('@/features/voice/voiceSwitch', () => ({ VOICE_ENABLED: true }));
vi.mock('@/ws/useStompRoom', () => ({
  useStompRoom: () => ({
    connected: true,
    sendAction,
    sendChat,
    sendReaction,
    sendVoice,
    subscribeVoice: (h: (m: unknown) => void) => {
      voice.handler = h;
      return () => {
        voice.handler = null;
      };
    },
    chatPanelOpenRef: { current: false },
  }),
}));

import { GameTable } from './GameTable';
import { useTichuStore, type TichuRoomState } from './tichuStore';

const PLAYER_IDS = [10, 20, 30, 40];
const MY_USER_ID = 10; // mySeat = 0 (팀 A, 남쪽 좌석)

const card = (suit: Suit, rank: number): Card => ({ suit, rank, special: null });

function tableView(over: Partial<TableView> = {}): TableView {
  return {
    phase: 'PLAYING',
    dealingCardCount: 14,
    readySeats: [],
    passingSubmittedSeats: [],
    currentTurnSeat: 0,
    handCounts: { 0: 14, 1: 14, 2: 14, 3: 14 },
    currentTop: null,
    currentTopSeat: -1,
    declarations: { 0: 'NONE', 1: 'NONE', 2: 'NONE', 3: 'NONE' },
    roundScores: {},
    matchScores: { A: 0, B: 0 },
    roundNumber: 1,
    finishingOrder: [],
    activeWishRank: null,
    ...over,
  };
}

function privateHand(cards: Card[]): PrivateHand {
  return { seat: 0, cards };
}

function seed(state: Partial<TichuRoomState>) {
  useTichuStore.getState().reset('room-1');
  useTichuStore.setState(state as Partial<TichuRoomState>);
}

function renderTable(props: Partial<Parameters<typeof GameTable>[0]> = {}) {
  return render(
    <GameTable
      roomId="room-1"
      playerIds={PLAYER_IDS}
      myUserId={MY_USER_ID}
      {...props}
    />,
  );
}

beforeEach(() => {
  sendAction.mockClear();
  sendChat.mockClear();
  sendReaction.mockClear();
  useTichuStore.getState().reset('room-1');
});

describe('GameTable — 로딩', () => {
  it('tableView 가 없으면 로딩 문구만 렌더한다', () => {
    const { container } = renderTable();
    expect(screen.getByText('로드 중...')).toBeInTheDocument();
    expect(container.querySelector('.game-table')).toBeNull();
  });
});

describe('GameTable — 관전자 모드', () => {
  it('관전자에게는 손패(.my-hand)와 좌석 액션 버튼을 렌더하지 않는다', () => {
    seed({
      tableView: tableView(),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9)]),
    });

    const { container } = renderTable({ spectator: true, myUserId: 99 });

    expect(container.querySelector('.my-hand')).toBeNull();
    expect(container.querySelector('.tc-play-actions')).toBeNull();
    // 공개 정보(경기장/좌석)는 관전자에게도 보인다.
    expect(container.querySelector('.table-arena')).not.toBeNull();
    expect(container.querySelectorAll('.seat')).toHaveLength(4);
  });

  it('참가자에게는 손패와 좌석 액션 버튼을 렌더한다 (관전자와 대비)', () => {
    seed({
      tableView: tableView(),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9)]),
    });

    const { container } = renderTable();

    expect(container.querySelector('.my-hand')).not.toBeNull();
    expect(container.querySelector('.tc-play-actions')).not.toBeNull();
  });
});

describe('GameTable — 딜링 단계', () => {
  it('8장 시점에 그랜드 티츄/준비 버튼을 렌더하고, 준비 클릭 시 READY 를 보낸다', () => {
    seed({
      tableView: tableView({ phase: 'DEALING', dealingCardCount: 8 }),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9)]),
    });

    renderTable();

    expect(
      screen.getByRole('button', { name: 'Grand Tichu 선언 (+200/-200)' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: '선언 안 함 — 다음으로' }));

    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith({ '@action': 'READY' });
  });

  it('이미 준비한 좌석에는 버튼 대신 대기 문구를 렌더한다', () => {
    seed({
      tableView: tableView({ phase: 'DEALING', dealingCardCount: 8, readySeats: [0] }),
      privateHand: privateHand([card('JADE', 5)]),
    });

    renderTable();

    expect(screen.getByText('다른 좌석을 대기 중...')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: '선언 안 함 — 다음으로' })).toBeNull();
  });
});

describe('GameTable — 카드 선택', () => {
  it('플레이 단계에서 카드를 클릭하면 선택이 토글된다', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING' }),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9)]),
    });

    renderTable();

    const jade5 = screen.getByRole('button', { name: 'JADE 5' });
    expect(jade5).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(jade5);
    expect(screen.getByRole('button', { name: 'JADE 5' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(useTichuStore.getState().selectedCardKeys.has('N-JADE-5')).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'JADE 5' }));
    expect(screen.getByRole('button', { name: 'JADE 5' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    expect(useTichuStore.getState().selectedCardKeys.size).toBe(0);
  });

  it('선택된 카드가 있으면 조합명 힌트를 표시한다', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING' }),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 5)]),
    });

    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'JADE 5' }));
    fireEvent.click(screen.getByRole('button', { name: 'SWORD 5' }));

    expect(screen.getByText(/선택:/)).toHaveTextContent('페어');
  });
});

const MAHJONG: Card = { suit: null, rank: 1, special: 'MAHJONG' };

describe('GameTable — 마작 소원 동봉 (D-109)', () => {
  it('마작이 포함된 선택을 내면 전송 전에 소원 모달을 띄운다', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 0 }),
      privateHand: privateHand([MAHJONG, card('JADE', 5)]),
    });

    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'MAHJONG 1' }));
    fireEvent.click(screen.getByRole('button', { name: '내기 (1장)' }));

    // 아직 아무것도 나가지 않았다.
    expect(sendAction).not.toHaveBeenCalled();
    expect(screen.getByText('마작을 냅니다 — 소원을 지정할까요?')).toBeInTheDocument();
  });

  it('소원 지정하고 내기 → wishRank 를 동봉한 PLAY_CARD 한 번', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 0 }),
      privateHand: privateHand([MAHJONG, card('JADE', 5)]),
    });

    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'MAHJONG 1' }));
    fireEvent.click(screen.getByRole('button', { name: '내기 (1장)' }));
    fireEvent.click(screen.getByRole('button', { name: '7' }));
    fireEvent.click(screen.getByRole('button', { name: '소원 지정하고 내기' }));

    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith({
      '@action': 'PLAY_CARD',
      cards: [MAHJONG],
      wishRank: 7,
    });
  });

  it('소원 없이 내기 → wishRank 없는 PLAY_CARD 한 번', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 0 }),
      privateHand: privateHand([MAHJONG, card('JADE', 5)]),
    });

    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'MAHJONG 1' }));
    fireEvent.click(screen.getByRole('button', { name: '내기 (1장)' }));
    fireEvent.click(screen.getByRole('button', { name: '소원 없이 내기' }));

    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith({
      '@action': 'PLAY_CARD',
      cards: [MAHJONG],
    });
  });

  it('esc 로 모달을 닫으면 아무것도 보내지 않고 선택을 유지한다', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 0 }),
      privateHand: privateHand([MAHJONG, card('JADE', 5)]),
    });

    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'MAHJONG 1' }));
    fireEvent.click(screen.getByRole('button', { name: '내기 (1장)' }));
    // Radix Dialog 는 ownerDocument 에서 Escape 를 듣는다.
    fireEvent.keyDown(document, { key: 'Escape', code: 'Escape' });

    expect(sendAction).not.toHaveBeenCalled();
    expect(useTichuStore.getState().selectedCardKeys.size).toBe(1);
  });

  it('마작이 없는 선택은 모달 없이 즉시 PLAY_CARD 를 보낸다', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 0 }),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9)]),
    });

    renderTable();

    fireEvent.click(screen.getByRole('button', { name: 'JADE 5' }));
    fireEvent.click(screen.getByRole('button', { name: '내기 (1장)' }));

    expect(sendAction).toHaveBeenCalledTimes(1);
    expect(sendAction).toHaveBeenCalledWith({
      '@action': 'PLAY_CARD',
      cards: [card('JADE', 5)],
    });
  });
});

describe('GameTable — 매치 종료', () => {
  it('매치 종료 시 .match-ended 패널에 승패·최종점수·라운드표를 렌더한다', () => {
    seed({
      tableView: tableView({ phase: 'ROUND_END' }),
      privateHand: privateHand([]),
      matchEnded: {
        winningTeam: 'A',
        finalScores: { A: 1010, B: 640 },
        roundsPlayed: 7,
        mvpUserId: null,
        mvpStat: null,
      },
      roundHistory: [
        { teamAScore: 60, teamBScore: 40, firstFinisherSeat: 0, doubleVictory: false },
        { teamAScore: 200, teamBScore: 0, firstFinisherSeat: 2, doubleVictory: true },
      ],
    });

    const { container } = renderTable();

    const panel = container.querySelector('.match-ended');
    expect(panel).not.toBeNull();
    // mySeat=0 → 팀 A → 승리 문구.
    expect(panel).toHaveTextContent('이겼어요!');
    expect(panel).toHaveTextContent('1010');
    expect(panel).toHaveTextContent('640');
    // 라운드 히스토리 표: 헤더 + 2라운드 + 합계.
    expect(container.querySelectorAll('.score-history tbody tr')).toHaveLength(3);
    expect(panel).toHaveTextContent('더블 승');
  });

  // D-153 — '한 판 더'는 없다. 방이 대기실로 돌아오면 [대기실로](누구나), 아니면 지금처럼 나가기만.
  it('대기실로 돌아온 방이면 누구에게나 [대기실로]가 있고 누르면 부른다 — "한 판 더"는 없다', () => {
    seed({
      tableView: tableView({ phase: 'ROUND_END' }),
      privateHand: privateHand([]),
      matchEnded: {
        winningTeam: 'B',
        finalScores: { A: 300, B: 1000 },
        roundsPlayed: 5,
        mvpUserId: null,
        mvpStat: null,
      },
    });
    const onBackToRoom = vi.fn();

    const { rerender } = renderTable({ isHost: true });
    expect(screen.queryByRole('button', { name: /한 판 더/ })).toBeNull();
    expect(screen.queryByRole('button', { name: '대기실로' })).toBeNull();

    rerender(
      <GameTable roomId="room-1" playerIds={PLAYER_IDS} myUserId={MY_USER_ID} onBackToRoom={onBackToRoom} />,
    );
    fireEvent.click(screen.getByRole('button', { name: '대기실로' }));
    expect(onBackToRoom).toHaveBeenCalled();
    expect(screen.getByText('대기실에서 방장이 시작하면 다음 판이에요.')).toBeInTheDocument();
  });
});

/**
 * D-240 — 방이 끝났는데(봇 판 FINISHED·탈주·강제 종료) RoomPage 가 게임판을 유지하는 중. 결과 화면을 보이고, 손패·액션·모달·[내보내기]·
 * [게임 종료]는 감춘다. 결과 카드의 나가기 문구는 다른 게임과 같다 — 늘 "나가기"(D-375 공용 MatchEndCard).
 */
describe('GameTable — 끝난 방 (D-240)', () => {
  const ended = {
    winningTeam: 'A' as const,
    finalScores: { A: 1000, B: 450 },
    roundsPlayed: 6,
    mvpUserId: null,
    mvpStat: null,
  };

  it('봇 판이 끝나면(FINISHED) 결과를 보이고 [나가기]만(D-375 공용 결과 카드)', () => {
    seed({ tableView: tableView({ phase: 'ROUND_END' }), privateHand: privateHand([]), matchEnded: ended });
    const onExit = vi.fn();

    const { container } = renderTable({ roomFinished: true, onExit });

    expect(container.querySelector('.match-ended')).toHaveTextContent('이겼어요!');
    expect(screen.queryByRole('button', { name: '대기실로' })).toBeNull();
    expect(screen.queryByRole('button', { name: '테이블 떠나기' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalled();
  });

  it('대기실로 돌아온 방이면 [대기실로] 옆은 "나가기"', () => {
    seed({ tableView: tableView({ phase: 'ROUND_END' }), privateHand: privateHand([]), matchEnded: ended });
    const onExit = vi.fn();

    renderTable({ roomFinished: true, onExit, onBackToRoom: vi.fn() });

    expect(screen.getByRole('button', { name: '대기실로' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: '메인으로' })).toBeNull();
  });

  it('결과가 없으면(강제 종료) "게임이 종료되었습니다." + [나가기], 손패·내기 버튼·[게임 종료]·[내보내기]는 없다', () => {
    seed({
      tableView: tableView(),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9)]),
      disconnectedSeats: new Set([1]),
    });
    const onExit = vi.fn();
    const onAbort = vi.fn();
    const onKick = vi.fn();

    const { container } = renderTable({ roomFinished: true, onExit, onAbort, onKick });

    expect(screen.getByText('게임이 종료되었습니다.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: '나가기' }));
    expect(onExit).toHaveBeenCalled();
    expect(container.querySelector('.my-hand')).toBeNull();
    expect(container.querySelector('.tc-play-actions')).toBeNull();
    expect(queryMenuItem('게임 종료')).toBeNull();
    expect(screen.queryByRole('button', { name: /내보내기/ })).toBeNull();
  });

  it('진행 중(roomFinished 아님)에는 종료 안내가 없다 — 대비', () => {
    seed({ tableView: tableView(), privateHand: privateHand([card('JADE', 5)]), disconnectedSeats: new Set([1]) });

    const { container } = renderTable({ onExit: vi.fn(), onAbort: vi.fn(), onKick: vi.fn() });

    expect(screen.queryByText('게임이 종료되었습니다.')).toBeNull();
    expect(container.querySelector('.my-hand')).not.toBeNull();
    expect(getMenuItem('게임 종료')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: '내보내기' })).toBeInTheDocument();
  });
});

describe('GameTable — 헤더', () => {
  it('연습/턴제한/관전자 배지를 조건부로 렌더한다', () => {
    seed({ tableView: tableView(), privateHand: privateHand([]) });

    renderTable({
      fillWithBots: true,
      botSeats: [1, 2, 3],
      turnSeconds: 30,
      spectatorCount: 2,
    });

    // D-136 — 봇 방은 "봇과 연습"이다. D-186 — 방 정보는 머리 줄이 아니라 ⋮ 메뉴 맨 위 글 줄에.
    const info = menuInfoText();
    expect(info).toContain('봇과 연습 (봇 3명)');
    expect(info).toContain('턴 제한 30초');
    expect(info).toContain('관전 2명');
  });

  it('배지 조건이 꺼지면 렌더하지 않는다', () => {
    seed({ tableView: tableView(), privateHand: privateHand([]) });

    renderTable();

    const info = menuInfoText();
    expect(info).not.toMatch(/봇과 연습|턴 제한|관전/);
  });
});

/** 좌석 배지 글자 → 그 좌석의 위치 클래스(seat-s/e/n/w). CSS 는 `.seat-e` 가 왼쪽, `.seat-w` 가 오른쪽이다. */
function seatPositions(container: HTMLElement): Record<string, string> {
  const out: Record<string, string> = {};
  container.querySelectorAll('.seat').forEach((el) => {
    const label = el.querySelector('.seat-team')?.textContent?.trim() ?? '';
    const pos = [...el.classList].find((c) => /^seat-[snew]$/.test(c)) ?? '';
    out[label] = pos;
  });
  return out;
}

describe('GameTable — 좌석 방향 (D-132 시계 방향)', () => {
  it('내 다음 차례(+1)가 왼쪽(seat-e), 파트너가 위, 직전 차례(+3)가 오른쪽(seat-w)', () => {
    seed({ tableView: tableView(), privateHand: privateHand([]) });

    const { container } = renderTable();

    expect(seatPositions(container)).toEqual({
      나: 'seat-s',
      '#20': 'seat-e',
      '#30': 'seat-n',
      '#40': 'seat-w',
    });
  });

  it('내 좌석이 2 여도 다음 좌석(3)이 왼쪽이다', () => {
    seed({ tableView: tableView(), privateHand: { seat: 2, cards: [] } });

    const { container } = renderTable({ myUserId: 30 });

    expect(seatPositions(container)).toEqual({
      나: 'seat-s',
      '#40': 'seat-e',
      '#10': 'seat-n',
      '#20': 'seat-w',
    });
  });

  it('관전자는 기존 식 그대로 좌석 3 을 아래에 두고, 그 다음 좌석 0 이 왼쪽이다', () => {
    seed({ tableView: tableView(), privateHand: null });

    const { container } = renderTable({ spectator: true, myUserId: 99 });

    const pos = seatPositions(container);
    expect(pos['#10']).toBe('seat-e');
    expect(pos['#20']).toBe('seat-n');
    expect(pos['#30']).toBe('seat-w');
    expect(container.querySelectorAll('.seat.seat-s')).toHaveLength(1);
  });
});

/** D-387 — 패 넘기기 칸은 좌석 자리와 같은 순서·방향·받는 사람 이름, 이번 트릭 이력은 좌석 앞 표와 가운데 줄로. */
describe('GameTable — 패 넘기기 칸·트릭 이력 (D-387)', () => {
  const USERNAMES = { 10: '나야', 20: '민수', 30: '영희', 40: '철수' };

  it('칸 순서가 화면 좌석 순서(왼쪽·파트너·오른쪽)이고 받는 사람 이름이 붙는다', () => {
    seed({
      tableView: tableView({ phase: 'PASSING' }),
      privateHand: privateHand([card('JADE', 5), card('SWORD', 9), card('STAR', 3)]),
    });

    const { container } = renderTable({ usernames: USERNAMES });

    const heads = [...container.querySelectorAll('.pass-slot .tc-pass-head')].map((h) => h.textContent);
    expect(heads).toEqual(['←왼쪽민수', '↑파트너영희', '→오른쪽철수']);
    // 왼쪽 칸의 사람(+1)은 실제로 화면 왼쪽 좌석(seat-e)에 앉아 있다.
    expect(seatPositions(container)['민수']).toBe('seat-e');
    expect(container.querySelector('.pass-slot.tc-pass-partner .tc-pass-head')?.className).toContain('tc-us');
  });

  it('패스·티츄 선언·내기는 손패 아래 막대 한 곳에 있고 경기장 안에는 버튼이 없다', () => {
    seed({
      tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 0 }),
      privateHand: privateHand(Array.from({ length: 14 }, (_, i) => card('JADE', (i % 13) + 2))),
    });

    const { container } = renderTable({ usernames: USERNAMES });

    const bar = container.querySelector('.action-bar.tc-bar-play');
    expect([...(bar?.querySelectorAll('.tc-play-actions button') ?? [])].map((b) => b.textContent)).toEqual([
      '패스',
      '티츄 선언',
      '내기',
    ]);
    expect(bar?.className).toContain('tc-bar-myturn');
    expect(bar?.querySelector('.combo-hint')?.textContent).toBe('내 차례 — 낼 카드를 고르세요');
    expect(container.querySelector('.table-arena button:not(.scoreboard)')).toBeNull();
  });

  it('걸려 있는 소원은 가운데 쟁반 안에 뜬다(선을 기다릴 때도)', () => {
    seed({ tableView: tableView({ phase: 'PLAYING', activeWishRank: 14 }), privateHand: privateHand([]) });

    const { container } = renderTable({ usernames: USERNAMES });

    const wish = container.querySelector('.table-center-trick .tc-wish-tile');
    expect(wish?.getAttribute('aria-label')).toBe('소원 A');
    expect(container.querySelectorAll('.tc-wish-tile')).toHaveLength(1);
  });

  it('낸 뒤에도 무엇을 누구에게 줬는지 남는다', () => {
    const hand = [card('JADE', 5), card('SWORD', 9), card('STAR', 3)];
    seed({
      tableView: tableView({ phase: 'PASSING', passingSubmittedSeats: [0] }),
      privateHand: privateHand(hand),
      passSelection: { left: 'N-JADE-5', partner: 'N-SWORD-9', right: 'N-STAR-3' },
    });

    const { container } = renderTable({ usernames: USERNAMES });

    const sent = container.querySelector('.tc-pass-sent');
    expect(sent?.querySelectorAll('.pass-slot.filled .card-chip')).toHaveLength(3);
    expect(sent?.querySelector('.tc-pass-left .tc-pass-who')?.textContent).toBe('민수');
  });

  it('이번 트릭에서 낸 조합·패스가 좌석 앞과 가운데 줄에, 직전 트릭이 한 줄로 보인다', () => {
    const single = (rank: number) => ({ type: 'SINGLE' as const, cards: [card('JADE', rank)], rank, length: 1 });
    seed({ tableView: tableView({ phase: 'PLAYING', currentTurnSeat: 1 }), privateHand: privateHand([]) });
    const apply = (type: string, payload: unknown) => act(() => void useTichuStore.getState().applyEvent({ type, payload }));
    const { container } = renderTable({ usernames: USERNAMES });

    apply('PLAYED', { seat: 1, hand: single(4) });
    apply('PLAYED', { seat: 2, hand: single(9) });
    apply('PASSED', { seat: 3 });

    expect(container.querySelector('.seat-e .tc-seat-play-beaten')?.textContent).toBe('4');
    expect(container.querySelector('.seat-n .tc-seat-play-top')?.textContent).toBe('9');
    expect(container.querySelector('.seat-w .tc-seat-play-pass')?.textContent).toBe('패스');
    expect(container.querySelector('.table-center-trick .tc-trail-item')?.textContent).toBe('민수4');

    apply('TRICK_TAKEN', { takerSeat: 2, trickPoints: 10 });
    expect(container.querySelector('.tc-seat-play')).toBeNull();
    expect(container.querySelector('.tc-last-trick')?.textContent).toContain('영희');
    expect(container.querySelector('.tc-last-trick')?.textContent).toContain('+10점');
  });
});

/** D-135 — 방장 강제 종료는 게임판 머리 줄에. RoomPage 가 방장이고 나머지가 모두 봇일 때만 onAbort 를 넘긴다. */
describe('GameTable — 강제 종료 (D-135)', () => {
  it('onAbort 가 있으면 머리 줄에 "게임 종료" — 누르면 부른다', () => {
    seed({ tableView: tableView(), privateHand: privateHand([card('JADE', 5)]) });
    const onAbort = vi.fn();
    renderTable({ onAbort });

    clickMenuItem('게임 종료');
    expect(onAbort).toHaveBeenCalledTimes(1);
  });

  it('onAbort 가 없으면(방장 아님·사람 판) 버튼이 없다', () => {
    seed({ tableView: tableView(), privateHand: privateHand([card('JADE', 5)]) });
    renderTable();

    expect(queryMenuItem('게임 종료')).toBeNull();
  });
});


/** D-156 — 티츄에도 음성 대화(🎧 참여·🎙 마이크). 참여한 사람의 좌석 이름 옆에 🎧. */
describe('GameTable — 음성 대화 (D-156)', () => {
  beforeEach(() => {
    sendVoice.mockReset();
    vi.stubGlobal('RTCPeerConnection', class {
      addTransceiver() {
        return { direction: 'sendrecv', sender: { replaceTrack: async () => {} } };
      }
      getTransceivers() {
        return [];
      }
      async createOffer() {
        return { type: 'offer', sdp: '' };
      }
      async setLocalDescription() {}
      close() {}
    });
  });

  afterEach(() => vi.unstubAllGlobals());

  it('🎧 로 참여하면 방에 알리고, 참여한 사람 좌석에 🎧', async () => {
    seed({ tableView: tableView(), privateHand: privateHand([card('JADE', 5)]) });
    const { container } = renderTable();

    expect(getMenuItem('마이크')).toBeDisabled();
    clickMenuItem('음성 대화');
    expect(sendVoice).toHaveBeenCalledWith({ type: 'JOIN' });

    await act(async () => {
      voice.handler!({ type: 'JOIN', from: 30, data: null });
      await Promise.resolve();
    });
    expect(container.querySelectorAll('.seat-voice')).toHaveLength(1);
    expect(container.querySelector('.seat-voice')).toHaveTextContent('🎧');
  });
});
