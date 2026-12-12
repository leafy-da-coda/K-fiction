(function () {
  "use strict";
  var root = document.querySelector("[data-upgrades-page]"), tools = window.KficsBookTools;
  if (!root || !tools) return;
  var status = root.querySelector("[data-upgrades-status]"), balance = root.querySelector("[data-upgrades-xp]"), list = root.querySelector("[data-upgrades-list]");
  function load(message) {
    status.textContent = message || "Loading your upgrades…";
    tools.rpc("kfics_get_upgrades", {}).then(function (data) {
      balance.textContent = Number(data.xp || 0).toLocaleString();
      list.textContent = "";
      (data.upgrades || []).forEach(function (item) {
        var ownerOnly = !!item.owner_only;
        var card = document.createElement("article"), title = document.createElement("h2"), desc = document.createElement("p"), price = document.createElement("p"), button = document.createElement("button");
        card.className = "profile-card upgrade-card";
        title.textContent = item.name;
        desc.textContent = item.description;
        price.className = "upgrade-price";
        price.textContent = ownerOnly ? "Owner-only · global setting" : Number(item.price) + " XP";
        button.type = "button";
        button.className = item.owned ? "button button-quiet" : "button button-coral";
        if (ownerOnly) {
          button.textContent = item.owned ? "Enabled site-wide ✓" : (item.can_unlock ? "Enable site-wide" : "Owner-only feature");
          button.disabled = !!item.owned || !item.can_unlock;
          if (!item.owned && !item.can_unlock) {
            var ownerNote = document.createElement("p");
            ownerNote.className = "profile-meta";
            ownerNote.textContent = "Only the K-fics owner can enable this feature.";
            card.appendChild(ownerNote);
          }
        } else {
          button.textContent = item.owned ? "Owned ✓" : "Unlock for " + item.price + " XP";
          button.disabled = !!item.owned || Number(data.xp) < Number(item.price);
        }
        if (!item.owned && (!ownerOnly || item.can_unlock)) button.addEventListener("click", function () {
          button.disabled = true;
          if (ownerOnly) {
            button.textContent = "Enabling…";
            tools.rpc("kfics_owner_enable_orbitchat", {}).then(function () {
              window.dispatchEvent(new CustomEvent("kfics-orbitchat-enabled"));
              status.textContent = "OrbitChat is enabled site-wide. The iframe will work when OrbitChat permits K-fics to embed it.";
              load(status.textContent);
            }).catch(function (error) {
              status.textContent = error.message || "Could not enable OrbitChat.";
              load(status.textContent);
            });
          } else {
            if (!window.confirm("Spend " + item.price + " XP to unlock “" + item.name + "”? This purchase cannot be undone.")) { button.disabled = false; return; }
            button.textContent = "Purchasing…";
            tools.rpc("kfics_purchase_upgrade", { p_upgrade_key: item.key }).then(function (result) {
              status.textContent = item.name + " unlocked. You now have " + result.xp + " XP.";
              load(status.textContent);
            }).catch(function (error) {
              status.textContent = error.message || "Purchase failed.";
              load(status.textContent);
            });
          }
        });
        card.appendChild(title);
        card.appendChild(desc);
        card.appendChild(price);
        card.appendChild(button);
        list.appendChild(card);
      });
      if (!data.upgrades || !data.upgrades.length) status.textContent = "No upgrades are available right now.";
      else if (!message) status.textContent = "Choose an upgrade. Owned items stay unlocked.";
    }).catch(function (error) {
      list.textContent = "";
      status.textContent = (error && error.message) || "Sign in to view and buy upgrades.";
    });
  }
  load();
})();
