/*
 * colorUtils.js
 *
 * This file is part of ChromaLeon GNOME Shell Extension.
 * https://github.com/Fabito02/ChromaLeon
 *
 * This program is free software: you can redistribute it and/or modify
 * it under the terms of the GNU General Public License as published by
 * the Free Software Foundation, either version 3 of the License, or
 * (at your option) any later version.
 *
 * This program is distributed in the hope that it will be useful,
 * but WITHOUT ANY WARRANTY; without even the implied warranty of
 * MERCHANTABILITY or FITNESS FOR A PARTICULAR PURPOSE. See the
 * GNU General Public License for more details.
 *
 * You should have received a copy of the GNU General Public License
 * along with this program. If not, see <https://www.gnu.org/licenses/>.
 *
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import Gio from "gi://Gio";
import GLib from "gi://GLib";
import GdkPixbuf from "gi://GdkPixbuf";

export const PAIRED_COLOR_VERSION = 5;

export function calculateWallpaperColors(uri) {
  return new Promise((resolve) => {
    if (!uri || !uri.startsWith("file://")) {
      resolve(null);
      return;
    }

    const file = Gio.File.new_for_uri(uri);

    file.read_async(GLib.PRIORITY_DEFAULT, null, (source_object, res) => {
      try {
        const stream = source_object.read_finish(res);

        GdkPixbuf.Pixbuf.new_from_stream_at_scale_async(
          stream,
          64,
          64,
          true,
          null,
          (obj, asyncRes) => {
            try {
              const pixbuf = GdkPixbuf.Pixbuf.new_from_stream_finish(asyncRes);
              stream.close_async(GLib.PRIORITY_DEFAULT, null, () => {});
              resolve(_processPixbufColors(pixbuf));
            } catch (_e) {
              stream.close_async(GLib.PRIORITY_DEFAULT, null, () => {});
              resolve(null);
            }
          },
        );
      } catch (_e) {
        resolve(null);
      }
    });
  });
}

export async function calculateVibrantColor(uri) {
  const colors = await calculateWallpaperColors(uri);
  return colors?.vibrant ?? null;
}

export function _getRelativeLuminance(r, g, b) {
  const adjustChannel = (color) => {
    return color <= 0.04045
      ? color / 12.92
      : Math.pow((color + 0.055) / 1.055, 2.4);
  };

  return (
    0.2126 * adjustChannel(r) +
    0.7152 * adjustChannel(g) +
    0.0722 * adjustChannel(b)
  );
}

export function _getContrastRatio(lum1, lum2) {
  const brightest = Math.max(lum1, lum2);
  const darkest = Math.min(lum1, lum2);
  const ratio = (brightest + 0.05) / (darkest + 0.05);

  return Math.round(ratio * 100) / 100;
}

export function _adjustContrast(color) {
  let { r, g, b } = hslToRgb(color.h, color.s, color.l);
  let luminance = _getRelativeLuminance(r, g, b);
  let l = color.l;
  const initialL = l;
  const lightBgLuminance = 0.957;
  const darkBgLuminance = 0.037;

  if (_getContrastRatio(luminance, lightBgLuminance) < 3) {
    while (_getContrastRatio(luminance, lightBgLuminance) < 3 && l > 0) {
      l--;
      let rgb = hslToRgb(color.h, color.s, l);
      luminance = _getRelativeLuminance(rgb.r, rgb.g, rgb.b);
    }
  } else if (_getContrastRatio(luminance, darkBgLuminance) < 3) {
    while (_getContrastRatio(luminance, darkBgLuminance) < 3 && l < 100) {
      l++;
      let rgb = hslToRgb(color.h, color.s, l);
      luminance = _getRelativeLuminance(rgb.r, rgb.g, rgb.b);
    }
  }

  const lightnessShift = Math.abs(l - initialL);
  const isDeepDark = initialL < 15;
  const isBrightLight = initialL > 85;
  const isMutedColor = color.s >= 8 && color.s < 35;

  if (isDeepDark) {
    color.s = Math.round(color.s * (initialL / 15));
  } else if (isBrightLight) {
    color.s = Math.round(color.s * ((100 - initialL) / 15));
  } else if (lightnessShift > 10 && isMutedColor) {
    const boostFactor = 1 + (lightnessShift / 50) * 0.4;
    color.s = Math.min(45, Math.round(color.s * boostFactor));
  }

  color.l = l;
  const finalRgb = hslToRgb(color.h, color.s, color.l);
  color.hex = `#${toHex(finalRgb.r)}${toHex(finalRgb.g)}${toHex(finalRgb.b)}`;

  return true;
}

export function _processPixbufColors(pixbuf) {
  let pixels = pixbuf.get_pixels();
  let rowstride = pixbuf.get_rowstride();
  let channels = pixbuf.get_n_channels();
  let width = pixbuf.get_width();
  let height = pixbuf.get_height();
  let totalPixels = width * height;
  let colorMap = new Map();

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let offset = y * rowstride + x * channels;
      let r = pixels[offset],
        g = pixels[offset + 1],
        b = pixels[offset + 2];
      let [h, s, l] = rgbToHsl(r, g, b);

      let step = 24;
      let qr = Math.min(255, Math.floor(r / step) * step + step / 2);
      let qg = Math.min(255, Math.floor(g / step) * step + step / 2);
      let qb = Math.min(255, Math.floor(b / step) * step + step / 2);

      let hex = `#${Math.floor(qr).toString(16).padStart(2, "0")}${Math.floor(qg).toString(16).padStart(2, "0")}${Math.floor(qb).toString(16).padStart(2, "0")}`;

      if (!colorMap.has(hex)) {
        colorMap.set(hex, {
          count: 0,
          h: h,
          s: s,
          l: l,
          rSum: 0,
          gSum: 0,
          bSum: 0,
        });
      }
      const entry = colorMap.get(hex);
      entry.count += 1;
      entry.rSum += r;
      entry.gSum += g;
      entry.bSum += b;
    }
  }

  let colorsList = [];
  for (let [hex, data] of colorMap.entries()) {
    colorsList.push({
      hex: hex,
      count: data.count,
      h: data.h,
      s: data.s,
      l: data.l,
    });
  }

  if (colorsList.length === 0) return null;

  let dominant = colorsList[0];
  for (let color of colorsList) {
    if (color.count > dominant.count) {
      dominant = color;
    }
  }

  let vibrantRanking = [...colorsList].sort((a, b) => {
    let lScoreA = 1 - Math.abs(a.l - 50) / 50;
    let lScoreB = 1 - Math.abs(b.l - 50) / 50;
    let scoreA = a.s * a.s * lScoreA * Math.log(a.count + 1);
    let scoreB = b.s * b.s * lScoreB * Math.log(b.count + 1);
    return scoreB - scoreA;
  });

  let chosen = null;
  let weightD = dominant.s * (1 - Math.abs(dominant.l - 50) / 50);

  for (let color of vibrantRanking) {
    let weight = color.s * (1 - Math.abs(color.l - 50) / 50);
    let diff = weight - weightD;

    if (diff > 0) {
      let ratio = Math.min(1.0, diff / 50.0);
      let minPct = 0.1 - 0.1 * ratio;
      let minCount = Math.floor(totalPixels * minPct);

      if (color.count >= minCount) {
        chosen = color;
        break;
      }
    }
  }

  if (chosen === null) {
    chosen = dominant;
  }

  const vibrantCopy = { ...chosen };
  _adjustContrast(vibrantCopy);

  const hueDistance = (h1, h2) => {
    const d = Math.abs(h1 - h2);
    return Math.min(d, 360 - d);
  };

  const bucketLuminance = (c) => {
    const rgb = hslToRgb(c.h, c.s, c.l);
    return _getRelativeLuminance(rgb.r, rgb.g, rgb.b);
  };

  const avgColorsList = [];
  let avgDominant = null;
  for (const [hex, data] of colorMap.entries()) {
    const avgR = data.rSum / data.count;
    const avgG = data.gSum / data.count;
    const avgB = data.bSum / data.count;
    const [avgH, avgS, avgL] = rgbToHsl(avgR, avgG, avgB);
    const bucket = {
      hex,
      count: data.count,
      h: avgH,
      s: avgS,
      l: avgL,
    };
    avgColorsList.push(bucket);
    if (!avgDominant || bucket.count > avgDominant.count) {
      avgDominant = bucket;
    }
  }

  const chromaticBuckets = avgColorsList.filter(
    (c) => c.s >= 10 && c.l >= 8 && c.l <= 92,
  );

  // Greedily group chromatic buckets into non-overlapping hue families (~44° wide).
  const FAMILY_RADIUS = 22;
  const unassigned = new Set(chromaticBuckets);
  const hueFamilies = [];

  while (unassigned.size > 0) {
    let bestBinCenter = 0;
    let bestBinCount = -1;

    for (let bin = 0; bin < 36; bin++) {
      const center = bin * 10 + 5;
      let count = 0;
      for (const b of unassigned) {
        if (hueDistance(b.h, center) <= FAMILY_RADIUS) {
          count += b.count;
        }
      }
      if (count > bestBinCount) {
        bestBinCount = count;
        bestBinCenter = center;
      }
    }

    if (bestBinCount <= 0) break;

    const members = [];
    let totalCount = 0;
    let sinSum = 0;
    let cosSum = 0;

    for (const b of unassigned) {
      if (hueDistance(b.h, bestBinCenter) <= FAMILY_RADIUS) {
        members.push(b);
        totalCount += b.count;
        const rad = (b.h * Math.PI) / 180;
        sinSum += Math.sin(rad) * b.count;
        cosSum += Math.cos(rad) * b.count;
      }
    }

    for (const m of members) {
      unassigned.delete(m);
    }

    const centerHue =
      ((Math.atan2(sinSum, cosSum) * 180) / Math.PI + 360) % 360;
    hueFamilies.push({
      centerHue,
      totalCount,
      buckets: members,
    });
  }

  hueFamilies.sort((a, b) => b.totalCount - a.totalCount);

  const hasChromaticDominant =
    hueFamilies.length > 0 && hueFamilies[0].totalCount >= totalPixels * 0.02;
  const dominantFamily = hasChromaticDominant ? hueFamilies[0] : null;

  let dominantCandidate = avgDominant ?? dominant;
  if (dominantFamily) {
    dominantCandidate = dominantFamily.buckets.reduce((best, b) =>
      b.count > best.count ? b : best,
    );
  }
  const dominantCopy = { ...dominantCandidate };
  _adjustContrast(dominantCopy);

  const domLum = bucketLuminance(dominantCandidate);
  const minClusterPixels = Math.max(12, Math.floor(totalPixels * 0.004));

  // Build ranked secondary hue-family candidates (excluding dominant family and adjacent hues).
  const rankedCandidates = [];
  for (const family of hueFamilies) {
    if (family === dominantFamily) continue;
    if (family.totalCount < minClusterPixels) continue;
    if (
      dominantFamily &&
      hueDistance(family.centerHue, dominantFamily.centerHue) < 40
    ) {
      continue;
    }

    let rep = null;
    let bestRepWeight = -1;
    for (const c of family.buckets) {
      if (c.s < 20 || c.l < 18 || c.l > 88) continue;

      const repSat = Math.pow(c.s / 100, 1.4);
      let repL = 1.0;
      if (c.l < 35) repL = Math.max(0.25, c.l / 35);
      else if (c.l > 80) repL = Math.max(0.45, 1 - (c.l - 80) / 25);

      const repWeight =
        repSat * repL * Math.pow(c.count / family.totalCount, 0.25);
      if (repWeight > bestRepWeight) {
        bestRepWeight = repWeight;
        rep = c;
      }
    }

    if (rep) {
      rankedCandidates.push({ family, rep });
    }
  }

  let bestHighlight = null;
  let bestScore = -1;

  for (let rank = 0; rank < rankedCandidates.length; rank++) {
    const { family, rep } = rankedCandidates[rank];
    const clusterPct = family.totalCount / totalPixels;
    const areaScore = Math.pow(clusterPct, 0.45);
    const dominanceRankBonus = rank === 0 ? 1.35 : rank === 1 ? 1.15 : 1.0;
    const satScore = Math.pow(rep.s / 100, 1.3);

    let lScore = 1.0;
    if (rep.l < 35) lScore = Math.max(0.2, rep.l / 35);
    else if (rep.l > 80) lScore = Math.max(0.4, 1 - (rep.l - 80) / 25);

    const hueDiff = dominantFamily
      ? hueDistance(family.centerHue, dominantFamily.centerHue)
      : 180;
    const hueBonus =
      0.55 + 0.75 * Math.sin(((Math.min(hueDiff, 180) / 180) * Math.PI) / 2);
    const lumDiff = Math.abs(bucketLuminance(rep) - domLum);
    const lumContrastBonus = 1 + 0.25 * Math.min(1, lumDiff * 1.5);

    const score =
      areaScore *
      dominanceRankBonus *
      satScore *
      lScore *
      hueBonus *
      lumContrastBonus;

    if (score > bestScore) {
      bestScore = score;
      bestHighlight = rep;
    }
  }

  // Mirror ChromaLeon's 8 main visible WallpaperPage swatches so paired auto colors always highlight a visible swatch.
  const paletteSource = colorsList.map((c) => ({ ...c }));
  const paletteVibrant = [...paletteSource].sort((a, b) => {
    const scoreA =
      a.s * a.s * (1 - Math.abs(a.l - 50) / 50) * Math.log(a.count + 1);
    const scoreB =
      b.s * b.s * (1 - Math.abs(b.l - 50) / 50) * Math.log(b.count + 1);
    return scoreB - scoreA;
  });

  const palette = [];
  const paletteHexes = new Set();
  const isTooSimilarToPalette = (color) =>
    palette.some(
      (used) =>
        hueDistance(color.h, used.h) < 25 &&
        Math.abs(color.s - used.s) < 20 &&
        Math.abs(color.l - used.l) < 20,
    );

  for (const color of paletteVibrant) {
    _adjustContrast(color);
    if (!paletteHexes.has(color.hex) && !isTooSimilarToPalette(color)) {
      paletteHexes.add(color.hex);
      palette.push({ hex: color.hex, h: color.h, s: color.s, l: color.l });
    }
  }

  const paletteFrequency = [...paletteSource].sort(
    (a, b) => b.count - a.count,
  );
  for (const color of paletteFrequency) {
    _adjustContrast(color);
    if (!paletteHexes.has(color.hex) && !isTooSimilarToPalette(color)) {
      paletteHexes.add(color.hex);
      palette.push({ hex: color.hex, h: color.h, s: color.s, l: color.l });
    }
  }

  const nativePalette = palette.slice(0, 8);

  const snapToPalette = (
    target,
    { minHueFrom = null, excludeHex = null } = {},
  ) => {
    if (nativePalette.length === 0) return target;

    const exact = nativePalette.find((p) => p.hex === target.hex);
    if (exact && (exact.hex !== excludeHex || nativePalette.length === 1)) {
      return exact;
    }

    let pool =
      excludeHex && nativePalette.length > 1
        ? nativePalette.filter((p) => p.hex !== excludeHex)
        : nativePalette;

    if (minHueFrom !== null) {
      const distinct = pool.filter((p) => hueDistance(p.h, minHueFrom) >= 35);
      if (distinct.length > 0) pool = distinct;
    }

    let best = pool[0];
    let bestDist = Infinity;
    for (const p of pool) {
      const hDist =
        target.s < 10 && p.s < 10 ? 0 : hueDistance(target.h, p.h);
      const dist =
        hDist * 2.5 +
        Math.abs(target.s - p.s) * 0.8 +
        Math.abs(target.l - p.l) * 0.6;
      if (dist < bestDist) {
        bestDist = dist;
        best = p;
      }
    }
    return best;
  };

  const dominantSwatch = snapToPalette(dominantCopy);
  const dominantHex = dominantSwatch.hex;

  let pairedAccent;
  if (bestHighlight) {
    const highlightCopy = { ...bestHighlight };
    _adjustContrast(highlightCopy);
    pairedAccent = snapToPalette(highlightCopy, {
      minHueFrom: dominantSwatch.h,
      excludeHex: dominantHex,
    }).hex;
  } else {
    pairedAccent = snapToPalette(vibrantCopy).hex;
  }

  return {
    vibrant: vibrantCopy.hex,
    dominant: dominantHex,
    pairedAccent,
  };
}

export const toHex = (val) =>
  Math.round(val * 255)
    .toString(16)
    .padStart(2, "0");

export function rgbToHsl(r, g, b) {
  r /= 255;
  g /= 255;
  b /= 255;

  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const l = (max + min) / 2;

  if (max === min) return [0, 0, Math.round(l * 100)];

  const d = max - min;
  const s = l > 0.5 ? d / (2 - max - min) : d / (max + min);

  let h;
  if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
  else if (max === g) h = (b - r) / d + 2;
  else h = (r - g) / d + 4;

  return [Math.round((h / 6) * 360), Math.round(s * 100), Math.round(l * 100)];
}

export function hslToRgb(h, s, l) {
  h /= 360;
  s /= 100;
  l /= 100;

  if (s === 0) return { r: l, g: l, b: l };

  const hueToRgb = (p, q, t) => {
    if (t < 0) t += 1;
    if (t > 1) t -= 1;
    if (t < 1 / 6) return p + (q - p) * 6 * t;
    if (t < 1 / 2) return q;
    if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
    return p;
  };

  const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
  const p = 2 * l - q;

  return {
    r: hueToRgb(p, q, h + 1 / 3),
    g: hueToRgb(p, q, h),
    b: hueToRgb(p, q, h - 1 / 3),
  };
}
