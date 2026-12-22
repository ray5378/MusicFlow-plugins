#!/usr/bin/env node
/**
 * smart-shuffle-check.mjs 的负向样例验证（negtest）。
 *
 * 守卫最怕写成"永远绿"：正则写错、路径扫空、白名单过宽都会让门禁形同虚设。
 * 这里造一份最小 plugins 树：先断言合规树通过，再逐个注入违规样例断言守卫必报红
 * （未声明即写 / user-scoped 越界 id / import 值 / shared-source 缺 sourceUrl /
 * shared-source 带 owner 语义 / 生成歌单自行打乱顺序 / 清理插件缺保护检查等）。
 * 任一方向不符即退出码 1。
 */
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const GUARD = path.join(__dirname, "smart-shuffle-check.mjs");
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "ss-plugin-guard-"));

function mkPlugin(id, manifest, body) {
  const dir = path.join(tmp, "plugins", id);
  fs.mkdirSync(dir, { recursive: true });
  const full = {
    id,
    name: id,
    version: "1.0.0",
    type: "recommender",
    capabilities: ["localPlatformRecommend"],
    ...manifest,
  };
  fs.writeFileSync(path.join(dir, "plugin.json"), JSON.stringify(full, null, 2) + "\n", "utf8");
  const code = `
globalThis.__mfPlugin = {
  manifest: ${JSON.stringify(full)},
  create(host) {
    ${body || ""}
    return { runDailyJob: async () => null };
  },
};
`;
  fs.writeFileSync(path.join(dir, "index.js"), code, "utf8");
}

