#!/usr/bin/env node
/**
 * 智能随机接入守卫（外置插件仓，与 MusicFlow 主仓 check-smart-shuffle-guard 配套）。
 *
 * 为什么需要它：
 *   外置插件经沙箱宿主桥写歌单时必须声明 manifest.playlistPolicy（合法值仅
 *   user-scoped / shared-source），运行时由核心 applyPluginPlaylistWritePolicy
 *   统一裁决；本脚本在 CI 静态拦截漏声明、越界 id、非法 import 值、shared-source
 *   缺 sourceUrl/带 owner 语义、清理插件越权删除、以及生成歌单时自行打乱顺序。
 *
 * 规则（全部硬失败）：
 *   R1 写方法（upsert / updateCover / replaceEntries）必须声明合法 playlistPolicy；
 *      未声明即写失败；playlistPolicy 出现 import 或其它非法值失败。
 *   R2 user-scoped：必须声明 homePlaylistId / homePlaylistIds；静态可解析的
 *      upsert/updateCover/replaceEntries/delete id 必须属于声明集合；物理副本 id
 *      （含 ':'）一律拒绝。
 *   R3 shared-source：upsert 必须带非空 sourceUrl，且不得带 owner/user/private
 *      语义；生成阶段不套 buildOrder（排序交给核心）。
 *   R4 delete：仅 playlistCleanup 清理插件（未声明 policy，且代码包含 protected /
 *      user_scoped / plugin_logical_id / owner_id 防御检查）或已声明 policy 的
 *      user-scoped / shared-source 插件允许调用；其余失败。
 *   R5 禁止生成歌单时自行打乱顺序（Fisher-Yates / sort(()=>Math.random-0.5) /
 *      shuffle 辅助函数），抽样白名单 SHUFFLE_WHITELIST 逐插件登记理由。
 *   R6 合法值仅 user-scoped / shared-source（与主仓 playlistGateway.ts
 *      PLAYLIST_POLICY_VALUES 同步维护）。
 *
 * 用法：
 *   node scripts/smart-shuffle-check.mjs
 *   node scripts/smart-shuffle-check.mjs --root <dir>   # 负向样例/测试树
 */
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const argRoot = process.argv.indexOf("--root");
const ROOT = argRoot >= 0 ? path.resolve(process.argv[argRoot + 1]) : path.resolve(__dirname, "..");
const PLUGINS_DIR = path.join(ROOT, "plugins");

// 与主仓 backend/src/services/smartShuffle/playlistGateway.ts 的
// PlaylistWriteMethod / PLAYLIST_POLICY_VALUES 同步维护（两端写方法清单一致）。
const WRITE_METHODS = ["upsert", "delete", "updateCover", "replaceEntries"];
const CONTENT_WRITE_METHODS = ["upsert", "updateCover", "replaceEntries"];
const PLAYLIST_POLICY_VALUES = ["user-scoped", "shared-source"];

// 清理插件 delete 必须包含的防御检查（源码关键字，注释/字符串剥离后匹配）。
const CLEANUP_DEFENSIVE_PATTERNS = [
  { re: /\.protected\b/, label: "protected" },
  { re: /\.user_scoped\b/, label: "user_scoped" },
  { re: /\.plugin_logical_id\b/, label: "plugin_logical_id" },
  { re: /\.owner_id\b/, label: "owner_id" },
  { re: /\.owner_is_system\b/, label: "owner_is_system" },
];

// 生成歌单自行打乱顺序的抽样白名单：插件 id → 理由（必须非空，排序应交给核心 buildOrder）。
const SHUFFLE_WHITELIST = {};

const errors = [];
const info = [];
const fail = (id, msg) => errors.push(`[${id}] ${msg}`);

