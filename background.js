// Helper: extract root domain (e.g., https://www.google.com -> "google")
function getRootDomain(urlString) {
  try {
    const url = new URL(urlString);
    let host = url.hostname.replace(/^www\./, "");

    const parts = host.split(".");
    if (parts.length === 1) {
      // localhost or similar
      return host;
    }

    // Simple brand-style root: first label (google.com -> google, bbc.co.uk -> bbc)
    return parts[0];
  } catch (e) {
    return null;
  }
}

// Group tabs by domain: singles first, grouped domains at the end
async function groupTabsByDomain() {
  const tabs = await chrome.tabs.query({ currentWindow: true });

  const domainToTabIds = Object.create(null);
  const singleTabIds = [];

  for (const tab of tabs) {
    if (
      !tab.url ||
      tab.url.startsWith("chrome://") ||
      tab.url.startsWith("chrome-extension://") ||
      tab.url.startsWith("about:")
    ) {
      continue;
    }

    const root = getRootDomain(tab.url);
    if (!root) continue;

    if (!domainToTabIds[root]) {
      domainToTabIds[root] = [];
    }
    domainToTabIds[root].push(tab.id);
  }

  const groupedDomains = [];

  // Separate single-tab domains from those with multiple tabs
  for (const [domain, ids] of Object.entries(domainToTabIds)) {
    if (ids.length === 1) {
      singleTabIds.push(ids[0]);
    } else {
      groupedDomains.push(domain);
    }
  }

  // Build new tab order: singles first, then grouped domains
  const newTabOrder = singleTabIds.slice();
  for (const domain of groupedDomains) {
    newTabOrder.push(...domainToTabIds[domain]);
  }

  // Reorder tabs deterministically – safe to run multiple times
  for (let i = 0; i < newTabOrder.length; i++) {
    const tabId = newTabOrder[i];
    try {
      await chrome.tabs.move(tabId, { index: i });
    } catch (e) {
      // Tab might have been closed; ignore
      console.warn("Tab move failed:", e && e.message ? e.message : e);
    }
  }

  // Create groups for multi-tab domains.
  // chrome.tabs.group automatically removes tabs from any previous group.
  for (const domain of groupedDomains) {
    const ids = domainToTabIds[domain];
    if (!ids || ids.length === 0) continue;

    try {
      const groupId = await chrome.tabs.group({ tabIds: ids });
      await chrome.tabGroups.update(groupId, {
        title: domain,
        color: "blue"
      });
    } catch (e) {
      console.warn("Grouping failed:", e && e.message ? e.message : e);
    }
  }
}

// Ungroup all tabs in the current window
async function ungroupAllTabs() {
  const tabs = await chrome.tabs.query({ currentWindow: true });
  const allIds = tabs.map((t) => t.id);
  if (!allIds.length) return;

  try {
    await chrome.tabs.ungroup(allIds);
  } catch (e) {
    console.warn("Ungroup failed:", e && e.message ? e.message : e);
  }
}

// Save all tab groups as bookmarks under a folder name
// If folderNameFromPopup is empty, use "DomainSense YYYY-MM-DD"
async function saveTabGroupsToBookmarks(folderNameFromPopup) {
  const tabs = await chrome.tabs.query({ currentWindow: true });

  // Map: groupId -> [tabs]
  const groupsMap = new Map();
  for (const tab of tabs) {
    if (tab.groupId === undefined || tab.groupId === -1) {
      continue; // skip ungrouped tabs
    }

    if (!groupsMap.has(tab.groupId)) {
      groupsMap.set(tab.groupId, []);
    }
    groupsMap.get(tab.groupId).push(tab);
  }

  if (groupsMap.size === 0) {
    // No tab groups present
    return { folderTitle: null, noGroups: true };
  }

  const today = new Date();
  const dateStr = today.toISOString().slice(0, 10); // YYYY-MM-DD

  const folderTitle =
    folderNameFromPopup && folderNameFromPopup.trim().length > 0
      ? folderNameFromPopup.trim()
      : `DomainSense ${dateStr}`;

  // "2" is typically the "Other bookmarks" root in Chrome
  const parentFolder = await chrome.bookmarks.create({
    parentId: "2",
    title: folderTitle
  });

  // For each group, create a subfolder with the group title and save its tabs
  for (const [groupId, groupTabs] of groupsMap.entries()) {
    let groupTitle = `Group ${groupId}`;
    try {
      const group = await chrome.tabGroups.get(groupId);
      if (group && group.title) {
        groupTitle = group.title;
      }
    } catch (e) {
      console.warn("Unable to read tab group:", e && e.message ? e.message : e);
    }

    const groupFolder = await chrome.bookmarks.create({
      parentId: parentFolder.id,
      title: groupTitle
    });

    for (const tab of groupTabs) {
      if (
        !tab.url ||
        tab.url.startsWith("chrome://") ||
        tab.url.startsWith("chrome-extension://") ||
        tab.url.startsWith("about:")
      ) {
        continue; // don't bookmark internal URLs
      }

      await chrome.bookmarks.create({
        parentId: groupFolder.id,
        title: tab.title || tab.url,
        url: tab.url
      });
    }
  }

  return { folderTitle, noGroups: false };
}

// Message handler from popup
chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (!message || !message.type) return;

  if (message.type === "GROUP_TABS") {
    groupTabsByDomain()
      .then(() => sendResponse({ success: true }))
      .catch((err) => {
        console.error("Error grouping tabs:", err);
        sendResponse({
          success: false,
          error: err && err.toString ? err.toString() : String(err)
        });
      });
    return true; // keep channel open for async
  }

  if (message.type === "UNGROUP_TABS") {
    ungroupAllTabs()
      .then(() => sendResponse({ success: true }))
      .catch((err) => {
        console.error("Error ungrouping tabs:", err);
        sendResponse({
          success: false,
          error: err && err.toString ? err.toString() : String(err)
        });
      });
    return true;
  }

  if (message.type === "SAVE_GROUPS_TO_BOOKMARKS") {
    const folderName = message.folderName || "";
    saveTabGroupsToBookmarks(folderName)
      .then((result) => {
        sendResponse({
          success: true,
          folderTitle: result.folderTitle,
          noGroups: result.noGroups
        });
      })
      .catch((err) => {
        console.error("Error saving groups to bookmarks:", err);
        sendResponse({
          success: false,
          error: err && err.toString ? err.toString() : String(err)
        });
      });
    return true;
  }
});

