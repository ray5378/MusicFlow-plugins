# lx-source (v1.2.15, pure stream resolver)

> **v1.2.15**: 「多选音质，从高到低」补齐最后一环——**档位不符不算命中**。v1.2.14 已经按 `flac24bit → flac → 320k → 128k` 逐档索取，但真机数据打脸：洛雪**多数源无视 `type`**，请求 flac 照样回 `.mp3`，旧逻辑把它当命中就返回，于是「洗版要无损」仍然永远拿 320k（实测 v1.2.14 与 v1.2.13 无损命中率无差别）。现在请求无损档（flac/flac24bit）拿到有损链时只记作**兜底**，继续往下降找真无损，全部档位都不匹配才回落到那条有损链（可播优先）。新增配置「无损档严格匹配」（`losslessStrict`，默认开）；日志打 `档位降级 flac24bit 只拿到 lossy(源未按 type 返链),继续下一档 flac` / `取链命中 档位=flac(实际 lossless,第 2/3 档,1234ms)` / `档位均无匹配质量,回落 flac 的 lossy 链(优先保证可播)`，每一跳都可追溯。
>
> **v1.2.14**: 音质「多选题按高到低逐个索取」。洛雪 `musicUrl` 的 `type` 是**单值**参数，旧实现只取配置列表第一个（`q[0]`），而默认列表首位是 `320k`——**本插件从来没要过 flac**。240 真机三个洗版 job 共 1500 首一首没成，分布里 `lx-source/*/BELOW_BAR`（质量档位 192/320 低于门槛 lossless）占它全部候选的绝大多数，就是这个原因。改为 `flac24bit → flac → 320k → 128k` 逐档索取，并优先按源脚本声明的 `qualitys` 裁剪（声明了就只在声明集里要，不白等超时）。新增配置「单源降档预算(毫秒)」(默认 8000)：超预算就不再往下降，直接换下一个音源（核心单源候选预算只有 30s）。
>
> **v1.2.13**: 命中后**先校验直链**（Range 取前 2KB，默认 2.5s 超时）。洛雪源脚本「换到 URL」不等于「这个 URL 能播」：changqing 这类站点在签名失效/风控时照样返回地址，真去取是 HTTP 521 或 HTML，旧逻辑把它当命中交给核心，核心一探即判死、整曲落 `No playable stream`，后面十几个源一次都没试。现在死链记一枚 trace（`源名(死链 HTTP 521)`）后立刻换下一个源；死链也不再写进直链缓存。对应两个配置项：「取链后校验直链可用」（默认开）、「直链校验超时(毫秒)」（默认 2500）。
>
> **v1.2.12**: 取链改「并发轮切 + 命中即返回」。旧实现串行试 20 个源(单源最长 15s),只要前面几个慢/空就必然撞上核心的 `candidate source timeout`;现在按「并发加载音源数」起 worker 池、任一源拿到直链立即返回,并按歌曲平台 key(wy/kg/kw/tx/mg)先过滤音源(不匹配的平台不再白等超时),日志打出「命中源 / 单源耗时 / 第几个 / 累计耗时」。音源加载同样由串行改为并发。
>
> **v1.2.11**: 「额外音源(兜底)」默认填入 5 个本地手填源 (qixian / dialen / hyw / molan / qdy)，追加在订阅解析结果之后；与订阅同名的源按名称去重，不会重复加载。
>
> **v1.2.10**: 配置项按「订阅 → 兜底 → 本地源/音质 → 加载规模 → 网络 → 回退」重排，「订阅地址」置顶；订阅解析出的**全部**音源自动生效（不再硬编码 10 条），「额外音源(兜底)」默认留空，仅在订阅解析失败或补本地源时填写。
>
> **v1.2.9**: 新增「订阅地址」配置。填 GitHub 仓库地址后自动解析 README 中的 `latest.js` 音源列表，前端单独回显解析结果与每个音源能否使用；`subscriptionTtlHours=24` 每天刷新。原音源列表保留作兜底。

> **v1.2.2**: 音源脚本随 tarball 分发（files/lx-sources/）——修复市场重装后音源全失的问题
>
> **v1.2.1**: 默认列表收敛为 6 个实测可注册音源（sixyin/flower/grass/lx 在沙箱内无法注册源，已移出默认；脚本保留可手动启用）
>
> **v1.2.0**: 内置音源脚本（lx-sources/，安装即用）；
> 音质默认 320k + flac + flac24bit。音源脚本版权归原作者，请自行评估使用风险。

Inlines LX Music source scripts into the MusicFlow QuickJS sandbox and
resolves playable URLs **by the song's platform ID** via the LX musicUrl
action, with automatic multi-source rotation. Consumed by the core
stream-fallback: when the owning provider (go-music-dl etc.) fails on every
platform, the core calls `resolveStream(config, song)` with the song's
`sourceData` (native platform IDs) - no search involved.

## Why no search

The LX official protocol defines only `musicUrl` (online sources) /
`musicUrl+lyric+pic` (local). There is no `musicSearch` action - search was
never part of the LX ecosystem (measured search self-answer rate: 0/12).
This plugin therefore declares only the `stream` capability; search,
playlists, recommendations, lyrics and covers belong to go-music-dl and
friends.

## Highlights

- No LX client, no LX server, no external baseUrl required.
- Single audited network exit: source scripts reach the network only through
  the host-injected jsenv HTTP bridge (requires backend >= v4.0.74).
- Source-level auto fallback: sources are raced concurrently (`concurrency`
  workers). A source only wins once its URL passes a 2KB range probe
  (`verifyResolvedUrl`); dead links (4xx/5xx, HTML, empty body) are traced and
  the next source is tried immediately. Winning source and latency are logged.
- Verified live (2026-10): kuwo (qdy source) and netease (tongyi/xinghai,
  flac capable) resolve real playable URLs by ID; qq/kugou/migu upstreams
  are currently dead and simply fail over.
- musicInfo carries the LX platform key (`source`: wy/kg/kw/tx/mg) as
  required by aggregate sources (tongyi/xinghai read it to route upstream).

## Config

- `subscriptionUrl` - GitHub repo or README URL; every `latest.js` in its
  README becomes a source automatically, refreshed every `subscriptionTtlHours`
  (default 24h = daily).
- `sources` - extra/fallback rows (URL or local file name). Ships 5 local
  fallbacks by default (qixian / dialen / hyw / molan / qdy), appended after the
  subscription list and de-duplicated by name. Clear it to use the subscription
  list only. (URL or local file name); the legacy
  semicolon-separated format is still accepted.
- `sourceDir` - root dir for local `.js` sources (default `lx-sources`).
- `quality` - preferred quality tier when fetching a playable URL.
- `sourcePreference` - one LX platform key per row (`wy/kg/kw/tx/mg`);
  earlier rows are tried first. Unlisted platforms are tried last. Sets the
  source rotation order once the sources are loaded. Empty = source list
  order.
- `concurrency` - how many sources load in parallel during
  resolve/self-check (1-8).
- `cacheTtlHours` - how long a downloaded source script stays cached
  (0 = never expire).
- `timeoutMs` - per-fetch network timeout in ms.
- `maxSources` - 0 = load every row; >0 caps how many scripts load.
- `fallbackOnError` / `fallbackOnEmpty` - auto-switch to the next working
  source on error / empty result.

## Warning

This plugin executes third-party scripts inside your MusicFlow server
process. It ships no sources. Add only sources you trust and keep it
LAN-only. Disabled by default.
