/**
 * D-388 — 가입 직후 첫 메인에서 한 번 뜨는 "시그니처 사운드 녹음하기" 창의 기억(이 브라우저·이 계정). 가입이 끝나면 `pending`, 창을 닫거나
 * 저장하면 `done` — 그 뒤로는 다시 뜨지 않는다(프로필에서 언제든 녹음). 저장소를 못 쓰면 뜨지 않는다.
 */
const keyOf = (userId: number) => `mirboard.signature.prompt.${userId}`;

export function markSignaturePromptPending(userId: number): void {
  try {
    window.localStorage.setItem(keyOf(userId), 'pending');
  } catch {
    // 저장소를 못 쓰면 창을 띄우지 않는다.
  }
}

export function isSignaturePromptPending(userId: number): boolean {
  try {
    return window.localStorage.getItem(keyOf(userId)) === 'pending';
  } catch {
    return false;
  }
}

export function markSignaturePromptDone(userId: number): void {
  try {
    window.localStorage.setItem(keyOf(userId), 'done');
  } catch {
    // 무시.
  }
}
