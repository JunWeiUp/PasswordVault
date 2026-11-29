// Morz-inspired paper theme palettes (defaulting to PasswordVault's native cold-gray/blue tokens)
// plus lightweight outline & word/task stats extraction for notes.
import { colorScheme } from "nsh";
import { noteTheme, type NoteTheme } from "../preferences";
import { c } from "../theme";
import type { Item } from "../store";
import type { Node } from "./model";

export type NotePaperPalette = {
  bg: string;
  panel: string;
  surface: string;
  line: string;
  line2: string;
  ink: string;
  ink2: string;
  muted: string;
  faint: string;
  accent: string;
  accentFill: string;
  accentSoft: string;
  accentLine: string;
  quoteBg: string;
  quoteBar: string;
  thBg: string;
  codeBg: string;
  pillBg: string;
  tipBg: string;
  tipInk: string;
  dotColor: string;
};

export const NOTE_THEME_DOT: Record<NoteTheme, string> = {
  vault: "#3265db",
  bluetopaz: "#2f6fb5",
  graphite: "#4b5563",
  morz: "#a53f2b",
};

export function notePalette(theme: NoteTheme = noteTheme()): NotePaperPalette {
  const dark = colorScheme() === "dark";
  const base = c();
  if (theme === "morz") {
    return dark
      ? {
          bg: "#1b1917",
          panel: "#221f1c",
          surface: "#25221e",
          line: "#332e29",
          line2: "#2b2723",
          ink: "#e8e2d9",
          ink2: "#cbc3b7",
          muted: "#948b7f",
          faint: "#665f56",
          accent: "#d17a66",
          accentFill: "#b9604d",
          accentSoft: "rgba(209,122,102,0.14)",
          accentLine: "rgba(209,122,102,0.34)",
          quoteBg: "#23201c",
          quoteBar: "#d17a66",
          thBg: "#26221e",
          codeBg: "#2b2723",
          pillBg: "#24211d",
          tipBg: "rgba(20,94,89,0.24)",
          tipInk: "#67d5c9",
          dotColor: "#d17a66",
        }
      : {
          bg: "#faf7f2",
          panel: "#f4f0e8",
          surface: "#fffdf9",
          line: "#e6dfd3",
          line2: "#efe9df",
          ink: "#1e1d1b",
          ink2: "#3d3a35",
          muted: "#766f65",
          faint: "#a69e92",
          accent: "#a53f2b",
          accentFill: "#a53f2b",
          accentSoft: "rgba(165,63,43,0.09)",
          accentLine: "rgba(165,63,43,0.28)",
          quoteBg: "#f3efe7",
          quoteBar: "#26231f",
          thBg: "#f1ece2",
          codeBg: "#efe9df",
          pillBg: "#fffdf9",
          tipBg: "#ecf6f4",
          tipInk: "#0f6e66",
          dotColor: "#a53f2b",
        };
  }
  if (theme === "bluetopaz") {
    return dark
      ? {
          bg: "#161c24",
          panel: "#1b222c",
          surface: "#1e2631",
          line: "#2b3646",
          line2: "#232c3a",
          ink: "#e5edf7",
          ink2: "#c4d2e4",
          muted: "#8c9eb5",
          faint: "#5e7088",
          accent: "#63a4ff",
          accentFill: "#3674cc",
          accentSoft: "rgba(99,164,255,0.15)",
          accentLine: "rgba(99,164,255,0.35)",
          quoteBg: "#1d2634",
          quoteBar: "#63a4ff",
          thBg: "#202a38",
          codeBg: "#232e3f",
          pillBg: "#1c2430",
          tipBg: "#1c3529",
          tipInk: "#57c18f",
          dotColor: "#63a4ff",
        }
      : {
          bg: "#f8fbfd",
          panel: "#f1f6fa",
          surface: "#ffffff",
          line: "#dce7f2",
          line2: "#ebf2f8",
          ink: "#1d2939",
          ink2: "#344054",
          muted: "#667085",
          faint: "#98a2b3",
          accent: "#2f6fb5",
          accentFill: "#2f6fb5",
          accentSoft: "rgba(47,111,181,0.10)",
          accentLine: "rgba(47,111,181,0.30)",
          quoteBg: "#eef5fc",
          quoteBar: "#2f6fb5",
          thBg: "#eaf2fa",
          codeBg: "#e9f1f9",
          pillBg: "#ffffff",
          tipBg: "#eaf6f0",
          tipInk: "#217a52",
          dotColor: "#2f6fb5",
        };
  }
  if (theme === "graphite") {
    return dark
      ? {
          bg: "#181a1d",
          panel: "#1e2126",
          surface: "#23272d",
          line: "#30353d",
          line2: "#282c33",
          ink: "#e6e9ee",
          ink2: "#c5cbd3",
          muted: "#8e96a0",
          faint: "#626a73",
          accent: "#a3b3c6",
          accentFill: "#59687a",
          accentSoft: "rgba(163,179,198,0.14)",
          accentLine: "rgba(163,179,198,0.30)",
          quoteBg: "#20242a",
          quoteBar: "#a3b3c6",
          thBg: "#23282f",
          codeBg: "#282d35",
          pillBg: "#1f2329",
          tipBg: "#1c3529",
          tipInk: "#57c18f",
          dotColor: "#a3b3c6",
        }
      : {
          bg: "#f7f8f9",
          panel: "#eff1f3",
          surface: "#ffffff",
          line: "#e1e4e8",
          line2: "#eceef0",
          ink: "#1f2328",
          ink2: "#3e454d",
          muted: "#6e7781",
          faint: "#9ea7b0",
          accent: "#3b4754",
          accentFill: "#3b4754",
          accentSoft: "rgba(59,71,84,0.09)",
          accentLine: "rgba(59,71,84,0.26)",
          quoteBg: "#f0f2f5",
          quoteBar: "#3b4754",
          thBg: "#eceff2",
          codeBg: "#eceef1",
          pillBg: "#ffffff",
          tipBg: "#eaf6f0",
          tipInk: "#217a52",
          dotColor: "#4b5563",
        };
  }
  // Default: "vault" (素笺) — 100% aligned with PasswordVault main cold-gray/blue tokens.
  return {
    bg: base.surface,
    panel: dark ? base.side : base.soft2,
    surface: base.surface,
    line: base.line,
    line2: base.line2,
    ink: base.ink,
    ink2: base.ink2,
    muted: base.muted,
    faint: base.faint,
    accent: base.blue,
    accentFill: base.primaryBg,
    accentSoft: base.blueSoft,
    accentLine: base.blueLine,
    quoteBg: base.soft2,
    quoteBar: base.blue,
    thBg: base.soft,
    codeBg: base.field,
    pillBg: base.surface,
    tipBg: base.greenSoft,
    tipInk: base.green,
    dotColor: base.blue,
  };
}

