/* Support form: "Send ticket" posts to the BlockSeen support Worker (Turnstile-protected email);
   "Open GitHub issue" opens a prefilled public issue. Without a site key it falls back to mailto. */
(function () {
  var form = document.getElementById("ticket-form");
  if (!form) return;
  var API = "https://support-api.huythedev.com/ticket";
  var SITEKEY = "0x4AAAAAAGr0rLYOLzGuXTyV"; // Cloudflare Turnstile site key; empty = fall back to mailto
  var REPO = "https://github.com/huythedev/blockseen/issues/new";
  var EMAIL = "contact@huythedev.com";
  var VERSION = "0.2.0";
  var MAX_URL = 7000; // GitHub rejects very long new-issue URLs

  var errEl = document.getElementById("ticket-error");
  var okEl = document.getElementById("ticket-ok");
  var envEl = document.getElementById("env");
  if (envEl) envEl.textContent = "Will include: BlockSeen v" + VERSION + " · " + navigator.userAgent;

  var widgetId = null;
  if (SITEKEY) {
    window.__bsTurnstile = function () {
      widgetId = window.turnstile.render("#turnstile", { sitekey: SITEKEY, theme: "auto" });
    };
    var s = document.createElement("script");
    s.src = "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit&onload=__bsTurnstile";
    s.async = true;
    document.head.appendChild(s);
  }

  function val(name) { return String(form.elements[name].value || "").trim(); }
  function vi() { return document.documentElement.lang === "vi"; }
  function t(en, v) { return vi() ? v : en; }
  function show(el, msg) { el.textContent = msg; el.hidden = !msg; }

  function body() {
    var diag = val("diag");
    return [
      "**Type:** " + val("kind"),
      "**Platform:** " + val("platform"),
      "**BlockSeen:** v" + VERSION,
      "**Browser:** " + navigator.userAgent,
      "",
      "### Details",
      val("details"),
      diag ? "\n### Diagnostics\n```\n" + diag + "\n```" : ""
    ].join("\n");
  }
  function title() { return "[" + val("kind") + "][" + val("platform") + "] " + val("title"); }
  function mailto() {
    return "mailto:" + EMAIL + "?subject=" + encodeURIComponent("BlockSeen: " + title()) + "&body=" + encodeURIComponent(body());
  }

  function openIssue() {
    var text = body();
    var url = REPO + "?title=" + encodeURIComponent(title()) + "&body=" + encodeURIComponent(text);
    while (url.length > MAX_URL && text.length > 200) {
      text = text.slice(0, Math.floor(text.length * 0.8)) + "\n\n…(truncated, please paste the rest)";
      url = REPO + "?title=" + encodeURIComponent(title()) + "&body=" + encodeURIComponent(text);
    }
    window.open(url, "_blank", "noopener");
  }

  function sendTicket(button) {
    var token = widgetId !== null && window.turnstile ? window.turnstile.getResponse(widgetId) : "";
    if (!token) {
      show(errEl, t("Please complete the human check above.", "Vui lòng hoàn tất bước xác minh phía trên."));
      return;
    }
    button.disabled = true;
    fetch(API, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        kind: val("kind"), platform: val("platform"), title: val("title"), details: val("details"),
        diag: val("diag"), email: val("email"), version: VERSION, ua: navigator.userAgent, turnstileToken: token
      })
    }).then(function (r) { return r.json().catch(function () { return {}; }); }).then(function (res) {
      if (!res.ok) throw new Error(res.error || "failed");
      form.reset();
      show(okEl, t("Thanks! Your ticket was sent.", "Cảm ơn bạn! Yêu cầu đã được gửi."));
    }).catch(function () {
      errEl.innerHTML = "";
      errEl.append(t("Could not send right now. ", "Chưa gửi được lúc này. "));
      var a = document.createElement("a");
      a.href = mailto();
      a.textContent = t("Send it by email instead.", "Gửi qua email thay thế.");
      errEl.append(a);
      errEl.hidden = false;
    }).then(function () {
      button.disabled = false;
      if (window.turnstile && widgetId !== null) window.turnstile.reset(widgetId);
    });
  }

  form.addEventListener("submit", function (e) {
    e.preventDefault();
    show(okEl, "");
    var button = e.submitter || form.querySelector("[data-target=api]");
    var target = button.getAttribute("data-target") || "api";
    var missing = ["title", "details"].filter(function (n) {
      var bad = val(n).length < 3;
      form.elements[n].setAttribute("aria-invalid", bad ? "true" : "false");
      return bad;
    });
    if (missing.length) {
      show(errEl, t("Please fill in the title and the details (at least 3 characters).", "Vui lòng nhập tiêu đề và mô tả (ít nhất 3 ký tự)."));
      form.elements[missing[0]].focus();
      return;
    }
    show(errEl, "");
    if (target === "github") return openIssue();
    if (!SITEKEY) { location.href = mailto(); return; }
    sendTicket(button);
  });
})();
