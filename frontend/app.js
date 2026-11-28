// =====================================================================
// KirkBook frontend, running inside Streamlit (see app.py).
// Python owns the game: killer, case, prompts, hints, score, and API key.
// This script renders the public state and queues player actions back.
// =====================================================================

// ---------- Streamlit custom-component protocol ----------
const ST = {
  send(type, data) { window.parent.postMessage(Object.assign({ isStreamlitMessage: true, type }, data), '*'); },
  ready() { ST.send('streamlit:componentReady', { apiVersion: 1 }); },
  setValue(value) { ST.send('streamlit:setComponentValue', { value, dataType: 'json' }); },
  setHeight(height) { ST.send('streamlit:setFrameHeight', { height }); },
};

function fitFrame() {
  let h = 900;
  try { h = window.parent.innerHeight || h; } catch (e) {}
  ST.setHeight(h);
}

// ---------- ordered action queue to Python ----------
const queue = [];
let inflight = null;
let inflightSince = 0;
const sentAt = {};

function emit(type, data) {
  if (data && data.chat) sentAt[data.chat] = Date.now();
  queue.push(Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), type }, data));
  pump();
  refreshChats();
}

function pump() {
  if (inflight || !queue.length) return;
  inflight = queue.shift();
  inflightSince = Date.now();
  ST.setValue(inflight);
}

function waiting(key) {
  return [inflight, ...queue].filter(ev => ev && ev.chat === key);
}

setInterval(() => {
  if (inflight && Date.now() - inflightSince > 90000) {
    inflight = null;
    showToast('That took too long. Try again.');
    if (!document.getElementById('start-menu').hidden) setStartBusy(false);
    setReplayBusy(false);
    renderHints();
    refreshChats();
    pump();
  }
}, 5000);

// ---------- state sync from Python ----------
let S = null;
let gameId = null;
let lastDiff = 'chismosa';
let wantPicker = false;

window.addEventListener('message', e => {
  const d = e.data;
  if (!d || d.type !== 'streamlit:render' || !d.args || !d.args.state) return;
  const state = d.args.state;
  if (inflight && state.handled === inflight.id) inflight = null;
  apply(state);
  pump();
});

function apply(state) {
  const fresh = state.game_id !== gameId;
  S = state;
  document.getElementById('start-menu').hidden = state.started !== false;
  const high = document.getElementById('menu-high');
  high.hidden = state.high_score == null;
  high.textContent = 'HIGH SCORE: ' + state.high_score;
  if (state.difficulty) lastDiff = state.difficulty;
  if (state.started === false) {
    gameId = null;
    [...openChats.keys()].forEach(closeChat);
    document.getElementById('overlay').hidden = true;
    setReplayBusy(false);
    if (!document.getElementById('start-btn').disabled) {
      showPicker(wantPicker);
      wantPicker = false;
    }
    stopFadeBgm();
    playBgm();
    return;
  }
  fadeBgm();
  if (fresh) {
    gameId = state.game_id;
    queue.length = 0;
    victimSent.length = 0;
    [...openChats.keys()].forEach(closeChat);
    document.getElementById('report-status').textContent = '';
    document.getElementById('clue-search').value = '';
    const nb = document.querySelector('#notif-btn .badge');
    if (nb) nb.hidden = false;
    setStartBusy(false);
    setReplayBusy(false);
    renderFeed();
    renderReport();
    initNotes();
    fitFrame();
  }
  renderContacts();
  renderHints();
  refreshChats();
  renderOutcome();
}

