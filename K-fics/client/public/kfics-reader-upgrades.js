(function () {
  "use strict";
  var root = document.querySelector("[data-reader-page]"), tools = window.KficsBookTools;
  if (!root || !tools) return;
  var controls = document.querySelector("[data-reader-enhancements]"), themeLabel = document.querySelector("[data-reader-theme-control]"), spacingLabel = document.querySelector("[data-reader-spacing-control]");
  var themeSelect = document.querySelector("[data-reader-theme-select]"), spacingSelect = document.querySelector("[data-reader-spacing-select]");
  var session = window.KFICS && window.KFICS.getSession ? window.KFICS.getSession() : null;
  var userKey = session && session.user && session.user.id ? String(session.user.id) : "guest";
  function storageKey(type) { return "kfics.reader." + type + "." + userKey; }
  function readChoice(type, fallback) { try { return window.localStorage.getItem(storageKey(type)) || fallback; } catch (ignore) { return fallback; } }
  function saveChoice(type, value) { try { window.localStorage.setItem(storageKey(type), value); } catch (ignore) {} }
  function setTheme(value) {
    if (["paper", "sepia", "night"].indexOf(value) < 0) value = "paper";
    root.setAttribute("data-reader-theme", value);
    if (themeSelect) themeSelect.value = value;
    saveChoice("theme", value);
  }
  function setSpacing(value) {
    if (["standard", "roomy", "large"].indexOf(value) < 0) value = "standard";
    root.setAttribute("data-reader-spacing", value);
    if (spacingSelect) spacingSelect.value = value;
    saveChoice("spacing", value);
  }
  if (themeSelect) themeSelect.addEventListener("change", function () { setTheme(themeSelect.value); });
  if (spacingSelect) spacingSelect.addEventListener("change", function () { setSpacing(spacingSelect.value); });
  Promise.all([
    tools.rpc("kfics_has_upgrade", { p_upgrade_key: "reader_themes" }).catch(function () { return false; }),
    tools.rpc("kfics_has_upgrade", { p_upgrade_key: "reader_spacing" }).catch(function () { return false; })
  ]).then(function (owned) {
    if (owned[0]) {
      themeLabel.hidden = false;
      themeSelect.hidden = false;
      setTheme(readChoice("theme", "paper"));
    }
    if (owned[1]) {
      spacingLabel.hidden = false;
      spacingSelect.hidden = false;
      setSpacing(readChoice("spacing", "standard"));
    }
    controls.hidden = !(owned[0] || owned[1]);
  });
})();
