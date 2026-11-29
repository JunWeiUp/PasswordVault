import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { readFile, readdir } from "node:fs/promises";
const require = createRequire(import.meta.url);
const {
  bootstrapCreate,
  bootstrapUnlock,
  BrowserVault,
  bootstrapRecover,
  bootstrapRestoreRecovery,
} = require("../wasm-test/vault_core.cjs");
const pass = "Synthetic browser test passphrase 2026";
const call = (vault, r) => JSON.parse(vault.command(JSON.stringify(r)));
const open = () => {
  const bundle = JSON.parse(bootstrapCreate(pass));
  return {
    storage: bundle.storage,
    vault: new BrowserVault(
      bundle.storage,
      Uint8Array.from(Buffer.from(bundle.key, "base64")),
    ),
  };
};
test("WASM share snapshots decrypt with WebCrypto and exclude unselected secrets", async () => {
  const { vault } = open();
  call(vault,{op:"save",item:{id:"share-fixture",type:"password",title:"Fixture",username:"fictional",password:"SHARE_CANARY",secret:"OTP_CANARY",passwordHistory:[{ password:"OLD_CANARY" }]}});
  const snapshot=call(vault,{op:"share-seal",id:"share-fixture",fields:["title","username","password"]});
  assert(!JSON.stringify(snapshot).includes("CANARY"));
  const key=await crypto.subtle.importKey("raw",Buffer.from(snapshot.key,"base64url"),"AES-GCM",false,["decrypt"]);
  const clear=await crypto.subtle.decrypt({name:"AES-GCM",iv:Buffer.from(snapshot.nonce,"base64"),additionalData:new TextEncoder().encode(`PasswordVaultShare/v1/${snapshot.id}`)},key,Buffer.from(snapshot.ciphertext,"base64"));
  const item=JSON.parse(new TextDecoder().decode(clear));
  assert.equal(item.fields.password,"SHARE_CANARY");assert.equal(item.fields.secret,undefined);assert.equal(item.fields.passwordHistory,undefined);
  assert.throws(()=>call(vault,{op:"share-seal",id:"share-fixture",fields:["passwordHistory"]}));
  vault.free();
});
test("browser storage remains encrypted, unlock validates, and an edited bundle is rejected", () => {
  const { vault } = open();
  const record = {
    id: "synthetic",
    type: "secureNote",
    title: "PRIVATE-TITLE-CANARY",
    note: "PRIVATE-BODY-CANARY",
  };
  call(vault, { op: "save", item: record });
  const saved = vault.snapshot();
  assert(!saved.includes(record.title));
  assert(!saved.includes(record.note));
  assert(!saved.includes(pass));
  assert.throws(() => bootstrapUnlock(saved, "incorrect"));
  const key = bootstrapUnlock(saved, pass);
  const reopened = new BrowserVault(saved, key);
  key.fill(0);
  assert.equal(call(reopened, { op: "list" }).items[0].note, record.note);
  const changed = JSON.parse(saved);
  changed.payload.ciphertext = "AAAA";
  assert.throws(
    () =>
      new BrowserVault(JSON.stringify(changed), bootstrapUnlock(saved, pass)),
  );
  vault.free();
  reopened.free();
});
test("rollback checkpoint, password rotation, legacy import, and strict domain matching", () => {
  const { vault } = open();
  const before = vault.snapshot();
  call(vault, {
    op: "save",
    item: {
      id: "account",
      type: "password",
      title: "Fixture",
      username: "test@example.com",
      password: "synthetic-password",
      url: "https://example.com",
    },
  });
  assert.equal(
    call(vault, { op: "matches", origin: "https://example.com/login" }).length,
    1,
  );
  for (const origin of [
    "http://example.com",
    "https://example.com.evil.test",
    "https://sub.example.com",
  ])
    assert.equal(call(vault, { op: "matches", origin }).length, 0);
  assert.throws(() =>
    call(vault, { op: "fill", id: "account", origin: "https://attacker.test" }),
  );
  vault.restoreCheckpoint(before);
  assert.equal(call(vault, { op: "list" }).items.length, 0);
  const fixture = {
    items: [
      {
        id: "legacy",
        title: "Fixture note",
        type: "secureNote",
        note: "Synthetic note",
        unknownField: { keep: true },
      },
    ],
  };
  call(vault, { op: "import", content: JSON.stringify(fixture) });
  assert.equal(call(vault, { op: "list" }).items[0].unknownField.keep, true);
  call(vault, {
    op: "change-password",
    currentPassword: pass,
    newPassword: "Replacement synthetic passphrase",
  });
  const changed = vault.snapshot();
  assert.throws(() => bootstrapUnlock(changed, pass));
  assert.equal(
    bootstrapUnlock(changed, "Replacement synthetic passphrase").length,
    32,
  );
  vault.free();
});
test("MV3 package uses lightweight origin-guarded login listeners, static worker imports, and no Flutter runtime", async () => {
  const manifest = JSON.parse(
    await readFile(new URL("../dist/manifest.json", import.meta.url)),
  );
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.content_scripts, [
    { matches: ["https://*/*"], js: ["passkey-page.js"], world: "MAIN", run_at: "document_start" },
    { matches: ["https://*/*"], js: ["passkey-content.js"], run_at: "document_start" },
    {
      matches: ["https://*/*", "http://*/*"],
      js: ["login-observer.js"],
      all_frames: true,
      run_at: "document_idle",
    },
    {
      matches: ["https://*/*", "http://*/*"],
      js: ["inline-fields.js"],
      all_frames: true,
      run_at: "document_idle",
    },
  ]);
  assert.deepEqual(manifest.host_permissions, ["https://*/*", "http://*/*"]);
  assert.equal(manifest.optional_host_permissions, undefined);
  assert.equal(manifest.permissions.includes("activeTab"), true);
  assert.equal(manifest.permissions.includes("nativeMessaging"), true);
  const worker = await readFile(
    new URL("../dist/background.js", import.meta.url),
    "utf8",
  );
  assert(
    !/\bimport\s*\(/.test(worker),
    "MV3 service workers cannot dynamically import modules",
  );
  const files = await readdir(new URL("../dist/assets/", import.meta.url));
  assert(!files.some((s) => /flutter|canvaskit/i.test(s)));
});

