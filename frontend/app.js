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
const quitGame = document.getElementById('quit-game');
const sentAt = {};

function emit(type, data) {
  if (data && data.chat) sentAt[data.chat] = Date.now();
  queue.push(Object.assign({ id: Date.now().toString(36) + Math.random().toString(36).slice(2, 8), type }, data));
  pump();
  refreshChats();
}

function pump() {
  if (!inflight && queue.length) {
    inflight = queue.shift();
    inflightSince = Date.now();
    ST.setValue(inflight);
  }
  quitGame.disabled = inflight?.type === 'new_game'
    || inflight?.type === 'main_menu'
    || inflight?.type === 'menu'
    || queue.some(ev => ev.type === 'main_menu' || ev.type === 'menu');
}

function waiting(key) {
  return [inflight, ...queue].filter(ev => ev && ev.chat === key);
}

setInterval(() => {
  if (inflight && Date.now() - inflightSince > 90000) {
    if (inflight.type === 'chat' || inflight.type === 'police') playSound('action-refused');
    inflight = null;
    showToast('That took too long. Try again.');
    if (!startMenu.hidden) setStartBusy(false);
    setReplayBusy(false);
    renderHints();
    refreshChats();
    pump();
  }
}, 5000);

// ---------- state sync from Python ----------
const startMenu = document.getElementById('start-menu');
const scoresButton = document.getElementById('scores-btn');
const scoresDialog = document.getElementById('scores-dialog');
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
  const newOutcome = !fresh && S?.started && !S.outcome && state.outcome;
  if (fresh || newOutcome) gameConfirmation.dismiss();
  S = state;
  const high = document.getElementById('menu-high');
  high.hidden = state.high_score == null;
  high.textContent = high.hidden ? '' : 'HIGH SCORE: ' + state.high_score.toLocaleString();
  if (state.difficulty) lastDiff = state.difficulty;
  if (state.started === false) {
    const returningToMenu = startMenu.hidden;
    if (returningToMenu) {
      gameId = null;
      queue.length = 0;
      [...openChats.keys()].forEach(closeChat);
      resetOutcomeScene();
      document.getElementById('overlay').hidden = true;
      startMenu.hidden = false;
      setStartBusy(false);
      setReplayBusy(false);
      playBgm();
    }
    if (!document.getElementById('start-btn').disabled) {
      showPicker(wantPicker);
      wantPicker = false;
    }
    if (returningToMenu && !document.getElementById('start-btn').hidden) {
      document.getElementById('start-btn').focus({ preventScroll: true });
    }
    if (scoresDialog.open) renderScoreBoard();
    resetGameMusic();
    return;
  }
  if (fresh) {
    resetGameMusic();
    resetOutcomeScene();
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
  if (!startMenu.hidden) {
    startMenu.hidden = true;
    if (scoresDialog.open) scoresDialog.close();
    fadeBgm();
  }
  renderContacts();
  renderHints();
  refreshChats();
  renderOutcome(newOutcome);
  if (newOutcome) {
    const won = state.outcome.result === 'solved';
    if (!bgmMuted) endingCue = won ? 'case-solved' : 'wrong-arrest';
    highScorePending = won && Boolean(state.outcome.score && state.outcome.new_record);
  }
  updateGameMusic();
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
        <button class="post-close" aria-label="Hide post" data-button-sound>&#10005;</button>
      </div>
      <p class="post-text">${esc(p.text)}</p>
      ${p.img ? `<img class="post-photo${p.tall ? ' tall' : ''}" src="${esc(p.img)}" alt="${esc(p.alt)}" width="640" height="400" loading="lazy">` : ''}
      <div class="post-stats">
        <div class="reactions"><span class="react-dots"></span><span class="n">${count(p.likes)}</span></div>
        <div class="right"><span>${count(p.comments)} comments</span>${p.shares ? `<span>${count(p.shares)} shares</span>` : ''}</div>
      </div>
      <div class="post-actions">
        <button class="act like" data-button-sound>${LIKE_SVG} Like</button>
        <button class="act comment-toggle" data-button-sound>${COMMENT_SVG} Comment</button>
        <button class="act share" data-button-sound>${SHARE_SVG} Share</button>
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

function selectChat(win) {
  if (win.classList.contains('chat-selected')) return;
  dock.querySelector('.chat-selected')?.classList.remove('chat-selected');
  win.classList.add('chat-selected');
}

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
    if (c.win.classList.contains('min')) {
      c.win.classList.remove('min');
      playSound('chat-open');
    }
    selectChat(c.win);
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
    ${isPolice ? '<div class="arrest-bar"><button type="button" class="arrest-btn" data-button-sound>&#128680; Request arrest</button></div>' : ''}
    <form class="chat-form">
      <textarea rows="2" placeholder="Aa" aria-label="Message ${esc(label(key))}" autocomplete="off" enterkeyhint="send" maxlength="${isSuspect ? limit : 1000}"></textarea>
      <button type="submit" aria-label="Send" title="Send">
        <svg width="20" height="20" viewBox="0 0 24 24" fill="currentColor"><path d="M3 20l19-8L3 4v6l12 2-12 2z"/></svg>
      </button>
      ${isSuspect ? `<div class="char-count" aria-hidden="true">0 / ${limit}</div>` : ''}
    </form>`;

  const form = win.querySelector('.chat-form');
  const c = {
    win,
    body: win.querySelector('.chat-body'),
    input: form.querySelector('textarea'),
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
  c.input.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.shiftKey || e.isComposing) return;
    e.preventDefault();
    form.requestSubmit();
  });
  const activateChat = () => {
    if (!win.classList.contains('min')) selectChat(win);
  };
  win.addEventListener('focusin', activateChat);
  win.addEventListener('click', activateChat);
  win.querySelector('.chat-head').onclick = () => {
    const minimized = win.classList.toggle('min');
    playSound(minimized ? 'button-tap' : 'chat-open');
  };
  win.querySelector('.close-btn').onclick = e => {
    e.stopPropagation();
    closeChat(key);
    playSound('button-tap');
  };
  form.onsubmit = e => {
    e.preventDefault();
    const text = c.input.value.trim();
    if (!text || !S || S.outcome) return;
    if ((isSuspect || isPolice) && c.busy) return;
    c.input.value = '';
    c.updateCount();
    if (key === S.victim) {
      victimSent.push(['jake', text], ['system', 'Not delivered', 'action-refused']);
      refreshChat(key);
    } else {
      playSound('message-sent');
      if (isPolice) emit('police', { chat: POLICE, text });
      else emit('chat', { chat: key, to: key, text });
    }
  };
  if (isPolice) {
    win.querySelector('.arrest-btn').onclick = async e => {
      e.stopPropagation();
      const accused = S.police.accused;
      const currentGame = gameId;
      if (!accused || S.outcome || c.busy) return;
      const accepted = await gameConfirmation.ask({
        title: 'Request arrest?',
        message: 'Ask Officer Santos to arrest ' + accused + '. If it is the wrong person, the real killer walks free and the game is over.',
        acceptText: 'Request Arrest',
        cancelText: 'Cancel',
      });
      if (!accepted || gameId !== currentGame || S.outcome || S.police.accused !== accused || c.busy) return;
      emit('arrest', { chat: POLICE });
    };
  }
  dock.appendChild(win);
  openChats.set(key, c);
  selectChat(win);
  refreshChat(key);
  playSound('chat-open');
  c.input.focus();
}

function closeChat(key) {
  const c = openChats.get(key);
  if (!c) return;
  clearTimeout(c.holdTimer);
  c.win.remove();
  openChats.delete(key);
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
  const revealed = Math.min(c.revealed ?? hist.length, hist.length);
  let held = false;
  if (key !== S.victim) {
    const i = hist.findIndex((m, n) => n >= revealed && m[0] !== 'jake');
    if (i >= 0 && hist[i][0] === 'them') {
      if (!c.hold || c.hold.at !== i) c.hold = { at: i, readyAt: (sentAt[key] || Date.now()) + replyDelay(hist[i][1]) };
      const wait = c.hold.readyAt - Date.now();
      if (wait > 0) {
        hist = hist.slice(0, i);
        held = true;
        clearTimeout(c.holdTimer);
        c.holdTimer = setTimeout(() => refreshChat(key), wait + 20);
      } else {
        c.hold = null;
      }
    } else if (i >= 0) {
      c.hold = null;
    }
  }
  c.revealed = hist.length;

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
  if (hist.length > revealed && !over && !c.win.classList.contains('min') && c.win.getClientRects().length) {
    let sound = null;
    for (const [who, , cue] of hist.slice(revealed)) {
      // A case-file update or refusal takes priority over the ordinary reply ping.
      sound = cue || sound || (who === 'them' ? 'message-received' : null);
    }
    if (sound) playSound(sound);
  }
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
    b.setAttribute('data-button-sound', '');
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

// ---------- score history dialog ----------
function signedPoints(points) {
  return (points > 0 ? '+' : points < 0 ? '\u2212' : '') + Math.abs(points).toLocaleString();
}

function scoreLineItems(lines) {
  return lines.map(([lbl, points]) =>
    `<li class="${points > 0 ? 'gain' : ''}"><span>${esc(lbl)}</span><b>${signedPoints(points)}</b></li>`
  ).join('');
}

function formatScoreDate(iso) {
  if (!iso) return '';
  const dateOnly = /^\d{4}-\d{2}-\d{2}$/.test(iso);
  const date = new Date(dateOnly ? iso + 'T00:00:00' : iso);
  if (Number.isNaN(date.valueOf())) return '';
  const options = { month: 'short', day: 'numeric', year: 'numeric' };
  if (!dateOnly) Object.assign(options, { hour: 'numeric', minute: '2-digit' });
  return date.toLocaleString(undefined, options);
}

const scoreDifficulty = { tambay: 'Tambay', chismosa: 'Chismosa', marites: 'Marites' };
let displayedScoreBoard = null;

function renderScoreBoard() {
  const board = S?.score_board;
  const rules = S?.score_rules;
  if (!board || !rules) return;
  const signature = JSON.stringify([board, rules]);
  if (signature === displayedScoreBoard) return;
  displayedScoreBoard = signature;

  document.getElementById('scores-best').textContent = board.score?.toLocaleString() ?? '\u2014';
  const bestDate = document.getElementById('scores-best-date');
  const recorded = formatScoreDate(board.date);
  bestDate.hidden = !recorded;
  bestDate.dateTime = recorded ? board.date : '';
  bestDate.textContent = recorded ? 'Set ' + recorded : '';
  document.getElementById('scores-empty').hidden = board.history.length > 0;
  document.getElementById('scores-history').innerHTML = board.history.map(entry => {
    const meta = [scoreDifficulty[entry.difficulty], formatScoreDate(entry.date)].filter(Boolean);
    const lines = Array.isArray(entry.lines)
      ? entry.lines.filter(line => Array.isArray(line) && Number.isFinite(line[1]))
      : [];
    const heading = `
      <span class="scores-entry-main">
        <span class="scores-entry-points">
          <b>${entry.score.toLocaleString()} pts</b>
          ${entry.new_record ? '<span class="scores-entry-record">RECORD</span>' : ''}
        </span>
        ${meta.length ? `<small>${esc(meta.join(' \u00b7 '))}</small>` : ''}
      </span>`;
    const entryClass = 'scores-entry' + (entry.new_record ? ' record' : '');
    if (!lines.length) return `<div class="${entryClass} scores-entry-head">${heading}</div>`;
    const minutes = Math.floor(entry.elapsed / 60);
    const seconds = entry.elapsed % 60;
    const facts = [
      Number.isInteger(entry.elapsed) ? (minutes ? minutes + 'm ' : '') + seconds + 's' : '',
      Number.isInteger(entry.proof_count) ? entry.proof_count + ' evidence points accepted' : '',
    ].filter(Boolean);
    return `<details class="${entryClass}">
      <summary class="scores-entry-head">${heading}</summary>
      <div class="scores-breakdown">
        ${facts.length ? `<p>${esc(facts.join(' \u00b7 '))}</p>` : ''}
        <ul class="score-lines">${scoreLineItems(lines)}</ul>
      </div>
    </details>`;
  }).join('');

  document.getElementById('scores-qualifier').textContent =
    `Only solved cases earn a score. An arrest needs ${rules.proof_needed} of ${rules.proof_total} evidence points.`;
  const adjustments = [
    ['Case solved', rules.base],
    ['Each extra evidence point', rules.extra_proof],
    ['Each suspect message', -rules.suspect_message],
    ['Each police message', -rules.police_message],
    ...(Number.isFinite(rules.hint) ? [['Each hint used', -rules.hint]] : []),
    ['Each refused arrest', -rules.refused_arrest],
    ['Each full minute', -rules.minute],
  ];
  document.getElementById('scores-rules').innerHTML = adjustments.map(([lbl, points]) =>
    `<div><dt>${lbl}</dt><dd class="${points < 0 ? 'cost' : ''}">${signedPoints(points)}</dd></div>`
  ).join('') + `<div><dt>Minimum solved score</dt><dd>${rules.minimum.toLocaleString()}</dd></div>`;
}

scoresButton.addEventListener('click', () => {
  if (scoresButton.disabled || scoresDialog.open) return;
  renderScoreBoard();
  scoresDialog.showModal();
  scoresDialog.scrollTop = 0;
  if (inflight?.type !== 'scores') emit('scores');
});
document.getElementById('scores-close').addEventListener('click', () => scoresDialog.close());
scoresDialog.addEventListener('close', () => {
  if (!startMenu.hidden && !scoresButton.hidden) scoresButton.focus({ preventScroll: true });
});
scoresDialog.addEventListener('click', event => {
  if (event.target !== scoresDialog) return;
  const { left, right, top, bottom } = scoresDialog.getBoundingClientRect();
  if (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom) scoresDialog.close();
});

// ---------- end of game cutscene & score card ----------
const caseScene = document.getElementById('case-scene');
const outcomeCard = document.getElementById('outcome-card');
const CASE_SCENE_MS = 2800;
const CASE_STAMP_MS = 485;
let caseSceneTimer;
let caseStampTimer;
let displayedOutcome = null;

function hideCaseScene() {
  clearTimeout(caseSceneTimer);
  clearTimeout(caseStampTimer);
  caseScene.hidden = true;
}

function resetOutcomeScene() {
  hideCaseScene();
  outcomeCard.hidden = true;
  outcomeCard.classList.remove('result-arrival');
  displayedOutcome = null;
}

function showOutcomeCard() {
  if (caseScene.hidden) return;
  hideCaseScene();
  outcomeCard.classList.add('result-arrival');
  outcomeCard.hidden = false;
  outcomeCard.scrollTop = 0;
  document.getElementById('play-again').focus({ preventScroll: true });
  playHighScoreWhenReady();
}

function showCaseScene(outcome) {
  const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const duration = reducedMotion ? 1500 : CASE_SCENE_MS;
  const won = outcome.result === 'solved';
  const stampSound = won ? 'case-stamp' : 'wrong-arrest-stamp';
  caseScene.classList.toggle('wrong-verdict', !won);
  document.getElementById('case-title').textContent = won ? 'Mystery Solved!' : 'Wrong Person';
  document.getElementById('case-portrait').innerHTML = avatarHtml(outcome.accused, 'case-avatar');
  document.getElementById('case-suspect').textContent = outcome.accused;
  document.getElementById('case-arrest-status').textContent =
    (won ? 'Arrest confirmed in the death of ' : 'Suspect cleared in the death of ') + S.victim + '.';
  caseScene.style.setProperty('--stamp-impact', CASE_STAMP_MS + 'ms');
  outcomeCard.hidden = true;
  caseScene.hidden = false;
  caseScene.focus({ preventScroll: true });
  caseStampTimer = setTimeout(() => playSound(stampSound), reducedMotion ? 0 : CASE_STAMP_MS);
  caseSceneTimer = setTimeout(showOutcomeCard, duration);
}

caseScene.addEventListener('keydown', event => {
  if (event.key === 'Escape') showOutcomeCard();
  if (event.key === 'Tab') event.preventDefault();
});

function renderOutcome(newOutcome) {
  const o = S.outcome;
  const overlay = document.getElementById('overlay');
  if (!o) {
    if (displayedOutcome) resetOutcomeScene();
    overlay.hidden = true;
    return;
  }
  const signature = JSON.stringify([gameId, o]);
  if (signature === displayedOutcome) return;
  displayedOutcome = signature;
  const won = o.result === 'solved';
  overlay.classList.add('case-overlay');
  overlay.classList.toggle('wrong-verdict', !won);
  const title = document.getElementById('overlay-title');
  title.textContent = won ? 'CASE CLOSED' : 'WRONG ARREST';
  title.classList.toggle('lost', !won);
  document.getElementById('overlay-text').textContent = won
    ? o.accused + ' has been arrested for the murder of ' + S.victim + '.'
    : o.accused + ' was wrongly arrested. The real killer walks free.';
  const realKiller = document.getElementById('wrong-culprit');
  realKiller.hidden = won;
  if (!won) {
    document.getElementById('wrong-culprit-portrait').innerHTML = avatarHtml(o.culprit, 'case-avatar');
    document.getElementById('wrong-culprit-name').textContent = o.culprit;
  }
  document.getElementById('overlay-reveal').innerHTML = o.reveal.map(p => `<p>${esc(p)}</p>`).join('');

  const card = document.getElementById('overlay-score');
  card.hidden = !(won && o.score);
  if (!card.hidden) {
    document.getElementById('score-total').textContent = o.score.total;
    document.getElementById('score-lines').innerHTML = scoreLineItems(o.score.lines);
    const best = document.getElementById('score-best');
    best.className = 'score-best' + (o.new_record ? ' record' : '');
    best.textContent = o.score_saved === false ? 'Score could not be saved.'
      : o.new_record
        ? (o.best_before == null ? 'NEW HIGH SCORE! The first one on the board.' : 'NEW HIGH SCORE! The old one was ' + o.best_before + '.')
        : o.score.total === o.best_before ? 'You tied the high score of ' + o.best_before + '.'
        : 'High score: ' + o.best_before + ' (' + (o.best_before - o.score.total) + ' points ahead of you)';
  }
  overlay.hidden = false;
  if (newOutcome) showCaseScene(o);
  else if (caseScene.hidden) outcomeCard.hidden = false;
}

function setReplayBusy(busy) {
  const ng = document.getElementById('new-game');
  const pa = document.getElementById('play-again');
  const cd = document.getElementById('change-diff');
  const rm = document.getElementById('return-menu');
  ng.disabled = busy;
  ng.textContent = busy ? 'Writing...' : 'New game';
  pa.disabled = busy;
  pa.textContent = busy ? 'Writing case...' : 'Play again';
  cd.disabled = busy;
  rm.disabled = busy;
}

function leaveOutcome(action, data) {
  if (inflight || queue.length) return;
  highScorePending = false;
  stopEndingMusic();
  setReplayBusy(true);
  if (action === 'new_game') showToast('Writing a new case...');
  emit(action, data);
}

document.getElementById('play-again').onclick = () => leaveOutcome('new_game', { difficulty: lastDiff });
document.getElementById('change-diff').onclick = () => {
  wantPicker = true;
  leaveOutcome('main_menu');
};
document.getElementById('return-menu').onclick = () => {
  wantPicker = false;
  leaveOutcome('main_menu');
};

// ---------- navbar, clue search, composer, FAB, toast ----------
document.getElementById('new-game').onclick = async () => {
  if (!S?.started || inflight || queue.length) return;
  const currentGame = gameId;
  if (!S.outcome) {
    const accepted = await gameConfirmation.ask({
      title: 'Start a new game?',
      message: 'This deals five new classmates and a new case, and clears your notes.',
      acceptText: 'New Game',
      cancelText: 'Keep Playing',
    });
    if (!accepted || gameId !== currentGame) return;
  }
  setReplayBusy(true);
  showToast('Writing a new case...');
  emit('new_game', { difficulty: lastDiff });
};

quitGame.onclick = async () => {
  if (!S?.started || S.outcome || quitGame.disabled) return;
  const currentGame = gameId;
  const accepted = await gameConfirmation.ask({
    title: 'Quit this case?',
    message: 'You will return to the main menu and lose your current case progress.',
    acceptText: 'Quit Game',
    cancelText: 'Keep Playing',
  });
  if (!accepted || gameId !== currentGame || S.outcome || quitGame.disabled) return;
  wantPicker = false;
  queue.length = 0;
  emit('main_menu');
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
  scoresButton.disabled = busy;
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
  scoresButton.hidden = show;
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
const BGM_VOLUME = 0.55;
const BGM_FADE_MS = 600;
let bgmFadeTimer = null;
let bgmMuted = false;

function playBgm() {
  if (startMenu.hidden || bgmMuted) return;
  if (bgmFadeTimer !== null) {
    clearInterval(bgmFadeTimer);
    bgmFadeTimer = null;
  }
  bgm.volume = BGM_VOLUME;
  if (bgm.paused) bgm.play().catch(() => {});
}

function fadeBgm() {
  if (bgm.paused) {
    bgm.currentTime = 0;
    return;
  }
  if (bgmFadeTimer !== null) clearInterval(bgmFadeTimer);
  const volume = bgm.volume;
  const startedAt = performance.now();
  bgmFadeTimer = setInterval(() => {
    const progress = Math.min((performance.now() - startedAt) / BGM_FADE_MS, 1);
    bgm.volume = volume * (1 - progress);
    if (progress === 1) {
      clearInterval(bgmFadeTimer);
      bgmFadeTimer = null;
      bgm.pause();
      bgm.currentTime = 0;
    }
  }, 40);
}

// If autoplay is blocked, retry on pointer input or a keyboard-activated click.
startMenu.addEventListener('pointerdown', playBgm);
startMenu.addEventListener('click', playBgm);
playBgm();

// ---------- investigation music and sound effects ----------
const sounds = new Map(Array.from(document.querySelectorAll('audio[data-sound]'), sound => [sound.dataset.sound, sound]));
const soundBuffers = new Map();
const musicBuffers = new Map();
const musicLoading = new Set();
const INVESTIGATION_VOLUME = 0.42;
const INVESTIGATION_LOOP_START = 5.73; // The intro plays once, before the beat-matched loop.
let audioContext = null;
let soundsMuted = false;
let investigationTrack = null;
let investigationAudible = false;
let endingCue = null;
let endingTrack = null;
let highScorePending = false;

function playSound(name) {
  const sound = sounds.get(name);
  if (soundsMuted || !sound) return;
  const buffer = soundBuffers.get(name);
  if (buffer && audioContext && audioContext.state === 'running') {
    const source = audioContext.createBufferSource();
    source.buffer = buffer;
    source.connect(audioContext.destination);
    source.onended = () => source.disconnect();
    source.start();
    return;
  }
  sound.currentTime = 0;
  sound.play().catch(() => {});
}

async function loadAudio(url) {
  const response = await fetch(url);
  if (!response.ok) throw new Error('Audio request failed (' + response.status + ')');
  return audioContext.decodeAudioData(await response.arrayBuffer());
}

function resumeAudio() {
  if (!audioContext) {
    const Context = window.AudioContext || window.webkitAudioContext;
    if (!Context) return;
    audioContext = new Context();
    for (const [name, sound] of sounds) {
      loadAudio(sound.src)
        .then(buffer => soundBuffers.set(name, buffer))
        .catch(error => console.warn('Could not load sound effect:', name, error));
    }
  }
  // Unlock audio during player input so replies and case updates can play later.
  if (audioContext.state !== 'running') audioContext.resume().then(updateGameMusic).catch(() => {});
}

function loadMusic(name) {
  if (!audioContext || musicBuffers.has(name) || musicLoading.has(name)) return;
  musicLoading.add(name);
  loadAudio('audio/' + name + '.wav')
    .then(buffer => {
      musicBuffers.set(name, buffer);
      updateGameMusic();
    })
    .catch(error => {
      console.warn('Could not load music:', name, error);
      if (endingCue === name) {
        endingCue = null;
        playHighScoreWhenReady();
      }
    })
    .finally(() => musicLoading.delete(name));
}

function prepareGameMusic() {
  for (const name of ['investigation-loop', 'case-solved', 'wrong-arrest']) loadMusic(name);
}

function startMusic(name, volume, when, loop = false) {
  const source = audioContext.createBufferSource();
  const gain = audioContext.createGain();
  const track = { source, gain };
  source.buffer = musicBuffers.get(name);
  source.loop = loop;
  if (loop) source.loopStart = INVESTIGATION_LOOP_START;
  gain.gain.value = volume;
  source.connect(gain);
  gain.connect(audioContext.destination);
  source.onended = () => {
    source.disconnect();
    gain.disconnect();
    if (endingTrack === track) {
      endingTrack = null;
      playHighScoreWhenReady();
    }
  };
  source.start(when);
  return track;
}

function fadeMusic(track, volume, now, seconds) {
  const level = track.gain.gain;
  if (typeof level.cancelAndHoldAtTime === 'function') level.cancelAndHoldAtTime(now);
  else {
    const current = level.value;
    level.cancelScheduledValues(now);
    level.setValueAtTime(current, now);
  }
  level.linearRampToValueAtTime(volume, now + seconds);
}

function setInvestigationAudible(audible) {
  if (audible === investigationAudible) return;
  const now = audioContext.currentTime;
  // Muting keeps the track at its current position so unmuting doesn't restart it.
  if (!investigationTrack) investigationTrack = startMusic('investigation-loop', 0, now, true);
  fadeMusic(investigationTrack, audible ? INVESTIGATION_VOLUME : 0, now, BGM_FADE_MS / 1000);
  investigationAudible = audible;
}

function stopInvestigationMusic(seconds) {
  if (!investigationTrack) return;
  const now = audioContext.currentTime;
  fadeMusic(investigationTrack, 0, now, seconds);
  investigationTrack.source.stop(now + seconds);
  investigationTrack = null;
  investigationAudible = false;
}

function stopEndingMusic() {
  endingCue = null;
  if (!endingTrack) return;
  const now = audioContext.currentTime;
  fadeMusic(endingTrack, 0, now, 0.06);
  endingTrack.source.stop(now + 0.06);
  endingTrack = null;
}

function playHighScoreWhenReady() {
  if (!highScorePending || endingCue || endingTrack || outcomeCard.hidden) return;
  highScorePending = false;
  playSound('new-high-score');
}

function resetGameMusic() {
  highScorePending = false;
  stopInvestigationMusic(0.15);
  stopEndingMusic();
}

function updateGameMusic() {
  if (!S?.started || !audioContext) return;
  if (S.outcome) {
    const wrong = S.outcome.result === 'wrong';
    stopInvestigationMusic(wrong ? 0.035 : 0.18);
    if (bgmMuted) stopEndingMusic();
    if (endingCue) {
      loadMusic(endingCue);
      if (musicBuffers.has(endingCue) && audioContext.state === 'running') {
        endingTrack = startMusic(endingCue, 0.72, audioContext.currentTime + (wrong ? 0.04 : 0));
        endingCue = null;
      }
    }
    playHighScoreWhenReady();
    return;
  }
  if (bgmMuted) {
    setInvestigationAudible(false);
    return;
  }
  prepareGameMusic();
  if (audioContext.state === 'running' && musicBuffers.has('investigation-loop')) setInvestigationAudible(true);
}

document.addEventListener('click', event => {
  resumeAudio();
  const button = event.target.closest('button');
  if (button && !button.disabled) {
    if (button.hasAttribute('data-menu-sound')) playSound('menu-select');
    else if (button.hasAttribute('data-button-sound')) playSound('button-tap');
  }
  if (!bgmMuted && (button?.id === 'start-btn' || button?.dataset.diff || (S?.started && !S.outcome))) {
    prepareGameMusic();
  }
}, true);

const soundToggle = document.getElementById('sound-toggle');
soundToggle.addEventListener('click', () => {
  soundsMuted = !soundsMuted;
  const lbl = soundsMuted ? 'Turn sound effects on' : 'Turn sound effects off';
  soundToggle.setAttribute('aria-pressed', String(soundsMuted));
  soundToggle.setAttribute('aria-label', lbl);
  soundToggle.title = lbl;
});

// Both music buttons control the same setting.
const musicButtons = [document.getElementById('bgm-toggle'), document.getElementById('game-music-toggle')];
musicButtons.forEach(button => {
  button.addEventListener('click', () => {
    bgmMuted = !bgmMuted;
    const lbl = bgmMuted ? 'Turn music on' : 'Turn music off';
    musicButtons.forEach(control => {
      control.setAttribute('aria-pressed', String(bgmMuted));
      control.setAttribute('aria-label', lbl);
      control.title = lbl;
    });
    if (bgmMuted) bgm.pause();
    else if (!startMenu.hidden) playBgm();
    updateGameMusic();
  });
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
