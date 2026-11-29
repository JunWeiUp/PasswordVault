import { expect, open, test } from "nsh/test";
import { hostOf, isWildcardSite, normalizeAccountIDs, normalizeSecret, openableSiteUrl, setupLink, validPeriod, websites, wildcardSuggestionsFor } from "../ui/entries/model";
import { buildMergedAccount, credDiffKind, relatedAccountsFor, resolveMergedSites } from "../ui/entries/merge";
test("entry model preserves fields, repairs account identities and rejects unsafe sites",()=>{
 const source=[{id:"same",username:"one",future:42},{id:"same",username:"two"},{username:"three"}];
 const result=normalizeAccountIDs(source);
 expect(new Set(result.map(r=>r.id)).size).toBe(3);
 expect(result[0].future).toBe(42);
 expect(source[1].id).toBe("same");
 expect(websites("a.example;http://b.example,https://c.example javascript:alert(1)")).toEqual(["https://a.example","http://b.example","https://c.example"]);
 expect(normalizeSecret(" a b\nc ")).toBe("ABC");
 expect(validPeriod(0)).toBe(false);expect(validPeriod(86401)).toBe(false);
 expect(setupLink({title:"A&B",username:"a+b",secret:"abc",period:60})).toContain("issuer=A%26B&period=60&algorithm=SHA1&digits=6");
});
test("account editing, import and next-code preview work against a synthetic vault",async()=>{
 const app=await open("../ui/entries/TestHarness.tsx",{width:1200,height:2600,platform:"macos"});
 await app.press("text:准备测试库");await app.waitFor("text:登录信息");
 await app.press("text:添加另一个账号");await app.waitFor("text:附加数量 1");
 await app.type("label:用途","测试用途");await app.type("label:附加用户名","qa-extra");await app.type("label:附加密码","synthetic-only");
 await app.press("text:保存并重读");
 await app.waitUntil(()=>app.texts().includes("附加已保存"));
 await app.press("text:移除附加账号");await app.waitFor("text:移除此附加账号？");await app.press("text:取消");expect(app.texts()).toContain("附加数量 1");
 await app.press("text:移除附加账号");await app.press("text:确认移除");await app.waitFor("text:附加数量 0");
 await app.type("label:设置链接","otpauth://totp/Example:qa?secret=JBSWY3DPEHPK3PXP&issuer=Example&period=60");await app.press("text:导入链接");await app.wait(500);
 await app.press("text:复制设置链接");expect(app.clipboard()??"").toContain("otpauth://totp/Example%3Aqa?");
 await app.press("text:蓝色");await app.press("text:保存并重读");await app.waitUntil(()=>app.texts().includes("蓝色"));
 await app.press("text:验证码视图");
 await app.waitUntil(()=>app.texts().some(t=>/^下一个 \d{3} \d{3}$/.test(t)));
 await app.press("text:显示设置二维码…");await app.waitFor("text:显示设置二维码？");await app.press("text:取消");
 const before=app.texts().find(t=>t.startsWith("验证码数量 "))!;
 await app.press("text:新增验证码");await app.press("text:粘贴链接");
 await app.type("label:otpauth 设置链接","otpauth://totp/Invalid:qa?secret=INVALID&algorithm=SHA256");
 await app.press("text:验证并保存");await app.waitFor("text:无法导入");expect(app.texts()).toContain(before);
 await app.press("text:取消");
});

test("accounts show a linked code only after confirming a suggestion, and list several websites",async()=>{
 const app=await open("../ui/entries/TestHarness.tsx",{width:1200,height:2000,platform:"macos"});
 await app.press("text:准备测试库");await app.waitFor("text:登录信息");
 await app.press("text:准备关联场景");
 await app.waitFor("text:找到可能匹配的验证码「Example · qa」");
 expect(app.texts().some(t=>t.startsWith("复制验证码"))).toBe(false);
 // Several sites: one row per host, hero summarizes.
 expect(app.texts()).toContain("login.example.test");
 expect(app.texts()).toContain("accounts.example.test");
 expect(app.texts().some(t=>t.includes("login.example.test 等 2 个网站"))).toBe(true);
 await app.press("text:关联");
 await app.waitFor("text:来自验证码「Example」");
 expect(app.texts().some(t=>/^复制验证码 \d{3} \d{3}$/.test(t))).toBe(true);
 const copyCode=app.texts().find(t=>t.startsWith("复制验证码 "))!;
 await app.press(`text:${copyCode}`);
 await app.waitUntil(()=>/^\d{6}$/.test(app.clipboard()??""));
 expect(/^\d{6}$/.test(app.clipboard()??"")).toBe(true);
 // Unlinking keeps the code entry and brings the suggestion back; ignoring hides it.
 await app.press("text:切换编辑");await app.press("text:取消关联");
 await app.waitFor("text:找到可能匹配的验证码「Example · qa」");
 await app.press("text:忽略");await app.wait(300);
 expect(app.texts().some(t=>t.startsWith("找到可能匹配的验证码"))).toBe(false);
 await app.waitFor("text:关联已有验证码…");
});

