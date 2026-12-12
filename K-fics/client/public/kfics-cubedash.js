(function () {
  "use strict";
  var KEY = "kfics-cubedash-link-v1";
  var API = "/api/cubedash-link";
  var busy = false;
  var noticeBox = null;
  var $ = function (selector) { return document.querySelector(selector); };
  function storageKey() {
    try { var session = window.KFICS && window.KFICS.getSession(); return session && session.user && session.user.id ? KEY + ":" + session.user.id : ""; }
    catch (ignore) { return ""; }
  }
  function read() { try { var key = storageKey(); return key ? JSON.parse(localStorage.getItem(key) || "null") : null; } catch (ignore) { return null; } }
  function save(value) { try { var key = storageKey(); if (!key) return false; localStorage.setItem(key, JSON.stringify(value)); return true; } catch (ignore) { return false; } }
  function clear() { try { var key = storageKey(); if (key) localStorage.removeItem(key); } catch (ignore) {} }
  function post(payload, success, failure) {
    var request;
    var completed = false;
    var timer = null;
    function clearTimer() { if (timer !== null) { window.clearTimeout(timer); timer = null; } }
    function fail(error) {
      if (completed) return;
      completed = true;
      clearTimer();
      failure(error instanceof Error ? error : new Error("Cube Dash request failed."));
    }
    try {
      request = new XMLHttpRequest();
      request.open("POST", API, true);
      request.setRequestHeader("Content-Type", "application/json");
      request.onreadystatechange = function () {
        if (request.readyState !== 4 || completed) return;
        var data = {};
        try { data = JSON.parse(request.responseText || "{}"); } catch (ignore) {}
        if (request.status < 200 || request.status >= 300) { fail(new Error(data.error || "Cube Dash request failed.")); return; }
        completed = true;
        clearTimer();
        success(data);
      };
      request.onerror = function () { fail(new Error("Could not connect to Cube Dash. Check your connection and try again.")); };
      request.ontimeout = function () { fail(new Error("Cube Dash took too long to respond. Try again.")); };
      try { request.timeout = 25000; } catch (ignoreTimeout) {}
      timer = window.setTimeout(function () {
        if (completed) return;
        fail(new Error("Cube Dash took too long to respond. Try again."));
        try { request.abort(); } catch (ignoreAbort) {}
      }, 25000);
      request.send(JSON.stringify(payload));
    } catch (error) { fail(error); }
  }
  function legacyHash(password, salt, success, failure) {
    function hash() {
      try { window.dcodeIO.bcrypt.hash(password, salt, function (error, value) { if (error || !value) failure(error || new Error("Could not verify this Cube Dash password.")); else success(value); }); }
      catch (error) { failure(error); }
    }
    if (window.dcodeIO && window.dcodeIO.bcrypt) { hash(); return; }
    var script = document.createElement("script"); script.src = "https://cubedahs.pages.dev/bcrypt.min.js";
    script.onload = hash; script.onerror = function () { failure(new Error("Could not load Cube Dash's password verifier.")); };
    document.head.appendChild(script);
  }
  function getNoticeBox() {
    if (noticeBox && document.body.contains(noticeBox)) return noticeBox;
    noticeBox = document.createElement("div");
    noticeBox.setAttribute("role", "status");
    noticeBox.setAttribute("aria-live", "polite");
    noticeBox.style.cssText = "position:fixed;right:12px;bottom:12px;z-index:99999;max-width:min(380px,calc(100vw - 24px));display:none;padding:12px 42px 12px 14px;background:#fff8e8;color:#211b15;border:2px solid #7b4b2e;border-radius:10px;box-shadow:0 4px 18px #0003;font:14px/1.45 system-ui,sans-serif;";
    var close = document.createElement("button"); close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Dismiss Cube Dash notification"); close.style.cssText = "position:absolute;right:8px;top:6px;border:0;background:transparent;font-size:22px;cursor:pointer;color:inherit;";
    close.onclick = function () { noticeBox.style.display = "none"; };
    noticeBox.appendChild(close); document.body.appendChild(noticeBox); return noticeBox;
  }
  function announce(item) {
    var box = getNoticeBox(), title = document.createElement("strong"), body = document.createElement("span");
    box.textContent = ""; title.textContent = "Cube Dash ping"; body.textContent = " " + item.from + ": " + item.text;
    box.appendChild(title); box.appendChild(body);
    var close = document.createElement("button"); close.type = "button"; close.textContent = "×"; close.setAttribute("aria-label", "Dismiss Cube Dash notification"); close.style.cssText = "position:absolute;right:8px;top:6px;border:0;background:transparent;font-size:22px;cursor:pointer;color:inherit;"; close.onclick = function () { box.style.display = "none"; };
    box.appendChild(close); box.style.display = "block";
    if ("Notification" in window && Notification.permission === "granted") { try { new Notification("Cube Dash ping", { body: item.from + ": " + item.text }); } catch (ignore) {} }
  }
  function updateProfileUi() {
    var form = $("[data-cubedash-form]"), unlink = $("[data-cubedash-unlink]"), status = $("[data-cubedash-status]"), linked = read();
    if (!form) return;
    form.style.display = linked && linked.session_token ? "none" : "";
    if (unlink) unlink.hidden = !(linked && linked.session_token);
    if (status && linked && linked.display_name) status.textContent = "Linked as " + linked.display_name + ". Checking for pings every 10 seconds on this device.";
  }
  function mountProfile() {
    var button = $("[data-cubedash-link-button]"), unlink = $("[data-cubedash-unlink]"), status = $("[data-cubedash-status]");
    if (!button || button.getAttribute("data-wired")) { updateProfileUi(); return; }
    button.setAttribute("data-wired", "1");
    button.onclick = function () {
      var name = $("[data-cubedash-name]"), password = $("[data-cubedash-password]");
      if (!name.value.trim() || !password.value) { status.textContent = "Enter your Cube Dash display name and password."; return; }
      button.disabled = true; status.textContent = "Signing in to Cube Dash…";
      var accountName = name.value.trim(), enteredPassword = password.value;
      function failed(error) { status.textContent = error && error.message ? error.message : "Could not link that Cube Dash account."; button.disabled = false; }
      function linked(data) {
        password.value = "";
        var accountLink = { session_token: data.session_token, display_name: data.display_name, linked_at: data.linked_at, after: data.linked_at };
        if (!save(accountLink)) { failed(new Error("This browser could not save the link. Check its storage settings and try again.")); return; }
        status.textContent = "Linked as " + data.display_name + ". Pings are checked every 10 seconds on this device."; updateProfileUi(); poll(); button.disabled = false;
      }
      function requestLink(hash) {
        var payload = { action: "link", display_name: accountName, password: enteredPassword };
        if (hash) payload.legacy_hash = hash;
        post(payload, function (data) {
          if (data.needs_bcrypt && data.salt && !hash) {
            status.textContent = "Verifying existing Cube Dash account…";
            legacyHash(enteredPassword, data.salt, function (value) { password.value = ""; requestLink(value); }, failed);
            return;
          }
          linked(data);
        }, failed);
      }
      requestLink("");
    };
    if (unlink) unlink.onclick = function () { clear(); status.textContent = "Cube Dash account unlinked from this browser."; updateProfileUi(); };
    updateProfileUi();
  }
  function poll() {
    if (busy) return;
    var linked = read(); if (!linked || !linked.session_token || !linked.display_name || !linked.after) return;
    busy = true;
    post({ action: "poll", session_token: linked.session_token, display_name: linked.display_name, after: linked.after }, function (result) {
      var items = Array.isArray(result.notifications) ? result.notifications : [];
      items.forEach(function (item) { if (item.created_at && Date.parse(item.created_at) > Date.parse(linked.after)) announce(item); });
      if (result.after && Date.parse(result.after) > Date.parse(linked.after)) { linked.after = result.after; save(linked); }
      busy = false;
    }, function (error) {
      var status = $("[data-cubedash-status]");
      if (/sign in|session|invalid|expired/i.test(error.message || "")) {
        clear(); updateProfileUi(); status = $("[data-cubedash-status]"); if (status) status.textContent = "Cube Dash link expired. Link the account again.";
      } else if (status) {
        status.textContent = "Could not check Cube Dash pings. K-fics will retry automatically.";
      }
      busy = false;
    });
  }
  function imageSearch(query, success, failure) {
    var linked = read(), term = String(query || "").replace(/^\s+|\s+$/g, "");
    if (term.length < 2 || term.length > 120) { if (failure) failure(new Error("Enter 2–120 characters to search.")); return; }
    if (!linked || !linked.session_token) { if (failure) failure(new Error("Link your Cube Dash account on the Profile page to search pictures.")); return; }
    post({ action: "image_search", session_token: linked.session_token, q: term }, success || function () {}, function (error) {
      if (/link expired|sign in|session|invalid|expired/i.test(error && error.message || "")) { clear(); updateProfileUi(); }
      if (failure) failure(error);
    });
  }
  function imageSearchMany(query, success, failure) {
    var term = String(query || "").replace(/^\s+|\s+$/g, ""), queries, results = [], seen = Object.create(null), index = 0, lastError = null;
    if (term.length < 2 || term.length > 120) { if (failure) failure(new Error("Enter 2–120 characters to search.")); return; }
    function variant(suffix) { return term.substring(0, Math.max(0, 120 - suffix.length)) + suffix; }
    queries = [term, variant(" fanart"), variant(" artwork")];
    function next() {
      if (index >= queries.length || results.length >= 3) {
        if (results.length) { if (success) success({ ok: true, results: results }); }
        else if (failure) failure(lastError || new Error("No image found. Try another phrase."));
        return;
      }
      var searchTerm = queries[index++];
      imageSearch(searchTerm, function (data) {
        var url = data && data.ok === true && typeof data.url === "string" ? data.url : "";
        if (url && !seen[url]) { seen[url] = true; results.push({ url: url, title: String(data.title || searchTerm).substring(0, 120) }); }
        else if (data && data.message && !lastError) lastError = new Error(data.message);
        next();
      }, function (error) { if (!lastError) lastError = error; next(); });
    }
    next();
  }
  window.KficsCubeDash = { mountProfile: mountProfile, poll: poll, imageSearch: imageSearch, imageSearchMany: imageSearchMany };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { mountProfile(); poll(); }); else { mountProfile(); poll(); }
  window.setInterval(poll, 10000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") poll(); });
}());
