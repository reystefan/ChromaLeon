/*
 * themeUtils.js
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

import St from "gi://St";
import Gio from "gi://Gio";
import GLib from "gi://GLib";
import { applyAccentTheme } from "./recolorUtils.js";
import { throwIfCancelled, isCancelledError } from "./cancellation.js";
import {
  setThemeStylesheet,
  loadTheme,
} from "resource:///org/gnome/shell/ui/main.js";
import { writeFile } from "./fileUtils.js";
import {
  applyDarkTintIntensity,
  boostElevatedGtkTintStrength,
  boostElevatedShellTintStrength,
  getDarkPanelColors,
} from "./darkTintUtils.js";

const GTK_VERSIONS = ["gtk-3.0", "gtk-4.0"];
const REGEX_MARKER =
  /\/\* CustomAccentExtension Start \*\/[\s\S]*?\/\* CustomAccentExtension End \*\/\n?/g;
const START_MARKER = "/* CustomAccentExtension Start */";
const END_MARKER = "/* CustomAccentExtension End */";
// GNOME Shell omits .quick-toggle-menu .popup-menu-item hover/active rules, causing low contrast over submenu cards.
const QUICK_TOGGLE_MENU_ITEM_HOVER_DARK = `
.quick-toggle-menu .popup-menu-item:hover,
.quick-toggle-menu .popup-menu-item:selected,
.quick-toggle-menu .popup-menu-item:checked {
  background-color: rgba(255, 255, 255, 0.10);
}
.quick-toggle-menu .popup-menu-item:active,
.quick-toggle-menu .popup-menu-item:active:hover {
  background-color: rgba(255, 255, 255, 0.16);
}
`;
const QUICK_TOGGLE_MENU_ITEM_HOVER_LIGHT = `
.quick-toggle-menu .popup-menu-item:hover,
.quick-toggle-menu .popup-menu-item:selected,
.quick-toggle-menu .popup-menu-item:checked {
  background-color: rgba(0, 0, 0, 0.10);
}
.quick-toggle-menu .popup-menu-item:active,
.quick-toggle-menu .popup-menu-item:active:hover {
  background-color: rgba(0, 0, 0, 0.16);
}
`;
export const GNOME_ACCENTS_HEX = {
  blue: "#3584e4",
  teal: "#2190a4",
  green: "#3a944a",
  yellow: "#c88800",
  orange: "#ed5b00",
  red: "#e62d42",
  pink: "#d56199",
  purple: "#9141ac",
  slate: "#6f8396",
};

export function resolveColorHex(color) {
  if (!color || typeof color !== "string") return "#785ef0";
  const lower = color.trim().toLowerCase();
  if (Object.hasOwn(GNOME_ACCENTS_HEX, lower)) {
    return GNOME_ACCENTS_HEX[lower];
  }
  if (/^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(lower)) {
    return lower;
  }
  return "#785ef0";
}

const getConvertedStrength = (strength, decimal, pct = 10) => {
  if (decimal) {
    switch (strength) {
      case 0:
        return pct - 0.05;
      case 1:
        return pct;
      case 2:
        return pct + 0.05;
      case 3:
        return pct + 0.1;
      default:
        return pct;
    }
  } else {
    switch (strength) {
      case 0:
        return pct - 5;
      case 1:
        return pct;
      case 2:
        return pct + 5;
      case 3:
        return pct + 10;
      default:
        return pct;
    }
  }
};

export const applyShellThemeBase = (generatedCssPath) => {
  if (generatedCssPath) {
    setThemeStylesheet(generatedCssPath);
    loadTheme();
  }
};

export const resetShellThemeBase = () => {
  GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
    setThemeStylesheet(null);
    loadTheme();
    return GLib.SOURCE_REMOVE;
  });
};

export function removeShellStylesheet(cssFile) {
  let theme = St.ThemeContext.get_for_stage(global.stage).get_theme();
  if (theme && cssFile) {
    theme.unload_stylesheet(cssFile);
  }
  return null;
}

Gio._promisify(Gio.File.prototype, "replace_async", "replace_finish");
Gio._promisify(
  Gio.File.prototype,
  "load_contents_async",
  "load_contents_finish",
);
Gio._promisify(Gio.File.prototype, "delete_async", "delete_finish");
Gio._promisify(Gio.OutputStream.prototype, "close_async", "close_finish");

