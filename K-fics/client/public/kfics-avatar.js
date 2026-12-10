(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  // Twemoji artwork by Twitter and contributors; licensed under CC BY 4.0.
  var TWEMOJI = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@v17.0.2/assets/72x72/";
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
  var labels = { hairstyle: "Hairstyle", hairColor: "Hair color", eyeColor: "Eye color", eyeShape: "Eye shape", skinTone: "Skin tone", eyebrows: "Eyebrows", facialHair: "Facial hair", mouthShape: "Mouth shape" };
  var colors = {
    hairColor: { black: "#292521", brown: "#694532", blonde: "#c79a45", red: "#994438", silver: "#969a9b", blue: "#496c95", pink: "#b95d7c", green: "#4c7054" },
    eyeColor: { brown: "#654433", blue: "#477da0", green: "#54845d", hazel: "#9b7543", gray: "#737e83", violet: "#8669a7" },
    skinTone: { light: "#f8daca", peach: "#edc09f", tan: "#c98e68", brown: "#925b43", deep: "#603d35" }
  };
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
  function addPath(svg, d, fill, stroke, width) {
    svg.appendChild(svgNode("path", { d: d, fill: fill || "none", stroke: stroke || "none", "stroke-width": width || 0, "stroke-linecap": "round", "stroke-linejoin": "round" }));
  }
  function draw(target, design) {
    design = cleanDesign(design);
    while (target.firstChild) target.removeChild(target.firstChild);
    var svg = svgNode("svg", { viewBox: "0 0 120 120", role: "img", "aria-label": "Custom face avatar", focusable: "false" });
    var skin = colors.skinTone[design.skinTone], hair = colors.hairColor[design.hairColor], eye = colors.eyeColor[design.eyeColor];
    var ink = "#513d35", hairStroke = design.hairColor === "blonde" || design.hairColor === "silver" ? "#756052" : hair;
    svg.appendChild(svgNode("circle", { cx: 60, cy: 60, r: 59, fill: "#f3dfd0" }));
    svg.appendChild(svgNode("circle", { cx: 60, cy: 60, r: 50, fill: "#f8eee2" }));
    addPath(svg, "M12 120 Q15 99 33 94 L48 89 L60 111 L72 89 L87 94 Q105 99 108 120Z", "#758c83");
    addPath(svg, "M46 91 L60 109 L74 91 L68 87 L52 87Z", "#fff8ed");
    addPath(svg, "M49 78 L71 78 L71 99 Q60 106 49 99Z", skin, "#805c4d", 1.3);

    var backHair = {
      long: "M29 48 C22 31 27 15 46 12 C68 6 91 19 94 39 L94 97 Q89 105 81 100 L80 53 Q77 37 63 34 Q48 34 40 51 L40 99 Q32 104 25 98Z",
      bob: "M28 48 C23 26 31 13 49 12 C72 9 90 23 93 43 L92 79 Q86 87 78 80 L78 52 Q72 38 61 35 Q47 35 40 51 L41 80 Q33 86 26 79Z",
      curly: "M29 49 C23 39 26 24 36 21 C39 11 51 11 57 17 C65 8 79 15 80 23 C94 25 98 39 91 49 L89 78 L80 75 L78 51 Q73 37 60 34 Q46 35 40 51 L39 76 L30 78Z",
      bun: "M28 49 C22 28 32 14 49 12 C71 9 89 23 92 43 L91 77 L80 77 L78 52 Q72 37 60 34 Q47 35 40 51 L39 77 L28 77Z M72 22 C70 12 79 5 87 10 C97 14 96 25 88 29 Q78 31 72 22Z"
    }[design.hairstyle];
    if (backHair) addPath(svg, backHair, hair, hairStroke, 1.1);

    svg.appendChild(svgNode("ellipse", { cx: 31, cy: 58, rx: 6.5, ry: 9, fill: skin, stroke: "#805c4d", "stroke-width": 1.2 }));
    svg.appendChild(svgNode("ellipse", { cx: 89, cy: 58, rx: 6.5, ry: 9, fill: skin, stroke: "#805c4d", "stroke-width": 1.2 }));
    addPath(svg, "M33 41 C33 26 43 19 60 19 C77 19 87 26 87 41 L87 61 C87 80 76 93 60 94 C44 93 33 80 33 61Z", skin, "#805c4d", 1.35);

    svg.appendChild(svgNode("ellipse", { cx: 43, cy: 68, rx: 5, ry: 2.4, fill: "#df8e82", opacity: ".23" }));
    svg.appendChild(svgNode("ellipse", { cx: 77, cy: 68, rx: 5, ry: 2.4, fill: "#df8e82", opacity: ".23" }));
    var brow = {
      soft: "M39 46 Q44 43 50 46 M70 46 Q76 43 81 46",
      straight: "M39 45 Q45 45 51 46 M69 46 Q75 45 81 45",
      bold: "M38 46 Q44 41 51 45 M69 45 Q76 41 82 46",
      arched: "M38 47 Q43 39 51 45 M69 45 Q77 39 82 47"
    }[design.eyebrows];
    addPath(svg, brow, "none", hairStroke, design.eyebrows === "bold" ? 3.2 : 2);

    if (design.eyeShape === "happy") {
      addPath(svg, "M38 57 Q44 50 51 57 M69 57 Q76 50 82 57", "none", ink, 2.4);
    } else if (design.eyeShape === "sleepy") {
      addPath(svg, "M38 56 Q44 52 51 56 M69 56 Q76 52 82 56", "none", ink, 2.2);
      svg.appendChild(svgNode("ellipse", { cx: 45, cy: 57, rx: 2.1, ry: 1.2, fill: eye }));
      svg.appendChild(svgNode("ellipse", { cx: 76, cy: 57, rx: 2.1, ry: 1.2, fill: eye }));
    } else {
      var eyes = design.eyeShape === "almond"
        ? "M38 56 Q44 50 51 56 Q45 62 38 56 M69 56 Q76 50 82 56 Q76 62 69 56"
        : "M38 56 C40 51 49 50 52 56 Q50 62 45 62 Q40 61 38 56 M68 56 C71 50 80 51 82 56 Q80 61 75 62 Q70 62 68 56";
      addPath(svg, eyes, "#fffaf2", ink, 1.05);
      svg.appendChild(svgNode("ellipse", { cx: 45, cy: 56, rx: 2.9, ry: 3.4, fill: eye }));
      svg.appendChild(svgNode("ellipse", { cx: 76, cy: 56, rx: 2.9, ry: 3.4, fill: eye }));
      svg.appendChild(svgNode("circle", { cx: 45, cy: 56, r: 1.45, fill: "#282624" }));
      svg.appendChild(svgNode("circle", { cx: 76, cy: 56, r: 1.45, fill: "#282624" }));
      svg.appendChild(svgNode("circle", { cx: 46, cy: 54.6, r: .9, fill: "#fff" }));
      svg.appendChild(svgNode("circle", { cx: 77, cy: 54.6, r: .9, fill: "#fff" }));
    }
    addPath(svg, "M60 59 Q58 64 58 66 Q60 68 62 66", "none", "#9d6f5c", 1.35);

    if (design.facialHair === "beard") addPath(svg, "M34 68 Q39 75 44 77 Q52 84 60 83 Q69 84 76 77 Q82 75 86 68 Q84 88 72 93 Q60 98 48 93 Q36 88 34 68Z", hair, hairStroke, 1);
    if (design.facialHair === "goatee") addPath(svg, "M52 74 Q60 77 68 74 Q68 86 60 89 Q52 86 52 74Z", hair, hairStroke, 1);
    if (design.facialHair === "moustache") addPath(svg, "M47 71 Q53 67 60 71 Q67 67 73 71 Q70 77 64 76 L60 74 L56 76 Q50 77 47 71Z", hair, hairStroke, 1);

    var mouths = { smile: "M50 78 Q60 86 70 78", neutral: "M52 79 L68 79", open: "M53 77 Q60 75 67 77 Q67 84 60 84 Q53 84 53 77Z", small: "M56 79 Q60 82 64 79" };
    addPath(svg, mouths[design.mouthShape], design.mouthShape === "open" ? "#9c4e4c" : "none", "#8b5148", 1.8);

    var frontHair = {
      short: "M31 49 C28 34 34 21 48 17 C65 12 81 19 88 32 Q90 39 87 48 Q79 39 71 36 Q57 31 46 38 Q38 42 31 51Z",
      long: "M31 49 C28 34 34 21 48 17 C65 12 81 19 88 32 Q90 39 87 48 Q79 39 71 36 Q57 31 46 38 Q38 42 31 51Z",
      curly: "M30 49 Q24 44 29 37 Q24 30 32 26 Q31 17 41 18 Q47 11 55 17 Q63 10 69 17 Q80 13 84 23 Q94 27 90 37 Q92 44 87 50 Q79 40 71 37 Q57 32 46 39 Q38 43 30 52Z",
      bun: "M31 49 C28 34 34 21 48 17 C65 12 81 19 88 32 Q90 39 87 48 Q79 39 71 36 Q57 31 46 38 Q38 42 31 51Z",
      bob: "M30 49 C26 33 33 20 48 16 C65 12 82 19 89 34 L86 56 Q80 48 77 42 Q70 36 61 35 Q53 42 42 43 Q36 44 30 51Z",
      none: ""
    }[design.hairstyle];
    if (frontHair) addPath(svg, frontHair, hair, hairStroke, 1.1);
    target.appendChild(svg);
  }
  function twemojiPaths(value) {
    var points = [], paths = [[]], result = [], i = 0, cp, first, second, j, kept, next, omitted, found;
    value = String(value || "").replace(/\\/g, "").replace(/\u200d\s+/g, "\u200d");
    while (i < value.length) {
      first = value.charCodeAt(i++);
      if (first >= 55296 && first <= 56319 && i < value.length) {
        second = value.charCodeAt(i);
        if (second >= 56320 && second <= 57343) { i++; first = ((first - 55296) << 10) + (second - 56320) + 65536; }
      }
      points.push(first);
    }
    for (i = 0; i < points.length; i++) {
      cp = points[i];
      if (cp === 65038) continue;
      if (cp === 65039) {
        next = [];
        for (j = 0; j < paths.length && next.length < 3; j++) { kept = paths[j].concat(["fe0f"]); next.push(kept); if (next.length < 3) next.push(paths[j]); }
        paths = next;
      } else for (j = 0; j < paths.length; j++) paths[j].push(cp.toString(16));
    }
    for (i = 0; i < paths.length; i++) result.push(paths[i].join("-"));
    omitted = [];
    for (i = 0; i < points.length; i++) if (points[i] !== 65038 && points[i] !== 65039) omitted.push(points[i].toString(16));
    omitted = omitted.join("-"); found = false;
    for (i = 0; i < result.length; i++) if (result[i] === omitted) found = true;
    if (!found && omitted) result.push(omitted);
    return result;
  }
  function emojiImage(emoji, className, alt, onMissing) {
    var img = document.createElement("img"), paths = twemojiPaths(emoji), attempt = 0;
    img.className = className || "";
    img.alt = alt || String(emoji || "");
    img.title = String(emoji || "");
    img.setAttribute("draggable", "false");
    img.onerror = function () {
      attempt++;
      if (attempt < paths.length) { img.src = TWEMOJI + paths[attempt] + ".png"; return; }
      img.onerror = null;
      if (onMissing) onMissing(img);
    };
    if (paths.length) img.src = TWEMOJI + paths[0] + ".png";
    return img;
  }
  function render(target, profile, fallback) {
    profile = profile || {};
    target.className = target.className.replace(/\sprofile-avatar-(?:emoji|drawing)\b/g, "");
    if (profile.avatar_emoji) {
      while (target.firstChild) target.removeChild(target.firstChild);
      target.className += " profile-avatar-emoji";
      var emoji = emojiImage(profile.avatar_emoji, "twemoji-avatar", "", function () { if (emoji.parentNode !== target) return; while (target.firstChild) target.removeChild(target.firstChild); target.className = target.className.replace(/\sprofile-avatar-emoji\b/g, ""); target.textContent = String(fallback || profile.display_name || "?").charAt(0).toUpperCase(); });
      target.appendChild(emoji);
      return;
    }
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
    emojiPanel.className = "avatar-choice-card"; emojiLabel.className = "field-label"; emojiLabel.textContent = "USE ANY EMOJI"; emojiInput.type = "text"; emojiInput.maxLength = 48; emojiInput.autocomplete = "off"; emojiInput.setAttribute("aria-label", "Type or paste any emoji"); emojiInput.placeholder = "Type or paste an emoji, e.g. moon"; emojiInput.value = profile.avatar_emoji || ""; emojiLabel.appendChild(emojiInput);
    var emojiHelp = document.createElement("small"); emojiHelp.textContent = "You can type or paste an emoji. It will be shown as an image, not as a device font."; emojiLabel.appendChild(emojiHelp); emojiButton.type = "button"; emojiButton.className = "button button-outline"; emojiButton.textContent = "Use emoji"; emojiPanel.appendChild(emojiLabel); emojiPanel.appendChild(emojiButton);
    var pickerHeading = document.createElement("h3"), emojiSearch = document.createElement("input"), emojiGrid = document.createElement("div"), more = document.createElement("button"), emojiList = [], shown = 0;
    pickerHeading.textContent = "PICK AN EMOJI"; emojiSearch.type = "text"; emojiSearch.placeholder = "Search emoji by name"; emojiSearch.setAttribute("aria-label", "Search emoji by name"); emojiGrid.className = "emoji-picker-grid"; emojiGrid.setAttribute("role", "group"); emojiGrid.setAttribute("aria-label", "Emoji results"); more.type = "button"; more.className = "button button-outline button-small"; more.textContent = "Show more";
    emojiPanel.appendChild(pickerHeading); emojiPanel.appendChild(emojiSearch); emojiPanel.appendChild(emojiGrid); emojiPanel.appendChild(more);
    function renderEmojiMatches(reset) {
      if (reset) { shown = 0; while (emojiGrid.firstChild) emojiGrid.removeChild(emojiGrid.firstChild); }
      var term = emojiSearch.value.toLowerCase().replace(/^\s+|\s+$/g, ""), matches = [], i, item, button;
      for (i = 0; i < emojiList.length; i++) if (!term || emojiList[i].name.indexOf(term) >= 0 || emojiList[i].category.toLowerCase().indexOf(term) >= 0 || emojiList[i].emoji.indexOf(term) >= 0) matches.push(emojiList[i]);
      for (i = shown; i < Math.min(matches.length, shown + 12); i++) {
        item = matches[i]; button = document.createElement("button"); button.type = "button"; button.className = "emoji-picker-option"; button.title = ":" + item.name + ":"; button.setAttribute("aria-label", item.name.replace(/_/g, " "));
        (function (option, emojiValue, name) { option.appendChild(emojiImage(emojiValue, "emoji-picker-image", name.replace(/_/g, " "), function () { option.textContent = "?"; option.setAttribute("aria-label", name.replace(/_/g, " ") + " image unavailable"); })); }(button, item.emoji, item.name));
        button.onclick = (function (emoji) { return function () { emojiInput.value = emoji; status.textContent = "Emoji selected. Press Use emoji to save it."; }; }(item.emoji)); emojiGrid.appendChild(button);
      }
      shown = Math.min(matches.length, shown + 12); more.hidden = shown >= matches.length;
      if (!emojiList.length) { more.hidden = true; emojiGrid.textContent = "Loading emoji…"; }
      else if (!matches.length) emojiGrid.textContent = "No matching emoji. You can still type or paste an emoji above.";
    }
    emojiSearch.oninput = function () { renderEmojiMatches(true); }; more.onclick = function () { renderEmojiMatches(false); };
    var listRequest = new XMLHttpRequest(); listRequest.open("GET", "/emoji-list.json", true); listRequest.onreadystatechange = function () { if (listRequest.readyState !== 4) return; try { if (listRequest.status >= 200 && listRequest.status < 300) emojiList = JSON.parse(listRequest.responseText); } catch (ignore) {} renderEmojiMatches(true); }; listRequest.send();

    var designPanel = document.createElement("section"), heading = document.createElement("h3"), current = cleanDesign(profile.avatar_design);
    designPanel.className = "avatar-choice-card"; heading.textContent = "MAKE A FACE"; designPanel.appendChild(heading); designPanel.appendChild(preview);
    Object.keys(choices).forEach(function (key) {
      var field = document.createElement("div"), name = document.createElement("div"), options = document.createElement("div");
      field.className = "avatar-maker-field"; name.className = "avatar-maker-label"; name.textContent = labels[key]; options.className = "avatar-maker-options"; options.setAttribute("role", "group"); options.setAttribute("aria-label", labels[key]); field.appendChild(name); field.appendChild(options);
      Object.keys(choices[key]).forEach(function (value) {
        var option = document.createElement("button"); option.type = "button"; option.className = "avatar-maker-option"; option.textContent = choices[key][value]; option.setAttribute("aria-pressed", value === current[key] ? "true" : "false");
        option.onclick = function () { var siblings = options.getElementsByTagName("button"), j; current[key] = value; for (j = 0; j < siblings.length; j++) siblings[j].setAttribute("aria-pressed", siblings[j] === option ? "true" : "false"); draw(preview, current); };
        options.appendChild(option);
      });
      designPanel.appendChild(field);
    });
    var saveButton = document.createElement("button"); saveButton.type = "button"; saveButton.className = "button button-coral"; saveButton.textContent = "Save my face"; designPanel.appendChild(saveButton);
    function submit(payload, button, message) { button.disabled = true; status.textContent = "Saving…"; save(payload, function (error) { button.disabled = false; status.textContent = error ? error.message : message; }); }
    emojiButton.onclick = function () { var emoji = emojiInput.value.replace(/^\s+|\s+$/g, ""); if (!emoji) { status.textContent = "Enter an emoji first."; return; } submit({ avatar_path: null, avatar_emoji: emoji, avatar_design: null }, emojiButton, "Emoji saved."); };
    saveButton.onclick = function () { submit({ avatar_path: null, avatar_emoji: null, avatar_design: cleanDesign(current) }, saveButton, "Avatar saved."); };
    controls.appendChild(emojiPanel); controls.appendChild(designPanel); controls.appendChild(status); root.appendChild(controls); draw(preview, current);
  }
  window.KficsAvatar = { render: render, draw: draw, mountEditor: mountEditor, defaults: defaults };
}());
