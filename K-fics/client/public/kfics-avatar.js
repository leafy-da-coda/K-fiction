(function () {
  "use strict";
  var NS = "http://www.w3.org/2000/svg";
  // Twemoji artwork by Twitter and contributors; licensed under CC BY 4.0.
  var TWEMOJI = "https://cdn.jsdelivr.net/gh/jdecked/twemoji@v17.0.2/assets/72x72/";
  var choices = {
    direction: { front: "Front", threeQuarterLeft: "3/4 left", threeQuarterRight: "3/4 right", sideLeft: "Side left", sideRight: "Side right" },
    faceShape: { oval: "Oval", round: "Round", square: "Square", heart: "Heart", long: "Long" },
    hairstyle: { short: "Short", straight: "Straight", long: "Long", wavy: "Wavy", curly: "Curly", coils: "Coils", fringe: "Fringe", bun: "Bun", bob: "Bob", shaved: "Shaved", none: "No hair" },
    hairColor: { black: "Black", brown: "Brown", blonde: "Blonde", red: "Red", silver: "Silver", blue: "Blue", pink: "Pink", green: "Green" },
    eyeSize: { small: "Small", medium: "Medium", large: "Large" },
    eyeColor: { brown: "Brown", blue: "Blue", green: "Green", hazel: "Hazel", gray: "Gray", violet: "Violet" },
    eyeShape: { round: "Round", almond: "Almond", sleepy: "Sleepy", happy: "Happy" },
    skinTone: { light: "Light", peach: "Peach", tan: "Tan", brown: "Brown", deep: "Deep" },
    eyebrows: { soft: "Soft", straight: "Straight", bold: "Bold", arched: "Arched" },
    noseShape: { soft: "Soft", straight: "Straight", rounded: "Rounded", prominent: "Prominent" },
    facialHair: { none: "None", moustache: "Moustache", beard: "Beard", goatee: "Goatee" },
    mouthShape: { smile: "Smile", neutral: "Neutral", open: "Open", small: "Small" },
    background: { cream: "Cream", rose: "Rose", sage: "Sage", sky: "Sky", lilac: "Lilac", gold: "Gold" }
  };
  var labels = { direction: "View", faceShape: "Face shape", hairstyle: "Hairstyle", hairColor: "Hair color", eyeSize: "Eye size", eyeColor: "Eye color", eyeShape: "Eye shape", skinTone: "Skin tone", eyebrows: "Eyebrows", noseShape: "Nose shape", facialHair: "Facial hair", mouthShape: "Mouth shape", background: "Background" };
  var colors = {
    hairColor: { black: "#292521", brown: "#694532", blonde: "#c79a45", red: "#994438", silver: "#969a9b", blue: "#496c95", pink: "#b95d7c", green: "#4c7054" },
    eyeColor: { brown: "#654433", blue: "#477da0", green: "#54845d", hazel: "#9b7543", gray: "#737e83", violet: "#8669a7" },
    skinTone: { light: "#f8daca", peach: "#edc09f", tan: "#c98e68", brown: "#925b43", deep: "#603d35" }
  };
  var defaults = { direction: "front", faceShape: "oval", hairstyle: "wavy", hairColor: "brown", eyeSize: "small", eyeColor: "brown", eyeShape: "almond", skinTone: "peach", eyebrows: "soft", noseShape: "soft", facialHair: "none", mouthShape: "smile", background: "cream" };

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
    var ink = "#4b3933", hairStroke = design.hairColor === "blonde" || design.hairColor === "silver" ? "#66564d" : hair;
    var hairHighlights = { black: "#8e8179", brown: "#b58568", blonde: "#f0d491", red: "#d18b77", silver: "#d5d7d6", blue: "#8faac8", pink: "#e29aaf", green: "#94ad93" };
    var hairLight = hairHighlights[design.hairColor];
    var backgrounds = { cream: "#f4e8d9", rose: "#efd8d8", sage: "#dce7db", sky: "#dce9ef", lilac: "#e7dff0", gold: "#f1e3ba" };
    var side = design.direction.indexOf("side") === 0, quarter = design.direction.indexOf("threeQuarter") === 0;
    var mirror = /Left$/.test(design.direction), transform = mirror ? "translate(60 60) scale(1.12) translate(-60 -60) translate(120 0) scale(-1 1)" : "translate(60 60) scale(1.12) translate(-60 -60)", group = svgNode("g", { transform: transform });
    var faceFront = {
      oval: "M35 39 C35 25 46 18 60 18 C74 18 85 25 85 39 L84 61 C83 79 73 92 60 94 C47 92 37 79 36 61Z",
      round: "M32 41 C32 26 44 18 60 18 C76 18 88 26 88 41 L86 62 C84 79 74 91 60 92 C46 91 36 79 34 62Z",
      square: "M36 31 Q38 20 49 20 L71 20 Q82 20 84 31 L84 62 Q82 77 72 86 Q66 92 60 92 Q54 92 48 86 Q38 77 36 62Z",
      heart: "M33 39 C34 24 45 18 57 20 Q60 21 63 20 C75 18 86 24 87 39 L85 59 C83 78 72 91 60 96 C48 91 37 78 35 59Z",
      long: "M38 39 C38 23 48 17 60 17 C72 17 82 23 82 39 L81 66 C80 84 71 98 60 100 C49 98 40 84 39 66Z"
    };
    var faceQuarter = {
      oval: "M40 39 C41 25 52 18 66 18 C79 18 87 27 87 41 L85 62 C83 79 72 92 59 94 C48 91 41 78 40 61Z",
      round: "M38 41 C39 25 52 18 67 18 C82 19 90 29 89 43 L86 63 C83 79 72 91 59 92 C46 89 39 77 38 61Z",
      square: "M42 31 Q45 21 56 21 L73 21 Q85 23 87 34 L85 63 Q81 79 70 88 Q63 94 57 92 Q46 87 42 70Z",
      heart: "M39 39 C41 24 53 18 66 20 C80 18 89 28 88 42 L85 60 C82 79 71 93 59 96 C47 90 40 78 39 60Z",
      long: "M44 39 C45 23 54 17 66 17 C78 18 85 27 85 42 L82 68 C79 86 70 98 59 100 C49 95 44 82 43 64Z"
    };
    var faceSide = {
      oval: "M42 37 C46 23 58 18 71 20 C81 22 86 31 84 42 Q88 46 95 50 Q98 52 95 55 L87 58 Q91 60 88 63 Q86 65 83 65 C84 81 73 93 60 94 C47 92 41 80 41 62Z",
      round: "M40 39 C45 24 58 19 72 21 C83 24 87 34 84 44 Q88 47 93 51 Q95 53 92 56 L85 59 Q90 61 87 64 C85 80 74 92 60 92 C46 90 39 78 39 61Z",
      square: "M43 35 C48 23 60 19 73 21 Q85 24 83 43 Q88 47 93 51 Q95 53 92 56 L85 59 Q90 62 86 66 L83 78 Q76 91 61 93 Q46 91 42 77 L41 57Z",
      heart: "M40 37 C46 23 59 18 72 20 C84 23 88 33 84 43 Q88 47 93 51 Q95 53 92 56 L85 58 Q90 61 87 65 C85 81 74 94 60 98 C47 91 39 78 39 60Z",
      long: "M44 35 C49 21 60 16 73 19 C83 22 86 32 83 43 Q88 47 94 51 Q96 53 92 56 L85 59 Q90 62 87 66 C85 85 74 100 60 102 C46 97 43 80 43 60Z"
    };
    svg.appendChild(svgNode("circle", { cx: 60, cy: 60, r: 59, fill: backgrounds[design.background] }));

    var backHairByStyle = {
      short: "M32 50 Q29 37 35 28 Q43 17 59 17 Q77 16 86 29 Q91 38 87 50 L83 45 Q80 30 65 27 Q48 25 39 40 L37 56Z",
      straight: "M31 52 Q28 35 37 25 Q46 16 61 17 Q81 18 88 35 L88 106 Q84 111 79 105 L78 54 Q72 35 61 33 Q48 33 40 53 L39 105 Q33 111 28 105Z",
      long: "M31 52 Q27 34 37 24 Q47 15 62 17 Q82 18 88 35 L89 107 Q85 111 79 105 L78 55 Q74 36 62 33 Q47 32 40 52 L39 105 Q33 111 28 105Z",
      wavy: "M32 51 Q26 43 31 35 Q28 28 37 24 Q38 16 48 19 Q56 12 63 19 Q73 14 78 22 Q89 22 89 34 Q95 42 87 52 L89 73 Q84 79 79 71 L78 53 Q72 35 61 33 Q47 32 40 53 L39 71 Q33 78 28 71Z",
      curly: "M33 53 Q25 49 30 42 Q24 35 32 30 Q28 22 38 20 Q43 12 51 19 Q58 11 64 18 Q73 11 78 20 Q89 18 90 29 Q98 35 90 43 L87 72 Q82 77 78 69 L77 52 Q70 35 61 33 Q47 32 40 53 L39 69 Q33 77 29 70Z",
      coils: "M34 53 Q25 49 30 42 Q24 35 33 30 Q29 22 39 20 Q43 12 51 20 Q58 11 65 19 Q73 11 79 20 Q90 18 91 30 Q98 36 90 44 L87 72 Q82 77 78 69 L77 52 Q70 35 61 33 Q47 32 40 53 L39 69 Q33 77 29 70Z",
      fringe: "M32 50 Q28 37 35 27 Q44 17 60 18 Q79 18 87 34 L87 79 Q83 84 78 78 L77 53 Q71 35 61 33 Q47 32 40 53 L39 78 Q34 84 29 78Z",
      bun: "M32 50 Q29 37 35 28 Q43 17 59 17 Q77 16 86 29 Q91 38 87 50 L83 45 Q80 30 65 27 Q48 25 39 40 L37 56Z M69 22 C67 14 74 8 81 10 C90 12 92 21 86 27 Q77 31 69 22Z",
      bob: "M32 52 Q27 36 36 25 Q46 16 61 17 Q80 17 88 34 L90 77 Q85 84 79 77 L78 53 Q72 35 61 33 Q47 32 40 53 L39 77 Q33 84 28 77Z",
      shaved: "M37 39 Q39 24 51 20 Q62 16 73 21 Q83 26 84 40 L79 38 Q76 26 61 24 Q46 24 41 39Z",
      none: ""
    };
    var backHair = backHairByStyle[design.hairstyle];
    if (backHair) addPath(group, backHair, hair, hairStroke, .8);

    if (side) {
      group.appendChild(svgNode("ellipse", { cx: 42, cy: 59, rx: 4.6, ry: 6.2, fill: skin, stroke: "#805c4d", "stroke-width": .8 }));
    } else if (quarter) {
      group.appendChild(svgNode("ellipse", { cx: 43, cy: 59, rx: 4.5, ry: 6.2, fill: skin, stroke: "#805c4d", "stroke-width": .8 }));
      group.appendChild(svgNode("ellipse", { cx: 87, cy: 59, rx: 2.8, ry: 4.6, fill: skin, stroke: "#805c4d", "stroke-width": .7 }));
    } else {
      group.appendChild(svgNode("ellipse", { cx: 35, cy: 59, rx: 4.6, ry: 6.2, fill: skin, stroke: "#805c4d", "stroke-width": .8 }));
      group.appendChild(svgNode("ellipse", { cx: 85, cy: 59, rx: 4.6, ry: 6.2, fill: skin, stroke: "#805c4d", "stroke-width": .8 }));
    }
    addPath(group, side ? faceSide[design.faceShape] : quarter ? faceQuarter[design.faceShape] : faceFront[design.faceShape], skin, "#805c4d", 1.05);
    addPath(group, side ? "M48 37 Q57 28 70 30" : quarter ? "M50 35 Q63 27 77 32" : "M43 36 Q60 28 77 36", "none", "#fff1df", .9);

    function eyeAt(cx, cy, scale) {
      var factor = design.eyeSize === "small" ? .76 : design.eyeSize === "large" ? 1.14 : 1;
      var w = 4.2 * factor * scale, h = 2.35 * factor * scale, d;
      if (design.eyeShape === "happy") { addPath(group, "M"+(cx-w)+" "+cy+" Q"+cx+" "+(cy-h*1.5)+" "+(cx+w)+" "+cy, "none", ink, 1.15); return; }
      if (design.eyeShape === "sleepy") { addPath(group, "M"+(cx-w)+" "+(cy-.3)+" Q"+cx+" "+(cy-h)+" "+(cx+w)+" "+(cy-.3), "none", ink, 1.1); group.appendChild(svgNode("ellipse", { cx: cx, cy: cy+.3, rx: w*.28, ry: h*.33, fill: eye })); return; }
      if (design.eyeShape === "round") d = "M"+cx+" "+(cy-h)+" C"+(cx+w)+" "+(cy-h)+" "+(cx+w)+" "+(cy+h)+" "+cx+" "+(cy+h)+" C"+(cx-w)+" "+(cy+h)+" "+(cx-w)+" "+(cy-h)+" "+cx+" "+(cy-h)+"Z";
      else d = "M"+(cx-w)+" "+cy+" Q"+cx+" "+(cy-h)+" "+(cx+w)+" "+cy+" Q"+cx+" "+(cy+h)+" "+(cx-w)+" "+cy+"Z";
      addPath(group, d, "#fffaf3", ink, .65);
      group.appendChild(svgNode("ellipse", { cx: cx, cy: cy, rx: w*.31, ry: h*.68, fill: eye }));
      group.appendChild(svgNode("circle", { cx: cx, cy: cy, r: Math.max(.65, h*.38), fill: "#282624" }));
      group.appendChild(svgNode("circle", { cx: cx+.35, cy: cy-.42, r: .38, fill: "#fff" }));
    }
    function browAt(cx, cy, scale) {
      var w = 4.7 * scale, d;
      if (design.eyebrows === "straight") d = "M"+(cx-w)+" "+cy+" Q"+cx+" "+(cy-.5)+" "+(cx+w)+" "+cy;
      else if (design.eyebrows === "bold") d = "M"+(cx-w)+" "+(cy+1)+" Q"+cx+" "+(cy-3)+" "+(cx+w)+" "+(cy+.5);
      else if (design.eyebrows === "arched") d = "M"+(cx-w)+" "+(cy+1)+" Q"+(cx-1)+" "+(cy-3.5)+" "+(cx+w)+" "+cy;
      else d = "M"+(cx-w)+" "+cy+" Q"+cx+" "+(cy-2.1)+" "+(cx+w)+" "+cy;
      addPath(group, d, "none", hairStroke, design.eyebrows === "bold" ? 1.8 : 1.05);
    }
    function mouth(x, y, width) {
      if (design.mouthShape === "neutral") return "M"+(x-width/2)+" "+y+" L"+(x+width/2)+" "+y;
      if (design.mouthShape === "open") return "M"+(x-width/2)+" "+y+" Q"+x+" "+(y-1.5)+" "+(x+width/2)+" "+y+" Q"+x+" "+(y+4)+" "+(x-width/2)+" "+y+"Z";
      if (design.mouthShape === "small") return "M"+(x-width/4)+" "+y+" Q"+x+" "+(y+1.3)+" "+(x+width/4)+" "+y;
      return "M"+(x-width/2)+" "+y+" Q"+x+" "+(y+4)+" "+(x+width/2)+" "+y;
    }
    if (side) {
      browAt(70, 46, .72); eyeAt(71, 54, .72);
      if (design.noseShape === "prominent") addPath(group, "M77 54 Q85 57 92 53", "none", "#936958", 1.05);
      else if (design.noseShape === "straight") addPath(group, "M79 54 L91 53", "none", "#936958", .95);
      else if (design.noseShape === "rounded") addPath(group, "M79 53 Q86 57 93 53", "none", "#936958", 1.05);
      else addPath(group, "M80 54 Q86 57 92 53", "none", "#936958", .9);
      addPath(group, mouth(82, 75, 7), design.mouthShape === "open" ? "#9c4e4c" : "none", "#805047", 1.05);
    } else if (quarter) {
      browAt(53, 46, .9); browAt(76, 47, .55); eyeAt(53, 55, .9); eyeAt(76, 56, .55);
      if (design.noseShape === "straight") addPath(group, "M67 57 L69 65", "none", "#936958", .95);
      else if (design.noseShape === "prominent") addPath(group, "M67 57 Q69 64 77 66 Q73 69 69 67", "none", "#936958", 1.05);
      else if (design.noseShape === "rounded") addPath(group, "M67 57 Q65 64 69 66 Q73 67 74 64", "none", "#936958", 1.05);
      else addPath(group, "M67 57 Q66 63 69 65 Q72 66 73 64", "none", "#936958", .9);
      addPath(group, mouth(67, 78, 11), design.mouthShape === "open" ? "#9c4e4c" : "none", "#805047", 1.1);
    } else {
      browAt(45, 46, .92); browAt(75, 46, .92); eyeAt(45, 55, .92); eyeAt(75, 55, .92);
      if (design.noseShape === "straight") addPath(group, "M60 57 L60 65", "none", "#936958", .95);
      else if (design.noseShape === "rounded") addPath(group, "M60 57 Q58 64 60 66 Q64 67 65 64", "none", "#936958", 1.05);
      else if (design.noseShape === "prominent") addPath(group, "M60 56 Q58 63 55 65 Q58 68 64 66", "none", "#936958", 1.05);
      else addPath(group, "M60 58 Q59 63 59 65 Q61 66 63 65", "none", "#936958", .9);
      addPath(group, mouth(60, 78, 14), design.mouthShape === "open" ? "#9c4e4c" : "none", "#805047", 1.15);
    }

    if (design.facialHair === "beard") addPath(group, side ? "M44 68 Q55 79 75 71 Q81 80 68 91 Q51 94 43 81Z" : quarter ? "M44 68 Q53 78 61 78 Q70 80 80 68 Q77 88 61 94 Q47 91 44 68Z" : "M37 69 Q42 78 49 80 Q60 88 71 80 Q78 78 83 69 Q80 87 70 92 Q60 96 49 92 Q39 87 37 69Z", hair, hairStroke, .7);
    if (design.facialHair === "goatee") addPath(group, side ? "M64 77 Q70 78 76 75 Q76 85 69 87 Q64 84 64 77Z" : quarter ? "M57 77 Q64 80 71 77 Q70 87 63 89 Q57 86 57 77Z" : "M53 76 Q60 79 67 76 Q67 85 60 87 Q53 85 53 76Z", hair, hairStroke, .7);
    if (design.facialHair === "moustache") addPath(group, side ? "M73 69 Q78 66 82 69 Q85 67 88 69 Q86 74 81 73 Q76 75 73 69Z" : quarter ? "M59 69 Q64 66 68 69 Q72 66 76 69 Q74 74 68 73 Q63 75 59 69Z" : "M51 69 Q55 66 60 69 Q65 66 69 69 Q67 74 61 73 Q56 75 51 69Z", hair, hairStroke, .7);

    var topHairByStyle = {
      short: "M34 47 Q31 40 35 33 Q33 27 40 24 Q45 18 53 22 Q58 16 63 20 Q70 16 74 22 Q84 20 86 31 Q89 38 84 47 Q79 39 73 36 Q66 31 59 32 Q47 31 41 39Z",
      straight: "M33 48 Q30 39 35 30 Q41 19 54 19 Q71 16 81 26 Q88 34 84 47 Q77 38 69 35 Q61 32 53 34 Q42 37 37 47Z",
      long: "M34 47 Q31 40 35 32 Q33 26 41 23 Q48 17 56 21 Q61 17 67 20 Q74 18 79 24 Q87 28 86 38 Q85 43 82 46 Q77 38 70 35 Q61 30 53 34 Q43 36 38 46Z",
      wavy: "M34 47 Q29 43 33 37 Q30 31 37 27 Q39 20 48 22 Q54 15 60 21 Q68 14 73 21 Q83 18 85 28 Q92 32 87 40 Q89 44 84 48 Q78 39 71 36 Q63 31 58 32 Q46 31 40 40Z",
      curly: "M34 48 Q27 44 31 38 Q26 32 34 29 Q31 22 40 21 Q45 14 52 20 Q58 13 64 19 Q72 13 76 21 Q87 19 87 29 Q95 34 88 41 Q90 46 84 49 Q77 39 71 36 Q63 31 58 32 Q46 31 40 40Z",
      coils: "M34 48 Q27 44 31 38 Q25 32 34 28 Q30 21 40 20 Q45 13 52 20 Q58 12 65 19 Q73 12 77 20 Q88 18 88 29 Q96 34 88 42 Q90 47 84 49 Q77 39 71 36 Q63 31 58 32 Q46 31 40 40Z",
      fringe: "M34 47 Q30 40 35 30 Q40 19 52 20 Q70 15 81 25 Q88 32 84 47 Q78 40 72 36 L69 45 L64 37 L59 45 L54 37 L49 44 L45 38 Q39 41 34 47Z",
      bun: "M34 47 Q31 40 35 33 Q33 27 40 24 Q45 18 53 22 Q58 16 63 20 Q70 16 74 22 Q84 20 86 31 Q89 38 84 47 Q79 39 73 36 Q66 31 59 32 Q47 31 41 39Z M69 23 C67 15 74 9 81 11 C90 13 91 22 85 27 Q77 30 69 23Z",
      bob: "M33 48 Q29 38 34 29 Q40 18 53 19 Q72 15 82 28 Q88 37 84 50 Q79 43 76 38 Q68 33 61 33 Q48 32 41 40Z",
      shaved: "M37 38 Q39 24 51 21 Q61 17 71 21 Q81 25 83 38 L78 36 Q76 27 61 25 Q47 25 41 38Z",
      none: ""
    };
    var topHair = topHairByStyle[design.hairstyle];
    if (topHair) addPath(group, topHair, hair, hairStroke, .8);
    if (design.hairstyle === "straight") {
      addPath(group, "M59 21 Q58 28 60 35 M39 37 Q45 31 51 29 M68 29 Q75 31 79 37", "none", hairLight, .7);
    } else if (design.hairstyle === "wavy" || design.hairstyle === "long") {
      addPath(group, "M39 39 Q43 30 50 27 Q55 25 59 26 M62 25 Q70 24 77 31", "none", hairLight, .75);
      addPath(group, "M37 47 Q33 53 35 64 M84 45 Q88 53 84 62", "none", hairLight, .7);
    } else if (design.hairstyle === "curly" || design.hairstyle === "coils") {
      ["M36 31 Q39 26 43 29 Q45 33 41 35", "M48 24 Q52 20 55 24 Q57 28 53 30", "M64 23 Q69 19 73 23 Q75 27 70 30", "M79 30 Q83 29 84 34"].forEach(function (d) { addPath(group, d, "none", hairLight, .65); });
    } else if (design.hairstyle === "fringe") {
      ["M42 26 Q47 30 46 40", "M53 23 Q59 28 57 43", "M66 23 Q72 28 69 42", "M77 27 Q80 31 77 39"].forEach(function (d) { addPath(group, d, "none", hairLight, .7); });
    } else if (topHair && design.hairstyle !== "shaved" && design.hairstyle !== "bun") {
      addPath(group, "M40 34 Q46 26 54 25 M65 24 Q73 24 79 32", "none", hairLight, .7);
    }
    if (side && (design.hairstyle === "long" || design.hairstyle === "bob" || design.hairstyle === "wavy" || design.hairstyle === "curly" || design.hairstyle === "coils")) {
      addPath(group, "M35 39 Q29 47 33 61 Q29 73 34 83", "none", hairLight, .75);
    }
    svg.appendChild(group);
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
