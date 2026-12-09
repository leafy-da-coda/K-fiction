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
  function loadCommunity(session) {
    var list = $("[data-community-list]");
    K.request("/rest/v1/rpc/community_suggestions", "POST", { p_limit: 100, p_offset: 0 }, null, function (error, rows) {
      if (error) {
        list.textContent = /does not exist|schema cache|could not find/i.test(error.message) ? "The community board isn’t set up yet. Ask an admin to run the updated suggestions.sql." : error.message;
        show($("[data-suggest-community]"), true);
        return;
      }
      var html = "", i, r, myVote, likes, dislikes, id, voteControls;
      rows = rows || [];
      for (i = 0; i < rows.length; i++) {
        r = rows[i]; id = Number(r.id); myVote = r.my_vote || "";
        likes = Number(r.likes) || 0; dislikes = Number(r.dislikes) || 0;
        voteControls = myVote === "own" ? '<div class="suggest-votes"><span class="suggest-own-label">Your suggestion · Like (' + likes + ') · Dislike (' + dislikes + ')</span></div>' :
          '<div class="suggest-votes"><button type="button" class="suggest-vote" data-community-vote="like" data-suggestion-id="' + id + '" aria-pressed="' + (myVote === "like" ? "true" : "false") + '">Like (' + likes + ')</button>' +
          '<button type="button" class="suggest-vote" data-community-vote="dislike" data-suggestion-id="' + id + '" aria-pressed="' + (myVote === "dislike" ? "true" : "false") + '">Dislike (' + dislikes + ')</button></div>';
        html += '<article class="suggest-item community-suggest-item"><span class="tag">' + K.esc(STATUS[r.status] || r.status) + '</span> <strong>' + K.esc(CAT[r.category] || r.category) + '</strong><small>Sent ' + day(r.created_at) + '</small><div class="suggest-msg">' + K.esc(r.message) + '</div>' +
          voteControls + '</article>';
      }
      list.innerHTML = html || "<p>No community suggestions yet.</p>";
      show($("[data-suggest-community]"), true);
      var buttons = list.querySelectorAll("[data-community-vote]"), j;
      for (j = 0; j < buttons.length; j++) buttons[j].onclick = function () {
        var button = this, id = button.getAttribute("data-suggestion-id"), vote = button.getAttribute("aria-pressed") === "true" ? null : button.getAttribute("data-community-vote");
        var sameSuggestion = list.querySelectorAll('[data-suggestion-id="' + id + '"]'), k;
        for (k = 0; k < sameSuggestion.length; k++) sameSuggestion[k].disabled = true;
        K.request("/rest/v1/rpc/vote_suggestion", "POST", { p_id: Number(id), p_vote: vote }, null, function (voteError) {
          if (voteError) K.notice(voteError.message, "error");
          loadCommunity(session);
        });
      };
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
        loadMine(session); loadCommunity(session);
      });
    };
  }

  var page = $("[data-suggest-page]");
  if (!K.configured()) { K.notice("The suggestion box is unavailable right now.", "error"); return; }
  K.gateFeaturePage(page, "suggestions", function () {
    var session = K.getSession();
    if (!session || !session.user) { show($("[data-suggest-signin]"), true); return; }
    wireForm(session); loadMine(session); loadCommunity(session);
  });
}());
