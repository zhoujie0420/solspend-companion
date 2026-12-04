/**
 * Zero-dependency ISO/IEC 18004 QR Code generator (Byte mode, ECC Level L, Versions 1-12).
 * Renders crisp, scannable SVG QR codes completely offline in the browser or Node.
 */

// ECC Level L specifications for Versions 1..12
const VERSION_SPECS = [
  null,
  { total: 26, ecPerBlock: 7, blocks: [19], align: [] },
  { total: 44, ecPerBlock: 10, blocks: [34], align: [6, 18] },
  { total: 70, ecPerBlock: 15, blocks: [55], align: [6, 22] },
  { total: 100, ecPerBlock: 20, blocks: [80], align: [6, 26] },
  { total: 134, ecPerBlock: 26, blocks: [108], align: [6, 30] },
  { total: 172, ecPerBlock: 18, blocks: [68, 68], align: [6, 34] },
  { total: 196, ecPerBlock: 20, blocks: [78, 78], align: [6, 22, 38] },
  { total: 242, ecPerBlock: 24, blocks: [97, 97], align: [6, 24, 42] },
  { total: 292, ecPerBlock: 30, blocks: [116, 116], align: [6, 26, 46] },
  { total: 346, ecPerBlock: 18, blocks: [68, 68, 69, 69], align: [6, 28, 50] },
  { total: 404, ecPerBlock: 20, blocks: [81, 81, 81, 81], align: [6, 30, 54] },
  { total: 466, ecPerBlock: 24, blocks: [92, 92, 93, 93], align: [6, 32, 58] },
];

// GF(256) exp/log tables with primitive polynomial 0x11d
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i += 1) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i += 1) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a, b) {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree) {
  let poly = [1];
  for (let i = 0; i < degree; i += 1) {
    const next = new Array(poly.length + 1).fill(0);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j += 1) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(dataBytes, ecLen) {
  const gen = rsGeneratorPoly(ecLen);
  const work = new Uint8Array(dataBytes.length + ecLen);
  work.set(dataBytes, 0);
  for (let i = 0; i < dataBytes.length; i += 1) {
    const coef = work[i];
    if (coef !== 0) {
      for (let j = 0; j < gen.length; j += 1) {
        work[i + j] ^= gfMul(gen[j], coef);
      }
    }
  }
  return work.slice(dataBytes.length);
}

function encodeBytes(text) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(text);
  }
  return Buffer.from(text, 'utf8');
}

function chooseVersion(byteLength) {
  for (let v = 1; v < VERSION_SPECS.length; v += 1) {
    const spec = VERSION_SPECS[v];
    const dataCodewords = spec.blocks.reduce((a, b) => a + b, 0);
    const countBits = v <= 9 ? 8 : 16;
    const overheadBits = 4 + countBits;
    const capacityBytes = Math.floor((dataCodewords * 8 - overheadBits) / 8);
    if (byteLength <= capacityBytes) {
      return v;
    }
  }
  throw new RangeError(`QR payload too long (${byteLength} bytes, max 367 bytes)`);
}

