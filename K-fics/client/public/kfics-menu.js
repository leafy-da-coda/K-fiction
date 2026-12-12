(function () {
  "use strict";

  function initialize(nav) {
    var button = nav.querySelector("[data-nav-more]");
    var panel = nav.querySelector("[data-nav-more-panel]");
    if (!button || !panel) return;

    function setOpen(open) {
      panel.style.display = open ? "block" : "none";
      button.setAttribute("aria-expanded", open ? "true" : "false");
    }

    button.setAttribute("aria-controls", panel.id);
    button.className = "nav-more-toggle" + (panel.querySelector("a.current") ? " has-current" : "");
    button.onclick = function () {
      setOpen(button.getAttribute("aria-expanded") !== "true");
    };
    nav.onkeydown = function (event) {
      var code = event && (event.keyCode || event.which);
      if (event && (event.key === "Escape" || code === 27) && button.getAttribute("aria-expanded") === "true") {
        if (event.preventDefault) event.preventDefault();
        setOpen(false);
        button.focus();
      }
    };

    setOpen(false);
    button.style.display = "inline-block";
  }

  var navs = document.querySelectorAll("[data-site-nav]"), i;
  for (i = 0; i < navs.length; i++) initialize(navs[i]);
}());
