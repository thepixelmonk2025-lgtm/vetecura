/**
 * ISO/IEC 15417 Code 128 Auto Vector Barcode Generator.
 * Automatically switches between Code 128 Subset B (alphanumeric) and Subset C (double-density digits)
 * to generate compact, extra-thick, razor-sharp 1D line barcodes (like D-Mart / Supermarket scanners).
 * 
 * Features:
 * - Code 128 Auto (Subset B + Subset C numeric compression)
 * - shape-rendering="crispEdges" for zero anti-aliasing blur (vital for mobile phone camera scanning)
 * - 20-module quiet zones on both sides
 * - Standard charset=utf-8 SVG Data URL
 */

const CODE128_PATTERNS: string[] = [
  "212222", "222122", "222221", "121223", "121322", "131222", "122213", "122312", "132212", "221213", // 0-9
  "221312", "231212", "112232", "122132", "122231", "113222", "123122", "123221", "223211", "221132", // 10-19
  "221231", "213212", "223112", "312131", "311222", "321122", "321221", "312212", "322112", "322211", // 20-29
  "212123", "212321", "232121", "111323", "131123", "131321", "112313", "132113", "132311", "211313", // 30-39
  "231113", "231311", "112133", "112331", "132131", "113123", "113321", "133121", "313121", "211331", // 40-49
  "231131", "213113", "213311", "213131", "311123", "311321", "331121", "312113", "312311", "332111", // 50-59
  "314111", "221411", "431111", "111224", "111422", "121124", "121421", "141122", "141221", "112214", // 60-69
  "112412", "122114", "122411", "142112", "142211", "241211", "221114", "413111", "241112", "134111", // 70-79
  "111242", "121142", "121241", "114212", "124112", "124211", "411212", "421112", "421211", "212141", // 80-89
  "214121", "412121", "111143", "111341", "131141", "114113", "114311", "411113", "411311", "113141", // 90-99
  "114131", "311141", "411131", "211412", "211214", "211232", "2331112" // 100-106 (103=StartA, 104=StartB, 105=StartC, 106=Stop)
];

const START_B = 104;
const START_C = 105;
const CODE_B = 100;
const CODE_C = 99;
const STOP = 106;

/**
 * Encode arbitrary ASCII text into optimal Code 128 symbol values.
 * Automatically utilizes Set C for consecutive digit pairs to reduce barcode width.
 */
function encodeCode128Symbols(rawText: string): number[] {
  // Filter to valid printable ASCII (32 to 126)
  const text = (rawText || "VETECURA")
    .split("")
    .filter((c) => {
      const code = c.charCodeAt(0);
      return code >= 32 && code <= 126;
    })
    .join("");

  const tokens: number[] = [];
  let i = 0;
  let inC = false;

  // Check if string begins with 4 or more digits
  let startDigits = 0;
  while (startDigits < text.length && text[startDigits] >= '0' && text[startDigits] <= '9') {
    startDigits++;
  }

  if (startDigits >= 4 && startDigits % 2 === 0) {
    inC = true;
    tokens.push(START_C);
  } else {
    inC = false;
    tokens.push(START_B);
  }

  while (i < text.length) {
    if (!inC) {
      // Lookahead: check if there are 4 or more consecutive digits
      let digitCount = 0;
      let j = i;
      while (j < text.length && text[j] >= '0' && text[j] <= '9') {
        digitCount++;
        j++;
      }

      // If at least 4 digits ahead, switch to Set C for double-density compression
      if (digitCount >= 4) {
        tokens.push(CODE_C);
        inC = true;
        continue;
      } else {
        tokens.push(text.charCodeAt(i) - 32);
        i++;
      }
    } else {
      // In Set C: read pair of digits
      if (
        i + 1 < text.length &&
        text[i] >= '0' && text[i] <= '9' &&
        text[i + 1] >= '0' && text[i + 1] <= '9'
      ) {
        const val = parseInt(text.slice(i, i + 2), 10);
        tokens.push(val);
        i += 2;
      } else {
        // Less than 2 digits left or non-digit encountered: switch back to Set B
        tokens.push(CODE_B);
        inC = false;
      }
    }
  }

  // Modulo 103 checksum calculation: (Start + sum(pos * val)) % 103
  let checksum = tokens[0];
  for (let idx = 1; idx < tokens.length; idx++) {
    checksum += idx * tokens[idx];
  }
  checksum = checksum % 103;

  tokens.push(checksum);
  tokens.push(STOP);

  return tokens;
}

/**
 * Generate a complete, scannable Code 128 SVG markup string.
 */
export function generateCode128Svg(text: string, height = 80): string {
  const symbols = encodeCode128Symbols(text);

  // Quiet zones (20 modules of white space on left and right for mobile cameras)
  const quietZone = 20;
  let currentX = quietZone;
  const barRects: string[] = [];

  for (let sIdx = 0; sIdx < symbols.length; sIdx++) {
    const pattern = CODE128_PATTERNS[symbols[sIdx]];
    if (!pattern) continue;

    for (let pIdx = 0; pIdx < pattern.length; pIdx++) {
      const width = parseInt(pattern[pIdx], 10);
      const isBar = pIdx % 2 === 0; // Even indices are bars (black), odd are spaces

      if (isBar) {
        barRects.push(`<rect x="${currentX}" y="0" width="${width}" height="${height}" fill="#000000" />`);
      }
      currentX += width;
    }
  }

  const totalWidth = currentX + quietZone;

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${totalWidth} ${height}" preserveAspectRatio="none" shape-rendering="crispEdges" style="width: 100%; height: 100%; display: block;"><rect width="${totalWidth}" height="${height}" fill="#ffffff" />${barRects.join("")}</svg>`;
}

/**
 * Generate a base64 / utf8 Data URL for directly embedding in <img src="..." />.
 */
export function generateCode128DataUrl(text: string, height = 80): string {
  const svg = generateCode128Svg(text, height);
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
