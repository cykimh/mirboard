import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RoomSettingsPanel } from './RoomSettingsPanel';
import type { GameSummary, Room } from '@/types/api';

/** D-161 — 대기실 게임 설정. 게임이 선언한 설정만 보이고(D-106), 방장만 바꾼다. */
const game = (id: string, options: GameSummary['supportedRoomOptions'], choices?: number[]): GameSummary => ({
  id,
  displayName: id,
  shortDescription: '',
  minPlayers: 2,
  maxPlayers: 4,
  status: 'AVAILABLE',
  supportedRoomOptions: options,
  turnSecondsChoices: choices,
});

const room = (extra: Partial<Room> = {}): Room =>
  ({
    roomId: 'r1',
    name: '방',
    gameType: 'TICHU',
    hostId: 1,
    status: 'WAITING',
    capacity: 4,
    playerCount: 2,
    playerIds: [1, 2],
    spectatorIds: [],
    teamPolicy: 'SEQUENTIAL',
    createdAt: 0,
    fillWithBots: false,
    botSeats: [],
    targetScore: 1000,
    turnSeconds: 0,
    stake: 0,
    readyUserIds: [],
    ...extra,
  }) as Room;

describe('RoomSettingsPanel (D-161)', () => {
  it('티츄는 턴 제한·목표 점수·판돈, 원카드! 버튼 크기는 없다', () => {
    render(<RoomSettingsPanel room={room()} game={game('TICHU', ['TARGET_SCORE', 'TEAMS', 'BETTING'])} canEdit onChange={() => {}} />);

    expect(screen.getByRole('group', { name: '턴 제한' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '목표 점수' })).toBeInTheDocument();
    expect(screen.getByRole('group', { name: '💰 판돈' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: '원카드! 버튼 크기' })).toBeNull();
  });

  it('원카드는 게임이 선언한 턴 선택지와 버튼 크기 — 지금 값이 골라져 있다', () => {
    render(
      <RoomSettingsPanel
        room={room({ gameType: 'ONE_CARD', turnSeconds: 10, raceButtonSize: 'LARGE' })}
        game={game('ONE_CARD', ['RACE_BUTTON_SIZE'], [0, 5, 10, 20, 30])}
        canEdit
        onChange={() => {}}
      />,
    );

    const turn = screen.getByRole('group', { name: '턴 제한' });
    expect(within(turn).getAllByRole('radio').map((r) => r.textContent)).toEqual(['끔', '5초', '10초', '20초', '30초']);
    expect(within(turn).getByRole('radio', { name: '10초' })).toHaveAttribute('aria-checked', 'true');
    expect(screen.getByRole('radio', { name: '크게' })).toHaveAttribute('aria-checked', 'true');
    // D-165 — 찾기 난이도는 게임이 선언해야 보인다(여기 원카드 픽스처는 크기만).
    expect(screen.queryByRole('group', { name: '원카드! 찾기 난이도' })).toBeNull();
    expect(screen.queryByRole('group', { name: '목표 점수' })).toBeNull();
  });

  it('고르면 바꾼 항목만 보낸다 — 지금 값을 다시 눌러도 보내지 않는다', () => {
    const onChange = vi.fn();
    render(<RoomSettingsPanel room={room()} game={game('TICHU', ['TARGET_SCORE', 'BETTING'])} canEdit onChange={onChange} />);

    fireEvent.click(screen.getByRole('radio', { name: '500' }));
    fireEvent.click(screen.getByRole('radio', { name: '100칩' }));
    fireEvent.click(screen.getByRole('radio', { name: '끔' }));

    expect(onChange.mock.calls).toEqual([[{ targetScore: 500 }], [{ stake: 100 }]]);
  });

  it('방장이 아니면 지금 값만 보이고 고를 수 없다', () => {
    render(
      <RoomSettingsPanel room={room({ stake: 50 })} game={game('TICHU', ['BETTING'])} canEdit={false} onChange={() => {}} />,
    );

    expect(screen.queryByRole('radio')).toBeNull();
    expect(screen.getByText('끔')).toBeInTheDocument();
    expect(screen.getByText('50칩')).toBeInTheDocument();
    expect(screen.getByText('게임 설정은 방장이 바꿔요.')).toBeInTheDocument();
  });

  it('D-165 — 찾기 난이도를 선언한 게임이면 보통·어려움·매우 어려움 중 고른다', () => {
    const onChange = vi.fn();
    render(
      <RoomSettingsPanel
        room={room({ gameType: 'ONE_CARD' })}
        game={game('ONE_CARD', ['RACE_BUTTON_SIZE', 'RACE_BUTTON_VISIBILITY'])}
        canEdit
        onChange={onChange}
      />,
    );

    const vis = screen.getByRole('group', { name: '원카드! 찾기 난이도' });
    expect(within(vis).getAllByRole('radio').map((r) => r.textContent)).toEqual(['보통', '어려움', '매우 어려움']);
    fireEvent.click(within(vis).getByRole('radio', { name: '매우 어려움' }));
    expect(onChange).toHaveBeenCalledWith({ raceButtonVisibility: 'VERY_HARD' });
  });

  describe('D-176 — 값을 가진 방 옵션(가짜 게임 정의)', () => {
    const modeGame = (declared: GameSummary['supportedRoomOptions']): GameSummary => ({
      ...game('TEAM_MODE_TEST', declared),
      roomOptionChoices: [
        { option: 'TEAM_MODE', values: ['SOLO', 'TEAMS_2V2'], defaultValue: 'SOLO' },
        { option: 'BOT_LEVEL', values: ['EASY', 'NORMAL', 'HARD'], defaultValue: 'NORMAL' },
      ],
    });

    it('카탈로그의 선택지만으로 줄을 그리고(문구는 오목 S4 가 채운 표), 고르면 options 로 보낸다', () => {
      const onChange = vi.fn();
      render(
        <RoomSettingsPanel
          room={room({ gameType: 'TEAM_MODE_TEST', options: { TEAM_MODE: 'TEAMS_2V2' }, botSeats: [1] })}
          game={modeGame(['TEAM_MODE', 'BOT_LEVEL'])}
          canEdit
          onChange={onChange}
        />,
      );

      const mode = screen.getByRole('group', { name: '모드' });
      expect(within(mode).getAllByRole('radio').map((r) => r.textContent)).toEqual(['개인전', '2:2 팀전']);
      expect(within(mode).getByRole('radio', { name: '2:2 팀전' })).toHaveAttribute('aria-checked', 'true');
      // 저장값이 없는 옵션은 기본값이 골라져 있다.
      const bot = screen.getByRole('group', { name: '봇 난이도' });
      expect(within(bot).getByRole('radio', { name: '보통' })).toHaveAttribute('aria-checked', 'true');

      fireEvent.click(within(mode).getByRole('radio', { name: '개인전' }));
      expect(onChange).toHaveBeenCalledWith({ options: { TEAM_MODE: 'SOLO' } });
    });

    it('D-215 — 판 길이는 짧게·보통·길게로 보이고, 고르면 options 로 보낸다', () => {
      const onChange = vi.fn();
      const lengthGame: GameSummary = {
        ...game('CLOUD_ROUTE', ['MATCH_LENGTH']),
        roomOptionChoices: [{ option: 'MATCH_LENGTH', values: ['SHORT', 'NORMAL', 'LONG'], defaultValue: 'NORMAL' }],
      };
      render(<RoomSettingsPanel room={room({ gameType: 'CLOUD_ROUTE' })} game={lengthGame} canEdit onChange={onChange} />);

      const length = screen.getByRole('group', { name: '판 길이' });
      expect(within(length).getAllByRole('radio').map((r) => r.textContent)).toEqual(['짧게', '보통', '길게']);
      expect(within(length).getByRole('radio', { name: '보통' })).toHaveAttribute('aria-checked', 'true');
      fireEvent.click(within(length).getByRole('radio', { name: '길게' }));
      expect(onChange).toHaveBeenCalledWith({ options: { MATCH_LENGTH: 'LONG' } });
    });

    it('D-202 — 진행 방식은 차례대로·모두 같이로 보이고, 고르면 options 로 보낸다', () => {
      const onChange = vi.fn();
      const yacht: GameSummary = {
        ...game('YACHT', ['TURN_MODE']),
        roomOptionChoices: [{ option: 'TURN_MODE', values: ['SEQUENTIAL', 'SIMULTANEOUS'], defaultValue: 'SEQUENTIAL' }],
      };
      render(<RoomSettingsPanel room={room({ gameType: 'YACHT' })} game={yacht} canEdit onChange={onChange} />);
      const mode = screen.getByRole('group', { name: '진행 방식' });
      expect(within(mode).getAllByRole('radio').map((r) => r.textContent)).toEqual(['차례대로', '모두 같이']);
      fireEvent.click(within(mode).getByRole('radio', { name: '모두 같이' }));
      expect(onChange).toHaveBeenCalledWith({ options: { TURN_MODE: 'SIMULTANEOUS' } });
    });

    it('선언하지 않은 옵션은 선택지가 실려 와도 그리지 않는다', () => {
      render(
        <RoomSettingsPanel
          room={room({ gameType: 'TEAM_MODE_TEST', botSeats: [1] })}
          game={modeGame(['TEAM_MODE'])}
          canEdit
          onChange={() => {}}
        />,
      );

      expect(screen.getByRole('group', { name: '모드' })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: '봇 난이도' })).toBeNull();
    });

    it('봇 난이도는 봇이 앉은 방에서만 보인다', () => {
      render(
        <RoomSettingsPanel
          room={room({ gameType: 'TEAM_MODE_TEST' })}
          game={modeGame(['TEAM_MODE', 'BOT_LEVEL'])}
          canEdit
          onChange={() => {}}
        />,
      );

      expect(screen.getByRole('group', { name: '모드' })).toBeInTheDocument();
      expect(screen.queryByRole('group', { name: '봇 난이도' })).toBeNull();
    });

    it('방장이 아니면 지금 값만 보인다', () => {
      render(
        <RoomSettingsPanel
          room={room({
            gameType: 'TEAM_MODE_TEST',
            options: { TEAM_MODE: 'TEAMS_2V2', BOT_LEVEL: 'HARD' },
            botSeats: [1],
          })}
          game={modeGame(['TEAM_MODE', 'BOT_LEVEL'])}
          canEdit={false}
          onChange={() => {}}
        />,
      );

      expect(screen.getByText('2:2 팀전')).toBeInTheDocument();
      expect(screen.getByText('어려움')).toBeInTheDocument();
    });
  });

  it('D-286 — 게임이 정한 시간 줄 이름과 0 의 이름(별자리 수판 "퍼즐 제한"·"자동", 2분 이상은 분 단위)', () => {
    const onChange = vi.fn();
    const sq: GameSummary = {
      ...game('STAR_SQUARE', ['BOT_LEVEL', 'MATCH_LENGTH', 'DIFFICULTY'], [0, 180, 300, 480, 600, 900, 1200]),
      turnLimitLabel: '퍼즐 제한',
      turnLimitZeroLabel: '자동',
      roomOptionChoices: [{ option: 'DIFFICULTY', values: ['EASY', 'NORMAL', 'HARD'], defaultValue: 'NORMAL' }],
    };
    render(<RoomSettingsPanel room={room({ gameType: 'STAR_SQUARE', turnSeconds: 0 })} game={sq} canEdit onChange={onChange} />);
    const limit = screen.getByRole('group', { name: '퍼즐 제한' });
    expect(within(limit).getAllByRole('radio').map((r) => r.textContent)).toEqual([
      '자동', '3분', '5분', '8분', '10분', '15분', '20분',
    ]);
    expect(within(limit).getByRole('radio', { name: '자동' })).toHaveAttribute('aria-checked', 'true');
    const difficulty = screen.getByRole('group', { name: '난이도' });
    fireEvent.click(within(difficulty).getByRole('radio', { name: '어려움' }));
    expect(onChange).toHaveBeenCalledWith({ options: { DIFFICULTY: 'HARD' } });
    // 라벨을 싣지 않은 게임은 예전 그대로
    expect(screen.queryByRole('group', { name: '턴 제한' })).toBeNull();
  });
});

