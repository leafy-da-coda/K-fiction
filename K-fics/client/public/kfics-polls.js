(function (window, document) {
  "use strict";
  function el(tag, text, cls) { var node = document.createElement(tag); if (text != null) node.textContent = text; if (cls) node.className = cls; return node; }
  function rpc(name, args, done) {
    var K = window.KFICS;
    if (!K || !K.request) { done(new Error("The poll service is unavailable.")); return; }
    K.request("/rest/v1/rpc/" + name, "POST", args, null, done);
  }
  function editor() {
    var root = document.querySelector("[data-poll-editor]"); if (!root) return;
    var form = root.querySelector("[data-poll-form]"), optionsBox = root.querySelector("[data-poll-options]"), message = root.querySelector("[data-poll-editor-message]"), save = root.querySelector("[data-poll-save]"), publish = root.querySelector("[data-poll-publish]"), K = window.KFICS;
    var session = K && K.getSession && K.getSession(), storyId = "", saved = false;
    if (!session || !session.user) { message.textContent = "Sign in before creating a poll."; save.disabled = true; return; }
    function addOption(value) {
      if (optionsBox.children.length >= 8) { message.textContent = "A poll can have at most 8 choices."; return; }
      var row = el("div", null, "kfics-poll-edit-option"), input = document.createElement("input"), remove = el("button", "Remove", "button button-quiet button-small");
      input.type = "text"; input.maxLength = 120; input.required = true; input.value = value || ""; input.setAttribute("aria-label", "Poll choice " + (optionsBox.children.length + 1));
      remove.type = "button"; remove.onclick = function () { if (optionsBox.children.length > 2) row.parentNode.removeChild(row); else message.textContent = "A poll needs at least 2 choices."; };
      row.appendChild(input); row.appendChild(remove); optionsBox.appendChild(row);
    }
    addOption(""); addOption("");
    root.querySelector("[data-poll-add]").onclick = function () { addOption(""); };
    function fillDraft(data) {
      form.elements.title.value = data.title || ""; form.elements.summary.value = data.summary || "";
      form.elements.question.value = data.question || "";
      optionsBox.textContent = ""; (data.options || ["", ""]).forEach(function (value) { addOption(value); });
      if (data.status === "published") root.querySelector("[data-poll-status]").textContent = "Published";
    }
    function loadExisting(id) {
      K.request("/rest/v1/stories?select=id,author_id,title,summary,status,content_type&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
        if (error || !rows || !rows[0] || rows[0].content_type !== "poll" || String(rows[0].author_id) !== String(session.user.id)) { message.textContent = error ? error.message : "This poll could not be found or is not yours to edit."; return; }
        storyId = String(rows[0].id); fillDraft({ title: rows[0].title, summary: rows[0].summary, status: rows[0].status });
        rpc("kfics_author_get_poll", { p_story_id: Number(storyId) }, function (pollError, poll) {
          if (pollError) { message.textContent = pollError.message; return; }
          if (poll) fillDraft({ title: rows[0].title, summary: rows[0].summary, question: poll.question, options: poll.options, status: rows[0].status });
          saved = !!poll; publish.disabled = !saved;
        });
      });
    }
    form.onsubmit = function (event) {
      event.preventDefault();
      var vals = [], inputs = optionsBox.querySelectorAll("input"), i, clean;
      for (i = 0; i < inputs.length; i++) { clean = String(inputs[i].value || "").replace(/^\s+|\s+$/g, ""); if (!clean) { message.textContent = "Fill in every choice before saving."; return; } vals.push(clean); }
      if (vals.length < 2 || vals.length > 8 || vals.some(function (v, n) { var lower = v.toLowerCase(); for (var m = 0; m < n; m++) if (vals[m].toLowerCase() === lower) return true; return false; })) { message.textContent = "Use 2–8 unique choices."; return; }
      save.disabled = true; publish.disabled = true; message.textContent = "Saving poll…";
      rpc("kfics_save_poll", { p_story_id: storyId ? Number(storyId) : null, p_title: String(form.elements.title.value).trim(), p_summary: String(form.elements.summary.value).trim(), p_question: String(form.elements.question.value).trim(), p_options: vals }, function (error, result) {
        save.disabled = false;
        if (error || !result) { message.textContent = error ? error.message + " Your text is still here; try again." : "The poll was not confirmed as saved."; return; }
        storyId = String(result); saved = true; publish.disabled = false; message.textContent = "Poll saved as a draft.";
        root.querySelector("[data-poll-status]").textContent = "Draft · not published";
        try { window.history.replaceState(null, "", "/poll-write?story=" + encodeURIComponent(storyId)); } catch (ignore) {}
      });
    };
    publish.onclick = function () {
      if (!storyId || !saved) { message.textContent = "Save your poll before publishing."; return; }
      publish.disabled = true; message.textContent = "Publishing poll…";
      rpc("kfics_publish_poll", { p_story_id: Number(storyId) }, function (error, result) {
        publish.disabled = false;
        if (error || !result || String(result.status || "").toLowerCase() !== "published") { message.textContent = error ? error.message : "The poll was not confirmed as published. Try again."; return; }
        root.querySelector("[data-poll-status]").textContent = "Published"; message.textContent = "Poll published. Readers can now vote.";
      });
    };
    K.gateFeaturePage(root, "writing", function () { var id = K.param("story"); if (id) loadExisting(id); });
  }
  function reader(root) {
    var storyId = root.getAttribute("data-story-id"); if (!storyId || root.getAttribute("data-poll-mounted") === storyId) return;
    root.setAttribute("data-poll-mounted", storyId); root.textContent = "Loading poll…";
    rpc("kfics_public_poll", { p_story_id: Number(storyId) }, function (error, data) {
      if (error || !data) { root.textContent = error ? error.message : "No poll is available."; return; }
      root.textContent = ""; var heading = el("h2", data.question), form = document.createElement("form"), choices = data.options || [], i, label, radio, bars = [];
      form.className = "kfics-poll-reader"; form.appendChild(heading);
      for (i = 0; i < choices.length; i++) {
        label = el("label", null, "kfics-poll-choice"); radio = document.createElement("input"); radio.type = "radio"; radio.name = "kfics-poll-answer"; radio.value = String(i + 1); radio.required = true; if (Number(data.my_vote) === i + 1) radio.checked = true;
        label.appendChild(radio); label.appendChild(document.createTextNode(" " + choices[i].text)); form.appendChild(label); bars.push({ node: label, value: choices[i] });
      }
      var result = el("p", "", "kfics-poll-status"), button = el("button", "Vote", "button button-coral"); button.type = "submit"; form.appendChild(button); form.appendChild(result); root.appendChild(form);
      function showResults() {
        var total = 0; bars.forEach(function (item) { total += Number(item.value.votes) || 0; });
        bars.forEach(function (item) { var count = Number(item.value.votes) || 0, pct = total ? Math.round(count * 100 / total) : 0, span = el("span", count + (count === 1 ? " vote" : " votes") + " · " + pct + "%", "kfics-poll-result"); item.node.appendChild(span); });
        var viewer = window.KFICS && window.KFICS.getSession && window.KFICS.getSession();
        if (data.my_vote) { result.textContent = "Your vote is saved. You can change it by selecting another choice."; button.textContent = "Change vote"; }
        else if (viewer && viewer.user) { result.textContent = "Choose an option and vote."; button.textContent = "Vote"; }
        else { result.textContent = "Sign in to vote."; button.textContent = "Sign in to vote"; }
      }
      showResults();
      form.onsubmit = function (event) {
        event.preventDefault(); var selected = form.querySelector("input[name='kfics-poll-answer']:checked"), session = window.KFICS && window.KFICS.getSession && window.KFICS.getSession();
        if (!session || !session.user) { result.textContent = "Sign in to vote on this poll."; window.location.href = "/account"; return; }
        if (!selected) { result.textContent = "Choose an option first."; return; }
        button.disabled = true; rpc("kfics_vote_poll", { p_story_id: Number(storyId), p_option_index: Number(selected.value) }, function (voteError, updated) {
          button.disabled = false; if (voteError || !updated) { result.textContent = voteError ? voteError.message : "Your vote was not saved."; return; }
          root.removeAttribute("data-poll-mounted"); reader(root);
        });
      };
    });
  }
  function init() {
    editor();
    var slots = document.querySelectorAll("[data-kfics-poll][data-story-id]"), i; for (i = 0; i < slots.length; i++) reader(slots[i]);
  }
  window.KFICSPolls = { mount: reader };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
}(window, document));
