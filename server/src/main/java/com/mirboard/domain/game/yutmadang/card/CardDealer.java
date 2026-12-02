package com.mirboard.domain.game.yutmadang.card;

import com.mirboard.domain.game.yutmadang.yut.YutRandom;
import java.util.ArrayList;
import java.util.EnumMap;
import java.util.List;
import java.util.Map;

/**
 * 카드 제시 — 종류별 가중치로 뽑는 무한 더미(`docs/rules-yutmadang.md` §8.1). 한 번의 제시 안에서는 서로 다른 종류.
 */
public final class CardDealer {

    /** 등급별 가중치 — D-346 v1. S1 시뮬레이션 뒤 조정(D-347). */
    public static final Map<Card.Rarity, Integer> WEIGHTS = Map.of(
            Card.Rarity.COMMON, 3,
            Card.Rarity.RARE, 1,
            Card.Rarity.UNDERDOG, 3);

    private final Map<Card, Integer> weights;

    public CardDealer() {
        this(defaultWeights());
    }

    public CardDealer(Map<Card, Integer> weights) {
        this.weights = new EnumMap<>(weights);
    }

    public static Map<Card, Integer> defaultWeights() {
        Map<Card, Integer> w = new EnumMap<>(Card.class);
        for (Card c : Card.values()) {
            w.put(c, WEIGHTS.get(c.rarity()));
        }
        return w;
    }

    /** {@code count} 장 제시. {@code underdog} 가 아니면 복주머니는 빠진다. */
    public List<Card> offer(YutRandom random, int count, boolean underdog) {
        List<Card> pool = new ArrayList<>();
        for (Card c : Card.values()) {
            if (weights.getOrDefault(c, 0) > 0 && (underdog || c.rarity() != Card.Rarity.UNDERDOG)) {
                pool.add(c);
            }
        }
        List<Card> out = new ArrayList<>();
        while (out.size() < count && !pool.isEmpty()) {
            int total = pool.stream().mapToInt(weights::get).sum();
            int roll = random.nextInt(total);
            for (int i = 0; i < pool.size(); i++) {
                roll -= weights.get(pool.get(i));
                if (roll < 0) {
                    out.add(pool.remove(i));
                    break;
                }
            }
        }
        return List.copyOf(out);
    }
}
