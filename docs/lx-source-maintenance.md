# 洛雪音源（lx-source）维护指南：找源 → 验证 → 升级

> 适用范围：`plugins/lx-source` 插件的内置音源维护。
> 本文把一次完整的实操（2026-12-14）沉淀成可复用的标准流程，含所有踩过的坑。
> 核心原则：**任何音源在加入默认列表前，必须在与插件沙箱同构的环境里用真实歌曲 ID 取链成功，并确认返回的是真实音频，而不是只看脚本能否下载。**

---

## 0. 背景知识（动手前必读）

- `lx-source` 是**纯取链**插件：不搜索，只按歌曲的平台原生 ID（`sourceData`）调用洛雪协议的 `musicUrl` 换播放直链，供核心 stream-fallback 跨插件兜底。
- 洛雪官方协议只有 `musicUrl`（在线源）/ `musicUrl+lyric+pic`（本地源），**没有 `musicSearch`**——所以别指望音源能搜歌，找歌是 `go-music-dl` 的事。
- 音源有三种来源：①**订阅地址**（v1.2.9 起为默认）——配置 `subscriptionUrl` 为 GitHub 仓库地址，插件解析 README 里的 `latest.js` 链接生成音源列表，前端单独回显解析结果与可用性；②**手动音源列表** `sources`（URL 或本地文件名），作为订阅失败时的兜底；③本地脚本 `plugins/lx-source/lx-sources/<名字>/latest.js`，随 tarball 分发，可手动加回。
- 默认加载哪些源，由**两处**的 `configSchema` 中 `sources.default` 决定，必须保持一致：
  - `index.js` manifest（CRLF 行尾，配置有 fallback 到这里）
  - `plugin.json`（LF 行尾，宿主权威 manifest）
- 当前默认（v1.2.9 起）：`subscriptionUrl=https://github.com/pdone/lx-music-source`；手动列表兜底为健康报告中的 10 个可用源（changqing / feichangdao / fish / helloworld / huanyin / jiexiang / qdy / qingliang / suyin / xinglan）。

### 0.1 订阅地址与回显（v1.2.9）

- 前端配置项「订阅地址」接受 GitHub 仓库 URL（如 `https://github.com/pdone/lx-music-source`）或 raw README URL；插件转换为 `https://gh-proxy.org/raw.githubusercontent.com/<owner>/<repo>/main/README.md` 拉取，解析其中所有 `latest.js` 链接。
- 240 实测原始 `raw.githubusercontent.com` 直链常 20～25s 或超时，gh-proxy 加速链接 1～4s 且内容一致，故默认走加速链接。
- 解析结果会与手动列表合并（按显示名去重，订阅优先）；前端配置弹窗单独回显「订阅解析结果」表格，逐行显示名称、订阅 URL、是否可用、版本与错误摘要。
- 可用性取自插件 `health()` 的真实加载结果（`ready`=可用，其余=不可用），不是只看上游健康图片。
- `subscriptionTtlHours=24` 表示每天重新解析一次；0 表示每次调用都重新解析。

---

## 1. 找音源：去哪里、怎么判断是不是新版

### 1.1 常用上游仓库（按可信度排序）

| 仓库 | 说明 | 特点 |
| --- | --- | --- |
| `pdone/lx-music-source` | 洛雪音乐源，内置音源的主要来源 | 更新频繁但**个别源多年不变**；`latest.js` 直链稳定 |
| `Macrohard0001/lx-ikun-music-sources` | 音源大合集，按 `Vyymmdd` 分版本目录、按 B/C/E 级分类 | 版本多、更新快，适合找「某源的更高版本/修复版」 |
| `guoyue2010/lxmusic-` | 全网音源汇总，按批次目录 | 适合横向找替代源 |
| `Huibq/keep-alive` | Huibq 作者仓库（含 `render_api.js` 后端） | 查 huibq 系音源的上游 |
| `lyswhut/lx-music-source` | 洛雪官方示例源 | 协议参考 |

### 1.2 用 GitHub CLI 搜索（230 上 `gh` 已认证）

