(function () {
  "use strict";
  if (window.__KFICS_CLOCK__) return;
  var api = window.KFICS;
  if (!api || typeof api.request !== "function" || !document.body) return;
  api.request("/rest/v1/rpc/kfics_has_upgrade", "POST", { p_upgrade_key: "clock" }, null, function (error, owned) {
    if (error || owned !== true || window.__KFICS_CLOCK__) return;
    window.__KFICS_CLOCK__ = true;
    var wrap = document.createElement("div"), label = document.createElement("span"), output = document.createElement("time");
    wrap.id = "kfics-local-clock";
    wrap.setAttribute("role", "group");
    wrap.setAttribute("aria-label", "Local clock");
    label.className = "kfics-clock-label";
    label.textContent = "Local time";
    output.className = "kfics-clock-time";
    output.setAttribute("aria-live", "off");
    wrap.appendChild(label);
    wrap.appendChild(output);
    document.body.appendChild(wrap);
    function tick() {
      var now = new Date(), text;
      try { text = new Intl.DateTimeFormat(undefined, { hour: "numeric", minute: "2-digit" }).format(now); }
      catch (ignore) { text = now.toLocaleTimeString(); }
      output.dateTime = now.toISOString();
      output.textContent = text;
      window.setTimeout(tick, 60000);
    }
    tick();
  });
})();
