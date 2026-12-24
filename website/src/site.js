// SnowMapPy's home page: the menu, the recording, and the figures that step through a process.
// Without this file the page still reads whole: every step is shown, the recording has the
// browser's own controls, and nothing is hidden waiting to be revealed.
(() => {
  const root = document.documentElement;
  const full = root.dataset.motion === "full"; // may the page move? (set in the head, before the first paint)
  const $ = (q, el = document) => el.querySelector(q);
  const $$ = (q, el = document) => [...el.querySelectorAll(q)];

  /** Tell `change` whenever `el` comes into view or leaves it. */
  const watch = (el, change, threshold = 0.35) => {
    if (!("IntersectionObserver" in window)) return change(true);
    new IntersectionObserver(([entry]) => change(entry.isIntersecting), { threshold }).observe(el);
  };
  /** A button's icon and words. */
  const say = (button, icon, words) => {
    $("use", button).setAttribute("href", `#i-${icon}`);
    $("span", button).textContent = words;
  };

  // ---- the motion switch: the visitor's choice wins over the system's setting, as in the app
  for (const button of $$("[data-motion-switch]")) {
    button.hidden = false;
    button.textContent = full ? "Turn animations off" : "Turn animations on";
    button.addEventListener("click", () => {
      try {
        localStorage.setItem("snowmappy.motion", full ? "off" : "on");
      } catch {
        return; // no storage (a private window): the system's setting stays in charge
      }
      location.reload();
    });
  }

  // ---- the menu on a phone
  const nav = $(".nav");
  const toggle = $(".nav__toggle");
  const menu = (open) => {
    nav.classList.toggle("is-open", open);
    toggle.setAttribute("aria-expanded", String(open));
  };
  toggle.addEventListener("click", () => menu(!nav.classList.contains("is-open")));
  $("#nav-links").addEventListener("click", (event) => event.target.closest("a") && menu(false));
  addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !nav.classList.contains("is-open")) return;
    menu(false);
    toggle.focus();
  });

  // ---- parts that arrive as they come into view
  for (const el of $$("[data-reveal]")) watch(el, (seen) => seen && el.classList.add("in"), 0.12);

  // ---- the recording of the app: plays while it is in view, unless the page holds still or it was paused
  const video = $(".window__video");
  if (video) {
    const button = $(".window__toggle");
    let wanted = full;
    let visible = false;
    const sync = () => (wanted && visible ? video.play().catch(() => {}) : video.pause());
    const label = () => say(button, video.paused ? "play" : "pause", video.paused ? "Play the recording" : "Pause the recording");
    video.controls = false;
    button.hidden = false;
    video.addEventListener("play", label);
    video.addEventListener("pause", label);
    button.addEventListener("click", () => ((wanted = video.paused), sync()));
    watch(video, (seen) => ((visible = seen), sync()), 0.4);
  }

  // ---- the method: four steps, each showing what it fills in the sketch of one day
  const flow = $("[data-flow]");
  if (flow) {
    const items = $$(".flow__chart li", flow);
    const steps = $$(".step", flow);
    const gaps = flow.dataset.gaps.split(",").map(Number); // pixels without a value before each step, then after the last
    const number = $("[data-gaps-now]", flow);
    const button = $(".flow__play", flow);
    const dwell = parseFloat(getComputedStyle(flow).getPropertyValue("--dwell")) || 5600;
    let at = 0;
    let wanted = full;
    let visible = false;
    let next = 0;
    let count = 0;

    const show = (n) => {
      at = n;
      flow.dataset.step = n;
      items.forEach((li, i) => {
        li.classList.toggle("is-done", i + 1 < n);
        li.classList.toggle("is-on", i + 1 === n);
        $(".node", li).setAttribute("aria-current", i + 1 === n ? "step" : "false");
      });
      steps.forEach((step, i) => step.classList.toggle("is-on", i + 1 === n));
      // the count drops as the step's pixels clear
      clearTimeout(count);
      number.textContent = gaps[n - 1];
      if (gaps[n] !== gaps[n - 1]) count = setTimeout(() => (number.textContent = gaps[n]), full ? 1300 : 600);
    };
    const run = () => {
      clearTimeout(next);
      const playing = wanted && visible;
      flow.classList.remove("is-playing");
      if (playing) {
        void flow.offsetWidth; // start the step's progress line again
        flow.classList.add("is-playing");
        next = setTimeout(() => (show((at % steps.length) + 1), run()), dwell);
      }
      say(button, wanted ? "pause" : "play", wanted ? "Pause the steps" : "Play the steps");
    };
    items.forEach((li, i) => $(".node", li).addEventListener("click", () => ((wanted = false), show(i + 1), run())));
    button.hidden = false;
    button.addEventListener("click", () => ((wanted = !wanted), run()));
    show(1);
    watch(flow, (seen) => ((visible = seen), run()), 0.3);
  }

  // ---- the assistant: the six calls the example request takes, one after the other, then marked
  const relay = $("[data-relay]");
  if (relay) {
    const calls = $$("[data-call]", relay).sort((a, b) => a.dataset.call - b.dataset.call);
    const mark = (now) => calls.forEach((call, i) => (call.classList.toggle("is-called", call === now), call.classList.toggle("is-used", !now || i <= calls.indexOf(now))));
    let busy = false;
    if (!full) mark();
    else
      watch(relay, (seen) => {
        if (!seen || busy) return;
        busy = true;
        relay.classList.add("is-live");
        calls.forEach((call, i) => setTimeout(() => mark(call), 500 + i * 700));
        setTimeout(() => (mark(), relay.classList.remove("is-live"), (busy = false)), 500 + calls.length * 700);
      }, 0.5);
  }
})();
