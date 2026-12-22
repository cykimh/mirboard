import { expect, test, type Page } from '@playwright/test';
import { fillBots } from './lobbyBots';

/**
 * 윷마당 한 판(D-350 — S3 완료 기준). 게스트로 들어가 윷마당 방을 만들고 [＋ 봇 추가]로 정원까지 → [4명으로 시작], 판이 끝날 때까지
 * 화면으로만 둔다 — 시작 카드(첫 장), [던지기], 말(또는 멍석 구석의 대기 말 — D-378) → 판의 첫 도착 표시, 복 칸은 [안 받기], 오곡밥은 첫 결과. 카드는 쓰지
 * 않는다(배선 점검이지 실력 점검이 아니다). 끝나면 결과 카드와 [대기실로].
 *
 * <p>한 판이 약 1분이라 선택 실행이다 — `E2E_YUTMADANG=1` 일 때만(게임판이 뜨는지는 `practice.e2e.ts` 가 늘 본다, D-351). 다른 스택은
 * `E2E_BASE_URL`(공개 전 브랜치라면 서버를 `MIRBOARD_YUTMADANG_STATUS=AVAILABLE` 로 띄운다).
 */
test.skip(process.env.E2E_YUTMADANG !== '1', '한 판이 길어 E2E_YUTMADANG=1 일 때만');
test.describe.configure({ mode: 'serial', timeout: 420_000 });

async function step(page: Page): Promise<boolean> {
  const quick = { timeout: 5_000 };
  const draft = page.getByRole('dialog', { name: '시작 카드 고르기' });
  if (await draft.isVisible()) {
    await draft.locator('.ym-card').first().click(quick);
    return true;
  }
  const bok = page.getByRole('dialog', { name: '복 칸 카드 고르기' });
  if (await bok.isVisible()) {
    await bok.getByRole('button', { name: '안 받기' }).click(quick);
    return true;
  }
  const ogok = page.getByRole('dialog', { name: '오곡밥 — 결과 고르기' });
  if (await ogok.isVisible()) {
    await ogok.locator('.ym-choice').first().click(quick);
    return true;
  }
  // D-377 — [던지기]는 늘 보인다(던질 수 없으면 aria-disabled). 던질 수 있는 것만 누른다.
  const throwBtn = page.locator('.ym-throw-main:not([aria-disabled="true"])');
  if (await throwBtn.isVisible()) {
    await throwBtn.click(quick);
    return true;
  }
  const status = (await page.locator('.ym-status').textContent()) ?? '';
  if (status.startsWith('옮길 말')) {
    const newPiece = page.getByRole('button', { name: /새 말 내기/ });
    const stack = page.locator('.ym-stack-pickable').first();
    if (await stack.isVisible()) await stack.click(quick);
    else await newPiece.click(quick);
    return true;
  }
  if (status.startsWith('갈 곳')) {
    await page.locator('.ym-mark').first().click(quick);
    return true;
  }
  return false;
}

test('윷마당 — 봇 셋과 한 판을 끝까지 두고 대기실로 돌아온다', async ({ page }, testInfo) => {
  await page.goto('/login');
  await page.getByRole('button', { name: '게스트로 바로 체험하기' }).click();
  await expect(page).toHaveURL(/\/games$/);

  await page.getByRole('button', { name: '새 방 만들기' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByRole('combobox', { name: '게임 선택' }).click();
  await page.getByRole('option', { name: '윷마당' }).click();
  await dialog.getByRole('button', { name: '방 만들기' }).click();
  await expect(page).toHaveURL(/\/rooms\/[^/]+$/);

  await fillBots(page);
  await page.getByRole('button', { name: '4명으로 시작' }).click();
  await expect(page.locator('.ym-table')).toBeVisible();
  await expect(page.getByRole('dialog', { name: '시작 카드 고르기' })).toBeVisible({ timeout: 10_000 });

  // D-395 — 휴대폰은 주소창을 뺀 실제 높이(390×664)에서도 한 화면이다. 판 내내 가장 컸던 문서 높이를 본다.
  const phone = testInfo.project.name === 'phone';
  if (phone) await page.setViewportSize({ width: 390, height: 664 });
  let tallest = 0;
  let myThrows = 0;

  const result = page.getByRole('region', { name: '판 결과' });
  let acts = 0;
  for (let i = 0; i < 2_000 && !(await result.isVisible()); i++) {
    if (phone) {
      tallest = Math.max(tallest, await page.evaluate(() => document.documentElement.scrollHeight));
      if (await page.locator('.ym-throw-main:not([aria-disabled="true"])').isVisible()) myThrows++;
    }
    if (await step(page)) {
      acts++;
      await page.waitForTimeout(120);
    } else {
      await page.waitForTimeout(250);
    }
  }
  await expect(result).toBeVisible();
  expect(acts).toBeGreaterThan(5);
  if (phone) {
    expect(myThrows, '내 차례 화면을 한 번은 쟀다').toBeGreaterThan(0);
    expect(tallest, '휴대폰 390×664 에서 세로 스크롤이 없다').toBeLessThanOrEqual(664);
  }
  await result.getByRole('button', { name: '대기실로' }).click();
  await expect(page.getByRole('button', { name: /봇 추가/ })).toBeVisible();
});
