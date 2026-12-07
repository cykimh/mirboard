// D-350 — 윷마당 휴대폰(390×844) 스크린샷 도구(수동). 서버·클라를 띄워 둔 채(공개 전 브랜치면 서버에 MIRBOARD_YUTMADANG_STATUS=AVAILABLE):
//   SHOT_BASE_URL=http://localhost:5173 SHOT_THEME=light node client/e2e/yutmadangShots.mjs   (다크는 SHOT_THEME=dark)
// 게스트로 윷마당 방을 만들어 봇 셋과 한 판을 끝까지 하면서 장면마다 한 번씩 client/e2e/yutmadang-shots/ 에 찍는다:
// 01 시작 카드 고르기 · 02 내 차례(던지기 전) · 03 결과가 나온 뒤 말을 고른 화면(도착 표시) · 04 남의 차례 · 05 복 칸 고르기 · 06 카드 대상 고르기 ·
// 07 판 끝 결과. 카드는 쓸 수 있으면 한 번 써 본다(대상 화면을 찍으려고). 찍을 때마다 가로 넘침을 재서 0 이 아니면 적는다.
import { chromium } from '@playwright/test';
import { mkdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const base = process.env.SHOT_BASE_URL ?? 'http://localhost:5173';
const theme = process.env.SHOT_THEME === 'dark' ? 'dark' : 'light';
const out = fileURLToPath(new URL('./yutmadang-shots/', import.meta.url));
mkdirSync(out, { recursive: true });

const browser = await chromium.launch({ channel: process.env.CI ? undefined : 'chrome' });
const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true, colorScheme: theme });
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
  await page.screenshot({ path: `${out}${name}-${theme}.png`, fullPage: true });
  console.log('shot', name);
}

await page.goto(`${base}/login`);
await page.getByRole('button', { name: '게스트로 바로 체험하기' }).click();
await page.waitForURL(/\/games$/);
await page.getByRole('button', { name: '새 방 만들기' }).click();
const dialog = page.getByRole('dialog');
await dialog.getByRole('combobox', { name: '게임 선택' }).click();
await page.getByRole('option', { name: '윷마당' }).click();
await dialog.getByRole('button', { name: '방 만들기' }).click();
await page.waitForURL(/\/rooms\/[^/]+$/);
const add = page.getByRole('button', { name: /봇 추가/ });
for (let i = 0; i < 3; i++) {
  await add.click();
  await page.waitForTimeout(500);
}
await page.getByRole('button', { name: '4명으로 시작' }).click();
await page.locator('.ym-table').waitFor();

let usedCard = false;
const deadline = Date.now() + 8 * 60_000;
while (Date.now() < deadline) {
  if (await page.getByRole('region', { name: '판 결과' }).isVisible()) {
    await shot('07-end');
    break;
  }
  const draft = page.getByRole('dialog', { name: '시작 카드 고르기' });
  if (await draft.isVisible()) {
    await shot('01-draft');
    await draft.locator('.ym-card').first().click({ timeout: 3000 }).catch(() => {});
    continue;
  }
  const bok = page.getByRole('dialog', { name: '복 칸 카드 고르기' });
  if (await bok.isVisible()) {
    await shot('05-bok');
    await bok.locator('.ym-card').first().click().catch(() => {});
    await page.waitForTimeout(200);
    if (await bok.isVisible()) await bok.locator('.ym-card').first().click().catch(() => {});
    continue;
  }
  const ogok = page.getByRole('dialog', { name: '오곡밥 — 결과 고르기' });
  if (await ogok.isVisible()) {
    await shot('05b-ogokbap');
    await ogok.locator('.ym-choice').first().click({ timeout: 3000 }).catch(() => {});
    continue;
  }
  const status = (await page.locator('.ym-status').textContent()) ?? '';
  // D-377 — [던지기]는 늘 보인다(던질 수 없으면 aria-disabled). 던질 수 있는 것만 누른다.
  const throwBtn = page.locator('.ym-throw-main:not([aria-disabled="true"])');
  if (await throwBtn.isVisible()) {
    await shot('02-my-turn');
    const usable = page.locator('.ym-hand .ym-card-usable');
    if (!usedCard && (await usable.count()) > 0) {
      usedCard = true;
      await usable.first().click({ timeout: 3000 }).catch(() => {});
      // D-379 — 카드를 누르면 설명 창, [쓰기]로 쓴다
      const sheet = page.locator('.ym-card-sheet');
      if (await sheet.isVisible().catch(() => false)) {
        await shot('06a-card-detail');
        const use = sheet.getByRole('button', { name: '쓰기' });
        if (await use.isEnabled().catch(() => false)) await use.click().catch(() => {});
        else await sheet.getByRole('button', { name: '닫기' }).click().catch(() => {});
      }
      await page.waitForTimeout(300);
      if ((await page.locator('.ym-stack-pickable, .ym-mark, .ym-target-seat').count()) > 0) {
        await shot('06-card-target');
        const target = page.locator('.ym-mark, .ym-stack-pickable, .ym-target-seat').first();
        await target.click().catch(() => {});
      }
      continue;
    }
    await throwBtn.click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(300);
    continue;
  }
  if (status.startsWith('옮길 말')) {
    const stack = page.locator('.ym-stack-pickable').first();
    if (await stack.isVisible()) await stack.click({ timeout: 3000 }).catch(() => {});
    else await page.getByRole('button', { name: /새 말 내기/ }).click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(200);
    await shot('03-marks');
    continue;
  }
  if (status.startsWith('갈 곳')) {
    await page.locator('.ym-mark').first().click({ timeout: 3000 }).catch(() => {});
    await page.waitForTimeout(200);
    continue;
  }
  if (status.includes('차례') && !status.startsWith('내')) await shot('04-others');
  await page.waitForTimeout(300);
}
await browser.close();
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
