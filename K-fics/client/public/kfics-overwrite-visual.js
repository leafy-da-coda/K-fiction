/* Role-gated, plain-HTML in-place Overwrite tools for Kobo and touch devices. */
(function (window, document) {
  "use strict";
  var K = window.KFICS;
  var MODE_KEY = "kfics.overwrite.inline";
  var pagePath = String(window.location.pathname || "/");
  var toolbar = null, panel = null, status = null, restoreButton = null;
  var pressTimer = null, pressTarget = null, hiddenItems = [], suppressNextClick = false, touchMoved = false;
  var started = false, editsRequested = false, clearObserver = null, helperActionProgress = {};

  function pageQueryValue(name) {
    var match = new RegExp("[?&]" + name + "=([^&]*)").exec(String(window.location.search || ""));
    if (!match) return "";
    try { return decodeURIComponent(match[1].replace(/\+/g, " ")); } catch (ignore) { return ""; }
  }
  function safeScopeId(value) { return /^[A-Za-z0-9_-]{1,80}$/.test(String(value || "")) ? String(value) : ""; }
  function scopedPagePath() {
    var path = String(window.location.pathname || "/").replace(/\/+$/, "") || "/";
    var storyId, chapterId;
    if (/^\/story(?:\.html)?$/.test(path)) {
      storyId = safeScopeId(pageQueryValue("id") || pageQueryValue("storyId"));
      if (storyId) return path + "/story/" + storyId;
      return path + "/_unscoped";
    }
    if (/^\/read(?:\.html)?$/.test(path)) {
      storyId = safeScopeId(pageQueryValue("storyId") || pageQueryValue("id"));
      chapterId = safeScopeId(pageQueryValue("chapterId"));
      if (storyId) return path + "/story/" + storyId + (chapterId ? "/chapter/" + chapterId : "");
      return path + "/_unscoped";
    }
    if (/^\/generated(?:\.html)?$/.test(path)) {
      storyId = safeScopeId(pageQueryValue("slug"));
      return storyId ? path + "/page/" + storyId : path + "/_unscoped";
    }
    return path;
  }
  pagePath = scopedPagePath();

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
    var touchHandled = false;
    value.type = "button";
    value.onclick = function (event) {
      if (touchHandled) { touchHandled = false; if (event && event.preventDefault) event.preventDefault(); return false; }
      return handler.call(value, event);
    };
    if (value.addEventListener) value.addEventListener("touchend", function (event) {
      if (event.preventDefault) event.preventDefault();
      if (event.stopPropagation) event.stopPropagation();
      touchHandled = true;
      handler.call(value, event);
      window.setTimeout(function () { touchHandled = false; }, 1200);
    }, false);
    return value;
  }
  function tell(message) { if (status) status.textContent = message || ""; }
  function cleanText(value, max) { return typeof value === "string" ? value.replace(/^\s+|\s+$/g, "").substring(0, max) : ""; }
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
  function sanitizeMarkup(value, allowLinks) {
    var allowed = { a:1, img:1, p:1, div:1, span:1, strong:1, b:1, em:1, i:1, u:1, s:1, del:1, ins:1, mark:1, small:1, sub:1, sup:1, br:1, hr:1, pre:1, code:1, kbd:1, samp:1, var:1, blockquote:1, q:1, cite:1, abbr:1, address:1, ul:1, ol:1, li:1, dl:1, dt:1, dd:1, h1:1, h2:1, h3:1, h4:1, h5:1, h6:1, figure:1, figcaption:1, table:1, caption:1, colgroup:1, col:1, thead:1, tbody:1, tfoot:1, tr:1, th:1, td:1, details:1, summary:1, time:1, dfn:1, marquee:1 };
    var source = String(value || ""), result = "", cursor = 0;
    var tagPattern = /<\/?([A-Za-z][A-Za-z0-9]*)(?:\s+([^<>]*?))?\s*\/?>/g, match;
    function safeText(text) {
      return String(text).replace(/&(?!(?:#[0-9]+|#x[0-9a-f]+|[A-Za-z][A-Za-z0-9]+);)/gi, "&amp;").replace(/</g, "&lt;");
    }
    while ((match = tagPattern.exec(source))) {
      result += safeText(source.substring(cursor, match.index));
      var tag = match[1].toLowerCase(), closing = source.charAt(match.index + 1) === "/";
      if (allowed[tag] && (tag !== "a" || allowLinks)) {
        if (closing) { if (tag !== "img") result += "</" + tag + ">"; }
        else if (tag === "img") {
          var imageAttrs = match[2] || "", srcMatch = /(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(imageAttrs), altMatch = /(?:^|\s)alt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(imageAttrs);
          var imageSrc = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3] || "").replace(/&amp;/gi, "&") : "";
          var imageAlt = altMatch ? (altMatch[1] || altMatch[2] || altMatch[3] || "") : "";
          if (/^https?:\/\//i.test(imageSrc) && imageSrc.length <= 900) result += '<img src="' + imageSrc.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '" alt="' + safeText(imageAlt).replace(/"/g, "&quot;") + '" loading="lazy" referrerpolicy="no-referrer">';
        }
        else if (tag === "a") {
          var attrs = match[2] || "", hrefMatch = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
          var href = hrefMatch ? (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || "").replace(/&amp;/gi, "&") : "";
          var classMatch = /(?:^|\s)class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[2] || "");
          var classValue = classMatch ? (classMatch[1] || classMatch[2] || classMatch[3] || "") : "";
          var safeClasses = classValue.split(/\s+/).filter(function (name) { return /^(button|button-coral|button-outline|button-quiet|generated-action)$/.test(name); }).join(" ");
          result += safeHref(href) ? '<a href="' + href.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"' + (safeClasses ? ' class="' + safeClasses + '"' : "") + ' rel="noopener noreferrer">' : "<a>";
        } else result += "<" + tag + ">";
      }
      cursor = tagPattern.lastIndex;
    }
    result += safeText(source.substring(cursor));
    return result;
  }
  function elementSelector(target) {
    var parts = [], current = target;
    while (current && current !== document.documentElement) {
      if (!current.tagName) break;
      var tag = current.tagName.toLowerCase(), index = 1, sibling = current.previousElementSibling;
      while (sibling) {
        if (sibling.tagName && sibling.tagName.toLowerCase() === tag && !(sibling.getAttribute && sibling.getAttribute("data-overwrite-ui") === "true")) index++;
        sibling = sibling.previousElementSibling;
      }
      parts.unshift(tag + ":nth-of-type(" + index + ")");
      current = current.parentNode;
    }
    return "html > " + parts.join(" > ");
  }
  function findMain() { return document.querySelector("main"); }
  function select(selector) { try { return document.querySelector(selector); } catch (ignore) { return null; } }
  function mountDialog(dialog) {
    var scrollTop = typeof window.pageYOffset === "number" ? window.pageYOffset : 0;
    if (!scrollTop) scrollTop = (document.documentElement && document.documentElement.scrollTop) || (document.body && document.body.scrollTop) || 0;
    dialog.style.position = "absolute";
    dialog.style.top = String(Math.max(0, scrollTop)) + "px";
    dialog.style.left = "0";
    dialog.style.right = "0";
    dialog.style.bottom = "auto";
    dialog.style.zIndex = "1000001";
    dialog.style.minHeight = "100vh";
    if (document.body.firstChild) document.body.insertBefore(dialog, document.body.firstChild);
    else document.body.appendChild(dialog);
  }
  function showPanel(title, value, target, isAdd, isLink, currentHref) {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop");
    panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", title);
    card.appendChild(node("h2", "", title));
    var label = node("label", "kfics-overwrite-label", "Text or safe HTML (scripts and active code are blocked)");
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
      var rawText = String(field.value || "").replace(/^\s+|\s+$/g, "");
      var targetTag = target && target.tagName ? target.tagName.toLowerCase() : "";
      var text = sanitizeMarkup(rawText, !isLink && targetTag !== "button" && targetTag !== "a");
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
    card.appendChild(actions); panel.appendChild(card); mountDialog(panel);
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
    card.appendChild(actions); panel.appendChild(card); mountDialog(panel);
  }
  function makeBlockSelector() {
    return "#kfics-overwrite-block-" + String(new Date().getTime()) + String(Math.floor(Math.random() * 100000));
  }
  function promptAddText() {
    showPanel("Add text to this page", "", null, true);
  }
  function addBlock(selector, content, targetMain) {
    var id = selector.substring(1), existing = document.getElementById(id);
    if (existing) { existing.parentNode.removeChild(existing); }
    var main = targetMain || findMain();
    if (!main) return;
    var section = node("section", "kfics-overwrite-added"); section.id = id; section.setAttribute("data-overwrite-ui-content", "true");
    section.innerHTML = sanitizeMarkup(content, true); main.appendChild(section);
  }
  function saveEdit(selector, operation, content, target, saveButton) {
    if (saveButton) { saveButton.disabled = true; saveButton.textContent = "Saving…"; }
    tell("Saving change for everyone…");
    call("kfics_overwrite_save_page_edit", { p_path: pagePath, p_selector: selector, p_operation: operation, p_content: content }, function (error, result) {
      if (error || result !== true) {
        if (saveButton) { saveButton.disabled = false; saveButton.textContent = operation === "add" ? "Add text" : "Save for everyone"; }
        tell("Could not save: " + (error && error.message ? error.message : "The save service did not confirm the change."));
        return;
      }
      if (operation === "clear_page") applyClearPage();
      else if (operation === "helper_actions") { try { retryPageActions(JSON.parse(content), selector, 0); } catch (ignoreActions) {} }
      else if (operation === "add") addBlock(selector, content, findMain());
      else if (operation === "hide" && target) { target.hidden = true; target.style.display = "none"; hiddenItems.push({ selector: selector, label: String(target.textContent || "Page item").substring(0, 90) }); updateRestoreButton(); }
      else if (operation === "text" && target) { target.innerHTML = sanitizeMarkup(content, target.tagName.toLowerCase() !== "button" && target.tagName.toLowerCase() !== "a"); target.setAttribute("data-overwrite-edited", "true"); }
      else if (operation === "link" && target) { var linkData = JSON.parse(content); target.innerHTML = sanitizeMarkup(linkData.text, false); target.setAttribute("href", linkData.href); target.setAttribute("data-overwrite-edited", "true"); }
      closePanel(); tell(operation === "hide" ? "Hidden for everyone." : (operation === "clear_page" ? "This page's ordinary content was cleared for everyone. Use RESET to restore it." : "Saved for everyone."));
    });
  }
  function applyClearPage() {
    var root = document.body, protectedButtons = [], overlays = [], selectors = '[data-overwrite-menu="true"],[data-overwrite-reset-menu="true"]', found, dialogs, i;
    if (!root) return false;
    found = document.querySelectorAll(selectors);
    for (i = 0; i < found.length; i++) if (root === found[i] || (root.contains && root.contains(found[i]))) protectedButtons.push(found[i]);
    dialogs = root.querySelectorAll(".kfics-overwrite-backdrop[data-overwrite-ui='true']");
    for (i = 0; i < dialogs.length; i++) overlays.push(dialogs[i]);
    while (root.firstChild) root.removeChild(root.firstChild);
    for (i = 0; i < protectedButtons.length; i++) root.appendChild(protectedButtons[i]);
    for (i = 0; i < overlays.length; i++) root.appendChild(overlays[i]);
    if (!clearObserver && window.MutationObserver) {
      clearObserver = new window.MutationObserver(function () {
        var children = root.children, allowed, j;
        for (j = 0; j < children.length; j++) {
          allowed = children[j].getAttribute("data-overwrite-menu") === "true" || children[j].getAttribute("data-overwrite-reset-menu") === "true" || (children[j].classList && children[j].classList.contains("kfics-overwrite-backdrop") && children[j].getAttribute("data-overwrite-ui") === "true");
          if (!allowed) { applyClearPage(); return; }
        }
      });
      clearObserver.observe(root, { childList: true, subtree: true });
    }
    return true;
  }
  function applyHelperClearPage() {
    showConfirm("Delete all ordinary content on this page for every visitor? The [OVERWRITE] and [RESET] buttons will be preserved. Use RESET to undo this page-clear effect.", function () {
      saveEdit("__clear_page__", "clear_page", "", null, null);
    });
  }
  function safePageTarget(selector) {
    var target = select(selector), main = findMain(), protectedElements, i;
    if (!target || !main || target === main || mainOf(target) !== main || inToolbar(target)) return null;
    protectedElements = document.querySelectorAll('[data-overwrite-menu="true"],[data-overwrite-reset-menu="true"]');
    for (i = 0; i < protectedElements.length; i++) if (target === protectedElements[i] || (target.contains && target.contains(protectedElements[i]))) return null;
    return target;
  }
  function applyPageActions(actions, key) {
    var allowedStyle = { color:1, backgroundColor:1, fontSize:1, fontWeight:1, fontFamily:1, textAlign:1, borderRadius:1, padding:1, margin:1, display:1, width:1, maxWidth:1, minHeight:1, opacity:1 };
    if (!findMain() || !Array.isArray(actions)) return false;
    key = String(key || "current");
    var allDone = true;
    for (var i = 0; i < actions.length && i < 20; i++) {
      var action = actions[i], target;
      if (helperActionProgress[key + ":" + i]) continue;
      if (!action || typeof action.selector !== "string") continue;
      target = safePageTarget(action.selector);
      if (!target && action.op === "style" && action.selector === "main") target = findMain();
      if (action.op === "add_text") {
        if (!target && action.selector === "main") target = findMain();
        if (!target || (mainOf(target) !== findMain() && target !== findMain())) { allDone = false; continue; }
        var isImage = action.property === "image_before" || action.property === "image_after";
        var added = node(isImage ? "div" : "p", isImage ? "kfics-helper-added-image" : "kfics-helper-added-text", isImage ? "" : cleanText(action.text, 900));
        added.id = "kfics-helper-added-" + key.replace(/[^A-Za-z0-9_-]/g, "-") + "-" + i;
        added.setAttribute("data-helper-page-edit", "true");
        added.innerHTML = sanitizeMarkup(cleanText(action.text, 900), true);
        if (!document.getElementById(added.id)) {
          if (target === findMain()) {
            if (action.property === "image_after") target.appendChild(added);
            else if (target.firstChild) target.insertBefore(added, target.firstChild);
            else target.appendChild(added);
          } else if (target.parentNode) {
            if (action.property === "image_after") target.parentNode.insertBefore(added, target.nextSibling);
            else if (isImage) target.parentNode.insertBefore(added, target);
            else target.appendChild(added);
          } else { allDone = false; continue; }
        }
        helperActionProgress[key + ":" + i] = true;
      } else if (!target) { allDone = false; continue; }
      else if (action.op === "text") { target.innerHTML = sanitizeMarkup(cleanText(action.text, 900), true); helperActionProgress[key + ":" + i] = true; }
      else if (action.op === "hide") { target.hidden = true; target.style.display = "none"; helperActionProgress[key + ":" + i] = true; }
      else if (action.op === "remove") { if (target.parentNode) target.parentNode.removeChild(target); helperActionProgress[key + ":" + i] = true; }
      else if (action.op === "style" && allowedStyle[action.property] && !/url\s*\(|expression\s*\(|javascript:/i.test(String(action.value || ""))) { target.style[action.property] = String(action.value || "").substring(0, 160); helperActionProgress[key + ":" + i] = true; }
    }
    return allDone;
  }
  function retryPageActions(actions, key, attempt) {
    if (applyPageActions(actions, key) || attempt >= 40) return;
    window.setTimeout(function () { retryPageActions(actions, key, attempt + 1); }, 250);
  }
  function runHelperActions(actions) {
    showConfirm("Apply and save these page changes for everyone? The helper uses Kobo-compatible page edits, not a code snippet. [OVERWRITE] and [RESET] stay protected; RESET removes these saved changes.", function () {
      var marker = "__helper_actions__" + String(new Date().getTime()) + String(Math.floor(Math.random() * 100000));
      saveEdit(marker, "helper_actions", JSON.stringify(actions || []), null, null);
    });
  }
  function helperElementSelector(element, main) {
    var current = element, parts = [], tag, index, sibling, depth = 0;
    while (current && current !== main && depth < 4) {
      tag = current.tagName ? current.tagName.toLowerCase() : "";
      if (!/^[a-z][a-z0-9]*$/.test(tag)) return "";
      if (current.id && /^[A-Za-z0-9_-]{1,80}$/.test(current.id)) return "#" + current.id;
      index = 1; sibling = current.previousElementSibling;
      while (sibling) { if (sibling.tagName && sibling.tagName.toLowerCase() === tag) index++; sibling = sibling.previousElementSibling; }
      parts.unshift(tag + ":nth-of-type(" + index + ")");
      current = current.parentNode; depth++;
    }
    if (current !== main || !parts.length) return "";
    var selector = "main > " + parts.join(" > ");
    return selector.length <= 180 ? selector : "";
  }
  function helperPageContext() {
    var main = findMain(), items = [], candidates, i, element, parent, text, selector;
    if (!main || !main.querySelectorAll) return { path: String(window.location.pathname || "/"), elements: [] };
    candidates = main.querySelectorAll("h1,h2,h3,h4,p,a,button,li,section,article,details,summary");
    for (i = 0; i < candidates.length && items.length < 10; i++) {
      element = candidates[i]; parent = element; var excludedFromContext = false;
      while (parent && parent !== main) {
        var tagName = parent.tagName ? parent.tagName.toLowerCase() : "";
        if (tagName === "form" || tagName === "input" || tagName === "textarea" || tagName === "select" || (parent.getAttribute && (parent.getAttribute("contenteditable") === "true" || parent.getAttribute("data-overwrite-ui") === "true"))) { excludedFromContext = true; break; }
        parent = parent.parentNode;
      }
      if (excludedFromContext || element.hidden || (element.getAttribute && element.getAttribute("data-overwrite-ui") === "true")) continue;
      text = cleanText(String(element.textContent || "").replace(/\s+/g, " "), 80);
      selector = helperElementSelector(element, main);
      if (!text || !selector) continue;
      items.push({ selector: selector, tag: String(element.tagName || "").toLowerCase(), text: text });
    }
    return { path: String(window.location.pathname || "/").substring(0, 120), elements: items };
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
  function runHelperCreatePage(data, result) {
    var title = cleanText(data && data.page_title, 120);
    var slug = safeScopeId(data && data.page_slug);
    var content = sanitizeMarkup(data && data.page_content, true);
    if (!title || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || !content || content.length > 8000) {
      tell("The page preview was not safe to save. Ask the helper to prepare it again."); return;
    }
    showConfirm("Create the public page “" + title + "” for everyone? This saves a shareable URL. Nothing is saved until you confirm; use RESET on that page or the whole site to remove it.", function () {
      call("kfics_overwrite_create_generated_page", { p_slug: slug, p_title: title, p_content: content }, function (error, savedSlug) {
        if (error) { tell("Could not create the page: " + (error.message || "please try again.")); return; }
        if (Array.isArray(savedSlug)) savedSlug = savedSlug[0];
        if (savedSlug && typeof savedSlug === "object") savedSlug = savedSlug.kfics_overwrite_create_generated_page || savedSlug.slug;
        savedSlug = safeScopeId(savedSlug || slug);
        if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(savedSlug)) { tell("The page may have been saved, but its URL could not be confirmed. Check the page list before retrying."); return; }
        var pageUrl = "/generated?slug=" + encodeURIComponent(savedSlug);
        while (result.firstChild) result.removeChild(result.firstChild);
        result.appendChild(node("h3", "", "Page saved for everyone"));
        result.appendChild(node("p", "", "Share this Kobo-compatible URL: " + window.location.origin + pageUrl));
        var link = node("a", "button button-coral", "Open the new page"); link.href = pageUrl; result.appendChild(link);
      });
    });
  }
  function resetMessage(message, kind) {
    if (status) { tell(message); status.className = "kfics-overwrite-toolbar-status overwrite-notice " + (kind || ""); }
    else if (K && K.notice) K.notice(message, kind || "success");
  }
  function performEditReset(rpc, args, label) {
    closePanel();
    resetMessage("Resetting " + label + ", clearing helper-created page effects, and reversing Overwrite XP adjustments…", "");
    call(rpc, args, function (error, count) {
      if (error) { resetMessage("Could not reset: " + (error.message || "request failed"), "error"); return; }
      resetMessage("Reset complete (" + String(count || 0) + " saved page edit(s), including helper-created clears). Transient helper input was cleared. All Overwrite XP adjustments were reversed exactly once. Reloading…", "success");
      window.setTimeout(function () { window.location.reload(); }, 900);
    });
  }
  function startUltimateReset(step) {
    var phrases = [
      "RESET ALL K-FICS",
      "DELETE STORIES, CHAPTERS, AND USER CONTENT",
      "DELETE ALL ACCOUNTS INCLUDING MINE",
      "I UNDERSTAND THIS CANNOT BE UNDONE",
      "PERMANENTLY RESET K-FICS"
    ];
    var explanations = [
      "This starts a permanent wipe of K-fics application data, uploaded media, and every account.",
      "Stories, chapters, comments, messages, profiles, settings, social data, and other app records will be cleared.",
      "Every account will be removed, including the unique non-Creator account holding the Overwrite soul. All sessions will be invalidated.",
      "This cannot be undone. The site schema and required default settings will remain so new accounts can be created.",
      "Final confirmation. The database will be wiped and you will be signed out when the reset completes."
    ];
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop"); panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel kfics-reset-ultimate");
    card.setAttribute("role", "alertdialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", "Ultimate reset confirmation " + step + " of 5");
    card.appendChild(node("h2", "", "ULTIMATE RESET — CONFIRMATION " + step + " OF 5"));
    card.appendChild(node("p", "", explanations[step - 1]));
    var label = node("label", "kfics-overwrite-label", "Type exactly: " + phrases[step - 1]);
    var field = node("input", "kfics-overwrite-link-input"); field.type = "text"; field.autocomplete = "off"; field.spellcheck = false; field.maxLength = 80;
    label.appendChild(field); card.appendChild(label);
    var actions = node("div", "kfics-overwrite-actions");
    actions.appendChild(button("Cancel ultimate reset", "button button-outline", closePanel));
    var next = button(step === 5 ? "PERMANENTLY RESET EVERYTHING" : "Confirm and continue", "button button-coral kfics-overwrite-danger", function () {
      next.disabled = true; next.textContent = "Verifying…";
      call("kfics_overwrite_ultimate_reset_step", { p_step: step, p_phrase: String(field.value || "") }, function (error, result) {
        if (error || result !== true) {
          closePanel(); resetMessage("Ultimate reset stopped: " + (error && error.message ? error.message : "the server did not confirm this step."), "error"); return;
        }
        if (step < 5) startUltimateReset(step + 1);
        else {
          closePanel();
          try { window.localStorage.removeItem("kfics.session"); } catch (ignoreSession) {}
          try { window.sessionStorage.clear(); } catch (ignoreStorage) {}
          resetMessage("Ultimate reset complete. All accounts, including yours, were deleted. Signing out…", "success");
          window.setTimeout(function () { window.location.replace("/"); }, 500);
        }
      });
    });
    actions.appendChild(next); card.appendChild(actions); panel.appendChild(card); mountDialog(panel); field.focus();
  }
  function resetAllEdits(isSoulHolder) {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop"); panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel"); card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", "Choose reset scope");
    card.appendChild(node("h2", "", "[RESET] — Choose a reset scope"));
    card.appendChild(node("p", "", "RESET removes saved Overwrite edits and helper-created page clears. It also closes and clears the helper's temporary input/result state, and reverses every XP adjustment made through Overwrite exactly once. XP earned from publishing and owner adjustments are not affected."));
    var actions = node("div", "kfics-overwrite-actions");
    actions.appendChild(button("This page only", "button button-outline", function () {
      closePanel(); showConfirm("Reset Overwrite edits on this page only? This also reverses all Overwrite XP adjustments across the site exactly once. This cannot be undone.", function () {
        performEditReset("kfics_overwrite_reset_current_page_edits", { p_path: pagePath }, "this page");
      });
    }));
    actions.appendChild(button("Whole website", "button button-outline", function () {
      closePanel(); showConfirm("Reset all saved Overwrite page edits across the website? This also reverses all Overwrite XP adjustments across the site exactly once. Stories and other app data remain. This cannot be undone.", function () {
        performEditReset("kfics_overwrite_reset_page_edits", {}, "all site Overwrite edits");
      });
    }));
    if (isSoulHolder === true) actions.appendChild(button("ULTIMATE RESET — all data and accounts", "button button-coral kfics-overwrite-danger", function () {
      closePanel(); startUltimateReset(1);
    }));
    actions.appendChild(button("Cancel", "button button-outline", closePanel));
    card.appendChild(actions); panel.appendChild(card); mountDialog(panel);
  }
  function openHelper() {
    if (panel && panel.parentNode) panel.parentNode.removeChild(panel);
    panel = node("div", "kfics-overwrite-backdrop"); panel.setAttribute("data-overwrite-ui", "true");
    var card = node("section", "kfics-overwrite-panel kfics-helper-panel");
    card.setAttribute("role", "dialog"); card.setAttribute("aria-modal", "true"); card.setAttribute("aria-label", "AI action and code helper");
    card.appendChild(node("h2", "", "[AI HELPER] — Describe what you want"));
    card.appendChild(node("p", "", "Describe a change to this page, ask for an openly licensed image, or ask to create a new shareable page. After you confirm, edits are saved for everyone using Kobo-compatible page operations. Image searches use Openverse and include creator/license credit; the search term is sent to Openverse and embedded images load from their image host. New pages are public. Form values are excluded from the page outline sent to the AI. RESET removes saved edits/pages; [OVERWRITE] and [RESET] are protected."));
    var label = node("label", "kfics-overwrite-label", "Your request");
    var field = node("textarea", "kfics-overwrite-textarea"); field.maxLength = 1200; field.placeholder = "Example: Make the page title larger, hide the footer, or add 50 XP to @username"; field.setAttribute("aria-label", "Describe what you want the AI helper to do");
    label.appendChild(field); card.appendChild(label);
    var result = node("section", "kfics-helper-result"); result.setAttribute("aria-live", "polite"); result.hidden = true; card.appendChild(result);
    var actions = node("div", "kfics-overwrite-actions");
    var cancel = button("Close", "button button-outline", closePanel);
    var run = button("Ask the AI helper", "button button-coral", function () {
      var requestText = String(field.value || "").trim(), session = K && K.getSession ? K.getSession() : null;
      if (!requestText) { result.hidden = false; result.textContent = "Describe what you want first."; return; }
      if (!session || !session.access_token) { result.hidden = false; result.textContent = "Your sign-in has expired. Sign in again, then reopen the helper."; return; }
      run.disabled = true; run.textContent = "Asking helper…"; result.hidden = false; result.textContent = "Checking access and preparing a response…";
      var xhr = new XMLHttpRequest(), completed = false;
      function finishError(message) {
        if (completed) return;
        completed = true; result.textContent = message || "The helper could not prepare a preview. Please try again.";
        run.disabled = false; run.textContent = "Ask the AI helper";
      }
      xhr.open("POST", "/api/overwrite-helper", true);
      xhr.setRequestHeader("Content-Type", "application/json");
      xhr.setRequestHeader("Authorization", "Bearer " + session.access_token);
      xhr.onreadystatechange = function () {
        if (xhr.readyState !== 4 || completed) return;
        var body = null;
        try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (ignore) {}
        if (xhr.status < 200 || xhr.status >= 300 || !body) { finishError(body && body.error ? body.error : "The helper could not prepare a preview. Check your connection and try again."); return; }
        completed = true;
        while (result.firstChild) result.removeChild(result.firstChild);
        result.appendChild(node("h3", "", String(body.title || "Helper response")));
        result.appendChild(node("p", "", String(body.summary || "")));
        if (body.steps && body.steps.length) {
          var list = node("ol", "");
          for (var i = 0; i < body.steps.length; i++) list.appendChild(node("li", "", String(body.steps[i])));
          result.appendChild(list);
        }
        if (body.kind === "clear_page") result.appendChild(button("Clear this page for everyone…", "button button-coral kfics-overwrite-danger", applyHelperClearPage));
        if (body.kind === "page_actions" && body.actions && body.actions.length) {
          for (var imageIndex = 0; imageIndex < body.actions.length; imageIndex++) {
            var imageAction = body.actions[imageIndex];
            if (imageAction && (imageAction.property === "image_before" || imageAction.property === "image_after")) {
              var imagePreview = node("div", "kfics-helper-page-preview");
              imagePreview.innerHTML = sanitizeMarkup(imageAction.text, true);
              result.appendChild(imagePreview);
            }
          }
          result.appendChild(node("p", "", "These are ready to be saved as real page edits for everyone. Nothing changes until you confirm."));
          result.appendChild(button("Apply and save changes for everyone…", "button button-coral kfics-overwrite-danger", function () { runHelperActions(body.actions); }));
        }
        if (body.kind === "create_page" && body.page_title && body.page_slug && body.page_content) {
          result.appendChild(node("h3", "", "Page preview: " + String(body.page_title)));
          var pagePreview = node("div", "kfics-helper-page-preview");
          pagePreview.innerHTML = sanitizeMarkup(body.page_content, true);
          result.appendChild(pagePreview);
          result.appendChild(node("p", "", "Nothing is saved yet. The new URL will be public and can be shared."));
          result.appendChild(button("Create and save this new page…", "button button-coral", function () { runHelperCreatePage(body, result); }));
        }
        if (body.warning) result.appendChild(node("p", "kfics-helper-warning", String(body.warning)));
        if (body.code && body.kind === "code_request") {
          result.appendChild(node("h3", "", "Code suggestion — not executed"));
          var code = node("pre", "kfics-helper-code"); code.appendChild(node("code", "", String(body.code))); result.appendChild(code);
          result.appendChild(node("p", "", "This is only an example. The helper applies page changes through its saved edit controls when you ask for a website change."));
        }
        run.disabled = false; run.textContent = "Ask the AI helper";
      };
      xhr.onerror = function () { finishError("The helper could not connect. Check your connection and try again."); };
      xhr.ontimeout = function () { finishError("The helper took too long to respond. Please try again."); };
      try { xhr.timeout = 60000; xhr.send(JSON.stringify({ request: requestText, page_context: helperPageContext() })); }
      catch (error) { finishError("The helper request could not start. Please reload and try again."); }
    });
    actions.appendChild(cancel); actions.appendChild(run); card.appendChild(actions); panel.appendChild(card); mountDialog(panel); field.focus();
  }
  function applyEdits() {
    if (editsRequested) return;
    editsRequested = true;
    call("kfics_overwrite_read_page_edits", { p_path: pagePath }, function (error, rows) {
      if (error) { if (status) tell("Could not load page edits: " + error.message); return; }
      var pending = rows || [], attempts = 0;
      hiddenItems = [];
      function applyPending() {
        var clearPage = false;
        for (var ci = 0; ci < pending.length; ci++) if (pending[ci].operation === "clear_page" && pending[ci].selector === "__clear_page__") { clearPage = true; break; }
        if (clearPage) {
          if (!applyClearPage() && attempts++ < 40) { window.setTimeout(applyPending, 250); return; }
          updateRestoreButton();
          return;
        }
        var next = [];
        for (var i = 0; i < pending.length; i++) {
          var row = pending[i];
          if (row.operation === "generated_page") continue;
          if (row.operation === "helper_actions" && /^__helper_actions__[A-Za-z0-9-]+$/.test(row.selector)) {
            try { if (applyPageActions(JSON.parse(row.content), row.selector)) continue; } catch (ignoreStoredActions) {}
            next.push(row);
          } else if (row.operation === "add" && /^#kfics-overwrite-block-[A-Za-z0-9-]+$/.test(row.selector)) {
            var mainForAdd = findMain();
            if (mainForAdd) addBlock(row.selector, row.content, mainForAdd); else next.push(row);
          } else {
            var target = select(row.selector), main = target && mainOf(target);
            if (!target || target === document.body || inToolbar(target)) { next.push(row); continue; }
            if (row.operation === "text") { target.innerHTML = sanitizeMarkup(row.content, target.tagName.toLowerCase() !== "button" && target.tagName.toLowerCase() !== "a"); target.setAttribute("data-overwrite-edited", "true"); }
            else if (row.operation === "link") {
              try {
                var linkData = JSON.parse(row.content);
                if (target.tagName && target.tagName.toLowerCase() === "a" && safeHref(linkData.href)) {
                  target.innerHTML = sanitizeMarkup(linkData.text, false); target.setAttribute("href", linkData.href); target.setAttribute("data-overwrite-edited", "true");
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
  function startPress(target, isTouch) {
    if (pressTimer) window.clearTimeout(pressTimer);
    pressTarget = linkTarget(target) || buttonTarget(target) || textTarget(target);
    if (!pressTarget) return;
    pressTimer = window.setTimeout(function () {
      pressTimer = null;
      if (pressTarget && !inToolbar(pressTarget)) {
        if (isTouch) return;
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
    if (!sessionMode() || inToolbar(event.target)) return false;
    var main = mainOf(event.target);
    if (!main || excluded(event.target, main)) return false;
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
      return true;
    }
    return false;
  }
  function onTouchEnd(event) {
    var link, button, target;
    if (!sessionMode() || inToolbar(event.target) || touchMoved) { endPress(); return; }
    link = linkTarget(event.target); button = buttonTarget(event.target); target = link || button || textTarget(event.target);
    if (target) {
      if (event.preventDefault) event.preventDefault();
      if (event.stopPropagation) event.stopPropagation();
      if (link) {
        showPanel("Edit link text and destination", link.textContent, link, false, true, link.getAttribute("href") || "");
      } else if (button) showPanel("Edit button text", button.textContent, button, false, false);
      else showPanel("Edit page text", target.textContent, target, false, false);
      suppressNextClick = true;
      window.setTimeout(function () { suppressNextClick = false; }, 1200);
    } else if (!target && onBlankTap(event)) {
      suppressNextClick = true;
      window.setTimeout(function () { suppressNextClick = false; }, 1200);
    }
    endPress();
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
    var help = node("span", "kfics-overwrite-toolbar-help", "Tap text, links or buttons to edit; tap a blank area or Add text to add. Safe HTML formatting is supported.");
    status = node("span", "kfics-overwrite-toolbar-status", "Changes apply to everyone."); status.setAttribute("role", "status");
    var actions = node("div", "kfics-overwrite-toolbar-actions");
    actions.appendChild(button("Add text", "button button-coral", promptAddText));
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
    document.addEventListener("touchstart", function (event) { touchMoved = false; startPress(event.target, true); }, true);
    document.addEventListener("touchend", onTouchEnd, true);
    document.addEventListener("touchmove", function () { touchMoved = true; endPress(); }, true); document.addEventListener("touchcancel", endPress, true);
    document.addEventListener("mousedown", function (event) { if (event.button === 0) startPress(event.target); }, true);
    document.addEventListener("mouseup", endPress, true); document.addEventListener("mouseleave", endPress, true);
    document.addEventListener("contextmenu", onContextMenu, true); document.addEventListener("click", onEditorClick, true);
  }
  window.KficsOverwriteVisual = { version: "20261212-reset-draft-v1", start: start, resetAll: resetAllEdits, openHelper: openHelper };
  applyEdits();
}(window, document));