// ---------- helpers ----------
const POLICE = '__police__';
const esc = s => { const d = document.createElement('div'); d.textContent = s == null ? '' : String(s); return d.innerHTML; };
const student = name => S.cast.find(c => c.name === name);
const label = key => (key === POLICE ? S.police.name : key);
const count = n => (n >= 1000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') + 'K' : String(n));

function pic(name) {
  const s = student(name);
  if (s) return 'url(avatars/avatar-' + String(s.avatar).padStart(2, '0') + '.svg) center/cover';
  if (name === S.victim) return '#000';
  return '#8f1d1d';
}

function initial(name) {
  if (student(name)) return '';
  if (name === S.victim) return '\u{1F56F}\u{FE0F}';
  return esc(String(name)[0]);
}

function avatarHtml(key, size) {
  if (key === POLICE) return `<div class="avatar ${size} police">&#128659;</div>`;
  return `<div class="avatar ${size}" style="background:${pic(key)}">${initial(key)}</div>`;
}

// ---------- feed & comment threads ----------
const LIKE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M7 22H4V10h3M7 10l4-8a2.5 2.5 0 012.5 3L13 9h6.5a2 2 0 012 2.4l-1.5 7A2 2 0 0118 20H7"/></svg>';
const COMMENT_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 12a8 8 0 01-11.6 7.1L4 20.5l1.4-4.9A8 8 0 1121 12z"/></svg>';
const SHARE_SVG = '<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M4 12v8h16v-8M12 3v13M7 8l5-5 5 5"/></svg>';

function renderFeed() {
  const feed = document.getElementById('feed');
  feed.querySelectorAll('article.post').forEach(el => el.remove());
  S.posts.forEach(p => {
    const el = document.createElement('article');
    el.className = 'card post';
    const canChatAuthor = !!(student(p.author) || p.author === S.victim);
    const commentItems = (p.post_comments || []).map(cm => {
      const canChatCm = !!student(cm.author);
      return `
        <div class="comment">
          <div class="avatar xs${canChatCm ? ' clickable-person' : ''}" ${canChatCm ? `data-chat="${esc(cm.author)}" title="Message ${esc(cm.author)}"` : ''} style="background:${pic(cm.author)}">${initial(cm.author)}</div>
          <div style="flex:1;min-width:0">
            <div class="bubble"><b class="${canChatCm ? 'clickable-person' : ''}" ${canChatCm ? `data-chat="${esc(cm.author)}"` : ''}>${esc(cm.author)}</b>${esc(cm.text)}</div>
            <div class="meta">${esc(cm.time)}</div>
          </div>
        </div>`;
    }).join('');

    el.innerHTML = `
      <div class="post-head">
        <div class="avatar sm${canChatAuthor ? ' clickable-person' : ''}" ${canChatAuthor ? `data-chat="${esc(p.author)}" title="Message ${esc(p.author)}"` : ''} style="background:${pic(p.author)}">${initial(p.author)}</div>
        <div class="post-meta">
          <div class="post-name"><span class="${canChatAuthor ? 'clickable-person' : ''}" ${canChatAuthor ? `data-chat="${esc(p.author)}"` : ''}>${esc(p.author)}</span>${p.verified ? ' <span class="verified">&#10003;</span>' : ''}</div>
          <div class="post-sub">${esc(p.time)} &middot; Public</div>
        </div>
        <button class="post-close" aria-label="Hide post">&#10005;</button>
      </div>
      <p class="post-text">${esc(p.text)}</p>
      ${p.img ? `<img class="post-photo${p.tall ? ' tall' : ''}" src="${esc(p.img)}" alt="${esc(p.alt)}" width="640" height="400" loading="lazy">` : ''}
      <div class="post-stats">
        <div class="reactions"><span class="react-dots"></span><span class="n">${count(p.likes)}</span></div>
        <div class="right"><span>${count(p.comments)} comments</span>${p.shares ? `<span>${count(p.shares)} shares</span>` : ''}</div>
      </div>
      <div class="post-actions">
        <button class="act like">${LIKE_SVG} Like</button>
        <button class="act comment-toggle">${COMMENT_SVG} Comment</button>
        <button class="act share">${SHARE_SVG} Share</button>
      </div>
      ${commentItems ? `<div class="comment-list">${commentItems}</div>` : ''}`;

    el.querySelector('.like').onclick = e => {
      const on = e.currentTarget.classList.toggle('liked');
      el.querySelector('.n').textContent = count(p.likes + (on ? 1 : 0));
    };
    const cmList = el.querySelector('.comment-list');
    el.querySelector('.comment-toggle').onclick = () => {
      if (cmList) cmList.classList.toggle('collapsed');
      else showToast('Comments are closed on this post');
    };
    el.querySelector('.share').onclick = () => showToast('Post shared!');
    el.querySelector('.post-close').onclick = () => { el.remove(); showToast('Post hidden from your feed'); };
    el.querySelectorAll('[data-chat]').forEach(node => {
      node.onclick = () => openChat(node.dataset.chat);
    });
    feed.appendChild(el);
  });
}

// ---------- contacts sidebar ----------
function contactLink(key, extraClass, online) {
  const a = document.createElement('a');
  a.href = '#';
  a.className = 'contact' + extraClass;
  a.innerHTML = `${avatarHtml(key, 'xs')}${esc(label(key))}<span class="dot${online ? '' : ' off'}"></span>`;
  a.addEventListener('click', e => { e.preventDefault(); openChat(key); });
  return a;
}

function renderContacts() {
  const list = document.getElementById('contacts');
  list.innerHTML = '';
  list.appendChild(contactLink(S.victim, ' victim', false));
  S.cast.forEach(c => list.appendChild(contactLink(c.name, '', true)));
  if (S.police.accused) {
    const title = document.createElement('div');
    title.className = 'contacts-title emergency';
    title.innerHTML = '<span>Emergency</span>';
    list.appendChild(title);
    list.appendChild(contactLink(POLICE, '', true));
  }
}

// ---------- 911 report ----------
function renderReport() {
  const who = document.getElementById('report-who');
  who.innerHTML = '<option value="">Select a person...</option>' +
    S.cast.map(c => `<option value="${esc(c.name)}">${esc(c.name)}</option>`).join('');
}

document.getElementById('report-form').addEventListener('submit', e => {
  e.preventDefault();
  const who = document.getElementById('report-who');
  if (!S || S.outcome || !who.value) return;
  emit('report', { accused: who.value, chat: POLICE });
  document.getElementById('report-status').textContent =
    '911: Report filed on ' + who.value + '. Officer Santos will message you.';
  showToast('Report sent to 911');
  who.value = '';
  openChat(POLICE);
});

// ---------- progressive hints ----------
function renderHints() {
  if (!S || S.started === false) return;
  const unlocked = S.hints || [];
  const total = S.hints_total || 0;
  const over = !!S.outcome;
  const done = unlocked.length >= total;
  document.getElementById('hints-count').textContent = unlocked.length + '/' + total;
  const btn = document.getElementById('hint-btn');
  btn.disabled = over || done;
  btn.textContent = done ? 'All hints shown' : (unlocked.length ? '\u{1F4A1} Next hint' : '\u{1F4A1} Get hint');
  document.getElementById('hint-list').innerHTML = unlocked
    .map((h, i) => `<li class="hint-item"><b>Hint ${i + 1}</b>${esc(h)}</li>`)
    .join('');
}

document.getElementById('hint-btn').onclick = e => {
  if (!S || S.outcome) return;
  if ((S.hints || []).length >= (S.hints_total || 0)) return;
  e.currentTarget.disabled = true;
  emit('hint', {});
};

// ---------- chat windows (up to 5 open at once) ----------
const MAX_CHATS = 5;
const dock = document.getElementById('chat-dock');
const openChats = new Map();
const victimSent = [];

function historyOf(key) {
  if (key === POLICE) return S.police.messages;
  if (key === S.victim) return S.victim_chat.concat(victimSent);
  return S.chats[key] || [];
}

function openChat(key) {
  if (!S || S.started === false) return;
  const isPolice = key === POLICE;
  if (!isPolice && key !== S.victim && !S.chats[key]) return;
  const isSuspect = !isPolice && key !== S.victim;
  const limit = S.chat_limit || 100;
  if (!isPolice) selectNote(key);
  if (openChats.has(key)) {
    const c = openChats.get(key);
    c.win.classList.remove('min');
    c.input.focus();
    return;
  }
  if (openChats.size >= MAX_CHATS) closeChat(openChats.keys().next().value);

  const win = document.createElement('section');
  win.className = 'chat-win' + (isPolice ? ' police-win' : '');
  win.innerHTML = `
    <div class="chat-head">
      ${avatarHtml(key, 'sm')}
      <div class="who"><b>${esc(label(key))}</b><small></small></div>
      <button class="min-btn" aria-label="Minimize chat" title="Minimize">&#8211;</button>
      <button class="close-btn" aria-label="Close chat" title="Close">&#10005;</button>
    </div>
    <div class="chat-body"></div>
    ${isPolice ? '<div class="arrest-bar"><button type="button" class="arrest-btn">&#128680; Request arrest</button></div>' : ''}
    <form class="chat-form">
      <input type="text" placeholder="Aa" aria-label="Message ${esc(label(key))}" autocomplete="off" maxlength="${isSuspect ? limit : 1000}">
      <button type="submit" aria-label="Send" title="Send">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20l19-8L3 4v6l12 2-12 2z"/></svg>
      </button>
      ${isSuspect ? `<div class="char-count" aria-hidden="true">0 / ${limit}</div>` : ''}
    </form>`;

  const c = {
    win,
    body: win.querySelector('.chat-body'),
    input: win.querySelector('input'),
    status: win.querySelector('.who small'),
    count: win.querySelector('.char-count'),
    sig: '',
  };
  c.updateCount = () => {
    if (!c.count) return;
    const n = c.input.value.length;
    c.count.textContent = n + ' / ' + limit;
    c.count.classList.toggle('warn', n >= limit * 0.8 && n < limit);
    c.count.classList.toggle('max', n >= limit);
  };
  c.input.addEventListener('input', c.updateCount);
  win.querySelector('.chat-head').onclick = () => win.classList.toggle('min');
  win.querySelector('.close-btn').onclick = e => { e.stopPropagation(); closeChat(key); };
  win.querySelector('.chat-form').onsubmit = e => {
    e.preventDefault();
    const text = c.input.value.trim();
    if (!text || !S || S.outcome) return;
    if ((isSuspect || isPolice) && c.busy) return;
    c.input.value = '';
    c.updateCount();
    if (key === S.victim) {
      victimSent.push(['jake', text], ['system', 'Not delivered']);
      refreshChat(key);
    } else if (isPolice) {
      emit('police', { chat: POLICE, text });
    } else {
      emit('chat', { chat: key, to: key, text });
    }
  };
  if (isPolice) {
    win.querySelector('.arrest-btn').onclick = e => {
      e.stopPropagation();
      if (!S.police.accused || S.outcome) return;
      if (!confirm('Request the arrest of ' + S.police.accused + '?\n\nIf it is the wrong person, the real killer walks free and the game is over.')) return;
      emit('arrest', { chat: POLICE });
    };
  }
  dock.appendChild(win);
  openChats.set(key, c);
  refreshChat(key);
  c.input.focus();
}

function closeChat(key) {
  const c = openChats.get(key);
  if (c) { clearTimeout(c.holdTimer); c.win.remove(); openChats.delete(key); }
}

function replyDelay(text) {
  return Math.min(3000, 800 + String(text).length * 25 + Math.random() * 500);
}

function refreshChats() {
  for (const key of openChats.keys()) refreshChat(key);
}

function refreshChat(key) {
  const c = openChats.get(key);
  if (!c || !S) return;
  const isPolice = key === POLICE;
  const pending = waiting(key);
  let hist = historyOf(key);
  let held = false;
  if (key !== S.victim) {
    if (c.revealed === undefined || c.revealed > hist.length) c.revealed = hist.length;
    const i = hist.findIndex((m, n) => n >= c.revealed && m[0] !== 'jake');
    if (i >= 0 && hist[i][0] === 'them') {
      if (!c.hold || c.hold.at !== i) c.hold = { at: i, readyAt: (sentAt[key] || Date.now()) + replyDelay(hist[i][1]) };
      const wait = c.hold.readyAt - Date.now();
      if (wait > 0) {
        hist = hist.slice(0, i);
        held = true;
        clearTimeout(c.holdTimer);
        c.holdTimer = setTimeout(() => refreshChat(key), wait + 20);
      } else {
        c.revealed = hist.length;
        c.hold = null;
      }
    } else if (i >= 0) {
      c.revealed = hist.length;
      c.hold = null;
    }
  }

  const msgs = hist.concat(pending.filter(ev => ev.text).map(ev => ['jake', ev.text]));
  const typing = pending.length > 0 || held;
  c.busy = typing;
  const over = !!S.outcome;

  c.status.textContent = isPolice
    ? (S.police.accused ? 'Reporting ' + S.police.accused : 'Connecting...')
    : (key === S.victim ? 'Offline' : 'Active now');
  c.status.className = key === S.victim ? '' : 'on';
  c.input.disabled = over;
  c.input.placeholder = over ? 'Case closed' : 'Aa';
  const arrest = c.win.querySelector('.arrest-btn');
  if (arrest) arrest.disabled = over || typing || !S.police.accused;

  const sig = JSON.stringify([gameId, msgs.length, msgs[msgs.length - 1], typing]);
  if (sig === c.sig) return;
  c.sig = sig;
  c.body.innerHTML = `<div class="chat-intro">${avatarHtml(key, '')}<b>${esc(label(key))}</b>${isPolice ? 'Emergency line' : "You're friends on KirkBook"}</div>`;
  msgs.forEach(([who, text]) => addMsg(c.body, who, text));
  if (typing) addMsg(c.body, 'typing', '');
  c.body.scrollTop = c.body.scrollHeight;
}

function addMsg(body, who, text) {
  const m = document.createElement('div');
  m.className = 'msg ' + ({ jake: 'me', system: 'note', typing: 'them typing' }[who] || 'them');
  if (who === 'typing') {
    m.setAttribute('role', 'img');
    m.setAttribute('aria-label', 'typing');
    m.innerHTML = '<i></i><i></i><i></i>';
  } else {
    m.textContent = text;
  }
  body.appendChild(m);
}

// ---------- notepad ----------
const NOTES_PREFIX = 'kirkbook-notes-';
let notes = {};
let noteWho = null;
const noteTabs = {};

function storage(fn) {
  try { return fn(window.localStorage); } catch (e) { return undefined; }
}

function initNotes() {
  notes = storage(ls => JSON.parse(ls.getItem(NOTES_PREFIX + gameId))) || {};
  storage(ls => Object.keys(ls)
    .filter(k => k.startsWith(NOTES_PREFIX) && k !== NOTES_PREFIX + gameId)
    .forEach(k => ls.removeItem(k)));
  const tabs = document.getElementById('note-tabs');
  tabs.innerHTML = '';
  Object.keys(noteTabs).forEach(k => delete noteTabs[k]);
  [S.victim, ...S.cast.map(c => c.name)].forEach(name => {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'note-tab';
    b.title = name;
    b.setAttribute('aria-label', 'Notes on ' + name);
    b.style.background = pic(name);
    b.innerHTML = initial(name);
    b.classList.toggle('has', !!(notes[name] || '').trim());
    b.onclick = () => { selectNote(name); document.getElementById('note-text').focus(); };
    tabs.appendChild(b);
    noteTabs[name] = b;
  });
  selectNote(S.victim);
}

function selectNote(name) {
  if (!noteTabs[name]) return;
  noteWho = name;
  Object.entries(noteTabs).forEach(([n, tab]) => {
    tab.classList.toggle('active', n === name);
    tab.setAttribute('aria-pressed', n === name);
  });
  document.getElementById('note-name').textContent = 'Notes on ' + name;
  document.getElementById('note-text').value = notes[name] || '';
  document.getElementById('note-saved').textContent = '';
}

document.getElementById('note-text').addEventListener('input', e => {
  if (!noteWho) return;
  notes[noteWho] = e.target.value;
  noteTabs[noteWho].classList.toggle('has', !!e.target.value.trim());
  const ok = storage(ls => { ls.setItem(NOTES_PREFIX + gameId, JSON.stringify(notes)); return true; });
  document.getElementById('note-saved').textContent = ok ? 'Saved' : 'Could not save (notes will be lost on refresh)';
});

// ---------- end of game & score card ----------
function renderOutcome() {
  const o = S.outcome;
  const overlay = document.getElementById('overlay');
  if (!o) { overlay.hidden = true; return; }
  const won = o.result === 'solved';
  const title = document.getElementById('overlay-title');
  title.textContent = won ? 'CASE CLOSED' : 'WRONG ARREST';
  title.classList.toggle('lost', !won);
  document.getElementById('overlay-text').textContent = won
    ? o.accused + ' has been arrested for the murder of ' + S.victim + '.'
    : o.accused + " didn't do it. The killer was " + o.culprit + ', and they walk free.';
  document.getElementById('overlay-reveal').innerHTML = o.reveal.map(p => `<p>${esc(p)}</p>`).join('');

  const card = document.getElementById('overlay-score');
  card.hidden = !(won && o.score);
  if (!card.hidden) {
    document.getElementById('score-total').textContent = o.score.total;
    document.getElementById('score-lines').innerHTML = o.score.lines.map(([lbl, pts]) =>
      `<li class="${pts > 0 ? 'gain' : ''}"><span>${esc(lbl)}</span><b>${pts > 0 ? '+' : '\u2212'}${Math.abs(pts)}</b></li>`
    ).join('');
    const best = document.getElementById('score-best');
    best.className = 'score-best' + (o.new_record ? ' record' : '');
    best.textContent = o.new_record
      ? (o.best_before == null ? 'NEW HIGH SCORE! The first one on the board.' : 'NEW HIGH SCORE! The old one was ' + o.best_before + '.')
      : o.score.total === o.best_before ? 'You tied the high score of ' + o.best_before + '.'
      : 'High score: ' + o.best_before + ' (' + (o.best_before - o.score.total) + ' points ahead of you)';
  }
  overlay.hidden = false;
}

function setReplayBusy(busy) {
  const ng = document.getElementById('new-game');
  const pa = document.getElementById('play-again');
  const cd = document.getElementById('change-diff');
  ng.disabled = busy;
  ng.textContent = busy ? 'Writing...' : 'New game';
  pa.disabled = busy;
  pa.textContent = busy ? 'Writing case...' : 'Play again';
  cd.disabled = busy;
}

document.getElementById('play-again').onclick = () => {
  if (inflight || queue.length) return;
  setReplayBusy(true);
  showToast('Writing a new case...');
  emit('new_game', { difficulty: lastDiff });
};

document.getElementById('change-diff').onclick = () => {
  if (inflight || queue.length) return;
  wantPicker = true;
  setReplayBusy(true);
  emit('menu', {});
};

// ---------- navbar, clue search, composer, FAB, toast ----------
document.getElementById('new-game').onclick = () => {
  if (!S || S.started === false || inflight || queue.length) return;
  if (!S.outcome && !confirm('Start a new game? This deals five new classmates and a new case, and clears your notes.')) return;
  setReplayBusy(true);
  showToast('Writing a new case...');
  emit('new_game', { difficulty: lastDiff });
};

document.getElementById('menu-btn').onclick = () => {
  if (!S || S.started === false || inflight || queue.length) return;
  if (!S.outcome && !confirm('Return to the start menu to change difficulty? Current progress will be lost.')) return;
  wantPicker = false;
  emit('menu', {});
};

document.getElementById('notif-btn').onclick = () => {
  if (!S || S.started === false) return;
  const search = document.getElementById('clue-search');
  if (search.value) {
    search.value = '';
    document.querySelectorAll('#feed article.post.filtered').forEach(p => p.classList.remove('filtered'));
  }
  const badge = document.querySelector('#notif-btn .badge');
  if (badge) badge.hidden = true;
  document.body.scrollTo({ top: 0, behavior: 'smooth' });
  showToast(S.cast.length + ' classmates online — check the Herald & Freedom Wall');
};

document.getElementById('clue-search').addEventListener('input', e => {
  const q = e.target.value.trim().toLowerCase();
  document.querySelectorAll('#feed article.post').forEach(post => {
    post.classList.toggle('filtered', !!q && !post.textContent.toLowerCase().includes(q));
  });
});

document.getElementById('composer-note').onclick = () => {
  const ta = document.getElementById('note-text');
  ta.scrollIntoView({ behavior: 'smooth', block: 'center' });
  ta.focus();
};

const openNext = () => {
  if (!S || S.started === false) return;
  const next = S.cast.find(c => !openChats.has(c.name)) || S.cast[0];
  if (next) openChat(next.name);
};
document.getElementById('chat-fab').onclick = openNext;
document.querySelector('.icon-btn[title="Messenger"]').onclick = openNext;

let toastTimer;
function showToast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => t.classList.remove('show'), 2200);
}

