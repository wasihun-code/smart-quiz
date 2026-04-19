(function () {
  let currentViewId = "importSection";

  function showView(viewId) {
    currentViewId = viewId;
    document.querySelectorAll(".view-section").forEach((section) => {
      section.classList.toggle("d-none", section.id !== viewId);
    });
    document.querySelectorAll(".nav-view-btn").forEach((button) => {
      const active = button.dataset.view === viewId;
      button.classList.toggle("active", active);
    });
    
    if (viewId === "subjectsSection" && window.SmartCollections) {
      window.SmartCollections.refreshData();
    }
  }

  // Swipe Gesture Handling
  let touchStartX = 0;
  let touchStartY = 0;
  const SWIPE_THRESHOLD = 80;

  document.getElementById("appContent").addEventListener("touchstart", (e) => {
    touchStartX = e.changedTouches[0].screenX;
    touchStartY = e.changedTouches[0].screenY;
  }, { passive: true });

  document.getElementById("appContent").addEventListener("touchend", (e) => {
    const touchEndX = e.changedTouches[0].screenX;
    const touchEndY = e.changedTouches[0].screenY;
    const dX = touchEndX - touchStartX;
    const dY = touchEndY - touchStartY;

    // Ensure it's a horizontal swipe and not a vertical scroll
    if (Math.abs(dX) > SWIPE_THRESHOLD && Math.abs(dX) > Math.abs(dY)) {
      if (dX > 0) {
        // Swipe Right
        if (currentViewId === "importSection") showView("subjectsSection");
      } else {
        // Swipe Left
        if (currentViewId === "subjectsSection") showView("importSection");
      }
    }
  }, { passive: true });

  function applyTheme(theme) {
    document.documentElement.setAttribute("data-bs-theme", theme);
    document.getElementById("themeIcon").textContent = theme === "dark" ? "☾" : "☀";
    window.localStorage.setItem("theme", theme);
  }

  function initTheme() {
    const saved = window.localStorage.getItem("theme");
    const preferred = window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
    applyTheme(saved || preferred);
  }

  function isTypingTarget(target) {
    const tagName = (target.tagName || "").toLowerCase();
    return tagName === "input" || tagName === "textarea" || tagName === "select" || target.isContentEditable;
  }

  document.querySelectorAll(".nav-view-btn").forEach((button) => {
    button.addEventListener("click", () => showView(button.dataset.view));
  });

  document.getElementById("themeToggle").addEventListener("click", () => {
    const current = document.documentElement.getAttribute("data-bs-theme");
    applyTheme(current === "dark" ? "light" : "dark");
  });

  document.addEventListener("keydown", (event) => {
    const key = event.key;
    const lower = key.toLowerCase();

    // Quiz shortcuts have priority if quiz is active
    if (window.SmartQuiz && window.SmartQuiz.handleNavigationShortcut(key)) {
      event.preventDefault();
      return;
    }

    if (isTypingTarget(event.target)) {
      return;
    }

    if (lower === "i") {
      event.preventDefault();
      showView("importSection");
    } else if (lower === "s") {
      event.preventDefault();
      showView("subjectsSection");
    }
  });

  initTheme();
  showView("importSection");

  window.AppUI = { showView };
})();