/** 剥离 JS 注释与字符串字面量（保留换行与长度，便于按同一偏移切片原始代码）。 */
function stripCommentsAndStrings(code) {
  let out = "";
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const d = i + 1 < n ? code[i + 1] : "";
    if (c === "/" && d === "/") {
      while (i < n && code[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (c === "/" && d === "*") {
      out += "  "; i += 2;
      while (i < n && !(code[i] === "*" && code[i + 1] === "/")) {
        out += code[i] === "\n" ? "\n" : " "; i++;
      }
      if (i < n) { out += "  "; i += 2; }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      out += " "; i++;
      while (i < n) {
        if (code[i] === "\\") { out += "  "; i += 2; continue; }
        if (code[i] === quote) { out += " "; i++; break; }
        out += code[i] === "\n" ? "\n" : " "; i++;
      }
      continue;
    }
    out += c; i++;
  }
  return out;
}

/** 仅剥离注释（保留字符串，用于提取常量字面量）。 */
function stripComments(code) {
  let out = "";
  let i = 0;
  const n = code.length;
  while (i < n) {
    const c = code[i];
    const d = i + 1 < n ? code[i + 1] : "";
    if (c === "/" && d === "/") {
      while (i < n && code[i] !== "\n") { out += " "; i++; }
      continue;
    }
    if (c === "/" && d === "*") {
      out += "  "; i += 2;
      while (i < n && !(code[i] === "*" && code[i + 1] === "/")) {
        out += code[i] === "\n" ? "\n" : " "; i++;
      }
      if (i < n) { out += "  "; i += 2; }
      continue;
    }
    if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      out += c; i++;
      while (i < n) {
        if (code[i] === "\\") { out += code[i] + (code[i + 1] || ""); i += 2; continue; }
        out += code[i];
        if (code[i] === quote) { i++; break; }
        i++;
      }
      continue;
    }
    out += c; i++;
  }
  return out;
}

const lineOf = (text, idx) => text.slice(0, idx).split("\n").length;

function findMatching(text, openIdx, openCh, closeCh) {
  if (text[openIdx] !== openCh) return -1;
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === openCh) depth++;
    else if (text[i] === closeCh) {
      depth--;
      if (depth === 0) return i;
    }
  }
  return -1;
}

