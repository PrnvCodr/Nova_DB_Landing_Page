(() => {
  const PATTERNS = {
    arrow: { 3: { cells: [1, 2, 3, 0, 1, 2, 1, 2, 3], loop: 7.2, scale: 1 } },
    dots: { 3: { cells: [0, 1, 2, 0, 1, 2, 0, 1, 2], loop: 3, scale: 2.4 } },
    ripple: { 3: { cells: [2, 1, 2, 1, 0, 1, 2, 1, 2], loop: 4.8, scale: 1.5 } },
    spiral: { 3: { cells: [0, 1, 2, 7, 8, 3, 6, 5, 4], loop: 9, scale: 1.2, lit: 0.35 } },
    orbit: {
      3: { cells: [0, 1, 2, 7, null, 3, 6, 5, 4], loop: 8, scale: 1.2 },
      4: { cells: [0, 1, 2, 3, 11, null, null, 4, 10, null, null, 5, 9, 8, 7, 6], loop: 6, scale: 1.2, lit: 0.45 }
    },
    snake: {
      3: { cells: [0, 1, 2, 5, 4, 3, 6, 7, 8], loop: 9, scale: 1, lit: 0.35 },
      4: { cells: [0, 1, 2, 3, 7, 6, 5, 4, 8, 9, 10, 11, 15, 14, 13, 12], loop: 16, scale: 1, lit: 0.25 }
    },
    sweep: { 4: { cells: [0, 1, 2, 3, 1, 2, 3, 4, 2, 3, 4, 5, 3, 4, 5, 6], loop: 5, scale: 1, lit: 0.45 } },
    spin: { 4: { cells: [0, 0, 1, 1, 0, 0, 1, 1, 3, 3, 2, 2, 3, 3, 2, 2], loop: 4, scale: 1.6, lit: 0.35 } },
    rain: { 4: { cells: [0, 2, 1, 3, 1, 3, 2, 4, 2, 4, 3, 5, 3, 5, 4, 6], loop: 4, scale: 1.2, lit: 0.35 } },
    pulse: { 4: { cells: [2, 1, 1, 2, 1, 0, 0, 1, 1, 0, 0, 1, 2, 1, 1, 2], loop: 2.4, scale: 2.5, lit: 0.45 } }
  };

  const DEFAULT_PATTERN = { 3: 'orbit', 4: 'sweep' };
  const MARKS = {
    3: { done: [2, 3, 5, 7], error: [0, 2, 4, 6, 8] },
    4: { done: [7, 8, 10, 13], error: [0, 3, 5, 6, 9, 10, 12, 15] }
  };

  const resolvePattern = (pattern, grid) => {
    if (typeof pattern === 'string') {
      const named = PATTERNS[pattern];
      return (named && named[grid]) || PATTERNS[DEFAULT_PATTERN[grid]][grid];
    }
    const cells = Array.from({ length: grid * grid }, (_, i) => pattern.cells[i] ?? null);
    const max = Math.max(0, ...cells.filter((v) => v != null));
    return { cells, loop: pattern.loop ?? max + 4.2, scale: pattern.scale ?? 1, lit: pattern.lit ?? 0.62 };
  };

  const fmt = (ds) =>
    ds < 600 ? `${(ds / 10).toFixed(1)}s` : `${Math.floor(ds / 600)}m ${((ds % 600) / 10).toFixed(1)}s`;

  const spoken = (ds) =>
    ds < 600
      ? `${(ds / 10).toFixed(1)} seconds`
      : `${Math.floor(ds / 600)} minutes ${((ds % 600) / 10).toFixed(1)} seconds`;

  function createLatticeLoader(mount, userOptions = {}) {
    if (!mount) return null;

    const opts = {
      label: 'Thinking',
      doneLabel: 'Done in',
      errorLabel: 'Failed after',
      status: 'working',
      pattern: 'orbit',
      grid: 3,
      shape: 'round',
      color: 'currentColor',
      doneColor: '#22c55e',
      errorColor: '#ef4444',
      cellSize: 6,
      gap: 2,
      fontSize: 14,
      step: 90,
      idleOpacity: 0.15,
      glow: false,
      glowColor: '',
      showTimer: true,
      elapsed: undefined,
      className: '',
      ...userOptions
    };

    const n = opts.grid === 4 ? 4 : 3;
    const pat = resolvePattern(opts.pattern, n);
    const marks = MARKS[n];
    const d = opts.step * pat.scale;
    const cycle = Math.round(pat.loop * d);

    let ds = 0;
    let timerId = null;
    let lastMark = 'done';

    const root = document.createElement('span');
    root.setAttribute('role', 'status');
    root.className = `lattice-loader${opts.className ? ` ${opts.className}` : ''}`;
    root.dataset.status = opts.status;
    root.dataset.shape = opts.shape;
    if (opts.glow) root.dataset.glow = '';

    const applyVars = (status) => {
      const markColor = status === 'error' ? opts.errorColor : opts.doneColor;
      root.style.setProperty('--ll-n', String(n));
      root.style.setProperty('--ll-cell', `${opts.cellSize}px`);
      root.style.setProperty('--ll-gap', `${opts.gap}px`);
      root.style.setProperty('--ll-font', `${opts.fontSize}px`);
      root.style.setProperty('--ll-color', opts.color);
      root.style.setProperty('--ll-mark', markColor);
      root.style.setProperty('--ll-idle', String(opts.idleOpacity));
      root.style.setProperty('--ll-glow', opts.glowColor || opts.color);
      root.style.setProperty('--ll-mark-glow', opts.glowColor || markColor);
      root.style.setProperty('--ll-cycle', `${cycle}ms`);
    };

    applyVars(opts.status);

    const gridEl = document.createElement('span');
    gridEl.className = 'lattice-loader__grid';
    gridEl.setAttribute('aria-hidden', 'true');

    const runLayer = document.createElement('span');
    runLayer.className = 'lattice-loader__layer lattice-loader__run';

    const markLayer = document.createElement('span');
    markLayer.className = 'lattice-loader__layer lattice-loader__mark';

    const markCells = [];
    pat.cells.forEach((unit, i) => {
      const runCell = document.createElement('span');
      runCell.className = 'lattice-loader__cell';
      if (unit == null) {
        runCell.dataset.hole = '';
      } else {
        runCell.style.animationDelay = `${Math.round(unit * d)}ms`;
      }
      if (pat.lit && pat.lit !== 0.62) {
        runCell.dataset.lit = String(Math.round(pat.lit * 100));
      }
      runLayer.appendChild(runCell);

      const markCell = document.createElement('span');
      markCell.className = 'lattice-loader__cell';
      if (marks[lastMark].includes(i)) markCell.dataset.on = '';
      markCells.push(markCell);
      markLayer.appendChild(markCell);
    });

    gridEl.appendChild(runLayer);
    gridEl.appendChild(markLayer);

    const labelEl = document.createElement('span');
    labelEl.className = 'lattice-loader__label';
    labelEl.setAttribute('aria-hidden', 'true');

    const makeText = (text, active) => {
      const el = document.createElement('span');
      el.className = 'lattice-loader__text';
      if (active) el.dataset.active = '';
      el.textContent = text;
      return el;
    };

    const workingText = makeText(opts.label, opts.status === 'working');
    const doneText = makeText(opts.doneLabel, opts.status === 'done');
    const errorText = makeText(opts.errorLabel, opts.status === 'error');
    labelEl.appendChild(workingText);
    labelEl.appendChild(doneText);
    labelEl.appendChild(errorText);

    let timerEl = null;
    if (opts.showTimer) {
      timerEl = document.createElement('span');
      timerEl.className = 'lattice-loader__timer';
      timerEl.setAttribute('aria-hidden', 'true');
      timerEl.textContent = '0.0s';
    }

    const srEl = document.createElement('span');
    srEl.className = 'lattice-loader__sr';

    root.appendChild(gridEl);
    root.appendChild(labelEl);
    if (timerEl) root.appendChild(timerEl);
    root.appendChild(srEl);

    mount.replaceWith(root);

    const paint = (nextDs) => {
      ds = nextDs;
      if (timerEl) timerEl.textContent = fmt(ds);
    };

    const updateAnnouncement = (status) => {
      if (status === 'working') {
        srEl.textContent = `${opts.label}, in progress`;
      } else {
        const prefix = status === 'done' ? opts.doneLabel : opts.errorLabel;
        srEl.textContent = `${prefix}${opts.showTimer ? ` ${spoken(ds)}` : ''}`;
      }
    };

    const setStatus = (nextStatus) => {
      opts.status = nextStatus;
      root.dataset.status = nextStatus;
      if (nextStatus !== 'working') {
        lastMark = nextStatus;
        markCells.forEach((cell, i) => {
          if (marks[lastMark].includes(i)) cell.dataset.on = '';
          else delete cell.dataset.on;
        });
      }
      applyVars(nextStatus);

      [
        [workingText, nextStatus === 'working'],
        [doneText, nextStatus === 'done'],
        [errorText, nextStatus === 'error']
      ].forEach(([el, active]) => {
        if (active) el.dataset.active = '';
        else delete el.dataset.active;
      });

      if (timerId) {
        clearInterval(timerId);
        timerId = null;
      }

      if (opts.elapsed != null) {
        paint(Math.round(opts.elapsed * 10));
      } else if (nextStatus === 'working') {
        const startedAt = performance.now();
        paint(0);
        timerId = setInterval(() => paint(Math.floor((performance.now() - startedAt) / 100)), 100);
      }

      updateAnnouncement(nextStatus);
    };

    setStatus(opts.status);
    return { element: root, setStatus };
  }

  document.addEventListener('DOMContentLoaded', () => {
    const mount = document.getElementById('novadb-lattice-loader');
    if (mount) {
      createLatticeLoader(mount, {
        status: 'working',
        label: 'Engine Ready',
        pattern: 'orbit',
        grid: 3,
        shape: 'round',
        color: '#5F8BFF',
        doneColor: '#5F8BFF',
        cellSize: 4,
        gap: 2,
        fontSize: 13,
        step: 90,
        idleOpacity: 0.22,
        glow: true,
        glowColor: 'rgba(95, 139, 255, 0.75)',
        showTimer: false
      });
    }
  });
})();
