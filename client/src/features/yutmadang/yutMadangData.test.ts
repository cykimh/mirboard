/* eslint-disable @typescript-eslint/ban-ts-comment */
// @ts-ignore — 클라 tsconfig 에 @types/node 가 없다. vitest 는 Node 에서 돌아 런타임은 안전하다(voiceClips.test 와 같은 패턴).
import { existsSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { YutCard, YutCardGroup } from '@/types/yutmadang';
import { CARD_INFO, GROUP_LABEL } from './yutMadangData';

/**
 * D-379 — 남의 손은 서버가 보낸 갈래(`Card.Group`)로 그린다. 서버 카드 표의 갈래와 클라 `CARD_INFO[c].group` 이 어긋나면
 * 내 카드에 적힌 갈래와 남이 보는 갈래가 다르다 — 서버 원문과 대조한다(클라 단독 체크아웃이면 건너뜀).
 */
describe('윷마당 카드 갈래 — 서버 Card.Group 과 대조 (D-379)', () => {
  const here = (relative: string) => new URL(relative, import.meta.url);
  const javaFile = here('../../../../server/src/main/java/com/mirboard/domain/game/yutmadang/card/Card.java');
  const exists = (existsSync as unknown as (p: URL) => boolean)(javaFile);

  it.skipIf(!exists)('16장 모두 같은 갈래', () => {
    const source = (readFileSync as unknown as (p: URL, enc: string) => string)(javaFile, 'utf-8');
    const rows = [...source.matchAll(/^\s+([A-Z]+)\("[^"]+", Rarity\.\w+, Timing\.\w+, Group\.(\w+)\)/gm)];
    expect(rows).toHaveLength(Object.keys(CARD_INFO).length);
    for (const [, id, group] of rows) {
      expect(CARD_INFO[id as YutCard].group, id).toBe(GROUP_LABEL[group as YutCardGroup]);
    }
  });
});
