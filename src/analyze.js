'use strict';

const U = require('./util');

const CATEGORY_META = {
  landed: { label: '已确认重置', short: '已重置', level: 'P0', tone: 'red' },
  announced: { label: '官方预告', short: '预告', level: 'P1', tone: 'amber' },
  grant: { label: '重置卡 / 额外额度', short: '重置卡', level: 'P1', tone: 'violet' },
  policy: { label: '规则 / 额度调整', short: '规则', level: 'P2', tone: 'blue' },
  incident: { label: '服务故障', short: '故障', level: 'P2', tone: 'blue' },
  rumor: { label: '传闻 / 猜测', short: '传闻', level: 'P2', tone: 'gray' },
  noise: { label: '一般动态', short: '动态', level: 'P3', tone: 'gray' },
};

/** Minimal traditional -> simplified mapping, enough for Chinese tech news wording. */
const TRAD = {
  預: '预', 點: '点', 體: '体', 戶: '户', 額: '额', 時: '时', 鐘: '钟', 將: '将', 會: '会',
  為: '为', 們: '们', 這: '这', 個: '个', 來: '来', 後: '后', 於: '于', 與: '与', 從: '从',
  對: '对', 還: '还', 進: '进', 發: '发', 現: '现', 實: '实', 際: '际', 開: '开', 關: '关',
  週: '周', 間: '间', 說: '说', 過: '过', 麼: '么', 嗎: '吗', 樣: '样', 裡: '里', 陸: '陆',
  續: '续', 約: '约', 數: '数', 億: '亿', 萬: '万', 並: '并', 轉: '转', 載: '载', 導: '导',
  稱: '称', 確: '确', 認: '认', 證: '证', 據: '据', 傳: '传', 聞: '闻', 測: '测', 試: '试',
  擊: '击', 連: '连', 結: '结', 線: '线', 網: '网', 頁: '页', 訊: '讯', 優: '优', 惠: '惠',
  費: '费', 區: '区', 塊: '块', 級: '级', 舊: '旧', 復: '复', 活: '活', 動: '动', 態: '态',
  補: '补', 償: '偿', 贈: '赠', 送: '送', 領: '领', 取: '取', 錢: '钱', 幣: '币', 價: '价',
  格: '格', 調: '调', 整: '整', 制: '制', 度: '度', 規: '规', 則: '则', 機: '机', 構: '构',
  系: '系', 統: '统', 戶: '户', 權: '权', 限: '限', 制: '制', 團: '团', 隊: '队', 員: '员',
  產: '产', 品: '品', 負: '负', 責: '责', 人: '人', 專: '专', 訪: '访', 談: '谈', 話: '话',
  題: '题', 條: '条', 件: '件', 總: '总', 結: '结', 報: '报', 導: '导', 編: '编', 譯: '译',
  轉: '转', 推: '推', 特: '特', 貼: '贴', 文: '文', 章: '章', 鏈: '链', 接: '接', 頁: '页',
  站: '站', 點: '点', 擊: '击', 閱: '阅', 讀: '读', 數: '数', 據: '据', 顯: '显', 示: '示',
  增: '增', 加: '加', 減: '减', 少: '少', 延: '延', 長: '长', 縮: '缩', 短: '短', 暫: '暂',
  停: '停', 恢: '恢', 復: '复', 除: '除', 取: '取', 消: '消', 發: '发', 佈: '布', 上: '上',
  線: '线', 到: '到', 帳: '账', 賬: '账', 入: '入', 庫: '库', 存: '存', 儲: '储', 存: '存',
  寄: '寄', 免: '免', 額: '额', 外: '外', 多: '多', 次: '次', 卡: '卡', 券: '券', 碼: '码',
  兌: '兑', 換: '换', 使: '使', 用: '用', 享: '享', 受: '受', 盡: '尽', 情: '情', 開: '开',
  心: '心', 週: '周', 末: '末', 假: '假', 期: '期', 節: '节', 日: '日', 週: '周', 年: '年',
  月: '月', 天: '天', 小: '小', 時: '时', 分: '分', 秒: '秒', 早: '早', 晚: '晚', 明: '明',
  今: '今', 昨: '昨', 稍: '稍', 隨: '随', 馬: '马', 即: '即', 將: '将', 預: '预', 計: '计',
  劃: '划', 準: '准', 備: '备', 應: '应', 該: '该', 可: '可', 能: '能', 或: '或', 許: '许',
  傳: '传', 說: '说', 爆: '爆', 料: '料', 謠: '谣', 言: '言', 網: '网', 友: '友', 猜: '猜',
};

