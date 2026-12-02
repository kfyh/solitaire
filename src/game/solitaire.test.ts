import { describe, expect, it } from 'vitest';
import {
  canMoveToFoundation,
  canMoveToTableau,
  createDeck,
  dealGame,
  drawFromStock,
  findAutoMoveTarget,
  isGameWon,
  moveCards,
} from './solitaire';
import { GameState, SUITS } from './types';

function emptyState(): GameState {
  return {
    stock: [],
    waste: [],
    foundations: [[], [], [], []],
    tableau: [[], [], [], [], [], [], []],
  };
}

describe('Solitaire Klondike (Draw 3)', () => {
  it('deals 28 tableau cards and 24 stock cards with 52 unique cards', () => {
    const state = dealGame(() => 0.5);
    const tableauCount = state.tableau.reduce((sum, col) => sum + col.length, 0);
    expect(tableauCount).toBe(28);
    expect(state.stock.length).toBe(24);
    expect(state.waste.length).toBe(0);

    for (let col = 0; col < 7; col++) {
      expect(state.tableau[col].length).toBe(col + 1);
      for (let row = 0; row < col; row++) {
        expect(state.tableau[col][row].faceUp).toBe(false);
      }
      expect(state.tableau[col][col].faceUp).toBe(true);
    }

    const allIds = new Set([
      ...state.stock.map((c) => c.id),
      ...state.tableau.flat().map((c) => c.id),
    ]);
    expect(allIds.size).toBe(52);
  });

  it('draws 3 cards at a time from stock and recycles waste in order', () => {
    const state = emptyState();
    // Top of stock is the last element
    state.stock = [
      { id: 'spades_4', suit: 'spades', rank: 4, faceUp: false },
      { id: 'spades_3', suit: 'spades', rank: 3, faceUp: false },
      { id: 'spades_2', suit: 'spades', rank: 2, faceUp: false },
      { id: 'spades_1', suit: 'spades', rank: 1, faceUp: false },
    ];

    expect(drawFromStock(state)).toBe(true);
    expect(state.stock.length).toBe(1);
    expect(state.waste.map((c) => c.rank)).toEqual([1, 2, 3]);
    expect(state.waste.every((c) => c.faceUp)).toBe(true);

    // Draw remaining 1 card
    expect(drawFromStock(state)).toBe(true);
    expect(state.stock.length).toBe(0);
    expect(state.waste.map((c) => c.rank)).toEqual([1, 2, 3, 4]);

    // Recycle waste back to stock
    expect(drawFromStock(state)).toBe(true);
    expect(state.waste.length).toBe(0);
    expect(state.stock.length).toBe(4);
    expect(state.stock.every((c) => !c.faceUp)).toBe(true);
    // Drawing again yields [1, 2, 3] in the same order
    drawFromStock(state);
    expect(state.waste.map((c) => c.rank)).toEqual([1, 2, 3]);
  });

  it('draws 1 card at a time when drawCount is 1', () => {
    const state = emptyState();
    state.stock = [
      { id: 'spades_2', suit: 'spades', rank: 2, faceUp: false },
      { id: 'spades_1', suit: 'spades', rank: 1, faceUp: false },
    ];
    expect(drawFromStock(state, 1)).toBe(true);
    expect(state.stock.length).toBe(1);
    expect(state.waste.map((c) => c.rank)).toEqual([1]);
    expect(drawFromStock(state, 1)).toBe(true);
    expect(state.stock.length).toBe(0);
    expect(state.waste.map((c) => c.rank)).toEqual([1, 2]);
  });

  it('enforces foundation suit and ascending rank rules', () => {
    const state = emptyState();
    const aceSpades = { id: 'spades_1', suit: 'spades' as const, rank: 1, faceUp: true };
    const twoSpades = { id: 'spades_2', suit: 'spades' as const, rank: 2, faceUp: true };
    const aceHearts = { id: 'hearts_1', suit: 'hearts' as const, rank: 1, faceUp: true };

    expect(canMoveToFoundation(state, aceSpades, 0)).toBe(true);
    expect(canMoveToFoundation(state, twoSpades, 0)).toBe(false);
    expect(canMoveToFoundation(state, aceHearts, 0)).toBe(false);

    state.waste.push(aceSpades);
    expect(moveCards(state, { type: 'waste' }, { type: 'foundation', index: 0 })).toBe(true);
    expect(canMoveToFoundation(state, twoSpades, 0)).toBe(true);
  });

  it('enforces tableau alternating color descending rank and King on empty', () => {
    const state = emptyState();
    const kingClubs = { id: 'clubs_13', suit: 'clubs' as const, rank: 13, faceUp: true };
    const queenHearts = { id: 'hearts_12', suit: 'hearts' as const, rank: 12, faceUp: true };
    const queenSpades = { id: 'spades_12', suit: 'spades' as const, rank: 12, faceUp: true };

    expect(canMoveToTableau(state, queenHearts, 0)).toBe(false);
    expect(canMoveToTableau(state, kingClubs, 0)).toBe(true);

    state.tableau[0].push(kingClubs);
    expect(canMoveToTableau(state, queenHearts, 0)).toBe(true);
    expect(canMoveToTableau(state, queenSpades, 0)).toBe(false);
  });

  it('moves face-up stacks and auto-flips newly exposed tableau card', () => {
    const state = emptyState();
    state.tableau[0] = [
      { id: 'diamonds_5', suit: 'diamonds', rank: 5, faceUp: false },
      { id: 'hearts_8', suit: 'hearts', rank: 8, faceUp: true },
      { id: 'spades_7', suit: 'spades', rank: 7, faceUp: true },
    ];
    state.tableau[1] = [{ id: 'clubs_9', suit: 'clubs', rank: 9, faceUp: true }];

    const moved = moveCards(
      state,
      { type: 'tableau', index: 0, cardIndex: 1 },
      { type: 'tableau', index: 1 }
    );
    expect(moved).toBe(true);
    expect(state.tableau[0].length).toBe(1);
    expect(state.tableau[0][0].faceUp).toBe(true);
    expect(state.tableau[1].map((c) => c.id)).toEqual(['clubs_9', 'hearts_8', 'spades_7']);
  });

  it('finds auto-move targets and detects win when all 52 cards are in foundations', () => {
    const state = emptyState();
    const deck = createDeck();
    for (const card of deck) {
      card.faceUp = true;
      const fIdx = SUITS.indexOf(card.suit);
      state.foundations[fIdx].push(card);
    }
    expect(isGameWon(state)).toBe(true);

    const state2 = emptyState();
    state2.waste.push({ id: 'hearts_1', suit: 'hearts', rank: 1, faceUp: true });
    expect(findAutoMoveTarget(state2, { type: 'waste' })).toEqual({
      type: 'foundation',
      index: 1,
    });
  });

  it('prevents auto-moving high cards to foundation when foundations are unbalanced', () => {
    const state = emptyState();
    // Spades at 2, Hearts at 0, Clubs at 0, Diamonds at 0
    state.foundations[0] = [
      { id: 'spades_1', suit: 'spades', rank: 1, faceUp: true },
      { id: 'spades_2', suit: 'spades', rank: 2, faceUp: true },
    ];
    state.waste.push({ id: 'spades_3', suit: 'spades', rank: 3, faceUp: true });

    // Spades 3 should NOT auto-move to foundation while red foundations are at 0
    expect(findAutoMoveTarget(state, { type: 'waste' })).toBeNull();

    // Once both red foundations reach 2 (and min across all is >= 1), Spades 3 is safe
    state.foundations[1] = [
      { id: 'hearts_1', suit: 'hearts', rank: 1, faceUp: true },
      { id: 'hearts_2', suit: 'hearts', rank: 2, faceUp: true },
    ];
    state.foundations[2] = [{ id: 'clubs_1', suit: 'clubs', rank: 1, faceUp: true }];
    state.foundations[3] = [
      { id: 'diamonds_1', suit: 'diamonds', rank: 1, faceUp: true },
      { id: 'diamonds_2', suit: 'diamonds', rank: 2, faceUp: true },
    ];
    expect(findAutoMoveTarget(state, { type: 'waste' })).toEqual({
      type: 'foundation',
      index: 0,
    });
  });
});
