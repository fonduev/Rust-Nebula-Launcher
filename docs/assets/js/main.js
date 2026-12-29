/* Nebula Launcher — nebuladevstudios.com
 * Zero external dependencies. Vanilla ES6.
 * Includes:
 *   1. Google Consent Mode v2 skeleton (all non-essential denied by default)
 *   2. Accessible cookie consent banner + preferences modal (localStorage)
 *   3. Mobile navigation drawer
 *   4. Interactive feature showcase tabs with keyboard arrow support
 *   5. Accessible FAQ accordion
 *   6. Live GitHub Releases lookup on download.html with clean fallback
 */

(function () {
  "use strict";

  var CONSENT_KEY = "nebula_cookie_consent_v1";
  var GITHUB_LATEST_API =
    "https://api.github.com/repos/fonduev/Rust-Nebula-Launcher/releases/latest";
  var GITHUB_RELEASES_URL =
    "https://github.com/fonduev/Rust-Nebula-Launcher/releases";

  /* ---------------------------------------------------------------
   * 1. Google Consent Mode v2 skeleton (no 3rd-party scripts loaded)
   * ------------------------------------------------------------- */
  window.dataLayer = window.dataLayer || [];
  function gtag() {
    window.dataLayer.push(arguments);
  }
  window.gtag = window.gtag || gtag;

  gtag("consent", "default", {
    ad_storage: "denied",
    analytics_storage: "denied",
    ad_user_data: "denied",
    ad_personalization: "denied",
    wait_for_update: 500,
  });

  function readConsent() {
    try {
      var raw = localStorage.getItem(CONSENT_KEY);
      if (!raw) return null;
      var parsed = JSON.parse(raw);
      if (typeof parsed !== "object" || parsed === null) return null;
      return {
        essential: true,
        analytics: Boolean(parsed.analytics),
        ads: Boolean(parsed.ads),
        updatedAt: parsed.updatedAt || null,
      };
    } catch (_err) {
      return null;
    }
  }

  function applyConsentMode(consent) {
    gtag("consent", "update", {
      analytics_storage: consent.analytics ? "granted" : "denied",
      ad_storage: consent.ads ? "granted" : "denied",
      ad_user_data: consent.ads ? "granted" : "denied",
      ad_personalization: consent.ads ? "granted" : "denied",
    });
  }

  function saveConsent(analytics, ads) {
    var payload = {
      essential: true,
      analytics: Boolean(analytics),
      ads: Boolean(ads),
      updatedAt: new Date().toISOString(),
    };
    try {
      localStorage.setItem(CONSENT_KEY, JSON.stringify(payload));
    } catch (_err) {
      /* localStorage puede estar deshabilitado en modo privado estricto */
    }
    applyConsentMode(payload);
    return payload;
  }

  var existingConsent = readConsent();
  if (existingConsent) {
    applyConsentMode(existingConsent);
  }

  /* ---------------------------------------------------------------
   * 2. Cookie banner & preferences modal
   * ------------------------------------------------------------- */
  function initCookieUi() {
    var banner = document.getElementById("cookie-banner");
    var modal = document.getElementById("cookie-modal");
    var analyticsToggle = document.getElementById("cookie-analytics");
    var adsToggle = document.getElementById("cookie-ads");

    if (!banner || !modal) return;

    function syncToggles() {
      var current = readConsent();
      if (analyticsToggle) analyticsToggle.checked = Boolean(current && current.analytics);
      if (adsToggle) adsToggle.checked = Boolean(current && current.ads);
    }

    function showBanner() {
      banner.hidden = false;
    }

    function hideBanner() {
      banner.hidden = true;
    }

    function openModal() {
      syncToggles();
      modal.hidden = false;
      var firstFocusable = modal.querySelector("input:not(:disabled), button");
      if (firstFocusable) firstFocusable.focus();
    }

    function closeModal() {
      modal.hidden = true;
    }

    if (!existingConsent) {
      showBanner();
    }

    banner.addEventListener("click", function (ev) {
      var target = ev.target.closest("[data-cookie-action]");
      if (!target) return;
      var action = target.getAttribute("data-cookie-action");
      if (action === "accept") {
        saveConsent(true, true);
        hideBanner();
        closeModal();
      } else if (action === "reject") {
        saveConsent(false, false);
        hideBanner();
        closeModal();
      } else if (action === "prefs") {
        openModal();
      }
    });

    modal.addEventListener("click", function (ev) {
      if (ev.target === modal) {
        closeModal();
        return;
      }
      var target = ev.target.closest("[data-cookie-action]");
      if (!target) return;
      var action = target.getAttribute("data-cookie-action");
      if (action === "save") {
        saveConsent(
          analyticsToggle ? analyticsToggle.checked : false,
          adsToggle ? adsToggle.checked : false
        );
        hideBanner();
        closeModal();
      } else if (action === "reject") {
        saveConsent(false, false);
        hideBanner();
        closeModal();
      } else if (action === "close") {
        closeModal();
      }
    });

    document.querySelectorAll("[data-open-cookie-prefs]").forEach(function (btn) {
      btn.addEventListener("click", function (ev) {
        ev.preventDefault();
        openModal();
      });
    });

    document.addEventListener("keydown", function (ev) {
      if (ev.key === "Escape" && !modal.hidden) {
        closeModal();
      }
    });
  }

  /* ---------------------------------------------------------------
   * 3. Mobile navigation drawer
   * ------------------------------------------------------------- */
  function initMobileNav() {
    var toggle = document.getElementById("menu-toggle");
    var drawer = document.getElementById("mobile-nav");
    if (!toggle || !drawer) return;

    toggle.addEventListener("click", function () {
      var open = toggle.getAttribute("aria-expanded") === "true";
      toggle.setAttribute("aria-expanded", String(!open));
      drawer.classList.toggle("is-open", !open);
    });

    drawer.querySelectorAll("a").forEach(function (link) {
      link.addEventListener("click", function () {
        toggle.setAttribute("aria-expanded", "false");
        drawer.classList.remove("is-open");
      });
    });
  }

  /* ---------------------------------------------------------------
   * 4. Interactive Showcase Tabs (index.html)
   * ------------------------------------------------------------- */
  function initShowcaseTabs() {
    var root = document.querySelector("[data-tabs]");
    if (!root) return;
    var tabs = Array.prototype.slice.call(root.querySelectorAll('[role="tab"]'));
    var panels = Array.prototype.slice.call(root.querySelectorAll('[role="tabpanel"]'));

    function activate(tab) {
      var targetId = tab.getAttribute("aria-controls");
      tabs.forEach(function (t) {
        var selected = t === tab;
        t.setAttribute("aria-selected", String(selected));
        t.tabIndex = selected ? 0 : -1;
      });
      panels.forEach(function (p) {
        p.hidden = p.id !== targetId;
      });
    }

    tabs.forEach(function (tab, index) {
      tab.addEventListener("click", function () {
        activate(tab);
      });
      tab.addEventListener("keydown", function (ev) {
        if (ev.key === "ArrowRight" || ev.key === "ArrowLeft") {
          ev.preventDefault();
          var dir = ev.key === "ArrowRight" ? 1 : -1;
          var next = tabs[(index + dir + tabs.length) % tabs.length];
          activate(next);
          next.focus();
        }
      });
    });
  }

  /* ---------------------------------------------------------------
   * 5. FAQ Accordion (faq.html)
   * ------------------------------------------------------------- */
  function initFaq() {
    document.querySelectorAll(".faq-trigger").forEach(function (btn) {
      btn.addEventListener("click", function () {
        var expanded = btn.getAttribute("aria-expanded") === "true";
        var panelId = btn.getAttribute("aria-controls");
        var panel = panelId ? document.getElementById(panelId) : null;
        btn.setAttribute("aria-expanded", String(!expanded));
        if (panel) panel.hidden = expanded;
      });
    });
  }

  /* ---------------------------------------------------------------
   * 6. Live GitHub Releases lookup (download.html)
   * ------------------------------------------------------------- */
  function formatMiB(bytes) {
    if (!bytes || typeof bytes !== "number") return "—";
    return (bytes / (1024 * 1024)).toFixed(2) + " MiB";
  }

  function formatDateEs(iso) {
    if (!iso) return "—";
    try {
      return new Intl.DateTimeFormat("es-ES", {
        day: "numeric",
        month: "short",
        year: "numeric",
      }).format(new Date(iso));
    } catch (_err) {
      return iso.slice(0, 10);
    }
  }

  function initDownloadInfo() {
    var box = document.getElementById("release-box");
    if (!box) return;

    var elStatus = document.getElementById("dl-status");
    var elVersion = document.getElementById("dl-version");
    var elDate = document.getElementById("dl-date");
    var elSize = document.getElementById("dl-size");
    var elBtn = document.getElementById("dl-primary-btn");
    var elFile = document.getElementById("dl-filename");

    function showFallback() {
      if (elStatus) {
        elStatus.textContent = "Próximo lanzamiento oficial v0.1.0";
        elStatus.className = "pill pill-amber";
      }
      if (elVersion) elVersion.textContent = "v0.1.0 (próximamente)";
      if (elDate) elDate.textContent = "Pendiente";
      if (elSize) elSize.textContent = "~6 MiB";
      if (elBtn) {
        elBtn.href = GITHUB_RELEASES_URL;
        elBtn.textContent = "Ver releases en GitHub";
      }
      if (elFile) {
        elFile.textContent = "Cuando se publique una versión, el instalador NSIS (.exe) aparecerá aquí.";
      }
    }

    fetch(GITHUB_LATEST_API, {
      headers: { Accept: "application/vnd.github+json" },
    })
      .then(function (resp) {
        if (!resp.ok) throw new Error("HTTP " + resp.status);
        return resp.json();
      })
      .then(function (data) {
        var assets = Array.isArray(data.assets) ? data.assets : [];
        var nsis = assets.find(function (a) {
          return typeof a.name === "string" && a.name.toLowerCase().endsWith(".exe");
        });
        if (!data.tag_name) {
          showFallback();
          return;
        }
        if (elStatus) {
          elStatus.textContent = "Release pública disponible";
          elStatus.className = "pill pill-emerald";
        }
        if (elVersion) elVersion.textContent = data.tag_name;
        if (elDate) elDate.textContent = formatDateEs(data.published_at);
        if (nsis) {
          if (elSize) elSize.textContent = formatMiB(nsis.size);
          if (elBtn) {
            elBtn.href = nsis.browser_download_url;
            elBtn.textContent = "Descargar " + data.tag_name + " para Windows";
          }
          if (elFile) elFile.textContent = "Archivo oficial: " + nsis.name;
        } else {
          if (elSize) elSize.textContent = "Ver GitHub";
          if (elBtn) {
            elBtn.href = data.html_url || GITHUB_RELEASES_URL;
            elBtn.textContent = "Abrir release " + data.tag_name;
          }
          if (elFile) elFile.textContent = "Sin instalador .exe adjunto en esta etiqueta todavía.";
        }
      })
      .catch(function () {
        showFallback();
      });
  }

  /* Init */
  initCookieUi();
  initMobileNav();
  initShowcaseTabs();
  initFaq();
  initDownloadInfo();
})();
