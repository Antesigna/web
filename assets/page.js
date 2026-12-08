(function () {
  "use strict";

  function esc(value) {
    return String(value).replace(/[&<>"]/g, function (char) {
      return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[char];
    });
  }

  function money(value) {
    var n = Number(value), sign = n < 0 ? "−" : n > 0 ? "+" : "";
    return sign + "$" + (Math.abs(n) / 1e6).toFixed(1) + "M";
  }

  function dateTime(value) {
    return new Date(value).toLocaleString("en-US", {
      timeZone: "America/New_York",
      month: "short",
      day: "numeric",
      year: "numeric",
      hour: "numeric",
      minute: "2-digit",
      timeZoneName: "short"
    });
  }

  function hourlyVersion() {
    return Math.floor(Date.now() / 3600000);
  }

  function loadMethod() {
    var status = document.getElementById("cohortStatus");
    if (!status) return;
    fetch("/data/cohort_change_latest.json?v=" + hourlyVersion())
      .then(function (response) {
        if (!response.ok) throw new Error("status unavailable");
        return response.json();
      })
      .then(function (record) {
        var labels = {
          deployed_auto: "automatic deployment",
          deployed: "deployed",
          provisional: "provisional",
          restored: "restored"
        };
        document.getElementById("cohortDate").textContent = record.effective_date;
        document.getElementById("cohortSize").textContent = record.cohort_size;
        status.innerHTML = '<i></i> Latest refresh ' + esc(labels[record.status] || record.status);
      })
      .catch(function () {
        status.textContent = "Public tracker status temporarily unavailable";
      });
  }

  function snapshotRow(row) {
    return "<tr><td>" + esc(dateTime(row.observed_at)) +
      '<br><span class="badge ' + (row.backfilled ? "" : "live") + '">' +
      (row.backfilled ? "Archive" : "Live ledger") + "</span>" +
      (row.restated ? '<span class="badge" title="Restated after a methodology defect">Restated</span>' : "") +
      "</td>" +
      '<td class="' + (row.signum < 0 ? "dn" : row.signum > 0 ? "up" : "mut") + '">' +
      (row.signum > 0 ? "+" : "") + Number(row.signum).toFixed(4) + "</td>" +
      "<td>" + esc(row.regime) + "</td><td>" + money(row.net_usd) + "</td>" +
      "<td>" + Math.round(Number(row.short_share) * 100) + "%</td>" +
      "<td>" + money(row.btc_net_usd) + "</td><td>" + money(row.eth_net_usd) + "</td>" +
      "<td>" + money(row.sol_net_usd) + "</td><td>" + money(row.hype_net_usd) + "</td></tr>";
  }

  function loadLedger() {
    var table = document.getElementById("snapshotRows");
    if (!table) return;
    fetch("/data/proof_ledger.json?v=" + hourlyVersion())
      .then(function (response) {
        if (!response.ok) throw new Error("ledger unavailable");
        return response.json();
      })
      .then(function (ledger) {
        var snapshots = ledger.snapshots || [];
        document.getElementById("ledgerGenerated").textContent = dateTime(ledger.generated_at);
        document.getElementById("snapshotCount").textContent = snapshots.length;
        table.innerHTML = snapshots.slice(0, 100).map(snapshotRow).join("");
      })
      .catch(function (error) {
        table.innerHTML = '<tr><td colspan="9">Could not load the public Ledger: ' + esc(error.message) + "</td></tr>";
      });
  }

  function loadWelcome() {
    var button = document.getElementById("activateWatch");
    if (!button) return;
    var cfg = window.ANTESIGNA_CONFIG || {};
    var status = document.getElementById("activationStatus");
    var publicLink = document.getElementById("publicTelegram");
    if (cfg.telegramPublic && publicLink) publicLink.href = cfg.telegramPublic;
    var billingLink = document.getElementById("billingPortalLink");
    if (cfg.billingPortal && billingLink) {
      billingLink.href = cfg.billingPortal;
      billingLink.hidden = false;
    }
    var sessionId = new URLSearchParams(window.location.search).get("session_id") || "";
    var match = sessionId.match(/^cs_(live|test)_([A-Za-z0-9]+)$/);
    if (!match || !cfg.telegramBot) {
      status.textContent = "The secure activation reference is missing. Use the support fallback below.";
      return;
    }
    var payload = (match[1] === "live" ? "l" : "t") + "_" + match[2];
    if (payload.length > 64) {
      status.textContent = "This checkout reference needs manual activation. Use the support fallback below.";
      return;
    }
    button.href = cfg.telegramBot + "?start=" + encodeURIComponent(payload);
    button.hidden = false;
    status.textContent = "Your checkout is verified by this one-time link. If you entered a Telegram @username at checkout, open it from that same account.";
  }

  document.addEventListener("DOMContentLoaded", function () {
    loadMethod();
    loadLedger();
    loadWelcome();
  });
}());
