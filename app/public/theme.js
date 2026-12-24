// The theme before the first paint, so that a dark choice never flashes light. A file of its own, loaded first in
// the head: the app's content rules allow no script written in the page.
{
  const theme = localStorage.getItem("snowmappy.theme");
  document.documentElement.dataset.theme = theme === "dark" || (theme !== "light" && matchMedia("(prefers-color-scheme: dark)").matches) ? "dark" : "light";
}