// ---------- start menu & difficulty picker ----------
function setStartBusy(busy) {
  const b = document.getElementById('start-btn');
  b.disabled = busy;
  document.getElementById('how-btn').disabled = busy;
  document.querySelectorAll('.menu-diff-btn, .menu-back').forEach(x => { x.disabled = busy; });
  b.textContent = busy ? 'WRITING THE CASE...' : 'START GAME';
  const hint = document.getElementById('start-hint');
  hint.textContent = busy ? 'The game master is writing your story...' : '';
  hint.hidden = !busy;
}

const diffBox = document.getElementById('menu-diff');
function showPicker(show) {
  document.getElementById('start-btn').hidden = show;
  document.getElementById('how-btn').hidden = show;
  diffBox.hidden = !show;
  if (!show) document.querySelectorAll('.menu-diff-btn.chosen').forEach(x => x.classList.remove('chosen'));
}

document.getElementById('start-btn').addEventListener('click', () => {
  const b = document.getElementById('start-btn');
  if (b.disabled || inflight || queue.length) return;
  showPicker(true);
});
document.getElementById('back-btn').addEventListener('click', () => showPicker(false));
document.querySelectorAll('.menu-diff-btn').forEach(btn => {
  btn.addEventListener('click', () => {
    if (btn.disabled || inflight || queue.length) return;
    lastDiff = btn.dataset.diff;
    btn.classList.add('chosen');
    setStartBusy(true);
    emit('new_game', { difficulty: lastDiff });
  });
});

