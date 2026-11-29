import { shortcutLabel } from "./shortcut-label";
// The right column: toolbar and the selected item's details.
import { type JSX, Scroll, signal, View } from "nsh";
import { Menu } from "nsh/desktop";
import { Input } from "nsh/base";
import { Icon } from "./icons";
import {
  Banner, Btn, copySecret, Empty, Field, Group, IconBtn, openSite, Row, SectionHead, SmallAction, Strength, strengthOf, T,
} from "./kit";
import {
  audit, DEST_NAME, dest, edit, editing, flush, items, lock, meshConflicts, noteCategories, onLock, restore, saveError, saveState,
  selected, toggleFavorite, type Item,
} from "./store";
import { openConflictResolver } from "./history/ConflictResolverSheet";
import { askDeleteForever, askSaveMilestone, askTrash, showPasswordHistory } from "./sheets";
import { moveToCategoryMenu, rowMenu, Tile } from "./ItemList";
import { c, layout, MONO, fs } from "./theme";
import { formatCode, secondsLeft, useCode } from "./totp";
import { askGeneratedPassword } from "./Tools";
import { NoteFloatingToolbarHost, RichNoteEditor } from "./notes/RichNoteEditor";
import { NotePreviewView } from "./notes/NotePreviewView";
import { getUiPref, setUiPref } from "./api/extensions";
import { AgentAutoSaveBanner, NoteLinksSection, NoteMarkdownPane, NotePropertiesPanel } from "./notes/NoteKnowledgePanels";
import { NoteAssetsSection, NoteExternalEditBanner } from "./notes/NoteAssetsPanel";
import { catLeaf } from "./notes/knowledge";
import { openItemHistory } from "./history";
import { openMergeAccountsSheet } from "./entries/MergeAccountsDialog";
import { askExportNote } from "./notes/export";
import { DeviceDetail, deviceTitle } from "./devices";
import { AccountDetail } from "./entries/AccountDetail";
import { CodeDetail } from "./entries/CodeDetail";
import { CustomFields } from "./entries/shared";
import { IdentityDocument } from "./entries/IdentityDocument";
import { isDocumentField } from "./entries/documents";
import { openSettings } from "./Settings";
import {
  NOTE_THEME_LABEL,
  noteDrawerOpen,
  noteLineNumbers,
  noteTheme,
  noteWidth,
  setNoteDrawerOpen,
  setNoteLineNumbers,
  setNoteTheme,
  setNoteWidth,
  setSidebarCollapsed,
  sidebarCollapsed,
  type NoteTheme,
} from "./preferences";
import { NoteKnowledgeDrawer, type DrawerTab } from "./notes/NoteKnowledgeDrawer";
import { countNoteStats, extractNoteHeadings, NOTE_THEME_DOT, notePalette } from "./notes/paperTheme";
import { vaultInstance } from "./store";

const noteModeOverride = signal<"edit" | "preview" | "md" | null>(null);
onLock(() => noteModeOverride.set(null));
const noteMode = (): "edit" | "preview" | "md" => {
  const override = noteModeOverride();
  if (override) return override;
  const saved = getUiPref<string>("noteMode", "edit");
  return saved === "preview" || saved === "md" ? saved : "edit";
};
function setNoteMode(next: "edit" | "preview" | "md") {
  noteModeOverride.set(next);
  // Persist reading/editing preference via generic encrypted settings.uiPrefs pass-through (zero Rust schema).
  if (next === "edit" || next === "preview") {
    void setUiPref("noteMode", next);
  }
}

