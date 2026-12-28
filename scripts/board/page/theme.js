// Runs before the first paint, so a saved theme never flashes.
try {
  const theme = localStorage.getItem("board-theme");
  if (theme) document.documentElement.dataset.theme = theme;
} catch {
  // Storage is blocked: follow the system.
}
