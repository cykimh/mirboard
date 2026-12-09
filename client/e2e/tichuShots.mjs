// D-387 — 티츄 게임판 스크린샷 도구(수동). 서버·클라를 띄워 둔 채:
//   SHOT_BASE_URL=http://localhost:5173 SHOT_THEME=light node client/e2e/tichuShots.mjs      (다크는 SHOT_THEME=dark, PC 는 SHOT_SIZE=pc)
// 게스트로 티츄 방을 만들어 봇 셋과 한 라운드를 하면서 장면마다 한 번씩 client/e2e/tichu-shots/ 에 찍는다:
// 01 딜(8장 — 그랜드 티츄 고르기) · 02 패 넘기기(빈 칸) · 03 카드를 고른 뒤(칸 강조) · 04 한 장 정한 뒤 · 05 받은 카드 창 ·
// 06 플레이 — 남의 차례(좌석 앞 표·앞서 나온 조합 줄) · 07 내 차례에 카드를 고른 화면(들린 카드) · 08 직전 트릭 한 줄이 뜬 화면.
// 09 소원이 걸린 화면(쟁반 머리 줄의 소원 패 — 마작을 내가 냈을 때만).
// 찍을 때마다 가로 넘침을 재서 0 이 아니면 적는다. 플레이 장면은 가운데 쟁반이 좌석(명패·아바타·장수·좌석 앞 표)·점수판·직전 트릭과
// 겹치는지도 잰다 — 지금 폭과, 쟁반을 폭 상한까지 넓힌 폭(긴 스트레이트) 둘 다. 좌석 앞 표가 판 밖으로 나가도 적는다.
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
  const overlaps = await page.evaluate(() => {
    const tray = document.querySelector('.table-center-trick');
    const arena = document.querySelector('.table-arena');
    if (!tray || !arena) return [];
    const found = [];
    const hit = (a, b) => a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5;
    const others = [...arena.querySelectorAll('.seat .seat-team, .seat .seat-avatar, .seat .seat-cardstack-count, .seat .tc-seat-play, .scoreboard, .tc-last-trick')];
    const measure = (label) => {
      const t = tray.getBoundingClientRect();
      for (const el of others) {
        if (hit(t, el.getBoundingClientRect())) found.push(`${label} 쟁반이 ${el.className.toString().trim().split(/\s+/).slice(0, 2).join('.')} 와 겹침`);
      }
    };
    measure('지금 폭:');
    tray.style.width = '9999px';
    measure('폭 상한:');
    tray.style.width = '';
    const a = arena.getBoundingClientRect();
    for (const el of arena.querySelectorAll('.tc-seat-play')) {
      const r = el.getBoundingClientRect();
      if (r.left < a.left || r.right > a.right || r.top < a.top || r.bottom > a.bottom) found.push('좌석 앞 표가 판 밖으로 나감');
    }
    const me = arena.querySelector('.seat-s');
    if (me) {
      const m = me.getBoundingClientRect();
      for (const el of document.querySelectorAll('.seat-action-btn')) {
        if (hit(m, el.getBoundingClientRect())) found.push('내 좌석이 버튼과 겹침');
      }
    }
    return found;
  });
  for (const o of overlaps) problems.push(`${name}: ${o}`);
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
    if (await visible(page.locator('.tc-wish-tile'))) await shot('09-wish');
    const play = page.locator('.seat-action-btn.play');
    const pass = page.locator('.seat-action-btn.pass');
    const myTurn = await visible(page.locator('.seat-s.turn'));
    if (myTurn) {
      // 가장 낮은 카드 한 장을 골라 본다 — 낼 수 있으면 내고, 아니면 패스(선이면 무엇이든 낼 수 있다).
      // 휴대폰은 손패가 겹쳐 있어 카드 한가운데가 옆 카드에 가린다 — 보이는 왼쪽 띠를 누른다.
      await page.locator('.my-hand .card-chip').first().click({ position: { x: 8, y: 30 } }).catch(() => {});
      await shot('07-my-turn');
      if (await play.isEnabled().catch(() => false)) await play.click().catch(() => {});
      else {
        await page.locator('.my-hand .card-chip.selected').first().click({ position: { x: 8, y: 30 } }).catch(() => {});
        if (await pass.isEnabled().catch(() => false)) await pass.click().catch(() => {});
      }
    }
  }
  // 소원·용 넘기기 창이 뜨면 가장 단순한 쪽으로 닫는다.
  // 소원은 A 로 건다(쟁반 머리 줄의 소원 패를 찍으려고).
  const wishA = page.getByRole('dialog').getByRole('button', { name: 'A', exact: true });
  if (await visible(wishA)) {
    await wishA.click().catch(() => {});
    await page.getByRole('dialog').getByRole('button', { name: /소원/ }).last().click().catch(() => {});
  }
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
