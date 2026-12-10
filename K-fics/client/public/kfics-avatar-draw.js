(function (window, document) {
  "use strict";
  var SIZE = 32, SCALE = 10, MAX_FRAMES = 12, MAX_UNDO = 24;
  var PALETTE = ["#2c2826", "#e96448", "#d18a52", "#e7c66b", "#7e9675", "#6e91a5", "#9a79a5", "#cc8191", "#ffffff"];
  var STORAGE_PREFIX = "kfics.avatar-pixels.v1.";

  function blankFrame() { var frame = [], i; for (i = 0; i < SIZE * SIZE; i++) frame.push("#ffffff"); return frame; }
  function cloneFrame(frame) { return frame.slice(0); }
  function copyFrames(frames) { var out = [], i; for (i = 0; i < frames.length; i++) out.push(cloneFrame(frames[i])); return out; }
  function validColor(value) { return PALETTE.indexOf(value) >= 0 ? value : "#ffffff"; }
  function safeFrames(value) {
    var result = [], i, j, frame;
    if (!value || Object.prototype.toString.call(value) !== "[object Array]") return [blankFrame()];
    for (i = 0; i < value.length && result.length < MAX_FRAMES; i++) {
      frame = value[i];
      if (!frame || frame.length !== SIZE * SIZE) continue;
      var safe = [];
      for (j = 0; j < SIZE * SIZE; j++) safe.push(validColor(frame[j]));
      result.push(safe);
    }
    return result.length ? result : [blankFrame()];
  }
  function framesFromAnimation(value) {
    var source = value && value.frames, result = [], i, j, encoded, frame, index;
    if (!value || Number(value.version) !== 1 || Object.prototype.toString.call(source) !== "[object Array]" || source.length < 1 || source.length > MAX_FRAMES) return null;
    for (i = 0; i < source.length; i++) {
      encoded = source[i];
      if (typeof encoded !== "string" || !/^[0-8]{1024}$/.test(encoded)) return null;
      frame = [];
      for (j = 0; j < SIZE * SIZE; j++) { index = encoded.charCodeAt(j) - 48; frame.push(PALETTE[index]); }
      result.push(frame);
    }
    return result;
  }
  function makeButton(text, className, title) {
    var button = document.createElement("button"); button.type = "button"; button.className = className || "button button-outline button-small"; button.textContent = text;
    if (title) button.setAttribute("aria-label", title);
    return button;
  }
  function create(profile, saveDrawing, status) {
    profile = profile || {};
    var panel = document.createElement("section"), heading = document.createElement("h3"), intro = document.createElement("p");
    panel.className = "avatar-choice-card avatar-pixel-card";
    heading.textContent = "DRAW YOUR OWN";
    intro.className = "avatar-pixel-intro";
    intro.textContent = "Draw on a 32 × 32 pixel canvas. Save every frame as your animated profile picture; it will play across K-fics.";
    panel.appendChild(heading); panel.appendChild(intro);

    var frameKey = STORAGE_PREFIX + String(profile.id || "guest"), frames = [blankFrame()], active = 0, color = PALETTE[0], brushSize = 1, tool = "brush", clipboard = null, history = [], playing = false, timer = null, localDrawing = null;
    try { localDrawing = window.localStorage.getItem(frameKey); if (localDrawing) frames = safeFrames(JSON.parse(localDrawing)); else frames = framesFromAnimation(profile.avatar_animation) || [blankFrame()]; } catch (ignore) { frames = framesFromAnimation(profile.avatar_animation) || [blankFrame()]; }

    var canvas = document.createElement("canvas"); canvas.width = SIZE * SCALE; canvas.height = SIZE * SCALE; canvas.className = "avatar-pixel-canvas";
    canvas.setAttribute("role", "img"); canvas.setAttribute("aria-label", "32 by 32 pixel art drawing canvas"); canvas.setAttribute("tabindex", "0");
    var ctx = canvas.getContext && canvas.getContext("2d");
    if (!ctx) { var unsupported = document.createElement("p"); unsupported.textContent = "This browser cannot open the drawing canvas. You can still upload a picture or make a face below."; panel.appendChild(unsupported); return panel; }
    var canvasWrap = document.createElement("div"); canvasWrap.className = "avatar-pixel-canvas-wrap"; canvasWrap.appendChild(canvas); panel.appendChild(canvasWrap);

    var tools = document.createElement("div"); tools.className = "avatar-pixel-tools"; tools.setAttribute("role", "group"); tools.setAttribute("aria-label", "Drawing tools"); panel.appendChild(tools);
    var toolDefs = [{ id: "brush", label: "Brush" }, { id: "square", label: "Square" }, { id: "circle", label: "Circle" }, { id: "erase", label: "Erase" }, { id: "move", label: "Move" }];
    var toolButtons = {};
    function chooseTool(id) { tool = id; Object.keys(toolButtons).forEach(function (key) { toolButtons[key].setAttribute("aria-pressed", key === id ? "true" : "false"); }); }
    toolDefs.forEach(function (item) { var b = makeButton(item.label, "avatar-pixel-tool"); b.setAttribute("aria-pressed", item.id === tool ? "true" : "false"); b.onclick = function () { chooseTool(item.id); }; toolButtons[item.id] = b; tools.appendChild(b); });

    var colorLine = document.createElement("div"), colorLabel = document.createElement("strong"), palette = document.createElement("div");
    colorLine.className = "avatar-pixel-row"; colorLabel.className = "avatar-pixel-label"; colorLabel.textContent = "Color"; palette.className = "avatar-pixel-palette"; palette.setAttribute("role", "group"); palette.setAttribute("aria-label", "Color palette"); colorLine.appendChild(colorLabel); colorLine.appendChild(palette); panel.appendChild(colorLine);
    var colorButtons = [];
    PALETTE.forEach(function (value) { var b = makeButton("", "avatar-pixel-swatch", "Choose " + value); b.style.backgroundColor = value; b.setAttribute("aria-pressed", value === color ? "true" : "false"); b.onclick = function () { color = value; for (var i = 0; i < colorButtons.length; i++) colorButtons[i].setAttribute("aria-pressed", colorButtons[i] === b ? "true" : "false"); }; colorButtons.push(b); palette.appendChild(b); });

    var sizeLine = document.createElement("div"), sizeLabel = document.createElement("strong"), sizeOptions = document.createElement("div");
    sizeLine.className = "avatar-pixel-row"; sizeLabel.className = "avatar-pixel-label"; sizeLabel.textContent = "Brush size"; sizeOptions.className = "avatar-pixel-size-options"; sizeOptions.setAttribute("role", "group"); sizeOptions.setAttribute("aria-label", "Brush size"); sizeLine.appendChild(sizeLabel); sizeLine.appendChild(sizeOptions); panel.appendChild(sizeLine);
    [1, 2, 4].forEach(function (n) { var b = makeButton(String(n) + " px", "avatar-pixel-action"); b.setAttribute("aria-pressed", n === brushSize ? "true" : "false"); b.onclick = function () { brushSize = n; var buttons = sizeOptions.getElementsByTagName("button"), i; for (i = 0; i < buttons.length; i++) buttons[i].setAttribute("aria-pressed", buttons[i] === b ? "true" : "false"); }; sizeOptions.appendChild(b); });

    var actions = document.createElement("div"); actions.className = "avatar-pixel-actions"; panel.appendChild(actions);
    var undoButton = makeButton("Undo", "avatar-pixel-action"), clearButton = makeButton("Clear", "avatar-pixel-action"), copyButton = makeButton("Copy frame", "avatar-pixel-action"), pasteButton = makeButton("Paste frame", "avatar-pixel-action");
    actions.appendChild(undoButton); actions.appendChild(clearButton); actions.appendChild(copyButton); actions.appendChild(pasteButton);

    var moveRow = document.createElement("div"), moveLabel = document.createElement("strong"), moveButtons = document.createElement("div");
    moveRow.className = "avatar-pixel-row"; moveLabel.className = "avatar-pixel-label"; moveLabel.textContent = "Nudge drawing"; moveButtons.className = "avatar-pixel-actions";
    [["←", -1, 0], ["↑", 0, -1], ["↓", 0, 1], ["→", 1, 0]].forEach(function (item) { var b = makeButton(item[0], "avatar-pixel-action", "Move drawing " + item[0]); b.onclick = function () { pushUndo(); shiftFrame(frames[active], item[1], item[2]); render(); persist(); }; moveButtons.appendChild(b); });
    moveRow.appendChild(moveLabel); moveRow.appendChild(moveButtons); panel.appendChild(moveRow);

    var frameRow = document.createElement("div"), frameLabel = document.createElement("span"), frameControls = document.createElement("div"), previous = makeButton("Previous", "avatar-pixel-action"), next = makeButton("Next", "avatar-pixel-action"), add = makeButton("Add frame", "avatar-pixel-action"), duplicate = makeButton("Duplicate", "avatar-pixel-action"), remove = makeButton("Delete frame", "avatar-pixel-action"), play = makeButton("Play animation", "avatar-pixel-action");
    frameRow.className = "avatar-pixel-frame-row"; frameLabel.className = "avatar-pixel-frame-label"; frameControls.className = "avatar-pixel-actions avatar-pixel-frame-controls";
    [previous, next, add, duplicate, remove, play].forEach(function (b) { frameControls.appendChild(b); }); frameRow.appendChild(frameLabel); frameRow.appendChild(frameControls); panel.appendChild(frameRow);
    var saveButton = makeButton("Save full animation as my picture", "button button-coral avatar-pixel-save"); panel.appendChild(saveButton);

    function persist() { try { window.localStorage.setItem(frameKey, JSON.stringify(frames)); } catch (ignore) {} updateFrameLabel(); }
    function serializeAnimation() {
      var encoded = [], i, j, frame, text;
      for (i = 0; i < frames.length; i++) {
        frame = frames[i]; text = "";
        for (j = 0; j < SIZE * SIZE; j++) text += String(Math.max(0, PALETTE.indexOf(validColor(frame[j]))));
        encoded.push(text);
      }
      return { version: 1, frame_ms: 400, frames: encoded };
    }
    function updateFrameLabel() { frameLabel.textContent = "Frame " + (active + 1) + " of " + frames.length; remove.disabled = frames.length <= 1; previous.disabled = frames.length <= 1; next.disabled = frames.length <= 1; duplicate.disabled = frames.length >= MAX_FRAMES; add.disabled = frames.length >= MAX_FRAMES; }
    function renderGrid(target, frame, showGrid) {
      target.fillStyle = "#fffdf9"; target.fillRect(0, 0, SIZE * SCALE, SIZE * SCALE);
      var x, y, value;
      for (y = 0; y < SIZE; y++) for (x = 0; x < SIZE; x++) { value = frame[y * SIZE + x]; if (value && value !== "#ffffff") { target.fillStyle = validColor(value); target.fillRect(x * SCALE, y * SCALE, SCALE, SCALE); } }
      if (showGrid) { target.beginPath(); target.strokeStyle = "rgba(67,57,49,.20)"; target.lineWidth = 1; for (x = 0; x <= SIZE; x++) { target.moveTo(x * SCALE + .5, 0); target.lineTo(x * SCALE + .5, SIZE * SCALE); } for (y = 0; y <= SIZE; y++) { target.moveTo(0, y * SCALE + .5); target.lineTo(SIZE * SCALE, y * SCALE + .5); } target.stroke(); }
    }
    function render() { renderGrid(ctx, frames[active], true); updateFrameLabel(); }
    function pushUndo() { history.push(cloneFrame(frames[active])); if (history.length > MAX_UNDO) history.shift(); }
    undoButton.onclick = function () { if (!history.length) { if (status) status.textContent = "Nothing to undo yet."; return; } frames[active] = history.pop(); render(); persist(); };
    clearButton.onclick = function () { pushUndo(); frames[active] = blankFrame(); render(); persist(); };
    copyButton.onclick = function () { clipboard = cloneFrame(frames[active]); if (status) status.textContent = "Frame copied. Choose a frame and tap Paste frame."; };
    pasteButton.onclick = function () { if (!clipboard) { if (status) status.textContent = "Copy a frame first."; return; } pushUndo(); frames[active] = cloneFrame(clipboard); render(); persist(); };
    function selectFrame(index) { active = (index + frames.length) % frames.length; history = []; render(); persist(); }
    previous.onclick = function () { selectFrame(active - 1); }; next.onclick = function () { selectFrame(active + 1); };
    add.onclick = function () { if (frames.length >= MAX_FRAMES) return; frames.splice(active + 1, 0, blankFrame()); selectFrame(active + 1); };
    duplicate.onclick = function () { if (frames.length >= MAX_FRAMES) return; frames.splice(active + 1, 0, cloneFrame(frames[active])); selectFrame(active + 1); };
    remove.onclick = function () { if (frames.length <= 1) return; frames.splice(active, 1); active = Math.min(active, frames.length - 1); history = []; render(); persist(); };
    play.onclick = function () {
      if (playing) { window.clearInterval(timer); timer = null; playing = false; play.textContent = "Play animation"; if (status) status.textContent = "Animation stopped."; return; }
      if (frames.length < 2) { if (status) status.textContent = "Add or duplicate a frame before playing."; return; }
      playing = true; play.textContent = "Stop animation"; if (status) status.textContent = "Playing animation preview. Saving includes all frames.";
      timer = window.setInterval(function () { active = (active + 1) % frames.length; render(); }, 400);
    };

    function shiftFrame(source, dx, dy) {
      var moved = blankFrame(), x, y, nx, ny;
      for (y = 0; y < SIZE; y++) for (x = 0; x < SIZE; x++) { nx = x + dx; ny = y + dy; if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) moved[ny * SIZE + nx] = source[y * SIZE + x]; }
      for (var i = 0; i < moved.length; i++) source[i] = moved[i];
    }
    var drawing = false, startPoint = null, lastPoint = null, beforeMove = null;
    function point(event, touch) {
      var rect = canvas.getBoundingClientRect(), clientX = touch ? touch.clientX : event.clientX, clientY = touch ? touch.clientY : event.clientY;
      return { x: Math.max(0, Math.min(SIZE - 1, Math.floor((clientX - rect.left) / rect.width * SIZE))), y: Math.max(0, Math.min(SIZE - 1, Math.floor((clientY - rect.top) / rect.height * SIZE))) };
    }
    function stamp(frame, x, y, value) { var left = x - Math.floor((brushSize - 1) / 2), top = y - Math.floor((brushSize - 1) / 2), xx, yy; for (yy = top; yy < top + brushSize; yy++) for (xx = left; xx < left + brushSize; xx++) if (xx >= 0 && xx < SIZE && yy >= 0 && yy < SIZE) frame[yy * SIZE + xx] = value; }
    function strokeTo(from, to) { var steps = Math.max(Math.abs(to.x - from.x), Math.abs(to.y - from.y)), n; if (!steps) { stamp(frames[active], to.x, to.y, tool === "erase" ? "#ffffff" : color); return; } for (n = 0; n <= steps; n++) stamp(frames[active], Math.round(from.x + (to.x - from.x) * n / steps), Math.round(from.y + (to.y - from.y) * n / steps), tool === "erase" ? "#ffffff" : color); }
    function gestureStart(event, touch) {
      if (event && event.preventDefault) event.preventDefault();
      var p = point(event, touch); drawing = true; startPoint = p; lastPoint = p; pushUndo();
      if (tool === "brush" || tool === "erase") stamp(frames[active], p.x, p.y, tool === "erase" ? "#ffffff" : color);
      if (tool === "move") beforeMove = cloneFrame(frames[active]);
      render();
    }
    function gestureMove(event, touch) {
      if (!drawing) return; if (event && event.preventDefault) event.preventDefault();
      var p = point(event, touch), i;
      if (tool === "brush" || tool === "erase") strokeTo(lastPoint, p);
      else if (tool === "move" && beforeMove) { for (i = 0; i < frames[active].length; i++) frames[active][i] = "#ffffff"; var dx = p.x - startPoint.x, dy = p.y - startPoint.y, moved = blankFrame(), x, y, nx, ny; for (y = 0; y < SIZE; y++) for (x = 0; x < SIZE; x++) { nx = x + dx; ny = y + dy; if (nx >= 0 && nx < SIZE && ny >= 0 && ny < SIZE) moved[ny * SIZE + nx] = beforeMove[y * SIZE + x]; } frames[active] = moved; }
      lastPoint = p; render();
    }
    function fillShape(a, b, shape) {
      var x, y, left = Math.min(a.x, b.x), right = Math.max(a.x, b.x), top = Math.min(a.y, b.y), bottom = Math.max(a.y, b.y), cx = (left + right) / 2, cy = (top + bottom) / 2, rx = Math.max(.5, (right - left + 1) / 2), ry = Math.max(.5, (bottom - top + 1) / 2);
      for (y = top; y <= bottom; y++) for (x = left; x <= right; x++) if (shape === "square" || Math.pow((x - cx) / rx, 2) + Math.pow((y - cy) / ry, 2) <= 1) frames[active][y * SIZE + x] = color;
    }
    function gestureEnd(event) {
      if (!drawing) return; if (event && event.preventDefault) event.preventDefault();
      if (tool === "square" || tool === "circle") fillShape(startPoint, lastPoint, tool);
      drawing = false; beforeMove = null; render(); persist();
    }
    if (window.PointerEvent) {
      canvas.addEventListener("pointerdown", gestureStart, false); document.addEventListener("pointermove", gestureMove, false); document.addEventListener("pointerup", gestureEnd, false); document.addEventListener("pointercancel", gestureEnd, false);
    } else {
      canvas.addEventListener("touchstart", function (e) { if (e.touches && e.touches[0]) gestureStart(e, e.touches[0]); }, false);
      canvas.addEventListener("touchmove", function (e) { if (e.touches && e.touches[0]) gestureMove(e, e.touches[0]); }, false);
      canvas.addEventListener("touchend", gestureEnd, false); canvas.addEventListener("touchcancel", gestureEnd, false);
      canvas.addEventListener("mousedown", function (e) { gestureStart(e, null); }, false); document.addEventListener("mousemove", function (e) { gestureMove(e, null); }, false); document.addEventListener("mouseup", gestureEnd, false);
    }
    function saveAnimation(animation) {
      if (!saveDrawing) { if (status) status.textContent = "Drawing upload is unavailable."; return; }
      saveButton.disabled = true; if (status) status.textContent = "Saving all " + frames.length + " frame" + (frames.length === 1 ? "" : "s") + "…";
      saveDrawing(animation, function (error) { saveButton.disabled = false; if (status) status.textContent = error ? error.message : "Animated profile picture saved."; });
    }
    saveButton.onclick = function () {
      if (playing) { window.clearInterval(timer); timer = null; playing = false; play.textContent = "Play animation"; }
      saveAnimation(serializeAnimation());
    };
    panel.appendChild(document.createElement("br"));
    var note = document.createElement("small"); note.textContent = "Frames are kept on this device for editing. Copy/paste works between frames; Move supports both dragging and one-pixel nudges."; panel.appendChild(note);
    render(); persist();
    return panel;
  }
  window.KficsAvatarDrawing = { create: create };
}(window, document));