```bash
# 按仓库找
gh api -X GET search/repositories -f q="洛雪音乐 音源" -f per_page=10 \
  --jq '.items[] | [.full_name,.description,.pushed_at] | @tsv'

# 按代码找（定位某音源散落在哪些仓库、哪个版本目录）
gh api -X GET search/code -f q="全豆要 lxmusic" \
  --jq '.items[0:10][] | [.repository.full_name,.path] | @tsv'
gh api -X GET search/code -f q="api.music.lerd.dpdns.org" \
  --jq '.items[0:10][] | [.repository.full_name,.path] | @tsv'
```

> 先用脚本里提取的**特征字符串**（API 域名、`@name`、`@version`、常量名）当 code search 关键词，命中率最高。

### 1.3 是不是新版？——别只看仓库 pushed_at

仓库「今天还在更新」不等于「你要的那个源更新了」。必须做两层对比：

1. **文件级对比**：`raw.githubusercontent.com/<repo>/<branch>/<path>` 拉最新版，和本地比 `@version` + `md5sum`。
   - 实测教训：`pdone` 仓库当天在更新，但 changqing/huibq/qdy/juhe/huanyin 五个源的 **MD5 完全没变**，上游自己根本没修；ikun 已挪进 `archive/`（等于下线）。
2. **域名级对比**：新版若换了 API 域名，先把新域名单独探测一遍（见 2.1），活着才有必要跑沙箱。
   - 实测：长青 1.5.0 换 `musicserver.haitangw.cc`、聚合API v2.0.0 换 `www.hhlqilongzhu.cn`（证书过期）、ikun v26 换 `c.wwwweb.top`——域名活着，但脚本仍取不到链（见 2.3）。

---

## 2. 验证可用性：三级判定，缺一不可

### 2.1 第一级：服务端 API 直连探测（最快，先做）

先用真实歌曲 ID 拼出音源脚本里的 API 地址，直接 `curl` / `node fetch` 探测。

```bash
# 有 curl 的机器（230）
curl -sSL --max-time 12 -o /dev/null -w 'http=%{http_code} size=%{size_download}\n' "$API_URL"

# 无 curl 的机器（240 容器用 Node）
docker exec musicflow node -e "fetch('$API_URL',{signal:AbortSignal.timeout(15000)}) \
  .then(async r=>console.log('http='+r.status,'size='+(await r.text()).length)) \
  .catch(e=>console.log('FAIL',e.message))"
```

同时用 `getent hosts <域名>` 查 DNS。**DNS 无法解析 = 域名已死，直接判负；** 超时要看是不是免费实例休眠（如 onrender）或本机出网问题，必要时换机器/换 UA 复核。

> 实测：huibq 的 onrender 在 230、240 都超时；juhe 在 230 超时、在 240 是 429 限流页（换浏览器 UA 也一样）——表现不同，结论都是不可用。

### 2.2 第二级：沙箱同构取链验证（核心，必做）

脚本能下载 ≠ 能在插件沙箱里注册 ≠ 能取到链。**必须**在与插件一致的沙箱里跑一遍。

关键同构点（缺一个结果就不可信）：

| 要素 | 做法 |
| --- | --- |
| `lx` 协议桩 | 直接**从 `index.js` 提取 `buildShim()` 函数源码执行**，别手写，保证与插件一致 |
| 真实 md5 | shim 里 md5 是假桩 `d41d8...`，必须替换成 `crypto.createHash('md5')`，否则需签名的源全挂 |
| 网络桥 | 注入 `__mfJsenvHttp`，用真实 `fetch`，返回 `{statusCode, headers, body}`（body 字符串会被 shim 自动 JSON.parse） |
| `setTimeout` 语义 | 用 v1.2.4+ 的 shim：回调里调 `reject` 的超时守卫**只登记不执行**；sleep/调度器照常同步压平。否则栖弦这类源会在发请求前就失败 |
| 异步注册要等待 | changqing/juhe 的 `send(inited)` 是异步的，加载后**等 3 秒**再读 `__lxState.sources`，否则误判 `sources:null` |
| 载荷格式 | `hs[0](${payload})`——payload 是**JSON.stringify 后的字符串直接拼进代码**，不要再包一层引号（曾因此把对象变成字符串导致全失败） |
| 泵微任务 | 调用 handler 后轮询 `__lxState.result` 最多 40×250ms，别只读一次 |

