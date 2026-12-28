'use strict';
// Motion shared by the demos. Written to feel like the real map in webapp/: the drawer, the rubber segment
// and the event cards. Everything lands on its final state at once when reduced motion is on.
// The state in the page always changes first and the animation follows, so an interrupted one cannot leave a wrong icon.

const still = matchMedia('(prefers-reduced-motion: reduce)');
const glide = 'cubic-bezier(.22,1,.36,1)';

/** Play the greeting once. A tap, keyboard activation or mouse re-entry can replay it. */
function setupGreeting(headline) {
  const seal = headline.querySelector('.seal');
  // Keep the individually animated characters together in the accessible name.
  const title = headline.querySelector('h1');
  title.setAttribute('aria-label', title.textContent.trim());
  const play = (mode = 'replay') => {
    // A first tap during the intro adds the thought bubble without restarting the nod.
    if (still.matches || headline.dataset.asking === 'replay' || headline.dataset.asking === mode) return;
    headline.dataset.asking = mode;
    const parts = headline.getAnimations({subtree:true});
    // A motion preference change can cancel the sequence halfway through.
    Promise.allSettled(parts.map(part => part.finished)).then(() => {
      if (headline.dataset.asking === mode) delete headline.dataset.asking;
    });
  };
  seal.disabled = still.matches;
  still.addEventListener('change', () => { seal.disabled = still.matches; });
  seal.addEventListener('click', () => play());
  headline.addEventListener('pointerenter', e => { if (e.pointerType === 'mouse') play(); });
  // Opened in a background tab, the greeting waits until someone is looking.
  const greet = () => {
    if (document.hidden) document.addEventListener('visibilitychange', greet, {once:true});
    else play('intro');
  };
  document.fonts.ready.then(greet);
}
setupGreeting(document.querySelector('.headline'));

/** Replace the face of a marker by turning it over. The old face is a short-lived copy on top. */
function turnFace(host, html, delay = 0) {
  const old = host.firstElementChild;
  host.querySelectorAll('.ghost').forEach(el => el.remove());
  const box = document.createElement('template');
  box.innerHTML = html;
  const next = box.content.firstElementChild;
  old.replaceWith(next);
  if (still.matches || !host.offsetWidth) return;
  old.classList.add('ghost');
  old.classList.remove('live');
  next.after(old);
  // rotate is separate from transform, which the selected marker already uses.
  old.animate([{rotate:'y 0deg'}, {rotate:'y 90deg'}], {duration:130, delay, easing:'ease-in', fill:'both'}).onfinish = () => old.remove();
  next.animate([{rotate:'y -90deg'}, {rotate:'y 0deg'}], {duration:240, delay:delay + 130, easing:glide, fill:'backwards'});
}
function popIn(node) {
  if (!still.matches) node.animate([{scale:.5, opacity:0}, {scale:1, opacity:1}], {duration:260, easing:glide});
}
/** Fade a node out and remove it. It must already be out of the way of clicks and the keyboard. */
function popOut(node) {
  if (still.matches || !node.offsetWidth) { node.remove(); return; }
  node.inert = true;
  node.animate([{scale:1, opacity:1}, {scale:.5, opacity:0}], {duration:180, easing:'ease-in', fill:'forwards'}).onfinish = () => node.remove();
}

/** Digits that changed roll up or down, like the counts in the real list. */
function roll(el, value) {
  const before = el.dataset.value, text = String(value);
  if (before === text) return;
  el.dataset.value = text;
  el.textContent = text;
  if (before === undefined || still.matches || !el.offsetWidth) return;
  const up = Number(text) > Number(before) ? 1 : -1;
  const old = before.padStart(text.length, ' ');
  el.replaceChildren(...[...text].map((digit, i) => {
    const slot = document.createElement('span');
    slot.className = 'digit';
    slot.textContent = digit;
    const was = old[i + old.length - text.length];
    if (was !== digit) {
      const gone = document.createElement('i');
      gone.dataset.digit = was;
      gone.ariaHidden = 'true';
      slot.append(gone);
      const timing = {duration:300, easing:glide};
      slot.animate([{translate:'0 ' + up * 70 + '%', opacity:.2}, {translate:'0 0', opacity:1}], timing);
      gone.animate([{translate:'0 ' + up * -70 + '%', opacity:.7}, {translate:'0 ' + up * -140 + '%', opacity:0}], timing).onfinish = () => gone.remove();
    }
    return slot;
  }));
}

