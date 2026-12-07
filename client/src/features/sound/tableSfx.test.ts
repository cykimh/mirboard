import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeAudioContext, audioLog } from './testAudio';
import type { TableCue } from './tableSfx';

/** D-267 — 게임판 일반 동작 효과음. 가짜 AudioContext 로 무엇을 몇 개 울렸는지만 센다. */
const MUTE_KEY = 'mirboard.sfxMuted';

const ALL_CUES: TableCue[] = [
  'card.play',
  'card.draw',
  'card.attack',
  'card.suit',
  'card.reverse',
  'card.skip',
  'card.again',
  'deck.shuffle',
  'race.open',
  'race.called',
  'race.caught',
  'stone.place',
  'stone.slide',
  'wall.build',
  'home.made',
  'move.rejected',
  'die.hold',
  'die.release',
  'score.commit',
  'score.bonus',
  'ui.tap',
  'clock.tick',
  'clock.last',
  'seat.out',
  'match.win',
  'match.lose',
  'match.draw',
  'match.resign',
  'yut.shake',
  'yut.land',
  'piece.step',
  'piece.stack',
  'piece.capture',
  'piece.home',
  'piece.finish',
  'card.use',
  'bok.open',
];

async function fresh() {
  // AudioContext 는 모듈 싱글톤이라 테스트마다 모듈을 새로 읽는다.
  vi.resetModules();
  return import('./tableSfx');
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(1_000_000);
  audioLog.reset();
  window.localStorage.removeItem(MUTE_KEY);
  vi.stubGlobal('AudioContext', FakeAudioContext);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  window.localStorage.removeItem(MUTE_KEY);
});

