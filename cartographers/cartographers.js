
// ── Colours ────────────────────────────────────────────────────────────────
let TERRAIN_COLORS;
let SEASONS;
let COL_LETTERS;
let COL_SEASONS;
let EDICT_GROUPS_BASE;
let EXPANSION_SPATIAL;
let EXPLORE_SET_1;
let EXPLORE_SET_2;
let RUINS_CARDS;
let NEBBLIS_CARDS;
let STONESPINE_CARDS;
let MONSTER_POOL_BASE;
let HERO_POOL_BASE;
let SKILLS_POOL;

function getEdictBadgeStyle(groupName) {
  switch (groupName) {
    case 'Forest':
      return { background: TERRAIN_COLORS.forest };
    case 'Farm & Water':
      return { background: `linear-gradient(135deg, ${TERRAIN_COLORS.water} 0%, ${TERRAIN_COLORS.water} 50%, ${TERRAIN_COLORS.farm} 50%, ${TERRAIN_COLORS.farm} 100%)` };
    case 'Village':
      return { background: TERRAIN_COLORS.village };
    default:
      return { background: '#6b7280' };
  }
}

// Settings state
let settings = {
  cardSet:    1,
  ruins:      true,
  heroes:     false,
  solo:       false,
  skills:     false,
  hornhelm:   false,
  stonespine: false,
  expansion:  'none',
};
let settingsPending = false;
let activeTab = 'explore';

// ── Game state ─────────────────────────────────────────────────────────────
let deck          = [];
let seasonIndex   = 0;
let timeThisSeason = 0;
let seasonLog     = []; // refs (cardToRef) of cards drawn so far this season, in draw order
let ruinsAlertPending = false;
let lastCardHasRuinsAlert = false;
let monsterPool   = [];
let heroPool      = [];
let edicts        = [];
let activeSkills  = [];
let hornhelmPool  = []; // Stores remaining market selections
let currentMarket = null; // Stores currently displayed market index/text

// All 6 potential Hornhelm choices (0-2 are rows, 3-5 are cols)
const HORNHELM_OPTIONS = [
  { text: "Burtrop and Co., Suppliers", type: "row", index: 0 },
  { text: "Eregrun's Exploration Emporium", type: "row", index: 1 },
  { text: "Grepet's Secondhand Armor", type: "row", index: 2 },
  { text: "Lazshuk's Thrift Store", type: "col", index: 0 },
  { text: "Persham and Sam's Pawn Shop", type: "col", index: 1 },
  { text: "Quiltran's Black Market", type: "col", index: 2 },
];

// ── Settings UI ────────────────────────────────────────────────────────────
function openSettings() {
  document.getElementById('settingsOverlay').classList.add('visible');
}

function closeSettings() {
  applySettingsToUI(settings);
  settingsPending = false;
  const btn = document.getElementById('resetBtn');
  btn.textContent = 'Reset';
  btn.classList.remove('pending');
  document.getElementById('settingsOverlay').classList.remove('visible');
}

function markPending() {
  settingsPending = true;
  const btn = document.getElementById('resetBtn');
  btn.textContent = 'Apply & Reset';
  btn.classList.add('pending');
}

function readSettings() {
  settings.cardSet     = parseInt(document.querySelector('input[name=cardSet]:checked').value);
  settings.ruins       = document.getElementById('optRuins').checked;
  settings.heroes      = document.getElementById('optHeroes').checked;
  settings.solo        = document.getElementById('optSolo').checked;
  settings.skills      = document.getElementById('optSkills').checked;
  settings.hornhelm    = document.getElementById('optHornhelm').checked;
  settings.stonespine  = document.getElementById('optStonespine').checked;
  settings.expansion   = document.querySelector('input[name=expansion]:checked').value;
}

// ── Creature helpers ───────────────────────────────────────────────────────
function pickFrom(pool) {
  if (pool.length === 0) return null;
  const idx = Math.floor(Math.random() * pool.length);
  const item = pool[idx];
  pool.splice(idx, 1);
  return item;
}

// ── Deck builder ───────────────────────────────────────────────────────────
function buildDeck(extras) {
  const baseCards = settings.cardSet === 1 ? [...EXPLORE_SET_1] : [...EXPLORE_SET_2];
  if (settings.ruins) baseCards.push(...RUINS_CARDS);
  if (settings.stonespine) baseCards.push(...STONESPINE_CARDS);
  if (settings.expansion === 'nebblis') baseCards.push(...NEBBLIS_CARDS);
  const cards = [...baseCards, ...extras];
  return cards.sort(() => Math.random() - 0.5);
}

// ── Edict picker ───────────────────────────────────────────────────────────
function pickEdicts() {
  const groups = EDICT_GROUPS_BASE.map(g => {
    if (g.name === 'Spatial' && EXPANSION_SPATIAL[settings.expansion] && settings.expansion !== 'kethra') {
      return EXPANSION_SPATIAL[settings.expansion];
    }
    return g;
  });

  const picked = groups.map(g => {
    const idx = Math.floor(Math.random() * g.cards.length);
    const card = g.cards[idx];
    return { name: g.name, desc: card.desc, solo: card.solo };
  });

  const order = [0,1,2,3].sort(() => Math.random() - 0.5);
  edicts = order.map((groupIdx, colIdx) => ({
    col:   colIdx,
    group: picked[groupIdx].name,
    desc:  picked[groupIdx].desc,
    solo:  picked[groupIdx].solo,
    alwaysActive: false,
  }));

  if (settings.expansion === 'kethra') {
    const kCards = EXPANSION_SPATIAL.kethra.cards;
    const kIdx = Math.floor(Math.random() * kCards.length);
    edicts.push({
      col: null,
      group: EXPANSION_SPATIAL.kethra.name || "Kethra's Steppe",
      desc: kCards[kIdx].desc,
      solo: kCards[kIdx].solo,
      alwaysActive: true,
    });
  }
}

// ── Modals / Popups UI ─────────────────────────────────────────────────────
function showModal(title, text, customHtml = "") {
  const container = document.getElementById('modalPanelContent');
  container.innerHTML = `
    <div class="modal-title">${title}</div>
    <div class="modal-text">${text}</div>
    ${customHtml}
    <button class="modal-btn" onclick="closeModal()">Dismiss</button>
  `;
  document.getElementById('modalOverlay').classList.add('visible');
}

function closeModal() {
  document.getElementById('modalOverlay').classList.remove('visible');
}

