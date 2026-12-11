/* Role-gated, plain-HTML in-place Overwrite tools for Kobo and touch devices. */
(function (window, document) {
  "use strict";
  var K = window.KFICS;
  var MODE_KEY = "kfics.overwrite.inline";
  var pagePath = String(window.location.pathname || "/");
  var toolbar = null, panel = null, status = null, restoreButton = null;
  var pressTimer = null, pressTarget = null, hiddenItems = [];
  var started = false;

  function sessionMode() { try { return window.sessionStorage.getItem(MODE_KEY) === "1"; } catch (ignore) { return false; } }
  function setMode(on) { try { if (on) window.sessionStorage.setItem(MODE_KEY, "1"); else window.sessionStorage.removeItem(MODE_KEY); } catch (ignore) {} }
  function node(tag, className, text) {
    var value = document.createElement(tag);
    if (className) value.className = className;
    if (text !== undefined && text !== null) value.textContent = String(text);
    return value;
  }
  function button(label, className, handler) {
    var value = node("button", className || "button button-outline", label);
    value.type = "button"; value.onclick = handler;
    return value;
  }
  function tell(message) { if (status) status.textContent = message || ""; }
  function call(name, args, done) {
    if (!K || !K.request) { if (done) done(new Error("K-fics is not ready. Reload this page.")); return; }
    K.request("/rest/v1/rpc/" + name, "POST", args || {}, null, function (error, value) { if (done) done(error, value); });
  }
  function mainOf(element) {
    var current = element;
    while (current && current !== document.body) {
      if (current.tagName && current.tagName.toLowerCase() === "main") return current;
      current = current.parentNode;
    }
    return null;
  }
  function inToolbar(element) {
    var current = element;
    while (current && current !== document.body) {
      if (current === toolbar || current === panel) return true;
      current = current.parentNode;
    }
    return false;
  }
  function excluded(element, main) {
    var current = element;
    while (current && current !== main) {
      var tag = current.tagName ? current.tagName.toLowerCase() : "";
      if (/^(a|button|input|textarea|select|option|form|label|script|style|nav|header|footer|video|audio|canvas|iframe)$/.test(tag)) return true;
      if (current.getAttribute && (current.getAttribute("contenteditable") === "true" || current.getAttribute("data-overwrite-ui") === "true")) return true;
      current = current.parentNode;
    }
    return false;
  }
  function textTarget(target) {
    var element = target && target.nodeType === 3 ? target.parentNode : target;
    var main = mainOf(element), current;
    if (!main || inToolbar(element) || excluded(element, main)) return null;
    current = element;
    while (current && current !== main) {
      if (current.nodeType === 1 && current.children.length === 0 && String(current.textContent || "").replace(/\s/g, "")) return current;
      current = current.parentNode;
    }
    return null;
  }
  function elementSelector(target) {
    var parts = [], current = target;
    while (current && current !== document.documentElement) {
      if (!current.tagName) break;
      var tag = current.tagName.toLowerCase(), index = 1, sibling = current.previousElementSibling;
      while (sibling) { if (sibling.tagName && sibling.tagName.toLowerCase() === tag) index++; sibling = sibling.previousElementSibling; }
      parts.unshift(tag + ":nth-of-type(" + index + ")");
      current = current.parentNode;
    }
    return "html > " + parts.join(" > ");
  }
  function findMain() { return document.querySelector("main"); }
  function select(selector) { try { return document.querySelector(selector); } catch (ignore) { return null; } }
  function showPanel(title, value, target, isAdd) {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop");
    panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", title);
    card.appendChild(node("h2", "", title));
    var label = node("label", "kfics-overwrite-label", "Text (plain text only)");
    var field = node("textarea", "kfics-overwrite-textarea");
    field.rows = 5; field.maxLength = 5000; field.value = value || "";
    label.appendChild(field); card.appendChild(label);
    var actions = node("div", "kfics-overwrite-actions");
    var cancel = button("Cancel", "button button-outline", closePanel);
    var save = button(isAdd ? "Add text" : "Save for everyone", "button button-coral", function () {
      var text = String(field.value || "").replace(/^\s+|\s+$/g, "");
      if (!text) { tell("Enter some text first."); field.focus(); return; }
      saveEdit(isAdd ? makeBlockSelector() : elementSelector(target), isAdd ? "add" : "text", text, target, save);
    });
    actions.appendChild(cancel); actions.appendChild(save);
    if (!isAdd && target) {
      actions.appendChild(button("Hide this item", "button button-outline kfics-overwrite-danger", function () {
        showConfirm("Hide this item from every visitor?", function () {
          saveEdit(elementSelector(target), "hide", "", target, null);
        });
      }));
      if (target.getAttribute("data-overwrite-edited") === "true") {
        actions.appendChild(button("Restore original text", "button button-outline", function () {
          removeEdit(elementSelector(target), "Text restored.");
        }));
      }
    }
    card.appendChild(actions); panel.appendChild(card); document.body.appendChild(panel);
    field.focus();
  }
  function closePanel() { if (panel && panel.parentNode) panel.parentNode.removeChild(panel); panel = null; }
  function showConfirm(message, yes) {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop"); panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel"); card.setAttribute("role", "alertdialog"); card.setAttribute("aria-modal", "true");
    card.appendChild(node("p", "", message));
    var actions = node("div", "kfics-overwrite-actions");
    actions.appendChild(button("Cancel", "button button-outline", closePanel));
    actions.appendChild(button("Continue", "button button-coral kfics-overwrite-danger", function () { closePanel(); yes(); }));
    card.appendChild(actions); panel.appendChild(card); document.body.appendChild(panel);
  }
  function makeBlockSelector() {
    return "#kfics-overwrite-block-" + String(new Date().getTime()) + String(Math.floor(Math.random() * 100000));
  }
  function addBlock(selector, content, targetMain) {
    var id = selector.substring(1), existing = document.getElementById(id);
    if (existing) { existing.parentNode.removeChild(existing); }
    var main = targetMain || findMain();
    if (!main) return;
    var section = node("section", "kfics-overwrite-added"); section.id = id; section.setAttribute("data-overwrite-ui-content", "true");
    section.appendChild(node("p", "", content)); main.appendChild(section);
  }
  function saveEdit(selector, operation, content, target, saveButton) {
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Saving…"; }
    tell("Saving change for everyone…");
    call("kfics_overwrite_save_page_edit", { p_path: pagePath, p_selector: selector, p_operation: operation, p_content: content }, function (error) {
      if (error) { if (saveButton) { saveButton.disabled = false; saveButton.textContent = operation === "add" ? "Add text" : "Save for everyone"; } tell("Could not save: " + error.message); return; }
      if (operation === "add") addBlock(selector, content, findMain());
      else if (operation === "hide" && target) { target.hidden = true; target.style.display = "none"; hiddenItems.push({ selector: selector, label: String(target.textContent || "Page item").substring(0, 90) }); updateRestoreButton(); }
      else if (operation === "text" && target) { target.textContent = content; target.setAttribute("data-overwrite-edited", "true"); }
      closePanel(); tell(operation === "hide" ? "Hidden for everyone." : "Saved for everyone.");
    });
  }
  function removeEdit(selector, message) {
    call("kfics_overwrite_delete_page_edit", { p_path: pagePath, p_selector: selector }, function (error) {
      if (error) { tell("Could not restore: " + error.message); return; }
      closePanel(); window.location.reload();
    });
  }
  function updateRestoreButton() {
    if (!restoreButton) return;
    restoreButton.hidden = hiddenItems.length < 1;
    restoreButton.textContent = hiddenItems.length ? "Restore hidden item" + (hiddenItems.length === 1 ? "" : "s") + " (" + hiddenItems.length + ")" : "Restore hidden items";
  }
  function restoreHidden() {
    if (!hiddenItems.length) return;
    showConfirm("Restore " + hiddenItems.length + " hidden item(s) on this page for everyone?", function () {
      var remaining = hiddenItems.length, failed = false;
      for (var i = 0; i < hiddenItems.length; i++) (function (item) {
        call("kfics_overwrite_delete_page_edit", { p_path: pagePath, p_selector: item.selector }, function (error) {
          if (error) failed = true;
          remaining--;
          if (!remaining) { if (failed) tell("Some items could not be restored. Please try again."); else window.location.reload(); }
        });
      }(hiddenItems[i]));
    });
  }
  function applyEdits() {
    call("kfics_overwrite_read_page_edits", { p_path: pagePath }, function (error, rows) {
      if (error) { tell("Could not load page edits: " + error.message); return; }
      rows = rows || []; hiddenItems = [];
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (row.operation === "add" && /^#kfics-overwrite-block-[A-Za-z0-9-]+$/.test(row.selector)) addBlock(row.selector, row.content, findMain());
        else {
          var target = select(row.selector), main = target && mainOf(target);
          if (!target || !main || inToolbar(target)) continue;
          if (row.operation === "text") { target.textContent = row.content; target.setAttribute("data-overwrite-edited", "true"); }
          else if (row.operation === "hide") { hiddenItems.push({ selector: row.selector, label: String(target.textContent || "Page item").substring(0, 90) }); target.hidden = true; target.style.display = "none"; }
        }
      }
      updateRestoreButton();
    });
  }
  function startPress(target) {
    if (pressTimer) window.clearTimeout(pressTimer);
    pressTarget = textTarget(target);
    if (!pressTarget) return;
    pressTimer = window.setTimeout(function () {
      pressTimer = null;
      if (pressTarget && !inToolbar(pressTarget)) showPanel("Edit page text", pressTarget.textContent, pressTarget, false);
    }, 650);
  }
  function endPress() { if (pressTimer) window.clearTimeout(pressTimer); pressTimer = null; pressTarget = null; }
  function onContextMenu(event) {
    var target = textTarget(event.target);
    if (!target) return;
    event.preventDefault(); event.stopPropagation(); showPanel("Edit page text", target.textContent, target, false);
  }
  function onBlankTap(event) {
    if (!sessionMode() || inToolbar(event.target)) return;
    var main = mainOf(event.target);
    if (!main || excluded(event.target, main)) return;
    if (event.target === main || !String(event.target.textContent || "").replace(/\s/g, "")) {
      showPanel("Add text to this page", "", null, true);
    }
  }
  function buildToolbar() {
    toolbar = node("section", "kfics-overwrite-toolbar"); toolbar.setAttribute("data-overwrite-ui", "true"); toolbar.setAttribute("role", "region"); toolbar.setAttribute("aria-label", "Overwrite page editor");
    var title = node("strong", "kfics-overwrite-toolbar-title", "[OVERWRITE] EDIT MODE");
    var help = node("span", "kfics-overwrite-toolbar-help", "Hold plain text to edit or hide it; tap a blank area to add text.");
    status = node("span", "kfics-overwrite-toolbar-status", "Changes apply to everyone."); status.setAttribute("role", "status");
    var actions = node("div", "kfics-overwrite-toolbar-actions");
    actions.appendChild(button("Add text", "button button-coral", function () { showPanel("Add text to this page", "", null, true); }));
    restoreButton = button("Restore hidden items", "button button-outline", restoreHidden); restoreButton.hidden = true; actions.appendChild(restoreButton);
    actions.appendChild(button("Exit edit mode", "button button-outline", function () { setMode(false); window.location.reload(); }));
    toolbar.appendChild(title); toolbar.appendChild(help); toolbar.appendChild(status); toolbar.appendChild(actions);
    var main = findMain();
    if (main && main.parentNode) main.parentNode.insertBefore(toolbar, main);
    else document.body.insertBefore(toolbar, document.body.firstChild);
  }
  function start() {
    if (started || !sessionMode()) return;
    started = true;
    buildToolbar(); applyEdits();
    document.addEventListener("touchstart", function (event) { startPress(event.target); }, true);
    document.addEventListener("touchend", endPress, true); document.addEventListener("touchmove", endPress, true); document.addEventListener("touchcancel", endPress, true);
    document.addEventListener("mousedown", function (event) { if (event.button === 0) startPress(event.target); }, true);
    document.addEventListener("mouseup", endPress, true); document.addEventListener("mouseleave", endPress, true);
    document.addEventListener("contextmenu", onContextMenu, true); document.addEventListener("click", onBlankTap, true);
  }
  window.KficsOverwriteVisual = { start: start };
  start();
}(window, document));