function splitTopLevel(expr, sep) {
  const parts = [];
  let start = 0;
  let paren = 0, brace = 0, bracket = 0;
  let quote = null;
  for (let i = 0; i < expr.length; i++) {
    const c = expr[i];
    if (quote) {
      if (c === "\\") { i++; continue; }
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === "`") { quote = c; continue; }
    if (c === "(") paren++;
    else if (c === ")") paren--;
    else if (c === "{") brace++;
    else if (c === "}") brace--;
    else if (c === "[") bracket++;
    else if (c === "]") bracket--;
    else if (c === sep && paren === 0 && brace === 0 && bracket === 0) {
      parts.push(expr.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(expr.slice(start));
  return parts;
}

function splitArgs(masked, raw, openIdx, closeIdx) {
  const args = [];
  let start = openIdx + 1;
  let paren = 0, brace = 0, bracket = 0;
  for (let i = openIdx + 1; i < closeIdx; i++) {
    const c = masked[i];
    if (c === "(") paren++;
    else if (c === ")") paren--;
    else if (c === "{") brace++;
    else if (c === "}") brace--;
    else if (c === "[") bracket++;
    else if (c === "]") bracket--;
    else if (c === "," && paren === 0 && brace === 0 && bracket === 0) {
      args.push({ raw: raw.slice(start, i), masked: masked.slice(start, i) });
      start = i + 1;
    }
  }
  if (raw.slice(start, closeIdx).trim() !== "" || args.length) {
    args.push({ raw: raw.slice(start, closeIdx), masked: masked.slice(start, closeIdx) });
  }
  return args;
}

function unquoteString(expr) {
  const s = expr.trim();
  if (s.length < 2) return null;
  const q = s[0];
  if (s[s.length - 1] !== q) return null;
  if (q !== '"' && q !== "'" && q !== "`") return null;
  const inner = s.slice(1, -1);
  if (q === "`" && inner.includes("${")) return null;
  if (q === '"') {
    try { return JSON.parse(s); } catch { return inner; }
  }
  return inner.replace(/\\(['"`\\])/g, "$1");
}

function collectStringConsts(commentStripped) {
  const map = new Map();
  const re = /(?:^|[;{}\n]\s*)(?:var|let|const)\s+([A-Za-z_$][\w$]*)\s*=\s*(["'`])([^"'`\n]*)\2\s*;?/g;
  let m;
  while ((m = re.exec(commentStripped)) !== null) map.set(m[1], m[3]);
  return map;
}

function resolveStaticId(rawExpr, constMap) {
  let s = String(rawExpr || "").trim();
  if (!s) return null;
  while (s.startsWith("(") && s.endsWith(")") && findMatching(s, 0, "(", ")") === s.length - 1) {
    s = s.slice(1, -1).trim();
  }
  if (!s) return null;
  const lit = unquoteString(s);
  if (lit !== null) return lit;
  if (/^[A-Za-z_$][\w$]*$/.test(s)) return constMap.has(s) ? constMap.get(s) : null;
  const parts = splitTopLevel(s, "+");
  if (parts.length > 1) {
    let out = "";
    for (const p of parts) {
      const v = resolveStaticId(p, constMap);
      if (v === null) return null;
      out += v;
    }
    return out;
  }
  return null;
}

function declaredHomeIds(manifest) {
  const ids = new Set();
  if (typeof manifest?.homePlaylistId === "string" && manifest.homePlaylistId.trim()) {
    ids.add(manifest.homePlaylistId.trim());
  }
  if (Array.isArray(manifest?.homePlaylistIds)) {
    for (const item of manifest.homePlaylistIds) {
      if (item && typeof item.id === "string" && item.id.trim()) ids.add(item.id.trim());
    }
  }
  return ids;
}

function loadIndexManifest(code, id) {
  const ctx = {
    console: { log() {}, warn() {}, error() {} },
    JSON, Math, Date, Promise, Symbol, RegExp, Map, Set, Error, TypeError,
    String, Number, Boolean, Array, Object, parseInt, parseFloat, isFinite, isNaN,
    encodeURIComponent, decodeURIComponent, URLSearchParams, URL,
  };
  ctx.globalThis = ctx;
  vm.runInNewContext(code, ctx, { filename: `${id}/index.js`, timeout: 2000 });
  const plugin = ctx.__mfPlugin;
  if (!plugin || typeof plugin !== "object") throw new Error("index.js 未定义 globalThis.__mfPlugin");
  if (!plugin.manifest || typeof plugin.manifest !== "object") throw new Error("__mfPlugin 缺少 manifest");
  return plugin.manifest;
}

function detectShuffleViolations(masked) {
  const hits = [];
  // 1) .sort(...) 比较器里使用 Math.random
  const sortRe = /\.\s*sort\s*\(/g;
  let sm;
  while ((sm = sortRe.exec(masked)) !== null) {
    const openIdx = masked.indexOf("(", sm.index + sm[0].length - 1);
    const closeIdx = findMatching(masked, openIdx, "(", ")");
    if (closeIdx < 0) continue;
    const args = masked.slice(openIdx + 1, closeIdx);
    if (/Math\.random\s*\(/.test(args)) {
      hits.push(`sort 随机比较器（L${lineOf(masked, sm.index)}）`);
    }
  }
  // 2) Fisher-Yates 倒序循环 + Math.random + 数组交换
  const fisherRe = /for\s*\([^)]*;[^)]*>\s*0\s*;[^)]*\)\s*\{[\s\S]{0,600}?Math\.random\s*\([\s\S]{0,600}?\[[^\]]+\]\s*=\s*\[[^\]]+\]/;
  if (fisherRe.test(masked)) hits.push("Fisher-Yates 随机交换循环");
  // 3) 显式 shuffle 函数/调用
  if (/\bfunction\s+shuffle\b|\b(?:var|let|const)\s+shuffle\b|\bshuffle\s*\(/i.test(masked)) {
    hits.push("shuffle 辅助函数/调用");
  }
  return hits;
}

function checkPlugin(id) {
  const dir = path.join(PLUGINS_DIR, id);
  const pjPath = path.join(dir, "plugin.json");
  const ijPath = path.join(dir, "index.js");
  if (!fs.existsSync(pjPath)) { fail(id, "缺少 plugin.json"); return; }
  if (!fs.existsSync(ijPath)) { fail(id, "缺少 index.js"); return; }

  let pj;
  try {
    pj = JSON.parse(fs.readFileSync(pjPath, "utf8"));
  } catch (e) {
    fail(id, `plugin.json 不是合法 JSON: ${e.message}`);
    return;
  }
  const rawCode = fs.readFileSync(ijPath, "utf8");
  const masked = stripCommentsAndStrings(rawCode);
  const commentStripped = stripComments(rawCode);

  let indexManifest = null;
  try {
    indexManifest = loadIndexManifest(rawCode, id);
  } catch (e) {
    fail(id, `index.js manifest 无法加载: ${e.message || e}`);
  }

  // ---------- 策略声明合法性 ----------
  const policy = pj.playlistPolicy;
  if (policy !== undefined && !PLAYLIST_POLICY_VALUES.includes(policy)) {
    if (policy === "import") {
      fail(id, "manifest.playlistPolicy 出现已取消的 import 值（仅允许 user-scoped / shared-source）");
    } else {
      fail(id, `manifest.playlistPolicy 非法: ${String(policy)}（仅允许 user-scoped / shared-source）`);
    }
  }
  if (indexManifest) {
    const indexPolicy = indexManifest.playlistPolicy;
    if (indexPolicy !== policy) {
      fail(id, `plugin.json 与 index.js manifest 的 playlistPolicy 不一致: ${String(policy)} vs ${String(indexPolicy)}`);
    }
    if (indexPolicy !== undefined && !PLAYLIST_POLICY_VALUES.includes(indexPolicy) && indexPolicy !== policy) {
      fail(id, `index.js manifest.playlistPolicy 非法: ${String(indexPolicy)}`);
    }
  }
  const hasValidPolicy = PLAYLIST_POLICY_VALUES.includes(policy);

  // ---------- 声明集合（user-scoped） ----------
  const homeIds = declaredHomeIds(pj);
  if (hasValidPolicy && policy === "user-scoped") {
    if (homeIds.size === 0) {
      fail(id, "playlistPolicy=user-scoped 必须声明 homePlaylistId 或 homePlaylistIds");
    }
    if (indexManifest) {
      const idxHomeIds = declaredHomeIds(indexManifest);
      const same = idxHomeIds.size === homeIds.size && [...homeIds].every((x) => idxHomeIds.has(x));
      if (!same) fail(id, "plugin.json 与 index.js manifest 的 homePlaylistId(s) 声明不一致");
    }
  }

  // ---------- 扫描 host.playlists 调用 ----------
  const calls = [];
  const callRe = /host\s*\.\s*playlists\s*\.\s*(upsert|delete|updateCover|replaceEntries)\s*\(/g;
  let m;
  while ((m = callRe.exec(masked)) !== null) {
    const method = m[1];
    const openIdx = masked.indexOf("(", m.index + m[0].length - 1);
    const closeIdx = findMatching(masked, openIdx, "(", ")");
    if (closeIdx < 0) {
      fail(id, `第 ${lineOf(masked, m.index)} 行 host.playlists.${method} 调用括号不匹配`);
      continue;
    }
    calls.push({
      method,
      line: lineOf(masked, m.index),
      args: splitArgs(masked, rawCode, openIdx, closeIdx),
    });
  }
  // 写方法被取引用/别名（未直接调用）也无法静态校验，除非是 typeof 探测
  const bareRe = /host\s*\.\s*playlists\s*\.\s*(upsert|delete|updateCover|replaceEntries)\b(?!\s*\()/g;
  let bm;
  while ((bm = bareRe.exec(masked)) !== null) {
    const before = masked.slice(Math.max(0, bm.index - 24), bm.index);
    if (/typeof\s*$/.test(before)) continue;
    fail(id, `第 ${lineOf(masked, bm.index)} 行 host.playlists.${bm[1]} 被取引用/别名，无法静态校验 playlistPolicy`);
  }

  const constMap = collectStringConsts(commentStripped);
  const contentWriteCalls = calls.filter((c) => CONTENT_WRITE_METHODS.includes(c.method));
  const deleteCalls = calls.filter((c) => c.method === "delete");
  const caps = Array.isArray(pj.capabilities) ? pj.capabilities : [];

  // R1 未声明即写
  if (contentWriteCalls.length > 0 && !hasValidPolicy) {
    for (const c of contentWriteCalls) {
      fail(id, `第 ${c.line} 行调用 host.playlists.${c.method} 但未声明合法 playlistPolicy（user-scoped/shared-source）`);
    }
  }

  // R4 delete 白名单
  if (deleteCalls.length > 0) {
    if (!hasValidPolicy) {
      if (!caps.includes("playlistCleanup")) {
        fail(id, `第 ${deleteCalls[0].line} 行调用 host.playlists.delete，但既未声明 playlistPolicy 也无 playlistCleanup 能力`);
      } else {
        // 清理插件必须带防御检查：protected / user_scoped / plugin_logical_id / owner_id
        const missing = CLEANUP_DEFENSIVE_PATTERNS.filter((p) => !p.re.test(masked)).map((p) => p.label);
        if (missing.length > 0) {
          fail(id, `playlistCleanup 清理插件 delete 缺少保护性检查: ${missing.join(", ")}（不得删固定保护/user-scoped/用户所有歌单）`);
        }
      }
    }
  }

  // 静态 id 校验（所有写/删方法）
  for (const c of calls) {
    const idArg = c.args[0];
    const staticId = idArg ? resolveStaticId(idArg.raw, constMap) : null;
    if (staticId !== null) {
      if (staticId.includes(":")) {
        fail(id, `第 ${c.line} 行 ${c.method} 使用物理副本 id(${staticId})，宿主桥只接受逻辑/共享歌单 id`);
      }
      if (hasValidPolicy && policy === "user-scoped" && !homeIds.has(staticId)) {
        fail(id, `第 ${c.line} 行 user-scoped 越界写入未声明逻辑歌单 id: ${staticId}`);
      }
    }
  }

  // R3 shared-source 约束
  if (hasValidPolicy && policy === "shared-source") {
    for (const c of calls) {
      if (c.method !== "upsert") continue;
      const opts = c.args[1];
      if (!opts) {
        fail(id, `第 ${c.line} 行 shared-source upsert 缺少选项对象（必须带 sourceUrl）`);
        continue;
      }
      const maskedOpts = opts.masked;
      if (!/^\s*\{/.test(maskedOpts)) {
        fail(id, `第 ${c.line} 行 shared-source upsert 选项不是对象字面量，无法静态核验 sourceUrl/owner 语义`);
        continue;
      }
      if (!/\bsourceUrl\s*:/.test(maskedOpts)) {
        fail(id, `第 ${c.line} 行 shared-source upsert 缺少 sourceUrl`);
      } else if (/\bsourceUrl\s*:\s*(?:(["'`])\s*\1|undefined\b|null\b)/.test(opts.raw)) {
        fail(id, `第 ${c.line} 行 shared-source upsert 的 sourceUrl 为空`);
      }
      const forbidden = /\b(owner|ownerId|owner_id|userId|user_id|isPublic|is_public|visibility|private|isPrivate|is_private)\s*:/.exec(maskedOpts);
      if (forbidden) {
        fail(id, `第 ${c.line} 行 shared-source upsert 不得带 owner/私有语义字段: ${forbidden[1]}`);
      }
    }
  }

  // R5 生成歌单自行打乱顺序
  const shuffleHits = detectShuffleViolations(masked);
  if (shuffleHits.length > 0) {
    const reason = SHUFFLE_WHITELIST[id];
    if (!reason || !String(reason).trim()) {
      fail(id, `生成歌单时自行打乱顺序（${shuffleHits.join("; ")}）；排序应交给核心 buildOrder，如确需保留请在 SHUFFLE_WHITELIST 登记理由`);
    }
  }

  info.push(`${id}${policy ? ` (${policy})` : ""}`);
}

if (!fs.existsSync(PLUGINS_DIR)) {
  console.error(`[smart-shuffle-check] FAIL: plugins 目录不存在: ${PLUGINS_DIR}`);
  process.exit(1);
}

const ids = fs.readdirSync(PLUGINS_DIR, { withFileTypes: true })
  .filter((e) => e.isDirectory())
  .map((e) => e.name)
  .sort();

for (const id of ids) checkPlugin(id);

if (errors.length) {
  console.error(`[smart-shuffle-check] FAIL (${errors.length})`);
  for (const e of errors) console.error("  - " + e);
  process.exit(1);
}
console.log(`[smart-shuffle-check] OK ${ids.length} 个插件: ${info.join(", ")}`);
