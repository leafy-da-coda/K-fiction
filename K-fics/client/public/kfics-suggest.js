(function () {
  "use strict";
  var K = window.KFICS;
  if (!K || !document.querySelector("[data-suggest-page]")) return;
  var $ = function (s) { return document.querySelector(s); };
  var STATUS = { "new": "Received", reviewed: "Reviewed", planned: "Planned", done: "Done", declined: "Not planned" };
  var CAT = { feature: "Feature idea", bug: "Something’s broken", stories: "Stories & content", other: "Something else" };
  function show(el, on) { if (el) el.style.display = on ? "" : "none"; }
  function day(v) { return String(v || "").slice(0, 10); }

  function loadMine(session) {
    var list = $("[data-suggest-list]");
    K.request("/rest/v1/suggestions?select=id,category,message,status,created_at&user_id=eq." + encodeURIComponent(session.user.id) + "&order=created_at.desc&limit=20", "GET", null, null, function (error, rows) {
      if (error) { list.textContent = /does not exist|schema cache|could not find/i.test(error.message) ? "The suggestion box isn’t set up yet." : error.message; show($("[data-suggest-mine]"), true); return; }
      var html = "", i, r;
      rows = rows || [];
      for (i = 0; i < rows.length; i++) {
        r = rows[i];
        html += '<div class="suggest-item"><span class="tag">' + K.esc(STATUS[r.status] || r.status) + '</span> <strong>' + K.esc(CAT[r.category] || r.category) + '</strong><small>Sent ' + day(r.created_at) + '</small><div class="suggest-msg">' + K.esc(r.message) + "</div></div>";
      }
      list.innerHTML = html || "<p>You haven’t sent any suggestions yet.</p>";
      show($("[data-suggest-mine]"), true);
    });
  }
  function wireForm(session) {
    var form = $("[data-suggest-form]"), counter = $("[data-suggest-count]"), submit = form.querySelector('button[type="submit"]');
    show($("[data-suggest-formwrap]"), true);
    function count() { counter.textContent = String(form.elements.message.value.length); }
    form.elements.message.oninput = count; count();
    form.onsubmit = function (event) {
      event.preventDefault();
      var message = String(form.elements.message.value || "").replace(/^\s+|\s+$/g, "");
      if (message.length < 10) { K.notice("Please write at least 10 characters.", "error"); return; }
      submit.disabled = true;
      K.request("/rest/v1/rpc/submit_suggestion", "POST", { p_category: form.elements.category.value, p_message: message }, null, function (error) {
        submit.disabled = false;
        if (error) { K.notice(error.message, "error"); return; }
        form.elements.message.value = ""; count();
        K.notice("Thank you! Your suggestion has been sent.", "message");
        loadMine(session);
      });
    };
  }

  if (!K.configured()) { K.notice("The suggestion box is unavailable right now.", "error"); return; }
  var session = K.getSession();
  if (!session || !session.user) { show($("[data-suggest-signin]"), true); return; }
  wireForm(session); loadMine(session);
}());
