import { Minus, Plus } from 'lucide-react';
import type {
  GameSummary,
  RaceButtonSize,
  RaceButtonVisibility,
  Room,
  RoomOption,
  RoomSettingsUpdate,
  TeamPolicy,
} from '@/types/api';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group';

/** D-154 — 게임이 턴 제한 선택지를 싣지 않았을 때(구 서버·픽스처). 방 만들기 모달과 같다. */
const DEFAULT_TURN_CHOICES = [0, 30, 60, 90];
/** 목표 점수 선택지(티츄) — 예전 방 만들기 모달과 같다. */
const TARGET_SCORE_CHOICES = [300, 500, 700, 1000];
/** 판돈 선택지 — 서버 허용 집합 `RoomService.ALLOWED_STAKES`. 0 = 내기 없음. */
const STAKE_CHOICES = [0, 10, 50, 100, 500];
const RACE_SIZE_LABEL: Record<RaceButtonSize, string> = { SMALL: '작게', MEDIUM: '보통', LARGE: '크게' };
const RACE_VISIBILITY_LABEL: Record<RaceButtonVisibility, string> = {
  NORMAL: '보통',
  HARD: '어려움',
  VERY_HARD: '매우 어려움',
};

/**
 * D-176 — 값을 가진 방 옵션의 화면 문구(줄 이름·값 이름). 그 옵션을 처음 쓰는 게임 단계에서 채운다(오목은 S4). 비어 있으면 서버
 * 이름이 그대로 보인다 — 새 옵션이 화면에서 빠지지 않게 하려는 기본 경로다.
 */
const ROOM_OPTION_TEXT: Partial<Record<RoomOption, { label: string; values?: Record<string, string> }>> = {
  // D-225 — 개인전은 오목 1:1·씨앗포 2~4인 개인전을 함께 부르는 이름.
  TEAM_MODE: { label: '모드', values: { SOLO: '개인전', TEAMS_2V2: '2:2 팀전' } },
  OMOK_RULE: {
    label: '룰',
    values: { RENJU: '렌주(흑 33·44·장목 금지)', DOUBLE_THREE_ONLY: '삼삼만 금지', FREESTYLE: '자유 오목(흑이 유리해요)' },
  },
  BOT_LEVEL: { label: '봇 난이도', values: { EASY: '쉬움', NORMAL: '보통', HARD: '어려움' } },
  // D-215 — 판 길이(구름항로: 라운드 상한). 값이 뜻하는 수는 게임마다 달라 이름만 둔다.
  MATCH_LENGTH: { label: '판 길이', values: { SHORT: '짧게', NORMAL: '보통', LONG: '길게' } },
  // D-202 — 진행 방식(요트: 모두 같이 = 라운드마다 맞춰 같이 굴림).
  TURN_MODE: { label: '진행 방식', values: { SEQUENTIAL: '차례대로', SIMULTANEOUS: '모두 같이' } },
  // D-283 — 퍼즐 난이도(별자리 수판: 쉬움 3×3·4×4 / 보통 4×4 / 어려움 5×5).
  DIFFICULTY: { label: '난이도', values: { EASY: '쉬움', NORMAL: '보통', HARD: '어려움' } },
};

/** 봇 난이도는 봇이 앉은 방에서만 뜻이 있다 — 봇이 없으면 줄을 숨긴다(값은 그대로라 나중에 봇을 채워도 그 값을 쓴다). */
const NEEDS_BOTS: ReadonlySet<RoomOption> = new Set<RoomOption>(['BOT_LEVEL']);

interface Props {
  room: Room;
  /** 이 방 게임의 카탈로그 정보. 모르면(요청 중·실패) 턴 제한만 기본 선택지로 그린다. */
  game: GameSummary | null;
  /** 방장만 바꾼다. 다른 사람은 지금 값만 본다. */
  canEdit: boolean;
  onChange: (settings: RoomSettingsUpdate) => void;
  /** 바꾸는 중이면 선택지를 잠근다. */
  pending?: boolean;
  /**
   * D-362 — 좌석 정책 줄(맨 위). 라벨("좌석 순서"/"팀 배정")은 방 화면이 정한다(D-106 — 게임 중립). 없으면 그리지 않는다 — 카탈로그
   * 조회 전에 기본 라벨을 그리면 티츄에서 "좌석 순서"가 한 프레임 떴다 "팀 배정"으로 바뀐다. 방장은 선택 상자, 손님은 값 요약의 첫 칸.
   */
  seatPolicy?: { label: string; value: TeamPolicy; onChange: (next: TeamPolicy) => void };
}

/** 고르는 것은 둘뿐이다(MANUAL 은 화면에서 고르지 않아 "입장 순서"로 보인다 — 예전 그대로). */
const SEAT_POLICY_TEXT = { SEQUENTIAL: '입장 순서', RANDOM: '랜덤 셔플' } as const;

