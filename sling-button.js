(() => {
  const GAP = 4;
  const SLOP = { fine: 4, coarse: 8 };
  const FINGER_MAX = 3000;
  const HAND_MAX = 6000;
  const CANCEL = 0.5;
  const POWER_CAP = 1.5;
  const DOT_MS = 300;
  const EASE_OUT = 'cubic-bezier(0.23, 1, 0.32, 1)';
  const SVG_NS = 'http://www.w3.org/2000/svg';

  const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));
  const rubberband = (o, dim, c = 0.55) => (o * dim * c) / (dim + c * Math.abs(o));

  function createSlingButton(mount, userOptions = {}) {
    if (!mount) return null;

    const opts = {
      onSend: undefined,
      padColor: '#211D1A',
      iconColor: '#FFFFFF',
      accentColor: '#FF6B2B',
      wellColor: '#14110F',
      bandColor: '#57504A',
      size: 32,
      strokeWidth: 2.2,
      armAt: 36,
      maxPull: 96,
      launchSpeed: 2200,
      recoil: 0.25,
      flight: 80,
      particles: 12,
      spread: 60,
      axis: 'any',
      tapSends: true,
      disabled: false,
      ariaLabel: 'NovaDB on GitHub',
      iconHtml: '',
      className: '',
      ...userOptions
    };

    const reduce = !!window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const R = opts.maxPull;
    const ARM = Math.min(opts.armAt, 0.8 * R);
    const wellR = opts.size / 2 + GAP + opts.strokeWidth;
    const padR = opts.size / 2 - opts.strokeWidth / 2;
    const arcR = wellR;
    const H = wellR + opts.strokeWidth + 2;
    const DOT = Math.max(5, Math.round(opts.size / 7));
    const count = Math.max(0, Math.round(opts.particles));

    let held = false;
    let armed = false;
    let grip = null;
    let dir = { ux: 0, uy: -1 };
    let power = 0;
    let dotPending = false;
    let dotTimer = undefined;
    let skipClick = false;
    let px = 0;
    let py = 0;
    let vx = 0;
    let vy = 0;
    let springRaf = 0;
    let lastNow = performance.now();
    let paintQueued = false;

    const hintId = `sling-hint-${Math.random().toString(36).slice(2, 8)}`;

    const root = document.createElement('span');
    root.className = `sling-button${opts.className ? ` ${opts.className}` : ''}`;
    root.style.setProperty('--sl-size', `${opts.size}px`);
    root.style.setProperty('--sl-svg', `${2 * H}px`);
    root.style.setProperty('--sl-pad', opts.padColor);
    root.style.setProperty('--sl-icon', opts.iconColor);
    root.style.setProperty('--sl-accent', opts.accentColor);
    root.style.setProperty('--sl-well', opts.wellColor);
    root.style.setProperty('--sl-band', opts.bandColor);
    root.style.setProperty('--sl-stroke', `${opts.strokeWidth}px`);
    root.style.setProperty('--sl-dot', `${DOT}px`);

    const fxSvg = document.createElementNS(SVG_NS, 'svg');
    fxSvg.setAttribute('class', 'sling-button__fx');
    fxSvg.setAttribute('viewBox', `${-H} ${-H} ${2 * H} ${2 * H}`);
    fxSvg.setAttribute('aria-hidden', 'true');

    const fxGroup = document.createElementNS(SVG_NS, 'g');
    fxGroup.setAttribute('class', 'sling-button__tension');
    fxGroup.style.opacity = '0';

    const bandPath = document.createElementNS(SVG_NS, 'path');
    bandPath.setAttribute('class', 'sling-button__band');

    const hotPath = document.createElementNS(SVG_NS, 'path');
    hotPath.setAttribute('class', 'sling-button__band sling-button__band--hot');

    fxGroup.appendChild(bandPath);
    fxGroup.appendChild(hotPath);

    const wellCircle = document.createElementNS(SVG_NS, 'circle');
    wellCircle.setAttribute('class', 'sling-button__well');
    wellCircle.setAttribute('r', String(wellR));

    const arcCircle = document.createElementNS(SVG_NS, 'circle');
    arcCircle.setAttribute('class', 'sling-button__arc');
    arcCircle.setAttribute('r', String(arcR));
    arcCircle.setAttribute('pathLength', '1');
    arcCircle.setAttribute('stroke-dasharray', '0 1');
    arcCircle.style.opacity = '0';

    fxSvg.appendChild(fxGroup);
    fxSvg.appendChild(wellCircle);
    fxSvg.appendChild(arcCircle);
    root.appendChild(fxSvg);

    const dots = [];
    for (let i = 0; i < count; i++) {
      const dot = document.createElement('span');
      dot.className = 'sling-button__dot';
      dot.setAttribute('aria-hidden', 'true');
      dots.push(dot);
      root.appendChild(dot);
    }

    const moveWrap = document.createElement('span');
    moveWrap.className = 'sling-button__move';

    const padBtn = document.createElement('button');
    padBtn.type = 'button';
    padBtn.className = 'sling-button__pad';
    padBtn.setAttribute('aria-label', opts.ariaLabel);
    padBtn.setAttribute('aria-describedby', hintId);
    if (opts.disabled) padBtn.setAttribute('aria-disabled', 'true');

    const faceSpan = document.createElement('span');
    faceSpan.className = 'sling-button__face';

    const iconSpan = document.createElement('span');
    iconSpan.className = 'sling-button__icon';
    iconSpan.innerHTML =
      opts.iconHtml ||
      `<svg width="${Math.round(opts.size * 0.5)}" height="${Math.round(opts.size * 0.5)}" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2C6.477 2 2 6.484 2 12.017c0 4.425 2.865 8.18 6.839 9.504.5.092.682-.217.682-.483 0-.237-.008-.868-.013-1.703-2.782.605-3.369-1.343-3.369-1.343-.454-1.158-1.11-1.466-1.11-1.466-.908-.62.069-.608.069-.608 1.003.07 1.53 1.032 1.53 1.032.892 1.53 2.341 1.088 2.91.832.092-.647.35-1.088.636-1.338-2.22-.253-4.555-1.113-4.555-4.951 0-1.093.39-1.988 1.029-2.688-.103-.253-.446-1.272.098-2.65 0 0 .84-.27 2.75 1.026A9.564 9.564 0 0 1 12 6.844a9.59 9.59 0 0 1 2.504.337c1.909-1.296 2.747-1.027 2.747-1.027.546 1.379.202 2.398.1 2.651.64.7 1.028 1.595 1.028 2.688 0 3.848-2.339 4.695-4.566 4.943.359.309.678.92.678 1.855 0 1.338-.012 2.419-.012 2.747 0 .268.18.58.688.482A10.019 10.019 0 0 0 22 12.017C22 6.484 17.522 2 12 2Z"></path></svg>`;

    faceSpan.appendChild(iconSpan);
    padBtn.appendChild(faceSpan);
    moveWrap.appendChild(padBtn);
    root.appendChild(moveWrap);

    const sr = document.createElement('span');
    sr.id = hintId;
    sr.className = 'sling-button__sr';
    sr.textContent = 'Press Enter to open GitHub, or drag away and release.';
    root.appendChild(sr);

    mount.replaceWith(root);

    const relaxIcon = () => {
      iconSpan.style.transition = reduce ? 'none' : 'transform 360ms cubic-bezier(0.23, 1, 0.32, 1)';
      iconSpan.style.transform = 'rotate(0deg)';
    };

    const aimIcon = (ux, uy, dist) => {
      const angle = (Math.atan2(-uy, -ux) * 180) / Math.PI + 90;
      iconSpan.style.transition = 'none';
      iconSpan.style.transform = `rotate(${angle * clamp(dist / 12, 0, 1)}deg)`;
    };

    const launchDot = () => {
      dotPending = false;
      clearTimeout(dotTimer);
      const { ux, uy } = dir;
      relaxIcon();
      const base = Math.atan2(-uy, -ux);
      const cone = (opts.spread * Math.PI) / 180;
      const push = 0.85 + 0.35 * power;
      dots.forEach((dot, i) => {
        const lead = i === 0;
        const angle = base + (lead ? 0 : (Math.random() + Math.random() - 1) * (cone / 2));
        const cx = Math.cos(angle);
        const cy = Math.sin(angle);
        const reach = (lead ? opts.flight : opts.flight * (0.3 + Math.random())) * push;
        const drift = lead ? 0 : (Math.random() - 0.5) * opts.flight * 0.4;
        const scale = lead ? 1 : 0.3 + Math.random() * 0.6;
        const shrink = lead ? 0.6 : scale * (0.2 + Math.random() * 0.4);
        const duration = lead ? DOT_MS : DOT_MS * (0.7 + Math.random());
        const delay = lead ? 0 : Math.random() * 70;
        const to = wellR + reach;
        dot.animate(
          [
            { transform: `translate(${cx * wellR}px, ${cy * wellR}px) scale(${scale})` },
            { transform: `translate(${cx * to - cy * drift}px, ${cy * to + cx * drift}px) scale(${shrink})` }
          ],
          { duration, delay, easing: EASE_OUT, fill: 'none' }
        );
        dot.animate(
          [
            { opacity: 1, offset: 0 },
            { opacity: 1, offset: 0.55 },
            { opacity: 0, offset: 1 }
          ],
          { duration, delay, easing: 'linear', fill: 'none' }
        );
      });
    };

    const paint = () => {
      paintQueued = false;
      moveWrap.style.transform = `translate(${px}px, ${py}px)`;
      const { ux, uy } = dir;
      const proj = px * ux + py * uy;
      const p = clamp(proj / ARM, 0, 1);
      const dist = Math.hypot(px, py);
      let d = '';
      if (dist > 0.5) {
        const a = Math.atan2(py, px);
        const b = Math.acos(clamp((wellR - padR) / dist, -1, 1));
        d = [a + b, a - b]
          .map((t) => {
            const cx = Math.cos(t);
            const cy = Math.sin(t);
            return `M${(wellR * cx).toFixed(2)},${(wellR * cy).toFixed(2)}L${(px + padR * cx).toFixed(2)},${(py + padR * cy).toFixed(2)}`;
          })
          .join('');
      }
      bandPath.setAttribute('d', d);
      hotPath.setAttribute('d', d);
      hotPath.style.opacity = String(p);
      fxGroup.style.opacity = String(clamp(proj / 6, 0, 1));
      arcCircle.setAttribute('stroke-dasharray', `${p} ${1 - p}`);
      arcCircle.setAttribute('stroke-dashoffset', String(p / 2));
      arcCircle.style.opacity = p > 0.01 ? '1' : '0';
      if (grip) aimIcon(ux, uy, dist);
      arcCircle.setAttribute('transform', `rotate(${(Math.atan2(-uy, -ux) * 180) / Math.PI})`);
      if (dotPending && proj <= opts.size / 4) launchDot();
    };

    const schedulePaint = () => {
      if (paintQueued) return;
      paintQueued = true;
      requestAnimationFrame(paint);
    };

    const stopSpring = () => {
      if (springRaf) {
        cancelAnimationFrame(springRaf);
        springRaf = 0;
      }
    };

    const settle = (v0x, v0y) => {
      if (reduce) {
        fxGroup.style.transition = 'opacity 200ms ease';
        fxGroup.style.opacity = '0';
        setTimeout(() => {
          px = 0;
          py = 0;
          paint();
          fxGroup.style.transition = '';
        }, 200);
        return;
      }

      stopSpring();
      vx = v0x;
      vy = v0y;
      const stiffness = 360;
      const damping = 2 * Math.sqrt(stiffness) * (1 - clamp(opts.recoil, 0, 0.75) * 0.85);
      lastNow = performance.now();

      const step = (now) => {
        springRaf = 0;
        const dt = Math.min(0.032, Math.max(0.001, (now - lastNow) / 1000));
        lastNow = now;

        const ax = -stiffness * px - damping * vx;
        const ay = -stiffness * py - damping * vy;
        vx += ax * dt;
        vy += ay * dt;
        px += vx * dt;
        py += vy * dt;

        if (Math.hypot(px, py) < 0.25 && Math.hypot(vx, vy) < 2) {
          px = 0;
          py = 0;
          vx = 0;
          vy = 0;
          paint();
          return;
        }
        paint();
        springRaf = requestAnimationFrame(step);
      };

      springRaf = requestAnimationFrame(step);
    };

    const setArmedState = (next) => {
      if (armed === next) return;
      armed = next;
      if (next) {
        root.dataset.armed = '';
        padBtn.dataset.armed = '';
      } else {
        delete root.dataset.armed;
        delete padBtn.dataset.armed;
      }
    };

    const setHeldState = (next) => {
      held = next;
      if (next) padBtn.dataset.held = '';
      else delete padBtn.dataset.held;
    };

    const release = (pointerId, cancelled) => {
      if (!grip || grip.id !== pointerId) return;
      const g = grip;
      grip = null;
      skipClick = true;
      try {
        padBtn.releasePointerCapture(pointerId);
      } catch {}

      const d = Math.hypot(px, py);
      const p = d / ARM;
      const { ux, uy } = dir;
      let fvx = 0;
      let fvy = 0;
      if (!cancelled && g.hist.length > 1) {
        const a = g.hist[0];
        const b = g.hist[g.hist.length - 1];
        const dt = b.t - a.t;
        if (dt > 0 && performance.now() - b.t < 50) {
          fvx = ((b.x - a.x) / dt) * 1000;
          fvy = ((b.y - a.y) / dt) * 1000;
        }
      }
      const fm = Math.hypot(fvx, fvy);
      if (fm > FINGER_MAX) {
        fvx *= FINGER_MAX / fm;
        fvy *= FINGER_MAX / fm;
      }

      if (!g.moved) {
        relaxIcon();
        if (opts.tapSends && !cancelled) opts.onSend?.();
      } else {
        const fire = armed && !cancelled;
        const launch = fire
          ? opts.launchSpeed * Math.min(p, POWER_CAP)
          : CANCEL * opts.launchSpeed * Math.min(p, 1);
        let v0x = fvx - ux * launch;
        let v0y = fvy - uy * launch;
        const m = Math.hypot(v0x, v0y);
        if (m > HAND_MAX) {
          v0x *= HAND_MAX / m;
          v0y *= HAND_MAX / m;
        }
        if (!fire) relaxIcon();
        if (fire) {
          opts.onSend?.();
          if (reduce) {
            root.dataset.sent = '';
            setTimeout(() => delete root.dataset.sent, 200);
          } else {
            power = clamp((Math.min(p, POWER_CAP) - 1) / (POWER_CAP - 1), 0, 1);
            dotPending = true;
            dotTimer = setTimeout(launchDot, 150);
          }
        }
        settle(v0x, v0y);
      }
      setHeldState(false);
      setArmedState(false);
    };

    padBtn.addEventListener('pointerdown', (e) => {
      if (opts.disabled || grip || e.button !== 0) return;
      const rect = root.getBoundingClientRect();
      const scale = rect.width / (root.offsetWidth || rect.width) || 1;
      stopSpring();
      const dNow = Math.hypot(px, py);
      const dClamped = Math.min(dNow, 0.95 * R);
      const rawNow = dNow > 0.5 ? (R * dClamped) / (R - dClamped) : 0;
      grip = {
        id: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        scale,
        moved: false,
        hist: [],
        rawOrigin: dNow > 0.5 ? { x: (rawNow * px) / dNow, y: (rawNow * py) / dNow } : { x: 0, y: 0 },
        slop: e.pointerType === 'touch' ? SLOP.coarse : SLOP.fine
      };
      try {
        padBtn.setPointerCapture(e.pointerId);
      } catch {}
      setHeldState(true);
    });

    padBtn.addEventListener('pointermove', (e) => {
      if (!grip || grip.id !== e.pointerId) return;
      const dx = (e.clientX - grip.startX) / grip.scale;
      const dy = (e.clientY - grip.startY) / grip.scale;
      let rx = grip.rawOrigin.x + dx;
      let ry = grip.rawOrigin.y + dy;
      if (opts.axis === 'horizontal') ry = rubberband(ry, opts.size / 4);
      else if (opts.axis === 'vertical') rx = rubberband(rx, opts.size / 4);
      if (!grip.moved && Math.hypot(dx, dy) > grip.slop) grip.moved = true;
      const raw = Math.hypot(rx, ry);
      if (raw < 0.01) return;
      const d = (R * raw) / (R + raw);
      const ux = rx / raw;
      const uy = ry / raw;
      dir = { ux, uy };
      px = d * ux;
      py = d * uy;
      const t = performance.now();
      grip.hist.push({ x: px, y: py, t });
      while (grip.hist.length > 4 || t - grip.hist[0].t > 80) grip.hist.shift();
      setArmedState(d >= ARM);
      schedulePaint();
    });

    padBtn.addEventListener('pointerup', (e) => release(e.pointerId, false));
    padBtn.addEventListener('pointercancel', (e) => release(e.pointerId, true));
    padBtn.addEventListener('lostpointercapture', (e) => release(e.pointerId, true));
    padBtn.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && grip) release(grip.id, true);
    });
    padBtn.addEventListener('click', () => {
      if (skipClick) {
        skipClick = false;
        return;
      }
      if (!opts.disabled) opts.onSend?.();
    });

    paint();
    return { element: root };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const mount = document.getElementById('novadb-github-sling');
    if (mount) {
      createSlingButton(mount, {
        padColor: '#131926',
        iconColor: '#FFFFFF',
        accentColor: '#5F8BFF',
        wellColor: '#0B101B',
        bandColor: '#3B4863',
        size: 32,
        strokeWidth: 2.2,
        armAt: 36,
        maxPull: 96,
        launchSpeed: 2200,
        recoil: 0.25,
        flight: 80,
        particles: 12,
        spread: 60,
        axis: 'any',
        tapSends: true,
        ariaLabel: 'NovaDB on GitHub',
        onSend: () => {
          window.open('https://github.com/PrnvCodr/NovaDB_a_DB_in_Core_Cpp', '_blank', 'noopener,noreferrer');
        }
      });
    }
  });
})();
