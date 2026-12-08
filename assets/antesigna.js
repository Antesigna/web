/* ═══════════════════════════════════════════════════════════════════════════
   ANTESIGNA — front end

   Reads six public aggregate files written by the generator:
     data/index_latest.json          current crypto perpetual snapshot
     data/history.json               rolling aggregate series
     data/cohort_profile.json        aggregate equity tiers
     data/watch_activity.json        hourly Watch activity slots
     data/cohort_change_latest.json  cohort lifecycle status
     data/cross_asset.json           aggregate cross-asset & HIP-3 breakdown

   Everything visible is derived from those at runtime. No figure and no
   sentence is hardcoded: the prose is produced by rule from the numbers
   (see §4), so the page rewrites itself every refresh without an author.
   ═══════════════════════════════════════════════════════════════════════════ */
(function () {
  "use strict";

  var RAW = {}, D = {}, ASSETS = [], BOARD_ASSETS = [], CROSS_ASSET = null,
    MARKET_SERIES = null, marketSeriesPromise = null,
    EQUITY_BUCKETS = [], POSITION_BUCKETS = [], EQUITY_TIERS = [],
    WATCH_ACTIVITY = {}, SER = {}, MOVERS = [];
  var CFG = window.ANTESIGNA_CONFIG || {};
  var READ = window.ANTESIGNA_READ_LOGIC;
  var reduced = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  var timers = [], refreshing = false, resizeTimer = null;
  var REFRESH_INTERVAL_MS = 5 * 60 * 1000;

  /* ── 0 · small helpers ─────────────────────────────────────────────── */
  var MINUS = "−", ARR = "→", STALE_MINUTES = 90, PUBLIC_HISTORY_DAYS = 90;
  var TRACKING_STARTED_AT = new Date("2026-01-17T00:44:00-05:00");
  var CLASS_ORDER = ["crypto", "equities", "commodities", "pre_ipo", "fx"];
  var CLASS_LABELS = {
    all: "All",
    crypto: "Crypto",
    equities: "Equities",
    commodities: "Commodities",
    pre_ipo: "Pre-IPO",
    fx: "FX"
  };
  function money(m) {
    var a = Math.abs(m), s = a >= 100 ? a.toFixed(0) : a >= 1 ? a.toFixed(1) : a.toFixed(2);
    return (m < 0 ? MINUS + "$" : "+$") + s + "M";
  }
  function absMoney(m) {
    var a = Math.abs(m);
    if (a >= 1000) return "$" + (a / 1000).toFixed(2) + "B";
    return "$" + (a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(1) : a.toFixed(2)) + "M";
  }
  function fmtPrice(v) {
    if (v === null || v === undefined || !isFinite(v)) return "—";
    if (v >= 1000) return "$" + Math.round(v).toLocaleString("en-US");
    if (v >= 10) return "$" + v.toFixed(2);
    if (v >= 1) return "$" + v.toFixed(3);
    return "$" + v.toFixed(4);
  }
  function fmtAxisPrice(v) {
    if (v >= 10000) return "$" + (v / 1000).toFixed(1) + "K";
    if (v >= 1000) return "$" + Math.round(v).toLocaleString("en-US");
    if (v >= 10) return "$" + v.toFixed(1);
    return "$" + v.toFixed(3);
  }
  function loadMarketSeries() {
    if (MARKET_SERIES) return Promise.resolve(MARKET_SERIES);
    if (marketSeriesPromise) return marketSeriesPromise;
    var bust = "?v=" + Math.floor(Date.now() / REFRESH_INTERVAL_MS);
    marketSeriesPromise = fetch("data/market_series.json" + bust, { cache: "no-cache" })
      .then(okJson)
      .then(function (data) {
        if (data && data.schema_version === 1 && data.markets) MARKET_SERIES = data;
        return MARKET_SERIES;
      })
      .catch(function () {
        marketSeriesPromise = null;
        return null;
      });
    return marketSeriesPromise;
  }
  function movementMoney(value) { return value === 0 ? "less than $0.5M" : money(value / 1e6); }
  function sgn(v, d) {
    d = (d === undefined ? 2 : d);
    return (v < 0 ? MINUS : v > 0 ? "+" : "") + Math.abs(v).toFixed(d);
  }
  function two(v) { return (v < 10 ? "0" : "") + v; }
  function esc(s) { return String(s).replace(/[&<>"]/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]; }); }
  function B(x) { return "<b>" + x + "</b>"; }
  function el(id) { return document.getElementById(id); }
  function tstamp(p) { return new Date(p.timestamp).getTime(); }
  function cohortKey(p) { return p.cohort_rebalanced_timestamp || p.cohort_rebalanced_at; }
  function oneHourChange() { return D.d1hAvailable ? sgn(D.d1h, 4) : "n/a"; }
  function etTime(date) {
    return date.toLocaleTimeString("en-CA", {
      timeZone: "America/New_York",
      hour12: false,
      hour: "2-digit",
      minute: "2-digit"
    });
  }
  function chartTime(timestamp) {
    return new Date(timestamp).toLocaleString("en-US", {
      timeZone: "America/New_York", year: "numeric", month: "numeric", day: "numeric",
      hour: "numeric", minute: "2-digit"
    });
  }

  /* ── 1 · load ──────────────────────────────────────────────────────── */
  function boot() {
    if (refreshing) return;
    refreshing = true;
    var controller = new AbortController();
    var timeout = setTimeout(function () { controller.abort(); }, 20000);
    var options = { cache: "no-cache", signal: controller.signal };
    var bust = "?v=" + Math.floor(Date.now() / REFRESH_INTERVAL_MS);
    var load;
    if (RAW.index) {
      // Subsequent polls/tab-focuses check lightweight index_latest.json first
      // and skip re-downloading 2.8+ MB history.json or wiping DOM state when
      // generated_at has not changed.
      load = fetch("data/index_latest.json" + bust, options).then(okJson).then(function (nextIndex) {
        if (nextIndex && nextIndex.generated_at && nextIndex.generated_at === RAW.index.generated_at) {
          return;
        }
        return Promise.all([
          fetch("data/history.json" + bust, options).then(okJson),
          fetch("data/cohort_profile.json" + bust, options).then(okJson),
          fetch("data/watch_activity.json" + bust, options).then(okJson),
          fetch("data/cohort_change_latest.json" + bust, options).then(okJson),
          fetch("data/cross_asset.json" + bust, options).then(okJson)
        ]).then(function (r) {
          RAW.index = nextIndex; RAW.history = r[0];
          RAW.profile = r[1]; RAW.watch = r[2];
          RAW.cohort = r[3]; RAW.crossAsset = r[4];
          MARKET_SERIES = null; marketSeriesPromise = null;
          derive();
          render();
          start();
        });
      });
    } else {
      load = Promise.all([
        fetch("data/index_latest.json" + bust, options).then(okJson),
        fetch("data/history.json" + bust, options).then(okJson),
        fetch("data/cohort_profile.json" + bust, options).then(okJson),
        fetch("data/watch_activity.json" + bust, options).then(okJson),
        fetch("data/cohort_change_latest.json" + bust, options).then(okJson),
        fetch("data/cross_asset.json" + bust, options).then(okJson)
      ]).then(function (r) {
        RAW.index = r[0]; RAW.history = r[1];
        RAW.profile = r[2]; RAW.watch = r[3];
        RAW.cohort = r[4]; RAW.crossAsset = r[5];
        derive();
        render();
        start();
      });
    }
    load.catch(function (error) {
      controller.abort();
      fail(error);
    }).finally(function () {
      clearTimeout(timeout);
      refreshing = false;
    });
  }
  function okJson(r) {
    if (!r.ok) throw new Error(r.status + " " + r.statusText);
    return r.json();
  }
  function fail(e) {
    if (RAW.index) return;
    var m = el("app");
    m.innerHTML = '<div class="boot err">Could not load the read.<br>' + esc(e.message) +
      '<br><button class="again" id="retry">Try again</button></div>';
    el("retry").addEventListener("click", function () {
      m.innerHTML = '<div class="boot">Loading the read…</div>'; boot();
    });
  }

  /* ── 2 · derive everything from the public files ───────────────────── */
  function deriveCrossAsset() {
    var xa = RAW.crossAsset;
    var cryptoRows = ASSETS.map(function (a) {
      return [a[0], a[1], a[2], a[3], a[4], a[5], "crypto", a[0]];
    });
    if (!xa || xa.schema_version !== 1 || !Array.isArray(xa.asset_classes) || !Array.isArray(xa.markets)) {
      BOARD_ASSETS = cryptoRows;
      CROSS_ASSET = null;
      return;
    }
    var seen = {};
    cryptoRows.forEach(function (row) { seen[row[0]] = true; });
    var extraRows = [];
    xa.markets.forEach(function (m) {
      var sym = m && (m.asset || m.symbol);
      if (!sym || m.asset_class === "crypto" || seen[sym]) return;
      seen[sym] = true;
      var netM = +(m.net_usd / 1e6).toFixed(2);
      var grossM = +(m.gross_usd / 1e6).toFixed(2);
      var count = m.position_count !== undefined ? m.position_count : m.traders;
      extraRows.push([
        sym,
        netM,
        Math.round(m.tilt * 100),
        count,
        null,
        grossM,
        m.asset_class,
        m.display_name || sym
      ]);
    });
    BOARD_ASSETS = cryptoRows.concat(extraRows);

    var byClass = {};
    xa.asset_classes.forEach(function (row) {
      if (row && row.asset_class) byClass[row.asset_class] = row;
    });
    var orderedClasses = CLASS_ORDER.map(function (key) { return byClass[key]; })
      .filter(function (row) { return row && row.gross_usd > 0; });

    var cryptoClass = byClass.crypto || { net_usd: D.net * 1e6, gross_usd: (D.grossLong + D.grossShort) * 1e6 };
    var nonCryptoClasses = orderedClasses.filter(function (row) { return row.asset_class !== "crypto"; });
    var nonCryptoNet = nonCryptoClasses.reduce(function (sum, row) { return sum + row.net_usd; }, 0);
    var nonCryptoGross = nonCryptoClasses.reduce(function (sum, row) { return sum + row.gross_usd; }, 0);
    var combined = xa.combined || {};

    CROSS_ASSET = {
      classes: orderedClasses,
      nonCryptoClasses: nonCryptoClasses,
      hasTradFi: nonCryptoClasses.length > 0 && extraRows.length > 0,
      cryptoNetM: +(cryptoClass.net_usd / 1e6).toFixed(1),
      nonCryptoNetM: +(nonCryptoNet / 1e6).toFixed(1),
      nonCryptoGrossM: +(nonCryptoGross / 1e6).toFixed(1),
      combinedNetM: +((combined.net_usd !== undefined ? combined.net_usd : (cryptoClass.net_usd + nonCryptoNet)) / 1e6).toFixed(1),
      combinedGrossM: +((combined.gross_usd !== undefined ? combined.gross_usd : (cryptoClass.gross_usd + nonCryptoGross)) / 1e6).toFixed(1),
      nonCryptoMarketCount: extraRows.length,
      totalMarketCount: BOARD_ASSETS.length,
      nonCryptoTraders: xa.active_accounts || 0,
      classCount: orderedClasses.length
    };
  }

  function derive() {
    if (!READ) throw new Error("Read logic did not load");
    var idx = RAW.index, allH = READ.recordedHistory(RAW.history), cs = idx.cohort_stats;
    var newest = tstamp(allH[allH.length - 1]);
    var H = allH.filter(function (p) {
      return newest - tstamp(p) <= PUBLIC_HISTORY_DAYS * 864e5;
    });
    var s = READ.dailyScores(H);
    var now = tstamp(H[H.length - 1]), cur = idx.index_score;

    function at(daysBack) {
      var t = now - daysBack * 864e5, best = H[0], bd = Infinity;
      H.forEach(function (p) { var d = Math.abs(tstamp(p) - t); if (d < bd) { bd = d; best = p; } });
      return best;
    }
    var lastLong = null;
    for (var i = H.length - 1; i >= 0; i--) { if (H[i].index_score > 0) { lastLong = H[i]; break; } }

    var rotIdx = -1;
    for (i = H.length - 1; i > 0; i--) {
      if (cohortKey(H[i]) !== cohortKey(H[i - 1])) { rotIdx = i; break; }
    }
    function isReconstructedPoint(p) {
      return READ.isReconstructed(p);
    }
    function comparable(daysBack) {
      var want = at(daysBack);
      if (rotIdx > -1 && tstamp(want) < tstamp(H[rotIdx])) return H[rotIdx];
      if (isReconstructedPoint(want)) return H[H.length - 1];
      return want;
    }

    var base1 = comparable(1 / 24), base24 = comparable(1), base7 = comparable(7), last = H[H.length - 1];
    var base1Age = now - tstamp(base1);
    var reconstructed = RAW.history.hourly.filter(READ.isSimulatedChartPoint);
    var privateAggregate = idx.assets.filter(function (a) { return a.asset === "OTHER"; })[0];
    ASSETS = idx.assets.filter(function (a) { return a.asset !== "OTHER"; }).map(function (a) {
      var net = +(a.net_usd / 1e6).toFixed(2);
      return [a.asset, net, Math.round(a.tilt * 100), a.position_count, +a.conv_equity.toFixed(2),
        READ.grossScale(net, a.tilt)];
    });
    var shortMk = ASSETS.filter(function (a) { return a[1] < 0; }).length;
    var longMk = ASSETS.filter(function (a) { return a[1] > 0; }).length;

    D = {
      generatedAt: new Date(idx.generated_at),
      ageMinutes: (Date.now() - new Date(idx.generated_at).getTime()) / 60000,
      signum: +cur.toFixed(4),
      dailyScores: s,
      cohortAgeDays: Math.max(0, Math.floor((now - Date.parse(idx.cohort_rebalanced_timestamp || idx.cohort_rebalanced_at)) / 864e5)),
      d1h: +(cur - base1.index_score).toFixed(4),
      d1hAvailable: base1 !== last && READ.isHourlyInterval(base1Age),
      d24h: +(cur - base24.index_score).toFixed(4),
      d7d: +(cur - base7.index_score).toFixed(4),
      shorterThanPct: Math.round(100 * s.filter(function (x) { return x > cur; }).length / s.length),
      daysSinceLong: lastLong ? +((now - tstamp(lastLong)) / 864e5).toFixed(1) : null,
      net: +(cs.net_usd / 1e6).toFixed(1),
      grossShortPct: Math.round(100 * cs.gross_short_usd / (cs.gross_long_usd + cs.gross_short_usd)),
      equity: +(cs.total_equity / 1e6).toFixed(1),
      grossLong: +(cs.gross_long_usd / 1e6).toFixed(1),
      grossShort: +(cs.gross_short_usd / 1e6).toFixed(1),
      aggLev: +(cs.gross_notional_usd / cs.total_equity).toFixed(2),
      wallets: cs.active_wallets, totalWallets: cs.total_wallets,
      marketsShown: ASSETS.length, shortMkts: shortMk, longMkts: longMk,
      suppressedPositions: privateAggregate ? privateAggregate.position_count : 0,
      lo: +Math.min.apply(null, s).toFixed(4), hi: +Math.max.apply(null, s).toFixed(4),
      windowHours: Math.round((now - tstamp(base24)) / 36e5),
      historyDays: Math.min(PUBLIC_HISTORY_DAYS, Math.max(1, Math.ceil((now - tstamp(H[0])) / 864e5))),
      publicWindowDays: PUBLIC_HISTORY_DAYS,
      historyReconstructed: reconstructed.length > 0,
      trackedHours: Math.max(0, Math.floor((new Date(idx.generated_at).getTime() - TRACKING_STARTED_AT.getTime()) / 36e5))
    };

    deriveCrossAsset();

    var W = idx.wallet_distribution;
    if (!W || W.schema_version !== 2 || W.privacy !== "fixed_usd_buckets") {
      throw new Error("Unsupported public distribution schema");
    }
    POSITION_BUCKETS = W.position.slice();
    EQUITY_BUCKETS = W.equity.slice();
    var P = RAW.profile;
    if (!P || P.schema_version !== 1 || P.privacy !== "aggregate_equity_tiers" ||
      P.total_wallets !== D.wallets || !Array.isArray(P.equity_tiers)) {
      throw new Error("Unsupported public cohort profile");
    }
    EQUITY_TIERS = P.equity_tiers.slice();
    D.concentration = P.concentration;
    D.movement = P.movement;
    var A = RAW.watch;
    if (!A || A.schema_version !== 1 || A.privacy !== "hour_slots_only" ||
      A.window_hours !== 168 || !Array.isArray(A.check_slots) ||
      !Array.isArray(A.alert_slots) || A.delivered_alert_count !== A.alert_slots.length) {
      throw new Error("Unsupported public Watch activity");
    }
    WATCH_ACTIVITY = A;

    var sel = (chartSource === "recorded" ? H : RAW.history.hourly).slice();
    var M = 1e6;
    SER = {
      rows: sel,
      modeledIntervals: READ.chartModeledIntervals(RAW.history),
      timestamps: sel.map(tstamp),
      days: sel.map(function (p) { return (now - tstamp(p)) / 864e5; }),
      signum: sel.map(function (p) { return p.index_score; }),
      net: sel.map(function (p) { return p.cohort_net_usd / M; }),
      gl: sel.map(function (p) { return p.gross_long_usd / M; }),
      gs: sel.map(function (p) { return p.gross_short_usd / M; }),
      expo: sel.map(function (p) { return (p.gross_long_usd + p.gross_short_usd) / M; }),
      btc: sel.map(function (p) { return p.btc_net_usd / M; }),
      eth: sel.map(function (p) { return p.eth_net_usd / M; }),
      sol: sel.map(function (p) { return p.sol_net_usd / M; }),
      hype: sel.map(function (p) { return p.hype_net_usd / M; }),
      eq: sel.map(function (p) { return p.cohort_total_equity / M; }),
      lev: sel.map(function (p) { return p.L_cohort_total; })
    };

    var look = { BTC: "btc", ETH: "eth", SOL: "sol", HYPE: "hype" };
    MOVERS = Object.keys(look).map(function (sym) {
      var k = look[sym], row = ASSETS.filter(function (a) { return a[0] === sym; })[0];
      return [sym, +(base24[k + "_net_usd"] / M).toFixed(2), +(last[k + "_net_usd"] / M).toFixed(2),
      +base24[k + "_conv"].toFixed(2), +last[k + "_conv"].toFixed(2),
      row ? row[3] : 0, row ? row[2] : 0];
    });
    D.lead = READ.selectLeadStory({
      signum: D.signum,
      signum24h: +base24.index_score,
      signum7d: +base7.index_score,
      net: D.net,
      grossLong: D.grossLong,
      grossShort: D.grossShort,
      longMarkets: D.longMkts,
      shortMarkets: D.shortMkts,
      marketCount: D.marketsShown,
      historyScores: s,
      assets: ASSETS.map(function (row) {
        return {
          symbol: row[0],
          net: row[1],
          tilt: row[2],
          traders: row[3],
          conviction: row[4]
        };
      }),
      movers: MOVERS.map(function (row) {
        return { symbol: row[0], previous: row[1], current: row[2] };
      })
    });
  }

  /* ── 3 · magnitude encoding for the hero number ────────────────────── */
  function heatStyle(v) {
    var ext = Math.max(Math.abs(D.lo), Math.abs(D.hi)) || 1,
      t = Math.min(1, Math.abs(v) / ext),
      dir = v < 0 ? [255, 77, 94] : [52, 211, 153], neu = [143, 148, 176],
      mix = 0.34 + 0.66 * t,
      c = [0, 1, 2].map(function (i) { return Math.round(neu[i] + (dir[i] - neu[i]) * mix); });
    return "color:rgb(" + c.join(",") + ");text-shadow:0 0 " + (4 + 16 * t).toFixed(1) +
      "px rgba(" + dir.join(",") + "," + (0.12 + 0.45 * t).toFixed(2) + ")";
  }

  /* ── 4 · COPY GENERATION — rules, not prose ────────────────────────── */
  var FLAT_M = 0.5, CONV_MIN = 0.08;

  function deepestConviction() {
    var best = null;
    ASSETS.forEach(function (a) { if (!best || Math.abs(a[4]) > Math.abs(best[4])) best = a; });
    return best ? best[0] : null;
  }
  function convClause(cp, cn) {
    var range = B(sgn(cp) + " " + ARR + " " + sgn(cn));
    if ((cp < 0) !== (cn < 0) && Math.abs(cp) > 0.01 && Math.abs(cn) > 0.01)
      return "Conviction turned " + (cn > 0 ? "long" : "short") + ", " + range + ".";
    return "Conviction " + (Math.abs(cn) > Math.abs(cp) ? "hardened" : "eased") + " " + range + ".";
  }
  function moverSentence(m) {
    var sym = m[0], p = m[1], n = m[2], cp = m[3], cn = m[4], tr = m[5], tilt = m[6];
    var d = n - p, main, statedTilt = false, span = B(money(p) + " " + ARR + " " + money(n));
    if (p < 0 && n >= 0) main = "Crossed from net short to net long — " + span + " — across " + B(tr) + " of the Hundred.";
    else if (p > 0 && n <= 0) main = "Crossed from net long to net short — " + span + " — across " + B(tr) + " of the Hundred.";
    else if (Math.abs(d) < FLAT_M) { main = "Effectively unchanged at " + B(money(n)) + ", held by " + B(tr) + " of the Hundred at a " + B(sgn(tilt, 0) + "%") + " tilt."; statedTilt = true; }
    else if (n < 0 && d > 0) main = "Net short exposure decreased " + span + " across " + B(tr) + " current holders.";
    else if (n < 0 && d < 0) main = "Net short exposure increased " + span + " across " + B(tr) + " current holders.";
    else if (n > 0 && d > 0) main = "Net long exposure increased " + span + " across " + B(tr) + " current holders.";
    else main = "Net long exposure decreased " + span + " across " + B(tr) + " current holders.";

    var mod = null;
    if (sym === deepestConviction()) mod = "Still the deepest conviction on the board.";
    else if (Math.abs(cn - cp) >= CONV_MIN) mod = convClause(cp, cn);
    else if (!statedTilt && Math.abs(tilt) <= 5) mod = "Tilt is near flat at " + B(sgn(tilt, 0) + "%") + " — size without agreement.";
    return mod ? main + " " + mod : main;
  }
  function movers() {
    return MOVERS.map(function (m) { return [m[0], m[2] - m[1], moverSentence(m)]; })
      .sort(function (a, b) { return Math.abs(b[1]) - Math.abs(a[1]); });
  }
  function headline() {
    return D.lead.headline;
  }
  function bucketInsight() {
    var shortCount = EQUITY_TIERS.reduce(function (sum, b) { return sum + b.short_count; }, 0);
    var longCount = EQUITY_TIERS.reduce(function (sum, b) { return sum + b.long_count; }, 0);
    var flatCount = EQUITY_TIERS.reduce(function (sum, b) { return sum + b.flat_count; }, 0);
    var largest = EQUITY_TIERS.slice().sort(function (a, b) { return b.wallet_count - a.wallet_count; })[0];
    return "Signum is the Hundred’s aggregate lean—not a headcount or a single-market call. Today’s " +
      B(sgn(D.signum)) + " sits alongside " + B(shortCount + " net-short") + " and " + B(longCount +
      " net-long") + ", plus " + B(flatCount + " near-flat") + " accounts (under $100K net). The largest equity tier is " + B(esc(largest.label)) + " with " +
      B(largest.wallet_count) + " accounts. Large long and short exposures can offset, leaving Signum near flat; " +
      '<a href="/method/">see how the measures differ →</a>';
  }
  function crossAssetNarrative() {
    if (!CROSS_ASSET || !CROSS_ASSET.hasTradFi) return "";
    var cNet = CROSS_ASSET.cryptoNetM, tNet = CROSS_ASSET.nonCryptoNetM, comb = CROSS_ASSET.combinedNetM;
    var classNames = CROSS_ASSET.nonCryptoClasses
      .filter(function (r) { return (r.markets_shown || 0) > 0; })
      .map(function (r) {
        if (r.asset_class === "pre_ipo") return "pre-IPO";
        return (r.label || CLASS_LABELS[r.asset_class] || r.asset_class).toLowerCase();
      });
    var classesText = classNames.length > 2
      ? classNames.slice(0, -1).join(", ") + ", and " + classNames[classNames.length - 1]
      : classNames.length === 2 ? classNames[0] + " and " + classNames[1]
      : classNames[0] || "non-crypto perpetuals";
    if ((cNet < 0 && tNet > 0) || (cNet > 0 && tNet < 0)) {
      return "Crypto perpetuals alone read " + B(money(cNet)) + " net. On the same 100 screened accounts, " +
        esc(classesText) + " add " + B(money(tNet)) + " across " + B(CROSS_ASSET.nonCryptoTraders + " active traders") +
        " — shifting combined exposure to " + B(money(comb)) + " (" + absMoney(CROSS_ASSET.combinedGrossM) + " gross).";
    }
    return "Across crypto and builder-deployed " + esc(classesText) + " on the same 100 screened accounts, " +
      "combined net exposure stands at " + B(money(comb)) + " on " + B(absMoney(CROSS_ASSET.combinedGrossM)) +
      " gross (" + CROSS_ASSET.nonCryptoTraders + " accounts active outside crypto).";
  }

  /* ── 5 · charts ────────────────────────────────────────────────────── */
  function distSvg() {
    var W = 760, BASE = 58, BINS = 52, LO = D.lo, HI = D.hi, i, b;
    var span = HI - LO || 1;
    var c = new Array(BINS).fill(0), src = D.dailyScores;
    for (i = 0; i < src.length; i++) {
      b = Math.min(BINS - 1, Math.max(0, Math.floor(((src[i] - LO) / span) * BINS))); c[b]++;
    }
    var sm = c.map(function (_, i) {
      var t = 0, n = 0, k;
      for (k = -2; k <= 2; k++) if (c[i + k] !== undefined) { t += c[i + k] * (3 - Math.abs(k)); n += 3 - Math.abs(k); }
      return t / n;
    });
    var peak = Math.max.apply(null, sm) || 1, bw = W / BINS, out = "";
    for (i = 0; i < BINS; i++) {
      var mid = LO + ((i + 0.5) / BINS) * (HI - LO), h = Math.max(2, Math.round(sm[i] / peak * 48));
      out += '<rect x="' + (i * bw).toFixed(2) + '" y="' + (BASE - h) + '" width="' + (bw - 0.7).toFixed(2) +
        '" height="' + h + '" fill="' + (mid < 0 ? "var(--short)" : "var(--long)") +
        '" fill-opacity="' + (0.28 + (sm[i] / peak) * 0.64).toFixed(2) + '"/>';
    }
    var zx = ((0 - LO) / span) * W, mx = ((D.signum - LO) / span) * W;
    out += '<rect x="' + (zx - 0.5) + '" y="4" width="1" height="' + (BASE - 1) + '" fill="var(--ink2)" fill-opacity=".5"/>';
    out += '<rect x="' + (mx - 1.5) + '" y="0" width="3" height="' + (BASE + 4) + '" fill="var(--ink)"/>';
    return { svg: '<svg viewBox="-2 0 ' + (W + 4) + ' 66" shape-rendering="crispEdges" role="img" aria-label="Distribution of retained Signum observations in the rolling ' + D.publicWindowDays + '-day public window, with today marked.">' + out + "</svg>", pct: (mx / W) * 100, zpct: (zx / W) * 100 };
  }

  var chartMode = "signum", chartRange = 30, chartSource = "reconstructed",
    chartGeom = null, showPriceOverlay = false;
  var MODES = {
    signum: { label: "Signum", zero: true, series: [["signum", "Signum", null]] },
    net: { label: "Net position", zero: true, series: [["net", "Net position", null]] },
    ls: { label: "Long / short", zero: true, series: [["gl", "Gross long", "var(--long)"], ["gs", "Gross short", "var(--short)"]] },
    asset: { label: "By market", zero: true, series: [["btc", "BTC", "#F2C14E"], ["eth", "ETH", "#8B5CF6"], ["sol", "SOL", "#4DD8FF"], ["hype", "HYPE", "#E14FEF"]] },
    expo: { label: "Exposure", zero: false, series: [["expo", "Gross exposure", "#4DD8FF"]] },
    eq: { label: "Equity", zero: false, series: [["eq", "Cohort equity", "#8B5CF6"]] },
    lev: { label: "Leverage", zero: false, series: [["lev", "Gross leverage", "#F2C14E"]] }
  };
  function chartSvg() {
    var host = el("chart"), measured = host && host.getBoundingClientRect().width;
    var M = MODES[chartMode], W = Math.max(280, measured || Math.min(1128, window.innerWidth - 52)), H = 240, PL = 54, PR = showPriceOverlay ? 52 : 0, PT = 20, PB = 26, i, k;
    var idx = [];
    for (i = 0; i < SER.days.length; i++) if (SER.days[i] <= chartRange) idx.push(i);
    if (idx.length < 2) idx = SER.days.map(function (_, i) { return i; });
    var all = [];
    M.series.forEach(function (sp) { idx.forEach(function (i) { all.push(SER[sp[0]][i]); }); });
    var mn = Math.min.apply(null, all), mx = Math.max.apply(null, all);
    if (M.zero) { mn = Math.min(mn, 0); mx = Math.max(mx, 0); }
    var pad = (mx - mn) * 0.12 || 1; mn -= pad; mx += pad;
    var end = SER.timestamps[SER.timestamps.length - 1], start = end - chartRange * 864e5;
    var plotW = W - PL - PR;
    var Xtime = function (time) { return PL + READ.timeFraction(time, start, end) * plotW; };
    var X = function (j) { return Xtime(SER.timestamps[idx[j]]); };
    var Y = function (v) { return PT + (1 - (v - mn) / (mx - mn)) * (H - PT - PB); };
    chartGeom = { W: W, H: H, PL: PL, PR: PR, plotW: plotW, PT: PT, PB: PB, mn: mn, mx: mx, start: start, end: end, Xtime: Xtime, Y: Y };
    var s = "", z = Y(0);

    for (k = 0; k <= 3; k++) {
      var gv = mn + (mx - mn) * k / 3, gy = Y(gv);
      s += '<rect x="' + PL + '" y="' + gy.toFixed(1) + '" width="' + plotW + '" height="1" fill="#FFFFFF" fill-opacity=".045"/>';
      s += '<text x="' + (PL - 8) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" fill="#717996" font-size="9.5" font-family="JetBrains Mono">' +
        (chartMode === "signum" ? gv.toFixed(2) : chartMode === "lev" ? gv.toFixed(1) + "×" : Math.round(gv)) + "</text>";
    }
    if (M.zero && z > PT && z < H - PB)
      s += '<rect x="' + PL + '" y="' + (z - 0.5).toFixed(1) + '" width="' + plotW + '" height="1" fill="var(--ink2)" fill-opacity=".48"/>';

    M.series.forEach(function (sp, si) {
      var key = sp[0], col = sp[2], d = "", simulated = chartSource !== "recorded";
      idx.forEach(function (n, j) {
        var prev = idx[j - 1];
        var gap = !j || SER.timestamps[n] - SER.timestamps[prev] > 2.1 * 36e5 ||
          READ.chartCohortKey(SER.rows[n], simulated) !== READ.chartCohortKey(SER.rows[prev], simulated);
        d += (gap ? " M" : " L") + X(j).toFixed(1) + "," + Y(SER[key][n]).toFixed(1);
      });
      if (col === null) {
        s += '<defs><clipPath id="a' + si + '"><rect x="' + PL + '" y="0" width="' + plotW + '" height="' + Math.max(0, z) + '"/></clipPath>' +
          '<clipPath id="b' + si + '"><rect x="' + PL + '" y="' + z + '" width="' + plotW + '" height="' + Math.max(0, H - z) + '"/></clipPath></defs>';
        s += '<path d="' + d + '" fill="none" stroke="var(--long)" stroke-width="1.8" clip-path="url(#a' + si + ')"/>';
        s += '<path d="' + d + '" fill="none" stroke="var(--short)" stroke-width="1.8" clip-path="url(#b' + si + ')"/>';
      } else s += '<path d="' + d + '" fill="none" stroke="' + col + '" stroke-width="1.8"/>';
    });
    if (showPriceOverlay && MARKET_SERIES && MARKET_SERIES.prices && MARKET_SERIES.prices.BTC) {
      var btcPts = MARKET_SERIES.prices.BTC.filter(function (pt) { return pt[0] >= start && pt[0] <= end; });
      if (btcPts.length >= 2) {
        var pVals = btcPts.map(function (pt) { return pt[1]; });
        var pMn = Math.min.apply(null, pVals), pMx = Math.max.apply(null, pVals);
        var pPad = (pMx - pMn) * 0.1 || pMn * 0.05 || 1;
        pMn -= pPad; pMx += pPad;
        var Yp = function (v) { return PT + (1 - (v - pMn) / (pMx - pMn)) * (H - PT - PB); };
        var poly = btcPts.map(function (pt) {
          return Xtime(pt[0]).toFixed(1) + "," + Yp(pt[1]).toFixed(1);
        }).join(" ");
        s += '<polyline class="price-overlay" fill="none" stroke="var(--gold)" stroke-width="1.3" stroke-opacity=".72" points="' + poly + '"/>';
        [0, 1, 2, 3].forEach(function (step) {
          var pv = pMn + (pMx - pMn) * step / 3;
          s += '<text x="' + (W - 4) + '" y="' + (Yp(pv) + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--gold)" fill-opacity=".8" font-size="9" font-family="JetBrains Mono">' +
            fmtAxisPrice(pv) + "</text>";
        });
      }
    }
    [0, 1 / 3, 2 / 3, 1].forEach(function (fraction, n) {
      var label = new Date(start + fraction * (end - start)).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
      s += '<text x="' + (PL + fraction * plotW).toFixed(1) + '" y="' + (H - 8) + '" text-anchor="' + (n === 0 ? "start" : n === 3 ? "end" : "middle") +
        '" fill="#717996" font-size="10" font-family="JetBrains Mono">' + label + "</text>";
    });
    var visibleModeled = SER.modeledIntervals.filter(function (interval) {
      return interval.start <= end && interval.end > start;
    });
    visibleModeled.forEach(function (interval) {
      if (interval.start < start || interval.start > end) return;
      s += '<path class="rebalance-marker retrospective-rebalance-marker" data-timestamp="' + interval.start +
        '" data-provenance="modeled_retrospective" d="M' + Xtime(interval.start).toFixed(1) + ',16 V' + (H - PB) +
        '" stroke="var(--gold)" stroke-dasharray="3 4" opacity=".6"><title>Rebalance · ' +
        esc(chartTime(interval.start)) + ' ET</title></path>';
    });
    READ.chartRebalanceMarkers(SER.rows, chartSource !== "recorded").forEach(function (marker) {
      if (marker.timestamp < start || marker.timestamp > end) return;
      if (SER.modeledIntervals.some(function (interval) { return interval.start === marker.timestamp; })) return;
      s += '<path class="rebalance-marker" data-timestamp="' + marker.timestamp +
        '" d="M' + Xtime(marker.timestamp).toFixed(1) + ',16 V' + (H - PB) +
        '" stroke="var(--gold)" stroke-dasharray="3 4" opacity=".6"><title>Rebalance · ' +
        esc(chartTime(marker.timestamp)) + ' ET</title></path>';
    });
    s += '<line id="chart-xhair" x1="-10" y1="' + PT + '" x2="-10" y2="' + (H - PB) +
      '" stroke="var(--cyan)" stroke-width="1" opacity="0" pointer-events="none"/>';
    s += '<circle id="chart-xdot" cx="-10" cy="-10" r="3.5" fill="var(--cyan)" stroke="var(--void)" stroke-width="1.5" opacity="0" pointer-events="none"/>';
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="' + MODES[chartMode].label + ' over ' + chartRange + ' days.">' + s + "</svg>";
  }
  function chartLegend() {
    var M = MODES[chartMode];
    return '<div class="clegend">' + M.series.map(function (s) {
      return '<span><i style="background:' + (s[2] || "var(--ink2)") + '"></i>' + s[1] + "</span>";
    }).join("") +
      (showPriceOverlay ? '<span><i style="background:var(--gold)"></i>BTC price (right axis)</span>' : "") +
      '<span>Gold dashes: rebalance</span></div>';
  }
  function positioningChart() {
    return '<section class="positioning-chart" id="chartsec" aria-labelledby="positioning-title">' +
      '<div class="shead"><h2 id="positioning-title">The Hundred: positioning</h2>' +
      (RAW.cohort && RAW.cohort.status === "provisional" ? '<a class="chart-state" href="#cohort-notice">Provisional cohort ↓</a>' :
        RAW.cohort && RAW.cohort.status === "restored" ? '<a class="chart-state" href="#cohort-notice">Membership restored ↓</a>' : "") + '</div>' +
      '<div class="ctabs"><div class="tabs" id="cmode" aria-label="Chart metric">' +
      Object.keys(MODES).map(function (k) { return '<button data-c="' + k + '"' + (k === chartMode ? ' class="on"' : "") + ">" + MODES[k].label + "</button>"; }).join("") +
      '</div><div class="tabs" id="crange" aria-label="Chart time range">' +
      [30, 60, PUBLIC_HISTORY_DAYS]
        .map(function (r) { return '<button data-r="' + r + '"' + (r === chartRange ? ' class="on"' : "") + ">" + r + "D</button>"; }).join("") +
      '</div><button id="cprice" class="price-toggle' + (showPriceOverlay ? " on" : "") + '" aria-pressed="' + (showPriceOverlay ? "true" : "false") + '">+ BTC Price</button></div>' +
      '<div id="chart" tabindex="0" role="group" aria-label="Inspect chart using pointer or left and right arrow keys"></div><div id="chart-inspect" class="chart-inspect" aria-live="polite">Hover, tap, or use arrow keys to inspect an observation. Dollar tabs are in millions.</div><div id="clegend">' + chartLegend() + '</div>' +
      '</section>';
  }

  /* Privacy-safe distributions */
  var barMode = "position";
  var POSITION_RANGES = [
    [-140, -100], [-100, -50], [-50, -25], [-25, -10], [-10, -5], [-5, 0],
    [0, 5], [5, 10], [10, 25], [25, 50], [50, 100], [100, 140]
  ];
  var EQUITY_RANGES = [
    [0, .5], [.5, 1], [1, 2.5], [2.5, 5], [5, 10],
    [10, 25], [25, 50], [50, 100], [100, 140]
  ];
  function expandedBandValues(rows, ranges) {
    var out = [];
    rows.forEach(function (row, index) {
      var range = ranges[index], count = row.count, step = (range[1] - range[0]) / (count + 1);
      for (var j = 0; j < count; j++) {
        out.push({ value: range[0] + step * (j + 1), label: row.label });
      }
    });
    return out;
  }
  function traderSeries() {
    var rows = barMode === "position" ? POSITION_BUCKETS : EQUITY_BUCKETS;
    var ranges = barMode === "position" ? POSITION_RANGES : EQUITY_RANGES;
    var values = expandedBandValues(rows, ranges);
    if (barMode === "log") {
      values.forEach(function (row) { row.value = Math.log10(1 + Math.max(0, row.value)); });
    }
    values.sort(function (a, b) { return b.value - a.value; });
    return values;
  }
  function axisMoney(v) {
    if (barMode === "log") return v.toFixed(1);
    var a = Math.abs(v), label = a >= 100 ? a.toFixed(0) : a >= 10 ? a.toFixed(0) : a.toFixed(1);
    return (v < 0 ? MINUS : v > 0 ? "+" : "") + "$" + label + "M";
  }
  function barsSvg() {
    var points = traderSeries(), W = 1120, H = 258, PL = 50, PR = 4, PT = 14, PB = 28;
    var values = points.map(function (row) { return row.value; });
    var min = Math.min.apply(null, values.concat([0])), max = Math.max.apply(null, values.concat([0]));
    var pad = (max - min) * .08 || 1; min -= pad; max += pad;
    var plotH = H - PT - PB, y = function (v) { return PT + (max - v) / (max - min) * plotH; };
    var zero = y(0), bw = (W - PL - PR) / points.length, out = "";
    out += '<rect x="' + PL + '" y="' + zero.toFixed(1) + '" width="' + (W - PL - PR) +
      '" height="1" fill="var(--ink2)" fill-opacity=".56"/>';
    points.forEach(function (row, i) {
      var target = y(row.value), top = Math.min(zero, target), h = Math.max(1.5, Math.abs(target - zero));
      var color = barMode === "position"
        ? (row.value < 0 ? "var(--short)" : "var(--long)")
        : (barMode === "log" ? "var(--cyan)" : "var(--violet)");
      var title = "Anonymous account · public band " + row.label + " · representative height only";
      out += '<rect x="' + (PL + i * bw + .6).toFixed(1) + '" y="' + top.toFixed(1) +
        '" width="' + Math.max(1.2, bw - 1.2).toFixed(1) + '" height="' + h.toFixed(1) +
        '" fill="' + color + '" fill-opacity=".86"><title>' + esc(title) + "</title></rect>";
    });
    [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99].forEach(function (index) {
      out += '<text x="' + (PL + (index + .5) * bw).toFixed(1) + '" y="' + (H - 7) +
        '" text-anchor="middle" fill="#717996" font-size="9" font-family="JetBrains Mono">' +
        (index + 1) + "</text>";
    });
    out += '<text x="' + (PL - 7) + '" y="' + (PT + 7) +
      '" text-anchor="end" fill="#8F94B0" font-size="9.5" font-family="JetBrains Mono">' +
      axisMoney(max - pad) + "</text>";
    out += '<text x="' + (PL - 7) + '" y="' + (H - PB) +
      '" text-anchor="end" fill="#8F94B0" font-size="9.5" font-family="JetBrains Mono">' +
      axisMoney(min + pad) + "</text>";
    var label = barMode === "position" ? "position" : barMode === "equity" ? "equity" : "log equity";
    return '<svg viewBox="0 0 ' + W + " " + H +
      '" role="img" aria-label="' + D.totalWallets + " anonymous traders ordered by public " + label +
      ' band. Bar heights are range representatives, not exact trader values.">' + out + "</svg>";
  }

  /* ── 6 · render helpers ────────────────────────────────────────────── */
  var sortKey = READ.DEFAULT_BOARD_SORT.key,
    sortDir = READ.DEFAULT_BOARD_SORT.direction,
    boardClass = "all",
    boardQuery = "",
    selectedMarket = null,
    marketChartDays = 30,
    mktGeom = null;

  function filteredBoardAssets() {
    var q = boardQuery.trim().toLowerCase();
    return BOARD_ASSETS.filter(function (row) {
      if (boardClass !== "all" && row[6] !== boardClass) return false;
      if (!q) return true;
      return row[0].toLowerCase().indexOf(q) !== -1 ||
        row[7].toLowerCase().indexOf(q) !== -1 ||
        (CLASS_LABELS[row[6]] || "").toLowerCase().indexOf(q) !== -1;
    });
  }
  function boardClassTabs() {
    var counts = { all: BOARD_ASSETS.length };
    BOARD_ASSETS.forEach(function (row) { counts[row[6]] = (counts[row[6]] || 0) + 1; });
    var order = ["all"].concat(CLASS_ORDER.filter(function (c) { return counts[c] > 0; }));
    if (order.length <= 2) {
      return '<div class="tabs" id="bclass"><button class="on" data-cls="all">All (' + counts.all + ")</button></div>";
    }
    return '<div class="tabs" id="bclass" role="tablist" aria-label="Asset class filter">' +
      order.map(function (c) {
        return '<button data-cls="' + c + '"' + (c === boardClass ? ' class="on"' : "") + ">" +
          (CLASS_LABELS[c] || c) + " (" + counts[c] + ")</button>";
      }).join("") + "</div>";
  }
  function boardHeadHtml() {
    var cols = [
      { k: 0, label: "Market", tip: null },
      { k: 5, label: "Gross", tip: "Total long + short notional across the Hundred." },
      { k: 1, label: "Net", tip: null },
      { k: 2, label: "Tilt", tip: "Net exposure as a share of total long + short notional. +100% is all long; −100% is all short." },
      { k: 4, label: "Conviction", tip: "The asset’s weighted long-vs-short agreement across the Hundred: +1 is fully long-aligned, −1 fully short-aligned, and 0 balanced. Shown for crypto perpetuals." },
      { k: 3, label: "Traders", tip: null }
    ];
    return "<tr>" + cols.map(function (col) {
      var active = sortKey === col.k;
      var arrow = active ? (sortDir < 0 ? "▼" : "▲") : "↕";
      var label = col.tip
        ? '<span data-tip="' + esc(col.tip) + '" tabindex="0" aria-describedby="tip">' + col.label + "</span>"
        : col.label;
      return '<th' + (active ? ' class="sorted" aria-sort="' + (sortDir < 0 ? "descending" : "ascending") + '"' : ' aria-sort="none"') + '>' +
        '<button data-s="' + col.k + '">' + label + '<span class="arw" aria-hidden="true">' + arrow + "</span></button></th>";
    }).join("") + "</tr>";
  }
  function boardRows() {
    var rows = READ.sortBoard(filteredBoardAssets(), sortKey, sortDir);
    if (!rows.length) {
      return '<tr><td colspan="6" class="empty-row">No tracked markets match that filter.</td></tr>';
    }
    return rows.map(function (a) {
      var sym = a[0], net = a[1], tilt = a[2], tr = a[3], cv = a[4], gross = a[5], cls = a[6], display = a[7];
      var mag = Math.min(100, Math.abs(tilt)) / 100 * 31;
      var bar = tilt < 0 ? '<i style="right:50%;width:' + mag.toFixed(1) + 'px;background-color:var(--short)"></i>'
        : '<i style="left:50%;width:' + mag.toFixed(1) + 'px;background-color:var(--long)"></i>';
      var nameHtml = display && display !== sym ? '<span class="m-name">' + esc(display) + "</span>" : "";
      var pillHtml = (cls !== "crypto" || boardClass === "all" && CROSS_ASSET && CROSS_ASSET.hasTradFi)
        ? '<span class="cls-pill ' + esc(cls) + '">' + esc(CLASS_LABELS[cls] || cls) + "</span>"
        : "";
      var convCell = cv === null
        ? '<td class="mut">—</td>'
        : '<td class="' + (cv < 0 ? "dn" : cv > 0 ? "up" : "mut") + '">' + sgn(cv) + "</td>";
      var isSel = selectedMarket === sym;
      return '<tr class="mkt-row' + (isSel ? " selected" : "") + '" data-mkt="' + esc(sym) + '" tabindex="0" role="button" aria-label="Inspect ' + esc(sym) + ' chart"><td class="m">' + esc(sym) + nameHtml + pillHtml + '<span class="row-cue" aria-hidden="true">↗</span></td>' +
        '<td class="mut">' + grossText(gross) + "</td>" +
        '<td class="' + (net < 0 ? "dn" : net > 0 ? "up" : "mut") + '">' + money(net) + "</td>" +
        '<td class="tilt-cell mut">' + sgn(tilt, 0) + '%<span class="tilt">' + bar + "</span></td>" +
        convCell + "<td>" + tr + "</td></tr>";
    }).join("");
  }
  function marketChartSvg(points, days) {
    if (!points || points.length < 2) {
      mktGeom = null;
      return '<div class="chart-inspect">Additional hourly observations are accruing for this market. Live aggregate figures appear above.</div>';
    }
    var end = points[points.length - 1][0];
    var start = end - days * 864e5;
    var vis = points.filter(function (pt) { return pt[0] >= start; });
    if (vis.length < 2) { vis = points; start = vis[0][0]; }
    var host = el("mkt-chart"), measured = host && host.getBoundingClientRect().width;
    var W = Math.max(280, measured || Math.min(1080, window.innerWidth - 76)), H = 200, PL = 56, PR = 58, PT = 16, PB = 24;
    var plotW = W - PL - PR;
    var nets = vis.map(function (pt) { return pt[1] / 1e6; });
    var mn = Math.min.apply(null, nets.concat([0])), mx = Math.max.apply(null, nets.concat([0]));
    var pad = (mx - mn) * 0.14 || 1; mn -= pad; mx += pad;
    var X = function (t) { return PL + READ.timeFraction(t, start, end) * plotW; };
    var Y = function (v) { return PT + (1 - (v - mn) / (mx - mn)) * (H - PT - PB); };
    var z = Y(0), s = "";
    for (var k = 0; k <= 3; k++) {
      var gv = mn + (mx - mn) * k / 3, gy = Y(gv);
      s += '<rect x="' + PL + '" y="' + gy.toFixed(1) + '" width="' + plotW + '" height="1" fill="#FFFFFF" fill-opacity=".045"/>';
      s += '<text x="' + (PL - 8) + '" y="' + (gy + 3.5).toFixed(1) + '" text-anchor="end" fill="#717996" font-size="9.5" font-family="JetBrains Mono">' +
        (gv < 0 ? MINUS : gv > 0 ? "+" : "") + "$" + Math.abs(gv).toFixed(Math.abs(gv) >= 10 ? 0 : 1) + "M</text>";
    }
    if (z > PT && z < H - PB) {
      s += '<rect x="' + PL + '" y="' + (z - 0.5).toFixed(1) + '" width="' + plotW + '" height="1" fill="var(--ink2)" fill-opacity=".48"/>';
    }
    var d = "";
    vis.forEach(function (pt, j) {
      var gap = !j || (pt[0] - vis[j - 1][0]) > 24 * 36e5;
      d += (gap ? " M" : " L") + X(pt[0]).toFixed(1) + "," + Y(pt[1] / 1e6).toFixed(1);
    });
    s += '<defs><clipPath id="ma"><rect x="' + PL + '" y="0" width="' + plotW + '" height="' + Math.max(0, z) + '"/></clipPath>' +
      '<clipPath id="mb"><rect x="' + PL + '" y="' + z + '" width="' + plotW + '" height="' + Math.max(0, H - z) + '"/></clipPath></defs>';
    s += '<path d="' + d + '" fill="none" stroke="var(--long)" stroke-width="1.9" clip-path="url(#ma)"/>';
    s += '<path d="' + d + '" fill="none" stroke="var(--short)" stroke-width="1.9" clip-path="url(#mb)"/>';

    var priced = vis.filter(function (pt) { return pt[2] !== null && pt[2] > 0; });
    if (priced.length >= 2) {
      var pVals = priced.map(function (pt) { return pt[2]; });
      var pMn = Math.min.apply(null, pVals), pMx = Math.max.apply(null, pVals);
      var pPad = (pMx - pMn) * 0.1 || pMn * 0.05 || 1;
      pMn -= pPad; pMx += pPad;
      var Yp = function (v) { return PT + (1 - (v - pMn) / (pMx - pMn)) * (H - PT - PB); };
      var poly = priced.map(function (pt) { return X(pt[0]).toFixed(1) + "," + Yp(pt[2]).toFixed(1); }).join(" ");
      s += '<polyline fill="none" stroke="var(--gold)" stroke-width="1.4" stroke-opacity=".82" points="' + poly + '"/>';
      [0, 1, 2, 3].forEach(function (step) {
        var pv = pMn + (pMx - pMn) * step / 3;
        s += '<text x="' + (W - 4) + '" y="' + (Yp(pv) + 3.5).toFixed(1) + '" text-anchor="end" fill="var(--gold)" fill-opacity=".85" font-size="9" font-family="JetBrains Mono">' +
          fmtAxisPrice(pv) + "</text>";
      });
    }
    [0, 1 / 3, 2 / 3, 1].forEach(function (fraction, n) {
      var label = new Date(start + fraction * (end - start)).toLocaleDateString("en-US", { timeZone: "America/New_York", month: "short", day: "numeric" });
      s += '<text x="' + (PL + fraction * plotW).toFixed(1) + '" y="' + (H - 6) + '" text-anchor="' + (n === 0 ? "start" : n === 3 ? "end" : "middle") +
        '" fill="#717996" font-size="9.5" font-family="JetBrains Mono">' + label + "</text>";
    });
    s += '<line id="mkt-xhair" x1="-10" y1="' + PT + '" x2="-10" y2="' + (H - PB) + '" stroke="var(--cyan)" stroke-width="1" opacity="0" pointer-events="none"/>';
    s += '<circle id="mkt-xdot" cx="-10" cy="-10" r="3.5" fill="var(--cyan)" stroke="var(--void)" stroke-width="1.5" opacity="0" pointer-events="none"/>';
    mktGeom = { W: W, PL: PL, plotW: plotW, start: start, end: end, X: X, Y: Y, vis: vis };
    return '<svg viewBox="0 0 ' + W + " " + H + '" role="img" aria-label="Net positioning and reference price history.">' + s + "</svg>";
  }
  function renderMarketInspector() {
    var host = el("market-inspector");
    if (!host) return;
    if (!selectedMarket) {
      host.hidden = true;
      host.innerHTML = "";
      return;
    }
    var row = BOARD_ASSETS.filter(function (a) { return a[0] === selectedMarket; })[0];
    if (!row) {
      selectedMarket = null;
      host.hidden = true;
      host.innerHTML = "";
      return;
    }
    var sym = row[0], net = row[1], tilt = row[2], tr = row[3], cv = row[4], gross = row[5], cls = row[6], display = row[7];
    var seriesEntry = MARKET_SERIES && MARKET_SERIES.markets && MARKET_SERIES.markets[sym];
    var pts = seriesEntry ? seriesEntry.points : null;
    var latestPx = pts && pts.length ? pts[pts.length - 1][2] : null;
    var chartBody = MARKET_SERIES
      ? marketChartSvg(pts, marketChartDays)
      : '<div class="chart-inspect">Loading positioning and price history…</div>';

    host.hidden = false;
    host.innerHTML =
      '<div class="mkt-insp-head"><div class="mkt-insp-title">' +
      '<strong>' + esc(sym) + '</strong>' +
      (display && display !== sym ? '<span class="dn-sub">' + esc(display) + '</span>' : "") +
      '<span class="cls-pill ' + esc(cls) + '">' + esc(CLASS_LABELS[cls] || cls) + '</span></div>' +
      '<div class="mkt-insp-actions"><div class="tabs" id="mrange" aria-label="Market chart range">' +
      [30, 90].map(function (r) { return '<button data-mr="' + r + '"' + (r === marketChartDays ? ' class="on"' : "") + ">" + r + "D</button>"; }).join("") +
      '</div><button class="mkt-close" id="mkt-close" aria-label="Close market chart">× Close</button></div></div>' +
      '<div class="mkt-kpis">' +
      '<div class="mkt-kpi"><span>Net exposure</span><b class="n ' + (net < 0 ? "dn" : "up") + '">' + money(net) + '</b></div>' +
      '<div class="mkt-kpi"><span>Gross notional</span><b class="n">' + grossText(gross) + '</b></div>' +
      '<div class="mkt-kpi"><span>Tilt</span><b class="n">' + sgn(tilt, 0) + '%</b></div>' +
      '<div class="mkt-kpi"><span>Conviction</span><b class="n ' + (cv === null ? "mut" : cv < 0 ? "dn" : "up") + '">' + (cv === null ? "—" : sgn(cv)) + '</b></div>' +
      '<div class="mkt-kpi"><span>Active traders</span><b class="n">' + tr + '</b></div>' +
      '<div class="mkt-kpi"><span>Reference mark</span><b class="n" style="color:var(--gold)">' + fmtPrice(latestPx) + '</b></div>' +
      '</div>' +
      '<div id="mkt-chart">' + chartBody + '</div>' +
      '<div id="mkt-inspect" class="chart-inspect" aria-live="polite">Hover or tap chart to inspect net positioning vs. reference price. Left axis: Net ($M). Right axis: Price (gold).</div>' +
      '<div class="mkt-insp-foot"><span>In Telegram: <code>/read ' + esc(sym) + '</code> · <code>/watch ' + esc(sym) + '</code></span>' +
      '<a href="' + esc(CFG.telegramBot || "https://t.me/AntesignaSignalsBot") + '" target="_blank" rel="noopener">Open @AntesignaSignalsBot →</a></div>';

    var closeBtn = el("mkt-close");
    if (closeBtn) {
      closeBtn.addEventListener("click", function () {
        selectedMarket = null;
        renderMarketInspector();
        el("tbody").innerHTML = boardRows();
      });
    }
    var mrange = el("mrange");
    if (mrange) {
      mrange.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-mr]"); if (!b) return;
        marketChartDays = +b.getAttribute("data-mr");
        renderMarketInspector();
      });
    }
    var mchart = el("mkt-chart");
    if (mchart && mktGeom && mktGeom.vis && mktGeom.vis.length >= 2) {
      function inspectMkt(e) {
        var svg = mchart.querySelector("svg");
        if (!svg || !mktGeom) return;
        var box = svg.getBoundingClientRect();
        var frac = ((e.clientX - box.left) / box.width * mktGeom.W - mktGeom.PL) / mktGeom.plotW;
        var wanted = mktGeom.start + Math.max(0, Math.min(1, frac)) * (mktGeom.end - mktGeom.start);
        var best = mktGeom.vis[0];
        mktGeom.vis.forEach(function (pt) { if (Math.abs(pt[0] - wanted) < Math.abs(best[0] - wanted)) best = pt; });
        var x = mktGeom.X(best[0]), y = mktGeom.Y(best[1] / 1e6);
        var line = el("mkt-xhair"), dot = el("mkt-xdot");
        if (line) { line.setAttribute("x1", x.toFixed(1)); line.setAttribute("x2", x.toFixed(1)); line.setAttribute("opacity", "0.75"); }
        if (dot) { dot.setAttribute("cx", x.toFixed(1)); dot.setAttribute("cy", y.toFixed(1)); dot.setAttribute("opacity", "1"); }
        el("mkt-inspect").textContent = chartTime(best[0]) + " ET · Net " + money(best[1] / 1e6) +
          (best[2] !== null ? " · Mark " + fmtPrice(best[2]) : "") + " · " + best[3] + " traders";
      }
      mchart.addEventListener("pointermove", inspectMkt);
      mchart.addEventListener("pointerdown", inspectMkt);
      mchart.addEventListener("pointerleave", function () {
        var line = el("mkt-xhair"), dot = el("mkt-xdot");
        if (line) line.setAttribute("opacity", "0");
        if (dot) dot.setAttribute("opacity", "0");
      });
    }
  }
  function grossText(gross) {
    if (gross === null || gross === undefined) return "—";
    if (gross < 1) return "&lt;$1M";
    return "$" + (gross >= 10 ? gross.toFixed(0) : gross.toFixed(1)) + "M";
  }
  function crossAssetPanel() {
    if (!CROSS_ASSET || !CROSS_ASSET.hasTradFi) return "";
    var maxAbs = Math.max.apply(null, CROSS_ASSET.classes.map(function (r) { return Math.abs(r.net_usd); })) || 1;
    var rowsHtml = CROSS_ASSET.classes.map(function (r) {
      var netM = r.net_usd / 1e6;
      var pct = Math.min(48, Math.max(2, (Math.abs(r.net_usd) / maxAbs) * 48));
      var tiltPct = Math.round(r.tilt * 100);
      var shown = r.markets_shown || 0;
      var subMeta = (shown > 0 ? shown + (shown === 1 ? " market" : " markets") : "aggregate only") +
        " · " + absMoney(r.gross_usd / 1e6);
      return '<div class="xa-row">' +
        '<div class="xa-name"><strong>' + esc(r.label || CLASS_LABELS[r.asset_class] || r.asset_class) + '</strong><span>' +
        subMeta + '</span></div>' +
        '<div class="xa-track"><div class="xa-fill ' + (netM < 0 ? "s" : "l") + '" style="width:' + pct.toFixed(1) + '%"></div></div>' +
        '<span class="xa-net n ' + (netM < 0 ? "dn" : "up") + '">' + money(netM) + "</span>" +
        '<span class="xa-tilt n">' + sgn(tiltPct, 0) + "%</span></div>";
    }).join("");

    var jumpsHtml = CROSS_ASSET.nonCryptoClasses
      .filter(function (r) { return (r.markets_shown || 0) > 0; })
      .map(function (r) {
        return '<button class="xa-jump" data-jump-cls="' + esc(r.asset_class) + '">' +
          esc(r.label || CLASS_LABELS[r.asset_class] || r.asset_class) + " (" + r.markets_shown + ") →</button>";
      }).join("");

    return '<div class="xa-panel hud-card" id="cross-asset-panel">' +
      '<div class="xa-head"><div class="xa-head-l">' +
      '<span class="sec-idx">01</span><span class="lbl">Cross-asset split · same 100 screened accounts</span>' +
      '<span class="hud-tag live">24/7 LIVE</span></div>' +
      '<div class="xa-totals n"><span>Combined <b class="' + (CROSS_ASSET.combinedNetM < 0 ? "dn" : "up") + '">' +
      money(CROSS_ASSET.combinedNetM) + '</b> net</span><span>Gross <b>' +
      absMoney(CROSS_ASSET.combinedGrossM) + '</b></span><span><b>' + CROSS_ASSET.classCount + '</b> asset classes</span></div></div>' +
      '<div class="xa-grid"><div class="xa-bars">' + rowsHtml + '</div>' +
      '<div class="xa-note"><p>' + crossAssetNarrative() + '</p>' +
      '<div class="xa-jumps">' + jumpsHtml + '</div></div></div></div>';
  }
  function tierRows() {
    var maxEquity = Math.max.apply(null, EQUITY_TIERS.map(function (b) { return b.equity_usd_rounded; })) || 1;
    return EQUITY_TIERS.map(function (b) {
      var total = b.wallet_count || 1;
      var width = Math.max(3, b.equity_usd_rounded / maxEquity * 100);
      return '<div class="tier"><span class="tl">' + esc(b.label) + '</span><span class="c">' +
        b.wallet_count + " traders</span>" +
        '<div class="ttrack"><div class="tbar" style="width:' + width.toFixed(1) + '%">' +
        '<i class="s" style="width:' + (b.short_count / total * 100).toFixed(1) + '%"></i>' +
        '<i class="l" style="width:' + (b.long_count / total * 100).toFixed(1) + '%"></i>' +
        '<i class="f" style="width:' + (b.flat_count / total * 100).toFixed(1) + '%"></i></div></div>' +
        '<span class="e">' + compactEquity(b.equity_usd_rounded) + " equity</span></div>";
    }).join("");
  }
  function compactEquity(value) {
    if (value >= 1e9) return "$" + (value / 1e9).toFixed(1).replace(/\.0$/, "") + "B";
    if (value >= 1e6) return "$" + (value / 1e6).toFixed(1).replace(/\.0$/, "") + "M";
    return "$" + (value / 1e3).toFixed(0) + "K";
  }
  function ticks() {
    var out = "", i, checked = {}, alerted = {};
    WATCH_ACTIVITY.check_slots.forEach(function (slot) { checked[slot] = true; });
    WATCH_ACTIVITY.alert_slots.forEach(function (slot) { alerted[slot] = true; });
    for (i = 0; i < 168; i++) {
      out += '<i class="' + (alerted[i] ? "a" : checked[i] ? "c" : "") +
        '" title="' + (alerted[i] ? "Delivered Watch alert" : checked[i] ? "Completed hourly check" : "Scheduled hour") + '"></i>';
    }
    return out;
  }
  function countWord(value) {
    return ["No", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten"][value] || String(value);
  }
  function tapeHalf() {
    var lead = '<span class="ttag">LIVE // SIGNUM ' + sgn(D.signum) + " · " + D.shortMkts + "S/" + D.longMkts + "L" +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi ? " · COMBINED " + money(CROSS_ASSET.combinedNetM) : "") + "</span>";
    var cryptoTop = BOARD_ASSETS.filter(function (a) { return a[6] === "crypto"; }).slice(0, 10);
    var tradfiTop = BOARD_ASSETS.filter(function (a) { return a[6] !== "crypto"; }).slice(0, 6);
    var list = cryptoTop.concat(tradfiTop);
    return lead + list.map(function (a) {
      return '<span class="tmk"><span class="s">' + esc(a[0]) + '</span>' +
        (a[6] !== "crypto" ? '<span class="tcls">' + esc(CLASS_LABELS[a[6]] || a[6]) + "</span>" : "") +
        '<span class="v ' + (a[1] < 0 ? "dn" : "up") + '">' + money(a[1]) +
        '</span><span class="d mut">' + sgn(a[2], 0) + "%</span></span>";
    }).join("");
  }
  function watchStatus() {
    return {
      card: '<div class="alert hud-card-gold"><div class="h"><span><b>Antesigna</b> · The Watch</span><span class="hud-tag gold">HOURLY ENGINE</span></div>' +
        '<div class="b"><span class="trig">Quiet until the shift is material</span>' +
        '<div class="m">Receive a direct Telegram alert only when the 100 screened traders meaningfully move.</div>' +
        '<ul class="alert-list">' +
        '<li>Regime turns (Net Short ↔ Neutral ↔ Net Long) with buffer protection</li>' +
        '<li>Major per-market net, tilt, or conviction shifts across the full board</li>' +
        '<li>Zero daily filler, zero wallet noise, instant one-click cancel via <code>/billing</code></li>' +
        '</ul>' +
        '<div class="alert-actions"><a class="btn b-ghost" href="' + esc(CFG.telegramSample) + '" target="_blank" rel="noopener">Send a sample in Telegram →</a></div>' +
        '<div class="f">Aggregate positioning data only; never financial advice. Paid alerts stay private to active members.</div></div></div>'
    };
  }

  function render() {
    var dsv = distSvg(), hh = etTime(D.generatedAt);
    var stamp = D.generatedAt.toLocaleDateString("en-CA", { timeZone: "America/New_York" }) + " · " + hh;
    var MOVED = movers(), WATCH = watchStatus();
    var longBars = EQUITY_TIERS.reduce(function (sum, b) { return sum + b.long_count; }, 0);
    var shortBars = EQUITY_TIERS.reduce(function (sum, b) { return sum + b.short_count; }, 0);
    var flatBars = EQUITY_TIERS.reduce(function (sum, b) { return sum + b.flat_count; }, 0);
    var totalMarkets = CROSS_ASSET ? CROSS_ASSET.totalMarketCount : D.marketsShown;

    el("app").innerHTML =
      '<div class="tape"><div class="tapetrack" id="tt"><div class="thalf">' + tapeHalf() +
      '</div><div class="thalf">' + tapeHalf() + "</div></div></div>" +

      '<div class="nav-wrap"><div class="wrap"><nav class="nav" aria-label="Primary">' +
      '<a class="brand" href="/"><img src="assets/img/mark.webp" alt="" width="130" height="69"><span class="bname">Ante<i>signa</i></span></a>' +
      '<div class="links"><a class="on" href="/">The Read</a><a href="#board">The Board</a><a href="#hundred">The Hundred</a>' +
      '<a href="/ledger/">The Ledger</a><a href="/method/">The Method</a><a href="#watch">The Watch</a></div>' +
      '<div class="navr"><span class="cd"><i class="dot"></i><span id="cd">NEXT</span></span>' +
      '<a class="btn b-ghost" href="#read">Get the read</a><a class="btn b-gold" href="#watch">Start the Watch</a></div>' +
      "</nav></div></div><div class=\"rail\"></div>" +

      (D.ageMinutes > STALE_MINUTES
        ? '<div class="wrap"><div class="stale" role="alert">This read is ' +
          Math.max(2, Math.floor(D.ageMinutes / 60)) +
          " hours old. The hourly refresh has not completed since " + hh + " ET.</div></div>"
        : "") +

      '<div class="wrap"><section class="hero"><div class="eyeb">' +
      '<h1 class="id"><span class="hud-tag cyan">BEHAVIORALLY SCREENED</span> Live positioning of 100 directional Hyperliquid traders</h1><span class="n">' + stamp + " ET</span></div>" +
      '<div class="hgrid"><div class="signal-summary">' +
      '<div class="signal-label" data-tip="SIGNUM weights each market’s net exposure relative to cohort equity by its share of eligible gross exposure. It is not bounded to ±1. The raw perpetual-position formula is unchanged." tabindex="0" role="button" aria-describedby="tip">SIGNUM</div>' +
      '<div class="big n" style="' + heatStyle(D.signum) + '">' + sgn(D.signum).replace(MINUS, "-") + "</div>" +
      '<div class="bmeta"><span class="n">Δ1h ' + oneHourChange() + "</span> · exposure-weighted lean · unbounded</div>" +
      '<div class="marks">Crypto perps <b class="n ' + (D.net < 0 ? "dn" : "up") + '">' + money(D.net) +
      '</b> · updated ' + hh + ' ET' +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi
        ? '<br>Cross-asset <b class="n ' + (CROSS_ASSET.combinedNetM < 0 ? "dn" : "up") + '">' + money(CROSS_ASSET.combinedNetM) +
          '</b> <span class="mut">(' + CROSS_ASSET.classCount + ' classes · ' + absMoney(CROSS_ASSET.combinedGrossM) + ' gross)</span>'
        : '<br><span class="mut">aggregate positions · refreshed hourly</span>') +
      '</div>' +
      '<h2 class="headline">' + esc(headline()) + "</h2>" +
      '<p class="sub"><b>' + esc(D.lead.detail) + '</b> Across crypto perpetuals, the Hundred are net <b class="n">' +
      money(D.net) + "</b>, with <b>" + D.grossShortPct + "%</b> of gross exposure short, " +
      (D.longMkts > D.shortMkts ? "yet <b>long in " + D.longMkts + " of " + D.marketsShown + "</b> markets" :
        "and <b>short in " + D.shortMkts + " of " + D.marketsShown + "</b> markets") +
      '. <a href="/method/">Method →</a></p>' +
      '<div class="trust">Positioning only, never advice · Hourly, not real-time</div>' +
      '</div>' + positioningChart() + '</div>' +
      (RAW.cohort && RAW.cohort.status === "provisional" ? '<div class="callout" id="cohort-notice"><b>Provisional rebalance active.</b> A large, data-validated membership change was applied automatically. The pre-change cohort is tracked separately for review. Cohort changes are not trader activity; earlier published readings remain unchanged. The chart shows the latest successful hourly observation.</div>' :
        RAW.cohort && RAW.cohort.status === "restored" ? '<div class="callout" id="cohort-notice"><b>Previous membership restored.</b> Restoration applies going forward. Earlier published observations remain unchanged.</div>' : "") +
      crossAssetPanel() +
      '<div class="positioning-context"><div><span class="lbl">Capital</span><b>' + money(D.net) + '</b><span>crypto perpetual net' +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi ? ' · ' + money(CROSS_ASSET.combinedNetM) + ' across all asset classes' : '') + '</span></div>' +
      '<div><span class="lbl">Trader agreement</span><b><span class="up">' + longBars + ' long</span> · <span class="dn">' + shortBars + ' short</span> · ' + flatBars + ' near-flat</b><span>Under $100K net is near-flat; not counted as bullish</span></div>' +
      '<div><span class="lbl">Cohort &amp; coverage</span><b>' + D.cohortAgeDays + ' days since rebalance · ' + D.wallets + '/' + D.totalWallets + '</b><span>' +
      (D.cohortAgeDays > 14 ? 'Rebalance overdue; current membership remains live' : 'Accounts resolved this hour; not all hold open exposure') + '</span></div>' +
      (D.concentration ? '<div><span class="lbl">Concentration</span><b>Top five ≈' + D.concentration.top_five_gross_share_pct_rounded + '% of gross</b><span>' + D.concentration.gross_active_wallets + ' accounts hold at least $250K gross · share rounded to 5 points</span></div>' : "") + '</div>' +

      '<div class="cta"><a class="btn b-gold btn-lg" href="#watch">Start the Watch</a>' +
      '<a class="btn b-ghost btn-lg" href="' + esc(CFG.telegramSample) + '" target="_blank" rel="noopener">Try a Telegram sample</a>' +
      '<a class="btn b-ghost btn-lg" href="#read">Get the free read</a>' +
      '<span class="ctan">Hourly aggregate read · No wallet connection · Cancel anytime</span></div></section></div>' +

      '<div class="strip">' +
      '<div><div class="v n">' + D.trackedHours.toLocaleString("en-US") + '</div><div class="k">hours tracked since Jan 17, 2026</div></div>' +
      '<div><div class="v n">' + D.wallets + " / " + D.totalWallets + '</div><div class="k">screened accounts resolved</div></div>' +
      '<div><div class="v n">' + totalMarkets + '</div><div class="k">' + (CROSS_ASSET && CROSS_ASSET.hasTradFi ? 'cross-asset markets held' : 'markets currently held') + '</div></div>' +
      '<div><div class="v n">' + D.publicWindowDays + ' d</div><div class="k">rolling public history</div></div></div>' +

      '<div class="wrap"><section class="sec distribution-section" id="distribution" aria-labelledby="distribution-title">' +
      '<div class="shead"><h2 id="distribution-title"><span class="sec-idx">02</span>Daily distribution</h2></div>' +
      '<div class="ssub"><span data-tip="One reading per Eastern calendar day. Cohort changes remain part of the public record. The white line is now." tabindex="0" role="button" aria-describedby="tip">' + D.dailyScores.length + ' days · today marked · one reading per day</span></div>' +
      '<div class="dist"><div class="today" style="left:' + dsv.pct.toFixed(2) + '%">Today</div>' + dsv.svg +
      '<div class="dcap"><span>Max short ' + D.lo.toFixed(2) + '</span><span class="z" style="left:' + dsv.zpct.toFixed(2) + '%">Neutral</span><span>Max long +' + D.hi.toFixed(2) + "</span></div></div>" +
      '<div class="chips">' +
      '<span class="chip">' + (D.shorterThanPct >= 50 ? "More short than " + D.shorterThanPct :
        "More long than " + (100 - D.shorterThanPct)) + "% of daily samples</span>" +
      (D.daysSinceLong !== null ? '<span class="chip n">Net long last seen <b>' + Math.round(D.daysSinceLong) + "d</b> ago</span>" : "") +
      '<span class="chip"><span data-tip="How many of the tracked crypto markets share the cohort-level lean." tabindex="0" role="button" aria-describedby="tip">Breadth</span> <b>' + D.longMkts + "/" + D.marketsShown + " long</b></span>" +
      '<span class="chip n">Leverage <b>' + D.aggLev.toFixed(2) + "×</b></span></div></section></div>" +

      '<div class="wrap"><section class="sec"><div class="shead"><h2><span class="sec-idx">03</span>What moved</h2>' +
      '<div class="tabs"><button class="on">' + D.windowHours + "H</button></div></div>" +
      '<div class="ssub">Net exposure changes across the Hundred. Quantity attribution separates fresh positioning flow from price movement.</div><div>' +
      (D.movement ? '<div class="callout">Latest ' + D.movement.hours + 'h, same 100 accounts: net quantity changes contributed approximately <b>' + movementMoney(D.movement.quantity_usd_rounded) + '</b>; price marking contributed <b>' + movementMoney(D.movement.price_usd_rounded) + '</b>' +
        (D.movement.unclassified_usd_rounded ? '; unclassified <b>' + money(D.movement.unclassified_usd_rounded / 1e6) + '</b>' : "") + '. Quantities changed in <b>' + D.movement.changed_accounts + '</b> accounts. Values are rounded to $1M and do not identify individual orders or trader intent.</div>' :
        '<div class="quiet">Quantity-versus-price attribution appears only with two comparable, complete observations and at least three accounts changing quantities.</div>') +
      MOVED.map(function (m) {
        return '<div class="mv"><span class="t">' + esc(m[0]) + '</span><span class="d n ' + (m[1] > 0 ? "up" : "dn") + '">' +
          (m[1] > 0 ? "▲ " : "▼ ") + money(m[1]).replace(/^[+−]/, "") + '</span><span class="c">' + m[2] + "</span></div>";
      }).join("") +
      '</div><div class="quiet">◆ The Watch checks for material aggregate changes after every successful hourly refresh.</div></section></div>' +

      '<div class="wrap"><section class="sec" id="board"><div class="shead"><h2><span class="sec-idx">04</span>The Board</h2>' +
      '<span class="hud-tag">$250K FLOOR · ≥3 TRADERS</span></div>' +
      '<div class="ssub">Every market the Hundred currently hold across crypto' +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi ? ', equities, commodities, and pre-IPO' : '') +
      ' — <b class="dn">' + D.shortMkts + ' crypto short</b> · <b class="up">' + D.longMkts + ' crypto long</b>' +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi ? ' · <b class="' + (CROSS_ASSET.nonCryptoNetM < 0 ? "dn" : "up") + '">' + CROSS_ASSET.nonCryptoMarketCount + ' cross-asset markets (' + money(CROSS_ASSET.nonCryptoNetM) + ')</b>' : '') +
      '.</div>' +
      '<div class="board-controls">' + boardClassTabs() +
      '<input id="board-search" class="board-search" type="search" value="' + esc(boardQuery) + '" placeholder="Filter ticker or name…" aria-label="Filter markets by ticker or name"></div>' +
      '<div id="market-inspector" class="mkt-inspector hud-card" hidden></div>' +
      '<div class="tw"><table><thead id="bhead">' + boardHeadHtml() + '</thead><tbody id="tbody">' + boardRows() + "</tbody></table></div>" +
      '<div class="bfoot"><span id="bcount">' + filteredBoardAssets().length + ' of ' + totalMarkets + ' tracked markets shown</span>' +
      '<span>Click any row to chart positioning vs. price · refreshed hourly</span></div></section></div>' +

      '<div class="wrap"><section class="sec" id="hundred"><div class="shead"><h2><span class="sec-idx">05</span>The Hundred</h2>' +
      '<div class="tabs" id="htabs"><button class="on" data-h="size">By size</button><button data-h="trader">By trader</button></div></div>' +
      '<div class="ssub" id="hsub">Where the equity sits, and which way each tier leans</div>' +
      '<div id="hsize">' + tierRows() +
      '<div class="legend"><span><i style="background:var(--short)"></i>Net short</span>' +
      '<span><i style="background:var(--long)"></i>Net long</span>' +
      '<span><i style="background:#3A3D55"></i>Flat</span></div>' +
      '<div class="callout">' + bucketInsight() + "</div></div>" +
      '<div id="htrader" hidden><div class="tabs" id="btabs" style="margin-bottom:14px;width:fit-content">' +
      '<button class="on" data-b="position">Position</button><button data-b="equity">Equity</button><button data-b="log">Log</button></div>' +
      '<div id="bars">' + barsSvg() + "</div>" +
      '<div class="bfoot"><span id="bfl">' + D.totalWallets + " anonymous bars ordered by public position band · " + longBars + " long · " + shortBars +
      ' short · ' + flatBars + ' near-flat (under $100K net)</span><span>Aggregate range view</span></div></div></section></div>' +

      '<div class="wrap"><div class="duo">' +
      '<div><h3>The Ledger</h3><p>Scheduled aggregate positioning snapshots, retained whether the read later looks useful or wrong.</p><a href="/ledger/">Read the Ledger →</a></div>' +
      '<div><h3>The Method</h3><p>Why we screen out funding farmers and market makers, how cross-asset coverage works, and how to read Signum.</p><a href="/method/">Read the Method →</a></div>' +
      '</div></div><div class="rail"></div>' +

      '<div class="wrap"><section class="sec watch" style="border-top:0" id="watch"><div class="wgrid"><div>' +
      '<div class="lbl" style="color:var(--gold)">Antesigna // The Watch</div>' +
      '<h2 class="big2">Up to ' + WATCH_ACTIVITY.scheduled_check_count + " checks a week. " +
      countWord(WATCH_ACTIVITY.delivered_alert_count) + " " +
      (WATCH_ACTIVITY.delivered_alert_count === 1 ? "alert." : "alerts.") + "</h2>" +
      "<p>Everything above is free. The Watch runs the same measurement every hour across all " + D.marketsShown +
      " crypto markets and contacts you only when the aggregate state actually changes — when a regime, Signum, or market-level positioning move clears the production materiality rules.</p>" +
      '<div class="ticks">' + ticks() + '</div><div class="tfoot"><span>7 days ago</span><span>Now</span></div>' +
      '<div class="watch-summary"><b>' + WATCH_ACTIVITY.recorded_check_count + "</b> completed checks in the rolling log · <b>" +
      WATCH_ACTIVITY.delivered_alert_count + "</b> " +
      (WATCH_ACTIVITY.delivered_alert_count === 1 ? "alert" : "alerts") + " delivered.</div>" +
      '<div class="price"><div class="price-top"><div class="p n">$14<small>/mo</small></div>' +
      '<div class="f">or $119/year (save 29%) · 7-day first-payment refund<br>One-click cancel via /billing in Telegram · Instant invite after checkout</div></div>' +
      '<div class="price-actions"><a class="btn b-gold btn-lg" href="' + esc(CFG.checkoutMonthly) + '" rel="noopener">Start the Watch</a>' +
      '<a class="annual" href="' + esc(CFG.checkoutAnnual) + '" rel="noopener">Annual checkout →</a></div></div>' +
      (CFG.transitionNote ? '<p class="transition">' + esc(CFG.transitionNote) + "</p>" : "") + '</div>' +
      '<div>' + WATCH.card + '<p class="after">Review the measurement framework in <a href="/method/">The Method →</a></p></div>' +
      "</div></section></div>" +

      '<div class="wrap"><section class="sec" id="read"><div class="rgrid"><div>' +
      '<h2 class="big2">Get the read</h2>' +
      "<p>Twice a day, the same aggregate read you just looked at — in Telegram, with email available as a free weekly brief.</p>" +
      '<div class="form"><a class="btn b-ghost btn-lg" href="' + esc(CFG.telegramPublic) + '" target="_blank" rel="noopener">Open Telegram</a>' +
      '<a class="btn b-ghost btn-lg" href="' + esc(CFG.telegramSample) + '" target="_blank" rel="noopener">Send one sample</a></div>' +
      '<div class="newsletter" id="newsletterEmbed" aria-label="Email signup"></div>' +
      '<div class="trust">10:00 &amp; 18:00 ET · 2 messages a day</div></div>' +
      '<div><div class="lbl" style="margin-bottom:10px">Today’s read</div><div class="card n">' +
      "<b>Signum " + sgn(D.signum) + " · net " + (D.net < 0 ? "short" : "long") + "</b><br>" +
      "Crypto net " + money(D.net) + " &nbsp;|&nbsp; " + D.grossShortPct + "% of gross short<br>" +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi
        ? "Cross-asset net " + money(CROSS_ASSET.combinedNetM) + " &nbsp;|&nbsp; " + absMoney(CROSS_ASSET.combinedGrossM) + " gross<br>"
        : "") +
      "Long in " + D.longMkts + " of " + D.marketsShown + " crypto markets<br>" +
      esc(headline()) + "<br>" +
      '<span class="mut">' + (D.shorterThanPct >= 50 ? "More short than " + D.shorterThanPct :
        "More long than " + (100 - D.shorterThanPct)) + "% of the public window.</span></div></div>" +
      "</div></section></div>" +

      '<div class="wrap"><div class="wire n" id="wire"></div></div>' +

      '<footer class="ft"><div class="wrap">' +
      '<a class="brand" href="/"><img src="assets/img/mark.webp" alt="" width="110" height="58" style="height:22px"><span class="bname" style="font-size:15px">Ante<i>signa</i></span></a>' +
      '<div class="ftag">Before the signal.</div>' +
      '<p class="lock"><b>ANTESIGNA</b> — from Lat. <em>ante signa</em>, “before the standards”: the elite legionaries who fought ahead of the line, scouting for what the formation could not yet see.</p>' +
      '<div class="fnav"><a href="/">The Read</a><a href="#board">The Board</a><a href="#hundred">The Hundred</a><a href="/ledger/">The Ledger</a><a href="/method/">The Method</a><a href="#watch">The Watch</a><a href="/terms/">Terms</a><a href="/privacy/">Privacy</a></div>' +
      '<div class="llc">Antesigna is a product of Randolph Ventures LLC. Positioning data only. Not financial advice.</div>' +
      "</div></footer>";

    document.body.classList.toggle("run", !reduced);
    el("app").setAttribute("aria-busy", "false");
    el("wire").innerHTML = etTime(D.generatedAt) + " ET · " + D.wallets + "/" + D.totalWallets +
      " resolved · SIGNUM " + sgn(D.signum, 4) + " · Δ1h " + oneHourChange() +
      (CROSS_ASSET && CROSS_ASSET.hasTradFi ? " · CROSS-ASSET " + money(CROSS_ASSET.combinedNetM) : "") +
      ' <span class="cur"></span>';
    wire();
  }

  /* ── 7 · interaction ───────────────────────────────────────────────── */
  function wire() {
    el("chart").innerHTML = chartSvg();
    var inspected = SER.rows.length - 1;
    function updateCrosshair(index) {
      if (!chartGeom) return;
      var line = el("chart-xhair"), dot = el("chart-xdot");
      if (!line || !dot) return;
      var x = chartGeom.Xtime(SER.timestamps[index]);
      var primaryKey = MODES[chartMode].series[0][0];
      var y = chartGeom.Y(SER[primaryKey][index]);
      line.setAttribute("x1", x.toFixed(1));
      line.setAttribute("x2", x.toFixed(1));
      line.setAttribute("opacity", "0.75");
      dot.setAttribute("cx", x.toFixed(1));
      dot.setAttribute("cy", y.toFixed(1));
      dot.setAttribute("opacity", "1");
    }
    function hideCrosshair() {
      var line = el("chart-xhair"), dot = el("chart-xdot");
      if (line) line.setAttribute("opacity", "0");
      if (dot) dot.setAttribute("opacity", "0");
    }
    function inspectChart(index) {
      var firstVisible = SER.days.findIndex(function (age) { return age <= chartRange; });
      inspected = Math.max(Math.max(0, firstVisible), Math.min(SER.rows.length - 1, index));
      var p = SER.rows[inspected];
      var extraPrice = "";
      if (showPriceOverlay && MARKET_SERIES && MARKET_SERIES.prices && MARKET_SERIES.prices.BTC && MARKET_SERIES.prices.BTC.length) {
        var t = SER.timestamps[inspected], bestPt = MARKET_SERIES.prices.BTC[0];
        MARKET_SERIES.prices.BTC.forEach(function (pt) { if (Math.abs(pt[0] - t) < Math.abs(bestPt[0] - t)) bestPt = pt; });
        if (Math.abs(bestPt[0] - t) <= 12 * 36e5) extraPrice = " · BTC " + fmtPrice(bestPt[1]);
      }
      el("chart-inspect").textContent = chartTime(p.timestamp) + " ET · " +
        MODES[chartMode].series.map(function (sp) { return sp[1] + ": " + SER[sp[0]][inspected].toFixed(chartMode === "signum" ? 4 : 2) + (chartMode === "lev" ? "×" : chartMode === "signum" ? "" : "M"); }).join(" · ") +
        extraPrice + " · cohort " + (p.cohort_rebalanced_at || "date unrecorded");
      updateCrosshair(inspected);
    }
    function inspectPointer(e) {
      var svg = this.querySelector("svg");
      if (!svg || !chartGeom) return;
      var box = svg.getBoundingClientRect(), width = svg.viewBox.baseVal.width;
      var fraction = ((e.clientX - box.left) / box.width * width - chartGeom.PL) / chartGeom.plotW;
      var end = SER.timestamps[SER.timestamps.length - 1], wanted = end - (1 - fraction) * chartRange * 864e5;
      var nearest = 0;
      SER.timestamps.forEach(function (time, index) { if (Math.abs(time - wanted) < Math.abs(SER.timestamps[nearest] - wanted)) nearest = index; });
      inspectChart(nearest);
    }
    el("chart").addEventListener("pointermove", inspectPointer);
    el("chart").addEventListener("pointerdown", inspectPointer);
    el("chart").addEventListener("pointerleave", hideCrosshair);
    el("chart").addEventListener("keydown", function (e) {
      if (e.key === "ArrowLeft" || e.key === "ArrowRight") { e.preventDefault(); inspectChart(inspected + (e.key === "ArrowLeft" ? -1 : 1)); }
    });
    el("cmode").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      chartMode = b.getAttribute("data-c");
      [].forEach.call(this.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
      el("chart").innerHTML = chartSvg(); el("clegend").innerHTML = chartLegend();
    });
    el("crange").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      chartRange = +b.getAttribute("data-r");
      [].forEach.call(this.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
      el("chart").innerHTML = chartSvg(); el("clegend").innerHTML = chartLegend();
    });
    var cprice = el("cprice");
    if (cprice) {
      cprice.addEventListener("click", function () {
        showPriceOverlay = !showPriceOverlay;
        cprice.classList.toggle("on", showPriceOverlay);
        cprice.setAttribute("aria-pressed", showPriceOverlay ? "true" : "false");
        if (showPriceOverlay && !MARKET_SERIES) {
          loadMarketSeries().then(function () {
            el("chart").innerHTML = chartSvg();
            el("clegend").innerHTML = chartLegend();
          });
        } else {
          el("chart").innerHTML = chartSvg();
          el("clegend").innerHTML = chartLegend();
        }
      });
    }

    function refreshBoard() {
      el("bhead").innerHTML = boardHeadHtml();
      el("tbody").innerHTML = boardRows();
      var totalMarkets = CROSS_ASSET ? CROSS_ASSET.totalMarketCount : D.marketsShown;
      var shown = filteredBoardAssets().length;
      if (el("bcount")) el("bcount").textContent = shown + " of " + totalMarkets + " tracked markets shown";
    }
    function setBoardClass(cls) {
      boardClass = cls;
      var tabs = el("bclass");
      if (tabs) {
        [].forEach.call(tabs.querySelectorAll("button[data-cls]"), function (btn) {
          btn.classList.toggle("on", btn.getAttribute("data-cls") === boardClass);
        });
      }
      refreshBoard();
    }
    var bclass = el("bclass");
    if (bclass) {
      bclass.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-cls]"); if (!b) return;
        setBoardClass(b.getAttribute("data-cls"));
      });
    }
    var bsearch = el("board-search");
    if (bsearch) {
      bsearch.addEventListener("input", function () {
        boardQuery = this.value;
        refreshBoard();
      });
    }
    var xaPanel = el("cross-asset-panel");
    if (xaPanel) {
      xaPanel.addEventListener("click", function (e) {
        var b = e.target.closest("button[data-jump-cls]"); if (!b) return;
        setBoardClass(b.getAttribute("data-jump-cls"));
        var target = el("board");
        if (target && typeof target.scrollIntoView === "function") {
          target.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "start" });
        }
      });
    }
    el("bhead").addEventListener("click", function (e) {
      var b = e.target.closest("button[data-s]"); if (!b) return;
      var k = +b.getAttribute("data-s");
      sortDir = (k === sortKey) ? -sortDir : -1;
      sortKey = k;
      refreshBoard();
    });
    function selectMarketRow(sym) {
      selectedMarket = (selectedMarket === sym) ? null : sym;
      el("tbody").innerHTML = boardRows();
      renderMarketInspector();
      if (selectedMarket && !MARKET_SERIES) {
        loadMarketSeries().then(function () { renderMarketInspector(); });
      }
      if (selectedMarket) {
        var insp = el("market-inspector");
        if (insp && typeof insp.scrollIntoView === "function") {
          insp.scrollIntoView({ behavior: reduced ? "auto" : "smooth", block: "nearest" });
        }
      }
    }
    el("tbody").addEventListener("click", function (e) {
      var tr = e.target.closest("tr[data-mkt]"); if (!tr) return;
      selectMarketRow(tr.getAttribute("data-mkt"));
    });
    el("tbody").addEventListener("keydown", function (e) {
      if (e.key !== "Enter" && e.key !== " ") return;
      var tr = e.target.closest("tr[data-mkt]"); if (!tr) return;
      e.preventDefault();
      selectMarketRow(tr.getAttribute("data-mkt"));
    });
    if (selectedMarket) renderMarketInspector();

    el("htabs").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      var v = b.getAttribute("data-h");
      [].forEach.call(this.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
      el("hsize").hidden = v !== "size"; el("htrader").hidden = v !== "trader";
      el("hsub").textContent = v === "size"
        ? "Where the equity sits, and which way each tier leans"
        : D.totalWallets + " traders ordered by public band — long above the line, short below";
    });
    el("btabs").addEventListener("click", function (e) {
      var b = e.target.closest("button"); if (!b) return;
      barMode = b.getAttribute("data-b");
      [].forEach.call(this.querySelectorAll("button"), function (x) { x.classList.toggle("on", x === b); });
      el("bars").innerHTML = barsSvg();
      el("bfl").textContent = D.totalWallets + " anonymous bars ordered by public " +
        (barMode === "log" ? "log equity" : barMode) +
        " band · heights represent ranges, not exact accounts";
    });
    if (CFG.newsletterFormId) {
      var host = el("newsletterEmbed"), script = document.createElement("script");
      script.async = true;
      script.src = "https://subscribe-forms.beehiiv.com/v3/loader.js";
      script.setAttribute("data-beehiiv-form", CFG.newsletterFormId);
      host.appendChild(script);
    }
  }

  /* tooltip: one node at body root so scroll containers cannot clip it */
  (function () {
    var tip = document.createElement("div"), pinned = null;
    tip.id = "tip"; tip.setAttribute("role", "tooltip"); document.body.appendChild(tip);
    function show(t) {
      tip.textContent = t.getAttribute("data-tip"); tip.classList.add("on");
      var r = t.getBoundingClientRect();
      var left = r.left + window.scrollX, top = r.top + window.scrollY - tip.offsetHeight - 9;
      if (top < window.scrollY + 4) top = r.bottom + window.scrollY + 9;
      left = Math.max(8, Math.min(left, document.documentElement.clientWidth - tip.offsetWidth - 8));
      tip.style.left = left + "px"; tip.style.top = top + "px";
    }
    document.addEventListener("mouseover", function (e) { var t = e.target.closest("[data-tip]"); if (t) show(t); });
    document.addEventListener("mouseout", function (e) {
      var from = e.target.closest("[data-tip]"); if (!from) return;
      var to = e.relatedTarget && e.relatedTarget.closest ? e.relatedTarget.closest("[data-tip]") : null;
      if (to !== from && pinned !== from) tip.classList.remove("on");
    });
    document.addEventListener("focusin", function (e) { var t = e.target.closest("[data-tip]"); if (t) show(t); });
    document.addEventListener("focusout", function (e) {
      if (pinned !== e.target.closest("[data-tip]")) tip.classList.remove("on");
    });
    document.addEventListener("click", function (e) {
      var t = e.target.closest("[data-tip]");
      if (!t) { pinned = null; tip.classList.remove("on"); return; }
      if (pinned === t) {
        pinned = null;
        tip.classList.remove("on");
      } else {
        pinned = t;
        show(t);
      }
    });
    document.addEventListener("keydown", function (e) {
      if (e.key === "Escape") {
        pinned = null; tip.classList.remove("on");
        return;
      }
      var t = e.target.closest("[data-tip]");
      if (t && (e.key === "Enter" || e.key === " ")) {
        e.preventDefault();
        if (pinned === t) {
          pinned = null; tip.classList.remove("on");
        } else {
          pinned = t; show(t);
        }
      }
    });
  }());

  /* ── 8 · liveness ──────────────────────────────────────────────────── */
  function start() {
    timers.forEach(clearInterval); timers = [];
    var cd = el("cd");
    function tick() {
      var now = new Date();
      var delayMs = READ && typeof READ.msUntilNextHourlyRefresh === "function"
        ? READ.msUntilNextHourlyRefresh(now)
        : Math.max(1000, (60 - now.getMinutes()) * 60000 - now.getSeconds() * 1000);
      var nx = new Date(now.getTime() + delayMs);
      var s = Math.max(0, Math.floor(delayMs / 1000));
      cd.textContent = reduced ? "NEXT " + etTime(nx) + " ET"
        : "NEXT T−" + two(Math.floor(s / 60)) + ":" + two(s % 60);
    }
    if (D.ageMinutes > STALE_MINUTES) {
      cd.textContent = "NEXT —";
    } else {
      tick();
      if (!reduced) timers.push(setInterval(tick, 1000));
    }
    loadMarketSeries().then(function () {
      if (showPriceOverlay && el("chart")) {
        el("chart").innerHTML = chartSvg();
        el("clegend").innerHTML = chartLegend();
      }
      if (selectedMarket) renderMarketInspector();
    });
    if (reduced) return;

    var ul = el("lu");
    if (ul && ul.children.length > 1) {
      var i = 0, n = ul.children.length - 1;
      timers.push(setInterval(function () {
        i++; ul.style.transition = "transform .5s cubic-bezier(.4,0,.2,1)";
        ul.style.transform = "translateY(-" + (i * 34) + "px)";
        if (i >= n) setTimeout(function () { ul.style.transition = "none"; ul.style.transform = "translateY(0)"; i = 0; }, 520);
      }, 4600));
    }
  }

  document.addEventListener("DOMContentLoaded", function () {
    setInterval(boot, REFRESH_INTERVAL_MS);
    boot();
  });
  document.addEventListener("visibilitychange", function () {
    if (document.visibilityState === "visible") boot();
  });
  window.addEventListener("online", boot);
  window.addEventListener("resize", function () {
    if (resizeTimer) clearTimeout(resizeTimer);
    resizeTimer = setTimeout(function () {
      resizeTimer = null;
      if (el("chart") && SER && SER.rows) el("chart").innerHTML = chartSvg();
    }, 100);
  });
}());
