/* ═══════════════════════════════════════════════════════════════
   flix — terminal media browser
   Vanilla JS · TMDB API · keyboard-first · embedded players
   ═══════════════════════════════════════════════════════════════ */

// ─── CONFIG ───────────────────────────────────────────────
const CFG = {
    TMDB_KEY: typeof TMDB_API_KEY !== "undefined" ? TMDB_API_KEY : "YOUR_KEY_HERE",
    TMDB: 'https://api.themoviedb.org/3',
    IMG: 'https://image.tmdb.org/t/p',
    PAGE_SIZE: 20,
    EMBED: {
        movie: (id) => `https://embedmaster.link/1imz6ldd5kpmzdyi/movie/${id}`,
        tv: (id, s, e) => `https://embedmaster.link/1imz6ldd5kpmzdyi/tv/${id}/${s}/${e}`,
        // fallback sources:
        alt: {
            movie: (id) => `https://vidsrc.cc/v2/embed/movie/${id}`,
            tv: (id, s, e) => `https://vidsrc.cc/v2/embed/tv/${id}/${s}/${e}`,
        }
    }
};

// ─── STATE ────────────────────────────────────────────────
const state = {
    view: 'welcome',
    results: [],
    selectedIdx: 0,
    query: '',
    category: 'trending',
    detail: null,
    detailIsMovie: true,
    loading: false,
    history: [],
    player: { visible: false, season: 1, episode: 1, maxSeason: 1, maxEpisodes: {} },
};

// ─── DOM REFS ─────────────────────────────────────────────
const $ = id => document.getElementById(id);
const views = {
    welcome: $('welcome'),
    search:  $('search-view'),
    browse:  $('browse-view'),
    detail:  $('detail-view'),
    player:  $('player-view'),
};
const searchInput = $('search-input');
const searchResults = $('search-results');
const searchStatus = $('search-status');
const browseResults = $('browse-results');
const browseStatus = $('browse-status');
const browseLabel = $('browse-label');
const detailContent = $('detail-content');
const playerContent = $('player-content');
const cmdText = $('cmd-text');
const cmdStatus = $('cmd-status');

// ─── API ──────────────────────────────────────────────────
async function tmdb(endpoint, params = {}) {
    const url = new URL(`${CFG.TMDB}${endpoint}`);
    url.searchParams.set('api_key', CFG.TMDB_KEY);
    url.searchParams.set('language', 'en-US');
    Object.entries(params).forEach(([k, v]) => v && url.searchParams.set(k, v));
    const res = await fetch(url.toString());
    if (!res.ok) throw new Error(`TMDB ${res.status}`);
    return res.json();
}

function imgUrl(path, size = 'w185') {
    if (!path) return null;
    return `${CFG.IMG}/${size}${path}`;
}

// ─── VIEW SWITCHING ──────────────────────────────────────
function showView(name) {
    Object.keys(views).forEach(k => views[k].classList.toggle('active-view', k === name));
    state.view = name;
    if (name === 'search') setTimeout(() => searchInput.focus(), 50);
}

function pushView(name) {
    state.history.push(state.view);
    showView(name);
}

function goBack() {
    if (state.view === 'player') {
        hidePlayer();
        return;
    }
    const prev = state.history.pop();
    if (prev) showView(prev);
    else showView('welcome');
}

// ─── CMD BAR ──────────────────────────────────────────────
function setCmd(msg, status = '') {
    cmdText.innerHTML = msg;
    cmdStatus.textContent = status;
}