// Generates the SVG vector display for the 3x3 active market layout
function renderMarketGrid(marketItem) {
  if (!marketItem) return "";
  const S = 18;    // dot layout layout size
  const R = 4;     // dot radius size
  const PAD = 12;
  const W = 2 * S + 2 * PAD;
  const H = 2 * S + 2 * PAD;

  let dots = '';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cx = PAD + c * S;
      const cy = PAD + r * S;

      let isActive = false;
      if (marketItem.type === 'row' && marketItem.index === r) isActive = true;
      if (marketItem.type === 'col' && marketItem.index === c) isActive = true;

      dots += `<circle cx="${cx}" cy="${cy}" r="${isActive ? 6 : R}"
        fill="${isActive ? '#d4a017' : 'rgba(44,26,14,0.25)'}" />`;
    }
  }

  return `
    <div class="market-grid-container">
      <svg width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${dots}</svg>
    </div>
  `;
}

function selectHornhelmMarket() {
  if (hornhelmPool.length === 0) return;
  const idx = Math.floor(Math.random() * hornhelmPool.length);
  currentMarket = hornhelmPool.splice(idx, 1)[0];
}

// ── Reset ──────────────────────────────────────────────────────────────────
function reset() {
  readSettings();
  ruinsAlertPending = false;
  lastCardHasRuinsAlert = false;
  lastDrawnCard = null;
  settingsPending = false;
  const btn = document.getElementById('resetBtn');
  btn.textContent = 'Reset';
  btn.classList.remove('pending');

  seasonIndex    = 0;
  timeThisSeason = 0;
  seasonLog      = [];
  monsterPool    = [...MONSTER_POOL_BASE];
  heroPool       = settings.heroes ? [...HERO_POOL_BASE] : [];

  // Prepare Hornhelm Pool configurations
  hornhelmPool   = [...HORNHELM_OPTIONS];
  currentMarket  = null;

  pickEdicts();

  const extras = [];
  const m = pickFrom(monsterPool);
  if (m) extras.push(m);
  if (settings.heroes) {
    const h = pickFrom(heroPool);
    if (h) extras.push(h);
  }

  deck = buildDeck(extras);
  updateStatus();
  renderEdicts();
  pickSkills();
  renderSkills();
  showTab('explore');
  updateTabVisibility();
  resetCard();
  document.getElementById('controlsDiv').style.display = '';
  document.getElementById('resumeBanner').style.display = 'none';
  closeSettings();
  saveState();

  // Handle Hornhelm Market Initial Popup Setup
  if (settings.hornhelm) {
    setTimeout(() => {
      showModal("Hornhelm Market", "<b style='color:#d4a017; font-size:1.15rem;'>Each player starts with 1 coin</b>");
    }, 400);
  }
}

// ── Next season ────────────────────────────────────────────────────────────
function nextSeason() {
  const undrawnMonsters = deck.filter(c => c.type === 'monster');
  const undrawnHeroes   = deck.filter(c => c.type === 'hero');

  lastDrawnCard = null;
  lastCardHasRuinsAlert = false;
  timeThisSeason = 0;
  seasonLog      = [];

  if (seasonIndex < 3) seasonIndex++;

  const extras = [...undrawnMonsters, ...undrawnHeroes];
  const m = pickFrom(monsterPool);
  if (m) extras.push(m);
  if (settings.heroes) {
    const h = pickFrom(heroPool);
    if (h) extras.push(h);
  }

  deck = buildDeck(extras);
  updateStatus();
  renderEdicts();
  resetCard();
  saveState();

  // In between seasons trigger the layout pop-up tracker setup
  if (settings.hornhelm) {
    selectHornhelmMarket();
    saveState(); // Update stored selection data safely
    setTimeout(() => {
      const gridHtml = renderMarketGrid(currentMarket);
      showModal("Hornhelm Market", `<b>${currentMarket.text}</b>`, gridHtml);
    }, 300);
  }
}

// ── Card reset ─────────────────────────────────────────────────────────────
function resetCard() {
  document.getElementById('card').innerHTML =
    `<div class="card-face card-back"><span class="card-back-text">✦ EXPLORE ✦</span></div>`;
}

// ── Status update ──────────────────────────────────────────────────────────
function updateStatus() {
  const season = SEASONS[seasonIndex];
  const seasonStatus = document.getElementById('seasonStatus');
  seasonStatus.querySelector('.season-icon').textContent = season.icon;
  seasonStatus.querySelector('.season-name').textContent = season.name;
  seasonStatus.style.color = season.color;
  document.getElementById('timeStatus').querySelector('.time-value').textContent = `${timeThisSeason} / ${season.limit}`;
  const disabled = deck.length === 0 || timeThisSeason >= season.limit;
  document.getElementById('cardArea').classList.toggle('draw-disabled', disabled);
}

// ── Card area click ────────────────────────────────────────────────────────
function handleCardClick() {
  if (document.getElementById('cardArea').classList.contains('draw-disabled')) {
    const cardEl = document.getElementById('card');
    cardEl.classList.remove('jiggle');
    cardEl.style.animation = 'none';
    void cardEl.offsetWidth;
    cardEl.style.animation = 'grey-flash 0.5s ease both';
    setTimeout(() => { cardEl.style.animation = ''; }, 550);
    const ts = document.getElementById('timeStatus');
    ts.classList.remove('time-shake');
    void ts.offsetWidth;
    ts.classList.add('time-shake');
    setTimeout(() => ts.classList.remove('time-shake'), 500);
    return;
  }
  deal();
}

// ── Edict rendering ────────────────────────────────────────────────────────
function renderEdicts() {
  const area = document.getElementById('edictArea');
  area.innerHTML = edicts.map((e, i) => {
    const soloTag = settings.solo
      ? `<span class="solo-score">−${e.solo}</span>`
      : '';

    if (e.alwaysActive) {
      const badge = `<div class="edict-column-badge" style="background:#6b7280"><span class="season-icon edict-column-icon" aria-hidden="true">all_inclusive</span></div>`;
      return `
        <div class="edict-card">
          <div class="edict-markers">
            ${badge}
            ${soloTag}
          </div>
          <div class="edict-body">
            <div class="edict-desc">${renderEdictDescription(e.desc)}</div>
          </div>
          <div class="edict-season-icons" role="img" aria-label="Always active">
            <span class="season-icon" aria-hidden="true">all_inclusive</span>
          </div>
        </div>`;
    }

    const col = e.col;
    const active = COL_SEASONS[col].includes(seasonIndex);
    const seasons = COL_SEASONS[col].map(si => SEASONS[si]);
    const seasonIcons = seasons.map(season =>
      `<span class="season-icon" aria-hidden="true">${season.icon}</span>`
    ).join('');
    const seasonNames = seasons.map(season => season.name).join(' and ');
    const badgeStyle = getEdictBadgeStyle(e.group);
    return `
      <div class="edict-card ${active ? '' : 'inactive'}">
        <div class="edict-markers">
          <div class="edict-column-badge" style="background:${badgeStyle.background}"><span class="edict-column-letter">${COL_LETTERS[col]}</span></div>
          ${soloTag}
        </div>
        <div class="edict-body">
          <div class="edict-desc">${renderEdictDescription(e.desc)}</div>
        </div>
        <div class="edict-season-icons" role="img" aria-label="${seasonNames}">${seasonIcons}</div>
      </div>`;
  }).join('');
}

