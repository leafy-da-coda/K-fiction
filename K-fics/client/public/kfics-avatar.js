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
    svg.appendChild(svgNode("circle", { cx: 60, cy: 60, r: 59, fill: "#e7e9dc" }));
    addPath(svg, "M4 120 Q8 94 28 88 L43 83 L77 83 L93 88 Q113 94 116 120Z", "#6d8178");
    addPath(svg, "M44 91 L60 108 L76 91 L72 86 L48 86Z", "#f8f3e8");
    svg.appendChild(svgNode("rect", { x: 46, y: 73, width: 28, height: 23, rx: 10, fill: skin }));

    if (design.hairstyle === "long" || design.hairstyle === "bob") {
      addPath(svg, design.hairstyle === "long" ? "M28 47 Q20 20 43 14 Q69 6 88 23 Q98 34 92 62 L92 100 Q87 108 78 101 L79 51 Q60 36 39 50 L40 100 Q32 107 25 99Z" : "M27 48 Q20 16 51 12 Q83 11 93 41 L91 78 Q85 86 76 77 L77 49 Q59 38 40 50 L42 77 Q32 85 25 77Z", hair);
    }
    svg.appendChild(svgNode("ellipse", { cx: 29, cy: 55, rx: 7, ry: 10, fill: skin }));
    svg.appendChild(svgNode("ellipse", { cx: 91, cy: 55, rx: 7, ry: 10, fill: skin }));
    addPath(svg, "M31 39 Q31 19 60 17 Q89 19 89 39 L87 64 Q84 86 60 91 Q36 86 33 64Z", skin);

    var brow = {
      soft: "M39 47 Q45 44 50 47 M70 47 Q75 44 81 47",
      straight: "M39 46 L50 46 M70 46 L81 46",
      bold: "M38 46 Q44 41 51 46 M69 46 Q76 41 82 46",
      arched: "M38 48 Q43 39 51 46 M69 46 Q77 39 82 48"
    }[design.eyebrows];
    addPath(svg, brow, "none", hair, design.eyebrows === "bold" ? 3.5 : 2.1);

    if (design.eyeShape === "happy") {
      addPath(svg, "M38 57 Q44 48 51 57 M69 57 Q76 48 82 57", "none", "#49382f", 2.5);
    } else if (design.eyeShape === "sleepy") {
      addPath(svg, "M38 57 Q44 53 51 57 M69 57 Q76 53 82 57", "none", "#49382f", 2.5);
      addPath(svg, "M40 56 Q45 56 49 57 M71 57 Q76 56 80 56", "none", eye, 2.2);
    } else {
      var eyePaths = design.eyeShape === "almond" ? "M37 56 Q44 49 52 56 Q44 63 37 56 M68 56 Q76 49 83 56 Q76 63 68 56" : "M38 56 Q44 48 51 56 Q44 64 38 56 M69 56 Q76 48 82 56 Q76 64 69 56";
      addPath(svg, eyePaths, "#fffaf1", "#49382f", 1.1);
      svg.appendChild(svgNode("circle", { cx: 45, cy: 56, r: 3.2, fill: eye }));
      svg.appendChild(svgNode("circle", { cx: 76, cy: 56, r: 3.2, fill: eye }));
      svg.appendChild(svgNode("circle", { cx: 45, cy: 56, r: 1.4, fill: "#282624" }));
      svg.appendChild(svgNode("circle", { cx: 76, cy: 56, r: 1.4, fill: "#282624" }));
    }
    addPath(svg, "M60 57 L57 65 Q60 67 63 65", "none", "#b47b62", 1.5);

    if (design.facialHair === "beard") addPath(svg, "M33 67 Q38 79 48 81 Q60 91 72 81 Q83 78 87 67 Q85 86 72 91 Q60 97 48 91 Q35 86 33 67Z", hair);
    if (design.facialHair === "goatee") addPath(svg, "M51 72 Q60 76 69 72 Q69 86 60 88 Q51 86 51 72Z", hair);
    if (design.facialHair === "moustache") addPath(svg, "M48 70 Q54 66 60 70 Q66 66 72 70 Q69 78 61 75 Q53 78 48 70Z", hair);

    var mouths = { smile: "M49 73 Q60 84 71 73", neutral: "M51 75 L69 75", open: "M52 73 Q60 71 68 73 Q68 83 60 83 Q52 83 52 73Z", small: "M56 75 Q60 78 64 75" };
    addPath(svg, mouths[design.mouthShape], design.mouthShape === "open" ? "#853f3b" : "none", "#853f3b", 2);

    var frontHair = {
      short: "M29 48 Q24 19 49 15 Q75 10 90 34 L85 48 Q78 38 69 35 Q53 31 43 39 Q36 43 29 52Z",
      long: "M29 48 Q24 19 49 15 Q75 10 90 34 L85 48 Q78 38 69 35 Q53 31 43 39 Q36 43 29 52Z",
      curly: "M29 48 Q21 43 27 34 Q19 24 33 20 Q37 10 49 17 Q57 7 66 16 Q79 10 84 24 Q95 30 87 42 L85 50 Q74 38 66 37 Q49 33 42 41 Q35 44 29 52Z",
      bun: "M29 48 Q23 20 49 15 Q75 11 90 34 L85 48 Q77 38 68 35 Q52 31 43 40 Q36 44 29 52Z M69 21 Q70 7 82 10 Q94 13 88 25 Q82 31 72 28Z",
      bob: "M29 48 Q24 19 49 15 Q75 10 90 34 L85 48 Q78 38 69 35 Q53 31 43 39 Q36 43 29 52Z",
      none: ""
    }[design.hairstyle];
    if (frontHair) addPath(svg, frontHair, hair);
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
