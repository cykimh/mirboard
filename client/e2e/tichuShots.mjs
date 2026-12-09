// D-387 — 티츄 게임판 스크린샷 도구(수동). 서버·클라를 띄워 둔 채:
//   SHOT_BASE_URL=http://localhost:5173 SHOT_THEME=light node client/e2e/tichuShots.mjs      (다크는 SHOT_THEME=dark, PC 는 SHOT_SIZE=pc)
// 게스트로 티츄 방을 만들어 봇 셋과 한 라운드를 하면서 장면마다 한 번씩 client/e2e/tichu-shots/ 에 찍는다:
// 01 딜(8장 — 그랜드 티츄 고르기) · 02 패 넘기기(빈 칸) · 03 카드를 고른 뒤(칸 강조) · 04 한 장 정한 뒤 · 05 받은 카드 창 ·
// 06 플레이 — 남의 차례(좌석 앞 표·앞서 나온 조합 줄) · 07 내 차례에 카드를 고른 화면(들린 카드) · 08 직전 트릭 한 줄이 뜬 화면.
// 찍을 때마다 가로 넘침을 재서 0 이 아니면 적는다.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.env.SHOT_BASE_URL ?? 'http://localhost:5173';
const theme = process.env.SHOT_THEME === 'dark' ? 'dark' : 'light';
const pc = process.env.SHOT_SIZE === 'pc';
const out = fileURLToPath(new URL('./tichu-shots/', import.meta.url));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const ctx = await browser.newContext(
  pc
    ? { viewport: { width: 1280, height: 860 }, deviceScaleFactor: 2, colorScheme: theme }
    : { viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: theme },
);
await ctx.addInitScript((t) => localStorage.setItem('mirboard.theme', t), theme);
const page = await ctx.newPage();
const taken = new Set();
const problems = [];

async function shot(name) {
  if (taken.has(name)) return;
  taken.add(name);
  await page.waitForTimeout(450);
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  if (overflow > 0) problems.push(`${name}: 가로 넘침 ${overflow}px`);
  await page.screenshot({ path: `${out}${name}-${pc ? 'pc' : 'm'}-${theme}.png`, fullPage: true });
  console.log('shot', name);
}

await page.goto(`${base}/login`);
await page.getByRole('button', { name: '게스트로 바로 체험하기' }).click();
await page.waitForURL(/\/games$/);
await page.getByRole('button', { name: '새 방 만들기' }).click();
const dialog = page.getByRole('dialog');
await dialog.getByRole('combobox', { name: '게임 선택' }).click();
await page.getByRole('option', { name: '티츄' }).click();
await dialog.getByRole('button', { name: '방 만들기' }).click();
await page.waitForURL(/\/rooms\/[^/]+$/);
const add = page.getByRole('button', { name: /봇 추가/ });
for (let i = 0; i < 3; i++) {
  await add.click();
  await page.waitForTimeout(500);
}
await page.getByRole('button', { name: '4명으로 시작' }).click();
await page.locator('.table-arena').waitFor();

const visible = (loc) => loc.first().isVisible().catch(() => false);
const deadline = Date.now() + 4 * 60_000;
while (Date.now() < deadline && !(taken.has('07-my-turn') && taken.has('08-last-trick'))) {
  // 받은 카드 창 — 4.5초 뒤 저절로 닫히므로 먼저 본다.
  if (await visible(page.locator('.pass-received-modal'))) {
    await shot('05-received');
    await page.locator('.pass-received-close').click().catch(() => {});
    continue;
  }
  // 딜 — 선언 없이 넘긴다.
  const next = page.getByRole('button', { name: /다음으로/ });
  if (await visible(next)) {
    await shot('01-dealing');
    await next.first().click().catch(() => {});
    await page.waitForTimeout(400);
    continue;
  }
  // 패 넘기기 — 손패 맨 앞 카드부터 왼쪽·파트너·오른쪽 칸에 한 장씩.
  const emptySlot = page.locator('button.pass-slot');
  if (await visible(emptySlot)) {
    await shot('02-passing');
    await page.locator('.my-hand .card-chip').first().click();
    await shot('03-passing-picked');
    await emptySlot.first().click();
    await shot('04-passing-one-set');
    continue;
  }
  // 플레이.
  if (await visible(page.locator('.table-center-trick'))) {
    if (await visible(page.locator('.tc-trail'))) await shot('06-playing-trail');
    if (await visible(page.locator('.tc-last-trick'))) await shot('08-last-trick');
    const play = page.locator('.seat-action-btn.play');
    const pass = page.locator('.seat-action-btn.pass');
    const myTurn = await visible(page.locator('.seat-s.turn'));
    if (myTurn) {
      // 가장 낮은 카드 한 장을 골라 본다 — 낼 수 있으면 내고, 아니면 패스(선이면 무엇이든 낼 수 있다).
      await page.locator('.my-hand .card-chip').first().click().catch(() => {});
      await shot('07-my-turn');
      if (await play.isEnabled().catch(() => false)) await play.click().catch(() => {});
      else {
        await page.locator('.my-hand .card-chip.selected').first().click().catch(() => {});
        if (await pass.isEnabled().catch(() => false)) await pass.click().catch(() => {});
      }
    }
  }
  // 소원·용 넘기기 창이 뜨면 가장 단순한 쪽으로 닫는다.
  const skipWish = page.getByRole('button', { name: '소원 없이 내기' });
  if (await visible(skipWish)) await skipWish.click().catch(() => {});
  const giveLeft = page.getByRole('dialog').getByRole('button', { name: /왼쪽/ });
  if (await visible(giveLeft)) await giveLeft.click().catch(() => {});
  await page.waitForTimeout(350);
}

await browser.close();
console.log(`찍은 장면 ${taken.size}개 → ${out}`);
if (problems.length > 0) {
  console.log(problems.join('\n'));
  process.exitCode = 1;
}