function Toolbar(props: { item: Item; extra?: JSX.Element; bg?: string; borderColor?: string }) {
  const item = () => props.item;
  return (
    <View desktop={{ windowDrag: true }} style={{ height: layout.toolbar, flexDirection: "row", alignItems: "center", paddingLeft: 26, paddingRight: 18, gap: 10, borderBottomWidth: 1, borderBottomColor: props.borderColor ?? c().line, backgroundColor: props.bg }}>
      <Row gap={6} style={{ flex: 1, minWidth: 0 }}>
        <T size={12} color={c().muted}>{DEST_NAME[dest()]}</T>
        <If when={item().type === "secureNote" && item().category}>
          <Icon name="chev" size={11} tint={c().faint} />
          <T size={12} color={c().muted}>{catLeaf(item().category)}</T>
        </If>
        <Icon name="chev" size={11} tint={c().faint} />
        <T size={12} weight="500" lines={1} style={{ flexShrink: 1 }}>{item().type === "device" ? deviceTitle(item()) : item().title || "未命名"}</T>
        <View style={{ width: 12 }} />
        <SaveStatus item={item()} />
      </Row>
      <View desktop={{ windowDrag: false }} style={{ flexDirection: "row", alignItems: "center", gap: 6 }}>
        <If when={item().isDeleted} else={
          <>
            <IconBtn icon="star" label={item().isFavorite ? "取消收藏" : "收藏"} fill={item().isFavorite} tint={item().isFavorite ? "#e3a008" : undefined} onPress={() => toggleFavorite(item())} />
            {props.extra}
            <IconBtn testID="detail-more" icon="more" label="更多操作" onPress={() => void Menu.popup(moreMenu(item()))} />
          </>
        }>
          <Btn testID="restore" label="恢复" icon="history" onPress={() => void restore(item())} />
          <Btn label="永久删除…" kind="danger" onPress={() => askDeleteForever(item())} />
        </If>
      </View>
    </View>
  );
}

function moreMenu(item: Item) {
  return [
    ...(item.type === "password"
      ? [
          { label: "合并关联账号…", onSelect: () => openMergeAccountsSheet(item.id) },
          { label: "生成新密码…", onSelect: () => askGeneratedPassword(item) },
        ]
      : []),
    ...(item.passwordHistory?.length ? [{ label: "密码历史…", onSelect: () => showPasswordHistory(item) }] : []),
    { label: "版本历史…", onSelect: () => openItemHistory(item) },
    { label: "复制条目链接", onSelect: () => copySecret(`passwordvault://item/${item.id}`, "条目链接") },
    ...(item.type === "secureNote" ? [
      { label: "保存里程碑版本…", onSelect: () => askSaveMilestone(item) },
      { label: "显示行号", checked: noteLineNumbers(), onSelect: () => setNoteLineNumbers(!noteLineNumbers()) },
      { label: "查看规范 Markdown", onSelect: () => setNoteMode("md") },
      { label: "另存为 Markdown…", onSelect: () => askExportNote(item, "markdown") },
      { label: "另存为 HTML…", onSelect: () => askExportNote(item, "html") },
    ] : []),
    { type: "separator" as const },
    ...rowMenu(item).filter((m: any) => m.label === "置顶" || m.label === "取消置顶"),
    { label: "移到回收站…", shortcut: "mod+backspace", onSelect: () => askTrash(item) },
  ];
}

function SaveStatus(props: { item: Item }) {
  return (
    <Row gap={6} style={{ flexShrink: 0 }}>
      <If when={!props.item.isDeleted} else={<T size={11.5} color={c().muted}>只读 · 已移到回收站</T>}>
        <If when={saveState() === "failed"} else={
          <>
            <Icon name={saveState() === "saving" ? "sync" : "check"} size={12} tint={saveState() === "saving" ? c().muted : c().green} />
            <T size={11.5} color={c().muted}>{saveState() === "saving" ? "正在加密保存…" : "已加密保存"}</T>
          </>
        }>
          <Icon name="alert" size={12} tint={c().red} />
          <T size={11.5} color={c().red}>保存失败</T>
        </If>
      </If>
    </Row>
  );
}

/** The toolbar shows the compact state; a failed save also needs its reason and retry in view. */
function SaveFailure() {
  return <If when={saveState() === "failed"}><Banner tone="err" title="保存失败，修改仍保留在窗口中" actions={<Btn label="重试" onPress={() => void flush()} />}>{saveError()}</Banner></If>;
}

function EditButton() {
  return (
    <Btn label={editing() ? "完成" : "编辑"} icon={editing() ? "check" : "edit"} kind={editing() ? "primary" : "default"}
      tooltip={shortcutLabel("⌘E")}  onPress={() => { editing.update((e) => !e); if (!editing()) void flush(); }} />
  );
}

function Hero(props: { item: Item; sub: string }) {
  const item = () => props.item;
  const canEdit = () => editing() && !item().isDeleted;
  return (
    <Row gap={16} style={{ marginBottom: 20 }}>
      <Tile item={item()} size={60} />
      <View style={{ flex: 1, minWidth: 0, gap: 4 }}>
        <If when={canEdit()} else={<T size={26} weight="600" lines={2} selectable>{item().title || "未命名"}</T>}>
          <Input value={item().title} accessibilityLabel="标题" placeholder="标题" onChange={({ value }) => edit(item().id, (d) => (d.title = value))}
            style={{ fontSize: fs(20), fontWeight: "600", paddingHorizontal: 8, paddingVertical: 4, borderRadius: 6, borderWidth: 1, borderColor: c().line, color: c().ink, backgroundColor: c().surface }} />
        </If>
        <T size={12} color={c().muted} lines={1}>{props.sub}</T>
      </View>
    </Row>
  );
}

