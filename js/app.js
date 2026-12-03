(() => {
  "use strict";

  const PAGE_SIZE = 20;

  const MOOD_META = {
    smile: {
      label: "Happy",
      svg: `<svg class="px-icon" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="1" width="8" height="1" fill="#000"/><rect x="2" y="2" width="2" height="1" fill="#000"/><rect x="12" y="2" width="2" height="1" fill="#000"/><rect x="1" y="3" width="1" height="10" fill="#000"/><rect x="14" y="3" width="1" height="10" fill="#000"/><rect x="2" y="13" width="2" height="1" fill="#000"/><rect x="12" y="13" width="2" height="1" fill="#000"/><rect x="4" y="14" width="8" height="1" fill="#000"/><rect x="4" y="2" width="8" height="12" fill="#ffd700"/><rect x="2" y="3" width="12" height="10" fill="#ffd700"/><rect x="5" y="5" width="2" height="2" fill="#000"/><rect x="9" y="5" width="2" height="2" fill="#000"/><rect x="4" y="9" width="1" height="1" fill="#000"/><rect x="5" y="10" width="6" height="1" fill="#000"/><rect x="11" y="9" width="1" height="1" fill="#000"/></svg>`,
    },
    cool: {
      label: "Cool",
      svg: `<svg class="px-icon" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="1" width="8" height="1" fill="#000"/><rect x="2" y="2" width="2" height="1" fill="#000"/><rect x="12" y="2" width="2" height="1" fill="#000"/><rect x="1" y="3" width="1" height="10" fill="#000"/><rect x="14" y="3" width="1" height="10" fill="#000"/><rect x="2" y="13" width="2" height="1" fill="#000"/><rect x="12" y="13" width="2" height="1" fill="#000"/><rect x="4" y="14" width="8" height="1" fill="#000"/><rect x="4" y="2" width="8" height="12" fill="#ffd700"/><rect x="2" y="3" width="12" height="10" fill="#ffd700"/><rect x="2" y="5" width="12" height="1" fill="#000"/><rect x="3" y="6" width="4" height="2" fill="#000"/><rect x="9" y="6" width="4" height="2" fill="#000"/><rect x="4" y="6" width="1" height="1" fill="#fff"/><rect x="10" y="6" width="1" height="1" fill="#fff"/><rect x="5" y="10" width="6" height="1" fill="#000"/><rect x="11" y="9" width="1" height="1" fill="#000"/></svg>`,
    },
    computer: {
      label: "Tech",
      svg: `<svg class="px-icon" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="1" y="2" width="14" height="9" fill="#c0c0c0"/><rect x="1" y="2" width="14" height="1" fill="#fff"/><rect x="1" y="10" width="14" height="1" fill="#606060"/><rect x="3" y="4" width="10" height="5" fill="#003322"/><rect x="4" y="5" width="5" height="1" fill="#39ff14"/><rect x="4" y="7" width="3" height="1" fill="#39ff14"/><rect x="6" y="11" width="4" height="2" fill="#909090"/><rect x="3" y="13" width="10" height="2" fill="#c0c0c0"/></svg>`,
    },
    cactus: {
      label: "Austin",
      svg: `<svg class="px-icon" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="7" y="2" width="2" height="12" fill="#22aa44"/><rect x="6" y="3" width="4" height="11" fill="#22aa44"/><rect x="2" y="5" width="2" height="4" fill="#22aa44"/><rect x="3" y="8" width="3" height="2" fill="#22aa44"/><rect x="12" y="4" width="2" height="4" fill="#22aa44"/><rect x="10" y="7" width="3" height="2" fill="#22aa44"/><rect x="7" y="4" width="1" height="1" fill="#99ff99"/><rect x="8" y="8" width="1" height="1" fill="#99ff99"/><rect x="2" y="14" width="12" height="1" fill="#d9a066"/></svg>`,
    },
    alien: {
      label: "Cyberspace",
      svg: `<svg class="px-icon" viewBox="0 0 16 16" shape-rendering="crispEdges" aria-hidden="true"><rect x="4" y="1" width="8" height="2" fill="#39ff14"/><rect x="2" y="3" width="12" height="6" fill="#39ff14"/><rect x="3" y="9" width="10" height="3" fill="#39ff14"/><rect x="5" y="12" width="6" height="2" fill="#39ff14"/><rect x="6" y="14" width="4" height="1" fill="#39ff14"/><rect x="4" y="5" width="3" height="3" fill="#000"/><rect x="9" y="5" width="3" height="3" fill="#000"/><rect x="5" y="6" width="1" height="1" fill="#fff"/><rect x="10" y="6" width="1" height="1" fill="#fff"/><rect x="6" y="11" width="4" height="1" fill="#000"/></svg>`,
    },
  };

  const WEBRING_SITES = [
    { name: "GifCities (GeoCities GIF Archive)", url: "https://gifcities.org/" },
    { name: "Wiby (Classic Web Search Engine)", url: "https://wiby.me/" },
    { name: "Neocities (Indie Web Homes)", url: "https://neocities.org/" },
    { name: "Internet Archive Wayback Machine", url: "https://web.archive.org/" },
  ];

  function getApiBaseUrl() {
    const host = window.location.hostname;
    const isLocalOrTailscale =
      host === "localhost" ||
      host === "127.0.0.1" ||
      /^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\.\d+\.\d+$/.test(host) ||
      /^192\.168\.\d+\.\d+$/.test(host) ||
      /^10\.\d+\.\d+\.\d+$/.test(host);

    const params = new URLSearchParams(window.location.search);
    if (isLocalOrTailscale && params.get("api") === "local") {
      return `http://${host}:8787`;
    }

    const configured =
      window.SITE_CONFIG && typeof window.SITE_CONFIG.API_BASE_URL === "string"
        ? window.SITE_CONFIG.API_BASE_URL.trim()
        : "";

    if (configured) {
      return configured.replace(/\/+$/, "");
    }

    if (isLocalOrTailscale) {
      return `http://${host}:8787`;
    }

    return "";
  }

  function renderOdometer(count) {
    const el = document.getElementById("hit-counter-digits");
    const statusEl = document.getElementById("hit-counter-status");
    if (!el) return;

    const str =
      typeof count === "number" && Number.isFinite(count) && count >= 0
        ? String(Math.floor(count)).padStart(6, "0")
        : "------";

    el.innerHTML = "";
    for (const ch of str) {
      const span = document.createElement("span");
      span.className = "odometer-digit";
      span.textContent = ch;
      el.appendChild(span);
    }

    el.setAttribute(
      "aria-label",
      typeof count === "number" ? `Visitor number ${count}` : "Visitor counter unavailable"
    );

    if (statusEl && typeof count === "number") {
      statusEl.textContent = `You are visitor #${count.toLocaleString()}`;
    }
  }

  async function loadHitCounter(apiBase) {
    const statusEl = document.getElementById("hit-counter-status");

    if (!apiBase) {
      renderOdometer(null);
      if (statusEl) {
        statusEl.textContent = "Configure Worker URL in js/config.js";
      }
      return;
    }

    try {
      const res = await fetch(`${apiBase}/api/hits`, {
        method: "POST",
        headers: { Accept: "application/json" },
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (typeof data.count === "number") {
        renderOdometer(data.count);
      } else {
        throw new Error("Invalid counter response");
      }
    } catch (_err) {
      renderOdometer(null);
      if (statusEl) {
        statusEl.textContent = "Counter offline (try again later)";
      }
    }
  }

  function formatDate(isoString) {
    if (!isoString) return "";
    const date = new Date(isoString);
    if (Number.isNaN(date.getTime())) return isoString;
    return date.toLocaleString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
      hour: "numeric",
      minute: "2-digit",
    });
  }

  function safeExternalUrl(raw) {
    if (!raw || typeof raw !== "string") return "";
    try {
      const parsed = new URL(raw);
      if (parsed.protocol === "http:" || parsed.protocol === "https:") {
        return parsed.href;
      }
    } catch (_err) {
      return "";
    }
    return "";
  }

  function createEntryElement(entry) {
    const article = document.createElement("article");
    article.className = "guestbook-entry";

    const header = document.createElement("div");
    header.className = "entry-header";

    const authorWrap = document.createElement("div");
    authorWrap.className = "entry-author-wrap";

    const mood = MOOD_META[entry.mood] || MOOD_META.smile;
    const iconSpan = document.createElement("span");
    iconSpan.title = mood.label;
    iconSpan.innerHTML = mood.svg;
    authorWrap.appendChild(iconSpan);

    const authorSpan = document.createElement("span");
    authorSpan.className = "entry-author";
    authorSpan.textContent = entry.name || "Anonymous Surfer";
    authorWrap.appendChild(authorSpan);

    const safeUrl = safeExternalUrl(entry.website);
    if (safeUrl) {
      const link = document.createElement("a");
      link.href = safeUrl;
      link.target = "_blank";
      link.rel = "noopener noreferrer nofollow";
      link.textContent = "[Homepage]";
      authorWrap.appendChild(link);
    }

    if (entry.location) {
      const locSpan = document.createElement("span");
      locSpan.className = "entry-location";
      locSpan.textContent = `from ${entry.location}`;
      authorWrap.appendChild(locSpan);
    }

    const dateSpan = document.createElement("time");
    dateSpan.className = "entry-date";
    dateSpan.dateTime = entry.created_at || "";
    dateSpan.textContent = formatDate(entry.created_at);

    header.appendChild(authorWrap);
    header.appendChild(dateSpan);

    const msg = document.createElement("p");
    msg.className = "entry-message";
    msg.textContent = entry.message || "";

    article.appendChild(header);
    article.appendChild(msg);
    return article;
  }

  function initGuestbook(apiBase) {
    const form = document.getElementById("guestbook-form");
    const statusEl = document.getElementById("gb-status");
    const entriesEl = document.getElementById("gb-entries");
    const countBadge = document.getElementById("gb-count");
    const loadMoreBtn = document.getElementById("gb-load-more");
    const msgInput = document.getElementById("gb-message");
    const charCount = document.getElementById("gb-char-count");
    const submitBtn = document.getElementById("gb-submit");

    let offset = 0;
    let totalEntries = 0;

    function setFormStatus(text, kind) {
      if (!statusEl) return;
      statusEl.textContent = text;
      statusEl.className = `form-status${kind ? ` form-status--${kind}` : ""}`;
    }

    if (msgInput && charCount) {
      const updateChars = () => {
        charCount.textContent = `${msgInput.value.length} / 500`;
      };
      msgInput.addEventListener("input", updateChars);
      updateChars();
    }

    async function fetchEntries(append = false) {
      if (!entriesEl) return;

      if (!apiBase) {
        entriesEl.innerHTML = "";
        const empty = document.createElement("p");
        empty.className = "entries-empty";
        empty.textContent =
          "Guestbook backend not configured yet. Deploy worker/ to Cloudflare and set API_BASE_URL in js/config.js.";
        entriesEl.appendChild(empty);
        if (countBadge) countBadge.textContent = "0 entries";
        if (loadMoreBtn) loadMoreBtn.hidden = true;
        return;
      }

      try {
        const res = await fetch(
          `${apiBase}/api/guestbook?limit=${PAGE_SIZE}&offset=${offset}`,
          { headers: { Accept: "application/json" } }
        );
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        const entries = Array.isArray(data.entries) ? data.entries : [];
        totalEntries = typeof data.total === "number" ? data.total : entries.length;

        if (countBadge) {
          countBadge.textContent = `${totalEntries} ${totalEntries === 1 ? "entry" : "entries"}`;
        }

        if (!append) {
          entriesEl.innerHTML = "";
        }

        if (entries.length === 0 && !append) {
          const empty = document.createElement("p");
          empty.className = "entries-empty";
          empty.textContent =
            "No entries yet! Be the very first net surfer to sign Preston's guestbook.";
          entriesEl.appendChild(empty);
        } else {
          for (const entry of entries) {
            entriesEl.appendChild(createEntryElement(entry));
          }
        }

        if (loadMoreBtn) {
          loadMoreBtn.hidden = !data.hasMore;
        }
      } catch (_err) {
        if (!append) {
          entriesEl.innerHTML = "";
          const empty = document.createElement("p");
          empty.className = "entries-empty";
          empty.textContent =
            "Could not reach the guestbook server right now. Please try again shortly.";
          entriesEl.appendChild(empty);
        }
      }
    }

    if (loadMoreBtn) {
      loadMoreBtn.addEventListener("click", async () => {
        offset += PAGE_SIZE;
        loadMoreBtn.disabled = true;
        await fetchEntries(true);
        loadMoreBtn.disabled = false;
      });
    }

    if (form) {
      form.addEventListener("submit", async (event) => {
        event.preventDefault();

        if (!apiBase) {
          setFormStatus("Guestbook API URL is not configured in js/config.js yet.", "err");
          return;
        }

        const formData = new FormData(form);
        const payload = {
          name: String(formData.get("name") || "").trim(),
          location: String(formData.get("location") || "").trim(),
          website: String(formData.get("website") || "").trim(),
          mood: String(formData.get("mood") || "smile"),
          message: String(formData.get("message") || "").trim(),
          honeypot: String(formData.get("company_fax") || ""),
        };

        if (!payload.name) {
          setFormStatus("Please enter your name.", "err");
          return;
        }
        if (!payload.message) {
          setFormStatus("Please write a short message before signing.", "err");
          return;
        }

        if (submitBtn) submitBtn.disabled = true;
        setFormStatus("Signing guestbook...", "info");

        try {
          const res = await fetch(`${apiBase}/api/guestbook`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              Accept: "application/json",
            },
            body: JSON.stringify(payload),
          });

          const data = await res.json().catch(() => ({}));
          if (!res.ok) {
            throw new Error(data.error || `Could not post entry (HTTP ${res.status})`);
          }

          form.reset();
          if (charCount) charCount.textContent = "0 / 500";
          setFormStatus("Thanks for signing my guestbook!", "ok");

          // Reload from top so the new entry appears immediately.
          offset = 0;
          await fetchEntries(false);
        } catch (err) {
          setFormStatus(err.message || "Failed to sign guestbook.", "err");
        } finally {
          if (submitBtn) submitBtn.disabled = false;
        }
      });
    }

    fetchEntries(false);
  }

  function initWebRing() {
    const prevLink = document.getElementById("webring-prev");
    const randomLink = document.getElementById("webring-random");
    const nextLink = document.getElementById("webring-next");

    if (prevLink) prevLink.href = WEBRING_SITES[0].url;
    if (nextLink) nextLink.href = WEBRING_SITES[1].url;
    if (randomLink) {
      randomLink.addEventListener("click", (event) => {
        event.preventDefault();
        const pick = WEBRING_SITES[Math.floor(Math.random() * WEBRING_SITES.length)];
        window.open(pick.url, "_blank", "noopener,noreferrer");
      });
    }
  }

  document.addEventListener("DOMContentLoaded", () => {
    const apiBase = getApiBaseUrl();
    loadHitCounter(apiBase);
    initGuestbook(apiBase);
    initWebRing();
  });
})();
