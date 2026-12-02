import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const CARD_W = 250;
const CARD_H = 350;
const SVG_PIXEL_W = 500;
const SVG_PIXEL_H = 700;
const OUT_DIR = path.resolve('public/assets/cards/classic');
const ICON_DIR = path.resolve('public/assets/icons');

fs.mkdirSync(OUT_DIR, { recursive: true });
fs.mkdirSync(ICON_DIR, { recursive: true });

const SUITS = [
  { id: 'spades', symbol: '♠', color: '#000000' },
  { id: 'hearts', symbol: '♥', color: '#d40000' },
  { id: 'clubs', symbol: '♣', color: '#000000' },
  { id: 'diamonds', symbol: '♦', color: '#d40000' },
];

const RANKS = [
  { rank: 1, label: 'A' },
  { rank: 2, label: '2' },
  { rank: 3, label: '3' },
  { rank: 4, label: '4' },
  { rank: 5, label: '5' },
  { rank: 6, label: '6' },
  { rank: 7, label: '7' },
  { rank: 8, label: '8' },
  { rank: 9, label: '9' },
  { rank: 10, label: '10' },
  { rank: 11, label: 'J' },
  { rank: 12, label: 'Q' },
  { rank: 13, label: 'K' },
];

function suitPath(suitId, cx, cy, size, color, inverted = false) {
  const s = size / 100;
  const rot = inverted ? ` rotate(180 ${cx} ${cy})` : '';
  const transform = `translate(${cx} ${cy})${rot ? ` rotate(${inverted ? 180 : 0})` : ''} scale(${s})`;

  switch (suitId) {
    case 'spades':
      return `<g transform="${transform}" fill="${color}">
        <path d="M0,-46 C-18,-26 -42,-8 -42,14 C-42,29 -29,38 -16,38 C-8,38 -3,34 0,28 C3,34 8,38 16,38 C29,38 42,29 42,14 C42,-8 18,-26 0,-46 Z"/>
        <path d="M-5,22 L-14,46 L14,46 L5,22 Z"/>
      </g>`;
    case 'hearts':
      return `<g transform="${transform}" fill="${color}">
        <path d="M0,44 C-4,40 -44,14 -44,-12 C-44,-29 -31,-42 -16,-42 C-7,-42 0,-36 0,-28 C0,-36 7,-42 16,-42 C31,-42 44,-29 44,-12 C44,14 4,40 0,44 Z"/>
      </g>`;
    case 'diamonds':
      return `<g transform="${transform}" fill="${color}">
        <path d="M0,-46 L36,0 L0,46 L-36,0 Z"/>
      </g>`;
    case 'clubs':
      return `<g transform="${transform}" fill="${color}">
        <circle cx="0" cy="-22" r="20"/>
        <circle cx="-21" cy="10" r="20"/>
        <circle cx="21" cy="10" r="20"/>
        <path d="M-6,12 L-14,46 L14,46 L6,12 Z"/>
      </g>`;
  }
}

// Standard pip coordinates inside card (x in 0..250, y in 92..258 to clear the 2x top/bottom corner bands)
const PIP_LAYOUTS = {
  2: [
    [125, 104, false],
    [125, 246, true],
  ],
  3: [
    [125, 102, false],
    [125, 175, false],
    [125, 248, true],
  ],
  4: [
    [80, 104, false],
    [170, 104, false],
    [80, 246, true],
    [170, 246, true],
  ],
  5: [
    [80, 104, false],
    [170, 104, false],
    [125, 175, false],
    [80, 246, true],
    [170, 246, true],
  ],
  6: [
    [80, 102, false],
    [170, 102, false],
    [80, 175, false],
    [170, 175, false],
    [80, 248, true],
    [170, 248, true],
  ],
  7: [
    [80, 102, false],
    [170, 102, false],
    [125, 138, false],
    [80, 175, false],
    [170, 175, false],
    [80, 248, true],
    [170, 248, true],
  ],
  8: [
    [80, 102, false],
    [170, 102, false],
    [125, 138, false],
    [80, 175, false],
    [170, 175, false],
    [125, 212, true],
    [80, 248, true],
    [170, 248, true],
  ],
  9: [
    [80, 98, false],
    [170, 98, false],
    [80, 150, false],
    [170, 150, false],
    [125, 175, false],
    [80, 200, true],
    [170, 200, true],
    [80, 252, true],
    [170, 252, true],
  ],
  10: [
    [80, 98, false],
    [170, 98, false],
    [125, 124, false],
    [80, 150, false],
    [170, 150, false],
    [80, 200, true],
    [170, 200, true],
    [125, 226, true],
    [80, 252, true],
    [170, 252, true],
  ],
};

