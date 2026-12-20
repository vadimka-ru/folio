// Live phone prototypes (AHA wallet): amount entry, welcome, OTP.
// Cards on the canvas autoplay while visible; taps come in as `proto-tap`
// events from the canvas (pointer capture swallows clicks there) and as
// regular clicks inside the opened modal.
(function () {
  const BALANCE = 5134.06;
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
  const reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  function press(el) {
    if (!el) return;
    el.classList.add('pressed');
    setTimeout(() => el.classList.remove('pressed'), 140);
  }

  // ---------- activity: only what is on screen (and not under a modal) runs ----------
  // The canvas repeats its tile 3×3, so every card exists 9 times. Anything that
  // animates offscreen still repaints the huge canvas layer, so we gate it all.
  const modalOpen = () => document.body.classList.contains('ui-modal-open');
  const inCanvas = (el) => !!el.closest('.ui-canvas');
  const watchers = new Set(); // { el, seen, onChange(active) }
  function isActive(w) { return w.seen && !(w.canvas && modalOpen()); }
  const io = new IntersectionObserver((entries) => {
    entries.forEach((en) => {
      const w = en.target._watch;
      if (!w) return;
      const before = isActive(w);
      w.seen = en.isIntersecting;
      if (isActive(w) !== before) w.onChange(isActive(w));
    });
  }, { threshold: 0.2 });
  function watch(el, onChange) {
    const w = { el, seen: false, canvas: inCanvas(el), onChange };
    el._watch = w;
    watchers.add(w);
    io.observe(el);
    return w;
  }
  // Re-evaluate canvas items when a modal opens/closes.
  let wasOpen = modalOpen();
  new MutationObserver(() => {
    const open = modalOpen();
    if (open === wasOpen) return;
    wasOpen = open;
    watchers.forEach((w) => {
      if (!w.el.isConnected) { io.unobserve(w.el); watchers.delete(w); return; }
      if (w.canvas && w.seen) w.onChange(isActive(w));
    });
  }).observe(document.body, { attributes: true, attributeFilter: ['class'] });

  // Shared lifecycle: visibility-gated autoplay that yields to the user.
  function lifecycle(ph, run) {
    const st = { visible: false, lastUser: 0, gen: 0 };
    const idle = () => Date.now() - st.lastUser > 5000;
    async function loop(gen) {
      while (gen === st.gen && st.visible) {
        if (!idle() || reduceMotion) { await sleep(500); continue; }
        await run(() => gen === st.gen && st.visible && idle());
        await sleep(300);
      }
    }
    watch(ph, (active) => {
      st.visible = active;
      ph.classList.toggle('live', active); // CSS animations run only on .live phones
      if (active) loop(++st.gen); else st.gen++;
    });
    return st;
  }

  // Videos: play only while visible
  // Canvas cards: hide a media element until it can paint, show a small loading line meanwhile, then fade it in.
  // Inside an opened case the same line sits in the middle of the media's own box (phone frame, figure).
  function markPending(el, readyEvent) {
    let card = el.closest('.ui-canvas .uic-card'), centred = false;
    if (!card && el.closest('.ui-modal')) { card = el.parentElement; centred = true; }
    if (!card || el._pending) return;
    el._pending = true;
    el.classList.add('is-pending');
    card._pending = (card._pending || 0) + 1;
    if (!card.querySelector(':scope > .uic-load')) {
      const bar = document.createElement('i');
      bar.className = 'uic-load' + (centred ? ' uic-load--centre' : '');
      bar.setAttribute('aria-hidden', 'true');
      if (centred) {
        card.classList.add('load-host');
        if (getComputedStyle(card).position === 'static') card.style.position = 'relative';
      }
      card.appendChild(bar);
    }
    card.classList.add('is-loading');
    const done = () => {
      if (!el._pending) return;
      el._pending = false;
      el.classList.remove('is-pending');
      card._pending -= 1;
      if (card._pending <= 0) card.classList.remove('is-loading');
    };
    el.addEventListener(readyEvent, done, { once: true });
    el.addEventListener('error', done, { once: true });
  }
  function initImgFade(img) {
    if (img._faded) return;
    img._faded = true;
    if (!img.complete || !img.naturalWidth) markPending(img, 'load');
  }

  function initVideo(v) {
    if (v._watch) return;
    v.removeAttribute('autoplay');
    v.pause();
    // nothing is fetched until the video is actually on screen (the canvas holds 9 copies of every card)
    if (v.preload !== 'auto') v.preload = 'none';
    watch(v, (active) => {
      if (active) { v.preload = 'auto'; if (v.readyState < 2) markPending(v, 'loadeddata'); const p = v.play(); if (p && p.catch) p.catch(() => {}); }
      else v.pause();
    });
  }

  function bindTaps(ph, onKey, st) {
    const handler = (e) => {
      const k = e.target.closest('[data-k]');
      if (!k || !ph.contains(k)) return;
      if (k.classList.contains('off') || k.disabled) return; // disabled controls ignore taps
      st.lastUser = Date.now();
      press(k);
      onKey(k.dataset.k);
    };
    ph.addEventListener('proto-tap', handler);
    ph.addEventListener('click', handler);
  }

  // ---------- amount ----------
  function initAmount(ph) {
    const digitsEl = ph.querySelector('.pa-digits');
    const amountEl = ph.querySelector('.pa-amount');
    const cta = ph.querySelector('.pa-cta');
    let raw = '';
    let busy = false;

    function fmt(r) {
      if (!r) return '';
      const [i, d] = r.split('.');
      const int = (i || '0').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
      return d !== undefined ? int + '.' + d : int;
    }
    function render(animateLast) {
      const s = fmt(raw);
      digitsEl.innerHTML = '';
      if (!s) {
        digitsEl.innerHTML = '<span class="pa-ch pa-zero">0</span>';
      } else {
        [...s].forEach((c, i) => {
          const sp = document.createElement('span');
          sp.className = 'pa-ch';
          if (!(animateLast && i === s.length - 1)) sp.style.animation = 'none';
          sp.textContent = c;
          digitsEl.appendChild(sp);
        });
      }
      const v = parseFloat(raw || '0');
      const over = v > BALANCE;
      if (over && !amountEl.classList.contains('over')) {
        amountEl.classList.add('over');
      } else if (!over) {
        amountEl.classList.remove('over');
      }
      const off = !(v > 0) || over;
      cta.classList.toggle('off', off);
      cta.disabled = off;
      cta.setAttribute('aria-disabled', off);
    }
    function key(k) {
      if (busy) return;
      if (k === 'del') { raw = raw.slice(0, -1); if (raw === '0') raw = ''; render(false); return; }
      if (k === 'go') {
        if (cta.classList.contains('off')) return;
        busy = true;
        cta.textContent = 'Sent ✓';
        setTimeout(() => { raw = ''; cta.textContent = 'Continue'; busy = false; render(false); }, 1100);
        return;
      }
      if (k === '.') {
        if (raw.includes('.')) return;
        raw = (raw || '0') + '.';
        render(true);
        return;
      }
      const [i, d] = raw.split('.');
      if (d !== undefined && d.length >= 2) return;
      if (d === undefined && (i || '').length >= 7) return;
      if (raw === '' && k === '0') { render(false); return; }
      raw += k;
      render(true);
    }
    const st = lifecycle(ph, async (ok) => {
      const script = (ph.dataset.script || '1 0 0 0 wait go').split(' ');
      for (const t of script) {
        if (!ok()) return;
        if (t === 'wait') { await sleep(1300); continue; }
        const btn = ph.querySelector('[data-k="' + t + '"]');
        press(btn);
        key(t);
        await sleep(t === 'go' ? 1500 : 360);
      }
      await sleep(900);
    });
    bindTaps(ph, key, st);
    render(false);
  }

  // ---------- otp ----------
  function initOtp(ph) {
    const boxes = [...ph.querySelectorAll('.po-boxes i')];
    const wrap = ph.querySelector('.po-boxes');
    const secEl = ph.querySelector('.po-sec');
    const resend = ph.querySelector('.po-resend');
    let code = [];
    let busy = false;
    let sec = 59;

    function render() {
      boxes.forEach((b, i) => {
        b.classList.toggle('filled', i < code.length);
        b.classList.toggle('active', i === code.length && !busy);
      });
    }
    function reset() { code = []; busy = false; wrap.classList.remove('ok'); render(); }
    function key(k) {
      if (k === 'reset') { reset(); return; }
      if (busy) return;
      if (k === 'fill') { autoFill(); return; }
      if (k === 'del') { code.pop(); render(); return; }
      if (k === '.') return;
      code.push(k);
      render();
      if (code.length === 4) {
        busy = true;
        render();
        setTimeout(() => wrap.classList.add('ok'), 120);
        setTimeout(reset, 1500);
      }
    }
    async function autoFill() {
      for (const d of ['1', '2', '3', '4']) {
        press(ph.querySelector('.pk[data-k="' + d + '"]'));
        key(d);
        await sleep(170);
      }
    }
    // resend countdown
    setInterval(() => {
      if (!st.visible) return;
      sec -= 1;
      if (sec < 0) sec = 59;
      resend.textContent = sec === 0 ? 'Resend code' : 'Resend code ' + sec + 's';
    }, 1000);

    const st = lifecycle(ph, async (ok) => {
      await sleep(900); if (!ok()) return;
      press(ph.querySelector('.po-chip'));
      await autoFill();
      await sleep(2200); if (!ok()) return;
      for (const d of ['4', '8', '1', '5']) {
        if (!ok()) return;
        press(ph.querySelector('.pk[data-k="' + d + '"]'));
        key(d);
        await sleep(380);
      }
      await sleep(2000);
    });
    bindTaps(ph, key, st);
    ph._otpReset = reset;
    render();
  }

  // ---------- welcome ----------
  function initWelcome(ph) {
    // static pager; lifecycle only toggles .live so the wallet keeps floating
    const st = lifecycle(ph, () => sleep(2000));
    bindTaps(ph, (k) => {
      if (k !== 'start') return;
      const pair = ph.closest('.proto-pair');
      const otp = pair && pair.querySelector('[data-proto="otp"]');
      if (otp && otp._otpReset) otp._otpReset();
    }, st);
  }

  // ---------- wallet activation: one phone, the whole flow ----------
  // Email → code → MyKad photo → recognised data → address → SMS code → wallet
  // creation → PIN → Face ID → home. Four scenarios pick the branches; the demo
  // plays the next step whenever nobody has touched the phone for a while, so a
  // visitor can take over at any screen and hand it back by letting go.
  const AV = {
    email: 'noreply@gmail.com',
    name: 'MUHAMMAD ZIKRY BIN',
    idnum: '990114565401',
    states: ['Johor', 'Kedah', 'Kelantan', 'Kuala Lumpur', 'Melaka', 'Negeri Sembilan', 'Pahang', 'Selangor'],
    cities: ['Klang', 'Petaling Jaya', 'Shah Alam', 'Subang Jaya', 'Kajang', 'Selayang'],
  };
  const AV_STAGES = { activate: 0, email: 1, eotp: 2, mykad: 3, camera: 3, name: 4, idnum: 4, address: 5,
    moment: 6, wotp: 6, creating: 6, moreinfo: 6, review: 6, pin: 7, pin2: 7, faceid: 7, home: 8 };
  const AV_STEP = { email: 1, eotp: 1, mykad: 2, name: 3, idnum: 3, address: 4 };

  const avIco = {
    back: '<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M7 1 1 7l6 6"/></svg>',
    close: '<svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="m1 1 12 12M13 1 1 13"/></svg>',
    globe: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="8.2"/><path d="M1.8 10h16.4M10 1.8c2.2 2.3 3.3 5 3.3 8.2s-1.1 5.9-3.3 8.2c-2.2-2.3-3.3-5-3.3-8.2s1.1-5.9 3.3-8.2Z"/></svg>',
    help: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-4 3.5V14h0a2 2 0 0 1-2-2V4.5Z"/><path d="M8 7.2a2 2 0 1 1 2.8 1.8c-.5.2-.8.6-.8 1.1v.3" stroke-linecap="round"/><circle cx="10" cy="12.2" r=".4" fill="currentColor"/></svg>',
    mail: '<svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="1" y="1" width="18" height="14" rx="3"/><path d="m2 3 8 6 8-6" stroke-linecap="round"/></svg>',
    user: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="9" cy="6" r="3.4"/><path d="M2.5 16.5c.8-3 3.4-4.8 6.5-4.8s5.7 1.8 6.5 4.8" stroke-linecap="round"/></svg>',
    card: '<svg width="20" height="16" viewBox="0 0 20 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="1" y="1" width="18" height="14" rx="3"/><path d="M4.5 6h4M4.5 9.5h7" stroke-linecap="round"/></svg>',
    pin: '<svg width="16" height="20" viewBox="0 0 16 20" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M8 19s6.8-6 6.8-11A6.8 6.8 0 0 0 1.2 8C1.2 13 8 19 8 19Z"/><circle cx="8" cy="8" r="2.4"/></svg>',
    home: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 8.5 10 3l7 5.5V16a1.5 1.5 0 0 1-1.5 1.5h-11A1.5 1.5 0 0 1 3 16V8.5Z"/><path d="M8 17.5v-5h4v5"/></svg>',
    camera: '<svg width="20" height="18" viewBox="0 0 20 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M1.5 6A2.5 2.5 0 0 1 4 3.5h2L7.5 1h5L14 3.5h2A2.5 2.5 0 0 1 18.5 6v8.5A2.5 2.5 0 0 1 16 17H4a2.5 2.5 0 0 1-2.5-2.5V6Z"/><circle cx="10" cy="10" r="3.4"/></svg>',
    info: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="8.2"/><path d="M10 9v5" stroke-linecap="round"/><circle cx="10" cy="6.2" r=".6" fill="currentColor"/></svg>',
    search: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="9" cy="9" r="6.5"/><path d="m14 14 4 4"/></svg>',
    check: '<svg width="18" height="14" viewBox="0 0 18 14" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m1.5 7.5 5 5 10-11"/></svg>',
    chev: '<svg width="8" height="14" viewBox="0 0 8 14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m1 1 6 6-6 6"/></svg>',
    flip: '<svg width="18" height="18" viewBox="0 0 18 18" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M15.5 9a6.5 6.5 0 0 1-11.6 4M2.5 9a6.5 6.5 0 0 1 11.6-4"/><path d="M14.5 1.5v3.8h-3.8M3.5 16.5v-3.8h3.8"/></svg>',
    del: '<svg width="24" height="17" viewBox="0 0 28 20" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"><path d="M8 2h17a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H8l-6-8 6-8Z"/><path d="m13 7 6 6m0-6-6 6" stroke-linecap="round"/></svg>',
    face: '<svg width="40" height="40" viewBox="0 0 40 40" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M3 12V8a5 5 0 0 1 5-5h4M28 3h4a5 5 0 0 1 5 5v4M37 28v4a5 5 0 0 1-5 5h-4M12 37H8a5 5 0 0 1-5-5v-4M14 14v3M26 14v3M20 14v8h-2M14 27c3.5 3 8.5 3 12 0"/></svg>',
    plus: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M10 3v14M3 10h14"/></svg>',
    send: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M10 17V3M4 9l6-6 6 6"/></svg>',
    bills: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="2.5" y="2.5" width="6" height="6" rx="1.5"/><rect x="11.5" y="2.5" width="6" height="6" rx="1.5"/><rect x="2.5" y="11.5" width="6" height="6" rx="1.5"/><rect x="11.5" y="11.5" width="6" height="6" rx="1.5"/></svg>',
    gear: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6"><circle cx="10" cy="10" r="2.6"/><path d="M10 1.5l1.6 2.3 2.7-.7.6 2.7 2.6 1-1.2 2.5 1.2 2.5-2.6 1-.6 2.7-2.7-.7L10 18.5l-1.6-2.3-2.7.7-.6-2.7-2.6-1L3.7 10 2.5 7.5l2.6-1 .6-2.7 2.7.7L10 1.5Z" stroke-linejoin="round"/></svg>',
    wallet: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><rect x="2" y="4" width="16" height="13" rx="3"/><path d="M2 8h16M5 4l8-2.5L14 4"/></svg>',
    qr: '<svg width="22" height="22" viewBox="0 0 22 22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M2 7V4a2 2 0 0 1 2-2h3M15 2h3a2 2 0 0 1 2 2v3M20 15v3a2 2 0 0 1-2 2h-3M7 20H4a2 2 0 0 1-2-2v-3M6 11h10"/></svg>',
    chat: '<svg width="20" height="20" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M3 4.5A2.5 2.5 0 0 1 5.5 2h9A2.5 2.5 0 0 1 17 4.5v7a2.5 2.5 0 0 1-2.5 2.5H9l-4 3.5V14a2 2 0 0 1-2-2V4.5Z"/></svg>',
  };

  function avKeypad() {
    let h = '<div class="ph-keypad pv-keys">';
    for (let i = 1; i <= 9; i++) h += '<button class="pk" data-k="' + i + '">' + i + '</button>';
    return h + '<button class="pk pk--ghost" data-k=".">.</button><button class="pk" data-k="0">0</button>'
      + '<button class="pk pk--ghost" data-k="del" aria-label="Стереть">' + avIco.del + '</button></div>';
  }
  const avGlass = (k, ico, x) => '<button class="pv-glass" data-k="' + k + '" style="left:' + x + 'px">' + ico + '</button>';
  function avHead(step, left) {
    let bar = '';
    if (step) { bar = '<div class="pv-steps">'; for (let i = 1; i <= 4; i++) bar += '<i' + (i <= step ? ' class="on"' : '') + '></i>'; bar += '</div>'; }
    return avGlass('back', left === 'close' ? avIco.close : avIco.back, 16) + bar
      + (step ? avGlass('noop', avIco.globe, 278) : '') + (left === 'close' ? '' : avGlass('noop', avIco.help, 330));
  }
  const avField = (cls, ico, label, val, ph) => '<div class="pv-field ' + cls + '"><span class="pv-fico">' + ico + '</span>'
    + '<span class="pv-flabel">' + label + '</span><span class="pv-line"><span class="pv-fval">' + (val || '') + '</span><i class="pv-caret"></i>'
    + '<span class="pv-fph">' + (ph || '') + '</span></span></div>';
  const avBoxes = (n, cls) => { let h = '<div class="pv-boxes ' + (cls || '') + '">'; for (let i = 0; i < n; i++) h += '<i></i>'; return h + '</div>'; };
  const avMyKad = () => '<div class="pv-kad"><b>MALAYSIA</b><span class="pv-kad-chip"></span><span class="pv-kad-num">990114-56-5401</span>'
    + '<span class="pv-kad-l"></span><span class="pv-kad-l s"></span><span class="pv-kad-l"></span><span class="pv-kad-face"></span></div>';

  function avScreens() {
    const s = (id, inner, extra) => '<section class="pv-s ' + (extra || '') + '" data-s="' + id + '">' + inner + '</section>';
    return [
      s('activate', avHead(0, 'back')
        + '<img class="pv-art" src="cases/wallet/activation/wallet.webp" alt="">'
        + '<div class="pv-h1 pv-mid" style="top:432px">Activate e-wallet</div><div class="pv-sub pv-mid" style="top:468px">And get maximum benefit</div>'
        + '<button class="pv-cta" data-k="next" style="top:668px">Activate e-wallet</button>'
        + '<div class="pv-legal">By continuing, you agree to the <em>Terms of Use</em> and <em>Privacy Policy</em></div>'),
      s('email', avHead(1)
        + '<div class="pv-h1">Your email</div><div class="pv-sub">We’ll send a verification code to it</div>'
        + '<button class="pv-fbtn" data-k="field">' + avField('pv-email', avIco.mail, 'Email', '', 'Enter your email') + '</button>'
        + '<button class="pv-cta off" data-k="next">Get code</button>'),
      s('eotp', avHead(1)
        + '<div class="pv-h1">Verification code</div><div class="pv-sub">We’ve sent a verification code to your email. Check “Spam” folder if needed</div>'
        + '<div class="pv-accent" style="top:255px">test@email.com</div>' + avBoxes(4) + '<div class="pv-err">Invalid code</div>'
        + '<div class="pv-resend">Resend code in <span>59</span>s</div><button class="pv-chip" data-k="fill">1234</button>' + avKeypad()),
      s('mykad', avHead(2)
        + '<div class="pv-h1 pv-kad-title">Provide a photo of the front of your MyKad</div>'
        + '<div class="pv-kad-wrap">' + avMyKad() + '</div>'
        + '<button class="pv-btn2" data-k="photo">' + avIco.camera + '<span>Take a photo</span></button>'
        + '<div class="pv-req"><div class="pv-req-h">' + avIco.info + '<b>Please follow these requirements</b></div>'
        + '<p>•&nbsp; Photo is clear and in focus<br>•&nbsp; Entire document and text are visible<br>•&nbsp; Picture is taken from the original document</p></div>'
        + '<button class="pv-cta off" data-k="next">Next</button>'),
      s('camera', avGlass('back', avIco.close, 16)
        + '<div class="pv-cam-hint">Place the front of your MyKad inside the frame</div>'
        + '<div class="pv-cam-frame">' + avMyKad() + '</div>'
        + '<button class="pv-shutter" data-k="shutter" aria-label="Сфотографировать"></button>'
        + '<span class="pv-glass pv-flip">' + avIco.flip + '</span><i class="pv-flash"></i>', 'pv-s--cam'),
      s('name', avHead(3)
        + '<div class="pv-h1">Your full name</div><div class="pv-sub">It should be exactly as shown on your MyKad</div>'
        + avField('pv-name', avIco.user, 'Full name', '', '') + '<div class="pv-warn"></div>'
        + '<button class="pv-cta" data-k="next">Next</button>'),
      s('idnum', avHead(3)
        + '<div class="pv-h1">Your MyKad number</div><div class="pv-sub">It should be exactly as shown on your MyKad</div>'
        + avField('pv-idnum', avIco.card, 'MyKad number', '', 'YYMMDD-PB-###G')
        + '<div class="pv-warn">Sorry, we couldn’t recognize your data, please enter it manually</div>'
        + '<button class="pv-cta" data-k="next">Next</button>' + avKeypad()),
      s('address', avHead(4)
        + '<div class="pv-h1">Your home address</div><div class="pv-sub">Please tell us where you live.</div>'
        + '<div class="pv-addr">'
        + '<button class="pv-fbtn" data-k="state">' + avField('pv-state', avIco.pin, 'State', '', 'Select state') + '</button>'
        + '<button class="pv-fbtn" data-k="city">' + avField('pv-city', avIco.pin, 'City', '', 'Select city') + '</button>'
        + avField('pv-street', avIco.home, 'Street, house number', 'No. 5, Jalan SS 2/24', '')
        + avField('pv-post', avIco.mail, 'Postcode', '47300', '') + '</div>'
        + '<button class="pv-cta off" data-k="next">Next</button>'
        + '<div class="pv-dim"></div><div class="pv-sheet"><div class="pv-sheet-head">' + avGlass('sheetx', avIco.close, 16) + '<b></b></div>'
        + '<div class="pv-search">' + avIco.search + '<span></span></div><div class="pv-list"></div>'
        + '<button class="pv-cta off" data-k="pick">Select</button></div>'),
      s('moment', '<div class="pv-spin"></div><div class="pv-h1 pv-mid" style="top:452px">Just a moment!</div>'
        + '<div class="pv-sub pv-mid" style="top:488px">Your request is being processed. This may take some time.</div>'),
      s('wotp', avHead(0)
        + '<div class="pv-h1">Enter 6-digit code</div><div class="pv-sub">We’ve sent you a verification code via SMS</div>'
        + '<div class="pv-accent" style="top:231px">+60 11 1000 0086</div>' + avBoxes(6, 'pv-boxes--6')
        + '<div class="pv-resend">Resend code in <span>30</span>s</div><button class="pv-chip pv-chip--6" data-k="fill">123456</button>' + avKeypad()),
      s('creating', '<img class="pv-art" src="cases/wallet/activation/hourglass.webp" alt="">'
        + '<div class="pv-h1 pv-mid" style="top:432px">We’re getting your wallet ready</div><div class="pv-sub pv-mid" style="top:468px">Please don’t close the app</div>'
        + '<div class="pv-btn2 pv-bottom">' + avIco.chat + '<span>Support</span></div>'),
      s('moreinfo', '<img class="pv-art" src="cases/wallet/activation/moreinfo.webp" alt="">'
        + '<div class="pv-h1 pv-mid" style="top:432px">We need more information</div><div class="pv-sub pv-mid" style="top:468px">Tell us about your job, income, and how you’ll use the wallet.</div>'
        + '<button class="pv-cta" data-k="next" style="top:672px">Go to the form</button><div class="pv-btn2 pv-bottom pv-bottom--low">' + avIco.chat + '<span>Support</span></div>'),
      s('review', '<img class="pv-art" src="cases/wallet/activation/review.webp" alt="">'
        + '<div class="pv-h1 pv-mid" style="top:432px">Review in progress</div><div class="pv-sub pv-mid" style="top:468px">We’re verifying your information. This usually takes a few minutes to a few days in rare cases. We’ll notify you once it’s ready.</div>'
        + '<div class="pv-btn2 pv-bottom">' + avIco.chat + '<span>Support</span></div>'),
      s('pin', avHead(0, 'close') + '<div class="pv-h1">Create user PIN</div>'
        + '<div class="pv-sub">Set up your 6-digit user PIN for wallet authentication purposes.</div>' + avBoxes(6, 'pv-boxes--pin') + avKeypad()),
      s('pin2', avHead(0, 'close') + '<div class="pv-h1">Confirm user PIN</div>'
        + '<div class="pv-sub">Re-enter your 6-digit user PIN to confirm.</div>' + avBoxes(6, 'pv-boxes--pin') + avKeypad()),
      s('faceid', avGlass('next', avIco.close, 16) + '<div class="pv-face">' + avIco.face + '</div>'
        + '<div class="pv-h1 pv-mid" style="top:366px">Enable Face ID</div><div class="pv-sub pv-mid" style="top:402px">Log in and confirm payments faster with Face ID instead of your PIN.</div>'
        + '<button class="pv-cta" data-k="faceid" style="top:668px">Enable Face ID</button><button class="pv-link" data-k="next">Not now</button>'),
      s('home', '<div class="pv-hero"></div>'
        + '<div class="pv-ava"><i>M</i><span>Milana S.</span>' + avIco.chev + '</div>'
        + '<span class="pv-glass" style="left:278px;top:59px">' + avIco.wallet + '</span><span class="pv-glass" style="left:330px;top:59px">' + avIco.gear + '</span>'
        + '<div class="pv-bal-l">Wallet balance · *2441</div><div class="pv-bal">RM 0.00</div>'
        + '<div class="pv-qa"><span>' + avIco.plus + 'Top up</span><span>' + avIco.send + 'Send</span><span>' + avIco.bills + 'Pay bills</span></div>'
        + '<div class="pv-promo"><b>AHA</b><small>Get a card for online payments</small><span>Fasspay Virtual Card</span></div>'
        + '<div class="pv-tx"><b>Last transactions</b>' + avIco.chev + '<small>There are no transactions yet</small></div>'
        + '<div class="pv-tab"><span class="on">' + avIco.home + '</span><span class="pv-tab-qr">' + avIco.qr + '</span><span>' + avIco.chat + '</span></div>'
        + '<div class="pv-toast">' + avIco.check + 'Your wallet is ready</div>', 'pv-s--home'),
    ].join('');
  }

  function initActivate(ph) {
    const figure = ph.closest('.pv-demo') || ph.parentElement;
    const stack = ph.querySelector('.pv-stack');
    stack.innerHTML = avScreens();
    const scr = (id) => stack.querySelector('[data-s="' + id + '"]');
    const q = (id, sel) => scr(id).querySelector(sel);
    const ctrl = figure.querySelector('.pv-ctrl');

    let S; // flow state
    let cur = null;
    let hist = [];
    let timers = [];
    let scenario = 'ok';
    let enteredAt = 0;
    const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };

    function show(id, dir) {
      const prev = cur ? scr(cur) : null;
      const next = scr(id);
      if (prev === next) return;
      stack.querySelectorAll('.pv-s').forEach((el) => { if (el !== prev && el !== next) el.className = el.className.replace(/ ?pv-(on|left|right)/g, ''); });
      next.classList.remove('pv-left', 'pv-right', 'pv-on');
      next.classList.add(dir < 0 ? 'pv-left' : 'pv-right', 'pv-snap');
      void next.offsetWidth;
      next.classList.remove('pv-snap', 'pv-left', 'pv-right');
      next.classList.add('pv-on');
      if (prev) { prev.classList.remove('pv-on'); prev.classList.add(dir < 0 ? 'pv-right' : 'pv-left'); }
      cur = id;
      enteredAt = Date.now();
      enter(id);
      if (ctrl) {
        const stage = AV_STAGES[id];
        ctrl.querySelectorAll('.pv-flow li').forEach((li, i) => {
          li.classList.toggle('done', i < stage);
          li.classList.toggle('now', i === stage);
        });
      }
    }
    function go(id) { if (cur) hist.push(cur); show(id, 1); }
    function back() {
      if (!hist.length) return;
      let id = hist.pop();
      while (id === 'camera' || id === 'moment' || id === 'creating') id = hist.pop() || 'activate';
      show(id, -1);
    }

    // ---- per-screen rendering ----
    function setField(f, val) {
      f.querySelector('.pv-fval').textContent = val;
      f.classList.toggle('has', !!val);
    }
    function boxes(id, n, err) {
      q(id, '.pv-boxes').querySelectorAll('i').forEach((b, i) => {
        b.classList.toggle('filled', i < n);
        b.classList.toggle('active', i === n && !err);
      });
      q(id, '.pv-boxes').classList.toggle('err', !!err);
    }
    const fmtId = (d) => d.length <= 6 ? d : d.length <= 8 ? d.slice(0, 6) + '-' + d.slice(6) : d.slice(0, 6) + '-' + d.slice(6, 8) + '-' + d.slice(8);
    function cta(id, on, sel) { q(id, sel || '.pv-cta').classList.toggle('off', !on); }

    function enter(id) {
      const e = scr(id);
      if (id === 'email') { setField(q('email', '.pv-field'), S.email); q('email', '.pv-field').classList.toggle('focus', !!S.email); cta('email', !!S.email); }
      if (id === 'eotp') { S.code = ''; S.err = false; boxes('eotp', 0); e.classList.remove('has-err'); }
      if (id === 'mykad') {
        e.classList.toggle('taken', S.photo);
        q('mykad', '.pv-kad-title').textContent = S.photo ? 'Ensure your document is clear, with no blur or glare' : 'Provide a photo of the front of your MyKad';
        q('mykad', '.pv-btn2 span').textContent = S.photo ? 'Retake a photo' : 'Take a photo';
        cta('mykad', S.photo);
      }
      if (id === 'name') {
        const miss = scenario === 'manual';
        setField(q('name', '.pv-field'), S.name);
        q('name', '.pv-warn').textContent = '';
        cta('name', !!S.name);
        if (miss && !S.name) { // nothing recognised: the name is typed in
          S.name = ''; let i = 0;
          const tick = () => { if (cur !== 'name') return; S.name = AV.name.slice(0, ++i); setField(q('name', '.pv-field'), S.name); if (i < AV.name.length) later(tick, 45); else cta('name', true); };
          q('name', '.pv-field').classList.add('focus'); later(tick, 500);
        }
      }
      if (id === 'idnum') {
        e.classList.toggle('manual', scenario === 'manual');
        setField(q('idnum', '.pv-field'), fmtId(S.id));
        q('idnum', '.pv-field').classList.toggle('focus', scenario === 'manual');
        cta('idnum', S.id.length === 12);
      }
      if (id === 'address') renderAddr();
      if (id === 'moment') later(() => cur === 'moment' && go('wotp'), 1700);
      if (id === 'wotp') { S.code = ''; boxes('wotp', 0); }
      if (id === 'creating') later(() => { if (cur !== 'creating') return; go(scenario === 'info' && !S.reviewed ? 'moreinfo' : 'pin'); }, 2300);
      if (id === 'review') later(() => { if (cur !== 'review') return; S.reviewed = true; toast('Verification passed'); later(() => cur === 'review' && go('pin'), 1200); }, 2600);
      if (id === 'pin' || id === 'pin2') { S.code = ''; boxes(id, 0); }
      if (id === 'home') later(() => cur === 'home' && scr('home').classList.add('toasted'), 500);
    }
    function toast(text) {
      const t = scr(cur).querySelector('.pv-toast') || (() => { const d = document.createElement('div'); d.className = 'pv-toast'; scr(cur).appendChild(d); return d; })();
      t.innerHTML = avIco.check + text;
      scr(cur).classList.add('toasted');
    }

    // address + bottom sheet
    function renderAddr() {
      const a = scr('address');
      setField(q('address', '.pv-state'), S.state);
      setField(q('address', '.pv-city'), S.city);
      a.classList.toggle('st1', !!S.state);
      a.classList.toggle('st2', !!S.city);
      cta('address', !!S.city, ':scope > .pv-cta');
    }
    function openSheet(kind) {
      const a = scr('address');
      S.sheet = kind; S.pick = '';
      a.querySelector('.pv-sheet-head b').textContent = kind === 'state' ? 'State' : 'City';
      a.querySelector('.pv-search span').textContent = kind === 'state' ? 'Search state' : 'Search city';
      a.querySelector('.pv-list').innerHTML = (kind === 'state' ? AV.states : AV.cities)
        .map((v) => '<button data-k="opt:' + v + '">' + v + '<i>' + avIco.check + '</i></button>').join('');
      a.querySelector('.pv-sheet .pv-cta').classList.add('off');
      a.classList.add('sheet');
    }
    function closeSheet() { scr('address').classList.remove('sheet'); S.sheet = null; }

    // ---- input ----
    function digit(k) {
      const id = cur;
      if (id === 'eotp' || id === 'wotp' || id === 'pin' || id === 'pin2') {
        const n = id === 'eotp' ? 4 : 6;
        if (S.busy) return;
        if (k === 'fill') { autofill(id === 'eotp' ? '1234' : '123456'); return; }
        if (k === 'del') { S.code = S.code.slice(0, -1); boxes(id, S.code.length); return; }
        if (!/^\d$/.test(k) || S.code.length >= n) return;
        if (S.err) { S.err = false; scr(id).classList.remove('has-err'); }
        S.code += k; boxes(id, S.code.length);
        if (S.code.length < n) return;
        S.busy = true;
        if (id === 'eotp' && S.code !== '1234') {
          later(() => { S.err = true; boxes('eotp', 4, true); scr('eotp').classList.add('has-err'); }, 250);
          later(() => { S.busy = false; S.code = ''; boxes('eotp', 0, true); }, 1300);
          return;
        }
        if (id === 'pin2' && S.code !== S.pin) {
          later(() => { boxes('pin2', 6, true); }, 200);
          later(() => { S.busy = false; S.code = ''; boxes('pin2', 0); }, 1100);
          return;
        }
        if (id === 'pin') S.pin = S.code;
        later(() => q(id, '.pv-boxes').classList.add('ok'), 150);
        later(() => {
          S.busy = false; q(id, '.pv-boxes').classList.remove('ok');
          go(id === 'eotp' ? 'mykad' : id === 'wotp' ? 'creating' : id === 'pin' ? 'pin2' : 'faceid');
        }, 800);
        return;
      }
      if (id === 'idnum' && scenario === 'manual') {
        if (k === 'del') S.id = S.id.slice(0, -1);
        else if (/^\d$/.test(k) && S.id.length < 12) S.id += k;
        else return;
        setField(q('idnum', '.pv-field'), fmtId(S.id));
        cta('idnum', S.id.length === 12);
      }
    }
    async function autofill(code) {
      for (const d of code) {
        if (!S || S.busy) return;
        press(scr(cur).querySelector('.pk[data-k="' + d + '"]'));
        digit(d);
        await sleep(150);
      }
    }
    function typeEmail() {
      if (S.email) return;
      const f = q('email', '.pv-field');
      f.classList.add('focus');
      let i = 0;
      const tick = () => {
        if (cur !== 'email') return;
        S.email = AV.email.slice(0, ++i); setField(f, S.email);
        if (i < AV.email.length) later(tick, 55); else cta('email', true);
      };
      tick();
    }

    function key(k) {
      if (!S) return;
      if (k === 'noop') return;
      if (k === 'back') { if (cur === 'camera') { back(); return; } if (S.sheet) { closeSheet(); return; } back(); return; }
      if (k === 'sheetx') { closeSheet(); return; }
      if (cur === 'address' && k.startsWith('opt:')) {
        S.pick = k.slice(4);
        scr('address').querySelectorAll('.pv-list button').forEach((b) => b.classList.toggle('sel', b.dataset.k === k));
        scr('address').querySelector('.pv-sheet .pv-cta').classList.remove('off');
        return;
      }
      if (k === 'pick') { if (!S.pick) return; if (S.sheet === 'state') { S.state = S.pick; S.city = ''; } else S.city = S.pick; closeSheet(); renderAddr(); return; }
      if (k === 'state') { openSheet('state'); return; }
      if (k === 'city') { if (S.state) openSheet('city'); return; }
      if (k === 'field') { typeEmail(); return; }
      if (k === 'photo') { go('camera'); return; }
      if (k === 'shutter') {
        scr('camera').classList.add('snap');
        later(() => { scr('camera').classList.remove('snap'); S.photo = true; back(); }, 450);
        return;
      }
      if (k === 'faceid') { scr('faceid').classList.add('scan'); later(() => { scr('faceid').classList.remove('scan'); go('home'); }, 1200); return; }
      if (k === 'next') {
        const nextOf = { activate: 'email', email: 'eotp', mykad: 'name', name: 'idnum', idnum: 'address', address: 'moment',
          moreinfo: 'review', faceid: 'home' };
        if (cur === 'email' && !S.email) return;
        if (nextOf[cur]) go(nextOf[cur]);
        return;
      }
      digit(k);
    }

    function reset(sc) {
      timers.forEach(clearTimeout); timers = [];
      if (sc) scenario = sc;
      S = { email: '', code: '', err: false, busy: false, photo: false, name: scenario === 'manual' ? '' : AV.name,
        id: scenario === 'manual' ? '' : AV.idnum, state: '', city: '', sheet: null, pick: '', pin: '', reviewed: false };
      stack.querySelectorAll('.pv-s').forEach((el) => { el.classList.remove('pv-on', 'pv-left', 'pv-right', 'sheet', 'toasted', 'has-err', 'taken', 'st1', 'st2', 'snap', 'scan'); });
      stack.querySelectorAll('.pv-field').forEach((f) => f.classList.remove('focus'));
      hist = []; cur = null;
      show('activate', 1);
      if (ctrl) ctrl.querySelectorAll('[data-sc]').forEach((b) => b.classList.toggle('on', b.dataset.sc === scenario));
    }

    // ---- the demo: one step at a time, only while nobody is touching the phone ----
    async function tap(sel) {
      const el = typeof sel === 'string' ? scr(cur).querySelector(sel) : sel;
      if (!el || el.classList.contains('off')) return;
      press(el);
      key(el.dataset.k);
    }
    async function demoStep() {
      switch (cur) {
        case 'activate': return tap('.pv-cta'), 900;
        case 'email': if (!S.email) { key('field'); return 1600; } return tap('.pv-cta'), 900;
        case 'eotp':
          if (scenario === 'code' && !S.triedWrong) { S.triedWrong = true; for (const d of '4815') { press(q('eotp', '.pk[data-k="' + d + '"]')); digit(d); await sleep(260); } return 2000; }
          tap('.pv-chip'); return 1900;
        case 'mykad': if (!S.photo) return tap('.pv-btn2'), 1100; return tap('.pv-cta'), 900;
        case 'camera': return tap('.pv-shutter'), 1400;
        case 'name': return S.name.length === AV.name.length ? (tap('.pv-cta'), 900) : 600;
        case 'idnum':
          if (scenario === 'manual' && S.id.length < 12) {
            const d = AV.idnum[S.id.length]; press(q('idnum', '.pk[data-k="' + d + '"]')); digit(d); return 170;
          }
          return tap('.pv-cta'), 900;
        case 'address': {
          const a = scr('address');
          if (S.sheet) {
            const want = S.sheet === 'state' ? 'Selangor' : 'Petaling Jaya';
            if (S.pick !== want) return tap(a.querySelector('.pv-list [data-k="opt:' + want + '"]')), 700;
            return tap(a.querySelector('.pv-sheet .pv-cta')), 900;
          }
          if (!S.state) return tap(a.querySelector('[data-k="state"]')), 900;
          if (!S.city) return tap(a.querySelector('[data-k="city"]')), 900;
          return tap(a.querySelector(':scope > .pv-cta')), 900;
        }
        case 'wotp': tap('.pv-chip'); return 2000;
        case 'moreinfo': return tap('.pv-cta'), 900;
        case 'pin': case 'pin2':
          if (S.busy) return 400;
          { const d = '147258'[S.code.length]; press(q(cur, '.pk[data-k="' + d + '"]')); digit(d); return 230; }
        case 'faceid': return tap('.pv-cta'), 1800;
        case 'home': await sleep(4200); if (cur === 'home') reset(); return 600;
        default: return 500; // screens that move on by themselves
      }
    }
    const st = { visible: false, lastUser: 0, gen: 0 };
    const idle = () => Date.now() - st.lastUser > 6000;
    async function loop(gen) {
      await sleep(900);
      while (gen === st.gen && st.visible) {
        if (!idle() || reduceMotion || S.busy) { await sleep(400); continue; }
        // every new screen stays up long enough to be read before the demo acts on it
        const dwell = 2000 - (Date.now() - enteredAt);
        if (dwell > 0) { await sleep(dwell); continue; }
        const wait = await demoStep();
        // short beats for keypad presses, a readable pause after every real step
        await sleep(wait < 400 ? wait : (wait || 600) + 700);
      }
    }
    watch(ph, (active) => {
      st.visible = active;
      ph.classList.toggle('live', active);
      if (active) loop(++st.gen); else st.gen++;
    });
    bindTaps(ph, key, st);

    // resend countdowns tick while visible
    setInterval(() => {
      if (!st.visible || !S) return;
      ['eotp', 'wotp'].forEach((id) => {
        const el = q(id, '.pv-resend span');
        let v = +el.textContent - 1; if (v < 1) v = id === 'eotp' ? 59 : 30;
        el.textContent = v;
      });
    }, 1000);

    // controls beside the phone: scenario, theme, restart
    if (ctrl) ctrl.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.sc) { st.lastUser = 0; reset(b.dataset.sc); }
      if (b.dataset.theme) {
        const dark = b.dataset.theme === 'dark';
        ph.classList.toggle('ph--dark', dark); ph.classList.toggle('ph--light', !dark);
        ctrl.querySelectorAll('[data-theme]').forEach((x) => x.classList.toggle('on', x === b));
      }
      if (b.dataset.restart != null) { st.lastUser = 0; reset(); }
    });
    ph._av = { show: (id) => show(id, 1), key, reset, pause: () => { st.lastUser = Date.now() + 1e9; } };
    reset('ok');
  }

  const INIT = { amount: initAmount, otp: initOtp, welcome: initWelcome, activate: initActivate };

  function fitModal(root) {
    const stage = root.querySelector('.proto-modal-stage');
    if (!stage) return;
    const mobile = window.innerWidth <= 680;
    const fit = mobile
      ? Math.min(0.9, (window.innerWidth - 64) / 437)
      : Math.min(0.9, (window.innerHeight - 40 - 120) / 888, (window.innerWidth - 120) / (437 * 2 + 72));
    stage.style.setProperty('--fit', Math.max(0.4, fit).toFixed(3));
  }

  // ---------- about card: one dot cloud morphing Figma → Claude → portrait ----------
  // Every shape is rasterised once and sampled on a regular grid tuned so it yields ~N points;
  // the same N particles then fly between the shapes. The cursor pushes them away.
  const MORPH = { box: 250, n: 2800, hold: 2.6, fly: 1.7 };
  const SHAPES = [
    { name: 'figma', aspect: 2 / 3, draw(g, w, h) {
      const u = w / 2, r = u / 2;
      const half = (x, y, col, left) => { // half-pill: round on one side
        g.fillStyle = col; g.beginPath();
        if (left) { g.arc(x + r, y + r, r, Math.PI / 2, Math.PI * 1.5); g.lineTo(x + u, y); g.lineTo(x + u, y + u); }
        else { g.moveTo(x, y); g.arc(x + r, y + r, r, -Math.PI / 2, Math.PI / 2); g.lineTo(x, y + u); }
        g.closePath(); g.fill();
      };
      half(0, 0, '#F24E1E', true);
      half(u, 0, '#FF7262', false);
      half(0, u, '#A259FF', true);
      g.fillStyle = '#1ABCFE'; g.beginPath(); g.arc(u + r, u + r, r, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#0ACF83'; // drop: a circle with a square top-right corner
      g.beginPath(); g.arc(r, 2 * u + r, r, 0, Math.PI * 2); g.fill();
      g.fillRect(r, 2 * u, r, r);
    } },
    { name: 'claude', aspect: 1, draw(g, w, h) {
      // starburst: rays of slightly different length around the centre
      const cx = w / 2, cy = h / 2, R = w / 2;
      const lens = [1, 0.78, 0.92, 0.7, 0.98, 0.82, 0.9, 0.74, 1, 0.8, 0.94, 0.72];
      g.strokeStyle = '#D97757'; g.lineCap = 'round'; g.lineWidth = w * 0.09;
      lens.forEach((l, i) => {
        const a = (i / lens.length) * Math.PI * 2 + 0.2;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(cx + Math.cos(a) * R * l * 0.92, cy + Math.sin(a) * R * l * 0.92); g.stroke();
      });
    } },
    // portrait comes from a 108px face crop of avatar.jpg inlined as a data URI: a data image does not
    // taint the canvas, so it can be sampled even when the page is opened straight from disk (file://)
    // framed on the face (the photo is mostly lake and sky) with a contrast boost so features read in dots
    { name: 'portrait', aspect: 1, contrast: 1.35, img: 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAgAASABIAAD//gAQTGF2YzYyLjI4LjEwMQD/2wBDAAgGBgcGBwgICAgICAkJCQoKCgkJCQkKCgoKCgoMDAwKCgoKCgoKDAwMDA0ODQ0NDA0ODg8PDxISEREVFRUZGR//xACZAAACAwEBAQEAAAAAAAAAAAAFBgMHBAIIAQABAAIDAQEAAAAAAAAAAAAAAAQDAgUBAAYQAAIBAgQEBAQDBgUFAQEAAAECAxEEABIFITFBURMGYSJxMkIUB4GhI1JiM7GR0SQVwRbw4YKSFzRTchEAAgIBBAECBgMAAwEAAAAAAQACEQMSIQQxE1FBFAUiMmFxUkKBI7Ghkf/AABEIAGwAbAMBEgACEgADEgD/2gAMAwEAAhEDEQA/ADlMdlcerct8m8xUxLkxuzF554C4mC42yxeeY8tcTBcSv8sdnunmLLgnY3JtGJ7aSA8nUHf3xIyiOyj5sPkHZH6e3PQW48kYo0KTwFT0pgmbhs+eMLGd6ZQNq9K4I1REbtH8X06bJVUb6WSy79OFYJGJAU1UVbyHnjSXJrU1LHfqcNOQD37YRiNvwxIPo7qkXOq7gDidsaKRlaZSW/ar/phmoVdq9762Y1ewZj/1KafoEdwhku5+1UkAAry5k9OmBRdgKVNOlTgXNzskTWOGpL0x9gmcfh45C8k6Q/JLolZotO0S1R1M/d/bBYeqnthXxVnNzMvUSG0oNqMHDx9yBarUSukF5p8albMRpSmbKFG3mzYSyWHDbFNPDnl9923NA9t1jzYIfYBXq0dyB7W+61OAKqx3JgFfWENfT+754TgScU8OLk/hqbgAR+0t3l5WP+dNJqvtNyy6Rn7sr3V43IPsv98AjXFfHHyo7RHjH4bL6gewQ2GTJxpby+stdsTQD9ndXldo0EaE1VK1oOmNcWk386B47aRlPA044hjhIRF7n1Vz5uGEiCd/2smQT9I2WQ4meQsDZyZBiXLh1sLR6dDDkGJgmJ2wt7/GVMYjFMbbaza5kCKVWvFmNABiW5U5c/jiWGldDB5Jfc5AgwxjRrCBO5JdGWm+VKCvlXjhx3/bWS5ueqEa/Kkx09tpj4GIn79X4V/LgN4o12PT7qSG3MaxBVoxbYHiQS3qqRsacMWUpaB9RpocvKyS2JtrseM5ehb6TBw8UBsKZ5tWijd1KMO3QlmoNjwKj5s35c8J8d3pt7DLLK5lPcy5e7SRZD8KA19II2BYUOLLL8xjD7WhnKZO7W4flBmBqL6ACAjQTNr4nE11MArOIqssS5cx9+u2F/8AzXTtGuUsYLSO2v8AOjzvclpmhzbgB1+IhePLB2T5nlMu9kERJCFj+U4RCtO6Zr63Xm11gXThRaXCoRQuKGjHhRa1y9TisG8RTjULmCCS5vgZSbSahgKuzDOwDUUoT6RmqMW+H5tj6md2p0Rrrdps/wAhkSZQ2/Dcicr7bejZZgcprRsv/cOnX8MK+neIEnRIHaO2mDMHFuEYOy7GI71zH5nWmPS4+TDL1IPnISnEijQfKZeJlxGpQL6qUIz7AK05d6YlSSCUDtujEKKqp+Hbh0OPUX72hcPKJw7t8buDVU2HzDAceYmqBYivliYrg0G2FoFMumJErSvCu/8A088TAY2ZYE25GNlkPw7beKxgHclheTKQQrOBty9I4+eMgrxwPlOWf0iWleapKxeGG5jaOJH9Jw6pqcnqghKR/KuZRQe3LATM3X8ziuPHgNpGynUD3FshzDX0ih6NfrPsWPJjXWoy/lhmpTqrsqtKRp9A5QuNYif9lgOtDQfjhupHOWPqji0qOInof/WEAqNsEzaWShS071pvQcT5YcTq9kXy5PYKBsnR4+MC5ILUrxLO0kllNFWlPc7DEXj23s/9tX0sBk7sPbdA3CpbKT57YlyhohdI3JlknHdhwSZZOyl8WOKMri0/408QGXUv0oIpjQJ3Wq6n08BGdgQOJ4nC9OTmL5SSGrw+djQYCIBJLtxHbY2YjZ4CRpm0G/iXUHnuIY/p6HNxqxUemm+zV67CmMzWs1vHMxjNKE0I415YjKLxkC6JFn4iljqf1kEyvHCJJGoLhv4ojBooB41IwtpdXEFclKkAbirD26U644B0EU4xog0nJtRubxooTIUWJOxmRQC0dfgr59cQWGlXNzF3RUg1O/Cg4knG0wOQBlbIYjJns5LWxvj9O7khxR3NSEboBzBwPe3ktLhGKlVIzCo6n88T07MQdTDU9PHKIb08FlbnSxcjdmmlSQciyHZx0qOPLEX2zLTaDIMnwXsgqBxBUHFnwRWJziTAxGy0/wA0n9Ye52MyyBa4oDMwUUHmTQD3xpFpLQHIdzTlgyWTQLq1HmggwhrPovHHlb0umKP4lxEo50NfbH42sij1UH4448mZ6iXjlB+2nvhIH+zLwyHq/WsrVV/+hM1OAqRXma8/bEiLbKuUxM55sWoa9B5YiM0r+1j9b3w2MD7gzGkdhHvBlYgOHHUCn88Eh9OuwhP/AJ4Jjl26RryeqJLGAewl/wDF/B/W3oOU0UcmCAmv44qSb7t6wsitFp+n5WNe3ndyFpuc+1aHfzxHJK/VQeQCN2WKNLxhAPYbhfv85M46UAFPbFIn7oeKW3kmsovSy5EtwTVuEhNSKry5dcMGj3so/n9GEtf4XeMN1MZJARSNaDgFFcUr/wCyfE8iMq3luWNKMttErbdCTTfnguNDeyh+b9ostR7pJ8QbS8R2H1Wg6rGRT/Cs3XdCDis9L8e+IdSvDBeX9v2LmP6btxRIi5ztVwa+puB39sF55gw2Qc+aZiNIUceBGWDZfL8OGWfTk/sKifQuLQNAgvYZjPXOGBQj5SDUEcjhq0yGGytA1QKFhI7GgqhIwjJ2wlLXsm4Yaj+kgYfhSYXZB3Pq4Lrw/aSIoJ3pQnqcaW1rSp5O0LgCU/LRv7Y63tNO+MOiYQQ8HaatWozE1/PDIYjQEUoeeO1Hpy92J48SuEb3cWmaZb2EAgjXMqg/FvWprviC81G8jbtWVsJm+Z3kVEX8PiOOLLY+ysRjEMJdsms6RFqdoyCJO4oqhCgEU5DHem3l6zZbuOFTUUaJwd+mXjieMvQlEFhmjYeldetp7wHrOl6Jon0t5OlvN9TPJWQHKEooBLdSeA44rvxVfCApaHZlmlmIUD4CaDMTwrywViygCiUWGPUSSS1PJ48gPJTZfMZCGHHjHfcv03PL4y0CKrHVLMUrwqSfYAb483y3YqixhjnaiSZgQp4ke4xYkxrYhE0bNEPIkXfs+gZfuN4ZjUn693OWtI7V9/3amm55Y8+PKkVaTZpG9JoDRmOwqOnmMEeSPqjCKvRMrW8m+5vhuqml8QQSzdgDLThUZqmvlwxUfifQH0XUGs+9VxbW8mY8hNGrlQBtsTTBfxY9CjdIx4skltY/c/Qflhv2HXtxj+ZxRMiXrOwRCQhy5hmo1OeCvix6IwmEb4WXqk/69/Q6hlDfS3RZqFMkTnKn7B22OLooVahYk8fSaA+RwzRL+La6Q5cfUNfbTiadrbDLHp15QghiYzUk+Z6csXJkZqetgRxry8umKsYpfxbSgn6o+oQWnV8N+IpAoFhcgAU9WUU398XMqDNQl68tiQR59MVnhkf6tnSbriPdCtqZPCPicsHSzoaih7iLupqGpXj54t1IhEd81KcC1AAMVvw0zezY3Ed+yb5YDTK6kCCEMXLYe6NjgupbCFLiCOO5yZp4W9cefmarsa8cGYqSLmEbZAdpHIGeo+GNPiIHHMaY87nxHESSnfMjGYuL6rDmhyhGQO9b/trPlN45aZKLerrUgaCGO0tlJ2nhjXPTyrWmGa8VHuDHFsQKuRxAPAKOpwBRYxneza+PdddOSxhuILCKKeVpip/iOfUa8z1xI9I1I7vBt1k2K+1eONrdkCA4AQGWoFWZ/DjG6kmWeVJHY5mV23B8q0wWnuVz9yMFd8uZjQMemXp/LGgByRFKNBJW3Tr0rS4rJAal24s7mrMfc42WHdv5bWBFyNOyqRUelfmNfIbjGjdhAnUKNKpjTA37OZ5XEgorXPt4NavJLya+liMip+lGikLReALH/hwf1TwD4ptbW+tre4i1nT5FdrcPKYr63fikiOaA5fmjrvyxcYeCdAlqG6IMk6rWWh5PN8uWRo/xSDjAldKfF9ttPhDKby5kJ4jNEMv7y03Bw3CDS1tLeKRCbjtoGmQMJFZQM5BB+IkHc4N+EiTRkEISnE3qQPiJj+qeaOxjsqkPgHSI5kkaW6lKOGAeUBSyEEVAFaVG+GHULu20mF7qS9VrVNmW5GWc14IhUes+WD/gIj3UQ5unsoHxR9F+Thxl9gpHan4dt9XvHvNQnnuLpgq5lbIEVBREVV2XKNq8cFNN1C11q2Sa3JELEr3BlWQEfLlO/kTh/wADEr4ZfJj1BHPKl6BTOHjkiE8KaWqgdlvczSVPmaYZAhQZVVQB/wDoTm9zhPwWMJAMiFvxUvQI5RyvncPlESpx9TMS/RqClMTRuKZWVUqCu1cm37XPjjHtQZbObv1Z43kIzIduRDFTTkDiN+2hKFIKuKAIjMdzzyb/ANcYTTGUgGdPQBkyKztGvqnYhqgqoU+xr8pw5aH4ScRJNdGIGg7UJVh6Tw7hrmAPTGg2hZuTZqLxFJmHje8lOur0WwhYkh5I5CqycfSaZgDt7YD/AHQ1eK38Ri27ZiFraRJkHwKz+ohPI7Yny5kigUT6pe7nDhG7KVERj09TapLFHPNHnkkWIsijdmccFHvwwm/5mbm3u4439Zgcih3Wg3ynEZRuNXbIimcZGMrYVZXe1ubTX7dbnIUkydu5iBIaN6VOVhv6flOFDR76TSrlZFP6MyRt5EhQD+NfiwFKAiV84Nthy6o7oeKdLTcG5tFWF4YL9VH6c0kjLIy8s5HxEcCcRzXdpcAOHyjjlPAE8aHphGyzQ2UI3ujRzUGNIg796QL3AtAB8MSHiFrzPMnfGK5vc9YoeB+Jz06DEdIpmBSzIdKictSWt9RaCZJozTtkZae4FMDtMHfnB3MUJBanzP8AJGPMnc+WMxx3X4YapMZz1Kpy0hsm88R3VvZ3c4kNRGVi/ceSgr7gVwraxOYrDIeNczfhvTDDEgLMv0ilc91ZlaNW+KM7ltzw/wCeeFS711Y1b9SICvCtaflgfc9snnE9caXbeLbqLTriWWJGWSVJIqFkkUbGh2K9RjJ9u78al4jCCpItLginmANsbDHE+zLG9/tPNixeCNW0TSLNI2guOxHlbJCoota52+csRuT1w7adfzqILaZwWiQmRl50+EE9FHxYIwcmERo6RTDtDz4JylYGyW11lmYmt0jEGhzIK7ct98WNc6BouqSfUyxZXcCvbOUH94gcz1xag2Ni1oy5Me3/AG1co0abE44H2aqRSFAidsvMANmrXgD/AK4wRXM87ZnlevKlBT+gxYsf7Nc7/VdPCWmfV3hu7iNezbDMqnNneb5a8svPBTQT2dFt3X4pJWZ25kggfywPypmIoK8+81/HhZtfxhUE0dTJfjUsin2kQ1p7MuA0rENIQaf4Z39mTNlIwjTta8gaVxefPv3E1JdQ8TatNHI8ifUlULHcKgAy+y7gYW9QJeeVmJLPJIzHqS5qThA2eeedPh2df8zgjkaiTB4jXh61I3wIJK+tTRhuCOWNHbEu242jb6WDD2yO4nRTz4dyJuG/McDiL7d3Mt9pk0czZhaShYm+bKwzZWJrUA8MEeHyC3MMiHRPSwkxvpN5G1IJ1ynlKGUj3AqD+GHWS3RVB35dP7YgeLP0ToyK7zbIx6VKz0i5Y/4u4BXh27dSub/+nbh+GGyKJWah/LAcOJIthLYJBzooLHY2yWyIEQKF/hpxAJ4sx4k+ZwSdFtrOedB60Ula7iowNHCIOzmV0shkrCl/cDVxp1iLfPSebYAfFT5iegOK58W31xe6xdmZy3bfIg5BQOWBuUbkqyG5LB06Ea9w7/ExPkcZcdbhcdXv7XSyf7ptO07IRHLmK7VQr6lPlgV9v5pIfE+mlGK5pSjU5qymqnyOG4hqlTmH7wxOzpfS/wBR+pJU7UCH+vDGIerID80pJ/AYL0AMpMXgscWodpFUUO3PAeNi+evJiB7CmESgLZS7dZP/2Q==', draw(g, w, h, img) {
      g.save(); g.beginPath(); g.arc(w / 2, h / 2, w / 2, 0, Math.PI * 2); g.clip();
      g.drawImage(img, 0, 0, w, h); g.restore();
    } },
  ];
  function sampleShape(sh, img) {
    const { box, n } = MORPH;
    const w = Math.round(sh.aspect >= 1 ? box : box * sh.aspect), h = Math.round(sh.aspect >= 1 ? box / sh.aspect : box);
    const off = document.createElement('canvas'); off.width = w; off.height = h;
    const g = off.getContext('2d');
    sh.draw(g, w, h, img);
    const px = g.getImageData(0, 0, w, h).data;
    let area = 0;
    for (let i = 3; i < px.length; i += 4) if (px[i] > 128) area++;
    const step = Math.sqrt(area / n); // grid spacing that gives ~n points over the shape
    const pts = [];
    for (let y = step / 2; y < h; y += step) for (let x = step / 2; x < w; x += step) {
      const i = (Math.floor(y) * w + Math.floor(x)) * 4;
      if (px[i + 3] <= 128) continue;
      const k = sh.contrast || 1, rgb = [px[i], px[i + 1], px[i + 2]].map((v) => Math.max(0, Math.min(255, Math.round((v - 128) * k + 128))));
      pts.push({ x: x - w / 2, y: y - h / 2, rgb });
    }
    // exactly n targets: drop or repeat random points (repeats just overlap)
    while (pts.length > n) pts.splice(Math.floor(Math.random() * pts.length), 1);
    while (pts.length < n) pts.push({ ...pts[Math.floor(Math.random() * pts.length)] });
    // top-to-bottom order so particles keep their relative place between shapes
    pts.sort((a, b) => (a.y - b.y) || (a.x - b.x));
    return { pts, r: step * 0.36 };
  }
  function initMorph(cv) {
    if (cv._inited) return;
    cv._inited = true;
    const { n, hold, fly } = MORPH, dpr = 2;
    // the canvas covers the whole card so scattered dots can fly anywhere on it;
    // the cloud itself is drawn at the centre of an empty slot that keeps its place in the layout
    const card = cv.closest('.uic-card') || cv.parentElement;
    const slot = card.querySelector('.ab-morph-slot');
    let W = 0, H = 0;
    cv.width = 0; cv.height = 0; // off-screen copies hold no pixels at all
    const ctx = cv.getContext('2d');
    // the backing store is only allocated while this copy is on screen (the canvas tile repeats 9 times)
    function alloc(on) {
      if (on) {
        W = card.offsetWidth; H = card.offsetHeight;
        if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      } else if (cv.width) { cv.width = 0; cv.height = 0; }
    }
    const centre = () => {
      if (!slot) return { x: W / 2, y: H / 2 };
      let x = slot.offsetWidth / 2, y = slot.offsetHeight / 2;
      for (let el = slot; el && el !== card; el = el.offsetParent) { x += el.offsetLeft; y += el.offsetTop; }
      return { x, y };
    };
    let shapes = null;
    const parts = Array.from({ length: n }, () => ({ ox: 0, oy: 0, vx: 0, vy: 0, seed: Math.random() }));
    const ease = (u) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);
    const cycle = hold + fly;
    let mouse = null; // in card px, with the cursor's own velocity so a fast swipe throws dots further
    card.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch' || !W) return;
      const r = cv.getBoundingClientRect();
      const x = (e.clientX - r.left) * (W / r.width), y = (e.clientY - r.top) * (H / r.height);
      mouse = mouse ? { x, y, vx: x - mouse.x, vy: y - mouse.y } : { x, y, vx: 0, vy: 0 };
    });
    card.addEventListener('pointerleave', () => { mouse = null; });
    let raf = 0, running = false, start = performance.now();
    function frame(now) {
      if (!shapes || !W || !cv.width) return;
      const t = (now - start) / 1000;
      const k = Math.floor(t / cycle), u = t - k * cycle;
      const A = shapes[k % shapes.length], B = shapes[(k + 1) % shapes.length];
      const { x: cx, y: cy } = centre();
      ctx.clearRect(0, 0, W, H);
      for (let i = 0; i < n; i++) {
        const p = parts[i], a = A.pts[i], b = B.pts[i];
        // a wave runs top to bottom: each particle starts flying a little later than the one above
        const delay = (i / n) * 0.45 + p.seed * 0.15;
        const m = u < hold ? 0 : ease(Math.min(1, Math.max(0, (u - hold - delay) / (fly - 0.6))));
        let x = a.x + (b.x - a.x) * m, y = a.y + (b.y - a.y) * m;
        // swirl while in flight
        const sw = Math.sin(m * Math.PI) * (14 + p.seed * 18);
        x += Math.cos(p.seed * 6.283 + t) * sw; y += Math.sin(p.seed * 6.283 + t) * sw;
        // cursor: scatter dots away (each at its own slightly skewed angle, plus the cursor's own motion),
        // then let them drift back slowly
        if (mouse) {
          const dx = cx + x + p.ox - mouse.x, dy = cy + y + p.oy - mouse.y, d2 = dx * dx + dy * dy, R = 90;
          if (d2 < R * R && d2 > 0.01) {
            const d = Math.sqrt(d2), fall = 1 - d / R, f = fall * fall * 9 * (0.6 + p.seed * 0.8);
            const ang = Math.atan2(dy, dx) + (p.seed - 0.5) * 1.2;
            p.vx += Math.cos(ang) * f + mouse.vx * fall * 0.35;
            p.vy += Math.sin(ang) * f + mouse.vy * fall * 0.35;
          }
        }
        p.vx = (p.vx - p.ox * 0.02) * 0.92; p.vy = (p.vy - p.oy * 0.02) * 0.92;
        p.ox += p.vx; p.oy += p.vy;
        const c0 = a.rgb, c1 = b.rgb;
        ctx.fillStyle = `rgb(${Math.round(c0[0] + (c1[0] - c0[0]) * m)},${Math.round(c0[1] + (c1[1] - c0[1]) * m)},${Math.round(c0[2] + (c1[2] - c0[2]) * m)})`;
        ctx.beginPath(); ctx.arc(cx + x + p.ox, cy + y + p.oy, A.r + (B.r - A.r) * m, 0, 6.283); ctx.fill();
      }
      if (mouse) { mouse.vx *= 0.7; mouse.vy *= 0.7; }
      if (running) raf = requestAnimationFrame(frame);
    }
    // logos are ready at once; the portrait joins the loop when its image has loaded and could be read
    shapes = SHAPES.filter((sh) => !sh.img).map((sh) => sampleShape(sh));
    const img = new Image();
    img.onload = () => {
      try { shapes = SHAPES.map((sh) => sampleShape(sh, img)); } catch (_) { /* unreadable image: keep the logos only */ }
      if (!running) frame(performance.now());
    };
    img.src = SHAPES.find((sh) => sh.img).img;
    watch(cv, (active) => {
      cancelAnimationFrame(raf);
      alloc(active);
      running = active && !reduceMotion;
      if (running) raf = requestAnimationFrame(frame);
      else if (active) frame(performance.now()); // reduced motion: one still frame
    });
  }

  // about card phrase: strike «макета», then reveal the handwritten correction, once per card
  function initLead(ab) {
    if (ab._inited || reduceMotion) return;
    ab._inited = true;
    ab.classList.add('is-pre');
    // the handwritten phrase is inline SVG (no font to wait for), so it can be written straight away
    watch(ab, (active) => {
      if (!active || !ab.classList.contains('is-pre')) return;
      ab.classList.add('is-in');
      requestAnimationFrame(() => ab.classList.remove('is-pre'));
    });
  }

  window.protoInit = function (root) {
    root.querySelectorAll('.uic-card--about .ab').forEach(initLead);
    root.querySelectorAll('canvas.ab-morph').forEach(initMorph);
    root.querySelectorAll('.ph[data-proto]').forEach((ph) => {
      if (ph._inited) return;
      ph._inited = true;
      INIT[ph.dataset.proto](ph);
    });
    root.querySelectorAll('video').forEach(initVideo);
    if (!reduceMotion) root.querySelectorAll('.ui-canvas .uic-card img').forEach(initImgFade);
    if (!reduceMotion && root.classList && root.classList.contains('ui-modal')) root.querySelectorAll('img').forEach(initImgFade);
    fitModal(root);
  };
  window.protoInit(document);

  // ---------- canvas filters ----------
  const nav = document.querySelector('nav.filters');
  const canvas = document.getElementById('ui-canvas');
  const mbar = document.getElementById('mbar');
  const allFilterLinks = () => document.querySelectorAll('nav.filters a[data-filter], .mbar-tab[data-filter]');

  function setFilter(f) {
    allFilterLinks().forEach((x) => x.classList.toggle('active', x.dataset.filter === f));
    canvas.dataset.filter = f;
    if (mbar) {
      const src = mbar.querySelector('.mbar-tab[data-filter="' + f + '"] svg');
      mbar.querySelector('.mbar-tab-current').innerHTML = src ? src.outerHTML : '';
    }
  }

  if (nav && canvas) {
    const base = canvas.querySelector('.ui-tile') || canvas;
    nav.querySelectorAll('a[data-filter]').forEach((a) => {
      const f = a.dataset.filter;
      const n = f === 'all'
        ? base.querySelectorAll('.uic-card:not([data-cat="about"])').length
        : base.querySelectorAll('.uic-card[data-cat="' + f + '"]').length;
      const b = a.querySelector('b');
      if (b) b.textContent = n;
    });
    allFilterLinks().forEach((a) => a.addEventListener('click', (e) => {
      if (mbar && mbar.classList.contains('is-compact') && a.classList.contains('mbar-tab')) return;
      setFilter(a.dataset.filter);
    }));
    setFilter('all');
  }

  // ---------- mobile bottom bar: collapse while panning ----------
  if (mbar && canvas) {
    const tabs = mbar.querySelector('.mbar-tabs');
    const mini = mbar.querySelector('.mbar-mini');
    const sheet = document.getElementById('msheet');
    const compact = (on) => mbar.classList.toggle('is-compact', on);

    // panning the canvas = "scrolling down" in the Apple pattern
    let down = null;
    canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY }; });
    canvas.addEventListener('pointermove', (e) => {
      if (!down) return;
      if (Math.hypot(e.clientX - down.x, e.clientY - down.y) > 12) compact(true);
    });
    window.addEventListener('pointerup', () => { down = null; });
    canvas.addEventListener('wheel', (e) => { if (Math.abs(e.deltaX) + Math.abs(e.deltaY) > 4) compact(true); }, { passive: true });

    // tap the collapsed tab circle → expand back
    tabs.addEventListener('click', (e) => {
      if (!mbar.classList.contains('is-compact')) return;
      e.stopPropagation();
      compact(false);
    });

    // theme circle
    mbar.querySelector('.mbar-theme').addEventListener('click', () => {
      setTheme(document.documentElement.classList.contains('light') ? 'dark' : 'light');
    });

    // mini card → about sheet ("full player")
    if (sheet) {
      const socials = sheet.querySelector('.msheet-socials');
      document.querySelectorAll('.chrome-pill.socials a').forEach((a) => socials.appendChild(a.cloneNode(true)));
      const open = () => { sheet.classList.add('open'); sheet.setAttribute('aria-hidden', 'false'); };
      const close = () => { sheet.classList.remove('open'); sheet.setAttribute('aria-hidden', 'true'); };
      mini.addEventListener('click', (e) => { if (!e.target.closest('.mbar-tg')) open(); });
      sheet.querySelector('.msheet-backdrop').addEventListener('click', close);
      window.addEventListener('keydown', (e) => { if (e.key === 'Escape') close(); });
      // drag the card down to dismiss
      const card = sheet.querySelector('.msheet-card');
      let sy = null;
      card.addEventListener('touchstart', (e) => { sy = e.touches[0].clientY; card.style.transition = 'none'; }, { passive: true });
      card.addEventListener('touchmove', (e) => {
        if (sy === null) return;
        const dy = Math.max(0, e.touches[0].clientY - sy);
        card.style.transform = 'translateY(' + dy + 'px)';
      }, { passive: true });
      card.addEventListener('touchend', (e) => {
        const dy = e.changedTouches[0].clientY - (sy ?? 0);
        sy = null; card.style.transition = ''; card.style.transform = '';
        if (dy > 90) close();
      });
    }
  }
})();

