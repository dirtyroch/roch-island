'use strict';
// Chat | Tips box. On a wide screen it sits in the right sidebar under "Costs" (bottom right).
// On a phone a 💬 button in the top bar opens it as a sheet that leaves the board in view.
(function () {
  const $ = (id) => document.getElementById(id);
  const esc = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function create(ctx) {
    const { socket, store } = ctx;
    const S = { lines: [], reactions: ['👍', '😂', '😮', '🎉', '👏', '😢', '🤝', '🔥'], max: 120, tab: store.get('sidetab') === 'tips' ? 'tips' : 'chat', unread: 0, open: false, idx: 0, turnKey: null, lastTurnTip: null, room: null, game: null, seen: 0 };
    const wideMQ = window.matchMedia ? window.matchMedia('(min-width: 900px) and (min-height: 540px)') : { matches: false };
    const tipsOn = () => store.get('tipbox') !== '0';
    const isWide = () => wideMQ.matches;

    // ---- DOM ----
    let box, topBtn;
    const $ = (id) => (box && box.querySelector('#' + id)) || (topBtn && topBtn.querySelector('#' + id)) || document.getElementById(id);
    box = document.createElement('section');
    box.id = 'sidebox'; box.className = 'sidebox hidden'; box.setAttribute('aria-label', 'Game chat and tips');
    box.innerHTML = `
      <div class="sb-tabs" role="tablist">
        <button type="button" id="sb-tab-chat" class="sb-tab" role="tab">💬 Chat<span id="sb-unread" class="sb-badge hidden">0</span></button>
        <button type="button" id="sb-tab-tips" class="sb-tab" role="tab">💡 Tips</button>
        <button type="button" id="sb-close" class="sb-x" aria-label="Close chat and tips">✕</button>
      </div>
      <div id="sb-chat" class="sb-pane" role="tabpanel">
        <ul id="sb-lines" class="sb-lines" aria-live="polite"></ul>
        <div id="sb-reacts" class="sb-reacts" aria-label="Quick reactions"></div>
        <form id="sb-form" class="sb-form" autocomplete="off">
          <input id="sb-input" type="text" maxlength="120" placeholder="Say something nice…" aria-label="Chat message" enterkeyhint="send">
          <button type="submit" id="sb-send" aria-label="Send">➤</button>
        </form>
        <small id="sb-note" class="sb-note"></small>
      </div>
      <div id="sb-tips" class="sb-pane hidden" role="tabpanel">
        <div class="sb-tip"><span id="sb-tip-ic" class="sb-tip-ic">💡</span><p id="sb-tip-text"></p></div>
        <div class="sb-nav">
          <button type="button" id="sb-prev" aria-label="Previous tip">‹</button>
          <span id="sb-count" class="sb-count">1/1</span>
          <button type="button" id="sb-next" aria-label="Next tip">›</button>
        </div>
      </div>`;
    topBtn = document.createElement('button');
    topBtn.type = 'button'; topBtn.id = 'btn-side'; topBtn.className = 'icon-btn side-ui'; topBtn.setAttribute('aria-label', 'Chat and tips');
    topBtn.innerHTML = '💬<span id="sb-top-badge" class="sb-badge hidden">0</span>';

    function mount() {
      const right = document.querySelector('.col-right');
      const row = document.querySelector('.status-row');
      if (row && !topBtn.parentNode) { const snd = $('btn-snd'); row.insertBefore(topBtn, snd || null); }
      if (isWide()) { if (right && box.parentNode !== right) right.appendChild(box); }
      else if (box.parentNode !== document.body) document.body.appendChild(box);
      layout();
    }
    function layout() {
      const wide = isWide();
      box.classList.toggle('wide', wide);
      box.classList.toggle('sheet-mode', !wide);
      const inGame = !!S.game;
      box.classList.toggle('hidden', !inGame || (!wide && !S.open));
      topBtn.classList.toggle('hidden', !inGame || wide);
      topBtn.classList.toggle('on', S.open);
      $('sb-close').classList.toggle('hidden', wide);
      const showTips = tipsOn();
      $('sb-tab-tips').classList.toggle('hidden', !showTips);
      if (!showTips && S.tab === 'tips') S.tab = 'chat';
      box.classList.toggle('one-tab', !showTips);
      for (const t of ['chat', 'tips']) {
        $('sb-tab-' + t).classList.toggle('on', S.tab === t);
        $('sb-tab-' + t).setAttribute('aria-selected', String(S.tab === t));
        $('sb-' + t).classList.toggle('hidden', S.tab !== t);
      }
      const showing = inGame && (wide || S.open) && S.tab === 'chat';
      if (showing && S.unread) { S.unread = 0; }
      badge();
    }
    function badge() {
      const b = $('sb-unread'), t = $('sb-top-badge');
      const n = S.unread > 9 ? '9+' : String(S.unread);
      for (const e of [b, t]) { e.textContent = n; e.classList.toggle('hidden', !S.unread); }
    }

    // ---- chat ----
    const me = () => (S.game && S.game.me) || null;
    function lineHTML(l) {
      const mine = me() && l.seat === me().seat;
      const col = esc(l.color || '#9aa7b0');
      if (l.kind === 'react') return `<li class="sb-line react${mine ? ' mine' : ''}" style="--pc:${col}"><b>${esc(l.name)}</b><span class="sb-emoji">${esc(l.emoji)}</span></li>`;
      return `<li class="sb-line${mine ? ' mine' : ''}" style="--pc:${col}"><b>${esc(l.name)}</b><span>${esc(l.text)}</span></li>`;
    }
    function renderLines() {
      const ul = $('sb-lines');
      const atEnd = ul.scrollTop + ul.clientHeight >= ul.scrollHeight - 30;
      ul.innerHTML = S.lines.length ? S.lines.map(lineHTML).join('') : '<li class="sb-empty">No messages yet. Say hi or tap a reaction!</li>';
      if (atEnd || !S.seen) ul.scrollTop = ul.scrollHeight;
      S.seen = S.lines.length;
    }
    function renderReacts() {
      $('sb-reacts').innerHTML = S.reactions.map(e => `<button type="button" class="sb-react" data-e="${esc(e)}" aria-label="React ${esc(e)}">${esc(e)}</button>`).join('');
      $('sb-reacts').querySelectorAll('.sb-react').forEach(b => { b.onclick = () => socket.emit('chat', { react: b.dataset.e }); });
    }
    $('sb-form').addEventListener('submit', (ev) => {
      ev.preventDefault();
      const inp = $('sb-input'); const text = inp.value.trim();
      if (!text) return;
      socket.emit('chat', { text: text.slice(0, S.max) });
      inp.value = '';
      if (!isWide()) inp.focus();
    });
    // keep game hot-keys and the page's key handlers out of the way while typing
    $('sb-input').addEventListener('keydown', (e) => { e.stopPropagation(); });
    socket.on('chatHistory', (h) => {
      if (!h) return;
      if (h.reactions) S.reactions = h.reactions; if (h.max) S.max = h.max;
      S.lines = (h.lines || []).slice(-60); S.seen = 0; S.unread = 0;
      renderReacts(); renderLines(); layout();
    });
    socket.on('chat', (l) => {
      S.lines.push(l); if (S.lines.length > 60) S.lines.shift();
      const showing = (isWide() || S.open) && S.tab === 'chat';
      if (!showing && !(me() && l.seat === me().seat)) { S.unread++; if (ctx.chime) ctx.chime(); }
      renderLines(); layout();
    });
    let slowTimer = null;
    socket.on('chatSlow', () => {
      const n = $('sb-note'); n.textContent = 'Slow down a little!';
      clearTimeout(slowTimer); slowTimer = setTimeout(() => { n.textContent = ''; }, 2500);
    });

    // ---- tips ----
    const KIND_IC = { spot: '📍', build: '🔨', trade: '🤝', port: '⚓', city: '🏙️', knight: '🤠', army: '🛡️', leader: '👑', road: '🛣️', risk: '⚠️', wait: '⏳', dev: '🃏', gen: '💡' };
    function tipList() { return (S.game && S.game.tips) || []; }
    function renderTips() {
      const t = tipList();
      if (!t.length) { $('sb-tip-text').textContent = 'Tips show up once the game starts.'; $('sb-count').textContent = '0/0'; return; }
      S.idx = ((S.idx % t.length) + t.length) % t.length;
      const cur = t[S.idx];
      $('sb-tip-text').textContent = cur.t; $('sb-tip-ic').textContent = KIND_IC[cur.k] || '💡';
      $('sb-count').textContent = `${S.idx + 1}/${t.length}`;
    }
    $('sb-prev').onclick = () => { S.idx--; renderTips(); };
    $('sb-next').onclick = () => { S.idx++; renderTips(); };

    // ---- tabs + phone sheet ----
    function setTab(t) { S.tab = t; store.set('sidetab', t); if (t === 'chat') S.unread = 0; layout(); if (t === 'tips') renderTips(); if (t === 'chat') { renderLines(); } }
    $('sb-tab-chat').onclick = () => setTab('chat');
    $('sb-tab-tips').onclick = () => setTab('tips');
    function setOpen(v) { S.open = v; if (v && S.tab === 'chat') S.unread = 0; layout(); if (v) { renderTips(); renderLines(); } }
    topBtn.onclick = () => setOpen(!S.open);
    $('sb-close').onclick = () => setOpen(false);
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.open && !isWide()) setOpen(false); });
    if (wideMQ.addEventListener) wideMQ.addEventListener('change', () => { mount(); });

    return {
      // called with every server state
      onState(d, prev) {
        const was = S.game; S.game = d.game; S.room = d.room;
        if (!d.game) { S.open = false; S.lines = []; S.unread = 0; layout(); return; }
        if (!was) { mount(); renderReacts(); }
        const key = d.game.turnNo + ':' + d.game.phase;
        if (S.turnKey !== key) {
          // a new tip at every turn change: start at the most useful one, but never the same line as last time
          S.turnKey = key; S.idx = 0;
          const t = tipList();
          if (t.length > 1 && t[0].t === S.lastTurnTip) S.idx = 1;
          S.lastTurnTip = t[S.idx] ? t[S.idx].t : null;
        }
        layout(); renderTips();
      },
      refresh() { layout(); renderTips(); },
      open(tab) { if (tab) S.tab = tab; if (isWide()) setTab(S.tab); else setOpen(true); },
      state: S,
    };
  }
  window.RochSide = { create };
})();