/** Run a change to a keyed list. Rows that stay slide to their new place, new ones fade in, others fade out. */
function shiftRows(list, change) {
  const rows = () => [...list.querySelectorAll('[data-row]:not(.leaving)')];
  list.querySelectorAll('.leaving').forEach(el => el.remove());
  const visible = !still.matches && list.offsetWidth > 0;
  const frame = list.getBoundingClientRect();
  const before = new Map(rows().map(el => [el, el.getBoundingClientRect()]));
  change();
  if (!visible) return;
  const seen = r => r.bottom > frame.top && r.top < frame.bottom && r.right > frame.left && r.left < frame.right;
  for (const el of rows()) {
    const a = before.get(el), b = el.getBoundingClientRect();
    if (!a) { if (seen(b)) el.animate([{opacity:0}, {opacity:1}], {duration:260, delay:90, fill:'backwards'}); continue; }
    const dx = a.left - b.left, dy = a.top - b.top;
    if ((dx || dy) && (seen(a) || seen(b))) el.animate([{translate:dx + 'px ' + dy + 'px'}, {translate:'0 0'}], {duration:340, easing:glide});
  }
  const now = list.getBoundingClientRect();
  for (const [el, a] of before) {
    if (el.isConnected || !seen(a)) continue;
    const ghost = el;
    ghost.classList.add('leaving');
    ghost.removeAttribute('data-row');
    ghost.inert = true;
    Object.assign(ghost.style, {left:a.left - now.left - list.clientLeft + list.scrollLeft + 'px', top:a.top - now.top - list.clientTop + list.scrollTop + 'px', width:a.width + 'px', height:a.height + 'px'});
    list.append(ghost);
    ghost.animate([{opacity:1}, {opacity:0}], {duration:150, fill:'forwards'}).onfinish = () => ghost.remove();
  }
}

/** The block behind the chosen option stretches over to the next one and can be dragged or flicked.
 * Same motion as webapp/src/components/Segmented.tsx. */
function rubberSwitch(track) {
  const block = document.createElement('span');
  block.className = 'segmentBlock';
  block.ariaHidden = 'true';
  block.innerHTML = '<i><i><i></i></i></i>';
  track.append(block);
  const buttons = () => [...track.querySelectorAll('button')];
  const chosen = () => buttons().findIndex(b => b.getAttribute('aria-pressed') === 'true');
  let slots = [], at = chosen(), drag = null, settling, swallow = false;
  const draw = ([left, right]) => {
    block.style.setProperty('--left', left + 'px');
    block.style.setProperty('--right', right + 'px');
  };
  const mark = near => {
    track.toggleAttribute('data-held', near !== null);
    buttons().forEach((b, i) => b.toggleAttribute('data-near', i === near));
  };
  const measure = () => {
    const box = block.getBoundingClientRect();
    if (!box.width) return;
    slots = buttons().map(b => { const r = b.getBoundingClientRect(); return [r.left - box.left, r.right - box.left]; });
    block.style.setProperty('--track', box.width + 'px');
    if (slots[at] && !drag?.held) draw(slots[at]);
  };
  const travel = to => {
    if (!slots[to]) { at = to; return; }
    // The edge in front leaves first and the other one follows.
    if (to !== at) block.dataset.go = to < at ? 'left' : 'right';
    at = to;
    draw(slots[to]);
    clearTimeout(settling);
    settling = setTimeout(() => delete block.dataset.go, 480);
  };
  const rubber = (over, width) => (over * width * .55) / (width + .55 * Math.abs(over));
  const heldAt = (left, width, all) => {
    const last = all - width;
    if (left < 0) return [0, width - rubber(-left, width)];
    if (left > last) return [last + rubber(left - last, width), all];
    return [left, left + width];
  };
  const landing = (held, speed) => {
    const middle = (held[0] + held[1]) / 2 + speed * 120;
    const away = slots.map(([l, r]) => Math.abs((l + r) / 2 - middle));
    const near = away.indexOf(Math.min(...away));
    if (near !== at || Math.abs(speed) < .11) return near;
    return Math.min(slots.length - 1, Math.max(0, near + Math.sign(speed)));
  };
  track.addEventListener('pointerdown', e => {
    swallow = false;
    if (!e.isPrimary || e.button !== 0) return;
    const slot = slots[at], x = e.clientX - block.getBoundingClientRect().left;
    if (slot && x >= slot[0] && x <= slot[1]) drag = {id:e.pointerId, x:e.clientX, y:e.clientY, slot, held:null, path:[]};
  });
  track.addEventListener('pointermove', e => {
    if (!drag || e.pointerId !== drag.id) return;
    const by = e.clientX - drag.x;
    if (!drag.held) {
      const up = Math.abs(e.clientY - drag.y);
      if (Math.max(Math.abs(by), up) < 4) return;
      if (up > Math.abs(by)) { drag = null; return; }
      track.setPointerCapture(e.pointerId);
      delete block.dataset.go;
    }
    drag.path = [...drag.path.filter(([t]) => e.timeStamp - t < 100), [e.timeStamp, e.clientX]];
    drag.held = heldAt(drag.slot[0] + by, drag.slot[1] - drag.slot[0], block.clientWidth);
    draw(drag.held);
    mark(landing(drag.held, 0));
  });
  const drop = (e, cancelled) => {
    const d = drag;
    if (!d || e.pointerId !== d.id) return;
    drag = null;
    if (!d.held) return;
    mark(null);
    swallow = true;
    setTimeout(() => swallow = false);
    const path = d.path.filter(([t]) => e.timeStamp - t < 100), a = path[0], b = path.at(-1);
    const to = cancelled ? at : landing(d.held, a && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0);
    if (to === at) { block.dataset.go = d.held[0] > slots[at][0] ? 'left' : 'right'; travel(at); }
    else buttons()[to].click();
  };
  track.addEventListener('pointerup', e => drop(e, false));
  track.addEventListener('pointercancel', e => drop(e, true));
  // The release of a drag is not a press. The click sent by drop() itself is not trusted, so it passes.
  track.addEventListener('click', e => { if (swallow && e.isTrusted) { e.stopPropagation(); e.preventDefault(); } }, true);
  measure();
  const watch = new ResizeObserver(measure);
  watch.observe(track);
  buttons().forEach(b => watch.observe(b));
  track.moveSelection = () => travel(chosen());
}