验证器完整模板见附录 A。跑法：

```bash
# 1. 把模板写到 230（注意模板路径按实际调整）
# 2. 上传执行
python .workbuddy/rc.py put 230 .workbuddy/lx_audit.cjs /tmp/_lx_audit.cjs
python .workbuddy/rc.py run 230 'node /tmp/_lx_audit.cjs'
```

**必备对照实验**：每批都放一个已知可用的源（如 qdy 的酷我链路）当基线。若基线也失败，说明是验证器/环境问题，不是音源问题。

### 2.3 第三级：直链可播性探测（防止「有 URL 但播不了」）

音源返回一个 http URL 不等于能播。对 URL 发 Range 请求确认是真实音频：

```js
const r = await fetch(url, {
  headers: { Range: 'bytes=0-2047', 'User-Agent': 'Mozilla/5.0' },
  signal: AbortSignal.timeout(10000),
});
const ct = r.headers.get('content-type') || '';
const cr = r.headers.get('content-range') || '';
const buf = Buffer.from(await r.arrayBuffer());
const ok = (r.status === 200 || r.status === 206)
  && (/audio|mpeg|mp3|m4a|flac|wav|octet-stream/.test(ct) || /bytes/.test(cr))
  && buf.length > 0;
```

- `206 + audio/mpeg + 2048 字节` = 真实可播。
- `404/403 text/html`、`200 application/json`（往往是错误 JSON）、`521/429` = 不可播。
- 注意**跨平台兜底**：某些源（如 qdy、栖弦）wy/kg 返回的直链实际落地在酷我域名——能播就算可用，只是来源被换掉了，要在结论里说明。

### 2.4 判定记录模板

| 音源 | 版本 | 注册平台 | 取链成功 | 可播 | API 域名状态 | 结论 |
| --- | --- | --- | --- | --- | --- | --- |
| 栖弦 Dev | 1.1.2 | wy/kw/tx/kg/mg | 5/5 | 5/5 | 正常 | ✅ 加入默认 |
| qdy | 9.3 | wy/tx/kw/kg/mg | 仅 kw | kw 可播 | 酷我域正常，其余 404/403 | ⚠️ 仅作兜底 |
| changqing | 1.3.0 | kg/tx/wy/kw/mg | 能出链 | 全 521 | 源站 521 | ❌ 剔除 |
| huibq | v1.2.0 | 五平台 | 全失败 | — | onrender 超时 | ❌ 剔除 |
| ikun | v22 | kw/wy/git | 全失败 | — | DNS 已失效 | ❌ 剔除 |
| juhe | 3 | 未注册 | — | — | init.conf 429/超时 | ❌ 剔除 |
| huanyin | v3 | tx/kw/wy/mg | 全失败 | — | DNS 已失效 | ❌ 剔除 |

---

## 3. 升级流程：把验证通过的源加入/精简默认列表

### 3.1 放置音源文件

```bash
cd /workspace/MusicFlow-plugins/plugins/lx-source
mkdir -p lx-sources/<名字>
mv lx-sources/<下载的文件>.js lx-sources/<名字>/latest.js
```

> 用 `<名字>/latest.js` 的标准目录结构，和现有源一致，将来换版本只替换这个文件。
> **必须 `git add` 该文件**，否则 `pack.sh` 打包的是工作区文件虽能带上、但新 clone 的机器上没有，且状态里会留一个未跟踪文件。

### 3.2 同步改两处默认列表

用 Python 做**字节级替换**，保留行尾（index.js 是 CRLF，plugin.json 是 LF）：

- 从 230 取原始字节流操作，别用普通文本模式写回（会把 CRLF 变 LF，导致整个文件 diff）。
- 改完立刻校验：
  ```bash
  node -e 'const p=require("./plugin.json"); console.log(p.version, p.configSchema.find(f=>f.key==="sources").default)'
  node --check index.js
  python3 -c 'print(open("index.js","rb").read().count(b"\r\n"))'
  ```

### 3.3 升版三件套（version / downloadUrl / 注释）

