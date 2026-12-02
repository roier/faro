#!/usr/bin/env node
// Generates `assets/faro-diff.gif` (and previews `assets/faro-before-after.svg`)
// using headless Chromium via CDP + a zero-dependency pure-JS GIF89a LZW encoder
// with sub-rect frame differencing and exact Risograph palette quantization.

import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import zlib from "node:zlib";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(__dirname, "..");

const WIDTH = 960;
const HEIGHT = 480;

// --- Minimal PNG Decoder (8-bit RGBA / RGB) using built-in node:zlib ---
function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function decodePng(buf) {
  let offset = 8; // skip PNG signature
  let width = 0;
  let height = 0;
  let colorType = 6;
  const idatChunks = [];

  while (offset < buf.length) {
    const length = buf.readUInt32BE(offset);
    const type = buf.toString("ascii", offset + 4, offset + 8);
    const data = buf.subarray(offset + 8, offset + 8 + length);
    if (type === "IHDR") {
      width = data.readUInt32BE(0);
      height = data.readUInt32BE(4);
      colorType = data[9];
    } else if (type === "IDAT") {
      idatChunks.push(data);
    } else if (type === "IEND") {
      break;
    }
    offset += 12 + length;
  }

  const bpp = colorType === 6 ? 4 : colorType === 2 ? 3 : 4;
  const raw = zlib.inflateSync(Buffer.concat(idatChunks));
  const stride = width * bpp;
  const pixels = new Uint8Array(width * height * 3);
  const prevRow = new Uint8Array(stride);
  const curRow = new Uint8Array(stride);

  for (let y = 0; y < height; y++) {
    const rowStart = y * (stride + 1);
    const filter = raw[rowStart];
    for (let x = 0; x < stride; x++) {
      const val = raw[rowStart + 1 + x];
      const a = x >= bpp ? curRow[x - bpp] : 0;
      const b = prevRow[x];
      const c = x >= bpp ? prevRow[x - bpp] : 0;
      let recon = val;
      if (filter === 1) recon = (val + a) & 0xff;
      else if (filter === 2) recon = (val + b) & 0xff;
      else if (filter === 3) recon = (val + ((a + b) >> 1)) & 0xff;
      else if (filter === 4) recon = (val + paethPredictor(a, b, c)) & 0xff;
      curRow[x] = recon;
    }
    const outRow = y * width * 3;
    for (let px = 0; px < width; px++) {
      pixels[outRow + px * 3] = curRow[px * bpp];
      pixels[outRow + px * 3 + 1] = curRow[px * bpp + 1];
      pixels[outRow + px * 3 + 2] = curRow[px * bpp + 2];
    }
    prevRow.set(curRow);
  }

  return { width, height, rgb: pixels };
}

