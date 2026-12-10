/* Optional book quiz module. Load after kfics-legacy.js and add
   <section data-kfics-quiz data-mode="reader" data-story-id="123"></section>
   or use data-mode="author" for the owning author's editor. */
(function () {
  "use strict";
  var config = window.__KFICS_CONFIG__ || {};
  var api = String(config.url || "").replace(/\/$/, "");
  var anonKey = config.key || "";
  var session = null;
  try { session = JSON.parse(window.localStorage.getItem("kfics.session") || "null"); } catch (ignore) {}
  var helper = window.KFICS;

  function el(tag, text, className) {
    var node = document.createElement(tag);
    if (text !== undefined && text !== null) node.textContent = text;
    if (className) node.className = className;
    return node;
  }
  function request(name, args, callback) {
    if (helper && typeof helper.request === "function") {
      helper.request("/rest/v1/rpc/" + name, "POST", args, null, callback);
      return;
    }
    if (!api || !anonKey || api.indexOf("%VITE_") === 0 || anonKey.indexOf("%VITE_") === 0) {
      callback(new Error("Quizzes are unavailable right now."));
      return;
    }
    var xhr = new XMLHttpRequest();
    xhr.open("POST", api + "/rest/v1/rpc/" + name, true);
    xhr.setRequestHeader("apikey", anonKey);
    xhr.setRequestHeader("Authorization", "Bearer " + (session && session.access_token || anonKey));
    xhr.setRequestHeader("Content-Type", "application/json");
    xhr.onreadystatechange = function () {
      if (xhr.readyState !== 4) return;
      var body = null;
      try { body = xhr.responseText ? JSON.parse(xhr.responseText) : null; } catch (ignore) {}
      if (xhr.status >= 200 && xhr.status < 300) callback(null, body);
      else callback(new Error(body && (body.message || body.details || body.hint) || "The quiz service returned an error."));
    };
    xhr.send(JSON.stringify(args || {}));
  }
  function status(root, message, isError) {
    var node = root.querySelector("[data-quiz-status]");
    if (!node) { node = el("p", "", "kfics-quiz-status"); node.setAttribute("data-quiz-status", ""); root.appendChild(node); }
    node.textContent = message;
    node.setAttribute("role", "status");
    if (isError) node.setAttribute("data-error", "true"); else node.removeAttribute("data-error");
  }
  function button(label, action) {
    var b = el("button", label, "button button-outline");
    b.type = "button"; b.onclick = action;
    return b;
  }
  function renderReader(root, data) {
    root.textContent = "";
    if (!data || !data.questions || !data.questions.length) { status(root, "No quiz is available for this book.", false); return; }
    var form = el("form", null, "kfics-quiz-reader"), heading = el("h2", data.title || "Book quiz");
    form.appendChild(heading);
    var answerGroups = [], i, j, q, fieldset, legend, label, input;
    for (i = 0; i < data.questions.length; i++) {
      q = data.questions[i]; fieldset = el("fieldset", null, "kfics-quiz-question");
      legend = el("legend", (i + 1) + ". " + q.prompt); fieldset.appendChild(legend);
      answerGroups[i] = [];
      for (j = 0; j < q.options.length; j++) {
        label = el("label", null, "kfics-quiz-option"); input = document.createElement("input");
        input.type = "radio"; input.name = "kfics-quiz-answer-" + i; input.value = String(j + 1); input.required = true;
        answerGroups[i].push(input); label.appendChild(input); label.appendChild(document.createTextNode(" " + q.options[j])); fieldset.appendChild(label);
      }
      form.appendChild(fieldset);
    }
    var send = el("button", "Submit answers", "button button-coral"); send.type = "submit"; form.appendChild(send);
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!session || !session.user) { status(root, "Sign in to submit your answers.", true); return; }
      var answers = [], selected, k;
      for (k = 0; k < answerGroups.length; k++) {
        selected = "";
        for (j = 0; j < answerGroups[k].length; j++) if (answerGroups[k][j].checked) selected = answerGroups[k][j].value;
        if (!selected) { status(root, "Choose an answer for every question.", true); return; }
        answers.push(Number(selected));
      }
      send.disabled = true; status(root, "Scoring your answers…", false);
      request("submit_book_quiz", { p_quiz_id: Number(data.id), p_answers: answers }, function (error, result) {
        send.disabled = false;
        if (error) { status(root, error.message, true); return; }
        status(root, "Your score: " + result.score + " / " + result.question_count + " (" + result.percent + "%).", false);
      });
    };
    root.appendChild(form);
    status(root, "Your answers are scored on the server.", false);
  }
  function renderAuthor(root, storyId, quiz) {
    root.textContent = "";
    var form = el("form", null, "kfics-quiz-author"), titleLabel = el("label", "Quiz title"), title = document.createElement("input");
    title.type = "text"; title.maxLength = 120; title.required = true; title.value = quiz && quiz.title || "Book quiz";
    titleLabel.appendChild(title); form.appendChild(el("h2", "Edit book quiz")); form.appendChild(titleLabel);
    var questions = quiz && quiz.questions || [], list = el("div", null, "kfics-quiz-question-list");
    function addQuestion(value) {
      if (list.children.length >= 30) { status(root, "A quiz can contain at most 30 questions.", true); return; }
      value = value || {};
      var card = el("fieldset", null, "kfics-quiz-question"), promptLabel = el("label", "Question"), prompt = document.createElement("textarea");
      prompt.maxLength = 500; prompt.required = true; prompt.value = value.prompt || ""; promptLabel.appendChild(prompt); card.appendChild(promptLabel);
      var options = value.options || ["", "", "", ""], correct = Number(value.correct_option) || 1, radios = [], n, optionLabel, input, radio, row;
      card.appendChild(el("p", "Answer options (2–6; select the correct answer):"));
      for (n = 0; n < Math.max(2, Math.min(6, options.length)); n++) {
        row = el("div", null, "kfics-quiz-answer"); radio = document.createElement("input"); radio.type = "radio"; radio.name = "quiz-correct-" + Math.random().toString(36).slice(2); radio.value = String(n + 1); radio.checked = correct === n + 1; radios.push(radio);
        input = document.createElement("input"); input.type = "text"; input.maxLength = 200; input.required = true; input.value = options[n] || ""; input.setAttribute("aria-label", "Answer " + (n + 1));
        optionLabel = el("label", "Correct"); optionLabel.insertBefore(radio, optionLabel.firstChild); row.appendChild(optionLabel); row.appendChild(input); card.appendChild(row);
      }
      list.appendChild(card);
    }
    for (var i = 0; i < questions.length; i++) addQuestion(questions[i]);
    if (!questions.length) addQuestion();
    form.appendChild(list);
    form.appendChild(button("Add question", function () { addQuestion(); }));
    var save = el("button", "Save quiz", "button button-coral"); save.type = "submit"; form.appendChild(save);
    form.onsubmit = function (event) {
      event.preventDefault();
      if (!session || !session.user) { status(root, "Sign in as the book owner or an invited collaborator to manage this quiz.", true); return; }
      var payload = [], cards = list.children, c, inputs, correctRadio, optionValues, x;
      if (!cards.length || cards.length > 30) { status(root, "A quiz needs 1–30 questions.", true); return; }
      for (c = 0; c < cards.length; c++) {
        inputs = cards[c].querySelectorAll(".kfics-quiz-answer input[type=text]");
        var prompt = cards[c].querySelector("textarea").value.replace(/^\s+|\s+$/g, "");
        if (inputs.length < 2 || inputs.length > 6 || !prompt) { status(root, "Each question needs text and 2–6 answer options.", true); return; }
        optionValues = []; correctRadio = cards[c].querySelector(".kfics-quiz-answer input[type=radio]:checked");
        for (x = 0; x < inputs.length; x++) {
          optionValues.push(inputs[x].value.replace(/^\s+|\s+$/g, ""));
          if (!optionValues[x]) { status(root, "Fill in every answer option.", true); return; }
        }
        if (!correctRadio) { status(root, "Select the correct answer for every question.", true); return; }
        payload.push({ prompt: prompt, options: optionValues, correct_option: Number(correctRadio.value) });
      }
      save.disabled = true; status(root, "Saving your quiz…", false);
      request("author_save_book_quiz", { p_story_id: Number(storyId), p_title: title.value, p_questions: payload }, function (error) {
        save.disabled = false;
        status(root, error ? error.message : "Quiz saved.", !!error);
      });
    };
    root.appendChild(form); status(root, "The book owner and invited collaborators can manage questions and correct answers.", false);
  }
  function mount(root) {
    if (!root) return;
    var mode = root.getAttribute("data-mode") || "reader", storyId = Number(root.getAttribute("data-story-id"));
    if (!storyId || storyId < 1 || (mode !== "reader" && mode !== "author")) return;
    if (root.getAttribute("data-kfics-quiz-mounted") === String(mode + ":" + storyId)) return;
    root.setAttribute("data-kfics-quiz-mounted", mode + ":" + storyId);
    if (mode === "author" && (!session || !session.user)) { status(root, "Sign in as the book owner or an invited collaborator to manage a quiz.", true); return; }
    status(root, "Loading quiz…", false);
    if (mode === "author") request("author_get_book_quiz", { p_story_id: storyId }, function (error, quiz) {
      if (error) { status(root, error.message, true); return; }
      renderAuthor(root, storyId, quiz);
    });
    else request("public_book_quiz", { p_story_id: storyId }, function (error, quiz) {
      if (error) { status(root, error.message, true); return; }
      renderReader(root, quiz);
    });
  }
  function mountAll(scope) {
    var roots = (scope || document).querySelectorAll("[data-kfics-quiz]"), i;
    for (i = 0; i < roots.length; i++) mount(roots[i]);
  }
  window.KFICSQuizzes = { mount: mount, mountAll: mountAll };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", function () { mountAll(document); });
  else mountAll(document);
}());
