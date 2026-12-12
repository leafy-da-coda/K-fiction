(function () {
  "use strict";
  var palette = {
    "#8b3f31": true, "#315d78": true, "#42664a": true, "#694477": true,
    "#8a5a17": true, "#8a4261": true, "#3e5960": true, "#333333": true
  };
  window.KficsNameColors = {
    apply: function (element, value) {
      if (!element || !element.style) return;
      var color = String(value || "").toLowerCase();
      element.style.color = palette[color] ? color : "";
    }
  };
})();