// Canvas: never start a text selection or a native image drag while panning
(function () {
  const canvas = document.getElementById('ui-canvas');
  if (!canvas) return;
  const inUi = (t) => t instanceof Element && !!t.closest('.ui-canvas, .ui-modal, .msheet');
  document.addEventListener('selectstart', (e) => { if (inUi(e.target.nodeType === 3 ? e.target.parentElement : e.target)) e.preventDefault(); });
  document.addEventListener('dragstart', (e) => { if (inUi(e.target)) e.preventDefault(); });
  canvas.addEventListener('pointerdown', () => {
    const sel = window.getSelection && window.getSelection();
    if (sel && sel.rangeCount) sel.removeAllRanges();
  });
})();

// Safari swaps the grab cursor for an arrow when a drag starts its own (selection) gesture:
// cancel the native mousedown action on the canvas; pointer events and taps still work.
(function () {
  const canvas = document.getElementById('ui-canvas');
  if (canvas) canvas.addEventListener('mousedown', (e) => { if (e.button === 0) e.preventDefault(); });
})();

// ---------- canvas zoom slider (bottom-right, Figma 12557:35) ----------
(function () {
  const ctl = document.querySelector('.zoom-ctl');
  const Z = window.uiCanvasZoom;
  if (!ctl || !Z) return;
  const track = ctl.querySelector('.zoom-track');
  const thumb = ctl.querySelector('.zoom-thumb');
  const fill = ctl.querySelector('.zoom-fill');
  const THUMB = 38;
  // log scale so each step feels the same near and far; t in [0, 1]
  const lo = Math.log(Z.min), hi = Math.log(Z.max);
  const toT = (s) => (Math.log(s) - lo) / (hi - lo);
  const toScale = (t) => Math.exp(lo + Math.max(0, Math.min(1, t)) * (hi - lo));
  function paint(t) {
    const x = t * (track.clientWidth - THUMB);
    thumb.style.transform = 'translateX(' + x + 'px)';
    fill.style.width = (x + THUMB - 10) + 'px';
    track.setAttribute('aria-valuenow', Math.round(t * 100));
  }
  window.__zoomSync = (s) => paint(toT(s));
  window.__zoomSync(Z.get());
  // drag anywhere on the track: the thumb's centre follows the pointer
  function setFromX(clientX) {
    const r = track.getBoundingClientRect();
    const t = (clientX - r.left - THUMB / 2) / (r.width - THUMB);
    Z.set(toScale(t));
  }
  let dragging = false;
  track.addEventListener('pointerdown', (e) => {
    e.stopPropagation(); e.preventDefault();
    dragging = true; ctl.classList.add('dragging');
    try { track.setPointerCapture(e.pointerId); } catch (_) {}
    setFromX(e.clientX);
  });
  track.addEventListener('pointermove', (e) => { if (dragging) setFromX(e.clientX); });
  const end = () => { dragging = false; ctl.classList.remove('dragging'); };
  track.addEventListener('pointerup', end);
  track.addEventListener('pointercancel', end);
  track.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowRight' || e.key === 'ArrowUp') { e.preventDefault(); e.stopPropagation(); Z.set(Z.get() * 1.15); }
    if (e.key === 'ArrowLeft' || e.key === 'ArrowDown') { e.preventDefault(); e.stopPropagation(); Z.set(Z.get() / 1.15); }
  });
  ctl.addEventListener('wheel', (e) => e.stopPropagation());
})();

