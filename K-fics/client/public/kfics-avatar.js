(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  var choices = {
    hairstyle: { short: "Short", long: "Long", curly: "Curly", bun: "Bun", bob: "Bob", none: "No hair" },
    hairColor: { black: "Black", brown: "Brown", blonde: "Blonde", red: "Red", silver: "Silver", blue: "Blue", pink: "Pink", green: "Green" },
    eyeColor: { brown: "Brown", blue: "Blue", green: "Green", hazel: "Hazel", gray: "Gray", violet: "Violet" },
    eyeShape: { round: "Round", almond: "Almond", sleepy: "Sleepy", happy: "Happy" },
    skinTone: { light: "Light", peach: "Peach", tan: "Tan", brown: "Brown", deep: "Deep" },
    eyebrows: { soft: "Soft", straight: "Straight", bold: "Bold", arched: "Arched" },
    facialHair: { none: "None", moustache: "Moustache", beard: "Beard", goatee: "Goatee" },
    mouthShape: { smile: "Smile", neutral: "Neutral", open: "Open", small: "Small" }
  };
  var colors = { hairColor: { black: "#282421", brown: "#694532", blonde: "#d2a64d", red: "#a64435", silver: "#aeb2b2", blue: "#557aa0", pink: "#c96f8d", green: "#557a5d" }, eyeColor: { brown: "#694532", blue: "#477da0", green: "#54845d", hazel: "#9b7543", gray: "#737e83", violet: "#8669a7" }, skinTone: { light: "#f8daca", peach: "#edc09f", tan: "#c98e68", brown: "#925b43", deep: "#603d35" } };
  var defaults = { hairstyle: "short", hairColor: "brown", eyeColor: "brown", eyeShape: "round", skinTone: "peach", eyebrows: "soft", facialHair: "none", mouthShape: "smile" };
  function cleanDesign(value) {
    var out = {}, k, v;
    value = value && typeof value === "object" ? value : {};
    for (k in defaults) { v = value[k]; out[k] = choices[k][v] ? v : defaults[k]; }
    return out;
  }
  function svgNode(tag, attrs) {
    var node = document.createElementNS(NS, tag), k;
    for (k in attrs) node.setAttribute(k, attrs[k]);
    return node;
  }
  function draw(target, design) {
    design = cleanDesign(design);
    while (target.firstChild) target.removeChild(target.firstChild);
    var svg = svgNode("svg", { viewBox: "0 0 100 100", role: "img", "aria-label": "Custom profile avatar", focusable: "false" });
    var skin = colors.skinTone[design.skinTone], hair = colors.hairColor[design.hairColor], eye = colors.eyeColor[design.eyeColor];
    svg.appendChild(svgNode("circle", { cx: 50, cy: 50, r: 49, fill: "#ead9c7" }));
    svg.appendChild(svgNode("path", { d: "M14 100 Q17 73 50 72 Q83 73 86 100Z", fill: "#687f78" }));
    svg.appendChild(svgNode("path", { d: "M43 69 L50 80 L57 69", fill: "#fff8ee" }));
    svg.appendChild(svgNode("rect", { x: 42, y: 61, width: 16, height: 18, rx: 7, fill: skin }));
    svg.appendChild(svgNode("ellipse", { cx: 50, cy: 47, rx: 27, ry: 33, fill: skin }));
    var hairPath = {
      short: "M22 47 Q18 13 50 13 Q82 13 78 47 L72 37 Q58 29 42 34 Q32 38 22 47Z",
      long: "M22 48 Q18 13 50 13 Q82 13 78 48 L82 88 Q73 92 70 86 L71 48 Q50 37 29 48 L30 87 Q22 91 18 86Z",
      curly: "M22 47 Q14 40 21 32 Q14 21 28 20 Q30 9 43 16 Q50 6 59 16 Q74 9 75 23 Q87 28 78 39 L76 49 Q58 34 43 39 Q31 39 22 49Z",
      bun: "M23 48 Q16 17 47 14 Q72 9 78 40 L73 48 Q59 34 43 38 Q31 39 23 48Z M62 19 Q64 5 76 9 Q88 13 80 25 Q73 31 65 26Z",
      bob: "M21 47 Q17 13 50 13 Q83 13 79 47 L78 68 Q69 74 65 67 L66 48 Q49 39 33 48 L34 68 Q26 74 20 68Z",
      none: ""
    }[design.hairstyle];
    if (hairPath) svg.appendChild(svgNode("path", { d: hairPath, fill: hair }));
    var browPaths = {
      soft: "M38 48 Q42 45 46 48 M54 48 Q58 45 62 48",
      straight: "M37 47 L46 47 M54 47 L63 47",
      bold: "M37 47 Q42 43 47 47 M53 47 Q58 43 63 47",
      arched: "M37 49 Q41 42 47 47 M53 47 Q59 42 63 49"
    };
    svg.appendChild(svgNode("path", { d: browPaths[design.eyebrows], fill: "none", stroke: hair, "stroke-width": design.eyebrows === "bold" ? 3.5 : 2, "stroke-linecap": "round" }));
    var eyePaths = {
      round: "M35 55 Q40 49 45 55 Q40 62 35 55 M55 55 Q60 49 65 55 Q60 62 55 55",
      almond: "M34 55 Q40 50 46 55 Q40 60 34 55 M54 55 Q60 50 66 55 Q60 60 54 55",
      sleepy: "M34 55 Q40 53 46 56 M54 56 Q60 53 66 55",
      happy: "M34 56 Q40 49 46 56 M54 56 Q60 49 66 56"
    }[design.eyeShape];
    svg.appendChild(svgNode("path", { d: eyePaths, fill: "none", stroke: eye, "stroke-width": design.eyeShape === "round" ? 3.2 : 2.6, "stroke-linecap": "round" }));
    if (design.eyeShape === "round") svg.appendChild(svgNode("path", { d: "M39 54 L39 56 M59 54 L59 56", fill: "none", stroke: "#282421", "stroke-width": 2, "stroke-linecap": "round" }));
    svg.appendChild(svgNode("path", { d: "M50 56 L47 64 Q50 66 53 64", fill: "none", stroke: "#bd8a72", "stroke-width": 1.6, "stroke-linecap": "round" }));
    if (design.facialHair === "moustache") svg.appendChild(svgNode("path", { d: "M39 69 Q44 65 50 69 Q56 65 61 69 Q58 76 51 72 Q44 76 39 69Z", fill: hair }));
    if (design.facialHair === "beard") svg.appendChild(svgNode("path", { d: "M27 64 Q30 82 50 84 Q70 82 73 64 Q67 72 61 72 Q50 78 39 72 Q33 72 27 64Z", fill: hair }));
    if (design.facialHair === "goatee") svg.appendChild(svgNode("path", { d: "M43 70 Q50 74 57 70 Q57 81 50 82 Q43 81 43 70Z", fill: hair }));
    var mouths = { smile: "M41 71 Q50 81 59 71", neutral: "M43 73 L57 73", open: "M44 71 Q50 69 56 71 Q56 80 50 80 Q44 80 44 71Z", small: "M47 73 Q50 75 53 73" };
    svg.appendChild(svgNode("path", { d: mouths[design.mouthShape], fill: design.mouthShape === "open" ? "#7e4038" : "none", stroke: "#7e4038", "stroke-width": 2, "stroke-linecap": "round" }));
    target.appendChild(svg);
  }
  function render(target, profile, fallback) {
    profile = profile || {};
    target.className = target.className.replace(/\sprofile-avatar-(?:emoji|drawing)\b/g, "");
    if (profile.avatar_emoji) { while (target.firstChild) target.removeChild(target.firstChild); target.className += " profile-avatar-emoji"; target.textContent = profile.avatar_emoji; return; }
    if (profile.avatar_design) { target.className += " profile-avatar-drawing"; draw(target, profile.avatar_design); return; }
    if (profile.avatar_path && window.KficsBookTools) { while (target.firstChild) target.removeChild(target.firstChild); var img = document.createElement("img"); img.className = "profile-avatar-photo"; img.src = window.KficsBookTools.publicImageUrl(profile.avatar_path); img.alt = ""; target.appendChild(img); return; }
    while (target.firstChild) target.removeChild(target.firstChild);
    target.textContent = String(fallback || profile.display_name || "?").charAt(0).toUpperCase();
  }
  function mountEditor(root, profile, save) {
    profile = profile || {};
    var controls = document.createElement("div"), preview = document.createElement("div"), status = document.createElement("p");
    controls.className = "avatar-maker-controls"; preview.className = "avatar-maker-preview"; preview.setAttribute("aria-label", "Avatar preview"); status.className = "avatar-maker-status"; status.setAttribute("role", "status");
    var emojiPanel = document.createElement("section"), emojiLabel = document.createElement("label"), emojiInput = document.createElement("input"), emojiButton = document.createElement("button");
    emojiPanel.className = "avatar-choice-card"; emojiLabel.className = "field-label"; emojiLabel.textContent = "USE ANY EMOJI"; emojiInput.type = "text"; emojiInput.maxLength = 16; emojiInput.autocomplete = "off"; emojiInput.setAttribute("aria-label", "Type or paste any emoji"); emojiInput.placeholder = "Type or paste emoji, e.g. 🌙"; emojiInput.value = profile.avatar_emoji || ""; emojiLabel.appendChild(emojiInput);
    var emojiHelp = document.createElement("small"); emojiHelp.textContent = "Type or paste an emoji. Your device’s emoji keyboard or clipboard works best."; emojiLabel.appendChild(emojiHelp); emojiButton.type = "button"; emojiButton.className = "button button-outline"; emojiButton.textContent = "Use emoji"; emojiPanel.appendChild(emojiLabel); emojiPanel.appendChild(emojiButton);
    var pickerHeading = document.createElement("h3"), emojiSearch = document.createElement("input"), emojiGrid = document.createElement("div"), more = document.createElement("button"), emojiList = [], shown = 0;
    pickerHeading.textContent = "PICK AN EMOJI"; emojiSearch.type = "search"; emojiSearch.placeholder = "Search emoji by name"; emojiSearch.setAttribute("aria-label", "Search emoji by name"); emojiGrid.className = "emoji-picker-grid"; emojiGrid.setAttribute("role", "group"); emojiGrid.setAttribute("aria-label", "Emoji results"); more.type = "button"; more.className = "button button-outline button-small"; more.textContent = "Show more";
    emojiPanel.appendChild(pickerHeading); emojiPanel.appendChild(emojiSearch); emojiPanel.appendChild(emojiGrid); emojiPanel.appendChild(more);
    function renderEmojiMatches(reset) {
      if (reset) { shown = 0; while (emojiGrid.firstChild) emojiGrid.removeChild(emojiGrid.firstChild); }
      var term = emojiSearch.value.toLowerCase().replace(/^\s+|\s+$/g, ""), matches = [], i, item, button;
      for (i = 0; i < emojiList.length; i++) if (!term || emojiList[i].name.indexOf(term) >= 0 || emojiList[i].category.toLowerCase().indexOf(term) >= 0 || emojiList[i].emoji.indexOf(term) >= 0) matches.push(emojiList[i]);
      for (i = shown; i < Math.min(matches.length, shown + 48); i++) {
        item = matches[i]; button = document.createElement("button"); button.type = "button"; button.className = "emoji-picker-option"; button.textContent = item.emoji; button.title = ":" + item.name + ":"; button.setAttribute("aria-label", item.name.replace(/_/g, " "));
        button.onclick = (function (emoji) { return function () { emojiInput.value = emoji; emojiInput.focus(); }; }(item.emoji)); emojiGrid.appendChild(button);
      }
      shown = Math.min(matches.length, shown + 48); more.hidden = shown >= matches.length;
      if (!emojiList.length) { more.hidden = true; emojiGrid.textContent = "Loading emoji…"; }
      else if (!matches.length) emojiGrid.textContent = "No matching emoji. You can still type or paste any emoji above.";
    }
    emojiSearch.oninput = function () { renderEmojiMatches(true); }; more.onclick = function () { renderEmojiMatches(false); };
    var listRequest = new XMLHttpRequest(); listRequest.open("GET", "/emoji-list.json", true); listRequest.onreadystatechange = function () { if (listRequest.readyState !== 4) return; try { if (listRequest.status >= 200 && listRequest.status < 300) emojiList = JSON.parse(listRequest.responseText); } catch (ignore) {} renderEmojiMatches(true); }; listRequest.send();
    var designPanel = document.createElement("section"), heading = document.createElement("h3"), fields = document.createElement("div"), current = cleanDesign(profile.avatar_design), selects = {};
    designPanel.className = "avatar-choice-card"; heading.textContent = "MAKE A FACE"; fields.className = "avatar-maker-fields"; designPanel.appendChild(heading); designPanel.appendChild(preview); designPanel.appendChild(fields);
    Object.keys(choices).forEach(function (key) {
      var label = document.createElement("label"), select = document.createElement("select"); label.className = "avatar-maker-field"; label.appendChild(document.createTextNode(({ hairstyle: "Hairstyle", hairColor: "Hair color", eyeColor: "Eye color", eyeShape: "Eye shape", skinTone: "Skin tone", eyebrows: "Eyebrows", facialHair: "Facial hair", mouthShape: "Mouth shape" })[key]));
      Object.keys(choices[key]).forEach(function (value) { var option = document.createElement("option"); option.value = value; option.textContent = choices[key][value]; select.appendChild(option); });
      select.value = current[key]; select.setAttribute("data-avatar-feature", key); selects[key] = select; label.appendChild(select); fields.appendChild(label);
      select.onchange = function () { current[key] = select.value; draw(preview, current); };
    });
    var saveButton = document.createElement("button"); saveButton.type = "button"; saveButton.className = "button button-coral"; saveButton.textContent = "Save my face"; designPanel.appendChild(saveButton);
    function submit(payload, button, message) { button.disabled = true; status.textContent = "Saving…"; save(payload, function (error) { button.disabled = false; status.textContent = error ? error.message : message; }); }
    emojiButton.onclick = function () { var emoji = emojiInput.value.trim(); if (!emoji) { status.textContent = "Enter an emoji first."; return; } submit({ avatar_path: null, avatar_emoji: emoji, avatar_design: null }, emojiButton, "Emoji saved."); };
    saveButton.onclick = function () { submit({ avatar_path: null, avatar_emoji: null, avatar_design: cleanDesign(current) }, saveButton, "Avatar saved."); };
    controls.appendChild(emojiPanel); controls.appendChild(designPanel); controls.appendChild(status); root.appendChild(controls); draw(preview, current);
  }
  window.KficsAvatar = { render: render, draw: draw, mountEditor: mountEditor, defaults: defaults };
}());
