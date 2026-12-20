/**
 * Pure-local, zero-dependency ISO/IEC 18004 QR Code SVG generator (Byte mode).
 * Supports Versions 1-10 at Error Correction Level L (up to 271 UTF-8 bytes),
 * keeping share URLs 100% client-side with zero external image API requests.
 */

export interface QrMatrix {
  version: number;
  size: number;
  modules: boolean[]; // row-major size * size (true = dark module)
}

interface VersionSpec {
  version: number;
  dataCodewords: number;
  ecPerBlock: number;
  blocks: number[]; // number of data codewords in each RS block
  alignment: number[];
}

// ISO/IEC 18004 Table 7 & Table 9 (Error Correction Level L, Versions 1-10)
const VERSION_SPECS_L: VersionSpec[] = [
  { version: 1, dataCodewords: 19, ecPerBlock: 7, blocks: [19], alignment: [] },
  { version: 2, dataCodewords: 34, ecPerBlock: 10, blocks: [34], alignment: [6, 18] },
  { version: 3, dataCodewords: 55, ecPerBlock: 15, blocks: [55], alignment: [6, 22] },
  { version: 4, dataCodewords: 80, ecPerBlock: 20, blocks: [80], alignment: [6, 26] },
  { version: 5, dataCodewords: 108, ecPerBlock: 26, blocks: [108], alignment: [6, 30] },
  { version: 6, dataCodewords: 136, ecPerBlock: 18, blocks: [68, 68], alignment: [6, 34] },
  { version: 7, dataCodewords: 156, ecPerBlock: 20, blocks: [78, 78], alignment: [6, 22, 38] },
  { version: 8, dataCodewords: 194, ecPerBlock: 24, blocks: [97, 97], alignment: [6, 24, 42] },
  { version: 9, dataCodewords: 232, ecPerBlock: 30, blocks: [116, 116], alignment: [6, 26, 46] },
  {
    version: 10,
    dataCodewords: 274,
    ecPerBlock: 18,
    blocks: [68, 68, 69, 69],
    alignment: [6, 28, 50],
  },
];

// GF(256) with primitive polynomial x^8 + x^4 + x^3 + x^2 + 1 (0x11d)
const GF_EXP = new Uint8Array(512);
const GF_LOG = new Uint8Array(256);
(() => {
  let x = 1;
  for (let i = 0; i < 255; i++) {
    GF_EXP[i] = x;
    GF_LOG[x] = i;
    x <<= 1;
    if (x & 0x100) x ^= 0x11d;
  }
  for (let i = 255; i < 512; i++) {
    GF_EXP[i] = GF_EXP[i - 255];
  }
})();

function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0;
  return GF_EXP[GF_LOG[a] + GF_LOG[b]];
}

function rsGeneratorPoly(degree: number): Uint8Array {
  let poly = new Uint8Array([1]);
  for (let i = 0; i < degree; i++) {
    const next = new Uint8Array(poly.length + 1);
    const factor = GF_EXP[i];
    for (let j = 0; j < poly.length; j++) {
      next[j] ^= poly[j];
      next[j + 1] ^= gfMul(poly[j], factor);
    }
    poly = next;
  }
  return poly;
}

function rsComputeEc(data: Uint8Array, ecLen: number): Uint8Array {
  const gen = rsGeneratorPoly(ecLen);
  const rem = new Uint8Array(ecLen);
  for (let i = 0; i < data.length; i++) {
    const factor = data[i] ^ rem[0];
    rem.copyWithin(0, 1);
    rem[ecLen - 1] = 0;
    if (factor !== 0) {
      for (let j = 0; j < ecLen; j++) {
        rem[j] ^= gfMul(gen[j + 1], factor);
      }
    }
  }
  return rem;
}

class BitBuffer {
  private bits: number[] = [];

  append(val: number, bitCount: number): void {
    for (let i = bitCount - 1; i >= 0; i--) {
      this.bits.push((val >>> i) & 1);
    }
  }

  get length(): number {
    return this.bits.length;
  }

  toBytes(): Uint8Array {
    const len = Math.ceil(this.bits.length / 8);
    const out = new Uint8Array(len);
    for (let i = 0; i < this.bits.length; i++) {
      if (this.bits[i]) {
        out[i >>> 3] |= 0x80 >>> (i & 7);
      }
    }
    return out;
  }
}

