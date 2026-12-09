/* Flamingo motion engine.
   Reads its curves and durations from the CSS tokens in css/motion.css, so CSS and JS motion stay in step.
   app.js re-renders by morphing the DOM; before each morph it takes rects(), after it calls fx():
   - keyed elements (data-k) that moved slide from their old place (FLIP, composited transforms only)
   - new keyed elements rise in; a new view staggers its first sections in
   - removed keyed elements fade out where they were, as fixed-position ghosts
   data-fx on an element picks its entrance: fade, pop, view, css (CSS handles it). data-noexit skips the exit ghost.
   Everything respects prefers-reduced-motion: moves are skipped and entrances become short fades. */
window.Motion = (() => {
  const RM = matchMedia('(prefers-reduced-motion: reduce)');
  const css = getComputedStyle(document.documentElement);
  const tok = (name, fallback) => css.getPropertyValue(name).trim() || fallback;
  const ms = (name, fallback) => parseFloat(tok(name, fallback)) || parseFloat(fallback);
  const EASE = tok('--ease', 'cubic-bezier(.2,.8,.2,1)');
  const EXIT = tok('--ease-in', 'cubic-bezier(.4,0,1,1)');
  const SPRING = tok('--spring', 'cubic-bezier(.34,1.4,.64,1)');
  const D = {
    press: ms('--d-press', '120'),
    in: ms('--d-in', '220'),
    move: ms('--d-move', '320'),
    out: ms('--d-out', '160'),
    stagger: ms('--stagger', '35'),
  };

  const upK = (el) => el.parentElement?.closest('[data-k]');

  function rects(root) {
    const m = new Map();
    for (const el of root.querySelectorAll('[data-k]')) m.set(el.dataset.k, [el, el.getBoundingClientRect()]);
    return m;
  }

  /* a fresh view: its top-level sections rise in one after another (at most 6 staggered, the rest together) */
  function stagger(view) {
    const kids = [...view.children].filter((c) => c.offsetParent !== null);
    kids.slice(0, 8).forEach((c, i) => {
      c.animate(
        [{ opacity: 0, transform: 'translateY(8px)' }, { opacity: 1, transform: 'none' }],
        { duration: D.in + 40, delay: Math.min(i, 6) * D.stagger, easing: EASE, fill: 'backwards' },
      );
    });
  }

  function enter(el, rm) {
    const t = el.dataset.fx;
    if (t === 'css') return;
    if (rm) return el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 150 });
    if (t === 'view') {
      el.animate([{ opacity: 0 }, { opacity: 1 }], { duration: D.in, easing: EASE });
      if (el.classList.contains('view')) stagger(el);
      return;
    }
    const kf =
      t === 'fade' ? [{ opacity: 0 }, { opacity: 1 }]
      : t === 'pop' ? [{ opacity: 0, transform: 'scale(.6)' }, { opacity: 1, transform: 'none' }]
      : [{ opacity: 0, transform: 'translateY(10px) scale(.97)' }, { opacity: 1, transform: 'none' }];
    el.animate(kf, { duration: t === 'pop' ? D.in + 60 : D.in + 30, easing: t === 'pop' ? SPRING : EASE });
  }

  function ghost(el, r) {
    const fade = ['fade', 'css', 'view'].includes(el.dataset.fx);
    el.removeAttribute('data-k');
    el.classList.add('ghost');
    Object.assign(el.style, {
      position: 'fixed', left: r.left + 'px', top: r.top + 'px', width: r.width + 'px', height: r.height + 'px',
      margin: '0', pointerEvents: 'none', zIndex: /scrim/.test(el.className) ? '36' : '19', boxSizing: 'border-box',
    });
    document.body.append(el);
    el.setAttribute('aria-hidden', 'true');
    el.animate(
      [{ opacity: 1, transform: 'none' }, { opacity: 0, transform: fade ? 'none' : 'scale(.95)' }],
      { duration: D.out, easing: EXIT, fill: 'forwards' },
    ).finished.then(() => el.remove(), () => el.remove());
  }

  function fx(root, prev) {
    const rm = RM.matches, fresh = new Set(), mv = new Map(), live = new Set();
    let ents = 0, gs = 0;
    for (const el of root.querySelectorAll('[data-k]')) {
      const k = el.dataset.k;
      live.add(k);
      if (el.parentElement?.closest('[data-nofx]')) continue;
      const p = prev.get(k), up = upK(el);
      if (!p) {
        fresh.add(el);
        if (!(up && fresh.has(up)) && ents++ < 40) enter(el, rm);
        continue;
      }
      if (rm) continue;
      const r = el.getBoundingClientRect(), [ax, ay] = (up && mv.get(up)) || [0, 0];
      const dx = p[1].left - r.left, dy = p[1].top - r.top;
      mv.set(el, [dx, dy]);
      const ex = dx - ax, ey = dy - ay;
      if (r.width && (Math.abs(ex) > 1 || Math.abs(ey) > 1) && Math.abs(ey) < innerHeight * 1.5)
        el.animate([{ transform: `translate(${ex}px,${ey}px)` }, { transform: 'none' }], { duration: D.move, easing: EASE, composite: 'add' });
    }
    if (rm) return;
    for (const [k, [el, r]] of prev) {
      if (live.has(k) || el.isConnected || el.hasAttribute('data-noexit') || el.tagName === 'TR' || !r.width) continue;
      const up = upK(el);
      if (up && !up.isConnected) continue;
      if (++gs > 12) break;
      ghost(el, r);
    }
  }

  /* sliding selection pill behind segmented controls and the side rail */
  function pills() {
    for (const c of document.querySelectorAll('[data-pill]')) {
      const p = c.querySelector(':scope>.pill');
      if (!p) continue;
      const on = c.querySelector(':scope>.on');
      if (!on || !on.offsetWidth) { p.style.opacity = '0'; continue; }
      const first = !p.style.width || p.style.opacity === '0';
      if (first) p.classList.add('np');
      p.style.opacity = '';
      p.style.width = on.offsetWidth + 'px';
      p.style.height = on.offsetHeight + 'px';
      p.style.transform = `translate(${on.offsetLeft}px,${on.offsetTop}px)`;
      if (first) { p.offsetWidth; p.classList.remove('np'); }
    }
  }

  /* a count changed: a small spring bump */
  function pulse(el) {
    if (RM.matches) return;
    el.animate([{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }], { duration: 280, easing: EASE });
  }

  /* jump-to highlight: scroll the element into view and ring it once */
  function flash(el) {
    el.scrollIntoView({ block: 'center', behavior: RM.matches ? 'auto' : 'smooth' });
    const on = '0 0 0 3px #E8436E,0 0 0 9px #E8436E33', off = '0 0 0 3px #E8436E00,0 0 0 9px #E8436E00';
    el.animate([{ boxShadow: on }, { boxShadow: on, offset: 0.6 }, { boxShadow: off }], { duration: 1600, easing: 'ease-out' });
  }

  function toastIn(d) {
    if (RM.matches) return;
    d.animate([{ opacity: 0, transform: 'translateY(14px) scale(.96)' }, { opacity: 1, transform: 'none' }], { duration: D.in + 60, easing: EASE });
  }

  function toastOut(d) {
    return d.animate(
      [{ opacity: 1 }, { opacity: 0, transform: 'translateY(8px) scale(.97)' }],
      { duration: RM.matches ? 1 : D.out, easing: EXIT, fill: 'forwards' },
    ).finished;
  }

  /* a refused action: the button shakes once */
  function shake(el) {
    if (RM.matches) return;
    el.animate(
      [{ transform: 'none' }, { transform: 'translateX(-6px)' }, { transform: 'translateX(5px)' }, { transform: 'translateX(-3px)' }, { transform: 'none' }],
      { duration: 300, easing: 'ease-out' },
    );
  }

  return { RM, EASE, EXIT, D, rects, fx, pills, pulse, flash, toastIn, toastOut, shake, stagger };
})();