// ─── RENDER RESULTS ───────────────────────────────────────
function renderResults(items, container, statusEl) {
    container.innerHTML = '';
    if (!items || items.length === 0) {
        statusEl.textContent = 'no results found.';
        return;
    }
    statusEl.textContent = `${items.length} results`;

    items.forEach((item, idx) => {
        const div = document.createElement('div');
        div.className = `result-item${idx === state.selectedIdx ? ' selected' : ''}`;
        div.dataset.idx = idx;

        const isMovie = item.media_type === 'movie' || !!item.title;
        const title = item.title || item.name || 'Untitled';
        const year = (item.release_date || item.first_air_date || '').substring(0, 4);
        const rating = item.vote_average ? item.vote_average.toFixed(1) : '—';
        const poster = imgUrl(item.poster_path, 'w92');

        div.innerHTML = `
            <span class="index">${idx + 1}</span>
            <div class="poster">
                ${poster ? `<img src="${poster}" alt="" loading="lazy">` : '<div class="no-img">∅</div>'}
            </div>
            <div class="info">
                <div class="title">${title}${year ? `<span class="year">(${year})</span>` : ''}</div>
                <div class="meta">
                    <span class="type-badge">${isMovie ? 'movie' : 'tv'}</span>
                    <span class="rating">★ ${rating}</span>
                </div>
            </div>
        `;
        div.addEventListener('click', () => selectItem(idx));
        div.addEventListener('dblclick', () => { selectItem(idx); openDetail(items[idx]); });
        container.appendChild(div);
    });
}

function updateSelection(container) {
    container.querySelectorAll('.result-item').forEach((el, idx) => {
        el.classList.toggle('selected', idx === state.selectedIdx);
        if (idx === state.selectedIdx) el.scrollIntoView({ block: 'nearest' });
    });
}

function selectItem(idx) {
    state.selectedIdx = idx;
    const container = state.view === 'search' ? searchResults : browseResults;
    updateSelection(container);
    const item = state.results[idx];
    if (item) setCmd(`selected: ${item.title || item.name || '#' + (idx+1)}`);
}

// ─── SEARCH ───────────────────────────────────────────────
let searchTimer = null;

async function doSearch(query) {
    if (!query.trim()) { searchResults.innerHTML = ''; searchStatus.textContent = ''; return; }
    state.loading = true;
    searchStatus.textContent = 'searching...';

    try {
        const [movieRes, tvRes] = await Promise.all([
            tmdb('/search/movie', { query, page: 1 }).catch(() => ({ results: [] })),
            tmdb('/search/tv', { query, page: 1 }).catch(() => ({ results: [] })),
        ]);
        let items = [
            ...(movieRes.results || []).map(r => ({ ...r, media_type: 'movie' })),
            ...(tvRes.results || []).map(r => ({ ...r, media_type: 'tv' })),
        ];
        items.sort((a, b) => (b.popularity || 0) - (a.popularity || 0));
        state.results = items;
        state.selectedIdx = 0;
        renderResults(items, searchResults, searchStatus);
    } catch (e) {
        searchStatus.textContent = `error: ${e.message}`;
    }
    state.loading = false;
}

searchInput.addEventListener('input', () => {
    clearTimeout(searchTimer);
    state.query = searchInput.value;
    searchTimer = setTimeout(() => doSearch(state.query), 250);
});

// ─── BROWSE ───────────────────────────────────────────────
async function doBrowse(category) {
    state.category = category;
    state.loading = true;
    browseStatus.textContent = 'loading...';
    const labels = { trending: 'trending', popular: 'popular', top_rated: 'top rated', now_playing: 'now playing' };
    browseLabel.textContent = labels[category] || category;

    try {
        if (category === 'trending') {
            const [m, t] = await Promise.all([
                tmdb('/trending/movie/week'),
                tmdb('/trending/tv/week'),
            ]);
            let items = [
                ...(m.results || []).map(r => ({ ...r, media_type: 'movie' })),
                ...(t.results || []).map(r => ({ ...r, media_type: 'tv' })),
            ];
            items.sort((a, b) => (b.vote_average || 0) - (a.vote_average || 0));
            state.results = items.slice(0, 30);
        } else {
            const endpoint = category === 'now_playing' ? '/movie/now_playing'
                : category === 'popular' ? '/movie/popular' : '/movie/top_rated';
            const data = await tmdb(endpoint);
            state.results = (data.results || []).map(r => ({ ...r, media_type: 'movie' }));
        }
        state.selectedIdx = 0;
        renderResults(state.results, browseResults, browseStatus);
    } catch (e) {
        browseStatus.textContent = `error: ${e.message}`;
    }
    state.loading = false;
}