/** D-362 — 방장 설정 한 줄: 이름 왼쪽 · 고르는 것 오른쪽(줄 사이 점선은 묶음의 divide). */
const ROW = 'flex min-h-[50px] items-center justify-between gap-2 py-1.5 lg:min-h-[58px]';
const ROW_LABEL = 'text-sm font-bold leading-tight text-foreground';

/** D-286 — 0 의 이름은 게임이 정한다(기본 "끔"). 2분 이상 분 단위로 떨어지면 "N분"(별자리 수판 퍼즐 제한). */
const turnLabel = (v: number, zero = '끔') => (v === 0 ? zero : v >= 120 && v % 60 === 0 ? `${v / 60}분` : `${v}초`);
const stakeLabel = (v: number) => (v === 0 ? '없음' : `${v}칩`);

/**
 * D-161 — 대기실 게임 설정. 방 만들기에서 고르던 턴 제한·목표 점수·판돈과 원카드! 버튼 크기(D-165 — 찾기 난이도도)를 방장이 여기서 바꾼다. 게임이 선언한
 * 설정만 보인다(D-106 — 서버도 같은 집합으로 검증). 다른 사람 화면은 방 메타 갱신으로 바로 바뀐다. D-290 — 맨 위 줄은 "최대 인원"
 * −/＋(방이 준 범위 안에서, 지금 인원 아래로는 못 줄인다). D-362 — 좌석 순서(`seatPolicy`)를 받으면 그 줄이 맨 위, 최대 인원은 그 아래.
 */