function selectSpec(byteLen: number): VersionSpec {
  for (const spec of VERSION_SPECS_L) {
    const countBits = spec.version <= 9 ? 8 : 16;
    const overheadBits = 4 + countBits;
    const capacityBytes = Math.floor((spec.dataCodewords * 8 - overheadBits) / 8);
    if (byteLen <= capacityBytes) return spec;
  }
  throw new Error(`QR payload too long (${byteLen} bytes > max 271 bytes)`);
}

function buildCodewords(bytes: Uint8Array, spec: VersionSpec): Uint8Array {
  const buf = new BitBuffer();
  // Mode indicator: Byte = 0100
  buf.append(0b0100, 4);
  const countBits = spec.version <= 9 ? 8 : 16;
  buf.append(bytes.length, countBits);
  for (const b of bytes) {
    buf.append(b, 8);
  }

  const totalDataBits = spec.dataCodewords * 8;
  // Terminator (up to 4 zero bits)
  buf.append(0, Math.min(4, totalDataBits - buf.length));
  // Byte align
  if (buf.length % 8 !== 0) {
    buf.append(0, 8 - (buf.length % 8));
  }

  const padBytes = [0xec, 0x11];
  let padIdx = 0;
  while (buf.length < totalDataBits) {
    buf.append(padBytes[padIdx % 2], 8);
    padIdx++;
  }

  const data = buf.toBytes();
  const dataBlocks: Uint8Array[] = [];
  const ecBlocks: Uint8Array[] = [];
  let offset = 0;
  for (const blockLen of spec.blocks) {
    const slice = data.subarray(offset, offset + blockLen);
    dataBlocks.push(slice);
    ecBlocks.push(rsComputeEc(slice, spec.ecPerBlock));
    offset += blockLen;
  }

  const out: number[] = [];
  const maxDataLen = Math.max(...spec.blocks);
  for (let i = 0; i < maxDataLen; i++) {
    for (const blk of dataBlocks) {
      if (i < blk.length) out.push(blk[i]);
    }
  }
  for (let i = 0; i < spec.ecPerBlock; i++) {
    for (const ec of ecBlocks) {
      out.push(ec[i]);
    }
  }
  return new Uint8Array(out);
}

function getFormatBits(mask: number): number {
  // Error correction level L => 01 (2 bits), mask => 3 bits
  const data = (0b01 << 3) | mask;
  let rem = data << 10;
  const poly = 0b10100110111;
  for (let i = 4; i >= 0; i--) {
    if (rem & (1 << (i + 10))) {
      rem ^= poly << i;
    }
  }
  return ((data << 10) | rem) ^ 0b101010000010010;
}

function getVersionBits(version: number): number {
  let rem = version << 12;
  const poly = 0b1111100100101;
  for (let i = 5; i >= 0; i--) {
    if (rem & (1 << (i + 12))) {
      rem ^= poly << i;
    }
  }
  return (version << 12) | rem;
}

function drawFinderPattern(
  modules: Int8Array,
  isFunc: Uint8Array,
  size: number,
  top: number,
  left: number,
): void {
  for (let dr = -1; dr <= 7; dr++) {
    for (let dc = -1; dc <= 7; dc++) {
      const r = top + dr;
      const c = left + dc;
      if (r < 0 || r >= size || c < 0 || c >= size) continue;
      const isOuter = dr === 0 || dr === 6 || dc === 0 || dc === 6;
      const isInner = dr >= 2 && dr <= 4 && dc >= 2 && dc <= 4;
      const isInSquare = dr >= 0 && dr <= 6 && dc >= 0 && dc <= 6;
      const idx = r * size + c;
      modules[idx] = isInSquare && (isOuter || isInner) ? 1 : 0;
      isFunc[idx] = 1;
    }
  }
}

function drawAlignmentPattern(
  modules: Int8Array,
  isFunc: Uint8Array,
  size: number,
  centerR: number,
  centerC: number,
): void {
  // Skip only when overlapping the three finder patterns + separators
  const hitsFinder =
    (centerR <= 8 && centerC <= 8) ||
    (centerR <= 8 && centerC >= size - 9) ||
    (centerR >= size - 9 && centerC <= 8);
  if (hitsFinder) return;

  for (let dr = -2; dr <= 2; dr++) {
    for (let dc = -2; dc <= 2; dc++) {
      const r = centerR + dr;
      const c = centerC + dc;
      const idx = r * size + c;
      const dist = Math.max(Math.abs(dr), Math.abs(dc));
      modules[idx] = dist === 2 || dist === 0 ? 1 : 0;
      isFunc[idx] = 1;
    }
  }
}

