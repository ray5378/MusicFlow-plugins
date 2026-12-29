// ============================================================================
//  MusicFlow 外置插件：汽水音乐榜单 (recommender) — 数据源走 go-music-dl
// ----------------------------------------------------------------------------
//  通过局域网部署的 go-music-dl 服务拉取汽水排行榜(toplists/toplist_songs)，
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
    id: "soda-chart",
    name: "汽水音乐榜单",
    version: "1.1.0",
    type: "recommender",
    playlistPolicy: "shared-source",
    schedules: true,
    description:
      "通过 go-music-dl 拉取汽水音乐排行榜（热歌榜、飙升榜、新歌榜等）并同步到本地库。支持多选榜单，歌曲按指纹去重，未匹配的条目由后端 auto-match 经 gmdl 补全为可播。首页以「本地歌单」分区展示，无需导入即可播放。",
    capabilities: ["localPlatformRecommend"],
    defaultEnabled: false,
    minAppVersion: "1.7.39",
    longRunning: { runDailyJob: 180000 },
    permissions: ["net", "storage", "songs:read", "songs:write", "playlists:write"],
    recommendCacheTtlSeconds: 120,
    author: "ray5378",
    homepage: "https://github.com/ray5378/MusicFlow-plugins",
    downloadUrl: "https://github.com/ray5378/MusicFlow-plugins/releases/download/soda-chart-v1.0.0/soda-chart.tar.gz",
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
          { value: "7036274230471712007", label: "热歌榜" },
          { value: "7060812597884869927", label: "新歌榜" },
          { value: "7061475546400005410", label: "欧美榜" },
          { value: "7415959718721494311", label: "音乐人歌曲榜" },
          { value: "7031084003571091493", label: "轻柔纯音｜让温柔入侵你睡眠网络" },
          { value: "7031089147701266445", label: "Call me in the rain｜与雨有关的摇滚乐" },
          { value: "7031089117812344840", label: "不插电Acoustic | 褪去华饰,拥抱本真！" },
          { value: "7031087107562145800", label: "「健身运动电音」声音空间请保持自律" },
          { value: "7096700219496368135", label: "日本乐队| 劲酷の霓虹全女子摇滚乐" },
          { value: "7031088090098354189", label: "别做废柴了 一起学习吧" },
          { value: "7031088090098731021", label: "治愈系 ｜ “见一面吧 在这个秋天 ”" },
          { value: "7031074411756374052", label: "欧美流行｜你叫不上名但一定听过的歌" },
          { value: "7031085158875154440", label: "化妆 Vlog ：还原美貌时刻的BGM" },
          { value: "7031083068073199629", label: "那些温柔了时光的日语歌单~" },
          { value: "7031087145604171783", label: "摇滚城市图鉴｜成都乐队不完全收听指南vol2" },
          { value: "7031088062089201695", label: "「轻柔音乐自习室」沉浸在惬意学习时光里" },
          { value: "7031086059618879502", label: "《将夜》电视剧插曲/纯音乐合集" },
          { value: "7031087107561572360", label: "国产说唱精选｜你一定能够成为想要成为的人" },
          { value: "7031097431232350222", label: "伤感R&B｜热情总会变冷淡且释然" },
          { value: "7031096374515812389", label: "「烦恼粉碎机」带上耳机告别不开心" },
          { value: "7031095503208548359", label: "中国摇滚乐｜永远年轻 永远热泪盈眶" },
          { value: "7031097410634303502", label: "寂寞民谣｜听着听着就哭了" },
          { value: "7031097431232710670", label: "「心碎晚安」你短暂出现  我一直怀念" },
          { value: "7031096410419447838", label: "汽水编辑 | 国风电音精选" },
          { value: "7031088062089381919", label: "祝我们在生命中的夏日永远年轻ε٩(๑> ₃ <)۶з！" },
          { value: "7031092509796108325", label: "我猜到了开头，却猜错了结尾" },
          { value: "7031083004064319525", label: "欧美说唱Trap系列 |  【旋律陷阱】" },
          { value: "7031097431232694286", label: "【电音】：想要游戏打的好，电音神曲少不了" },
          { value: "7031097461183875079", label: "沉浸式声音美学｜Sigur Rós 冰岛后摇" },
          { value: "7031092542315186189", label: "汽水编辑 | 迪士尼经典OST" },
          { value: "7031085158876366856", label: "【德语】小众情调，不可错过" },
          { value: "7031100241770006535", label: "汽水编辑 | 欧美EDM电音精选" },
          { value: "7031095542973401096", label: "「清爽电音」沁凉律动 轻盈一夏" },
          { value: "7031088090097682445", label: "欧美动感 | 邀你前往Party tonight" },
        ],
        default: ["7036274230471712007", "7060812597884869927"],
        help: "选择要同步的汽水排行榜，可以多选",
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
      "### 功能介绍\n通过 go-music-dl 拉取汽水音乐排行榜并同步到本地音乐库，支持多选榜单，歌曲按指纹去重。首页「本地歌单」分区直接展示已入库榜单，无需导入即可播放。\n\n### 配置说明\n- 填写 go-music-dl 服务地址；\n- 选择要同步的榜单，可以多选；\n- 配置首页展示数量与排序。\n\n### 自定义 cron 定时同步（与全局每日定时任务的区别）\n本插件除了参与系统设置里的「每日定时同步」全局任务（每天定点，受全局总开关与「参与每日定时同步」开关控制）外，还支持**本插件自己的 cron 定时**：在插件配置页「定时同步」分组打开「启用自定义 cron 定时同步」并填写 cron 表达式即可。\n- 两者**相互独立**：不受系统设置里的全局每日时刻与总开关影响，也不替代「参与每日定时同步」；同一分钟撞车时由任务串行锁跳过第二次。\n- cron 为标准 5 段（分 时 日 月 周，服务器本地时区，分钟粒度），如 `0 4 * * *` 表示每天 04:00；不支持 `? L W #` 与英文别名。\n- 到点复用宿主任务通道执行 `runDailyJob`（串行、任务落库、失败重试/熔断）；首次开启只登记基线，关闭后重新打开不补跑；表达式非法无法保存。",
    i18n: {
      en: {
        name: "Soda Music Charts",
        description: "Fetches Soda Music top charts via go-music-dl and syncs them into the local library. Multi-select charts, fingerprint-based dedup, unmatched tracks backfilled by backend auto-match through gmdl. Shown in the \"Local Playlists\" section on the home page.",
        groups: { backend: "Backend", recommend: "Recommend", schedule: "Scheduling" },
        fields: {
          baseUrl: { label: "go-music-dl service URL", help: "URL of the go-music-dl web service (chart data and stream share it), e.g. http://192.168.1.10:18180" },
          chartIds: {
            label: "Select charts (multi-select)",
            help: "Select which Soda Music charts to sync (multi-select)",
            options: { "7036274230471712007": "热歌榜", "7060812597884869927": "新歌榜", "7061475546400005410": "欧美榜", "7415959718721494311": "音乐人歌曲榜", "7031084003571091493": "轻柔纯音｜让温柔入侵你睡眠网络", "7031089147701266445": "Call me in the rain｜与雨有关的摇滚乐", "7031089117812344840": "不插电Acoustic | 褪去华饰,拥抱本真！", "7031087107562145800": "「健身运动电音」声音空间请保持自律", "7096700219496368135": "日本乐队| 劲酷の霓虹全女子摇滚乐", "7031088090098354189": "别做废柴了 一起学习吧", "7031088090098731021": "治愈系 ｜ “见一面吧 在这个秋天 ”", "7031074411756374052": "欧美流行｜你叫不上名但一定听过的歌", "7031085158875154440": "化妆 Vlog ：还原美貌时刻的BGM", "7031083068073199629": "那些温柔了时光的日语歌单~", "7031087145604171783": "摇滚城市图鉴｜成都乐队不完全收听指南vol2", "7031088062089201695": "「轻柔音乐自习室」沉浸在惬意学习时光里", "7031086059618879502": "《将夜》电视剧插曲/纯音乐合集", "7031087107561572360": "国产说唱精选｜你一定能够成为想要成为的人", "7031097431232350222": "伤感R&B｜热情总会变冷淡且释然", "7031096374515812389": "「烦恼粉碎机」带上耳机告别不开心", "7031095503208548359": "中国摇滚乐｜永远年轻 永远热泪盈眶", "7031097410634303502": "寂寞民谣｜听着听着就哭了", "7031097431232710670": "「心碎晚安」你短暂出现  我一直怀念", "7031096410419447838": "汽水编辑 | 国风电音精选", "7031088062089381919": "祝我们在生命中的夏日永远年轻ε٩(๑> ₃ <)۶з！", "7031092509796108325": "我猜到了开头，却猜错了结尾", "7031083004064319525": "欧美说唱Trap系列 |  【旋律陷阱】", "7031097431232694286": "【电音】：想要游戏打的好，电音神曲少不了", "7031097461183875079": "沉浸式声音美学｜Sigur Rós 冰岛后摇", "7031092542315186189": "汽水编辑 | 迪士尼经典OST", "7031085158876366856": "【德语】小众情调，不可错过", "7031100241770006535": "汽水编辑 | 欧美EDM电音精选", "7031095542973401096": "「清爽电音」沁凉律动 轻盈一夏", "7031088090097682445": "欧美动感 | 邀你前往Party tonight" },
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
        documentation: "### Features\nFetches Soda Music top charts via go-music-dl and syncs them into the local library. Multi-select charts, fingerprint-based dedup, unmatched tracks backfilled by backend auto-match through gmdl. Shown in the \"Local Playlists\" section on the home page.\n\n### Custom cron sync (different from the global daily scheduled task)\nBesides the global \"Daily Scheduled Sync\" in system settings (fixed daily time, controlled by the global master switch and the \"Participate in daily scheduled sync\" switch), this plugin also supports **its own cron schedule**: enable \"Enable custom cron sync\" and fill in a cron expression under the \"Scheduling\" group on the plugin config page.\n- The two are **independent**: this schedule is not affected by the global daily time or master switch, and does not replace \"Participate in daily scheduled sync\"; if both fire in the same minute, the per-plugin job lock skips the second run.\n- Standard 5-field cron (minute hour day month weekday, server local time, minute granularity), e.g. `0 4 * * *` means 04:00 daily; `? L W #` and English aliases are not supported.\n- Fires the plugin's `runDailyJob` through the host task channel (serial lock, task persistence, retry/circuit-breaker); first enable only records a baseline, re-enabling after off does not catch up, and invalid expressions cannot be saved.",
      },
    },
  },

  create(host) {
    var PLATFORM = "soda";
    var PLATFORM_CN = "汽水";
    var PLAYLIST_PREFIX = "pl-soda-chart-";
    var CHART_NAME = {
      "7036274230471712007": "热歌榜",
      "7060812597884869927": "新歌榜",
      "7061475546400005410": "欧美榜",
      "7415959718721494311": "音乐人歌曲榜",
      "7031084003571091493": "轻柔纯音｜让温柔入侵你睡眠网络",
      "7031089147701266445": "Call me in the rain｜与雨有关的摇滚乐",
      "7031089117812344840": "不插电Acoustic | 褪去华饰,拥抱本真！",
      "7031087107562145800": "「健身运动电音」声音空间请保持自律",
      "7096700219496368135": "日本乐队| 劲酷の霓虹全女子摇滚乐",
      "7031088090098354189": "别做废柴了 一起学习吧",
      "7031088090098731021": "治愈系 ｜ “见一面吧 在这个秋天 ”",
      "7031074411756374052": "欧美流行｜你叫不上名但一定听过的歌",
      "7031085158875154440": "化妆 Vlog ：还原美貌时刻的BGM",
      "7031083068073199629": "那些温柔了时光的日语歌单~",
      "7031087145604171783": "摇滚城市图鉴｜成都乐队不完全收听指南vol2",
      "7031088062089201695": "「轻柔音乐自习室」沉浸在惬意学习时光里",
      "7031086059618879502": "《将夜》电视剧插曲/纯音乐合集",
      "7031087107561572360": "国产说唱精选｜你一定能够成为想要成为的人",
      "7031097431232350222": "伤感R&B｜热情总会变冷淡且释然",
      "7031096374515812389": "「烦恼粉碎机」带上耳机告别不开心",
      "7031095503208548359": "中国摇滚乐｜永远年轻 永远热泪盈眶",
      "7031097410634303502": "寂寞民谣｜听着听着就哭了",
      "7031097431232710670": "「心碎晚安」你短暂出现  我一直怀念",
      "7031096410419447838": "汽水编辑 | 国风电音精选",
      "7031088062089381919": "祝我们在生命中的夏日永远年轻ε٩(๑> ₃ <)۶з！",
      "7031092509796108325": "我猜到了开头，却猜错了结尾",
      "7031083004064319525": "欧美说唱Trap系列 |  【旋律陷阱】",
      "7031097431232694286": "【电音】：想要游戏打的好，电音神曲少不了",
      "7031097461183875079": "沉浸式声音美学｜Sigur Rós 冰岛后摇",
      "7031092542315186189": "汽水编辑 | 迪士尼经典OST",
      "7031085158876366856": "【德语】小众情调，不可错过",
      "7031100241770006535": "汽水编辑 | 欧美EDM电音精选",
      "7031095542973401096": "「清爽电音」沁凉律动 轻盈一夏",
      "7031088090097682445": "欧美动感 | 邀你前往Party tonight",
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
      if (!raw) return ["7036274230471712007"];
      if (Array.isArray(raw)) return raw.filter(Boolean).map(String);
      if (typeof raw === "string") return raw.split(",").map(function (s) { return s.trim(); }).filter(Boolean);
      return ["7036274230471712007"];
    }

    return {
      async recommendLocal(config) {
        var chartIds = parseChartIds(config);
        var homeCount = Number(config && config.homeCount) || 6;
        var sortOrder = Number(config && config.sortOrder) || 34;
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
