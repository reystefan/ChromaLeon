/*
 * darkTintUtils.js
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

export const DARK_TINT_LEVEL_DEFAULT = 0;
export const DARK_TINT_LEVEL_DARKER = 1;
export const DARK_TINT_LEVEL_DARKEST = 2;

const SURFACE_TOKEN_RE =
  /#([0-9a-fA-F]{6})|rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/g;
const ELEVATED_SURFACE_MIN = 0x24;
const MID_ELEVATED_SURFACE_MIN = 0x17;
const ELEVATED_SURFACE_MAX = 0x60;
const ELEVATED_SHELL_MIX_RE =
  /st-mix\(@@ACCENT@@,\s*(#([0-9a-fA-F]{6})|rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)),\s*@@TINT_STRENGTH@@\)/g;
const ELEVATED_GTK_MIX_RE =
  /mix\(\s*#([0-9a-fA-F]{6})\s*,\s*@chromaleon_tint_color\s*,\s*@@TINT_STRENGTH(?:_DARK)?@@\s*\)/g;

function srgbToLinear(c) {
  const s = c / 255;
  return s <= 0.04045 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
}

function linearToSrgb(c) {
  const clamped = Math.max(0, Math.min(1, c));
  const s =
    clamped <= 0.0031308
      ? 12.92 * clamped
      : 1.055 * Math.pow(clamped, 1 / 2.4) - 0.055;
  return Math.round(s * 255);
}

function rgbToOklab(r, g, b) {
  const rl = srgbToLinear(r);
  const gl = srgbToLinear(g);
  const bl = srgbToLinear(b);

  const l = 0.4122214708 * rl + 0.5363325363 * gl + 0.0514459929 * bl;
  const m = 0.2119034982 * rl + 0.6806995451 * gl + 0.1073969566 * bl;
  const s = 0.0883024619 * rl + 0.2817188376 * gl + 0.6299787005 * bl;

  const l_ = Math.cbrt(l);
  const m_ = Math.cbrt(m);
  const s_ = Math.cbrt(s);

  return [
    0.2104542553 * l_ + 0.793617785 * m_ - 0.0040720468 * s_,
    1.9779984951 * l_ - 2.428592205 * m_ + 0.4505937099 * s_,
    0.0259040371 * l_ + 0.7827717662 * m_ - 0.808675766 * s_,
  ];
}

function oklabToRgb(L, a, b) {
  const l_ = L + 0.3963377774 * a + 0.2158037573 * b;
  const m_ = L - 0.1055613458 * a - 0.0638541728 * b;
  const s_ = L - 0.0894841775 * a - 1.291485548 * b;

  const l = Math.pow(Math.max(0, l_), 3);
  const m = Math.pow(Math.max(0, m_), 3);
  const s = Math.pow(Math.max(0, s_), 3);

  const rl = 4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s;
  const gl = -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s;
  const bl = -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s;

  return [linearToSrgb(rl), linearToSrgb(gl), linearToSrgb(bl)];
}

// Perceptual lightness step preserving GNOME's relative surface contrast anchored at #222226 -> #111113.
const OKLAB_DELTA_L =
  rgbToOklab(0x22, 0x22, 0x26)[0] - rgbToOklab(0x11, 0x11, 0x13)[0];
const OKLAB_POPOVER_L = rgbToOklab(0x36, 0x36, 0x3a)[0];
const OKLAB_POPOVER_DARKER_L = OKLAB_POPOVER_L - OKLAB_DELTA_L;
const MIDTONE_COMPRESSION = 0.55;

/**
 * Check whether an RGB color represents a dark neutral UI surface (excluding
 * light surfaces, pure black shadows, pure whites, and chromatic accents).
 */
export function isDarkNeutralSurface(r, g, b) {
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= 21 && max <= 144 && max - min <= 16;
}

/**
 * Transform a dark neutral surface RGB color according to the target dark tint level.
 */
export function transformDarkSurfaceRgb(r, g, b, level) {
  if (level === DARK_TINT_LEVEL_DARKER) {
    if (r === 0x22 && g === 0x22 && b === 0x26) {
      return [0x11, 0x11, 0x11];
    }
    const [L] = rgbToOklab(r, g, b);
    const nextL =
      L <= OKLAB_POPOVER_L
        ? Math.max(0, L - OKLAB_DELTA_L)
        : OKLAB_POPOVER_DARKER_L + (L - OKLAB_POPOVER_L) * MIDTONE_COMPRESSION;
    return oklabToRgb(nextL, 0, 0);
  }

  if (level === DARK_TINT_LEVEL_DARKEST) {
    return [Math.round(r / 2), Math.round(g / 2), Math.round(b / 2)];
  }

  return [r, g, b];
}