// --- Exact Risograph Palette (64 colors: 5 anchor inks + anti-aliased blend ramps) ---
function hexToRgb(hex) {
  const n = parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function mixRgb(a, b, t) {
  return [
    Math.round(a[0] + (b[0] - a[0]) * t),
    Math.round(a[1] + (b[1] - a[1]) * t),
    Math.round(a[2] + (b[2] - a[2]) * t),
  ];
}

function buildRisographPalette() {
  const paper = hexToRgb("#FFF9D9");
  const ink = hexToRgb("#1E120D");
  const cobalt = hexToRgb("#103D78");
  const vermilion = hexToRgb("#FE5226");
  const emerald = hexToRgb("#146C3E");

  const colors = [paper, ink, cobalt, vermilion, emerald];
  const pushRamp = (c1, c2, steps) => {
    for (let i = 1; i < steps; i++) {
      colors.push(mixRgb(c1, c2, i / steps));
    }
  };

  // High-precision ramps against paper for crisp anti-aliased typography & strokes
  pushRamp(paper, ink, 14);
  pushRamp(paper, cobalt, 12);
  pushRamp(paper, vermilion, 12);
  pushRamp(paper, emerald, 12);
  // Dark header text blends (white/paper on ink & cobalt)
  pushRamp(ink, vermilion, 5);
  pushRamp(cobalt, emerald, 5);
  pushRamp(vermilion, emerald, 6);

  // Deduplicate and fit into 63 opaque entries (index 63 reserved for GIF delta transparency)
  const unique = [];
  const seen = new Set();
  for (const c of colors) {
    const key = `${c[0]},${c[1]},${c[2]}`;
    if (!seen.has(key)) {
      seen.add(key);
      unique.push(c);
    }
    if (unique.length === 63) break;
  }
  while (unique.length < 64) unique.push(paper);
  return unique;
}

const TRANSPARENT_INDEX = 63;

function quantizeFrame(rgb, palette) {
  const count = rgb.length / 3;
  const indices = new Uint8Array(count);
  const cache = new Map();

  for (let i = 0; i < count; i++) {
    const r = rgb[i * 3];
    const g = rgb[i * 3 + 1];
    const b = rgb[i * 3 + 2];
    const key = (r << 16) | (g << 8) | b;
    let best = cache.get(key);
    if (best === undefined) {
      let bestDist = Infinity;
      best = 0;
      for (let p = 0; p < 63; p++) {
        const dr = r - palette[p][0];
        const dg = g - palette[p][1];
        const db = b - palette[p][2];
        const dist = dr * dr * 2 + dg * dg * 4 + db * db;
        if (dist < bestDist) {
          bestDist = dist;
          best = p;
          if (dist === 0) break;
        }
      }
      cache.set(key, best);
    }
    indices[i] = best;
  }
  return indices;
}

// --- Pure-JS GIF89a LZW Encoder with Sub-Rect Frame Differencing ---
function lzwEncode(indices, minCodeSize) {
  const clearCode = 1 << minCodeSize;
  const eoiCode = clearCode + 1;
  let codeSize = minCodeSize + 1;
  let nextCode = eoiCode + 1;

  const bytes = [];
  let bitBuf = 0;
  let bitCount = 0;

  const writeCode = (code) => {
    bitBuf |= code << bitCount;
    bitCount += codeSize;
    while (bitCount >= 8) {
      bytes.push(bitBuf & 0xff);
      bitBuf >>= 8;
      bitCount -= 8;
    }
  };

  let table = new Map();
  const resetTable = () => {
    table = new Map();
    codeSize = minCodeSize + 1;
    nextCode = eoiCode + 1;
  };

  writeCode(clearCode);
  let prefix = indices[0];

  for (let i = 1; i < indices.length; i++) {
    const k = indices[i];
    const key = (prefix << 8) | k;
    const found = table.get(key);
    if (found !== undefined) {
      prefix = found;
    } else {
      writeCode(prefix);
      if (nextCode < 4096) {
        table.set(key, nextCode++);
        if (nextCode > (1 << codeSize) && codeSize < 12) {
          codeSize++;
        }
      } else {
        writeCode(clearCode);
        resetTable();
      }
      prefix = k;
    }
  }

  writeCode(prefix);
  writeCode(eoiCode);
  if (bitCount > 0) bytes.push(bitBuf & 0xff);

  // Pack into GIF sub-blocks (max 255 bytes each)
  const out = [minCodeSize];
  for (let i = 0; i < bytes.length; i += 255) {
    const chunk = bytes.slice(i, i + 255);
    out.push(chunk.length, ...chunk);
  }
  out.push(0); // block terminator
  return Buffer.from(out);
}

function encodeGif(width, height, palette, frames) {
  const chunks = [];
  const pushU16 = (arr, v) => arr.push(v & 0xff, (v >> 8) & 0xff);

  // Header
  chunks.push(Buffer.from("GIF89a", "ascii"));

  // Logical Screen Descriptor (64-color Global Color Table => size code 5 => 2^(5+1)=64)
  const lsd = [];
  pushU16(lsd, width);
  pushU16(lsd, height);
  lsd.push(0b10000101); // GCT flag=1, color res=0, sort=0, GCT size=5 (64 colors)
  lsd.push(0); // bg color index
  lsd.push(0); // pixel aspect ratio
  chunks.push(Buffer.from(lsd));

  // Global Color Table (64 * 3 bytes)
  const gct = Buffer.alloc(64 * 3);
  for (let i = 0; i < 64; i++) {
    gct[i * 3] = palette[i][0];
    gct[i * 3 + 1] = palette[i][1];
    gct[i * 3 + 2] = palette[i][2];
  }
  chunks.push(gct);

  // NETSCAPE2.0 Infinite Loop Extension
  chunks.push(
    Buffer.from([
      0x21, 0xff, 0x0b,
      0x4e, 0x45, 0x54, 0x53, 0x43, 0x41, 0x50, 0x45, 0x32, 0x2e, 0x30,
      0x03, 0x01, 0x00, 0x00, 0x00,
    ]),
  );

  let prevIndices = null;

  for (let f = 0; f < frames.length; f++) {
    const { indices, delayCs } = frames[f];

    // Compute minimal bounding box of changed pixels vs previous frame
    let minX = 0;
    let minY = 0;
    let maxX = width - 1;
    let maxY = height - 1;

    if (prevIndices !== null) {
      minX = width;
      minY = height;
      maxX = -1;
      maxY = -1;
      for (let y = 0; y < height; y++) {
        const row = y * width;
        for (let x = 0; x < width; x++) {
          if (indices[row + x] !== prevIndices[row + x]) {
            if (x < minX) minX = x;
            if (x > maxX) maxX = x;
            if (y < minY) minY = y;
            if (y > maxY) maxY = y;
          }
        }
      }
      if (maxX < minX) {
        minX = 0;
        minY = 0;
        maxX = 0;
        maxY = 0;
      }
    }

    const subW = maxX - minX + 1;
    const subH = maxY - minY + 1;
    const subIndices = new Uint8Array(subW * subH);
    const useTransparency = prevIndices !== null;
    for (let y = 0; y < subH; y++) {
      const srcRow = (minY + y) * width + minX;
      const dstRow = y * subW;
      if (useTransparency) {
        for (let x = 0; x < subW; x++) {
          const cur = indices[srcRow + x];
          subIndices[dstRow + x] =
            cur === prevIndices[srcRow + x] ? TRANSPARENT_INDEX : cur;
        }
      } else {
        subIndices.set(indices.subarray(srcRow, srcRow + subW), dstRow);
      }
    }

    // Graphic Control Extension (disposal=1 keep previous frame, optional transparency for delta frames)
    const gce = [0x21, 0xf9, 0x04, useTransparency ? 0x05 : 0x04];
    pushU16(gce, delayCs);
    gce.push(useTransparency ? TRANSPARENT_INDEX : 0x00, 0x00);
    chunks.push(Buffer.from(gce));

    // Image Descriptor
    const desc = [0x2c];
    pushU16(desc, minX);
    pushU16(desc, minY);
    pushU16(desc, subW);
    pushU16(desc, subH);
    desc.push(0x00);
    chunks.push(Buffer.from(desc));

    // Image Data (minCodeSize = 6 for 64 colors)
    chunks.push(lzwEncode(subIndices, 6));

    prevIndices = indices;
  }

  // GIF Trailer
  chunks.push(Buffer.from([0x3b]));
  return Buffer.concat(chunks);
}

// --- Risograph Animated SVG Frame Generator (960 x 480) ---
function buildFrameSvg(state) {
  const {
    stageLabel,
    statusBadgeText,
    statusBadgeBg,
    score,
    scoreColor,
    arcRatio, // 0.94..1.0
    haloRadius,
    haloOpacity,
    auditTitle,
    auditSub,
    auditTag,
    auditTagColor,
    rawBytes,
    gzipBytes,
    brotliBytes,
    savedRaw,
    savedGzip,
    savedBrotli,
    rows, // [{ name, status, bytesText, state: 'legacy'|'scanning'|'stripped' }]
    endpointState, // 'legacy'|'scanning'|'clean'
    scanY, // null or y coordinate inside right card
    cmdText,
    cmdActive,
    footerProgress, // 0..1
  } = state;

  const r = 56;
  const circ = 2 * Math.PI * r;
  const dashOn = (circ * arcRatio).toFixed(2);
  const dashOff = (circ * (1 - arcRatio)).toFixed(2);
  const isClean = score === 100;
  const plateStroke = isClean ? "#146C3E" : "#FE5226";
  const platePattern = isClean ? "url(#emerald-dots)" : "url(#vermilion-dots)";

  const rowsMarkup = rows
    .map((row, idx) => {
      const y = 78 + idx * 54;
      let bg = "#FE5226";
      let bgOpacity = 0.11;
      let stroke = "#FE5226";
      let strokeOpacity = 0.3;
      let nameColor = "#1E120D";
      let nameOpacity = 1;
      let strike = "";
      let badgeFill = "#FE5226";
      let badgeTextColor = "#FFF9D9";

      if (row.state === "scanning") {
        bg = "#103D78";
        bgOpacity = 0.14;
        stroke = "#103D78";
        strokeOpacity = 0.85;
        badgeFill = "#103D78";
      } else if (row.state === "stripped") {
        bg = "#146C3E";
        bgOpacity = 0.1;
        stroke = "#146C3E";
        strokeOpacity = 0.35;
        nameOpacity = 0.48;
        strike = ' text-decoration="line-through"';
        badgeFill = "#146C3E";
      }

      return `
      <g transform="translate(22, ${y})">
        <rect x="0" y="0" width="470" height="42" rx="4" fill="${bg}" fill-opacity="${bgOpacity}" stroke="${stroke}" stroke-opacity="${strokeOpacity}" stroke-width="1.4" />
        <text x="14" y="25.5" fill="${nameColor}" opacity="${nameOpacity}"${strike} font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="13" font-weight="700">${row.name}</text>
        <rect x="332" y="9" width="126" height="24" rx="3" fill="${badgeFill}" />
        <text x="395" y="25" text-anchor="middle" fill="${badgeTextColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700">${row.badge}</text>
      </g>`;
    })
    .join("");

  const epBg =
    endpointState === "clean"
      ? "#146C3E"
      : endpointState === "scanning"
        ? "#103D78"
        : "#103D78";
  const epBgOp = endpointState === "clean" ? 0.12 : endpointState === "scanning" ? 0.16 : 0.08;
  const epStroke = endpointState === "clean" ? "#146C3E" : "#103D78";
  const epText =
    endpointState === "clean"
      ? "1P · POST /cdn-cgi/rum? -> HTTP/2 204"
      : endpointState === "scanning"
        ? "REWRITING -> /cdn-cgi/rum ..."
        : "3P · https://cloudflareinsights.com/cdn-cgi/rum";
  const epTag = endpointState === "clean" ? "SAME-ORIGIN" : endpointState === "scanning" ? "REWRITE" : "3RD-PARTY";
  const epTagBg = endpointState === "clean" ? "#146C3E" : endpointState === "scanning" ? "#103D78" : "#FE5226";

  const scanLine =
    scanY !== null
      ? `<g>
          <rect x="14" y="${scanY - 12}" width="486" height="24" fill="#103D78" opacity="0.14" />
          <line x1="14" y1="${scanY}" x2="500" y2="${scanY}" stroke="#FE5226" stroke-width="2.5" />
          <circle cx="14" cy="${scanY}" r="4" fill="#FE5226" />
          <circle cx="500" cy="${scanY}" r="4" fill="#FE5226" />
        </g>`
      : "";

  const progressW = Math.round(864 * footerProgress);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${WIDTH} ${HEIGHT}" width="${WIDTH}" height="${HEIGHT}">
  <defs>
    <pattern id="riso-grain" width="10" height="10" patternUnits="userSpaceOnUse">
      <circle cx="2" cy="2" r="1.1" fill="#1E120D" opacity="0.08" />
    </pattern>
    <pattern id="vermilion-dots" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r="1.3" fill="#FE5226" opacity="0.22" />
    </pattern>
    <pattern id="emerald-dots" width="8" height="8" patternUnits="userSpaceOnUse">
      <circle cx="3" cy="3" r="1.3" fill="#146C3E" opacity="0.22" />
    </pattern>
  </defs>

  <!-- Risograph Butter Paper -->
  <rect width="${WIDTH}" height="${HEIGHT}" fill="#FFF9D9" />
  <rect width="${WIDTH}" height="${HEIGHT}" fill="url(#riso-grain)" />

  <!-- Outer Print Border -->
  <rect x="20" y="20" width="920" height="440" fill="none" stroke="#1E120D" stroke-width="2" />
  <rect x="25" y="25" width="910" height="430" fill="none" stroke="#103D78" stroke-width="1" opacity="0.5" />

  <!-- Corner Registration Marks -->
  <g stroke="#1E120D" stroke-width="1.5" fill="none">
    <path d="M12 36 H28 M20 12 V28" />
    <path d="M932 36 H948 M940 12 V28" />
    <path d="M12 444 H28 M20 452 V468" />
    <path d="M932 444 H948 M940 452 V468" />
  </g>

  <!-- Top Header Strip -->
  <g transform="translate(48, 44)">
    <rect x="0" y="0" width="144" height="24" fill="#103D78" />
    <text x="12" y="16" fill="#FFF9D9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" letter-spacing="1.6">FARO / v1.1.0</text>
    <text x="162" y="18" fill="#103D78" opacity="0.3" font-family="Georgia, 'Times New Roman', serif" font-size="22" font-weight="700">Cloudflare Beacon Audit</text>
    <text x="160" y="16" fill="#1E120D" font-family="Georgia, 'Times New Roman', serif" font-size="22" font-weight="700">Cloudflare Beacon Audit</text>

    <rect x="650" y="0" width="214" height="24" rx="3" fill="${statusBadgeBg}" />
    <text x="757" y="16" text-anchor="middle" fill="#FFF9D9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" letter-spacing="1">${statusBadgeText}</text>
    <line x1="0" y1="34" x2="864" y2="34" stroke="#1E120D" stroke-width="1.5" />
  </g>

  <!-- LEFT COLUMN: LIGHTHOUSE SCORE + LIVE BYTE COUNTERS -->
  <g transform="translate(48, 96)">
    <rect x="7" y="7" width="322" height="316" rx="6" fill="${platePattern}" stroke="${plateStroke}" stroke-width="1.6" />
    <rect x="0" y="0" width="322" height="316" rx="6" fill="#FFF9D9" stroke="#1E120D" stroke-width="2.2" />

    <!-- Header bar -->
    <rect x="0" y="0" width="322" height="34" rx="6" fill="${isClean ? "#103D78" : "#1E120D"}" />
    <rect x="0" y="24" width="322" height="10" fill="${isClean ? "#103D78" : "#1E120D"}" />
    <text x="16" y="21.5" fill="#FFF9D9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700" letter-spacing="1">${stageLabel}</text>

    <!-- Gauge -->
    <g transform="translate(161, 114)">
      ${haloOpacity > 0 ? `<circle cx="0" cy="0" r="${haloRadius}" fill="#146C3E" opacity="${haloOpacity}" />` : ""}
      <circle cx="0" cy="0" r="61" fill="${scoreColor}" opacity="0.1" />
      <circle cx="0" cy="0" r="${r}" fill="#FFF9D9" stroke="#1E120D" stroke-opacity="0.14" stroke-width="9" />
      <circle cx="0" cy="0" r="${r}" fill="none" stroke="${scoreColor}" stroke-width="9" stroke-linecap="round"
        stroke-dasharray="${dashOn} ${dashOff}" transform="rotate(-82)" />
      <text x="0" y="10" text-anchor="middle" fill="${scoreColor}" font-family="Georgia, 'Times New Roman', serif" font-size="46" font-weight="700">${score}</text>
      <text x="0" y="30" text-anchor="middle" fill="#1E120D" opacity="0.72" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" font-weight="700">PERF / 100</text>
    </g>

    <!-- Audit Verdict -->
    <text x="161" y="196" text-anchor="middle" fill="${auditTagColor}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" letter-spacing="1">${auditTag}</text>
    <text x="161" y="216" text-anchor="middle" fill="#1E120D" font-family="Georgia, 'Times New Roman', serif" font-size="18.5" font-weight="700">${auditTitle}</text>
    <text x="161" y="233" text-anchor="middle" fill="#1E120D" opacity="0.78" font-family="ui-sans-serif, system-ui, -apple-system, sans-serif" font-size="12">${auditSub}</text>

    <!-- Live Byte Counters -->
    <line x1="16" y1="248" x2="306" y2="248" stroke="#1E120D" stroke-opacity="0.22" stroke-width="1.2" />
    <g transform="translate(18, 266)" font-family="ui-monospace, SFMono-Regular, Menlo, monospace">
      <text x="0" y="0" fill="#1E120D" opacity="0.65" font-size="10" font-weight="700">RAW</text>
      <text x="102" y="0" fill="#1E120D" opacity="0.65" font-size="10" font-weight="700">GZIP</text>
      <text x="202" y="0" fill="#1E120D" opacity="0.65" font-size="10" font-weight="700">BROTLI</text>

      <text x="0" y="19" fill="#1E120D" font-size="13.5" font-weight="700">${rawBytes.toLocaleString("en-US")} B</text>
      <text x="102" y="19" fill="#1E120D" font-size="13.5" font-weight="700">${gzipBytes.toLocaleString("en-US")} B</text>
      <text x="202" y="19" fill="#1E120D" font-size="13.5" font-weight="700">${brotliBytes.toLocaleString("en-US")} B</text>

      <text x="0" y="36" fill="${savedRaw > 0 ? "#146C3E" : "#FE5226"}" font-size="11" font-weight="700">${savedRaw > 0 ? `-${savedRaw} B` : "baseline"}</text>
      <text x="102" y="36" fill="${savedGzip > 0 ? "#146C3E" : "#FE5226"}" font-size="11" font-weight="700">${savedGzip > 0 ? `-${savedGzip} B` : "baseline"}</text>
      <text x="202" y="36" fill="${savedBrotli > 0 ? "#146C3E" : "#FE5226"}" font-size="11" font-weight="700">${savedBrotli > 0 ? `-${savedBrotli} B` : "baseline"}</text>
    </g>
  </g>

  <!-- RIGHT COLUMN: LIVE POLYFILL STRIPPING ENGINE -->
  <g transform="translate(398, 96)">
    <rect x="7" y="7" width="514" height="316" rx="6" fill="url(#emerald-dots)" stroke="#103D78" stroke-width="1.6" />
    <rect x="0" y="0" width="514" height="316" rx="6" fill="#FFF9D9" stroke="#1E120D" stroke-width="2.2" />

    <!-- Terminal / Engine Bar -->
    <rect x="0" y="0" width="514" height="34" rx="6" fill="#1E120D" />
    <rect x="0" y="24" width="514" height="10" fill="#1E120D" />
    <circle cx="18" cy="17" r="4.5" fill="#FE5226" />
    <circle cx="33" cy="17" r="4.5" fill="#FFF9D9" opacity="0.65" />
    <circle cx="48" cy="17" r="4.5" fill="#146C3E" />
    <text x="66" y="21.5" fill="#FFF9D9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11.5" font-weight="700">${cmdText}</text>
    ${cmdActive ? `<rect x="442" y="7" width="58" height="20" rx="3" fill="#FE5226" /><text x="471" y="21" text-anchor="middle" fill="#FFF9D9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10" font-weight="700">ACTIVE</text>` : ""}

    <!-- Section label -->
    <text x="22" y="64" fill="#103D78" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700" letter-spacing="1">LIVE BEACON POLYFILL SCANNER (static.cloudflareinsights.com)</text>

    <!-- 3 Polyfill Rows -->
    ${rowsMarkup}

    <!-- Row 4: RUM Endpoint Rewrite -->
    <g transform="translate(22, 246)">
      <rect x="0" y="0" width="470" height="46" rx="4" fill="${epBg}" fill-opacity="${epBgOp}" stroke="${epStroke}" stroke-opacity="0.45" stroke-width="1.4" />
      <text x="14" y="18" fill="#103D78" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="9.5" font-weight="700" letter-spacing="1">RUM INGEST ENDPOINT</text>
      <text x="14" y="36" fill="${endpointState === "clean" ? "#146C3E" : "#1E120D"}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="12" font-weight="700">${epText}</text>
      <rect x="360" y="11" width="98" height="24" rx="3" fill="${epTagBg}" />
      <text x="409" y="27" text-anchor="middle" fill="#FFF9D9" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="10.5" font-weight="700">${epTag}</text>
    </g>

    ${scanLine}
  </g>

  <!-- Bottom Progress & Spec Bar -->
  <g transform="translate(48, 430)">
    <rect x="0" y="0" width="864" height="4" rx="2" fill="#1E120D" opacity="0.14" />
    <rect x="0" y="0" width="${progressW}" height="4" rx="2" fill="${isClean ? "#146C3E" : "#103D78"}" />
    <text x="0" y="20" fill="#1E120D" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700">ZERO RUNTIME DEPS · 0.63 ms STRIP · node --check PASS · lab.roier.systems/faro</text>
    <text x="864" y="20" text-anchor="end" fill="${isClean ? "#146C3E" : "#FE5226"}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-size="11" font-weight="700">${isClean ? "LIGHTHOUSE 100 / 100" : "LIGHTHOUSE 99 / 100"}</text>
  </g>
</svg>`;
}

function buildAnimationTimeline() {
  const baseBefore = {
    stageLabel: "BEFORE · beacon.min.js",
    statusBadgeText: "LEGACY JS · 3 POLYFILLS",
    statusBadgeBg: "#FE5226",
    score: 99,
    scoreColor: "#FE5226",
    arcRatio: 0.94,
    haloRadius: 62,
    haloOpacity: 0,
    auditTitle: "Legacy JavaScript",
    auditSub: "3 guarded polyfills detected",
    auditTag: "LIGHTHOUSE FAIL",
    auditTagColor: "#FE5226",
    rawBytes: 31853,
    gzipBytes: 10260,
    brotliBytes: 9322,
    savedRaw: 0,
    savedGzip: 0,
    savedBrotli: 0,
    endpointState: "legacy",
    scanY: null,
    cmdText: "$ npx github:roier/faro --out public/metrics.js",
    cmdActive: false,
    footerProgress: 0.08,
    rows: [
      { name: "Array.prototype.findLast", badge: "235 B · LEGACY", state: "legacy" },
      { name: "Array.prototype.at", badge: "234 B · LEGACY", state: "legacy" },
      { name: "Array.prototype.includes", badge: "297 B · LEGACY", state: "legacy" },
    ],
  };

  const frames = [];

  // 1. Hold BEFORE state clearly (1.7s)
  frames.push({ delayCs: 170, state: baseBefore });

  // 2. Activate command & start scanner sweep
  frames.push({
    delayCs: 22,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "STRIPPING POLYFILLS...",
      statusBadgeBg: "#103D78",
      scanY: 74,
      footerProgress: 0.18,
    },
  });

  // 3. Scan & strip Row 1: Array.prototype.findLast (-235 B, +6 B void 0 => -229 B)
  frames.push({
    delayCs: 18,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "STRIPPING 1 / 3...",
      statusBadgeBg: "#103D78",
      scanY: 99,
      footerProgress: 0.28,
      rows: [
        { name: "Array.prototype.findLast", badge: "SCANNING...", state: "scanning" },
        { name: "Array.prototype.at", badge: "234 B · LEGACY", state: "legacy" },
        { name: "Array.prototype.includes", badge: "297 B · LEGACY", state: "legacy" },
      ],
    },
  });
  frames.push({
    delayCs: 32,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "STRIPPED 1 / 3 (-229 B)",
      statusBadgeBg: "#103D78",
      auditSub: "2 guarded polyfills remaining",
      rawBytes: 31624,
      gzipBytes: 10196,
      brotliBytes: 9258,
      savedRaw: 229,
      savedGzip: 64,
      savedBrotli: 64,
      scanY: 122,
      footerProgress: 0.38,
      rows: [
        { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
        { name: "Array.prototype.at", badge: "234 B · LEGACY", state: "legacy" },
        { name: "Array.prototype.includes", badge: "297 B · LEGACY", state: "legacy" },
      ],
    },
  });

  // 4. Scan & strip Row 2: Array.prototype.at (-234 B, +6 B void 0 => -228 B, total -457 B)
  frames.push({
    delayCs: 18,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "STRIPPING 2 / 3...",
      statusBadgeBg: "#103D78",
      auditSub: "2 guarded polyfills remaining",
      rawBytes: 31624,
      gzipBytes: 10196,
      brotliBytes: 9258,
      savedRaw: 229,
      savedGzip: 64,
      savedBrotli: 64,
      scanY: 153,
      footerProgress: 0.48,
      rows: [
        { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
        { name: "Array.prototype.at", badge: "SCANNING...", state: "scanning" },
        { name: "Array.prototype.includes", badge: "297 B · LEGACY", state: "legacy" },
      ],
    },
  });
  frames.push({
    delayCs: 32,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "STRIPPED 2 / 3 (-457 B)",
      statusBadgeBg: "#103D78",
      auditSub: "1 guarded polyfill remaining",
      rawBytes: 31396,
      gzipBytes: 10132,
      brotliBytes: 9194,
      savedRaw: 457,
      savedGzip: 128,
      savedBrotli: 128,
      scanY: 176,
      footerProgress: 0.58,
      rows: [
        { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
        { name: "Array.prototype.at", badge: "STRIPPED -234 B", state: "stripped" },
        { name: "Array.prototype.includes", badge: "297 B · LEGACY", state: "legacy" },
      ],
    },
  });

  // 5. Scan & strip Row 3: Array.prototype.includes (-297 B, +6 B void 0 => -291 B, total -748 B)
  frames.push({
    delayCs: 18,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "STRIPPING 3 / 3...",
      statusBadgeBg: "#103D78",
      auditSub: "1 guarded polyfill remaining",
      rawBytes: 31396,
      gzipBytes: 10132,
      brotliBytes: 9194,
      savedRaw: 457,
      savedGzip: 128,
      savedBrotli: 128,
      scanY: 207,
      footerProgress: 0.68,
      rows: [
        { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
        { name: "Array.prototype.at", badge: "STRIPPED -234 B", state: "stripped" },
        { name: "Array.prototype.includes", badge: "SCANNING...", state: "scanning" },
      ],
    },
  });
  frames.push({
    delayCs: 32,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "0 POLYFILLS REMAINING",
      statusBadgeBg: "#103D78",
      auditSub: "Rewriting RUM ingest endpoint...",
      rawBytes: 31105,
      gzipBytes: 10078,
      brotliBytes: 9138,
      savedRaw: 748,
      savedGzip: 182,
      savedBrotli: 184,
      scanY: 232,
      footerProgress: 0.78,
      rows: [
        { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
        { name: "Array.prototype.at", badge: "STRIPPED -234 B", state: "stripped" },
        { name: "Array.prototype.includes", badge: "STRIPPED -297 B", state: "stripped" },
      ],
    },
  });

  // 6. Rewrite RUM Endpoint -> /cdn-cgi/rum (-30 B => net -778 B)
  frames.push({
    delayCs: 20,
    state: {
      ...baseBefore,
      cmdActive: true,
      statusBadgeText: "REWRITING ENDPOINT...",
      statusBadgeBg: "#103D78",
      auditSub: "Pointing beacon -> /cdn-cgi/rum",
      rawBytes: 31105,
      gzipBytes: 10078,
      brotliBytes: 9138,
      savedRaw: 748,
      savedGzip: 182,
      savedBrotli: 184,
      endpointState: "scanning",
      scanY: 268,
      footerProgress: 0.88,
      rows: [
        { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
        { name: "Array.prototype.at", badge: "STRIPPED -234 B", state: "stripped" },
        { name: "Array.prototype.includes", badge: "STRIPPED -297 B", state: "stripped" },
      ],
    },
  });

  // 7. Gauge closes smoothly 99 -> 100 in Emerald
  const afterBase = {
    stageLabel: "AFTER · FARO /metrics.js",
    statusBadgeText: "PASS · 0 POLYFILLS · 100",
    statusBadgeBg: "#146C3E",
    score: 100,
    scoreColor: "#146C3E",
    arcRatio: 1.0,
    haloRadius: 68,
    haloOpacity: 0.24,
    auditTitle: "0 Legacy Polyfills",
    auditSub: "Clean first-party /metrics.js",
    auditTag: "LIGHTHOUSE PASS",
    auditTagColor: "#146C3E",
    rawBytes: 31075,
    gzipBytes: 10067,
    brotliBytes: 9127,
    savedRaw: 778,
    savedGzip: 193,
    savedBrotli: 195,
    endpointState: "clean",
    scanY: null,
    cmdText: "[faro] wrote public/metrics.js (-778 B, 0 polyfills)",
    cmdActive: false,
    footerProgress: 1.0,
    rows: [
      { name: "Array.prototype.findLast", badge: "STRIPPED -235 B", state: "stripped" },
      { name: "Array.prototype.at", badge: "STRIPPED -234 B", state: "stripped" },
      { name: "Array.prototype.includes", badge: "STRIPPED -297 B", state: "stripped" },
    ],
  };

  frames.push({
    delayCs: 12,
    state: {
      ...afterBase,
      arcRatio: 0.97,
      haloRadius: 63,
      haloOpacity: 0.14,
      footerProgress: 0.94,
    },
  });
  frames.push({
    delayCs: 14,
    state: {
      ...afterBase,
      arcRatio: 1.0,
      haloRadius: 72,
      haloOpacity: 0.28,
      footerProgress: 1.0,
    },
  });

  // 8. Hold crisp AFTER state (2.7s)
  frames.push({
    delayCs: 270,
    state: {
      ...afterBase,
      haloRadius: 67,
      haloOpacity: 0.18,
    },
  });

  return frames;
}

// --- Headless Chromium CDP Client (Single Instance, Zero External Deps) ---
function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    "/home/dev/.cache/ms-playwright/chromium-1248/chrome-linux64/chrome",
  ].filter(Boolean);
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  throw new Error("Playwright Chromium binary not found");
}

async function launchChromeCdp(chromeBin) {
  const port = 9333 + Math.floor(Math.random() * 400);
  const proc = spawn(
    chromeBin,
    [
      "--headless=new",
      "--disable-gpu",
      "--no-sandbox",
      "--disable-dev-shm-usage",
      "--hide-scrollbars",
      `--remote-debugging-port=${port}`,
      `--window-size=${WIDTH},${HEIGHT}`,
      "about:blank",
    ],
    { stdio: ["ignore", "ignore", "pipe"] },
  );

  // Poll /json/list until CDP is ready
  let target = null;
  for (let i = 0; i < 60; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/json/list`);
      if (res.ok) {
        const list = await res.json();
        target = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
        if (target) break;
      }
    } catch {
      // wait
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  if (!target) {
    proc.kill("SIGKILL");
    throw new Error("Timed out waiting for Chromium CDP");
  }

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.addEventListener("open", resolve, { once: true });
    ws.addEventListener("error", reject, { once: true });
  });

  let nextId = 1;
  const pending = new Map();
  ws.addEventListener("message", (evt) => {
    const msg = JSON.parse(String(evt.data));
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId++;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });

  return { proc, ws, send };
}