| 位置 | 要改的字段 |
| --- | --- |
| `index.js` manifest | `version`、`downloadUrl` 的 tag、`sources.default` 上方注释里的版本号和源数量 |
| `plugin.json` | `version`、`downloadUrl` 的 tag、`sources.default` |

`downloadUrl` 的 tag 必须是 `<id>-v<version>`，`check.mjs` 会强校验，不一致直接 fail。

---

## 4. 校验、发版与部署

### 4.1 本地校验（提交前必做）

```bash
cd /workspace/MusicFlow-plugins
node scripts/check.mjs lx-source          # 契约：version/downloadUrl/capabilities 等一致性
node scripts/gate-check.mjs lx-source      # 导入门禁（lx-source 无 complete 调用，跳过）
node --check plugins/lx-source/index.js    # 语法
bash scripts/pack.sh lx-source             # 打包
tar -tzf dist/lx-source.tar.gz | grep -E 'qixian/latest|qdy/latest'  # 确认新源进包
```

### 4.2 提交推送 → CI 自动发版

```bash
git add plugins/lx-source/index.js plugins/lx-source/plugin.json \
        plugins/lx-source/lx-sources/<名字>/latest.js
git commit -m "feat(lx-source): vX.Y.Z <说明>"
git push origin master
```

- 推 master 后 CI 自动跑 `plugin-spec` → `auto-release` → `sync-to-gitee`，全绿后自动打 tag `<id>-v<version>` 和 Release（资产 `lx-source.tar.gz`）。
- 用 `gh run list` / `gh release view <tag>` 确认结果。
- **发版工作流只对 `plugins/**` 路径变更触发**，纯 `docs/**` 文档改动不会触发发版，可放心单独提交。

### 4.3 部署到 240 的坑（重要）

- 更新插件包 ≠ 配置自动更新：外置插件升级**只刷新 manifest/version/description，不覆盖数据库里已有的 `config`**。
- 因此**已经装过 lx-source 的实例**，升级后默认列表仍是旧值，新源不会自动出现——需要在插件配置里手动加一行 `<名字>=<名字>/latest.js`，或把配置恢复默认。
- 全新安装的实例才会拿到新的 `sources.default`。

---

## 5. 踩坑速查表

| 现象 | 根因 | 解法 |
| --- | --- | --- |
| `buildShim not found` | index.js 是 CRLF，正则 `\n` 匹配不上 | 正则用 `\r?\n` |
| 整个文件都进 diff | 文本模式写回把 CRLF 变 LF | 从 git 取原始字节流，`io.open(newline="")` 读写 |
| 所有需签名源失败 | shim 的 md5 是假桩 | 替换成真实 `crypto.createHash('md5')` |
| 栖弦 0 请求、2ms 失败 | `setTimeout` 同步执行触发超时守卫 | 用 v1.2.4+ shim：reject 守卫只登记不执行 |
| 源注册出来是 `sources:null` | 异步 `send(inited)` 还没跑 | 加载后等 3 秒再读状态 |
| 取链全报 unknow error / 载荷是字符串 | payload 多包了一层引号 | `hs[0](${JSON.stringify(payload)})` 直接拼 |
| 有 URL 但播不了 | URL 是 HTML/错误 JSON/403 | 加 Range 可播性探测（2.3） |
| 老实例升级后新源不生效 | config 不被升级覆盖 | 手动加源行或恢复默认（4.3） |
| juhe 初始化失败 | 依赖外部 `init.conf`，被 429/超时挡住 | 判负，别浪费时间适配 |

---

## 附录 A：沙箱同构验证器模板

保存为 `.js`，按 2.2 的要点改 `SOURCES`、`IDS` 和候选文件路径即可复用。

