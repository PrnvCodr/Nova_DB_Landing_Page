(() => {
  const PAD = 4;
  const SQUASH_MAX = 0.08;
  const SQUASH_DIV = 110;
  const SWELL = 1.03;
  const MIN_PENDING = 300;
  const SHAKE = [0, -5, 5, -3, 3, -1, 0];

  const clamp = (value, min, max) => Math.min(max, Math.max(min, value));

  const onColor = (hex) => {
    const raw = String(hex || '').replace('#', '');
    const full = raw.length === 3 ? [...raw].map((ch) => ch + ch).join('') : raw.slice(0, 6);
    const n = parseInt(full, 16);
    if (Number.isNaN(n)) return '#ffffff';
    const yiq = (((n >> 16) & 255) * 299 + ((n >> 8) & 255) * 587 + (n & 255) * 114) / 1000;
    return yiq >= 128 ? '#111111' : '#ffffff';
  };

  const velocityOf = (hist) => {
    if (hist.length < 2) return 0;
    const [t0, x0] = hist[0];
    const [t1, x1] = hist[hist.length - 1];
    return ((x1 - x0) / Math.max(1, t1 - t0)) * 1000;
  };

  const finePointer = () =>
    typeof window !== 'undefined' && !!window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;

  const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

  function createSlideCommit(mount, userOptions = {}) {
    if (!mount) return null;

    const opts = {
      label: 'Slide to launch',
      doneLabel: 'Started',
      errorLabel: 'Launch failed',
      onConfirm: undefined,
      onDone: undefined,
      onError: undefined,
      trackColor: '#1C1815',
      handleColor: '#FF6B2B',
      successColor: '#22c55e',
      dangerColor: '#e5484d',
      width: 280,
      height: 56,
      radius: 28,
      speed: 50,
      returnBounce: 0.38,
      landingDip: 0.026,
      holdMs: 2000,
      disabled: false,
      className: '',
      ...userOptions
    };

    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const GRIP = opts.height - PAD * 2;
    const INNER = opts.width - PAD * 2;
    const TRAVEL = Math.max(1, INNER - GRIP);
    const r = clamp(opts.radius, 0, opts.height / 2);
    const gripR = Math.max(0, r - PAD);
    const k = 260 + (clamp(opts.speed, 0, 100) / 100) * 640;
    const mass = 0.9;
    const critical = 2 * Math.sqrt(k * mass);
    const homeDamping = critical * (1 - clamp(opts.returnBounce, 0, 0.5));
    const fontSize = clamp(Math.round(opts.height * 0.25), 13, 17);
    const iconSize = Math.round(GRIP * 0.42);
    const tickSize = Math.round(GRIP * 0.38);

    let phase = 'idle';
    let held = false;
    let hot = false;
    let grip = null;
    let timer = 0;
    let homeTimer = 0;
    let runId = 0;
    let lastPercent = -1;

    // Animated state
    const state = {
      x: 0,
      vx: 0,
      anchor: 0,
      shown: 1,
      spin: 0,
      pulse: 1,
      shake: 0,
      doneOpacity: 0,
      doneScale: reduce ? 1 : 0.95
    };

    // Active animations map
    const anims = new Map();
    let raf = 0;
    let lastNow = performance.now();

    const root = document.createElement('div');
    root.className = `slide-commit${opts.className ? ` ${opts.className}` : ''}`;
    root.dataset.phase = phase;
    if (opts.disabled) root.dataset.disabled = '';
    root.style.width = `${opts.width}px`;
    root.style.height = `${opts.height}px`;
    root.style.setProperty('--sc-track', opts.trackColor);
    root.style.setProperty('--sc-ink', opts.handleColor);
    root.style.setProperty('--sc-ok', opts.successColor);
    root.style.setProperty('--sc-no', opts.dangerColor);
    root.style.setProperty('--sc-on-ink', onColor(opts.handleColor));
    root.style.setProperty('--sc-on-ok', onColor(opts.successColor));
    root.style.setProperty('--sc-on-no', onColor(opts.dangerColor));
    root.style.setProperty('--sc-radius', `${r}px`);
    root.style.setProperty('--sc-grip-r', `${gripR}px`);
    root.style.setProperty('--sc-pad', `${PAD}px`);
    root.style.setProperty('--sc-font', `${fontSize}px`);

    const track = document.createElement('div');
    track.className = 'slide-commit__track';

    const labelEl = document.createElement('span');
    labelEl.className = 'slide-commit__label';
    labelEl.setAttribute('aria-hidden', 'true');

    const plainText = document.createElement('span');
    plainText.className = 'slide-commit__text slide-commit__text--plain';
    plainText.textContent = opts.label;

    const errorText = document.createElement('span');
    errorText.className = 'slide-commit__text slide-commit__text--error';
    errorText.textContent = opts.errorLabel;

    labelEl.appendChild(plainText);
    labelEl.appendChild(errorText);

    const capsule = document.createElement('div');
    capsule.setAttribute('role', 'slider');
    capsule.tabIndex = opts.disabled ? -1 : 0;
    capsule.setAttribute('aria-label', opts.label);
    capsule.setAttribute('aria-valuemin', '0');
    capsule.setAttribute('aria-valuemax', '100');
    capsule.setAttribute('aria-valuenow', '0');
    if (opts.disabled) capsule.setAttribute('aria-disabled', 'true');
    capsule.className = 'slide-commit__capsule';

    const content = document.createElement('div');
    content.className = 'slide-commit__content';

    const arrowSpan = document.createElement('span');
    arrowSpan.className = 'slide-commit__arrow';
    arrowSpan.setAttribute('aria-hidden', 'true');
    arrowSpan.innerHTML = `<svg width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12h14"></path><path d="m13 6 6 6-6 6"></path></svg>`;

    const spinSpan = document.createElement('span');
    spinSpan.className = 'slide-commit__spin';
    spinSpan.setAttribute('aria-hidden', 'true');
    spinSpan.innerHTML = `<svg class="slide-commit__spinner" width="${iconSize}" height="${iconSize}" viewBox="0 0 24 24"><circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-opacity="0.25"></circle><path d="M12 3a9 9 0 0 1 9 9" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"></path></svg>`;

    const doneSpan = document.createElement('span');
    doneSpan.className = 'slide-commit__done';
    doneSpan.setAttribute('aria-hidden', 'true');
    doneSpan.innerHTML = `<svg width="${tickSize}" height="${tickSize}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M5 13l4 4L19 7"></path></svg><span>${opts.doneLabel}</span>`;

    content.appendChild(arrowSpan);
    content.appendChild(spinSpan);
    content.appendChild(doneSpan);
    capsule.appendChild(content);

    const sr = document.createElement('span');
    sr.className = 'slide-commit__sr';
    sr.setAttribute('aria-live', 'polite');

    track.appendChild(labelEl);
    track.appendChild(capsule);
    track.appendChild(sr);
    root.appendChild(track);
    mount.replaceWith(root);

    const render = () => {
      const seen = clamp(state.x, 0, TRAVEL);
      const edge = seen + GRIP + clamp(state.anchor - seen, 0, TRAVEL);
      const swell = hot && !held && phase === 'idle' && !reduce ? SWELL : 1;
      const q = 1 - Math.min(SQUASH_MAX, Math.max(0, -state.x) / SQUASH_DIV);
      const say = clamp(1 - seen / (TRAVEL * 0.55), 0, 1);
      const arrowOpacity = state.shown * clamp(1 - (seen - TRAVEL * 0.55) / (TRAVEL * 0.4), 0, 1);

      track.style.transform = `translateX(${state.shake}px) scale(${state.pulse})`;
      labelEl.style.opacity = String(say);
      capsule.style.clipPath = `inset(0 ${Math.max(0, INNER - edge)}px 0 0 round ${gripR}px)`;
      capsule.style.transform = `scale(${q * swell}, ${swell / q})`;
      capsule.style.transformOrigin = `${seen}px 50%`;
      content.style.transform = `translateX(${(seen + edge) / 2 - INNER / 2}px)`;
      arrowSpan.style.opacity = String(arrowOpacity);
      spinSpan.style.opacity = String(state.spin);
      doneSpan.style.opacity = String(state.doneOpacity);
      doneSpan.style.transform = `scale(${state.doneScale})`;

      const percent = Math.round((seen / TRAVEL) * 100);
      if (percent !== lastPercent) {
        lastPercent = percent;
        capsule.setAttribute('aria-valuenow', String(percent));
        capsule.setAttribute('aria-valuetext', `${opts.label}, ${percent}%`);
      }
    };

    const startLoop = () => {
      if (raf) return;
      lastNow = performance.now();
      raf = requestAnimationFrame(stepLoop);
    };

    const stepLoop = (now) => {
      raf = 0;
      const dt = Math.min(0.032, Math.max(0.001, (now - lastNow) / 1000));
      lastNow = now;

      let active = false;
      for (const [key, anim] of anims.entries()) {
        if (anim.type === 'spring') {
          const force = -anim.k * (state[key] - anim.target) - anim.damping * state.vx;
          const acc = force / anim.mass;
          state.vx += acc * dt;
          state[key] += state.vx * dt;
          if (Math.abs(state[key] - anim.target) < 0.15 && Math.abs(state.vx) < 1.5) {
            state[key] = anim.target;
            state.vx = 0;
            anims.delete(key);
          } else {
            active = true;
          }
        } else if (anim.type === 'tween') {
          const elapsed = now - anim.startAt - (anim.delay || 0);
          if (elapsed < 0) {
            active = true;
            continue;
          }
          const t = clamp(elapsed / anim.duration, 0, 1);
          if (anim.keyframes) {
            // Simple multi-keyframe interpolation
            const times = anim.times || anim.keyframes.map((_, idx) => idx / (anim.keyframes.length - 1));
            let seg = 0;
            while (seg < times.length - 2 && t > times[seg + 1]) seg++;
            const localT = clamp((t - times[seg]) / Math.max(0.0001, times[seg + 1] - times[seg]), 0, 1);
            const eased = easeOutCubic(localT);
            state[key] = anim.keyframes[seg] + (anim.keyframes[seg + 1] - anim.keyframes[seg]) * eased;
          } else {
            const eased = easeOutCubic(t);
            state[key] = anim.from + (anim.to - anim.from) * eased;
          }
          if (t >= 1) {
            state[key] = anim.keyframes ? anim.keyframes[anim.keyframes.length - 1] : anim.to;
            anims.delete(key);
          } else {
            active = true;
          }
        }
      }

      render();
      if (active) startLoop();
    };

    const tween = (key, to, duration, delay = 0) => {
      anims.set(key, {
        type: 'tween',
        from: state[key],
        to,
        duration: Math.max(1, duration * 1000),
        delay: delay * 1000,
        startAt: performance.now()
      });
      startLoop();
    };

    const keyframeAnim = (key, keyframes, duration, times = null, delay = 0) => {
      anims.set(key, {
        type: 'tween',
        keyframes,
        times,
        duration: Math.max(1, duration * 1000),
        delay: delay * 1000,
        startAt: performance.now()
      });
      startLoop();
    };

    const springTo = (key, target, stiffness, damping, velocity = 0) => {
      state.vx = velocity;
      anims.set(key, {
        type: 'spring',
        target,
        k: stiffness,
        damping,
        mass
      });
      startLoop();
    };

    const setPhase = (next) => {
      phase = next;
      root.dataset.phase = next;
      if (next === 'pending') capsule.setAttribute('aria-busy', 'true');
      else capsule.removeAttribute('aria-busy');
      sr.textContent =
        next === 'pending' ? 'Working' : next === 'done' ? opts.doneLabel : next === 'error' ? opts.errorLabel : '';
    };

    const goHome = (velocity = 0) => {
      if (reduce) tween('x', 0, 0.2);
      else springTo('x', 0, k, homeDamping, Math.min(0, velocity));
    };

    const settle = () => {
      setPhase('idle');
      tween('doneOpacity', 0, 0.2);
      tween('doneScale', reduce ? 1 : 0.95, 0.2);
      tween('shown', 1, 0.2, 0.12);
      if (reduce) {
        state.anchor = 0;
        render();
      } else {
        tween('anchor', 0, 0.28);
      }
    };

    const resolve = (viaKey) => {
      setPhase('done');
      state.anchor = state.x;
      tween('spin', 0, 0.12);
      tween('doneOpacity', 1, 0.2);
      tween('doneScale', 1, 0.2);
      if (reduce) {
        state.x = 0;
        render();
      } else {
        springTo('x', 0, k, critical, 0);
        if (!viaKey && opts.landingDip > 0) {
          keyframeAnim('pulse', [1, 1 - opts.landingDip, 1], 0.46, [0, 0.62, 1], 0.1);
        }
      }
      opts.onDone?.();
      if (opts.holdMs > 0) timer = setTimeout(settle, opts.holdMs);
    };

    const reject = (reason) => {
      setPhase('error');
      opts.onError?.(reason);
      tween('spin', 0, 0.12);
      tween('shown', 1, 0.2, 0.12);
      if (reduce) {
        goHome(0);
      } else {
        keyframeAnim('shake', SHAKE, 0.45);
        homeTimer = setTimeout(() => {
          if (!grip) goHome(0);
        }, 300);
      }
      timer = setTimeout(() => setPhase('idle'), Math.max(opts.holdMs, 1500));
    };

    const commit = (viaKey) => {
      clearTimeout(timer);
      const id = ++runId;
      anims.delete('x');
      state.x = TRAVEL;
      state.vx = 0;
      render();

      let out;
      try {
        out = opts.onConfirm?.();
      } catch (reason) {
        reject(reason);
        return;
      }

      const pending = out && typeof out.then === 'function' ? out : null;
      if (!pending) {
        tween('shown', 0, 0.12);
        resolve(viaKey);
        return;
      }

      setPhase('pending');
      tween('shown', 0, 0.2);
      tween('spin', 1, 0.2);
      const t0 = performance.now();
      const later = (fn) => {
        setTimeout(() => {
          if (id === runId) fn();
        }, Math.max(0, MIN_PENDING - (performance.now() - t0)));
      };
      pending.then(
        () => later(() => resolve(viaKey)),
        (reason) => later(() => reject(reason))
      );
    };

    const localX = (clientX) => {
      const rect = track.getBoundingClientRect();
      if (!rect.width) return 0;
      return (clientX - rect.left) / (rect.width / opts.width || 1);
    };

    const onMove = (e) => {
      if (!e.isTrusted || !grip || grip.id !== e.pointerId) return;
      const at = localX(e.clientX);
      if (grip.grab === null) {
        grip.grab = at - state.x;
        return;
      }
      const next = clamp(at - grip.grab, 0, TRAVEL);
      if (Math.abs(next - state.x) > 0.5) grip.moved = true;
      grip.hist.push([e.timeStamp, next]);
      if (grip.hist.length > 4) grip.hist.shift();
      state.x = next;
      render();
    };

    const onUp = (e) => {
      if (!e.isTrusted || !grip || grip.id !== e.pointerId) return;
      const g = grip;
      grip = null;
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      window.removeEventListener('pointercancel', onUp);
      try {
        track.releasePointerCapture(e.pointerId);
      } catch {}
      held = false;
      delete root.dataset.held;
      if (state.x >= TRAVEL) commit(false);
      else if (g.moved) goHome(velocityOf(g.hist));
      render();
    };

    track.addEventListener('pointerdown', (e) => {
      if (opts.disabled || grip || phase === 'pending' || phase === 'done' || e.button !== 0) return;
      anims.delete('x');
      state.vx = 0;
      grip = { id: e.pointerId, grab: null, moved: false, hist: [] };
      held = true;
      root.dataset.held = '';
      try {
        track.setPointerCapture(e.pointerId);
      } catch {}
      window.addEventListener('pointermove', onMove);
      window.addEventListener('pointerup', onUp);
      window.addEventListener('pointercancel', onUp);
      render();
    });

    capsule.addEventListener('pointerenter', (e) => {
      if (e.pointerType === 'mouse' && finePointer()) {
        hot = true;
        render();
      }
    });

    capsule.addEventListener('pointerleave', () => {
      hot = false;
      render();
    });

    capsule.addEventListener('keydown', (e) => {
      if (opts.disabled || phase === 'pending' || phase === 'done') return;
      const step = TRAVEL / 10;
      if (e.key === 'End') {
        e.preventDefault();
        commit(true);
      } else if (e.key === 'ArrowRight' || e.key === 'ArrowUp') {
        e.preventDefault();
        const next = Math.min(TRAVEL, state.x + step);
        state.x = next;
        render();
        if (next >= TRAVEL) commit(true);
      } else if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') {
        e.preventDefault();
        state.x = Math.max(0, state.x - step);
        render();
      } else if (e.key === 'Home' || e.key === 'Escape') {
        e.preventDefault();
        if (grip) onUp({ isTrusted: true, pointerId: grip.id });
        else {
          state.x = 0;
          render();
        }
      }
    });

    render();
    return { element: root };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const mount = document.getElementById('novadb-slide-launch');
    if (mount) {
      createSlideCommit(mount, {
        label: 'Slide to launch',
        doneLabel: 'Started',
        errorLabel: 'Launch failed',
        trackColor: '#111622',
        handleColor: '#5F8BFF',
        successColor: '#22c55e',
        dangerColor: '#e5484d',
        width: 280,
        height: 56,
        radius: 28,
        speed: 50,
        returnBounce: 0.38,
        landingDip: 0.026,
        holdMs: 2000,
        onDone: () => {
          setTimeout(() => {
            window.location.href = 'https://nova-db-a-db-in-core-cpp.vercel.app/';
          }, 900);
        }
      });
    }
  });
})();