async function main() {
  const chromeBin = findChrome();
  const { proc, ws, send } = await launchChromeCdp(chromeBin);

  try {
    await send("Page.enable");
    await send("Emulation.setDeviceMetricsOverride", {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false,
    });

    const timeline = buildAnimationTimeline();
    const palette = buildRisographPalette();
    const encodedFrames = [];

    for (let i = 0; i < timeline.length; i++) {
      const { delayCs, state } = timeline[i];
      const svg = buildFrameSvg(state);
      const html = `<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:#FFF9D9">${svg}</body></html>`;
      await send("Page.setDocumentContent", {
        frameId: (await send("Page.getFrameTree")).frameTree.frame.id,
        html,
      });
      await send("Runtime.evaluate", {
        expression: "new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r)))",
        awaitPromise: true,
      });
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      const pngBuf = Buffer.from(data, "base64");
      const decoded = decodePng(pngBuf);
      const indices = quantizeFrame(decoded.rgb, palette);
      encodedFrames.push({ indices, delayCs });

      // Save key frames to /tmp for visual inspection if requested
      if (process.env.SAVE_DEBUG_FRAMES && (i === 0 || i === 5 || i === timeline.length - 1)) {
        fs.writeFileSync(`/tmp/faro-gif-frame-${i}.png`, pngBuf);
      }
    }

    const gifBuf = encodeGif(WIDTH, HEIGHT, palette, encodedFrames);
    const outPath = path.join(root, "assets/faro-diff.gif");
    fs.writeFileSync(outPath, gifBuf);
    console.log(
      `[faro gif] wrote ${path.relative(root, outPath)} (${(gifBuf.byteLength / 1024).toFixed(1)} KiB, ${encodedFrames.length} frames, ${WIDTH}x${HEIGHT})`,
    );

    // Also render updated SVG preview if requested
    if (process.env.SAVE_DEBUG_FRAMES) {
      await send("Emulation.setDeviceMetricsOverride", {
        width: 1200,
        height: 540,
        deviceScaleFactor: 1,
        mobile: false,
      });
      const svgContent = fs.readFileSync(path.join(root, "assets/faro-before-after.svg"), "utf8");
      await send("Page.setDocumentContent", {
        frameId: (await send("Page.getFrameTree")).frameTree.frame.id,
        html: `<!doctype html><html><body style="margin:0;padding:0;overflow:hidden;background:#FFF9D9">${svgContent}</body></html>`,
      });
      const { data } = await send("Page.captureScreenshot", { format: "png" });
      fs.writeFileSync("/tmp/faro-svg-preview-v2.png", Buffer.from(data, "base64"));
    }
  } finally {
    ws.close();
    proc.kill("SIGKILL");
  }
}

main().catch((err) => {
  console.error("[faro gif] error:", err);
  process.exit(1);
});
