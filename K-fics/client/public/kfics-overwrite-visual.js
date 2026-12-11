/* Role-gated, plain-HTML in-place Overwrite tools for Kobo and touch devices. */
(function (window, document) {
  "use strict";
  var K = window.KFICS;
  var MODE_KEY = "kfics.overwrite.inline";
  var pagePath = String(window.location.pathname || "/");
  var toolbar = null, panel = null, status = null, restoreButton = null;
  var pressTimer = null, pressTarget = null, hiddenItems = [], suppressNextClick = false;
  var started = false, editsRequested = false;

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
    var main = mainOf(element), current, hasDirectText, child;
    if (!main || inToolbar(element) || excluded(element, main)) return null;
    current = element;
    while (current && current !== main) {
      if (current.nodeType === 1 && String(current.textContent || "").replace(/\s/g, "")) {
        hasDirectText = current.children.length === 0;
        if (!hasDirectText) {
          for (child = current.firstChild; child; child = child.nextSibling) {
            if (child.nodeType === 3 && String(child.nodeValue || "").replace(/\s/g, "")) { hasDirectText = true; break; }
          }
        }
        if (hasDirectText) return current;
      }
      current = current.parentNode;
    }
    return null;
  }
  function linkTarget(target) {
    var current = target && target.nodeType === 3 ? target.parentNode : target;
    while (current && current !== document.body) {
      if (current === toolbar || current === panel || (current.getAttribute && current.getAttribute("data-overwrite-ui") === "true")) return null;
      if (current.tagName && current.tagName.toLowerCase() === "a") {
        if (current.getAttribute("data-overwrite-menu") !== null || current.getAttribute("data-overwrite-reset-menu") !== null) return null;
        return current;
      }
      current = current.parentNode;
    }
    return null;
  }
  function buttonTarget(target) {
    var current = target && target.nodeType === 3 ? target.parentNode : target;
    while (current && current !== document.body) {
      if (current === toolbar || current === panel || (current.getAttribute && current.getAttribute("data-overwrite-ui") === "true")) return null;
      if (current.tagName && current.tagName.toLowerCase() === "button") {
        if (current.getAttribute("data-overwrite-reset-menu") !== null) return null;
        return current;
      }
      current = current.parentNode;
    }
    return null;
  }
  function safeHref(value) {
    var href = String(value || "").replace(/^\s+|\s+$/g, "");
    return /^(https?:\/\/|mailto:|tel:)/i.test(href) || /^\/(?!\/)/.test(href) || /^#[A-Za-z0-9_.:-]*$/.test(href);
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
  function showPanel(title, value, target, isAdd, isLink, currentHref) {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop");
    panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", title);
    card.appendChild(node("h2", "", title));
    var label = node("label", "kfics-overwrite-label", "Text (plain text only)");
    var field = node("textarea", "kfics-overwrite-textarea");
    field.rows = 5; field.maxLength = isLink ? 4000 : 5000; field.value = value || "";
    label.appendChild(field); card.appendChild(label);
    var hrefField = null;
    if (isLink) {
      var hrefLabel = node("label", "kfics-overwrite-label", "Link destination");
      hrefField = node("input", "kfics-overwrite-link-input"); hrefField.type = "text"; hrefField.maxLength = 900; hrefField.value = currentHref || "";
      hrefLabel.appendChild(hrefField); card.appendChild(hrefLabel);
    }
    var actions = node("div", "kfics-overwrite-actions");
    var cancel = button("Cancel", "button button-outline", closePanel);
    var save = button(isAdd ? "Add text" : "Save for everyone", "button button-coral", function () {
      var text = String(field.value || "").replace(/^\s+|\s+$/g, "");
      if (!text) { tell("Enter some text first."); field.focus(); return; }
      if (isLink) {
        var href = String(hrefField.value || "").replace(/^\s+|\s+$/g, "");
        if (!safeHref(href)) { tell("Use a web address, site path, #anchor, mailto: or tel: link."); hrefField.focus(); return; }
        saveEdit(elementSelector(target), "link", JSON.stringify({ text: text, href: href }), target, save);
      } else saveEdit(isAdd ? makeBlockSelector() : elementSelector(target), isAdd ? "add" : "text", text, target, save);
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
      else if (operation === "link" && target) { var linkData = JSON.parse(content); target.textContent = linkData.text; target.setAttribute("href", linkData.href); target.setAttribute("data-overwrite-edited", "true"); }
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
  function resetAllEdits() {
    showConfirm("[RESET] removes every Overwrite change from every page for everyone. This cannot be undone. Continue?", function () {
      tell("Resetting all Overwrite changes…");
      call("kfics_overwrite_reset_page_edits", {}, function (error, count) {
        if (error) {
          if (status) tell("Could not reset Overwrite changes: " + error.message);
          else if (K && K.notice) K.notice("Could not reset Overwrite changes: " + error.message, "error");
          return;
        }
        var message = "Reset complete (" + String(count || 0) + " saved change(s)). Reloading…";
        if (status) tell(message);
        else if (K && K.notice) K.notice(message, "success");
        window.setTimeout(function () { window.location.reload(); }, 700);
      });
    });
  }
  function applyEdits() {
    if (editsRequested) return;
    editsRequested = true;
    call("kfics_overwrite_read_page_edits", { p_path: pagePath }, function (error, rows) {
      if (error) { if (status) tell("Could not load page edits: " + error.message); return; }
      var pending = rows || [], attempts = 0;
      hiddenItems = [];
      function applyPending() {
        var next = [];
        for (var i = 0; i < pending.length; i++) {
          var row = pending[i];
          if (row.operation === "add" && /^#kfics-overwrite-block-[A-Za-z0-9-]+$/.test(row.selector)) {
            var mainForAdd = findMain();
            if (mainForAdd) addBlock(row.selector, row.content, mainForAdd); else next.push(row);
          } else {
            var target = select(row.selector), main = target && mainOf(target);
            if (!target || target === document.body || inToolbar(target)) { next.push(row); continue; }
            if (row.operation === "text") { target.textContent = row.content; target.setAttribute("data-overwrite-edited", "true"); }
            else if (row.operation === "link") {
              try {
                var linkData = JSON.parse(row.content);
                if (target.tagName && target.tagName.toLowerCase() === "a" && safeHref(linkData.href)) {
                  target.textContent = linkData.text; target.setAttribute("href", linkData.href); target.setAttribute("data-overwrite-edited", "true");
                }
              } catch (ignoreLink) { next.push(row); }
            }
            else if (row.operation === "hide") { hiddenItems.push({ selector: row.selector, label: String(target.textContent || "Page item").substring(0, 90) }); target.hidden = true; target.style.display = "none"; }
          }
        }
        pending = next;
        updateRestoreButton();
        if (pending.length && attempts++ < 40) window.setTimeout(applyPending, 250);
      }
      applyPending();
    });
  }
  function startPress(target) {
    if (pressTimer) window.clearTimeout(pressTimer);
    pressTarget = linkTarget(target) || buttonTarget(target) || textTarget(target);
    if (!pressTarget) return;
    pressTimer = window.setTimeout(function () {
      pressTimer = null;
      if (pressTarget && !inToolbar(pressTarget)) {
        var link = linkTarget(pressTarget), button = buttonTarget(pressTarget);
        if (link) showPanel("Edit link text and destination", link.textContent, link, false, true, link.getAttribute("href") || "");
        else if (button) showPanel("Edit button text", button.textContent, button, false, false);
        else showPanel("Edit page text", pressTarget.textContent, pressTarget, false);
        suppressNextClick = true;
        window.setTimeout(function () { suppressNextClick = false; }, 1200);
      }
    }, 650);
  }
  function endPress() { if (pressTimer) window.clearTimeout(pressTimer); pressTimer = null; pressTarget = null; }
  function onContextMenu(event) {
    var target = linkTarget(event.target) || buttonTarget(event.target) || textTarget(event.target);
    if (!target) return;
    event.preventDefault(); event.stopPropagation();
    if (!panel) {
      var link = linkTarget(target), button = buttonTarget(target);
      if (link) showPanel("Edit link text and destination", link.textContent, link, false, true, link.getAttribute("href") || "");
      else if (button) showPanel("Edit button text", button.textContent, button, false, false);
      else showPanel("Edit page text", target.textContent, target, false);
    }
    suppressNextClick = true;
    window.setTimeout(function () { suppressNextClick = false; }, 1200);
  }
  function onBlankTap(event) {
    if (!sessionMode() || inToolbar(event.target)) return;
    var main = mainOf(event.target);
    if (!main || excluded(event.target, main)) return;
    var target = event.target, blank = target === main || !String(target.textContent || "").replace(/\s/g, "");
    if (!blank && target.children && target.children.length && typeof target.getBoundingClientRect === "function") {
      blank = true;
      for (var i = 0; i < target.children.length; i++) {
        var rect = target.children[i].getBoundingClientRect();
        if (event.clientX >= rect.left && event.clientX <= rect.right && event.clientY >= rect.top && event.clientY <= rect.bottom) { blank = false; break; }
      }
    }
    if (blank) {
      showPanel("Add text to this page", "", null, true);
    }
  }
  function onEditorClick(event) {
    if (suppressNextClick) {
      suppressNextClick = false;
      if (sessionMode() && !inToolbar(event.target) && (linkTarget(event.target) || buttonTarget(event.target))) {
        event.preventDefault(); event.stopPropagation();
      }
      return;
    }
    if (!sessionMode() || inToolbar(event.target)) return;
    var link = linkTarget(event.target);
    if (link) {
      event.preventDefault(); event.stopPropagation();
      showPanel("Edit link text and destination", link.textContent, link, false, true, link.getAttribute("href") || "");
      return;
    }
    var button = buttonTarget(event.target);
    if (button) {
      event.preventDefault(); event.stopPropagation();
      showPanel("Edit button text", button.textContent, button, false, false);
      return;
    }
    var target = textTarget(event.target);
    if (target) {
      event.preventDefault(); event.stopPropagation();
      showPanel("Edit page text", target.textContent, target, false);
      return;
    }
    onBlankTap(event);
  }
  function buildToolbar() {
    toolbar = node("section", "kfics-overwrite-toolbar"); toolbar.setAttribute("data-overwrite-ui", "true"); toolbar.setAttribute("role", "region"); toolbar.setAttribute("aria-label", "Overwrite page editor");
    var title = node("strong", "kfics-overwrite-toolbar-title", "[OVERWRITE] EDIT MODE");
    var help = node("span", "kfics-overwrite-toolbar-help", "Tap or hold plain text to edit or hide it; use Add text to add a block.");
    status = node("span", "kfics-overwrite-toolbar-status", "Changes apply to everyone."); status.setAttribute("role", "status");
    var actions = node("div", "kfics-overwrite-toolbar-actions");
    actions.appendChild(button("Add text", "button button-coral", function () { showPanel("Add text to this page", "", null, true); }));
    restoreButton = button("Restore hidden items", "button button-outline", restoreHidden); restoreButton.hidden = true; actions.appendChild(restoreButton);
    actions.appendChild(button("Exit edit mode", "button button-outline", function () { setMode(false); window.location.reload(); }));
    toolbar.appendChild(title); toolbar.appendChild(help); toolbar.appendChild(status); toolbar.appendChild(actions);
    var main = findMain();
    if (main) main.insertBefore(toolbar, main.firstChild);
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
    document.addEventListener("contextmenu", onContextMenu, true); document.addEventListener("click", onEditorClick, true);
  }
  window.KficsOverwriteVisual = { start: start, resetAll: resetAllEdits };
  applyEdits();
}(window, document));