function toSimplified(str) {
  let out = '';
  for (const ch of String(str || '')) out += TRAD[ch] || ch;
  return out;
}

/** Normalize text for rule matching (simplified Chinese, lowercase, no URLs). */
function normText(text) {
  let t = toSimplified(String(text || ''));
  t = t.replace(/https?:\/\/\S+/gi, ' ').replace(/\bt\.co\/\S+/gi, ' ');
  t = t.replace(/[’‘]/g, "'").replace(/[“”]/g, '"');
  t = t.replace(/\s+/g, ' ');
  return t.toLowerCase().trim();
}

const RE = {
  // Unambiguous "it already happened" cues.
  hardPast: [
    /\b(have|has|we've|i've|we have|i have|we just|i just|just)\s+(just\s+)?reset\b/,
    /\breset\s+(is\s+|was\s+|has\s+|have\s+)?(been\s+)?(done|complete|completed|applied|live|landed|propagated|confirmed|effective|in effect)\b/,
    /\breset\s+landed\b|\bresets?\s+(have|has)\s+landed\b|\blanded\b/,
    /\bback to (100|full|normal)\b/,
    /\b(all done|it'?s done|is done|we'?re done)\b/,
    /\bcompleted the reset\b|\bpropagat/,
    /\b(arrived|landed)\s+(at|around|by)\s+\d/,
    /\bdone and dusted\b|\bposted the (global )?reset\b/,
    /\b(reset|resets)\s+(the\s+)?(usage|rate|weekly|5h|5-hour)?\s*limits?\b/,
    /重置(已|已经)?(完成|到账|落地|生效|成功|上线)/,
    /已(经)?(为|向|给)[^。！？]{0,20}重置/,
    /已(经)?重置/,
    /额度已(恢复|回满|重置)/,
    /恢复(到|至)?\s*100%/,
    /满血(复活|回归|重置)/,
    /重置(来|到)了/,
    /完成重置|重置生效|重置落地|重置到账/,
  ],
  // "Reset for everyone" style statements: usually landed, unless a future cue is present.
  softPast: [
    /\b(reset|resets)\s+(everyone'?s|everybody'?s|all|every)\b/,
    /\breset\s+(for|to)\s+(all|every|everyone|everybody|paid|100)\b/,
    /\b(usage|rate|limits?|quotas?)\b[^.]{0,40}\b(have been|has been|were|are|been)\s+reset\b/,
    /\bwe\s+(just\s+)?reset\b|\bi\s+(just\s+|have\s+|'ve\s+)?reset\b/,
    /\breset\s+(its|their|our)\s+own\b|\breset\s+(codex|chatgpt)\b|^reset\b/,
    /\blimits?\s+reset\b|\brestoring 100%\b|\breset day\b|\btoday is a reset\b|\band reset\b/,
    /(全部|全员|全体|所有)[^。！？]{0,8}重置/,
    /(?<![要将快])重置了/,
  ],
  // Clear forward-looking cues.
  hardFuture: [
    /\blanding\b/,
    /\bwill\s+(be\s+)?reset\b|\bwe('ll| will)\s+reset\b|\bi('ll| will)\s+reset\b|\bgoing to reset\b/,
    /\b(reset|resets)\s+(is|are)\s+(coming|incoming|on the way)\b|\breset\s+incoming\b/,
    /\bshould land\b|\bwill land\b|\blands?\s+(by|within|in|tomorrow|tonight|around|before)\b|\blanding\s+(within|in|tomorrow|by|before|around|at)\b/,
    /\b(within|in)\s+the\s+(next\s+)?(hour|few hours|\d+\s*(hours?|minutes?))\b/,
    /\b(within|in)\s+(\d+|a few|a couple of)\s*(hours?|minutes?)\b/,
    /\b(tomorrow|tonight)\b[^.]{0,30}\breset\b|\breset\b[^.]{0,30}\b(tomorrow|tonight)\b/,
    /将(会|于|在)?[^。！？]{0,14}重置/,
    /即将[^。！？]{0,8}重置/,
    /预告[^。！？]{0,20}重置|重置预告/,
    /未来\s*\d+\s*(小时|天|分钟)[^。！？]{0,12}重置/,
    /接下来[^。！？]{0,10}(小时|分钟)[^。！？]{0,10}重置/,
    /(几|数|一|两|半)\s*(小时|分钟)(内|后)[^。！？]{0,10}重置/,
    /(明天|明日|明早|明晚|今晚|稍后|随后)[^。！？]{0,18}重置/,
    /重置[^。！？]{0,18}(将在|即将|马上|稍后|明天|明日|明早|今晚)/,
    /(明早|明天早上|明天上午|今晚)\s*\d{1,2}\s*点[^。！？]{0,12}重置/,
    /(要|快|即将|准备|打算)[^。！？]{0,4}重置/,
  ],
  softFuture: [
    /\b(by|before|around|at)\s+(\d{1,2}(:\d{2})?\s*(am|pm)|midnight|noon|eod|end of day)\b/,
    /\b(another|next|new|second|double|extra)\s+(usage\s+|rate\s+|limit\s+)?reset\b/,
    /\bpromised\b|\bteas(e|ed|ing)\b|\bplans?\s+to\s+reset\b/,
    /(稍后|随后|马上|晚些时候)[^。！？]{0,10}重置/,
    /(预计|计划|准备)[^。！？]{0,12}重置/,
    /(今晚|明天|明日|明早)/,
  ],
  grant: [
    /\bbank(ed|ing)?\b[^.]{0,30}\breset\b|\breset\s+(card|token|credit)s?\b/,
    /\b(grant|granted|granting|gift|gifted|giving|giving out|add|added|adding|deposit|deposited|drop|dropped)\b[^.]{0,30}\breset\b/,
    /\bextra\s+(usage\s+|free\s+)?reset\b|\bfree\s+(usage\s+)?reset\b|\breset\s+on the house\b/,
    /\breset\s+(is\s+)?(in the bank|deposited|banked)\b|\bstore(d)?\s+(a\s+|an\s+|your\s+)?reset\b/,
    /重置卡/,
    /赠送[^。！？]{0,14}(重置|额度|次数)/,
    /额外[^。！？]{0,10}(重置|次数)/,
    /(存储|储存|预存|可储存|寄存)[^。！？]{0,10}重置/,
    /重置[^。！？]{0,4}(存储|储存|预存|寄存)/,
    /发(放)?[^。！？]{0,8}重置/,
    /重置[^。！？]{0,8}(发放|入库|存入|入账)/,
    /免费(赠送|发放|送)[^。！？]{0,8}重置/,
    /免费重置(卡|机会|次数)/,
    /(送|多送)[^。！？]{0,8}重置/,
  ],
  policy: [
    /\b(5[- ]?hour|weekly|rate|usage|quota)[- ]?limits?\b[^.]{0,40}\b(change|changed|adjust|adjusted|update|updated|increase|increased|decrease|decreased|extend|extended|remove|removed|pause|paused|restore|restored|lift|lifted|share|shared)\b/,
    /\b(share|shared|sharing)\b[^.]{0,20}\b(quota|usage|limit)\b|\bnew (usage|quota|limit) (system|rules?|policy)\b/,
    /(5\s*小时|五小时|周|每周)[^。！？]{0,8}(限额|额度|限制)/,
    /额度[^。！？]{0,10}(调整|规则|机制|周期|共用|共享|新制)/,
    /(共用|共享)[^。！？]{0,8}额度/,
    /限制[^。！？]{0,10}(取消|恢复|调整|暂停)/,
    /额度(新规|新政)/,
    /重置周期/,
  ],
  incident: [
    /\b(outage|incident|downtime|degraded|mitigated|partial system|service disruption)\b/,
    /宕机|故障|服务中断|不可用|事故|异常/,
  ],
  rumor: [
    /\b(rumou?r|speculat\w*|leak\w*|maybe|might|could|probably|expected to|reportedly)\b/,
    /传闻|爆料|据说|猜测|或将|可能|预计|网传|小道消息/,
  ],
};

const RESET_WORD = /reset|重置|limit|quota|额度|限额|限流|tibo|thsottiaux/;

function firstMatch(list, text) {
  for (const re of list) {
    const m = re.exec(text);
    if (m) return m[0];
  }
  return null;
}

/**
 * Rule-based classifier.
 * hints: { type: 'reset'|'credits', trackerState: 'announced'|'none', kind: 'signal'|'candidate'|'other', lane }
 */
function classify(text, hints = {}) {
  const t = normText(text);
  const cues = {
    hardPast: firstMatch(RE.hardPast, t),
    softPast: firstMatch(RE.softPast, t),
    hardFuture: firstMatch(RE.hardFuture, t),
    softFuture: firstMatch(RE.softFuture, t),
    grant: firstMatch(RE.grant, t),
    policy: firstMatch(RE.policy, t),
    incident: firstMatch(RE.incident, t),
    rumor: firstMatch(RE.rumor, t),
  };
  const hasResetWord = RESET_WORD.test(t);
  const isTrackerAnnounce = hints.trackerState === 'announced' && (hints.type === 'reset' || hints.type == null);
  const isTrackerCredits = hints.type === 'credits';
  const isTrackerSignal = hints.kind === 'signal' && (hints.lane === 'reset_related' || hints.lane == null);

  let category = 'noise';
  let reason = [];

  // "giving everyone a reset" style: grant, unless the text clearly says the reset itself is still landing later.
  const grantDominant =
    cues.grant &&
    !(
      cues.hardFuture &&
      /landing|will reset|should land|lands? (by|within|in)|within|in the next|tomorrow|tonight|预告|即将|将在|未来|明早|明晚|明天|今晚/.test(cues.hardFuture)
    );

  if (isTrackerCredits) {
    category = 'grant';
    reason.push('tracker:credits');
  } else if (cues.hardPast) {
    category = 'landed';
    reason.push('past:' + cues.hardPast);
  } else if (grantDominant) {
    category = 'grant';
    reason.push('grant:' + cues.grant);
  } else if ((cues.hardFuture && (hasResetWord || isTrackerAnnounce || isTrackerSignal))) {
    category = 'announced';
    reason.push('future:' + cues.hardFuture);
  } else if (cues.softPast) {
    category = 'landed';
    reason.push('past:' + cues.softPast);
  } else if (cues.softFuture && hasResetWord) {
    category = 'announced';
    reason.push('future:' + cues.softFuture);
  } else if (isTrackerAnnounce) {
    category = 'announced';
    reason.push('tracker:announced');
  } else if (isTrackerSignal) {
    category = 'announced';
    reason.push('tracker:signal');
  } else if (cues.grant) {
    category = 'grant';
    reason.push('grant:' + cues.grant);
  } else if (cues.policy) {
    category = 'policy';
    reason.push('policy:' + cues.policy);
  } else if (cues.incident) {
    category = 'incident';
    reason.push('incident:' + cues.incident);
  } else if (cues.rumor && hasResetWord) {
    category = 'rumor';
    reason.push('rumor:' + cues.rumor);
  }

  const meta = CATEGORY_META[category];
  const scoreMap = { P0: 95, P1: 78, P2: 50, P3: 20 };
  return {
    category,
    label: meta.label,
    short: meta.short,
    level: meta.level,
    tone: meta.tone,
    score: scoreMap[meta.level],
    reason: reason.join(' · ') || 'no reset cue',
    window: category === 'announced' ? extractWindow(text, hints.publishedAt) : null,
    by: 'rule',
  };
}

/* ----------------------------- time window parsing ----------------------------- */

const TZ_OFFSETS = { PST: -8, PDT: -7, PT: -8, EST: -5, EDT: -4, ET: -5, UTC: 0, GMT: 0, CST: 8 };
const TZ_RE = /\b(PST|PDT|PT|EST|EDT|ET|UTC|GMT|CST)\b/i;

function tzOffsetFromText(text, fallback = -8) {
  const m = TZ_RE.exec(text);
  if (!m) return fallback;
  return TZ_OFFSETS[m[1].toUpperCase()] ?? fallback;
}

function windowFrom(base, end, precision, kind) {
  const start = new Date(base).getTime();
  let e = new Date(end).getTime();
  if (e < start) e = start;
  return {
    start: new Date(start).toISOString(),
    end: new Date(e).toISOString(),
    precision,
    kind,
    label: U.fmtWindowLabel(start, e, kind),
  };
}

function deadlineWindow(base, deadline, precision, kind) {
  return windowFrom(base, deadline, precision, kind);
}

/**
 * Extract the expected landing window from an announcement text.
 * Returns { start, end, label, precision, kind } or null.
 */
function extractWindow(text, publishedAt) {
  const base = publishedAt ? new Date(publishedAt) : new Date();
  const t = normText(text);
  if (!t) return null;

  // ---- English relative windows ----
  let m;
  if ((m = /(?:within|in)\s+the\s+(?:next\s+)?hour\b/.exec(t)) || /in an hour\b/.test(t) || /\bnext hour\b/.test(t)) {
    return windowFrom(base, base.getTime() + 3600e3, 'explicit', 'relative');
  }
  if ((m = /(?:within|in)\s+the\s+next\s+(\d+)\s*(hours?|minutes?)\b/.exec(t)) || (m = /(?:within|in)\s+(\d+)\s*(hours?|minutes?)\b/.exec(t))) {
    const n = parseInt(m[1], 10);
    const ms = /minute/i.test(m[2]) ? n * 60e3 : n * 3600e3;
    return windowFrom(base, base.getTime() + ms, 'explicit', 'relative');
  }
  if (/\bin a few hours\b|\bin a couple of hours\b|\bin a couple hours\b/.test(t)) {
    return windowFrom(base, base.getTime() + 3 * 3600e3, 'vague', 'relative');
  }

  // ---- English clock deadlines: "tomorrow by 4pm PST", "lands by midnight PST", "by EOD" ----
  const hasTomorrow = /\btomorrow\b/.test(t);
  const hasToday = /\b(today|tonight)\b/.test(t);
  const tzOff = tzOffsetFromText(t, -8);

  if ((m = /\b(?:by|before|until|around|at)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm)\b/.exec(t))) {
    let hh = parseInt(m[1], 10) % 12;
    if (/pm/i.test(m[3])) hh += 12;
    const mi = m[2] ? parseInt(m[2], 10) : 0;
    const local = U.partsInZone(base, tzOff);
    let day = { y: local.y, m: local.m, d: local.d };
    if (hasTomorrow) day = U.addDays(local, 1);
    else if (!hasToday) {
      // next occurrence of that wall-clock time
      const candidate = U.zonedToUtc(local.y, local.m, local.d, hh, mi, tzOff);
      if (candidate.getTime() <= base.getTime()) day = U.addDays(local, 1);
    }
    const deadline = U.zonedToUtc(day.y, day.m, day.d, hh, mi, tzOff);
    return deadlineWindow(base, deadline, 'explicit', 'deadline');
  }
  if ((m = /\b(?:by|before|until)\s+(midnight|noon|eod|end of day)\b/.exec(t))) {
    const local = U.partsInZone(base, tzOff);
    const word = m[1];
    let deadline;
    if (word === 'noon') {
      const day = hasTomorrow ? U.addDays(local, 1) : { y: local.y, m: local.m, d: local.d };
      deadline = U.zonedToUtc(day.y, day.m, day.d, 12, 0, tzOff);
      if (deadline.getTime() <= base.getTime()) {
        const nd = U.addDays(day, 1);
        deadline = U.zonedToUtc(nd.y, nd.m, nd.d, 12, 0, tzOff);
      }
    } else if (word === 'midnight') {
      const nd = U.addDays(local, 1);
      deadline = U.zonedToUtc(nd.y, nd.m, nd.d, 0, 0, tzOff);
    } else {
      const day = hasTomorrow ? U.addDays(local, 1) : { y: local.y, m: local.m, d: local.d };
      deadline = U.zonedToUtc(day.y, day.m, day.d, 23, 59, tzOff);
    }
    return deadlineWindow(base, deadline, 'explicit', 'deadline');
  }
  if (hasTomorrow) {
    const local = U.partsInZone(base, 8);
    const nd = U.addDays(local, 1);
    const s = U.zonedToUtc(nd.y, nd.m, nd.d, 0, 0, 8);
    const e = U.zonedToUtc(nd.y, nd.m, nd.d, 23, 59, 8);
    return windowFrom(Math.max(base.getTime(), s.getTime()), e, 'vague', 'day');
  }
  if (hasToday) {
    const local = U.partsInZone(base, 8);
    const s = U.zonedToUtc(local.y, local.m, local.d, 0, 0, 8);
    const e = U.zonedToUtc(local.y, local.m, local.d, 23, 59, 8);
    return windowFrom(Math.max(base.getTime(), s.getTime()), e, 'vague', 'day');
  }

  // ---- Chinese windows ----
  if ((m = /未来\s*(\d+)\s*(小时|天|分钟)/.exec(t)) || (m = /接下来\s*(\d+)\s*(小时|分钟)/.exec(t)) || (m = /(\d+)\s*(小时|分钟)内/.exec(t))) {
    const n = parseInt(m[1], 10);
    const ms = m[2] === '天' ? n * 86400e3 : m[2] === '分钟' ? n * 60e3 : n * 3600e3;
    return windowFrom(base, base.getTime() + ms, 'explicit', 'relative');
  }
  if (/一小时内|1小时内|接下来一小时|一个小时内|半小时内/.test(t)) {
    return windowFrom(base, base.getTime() + 3600e3, 'explicit', 'relative');
  }
  if (/(几|数)小时内/.test(t)) {
    return windowFrom(base, base.getTime() + 3 * 3600e3, 'vague', 'relative');
  }
  // Chinese absolute deadline: "12月2日 8:00", "12月2日上午8点"
  if ((m = /(\d{1,2})月(\d{1,2})日\s*(上午|下午|晚上|早上|凌晨|早|晚)?\s*(\d{1,2})\s*[:点]\s*(\d{1,2})?/.exec(t))) {
    const localNow = U.partsInZone(base, 8);
    let y = localNow.y;
    let hh = parseInt(m[4], 10);
    if (/(下午|晚上|晚)/.test(m[3] || '') && hh < 12) hh += 12;
    const mi = m[5] ? parseInt(m[5], 10) : 0;
    let deadline = U.zonedToUtc(y, parseInt(m[1], 10), parseInt(m[2], 10), hh, mi, 8);
    if (deadline.getTime() < base.getTime() - 30 * 86400e3) {
      deadline = U.zonedToUtc(y + 1, parseInt(m[1], 10), parseInt(m[2], 10), hh, mi, 8);
    }
    if (deadline.getTime() > base.getTime()) return deadlineWindow(base, deadline, 'explicit', 'deadline');
  }
  const local = U.partsInZone(base, 8);
  if ((m = /(明早|明天早上|明天上午|明天|明日)\s*(\d{1,2})\s*点(?:\s*(\d{1,2})\s*分)?/.exec(t))) {
    const nd = U.addDays(local, 1);
    let hh = parseInt(m[2], 10);
    if (/下午|晚上|晚/.test(m[1]) && hh < 12) hh += 12;
    const deadline = U.zonedToUtc(nd.y, nd.m, nd.d, hh, m[3] ? parseInt(m[3], 10) : 0, 8);
    return deadlineWindow(base, deadline, 'explicit', 'deadline');
  }
  if ((m = /(今晚|今天晚上|夜里|凌晨)\s*(\d{1,2})\s*点/.exec(t))) {
    let hh = parseInt(m[2], 10);
    if (/晚/.test(m[1]) && hh < 12) hh += 12;
    let deadline = U.zonedToUtc(local.y, local.m, local.d, hh, 0, 8);
    if (deadline.getTime() <= base.getTime()) {
      const nd = U.addDays(local, 1);
      deadline = U.zonedToUtc(nd.y, nd.m, nd.d, hh, 0, 8);
    }
    return deadlineWindow(base, deadline, 'explicit', 'deadline');
  }
  if (/明天|明日|明早/.test(t)) {
    const nd = U.addDays(local, 1);
    const s = U.zonedToUtc(nd.y, nd.m, nd.d, 0, 0, 8);
    const e = U.zonedToUtc(nd.y, nd.m, nd.d, 23, 59, 8);
    return windowFrom(Math.max(base.getTime(), s.getTime()), e, 'vague', 'day');
  }
  if (/今晚|今天晚上/.test(t)) {
    const s = U.zonedToUtc(local.y, local.m, local.d, 18, 0, 8);
    const e = U.zonedToUtc(local.y, local.m, local.d, 23, 59, 8);
    if (e.getTime() > base.getTime()) return windowFrom(Math.max(base.getTime(), s.getTime()), e, 'vague', 'day');
  }
  if (/稍后|随后|马上|晚些时候/.test(t)) {
    return windowFrom(base, base.getTime() + 2 * 3600e3, 'vague', 'relative');
  }

  return null;
}

/** Whether a media/news item is about Codex quota resets at all. */
function isRelevant(text) {
  const t = normText(text);
  const aboutCodex = /codex|chatgpt\s*work|tibo|thsottiaux/.test(t);
  if (!aboutCodex) return false;
  if (/reset|重置/.test(t)) return true;
  // Quota-rule news without the word "reset" only counts when it clearly talks about limit changes.
  return !!(firstMatch(RE.policy, t) || /共用|共享|quota|rate limit|usage limit|限流/.test(t));
}

module.exports = { CATEGORY_META, classify, extractWindow, isRelevant, normText, toSimplified, RE };