export function RoomSettingsPanel({ room, game, canEdit, onChange, pending = false, seatPolicy }: Props) {
  const options = game?.supportedRoomOptions ?? [];
  const rows: { label: string; value: string; choices: { value: string; text: string }[]; send: (v: string) => RoomSettingsUpdate }[] = [
    {
      label: game?.turnLimitLabel ?? '턴 제한',
      value: String(room.turnSeconds ?? 0),
      choices: (game?.turnSecondsChoices ?? DEFAULT_TURN_CHOICES).map((v) => ({
        value: String(v),
        text: turnLabel(v, game?.turnLimitZeroLabel),
      })),
      send: (v) => ({ turnSeconds: Number(v) }),
    },
  ];
  if (options.includes('TARGET_SCORE')) {
    rows.push({
      label: '목표 점수',
      value: String(room.targetScore),
      choices: TARGET_SCORE_CHOICES.map((v) => ({ value: String(v), text: String(v) })),
      send: (v) => ({ targetScore: Number(v) }),
    });
  }
  if (options.includes('BETTING')) {
    rows.push({
      label: '💰 판돈',
      value: String(room.stake ?? 0),
      choices: STAKE_CHOICES.map((v) => ({ value: String(v), text: stakeLabel(v) })),
      send: (v) => ({ stake: Number(v) }),
    });
  }
  if (options.includes('RACE_BUTTON_SIZE')) {
    rows.push({
      label: '원카드! 버튼 크기',
      value: room.raceButtonSize ?? 'MEDIUM',
      choices: (Object.keys(RACE_SIZE_LABEL) as RaceButtonSize[]).map((v) => ({ value: v, text: RACE_SIZE_LABEL[v] })),
      send: (v) => ({ raceButtonSize: v as RaceButtonSize }),
    });
  }
  if (options.includes('RACE_BUTTON_VISIBILITY')) {
    rows.push({
      label: '원카드! 찾기 난이도',
      value: room.raceButtonVisibility ?? 'NORMAL',
      choices: (Object.keys(RACE_VISIBILITY_LABEL) as RaceButtonVisibility[]).map((v) => ({
        value: v,
        text: RACE_VISIBILITY_LABEL[v],
      })),
      send: (v) => ({ raceButtonVisibility: v as RaceButtonVisibility }),
    });
  }
  // D-176 — 값을 가진 방 옵션은 카탈로그의 선택지만으로 그린다(게임별 분기 없음). 이름·값의 한국어 문구는 그 옵션을 처음 쓰는 게임이
  // ROOM_OPTION_TEXT 에 더한다 — 없으면 서버 이름 그대로 보인다.
  for (const choice of game?.roomOptionChoices ?? []) {
    if (!options.includes(choice.option)) continue;
    if (NEEDS_BOTS.has(choice.option) && (room.botSeats ?? []).length === 0) continue;
    const text = ROOM_OPTION_TEXT[choice.option];
    const current = room.options?.[choice.option];
    rows.push({
      label: text?.label ?? choice.option,
      value: current !== undefined && choice.values.includes(current) ? current : choice.defaultValue,
      choices: choice.values.map((v) => ({ value: v, text: text?.values?.[v] ?? v })),
      send: (v) => ({ options: { [choice.option]: v } }),
    });
  }

  // D-290 — 최대 인원(정원). 서버가 준 범위(게임이 지금 방 옵션으로 정한 시작 인원~정원)가 한 점이면 고를 것이 없어 그리지 않는다.
  // 지금 앉은 인원보다 작게는 못 줄인다(서버 `TOO_MANY_PLAYERS` — 봇·사람을 먼저 뺀다).
  const capMin = room.minCapacity;
  const capMax = room.maxCapacity;
  const capacityRow = capMin != null && capMax != null && capMax > capMin;
  const capFloor = Math.max(capMin ?? room.capacity, room.playerCount);

  // D-272 — 촘촘하게: 방장은 "이름 왼쪽 · 선택지 오른쪽" 한 줄씩(좁아 안 들어가면 선택지만 아랫줄로), 손님은 값만 한 줄 요약.
  // D-362 — B2: 줄 사이는 점선(divide), 고르기 칩은 이어 붙인 칸(`ui-seg` — app-pop.css). 선택지가 아랫줄로 내려가면 그 줄을 다 쓴다
  // (이름은 남는 폭을 거의 다 가져가고 칸 묶음은 내려갔을 때만 늘어난다 — flex-grow 1000:1).
  if (!canEdit) {
    const pairs: { label: string; value: string }[] = [];
    if (seatPolicy) {
      pairs.push({ label: seatPolicy.label, value: SEAT_POLICY_TEXT[seatPolicy.value === 'RANDOM' ? 'RANDOM' : 'SEQUENTIAL'] });
    }
    if (capacityRow) pairs.push({ label: '최대 인원', value: `${room.capacity}명` });
    for (const row of rows) {
      pairs.push({ label: row.label, value: row.choices.find((c) => c.value === row.value)?.text ?? row.value });
    }
    return (
      <section aria-label="게임 설정" className="flex flex-col gap-2 py-2.5">
        <dl className="m-0 flex flex-wrap gap-x-4 gap-y-1.5">
          {pairs.map((p) => (
            <div key={p.label} className="flex items-baseline gap-1.5">
              <dt className="text-[13px] font-bold text-muted-foreground">{p.label}</dt>
              <dd className="m-0 font-display text-[15px] leading-tight">{p.value}</dd>
            </div>
          ))}
        </dl>
        <p className="m-0 text-xs font-bold text-muted-foreground">게임 설정은 방장이 바꿔요.</p>
      </section>
    );
  }

  return (
    <section aria-label="게임 설정" className="flex flex-col divide-y-2 divide-dashed divide-rule">
      {seatPolicy && (
        <div className={ROW}>
          <span className={ROW_LABEL}>{seatPolicy.label}</span>
          <Select value={seatPolicy.value} onValueChange={(v) => seatPolicy.onChange(v as TeamPolicy)}>
            <SelectTrigger className="h-11 w-[132px] font-display text-[15px]" aria-label={seatPolicy.label}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="app-shell">
              <SelectItem value="SEQUENTIAL">{SEAT_POLICY_TEXT.SEQUENTIAL}</SelectItem>
              <SelectItem value="RANDOM">{SEAT_POLICY_TEXT.RANDOM}</SelectItem>
            </SelectContent>
          </Select>
        </div>
      )}
      {capacityRow && (
        <div role="group" aria-label="최대 인원" className={ROW}>
          <span className={ROW_LABEL}>최대 인원</span>
          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 w-11 p-0 [&_svg]:size-[18px]"
              aria-label="최대 인원 줄이기"
              disabled={pending || room.capacity <= capFloor}
              onClick={() => onChange({ capacity: room.capacity - 1 })}
            >
              <Minus aria-hidden strokeWidth={2.8} />
            </Button>
            <span className="min-w-11 text-center font-display text-[19px] tabular-nums" data-testid="capacity-value">
              {room.capacity}명
            </span>
            <Button
              type="button"
              variant="outline"
              className="h-11 w-11 p-0 [&_svg]:size-[18px]"
              aria-label="최대 인원 늘리기"
              disabled={pending || room.capacity >= capMax}
              onClick={() => onChange({ capacity: room.capacity + 1 })}
            >
              <Plus aria-hidden strokeWidth={2.8} />
            </Button>
          </div>
        </div>
      )}
      {rows.map((row) => (
        <div key={row.label} className={`${ROW} flex-wrap gap-y-1.5`}>
          <Label className={`${ROW_LABEL} min-w-0 flex-[1000_1_auto]`}>{row.label}</Label>
          <ToggleGroup
            type="single"
            aria-label={row.label}
            value={row.value}
            onValueChange={(v) => v !== '' && v !== row.value && onChange(row.send(v))}
            className="ui-seg min-w-0 max-w-full flex-[1_1_auto]"
            disabled={pending}
          >
            {row.choices.map((c) => (
              <ToggleGroupItem key={c.value} value={c.value} className="h-11 min-w-11 px-2.5">
                {c.text}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        </div>
      ))}
    </section>
  );
}
