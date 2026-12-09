(function () {
  "use strict";
  var K = window.KFICS, root = document.querySelector("[data-chat-page]");
  if (!K || !root) return;

  var feed = root.querySelector("[data-chat-feed]"), status = root.querySelector("[data-chat-status]"), form = root.querySelector("[data-chat-form]");
  var input = form.elements.content, count = root.querySelector("[data-chat-count]"), send = root.querySelector("[data-chat-send]"), refresh = root.querySelector("[data-chat-refresh]"), authHelp = root.querySelector("[data-chat-auth-help]");
  var session = K.getSession(), loading = false, polling = null;

  function setStatus(message, error) {
    status.textContent = message;
    status.className = error ? "chat-status-error" : "";
  }
  function setAuthHelp() {
    while (authHelp.firstChild) authHelp.removeChild(authHelp.firstChild);
    if (!session || !session.user) {
      authHelp.appendChild(document.createTextNode("Sign in to send a message. "));
      var link = document.createElement("a");
      link.href = "/account?mode=signin";
      link.textContent = "Sign in →";
      authHelp.appendChild(link);
      input.disabled = true;
      send.disabled = true;
    } else {
      authHelp.textContent = "Posting as " + (session.user.user_metadata && (session.user.user_metadata.display_name || session.user.user_metadata.username) || "your K-fics account");
      input.disabled = false;
      send.disabled = false;
    }
  }
  function safeTimestamp(value) {
    var date = new Date(value);
    return isNaN(date.getTime()) ? "" : date.toLocaleString();
  }
  function reportMessage(row, button) {
    if (!session || !session.user) { setStatus("Sign in before reporting a message.", true); return; }
    button.disabled = true;
    button.textContent = "Reporting…";
    K.request("/rest/v1/rpc/submit_chat_report", "POST", { p_message_id: Number(row.id), p_reason: "inappropriate" }, null, function (error) {
      if (error) {
        button.disabled = false;
        button.textContent = "Report";
        setStatus(error.message, true);
        return;
      }
      button.textContent = "Reported";
      setStatus("Report sent to the K-fics admins.", false);
    });
  }
  function renderMessages(rows) {
    var wasAtBottom = !feed.firstChild || feed.scrollHeight - feed.scrollTop - feed.clientHeight < 90;
    while (feed.firstChild) feed.removeChild(feed.firstChild);
    if (!rows || !rows.length) {
      var empty = document.createElement("p");
      empty.className = "chat-empty";
      empty.textContent = "No messages yet. Start the conversation.";
      feed.appendChild(empty);
      return;
    }
    for (var i = rows.length - 1; i >= 0; i--) {
      var row = rows[i], card = document.createElement("article"), header = document.createElement("div"), author = document.createElement("strong"), time = document.createElement("time"), body = document.createElement("p");
      var profile = row.profiles && (Array.isArray(row.profiles) ? row.profiles[0] : row.profiles);
      card.className = "chat-message";
      header.className = "chat-message-head";
      author.textContent = profile && profile.display_name ? profile.display_name : "K-fics member";
      time.textContent = safeTimestamp(row.created_at);
      time.setAttribute("datetime", String(row.created_at || ""));
      header.appendChild(author);
      header.appendChild(time);
      body.className = "chat-message-body";
      body.textContent = String(row.content || "");
      card.appendChild(header);
      card.appendChild(body);
      if (session && session.user && String(session.user.id) !== String(row.user_id)) {
        var actions = document.createElement("div"), report = document.createElement("button");
        actions.className = "chat-message-actions";
        report.type = "button";
        report.className = "button button-quiet button-small";
        report.textContent = "Report";
        report.onclick = (function (message, control) { return function () { reportMessage(message, control); }; }(row, report));
        actions.appendChild(report);
        card.appendChild(actions);
      }
      feed.appendChild(card);
    }
    if (wasAtBottom) feed.scrollTop = feed.scrollHeight;
  }
  function loadMessages(manual) {
    if (loading || document.hidden === true) return;
    loading = true;
    if (manual) refresh.disabled = true;
    K.request("/rest/v1/chat_messages?select=id,user_id,content,created_at,profiles(display_name)&order=id.desc&limit=50", "GET", null, null, function (error, rows) {
      loading = false;
      if (manual) refresh.disabled = false;
      if (error) {
        setStatus(/does not exist|schema cache|could not find/i.test(error.message) ? "Chat is not installed yet. Run supabase/chat.sql in Supabase." : error.message, true);
        return;
      }
      renderMessages(rows || []);
      setStatus((rows || []).length ? "Showing the latest " + (rows.length === 50 ? "50 messages." : String(rows.length) + (rows.length === 1 ? " message." : " messages.")) : "No messages yet.", false);
    });
  }
  input.oninput = function () { count.textContent = String(input.value.length) + " / 1000"; };
  refresh.onclick = function () { loadMessages(true); };
  form.onsubmit = function (event) {
    event.preventDefault();
    var content = String(input.value || "").replace(/^\s+|\s+$/g, "");
    if (!session || !session.user) { setStatus("Sign in to join the conversation.", true); return; }
    if (!content) { setStatus("Write a message first.", true); return; }
    if (content.length > 1000) { setStatus("Messages are limited to 1,000 characters.", true); return; }
    send.disabled = true;
    K.request("/rest/v1/chat_messages", "POST", { user_id: session.user.id, content: content }, null, function (error) {
      send.disabled = false;
      if (error) { setStatus(error.message, true); return; }
      form.reset();
      count.textContent = "0 / 1000";
      setStatus("Message sent.", false);
      loadMessages(false);
    });
  };

  if (!K.configured()) {
    setStatus("Chat is unavailable right now.", true);
    return;
  }
  K.gateFeaturePage(root, "chat", function () {
    setAuthHelp();
    loadMessages(false);
    polling = window.setInterval(function () { if (document.hidden !== true) loadMessages(false); }, 15000);
    document.addEventListener("visibilitychange", function () { if (document.hidden !== true) loadMessages(false); });
  });
}());