export function removeGtkStylesheet() {
  const configDir = GLib.get_user_config_dir();

  for (const version of GTK_VERSIONS) {
    let dirPath = `${configDir}/${version}`;

    let accentFile = Gio.File.new_for_path(`${dirPath}/custom-accent.css`);
    if (accentFile.query_exists(null)) {
      accentFile.delete(null);
    }
  }
}

export async function updateShellStylesheet(
  extensionPath,
  accentColor,
  tintColor,
  tinted,
  darkTintIntensity,
  gnomeColors,
  tintPanel,
  tintStrength,
  fullLight,
  cancellable,
) {
  throwIfCancelled(cancellable);

  const homeDir = GLib.get_home_dir();

  const accentValue = gnomeColors
    ? "-st-accent-color"
    : resolveColorHex(accentColor);
  const tintValue = resolveColorHex(tintColor);

  const panelStyle = (colorBg, pctBg, colorShadow, pctShadow) =>
    tintPanel
      ? `#panel {\n      background-color: st-mix(${tintValue}, ${colorBg}, ${pctBg});\n      box-shadow: inset 0 -0.5px 0 0 st-mix(${tintValue}, ${colorShadow}, ${pctShadow}%);\n    }\n\n`
      : "";

  let cssPanel = "";
  let cssPanelDark = "";

  if (tinted) {
    cssPanel = panelStyle(
      "#fafafb",
      `${getConvertedStrength(tintStrength, false, 12)}%`,
      "rgba(34, 34, 38, 0.1)",
      5,
    );
    const [panelBg, panelShadow] = getDarkPanelColors(darkTintIntensity);
    cssPanelDark = panelStyle(
      panelBg,
      `${getConvertedStrength(tintStrength, false)}%`,
      panelShadow,
      7,
    );
  }

  const customStylesheetFile = Gio.File.new_for_path(
    `${homeDir}/.config/ChromaLeon/custom.css`,
  );

  const shellAccentTemplateLight = Gio.File.new_for_path(
    `${extensionPath}/templates/shell/accent_light.template.css`,
  );

  const shellAccentTemplateFullLight = Gio.File.new_for_path(
    `${extensionPath}/templates/shell/accent_light_full.template.css`,
  );

  const shellAccentTemplateDark = Gio.File.new_for_path(
    `${extensionPath}/templates/shell/accent_dark.template.css`,
  );

  const tintedDarkTemplate = Gio.File.new_for_path(
    `${extensionPath}/templates/shell/tinted_dark.template.css`,
  );

  const tintedLightTemplate = Gio.File.new_for_path(
    `${extensionPath}/templates/shell/tinted_light.template.css`,
  );

  const tintedLightFullTemplate = Gio.File.new_for_path(
    `${extensionPath}/templates/shell/tinted_light_full.template.css`,
  );

  const fileLight = tinted
    ? fullLight
      ? tintedLightFullTemplate
      : tintedLightTemplate
    : fullLight
      ? shellAccentTemplateFullLight
      : shellAccentTemplateLight;
  const fileDark = tinted ? tintedDarkTemplate : shellAccentTemplateDark;

  if (!customStylesheetFile.query_exists(null)) {
    try {
      const parentDir = customStylesheetFile.get_parent();
      if (parentDir && !parentDir.query_exists(null)) {
        parentDir.make_directory_with_parents(null);
      }

      const templateHeader = `/*\n* ChromaLeon Shell — Custom User Styles\n*/`;
      await writeFile(customStylesheetFile, templateHeader, cancellable);
    } catch (e) {
      if (isCancelledError(e)) throw e;
    }
  }

  const generateAndApplyFiles = async () => {
    try {
      const [[contentsLight], [contentsDark], [contentsCustom]] =
        await Promise.all([
          fileLight.load_contents_async(cancellable),
          fileDark.load_contents_async(cancellable),
          customStylesheetFile.load_contents_async(cancellable),
        ]);

      let textLight = new TextDecoder().decode(contentsLight);
      let textDark = new TextDecoder().decode(contentsDark);
      let textCustom = new TextDecoder().decode(contentsCustom);

      if (tinted) {
        textDark = boostElevatedShellTintStrength(
          textDark,
          getConvertedStrength(tintStrength, false),
          darkTintIntensity,
        );
        textDark = applyDarkTintIntensity(textDark, darkTintIntensity);
      }

      // Shell templates already use -st-accent-color for accent and @@ACCENT@@ only inside st-mix(...) for tinting.
      let cssLight =
        textLight
          .replace(/@@ACCENT@@/g, tintValue)
          .replace(/-st-accent-color/g, accentValue)
          .replace(/@@PANEL@@/g, cssPanel)
          .replace(
            /@@TINT_STRENGTH@@/g,
            `${getConvertedStrength(tintStrength, false, 12)}%`,
          ) + QUICK_TOGGLE_MENU_ITEM_HOVER_LIGHT;

      let cssDark =
        textDark
          .replace(/@@ACCENT@@/g, tintValue)
          .replace(/-st-accent-color/g, accentValue)
          .replace(/@@PANEL@@/g, cssPanelDark)
          .replace(
            /@@TINT_STRENGTH@@/g,
            `${getConvertedStrength(tintStrength, false)}%`,
          ) + QUICK_TOGGLE_MENU_ITEM_HOVER_DARK;

      let customStylesheet = textCustom
        .replace(/@@TINT@@/g, tintValue)
        .replace(/@@ACCENT@@/g, accentValue)
        .replace(/-st-accent-color/g, accentValue)
        .replace(
          /@@TINT_STRENGTH@@/g,
          `${getConvertedStrength(tintStrength, false)}%`,
        );

      let cacheDir = GLib.get_user_cache_dir();
      let outputFile = Gio.File.new_for_path(
        `${cacheDir}/chromaleon/chromaleon-shell.css`,
      );
      let outputFileDark = Gio.File.new_for_path(
        `${cacheDir}/chromaleon/chromaleon-shell-dark.css`,
      );
      let outputFileCustom = Gio.File.new_for_path(
        `${cacheDir}/chromaleon/chromaleon-shell-custom.css`,
      );

      await Promise.all([
        writeFile(outputFile, cssLight, cancellable),
        writeFile(outputFileDark, cssDark, cancellable),
        writeFile(outputFileCustom, customStylesheet, cancellable),
      ]);

      throwIfCancelled(cancellable);
    } catch (e) {
      if (isCancelledError(e)) throw e;
    }
  };

  await generateAndApplyFiles();
}