export type NoteHeading = { level: number; text: string };

function plainTextOfNode(node: Node): string {
  if (node.type === "text") return node.text ?? "";
  if (!node.content) return "";
  return node.content.map(plainTextOfNode).join("");
}

export function extractNoteHeadings(item: Item): NoteHeading[] {
  const out: NoteHeading[] = [];
  if (item.noteFormat === "rich-v1" && item.noteDocument && typeof item.noteDocument === "object") {
    const visit = (n: Node) => {
      if (n.type === "heading") {
        const text = plainTextOfNode(n).trim();
        const level = Number(n.attrs?.level ?? 2);
        if (text) out.push({ level: Number.isFinite(level) ? level : 2, text });
      }
      for (const child of n.content ?? []) visit(child);
    };
    visit(item.noteDocument as Node);
    if (out.length > 0) return out;
  }
  const raw = String(item.note ?? "");
  for (const line of raw.split("\n")) {
    const m = /^(#{1,3})\s+(.+)$/.exec(line.trim());
    if (m) out.push({ level: m[1].length, text: m[2].trim() });
  }
  return out;
}

export function countNoteStats(item: Item): { words: number; todoDone: number; todoTotal: number } {
  let todoDone = 0;
  let todoTotal = 0;
  let text = "";

  if (item.noteFormat === "rich-v1" && item.noteDocument && typeof item.noteDocument === "object") {
    const visit = (n: Node) => {
      if (n.type === "taskItem") {
        todoTotal += 1;
        if (n.attrs?.checked === true) todoDone += 1;
      }
      if (n.type === "text" && n.text) text += n.text;
      for (const child of n.content ?? []) visit(child);
    };
    visit(item.noteDocument as Node);
  } else {
    const raw = String(item.note ?? "");
    text = raw;
    for (const line of raw.split("\n")) {
      const m = /^\s*[-*]\s+\[([ xX])\]\s+/.exec(line);
      if (m) {
        todoTotal += 1;
        if (m[1].toLowerCase() === "x") todoDone += 1;
      }
    }
  }

  const words = (text || String(item.note ?? "")).replace(/\s+/g, "").length;
  return { words, todoDone, todoTotal };
}