const field = (item: Item, key: string) => (v: string) => edit(item.id, (d) => (d[key] = v));

function NoteBlock(props: { item: Item }) {
  const item = () => props.item;
  return (
    <>
      <SectionHead title="备注" />
      <If when={editing() && !item().isDeleted} else={
        item().note ? <View style={{ borderLeftWidth: 2, borderLeftColor: c().blueLine, paddingLeft: 14 }}><T size={12.5} color={c().ink2} selectable>{item().note}</T></View> : <T size={11.5} color={c().muted}>没有备注。</T>
      }>
        <Input multiline value={item().note ?? ""} accessibilityLabel="备注" onChange={({ value }) => edit(item().id, (d) => (d.note = value))}
          style={{ minHeight: 80, fontSize: fs(13), padding: 8, borderRadius: 7, borderWidth: 1, borderColor: c().line, color: c().ink, backgroundColor: c().surface }} />
      </If>
    </>
  );
}

function Meta(props: { item: Item }) {
  const item = () => props.item;
  return (
    <>
      <SectionHead title="记录" />
      <Group>
        <Field label="分类" value={item().category ?? ""} editing={editing()} onChange={field(item(), "category")} nocopy />
        <Field label="标签" value={(item().tags ?? []).join("、")} editing={editing()} nocopy placeholder="用顿号分隔"
          onChange={(v) => edit(item().id, (d) => (d.tags = v.split(/[、,，]/).map((s) => s.trim()).filter(Boolean)))} />
        <Field label="修改时间" value={item().updatedAt ? new Date(item().updatedAt).toLocaleString() : ""} nocopy />
        <If when={item().type === "password"}>
          <Field label="密码历史" value={item().passwordHistory?.length ? `${item().passwordHistory.length} 个旧密码` : "暂无"} nocopy
            actions={item().passwordHistory?.length ? <Btn kind="ghost" label="查看" onPress={() => showPasswordHistory(item())} /> : undefined} />
        </If>
      </Group>
    </>
  );
}

const nested = (item: Item, group: "card" | "identity", key: string) => (v: string) =>
  edit(item.id, (d) => {
    d[group] = { ...(d[group] ?? {}), [key]: v };
  });

