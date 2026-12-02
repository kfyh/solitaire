export type Suit = 'spades' | 'hearts' | 'clubs' | 'diamonds';
export type CardColor = 'black' | 'red';

export const SUITS: readonly Suit[] = ['spades', 'hearts', 'clubs', 'diamonds'] as const;

export interface Card {
  readonly id: string;
  readonly suit: Suit;
  readonly rank: number; // 1 (Ace) .. 13 (King)
  faceUp: boolean;
}

export type PileLocation =
  | { type: 'stock' }
  | { type: 'waste' }
  | { type: 'foundation'; index: number }
  | { type: 'tableau'; index: number; cardIndex?: number };

export interface GameState {
  stock: Card[];
  waste: Card[];
  foundations: [Card[], Card[], Card[], Card[]];
  tableau: [Card[], Card[], Card[], Card[], Card[], Card[], Card[]];
}
