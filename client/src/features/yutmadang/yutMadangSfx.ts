import { YUT_LAND_FINISH_SEC, YUT_LAND_LEVEL, type TableCueCall } from '@/features/sound/tableSfx';
import type { VoiceKey } from '@/features/sound/voiceClips';
import { matchOutcomeCue } from '@/components/game/matchEnd';
import type { CardUsedPayload, PieceMovedPayload, ThrowsOfferedPayload, YutMatchResult, YutNakPayload, YutThrownPayload } from '@/types/yutmadang';
import type { YutMadangRoomState } from './yutMadangStore';
import { moveFromOf, movePlan } from './yutMadangMotion';

/** 남의 동작은 조금 작게. */
export const OTHERS_GAIN = 0.6;

// 듣는 사람의 좌석 — 게임판이 방의 playerIds 로 정해 알려 준다(관전자 −1).
let listenerSeat = -1;
export function setYutMadangSfxSeat(seat: number) {
  listenerSeat = seat;
}
export function yutMadangSfxSeat(): number {
  return listenerSeat;
}

function sideOfSeat(state: YutMadangRoomState, seat: number): number {
  return state.seats.find((s) => s.seat === seat)?.side ?? seat;
}

/** 끝난 판의 내 결과 → 승패음(공용 표 D-336). */
export function outcomeCue(result: YutMatchResult, mySeat: number, mode: YutMadangRoomState['mode']): TableCueCall[] {
  const me = result.standings.find((s) => s.seat === mySeat);
  const ranked = mode === 'SOLO' && result.standings.length > 2;
  const cue = matchOutcomeCue({
    spectator: !me,
    draw: false,
    ranked,
    won: !!me && me.rank === 1 && !me.out,
    rank: me && !me.out ? me.rank : null,
  });
  return cue ? [{ cue, priority: true }] : [];
}

/** 잡는 소리·복 칸 소리가 말 놓는 "톡" 뒤에 오는 간격(초). */
export const AFTER_STEP_SEC = 0.16;

/**
 * 윷마당 공개 이벤트 → 효과음(순수 함수 — 이벤트와 적용 전후 상태, 듣는 사람 좌석만 본다). 내 차례 알림음은 게임판의 `playChime`,
 * 흔드는 동안의 `yut.shake`(손안의 가락 달그락 — 부를 때마다 다르다)는 게임판이 내 화면에서만 낸다(남의 흔들기는 소리 없음 — 얏추 D-268 과 같다).
 *
 * <pre>
 * YUT_THROWN      yut.land(level = 빽도 0·도 1·개 2·걸 3·윷 4·모 5) — 가락 넷이 멍석에 "탁·탁 타닥" 떨어진 뒤 결과 마무리:
 *                 빽도는 삐끗 구르다 미끄러지는 소리, 도·개·걸은 담백한 나무 음 한·두·세 개, 윷은 장구 "덩 덕 쿵", 모는 "덩 덕 덕 덩" + 꽹과리
 *                 + 윷·모·빽도면 외침(음성 — {@link yutMadangVoice}, 도·개·걸은 외치지 않는다)
 * THROWS_OFFERED  yut.land(오곡밥의 두 번 던지기 — 둘 중 높은 결과의 마무리) + 그 결과가 윷·모면 외침
 * YUT_NAK         yut.nak(D-382 — 가락 셋 "탁·탁·탁" + 하나가 튕겨 나가는 "딱·딱·딱" + 내려가는 "삐융", 내 낙이면 주인공 소리). 외침 없음
 * PIECE_MOVED     났으면 piece.finish(장구 "덩" + 올라가는 가락 + 꽹과리), 내 편 말 위에 섰으면 piece.stack(나무 "톡톡"),
 *                 아니면 piece.step(나무 말을 판에 "톡")
 *                 + 잡았으면 piece.capture(시원한 "딱" + 작은 장구 — 내 편이 잡았으면 주인공 소리)
 *                   — 내 편 말이 잡혔으면 대신 piece.home(내려앉는 소리 + 힘 빠진 "쿵", 주인공 소리)
 *                 + 복 칸이면 bok.open
 *                 — 연출이 켜져 있으면(`motion`) 모두 말이 뛰어 도착하는 시각(`movePlan().totalMs`, D-378)으로 미룬다. 칸마다의 걸음 소리는
 *                   내지 않는다(같은 소리 최소 간격 TABLE_SFX_MIN_GAP_MS 이 한 이벤트의 여러 걸음을 삼킨다 — 도착 한 번만 또렷이)
 * CARD_USED       card.use + 그 카드로 내 편 말이 대기로 갔으면 piece.home(주인공 소리), 다시 던졌으면(더위팔기) yut.land(+ 외침)
 * CARD_GAINED     받았으면 card.draw(안 받기는 조용)
 * CARD_DISCARDED  card.skip
 * SEAT_OUT        seat.out
 * MATCH_ENDED     승패음(공용 표 D-336)
 * </pre>
 * 남의 동작은 {@link OTHERS_GAIN} 으로 작게. 한 이벤트에 주인공 소리(`priority`)는 하나만.
 */
