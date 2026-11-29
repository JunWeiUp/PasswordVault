import { Scroll, signal, View } from "nsh";
import {
  Btn,
  IconBtn,
  openSheet,
  Pill,
  Row,
  SegmentedChoice,
  SheetFooter,
  Spacer,
  T,
  TextBox,
} from "../kit";
import { Icon } from "../icons";
import { items, saveNow, select, toast, type Item } from "../store";
import { c, MONO } from "../theme";
import { hostOf, siteEntries, wildcardSuggestionsFor } from "./model";
import {
  buildMergedAccount,
  credDiffKind,
  mergeExactSitesOf,
  mergeTitleSuggestions,
  relatedAccountsFor,
  resolveMergedSites,
  subdomainLabelOf,
  type DiffPwMode,
  type MergeSiteMode,
} from "./merge";

const TILE_PALETTE = ["#3b6fe6", "#2f8f63", "#d97706", "#8b5cf6", "#db2777", "#0891b2"];
function miniTileColor(title: string) {
  let h = 0;
  for (let i = 0; i < title.length; i++) h = (h * 31 + title.charCodeAt(i)) >>> 0;
  return TILE_PALETTE[h % TILE_PALETTE.length];
}
function MiniTile(props: { title: string }) {
  const ch = () => (props.title || "?").trim().slice(0, 1).toUpperCase() || "?";
  return (
    <View
      style={{
        width: 28,
        height: 28,
        borderRadius: 7,
        backgroundColor: miniTileColor(props.title || "?"),
        alignItems: "center",
        justifyContent: "center",
        flexShrink: 0,
      }}
    >
      <T size={12.5} weight="700" color="#ffffff">
        {ch()}
      </T>
    </View>
  );
}

function ChipBtn(props: { label: string; active?: boolean; onPress: () => void; testID?: string }) {
  return (
    <View
      role="button"
      testID={props.testID}
      onPress={props.onPress}
      style={{
        paddingHorizontal: 9,
        paddingVertical: 3,
        borderRadius: 999,
        borderWidth: 1,
        borderColor: props.active ? c().blueLine : c().line,
        backgroundColor: props.active ? c().blueSoft : c().soft2,
        maxWidth: 240,
        cursor: "pointer",
      }}
    >
      <T size={11} weight={props.active ? "600" : "400"} color={props.active ? c().blue : c().ink2} lines={1}>
        {props.label}
      </T>
    </View>
  );
}

