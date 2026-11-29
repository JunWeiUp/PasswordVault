// Clean, auto-height reading view for Notes (`预览` mode), with polished typography,
// clickable [[wikilinks]], pv-asset:// preview triggers, and code-block copy buttons.
import { View } from "nsh";
import { TextView } from "nsh/base";
import { NoteMarkdown } from "passwordvault/native";
import { openSite } from "../kit";
import { createItem, items, reveal, toast, type Item } from "../store";
import { c, fs, MONO } from "../theme";
import { listNoteAssets } from "../api/noteAssets";
import { openAssetPreviewSheet } from "./AssetPreviewSheet";
import { documentFor, type Node } from "./model";
import { notePalette, type NotePaperPalette } from "./paperTheme";
import { project } from "./projection";

function resolveDoc(item: Item): Node {
  if (item.noteFormat === "rich-v1" && item.noteDocument) return item.noteDocument;
  try {
    const parsed = JSON.parse(NoteMarkdown.fromMarkdown(String(item.note ?? "")));
    if (parsed?.noteDocument) return parsed.noteDocument as Node;
  } catch {}
  return documentFor({ id: item.id, note: item.note, noteFormat: "plain" });
}

export function NotePreviewView(props: { item: Item; paper?: NotePaperPalette }) {
  const pal = () => props.paper ?? notePalette("vault");
  const onLinkPress = ({ url }: { url: string }) => {
    if (!url) return;
    if (url.startsWith("pv-wiki://")) {
      const title = decodeURIComponent(url.slice("pv-wiki://".length)).trim();
      if (!title) return;
      const target = items().find(
        (n) => n.type === "secureNote" && !n.isDeleted && n.title?.trim().toLowerCase() === title.toLowerCase(),
      );
      if (target) {
        reveal(target);
      } else {
        void createItem("secureNote", { title, category: props.item.category ?? "" }).then(() => {
          toast(`已创建并打开关联笔记「${title}」`);
        });
      }
      return;
    }
    if (url.startsWith("pv-asset://")) {
      const aid = url.slice("pv-asset://".length).trim();
      if (!aid) return;
      void listNoteAssets(props.item.id).then((list) => {
        const asset = list.find((a) => a.id === aid);
        if (asset) openAssetPreviewSheet(props.item.id, asset);
        else toast("未找到该加密资产附件");
      });
      return;
    }
    if (/^(https?:\/\/|mailto:)/i.test(url)) {
      openSite(url);
    }
  };

  return (
    <View testID="note-preview-view" style={{ paddingTop: 6, paddingBottom: 14 }}>
      <TextView
        document={project(resolveDoc(props.item))}
        selectable
        links="report"
        codeBlockActions={[{ id: "copy", label: "复制代码" }]}
        onLinkPress={onLinkPress}
        styles={{
          root: { fontSize: fs(15), lineHeight: fs(27), color: pal().ink },
          paragraph: { marginTop: 0, marginBottom: 14, lineHeight: fs(27), color: pal().ink },
          heading1: { fontSize: fs(22), lineHeight: fs(31), fontWeight: "700", marginTop: 10, marginBottom: 12, color: pal().ink },
          heading2: { fontSize: fs(18), lineHeight: fs(27), fontWeight: "600", marginTop: 26, marginBottom: 10, color: pal().ink },
          heading3: { fontSize: fs(15.5), lineHeight: fs(24), fontWeight: "600", marginTop: 18, marginBottom: 8, color: pal().ink },
          blockquote: {
            borderLeftWidth: 2.5,
            borderLeftColor: pal().quoteBar,
            backgroundColor: pal().quoteBg,
            borderRadius: 8,
            paddingLeft: 14,
            paddingRight: 14,
            paddingVertical: 10,
            marginTop: 6,
            marginBottom: 16,
            color: pal().ink2,
          },
          list: { marginTop: 2, marginBottom: 14, gap: 6 },
          listItem: { lineHeight: fs(26) },
          listMarker: { color: pal().muted },
          codeBlock: {
            backgroundColor: pal().panel,
            borderWidth: 1,
            borderColor: pal().line,
            borderRadius: 8,
            padding: 12,
            marginTop: 4,
            marginBottom: 14,
          },
          codeBlockCode: { fontFamily: MONO, fontSize: fs(13), lineHeight: fs(21) },
          code: { fontFamily: MONO, fontSize: fs(13), backgroundColor: pal().codeBg, color: pal().accent, paddingHorizontal: 5, borderRadius: 4 },
          link: { color: pal().accent },
          table: { marginTop: 6, marginBottom: 16, borderWidth: 1, borderColor: pal().line, borderRadius: 8 },
          tableHeaderCell: { backgroundColor: pal().thBg, padding: 9, fontSize: fs(12.5), fontWeight: "600", color: pal().ink2 },
          tableCell: { padding: 9, fontSize: fs(13.5), borderTopWidth: 1, borderTopColor: pal().line, color: pal().ink },
          rule: { borderTopWidth: 1, borderTopColor: pal().line2, marginVertical: 18 },
        }}
      />
    </View>
  );
}
