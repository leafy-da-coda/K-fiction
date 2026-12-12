(function () {
  "use strict";
  if (window.__KFICS_ORBITCHAT_WIDGET__) return;
  window.__KFICS_ORBITCHAT_WIDGET__ = true;

  var CHAT_URL = "https://orbit-chat.therealandyfromtoystory.workers.dev/";
  var config = window.__KFICS_CONFIG__ || {};
  var base = String(config.url || "").replace(/\/$/, "");
  var key = String(config.key || "");
  var panel, launcher, frame, open = false, loaded = false;

  function mount() {
    if (launcher) return;
    launcher = document.createElement("button");
    launcher.id = "kfics-orbitchat-launcher";
    launcher.type = "button";
    launcher.textContent = "OrbitChat";
    launcher.setAttribute("aria-label", "Open OrbitChat panel");
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "kfics-orbitchat-panel");

    panel = document.createElement("section");
    panel.id = "kfics-orbitchat-panel";
    panel.hidden = true;
    panel.setAttribute("role", "region");
    panel.setAttribute("aria-label", "OrbitChat panel");

    var header = document.createElement("header");
    header.className = "kfics-orbit-head";
    var heading = document.createElement("div");
    heading.className = "kfics-orbit-heading";
    var title = document.createElement("strong");
    title.textContent = "OrbitChat";
    var subtitle = document.createElement("small");
    subtitle.textContent = "Embedded chat · sign in through OrbitChat";
    heading.appendChild(title);
    heading.appendChild(subtitle);
    var close = document.createElement("button");
    close.type = "button";
    close.className = "kfics-orbit-close";
    close.textContent = "×";
    close.setAttribute("aria-label", "Close OrbitChat panel");
    header.appendChild(heading);
    header.appendChild(close);

    var frameWrap = document.createElement("div");
    frameWrap.className = "kfics-orbit-frame-wrap";
    frame = document.createElement("iframe");
    frame.className = "kfics-orbit-frame";
    frame.title = "OrbitChat chat application";
    frame.loading = "lazy";
    frame.referrerPolicy = "strict-origin-when-cross-origin";
    frame.allow = "clipboard-read; clipboard-write";
    frameWrap.appendChild(frame);

    var foot = document.createElement("div");
    foot.className = "kfics-orbit-foot";
    var note = document.createElement("p");
    note.textContent = "If this panel is blank, OrbitChat may still be blocking iframe access. Its owner must allow https://k-fiction.pages.dev in frame-ancestors and remove X-Frame-Options: DENY.";
    var link = document.createElement("a");
    link.href = CHAT_URL;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    link.textContent = "Open OrbitChat in a new tab";
    foot.appendChild(note);
    foot.appendChild(link);

    panel.appendChild(header);
    panel.appendChild(frameWrap);
    panel.appendChild(foot);
    document.body.appendChild(panel);
    document.body.appendChild(launcher);

    function closePanel() {
      if (!open) return;
      open = false;
      panel.hidden = true;
      launcher.setAttribute("aria-expanded", "false");
      launcher.setAttribute("aria-label", "Open OrbitChat panel");
      launcher.focus();
    }
    function openPanel() {
      open = true;
      panel.hidden = false;
      launcher.setAttribute("aria-expanded", "true");
      launcher.setAttribute("aria-label", "Close OrbitChat panel");
      if (!loaded) {
        loaded = true;
        frame.src = CHAT_URL;
      }
      close.focus();
    }
    launcher.addEventListener("click", function () { open ? closePanel() : openPanel(); });
    close.addEventListener("click", closePanel);
    document.addEventListener("keydown", function (event) {
      if (open && event.key === "Escape") closePanel();
    });
  }

  function activate() {
    if (launcher) return;
    mount();
  }

  window.addEventListener("kfics-orbitchat-enabled", activate);
  if (!base || !key || base.indexOf("%VITE_") === 0 || key.indexOf("%VITE_") === 0) return;
  try {
    var xhr = new XMLHttpRequest(), finished = false;
    xhr.open("POST", base + "/rest/v1/rpc/kfics_orbitchat_enabled", true);
    xhr.setRequestHeader("apikey", key);
    xhr.setRequestHeader("Authorization", "Bearer " + key);
    xhr.setRequestHeader("Content-Type", "application/json");
    try { xhr.timeout = 25000; } catch (ignoreTimeout) {}
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4 || finished) return;
      finished = true;
      if (xhr.status < 200 || xhr.status >= 300) return;
      var enabled = false;
      try { enabled = JSON.parse(xhr.responseText); } catch (ignoreJson) {}
      if (enabled === true) activate();
    };
    xhr.onerror = xhr.ontimeout = xhr.onabort = function () { finished = true; };
    xhr.send("{}");
  } catch (ignoreRequest) { /* Fail closed if the global state cannot be verified. */ }
})();
