/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다
// (styles/cssSources.ts 와 같은 패턴).
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { GAME_TUTORIAL_LOADERS, hasTutorial, loadTutorial, loadedTutorial } from './gameTutorials';
import { TICHU_TUTORIAL } from '@/features/tichu/tutorial/tichuTutorial';
import { SKULL_KING_TUTORIAL } from '@/features/skullking/tutorial/skullkingTutorial';
import { ONE_CARD_TUTORIAL } from '@/features/onecard/tutorial/onecardTutorial';
import { YACHT_TUTORIAL } from '@/features/yacht/tutorial/yachtTutorial';
import { CLOUD_ROUTE_TUTORIAL } from '@/features/cloudroute/tutorial/cloudrouteTutorial';

/**
 * D-121 → D-363 — 튜토리얼 레지스트리. 클라에서 "튜토리얼용 게임 id" 를 아는 곳은 여기 하나뿐이다. 값은 게임마다 따로 받는
 * 로더라(튜토리얼 단계가 게임판 부품을 끌고 온다) 첫 화면 번들에 게임 코드가 들어가지 않는다. 허브·대기실은 동기 `hasTutorial` 과
 * `LazyTutorialDialog` 만 보고 게임 폴더를 직접 import 하지 않는다.
 */

function readSource(relative: string): string {
  const read = readFileSync as unknown as (p: URL, enc: string) => string;
  return read(new URL(relative, import.meta.url), 'utf-8');
}

describe('hasTutorial', () => {
  it('등록된 게임 id 면 true', () => {
    for (const id of ['TICHU', 'SKULL_KING', 'ONE_CARD', 'YACHT', 'CLOUD_ROUTE']) expect(hasTutorial(id), id).toBe(true);
  });

  it('대소문자를 정규화한다 (loadGame 과 같은 규약)', () => {
    expect(hasTutorial('tichu')).toBe(true);
    expect(hasTutorial('one_card')).toBe(true);
  });

  it('미등록 id·null·undefined 는 false — 버튼이 안 뜰 뿐 깨지지 않는다', () => {
    expect(hasTutorial('COMING_SOON')).toBe(false);
    expect(hasTutorial(null)).toBe(false);
    expect(hasTutorial(undefined)).toBe(false);
    expect(hasTutorial('')).toBe(false);
  });

  it('Object 프로토타입 키에 속지 않는다', () => {
    expect(hasTutorial('constructor')).toBe(false);
    expect(hasTutorial('toString')).toBe(false);
  });
});

describe('loadTutorial', () => {
  it('게임 id 로 그 게임의 튜토리얼을 받는다', async () => {
    await expect(loadTutorial('TICHU')).resolves.toBe(TICHU_TUTORIAL);
    await expect(loadTutorial('SKULL_KING')).resolves.toBe(SKULL_KING_TUTORIAL);
    await expect(loadTutorial('ONE_CARD')).resolves.toBe(ONE_CARD_TUTORIAL);
    await expect(loadTutorial('YACHT')).resolves.toBe(YACHT_TUTORIAL);
    await expect(loadTutorial('CLOUD_ROUTE')).resolves.toBe(CLOUD_ROUTE_TUTORIAL);
  });

  it('대소문자를 정규화한다', async () => {
    await expect(loadTutorial('skull_king')).resolves.toBe(SKULL_KING_TUTORIAL);
  });

  it('미등록 id·프로토타입 키·빈 값은 undefined 로 끝난다(던지지 않는다)', async () => {
    await expect(loadTutorial('COMING_SOON')).resolves.toBeUndefined();
    await expect(loadTutorial('constructor')).resolves.toBeUndefined();
    await expect(loadTutorial(null)).resolves.toBeUndefined();
    await expect(loadTutorial(undefined)).resolves.toBeUndefined();
  });

  it('한 번 받으면 loadedTutorial 이 기다리지 않고 바로 돌려준다 — 미리 받은 대기실은 "불러오는 중"을 거치지 않는다', async () => {
    await loadTutorial('one_card');
    expect(loadedTutorial('ONE_CARD')).toBe(ONE_CARD_TUTORIAL);
    expect(loadedTutorial('one_card')).toBe(ONE_CARD_TUTORIAL);
    expect(loadedTutorial('COMING_SOON')).toBeUndefined();
    expect(loadedTutorial(null)).toBeUndefined();
  });
});

describe('GAME_TUTORIAL_LOADERS', () => {
  const loadAll = () => Promise.all(Object.keys(GAME_TUTORIAL_LOADERS).map((id) => loadTutorial(id)));

  it('모든 로더가 튜토리얼을 돌려준다', async () => {
    const all = await loadAll();
    expect(all.length).toBeGreaterThanOrEqual(10);
    for (const t of all) expect(t).toBeDefined();
  });

  it('모든 seenKey 가 고유하다 — 한 게임을 본 기록이 다른 게임 노출을 막으면 안 된다', async () => {
    const keys = (await loadAll()).map((t) => t!.seenKey);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('티츄는 레거시 키를 그대로 쓴다 — 이미 본 사람에게 다시 띄우지 않는다', () => {
    expect(TICHU_TUTORIAL.seenKey).toBe('mirboard.tutorial.seen.v1');
  });

  it('모든 튜토리얼이 단계와 접근성 설명을 갖는다', async () => {
    for (const t of await loadAll()) {
      expect(t!.steps.length).toBeGreaterThan(0);
      expect(t!.description.trim()).not.toBe('');
    }
  });
});

describe('D-363 — 튜토리얼은 지연 로딩으로만 (첫 화면에 게임 코드 0)', () => {
  const source = readSource('./gameTutorials.ts');
  /** 번들에 남는 정적 import(`import type` 은 번들에 없어 뺀다)의 경로. */
  const staticValueImports = [...source.matchAll(/^import (?!type\b)[^;]*?from '([^']+)';/gm)].map((m) => m[1]);

  it('gameTutorials 는 게임 폴더를 정적으로 import 하지 않는다', () => {
    const toGames = staticValueImports.filter((spec) => spec.startsWith('@/features/') || spec.startsWith('../'));
    expect(toGames).toEqual([]);
  });

  it('등록은 게임마다 한 줄 — 게임 id → 그 게임 tutorial 폴더의 동적 import', () => {
    const lines = [...source.matchAll(/^ {2}([A-Z_]+): \(\) => import\('@\/features\/([a-z]+)\/tutorial\/\w+'\)\.then\(/gm)];
    expect(lines.map((m) => m[1]).sort()).toEqual(Object.keys(GAME_TUTORIAL_LOADERS).sort());
  });
});

describe('게임 중립 페이지는 게임 튜토리얼 폴더를 직접 import 하지 않는다', () => {
  it.each(['../../pages/GameHubPage.tsx', '../../pages/RoomPage.tsx'])('%s', (path) => {
    const source = readSource(path);
    // features/tutorial(게임 중립)은 되고, features/<게임>/tutorial 은 안 된다.
    expect(source).not.toMatch(/features\/(?!tutorial\/)[a-z]+\/tutorial/);
  });
});
