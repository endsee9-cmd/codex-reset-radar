'use strict';

const U = require('./util');

const DAY = 86400e3;

/**
 * Empirical forecast from landed reset history.
 * @param {number[]} resetTimesAsc timestamps (ms) of landed resets, ascending
 * @param {object|null} activeAnnouncement { announcedAt, window: {start,end,label}|null }
 */
function computeForecast(resetTimesAsc, activeAnnouncement, now = Date.now()) {
  // Dedupe near-simultaneous confirmations (same reset confirmed twice within 30 minutes).
  const times = [];
  for (const t of [...resetTimesAsc].sort((a, b) => a - b)) {
    if (!times.length || t - times[times.length - 1] > 30 * 60e3) times.push(t);
  }

  const base = {
    p24: 0.05,
    p48: 0.1,
    p24Source: 'model',
    elapsedDays: null,
    lastResetAt: null,
    count7: 0,
    count30: 0,
    count90: 0,
    total: times.length,
    avg30: null,
    median30: null,
    median90: null,
    recentMedianDays: null,
    rhythm: 'steady',
    rhythmLabel: '节奏平稳',
    peak: null,
    expectedNextAt: null,
    boostNote: null,
  };

  if (!times.length) {
    applyAnnouncementBoost(base, activeAnnouncement, now);
    return base;
  }

  const last = times[times.length - 1];
  base.lastResetAt = new Date(last).toISOString();
  base.elapsedDays = Math.max(0, (now - last) / DAY);

  base.count7 = times.filter((t) => t >= now - 7 * DAY).length;
  base.count30 = times.filter((t) => t >= now - 30 * DAY).length;
  base.count90 = times.filter((t) => t >= now - 90 * DAY).length;

  // Gaps between consecutive landed resets.
  const allGaps = [];
  for (let i = 1; i < times.length; i++) {
    allGaps.push({ from: times[i - 1], to: times[i], days: (times[i] - times[i - 1]) / DAY });
  }
  let gaps = allGaps.filter((g) => g.to >= now - 90 * DAY);
  if (gaps.length < 6) gaps = allGaps.filter((g) => g.to >= now - 180 * DAY);
  if (gaps.length < 6) gaps = allGaps;

  // Average cadence inside the last 30 days: only gaps fully inside the window (a 38-day quiet stretch
  // before the window should not inflate "average interval in the last 30 days").
  const inside30 = allGaps.filter((g) => g.from >= now - 30 * DAY).map((g) => g.days);
  const gaps30 = inside30.length ? inside30 : allGaps.slice(-3).map((g) => g.days);
  base.avg30 = gaps30.length ? +U.mean(gaps30).toFixed(2) : null;
  base.median30 = gaps30.length ? +U.median(gaps30).toFixed(2) : null;
  base.median90 = gaps.length ? +U.median(gaps.map((g) => g.days)).toFixed(2) : null;

  const recentGaps = allGaps.slice(-4).map((g) => g.days);
  base.recentMedianDays = recentGaps.length ? +U.median(recentGaps).toFixed(2) : base.median90;

  // Rhythm
  const overall = U.median(gaps.map((g) => g.days));
  if (overall && recentGaps.length >= 3) {
    const recent = U.median(recentGaps);
    if (recent < overall * 0.8) {
      base.rhythm = 'accelerating';
      base.rhythmLabel = '节奏加快';
    } else if (recent > overall * 1.25) {
      base.rhythm = 'slowing';
      base.rhythmLabel = '节奏放缓';
    }
  }

  // Empirical hazard: P(next reset within h days | already elapsed e days).
  const e = base.elapsedDays;
  const gapDays = gaps.map((g) => g.days);
  const hazard = (h) => {
    const den = gapDays.filter((g) => g > e).length;
    const num = gapDays.filter((g) => g > e && g <= e + h).length;
    if (den >= 3) return num / den;
    const daily = base.count90 / 90;
    return 1 - Math.pow(1 - U.clamp(daily, 0, 1), h);
  };
  base.p24 = U.clamp(hazard(1), 0.04, 0.95);
  base.p48 = U.clamp(hazard(2), 0.04, 0.95);
  if (base.p48 < base.p24) base.p48 = base.p24;

  // 24h histogram & peak 4-hour window (Beijing time), last 90 days.
  const hist = new Array(24).fill(0);
  for (const t of times) {
    if (t >= now - 90 * DAY) hist[U.bjParts(t).h] += 1;
  }

  let bestStart = 0;
  let bestSum = -1;
  for (let h = 0; h < 24; h++) {
    let sum = 0;
    for (let k = 0; k < 4; k++) sum += hist[(h + k) % 24];
    if (sum > bestSum) {
      bestSum = sum;
      bestStart = h;
    }
  }
  if (bestSum > 0) base.peak = {
    startHour: bestStart,
    endHour: (bestStart + 4) % 24,
    label: `${U.pad(bestStart)}:00–${U.pad((bestStart + 4) % 24)}:00`,
    share: base.count90 ? +(bestSum / base.count90).toFixed(2) : 0,
  };

  // Expected next reset from recent cadence.
  const cadence = base.recentMedianDays || base.median90;
  if (cadence && last + cadence * DAY > now) {
    base.expectedNextAt = new Date(last + cadence * DAY).toISOString();
  }

  applyAnnouncementBoost(base, activeAnnouncement, now);
  return base;
}

function applyAnnouncementBoost(f, active, now) {
  if (!active) return;
  const announcedAt = new Date(active.announcedAt).getTime();
  const win = active.window;
  let note = null;
  if (win && win.end) {
    const start = new Date(win.start).getTime();
    const end = new Date(win.end).getTime();
    if (end >= now) {
      const hoursLeft = (end - now) / 3600e3;
      if (start <= now) {
        f.p24 = Math.max(f.p24, 0.88);
        f.p48 = Math.max(f.p48, 0.92);
        note = '官方预告窗口进行中，重置可能随时到账';
      } else if (hoursLeft <= 24) {
        f.p24 = Math.max(f.p24, 0.72);
        f.p48 = Math.max(f.p48, 0.9);
        note = `官方预告：${win.label}`;
      } else if (hoursLeft <= 48) {
        f.p24 = Math.max(f.p24, 0.3);
        f.p48 = Math.max(f.p48, 0.8);
        note = `官方预告：${win.label}`;
      } else {
        note = `官方预告：${win.label}`;
      }
    } else {
      f.p24 = Math.max(f.p24, 0.3);
      note = '官方预告窗口已过，重置可能延迟到账';
    }
  } else if (now - announcedAt <= 24 * 3600e3) {
    f.p24 = Math.max(f.p24, 0.55);
    f.p48 = Math.max(f.p48, 0.78);
    note = '官方已预告重置，但未给出明确时间';
  }
  f.boostNote = note;
  f.p48 = Math.max(f.p48, f.p24);
  if (note) f.p24Source = 'announcement';
}

module.exports = { computeForecast };
