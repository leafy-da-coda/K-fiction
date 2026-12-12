(function () {
  "use strict";
  var root = document.querySelector("[data-upgrades-page]"), api = window.KFICS;
  if (!root || !api || !api.request) return;
  var status = root.querySelector("[data-upgrades-status]"), balance = root.querySelector("[data-upgrades-xp]"), list = root.querySelector("[data-upgrades-list]");

  function rpc(name, args, done) {
    api.request("/rest/v1/rpc/" + name, "POST", args || {}, null, done);
  }
  function decimal(value) {
    var digits = String(value == null ? "0" : value).replace(/^\s+|\s+$/g, "");
    if (!/^[0-9]+$/.test(digits)) return "0";
    return digits.replace(/^0+(?=\d)/, "");
  }
  function formatXp(value) {
    return decimal(value).replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  }
  function canAfford(xp, price) {
    var a = decimal(xp), b = decimal(price);
    return a.length > b.length || (a.length === b.length && a >= b);
  }
  function dispatchEnabled() {
    try {
      var event;
      if (typeof window.CustomEvent === "function") event = new window.CustomEvent("kfics-orbitchat-enabled");
      else { event = document.createEvent("Event"); event.initEvent("kfics-orbitchat-enabled", false, false); }
      window.dispatchEvent(event);
    } catch (ignore) {}
  }
  function load(message) {
    status.textContent = message || "Loading your upgrades…";
    rpc("kfics_get_upgrades", {}, function (error, data) {
      if (error) { list.textContent = ""; status.textContent = error.message || "Sign in to view and buy upgrades."; return; }
      data = data || {};
      balance.textContent = formatXp(data.xp);
      while (list.firstChild) list.removeChild(list.firstChild);
      var upgrades = data.upgrades || [], i, item, ownerOnly, card, title, desc, price, button, ownerNote;
      for (i = 0; i < upgrades.length; i++) {
        item = upgrades[i]; ownerOnly = !!item.owner_only;
        card = document.createElement("article"); title = document.createElement("h2"); desc = document.createElement("p"); price = document.createElement("p"); button = document.createElement("button");
        card.className = "profile-card upgrade-card";
        title.textContent = item.name;
        desc.textContent = item.description;
        price.className = "upgrade-price";
        price.textContent = ownerOnly ? "Owner-only · global setting" : String(item.price) + " XP";
        button.type = "button";
        button.className = item.owned ? "button button-quiet" : "button button-coral";
        if (ownerOnly) {
          button.textContent = item.owned ? "Enabled site-wide ✓" : (item.can_unlock ? "Enable site-wide" : "Owner-only feature");
          button.disabled = !!item.owned || !item.can_unlock;
          if (!item.owned && !item.can_unlock) {
            ownerNote = document.createElement("p"); ownerNote.className = "profile-meta";
            ownerNote.textContent = "Only the K-fics owner can enable this feature.";
            card.appendChild(ownerNote);
          }
        } else {
          button.textContent = item.owned ? "Owned ✓" : "Unlock for " + item.price + " XP";
          button.disabled = !!item.owned || !canAfford(data.xp, item.price);
        }
        if (!item.owned && (!ownerOnly || item.can_unlock)) (function (upgrade, actionButton, upgradeCard) {
          var confirmation = null, confirmButton = null, cancelButton = null;
          actionButton.onclick = function () {
            actionButton.disabled = true;
            if (upgrade.owner_only) {
              actionButton.textContent = "Enabling…";
              rpc("kfics_owner_enable_orbitchat", {}, function (enableError) {
                if (enableError) { actionButton.disabled = false; actionButton.textContent = "Enable site-wide"; status.textContent = enableError.message || "Could not enable OrbitChat."; return; }
                dispatchEnabled();
                load("OrbitChat is enabled site-wide. The iframe will work when OrbitChat permits K-fics to embed it.");
              });
              return;
            }
            if (!confirmation) {
              confirmation = document.createElement("div");
              confirmation.className = "upgrade-confirmation";
              confirmation.setAttribute("role", "group");
              confirmation.style.cssText = "margin-top:12px;padding:12px;border:2px solid #d9ad57;border-radius:12px;background:#fff8e8;";
              var question = document.createElement("p");
              question.className = "profile-meta";
              question.textContent = "Spend " + upgrade.price + " XP to unlock “" + upgrade.name + "”? This purchase cannot be undone.";
              confirmButton = document.createElement("button");
              confirmButton.type = "button";
              confirmButton.className = "button button-coral";
              confirmButton.textContent = "Confirm purchase";
              cancelButton = document.createElement("button");
              cancelButton.type = "button";
              cancelButton.className = "button button-quiet";
              cancelButton.textContent = "Cancel";
              cancelButton.onclick = function () {
                confirmation.style.display = "none";
                actionButton.disabled = false;
                status.textContent = "Purchase cancelled.";
              };
              confirmButton.onclick = function () {
                confirmButton.disabled = true;
                cancelButton.disabled = true;
                actionButton.textContent = "Purchasing…";
                rpc("kfics_purchase_upgrade", { p_upgrade_key: upgrade.key }, function (purchaseError, result) {
                  if (purchaseError) {
                    confirmation.style.display = "none";
                    confirmButton.disabled = false;
                    cancelButton.disabled = false;
                    actionButton.disabled = false;
                    actionButton.textContent = "Unlock for " + upgrade.price + " XP";
                    status.textContent = purchaseError.message || "Purchase failed.";
                    return;
                  }
                  load(upgrade.name + " unlocked. You now have " + formatXp(result && result.xp) + " XP.");
                });
              };
              confirmation.appendChild(question);
              confirmation.appendChild(confirmButton);
              confirmation.appendChild(cancelButton);
              upgradeCard.appendChild(confirmation);
            }
            confirmation.style.display = "block";
            confirmButton.disabled = false;
            cancelButton.disabled = false;
            status.textContent = "Confirm your XP purchase below.";
          };
        }(item, button, card));
        card.appendChild(title); card.appendChild(desc); card.appendChild(price); card.appendChild(button); list.appendChild(card);
      }
      if (!upgrades.length) status.textContent = "No upgrades are available right now.";
      else if (!message) status.textContent = "Choose an upgrade. Owned items stay unlocked.";
    });
  }
  load();
})();
