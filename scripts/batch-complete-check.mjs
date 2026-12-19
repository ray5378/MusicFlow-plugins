// 批量补全契约守卫(scripts/batch-complete-check.mjs):
//
//   榜单刷新 / 推荐歌单 / 歌单导入这类批量任务,逐首调用 host.sources.complete
//   会让每首歌各走一次宿主 RPC + 一次 importOnlineSongs(预载/事务/计数刷新/封面回填),
//   后台资源开销随曲目数线性放大。统一要求:
//     - 批量场景必须调用 host.sources.completeBatch(list)(宿主侧搜索仍串行,
//       命中候选合并为一次批量入库);
//     - 允许保留 1 处 host.sources.complete 作为旧宿主回退(无 completeBatch 时);
//     - completeBatch 调用实参必须透传 album 与 duration(与 single 门禁同源)。
//
// 规则:
//   1. 调用了 host.sources.complete 的插件,必须同时存在 host.sources.completeBatch 调用;
//   2. host.sources.complete 调用点最多 1 处(只作回退,禁止在循环里逐首补全);
//   3. 每处 host.sources.completeBatch(...) 实参文本里必须同时出现 album: 与 duration:。
//
// 用法: node scripts/batch-complete-check.mjs [插件id...] (不传则校验全部)

import fs from "fs";
import path from "path";

const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, "$1")), "..");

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

function balancedParens(text, openIdx) {
  if (text[openIdx] !== "(") return null;
  let depth = 0;
  for (let i = openIdx; i < text.length; i++) {
    if (text[i] === "(") depth++;
    else if (text[i] === ")") {
      depth--;
      if (depth === 0) return text.slice(openIdx, i + 1);
    }
  }
  return null;
}

function lineOf(text, idx) {
  return text.slice(0, idx).split("\n").length;
}

const errors = [];
const checked = [];
const argIds = process.argv.slice(2);
const ids = argIds.length
  ? argIds
  : fs.readdirSync(path.join(ROOT, "plugins"), { withFileTypes: true })
      .filter((e) => e.isDirectory())
      .map((e) => e.name);

for (const id of ids) {
  const file = path.join(ROOT, "plugins", id, "index.js");
  if (!fs.existsSync(file)) { errors.push(`[${id}] 缺少 index.js`); continue; }
  const stripped = stripCommentsAndStrings(fs.readFileSync(file, "utf8"));

  const completeSites = [];
  const batchSites = [];
  let m;
  const reComplete = /host\s*\.\s*sources\s*\.\s*complete\s*\(/g;
  while ((m = reComplete.exec(stripped)) !== null) completeSites.push(m);
  const reBatch = /host\s*\.\s*sources\s*\.\s*completeBatch\s*\(/g;
  while ((m = reBatch.exec(stripped)) !== null) batchSites.push(m);

  if (completeSites.length === 0 && batchSites.length === 0) continue;

  // completeBatch 实参必须透传 album + duration
  for (const bm of batchSites) {
    const parenIdx = stripped.indexOf("(", bm.index + bm[0].length - 1);
    const args = balancedParens(stripped, parenIdx);
    if (!args || !/\balbum\s*:/.test(args) || !/\bduration\s*:/.test(args)) {
      const line = lineOf(stripped, bm.index);
      errors.push(`[${id}] 第 ${line} 行 host.sources.completeBatch 调用实参缺少 album 或 duration 透传;须与 complete 同源传入 album: 与 duration:`);
    }
  }

  if (completeSites.length > 0) {
    if (batchSites.length === 0) {
      errors.push(
        `[${id}] 仍在使用 host.sources.complete 逐首补全(${completeSites.length} 处,行 ${completeSites.map((x) => lineOf(stripped, x.index)).join("/")})——` +
        "批量/推荐/榜单场景必须改用 host.sources.completeBatch(list);旧宿主回退可保留 1 处 complete",
      );
    }
    if (completeSites.length > 1) {
      errors.push(
        `[${id}] host.sources.complete 有 ${completeSites.length} 处调用点(行 ${completeSites.map((x) => lineOf(stripped, x.index)).join("/")})——` +
        "只允许保留 1 处作为旧宿主回退,批量路径请统一走 completeBatch",
      );
    }
  }
  checked.push(`${id}(complete=${completeSites.length}, completeBatch=${batchSites.length})`);
}

console.log(`批量补全契约校验 ${ids.length} 个插件:`);
for (const c of checked) console.log(`  ✓ ${c}`);
if (errors.length) {
  console.error("\n批量补全契约校验失败:");
  for (const e of errors) console.error(`  ✗ ${e}`);
  console.error("\n规则:批量补全统一用 host.sources.completeBatch(list);最多保留 1 处 host.sources.complete 作旧宿主回退,且 completeBatch 必须透传 album+duration。");
  process.exit(1);
}
console.log("\n批量补全契约全部通过。");