// ─── PLAYER ───────────────────────────────────────────────
function showPlayer(url, title) {
    state.player.visible = true;
    pushView('player');
    playerContent.innerHTML = `
        <div class="player-header">
            <span class="player-back" id="player-back">← back to details</span>
            <span class="player-title">${title}</span>
            <span id="player-source-btn" class="key-hint">[s] source</span>
        </div>
        <div class="player-wrap">
            <iframe src="${url}" frameborder="0" allowfullscreen></iframe>
        </div>
        <div class="player-footer">
            <span class="dim">${url}</span>
        </div>
    `;
    document.getElementById('player-back')?.addEventListener('click', hidePlayer);
    document.getElementById('player-source-btn')?.addEventListener('click', switchSource);
    setCmd(`▶ watching: ${title}`);
}

function hidePlayer() {
    state.player.visible = false;
    if (state.view === 'player') goBack();
    else showView('detail');
    setCmd('closed player');
}

let playerSourceIdx = 0;
const playerSources = ['embedmaster.link', 'vidsrc.cc'];

function switchSource() {
    if (!state.detail) return;
    const isMovie = state.detailIsMovie;
    const id = state.detail.id;
    const s = state.player.season;
    const e = state.player.episode;
    playerSourceIdx = (playerSourceIdx + 1) % playerSources.length;
    const src = playerSources[playerSourceIdx];
    let url;
    if (src === 'embedmaster.link') {
        url = isMovie ? CFG.EMBED.movie(id) : CFG.EMBED.tv(id, s, e);
    } else {
        url = isMovie ? CFG.EMBED.alt.movie(id) : CFG.EMBED.alt.tv(id, s, e);
    }
    const iframe = document.querySelector('.player-wrap iframe');
    if (iframe) iframe.src = url;
    const footer = document.querySelector('.player-footer span');
    if (footer) footer.textContent = url;
    setCmd(`switched source: ${src}`);
}

// ─── TV EPISODE PICKER ───────────────────────────────────
function showEpisodePicker() {
    const detail = state.detail;
    if (!detail || state.detailIsMovie) return;

    const seasons = detail.seasons || [];
    const maxS = state.player.maxSeason;

    let html = `<div class="picker-overlay" id="picker-overlay">
        <div class="picker-box">
            <div class="picker-header">
                <span class="cyan">$</span> select episode
                <span class="dim" style="margin-left:auto;font-size:0.7rem">[Esc] close</span>
            </div>
            <div class="picker-body">
                <div class="picker-row">
                    <label>season</label>
                    <select id="picker-season">`;
    for (let i = 1; i <= maxS; i++) {
        const sData = seasons.find(s => s.season_number === i);
        html += `<option value="${i}" ${i === state.player.season ? 'selected' : ''}>${sData ? sData.name : 'Season '+i}</option>`;
    }
    html += `</select></div><div class="picker-row"><label>episode</label>
                    <select id="picker-episode">`;
    const maxE = state.player.maxEpisodes[state.player.season] || 12;
    for (let i = 1; i <= maxE; i++) {
        html += `<option value="${i}" ${i === state.player.episode ? 'selected' : ''}>Episode ${i}</option>`;
    }
    html += `</select></div>
                <button class="btn picker-go" id="picker-go">▶ watch</button>
            </div>
        </div>
    </div>`;

    // Insert into detail view
    const existing = document.getElementById('picker-overlay');
    if (existing) existing.remove();
    detailContent.insertAdjacentHTML('beforeend', html);

    document.getElementById('picker-season')?.addEventListener('change', (e) => {
        const s = parseInt(e.target.value);
        state.player.season = s;
        const epSelect = document.getElementById('picker-episode');
        if (epSelect) {
            const maxE = state.player.maxEpisodes[s] || 12;
            epSelect.innerHTML = '';
            for (let i = 1; i <= maxE; i++) {
                epSelect.innerHTML += `<option value="${i}">Episode ${i}</option>`;
            }
        }
    });

    document.getElementById('picker-episode')?.addEventListener('change', (e) => {
        state.player.episode = parseInt(e.target.value);
    });

    document.getElementById('picker-go')?.addEventListener('click', () => {
        const s = parseInt(document.getElementById('picker-season').value);
        const e = parseInt(document.getElementById('picker-episode').value);
        state.player.season = s;
        state.player.episode = e;
        const url = CFG.EMBED.tv(state.detail.id, s, e);
        showPlayer(url, `${state.detail.name} — S${s}E${e}`);
        document.getElementById('picker-overlay')?.remove();
    });
}

