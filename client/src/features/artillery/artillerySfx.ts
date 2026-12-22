import type { TableCueCall } from '@/features/sound/tableSfx';
import type { MatchEndView } from '@/components/game/matchEnd';
import type { MatchResult, ShotReport, TurnChangedPayload, UnitEliminatedPayload, UnitMovedPayload } from '@/types/artillery';
import { fxScript } from './effects';
import { replayLengthMs, type FrameUnit } from './replay';

/** 남의 동작은 작게. */
export const OTHERS_GAIN = 0.6;

// 듣는 사람의 좌석 — 게임판이 방의 playerIds 로 정해 알려 준다(관전자 −1).
let listenerSeat = -1;
export function setArtillerySfxSeat(seat: number) {
  listenerSeat = seat;
}
export function artillerySfxSeat(): number {
  return listenerSeat;
}

/** 재생 시작부터 `atMs` 에 울릴 소리. */
export type ShotCue = TableCueCall & { atMs: number };

/** 구멍 반경(칸) → 터지는 크기 1~3 — 홀씨(작음)·완두·호박·알밤. */
function boomLevel(r: number): number {
  return r < 12 ? 1 : r < 20 ? 2 : 3;
}

/**
 * 발사 대본 → 소리와 그 시각(순수 함수, D-397). 시각은 그림 효과표({@link fxScript})와 같은 것을 쓴다 — 포구 섬광이 튈 때 쏘고,
 * 화면에서 터질 때 터지고, 피해 숫자가 뜰 때 맞고, 화분이 사라질 때(구름에 빠질 때) 시든다. 울리는 것은 재생 루프(`ArtilleryField`).
 *
 * <pre>
 * 포구 섬광     seed.fire (겹씨앗이면 두 번)
 * 구멍          seed.boom(level = 구멍 크기) · 덩굴탄 둔덕은 wall.build
 * 피해          seed.hit (내가 맞았으면 주인공 소리)
 * 물뿌리개      home.made
 * 시듦·추락     seat.out (내 화분이면 주인공 소리)
 * </pre>
 * 같은 순간의 같은 소리는 하나로 합친다(홀씨 셋·여럿이 한꺼번에 맞음 — 주인공 소리 쪽으로).
 */
export function artilleryShotCues(report: ShotReport, before: FrameUnit[], mySeat: number): ShotCue[] {
  const gainOf = (seat: number) => (seat === mySeat ? 1 : OTHERS_GAIN);
  const events = fxScript(report, before);
  const raw: ShotCue[] = [];
  for (const e of events) {
    switch (e.kind) {
      case 'muzzle':
        raw.push({ atMs: e.at, cue: 'seed.fire', gain: gainOf(e.seat) });
        break;
      case 'impact':
        raw.push(e.fill ? { atMs: e.at, cue: 'wall.build', gain: 0.8 } : { atMs: e.at, cue: 'seed.boom', gain: 0.9, level: boomLevel(e.r) });
        break;
      case 'damage':
        // 내가 쏜 한 발이 맞은 것도 또렷하게.
        raw.push(
          e.seat === mySeat
            ? { atMs: e.at, cue: 'seed.hit', gain: 1, priority: true }
            : { atMs: e.at, cue: 'seed.hit', gain: report.seat === mySeat ? 0.9 : OTHERS_GAIN },
        );
        break;
      case 'heal':
        raw.push({ atMs: e.at, cue: 'home.made', gain: gainOf(e.seat) });
        break;
      default:
    }
  }
  const end = replayLengthMs(report);
  for (const out of report.eliminated) {
    const gone = events.find((e) => e.seat === out.seat && (e.kind === 'poof' || e.kind === 'splash'));
    raw.push({ atMs: gone?.at ?? end, cue: 'seat.out', ...(out.seat === mySeat ? { gain: 1, priority: true } : { gain: 0.8 }) });
  }
  raw.sort((a, b) => a.atMs - b.atMs);
  const merged: ShotCue[] = [];
  for (const c of raw) {
    const same = merged.find((m) => m.cue === c.cue && Math.abs(m.atMs - c.atMs) < 1);
    if (!same) {
      merged.push(c);
      continue;
    }
    same.gain = Math.max(same.gain ?? 1, c.gain ?? 1);
    if (c.level !== undefined) same.level = Math.max(same.level ?? 1, c.level);
    if (c.priority) same.priority = true;
  }
  return merged;
}