export function yutMadangCues(
  envelope: { type: string; payload: unknown },
  before: YutMadangRoomState,
  after: YutMadangRoomState,
  mySeat: number,
  /** 판의 말 이동 연출이 켜져 있나(D-378) — 켜져 있으면 이동 소리를 도착 시각으로 미룬다. */
  motion = false,
): TableCueCall[] {
  const gainFor = (seat: number) => (seat === mySeat ? 1 : OTHERS_GAIN);
  const mySide = mySeat >= 0 ? sideOfSeat(after, mySeat) : -1;
  switch (envelope.type) {
    case 'YUT_THROWN': {
      const p = envelope.payload as YutThrownPayload;
      return [{ cue: 'yut.land', level: YUT_LAND_LEVEL[p.result], gain: gainFor(p.seat) }];
    }
    case 'THROWS_OFFERED': {
      const p = envelope.payload as ThrowsOfferedPayload;
      const level = Math.max(0, ...p.results.map((r) => YUT_LAND_LEVEL[r]));
      return [{ cue: 'yut.land', level, gain: gainFor(p.seat) }];
    }
    case 'YUT_NAK': {
      const p = envelope.payload as YutNakPayload;
      return [{ cue: 'yut.nak', gain: gainFor(p.seat), priority: p.seat === mySeat }];
    }
    case 'PIECE_MOVED': {
      const p = envelope.payload as PieceMovedPayload;
      const g = gainFor(p.seat);
      const joined =
        p.to >= 0 &&
        (before.board.sides[p.side] ?? []).some((x) => x.where === 'BOARD' && x.node === p.to && !p.pieces.includes(x.piece));
      const plan = motion ? movePlan(p, moveFromOf(before.board, p.side, p.pieces)) : null;
      const arrive = plan ? plan.totalMs / 1000 : 0;
      const cues: TableCueCall[] = [{ cue: p.to < 0 ? 'piece.finish' : joined ? 'piece.stack' : 'piece.step', gain: g }];
      if (p.captured.length > 0) {
        const lostMine = mySide >= 0 && p.captured.some(([side]) => side === mySide);
        cues.push(
          lostMine
            ? { cue: 'piece.home', delaySec: AFTER_STEP_SEC, priority: true }
            : { cue: 'piece.capture', gain: g, delaySec: AFTER_STEP_SEC, priority: mySide === p.side },
        );
      }
      if (p.bok) cues.push({ cue: 'bok.open', gain: g, delaySec: p.captured.length > 0 ? 0.5 : AFTER_STEP_SEC });
      return arrive > 0 ? cues.map((c) => ({ ...c, delaySec: (c.delaySec ?? 0) + arrive })) : cues;
    }
    case 'CARD_USED': {
      const p = envelope.payload as CardUsedPayload;
      const g = gainFor(p.seat);
      const cues: TableCueCall[] = [{ cue: 'card.use', gain: g }];
      if (mySide >= 0 && p.sentHome.some(([side]) => side === mySide)) {
        cues.push({ cue: 'piece.home', delaySec: 0.2, priority: true });
      }
      if (p.rethrow) cues.push({ cue: 'yut.land', level: YUT_LAND_LEVEL[p.rethrow], gain: g, delaySec: RETHROW_DELAY_SEC });
      return cues;
    }
    case 'CARD_GAINED': {
      const p = envelope.payload as { seat: number; took: boolean };
      return p.took ? [{ cue: 'card.draw', gain: gainFor(p.seat) }] : [];
    }
    case 'CARD_DISCARDED':
      return [{ cue: 'card.skip', gain: OTHERS_GAIN }];
    case 'SEAT_OUT':
      return [{ cue: 'seat.out' }];
    case 'MATCH_ENDED': {
      const r = after.result;
      return r && before.result === null ? outcomeCue(r, mySeat, after.mode) : [];
    }
    default:
      return [];
  }
}

