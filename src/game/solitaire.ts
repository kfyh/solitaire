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
