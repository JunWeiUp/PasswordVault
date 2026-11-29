// Collapsible right-hand knowledge drawer for notes (Outline / Links / Info), styled with the active paper palette.
import { cleanup, effect, Scroll, signal, View } from "nsh";
import { Icon } from "../icons";
import { Row, T } from "../kit";
import { aiSettings } from "../ai";
import { desktopCapabilities } from "../native";
import { createItem, items, reveal, toast, type Item } from "../store";
import { catLeaf, extractWikilinks, findNoteBacklinks, isAiWritableCategory, noteToMarkdown, type NoteProperty } from "./knowledge";
import { extractNoteHeadings, type NotePaperPalette } from "./paperTheme";

export type DrawerTab = "outline" | "links" | "info";

export function NoteKnowledgeDrawer(props: {
  item: Item;
  palette: NotePaperPalette;
  tab?: DrawerTab;
  onTabChange?: (tab: DrawerTab) => void;
  onOpenHistory?: () => void;
}) {
  const item = () => props.item;
  const pal = () => props.palette;
  const localTab = signal<DrawerTab>(props.tab ?? "outline");
  const activeTab = () => props.tab ?? localTab();
  const setTab = (t: DrawerTab) => {
    localTab.set(t);
    props.onTabChange?.(t);
  };

  const outgoing = signal<string[]>([]);
  const incoming = signal<ReturnType<typeof findNoteBacklinks>>([]);
  let lastId = "";
  let timer: ReturnType<typeof setTimeout> | null = null;
  let alive = true;
  cleanup(() => {
    alive = false;
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
  });

  effect(() => {
    const cur = item();
    const list = items();
    const id = cur.id;
    const revKey = `${id}:${cur.title ?? ""}:${cur.slug ?? ""}:${cur.updatedAt ?? ""}:${list.length}`;
    void revKey;
    const computeNow = () => {
      if (!alive) return;
      outgoing.set(extractWikilinks(noteToMarkdown(cur)));
      incoming.set(findNoteBacklinks(cur, list));
    };
    if (timer !== null) {
      clearTimeout(timer);
      timer = null;
    }
    if (id !== lastId) {
      lastId = id;
      computeNow();
    } else {
      timer = setTimeout(() => {
        timer = null;
        computeNow();
      }, 450);
    }
  });

  const headings = () => extractNoteHeadings(item());
  const propsList = (): NoteProperty[] => (Array.isArray(item().noteProperties) ? item().noteProperties! : []);
  const writable = () => desktopCapabilities.ai && isAiWritableCategory(item().category, aiSettings());

  const findTarget = (titleOrSlug: string) =>
    items().find(
      (n) =>
        n.type === "secureNote" &&
        !n.isDeleted &&
        n.id !== item().id &&
        (n.title === titleOrSlug || n.slug === titleOrSlug),
    );

  const openOrCreateLink = (title: string) => {
    const existing = findTarget(title);
    if (existing) {
      reveal(existing);
      return;
    }
    if (item().isDeleted) return;
    void createItem("secureNote", { title, category: item().category ?? "" }).then(() => {
      toast(`已新建双链笔记「${title}」`);
    });
  };

  const tabButton = (id: DrawerTab, label: string) => (
    <View
      role="button"
      testID={`note-drawer-tab-${id}`}
      accessibilityState={{ selected: activeTab() === id }}
      onPress={() => setTab(id)}
      style={{
        flex: 1,
        paddingVertical: 5,
        paddingHorizontal: 6,
        borderRadius: 6,
        alignItems: "center",
        backgroundColor: activeTab() === id ? pal().surface : "transparent",
        cursor: "pointer",
      }}
    >
      <T size={11.5} weight={activeTab() === id ? "600" : "400"} color={activeTab() === id ? pal().ink : pal().muted}>
        {label}
      </T>
    </View>
  );

  return (
    <View
      testID="note-knowledge-drawer"
      style={{
        width: 244,
        flexShrink: 0,
        borderLeftWidth: 1,
        borderLeftColor: pal().line,
        backgroundColor: pal().panel,
      }}
    >
      <View
        style={{
          flexDirection: "row",
          gap: 2,
          padding: 8,
          borderBottomWidth: 1,
          borderBottomColor: pal().line2,
        }}
      >
        {tabButton("outline", `大纲`)}
        {tabButton("links", `双链 ${incoming().length + outgoing().length}`)}
        {tabButton("info", "信息")}
      </View>

      <Scroll style={{ flex: 1 }} contentStyle={{ padding: 12, gap: 14 }}>
        <If when={activeTab() === "outline"}>
          <View style={{ gap: 6 }}>
            <Row style={{ justifyContent: "space-between", paddingHorizontal: 4 }}>
              <T size={11} weight="600" color={pal().muted}>文档大纲</T>
              <T size={11} color={pal().faint}>{String(headings().length)}</T>
            </Row>
            <If
              when={headings().length > 0}
              else={<T size={12} color={pal().faint} style={{ paddingHorizontal: 4 }}>暂无标题章节（使用 H1–H3 即可生成大纲）</T>}
            >
              <View style={{ gap: 2 }}>
                {headings().map((h) => (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 6,
                      paddingVertical: 5,
                      paddingHorizontal: 8,
                      paddingLeft: h.level <= 1 ? 8 : h.level === 2 ? 12 : 22,
                      borderRadius: 6,
                    }}
                  >
                    <T size={11.5} color={pal().accent} weight="600">{h.level <= 2 ? "§" : "·"}</T>
                    <T size={12} color={pal().ink2} lines={1} style={{ flex: 1 }}>{h.text}</T>
                  </View>
                ))}
              </View>
            </If>
          </View>
        </If>

        <If when={activeTab() === "links"}>
          <View style={{ gap: 14 }}>
            <View style={{ gap: 6 }}>
              <Row style={{ justifyContent: "space-between", paddingHorizontal: 4 }}>
                <T size={11} weight="600" color={pal().muted}>反向链接</T>
                <T size={11} color={pal().faint}>{String(incoming().length)}</T>
              </Row>
              <If
                when={incoming().length > 0}
                else={<T size={12} color={pal().faint} style={{ paddingHorizontal: 4 }}>暂无其他笔记引用此页</T>}
              >
                <View style={{ gap: 6 }}>
                  {incoming().map((b) => (
                    <View
                      role="button"
                      onPress={() => reveal(b.item)}
                      style={{
                        padding: 8,
                        borderRadius: 7,
                        borderWidth: 1,
                        borderColor: pal().line2,
                        backgroundColor: pal().surface,
                        gap: 3,
                        cursor: "pointer",
                      }}
                      hoverStyle={{ borderColor: pal().accentLine }}
                    >
                      <T size={12} weight="600" color={pal().ink} lines={1}>{b.item.title || "未命名笔记"}</T>
                      <If when={!!b.snippet}>
                        <T size={11} color={pal().muted} lines={2}>{b.snippet}</T>
                      </If>
                    </View>
                  ))}
                </View>
              </If>
            </View>

            <View style={{ gap: 6 }}>
              <Row style={{ justifyContent: "space-between", paddingHorizontal: 4 }}>
                <T size={11} weight="600" color={pal().muted}>出链引用</T>
                <T size={11} color={pal().faint}>{String(outgoing().length)}</T>
              </Row>
              <If
                when={outgoing().length > 0}
                else={<T size={12} color={pal().faint} style={{ paddingHorizontal: 4 }}>正文尚无 [[双链]]</T>}
              >
                <View style={{ gap: 5 }}>
                  {outgoing().map((title) => {
                    const target = findTarget(title);
                    return (
                      <View
                        role="button"
                        onPress={() => openOrCreateLink(title)}
                        style={{
                          paddingHorizontal: 8,
                          paddingVertical: 6,
                          borderRadius: 7,
                          borderWidth: 1,
                          borderColor: pal().line2,
                          backgroundColor: pal().surface,
                          gap: 2,
                          cursor: "pointer",
                        }}
                        hoverStyle={{ borderColor: pal().accentLine }}
                      >
                        <T size={12} weight="500" color={pal().accent} lines={1}>{`[[${title}]]`}</T>
                        <T size={10.5} color={pal().muted} lines={1}>
                          {target ? catLeaf(target.category) : "点击新建该笔记"}
                        </T>
                      </View>
                    );
                  })}
                </View>
              </If>
            </View>
          </View>
        </If>

        <If when={activeTab() === "info"}>
          <View style={{ gap: 14 }}>
            <View style={{ gap: 6 }}>
              <T size={11} weight="600" color={pal().muted} style={{ paddingHorizontal: 4 }}>加密与存储</T>
              <InfoRow pal={pal()} k="目录" v={catLeaf(item().category)} />
              <InfoRow pal={pal()} k="AI 权限" v={writable() ? "白名单可写" : "仅手动编辑"} />
              <InfoRow pal={pal()} k="存储引擎" v="SQLCipher + blobs/" />
              <If when={!!props.onOpenHistory && !item().isDeleted}>
                <View
                  role="button"
                  onPress={() => props.onOpenHistory?.()}
                  style={{
                    flexDirection: "row",
                    alignItems: "center",
                    justifyContent: "center",
                    gap: 6,
                    paddingVertical: 6,
                    borderRadius: 7,
                    borderWidth: 1,
                    borderColor: pal().line,
                    backgroundColor: pal().surface,
                    cursor: "pointer",
                    marginTop: 2,
                  }}
                >
                  <Icon name="history" size={12} tint={pal().accent} />
                  <T size={11.5} color={pal().accent} weight="500">查看版本历史</T>
                </View>
              </If>
            </View>

            <View style={{ gap: 6 }}>
              <Row style={{ justifyContent: "space-between", paddingHorizontal: 4 }}>
                <T size={11} weight="600" color={pal().muted}>自定义属性</T>
                <T size={11} color={pal().faint}>{String(propsList().length)}</T>
              </Row>
              <If
                when={propsList().length > 0}
                else={<T size={12} color={pal().faint} style={{ paddingHorizontal: 4 }}>暂无自定义属性</T>}
              >
                <View style={{ gap: 5 }}>
                  {propsList().map((p) => (
                    <InfoRow pal={pal()} k={p.key} v={p.value || "—"} />
                  ))}
                </View>
              </If>
            </View>
          </View>
        </If>
      </Scroll>
    </View>
  );
}

function InfoRow(props: { pal: NotePaperPalette; k: string; v: string }) {
  return (
    <View
      style={{
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        gap: 8,
        paddingHorizontal: 8,
        paddingVertical: 6,
        borderRadius: 7,
        borderWidth: 1,
        borderColor: props.pal.line2,
        backgroundColor: props.pal.surface,
      }}
    >
      <T size={11.5} color={props.pal.muted} lines={1}>{props.k}</T>
      <T size={11.5} weight="500" color={props.pal.ink} lines={1} style={{ maxWidth: 130 }}>{props.v}</T>
    </View>
  );
}