// ── Tab switching ──────────────────────────────────────────────────────────
function showTab(tab) {
  const resumePending = document.getElementById('resumeBanner').style.display !== 'none';
  const confirmationPending = document.getElementById('earlySeasonBanner').style.display !== 'none';
  if (resumePending || confirmationPending) tab = 'explore';
  if (tab === 'skills' && !settings.skills) tab = 'explore';
  activeTab = tab;
  const isLandscape = window.matchMedia('(orientation: landscape)').matches;
  const displayFor = panel => isLandscape ? '' : tab === panel ? 'flex' : 'none';
  document.getElementById('explorePanel').style.display = displayFor('explore');
  document.getElementById('edictArea').style.display    = displayFor('edicts');
  document.getElementById('skillsArea').style.display   = displayFor('skills');
  document.getElementById('tabExplore').classList.toggle('active', tab === 'explore');
  document.getElementById('tabEdicts').classList.toggle('active',  tab === 'edicts');
  document.getElementById('tabSkills').classList.toggle('active',  tab === 'skills');
}

// ── Tab visibility ─────────────────────────────────────────────────────────
function updateTabVisibility() {
  const skillsTab = document.getElementById('tabSkills');
  skillsTab.style.display = settings.skills ? '' : 'none';
  if (!settings.skills && activeTab === 'skills') activeTab = 'explore';
  showTab(activeTab);
}

window.addEventListener('resize', () => showTab(activeTab));
window.addEventListener('orientationchange', () => showTab(activeTab));

// ── Skills ─────────────────────────────────────────────────────────────────
function pickSkills() {
  if (!settings.skills) { activeSkills = []; return; }
  const pool = [...SKILLS_POOL];
  activeSkills = [];
  for (let i = 0; i < 3 && pool.length > 0; i++) {
    const idx = Math.floor(Math.random() * pool.length);
    activeSkills.push(pool.splice(idx, 1)[0]);
  }
}

function renderSkills() {
  const area = document.getElementById('skillsArea');
  if (!settings.skills || activeSkills.length === 0) { area.innerHTML = ''; return; }
  area.innerHTML = activeSkills.map(s => {
    const shapeHtml = s.shape
      ? `<div class="skill-shape">${renderShape(s.shape)}</div>`
      : '';
    return `
    <div class="skill-card">
      <div class="skill-cost-badge"><span class="skill-cost-value">${s.cost}</span></div>
      <div class="skill-body">
        <div class="skill-desc">${renderTerrainNamesAsIcons(s.desc)}</div>
        ${shapeHtml}
      </div>
    </div>`;
  }).join('');
}

// ── Shape rendering ────────────────────────────────────────────────────────
function renderShape(shapeDef) {
  const { badge, ...terrainLayers } = shapeDef;

  // Build a map from "r,c" → terrain name
  const cellMap = {};
  for (const [terrain, cells] of Object.entries(terrainLayers)) {
    for (const [r, c] of cells) cellMap[`${r},${c}`] = terrain;
  }

  const allCells = Object.keys(cellMap).map(k => k.split(',').map(Number));
  const rows = allCells.map(c => c[0]);
  const cols = allCells.map(c => c[1]);
  const minR = Math.min(...rows), maxR = Math.max(...rows);
  const minC = Math.min(...cols), maxC = Math.max(...cols);

  let html = `<div class="grid-wrap">`;
  html += `<div class="shape-grid" style="grid-template-columns: repeat(${maxC-minC+1}, var(--shape-cell-size)); grid-template-rows: repeat(${maxR-minR+1}, var(--shape-cell-size));">`;
  for (let r = minR; r <= maxR; r++) {
    for (let c = minC; c <= maxC; c++) {
      const terrain = cellMap[`${r},${c}`];
      if (!terrain) {
        html += `<div class="cell empty"></div>`;
      } else if (terrain === 'attacked') {
        html += `<div class="cell attacked"></div>`;
      } else if (terrain === 'ambiguous') {
        html += `<div class="cell ambiguous"></div>`;
      } else {
        const color = TERRAIN_COLORS[terrain] || terrain;
        if (terrain === 'lava') {
          html += `<div class="cell filled cell-lava" style="background-color:${color};"></div>`;
        } else {
          html += `<div class="cell filled" style="background:${color};"></div>`;
        }
      }
    }
  }
  html += `</div>`;
  if (badge) {
    const content = badge === 'coin'
      ? '<span class="badge-icon" aria-hidden="true">money_bag</span>'
      : (badge === '2x' ? '<span class="badge-icon" aria-hidden="true">speed_2x</span>' : (badge === 'alert' ? '!' : badge));
    html += `<div class="badge badge-${badge}">${content}</div>`;
  }
  html += `</div>`;
  return html;
}