// ---------- menu background music ----------
const bgm = document.getElementById('bgm');
bgm.volume = 0.55;
let bgmFading = false;
let bgmFadeTimer = null;
let bgmMuted = false;

function stopFadeBgm() {
  clearInterval(bgmFadeTimer);
  bgmFadeTimer = null;
  bgmFading = false;
}

function playBgm() {
  if (bgmFading || bgmMuted || !bgm.paused) return;
  if (document.getElementById('start-menu').hidden) return;
  bgm.volume = 0.55;
  bgm.play().catch(() => {});
}

function fadeBgm() {
  if (bgm.paused || bgmFading) return;
  bgmFading = true;
  bgmFadeTimer = setInterval(() => {
    bgm.volume = Math.max(0, bgm.volume - 0.06);
    if (bgm.volume <= 0) { bgm.pause(); bgm.currentTime = 0; stopFadeBgm(); }
  }, 60);
}

document.addEventListener('pointerdown', playBgm);
playBgm();

const bgmBtn = document.getElementById('bgm-toggle');
bgmBtn.addEventListener('click', () => {
  bgmMuted = !bgmMuted;
  bgmBtn.setAttribute('aria-pressed', String(bgmMuted));
  bgmBtn.setAttribute('aria-label', bgmMuted ? 'Turn music on' : 'Turn music off');
  if (bgmMuted) {
    bgm.pause();
  } else if (!document.getElementById('start-menu').hidden && !bgmFading) {
    bgm.volume = 0.55;
    bgm.play().catch(() => {});
  }
});

// ---------- how to play popup ----------
(() => {
  const pop = document.getElementById('howto');
  const openBtn = document.getElementById('how-btn');
  const closeBtn = document.getElementById('howto-close');
  const open = () => {
    pop.hidden = false;
    closeBtn.focus({ preventScroll: true });
    pop.scrollTop = 0;
    pop.querySelector('.howto-card').scrollTop = 0;
  };
  const close = () => { pop.hidden = true; openBtn.focus(); };
  openBtn.onclick = open;
  closeBtn.onclick = close;
  pop.addEventListener('click', e => { if (e.target === pop) close(); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !pop.hidden) close(); });
})();

// ---------- boot ----------
ST.ready();
fitFrame();
try { window.parent.addEventListener('resize', fitFrame); } catch (e) {}
