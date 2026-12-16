// ============================================================================
//  MusicFlow 官方外置插件：go-music-dl 全网聚合 (source + lyrics + cover)
//  v1.5.0 — 新增 sortOrder 首页排序、合并 recommendPlaylist 插件
//  修复：CI 自动发版 workflow SIGPIPE 问题
// ----------------------------------------------------------------------------
//  三合一插件:源(搜索/推荐/歌单/流) + 歌词 + 封面,全部走同一台 go-music-dl 服务,
//  共用同一份 baseUrl 配置。
//
//  沙箱契约(QuickJS VM 内运行,拿不到 Node 能力):
//    - 纯 JS 脚本,无 import/require/export;把 { manifest, create(host) } 赋给
//      globalThis.__mfPlugin;
//    - 网络一律走 host.http(url, { timeout }) —— 自带超时,无需 AbortController;
//    - 可用 JSON / URL / URLSearchParams(沙箱已注入兼容层) / 标准 JS;
//    - host.config 每次调用前刷新为最新插件配置,调用时实时读取;
//    - 权限:只有 manifest.permissions 声明的能力(此处 net)可用。
// ============================================================================

// 「关闭首页推荐」哨兵值:configSchema 里「首页推荐平台」(recommendPlatforms)下拉的第一项。
// 与任何真实平台 id 都不冲突;勾选后本插件退出首页「平台精选」(见 recommend())。
const RECOMMEND_OFF = "__off__";
/** 仅当配置数组显式含 RECOMMEND_OFF 才算关闭;
 *  未配置 / 空数组 / 非数组一律视为「未关闭」(保持历史语义:不过滤 = 全平台)。 */
function isRecommendOff(config) {
  const v = config && config.recommendPlatforms;
  return Array.isArray(v) && v.indexOf(RECOMMEND_OFF) !== -1;
}

