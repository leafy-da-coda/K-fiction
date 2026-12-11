(function () {
  "use strict";
  var entryKey = "kfics.soul.entry";
  var returnKey = "kfics.soul.signin-return";
  var hasEntry = false;
  try {
    hasEntry = window.sessionStorage.getItem(entryKey) === "xgaster" || window.sessionStorage.getItem(returnKey) === "1";
    window.sessionStorage.removeItem(entryKey);
    window.sessionStorage.removeItem(returnKey);
  } catch (ignoreStorage) {}
  if (!hasEntry) {
    window.location.replace("/");
    return;
  }
  document.body.className += " soul-entry-ok";

  var button = document.getElementById("soul-heart-button");
  var status = document.getElementById("soul-status");
  var signIn = document.getElementById("soul-signin");
  var blackout = document.getElementById("soul-blackout");
  var api = window.KFICS;

  function showSignedOutState() {
    if (status) status.textContent = "Sign in first. Then return here and touch the soul.";
    if (signIn) signIn.hidden = false;
  }
  function goToSignIn(event) {
    try { window.sessionStorage.setItem(returnKey, "1"); } catch (ignoreStorage) {}
    if (event) event.preventDefault();
    window.location.href = "/account?returnTo=%2Fsoul";
  }
  if (signIn) signIn.onclick = goToSignIn;

  function finishAtHome() { window.location.replace("/"); }
  function startBlackout() {
    if (!api || !api.request || !api.configured || !api.configured()) {
      if (status) status.textContent = "The soul can't answer right now. Please try again later.";
      return;
    }
    if (button) button.disabled = true;
    if (blackout) {
      blackout.hidden = false;
      blackout.setAttribute("aria-hidden", "false");
    }
    var completed = false;
    var fallback = window.setTimeout(function () {
      if (completed) return;
      completed = true;
      finishAtHome();
    }, 12000);
    function claimed() {
      if (completed) return;
      completed = true;
      window.clearTimeout(fallback);
      window.setTimeout(finishAtHome, 850);
    }
    api.request("/rest/v1/rpc/kfics_claim_overwrite", "POST", {}, null, function () { claimed(); });
  }

  if (!api || !api.getSession || !api.getSession()) {
    showSignedOutState();
    if (button) button.onclick = goToSignIn;
    return;
  }
  if (button) button.onclick = startBlackout;
}());
