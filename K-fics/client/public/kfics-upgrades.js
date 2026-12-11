(function () {
  "use strict";
  var root = document.querySelector("[data-upgrades-page]"), tools = window.KficsBookTools;
  if (!root || !tools) return;
  var status = root.querySelector("[data-upgrades-status]"), balance = root.querySelector("[data-upgrades-xp]"), list = root.querySelector("[data-upgrades-list]");
  function load(message) {
    status.textContent = message || "Loading your upgrades…";
    tools.rpc("kfics_get_upgrades", {}).then(function (data) {
      balance.textContent = Number(data.xp || 0).toLocaleString(); list.textContent = "";
      (data.upgrades || []).forEach(function (item) {
        var card = document.createElement("article"), title = document.createElement("h2"), desc = document.createElement("p"), price = document.createElement("p"), button = document.createElement("button");
        card.className = "profile-card upgrade-card"; title.textContent = item.name; desc.textContent = item.description; price.className = "upgrade-price"; price.textContent = Number(item.price) + " XP";
        button.type = "button"; button.className = item.owned ? "button button-quiet" : "button button-coral"; button.textContent = item.owned ? "Owned ✓" : "Unlock for " + item.price + " XP"; button.disabled = !!item.owned || Number(data.xp) < Number(item.price);
        if (!item.owned) button.onclick = function () {
          if (!window.confirm("Spend " + item.price + " XP to unlock “" + item.name + "”? This purchase cannot be undone.")) return;
          button.disabled = true; button.textContent = "Purchasing…";
          tools.rpc("kfics_purchase_upgrade", { p_upgrade_key: item.key }).then(function (result) { status.textContent = item.name + " unlocked. You now have " + result.xp + " XP."; load(item.name + " unlocked."); }).catch(function (error) { status.textContent = error.message || "Purchase failed."; load(status.textContent); });
        };
        card.appendChild(title); card.appendChild(desc); card.appendChild(price); card.appendChild(button); list.appendChild(card);
      });
      var orbitCard = document.createElement("article"), orbitTitle = document.createElement("h2"), orbitDesc = document.createElement("p"), orbitStatus = document.createElement("span");
      orbitCard.className = "profile-card upgrade-card"; orbitTitle.textContent = "OrbitChat dropdown";
      orbitDesc.textContent = "A future dropdown menu for OrbitChat. This upgrade is not available to purchase yet.";
      orbitStatus.className = "upgrade-price"; orbitStatus.textContent = "in developing"; orbitStatus.setAttribute("role", "status");
      orbitCard.appendChild(orbitTitle); orbitCard.appendChild(orbitDesc); orbitCard.appendChild(orbitStatus); list.appendChild(orbitCard);
      if (!data.upgrades || !data.upgrades.length) status.textContent = "No upgrades are available right now.";
      else if (!message) status.textContent = "Choose an upgrade. Owned items stay unlocked.";
    }).catch(function (error) { list.textContent = ""; status.textContent = (error && error.message) || "Sign in to view and buy upgrades."; });
  }
  load();
})();
