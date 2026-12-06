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

export const DARK_TINT_DEFAULT = 0;
export const DARK_TINT_DARKER = 40;
export const DARK_TINT_DARKEST = 75;
export const DARK_TINT_MAX = 100;

const SURFACE_TOKEN_RE =
  /#([0-9a-fA-F]{6})|rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)/g;
const ELEVATED_SHELL_MIX_RE =
  /st-mix\(@@ACCENT@@,\s*(#([0-9a-fA-F]{6})|rgba\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*,\s*([\d.]+)\s*\)),\s*@@TINT_STRENGTH@@\)/g;
const ELEVATED_GTK_MIX_RE =
  /mix\(\s*#([0-9a-fA-F]{6})\s*,\s*@chromaleon_tint_color\s*,\s*(@@TINT_STRENGTH(?:_DARK)?@@)\s*\)/g;

const ADWAITA_MID_ELEVATED_MIN = 0x28;
const ADWAITA_ELEVATED_MIN = 0x36;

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

// OKLab lightness anchors preserving GNOME's hierarchy across Default -> Darker -> Darkest -> Pitch/OLED.
const OKLAB_WINDOW_L = rgbToOklab(0x22, 0x22, 0x26)[0];
const OKLAB_SIDEBAR_L = rgbToOklab(0x2e, 0x2e, 0x32)[0];
const OKLAB_POPOVER_L = rgbToOklab(0x36, 0x36, 0x3a)[0];

const OKLAB_WINDOW_DARKER_L = rgbToOklab(0x11, 0x11, 0x11)[0];
const OKLAB_DELTA_L =
  OKLAB_WINDOW_L - rgbToOklab(0x11, 0x11, 0x13)[0];
const OKLAB_POPOVER_DARKER_L = OKLAB_POPOVER_L - OKLAB_DELTA_L;
const MIDTONE_COMPRESSION_DARKER = 0.55;

const OKLAB_WINDOW_DARKEST_L = rgbToOklab(0x09, 0x09, 0x09)[0];
const OKLAB_DELTA_L_DARKEST = OKLAB_WINDOW_L - OKLAB_WINDOW_DARKEST_L;
const OKLAB_POPOVER_DARKEST_L = rgbToOklab(0x1b, 0x1b, 0x1b)[0];
const MIDTONE_COMPRESSION_DARKEST = 0.45;

const OKLAB_SIDEBAR_MAX_L = rgbToOklab(0x0f, 0x0f, 0x0f)[0];
const OKLAB_POPOVER_MAX_L = rgbToOklab(0x14, 0x14, 0x14)[0];
const MIDTONE_COMPRESSION_MAX = 0.35;

function toHexByte(v) {
  return v.toString(16).padStart(2, "0");
}

function toHex(r, g, b) {
  return `#${toHexByte(r)}${toHexByte(g)}${toHexByte(b)}`;
}

function formatDecimalFactor(value) {
  return Number(value.toFixed(2));
}

function parseTokenRgb(hex, rr, rg, rb, alpha) {
  if (hex) {
    return [
      parseInt(hex.slice(0, 2), 16),
      parseInt(hex.slice(2, 4), 16),
      parseInt(hex.slice(4, 6), 16),
    ];
  }
  if (parseFloat(alpha) === 0) return null;
  return [parseInt(rr, 10), parseInt(rg, 10), parseInt(rb, 10)];
}

/**
 * Clamp a dark tint intensity slider value to the valid 0..100 integer range.
 */
export function clampDarkTintIntensity(intensity) {
  if (!Number.isFinite(intensity)) return DARK_TINT_DEFAULT;
  return Math.max(
    DARK_TINT_DEFAULT,
    Math.min(DARK_TINT_MAX, Math.round(intensity)),
  );
}

/**
 * Return the weighting factor (0..1) applied to elevated-surface tint boosts.
 * Peaks at Darker (40) and eases gently for deeper darks where surfaces need less boost.
 */
export function getDarkTintBoostWeight(intensity) {
  const t = clampDarkTintIntensity(intensity);
  if (t <= DARK_TINT_DEFAULT) return 0;
  if (t <= DARK_TINT_DARKER) {
    return t / DARK_TINT_DARKER;
  }
  if (t <= DARK_TINT_DARKEST) {
    return (
      1.0 -
      0.4 * ((t - DARK_TINT_DARKER) / (DARK_TINT_DARKEST - DARK_TINT_DARKER))
    );
  }
  return (
    0.6 - 0.2 * ((t - DARK_TINT_DARKEST) / (DARK_TINT_MAX - DARK_TINT_DARKEST))
  );
}

/**
 * Check whether an RGB color represents a dark neutral UI surface (excluding
 * light surfaces, pure black shadows, pure whites, and chromatic accents).
 */
export function isDarkNeutralSurface(r, g, b) {
  const min = Math.min(r, g, b);
  const max = Math.max(r, g, b);
  return min >= 21 && max <= 144 && max - min <= 16;
}

function darkerAnchorL(r, g, b, L) {
  if (r === 0x22 && g === 0x22 && b === 0x26) {
    return OKLAB_WINDOW_DARKER_L;
  }
  return L <= OKLAB_POPOVER_L
    ? Math.max(0, L - OKLAB_DELTA_L)
    : OKLAB_POPOVER_DARKER_L +
        (L - OKLAB_POPOVER_L) * MIDTONE_COMPRESSION_DARKER;
}

function darkestAnchorL(L) {
  if (L <= OKLAB_WINDOW_L) {
    return Math.max(0, L - OKLAB_DELTA_L_DARKEST);
  }
  if (L <= OKLAB_POPOVER_L) {
    const span = (L - OKLAB_WINDOW_L) / (OKLAB_POPOVER_L - OKLAB_WINDOW_L);
    return (
      OKLAB_WINDOW_DARKEST_L +
      span * (OKLAB_POPOVER_DARKEST_L - OKLAB_WINDOW_DARKEST_L)
    );
  }
  return (
    OKLAB_POPOVER_DARKEST_L +
    (L - OKLAB_POPOVER_L) * MIDTONE_COMPRESSION_DARKEST
  );
}

function maxAnchorL(L) {
  if (L <= OKLAB_WINDOW_L) {
    return 0;
  }
  if (L <= OKLAB_SIDEBAR_L) {
    const span = (L - OKLAB_WINDOW_L) / (OKLAB_SIDEBAR_L - OKLAB_WINDOW_L);
    return Math.pow(span, 0.5) * OKLAB_SIDEBAR_MAX_L;
  }
  if (L <= OKLAB_POPOVER_L) {
    const span = (L - OKLAB_SIDEBAR_L) / (OKLAB_POPOVER_L - OKLAB_SIDEBAR_L);
    return OKLAB_SIDEBAR_MAX_L + span * (OKLAB_POPOVER_MAX_L - OKLAB_SIDEBAR_MAX_L);
  }
  return OKLAB_POPOVER_MAX_L + (L - OKLAB_POPOVER_L) * MIDTONE_COMPRESSION_MAX;
}

/**
 * Transform a dark neutral surface RGB color smoothly across intensity 0..100.
 */
export function transformDarkSurfaceRgb(r, g, b, intensity) {
  const t = clampDarkTintIntensity(intensity);
  if (t <= DARK_TINT_DEFAULT) {
    return [r, g, b];
  }

  const [L, a, b_] = rgbToOklab(r, g, b);
  const darkerL = darkerAnchorL(r, g, b, L);

  if (t <= DARK_TINT_DARKER) {
    const u = t / DARK_TINT_DARKER;
    return oklabToRgb(L + u * (darkerL - L), a * (1 - u), b_ * (1 - u));
  }

  const darkestL = darkestAnchorL(L);
  if (t <= DARK_TINT_DARKEST) {
    const u = (t - DARK_TINT_DARKER) / (DARK_TINT_DARKEST - DARK_TINT_DARKER);
    return oklabToRgb(darkerL + u * (darkestL - darkerL), 0, 0);
  }

  const maxL = maxAnchorL(L);
  const u = (t - DARK_TINT_DARKEST) / (DARK_TINT_MAX - DARK_TINT_DARKEST);
  return oklabToRgb(darkestL + u * (maxL - darkestL), 0, 0);
}

/**
 * Compute matching dark Shell #panel background and hairline shadow colors.
 */
export function getDarkPanelColors(intensity) {
  const t = clampDarkTintIntensity(intensity);
  if (t <= DARK_TINT_DEFAULT) {
    return ["#1b1b1d", "rgba(46, 46, 50, 0.55)"];
  }

  const [br, bg, bb] =
    t === DARK_TINT_DARKER
      ? [0x0a, 0x0a, 0x0a]
      : transformDarkSurfaceRgb(0x1b, 0x1b, 0x1d, t);
  const [sr, sg, sb] = transformDarkSurfaceRgb(46, 46, 50, t);
  const alpha =
    t <= DARK_TINT_DARKER
      ? formatDecimalFactor(0.55 + 0.1 * (t / DARK_TINT_DARKER))
      : 0.65;

  return [toHex(br, bg, bb), `rgba(${sr}, ${sg}, ${sb}, ${alpha})`];
}

/**
 * Recalibrate dark neutral surfaces in a CSS template string for intensity 0..100.
 * Must run after elevated tint boost and before substituting @@ACCENT@@ tokens.
 */
export function applyDarkTintIntensity(css, intensity) {
  const t = clampDarkTintIntensity(intensity);
  if (!css || t <= DARK_TINT_DEFAULT) {
    return css;
  }

  return css.replace(
    SURFACE_TOKEN_RE,
    (match, hex, rr, rg, rb, alpha) => {
      const rgb = parseTokenRgb(hex, rr, rg, rb, alpha);
      if (!rgb || !isDarkNeutralSurface(...rgb)) return match;
      const [nr, ng, nb] = transformDarkSurfaceRgb(...rgb, t);
      return hex ? toHex(nr, ng, nb) : `rgba(${nr}, ${ng}, ${nb}, ${alpha})`;
    },
  );
}

/**
 * Boost @@TINT_STRENGTH@@ on elevated Adwaita Shell surfaces (#36363a and
 * lighter) before applyDarkTintIntensity neutralises/darkens them.
 */
export function boostElevatedShellTintStrength(
  css,
  baseStrengthPct,
  intensity,
) {
  const weight = getDarkTintBoostWeight(intensity);
  if (!css || !Number.isFinite(baseStrengthPct) || weight <= 0) {
    return css;
  }

  const boostedPct = Math.round(baseStrengthPct + 5 * weight);
  if (boostedPct <= baseStrengthPct) {
    return css;
  }

  return css.replace(
    ELEVATED_SHELL_MIX_RE,
    (match, surface, hex, rr, rg, rb, alpha) => {
      const rgb = parseTokenRgb(hex, rr, rg, rb, alpha);
      if (
        !rgb ||
        !isDarkNeutralSurface(...rgb) ||
        Math.min(...rgb) < ADWAITA_ELEVATED_MIN
      ) {
        return match;
      }
      return `st-mix(@@ACCENT@@, ${surface}, ${boostedPct}%)`;
    },
  );
}

/**
 * Boost @@TINT_STRENGTH@@ / @@TINT_STRENGTH_DARK@@ on elevated Adwaita GTK
 * dark surfaces (#28282c+ sidebars/headerbars/popovers) before transform.
 */
export function boostElevatedGtkTintStrength(
  css,
  baseDarkStrength,
  baseLightStrength,
  intensity,
) {
  const weight = getDarkTintBoostWeight(intensity);
  if (
    !css ||
    !Number.isFinite(baseDarkStrength) ||
    !Number.isFinite(baseLightStrength) ||
    weight <= 0
  ) {
    return css;
  }

  const midFactor = formatDecimalFactor(baseDarkStrength + 0.03 * weight);
  const elevatedDarkFactor = formatDecimalFactor(
    baseDarkStrength + 0.05 * weight,
  );
  const elevatedLightFactor = formatDecimalFactor(
    Math.max(baseLightStrength, baseDarkStrength + 0.05 * weight),
  );

  return css.replace(ELEVATED_GTK_MIX_RE, (match, hex, token) => {
    const rgb = parseTokenRgb(hex);
    if (
      !rgb ||
      !isDarkNeutralSurface(...rgb) ||
      Math.min(...rgb) < ADWAITA_MID_ELEVATED_MIN
    ) {
      return match;
    }
    const factor =
      Math.min(...rgb) >= ADWAITA_ELEVATED_MIN
        ? token === "@@TINT_STRENGTH@@"
          ? elevatedLightFactor
          : elevatedDarkFactor
        : midFactor;
    return `mix(#${hex}, @chromaleon_tint_color, ${factor})`;
  });
}