// ─── DETAIL ───────────────────────────────────────────────
async function openDetail(item) {
    pushView('detail');
    detailContent.innerHTML = '<div class="results-status">loading...</div>';
    setCmd(`loading: ${item.title || item.name}...`);

    try {
        const isMovie = item.media_type === 'movie' || !!item.title;
        const id = item.id;
        const data = isMovie ? await tmdb(`/movie/${id}`) : await tmdb(`/tv/${id}`);

        state.detail = data;
        state.detailIsMovie = isMovie;

        const poster = imgUrl(data.poster_path, 'w342');
        const title = data.title || data.name || 'Untitled';
        const year = (data.release_date || data.first_air_date || '').substring(0, 4);
        const rating = data.vote_average ? data.vote_average.toFixed(1) : '—';
        const runtime = data.runtime || (data.episode_run_time ? data.episode_run_time[0] : '') || '';
        const genres = (data.genres || []).map(g => g.name);
        const overview = data.overview || 'No overview available.';
        const tagline = data.tagline || '';

        // For TV shows, cache season/episode info
        if (!isMovie && data.seasons) {
            const validSeasons = data.seasons.filter(s => s.season_number > 0);
            state.player.maxSeason = validSeasons.length > 0 ? Math.max(...validSeasons.map(s => s.season_number)) : 1;
            validSeasons.forEach(s => {
                state.player.maxEpisodes[s.season_number] = s.episode_count || 12;
            });
            if (!state.player.maxEpisodes[state.player.season]) {
                state.player.season = validSeasons[0]?.season_number || 1;
            }
        }

        const watchBtn = isMovie
            ? `<button class="btn" id="detail-watch">▶ watch now</button>`
            : `<button class="btn" id="detail-watch">▶ watch (S${state.player.season}E${state.player.episode})</button>`;

        detailContent.innerHTML = `
            <div class="detail-back" id="detail-back">← back to results</div>
            <div class="detail-header">
                <div class="detail-poster">
                    ${poster ? `<img src="${poster}" alt="${title}">` : '<div class="no-img">no poster</div>'}
                </div>
                <div class="detail-info">
                    <h1>${title} <span class="dim">(${year})</span></h1>
                    ${tagline ? `<p class="tagline">"${tagline}"</p>` : ''}
                    <div class="detail-meta">
                        <span>★ ${rating}</span>
                        ${runtime ? `<span>${runtime} min</span>` : ''}
                        <span>${isMovie ? 'movie' : 'tv'}</span>
                    </div>
                    <p class="detail-overview">${overview}</p>
                    ${genres.length ? `<div class="detail-genres">${genres.map(g => `<span>${g}</span>`).join('')}</div>` : ''}
                    <div class="detail-actions">
                        ${watchBtn}
                        ${!isMovie ? '<button class="btn btn-dim" id="detail-episodes">📋 episodes</button>' : ''}
                        <button class="btn btn-dim" id="detail-tmdb">tmdb</button>
                        <button class="btn btn-dim" id="detail-back-btn">close</button>
                    </div>
                </div>
            </div>
        `;

        document.getElementById('detail-watch')?.addEventListener('click', () => {
            if (isMovie) {
                const url = CFG.EMBED.movie(id);
                showPlayer(url, title);
            } else {
                showEpisodePicker();
            }
        });

        document.getElementById('detail-episodes')?.addEventListener('click', showEpisodePicker);
        document.getElementById('detail-tmdb')?.addEventListener('click', () => {
            const type = isMovie ? 'movie' : 'tv';
            window.open(`https://www.themoviedb.org/${type}/${id}`, '_blank');
        });
        document.getElementById('detail-back')?.addEventListener('click', goBack);
        document.getElementById('detail-back-btn')?.addEventListener('click', goBack);

        setCmd(`viewing: ${title}`, `★ ${rating} · ${isMovie ? 'movie' : 'tv'}`);
    } catch (e) {
        detailContent.innerHTML = `<div class="results-status">error: ${e.message}</div>`;
        setCmd('error loading detail');
    }
}

