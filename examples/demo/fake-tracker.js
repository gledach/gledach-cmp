// Simulates an analytics library: sets a first-party cookie and sends a hit.
document.cookie = "_fa_id=" + Math.random().toString(36).slice(2) + "; Path=/; Max-Age=3600";
fetch("/collect?t=analytics&p=" + encodeURIComponent(location.pathname), { credentials: "include" });
window.__fakeTrackerLoaded = true;
