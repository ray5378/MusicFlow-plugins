// ============================================================================
//  MusicFlow 外置插件：网易云音乐榜单 (recommender) — 数据源走 go-music-dl
// ----------------------------------------------------------------------------
//  通过局域网部署的 go-music-dl 服务拉取网易云排行榜(toplists/toplist_songs)，
//  同步到本地库。歌曲匹配/在线补全沿用主项目既有门禁逻辑(与 qq-chart 同语义)。
//  首页展示走「本地歌单(localPlatformRecommend)」：直接读本地库榜单歌单，
//  点开即本地播放；未匹配的占位条目由后端 auto-match 经 gmdl 补成可播行。
//
//  沙箱契约(QuickJS VM 内运行,拿不到 Node 能力):
//    - globalThis.__mfPlugin = { manifest, create(host) };
//    - 网络走 host.http(url, { method, headers, timeout });
//    - host.config 每次调用前刷新为最新插件配置。
// ============================================================================

globalThis.__mfPlugin = {
  manifest: {
    id: "netease-chart",
    name: "网易云榜单",
    version: "1.9.1",
    type: "recommender",
    playlistPolicy: "shared-source",
    schedules: true,
    description:
      "通过 go-music-dl 拉取网易云音乐排行榜（热歌榜、飙升榜、新歌榜等）并同步到本地库。支持多选榜单，歌曲按指纹去重，未匹配的条目由后端 auto-match 经 gmdl 补全为可播。首页以「本地歌单」分区展示，无需导入即可播放。",
    capabilities: ["localPlatformRecommend"],
    defaultEnabled: true,
    minAppVersion: "1.7.39",
    longRunning: { runDailyJob: 120000 },
    permissions: ["net", "storage", "songs:read", "songs:write", "playlists:write"],
    recommendCacheTtlSeconds: 120,
    author: "ray5378",
    homepage: "https://github.com/ray5378/MusicFlow-plugins",
    downloadUrl: "https://github.com/ray5378/MusicFlow-plugins/releases/download/netease-chart-v1.7.1/netease-chart.tar.gz",
    configSchema: [
      {
        key: "baseUrl",
        label: "go-music-dl 服务地址",
        group: "backend",
        type: "url",
        required: true,
        default: "http://192.168.10.240:18180",
        help: "go-music-dl 网页服务地址（榜单数据取链共用），如 http://192.168.1.10:18180",
      },
      {
        key: "chartIds",
        label: "选择榜单（可多选）",
        type: "multiselect",
        required: true,
        options: [
          { value: "19723756", label: "飙升榜" },
          { value: "3779629", label: "新歌榜" },
          { value: "2884035", label: "原创榜" },
          { value: "3778678", label: "热歌榜" },
          { value: "71384707", label: "网易云古典榜" },
          { value: "1978921795", label: "网易云电音榜" },
          { value: "991319590", label: "网易云中文说唱榜" },
          { value: "18663724097", label: "原创潜力榜" },
          { value: "18512097939", label: "荣耀音乐热歌榜" },
          { value: "18478568150", label: "小天才热歌榜" },
          { value: "18176153161", label: "实时分享榜" },
          { value: "14028249541", label: "网易云全球说唱榜" },
          { value: "13372522766", label: "潮流风向榜" },
          { value: "12911403728", label: "音乐合伙人推荐榜" },
          { value: "12911589513", label: "音乐合伙人热歌榜" },
          { value: "12911619970", label: "音乐合伙人留名榜" },
          { value: "12911379734", label: "音乐合伙人高分新歌榜" },
          { value: "12768855486", label: "音乐合伙人高分榜" },
          { value: "5453912201", label: "黑胶VIP爱听榜" },
          { value: "71385702", label: "网易云ACG榜" },
          { value: "745956260", label: "网易云韩语榜" },
          { value: "180106", label: "UK排行榜周榜" },
          { value: "60198", label: "美国Billboard榜" },
          { value: "3812895", label: "Beatport全球电子舞曲榜" },
          { value: "21845217", label: "KTV唛榜" },
          { value: "60131", label: "日本Oricon榜" },
          { value: "2809513713", label: "网易云欧美热歌榜" },
          { value: "2809577409", label: "网易云欧美新歌榜" },
          { value: "27135204", label: "法国" },
          { value: "3001835560", label: "网易云ACG动画榜" },
          { value: "3001795926", label: "网易云ACG游戏榜" },
          { value: "3001890046", label: "网易云ACG VOCALOID榜" },
          { value: "5059644681", label: "网易云日语榜" },
          { value: "5059633707", label: "网易云摇滚榜" },
          { value: "5059642708", label: "网易云国风榜" },
          { value: "5338990334", label: "潜力爆款榜" },
          { value: "5059661515", label: "网易云民谣榜" },
          { value: "6688069460", label: "听歌识曲榜" },
          { value: "6723173524", label: "网络热歌榜" },
          { value: "6732051320", label: "俄语榜" },
          { value: "6732014811", label: "越南语榜" },
          { value: "6886768100", label: "中文慢摇DJ榜" },
          { value: "6939992364", label: "俄罗斯top" },
          { value: "7095271308", label: "泰语榜" },
          { value: "7356827205", label: "BEAT排行榜" },
          { value: "7325478166", label: "星云榜VOL.31" },
          { value: "7603212484", label: "LOOK直播歌曲榜" },
          { value: "7775163417", label: "赏音榜" },
          { value: "7785123708", label: "黑胶VIP新歌榜" },
          { value: "7785066739", label: "黑胶VIP热歌榜" },
          { value: "7785091694", label: "黑胶VIP爱搜榜" },
          { value: "8246775932", label: "实时热度榜" },
          { value: "8537588450", label: "喜力®星电音派对潮音榜" },
          { value: "8661209031", label: "乐夏榜" },
          { value: "8703179781", label: "特斯拉车友爱听榜" },
          { value: "8703052295", label: "理想车友爱听榜" },
          { value: "8702582160", label: "比亚迪车友爱听榜" },
          { value: "8703220480", label: "蔚来车友爱听榜" },
          { value: "8702982391", label: "极氪车友爱听榜" },
          { value: "8532443277", label: "蛋仔派对听歌榜" },
          { value: "9651277674", label: "AI歌曲榜" },
          { value: "10131772880", label: "昊铂车友爱听榜" },
          { value: "10162841534", label: "埃安车友爱听榜" },
          { value: "12225155968", label: "欧美R&B榜" },
          { value: "12344472377", label: "黑胶VIP限免榜" },
          { value: "12717025277", label: "吉利车友爱听榜" },
        ],
        default: ["3778678"],
        help: "选择要同步的网易云排行榜，可以多选",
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
        default: 32,
        help: "数值越小越靠前。榜单类插件按此值在首页「本地歌单」分区排列(1~100)",
      },
      {
        key: "scheduleEnabled",
        label: "参与每日定时同步",
        group: "schedule",
        type: "switch",
        default: true,
        help: "关闭后，每天定点那次自动同步会跳过本插件（手动刷新按钮仍然可用）。",
      },
      {
        key: "runOnBoot",
        label: "容器启动时拉取一次",
        group: "schedule",
        type: "switch",
        default: false,
        help: "打开后，MusicFlow 每次启动/重启会补拉一次本插件的歌单（适合榜单类插件保持最新）。",
      },
      {
        "key": "syncCronEnabled",
        "label": "启用自定义 cron 定时同步",
        "group": "schedule",
        "type": "switch",
        "default": false,
        "help": "打开后按下方 cron 表达式定时执行本插件的同步。这是本插件自己的定时，与系统设置里的「每日定时同步」全局任务相互独立：不受其执行时刻和总开关影响，也不替代原来的「参与每日定时同步」开关。默认关闭。"
      },
      {
        "key": "syncCronExpr",
        "label": "cron 表达式（自定义定时）",
        "group": "schedule",
        "type": "text",
        "help": "标准 5 段 cron：分 时 日 月 周（服务器本地时区，分钟粒度）。例：0 4 * * *（每天 04:00）。支持 *、*/n、a、a-b、a-b/n 和逗号列表；不支持 ? L W # 与英文别名。仅在上方开关打开后生效；保存时会校验，非法表达式无法保存。"
      }
    ],
    documentation:
      "### 功能介绍\n通过 go-music-dl 拉取网易云音乐排行榜并同步到本地音乐库，支持多选榜单，歌曲按指纹去重。首页「本地歌单」分区直接展示已入库榜单，无需导入即可播放。\n\n### 配置说明\n- 填写 go-music-dl 服务地址；\n- 选择要同步的榜单，可以多选；\n- 配置首页展示数量与排序。\n\n### 自定义 cron 定时同步（与全局每日定时任务的区别）\n本插件除了参与系统设置里的「每日定时同步」全局任务（每天定点，受全局总开关与「参与每日定时同步」开关控制）外，还支持**本插件自己的 cron 定时**：在插件配置页「定时同步」分组打开「启用自定义 cron 定时同步」并填写 cron 表达式即可。\n- 两者**相互独立**：不受系统设置里的全局每日时刻与总开关影响，也不替代「参与每日定时同步」；同一分钟撞车时由任务串行锁跳过第二次。\n- cron 为标准 5 段（分 时 日 月 周，服务器本地时区，分钟粒度），如 `0 4 * * *` 表示每天 04:00；不支持 `? L W #` 与英文别名。\n- 到点复用宿主任务通道执行 `runDailyJob`（串行、任务落库、失败重试/熔断）；首次开启只登记基线，关闭后重新打开不补跑；表达式非法无法保存。",
    i18n: {
      en: {
        name: "NetEase Cloud Charts",
        description: "Fetches NetEase Cloud Music top charts via go-music-dl and syncs them into the local library. Multi-select charts, fingerprint-based dedup, unmatched tracks backfilled by backend auto-match through gmdl. Shown in the \"Local Playlists\" section on the home page.",
        groups: { backend: "Backend", recommend: "Recommend", schedule: "Scheduling" },
        fields: {
          baseUrl: { label: "go-music-dl service URL", help: "URL of the go-music-dl web service (chart data and stream share it), e.g. http://192.168.1.10:18180" },
          chartIds: {
            label: "Select charts (multi-select)",
            help: "Select which 网易云 charts to sync (multi-select)",
            options: { "19723756": "飙升榜", "3779629": "新歌榜", "2884035": "原创榜", "3778678": "热歌榜", "71384707": "网易云古典榜", "1978921795": "网易云电音榜", "991319590": "网易云中文说唱榜", "18663724097": "原创潜力榜", "18512097939": "荣耀音乐热歌榜", "18478568150": "小天才热歌榜", "18176153161": "实时分享榜", "14028249541": "网易云全球说唱榜", "13372522766": "潮流风向榜", "12911403728": "音乐合伙人推荐榜", "12911589513": "音乐合伙人热歌榜", "12911619970": "音乐合伙人留名榜", "12911379734": "音乐合伙人高分新歌榜", "12768855486": "音乐合伙人高分榜", "5453912201": "黑胶VIP爱听榜", "71385702": "网易云ACG榜", "745956260": "网易云韩语榜", "180106": "UK排行榜周榜", "60198": "美国Billboard榜", "3812895": "Beatport全球电子舞曲榜", "21845217": "KTV唛榜", "60131": "日本Oricon榜", "2809513713": "网易云欧美热歌榜", "2809577409": "网易云欧美新歌榜", "27135204": "法国", "3001835560": "网易云ACG动画榜", "3001795926": "网易云ACG游戏榜", "3001890046": "网易云ACG VOCALOID榜", "5059644681": "网易云日语榜", "5059633707": "网易云摇滚榜", "5059642708": "网易云国风榜", "5338990334": "潜力爆款榜", "5059661515": "网易云民谣榜", "6688069460": "听歌识曲榜", "6723173524": "网络热歌榜", "6732051320": "俄语榜", "6732014811": "越南语榜", "6886768100": "中文慢摇DJ榜", "6939992364": "俄罗斯top", "7095271308": "泰语榜", "7356827205": "BEAT排行榜", "7325478166": "星云榜VOL.31", "7603212484": "LOOK直播歌曲榜", "7775163417": "赏音榜", "7785123708": "黑胶VIP新歌榜", "7785066739": "黑胶VIP热歌榜", "7785091694": "黑胶VIP爱搜榜", "8246775932": "实时热度榜", "8537588450": "喜力®星电音派对潮音榜", "8661209031": "乐夏榜", "8703179781": "特斯拉车友爱听榜", "8703052295": "理想车友爱听榜", "8702582160": "比亚迪车友爱听榜", "8703220480": "蔚来车友爱听榜", "8702982391": "极氪车友爱听榜", "8532443277": "蛋仔派对听歌榜", "9651277674": "AI歌曲榜", "10131772880": "昊铂车友爱听榜", "10162841534": "埃安车友爱听榜", "12225155968": "欧美R&B榜", "12344472377": "黑胶VIP限免榜", "12717025277": "吉利车友爱听榜" },
          },
          homeCount: { label: "Home playlists shown", help: "How many imported charts to show in the \"Local Playlists\" section on the home page (1~50, default 6)" },
          sortOrder: { label: "Home display order", help: "Lower value sorts first. Chart plugins are arranged by this value in the \"Local Playlists\" section (1~100)" },
          scheduleEnabled: { label: "Participate in daily scheduled sync", help: "When off, the daily auto-sync will skip this plugin (the manual refresh button still works)." },
          runOnBoot: { label: "Fetch once on container startup", help: "When on, MusicFlow will fetch this plugin playlists once on every start/restart." },
          "syncCronEnabled": {
            "label": "Enable custom cron sync",
            "help": "When on, syncs this plugin on the cron expression below. This is a per-plugin schedule, independent of the global \"Daily Scheduled Sync\" in system settings: it is not affected by the global time or master switch, and does not replace the \"Participate in daily scheduled sync\" switch. Off by default."
          },
          "syncCronExpr": {
            "label": "Cron expression (custom schedule)",
            "help": "Standard 5-field cron: minute hour day month weekday (server local time, minute granularity). Example: 0 4 * * * (04:00 daily). Supports *, */n, a, a-b, a-b/n and comma lists; ? L W # and English aliases are not supported. Only takes effect when the switch above is on; validated on save, invalid expressions cannot be saved."
          }
        },
        documentation: "### Features\nFetches NetEase Cloud Music top charts via go-music-dl and syncs them into the local library. Multi-select charts, fingerprint-based dedup, unmatched tracks backfilled by backend auto-match through gmdl. Shown in the \"Local Playlists\" section on the home page.\n\n### Custom cron sync (different from the global daily scheduled task)\nBesides the global \"Daily Scheduled Sync\" in system settings (fixed daily time, controlled by the global master switch and the \"Participate in daily scheduled sync\" switch), this plugin also supports **its own cron schedule**: enable \"Enable custom cron sync\" and fill in a cron expression under the \"Scheduling\" group on the plugin config page.\n- The two are **independent**: this schedule is not affected by the global daily time or master switch, and does not replace \"Participate in daily scheduled sync\"; if both fire in the same minute, the per-plugin job lock skips the second run.\n- Standard 5-field cron (minute hour day month weekday, server local time, minute granularity), e.g. `0 4 * * *` means 04:00 daily; `? L W #` and English aliases are not supported.\n- Fires the plugin's `runDailyJob` through the host task channel (serial lock, task persistence, retry/circuit-breaker); first enable only records a baseline, re-enabling after off does not catch up, and invalid expressions cannot be saved.",
      },
    },
  },

  create(host) {
    var PLATFORM = "netease";
    var PLATFORM_CN = "网易云";
    var PLAYLIST_PREFIX = "pl-netease-chart-";
    var CHART_NAME = {
      "19723756": "飙升榜",
      "3779629": "新歌榜",
      "2884035": "原创榜",
      "3778678": "热歌榜",
      "71384707": "网易云古典榜",
      "1978921795": "网易云电音榜",
      "991319590": "网易云中文说唱榜",
      "18663724097": "原创潜力榜",
      "18512097939": "荣耀音乐热歌榜",
      "18478568150": "小天才热歌榜",
      "18176153161": "实时分享榜",
      "14028249541": "网易云全球说唱榜",
      "13372522766": "潮流风向榜",
      "12911403728": "音乐合伙人推荐榜",
      "12911589513": "音乐合伙人热歌榜",
      "12911619970": "音乐合伙人留名榜",
      "12911379734": "音乐合伙人高分新歌榜",
      "12768855486": "音乐合伙人高分榜",
      "5453912201": "黑胶VIP爱听榜",
      "71385702": "网易云ACG榜",
      "745956260": "网易云韩语榜",
      "180106": "UK排行榜周榜",
      "60198": "美国Billboard榜",
      "3812895": "Beatport全球电子舞曲榜",
      "21845217": "KTV唛榜",
      "60131": "日本Oricon榜",
      "2809513713": "网易云欧美热歌榜",
      "2809577409": "网易云欧美新歌榜",
      "27135204": "法国",
      "3001835560": "网易云ACG动画榜",
      "3001795926": "网易云ACG游戏榜",
      "3001890046": "网易云ACG VOCALOID榜",
      "5059644681": "网易云日语榜",
      "5059633707": "网易云摇滚榜",
      "5059642708": "网易云国风榜",
      "5338990334": "潜力爆款榜",
      "5059661515": "网易云民谣榜",
      "6688069460": "听歌识曲榜",
      "6723173524": "网络热歌榜",
      "6732051320": "俄语榜",
      "6732014811": "越南语榜",
      "6886768100": "中文慢摇DJ榜",
      "6939992364": "俄罗斯top",
      "7095271308": "泰语榜",
      "7356827205": "BEAT排行榜",
      "7325478166": "星云榜VOL.31",
      "7603212484": "LOOK直播歌曲榜",
      "7775163417": "赏音榜",
      "7785123708": "黑胶VIP新歌榜",
      "7785066739": "黑胶VIP热歌榜",
      "7785091694": "黑胶VIP爱搜榜",
      "8246775932": "实时热度榜",
      "8537588450": "喜力®星电音派对潮音榜",
      "8661209031": "乐夏榜",
      "8703179781": "特斯拉车友爱听榜",
      "8703052295": "理想车友爱听榜",
      "8702582160": "比亚迪车友爱听榜",
      "8703220480": "蔚来车友爱听榜",
      "8702982391": "极氪车友爱听榜",
      "8532443277": "蛋仔派对听歌榜",
      "9651277674": "AI歌曲榜",
      "10131772880": "昊铂车友爱听榜",
      "10162841534": "埃安车友爱听榜",
      "12225155968": "欧美R&B榜",
      "12344472377": "黑胶VIP限免榜",
      "12717025277": "吉利车友爱听榜",
    };

    function baseOf(config) {
      return String((config && config.baseUrl) || "http://192.168.10.240:18180").replace(/\/+$/, "");
    }

    function norm(s) {
      return String(s || "").toLowerCase().replace(/[^\w\u4e00-\u9fa5]/g, "");
    }

    function decodeEntities(s) {
      return String(s == null ? "" : s)
        .replace(/&#34;/g, '"').replace(/&#39;/g, "'").replace(/&quot;/g, '"')
        .replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">")
        .replace(/&#(\d+);/g, function (_, d) { try { return String.fromCharCode(parseInt(d, 10)); } catch (e) { return _; } });
    }

    async function httpText(url, timeout) {
      var r = await host.http(url, {
        method: "GET",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; MusicFlow/1.0)" },
        timeout: timeout || 30000,
      });
      if (!r.ok) throw new Error("HTTP " + (r.status == null ? "?" : r.status) + ": " + url);
      return String(r.body || "");
    }

    function attr(tag, name) {
      var re = new RegExp('\\b' + name + '="([^"]*)"');
      var m = re.exec(tag);
      return m ? decodeEntities(m[1]) : "";
    }

    /** 解析 /music/toplist_songs 页面里的 song-card 为歌曲数组 */
    function parseSongCards(html) {
      var out = [];
      var cardRe = /<li\s+class="song-card"([\s\S]*?)>/g;
      var m;
      while ((m = cardRe.exec(html)) !== null) {
        var block = m[1];
        var name = attr(block, "data-name");
        if (!name) continue;
        out.push({
          id: attr(block, "data-id"),
          source: attr(block, "data-source") || PLATFORM,
          name: name,
          artist: attr(block, "data-artist"),
          album: attr(block, "data-album"),
          duration: (parseInt(attr(block, "data-duration"), 10) || 0) * 1000, // 秒 → 毫秒
          cover: attr(block, "data-cover"),
        });
      }
      return out;
    }

    async function matchLocal(title, artist, album, durationMs, cache) {
      try {
        if (host.songs && typeof host.songs.match === "function") {
          var hostHit = await host.songs.match([{ title: title, artist: artist, album: album, duration: durationMs > 0 ? Math.round(durationMs / 1000) : 0 }]);
          if (Array.isArray(hostHit)) return hostHit[0] || null;
        }
      } catch (e) { /* 回退本地匹配 */ }
      var key = String(title || "") + "|" + String(artist || "") + "|" + String(album || "");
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

    async function completeOnline(title, artist, album, durationMs, remoteId) {
      try {
        var res = await host.sources.complete({
          artist: artist, title: title,
          album: album || "",
          duration: durationMs > 0 ? Math.round(durationMs / 1000) : 0,
          sourceId: "go-music-dl",
          source: PLATFORM,
          remoteId: remoteId ? String(remoteId) : "",
        });
        return res && res.songId ? res.songId : null;
      } catch (e) { return null; }
    }

    /** 抓单个榜单 → 处理成 entries；榜单内按 fingerprint 去重。
     *  跨榜单不去重：后端按 songId 复用保证「同一首歌只入库一次、可属多个歌单」，
     *  插件若跨榜单去重会导致飙升榜/新歌榜等因与热歌榜重合而缺歌。 */
    async function fetchAndProcess(chartId, cache) {
      var chartName = CHART_NAME[chartId] || ("榜单 " + chartId);
      var qs = new URLSearchParams({ source: PLATFORM, toplist_id: chartId });
      var html = await httpText(baseOf(host.config) + "/music/toplist_songs?" + qs.toString(), 40000);
      var songsArr = parseSongCards(html);
      if (!songsArr.length) throw new Error("gmdl " + PLATFORM_CN + chartName + " 榜单无歌曲(可能不支持或接口变更)");
      var entries = [], matched = 0, online = 0, external = 0, dedup = 0;
      var fpSeen = new Set(); // 仅本榜单内去重（榜单自身若有重复条目）
      var items = [];
      for (var i = 0; i < songsArr.length; i++) {
        var s0 = songsArr[i];
        var title0 = String(s0.name || "").trim();
        if (!title0) continue;
        var artist0 = String(s0.artist || "").trim();
        var album0 = String(s0.album || "").trim();
        var fp = norm(title0) + "|" + norm(artist0) + "|" + norm(album0);
        if (fpSeen.has(fp)) { dedup++; continue; }
        fpSeen.add(fp);
        items.push({
          id: s0.id || "",
          title: title0, artist: artist0, album: album0,
          duration: s0.duration || 0,
          extId: PLATFORM + ":" + s0.id,
        });
      }
      // 上轮歌单已绑定映射(external_song_id → song_id):命中且歌曲仍存在时直接复用,
      // 不再重新匹配/在线补全(跨轮增量;与宿主 upsert 的增量 diff 配套)。
      var prevMap = {};
      try {
        if (typeof host.playlists.get === "function") {
          var prevPl = await host.playlists.get(PLAYLIST_PREFIX + chartId);
          var prevEntries = prevPl && prevPl.entries;
          if (Array.isArray(prevEntries)) {
            for (var j = 0; j < prevEntries.length; j++) {
              var pe = prevEntries[j];
              var pExt = pe.external_song_id || pe.externalSongId;
              var pSid = pe.song_id || pe.songId;
              if (pExt && pSid) prevMap[String(pExt)] = String(pSid);
            }
          }
        }
      } catch (e) { prevMap = {}; }
      // 批量库内匹配(一次宿主调用,替代逐首 matchLocal 跨 VM 往返);旧宿主无 match 时回退逐首。
      var batchHits = null;
      if (items.length && host.songs && typeof host.songs.match === "function") {
        try {
          var hr = await host.songs.match(items.map(function (it) {
            return { title: it.title, artist: it.artist, album: it.album, duration: it.duration > 0 ? Math.round(it.duration / 1000) : 0 };
          }));
          if (Array.isArray(hr) && hr.length === items.length) batchHits = hr;
        } catch (e) { batchHits = null; }
      }
      var pendingComplete = [];
      for (var k = 0; k < items.length; k++) {
        var it = items[k];
        var localId = batchHits ? batchHits[k] : null;
        if (!localId && !batchHits) {
          try { localId = await matchLocal(it.title, it.artist, it.album, it.duration, cache); } catch (e) { localId = null; }
        }
        if (!localId && prevMap[it.extId] && host.songs && typeof host.songs.getById === "function") {
          try {
            var bound = prevMap[it.extId];
            var ex = await host.songs.getById(bound);
            if (ex && ex.id) localId = bound;
          } catch (e) { /* 绑定失效则回退在线补全 */ }
        }
        if (localId) {
          entries.push({
            songId: localId, externalSongId: it.extId,
            externalTitle: it.title, externalArtist: it.artist, externalAlbum: it.album, externalDuration: it.duration,
          });
          matched++; continue;
        }
        // 待在线补全:先占位,循环结束后一次 completeBatch 批量补全 + 批量入库
        // (宿主侧搜索串行,命中候选合并为一次 importOnlineSongs,减少事务/预载/封面回填)
        var pendingEntry = {
          externalSongId: it.extId,
          externalTitle: it.title, externalArtist: it.artist, externalAlbum: it.album, externalDuration: it.duration,
        };
        entries.push(pendingEntry);
        pendingComplete.push({ entry: pendingEntry, it: it });
      }
      if (pendingComplete.length) {
        var batchDone = false;
        if (host.sources && typeof host.sources.completeBatch === "function") {
          try {
            var br = await host.sources.completeBatch(pendingComplete.map(function (p) {
              return {
                artist: p.it.artist, title: p.it.title,
                album: p.it.album || "",
                duration: p.it.duration > 0 ? Math.round(p.it.duration / 1000) : 0,
                sourceId: "go-music-dl",
                source: PLATFORM,
                remoteId: p.it.id ? String(p.it.id) : "",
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
            try { oneId = await completeOnline(pendingComplete[q2].it.title, pendingComplete[q2].it.artist, pendingComplete[q2].it.album, pendingComplete[q2].it.duration, pendingComplete[q2].it.id); } catch (e) { oneId = null; }
            if (oneId) { pendingComplete[q2].entry.songId = oneId; online++; }
            else { external++; }
          }
        }
      }
      return { chartName: chartName, entries: entries, matched: matched, online: online, external: external, dedup: dedup };
    }

    function parseChartIds(config) {
      var raw = config && config.chartIds;
      if (!raw) return ["16"];
      if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
      if (typeof raw === "string") return raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      return ["16"];
    }

    return {
      async recommendLocal(config) {
        var chartIds = parseChartIds(config);
        var homeCount = Number(config && config.homeCount) || 6;
        var sortOrder = Number(config && config.sortOrder) || 32;
        var playlists = [];
        for (var i = 0; i < chartIds.length && playlists.length < homeCount; i++) {
          var cid = chartIds[i];
          try {
            var getOne = host.playlists.getMeta || host.playlists.get;
            var p = await getOne(PLAYLIST_PREFIX + cid);
            if (!p) continue;
            playlists.push({
              id: p.id,
              name: p.name || (PLATFORM_CN + "音乐·" + (CHART_NAME[cid] || cid)),
              coverArt: p.cover_art ? ("pl-" + p.id) : "",
              songCount: p.song_count || 0,
            });
          } catch (e) { /* 单榜读取失败跳过 */ }
        }
        host.log(PLATFORM_CN + "音乐榜单本地分区展示: " + playlists.length + " 个已入库榜单");
        return { channels: [{ source: PLATFORM, name: PLATFORM_CN + "音乐榜单", count: playlists.length, sortOrder: sortOrder, subtag: "每日更新", playlists: playlists }] };
      },

      runDailyJob: async function () {
        var config = host.config || {};
        var chartIds = parseChartIds(config);
        if (!baseOf(config)) { host.log(PLATFORM_CN + "音乐榜单跳过：未配置 go-music-dl 服务地址"); return "跳过：缺少 baseUrl"; }
        var cache = new Map();
        var totalEntries = 0, totalMatched = 0, totalOnline = 0, totalExternal = 0, totalDedup = 0;
        var successCount = 0;
        for (var i = 0; i < chartIds.length; i++) {
          var cid = chartIds[i];
          var cname = CHART_NAME[cid] || ("榜单 " + cid);
          try {
            var result = await fetchAndProcess(cid, cache);
            host.log(PLATFORM_CN + "音乐 " + result.chartName + " 同步获取 " + result.entries.length + " 首(本地匹配 " + result.matched + ", 在线补全 " + result.online + ", 待补全 " + result.external + ", 去重 " + result.dedup + ")");
            await host.playlists.upsert(PLAYLIST_PREFIX + cid, {
              name: PLATFORM_CN + "音乐·" + result.chartName,
              description: PLATFORM_CN + "音乐排行榜 - " + result.chartName + "，每日自动同步（gmdl）",
              entries: result.entries,
              matchProvider: "go-music-dl",
              sourcePlatform: PLATFORM,
              sourceUrl: "gmdl://chart/" + PLATFORM + "/" + cid,
              skipAutoMatch: true,
            });
            totalEntries += result.entries.length;
            totalMatched += result.matched;
            totalOnline += result.online;
            totalExternal += result.external;
            totalDedup += result.dedup;
            successCount++;
          } catch (e) {
            host.log(PLATFORM_CN + "音乐" + (CHART_NAME[cid] || cid) + "同步失败: " + (e.message || e));
          }
        }
        var summary = PLATFORM_CN + "音乐榜单同步完成: " + successCount + "/" + chartIds.length + " 个榜单, 共 " + totalEntries + " 首, 本地匹配 " + totalMatched + ", 在线补全 " + totalOnline + ", 待补全 " + totalExternal + ", 去重 " + totalDedup;
        host.log(summary);
        return summary;
      },
    };
  },
};
