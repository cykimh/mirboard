import { describe, expect, it } from 'vitest';
import {
  SUPPORT_COMPLETED_KEY,
  SUPPORT_MIN_MATCHES,
  SUPPORT_SNOOZE_KEY,
  SUPPORT_SNOOZE_MS,
  recordCompletedMatch,
  snoozeSupport,
  supportCardDue,
  type SupportStorage,
} from './supportPrompt';

/** 메모리 저장소 — `failRead`·`failWrite` 로 막힌 저장소(사이트 데이터 막음·용량 초과)를, `dropWrites` 로 조용히 버리는 저장소를 흉내 낸다. */
function memory(opts: { failRead?: boolean; failWrite?: boolean; dropWrites?: boolean } = {}) {
  const map = new Map<string, string>();
  const storage: SupportStorage = {
    getItem: (k) => {
      if (opts.failRead) throw new Error('SecurityError');
      return map.get(k) ?? null;
    },
    setItem: (k, v) => {
      if (opts.failWrite) throw new Error('QuotaExceededError');
      if (!opts.dropWrites) map.set(k, v);
    },
  };
  return { storage, map };
}

const NOW = Date.UTC(2026, 11, 3, 12);
const DAY = 24 * 60 * 60 * 1000;

describe('supportPrompt — 대기실 후원 카드 판단 (D-368)', () => {
  it('숨김 기간은 14일, 문턱은 3판', () => {
    expect(SUPPORT_SNOOZE_MS).toBe(14 * DAY);
    expect(SUPPORT_MIN_MATCHES).toBe(3);
    expect(SUPPORT_COMPLETED_KEY.startsWith('mirboard.support.')).toBe(true);
    expect(SUPPORT_SNOOZE_KEY.startsWith('mirboard.support.')).toBe(true);
  });

  it('3판 미만이면 보이지 않고, 3판째부터 보인다', () => {
    const { storage, map } = memory();
    expect(recordCompletedMatch(storage, NOW)).toBe(false);
    expect(recordCompletedMatch(storage, NOW)).toBe(false);
    expect(recordCompletedMatch(storage, NOW)).toBe(true);
    expect(map.get(SUPPORT_COMPLETED_KEY)).toBe('3');
    expect(recordCompletedMatch(storage, NOW)).toBe(true);
  });

  it('[다음에]·창 열기 뒤 14일 동안은 숨기고, 지나면 다시 보인다', () => {
    const { storage, map } = memory();
    map.set(SUPPORT_COMPLETED_KEY, '5');
    snoozeSupport(storage, NOW);
    expect(map.get(SUPPORT_SNOOZE_KEY)).toBe(String(NOW + 14 * DAY));

    expect(recordCompletedMatch(storage, NOW + DAY)).toBe(false);
    expect(recordCompletedMatch(storage, NOW + 14 * DAY - 1)).toBe(false);
    expect(recordCompletedMatch(storage, NOW + 14 * DAY)).toBe(true);
    // 숨긴 동안에도 판 수는 센다.
    expect(map.get(SUPPORT_COMPLETED_KEY)).toBe('8');
  });

  it('저장소를 못 읽거나 못 쓰면 보이지 않는다(매 판 조르지 않게)', () => {
    for (const blocked of [memory({ failRead: true }), memory({ failWrite: true }), memory({ dropWrites: true })]) {
      for (let i = 0; i < 5; i++) expect(recordCompletedMatch(blocked.storage, NOW)).toBe(false);
    }
    expect(recordCompletedMatch(null, NOW)).toBe(false);
    // 숨김을 못 써도 던지지 않는다.
    expect(() => snoozeSupport(memory({ failWrite: true }).storage, NOW)).not.toThrow();
    expect(() => snoozeSupport(null, NOW)).not.toThrow();
  });

  it('깨진 저장값은 0 으로 본다', () => {
    const { storage, map } = memory();
    map.set(SUPPORT_COMPLETED_KEY, 'abc');
    map.set(SUPPORT_SNOOZE_KEY, 'xyz');
    expect(recordCompletedMatch(storage, NOW)).toBe(false);
    expect(map.get(SUPPORT_COMPLETED_KEY)).toBe('1');
    map.set(SUPPORT_COMPLETED_KEY, '2');
    expect(recordCompletedMatch(storage, NOW)).toBe(true);
  });

  it('supportCardDue — 판 수·숨김 기한만 본다', () => {
    expect(supportCardDue(2, 0, NOW)).toBe(false);
    expect(supportCardDue(3, 0, NOW)).toBe(true);
    expect(supportCardDue(3, NOW + 1, NOW)).toBe(false);
    expect(supportCardDue(3, NOW, NOW)).toBe(true);
  });
});