/** 다시 던지기(더위팔기)의 윷 소리가 카드 소리 뒤에 오는 간격(초). */
export const RETHROW_DELAY_SEC = 0.25;

const SHOUT: Partial<Record<string, VoiceKey>> = {
  YUT: 'yutmadang.throw.YUT',
  MO: 'yutmadang.throw.MO',
  BACK_DO: 'yutmadang.throw.BACK_DO',
};

/**
 * D-371 — 던진 결과의 외침("윷이야!"·"모야!"·"빽도!"). 내 던지기든 남의 던지기든 모두가 듣는다(원카드 외침과 같다 — D-265).
 * 도·개·걸은 외치지 않는다(너무 잦다). 외침은 가락이 다 떨어지고 결과 마무리가 시작하는 때({@link YUT_LAND_FINISH_SEC})에 맞춘다.
 * 소리를 내는 것은 sink 의 `playVoice` 한 곳 — 여기는 무엇을 언제 외칠지만 정한다.
 */
export function yutMadangVoice(envelope: { type: string; payload: unknown }): { key: VoiceKey; delayMs: number } | null {
  const finish = Math.round(YUT_LAND_FINISH_SEC * 1000);
  switch (envelope.type) {
    case 'YUT_THROWN': {
      const key = SHOUT[(envelope.payload as YutThrownPayload).result];
      return key ? { key, delayMs: finish } : null;
    }
    case 'THROWS_OFFERED': {
      // 두 번 던지기 — 효과음처럼 둘 중 높은 쪽만, 윷·모일 때만 외친다.
      const results = (envelope.payload as ThrowsOfferedPayload).results;
      const best = results.includes('MO') ? 'MO' : results.includes('YUT') ? 'YUT' : null;
      const key = best ? SHOUT[best] : undefined;
      return key ? { key, delayMs: finish } : null;
    }
    case 'CARD_USED': {
      const rethrow = (envelope.payload as CardUsedPayload).rethrow;
      const key = rethrow ? SHOUT[rethrow] : undefined;
      return key ? { key, delayMs: Math.round((YUT_LAND_FINISH_SEC + RETHROW_DELAY_SEC) * 1000) } : null;
    }
    default:
      return null;
  }
}

/** 서버가 거절한 수 — 낮은 "툭"(락 경합 같은 인프라 거절은 조용하다). */
export function yutMadangErrorCues(code: string): TableCueCall[] {
  return code === 'BUSY' ? [] : [{ cue: 'move.rejected' }];
}

/**
 * D-385 — 내 카드를 쓸 수 있게 된 순간의 알림음: 짧고 밝은 "띵띵띵"(`card.again` — 둥근 플럭, D-271 톤). 내 차례 알림음(`playChime`)과
 * 같은 순간에 오는 일이 잦아 조금 뒤에 낸다. 사람이 지금 할 수 있는 일을 알리는 소리라 동시 재생 상한에 걸려도 울린다(`priority`).
 * 내 차례·쓸 수 있을 때만(남의 차례·관전은 없다) — 게임판이 정한다.
 */
export const CARD_READY_CUE: TableCueCall = { cue: 'card.again', delaySec: 0.35, priority: true };

// 같은 기회(같은 방·좌석·차례·던진 수·창)에 한 번만 — 다시 그리기·resync·게임판을 다시 붙여도 되풀이하지 않게 모듈에 기억한다(얏추 D-293 과 같다).
let lastCardChance: string | null = null;

/** 이 기회의 알림을 처음 받는 쪽이면 true(그 뒤 같은 키는 false). */
export function claimCardChance(key: string): boolean {
  if (key === lastCardChance) return false;
  lastCardChance = key;
  return true;
}
