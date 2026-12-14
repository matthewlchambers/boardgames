
'use strict';

// Loaded from spirit-island-data.json before the app is initialized.
let DATA;

/* ---------- constants ---------- */
const FEAR_PER_PLAYER = 4;        // fear pool markers per player before a card is earned
const STORAGE_KEY = 'spiritIslandInvaderBoardState_v1';

// Terror level colors for the fear widget (scoped, does not touch global --accent)
const FEAR_ACCENT_COLORS = {
  1: '#c98a2e',   // amber (darkened for sand bg) — Terror I
  2: '#c45c00',   // orange — Terror II
  3: '#a13d3d'    // red    — Terror III
};

function getAdversary(adversaryIndex){
  return DATA.adversaries[adversaryIndex] || DATA.adversaries[0];
}

function isSaltDepositsCard(card){
  return card && card.specialScript === 'saltDeposits';
}

function hasHighImmigrationRule(adversary, level){
  return adversary.specialScript === 'englandHighImmigration' && level >= 3;
}

function invaderSubPhases(){
  return state.highImmigrationActive
    ? ['highImmigration', 'ravage', 'build', 'explore']
    : ['ravage', 'build', 'explore'];
}

function isStageTwoInvaderCard(card){
  return !isSaltDepositsCard(card) && card && typeof card.id === 'string' && card.id.startsWith('II-');
}

function adversaryLevelConfig(adversaryIndex, levelIndex){
  const adversary = getAdversary(adversaryIndex);
  const levels = adversary.levels || {};
  return levels[levelIndex] || levels[0] || {};
}

function adversaryRuleTexts(value){
  return typeof value === 'string' && value.trim() ? [value] : [];
}

function adversaryLevelRules(adversary, selectedLevel, ruleKey){
  return Object.keys(adversary.levels || {})
    .map(Number)
    .filter(level => level > 0 && level <= selectedLevel)
    .sort((a, b) => a - b)
    .reduce((rules, level) => {
      const text = adversary.levels[level][ruleKey];
      if(typeof text === 'string' && text.trim()) rules.push({ level, text });
      return rules;
    }, []);
}

function hasAdversaryRules(adversary){
  return Boolean(adversary.escalate || adversary.loss_condition) ||
    Object.values(adversary.levels || {}).some(level => adversaryRuleTexts(level.gameplay_rules).length);
}

function isWideLandscape(){
  return window.matchMedia('(orientation: landscape) and (min-width: 1401px)').matches;
}

function hasWideAdversaryRules(adversary){
  return adversary.wide_rules === true && isWideLandscape();
}

const PHASES = [
  { key: 'blight',  label: 'Blight',  icon: 'ico-blight', viewer: 'Blight info' },
  { key: 'event',   label: 'Event',   icon: 'ico-beasts', viewer: 'Event deck' },
  { key: 'fear',    label: 'Fear',    icon: 'ico-fear',   viewer: 'Fear deck' },
  { key: 'invader', label: 'Invader', icon: 'ico-city',   viewer: 'Invader deck' },
  { key: 'end',     label: 'End' }
];

/* ---------- state ---------- */
let state = null;

// Special-object cards placed at a known spot in a deck via a setup string are
// collected here during deck construction (before `state` exists), then
// marked peeked once freshState() has a peekedCards map to write into.
let _pendingPeekCards = [];

function freshState(playerCount, useBlightCard, useEvents, adversaryIndex, adversaryLevel){
  _pendingPeekCards = [];
  const lvlCfg = adversaryLevelConfig(adversaryIndex, adversaryLevel || 0);

  const invaderStr = (lvlCfg.invader || '').trim();
  const fearStr    = (lvlCfg.fear    || '').trim();
  const eventStr   = (lvlCfg.event   || '').trim();

  // Build invader deck
  const invaderResult = invaderStr
    ? buildInvaderDeckFromString(invaderStr)
    : buildInvaderDeck();
  const invaderDeck = invaderResult.deck;
  const invaderUnused = invaderResult.unused;

  // Build fear deck
  const fearDeck = fearStr
    ? buildFearDeckFromString(fearStr)
    : buildFearDeck();

  // Build event deck
  let eventDeck;
  if (!useEvents) {
    eventDeck = [];
  } else if (eventStr) {
    eventDeck = buildEventDeckFromString(eventStr);
  } else {
    eventDeck = shuffle(DATA.eventCards.slice());
  }

  return {
    playerCount,
    useBlightCard,
    useEvents,
    adversaryIndex,
    adversaryLevel: adversaryLevel || 0,

    invaderDeck,
    invaderUnused,
    invaderDiscard: [],
    currentHighImmigration: [],
    highImmigrationActive: hasHighImmigrationRule(getAdversary(adversaryIndex), adversaryLevel || 0),
    currentRavage: [],
    currentBuild: [],
    currentExplore: [],
    invaderDeckExhausted: false,

    fearDeck,
    fearDiscard: [],
    fearCount: 0,
    terrorLevel: 1,
    earnedFearQueue: [],
    earnedFearTiers: [],
    fearThresholdAdjust: 0,

    blightRemaining: 0,
    blightStart: 0,
    isBlighted: false,
    blightCardDeck: useBlightCard ? shuffle(DATA.blightCards.slice()) : [],
    activeBlightCard: null,

    eventDeck,
    eventDiscard: [],
    currentEvent: null,
    eventResolved: false,
    reminderQueue: [],

    phaseIndex: 4,           // start at 'end' so stepper shows neutral (no step highlighted)
    preGame: true,           // flag: first advance wraps to round 1 without incrementing
    invaderSubPhase: null,
    phaseComplete: { blight:false, event:false, fear:false, invader:false, end:false },
    roundNumber: 1,

    peekedCards: {},         // cardId → true when peeked in deck viewer

    log: []
  };
}

// Called right after a fresh state object is created, to mark any special
// objects placed at known setup-string positions as already peeked.
function applyPendingPeeks(st){
  _pendingPeekCards.forEach(card => {
    st.peekedCards[dvCardKey(card)] = true;
  });
  _pendingPeekCards = [];
}

