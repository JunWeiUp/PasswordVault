import { onDesktopEvent } from "../events";
import { desktopCapabilities } from "../native";
import { cleanup, effect, signal, View } from "nsh";
export { AiWorkspacePage } from "./Workspace";
import { Dialog } from "nsh/base";
import { Ai } from "passwordvault/native";
import { Banner, Btn, Row, SegmentedChoice, T, Toggle } from "../kit";
import { call, coreApi, noteCategories, phase, refreshItems, settings as vaultSettings, toast, vaultInstance } from "../store";
import { c } from "../theme";
export const status = signal<any>({ settings: {}, pending: [] });
export async function control(r: any) { return JSON.parse(await Ai.control(vaultInstance, JSON.stringify(r))); }
export async function refresh(isActive: () => boolean = () => true) {
  try { const next = await control({ op: "status" }); if (!isActive()) return; status.set(phase() === "unlocked" ? next : { settings: {}, pending: [] }); } catch { if (isActive()) status.set({ settings: {}, pending: [] }); }
}
export async function change(r: any) { try { await control(r); await refresh(); } catch (e) { toast(String(e)); } }
export const cfg = () => status().settings;
export const aiSettings = () => ({ ...vaultSettings(), ...cfg() });
export const aiWritableCategories = (): string[] =>
  Array.isArray(aiSettings().aiAccessNoteWritableCategories)
    ? aiSettings().aiAccessNoteWritableCategories.map((s: any) => String(s).trim().replace(/^\/+|\/+$/g, "")).filter(Boolean)
    : [];
export async function setCategoryAiWritable(cat: string, allow: boolean) {
  const clean = cat.trim().replace(/^\/+|\/+$/g, "");
  if (!clean) return;
  const current = aiWritableCategories();
  const next = allow ? [...new Set([...current, clean])] : current.filter((p) => p !== clean);
  const patch: Record<string, unknown> = { op: "configure", aiAccessNoteWritableCategories: next };
  if (allow && aiSettings().aiAccessNoteAutoWrite !== true) patch.aiAccessNoteAutoWrite = true;
  await change(patch);
  if (allow && !noteCategories().includes(clean)) {
    try {
      await call({ op: "category-add", name: clean });
      const doc = await coreApi.list(true);
      vaultSettings.set(doc.settings ?? {});
    } catch {}
  }
  vaultSettings.update((s) => ({
    ...s,
    aiAccessNoteWritableCategories: next,
    ...(allow ? { aiAccessNoteAutoWrite: true } : {}),
  }));
  toast(allow ? `已允许 AI 自动保存「${clean}」目录` : `已关闭「${clean}」目录的 AI 自动保存`);
}
/** Lease lengths in seconds (0 = until the vault locks); "once" asks again next time. */
export const LEASE_DURATIONS: readonly (readonly [string, string])[] = [
  ["once", "仅本次"], ["300", "5 分钟"], ["900", "15 分钟"], ["3600", "1 小时"], ["14400", "4 小时"], ["28800", "8 小时"], ["0", "直到锁定"],
];
export const LEASE_SCOPES: readonly (readonly ["field" | "entry" | "client", string])[] = [
  ["field", "仅此字段"], ["entry", "此条目全部"], ["client", "所有条目"],
];
export const LEASE_SCOPE_NOTES: Record<string, string> = {
  field: "只对这个条目的这个字段免确认",
  entry: "这个条目的密码、私钥、隐藏字段等都免确认",
  client: "该客户端读取任何已开放条目的敏感字段都免确认（钱包、已隐藏条目除外）",
};
export type LeaseDefault = { seconds: number; scope: "field" | "entry" | "client" };
/** Owner's saved default; falls back to a 15-minute single-field lease. */
export const leaseDefault = (): LeaseDefault => {
  const v = aiSettings().aiAccessLeaseDefault;
  const seconds = typeof v?.seconds === "number" && v.seconds >= 0 && v.seconds <= 86400 ? v.seconds : 900;
  const scope = v?.scope === "entry" || v?.scope === "client" ? v.scope : "field";
  return { seconds, scope };
};
export const leaseDurationLabel = (seconds: number | null | undefined) =>
  seconds == null || seconds === 0 ? "直到锁定" : LEASE_DURATIONS.find(([k]) => k === String(seconds))?.[1] ?? `${Math.round(seconds / 60)} 分钟`;