// ─── RANDOM PICK ──────────────────────────────────────────
async function randomPick() {
    setCmd('rolling dice...');
    try {
        const page = Math.floor(Math.random() * 20) + 1;
        const data = await tmdb('/trending/movie/week', { page });
        const items = data.results || [];
        if (items.length === 0) { setCmd('no trending items'); return; }
        const pick = items[Math.floor(Math.random() * items.length)];
        openDetail({ ...pick, media_type: 'movie' });
    } catch (e) {
        setCmd(`random pick error: ${e.message}`);
    }
}

// ─── KEYBOARD ─────────────────────────────────────────────
document.addEventListener('keydown', (e) => {
    const key = e.key;
    const target = e.target;

    if (target.tagName === 'INPUT' && key !== 'Escape') {
        if (key === 'Enter') {
            e.preventDefault();
            const item = state.results[state.selectedIdx];
            if (item && state.view === 'search') openDetail(item);
        }
        return;
    }

    // Player view keys
    if (state.view === 'player') {
        if (key === 'Escape' || key === 'q') { e.preventDefault(); hidePlayer(); }
        if (key === 's') { e.preventDefault(); switchSource(); }
        if (key === 'f') {
            e.preventDefault();
            const iframe = document.querySelector('.player-wrap iframe');
            if (iframe) if (iframe.requestFullscreen) iframe.requestFullscreen();
        }
        return;
    }

    switch (key) {
        case '/':
            e.preventDefault();
            showView('search');
            searchInput.value = '';
            state.query = '';
            state.results = [];
            searchResults.innerHTML = '';
            searchStatus.textContent = '';
            setTimeout(() => searchInput.focus(), 50);
            setCmd('search — type to find movies & shows');
            break;

        case 'Escape':
            e.preventDefault();
            if (state.view === 'detail') goBack();
            else if (state.view === 'search') { showView('welcome'); setCmd('back to home'); }
            else if (state.view === 'browse') { showView('welcome'); setCmd('back to home'); }
            else showView('welcome');
            break;

        case 'j': case 'ArrowDown':
            e.preventDefault();
            if (state.view === 'search' || state.view === 'browse') {
                if (state.results.length > 0) {
                    state.selectedIdx = Math.min(state.selectedIdx + 1, state.results.length - 1);
                    selectItem(state.selectedIdx);
                }
            }
            break;

        case 'k': case 'ArrowUp':
            e.preventDefault();
            if (state.view === 'search' || state.view === 'browse') {
                if (state.results.length > 0) {
                    state.selectedIdx = Math.max(state.selectedIdx - 1, 0);
                    selectItem(state.selectedIdx);
                }
            }
            break;

        case 'Enter':
            e.preventDefault();
            if (state.view === 'detail' && state.detail) {
                // Trigger watch
                const btn = document.getElementById('detail-watch');
                if (btn) btn.click();
            } else if (state.view === 'search' || state.view === 'browse') {
                const item = state.results[state.selectedIdx];
                if (item) openDetail(item);
            }
            break;

        case 'h': e.preventDefault(); showView('browse'); doBrowse('trending'); setCmd('trending'); break;
        case 't': e.preventDefault(); showView('browse'); doBrowse('top_rated'); setCmd('top rated'); break;
        case 'p': e.preventDefault(); showView('browse'); doBrowse('popular'); setCmd('popular'); break;
        case 'n': e.preventDefault(); showView('browse'); doBrowse('now_playing'); setCmd('now playing'); break;
        case 'r': e.preventDefault(); randomPick(); break;
        case '?':
            e.preventDefault();
            if (state.view === 'welcome') { showView('browse'); doBrowse('trending'); }
            else showView('welcome');
            break;
        case 'q':
            e.preventDefault();
            if (state.view === 'detail') goBack();
            else { showView('welcome'); setCmd('back to home'); }
            break;
    }
});

// ─── CLICKABLE KEY HINTS ─────────────────────────────────
document.querySelectorAll('.key-hint').forEach(el => {
    el.addEventListener('click', () => {
        const text = el.textContent.trim().replace(/[\[\]]/g, '');
        if (text === 's') { switchSource(); return; }
        document.dispatchEvent(new KeyboardEvent('keydown', { key: text }));
    });
});

// ─── INIT ─────────────────────────────────────────────────
setCmd('◆ ready — press / to search, ? for help');
console.log('✦ flix ready — keyboard-driven media browser');