function shuffle(arr){
  for(let i = arr.length - 1; i > 0; i--){
    const j = Math.floor(Math.random() * (i+1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

function buildInvaderDeck(){
  // Standard setup: remove one random card from each stage.
  // Adversary-specific decks are handled via the adversary level's invader field instead.
  const stageI   = shuffle(DATA.invaderStages.I.slice());
  const stageII  = shuffle(DATA.invaderStages.II.slice());
  const stageIII = shuffle(DATA.invaderStages.III.slice());

  const unused = [stageI.pop(), stageII.pop(), stageIII.pop()].filter(Boolean);

  shuffle(stageI);
  shuffle(stageII);
  shuffle(stageIII);

  // deck is drawn from the top; Stage I revealed first, then II, then III.
  // represent as an array where index 0 = next to draw.
  return { deck: [...stageI, ...stageII, ...stageIII], unused };
}

// Sentinel objects that separate terror-level sections in the fear deck.
// These are first-class entries in the fearDeck array so moves via the
// deck viewer automatically keep the tier boundaries correct.
function makeFearDivider(afterTier) {
  return { divider: true, tier: afterTier };
}

function buildFearDeck(counts){
  // counts is [tier1Cards, tier2Cards, tier3Cards]; defaults to [3,3,3].
  const c = counts || [3,3,3];
  const shuffled = shuffle(DATA.fearCards.slice());
  const t1 = shuffled.slice(0, c[0]);
  const t2 = shuffled.slice(c[0], c[0] + c[1]);
  const t3 = shuffled.slice(c[0] + c[1], c[0] + c[1] + c[2]);
  // Dividers mark the end of T1 and T2 sections.
  // Everything above divider(tier:1) is Terror I; between the two dividers is Terror II;
  // below divider(tier:2) is Terror III.
  return [...t1, makeFearDivider(1), ...t2, makeFearDivider(2), ...t3];
}

/* ====================================================================
   CUSTOM DECK SETUP STRING PARSING
   ==================================================================== */

/**
 * Validate all three deck setup strings. Returns an error message string
 * if anything is wrong, or null if everything is valid.
 */
function validateDeckStrings(eventStr, fearStr, invaderStr) {
  const specials = DATA.specialObjects || {};

  // --- Event string ---
  for (const ch of eventStr) {
    if (ch === '.') continue;
    if (!/[a-zA-Z]/.test(ch)) return `Event string: unexpected character "${ch}". Only '.' and letter keys are allowed.`;
    if (!(ch in specials)) return `Event string: letter "${ch}" not found in specialObjects dictionary.`;
    if (specials[ch].specialScript) return `Event string: "${ch}" is an invader-only special object.`;
  }

  // --- Fear string ---
  if (fearStr !== '') {
  const fearParts = fearStr.split('/');
  if (fearParts.length !== 3) return `Fear string: must have exactly three sections separated by '/'. Got ${fearParts.length}.`;
  for (let ti = 0; ti < 3; ti++) {
    const part = fearParts[ti];
    // check if it's a plain integer
    if (/^\d+$/.test(part)) continue;
    // otherwise must be dots and letters
    for (const ch of part) {
      if (ch === '.') continue;
      if (!/[a-zA-Z]/.test(ch)) return `Fear string tier ${ti+1}: unexpected character "${ch}".`;
      if (!(ch in specials)) return `Fear string tier ${ti+1}: letter "${ch}" not found in specialObjects dictionary.`;
      if (specials[ch].specialScript) return `Fear string tier ${ti+1}: "${ch}" is an invader-only special object.`;
    }
  }
  }

  // --- Invader string ---
  for (const ch of invaderStr) {
    if (ch === '1' || ch === '2' || ch === '3') continue;
    if (ch === 'C') continue; // reserved for Coastal
    if (!/[a-zA-Z]/.test(ch)) return `Invader string: unexpected character "${ch}".`;
    if (!(ch in specials)) return `Invader string: letter "${ch}" not found in specialObjects dictionary.`;
  }

  // --- Pool size checks ---
  // Event: count dots to check against pool size
  const eventDots = [...eventStr].filter(c => c === '.').length;
  if (eventDots > DATA.eventCards.length) {
    return `Event string: requests ${eventDots} random cards but only ${DATA.eventCards.length} event cards exist in the pool.`;
  }

  // Fear: total dots across all three tiers must not exceed pool size
  if (fearStr !== '') {
  let totalFearDots = 0;
  const fearPartsCheck = fearStr.split('/');
  for (const part of fearPartsCheck) {
    if (/^\d+$/.test(part)) {
      totalFearDots += parseInt(part, 10);
    } else {
      totalFearDots += [...part].filter(c => c === '.').length;
    }
  }
  if (totalFearDots > DATA.fearCards.length) {
    return `Fear string: requests ${totalFearDots} random fear cards total but only ${DATA.fearCards.length} fear cards exist in the pool.`;
  }
  }

  // Invader: count cards per stage and check against pool sizes
  const coastalCount = [...invaderStr].filter(c => c === 'C').length;
  const saltDepositsCount = [...invaderStr].filter(c => c === 't').length;
  if (coastalCount > 1) return `Invader string: 'C' (Coastal) may only appear once.`;
  if (saltDepositsCount > 1) return `Invader string: Salt Deposits ('t') may only appear once.`;
  if (coastalCount && saltDepositsCount) return `Invader string: Salt Deposits ('t') replaces Coastal ('C'); they may not both appear.`;
  const inv1Count = [...invaderStr].filter(c => c === '1').length;
  const inv2Count = [...invaderStr].filter(c => c === '2').length + coastalCount + saltDepositsCount;
  const inv3Count = [...invaderStr].filter(c => c === '3').length;
  if (inv1Count > DATA.invaderStages.I.length)   return `Invader string: requests ${inv1Count} Stage I cards but only ${DATA.invaderStages.I.length} exist.`;
  if (inv2Count > DATA.invaderStages.II.length)  return `Invader string: requests ${inv2Count} Stage II cards but only ${DATA.invaderStages.II.length} exist.`;
  if (inv3Count > DATA.invaderStages.III.length) return `Invader string: requests ${inv3Count} Stage III cards but only ${DATA.invaderStages.III.length} exist.`;

  return null; // all good
}

/**
 * Build the event deck from a setup string.
 * '.' = random card from main pool. Letter = special object by key.
 * After the string is consumed, the remaining pool is appended shuffled.
 */
function buildEventDeckFromString(str) {
  if (str === '') return shuffle(DATA.eventCards.slice());

  const pool = shuffle(DATA.eventCards.slice());
  const specials = DATA.specialObjects || {};
  const deck = [];

  for (const ch of str) {
    if (ch === '.') {
      deck.push(pool.shift());
    } else {
      const card = Object.assign({}, specials[ch], { _specialKey: ch });
      _pendingPeekCards.push(card);
      deck.push(card);
    }
  }
  // Append remaining pool cards
  return deck.concat(pool);
}

/**
 * Build the fear deck from a setup string.
 * String format: "<tier1>/<tier2>/<tier3>"
 * Each tier is either a plain integer (draw that many random cards)
 * or a mix of '.' (random card) and letter keys (special objects).
 * All random draws share a single shuffled pool so there are no duplicates.
 */
function buildFearDeckFromString(str) {
  const parts = str.split('/');
  const specials = DATA.specialObjects || {};
  const pool = shuffle(DATA.fearCards.slice());
  const result = [];

  parts.forEach((part, partIndex) => {
    if (/^\d+$/.test(part)) {
      const count = parseInt(part, 10);
      for (let i = 0; i < count; i++) result.push(pool.shift());
    } else {
      for (const ch of part) {
        if (ch === ".") {
          result.push(pool.shift());
        } else {
          const card = Object.assign({}, specials[ch], { _specialKey: ch });
          _pendingPeekCards.push(card);
          result.push(card);
        }
      }
    }
    // Insert divider sentinel after T1 and T2 sections
    if (partIndex < parts.length - 1) {
      result.push(makeFearDivider(partIndex + 1));
    }
  });
  return result;
}

/**
 * Build the invader deck from a setup string.
 * '1'/'2'/'3' = random card from that stage pool.
 * 'C' = the Coastal (II-C) card; removed from the stage II random pool.
 * 'T' = Salt Deposits (II-T), which also removes II-C from the stage II pool.
 * Any other letter = special object.
 */
function buildInvaderDeckFromString(str) {
  const specials = DATA.specialObjects || {};
  const hasCoastal = str.includes('C') || str.includes('T');

  // Build stage pools
  const pool1 = shuffle(DATA.invaderStages.I.slice());
  let pool2 = shuffle(DATA.invaderStages.II.slice());
  const coastal = pool2.find(c => c.id === 'II-C');
  if (hasCoastal) pool2 = pool2.filter(c => c.id !== 'II-C');
  const pool3 = shuffle(DATA.invaderStages.III.slice());

  const deck = [];
  for (const ch of str) {
    if      (ch === '1') deck.push(pool1.shift());
    else if (ch === '2') deck.push(pool2.shift());
    else if (ch === '3') deck.push(pool3.shift());
    else if (ch === 'C') {
      const card = Object.assign({}, coastal)
      _pendingPeekCards.push(card)
      deck.push(card);
    }
    else {
      const card = Object.assign({}, specials[ch], { _specialKey: ch });
      _pendingPeekCards.push(card);
      deck.push(card);
    }
  }
  // Remaining pool cards not used in the deck string form the unused pile.
  const unused = [...pool1, ...pool2, ...pool3];
  return { deck, unused };
}

function currentInvaderStage(){
  if(!state.invaderDeck.length && !state.currentExplore.length) return 'III';
  const next = state.currentExplore[0] || state.invaderDeck[0];
  if(!next) return 'III';
  return next.id.startsWith('III') ? 'III' : next.id.startsWith('II') ? 'II' : 'I';
}

/* ---------- persistence ---------- */
function saveState(){
  try{
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }catch(e){
    console.warn('Could not save game state', e);
  }
}
function loadState(){
  try{
    const raw = localStorage.getItem(STORAGE_KEY);
    if(!raw) return null;
    const parsed = JSON.parse(raw);
    if(parsed && !parsed.invaderUnused) parsed.invaderUnused = [];
    if(parsed && typeof parsed.invaderDeckExhausted !== 'boolean') parsed.invaderDeckExhausted = false;
    if(parsed && !Array.isArray(parsed.currentHighImmigration)) parsed.currentHighImmigration = [];
    if(parsed && typeof parsed.highImmigrationActive !== 'boolean') {
      parsed.highImmigrationActive = hasHighImmigrationRule(
        getAdversary(parsed.adversaryIndex),
        parsed.adversaryLevel || 0
      );
    }
    if(parsed && !Array.isArray(parsed.earnedFearTiers)) parsed.earnedFearTiers = [];
    if(parsed && parsed.earnedFearTiers.length < (parsed.earnedFearQueue || []).length) {
      parsed.earnedFearTiers.unshift(...Array((parsed.earnedFearQueue || []).length - parsed.earnedFearTiers.length).fill(null));
    }
    return parsed;
  }catch(e){
    return null;
  }
}
/* ---------- logging ---------- */

// Wraps any .escalate hex-clipped terrain element with an ink-colored
// background sibling, sized to match, so the hex outline traces the
// actual clipped shape (box-shadow/filter can't reliably do this).
function applyHexOutlines(container){
  if (!container) return;
  const els = container.querySelectorAll('.terrain-square.escalate, .terrain-rectangle.escalate');
  els.forEach(elx => {
    if (elx.parentElement && elx.parentElement.classList.contains('hex-outline-wrap')) return;
    const w = elx.offsetWidth, h = elx.offsetHeight;
    if (!w || !h) return;
    const wrap = document.createElement('span');
    wrap.className = 'hex-outline-wrap';
    wrap.style.width = w + 'px';
    wrap.style.height = h + 'px';
    wrap.style.verticalAlign = 'top';
    elx.parentNode.insertBefore(wrap, elx);
    const bg = document.createElement('div');
    bg.className = 'hex-outline-bg';
    wrap.appendChild(bg);
    wrap.appendChild(elx);
    elx.style.setProperty('position', 'absolute', 'important');
    elx.style.setProperty('margin', '0', 'important');
    elx.style.setProperty('top', '2px', 'important');
    elx.style.setProperty('left', '2px', 'important');
    elx.style.setProperty('width', (w - 4) + 'px', 'important');
    elx.style.setProperty('height', (h - 4) + 'px', 'important');
  });
}

function log(msg){
  state.log.unshift({ msg, round: state.roundNumber });
  if(state.log.length > 80) state.log.length = 80;
}

/* ====================================================================
   GAME ACTIONS
   ==================================================================== */

function showSetupExploreModal(card) {
  const display = el('setupExploreCardDisplay');
  if (!card) {
    display.innerHTML = '';
  } else {
    display.innerHTML = invaderCardSquareHtml(card);
  }
  el('setupExploreModalOverlay').classList.add('visible');
  applyHexOutlines(display);
}

function showAdversarySetupModal(adversary, level, setupRules, onDismiss){
  const overlay = el('setupAdversaryRulesOverlay');
  const box = el('setupAdversaryRulesBox');
  box.innerHTML = '';
  appendModalTitle(box, `${adversary.name} Setup Through Level ${level}`);
  setupRules.forEach(({ level: ruleLevel, text }) => {
    box.appendChild(createModalEffectRow({
      level: `LEVEL ${ruleLevel}`,
      levelColor: 'var(--accent)',
      text,
      emptyText: '(no setup rules)',
      textAsHTML: false
    }));
  });

  const finish = () => {
    overlay.classList.remove('visible');
    overlay.removeEventListener('click', dismissOnBackdrop);
    box.removeEventListener('click', finish);
    onDismiss();
  };
  const dismissOnBackdrop = (event) => {
    if(event.target === overlay) finish();
  };
  box.addEventListener('click', finish);
  overlay.addEventListener('click', dismissOnBackdrop);
  overlay.classList.add('visible');
}

function startNewGame(playerCount, useBlightCard, useEvents, adversaryIndex, adversaryLevel){
  const adversary = getAdversary(adversaryIndex);
  const lvlCfg = adversaryLevelConfig(adversaryIndex, adversaryLevel || 0);
  const effectiveEvent   = (lvlCfg.event   || '').trim();
  const effectiveFear    = (lvlCfg.fear    || '').trim();
  const effectiveInvader = (lvlCfg.invader || '').trim();

  const err = validateDeckStrings(effectiveEvent, effectiveFear, effectiveInvader);
  if (err) {
    alert('Deck setup error:\n\n' + err);
    return;
  }
  state = freshState(playerCount, useBlightCard, useEvents, adversaryIndex, adversaryLevel);
  applyPendingPeeks(state);

  if(useBlightCard && state.blightCardDeck.length){
    state.activeBlightCard = state.blightCardDeck.shift();
  }
  // Blight always starts at 1 + (2 × playerCount), regardless of blight card
  state.blightStart = 1 + (2 * playerCount);
  state.blightRemaining = state.blightStart;
  state.isBlighted = false;

  const levelKeys = Object.keys(adversary.levels || {});
  const lvlLabel = levelKeys.length > 1 ? ` level ${adversaryLevel || 0}` : '';
  log(`Game started — ${playerCount} player${playerCount>1?'s':''}, adversary: ${adversary.name}${lvlLabel}.`);

  const showInitialExplore = () => {
    // Pull initial setup explore card to showcase in transitional setup explore modal
    const setupCard = state.invaderDeck.shift();
    if (setupCard) {
      log(`Initial Explore revealed: ${describeCard(setupCard)}.`);
      showSetupExploreModal(setupCard);

      const setupModalOverlay = el('setupExploreModalOverlay');
      const handleDismiss = () => {
        setupModalOverlay.classList.remove('visible');
        setupModalOverlay.removeEventListener('click', handleDismiss);
        el('setupExploreModalBox').removeEventListener('click', handleDismiss);

        // Card is moved directly into build slot for round 1
        state.currentBuild = [setupCard];
        // Do not draw any card into the explore slot yet
        state.currentExplore = [];

        showGameScreen();
        saveState();
        renderAll();
      };

      setupModalOverlay.addEventListener('click', handleDismiss);
      el('setupExploreModalBox').addEventListener('click', (e) => {
        e.stopPropagation();
        handleDismiss();
      });
    } else {
      state.currentBuild = [];
      state.currentExplore = [];
      showGameScreen();
      saveState();
      renderAll();
    }
  };

  const setupRules = adversaryLevelRules(adversary, adversaryLevel || 0, 'setup_rules');
  if(setupRules.length){
    showAdversarySetupModal(adversary, adversaryLevel || 0, setupRules, showInitialExplore);
  } else {
    showInitialExplore();
  }
}

function revealExploreCard() {
  if (!state.currentExplore.length) {
    const card = state.invaderDeck.shift();
    if (!card) {
      if(!state.invaderDeckExhausted){
        state.invaderDeckExhausted = true;
        log('Invader deck is empty — Invaders win (deck exhausted).');
      }
      saveState();
      renderAll();
      return;
    }
    if (card.reminder) {
      log(`Reminder drawn: ${card.label || card.text || 'Reminder'}.`);
      openReminderModal(card, () => {
        revealExploreCard();
      });
      return;
    }
    state.currentExplore = [card];
    log(`Explore revealed: ${describeCard(card)}.`);
    if (card.escalate && state.adversaryIndex !== 0) {
      openEscalationModal();
    }
  }
}

function advancePhase(){
  const phase = PHASES[state.phaseIndex];

  switch(phase.key){
    case 'blight':
      // Blight phase: tap to acknowledge/complete (effect already shown on entry)
      completeCurrentPhase();
      break;

    case 'event':
      // Event phase: if events are off, tap advances. If events are on,
      // the modal shown on entry handles completion via advanceEventModal.
      if(!state.useEvents){
        completeCurrentPhase();
      } else {
        if(state.eventResolved){
          completeCurrentPhase();
        } else if(!el('eventModalOverlay').classList.contains('visible') && state.currentEvent){
          openEventModal(state.currentEvent, true);
        }
      }
      break;

    case 'fear':
      // Fear phase: tap to resolve queued cards (triggered on entry)
      checkFearThreshold();
      break;

    case 'invader':
      // Phase bar and invader panel both step through Ravage/Build/Explore
      advanceInvaderSubPhase();
      break;

    case 'end':
      // Tapping stepper during end phase completes the round
      completeCurrentPhase();
      break;
  }
}

// Called when we arrive at a new phase — fires phase entry effects.
function enterPhase(phaseKey){
  switch(phaseKey){
    case 'blight':
      resolveBlightStep();
      break;

    case 'event':
      if(state.useEvents){
        drawEvent();
        // modal close will call completeCurrentPhase
      }
      // If no events, nothing to do — stepper tap will advance
      break;

    case 'fear':
      // If fear cards are queued, open the modal immediately on entry.
      // Otherwise nothing to do — stepper tap will advance.
      if(state.earnedFearQueue.length){
        openNextFearCardInQueue();
      }
      break;

    case 'invader':
      // Start at High Immigration when its slot is active; otherwise start at Ravage.
      state.invaderSubPhase = invaderSubPhases()[0];
      saveState();
      renderAll();
      break;

    case 'end':
      // Nothing to do on entry — stepper tap will advance
      break;
  }
}

function advanceInvaderSubPhase(){
  // Only active when invader phase is current and a sub-phase is set
  if(PHASES[state.phaseIndex].key !== 'invader') return;
  if(!state.invaderSubPhase) return;

  switch(state.invaderSubPhase){
    case 'highImmigration':
      resolveHighImmigrationStep();
      break;
    case 'ravage':
      resolveRavageStep();
      break;
    case 'build':
      resolveBuildStep();
      break;
    case 'explore':
      resolveExploreStep();
      break;
  }
}

function completeCurrentPhase(){
  const phase = PHASES[state.phaseIndex];

  // Handle invader sub-phase progression internally
  if(phase.key === 'invader'){
    const subPhases = invaderSubPhases();
    const subIdx = subPhases.indexOf(state.invaderSubPhase);
    if(subIdx < subPhases.length - 1){
      // Advance to next sub-phase
      state.invaderSubPhase = subPhases[subIdx + 1];
      if (state.invaderSubPhase === 'explore') {
        revealExploreCard();
      }
      saveState();
      renderAll();
      return;
    } else {
      // All sub-phases done — mark invader complete, move to end phase
      state.phaseComplete[phase.key] = true;
      state.invaderSubPhase = null;
      state.phaseIndex++;
      saveState();
      renderAll();
      enterPhase(PHASES[state.phaseIndex].key);
      return;
    }
  }

  state.phaseComplete[phase.key] = true;

  if(state.phaseIndex < PHASES.length - 1){
    state.phaseIndex++;
    saveState();
    renderAll();
    enterPhase(PHASES[state.phaseIndex].key);
  } else {
    // round complete (or pre-game neutral → round 1), start next round
    Object.keys(state.phaseComplete).forEach(k => state.phaseComplete[k] = false);
    state.phaseIndex = 0;
    state.invaderSubPhase = null;
    if(state.preGame){
      state.preGame = false;
      log(`— Round ${state.roundNumber} begins —`);
    } else {
      state.roundNumber++;
      log(`— Round ${state.roundNumber} begins —`);
    }
    saveState();
    renderAll();
    enterPhase(PHASES[state.phaseIndex].key);
  }
}

function drawEvent(){
  if(!state.eventDeck.length){
    if(state.eventDiscard.length){
      state.eventDeck = shuffle(state.eventDiscard.splice(0));
      log('Event discard reshuffled into a new event deck.');
    } else {
      log('No event cards available.');
      completeCurrentPhase();
      return;
    }
  }
  const card = state.eventDeck.shift();
  state.currentEvent = card;
  state.eventResolved = false;

  if(card.reminder){
    log(`Event reminder drawn: ${card.label || card.text || 'Reminder'}.`);
    saveState();
    renderAll();
    openReminderModal(card, () => {
      // Replace with next real card from deck
      drawEvent();
    });
    return;
  }

  if (state.roundNumber > 1) {
    log(`Event drawn: "${cardDisplayName(card, true)}".`);
    saveState();
    openEventModal(card);
  } else {
    log(`Event drawn: "${cardDisplayName(card, true)}" (skipped on round 1).`);
    state.eventResolved = true;
    saveState();
    state.eventDiscard.push(card);
    el('eventModalOverlay').classList.remove('visible');
    state.eventResolved = true;
    saveState();
    renderAll();
  }
}

function resolveBlightStep(){
  if(state.useBlightCard && state.activeBlightCard && state.activeBlightCard.flipped && state.activeBlightCard.ongoing){
    log(`Blight Card active: "${cardDisplayName(state.activeBlightCard, true)}" (resolve printed effect).`);
    openBlightModal(state.activeBlightCard, state.activeBlightCard.ongoing);
  } else {
    if (state.useBlightCard && state.activeBlightCard) {
      if (!state.activeBlightCard.flipped) {
        log(`Blight Phase: Blight card hasn't flipped yet. Skipping ongoing effect.`);
      } else {
        log(`Blight Phase: Blight card "${cardDisplayName(state.activeBlightCard, true)}" is not ongoing. Skipping.`);
      }
    } else {
      log('Blight: static track, no card effect this round.');
    }
    saveState();
    renderAll();
  }
}

function resolveRavageStep(){
  // The card(s) in the Ravage space were placed there by last round's Explore
  // step (or by initial setup) and just sit there until the player
  // resolves them. Nothing shifts here — that happens at Explore, below.
  if(state.currentRavage && state.currentRavage.length){
    state.currentRavage.forEach(card => log(`Ravage resolves in: ${describeCard(card)}.`));
  } else {
    log('Ravage: no card in the Ravage space.');
  }
  completeCurrentPhase();
}

function resolveHighImmigrationStep(){
  if(state.currentHighImmigration && state.currentHighImmigration.length){
    state.currentHighImmigration.forEach(card => log(`High Immigration Build resolves in: ${describeCard(card)}.`));
  } else {
    log('High Immigration Build: no card in the extra Build space.');
  }
  completeCurrentPhase();
}

function fearThreshold(){
  const base = FEAR_PER_PLAYER * state.playerCount;
  const adjust = state.fearThresholdAdjust || 0;
  return Math.max(1, base + adjust);
}

function checkFearThreshold(){
  // Cards are now earned immediately when fear is added (adjustFear).
  // The Fear phase just resolves whatever is queued.
  if(state.earnedFearQueue.length){
    saveState();
    openNextFearCardInQueue();
    return;
  }
  completeCurrentPhase();
}

function openNextFearCardInQueue(){
  if(!state.earnedFearQueue.length){
    completeCurrentPhase();
    return;
  }
  const card = state.earnedFearQueue[0];
  log(`Fear card earned: "${cardDisplayName(card, true)}" (Terror Level ${state.terrorLevel} effect).`);
  openFearModal(card);
}

function resolveBuildStep(){
  // The card(s) in the Build space were placed there last round's Explore step.
  // They just resolve in place; they do not move yet.
  if(state.currentBuild && state.currentBuild.length){
    state.currentBuild.forEach(card => log(`Build resolves in: ${describeCard(card)}.`));
  } else {
    log('Build: no card in the Build space.');
  }
  completeCurrentPhase();
}

function resolveExploreStep(){
  // The card sitting in Explore now becomes next round's Build card(s),
  // the card(s) sitting in Build now become next round's Ravage card(s),
  // and old Ravage cards advance through High Immigration when active, except
  // Salt Deposits which stays in Ravage.
  // Ravage/Build/Explore can each hold multiple cards (e.g. an effect held a
  // card back from advancing), in which case all cards in a slot advance together.
  const retainedRavage = (state.currentRavage || []).filter(isSaltDepositsCard);
  const advancingRavage = (state.currentRavage || []).filter(card => !isSaltDepositsCard(card));

  if(state.highImmigrationActive){
    const closesAtLevelThree = state.adversaryLevel === 3 && advancingRavage.some(isStageTwoInvaderCard);
    (state.currentHighImmigration || []).forEach(card => state.invaderDiscard.push(card));
    if(closesAtLevelThree){
      advancingRavage.forEach(card => state.invaderDiscard.push(card));
      const triggeringCard = advancingRavage.find(isStageTwoInvaderCard);
      log(`High Immigration is removed as ${describeCard(triggeringCard)} enters; cards in the extra Build space are discarded.`);
      state.currentHighImmigration = [];
      state.highImmigrationActive = false;
    } else {
      state.currentHighImmigration = advancingRavage;
    }
  } else {
    advancingRavage.forEach(card => state.invaderDiscard.push(card));
  }

  state.currentRavage = retainedRavage.concat(state.currentBuild || []);
  state.currentBuild = state.currentExplore || [];
  state.currentExplore = [];

  recomputeTerrorLevel();

  completeCurrentPhase();
}

// Return the terror tier (1, 2, or 3) that a card currently sits in within fearDeck,
// based on divider positions. Cards before divider(tier:1) are T1, etc.
function fearTierOfIndex(deckIndex) {
  let tier = 1;
  for (let i = 0; i < deckIndex; i++) {
    if (state.fearDeck[i] && state.fearDeck[i].divider) tier = state.fearDeck[i].tier + 1;
  }
  return tier;
}

function insertFearCardAtTierStart(card, tier) {
  let insertIndex = 0;
  for (let i = 0; i < state.fearDeck.length; i++) {
    const item = state.fearDeck[i];
    if (item.divider && item.tier < tier) insertIndex = i + 1;
  }
  state.fearDeck.splice(insertIndex, 0, card);
}

// Count non-divider cards in each tier section of fearDeck.
// Returns [t1count, t2count, t3count].
function fearDeckTierCounts() {
  const counts = [0, 0, 0];
  let tier = 1;
  for (const item of state.fearDeck) {
    if (item.divider) { tier = item.tier + 1; }
    else              { counts[tier - 1]++; }
  }
  return counts;
}

function recomputeTerrorLevel(){
  // Terror level is determined by which tier section still has cards.
  // The first divider not yet passed (i.e., still in the deck) marks the
  // boundary to the next level. If no cards remain before divider(tier:1),
  // terror level advances.
  const counts = fearDeckTierCounts();
  if (counts[0] > 0) {
    state.terrorLevel = 1;
  } else if (counts[1] > 0) {
    state.terrorLevel = 2;
  } else {
    state.terrorLevel = 3;
  }
}

function describeCard(card){
  if(!card) return '—';
  if(isSaltDepositsCard(card)) return `${card.id} (Salt Deposits)`;
  const t = Array.isArray(card.terrain) ? card.terrain.join('+') : card.terrain;
  return `${card.id} (${t})`;
}

/* ---------- manual adjusters ---------- */
function adjustFear(delta){
  const threshold = fearThreshold();
  if(delta > 0){
    state.fearCount += delta;
    let earned = false;
    let hitReminder = false;
    while(state.fearCount >= threshold && state.fearDeck.length){
      state.fearCount -= threshold;
      // Skip past any leading dividers to find the next real card,
      // but do NOT remove the dividers — they must stay in the deck
      // so recomputeTerrorLevel() can find tier boundaries.
      let cardIndex = 0;
      while(cardIndex < state.fearDeck.length && state.fearDeck[cardIndex].divider) {
        cardIndex++;
      }
      if(cardIndex >= state.fearDeck.length) break;
      const cardTier = fearTierOfIndex(cardIndex);
      const card = state.fearDeck.splice(cardIndex, 1)[0];
      if(card.reminder){
        state.fearCount += threshold;
        hitReminder = true;
        log(`Fear reminder: ${card.label || card.text || 'Reminder'}.`);
        saveState();
        renderAll();
        openReminderModal(card, () => {
          saveState();
          renderAll();
        });
        break;
      }
      state.earnedFearQueue.push(card);
      state.earnedFearTiers.push(cardTier);
      earned = true;
      recomputeTerrorLevel();
    }
    if(earned){
      log(`Fear threshold crossed — ${state.earnedFearQueue.length} card(s) earned (resolve at Fear phase).`);
    } else if(!hitReminder){
      log(`Fear +${delta} (${state.fearCount}/${threshold}).`);
    }
  } else {
    // Untap: if count > 0, decrement it; if already 0, undo the last earned card
    if(state.fearCount > 0){
      state.fearCount = Math.max(0, state.fearCount + delta);
      log(`Fear −1 (${state.fearCount}/${threshold}).`);
    } else if(state.earnedFearQueue.length > 0){
      const card = state.earnedFearQueue.pop();
      const recordedTier = state.earnedFearTiers.pop();
      const cardTier = [1, 2, 3].includes(recordedTier) ? recordedTier : state.terrorLevel;
      insertFearCardAtTierStart(card, cardTier);
      state.fearCount = threshold - 1;
      recomputeTerrorLevel();
      log(`Fear card returned to deck (${state.fearCount}/${threshold}).`);
    }
  }
  saveState();
  renderAll();
}
function adjustBlight(delta){
  const prev = state.blightRemaining;
  state.blightRemaining = Math.max(0, state.blightRemaining + delta);
  if(delta < 0){
    log(`Blight placed (${state.blightRemaining}/${state.blightStart} remaining).`);
  } else {
    log(`Blight returned (${state.blightRemaining}/${state.blightStart} remaining).`);
  }
  if(prev > 0 && state.blightRemaining === 0){
    handleBlightDepleted();
  }
  saveState();
  renderAll();
}

function handleBlightDepleted(){
  // Loss conditions: already blighted, or healthy with no blight card module
  if(state.isBlighted || !state.useBlightCard){
    log('Blight pool depleted — Invaders win.');
    saveState();
    renderAll();
    return;
  }

  // Otherwise, the island is healthy/still healthy and blight cards are enabled:
  if(state.activeBlightCard){
    if(!state.activeBlightCard.flipped){
      // First flip of the current card
      while(state.activeBlightCard.perPlayer == 2 && state.playerCount == 1) {
        state.activeBlightCard = state.blightCardDeck.shift();
      }
      state.activeBlightCard.flipped = true;
      state.isBlighted = state.activeBlightCard.blighted;

      const statusText = state.isBlighted ? "Blighted" : "still Healthy";
      log(`Blight pool depleted — new Blight Card revealed: "${cardDisplayName(state.activeBlightCard, true)}" (island is ${statusText}!).`);
      openBlightModal(state.activeBlightCard);
    } else {
      // Current card was already flipped (but left us healthy). Draw a new one and flip it immediately.
      const next = state.blightCardDeck.shift();
      next.flipped = true;
      state.activeBlightCard = next;
      state.isBlighted = next.blighted;

      const statusText = state.isBlighted ? "Blighted" : "still Healthy";
      log(`Blight pool depleted again — another Blight Card revealed and flipped: "${cardDisplayName(next, true)}" (island is ${statusText}!).`);
      openBlightModal(next);
    }

    // Reset the pool
    state.blightStart = state.activeBlightCard.perPlayer * state.playerCount;
    state.blightRemaining = state.blightStart;
  }

  saveState();
  renderAll();
}

/* ====================================================================
   RENDERING
   ==================================================================== */

function el(id){ return document.getElementById(id); }

function renderAll(){
  if(!state) return;
  renderLossBanner();
  renderStepper();
  renderInvaderBoard();
  renderFear();
  renderBlight();
  renderLog();
  renderAdversaryLossPanel();
  renderAdversaryRulesPanel();
}

function renderLossBanner(){
  const banner = el('lossBanner');
  const text = el('lossBannerText');
  // Loss by blight:
  // - No blight card: lose the first time pool hits 0
  // - With blight card: become Blighted when pool first hits 0 (and cards remain);
  //   lose if pool hits 0 again while already Blighted
  const blightLoss = state.blightRemaining <= 0 && (
    !state.useBlightCard ||
    state.isBlighted
  );
  if(state.invaderDeckExhausted){
    banner.style.display = 'block';
    text.textContent = 'Invader deck exhausted — Invaders win.';
  } else if(blightLoss){
    banner.style.display = 'block';
    text.textContent = state.isBlighted
      ? 'Blight pool depleted while already Blighted — Invaders win.'
      : 'Blight pool depleted with no Blight Card — Invaders win.';
  } else {
    banner.style.display = 'none';
  }
}

function renderStepper(){
  const stepper = el('stepper');
  stepper.innerHTML = '';
  const isEndPhase = PHASES[state.phaseIndex].key === 'end';
  PHASES.forEach((p, i) => {
    if(p.key === 'end') return; // Don't render end phase as a stepper dot
    const div = document.createElement('div');
    let cls = 'step';
    if(!isEndPhase && state.phaseComplete[p.key]) cls += ' done';
    // During end phase, no step is highlighted (neutral)
    if(!isEndPhase && i === state.phaseIndex) cls += ' current';
    div.className = cls;
    // the Event deck only exists when the Events module is on
    const viewerOff = (p.key === 'event' && !state.useEvents) ? ' disabled' : '';
    div.innerHTML = `<div class="step-connector"></div>` +
      `<div class="step-marker" role="img" aria-label="${p.label}" title="${p.label}"><span class="ico ${p.icon}"></span></div>` +
      `<button class="btn-ghost phase-viewer-btn" data-phase="${p.key}" title="${p.viewer}" aria-label="${p.viewer}"${viewerOff}><span class="ico ico-cards" aria-hidden="true"></span></button>`;
    div.id = `step-${p.label.toLowerCase()}`;
    stepper.appendChild(div);
  });
}

function renderInvaderBoard(){
  const highImmigrationSlot = document.querySelector('.invader-slot.highImmigration');
  highImmigrationSlot.hidden = !state.highImmigrationActive;
  el('invaderPanel').classList.toggle('has-high-immigration', state.highImmigrationActive);
  renderActionSlot('highImmigrationSlot', state.currentHighImmigration || []);
  renderActionSlot('ravageSlot', state.currentRavage);
  renderActionSlot('buildSlot', state.currentBuild);
  renderActionSlot('exploreSlot', state.currentExplore);

  // Sub-phase slot highlighting
  const isInvaderPhase = PHASES[state.phaseIndex].key === 'invader';
  const subPhase = state.invaderSubPhase;
  const subOrder = invaderSubPhases();
  ['highImmigration', 'ravage', 'build', 'explore'].forEach(slot => {
    const slotEl = document.querySelector(`.invader-slot.${slot}`);
    if(!slotEl) return;
    // same state classes as the phase stepper: current / done
    slotEl.classList.remove('current', 'done');
    if(isInvaderPhase && subPhase){
      const slotIdx = subOrder.indexOf(slot);
      const activeIdx = subOrder.indexOf(subPhase);
      if(slotIdx === activeIdx) slotEl.classList.add('current');
      else if(slotIdx < activeIdx) slotEl.classList.add('done');
    }
  });

  // Invader panel active border
  const panel = el('invaderPanel');
  panel.classList.toggle('invader-panel-active', isInvaderPhase && !!subPhase);

  renderInvaderPipTracks();
}

const TERRAIN_COLORS = {
  J: 'var(--terrain-J)',
  M: 'var(--terrain-M)',
  S: 'var(--terrain-S)',
  W: 'var(--terrain-W)',
  C: 'var(--terrain-C)',
  T: 'var(--terrain-T)'
};

// Builds a face-up (discard-style) pip for an invader card: terrain colored,
// split for dual-terrain cards, hexagon clip for escalate cards.
function makeInvaderFaceUpPip(card){
  const terrains = Array.isArray(card.terrain) ? card.terrain : [card.terrain];
  const pip = document.createElement('div');
  pip.className = 'inv-pip inv-pip-discard' + (card.escalate ? ' escalate' : '');

  if(terrains.length > 1){
    pip.classList.add('split');
    pip.style.display = 'flex';
    pip.style.flexDirection = 'row';
    terrains.forEach(t => {
      const half = document.createElement('div');
      half.className = 'inv-pip-split-half';
      half.style.background = TERRAIN_COLORS[t] || 'var(--ink-faint)';
      pip.appendChild(half);
    });
  } else {
    pip.style.background = TERRAIN_COLORS[terrains[0]] || 'var(--ink-faint)';
  }

  return pip;
}

function renderInvaderPipTracks(){
  // --- Deck track (right side): face-down cards, uniform dark, stage label only ---
  // Cards that are known (placed at a known setup spot) or have been peeked
  // in the deck viewer render exactly as they would in the discard pile.
  const PIP_STAGE_LABELS = { I: '·', II: '··', III: '<b>∴</b>' };
  const deckTrack = el('invaderDeckTrack');
  deckTrack.innerHTML = '';

  state.invaderDeck.forEach(card => {
    if(card.reminder){
      const pip = document.createElement('div');
      pip.className = 'inv-pip-reminder';
      deckTrack.appendChild(pip);
      return;
    }
    if(card.known || dvIsPeeked(card)){
      deckTrack.appendChild(makeInvaderFaceUpPip(card));
      return;
    }
    const stage = card.id.split('-')[0];
    const pip = document.createElement('div');
    pip.className = 'inv-pip inv-pip-deck';
    // No terrain color — face-down
    const lbl = document.createElement('span');
    lbl.className = 'inv-pip-stage';
    lbl.innerHTML = PIP_STAGE_LABELS[stage];
    pip.appendChild(lbl);
    deckTrack.appendChild(pip);
  });

  // --- Discard track (left side): face-up, terrain color, escalate = hexagon ---
  const discardTrack = el('invaderDiscardTrack');
  discardTrack.innerHTML = '';

  // Most recently discarded at top
  const discardReversed = state.invaderDiscard.slice().reverse();
  discardReversed.forEach(card => {
    discardTrack.appendChild(makeInvaderFaceUpPip(card));
  });
}

function renderActionSlot(slotId, cards){
  const slot = el(slotId);
  const list = Array.isArray(cards) ? cards : (cards ? [cards] : []);
  if(!list.length){
    slot.innerHTML = `<div class="terrain-square empty slot-empty"></div>`;
    return;
  }
  if(list.length === 1){
    slot.innerHTML = invaderCardSquareHtml(list[0], slotId);
    applyHexOutlines(slot);
    return;
  }
  // Multiple cards: stack them offset mostly downward (so the terrain
  // letter of each card stays legible) with a small rightward nudge,
  // plus a count badge.
  // Offsets live in CSS (.slot-stack / .slot-stack-item) so landscape can
  // fan the stack sideways instead of downwards.
  let html = `<div class="slot-stack" style="--n:${list.length};">`;
  list.forEach((card, i) => {
    html += `<div class="slot-stack-item" style="--i:${i};">${invaderCardSquareHtml(card, slotId)}</div>`;
  });
  slot.innerHTML = html;
  applyHexOutlines(slot);
}

// Renders a single invader card as terrain-square/terrain-rectangle markup (no wrapper positioning).
function invaderCardSquareHtml(card, slotId){
  if(isSaltDepositsCard(card)){
    const ravageLabel = slotId === 'ravageSlot' ? '3+' : '2-';
    return `<div class="terrain-square salt-deposits slot-sq-content" aria-label="Salt Deposits ${ravageLabel}">
      <span class="icon salt-deposits-icon" aria-hidden="true">bomb</span>
      <span class="salt-deposits-label">${ravageLabel}</span>
    </div>`;
  }
  const terrains = Array.isArray(card.terrain) ? card.terrain : [card.terrain];
  const stage = card.id.split('-')[0];
  if (terrains.length > 1) {
    return `<div class="terrain-rectangle${card.escalate ? ' escalate' : ''} slot-rect">
      <div class="terrain-half terrain-${terrains[0]} slot-half">
        <span class="slot-text-lg">${terrains[0]}</span>
      </div>
      <div class="terrain-half terrain-${terrains[1]} slot-half slot-half-right">
        <span class="slot-text-lg">${terrains[1]}</span>
      </div>
    </div>`;
  }
  const cls = `terrain-square terrain-${terrains[0]}${card.escalate ? ' escalate' : ''} slot-sq-content`;
  return `<div class="${cls}">
      <span class="slot-text-lg">${terrains[0]}</span>
    </div>`;
}

function setCounter(id, value){
  const node = el(id);
  const next = String(value);
  const changed = node.textContent !== next;
  node.textContent = next;
  if(changed){
    node.classList.remove('bump');
    void node.offsetWidth; // restart the animation
    node.classList.add('bump');
  }
}

function renderFear(){
  const threshold = fearThreshold();
  setCounter('fearPoolNum', state.fearCount);
  el('terrorLevelStat').textContent = `Terror ${['','I','II','III'][state.terrorLevel]}`;
  el('fpcThresh').textContent = threshold;

  // Scope the terror-level color to the fear widget only
  const widget = el('fearWidget');
  widget.style.setProperty('--fear-accent', FEAR_ACCENT_COLORS[state.terrorLevel] || FEAR_ACCENT_COLORS[1]);

  // Numeric count of cards remaining per terror tier, derived from divider
  // positions in fearDeck.
  const tierArrays = [[], [], []];
  let curTier = 0;
  for (const item of state.fearDeck) {
    if (item.divider) { curTier = item.tier; } // divider.tier=1 means "T1 ends here"
    else              { tierArrays[curTier < 3 ? curTier : 2].push(item); }
  }
  const activeTierIdx = tierArrays.findIndex(a => a.length > 0);
  const numEls = [el('ftcNum1'), el('ftcNum2'), el('ftcNum3')];
  numEls.forEach((numEl, i) => {
    numEl.textContent = tierArrays[i].filter(c => !c.divider).length;
    numEl.classList.toggle('ftc-current', i === (activeTierIdx === -1 ? 2 : activeTierIdx));
  });

  // Earned fear cards indicator (left side of widget)
  el('fpcEarnedNum').textContent = state.earnedFearQueue.length;

  // Highlight the fear panel if it's the fear phase
  const isFearPhase = PHASES[state.phaseIndex].key === 'fear';
  el('fearPanel').classList.toggle('invader-panel-active', isFearPhase);
}

function renderBlight(){
  const isBlighted = state.isBlighted;
  const accentColor = isBlighted ? 'var(--blight-blighted)' : 'var(--blight-healthy)';
  const statusText = isBlighted ? 'Blighted' : 'Healthy';

  const widget = el('blightWidget');
  widget.style.setProperty('--blight-accent', isBlighted ? 'var(--blight-blighted)' : 'var(--blight-healthy)');

  setCounter('bpcNum', state.blightRemaining);
  el('bpcTotal').textContent = state.blightStart;
  el('bpcStatus').textContent = statusText;
  el('bpcStatus').style.color = accentColor;

  // Highlight the blight panel if it's the blight phase
  const isBlightPhase = PHASES[state.phaseIndex].key === 'blight';
  el('blightPanel').classList.toggle('invader-panel-active', isBlightPhase);
}

function wireLogToggle(){
  // Now opens the log modal instead of toggling inline
  el('openLogBtn').addEventListener('click', () => {
    renderLog();
    el('logModalOverlay').classList.add('visible');
  });
  el('logModalClose').addEventListener('click', () => {
    el('logModalOverlay').classList.remove('visible');
  });
  el('logModalOverlay').addEventListener('click', (e) => {
    if(e.target === e.currentTarget) e.currentTarget.classList.remove('visible');
  });
}

function renderLog(){
  const list = el('logList');
  if(!state.log.length){
    list.innerHTML = `<div class="log-entry">No actions yet.</div>`;
    return;
  }
  list.innerHTML = state.log.map((entry, i) =>
    `<div class="log-entry${i<3 ? ' recent' : ''}">R${entry.round} — ${entry.msg}</div>`
  ).join('');
}

function renderAdversaryLossPanel(){
  const adversary = getAdversary(state.adversaryIndex);
  const panel = el('adversaryLossPanel');
  const text = el('adversaryLossText');
  const condition = adversary.loss_condition || '';
  const isWideRulesAdversary = adversary.wide_rules === true;
  if(condition && !hasWideAdversaryRules(adversary) && !isWideRulesAdversary){
    panel.style.display = 'block';
    text.innerHTML = condition;
  } else {
    panel.style.display = 'none';
  }
}

function renderAdversaryRulesPanel(){
  const adversary = getAdversary(state.adversaryIndex);
  const panel = el('adversaryRules');
  const modalContent = el('adversaryRulesModalContent');
  const invaderPanel = el('invaderPanel');
  const showInline = hasWideAdversaryRules(adversary);
  const showButton = !showInline && hasAdversaryRules(adversary);
  panel.hidden = !showInline;
  el('adversaryRulesBtn').hidden = !showButton;
  el('invaderRow').classList.toggle('has-adversary-rules-button', showButton);
  invaderPanel.classList.toggle('has-adversary-rules', showInline);
  el('gameScreen').classList.toggle('has-adversary-rules', showInline);
  panel.innerHTML = '';
  modalContent.innerHTML = '';
  if(showInline){
    renderAdversaryRulesContent(panel, adversary);
  } else if(showButton){
    renderAdversaryRulesContent(modalContent, adversary);
  }
}

function renderAdversaryRulesContent(panel, adversary){
  const title = document.createElement('h3');
  title.className = 'adversary-rules-title';
  title.textContent = `${adversary.name} Level ${state.adversaryLevel || 0}`;
  panel.appendChild(title);

  const addRule = (container, label, ruleTexts, kind, iconName) => {
    const texts = adversaryRuleTexts(ruleTexts);
    if(!texts.length) return;
    const row = document.createElement('div');
    row.className = 'adv-rule-row';
    const level = document.createElement('div');
    level.className = `adv-rule-level ${kind || ''}`.trim();
    if(iconName){
      const icon = document.createElement('span');
      icon.className = 'icon';
      icon.setAttribute('aria-hidden', 'true');
      icon.textContent = iconName;
      level.append(icon, document.createTextNode(' '));
    }
    level.appendChild(document.createTextNode(label));
    row.appendChild(level);
    texts.forEach(text => {
      const ruleText = document.createElement('div');
      ruleText.className = 'adv-rule-text';
      ruleText.textContent = text;
      row.appendChild(ruleText);
    });
    container.appendChild(row);
  };

  const pinnedRules = document.createElement('div');
  pinnedRules.className = 'adversary-rules-pinned';
  addRule(pinnedRules, 'ESCALATION', adversary.escalate, 'escalation', 'hexagon');
  addRule(pinnedRules, 'LOSS', adversary.loss_condition, 'loss', 'warning');
  panel.appendChild(pinnedRules);

  const list = document.createElement('div');
  list.className = 'adversary-rules-list';
  Object.keys(adversary.levels || {})
    .map(Number)
    .filter(level => level > 0 && level <= state.adversaryLevel)
    .sort((a, b) => a - b)
    .forEach(level => addRule(list, `LEVEL ${level}`, adversary.levels[level].gameplay_rules, 'level'));
  panel.appendChild(list);
}

/* ====================================================================
   MODALS
   ==================================================================== */

function appendModalTitle(box, title, color){
  if(!title) return;
  const header = document.createElement('div');
  header.className = 'fc-modal-title';
  header.textContent = title;
  if(color) header.style.color = color;
  box.appendChild(header);
}

function createModalLabel(text, className, color, useHTML = false){
  const label = document.createElement('div');
  label.className = className;
  if(color) label.style.color = color;
  label[useHTML ? 'innerHTML' : 'textContent'] = text;
  return label;
}

function createModalEffectText(text, emptyText, useHTML = true){
  const effect = document.createElement('div');
  effect.className = 'fc-effect-text';
  effect[useHTML ? 'innerHTML' : 'textContent'] = text || emptyText;
  if(!text) effect.classList.add('empty');
  return effect;
}

function createModalEffectRow({
  level, title, text, emptyText, levelColor, titleColor,
  levelAsHTML = false, titleAsHTML = false, textAsHTML = true, active = true
}){
  const row = document.createElement('div');
  row.className = 'fc-effect-row' + (active ? ' is-active' : '');
  if(level !== undefined) row.appendChild(createModalLabel(level, 'fc-effect-level', levelColor, levelAsHTML));
  if(title !== undefined) row.appendChild(createModalLabel(title, 'fc-effect-title', titleColor, titleAsHTML));
  row.appendChild(createModalEffectText(text, emptyText, textAsHTML));
  return row;
}

function openFearModal(card){
  const box = el('fearModalBox');
  box.innerHTML = '';

  appendModalTitle(box, card.title);
  const level = ['I', 'II', 'III'][state.terrorLevel - 1];
  const effect = card.effects[state.terrorLevel];
  box.appendChild(createModalEffectRow({
    level,
    levelColor: 'var(--accent)',
    text: effect,
    emptyText: '(no effect text)',
    textAsHTML: false
  }));

  const dots = document.createElement('div');
  dots.className = 'fc-modal-dots';
  state.earnedFearQueue.forEach((_, i) => {
      const dot = document.createElement('div');
      dot.className = 'fc-modal-dot' + (i === 0 ? ' is-current' : '');
      dots.appendChild(dot);
  });
  box.appendChild(dots);

  el('fearModalOverlay').classList.add('visible');
}

function advanceFearModal(){
  const card = state.earnedFearQueue.shift();
  if(card) {
    state.fearDiscard.push(card);
    state.earnedFearTiers.shift();
  }
  recomputeTerrorLevel();
  saveState();
  renderAll();
  if(state.earnedFearQueue.length){
    openNextFearCardInQueue();
  } else {
    el('fearModalOverlay').classList.remove('visible');
  }
}

// Given an event card in the new shape ({ title, main: [type, {opts}], ...otherKeys }),
// return the main-effect option(s) that are relevant right now.
// Blight/Invader/Terror each resolve to exactly one option (based on current game
// state); Choice always returns both options so they can be shown together.
// Each returned item is { title, text }.
function eventCardMainRows(card){
  const [type, opts] = card.main;
  if (type === 'Blight') {
    const key = state.isBlighted ? 'Blighted' : 'Healthy';
    return [{ title: key, text: opts[key] }];
  }
  if (type === 'Invader') {
    const stage = currentInvaderStage(); // 'I' | 'II' | 'III'
    const num = { I: 1, II: 2, III: 3 }[stage];
    return [{ title: 'Stage ' + stage, text: opts[num] }];
  }
  if (type === 'Terror') {
    const roman = ['', 'I', 'II', 'III'];
    const lvl = state.terrorLevel;
    return [{ title: 'Terror ' + roman[lvl], text: opts[lvl] }];
  }
  if (type === 'Choice') {
    return Object.keys(opts).map(name => ({ title: name, text: opts[name] }));
  }
  return [];
}

// Keys on the card other than 'title', 'main', and 'id' — each is a single
// effect string (e.g. 'Dahan', 'Beasts') rendered as its own unlabeled row.
function eventCardNonMainKeys(card){
  return Object.keys(card).filter(k => k !== 'title' && k !== 'main' && k !== 'id' && typeof card[k] === 'string');
}

let eventModalPartIndex = 0;
function openEventModal(card, keepIndex = false){
  if (!keepIndex) {
    eventModalPartIndex = 0;
  }
  renderEventModalParts(card);
  el('eventModalOverlay').classList.add('visible');
}

function renderEventModalParts(card){
  const box = el('eventModalBox');
  box.innerHTML = '';

  appendModalTitle(box, card.title);

  const isChoice = card.main[0] === 'Choice';
  const mainRows = eventCardMainRows(card);
  const nonMainKeys = eventCardNonMainKeys(card);

  // Main effect (index 0): either a single row, or — for Choice — both
  // options shown together as side-by-side columns.
  if (isChoice) {
    const wrap = document.createElement('div');
    wrap.className = 'fc-effect-row fc-choice-row' + (eventModalPartIndex === 0 ? ' is-active' : '');
    mainRows.forEach(r => {
      const col = document.createElement('div');
      col.className = 'fc-choice-col';
      col.appendChild(createModalLabel(r.title, 'fc-effect-title', 'var(--accent)', true));
      col.appendChild(createModalEffectText(r.text, '(no text entered yet)'));
      wrap.appendChild(col);
    });
    box.appendChild(wrap);
  } else {
    const r = mainRows[0] || { title: '', text: '' };
    box.appendChild(createModalEffectRow({
      title: r.title,
      titleColor: 'var(--accent)',
      titleAsHTML: true,
      text: r.text,
      emptyText: '(no text entered yet)',
      active: eventModalPartIndex === 0
    }));
  }

  // Non-main effects: highlighted one at a time after the main row.
  // Ignore any keys that start with an underscore (private/internal keys).
  nonMainKeys.filter(k => !k.startsWith('_')).forEach((key, i) => {
    const text = card[key];
    box.appendChild(createModalEffectRow({
      title: key,
      titleColor: 'var(--accent)',
      titleAsHTML: true,
      text,
      emptyText: '(no text entered yet)',
      active: eventModalPartIndex === i + 1
    }));
  });
}

function advanceEventModal(){
  const card = state.currentEvent;
  const totalSteps = 1 + eventCardNonMainKeys(card).length;
  if(eventModalPartIndex < totalSteps - 1){
    eventModalPartIndex++;
    renderEventModalParts(card);
  } else {
    state.eventDiscard.push(card);
    el('eventModalOverlay').classList.remove('visible');
    state.eventResolved = true;
    saveState();
  }
}

function openBlightModal(card, displayText = null){
  const box = el('blightModalBox');
  box.innerHTML = '';

  // Use override displayText if provided (for ongoing phase modal), fallback to card.effect (for initial track empty)
  const textToDisplay = displayText !== null ? displayText : card.effect;
  appendModalTitle(box, card.title);
  box.appendChild(createModalEffectRow({
    text: textToDisplay,
    emptyText: '(no effect text entered yet)'
  }));
  el('blightModalOverlay').classList.add('visible');
}

function openBlightInfoModal(){
  const box = el('blightInfoModalBox');
  box.innerHTML = '';
  const card = state && state.activeBlightCard;

  if(!card || !card.flipped){
    // Not yet flipped: just show "HEALTHY", no card details.
    appendModalTitle(box, 'HEALTHY', 'var(--blight-healthy)');
  } else {
    // Flipped: show the same title + effect text as the flip-moment modal.
    appendModalTitle(box, card.title);
    box.appendChild(createModalEffectRow({
      text: card.effect,
      emptyText: '(no effect text entered yet)'
    }));
  }

  el('blightInfoModalOverlay').classList.add('visible');
}

function advanceBlightModal(){
  el('blightModalOverlay').classList.remove('visible');
  saveState();
  renderAll();
}

function openEscalationModal(){
  const adversary = getAdversary(state.adversaryIndex);
  const noteText = (adversary.escalate || '').trim();
  const displayText = noteText !== '' ? noteText : `${adversary.name} escalation`;

  const box = el('escalationModalBox');
  box.innerHTML = '';
  box.appendChild(createModalEffectRow({
    level: 'ESCALATE',
    levelColor: 'var(--ravage)',
    levelAsHTML: true,
    text: displayText,
    emptyText: '(no escalation text)',
    textAsHTML: true
  }));
  el('escalationModalOverlay').classList.add('visible');
}

function advanceEscalationModal(){
  el('escalationModalOverlay').classList.remove('visible');
  saveState();
  renderAll();
}

/* ---- Reminder modal ---- */
let _reminderCallback = null;

function openReminderModal(card, callback){
  _reminderCallback = callback || null;
  const box = el('reminderModalBox');
  box.innerHTML = '';
  box.appendChild(createModalEffectRow({
    level: card.label || 'NOTE',
    levelColor: 'var(--accent)',
    levelAsHTML: true,
    text: card.text,
    emptyText: '(no reminder text)',
    textAsHTML: true
  }));
  el('reminderModalOverlay').classList.add('visible');
}

function advanceReminderModal(){
  el('reminderModalOverlay').classList.remove('visible');
  if(_reminderCallback){
    const cb = _reminderCallback;
    _reminderCallback = null;
    cb();
  }
}

/* ====================================================================
   DECK VIEWER MODALS — FEAR / EVENT / INVADER
   ==================================================================== */

/* ---------- shared peek state ----------
   Maps cardId → true when peeked in current session.
   Persisted in state as state.peekedCards (object).
   For invader deck cards, id is card.id; for fear/event same.
   Reminder/known objects use a generated key.
*/

function dvCardKey(card) {
  // stable key for any card object
  if (card.id) return card.id;
  if (card.reminder) return 'reminder-' + (card.label || card.text || '').slice(0, 20);
  return JSON.stringify(card).slice(0, 40);
}

/**
 * Human-readable name for a fear/event/blight card.
 * revealed = true when the card is face-up (discard, earned) or has been peeked.
 * When hidden, returns a generic label so the identity is not exposed.
 */
function cardDisplayName(card, revealed) {
  if (!card) return '?';
  if (card.reminder) return card.label || 'Reminder';
  if (card.divider)  return '';
  if (revealed && card.title) return card.title;
  // Generic labels by card type (detected from id prefix)
  if (!revealed) {
    if (card.id && card.id.startsWith('F-')) return 'Fear Card';
    if (card.id && card.id.startsWith('E-')) return 'Event Card';
    if (card.id && card.id.startsWith('B-')) return 'Blight Card';
  }
  return card.id || '?';
}

function dvIsPeeked(card) {
  if (!state.peekedCards) state.peekedCards = {};
  return !!state.peekedCards[dvCardKey(card)];
}

function dvSetPeeked(card) {
  if (!state.peekedCards) state.peekedCards = {};
  state.peekedCards[dvCardKey(card)] = true;
}

/* ---------- render helpers ---------- */

function dvCreateCardShell(card, zone, index, isDiscard, peeked){
  const cardEl = document.createElement('div');
  cardEl.className = 'dv-card ' + (isDiscard ? 'dv-discard-card' : (peeked ? 'dv-revealed' : 'dv-hidden'));
  cardEl.dataset.zone = zone;
  cardEl.dataset.index = index;

  const header = document.createElement('div');
  header.className = 'dv-card-top';
  cardEl.appendChild(header);
  return { cardEl, header };
}

function dvAppendPeekableHeader(header, card, peeked, isDiscard, peekLabel = 'peeked'){
  const idEl = document.createElement('span');
  idEl.className = 'dv-card-id';
  if(card.reminder){
    idEl.textContent = '📌 ' + (card.label || 'Reminder');
  } else {
    idEl.textContent = cardDisplayName(card, peeked);
  }
  header.appendChild(idEl);

  if(card.reminder) return;
  if(!peeked){
    const tapHint = document.createElement('span');
    tapHint.style.cssText = 'font-size:10px;color:var(--ink-faint);margin-left:auto;';
    tapHint.textContent = 'tap to peek';
    header.appendChild(tapHint);
  } else if(!isDiscard){
    const tag = document.createElement('span');
    tag.className = 'dv-peek-tag';
    tag.textContent = peekLabel;
    header.appendChild(tag);
  }
}

function dvCreateCardBody(card, isDiscard){
  const body = document.createElement('div');
  const isCollapsed = isDiscard && dvCollapsedDiscards.has(dvCardKey(card));
  body.className = 'dv-card-body' + (isCollapsed ? '' : ' expanded');
  return body;
}

function dvMakeInvaderCardEl(card, zone, index) {
  const isDiscard = zone === 'invaderDiscard' || zone === 'invaderHighImmigration' ||
    zone === 'invaderRavage' || zone === 'invaderBuild' || zone === 'invaderExplore';
  const peeked = dvIsPeeked(card);
  const { cardEl, header } = dvCreateCardShell(card, zone, index, isDiscard, peeked);

  // Stage badge
  if (!card.reminder) {
    const stage = card.id.split('-')[0];
    const badge = document.createElement('span');
    badge.className = 'dv-card-badge';
    badge.style.background = stage === 'I' ? 'var(--accent)' : stage === 'II' ? 'var(--build)' : 'var(--ravage)';
    badge.style.color = '#fff';
    badge.textContent = stage;
    header.appendChild(badge);
  }

  if (isDiscard || peeked) {
    // Show terrain
    if (card.reminder) {
      const idEl = document.createElement('span');
      idEl.className = 'dv-card-id';
      idEl.textContent = '📌 ' + (card.label || 'Reminder');
      header.appendChild(idEl);
    } else {
      const terrains = Array.isArray(card.terrain) ? card.terrain : [card.terrain];
      const chipWrap = document.createElement('span');
      chipWrap.style.display = 'flex'; chipWrap.style.gap = '2px'; chipWrap.style.flexWrap = 'wrap';
      terrains.forEach(t => {
        const chip = document.createElement('span');
        chip.className = 'dv-terrain-chip terrain-' + t;
        chip.textContent = t;
        chipWrap.appendChild(chip);
      });
      header.appendChild(chipWrap);
      if (card.escalate) {
        const esc = document.createElement('span');
        esc.style.cssText = 'font-size:10px;color:var(--ravage);margin-left:auto;flex-shrink:0;';
        esc.textContent = 'ESC';
        header.appendChild(esc);
      }
    }
    if (!isDiscard && peeked) {
      const tag = document.createElement('span');
      tag.className = 'dv-peek-tag';
      tag.textContent = 'peeked';
      header.appendChild(tag);
    }
  } else {
    // Hidden
    const idEl = document.createElement('span');
    idEl.className = 'dv-card-id';
    idEl.style.color = 'var(--ink-faint)';
    idEl.textContent = card.reminder ? '📌 Reminder' : ('Stage ' + card.id.split('-')[0]);
    header.appendChild(idEl);
    const tapHint = document.createElement('span');
    tapHint.style.cssText = 'font-size:10px;color:var(--ink-faint);margin-left:auto;';
    tapHint.textContent = 'tap to peek';
    header.appendChild(tapHint);
  }

  // Reminder body (always shown)
  if (card.reminder && (isDiscard || peeked)) {
    const body = dvCreateCardBody(card, isDiscard);
    body.textContent = card.text || '(no text)';
    cardEl.appendChild(body);
  }

  return cardEl;
}

function dvMakeFearCardEl(card, zone, index) {
  // Divider sentinel: render as a non-draggable tier boundary row
  if (card.divider) {
    const div = document.createElement('div');
    div.dataset.zone = zone;
    div.dataset.index = index;
    const tierLabels = { 1: 'Terror II ↓', 2: 'Terror III ↓' };
    const tierColors = { 1: '--terror-2', 2: '--terror-3' };
    div.style.cssText = [
      'display:flex', 'align-items:center', 'gap:8px',
      'padding:4px 10px', 'margin:3px 0',
      'border-top:1px dashed var(' + tierColors[card.tier] + ', var(--ink-faint))',
      'font-size:11px', 'color:var(' + tierColors[card.tier] + ', var(--ink-faint))',
      'font-weight:700', 'letter-spacing:0.08em', 'text-transform:uppercase',
      'user-select:none', 'cursor:default'
    ].join(';');
    div.textContent = tierLabels[card.tier] || ('Tier ' + card.tier + ' end');
    // Dividers are draggable too — user can reposition the boundary
    div.className = 'dv-fear-divider';
    return div;
  }

  const isDiscard = zone === 'fearDiscard';
  const isEarned = zone === 'fearEarned';
  const peeked = isDiscard || dvIsPeeked(card);

  const { cardEl, header } = dvCreateCardShell(card, zone, index, isDiscard, peeked);
  dvAppendPeekableHeader(header, card, peeked, isDiscard, isEarned ? 'earned' : 'peeked');

  // Expandable effects body
  if (!card.reminder && peeked) {
    const body = dvCreateCardBody(card, isDiscard);
    [1, 2, 3].forEach(tier => {
      const row = document.createElement('div');
      row.className = 'dv-effect-row';
      const lbl = document.createElement('span');
      lbl.className = 'dv-effect-label' + (tier === state.terrorLevel ? ' active-tier' : '');
      lbl.textContent = ['I','II','III'][tier-1];
      const txt = document.createElement('span');
      txt.className = 'dv-effect-text-sm';
      txt.textContent = (card.effects && card.effects[tier]) ? card.effects[tier] : '(blank)';
      row.appendChild(lbl); row.appendChild(txt);
      body.appendChild(row);
    });
    cardEl.appendChild(body);
  } else if (card.reminder && peeked) {
    const body = dvCreateCardBody(card, isDiscard);
    body.textContent = card.text || '(no text)';
    cardEl.appendChild(body);
  }

  return cardEl;
}

function dvMakeEventCardEl(card, zone, index) {
  const isDiscard = zone === 'eventDiscard';
  const peeked = isDiscard || dvIsPeeked(card);

  const { cardEl, header } = dvCreateCardShell(card, zone, index, isDiscard, peeked);
  dvAppendPeekableHeader(header, card, peeked, isDiscard);

  // Parts body
  if (!card.reminder && peeked) {
    const body = dvCreateCardBody(card, isDiscard);

    const col = document.createElement('div');
    col.className = 'dv-event-group';
    const mainRows = Array.isArray(card.main) && card.main[1] && typeof card.main[1] === 'object'
      ? Object.keys(card.main[1]).map((title) => ({ title, text: card.main[1][title] }))
      : [];
    mainRows.forEach((r) => {
      const row = document.createElement('div');
      row.className = 'dv-event-item main';
      const lbl = document.createElement('span');
      lbl.className = 'dv-effect-label';
      const title = r.title || '(blank)';
      if (card.main[0] === "Terror" || card.main[0] === "Invader") {
        lbl.textContent = card.main[0] + ' ' + title;
      } else {
        lbl.textContent = title;
      }
      const txt = document.createElement('span');
      txt.className = 'dv-effect-text-sm';
      txt.innerHTML = r.text || '(blank)';
      row.appendChild(lbl); row.appendChild(txt);
      col.appendChild(row);
    });

    eventCardNonMainKeys(card).filter(k => !k.startsWith('_')).forEach((key) => {
      const row = document.createElement('div');
      row.className = 'dv-event-item';
      const lbl = document.createElement('span');
      lbl.className = 'dv-effect-label';
      lbl.innerHTML = key || '(blank)';
      const txt = document.createElement('span');
      txt.className = 'dv-effect-text-sm';
      txt.innerHTML = card[key] || '(blank)';
      row.appendChild(lbl);
      row.appendChild(txt);
      col.appendChild(row);
    });
    body.appendChild(col);
    cardEl.appendChild(body);
  } else if (card.reminder && peeked) {
    const body = dvCreateCardBody(card, isDiscard);
    body.innerHTML = card.text || '(no text)';
    cardEl.appendChild(body);
  }

  return cardEl;
}

/* ---------- populate lists ---------- */

function dvPopulate(listEl, cards, zone, makeCardEl) {
  listEl.innerHTML = '';
  if (!cards.length) {
    const hint = document.createElement('div');
    hint.className = 'dv-empty-hint';
    hint.textContent = 'Empty';
    listEl.appendChild(hint);
    return;
  }
  cards.forEach((card, i) => {
    const el = makeCardEl(card, zone, i);
    listEl.appendChild(el);
  });
}

const DECK_VIEWERS = {
  fear: {
    overlayId: 'fearInfoModalOverlay',
    lists: [
      { id: 'dvFearDeckList', zone: 'fearDeck', cards: () => state.fearDeck, createCard: dvMakeFearCardEl },
      { id: 'dvFearDiscardList', zone: 'fearDiscard', cards: () => state.fearDiscard, createCard: dvMakeFearCardEl },
      { id: 'dvFearEarnedList', zone: 'fearEarned', cards: () => state.earnedFearQueue, createCard: dvMakeFearCardEl }
    ]
  },
  event: {
    overlayId: 'eventDeckViewerOverlay',
    lists: [
      { id: 'dvEventDeckList', zone: 'eventDeck', cards: () => state.eventDeck, createCard: dvMakeEventCardEl },
      { id: 'dvEventDiscardList', zone: 'eventDiscard', cards: () => state.eventDiscard, createCard: dvMakeEventCardEl }
    ]
  },
  invader: {
    overlayId: 'invaderDeckViewerOverlay',
    lists: [
      { id: 'dvInvaderDeckList', zone: 'invaderDeck', cards: () => state.invaderDeck, createCard: dvMakeInvaderCardEl },
      { id: 'dvInvaderUnusedList', zone: 'invaderUnused', cards: () => state.invaderUnused || (state.invaderUnused = []), createCard: dvMakeInvaderCardEl },
      { id: 'dvInvaderDiscardList', zone: 'invaderDiscard', cards: () => state.invaderDiscard, createCard: dvMakeInvaderCardEl },
      { id: 'dvInvaderRavageList', zone: 'invaderRavage', cards: () => state.currentRavage || [], createCard: dvMakeInvaderCardEl },
      { id: 'dvInvaderBuildList', zone: 'invaderBuild', cards: () => state.currentBuild || [], createCard: dvMakeInvaderCardEl },
      { id: 'dvInvaderHighImmigrationList', zone: 'invaderHighImmigration', cards: () => state.currentHighImmigration || [], createCard: dvMakeInvaderCardEl },
      { id: 'dvInvaderExploreList', zone: 'invaderExplore', cards: () => state.currentExplore || [], createCard: dvMakeInvaderCardEl }
    ]
  }
};

function dvRenderAndWireViewer(deckType){
  const viewer = DECK_VIEWERS[deckType];
  if(deckType === 'invader'){
    document.getElementById('dvInvaderHighImmigrationGroup').hidden = !state.highImmigrationActive;
  }
  viewer.lists.forEach(({ id, zone, cards, createCard }) => {
    dvPopulate(document.getElementById(id), cards(), zone, createCard);
  });
  viewer.lists.forEach(({ id }) => {
    dvWireList(document.getElementById(id), deckType, () => dvRenderAndWireViewer(deckType));
  });
}

/* ---------- state mutation helpers ---------- */

function dvGetZoneArray(zone) {
  switch (zone) {
    case 'fearDeck':     return state.fearDeck;
    case 'fearDiscard':  return state.fearDiscard;
    case 'fearEarned':   return state.earnedFearQueue;
    case 'eventDeck':    return state.eventDeck;
    case 'eventDiscard': return state.eventDiscard;
    case 'invaderDeck':  return state.invaderDeck;
    case 'invaderUnused': return state.invaderUnused || (state.invaderUnused = []);
    case 'invaderDiscard': return state.invaderDiscard;
    case 'invaderHighImmigration': return state.currentHighImmigration || (state.currentHighImmigration = []);
    case 'invaderRavage': return state.currentRavage || (state.currentRavage = []);
    case 'invaderBuild':  return state.currentBuild  || (state.currentBuild  = []);
    case 'invaderExplore': return state.currentExplore || (state.currentExplore = []);
    default: return null;
  }
}

function dvZoneLabel(zone) {
  return {
    fearDeck: 'fear deck', fearDiscard: 'fear discard', fearEarned: 'earned fear',
    eventDeck: 'event deck', eventDiscard: 'event discard',
    invaderDeck: 'invader deck', invaderUnused: 'unused invader cards', invaderDiscard: 'invader discard',
    invaderHighImmigration: 'High Immigration slot',
    invaderRavage: 'ravage slot', invaderBuild: 'build slot', invaderExplore: 'explore slot'
  }[zone] || zone;
}

function dvDescribeCard(card) {
  if (!card) return '?';
  if (card.reminder) return card.label || 'Reminder';
  const revealed = dvIsPeeked(card);
  return cardDisplayName(card, revealed);
}

// Move card from one zone to another, inserting at `toIndex` position
function dvMoveCard(fromZone, fromIndex, toZone, toIndex) {
  const fromArr = dvGetZoneArray(fromZone);
  const toArr   = dvGetZoneArray(toZone);
  if (!fromArr || !toArr) return;
  if (fromIndex < 0 || fromIndex >= fromArr.length) return;

  const sourceFearTier = fromZone === 'fearDeck' && !fromArr[fromIndex].divider
    ? fearTierOfIndex(fromIndex)
    : null;
  const earnedFearTier = fromZone === 'fearEarned'
    ? state.earnedFearTiers.splice(fromIndex, 1)[0]
    : null;
  const card = fromArr.splice(fromIndex, 1)[0];

  // Clamp toIndex after removal (if same array, it shifted)
  const insertAt = (fromZone === toZone && toIndex > fromIndex)
    ? Math.min(toIndex - 1, toArr.length)
    : Math.min(toIndex, toArr.length);

  toArr.splice(insertAt, 0, card);
  if (toZone === 'fearEarned') {
    const tier = sourceFearTier || earnedFearTier || state.terrorLevel;
    state.earnedFearTiers.splice(insertAt, 0, tier);
  }

  // Cards moved into a discard pile are face-up from then on; tag them
  // peeked so a later move back into the deck still shows them revealed.
  if (toZone.endsWith('Discard')) dvSetPeeked(card);

  // Log it
  const desc = dvDescribeCard(card);
  if (fromZone !== toZone) {
    log(`Deck viewer: ${desc} moved from ${dvZoneLabel(fromZone)} to ${dvZoneLabel(toZone)}.`);
  } else {
    log(`Deck viewer: ${desc} reordered in ${dvZoneLabel(fromZone)}.`);
  }

  // Post-move bookkeeping
  dvPostMoveBookkeeping(fromZone, toZone, card);
  saveState();
  renderAll();
}

function dvPostMoveBookkeeping(fromZone, toZone, card) {
  // If anything in the fear zone moved, recompute terror level from divider positions.
  if (fromZone.startsWith('fear') || toZone.startsWith('fear')) {
    recomputeTerrorLevel();
  }
}

/* ---------- tap to peek ---------- */

function dvHandleTap(cardEl, deckType, refreshFn) {
  const zone = cardEl.dataset.zone;
  const index = parseInt(cardEl.dataset.index, 10);
  const arr = dvGetZoneArray(zone);
  if (!arr) return;
  const card = arr[index];
  if (!card) return;
  if (card.divider) return; // dividers are not tappable

  // Discard cards are always visible — tap just toggles body
  const isDiscard = zone.endsWith('Discard');
  if (isDiscard) {
    const body = cardEl.querySelector('.dv-card-body');
    if (body) {
      const wasExpanded = body.classList.contains('expanded');
      body.classList.toggle('expanded', !wasExpanded);
      const key = dvCardKey(arr[index]);
      if (wasExpanded) dvCollapsedDiscards.add(key);
      else             dvCollapsedDiscards.delete(key);
    }
    return;
  }

  const wasPeeked = dvIsPeeked(card);
  if (!wasPeeked) {
    dvSetPeeked(card);
    log(`Deck viewer: peeked at ${dvDescribeCard(card)} in ${dvZoneLabel(zone)}.`);
    saveState();
  }

  // Re-render this card in place
  let newEl;
  if (deckType === 'fear')    newEl = dvMakeFearCardEl(card, zone, index);
  if (deckType === 'event')   newEl = dvMakeEventCardEl(card, zone, index);
  if (deckType === 'invader') newEl = dvMakeInvaderCardEl(card, zone, index);
  if (!newEl) return;

  // Toggle body visibility if already peeked
  if (wasPeeked) {
    const body = newEl.querySelector('.dv-card-body');
    const oldBody = cardEl.querySelector('.dv-card-body');
    const wasExpanded = oldBody && oldBody.classList.contains('expanded');
    if (body) body.classList.toggle('expanded', !wasExpanded);
  } else {
    const body = newEl.querySelector('.dv-card-body');
    if (body) body.classList.add('expanded');
  }

  // Wire the new element
  dvWireCard(newEl, deckType, refreshFn);
  cardEl.parentNode.replaceChild(newEl, cardEl);
}

/* ---------- drag-and-drop (touch) ---------- */

let dvDrag = null; // { card, fromZone, fromIndex, ghost, deckType, refreshFn }
const dvCollapsedDiscards = new Set(); // tracks card keys the user has manually collapsed

function dvCreateGhost(card, deckType) {
  const ghost = document.createElement('div');
  ghost.className = 'dv-card-ghost';
  const label = card?.reminder
    ? 'Reminder'
    : deckType === 'fear'
      ? 'Fear Card'
      : deckType === 'event'
        ? 'Event Card'
        : deckType === 'invader'
          ? 'Invader Card'
          : 'Card';
  ghost.textContent = label;
  document.body.appendChild(ghost);
  return ghost;
}

function dvPositionGhost(ghost, x, y) {
  ghost.style.left = (x - 60) + 'px';
  ghost.style.top  = (y - 20) + 'px';
}

function dvDropTargetAt(x, y) {
  // Find which .dv-card-list the touch is currently over
  const lists = document.querySelectorAll('.dv-card-list');
  for (const list of lists) {
    const r = list.getBoundingClientRect();
    if (x >= r.left && x <= r.right && y >= r.top && y <= r.bottom) {
      // Find insert position by scanning card elements (including dividers)
      const cards = list.querySelectorAll('.dv-card, .dv-fear-divider');
      let insertIndex = dvGetZoneArray(list.dataset.zone)?.length ?? 0;
      for (let i = 0; i < cards.length; i++) {
        const cr = cards[i].getBoundingClientRect();
        if (y < cr.top + cr.height / 2) { insertIndex = i; break; }
      }
      return { zone: list.dataset.zone, index: insertIndex, list };
    }
  }
  return null;
}

function dvClearDragOver() {
  document.querySelectorAll('.dv-drag-over').forEach(el => el.classList.remove('dv-drag-over'));
  document.querySelectorAll('.dv-insert-indicator').forEach(el => el.remove());
}

function dvShowInsertIndicator(list, insertIndex) {
  // Remove any existing indicator in this list
  list.querySelectorAll('.dv-insert-indicator').forEach(el => el.remove());
  const indicator = document.createElement('div');
  indicator.className = 'dv-insert-indicator';
  const cards = list.querySelectorAll('.dv-card, .dv-fear-divider');
  if (insertIndex >= cards.length) {
    list.appendChild(indicator);
  } else {
    list.insertBefore(indicator, cards[insertIndex]);
  }
}

function dvWireCardDrag(cardEl, deckType, refreshFn) {
  const LONG_PRESS_MS = 350;
  const MOVE_LIMIT = 8;
  let pressTimer = null;
  let startX = 0, startY = 0;

  cardEl.addEventListener('touchstart', e => {
    if (e.touches.length > 1) return;
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;

    pressTimer = setTimeout(() => {
      pressTimer = null;
      const zone = cardEl.dataset.zone;
      const index = parseInt(cardEl.dataset.index, 10);
      const arr = dvGetZoneArray(zone);
      const card = arr && arr[index];
      if (!card) return;

      cardEl.classList.add('dv-dragging');
      const ghost = dvCreateGhost(card, deckType);
      dvPositionGhost(ghost, startX, startY);

      dvDrag = { card, fromZone: zone, fromIndex: index, ghost, deckType, refreshFn };

      if (navigator.vibrate) navigator.vibrate(30);
    }, LONG_PRESS_MS);
  }, { passive: true });

  cardEl.addEventListener('touchmove', e => {
    const dx = Math.abs(e.touches[0].clientX - startX);
    const dy = Math.abs(e.touches[0].clientY - startY);
    if (dx > MOVE_LIMIT || dy > MOVE_LIMIT) {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    }
    if (!dvDrag) return;
    e.preventDefault();
    const tx = e.touches[0].clientX;
    const ty = e.touches[0].clientY;
    dvPositionGhost(dvDrag.ghost, tx, ty);

    dvClearDragOver();
    const target = dvDropTargetAt(tx, ty);
    if (target) {
      target.list.classList.add('dv-drag-over');
      dvShowInsertIndicator(target.list, target.index);
    }
  }, { passive: false });

  const endDrag = e => {
    if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
    if (!dvDrag) { return; }

    const touch = e.changedTouches[0];
    dvDrag.ghost.remove();
    dvClearDragOver();
    cardEl.classList.remove('dv-dragging');

    const target = dvDropTargetAt(touch.clientX, touch.clientY);
    if (target && (target.zone !== dvDrag.fromZone || target.index !== dvDrag.fromIndex)) {
      dvMoveCard(dvDrag.fromZone, dvDrag.fromIndex, target.zone, target.index);
      refreshFn();
    }

    dvDrag = null;
  };

  cardEl.addEventListener('touchend',    endDrag, { passive: true });
  cardEl.addEventListener('touchcancel', endDrag, { passive: true });

  /* ---- mouse equivalent (click-and-drag) ---- */
  cardEl.addEventListener('mousedown', e => {
    if (e.button !== 0) return; // left click only
    startX = e.clientX;
    startY = e.clientY;

    pressTimer = setTimeout(() => {
      pressTimer = null;
      const zone = cardEl.dataset.zone;
      const index = parseInt(cardEl.dataset.index, 10);
      const arr = dvGetZoneArray(zone);
      const card = arr && arr[index];
      if (!card) return;

      cardEl.classList.add('dv-dragging');
      const ghost = dvCreateGhost(card, deckType);
      dvPositionGhost(ghost, startX, startY);

      dvDrag = { card, fromZone: zone, fromIndex: index, ghost, deckType, refreshFn };
    }, LONG_PRESS_MS);

    const mouseMoveHandler = e2 => {
      const dx = Math.abs(e2.clientX - startX);
      const dy = Math.abs(e2.clientY - startY);
      if (dx > MOVE_LIMIT || dy > MOVE_LIMIT) {
        if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      }
      if (!dvDrag) return;
      e2.preventDefault();
      const mx = e2.clientX;
      const my = e2.clientY;
      dvPositionGhost(dvDrag.ghost, mx, my);

      dvClearDragOver();
      const target = dvDropTargetAt(mx, my);
      if (target) {
        target.list.classList.add('dv-drag-over');
        dvShowInsertIndicator(target.list, target.index);
      }
    };

    const mouseUpHandler = e2 => {
      if (pressTimer) { clearTimeout(pressTimer); pressTimer = null; }
      document.removeEventListener('mousemove', mouseMoveHandler);
      document.removeEventListener('mouseup', mouseUpHandler);

      if (!dvDrag) { return; }

      dvDrag.ghost.remove();
      dvClearDragOver();
      cardEl.classList.remove('dv-dragging');

      const target = dvDropTargetAt(e2.clientX, e2.clientY);
      if (target && (target.zone !== dvDrag.fromZone || target.index !== dvDrag.fromIndex)) {
        dvMoveCard(dvDrag.fromZone, dvDrag.fromIndex, target.zone, target.index);
        refreshFn();
      }

      dvDrag = null;
    };

    document.addEventListener('mousemove', mouseMoveHandler);
    document.addEventListener('mouseup', mouseUpHandler);
  });
}

/* ---------- wire a card element ---------- */

function dvWireCard(cardEl, deckType, refreshFn) {
  // Divider sentinels: only need drag support, not tap/peek
  const isDivider = cardEl.classList.contains('dv-fear-divider');

  if (!isDivider) {
    // tap = peek / toggle
    let tapping = false;
    let suppressClick = false;
    cardEl.addEventListener('touchstart', () => { tapping = true; }, { passive: true });
    cardEl.addEventListener('touchmove',  () => { tapping = false; }, { passive: true });
    cardEl.addEventListener('touchend', e => {
      if (!tapping) return;
      if (dvDrag) return;
      tapping = false;
      suppressClick = true;
      setTimeout(() => { suppressClick = false; }, 400);
      dvHandleTap(cardEl, deckType, refreshFn);
    }, { passive: true });
    // Also wire mouse click for desktop testing
    cardEl.addEventListener('click', () => {
      if (dvDrag) return;
      if (suppressClick) return;
      dvHandleTap(cardEl, deckType, refreshFn);
    });
  }

  dvWireCardDrag(cardEl, deckType, refreshFn);
}

/* ---------- wire all cards in a list ---------- */

function dvWireList(listEl, deckType, refreshFn) {
  listEl.querySelectorAll('.dv-card').forEach(cardEl => {
    dvWireCard(cardEl, deckType, refreshFn);
  });
}

/* ---------- open / close ---------- */

function updateThresholdControl(){
  if (!state) return;
  const valueEl = document.getElementById('dvThresholdValue');
  if (valueEl) valueEl.textContent = fearThreshold();
}

function adjustFearThreshold(delta){
  if (!state) return;
  const base = FEAR_PER_PLAYER * state.playerCount;
  const nextAdjust = (state.fearThresholdAdjust || 0) + delta;
  // Never let the effective threshold drop below 1.
  state.fearThresholdAdjust = Math.max(1 - base, nextAdjust);
  updateThresholdControl();
  renderFear();
  saveState();
}

function openFearDeckViewer() {
  if (!state) return;
  dvRenderAndWireViewer('fear');
  updateThresholdControl();
  document.getElementById(DECK_VIEWERS.fear.overlayId).classList.add('visible');
}

function openEventDeckViewer() {
  if (!state) return;
  dvRenderAndWireViewer('event');
  document.getElementById(DECK_VIEWERS.event.overlayId).classList.add('visible');
}

function openInvaderDeckViewer() {
  if (!state) return;
  dvRenderAndWireViewer('invader');
  document.getElementById(DECK_VIEWERS.invader.overlayId).classList.add('visible');
}

/* ====================================================================
   SETUP SCREEN WIRING
   ==================================================================== */

let setupPlayerCount = 1;
let setupUseBlightCard = true;
let setupUseEvents = true;
let setupAdversaryLevel = 0;

/* Shared slider helper: fills the track up to the thumb, shows the value,
   and highlights the matching tick label. */
function syncSlider(input, valueEl, ticksEl, displayValue){
  const min = Number(input.min), max = Number(input.max);
  const pct = max > min ? ((Number(input.value) - min) / (max - min)) * 100 : 0;
  input.style.setProperty('--pct', pct + '%');
  valueEl.textContent = displayValue;
  [...ticksEl.children].forEach((t, i) => t.classList.toggle('active', i === Number(input.value) - min));
}

function renderPlayerCountRow(){
  const input = el('playerCountSlider');
  input.value = setupPlayerCount;
  syncSlider(input, el('playerCountValue'), el('playerCountTicks'), setupPlayerCount);
}

function renderAdversarySelect(){
  const sel = el('adversarySelect');
  sel.innerHTML = DATA.adversaries.map((a, i) => `<option value="${i}">${a.name}</option>`).join('');
}

let setupLevelKeys = [];

function renderAdversaryLevelRow(){
  const adversaryIndex = parseInt(el('adversarySelect').value, 10);
  const adversary = getAdversary(adversaryIndex);
  const levelKeys = Object.keys(adversary.levels || {}).map(Number).sort((a,b) => a-b);
  const group = el('adversaryLevelGroup');
  const input = el('adversaryLevelSlider');
  const ticks = el('adversaryLevelTicks');
  setupLevelKeys = levelKeys;

  const noAdversarySelected = adversaryIndex === 0;
  const showLevelSlider =
    window.matchMedia('(orientation: landscape)').matches || levelKeys.length > 1;
  group.style.display = showLevelSlider ? 'block' : 'none';
  input.disabled = noAdversarySelected;

  if(levelKeys.length <= 1){
    setupAdversaryLevel = levelKeys[0] || 0;
    input.min = 0;
    input.max = 0;
    input.step = 1;
    input.value = 0;
    ticks.innerHTML = levelKeys.map(l => `<span>${l}</span>`).join('');
    syncSlider(input, el('adversaryLevelValue'), ticks, setupAdversaryLevel);
    return;
  }
  if(!levelKeys.includes(setupAdversaryLevel)) setupAdversaryLevel = levelKeys[0];

  // The slider moves through positions 0..n-1; each position maps to a level key
  input.min = 0;
  input.max = levelKeys.length - 1;
  input.step = 1;
  input.value = levelKeys.indexOf(setupAdversaryLevel);
  ticks.innerHTML = levelKeys.map(l => `<span>${l}</span>`).join('');
  syncSlider(input, el('adversaryLevelValue'), ticks, setupAdversaryLevel);
}

function wireSetupScreen(){
  el('playerCountSlider').addEventListener('input', (e) => {
    setupPlayerCount = parseInt(e.target.value, 10);
    renderPlayerCountRow();
  });
  el('adversaryLevelSlider').addEventListener('input', (e) => {
    const lvl = setupLevelKeys[parseInt(e.target.value, 10)];
    if(lvl === undefined) return;
    setupAdversaryLevel = lvl;
    syncSlider(e.target, el('adversaryLevelValue'), el('adversaryLevelTicks'), lvl);
  });

  renderPlayerCountRow();
  renderAdversarySelect();
  renderAdversaryLevelRow();
  window.addEventListener('resize', () => {
    renderAdversaryLevelRow();
    if(state){
      renderAdversaryLossPanel();
      renderAdversaryRulesPanel();
    }
  });

  el('adversarySelect').addEventListener('change', () => {
    setupAdversaryLevel = 0;
    renderAdversaryLevelRow();
  });

  el('toggleBlightCard').addEventListener('click', (e) => {
    setupUseBlightCard = !setupUseBlightCard;
    e.target.classList.toggle('on', setupUseBlightCard);
    e.target.setAttribute('aria-pressed', String(setupUseBlightCard));
  });
  el('toggleEvents').addEventListener('click', (e) => {
    setupUseEvents = !setupUseEvents;
    e.target.classList.toggle('on', setupUseEvents);
    e.target.setAttribute('aria-pressed', String(setupUseEvents));
  });

  el('startGameBtn').addEventListener('click', () => {
    const adversaryIndex = parseInt(el('adversarySelect').value, 10);
    startNewGame(setupPlayerCount, setupUseBlightCard, setupUseEvents, adversaryIndex, setupAdversaryLevel);
  });

  const saved = loadState();
  if(saved){
    el('resumeNote').style.display = 'block';
    el('resumeBtn').addEventListener('click', () => {
      state = saved;
      showGameScreen();
      renderAll();
    });
  }
}

function showGameScreen(){
  el('setupScreen').style.display = 'none';
  el('gameScreen').classList.add('visible');
}

/* ====================================================================
   GESTURE UTILITIES
   ==================================================================== */

/**
 * Add swipe-up / swipe-down handlers to an element.
 * Threshold: 30px. Ignores mostly-horizontal swipes.
 * Cancels if long-press timer fires first.
 */
function addSwipeHandler(element, onUp, onDown){
  let startX = 0, startY = 0, cancelled = false;

  element.addEventListener('touchstart', (e) => {
    startX = e.touches[0].clientX;
    startY = e.touches[0].clientY;
    cancelled = false;
  }, { passive: true });

  element.addEventListener('touchend', (e) => {
    if(cancelled) return;
    const dx = e.changedTouches[0].clientX - startX;
    const dy = e.changedTouches[0].clientY - startY;
    const absDx = Math.abs(dx), absDy = Math.abs(dy);
    if(Math.max(absDx, absDy) < 30) return; // too short
    if(absDx > absDy) return;                // horizontal — ignore
    if(dy < 0) onUp && onUp();
    else        onDown && onDown();
  }, { passive: true });

  // Expose a way to cancel swipe from long-press handler
  element._cancelSwipe = () => { cancelled = true; };

  // Mouse wheel / trackpad scroll — desktop equivalent of swipe up/down
  let wheelTimeout = null;
  element.addEventListener('wheel', (e) => {
    if(cancelled) return;
    e.preventDefault();
    if(wheelTimeout) return; // throttle so one scroll gesture = one step
    if(e.deltaY < 0) onUp && onUp();
    else if(e.deltaY > 0) onDown && onDown();
    wheelTimeout = setTimeout(() => { wheelTimeout = null; }, 150);
  }, { passive: false });
}

/* ====================================================================
   GLOBAL WIRING
   ==================================================================== */

function wireGameScreen(){
  el('stepperPanel').addEventListener('click', advancePhase);

  // Card hex outlines are measured in px at render time, so redraw the board
  // when the orientation or window size changes the card size.
  let boardResizeTimer = null;
  const redrawBoard = () => {
    clearTimeout(boardResizeTimer);
    boardResizeTimer = setTimeout(() => { if(state) renderInvaderBoard(); }, 150);
  };
  window.addEventListener('resize', redrawBoard);
  window.addEventListener('orientationchange', redrawBoard);

  // --- Fear panel ---
  // Portrait taps add fear; landscape taps above/on the counter add fear and
  // taps below it remove fear.
  const fearWidget = el('fearWidget');
  fearWidget.addEventListener('click', (event) => {
    if(!window.matchMedia('(orientation: landscape)').matches){
      adjustFear(1);
      return;
    }
    const counterBottom = fearWidget.querySelector('.fpc-count').getBoundingClientRect().bottom;
    adjustFear(event.clientY <= counterBottom ? 1 : -1);
  });
  fearWidget.addEventListener('keydown', (event) => {
    if(event.key === 'ArrowUp') adjustFear(1);
    else if(event.key === 'ArrowDown') adjustFear(-1);
    else return;
    event.preventDefault();
  });
  // Swipe up = +1, down = -1
  addSwipeHandler(fearWidget, () => adjustFear(1), () => adjustFear(-1));

  // --- Blight panel ---
  // Tap above the counter returns blight; tapping on or below it places blight.
  const blightWidget = el('blightWidget');
  blightWidget.addEventListener('click', (event) => {
    const counterTop = blightWidget.querySelector('.bpc-count').getBoundingClientRect().top;
    adjustBlight(event.clientY < counterTop ? 1 : -1);
  });
  blightWidget.addEventListener('keydown', (event) => {
    if(event.key === 'ArrowUp') adjustBlight(1);
    else if(event.key === 'ArrowDown') adjustBlight(-1);
    else return;
    event.preventDefault();
  });
  // Swipe up = +1 (return blight), down = -1 (place blight)
  addSwipeHandler(blightWidget, () => adjustBlight(1), () => adjustBlight(-1));

  // --- Invader panel ---
  el('invaderPanel').addEventListener('click', advancePhase);
  el('adversaryRulesBtn').addEventListener('click', () => {
    el('adversaryRulesModalOverlay').classList.add('visible');
  });

  // --- Modal closing (clicking outside) ---
  ['fearModalOverlay', 'eventModalOverlay', 'blightModalOverlay', 'fearInfoModalOverlay', 'blightInfoModalOverlay', 'setupExploreModalOverlay', 'escalationModalOverlay', 'reminderModalOverlay', 'eventDeckViewerOverlay', 'invaderDeckViewerOverlay', 'helpModalOverlay', 'adversaryRulesModalOverlay'].forEach(id => {
    el(id).addEventListener('click', (e) => {
      if(e.target === e.currentTarget) {
        e.currentTarget.classList.remove('visible');
        const isDeckViewer = ['fearInfoModalOverlay', 'eventDeckViewerOverlay', 'invaderDeckViewerOverlay'].includes(id);
        if (isDeckViewer) renderAll();
      }
    });
  });

  // --- Modal advancing (clicking box) ---
  el('fearModalBox').addEventListener('click', advanceFearModal);
  el('eventModalBox').addEventListener('click', advanceEventModal);
  el('blightModalBox').addEventListener('click', advanceBlightModal);
  el('escalationModalBox').addEventListener('click', advanceEscalationModal);
  el('reminderModalBox').addEventListener('click', advanceReminderModal);
  el('blightInfoModalBox').addEventListener('click', () => { el('blightInfoModalOverlay').classList.remove('visible'); });

  // --- Modal close buttons ---
  if(el('fearModalClose')) el('fearModalClose').addEventListener('click', closeFearModal);
  if(el('eventModalNext')) el('eventModalNext').addEventListener('click', advanceEventModal);
  if(el('blightModalClose')) el('blightModalClose').addEventListener('click', closeBlightModal);
  if(el('fearInfoModalClose')) {
    el('fearInfoModalClose').addEventListener('click', () => {
      el('fearInfoModalOverlay').classList.remove('visible');
      renderAll();
    });
  }
  if(el('dvThresholdMinus')) {
    el('dvThresholdMinus').addEventListener('click', (e) => {
      e.stopPropagation();
      adjustFearThreshold(-1);
    });
  }
  if(el('dvThresholdPlus')) {
    el('dvThresholdPlus').addEventListener('click', (e) => {
      e.stopPropagation();
      adjustFearThreshold(1);
    });
  }
  if(el('blightInfoModalClose')) {
    el('blightInfoModalClose').addEventListener('click', () => {
      el('blightInfoModalOverlay').classList.remove('visible');
    });
  }
  if(el('eventDeckViewerClose')) {
    el('eventDeckViewerClose').addEventListener('click', () => {
      el('eventDeckViewerOverlay').classList.remove('visible');
      renderAll();
    });
  }
  if(el('invaderDeckViewerClose')) {
    el('invaderDeckViewerClose').addEventListener('click', () => {
      el('invaderDeckViewerOverlay').classList.remove('visible');
      renderAll();
    });
  }

  // --- Per-phase viewer buttons (inside the phase stepper) ---
  const PHASE_VIEWERS = {
    blight:  () => openBlightInfoModal(),
    event:   () => { if (state && state.useEvents) openEventDeckViewer(); },
    fear:    () => openFearDeckViewer(),
    invader: () => openInvaderDeckViewer()
  };
  el('stepper').addEventListener('click', (e) => {
    const btn = e.target.closest('.phase-viewer-btn');
    if (!btn) return;
    e.stopPropagation();               // don't let the stepper panel advance the phase
    const open = PHASE_VIEWERS[btn.dataset.phase];
    if (open) open();
  });

  // --- Help modal ---
  el('helpBtn').addEventListener('click', () => {
    el('helpModalOverlay').classList.add('visible');
  });

}

async function loadAppData(){
  const response = await fetch('./spirit-island-data.json');
  if(!response.ok){
    throw new Error(`Request failed with status ${response.status}`);
  }

  const data = await response.json();
  if(!data || !Array.isArray(data.fearCards) || !Array.isArray(data.eventCards) ||
     !Array.isArray(data.blightCards) || !Array.isArray(data.adversaries) ||
     !data.invaderStages){
    throw new Error('The JSON data file is missing required app data.');
  }

  DATA = data;
  DATA.fearCards.forEach((c, i) => { c.id = 'F-' + String(i + 1).padStart(2, '0'); });
  DATA.eventCards.forEach((c, i) => { c.id = 'E-' + String(i + 1).padStart(2, '0'); });
  DATA.blightCards.forEach((c, i) => { c.id = 'B-' + String(i + 1).padStart(2, '0'); });

  wireSetupScreen();
  wireGameScreen();
  wireLogToggle();
  el('app').hidden = false;
}

loadAppData().catch(error => {
  console.error('Failed to initialize the Spirit Island app data.', error);
  const loadError = el('loadError');
  loadError.textContent = `Could not load spirit-island-data.json: ${error.message} Open this page through a web server (not file://) and ensure the JSON file is beside it.`;
  loadError.hidden = false;
});