// ── Solo monster placement diagram ─────────────────────────────────────────
function renderPlacementDiagram(corner, dir, size) {
  const S = 6;
  const R = 1.8;
  const PAD = 10;
  const GRID = 2 * S;
  const W = GRID + 2 * PAD;
  const H = GRID + 2 * PAD;
  const ox = PAD, oy = PAD;

  const corners = {
    'top-left':     [0, 0],
    'top-right':    [0, 2],
    'bottom-left':  [2, 0],
    'bottom-right': [2, 2],
  };
  const [cr, cc] = corners[corner] || [0, 0];

  let dots = '';
  for (let r = 0; r < 3; r++) {
    for (let c = 0; c < 3; c++) {
      const cx = ox + c * S;
      const cy = oy + r * S;
      const isCorner = r === cr && c === cc;
      dots += `<circle cx="${cx}" cy="${cy}" r="${isCorner ? 2.8 : R}"
        fill="${isCorner ? '#7d3c98' : 'rgba(44,26,14,0.2)'}" />`;
    }
  }

  const px = ox + cc * S;
  const py = oy + cr * S;
  const arcR = 8;

  const arcAngles = {
    'top-left':     { cw: [180, 270], ccw: [270, 180] },
    'top-right':    { cw: [270, 360], ccw: [360, 270] },
    'bottom-right': { cw: [  0,  90], ccw: [ 90,   0] },
    'bottom-left':  { cw: [ 90, 180], ccw: [180,  90] },
  };

  const isCW = dir === 'clockwise';
  const key = isCW ? 'cw' : 'ccw';
  const [startDeg, endDeg] = (arcAngles[corner] || arcAngles['top-left'])[key];

  function polarPoint(cx, cy, radius, deg) {
    const rad = deg * Math.PI / 180;
    return [cx + radius * Math.cos(rad), cy + radius * Math.sin(rad)];
  }

  const [sx, sy] = polarPoint(px, py, arcR, startDeg);
  const [ex, ey] = polarPoint(px, py, arcR, endDeg);
  const sweepFlag = isCW ? 1 : 0;

  const tangentDeg = endDeg + (isCW ? 75 : -75);
  const tangentRad = tangentDeg * Math.PI / 180;
  const aLen = 4;
  const barb = 35;
  const b1Rad = tangentRad + (barb * Math.PI / 180);
  const b2Rad = tangentRad - (barb * Math.PI / 180);

  const ax1 = ex - aLen * Math.cos(b1Rad);
  const ay1 = ey - aLen * Math.sin(b1Rad);
  const ax2 = ex - aLen * Math.cos(b2Rad);
  const ay2 = ey - aLen * Math.sin(b2Rad);

  const arc = `
    <path d="M ${sx.toFixed(2)} ${sy.toFixed(2)} A ${arcR} ${arcR} 0 0 ${sweepFlag} ${ex.toFixed(2)} ${ey.toFixed(2)}"
      fill="none" stroke="#7d3c98" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="${ex.toFixed(2)}" y1="${ey.toFixed(2)}" x2="${ax1.toFixed(2)}" y2="${ay1.toFixed(2)}" stroke="#7d3c98" stroke-width="1.5" stroke-linecap="round"/>
    <line x1="${ex.toFixed(2)}" y1="${ey.toFixed(2)}" x2="${ax2.toFixed(2)}" y2="${ay2.toFixed(2)}" stroke="#7d3c98" stroke-width="1.5" stroke-linecap="round"/>`;

  return `<svg width="${size || W}" height="${size || H}" viewBox="0 0 ${W} ${H}" xmlns="http://www.w3.org/2000/svg">${dots}${arc}</svg>`;
}