function cornerIndex(label, suitId, color) {
  // High-visibility indices (~2x original size) placed side-by-side in the top/bottom band
  // so both rank and suit remain visible when cards are stacked in the tableau.
  const fontSize = label === '10' ? 56 : 64;
  const rankX = label === '10' ? 52 : 44;
  const letterSpacing = label === '10' ? '-4' : '-1';
  const top = `
    <g>
      <text x="${rankX}" y="62" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${letterSpacing}" fill="${color}">${label}</text>
      ${suitPath(suitId, 202, 42, 46, color, false)}
    </g>
  `;
  const bottom = `
    <g transform="rotate(180 125 175)">
      <text x="${rankX}" y="62" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="${fontSize}" letter-spacing="${letterSpacing}" fill="${color}">${label}</text>
      ${suitPath(suitId, 202, 42, 46, color, false)}
    </g>
  `;
  return top + bottom;
}

function courtEmblem(rank, suitId, color) {
  const accent = '#d4a638';
  const secondary = color === '#d40000' ? '#1e3a6e' : '#b22222';
  let motif = '';

  if (rank === 13) {
    // King: classic crown + jewel accents
    motif = `
      <path d="M90,158 L96,124 L111,140 L125,115 L139,140 L154,124 L160,158 Z" fill="${accent}" stroke="#8a6510" stroke-width="2.5"/>
      <circle cx="96" cy="121" r="3.5" fill="${secondary}"/>
      <circle cx="125" cy="112" r="4.5" fill="${secondary}"/>
      <circle cx="154" cy="121" r="3.5" fill="${secondary}"/>
      <rect x="90" y="158" width="70" height="9" rx="2" fill="${secondary}"/>
    `;
  } else if (rank === 12) {
    // Queen: classic diadem + floral jewel
    motif = `
      <path d="M94,160 C98,135 109,121 125,114 C141,121 152,135 156,160 Z" fill="${accent}" stroke="#8a6510" stroke-width="2.5"/>
      <circle cx="125" cy="138" r="8" fill="${secondary}"/>
      <circle cx="109" cy="146" r="4.5" fill="${color}"/>
      <circle cx="141" cy="146" r="4.5" fill="${color}"/>
      <rect x="94" y="160" width="62" height="8" rx="2" fill="${secondary}"/>
    `;
  } else {
    // Jack: classic heraldic shield
    motif = `
      <path d="M97,120 L153,120 L153,148 C153,164 125,176 125,176 C125,176 97,164 97,148 Z" fill="${secondary}" stroke="${accent}" stroke-width="3"/>
      <path d="M125,124 L145,145 L125,168 L105,145 Z" fill="${accent}"/>
    `;
  }

  return `
    <rect x="44" y="82" width="162" height="186" rx="8" fill="#faf7ef" stroke="${accent}" stroke-width="2.5"/>
    <rect x="50" y="88" width="150" height="174" rx="5" fill="none" stroke="${secondary}" stroke-width="1.2" opacity="0.65"/>
    <line x1="50" y1="175" x2="200" y2="175" stroke="${accent}" stroke-width="1.5" stroke-dasharray="4 4"/>
    ${suitPath(suitId, 70, 108, 26, color, false)}
    ${suitPath(suitId, 180, 242, 26, color, true)}
    <g transform="translate(0, -4)">${motif}</g>
    <g transform="rotate(180 125 175) translate(0, -4)">${motif}</g>
    <text x="125" y="185" text-anchor="middle" font-family="Arial, Helvetica, sans-serif" font-weight="900" font-size="28" fill="${color}" opacity="0.22">${RANKS.find((r) => r.rank === rank).label}</text>
  `;
}

