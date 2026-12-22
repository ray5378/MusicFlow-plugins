// ============================================================================
//  MusicFlow 外置插件：Apple Music 榜单 (recommender)
// ----------------------------------------------------------------------------
//  抓取 Apple Music 中国区官方榜单与编辑歌单并同步到本地音乐库(已入库)。
//  榜单构成(全部长期稳定):
//    - 每日热门歌曲:charts API(most-played songs,每日更新,最多 200 首)
//    - 每周热门 100 首:官方编辑歌单,pl. ID 永久固定(大陆/全球/香港/韩/日/美)
//    - 城市 Top 25:官方编辑歌单,pl. ID 永久固定(上海/北京/成都/广州/武汉)
//    - 热门歌单排行:Apple 官方 RSS 每日榜单(动态排名,同步为排行位次歌单)
//  首页展示走「本地歌单(localPlatformRecommend)」接口：直接读取本地库字段,
//  点击即本地播放,三端(Web/客户端/HA)统一走本地库直连。
//
//  数据通道(全部实测,本插件零硬编码凭据):
//    1. MusicKit Web API(api.music.apple.com/v1/catalog/cn/...):
//       歌单曲目/搜索/charts,字段完整(名称/歌手/专辑/时长毫秒)。
//       鉴权用 web player JWT——运行时从 music.apple.com 首页壳页找到 JS 主包
//       地址并提取(Apple 约每 2 个月轮换,动态抓取天然自续;401 自动重抓一次)。
//    2. Apple 官方 RSS(rss.marketingtools.apple.com):热门歌单排行,无需鉴权。
//    注意:歌单详情页是纯 SPA(plain fetch 只有壳),曲目必须走 API;
//    iTunes Search API 已废(歌曲搜索恒 0 结果),不可用。
//
//  直链:Apple 仅提供 30s 试听(previews),无全曲直链——不实现 streamUrl,
//  落库为空直链 web 行,首播由核心换源兜底(findFallbackStream)出流,与
//  huawei-chart 同款形态。
//
//  通用能力契约(SPEC §1.6.3):库内匹配先 host.songs.match(核心 v2.3.9+),
//  matchLocal 仅作旧宿主回退;host.sources.complete 必须透传 album+duration;
//  search 能力仅用于手动搜索/手动导入门禁的同平台核实(crossVerifySongs),
//  不得作为后台自动匹配的通用搜索源(manifest.backgroundMatch=false,核心候选链会排除)。
//
//  上游节流(2026-12-22):Apple Music API 对短时间大量请求会返回 429。manifest 声明
//  httpMinIntervalMs=400,宿主 host.http 会按插件串行排队并保证相邻请求间隔 ≥400ms;
//  runDailyJob 遇到 429 立即结束本轮剩余任务(不硬撞),留待下次每日定时同步。
//
//  沙箱契约(QuickJS VM 内运行,拿不到 Node 能力):
//    - 纯 JS 脚本:globalThis.__mfPlugin = { manifest, create(host) };
//    - 网络走 host.http(url, { method, headers, timeout });
//    - host.config 每次调用前刷新为最新插件配置;
//    - 权限:manifest.permissions 声明的能力可用。
// ============================================================================