/** 재생하지 않을 때(연출 끔·동작 줄이기) — 결과가 바로 바뀌니 소리도 터짐 → 명중 → 시듦만 촘촘히. 빗나가 아무 일도 없으면 발사만. */
export function artilleryShotSummaryCues(report: ShotReport, before: FrameUnit[], mySeat: number): TableCueCall[] {
  const best = new Map<string, ShotCue>();
  for (const c of artilleryShotCues(report, before, mySeat)) {
    const prev = best.get(c.cue);
    if (!prev || c.priority || (c.level ?? 0) > (prev.level ?? 0)) best.set(c.cue, c);
  }
  const order = ['home.made', 'seed.boom', 'wall.build', 'seed.hit', 'seat.out'].flatMap((cue) => best.get(cue) ?? []);
  const list = order.length > 0 ? order : [...best.values()];
  return list.map(({ atMs: _at, ...c }, i) => (i > 0 ? { ...c, delaySec: i * 0.14 } : c));
}

/** 바람 소리가 내 차례 알림음 뒤에 오는 간격(초). */
const WIND_DELAY_SEC = 0.35;
/** 걷다 떨어지는 그림(`liveMove.FOLLOW_MS`)이 끝나는 때쯤(초). */
const WALK_OUT_SEC = 0.25;

/**
 * 재생이 아닌 공개 이벤트 → 효과음(순수 함수). 발사는 재생 시계가({@link artilleryShotCues}), 승패음은 결과 카드가 뜰 때 게임판이,
 * 내 차례 알림은 게임판의 `playChime` 이 낸다.
 *
 * <pre>
 * TURN_CHANGED     바람이 달라졌으면 stone.slide(스치는 소리)
 * TURN_SKIPPED     card.skip
 * UNIT_MOVED       걷다가 빠졌으면 seat.out(걷는 소리는 내지 않는다 — 250ms 마다 온다)
 * UNIT_ELIMINATED  seat.out(구름에 잠김·탈주)
 * </pre>
 */
export function artilleryCues(envelope: { type: string; payload: unknown }, before: { wind: number }, mySeat: number): TableCueCall[] {
  const out = (seat: number, delaySec?: number): TableCueCall => ({
    cue: 'seat.out',
    ...(seat === mySeat ? { gain: 1, priority: true } : { gain: 0.8 }),
    ...(delaySec ? { delaySec } : {}),
  });
  switch (envelope.type) {
    case 'TURN_CHANGED': {
      const p = envelope.payload as TurnChangedPayload;
      return p.wind === before.wind ? [] : [{ cue: 'stone.slide', gain: 0.8, delaySec: WIND_DELAY_SEC }];
    }
    case 'TURN_SKIPPED':
      return [{ cue: 'card.skip', gain: (envelope.payload as { seat: number }).seat === mySeat ? 1 : OTHERS_GAIN }];
    case 'UNIT_MOVED': {
      const p = envelope.payload as UnitMovedPayload;
      return p.eliminated === null ? [] : [out(p.seat, WALK_OUT_SEC)];
    }
    case 'UNIT_ELIMINATED':
      return [out((envelope.payload as UnitEliminatedPayload).seat)];
    default:
      return [];
  }
}

/** 끝난 판의 내 결과 → 공용 표(D-336) 입력. 제목과 승패음이 같은 값을 본다. */
export function artilleryEndView(result: MatchResult, mySeat: number): MatchEndView {
  const teams = result.teams === true;
  const winnerTeam = result.winnerTeam ?? null;
  const me = result.placements.find((p) => p.seat === mySeat);
  return {
    spectator: !me,
    draw: teams && winnerTeam === null,
    ranked: !teams && result.placements.length >= 3,
    won: teams ? !!me && !me.deserted && winnerTeam !== null && mySeat % 2 === winnerTeam : !!me && me.rank === 1 && !me.deserted,
    rank: me && !me.deserted ? me.rank : null,
  };
}