function aceCenter(suitId, color) {
  if (suitId === 'spades') {
    return `
      <g>
        <circle cx="125" cy="175" r="62" fill="none" stroke="#d4a638" stroke-width="2.5" opacity="0.75"/>
        <circle cx="125" cy="175" r="53" fill="none" stroke="#000000" stroke-width="1" stroke-dasharray="3 4" opacity="0.45"/>
        ${suitPath('spades', 125, 175, 112, color, false)}
        <path d="M125,146 L135,172 L125,188 L115,172 Z" fill="#ffffff" opacity="0.9"/>
      </g>
    `;
  }
  return suitPath(suitId, 125, 175, 112, color, false);
}

function buildCardSvg(suit, rankObj) {
  const { id: suitId, color } = suit;
  const { rank, label } = rankObj;

  let center = '';
  if (rank === 1) {
    center = aceCenter(suitId, color);
  } else if (rank >= 11) {
    center = courtEmblem(rank, suitId, color);
  } else {
    const coords = PIP_LAYOUTS[rank];
    center = coords.map(([x, y, inv]) => suitPath(suitId, x, y, 36, color, inv)).join('\n');
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_PIXEL_W}" height="${SVG_PIXEL_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <rect x="1.5" y="1.5" width="${CARD_W - 3}" height="${CARD_H - 3}" rx="14" fill="#ffffff" stroke="#7a7a7a" stroke-width="3"/>
  ${cornerIndex(label, suitId, color)}
  ${center}
</svg>`;
}

function buildBackSvg() {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_PIXEL_W}" height="${SVG_PIXEL_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <defs>
    <pattern id="lattice" width="20" height="20" patternUnits="userSpaceOnUse">
      <rect width="20" height="20" fill="#173d7a"/>
      <path d="M10,0 L20,10 L10,20 L0,10 Z" fill="none" stroke="#5b8be0" stroke-width="1.3" opacity="0.65"/>
      <circle cx="10" cy="10" r="2" fill="#d8e6ff" opacity="0.7"/>
      <circle cx="0" cy="0" r="1.5" fill="#d8e6ff" opacity="0.45"/>
      <circle cx="20" cy="0" r="1.5" fill="#d8e6ff" opacity="0.45"/>
      <circle cx="0" cy="20" r="1.5" fill="#d8e6ff" opacity="0.45"/>
      <circle cx="20" cy="20" r="1.5" fill="#d8e6ff" opacity="0.45"/>
    </pattern>
  </defs>
  <rect x="1.5" y="1.5" width="${CARD_W - 3}" height="${CARD_H - 3}" rx="14" fill="#fcfcf9" stroke="#b5b2a8" stroke-width="2"/>
  <rect x="14" y="14" width="${CARD_W - 28}" height="${CARD_H - 28}" rx="8" fill="url(#lattice)" stroke="#d4a638" stroke-width="2"/>
  <rect x="20" y="20" width="${CARD_W - 40}" height="${CARD_H - 40}" rx="5" fill="none" stroke="#ffffff" stroke-width="1.5" opacity="0.7"/>
  <circle cx="125" cy="175" r="24" fill="#173d7a" stroke="#d4a638" stroke-width="2.5"/>
  <path d="M125,157 L139,175 L125,193 L111,175 Z" fill="#ffffff" opacity="0.85"/>
</svg>`;
}

function buildSlotSvg(kind, suitId = null) {
  let inner = '';
  if (kind === 'stock_empty') {
    inner = `
      <circle cx="125" cy="175" r="36" fill="none" stroke="#ffffff" stroke-width="6" stroke-dasharray="170 55" opacity="0.35"/>
      <path d="M150,145 L164,162 L140,164 Z" fill="#ffffff" opacity="0.35"/>
    `;
  } else if (kind === 'foundation' && suitId) {
    inner = `<g opacity="0.22">${suitPath(suitId, 125, 175, 76, '#ffffff', false)}</g>`;
  } else if (kind === 'tableau') {
    inner = `<text x="125" y="190" text-anchor="middle" font-family="Georgia, serif" font-weight="bold" font-size="48" fill="#ffffff" opacity="0.12">K</text>`;
  }

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${SVG_PIXEL_W}" height="${SVG_PIXEL_H}" viewBox="0 0 ${CARD_W} ${CARD_H}">
  <rect x="3" y="3" width="${CARD_W - 6}" height="${CARD_H - 6}" rx="14" fill="#000000" fill-opacity="0.14" stroke="#ffffff" stroke-opacity="0.28" stroke-width="3"/>
  ${inner}
</svg>`;
}

// Generate all card textures + skin.json
const manifest = {
  name: 'Classic Aces',
  cardWidth: CARD_W,
  cardHeight: CARD_H,
  textures: {},
};

for (const suit of SUITS) {
  for (const rankObj of RANKS) {
    const key = `${suit.id}_${rankObj.rank}`;
    const filename = `${key}.svg`;
    fs.writeFileSync(path.join(OUT_DIR, filename), buildCardSvg(suit, rankObj), 'utf8');
    manifest.textures[key] = filename;
  }
}

fs.writeFileSync(path.join(OUT_DIR, 'back.svg'), buildBackSvg(), 'utf8');
manifest.textures.back = 'back.svg';

fs.writeFileSync(path.join(OUT_DIR, 'slot_stock_empty.svg'), buildSlotSvg('stock_empty'), 'utf8');
manifest.textures.slot_stock_empty = 'slot_stock_empty.svg';

fs.writeFileSync(path.join(OUT_DIR, 'slot_tableau.svg'), buildSlotSvg('tableau'), 'utf8');
manifest.textures.slot_tableau = 'slot_tableau.svg';

for (const suit of SUITS) {
  const key = `slot_foundation_${suit.id}`;
  const filename = `${key}.svg`;
  fs.writeFileSync(path.join(OUT_DIR, filename), buildSlotSvg('foundation', suit.id), 'utf8');
  manifest.textures[key] = filename;
}

fs.writeFileSync(path.join(OUT_DIR, 'skin.json'), JSON.stringify(manifest, null, 2), 'utf8');

// Pure-Node PNG encoder for PWA app icons (solid felt green rounded badge + white card + spade)
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) {
      c = (c >>> 1) ^ (c & 1 ? 0xedb88320 : 0);
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, 'ascii');
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

function writePngIcon(size, outPath) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  const cx = size / 2;
  const cy = size / 2;

  for (let y = 0; y < size; y++) {
    const rowStart = y * (size * 4 + 1);
    raw[rowStart] = 0; // filter none
    for (let x = 0; x < size; x++) {
      const idx = rowStart + 1 + x * 4;
      // Green felt background
      let r = 11, g = 93, b = 42, a = 255;

      // White card centered
      const cardW = size * 0.56;
      const cardH = size * 0.76;
      const dx = Math.abs(x - cx);
      const dy = Math.abs(y - cy);
      if (dx <= cardW / 2 && dy <= cardH / 2) {
        r = 252; g = 252; b = 249;
        // Center spade-like diamond/pip
        const nx = (x - cx) / (size * 0.16);
        const ny = (y - cy) / (size * 0.16);
        const inTop = nx * nx + (ny + 0.15) * (ny + 0.15) < 0.55;
        const inLeft = (nx + 0.35) * (nx + 0.35) + (ny - 0.15) * (ny - 0.15) < 0.25;
        const inRight = (nx - 0.35) * (nx - 0.35) + (ny - 0.15) * (ny - 0.15) < 0.25;
        const inStem = Math.abs(nx) < 0.16 && ny >= 0.1 && ny < 0.75;
        if (inTop || inLeft || inRight || inStem) {
          r = 20; g = 20; b = 20;
        }
      }

      raw[idx] = r;
      raw[idx + 1] = g;
      raw[idx + 2] = b;
      raw[idx + 3] = a;
    }
  }

  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const idat = zlib.deflateSync(raw);
  const png = Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
  fs.writeFileSync(outPath, png);
}

writePngIcon(192, path.join(ICON_DIR, 'icon-192.png'));
writePngIcon(512, path.join(ICON_DIR, 'icon-512.png'));
writePngIcon(180, path.join(ICON_DIR, 'apple-touch-icon.png'));

console.log(`Generated ${Object.keys(manifest.textures).length} card textures in ${OUT_DIR}`);
console.log(`Generated PWA icons in ${ICON_DIR}`);