```js
const fs = require('fs'), vm = require('vm'), crypto = require('crypto');
process.on('unhandledRejection', () => {}); // 音源顶层异步抛错不中断整批

const BASE = '/workspace/MusicFlow-plugins/plugins/lx-source';
const PLUGIN = fs.readFileSync(BASE + '/index.js', 'utf8');
// 1. 从 index.js 提取 buildShim（CRLF 兼容）
const m = PLUGIN.match(/function buildShim\(\)\s*\{[\s\S]*?\r?\n    \}\r?\n    const SHIM = buildShim\(\);/);
let SHIM = eval('(' + m[0].replace(/\r?\n    const SHIM = buildShim\(\);$/, '') + ')')();
// 2. 真实 md5 替换假桩
SHIM = SHIM.replace(
  "crypto:{ md5:function(){return 'd41d8cd98f00b204e9800998ecf8427e';}",
  "crypto:{ md5:function(s){return __md5(s);}"
);

const SOURCES = ['qixian', 'qdy'];            // 待测源目录名
const FILES = { qixian: BASE+'/lx-sources/qixian/latest.js', qdy: BASE+'/lx-sources/qdy/latest.js' };
const IDS = { wy:'1330348068', kw:'26445261', tx:'0004jPDk2eB2dt',
              kg:'10E80D97AE5DBF6F13108C3C7FDFDA9B', mg:'600902000009222989' };

function mkCtx() {
  const ctx = vm.createContext({});
  ctx.__md5 = s => crypto.createHash('md5').update(String(s)).digest('hex');
  ctx.__mfJsenvHttp = async (url, opt) => {
    opt = opt || {};
    try {
      const init = { method: opt.method||'GET', headers: opt.headers||{} };
      if (opt.body && ['POST','PUT'].includes(init.method)) init.body = opt.body;
      const r = await fetch(url, { ...init, signal: AbortSignal.timeout(9000) });
      return { statusCode:r.status, headers:Object.fromEntries(r.headers.entries()),
               cookies:[], body:Buffer.from(await r.arrayBuffer()).toString('utf8') };
    } catch(e) { return { statusCode:0, headers:{}, cookies:[], body:'' }; }
  };
  vm.runInContext(SHIM, ctx);
  return ctx;
}

const PROBE = "(function(){try{return JSON.stringify({s:globalThis.__lxState.sources?Object.keys(globalThis.__lxState.sources):null," +
  "info:globalThis.__lxState.sources?Object.fromEntries(Object.entries(globalThis.__lxState.sources).map(function(kv){return [kv[0],{actions:(kv[1]&&kv[1].actions)||[]}]})):{}});}catch(e){return JSON.stringify({err:String(e&&e.message||e)});}})()";

async function callUrl(ctx, plat, id) {
  const payload = JSON.stringify({ action:'musicUrl', source:plat,
    info:{ type:'320k', musicInfo:{ source:plat, songid:id, songmid:id, id:id, mid:id, hash:id } } });
  vm.runInContext(
    "(function(){globalThis.__lxState.result=null;})();" +
    "(async function(){var hs=(globalThis.__lxState.handlers||{}).request||[];" +
    "if(!hs.length){globalThis.__lxState.result={ok:false,error:'no handler'};return;}" +
    "try{var v=await hs[0](" + payload + ");globalThis.__lxState.result={ok:true,value:v};}" +
    "catch(e){globalThis.__lxState.result={ok:false,error:String(e&&e.message||e)};}})();", ctx);
  for (let i=0;i<40 && !ctx.__lxState.result;i++) await new Promise(r=>setTimeout(r,250));
  return ctx.__lxState.result;
}
function extractUrl(v) {
  if (!v) return null;
  if (typeof v === 'string') return /^https?:\/\//.test(v) ? v : null;
  if (Array.isArray(v)) return extractUrl(v[0]);
  if (typeof v === 'object') {
    for (const k of ['url','playUrl','play_url','link','src'])
      if (typeof v[k]==='string' && /^https?:\/\//.test(v[k])) return v[k];
    for (const k of ['data','result','musicInfo','info'])
      if (v[k] && typeof v[k]==='object') { const u=extractUrl(v[k]); if (u) return u; }
  }
  return null;
}
async function probeAudio(url) {
  if (!url) return { ok:false };
  try {
    const r = await fetch(url, { headers:{Range:'bytes=0-2047','User-Agent':'Mozilla/5.0'}, signal:AbortSignal.timeout(10000) });
    const ct = r.headers.get('content-type')||'', cr = r.headers.get('content-range')||'';
    const buf = Buffer.from(await r.arrayBuffer());
    return { ok:(r.status===200||r.status===206) &&
      (/audio|mpeg|mp3|m4a|flac|wav|octet-stream/.test(ct)||/bytes/.test(cr)) && buf.length>0,
      status:r.status, ct, bytes:buf.length };
  } catch(e) { return { ok:false, why:String(e&&e.message||e).slice(0,80) }; }
}

(async () => {
  for (const name of SOURCES) {
    const ctx = mkCtx();
    try { vm.runInContext(fs.readFileSync(FILES[name],'utf8'), ctx, {timeout:15000}); } catch(e) {}
    await new Promise(r=>setTimeout(r,3000)); // 等异步 inited
    let reg; try { reg = JSON.parse(vm.runInContext(PROBE, ctx)); } catch(e) { reg={}; }
    const plats = (reg.s||[]).filter(p=>((reg.info[p]||{}).actions||[]).includes('musicUrl'));
    const results = [];
    for (const plat of plats) {
      if (!IDS[plat]) continue;
      let r; try { r = await callUrl(ctx, plat, IDS[plat]); } catch(e) { r={ok:false,error:String(e)}; }
      const url = r&&r.ok ? extractUrl(r.value) : null;
      const audio = url ? await probeAudio(url) : {ok:false};
      results.push({ plat, ok:!!(url&&audio.ok), status:audio.status, ct:audio.ct,
                     url:url?url.slice(0,95):null, err:r&&r.error?String(r.error).slice(0,80):null });
    }
    console.log(JSON.stringify({ name, sources:reg.s, okCount:results.filter(x=>x.ok).length, results }));
  }
})().catch(e=>{ console.error('FATAL',e); process.exit(1); });
```