function buildCodewords(bytes, version) {
  const spec = VERSION_SPECS[version];
  const dataCapacity = spec.blocks.reduce((a, b) => a + b, 0);
  const countBits = version <= 9 ? 8 : 16;

  const bits = [];
  const pushBits = (val, len) => {
    for (let i = len - 1; i >= 0; i -= 1) {
      bits.push((val >> i) & 1);
    }
  };

  // Byte mode (0100)
  pushBits(0b0100, 4);
  pushBits(bytes.length, countBits);
  for (const b of bytes) {
    pushBits(b, 8);
  }

  // Terminator (up to 4 zero bits)
  const maxBits = dataCapacity * 8;
  const termLen = Math.min(4, maxBits - bits.length);
  pushBits(0, termLen);

  // Pad to byte boundary
  while (bits.length % 8 !== 0) {
    bits.push(0);
  }

  const dataBytes = [];
  for (let i = 0; i < bits.length; i += 8) {
    let val = 0;
    for (let j = 0; j < 8; j += 1) {
      val = (val << 1) | bits[i + j];
    }
    dataBytes.push(val);
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (dataBytes.length < dataCapacity) {
    dataBytes.push(padBytes[padIdx % 2]);
    padIdx += 1;
  }

  // Split into RS blocks and interleave
  const dataBlocks = [];
  const ecBlocks = [];
  let offset = 0;
  for (const blockLen of spec.blocks) {
    const slice = new Uint8Array(dataBytes.slice(offset, offset + blockLen));
    offset += blockLen;
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
  }

  const result = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i += 1) {
    for (const blk of dataBlocks) {
      if (i < blk.length) result.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i += 1) {
    for (const ec of ecBlocks) {
      result.push(ec[i]);
    }
  }
  return result;
}

function computeFormatBits(maskPattern) {
  // ECC L = 01 (bits 4..3), mask = 0..7 (bits 2..0)
  const data = (0b01 << 3) | maskPattern;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 14; i >= 10; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= poly << (i - 10);
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function computeVersionBits(version) {
  let rem = version << 12;
  const poly = 0b1111100100101;
  for (let i = 17; i >= 12; i -= 1) {
    if ((rem >> i) & 1) {
      rem ^= poly << (i - 12);
    }
  }
  return (version << 12) | rem;
}

function createMatrix(version) {
  const size = 17 + 4 * version;
  const modules = Array.from({ length: size }, () => new Uint8Array(size));
  const isFunc = Array.from({ length: size }, () => new Uint8Array(size));

  const setFunc = (r, c, dark) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    modules[r][c] = dark ? 1 : 0;
    isFunc[r][c] = 1;
  };

  const drawFinder = (top, left) => {
    for (let r = -1; r <= 7; r += 1) {
      for (let c = -1; c <= 7; c += 1) {
        const rr = top + r;
        const cc = left + c;
        if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
        const inBorder = r >= 0 && r <= 6 && c >= 0 && c <= 6;
        const dark =
          inBorder &&
          (r === 0 || r === 6 || c === 0 || c === 6 || (r >= 2 && r <= 4 && c >= 2 && c <= 4));
        setFunc(rr, cc, dark);
      }
    }
  };

  drawFinder(0, 0);
  drawFinder(0, size - 7);
  drawFinder(size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i += 1) {
    const dark = i % 2 === 0;
    setFunc(6, i, dark);
    setFunc(i, 6, dark);
  }

  // Alignment patterns
  const coords = VERSION_SPECS[version].align;
  for (const rCenter of coords) {
    for (const cCenter of coords) {
      if (isFunc[rCenter][cCenter]) continue;
      for (let r = -2; r <= 2; r += 1) {
        for (let c = -2; c <= 2; c += 1) {
          const dark = Math.max(Math.abs(r), Math.abs(c)) !== 1;
          setFunc(rCenter + r, cCenter + c, dark);
        }
      }
    }
  }

  // Reserve format info cells
  for (let i = 0; i < 9; i += 1) {
    if (i !== 6) {
      setFunc(8, i, false);
      setFunc(i, 8, false);
    }
  }
  for (let i = 0; i < 8; i += 1) {
    setFunc(8, size - 1 - i, false);
    if (i < 7) setFunc(size - 1 - i, 8, false);
  }
  // Dark module
  setFunc(size - 8, 8, true);

  // Version info for v >= 7
  if (version >= 7) {
    const vBits = computeVersionBits(version);
    for (let i = 0; i < 18; i += 1) {
      const bit = Boolean((vBits >> i) & 1);
      const a = Math.floor(i / 3);
      const b = size - 11 + (i % 3);
      setFunc(a, b, bit);
      setFunc(b, a, bit);
    }
  }

  return { size, modules, isFunc };
}

function placeDataAndMask(size, baseModules, isFunc, codewords, maskPattern) {
  const modules = baseModules.map((row) => new Uint8Array(row));
  const bitStream = [];
  for (const cw of codewords) {
    for (let b = 7; b >= 0; b -= 1) {
      bitStream.push((cw >> b) & 1);
    }
  }

  const maskFn = [
    (r, c) => (r + c) % 2 === 0,
    (r, c) => r % 2 === 0,
    (r, c) => c % 3 === 0,
    (r, c) => (r + c) % 3 === 0,
    (r, c) => (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0,
    (r, c) => ((r * c) % 2) + ((r * c) % 3) === 0,
    (r, c) => (((r * c) % 2) + ((r * c) % 3)) % 2 === 0,
    (r, c) => (((r + c) % 2) + ((r * c) % 3)) % 2 === 0,
  ][maskPattern];

  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let step = 0; step < size; step += 1) {
      const r = upward ? size - 1 - step : step;
      for (let dx = 0; dx < 2; dx += 1) {
        const c = right - dx;
        if (isFunc[r][c]) continue;
        const bit = bitIdx < bitStream.length ? bitStream[bitIdx] : 0;
        bitIdx += 1;
        modules[r][c] = bit ^ (maskFn(r, c) ? 1 : 0);
      }
    }
    upward = !upward;
  }

  // Write format info
  const fmt = computeFormatBits(maskPattern);
  for (let i = 0; i < 6; i += 1) {
    const bit = (fmt >> i) & 1;
    modules[8][i] = bit;
  }
  modules[8][7] = (fmt >> 6) & 1;
  modules[8][8] = (fmt >> 7) & 1;
  modules[7][8] = (fmt >> 8) & 1;
  for (let i = 9; i < 15; i += 1) {
    modules[14 - i][8] = (fmt >> i) & 1;
  }
  for (let i = 0; i < 8; i += 1) {
    modules[8][size - 1 - i] = (fmt >> (14 - i)) & 1;
  }
  for (let i = 0; i < 7; i += 1) {
    modules[size - 1 - i][8] = (fmt >> i) & 1;
  }

  return modules;
}

