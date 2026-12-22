import { expect, test, type Page } from '@playwright/test';
import { fillBots } from './lobbyBots';

/**
 * 첫 화면부터 공개 게임판 전부까지 한 번에 — 게스트로 들어가 허브를 보고, 게임마다 방을 만들어 대기실에서 [＋ 봇 추가]로 정원까지(D-290)
 * → [N명으로 시작](D-174 — 방 종류 선택 없음)으로 판을 열어 게임판이 뜨는지(게임판은 따로 받는 조각이다 — D-141), 방장
 * ⋮ 메뉴의 "게임 종료"(D-135·D-186)로 끝내고 허브로 나온다. 게스트는 IP 당 발급 한도가 있어 한 번만 만든다.
 */
test.describe.configure({ mode: 'serial' });

let page: Page;

test.beforeAll(async ({ browser }) => {
  page = await browser.newPage();
});

test.afterAll(async () => {
  await page.close();
});

test('게스트로 바로 들어가면 허브가 보인다', async () => {
  await page.goto('/login');
  await page.getByRole('button', { name: '게스트로 바로 체험하기' }).click();

  await expect(page).toHaveURL(/\/games$/);
  await expect(page.getByRole('button', { name: '새 방 만들기' })).toBeVisible();

  // D-361 — 휴대폰 폭(360)에서도 위쪽 "게스트" 배지는 한 줄이다(긴 guest- 별명 알약 옆에서 "게스/트"로 깨졌다).
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 800 });
  const guestBadge = page.locator('header').getByText('게스트', { exact: true });
  expect((await guestBadge.boundingBox())!.height).toBeLessThan(30);
  if (viewport) await page.setViewportSize(viewport);

  // D-361 — 누르면 내려앉는 버튼의 위 끝(1px)을 눌러도 click 이 버튼에서 난다(내려앉은 자리에서 손을 떼 부모로 빠졌다).
  const howTo = page.getByRole('button', { name: '원카드 게임 방법' });
  await howTo.scrollIntoViewIfNeeded();
  const box = (await howTo.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + 1);
  await expect(page.getByRole('dialog')).toBeVisible();
  // '불러오는 중…' 창이 받은 설명 창으로 바뀌는 순간의 Esc 는 어느 쪽에도 닿지 않는다 — 다 받은 뒤에 누른다.
  await expect(page.locator('[role=dialog][aria-busy=true]')).toHaveCount(0);
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
});

// D-390 — 낮은 휴대폰 화면에서 목록 위쪽 게임이 화면 밖으로 나가 고를 수 없었다(목록 높이가 남은 자리보다 컸다).
test('낮은 휴대폰 화면에서도 게임 선택 목록이 화면 안에 있다', async () => {
  const viewport = page.viewportSize();
  await page.setViewportSize({ width: 360, height: 640 });
  await page.getByRole('button', { name: '새 방 만들기' }).click();
  await page.getByRole('dialog').getByRole('combobox', { name: '게임 선택' }).click();
  const list = (await page.getByRole('listbox').boundingBox())!;
  expect(list.y).toBeGreaterThanOrEqual(0);
  expect(list.y + list.height).toBeLessThanOrEqual(640);
  await page.getByRole('option').first().click();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeHidden();
  if (viewport) await page.setViewportSize(viewport);
});

const GAMES = [
  { id: 'ONE_CARD', name: '원카드', board: '.oc-table' },
  // D-207 — 표시 이름은 얏추(코드 이름 YACHT).
  { id: 'YACHT', name: '얏추', board: '.yt-table' },
  // D-190 — 오목(1:1 기본 정원 2 — 봇 하나를 채워 [2명으로 시작]).
  { id: 'OMOK', name: '오목', board: '.om-table' },
  // D-223 — 씨앗포(2~4인 — 봇 셋을 채워 [4명으로 시작]).
  { id: 'ARTILLERY', name: '씨앗포', board: '.ar-table' },
  { id: 'SKULL_KING', name: '스컬킹', board: '.sk-table' },
  { id: 'TICHU', name: '티츄', board: '.game-table-layout' },
  // D-214 — 구름항로 공개. 2~4인이라 봇 3으로 4명 판.
  { id: 'CLOUD_ROUTE', name: '구름항로', board: '.cr-table' },
  // D-281 — 담바둑 공개. 2~3인이라 봇 둘로 3명 판.
  { id: 'DAMBADUK', name: '담바둑', board: '.db-table' },
  // D-287 — 별자리 수판 공개. 1~4인이라 봇 3으로 4명 판(퍼즐은 준비 3초 뒤 열린다 — 게임판 틀은 바로 뜬다).
  { id: 'STAR_SQUARE', name: '별자리 수판', board: '.sq-table' },
  // D-330 — 낱말 온도 공개. 3~6인이라 봇 다섯으로 6명 판(첫 단계는 출제자의 낱말 고르기 — 게임판 틀은 바로 뜬다). 실시간 채점이 꺼진
  // 곳(CI·로컬 기본)에서도 봇은 유사도 표의 힌트만 써서 판이 돈다.
  { id: 'WORD_TEMP', name: '낱말 온도', board: '.wt-table' },
  // D-351 — 윷마당 공개. 2~4인이라 봇 셋으로 4명 판(첫 단계는 시작 카드 고르기 — 게임판 틀은 바로 뜬다).
  { id: 'YUT_MADANG', name: '윷마당', board: '.ym-table' },
] as const;