---

## 附录 B：本次实操结论存档（2026-12-14）

- **审计范围**：原 6 个内置音源 + 栖弦 + GitHub 上 6 个候选新版。
- **结论**：原 6 个里 5 个服务端已死（DNS 失效 / 超时 / 521 / 429），GitHub 上游和活跃合集均无真正修复的新版；仅 qdy 酷我链路可用，栖弦 5/5 平台全可播。
- **动作**：v1.2.5 加入栖弦 → v1.2.6 默认列表精简为 `qixian + qdy`（栖弦主、qdy 兜底），失效源文件保留在 `lx-sources/` 供手动加回。
- **验证**：230 与 240 容器双重探测，结论一致；沙箱取链 + Range 可播性验证；qdy 作对照基线全程通过。

## 配置项顺序(v1.2.10 起)

配置弹窗从上到下固定为「订阅 → 兜底 → 本地源/音质 → 加载规模 → 网络 → 回退」:

| 顺序 | key | 说明 |
| --- | --- | --- |
| 1 | `subscriptionUrl` | 订阅地址(默认 `pdone/lx-music-source`)，解析全部 `latest.js` |
| 2 | `subscriptionTtlHours` | 订阅解析缓存，默认 24h(每天刷新) |
| 3 | `sources` | 额外音源(兜底)，默认 5 个本地源(qixian/dialen/hyw/molan/qdy)，与订阅按名去重后追加 |
| 4 | `sourceDir` | 本地音源根目录 |
| 5 | `quality` | 音质档位，默认 `320k + flac + flac24bit` |
| 6 | `sourcePreference` | 平台优先顺序 |
| 7 | `maxSources` | 最多加载几个，0=不限 |
| 8 | `concurrency` | 并发加载数 |
| 9 | `cacheTtlHours` | 脚本缓存有效期 |
| 10 | `timeoutMs` | 单次网络超时 |
| 11 | `fallbackOnError` | 报错回退 |
| 12 | `fallbackOnEmpty` | 空结果回退 |

要点:

- 不要把订阅清单硬编码进 `sources` —— 上游新增音源时默认值不会跟着变，会出现「只显示 10 个」的假象。兜底只放本地/订阅里没有的源。
- 所有字段带 `group: "backend"`，前端统一渲染在「后端配置」分组内，顺序即上表顺序。
- 订阅回显表格由主程序 `GET /v1/plugins/:id/subscription` 提供，可用音源排前面，全部行展示。
- v1.2.11 起兜底默认 5 个本地源；其中 hyw/qdy 订阅里也有，`effectiveSources()` 按名称去重，不会重复加载。