describe('tableSfx — 소리', () => {
  it.each(ALL_CUES)('%s 는 짧고 작은 합성음이다', async (cue) => {
    const sfx = await fresh();
    expect(sfx.playTableSfx(cue)).toBe(true);
    expect(audioLog.voices).toBeGreaterThan(0);
    // 길어야 1초 남짓, 크기는 강하게 두기 "쿵"(0.55)보다 뚜렷이 아래(D-271 — 조금 키웠다. 겹침은 출구 압축기가 누른다).
    for (const t of audioLog.tones) {
      expect(t.stop - 10).toBeLessThan(1.1);
      expect(t.peak).toBeGreaterThan(0);
      expect(t.peak).toBeLessThan(0.3);
    }
    expect(audioLog.contexts).toBe(1);
  });

  it('D-271 — 둥근 소리만 쓴다: 흰 잡음·거친 파형(sawtooth·square)이 없다', async () => {
    const sfx = await fresh();
    for (const cue of ALL_CUES) {
      sfx.resetTableSfx();
      sfx.playTableSfx(cue, { count: 3, level: 3 });
    }
    expect(audioLog.noises).toHaveLength(0);
    expect(new Set(audioLog.tones.map((t) => t.type))).toEqual(new Set(['sine', 'triangle']));
  });

  it('여러 장 먹기는 장수만큼 반복하되 4번까지만', async () => {
    const sfx = await fresh();
    const count = (n: number) => {
      audioLog.reset();
      sfx.resetTableSfx();
      sfx.playTableSfx('card.draw', { count: n });
      return audioLog.tones.length;
    };
    expect([count(1), count(2), count(3), count(7)]).toEqual([1, 2, 3, sfx.DRAW_REPEAT_MAX]);
  });

  it('공격은 누적 세기가 오를수록 음이 붙고, 보통 내기보다 크다', async () => {
    const sfx = await fresh();
    const measure = (level: number) => {
      audioLog.reset();
      sfx.resetTableSfx();
      sfx.playTableSfx('card.attack', { level });
      return audioLog.tones.length;
    };
    expect([measure(1), measure(2), measure(3)]).toEqual([2, 3, 4]);
    const attackPeak = Math.max(...audioLog.tones.map((t) => t.peak));
    audioLog.reset();
    sfx.resetTableSfx();
    sfx.playTableSfx('card.play');
    expect(attackPeak).toBeGreaterThan(Math.max(...audioLog.tones.map((t) => t.peak)));
  });

  it('gain 으로 남의 동작을 작게, delaySec 로 늦게 울린다', async () => {
    const sfx = await fresh();
    sfx.playTableSfx('stone.place');
    const mine = Math.max(...audioLog.tones.map((t) => t.peak));
    audioLog.reset();
    sfx.resetTableSfx();
    sfx.playTableSfx('stone.place', { gain: 0.6, delaySec: 0.5 });
    expect(Math.max(...audioLog.tones.map((t) => t.peak))).toBeCloseTo(mine * 0.6, 5);
    expect(Math.min(...audioLog.tones.map((t) => t.start))).toBeCloseTo(10.5, 5);
  });

  it('돌 소리는 둥근 "똑"(가운데 음역), 거절은 낮고 순한 "봉-봉"(두 번)', async () => {
    const sfx = await fresh();
    sfx.playTableSfx('move.rejected');
    expect(audioLog.tones).toHaveLength(2);
    expect(audioLog.tones.every((t) => t.freq < 200)).toBe(true);
    audioLog.reset();
    sfx.playTableSfx('stone.place');
    expect(Math.min(...audioLog.tones.map((t) => t.freq))).toBeGreaterThan(400);
  });

  it('D-307 — 담 세우기는 묵직한 "쿵": 낮은 몸통이 깔리고, 돌 놓기보다 크게 겹쳐 울리며, 남의 수는 0.6 배', async () => {
    const sfx = await fresh();
    const measure = (cue: TableCue, gain = 1) => {
      audioLog.reset();
      sfx.resetTableSfx();
      expect(sfx.playTableSfx(cue, { gain })).toBe(true);
      const tones = [...audioLog.tones];
      const first = Math.min(...tones.map((t) => t.start));
      return {
        tones,
        // 한 번에 울리는 꼭대기 합(같은 순간에 시작하는 음들) — 음 하나의 상한(0.3)은 지키면서 겹쳐서 키운다.
        attack: tones.filter((t) => t.start - first < 1e-6).reduce((sum, t) => sum + t.peak, 0),
        total: tones.reduce((sum, t) => sum + t.peak, 0),
      };
    };
    const wall = measure('wall.build');
    const stone = measure('stone.place');
    // 고치기 전: 꼭대기 합 0.28(0.22 + 0.06), 전체 0.45.
    expect(wall.attack).toBeGreaterThan(0.55);
    expect(wall.total).toBeGreaterThan(0.9);
    expect(wall.attack).toBeGreaterThan(stone.attack * 1.5);
    // 묵직함 — 100Hz 아래로 내려앉는 사인 몸통과 밑소리가 있다(기록되는 값은 시작 주파수).
    expect(wall.tones.filter((t) => t.type === 'sine' && t.freq <= 220).length).toBeGreaterThanOrEqual(2);
    expect(Math.max(...wall.tones.map((t) => t.peak))).toBeLessThan(0.3);
    const others = measure('wall.build', 0.6);
    expect(others.attack).toBeCloseTo(wall.attack * 0.6, 5);
  });

  it('버튼 "뽁"은 아래에서 위로 튀고, 주사위 고정은 내려앉고 풀기는 올라간다', async () => {
    const sfx = await fresh();
    const first = (cue: TableCue) => {
      audioLog.reset();
      sfx.resetTableSfx();
      sfx.playTableSfx(cue);
      return audioLog.tones[0].freq;
    };
    // 기록되는 값은 시작 주파수 — 뽁은 목표음(780)보다 낮게 시작한다.
    expect(first('ui.tap')).toBeLessThan(780);
    expect(first('die.hold')).toBeGreaterThan(first('die.release'));
  });

  it('D-293 — 마감 소리: 3·2 는 "똑" 한 방울, 1 은 그보다 높고 조금 길다. 음소거면 울리지 않는다', async () => {
    const sfx = await fresh();
    const one = (cue: TableCue) => {
      audioLog.reset();
      sfx.resetTableSfx();
      expect(sfx.playTableSfx(cue)).toBe(true);
      expect(audioLog.tones).toHaveLength(1);
      return audioLog.tones[0];
    };
    const tick = one('clock.tick');
    const last = one('clock.last');
    expect(last.freq).toBeGreaterThan(tick.freq);
    expect(tick.type).toBe('sine');
    expect(last.type).toBe('sine');
    window.localStorage.setItem(MUTE_KEY, '1');
    audioLog.reset();
    sfx.resetTableSfx();
    expect(sfx.playTableSfx('clock.tick')).toBe(false);
    expect(sfx.playTableSfx('clock.last')).toBe(false);
    expect(audioLog.tones).toHaveLength(0);
  });
});

describe('tableSfx — 얏추 상단 보너스(D-340)', () => {
  it('보너스는 칸 적기보다 음이 많고 높이 올라가며, 판 끝 이김보다 짧다. priority 면 상한에 걸려도 울린다', async () => {
    const sfx = await fresh();
    const measure = (cue: TableCue) => {
      audioLog.reset();
      sfx.resetTableSfx();
      expect(sfx.playTableSfx(cue)).toBe(true);
      const tones = [...audioLog.tones];
      return { n: tones.length, top: Math.max(...tones.map((t) => t.freq)), end: Math.max(...tones.map((t) => t.stop)) };
    };
    const commit = measure('score.commit');
    const bonus = measure('score.bonus');
    const win = measure('match.win');
    expect(bonus.n).toBeGreaterThan(commit.n);
    expect(bonus.top).toBeGreaterThan(commit.top);
    expect(bonus.end).toBeLessThan(win.end);
    sfx.resetTableSfx();
    expect(sfx.playTableSfx('deck.shuffle')).toBe(true);
    expect(sfx.playTableSfx('seat.out')).toBe(true);
    expect(sfx.playTableSfx('card.reverse')).toBe(true);
    expect(sfx.playTableSfx('score.bonus')).toBe(false);
    expect(sfx.playTableSfx('score.bonus', { priority: true })).toBe(true);
  });
});

