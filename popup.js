document.addEventListener("DOMContentLoaded", () => {
  const groupBtn = document.getElementById("groupTabs");
  const ungroupBtn = document.getElementById("ungroupTabs");
  const saveBtn = document.getElementById("saveGroups");
  const folderInput = document.getElementById("folderName");
  const status = document.getElementById("statusMessage");

  // Prefill with today's date using DomainSense prefix
  const today = new Date();
  const dateStr = today.toISOString().slice(0, 10); // YYYY-MM-DD
  folderInput.value = `DomainSense ${dateStr}`;
  folderInput.classList.remove("user-edited");

  // Mark input as user-edited when they type
  folderInput.addEventListener("input", () => {
    folderInput.classList.add("user-edited");
  });

  function setStatus(message, color) {
    status.textContent = message;
    status.style.color = color;
  }

  groupBtn.addEventListener("click", () => {
    setStatus("", "");
    chrome.runtime.sendMessage({ type: "GROUP_TABS" }, (response) => {
      if (chrome.runtime.lastError) {
        console.error("Runtime error:", chrome.runtime.lastError.message);
        setStatus("Error: Could not group tabs.", "#dc2626"); // red
        return;
      }
      if (!response || !response.success) {
        const err = response && response.error ? response.error : "Unknown error";
        console.error("Failed to group tabs:", err);
        setStatus("Error: Could not group tabs.", "#dc2626");
        return;
      }
      setStatus("Tabs grouped by domain.", "#047857"); // green
    });
  });

  ungroupBtn.addEventListener("click", () => {
    setStatus("", "");
    chrome.runtime.sendMessage({ type: "UNGROUP_TABS" }, (response) => {
      if (chrome.runtime.lastError) {
        console.error("Runtime error:", chrome.runtime.lastError.message);
        setStatus("Error: Could not ungroup tabs.", "#dc2626");
        return;
      }
      if (!response || !response.success) {
        const err = response && response.error ? response.error : "Unknown error";
        console.error("Failed to ungroup tabs:", err);
        setStatus("Error: Could not ungroup tabs.", "#dc2626");
        return;
      }
      setStatus("All tabs ungrouped.", "#047857");
    });
  });

  saveBtn.addEventListener("click", () => {
    const folderName = folderInput.value || "";
    setStatus("Saving tab groups to bookmarks...", "#6b7280"); // grey

    chrome.runtime.sendMessage(
      {
        type: "SAVE_GROUPS_TO_BOOKMARKS",
        folderName
      },
      (response) => {
        if (chrome.runtime.lastError) {
          console.error("Runtime error:", chrome.runtime.lastError.message);
          setStatus("Error: Could not save tabs.", "#dc2626");
          return;
        }

        if (!response || !response.success) {
          const err = response && response.error ? response.error : "Unknown error";
          console.error("Failed to save tab groups:", err);
          setStatus("Error: Could not save tabs.", "#dc2626");
          return;
        }

        if (response.noGroups) {
          setStatus("No tab groups found to save.", "#6b7280"); // grey
          return;
        }

        const title = response.folderTitle || "(unknown folder)";
        setStatus(
          `Saved! Bookmarks folder created under “Other bookmarks” → ${title}`,
          "#047857" // green
        );
      }
    );
  });
});