function MergeAccountsBody(props: {
  primaryId: string;
  preselectedIds?: string[];
  close: () => void;
  onDone?: () => void;
}) {
  const allActive = () => items().filter((i) => i.type === "password" && !i.isDeleted);
  const initialPrimary = allActive().find((i) => i.id === props.primaryId);

  const initialRel = initialPrimary ? relatedAccountsFor(initialPrimary, allActive()) : [];
  const initialSrcIds = (
    props.preselectedIds && props.preselectedIds.length
      ? props.preselectedIds
      : initialRel.slice(0, 2).map((r) => r.item.id)
  ).filter((id) => id !== props.primaryId && allActive().some((i) => i.id === id));

  const initLabels: Record<string, string> = {};
  const initModes: Record<string, DiffPwMode> = {};
  if (initialPrimary) {
    for (const id of initialSrcIds) {
      const s = allActive().find((i) => i.id === id);
      if (s) {
        initLabels[id] = subdomainLabelOf(s, initialPrimary);
        initModes[id] = "extra";
      }
    }
  }

  const initAll = initialPrimary
    ? [initialPrimary, ...(initialSrcIds.map((id) => allActive().find((i) => i.id === id)).filter(Boolean) as Item[])]
    : [];
  const { list: initSites } = mergeExactSitesOf(initAll);
  const initWilds = wildcardSuggestionsFor(initSites.map((s) => s.host));

  const pid = signal(props.primaryId);
  const sourceIds = signal<string[]>([...new Set(initialSrcIds)]);
  const title = signal(String(initialPrimary?.title ?? ""));
  const labels = signal<Record<string, string>>(initLabels);
  const modes = signal<Record<string, DiffPwMode>>(initModes);
  const pickerOpen = signal(initialSrcIds.length === 0);
  const search = signal("");
  const siteMode = signal<MergeSiteMode>(initSites.length > 1 && initWilds.length ? "wildcard" : "exact");
  const pickedWild = signal(initWilds[0] ?? "");
  const customSites = signal<string[]>(initSites.map((s) => s.url));
  const siteInput = signal("");
  const saving = signal(false);

  const primary = () => allActive().find((i) => i.id === pid());
  const sources = () =>
    sourceIds()
      .map((id) => allActive().find((i) => i.id === id))
      .filter((x): x is Item => !!x);
  const participating = () => {
    const p = primary();
    return p ? [p, ...sources()] : [];
  };
  const resolved = () => resolveMergedSites(participating(), siteMode(), pickedWild(), customSites());
  const titleSugs = () => {
    const p = primary();
    return p ? mergeTitleSuggestions(p, sources()) : [];
  };
  const relIds = () => {
    const p = primary();
    return new Set(p ? relatedAccountsFor(p, allActive()).map((r) => r.item.id) : []);
  };
  const candidates = () => {
    const p = primary();
    if (!p) return [];
    const rel = relIds();
    const q = search().trim().toLowerCase();
    return allActive()
      .filter((x) => x.id !== p.id && !sourceIds().includes(x.id))
      .filter((x) => !q || `${x.title ?? ""} ${x.username ?? ""} ${x.url ?? ""}`.toLowerCase().includes(q))
      .sort((a, b) => (rel.has(b.id) ? 1 : 0) - (rel.has(a.id) ? 1 : 0))
      .slice(0, 6);
  };

  const setPrimary = (newPid: string) => {
    const curP = primary();
    const nextP = allActive().find((i) => i.id === newPid);
    if (!curP || !nextP || curP.id === nextP.id) return;
    const allIds = [curP.id, ...sourceIds()];
    const nextSrcIds = allIds.filter((id) => id !== newPid);
    pid.set(newPid);
    sourceIds.set(nextSrcIds);
    if (title() === (curP.title ?? "")) title.set(String(nextP.title ?? ""));
    const nextLabels = { ...labels() };
    const nextModes = { ...modes() };
    for (const id of nextSrcIds) {
      const s = allActive().find((i) => i.id === id);
      if (s) nextLabels[id] = subdomainLabelOf(s, nextP);
      if (!nextModes[id]) nextModes[id] = "extra";
    }
    labels.set(nextLabels);
    modes.set(nextModes);
  };

  const toggleSource = (id: string) => {
    const p = primary();
    if (!p || id === p.id) return;
    const cur = sourceIds();
    if (cur.includes(id)) {
      sourceIds.set(cur.filter((x) => x !== id));
    } else {
      sourceIds.set([...cur, id]);
      const s = allActive().find((i) => i.id === id);
      if (s) {
        labels.set({ ...labels(), [id]: labels()[id] ?? subdomainLabelOf(s, p) });
        modes.set({ ...modes(), [id]: modes()[id] ?? "extra" });
      }
    }
  };

  const switchSiteMode = (nextMode: MergeSiteMode, wildVal?: string) => {
    if (nextMode === "custom" && siteMode() !== "custom") {
      customSites.set(resolved().sites.map((s) => s.url));
    }
    siteMode.set(nextMode);
    if (wildVal) pickedWild.set(wildVal);
  };

  const addCustomSite = (raw: string) => {
    const v = raw.trim().replace(/^https?:\/\//i, "").replace(/\/$/, "");
    if (!v) return;
    const base = siteMode() === "custom" ? [...customSites()] : resolved().sites.map((s) => s.url);
    if (!base.includes(v)) base.push(v);
    customSites.set(base);
    siteMode.set("custom");
    siteInput.set("");
  };

  const removeCustomSite = (idx: number) => {
    const base = siteMode() === "custom" ? [...customSites()] : resolved().sites.map((s) => s.url);
    base.splice(idx, 1);
    customSites.set(base);
    siteMode.set("custom");
  };

  const metaSummary = () => {
    const all = participating();
    const out: string[] = [];
    const allTags = [...new Set(all.flatMap((x) => x.tags ?? []))];
    if (allTags.length) out.push(`标签并集（${allTags.length} 个）`);
    const notesCnt = all.filter((x) => String(x.note ?? "").trim()).length;
    if (notesCnt > 1) out.push(`备注自动拼接（${notesCnt} 段）`);
    const otpCnt = all.filter((x) => !!x.secret).length;
    if (otpCnt > 0) out.push(otpCnt > 1 ? "相同验证码自动去重" : "保留内置验证码");
    if (all.some((x) => (x.passkeys?.length ?? 0) > 0)) out.push("保留通行密钥");
    const histCnt = all.reduce((n, x) => n + (x.passwordHistory?.length ?? 0), 0);
    if (histCnt > 0) out.push(`合并 ${histCnt} 条密码历史`);
    return out;
  };

  const credSummaryText = () => {
    const p = primary();
    const srcs = sources();
    if (!p || !srcs.length) return "等待选择";
    const sameCount = srcs.filter((s) => credDiffKind(p, s) === "same").length;
    const diffCount = srcs.length - sameCount;
    return [sameCount ? `${sameCount} 组一致去重` : "", diffCount ? `${diffCount} 组不同转附加账号` : ""]
      .filter(Boolean)
      .join(" · ");
  };

  const submit = async () => {
    const p = primary();
    const srcs = sources();
    if (!p || !srcs.length || saving()) return;
    saving.set(true);
    const primarySnap: Item = JSON.parse(JSON.stringify(p));
    const sourceSnaps: Item[] = srcs.map((s) => JSON.parse(JSON.stringify(s)));
    const at = new Date().toISOString();
    const { merged, dedupSame, addedExtra } = buildMergedAccount(p, srcs, {
      title: title(),
      resolvedUrls: resolved().sites.map((s) => s.url),
      labels: labels(),
      modes: modes(),
      nowIso: at,
    });

    const okPrimary = await saveNow(merged);
    if (!okPrimary) {
      saving.set(false);
      return;
    }
    for (const s of srcs) {
      await saveNow({ ...s, isDeleted: true, isPinned: false, deletedAt: at, updatedAt: at });
    }
    saving.set(false);
    props.close();
    select(merged.id);
    props.onDone?.();

    const parts: string[] = [];
    if (dedupSame) parts.push(`${dedupSame} 个相同账号去重`);
    if (addedExtra) parts.push(`新增 ${addedExtra} 个附加账号`);
    toast(`已合并 ${srcs.length + 1} 个账号为「${merged.title || "未命名账号"}」${parts.length ? `（${parts.join("，")}）` : ""}`, {
      label: "撤销合并",
      durationMs: 6000,
      onAction: () => {
        void (async () => {
          await saveNow({ ...primarySnap, updatedAt: new Date().toISOString() });
          for (const snap of sourceSnaps) {
            await saveNow({ ...snap, isDeleted: false, deletedAt: "", updatedAt: new Date().toISOString() });
          }
          select(primarySnap.id);
          toast("已撤销合并，原条目均已恢复");
        })();
      },
    });
  };

  return (
    <View testID="merge-accounts-sheet" style={{ gap: 12 }}>
      {/* Header */}
      <View style={{ gap: 5 }}>
        <Row gap={8}>
          <Icon name="merge" size={18} tint={c().blue} />
          <T size={16} weight="600">合并关联账号</T>
          <If when={sources().length > 0}>
            <Pill tone="blue">{participating().length} → 1</Pill>
          </If>
        </Row>
        <T size={12.5} color={c().muted} style={{ lineHeight: 19 }}>
          把同一网站或不同子域名的多条记录整理成 1 个条目：账号密码一致自动去重合并；账号密码不同自动新增为附加账号；网站支持合体通配（*.）或逐条保留。
        </T>
      </View>

      {/* Scrollable body (no flex:1 so Yoga never collapses it inside auto-height Dialog) */}
      <Scroll style={{ maxHeight: 580 }}>
        <View style={{ gap: 15, paddingRight: 6 }}>
          {/* 1. Participating accounts */}
          <View style={{ gap: 7 }}>
            <Row gap={8}>
              <T size={12} weight="600" color={c().muted}>参与合并的账号（{participating().length}）</T>
              <Spacer />
              <Btn
                testID="merge-toggle-picker"
                kind="ghost"
                icon={pickerOpen() ? undefined : "plus"}
                label={pickerOpen() ? "收起候选" : "添加其他账号"}
                onPress={() => pickerOpen.set(!pickerOpen())}
              />
            </Row>
            <Each of={participating()} key={(x) => x.id}>
              {(x) => {
                const isP = () => x().id === primary()?.id;
                const kind = () => (isP() || !primary() ? "primary" : credDiffKind(primary()!, x()));
                return (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 10,
                      paddingHorizontal: 10,
                      paddingVertical: 8,
                      borderRadius: 9,
                      borderWidth: 1,
                      borderColor: isP() ? c().blueLine : c().line,
                      backgroundColor: c().soft2,
                    }}
                  >
                    <MiniTile title={x().title || "未命名"} />
                    <View style={{ flex: 1, minWidth: 0, gap: 2 }}>
                      <Row gap={6} wrap>
                        <T size={12.5} weight="600" lines={1} style={{ flexShrink: 1 }}>
                          {x().title || "未命名账号"}
                        </T>
                        <Pill tone={isP() ? "blue" : kind() === "same" ? "green" : kind() === "diff_pw" ? "orange" : "blue"}>
                          {isP() ? "主条目" : kind() === "same" ? "账号密码一致" : kind() === "diff_pw" ? "同用户名 · 密码不同" : "用户名不同"}
                        </Pill>
                      </Row>
                      <T size={11} color={c().muted} lines={1}>
                        {x().username || "无用户名"}
                        {siteEntries(x().url ?? "").length ? ` · ${hostOf(siteEntries(x().url ?? "")[0])}` : ""}
                        {x().secret ? " · 含验证码" : ""}
                      </T>
                    </View>
                    <If
                      when={isP()}
                      else={
                        <Row gap={4}>
                          <Btn kind="ghost" label="设为主条目" onPress={() => setPrimary(x().id)} />
                          <IconBtn icon="x" label="移出合并" onPress={() => toggleSource(x().id)} />
                        </Row>
                      }
                    >
                      <T size={11} color={c().muted}>保留为主卡片</T>
                    </If>
                  </View>
                );
              }}
            </Each>

            <If when={pickerOpen()}>
              <View style={{ padding: 10, borderRadius: 9, borderWidth: 1, borderColor: c().line, backgroundColor: c().soft2, gap: 8 }}>
                <TextBox
                  testID="merge-candidate-search"
                  value={search()}
                  onChange={(v) => search.set(v)}
                  placeholder="搜索要合并进来的账号、用户名或域名…"
                />
                <If
                  when={candidates().length > 0}
                  else={<T size={11.5} color={c().muted}>没有更多可合并的账号</T>}
                >
                  <Each of={candidates()} key={(cand) => cand.id}>
                    {(cand) => {
                      const k = () => (primary() ? credDiffKind(primary()!, cand()) : "diff_user");
                      return (
                        <View
                          role="button"
                          onPress={() => toggleSource(cand().id)}
                          style={{
                            flexDirection: "row",
                            alignItems: "center",
                            gap: 9,
                            paddingHorizontal: 8,
                            paddingVertical: 6,
                            borderRadius: 7,
                            backgroundColor: c().surface,
                            borderWidth: 1,
                            borderColor: c().line2,
                            cursor: "pointer",
                          }}
                        >
                          <MiniTile title={cand().title || "未命名"} />
                          <View style={{ flex: 1, minWidth: 0 }}>
                            <T size={12} weight="600" lines={1}>{cand().title || "未命名账号"}</T>
                            <T size={11} color={c().muted} lines={1}>
                              {cand().username || "无用户名"}
                              {siteEntries(cand().url ?? "").length ? ` · ${hostOf(siteEntries(cand().url ?? "")[0])}` : ""}
                            </T>
                          </View>
                          <If when={relIds().has(cand().id)}>
                            <Pill tone={k() === "same" ? "green" : "orange"}>
                              {k() === "same" ? "账号密码一致" : "同主域名"}
                            </Pill>
                          </If>
                          <Pill tone="blue">+ 加入</Pill>
                        </View>
                      );
                    }}
                  </Each>
                </If>
              </View>
            </If>
          </View>

          {/* 2. Merged title */}
          <View style={{ gap: 7 }}>
            <Row gap={8} wrap>
              <T size={12} weight="600" color={c().muted}>合并后的标题</T>
              <Spacer />
              <Row gap={5} wrap>
                <Each of={titleSugs()} key={(t) => t}>
                  {(t) => <ChipBtn label={t()} active={title() === t()} onPress={() => title.set(t())} />}
                </Each>
              </Row>
            </Row>
            <TextBox testID="merge-title-input" value={title()} onChange={(v) => title.set(v)} placeholder="输入合并后的账号标题" />
          </View>

          {/* 3. Credential merge preview */}
          <View style={{ gap: 7 }}>
            <Row gap={8} wrap>
              <T size={12} weight="600" color={c().muted}>账号与密码合并规则预览</T>
              <Spacer />
              <T size={11} color={c().muted}>{credSummaryText()}</T>
            </Row>
            <If when={sources().length > 0 && !!primary()} else={<T size={12} color={c().muted}>请至少选择 1 个要合并的账号。</T>}>
              <View style={{ padding: 10, borderRadius: 9, borderWidth: 1, borderColor: c().blueLine, backgroundColor: c().soft2, gap: 4 }}>
                <Row gap={8} wrap>
                  <Pill tone="blue">主登录信息</Pill>
                  <T size={12.5} weight="600">{primary()?.username || "未填写用户名"}</T>
                  <T size={12} color={c().muted} style={{ fontFamily: MONO }}>••••••••</T>
                  <If when={!!primary()?.secret}>
                    <Pill tone="gray">含验证码</Pill>
                  </If>
                </Row>
                <T size={11} color={c().muted}>来自主条目「{primary()?.title || "未命名账号"}」</T>
              </View>
              <Each of={sources()} key={(s) => s.id}>
                {(s) => {
                  const kind = () => (primary() ? credDiffKind(primary()!, s()) : "diff_user");
                  const mode = () => modes()[s().id] ?? "extra";
                  return (
                    <If
                      when={kind() === "same"}
                      else={
                        <View
                          style={{
                            padding: 10,
                            borderRadius: 9,
                            borderWidth: 1,
                            borderColor: c().orange,
                            backgroundColor: c().soft2,
                            gap: 8,
                          }}
                        >
                          <Row gap={8} wrap>
                            <Pill tone={kind() === "diff_pw" ? "orange" : "blue"}>
                              {kind() === "diff_pw" ? "同用户名 · 密码不同" : "用户名不同"}
                            </Pill>
                            <T size={12.5} weight="600">{s().username || "未填写"}</T>
                            <T size={12} color={c().muted} style={{ fontFamily: MONO }}>••••••••</T>
                            <Spacer />
                            <If when={kind() === "diff_pw"}>
                              <SegmentedChoice<DiffPwMode>
                                compact
                                value={mode()}
                                options={[
                                  ["extra", "新增为附加账号"],
                                  ["history", "旧密码进历史"],
                                ]}
                                onChange={(v) => modes.set({ ...modes(), [s().id]: v })}
                              />
                            </If>
                          </Row>
                          <If
                            when={kind() === "diff_user" || mode() === "extra"}
                            else={
                              <T size={11} color={c().muted}>
                                仅保留主条目密码；「{s().title || "未命名"}」的密码将移入密码历史，随时可查。
                              </T>
                            }
                          >
                            <Row gap={8} style={{ paddingTop: 6, borderTopWidth: 1, borderTopColor: c().line2 }}>
                              <T size={11.5} color={c().muted}>附加账号用途</T>
                              <View style={{ flex: 1 }}>
                                <TextBox
                                  testID={`merge-extra-label-${s().id}`}
                                  value={labels()[s().id] ?? (primary() ? subdomainLabelOf(s(), primary()!) : "备用账号")}
                                  onChange={(v) => labels.set({ ...labels(), [s().id]: v })}
                                  placeholder="例如：美东环境 / 测试账号"
                                />
                              </View>
                            </Row>
                          </If>
                        </View>
                      }
                    >
                      <View
                        style={{
                          padding: 10,
                          borderRadius: 9,
                          borderWidth: 1,
                          borderColor: c().green,
                          backgroundColor: c().soft2,
                          gap: 4,
                        }}
                      >
                        <Row gap={8} wrap>
                          <Pill tone="green">合并为同一组</Pill>
                          <T size={12.5} weight="600">{s().username || "未填写用户名"}</T>
                          <T size={11.5} color={c().muted}>与主账号密码完全一致</T>
                        </Row>
                        <T size={11} color={c().muted}>
                          自动去重，不会产生重复的附加账号；「{s().title || "未命名"}」的网站与备注会合并保留。
                        </T>
                      </View>
                    </If>
                  );
                }}
              </Each>
            </If>
          </View>

          {/* 4. Merged websites (wildcard / exact / custom) */}
          <View style={{ gap: 8 }}>
            <Row gap={8} wrap>
              <T size={12} weight="600" color={c().muted}>合并后的网站列表（{resolved().sites.length}）</T>
              <Spacer />
              <If when={resolved().wilds.length > 0}>
                <SegmentedChoice<MergeSiteMode>
                  compact
                  value={siteMode()}
                  options={[
                    ["wildcard", "合体通配（*.）"],
                    ["exact", `逐条保留（${resolved().exactList.length}）`],
                    ["custom", "自由组合"],
                  ]}
                  onChange={(v) => switchSiteMode(v)}
                />
              </If>
            </Row>
            <Row gap={6} wrap>
              <Each of={resolved().sites} key={(s) => s.url}>
                {(s, idx) => (
                  <View
                    style={{
                      flexDirection: "row",
                      alignItems: "center",
                      gap: 5,
                      paddingHorizontal: 9,
                      paddingVertical: 4,
                      borderRadius: 7,
                      borderWidth: 1,
                      borderColor: s().wild ? c().blueLine : s().added ? c().green : c().line,
                      backgroundColor: s().wild ? c().blueSoft : s().added ? c().greenSoft : c().soft2,
                    }}
                  >
                    <Icon name="globe" size={12} tint={s().wild ? c().blue : c().muted} />
                    <T size={11.5} weight={s().wild ? "600" : "400"} color={s().wild ? c().blue : c().ink} style={{ fontFamily: MONO }}>
                      {s().host}
                    </T>
                    <If when={s().wild}>
                      <T size={10} weight="600" color={c().blue}>通配子域名</T>
                    </If>
                    <If when={!s().wild && s().added}>
                      <T size={10} weight="600" color={c().green}>+ 新增</T>
                    </If>
                    <IconBtn icon="x" size={11} label={`移除 ${s().host}`} onPress={() => removeCustomSite(idx())} />
                  </View>
                )}
              </Each>
              <If when={resolved().sites.length === 0}>
                <T size={11.5} color={c().muted}>未保留任何网站（可在下方添加）</T>
              </If>
            </Row>

            <If when={siteMode() === "wildcard" && resolved().wilds.length > 0}>
              <Row gap={6} wrap>
                <T size={11} color={c().muted}>用 1 条通配规则覆盖所有区域子域名：</T>
                <Each of={resolved().wilds} key={(w) => w}>
                  {(w) => (
                    <ChipBtn
                      label={w()}
                      active={(pickedWild() || resolved().wilds[0]) === w()}
                      onPress={() => switchSiteMode("wildcard", w())}
                    />
                  )}
                </Each>
              </Row>
            </If>

            <If when={siteMode() === "custom"}>
              <View style={{ gap: 7, paddingTop: 6, borderTopWidth: 1, borderTopColor: c().line2 }}>
                <Row gap={5} wrap>
                  <Each of={resolved().wilds.filter((w) => !resolved().sites.some((s) => s.host === w))} key={(w) => w}>
                    {(w) => <ChipBtn label={`+ ${w()}`} onPress={() => addCustomSite(w())} />}
                  </Each>
                  <Each of={resolved().exactList.filter((x) => !resolved().sites.some((s) => s.host === x.host))} key={(x) => x.host}>
                    {(x) => <ChipBtn label={`+ ${x().host}`} onPress={() => addCustomSite(x().url)} />}
                  </Each>
                </Row>
                <Row gap={6}>
                  <View style={{ flex: 1 }}>
                    <TextBox
                      testID="merge-custom-site-input"
                      value={siteInput()}
                      onChange={(v) => siteInput.set(v)}
                      placeholder="输入域名或 *.domain.com，回车添加"
                      onSubmit={() => addCustomSite(siteInput())}
                    />
                  </View>
                  <Btn label="添加" onPress={() => addCustomSite(siteInput())} />
                </Row>
              </View>
            </If>
          </View>

          {/* 5. Metadata preservation summary */}
          <If when={metaSummary().length > 0}>
            <Row gap={6} wrap>
              <Each of={metaSummary()} key={(m) => m}>
                {(m) => <Pill tone="green">✓ {m()}</Pill>}
              </Each>
            </Row>
          </If>
        </View>
      </Scroll>

      <SheetFooter
        left={
          <T size={11.5} color={c().muted}>
            被合并的 {sources().length} 个原条目将移入回收站，可随时撤销
          </T>
        }
      >
        <Btn label="取消" disabled={saving()} onPress={props.close} />
        <Btn
          testID="merge-confirm"
          kind="primary"
          icon="merge"
          label={saving() ? "正在合并…" : `确认合并（${participating().length} → 1）`}
          disabled={!sources().length || saving()}
          onPress={() => void submit()}
        />
      </SheetFooter>
    </View>
  );
}

export function openMergeAccountsSheet(primaryId: string, preselectedIds?: string[], onDone?: () => void) {
  openSheet({
    width: 860,
    marginTop: 44,
    render: (close) => (
      <MergeAccountsBody
        primaryId={primaryId}
        preselectedIds={preselectedIds}
        close={close}
        onDone={onDone}
      />
    ),
  });
}
