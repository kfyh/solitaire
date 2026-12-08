import { Application, Container, FederatedPointerEvent, Graphics, Rectangle, Sprite, Text, TextStyle } from 'pixi.js';
import {
  canAutoComplete,
  canMoveToFoundation,
  canMoveToTableau,
  dealWinnableGame,
  drawFromStock,
  findAutoMoveTarget,
  getCardTextureKey,
  getMovableCards,
  isGameWon,
  moveCards,
  nextAutoCompleteMove,
} from '../game/solitaire';
import { Card, GameState, PileLocation, SUITS } from '../game/types';
import { SkinManager } from '../skins/SkinManager';

interface LayoutMetrics {
  cardW: number;
  cardH: number;
  topCardW: number;
  topCardH: number;
  colGap: number;
  topGap: number;
  topPadding: number;
  boardLeft: number;
  topRowY: number;
  tableauY: number;
  tableauRow2Y: number;
  isTwoRow: boolean;
  wasteFanOffset: number;
  faceDownOffset: number;
  faceUpOffset: number;
}

interface DragContext {
  from: PileLocation;
  cards: Card[];
  sprites: Sprite[];
  startPointer: { x: number; y: number };
  lastPointer: { x: number; y: number };
  offsets: { x: number; y: number }[];
  moved: boolean;
}

interface BouncingCard {
  sprite: Sprite;
  vx: number;
  vy: number;
}

interface CardTween {
  sprite: Sprite;
  fromX: number;
  fromY: number;
  toX: number;
  toY: number;
  delay: number;
  elapsed: number;
  duration: number;
  onComplete?: () => void;
}

export class SolitaireApp {
  private app: Application;
  private skin: SkinManager;
  private state: GameState;

  private bgLayer = new Container();
  private boardContainer = new Container();
  private slotLayer = new Container();
  private cardLayer = new Container();
  private dragLayer = new Container();
  private uiLayer = new Container();
  private homeLayer = new Container();
  private menuLayer = new Container();
  private winLayer = new Container();

  private cardSprites = new Map<string, Sprite>();
  private stockSlotSprite!: Sprite;
  private foundationSlotSprites: Sprite[] = [];
  private tableauSlotSprites: Sprite[] = [];
  private hamburgerButton!: Container;

  private metrics!: LayoutMetrics;
  private drawCount: 1 | 3 = 3;
  private drag: DragContext | null = null;
  private lastTouchTime: number = 0;
  private tweens: CardTween[] = [];
  private homeOpen = true;
  private menuOpen = false;
  private won = false;
  private bouncingCards: BouncingCard[] = [];
  private winSpawnTimer = 0;
  private winSuitIndex = 0;
  private winRankIndex = 13;

  constructor(app: Application, skin: SkinManager) {
    this.app = app;
    this.skin = skin;
    this.state = dealWinnableGame(this.drawCount);

    this.app.stage.eventMode = 'static';
    this.app.stage.hitArea = this.app.screen;

    this.boardContainer.addChild(this.slotLayer, this.cardLayer, this.dragLayer);
    this.app.stage.addChild(
      this.bgLayer,
      this.boardContainer,
      this.uiLayer,
      this.homeLayer,
      this.menuLayer,
      this.winLayer
    );

    this.computeLayout();
    this.skin.rasterizeForCardSize(
      this.metrics.cardW,
      this.metrics.cardH,
      this.app.renderer.resolution
    );
    this.createSlots();
    this.createHamburgerButton();
    this.createCardSprites();
    this.renderBoard();
    this.showHomeScreen();

    this.app.stage.on('pointermove', this.onPointerMove, this);
    this.app.stage.on('pointerup', this.onPointerUp, this);
    this.app.stage.on('pointerupoutside', this.onPointerUp, this);
    this.app.renderer.on('resize', this.onResize, this);
    this.app.ticker.add(this.onTick, this);
  }

  private createSlots(): void {
    this.stockSlotSprite = new Sprite(this.skin.getTexture('slot_stock_empty'));
    this.stockSlotSprite.eventMode = 'static';
    this.stockSlotSprite.cursor = 'pointer';
    this.stockSlotSprite.on('pointertap', () => {
      if (this.won || this.menuOpen || this.drag) return;
      this.flushTweens();
      this.handleStockTap();
    });
    this.slotLayer.addChild(this.stockSlotSprite);

    this.foundationSlotSprites = SUITS.map((suit) => {
      const sprite = new Sprite(this.skin.getTexture(`slot_foundation_${suit}`));
      this.slotLayer.addChild(sprite);
      return sprite;
    });

    this.tableauSlotSprites = Array.from({ length: 7 }, () => {
      const sprite = new Sprite(this.skin.getTexture('slot_tableau'));
      this.slotLayer.addChild(sprite);
      return sprite;
    });
  }

  private createButton(
    label: string,
    width: number,
    height: number,
    fontSize: number,
    onTap: () => void
  ): Container {
    const btn = new Container();
    btn.eventMode = 'static';
    btn.cursor = 'pointer';

    const bg = new Graphics();
    bg.roundRect(0, 0, width, height, 12)
      .fill(0xd4a638)
      .stroke({ color: 0xfff3c4, width: 2 });
    btn.addChild(bg);

    const text = new Text({
      text: label,
      style: new TextStyle({
        fontFamily: 'Georgia, serif',
        fontSize,
        fontWeight: 'bold',
        fill: '#14261a',
      }),
    });
    text.anchor.set(0.5);
    text.position.set(width / 2, height / 2);
    btn.addChild(text);

    btn.on('pointertap', onTap);
    return btn;
  }