/**
 * D-362 — 대기실 B2(2단계): 좌석 순서도 같은 설정 카드의 첫 줄이다(방장은 선택 상자, 손님은 값 요약의 첫 칸). 고르기 칩은 이어 붙인
 * 칸(`ui-seg`)이다.
 */
describe('RoomSettingsPanel — 좌석 순서 줄·이어 붙인 칸 (D-362)', () => {
  const seatPolicy = { label: '좌석 순서', value: 'RANDOM' as const, onChange: vi.fn() };

  it('방장은 맨 위 줄에 좌석 순서 선택 상자(지금 값)', () => {
    render(<RoomSettingsPanel room={room()} game={game('ONE_CARD', [])} canEdit onChange={() => {}} seatPolicy={seatPolicy} />);

    const section = screen.getByRole('region', { name: '게임 설정' });
    const select = within(section).getByRole('combobox', { name: '좌석 순서' });
    expect(select).toHaveTextContent('랜덤 셔플');
    expect(section.firstElementChild).toContainElement(select);
  });

  it('손님은 값 요약의 첫 칸이 좌석 순서', () => {
    render(
      <RoomSettingsPanel room={room()} game={game('ONE_CARD', [])} canEdit={false} onChange={() => {}} seatPolicy={seatPolicy} />,
    );

    const terms = screen.getAllByRole('term').map((t) => t.textContent);
    expect(terms[0]).toBe('좌석 순서');
    expect(screen.getByText('랜덤 셔플')).toBeInTheDocument();
    expect(screen.queryByRole('combobox')).toBeNull();
  });

  it('좌석 정책을 주지 않으면(카탈로그 조회 전) 그 줄이 없다', () => {
    render(<RoomSettingsPanel room={room()} game={game('ONE_CARD', [])} canEdit onChange={() => {}} />);
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByText('좌석 순서')).toBeNull();
  });

  it('고르기 칩 묶음은 이어 붙인 칸(ui-seg)', () => {
    render(<RoomSettingsPanel room={room()} game={game('ONE_CARD', [])} canEdit onChange={() => {}} />);
    expect(screen.getByRole('group', { name: '턴 제한' })).toHaveClass('ui-seg');
  });
});
