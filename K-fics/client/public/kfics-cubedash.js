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
  function post(payload) {
    return fetch(API, { method: "POST", credentials: "same-origin", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (data) { if (!response.ok) throw new Error(data.error || "Cube Dash request failed."); return data; });
    });
  }
  function legacyHash(password, salt) {
    return new Promise(function (resolve, reject) {
      function hash() {
        try { window.dcodeIO.bcrypt.hash(password, salt, function (error, value) { if (error || !value) reject(error || new Error("Could not verify this Cube Dash password.")); else resolve(value); }); }
        catch (error) { reject(error); }
      }
      if (window.dcodeIO && window.dcodeIO.bcrypt) { hash(); return; }
      var script = document.createElement("script"); script.src = "https://cubedahs.pages.dev/bcrypt.min.js";
      script.onload = hash; script.onerror = function () { reject(new Error("Could not load Cube Dash's password verifier.")); };
      document.head.appendChild(script);
    });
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
      post({ action: "link", display_name: accountName, password: enteredPassword }).then(function (data) {
        if (data.needs_bcrypt && data.salt) {
          status.textContent = "Verifying existing Cube Dash account…";
          return legacyHash(enteredPassword, data.salt).then(function (hash) { password.value = ""; return post({ action: "link", display_name: accountName, legacy_hash: hash }); });
        }
        return data;
      }).then(function (data) {
        password.value = "";
        var linked = { session_token: data.session_token, display_name: data.display_name, linked_at: data.linked_at, after: data.linked_at };
        if (!save(linked)) throw new Error("This browser could not save the link. Check its storage settings and try again.");
        status.textContent = "Linked as " + data.display_name + ". Pings are checked every 10 seconds on this device."; updateProfileUi(); poll();
      }).catch(function (error) { status.textContent = error.message || "Could not link that Cube Dash account."; }).then(function () { button.disabled = false; });
    };
    if (unlink) unlink.onclick = function () { clear(); status.textContent = "Cube Dash account unlinked from this browser."; updateProfileUi(); };
    updateProfileUi();
  }
  function poll() {
    if (busy || document.visibilityState === "hidden") return;
    var linked = read(); if (!linked || !linked.session_token || !linked.display_name || !linked.after) return;
    busy = true;
    post({ action: "poll", session_token: linked.session_token, display_name: linked.display_name, after: linked.after }).then(function (result) {
      var items = Array.isArray(result.notifications) ? result.notifications : [];
      items.forEach(function (item) { if (item.created_at && Date.parse(item.created_at) > Date.parse(linked.after)) announce(item); });
      if (result.after && Date.parse(result.after) > Date.parse(linked.after)) { linked.after = result.after; save(linked); }
    }).catch(function (error) {
      if (/sign in|session|invalid|expired/i.test(error.message || "")) {
        clear(); updateProfileUi(); var status = $("[data-cubedash-status]"); if (status) status.textContent = "Cube Dash link expired. Link the account again.";
      }
    }).then(function () { busy = false; });
  }
  window.KficsCubeDash = { mountProfile: mountProfile, poll: poll };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { mountProfile(); poll(); }); else { mountProfile(); poll(); }
  window.setInterval(poll, 10000);
  document.addEventListener("visibilitychange", function () { if (document.visibilityState === "visible") poll(); });
}());