function WalletDetail(props: { item: Item }) {
  const item = () => props.item;
  const card = () => item().card ?? {};
  const id = () => item().identity ?? {};
  const words = signal(false);
  if (item().type === "creditCard") {
    return (
      <>
        <Hero item={item()} sub={[card().brand, card().cardholder].filter(Boolean).join(" · ") || "银行卡"} />
        <View style={{ width: 340, height: 196, borderRadius: 16, backgroundColor: "#1f2d4a", padding: 22, justifyContent: "space-between", marginBottom: 20 }}>
          <Row style={{ justifyContent: "space-between" }}><T weight="600" color="#e9eef8">{item().title}</T><T size={12} color="#e9eef8">{card().brand ?? ""}</T></Row>
          <View style={{ width: 38, height: 28, borderRadius: 5, backgroundColor: "#c9b27a" }} />
          <T mono size={19} color="#e9eef8">•••• •••• •••• {String(card().number ?? "").slice(-4) || "····"}</T>
          <Row style={{ justifyContent: "space-between" }}><T size={11} color="#cfd8ea">{card().cardholder ?? ""}</T><T size={11} color="#cfd8ea">有效期 {card().expiryMonth ?? "--"}/{card().expiryYear ?? "--"}</T></Row>
        </View>
        <Row gap={8} style={{ marginBottom: 6 }}>
          <Btn label="复制卡号" icon="copy" kind="primary" disabled={!card().number} onPress={() => copySecret(String(card().number ?? "").replace(/\s/g, ""), "卡号")} />
          <Btn label="复制安全码" disabled={!card().securityCode} onPress={() => copySecret(card().securityCode, "安全码")} />
        </Row>
        <SectionHead title="银行卡信息" />
        <Group>
          <Field label="持卡人" value={card().cardholder ?? ""} editing={editing()} onChange={nested(item(), "card", "cardholder")} />
          <Field label="卡号" value={card().number ?? ""} secret editing={editing()} onChange={nested(item(), "card", "number")} />
          <Field label="有效期（月）" value={card().expiryMonth ?? ""} editing={editing()} onChange={nested(item(), "card", "expiryMonth")} placeholder="MM" />
          <Field label="有效期（年）" value={card().expiryYear ?? ""} editing={editing()} onChange={nested(item(), "card", "expiryYear")} placeholder="YYYY" />
          <Field label="安全码" value={card().securityCode ?? ""} secret editing={editing()} onChange={nested(item(), "card", "securityCode")} />
          <Field label="卡组织" value={card().brand ?? ""} editing={editing()} onChange={nested(item(), "card", "brand")} placeholder="Visa、银联…" />
        </Group>
        <NoteBlock item={item()} />
        <Meta item={item()} />
      </>
    );
  }
  if (item().type === "identity") {
    const f = (label: string, key: string, secret = false) => <Field label={label} value={id()[key] ?? ""} secret={secret} editing={editing()} onChange={nested(item(), "identity", key)} />;
    return (
      <>
        <Hero item={item()} sub="身份信息" />
        <SectionHead title="个人信息" />
        <Group>{f("姓", "lastName")}{f("名", "firstName")}{f("邮箱", "email")}{f("电话", "phone")}{f("公司", "company")}</Group>
        <SectionHead title="地址" />
        <Group>{f("地址 1", "address1")}{f("地址 2", "address2")}{f("城市", "city")}{f("省/州", "region")}{f("邮编", "postalCode")}{f("国家/地区", "country")}</Group>
        <IdentityDocument item={item()} editing={editing()} />
        <If when={editing() || (item().customFields ?? []).some((x: any) => !isDocumentField(x))}>
          <CustomFields item={item()} editing={editing()} skip={isDocumentField} />
        </If>
        <NoteBlock item={item()} />
        <Meta item={item()} />
      </>
    );
  }
  return (
    <>
      <Hero item={item()} sub={item().network ?? "加密货币钱包"} />
      <Row gap={8} style={{ marginBottom: 6 }}>
        <Btn label="复制地址" icon="copy" kind="primary" disabled={!item().address} onPress={() => copySecret(item().address, "收款地址")} />
      </Row>
      <SectionHead title="钱包信息" />
      <Group>
        <Field label="网络" value={item().network ?? ""} editing={editing()} onChange={field(item(), "network")} />
        <Field label="收款地址" value={item().address ?? ""} mono editing={editing()} onChange={field(item(), "address")} />
        <Field label="私钥" value={item().privateKey ?? ""} secret nocopy editing={editing()} onChange={field(item(), "privateKey")} />
      </Group>
      <SectionHead title="助记词" note="默认隐藏；不提供复制" right={!editing() && item().mnemonic ? <Btn label={words() ? "隐藏" : "显示助记词"} icon="eye" onPress={() => words.update((w) => !w)} /> : undefined} />
      <If when={editing()} else={
        <If when={item().mnemonic} else={<T size={11.5} color={c().muted}>未保存助记词。</T>}>
          <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {String(item().mnemonic).trim().split(/\s+/).map((w, i) => (
              <View style={{ width: "23%", flexDirection: "row", gap: 8, borderWidth: 1, borderColor: c().line, borderRadius: 7, paddingHorizontal: 10, paddingVertical: 8 }}>
                <T mono size={12} color={c().faint}>{i + 1}</T>
                <T mono size={12.5}>{words() ? w : "•••••"}</T>
              </View>
            ))}
          </View>
        </If>
      }>
        <Input multiline masked value={item().mnemonic ?? ""} accessibilityLabel="助记词" onChange={({ value }) => field(item(), "mnemonic")(value)}
          style={{ minHeight: 70, fontFamily: MONO, fontSize: fs(12.5), padding: 8, borderRadius: 7, borderWidth: 1, borderColor: c().line, color: c().ink, backgroundColor: c().surface }} />
      </If>
      <NoteBlock item={item()} />
      <Meta item={item()} />
    </>
  );
}