function writeFormatInfo(modules: Int8Array, size: number, mask: number): void {
  const bits = getFormatBits(mask);
  const bit = (i: number) => (bits >>> i) & 1;

  // Top-left around finder
  for (let i = 0; i <= 5; i++) modules[8 * size + i] = bit(14 - i);
  modules[8 * size + 7] = bit(8);
  modules[8 * size + 8] = bit(7);
  modules[7 * size + 8] = bit(6);
  for (let i = 0; i <= 5; i++) modules[(5 - i) * size + 8] = bit(5 - i);

  // Split copy (bottom-left vertical + top-right horizontal)
  for (let i = 0; i <= 6; i++) modules[(size - 1 - i) * size + 8] = bit(14 - i);
  for (let i = 0; i <= 7; i++) modules[8 * size + (size - 8 + i)] = bit(7 - i);

  // Fixed dark module
  modules[(4 * ((size - 17) / 4) + 9) * size + 8] = 1;
}

function maskBit(mask: number, r: number, c: number): boolean {
  switch (mask) {
    case 0:
      return (r + c) % 2 === 0;
    case 1:
      return r % 2 === 0;
    case 2:
      return c % 3 === 0;
    case 3:
      return (r + c) % 3 === 0;
    case 4:
      return (Math.floor(r / 2) + Math.floor(c / 3)) % 2 === 0;
    case 5:
      return ((r * c) % 2) + ((r * c) % 3) === 0;
    case 6:
      return (((r * c) % 2) + ((r * c) % 3)) % 2 === 0;
    case 7:
      return (((r + c) % 2) + ((r * c) % 3)) % 2 === 0;
    default:
      return false;
  }
}

