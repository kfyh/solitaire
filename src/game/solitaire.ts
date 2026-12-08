import { Card, CardColor, GameState, PileLocation, SUITS, Suit } from './types';

export function getCardColor(suit: Suit): CardColor {
  return suit === 'hearts' || suit === 'diamonds' ? 'red' : 'black';
}

export function getCardTextureKey(card: Pick<Card, 'suit' | 'rank'>): string {
  return `${card.suit}_${card.rank}`;
}

export function createDeck(): Card[] {
  const deck: Card[] = [];
  for (const suit of SUITS) {
    for (let rank = 1; rank <= 13; rank++) {
      deck.push({
        id: `${suit}_${rank}`,
        suit,
        rank,
        faceUp: false,
      });
    }
  }
  return deck;
}

export function shuffleDeck(deck: Card[], rng: () => number = Math.random): Card[] {
  const copy = deck.map((c) => ({ ...c }));
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export function dealGame(rng: () => number = Math.random): GameState {
  const deck = shuffleDeck(createDeck(), rng);
  const tableau: GameState['tableau'] = [[], [], [], [], [], [], []];

  let cursor = 0;
  for (let col = 0; col < 7; col++) {
    for (let row = 0; row <= col; row++) {
      const card = deck[cursor++];
      card.faceUp = row === col;
      tableau[col].push(card);
    }
  }

  // Remaining 24 cards go to stock (top of stock is end of array)
  const stock = deck.slice(cursor).map((c) => ({ ...c, faceUp: false }));

  return {
    stock,
    waste: [],
    foundations: [[], [], [], []],
    tableau,
  };
}

export type SolutionMove =
  | { type: 'draw' }
  | { type: 'move'; from: PileLocation; to: PileLocation };

export interface AutoCompleteMove {
  card: Card;
  from: { type: 'tableau'; index: number };
  to: { type: 'foundation'; index: number };
}

/**
 * Generates a guaranteed-winnable Klondike deal for the given `drawCount` (1 or 3)
 * by reverse-playing from the 4 completed foundations, and returns both the initial
 * state and a valid forward solution sequence.
 */
export function dealWinnableGameWithSolution(
  drawCount: 1 | 3 = 3,
  rng: () => number = Math.random
): { state: GameState; solution: SolutionMove[] } {
  const foundations: GameState['foundations'] = [[], [], [], []];
  for (let f = 0; f < 4; f++) {
    const suit = SUITS[f];
    for (let rank = 1; rank <= 13; rank++) {
      foundations[f].push({
        id: `${suit}_${rank}`,
        suit,
        rank,
        faceUp: true,
      });
    }
  }

  const state: GameState = {
    stock: [],
    waste: [],
    foundations,
    tableau: [[], [], [], [], [], [], []],
  };

  const targetHeights = [1, 2, 3, 4, 5, 6, 7];
  const targetStock = 24;
  const reverseSteps: SolutionMove[] = [];
  let recycleCount = 0;

  const pick = <T>(items: T[]): T => items[Math.floor(rng() * items.length)];

  while (true) {
    const nonEmptyFoundations: number[] = [];
    for (let f = 0; f < 4; f++) {
      if (state.foundations[f].length > 0) nonEmptyFoundations.push(f);
    }
    if (nonEmptyFoundations.length === 0) break;

    const incompleteCols: number[] = [];
    let remainingTableau = 0;
    for (let col = 0; col < 7; col++) {
      const diff = targetHeights[col] - state.tableau[col].length;
      if (diff > 0) {
        incompleteCols.push(col);
        remainingTableau += diff;
      }
    }

    const remainingStock = targetStock - (state.stock.length + state.waste.length);
    const canFoundationToTableau = incompleteCols.length > 0;
    const canFoundationToWaste = remainingStock > 0;
    const canWasteToStock = state.waste.length >= drawCount;
    const canStockToWaste =
      state.waste.length === 0 &&
      state.stock.length > 0 &&
      remainingStock > 0 &&
      recycleCount < 3;

    // Periodically reverse-draw waste -> stock in exact drawCount chunks
    if (
      canWasteToStock &&
      (state.waste.length >= drawCount * 2 ||
        (!canFoundationToTableau && !canFoundationToWaste) ||
        rng() < 0.35)
    ) {
      for (let i = 0; i < drawCount; i++) {
        const card = state.waste.pop()!;
        card.faceUp = false;
        state.stock.push(card);
      }
      reverseSteps.push({ type: 'draw' });
      continue;
    }

    // Occasionally reverse-recycle stock -> waste to mix cards across stock passes
    if (canStockToWaste && rng() < 0.12) {
      while (state.stock.length > 0) {
        const card = state.stock.pop()!;
        card.faceUp = true;
        state.waste.push(card);
      }
      reverseSteps.push({ type: 'draw' });
      recycleCount++;
      continue;
    }

    // Occasionally shift a solo King between tableau columns (reverse of King -> empty col)
    if (canFoundationToTableau && rng() < 0.15) {
      const soloKingCols: number[] = [];
      for (let c = 0; c < 7; c++) {
        if (state.tableau[c].length === 1 && state.tableau[c][0].rank === 13) {
          soloKingCols.push(c);
        }
      }
      if (soloKingCols.length > 0) {
        const fromCol = pick(soloKingCols);
        const destCandidates = incompleteCols.filter((c) => c !== fromCol);
        if (destCandidates.length > 0) {
          const toCol = pick(destCandidates);
          const king = state.tableau[fromCol].pop()!;
          if (state.tableau[toCol].length > 0) {
            state.tableau[toCol][state.tableau[toCol].length - 1].faceUp = false;
          }
          king.faceUp = true;
          state.tableau[toCol].push(king);
          reverseSteps.push({
            type: 'move',
            from: { type: 'tableau', index: toCol },
            to: { type: 'tableau', index: fromCol },
          });
          continue;
        }
      }
    }

    // Distribute remaining foundation cards proportionally between tableau and waste/stock
    const totalRemaining = remainingTableau + remainingStock;
    const chooseTableau =
      canFoundationToTableau &&
      (!canFoundationToWaste || rng() < remainingTableau / totalRemaining);

    const fIndex = pick(nonEmptyFoundations);
    const card = state.foundations[fIndex].pop()!;
    card.faceUp = true;

    if (chooseTableau) {
      const col = pick(incompleteCols);
      if (state.tableau[col].length > 0) {
        state.tableau[col][state.tableau[col].length - 1].faceUp = false;
      }
      state.tableau[col].push(card);
      reverseSteps.push({
        type: 'move',
        from: { type: 'tableau', index: col },
        to: { type: 'foundation', index: fIndex },
      });
    } else {
      state.waste.push(card);
      reverseSteps.push({
        type: 'move',
        from: { type: 'waste' },
        to: { type: 'foundation', index: fIndex },
      });
    }
  }

  // Drain any remaining waste cards into stock in exact drawCount chunks
  while (state.waste.length > 0) {
    const count = Math.min(drawCount, state.waste.length);
    for (let i = 0; i < count; i++) {
      const card = state.waste.pop()!;
      card.faceUp = false;
      state.stock.push(card);
    }
    reverseSteps.push({ type: 'draw' });
  }

  // Safety assertions for standard Klondike initial layout
  const seenIds = new Set<string>();
  for (let col = 0; col < 7; col++) {
    if (state.tableau[col].length !== col + 1) {
      throw new Error(`Invalid tableau column ${col} length: ${state.tableau[col].length}`);
    }
    for (let row = 0; row < state.tableau[col].length; row++) {
      const c = state.tableau[col][row];
      const expectedFaceUp = row === col;
      if (c.faceUp !== expectedFaceUp) {
        throw new Error(`Invalid faceUp state at tableau[${col}][${row}]`);
      }
      seenIds.add(c.id);
    }
  }
  if (state.stock.length !== 24 || state.waste.length !== 0) {
    throw new Error(`Invalid stock/waste lengths: ${state.stock.length}/${state.waste.length}`);
  }
  for (const c of state.stock) {
    if (c.faceUp) {
      throw new Error(`Stock card ${c.id} must be faceDown`);
    }
    seenIds.add(c.id);
  }
  if (seenIds.size !== 52) {
    throw new Error(`Expected 52 unique cards, got ${seenIds.size}`);
  }

  return {
    state,
    solution: reverseSteps.reverse(),
  };
}

export function dealWinnableGame(
  drawCount: 1 | 3 = 3,
  rng: () => number = Math.random
): GameState {
  return dealWinnableGameWithSolution(drawCount, rng).state;
}

/**
 * Draw up to `drawCount` (1 or 3) cards from stock to waste, or recycle waste back to stock if stock is empty.
 * Returns true if state changed.
 */
export function drawFromStock(state: GameState, drawCount: 1 | 3 = 3): boolean {
  if (state.stock.length > 0) {
    const count = Math.min(drawCount, state.stock.length);
    for (let i = 0; i < count; i++) {
      const card = state.stock.pop()!;
      card.faceUp = true;
      state.waste.push(card);
    }
    return true;
  }

  if (state.waste.length > 0) {
    while (state.waste.length > 0) {
      const card = state.waste.pop()!;
      card.faceUp = false;
      state.stock.push(card);
    }
    return true;
  }

  return false;
}

export function canMoveToFoundation(state: GameState, card: Card, foundationIndex: number): boolean {
  if (foundationIndex < 0 || foundationIndex >= 4) return false;
  const targetSuit = SUITS[foundationIndex];
  if (card.suit !== targetSuit) return false;

  const pile = state.foundations[foundationIndex];
  if (pile.length === 0) {
    return card.rank === 1;
  }
  const top = pile[pile.length - 1];
  return card.rank === top.rank + 1;
}

export function canMoveToTableau(state: GameState, bottomCard: Card, tableauIndex: number): boolean {
  if (tableauIndex < 0 || tableauIndex >= 7) return false;
  const col = state.tableau[tableauIndex];
  if (col.length === 0) {
    return bottomCard.rank === 13;
  }
  const top = col[col.length - 1];
  if (!top.faceUp) return false;
  return getCardColor(top.suit) !== getCardColor(bottomCard.suit) && top.rank === bottomCard.rank + 1;
}

export function getMovableCards(state: GameState, from: PileLocation): Card[] {
  if (from.type === 'waste') {
    if (state.waste.length === 0) return [];
    return [state.waste[state.waste.length - 1]];
  }
  if (from.type === 'foundation') {
    const pile = state.foundations[from.index];
    if (!pile || pile.length === 0) return [];
    return [pile[pile.length - 1]];
  }
  if (from.type === 'tableau') {
    const col = state.tableau[from.index];
    if (!col || col.length === 0) return [];
    const idx = from.cardIndex ?? col.length - 1;
    if (idx < 0 || idx >= col.length) return [];
    if (!col[idx].faceUp) return [];
    return col.slice(idx);
  }
  return [];
}

export function moveCards(state: GameState, from: PileLocation, to: PileLocation): boolean {
  if (to.type === 'stock' || to.type === 'waste') return false;
  if (from.type === 'stock') return false;
  if (from.type === to.type && 'index' in from && 'index' in to && from.index === to.index) {
    return false;
  }

  const moving = getMovableCards(state, from);
  if (moving.length === 0) return false;

  if (to.type === 'foundation') {
    if (moving.length !== 1) return false;
    if (!canMoveToFoundation(state, moving[0], to.index)) return false;
  } else if (to.type === 'tableau') {
    if (!canMoveToTableau(state, moving[0], to.index)) return false;
  }

  // Remove from source
  if (from.type === 'waste') {
    state.waste.pop();
  } else if (from.type === 'foundation') {
    state.foundations[from.index].pop();
  } else if (from.type === 'tableau') {
    const col = state.tableau[from.index];
    const startIdx = from.cardIndex ?? col.length - 1;
    col.splice(startIdx, moving.length);
    if (col.length > 0 && !col[col.length - 1].faceUp) {
      col[col.length - 1].faceUp = true;
    }
  }

  // Add to destination
  if (to.type === 'foundation') {
    state.foundations[to.index].push(moving[0]);
  } else if (to.type === 'tableau') {
    state.tableau[to.index].push(...moving);
  }

  return true;
}

/**
 * Returns true if auto-moving `card` to its foundation is safe:
 * - Aces and 2s are always safe.
 * - Higher ranks require both opposite-color foundations to be at least `card.rank - 1`
 *   and keep all 4 foundations balanced (`card.rank <= minFoundationRank + 2`).
 */
export function isSafeFoundationAutoMove(state: GameState, card: Card): boolean {
  if (card.rank <= 2) return true;

  const cardColor = getCardColor(card.suit);
  let minAll = 13;
  let minOpposite = 13;

  for (let i = 0; i < 4; i++) {
    const topRank = state.foundations[i].length;
    if (topRank < minAll) minAll = topRank;
    if (getCardColor(SUITS[i]) !== cardColor && topRank < minOpposite) {
      minOpposite = topRank;
    }
  }

  return minOpposite >= card.rank - 1 && card.rank <= minAll + 2;
}

/**
 * Finds the best automatic destination for a tapped card/stack.
 * Prefers safe foundation moves for single top cards, then non-empty tableau columns,
 * then empty tableau columns (for Kings).
 */
export function findAutoMoveTarget(state: GameState, from: PileLocation): PileLocation | null {
  const moving = getMovableCards(state, from);
  if (moving.length === 0) return null;

  if (moving.length === 1 && from.type !== 'foundation') {
    const card = moving[0];
    const fIndex = SUITS.indexOf(card.suit);
    if (canMoveToFoundation(state, card, fIndex) && isSafeFoundationAutoMove(state, card)) {
      return { type: 'foundation', index: fIndex };
    }
  }

  // Prefer non-empty tableau columns first (avoid shuffling King between empty columns)
  for (let i = 0; i < 7; i++) {
    if (from.type === 'tableau' && from.index === i) continue;
    if (state.tableau[i].length > 0 && canMoveToTableau(state, moving[0], i)) {
      return { type: 'tableau', index: i };
    }
  }

  // Empty tableau column for Kings (skip if already at the bottom of a tableau column)
  const alreadyBaseKing =
    from.type === 'tableau' && (from.cardIndex ?? state.tableau[from.index].length - 1) === 0;
  if (!alreadyBaseKing) {
    for (let i = 0; i < 7; i++) {
      if (state.tableau[i].length === 0 && canMoveToTableau(state, moving[0], i)) {
        return { type: 'tableau', index: i };
      }
    }
  }

  return null;
}

export function isGameWon(state: GameState): boolean {
  return state.foundations.every((pile) => pile.length === 13);
}

/**
 * Returns true when auto-complete is eligible:
 * - stock and waste are both empty
 * - every card in all 7 tableau columns is face-up
 * - at least one card remains in the tableau (game not yet won)
 */
export function canAutoComplete(state: GameState): boolean {
  if (state.stock.length > 0 || state.waste.length > 0) return false;
  if (isGameWon(state)) return false;
  for (const col of state.tableau) {
    for (const card of col) {
      if (!card.faceUp) return false;
    }
  }
  return true;
}

/**
 * Picks the lowest-rank playable tableau top card that can move to its foundation.
 */
export function nextAutoCompleteMove(state: GameState): AutoCompleteMove | null {
  let best: AutoCompleteMove | null = null;

  for (let col = 0; col < 7; col++) {
    const pile = state.tableau[col];
    if (pile.length === 0) continue;
    const top = pile[pile.length - 1];
    const fIndex = SUITS.indexOf(top.suit);
    if (!canMoveToFoundation(state, top, fIndex)) continue;

    if (!best || top.rank < best.card.rank) {
      best = {
        card: top,
        from: { type: 'tableau', index: col },
        to: { type: 'foundation', index: fIndex },
      };
    }
  }

  return best;
}