test("WASM matches the same host across ports, rejects other hosts and malformed writes", () => {
  const { vault } = open();
  call(vault, {
    op: "save",
    item: {
      id: "account",
      type: "password",
      title: "Fixture",
      url: "https://example.com",
      password: "fixture",
    },
  });
  assert.equal(
    call(vault, { op: "matches", origin: "https://example.com:8443" }).length,
    1,
  );
  assert.equal(
    call(vault, {
      op: "fill",
      origin: "https://example.com:8443",
      id: "account",
    }).password,
    "fixture",
  );
  for (const origin of [
    "https://sub.example.com:8443",
    "https://example.com.attacker.test:8443",
    "http://example.com:8443",
  ])
    assert.throws(() => call(vault, { op: "fill", origin, id: "account" }));
  const before = call(vault, { op: "list" });
  assert.throws(() =>
    call(vault, { op: "create-shared", name: "", time: "fixture" }),
  );
  assert.deepEqual(call(vault, { op: "list" }), before);
  vault.free();
});

test("extension pages avoid Chromium cross-world modulepreload warnings", async () => {
  for (const name of ["popup.html", "index.html"]) {
    const html = await readFile(
      new URL(`../dist/${name}`, import.meta.url),
      "utf8",
    );
    assert.equal(html.includes('rel="modulepreload"'), false);
  }
});

test("rich notes cannot be downgraded or imported without their encrypted attachments", () => {
  const { vault } = open();
  const item = {
    id: "rich-note",
    type: "secureNote",
    title: "Fixture",
    note: "summary",
    noteFormat: "rich-v1",
    noteDocument: { type: "doc", content: [{ type: "vaultAttachment", attrs: { attachmentId: "missing" } }] },
  };
  assert.throws(() => call(vault, { op: "save", item, richNotes: true }));
  assert.throws(() =>
    call(vault, {
      op: "import",
      content: JSON.stringify({ formatVersion: 3, items: [item] }),
    }),
  );
  assert.deepEqual(call(vault, { op: "list" }).items, []);
  vault.free();
});
test("WASM generate keeps character mode and supports validated passphrases", () => {
  const { vault } = open();
  const legacy = call(vault, { op: "generate", length: 16, symbols: false }).password;
  assert.match(legacy, /^[A-Za-z0-9]{16}$/);
  const phrase = call(vault, { op: "generate", mode: "passphrase", words: 4, separator: ".", capitalize: true, number: true }).password;
  const parts = phrase.split(".");
  assert.equal(parts.length, 4);
  assert(parts.every((word) => /^[A-Z][a-z]+[0-9]?$/.test(word)));
  assert.equal(phrase.replace(/[^0-9]/g, "").length, 1);
  assert.equal(call(vault, { op: "generate", mode: "passphrase" }).password.split("-").length, 5);
  assert.throws(() => call(vault, { op: "generate", mode: "passphrase", words: 11 }));
  assert.throws(() => call(vault, { op: "generate", mode: "passphrase", separator: "/" }));
  vault.free();
});

test("WASM matches supports explicit *.subdomain wildcards without weakening HTTPS or PSL guards", () => {
  const { vault } = open();
  call(vault, {
    op: "save",
    item: {
      id: "aws-wild",
      type: "password",
      title: "AWS",
      url: "*.signin.aws.amazon.com",
      username: "ops",
      password: "secret",
    },
  });
  call(vault, {
    op: "save",
    item: {
      id: "bad-psl",
      type: "password",
      title: "TooBroad",
      url: "*.com",
      username: "bad",
      password: "secret",
    },
  });
  const m1 = call(vault, { op: "matches", origin: "https://ap-southeast-2.signin.aws.amazon.com" });
  assert.equal(m1.length, 1);
  assert.equal(m1[0].id, "aws-wild");
  const m2 = call(vault, { op: "matches", origin: "https://us-east-1.signin.aws.amazon.com" });
  assert.equal(m2.length, 1);
  assert.equal(call(vault, { op: "matches", origin: "http://us-east-1.signin.aws.amazon.com" }).length, 0);
  assert.equal(call(vault, { op: "matches", origin: "https://signin.aws.amazon.com" }).length, 0);
  assert.equal(call(vault, { op: "matches", origin: "https://anything.com" }).length, 0);
  vault.free();
});
