import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DiceTray, ROLL_DIE_MS, ROLL_STAGGER_MS } from './DiceTray';
import {
  REST_SHIFT_PX,
  REST_TILT_DEG,
  THROW_PATTERNS,
  restPose,
  restVars,
  throwPlan,
  throwSeed,
  throwVars,
} from './diceThrow';
import { responsiveCssSource, yachtCssSource } from '@/styles/cssSources';
import type { Dice, Held } from '@/types/yacht';

/** 굴림 여러 개 — 눈·고정·굴림 수를 돌려 가며. */
function someRolls(count: number) {
  const rolls: { dice: Dice; held: Held; rolls: number }[] = [];
  for (let k = 0; k < count; k++) {
    const dice = Array.from({ length: 5 }, (_, i) => ((k * 7 + i * 3 + Math.floor(k / 5)) % 6) + 1) as Dice;
    const held = Array.from({ length: 5 }, (_, i) => ((k >> i) & 1) === 1 && i % 2 === 0) as Held;
    rolls.push({ dice, held, rolls: (k % 3) + 1 });
  }
  return rolls;
}

describe('D-380 — 굴림 장면(diceThrow)', () => {
  afterEach(() => vi.restoreAllMocks());

  it('같은 굴림 → 같은 장면(시드·패턴·주사위마다 값 모두), Math.random 을 쓰지 않는다', () => {
    const random = vi.spyOn(Math, 'random');
    const dice = [3, 3, 5, 1, 6];
    const held = [false, true, false, false, true];
    const a = throwPlan(throwSeed(dice, held, 2));
    const b = throwPlan(throwSeed([...dice], [...held], 2));
    expect(b).toEqual(a);
    expect(a.dice.map(throwVars)).toEqual(b.dice.map(throwVars));
    expect(random).not.toHaveBeenCalled();
  });

  it('시드는 눈·고정·굴림 수가 하나라도 다르면 달라진다', () => {
    const base = throwSeed([1, 2, 3, 4, 5], [false, false, false, false, false], 1);
    expect(throwSeed([1, 2, 3, 4, 6], [false, false, false, false, false], 1)).not.toBe(base);
    expect(throwSeed([1, 2, 3, 4, 5], [true, false, false, false, false], 1)).not.toBe(base);
    expect(throwSeed([1, 2, 3, 4, 5], [false, false, false, false, false], 2)).not.toBe(base);
  });

  it('서로 다른 굴림 여러 개 → 패턴 여섯 가지·컵 양쪽이 모두 나온다', () => {
    const plans = someRolls(300).map((r) => throwPlan(throwSeed(r.dice, r.held, r.rolls)));
    expect(new Set(plans.map((p) => p.pattern))).toEqual(new Set(THROW_PATTERNS));
    expect(new Set(plans.map((p) => p.side))).toEqual(new Set(['left', 'right']));
    expect(THROW_PATTERNS.length).toBeGreaterThanOrEqual(5);
  });

  it('착지 순서는 굴림마다 0~4 를 한 번씩 쓴다(박자 = 순서 × 엇갈림) — 순서도 굴림마다 갈린다', () => {
    const plans = someRolls(120).map((r) => throwPlan(throwSeed(r.dice, r.held, r.rolls)));
    for (const p of plans) expect(p.dice.map((d) => d.order).sort()).toEqual([0, 1, 2, 3, 4]);
    expect(new Set(plans.map((p) => p.dice.map((d) => d.order).join(''))).size).toBeGreaterThan(3);
  });

  it('주사위마다 출발점·튀는 높이·회전·도착 직전 흔들림이 조금씩 다르다', () => {
    for (const r of someRolls(30)) {
      const p = throwPlan(throwSeed(r.dice, r.held, r.rolls));
      for (const key of ['fromY', 'hop1Y', 'rx', 'wy'] as const) {
        expect(new Set(p.dice.map((d) => d[key])).size, `${p.pattern} ${key}`).toBeGreaterThan(1);
      }
      // 첫 튐은 늘 위로, 그림자는 그만큼 작아진다.
      for (const d of p.dice) {
        expect(d.hop1Y).toBeLessThan(0);
        expect(d.shadow1).toBeGreaterThanOrEqual(0.3);
        expect(d.shadow1).toBeLessThan(1);
      }
    }
  });

  it('멈춘 자세는 (자리, 눈)으로만 정해지고 기울기 ±3°·어긋남 ±2px 안이다', () => {
    const random = vi.spyOn(Math, 'random');
    const poses = new Set<string>();
    for (let i = 0; i < 5; i++) {
      for (let face = 1; face <= 6; face++) {
        const p = restPose(i, face);
        expect(restPose(i, face)).toEqual(p);
        expect(Math.abs(p.rotate)).toBeLessThanOrEqual(REST_TILT_DEG);
        expect(Math.abs(p.x)).toBeLessThanOrEqual(REST_SHIFT_PX);
        expect(Math.abs(p.y)).toBeLessThanOrEqual(REST_SHIFT_PX);
        poses.add(JSON.stringify(p));
      }
    }
    expect(poses.size).toBeGreaterThan(20);
    expect(restVars(0, 1)['--yt-rest-r']).toMatch(/^-?\d+(\.\d+)?deg$/);
    expect(random).not.toHaveBeenCalled();
  });
});