test("wildcard subdomain helpers and account merge planner",()=>{
 expect(isWildcardSite("*.signin.aws.amazon.com")).toBe(true);
 expect(isWildcardSite("*.com")).toBe(false);
 expect(websites("*.signin.aws.amazon.com app.example.com")).toEqual(["*.signin.aws.amazon.com","https://app.example.com"]);
 expect(hostOf("*.signin.aws.amazon.com")).toBe("*.signin.aws.amazon.com");
 expect(openableSiteUrl("*.signin.aws.amazon.com")).toBe("https://signin.aws.amazon.com");
 expect(wildcardSuggestionsFor(["ap-southeast-2.signin.aws.amazon.com","us-east-1.signin.aws.amazon.com"])).toEqual(["*.signin.aws.amazon.com","*.aws.amazon.com"]);

 const p: any = { id:"p1", type:"password", title:"ap-southeast-2.signin.aws.amazon.com", username:"ops", password:"Pw1", url:"ap-southeast-2.signin.aws.amazon.com", tags:["AWS"], accounts:[], passwordHistory:[] };
 const dup: any = { id:"p2", type:"password", title:"ap-southeast-2.signin.aws.amazon.com", username:"ops", password:"Pw1", url:"ap-southeast-2.signin.aws.amazon.com", tags:["Cloud"], accounts:[], passwordHistory:[] };
 const diff: any = { id:"p3", type:"password", title:"us-east-1.signin.aws.amazon.com", username:"ops", password:"Pw2", url:"us-east-1.signin.aws.amazon.com", tags:["US"], note:"US East", accounts:[], passwordHistory:[] };

 const rel = relatedAccountsFor(p, [p, dup, diff]);
 expect(rel.map(r=>r.item.id)).toEqual(["p2","p3"]);
 expect(credDiffKind(p, dup)).toBe("same");
 expect(credDiffKind(p, diff)).toBe("diff_pw");

 const wildRes = resolveMergedSites([p, dup, diff], "wildcard", "*.signin.aws.amazon.com", []);
 expect(wildRes.sites.map(s=>s.url)).toEqual(["*.signin.aws.amazon.com"]);

 const { merged, dedupSame, addedExtra } = buildMergedAccount(p, [dup, diff], {
   title: "AWS 控制台",
   resolvedUrls: wildRes.sites.map(s=>s.url),
   labels: { p3: "us-east-1" },
   modes: { p3: "extra" },
 });
 expect(dedupSame).toBe(1);
 expect(addedExtra).toBe(1);
 expect(merged.title).toBe("AWS 控制台");
 expect(merged.url).toBe("*.signin.aws.amazon.com");
 expect(merged.accounts).toHaveLength(1);
 expect(merged.accounts[0].label).toBe("us-east-1");
 expect(merged.accounts[0].password).toBe("Pw2");
 expect(merged.tags).toEqual(["AWS","Cloud","US"]);
 expect(merged.note).toContain("US East");

 const histMerge = buildMergedAccount(p, [diff], {
   title: "AWS 控制台",
   resolvedUrls: ["*.signin.aws.amazon.com"],
   labels: {},
   modes: { p3: "history" },
 });
 expect(histMerge.addedExtra).toBe(0);
 expect(histMerge.merged.accounts).toHaveLength(0);
 expect(histMerge.merged.passwordHistory[0].password).toBe("Pw2");
});

test("merge accounts dialog renders all sections and merges wildcard + extra account",async()=>{
 const app=await open("../ui/entries/TestHarness.tsx",{width:1100,height:820,platform:"macos"});
 await app.press("text:准备测试库");await app.waitFor("text:登录信息");
 await app.press("text:准备合并场景");
 await app.waitFor("text:发现 2 个关联网站账号（aws.amazon.com）");
 await app.press("id:merge-suggest-btn");
 await app.waitFor("text:参与合并的账号（3）");
 await app.waitFor("text:账号与密码合并规则预览");
 await app.waitFor("text:合并后的网站列表（1）");
 await app.waitFor("text:*.signin.aws.amazon.com");
 try{await app.screenshot("/tmp/pv-merge-dialog.png");}catch{}
 await app.press("id:merge-confirm");
 await app.waitFor("text:通配子域名");
 await app.waitFor("text:us-east-1");
});
