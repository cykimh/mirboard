/**
 * D-368 — 대기실 후원 카드를 언제 보일지. 판단은 아래 순수 함수, 저장은 이 브라우저의 `localStorage`(서버로 보내지 않는다 — 누가
 * 보았는지·눌렀는지 기록하지 않는다).
 *
 * - 이 브라우저에서 **끝까지 마친 판**(앉아서 한 판, D-153 대기실 복귀)이 {@link SUPPORT_MIN_MATCHES}판째부터 보인다.
 * - [다음에]로 닫거나 후원 창을 열면 {@link SUPPORT_SNOOZE_MS}(14일) 동안 숨긴다.
 * - 저장소를 못 읽거나 못 쓰면 보이지 않는다 — 셀 수도 숨길 수도 없으니 매 판 조르게 된다.
 */

/** 끝까지 마친 판 수. */
export const SUPPORT_COMPLETED_KEY = 'mirboard.support.completedMatches';
/** 이 시각(ms)까지 카드를 숨긴다. */
export const SUPPORT_SNOOZE_KEY = 'mirboard.support.snoozedUntil';

export const SUPPORT_MIN_MATCHES = 3;
export const SUPPORT_SNOOZE_MS = 14 * 24 * 60 * 60 * 1000;

/** 판단에 쓰는 저장소 — 테스트는 가짜를 넘긴다. */
export type SupportStorage = Pick<Storage, 'getItem' | 'setItem'>;

/** 저장값 → 0 이상의 정수. 없거나 깨진 값은 0. */
function readNumber(raw: string | null): number {
  const n = raw === null ? NaN : Number(raw);
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : 0;
}

/** 카드를 보일 때인가 — 마친 판이 {@link SUPPORT_MIN_MATCHES} 이상이고 숨김 기한이 지났다. */
export function supportCardDue(completed: number, snoozedUntil: number, now: number): boolean {
  return completed >= SUPPORT_MIN_MATCHES && now >= snoozedUntil;
}

/**
 * 판 하나를 끝까지 마쳤다 — 수를 하나 올리고, 대기실 카드를 보일지 돌려준다. 저장소가 없거나 읽기·쓰기가 실패하면(써지지 않은 것도)
 * `false`.
 */
export function recordCompletedMatch(storage: SupportStorage | null, now: number): boolean {
  if (!storage) return false;
  try {
    const next = String(readNumber(storage.getItem(SUPPORT_COMPLETED_KEY)) + 1);
    storage.setItem(SUPPORT_COMPLETED_KEY, next);
    // 던지지 않고 버리는 저장소도 있다 — 다시 읽어 써졌는지 본다.
    if (storage.getItem(SUPPORT_COMPLETED_KEY) !== next) return false;
    return supportCardDue(Number(next), readNumber(storage.getItem(SUPPORT_SNOOZE_KEY)), now);
  } catch {
    return false;
  }
}

/** [다음에]·후원 창 열기 — {@link SUPPORT_SNOOZE_MS} 동안 숨긴다. 못 쓰면 조용히 넘긴다(그때는 다음 판에도 카드가 뜨지 않는다). */
export function snoozeSupport(storage: SupportStorage | null, now: number): void {
  if (!storage) return;
  try {
    storage.setItem(SUPPORT_SNOOZE_KEY, String(now + SUPPORT_SNOOZE_MS));
  } catch {
    // 저장소를 못 쓴다.
  }
}

/** 이 브라우저의 `localStorage` — 접근만으로 던지는 환경(쿠키·사이트 데이터 막음)은 `null`. */
export function browserSupportStorage(): SupportStorage | null {
  try {
    return window.localStorage ?? null;
  } catch {
    return null;
  }
}