function NoteDetail(props: { item: Item }) {
  const item = () => props.item;
  const canEdit = () => noteMode() === "edit" && !item().isDeleted;
  const pal = () => notePalette(noteTheme());
  const stats = () => countNoteStats(item());
  const headings = () => extractNoteHeadings(item());
  const drawerTab = signal<DrawerTab>("outline");
  const focusMode = signal(false);
  const prevSidebarCollapsed = signal(false);
  const minimapOpen = signal(false);
  const activeHeadingIdx = signal(0);
  const wikilinkTargets = () =>
    items()
      .filter((n) => n.type === "secureNote" && !n.isDeleted && n.id !== item().id && n.title?.trim())
      .map((n) => n.title.trim());

  const toggleFocus = () => {
    const next = !focusMode();
    focusMode.set(next);
    if (next) {
      prevSidebarCollapsed.set(sidebarCollapsed());
      setSidebarCollapsed(true);
      setNoteDrawerOpen(false);
      minimapOpen.set(false);
    } else {
      setSidebarCollapsed(prevSidebarCollapsed());
    }
  };

  const openThemeMenu = () => {
    const order: NoteTheme[] = ["vault", "bluetopaz", "graphite", "morz"];
    const hints: Record<NoteTheme, string> = {
      vault: "素笺（默认 · 融合主界面）",
      bluetopaz: "蓝托帕石（柔和冰蓝）",
      graphite: "石墨（极简冷灰）",
      morz: "墨与纸（暖米纸 · 朱砂红）",
    };
    void Menu.popup(
      order.map((t) => ({
        label: `${noteTheme() === t ? "✓ " : "   "}${hints[t]}`,
        onSelect: () => setNoteTheme(t),
      })),
    );
  };

  const toggleDrawer = (tab?: DrawerTab) => {
    if (tab && noteDrawerOpen() && drawerTab() === tab) {
      setNoteDrawerOpen(false);
    } else {
      if (tab) drawerTab.set(tab);
      setNoteDrawerOpen(tab ? true : !noteDrawerOpen());
    }
  };

  const modeLabel = (m: "edit" | "md" | "preview") => (m === "edit" ? "编辑" : m === "md" ? "源码" : "阅读");

  const extra = (
    <If when={!item().isDeleted}>
      <Row gap={6}>
        <Btn testID="note-history-btn" label="历史" icon="history" onPress={() => openItemHistory(item())} />
        <View
          role="button"
          testID="note-drawer-toggle"
          accessibilityLabel={noteDrawerOpen() ? "收起知识面板" : "展开知识面板"}
          accessibilityState={{ selected: noteDrawerOpen() }}
          onPress={() => toggleDrawer()}
          style={{
            flexDirection: "row",
            alignItems: "center",
            gap: 5,
            height: 28,
            paddingHorizontal: 9,
            borderRadius: 7,
            borderWidth: 1,
            borderColor: noteDrawerOpen() ? pal().accentLine : pal().line,
            backgroundColor: noteDrawerOpen() ? pal().accentSoft : pal().surface,
            cursor: "pointer",
          }}
        >
          <Icon name="sidebar" size={13} tint={noteDrawerOpen() ? pal().accent : pal().muted} />
          <T size={12} weight={noteDrawerOpen() ? "600" : "400"} color={noteDrawerOpen() ? pal().accent : pal().ink2}>
            知识面板
          </T>
        </View>
      </Row>
    </If>
  );

  return (
    <View testID="note-morz-stage" style={{ flex: 1, backgroundColor: pal().bg }}>
      <Toolbar item={item()} extra={extra} bg={pal().bg} borderColor={pal().line2} />
      <View style={{ flex: 1, flexDirection: "row", minHeight: 0 }}>
        <View style={{ flex: 1, position: "relative", minWidth: 0 }}>
          <Scroll
            style={{ flex: 1, backgroundColor: pal().bg }}
            contentStyle={{
              paddingHorizontal: 48,
              paddingTop: 28,
              paddingBottom: 112,
              alignItems: "center",
            }}
          >
            <View style={{ width: "100%", maxWidth: noteWidth() === "wide" ? 940 : 720 }}>
              <SaveFailure />
              <If when={item().isDeleted}>
                <Banner tone="info" title="已移到回收站" actions={<Btn label="恢复" onPress={() => void restore(item())} />}>
                  恢复后回到原分类{item().category ? `「${item().category}」` : ""}。
                </Banner>
              </If>
              <If
                when={canEdit() || (noteMode() === "md" && !item().isDeleted)}
                else={
                  <T size={28} weight="700" color={pal().ink} selectable style={{ fontFamily: "Songti SC", marginBottom: 12 }}>
                    {item().title || "未命名笔记"}
                  </T>
                }
              >
                <Input
                  value={item().title}
                  accessibilityLabel="标题"
                  placeholder="标题"
                  onChange={({ value }) => edit(item().id, (d) => (d.title = value))}
                  style={{
                    fontFamily: "Songti SC",
                    fontSize: fs(28),
                    fontWeight: "700",
                    color: pal().ink,
                    backgroundColor: "transparent",
                    borderWidth: 0,
                    paddingVertical: 4,
                    marginBottom: 10,
                  }}
                />
              </If>
              <If when={!focusMode()}>
                <NotePropertiesPanel
                  item={item()}
                  editable={canEdit() || (noteMode() === "md" && !item().isDeleted)}
                  paper={pal()}
                  defaultCollapsed
                />
              </If>
              <If when={!!meshConflicts()[item().id]}>
                <Banner
                  tone="warn"
                  title={`检测到并行编辑分支（${meshConflicts()[item().id]?.section || "正文段落"}）`}
                  actions={
                    <Row gap={6}>
                      <Btn label="打开分屏解决" kind="primary" onPress={() => openConflictResolver(item().id)} />
                      <Btn label="版本历史" icon="history" onPress={() => openItemHistory(item())} />
                    </Row>
                  }
                >
                  {meshConflicts()[item().id]?.assetGuard || "两端附件引用已取并集保护（0 项丢失）"} · 未选用分支保留 {meshConflicts()[item().id]?.retentionDays || 30} 天。
                </Banner>
              </If>
              <NoteExternalEditBanner item={item()} />
              <AgentAutoSaveBanner item={item()} onOpenHistory={() => openItemHistory(item())} />
              <View style={{ height: 1, backgroundColor: pal().line2, marginTop: 2, marginBottom: 18 }} />
              <If
                when={!item().noteSummary}
                else={
                  <View testID="note-l1-preview" style={{ gap: 10, paddingVertical: 6 }}>
                    <Row gap={8}>
                      <T size={11.5} color={pal().accent}>L1 摘要已就绪 · 正在按需解密完整富文本…</T>
                    </Row>
                    <T size={14} color={pal().ink2} selectable style={{ lineHeight: 24 }}>
                      {String(item().note ?? "").trim() || "（正在加载正文…）"}
                    </T>
                  </View>
                }
              >
                <If
                  when={noteMode() === "md"}
                  else={
                    <If
                      when={noteMode() === "preview" || item().isDeleted}
                      else={
                        <RichNoteEditor
                          item={item() as any}
                          editable={canEdit()}
                          vault={vaultInstance}
                          wikilinkTargets={wikilinkTargets()}
                          paper={pal()}
                          floatingToolbar
                          onMilestone={() => askSaveMilestone(item())}
                          onOpenHistory={() => openItemHistory(item())}
                          onChange={(patch, owner) => edit(owner ?? item().id, (d) => Object.assign(d, patch))}
                        />
                      }
                    >
                      <NotePreviewView item={item()} paper={pal()} />
                    </If>
                  }
                >
                  <NoteMarkdownPane item={item()} editable={!item().isDeleted} paper={pal()} />
                </If>
              </If>
              <If when={!focusMode()}>
                <NoteAssetsSection item={item()} editable={!item().isDeleted} />
                <If when={!noteDrawerOpen()}>
                  <NoteLinksSection item={item()} />
                </If>
              </If>
            </View>
          </Scroll>

          {/* 右侧悬浮迷你大纲条 (Morz Minimap Ticks) */}
          <If when={noteMode() !== "md" && headings().length > 0}>
            <View
              testID="note-minimap"
              style={{
                position: "absolute",
                right: 12,
                top: 140,
                flexDirection: "row",
                alignItems: "flex-start",
                gap: 8,
                pointerEvents: "none",
              }}
            >
              <If when={minimapOpen()}>
                <View
                  testID="note-minimap-popover"
                  style={{
                    width: 196,
                    padding: 8,
                    borderRadius: 10,
                    borderWidth: 1,
                    borderColor: pal().line,
                    backgroundColor: pal().pillBg,
                    boxShadow: "0 8px 24px rgba(27,42,68,0.14)",
                    gap: 2,
                    pointerEvents: "auto",
                  }}
                >
                  <Row style={{ justifyContent: "space-between", paddingHorizontal: 6, paddingBottom: 4 }}>
                    <T size={11} weight="600" color={pal().muted}>大纲 · {headings().length} 节</T>
                    <View role="button" onPress={() => { minimapOpen.set(false); toggleDrawer("outline"); }} style={{ cursor: "pointer" }}>
                      <T size={10.5} color={pal().accent}>固定</T>
                    </View>
                  </Row>
                  {headings().slice(0, 10).map((h, i) => (
                    <View
                      role="button"
                      onPress={() => { activeHeadingIdx.set(i); minimapOpen.set(false); }}
                      style={{
                        flexDirection: "row",
                        alignItems: "center",
                        gap: 6,
                        paddingVertical: 4,
                        paddingHorizontal: 6,
                        paddingLeft: h.level >= 3 ? 16 : 6,
                        borderRadius: 6,
                        backgroundColor: activeHeadingIdx() === i ? pal().accentSoft : "transparent",
                        cursor: "pointer",
                      }}
                      hoverStyle={{ backgroundColor: pal().accentSoft }}
                    >
                      <T size={11} color={pal().accent}>{h.level <= 2 ? "§" : "·"}</T>
                      <T size={11.5} weight={activeHeadingIdx() === i ? "600" : "400"} color={activeHeadingIdx() === i ? pal().accent : pal().ink2} lines={1} style={{ flex: 1 }}>
                        {h.text}
                      </T>
                    </View>
                  ))}
                </View>
              </If>
              <View
                role="button"
                testID="note-minimap-trigger"
                accessibilityLabel="文档迷你大纲"
                onPress={() => minimapOpen.update((v) => !v)}
                style={{
                  alignItems: "flex-end",
                  gap: 6,
                  paddingHorizontal: 4,
                  paddingVertical: 8,
                  cursor: "pointer",
                  pointerEvents: "auto",
                }}
              >
                {headings().slice(0, 12).map((h, i) => (
                  <View
                    style={{
                      width: activeHeadingIdx() === i ? 18 : h.level >= 3 ? 9 : 14,
                      height: 2,
                      borderRadius: 2,
                      backgroundColor: activeHeadingIdx() === i ? pal().accent : pal().faint,
                      opacity: activeHeadingIdx() === i ? 1 : 0.55,
                    }}
                  />
                ))}
              </View>
            </View>
          </If>

          {/* 真正悬浮在纸张底部的圆角胶囊格式工具栏 */}
          <If when={canEdit()}>
            <NoteFloatingToolbarHost />
          </If>
        </View>

        <If when={noteDrawerOpen() && !item().isDeleted && !focusMode()}>
          <NoteKnowledgeDrawer
            item={item()}
            palette={pal()}
            tab={drawerTab()}
            onTabChange={(t) => drawerTab.set(t)}
            onOpenHistory={() => openItemHistory(item())}
          />
        </If>
      </View>

      <View
        testID="note-status-footer"
        style={{
          flexShrink: 0,
          height: 32,
          paddingHorizontal: 14,
          borderTopWidth: 1,
          borderTopColor: pal().line2,
          backgroundColor: pal().bg,
          flexDirection: "row",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <Row gap={4}>
          <If when={!item().isDeleted}>
            {(["edit", "md", "preview"] as const).map((m) => (
              <View
                role="button"
                testID={`note-mode-${m}`}
                accessibilityState={{ selected: noteMode() === m }}
                onPress={() => setNoteMode(m)}
                style={{
                  paddingHorizontal: 7,
                  paddingVertical: 3,
                  borderRadius: 5,
                  backgroundColor: noteMode() === m ? pal().accentSoft : "transparent",
                  cursor: "pointer",
                }}
              >
                <T size={11.5} weight={noteMode() === m ? "600" : "400"} color={noteMode() === m ? pal().accent : pal().muted}>
                  {modeLabel(m)}
                </T>
              </View>
            ))}
            <T size={11} color={pal().line}>|</T>
            <View
              role="button"
              testID="note-focus-toggle"
              accessibilityLabel="专注模式"
              accessibilityState={{ selected: focusMode() }}
              onPress={toggleFocus}
              style={{
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 5,
                backgroundColor: focusMode() ? pal().accentSoft : "transparent",
                cursor: "pointer",
              }}
              hoverStyle={{ backgroundColor: pal().accentSoft }}
            >
              <T size={11.5} weight={focusMode() ? "600" : "400"} color={focusMode() ? pal().accent : pal().muted}>
                {focusMode() ? "专注 · 开" : "专注"}
              </T>
            </View>
            <View
              role="button"
              testID="note-theme-picker"
              accessibilityLabel="切换纸张写作主题"
              onPress={openThemeMenu}
              style={{
                flexDirection: "row",
                alignItems: "center",
                gap: 5,
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 5,
                cursor: "pointer",
              }}
              hoverStyle={{ backgroundColor: pal().accentSoft }}
            >
              <View style={{ width: 8, height: 8, borderRadius: 4, backgroundColor: NOTE_THEME_DOT[noteTheme()] }} />
              <T size={11.5} color={pal().muted}>{NOTE_THEME_LABEL[noteTheme()]}</T>
            </View>
            <View
              role="button"
              testID="note-width-toggle"
              accessibilityLabel="切换纸张行宽"
              onPress={() => setNoteWidth(noteWidth() === "wide" ? "std" : "wide")}
              style={{
                paddingHorizontal: 7,
                paddingVertical: 3,
                borderRadius: 5,
                cursor: "pointer",
              }}
              hoverStyle={{ backgroundColor: pal().accentSoft }}
            >
              <T size={11.5} color={pal().muted}>{noteWidth() === "wide" ? "宽幅" : "标准"}</T>
            </View>
            <T size={11} color={pal().line}>|</T>
          </If>
          <Row gap={5} style={{ paddingHorizontal: 4 }}>
            <View style={{ width: 7, height: 7, borderRadius: 4, backgroundColor: pal().tipInk }} />
            <T size={11} color={pal().muted}>{canEdit() ? "已加密" : noteMode() === "md" ? "Markdown 源码" : "只读阅读"}</T>
          </Row>
        </Row>

        <Row gap={8}>
          <T size={11} color={pal().faint}>{`${stats().words} 字`}</T>
          <If when={stats().todoTotal > 0}>
            <T size={11} color={pal().faint}>{`☑ ${stats().todoDone}/${stats().todoTotal}`}</T>
          </If>
          <If when={!item().isDeleted}>
            <View
              role="button"
              onPress={() => openItemHistory(item())}
              style={{ paddingHorizontal: 6, paddingVertical: 2, borderRadius: 5, cursor: "pointer" }}
              hoverStyle={{ backgroundColor: pal().accentSoft }}
            >
              <T size={11} color={pal().muted}>版本历史</T>
            </View>
            <View
              role="button"
              onPress={() => toggleDrawer("links")}
              style={{
                paddingHorizontal: 6,
                paddingVertical: 2,
                borderRadius: 5,
                backgroundColor: noteDrawerOpen() ? pal().accentSoft : "transparent",
                cursor: "pointer",
              }}
              hoverStyle={{ backgroundColor: pal().accentSoft }}
            >
              <T size={11} color={noteDrawerOpen() ? pal().accent : pal().muted}>大纲 · 双链</T>
            </View>
          </If>
        </Row>
      </View>
    </View>
  );
}

function ItemView(props: { item: Item }) {
  if (props.item.type === "secureNote") return <NoteDetail item={props.item} />;
  const body =
    props.item.type === "password" ? <AccountDetail item={props.item} editing={editing() && !props.item.isDeleted} />
    : props.item.type === "totp" ? <CodeDetail item={props.item} editing={editing() && !props.item.isDeleted} />
    : props.item.type === "device" ? <DeviceDetail item={props.item} editable={editing() && !props.item.isDeleted} />
    : <WalletDetail item={props.item} />;
  return (
    <>
      <Toolbar item={props.item} extra={<If when={!props.item.isDeleted}><EditButton /></If>} />
      <Scroll style={{ flex: 1 }} contentStyle={{ paddingHorizontal: 40, paddingTop: 26, paddingBottom: 40 }}>
        <View style={{ maxWidth: props.item.type === "device" ? 1080 : 860 }}>
          <SaveFailure />
          <If when={props.item.isDeleted}>
            <Banner tone="info" title="已移到回收站" actions={<Btn label="恢复" onPress={() => void restore(props.item)} />}>恢复后回到原来的位置并保留全部字段。</Banner>
          </If>
          {body}
        </View>
      </Scroll>
    </>
  );
}

export function Detail() {
  return (
    <View testID="detail" style={{ flex: 1, minWidth: 0, backgroundColor: c().surface }}>
      <If when={selected()} else={
        <>
          <View desktop={{ windowDrag: true }} style={{ height: layout.toolbar, borderBottomWidth: 1, borderBottomColor: c().line }} />
          <View style={{ flex: 1, justifyContent: "center" }}><Empty icon="paper" title="选择一个项目" text={shortcutLabel("从左侧列表选择，或按 ⌘N 新建。")} /></View>
        </>
      }>
        <Each of={selected() ? [selected()!] : []} key={(i) => `${i.id}:${i.type}`}>
          {(item) => <ItemView item={item()} />}
        </Each>
      </If>
    </View>
  );
}