globalThis.__mfPlugin = { manifest: {
    id: "go-music-dl",
    name: "go-music-dl 全网聚合",
    version: "1.7.1",
    type: "source",
    schedules: true,
    description:
      "三合一官方外置插件:通过局域网已部署的 go-music-dl 服务搜索全网音乐、获取推荐歌单、流式播放,并为在线歌曲提供 LRC 歌词与封面。搜索(歌曲 / 歌单 / 专辑)统一按「搜索平台」配置取源(调用方指定 → 配置 sources → 国内快速默认,国内优先 ≤5 平台),避免全平台搜索(含外网)超时。配置后台用户名/密码后,插件会每日自动登录,并把各平台「我的私人歌单」(网易云 / QQ / 酷狗 / 汽水)作为**持久歌单**同步到本地(不轮转、不被清理;经 manifest.longRunning 声明长耗时预算,单次任务即可全量同步(窗口并行拉取提速;配合主项目 v1.7.47 软看门狗批量任务无墙钟,无限歌单/封面/歌词一次跑完;歌单带**平台标签**,前端显示对应平台徽标)。支持关键词搜索自动入库:配置关键词后每日自动搜索所有平台匹配歌单并入库(已入库自动跳过)。源 / 歌词 / 封面共用同一份服务地址配置。运行于 QuickJS 沙箱。另提供 inspectSong 音质预探:仅发一次轻量 Range 探测、不下载整首,返回歌曲真实体积与真实码率,取不到可播地址返回 valid=false,任何异常一律返回 null(调用方优雅降级)。",
    capabilities: [
      "search",
      "playlistSearch",
      "songSearch",
      "albumSearch",
      "recommend",
      "playlistSongs",
      "stream",
      "webRotation",
      "lyricProvider",
      "coverProvider",
      "recommendPlaylist",
    ],
    platforms: [
      "netease", "qq", "kugou", "kuwo", "migu", "qianqian",
      "soda", "fivesing", "jamendo", "joox", "bilibili", "apple",
    ],
    recommendPrefix: "gmdl://recommend/",
    // 关闭首页推荐判定:核心 GET /v1/recommend 命中该声明时同步返回
    // { channels: [], disabled: true }(不进入 pending 轮询,不显示「后台准备中」占位)。
    recommendDisabledWhen: { key: "recommendPlatforms", values: ["__off__"] },
    platformLabels: {
      netease: "网易云", qq: "QQ 音乐", kugou: "酷狗", kuwo: "酷我",
      migu: "咪咕", qianqian: "千千", soda: "汽水", fivesing: "5sing",
      jamendo: "Jamendo", joox: "JOOX", bilibili: "Bilibili", apple: "Apple Music"
    },
    sourcePreference: ["netease", "kuwo", "kugou", "qq"],
    defaultEnabled: false,
    minAppVersion: "1.7.39", // longRunning 方法级长耗时预算需 1.7.39 沙箱
    // 方法级长耗时预算(毫秒):拉平台歌单/外网操作极慢,声明后沙箱按此预算而非默认 15s。
    // runDailyJob:全量同步私人歌单(上限 10 分钟,配合窗口并行拉取);playlistSongs:浏览远程歌单(60s);
    // v1.6.7 起歌单/专辑搜索与歌曲搜索同走 pickSearchSources(≤5),不再是全部平台;
    // searchPlaylists:歌单搜索(30s 兜底);searchAlbums:专辑搜索(30s);searchSongs:歌曲搜索 15s。
    // recommend:首页「平台精选」实时拉取 + 酷狗预热重试,默认定 15s 不够,给 60s 兜底。
    longRunning: { runDailyJob: 600000, playlistSongs: 60000, searchPlaylists: 30000, searchAlbums: 30000, searchSongs: 15000, recommend: 60000 },
    permissions: ["net", "storage", "songs:read", "songs:write", "playlists:read", "playlists:write"],
    author: "ray5378",
    homepage: "https://github.com/ray5378/MusicFlow-plugins",
    downloadUrl: "https://github.com/ray5378/MusicFlow-plugins/releases/download/go-music-dl-v1.7.1/go-music-dl.tar.gz",
    configSchema: [
      { key: "baseUrl", label: "服务地址", group: "backend", type: "url", required: true, help: "填写你在局域网部署的 go-music-dl 网页服务地址(源 / 歌词 / 封面共用)" },
      { key: "username", label: "登录用户名", group: "backend", type: "text", help: "go-music-dl 网页后台登录用户名。留空则不登录,仅拉公开推荐歌单;填写后插件会登录并同步各平台「我的歌单」" },
      { key: "password", label: "登录密码", group: "backend", type: "password", help: "go-music-dl 网页后台登录密码(经系统代理/直连发送,仅存于插件配置,不对外暴露)" },
      { key: "importMyPlaylists", label: "同步我的私人歌单", group: "backend", type: "switch", default: true, help: "开启后,插件每日自动登录并分批滚动同步各平台「我的歌单」(网易云 / QQ / 酷狗 / 汽水)为**持久本地歌单**:不轮转、不被清理;每次同步一个批次(沙箱 15s 配额内),进度持久化、跨日推进直至全部覆盖,歌单内歌曲自动刷新为可播条目(本地缺失的交由后台自动补全);关闭则只同步公开推荐" },
      { key: "sources", label: "搜索平台", group: "backend", type: "multiselect", help: "歌曲 / 歌单 / 专辑搜索与匹配时使用的平台(未配置则默认国内 4 平台)。每次搜索自动按国内优先重排并最多取 5 个——避免全平台搜索(含 bilibili/JOOX/Apple 等外网)单次超时。上游会等齐全部源才返回,单个慢源会拖垮整次搜索,取消勾选即可停用该源。", options: [
        { value: "netease", label: "网易云" },
        { value: "qq", label: "QQ 音乐" },
        { value: "kugou", label: "酷狗" },
        { value: "kuwo", label: "酷我" },
        { value: "migu", label: "咪咕" },
        { value: "qianqian", label: "千千" },
        { value: "soda", label: "汽水" },
        { value: "fivesing", label: "5sing" },
        { value: "jamendo", label: "Jamendo" },
        { value: "joox", label: "JOOX" },
        { value: "bilibili", label: "Bilibili" },
        { value: "apple", label: "Apple Music" },
      ] },
      { key: "webSongsMode", label: "web 歌曲", group: "backend", type: "radio", options: [
        { label: "永不过期", value: "keep" },
        { label: "定期清理", value: "rotate" },
      ] },
      { key: "webSongsRetentionDays", label: "保留天数", group: "backend", type: "number", help: "超过该天数且不再被任何歌单/收藏引用的在线歌曲会被自动清理(含封面);仍在歌单或收藏中的不受影响。保留 0 天 = 下架即清。" },
      { key: "recommendPlatforms", label: "首页推荐平台", group: "recommend", type: "multiselect", help: "选择在首页「平台精选」中显示哪些平台的歌单,未选中的平台不会出现在首页。一项都不选 = 显示全部平台。**勾选第一项「关闭首页推荐」即让本插件完全不参与首页推荐**(不再请求上游服务,首页不再出现本插件的推荐分区);该项优先级最高,勾了它其它平台勾选项都不再生效。", options: [
        { value: "__off__", label: "关闭首页推荐" },
        { value: "netease", label: "网易云" },
        { value: "qq", label: "QQ 音乐" },
        { value: "kugou", label: "酷狗" },
        { value: "kuwo", label: "酷我" },
        { value: "migu", label: "咪咕" },
        { value: "qianqian", label: "千千" },
        { value: "soda", label: "汽水" },
        { value: "fivesing", label: "5sing" },
        { value: "jamendo", label: "Jamendo" },
        { value: "joox", label: "JOOX" },
        { value: "bilibili", label: "Bilibili" },
        { value: "apple", label: "Apple Music" },
      ] },
      { key: "homeCount", label: "平台首页歌单数", group: "recommend", type: "number", help: "首页「平台精选」每个平台展示的歌单数量(1~50,默认 6)。所有平台取同一个值。" },
      { key: "sortOrder", label: "首页显示顺序", group: "recommend", type: "number", default: 10, help: "go-music-dl 本身在首页的显示顺序,数值越小越靠前。其他推荐歌单插件(QQ/酷狗/网易云榜单)各自有自己的排序值(1~100,默认 10)。排序由后端统一聚合处理,不再依赖 go-music-dl 内部合并。" },
      { key: "keywords", label: "搜索关键词", group: "keyword", type: "text", default: "抖音\n热门\n民谣\n经典", help: "每行一个关键词,插件每天自动搜索所有平台匹配的歌单并入库,已入库的自动跳过,不会重复导入" },
      { key: "keywordSearchPlatforms", label: "关键词搜索选择平台", group: "keyword", type: "multiselect", help: "选择「搜索关键词」功能搜索哪些平台的歌单,未选中的平台不会被搜索。留空则跟随「搜索平台」配置(默认国内 4 平台)。", options: [
        { value: "netease", label: "网易云" },
        { value: "qq", label: "QQ 音乐" },
        { value: "kugou", label: "酷狗" },
        { value: "kuwo", label: "酷我" },
        { value: "migu", label: "咪咕" },
        { value: "qianqian", label: "千千" },
        { value: "soda", label: "汽水" },
        { value: "fivesing", label: "5sing" },
        { value: "jamendo", label: "Jamendo" },
        { value: "joox", label: "JOOX" },
        { value: "bilibili", label: "Bilibili" },
        { value: "apple", label: "Apple Music" },
      ] },
      { key: "minSongs", label: "歌单最少歌曲数", group: "keyword", type: "number", default: 30, help: "歌单歌曲数量大于此值才保留入库,避免导入空歌单" },
      { key: "filterPlatforms", label: "歌单筛选平台", group: "frontend", type: "multiselect", help: "选择在歌单页「筛选歌单」下拉中显示哪些平台,未选中的平台不会出现在筛选列表。默认全选。", options: [
        { value: "netease", label: "网易云" },
        { value: "qq", label: "QQ 音乐" },
        { value: "kugou", label: "酷狗" },
        { value: "kuwo", label: "酷我" },
        { value: "migu", label: "咪咕" },
        { value: "qianqian", label: "千千" },
        { value: "soda", label: "汽水" },
        { value: "fivesing", label: "5sing" },
        { value: "jamendo", label: "Jamendo" },
        { value: "joox", label: "JOOX" },
        { value: "bilibili", label: "Bilibili" },
        { value: "apple", label: "Apple Music" },
      ] },
    ],
  
    documentation: "### 功能介绍\n全网音乐源聚合插件（go-music-dl 三合一）：在线搜索、每日推荐歌单、远程歌单拉取、音频流播放，并为在线歌曲提供 LRC 歌词与封面。源 / 歌词 / 封面三项能力合并为单个插件，共用一份服务地址配置。\n\n### 处理逻辑\n1. 核心按能力遍历启用插件：搜索走 `search`、每日推荐走 `recommend`、远程歌单走 `playlistSongs`、播放走 `stream`（`streamUrl` 构造可播地址）、歌词走 `lyricProvider`、封面走 `coverProvider`；\n2. 所有能力基于 `host.config` 里的 baseUrl 指向局域网部署的 go-music-dl 服务，由该服务完成各平台（QQ / 网易 / 酷狗 / 咪咕等）的聚合抓取与解密；\n3. 在线歌曲的过期清理（`webRotation` 能力）由核心定时器调度，按保留天数回收不再被引用的 web 歌曲与封面。\n\n### 音质预探(inspectSong)\n`inspectSong(config, song)` 向服务的 `/music/inspect` 发起一次轻量探测(仅 Range: bytes=0-1,不下载整首),返回 { valid, url, bytes, bitrateKbps }:bytes 由服务端返回的真实体积(如 2.0 MB)换算,bitrateKbps 为真实码率(如 128 kbps);取不到可播地址时返回 { valid: false },网络失败 / 非 200 / JSON 解析失败等任何异常一律返回 null(调用方优雅降级;本方法非 capability,不新增能力声明)。\n\n### 沙箱说明\n本插件运行在 QuickJS 虚拟机内(方案 B 沙箱):代码拿不到 Node 的任何能力,网络只能通过 `host.http`(自带超时),配置经 `host.config` 实时读取;`permissions` 声明了 `net` / `storage` / `songs:read` / `songs:write` / `playlists:write`。\n\n## 配置\n- `baseUrl`（必填）：go-music-dl 网页服务地址，如 `http://192.168.1.10:18080`；\n- `sources`：搜索平台多选（默认全部）；\n- `webSongsMode` / `webSongsRetentionDays`：web 歌曲保留策略与清理天数；\n- `homeCount`：首页「平台精选」每个平台展示的歌单数（1~50，默认 6，所有平台相同）；\n- 启用后可在插件页「测试连接」验证服务可达。\n\n### 我的私人歌单（路径 B：持久、不轮转）\n配置 `username` / `password`（go-music-dl 网页后台登录凭据）并开启 `同步我的私人歌单` 后，插件会**每日自动登录**，把各平台「我的歌单」（仅网易云 / QQ / 酷狗 / 汽水，酷我 / 咪咕不支持）作为**持久本地歌单**同步（固定 id `pl-gmdl-mine-<平台>-<歌单id>`，不参与每日轮转清理）。\n\nv1.2.9 起，插件通过 manifest `longRunning` 声明 `runDailyJob`（240s）与 `playlistSongs`（60s）的长耗时预算（需后端 ≥ 1.7.39），配合后端**异步任务通道**，**一次「手动刷新」即可全量同步**全部私人歌单（约 1~2 分钟），不再受沙箱 15s 配额限制需分批多次触发；进度持久化游标仍保留（防中断续传）。歌单内歌曲刷新策略：优先匹配本地曲库（含本地曲库池 O(1) 匹配），未命中的写入外部占位条目，由后端在 upsert 后自动触发的后台 auto-match（主进程、不受 15s 限制）继续补全为可播条目。手动刷新：`POST /rest/api/v1/recommend/refresh` 传 `{\"pluginId\":\"go-music-dl\"}`（异步启动，前端轮询 `GET /rest/api/v1/plugins/go-music-dl/job` 查进度）。\n\n### 健康自检\n实现了可选  钩子：检查 baseUrl 是否配置并探测服务可达性。插件管理页的「健康检查」会对已实现自检的插件主动 ping（结果缓存 60s）。",
    i18n: {
  "en": {
    "name": "go-music-dl All-in-One (Aggregator)",
    "description": "An official all-in-one plugin: through a go-music-dl service deployed on your LAN it searches all-network music, fetches recommended playlists, streams playback, and provides LRC lyrics and covers for online songs. Search (songs / playlists / albums) all take their platforms from the \"Search platforms\" setting (caller-specified → config sources → fast domestic defaults, domestic-first up to 5 platforms). After configuring backend username/password, the plugin logs in automatically every day and syncs each platform \"My Playlists\" (Netease / QQ / Kugou / Soda) as persistent playlists to the local library (never rotated, never cleaned; via manifest.longRunning + the main project 1.7.47 soft watchdog, batch jobs have no wall-clock limit — unlimited playlists/covers/lyrics run in one pass, with windowed parallel fetching for speed (3-way concurrency; paired with the main project 1.7.48 batch job rate limit, CPU usage stays smooth); playlists carry a platform label and the frontend shows the matching platform badge). Also supports automatic import from keyword search: once keywords are configured, it searches matching playlists across all platforms daily and imports them (already-imported ones are skipped automatically). Runs in the QuickJS sandbox. It also provides inspectSong, an audio-quality probe: a single lightweight Range request (never downloading the whole track) that returns the song's real size and real bitrate; it returns valid=false when no playable URL is available and always returns null on any error (callers degrade gracefully).",
    "platformLabels": {
      "netease": "Netease Cloud Music",
      "qq": "QQ Music",
      "kugou": "Kugou",
      "kuwo": "Kuwo",
      "migu": "Migu",
      "qianqian": "Qianqian",
      "soda": "Soda",
      "fivesing": "5sing",
      "jamendo": "Jamendo",
      "joox": "JOOX",
      "bilibili": "Bilibili",
      "apple": "Apple Music"
    },
    "groups": {
      "recommend": "Recommend",
      "schedule": "Scheduling",
      "backend": "Backend",
      "keyword": "Keyword Search",
      "frontend": "Frontend"
    },
    "fields": {
      "baseUrl": {
        "label": "Service address",
        "help": "Enter the web service address of go-music-dl deployed on your LAN (shared by source / lyrics / cover)"
      },
      "username": {
        "label": "Login username",
        "help": "go-music-dl web backend login username. Leave empty to skip login and only sync public recommended playlists; when filled, the plugin logs in automatically every day and syncs each platform \"My Playlists\""
      },
      "password": {
        "label": "Login password",
        "help": "go-music-dl web backend login password (sent via system proxy/direct, stored only in plugin config, never exposed)"
      },
      "importMyPlaylists": {
        "label": "Sync my private playlists",
        "help": "When on, the plugin logs in automatically every day and incrementally syncs each platform \"My Playlists\" (Netease / QQ / Kugou / Soda) as persistent local playlists: never rotated, never cleaned; one batch per sync (within the sandbox 15s quota), progress persisted and resumed across days until everything is covered, and tracks within playlists are automatically refreshed into playable entries (missing local tracks backfilled in the background); when off, only public recommendations are synced."
      },
      "sources": {
        "label": "Search platforms",
        "help": "Platforms used for song / playlist / album search and matching (defaults to the top 4 domestic platforms if unset). Every search is auto-reordered domestic-first and capped at 5 platforms: the upstream service waits for every source before responding, so one slow source times out the whole search — uncheck a platform here to disable it.",
        "options": {
          "netease": "Netease Cloud Music",
          "qq": "QQ Music",
          "kugou": "Kugou",
          "kuwo": "Kuwo",
          "migu": "Migu",
          "qianqian": "Qianqian",
          "soda": "Soda",
          "fivesing": "5sing",
          "jamendo": "Jamendo",
          "joox": "JOOX",
          "bilibili": "Bilibili",
          "apple": "Apple Music"
        }
      },
      "webSongsMode": {
        "label": "Web songs",
        "options": {
          "keep": "Never expire",
          "rotate": "Periodic cleanup"
        }
      },
      "webSongsRetentionDays": {
        "label": "Retention days",
        "help": "Online songs (and their covers) older than this many days that are no longer referenced by any playlist/favorite are auto-cleaned; those still in playlists or favorites are unaffected. 0 days = remove as soon as taken offline."
      },
      "recommendPlatforms": {
        "label": "Home recommend platforms",
        "help": "Choose which platform playlists appear in the \"Platform Picks\" section on the home page; unselected platforms will not appear. Selecting nothing shows all platforms. The first option, \"Disable home recommendations\", takes the plugin out of the home page entirely (no upstream request is made) and overrides any platform selection.",
        "options": {
          "__off__": "Disable home recommendations",
          "netease": "Netease Cloud Music",
          "qq": "QQ Music",
          "kugou": "Kugou",
          "kuwo": "Kuwo",
          "migu": "Migu",
          "qianqian": "Qianqian",
          "soda": "Soda",
          "fivesing": "5sing",
          "jamendo": "Jamendo",
          "joox": "JOOX",
          "bilibili": "Bilibili",
          "apple": "Apple Music"
        }
      },
      "homeCount": {
        "label": "Platform home playlists",
        "help": "Number of playlists shown per platform in the \"Platform Picks\" section on the home page (1~50, default 6). The same value is used for all platforms."
      },
      "includeRecommendPlaylists": {
        "label": "Include other recommended playlists",
        "help": "When on, the \"Platform Picks\" section on the home page also includes content from other recommend playlist plugins (e.g. QQ/Kugou/Netease charts)."
      },
      "sortOrder": {
        "label": "Home display order",
        "help": "go-music-dl display order on the home page; lower value sorts first. Other recommend playlist plugins (QQ/Kugou/Netease charts) have their own sort value (1~100, default 10)."
      },
      "sortBySortOrder": {
        "label": "Sort by sort order",
        "help": "When on, all platform sections are arranged by each plugin configured \"Home display order\"; when off, they are arranged by plugin registration order."
      },
      "keywords": {
        "label": "Search keywords",
        "help": "One keyword per line. The plugin searches matching playlists across all platforms every day and imports them; already-imported ones are skipped automatically to avoid duplicate imports."
      },
      "keywordSearchPlatforms": {
        "label": "Platforms for keyword search",
        "help": "Choose which platforms the \"Search keywords\" feature searches for playlists; unselected platforms are not searched. Empty = follow the \"Search platforms\" setting (top 4 domestic platforms by default).",
        "options": {
          "netease": "Netease Cloud Music",
          "qq": "QQ Music",
          "kugou": "Kugou",
          "kuwo": "Kuwo",
          "migu": "Migu",
          "qianqian": "Qianqian",
          "soda": "Soda",
          "fivesing": "5sing",
          "jamendo": "Jamendo",
          "joox": "JOOX",
          "bilibili": "Bilibili",
          "apple": "Apple Music"
        }
      },
      "minSongs": {
        "label": "Min playlist song count",
        "help": "A playlist is only kept/imported when its song count is greater than this value, to avoid importing empty playlists."
      },
      "filterPlatforms": {
        "label": "Playlist filter platforms",
        "help": "Choose which platforms appear in the \"Filter playlists\" dropdown on the playlist page; unselected platforms do not appear in the filter list. All selected by default.",
        "options": {
          "netease": "Netease Cloud Music",
          "qq": "QQ Music",
          "kugou": "Kugou",
          "kuwo": "Kuwo",
          "migu": "Migu",
          "qianqian": "Qianqian",
          "soda": "Soda",
          "fivesing": "5sing",
          "jamendo": "Jamendo",
          "joox": "JOOX",
          "bilibili": "Bilibili",
          "apple": "Apple Music"
        }
      },
      "scheduleEnabled": {
        "label": "Participate in daily scheduled sync",
        "help": "When off, the daily auto-sync will skip this plugin (the manual refresh button still works)."
      },
      "runOnBoot": {
        "label": "Fetch once on container startup",
        "help": "When on, MusicFlow will fetch this plugin playlists once on every start/restart (keeps chart-type plugins up to date)."
      },
      "batchParallel": {
        "label": "Allow parallel execution",
        "help": "Off (default): this plugin's scheduled/batch jobs always run serially in the global queue; On: allowed to run in parallel with other plugins that enable this switch (uses more CPU but is faster)."
      }
    },
    "documentation": "### Features\nAn all-in-one music source aggregator (go-music-dl): online search, daily recommended playlists, remote playlist fetching, audio streaming, plus LRC lyrics and cover art for online songs. Source / lyrics / cover are merged into a single plugin sharing one service address config.\n\n### How it works\n1. The core walks enabled plugins by capability: search via `search`, daily recommendations via `recommend`, remote playlists via `playlistSongs`, playback via `stream` (builds a playable URL from `streamUrl`), lyrics via `lyricProvider`, covers via `coverProvider`;\n2. Every capability uses `host.config.baseUrl` to point at the go-music-dl service deployed on your LAN, which does the aggregated fetching and decryption for all platforms (QQ / Netease / Kugou / Migu and more);\n3. Expired online-song cleanup (`webRotation` capability) is scheduled by the core timer, reclaiming web songs and covers no longer referenced beyond the retention days.\n\n### Audio quality probe (inspectSong)\n`inspectSong(config, song)` performs a lightweight probe against the service's `/music/inspect` (a single `Range: bytes=0-1` request, never downloading the whole track). It returns `{ valid, url, bytes, bitrateKbps }` where `bytes` is derived from the server-reported real size (e.g. 2.0 MB) and `bitrateKbps` is the real bitrate (e.g. 128 kbps); it returns `{ valid: false }` when no playable URL is available, and always returns `null` on any error (network failure / non-200 / JSON parse failure) so callers degrade gracefully. Not a capability — no capability declaration is added.\n\n### Sandbox notes\nThis plugin runs inside the QuickJS VM (sandbox plan B): the code cannot reach any Node capability, networking goes only through `host.http` (with built-in timeout), and config is read live via `host.config`; `permissions` declares `net` / `storage` / `songs:read` / `songs:write` / `playlists:write`.\n\n## Configuration\n- `baseUrl` (required): the go-music-dl web service address, e.g. `http://192.168.1.10:18080`;\n- `sources`: search platforms (multi-select, all by default);\n- `webSongsMode` / `webSongsRetentionDays`: web-song retention policy and cleanup days;\n- `homeCount`: playlists shown per platform in the \"Platform Picks\" section on the home page (1~50, default 6, same for all platforms);\n- After enabling, use \"Test connection\" on the plugin page to verify the service is reachable.\n\n### My private playlists (path B: persistent, never rotated)\nAfter configuring `username` / `password` (go-music-dl web backend login credentials) and enabling `Sync my private playlists`, the plugin logs in automatically every day and syncs each platform's \"My Playlists\" (only Netease / QQ / Kugou / Soda; Kuwo / Migu are not supported) as persistent local playlists (fixed ids `pl-gmdl-mine-<platform>-<playlist-id>`, excluded from the daily rotation cleanup).\n\nSince v1.2.9 the plugin declares long-running budgets via manifest `longRunning` (`runDailyJob` 240s and `playlistSongs` 60s; requires backend >= 1.7.39). Combined with the backend async task channel, a single \"manual refresh\" syncs all private playlists in full (about 1~2 minutes) — no longer limited by the sandbox 15s quota that forced multiple batched triggers; the persisted progress cursor is kept (resumable after interruption). Track refresh strategy: match the local library first (including the O(1) local library pool), write external placeholders for misses, and let the backend's background auto-match (main process, not limited by 15s) triggered after upsert continue completing them into playable entries. Manual refresh: `POST /rest/api/v1/recommend/refresh` with `{\"pluginId\":\"go-music-dl\"}` (starts asynchronously; poll `GET /rest/api/v1/plugins/go-music-dl/job` for progress).\n\n### Health check\nImplements the optional `health()` hook: checks whether baseUrl is configured and probes service reachability. The plugin management page's \"Health check\" actively pings plugins that implement self-checks (results cached for 60s)."
  }
},
  },

  create(host) {
    // manifest 是 __mfPlugin 对象的属性,不是 create 内的自由变量——在此解构为
    // 闭包内可用(沙箱 globalThis 挂载了 __mfPlugin),否则方法内引用会 ReferenceError。
    const manifest = (globalThis && globalThis.__mfPlugin && globalThis.__mfPlugin.manifest) || {};
    /** source 路径收到 config;lyric/cover 路径收到 host(其 config 已刷新)。 */
    function baseOf(input) {
      const cfg = input && input.config ? input.config : input;
      return String((cfg && cfg.baseUrl) || "").replace(/\/+$/, "");
    }
    /** host.http 的文本 GET。失败抛错,调用方决定是否兜底。 */
    async function httpText(url, timeoutMs) {
      const r = await host.http(url, { method: "GET", timeout: timeoutMs });
      if (!r.ok) {
        // 携带真实失败原因(r.error),避免盲报 "HTTP undefined" 无从排查。
        // 典型:net 权限未授予 → r.error.message="PERMISSION_DENIED: net";
        //       服务不可达 → r.error.message="fetch failed"/"ECONNREFUSED" 等。
        const detail = r.error ? " (" + (r.error.message || r.error) + ")" : "";
        throw new Error("HTTP " + (r.status == null ? "?" : r.status) + ": " + url + detail);
      }
      return r.body;
    }

    /** 解析 go-music-dl /music/inspect 的 size 文本(如 "2.0 MB")→ 字节数。
     *  服务端 core.FormatSize 恒产出 "%.1f MB"(仅 1 位小数),故精度止于 0.1MB;
     *  这里仍兼容 KB/GB/B 以增强健壮性。解析不到(含 "-"/空/非法)返回 null。
     *  纯函数、无副作用,同时暴露于 impl 供 tests/ 离线断言。 */
    function parseSizeToBytes(input) {
      if (input == null) return null;
      const s = String(input).trim();
      if (!s || s === "-") return null;
      const m = /^([0-9]+(?:\.[0-9]+)?)\s*(B|KB|MB|GB|TB)$/i.exec(s);
      if (!m) return null;
      const n = parseFloat(m[1]);
      if (!isFinite(n) || n < 0) return null;
      const unit = m[2].toUpperCase();
      const mul =
        unit === "B" ? 1 :
        unit === "KB" ? 1024 :
        unit === "MB" ? 1024 * 1024 :
        unit === "GB" ? 1024 * 1024 * 1024 :
        1024 * 1024 * 1024 * 1024; // TB
      return Math.round(n * mul);
    }

    /** 解析 go-music-dl /music/inspect 的 bitrate 文本(如 "128 kbps" / "-")→ 数字 kbps。
     *  解析不到(含 "-"/空/非正)返回 null。纯函数、无副作用,同时暴露于 impl 供测试。 */
    function parseBitrateKbps(input) {
      if (input == null) return null;
      const m = /([0-9]+(?:\.[0-9]+)?)\s*kbps/i.exec(String(input));
      if (!m) return null;
      const n = parseFloat(m[1]);
      if (!isFinite(n) || n <= 0) return null;
      return Math.round(n);
    }

    /** 有界缓存通用包装器:达到上限后自动清空,防止内存无限增长。
     *  适用场景:matchLocal 的搜索结果缓存、跨歌单/跨关键词共享的临时数据。 */
    function boundedCache(maxSize) {
      var map = new Map();
      return {
        get: function(k) { return map.get(k); },
        has: function(k) { return map.has(k); },
        set: function(k, v) {
          if (map.size >= maxSize) { map.clear(); }
          map.set(k, v);
        },
        clear: function() { map.clear(); },
        get size() { return map.size; },
      };
    }

    /** go-music-dl 的 HTML 里属性值是 HTML-escaped 的(&#34; 等),还原之。 */
    function decodeAttr(v) {
      return String(v)
        .replace(/&#34;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&amp;/g, "&")
        .replace(/&lt;/g, "<")
        .replace(/&gt;/g, ">")
        .trim();
    }

    /** 解码 go-music-dl 服务端在 HTML 里嵌入的 JS 字符串转义(如 \u002b → +)。
     *  必须在 URLSearchParams 拆分之后再对字段值做 — \u0026 在路径里是参数分隔符,
     *  而在字段值里 \u002b 若提前解成 + 会被 URLSearchParams 当空格吞掉。 */
    function decodeUnicode(v) {
      return String(v).replace(/\\u([0-9a-fA-F]{4})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
    }

    /** 解析 data-extra 属性里嵌的 JSON(或退化成 generic dict)。 */
    function parseSongExtra(raw) {
      if (!raw) return null;
      const cleaned = raw.replace(/&#34;/g, '"').replace(/&#39;/g, "'");
      try {
        const direct = JSON.parse(cleaned);
        if (direct && typeof direct === "object") return direct;
      } catch {
        /* fall through to generic dict parse */
      }
      const generic = {};
      let m;
      const re = /"([^"]+)"\s*:\s*"([^"]*)"/g;
      while ((m = re.exec(cleaned)) !== null) generic[m[1]] = m[2];
      return Object.keys(generic).length ? generic : null;
    }

    /** 解析搜索结果里的 <li class="song-card" data-*="..."> 卡片。 */
    function parseSongCards(html) {
      const songs = [];
      const itemRe = /<li\s+class="song-card"([\s\S]*?)<\/li>/g;
      let m;
      while ((m = itemRe.exec(html)) !== null) {
        const block = m[1];
        const attr = (name) => {
          const re = new RegExp(`data-${name}=(["'])(.*?)\\1`, "i");
          const a = re.exec(block);
          return a ? a[2] : "";
        };
        const id = decodeAttr(attr("id"));
        if (!id) continue;
        songs.push({
          id,
          source: decodeAttr(attr("source")),
          name: decodeUnicode(decodeAttr(attr("name"))),
          artist: decodeUnicode(decodeAttr(attr("artist"))),
          album: decodeUnicode(decodeAttr(attr("album"))),
          duration: parseInt(attr("duration"), 10) || 0,
          cover: decodeUnicode(decodeAttr(attr("cover"))),
          extra: parseSongExtra(attr("extra")),
          sortSize: decodeAttr(attr("sort-size")),
          sortBitrate: decodeAttr(attr("sort-bitrate")),
        });
      }
      return songs;
    }

    /** 解析 /music/recommend 里的平台分类 tab 与歌单卡片。 */
    function parseRecommendPlaylists(html) {
      const channels = [];
      const tabRe = /<button[^>]*class="category-source-tab[^"]*"[^>]*data-target="([^"]*recommend-([a-z]+))"[^>]*>([\s\S]*?)<\/button>/g;
      let tm;
      while ((tm = tabRe.exec(html)) !== null) {
        const source = tm[2].toLowerCase();
        const inner = tm[3];
        const nameM = /category-source-tab-name"[^>]*>\s*([^<]+?)\s*</.exec(inner);
        const countM = /category-source-tab-count"[^>]*>\s*(\d+)\s*</.exec(inner);
        channels.push({
          source,
          name: decodeUnicode(nameM ? decodeAttr(nameM[1]) : source),
          count: countM ? parseInt(countM[1], 10) || 0 : 0,
          playlists: [],
        });
      }
      const cardRe = /<div\s+class="playlist-card"[^>]*onclick="navigateTo\(\s*['"](.*?)['"]\s*\)"/g;
      let cm;
      while ((cm = cardRe.exec(html)) !== null) {
        let path = decodeAttr(cm[1]).replace(/\\\//g, "/").replace(/\\u0026/gi, "&");
        if (!path.startsWith("/music/playlist")) continue;
        const p = path.split("?")[1] || "";
        if (!p) continue;
        const params = new URLSearchParams(p);
        const source = params.get("source") || "";
        const id = params.get("id") || "";
        if (!source || !id) continue;
        const info = {
          id,
          source,
          name: decodeUnicode(params.get("name") || ""),
          creator: decodeUnicode(params.get("creator") || ""),
          cover: decodeUnicode(params.get("cover") || ""),
          trackCount: decodeUnicode(params.get("track_count") || ""),
          link: params.get("link") || "",
        };
        const ch =
          channels.find((c) => c.source === source) ||
          channels.find((c) => c.source.toLowerCase() === source.toLowerCase());
        if (ch) ch.playlists.push(info);
        else channels.push({ source, name: source, count: 0, playlists: [info] });
      }
      return channels;
    }

    /** 解析「我的歌单」页面:优先按每张卡片「导入本地」按钮的 data-* 属性提取,
     *  兜底再扫 navigateTo('/music/playlist?...') 链接。两种都产出自同形状对象,
     *  按 id 去重。只取平台歌单,跳过 local 自制。 */
    function parseUserPlaylists(html) {
      const out = [];
      const seen = new Set();
      const push = (p) => {
        if (!p.id || !p.source || p.source === "local" || seen.has(p.id)) return;
        seen.add(p.id);
        out.push(p);
      };
      // 模式 1:「导入本地」按钮携带 data-* 属性
      const btnRe = /<button\b[^>]*\bonclick="[^"]*importCollectionFromButton\(this\)"[^>]*>/g;
      let m;
      while ((m = btnRe.exec(html)) !== null) {
        const block = m[0];
        const attr = (name) => {
          const a = new RegExp(`\\bdata-${name}="([^"]*)"`, "i").exec(block);
          return a ? decodeUnicode(decodeAttr(a[1])) : "";
        };
        push({
          id: attr("external-id"),
          source: attr("source"),
          name: attr("name"),
          creator: attr("creator"),
          trackCount: attr("track-count"),
          link: attr("link"),
        });
      }
      // 模式 2:navigateTo('/music/playlist?source=..&id=..') 链接(兜底)
      const navRe = /navigateTo\(\s*['"]([^'"]*\/music\/playlist[^'"]*)['"]\s*\)/g;
      while ((m = navRe.exec(html)) !== null) {
        let path = decodeAttr(m[1]).replace(/\\\//g, "/").replace(/\\u0026/gi, "&");
        const params = new URLSearchParams(path.split("?")[1] || "");
        push({
          id: params.get("id") || "",
          source: params.get("source") || "",
          name: decodeUnicode(params.get("name") || ""),
          creator: decodeUnicode(params.get("creator") || ""),
          trackCount: decodeUnicode(params.get("track_count") || ""),
          link: params.get("link") || "",
        });
      }
      return out;
    }

    /** 解析 /music/search?type=playlist 的歌单结果卡片。卡片形状与推荐/我的歌单页
     *  一致(navigateTo('/music/playlist?...') 链接或「导入本地」data-* 按钮),
     *  按 id+source 去重,只取平台歌单。 */
    function parseSearchPlaylists(html) {
      const out = [];
      const seen = new Set();
      const push = (p) => {
        if (!p.id || !p.source || p.source === "local" || seen.has(p.source + ":" + p.id)) return;
        seen.add(p.source + ":" + p.id);
        out.push(p);
      };
      // 模式 1:playlist-card + navigateTo('/music/playlist?source=..&id=..&name=..')
      const cardRe = /<div\s+class="playlist-card"[^>]*onclick="navigateTo\(\s*['"](.*?)['"]\s*\)"/g;
      let cm;
      while ((cm = cardRe.exec(html)) !== null) {
        let path = decodeAttr(cm[1]).replace(/\\\//g, "/").replace(/\\u0026/gi, "&");
        if (!path.startsWith("/music/playlist")) continue;
        const p = new URLSearchParams(path.split("?")[1] || "");
        const source = p.get("source") || "";
        const id = p.get("id") || "";
        if (!source || !id) continue;
        push({
          id,
          source,
          name: decodeUnicode(p.get("name") || ""),
          creator: decodeUnicode(p.get("creator") || ""),
          cover: decodeUnicode(p.get("cover") || ""),
          trackCount: decodeUnicode(p.get("track_count") || p.get("trackCount") || ""),
          link: p.get("link") || "",
        });
      }
      // 模式 2:「导入本地」按钮 data-* 属性(同「我的歌单」页)
      const btnRe = /<button\b[^>]*\bonclick="[^"]*importCollectionFromButton\(this\)"[^>]*>/g;
      let bm;
      while ((bm = btnRe.exec(html)) !== null) {
        const block = bm[0];
        const attr = (name) => {
          const a = new RegExp(`\\bdata-${name}="([^"]*)"`, "i").exec(block);
          return a ? decodeUnicode(decodeAttr(a[1])) : "";
        };
        push({
          id: attr("external-id"),
          source: attr("source"),
          name: attr("name"),
          creator: attr("creator"),
          trackCount: attr("track-count"),
          link: attr("link"),
        });
      }
      return out;
    }

    /** 解析 /music/search?type=album 的专辑结果卡片。与歌单卡片同构
     *  (navigateTo('/music/album?...') 链接),按 id+source 去重,只取平台专辑。
     *  字段: id/source/name/artist/cover/track_count/link。 */
    function parseSearchAlbums(html) {
      const out = [];
      const seen = new Set();
      const push = (a) => {
        if (!a.id || !a.source || a.source === "local" || seen.has(a.source + ":" + a.id)) return;
        seen.add(a.source + ":" + a.id);
        out.push(a);
      };
      // 模式 1:album-card 块内 data-* 属性(与 song-card 同款结构,li 或 div 都兼容)。
      // 专辑卡片与歌曲卡片同渲染函数,真实前端可能是 <li class="album-card" data-*="...">,
      // 旧实现只匹配 <div class="album-card"> 会解析 0 结果。
      const blockRe = /<(li|div)\s+class="album-card"([\s\S]*?)<\/\1>/g;
      let bm;
      while ((bm = blockRe.exec(html)) !== null) {
        const block = bm[2];
        const attr = (name) => {
          const re = new RegExp(`data-${name}=(["'])(.*?)\\1`, "i");
          const a = re.exec(block);
          return a ? decodeUnicode(decodeAttr(a[2])) : "";
        };
        const id = attr("id");
        if (!id) continue;
        push({
          id,
          source: attr("source"),
          name: attr("name"),
          artist: attr("artist") || attr("creator"),
          cover: attr("cover"),
          trackCount: attr("track-count") || attr("trackCount"),
          link: attr("link"),
        });
      }
      // 模式 2(兜底):卡片 navigateTo('/music/album?...')(无 data-* 的旧结构)。
      // go-music-dl 前端把专辑搜索结果渲染成 playlist-card 卡片类(onclick 指向
      // /music/album…),故 album-card 与 playlist-card 都匹配,避免解析出 0 结果。
      if (out.length === 0) {
        const cardRe = /<(li|div)\s+class="(?:album-card|playlist-card)"[^>]*onclick="navigateTo\(\s*['"](.*?)['"]\s*\)"/g;
        let cm;
        while ((cm = cardRe.exec(html)) !== null) {
          let path = decodeAttr(cm[2]).replace(/\\\//g, "/").replace(/\\u0026/gi, "&");
          if (!path.startsWith("/music/album")) continue;
          const p = new URLSearchParams(path.split("?")[1] || "");
          const source = p.get("source") || "";
          const id = p.get("id") || "";
          if (!source || !id) continue;
          push({
            id,
            source,
            name: decodeUnicode(p.get("name") || ""),
            artist: decodeUnicode(p.get("artist") || p.get("creator") || ""),
            cover: decodeUnicode(p.get("cover") || ""),
            trackCount: decodeUnicode(p.get("track_count") || p.get("trackCount") || ""),
            link: p.get("link") || "",
          });
        }
      }
      return out;
    }

    /** 由已存储的 /music/download 流地址构造 /music/download_lrc 歌词地址。 */
    function lrcUrlFromSong(song) {
      if (!song.url || !String(song.url).includes("/music/download")) return null;
      try {
        const u = new URL(song.url);
        if (!u.pathname.endsWith("/music/download")) return null;
        u.pathname = u.pathname.slice(0, -"/music/download".length) + "/music/download_lrc";
        u.searchParams.delete("stream");
        u.searchParams.delete("range");
        u.searchParams.delete("cover");
        u.searchParams.delete("embed");
        u.searchParams.set("format", "line");
        if ((song.duration || 0) > 0 && !u.searchParams.has("duration")) {
          u.searchParams.set("duration", String(song.duration));
        }
        return u.toString();
      } catch {
        return null;
      }
    }

    // ===== 私人歌单同步(路径 B:持久歌单,不轮转,每日自动拉取+刷新) =====
    // 这些辅助函数同时被 recommend()/runDailyJob() 复用,故提升到 create() 作用域。
    const PRIVATE_SOURCES = ["netease", "qq", "kugou", "soda"]; // go-music-dl 支持私人歌单的平台
    const PRIVATE_LABELS = { netease: "网易云", qq: "QQ 音乐", kugou: "酷狗", soda: "汽水" };
    const labelOf = (src) => PRIVATE_LABELS[src] || src;
    // 沙箱单次调用 15s 硬配额 → 分批滚动同步:每次只处理一个批次,进度持久化到
    // host.storage(gmdlMineCursor),跨日推进直至全部歌单覆盖;歌单本身不轮转、不被清理。
    // v1.2.9+ 主项目支持 manifest.longRunning 方法级预算;v1.7.47 起主项目批量任务
    // 改「软看门狗」:无墙钟硬超时(等网络/DB 无限合法,只杀 CPU 空转)→ 插件侧移除
    // SYNC_WINDOW_MS / MAX_PLAYLISTS_PER_RUN 预算闸,一次任务跑完全部歌单(无限歌单/
    // 封面/歌词)。游标仍保留:意外中断(网络断/进程重启)时可续传,不丢进度。
    const MAX_SONGS_PER_PLAYLIST = 5000; // 单歌单最多拉取歌曲(10 页×500,防超大歌单独占内存)
    const PREFETCH_CONCURRENCY = 3;      // 窗口并行拉取歌单歌曲的并发数(配合主项目 batchPacer 节流,3 路已足够,降低 CPU/网络峰值)
    const BATCH_GATE_MS = 20 * 3600e3;   // 非 force:距上次批次 <20h 跳过(启动补跑+每日调度同日不双跑)
    const LOCAL_POOL_LIMIT = 5000;       // 本地曲库池上限(10 页×500),池内 O(1) 匹配免逐曲搜索往返
    /** 归一化:小写 + 去非字母数字/汉字(用于标题/艺人匹配键)。 */
    const norm = (s) => String(s || "").toLowerCase().replace(/[^\w\u4e00-\u9fa5]/g, "");
    // search 平台选择:①调用方指定 → ②插件配置 sources → ③快速默认(国内 4 平台)。
    // 关键:绝不「无 sources → go-music-dl 全平台搜索」——含 bilibili/joox/apple 等
    // 外网平台,单次搜索 10s+,直接打爆沙箱 15s(交互搜索与后台 auto-match 双双超时,
    // 日志见「调用 search() 执行超时(> 15000ms)」「host.http 失败 ... aborted due to timeout」)。
    // 按国内优先顺序重排并截断至 ≤5,兼顾召回与速度。
    const SEARCH_PREFERENCE = ["netease", "kuwo", "kugou", "qq"];
    const FAST_DEFAULT_SOURCES = ["netease", "kugou", "qq", "kuwo"];
    const MAX_SEARCH_SOURCES = 5;
    function pickSearchSources(config, params) {
      const fromParams = (params && Array.isArray(params.sources) ? params.sources : []).filter((s) => typeof s === "string" && s);
      const fromCfg = Array.isArray(config && config.sources) ? config.sources.filter((s) => typeof s === "string" && s) : [];
      const list = fromParams.length ? fromParams : fromCfg.length ? fromCfg : FAST_DEFAULT_SOURCES;
      const score = (s) => { const i = SEARCH_PREFERENCE.indexOf(s); return i >= 0 ? i : SEARCH_PREFERENCE.length; };
      return [...new Set(list)].sort((a, b) => score(a) - score(b)).slice(0, MAX_SEARCH_SOURCES);
    }
    const extractSessionCookie = (raw) => {
      if (!raw) return null;
      for (const part of String(raw).split(";")) {
        const i = part.indexOf("music_dl_session=");
        if (i >= 0) return part.slice(i + "music_dl_session=".length).trim();
      }
      return null;
    };
    const getSetCookie = (r) => {
      if (!r || !r.headers) return null;
      if (typeof r.headers.get === "function") {
        const v = r.headers.get("set-cookie");
        if (v) return v;
      }
      return r.headers["set-cookie"] || r.headers["Set-Cookie"] || null;
    };
    const ensureLogin = async (cfg) => {
      const user = String((cfg && cfg.username) || "").trim();
      const pass = String((cfg && cfg.password) || "").trim();
      if (!user || !pass) return null; // 未配置 → 不登录
      try {
        const cached = await host.storage.get("gmdlSession");
        if (cached && cached.cookie && Date.now() - (cached.ts || 0) < 6 * 864e5) return cached.cookie;
      } catch { /* 忽略缓存读取错误 */ }
      const base = baseOf(cfg);
      try {
        // go-music-dl 登录为表单提交,成功后经 Set-Cookie 下发 music_dl_session;
        // 返回 302 跳转,故用 redirect:"manual" 直接拿到带 Cookie 的响应。
        const r = await host.http(base + "/music/login", {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: "username=" + encodeURIComponent(user) + "&password=" + encodeURIComponent(pass),
          redirect: "manual",
          timeout: 10000,
        });
        const cookie = extractSessionCookie(getSetCookie(r));
        if (cookie) {
          try { await host.storage.set("gmdlSession", { cookie, ts: Date.now() }); } catch { /* 忽略 */ }
          return cookie;
        }
        host.log("go-music-dl 登录未返回会话 Cookie(凭据错误或后端未启用登录)");
      } catch (e) {
        host.log("go-music-dl 登录失败: " + (e && e.message ? e.message : e));
      }
      return null;
    };
    const fetchUserPlaylists = async (cfg, source, cookie) => {
      const base = baseOf(cfg);
      const url = base + "/music/user_playlists?sources=" + encodeURIComponent(source);
      const doFetch = (ck) => {
        const h = {};
        if (ck) h["Cookie"] = "music_dl_session=" + ck;
        return host.http(url, { method: "GET", headers: h, timeout: 10000 });
      };
      // 后端无 auth 时 user_playlists 直接返回歌单;有 auth 时未带有效 Cookie 会 302 到登录页。
      const isLoginPage = (b) => /登录 music-dl|初始化管理员账号/.test(b || "");
      let r = await doFetch(cookie);
      if (r.ok && isLoginPage(r.body)) {
        // 会话失效(缓存 Cookie 过期)→ 清缓存重新登录一次再试
        try { await host.storage.delete("gmdlSession"); } catch { /* 忽略 */ }
        const fresh = await ensureLogin(cfg);
        if (fresh) r = await doFetch(fresh);
      }
      if (!r.ok || isLoginPage(r.body)) return [];
      return parseUserPlaylists(r.body || "");
    };
    const fetchPlaylistSongs = async (config, source, id) => {
      const root = baseOf(config);
      const totalRe = /data-total-count="(\d+)"/;
      // 分页拉取指定详情页(歌单 / 专辑页面同构:song-card + data-total-count)。
      const fetchPages = async (endpoint) => {
        let page = 1, total = 0;
        const all = [];
        do {
          const qs = new URLSearchParams({ source, id, page: String(page), page_size: "500" });
          const html = await httpText(root + endpoint + "?" + qs.toString(), 30000);
          if (page === 1) {
            const m = totalRe.exec(html);
            if (m) total = parseInt(m[1], 10) || 0;
          }
          all.push(...parseSongCards(html));
          page++;
        } while (total > 0 && all.length < total && all.length < MAX_SONGS_PER_PLAYLIST && page <= 50);
        return all;
      };
      // 歌单搜索「加入库」走 /music/playlist;专辑搜索「加入库」经同一 playlistSongs 契约
      // 调用,但专辑 id 在 /music/playlist 下无歌曲 → 回退 /music/album 再拉一遍。
      let songs = await fetchPages("/music/playlist");
      if (!songs.length) songs = await fetchPages("/music/album");
      return songs;
    };
    /** 一次性拉本地曲库子集(≤ LOCAL_POOL_LIMIT 首,分页 500/页),按归一化标题建索引,
     *  池内 O(1) 匹配免去逐曲 host.songs.search 往返(单批几千首时是主要耗时)。 */
    async function loadLocalPool() {
      const pool = new Map(); // normTitle -> [{ id, artist(norm) }]
      try {
        for (let off = 0; off < LOCAL_POOL_LIMIT; off += 500) {
          const page = await host.songs.list({ limit: 500, offset: off });
          if (!Array.isArray(page) || !page.length) break;
          for (const s of page) {
            const t = norm(s.title);
            if (!t) continue;
            const arr = pool.get(t);
            if (arr) arr.push({ id: s.id, artist: norm(s.artist) });
            else pool.set(t, [{ id: s.id, artist: norm(s.artist) }]);
          }
          if (page.length < 500) break;
        }
        return pool.size ? pool : null;
      } catch {
        return null; // 拉池失败 → 退回逐曲搜索
      }
    }
    /** 池内匹配:标题精确 + 艺人包含;命中返回 songId,否则 null。 */
    function matchInPool(pool, title, artist) {
      if (!pool) return null;
      const t = norm(title);
      if (!t) return null;
      const cands = pool.get(t);
      if (!cands || !cands.length) return null;
      const a = norm(artist);
      if (!a) return cands[0].id;
      for (const cnd of cands) {
        if (cnd.artist && (cnd.artist.includes(a) || a.includes(cnd.artist))) return cnd.id;
      }
      // 歌名撞车但有歌手期望:歌手不符即视为「同名异曲」,不得绑定本地曲库
      // (回退 matchLocal / 外部占位,由后台 auto-match 严格匹配)。
      return null;
    }
    /** 本地曲库匹配(歌名+歌手硬,时长/专辑软性择优),命中返回 songId。
     *  cache 为调用内 Map(title|artist → id|null),去重跨歌单重复曲目。
     *  durationMs 传毫秒(可空);池(matchInPool)只覆盖前 5000 首,池外全部走本函数。 */
    async function matchLocal(title, artist, album, durationMs, cache) {
      // 快速路径:宿主统一匹配器(host.songs.match,核心 v2.3.9+;与「加入库」导入前
      // 匹配同源同语义,四维评分由核心统一维护)。宿主侧带索引缓存,逐首调用开销低;
      // 旧宿主无此 API 时回退下方本地实现,行为不变。
      try {
        if (host.songs && typeof host.songs.match === "function") {
          var hostHit = await host.songs.match([{ title: title, artist: artist, album: album, duration: durationMs > 0 ? Math.round(durationMs / 1000) : 0 }]);
          if (Array.isArray(hostHit)) return hostHit[0] || null;
        }
      } catch (e) { /* 回退本地匹配 */ }
      const key = String(title || "") + "|" + String(artist || "");
      if (cache.has(key)) return cache.get(key);
      const tNorm = norm(title);
      if (!tNorm) { cache.set(key, null); return null; }
      const aNorm = norm(artist);
      const tryQuery = async (q) => {
        try { return (await host.songs.search(q, { limit: 50 })) || []; } catch { return []; }
      };
      // 首轮带歌手搜(宿主已支持分词 AND,能命中 title/artist 都含词的候选);
      // 0 条才回退裸歌名,回退时拉大候选量避免同名多版本被截断漏掉正确歌手。
      let hits = await tryQuery([title, artist].filter(Boolean).join(" "));
      if (!hits.length) hits = await tryQuery(title);
      if (!hits.length) { cache.set(key, null); return null; }
      let best = null, bestScore = -1;
      for (const h of hits) {
        const hTitle = norm(h.title);
        const hArtist = norm(h.artist);
        // 歌名硬:必须精确相等(不再收 60 包含分——同名单曲不得绑到 Live/Remix 变体)。
        if (hTitle !== tNorm) continue;
        // 歌手硬:期望歌手非空时必须互相包含;歌手不符 = 同名异曲,直接排除。
        if (aNorm) {
          if (!(hArtist && (hArtist.includes(aNorm) || aNorm.includes(hArtist)))) continue;
        }
        let score = aNorm ? 140 : 100;
        // 时长软:双方均可比且差 ≤5s 加分(多版本择优,不否决)。
        // 本地库 duration 存秒(songs.duration 由 scanner 写入,music-metadata 单位秒),
        // 调用方传毫秒 → 本地值 <1000 视为秒先转毫秒再比较。
        if (durationMs > 0) {
          const rawDur = Number(h.duration) || 0;
          const hDurMs = rawDur > 0 && rawDur < 1000 ? rawDur * 1000 : rawDur;
          if (hDurMs > 0 && Math.abs(hDurMs - durationMs) <= 5000) score += 10;
        }
        // 专辑软:归一后一致加分(同上,仅用于同歌名同歌手多版本择优)。
        if (album && h.album && norm(album) === norm(h.album)) score += 5;
        if (score > bestScore) { bestScore = score; best = h; }
      }
      const pass = best && ((aNorm && bestScore >= 140) || (!aNorm && bestScore >= 100));
      const id = pass ? best.id : null;
      cache.set(key, id);
      return id;
    }
    /** 每日私人歌单自动同步(路径 B,分批滚动):登录 → 按游标推进一批歌单 upsert。
     *  进度存 host.storage(gmdlMineCursor) {srcIdx, plIdx, ts, done};单批在
     *  SYNC_WINDOW_MS 预算 / MAX_PLAYLISTS_PER_RUN 上限内,超了就存档收尾,下次继续。
     *  未命中本地的歌以外部占位写入,由后端 upsert 后自动触发的后台 auto-match
     *  (主进程、不受沙箱 15s 限制)继续本地/在线补全为可播条目。返回摘要串或 null。 */
    async function syncMyPlaylists(opts, pool, matchCache) {
      const c = host.config || {};
      if (c.importMyPlaylists === false) return null;
      const user = String(c.username || "").trim();
      const pass = String(c.password || "").trim();
      if (!user || !pass) { host.log("未配置用户名/密码,跳过私人歌单同步"); return null; }
      const force = !!(opts && opts.force);
      let cursor = null;
      try { cursor = await host.storage.get("gmdlMineCursor"); } catch { /* 忽略 */ }
      // 每日闸门(force 绕过):启动补跑+每日调度可能同日多次触发,避免重复推进同一批。
      if (!force && cursor && cursor.ts && Date.now() - cursor.ts < BATCH_GATE_MS) return null;
      const cookie = await ensureLogin(c);
      if (!cookie) { host.log("登录失败,本次跳过私人歌单同步"); return null; }
      const srcs = ((c.sources && c.sources.length) ? c.sources : PRIVATE_SOURCES).filter((s) => PRIVATE_SOURCES.includes(s));
      if (!srcs.length) return null;
      const t0 = Date.now();
      let srcIdx = (cursor && !cursor.done ? Number(cursor.srcIdx) || 0 : 0);
      let plIdx = (cursor && !cursor.done ? Number(cursor.plIdx) || 0 : 0);
      let processed = 0;
      let allDone = true;
      for (; srcIdx < srcs.length; srcIdx++) {
        const source = srcs[srcIdx];
        let pls = [];
        try { pls = await fetchUserPlaylists(c, source, cookie); }
        catch (e) { host.log("拉取我的歌单失败(" + source + "): " + (e && e.message ? e.message : e)); continue; }
        if (!pls.length) continue;
        // 窗口并行预取:歌单歌曲拉取互相独立,并发 PREFETCH_CONCURRENCY 个大幅提速
        // (串行 40+ 歌单 × 每单多页会轻易打爆调用配额——见「执行超时(> 240000ms)」事故)。
        // v1.7.47 起批量任务无墙钟(软看门狗只杀 CPU 空转)→ 不再按预算截断,
        // 一次跑完全部歌单(无限歌单/封面/歌词);游标仍逐歌单推进,意外中断可续传。
        while (plIdx < pls.length) {
          const window = pls.slice(plIdx, plIdx + PREFETCH_CONCURRENCY);
          const fetched = await Promise.all(window.map((pl) =>
            fetchPlaylistSongs(c, source, pl.id)
              .then((songs) => ({ pl, songs }))
              .catch((e) => ({ pl, error: (e && e.message) || e }))
          ));
          for (const f of fetched) {
            if (f.error) { host.log("拉取歌单歌曲失败 " + (f.pl.name || source) + ": " + f.error); plIdx++; continue; }
            try {
              const entries = [];
              var firstMatchId = null;
              for (const s of f.songs) {
                // 1) 本地曲库优先匹配(池内 O(1),池外回退搜索)→ 立即可播+封面正常
                const localId = matchInPool(pool, s.name, s.artist) || (await matchLocal(s.name, s.artist, s.album, (s.duration || 0) * 1000, matchCache));
                if (localId) { entries.push({ songId: localId }); if (!firstMatchId) firstMatchId = localId; continue; }
                // 2) 未命中:外部占位,由后台 auto-match 继续补全为可播(主进程不限时)
                entries.push({
                  externalSongId: source + ":" + s.id,
                  externalTitle: s.name,
                  externalArtist: s.artist,
                  externalAlbum: s.album,
                  externalDuration: (s.duration || 0) * 1000, // 秒 → 毫秒
                });
              }
              const pid = "pl-gmdl-mine-" + source + "-" + f.pl.id;
              await host.playlists.upsert(pid, {
                name: labelOf(source) + " · " + (f.pl.name || "我的歌单"),
                description: "go-music-dl 我的私人歌单(" + labelOf(source) + "),每日自动同步",
                entries,
                coverSongId: firstMatchId,
                // 平台标签:前端据此显示平台徽标(网易云/QQ/酷狗/汽水);sourceUrl 标识来源。
                sourcePlatform: source,
                sourceUrl: "gmdl://mine/" + source + "/" + f.pl.id,
              });
              processed++;
              // 每成功一个即推进并持久化游标:即便本次被沙箱强杀,进度也不丢
              try { await host.storage.set("gmdlMineCursor", { srcIdx, plIdx: plIdx + 1, done: false, ts: Date.now() }); } catch { /* 忽略 */ }
            } catch (e) { host.log("同步歌单失败 " + (f.pl.name || source) + ": " + (e && e.message ? e.message : e)); }
            plIdx++;
          }
        }
        if (!allDone) break;
        plIdx = 0; // 本平台处理完,进入下一平台
      }
      if (allDone) {
        try { await host.storage.set("gmdlMineCursor", { srcIdx: 0, plIdx: 0, done: true, ts: Date.now() }); } catch { /* 忽略 */ }
        host.log("私人歌单全部同步完成: " + processed + " 个");
        return "私人歌单全部同步完成: " + processed + " 个";
      }
      host.log("私人歌单批次同步完成: 本次 " + processed + " 个(进度 src=" + srcIdx + "/" + srcs.length + " pl=" + plIdx + "),继续推进中");
      return "批次完成: " + processed + " 个(继续推进中)";
    }

    // ===== playlistSearch:跨全部平台搜索歌单(结果可「加入库」) =====
    const searchPlaylistsImpl = async (config, params) => {
      const q = String((params && params.query) || "").trim();
      if (!q) return { playlists: [] };
      // 歌单搜索平台:与歌曲搜索同一套选择逻辑(调用方指定 → 配置 sources → 国内快速默认,
      // 国内优先 ≤5)。**不再**用 manifest.platforms 全 12 平台:上游 /music/search 会等齐
      // 全部源才返回,任一慢源(实测咪咕在部分网络恒定卡满 30s)会把整次请求拖到超时,
      // 歌单/专辑搜索因此长期不可用且用户在配置里取消勾选也无法绕开。
      const sources = pickSearchSources(config, params);
      const qs = new URLSearchParams({ q, type: "playlist" });
      for (const s of sources) qs.append("sources", s);
      const html = await httpText(baseOf(config) + "/music/search?" + qs.toString(), 25000);
      return { playlists: parseSearchPlaylists(html) };
    };

    return {
      async test(config) {
        const url = baseOf(config);
        if (!url) return { success: false, message: "未配置 go-music-dl 地址" };
        try {
          const html = await httpText(url + "/music/?type=song&sources=netease", 8000);
          if (!html.includes("music-dl") && !html.includes("聚合搜索")) {
            return { success: false, message: "响应不是 go-music-dl 页面(地址可能指向了其他服务)" };
          }
          return { success: true, message: "连接成功" };
        } catch (e) {
          return { success: false, message: String((e && e.message) || e) };
        }
      },

      // ===== 健康自检(可选钩子,供 /v1/plugins/health 主动 ping) =====
      async health() {
        const base = baseOf(host.config || {});
        if (!base) return { status: "degraded", message: "未配置 go-music-dl 地址" };
        try {
          const html = await httpText(base + "/music/?type=song&sources=netease", 8000);
          if (!html.includes("music-dl") && !html.includes("聚合搜索")) {
            return { status: "down", message: "响应不是 go-music-dl 页面(地址可能指向了其他服务)" };
          }
          return { status: "ok", message: "服务可达" };
        } catch (e) {
          return { status: "down", message: String((e && e.message) || e) };
        }
      },

      async search(config, params) {
        const qs = new URLSearchParams({ q: params.query, type: "song" });
        for (const s of pickSearchSources(config, params)) qs.append("sources", s);
        const html = await httpText(baseOf(config) + "/music/search?" + qs.toString(), 12000);
        return { songs: parseSongCards(html) };
      },

      // ===== playlistSearch:跨全部平台搜索歌单(结果可「加入库」) =====
      async searchPlaylists(config, params) { return searchPlaylistsImpl(config, params); },

      // ===== songSearch:跨平台搜索单曲(结果可「加入库」为可播在线歌曲) =====
      // 与 search() 同源(/music/search?type=song),但按新契约暴露为独立能力,
      // 平台选择同样受 pickSearchSources(≤5) 截断防超时。
      async searchSongs(config, params) {
        const q = String((params && params.query) || "").trim();
        if (!q) return { songs: [] };
        const qs = new URLSearchParams({ q, type: "song" });
        for (const s of pickSearchSources(config, params)) qs.append("sources", s);
        const html = await httpText(baseOf(config) + "/music/search?" + qs.toString(), 15000);
        return { songs: parseSongCards(html) };
      },

      // ===== albumSearch:跨全部平台搜索专辑(结果可「加入库」为专辑歌单) =====
      // 专辑搜索与歌单搜索同策略:同样吃「搜索平台」配置(不再按全部平台聚合,原因同
      // searchPlaylistsImpl —— 上游会等齐全部源,慢源一票否决整次请求)。
      async searchAlbums(config, params) {
        const q = String((params && params.query) || "").trim();
        if (!q) return { albums: [] };
        const sources = pickSearchSources(config, params);
        const qs = new URLSearchParams({ q, type: "album" });
        for (const s of sources) qs.append("sources", s);
        const html = await httpText(baseOf(config) + "/music/search?" + qs.toString(), 30000);
        return { albums: parseSearchAlbums(html) };
      },

      async recommend(config) {
        // 「关闭首页推荐」(首页推荐平台下拉第一项):勾选后本插件完全退出首页
        // 「平台精选」—— 不发上游请求、不读写快照缓存,返回 disabled 信号
        // (核心据此返回 disabled:true,首页不显示「后台准备中」占位/错误提示)。
        // 未配置 / 空数组保持历史语义(不过滤 = 全平台)。
        if (isRecommendOff(config)) return { channels: [], disabled: true };
        // ================== 首页「平台精选」数据来源 ==================
        // 统一全平台走上游 go-music-dl /music/recommend(公开精选/榜单渠道)。
        // 说明:上游只有网易云每次返回个性化新歌单(自动刷新);QQ/酷狗/酷我等平台
        // 返回的是固定编辑精选/热门列表,这是上游真实数据,插件不做本地替换。
        // 首页的动态变化由前端「本地随机歌单」分区提供(见 Web / 客户端 / HA 卡片)。
        //
        // 快照兜底:按平台独立更新 + 12 分钟过期。过去「全部非空才写缓存」,
        // 一旦某平台某次空桶,旧快照被永久锁死;现在每平台带时间戳,空桶后
        // 新数据一到就覆盖,旧快照仅临时兜底且很快过期,打破「一空桶就显示旧」。
        const RECOMMEND_RETRIES = 2;         // 首抓 + 最多 2 次重试
        const RECOMMEND_TIMEOUT = 20000;     // 首抓 20s
        const RECOMMEND_RETRY_TIMEOUT = 15000; // 重试 15s(压住总墙钟,避开 60s 预算)
        const CACHE_KEY = "gmdlRecommendChannels";
        const SNAPSHOT_MAX_AGE_MS = 12 * 60 * 1000; // 快照兜底上限:12 分钟

        // 读取上次快照,按平台缓存带时间戳;兼容旧格式(无 ts 的纯数组)。
        let snapshot = [];
        try {
          const cached = await host.storage.get(CACHE_KEY);
          if (Array.isArray(cached)) snapshot = cached;
        } catch { /* 存储不可用则仅依赖本次实时结果 */ }
        const now = Date.now();
        const oldBySource = {};
        for (const c of snapshot) {
          if (!c || !c.source || !Array.isArray(c.playlists)) continue;
          const age = c.ts ? now - c.ts : Infinity; // 旧格式视为立即失效
          if (age <= SNAPSHOT_MAX_AGE_MS && c.playlists.length) oldBySource[c.source] = c.playlists;
        }

        // ---- 上游 /music/recommend 抓取(预热重试) ----
        // 防「酷狗精选栏消失」:go-music-dl 服务端对部分平台(典型是酷狗)的推荐
        // tab 常需「预热」几次才返回非空歌单,单次抓取常拿到空桶。这里做有界重试:
        // 全部分区非空即停;重试后仍空的分区用「上次成功」快照兜底。预算由
        // manifest.longRunning.recommend(60s)兜底。
        let channels = [];
        let upstreamError = null;
        try {
          for (let attempt = 0; attempt <= RECOMMEND_RETRIES; attempt++) {
            const html = await httpText(
              baseOf(config) + "/music/recommend",
              attempt === 0 ? RECOMMEND_TIMEOUT : RECOMMEND_RETRY_TIMEOUT
            );
            channels = parseRecommendPlaylists(html);
            // 全部分区都有歌单即视为预热完成;空数组(页面/网络异常)不再空转。
            if (channels.length > 0 && channels.every((c) => c.playlists.length > 0)) break;
          }
        } catch (e) {
          // 上游不可达:保留错误,走下方整份快照兜底,避免精选栏消失。
          upstreamError = e;
        }

        if (upstreamError) {
          // 网络失败 → 用未过期快照整份兜底;完全没有则返回空(后端会降级提示)。
          if (Object.keys(oldBySource).length > 0) {
            channels = Object.keys(oldBySource).map((src) => ({
              source: src,
              name: (manifest.platformLabels && manifest.platformLabels[src]) || src,
              count: oldBySource[src].length,
              playlists: oldBySource[src].slice(),
            }));
          } else {
            channels = [];
          }
        } else {
          // 兜底:仍有空分区 → 用「该平台」未过期快照补齐,避免精选栏消失。
          for (const ch of channels) {
            if (!ch.playlists.length && oldBySource[ch.source]) {
              ch.playlists = oldBySource[ch.source].slice();
              ch.count = ch.playlists.length;
            }
          }
          // 按平台独立更新快照 + 时间戳:只写本次有内容的平台;空桶不阻断其它平台更新。
          const fresh = channels
            .filter((ch) => (ch.playlists || []).length > 0)
            .map((ch) => ({
              source: ch.source,
              name: ch.name,
              count: ch.count,
              playlists: (ch.playlists || []).slice(),
              ts: now,
            }));
          if (fresh.length > 0) {
            try { await host.storage.set(CACHE_KEY, fresh); } catch { /* 忽略 */ }
          }
        }

        // 按 recommendPlatforms 配置过滤首页展示的平台。
        const recommendPlatforms = config.recommendPlatforms;
        if (Array.isArray(recommendPlatforms) && recommendPlatforms.length > 0) {
          channels = channels.filter((ch) => recommendPlatforms.includes(ch.source));
        }

        // 每平台歌单数由插件自身配置 homeCount 控制(默认 6,取值 1~50)。
        // 单一全局值 → 所有平台展示同样数量,首页「平台精选」数量随配置变化。
        const raw = parseInt(String((config && config.homeCount) != null ? config.homeCount : 6), 10);
        const homeCount = Number.isFinite(raw) && raw > 0 ? Math.min(raw, 50) : 6;
        for (const ch of channels) {
          ch.playlists = ch.playlists.slice(0, homeCount);
          ch.count = ch.playlists.length;
          ch.sortOrder = Number(ch.sortOrder) || Number(config.sortOrder) || 10;
        }

        // 注意:合并其他推荐歌单插件 + 按 sortOrder 排序的逻辑已移至后端
        // /v1/recommend 统一处理,不再由 go-music-dl 内部合并。这样每个插件
        // 都是独立平等的,不依赖某个主插件聚合。

        return { channels };
      },

      async playlistSongs(config, source, id) {
        const songs = await fetchPlaylistSongs(config, source, id);
        return { songs, name: "" };
      },

      // 同步方法:纯字符串构造,不发起网络。
      streamUrl(config, song, range) {
        const qs = new URLSearchParams({
          id: song.id,
          source: song.source,
          name: song.name || "Unknown",
          artist: song.artist || "Unknown",
          stream: "1",
        });
        if (song.album) qs.set("album", song.album);
        if (song.cover) qs.set("cover", song.cover);
        if (song.extra) qs.set("extra", JSON.stringify(song.extra));
        if (range) qs.set("range", range);
        return baseOf(config) + "/music/download?" + qs.toString();
      },

      /**
       * 音质预探:向 go-music-dl 服务的 /music/inspect 要「真实体积 + 真实码率」。
       * 语义:只探测,不下载整首;失败一律返回 null(调用方会优雅降级)。
       * 非 capability —— 不写入 manifest.capabilities,由宿主/上层按需调用。
       * @param config 插件配置(含 baseUrl);source 路径收到 config(与 streamUrl 一致)。
       * @param song   { id, source, name?, artist?, album?, duration?, extra? }
       * @returns {Promise<{valid:boolean, bytes?:number, bitrateKbps?:number, url?:string} | null>}
       */
      async inspectSong(config, song) {
        try {
          if (!song || song.id == null || !song.source) return { valid: false };
          const base = baseOf(config);
          if (!base) return null;
          const qs = new URLSearchParams({
            id: String(song.id),
            source: String(song.source),
          });
          // duration 必带(缺失/0 也要传):服务端用 (字节数*8)/duration/1000 算真实码率;
          // duration<=0 时服务端 bitrate 返回 "-",本方法按解析不到处理(省略该键)。
          qs.set("duration", String(song.duration != null ? song.duration : 0));
          // extra 部分平台(如 QQ/咪咕)取地址所必需,有则原样透传 JSON。
          if (song.extra) qs.set("extra", JSON.stringify(song.extra));
          const r = await host.http(base + "/music/inspect?" + qs.toString(), { method: "GET", timeout: 8000 });
          if (!r || !r.ok) return null; // 网络失败 / 非 200 → 优雅降级(null,不抛)
          let data;
          try { data = JSON.parse(r.body); } catch { return null; } // JSON 解析失败 → null
          if (!data || data.valid !== true || !data.url) return { valid: false };
          const out = { valid: true, url: String(data.url) };
          // bytes / bitrateKbps 解析不到就省略该键(绝不编造 0)。
          const bytes = parseSizeToBytes(data.size);
          if (bytes != null) out.bytes = bytes;
          const kbps = parseBitrateKbps(data.bitrate);
          if (kbps != null) out.bitrateKbps = kbps;
          return out;
        } catch {
          return null; // 任何异常都不外抛:此方法在批量取链热路径上,抛出会拖挂整首歌
        }
      },

      // 纯解析函数(无副作用、无网络):暴露于 impl 以便 tests/ 离线断言。
      parseSizeToBytes,
      parseBitrateKbps,

      // ---- lyricProvider ----
      async searchLyrics(song) {
        const base = baseOf(host);
        if (!base) return null;
        // 拉取并校验 LRC:404/"Lyric not found" 或纯音乐/无歌词占位均视为无词。
        const tryFetch = async (u) => {
          const text = await httpText(u, 8000);
          if (!text || text.startsWith("Lyric not found")) return null;
          if (/纯音乐|无歌词|暂无歌词/.test(text)) return null;
          return text;
        };
        // 1) 原曲精确 id:由 song.url 反推 download_lrc。
        const lrcUrl = lrcUrlFromSong(song);
        if (lrcUrl) {
          try { const t = await tryFetch(lrcUrl); if (t) return { lrc: t }; } catch { /* 走回退 */ }
        }
        // 2) 回退:按 歌名+歌手 搜索,歌名精确匹配的候选逐首试词。
        //    go-music-dl 搜索结果里常有"云版本"id 无词,而正式版/官方版 id 有词;
        //    歌手名常带乱码合作者(如 "周杰伦.、Asasblue"),取第一段清洗后搜索,
        //    仍找不到再退 title-only。
        if (!song.title) return null;
        const norm = (s) => String(s || "").toLowerCase()
          .replace(/[（(].*?[)）]/g, "").replace(/[\s·\-:_~&,，.。!！?？]+/g, "").trim();
        const want = norm(song.title);
        const cleanArtist = String(song.artist || "").split(/[、。，,&/()（）\s-]+/)[0] || song.artist || "";
        const queries = [];
        queries.push((cleanArtist ? cleanArtist + " " : "") + song.title);
        if (cleanArtist !== (song.artist || "")) queries.push((song.artist ? song.artist + " " : "") + song.title);
        if (!queries.includes(song.title)) queries.push(song.title);
        const groups = song.source
          ? [[song.source], ["netease", "qq", "kugou", "kuwo"]]
          : [["netease", "qq", "kugou", "kuwo"]];
        for (const srcs of groups) {
          for (const query of queries) {
            try {
              // sources 必须逐个 append 重复传参(sources=a&sources=b):服务端用 gin 的
              // QueryArray 取值,逗号拼接会被当成单一未知源名而被整体丢弃 ⇒ 结果恒为空。
              const sp = new URLSearchParams({ q: query, type: "song" });
              for (const s of srcs) sp.append("sources", s);
              const html = await httpText(base + "/music/search?" + sp.toString(), 15000);
              const sameSource = [];
              const otherSource = [];
              for (const c of parseSongCards(html)) {
                if (norm(c.name) !== want) continue;
                const entry = { id: c.id, source: c.source, name: c.name || "Unknown", artist: c.artist || "Unknown" };
                (srcs.length === 1 && c.source === song.source ? sameSource : otherSource).push(entry);
              }
              const cands = srcs.length > 1 ? sameSource.concat(otherSource) : sameSource;
              for (const cand of cands.slice(0, 5)) {
                try {
                  const t = await tryFetch(base + "/music/download_lrc?" + new URLSearchParams({ ...cand, format: "line" }).toString());
                  if (t) return { lrc: t };
                } catch { /* 试下一首 */ }
              }
            } catch (e) { host.log("searchLyrics 查询失败(" + query + "): " + (e && e.message ? e.message : e)); }
          }
        }
        return null;
      },

      // ---- coverProvider ----
      async searchCover(song) {
        const base = baseOf(host);
        if (!base) return null;
        if (song.url && String(song.url).includes("/music/download")) {
          try {
            const c = new URL(song.url).searchParams.get("cover");
            if (c) return { url: c };
          } catch {
            /* fall through */
          }
        }
        if (!song.title) return null;
        const q = (song.artist ? song.artist + " " : "") + song.title;
        // sources 逐个 append 重复传参(理由同 searchLyrics):逗号拼接会让服务端过滤掉
        // 全部源,返回空结果 ⇒ 封面永远抓不到,只能落占位图。
        // 取源与其他搜索一致(配置「搜索平台」优先,未配置回落国内快速默认)。
        const qs = new URLSearchParams({ q, type: "song" });
        for (const s of pickSearchSources(host.config, null)) qs.append("sources", s);
        try {
          const html = await httpText(base + "/music/search?" + qs.toString(), 15000);
          for (const card of parseSongCards(html)) {
            if (card.cover) return { url: card.cover };
          }
        } catch (e) {
          // 观测补强(2026-10-11):瞬时故障(DNS 风暴/超时)不再静默——主仓侧修复队列
          // 依赖退避重试,这里只记日志、仍返回 null 让其它 provider 接力。
          host.log("searchCover 搜索失败: " + (e && e.message ? e.message : e));
        }
        return null;
      },

      // ===== 私人歌单每日同步(路径 B:持久不轮转,分批滚动) =====
      // 复用主项目既有「每日调度 + /v1/recommend/refresh?pluginId=go-music-dl 手动刷新」入口,
      // 无需改动主项目。歌单以固定 id(pl-gmdl-mine-<source>-<id>) upsert,持久存在、不参与轮转。
      // 沙箱单次调用 15s 硬配额 → syncMyPlaylists 每次只推进一批(预算/数量双闸),进度存
      // gmdlMineCursor 跨日滚动覆盖全部歌单;手动刷新(force)可立即推进下一批。
      //
      // ===== 关键词搜索入库(同入口) =====
      // 用户配置 keywords 后,每日自动搜索各平台匹配歌单,已入库(host.playlists.findBySource)
      // 的跳过,未入库的通过 host.playlists.upsert 写入本地库并标记 externalId。
      async runDailyJob(opts) {
        // 整个定时任务共享一份本地曲库池和搜索结果缓存,减少重复加载和搜索。
        var pool = null;
        var matchCache = null;
        try {
          pool = await loadLocalPool();
          matchCache = boundedCache(1000);
        } catch (e) {
          host.log("加载本地曲库池失败: " + (e && e.message ? e.message : e));
        }
        // 手动关键词搜索入库时跳过私人歌单同步
        if (!opts || !opts.keywordOnly) {
          // 1) 私人歌单同步
          try {
            await syncMyPlaylists(opts || {}, pool, matchCache);
          } catch (e) {
            host.log("私人歌单同步失败: " + (e && e.message ? e.message : e));
          }
        }
        // 2) 关键词搜索入库
        try {
          var configKeywordSearchPlatforms = (host.config && host.config.keywordSearchPlatforms) || null;
          var minSongs = parseInt(host.config && host.config.minSongs, 10) || 30;
          var kw = (host.config && host.config.keywords || "").split("\n").map(function(s) { return s.trim(); }).filter(function(s) { return s.length > 0; });
          if (kw.length > 0) {
            for (var ki = 0; ki < kw.length; ki++) {
              var query = kw[ki];
              host.log("关键词搜索: " + query);
              var result = await searchPlaylistsImpl(host.config, { query: query, sources: configKeywordSearchPlatforms });
              var playlists = result && result.playlists || [];
              for (var pi = 0; pi < playlists.length; pi++) {
                var pl = playlists[pi];
                // 跳过已入库(按 sourcePlatform + externalId 查)
                var existing = await host.playlists.findBySource(pl.source, pl.id);
                if (existing) {
                  host.log("  跳过已入库: " + pl.source + "/" + pl.id + " " + (pl.name || ""));
                  continue;
                }
                // 拉取歌曲(fetchPlaylistSongs 返回歌曲数组,非 {songs:[]})
                var songs = await fetchPlaylistSongs(host.config, pl.source, pl.id);
                // 歌曲数量不足则跳过
                if (songs.length < minSongs) {
                  host.log("  跳过歌曲数不足: " + (pl.name || "") + " (" + pl.source + "/" + pl.id + ", " + songs.length + " 首, 阈值 " + minSongs + ")");
                  continue;
                }
                // 写入本地歌单(固定 id 保证 upsert 幂等)
                var localId = "pl-kw-" + pl.source + "-" + pl.id;
                // 复用顶层 pool 和 matchCache,不再重复加载
                var songEntries = [];
                var firstMatchId = null;
                for (var si = 0; si < songs.length; si++) {
                  var s = songs[si];
                  // 1) 本地曲库优先匹配(池内 O(1),池外回退搜索)→ 立即可播+封面正常
                  var matchedSongId = matchInPool(pool, s.name, s.artist) || (await matchLocal(s.name, s.artist, s.album, (s.duration || 0) * 1000, matchCache));
                  if (matchedSongId) {
                    songEntries.push({ songId: matchedSongId });
                    if (!firstMatchId) firstMatchId = matchedSongId;
                    continue;
                  }
                  // 2) 未命中:写外部占位(externalSongId = source:id),由后台自动匹配
                  //    upsertPluginPlaylist 会触发 matchPlaylistInBackground 补全为可播条目
                  songEntries.push({
                    externalSongId: pl.source + ":" + s.id,
                    externalTitle: s.name,
                    externalArtist: s.artist,
                    externalAlbum: s.album,
                    externalDuration: (s.duration || 0) * 1000,
                  });
                }
                await host.playlists.upsert(localId, {
                  name: pl.name || "",
                  sourcePlatform: pl.source,
                  sourceUrl: "gmdl://keyword/" + pl.source + "/" + pl.id,
                  externalId: pl.id,
                  entries: songEntries,
                  coverSongId: firstMatchId,
                });
                host.log("  已入库: " + (pl.name || "") + " (" + pl.source + "/" + pl.id + ", " + songs.length + " 首)");
              }
            }
          }
        } catch (e) {
          host.log("关键词搜索入库失败: " + (e && e.message ? e.message : e));
        }
        // 释放大对象,帮助 QuickJS GC 回收内存
        pool = null;
        if (matchCache) { matchCache.clear(); matchCache = null; }
        return null;
      },
    };
  },
};