// ── Terrain icons ──────────────────────────────────────────────────────────
function renderSingleTerrainIcon(terrain, size) {
  const color = TERRAIN_COLORS[terrain] || '#888';
  const sw = size * 0.13;
  const w = size, h = size, cx = w / 2, cy = h / 2;
  let shape = '';
  if (terrain === 'forest') {
    const r = w * 0.38;
    shape = `
      <circle cx="${cx}" cy="${cy - h*0.06}" r="${r}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>
      <line x1="${cx}" y1="${cy - h*0.06 + r}" x2="${cx}" y2="${h*0.92}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  } else if (terrain === 'water') {
    const y1 = h*0.38, y2 = h*0.62, x0 = w*0.1, x1 = w*0.5, x2 = w*0.9;
    shape = `
      <path d="M${x0} ${y1} Q${(x0+x1)/2} ${y1-h*0.16} ${x1} ${y1} Q${(x1+x2)/2} ${y1+h*0.16} ${x2} ${y1}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>
      <path d="M${x0} ${y2} Q${(x0+x1)/2} ${y2-h*0.16} ${x1} ${y2} Q${(x1+x2)/2} ${y2+h*0.16} ${x2} ${y2}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  } else if (terrain === 'farm') {
    const dx = w*0.18;
    [w*0.18, w*0.46, w*0.74].forEach(x => {
      shape += `<line x1="${x}" y1="${h*0.14}" x2="${x+dx}" y2="${h*0.86}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
    });
  } else if (terrain === 'village') {
    shape = `<polygon points="${w*0.12},${h*0.88} ${w*0.88},${h*0.88} ${w*0.88},${h*0.52} ${cx},${h*0.1} ${w*0.12},${h*0.52}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  } else if (terrain === 'monster') {
    // Monster's horns+circle occupy less of the box than the other icons at the same
    // nominal size, so it reads smaller; scale it up ~10% around the box center to compensate.
    const mScale = 1.1;
    const fx = v => w * (0.5 + (v - 0.5) * mScale);
    const fy = v => h * (0.5 + (v - 0.5) * mScale);
    shape = `
      <path d="M${fx(0.29)} ${fy(0.56)} C${fx(0.21)} ${fy(0.46)} ${fx(0.20)} ${fy(0.34)} ${fx(0.26)} ${fy(0.24)} C${fx(0.27)} ${fy(0.32)} ${fx(0.33)} ${fy(0.38)} ${fx(0.38)} ${fy(0.43)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M${fx(0.71)} ${fy(0.56)} C${fx(0.79)} ${fy(0.46)} ${fx(0.80)} ${fy(0.34)} ${fx(0.74)} ${fy(0.24)} C${fx(0.73)} ${fy(0.32)} ${fx(0.67)} ${fy(0.38)} ${fx(0.62)} ${fy(0.43)}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
      <circle cx="${fx(0.50)}" cy="${fy(0.61)}" r="${w*0.22*mScale}" fill="none" stroke="${color}" stroke-width="${sw}"/>`;
  } else if (terrain === 'hero') {
    shape = `
      <line x1="${w*0.15}" y1="${h*0.85}" x2="${w*0.85}" y2="${h*0.15}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>
      <line x1="${w*0.25}" y1="${h*0.55}" x2="${w*0.45}" y2="${h*0.75}" stroke="${color}" stroke-width="${sw}" stroke-linecap="round"/>`;
  } else if (terrain === 'mountain') {
    shape = `
      <polyline points="${w*0.10},${h*0.86} ${w*0.36},${h*0.34} ${w*0.49},${h*0.71}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>
      <polyline points="${w*0.29},${h*0.86} ${w*0.63},${h*0.19} ${w*0.90},${h*0.86}" fill="none" stroke="${color}" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" style="display:block;flex-shrink:0;">${shape}</svg>`;
}

const TERRAIN_NAME_TYPES = {
  forest: 'forest',
  forests: 'forest',
  farm: 'farm',
  farms: 'farm',
  village: 'village',
  villages: 'village',
  water: 'water',
  waters: 'water',
  monster: 'monster',
  monsters: 'monster',
  hero: 'hero',
  heroes: 'hero',
  mountain: 'mountain',
  mountains: 'mountain',
};

function renderTerrainNamesAsIcons(description) {
  return description.replace(
    /\b(forests?|farms?|villages?|waters?|monsters?|heroes?|mountains?)\b/gi,
    terrainName => {
      const terrain = TERRAIN_NAME_TYPES[terrainName.toLowerCase()];
      return `<span class="inline-terrain-icon" role="img" aria-label="${terrainName}">${renderSingleTerrainIcon(terrain, 16)}</span>`;
    },
  );
}

function renderEdictDescription(description) {
  return renderTerrainNamesAsIcons(description).replace(
    /\bpts?\b/gi,
    pointLabel => `<span class="season-icon edict-point-icon" role="img" aria-label="${pointLabel.toLowerCase() === 'pt' ? 'point' : 'points'}">star</span>`,
  );
}

function renderTerrainIcons(terrains, size = 22) {
  if (terrains.length === 0) return '';
  const icons = terrains.map(t => renderSingleTerrainIcon(t, size)).join('');
  if (terrains.length > 3) {
    // Wrap into rows of 3 so large terrain sets (e.g. Rift Lands' 6 types) don't overflow.
    const rowWidth = size * 3 + 3 * 2; // 3 icons + 2 gaps at the default 3px gap
    return `<span class="terrain-icon-group" style="flex-wrap:wrap; width:${rowWidth}px;">${icons}</span>`;
  }
  return `<span class="terrain-icon-group">${icons}</span>`;
}

// ── Shape icon (dot-grid variant showing the card's actual shape) ──────────
// Draws a dot grid sized to the shape's bounding box (min 3x3, expanding to
// 4 rows/columns when the shape needs it), with the shape's cells picked
// out as solid dots against the unfilled grid.
function getShapeCells(shapeObj) {
  if (!shapeObj) return [];
  let cells = [];
  Object.entries(shapeObj).forEach(([k, v]) => {
    if (k !== 'badge' && k !== 'ambiguous' && k !== 'attacked') cells = cells.concat(v);
  });
  return cells;
}

function renderShapeIcon(cells, size) {
  let nRows = 3, nCols = 3, rOff = 0, cOff = 0, minR = 0, minC = 0;
  if (cells && cells.length) {
    const rows = cells.map(c => c[0]);
    const cols = cells.map(c => c[1]);
    minR = Math.min(...rows);
    minC = Math.min(...cols);
    const rBox = Math.max(...rows) - minR + 1;
    const cBox = Math.max(...cols) - minC + 1;
    nRows = Math.max(3, rBox);
    nCols = Math.max(3, cBox);
    rOff = Math.floor((nRows - rBox) / 2);
    cOff = Math.floor((nCols - cBox) / 2);
  }
  const filled = new Set((cells || []).map(([r, c]) => `${r - minR + rOff},${c - minC + cOff}`));

  const S = size * 0.3;
  const R = size * 0.075;
  const RF = size * 0.11;
  const PAD = size * 0.15;
  const w = PAD * 2 + (nCols - 1) * S;
  const h = PAD * 2 + (nRows - 1) * S;

  let dots = '';
  for (let r = 0; r < nRows; r++) {
    for (let c = 0; c < nCols; c++) {
      const isFilled = filled.has(`${r},${c}`);
      const cx = PAD + c * S;
      const cy = PAD + r * S;
      const radius = isFilled ? RF : R;
      const fill = isFilled ? '#2c1a0e' : 'rgba(44,26,14,0.22)';
      dots += `<circle cx="${cx.toFixed(2)}" cy="${cy.toFixed(2)}" r="${radius.toFixed(2)}" fill="${fill}" />`;
    }
  }
  return `<svg width="${w.toFixed(2)}" height="${h.toFixed(2)}" viewBox="0 0 ${w.toFixed(2)} ${h.toFixed(2)}" style="display:block;flex-shrink:0;">${dots}</svg>`;
}

// ── Season log icon ordering ────────────────────────────────────────────────
// Determines the terrain(s)/shape icon sequence for a drawn card's log entry:
//   - two terrains, one shape  -> terrain, shape, terrain
//   - two shapes, one terrain  -> shape, terrain, shape
//   - one terrain, one shape   -> terrain, shape
//   - no terrain or shape      -> (nothing)
function renderLogIcons(cardData) {
  if (!cardData) return '';

  let terrains = [];
  let shapeOptions = [];

  if (cardData.type === 'ruins') {
    return '';
  } else if (cardData.type === 'monster') {
    terrains = ['monster'];
    shapeOptions = cardData.shapes || [];
  } else if (cardData.type === 'hero') {
    terrains = ['hero'];
    shapeOptions = cardData.shapes || [];
  } else {
    shapeOptions = cardData.shapes || (cardData.options && cardData.options[0] && cardData.options[0].shapes) || [];
    if (cardData.terrains) {
      terrains = cardData.terrains;
    } else {
      const terrainSet = new Set();
      shapeOptions.forEach(s => Object.keys(s).forEach(k => {
        if (k !== 'badge' && k !== 'ambiguous' && k !== 'attacked') terrainSet.add(k);
      }));
      terrains = Array.from(terrainSet);
    }
  }

  if (terrains.length === 0) return '';

  const t = terrain => renderSingleTerrainIcon(terrain, 20);
  const shape = cells => renderShapeIcon(cells, 20);

  let sequence;
  if (terrains.length === 1) {
    // Two distinct shape options of the same terrain -> shape, terrain, shape.
    // A single shape option (e.g. Lava Flow, monsters, heroes) -> terrain, shape.
    if (shapeOptions.length >= 2) {
      sequence = `${shape(getShapeCells(shapeOptions[0]))}${t(terrains[0])}${shape(getShapeCells(shapeOptions[1]))}`;
    } else {
      sequence = `${t(terrains[0])}${shape(getShapeCells(shapeOptions[0]))}`;
    }
  } else if (terrains.length === 2) {
    // Both terrain options share the same physical shape -> just show it once.
    sequence = `${t(terrains[0])}${shape(getShapeCells(shapeOptions[0]))}${t(terrains[1])}`;
  } else {
    // Rare cards with more than two terrain types (e.g. Rift Lands) fall back
    // to just showing the terrain icons.
    sequence = terrains.map(t).join('');
  }

  return `<span class="log-icons">${sequence}</span>`;
}

// ── Season log modal ─────────────────────────────────────────────────────────
function buildSeasonLogHtml() {
  if (seasonLog.length === 0) {
    return `<div class="log-empty">No cards drawn yet this season.</div>`;
  }
  const rows = seasonLog.slice().reverse().map(ref => {
    const card = refToCard(ref);
    if (!card) return '';
    const icons = renderLogIcons(card);
    const title = card.title || (card.type ? card.type.charAt(0).toUpperCase() + card.type.slice(1) : 'Card');
    const time = card.time || 0;
    return `<div class="log-entry">${icons}<span class="log-title">${title}</span><span class="log-time">${time}</span></div>`;
  }).join('');
  return `<div class="log-list">${rows}</div>`;
}

function showSeasonLogModal() {
  showModal('Season Log', '', buildSeasonLogHtml());
}

// ── Card rendering ─────────────────────────────────────────────────────────
function renderCard(cardData, showRuinsAlert = false) {
  let html = '';

  if (cardData.type === 'ruins') {
    const baseName = cardData.title ? cardData.title : 'Ruins';
    html = `
      <div class="card-header"><span class="card-title-name">${baseName}</span></div>
      <div class="ruins-illustration">
        <img src="data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAgEAAAJQCAYAAAAXNLczAAAACXBIWXMAAAsTAAALEwEAmpwYAAAFzGlUWHRYTUw6Y29tLmFkb2JlLnhtcAAAAAAAPD94cGFja2V0IGJlZ2luPSLvu78iIGlkPSJXNU0wTXBDZWhpSHpyZVN6TlRjemtjOWQiPz4gPHg6eG1wbWV0YSB4bWxuczp4PSJhZG9iZTpuczptZXRhLyIgeDp4bXB0az0iQWRvYmUgWE1QIENvcmUgOS4xLWMwMDMgNzkuOTY5MGE4NywgMjAyNS8wMy8wNi0xOToxMjowMyAgICAgICAgIj4gPHJkZjpSREYgeG1sbnM6cmRmPSJodHRwOi8vd3d3LnczLm9yZy8xOTk5LzAyLzIyLXJkZi1zeW50YXgtbnMjIj4gPHJkZjpEZXNjcmlwdGlvbiByZGY6YWJvdXQ9IiIgeG1sbnM6eG1wPSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvIiB4bWxuczpkYz0iaHR0cDovL3B1cmwub3JnL2RjL2VsZW1lbnRzLzEuMS8iIHhtbG5zOnBob3Rvc2hvcD0iaHR0cDovL25zLmFkb2JlLmNvbS9waG90b3Nob3AvMS4wLyIgeG1sbnM6eG1wTU09Imh0dHA6Ly9ucy5hZG9iZS5jb20veGFwLzEuMC9tbS8iIHhtbG5zOnN0RXZ0PSJodHRwOi8vbnMuYWRvYmUuY29tL3hhcC8xLjAvc1R5cGUvUmVzb3VyY2VFdmVudCMiIHhtcDpDcmVhdG9yVG9vbD0iQWRvYmUgUGhvdG9zaG9wIDI2LjExIChXaW5kb3dzKSIgeG1wOkNyZWF0ZURhdGU9IjIwMjYtMDYtMTNUMDg6MDU6MTAtMDQ6MDAiIHhtcDpNb2RpZnlEYXRlPSIyMDI2LTA2LTEzVDA4OjA3OjEyLTA0OjAwIiB4bXA6TWV0YWRhdGFEYXRlPSIyMDI2LTA2LTEzVDA4OjA3OjEyLTA0OjAwIiBkYzpmb3JtYXQ9ImltYWdlL3BuZyIgcGhvdG9zaG9wOkNvbG9yTW9kZT0iMyIgeG1wTU06SW5zdGFuY2VJRD0ieG1wLmlpZDoxN2IwYTkwMS00YzlmLThhNGItYTBkOS03YjBmZDAwMjc3NWMiIHhtcE1NOkRvY3VtZW50SUQ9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" alt="ruins" style="max-height:100%;max-width:100%;object-fit:contain;opacity:0.6;">
      </div>
      <div class="ability-text" style="border-top:none;padding-top:0;">Next shape must overlap a ruins space</div>`;
  } else if (cardData.type === 'monster') {
    const baseName = cardData.title ? cardData.title : 'Ambush';
    const monsterIcon = renderSingleTerrainIcon('monster', 22);
    const placementIcon = settings.solo && cardData.corner
      ? renderPlacementDiagram(cardData.corner, cardData.dir, 24)
      : '';
    const passDirectionIcon = !settings.solo && cardData.dir
      ? `<span class="season-icon monster-pass-icon" role="img" aria-label="Pass ${cardData.dir === 'clockwise' ? 'right' : 'left'}">${cardData.dir === 'clockwise' ? 'rotate_right' : 'rotate_left'}</span>`
      : '';
    const icon = `<span class="terrain-icon-group">${monsterIcon}${placementIcon}${passDirectionIcon}</span>`;
    const titleBlock = `<div class="card-title-block">
           ${icon}
           <div class="card-title-text">
             <span class="card-title-name">${baseName}</span>
           </div>
         </div>`;
    html = `
      <div class="card-header">${titleBlock}</div>
      <div class="shapes-row">${renderShape(cardData.shapes[0])}</div>`;
  } else if (cardData.type === 'hero') {
    const heroShape = Object.assign({}, cardData.shapes[0] || {});
    if (!heroShape.attacked && cardData.attacked) heroShape.attacked = cardData.attacked;
    const icon = renderTerrainIcons(['hero'], 22);
    const titleText = cardData.title
      ? `<div class="card-title-text"><span class="card-title-name">${cardData.title}</span></div>`
      : '';
    const titleBlock = `<div class="card-title-block">
           ${icon}
           ${titleText}
         </div>`;
    html = `
      <div class="card-header">${titleBlock}</div>
      <div class="shapes-row">${renderShape(heroShape)}</div>`;
  } else {
    // Explore cards (including Rift Lands which now use type:'terrain')
    const shapes = cardData.shapes || (cardData.options && cardData.options[0] && cardData.options[0].shapes) || [];

    // Use explicit terrains array if present (e.g. Rift Lands), else derive from shape keys
    let terrains;
    if (cardData.terrains) {
      terrains = cardData.terrains;
    } else {
      const terrainSet = new Set();
      shapes.forEach(s => Object.keys(s).forEach(k => { if (k !== 'badge' && k !== 'ambiguous' && k !== 'attacked') terrainSet.add(k); }));
      terrains = Array.from(terrainSet);
    }
    let shapesHtml = '';
    if (shapes.length === 1) {
      shapesHtml += `<div class="shape-option">${renderShape(shapes[0])}</div>`;
      if (!cardData.terrains && terrains.length > 1) {
        const cells = shapes[0][Object.keys(shapes[0]).find(k => k !== 'badge')];
        const badge = shapes[0].badge;
        shapesHtml += `<div class="shape-divider"></div>`;
        shapesHtml += `<div class="shape-option">${renderShape({ [terrains[1]]: cells, badge })}</div>`;
      }
    } else {
      shapesHtml += `<div class="shape-option">${renderShape(shapes[0])}</div>`;
      shapesHtml += `<div class="shape-divider"></div>`;
      shapesHtml += `<div class="shape-option">${renderShape(shapes[1])}</div>`;
    }

    const icon = renderTerrainIcons(terrains, 22);

    const titleBlock = cardData.title
      ? `<div class="card-title-block">
           ${icon}
           <div class="card-title-text">
             <span class="card-title-name">${cardData.title}</span>
           </div>
         </div>`
      : `<div class="card-title-block">${icon}</div>`;

    html = `
      <div class="card-header">
        ${titleBlock}
        <div class="time-badge"><span class="time-badge-value">${cardData.time}</span></div>
      </div>
      <div class="shapes-row">${shapesHtml}</div>`;
  }

  if (cardData.text) html += `\n      <div class="ability-text">${cardData.text}</div>`;
  if (showRuinsAlert) {
    html += '<div class="badge badge-alert card-alert" aria-label="Next shape must overlap a ruins space" title="Next shape must overlap a ruins space">account_balance</div>';
  }
  return html;
}

// ── Persistence ────────────────────────────────────────────────────────────
let CARD_POOLS;

function cardToRef(card) {
  for (const [pool, arr] of Object.entries(CARD_POOLS)) {
    const index = arr.indexOf(card);
    if (index !== -1) return { pool, index };
  }
  return null;
}

function refToCard(ref) {
  return CARD_POOLS[ref.pool]?.[ref.index] ?? null;
}

const SAVE_KEY = 'cartographers_save';

function saveState() {
  const deckRefs    = deck.map(cardToRef).filter(Boolean);
  const monsterRefs = monsterPool.map(c => MONSTER_POOL_BASE.indexOf(c)).filter(i => i !== -1);
  const heroRefs    = heroPool.map(c => HERO_POOL_BASE.indexOf(c)).filter(i => i !== -1);
  const state = {
    version: 3, // Rift cards moved to terrain type; direction arrows added
    settings,
    seasonIndex,
    timeThisSeason,
    ruinsAlertPending,
    lastCardHasRuinsAlert,
    seasonLogRefs: seasonLog,
    deckRefs,
    monsterRefs,
    heroRefs,
    edicts,
    activeSkills,
    hornhelmPool,
    currentMarket,
    lastCard: lastDrawnCard ? cardToRef(lastDrawnCard) : null,
  };
  try { localStorage.setItem(SAVE_KEY, JSON.stringify(state)); }
  catch(e) { console.warn('Save failed:', e); }
}

function clearSave() {
  try { localStorage.removeItem(SAVE_KEY); } catch(e) {}
}

function loadSave() {
  try {
    const raw = localStorage.getItem(SAVE_KEY);
    if (!raw) return null;
    return JSON.parse(raw);
  } catch(e) { return null; }
}

function applySettingsToUI(s) {
  document.querySelector(`input[name=cardSet][value="${s.cardSet}"]`).checked = true;
  document.getElementById('optRuins').checked      = s.ruins;
  document.getElementById('optHeroes').checked     = s.heroes;
  document.getElementById('optSolo').checked       = s.solo;
  document.getElementById('optSkills').checked     = s.skills || false;
  document.getElementById('optHornhelm').checked   = s.hornhelm || false;
  document.getElementById('optStonespine').checked = s.stonespine || false;
  const expRadio = document.querySelector(`input[name=expansion][value="${s.expansion}"]`);
  if (expRadio) expRadio.checked = true;
}

function resumeGame() {
  const state = loadSave();
  if (!state) { resetAndClear(); return; }

  document.getElementById('resumeBanner').style.display = 'none';
  document.getElementById('controlsDiv').style.display  = '';
  document.body.classList.remove('resume-pending');

  settings = { ...state.settings };
  applySettingsToUI(settings);
  lastDrawnCard = state.lastCard ? refToCard(state.lastCard) : null;
  lastCardHasRuinsAlert = state.lastCardHasRuinsAlert || false;
  ruinsAlertPending = state.ruinsAlertPending ?? (lastDrawnCard?.type === 'ruins');

  seasonIndex    = state.seasonIndex;
  timeThisSeason = state.timeThisSeason;
  seasonLog      = state.seasonLogRefs || [];
  edicts         = state.edicts;
  activeSkills   = state.activeSkills || [];
  monsterPool    = state.monsterRefs.map(i => MONSTER_POOL_BASE[i]).filter(Boolean);
  heroPool       = state.heroRefs.map(i => HERO_POOL_BASE[i]).filter(Boolean);
  deck           = state.deckRefs.map(refToCard).filter(Boolean);
  hornhelmPool   = state.hornhelmPool || [];
  currentMarket  = state.currentMarket || null;

  updateStatus();
  renderEdicts();
  renderSkills();
  showTab('explore');
  updateTabVisibility();

  if (lastDrawnCard) {
    document.getElementById('card').innerHTML =
      `<div class="card-face card-front">${renderCard(lastDrawnCard, lastCardHasRuinsAlert)}</div>`;
  } else { resetCard(); }

  settingsPending = false;
  document.getElementById('resetBtn').textContent = 'Reset';
  document.getElementById('resetBtn').classList.remove('pending');
}

let lastDrawnCard = null;

// ── Deal ───────────────────────────────────────────────────────────────────
function deal() {
  if (deck.length === 0) return;
  const cardData = deck.pop();
  lastCardHasRuinsAlert = ruinsAlertPending;
  ruinsAlertPending = cardData.type === 'ruins';
  lastDrawnCard = cardData;
  if (cardData.type === 'terrain') {
    timeThisSeason += cardData.time || 0;
  }
  const ref = cardToRef(cardData);
  if (ref) seasonLog.push(ref);
  updateStatus();
  const cardEl = document.getElementById('card');
  cardEl.innerHTML = `<div class="card-face card-front">${renderCard(cardData, lastCardHasRuinsAlert)}</div>`;
  cardEl.classList.remove('jiggle');
  void cardEl.offsetWidth;
  cardEl.classList.add('jiggle');
  cardEl.addEventListener('animationend', () => cardEl.classList.remove('jiggle'), { once: true });
  saveState();
}

function resetAndClear() {
  clearSave();
  lastDrawnCard = null;
  document.body.classList.remove('resume-pending', 'early-season-pending');
  document.getElementById('resumeBanner').style.display = 'none';
  document.getElementById('controlsDiv').style.display  = '';
  reset();
}

function nextSeasonAndSave() {
  const season = SEASONS[seasonIndex];
  if (timeThisSeason < season.limit) {
    // Timer not finished — show confirmation banner
    const remaining = season.limit - timeThisSeason;
    document.body.classList.add('early-season-pending');
    showTab('explore');
    document.getElementById('earlySeasonText').textContent =
      `${remaining} time remaining in ${season.name} — advance anyway?`;
    document.getElementById('controlsDiv').style.display    = 'none';
    document.getElementById('earlySeasonBanner').style.display = '';
    return;
  }
  lastDrawnCard = null;
  nextSeason();
}

function confirmNextSeason() {
  document.getElementById('earlySeasonBanner').style.display = 'none';
  document.body.classList.remove('early-season-pending');
  document.getElementById('controlsDiv').style.display        = '';
  lastDrawnCard = null;
  nextSeason();
}

function cancelNextSeason() {
  document.getElementById('earlySeasonBanner').style.display = 'none';
  document.body.classList.remove('early-season-pending');
  document.getElementById('controlsDiv').style.display        = '';
}

function initializeCartographers() {
  const state = loadSave();
  if (state && state.version === 3 && state.seasonIndex !== undefined) {
    document.body.classList.add('resume-pending');
    document.getElementById('resumeBanner').style.display = '';
    settings = { ...state.settings };
    seasonIndex    = state.seasonIndex;
    timeThisSeason = state.timeThisSeason;
    seasonLog      = state.seasonLogRefs || [];
    edicts         = state.edicts;
    activeSkills   = state.activeSkills || [];
    deck           = state.deckRefs.map(refToCard).filter(Boolean);
    hornhelmPool   = state.hornhelmPool || [];
    currentMarket  = state.currentMarket || null;
    lastCardHasRuinsAlert = state.lastCardHasRuinsAlert || false;
    const lastCard = state.lastCard ? refToCard(state.lastCard) : null;
    ruinsAlertPending = state.ruinsAlertPending ?? (lastCard?.type === 'ruins');
    updateStatus();
    renderEdicts();
    renderSkills();
    updateTabVisibility();
    if (lastCard) {
      document.getElementById('card').innerHTML =
        `<div class="card-face card-front">${renderCard(lastCard, lastCardHasRuinsAlert)}</div>`;
    }
  } else {
    reset();
  }
}

const LONG_PRESS_MS = 600;
let _ppTimer = null;
let _ppFired = false;

document.addEventListener('keydown', function(e) {
  if (e.keyCode !== 179) return;
  e.preventDefault();
  if (e.repeat) return;

  const settingsOpen = document.getElementById('settingsOverlay').classList.contains('visible');
  const modalOpen = document.getElementById('modalOverlay').classList.contains('visible');
  if (modalOpen || settingsOpen || _ppTimer || _ppFired) return;

  _ppTimer = setTimeout(function() {
    _ppFired = true;
    const season = document.getElementById('seasonStatus');
    const originalColor = season.style.color;
    season.style.transition = 'none';
    season.style.color = '#d4a017';
    setTimeout(() => {
      season.style.transition = '';
      season.style.color = originalColor;
    }, 525);
    nextSeasonAndSave();
  }, LONG_PRESS_MS);
});

document.addEventListener('keyup', function(e) {
  if (e.keyCode !== 179) return;
  e.preventDefault();
  clearTimeout(_ppTimer);
  _ppTimer = null;
  if (_ppFired) {
    _ppFired = false;
    return;
  }

  const settingsOpen = document.getElementById('settingsOverlay').classList.contains('visible');
  const modalOpen = document.getElementById('modalOverlay').classList.contains('visible');
  if (modalOpen || settingsOpen) return;

  handleCardClick();
});


async function loadCartographersData() {
  const response = await fetch('./cartographers-data.json');
  if (!response.ok) throw new Error(`Request failed with status ${response.status}`);
  const data = await response.json();
  if (!data || !Array.isArray(data.seasons) || !Array.isArray(data.exploreSet1) ||
      !Array.isArray(data.exploreSet2) || !Array.isArray(data.edictGroupsBase) ||
      !Array.isArray(data.monsterPoolBase) || !Array.isArray(data.skillsPool)) {
    throw new Error('The JSON data file is missing required app data.');
  }
  TERRAIN_COLORS = data.terrainColors;
  SEASONS = data.seasons;
  COL_LETTERS = data.colLetters;
  COL_SEASONS = data.colSeasons;
  EDICT_GROUPS_BASE = data.edictGroupsBase;
  EXPANSION_SPATIAL = data.expansionSpatial;
  EXPLORE_SET_1 = data.exploreSet1;
  EXPLORE_SET_2 = data.exploreSet2;
  RUINS_CARDS = data.ruinsCards;
  NEBBLIS_CARDS = data.nebblisCards;
  STONESPINE_CARDS = data.stonespineCards;
  MONSTER_POOL_BASE = data.monsterPoolBase;
  HERO_POOL_BASE = data.heroPoolBase;
  SKILLS_POOL = data.skillsPool;
  CARD_POOLS = {
    set1: EXPLORE_SET_1,
    set2: EXPLORE_SET_2,
    ruins: RUINS_CARDS,
    nebblis: NEBBLIS_CARDS,
    monster: MONSTER_POOL_BASE,
    hero: HERO_POOL_BASE,
    stonespine: STONESPINE_CARDS,
  };
  initializeCartographers();
}

loadCartographersData().catch(error => {
  console.error('Failed to initialize the Cartographers app data.', error);
  const loadError = document.getElementById('loadError');
  loadError.textContent = 'Could not load cartographers-data.json: ' + error.message +
    ' Open this page through a web server (not file://) and ensure the JSON file is beside it.';
  loadError.hidden = false;
});