function reset() {
  fs.rmSync(path.join(tmp, "plugins"), { recursive: true, force: true });
  mkPlugin(
    "fx-shared",
    { playlistPolicy: "shared-source" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-shared", { name: "x", sourceUrl: "gmdl://chart/x", entries: [] }); } };`,
  );
  mkPlugin(
    "fx-user",
    { playlistPolicy: "user-scoped", homePlaylistId: "pl-decl" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-decl", { name: "x", entries: [] }); await host.playlists.updateCover("pl-decl", "s1"); await host.playlists.delete("pl-decl"); } };`,
  );
  mkPlugin(
    "fx-cleanup",
    { type: "sync", capabilities: ["playlistCleanup"] },
    `return { runDailyJob: async () => { const rows = await host.playlists.list(); for (const pl of rows) { if (pl.protected || pl.user_scoped || pl.plugin_logical_id || !pl.owner_id || !pl.owner_is_system || !pl.source_plugin) continue; await host.playlists.delete(pl.id); } } };`,
  );
  mkPlugin(
    "fx-readonly",
    { type: "source", capabilities: ["stream"] },
    `return { streamUrl: async () => "http://x" };`,
  );
}

function runGuard() {
  try {
    const out = execFileSync(process.execPath, [GUARD, "--root", tmp], {
      encoding: "utf8",
      stdio: "pipe",
    });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: `${e.stdout || ""}${e.stderr || ""}` };
  }
}

let failures = 0;
function expectGreen(name) {
  reset();
  const r = runGuard();
  if (!r.ok) {
    console.error(`  FAIL ${name}: 合规树应通过却报红\n${r.out}`);
    failures++;
  } else {
    console.log(`  ok  ${name}: 通过`);
  }
}
function expectRed(name, mutate, pattern) {
  reset();
  mutate();
  const r = runGuard();
  if (r.ok) {
    console.error(`  FAIL ${name}: 守卫应报红却通过了`);
    failures++;
  } else if (pattern && !pattern.test(r.out)) {
    console.error(`  FAIL ${name}: 报红原因不符（期望 ${pattern}）\n${r.out}`);
    failures++;
  } else {
    console.log(`  ok  ${name}: 报红`);
  }
}

console.log("[negtest] smart-shuffle-check");
expectGreen("合规树通过");

expectRed(
  "未声明即写（upsert）",
  () => mkPlugin(
    "fx-undeclared",
    {},
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-x", { name: "x" }); } };`,
  ),
  /未声明合法 playlistPolicy/,
);

expectRed(
  "user-scoped 越界 id",
  () => mkPlugin(
    "fx-user-bad",
    { playlistPolicy: "user-scoped", homePlaylistId: "pl-decl" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-evil", { name: "x", entries: [] }); } };`,
  ),
  /越界/,
);

expectRed(
  "user-scoped 写物理副本 id",
  () => mkPlugin(
    "fx-user-physical",
    { playlistPolicy: "user-scoped", homePlaylistId: "pl-decl" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-decl:u1", { name: "x", entries: [] }); } };`,
  ),
  /物理副本 id/,
);

expectRed(
  "playlistPolicy 出现 import 值",
  () => mkPlugin(
    "fx-import",
    { playlistPolicy: "import" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-x", { name: "x" }); } };`,
  ),
  /import/,
);

expectRed(
  "shared-source 缺 sourceUrl",
  () => mkPlugin(
    "fx-shared-nourl",
    { playlistPolicy: "shared-source" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-s", { name: "x", entries: [] }); } };`,
  ),
  /缺少 sourceUrl/,
);

expectRed(
  "shared-source 空 sourceUrl",
  () => mkPlugin(
    "fx-shared-emptyurl",
    { playlistPolicy: "shared-source" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-s", { name: "x", sourceUrl: "", entries: [] }); } };`,
  ),
  /sourceUrl 为空/,
);

expectRed(
  "shared-source 带 owner 语义",
  () => mkPlugin(
    "fx-shared-owner",
    { playlistPolicy: "shared-source" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-s", { name: "x", sourceUrl: "gmdl://x", ownerId: "u1", entries: [] }); } };`,
  ),
  /owner/,
);

expectRed(
  "shared-source 带私有语义",
  () => mkPlugin(
    "fx-shared-private",
    { playlistPolicy: "shared-source" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-s", { name: "x", sourceUrl: "gmdl://x", isPublic: false, entries: [] }); } };`,
  ),
  /isPublic/,
);

expectRed(
  "生成歌单自行打乱顺序",
  () => mkPlugin(
    "fx-shuffle",
    { playlistPolicy: "shared-source" },
    `function shuffle(a) { for (var i = a.length - 1; i > 0; i--) { var j = Math.floor(Math.random() * (i + 1)); var t = a[i]; a[i] = a[j]; a[j] = t; } return a; }
     return { runDailyJob: async () => { const entries = shuffle([{ songId: "s1" }, { songId: "s2" }]); await host.playlists.upsert("pl-s", { name: "x", sourceUrl: "gmdl://x", entries }); } };`,
  ),
  /打乱/,
);

expectRed(
  "清理插件 delete 缺保护性检查",
  () => mkPlugin(
    "fx-cleanup-bad",
    { type: "sync", capabilities: ["playlistCleanup"] },
    `return { runDailyJob: async () => { const rows = await host.playlists.list(); for (const pl of rows) await host.playlists.delete(pl.id); } };`,
  ),
  /保护性检查/,
);

expectRed(
  "无 playlistCleanup/policy 的 delete",
  () => mkPlugin(
    "fx-delete-bad",
    { type: "source", capabilities: ["stream"] },
    `return { runDailyJob: async () => { await host.playlists.delete("pl-x"); } };`,
  ),
  /playlistCleanup/,
);

expectRed(
  "user-scoped 缺 homePlaylistId(s)",
  () => mkPlugin(
    "fx-user-nohome",
    { playlistPolicy: "user-scoped" },
    `return { runDailyJob: async () => { await host.playlists.upsert("pl-x", { name: "x", entries: [] }); } };`,
  ),
  /homePlaylistId/,
);

fs.rmSync(tmp, { recursive: true, force: true });
if (failures) {
  console.error(`[negtest] FAIL ${failures}`);
  process.exit(1);
}
console.log("[negtest] OK all directions verified");