describe('tableSfx — 재생 규칙', () => {
  it('음소거면 울리지 않는다(오디오 컨텍스트도 만들지 않는다). 다시 켜면 울린다', async () => {
    window.localStorage.setItem(MUTE_KEY, '1');
    const sfx = await fresh();
    for (const cue of ALL_CUES) expect(sfx.playTableSfx(cue)).toBe(false);
    expect(audioLog.voices).toBe(0);
    expect(audioLog.contexts).toBe(0);
    window.localStorage.setItem(MUTE_KEY, '0');
    expect(sfx.playTableSfx('card.play')).toBe(true);
  });

  it('같은 소리는 최소 간격 안에 다시 울리지 않는다(봇이 빠르게 둘 때)', async () => {
    const sfx = await fresh();
    expect(sfx.playTableSfx('card.play')).toBe(true);
    const once = audioLog.voices;
    vi.advanceTimersByTime(sfx.TABLE_SFX_MIN_GAP_MS - 1);
    expect(sfx.playTableSfx('card.play')).toBe(false);
    expect(audioLog.voices).toBe(once);
    vi.advanceTimersByTime(1);
    expect(sfx.playTableSfx('card.play')).toBe(true);
    expect(audioLog.voices).toBe(once * 2);
  });

  it('동시에 울리는 소리는 상한까지만 — 끝나면 다시 울린다. 판 종료음은 막지 않는다', async () => {
    const sfx = await fresh();
    // 긴 소리 셋(각 0.2초 이상)을 한꺼번에.
    expect(sfx.playTableSfx('deck.shuffle')).toBe(true);
    expect(sfx.playTableSfx('seat.out')).toBe(true);
    expect(sfx.playTableSfx('card.reverse')).toBe(true);
    expect(sfx.TABLE_SFX_MAX_VOICES).toBe(3);
    expect(sfx.playTableSfx('card.play')).toBe(false);
    expect(sfx.playTableSfx('match.win')).toBe(true);
    vi.advanceTimersByTime(1000);
    expect(sfx.playTableSfx('card.play')).toBe(true);
  });

  it('D-328 — priority 알림은 동시 재생 상한에 걸려도 울린다(세기는 한다). 음소거·최소 간격은 그대로 따른다', async () => {
    const sfx = await fresh();
    expect(sfx.playTableSfx('deck.shuffle')).toBe(true);
    expect(sfx.playTableSfx('seat.out')).toBe(true);
    expect(sfx.playTableSfx('card.reverse')).toBe(true);
    expect(sfx.playTableSfx('temp.call')).toBe(false);
    expect(sfx.playTableSfx('temp.call', { priority: true, delaySec: 0.6 })).toBe(true);
    expect(sfx.playTableSfx('temp.call', { priority: true })).toBe(false);
    vi.advanceTimersByTime(sfx.TABLE_SFX_MIN_GAP_MS + 1);
    window.localStorage.setItem(MUTE_KEY, '1');
    expect(sfx.playTableSfx('temp.call', { priority: true })).toBe(false);
  });

  it('D-336 — priority 결과음은 상한이 차 있어도 울리고, priority 가 없으면 상한에 막힌다', async () => {
    const sfx = await fresh();
    expect(sfx.playTableSfx('deck.shuffle')).toBe(true);
    expect(sfx.playTableSfx('seat.out')).toBe(true);
    expect(sfx.playTableSfx('card.reverse')).toBe(true);
    expect(sfx.playTableSfx('score.commit')).toBe(false);
    expect(sfx.playTableSfx('score.commit', { priority: true })).toBe(true);
  });

  it('Web Audio 가 없는 환경에서는 조용히 넘어간다', async () => {
    vi.stubGlobal('AudioContext', undefined);
    const sfx = await fresh();
    expect(sfx.playTableSfx('card.play')).toBe(false);
    expect(() => sfx.playCues([{ cue: 'match.win' }, { cue: 'stone.place' }])).not.toThrow();
  });

  it('사용자 동작 전이라 컨텍스트가 멈춰 있으면 예약하지 않는다 — 첫 탭에 몰아서 터지지 않게', async () => {
    class Suspended extends FakeAudioContext {
      state = 'suspended';
    }
    vi.stubGlobal('AudioContext', Suspended);
    const sfx = await fresh();
    const before = audioLog.voices;
    expect(sfx.playTableSfx('card.play')).toBe(false);
    expect(sfx.playTableSfx('stone.place')).toBe(false);
    expect(audioLog.voices).toBe(before);
  });

  it('playCues 는 이벤트 하나의 소리들을 순서대로 울린다', async () => {
    const sfx = await fresh();
    sfx.playCues([{ cue: 'match.resign' }, { cue: 'match.lose', delaySec: 0.25 }]);
    const starts = audioLog.tones.map((t) => t.start);
    expect(Math.min(...starts)).toBeCloseTo(10, 5);
    expect(starts.some((s) => Math.abs(s - 10.25) < 1e-6)).toBe(true);
  });
});
