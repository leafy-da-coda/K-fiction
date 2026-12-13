/* Artist of the Week: shows one randomly chosen creator and all of their published work on the home page. ES5 for Kobo. */
(function (window, document) {
  "use strict";
  function esc(value) { return String(value == null ? "" : value).replace(/[&<>"']/g, function (c) { return ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#039;" })[c]; }); }
  var KIND = { book: "Book", quiz: "Quiz", poll: "Poll", lyrics: "Lyrics" };
  function workLink(work) {
    if (work.kind === "lyrics") return "/lyrics#lyric-" + encodeURIComponent(work.id);
    return "/story?id=" + encodeURIComponent(work.id);
  }
  function render(slot, data, K, isAdmin) {
    if (!data || !data.artist) { slot.innerHTML = '<p class="story-of-day-status" role="status">No artist to feature yet. Publish something and you could be next.</p>'; return; }
    var artist = data.artist, works = data.works || [], name = artist.display_name || artist.username || "A K-fics creator", html = "", i, work, kind;
    html += '<div class="artist-week-card"><a class="artist-week-artist" href="/profile?id=' + encodeURIComponent(artist.id) + '"><span class="artist-week-avatar" aria-hidden="true"></span><span class="artist-week-name-wrap"><strong class="artist-week-name">' + esc(name) + '</strong><span class="artist-week-count">' + works.length + (works.length === 1 ? " published creation" : " published creations") + '</span></span></a>';
    if (artist.bio) html += '<p class="artist-week-bio">' + esc(String(artist.bio).length > 220 ? String(artist.bio).slice(0, 217) + "…" : artist.bio) + '</p>';
    html += '<ul class="artist-week-works">';
    for (i = 0; i < works.length; i++) {
      work = works[i]; kind = KIND[work.kind] || "Book";
      html += '<li><a href="' + workLink(work) + '"><span class="eyebrow">' + kind + (work.genre && work.kind !== "lyrics" && work.genre !== kind ? " · " + esc(work.genre) : "") + '</span><strong>' + esc(work.title || ("Untitled " + kind.toLowerCase())) + '</strong>' + (work.summary ? '<small>' + esc(String(work.summary).length > 120 ? String(work.summary).slice(0, 117) + "…" : work.summary) + '</small>' : "") + '</a></li>';
    }
    html += '</ul>';
    if (isAdmin) html += '<p class="artist-week-admin"><button type="button" class="button button-outline button-small" data-artist-week-reroll>Pick a different artist (admin)</button></p>';
    html += '</div>';
    slot.innerHTML = html;
    var avatar = slot.querySelector(".artist-week-avatar"), nameNode = slot.querySelector(".artist-week-name");
    if (avatar && window.KficsAvatar) { try { window.KficsAvatar.render(avatar, artist, name); } catch (ignoreAvatar) {} }
    if (nameNode && window.KficsNameColors && artist.name_color) { try { window.KficsNameColors.apply(nameNode, artist.name_color); } catch (ignoreColor) {} }
    var reroll = slot.querySelector("[data-artist-week-reroll]");
    if (reroll) reroll.onclick = function () {
      reroll.disabled = true; reroll.textContent = "Picking…";
      K.request("/rest/v1/rpc/kfics_reroll_artist_spotlight", "POST", {}, null, function (error, next) {
        if (error) { reroll.disabled = false; reroll.textContent = "Pick a different artist (admin)"; window.alert(error.message); return; }
        render(slot, next, K, true);
      });
    };
  }
  function init() {
    var slot = document.querySelector("[data-artist-week-content]"), K = window.KFICS;
    if (!slot) return;
    if (!K || !K.request || !K.configured || !K.configured()) { slot.innerHTML = '<p class="story-of-day-status" role="status">Artist of the Week is unavailable right now.</p>'; return; }
    K.request("/rest/v1/rpc/kfics_get_artist_spotlight", "POST", {}, null, function (error, data) {
      if (error) { slot.innerHTML = '<p class="story-of-day-status" role="status">This week’s artist could not be loaded. Please try again later.</p>'; return; }
      if (K.myProfile) K.myProfile(function (profileError, profile) { render(slot, data, K, !!(profile && (profile.is_admin || profile.is_owner))); });
      else render(slot, data, K, false);
    });
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", init); else init();
}(window, document));