export async function updateGtkStylesheet(
  extensionPath,
  accentColor,
  tintColor,
  tinted,
  isDark,
  tintGTK3,
  darkTintIntensity,
  gnomeColors,
  tintStrength,
  cancellable,
) {
  throwIfCancelled(cancellable);

  const hasExplicitTint = Boolean(tintColor?.trim());
  const accentHex = resolveColorHex(accentColor);
  const tintHex = hasExplicitTint ? resolveColorHex(tintColor) : accentHex;
  const gtk4TintValue =
    gnomeColors && !hasExplicitTint ? "@accent_bg_color" : tintHex;
  const configDir = GLib.get_user_config_dir();
  const cssBlock = `${START_MARKER}\n@import url("custom-accent.css");\n${END_MARKER}`;

  const tintedGtk3LightStyle = Gio.File.new_for_path(
    `${extensionPath}/templates/gtk/gtk3_light_tinted.template.css`,
  );
  const tintedGtk3DarkStyle = Gio.File.new_for_path(
    `${extensionPath}/templates/gtk/gtk3_dark_tinted.template.css`,
  );
  const tintedGtk4Style = Gio.File.new_for_path(
    `${extensionPath}/templates/gtk/gtk4_tinted.template.css`,
  );

  const renderGtkTemplate = async (templateFile, transformDark) => {
    const [contents] = await templateFile.load_contents_async(cancellable);
    let rawCss = new TextDecoder().decode(contents);
    if (transformDark) {
      rawCss = boostElevatedGtkTintStrength(
        rawCss,
        getConvertedStrength(tintStrength, true, 0.1),
        getConvertedStrength(tintStrength, true, 0.12),
        darkTintIntensity,
      );
      rawCss = applyDarkTintIntensity(rawCss, darkTintIntensity);
    }
    return rawCss
      .replace(
        /@@TINT_STRENGTH@@/g,
        getConvertedStrength(tintStrength, true, 0.12),
      )
      .replace(
        /@@TINT_STRENGTH_DARK@@/g,
        getConvertedStrength(tintStrength, true, 0.1),
      )
      .replace(
        /@@TINT_STRENGTH_CARD@@/g,
        getConvertedStrength(tintStrength, true, 0.06),
      );
  };

  const gtk4 = async () => {
    const dirPath = `${configDir}/gtk-4.0`;
    const mainFile = Gio.File.new_for_path(`${dirPath}/gtk.css`);
    const accentFile = Gio.File.new_for_path(`${dirPath}/custom-accent.css`);
    const parentDir = Gio.File.new_for_path(dirPath);

    if (!parentDir.query_exists(null)) {
      parentDir.make_directory_with_parents(null);
    }

    const accentBlock = gnomeColors
      ? ""
      : `@define-color accent_bg_color ${accentHex};\n@define-color accent_color oklab(from ${accentHex} min(l, 0.5) a b);\n`;

    let tintBlock = "";
    if (tinted) {
      const css = await renderGtkTemplate(tintedGtk4Style, true);
      tintBlock = `@define-color chromaleon_tint_color ${gtk4TintValue};\n\n${css}`;
    }

    const accentContent = [accentBlock, tintBlock].filter(Boolean).join("\n");

    let existing = "";
    if (mainFile.query_exists(null)) {
      const [contents] = await mainFile.load_contents_async(cancellable);
      existing = new TextDecoder().decode(contents);
    }
    const cleaned = existing.replace(REGEX_MARKER, "").trim();
    const mainContent = `${cleaned ? cleaned + "\n" : ""}${cssBlock}\n`;

    throwIfCancelled(cancellable);

    await writeFile(accentFile, accentContent, cancellable);
    throwIfCancelled(cancellable);
    await writeFile(mainFile, mainContent, cancellable);
  };

  const gtk3 = async () => {
    const dirPath = `${configDir}/gtk-3.0`;
    const mainFile = Gio.File.new_for_path(`${dirPath}/gtk.css`);
    const accentFile = Gio.File.new_for_path(`${dirPath}/custom-accent.css`);
    const parentDir = Gio.File.new_for_path(dirPath);

    if (!parentDir.query_exists(null)) {
      parentDir.make_directory_with_parents(null);
    }

    const accentBlock = `@define-color accent_bg_color ${accentHex};\n@define-color accent_color mix(${accentHex},${isDark ? "white,0.4" : "black,0.17"});\n`;

    let tintBlock = "";
    if (tinted && tintGTK3) {
      const templateFile = isDark
        ? tintedGtk3DarkStyle
        : tintedGtk3LightStyle;
      const css = await renderGtkTemplate(templateFile, isDark);
      tintBlock = `@define-color chromaleon_tint_color ${tintHex};\n\n${css}`;
    }

    const accentContent = [accentBlock, tintBlock].filter(Boolean).join("\n");

    let existing = "";
    if (mainFile.query_exists(null)) {
      const [contents] = await mainFile.load_contents_async(cancellable);
      existing = new TextDecoder().decode(contents);
    }
    const cleaned = existing.replace(REGEX_MARKER, "").trim();
    const mainContent = `${cleaned ? cleaned + "\n" : ""}${cssBlock}\n`;

    throwIfCancelled(cancellable);

    await writeFile(accentFile, accentContent, cancellable);
    throwIfCancelled(cancellable);
    await writeFile(mainFile, mainContent, cancellable);
  };

  await Promise.all([gtk4(), gtk3()]);
}

export async function updateIconPack(
  hex,
  iconFolders,
  iconApps,
  morewaita,
  gnomeColors,
  cancellable,
) {
  throwIfCancelled(cancellable);

  let color = resolveColorHex(hex);

  if (gnomeColors) {
    let interfaceSettings = new Gio.Settings({
      schema_id: "org.gnome.desktop.interface",
    });
    let colorName = interfaceSettings.get_string("accent-color");
    color = GNOME_ACCENTS_HEX[colorName] ?? color;
  }

  const settings = new Gio.Settings({
    schema_id: "org.gnome.desktop.interface",
  });

  if (!iconFolders && settings.get_string("icon-theme") === "ChromaLeon") {
    settings.set_string("icon-theme", "Adwaita");
    return;
  }

  await applyAccentTheme(
    color,
    {
      applyApps: iconApps,
      useMoreWaita: morewaita,
    },
    cancellable,
  );
}
