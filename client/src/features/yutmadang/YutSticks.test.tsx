import { render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  YUT_LAND_MS,
  YUT_RESULT_MS,
  YUT_STICK_STEP_MS,
  YUT_TOSS_LIMITS,
  YUT_TOSS_MS,
  YUT_TOSS_PATTERNS,
  YUT_POWER_BOOST,
  SHAKE_KNOCK_MS,
  YutSticks,
  handOffset,
  nakStickOf,
  remoteShakePower,
  shakeOffset,
  tossPlan,
} from './YutSticks';

describe('tossPlan (D-377)', () => {
  it('결정적 — 같은 시드·모양은 늘 같은 장면, 다시 그려도 같은 변수', () => {
    for (let seed = 1; seed < 40; seed++) {
      expect(tossPlan(seed, seed & 0xf)).toEqual(tossPlan(seed, seed & 0xf));
    }
    const a = render(<YutSticks sticks={0b0101} result="GAE" shaking={false} fxKey={1} seed={77} />).container;
    const b = render(<YutSticks sticks={0b0101} result="GAE" shaking={false} fxKey={9} seed={77} />).container;
    const vars = (c: HTMLElement) =>
      [...c.querySelectorAll<HTMLElement>('.ym-stick')].map((el) => el.getAttribute('style'));
    expect(vars(a)).toEqual(vars(b));
    expect(a.querySelector('.ym-sticks')!.className).toBe(b.querySelector('.ym-sticks')!.className);
  });

  it('여러 던지기에 걸쳐 패턴이 여럿 나오고, 모든 패턴이 쓰인다', () => {
    const seen = new Set<string>();
    for (let seq = 1; seq <= 400; seq++) seen.add(tossPlan(seq * 8 + (seq % 4), seq % 16).pattern);
    expect(seen.size).toBeGreaterThanOrEqual(6);
    expect([...seen].sort()).toEqual([...YUT_TOSS_PATTERNS].sort());
    // 연달은 던지기 몇 개만 봐도 두 가지 이상
    const few = new Set([1, 2, 3, 4, 5, 6].map((seq) => tossPlan(seq * 8, 0b0011).pattern));
    expect(few.size).toBeGreaterThanOrEqual(2);
  });

  it('멈춘 자리는 좁은 범위 안 — 도장 쪽 끝 가락은 더 좁다', () => {
    for (let seed = 0; seed < 600; seed++) {
      const plan = tossPlan(seed, seed % 16);
      expect(plan.poses).toHaveLength(4);
      const maxTilt = plan.pattern === 'topple' ? YUT_TOSS_LIMITS.toppleTilt : YUT_TOSS_LIMITS.tilt;
      plan.poses.forEach((p, i) => {
        expect(Math.abs(p.tilt)).toBeLessThanOrEqual(maxTilt);
        expect(Math.abs(p.rise)).toBeLessThanOrEqual(YUT_TOSS_LIMITS.rise);
        expect(p.dx).toBeGreaterThanOrEqual(-YUT_TOSS_LIMITS.dx);
        expect(p.dx).toBeLessThanOrEqual(i === 3 ? YUT_TOSS_LIMITS.lastDx : YUT_TOSS_LIMITS.dx);
        expect(p.peak).toBeLessThan(0);
      });
    }
  });

  it('Math.random 을 쓰지 않는다', () => {
    const spy = vi.spyOn(Math, 'random');
    tossPlan(5, 3);
    render(<YutSticks sticks={0b1111} result="YUT" shaking={false} fxKey={1} seed={5} />);
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('YutSticks (D-370)', () => {
  it('박자 — 첫 가락이 닿은 뒤 나머지가 차례로 닿고, 도장은 마지막 가락 뒤', () => {
    expect(YUT_LAND_MS).toBeGreaterThan(0);
    expect(YUT_LAND_MS).toBeLessThan(YUT_TOSS_MS);
    expect(YUT_RESULT_MS).toBeGreaterThan(YUT_LAND_MS + 3 * YUT_STICK_STEP_MS);
  });

  it('박자를 CSS 변수로 넣는다', () => {
    const { container } = render(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} />);
    const root = container.querySelector('.ym-sticks') as HTMLElement;
    expect(root.style.getPropertyValue('--ym-toss-ms')).toBe(`${YUT_TOSS_MS}ms`);
    expect(root.style.getPropertyValue('--ym-land-ms')).toBe(`${YUT_LAND_MS}ms`);
    expect(root.style.getPropertyValue('--ym-result-ms')).toBe(`${YUT_RESULT_MS}ms`);
    expect(container.querySelectorAll('.ym-stick')).toHaveLength(4);
    expect(container.querySelectorAll('.ym-stick-flat')).toHaveLength(2);
  });

  it('도장 자리는 결과가 없어도 있다(자리가 늘었다 줄었다 하지 않는다)', () => {
    const { container, rerender } = render(<YutSticks sticks={null} result={null} shaking={false} fxKey={0} />);
    expect(container.querySelectorAll('.ym-sticks-stamp-slot')).toHaveLength(1);
    expect(container.querySelector('.ym-sticks-result')).toBeNull();
    rerender(<YutSticks sticks={0b0111} result="GEOL" shaking={false} fxKey={1} />);
    expect(container.querySelectorAll('.ym-sticks-stamp-slot')).toHaveLength(1);
    expect(container.querySelector('.ym-sticks-result')).toHaveTextContent('걸');
  });

  it('윷·모만 빛 번짐과 불티가 있다', () => {
    const { container, rerender } = render(<YutSticks sticks={0b1111} result="YUT" shaking={false} fxKey={1} />);
    expect(container.querySelector('.ym-sticks')).toHaveClass('ym-sticks-big');
    expect(container.querySelectorAll('.ym-sticks-burst .ym-spark').length).toBeGreaterThanOrEqual(8);
    rerender(<YutSticks sticks={0b0001} result="DO" shaking={false} fxKey={2} />);
    expect(container.querySelector('.ym-sticks-burst')).toBeNull();
    // 작은 가락(오곡밥 고르기 창)은 짧게 떨어지기만
    rerender(<YutSticks sticks={0} result="MO" shaking={false} fxKey={3} compact />);
    expect(container.querySelector('.ym-sticks-burst')).toBeNull();
    expect(container.querySelector('.ym-sticks-impact')).toBeNull();
  });

  it('패턴 클래스는 흔들기·기다림·작은 가락에는 붙지 않는다(D-377)', () => {
    const { container, rerender } = render(<YutSticks sticks={0b0011} result="GAE" shaking fxKey={1} seed={42} />);
    expect(container.querySelector('.ym-sticks')!.className).not.toMatch(/ym-toss-/);
    rerender(<YutSticks sticks={0b0011} result="GAE" shaking={false} waiting fxKey={1} seed={42} />);
    expect(container.querySelector('.ym-sticks')!.className).not.toMatch(/ym-toss-/);
    rerender(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} seed={42} compact />);
    expect(container.querySelector('.ym-sticks')!.className).not.toMatch(/ym-toss-/);
    rerender(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} seed={42} />);
    const root = container.querySelector('.ym-sticks') as HTMLElement;
    const pattern = tossPlan(42, 0b0011).pattern;
    expect(root).toHaveClass(`ym-toss-${pattern}`);
    expect(root.dataset.toss).toBe(pattern);
  });

  it('흔드는 동안은 기다림보다 흔들기가 앞선다', () => {
    const { container } = render(<YutSticks sticks={null} result={null} shaking waiting fxKey={0} />);
    const root = container.querySelector('.ym-sticks')!;
    expect(root).toHaveClass('ym-sticks-shaking');
    expect(root).not.toHaveClass('ym-sticks-waiting');
  });
});

describe('윷가락 입체 그림 (D-382)', () => {
  it('그라데이션 id 는 가락마다·윷가락 묶음마다 달라 한 문서에서 겹치지 않고, 모든 url(#…) 참조가 제 정의를 가리킨다', () => {
    const { container } = render(
      <>
        <YutSticks sticks={0b0101} result="GAE" shaking={false} fxKey={1} seed={3} />
        <YutSticks sticks={0b1111} result="YUT" shaking={false} fxKey={2} seed={4} />
        <YutSticks sticks={null} result={null} shaking={false} fxKey={0} compact />
      </>,
    );
    const ids = [...container.querySelectorAll('[id]')].map((el) => el.id);
    expect(ids.length).toBeGreaterThanOrEqual(12 * 4);
    expect(new Set(ids).size).toBe(ids.length);
    for (const id of ids) expect(id).toMatch(/^[a-zA-Z0-9_-]+$/); // url(#…) 에 그대로 쓸 수 있는 글자만
    const refs = [...container.querySelectorAll('[fill]')].map((el) => /^url\(#(.+)\)$/.exec(el.getAttribute('fill')!)?.[1]).filter(Boolean);
    expect(refs.length).toBeGreaterThan(0);
    for (const ref of refs) expect(ids).toContain(ref);
  });

  it('등은 원통 음영(가장자리 어둡고 빛줄기), 배는 나뭇결, 양 끝 단면·옆면 층이 있다', () => {
    const { container } = render(<YutSticks sticks={0b0001} result="DO" shaking={false} fxKey={1} />);
    const [flat, round] = [container.querySelector('.ym-stick-flat')!, container.querySelector('.ym-stick-round')!];
    expect(flat.querySelector('.ym-stick-wood')).not.toBeNull();
    expect(flat.querySelector('.ym-stick-st-belly-hi')).not.toBeNull();
    expect(round.querySelector('.ym-stick-st-back-dark')).not.toBeNull();
    expect(round.querySelector('.ym-stick-st-back-hi')).not.toBeNull();
    expect(round.querySelector('.ym-stick-shine')).not.toBeNull();
    for (const stick of [flat, round]) {
      expect(stick.querySelectorAll('.ym-stick-end')).toHaveLength(2);
      expect(stick.querySelector('.ym-stick-depth')).not.toBeNull();
      expect(stick.querySelector('.ym-stick-side')).not.toBeNull();
    }
  });
});

describe('힘·낙 연출 (D-382)', () => {
  it('세게 던질수록 더 높이·많이 돌고 공중에서 더 쏠린다 — 패턴·멈춘 자리는 힘과 무관', () => {
    for (let seed = 1; seed < 60; seed++) {
      const soft = tossPlan(seed, seed & 0xf);
      const hard = tossPlan(seed, seed & 0xf, 1);
      expect(hard.pattern).toBe(soft.pattern);
      expect(soft.far).toBe(0);
      expect(Math.abs(hard.far)).toBe(YUT_POWER_BOOST.far);
      hard.poses.forEach((p, i) => {
        const s = soft.poses[i];
        expect({ tilt: p.tilt, rise: p.rise, dx: p.dx }).toEqual({ tilt: s.tilt, rise: s.rise, dx: s.dx });
        expect(p.peak).toBeLessThanOrEqual(s.peak); // 음수 = 위 — 더 높이
        expect(Math.abs(p.spin)).toBeGreaterThanOrEqual(Math.abs(s.spin));
      });
      expect(hard.poses.reduce((a, p) => a + p.peak, 0)).toBeLessThan(soft.poses.reduce((a, p) => a + p.peak, 0));
    }
    // 힘 0 은 예전 장면 그대로(기본값)
    expect(tossPlan(7, 3, 0)).toEqual(tossPlan(7, 3));
  });

  it('던진 힘을 공중 쏠림 변수로 넣고, 박자 변수는 그대로다', () => {
    const { container } = render(<YutSticks sticks={0b0011} result="GAE" shaking={false} fxKey={1} seed={42} power={1} />);
    const root = container.querySelector('.ym-sticks') as HTMLElement;
    expect(root).toHaveClass('ym-sticks-fly');
    expect(root.style.getPropertyValue('--ym-far')).toBe(`${tossPlan(42, 0b0011, 1).far}px`);
    expect(root.style.getPropertyValue('--ym-toss-ms')).toBe(`${YUT_TOSS_MS}ms`);
    expect(root.style.getPropertyValue('--ym-result-ms')).toBe(`${YUT_RESULT_MS}ms`);
  });

  it('낙 — 시드로 고른 가락 하나만 튕겨 나가고(같은 시드는 같은 가락) 빨간 "낙!" 도장, 결과 도장은 없다', () => {
    const { container, rerender } = render(<YutSticks sticks={0b0110} result={null} nak shaking={false} fxKey={1} seed={99} />);
    const naks = container.querySelectorAll('.ym-stick-nak');
    expect(naks).toHaveLength(1);
    expect([...container.querySelectorAll('.ym-stick')].indexOf(naks[0])).toBe(nakStickOf(99));
    expect(container.querySelector('.ym-sticks')).toHaveClass('ym-sticks-nak');
    expect(container.querySelector('.ym-sticks-result-nak')).toHaveTextContent('낙!');
    expect(container.querySelectorAll('.ym-sticks-result')).toHaveLength(1);
    // 여러 시드에 걸쳐 네 가락이 다 뽑힌다
    expect(new Set(Array.from({ length: 64 }, (_, s) => nakStickOf(s))).size).toBe(4);
    // 다음 흔들기에는 넷 다 손에 쥔다
    rerender(<YutSticks sticks={0b0110} result={null} nak shaking fxKey={1} seed={99} />);
    expect(container.querySelector('.ym-stick-nak')).toBeNull();
  });
});

describe('자연스러운 흔들기 (D-382)', () => {
  it('결정적이고(Math.random 없음) 가락마다 움직임이 다르다', () => {
    const spy = vi.spyOn(Math, 'random');
    for (const t of [0, 37, 120, 480, 999]) {
      expect(shakeOffset(1, t, 0.5)).toEqual(shakeOffset(1, t, 0.5));
    }
    const at = (i: number) => [50, 130, 260, 410].map((t) => shakeOffset(i, t, 0.4));
    expect(at(0)).not.toEqual(at(1));
    expect(at(2)).not.toEqual(at(3));
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it('힘이 클수록 세게 흔들린다(평균 흔들림 폭)', () => {
    const energy = (p: number) => {
      let sum = 0;
      for (let t = 0; t < 3000; t += 7) for (let i = 0; i < 4; i++) {
        const o = shakeOffset(i, t, p);
        sum += Math.abs(o.x) + Math.abs(o.y) + Math.abs(o.r) * 0.3;
      }
      return sum;
    };
    expect(energy(1)).toBeGreaterThan(energy(0) * 1.6);
    expect(handOffset(500, 1).x).not.toBe(handOffset(500, 0).x);
  });

  it('가끔 부딪히는 툭 — 한 칸 안에서 위로 튀었다 빠르게 가라앉는 순간이 있다', () => {
    // 툭이 있는 칸은 칸이 시작하는 순간 바로 앞(칸 끝)보다 y 가 크게 튄다(위 = 음수)
    let knocks = 0;
    for (let slot = 1; slot < 200; slot++) {
      const startT = (slot - 0.37) * SHAKE_KNOCK_MS; // 가락 1 의 칸 경계
      const before = shakeOffset(1, startT - 1, 1).y;
      const after = shakeOffset(1, startT + 0.5, 1).y;
      if (before - after > 6) knocks++;
    }
    expect(knocks).toBeGreaterThan(10);
    expect(knocks).toBeLessThan(150);
  });

  it('남의 흔들기의 힘은 시각만으로 출렁이는 0~1 값', () => {
    const vals = [0, 400, 900, 1700, 2600].map(remoteShakePower);
    for (const v of vals) {
      expect(v).toBeGreaterThan(0.3);
      expect(v).toBeLessThan(0.8);
    }
    expect(new Set(vals).size).toBeGreaterThan(1);
  });
});