/** The phone drawer. Below full height any vertical drag moves it. At full height the text scrolls, and pulling
 * down from its top lowers the drawer. It is laid out once at full height and only moved, as in the real map. */
function makeDrawer(host, changed) {
  const names = ['peek', 'half', 'full'];
  const probe = document.createElement('i');
  probe.className = 'halfProbe';
  probe.ariaHidden = 'true';
  host.before(probe);
  let y = 0, stops = [0, 0, 0], frame = 0, held = null, swallow = false;
  // On a wide screen the same element is a side panel.
  const active = () => !!host.querySelector('.grip')?.offsetHeight;
  const level = () => names.indexOf(host.dataset.snap);
  const place = value => { y = value; host.style.setProperty('--drop', value.toFixed(1) + 'px'); };
  const measure = () => {
    const full = host.offsetHeight;
    stops = [full - 145, Math.max(0, full - probe.offsetHeight), 0];
    host.style.setProperty('--below', stops[level()] + 'px');
  };
  const stop = () => { cancelAnimationFrame(frame); frame = 0; };
  const settle = speed => {
    stop();
    const to = stops[level()];
    if (still.matches || !active()) { place(to); return; }
    // Critically damped spring that starts at the speed of the finger.
    const w = 17, from = y - to, push = speed * 1000 + w * from, start = performance.now();
    const step = now => {
      const t = Math.max(0, now - start) / 1000, off = (from + push * t) * Math.exp(-w * t);
      if (t > .12 && Math.abs(off) < .4) { frame = 0; place(to); return; }
      place(to + off);
      frame = requestAnimationFrame(step);
    };
    frame = requestAnimationFrame(step);
  };
  const snap = (n, speed = 0) => {
    const was = level();
    host.dataset.snap = names[n];
    if (n < 2) host.scrollTop = 0;
    measure();
    settle(speed);
    if (was !== n) changed(n);
  };
  const begin = (x, top) => {
    swallow = false;
    held = active() ? {x, top, y, on:false, dead:false, path:[]} : null;
  };
  /** True when the drawer takes this movement, so the page must not scroll. */
  const move = (x, top, time) => {
    const d = held;
    if (!d || d.dead) return false;
    if (!d.on) {
      const dx = Math.abs(x - d.x), dy = top - d.top;
      if (Math.max(dx, Math.abs(dy)) < 5) return level() < 2 || (dy > 0 && dy >= dx && host.scrollTop <= 0);
      // Sideways is for the card. At full height the text scrolls unless it is at its top and pulled down.
      if (dx > Math.abs(dy) || (level() === 2 && (dy < 0 || host.scrollTop > 0))) { d.dead = true; return false; }
      d.on = true;
      d.top = top;
      stop();
      d.y = y;
      host.classList.add('held');
    }
    const next = d.y + top - d.top, end = stops[0];
    place(next < 0 ? next * .25 : next > end ? end + (next - end) * .25 : next);
    d.path = [...d.path.filter(([t]) => time - t < 140), [time, top]];
    return true;
  };
  const end = time => {
    const d = held;
    held = null;
    if (!d?.on) return;
    host.classList.remove('held');
    swallow = true;
    setTimeout(() => swallow = false, 60);
    const path = d.path.filter(([t]) => time - t < 140), a = path[0], b = path.at(-1);
    const speed = a && b[0] > a[0] ? (b[1] - a[1]) / (b[0] - a[0]) : 0;
    const aim = y + speed * 180;
    const away = stops.map(s => Math.abs(s - aim));
    let to = away.indexOf(Math.min(...away));
    // A short flick still moves on by one.
    if (to === level() && Math.abs(speed) > .25) to = Math.min(2, Math.max(0, to - Math.sign(speed)));
    snap(to, Math.max(-3, Math.min(3, speed)));
  };
  // Fingers use touch events: only they can keep the browser from scrolling once the direction is known.
  host.addEventListener('touchstart', e => { if (e.touches.length === 1) begin(e.touches[0].clientX, e.touches[0].clientY); else end(e.timeStamp); }, {passive:true});
  host.addEventListener('touchmove', e => {
    if (move(e.touches[0].clientX, e.touches[0].clientY, e.timeStamp) && e.cancelable) e.preventDefault();
  }, {passive:false});
  for (const name of ['touchend', 'touchcancel']) host.addEventListener(name, e => end(e.timeStamp));
  host.addEventListener('pointerdown', e => {
    // Leave the report text to the mouse, so it can be selected.
    if (e.pointerType !== 'touch' && e.button === 0 && !e.target.closest('.visit')) begin(e.clientX, e.clientY);
  });
  host.addEventListener('pointermove', e => {
    if (e.pointerType === 'touch' || !held) return;
    if (move(e.clientX, e.clientY, e.timeStamp) && held.on) host.setPointerCapture(e.pointerId);
  });
  for (const name of ['pointerup', 'pointercancel']) host.addEventListener(name, e => { if (e.pointerType !== 'touch') end(e.timeStamp); });
  host.addEventListener('dragstart', e => e.preventDefault());
  host.addEventListener('click', e => {
    if (swallow && e.isTrusted) { e.stopPropagation(); e.preventDefault(); return; }
    if (e.target.closest('.grip')) snap((level() + 1) % 3);
  }, true);
  host.addEventListener('focusin', e => { if (!e.target.closest('.grip') && e.target.matches(':focus-visible') && active()) snap(2); });
  const watch = new ResizeObserver(() => { if (held?.on || !host.offsetHeight) return; measure(); if (!frame) place(stops[level()]); });
  watch.observe(host.parentElement);
  watch.observe(probe);
  return {
    snap,
    /** Back to the middle for a new shop. rise: come up from below the edge. */
    reset(rise = false) {
      held = null;
      host.classList.remove('held');
      host.dataset.snap = 'half';
      host.scrollTop = 0;
      measure();
      stop();
      if (rise && !still.matches && active()) { place(host.offsetHeight); settle(0); }
      else place(stops[1]);
    }
  };
}

