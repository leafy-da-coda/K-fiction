(function (window, document) {
  "use strict";
  function init() {
    var root = document.querySelector('[data-content-editor="quiz"]');
    if (!root) return;
    var form = root.querySelector("[data-content-metadata]"), feature = root.querySelector("[data-kfics-quiz]"), publish = root.querySelector("[data-content-publish]"), message = root.querySelector("[data-content-status-message]"), K = window.KFICS;
    if (!K || !K.getSession() || !K.getSession().user) { if (message) message.textContent = "Sign in before creating a quiz."; return; }
    var session = K.getSession(), storyId = "", storyStatus = "draft", saveButton = form.querySelector("[data-content-save]");
    function setBusy(value) { if (saveButton) saveButton.disabled = value; }
    function loadExisting(id) {
      K.request("/rest/v1/stories?select=id,author_id,title,summary,status,content_type&id=eq." + encodeURIComponent(id) + "&limit=1", "GET", null, null, function (error, rows) {
        if (error || !rows || !rows[0] || rows[0].content_type !== "quiz") { if (message) message.textContent = error ? error.message : "This quiz could not be found."; return; }
        storyId = String(rows[0].id); storyStatus = rows[0].status || "draft"; form.elements.title.value = rows[0].title || ""; form.elements.summary.value = rows[0].summary || "";
        feature.hidden = false; feature.setAttribute("data-story-id", storyId); window.KFICSQuizzes.mount(feature);
        root.querySelector("[data-content-status]").textContent = storyStatus === "published" ? "Published" : "Draft · not published";
        if (publish) publish.disabled = false;
      });
    }
    form.onsubmit = function (event) {
      event.preventDefault();
      var title = String(form.elements.title.value || "").trim(), summary = String(form.elements.summary.value || "").trim();
      if (!title || !summary) { if (message) message.textContent = "Add a quiz title and description first."; return; }
      setBusy(true); if (message) message.textContent = "Saving quiz details…";
      var data = { author_id: session.user.id, title: title, summary: summary, genre: "Quiz", content_type: "quiz", age_label: "G", status: "draft" };
      K.request(storyId ? "/rest/v1/stories?id=eq." + encodeURIComponent(storyId) : "/rest/v1/stories", storyId ? "PATCH" : "POST", data, storyId ? null : { Prefer: "return=representation" }, function (error, result) {
        setBusy(false);
        if (error) { if (message) message.textContent = error.message + " Your details are still here; try again."; return; }
        if (!storyId) { if (!result || !result[0]) { if (message) message.textContent = "The quiz draft was not confirmed as saved."; return; } storyId = String(result[0].id); }
        storyStatus = "draft"; feature.hidden = false; feature.setAttribute("data-story-id", storyId); feature.removeAttribute("data-kfics-quiz-mounted");
        window.KFICSQuizzes.mount(feature); if (publish) publish.disabled = false;
        root.querySelector("[data-content-status]").textContent = "Draft · not published"; if (message) message.textContent = "Quiz details saved. Add and save your questions below.";
        try { window.history.replaceState(null, "", "/quiz-write?story=" + encodeURIComponent(storyId)); } catch (ignore) {}
      });
    };
    if (publish) publish.onclick = function () {
      if (!storyId) { if (message) message.textContent = "Save the quiz details and questions first."; return; }
      publish.disabled = true; if (message) message.textContent = "Checking saved questions…";
      K.request("/rest/v1/rpc/author_get_book_quiz", "POST", { p_story_id: Number(storyId) }, null, function (error, quiz) {
        if (error || !quiz || !quiz.questions || !quiz.questions.length) { publish.disabled = false; if (message) message.textContent = error ? error.message : "Save at least one question before publishing."; return; }
        K.request("/rest/v1/stories?id=eq." + encodeURIComponent(storyId), "PATCH", { title: String(form.elements.title.value).trim(), summary: String(form.elements.summary.value).trim(), status: "published" }, { Prefer: "return=representation" }, function (publishError) {
          publish.disabled = false;
          if (publishError) { if (message) message.textContent = publishError.message; return; }
          storyStatus = "published"; root.querySelector("[data-content-status]").textContent = "Published"; if (message) message.textContent = "Quiz published. It is now available on K-fics.";
        });
      });
    };
    K.gateFeaturePage(root, "writing", function () { var id = K.param("story"); if (id) loadExisting(id); });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
}(window, document));