// ---------- first-visit hint: fades out after the first pan, zoom or open ----------
(function () {
  const hint = document.getElementById('canvas-hint');
  const canvas = document.getElementById('ui-canvas');
  if (!hint || !canvas) return;
  setTimeout(() => hint.classList.add('shown'), 700);
  const hide = () => { hint.classList.remove('shown'); hint.classList.add('gone'); };
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = [e.clientX, e.clientY]; });
  canvas.addEventListener('pointermove', (e) => { if (down && Math.hypot(e.clientX - down[0], e.clientY - down[1]) > 20) hide(); });
  canvas.addEventListener('wheel', hide, { passive: true, once: true });
  new MutationObserver(() => { if (document.body.classList.contains('ui-modal-open')) hide(); })
    .observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();

// ---------- desktop: a small label rides next to the cursor over the canvas ----------
// until the first drag it teaches both moves («тащи или кликни» over a card, «тащи» in the gaps);
// after that it only says «открыть» over a card. «нажми» over a live prototype key; hidden while dragging
(function () {
  const canvas = document.getElementById('ui-canvas');
  if (!canvas || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
  const tip = document.createElement('div');
  tip.className = 'cursor-tip';
  tip.setAttribute('aria-hidden', 'true');
  document.body.appendChild(tip);
  let x = 0, y = 0, label = '', dragged = false, down = null;
  const set = (t) => {
    if (t === label) return;
    label = t;
    if (t) tip.textContent = t;
    tip.classList.toggle('on', !!t);
  };
  const labelFor = (el) => {
    if (!el || !el.closest) return '';
    if (el.closest('.ph [data-k]')) return 'нажми';
    if (el.closest('.uic-card a[href]')) return '';
    const card = el.closest('.uic-card');
    if (dragged) return card && !card.dataset.nomodal ? 'открыть' : '';
    return card && !card.dataset.nomodal ? 'тащи или кликни' : 'тащи';
  };
  // pinned to the cursor (no easing), it only fades in and out
  const place = () => { tip.style.transform = 'translate(' + (x + 18) + 'px,' + (y + 20) + 'px)'; };
  const update = (target) => {
    if (document.body.classList.contains('ui-modal-open') || canvas.classList.contains('dragging')) set('');
    else set(labelFor(target || document.elementFromPoint(x, y)));
  };
  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse') return;
    x = e.clientX; y = e.clientY;
    if (e.buttons && down && Math.hypot(x - down[0], y - down[1]) > 20) dragged = true;
    place();
    update(e.buttons ? null : e.target);
  });
  // press = the label vanishes at once (no fade trailing behind the drag); release = it comes back right at the cursor
  canvas.addEventListener('pointerdown', (e) => {
    down = [e.clientX, e.clientY];
    if (e.pointerType === 'mouse') tip.classList.add('hold');
  });
  window.addEventListener('pointerup', (e) => {
    if (e.pointerType !== 'mouse' || !tip.classList.contains('hold')) return;
    x = e.clientX; y = e.clientY; place();
    tip.classList.remove('hold');
    update();
  });
  canvas.addEventListener('pointerleave', () => set(''));
  // content slides under a still cursor on wheel pan / zoom
  canvas.addEventListener('wheel', (e) => { if (!e.ctrlKey && !e.metaKey) dragged = true; requestAnimationFrame(() => update()); }, { passive: true });
  new MutationObserver(() => update()).observe(document.body, { attributes: true, attributeFilter: ['class'] });
})();