/** Split an answer into short pieces that can be shown one after another. The text keeps its place from the start,
 * so nothing jumps. Links and buttons appear whole. */
function streamPieces(block) {
  const pieces = [];
  const walk = node => {
    for (const child of [...node.childNodes]) {
      if (child.nodeType === Node.TEXT_NODE) {
        const parts = child.textContent.match(/[A-Za-z0-9.–°#&%,/-]+\s*|[^A-Za-z0-9]{1,2}/g);
        if (!parts) continue;
        const made = parts.map(text => { const el = document.createElement('span'); el.className = 'piece'; el.textContent = text; return el; });
        child.replaceWith(...made);
        pieces.push(...made);
      } else if (child.matches?.('a,button')) { child.classList.add('piece'); pieces.push(child); }
      else if (child.nodeType === Node.ELEMENT_NODE) walk(child);
    }
  };
  walk(block);
  return pieces;
}
function showPiece(el) {
  el.classList.add('on');
  el.closest('mark')?.classList.add('on');
}
/** Put plain text back, so copying and searching work as usual. */
function joinPieces(root) {
  root.querySelectorAll('.piece').forEach(el => {
    if (el.matches('a,button')) el.classList.remove('piece', 'on');
    else el.replaceWith(...el.childNodes);
  });
  root.normalize();
}

/** The card leans a little towards the mouse and a soft light follows it. */
function leanCard(card) {
  card.addEventListener('pointermove', e => {
    if (e.pointerType !== 'mouse' || still.matches) return;
    const box = card.getBoundingClientRect(), within = n => Math.min(1, Math.max(0, n));
    const x = within((e.clientX - box.left) / box.width), y = within((e.clientY - box.top) / box.height);
    card.style.setProperty('--x', x * 100 + '%');
    card.style.setProperty('--y', y * 100 + '%');
    card.style.setProperty('--tilt-x', (.5 - y) * 8 + 'deg');
    card.style.setProperty('--tilt-y', (x - .5) * 8 + 'deg');
  });
  card.addEventListener('pointerleave', () => ['--x', '--y', '--tilt-x', '--tilt-y'].forEach(name => card.style.removeProperty(name)));
}