globalThis.__mfPlugin = {
  manifest: {
    id: "apple-music",
    name: "Apple Music 榜单",
    version: "1.1.3",
    type: "recommender",
    backgroundMatch: false,
    httpMinIntervalMs: 400,
    playlistPolicy: "shared-source",
    schedules: true,
    description:
      "抓取 Apple Music 官方榜单并同步到本地库，支持「直连」与「go-music-dl」两个榜单来源：直连来源含每日热门歌曲（charts API）、每周热门 100 首（大陆/全球/香港/韩/日/美，官方歌单 ID 永久固定）、城市 Top 25、热门歌单排行（官方 RSS 每日动态排名）；gmdl 来源含中国内地/中国香港/中国台湾/美国/日本/韩国/英国/新加坡 8 个地区 Top 100（经 go-music-dl 拉取）。歌曲自带标题/歌手/专辑/时长，门禁四维核实有料可核。首页以「本地歌单」分区直接展示已入库榜单，无需导入即可播放。同时支持搜索 Apple Music 官方歌单与歌曲：歌单页/歌曲页「聚合」搜索或单独搜索并导入，歌曲搜索同时作为歌单导入门禁的同平台核实源。",
    capabilities: ["localPlatformRecommend", "playlistSearch", "playlistSongs", "search", "songSearch"],
    platforms: ["apple"],
    platformLabels: { apple: "Apple Music" },
    defaultEnabled: true,
    minAppVersion: "1.7.39",
    longRunning: { runDailyJob: 180000, searchPlaylists: 20000, playlistSongs: 120000, search: 20000, searchSongs: 20000 },
    permissions: ["net", "storage", "songs:read", "songs:write", "playlists:write"],
    recommendCacheTtlSeconds: 120,
    author: "ray5378",
    homepage: "https://github.com/ray5378/MusicFlow-plugins",
    downloadUrl:
      "https://github.com/ray5378/MusicFlow-plugins/releases/download/apple-music-v1.0.4/apple-music.tar.gz",
    configSchema: [
      {
        key: "baseUrl",
        label: "go-music-dl 服务地址",
        group: "backend",
        type: "url",
        required: true,
        default: "http://192.168.10.240:18180",
        help: "go-music-dl 网页服务地址（gmdl 榜单数据取链共用），如 http://192.168.1.10:18180",
      },
      {
        key: "chartIds",
        label: "选择榜单（可多选）",
        type: "multiselect",
        required: true,
        options: [
          { value: "daily-songs", label: "每日热门歌曲" },
          { value: "weekly-cn", label: "每周热门100首·中国大陆" },
          { value: "weekly-global", label: "每周热门100首·全球" },
          { value: "weekly-hk", label: "每周热门100首·中国香港" },
          { value: "weekly-kr", label: "每周热门100首·韩国" },
          { value: "weekly-jp", label: "每周热门100首·日本" },
          { value: "weekly-us", label: "每周热门100首·美国" },
          { value: "city-shanghai", label: "城市榜 Top25·上海" },
          { value: "city-beijing", label: "城市榜 Top25·北京" },
          { value: "city-chengdu", label: "城市榜 Top25·成都" },
          { value: "city-guangzhou", label: "城市榜 Top25·广州" },
          { value: "city-wuhan", label: "城市榜 Top25·武汉" },
          { value: "hot-today", label: "今日热门（官方歌单）" },
          { value: "hot-mandopop", label: "热播金曲·国语流行" },
          { value: "alist-mandopop", label: "A-List·国语流行" },
          { value: "hot-playlists-top10", label: "热门歌单排行 TopN（每日动态）" },
          { value: "most-played:songs:cn", label: "gmdl·中国内地 Top 100" },
          { value: "most-played:songs:hk", label: "gmdl·中国香港 Top 100" },
          { value: "most-played:songs:tw", label: "gmdl·中国台湾 Top 100" },
          { value: "most-played:songs:us", label: "gmdl·美国 Top 100" },
          { value: "most-played:songs:jp", label: "gmdl·日本 Top 100" },
          { value: "most-played:songs:kr", label: "gmdl·韩国 Top 100" },
          { value: "most-played:songs:gb", label: "gmdl·英国 Top 100" },
          { value: "most-played:songs:sg", label: "gmdl·新加坡 Top 100" },
        ],
        default: ["daily-songs"],
        help: "选择要同步的榜单，可以多选。直连榜单（每周热门/城市榜/固定歌单/热门歌单排行）由 Apple 官方接口/歌单 ID 直接拉取；gmdl 榜单（8 个地区 Top 100）经 go-music-dl 拉取。",
      },
      {
        key: "hotPlaylistCount",
        label: "热门歌单排行数量",
        type: "number",
        default: 10,
        help: "选择「热门歌单排行 TopN」时,每日同步榜单前几名官方歌单(1~30,默认 10)",
      },
      {
        key: "homeCount",
        label: "首页展示歌单数",
        group: "recommend",
        type: "number",
        default: 6,
        help: "首页「本地歌单」展示多少个已入库榜单(1~50,默认 6)",
      },
      {
        key: "sortOrder",
        label: "首页显示顺序",
        group: "recommend",
        type: "number",
        default: 34,
        help: "数值越小越靠前。QQ榜单(30)/酷狗榜单(31)/网易云榜单(32)/华为音乐榜单(33)/Apple Music榜单(34)按此值在首页「本地歌单」分区排列(1~100,默认 34)",
      },
      {
        key: "filterPlatforms",
        label: "歌单筛选平台",
        group: "frontend",
        type: "multiselect",
        options: [
          { value: "apple", label: "Apple Music" },
        ],
        help: "选择在歌单页「筛选歌单」下拉中显示哪些平台,未选中的平台不会出现在筛选列表。默认全选。",
      },
    ],
    documentation:
      "### 功能介绍\n抓取 Apple Music 官方榜单并同步到本地音乐库，支持「直连」与「go-music-dl」两个榜单来源，可多选，在首页「本地歌单」分区展示（直连本地库播放，无需导入）。直连来源：每日热门歌曲（charts API）、每周热门 100 首（大陆/全球/香港/韩/日/美，官方歌单 ID 永久固定）、城市 Top 25、热门歌单排行（官方 RSS 每日动态排名）。gmdl 来源：中国内地/中国香港/中国台湾/美国/日本/韩国/英国/新加坡 8 个地区 Top 100。\n\n### 歌单/歌曲搜索\n保留 Apple Music 官方歌单与歌曲搜索：歌单页搜索模式下既参与「聚合」搜索，也可单独选择本插件搜索；歌曲搜索同时作为歌单导入门禁的同平台核实源。\n\n### 配置说明\n- 填写 go-music-dl 服务地址（gmdl 榜单来源用）；\n- 选择要同步的榜单（直连榜单 + gmdl 地区榜，可多选）；\n- 「热门歌单排行 TopN」控制每日动态同步榜单前几名官方歌单；\n- 配置首页「本地歌单」展示的榜单数量；\n- 「歌单筛选平台」控制歌单页「筛选歌单」下拉是否显示 Apple Music。",

    i18n: {
      "en": {
        "name": "Apple Music Charts",
        "description": "Fetches Apple Music official charts into the local library from two sources: direct (Daily Top Songs via charts API, Weekly Hot 100 official playlists, City Top 25, Hot Playlists RSS ranking) and go-music-dl (8 regions Top 100). Charts are shown in the \"Local Playlists\" section on the home page. Also searches Apple Music official playlists and songs; song search doubles as the same-catalog verification source for the import gate.",
        "groups": {
          "backend": "Backend",
          "recommend": "Recommend",
          "schedule": "Scheduling",
          "frontend": "Frontend"
        },
        "fields": {
          "baseUrl": { "label": "go-music-dl service URL", "help": "URL of the go-music-dl web service (gmdl chart source), e.g. http://192.168.1.10:18180" },
          "chartIds": {
            "label": "Select charts (multi-select)",
            "help": "Select which Apple Music charts to sync (multi-select): direct charts (weekly/city/fixed playlists/hot ranking) plus go-music-dl 8-region Top 100 charts.",
            "options": { "daily-songs": "Daily Top Songs",
              "weekly-cn": "Weekly Hot 100 · Mainland China",
              "weekly-global": "Weekly Hot 100 · Global",
              "weekly-hk": "Weekly Hot 100 · Hong Kong, China",
              "weekly-kr": "Weekly Hot 100 · Korea",
              "weekly-jp": "Weekly Hot 100 · Japan",
              "weekly-us": "Weekly Hot 100 · USA",
              "city-shanghai": "City Top 25 · Shanghai",
              "city-beijing": "City Top 25 · Beijing",
              "city-chengdu": "City Top 25 · Chengdu",
              "city-guangzhou": "City Top 25 · Guangzhou",
              "city-wuhan": "City Top 25 · Wuhan",
              "hot-today": "Today's Hits (official playlist)",
              "hot-mandopop": "Hot Tracks: Mandopop",
              "alist-mandopop": "A-List: Mandopop",
              "hot-playlists-top10": "Hot Playlists Top N (daily)", "most-played:songs:cn": "gmdl·中国内地 Top 100", "most-played:songs:hk": "gmdl·中国香港 Top 100", "most-played:songs:tw": "gmdl·中国台湾 Top 100", "most-played:songs:us": "gmdl·美国 Top 100", "most-played:songs:jp": "gmdl·日本 Top 100", "most-played:songs:kr": "gmdl·韩国 Top 100", "most-played:songs:gb": "gmdl·英国 Top 100", "most-played:songs:sg": "gmdl·新加坡 Top 100" }
          },
          "hotPlaylistCount": {
            "label": "Hot Playlists Top N",
            "help": "When \"Hot Playlists Top N\" is selected, how many top-ranked official playlists to sync daily (1~30, default 10)"
          },
          "homeCount": {
            "label": "Home playlists shown",
            "help": "How many imported charts to show in the \"Local Playlists\" section on the home page (1~50, default 6)"
          },
          "sortOrder": {
            "label": "Home display order",
            "help": "Lower value sorts first. QQ (30) / Kugou (31) / Netease (32) / Huawei (33) / Apple Music (34) charts are arranged by this value in the \"Local Playlists\" section on the home page (1~100, default 34)"
          },
          "filterPlatforms": {
            "label": "Playlist filter platforms",
            "help": "Choose which platforms appear in the \"Filter playlists\" dropdown on the playlist page; unselected platforms do not appear in the filter list. All selected by default.",
            "options": {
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
        "documentation": "### Features\nFetches Apple Music official charts into the local music library from two sources: direct (Daily Top Songs via charts API, Weekly Hot 100 official playlists, City Top 25, Hot Playlists RSS ranking) and go-music-dl (8 regions Top 100). Charts are shown in the \"Local Playlists\" section on the home page.\n\n### Playlist & song search\nApple Music official playlist/song search is preserved: joins the \"aggregate\" search modes and can be selected standalone; song search doubles as the import-gate verification source.\n\n### Configuration\n- Fill in the go-music-dl service URL (for the gmdl chart source);\n- Select charts to sync (direct + gmdl 8-region Top 100, multi-select);\n- \"Hot Playlists Top N\" controls how many top-ranked official playlists are synced daily;\n- Configure how many charts the \"Local Playlists\" section shows;\n- \"Playlist filter platforms\" controls whether Apple Music appears in the playlist filter dropdown."
      }
    },
  },

  create(host) {
    var SOURCE = "apple";
    var API_BASE = "https://api.music.apple.com/v1/catalog/cn";
    var WEB_HOME = "https://music.apple.com/cn/";
    var RSS_BASE = "https://rss.marketingtools.apple.com/api/v2/cn/music/most-played";
    var PLAYLIST_PREFIX = "pl-apple-music-";
    var HOT_PREFIX = "pl-apple-music-hot-";
    var UA = "Mozilla/5.0 (compatible; MusicFlow/1.0)";

    // ============ gmdl 榜单数据源（直连榜单与 search/playlist 能力保持原样） ============
    function baseOf(config) {
      return String((config && config.baseUrl) || "http://192.168.10.240:18180").replace(/\/+$/, "");
    }
    function decodeEntities(s) {
      return String(s == null ? "" : s)
        .replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCharCode(parseInt(d, 10)); } catch (e) { return _; } });
    }
    function attr(tag, name) {
      var m = new RegExp('\\b' + name + '="([^"]*)"').exec(tag);
      return m ? decodeEntities(m[1]) : "";
    }
    /** /music/toplist_songs 的 song-card → processItems 需要的 items 形态 */
    function parseGmdlCards(html) {
      var out = [];
      var re = /<li\s+class="song-card"([\s\S]*?)>/g;
      var m;
      while ((m = re.exec(html)) !== null) {
        var name = attr(m[1], "data-name");
        if (!name) continue;
        out.push({
          id: attr(m[1], "data-id"),
          title: name,
          artist: attr(m[1], "data-artist"),
          album: attr(m[1], "data-album"),
          durationSec: parseInt(attr(m[1], "data-duration"), 10) || 0,
          cover: attr(m[1], "data-cover")
        });
      }
      return out;
    }
    /** gmdl 榜 ID 含冒号(most-played:songs:cn)，本地歌单 ID 规范化为 '-' */
    function chartPlId(cid) {
      return PLAYLIST_PREFIX + String(cid).replace(/:/g, "-");
    }


    // ==================== 榜单目录 ====================
    // kind: chart=charts API 每日榜 | playlist=固定 pl. ID 官方歌单 | hot=RSS 动态热门歌单排行
    var CHARTS = {
      "daily-songs": { name: "每日热门歌曲", kind: "chart" },
      "weekly-cn": { name: "每周热门100首·中国大陆", kind: "playlist", plId: "pl.939cf56e73c44970b81fd9648f859223" },
      "weekly-global": { name: "每周热门100首·全球", kind: "playlist", plId: "pl.921750b485a6496ea58b16d46c097557" },
      "weekly-hk": { name: "每周热门100首·中国香港", kind: "playlist", plId: "pl.f600030d19174703ab6e37605a6bec08" },
      "weekly-kr": { name: "每周热门100首·韩国", kind: "playlist", plId: "pl.4a5c566712634cb1914ec3d104a9e4db" },
      "weekly-jp": { name: "每周热门100首·日本", kind: "playlist", plId: "pl.417f0970ea794ee9b7c819f6d2324821" },
      "weekly-us": { name: "每周热门100首·美国", kind: "playlist", plId: "pl.6f4d1d4d6eae48579cead6a7bc2a0c0d" },
      "city-shanghai": { name: "城市榜Top25·上海", kind: "playlist", plId: "pl.4cc86bb8172b45f4a2f4aec473176320" },
      "city-beijing": { name: "城市榜Top25·北京", kind: "playlist", plId: "pl.85439c5739b547c6a805a0aede6a7865" },
      "city-chengdu": { name: "城市榜Top25·成都", kind: "playlist", plId: "pl.a91e9af475e447fcb7252f6e0a5aa72e" },
      "city-guangzhou": { name: "城市榜Top25·广州", kind: "playlist", plId: "pl.5b45c8decd4c4c40b40239136fe5b9ff" },
      "city-wuhan": { name: "城市榜Top25·武汉", kind: "playlist", plId: "pl.1812e61fc0d940dd988461238cc8a6b2" },
      "hot-today": { name: "今日热门", kind: "playlist", plId: "pl.f4d106fed2bd41149aaacabb233eb5eb" },
      "hot-mandopop": { name: "热播金曲·国语流行", kind: "playlist", plId: "pl.6d8228f57b864a4296dc02d9761a0d9b" },
      "alist-mandopop": { name: "A-List·国语流行", kind: "playlist", plId: "pl.beb783da7712481fbeed35be144bd48c" },
      "hot-playlists-top10": { name: "热门歌单排行", kind: "hot" },
      // gmdl 来源：8 个地区 Top 100（kind "gmdl" 走 go-music-dl 抓榜）
      "most-played:songs:cn": { name: "中国内地", kind: "gmdl" },
      "most-played:songs:hk": { name: "中国香港", kind: "gmdl" },
      "most-played:songs:tw": { name: "中国台湾", kind: "gmdl" },
      "most-played:songs:us": { name: "美国", kind: "gmdl" },
      "most-played:songs:jp": { name: "日本", kind: "gmdl" },
      "most-played:songs:kr": { name: "韩国", kind: "gmdl" },
      "most-played:songs:gb": { name: "英国", kind: "gmdl" },
      "most-played:songs:sg": { name: "新加坡", kind: "gmdl" },
    };

    // 固定榜单 plId 反查表:热门排行(RSS)命中的官方歌单若与固定榜单是同一个
    // (如「今日热门」既在固定榜也在 RSS 排行里),收敛到固定榜单的本地 id,
    // 避免同一 Apple 歌单落两个重复歌单。
    var PLID_TO_CID = {};
    (function () {
      for (var k in CHARTS) {
        var m = CHARTS[k];
        if (m && m.plId) PLID_TO_CID[m.plId] = k;
      }
    })();

    // ==================== 基础工具 ====================
    function norm(s) {
      return String(s || "").toLowerCase().replace(/[^\w\u4e00-\u9fa5]/g, "");
    }

    async function fetchText(url, headers) {
      var r = await host.http(url, {
        method: "GET",
        headers: headers || { "User-Agent": UA },
        timeout: 20000,
      });
      if (!r.ok) throw new Error("HTTP " + (r.status == null ? "?" : r.status) + ": " + url);
      return String(r.body || "");
    }

    async function fetchJson(url, headers) {
      var body = await fetchText(url, headers);
      try { return JSON.parse(body); } catch (e) { throw new Error("JSON 解析失败: " + (e.message || e) + " <- " + url); }
    }

    // ==================== web player JWT(运行时动态抓取,零硬编码) ====================
    // Apple web player 的 API token 是嵌在首页 JS 主包里的 JWT,约 2 个月轮换。
    // 流程:首页壳 HTML → 提取 /assets/index~<hash>.js 地址 → 主包内正则提取
    // 三段式 JWT → 解码 payload 校验 exp。401 时强制重抓一次自愈。
    var tokenCache = null; // { token, expMs }

    function b64urlDecode(s) {
      var B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_";
      var bits = 0, acc = 0, out = "";
      for (var i = 0; i < s.length; i++) {
        var idx = B64.indexOf(s.charAt(i));
        if (idx < 0) continue;
        acc = (acc << 6) | idx;
        bits += 6;
        if (bits >= 8) { bits -= 8; out += String.fromCharCode((acc >> bits) & 0xff); }
      }
      return out;
    }

    function jwtExpMs(t) {
      try {
        var parts = String(t).split(".");
        if (parts.length < 2) return 0;
        var payload = JSON.parse(b64urlDecode(parts[1]));
        return (parseInt(payload.exp, 10) || 0) * 1000;
      } catch (e) { return 0; }
    }

    async function getApiToken(force) {
      var now = Date.now();
      if (!force && tokenCache && tokenCache.expMs > now + 300000) return tokenCache.token;
      var shell = await fetchText(WEB_HOME);
      var m = shell.match(/\/assets\/index~[A-Za-z0-9]+\.js/);
      if (!m) throw new Error("Apple Music 首页未找到 JS 包地址(页面结构可能变化)");
      var bundle = await fetchText("https://music.apple.com" + m[0]);
      var jwts = bundle.match(/eyJ[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}\.[A-Za-z0-9_-]{30,}/g) || [];
      for (var i = 0; i < jwts.length; i++) {
        var exp = jwtExpMs(jwts[i]);
        if (exp > now + 300000) {
          tokenCache = { token: jwts[i], expMs: exp };
          host.log("Apple Music API token 已更新,有效期至 " + new Date(exp).toISOString());
          return tokenCache.token;
        }
      }
      throw new Error("未能从 Apple Music JS 包提取有效 API token");
    }

    async function apiGet(path, params) {
      var q = [];
      var p = params || {};
      for (var k in p) {
        if (p[k] === undefined || p[k] === null) continue;
        q.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(p[k])));
      }
      var url = API_BASE + path + (q.length ? "?" + q.join("&") : "");
      var reqHeaders = function (token) {
        return { "User-Agent": UA, Origin: "https://music.apple.com", Authorization: "Bearer " + token };
      };
      var token = await getApiToken(false);
      var r = await host.http(url, { method: "GET", headers: reqHeaders(token), timeout: 15000 });
      if (r.status === 401) {
        // token 轮换/失效 → 强制重抓一次并重试
        token = await getApiToken(true);
        r = await host.http(url, { method: "GET", headers: reqHeaders(token), timeout: 15000 });
      }
      if (r.status === 429) {
        var ra = "";
        try { ra = (r.headers && (r.headers["retry-after"] || r.headers["Retry-After"])) || ""; } catch (e) { ra = ""; }
        throw new Error("Apple Music API HTTP 429(限流" + (ra ? ", Retry-After=" + ra : "") + "): " + path);
      }
      if (!r.ok) throw new Error("Apple Music API HTTP " + (r.status == null ? "?" : r.status) + ": " + path);
      try { return JSON.parse(r.body); } catch (e) { throw new Error("Apple Music API JSON 解析失败: " + (e.message || e)); }
    }

    // ==================== 数据映射 ====================
    /** MusicKit song 属性 → 统一歌曲结构(时长转秒,封面取 200x200) */
    function attrToSongItem(it) {
      var a = (it && it.attributes) || {};
      var cover = "";
      try { cover = String((a.artwork && a.artwork.url) || "").replace("{w}", "200").replace("{h}", "200"); } catch (e) { cover = ""; }
      return {
        songId: String((it && it.id) || "").trim(),
        title: String(a.name || "").trim(),
        artist: String(a.artistName || "").trim(),
        album: String(a.albumName || "").trim(),
        durationSec: a.durationInMillis > 0 ? Math.round(a.durationInMillis / 1000) : 0,
        cover: cover,
      };
    }

    /** 每日热门歌曲(charts API most-played songs,带完整专辑/时长) */
    async function fetchDailySongs() {
      var d = await apiGet("/charts", { types: "songs", limit: 100 });
      var bucket = ((d.results || {}).songs || [])[0];
      var data = (bucket && bucket.data) || [];
      var out = [];
      for (var i = 0; i < data.length; i++) {
        var it = attrToSongItem(data[i]);
        if (it.title) out.push(it);
      }
      if (!out.length) throw new Error("Apple Music 每日热门歌曲返回空榜单");
      return out;
    }

    /** 拉取一个官方歌单内的歌曲(分页,直到取完或达到 max) */
    async function fetchPlaylistSongsRaw(plId, max) {
      var songs = [];
      var PAGE = 100;
      var offset = 0;
      while (offset < max) {
        var d;
        try {
          d = await apiGet("/playlists/" + encodeURIComponent(plId) + "/tracks", { limit: PAGE, offset: offset });
        } catch (e) {
          // Apple 对越界 offset 返回 404(而非空列表):恰好满页(如 100 首)
          // 时首片取满会多请求一页,此处按「已取完」处理,不能让整单报废
          if (offset > 0 && /(^|\D)404(\D|$)/.test(String((e && e.message) || e))) break;
          throw e;
        }
        var data = d.data || [];
        for (var i = 0; i < data.length; i++) {
          var it = attrToSongItem(data[i]);
          if (it.title) songs.push(it);
        }
        // 优先以响应 next 字段判断是否有下一页,其次按片长判断
        if (!d.next || data.length < PAGE) break;
        offset += PAGE;
      }
      return songs;
    }

    /** 热门歌单排行(官方 RSS,每日更新,无需鉴权):取前 n 个官方歌单 */
    async function fetchHotPlaylists(n) {
      var d = await fetchJson(RSS_BASE + "/30/playlists.json");
      var results = ((d.feed || {}).results) || [];
      var out = [];
      for (var i = 0; i < results.length && out.length < n; i++) {
        var r = results[i] || {};
        var id = String(r.id || "").trim();
        var name = String(r.name || "").trim();
        if (!id || !name) continue;
        out.push({ plId: id, name: name, rank: out.length + 1, artwork: r.artwork || null });
      }
      if (!out.length) throw new Error("Apple Music 热门歌单排行 RSS 返回空");
      return out;
    }

    /** 官方歌单封面直链:artwork 模板 {w}x{h} → 指定尺寸;无 artwork 返回空串 */
    function artworkUrlOf(a, size) {
      try {
        var t = String((a && a.url) || "");
        if (!t) return "";
        var s = String(size || 600);
        return t.replace("{w}", s).replace("{h}", s);
      } catch (e) { return ""; }
    }

    /** 拉单个官方歌单对象取官方封面直链(attributes.artwork);失败返回空串不阻塞同步 */
    async function fetchPlaylistCoverUrl(plId) {
      try {
        var d = await apiGet("/playlists/" + encodeURIComponent(plId), {});
        var a = ((d.data || [])[0] || {}).attributes || {};
        return artworkUrlOf(a.artwork, 600);
      } catch (e) { return ""; }
    }

    // ==================== 通用能力接入(SPEC §1.6.3) ====================
    // 导入命中门禁:透传专辑/时长(秒),宿主按「标题+歌手+专辑+时长」全维度核实;
    // 平台+平台歌曲 id 供宿主指纹直查(已在库不搜索)与失败负缓存(近期无结果跳过重搜)。
    async function completeOnline(title, artist, album, durationSec, remoteId) {
      try {
        var res = await host.sources.complete({
          artist: artist, title: title,
          album: album || "",
          duration: durationSec > 0 ? Math.round(durationSec) : 0,
          sourceId: "go-music-dl",
          source: SOURCE,
          remoteId: remoteId ? String(remoteId) : "",
        });
        return res && res.songId ? res.songId : null;
      } catch (e) { return null; }
    }

    // 旧宿主回退匹配(host.songs.match 不可用时;新宿主永远走上面批量通道)
    async function matchLocal(title, artist, album, durationMs, cache) {
      var key = String(title || "") + "|" + String(artist || "");
      if (cache.has(key)) return cache.get(key);
      var tNorm = norm(title);
      if (!tNorm) { cache.set(key, null); return null; }
      var aNorm = norm(artist);
      var hits = [];
      try { hits = (await host.songs.search([title, artist].filter(Boolean).join(" "), { limit: 50 })) || []; } catch (e) { hits = []; }
      if (!hits.length) { try { hits = (await host.songs.search(title, { limit: 200 })) || []; } catch (e) { hits = []; } }
      if (!hits.length) { cache.set(key, null); return null; }
      var best = null, bestScore = -1;
      for (var i = 0; i < hits.length; i++) {
        var h = hits[i], hT = norm(h.title), hA = norm(h.artist), sc = 0;
        if (hT !== tNorm) continue;
        if (aNorm) {
          if (!(hA && (hA.indexOf(aNorm) >= 0 || aNorm.indexOf(hA) >= 0))) continue;
          sc = 140;
        } else {
          sc = 100;
        }
        if (durationMs > 0) {
          var rawDur = Number(h.duration) || 0;
          var hDurMs = rawDur > 0 && rawDur < 1000 ? rawDur * 1000 : rawDur;
          if (hDurMs > 0 && Math.abs(hDurMs - durationMs) <= 5000) sc += 10;
        }
        if (album && h.album && norm(album) === norm(h.album)) sc += 5;
        if (sc > bestScore) { bestScore = sc; best = h; }
      }
      var pass = best && ((aNorm && bestScore >= 140) || (!aNorm && bestScore >= 100));
      var id = pass ? best.id : null;
      cache.set(key, id);
      return id;
    }

    /** 榜单条目 → 歌单 entries:批量库内匹配(host.songs.match) → 在线补全 → 外部占位 */
    async function processItems(items, cache) {
      var hostIds = null;
      try {
        if (host.songs && typeof host.songs.match === "function") {
          var res = await host.songs.match(items.map(function (it) {
            return { title: it.title, artist: it.artist, album: it.album, duration: it.durationSec };
          }));
          if (Array.isArray(res) && res.length === items.length) hostIds = res;
        }
      } catch (e) { hostIds = null; }
      var entries = [], matched = 0, online = 0, external = 0;
      var pendingComplete = [];
      for (var i = 0; i < items.length; i++) {
        var it = items[i];
        var meta = {
          externalSongId: "apple:" + it.songId,
          externalTitle: it.title, externalArtist: it.artist, externalAlbum: it.album, externalDuration: it.durationSec * 1000,
        };
        var localId = hostIds ? (hostIds[i] || null) : null;
        if (!localId && !hostIds) {
          try { localId = await matchLocal(it.title, it.artist, it.album, it.durationSec * 1000, cache); } catch (e) { localId = null; }
        }
        if (localId) { entries.push({ songId: localId, ...meta }); matched++; continue; }
        // 待在线补全:先占位,循环结束后一次 completeBatch 批量补全 + 批量入库
        entries.push(meta);
        pendingComplete.push({ entry: meta, it: it });
      }
      if (pendingComplete.length) {
        var batchDone = false;
        if (host.sources && typeof host.sources.completeBatch === "function") {
          try {
            var br = await host.sources.completeBatch(pendingComplete.map(function (p) {
              return {
                artist: p.it.artist, title: p.it.title,
                album: p.it.album || "",
                duration: p.it.durationSec > 0 ? Math.round(p.it.durationSec) : 0,
                sourceId: "go-music-dl",
                source: SOURCE,
                remoteId: p.it.songId ? String(p.it.songId) : "",
              };
            }));
            if (Array.isArray(br) && br.length === pendingComplete.length) {
              for (var q = 0; q < pendingComplete.length; q++) {
                var sid = br[q] && br[q].songId;
                if (sid) { pendingComplete[q].entry.songId = sid; online++; }
                else { external++; }
              }
              batchDone = true;
            }
          } catch (e) { batchDone = false; }
        }
        if (!batchDone) {
          // 旧宿主无 completeBatch:退回逐首补全
          for (var q2 = 0; q2 < pendingComplete.length; q2++) {
            var oneId = null;
            try { oneId = await completeOnline(pendingComplete[q2].it.title, pendingComplete[q2].it.artist, pendingComplete[q2].it.album, pendingComplete[q2].it.durationSec, pendingComplete[q2].it.songId); } catch (e) { oneId = null; }
            if (oneId) { pendingComplete[q2].entry.songId = oneId; online++; }
            else { external++; }
          }
        }
      }
      return { entries: entries, matched: matched, online: online, external: external };
    }

    /** 解析 config 中 chartIds 配置 */
    function parseChartIds(config) {
      var raw = config && config.chartIds;
      var fallback = ["daily-songs"];
      if (!raw) return fallback;
      var ids = Array.isArray(raw) ? raw.map(String) : String(raw).split(",");
      ids = ids.map(function (s) { return s.trim(); }).filter(Boolean);
      return ids.length ? ids : fallback;
    }

    // ==================== 能力实现 ====================

    /** 搜索 Apple Music 歌曲(search/searchSongs 同源):search 供核心导入门禁
     *  crossVerifySongs 逐首交叉核实,songSearch 参与歌曲页「聚合」搜索。 */
    async function searchSongsImpl(config, params) {
      var query = String((params && params.query) || "").trim();
      if (!query) return { songs: [] };
      var limit = Math.min(Math.max(parseInt(params && params.limit, 10) || 20, 1), 25); // Apple /search 的 limit 上限是 25(26+ 一律 HTTP 400)
      var d = await apiGet("/search", { term: query, types: "songs", limit: limit });
      var data = (((d.results || {}).songs || {}).data) || [];
      var songs = [];
      for (var i = 0; i < data.length; i++) {
        var it = data[i] || {};
        var a = it.attributes || {};
        if (!String(a.name || "").trim()) continue;
        var cover = "";
        try { cover = String((a.artwork && a.artwork.url) || "").replace("{w}", "200").replace("{h}", "200"); } catch (e) { cover = ""; }
        songs.push({
          id: String(it.id || "").trim(),
          source: SOURCE,
          name: String(a.name || "").trim(),
          artist: String(a.artistName || "").trim(),
          album: String(a.albumName || "").trim(),
          duration: a.durationInMillis > 0 ? Math.round(a.durationInMillis / 1000) : 0,
          cover: cover,
        });
      }
      host.log("Apple Music 歌曲搜索「" + query + "」命中 " + songs.length + " 首");
      return { songs: songs };
    }

    /** 搜索 Apple Music 官方歌单(playlistSearch 能力,catalog 编辑歌单)。
     *  返回结构与 go-music-dl 一致:歌单页「聚合」模式与单插件模式共用。 */
    async function searchPlaylists(config, params) {
      var query = String((params && params.query) || "").trim();
      if (!query) return { playlists: [] };
      var limit = Math.min(Math.max(parseInt(params && params.limit, 10) || 20, 1), 25); // Apple /search 的 limit 上限是 25(26+ 一律 HTTP 400)
      var d = await apiGet("/search", { term: query, types: "playlists", limit: limit });
      var data = (((d.results || {}).playlists || {}).data) || [];
      var playlists = [];
      for (var i = 0; i < data.length; i++) {
        var it = data[i] || {};
        var a = it.attributes || {};
        var id = String(it.id || "").trim();
        var name = String(a.name || "").trim();
        if (!id || !name) continue;
        var cover = "";
        try { cover = String((a.artwork && a.artwork.url) || "").replace("{w}", "400").replace("{h}", "400"); } catch (e) { cover = ""; }
        playlists.push({
          id: id,
          source: SOURCE,
          name: name,
          creator: String(a.curatorName || "Apple Music").trim(),
          cover: cover,
          // Apple 搜索结果不返回曲目数:仅在确认 >0 时下发,避免前端误显「0 首」
          trackCount: parseInt(a.trackCount, 10) || undefined,
          link: String(a.url || WEB_HOME),
        });
      }
      host.log("Apple Music 歌单搜索「" + query + "」命中 " + playlists.length + " 个歌单");
      return { playlists: playlists };
    }

    /** 拉取一个 Apple Music 歌单内的歌曲(playlistSongs 能力,供「加入库」导入)。
     *  导入侧由核心 crossVerifySongs 逐首门禁核实,此处只如实返回源数据。 */
    async function playlistSongs(config, source, id) {
      if (source !== SOURCE) return { songs: [] };
      var lid = String(id || "").trim();
      if (!lid) return { songs: [] };
      if (!/^pl\./.test(lid)) lid = "pl." + lid; // 容错:搜索结果之外的裸 catalog id
      var raw = await fetchPlaylistSongsRaw(lid, 500);
      var songs = [];
      for (var i = 0; i < raw.length; i++) {
        songs.push({
          id: raw[i].songId,
          source: SOURCE,
          name: raw[i].title,
          artist: raw[i].artist,
          album: raw[i].album,
          duration: raw[i].durationSec,
          cover: raw[i].cover,
        });
      }
      host.log("Apple Music 歌单 " + lid + " 拉取 " + songs.length + " 首");
      return { songs: songs };
    }

    /** 首页本地歌单分区(localPlatformRecommend)：直接读取本插件每日同步入库的榜单歌单。
     *  零网络、同步秒回；未同步入库的榜单不展示。 */
    async function recommendLocal(config) {
      var chartIds = parseChartIds(config);
      var homeCount = Number(config && config.homeCount) || 6;
      var sortOrder = Number(config && config.sortOrder) || 34;
      var playlists = [];
      for (var i = 0; i < chartIds.length && playlists.length < homeCount; i++) {
        var cid = chartIds[i];
        var meta = CHARTS[cid];
        if (!meta) continue;
        if (meta.kind === "hot") {
          // 动态热门歌单:排行位次 1..N 的歌单 id 固定,逐个读本地库
          var n = Math.min(Math.max(parseInt(config && config.hotPlaylistCount, 10) || 10, 1), 30);
          for (var r = 1; r <= n && playlists.length < homeCount; r++) {
            try {
              var getOne = host.playlists.getMeta || host.playlists.get;
              var hp = await getOne(HOT_PREFIX + r);
              if (hp) playlists.push({ id: hp.id, name: hp.name || ("Apple Music·热门#" + r), coverArt: hp.cover_art ? ("pl-" + hp.id) : "", songCount: hp.song_count || 0 });
            } catch (e) { /* 单个读取失败跳过 */ }
          }
          continue;
        }
        try {
          var getOne = host.playlists.getMeta || host.playlists.get;
          var localPlId = meta.kind === "gmdl" ? chartPlId(cid) : (PLAYLIST_PREFIX + cid);
          var p = await getOne(localPlId);
          if (!p) continue; // 未同步入库 → 不在本地分区展示
          playlists.push({
            id: p.id,
            name: p.name || ("Apple Music·" + meta.name),
            coverArt: p.cover_art ? ("pl-" + p.id) : "",
            songCount: p.song_count || 0,
          });
        } catch (e) {
          // 单榜读取失败跳过，不影响其它榜
        }
      }
      host.log("Apple Music 榜单本地分区展示: " + playlists.length + " 个已入库榜单");
      return { channels: [{ source: SOURCE, name: "Apple Music 榜单", count: playlists.length, sortOrder: sortOrder, subtag: "每日更新", playlists: playlists }] };
    }

    return {
      /** 歌曲搜索(search 能力):核心导入门禁 crossVerifySongs 用同平台曲库逐首核实。 */
      async search(config, params) { return searchSongsImpl(config, params); },

      /** 歌曲搜索(songSearch 能力):参与歌曲页「聚合」搜索,也可单独选择本插件搜索。 */
      searchSongs: searchSongsImpl,

      /** 歌单搜索(playlistSearch):参与歌单页「聚合」搜索,也可单独选择本插件搜索。 */
      searchPlaylists: searchPlaylists,

      /** 歌单内歌曲(playlistSongs):供歌单搜索「加入库」导入(核心经门禁交叉核实)。 */
      playlistSongs: playlistSongs,

      /** 首页本地歌单分区(localPlatformRecommend)。 */
      recommendLocal: recommendLocal,

      /** 每日定时任务：抓取所有所选榜单/歌单 → 写入独立歌单 */
      runDailyJob: async function () {
      var config = host.config || {};
      var chartIds = parseChartIds(config);
      var cache = new Map();
      var totalEntries = 0, totalMatched = 0, totalOnline = 0, totalExternal = 0;
      var successCount = 0, taskCount = 0;
      var syncedCids = {}; // 本轮已成功同步的固定榜单 cid(供热门排行去重)
      var rateLimited = false; // 遇到上游 429 立即结束本轮剩余任务,不硬撞
      function isRateLimitedError(e) {
        var msg = String((e && e.message) || e || "");
        return /429|限流/.test(msg);
      }

      for (var i = 0; i < chartIds.length && !rateLimited; i++) {
        var cid = chartIds[i];
        var meta = CHARTS[cid];
        if (!meta) { host.log("Apple Music 未知榜单 " + cid + ",跳过"); continue; }
        try {
          if (meta.kind === "gmdl") {
            taskCount++;
            try {
              var qs = new URLSearchParams({ source: SOURCE, toplist_id: cid });
              var ghtml = await fetchText(baseOf(config) + "/music/toplist_songs?" + qs.toString(), { "User-Agent": UA });
              var gitems = parseGmdlCards(ghtml);
              if (!gitems.length) throw new Error("gmdl Apple Music " + meta.name + " 榜单无歌曲(可能不支持或接口变更)");
              var gresult = await processItems(gitems, cache);
              host.log("Apple Music " + meta.name + " 同步获取 " + gresult.entries.length + " 首(本地匹配 " + gresult.matched + " 首, 在线补全 " + gresult.online + " 首, 待补全 " + gresult.external + " 首)");
              await host.playlists.upsert(chartPlId(cid), {
                name: "Apple Music·" + meta.name,
                description: "Apple Music 排行榜 - " + meta.name + "，每日自动同步（gmdl）",
                entries: gresult.entries,
                sourcePlatform: SOURCE,
                sourceUrl: "gmdl://chart/apple/" + cid,
                matchProvider: "go-music-dl",
                skipAutoMatch: true,
              });
              totalEntries += gresult.entries.length;
              totalMatched += gresult.matched;
              totalOnline += gresult.online;
              totalExternal += gresult.external;
              successCount++;
            } catch (ge) {
              host.log("Apple Music " + (meta.name || cid) + " 同步失败: " + (ge.message || ge));
            }
            continue;
          }
          if (meta.kind === "hot") {
            // 动态热门歌单排行:RSS 取前 N 个官方歌单,逐一拉曲同步(排行位次=稳定歌单 id)
            var n = Math.min(Math.max(parseInt(config.hotPlaylistCount, 10) || 10, 1), 30);
            var hot = await fetchHotPlaylists(n);
            for (var h = 0; h < hot.length && !rateLimited; h++) {
              var hp = hot[h];
              taskCount++;
              // 与固定榜单同一歌单 → 收敛到固定榜单本地 id;该榜本轮已同步过则直接跳过
              var mappedCid = PLID_TO_CID[hp.plId] || null;
              if (mappedCid && syncedCids[mappedCid]) {
                host.log("Apple Music 热门#" + hp.rank + "「" + hp.name + "」= 固定榜单「" + CHARTS[mappedCid].name + "」,本轮已同步,跳过");
                continue;
              }
              var localId = mappedCid ? PLAYLIST_PREFIX + mappedCid : HOT_PREFIX + hp.rank;
              var dispName = mappedCid ? CHARTS[mappedCid].name : hp.name;
              try {
                var raw = await fetchPlaylistSongsRaw(hp.plId, 100);
                var processed = await processItems(raw, cache);
                await host.playlists.upsert(localId, {
                  name: "Apple Music·" + dispName,
                  description: "Apple Music 热门歌单排行 #" + hp.rank + " - " + dispName + "，每日自动同步",
                  entries: processed.entries,
                  coverUrl: artworkUrlOf(hp.artwork, 600),
                  sourcePlatform: SOURCE,
                  sourceUrl: "https://music.apple.com/cn/playlist/" + hp.plId,
                  matchProvider: "go-music-dl",
                  skipAutoMatch: true,
                });
                if (mappedCid) syncedCids[mappedCid] = true;
                totalEntries += processed.entries.length;
                totalMatched += processed.matched;
                totalOnline += processed.online;
                totalExternal += processed.external;
                successCount++;
                host.log("Apple Music 热门#" + hp.rank + "「" + dispName + "」同步 " + processed.entries.length + " 首(本地匹配 " + processed.matched + ", 在线补全 " + processed.online + ", 待补全 " + processed.external + ")" + (mappedCid ? " [并入固定榜单 " + mappedCid + "]" : ""));
              } catch (e) {
                host.log("Apple Music 热门#" + hp.rank + "「" + dispName + "」同步失败: " + (e.message || e));
                if (isRateLimitedError(e)) {
                  rateLimited = true;
                  host.log("Apple Music 触发 429 限流,本轮提前结束,剩余热门歌单留待下次每日同步");
                }
              }
            }
            continue;
          }
          taskCount++;
          var items = meta.kind === "chart" ? await fetchDailySongs() : await fetchPlaylistSongsRaw(meta.plId, 200);
          var result = await processItems(items, cache);
          // 官方歌单封面(charts 每日榜无歌单对象,保持歌内确定性选封)
          var coverUrl = meta.kind === "playlist" ? await fetchPlaylistCoverUrl(meta.plId) : "";
          host.log("Apple Music " + meta.name + " 同步获取 " + result.entries.length + " 首(本地匹配 " + result.matched + " 首, 在线补全 " + result.online + " 首, 待补全 " + result.external + " 首)");
          await host.playlists.upsert(PLAYLIST_PREFIX + cid, {
            name: "Apple Music·" + meta.name,
            description: "Apple Music 官方榜单 - " + meta.name + "，每日自动同步",
            entries: result.entries,
            coverUrl: coverUrl,
            sourcePlatform: SOURCE,
            sourceUrl: meta.kind === "playlist" ? ("https://music.apple.com/cn/playlist/" + meta.plId) : "https://music.apple.com/cn/new/top-charts",
            matchProvider: "go-music-dl",
            skipAutoMatch: true,
          });
          syncedCids[cid] = true;
          totalEntries += result.entries.length;
          totalMatched += result.matched;
          totalOnline += result.online;
          totalExternal += result.external;
          successCount++;
        } catch (e) {
          taskCount++;
          host.log("Apple Music " + (meta.name || cid) + " 同步失败: " + (e.message || e));
          if (isRateLimitedError(e)) {
            rateLimited = true;
            host.log("Apple Music 触发 429 限流,本轮提前结束,剩余榜单留待下次每日同步");
          }
        }
      }
      var summary = "Apple Music 榜单同步完成: " + successCount + "/" + taskCount + " 个任务, 共 " + totalEntries + " 首, 本地匹配 " + totalMatched + " 首, 在线补全 " + totalOnline + " 首, 待补全 " + totalExternal + " 首" + (rateLimited ? "(上游 429 限流,已提前结束本轮)" : "");
      host.log(summary);
      return summary;
      },
    };
  },
};