function computePenalty(modules: Int8Array, size: number): number {
  let penalty = 0;

  // Rule 1: 5+ consecutive same-color modules in row or column
  for (let r = 0; r < size; r++) {
    let runColor = modules[r * size];
    let runLen = 1;
    for (let c = 1; c < size; c++) {
      const val = modules[r * size + c];
      if (val === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }
  for (let c = 0; c < size; c++) {
    let runColor = modules[c];
    let runLen = 1;
    for (let r = 1; r < size; r++) {
      const val = modules[r * size + c];
      if (val === runColor) {
        runLen++;
      } else {
        if (runLen >= 5) penalty += 3 + (runLen - 5);
        runColor = val;
        runLen = 1;
      }
    }
    if (runLen >= 5) penalty += 3 + (runLen - 5);
  }

  // Rule 2: 2x2 blocks of same color
  for (let r = 0; r < size - 1; r++) {
    for (let c = 0; c < size - 1; c++) {
      const v = modules[r * size + c];
      if (
        v === modules[r * size + c + 1] &&
        v === modules[(r + 1) * size + c] &&
        v === modules[(r + 1) * size + c + 1]
      ) {
        penalty += 3;
      }
    }
  }

  // Rule 3: finder-like patterns 10111010000 or 00001011101
  const matchPattern = (get: (i: number) => number, start: number) => {
    const p1 = [1, 0, 1, 1, 1, 0, 1, 0, 0, 0, 0];
    const p2 = [0, 0, 0, 0, 1, 0, 1, 1, 1, 0, 1];
    let m1 = true;
    let m2 = true;
    for (let i = 0; i < 11; i++) {
      const v = get(start + i);
      if (v !== p1[i]) m1 = false;
      if (v !== p2[i]) m2 = false;
      if (!m1 && !m2) return false;
    }
    return true;
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c <= size - 11; c++) {
      if (matchPattern((i) => modules[r * size + i], c)) penalty += 40;
    }
  }
  for (let c = 0; c < size; c++) {
    for (let r = 0; r <= size - 11; r++) {
      if (matchPattern((i) => modules[i * size + c], r)) penalty += 40;
    }
  }

  // Rule 4: balance of dark modules
  let dark = 0;
  const total = size * size;
  for (let i = 0; i < total; i++) {
    if (modules[i]) dark++;
  }
  const percent = (dark * 100) / total;
  const k = Math.floor(Math.abs(percent - 50) / 5);
  penalty += k * 10;

  return penalty;
}

export function encodeQrMatrix(text: string): QrMatrix {
  const bytes = new TextEncoder().encode(text);
  const spec = selectSpec(bytes.length);
  const size = 17 + spec.version * 4;
  const modules = new Int8Array(size * size);
  const isFunc = new Uint8Array(size * size);

  // Finder patterns + separators
  drawFinderPattern(modules, isFunc, size, 0, 0);
  drawFinderPattern(modules, isFunc, size, 0, size - 7);
  drawFinderPattern(modules, isFunc, size, size - 7, 0);

  // Timing patterns
  for (let i = 8; i < size - 8; i++) {
    const dark = i % 2 === 0 ? 1 : 0;
    if (!isFunc[6 * size + i]) {
      modules[6 * size + i] = dark;
      isFunc[6 * size + i] = 1;
    }
    if (!isFunc[i * size + 6]) {
      modules[i * size + 6] = dark;
      isFunc[i * size + 6] = 1;
    }
  }

  // Alignment patterns
  for (const r of spec.alignment) {
    for (const c of spec.alignment) {
      drawAlignmentPattern(modules, isFunc, size, r, c);
    }
  }

  // Reserve format info + fixed dark module
  for (let i = 0; i <= 8; i++) {
    if (i !== 6) {
      isFunc[8 * size + i] = 1;
      isFunc[i * size + 8] = 1;
    }
  }
  for (let i = 0; i <= 7; i++) {
    isFunc[(size - 1 - i) * size + 8] = 1;
    isFunc[8 * size + (size - 8 + i)] = 1;
  }
  modules[(4 * spec.version + 9) * size + 8] = 1;
  isFunc[(4 * spec.version + 9) * size + 8] = 1;

  // Version info for Version >= 7
  if (spec.version >= 7) {
    const vBits = getVersionBits(spec.version);
    for (let i = 0; i < 18; i++) {
      const bit = (vBits >>> i) & 1;
      const a = size - 11 + (i % 3);
      const b = Math.floor(i / 3);
      modules[b * size + a] = bit;
      isFunc[b * size + a] = 1;
      modules[a * size + b] = bit;
      isFunc[a * size + b] = 1;
    }
  }

  // Data + EC codeword placement (right-to-left 2-column zigzag)
  const codewords = buildCodewords(bytes, spec);
  const totalBits = codewords.length * 8;
  let bitIdx = 0;
  let upward = true;
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5;
    for (let vert = 0; vert < size; vert++) {
      const r = upward ? size - 1 - vert : vert;
      for (let j = 0; j < 2; j++) {
        const c = right - j;
        const idx = r * size + c;
        if (isFunc[idx]) continue;
        let val = 0;
        if (bitIdx < totalBits) {
          val = (codewords[bitIdx >>> 3] >>> (7 - (bitIdx & 7))) & 1;
          bitIdx++;
        }
        modules[idx] = val;
      }
    }
    upward = !upward;
  }

  // Evaluate all 8 masks and pick lowest penalty score
  let bestMask = 0;
  let bestPenalty = Infinity;
  let bestModules = modules;
  for (let mask = 0; mask < 8; mask++) {
    const trial = new Int8Array(modules);
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const idx = r * size + c;
        if (!isFunc[idx] && maskBit(mask, r, c)) {
          trial[idx] ^= 1;
        }
      }
    }
    writeFormatInfo(trial, size, mask);
    const penalty = computePenalty(trial, size);
    if (penalty < bestPenalty) {
      bestPenalty = penalty;
      bestMask = mask;
      bestModules = trial;
    }
  }

  void bestMask;
  const out = new Array<boolean>(size * size);
  for (let i = 0; i < out.length; i++) {
    out[i] = bestModules[i] === 1;
  }
  return { version: spec.version, size, modules: out };
}

export function buildQrSvgPath(matrix: QrMatrix, quietZone = 4): { viewBoxSize: number; d: string } {
  const { size, modules } = matrix;
  const parts: string[] = [];
  for (let r = 0; r < size; r++) {
    let c = 0;
    while (c < size) {
      if (!modules[r * size + c]) {
        c++;
        continue;
      }
      const start = c;
      while (c < size && modules[r * size + c]) c++;
      const run = c - start;
      parts.push(`M${start + quietZone},${r + quietZone}h${run}v1h-${run}z`);
    }
  }
  return { viewBoxSize: size + quietZone * 2, d: parts.join('') };
}