  private createHamburgerButton(): void {
    const size = 44;
    const btn = new Container();
    btn.eventMode = 'static';
    btn.cursor = 'pointer';

    const bg = new Graphics();
    bg.roundRect(0, 0, size, size, 10)
      .fill({ color: 0x0c4722, alpha: 0.9 })
      .stroke({ color: 0xd4a638, width: 2 });
    btn.addChild(bg);

    const bars = new Graphics();
    for (let i = 0; i < 3; i++) {
      const y = 13 + i * 8;
      bars.roundRect(11, y, 22, 3, 1.5).fill(0xfff3c4);
    }
    btn.addChild(bars);

    btn.on('pointertap', () => {
      if (this.drag || this.won || this.homeOpen) return;
      this.toggleMenu(!this.menuOpen);
    });

    this.hamburgerButton = btn;
    this.positionHamburgerButton();
    this.uiLayer.addChild(this.hamburgerButton);
  }

  private positionHamburgerButton(): void {
    if (!this.hamburgerButton) return;
    const w = this.app.screen.width;
    this.hamburgerButton.position.set(w - 44 - 16, 12);
  }

  private toggleMenu(open: boolean): void {
    this.menuOpen = open;
    this.menuLayer.removeChildren();
    if (!open) return;

    const w = this.app.screen.width;
    const h = this.app.screen.height;

    const backdrop = new Graphics();
    backdrop.rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.48 });
    backdrop.eventMode = 'static';
    backdrop.on('pointertap', () => this.toggleMenu(false));
    this.menuLayer.addChild(backdrop);

    const panelW = Math.min(300, w * 0.82);
    const panelH = 186;
    const panelX = Math.floor((w - panelW) / 2);
    const panelY = Math.floor((h - panelH) / 2);

    const panel = new Graphics();
    panel
      .roundRect(panelX, panelY, panelW, panelH, 18)
      .fill({ color: 0x0c4722, alpha: 0.98 })
      .stroke({ color: 0xd4a638, width: 3 });
    panel.eventMode = 'static';
    this.menuLayer.addChild(panel);

    const btnW = Math.min(220, panelW - 40);
    const btnX = Math.floor((w - btnW) / 2);

    const homeBtn = this.createButton('Home', btnW, 50, 22, () => {
      this.toggleMenu(false);
      this.showHomeScreen();
    });
    homeBtn.position.set(btnX, panelY + 32);
    this.menuLayer.addChild(homeBtn);

    const fsLabel = document.fullscreenElement ? 'Exit Fullscreen' : 'Fullscreen';
    const fsBtn = this.createButton(fsLabel, btnW, 50, 22, () => {
      this.toggleFullscreen();
      this.toggleMenu(false);
    });
    fsBtn.position.set(btnX, panelY + 102);
    this.menuLayer.addChild(fsBtn);
  }

  private showHomeScreen(): void {
    this.flushTweens();
    this.homeOpen = true;
    this.won = false;
    this.menuOpen = false;
    this.winLayer.removeChildren();
    this.menuLayer.removeChildren();
    this.boardContainer.visible = false;
    this.hamburgerButton.visible = false;
    this.buildHomeScreen();
  }

  private hideHomeScreen(): void {
    this.homeOpen = false;
    this.homeLayer.removeChildren();
    this.boardContainer.visible = true;
    this.hamburgerButton.visible = true;
  }

  private buildHomeScreen(): void {
    this.homeLayer.removeChildren();
    const w = this.app.screen.width;
    const h = this.app.screen.height;

    const backdrop = new Graphics();
    backdrop.rect(0, 0, w, h).fill(0x0b5d2a);
    const borderW = w < 520 ? 8 : Math.max(16, Math.min(w, h) * 0.03);
    backdrop.rect(0, 0, w, h).stroke({ color: 0x063b1a, width: borderW });
    backdrop.eventMode = 'static';
    this.homeLayer.addChild(backdrop);

    const isNarrow = w < 520;
    const titleSize = isNarrow ? 44 : 56;
    const title = new Text({
      text: 'Solitaire',
      style: new TextStyle({
        fontFamily: 'Georgia, serif',
        fontSize: titleSize,
        fontWeight: 'bold',
        fill: '#ffffff',
        dropShadow: { color: 0x000000, blur: 6, distance: 3, alpha: 0.55 },
      }),
    });
    title.anchor.set(0.5);

    const subtitle = new Text({
      text: 'Choose Your Deal',
      style: new TextStyle({
        fontFamily: 'Georgia, serif',
        fontSize: isNarrow ? 18 : 22,
        fill: '#f5e6b3',
      }),
    });
    subtitle.anchor.set(0.5);

    const cardBtnW = isNarrow ? Math.min(260, w - 48) : 196;
    const cardBtnH = isNarrow ? 132 : 210;
    const gap = isNarrow ? 18 : 28;

    const totalH = isNarrow
      ? titleSize + 36 + cardBtnH * 2 + gap
      : titleSize + 44 + cardBtnH;
    const startY = Math.max(28, Math.floor((h - totalH) / 2));

    title.position.set(Math.floor(w / 2), startY + Math.floor(titleSize / 2));
    subtitle.position.set(Math.floor(w / 2), startY + titleSize + 18);
    this.homeLayer.addChild(title, subtitle);

    const cardsTopY = startY + titleSize + 44;

    const btn1 = this.createDealOptionButton(1, cardBtnW, cardBtnH, isNarrow, () => {
      this.hideHomeScreen();
      this.startNewGame(1);
    });
    const btn3 = this.createDealOptionButton(3, cardBtnW, cardBtnH, isNarrow, () => {
      this.hideHomeScreen();
      this.startNewGame(3);
    });

    if (isNarrow) {
      const bx = Math.floor((w - cardBtnW) / 2);
      btn1.position.set(bx, cardsTopY);
      btn3.position.set(bx, cardsTopY + cardBtnH + gap);
    } else {
      const totalRowW = cardBtnW * 2 + gap;
      const startX = Math.floor((w - totalRowW) / 2);
      btn1.position.set(startX, cardsTopY);
      btn3.position.set(startX + cardBtnW + gap, cardsTopY);
    }

    this.homeLayer.addChild(btn1, btn3);
  }

  private createDealOptionButton(
    drawCount: 1 | 3,
    width: number,
    height: number,
    horizontal: boolean,
    onTap: () => void
  ): Container {
    const btn = new Container();
    btn.eventMode = 'static';
    btn.cursor = 'pointer';

    const bg = new Graphics();
    bg.roundRect(0, 0, width, height, 18)
      .fill({ color: 0x0c4722, alpha: 0.96 })
      .stroke({ color: 0xd4a638, width: 3 });
    btn.addChild(bg);

    // Draw 1-card or 3-card fanned mini card icon
    const icon = new Graphics();
    const miniW = horizontal ? 42 : 54;
    const miniH = Math.round(miniW * 1.4);
    const iconCenterX = horizontal ? 62 : Math.floor(width / 2);
    const iconCenterY = horizontal ? Math.floor(height / 2) : Math.floor(height * 0.4);

    if (drawCount === 1) {
      const cx = iconCenterX - Math.floor(miniW / 2);
      const cy = iconCenterY - Math.floor(miniH / 2);
      icon.roundRect(cx + 3, cy + 4, miniW, miniH, 6).fill({ color: 0x000000, alpha: 0.28 });
      icon.roundRect(cx, cy, miniW, miniH, 6).fill(0xffffff).stroke({ color: 0x888888, width: 1.5 });
      const pip = new Text({
        text: '♠',
        style: new TextStyle({ fontSize: Math.round(miniW * 0.52), fill: '#141414' }),
      });
      pip.anchor.set(0.5);
      pip.position.set(cx + miniW / 2, cy + miniH / 2);
      btn.addChild(icon, pip);
    } else {
      const fanStep = Math.round(miniW * 0.28);
      const startX = iconCenterX - Math.floor((miniW + fanStep * 2) / 2);
      const cy = iconCenterY - Math.floor(miniH / 2);
      for (let i = 0; i < 3; i++) {
        const cx = startX + i * fanStep;
        const offsetY = (2 - i) * 2;
        icon
          .roundRect(cx + 2, cy + offsetY + 3, miniW, miniH, 6)
          .fill({ color: 0x000000, alpha: 0.25 });
        icon
          .roundRect(cx, cy + offsetY, miniW, miniH, 6)
          .fill(i === 2 ? 0xffffff : 0xf2f0e6)
          .stroke({ color: 0x7a7a7a, width: 1.5 });
      }
      const topX = startX + 2 * fanStep;
      const pip = new Text({
        text: '♥',
        style: new TextStyle({ fontSize: Math.round(miniW * 0.5), fill: '#d40000' }),
      });
      pip.anchor.set(0.5);
      pip.position.set(topX + miniW / 2, cy + miniH / 2);
      btn.addChild(icon, pip);
    }

    const label = new Text({
      text: drawCount === 1 ? '1 Card Draw' : '3 Card Draw',
      style: new TextStyle({
        fontFamily: 'Georgia, serif',
        fontSize: horizontal ? 22 : 21,
        fontWeight: 'bold',
        fill: '#fff3c4',
      }),
    });
    label.anchor.set(horizontal ? 0 : 0.5, 0.5);
    if (horizontal) {
      label.position.set(112, Math.floor(height / 2));
    } else {
      label.position.set(Math.floor(width / 2), height - 32);
    }
    btn.addChild(label);

    btn.on('pointertap', onTap);
    return btn;
  }

  private toggleFullscreen(): void {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {
        // Ignore if browser/iOS blocks fullscreen
      });
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  }

  private createCardSprites(): void {
    this.cardLayer.removeChildren();
    this.cardSprites.clear();

    const allCards = [
      ...this.state.stock,
      ...this.state.waste,
      ...this.state.foundations.flat(),
      ...this.state.tableau.flat(),
    ];

    for (const card of allCards) {
      const sprite = new Sprite(this.skin.getTexture('back'));
      sprite.eventMode = 'static';
      sprite.on('pointerdown', (e) => this.onCardPointerDown(e, card));
      this.cardSprites.set(card.id, sprite);
      this.cardLayer.addChild(sprite);
    }
  }

  private refreshSlotTextures(): void {
    this.stockSlotSprite.texture = this.skin.getTexture('slot_stock_empty');
    SUITS.forEach((suit, i) => {
      this.foundationSlotSprites[i].texture = this.skin.getTexture(`slot_foundation_${suit}`);
    });
    this.tableauSlotSprites.forEach((sprite) => {
      sprite.texture = this.skin.getTexture('slot_tableau');
    });
  }

  private onResize = (): void => {
    const w = this.app.screen.width;
    const h = this.app.screen.height;
    if (w < 10 || h < 10) return;

    this.flushTweens();
    this.app.stage.hitArea = this.app.screen;
    this.computeLayout();
    if (
      this.skin.rasterizeForCardSize(
        this.metrics.cardW,
        this.metrics.cardH,
        this.app.renderer.resolution
      )
    ) {
      this.refreshSlotTextures();
    }
    this.renderBoard();
    if (this.homeOpen) {
      this.buildHomeScreen();
    }
    if (this.menuOpen) {
      this.toggleMenu(true);
    }
    if (this.won) {
      this.buildWinOverlay();
    }
  };

  private computeLayout(): void {
    const w = this.app.screen.width;
    const h = this.app.screen.height;

    // Cap card width to ~102 CSS px (~0.75-0.8 physical inches on tablets) so cards
    // don't scale up excessively on larger iPads/tablets.
    const MAX_CARD_W = 102;

    const fitPadding = Math.max(12, Math.min(32, w * 0.03));
    const fitGap = Math.max(6, Math.min(16, (w - fitPadding * 2) * 0.015));
    const fitCardW = Math.floor(
      Math.min(
        (w - fitPadding * 2 - fitGap * 6) / 7,
        h * 0.22 * this.skin.cardAspectRatio,
        MAX_CARD_W
      )
    );

    // Reference landscape card size for narrow portrait phones
    const longSide = Math.max(w, h);
    const shortSide = Math.min(w, h);
    const landPadding = Math.max(12, Math.min(32, longSide * 0.03));
    const landGap = Math.max(6, Math.min(16, (longSide - landPadding * 2) * 0.015));
    const landscapeCardW = Math.max(
      44,
      Math.floor(
        Math.min(
          (longSide - landPadding * 2 - landGap * 6) / 7,
          shortSide * 0.22 * this.skin.cardAspectRatio,
          MAX_CARD_W
        )
      )
    );

    // Use two-row tableau layout when 7 columns would be too cramped (narrow phone portrait)
    const minComfortW = Math.min(landscapeCardW, 68);
    const isTwoRow = fitCardW < minComfortW;

    this.boardContainer.x = 0;
    const topRowY = Math.min(76, Math.max(62, Math.floor(h * 0.075)));

    if (isTwoRow) {
      const sidePadding = Math.max(10, Math.min(18, w * 0.03));
      const colGap = Math.max(8, Math.min(14, w * 0.025));
      const cardW = Math.max(
        44,
        Math.min(
          MAX_CARD_W,
          Math.floor((w - sidePadding * 2 - colGap * 3) / 4),
          Math.floor(h * 0.16 * this.skin.cardAspectRatio)
        )
      );
      const cardH = Math.max(62, Math.floor(cardW / this.skin.cardAspectRatio));
      const boardLeft = Math.floor((w - (cardW * 4 + colGap * 3)) / 2);

      const topGap = Math.max(4, Math.min(8, Math.floor(w * 0.015)));
      const topCardW = Math.max(
        36,
        Math.min(cardW, Math.floor((w - sidePadding * 2 - topGap * 6) / 6.55))
      );
      const topCardH = Math.max(50, Math.floor(topCardW / this.skin.cardAspectRatio));

      const tableauY = topRowY + topCardH + Math.max(14, Math.floor(h * 0.02));
      const rowHeight = Math.floor((h - tableauY - 14) / 2);
      const tableauRow2Y = tableauY + rowHeight;

      this.metrics = {
        cardW,
        cardH,
        topCardW,
        topCardH,
        colGap,
        topGap,
        topPadding: sidePadding,
        boardLeft,
        topRowY,
        tableauY,
        tableauRow2Y,
        isTwoRow: true,
        wasteFanOffset: Math.max(10, Math.floor(topCardW * 0.24)),
        faceDownOffset: Math.max(9, Math.floor(cardH * 0.1)),
        faceUpOffset: Math.max(20, Math.floor(cardH * 0.23)),
      };
    } else {
      const cardW = Math.max(44, fitCardW);
      const cardH = Math.max(62, Math.floor(cardW / this.skin.cardAspectRatio));
      const totalBoardW = cardW * 7 + fitGap * 6;
      const boardLeft = Math.floor((w - totalBoardW) / 2);
      const tableauY = topRowY + cardH + Math.max(14, Math.floor(h * 0.03));

      this.metrics = {
        cardW,
        cardH,
        topCardW: cardW,
        topCardH: cardH,
        colGap: fitGap,
        topGap: fitGap,
        topPadding: fitPadding,
        boardLeft,
        topRowY,
        tableauY,
        tableauRow2Y: tableauY,
        isTwoRow: false,
        wasteFanOffset: Math.floor(cardW * 0.28),
        faceDownOffset: Math.max(10, Math.floor(cardH * 0.11)),
        faceUpOffset: Math.max(22, Math.floor(cardH * 0.25)),
      };
    }

    this.drawBackground(w, h);
    this.positionHamburgerButton();
  }

  private drawBackground(w: number, h: number): void {
    this.bgLayer.removeChildren();
    const bg = new Graphics();
    bg.rect(0, 0, w, h).fill(0x0b5d2a);
    // Subtle darker felt vignette border
    const borderW = w < 520 ? 6 : Math.max(16, Math.min(w, h) * 0.03);
    bg.rect(0, 0, w, h).stroke({ color: 0x063b1a, width: borderW });
    this.bgLayer.addChild(bg);
  }

  private colX(colIndex: number): number {
    return this.metrics.boardLeft + colIndex * (this.metrics.cardW + this.metrics.colGap);
  }

  private foundationX(index: number): number {
    if (!this.metrics.isTwoRow) return this.colX(index);
    return this.metrics.topPadding + index * (this.metrics.topCardW + this.metrics.topGap);
  }

  private stockX(): number {
    if (!this.metrics.isTwoRow) return this.colX(6);
    return this.app.screen.width - this.metrics.topPadding - this.metrics.topCardW;
  }

  private wasteX(): number {
    if (!this.metrics.isTwoRow) return this.colX(5);
    return this.stockX() - this.metrics.topGap - this.metrics.topCardW;
  }

  private tableauX(col: number): number {
    if (!this.metrics.isTwoRow) return this.colX(col);
    if (col < 4) {
      return this.metrics.boardLeft + col * (this.metrics.cardW + this.metrics.colGap);
    }
    const row2Left = Math.floor(
      (this.app.screen.width - (this.metrics.cardW * 3 + this.metrics.colGap * 2)) / 2
    );
    return row2Left + (col - 4) * (this.metrics.cardW + this.metrics.colGap);
  }

  private tableauY(col: number): number {
    if (!this.metrics.isTwoRow || col < 4) return this.metrics.tableauY;
    return this.metrics.tableauRow2Y;
  }

  private renderBoard(): void {
    const {
      cardW,
      cardH,
      topCardW,
      topCardH,
      topRowY,
      tableauY,
      tableauRow2Y,
      isTwoRow,
      wasteFanOffset,
      faceDownOffset,
    } = this.metrics;
    const h = this.app.screen.height;

    // Position slots: foundations on the left (0..3), stock on the far right
    const stockX = this.stockX();
    this.stockSlotSprite.position.set(stockX, topRowY);
    this.stockSlotSprite.width = topCardW;
    this.stockSlotSprite.height = topCardH;

    for (let i = 0; i < 4; i++) {
      const slot = this.foundationSlotSprites[i];
      slot.position.set(this.foundationX(i), topRowY);
      slot.width = topCardW;
      slot.height = topCardH;
    }

    for (let i = 0; i < 7; i++) {
      const slot = this.tableauSlotSprites[i];
      slot.position.set(this.tableauX(i), this.tableauY(i));
      slot.width = cardW;
      slot.height = cardH;
    }

    // Reorder cardLayer children cleanly according to pile z-order
    this.cardLayer.removeChildren();

    // Stock cards (far right)
    this.state.stock.forEach((card, idx) => {
      const sprite = this.cardSprites.get(card.id)!;
      sprite.texture = this.skin.getTexture('back');
      sprite.width = topCardW;
      sprite.height = topCardH;
      // Subtle stack depth for visual polish
      const depth = Math.min(idx, 4) * 0.8;
      sprite.position.set(stockX - depth, topRowY - depth);
      sprite.visible = true;
      sprite.cursor = 'pointer';
      this.cardLayer.addChild(sprite);
    });

    // Waste cards (fanning left from wasteX)
    const wasteX = this.wasteX();
    const wasteLen = this.state.waste.length;
    const visibleStart = Math.max(0, wasteLen - this.drawCount);
    const visibleCount = Math.max(1, wasteLen - visibleStart);
    this.state.waste.forEach((card, idx) => {
      const sprite = this.cardSprites.get(card.id)!;
      sprite.texture = this.skin.getTexture(getCardTextureKey(card));
      sprite.width = topCardW;
      sprite.height = topCardH;
      const fanIndex = Math.max(0, idx - visibleStart);
      const offsetFromTop = visibleCount - 1 - fanIndex;
      sprite.position.set(wasteX - offsetFromTop * wasteFanOffset, topRowY);
      sprite.visible = idx >= visibleStart - 1;
      sprite.cursor = idx === wasteLen - 1 ? 'grab' : 'default';
      this.cardLayer.addChild(sprite);
    });

    // Foundation cards (left, cols 0..3)
    for (let i = 0; i < 4; i++) {
      const pile = this.state.foundations[i];
      const fx = this.foundationX(i);
      pile.forEach((card, idx) => {
        const sprite = this.cardSprites.get(card.id)!;
        sprite.texture = this.skin.getTexture(getCardTextureKey(card));
        sprite.width = topCardW;
        sprite.height = topCardH;
        sprite.position.set(fx, topRowY);
        sprite.visible = idx >= pile.length - 2;
        sprite.cursor = idx === pile.length - 1 ? 'grab' : 'default';
        this.cardLayer.addChild(sprite);
      });
    }

    // Tableau cards (adapt faceUpOffset if stack gets tall)
    for (let col = 0; col < 7; col++) {
      const pile = this.state.tableau[col];
      const tx = this.tableauX(col);
      const ty = this.tableauY(col);

      let faceDownCount = 0;
      let faceUpCount = 0;
      for (let i = 0; i < pile.length - 1; i++) {
        if (pile[i].faceUp) faceUpCount++;
        else faceDownCount++;
      }

      const maxStackH =
        isTwoRow && col < 4
          ? Math.max(cardH, tableauRow2Y - tableauY - 10)
          : Math.max(cardH, h - ty - 14);
      const availableForOffsets = Math.max(0, maxStackH - cardH);
      let effectiveFaceUpOffset = this.metrics.faceUpOffset;
      const needed = faceDownCount * faceDownOffset + faceUpCount * effectiveFaceUpOffset;
      if (needed > availableForOffsets && faceUpCount > 0) {
        effectiveFaceUpOffset = Math.max(
          14,
          Math.floor((availableForOffsets - faceDownCount * faceDownOffset) / faceUpCount)
        );
      }

      let curY = ty;
      pile.forEach((card) => {
        const sprite = this.cardSprites.get(card.id)!;
        sprite.texture = card.faceUp
          ? this.skin.getTexture(getCardTextureKey(card))
          : this.skin.getTexture('back');
        sprite.width = cardW;
        sprite.height = cardH;
        sprite.position.set(tx, curY);
        sprite.visible = true;
        sprite.cursor = card.faceUp ? 'grab' : 'default';
        this.cardLayer.addChild(sprite);

        curY += card.faceUp ? effectiveFaceUpOffset : faceDownOffset;
      });
    }
  }

  private locateCard(cardId: string): PileLocation | null {
    if (this.state.stock.some((c) => c.id === cardId)) {
      return { type: 'stock' };
    }
    if (this.state.waste.length > 0 && this.state.waste[this.state.waste.length - 1].id === cardId) {
      return { type: 'waste' };
    }
    for (let i = 0; i < 4; i++) {
      const pile = this.state.foundations[i];
      if (pile.length > 0 && pile[pile.length - 1].id === cardId) {
        return { type: 'foundation', index: i };
      }
    }
    for (let col = 0; col < 7; col++) {
      const pile = this.state.tableau[col];
      const idx = pile.findIndex((c) => c.id === cardId);
      if (idx !== -1) {
        return { type: 'tableau', index: col, cardIndex: idx };
      }
    }
    return null;
  }

  private onCardPointerDown(e: FederatedPointerEvent, card: Card): void {
    const now = Date.now();
    if (this.won || this.menuOpen || this.drag || (now - this.lastTouchTime < 200)) return;
    this.lastTouchTime = now;
    this.flushTweens();

    const loc = this.locateCard(card.id);
    if (!loc) return;

    if (loc.type === 'stock') {
      this.handleStockTap();
      return;
    }

    const movable = getMovableCards(this.state, loc);
    if (movable.length === 0) return;

    const localX = e.global.x;
    const localY = e.global.y;
    const sprites: Sprite[] = [];
    const offsets: { x: number; y: number }[] = [];

    for (const c of movable) {
      const sp = this.cardSprites.get(c.id)!;
      sprites.push(sp);
      offsets.push({ x: sp.x - localX, y: sp.y - localY });
      this.dragLayer.addChild(sp);
      sp.cursor = 'grabbing';
    }

    this.drag = {
      from: loc,
      cards: movable,
      sprites,
      startPointer: { x: e.global.x, y: e.global.y },
      lastPointer: { x: e.global.x, y: e.global.y },
      offsets,
      moved: false,
    };
  }

  private onPointerMove(e: FederatedPointerEvent): void {
    if (!this.drag) return;
    const { x, y } = e.global;
    this.drag.lastPointer = { x, y };

    const dx = x - this.drag.startPointer.x;
    const dy = y - this.drag.startPointer.y;
    if (!this.drag.moved && Math.hypot(dx, dy) > 10) {
      this.drag.moved = true;
    }

    for (let i = 0; i < this.drag.sprites.length; i++) {
      const sp = this.drag.sprites[i];
      const off = this.drag.offsets[i];
      sp.position.set(x + off.x, y + off.y);
    }
  }

  private onPointerUp(): void {
    if (!this.drag) return;
    const drag = this.drag;
    this.drag = null;

    let moved = false;

    if (!drag.moved) {
      const autoTarget = findAutoMoveTarget(this.state, drag.from);
      if (autoTarget) {
        // Capture current board positions before updating state
        for (const sp of drag.sprites) {
          this.cardLayer.addChild(sp);
        }
        this.renderBoard();
        const starts = drag.sprites.map((sp) => ({ x: sp.x, y: sp.y }));

        moved = moveCards(this.state, drag.from, autoTarget);
        if (moved) {
          this.renderBoard();
          const targets = drag.sprites.map((sp) => ({ x: sp.x, y: sp.y }));

          drag.sprites.forEach((sp, idx) => {
            this.dragLayer.addChild(sp);
            sp.position.set(starts[idx].x, starts[idx].y);
            this.tweens.push({
              sprite: sp,
              fromX: starts[idx].x,
              fromY: starts[idx].y,
              toX: targets[idx].x,
              toY: targets[idx].y,
              delay: 0,
              elapsed: 0,
              duration: 0.22,
              onComplete:
                idx === drag.sprites.length - 1
                  ? () => {
                      for (const s of drag.sprites) {
                        this.cardLayer.addChild(s);
                      }
                      this.renderBoard();
                      if (isGameWon(this.state)) {
                        this.triggerWin();
                      } else if (canAutoComplete(this.state)) {
                        this.runAutoComplete();
                      }
                    }
                  : undefined,
            });
          });
          return;
        }
      }
    } else {
      // Drop -> find best overlapping valid pile
      const target = this.findDropTarget(drag);
      if (target) {
        moved = moveCards(this.state, drag.from, target);
      }
    }

    // Return sprites to cardLayer and re-render
    for (const sp of drag.sprites) {
      this.cardLayer.addChild(sp);
    }
    this.renderBoard();

    if (moved && isGameWon(this.state)) {
      this.triggerWin();
    } else if (moved && canAutoComplete(this.state)) {
      this.runAutoComplete();
    }
  }

  private findDropTarget(drag: DragContext): PileLocation | null {
    const leadSprite = drag.sprites[0];
    const dragRect = new Rectangle(leadSprite.x, leadSprite.y, this.metrics.cardW, this.metrics.cardH);
    const leadCard = drag.cards[0];

    let bestTarget: PileLocation | null = null;
    let bestArea = 0;

    // Check foundations (single card only)
    if (drag.cards.length === 1) {
      for (let i = 0; i < 4; i++) {
        if (!canMoveToFoundation(this.state, leadCard, i)) continue;
        const slot = this.foundationSlotSprites[i];
        const area = this.intersectionArea(
          dragRect,
          new Rectangle(slot.x, slot.y, this.metrics.topCardW, this.metrics.topCardH)
        );
        if (area > bestArea) {
          bestArea = area;
          bestTarget = { type: 'foundation', index: i };
        }
      }
    }

    // Check tableau columns
    for (let col = 0; col < 7; col++) {
      if (drag.from.type === 'tableau' && drag.from.index === col) continue;
      if (!canMoveToTableau(this.state, leadCard, col)) continue;

      const pile = this.state.tableau[col];
      const targetRect =
        pile.length === 0
          ? new Rectangle(
              this.tableauSlotSprites[col].x,
              this.tableauSlotSprites[col].y,
              this.metrics.cardW,
              this.metrics.cardH
            )
          : (() => {
              const topSp = this.cardSprites.get(pile[pile.length - 1].id)!;
              return new Rectangle(topSp.x, topSp.y, this.metrics.cardW, this.metrics.cardH);
            })();

      const area = this.intersectionArea(dragRect, targetRect);
      if (area > bestArea) {
        bestArea = area;
        bestTarget = { type: 'tableau', index: col };
      }
    }

    return bestArea > 0 ? bestTarget : null;
  }

  private intersectionArea(a: Rectangle, b: Rectangle): number {
    const xOverlap = Math.max(0, Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x));
    const yOverlap = Math.max(0, Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y));
    return xOverlap * yOverlap;
  }

  private triggerWin(): void {
    this.won = true;
    this.bouncingCards = [];
    this.winSpawnTimer = 0;
    this.winSuitIndex = 0;
    this.winRankIndex = 13;
    this.buildWinOverlay();
  }

  private buildWinOverlay(): void {
    this.winLayer.removeChildren();
    const w = this.app.screen.width;
    const h = this.app.screen.height;

    const backdrop = new Graphics();
    backdrop.rect(0, 0, w, h).fill({ color: 0x000000, alpha: 0.42 });
    backdrop.eventMode = 'static';
    this.winLayer.addChild(backdrop);

    const cardBoxW = Math.min(360, w * 0.78);
    const cardBoxH = 190;
    const panel = new Graphics();
    panel
      .roundRect(w / 2 - cardBoxW / 2, h / 2 - cardBoxH / 2, cardBoxW, cardBoxH, 20)
      .fill({ color: 0x0c4722, alpha: 0.96 })
      .stroke({ color: 0xd4a638, width: 3 });
    this.winLayer.addChild(panel);

    const titleStyle = new TextStyle({
      fontFamily: 'Georgia, serif',
      fontSize: 42,
      fontWeight: 'bold',
      fill: '#ffffff',
      dropShadow: { color: 0x000000, blur: 4, distance: 2, alpha: 0.6 },
    });
    const title = new Text({ text: 'You Won', style: titleStyle });
    title.anchor.set(0.5);
    title.position.set(w / 2, h / 2 - 36);
    this.winLayer.addChild(title);

    const btnW = Math.min(144, Math.floor((cardBoxW - 36) / 2));
    const btn1 = this.createButton('1 Card', btnW, 52, 21, () => this.startNewGame(1));
    btn1.position.set(w / 2 - btnW - 8, h / 2 + 18);
    this.winLayer.addChild(btn1);

    const btn3 = this.createButton('3 Cards', btnW, 52, 21, () => this.startNewGame(3));
    btn3.position.set(w / 2 + 8, h / 2 + 18);
    this.winLayer.addChild(btn3);
  }

  private startNewGame(drawCount: 1 | 3 = this.drawCount): void {
    this.drawCount = drawCount;
    this.won = false;
    this.tweens = [];
    this.bouncingCards = [];
    this.winLayer.removeChildren();
    this.dragLayer.removeChildren();
    this.state = dealWinnableGame(drawCount);
    this.createCardSprites();
    this.renderBoard();
    this.animateDeal();
  }

  private runAutoComplete(): void {
    const moves: { sprite: Sprite; fromX: number; fromY: number; toX: number; toY: number }[] = [];

    while (true) {
      const move = nextAutoCompleteMove(this.state);
      if (!move) break;
      const sprite = this.cardSprites.get(move.card.id)!;
      const fromX = sprite.x;
      const fromY = sprite.y;
      if (!moveCards(this.state, move.from, move.to)) break;
      moves.push({
        sprite,
        fromX,
        fromY,
        toX: this.foundationX(move.to.index),
        toY: this.metrics.topRowY,
      });
    }

    if (moves.length === 0) return;

    const stagger = 0.065;
    const duration = 0.18;

    moves.forEach((m, idx) => {
      this.dragLayer.addChild(m.sprite);
      m.sprite.position.set(m.fromX, m.fromY);
      m.sprite.visible = true;
      this.tweens.push({
        sprite: m.sprite,
        fromX: m.fromX,
        fromY: m.fromY,
        toX: m.toX,
        toY: m.toY,
        delay: idx * stagger,
        elapsed: 0,
        duration,
        onComplete:
          idx === moves.length - 1
            ? () => {
                for (const item of moves) {
                  this.cardLayer.addChild(item.sprite);
                }
                this.renderBoard();
                this.triggerWin();
              }
            : undefined,
      });
    });
  }

  private handleStockTap(): void {
    const prevWasteLen = this.state.waste.length;
    const hadStock = this.state.stock.length > 0;
    if (!drawFromStock(this.state, this.drawCount)) return;

    this.renderBoard();
    if (!hadStock) return;

    const drawn = this.state.waste.slice(prevWasteLen);
    if (drawn.length === 0) return;

    const stockX = this.stockX();
    const stockY = this.metrics.topRowY;
    const stagger = 0.085;
    const duration = 0.15;

    const targets = drawn.map((c) => {
      const sp = this.cardSprites.get(c.id)!;
      return { sprite: sp, toX: sp.x, toY: sp.y };
    });

    targets.forEach(({ sprite, toX, toY }, idx) => {
      this.dragLayer.addChild(sprite);
      sprite.position.set(stockX, stockY);
      this.tweens.push({
        sprite,
        fromX: stockX,
        fromY: stockY,
        toX,
        toY,
        delay: idx * stagger,
        elapsed: 0,
        duration,
        onComplete:
          idx === targets.length - 1
            ? () => {
                for (const t of targets) {
                  this.cardLayer.addChild(t.sprite);
                }
                this.renderBoard();
              }
            : undefined,
      });
    });
  }

  private animateDeal(): void {
    const stockX = this.stockX();
    const stockY = this.metrics.topRowY;

    // Deal order: round-robin by row across the 7 columns (28 cards total)
    const dealtSprites: { sprite: Sprite; toX: number; toY: number }[] = [];
    for (let row = 0; row < 7; row++) {
      for (let col = row; col < 7; col++) {
        const card = this.state.tableau[col][row];
        const sp = this.cardSprites.get(card.id)!;
        dealtSprites.push({ sprite: sp, toX: sp.x, toY: sp.y });
      }
    }

    const totalCards = dealtSprites.length;
    const maxDelay = 0.56;
    const duration = 0.2;

    dealtSprites.forEach(({ sprite, toX, toY }, idx) => {
      this.dragLayer.addChild(sprite);
      sprite.position.set(stockX, stockY);
      this.tweens.push({
        sprite,
        fromX: stockX,
        fromY: stockY,
        toX,
        toY,
        delay: (idx / Math.max(1, totalCards - 1)) * maxDelay,
        elapsed: 0,
        duration,
        onComplete:
          idx === totalCards - 1
            ? () => {
                for (const item of dealtSprites) {
                  this.cardLayer.addChild(item.sprite);
                }
                this.renderBoard();
              }
            : undefined,
      });
    });
  }

  private flushTweens(): void {
    if (this.tweens.length === 0) return;
    const pending = this.tweens;
    this.tweens = [];
    for (const tw of pending) {
      tw.sprite.position.set(tw.toX, tw.toY);
      this.cardLayer.addChild(tw.sprite);
      tw.onComplete?.();
    }
    this.renderBoard();
  }

  private easeInOut(t: number): number {
    return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
  }

  private onTick = (ticker: { deltaMS: number }): void => {
    const dt = Math.min(ticker.deltaMS, 50) / 1000;
    const w = this.app.screen.width;

    // Update active card tweens
    if (this.tweens.length > 0) {
      for (let i = 0; i < this.tweens.length; i++) {
        const tw = this.tweens[i];
        if (tw.delay > 0) {
          tw.delay -= dt;
          continue;
        }
        tw.elapsed += dt;
        const progress = Math.min(1, tw.elapsed / tw.duration);
        const eased = this.easeInOut(progress);
        tw.sprite.position.set(
          tw.fromX + (tw.toX - tw.fromX) * eased,
          tw.fromY + (tw.toY - tw.fromY) * eased
        );
      }

      const completed: CardTween[] = [];
      this.tweens = this.tweens.filter((tw) => {
        if (tw.delay <= 0 && tw.elapsed >= tw.duration) {
          completed.push(tw);
          return false;
        }
        return true;
      });
      for (const tw of completed) {
        tw.onComplete?.();
      }
    }

    if (!this.won) return;

    const h = this.app.screen.height;

    this.winSpawnTimer += dt;
    if (this.winSpawnTimer >= 0.14 && this.winRankIndex >= 1) {
      this.winSpawnTimer = 0;
      const suit = SUITS[this.winSuitIndex];
      const tex = this.skin.getTexture(`${suit}_${this.winRankIndex}`);
      const sp = new Sprite(tex);
      sp.width = this.metrics.topCardW;
      sp.height = this.metrics.topCardH;
      sp.position.set(this.foundationX(this.winSuitIndex), this.metrics.topRowY);
      this.winLayer.addChildAt(sp, 1);

      const dir = this.winSuitIndex < 2 ? -1 : 1;
      this.bouncingCards.push({
        sprite: sp,
        vx: dir * (140 + Math.random() * 180),
        vy: -120 - Math.random() * 120,
      });

      this.winSuitIndex++;
      if (this.winSuitIndex >= 4) {
        this.winSuitIndex = 0;
        this.winRankIndex--;
      }
    }

    for (let i = this.bouncingCards.length - 1; i >= 0; i--) {
      const bc = this.bouncingCards[i];
      bc.vy += 980 * dt;
      bc.sprite.x += bc.vx * dt;
      bc.sprite.y += bc.vy * dt;

      if (bc.sprite.y + this.metrics.cardH >= h) {
        bc.sprite.y = h - this.metrics.cardH;
        bc.vy = -Math.abs(bc.vy) * 0.82;
      }

      if (bc.sprite.x < -this.metrics.cardW || bc.sprite.x > w + this.metrics.cardW) {
        bc.sprite.destroy();
        this.bouncingCards.splice(i, 1);
      }
    }
  };
}