/** Mount exactly once beside the app's other overlay hosts. */
export function AiApprovalHost() {
  if (!desktopCapabilities.ai) return null;
  effect(() => {
    if (phase() !== "unlocked") { Ai.cancelPending(); status.set({ settings: {}, pending: [] }); return; }
    void Ai.start(vaultInstance).then(() => refresh(), (e) => {
      // Another preview instance already serves the fixed AI socket: stay quiet here;
      // the AI settings page reports the service as not running.
      if (!String(e).includes("SocketInUse")) toast("AI 访问服务未能启动，可在设置 → AI 访问中重试。");
    });
    cleanup(onDesktopEvent("ai", refresh));
  });
  // Entries an AI client adds go straight to the core; reload the list when the count moves.
  let seenChanges: number | undefined;
  let seenNoteChangeKey: string | undefined;
  effect(() => {
    const n = status().changes;
    if (typeof n !== "number") return;
    if (seenChanges !== undefined && n !== seenChanges && phase() === "unlocked") void refreshItems().catch(() => {});
    seenChanges = n;
  });
  effect(() => {
    const noteChange = status().lastNoteChange;
    if (!noteChange || typeof noteChange !== "object") return;
    const key = `${noteChange.id ?? ""}:${noteChange.unixSeconds ?? ""}:${noteChange.summary ?? ""}`;
    if (seenNoteChangeKey !== undefined && key !== seenNoteChangeKey && phase() === "unlocked") {
      void refreshItems().catch(() => {});
      const actor = noteChange.actor || "AI";
      const title = noteChange.title || "笔记";
      toast(`${actor} 已自动更新「${title}」`);
    }
    seenNoteChangeKey = key;
  });
  const p = () => phase() === "unlocked" ? status().pending[0] : undefined;
  const answer = (allow: boolean, lease?: LeaseDefault) => void change({ op: "approve", requestId: p().requestId, allow, ...(lease === undefined ? {} : { leaseSeconds: lease.seconds, leaseScope: lease.scope }) });
  // Each new request starts from the owner's saved default (sent with the request).
  const duration = signal("900");
  const scope = signal<LeaseDefault["scope"]>("field");
  let shownRequest: string | undefined;
  effect(() => {
    const req = p();
    if (!req || req.requestId === shownRequest) return;
    shownRequest = req.requestId;
    const d = req.leaseDefault ?? leaseDefault();
    duration.set(String(d.seconds));
    scope.set(d.scope === "entry" || d.scope === "client" ? d.scope : "field");
  });
  const allow = () => duration() === "once" ? answer(true) : answer(true, { seconds: Number(duration()), scope: scope() });
  const secret = () => p()?.kind === "secret";
  const reveal = () => p()?.delivery === "reveal";
  const title = () => !secret() ? "允许 AI 访问这个条目？" : p()?.grant ? `允许 AI 访问此条目并读取${aiFieldLabel(p()?.field)}？` : `允许 AI 读取${aiFieldLabel(p()?.field)}？`;
  const line = (label: string, value: any, color?: string) => <Row gap={12} style={{ alignItems: "flex-start" }}><T size={12} color={c().muted} style={{ width: 56 }}>{label}</T><T size={12.5} color={color ?? c().ink} style={{ flex: 1, minWidth: 0 }}>{value}</T></Row>;
  return <If when={p()}><Dialog open onOpenChange={({ open: visible }) => { if (!visible && p()) answer(false); }} backdropStyle={{ backgroundColor: c().backdrop }} style={{ alignSelf: "center", marginTop: 130, width: 520, padding: 24, gap: 14, backgroundColor: c().surface, borderRadius: 14 }}>
    <T size={18} weight="600">{title()}</T>
    <View style={{ gap: 8 }}>
      {line("客户端", p()?.client)}{line("条目", p()?.item)}
      <If when={p()?.purpose}>{line("用途", p()?.purpose)}</If>
      <If when={secret()}>{line("交付", reveal() ? "把明文返回给 AI" : `放到剪贴板，${30} 秒后清除 · AI 看不到内容`, reveal() ? c().orange : c().green)}</If>
      <If when={p()?.grant}>{line("授权", "同时把此条目加入该客户端的可访问列表", c().muted)}</If>
    </View>
    <If when={secret()} else={<Banner tone="info" title="只开放普通字段" style={{ marginBottom: 0 }}>加入后 AI 可以读取此条目的标题、用户名等普通字段；密码等敏感字段仍需逐次确认。</Banner>}>
      <If when={reveal()} else={<Banner tone="ok" title="秘密不会进入 AI 对话" style={{ marginBottom: 0 }}>AI 只会收到“已放到剪贴板”。由你或 AI 粘贴到需要的地方。</Banner>}>
        <Banner tone="warn" title="AI 将看到明文" style={{ marginBottom: 0 }}>内容会进入 AI 客户端上下文，之后撤销权限也无法收回。</Banner>
      </If>
    </If>
    <If when={secret()}>
      <View testID="ai-lease-picker" style={{ gap: 8 }}>
        <T size={12} color={c().muted}>之后多久内不再询问</T>
        <SegmentedChoice testID="ai-lease-duration" wrap value={duration()} options={LEASE_DURATIONS} onChange={(v) => duration.set(v)} />
        <If when={duration() !== "once"}>
          <SegmentedChoice testID="ai-lease-scope" value={scope()} options={LEASE_SCOPES} onChange={(v) => scope.set(v)} />
          <T size={11} color={scope() === "client" ? c().orange : c().muted}>{`${LEASE_SCOPE_NOTES[scope()]}；锁定、暂停或撤销客户端后立即失效，可在 AI 工作台随时结束。`}</T>
        </If>
      </View>
    </If>
    <Row gap={8} wrap>
      <Btn label="拒绝" onPress={() => answer(false)} />
      <View style={{ flex: 1 }} />
      <Btn testID="ai-approve-btn" label={!secret() ? "允许访问" : duration() === "once" ? "允许一次" : `允许 · ${leaseDurationLabel(Number(duration()))}内免确认`} kind="primary" onPress={() => secret() ? allow() : answer(true)} />
    </Row>
    <T size={10.5} color={c().faint}>请求 {p()?.requestId} · 60 秒未确认将自动拒绝</T>
  </Dialog></If>;
}
const FIELD_LABELS: Record<string, string> = { password: "密码", token: "令牌", privateKey: "私钥", nodeLink: "节点链接", notes: "备注", phone: "手机", address1: "地址", address2: "地址第二行", postalCode: "邮编", number: "卡号", securityCode: "安全码" };
export const aiFieldLabel = (field?: string) => !field ? "敏感字段" : field.startsWith("custom:") ? "自定义敏感字段" : field.startsWith("service:") ? "服务路径" : field.startsWith("command:") ? "私密命令" : FIELD_LABELS[field] ?? field;
/** Explicit classification, never inferred from extensions. Mount beside file metadata. */
export function AiFileAccess(props: { entryId: string; fileId: string; name: string }) {
  return <Toggle title={`标记为普通资料：${props.name}`} note="允许读取后，内容可能进入 AI 上下文；请确认文件不含密码、令牌、节点链接或私钥。"
    checked={cfg().aiAccessOrdinaryFiles?.[props.entryId]?.[props.fileId] === true}
    onChange={v => void change({ op: "configure", aiAccessOrdinaryFiles: { ...cfg().aiAccessOrdinaryFiles, [props.entryId]: { ...cfg().aiAccessOrdinaryFiles?.[props.entryId], [props.fileId]: v } } })} />;
}