function penaltyScore(modules) {
  const n = modules.length;
  let score = 0;

  // Rule 1: adjacent modules in row/col
  for (let r = 0; r < n; r += 1) {
    let runColor = modules[r][0];
    let runLen = 1;
    for (let c = 1; c < n; c += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = modules[r][c];
        runLen = 1;
      }
    }
  }
  for (let c = 0; c < n; c += 1) {
    let runColor = modules[0][c];
    let runLen = 1;
    for (let r = 1; r < n; r += 1) {
      if (modules[r][c] === runColor) {
        runLen += 1;
        if (runLen === 5) score += 3;
        else if (runLen > 5) score += 1;
      } else {
        runColor = modules[r][c];
        runLen = 1;
      }
    }
  }

  // Rule 2: 2x2 blocks
  for (let r = 0; r < n - 1; r += 1) {
    for (let c = 0; c < n - 1; c += 1) {
      const v = modules[r][c];
      if (v === modules[r][c + 1] && v === modules[r + 1][c] && v === modules[r + 1][c + 1]) {
        score += 3;
      }
    }
  }

  // Rule 4: dark/light balance
  let dark = 0;
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      if (modules[r][c]) dark += 1;
    }
  }
  const pct = (dark * 100) / (n * n);
  score += Math.floor(Math.abs(pct - 50) / 5) * 10;

  return score;
}

/**
 * Generate a QR matrix (`size`, `version`, `modules` 2D array of 0/1) for any UTF-8 string.
 */
export function generateQrMatrix(text) {
  const bytes = encodeBytes(String(text || ''));
  const version = chooseVersion(bytes.length);
  const codewords = buildCodewords(bytes, version);
  const { size, modules: baseModules, isFunc } = createMatrix(version);

  let bestModules = null;
  let bestScore = Infinity;
  for (let mask = 0; mask < 8; mask += 1) {
    const candidate = placeDataAndMask(size, baseModules, isFunc, codewords, mask);
    const score = penaltyScore(candidate);
    if (score < bestScore) {
      bestScore = score;
      bestModules = candidate;
    }
  }

  return {
    version,
    size,
    modules: bestModules,
  };
}

/**
 * Render a crisp SVG QR code string with quiet zone, zero external dependencies.
 */
export function generateQrSvg(text, { quietZone = 3, fgColor = '#0F172A', bgColor = '#FFFFFF' } = {}) {
  const { size, modules } = generateQrMatrix(text);
  const total = size + quietZone * 2;
  const paths = [];

  for (let r = 0; r < size; r += 1) {
    for (let c = 0; c < size; c += 1) {
      if (modules[r][c]) {
        paths.push(`M${c + quietZone},${r + quietZone}h1v1h-1z`);
      }
    }
  }

  return [
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${total} ${total}" shape-rendering="crispEdges" role="img" aria-label="Solana Pay QR Code">`,
    `<rect width="${total}" height="${total}" fill="${bgColor}" rx="2"/>`,
    `<path d="${paths.join('')}" fill="${fgColor}"/>`,
    `</svg>`,
  ].join('');
}
