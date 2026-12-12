/* Public renderer for confirmed, RESETtable K-fics helper pages. */
(function (window, document) {
  "use strict";
  var titleNode = document.querySelector("[data-generated-title]");
  var statusNode = document.querySelector("[data-generated-status]");
  var contentNode = document.querySelector("[data-generated-content]");
  var shareNode = document.querySelector("[data-generated-share]");

  function text(value, max) { return typeof value === "string" ? value.substring(0, max) : ""; }
  function safeHref(value) {
    var href = String(value || "").replace(/^\s+|\s+$/g, "");
    return /^https:\/\//i.test(href) || /^\/(?!\/)/.test(href) || /^#[A-Za-z0-9_.:-]*$/.test(href);
  }
  function sanitizeMarkup(value) {
    var allowed = { a:1, img:1, p:1, div:1, span:1, strong:1, b:1, em:1, i:1, u:1, s:1, del:1, ins:1, mark:1, small:1, sub:1, sup:1, br:1, hr:1, pre:1, code:1, kbd:1, samp:1, var:1, blockquote:1, q:1, cite:1, abbr:1, address:1, ul:1, ol:1, li:1, dl:1, dt:1, dd:1, h1:1, h2:1, h3:1, h4:1, h5:1, h6:1, figure:1, figcaption:1, table:1, caption:1, colgroup:1, col:1, thead:1, tbody:1, tfoot:1, tr:1, th:1, td:1, details:1, summary:1, time:1, dfn:1, marquee:1 };
    var source = String(value || "").substring(0, 8000), result = "", cursor = 0;
    var pattern = /<\/?([A-Za-z][A-Za-z0-9]*)(?:\s+([^<>]*?))?\s*\/?>/g, match;
    function safeText(value) {
      return String(value).replace(/&(?!(?:#[0-9]+|#x[0-9a-f]+|[A-Za-z][A-Za-z0-9]+);)/gi, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    }
    while ((match = pattern.exec(source))) {
      result += safeText(source.substring(cursor, match.index));
      var tag = match[1].toLowerCase(), closing = source.charAt(match.index + 1) === "/";
      if (allowed[tag]) {
        if (closing) { if (tag !== "img") result += "</" + tag + ">"; }
        else if (tag === "img") {
          var attrs = match[2] || "";
          var srcMatch = /(?:^|\s)src\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
          var altMatch = /(?:^|\s)alt\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(attrs);
          var src = srcMatch ? (srcMatch[1] || srcMatch[2] || srcMatch[3] || "").replace(/&amp;/gi, "&") : "";
          var alt = altMatch ? (altMatch[1] || altMatch[2] || altMatch[3] || "") : "";
          if (/^https:\/\//i.test(src) && src.length <= 900) result += '<img src="' + src.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '" alt="' + safeText(alt).replace(/"/g, "&quot;") + '" loading="lazy" referrerpolicy="no-referrer">';
        } else if (tag === "a") {
          var hrefMatch = /(?:^|\s)href\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[2] || "");
          var href = hrefMatch ? (hrefMatch[1] || hrefMatch[2] || hrefMatch[3] || "").replace(/&amp;/gi, "&") : "";
          var classMatch = /(?:^|\s)class\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(match[2] || "");
          var classValue = classMatch ? (classMatch[1] || classMatch[2] || classMatch[3] || "") : "";
          var safeClasses = classValue.split(/\s+/).filter(function (name) { return /^(button|button-coral|button-outline|button-quiet|generated-action)$/.test(name); }).join(" ");
          result += safeHref(href) ? '<a href="' + href.replace(/&/g, "&amp;").replace(/"/g, "&quot;") + '"' + (safeClasses ? ' class="' + safeClasses + '"' : "") + ' rel="noopener noreferrer">' : "<a>";
        } else result += "<" + tag + ">";
      }
      cursor = pattern.lastIndex;
    }
    result += safeText(source.substring(cursor));
    return result;
  }
  function showError(message) {
    if (titleNode) titleNode.textContent = "Shared page unavailable";
    if (statusNode) statusNode.textContent = message;
    if (contentNode) contentNode.textContent = "This page may not exist, or it may have been removed with RESET.";
    if (shareNode) shareNode.textContent = "";
  }
  function load(attempt) {
    var api = window.KFICS;
    if (!api || !api.request) {
      if (attempt < 40) { window.setTimeout(function () { load(attempt + 1); }, 100); return; }
      showError("K-fics could not connect. Reload and try again."); return;
    }
    api.request("/rest/v1/rpc/kfics_overwrite_read_page_edits", "POST", { p_path: "/generated/page/" + slug }, null, function (error, rows) {
      if (error || !rows || !rows.length) { showError("This shared page could not be found."); return; }
      var record = null;
      for (var i = 0; i < rows.length; i++) if (rows[i] && rows[i].operation === "generated_page" && rows[i].selector === "__generated_page__") { record = rows[i]; break; }
      if (!record) { showError("This shared page could not be found."); return; }
      var page;
      try { page = JSON.parse(record.content || "{}"); } catch (ignore) { showError("This shared page could not be read safely."); return; }
      var title = text(page.title, 120).trim();
      var markup = text(page.content, 8000);
      if (!title || !markup) { showError("This shared page is incomplete."); return; }
      if (titleNode) titleNode.textContent = title;
      if (statusNode) statusNode.textContent = "A page shared with the K-fics community.";
      if (contentNode) contentNode.innerHTML = sanitizeMarkup(markup);
      document.title = title + " — K-fics";
      var origin = window.location.origin || (window.location.protocol + "//" + window.location.host);
      if (shareNode) shareNode.textContent = "Share this page: " + origin + "/generated?slug=" + encodeURIComponent(slug);
    });
  }

  var match = /[?&]slug=([^&]*)/.exec(String(window.location.search || ""));
  var slug = "";
  try { slug = match ? decodeURIComponent(match[1].replace(/\+/g, " ")) : ""; } catch (ignoreSlug) {}
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug)) showError("The shared page URL is invalid.");
  else load(0);
}(window, document));