describe('D-380 — 주사위 판에 얹는 장면', () => {
  const props = {
    dice: [2, 5, 5, 1, 6] as Dice,
    held: [false, true, false, false, false] as Held,
    rolls: 1,
    canHold: true,
    canRoll: true,
    animate: true,
    turnName: null,
  };

  it('굴러오는 주사위에만 궤적 변수가 붙고, 같은 굴림을 다시 그려도 같은 값이다', () => {
    const plan = throwPlan(throwSeed(props.dice, props.held, props.rolls));
    const draw = () => {
      const { container, rerender, unmount } = render(<DiceTray {...props} rollNonce={0} />);
      rerender(<DiceTray {...props} rollNonce={1} />);
      const group = container.querySelector<HTMLElement>('.yt-dice')!;
      const dice = [...container.querySelectorAll<HTMLElement>('.yt-die')];
      const out = {
        scene: group.dataset.ytThrow,
        cupLeft: container.querySelector('.yt-cup')?.classList.contains('yt-cup-left'),
        vars: dice.map((d) => ['--yt-rx', '--yt-fy', '--yt-h1x', '--yt-rest-r'].map((v) => d.style.getPropertyValue(v))),
      };
      unmount();
      return out;
    };
    const first = draw();
    expect(first).toEqual(draw());
    expect(first.scene).toBe(`${plan.pattern}-${plan.side}`);
    expect(first.cupLeft).toBe(plan.side === 'left');
    // 고정한 주사위(1번 자리)는 굴리지 않는다 — 궤적 변수 없음, 멈춘 자세만.
    expect(first.vars[1].slice(0, 3)).toEqual(['', '', '']);
    expect(first.vars[1][3]).not.toBe('');
    expect(first.vars[0][0]).toBe(String(throwVars(plan.dice[0])['--yt-rx']));
  });

  it('구르는 도중 고정을 바꿔도 다른 주사위의 장면이 다시 뽑히지 않는다', () => {
    const { container, rerender } = render(<DiceTray {...props} rollNonce={0} />);
    rerender(<DiceTray {...props} rollNonce={1} />);
    const before = container.querySelector<HTMLElement>('.yt-die:nth-child(1)')!.style.getPropertyValue('--yt-rx');
    rerender(<DiceTray {...props} held={[false, true, true, false, false]} rollNonce={1} />);
    expect(container.querySelector<HTMLElement>('.yt-die:nth-child(1)')!.style.getPropertyValue('--yt-rx')).toBe(before);
  });
});

describe('D-380 — CSS 는 한 벌의 키프레임 + 변수', () => {
  const css = yachtCssSource.replace(/\/\*[\s\S]*?\*\//g, '');
  const keyframes = (name: string) =>
    new RegExp(`@keyframes ${name} \\{([\\s\\S]*?)\\n\\}`).exec(css)?.[1] ?? '';

  it('바닥에 닿는 시각(42·72·94%)은 그대로 — 굴림 소리 박자와 같다', () => {
    const throwFrames = keyframes('yt-salon-throw');
    for (const stop of ['0%', '42%', '58%', '72%', '84%', '94%', '100%']) expect(throwFrames).toContain(`${stop} {`);
    const rolling = /\.yt-theme-salon \.yt-die-rolling \.yt-die-face\s*\{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(rolling).toContain(`yt-salon-throw ${ROLL_DIE_MS}ms`);
    expect(rolling).toContain(`* ${ROLL_STAGGER_MS}ms`);
  });

  it('굴림 키프레임은 transform·opacity 만 움직인다(D-295)', () => {
    for (const name of ['yt-salon-throw', 'yt-salon-shadow', 'yt-salon-tumble', 'yt-salon-impact']) {
      const props = [...keyframes(name).matchAll(/([a-z-]+)\s*:/g)].map((m) => m[1]);
      expect(props.length, name).toBeGreaterThan(0);
      expect(
        props.filter((p) => !['transform', 'opacity', 'animation-timing-function'].includes(p)),
        name,
      ).toEqual([]);
    }
  });

  it('장면 변수는 모두 기본값이 있고(= D-204 의 원래 장면), 예전 고정 회전 세 벌은 남아 있지 않다', () => {
    const die = /\n\.yt-theme-salon \.yt-die \{([^}]*)\}/g;
    const bodies = [...css.matchAll(die)].map((m) => m[1]).join('\n');
    for (const name of Object.keys(throwVars(throwPlan(1).dice[0]))) {
      if (name === '--yt-o') continue;
      expect(bodies, name).toContain(`${name}:`);
    }
    expect(css).not.toMatch(/yt-salon-tumble-[bc]/);
    expect(responsiveCssSource).not.toMatch(/nth-child\((even|3)\)\.yt-die-rolling/);
  });

  it('멈춘 자세는 그림의 낱 속성(rotate·translate)으로 — 버튼은 건드리지 않는다', () => {
    const face = /\n\.yt-theme-salon \.yt-die-face \{([^}]*)\}/.exec(css)?.[1] ?? '';
    expect(face).toContain('rotate: var(--yt-rest-r, 0deg)');
    expect(face).toContain('translate: var(--yt-rest-x, 0px) var(--yt-rest-y, 0px)');
    const button = /\n\.yt-theme-salon \.yt-die \{([^}]*)\}/g;
    for (const [, body] of css.matchAll(button)) expect(body).not.toMatch(/(^|\s)(rotate|translate):/);
    // 왼쪽 컵은 좌우만 뒤집는다(굴릴 때의 컵만).
    expect(css).toMatch(/\.yt-theme-salon \.yt-cup\.yt-cup-left \{[^}]*scale: -1 1;/);
  });
});