function toHexByte(v) {
  return v.toString(16).padStart(2, "0");
}

/**
 * Recalibrate dark neutral surfaces in a CSS template string for the given level.
 * Must run before substituting @@ACCENT@@ / -st-accent-color tokens.
 */
export function applyDarkTintLevel(css, level) {
  if (
    !css ||
    (level !== DARK_TINT_LEVEL_DARKER && level !== DARK_TINT_LEVEL_DARKEST)
  ) {
    return css;
  }

  return css.replace(
    SURFACE_TOKEN_RE,
    (match, hex, rr, rg, rb, alpha) => {
      if (hex) {
        const r = parseInt(hex.slice(0, 2), 16);
        const g = parseInt(hex.slice(2, 4), 16);
        const b = parseInt(hex.slice(4, 6), 16);
        if (!isDarkNeutralSurface(r, g, b)) return match;
        const [nr, ng, nb] = transformDarkSurfaceRgb(r, g, b, level);
        return `#${toHexByte(nr)}${toHexByte(ng)}${toHexByte(nb)}`;
      }

      if (parseFloat(alpha) === 0) return match;
      const r = parseInt(rr, 10);
      const g = parseInt(rg, 10);
      const b = parseInt(rb, 10);
      if (!isDarkNeutralSurface(r, g, b)) return match;
      const [nr, ng, nb] = transformDarkSurfaceRgb(r, g, b, level);
      return `rgba(${nr}, ${ng}, ${nb}, ${alpha})`;
    },
  );
}

function parseHexRgb(hex) {
  return [
    parseInt(hex.slice(0, 2), 16),
    parseInt(hex.slice(2, 4), 16),
    parseInt(hex.slice(4, 6), 16),
  ];
}

function isNeutralDarkerRange(r, g, b, min = ELEVATED_SURFACE_MIN) {
  return r === g && g === b && r >= min && r <= ELEVATED_SURFACE_MAX;
}

/**
 * Boost @@TINT_STRENGTH@@ on elevated neutral Darker Shell surfaces (#242424 and
 * lighter) so popups and their inner tiles retain rich color after neutralisation.
 */
export function boostElevatedShellTintStrength(css, strengthPct) {
  if (!css || !Number.isFinite(strengthPct)) {
    return css;
  }

  return css.replace(
    ELEVATED_SHELL_MIX_RE,
    (match, surface, hex, rr, rg, rb, alpha) => {
      if (!hex && parseFloat(alpha) === 0) return match;
      const [r, g, b] = hex
        ? parseHexRgb(hex)
        : [parseInt(rr, 10), parseInt(rg, 10), parseInt(rb, 10)];
      if (!isNeutralDarkerRange(r, g, b)) return match;
      return `st-mix(@@ACCENT@@, ${surface}, ${strengthPct}%)`;
    },
  );
}

function formatDecimalFactor(value) {
  return Number(value.toFixed(2));
}

/**
 * Boost @@TINT_STRENGTH@@ / @@TINT_STRENGTH_DARK@@ on elevated neutral Darker
 * GTK surfaces (#171717+ sidebars/headerbars/popovers) to match window_bg_color.
 */
export function boostElevatedGtkTintStrength(
  css,
  midStrength,
  elevatedStrength,
) {
  if (
    !css ||
    !Number.isFinite(midStrength) ||
    !Number.isFinite(elevatedStrength)
  ) {
    return css;
  }

  const midFactor = formatDecimalFactor(midStrength);
  const elevatedFactor = formatDecimalFactor(elevatedStrength);

  return css.replace(ELEVATED_GTK_MIX_RE, (match, hex) => {
    const [r, g, b] = parseHexRgb(hex);
    if (!isNeutralDarkerRange(r, g, b, MID_ELEVATED_SURFACE_MIN)) {
      return match;
    }
    const factor = r >= ELEVATED_SURFACE_MIN ? elevatedFactor : midFactor;
    return `mix(#${hex}, @chromaleon_tint_color, ${factor})`;
  });
}