for (const game of GAMES) {
  test(`${game.name} — 대기실에서 봇으로 채워 시작하면 게임판이 뜨고, 게임 종료 뒤 허브로 나온다`, async () => {
    await page.goto('/games');
    await page.getByRole('button', { name: '새 방 만들기' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByRole('combobox', { name: '게임 선택' }).click();
    await page.getByRole('option', { name: game.name }).click();
    await dialog.getByRole('button', { name: '방 만들기' }).click();

    await expect(page).toHaveURL(/\/rooms\/[^/]+$/);
    await fillBots(page);
    await page.getByRole('button', { name: /명으로 시작$/ }).click();
    await expect(page.locator(game.board)).toBeVisible();

    // D-186 — 게임 종료·나가기는 머리 줄 ⋮ 메뉴 안에 있다.
    page.once('dialog', (d) => void d.accept());
    await page.getByRole('button', { name: '게임 메뉴' }).click();
    await page.getByRole('menuitem', { name: '게임 종료' }).click();
    await page.getByRole('button', { name: '게임 메뉴' }).click();
    await expect(page.getByRole('menuitem', { name: '나가기' })).toBeVisible();
    await expect(page.getByRole('menuitem', { name: '게임 종료' })).toHaveCount(0);

    // D-240 — 티츄도 끝난 판의 게임판을 유지한다. 결과 없이 끝났으니(강제 종료) 게임판 위 안내 + [나가기](D-375 공용 `GameEndedNote`).
    if (game.name === '티츄') {
      await page.keyboard.press('Escape');
      await expect(page.locator(game.board)).toBeVisible();
      await expect(page.getByText('게임이 종료되었습니다.')).toBeVisible();
      await page.locator('.game-end-note').getByRole('button', { name: '나가기' }).click();
    } else {
      await page.getByRole('menuitem', { name: '나가기' }).click();
    }
    await expect(page).toHaveURL(/\/games$/);
  });
}

/**
 * D-360 — 위 표는 손 목록이라, 서버가 새 게임을 공개(AVAILABLE)하고 여기 줄을 빠뜨리면 그 게임판은 아무도 점검하지 않는다. 게스트 토큰으로
 * 카탈로그(`GET /api/games`)를 불러 공개 게임 id 집합이 표와 같은지 본다 — 어긋나면 CI 가 빨개진다. 파일 맨 끝에 둔다 — serial 이라 앞에서
 * 실패하면 뒤가 건너뛰어지므로, 표가 어긋나도 위 게임판 점검은 모두 돈다(게스트는 IP 당 발급 한도가 있어 같은 게스트 토큰을 쓴다).
 */
test('서버 카탈로그의 공개 게임이 이 파일의 GAMES 표와 같다', async () => {
  const token = await page.evaluate(() => {
    const raw = localStorage.getItem('mirboard.auth');
    return raw ? (JSON.parse(raw) as { token?: string }).token ?? null : null;
  });
  expect(token, '게스트 토큰(localStorage mirboard.auth)').toBeTruthy();
  const res = await page.request.get('/api/games', { headers: { Authorization: `Bearer ${token}` } });
  expect(res.ok()).toBe(true);
  const { games } = (await res.json()) as { games: { id: string; status: string }[] };
  const available = games.filter((g) => g.status === 'AVAILABLE').map((g) => g.id);
  expect([...available].sort()).toEqual(GAMES.map((g) => g.id).sort());
});
