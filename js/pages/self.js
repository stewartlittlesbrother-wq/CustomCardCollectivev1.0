// self.js

// =========================
// Image Paths
// =========================

const cardBackImage = "../images/basic/card-back-normal.jpg";

// A card must never render as a blank/broken image. If artwork is missing - for
// example an opponent played a custom card that isn't in this client's card
// pool - fall back to the card back so the card is still clearly visible on the
// board. Callers that show a face-down card pass the back directly.
// Which image to show for a card. If this device has switched a card to its alt
// art (stored per card number in localStorage), use the alt.
// All artworks for a card (default first, then alt arts), matching app.js's
// cardArtList. New cards carry an `altArts` array; older ones a single `altArt`.
function cardArtListForGame(card) {
    const main = (card && typeof card.image === "string") ? card.image.trim() : "";
    const alts = Array.isArray(card?.altArts)
        ? card.altArts
        : (card?.altArt ? [card.altArt] : []);
    const cleaned = alts.map(a => (typeof a === "string" ? a.trim() : "")).filter(Boolean);
    return [...new Set([main, ...cleaned].filter(Boolean))];
}

// The art index this device picked for the card in the deck builder's alt-art
// cycle, clamped to what exists. A legacy boolean `true` means index 1.
function altArtIndexForGame(card) {
    const key = card?.cardNumber || card?.id;
    if (!key) return 0;
    let idx = 0;
    try {
        const prefs = JSON.parse(localStorage.getItem("custom-cards-alt-art-prefs-v1") || "{}") || {};
        const raw = prefs[key];
        idx = raw === true ? 1 : (Number(raw) || 0);
    } catch { idx = 0; }
    const count = cardArtListForGame(card).length;
    if (!Number.isInteger(idx) || idx < 0 || idx >= count) idx = 0;
    return idx;
}

// This device's saved art pick for a card number, as saved (not limited to the art
// the card currently has loaded). Only ever read for cards THIS player owns.
function ownArtIndexRaw(card) {
    const key = card?.cardNumber || card?.id;
    if (!key) return 0;
    try {
        const prefs = JSON.parse(localStorage.getItem("custom-cards-alt-art-prefs-v1") || "{}") || {};
        const raw = prefs[key];
        const idx = raw === true ? 1 : (Number(raw) || 0);
        return Number.isInteger(idx) && idx > 0 ? idx : 0;
    } catch { return 0; }
}

function cardArtSrc(card) {
    const list = cardArtListForGame(card);
    // A synced card carries the OWNER'S chosen art index (see stripCardForSync),
    // so an opponent (and spectators) see the art YOU picked - just like playing
    // an alt art in real life. For cards that aren't synced (your own board,
    // solo play) fall back to this device's own alt-art preference.
    let idx = (card && Number.isInteger(card.artIndex))
        ? card.artIndex
        : altArtIndexForGame(card);
    if (!Number.isInteger(idx) || idx < 0 || idx >= list.length) idx = 0;
    return list[idx] || list[0] || cardBackImage;
}
const donBackImage = "../images/basic/card-back-don.webp";
const donImage = "../images/basic/card-front-don.webp";

// Player-uploaded board cosmetics (playmat, card back, DON!! back). Saved as
// data URLs in localStorage from the Settings tab, and applied PER SEAT: your
// cosmetics show on YOUR field, your opponent's on theirs. Online they're synced
// through the match (matches/{room}/cosmetics/{slot}) so each player sees the
// other's. Unset = the built-in look (the CSS var fallbacks).
const CUSTOM_IMAGE_KEYS = {
    playmat: "custom-img-playmat-v1",
    cardBack: "custom-img-cardback-v1",
    donBack: "custom-img-donback-v1"
};
let onlineCosmetics = {}; // { p1: {...}, p2: {...} } from the match

// Playmat display options from the Playmat Studio: how the zones sit on top of the
// picture ("glass" | "light" | "outline") and whether Practice uses it on both sides.
const PLAYMAT_STYLE_KEY = "custom-img-playmat-style-v1";
// Set only when the seat has a playmat (so phones without one keep their own look).
const ZONE_BACKGROUNDS = { glass: "rgba(15, 20, 28, .42)", light: "rgba(15, 20, 28, .16)", outline: "transparent" };

function getLocalCosmetics() {
    const read = key => { try { return localStorage.getItem(key) || ""; } catch { return ""; } };
    let style = {};
    try { style = JSON.parse(read(PLAYMAT_STYLE_KEY) || "{}") || {}; } catch { style = {}; }
    return {
        playmat: read(CUSTOM_IMAGE_KEYS.playmat),
        cardBack: read(CUSTOM_IMAGE_KEYS.cardBack),
        donBack: read(CUSTOM_IMAGE_KEYS.donBack),
        // Sent with the rest, so your opponent sees your side the way you designed it.
        playmatZones: ZONE_BACKGROUNDS[style.zones] !== undefined ? style.zones : "glass",
        playmatBothSides: Boolean(style.bothSides)
    };
}

// A seat's cosmetics live on its play area (deck / DON!! / life) and its hand
// (face-down backs). CSS custom properties inherit, so setting them there scopes
// the images to just that seat's cards.
function cosmeticTargetsForSeat(playerKey) {
    const targets = [];
    const pa = document.querySelector(`.character-slot[data-player="${playerKey}"]`)?.closest(".play-area");
    if (pa) targets.push(pa);
    const hand = document.getElementById(playerKey === "player1" ? "player1Hand" : "player2Hand");
    if (hand) targets.push(hand);
    return targets;
}

function applyCosmeticsToSeat(playerKey, cos = {}) {
    const isData = v => typeof v === "string" && v.startsWith("data:");
    const set = (el, name, val) => { if (val) el.style.setProperty(name, val); else el.style.removeProperty(name); };
    const hasMat = isData(cos.playmat);
    const zones = hasMat && ZONE_BACKGROUNDS[cos.playmatZones] !== undefined ? cos.playmatZones : "glass";
    cosmeticTargetsForSeat(playerKey).forEach(el => {
        set(el, "--custom-playmat-bg", hasMat ? `url("${cos.playmat}") center / cover no-repeat` : "");
        set(el, "--custom-card-back", isData(cos.cardBack) ? `url("${cos.cardBack}")` : "");
        set(el, "--custom-don-back", isData(cos.donBack) ? `url("${cos.donBack}")` : "");
        if (el.classList.contains("play-area")) {
            set(el, "--zone-bg", hasMat ? ZONE_BACKGROUNDS[zones] : "");
            set(el, "--zone-tray", hasMat ? "transparent" : "");
            if (zones === "glass") el.removeAttribute("data-mat-zones");
            else el.setAttribute("data-mat-zones", zones);
        }
    });
}

function applyAllCosmetics() {
    if (isSpectator) {
        applyCosmeticsToSeat("player1", onlineCosmetics.p1 || {});
        applyCosmeticsToSeat("player2", onlineCosmetics.p2 || {});
        return;
    }
    const own = getLocalCosmetics();
    if (!isOnlineMatch) {
        applyCosmeticsToSeat("player1", own);   // solo: your field
        // Practice: the other side too if the Playmat Studio says so (card backs
        // stay yours only - the opponent side keeps the standard backs).
        applyCosmeticsToSeat("player2", own.playmatBothSides
            ? { playmat: own.playmat, playmatZones: own.playmatZones } : {});
        return;
    }
    const ownKey = getOwnOnlinePlayerKey();
    const foeKey = ownKey === "player1" ? "player2" : "player1";
    applyCosmeticsToSeat(ownKey, own);
    applyCosmeticsToSeat(foeKey, onlineCosmetics[getOnlineSlotFromPlayerKey(foeKey)] || {});
}

// Custom DON!! decks, built in the Deck Builder (app.js) and stored in
// localStorage. A DON!! deck is a list of up to 10 DON!! cards, each with its
// own art. The active selection sets how many DON!! a player can draw (the deck
// size) and the per-slot art. No selection / empty deck falls back to the
// standard 10 DON!! with the default image above.
const DON_DECKS_KEY = "custom-don-decks-v1";
const DON_ACTIVE_DECK_KEY = "custom-don-active-deck-v1";
// Resolve a saved DON!! deck by id into { count, arts, nums }. Empty id (or a
// missing/empty deck) means the standard 10-card DON!! deck.
function resolveDonDeck(id) {
    try {
        if (!id) return { count: 10, arts: null, nums: null };
        const list = JSON.parse(localStorage.getItem(DON_DECKS_KEY) || "[]");
        const deck = Array.isArray(list) ? list.find(d => d && d.id === id) : null;
        const cards = deck && Array.isArray(deck.cards) ? deck.cards.slice(0, 10) : null;
        if (!cards || !cards.length) return { count: 10, arts: null, nums: null };
        // arts = the copy embedded in the deck (fallback); nums = the DON!! card
        // numbers, synced to the opponent so THEY can look up the same shared art.
        const arts = cards.map(c => (c && typeof c.art === "string" && c.art) ? c.art : donImage);
        const nums = cards.map(c => (c && c.n) ? String(c.n) : "");
        return { count: arts.length, arts, nums };
    } catch { return { count: 10, arts: null, nums: null }; }
}
function getActiveDonDeck() {
    try { return resolveDonDeck(localStorage.getItem(DON_ACTIVE_DECK_KEY) || ""); }
    catch { return { count: 10, arts: null, nums: null }; }
}
// Per-player DON!! limit with a sane fallback for older player objects.
function donMaxFor(player) {
    const max = Number(player?.donMax);
    return max > 0 ? max : 10;
}
// Art for a specific DON!! slot (left to right). DON!! cards are shared, so each
// side resolves the same art from its own card library by card number - meaning
// BOTH players see the custom art. Falls back to the copy embedded in the deck
// (own side), then to the default DON!! image.
function donArtForSlot(player, index) {
    // 1. Resolve from the shared card library by number (works on both sides).
    const nums = player && Array.isArray(player.donNums) ? player.donNums : null;
    const num = nums && index >= 0 && index < nums.length ? nums[index] : "";
    if (num && typeof window.getCardById === "function") {
        const card = window.getCardById(num);
        const img = card && typeof card.image === "string" ? card.image.trim() : "";
        if (img) return img;
    }
    // 2. Fall back to the art embedded in this player's own deck.
    const arts = player && Array.isArray(player.donArts) ? player.donArts : null;
    const art = arts && index >= 0 && index < arts.length ? arts[index] : null;
    return (typeof art === "string" && art) ? art : donImage;
}

// All saved DON!! decks (for the game-start picker).
function getSavedDonDeckList() {
    try {
        const list = JSON.parse(localStorage.getItem(DON_DECKS_KEY) || "[]");
        return Array.isArray(list) ? list.filter(d => d && Array.isArray(d.cards) && d.cards.length) : [];
    } catch { return []; }
}

// Apply a chosen DON!! deck (or null = standard 10) to the local player(s).
function applyDonDeckSelection(deck) {
    const cards = deck && Array.isArray(deck.cards) && deck.cards.length ? deck.cards.slice(0, 10) : null;
    const arts = cards ? cards.map(c => (c && typeof c.art === "string" && c.art) ? c.art : donImage) : null;
    const nums = cards ? cards.map(c => (c && c.n) ? String(c.n) : "") : null;
    const count = arts ? arts.length : 10;
    // Apply to both players. In practice you control both sides; online, your
    // own side is what matters (the opponent's is overwritten by their sync).
    [gameState.player1, gameState.player2].forEach(player => {
        player.donMax = count;
        player.donArts = arts;
        player.donNums = nums;
    });
    try { localStorage.setItem(DON_ACTIVE_DECK_KEY, deck?.id || ""); } catch {}
    window.ccSyncPush?.(DON_ACTIVE_DECK_KEY);
    updateDonDisplay();
}

// At game start, if the player has any saved DON!! decks, let them pick one
// (or the standard 10) for this game. No saved decks → silently keep standard.
function maybePromptDonDeckChoice() {
    if (isSpectator) return;
    const decks = getSavedDonDeckList();
    if (!decks.length) return;

    const overlay = document.createElement("div");
    overlay.className = "don-choice-overlay";
    const card = document.createElement("div");
    card.className = "don-choice-card";
    card.innerHTML = `<h3>Choose your DON!! deck</h3>
        <p>Pick the DON!! deck to use this game.</p>
        <div class="don-choice-options"></div>`;
    const options = card.querySelector(".don-choice-options");

    const activeId = (() => { try { return localStorage.getItem(DON_ACTIVE_DECK_KEY) || ""; } catch { return ""; } })();
    const makeBtn = (label, sub, deck) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "don-choice-btn" + ((deck?.id || "") === activeId ? " active" : "");
        btn.innerHTML = `<strong></strong><small></small>`;
        btn.querySelector("strong").textContent = label;
        btn.querySelector("small").textContent = sub;
        btn.addEventListener("click", () => {
            applyDonDeckSelection(deck);
            overlay.remove();
            addGameLog(deck ? `Using DON!! deck "${deck.name}".` : "Using standard DON!!.");
        });
        return btn;
    };
    options.appendChild(makeBtn("Standard DON!!", "10 DON!! · default art", null));
    decks.forEach(deck => options.appendChild(makeBtn(deck.name || "DON!! deck", `${deck.cards.length} DON!!`, deck)));

    overlay.appendChild(card);
    (document.querySelector(".game-board") || document.body).appendChild(overlay);
}

// =========================
// Stub Functions for Removed Game Mechanics
// =========================

// These stub functions replace the game mechanic functions that were removed.
// All game logic has been disabled to make the board fully manual.

window.CardEffects = {
    getAvailableBlockers: () => [],
    canBlock: () => false,
    hasCardName: () => false,
    canAttackOnTurnPlayed: () => false,
    canAttackCharactersOnTurnPlayed: () => false,
    hasKeyword: () => false,
    normalizeKeyword: (kw) => kw
};

function createCardInstance(card) {
    return { ...card, instanceId: `card-${Math.random()}` };
}

function getCardPlayCost(card) {
    return Number(card.cost ?? card.playCost ?? 0);
}

function getCardEffectiveCost(card) {
    return getCardPlayCost(card);
}

// =========================
// Online Stuff
// =========================

const urlParams = new URLSearchParams(window.location.search);

const gameMode = urlParams.get("mode") || "local";
const roomCode = urlParams.get("room");
// Spectators connect with no player slot (?spectate=1). They only ever read the
// public board of BOTH players and can never write to the match.
const isSpectator = urlParams.get("spectate") === "1";
const playerSlot = urlParams.get("player");

const isOnlineMatch = gameMode === "online";
window.isSpectatorMode = isSpectator;
// Tag the mode so the mobile CSS can treat Practice (you control both hands) and
// Online (the opponent's hand is hidden) differently.
document.documentElement.classList.add(isOnlineMatch ? "mode-online" : "mode-practice");
// Player display names. Default to "Player 1/2" until the real nicknames arrive
// from the match's players node (subscribeToPlayerNames), then get replaced.
const onlinePlayerLabels = {
    p1: "Player 1",
    p2: "Player 2"
};

let onlineMultiplayerService = null;
let onlineFirebaseApp = null;
let onlineMatchUnsubscribe = null;
let onlineNamesUnsubscribe = null;
let onlinePrivateUnsubscribe = null;
// Spectator view of BOTH players' private zones (hand/deck/life), so a spectator
// sees every card face-up. { p1, p2 } raw private states, either may be null.
let spectatorPrivate = { p1: null, p2: null };
let onlineSpectatorPrivateUnsub = null;
let onlineUser = null;
let onlinePublicState = null;
let onlinePrivateState = null;
let lastOnlineTurnKey = null;
let onlineProcessedTurnKey = null;
let onlineLastRevealKey = null;
let onlineMulliganResolveInFlight = false;
let onlineLastAttackKey = null;
let onlineActiveAttackId = null;
let onlineProcessedDefenderAttackEffectId = null;
let onlineShownGameOverKey = null;
let onlinePendingWinnerSlot = null;
let onlineLastRawPhase = null;   // last phase the match document reported

if (isOnlineMatch) {
    console.log("Online match loaded.");
    console.log("Room code:", roomCode);
    console.log("Player slot:", playerSlot);
}

const onlineMatchInfo = document.getElementById("onlineMatchInfo");

if (isOnlineMatch) {
    updateOnlineMatchInfo();
}

function getPlayerKeyFromOnlineSlot(slot) {
    if (slot === "p1") return "player1";
    if (slot === "p2") return "player2";

    return null;
}

function getPlayerKey(player) {
    if (!player || !gameState) return null;
    if (player === gameState.player1) return "player1";
    if (player === gameState.player2) return "player2";
    return null;
}

function getOnlineSlotFromPlayerKey(playerKey) {
    if (playerKey === "player1") return "p1";
    if (playerKey === "player2") return "p2";

    return null;
}

function isCurrentOnlinePlayer() {
    return Boolean(onlinePublicState?.currentPlayer && onlinePublicState.currentPlayer === playerSlot);
}

function getOwnOnlinePlayerKey() {
    return getPlayerKeyFromOnlineSlot(playerSlot);
}

function isOwnOnlinePlayer(player) {
    return isOnlineMatch && player && getOwnOnlinePlayerKey() && player === gameState?.[getOwnOnlinePlayerKey()];
}

// In an online match (and not spectating), this is the OTHER seat — the opponent.
// Their life pile and DON!! are shown as compact indicators (a life heart + an
// active/rested DON tally) instead of full cards, to save board space. Yours and
// a spectator's view always render the real cards.
function isOnlineOpponent(player) {
    return isOnlineMatch && !isSpectator && Boolean(player) && !isOwnOnlinePlayer(player);
}

function getOnlinePublicPlayerKey(playerKey) {
    return playerKey === "player1" ? "player1" : "player2";
}

// The top card of a deck can be revealed to its owner only ("self") or to both
// players ("both"): player.deckTopReveal = { id: <that card's instanceId>, to }.
// It belongs to THAT card - once it leaves the top (drawn, moved, shuffled away)
// the reveal is over. Returns "self" | "both" | null.
function deckTopRevealOf(player) {
    const reveal = player?.deckTopReveal;
    const deck = player?.deck;
    const top = Array.isArray(deck) ? deck[deck.length - 1] : null;
    if (!reveal || !top || !top.instanceId || top.instanceId !== reveal.id) return null;
    return reveal.to === "both" ? "both" : "self";
}

// The opponent only learns a "both" reveal: their top card arrives in the public
// state and goes on top of the face-down stack of hidden cards.
function applyPublicTopReveal(player, publicPlayer) {
    player.deckTopReveal = null;
    const card = publicPlayer?.revealedTopCard;
    if (!card || !player.deck.length) return;
    const top = hydrateCard({ ...card, faceUp: true });
    player.deck[player.deck.length - 1] = top;
    player.deckTopReveal = { id: top.instanceId, to: "both" };
}

function createHiddenCards(count, tags) {
    // tags: the owner's highlight tags for these cards, in order (hand only).
    // Firebase can hand an array back as an object, so accept both.
    const list = Array.isArray(tags) ? tags : (tags && typeof tags === "object" ? Object.values(tags) : []);
    return Array.from({ length: Number(count || 0) }, (_, index) => {
        const card = { instanceId: `hidden-${index}`, hidden: true };
        if (list[index]) card.hlTag = String(list[index]);
        return card;
    });
}

function createPublicCardSnapshot(card) {
    if (!card) return null;

    return {
        name: card.name,
        // Uploaded art is rebuilt from the viewer's own library (hydrateCard);
        // sending it would put ~90 KB per face-up life card into every board push.
        image: syncableImage(card.image),
        cardNumber: card.cardNumber,
        cardType: card.cardType,
        type: card.type,
        color: card.color,
        cost: card.cost,
        power: card.power,
        counter: card.counter,
        attribute: card.attribute,
        keywords: card.keywords || [],
        effects: card.effects || [],
        instanceId: card.instanceId,
        state: card.state || "active",
        faceUp: Boolean(card.faceUp),
        // Always say which art this is (even the default), or the opponent would
        // fall back to THEIR OWN pick for the same card number.
        artIndex: ownArtIndexRaw(card)
    };
}

function getOnlinePlayerSnapshot(playerKey) {
    return onlinePublicState?.[getOnlinePublicPlayerKey(playerKey)] || null;
}

// Setup phases where the server is still authoritative over the own player's
// zones (dealing, mulligan). Once the game reaches "main" we hand authority to
// the local client so it behaves exactly like solo play.
const ONLINE_SETUP_PHASES = new Set(["waiting", "diceRoll", "mulligan"]);

// True once the own player's zones have been locked to local authority. After
// this we NEVER overwrite the own player from an incoming Firebase update - the
// local client is the single source of truth for its own side and just pushes
// changes out. This is what stops the "echo of my previous action reverts my
// current action" race (e.g. playing a second character was undone by the echo
// of the first, or life edits snapping back).
let ownStateLockedToLocal = false;

function applyBoardToPlayer(player, boardJson) {
    const board = safeParseJson(boardJson, null);
    if (!board) return;
    // Rebuild artwork locally - it is intentionally not transmitted.
    player.leader = hydrateCard(board.leader || null);
    // Dual Leader: the linked twin of the (stats) leader, if this deck has one.
    player.leader2 = hydrateCard(board.leader2 || null);
    player.characters = hydrateCards(board.characters || []);
    player.stage = hydrateCard(board.stage || null);
    player.trash = hydrateCards(board.trash || []);
    player.extraFaceUp = hydrateCards(board.extraFaceUp || []);
    player.extraFaceDown = hydrateCards(board.extraFaceDown || []);
    player.extraSlotA = hydrateCards(board.extraSlotA || []);
    player.extraSlotB = hydrateCards(board.extraSlotB || []);
    player.tokens = hydrateCards(board.tokens || []);
    // Annotations carry no card data, so they need no hydration - just keep them
    // on the player so renderOnlineGameState can hand the opponent's to
    // manual-play for drawing.
    player.annotations = board.annotations || null;

    // tokenTypes is STATIC per-deck configuration, not live board state: it is
    // the menu of tokens a deck can make, and it never changes during a match.
    // A match document written before tokens existed (or by a client that hasn't
    // pushed its board yet) reports an empty list, and blindly assigning that
    // wiped the token zone a split second after every page load - the tokens
    // "flashed then vanished". So an empty remote list is treated as "no
    // information" and never clobbers a list we already know.
    const remoteTokenTypes = hydrateCards(board.tokenTypes || []);
    if (remoteTokenTypes.length > 0 || !Array.isArray(player.tokenTypes)) {
        player.tokenTypes = remoteTokenTypes;
    }
    player.floatingDon = Array.isArray(board.floatingDon) ? board.floatingDon : [];
    player.don = Number(board.don || 0);
    player.restedDon = Number(board.restedDon || 0);
    // Custom DON!! deck size + card numbers so the opponent's DON!! render with
    // the right count AND the right (shared) art. Own player keeps its
    // locally-applied deck; only apply from the board when it carries a value.
    if (Number(board.donMax) > 0) player.donMax = Number(board.donMax);
    if (Array.isArray(board.donNums)) {
        player.donNums = board.donNums;
        // Their custom DON!! art comes from the library by number - fetch it if
        // it isn't loaded (the board only loads the decks' cards up front).
        window.requestGameCards?.(board.donNums.filter(Boolean));
    }
    if (typeof board.extraRow === "boolean") player.extraRow = board.extraRow;
    // Rebuilt from the counts by getDonSlots if absent or inconsistent.
    player.donOrder = Array.isArray(board.donOrder) ? board.donOrder : null;
}

function applyOnlinePlayerState(playerKey) {
    const publicPlayer = getOnlinePlayerSnapshot(playerKey);
    const player = gameState?.[playerKey];

    if (!publicPlayer || !player) return;

    const isOwnPlayer = playerKey === getOwnOnlinePlayerKey();
    player.name = playerKey === "player1" ? onlinePlayerLabels.p1 : onlinePlayerLabels.p2;
    player.donDeck = Number(publicPlayer.tokenDeckCount ?? 10);
    player.turns = Number(publicPlayer.turns || 0);

    // Spectators see BOTH sides fully revealed - hand, life and board all face-up.
    if (isSpectator) {
        applySpectatorPlayerState(player, playerKey, publicPlayer);
        return;
    }

    if (isOwnPlayer) {
        const phase = onlinePublicState?.phase;
        const inSetup = ONLINE_SETUP_PHASES.has(phase);

        // Locked to local authority: ignore this echo entirely.
        if (ownStateLockedToLocal && !inSetup) return;

        // Bootstrap (and, during setup, keep re-applying) the own player's state
        // from the server so the initial deal and mulligan land correctly.
        const zones = safeParseJson(onlinePrivateState?.zonesJson, null)
            || (onlinePrivateState && (onlinePrivateState.hand || onlinePrivateState.deck || onlinePrivateState.life)
                ? { hand: onlinePrivateState.hand, deck: onlinePrivateState.deck, life: onlinePrivateState.life }
                : null);

        // Don't lock until the private zones have actually arrived - otherwise
        // we'd freeze an empty hand/deck/life.
        if (!zones) return;

        applyBoardToPlayer(player, publicPlayer.boardJson);
        player.hand = hydrateCards(zones.hand || []);
        player.deck = hydrateCards(zones.deck || []);
        player.life = hydrateCards(zones.life || []);
        player.deckTopReveal = zones.deckTopReveal || null;
        player.lifeLaidFor = zones.lifeLaidFor || null;

        // Self-heal the token menu for matches whose document was written before
        // tokens existed: rebuild it from the deck this player actually chose.
        // The next board sync pushes it up, so the opponent sees it too.
        if (!player.tokenTypes?.length) {
            const deckTokens = onlinePrivateState?.selectedDeck?.tokens;
            if (Array.isArray(deckTokens) && deckTokens.length) {
                player.tokenTypes = resolveTokenTypes(deckTokens);
            }
        }

        if (!inSetup) {
            ownStateLockedToLocal = true;
        }
        return;
    }

    // Opponent: always apply their authoritative snapshot. Their hand/deck/life
    // stay hidden (counts only), with any revealed life cards shown.
    applyBoardToPlayer(player, publicPlayer.boardJson);

    player.hand = createHiddenCards(publicPlayer.handCount, publicPlayer.handIds);
    player.deck = createHiddenCards(publicPlayer.deckCount);
    player.life = createHiddenCards(publicPlayer.lifeCount);

    // Highlight the opponent's just-from-Life cards. We only know HOW MANY (the
    // hand is hidden), so flag that many backs at the end of the hand.
    const lifeTriggers = Number(publicPlayer.lifeTriggerCount || 0);
    for (let i = 0; i < lifeTriggers && i < player.hand.length; i++) {
        player.hand[player.hand.length - 1 - i].fromLife = true;
    }

    (publicPlayer.faceUpLifeCards || []).forEach(entry => {
        const index = Number(entry.index);
        if (index >= 0 && index < player.life.length && entry.card) {
            player.life[index] = hydrateCard({ ...entry.card, faceUp: true });
        }
    });

    applyPublicTopReveal(player, publicPlayer);
}

// Reveal a player fully for a spectator: board from the public snapshot, hand /
// life from their private state (subscribed to directly), everything face-up.
function applySpectatorPlayerState(player, playerKey, publicPlayer) {
    applyBoardToPlayer(player, publicPlayer.boardJson);

    const slot = getOnlineSlotFromPlayerKey(playerKey);   // "p1" | "p2"
    const rawPriv = slot ? spectatorPrivate?.[slot] : null;
    const reveal = (cards) => hydrateCards(cards || []).map(c => (c ? { ...c, faceUp: true } : c));

    if (rawPriv) {
        const zones = safeParseJson(rawPriv.zonesJson, null) || {
            hand: rawPriv.hand || [], deck: rawPriv.deck || [], life: rawPriv.life || []
        };
        player.hand = reveal(zones.hand);
        player.deck = hydrateCards(zones.deck || []);   // deck stays a face-down stack
        player.life = reveal(zones.life);
        player.deckTopReveal = zones.deckTopReveal || null;   // a revealed top card shows
    } else {
        // Private state hasn't arrived yet - fall back to hidden counts so the
        // zones aren't empty for the first instant of spectating.
        player.hand = createHiddenCards(publicPlayer.handCount, publicPlayer.handIds);
        player.deck = createHiddenCards(publicPlayer.deckCount);
        player.life = createHiddenCards(publicPlayer.lifeCount);
        applyPublicTopReveal(player, publicPlayer);
    }

    // Any face-down cards sitting on the board are revealed for spectators too.
    const face = (card) => (card ? { ...card, faceUp: true } : card);
    player.leader = face(player.leader);
    player.leader2 = face(player.leader2);
    player.stage = face(player.stage);
    player.characters = (player.characters || []).map(face);
    player.extraFaceUp = (player.extraFaceUp || []).map(face);
    player.extraFaceDown = (player.extraFaceDown || []).map(face);
    player.extraSlotA = (player.extraSlotA || []).map(face);
    player.extraSlotB = (player.extraSlotB || []).map(face);
    player.trash = (player.trash || []).map(face);
    player.tokens = (player.tokens || []).map(face);
}

// Set while a card is mid-drag and an online state update wanted to re-render.
// A full re-render during a drag rebuilds the hand/board and DESTROYS the element
// being dragged - the browser then never fires `dragend`, so the page looks
// frozen (you can't click) even though chat keeps updating. We defer the render
// and flush it the moment the drag ends. THIS is the "freezes when I drag a card
// in an online match" bug.
let pendingOnlineRender = false;

// A render that rebuilds card DOM must not run mid-drag: it destroys the element
// being dragged, so the browser never fires dragend/drop and the drag sticks.
// renderOnlineGameState is the funnel for incoming opponent updates, but some
// paths (notably maybeRunOnlineTurnStart) call the zone renderers DIRECTLY, so we
// guard those too. To make sure a stuck flag can never freeze the board forever,
// this is paired with the pointer-release recovery in flushDeferredRenderOnDragEnd
// (a mouseup/pointerup — which never fires during a live drag — clears the flag).
let __dragDeferCount = 0;      // diagnostics: renders deferred during the current drag
function deferRenderDuringDrag() {
    if (isOnlineMatch && window.__ccDragActive) { pendingOnlineRender = true; __dragDeferCount++; return true; }
    return false;
}

function renderOnlineGameState() {
    if (!gameState) return;

    if (window.__ccDragActive) { pendingOnlineRender = true; __dragDeferCount++; return; }

    clearHandSelection();
    clearBoardSelection();
    clearSelectedCardActions();
    clearSelectedBoardActions();

    // Reflect each seat's extra-row choice (the opponent's arrives via sync).
    applyExtraRowLayout();
    applyAllCosmetics();
    updateDonDisplay();
    renderDecks();
    renderDonDecks();
    renderLifeCards();
    renderLeaders();
    renderHands();
    renderCharacters();
    renderTrash();
    renderStages();
    renderExtraPiles();
    window.renderFloatingDon?.();

    // Draw whatever the opponent has drawn. Must come after the zone renders,
    // since annotations anchor to card elements those renders rebuild.
    if (isSpectator) {
        // A spectator has no "own" side, so show BOTH players' notes/arrows
        // (merged) as remote annotations. Notes are keyed by card instance id, so
        // merging the two note maps is safe; arrows just concatenate.
        const a1 = gameState.player1?.annotations || null;
        const a2 = gameState.player2?.annotations || null;
        window.manualPlay?.setRemoteAnnotations?.({
            notes: { ...(a1?.notes || {}), ...(a2?.notes || {}) },
            arrows: [ ...(a1?.arrows || []), ...(a2?.arrows || []) ]
        });
    } else {
        const foeKey = getOwnOnlinePlayerKey() === "player1" ? "player2" : "player1";
        window.manualPlay?.setRemoteAnnotations?.(gameState[foeKey]?.annotations || null);
    }
}

// When a drag ends (dropped, or cancelled with Esc/dragend), flush any online
// state render we deferred while it was in progress, so the board catches up with
// whatever the opponent did during the drag. Runs on a microtask so manual-play's
// own dragend handler has already cleared window.__ccDragActive.
(function flushDeferredRenderOnDragEnd() {
    const flush = () => setTimeout(() => {
        if (pendingOnlineRender && !window.__ccDragActive) {
            pendingOnlineRender = false;
            renderOnlineGameState();
        }
    }, 0);
    // Per-drag diagnostic breadcrumb: captures how many renders got deferred, the
    // DOM size (spots a DOM explosion), and whether the flag actually cleared
    // (spots a stuck drag). Read after a freeze with:
    //   localStorage.getItem("cc_drag_debug")
    const breadcrumb = (label) => {
        try {
            localStorage.setItem("cc_drag_debug", JSON.stringify({
                at: label,
                deferredRenders: __dragDeferCount,
                domElements: document.getElementsByTagName("*").length,
                flagStillActive: !!window.__ccDragActive,
                pending: pendingOnlineRender,
                ver: window.APP_VERSION || "?",
                mp: window.__ccMPVer || "?",
                t: Date.now()
            }));
        } catch (_) {}
        __dragDeferCount = 0;
    };
    document.addEventListener("dragend", () => { breadcrumb("dragend"); flush(); }, true);
    document.addEventListener("drop", () => { breadcrumb("drop"); flush(); }, true);

    // SAFE stuck-flag recovery. The freeze the user hit was: a drag ends WITHOUT
    // firing dragend/drop (e.g. its source got removed, or the native drag was
    // cancelled), so __ccDragActive stays true and every online render is deferred
    // forever — a frozen board that only a refresh clears. A pointer/mouse release
    // is safe to recover on because the browser does NOT dispatch mouseup/pointerup
    // while a native HTML5 drag is actually in progress — so if we receive one while
    // the flag is set, the drag is already over. This never clears a live drag, so
    // it can't cause the mid-drag destruction that a naive timer-based clear would.
    const recover = () => {
        if (!window.__ccDragActive) return;
        window.__ccDragActive = false;
        breadcrumb("recover");
        flush();
    };
    document.addEventListener("mouseup", recover, true);
    document.addEventListener("pointerup", recover, true);
})();

function applyOnlineStateToGame() {
    if (!isOnlineMatch || !gameState || !onlinePublicState?.player1 || !onlinePublicState?.player2) {
        return;
    }

    const currentPlayerKey = getPlayerKeyFromOnlineSlot(onlinePublicState.currentPlayer);

    applyOnlinePlayerState("player1");
    applyOnlinePlayerState("player2");

    gameState.currentPlayer = currentPlayerKey ? gameState[currentPlayerKey] : null;
    gameState.currentPhase = onlinePublicState.phase || "main";
    gameState.turnNumber = Number(onlinePublicState.turnNumber || 1);

    renderOnlineGameState();
    updateOnlinePhaseButton();
    receivePendingGifts();
}

function updateOnlineMatchInfo() {
    if (!onlineMatchInfo) return;

    onlineMatchInfo.classList.remove("hidden");

    const currentPlayer = onlinePublicState?.currentPlayer;
    const currentPlayerText = currentPlayer
        ? onlinePlayerLabels[currentPlayer] || currentPlayer.toUpperCase()
        : "Waiting";
    const phaseText = onlinePublicState?.phase || "Waiting";
    const turnText = onlinePublicState?.turnNumber ?? "-";
    const dice = onlinePublicState?.setup?.dice || {};
    const firstPlayer = onlinePublicState?.firstPlayer ||
        onlinePublicState?.setup?.turnChoice?.firstPlayer ||
        null;
    const secondPlayer = onlinePublicState?.secondPlayer ||
        onlinePublicState?.setup?.turnChoice?.secondPlayer ||
        null;
    const turnOrderText = firstPlayer && secondPlayer
        ? `Order: ${onlinePlayerLabels[firstPlayer] || firstPlayer.toUpperCase()} first, ${onlinePlayerLabels[secondPlayer] || secondPlayer.toUpperCase()} second`
        : "Order: Not chosen";
    const setupText = onlinePublicState?.phase === "diceRoll"
        ? `Rolls: P1 ${dice.p1Roll || "-"} / P2 ${dice.p2Roll || "-"}${dice.tie ? " (tie)" : ""}`
        : `Turn #: ${turnText}`;

    onlineMatchInfo.textContent = [
        `Online Room: ${roomCode || "Unknown"}`,
        `You are ${(playerSlot || "unknown").toUpperCase()}`,
        `Turn: ${currentPlayerText}`,
        `Phase: ${phaseText}`,
        turnOrderText,
        setupText
    ].join(" | ");
}

function applyOnlinePublicState(publicState = {}) {
    if (!isOnlineMatch) return;

    onlinePublicState = {
        phase: publicState.phase || "main",
        currentPlayer: publicState.currentPlayer || null,
        turnNumber: Number(publicState.turnNumber || 1),
        winner: publicState.winner || null,
        gameOverReasonTitle: publicState.gameOverReasonTitle || null,
        gameOverReasonText: publicState.gameOverReasonText || null,
        firstPlayer: publicState.firstPlayer || null,
        secondPlayer: publicState.secondPlayer || null,
        playerTurns: publicState.playerTurns || { p1: 0, p2: 0 },
        setup: publicState.setup || {},
        // Firebase can hand an array back as an {0:..,1:..} object.
        revealedCards: Array.isArray(publicState.revealedCards)
            ? publicState.revealedCards.filter(Boolean)
            : Object.values(publicState.revealedCards || {}).filter(Boolean),
        currentAttack: publicState.currentAttack || null,
        highlights: normalizeHighlights(publicState.highlights),
        gameId: publicState.gameId || null,              // per dealt game (win/loss record)
        friendly: publicState.friendly === true,          // both agreed: off every record (see answerOffer)
        turnStartedAt: Number(publicState.turnStartedAt) || 0,   // game clock
        clock: publicState.clock || null,                         // game clock banks { total, p1, p2 }
        player1: publicState.player1 || null,
        player2: publicState.player2 || null
    };

    // A freshly dealt Quick match game: put my ladder rating in the room (once).
    maybeWriteLadderSnapshot();
    // ...and add the deck I brought to the play stats (once per game, any room).
    maybeRecordDeckStats();

    // Self-heal a mulligan deadlock: if BOTH players are marked done but the
    // phase is still "mulligan" (they both decided at the same instant, so
    // neither write saw the other and neither advanced the phase), finish the
    // transition to main. Idempotent + guarded on the server, so it's safe for
    // both clients to attempt it. Spectators never write.
    if (!isSpectator && onlinePublicState.phase === "mulligan" && !onlineMulliganResolveInFlight) {
        const m = onlinePublicState.setup?.mulligan || {};
        if (m.p1?.done && m.p2?.done) {
            onlineMulliganResolveInFlight = true;
            Promise.resolve(onlineMultiplayerService?.resolveMulliganIfBothDone?.(roomCode))
                .catch(error => console.warn("Mulligan self-heal failed:", error))
                .finally(() => { onlineMulliganResolveInFlight = false; });
        }
    }

    // Hide both hands during the dice-roll / turn-order-choice step. Hands are
    // dealt at match start, but you shouldn't be looking at them while deciding
    // who goes first - that's a mulligan-phase decision. The class is dropped
    // once the match reaches mulligan/main.
    document.body.classList.toggle(
        "online-choosing-turn",
        isOnlineMatch && onlinePublicState.phase === "diceRoll"
    );

    const turnKey = `${onlinePublicState.currentPlayer}:${onlinePublicState.turnNumber}:${onlinePublicState.phase}`;
    const turnStartKey = `${onlinePublicState.currentPlayer}:${onlinePublicState.turnNumber}`;

    if (lastOnlineTurnKey && turnKey !== lastOnlineTurnKey) {
        addGameLog(
            `Online state updated: ${onlinePlayerLabels[onlinePublicState.currentPlayer] || "Waiting"} ` +
            `- ${onlinePublicState.phase}, turn ${onlinePublicState.turnNumber}.`
        );
    }

    lastOnlineTurnKey = turnKey;

    // A rematch re-deals the match: the phase drops back to diceRoll with the
    // winner cleared. Every zone, hand and deck is new, so reload rather than
    // trying to unpick the finished game's local state in place. The same goes
    // for any re-deal of a game that was already being played (it used to keep
    // this page's DON!!, turn counters and "turn already started" marker from the
    // old game, so the new game's first turn could be skipped).
    const rawPhase = publicState.phase || null;
    const wasPlaying = onlineLastRawPhase && !ONLINE_SETUP_PHASES.has(onlineLastRawPhase);
    onlineLastRawPhase = rawPhase || onlineLastRawPhase;
    if (rawPhase === "diceRoll" && !onlinePublicState.winner &&
        (onlineShownGameOverKey || wasPlaying)) {
        stopRematchWatch();
        window.location.reload();
        return;
    }

    applyOnlineStateToGame();
    applyHighlights();   // reflect the synced highlights on the freshly-rendered board
    updateOnlineMatchInfo();
    renderOnlineSetupOverlay();
    // Nothing used to call this, so a finished match (including a concede) was
    // written to the match document and then ignored by both clients.
    handleOnlineGameOver();
    maybeRunOnlineTurnStart(turnStartKey);
    maybeAutoLayOnlineLife();
    showOnlineRevealedCards();
    maybeAnnounceOwnTurn();
    announceOnlineTurnOrder();
    syncSpectateRegistry();
}

// Once turn order is decided (the dice winner chose), tell BOTH players whether
// they go first or second. Without this the player who DIDN'T pick had no idea.
let onlineTurnOrderAnnounced = false;
function announceOnlineTurnOrder() {
    if (!isOnlineMatch || isSpectator) return;
    const first = onlinePublicState?.firstPlayer;
    if (!first) { onlineTurnOrderAnnounced = false; return; }
    if (onlineTurnOrderAnnounced) return;
    onlineTurnOrderAnnounced = true;

    const youFirst = first === playerSlot;
    showTurnBanner(
        youFirst ? "YOU GO FIRST" : "YOU GO SECOND",
        youFirst ? "Take the first turn" : "Your opponent takes the first turn",
        "turn"
    );
    addGameLog(youFirst
        ? "Turn order decided: you go FIRST."
        : "Turn order decided: you go SECOND.");
}

// Keep the public "active games" list (used by the Spectate menu) in step with
// this match. Only players maintain it, never spectators. The entry is created
// once the game is live, its phase/turn refreshed as play advances, and removed
// when the game ends so it drops off the list.
let activeGameRegistered = false;
let lastActiveGameTouchKey = null;

// Note this room on this device so its data can be cleaned up later (see
// js/firebase/roomCleanup.js). Nothing else can find a finished or private room:
// browsers can't list rooms, and a finished game drops off the public list.
let ownRoomRemembered = false;
function rememberOwnRoom() {
    if (ownRoomRemembered || !roomCode) return;
    ownRoomRemembered = true;
    try {
        const key = "cc_mp_rooms_v1";
        const rooms = JSON.parse(localStorage.getItem(key) || "{}") || {};
        rooms[String(roomCode).trim().toUpperCase()] = Date.now();
        const codes = Object.keys(rooms).sort((a, b) => rooms[a] - rooms[b]);
        codes.slice(0, Math.max(0, codes.length - 300)).forEach(code => delete rooms[code]);
        localStorage.setItem(key, JSON.stringify(rooms));
    } catch (_) { /* storage unavailable - the room just won't be cleaned by this device */ }
}

function syncSpectateRegistry() {
    if (isSpectator || !onlineMultiplayerService || !onlinePublicState) return;
    rememberOwnRoom();

    const phase = onlinePublicState.phase;

    if (phase === "gameOver") {
        if (activeGameRegistered) {
            activeGameRegistered = false;
            onlineMultiplayerService.removeActiveGame(roomCode).catch(() => {});
        }
        return;
    }

    // Only list games that have actually begun (past the waiting lobby).
    if (phase === "waiting") return;

    if (!activeGameRegistered) {
        activeGameRegistered = true;
        onlineMultiplayerService.registerActiveGame(roomCode, {
            phase,
            turnNumber: onlinePublicState.turnNumber,
            status: "started"
        }).catch(() => { activeGameRegistered = false; });
        return;
    }

    const touchKey = `${phase}:${onlinePublicState.turnNumber}:${onlinePublicState.currentPlayer}`;
    if (touchKey !== lastActiveGameTouchKey) {
        lastActiveGameTouchKey = touchKey;
        onlineMultiplayerService.touchActiveGame(roomCode, {
            phase,
            turnNumber: onlinePublicState.turnNumber
        }).catch(() => {});
    }
}

function removeOnlineTurnChoiceButtons() {
    document.getElementById("onlineTurnChoiceButtons")?.remove();
}

function removeOnlineMulliganButtons() {
    document.getElementById("onlineMulliganButtons")?.remove();
}

// ── Online setup overlay ─────────────────────────────────
// Every pre-game step (dice roll, turn choice, mulligan) used to render into a
// ".phase-controls" element that does not exist anywhere in self.html, so each
// of those builders silently returned and a match sat on "Phase: diceRoll |
// Turn: Waiting" forever with no way to advance. This overlay owns its own DOM
// and is rebuilt from the live public state every time it changes, so it can
// never fall out of sync with the match.

function removeOnlineSetupOverlay() {
    document.getElementById("onlineSetupOverlay")?.remove();
}

function buildSetupButton(label, onClick, variant = "primary") {
    const button = document.createElement("button");
    button.className = `setup-overlay-btn ${variant}`;
    button.textContent = label;
    button.addEventListener("click", onClick);
    return button;
}

function renderOnlineSetupOverlay() {
    // Spectators never take part in setup (dice/turn choice/mulligan). Showing
    // them the overlay would render buttons that write to the match.
    if (!isOnlineMatch || !onlinePublicState || isSpectator) {
        removeOnlineSetupOverlay();
        return;
    }

    const phase = onlinePublicState.phase;

    // Setup is over once the match reaches normal play.
    if (phase !== "diceRoll" && phase !== "mulligan") {
        removeOnlineSetupOverlay();
        return;
    }

    removeOnlineSetupOverlay();

    const overlay = document.createElement("div");
    overlay.id = "onlineSetupOverlay";
    overlay.className = "setup-overlay";

    const card = document.createElement("div");
    card.className = "setup-overlay-card";

    const heading = document.createElement("h2");
    const body = document.createElement("div");
    body.className = "setup-overlay-body";
    const actions = document.createElement("div");
    actions.className = "setup-overlay-actions";

    if (phase === "diceRoll") {
        renderDiceRollStep(heading, body, actions);
    } else {
        renderMulliganStep(heading, body, actions);
    }

    card.appendChild(heading);
    card.appendChild(body);
    card.appendChild(actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
}

function renderDiceRollStep(heading, body, actions) {
    const dice = onlinePublicState?.setup?.dice || {};
    const ownRoll = dice[`${playerSlot}Roll`];
    const foeSlot = playerSlot === "p1" ? "p2" : "p1";
    const foeRoll = dice[`${foeSlot}Roll`];
    const winner = dice.winner;

    // Rematch, or game 2+ of a tournament series: no dice roll - the loser of the
    // last game just picks turn order.
    if (dice.rematchLoser) {
        heading.textContent = dice.seriesGame
            ? `Game ${dice.seriesGame} — choose turn order`
            : "Rematch — choose turn order";
        const status = document.createElement("p");
        status.className = "setup-overlay-status";
        if (dice.rematchLoser === playerSlot) {
            status.textContent = "You lost the last game — choose who goes first.";
            body.appendChild(status);
            actions.appendChild(buildSetupButton("Go 1st", () => handleOnlineTurnChoice("first")));
            actions.appendChild(buildSetupButton("Go 2nd", () => handleOnlineTurnChoice("second"), "secondary"));
        } else {
            status.textContent = "You won last game — waiting for your opponent to choose who goes first…";
            body.appendChild(status);
        }
        return;
    }

    heading.textContent = "Roll for turn order";

    const rolls = document.createElement("div");
    rolls.className = "setup-dice-rolls";
    rolls.innerHTML = `
        <div class="setup-die"><span>You</span><strong>${ownRoll ?? "–"}</strong></div>
        <div class="setup-die"><span>Opponent</span><strong>${foeRoll ?? "–"}</strong></div>
    `;
    body.appendChild(rolls);

    const status = document.createElement("p");
    status.className = "setup-overlay-status";

    // A tie wipes both rolls so each player rolls again.
    if (dice.tie) {
        status.textContent = `Tied on ${ownRoll ?? "?"} — both players roll again.`;
        body.appendChild(status);
        actions.appendChild(buildSetupButton("Roll D12", handleOnlineDiceRoll));
        return;
    }

    if (!winner) {
        status.textContent = ownRoll
            ? "Waiting for your opponent to roll…"
            : "Roll a D12. The higher roll chooses who goes first.";
        body.appendChild(status);

        if (!ownRoll) {
            actions.appendChild(buildSetupButton("Roll D12", handleOnlineDiceRoll));
        }
        return;
    }

    if (winner === playerSlot) {
        status.textContent = `You won the roll ${ownRoll}–${foeRoll}. Choose your turn order.`;
        body.appendChild(status);
        actions.appendChild(buildSetupButton("Go 1st", () => handleOnlineTurnChoice("first")));
        actions.appendChild(buildSetupButton("Go 2nd", () => handleOnlineTurnChoice("second"), "secondary"));
        return;
    }

    status.textContent = `Opponent won the roll ${foeRoll}–${ownRoll}. Waiting for them to choose…`;
    body.appendChild(status);
}

function renderMulliganStep(heading, body, actions) {
    const mulligan = onlinePublicState?.setup?.mulligan || {};
    const ownDone = Boolean(mulligan[playerSlot]?.done);

    heading.textContent = "Mulligan";
    hideMulliganSidePreview(); // clear any stale hover preview on re-render

    const status = document.createElement("p");
    status.className = "setup-overlay-status";

    if (ownDone) {
        status.textContent = "Waiting for your opponent to decide…";
        body.appendChild(status);
        return;
    }

    status.textContent = "Keep your opening hand, or shuffle it back and draw a new one.";
    body.appendChild(status);

    // Show your opening hand in the overlay so it's readable on a phone (you can't
    // hover to preview). Tap a card to zoom it full-screen.
    const ownKey = typeof getOwnOnlinePlayerKey === "function" ? getOwnOnlinePlayerKey() : null;
    const hand = (ownKey && gameState && gameState[ownKey] && Array.isArray(gameState[ownKey].hand))
        ? gameState[ownKey].hand : [];
    if (hand.length) {
        const handRow = document.createElement("div");
        handRow.className = "mull-hand";
        handRow.style.cssText = "display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin:10px 0;max-height:46vh;overflow:auto;";
        hand.forEach(card => {
            const img = document.createElement("img");
            img.src = cardArtSrc(card);
            img.alt = String(card && card.name || "");
            img.style.cssText = "height:130px;width:auto;border-radius:7px;cursor:pointer;box-shadow:0 3px 10px rgba(0,0,0,.55);";
            attachMulliganCardPreview(img); // hover = big preview on the right; tap = full-screen
            handRow.appendChild(img);
        });
        body.appendChild(handRow);
    }

    actions.appendChild(buildSetupButton("Keep Hand", () => handleOnlineMulligan(false)));
    actions.appendChild(buildSetupButton("Mulligan", () => handleOnlineMulligan(true), "secondary"));
}

function showOnlineRevealedCards() {
    const revealedCards = onlinePublicState?.revealedCards || [];

    if (!revealedCards.length) return;

    const latestReveal = revealedCards[revealedCards.length - 1];
    const cards = latestReveal.cards || [];

    const revealKey = latestReveal.id || `${latestReveal.player}:${cards.map(card => card.instanceId || card.cardNumber || card.name).join(",")}`;

    if (!cards.length || onlineLastRevealKey === revealKey) return;

    onlineLastRevealKey = revealKey;

    // Card names render as hoverable yellow chips (preview on hover) via
    // addGameLog. `verb` lets other actions (e.g. "declared the effect of") reuse
    // the same chip rendering instead of the fixed "revealed:".
    addGameLog(
        `${onlinePlayerLabels[latestReveal.player] || "Player"} ${latestReveal.verb || "revealed:"}`,
        cards.map(card => ({ name: card.name, image: revealedCardImage(card) }))
    );
}

// Reveals don't carry uploaded art (see publishOnlineReveal) - look the card up
// in this browser's library by number, in the art its owner picked.
function revealedCardImage(card) {
    if (!card) return cardBackImage;
    if (card.image && !card.cardNumber) return card.image;
    const local = card.cardNumber
        ? (onlineMultiplayerService?.hydrateSyncedCard?.({ ...card, image: card.image || undefined }) || card)
        : card;
    return cardArtSrc(local);
}

// Reveal a card to the opponent (from a deck/peek/trash viewer). Online: writes
// to the shared reveal log so BOTH players get the "revealed X" entry (with a
// hover preview). Solo: just logs it locally.
// Drop the "just from Life" highlight from a player's hand cards (called when
// that player ends their turn).
function clearFromLifeHighlights(player) {
    (player?.hand || []).forEach(card => { if (card) delete card.fromLife; });
}

// At game start, lay a player's Life equal to their leader's life value (from the
// top of the deck, face-down). Returns { laid, needsManual } - needsManual is
// true when the leader has NO life value set (the player must deal life manually
// and probably wants to set it in the card editor).
function autoLayLifeForPlayer(player, { topUp = false } = {}) {
    if (!player || !player.leader) return { laid: 0, needsManual: false };
    const existing = (player.life || []).length;
    // Already has life: normally leave it alone (a reload mid-game must not lay
    // more). `topUp` is for the very start of a game, where the only life cards
    // are "start in play" picks that should count toward the leader's life.
    if (existing > 0 && !topUp) return { laid: 0, needsManual: false };

    const lifeValue = Number(player.leader.life || 0);
    if (!lifeValue || Number.isNaN(lifeValue)) return { laid: 0, needsManual: existing === 0 };

    if (!Array.isArray(player.deck)) player.deck = [];
    const laid = [];
    for (let i = existing; i < lifeValue && player.deck.length > 0; i++) {
        const card = player.deck.pop(); // top of deck = end of array (draw order)
        if (!card) break;
        card.faceUp = false;
        laid.push(card);
    }
    player.life = (player.life || []).concat(laid);
    return { laid: laid.length, needsManual: false };
}

// Lay the OWN player's life once, when an online match reaches the main phase
// (after mulligan). Guarded so it only runs a single time per game - and that is
// remembered in the player's saved zones (lifeLaidFor = the game's id), because
// the in-page flag starts over on a reload: reconnecting at 0 life used to deal a
// whole new Life.
let onlineLifeAutoLaid = false;
function maybeAutoLayOnlineLife() {
    if (!isOnlineMatch || isSpectator) return;
    const phase = onlinePublicState?.phase;
    // Reset the guard for a fresh game (still in setup).
    if (phase === "diceRoll" || phase === "waiting" || phase === "mulligan") {
        onlineLifeAutoLaid = false;
        return;
    }
    if (phase !== "main" || onlineLifeAutoLaid) return;
    if (!ownStateLockedToLocal) return; // own zones not authoritative yet

    const ownKey = getOwnOnlinePlayerKey();
    const player = ownKey ? gameState?.[ownKey] : null;
    if (!player) return;

    onlineLifeAutoLaid = true;
    const gameId = onlinePublicState?.gameId || "";
    if (gameId && player.lifeLaidFor === gameId) return;
    // A game from before lifeLaidFor existed: past the opening turns, Life was laid
    // long ago - an empty Life now means it was taken, not that it was never dealt.
    if (!player.lifeLaidFor && Number(onlinePublicState?.turnNumber || 1) > 2) {
        player.lifeLaidFor = gameId || null;
        return;
    }
    player.lifeLaidFor = gameId || null;
    const { laid, needsManual } = autoLayLifeForPlayer(player, {
        // Only at the very start of the game: "start in life" picks count toward
        // the leader's life, the rest is laid from the deck.
        topUp: Number(onlinePublicState?.turnNumber || 1) <= 1
    });
    if (laid > 0) {
        renderLifeCards();
        renderDecks();
        addGameLog(`Life set: ${laid} card${laid === 1 ? "" : "s"} placed from the top of your deck.`);
        scheduleOnlineBoardSync();
    } else if (needsManual) {
        // (This also called toast(), which doesn't exist on the game page - the
        // error stopped the rest of that update from running.)
        addGameLog("⚠ Your leader has no life value set — deal your life manually (and set the leader's life in the card editor).");
    }
}

function revealCardToOpponent(card) {
    if (!card) return;
    if (isOnlineMatch) {
        publishOnlineReveal([card]);
    } else {
        addGameLog("You revealed:", [{ name: card.name, image: card.image }]);
    }
}
window.revealCardToOpponent = revealCardToOpponent;

// ── Manual "Play Card" (hand right-click) ────────────────────────────────────
// Rests DON!! equal to the card's cost, announces + reveals the play in the log,
// and (unless "rest DON only" is on) puts the card in the zone for its type:
//   event → trash · character → character area · stage → stage (replacing any).
const PLAY_CARD_REST_ONLY_KEY = "optcgPlayCardRestOnly";
function playCardRestOnly() {
    try { return localStorage.getItem(PLAY_CARD_REST_ONLY_KEY) === "1"; } catch { return false; }
}

// The opposite of "rest DON only": play the card ONTO the field but DON'T rest
// any DON!! for its cost (a free play). Mutually exclusive with rest-only.
const PLAY_CARD_NO_COST_KEY = "optcgPlayCardNoCost";
function playCardNoCost() {
    try { return localStorage.getItem(PLAY_CARD_NO_COST_KEY) === "1"; } catch { return false; }
}

// Rest up to `cost` of a player's ACTIVE DON!!; returns how many were rested.
function restDonForCost(player, cost) {
    const want = Math.max(0, Math.floor(Number(cost) || 0));
    if (!want) return 0;
    const slots = getDonSlots(player);
    let rested = 0;
    for (let i = 0; i < slots.length && rested < want; i++) {
        if (slots[i] === "active") { slots[i] = "rested"; rested++; }
    }
    if (rested) { setDonSlots(player, slots); updateDonDisplay(); }
    return rested;
}

// Character slots shown on the board: 5, or 10 with the second row switched on.
// A card put past them sits in a hidden slot - it looked like it vanished.
function characterSlotCap(player) {
    return player?.extraRow ? 10 : 5;
}

function hasFreeCharacterSlot(player) {
    const chars = Array.isArray(player?.characters) ? player.characters : [];
    for (let i = 0; i < characterSlotCap(player); i++) if (!chars[i]) return true;
    return false;
}

// Drop a character into the first open slot on the board. False when full.
function placeCharacterCard(player, card) {
    if (!Array.isArray(player.characters)) player.characters = [];
    while (player.characters.length < 5) player.characters.push(null);
    for (let i = 0; i < characterSlotCap(player); i++) {
        if (player.characters[i]) continue;
        while (player.characters.length <= i) player.characters.push(null);
        player.characters[i] = card;
        return true;
    }
    return false;
}

// The character area is full: pick one of your characters to trash so the new
// card can take its place, as in the real game. Cancel leaves everything as it was.
function chooseCharacterToReplace(player, newCard, onChosen, cancelLabel = "Cancel — keep it in hand") {
    document.getElementById("replaceCharacterPicker")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "replaceCharacterPicker";
    overlay.className = "confirm-overlay";
    // Next tick, or the click that opened this would close it straight away.
    setTimeout(() => overlay.addEventListener("click", () => overlay.remove()), 0);

    const panel = document.createElement("div");
    panel.className = "confirm-panel replace-picker-panel";
    panel.addEventListener("click", (e) => e.stopPropagation());

    const msg = document.createElement("p");
    msg.className = "confirm-msg";
    msg.innerHTML = sanitizeLogHtml(`Your character area is full. Choose a character to <strong>trash</strong> to make room for <strong>${newCard.name || "this card"}</strong>.`);
    panel.appendChild(msg);

    const grid = document.createElement("div");
    grid.className = "replace-picker-grid";
    player.characters.slice(0, characterSlotCap(player)).forEach((card, index) => {
        if (!card) return;
        const pick = document.createElement("button");
        pick.type = "button";
        pick.className = "replace-picker-card";
        pick.title = `Trash ${card.name || "this character"}`;
        const img = document.createElement("img");
        img.src = cardArtSrc(card);
        img.alt = card.name || "Character";
        const name = document.createElement("span");
        name.textContent = card.name || "Character";
        pick.append(img, name);
        pick.addEventListener("mouseenter", () => showCardPreview(cardArtSrc(card)));
        pick.addEventListener("click", () => { overlay.remove(); onChosen(index); });
        grid.appendChild(pick);
    });
    panel.appendChild(grid);

    const row = document.createElement("div");
    row.className = "confirm-actions";
    const cancel = document.createElement("button");
    cancel.type = "button";
    cancel.className = "confirm-no";
    cancel.textContent = cancelLabel;
    cancel.addEventListener("click", () => overlay.remove());
    row.appendChild(cancel);
    panel.appendChild(row);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
}

// From a pile (the trash) straight onto the field (v297). Stage: any stage
// already there goes to the trash. Character slot: the first free slot, or -
// when they're all full - pick a character to trash and take its slot.
function playFromPileToField(player, pileKey, card, zone, after) {
    const pile = player && player[pileKey];
    if (!Array.isArray(pile) || !pile.includes(card)) return;
    const takeOut = () => {
        const index = pile.indexOf(card);
        if (index === -1) return false;
        pile.splice(index, 1);
        card.state = "active";
        if (card.attachedDon) card.attachedDon = 0;
        // Played from the deck (v301): it comes onto the field face up.
        if (pileKey === "deck") card.faceUp = true;
        return true;
    };
    const finish = (where) => {
        addGameLog(`${player.name} played ${card.name || "a card"} from the ${pileKey} to the ${where}.`, [{ name: card.name, image: card.image }]);
        renderCharacters();
        renderStages();
        renderTrash();
        if (pileKey === "deck") window.renderDecks?.();
        after?.();
        window.scheduleOnlineBoardSync?.();
        playCardSound();
    };

    if (zone === "stage") {
        const old = player.stage;
        if (!takeOut()) return;
        placeCardOnStage(player, card);   // the old stage goes to the trash
        if (old && old !== card) addGameLog(`${player.name}'s ${old.name || "stage"} went to the trash.`);
        finish("stage");
        return;
    }

    if (hasFreeCharacterSlot(player)) {
        if (!takeOut()) return;
        placeCharacterCard(player, card);
        finish("character area");
        return;
    }
    chooseCharacterToReplace(player, card, (slot) => {
        if (!pile.includes(card)) return;
        const old = player.characters[slot];
        if (!takeOut()) return;
        if (old) {
            detachDonToRested(player, old);
            (player.trash = player.trash || []).push(old);
            addGameLog(`${player.name} trashed ${old.name || "a character"} to make room.`);
        }
        player.characters[slot] = card;
        finish("character area");
    }, `Cancel — leave it in the ${pileKey === "deck" ? "deck" : "trash"}`);
}

function playCardFromHand(player, card) {
    if (!player || !card) return;
    const cost = Number(getCardPlayCost(card)) || 0;
    const activeDon = Number(player.don) || 0;
    const noCost = playCardNoCost();
    // Can't play what you can't pay for — need enough ACTIVE DON!! for the cost.
    // Skipped entirely in "no DON!! rested" mode (a free play).
    if (!noCost && cost > activeDon) {
        addGameLog(`Not enough active DON!! to play ${card.name} (needs ${cost}, has ${activeDon}).`);
        return;
    }

    // A character onto a full board: choose one to trash first (before any
    // DON!! is rested), then play into the freed slot. Cancel changes nothing.
    const playType = String(card.cardType || card.category || "").toLowerCase();
    if (playType === "character" && !playCardRestOnly() && !hasFreeCharacterSlot(player)) {
        chooseCharacterToReplace(player, card, (slot) => {
            if (!player.hand.some(c => c.instanceId === card.instanceId)) return;
            const old = player.characters[slot];
            if (old) {
                detachDonToRested(player, old);
                player.characters[slot] = null;
                (player.trash = player.trash || []).push(old);
                addGameLog(`${player.name} trashed ${old.name || "a character"} to make room.`);
                renderCharacters();
                renderTrash();
            }
            playCardFromHand(player, card);
        });
        return;
    }

    const rested = noCost ? 0 : restDonForCost(player, cost);
    const restNote = noCost
        ? (cost > 0 ? " — no DON!! rested" : "")
        : (cost > 0 ? ` — rested ${rested}${rested < cost ? `/${cost}` : ""} DON!!` : "");

    // Announce + reveal the play in the log (shows the art). Online: reveal to foe.
    addGameLog(`${player.name} played ${card.name}${restNote}.`, [{ name: card.name, image: card.image }]);
    if (isOnlineMatch) window.revealCardToOpponent?.(card);

    // "Rest DON only" mode: pay the cost + reveal, but leave the card in hand.
    if (playCardRestOnly()) {
        window.scheduleOnlineBoardSync?.();
        playCardSound();
        return;
    }

    const type = String(card.cardType || card.category || "").toLowerCase();
    const idx = player.hand.findIndex(c => c.instanceId === card.instanceId);

    if (type === "event") {
        if (idx !== -1) player.hand.splice(idx, 1);
        (player.trash = player.trash || []).push(card);
        renderTrash();
    } else if (type === "character") {
        if (idx !== -1) player.hand.splice(idx, 1);
        card.state = "active";
        if (!placeCharacterCard(player, card)) {
            player.hand.push(card);   // board full — keep it in hand
            addGameLog(`${player.name}'s character area is full — ${card.name} stays in hand.`);
            renderHands();
            return;
        }
        renderCharacters();
    } else if (type === "stage") {
        if (idx !== -1) player.hand.splice(idx, 1);
        card.state = "active";
        placeCardOnStage(player, card);   // sends any existing stage to trash
    } else {
        // No / unknown type: only the DON rest + reveal happened; leave it in hand.
        window.scheduleOnlineBoardSync?.();
        playCardSound();
        return;
    }

    renderHands();
    window.scheduleOnlineBoardSync?.();
    playCardSound();
}

// Small menu on the DON!! band's hamburger button (your DON!! only).
function openDonMenu(anchor, player) {
    document.getElementById("donActionMenu")?.remove();
    const menu = document.createElement("div");
    menu.id = "donActionMenu";
    menu.className = "context-menu";
    menu.style.cssText = "position:fixed;z-index:10001;background:rgba(20,20,20,.98);" +
        "border:1px solid #555;border-radius:8px;padding:6px;display:flex;flex-direction:column;" +
        "gap:4px;box-shadow:0 12px 32px rgba(0,0,0,.55);min-width:150px;";
    const addItem = (label, onClick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.textContent = label;
        b.style.cssText = "padding:9px 12px;border:0;border-radius:5px;background:transparent;" +
            "color:#fff;font-size:13px;font-weight:700;text-align:left;cursor:pointer;";
        b.onmouseenter = () => { b.style.background = "rgba(255,255,255,.12)"; };
        b.onmouseleave = () => { b.style.background = "transparent"; };
        b.onclick = (e) => { e.stopPropagation(); menu.remove(); onClick(); };
        menu.appendChild(b);
    };
    addItem("Rest all DON!!", () => {
        const slots = getDonSlots(player).map(() => "rested");
        setDonSlots(player, slots);
        updateDonDisplay();
        addGameLog(`${player.name} rested all DON!!.`);
        window.scheduleOnlineBoardSync?.();
    });
    addItem("Set all DON!! active", () => {
        const slots = getDonSlots(player).map(() => "active");
        setDonSlots(player, slots);
        updateDonDisplay();
        addGameLog(`${player.name} set all DON!! active.`);
        window.scheduleOnlineBoardSync?.();
    });

    document.body.appendChild(menu);
    const r = anchor.getBoundingClientRect();
    menu.style.top = `${r.bottom + 4}px`;
    menu.style.left = `${Math.max(8, r.left)}px`;
    const mr = menu.getBoundingClientRect();
    if (mr.right > window.innerWidth) menu.style.left = `${window.innerWidth - mr.width - 8}px`;
    if (mr.bottom > window.innerHeight) menu.style.top = `${Math.max(8, r.top - mr.height - 4)}px`;
    setTimeout(() => document.addEventListener("click", () => menu.remove(), { once: true }), 0);
}

function handleOnlineGameOver() {
    if (!isOnlineMatch || !gameState || onlinePublicState?.phase !== "gameOver" || !onlinePublicState?.winner) {
        return;
    }

    const gameOverKey = `${onlinePublicState.winner}:${onlinePublicState.phase}`;

    if (onlineShownGameOverKey === gameOverKey) {
        return;
    }

    // An agreed draw (see answerOffer) has no winner.
    const isDraw = onlinePublicState.winner === "draw";
    const winnerPlayerKey = isDraw ? null : getPlayerKeyFromOnlineSlot(onlinePublicState.winner);
    const winnerPlayer = isDraw ? { name: "Nobody" } : (winnerPlayerKey ? gameState[winnerPlayerKey] : null);

    if (!winnerPlayer) {
        return;
    }

    onlineShownGameOverKey = gameOverKey;
    onlinePendingWinnerSlot = onlinePublicState.winner;
    gameState.currentPhase = "gameOver";

    pendingAttack = null;
    currentAttack = null;
    pendingBlock = null;
    pendingTrashChoice = null;
    pendingReplacePlay = null;

    clearAttackTargets();
    clearBlockerTargets();
    clearBattleControls();
    clearHandSelection();
    clearBoardSelection();
    clearReplaceTargets();
    clearTrashChoiceTargets();
    clearCancelAttackButton();
    clearAttackArrow();

    // Show the result from THIS player's seat rather than naming the winner, so
    // each side reads "You Won" or "You Lost" on their own screen. Spectators
    // aren't playing, so they just see who won.
    const winnerLabel = onlinePlayerLabels[onlinePublicState.winner] || winnerPlayer.name;
    const outcomeText = isDraw ? "Draw"
        : isSpectator
            ? `${winnerLabel} Wins`
            : (onlinePublicState.winner === playerSlot ? "You Won" : "You Lost");

    if (!isDraw) {
        // A tournament match: write the winner into the bracket now (before anyone can
        // press anything on the game-over screen).
        reportTournamentResult(onlinePublicState.winner);
        // Count it in this account's win/loss record (once per game) - unless the
        // players made it friendly (recordOnlineResult checks).
        recordOnlineResult(onlinePublicState.winner === playerSlot);
    }

    showGameOverPopup(
        winnerPlayer,
        onlinePublicState.gameOverReasonTitle || "Victory",
        onlinePublicState.gameOverReasonText || `${winnerPlayer.name} won the online match.`,
        outcomeText
    );
}

// ── Win/loss record ──────────────────────────────────────
// Accounts only (a guest's id is new in every tab, so a record would be lost).
// Each player records their own result once per dealt game (public/gameId), then
// the game-over screen shows the updated record.
async function recordOnlineResult(won) {
    // A friendly game (both players agreed, see answerOffer) stays off every record.
    if (onlinePublicState?.friendly) return;
    recordProfileGame(won);
    if (isSpectator || !onlineMultiplayerService?.recordMatchResult) return;
    if (!onlineUser || onlineUser.isAnonymous || !onlinePublicState?.gameId) return;
    try {
        const record = await onlineMultiplayerService.recordMatchResult(onlineUser.uid, onlinePublicState.gameId, won);
        const popup = document.querySelector("#gameOverOverlay .game-over-popup");
        if (!record || !popup || popup.querySelector(".game-over-record")) return;
        const line = document.createElement("p");
        line.className = "game-over-record";
        line.style.cssText = "margin:4px 0 0;font-weight:800;color:#f3d58c;";
        line.textContent = `Your online record: ${Number(record.wins || 0)} wins, ${Number(record.losses || 0)} losses`;
        const reason = popup.querySelector(".game-over-reason-text");
        if (reason) reason.after(line); else popup.appendChild(line);
    } catch (error) {
        console.warn("Couldn't update your win/loss record:", error);
    }
}

// ── Player profile + ranked ladder (accounts only) ──
// Every finished online game goes on the player's public profile (record, leaders,
// recent games). Quick match games where both players are on the ladder also move
// their rating: each board writes its player's rating into the room when the game
// is dealt, and at the end each player's own browser updates its own rating from
// those two numbers (see js/firebase/profileService.js).
let profileSvc = null;
let roomQuick = false;
let seatUids = { p1: "", p2: "" };
let ladderSnapshotFor = "";

function loadProfileService() {
    if (!profileSvc) profileSvc = import("../firebase/profileService.js?v=1");
    return profileSvc;
}

async function loadRoomFacts() {
    if (!isOnlineMatch || !onlineFirebaseApp) return;
    try {
        const db = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
        const read = (path) => db.get(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/${path}`)).then(s => s.val());
        const [quick, p1, p2] = await Promise.all([read("quickMatch"), read("players/p1/uid"), read("players/p2/uid")]);
        roomQuick = Boolean(quick);
        seatUids = { p1: p1 || "", p2: p2 || "" };
        maybeWriteLadderSnapshot();
    } catch (error) {
        console.warn("Couldn't read the room details:", error);
    }
}

function maybeWriteLadderSnapshot() {
    if (isSpectator || !roomQuick || !onlineUser || onlineUser.isAnonymous) return;
    const gameId = onlinePublicState?.gameId;
    if (!gameId || ladderSnapshotFor === gameId || onlinePublicState.winner) return;
    ladderSnapshotFor = gameId;
    loadProfileService()
        .then(svc => svc.writeLadderSnapshot(roomCode, gameId, playerSlot, onlineUser.uid))
        .catch(error => console.warn("Couldn't note your ladder rating:", error));
}

// Play stats (js/firebase/metaStats.js): add the deck I brought to its leader's
// totals, once per dealt game - the Deck Builder's "Popular cards" reads them.
// Not for spectators, and not for draft games (those decks are random).
let deckStatsFor = "";
function maybeRecordDeckStats() {
    if (isSpectator || !onlineFirebaseApp || !onlineUser) return;
    const gameId = onlinePublicState?.gameId;
    if (!gameId || deckStatsFor === gameId || onlinePublicState.winner || onlinePublicState.phase === "waiting") return;
    deckStatsFor = gameId;
    (async () => {
        const db = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
        const read = (path) => db.get(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/${path}`)).then(s => s.val());
        const [mode, deck] = await Promise.all([read("mode"), read(`players/${playerSlot}/deck`)]);
        // Draft decks are random and Dual Leader decks mix two leaders' colours: neither says what a leader runs.
        if (mode === "draft" || !deck || !deck.leaderKey || deck.leaderKey2 || !deck.deckText) return;
        const stats = await import("../firebase/metaStats.js?v=1");
        await stats.recordDeckPlayed({ roomCode, gameId, slot: playerSlot, leaderId: deck.leaderKey, deckText: deck.deckText });
    })().catch(error => console.warn("Couldn't add this deck to the play stats:", error));
}

async function recordProfileGame(won) {
    if (isSpectator || !onlineUser || onlineUser.isAnonymous || !onlinePublicState?.gameId) return;
    try {
        const svc = await loadProfileService();
        const gameId = onlinePublicState.gameId;
        const foeSlot = playerSlot === "p1" ? "p2" : "p1";
        const ownKey = getOwnOnlinePlayerKey();
        const own = (gameState && gameState[ownKey]) || {};
        const foe = (gameState && gameState[ownKey === "player1" ? "player2" : "player1"]) || {};
        let ladder = null;
        if (roomQuick) {
            const snap = await svc.readLadderSnapshot(roomCode, gameId);
            const mine = snap[playerSlot], theirs = snap[foeSlot];
            if (mine && theirs && theirs.uid !== onlineUser.uid) ladder = { mine: mine.elo, theirs: theirs.elo };
        }
        const delta = await svc.recordGame(onlineUser.uid, {
            gameId, won,
            myName: onlinePlayerLabels[playerSlot] || "",
            opp: onlinePlayerLabels[foeSlot] || "Opponent",
            oppUid: seatUids[foeSlot] || "",
            leader: own.leader ? (own.leader.cardNumber || own.leader.id || "") : "",
            leaderName: own.leader ? (own.leader.name || "") : "",
            oppLeader: foe.leader ? (foe.leader.cardNumber || foe.leader.id || "") : "",
            oppLeaderName: foe.leader ? (foe.leader.name || "") : "",
            quick: roomQuick, ladder
        });
        if (delta === null) return;
        const popup = document.querySelector("#gameOverOverlay .game-over-popup");
        if (!popup || popup.querySelector(".game-over-ladder")) return;
        const line = document.createElement("p");
        line.className = "game-over-ladder";
        line.style.cssText = `margin:4px 0 0;font-weight:800;color:${delta >= 0 ? "#4dff9e" : "#ffb3b5"};`;
        line.textContent = `Ladder rating ${delta >= 0 ? "+" : ""}${delta}`;
        const anchor = popup.querySelector(".game-over-record") || popup.querySelector(".game-over-reason-text");
        if (anchor) anchor.after(line); else popup.appendChild(line);
    } catch (error) {
        if (!/permission|denied/i.test(String(error?.message || ""))) console.warn("Couldn't update your profile:", error);
    }
}

// ── Game clock (optional, chosen when the room is made) ──
// A chess clock: each player has their own time for the whole game, and only the
// player whose turn it is uses theirs up (multiplayerService keeps the banks in
// public/clock). Both clocks show under the turn indicator. When the player on turn
// hits 0:00 they lose - either player's browser claims it, and the transaction
// makes sure that only happens once and only if it's really true.
let gameClockHandle = null;
let gameClockClaimAt = 0;
let gameClockWarned = "";

function startGameClock() {
    if (!isOnlineMatch || gameClockHandle) return;
    gameClockHandle = setInterval(renderGameClock, 250);
    renderGameClock();
}

function formatClock(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    const h = Math.floor(total / 3600), m = Math.floor((total % 3600) / 60), s = total % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
}

function renderGameClock() {
    let box = document.getElementById("gameClock");
    const clock = onlinePublicState?.clock;
    const svc = onlineMultiplayerService;
    if (!clock || !svc?.clockLeftMs) {
        if (box) box.hidden = true;
        return;
    }
    if (!box) {
        const anchor = document.getElementById("phaseDisplay");
        if (!anchor) return;
        box = document.createElement("div");
        box.id = "gameClock";
        box.setAttribute("role", "timer");
        box.setAttribute("aria-label", "Game clock");
        box.style.cssText = "margin-top:6px;display:grid;grid-template-columns:1fr 1fr;gap:4px;" +
            "font:800 13px/1.15 system-ui,sans-serif;font-variant-numeric:tabular-nums;";
        anchor.after(box);
    }
    box.hidden = false;

    const now = svc.serverNow ? svc.serverNow() : Date.now();
    const turnSlot = onlinePublicState.currentPlayer;
    const live = !["waiting", "diceRoll", "mulligan", "gameOver"].includes(onlinePublicState.phase) && !onlinePublicState.winner;
    // Your own clock first; spectators see player 1 then player 2.
    const order = isSpectator || !playerSlot ? ["p1", "p2"] : [playerSlot, playerSlot === "p1" ? "p2" : "p1"];
    const cells = order.map((slot) => {
        const left = svc.clockLeftMs(onlinePublicState, slot, now);
        const running = live && slot === turnSlot;
        const label = !isSpectator && slot === playerSlot ? "You" : (onlinePlayerLabels[slot] || slot.toUpperCase());
        const low = left <= 60000, out = left <= 0;
        const bg = out ? "rgba(224,85,90,.32)" : running ? (low ? "rgba(224,85,90,.22)" : "rgba(16,185,129,.2)") : "rgba(255,255,255,.06)";
        const color = out || (running && low) ? "#ffb3b5" : running ? "#bff7dc" : "#9db1a8";
        const border = running ? `1px solid ${low ? "rgba(224,85,90,.7)" : "rgba(77,255,158,.5)"}` : "1px solid transparent";
        return `<div style="padding:4px 6px;border-radius:7px;text-align:center;background:${bg};color:${color};border:${border}">` +
            `<div style="font-size:10px;font-weight:700;opacity:.85;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">${running ? "▶ " : ""}${escapeClockText(label)}</div>` +
            `<div style="font-size:15px">${formatClock(left)}</div></div>`;
    });
    const html = cells.join("");
    if (box.innerHTML !== html) box.innerHTML = html;

    if (!live || (turnSlot !== "p1" && turnSlot !== "p2")) return;
    const left = svc.clockLeftMs(onlinePublicState, turnSlot, now);

    // A one-time heads-up when your own clock gets low.
    if (!isSpectator && turnSlot === playerSlot && left > 0 && left <= 60000) {
        const key = `${onlinePublicState.gameId || ""}:${turnSlot}`;
        if (gameClockWarned !== key) {
            gameClockWarned = key;
            addGameLog("⏱ Less than a minute left on your game clock — run out and you lose.");
        }
    }
    // Flag fall: claim the game for the other player (retry every few seconds in
    // case the first claim raced with the turn being passed).
    if (left <= 0 && !isSpectator && now - gameClockClaimAt > 3000 && svc.claimClockTimeout) {
        gameClockClaimAt = now;
        svc.claimClockTimeout(roomCode, turnSlot, onlinePlayerLabels[turnSlot] || "").catch((error) => {
            console.warn("Couldn't end the game on time:", error);
        });
    }
}

function escapeClockText(text) {
    return String(text).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

// ── Tournament matches ───────────────────────────────────
// A room opened from the Tournaments page has `match.tournament` (which tournament,
// round and pairing it is). Its winner must be recorded in the tournament, and it
// can't offer a rematch - a rematch re-deals the room and would wipe the result.
let tournamentContext = null;   // { meta, uids: { p1, p2 } } for a tournament match

async function loadTournamentContext() {
    if (!isOnlineMatch || isSpectator || !onlineFirebaseApp) return;
    try {
        const db = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
        const read = (path) => db.get(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/${path}`)).then(s => s.val());
        const [meta, p1, p2] = await Promise.all([read("tournament"), read("players/p1/uid"), read("players/p2/uid")]);
        if (meta) {
            tournamentContext = { meta, uids: { p1, p2 } };
            const link = document.querySelector(".btn-back");
            if (link) {
                link.href = `../index.html?view=tournaments${meta.id ? `&t=${encodeURIComponent(meta.id)}` : ""}`;
                link.textContent = "Back to Tournament";
            }
        }
    } catch (error) {
        console.warn("Couldn't check for a tournament match:", error);
    }
}

function reportTournamentResult(winnerSlot) {
    if (!tournamentContext || isSpectator) return;
    const winnerUid = tournamentContext.uids[winnerSlot];
    if (!winnerUid) return;
    tournamentContext.iWon = winnerSlot === playerSlot;
    Promise.all([
        import("../firebase/tournamentService.js?v=tab-6"),
        import("../core/tournamentEngine.js?v=tab-1")
    ])
        .then(async ([service, engine]) => {
            const doc = await service.reportMatchResult(tournamentContext.meta, winnerUid);
            tournamentContext.series = describeTournamentSeries(engine, doc);
            updateTournamentPanelNote();
        })
        .catch(error => console.warn("Couldn't record the tournament result:", error));
}

// Where does the match stand after this game? ({ played, score, decided })
function describeTournamentSeries(engine, doc) {
    const meta = tournamentContext && tournamentContext.meta;
    if (!doc || !meta) return null;
    const round = engine.getRound(doc, meta.round);
    const pairing = round && round.pairings && round.pairings[meta.pairingId];
    if (!pairing) return null;
    const score = engine.seriesScore(pairing);
    const mineIsA = pairing.a === (tournamentContext.uids[playerSlot]);
    return {
        mine: mineIsA ? score.a : score.b,
        theirs: mineIsA ? score.b : score.a,
        decided: Boolean(pairing.result),
        won: Boolean(pairing.result) && pairing.result.winner === tournamentContext.uids[playerSlot],
        nextGame: score.played + 1
    };
}

function tournamentPanelText() {
    const meta = tournamentContext.meta;
    const bestOf = Number(meta.bestOf) || 1;
    if (bestOf <= 1) {
        return "Your result has been recorded. There's no rematch in tournament games — " +
            "head back to the tournament to see your next round.";
    }
    const series = tournamentContext.series;
    if (!series) return `Game ${meta.game || 1} of ${bestOf} — recording your result…`;
    if (series.decided) {
        return `The match is decided: you ${series.won ? "won" : "lost"} ${series.mine}–${series.theirs}. ` +
            "Head back to the tournament to see what's next.";
    }
    return `Game ${meta.game || 1} is recorded — the series is ${series.mine}–${series.theirs}. ` +
        `Head back to the tournament and press Play game ${series.nextGame} when you're ready (all games must be played before the round ends).`;
}

function updateTournamentPanelNote() {
    if (tournamentContext && tournamentContext.noteEl && tournamentContext.noteEl.isConnected) {
        tournamentContext.noteEl.textContent = tournamentPanelText();
    }
}

function buildTournamentGameOverPanel() {
    const meta = tournamentContext.meta;
    const bestOf = Number(meta.bestOf) || 1;
    const panel = document.createElement("div");
    panel.className = "rematch-panel";

    const heading = document.createElement("h4");
    heading.className = "rematch-heading";
    heading.textContent = `🏆 ${meta.name || "Tournament"} — Round ${meta.round}${bestOf > 1 ? ` · Game ${meta.game || 1} of ${bestOf}` : ""}`;

    const note = document.createElement("p");
    tournamentContext.noteEl = note;
    note.textContent = tournamentPanelText();

    panel.appendChild(heading);
    panel.appendChild(note);
    return panel;
}

// Only the newest reveal is ever shown (showOnlineRevealedCards), so keep just the
// last few. The list used to grow forever, each entry carrying the card's full
// picture (a custom card's is ~90 KB), and every reveal re-sent the WHOLE list -
// so a long game made each play, and each turn pass, upload megabytes.
const ONLINE_REVEAL_HISTORY = 4;

// A picture that is fine to send: a plain URL. Uploaded (data:) art is rebuilt
// from the receiver's own card library by number instead.
function syncableImage(image) {
    return typeof image === "string" && image && !image.startsWith("data:") ? image : null;
}

async function publishOnlineReveal(cards, verb = "revealed:") {
    if (!isOnlineMatch || !onlineMultiplayerService || !cards?.length || isSpectator) return;

    const revealedCards = (onlinePublicState?.revealedCards || []).slice(-(ONLINE_REVEAL_HISTORY - 1));

    await onlineMultiplayerService.updatePublicState(roomCode, {
        revealedCards: [
            ...revealedCards,
            {
                id: crypto.randomUUID(),
                player: playerSlot,
                verb,
                cards: cards.map(card => ({
                    name: card.name || "",
                    image: syncableImage(card.image),
                    cardNumber: card.cardNumber || null,
                    artIndex: ownArtIndexRaw(card),
                    cardType: card.cardType || null,
                    type: card.type || null
                }))
            }
        ]
    });
}

async function syncOnlineCurrentAttack(attackState) {
    if (!isOnlineMatch || !onlineMultiplayerService) return;

    await onlineMultiplayerService.updateCurrentAttack(roomCode, attackState);
}

// ── Card highlights ──────────────────────────────────────────────────────────
// Right-click a card (e.g. one in your opponent's hand) to mark it for BOTH
// players. Online, the marks live in the shared public state so both sides — and
// spectators — see them; in practice they're a local list. Each card carries a
// data-hl-key; applyHighlights() toggles the .card-highlighted class to match.
let localHighlights = [];
// Firebase stores an array as an array when contiguous, but can hand it back as
// an object ({0:..,1:..}) or drop it entirely when empty — normalise all three.
function normalizeHighlights(h) {
    if (Array.isArray(h)) return h.filter(Boolean);
    if (h && typeof h === "object") return Object.values(h).filter(Boolean);
    return [];
}
function getHighlightKeys() {
    if (isOnlineMatch) return normalizeHighlights(onlinePublicState?.highlights);
    return localHighlights.slice();
}
function commitHighlightKeys(keys) {
    if (isOnlineMatch) {
        // Optimistically reflect it locally so rapid toggles accumulate before the
        // write round-trips; the authoritative state overwrites this on sync.
        if (onlinePublicState) onlinePublicState.highlights = keys.slice();
        if (!isSpectator && onlineMultiplayerService) {
            onlineMultiplayerService.updatePublicState(roomCode, { highlights: keys }).catch(() => {});
        }
    } else {
        localHighlights = keys.slice();
    }
    applyHighlights(keys);
}
function toggleHighlightKey(key) {
    if (!key) return;
    const keys = getHighlightKeys();
    const i = keys.indexOf(key);
    if (i === -1) keys.push(key); else keys.splice(i, 1);
    commitHighlightKeys(keys);
}
function clearCardHighlights() {
    commitHighlightKeys([]);
    addGameLog("Highlights cleared.");
}
// Highlights belong to a CARD, not a hand position (v301). Each card gets a small
// random tag and the key is "card:<tag>", so trashing or playing a highlighted
// card takes the mark with it and the next card in hand never inherits it.
// Tags are only made by the card's owner (the opponent learns them from the
// public handIds list and the board), and they're wiped from cards sitting in
// the deck or Life (createPublicPlayerStateFromLocal), so nobody can follow a
// card through a hidden zone.
function hlTagOf(card, player) {
    if (!card) return "";
    if (!card.hlTag && !card.hidden && (!isOnlineMatch || isOwnOnlinePlayer(player))) {
        card.hlTag = Math.random().toString(36).slice(2, 10);
    }
    return card.hlTag || "";
}
function hlKeyFor(card, player) {
    const tag = hlTagOf(card, player);
    return tag ? `card:${tag}` : "";
}
// Lets a board picture (character, stage, trash top, face-up pile) show the
// highlight of the card it's showing.
function markHighlightTarget(el, card, player) {
    const key = hlKeyFor(card, player);
    if (!el || !key) return;
    el.setAttribute("data-hl-key", key);
    if (getHighlightKeys().includes(key)) el.classList.add("card-highlighted");
}
// Every turn starts clean (v301). Quiet - no log line each turn.
function clearHighlightsAtTurnEnd() {
    if (getHighlightKeys().length) commitHighlightKeys([]);
}
function applyHighlights(keys) {
    const set = new Set(keys || getHighlightKeys());
    document.querySelectorAll("[data-hl-key]").forEach(el => {
        el.classList.toggle("card-highlighted", set.has(el.getAttribute("data-hl-key")));
    });
}
window.applyHighlights = applyHighlights;

function applyOnlinePrivateState(privateState = {}) {
    if (!isOnlineMatch) return;

    // New format stores the three private zones as a single JSON string; keep
    // reading the old field shape too for backward compatibility.
    const zones = safeParseJson(privateState.zonesJson, null) || {
        hand: privateState.hand || [],
        deck: privateState.deck || [],
        life: privateState.life || []
    };

    onlinePrivateState = {
        selectedDeck: privateState.selectedDeck || null,
        zonesJson: privateState.zonesJson || null,
        // Rebuild artwork locally - it's intentionally not transmitted. These are MY
        // cards, so they always use MY alt-art picks (the browser that dealt the
        // game may have been my opponent's).
        hand: useOwnArtPicks(hydrateCards(zones.hand || [])),
        deck: useOwnArtPicks(hydrateCards(zones.deck || [])),
        life: useOwnArtPicks(hydrateCards(zones.life || []))
    };

    applyOnlineStateToGame();
    updateOnlinePhaseButton();

    if (onlinePublicState) {
        maybeRunOnlineTurnStart(
            `${onlinePublicState.currentPlayer}:${onlinePublicState.turnNumber}`
        );
    }
}

function useOwnArtPicks(cards) {
    return Array.isArray(cards)
        ? cards.map(card => (card && typeof card === "object" ? { ...card, artIndex: ownArtIndexRaw(card) } : card))
        : cards;
}

// Artwork is never sent over the wire (see stripCardForSync) - it's rebuilt from
// the local card database on read. This keeps a match document a few KB instead
// of several MB, which is what made online play so slow.
function stripCard(card) {
    return card && onlineMultiplayerService?.stripCardForSync
        ? onlineMultiplayerService.stripCardForSync(card)
        : card;
}

function stripCards(cards) {
    return Array.isArray(cards) ? cards.map(card => (card ? stripCard(card) : card)) : cards;
}

function hydrateCards(cards) {
    return Array.isArray(cards) && onlineMultiplayerService?.hydrateSyncedCards
        ? onlineMultiplayerService.hydrateSyncedCards(cards)
        : cards;
}

function hydrateCard(card) {
    return card && onlineMultiplayerService?.hydrateSyncedCard
        ? onlineMultiplayerService.hydrateSyncedCard(card)
        : card;
}

// The visible board is serialized as a single JSON STRING. Firebase Realtime
// Database does not store arrays natively - it drops null values and turns
// sparse/hole-y arrays into objects, which silently corrupted the fixed 5-slot
// character array (a card in slot 2 would come back reindexed or as an object,
// making it render as a card back and blocking the next play). A JSON string
// round-trips byte-for-byte, so the exact structure survives.
function createPublicPlayerStateFromLocal(player) {
    // Highlight tags (see hlTagOf): none on cards in hidden zones, one on every
    // card that can be seen or pointed at, so they travel with the board.
    [...(player.deck || []), ...(player.life || [])].forEach(card => { if (card && card.hlTag) delete card.hlTag; });
    [player.leader, player.leader2, player.stage, ...(player.characters || []), ...(player.trash || []),
        ...(player.extraFaceUp || []), ...(player.hand || [])].forEach(card => hlTagOf(card, player));
    const board = {
        leader: stripCard(player.leader || null),
        // Dual Leader twin (null for a normal deck) so the opponent sees both.
        leader2: stripCard(player.leader2 || null),
        characters: stripCards(player.characters || []),
        stage: stripCard(player.stage || null),
        trash: stripCards(player.trash || []),
        extraFaceUp: stripCards(player.extraFaceUp || []),
        extraFaceDown: stripCards(player.extraFaceDown || []),
        // Extra stage-like single-card slots (0 or 1 card each).
        extraSlotA: stripCards(player.extraSlotA || []),
        extraSlotB: stripCards(player.extraSlotB || []),
        tokens: stripCards(player.tokens || []),
        // Which DON!! are rested, left to right (see getDonSlots).
        donOrder: Array.isArray(player.donOrder) ? player.donOrder : null,
        // Arrows and notes drawn by THIS client. Attached to the own player only
        // - they belong to whoever drew them, and serialising them onto the
        // opponent's board too would echo our drawings straight back at us.
        annotations: isOwnOnlinePlayer(player)
            ? (window.manualPlay?.getLocalAnnotations?.() || null)
            : (player.annotations || null),
        // Static per-deck info, but cheap and it lets the opponent see that this
        // player has a token zone at all.
        tokenTypes: stripCards(player.tokenTypes || []),
        floatingDon: player.floatingDon || [],
        don: Number(player.don || 0),
        restedDon: Number(player.restedDon || 0),
        // Custom DON!! deck SIZE plus the per-slot DON!! card NUMBERS. Numbers are
        // tiny, and because DON!! cards are shared the opponent looks up the same
        // art from their own library - so both players see the custom art without
        // syncing any image bytes.
        donMax: donMaxFor(player),
        donNums: Array.isArray(player.donNums) ? player.donNums : null,
        // Whether this seat has its second character row on, so the opponent
        // renders it too.
        extraRow: Boolean(player.extraRow)
    };

    return {
        boardJson: JSON.stringify(board),
        handCount: player.hand?.length || 0,
        // The hand's highlight tags in order, so the opponent can mark one exact
        // card (it follows that card wherever it goes - v301).
        handIds: (player.hand || []).map(card => hlTagOf(card, player) || ""),
        // How many cards in hand are freshly-taken Life cards (highlighted for
        // both players). The opponent can't see the hand, but can see how many
        // backs to highlight.
        lifeTriggerCount: (player.hand || []).filter(card => card?.fromLife).length,
        deckCount: player.deck?.length || 0,
        lifeCount: player.life?.length || 0,
        activeTokens: Number(player.don || 0),
        restedTokens: Number(player.restedDon || 0),
        tokenDeckCount: Math.max(0, donMaxFor(player) - getDonOnField(player)),
        turns: Number(player.turns || 0),
        faceUpLifeCards: (player.life || [])
            .map((card, index) => card?.faceUp ? { index, card: createPublicCardSnapshot(card) } : null)
            .filter(Boolean),
        // The top card of the deck, while it's revealed to both players.
        revealedTopCard: deckTopRevealOf(player) === "both"
            ? createPublicCardSnapshot(player.deck[player.deck.length - 1])
            : null
    };
}

function createOwnPrivateStateFromLocal(player) {
    const zones = {
        hand: stripCards(player.hand || []),
        deck: stripCards(player.deck || []),
        life: stripCards(player.life || []),
        // A revealed top card (see deckTopRevealOf), so a reload keeps it.
        deckTopReveal: deckTopRevealOf(player) ? player.deckTopReveal : null,
        // The game whose Life was already laid (see maybeAutoLayOnlineLife).
        lifeLaidFor: player.lifeLaidFor || null
    };
    return {
        selectedDeck: onlinePrivateState?.selectedDeck || null,
        // JSON string for the same lossless round-trip reason as the board.
        zonesJson: JSON.stringify(zones)
    };
}

function safeParseJson(value, fallback) {
    if (typeof value !== "string") return fallback;
    try {
        return JSON.parse(value);
    } catch {
        return fallback;
    }
}

// The own side may only be pushed once it's ours: loaded from the server and past
// the dice roll / mulligan (the server deals and owns the cards until then).
// Pushing earlier - e.g. a drag in the first second after a page reload, before
// your cards had arrived - overwrote your real hand, deck and life with this
// browser's empty or out-of-date copy.
function canPushOwnOnlineState() {
    return ownStateLockedToLocal && !ONLINE_SETUP_PHASES.has(onlinePublicState?.phase);
}

async function syncOnlineStateFromLocal() {
    if (!isOnlineMatch || !onlineMultiplayerService || !onlineUser || !gameState || isSpectator) return;
    if (!canPushOwnOnlineState()) return;

    const ownPlayerKey = getOwnOnlinePlayerKey();
    const ownPlayer = ownPlayerKey ? gameState[ownPlayerKey] : null;

    if (!ownPlayer) return;

    const publicKey = getOnlinePublicPlayerKey(ownPlayerKey);

    // Write ONLY this player's own turn count, as a deep path key. Writing the
    // whole playerTurns object (merged from our LAST-SEEN, often stale, copy of
    // the opponent's count) meant every board action reverted the opponent's turn
    // number - which corrupted the turn-start guard and made turns double-fire,
    // skip draws/DON, and pass to the wrong player. A path key touches only our
    // slot and never clobbers theirs.
    const publicState = {
        [`playerTurns/${playerSlot}`]: Number(ownPlayer.turns || 0),
        [publicKey]: createPublicPlayerStateFromLocal(ownPlayer)
    };

    if (gameState.currentPhase === "gameOver") {
        publicState.phase = "gameOver";
        publicState.winner = onlinePublicState?.winner || onlinePendingWinnerSlot || null;
    }

    const privateState = createOwnPrivateStateFromLocal(ownPlayer);

    onlinePrivateState = privateState;

    await onlineMultiplayerService.sendMultiplayerAction(
        roomCode,
        onlineUser,
        "updateState",
        {
            publicState,
            privateState
        }
    );
}

// Exposed so the manual-play board handlers (drag/drop, rest, DON attach) can
// push the local player's state to the opponent after a user action. Debounced
// so a single interaction that re-renders several zones results in one push.
// No-ops entirely in local (non-online) play.
let onlineBoardSyncTimer = null;
function scheduleOnlineBoardSync() {
    if (!isOnlineMatch || !onlineMultiplayerService || !onlineUser || isSpectator) return;
    clearTimeout(onlineBoardSyncTimer);
    onlineBoardSyncTimer = setTimeout(() => {
        syncOnlineStateFromLocal().catch(error => console.error("Online board sync failed:", error));
    }, 80);
}
window.scheduleOnlineBoardSync = scheduleOnlineBoardSync;

async function syncOnlinePublicBoardFromLocal(extraState = {}) {
    if (!isOnlineMatch || !onlineMultiplayerService || !gameState || isSpectator) return;
    if (!canPushOwnOnlineState()) return;

    const ownPlayerKey = getOwnOnlinePlayerKey();
    const ownPlayer = ownPlayerKey ? gameState[ownPlayerKey] : null;
    const publicKey = ownPlayerKey ? getOnlinePublicPlayerKey(ownPlayerKey) : null;

    if (!ownPlayer || !publicKey) return;

    await onlineMultiplayerService.updatePublicState(roomCode, {
        [publicKey]: createPublicPlayerStateFromLocal(ownPlayer),
        ...extraState
    });
}

async function syncOnlineAllPublicBoardsFromLocal(extraState = {}) {
    if (!isOnlineMatch || !onlineMultiplayerService || !gameState || isSpectator) return;
    if (!canPushOwnOnlineState()) return;

    await onlineMultiplayerService.updatePublicState(roomCode, {
        player1: createPublicPlayerStateFromLocal(gameState.player1),
        player2: createPublicPlayerStateFromLocal(gameState.player2),
        ...extraState
    });
}

// Make sure the match is actually initialised once we're on the game page. Since
// the Multiplayer tab moved into the main app, the board is ALWAYS where a game is
// dealt: both players arrive, one wins the start claim and deals, the other waits.
// Retries past the server-side stale-claim window so an abandoned start claim
// (client navigated away mid-init) is reclaimed instead of deadlocking.
// (14 tries x 1.5s outlasts the 15s start claim, and the player who didn't deal
// sees the new game within a second or two.)
async function ensureOnlineMatchStarted(attempts = 14, delayMs = 1500) {
    for (let attempt = 0; attempt < attempts; attempt++) {
        try {
            const match = await onlineMultiplayerService.getMatch(roomCode);
            if (!match) return;
            if (match.status === "started") return;

            if (match.startError) {
                addGameLog(`Match could not start: ${match.startError}`);
                showStartErrorOverlay(match.startError);
                return;
            }

            if (attempt === 0) addGameLog("Finishing match setup…");
            await onlineMultiplayerService.startMatch(roomCode);

            const after = await onlineMultiplayerService.getMatch(roomCode);
            if (after?.status === "started") {
                addGameLog("Match setup complete.");
                return;
            }
        } catch (error) {
            console.warn("Online match setup attempt failed:", error);
            if (attempt === attempts - 1) {
                addGameLog(`Could not finish match setup: ${error.message}`);
                return;
            }
        }

        // Wait long enough that an abandoned claim goes stale and can be retaken.
        await new Promise(resolve => setTimeout(resolve, delayMs));
    }
}

// The deal failed (e.g. a deck's leader isn't in the card library). Don't leave
// the players on an empty board: say why and take them back to the room.
function showStartErrorOverlay(message) {
    if (isSpectator || document.getElementById("startErrorOverlay")) return;
    const overlay = document.createElement("div");
    overlay.id = "startErrorOverlay";
    overlay.className = "setup-overlay";
    const card = document.createElement("div");
    card.className = "setup-overlay-card";
    const heading = document.createElement("h2");
    heading.textContent = "The game couldn't start";
    const text = document.createElement("p");
    text.className = "setup-overlay-status";
    text.textContent = `${message} Go back to the room, pick a deck and ready up again.`;
    const actions = document.createElement("div");
    actions.className = "setup-overlay-actions";
    const back = document.createElement("a");
    back.className = "setup-overlay-btn primary";
    back.style.textDecoration = "none";
    back.textContent = "Back to the room";
    back.href = `../index.html?view=multiplayer&room=${encodeURIComponent(roomCode)}&slot=${encodeURIComponent(playerSlot || "")}`;
    actions.appendChild(back);
    card.append(heading, text, actions);
    overlay.appendChild(card);
    document.body.appendChild(overlay);
}

async function maybeRunOnlineTurnStart(turnKey) {
    if (!isOnlineMatch || !onlinePrivateState || !gameState || !isCurrentOnlinePlayer()) {
        return;
    }

    if (onlinePublicState?.phase !== "main" || onlinePublicState?.currentAttack) {
        return;
    }

    const player = gameState[getOwnOnlinePlayerKey()];

    if (!player) return;

    const expectedTurns = Number(onlinePublicState?.turnNumber || 1);
    const publicTurns = Number(
        onlinePublicState?.playerTurns?.[playerSlot] ??
        onlinePublicState?.[getOnlinePublicPlayerKey(getOwnOnlinePlayerKey())]?.turns ??
        player.turns ??
        0
    );

    if (publicTurns >= expectedTurns || onlineProcessedTurnKey === turnKey) {
        return;
    }

    onlineProcessedTurnKey = turnKey;

    player.turns = expectedTurns;
    player.leaderAttacksThisTurn = 0;

    // Standard OPTCG opening: the player going first takes 1 DON!! and skips
    // their draw on turn 1; the player going second takes the usual 2 and draws.
    // Every turn after that is 2 DON!! for both.
    const isOwnFirstTurn = expectedTurns === 1;
    const firstSlot = onlinePublicState?.firstPlayer ||
        onlinePublicState?.setup?.turnChoice?.firstPlayer ||
        null;
    const goesFirst = Boolean(firstSlot) && firstSlot === playerSlot;
    const donGain = (isOwnFirstTurn && goesFirst) ? 1 : 2;

    // Runs the exact same primitives as the solo path (startPlayerTurn). This
    // used to call runRefreshPhase/runDrawPhase/runDonPhase from phases.js,
    // whose helpers (refreshPlayerCards/drawCard/addDon) do not exist in this
    // build - so the very first online turn threw and the player silently got
    // no restand, no draw and no DON!!. That's why multiplayer behaved nothing
    // like vs-self.
    applyTurnStartToPlayer(player, {
        isFirstTurn: isOwnFirstTurn,
        skipDraw: isOwnFirstTurn && goesFirst,
        donGain
    });

    gameState.currentPhase = "main";

    renderOnlineGameState();

    await syncOnlineStateFromLocal();
    updateOnlinePhaseButton();
}

// Shared start-of-turn behaviour for BOTH solo and online play, so the two can
// never drift apart again: restand, detach DON!!, draw, then gain DON!!.
function applyTurnStartToPlayer(player, { isFirstTurn, skipDraw, donGain }) {
    const settings = getTurnAutomationSettings();
    const label = player?.name || "Player";

    // The "from Life" yellow highlight is transient - when the turn passes to you
    // it's no longer new, so drop it.
    clearFromLifeHighlights(player);
    // Card highlights only last for the turn they were made in (v301).
    clearHighlightsAtTurnEnd();

    // Nothing on the board to refresh on your opening turn.
    if (!isFirstTurn) {
        if (settings.autoRestand) {
            restandPlayerCards(player);
            addGameLog(`${label} restands all cards and DON!!.`);
        }
        if (settings.autoDetach) {
            const returned = detachPlayerDon(player);
            if (returned > 0) addGameLog(`${label} returns ${returned} attached DON!!.`);
        }
    }

    if (settings.autoDraw && !skipDraw && player.deck?.length > 0) {
        player.hand.push(player.deck.pop());
        addGameLog(`${label} drew 1 card.`);
    }

    if (settings.autoAddDon) {
        const gained = gainDonFromDeck(player, donGain);
        addGameLog(`${label}'s turn starts: +${gained} DON!!${gained < donGain ? " (DON!! deck is empty)" : ""}.`);
    }

    // Card click for the start-of-turn draw / DON!! gain.
    if ((settings.autoDraw && !skipDraw) || settings.autoAddDon) playCardSound();
}

// The board markup is authored from Player 1's seat: the bottom (near) section
// holds player1 and the top (far) section holds player2, with the far section
// rotated 180deg and its contents counter-rotated. For Player 2 that means they
// were looking at the match from their opponent's chair.
//
// Fix by swapping BOTH the DOM position and the near/far classes of the two
// sections. Ownership is carried by element ids and data-player attributes -
// which drag/drop and the render functions rely on - so those travel with each
// player's own elements and nothing about the game logic changes. Only which
// physical half of the screen a player's cards occupy, and which half gets the
// rotated "far side" treatment.
function applyOwnSidePerspective() {
    if (!isOnlineMatch || playerSlot !== "p2") return;

    const board = document.querySelector(".game-board");
    const ownArea = document.querySelector(".play-area.opponent-area"); // holds player2
    const foeArea = document.querySelector(".play-area.player-area");   // holds player1
    const ownHand = document.getElementById("player2Hand");
    const foeHand = document.getElementById("player1Hand");

    if (!board || !ownArea || !foeArea || !ownHand || !foeHand) return;

    // Your side becomes the near side, the opponent's becomes the far side.
    ownArea.classList.replace("opponent-area", "player-area");
    foeArea.classList.replace("player-area", "opponent-area");
    ownHand.classList.replace("opponent-hand", "player-hand");
    foeHand.classList.replace("player-hand", "opponent-hand");

    // Opponent on top, you at the bottom.
    board.append(foeHand, foeArea, ownArea, ownHand);

    // Flip the extra-zones column so your piles sit at the bottom too.
    const extraColumn = document.getElementById("extraZonesColumn");
    const ownExtra = document.getElementById("extraZonesOpponent"); // holds player2 piles
    const foeExtra = document.getElementById("extraZonesSelf");      // holds player1 piles
    if (extraColumn && ownExtra && foeExtra) {
        extraColumn.append(foeExtra, ownExtra);
    }

    document.body.classList.add("perspective-p2");
}

// ── In-match chat ────────────────────────────────────────
// Chat renders inline with the game log so players can talk without leaving the
// board. Only enabled for online matches.
let onlineChatUnsubscribe = null;
let renderedChatIds = new Set();

let spectatorChatName = "";
// The name from the signed-in account, used as the default identity everywhere.
function accountName() {
    try { return (window.ccAccount && window.ccAccount.user && window.ccAccount.user.displayName) || ""; }
    catch (e) { return ""; }
}
function getOwnChatName() {
    if (isSpectator) return spectatorChatName.trim() || accountName() || "Spectator";
    // Use the player's chosen nickname (from the match's players node, via
    // setupOnlinePlayerNames) rather than a hardcoded "Player 1/2".
    const slot = playerSlot === "p2" ? "p2" : "p1";
    return onlinePlayerLabels[slot] || (slot === "p2" ? "Player 2" : "Player 1");
}

function appendChatMessage(message) {
    const log = document.getElementById("gameLogMessages");
    if (!log) return;

    const isOwn = message.sender === getOwnChatName();
    // Colour by role so players and spectators are easy to tell apart. Prefer the
    // explicit role on the message; fall back to the sender name for old messages.
    const role = message.role;
    let roleCls = "chat-role-player";
    if (role === "spectator" || (!role && message.sender === "Spectator")) roleCls = "chat-role-spectator";
    else if (role === "p1" || (!role && message.sender === onlinePlayerLabels.p1)) roleCls = "chat-role-p1";
    else if (role === "p2" || (!role && message.sender === onlinePlayerLabels.p2)) roleCls = "chat-role-p2";
    const entry = document.createElement("div");
    entry.className = `game-log-entry chat-entry ${roleCls}${isOwn ? " chat-entry-own" : ""}`;

    const who = document.createElement("strong");
    who.textContent = `${message.sender}: `;
    entry.appendChild(who);
    // textContent (not innerHTML) so message text can never inject markup.
    entry.appendChild(document.createTextNode(message.text));

    log.appendChild(entry);
    log.scrollTop = log.scrollHeight;
}

function setupOnlineChat() {
    if (!isOnlineMatch || !onlineMultiplayerService) return;

    const form = document.getElementById("chatForm");
    const input = document.getElementById("chatInput");
    if (!form || !input) return;

    form.classList.remove("hidden");
    if (isSpectator) {
        input.placeholder = "Message the game…";
        // Optional display name for spectators (remembered per device).
        const nameInput = document.getElementById("spectatorNameInput");
        if (nameInput) {
            nameInput.classList.remove("hidden");
            try { spectatorChatName = localStorage.getItem("cc_spectator_name") || ""; } catch (e) {}
            // Default a signed-in spectator's name to their account name.
            if (!spectatorChatName.trim()) spectatorChatName = accountName();
            nameInput.value = spectatorChatName;
            nameInput.addEventListener("input", () => {
                spectatorChatName = nameInput.value;
                try { localStorage.setItem("cc_spectator_name", spectatorChatName); } catch (e) {}
                window.ccSyncPush?.("cc_spectator_name");
            });
        }
    }

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text) return;
        input.value = "";
        try {
            await onlineMultiplayerService.sendChatMessage(
                roomCode, getOwnChatName(), text, isSpectator ? "spectator" : playerSlot
            );
        } catch (error) {
            console.warn("Chat send failed:", error);
            addGameLog("Could not send message.");
        }
    });

    onlineChatUnsubscribe = onlineMultiplayerService.subscribeToChat(roomCode, (messages) => {
        // Only append what we haven't rendered, so the log isn't rebuilt each tick.
        messages.forEach(message => {
            if (renderedChatIds.has(message.id)) return;
            renderedChatIds.add(message.id);
            appendChatMessage(message);
        });
    });
}

// ── Moves that haven't reached the server yet ────────────────────────────────
// When the connection is slow or drops, your moves wait in this browser and
// Firebase sends them by itself once it's back. Refreshing the page throws them
// away - that's how a player at 0 life refreshed "to stop the lag" and was back on
// 4. So the board says when moves are waiting or the connection is down, and asks
// before the page is left while anything is still unsent.
let onlineWritesPending = 0;
let onlineConnected = true;
let onlineEverConnected = false;
let onlineSlowTimer = null;
let onlineShowSlow = false;
// Service calls that only read, or return a value straight away.
const NOT_ONLINE_WRITES = /^(get|subscribe|strip|hydrate|snapshot|clockLeftMs|serverNow|setupPresence)/;

function trackOnlineWrites(service) {
    const wrapped = {};
    Object.keys(service).forEach((name) => {
        const fn = service[name];
        if (typeof fn !== "function" || NOT_ONLINE_WRITES.test(name)) { wrapped[name] = fn; return; }
        wrapped[name] = (...args) => {
            const result = fn(...args);
            if (result && typeof result.then === "function") {
                onlineWritesPending += 1;
                updateOnlineSyncNotice();
                const done = () => {
                    onlineWritesPending = Math.max(0, onlineWritesPending - 1);
                    updateOnlineSyncNotice();
                };
                result.then(done, done);
            }
            return result;
        };
    });
    return wrapped;
}

async function watchOnlineConnection() {
    try {
        const db = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
        db.onValue(db.ref(onlineFirebaseApp.database, ".info/connected"), (snapshot) => {
            onlineConnected = snapshot.val() === true;
            if (onlineConnected) onlineEverConnected = true;
            updateOnlineSyncNotice();
        });
    } catch (error) {
        console.warn("Couldn't watch the connection:", error);
    }
}

function updateOnlineSyncNotice() {
    // A move normally lands in well under a second: only mention it when one is slow.
    if (onlineWritesPending > 0 && !onlineSlowTimer && !onlineShowSlow) {
        onlineSlowTimer = setTimeout(() => {
            onlineSlowTimer = null;
            onlineShowSlow = onlineWritesPending > 0;
            updateOnlineSyncNotice();
        }, 1500);
    }
    if (!onlineWritesPending) {
        clearTimeout(onlineSlowTimer);
        onlineSlowTimer = null;
        onlineShowSlow = false;
    }
    const offline = onlineEverConnected && !onlineConnected;
    let notice = document.getElementById("onlineSyncNotice");
    if (!offline && !onlineShowSlow) { if (notice) notice.hidden = true; return; }
    if (!notice) {
        notice = document.createElement("div");
        notice.id = "onlineSyncNotice";
        notice.className = "online-sync-notice";
        notice.setAttribute("role", "status");
        document.body.appendChild(notice);
    }
    notice.hidden = false;
    notice.classList.toggle("is-offline", offline);
    notice.textContent = offline
        ? "Connection lost — reconnecting… Don't refresh: your moves are kept and sent when it's back."
        : "Sending your moves… (slow connection — please don't refresh)";
}

window.addEventListener("beforeunload", (event) => {
    if (!isOnlineMatch || isSpectator || onlineWritesPending <= 0) return;
    // Browsers show their own wording; this just makes them ask first.
    event.preventDefault();
    event.returnValue = "";
});

// The board's "Back to Lobby" link points at the practice page by default; an
// online game or a spectator belongs back on the Multiplayer tab (a tournament
// match on its tournament - see loadTournamentContext).
function pointBackLinkAtLobby() {
    const link = document.querySelector(".btn-back");
    if (link && (isOnlineMatch || isSpectator)) link.href = "../index.html?view=multiplayer";
}

async function initializeOnlineMultiplayer() {
    if (!isOnlineMatch) return;

    applyOwnSidePerspective();
    pointBackLinkAtLobby();

    if (!roomCode) {
        addGameLog("Online match URL is missing the room code.");
        updateOnlinePhaseButton();
        return;
    }

    // Spectators have no player slot; players must have a valid one.
    if (!isSpectator && playerSlot !== "p1" && playerSlot !== "p2") {
        addGameLog("Online match URL has an invalid player slot.");
        updateOnlinePhaseButton();
        return;
    }

    if (isSpectator) {
        await initializeSpectatorMatch();
        return;
    }

    try {
        onlineMultiplayerService = trackOnlineWrites(await import("../firebase/multiplayerService.js?v=quick-5"));
        onlineFirebaseApp = await import("../firebase/firebaseApp.js");
        await onlineFirebaseApp.signInGuest();
        onlineUser = await onlineFirebaseApp.waitForUser();
        watchOnlineConnection();

        // Remember this game, so the Multiplayer tab can offer "Rejoin game".
        try {
            localStorage.setItem("cc_mp_current_game", JSON.stringify({ code: roomCode, slot: playerSlot, at: Date.now() }));
        } catch (_) { /* no rejoin banner, that's all */ }

        // Self-heal: if we reached the game page but the match was never fully
        // initialised (e.g. the client holding the start claim navigated away
        // mid-write), start it from here. startMatch is idempotent and claim
        // guarded. We retry a few times spaced past the stale-claim window so a
        // claim abandoned by a dead client is eventually reclaimed - otherwise
        // both players would sit on an empty board forever.
        await ensureOnlineMatchStarted();

        setupOnlineChat();
        setupOnlinePresence();
        setupOnlinePlayerNames();
        setupOnlineCosmetics();
        loadTournamentContext();   // is this room a tournament match? (fire and forget)
        loadRoomFacts();           // Quick match? who sits where? (profiles + ladder)
        startGameClock();          // optional per-player game clock

        // Multiplayer code reads public board/count state plus this user's private zones only.
        onlineMatchUnsubscribe = onlineMultiplayerService.subscribeToPublicState(
            roomCode,
            (publicState) => applyOnlinePublicState(publicState || {})
        );
        onlinePrivateUnsubscribe = onlineMultiplayerService.subscribeToPrivateState(
            roomCode,
            onlineUser.uid,
            (privateState) => applyOnlinePrivateState(privateState || {})
        );
        startGiftMailbox();   // cards the opponent gives me (see giveCardToOpponent)
        startOfferWatch();    // draw / friendly offers (see sendOffer)

        addGameLog(`Connected to online room ${roomCode} as ${playerSlot.toUpperCase()}.`);
        updateOnlinePhaseButton();
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to connect online match: ${error.message}`);
        updateOnlinePhaseButton();
    }
}

// Spectator connect: read the public board of BOTH players, never write, never
// touch private zones (a spectator can't see anyone's hand). All interactive
// controls are disabled via the spectator-mode body class + guards elsewhere.
// Spectators can hover cards to inspect them, but must never change the board.
// Rather than killing pointer-events (which also kills hover), we let hover
// through and block every ACTION gesture here in the capture phase, before any
// card handler runs. The sidebar log/chat and the preview panel stay usable.
function installSpectatorInteractionGuard() {
    if (!isSpectator) return;
    // Spectators may also open + browse the trash piles (public info) and use the
    // pop-up viewers, so those are allowed through the action guard too.
    const allow = ".game-log, .card-preview-panel, .manual-sidebar, .btn-back, " +
        "#onlineMatchInfo, .spectator-banner, .trash-area, " +
        "#deckViewerOverlay, #trashViewerOverlay, .look-top-overlay, .look-top-popup";
    const block = (event) => {
        if (event.target.closest && event.target.closest(allow)) return;
        event.stopPropagation();
        event.preventDefault();
    };
    ["click", "dblclick", "contextmenu", "mousedown", "pointerdown", "dragstart"]
        .forEach(type => document.addEventListener(type, block, true));
}

async function initializeSpectatorMatch() {
    document.body.classList.add("spectator-mode");
    showSpectatorBanner();
    installSpectatorInteractionGuard();

    try {
        onlineMultiplayerService = await import("../firebase/multiplayerService.js?v=quick-5");
        onlineFirebaseApp = await import("../firebase/firebaseApp.js");
        await onlineFirebaseApp.signInGuest();
        onlineUser = await onlineFirebaseApp.waitForUser();

        onlineMatchUnsubscribe = onlineMultiplayerService.subscribeToPublicState(
            roomCode,
            (publicState) => applyOnlinePublicState(publicState || {})
        );

        // Spectators watch BOTH players' private zones so hands and life show
        // face-up, not as card backs. Re-apply the board whenever they change.
        if (onlineMultiplayerService.subscribeToAllPrivateState) {
            onlineSpectatorPrivateUnsub = onlineMultiplayerService.subscribeToAllPrivateState(
                roomCode,
                (priv) => { spectatorPrivate = priv || { p1: null, p2: null }; applyOnlineStateToGame(); }
            );
        }

        setupOnlinePlayerNames();
        setupOnlineCosmetics();
        startGameClock();
        // Spectators can read AND type in the match chat (as "Spectator").
        setupOnlineChat();

        addGameLog(`Spectating online room ${roomCode}.`);
        updateOnlinePhaseButton();
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to spectate match: ${error.message}`);
        updateOnlinePhaseButton();
    }
}

function showSpectatorBanner() {
    if (document.getElementById("spectatorBanner")) return;
    const banner = document.createElement("div");
    banner.id = "spectatorBanner";
    banner.className = "spectator-banner";
    banner.innerHTML = `<span class="spectator-banner__dot"></span>SPECTATING &mdash; you are watching this game and cannot make moves.`;
    document.body.appendChild(banner);
}

// Pull the two players' nicknames from the match and use them everywhere the
// board would otherwise say "Player 1" / "Player 2". Works for players and
// spectators alike; updates live if a nickname changes.
function setupOnlinePlayerNames() {
    if (!onlineMultiplayerService?.subscribeToPlayerNames) return;
    onlineNamesUnsubscribe = onlineMultiplayerService.subscribeToPlayerNames(roomCode, (names) => {
        onlinePlayerLabels.p1 = names.p1 || "Player 1";
        onlinePlayerLabels.p2 = names.p2 || "Player 2";
        if (gameState) {
            if (gameState.player1) gameState.player1.name = onlinePlayerLabels.p1;
            if (gameState.player2) gameState.player2.name = onlinePlayerLabels.p2;
        }
        try { renderOnlineGameState?.(); } catch {}
    });
}

// Publish this player's cosmetics once, and keep both seats' cosmetics in sync so
// each player sees the other's playmat / card back / DON!! back on their field.
let onlineCosmeticsUnsubscribe = null;
function setupOnlineCosmetics() {
    if (!onlineMultiplayerService?.subscribeToCosmetics) return;
    // Players publish their own cosmetics; spectators only read.
    if (!isSpectator && playerSlot && onlineMultiplayerService.setMatchCosmetics) {
        onlineMultiplayerService.setMatchCosmetics(roomCode, playerSlot, getLocalCosmetics())
            .catch(error => console.warn("Could not publish cosmetics:", error));
    }
    onlineCosmeticsUnsubscribe = onlineMultiplayerService.subscribeToCosmetics(roomCode, (cos) => {
        onlineCosmetics = cos || {};
        applyAllCosmetics();
    });
}

// ── Presence / disconnect banner (players only) ──────────
let onlinePresenceUnsubscribe = null;
let onlinePresenceTeardown = null;

function setupOnlinePresence() {
    if (!onlineMultiplayerService || !onlineUser || isSpectator) return;

    onlinePresenceTeardown = onlineMultiplayerService.setupPresence(roomCode, playerSlot, onlineUser);
    onlinePresenceUnsubscribe = onlineMultiplayerService.subscribeToPresence(roomCode, (presence) => {
        applyOpponentPresence(presence || {});
    });

    // A clean teardown (navigate away, tab close via bfcache) cancels the armed
    // disconnect write and marks us offline so the opponent isn't told we
    // "disconnected" when we left normally.
    window.addEventListener("pagehide", () => onlinePresenceTeardown?.(), { once: true });
}

// Grace period before trusting an "offline" reading. Firebase flips presence to
// online:false for a moment on any blip - a phone locking, a tab switch, a brief
// network stutter - which used to pop the "opponent left" banner (and sometimes
// leave it stuck). We only warn if they STAY offline across this whole window,
// and any online update in between cancels it. Re-checked on every presence tick.
const OPPONENT_OFFLINE_GRACE_MS = 6000;
let opponentOfflineTimer = null;

function applyOpponentPresence(presence) {
    const opponentSlot = playerSlot === "p1" ? "p2" : "p1";
    const entry = presence[opponentSlot];
    const phase = onlinePublicState?.phase;

    // Only meaningful once the game is actually running - during setup a slow
    // second player hasn't armed presence yet, and once it's over the banner
    // would just be noise on the game-over screen.
    const inProgress = phase && phase !== "waiting" && phase !== "gameOver";
    // Any of their open pages counts (see presenceOnline in multiplayerService.js).
    const opponentOffline = typeof onlineMultiplayerService?.presenceOnline === "function"
        ? onlineMultiplayerService.presenceOnline(entry) === false
        : Boolean(entry && entry.online === false);

    if (opponentOffline && inProgress) {
        // Debounce: start the grace timer once. If the opponent comes back (any
        // presence update where they're online), the else-branch clears it, so a
        // transient blip never shows the banner. Only a sustained absence does.
        if (!opponentOfflineTimer && !document.getElementById("opponentDisconnectBanner")) {
            opponentOfflineTimer = setTimeout(() => {
                opponentOfflineTimer = null;
                showOpponentDisconnectBanner();
            }, OPPONENT_OFFLINE_GRACE_MS);
        }
    } else {
        // Back online (or not in progress): cancel any pending warning and clear
        // the banner immediately so it never sticks while the opponent is present.
        if (opponentOfflineTimer) { clearTimeout(opponentOfflineTimer); opponentOfflineTimer = null; }
        hideOpponentDisconnectBanner();
    }
}

function showOpponentDisconnectBanner() {
    let banner = document.getElementById("opponentDisconnectBanner");
    if (!banner) {
        banner = document.createElement("div");
        banner.id = "opponentDisconnectBanner";
        banner.className = "disconnect-banner";
        banner.innerHTML = `<span class="disconnect-banner__icon">⚠</span>` +
            `<span>Your opponent left the game (closed their tab or lost connection). ` +
            `They may reconnect &mdash; or you can leave.</span>`;
        document.body.appendChild(banner);
        addGameLog("Opponent disconnected.");
    }
    banner.classList.remove("hidden");
}

function hideOpponentDisconnectBanner() {
    // Remove (not just hide) so a later disconnect can re-arm the grace timer and
    // show it again - a lingering hidden element would block the re-show guard.
    const banner = document.getElementById("opponentDisconnectBanner");
    if (banner) banner.remove();
}

async function handleOnlineDiceRoll() {
    if (!onlineMultiplayerService || onlinePublicState?.phase !== "diceRoll") return;

    try {
        await onlineMultiplayerService.rollMultiplayerDice(roomCode, playerSlot);
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to roll dice: ${error.message}`);
    }
}

async function handleOnlineTurnChoice(choice) {
    if (!onlineMultiplayerService || onlinePublicState?.setup?.dice?.winner !== playerSlot) {
        addGameLog("Only the dice winner can choose turn order.");
        return;
    }

    try {
        removeOnlineTurnChoiceButtons();
        await onlineMultiplayerService.chooseMultiplayerTurnOrder(roomCode, playerSlot, choice);
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to choose turn order: ${error.message}`);
        updateOnlinePhaseButton();
    }
}

async function handleOnlineMulligan(tookMulligan) {
    if (!onlineMultiplayerService || !onlineUser || onlinePublicState?.phase !== "mulligan") {
        return;
    }

    try {
        removeOnlineMulliganButtons();
        await onlineMultiplayerService.setMultiplayerMulligan(
            roomCode,
            onlineUser,
            playerSlot,
            tookMulligan
        );
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to choose mulligan: ${error.message}`);
        updateOnlinePhaseButton();
    }
}

// Whose cards this screen may move: both sides in practice, only your own online
// (your copy of the opponent's board is overwritten by their next update).
window.canMoveCardsOf = (playerKey) => !isOnlineMatch || (!isSpectator && playerKey === getOwnOnlinePlayerKey());

// Exposed for manual-play.js's sidebar "Next Turn" button - see nextTurn().
window.isOnlineMatchActive = () => Boolean(isOnlineMatch);
window.isOwnOnlineTurn = () => isCurrentOnlinePlayer();

// Big centre-screen "Your Turn" flash the moment the shared turn pointer lands
// on you. Tracked by turn key so it fires once per turn, not on every state push.
let lastAnnouncedOwnTurnKey = null;

function maybeAnnounceOwnTurn() {
    if (!isOnlineMatch || !onlinePublicState) return;
    if (onlinePublicState.phase !== "main") return;

    const turnKey = `${onlinePublicState.currentPlayer}:${onlinePublicState.turnNumber}`;

    if (!isCurrentOnlinePlayer()) {
        // Remember the opponent's turn so the next own-turn is announced fresh.
        lastAnnouncedOwnTurnKey = null;
        return;
    }

    if (lastAnnouncedOwnTurnKey === turnKey) return;

    lastAnnouncedOwnTurnKey = turnKey;
    showTurnBanner("YOUR TURN", `Turn ${onlinePublicState.turnNumber}`, "turn");
}

// Concede. The loser writes the result for BOTH sides in one public update, so
// the winner sees "You Won" without needing to agree to anything.
async function handleOnlineConcede() {
    if (!isOnlineMatch || !onlineMultiplayerService) return;

    const confirmed = window.confirm("Concede this match? Your opponent will be shown as the winner.");
    if (!confirmed) return;

    const winnerSlot = playerSlot === "p1" ? "p2" : "p1";

    try {
        await onlineMultiplayerService.updatePublicState(roomCode, {
            phase: "gameOver",
            winner: winnerSlot,
            gameOverReasonTitle: "Concede",
            gameOverReasonText: `${onlinePlayerLabels[playerSlot] || playerSlot.toUpperCase()} conceded the match.`
        });
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to concede: ${error.message}`);
    }
}

window.handleOnlineConcede = handleOnlineConcede;

// ── Offer a draw / make the game friendly ────────────────
// Either player can offer, and the other accepts or declines. A draw ends the
// game at once (winner "draw"); a friendly game keeps going. Neither counts on a
// win/loss record or the ranked ladder (public.friendly). Not in tournament
// games, where a match needs a winner. The open offer is matches/<room>/offer =
// { kind: "draw" | "friendly", from, gameId, at }; a new deal clears it.
let currentOffer = null;
let offerUnsubscribe = null;
let offerSeenAt = 0;
let offerMineAt = 0;
let friendlyAnnounced = "";

function offersAllowed() {
    return isOnlineMatch && !isSpectator && !tournamentContext && Boolean(onlinePublicState?.gameId)
        && onlinePublicState.phase !== "gameOver";
}

// An offer only counts for the game it was made in.
function liveOffer() {
    const offer = currentOffer;
    return offer && offer.gameId === onlinePublicState?.gameId && onlinePublicState?.phase !== "gameOver" ? offer : null;
}

function startOfferWatch() {
    if (isSpectator || offerUnsubscribe || !onlineFirebaseApp || !roomCode) return;
    firebaseDb().then(db => {
        offerUnsubscribe = db.onValue(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/offer`), (snap) => {
            const before = currentOffer;
            currentOffer = snap.val() || null;
            // My offer went away without the game changing: it was declined.
            if (before && before.from === playerSlot && !currentOffer && offerMineAt === before.at
                && onlinePublicState?.phase !== "gameOver" && !(before.kind === "friendly" && onlinePublicState?.friendly)) {
                addGameLog(before.kind === "draw" ? "Your draw offer was declined." : "Your friendly-game request was declined.");
            }
            renderOfferUi();
        });
    }).catch(error => console.warn("Couldn't watch for draw offers:", error));
}

async function sendOffer(kind) {
    if (!offersAllowed() || (kind === "friendly" && onlinePublicState.friendly)) return;
    try {
        const db = await firebaseDb();
        const at = Date.now();
        offerMineAt = at;
        await db.set(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/offer`),
            { kind, from: playerSlot, gameId: onlinePublicState.gameId, at });
        addGameLog(kind === "draw" ? "You offered a draw." : "You asked to make this game friendly.");
    } catch (error) {
        console.error(error);
        addGameLog(`Couldn't send the offer: ${error.message}`);
    }
}

async function clearOffer() {
    const db = await firebaseDb();
    await db.remove(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/offer`));
}

async function answerOffer(accept) {
    const offer = liveOffer();
    if (!offer || offer.from === playerSlot) return;
    try {
        if (accept && offer.kind === "draw") {
            await onlineMultiplayerService.updatePublicState(roomCode, {
                phase: "gameOver",
                winner: "draw",
                friendly: true,
                gameOverReasonTitle: "Draw",
                gameOverReasonText: "Both players agreed to a draw. It doesn't count on either record."
            });
        } else if (accept) {
            await onlineMultiplayerService.updatePublicState(roomCode, { friendly: true });
        } else {
            addGameLog(offer.kind === "draw" ? "You declined the draw." : "You declined the friendly game.");
        }
        await clearOffer();
    } catch (error) {
        console.error(error);
        addGameLog(`Couldn't answer the offer: ${error.message}`);
    }
}

function offerButton(id, label, title, onClick) {
    let button = document.getElementById(id);
    if (!button) {
        const anchor = document.getElementById("concedeBtn");
        if (!anchor) return null;
        button = document.createElement("button");
        button.id = id;
        button.className = "tool-btn secondary";
        button.style.cssText = "width: 100%; margin-top: 6px;";
        button.textContent = label;
        button.title = title;
        button.addEventListener("click", onClick);
        (document.getElementById("offerFriendlyBtn") || anchor).after(button);
    }
    return button;
}

function renderOfferUi() {
    const allowed = offersAllowed();
    const friendly = Boolean(onlinePublicState?.friendly);
    const opponent = onlinePlayerLabels[playerSlot === "p1" ? "p2" : "p1"] || "Your opponent";

    // Sidebar: the two offer buttons, and a note once the game is friendly.
    const friendlyButton = offerButton("offerFriendlyBtn", "Make it friendly",
        "Ask to keep playing without this game counting on either record", () => sendOffer("friendly"));
    const drawButton = offerButton("offerDrawBtn", "🤝 Offer a draw",
        "Ask to end the game as a draw (it won't count on either record)", () => sendOffer("draw"));
    const pending = liveOffer();
    friendlyButton?.classList.toggle("hidden", !allowed || friendly);
    drawButton?.classList.toggle("hidden", !allowed);
    [friendlyButton, drawButton].forEach(button => { if (button) button.disabled = Boolean(pending); });

    let note = document.getElementById("friendlyGameNote");
    if (friendly && allowed && !note) {
        note = document.createElement("div");
        note.id = "friendlyGameNote";
        note.className = "friendly-game-note";
        note.textContent = "🤝 Friendly game - it won't count on your record";
        (drawButton || document.getElementById("concedeBtn"))?.after(note);
    } else if (!(friendly && allowed) && note) {
        note.remove();
    }
    const gameId = onlinePublicState?.gameId || "";
    if (friendly && gameId && friendlyAnnounced !== gameId && onlinePublicState?.winner !== "draw") {
        friendlyAnnounced = gameId;
        addGameLog("This game is now friendly - it won't count on either record.");
    }

    // The banner: waiting on my offer, or answering theirs.
    let banner = document.getElementById("offerBanner");
    if (!pending || !allowed) { banner?.remove(); return; }
    const mine = pending.from === playerSlot;
    const key = `${pending.at}:${mine}`;
    if (banner && banner.dataset.key === key) return;
    banner?.remove();
    banner = document.createElement("div");
    banner.id = "offerBanner";
    banner.className = "offer-banner";
    banner.dataset.key = key;
    const text = document.createElement("span");
    text.textContent = mine
        ? (pending.kind === "draw" ? `Draw offered - waiting for ${opponent} to answer…` : `Friendly game asked - waiting for ${opponent} to answer…`)
        : (pending.kind === "draw"
            ? `${opponent} offers a draw. The game would end now, and it won't count on either record.`
            : `${opponent} wants to make this game friendly: you keep playing, but it won't count on either record.`);
    const buttons = document.createElement("div");
    buttons.className = "offer-banner__buttons";
    const make = (label, cls, onClick) => {
        const b = document.createElement("button");
        b.type = "button";
        b.className = cls;
        b.textContent = label;
        b.addEventListener("click", onClick);
        buttons.appendChild(b);
    };
    if (mine) make("Cancel", "offer-no", () => clearOffer().catch(() => {}));
    else {
        make("Accept", "offer-yes", () => answerOffer(true));
        make("Decline", "offer-no", () => answerOffer(false));
    }
    banner.append(text, buttons);
    document.body.appendChild(banner);
    if (!mine && offerSeenAt !== pending.at) {
        offerSeenAt = pending.at;
        addGameLog(pending.kind === "draw" ? `${opponent} offered a draw.` : `${opponent} asked to make this game friendly.`);
    }
}

async function handleOnlinePassTurn() {
    if (!isOnlineMatch) return;

    if (!onlineMultiplayerService || !onlinePublicState?.currentPlayer) {
        addGameLog("Online match is still connecting.");
        updateOnlinePhaseButton();
        return;
    }

    if (!isCurrentOnlinePlayer()) {
        addGameLog("Only the current online player can end the turn.");
        updateOnlinePhaseButton();
        return;
    }

    const phaseButton = document.getElementById("phaseButton");

    try {
        if (phaseButton) {
            phaseButton.disabled = true;
        }

        // Clear any planning arrows the ending player drew - they belong to the
        // turn that's finishing. resetArrows also wipes them on the opponent's
        // screen, so no stale arrows carry into the next turn.
        window.manualPlay?.resetArrows?.();
        // Highlights only last for the turn (v301) - cleared for both players.
        clearHighlightsAtTurnEnd();

        const ownPlayer = gameState[getOwnOnlinePlayerKey()];
        const phaseInfo = createPhaseLogProxy();

        if (ownPlayer) {
            // Ending your turn clears the "from Life" highlight on your hand cards.
            clearFromLifeHighlights(ownPlayer);
            renderHands();

            const endOfTurnResults = resolveEndOfTurnEffects(ownPlayer, ui);

            endOfTurnResults.forEach(result => addGameLog(result.message));

            if (gameState.currentPhase === "gameOver") {
                await syncOnlineStateFromLocal();
                updateOnlinePhaseButton();
                return;
            }

            // Push OUR final board only. Never write the opponent's board here:
            // our copy of it is a stale reflection, and writing it back clobbered
            // their real state. Best-effort too - a failed board sync must NOT
            // stop the turn from passing, or the game freezes on your turn.
            // This push covers any debounced one still waiting, so drop that -
            // firing in the middle of the turn-pass it would cancel it.
            clearTimeout(onlineBoardSyncTimer);
            try {
                await syncOnlineStateFromLocal();
            } catch (syncError) {
                console.warn("End-of-turn board sync failed (passing turn anyway):", syncError);
            }
        }

        // Multiplayer turn owner flips the public turn pointer. This transaction is
        // the authoritative turn change, so it runs even if the board sync above
        // hiccupped.
        const passingSlot = onlinePublicState.currentPlayer;
        const result = await onlineMultiplayerService.passTurn(roomCode, passingSlot);

        if (!result?.committed) {
            // Refused because the game clock had already run out: that's a loss on time.
            const clockOut = onlineMultiplayerService.clockLeftMs
                && onlineMultiplayerService.clockLeftMs(onlinePublicState, passingSlot) === 0;
            if (clockOut && onlineMultiplayerService.claimClockTimeout) {
                await onlineMultiplayerService.claimClockTimeout(roomCode, passingSlot, onlinePlayerLabels[passingSlot] || "");
            } else {
                addGameLog("Online turn was already updated.");
            }
            updateOnlinePhaseButton();
        }
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to end online turn: ${error.message}`);
        updateOnlinePhaseButton();
    }
}

window.handleOnlinePassTurn = handleOnlinePassTurn;

// =========================
// Selected Card State
// =========================

let selectedHandCard = null;
let selectedHandCardData = null;
let pendingReplacePlay = null;

let selectedBoardCard = null;
let selectedBoardCardData = null;
let selectedDonAttachment = null;

let pendingAttack = null;
let currentAttack = null;
let pendingBlock = null;
let pendingTrashChoice = null;
let combatNextPhaseAction = null;
let pendingBoardChoice = null;

const renderedBoardCardStates = new Map();

// =========================
// Game State
// =========================

let gameState = null;

// =========================
// UI Bridge
// =========================

let ui = null;

// =========================
// Game Initialization
// =========================

function getSelectedDeckIds() {
    const params = new URLSearchParams(window.location.search);
    const defaultDeckId = window.getAvailableDecks?.()[0]?.id;

    return {
        player1DeckId: params.get("player1Deck") || defaultDeckId,
        player2DeckId: params.get("player2Deck") || defaultDeckId
    };
}

function getPracticeSnapshotDecks() {
    try {
        const raw = sessionStorage.getItem("custom-cards-sim-practice-decks");
        if (!raw) return null;

        const payload = JSON.parse(raw);
        if (!payload?.player?.leaderId || !payload?.opponent?.leaderId) {
            return null;
        }

        return {
            player1Deck: snapshotToDeckDefinition(payload.player, "practice-player-1"),
            player2Deck: snapshotToDeckDefinition(payload.opponent, "practice-player-2"),
            // Each board's own DON!! deck id (player -> p1 seat, opponent -> p2).
            donDeckIds: {
                player1: (payload.donDecks && payload.donDecks.player) || "",
                player2: (payload.donDecks && payload.donDecks.opponent) || ""
            }
        };
    } catch (error) {
        console.warn("Could not load selected practice decks.", error);
        return null;
    }
}

function snapshotToDeckDefinition(snapshot, id) {
    const deckText = Object.entries(snapshot.deck || {})
        .filter(([, qty]) => Number(qty) > 0)
        .map(([cardId, qty]) => `${Number(qty)}x${cardId}`)
        .join("\n");

    // Dual Leader: `leaderKey` is always the STATS leader (its life + power apply
    // to both) and `leaderKey2` the linked twin. The builder stores leader 1 / 2 in
    // pick order; `statsLeader` ("1"/"2", chosen before the game) decides which is
    // which. A normal deck has no second leader.
    const dual = Boolean(snapshot.dualLeader && snapshot.leaderId2);
    const swap = dual && String(snapshot.statsLeader) === "2";

    return {
        id,
        name: snapshot.name || "Practice Deck",
        leaderKey: swap ? snapshot.leaderId2 : snapshot.leaderId,
        leaderKey2: dual ? (swap ? snapshot.leaderId : snapshot.leaderId2) : "",
        deckText,
        // Token types ride along with the deck - they're not part of deckText
        // because they are not deck contents.
        tokens: Array.isArray(snapshot.tokens) ? snapshot.tokens : [],
        // Cards set to start already in play (see applyStartingCards).
        startingCards: Array.isArray(snapshot.startingCards) ? snapshot.startingCards : []
    };
}

function createInitialPlayerState(playerName, deckDefinition) {
    // Prefer a deck whose leader actually exists in the card pool. The bundled
    // ST01 starter deck points at a leader this app doesn't ship, so falling
    // back to it blindly made the practice board fail to load entirely.
    const available = window.getAvailableDecks?.() || [];
    const playable = available.filter(deck => window.isDeckLeaderAvailable?.(deck) !== false);
    const selectedDeck = deckDefinition || playable[0] || available[0];

    if (!selectedDeck) {
        throw new Error("No decks are available. Build and save a deck in the Deck Builder first.");
    }

    const leaders = window.leaders || {};
    const key = selectedDeck.leaderKey;
    const findLeader = (leaderKey) => {
        let found = leaders[leaderKey];
        if (!found) {
            found = Object.values(leaders).find(entry =>
                entry?.cardNumber === leaderKey || entry?.id === leaderKey) || null;
        }
        if (!found && typeof window.getCardById === "function") {
            found = window.getCardById(leaderKey);
        }
        return found || null;
    };
    const leader = findLeader(key);
    // Dual Leader twin. A missing second leader just degrades to a normal
    // single-leader game rather than failing the whole match.
    const leader2 = selectedDeck.leaderKey2 ? findLeader(selectedDeck.leaderKey2) : null;

    if (!leader) {
        throw new Error(
            `Leader "${key}" for deck "${selectedDeck.name}" isn't in your card pool. ` +
            `Build and save a deck using one of your own leaders.`
        );
    }

    const player = {
        name: playerName,
        don: 0,
        restedDon: 0,
        donDeck: 10,
        // Custom DON!! deck limit / art (default 10 + standard image).
        donMax: 10,
        donArts: null,
        donNums: null,
        turns: 0,
        deck: shuffleDeck(parseDeckText(selectedDeck.deckText)),
        deckName: selectedDeck.name,
        // Kept so a background card load can top up any cards that weren't in the
        // fast targeted load yet (see topUpMissingDeckCards).
        deckDef: selectedDeck.deckText,
        hasMulliganed: false,
        hand: [],
        life: [],
        trash: [],
        leader: createCardInstance(leader),
        leader2: leader2 ? createCardInstance(leader2) : null,
        characters: [],
        stage: null,
        // Extra utility piles (custom zones for leader-effect ideas)
        extraFaceUp: [],
        extraFaceDown: [],
        // Extra stage-like single-card slots (hold 0 or 1 card each).
        extraSlotA: [],
        extraSlotB: [],
        // Second character row on this seat (Extra Slots). Synced so both see it.
        extraRow: false,
        // Face-up pile of token copies created during the match.
        tokens: [],
        // Token TYPES this deck makes available. Copies are created and removed
        // freely at the table, so this list never shrinks during a match - it is
        // the menu, not the supply.
        tokenTypes: resolveTokenTypes(selectedDeck.tokens)
    };

    // Move any "start in play" cards out of the freshly-built deck into their
    // chosen zones (character field, stage, trash, life, hand, token zone). If a second row
    // of character slots is needed for them, turn it on so they're all visible.
    if (typeof applyStartingCards === "function") {
        applyStartingCards(player, selectedDeck.startingCards);
        if ((player.characters?.length || 0) > 5) player.extraRow = true;
    }

    return player;
}

// Turn saved token ids into full card objects once, at match start, so the token
// picker can render art without hitting the database on every open. Unknown ids
// are dropped rather than throwing - a deck should still be playable if a token
// card was deleted from the pool.
function resolveTokenTypes(tokenIds) {
    if (!Array.isArray(tokenIds)) return [];

    // Read the card map directly rather than via getCardById, which logs a
    // console error on every miss - a missing token is expected, not a fault.
    const database = window.cardDatabase || {};

    return tokenIds.map(id => database[id]).filter(Boolean);
}

// A blank player with every zone empty. Spectators own no deck, so their board
// is built entirely from the match's public state (applyOnlinePlayerState) - this
// just gives that state something to populate without requiring a saved deck.
function createEmptyPlayerState(playerName) {
    return {
        name: playerName,
        don: 0,
        restedDon: 0,
        donDeck: 10,
        donMax: 10,
        donArts: null,
        donNums: null,
        turns: 0,
        deck: [],
        deckName: playerName,
        hasMulliganed: false,
        hand: [],
        life: [],
        trash: [],
        leader: null,
        leader2: null,
        characters: [],
        stage: null,
        extraFaceUp: [],
        extraFaceDown: [],
        extraSlotA: [],
        extraSlotB: [],
        // Second character row on this seat (Extra Slots). Synced so both see it.
        extraRow: false,
        tokens: [],
        tokenTypes: []
    };
}

function createInitialGameState() {
    // Online players AND spectators get EMPTY starting players: the real decks,
    // hands and board come from the match's server state (applyOnlinePlayerState /
    // applyOnlinePrivateState). Building from LOCAL decks here was wrong for online
    // - it pulled whatever deck happened to be selected/saved on this device (so
    // both sides showed the same deck), and if that local deck's leader wasn't in
    // the pool it threw "Failed to load card database" and broke the whole match.
    if (isSpectator || isOnlineMatch) {
        return {
            player1: createEmptyPlayerState("Player 1"),
            player2: createEmptyPlayerState("Player 2"),

            diceWinner: null,
            firstPlayer: null,
            secondPlayer: null,
            currentPlayer: null,
            turnNumber: 1,
            currentPhase: "diceRoll"
        };
    }

    const practiceDecks = getPracticeSnapshotDecks();

    if (practiceDecks) {
        return {
            player1: createInitialPlayerState("Player 1", practiceDecks.player1Deck),
            player2: createInitialPlayerState("Player 2", practiceDecks.player2Deck),

            diceWinner: null,
            firstPlayer: null,
            secondPlayer: null,
            currentPlayer: null,
            turnNumber: 1,
            currentPhase: "diceRoll"
        };
    }

    const selectedDeckIds = getSelectedDeckIds();
    const player1Deck = window.getDeckById(selectedDeckIds.player1DeckId);
    const player2Deck = window.getDeckById(selectedDeckIds.player2DeckId);

    return {
        player1: createInitialPlayerState("Player 1", player1Deck),
        player2: createInitialPlayerState("Player 2", player2Deck),

        diceWinner: null,
        firstPlayer: null,
        secondPlayer: null,
        currentPlayer: null,
        turnNumber: 1,
        currentPhase: "diceRoll"
    };
}

function createUiBridge() {
    return {
        updateDonDisplay,
        renderDonDecks,
        renderHands,
        renderDecks,
        renderLifeCards,
        renderLeaders,
        renderCharacters,
        renderTrash,
        renderStages,
        lookTopCardsAddToHand,
        chooseBoardCard: showBoardCardChoice,
        chooseEffectActivation,
        chooseEffectOption,
        revealCards: publishOnlineReveal
    };
}

// =========================
// Animation Helpers
// =========================

function takeCardAnimationClass(card) {
    const animation = card?.uiAnimation;

    if (!animation) {
        return "";
    }

    delete card.uiAnimation;

    return `card-${animation}-animation`;
}

function getBoardCardRenderKey(playerKey, cardType, slotIndex = "") {
    return `${playerKey}:${cardType}:${slotIndex}`;
}

function getBoardStateAnimationClass(card, renderKey) {
    if (!card || !renderKey) {
        return "";
    }

    const currentState = card.state || "active";
    const previousState = renderedBoardCardStates.get(renderKey);

    renderedBoardCardStates.set(renderKey, currentState);

    if (!previousState || previousState === currentState) {
        return "";
    }

    if (previousState === "active" && currentState === "rested") {
        return "card-rest-transition";
    }

    if (previousState === "rested" && currentState === "active") {
        return "card-ready-transition";
    }

    return "";
}

function applyCardAnimationClass(element, animationClass) {
    if (!element || !animationClass) {
        return;
    }

    element.classList.add(animationClass);
}

// Apply board display preferences from the Settings page (stored in
// localStorage 'gameSettings'). Right now this just controls whether the extra
// stage-like slots are shown; on by default.
// Extra board slots on/off. Stored under optcgExtraSlots so the home Settings
// page and the on-board toggle button share one source of truth. Off by default.
function extraSlotsEnabled() {
    return localStorage.getItem("optcgExtraSlots") === "true";
}

// "Extra Slots" now means a second CHARACTER row on your seat. The flag lives on
// the player (gameState) and is synced, so the opponent sees your extra row too.
// extraSlotsEnabled() (localStorage) is just the remembered default for new games.

// Which seat is "mine" to toggle: my own side online, or player1 in solo.
function ownExtraRowKey() {
    if (isOnlineMatch && !isSpectator) return getOwnOnlinePlayerKey();
    return "player1";
}

function applyBoardDisplaySettings() {
    applyExtraRowLayout();
    applyHandFanSetting();
}

// Flat hand (no fanning): when on, hand cards lay side by side instead of the
// overlapping fan. Stored under optcgFlatHand by the home Settings page; the CSS
// (body.hand-flat .hand-card) does the actual layout swap.
function applyHandFanSetting() {
    let flat = false;
    try { flat = localStorage.getItem("optcgFlatHand") === "true"; } catch {}
    document.body.classList.toggle("hand-flat", flat);
}

// Reflect the setting live if it's changed on the Settings tab in another tab.
window.addEventListener("storage", (e) => {
    if (e.key === "optcgFlatHand") applyHandFanSetting();
});

// Show/hide each seat's second character row, size the board canvas to match,
// and keep the toggle button's label in step. Called on load, on toggle, and
// whenever online state arrives (so the opponent's choice is reflected).
function applyExtraRowLayout() {
    const p1On = Boolean(gameState?.player1?.extraRow);
    const p2On = Boolean(gameState?.player2?.extraRow);

    // Find each seat's play-area by the cards it actually holds, NOT by the
    // .player-area/.opponent-area class - those get SWAPPED when the local player
    // is p2 (see the seat-swap at match connect), so a hard-coded mapping would
    // put the extra row on the wrong side of your own screen.
    const areaFor = key => document.querySelector(`.character-slot[data-player="${key}"]`)?.closest(".play-area");
    areaFor("player1")?.classList.toggle("extra-row-on", p1On);
    areaFor("player2")?.classList.toggle("extra-row-on", p2On);

    // Grow the fixed board canvas one row-height per active seat so the whole
    // board just scales down to fit - never clipped, never scrolled.
    document.documentElement.style.setProperty("--board-extra-rows", String((p1On ? 1 : 0) + (p2On ? 1 : 0)));

    const btn = document.getElementById("toggleExtraSlotsTool");
    if (btn) {
        const mine = Boolean(gameState?.[ownExtraRowKey()]?.extraRow);
        btn.textContent = `▦ Extra Slots: ${mine ? "On" : "Off"}`;
    }
    fitBoardToViewport();
}

function setupExtraSlotsToggle() {
    const btn = document.getElementById("toggleExtraSlotsTool");
    if (!btn) return;
    btn.addEventListener("click", () => {
        if (!gameState || (isOnlineMatch && isSpectator)) return;
        const key = ownExtraRowKey();
        const next = !gameState[key]?.extraRow;
        if (isOnlineMatch) {
            // Online: only your own seat.
            if (gameState[key]) gameState[key].extraRow = next;
        } else {
            // Solo: you control both sides, so toggle them together.
            gameState.player1.extraRow = next;
            gameState.player2.extraRow = next;
        }
        // Remember the choice as the default for future games.
        try { localStorage.setItem("optcgExtraSlots", String(next)); } catch {}
        window.ccSyncPush?.("optcgExtraSlots");
        applyExtraRowLayout();
        renderCharacters();
        window.scheduleOnlineBoardSync?.();
    });
}

// The extra-slots preference (optcgExtraSlots) is synced per account and can LAND
// AFTER the board finished initialising. A PRACTICE board seeds its extra row once
// at init (from localStorage) and never re-reads, so if the synced value arrives
// late the extra row stays off — the "extra slots show in multiplayer but not
// practice vs self" bug (online is fine: it restores extraRow from the synced
// match board on every update). When synced settings apply, re-seed practice.
document.addEventListener("cc-sync-applied", (e) => {
    const keys = e.detail;
    if (Array.isArray(keys) && !keys.includes("optcgExtraSlots")) return;
    if (isOnlineMatch || isSpectator || !gameState) return;   // online = from match board
    const on = extraSlotsEnabled();
    if (gameState.player1) gameState.player1.extraRow = on;
    if (gameState.player2) gameState.player2.extraRow = on;
    applyExtraRowLayout();
    renderCharacters();
});

// =========================
// Dice & coin roller
// =========================
// A player rolls a coin / d6 / d12 and the result is shown to BOTH players: in
// an online match it's broadcast through the same chat channel both clients
// already listen to; in practice it's written to the local game log. Works the
// same in both modes because they share this page.
const ROLL_EMOJI = { coin: "🪙", d6: "🎲", d12: "🎲" };

function rollResult(kind) {
    if (kind === "coin") return Math.random() < 0.5 ? "Heads" : "Tails";
    const sides = kind === "d12" ? 12 : 6;
    return String(1 + Math.floor(Math.random() * sides));
}

function diceRollText(kind, result) {
    if (kind === "coin") return `flipped a coin → ${result}`;
    return `rolled a ${kind.toUpperCase()} → ${result}`;
}

function ownRollerName() {
    if (isOnlineMatch) return onlinePlayerLabels[playerSlot === "p2" ? "p2" : "p1"] || "Player";
    return "You";
}

async function broadcastRoll(kind) {
    const result = rollResult(kind);
    const text = diceRollText(kind, result);
    const emoji = ROLL_EMOJI[kind] || "🎲";

    // Online: push it through the match chat so BOTH players render it. The
    // sender comes back through our own chat subscription, so there's no local
    // echo to add. The "🎲 name" sender label keeps it distinct from normal chat
    // and isn't anyone's own-chat name, so it renders identically for both sides.
    if (isOnlineMatch && onlineMultiplayerService?.sendChatMessage) {
        if (isSpectator) return;   // spectators watch, they don't roll
        try {
            await onlineMultiplayerService.sendChatMessage(roomCode, `${emoji} ${ownRollerName()}`, text);
        } catch (error) {
            console.warn("Could not broadcast roll:", error);
            // Fallback log uses only the fixed roll text (no user-set nickname),
            // since addGameLog renders as HTML.
            addGameLog(`${emoji} ${text}`);
        }
        return;
    }

    // Practice / solo: no opponent to sync with, so log it locally. The name is
    // the fixed "You", so it's safe to interpolate into the HTML log.
    addGameLog(`${emoji} You ${text}`);
}

function setupDiceRoller() {
    const bind = (id, kind) => {
        document.getElementById(id)?.addEventListener("click", () => broadcastRoll(kind));
    };
    bind("rollCoinBtn", "coin");
    bind("rollD6Btn", "d6");
    bind("rollD12Btn", "d12");
}

// =========================
// Add from Outside of Play
// =========================
// Bring a resource in that isn't in your deck: bump your DON!! deck by one, or
// search the whole card pool and drop a card into your hand ready to play.
// Modeled on the token picker (searchable list, stays open so you can add
// several in a row).

// Which side the button acts on: your own seat online, the active seat in
// practice (you control both), falling back to Player 1.
function outsidePlayTargetPlayer() {
    if (isSpectator || !gameState) return null;
    if (isOnlineMatch) {
        const key = getOwnOnlinePlayerKey();
        return key ? gameState[key] : null;
    }
    return gameState.currentPlayer || gameState.player1 || null;
}

function setupOutsidePlayButton() {
    const btn = document.getElementById("addOutsidePlayBtn");
    if (!btn) return;
    // Spectators can't change the board.
    if (isSpectator) { btn.classList.add("hidden"); return; }
    btn.addEventListener("click", showAddOutsideMenu);
}

// Add one card to the player's DON!! deck (its max), so one more DON!! becomes
// available to put on the field over the game. Synced so both sides see it.
function addDonFromOutside() {
    const player = outsidePlayTargetPlayer();
    if (!player) return;
    player.donMax = donMaxFor(player) + 1;
    updateDonDisplay();
    window.scheduleOnlineBoardSync?.();
    addGameLog(`${player.name} added a DON!! from outside of play (DON!! deck is now ${donMaxFor(player)}).`);
}

// Take one card back OUT of the player's DON!! deck. Can't drop the deck below
// the DON!! already on the field (those cards came from it), so remove those
// first if you want to go lower.
function removeDonFromOutside() {
    const player = outsidePlayTargetPlayer();
    if (!player) return false;
    const onField = getDonOnField(player);
    const current = donMaxFor(player);
    if (current <= onField) {
        addGameLog(`${player.name} can't remove a DON!! — none left in the DON!! deck (rest are on the field).`);
        return false;
    }
    player.donMax = current - 1;
    updateDonDisplay();
    window.scheduleOnlineBoardSync?.();
    addGameLog(`${player.name} removed a DON!! from outside of play (DON!! deck is now ${donMaxFor(player)}).`);
    return true;
}

// Drop a chosen card straight into the player's hand, ready to play normally.
function addCardFromOutside(card, player) {
    if (!card || !player) return;
    if (!Array.isArray(player.hand)) player.hand = [];
    const instance = createCardInstance(card);
    instance.fromOutsideOfPlay = true;
    player.hand.push(instance);
    renderHands();
    window.scheduleOnlineBoardSync?.();
    addGameLog(`${player.name} added ${card.name || "a card"} to their hand from outside of play.`, [card]);
}

// The small chooser: DON!! deck +1, or open the card search.
function showAddOutsideMenu() {
    const player = outsidePlayTargetPlayer();
    if (!player) return;
    document.getElementById("outsidePlayMenuOverlay")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "outsidePlayMenuOverlay";
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,0.72);display:flex;align-items:center;justify-content:center;z-index:10000;";

    const popup = document.createElement("div");
    popup.style.cssText = "width:90%;max-width:380px;background:rgba(20,20,20,0.98);border:2px solid #888;border-radius:10px;padding:18px;display:flex;flex-direction:column;gap:12px;";

    const title = document.createElement("h2");
    title.style.cssText = "color:#fff;margin:0;font-size:15px;text-align:center;";
    title.textContent = `Add from Outside of Play — ${player.name}`;
    popup.appendChild(title);

    // DON!! deck: add or remove one, with a live remaining-in-deck count. Stays
    // open so you can adjust by several in a row.
    const donWrap = document.createElement("div");
    donWrap.style.cssText = "border:1px solid #b8860b;border-radius:6px;background:rgba(224,168,0,0.12);padding:10px;display:flex;flex-direction:column;gap:8px;";

    const donLabel = document.createElement("div");
    donLabel.style.cssText = "color:#fff;font-size:13px;font-weight:700;";
    const donCount = () => Math.max(0, donMaxFor(player) - getDonOnField(player));
    const paintDon = () => {
        donLabel.innerHTML = `🟠 <strong>DON!! card</strong> — <span style="color:#ffd966;">${donCount()} in DON!! deck</span>`;
    };
    paintDon();
    donWrap.appendChild(donLabel);

    const donRow = document.createElement("div");
    donRow.style.cssText = "display:flex;gap:8px;";
    const donAdd = document.createElement("button");
    donAdd.textContent = "+ Add one";
    donAdd.style.cssText = "flex:1;padding:9px;font-size:12px;font-weight:700;cursor:pointer;border-radius:6px;border:1px solid #0e9f70;background:#10b981;color:#000;";
    donAdd.addEventListener("click", () => { addDonFromOutside(); paintDon(); });
    const donRemove = document.createElement("button");
    donRemove.textContent = "− Remove one";
    donRemove.style.cssText = "flex:1;padding:9px;font-size:12px;font-weight:700;cursor:pointer;border-radius:6px;border:1px solid #c82333;background:#dc3545;color:#fff;";
    donRemove.addEventListener("click", () => { removeDonFromOutside(); paintDon(); });
    donRow.appendChild(donAdd);
    donRow.appendChild(donRemove);
    donWrap.appendChild(donRow);
    popup.appendChild(donWrap);

    const cardBtn = document.createElement("button");
    cardBtn.style.cssText = "padding:12px;font-size:13px;font-weight:700;cursor:pointer;border-radius:6px;border:1px solid #0e7490;background:#0891b2;color:#fff;text-align:left;";
    cardBtn.innerHTML = "🔍 <strong>Card</strong><br><span style='font-weight:400;font-size:11px;'>Search the card list and add one to your hand.</span>";
    cardBtn.addEventListener("click", () => {
        removeAddOutsideMenu();
        showOutsideCardPicker(player);
    });
    popup.appendChild(cardBtn);

    const closeBtn = document.createElement("button");
    closeBtn.textContent = "Cancel";
    closeBtn.style.cssText = "padding:8px;font-size:12px;font-weight:700;cursor:pointer;border-radius:6px;border:1px solid #5a6268;background:#6c757d;color:#fff;";
    closeBtn.addEventListener("click", removeAddOutsideMenu);
    popup.appendChild(closeBtn);

    overlay.appendChild(popup);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) removeAddOutsideMenu(); });
    document.body.appendChild(overlay);
}

function removeAddOutsideMenu() {
    document.getElementById("outsidePlayMenuOverlay")?.remove();
}

// Searchable picker over the WHOLE card pool. The board normally loads only the
// cards the decks need (fast on mobile), so make sure the full library is loaded
// before listing, then filter as you type.
async function showOutsideCardPicker(player) {
    if (!player) return;
    removeOutsideCardPicker();

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "outsideCardPickerOverlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.78);display:flex;align-items:center;justify-content:center;z-index:10000;";

    const popup = document.createElement("div");
    popup.style.cssText = "width:95%;max-width:1000px;max-height:90vh;background:rgba(20,20,20,0.98);border:2px solid #888;border-radius:8px;display:flex;flex-direction:column;overflow:hidden;";

    const header = document.createElement("div");
    header.style.cssText = "padding:10px 16px;border-bottom:1px solid #555;display:flex;flex-direction:column;gap:8px;";

    const title = document.createElement("h2");
    title.style.cssText = "color:#fff;margin:0;font-size:14px;";
    title.textContent = `Add a card to ${player.name}'s hand`;
    header.appendChild(title);

    const search = document.createElement("input");
    search.type = "text";
    search.placeholder = "Search by name or card number…";
    search.autocomplete = "off";
    search.spellcheck = false;
    search.style.cssText = "width:100%;padding:8px 10px;font-size:13px;border-radius:6px;border:1px solid #666;background:#111;color:#fff;box-sizing:border-box;";
    header.appendChild(search);

    const grid = document.createElement("div");
    grid.style.cssText = "padding:12px;display:flex;flex-wrap:wrap;gap:12px;overflow-y:auto;align-content:flex-start;flex:1;";
    grid.textContent = "Loading card list…";

    const footer = document.createElement("div");
    footer.style.cssText = "padding:8px 12px;border-top:1px solid #555;display:flex;justify-content:space-between;align-items:center;";
    const hint = document.createElement("span");
    hint.style.cssText = "color:#bbb;font-size:11px;";
    footer.appendChild(hint);
    const closeButton = document.createElement("button");
    closeButton.textContent = "Close";
    closeButton.style.cssText = "padding:6px 16px;font-size:12px;font-weight:700;cursor:pointer;border-radius:4px;border:1px solid #5a6268;background:#6c757d;color:#fff;";
    closeButton.addEventListener("click", removeOutsideCardPicker);
    footer.appendChild(closeButton);

    popup.appendChild(header);
    popup.appendChild(grid);
    popup.appendChild(footer);
    overlay.appendChild(popup);
    overlay.addEventListener("click", (event) => { if (event.target === overlay) removeOutsideCardPicker(); });
    document.body.appendChild(overlay);

    // List every card WITHOUT loading all their art (the full library with art is
    // hundreds of MB and crashed the tab); the few shown load their art from the
    // device cache, and the one you add is loaded properly.
    let listed = [];
    if (typeof window.listAllGameCardsLight === "function") {
        try { listed = await window.listAllGameCardsLight(); } catch { listed = []; }
    }
    if (!listed.length) listed = Object.values(window.cardDatabase || {});
    // The user may have closed the picker while it loaded.
    if (!document.getElementById("outsideCardPickerOverlay")) return;

    const MAX_RESULTS = 60;
    const allCards = listed
        .filter(c => c && c.name)
        .sort((a, b) => String(a.name).localeCompare(String(b.name)));

    const renderResults = () => {
        const q = search.value.trim().toLowerCase();
        let matches = allCards;
        if (q) {
            matches = allCards.filter(c =>
                String(c.name || "").toLowerCase().includes(q) ||
                String(c.cardNumber || "").toLowerCase().includes(q) ||
                String(c.id || "").toLowerCase().includes(q));
        }
        const shown = matches.slice(0, MAX_RESULTS);
        grid.innerHTML = "";

        if (!allCards.length) {
            grid.textContent = "No cards available.";
            hint.textContent = "";
            return;
        }
        if (!shown.length) {
            grid.textContent = "No cards match your search.";
            hint.textContent = `0 of ${allCards.length} cards`;
            return;
        }

        shown.forEach(card => {
            const cell = document.createElement("div");
            cell.style.cssText = "width:130px;display:flex;flex-direction:column;gap:6px;align-items:center;";

            const img = document.createElement("img");
            let art = cardArtSrc(card);
            img.src = art;
            img.alt = card.name || "Card";
            img.loading = "lazy";
            img.style.cssText = "width:100%;border-radius:6px;display:block;cursor:pointer;";
            img.addEventListener("mouseenter", () => showCardPreview(art));
            img.addEventListener("click", () => showBigCardImage(art));
            cell.appendChild(img);
            // Listed without art in memory: fetch this one card's picture.
            if (art === cardBackImage && card.__storageKey && typeof window.getGameCardArt === "function") {
                window.getGameCardArt(card.__storageKey).then(src => {
                    if (src) { art = src; img.src = src; }
                });
            }

            const label = document.createElement("div");
            label.style.cssText = "color:#fff;font-size:11px;font-weight:700;text-align:center;line-height:1.2;";
            label.textContent = card.name || "Card";
            cell.appendChild(label);

            const addButton = document.createElement("button");
            addButton.textContent = "+ Add to hand";
            addButton.style.cssText = "width:100%;padding:5px;font-size:11px;font-weight:700;cursor:pointer;border-radius:4px;border:1px solid #0e9f70;background:#10b981;color:#000;";
            addButton.addEventListener("click", async () => {
                // Load the real card (with its art) before it goes into your hand.
                const number = card.cardNumber || card.id;
                if (number && typeof window.loadGameCards === "function" && !window.cardDatabase?.[number] && !window.leaders?.[number]) {
                    addButton.textContent = "Adding…";
                    try { await window.loadGameCards([number]); } catch (_) { /* add what we have */ }
                }
                const full = (number && (window.cardDatabase?.[number] || window.leaders?.[number])) || card;
                addCardFromOutside(full, player);
                addButton.textContent = "Added ✓";
                addButton.style.background = "#6c757d";
                addButton.style.color = "#fff";
                setTimeout(() => {
                    addButton.textContent = "+ Add to hand";
                    addButton.style.background = "#10b981";
                    addButton.style.color = "#000";
                }, 900);
            });
            cell.appendChild(addButton);

            grid.appendChild(cell);
        });

        hint.textContent = matches.length > shown.length
            ? `Showing ${shown.length} of ${matches.length} matches — refine your search`
            : `${shown.length} card${shown.length === 1 ? "" : "s"}`;
    };

    search.addEventListener("input", renderResults);
    renderResults();
    search.focus();
}

function removeOutsideCardPicker() {
    document.getElementById("outsideCardPickerOverlay")?.remove();
}

// The exact card numbers/ids the game needs, so the board pulls only THOSE from
// the shared library instead of the whole thing (fast on mobile). Only practice
// knows both decks up front; online/spectator get the opponent's cards live over
// the sync, so they return null and load everything.
function collectNeededCardNumbers() {
    if (isOnlineMatch || isSpectator) return null;
    const practice = getPracticeSnapshotDecks();
    if (!practice) return null;

    const nums = new Set();
    [practice.player1Deck, practice.player2Deck].forEach(deck => {
        if (!deck) return;
        if (deck.leaderKey) nums.add(deck.leaderKey);
        if (deck.leaderKey2) nums.add(deck.leaderKey2);
        (deck.tokens || []).forEach(token => token && nums.add(token));
        String(deck.deckText || "").split(/\n+/).forEach(line => {
            const match = line.trim().match(/^\d+x(.+)$/i);
            if (match) nums.add(match[1].trim());
        });
    });
    return nums.size ? nums : null;
}

// Online and spectating: both decks are already on the room before the board
// opens (players/pX/deck), so load just THEIR cards - like practice does - instead
// of the whole library with its art. That full load (hundreds of MB, and the deal
// could trigger another one) is what crashed the tab with "Aw, Snap" when joining
// a match. Anything else a player brings in later is fetched on demand.
async function collectOnlineNeededCardNumbers() {
    if (!isOnlineMatch || !roomCode) return null;
    // Never an empty set: an empty set means "no filter" further down, which is
    // the full load again. The built-in all-colour leader is always safe to ask for.
    const nums = new Set(["OMNI-999"]);
    const addDeck = (deck) => {
        if (!deck) return;
        [deck.leaderKey, deck.leaderKey2].forEach(key => key && nums.add(String(key)));
        (Array.isArray(deck.tokens) ? deck.tokens : []).forEach(token => token && nums.add(String(token)));
        (Array.isArray(deck.startingCards) ? deck.startingCards : [])
            .forEach(entry => entry && entry.id && nums.add(String(entry.id)));
        String(deck.deckText || "").split(/\n+/).forEach(line => {
            const match = line.trim().match(/^\d+x(.+)$/i);
            if (match) nums.add(match[1].trim());
        });
    };
    try {
        const app = await import("../firebase/firebaseApp.js");
        await app.signInGuest();
        await app.waitForUser();
        const db = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");
        const [playersSnap, rematchSnap] = await Promise.all([
            db.get(db.ref(app.database, `matches/${roomCode}/players`)),
            db.get(db.ref(app.database, `matches/${roomCode}/rematch`))
        ]);
        const players = playersSnap.val() || {};
        const rematch = rematchSnap.val() || {};
        ["p1", "p2"].forEach(slot => {
            addDeck(players[slot]?.deck);
            addDeck(rematch[slot]?.deck);
        });
    } catch (error) {
        console.warn("Couldn't read the decks for this match; cards will load as they're seen.", error);
    }
    // Your own DON!! deck's cards (custom DON!! art).
    try {
        const donId = localStorage.getItem(DON_ACTIVE_DECK_KEY) || "";
        const donDeck = donId ? getSavedDonDeckList().find(d => d.id === donId) : null;
        (donDeck?.cards || []).forEach(c => c && c.n && nums.add(String(c.n)));
    } catch (_) { /* standard DON!! */ }
    return nums;
}

// The card ids that are set to start in play (practice only). These must be fully
// loaded before the board is built so applyStartingCards can place them.
function collectStartingCardIds() {
    if (isOnlineMatch || isSpectator) return [];
    const practice = getPracticeSnapshotDecks();
    if (!practice) return [];
    const ids = [];
    [practice.player1Deck, practice.player2Deck].forEach(deck => {
        (deck && Array.isArray(deck.startingCards) ? deck.startingCards : [])
            .forEach(entry => { if (entry && entry.id) ids.push(entry.id); });
    });
    return ids;
}

// The online card load pulls YOUR saved decks first, then the rest of the shared
// library in the background. When that finishes, re-render so any opponent cards
// that were waiting on their artwork now show it.
// Copy freshly-loaded card data (art, name, stats) onto the existing card
// INSTANCES on the board, so cards that were built before their data arrived
// (background load) render correctly without rebuilding the whole game.
function refreshCardDataFromDatabase() {
    if (!gameState || typeof window.getCardById !== "function") return;
    const FIELDS = ["image", "altArts", "altArt", "name", "cost", "power", "counter",
                    "color", "type", "cardType", "effect", "attribute", "cardNumber"];
    const refresh = (card) => {
        if (!card) return;
        const src = window.getCardById(card.cardNumber || card.id);
        if (!src) return;
        FIELDS.forEach(f => {
            const empty = card[f] === undefined || card[f] === null || card[f] === "";
            if (src[f] !== undefined && empty) card[f] = src[f];
        });
    };
    ["player1", "player2"].forEach(pk => {
        const p = gameState[pk]; if (!p) return;
        refresh(p.leader);
        [p.deck, p.hand, p.life, p.trash, p.characters,
         p.extraFaceUp, p.extraFaceDown, p.extraSlotA, p.extraSlotB]
            .forEach(arr => { if (Array.isArray(arr)) arr.forEach(refresh); });
        if (p.stage) refresh(p.stage);
    });
}

// parseDeckText drops cards that weren't loaded yet, so a background load can
// leave a deck a few cards short. Re-add any now-available cards to reach each
// deck's intended counts (inserted at random spots, face-down, so it's fair).
function topUpMissingDeckCards() {
    if (!gameState || typeof window.getCardById !== "function") return;
    ["player1", "player2"].forEach(pk => {
        const p = gameState[pk];
        if (!p || !p.deckDef || !Array.isArray(p.deck)) return;
        const have = {};
        const bump = k => { if (k) have[k] = (have[k] || 0) + 1; };
        const tally = arr => { if (Array.isArray(arr)) arr.forEach(c => {
            if (!c) return; bump(c.id); if (c.cardNumber && c.cardNumber !== c.id) bump(c.cardNumber);
        }); };
        [p.deck, p.hand, p.life, p.trash, p.characters,
         p.extraFaceUp, p.extraFaceDown, p.extraSlotA, p.extraSlotB].forEach(tally);
        if (p.stage) tally([p.stage]);

        String(p.deckDef).trim().split("\n").forEach(line => {
            const m = line.trim().match(/^(\d+)x(.+)$/i);
            if (!m) return;
            const want = parseInt(m[1], 10) || 0;
            const id = m[2].trim();
            for (let n = have[id] || 0; n < want; n++) {
                const src = window.getCardById(id);
                if (!src) break;   // still not loaded — try again next update
                const at = Math.floor(Math.random() * (p.deck.length + 1));
                p.deck.splice(at, 0, createCardInstance(src));
            }
        });
    });
}

window.onCardDatabaseUpdated = function reRenderAfterCardLoad() {
    if (typeof gameState === "undefined" || !gameState) return;
    try {
        // A background card load just landed — fill in any placeholder art and
        // restore deck cards that were dropped before their data was available.
        refreshCardDataFromDatabase();
        topUpMissingDeckCards();
        renderLeaders(); renderCharacters(); renderStages();
        renderTrash(); renderHands(); renderDecks();
        updateDonDisplay();   // custom DON!! art looked up by number
    } catch (e) { /* board not ready yet */ }
};

async function initializeGamePage() {
    applyBoardDisplaySettings();
    setupBoardBackground();
    setupExtraSlotsToggle();
    setupSidebarTurnToggles();
    setupDiceRoller();
    setupOutsidePlayButton();
    setupSfxToggle();
    setupDeckViewerInspect();
    try {
        const neededNumbers = isOnlineMatch
            ? await collectOnlineNeededCardNumbers()
            : collectNeededCardNumbers();
        await loadCardDatabase(neededNumbers);

        // "Start in play" cards MUST be loaded before the board is built, or
        // applyStartingCards can't find them in the deck and silently skips them
        // (the "sometimes it triggers, sometimes it doesn't" bug — a custom card
        // whose id ≠ its number can miss the fast targeted load). Look up any
        // that aren't loaded yet first - just those cards, not the whole library.
        const startIds = collectStartingCardIds();
        if (startIds.length && typeof window.loadGameCards === "function"
            && startIds.some(id => !window.getCardById(id))) {
            await window.loadGameCards(startIds);
        }

        try {
            gameState = createInitialGameState();
        } catch (buildErr) {
            // The fast targeted load can miss a card the board can't open without
            // (its leader keyed by an id ≠ its number). Look the decks' cards up
            // one more way and retry before surfacing the error.
            if (typeof window.loadGameCards === "function" && neededNumbers) {
                await window.loadGameCards(neededNumbers);
                gameState = createInitialGameState();
            } else {
                throw buildErr;
            }
        }

        // Apply the player's chosen custom DON!! deck (size + per-slot art). In
        // practice you control both sides, so both use it; online, only your own
        // side does and the opponent's DON!! count comes through the synced board.
        if (!isSpectator) {
            if (!isOnlineMatch) {
                // Practice: each board uses its own chosen DON!! deck.
                const ids = (getPracticeSnapshotDecks() || {}).donDeckIds || {};
                const d1 = resolveDonDeck(ids.player1 || "");
                const d2 = resolveDonDeck(ids.player2 || "");
                gameState.player1.donMax = d1.count;
                gameState.player1.donArts = d1.arts;
                gameState.player1.donNums = d1.nums;
                gameState.player2.donMax = d2.count;
                gameState.player2.donArts = d2.arts;
                gameState.player2.donNums = d2.nums;
            } else {
                // Online: apply your active DON!! deck to both; the opponent's real
                // DON!! deck arrives through the synced board.
                const activeDon = getActiveDonDeck();
                [gameState.player1, gameState.player2].forEach(player => {
                    player.donMax = activeDon.count;
                    player.donArts = activeDon.arts;
                    player.donNums = activeDon.nums;
                });
            }

            // Seed each seat's extra character row from the saved preference. In
            // solo you control both; online, just your own (the opponent's comes
            // through the synced board).
            const defaultExtraRow = extraSlotsEnabled();
            if (isOnlineMatch) {
                const key = ownExtraRowKey();
                if (gameState[key]) gameState[key].extraRow = defaultExtraRow;
            } else {
                gameState.player1.extraRow = defaultExtraRow;
                gameState.player2.extraRow = defaultExtraRow;
            }
        }
        applyExtraRowLayout();
        applyAllCosmetics();

        ui = createUiBridge();

        setupLifeArea("lifeArea", "lifeToggleText");
        setupLifeArea("opponentLifeArea", "opponentLifeToggleText");

        updateDonDisplay();
        renderDecks();
        renderDonDecks();
        renderLeaders();
        renderHands();
        renderCharacters();
        renderTrash();
        renderStages();
        renderExtraPiles();

        setupCharacterSlotInteractions();
        setupBoardLeaderSelection();
        setupCardPreview();
        setupDonAttachmentClearListener();
        autoStartSelfMatch();

        // DON!! deck is now chosen from a dropdown in the lobby/deck picker (its id
        // is read via getActiveDonDeck at init above), so the old in-game pop-up is
        // no longer shown.

        // Practice board: auto-lay each side's life from their leader's life
        // value. Online life is handled in maybeAutoLayOnlineLife after mulligan.
        if (!isOnlineMatch) {
            [gameState.player1, gameState.player2].forEach(player => {
                const { laid, needsManual } = autoLayLifeForPlayer(player, { topUp: true });
                if (laid > 0) {
                    addGameLog(`${player.name}: ${laid} life placed.`);
                } else if (needsManual) {
                    addGameLog(`⚠ ${player.name}'s leader has no life value set — lay life manually (set it in the card editor).`);
                }
            });
            renderLifeCards();
            renderDecks();
        }

        addGameLog(`
            Card database loaded. Game ready.<br>
            Player 1: ${gameState.player1.deckName}<br>
            Player 2: ${gameState.player2.deckName}
        `);

        initializeOnlineMultiplayer();
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to load card database: ${error.message}`);
    }
}

document.addEventListener("DOMContentLoaded", initializeGamePage);

// =========================
// Board Scale-to-Fit
// =========================

// The play field is a fixed ~1200-wide design board, scaled to fill the middle
// region BETWEEN the fixed side rails (Tools sidebar + piles rail on the left,
// preview/chat rail on the right). The rails stay full size; only the board
// scales. Also fits the piles rail to the viewport height so the full-size piles
// are always fully visible with no scrolling.
function fitBoardToViewport() {
    // Grows by one character-row (230px) per seat that has its extra row on.
    const extraRows = Number(getComputedStyle(document.documentElement).getPropertyValue("--board-extra-rows")) || 0;
    let DESIGN_WIDTH = 1210;
    let DESIGN_HEIGHT = 1120 + extraRows * 230;

    // On touch the board is re-laid-out (short & wide) by the mobile CSS, so its
    // real size no longer matches the desktop constants. MEASURE it instead - the
    // play-area's own width and the board's content height (it's a flex column,
    // so offsetHeight IS the content height) - and scale to whatever that is.
    // offset* is the pre-transform layout size, so this never feeds back on the
    // scale we set. Sanity floors guard against a mid-build measurement of 0.
    if (document.documentElement.classList.contains("touch-device")) {
        const boardEl = document.querySelector(".game-board");
        const paEl = boardEl && boardEl.querySelector(".play-area");
        const measuredW = paEl ? paEl.offsetWidth : 0;
        const measuredH = boardEl ? boardEl.offsetHeight : 0;
        if (measuredW > 400) DESIGN_WIDTH = measuredW;
        if (measuredH > 300) DESIGN_HEIGHT = measuredH;
    }
    const MARGIN = 16;

    // Rail widths, read from the CSS variables so the two stay in sync.
    const rootStyle = getComputedStyle(document.documentElement);
    const railPx = name => parseFloat(rootStyle.getPropertyValue(name)) || 0;
    const railsWidth = railPx("--tools-w") + railPx("--pile-rail-w") + railPx("--preview-rail-w");

    // Use the LAYOUT viewport (clientWidth/Height). On phones we render inside a
    // fixed-width (1980px) viewport so the whole desktop layout scales to fit;
    // window.innerWidth can lag that, but documentElement.clientWidth is the real
    // layout width, so the board sizes correctly against the rails either way.
    const vw = document.documentElement.clientWidth || window.innerWidth;
    const vh = document.documentElement.clientHeight || window.innerHeight;
    const availableWidth = vw - railsWidth - MARGIN;
    const availableHeight = vh - MARGIN;
    const scale = Math.max(
        0.15,
        Math.min(availableWidth / DESIGN_WIDTH, availableHeight / DESIGN_HEIGHT, 1)
    );
    document.documentElement.style.setProperty("--sim-board-scale", scale.toFixed(4));

    // Fit the piles rail to the viewport height: full size when they fit, shrunk
    // just enough when they don't, so they're always fully visible, never scrolled.
    const col = document.getElementById("extraZonesColumn");
    if (col) {
        const groups = [...col.querySelectorAll(".extra-zones-group")];
        // offsetHeight is the pre-transform layout height, so measuring here does
        // not feed back into the scale we're about to set.
        const natural = groups.reduce((h, g) => h + g.offsetHeight, 0) + Math.max(0, groups.length - 1) * 12 + 24;
        const pileFit = natural > 0 ? Math.min(1, (vh - 16) / natural) : 1;
        // The pile cards are the board's own card size, so they shrink WITH the
        // board (v304). They used to shrink only when they ran out of height, so
        // on a smaller window they stayed big next to the board's small cards.
        // Touch layouts keep the old rule (their board is laid out differently).
        const pileScale = document.documentElement.classList.contains("touch-device")
            ? pileFit
            : Math.min(pileFit, scale);
        document.documentElement.style.setProperty("--pile-scale", pileScale.toFixed(4));

        // Snug the piles (token zone included) against the board's left edge
        // (v301). The board is centred in its region, which left a wide gap
        // between it and the piles; the board itself keeps its size. Worked out
        // from layout sizes (not the transformed rects), so it can't feed back.
        const layoutEl = document.querySelector(".game-layout");
        const boardEl = document.querySelector(".game-board");
        let shift = 0;
        if (layoutEl && boardEl && getComputedStyle(col).display !== "none") {
            const region = layoutEl.getBoundingClientRect();
            const boardLeft = (region.left + region.right) / 2 - (boardEl.offsetWidth * scale) / 2;
            const pilesWidth = Math.max(0, ...groups.map(g => g.offsetWidth)) * pileScale;
            const pilesRight = railPx("--tools-w") + railPx("--pile-rail-w") / 2 + pilesWidth / 2;
            const PILE_GAP = 10;
            shift = Math.max(0, Math.round(boardLeft - PILE_GAP - pilesRight));
        }
        document.documentElement.style.setProperty("--pile-rail-shift", `${shift}px`);
    }

    // Arrows/notes are positioned in viewport space, so refresh them on rescale
    window.manualPlay?.reapplyAnnotations?.();
}

window.addEventListener("resize", fitBoardToViewport);
window.addEventListener("orientationchange", fitBoardToViewport);
// Some mobile webviews resize the visual viewport without firing window.resize
window.visualViewport?.addEventListener("resize", fitBoardToViewport);
document.addEventListener("DOMContentLoaded", fitBoardToViewport);

function setupDonAttachmentClearListener() {
    if (document.body.dataset.donAttachmentClearListener === "true") {
        return;
    }

    document.body.dataset.donAttachmentClearListener = "true";

    document.addEventListener("click", (event) => {
        if (!selectedDonAttachment) {
            return;
        }

        if (event.target.closest(".selectable-don, .don-attach-target, .board-leader-card, .board-character-card, .don-attachment-confirm")) {
            return;
        }

        clearSelectedDonAttachment({ silent: false });
    });
}

// =========================
// Blocker Target UI
// =========================

function clearBlockerTargets() {
    document.querySelectorAll(".blocker-target").forEach(target => {
        target.classList.remove("blocker-target");
    });
}

function enterBlockerStep(defenderPlayerKey, onResolve) {
    const defenderPlayer = gameState[defenderPlayerKey];

    if (!defenderPlayer || !currentAttack) {
        startCounterPhase(defenderPlayerKey, onResolve);
        return;
    }

    const availableBlockers = CardEffects.getAvailableBlockers(defenderPlayer);

    pendingBlock = {
        defenderPlayerKey,
        onResolve
    };

    clearBlockerTargets();

    availableBlockers.forEach(({ slotIndex }) => {
        const blockerElement = document.querySelector(
            `.board-character-card[data-player="${defenderPlayerKey}"][data-character-slot="${slotIndex}"]`
        );

        if (blockerElement) {
            blockerElement.classList.add("blocker-target");
        }
    });

    if (availableBlockers.length > 0) {
        addGameLog(`${defenderPlayer.name} may choose a Blocker or skip blocking.`);
    } else {
        addGameLog(`${defenderPlayer.name} has no available Blockers.`);
    }
}

async function handleBlockerSelection(playerKey, slotIndex) {
    if (!pendingBlock || !currentAttack) return;

    if (playerKey !== pendingBlock.defenderPlayerKey) {
        addGameLog("Only the defending player can block this attack.");
        return;
    }

    const defenderPlayer = gameState[playerKey];

    if (!defenderPlayer) return;

    const blockerCard = defenderPlayer.characters[slotIndex];

    if (!CardEffects.canBlock(blockerCard)) {
        addGameLog(`${blockerCard?.name ?? "That card"} cannot block.`);
        return;
    }

    const blockerData = {
        playerKey,
        cardType: "character",
        slotIndex
    };

    currentAttack.target = blockerData;

    restBoardCard(blockerData);

    drawAttackArrow(currentAttack.attacker, currentAttack.target);

    clearBlockerTargets();

    pendingBlock = null;

    addGameLog(`${defenderPlayer.name} blocked the attack with ${blockerCard.name}.`);

    resolveWhenBlockingEffectsBeforeCounter(defenderPlayer, blockerCard, () => {
        startCounterPhase(playerKey, () => {
            resolveCurrentAttack();
        });

        if (isOnlineMatch && onlinePublicState?.currentAttack) {
            syncOnlineCurrentAttack({
                ...onlinePublicState.currentAttack,
                target: currentAttack.target,
                targetPowerBonus: currentAttack.targetPowerBonus || 0,
                counterPhaseStarted: true
            }).catch(error => {
                console.error("Failed to sync online counter phase:", error);
            });
        }
    });

    await syncOnlinePublicBoardFromLocal();
}

function skipCurrentBlockStep(defenderPlayerKey, onResolve) {
    const defenderName = gameState[defenderPlayerKey]?.name ?? "Defender";

    pendingBlock = null;

    clearBlockerTargets();

    addGameLog(`${defenderName} skipped the Block Phase.`);

    startCounterPhase(defenderPlayerKey, onResolve);

    if (isOnlineMatch && onlinePublicState?.currentAttack) {
        syncOnlineCurrentAttack({
            ...onlinePublicState.currentAttack,
            target: currentAttack?.target || onlinePublicState.currentAttack.target,
            targetPowerBonus: currentAttack?.targetPowerBonus || 0,
            counterPhaseStarted: true
        }).catch(error => {
            console.error("Failed to sync online counter phase:", error);
        });
    }
}

// =========================
// Sound effects
// =========================
// A master mute toggle (persisted per device) covers ALL game sounds - the card
// click on every action AND the win/lose jingles.
const SFX_MUTED_KEY = "custom-cards-sim-sfx-muted-v1";
function sfxMuted() {
    try { return localStorage.getItem(SFX_MUTED_KEY) === "1"; } catch { return false; }
}
function setSfxMuted(muted) {
    try { localStorage.setItem(SFX_MUTED_KEY, muted ? "1" : "0"); } catch {}
    window.ccSyncPush?.(SFX_MUTED_KEY);
    updateSfxToggleLabel();
}
function updateSfxToggleLabel() {
    const btn = document.getElementById("toggleSoundTool");
    if (btn) btn.textContent = sfxMuted() ? "🔇 Sound: Off" : "🔊 Sound: On";
}
function setupSfxToggle() {
    const btn = document.getElementById("toggleSoundTool");
    if (!btn) return;
    updateSfxToggleLabel();
    btn.addEventListener("click", () => setSfxMuted(!sfxMuted()));
}

// Short "handling a card" click, played on card actions (move / draw / DON!! /
// life / etc). Two recordings, chosen at random so it's not repetitive.
const CARD_SFX_URLS = ["../sounds/card-1.mp3", "../sounds/card-2.mp3"];
// Warm the browser cache so the first play isn't delayed.
CARD_SFX_URLS.forEach(url => { try { const a = new Audio(url); a.preload = "auto"; } catch {} });

function playCardSound() {
    if (sfxMuted()) return;
    try {
        const url = CARD_SFX_URLS[Math.floor(Math.random() * CARD_SFX_URLS.length)];
        const audio = new Audio(url);   // fresh element so rapid actions can overlap
        audio.volume = 0.45;
        audio.play().catch(() => {});   // ignore "not allowed yet" - never throws
    } catch {}
}
// So manual-play.js's drop handlers can trigger the same click.
window.playCardSound = playCardSound;

// ── Win / lose jingles (synthesized with the Web Audio API, no files) ──
let _sfxCtx = null;
function getSfxContext() {
    try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return null;
        if (!_sfxCtx) _sfxCtx = new Ctx();
        if (_sfxCtx.state === "suspended") _sfxCtx.resume();
        return _sfxCtx;
    } catch { return null; }
}

// Play a little sequence of tones: [{ freq, start, dur, type, gain }].
function playTones(notes) {
    if (sfxMuted()) return;
    const ctx = getSfxContext();
    if (!ctx) return;
    const now = ctx.currentTime;
    notes.forEach(n => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = n.type || "triangle";
        osc.frequency.value = n.freq;
        const t0 = now + (n.start || 0);
        const dur = n.dur || 0.18;
        const peak = n.gain != null ? n.gain : 0.18;
        gain.gain.setValueAtTime(0.0001, t0);
        gain.gain.exponentialRampToValueAtTime(peak, t0 + 0.02);
        gain.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t0);
        osc.stop(t0 + dur + 0.03);
    });
}

// Happy rising arpeggio (C-E-G-C).
function playWinSound() {
    playTones([
        { freq: 523.25, start: 0.00, dur: 0.16 },
        { freq: 659.25, start: 0.12, dur: 0.16 },
        { freq: 783.99, start: 0.24, dur: 0.16 },
        { freq: 1046.50, start: 0.36, dur: 0.40, gain: 0.22 }
    ]);
}

// Sad falling "wah-wah" (G-E-C on a softer sawtooth).
function playLoseSound() {
    playTones([
        { freq: 392.00, start: 0.00, dur: 0.24, type: "sawtooth", gain: 0.13 },
        { freq: 329.63, start: 0.20, dur: 0.24, type: "sawtooth", gain: 0.13 },
        { freq: 261.63, start: 0.40, dur: 0.55, type: "sawtooth", gain: 0.13 }
    ]);
}

function playOutcomeSound(outcomeText) {
    if (isSpectator) return;                    // spectators just watch
    if (outcomeText === "Draw") return;         // nobody won
    if (outcomeText === "You Lost") playLoseSound();
    else playWinSound();                        // "You Won", or a solo game ending
}

// =========================
// Game Over UI
// =========================

// outcomeText is set in online matches so each player reads the result from
// their own seat ("You Won" / "You Lost") instead of a player name.
function showGameOverPopup(winnerPlayer, reasonTitle = "Victory", reasonText = "", outcomeText = "") {
    removeGameOverPopup();

    // Little celebratory / consolation jingle to match the result.
    playOutcomeSound(outcomeText);

    const overlay = document.createElement("div");
    overlay.className = "game-over-overlay";
    overlay.id = "gameOverOverlay";

    const popup = document.createElement("div");
    popup.className = "game-over-popup";
    if (outcomeText) {
        popup.classList.add(outcomeText === "You Won" ? "outcome-won" : outcomeText === "Draw" ? "outcome-draw" : "outcome-lost");
    }

    const title = document.createElement("h2");
    title.textContent = outcomeText || "Game Over";

    // The reason heading/text below already explain why, so in online matches the
    // outcome heading replaces the "<name> wins!" line rather than repeating it.
    const message = document.createElement("p");
    message.textContent = outcomeText ? "" : `${winnerPlayer.name} wins!`;
    if (outcomeText) message.hidden = true;

    const reasonHeading = document.createElement("h3");
    reasonHeading.className = "game-over-reason-title";
    reasonHeading.textContent = reasonTitle;

    const reasonMessage = document.createElement("p");
    reasonMessage.className = "game-over-reason-text";
    reasonMessage.textContent = reasonText;

    const buttons = document.createElement("div");
    buttons.className = "game-over-buttons";

    const mainMenuButton = document.createElement("a");
    mainMenuButton.className = "game-over-button main-menu";
    mainMenuButton.href = isOnlineMatch ? "../index.html?view=multiplayer" : "../index.html";
    mainMenuButton.textContent = isOnlineMatch ? "Go to Lobby" : "Main Menu";

    popup.appendChild(title);
    popup.appendChild(message);
    popup.appendChild(reasonHeading);
    popup.appendChild(reasonMessage);

    if (isSpectator) {
        // Spectators can't rematch - just send them back to the multiplayer lobby
        // (which lists live games). Navigate explicitly on click so nothing on the
        // game-over overlay can swallow the anchor's default (it was doing nothing).
        mainMenuButton.textContent = "Back to Lobby";
        mainMenuButton.href = "../index.html?view=multiplayer";
        mainMenuButton.addEventListener("click", (event) => {
            event.preventDefault();
            event.stopPropagation();
            window.location.href = "../index.html?view=multiplayer";
        });
        buttons.appendChild(mainMenuButton);
    } else if (isOnlineMatch && tournamentContext) {
        // Tournament match: no rematch, just back to the tournament.
        popup.appendChild(buildTournamentGameOverPanel());
        popup.appendChild(buildGameOverChat());
        // Tournaments is a tab in the main app; open it on this tournament.
        const tid = tournamentContext.meta && tournamentContext.meta.id;
        mainMenuButton.href = `../index.html?view=tournaments${tid ? `&t=${encodeURIComponent(tid)}` : ""}`;
        mainMenuButton.textContent = "Back to Tournament";
        buttons.appendChild(mainMenuButton);
    } else if (isOnlineMatch) {
        // Online: ready up (optionally with a different deck) and rematch in
        // place once BOTH players are ready. Handled by the rematch panel.
        popup.appendChild(buildRematchPanel());
        popup.appendChild(buildGameOverChat());
        buttons.appendChild(mainMenuButton);
    } else {
        const playAgainButton = document.createElement("button");
        playAgainButton.className = "game-over-button play-again";
        playAgainButton.textContent = "Play Again";
        playAgainButton.addEventListener("click", () => window.location.reload());

        buttons.appendChild(mainMenuButton);
        buttons.appendChild(playAgainButton);
    }

    popup.appendChild(buttons);
    overlay.appendChild(popup);
    document.body.appendChild(overlay);

    if (isOnlineMatch && !isSpectator && !tournamentContext) startRematchWatch();
}

// ── Rematch panel (online game-over screen) ──────────────
// Both players ready up here rather than trekking back to the lobby. Readiness
// lives in the match document so each side sees the same indicators live, and
// the re-deal fires automatically the moment both are ready.
let rematchUnsubscribe = null;
let rematchState = {};
let ownRematchDeckId = null;
const SAME_REMATCH_DECK = "__same__";
let rematchRestartAttempted = false;

// A small chat on the game-over / rematch screen (the full-screen popup hides
// the in-game chat), so players can talk while deciding on a rematch. Reuses the
// same match chat channel.
function buildGameOverChat() {
    const wrap = document.createElement("div");
    wrap.className = "gameover-chat";
    wrap.innerHTML = `
        <div class="gameover-chat-title">Chat</div>
        <div class="gameover-chat-messages" id="gameOverChatMessages"></div>
        <form class="gameover-chat-form" id="gameOverChatForm">
            <input id="gameOverChatInput" type="text" maxlength="300" placeholder="Say something…" autocomplete="off">
            <button type="submit" class="game-over-button">Send</button>
        </form>
    `;

    const messagesEl = wrap.querySelector("#gameOverChatMessages");
    const form = wrap.querySelector("#gameOverChatForm");
    const input = wrap.querySelector("#gameOverChatInput");
    const seen = new Set();

    const renderMessage = (message) => {
        if (seen.has(message.id)) return;
        seen.add(message.id);
        const isOwn = message.sender === getOwnChatName();
        const entry = document.createElement("div");
        entry.className = `gameover-chat-entry${isOwn ? " own" : ""}`;
        const who = document.createElement("strong");
        who.textContent = `${message.sender}: `;
        entry.appendChild(who);
        entry.appendChild(document.createTextNode(message.text));
        messagesEl.appendChild(entry);
        messagesEl.scrollTop = messagesEl.scrollHeight;
    };

    form.addEventListener("submit", async (event) => {
        event.preventDefault();
        const text = input.value.trim();
        if (!text || !onlineMultiplayerService) return;
        input.value = "";
        try {
            await onlineMultiplayerService.sendChatMessage(
                roomCode, getOwnChatName(), text, isSpectator ? "spectator" : playerSlot
            );
        } catch (error) {
            console.warn("Game-over chat send failed:", error);
        }
    });

    if (onlineMultiplayerService?.subscribeToChat) {
        // Own subscription so it renders into this box (the main one renders into
        // the hidden game log). Cleaned up when the popup is torn down / on reload.
        const unsub = onlineMultiplayerService.subscribeToChat(roomCode, (messages) => {
            messages.forEach(renderMessage);
        });
        wrap._chatUnsub = unsub;
    }

    return wrap;
}

function buildRematchPanel() {
    const panel = document.createElement("div");
    panel.className = "rematch-panel";
    panel.id = "rematchPanel";

    const heading = document.createElement("div");
    heading.className = "rematch-heading";
    heading.textContent = "Rematch";
    panel.appendChild(heading);

    // Deck swap - defaults to whatever this player used last game.
    const decks = window.getAvailableDecks?.() || [];
    if (decks.length) {
        const deckRow = document.createElement("label");
        deckRow.className = "rematch-deck-row";
        deckRow.textContent = "Deck";

        const select = document.createElement("select");
        select.id = "rematchDeckSelect";

        // The deck you just played isn't always a saved deck (a Draft Battle deck,
        // a tournament list). It used to fall back to your FIRST saved deck, so the
        // rematch silently switched decks. "Same deck" keeps the one from last game.
        const currentName = onlinePrivateState?.selectedDeck?.name;
        const same = document.createElement("option");
        same.value = SAME_REMATCH_DECK;
        same.textContent = currentName ? `Same deck (${currentName})` : "Same deck as last game";
        select.appendChild(same);

        decks.forEach(deck => {
            const option = document.createElement("option");
            option.value = deck.id;
            option.textContent = deck.name;
            select.appendChild(option);
        });

        // Prefer the saved deck of the same name, so edits made since show up.
        const match = decks.find(deck => deck.name === currentName);
        select.value = match ? match.id : SAME_REMATCH_DECK;
        ownRematchDeckId = select.value;

        // Changing decks clears your ready flag so the other player can see it.
        select.addEventListener("change", () => {
            ownRematchDeckId = select.value;
            setOwnRematchReady(false);
        });

        deckRow.appendChild(select);
        panel.appendChild(deckRow);
    }

    const status = document.createElement("div");
    status.className = "rematch-status";
    status.id = "rematchStatus";
    panel.appendChild(status);

    const readyButton = document.createElement("button");
    readyButton.className = "game-over-button play-again";
    readyButton.id = "rematchReadyBtn";
    readyButton.textContent = "Ready";
    readyButton.addEventListener("click", () => {
        setOwnRematchReady(!rematchState?.[playerSlot]?.ready);
    });
    panel.appendChild(readyButton);

    renderRematchStatusInto(panel);
    return panel;
}

async function setOwnRematchReady(ready) {
    if (!onlineMultiplayerService || !roomCode || !playerSlot) return;

    // null = keep the deck from last game (players/<slot>/deck).
    const deck = ready && ownRematchDeckId && ownRematchDeckId !== SAME_REMATCH_DECK
        ? (window.getDeckById?.(ownRematchDeckId) || null)
        : null;

    try {
        await onlineMultiplayerService.setRematchReady(roomCode, playerSlot, ready, deck);
    } catch (error) {
        console.error(error);
        addGameLog(`Failed to update rematch: ${error.message}`);
    }
}

function startRematchWatch() {
    if (!onlineMultiplayerService || !roomCode) return;

    rematchRestartAttempted = false;
    rematchUnsubscribe?.();
    rematchUnsubscribe = onlineMultiplayerService.subscribeToRematch(roomCode, (state) => {
        rematchState = state || {};
        renderRematchStatusInto(document.getElementById("rematchPanel"));
        maybeTriggerRematch();
    });
}

function stopRematchWatch() {
    rematchUnsubscribe?.();
    rematchUnsubscribe = null;
}

function renderRematchStatusInto(panel) {
    if (!panel) return;

    const status = panel.querySelector("#rematchStatus");
    const button = panel.querySelector("#rematchReadyBtn");
    const ownReady = Boolean(rematchState?.[playerSlot]?.ready);
    const foeSlot = playerSlot === "p1" ? "p2" : "p1";
    const foeReady = Boolean(rematchState?.[foeSlot]?.ready);

    if (status) {
        status.innerHTML = "";
        [
            { label: "You", ready: ownReady },
            { label: "Opponent", ready: foeReady }
        ].forEach(entry => {
            const chip = document.createElement("span");
            chip.className = `rematch-chip ${entry.ready ? "is-ready" : "is-waiting"}`;
            chip.textContent = `${entry.label}: ${entry.ready ? "Ready" : "Not ready"}`;
            status.appendChild(chip);
        });
    }

    if (button) {
        button.textContent = ownReady ? "Cancel Ready" : "Ready";
        button.classList.toggle("is-ready", ownReady);
    }
}

function maybeTriggerRematch() {
    const bothReady = Boolean(rematchState?.p1?.ready && rematchState?.p2?.ready);
    if (!bothReady || rematchRestartAttempted) return;

    rematchRestartAttempted = true;
    addGameLog("Both players are ready - starting a new game…");

    // Both clients call this; the transaction inside guarantees only one deals.
    onlineMultiplayerService.restartMatch(roomCode)
        .then(result => {
            if (result?.committed) return;
            // The other browser is dealing (the new game reloads this page). If it
            // never arrives - their browser closed mid-deal - try again once their
            // claim has gone stale, instead of sitting on "starting…" forever.
            clearTimeout(rematchRetryTimer);
            rematchRetryTimer = setTimeout(() => {
                rematchRestartAttempted = false;
                maybeTriggerRematch();
            }, 50000);
        })
        .catch(error => {
            console.error(error);
            addGameLog(`Failed to start rematch: ${error.message}`);
            rematchRestartAttempted = false;
        });
}
let rematchRetryTimer = null;

function removeGameOverPopup() {
    const oldPopup = document.getElementById("gameOverOverlay");

    if (oldPopup) {
        oldPopup.remove();
    }
}

function endGame(winnerPlayer, reasonTitle = "Victory", reasonText = "") {
    gameState.currentPhase = "gameOver";

    pendingAttack = null;
    currentAttack = null;
    pendingBlock = null;
    pendingTrashChoice = null;
    pendingReplacePlay = null;

    clearAttackTargets();
    clearBlockerTargets();
    clearBattleControls();
    clearHandSelection();
    clearBoardSelection();
    clearReplaceTargets();
    clearTrashChoiceTargets();
    clearCancelAttackButton();
    clearAttackArrow();

    addGameLog(`${winnerPlayer.name} wins the game! ${reasonTitle}: ${reasonText}`);

    showGameOverPopup(winnerPlayer, reasonTitle, reasonText);

    if (isOnlineMatch && onlineMultiplayerService) {
        const winnerSlot = getOnlineSlotFromPlayerKey(getPlayerKey(winnerPlayer));

        onlinePendingWinnerSlot = winnerSlot;

        syncOnlineStateFromLocal().catch(error => {
            console.error("Failed to sync final online state:", error);
        });

        if (winnerSlot) {
            syncOnlineAllPublicBoardsFromLocal({
                phase: "gameOver",
                currentAttack: null,
                winner: winnerSlot,
                gameOverReasonTitle: reasonTitle,
                gameOverReasonText: reasonText
            }).catch(error => {
                console.error("Failed to sync online game over:", error);
            });
        }
    }
}

// =========================
// Attack Arrow UI
// =========================

function getBoardElementFromData(boardCardData) {
    if (!boardCardData) return null;

    if (boardCardData.cardType === "leader") {
        return document.querySelector(
            `.board-leader-card[data-player="${boardCardData.playerKey}"]`
        );
    }

    if (boardCardData.cardType === "character") {
        return document.querySelector(
            `.board-character-card[data-player="${boardCardData.playerKey}"][data-character-slot="${boardCardData.slotIndex}"]`
        );
    }

    return null;
}

// =========================
// Life Area Setup
// =========================

function setupLifeArea(areaId, textId) {
    const lifeArea = document.getElementById(areaId);
    const lifeToggleText = document.getElementById(textId);

    if (!lifeArea || !lifeToggleText) return;

    // Touch has no hover, so the life fan (which only opened on mouseenter) read
    // as "no life cards" on a phone. Default it OPEN there so life is always
    // visible; the tap toggle below still lets you collapse it.
    const isTouch = document.documentElement.classList.contains("touch-device");
    if (isTouch) {
        lifeArea.classList.add("open");
        lifeToggleText.textContent = "Life Cards";
    } else {
        lifeToggleText.textContent = "View Life Cards";
    }

    lifeArea.addEventListener("mouseenter", () => {
        if (!lifeArea.classList.contains("open")) {
            lifeToggleText.textContent = "Life Cards";
        }
    });

    lifeArea.addEventListener("mouseleave", () => {
        if (!lifeArea.classList.contains("open")) {
            lifeToggleText.textContent = "View Life Cards";
        }
    });

    lifeArea.addEventListener("click", () => {
        lifeArea.classList.toggle("open");

        if (lifeArea.classList.contains("open")) {
            lifeToggleText.textContent = "Life Cards View Locked";
        } else {
            lifeToggleText.textContent = "View Life Cards";
        }
    });
}

// =========================
// Phase Controls UI
// =========================

function canPassTurnNow() {
    if (!gameState) {
        return {
            canPass: false,
            reason: "Game is not ready yet."
        };
    }

    if (gameState.currentPhase !== "main") {
        return {
            canPass: false,
            reason: "Finish the current phase before passing turn."
        };
    }

    if (pendingAttack || currentAttack || pendingBlock || combatNextPhaseAction) {
        return {
            canPass: false,
            reason: "Resolve the current attack before passing turn."
        };
    }

    if (pendingReplacePlay) {
        return {
            canPass: false,
            reason: "Choose whether to replace the character slot first."
        };
    }

    if (pendingTrashChoice) {
        return {
            canPass: false,
            reason: "Finish trashing the required card first."
        };
    }

    if (selectedDonAttachment) {
        return {
            canPass: false,
            reason: "Attach or clear the selected DON!! before passing turn."
        };
    }

    const activeOverlay = document.querySelector(
        "#lookTopOverlay, #boardChoiceOverlay, #effectChoiceOverlay, #donAttachmentConfirm, #trashViewerOverlay, #searchCardImageOverlay, #powerBreakdownOverlay"
    );

    if (activeOverlay) {
        return {
            canPass: false,
            reason: "Finish the open effect window before passing turn."
        };
    }

    return {
        canPass: true,
        reason: ""
    };
}

function autoStartSelfMatch() {
    if (isOnlineMatch || !gameState || gameState.currentPhase !== "diceRoll") {
        return;
    }

    // Auto-start: Player 1 goes first
    gameState.diceWinner = gameState.player1;
    gameState.firstPlayer = gameState.player1;
    gameState.secondPlayer = gameState.player2;
    gameState.turnNumber = 1;

    // Draw initial 5 cards for each player
    for (let i = 0; i < 5; i++) {
        if (gameState.player1.deck.length > 0) {
            gameState.player1.hand.push(gameState.player1.deck.pop());
        }
        if (gameState.player2.deck.length > 0) {
            gameState.player2.hand.push(gameState.player2.deck.pop());
        }
    }

    // Mark players as not having mulliganed yet
    gameState.player1.hasMulliganed = false;
    gameState.player2.hasMulliganed = false;
    gameState.player1.turnCount = 0;
    gameState.player2.turnCount = 0;

    // Display hands and decks first
    renderDecks();
    renderHands();
    renderCharacters();
    updateDonDisplay();
    
    addGameLog("Both players drew 5 cards. Checking for mulligans...");
    
    // Ask Player 1 to mulligan
    showMulliganChoice(gameState.player1, "Player 1", () => {
        // After Player 1 decides, ask Player 2
        showMulliganChoice(gameState.player2, "Player 2", () => {
            // After both mulligan decisions, set up Player 1's turn
            startPlayerTurn(gameState.player1);
        });
    });
}

function showMulliganChoice(player, playerName, callback) {
    if (player.hasMulliganed) {
        callback();
        return;
    }

    // Create a modal dialog instead of confirm so hand is visible
    const modal = document.createElement("div");
    modal.style.cssText = `
        position: fixed;
        top: 0;
        left: 0;
        width: 100%;
        height: 100%;
        background: rgba(0, 0, 0, 0.7);
        display: flex;
        align-items: center;
        justify-content: center;
        z-index: 1000;
    `;
    
    const dialog = document.createElement("div");
    dialog.style.cssText = `
        background: #1a1a2e;
        border: 2px solid #4a90e2;
        border-radius: 8px;
        padding: 24px;
        text-align: center;
        color: #fff;
        font-size: 16px;
        max-width: min(720px, 94vw);
        max-height: 92vh;
        overflow: auto;
    `;

    // Show the opening hand right in the dialog so it's readable on a phone (you
    // can't hover to preview). Each card is tappable to zoom full-screen.
    const handHtml = (player.hand || []).map((card, i) =>
        `<img class="mull-card" data-mi="${i}" src="${cardArtSrc(card)}" ` +
        `alt="${String(card && card.name || "").replace(/"/g, "&quot;")}" ` +
        `style="height:132px;width:auto;border-radius:7px;cursor:pointer;` +
        `box-shadow:0 3px 10px rgba(0,0,0,.55);">`
    ).join("");

    dialog.innerHTML = `
        <h2 style="color: #4a90e2; margin-bottom: 10px;">${playerName}</h2>
        <p style="margin: 0 0 14px; font-size: 14px; opacity: .85;">Tap a card to zoom. Keep this hand, or shuffle it back and draw 5 new cards.</p>
        <div class="mull-hand" style="display:flex;flex-wrap:wrap;gap:6px;justify-content:center;margin-bottom:20px;">${handHtml}</div>
        <div style="display: flex; gap: 10px; justify-content: center;">
            <button id="mulliganYes" style="padding: 12px 22px; background: #4a90e2; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 15px; font-weight: bold;">Yes, Mulligan</button>
            <button id="mulliganNo" style="padding: 12px 22px; background: #666; color: white; border: none; border-radius: 6px; cursor: pointer; font-size: 15px; font-weight: bold;">No, Keep Hand</button>
        </div>
    `;

    modal.appendChild(dialog);
    document.body.appendChild(modal);

    // Hover a card to show it big on the right (past the box); tap to zoom
    // full-screen (for touch, which can't hover).
    dialog.querySelectorAll(".mull-card").forEach((imgEl) => {
        attachMulliganCardPreview(imgEl);
    });
    
    document.getElementById("mulliganYes").addEventListener("click", () => {
        // Shuffle hand back into deck
        player.deck.push(...player.hand);
        player.hand = [];
        
        // Shuffle the deck
        player.deck = shuffleDeck(player.deck);
        
        // Draw 5 new cards
        for (let i = 0; i < 5; i++) {
            if (player.deck.length > 0) {
                player.hand.push(player.deck.pop());
            }
        }
        
        player.hasMulliganed = true;
        addGameLog(`${playerName} took a mulligan.`);
        renderHands();
        renderDecks();

        hideMulliganSidePreview();
        modal.remove();
        callback();
    });

    document.getElementById("mulliganNo").addEventListener("click", () => {
        player.hasMulliganed = true;
        addGameLog(`${playerName} kept their hand.`);

        hideMulliganSidePreview();
        modal.remove();
        callback();
    });
}

// Start-of-turn automation toggles, shared with the Settings panel on the home
// page via localStorage. All default ON so behavior matches the old hardcoded
// sequence unless the player opts out.
const TURN_AUTOMATION_KEY = "optcgTurnAutomation";
function getTurnAutomationSettings() {
    const defaults = { autoDraw: true, autoAddDon: true, autoRestand: true, autoDetach: true };
    try {
        return { ...defaults, ...JSON.parse(localStorage.getItem(TURN_AUTOMATION_KEY) || "{}") };
    } catch {
        return defaults;
    }
}

// In-match sidebar toggles for the two most-flipped automations (draw / DON!! at
// turn start). They read + write the SAME localStorage key as the Settings page,
// so a change here sticks and takes effect from the next turn start.
function setupSidebarTurnToggles() {
    const map = { autoDraw: "sidebarAutoDraw", autoAddDon: "sidebarAutoAddDon" };
    const current = getTurnAutomationSettings();
    Object.entries(map).forEach(([key, id]) => {
        const el = document.getElementById(id);
        if (!el) return;
        el.checked = current[key] !== false;
        el.addEventListener("change", () => {
            const settings = getTurnAutomationSettings();
            settings[key] = el.checked;
            try { localStorage.setItem(TURN_AUTOMATION_KEY, JSON.stringify(settings)); } catch (e) {}
            window.ccSyncPush?.(TURN_AUTOMATION_KEY);
            addGameLog(`${el.checked ? "Enabled" : "Disabled"} ${key === "autoDraw" ? "auto draw" : "auto DON!!"} at turn start.`);
        });
    });

    // "Play Card: rest DON!! only" — when on, the hand's Play Card just rests DON!!
    // for the cost and reveals, without putting the card onto the field.
    const restOnlyEl = document.getElementById("sidebarPlayRestOnly");
    const noCostEl = document.getElementById("sidebarPlayNoCost");
    if (restOnlyEl) {
        restOnlyEl.checked = playCardRestOnly();
        restOnlyEl.addEventListener("change", () => {
            try { localStorage.setItem(PLAY_CARD_REST_ONLY_KEY, restOnlyEl.checked ? "1" : "0"); } catch (e) {}
            // The two Play Card modes are opposites - turning one on clears the other.
            if (restOnlyEl.checked && noCostEl) {
                noCostEl.checked = false;
                try { localStorage.setItem(PLAY_CARD_NO_COST_KEY, "0"); } catch (e) {}
            }
            window.ccSyncPush?.(PLAY_CARD_REST_ONLY_KEY);
            window.ccSyncPush?.(PLAY_CARD_NO_COST_KEY);
            addGameLog(`Play Card now ${restOnlyEl.checked ? "only rests DON!!" : "plays the card out"}.`);
        });
    }
    if (noCostEl) {
        noCostEl.checked = playCardNoCost();
        noCostEl.addEventListener("change", () => {
            try { localStorage.setItem(PLAY_CARD_NO_COST_KEY, noCostEl.checked ? "1" : "0"); } catch (e) {}
            if (noCostEl.checked && restOnlyEl) {
                restOnlyEl.checked = false;
                try { localStorage.setItem(PLAY_CARD_REST_ONLY_KEY, "0"); } catch (e) {}
            }
            window.ccSyncPush?.(PLAY_CARD_NO_COST_KEY);
            window.ccSyncPush?.(PLAY_CARD_REST_ONLY_KEY);
            addGameLog(`Play Card now ${noCostEl.checked ? "plays the card out without resting DON!!" : "rests DON!! for the cost"}.`);
        });
    }

    document.getElementById("clearHighlightsTool")?.addEventListener("click", clearCardHighlights);
}

// Set every one of a player's board cards (leader, characters, stage) to active,
// and return all of their rested DON!! to the active pool.
function restandPlayerCards(player) {
    [player.leader, player.stage, ...(player.characters || [])]
        .filter(Boolean)
        .forEach(card => { card.state = "active"; });

    if (player.restedDon > 0) {
        player.don = (player.don || 0) + player.restedDon;
        player.restedDon = 0;
    }
}

// Return all DON attached to a player's board cards to their active DON count.
function detachPlayerDon(player) {
    let returned = 0;
    [player.leader, player.stage, ...(player.characters || [])]
        .filter(Boolean)
        .forEach(card => {
            if (card.attachedDon) {
                returned += card.attachedDon;
                card.attachedDon = 0;
            }
        });
    if (returned > 0) player.don = Math.min((player.don || 0) + returned, 10);
    return returned;
}

function startPlayerTurn(player) {
    // A new turn: last turn's highlights go (v301).
    clearHighlightsAtTurnEnd();
    const playerKey = player === gameState.player1 ? "player1" : "player2";
    const playerNum = playerKey === "player1" ? "1" : "2";
    gameState.currentPlayer = player;

    // Increment turn count for this player
    player.turnCount = (player.turnCount || 0) + 1;

    const isFirstTurn = player.turnCount === 1;
    const settings = getTurnAutomationSettings();

    // Refresh phase (untap + return attached DON) - only after the first turn,
    // when there's actually something on the board to refresh.
    if (!isFirstTurn) {
        if (settings.autoRestand) {
            restandPlayerCards(player);
            addGameLog(`Player ${playerNum} restands all cards and DON!!.`);
        }
        if (settings.autoDetach) {
            const returned = detachPlayerDon(player);
            if (returned > 0) addGameLog(`Player ${playerNum} returns ${returned} attached DON!!.`);
        }
        renderLeaders();
        renderCharacters();
        renderStages();
        updateDonDisplay();
    }

    // DON phase
    if (isFirstTurn) {
        // First turn is fixed: 1 DON for the first player, 2 for the second.
        if (player === gameState.firstPlayer) {
            player.don = 1;
            addGameLog("Player 1's turn starts with 1 DON");
        } else {
            player.don = 2;
            addGameLog("Player 2's turn starts with 2 DON");
        }
    } else if (settings.autoAddDon) {
        const gained = gainDonFromDeck(player, 2);
        addGameLog(`Player ${playerNum}'s turn starts: +${gained} DON${gained < 2 ? " (DON!! deck is empty)" : ""}`);
    }

    // Draw phase - skipped on the first player's first turn per the rules.
    const canDraw = !(player === gameState.firstPlayer && isFirstTurn);
    if (canDraw && settings.autoDraw && player.deck.length > 0) {
        player.hand.push(player.deck.pop());
        addGameLog(`Player ${playerNum} drew 1 card.`);
        renderHands();
        renderDecks();
    }

    gameState.currentPhase = "main";
    updateDonDisplay();

    // Update phase display
    const phaseDisplay = document.getElementById("phaseDisplay");
    if (phaseDisplay) {
        phaseDisplay.textContent = playerKey === "player1" ? "Your Turn" : "Opponent's Turn";
    }
}

function showDiceRollAnimation(player1Roll, player2Roll, winner) {
    const phaseControls = document.querySelector(".phase-controls");

    if (!phaseControls) return;

    removeDiceRollDisplay();

    const display = document.createElement("div");
    display.className = "dice-roll-display";
    display.id = "diceRollDisplay";

    const player1Die = createD20Die({
        playerLabel: "Player 1",
        colorClass: "blue-d20",
        finalValue: player1Roll
    });

    const player2Die = createD20Die({
        playerLabel: "Player 2",
        colorClass: "red-d20",
        finalValue: player2Roll
    });

    const center = document.createElement("div");
    center.className = "dice-roll-center";
    center.textContent = "D20";

    const result = document.createElement("div");
    result.className = "dice-roll-result";
    result.textContent = `${winner.name} wins`;

    display.appendChild(player1Die.root);
    display.appendChild(center);
    display.appendChild(player2Die.root);
    display.appendChild(result);

    phaseControls.insertBefore(display, phaseControls.querySelector(".choice-buttons"));

    animateD20(player1Die.valueElement, player1Roll);
    animateD20(player2Die.valueElement, player2Roll);
}

function createD20Die({ playerLabel, colorClass, finalValue }) {
    const root = document.createElement("div");
    root.className = `d20-roll ${colorClass}`;

    const die = document.createElement("div");
    die.className = "d20-die rolling";

    const value = document.createElement("span");
    value.className = "d20-value";
    value.textContent = finalValue;

    const label = document.createElement("span");
    label.className = "d20-label";
    label.textContent = playerLabel;

    die.appendChild(value);
    root.appendChild(die);
    root.appendChild(label);

    return {
        root,
        valueElement: value
    };
}

function animateD20(valueElement, finalValue) {
    let ticks = 0;
    const die = valueElement.closest(".d20-die");

    const intervalId = window.setInterval(() => {
        ticks++;
        valueElement.textContent = Math.floor(Math.random() * 20) + 1;

        if (ticks >= 12) {
            window.clearInterval(intervalId);
            valueElement.textContent = finalValue;
            die?.classList.remove("rolling");
            die?.classList.add("rolled");
        }
    }, 55);
}

function removeDiceRollDisplay() {
    const oldDisplay = document.getElementById("diceRollDisplay");

    if (oldDisplay) {
        oldDisplay.remove();
    }
}

window.showDiceRollAnimation = showDiceRollAnimation;
window.removeDiceRollDisplay = removeDiceRollDisplay;

function showTurnBanner(title, subtitle = "", tone = "turn") {
    const oldBanner = document.getElementById("turnBanner");

    if (oldBanner) {
        oldBanner.remove();
    }

    const banner = document.createElement("div");
    banner.id = "turnBanner";
    banner.className = `turn-banner ${tone}`;

    const titleElement = document.createElement("div");
    titleElement.className = "turn-banner-title";
    titleElement.textContent = title;

    banner.appendChild(titleElement);

    if (subtitle) {
        const subtitleElement = document.createElement("div");
        subtitleElement.className = "turn-banner-subtitle";
        subtitleElement.textContent = subtitle;
        banner.appendChild(subtitleElement);
    }

    document.body.appendChild(banner);

    window.setTimeout(() => {
        banner.classList.add("turn-banner-exit");
    }, 1500);

    window.setTimeout(() => {
        banner.remove();
    }, 2050);
}

window.showTurnBanner = showTurnBanner;

function removeChoiceButtons() {
    const oldButtons = document.querySelector(".choice-buttons");

    if (oldButtons) {
        oldButtons.remove();
    }
}

// =========================
// Game Log
// =========================

// `previewCards` (optional): [{ name, image }]. When given, each card's name is
// appended as a hoverable chip that shows a big preview (see setupDeckViewerInspect).
// Log lines are built from nicknames and card names that anyone can choose, so
// they must never be treated as HTML - a name like <img onerror=...> would run on
// the other player's screen. Escape everything, then put back only the plain
// formatting tags the log itself writes.
function sanitizeLogHtml(html) {
    return String(html)
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/&lt;(\/?)(br|strong|b|em|i)\s*\/?&gt;/gi, "<$1$2>");
}

function addGameLog(message, previewCards = null) {
    const gameLogMessages = document.getElementById("gameLogMessages");

    if (!gameLogMessages) return;

    const cleanMessage = message
        .replace(/^\s*(<br>\s*)+/gi, "")
        .replace(/(<br>\s*){3,}/gi, "<br><br>")
        .trim();

    if (!cleanMessage) return;

    const logMessage = document.createElement("div");

    logMessage.className = "log-message";
    logMessage.innerHTML = sanitizeLogHtml(cleanMessage);

    (previewCards || []).forEach(card => {
        if (!card?.name) return;
        const chip = document.createElement("span");
        chip.className = "log-card";
        chip.textContent = ` ${card.name}`;
        // The art the card is shown with (its picked alt), not always the main one.
        const art = cardArtSrc(card);
        if (art && art !== cardBackImage) chip.setAttribute("data-card-image", art);
        logMessage.appendChild(chip);
    });

    gameLogMessages.appendChild(logMessage);

    gameLogMessages.scrollTop = gameLogMessages.scrollHeight;
}

// =========================
// DON!! Rendering
// =========================

function updateDonDisplay() {
    renderDonArea(gameState.player1, "player1DonArea");
    renderDonArea(gameState.player2, "player2DonArea");
    renderDonDecks();
}

// DON!! is stored as two COUNTS (don / restedDon) rather than as card objects,
// so nothing distinguishes one DON from another. Rendering drew every active
// card then every rested card, which meant resting "a" DON just moved the
// boundary - the rightmost active card always appeared to flip, no matter which
// one you double-clicked.
//
// donOrder records the visible left-to-right state of each DON so a specific one
// can be toggled. The counts remain the source of truth for everything else
// (attaching, restand, DON deck maths, sync); the order is rebuilt from them
// whenever the two disagree, so any code that changes the counts directly still
// works and simply gets the default "active first, then rested" arrangement.
function getDonSlots(player) {
    const active = Math.max(0, Number(player.don) || 0);
    const rested = Math.max(0, Number(player.restedDon) || 0);
    const total = active + rested;
    const order = Array.isArray(player.donOrder) ? player.donOrder : null;

    if (order && order.length === total &&
        order.filter(slot => slot === "rested").length === rested) {
        return order.slice();
    }

    return [
        ...new Array(active).fill("active"),
        ...new Array(rested).fill("rested")
    ];
}

function setDonSlots(player, slots) {
    player.donOrder = slots.slice();
    player.don = slots.filter(slot => slot === "active").length;
    player.restedDon = slots.filter(slot => slot === "rested").length;
}

// Flip one specific DON between active and rested. Returns false if the index
// no longer exists (the board re-rendered under the click).
function toggleDonSlot(player, index) {
    const slots = getDonSlots(player);

    if (!Number.isInteger(index) || index < 0 || index >= slots.length) return false;

    slots[index] = slots[index] === "rested" ? "active" : "rested";
    setDonSlots(player, slots);
    return true;
}

// Remove one specific DON from the field (right-click), keeping the rest in place.
function removeDonSlot(player, index) {
    const slots = getDonSlots(player);

    if (!Number.isInteger(index) || index < 0 || index >= slots.length) return false;

    slots.splice(index, 1);
    setDonSlots(player, slots);
    return true;
}

// Rest several specific DON at once (set them to rested; already-rested ones are
// left alone). Used by "double-click a DON to rest all highlighted DON".
function restDonSlots(player, indices) {
    const slots = getDonSlots(player);
    let changed = 0;
    indices.forEach(i => {
        if (Number.isInteger(i) && i >= 0 && i < slots.length && slots[i] !== "rested") {
            slots[i] = "rested";
            changed++;
        }
    });
    if (changed) {
        setDonSlots(player, slots);
        updateDonDisplay();
        window.scheduleOnlineBoardSync?.();
        addGameLog(`${player.name} rested ${changed} DON!!.`);
    }
    return changed;
}

window.toggleDonSlot = toggleDonSlot;
window.removeDonSlot = removeDonSlot;
window.restDonSlots = restDonSlots;
// Exposed so manual-play's DON attach flow can pull specific DON slots (active
// OR rested) out of the pool while preserving the order of the rest.
window.getDonSlots = getDonSlots;
window.setDonSlots = setDonSlots;

// When a card with DON!! attached leaves the field, the DON returns to the
// player's cost area RESTED (it was already tapped to attach). Adds the freed
// DON as rested and clears the card's attachment. Returns how many were freed.
function detachDonToRested(player, card) {
    const amount = Number(card?.attachedDon || 0);
    if (!player || amount <= 0) return 0;

    card.attachedDon = 0;
    player.restedDon = (Number(player.restedDon) || 0) + amount;
    // Rebuild the visible order from the counts (see getDonSlots).
    player.donOrder = null;

    // Reflect the freed DON immediately, and sync it in online play.
    updateDonDisplay();
    window.scheduleOnlineBoardSync?.();

    addGameLog(`${player.name} returned ${amount} DON!! (rested) as ${card.name || "a card"} left the field.`);
    return amount;
}

window.detachDonToRested = detachDonToRested;

function renderDonArea(player, areaId) {
    const donArea = document.getElementById(areaId);

    if (!donArea) return;

    donArea.innerHTML = "";
    const playerKey = getPlayerKey(player);
    const slots = getDonSlots(player);

    // Online opponent: don't lay out their DON!! cards on the board. Show a
    // compact active / rested tally (pushed to the far left), and use the rest of
    // the freed DON band to show their HAND as a row of card backs + a count —
    // their real hand strip at the very top is cut off by the phone's browser bar,
    // so this is the only place you can actually see how many cards they hold.
    // Your own DON!! still render as cards you can pick up and attach.
    if (isOnlineOpponent(player) && document.documentElement.classList.contains("touch-device")) {
        const activeCount = slots.filter(slot => slot !== "rested").length;
        const restedCount = slots.filter(slot => slot === "rested").length;

        const row = document.createElement("div");
        row.className = "don-opp-row";

        const indicator = document.createElement("div");
        indicator.className = "don-opp-indicator";
        indicator.title = `Opponent DON!!  ·  ${activeCount} active, ${restedCount} rested`;
        indicator.innerHTML =
            `<span class="doi-chip doi-active"><span class="doi-num">${activeCount}</span><span class="doi-lbl">active</span></span>` +
            `<span class="doi-chip doi-rested"><span class="doi-num">${restedCount}</span><span class="doi-lbl">rested</span></span>`;
        row.appendChild(indicator);

        const handCount = Array.isArray(player.hand) ? player.hand.length : 0;
        const handWrap = document.createElement("div");
        handWrap.className = "opp-hand-inline";
        handWrap.title = `Opponent hand: ${handCount} card${handCount === 1 ? "" : "s"}`;
        for (let i = 0; i < handCount; i++) {
            const back = document.createElement("img");
            back.className = "opp-hand-back-card";
            back.src = cardBackImage;
            back.alt = "";
            back.style.setProperty("--ohb-index", String(i));
            handWrap.appendChild(back);
        }
        const badge = document.createElement("div");
        badge.className = "opp-hand-inline-count";
        badge.textContent = handCount;
        handWrap.appendChild(badge);
        row.appendChild(handWrap);

        donArea.appendChild(row);
        return;
    }

    slots.forEach((slot, index) => {
        const rested = slot === "rested";
        const img = document.createElement("img");

        const donArt = donArtForSlot(player, index);
        img.src = donArt;
        // .don-card-img has a CSS `content: url(default)` that replaces the src on
        // every DON!!. For a custom deck art we must undo that inline (inline style
        // beats the stylesheet) so the chosen art actually shows.
        if (donArt !== donImage) img.style.content = "normal";
        img.alt = rested ? "Rested DON!!" : "Active DON!!";
        // Rested DON stays selectable so it can still be picked up and attached.
        img.className = `don-card-img selectable-don${rested ? " rested-don" : ""}`;
        img.dataset.player = playerKey;
        img.dataset.donSlot = String(index);
        img.draggable = true;

        img.addEventListener("contextmenu", (event) => {
            event.preventDefault();
            event.stopPropagation();
            if (removeDonSlot(player, index)) {
                updateDonDisplay();
                renderDonDecks();
                addGameLog(`${player.name} returned 1 DON!! to their DON!! deck.`);
                window.scheduleOnlineBoardSync?.();
            }
        });

        donArea.appendChild(img);
    });

    // Live "active / rested" DON tally. On the small phone board the DON cards
    // are hard to count - especially the opponent's - so pin a compact badge on
    // each DON area. Both counts are synced (player.don / player.restedDon), so
    // this updates for the opponent the moment their board arrives.
    const activeCount = slots.filter(slot => slot !== "rested").length;
    const restedCount = slots.filter(slot => slot === "rested").length;
    const badge = document.createElement("div");
    badge.className = "don-count-badge";
    badge.title = `DON!!  ·  ${activeCount} active, ${restedCount} rested`;
    badge.innerHTML =
        `<span class="dc-active">${activeCount}</span><span class="dc-lbl">act</span>` +
        `<span class="dc-rested">${restedCount}</span><span class="dc-lbl">rest</span>`;
    donArea.appendChild(badge);

    // DON!! quick actions live on a 3-line (hamburger) button under the DON!!
    // deck circle now (see renderDonDeck), not here.
}

function renderFloatingDon() {
    if (!gameState) return;
    
    // Update existing floating DON elements instead of recreating
    document.querySelectorAll(".floating-don").forEach(el => {
        const playerKey = el.getAttribute("data-player");
        const donId = el.getAttribute("data-don-id");
        const player = gameState[playerKey];
        
        if (player && player.floatingDon) {
            const don = player.floatingDon.find(d => d.instanceId === donId);
            if (don) {
                el.style.left = don.x + "px";
                el.style.top = don.y + "px";
                
                // Ensure context menu handler is attached
                if (!el.dataset.hasContextMenu) {
                    el.oncontextmenu = (event) => {
                        event.preventDefault();
                        event.stopPropagation();
                        
                        const menu = document.createElement("div");
                        menu.className = "context-menu";
                        menu.style.position = "fixed";
                        menu.style.top = event.clientY + "px";
                        menu.style.left = event.clientX + "px";
                        menu.style.zIndex = "10001";
                        menu.style.backgroundColor = "rgba(30, 30, 30, 0.95)";
                        menu.style.border = "1px solid #888";
                        menu.style.borderRadius = "4px";
                        menu.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.5)";
                        
                        const btn = document.createElement("div");
                        btn.textContent = "Return to DON!! Deck";
                        btn.style.padding = "8px 16px";
                        btn.style.cursor = "pointer";
                        btn.style.color = "#fff";
                        btn.style.fontSize = "14px";
                        btn.onmouseenter = () => btn.style.backgroundColor = "rgba(100, 150, 255, 0.3)";
                        btn.onmouseleave = () => btn.style.backgroundColor = "transparent";
                        btn.onclick = () => {
                            const currentPlayer = gameState[playerKey];
                            currentPlayer.don++;
                            gameState[playerKey].floatingDon = gameState[playerKey].floatingDon.filter(d => d.instanceId !== don.instanceId);
                            window.updateDonDisplay?.();
                            el.remove();
                            window.addGameLog?.(`DON!! returned to deck`);
                            window.scheduleOnlineBoardSync?.();
                            document.body.removeChild(menu);
                        };
                        menu.appendChild(btn);
                        document.body.appendChild(menu);
                        
                        const closeMenu = () => {
                            if (menu.parentNode) document.body.removeChild(menu);
                            document.removeEventListener("click", closeMenu);
                        };
                        setTimeout(() => document.addEventListener("click", closeMenu), 0);
                    };
                    el.dataset.hasContextMenu = "true";
                }
            } else {
                el.remove();
            }
        } else {
            el.remove();
        }
    });
    
    // Create new floating DON elements if they don't exist
    if (gameState.player1.floatingDon && gameState.player1.floatingDon.length > 0) {
        gameState.player1.floatingDon.forEach(don => {
            if (!document.querySelector(`[data-player="player1"][data-don-id="${don.instanceId}"]`)) {
                const div = document.createElement("div");
                div.className = "floating-don";
                div.style.position = "absolute";
                div.style.left = don.x + "px";
                div.style.top = don.y + "px";
                div.style.width = "80px";
                div.style.height = "110px";
                div.style.cursor = "grab";
                div.style.zIndex = "50";
                div.style.userSelect = "none";
                div.style.pointerEvents = "auto";
                div.setAttribute("data-player", "player1");
                div.setAttribute("data-don-id", don.instanceId);
                
                const img = document.createElement("img");
                img.src = don.image;
                img.alt = "DON!!";
                img.className = "don-card-img";
                img.style.width = "100%";
                img.style.height = "100%";
                img.style.pointerEvents = "none";
                img.style.borderRadius = "8px";
                img.draggable = false;
                
                // Right-click to show context menu
                div.oncontextmenu = (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    
                    const menu = document.createElement("div");
                    menu.className = "context-menu";
                    menu.style.position = "fixed";
                    menu.style.top = event.clientY + "px";
                    menu.style.left = event.clientX + "px";
                    menu.style.zIndex = "10001";
                    menu.style.backgroundColor = "rgba(30, 30, 30, 0.95)";
                    menu.style.border = "1px solid #888";
                    menu.style.borderRadius = "4px";
                    menu.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.5)";
                    
                    const btn = document.createElement("div");
                    btn.textContent = "Return to DON!! Deck";
                    btn.style.padding = "8px 16px";
                    btn.style.cursor = "pointer";
                    btn.style.color = "#fff";
                    btn.style.fontSize = "14px";
                    btn.onmouseenter = () => btn.style.backgroundColor = "rgba(100, 150, 255, 0.3)";
                    btn.onmouseleave = () => btn.style.backgroundColor = "transparent";
                    btn.onclick = () => {
                        const player = gameState.player1;
                        player.don++;
                        gameState.player1.floatingDon = gameState.player1.floatingDon.filter(d => d.instanceId !== don.instanceId);
                        window.updateDonDisplay?.();
                        div.remove();
                        window.addGameLog?.(`DON!! returned to deck`);
                        window.scheduleOnlineBoardSync?.();
                        document.body.removeChild(menu);
                    };
                    menu.appendChild(btn);
                    document.body.appendChild(menu);
                    
                    const closeMenu = () => {
                        if (menu.parentNode) document.body.removeChild(menu);
                        document.removeEventListener("click", closeMenu);
                    };
                    setTimeout(() => document.addEventListener("click", closeMenu), 0);
                };
                
                div.appendChild(img);
                document.querySelector(".game-board").appendChild(div);
            }
        });
    }
    
    // Create new floating DON elements if they don't exist
    if (gameState.player2.floatingDon && gameState.player2.floatingDon.length > 0) {
        gameState.player2.floatingDon.forEach(don => {
            if (!document.querySelector(`[data-player="player2"][data-don-id="${don.instanceId}"]`)) {
                const div = document.createElement("div");
                div.className = "floating-don";
                div.style.position = "absolute";
                div.style.left = don.x + "px";
                div.style.top = don.y + "px";
                div.style.width = "80px";
                div.style.height = "110px";
                div.style.cursor = "grab";
                div.style.zIndex = "50";
                div.style.userSelect = "none";
                div.style.pointerEvents = "auto";
                div.setAttribute("data-player", "player2");
                div.setAttribute("data-don-id", don.instanceId);
                
                const img = document.createElement("img");
                img.src = don.image;
                img.alt = "DON!!";
                img.className = "don-card-img";
                img.style.width = "100%";
                img.style.height = "100%";
                img.style.pointerEvents = "none";
                img.style.borderRadius = "8px";
                img.draggable = false;
                
                // Right-click to show context menu
                div.oncontextmenu = (event) => {
                    event.preventDefault();
                    event.stopPropagation();
                    
                    const menu = document.createElement("div");
                    menu.className = "context-menu";
                    menu.style.position = "fixed";
                    menu.style.top = event.clientY + "px";
                    menu.style.left = event.clientX + "px";
                    menu.style.zIndex = "10001";
                    menu.style.backgroundColor = "rgba(30, 30, 30, 0.95)";
                    menu.style.border = "1px solid #888";
                    menu.style.borderRadius = "4px";
                    menu.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.5)";
                    
                    const btn = document.createElement("div");
                    btn.textContent = "Return to DON!! Deck";
                    btn.style.padding = "8px 16px";
                    btn.style.cursor = "pointer";
                    btn.style.color = "#fff";
                    btn.style.fontSize = "14px";
                    btn.onmouseenter = () => btn.style.backgroundColor = "rgba(100, 150, 255, 0.3)";
                    btn.onmouseleave = () => btn.style.backgroundColor = "transparent";
                    btn.onclick = () => {
                        const player = gameState.player2;
                        player.don++;
                        gameState.player2.floatingDon = gameState.player2.floatingDon.filter(d => d.instanceId !== don.instanceId);
                        window.updateDonDisplay?.();
                        div.remove();
                        window.addGameLog?.(`DON!! returned to deck`);
                        window.scheduleOnlineBoardSync?.();
                        document.body.removeChild(menu);
                    };
                    menu.appendChild(btn);
                    document.body.appendChild(menu);
                    
                    const closeMenu = () => {
                        if (menu.parentNode) document.body.removeChild(menu);
                        document.removeEventListener("click", closeMenu);
                    };
                    setTimeout(() => document.addEventListener("click", closeMenu), 0);
                };
                
                
                div.appendChild(img);
                document.querySelector(".game-board").appendChild(div);
            }
        });
    }
}

function returnDonCardToDeck(player, donIndex, isRested) {
    const playerKey = getPlayerKey(player);

    if (!playerKey || !gameState) return;

    if (isRested) {
        if (player.restedDon < 1) return;
        player.restedDon -= 1;
    } else {
        if (player.don < 1 || donIndex >= player.don) return;
        player.don -= 1;

        if (
            selectedDonAttachment &&
            selectedDonAttachment.playerKey === playerKey
        ) {
            const newIndexes = selectedDonAttachment.indexes
                .filter(index => index !== donIndex)
                .map(index => (index > donIndex ? index - 1 : index));

            selectedDonAttachment = newIndexes.length
                ? { playerKey, indexes: newIndexes }
                : null;
        }
    }

    addGameLog(`${player.name} returned 1 DON!! to the DON!! deck.`);
    updateDonDisplay();
    renderLeaders();
    renderCharacters();
    window.scheduleOnlineBoardSync?.();
}

function handleDonSelectionClick(player, donIndex) {
    const playerKey = getPlayerKey(player);

    if (!playerKey || gameState.currentPhase !== "main" || gameState.currentPlayer !== player) {
        clearSelectedDonAttachment();
        addGameLog("DON!! can only be selected during your Main Phase.");
        return;
    }

    const selectedIndexes = selectedDonAttachment?.playerKey === playerKey
        ? [...(selectedDonAttachment.indexes || [])]
        : [];
    const clickedIndex = Number(donIndex);
    const existingIndex = selectedIndexes.indexOf(clickedIndex);

    if (existingIndex === -1) {
        selectedIndexes.push(clickedIndex);
    } else {
        selectedIndexes.splice(existingIndex, 1);
    }

    selectedIndexes.sort((left, right) => left - right);

    selectedDonAttachment = selectedIndexes.length > 0
        ? { playerKey, indexes: selectedIndexes }
        : null;

    clearHandSelection();
    clearBoardSelection();
    updateDonDisplay();
    renderLeaders();
    renderCharacters();

    if (selectedDonAttachment) {
        addGameLog(`${player.name} selected ${selectedDonAttachment.indexes.length} DON!! to attach.`);
    }

    updatePhaseButtonPassState();
}

function clearSelectedDonAttachment({ silent = true } = {}) {
    if (!selectedDonAttachment) {
        return;
    }

    selectedDonAttachment = null;
    updateDonDisplay();
    renderLeaders();
    renderCharacters();

    if (!silent) {
        addGameLog("DON!! attachment selection cleared.");
    }

    updatePhaseButtonPassState();
}

async function attachSelectedDonToBoardCard(playerKey, card) {
    if (!selectedDonAttachment) {
        return false;
    }

    const player = gameState[playerKey];

    if (!player || selectedDonAttachment.playerKey !== playerKey) {
        clearSelectedDonAttachment({ silent: false });
        return true;
    }

    if (!canAttachDonToBoardCard(player, card)) {
        addGameLog(`${player.name} cannot attach DON!! to ${card?.name || "that card"} right now.`);
        clearSelectedDonAttachment();
        return true;
    }

    const donAmount = Math.min(
        selectedDonAttachment.indexes?.length || 0,
        Number(player.don || 0)
    );

    if (donAmount < 1) {
        clearSelectedDonAttachment();
        return true;
    }

    showDonAttachmentConfirm(player, card, donAmount);

    return true;
}

function showDonAttachmentConfirm(player, card, donAmount) {
    removeDonAttachmentConfirm();

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay don-attachment-confirm";
    overlay.id = "donAttachmentConfirm";

    const popup = document.createElement("div");
    popup.className = "look-top-popup don-attachment-popup";

    const heading = document.createElement("h2");
    heading.textContent = "Attach DON!!";

    const body = document.createElement("div");
    body.className = "don-attachment-body";

    const cardImage = document.createElement("img");
    cardImage.src = cardArtSrc(card);
    cardImage.alt = card.name;
    cardImage.className = "don-attachment-card";

    const summary = document.createElement("div");
    summary.className = "don-attachment-summary";

    const amountBadge = document.createElement("div");
    amountBadge.className = "don-attachment-amount";
    amountBadge.textContent = `x${donAmount}`;

    const message = document.createElement("p");
    message.textContent = `Attach ${donAmount} active DON!! to ${card.name}?`;

    const buttonRow = document.createElement("div");
    buttonRow.className = "look-top-buttons don-attachment-buttons";

    const attachButton = document.createElement("button");
    attachButton.className = "look-top-action-button";
    attachButton.textContent = "Attach";

    const cancelButton = document.createElement("button");
    cancelButton.className = "look-top-action-button secondary";
    cancelButton.textContent = "Nevermind";

    attachButton.addEventListener("click", async () => {
        const result = attachActiveDonToCard(player, card, ui, donAmount);

        addGameLog(result.message);
        removeDonAttachmentConfirm();
        clearSelectedDonAttachment();

        if (result.success) {
            await syncOnlineStateFromLocal();
        }
    });

    cancelButton.addEventListener("click", () => {
        removeDonAttachmentConfirm();
        clearSelectedDonAttachment({ silent: false });
    });

    buttonRow.appendChild(attachButton);
    buttonRow.appendChild(cancelButton);
    summary.appendChild(amountBadge);
    summary.appendChild(message);
    summary.appendChild(buttonRow);

    body.appendChild(cardImage);
    body.appendChild(summary);

    popup.appendChild(heading);
    popup.appendChild(body);
    overlay.appendChild(popup);
    overlay.addEventListener("click", event => {
        if (event.target === overlay) {
            removeDonAttachmentConfirm();
            clearSelectedDonAttachment({ silent: false });
        }
    });

    document.body.appendChild(overlay);

    updatePhaseButtonPassState();
}

function removeDonAttachmentConfirm() {
    const oldOverlay = document.getElementById("donAttachmentConfirm");

    if (oldOverlay) {
        oldOverlay.remove();
    }

    updatePhaseButtonPassState();
}

// Take up to `amount` DON!! from the DON!! deck into the active pool and return
// how many came. The deck holds whatever isn't already out - active, rested,
// attached or floating. (The old cap of "10 active" ignored rested/attached DON!!
// and smaller custom DON!! decks, so you could end up with more DON!! than exist.)
function gainDonFromDeck(player, amount) {
    const available = Math.max(0, donMaxFor(player) - getDonOnField(player));
    const gained = Math.max(0, Math.min(Number(amount) || 0, available));
    player.don = (Number(player.don) || 0) + gained;
    return gained;
}

function getDonOnField(player) {
    const active = Number(player.don || 0);
    const rested = Number(player.restedDon || 0);
    const floating = Number(player.floatingDon?.length || 0);

    let attached = 0;

    if (player.leader?.attachedDon) {
        attached += Number(player.leader.attachedDon);
    }

    player.characters?.forEach(card => {
        if (card?.attachedDon) {
            attached += Number(card.attachedDon);
        }
    });

    if (player.stage?.attachedDon) {
        attached += Number(player.stage.attachedDon);
    }

    return active + rested + floating + attached;
}

function renderDonDecks() {
    renderDonDeck(gameState.player1, "player1DonDeckArea");
    renderDonDeck(gameState.player2, "player2DonDeckArea");
}

function renderDonDeck(player, areaId) {
    const donDeckArea = document.getElementById(areaId);

    if (!donDeckArea) return;

    donDeckArea.innerHTML = "";
    donDeckArea.style.cursor = "pointer";

    const symbol = document.createElement("div");
    symbol.className = "don-deck-symbol";

    // Calculate remaining DON in deck: the deck's max (default 10) minus all
    // DON cards currently on the field.
    const donOnField = getDonOnField(player);
    const remaining = Math.max(0, donMaxFor(player) - donOnField);
    player.donDeck = remaining;

    symbol.title = `${remaining} DON!! left in deck - Click to add DON to field`;
    symbol.style.cursor = "pointer";

    const glyph = document.createElement("span");
    glyph.className = "don-deck-glyph";
    glyph.textContent = "ド!!";

    const count = document.createElement("div");
    count.className = "don-deck-number";
    count.textContent = remaining;

    symbol.appendChild(glyph);

    // Click to add DON from deck to field
    const handleClick = (event) => {
        event.stopPropagation();
        if (remaining > 0) {
            // Append the new DON as active at the END of the existing order so the
            // DON already on the field keep their current left-to-right positions
            // (active/rested). Bumping player.don alone would make getDonSlots fall
            // back to "all active, then all rested" and visibly regroup them.
            setDonSlots(player, [...getDonSlots(player), "active"]);
            window.updateDonDisplay?.();
            window.renderDonDecks?.();
            window.addGameLog?.(`Added DON to field`);
            window.scheduleOnlineBoardSync?.();
        } else {
            window.addGameLog?.(`Cannot add DON - no DON left in deck or maximum reached`);
        }
    };
    
    // Only add handler to symbol, not donDeckArea (avoid duplicate handlers)
    symbol.addEventListener("click", handleClick);

    donDeckArea.appendChild(symbol);
    donDeckArea.appendChild(count);

    // 3-line (hamburger) button UNDER the DON!! deck circle, on the DON!! you
    // control. Opens the DON!! actions menu (Rest all / Stand all).
    const canControlDon = !isSpectator && (!isOnlineMatch || isOwnOnlinePlayer(player));
    if (canControlDon) {
        const menuBtn = document.createElement("button");
        menuBtn.type = "button";
        menuBtn.className = "don-deck-menu-btn";
        menuBtn.title = "DON!! actions (Rest all / Stand all)";
        menuBtn.setAttribute("aria-label", "DON!! actions");
        menuBtn.innerHTML = "<span></span><span></span><span></span>";
        menuBtn.addEventListener("click", (event) => {
            event.stopPropagation();
            event.preventDefault();
            openDonMenu(menuBtn, player);
        });
        donDeckArea.appendChild(menuBtn);
    }
}

// =========================
// Deck Rendering
// =========================

function renderDecks() {
    renderDeck(gameState.player1, "player1DeckArea");
    renderDeck(gameState.player2, "player2DeckArea");
}

function renderDeck(player, deckAreaId) {
    const deckArea = document.getElementById(deckAreaId);

    if (!deckArea) return;

    deckArea.innerHTML = "";

    deckArea.classList.remove("deck-warning");

    if (player.deck.length > 0 && player.deck.length <= 2) {
        deckArea.classList.add("deck-warning");
    }

    // A revealed top card shows face-up: to everyone for "both", otherwise only to
    // its owner (and spectators, who see hands too). A reveal whose card has left
    // the top is over.
    const reveal = deckTopRevealOf(player);
    if (player.deckTopReveal && !reveal) player.deckTopReveal = null;
    const topCard = player.deck[player.deck.length - 1];
    const showTop = Boolean(reveal) && (reveal === "both" || !isOnlineMatch || isSpectator || isOwnOnlinePlayer(player));

    if (player.deck.length > 0) {
        const img = document.createElement("img");

        img.src = showTop ? cardArtSrc(topCard) : cardBackImage;
        img.alt = showTop ? (topCard.name || "Card") : `${player.name} Deck`;
        img.className = "deck-card-img life-card-img";
        if (showTop) {
            img.classList.add(reveal === "both" ? "deck-top-revealed" : "deck-top-peeked");
            img.addEventListener("mouseenter", () => showCardPreview(cardArtSrc(topCard)));
        }
        img.draggable = true;
        img.setAttribute("data-card-source", "deck");
        img.setAttribute("data-player", player === gameState.player1 ? "player1" : "player2");
        img.oncontextmenu = (event) => {
            event.preventDefault();
            event.stopPropagation();
            showDeckContextMenu(event, player, "deck", "Deck");
        };
        // On mobile a plain TAP opens the same multi-choice menu (draw / look /
        // move), instead of doing nothing or accidentally starting a drag.
        if (document.documentElement.classList.contains("touch-device")) {
            img.onclick = (event) => {
                event.preventDefault();
                event.stopPropagation();
                showDeckContextMenu(event, player, "deck", "Deck");
            };
        }

        deckArea.appendChild(img);

        if (showTop) {
            const badge = document.createElement("div");
            badge.className = `deck-reveal-badge ${reveal}`;
            badge.textContent = reveal === "both" ? "👁 Both" : "👁 You";
            badge.title = reveal === "both" ? "The top card is revealed to both players" : "Only you can see the top card";
            deckArea.appendChild(badge);
        }
    } else {
        deckArea.textContent = "";
    }

    const count = document.createElement("div");
    count.className = "deck-count-badge main-deck-count";
    count.textContent = player.deck.length;

    deckArea.appendChild(count);
}

// =========================
// Extra utility piles (face-up + face-down)
// =========================

// The board is authored from Player 1's seat and P2 only gets the two halves
// swapped, so hardcoded "Your"/"Opponent" labels read backwards for P2. Label
// each group by who actually owns it instead.
function updateExtraZoneLabels() {
    const ownKey = isOnlineMatch ? getOwnOnlinePlayerKey() : "player1";

    const p1Label = document.getElementById("extraZonesLabelP1");
    const p2Label = document.getElementById("extraZonesLabelP2");

    if (p1Label) p1Label.textContent = ownKey === "player1" ? "Your Piles" : "Opponent Piles";
    if (p2Label) p2Label.textContent = ownKey === "player2" ? "Your Piles" : "Opponent Piles";
}

function renderExtraPiles() {
    if (deferRenderDuringDrag()) return;
    updateExtraZoneLabels();
    // Spectators see the face-down piles revealed too.
    renderExtraPile(gameState.player1, "player1", "extraFaceUp", "player1ExtraFaceUpArea", true);
    renderExtraPile(gameState.player1, "player1", "extraFaceDown", "player1ExtraFaceDownArea", isSpectator);
    renderExtraPile(gameState.player2, "player2", "extraFaceUp", "player2ExtraFaceUpArea", true);
    renderExtraPile(gameState.player2, "player2", "extraFaceDown", "player2ExtraFaceDownArea", isSpectator);
    renderExtraSlots();
    renderTokenZones();
}

// =========================
// Token Zone
// =========================
// The token zone is a FACE-UP PILE, behaving like the deck and the extra piles:
// it holds token cards, you drag them out to wherever you want them, and
// right-clicking opens the standard pile viewer with all the same controls.
// The deck only decides which token TYPES are available; you add and remove
// copies in the pile freely during a match via the "Add tokens" picker.

function renderTokenZones() {
    renderTokenZone(gameState.player1, "player1", "player1TokenZoneArea");
    renderTokenZone(gameState.player2, "player2", "player2TokenZoneArea");
}

function renderTokenZone(player, playerKey, areaId) {
    const area = document.getElementById(areaId);
    if (!area || !player) return;

    const tokenTypes = Array.isArray(player.tokenTypes) ? player.tokenTypes : [];
    if (!Array.isArray(player.tokens)) player.tokens = [];
    const pile = player.tokens;

    area.innerHTML = "";

    // A deck with no token types has no token zone at all - tokens are optional -
    // unless cards are sitting in it (a "start in the token zone" pick).
    if (tokenTypes.length === 0 && pile.length === 0) {
        area.classList.add("hidden");
        return;
    }

    area.classList.remove("hidden");

    // The "+" button below means this area is never CSS-:empty, so the shared
    // empty-label rule can't apply - render the placeholder explicitly.
    if (pile.length === 0) {
        const empty = document.createElement("span");
        empty.className = "token-empty-label";
        empty.textContent = "Token pile";
        area.appendChild(empty);
    }

    if (pile.length > 0) {
        const topCard = pile[pile.length - 1];
        const img = document.createElement("img");
        // Always face-up.
        img.src = cardArtSrc(topCard);
        img.alt = topCard?.name || "Token";
        img.className = "extra-pile-img";
        img.draggable = true;
        img.setAttribute("data-card-source", "extra");
        img.setAttribute("data-player", playerKey);
        img.setAttribute("data-pile", "tokens");
        img.oncontextmenu = (event) => {
            event.preventDefault();
            event.stopPropagation();
            showDeckContextMenu(event, player, "tokens", "Token Pile");
        };
        area.appendChild(img);

        const count = document.createElement("div");
        count.className = "extra-pile-count";
        count.textContent = pile.length;
        area.appendChild(count);
    }

    // Small always-visible control to put more tokens into the pile (only for a
    // deck that has token types to pick from).
    if (tokenTypes.length === 0) return;
    const addButton = document.createElement("button");
    addButton.className = "token-add-btn";
    addButton.textContent = "+";
    addButton.title = "Add tokens to this pile";
    addButton.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        showTokenPicker(player, playerKey);
    });
    area.appendChild(addButton);
}

function countTokensInPile(player, tokenCard) {
    return (player.tokens || []).filter(token =>
        token && token.tokenTypeId === tokenCard.id).length;
}

// Put one copy of a token type into the player's token pile. From there it is
// dragged onto the board like any other card.
function createTokenCopy(player, playerKey, tokenCard) {
    if (!Array.isArray(player.tokens)) player.tokens = [];

    const instance = createCardInstance(tokenCard);
    instance.isToken = true;
    instance.tokenTypeId = tokenCard.id;
    // Tokens play exactly like characters once they leave the pile.
    instance.cardType = "character";
    player.tokens.push(instance);

    addGameLog(`${player.name} added a ${tokenCard.name} token to their token pile.`);
    return true;
}

// Take the most recent copy of this token type back out of the pile.
function removeTokenCopy(player, tokenCard) {
    const pile = player.tokens || [];

    for (let index = pile.length - 1; index >= 0; index--) {
        if (pile[index] && pile[index].tokenTypeId === tokenCard.id) {
            pile.splice(index, 1);
            addGameLog(`${player.name} removed a ${tokenCard.name} token from their token pile.`);
            return true;
        }
    }

    addGameLog(`No ${tokenCard.name} token in the pile to remove.`);
    return false;
}

function renderExtraPile(player, playerKey, pileKey, areaId, faceUp) {
    const area = document.getElementById(areaId);
    if (!area || !player) return;

    if (!Array.isArray(player[pileKey])) player[pileKey] = [];
    const pile = player[pileKey];

    area.innerHTML = "";
    area.setAttribute("data-empty-label", faceUp ? "Face-up pile" : "Face-down pile");

    if (pile.length > 0) {
        const topCard = pile[pile.length - 1];
        const img = document.createElement("img");
        // Face-up pile shows the top card's art; face-down shows the card back.
        img.src = faceUp ? cardArtSrc(topCard) : cardBackImage;
        img.alt = faceUp ? (topCard?.name || "Card") : "Face-down card";
        img.className = "extra-pile-img";
        if (faceUp) markHighlightTarget(img, topCard, player);
        img.draggable = true;
        img.setAttribute("data-card-source", "extra");
        img.setAttribute("data-player", playerKey);
        img.setAttribute("data-pile", pileKey);
        img.oncontextmenu = (event) => {
            event.preventDefault();
            event.stopPropagation();
            showDeckContextMenu(event, player, pileKey, faceUp ? "Face-up Pile" : "Face-down Pile");
        };
        area.appendChild(img);

        const count = document.createElement("div");
        count.className = "extra-pile-count";
        count.textContent = pile.length;
        area.appendChild(count);
    }
}

// The token zone's viewer. Lists every token type the deck made available, with
// how many copies are currently on the board and controls to create or remove
// them. Stays open while you work so several tokens can be made in one go.
function showTokenPicker(player, playerKey) {
    removeTokenPicker();

    const tokenTypes = Array.isArray(player.tokenTypes) ? player.tokenTypes : [];

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "tokenPickerOverlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:10000;";

    const popup = document.createElement("div");
    popup.style.cssText = "width:95%;max-width:1000px;max-height:88vh;background:rgba(20,20,20,0.98);border:2px solid #888;border-radius:8px;display:flex;flex-direction:column;overflow:hidden;";

    const title = document.createElement("h2");
    title.style.cssText = "color:#fff;padding:10px 16px;margin:0;border-bottom:1px solid #555;font-size:14px;";
    title.textContent = `${player.name}'s Tokens (${tokenTypes.length} type${tokenTypes.length === 1 ? "" : "s"})`;

    const grid = document.createElement("div");
    grid.style.cssText = "padding:12px;display:flex;flex-wrap:wrap;gap:12px;overflow-y:auto;align-content:flex-start;";

    const refresh = () => {
        renderTokenZones();
        window.scheduleOnlineBoardSync?.();
        showTokenPicker(player, playerKey); // rebuild so pile counts stay live
    };

    if (tokenTypes.length === 0) {
        const empty = document.createElement("div");
        empty.style.cssText = "color:#bbb;padding:18px;font-size:13px;";
        empty.textContent = "This deck has no token types. Add some in the Deck Builder.";
        grid.appendChild(empty);
    }

    tokenTypes.forEach(tokenCard => {
        const inPile = countTokensInPile(player, tokenCard);

        const cell = document.createElement("div");
        cell.style.cssText = "width:150px;display:flex;flex-direction:column;gap:6px;align-items:center;";

        const img = document.createElement("img");
        img.src = cardArtSrc(tokenCard);
        img.alt = tokenCard.name || "Token";
        img.style.cssText = "width:100%;border-radius:6px;display:block;";
        img.addEventListener("mouseenter", () => showCardPreview(tokenCard));
        cell.appendChild(img);

        const label = document.createElement("div");
        label.style.cssText = "color:#fff;font-size:12px;font-weight:700;text-align:center;";
        label.textContent = `${tokenCard.name || "Token"} — ${inPile} in pile`;
        cell.appendChild(label);

        const controls = document.createElement("div");
        controls.style.cssText = "display:flex;gap:6px;";

        const createButton = document.createElement("button");
        createButton.textContent = "+ Add";
        createButton.style.cssText = "flex:1;padding:5px;font-size:11px;font-weight:700;cursor:pointer;border-radius:4px;border:1px solid #0e9f70;background:#10b981;color:#000;";
        createButton.addEventListener("click", () => {
            if (createTokenCopy(player, playerKey, tokenCard)) refresh();
        });

        const removeButton = document.createElement("button");
        removeButton.textContent = "− Remove";
        removeButton.style.cssText = "flex:1;padding:5px;font-size:11px;font-weight:700;cursor:pointer;border-radius:4px;border:1px solid #c82333;background:#dc3545;color:#fff;";
        removeButton.disabled = inPile === 0;
        if (inPile === 0) removeButton.style.opacity = ".5";
        removeButton.addEventListener("click", () => {
            if (removeTokenCopy(player, tokenCard)) refresh();
        });

        controls.appendChild(createButton);
        controls.appendChild(removeButton);
        cell.appendChild(controls);
        grid.appendChild(cell);
    });

    const footer = document.createElement("div");
    footer.style.cssText = "padding:8px 12px;border-top:1px solid #555;display:flex;justify-content:flex-end;";

    const closeButton = document.createElement("button");
    closeButton.textContent = "Close";
    closeButton.style.cssText = "padding:6px 16px;font-size:12px;font-weight:700;cursor:pointer;border-radius:4px;border:1px solid #5a6268;background:#6c757d;color:#fff;";
    closeButton.addEventListener("click", removeTokenPicker);
    footer.appendChild(closeButton);

    popup.appendChild(title);
    popup.appendChild(grid);
    popup.appendChild(footer);
    overlay.appendChild(popup);

    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) removeTokenPicker();
    });

    document.body.appendChild(overlay);
}

function removeTokenPicker() {
    document.getElementById("tokenPickerOverlay")?.remove();
}

// =========================
// Giving a card to the opponent
// =========================
// Right-click one of your cards (in hand, on the field, or in a pile you're
// looking through) -> "Give to opponent" -> pick where it lands on their side.
// From then on it is THEIR card: it sits in their zones and leaves play to their
// trash, deck and so on.
// Online each browser owns its own side, so the card travels through a mailbox in
// the room (matches/<room>/transfers): the giver takes it out of their state and
// posts it; the receiver's browser takes the letter out and puts the card into
// their own state.
const GIFT_ZONES = [
    ["character", "Character area"],
    ["stage", "Stage"],
    ["hand", "Hand"],
    ["deckTop", "Top of deck"],
    ["deckBottom", "Bottom of deck"],
    ["life", "Top of Life (face-down)"],
    ["trash", "Trash"]
];
const giftZoneLabel = (zone) => (GIFT_ZONES.find(([z]) => z === zone) || [zone, String(zone)])[1].toLowerCase();

function opponentOf(player) {
    return player === gameState.player1 ? gameState.player2 : gameState.player1;
}

// Your own side online (once the deal and mulligan are over and your cards are
// yours to move); either side in practice. Never a spectator.
function canGiveCards(player) {
    return Boolean(player) && !isSpectator && (!isOnlineMatch || (isOwnOnlinePlayer(player) && ownStateLockedToLocal));
}

// The card as it arrives: a fresh copy with nothing left over from its time on
// the giver's side (attached DON!!, rested, buffs, "can't attack until" marks).
function cleanGiftCard(card) {
    const gift = { ...card, instanceId: `card-${Math.random()}`, state: "active", attachedDon: 0 };
    ["faceUp", "peeked", "fromLife", "hidden", "temporaryBasePower", "temporaryPowerBonus",
        "temporaryKeywords", "battleKeywords", "playedOnTurn", "activated"].forEach(key => delete gift[key]);
    Object.keys(gift).forEach(key => { if (/Until$/.test(key)) delete gift[key]; });
    return gift;
}

// Put a received card where the giver chose. Returns where it actually went
// (a full character area sends it to hand instead).
function placeGiftCard(player, card, zone) {
    if (zone === "character") {
        if (placeCharacterCard(player, card)) return zone;
        player.hand.push(card);
        return "hand";
    }
    if (zone === "stage") { placeCardOnStage(player, card); return zone; }
    if (zone === "deckTop") { player.deck.push(card); return zone; }
    if (zone === "deckBottom") { player.deck.unshift(card); return zone; }
    if (zone === "life") { (player.life = player.life || []).unshift({ ...card, faceUp: false }); return zone; }
    if (zone === "trash") { (player.trash = player.trash || []).push(card); return zone; }
    player.hand.push(card);
    return "hand";
}

function renderAfterGift() {
    updateDonDisplay();
    renderDecks();
    renderLifeCards();
    renderHands();
    renderCharacters();
    renderTrash();
    renderStages();
    renderExtraPiles();
}

// takeCard() removes the card from wherever it is now (false if it's gone).
function giveCardToOpponent(player, card, takeCard, zone) {
    const receiver = opponentOf(player);
    if (!canGiveCards(player) || !receiver || !card || !takeCard()) return;
    detachDonToRested(player, card);
    const gift = cleanGiftCard(card);

    if (isOnlineMatch) {
        postGiftCard(gift, zone).catch(error => {
            // Couldn't send it: give it back rather than lose it.
            console.warn("Couldn't give the card:", error);
            player.hand.push(card);
            renderAfterGift();
            window.scheduleOnlineBoardSync?.();
            addGameLog(`Couldn't give ${card.name || "the card"} to ${receiver.name} — it went back to your hand.`);
        });
    } else {
        zone = placeGiftCard(receiver, gift, zone);
    }

    addGameLog(`${player.name} gave a card to ${receiver.name} (${giftZoneLabel(zone)}):`, [{ name: card.name, image: card.image }]);
    renderAfterGift();
    window.scheduleOnlineBoardSync?.();
}

// "Where does it go?" - opened from a card's right-click menu.
function openGiveCardMenu(x, y, player, card, takeCard) {
    if (!canGiveCards(player) || !card) return;
    // Opened from another menu's click: wait for that menu to finish closing.
    setTimeout(() => {
        document.getElementById("giveCardMenu")?.remove();
        const receiver = opponentOf(player);
        const menu = document.createElement("div");
        menu.id = "giveCardMenu";
        menu.className = "context-menu";
        menu.style.cssText =
            `position:fixed;top:${y}px;left:${x}px;z-index:10003;` +
            "min-width:200px;padding:6px;border:1px solid #555;border-radius:8px;" +
            "background:rgba(20,20,20,.98);box-shadow:0 12px 32px rgba(0,0,0,.55);" +
            "display:flex;flex-direction:column;gap:4px;";

        const head = document.createElement("div");
        head.textContent = `Give ${card.name || "this card"} to ${receiver?.name || "your opponent"} — where does it go?`;
        head.style.cssText = "padding:6px 10px 8px;color:#cfd8dc;font-size:12px;font-weight:700;border-bottom:1px solid #444;max-width:260px;";
        menu.appendChild(head);

        const close = () => menu.remove();
        GIFT_ZONES.forEach(([zone, label]) => {
            const item = document.createElement("button");
            item.type = "button";
            item.textContent = label;
            item.style.cssText =
                "padding:8px 10px;border:0;border-radius:5px;background:transparent;color:#fff;" +
                "font-size:12px;font-weight:700;text-align:left;cursor:pointer;";
            item.onmouseenter = () => { item.style.background = "rgba(255,255,255,.12)"; };
            item.onmouseleave = () => { item.style.background = "transparent"; };
            item.onclick = (e) => { e.stopPropagation(); close(); giveCardToOpponent(player, card, takeCard, zone); };
            menu.appendChild(item);
        });

        document.body.appendChild(menu);
        const rect = menu.getBoundingClientRect();
        if (rect.right > window.innerWidth) menu.style.left = `${Math.max(8, window.innerWidth - rect.width - 8)}px`;
        if (rect.bottom > window.innerHeight) menu.style.top = `${Math.max(8, window.innerHeight - rect.height - 8)}px`;

        setTimeout(() => {
            const outside = (e) => {
                if (menu.contains(e.target)) return;
                close();
                document.removeEventListener("click", outside, true);
                document.removeEventListener("contextmenu", outside, true);
            };
            document.addEventListener("click", outside, true);
            document.addEventListener("contextmenu", outside, true);
        }, 0);
    }, 0);
}

// ── The online mailbox ──
let giftsUnsubscribe = null;
let pendingGifts = {};
const handledGifts = new Set();
const firebaseDb = () => import("https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js");

async function postGiftCard(card, zone) {
    const db = await firebaseDb();
    await db.push(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/transfers`), {
        from: playerSlot,
        to: playerSlot === "p1" ? "p2" : "p1",
        zone,
        card: stripCard(card),
        gameId: onlinePublicState?.gameId || null,
        at: db.serverTimestamp()
    });
}

function startGiftMailbox() {
    if (isSpectator || giftsUnsubscribe || !onlineFirebaseApp || !roomCode) return;
    firebaseDb().then(db => {
        giftsUnsubscribe = db.onValue(db.ref(onlineFirebaseApp.database, `matches/${roomCode}/transfers`), (snap) => {
            pendingGifts = snap.val() || {};
            receivePendingGifts();
        });
    }).catch(error => console.warn("Couldn't open the card mailbox:", error));
}

// Take a letter out of the mailbox. True only for the browser that removed it,
// so a card is never received twice.
async function claimGift(id) {
    const db = await firebaseDb();
    let seen = null;
    const result = await db.runTransaction(
        db.ref(onlineFirebaseApp.database, `matches/${roomCode}/transfers/${id}`),
        (current) => { seen = current; return null; },
        { applyLocally: false }
    );
    return result.committed && seen !== null;
}

// Cards the opponent gave me go in once my side is mine to change (after the
// deal and mulligan - see ownStateLockedToLocal). Letters from an earlier game
// in this room are thrown away.
function receivePendingGifts() {
    if (isSpectator || !isOnlineMatch || !ownStateLockedToLocal || !gameState) return;
    // Not mid-drag: re-rendering under a drag leaves it stuck. The next state
    // update (my own push echoes back after the drop) tries again.
    if (window.__ccDragActive) return;
    Object.entries(pendingGifts).forEach(([id, letter]) => {
        if (!letter || letter.to !== playerSlot || handledGifts.has(id)) return;
        handledGifts.add(id);
        const stale = Boolean(letter.gameId && onlinePublicState?.gameId && letter.gameId !== onlinePublicState.gameId);
        claimGift(id).then(claimed => {
            if (!claimed || stale || !letter.card) return;
            const me = gameState[getOwnOnlinePlayerKey()];
            if (!me) return;
            // It's my card now, so it shows the art I picked for it.
            const card = useOwnArtPicks([hydrateCard(letter.card)])[0];
            const where = placeGiftCard(me, card, letter.zone);
            addGameLog(`${opponentOf(me)?.name || "Your opponent"} gave you a card (${giftZoneLabel(where)}):`, [{ name: card.name, image: card.image }]);
            renderAfterGift();
            window.scheduleOnlineBoardSync?.();
        }).catch(error => {
            handledGifts.delete(id);   // try again on the next update
            console.warn("Couldn't take the card you were given:", error);
        });
    });
}

// Right-clicking a deck opens this first: browse the whole deck, or look at
// just the top N. Both land in the same viewer with the same controls.
function showDeckContextMenu(event, player, pileKey = "deck", pileLabel = "Deck") {
    document.getElementById("deckContextMenu")?.remove();

    const menu = document.createElement("div");
    menu.id = "deckContextMenu";
    menu.className = "context-menu";
    menu.style.cssText =
        `position:fixed;top:${event.clientY}px;left:${event.clientX}px;z-index:10001;` +
        "min-width:180px;padding:6px;border:1px solid #555;border-radius:8px;" +
        "background:rgba(20,20,20,.98);box-shadow:0 12px 32px rgba(0,0,0,.55);" +
        "display:flex;flex-direction:column;gap:4px;";

    const close = () => menu.remove();

    const addItem = (label, onClick) => {
        const item = document.createElement("button");
        item.textContent = label;
        item.style.cssText =
            "padding:8px 10px;border:0;border-radius:5px;background:transparent;color:#fff;" +
            "font-size:12px;font-weight:700;text-align:left;cursor:pointer;";
        item.onmouseenter = () => { item.style.background = "rgba(255,255,255,.12)"; };
        item.onmouseleave = () => { item.style.background = "transparent"; };
        item.onclick = (e) => { e.stopPropagation(); close(); onClick(); };
        menu.appendChild(item);
    };

    const total = Array.isArray(player[pileKey]) ? player[pileKey].length : 0;

    addItem(`Open ${pileLabel.toLowerCase()} (${total})`, () =>
        showDeckViewer(player, pileKey, pileLabel));

    // Prompt-driven "top X" actions. One entry each - no fixed 1/3/5 shortcuts.
    const promptTopCount = (verb, run) => {
        window.showCustomPrompt?.(`${verb} how many cards? (1-${total})`, "5", (input) => {
            const count = Math.max(1, Math.min(total, parseInt(input, 10) || 0));
            if (count > 0) run(count);
        });
    };

    // Moves the top `count` cards (end of the array) into a zone.
    const sendTop = (count, destination, label) => {
        const moved = player[pileKey].splice(player[pileKey].length - count, count);
        if (destination === "trash") { if (!player.trash) player.trash = []; player.trash.push(...moved); window.renderTrash?.(); }
        else if (destination === "hand") { player.hand.push(...moved); window.renderHands?.(); }
        if (pileKey === "deck") window.renderDecks?.(); else window.renderExtraPiles?.();
        addGameLog(`${player.name} sent the top ${count} card${count === 1 ? "" : "s"} to ${label}.`);
        window.scheduleOnlineBoardSync?.();
    };

    if (pileKey === "deck" && total > 0) {
        addItem("Draw 1 card", () => {
            player.hand.push(player.deck.pop());
            window.renderDecks?.();
            window.renderHands?.();
            addGameLog(`${player.name} drew a card.`);
            window.scheduleOnlineBoardSync?.();
        });
        addItem("Shuffle deck", () => {
            player.deck = shuffleDeck(player.deck);
            player.deckTopReveal = null;
            window.renderDecks?.();
            addGameLog(`${player.name} shuffled their deck.`);
            window.scheduleOnlineBoardSync?.();
        });
    }

    // Reveal the top card to me / to both players, or hide it again. Your own deck
    // only (online), never for spectators.
    if (pileKey === "deck" && total > 0 && !isSpectator && (!isOnlineMatch || isOwnOnlinePlayer(player))) {
        const current = deckTopRevealOf(player);
        const top = player.deck[player.deck.length - 1];
        const setReveal = (to) => {
            if (!top.instanceId) top.instanceId = `card-${Math.random()}`;
            player.deckTopReveal = to ? { id: top.instanceId, to } : null;
            window.renderDecks?.();
            window.scheduleOnlineBoardSync?.();
        };
        if (!current) {
            addItem("👁 Reveal top card to me", () => {
                setReveal("self");
                addGameLog(`${player.name} looked at the top card of their deck.`);
            });
        }
        if (current !== "both") {
            addItem("📢 Reveal top card to both players", () => {
                setReveal("both");
                addGameLog(`${player.name} revealed the top card of their deck: ${top.name || "a card"}.`);
            });
        }
        if (current) {
            addItem("🙈 Hide top card", () => {
                setReveal(null);
                addGameLog(`${player.name} hid the top card of their deck.`);
            });
        }
    }

    if (total > 0) {
        addItem("Look at top X", () =>
            promptTopCount("Look at", count => showDeckViewer(player, pileKey, pileLabel, count)));

        if (pileKey !== "trash") {
            addItem("Send top X → trash", () =>
                promptTopCount("Send to trash", count => sendTop(count, "trash", "trash")));
        }

        addItem("Add top X → hand", () =>
            promptTopCount("Add to hand", count => sendTop(count, "hand", "hand")));
    }

    document.body.appendChild(menu);

    // Keep the menu on screen when right-clicking near an edge.
    const rect = menu.getBoundingClientRect();
    if (rect.right > window.innerWidth) menu.style.left = `${window.innerWidth - rect.width - 8}px`;
    if (rect.bottom > window.innerHeight) menu.style.top = `${window.innerHeight - rect.height - 8}px`;

    setTimeout(() => {
        document.addEventListener("click", close, { once: true });
        document.addEventListener("contextmenu", close, { once: true });
    }, 0);
}

// peekCount opens a "look at the top N" view. It is a FIXED SNAPSHOT: the exact
// top N cards are captured when the viewer opens, and the view only ever shows
// those specific cards. Removing one (to hand/trash/bottom) leaves the rest -
// it does NOT slide the next deck card into view. 0 / omitted browses the whole
// pile normally.
function showDeckViewer(player, pileKey = "deck", pileLabel = "Deck", peekCount = 0) {
    if (!Array.isArray(player[pileKey])) player[pileKey] = [];

    // The trash is public, so its cards open face-up.
    if (pileKey === "trash") player[pileKey].forEach(card => { if (card) card.faceUp = true; });

    // Snapshot the peeked cards by identity, so the set can only shrink.
    // Top of the pile is the END of the array (draws pop() off the end).
    let peekIds = null;
    if (peekCount > 0) {
        peekIds = new Set(
            player[pileKey].slice(-peekCount).map(card => card.instanceId).filter(Boolean)
        );
    }

    // The cards the buttons (Reveal/Hide/Shuffle) are allowed to touch: just the
    // peeked snapshot when looking at the top X, otherwise the whole pile.
    const visibleCards = () =>
        peekIds ? player[pileKey].filter(c => peekIds.has(c.instanceId)) : player[pileKey].slice();

    // Re-render whichever pile this viewer is showing.
    const renderPileSource = () => {
        if (pileKey === "deck") window.renderDecks?.();
        else if (pileKey === "trash") window.renderTrash?.();
        else if (pileKey === "tokens") window.renderTokenZones?.();
        else window.renderExtraPiles?.();
    };
    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "deckViewerOverlay";
    overlay.style.cssText = "position:fixed;top:0;left:0;width:100%;height:100%;background:rgba(0,0,0,0.75);display:flex;align-items:center;justify-content:center;z-index:10000;";

    const popup = document.createElement("div");
    popup.className = "look-top-popup";
    popup.style.cssText = "width:95%;max-width:1200px;max-height:88vh;background:rgba(20,20,20,0.98);border:2px solid #888;border-radius:8px;display:flex;flex-direction:column;overflow:hidden;";

    const title = document.createElement("h2");
    title.style.cssText = "color:#fff;padding:10px 16px;margin:0;border-bottom:1px solid #555;font-size:14px;";

    const toolbar = document.createElement("div");
    toolbar.style.cssText = "padding:7px 12px;border-bottom:1px solid #555;display:flex;gap:8px;flex-wrap:wrap;align-items:center;";

    function mkBtn(text, bg) {
        const b = document.createElement("button");
        b.textContent = text;
        b.style.cssText = `padding:5px 10px;background:${bg};color:#fff;border:none;border-radius:4px;cursor:pointer;font-size:12px;`;
        return b;
    }
    // "the ones I'm looking at" - the peeked subset, or the whole pile.
    const scopeLabel = peekIds ? "shown" : pileLabel.toLowerCase();

    const revealAllBtn = mkBtn(peekIds ? "Reveal shown" : "Reveal All", "#4CAF50");
    revealAllBtn.onclick = () => { visibleCards().forEach(c => c.faceUp = true); buildGrid(); addGameLog(`${player.name}'s ${scopeLabel} revealed`); window.scheduleOnlineBoardSync?.(); };
    toolbar.appendChild(revealAllBtn);

    const hideAllBtn = mkBtn(peekIds ? "Hide shown" : "Hide All", "#2196F3");
    hideAllBtn.onclick = () => { visibleCards().forEach(c => c.faceUp = false); buildGrid(); addGameLog(`${player.name}'s ${scopeLabel} hidden`); window.scheduleOnlineBoardSync?.(); };
    toolbar.appendChild(hideAllBtn);

    // Shuffle isn't meaningful for the trash or a peek snapshot - only offer it
    // when browsing a whole pile that can actually be shuffled.
    if (!peekIds && pileKey !== "trash") {
        const shuffleBtn = mkBtn("\uD83D\uDD00 Shuffle", "#FF9800");
        shuffleBtn.onclick = () => { shuffleDeck(player[pileKey]); if (pileKey === "deck") player.deckTopReveal = null; renderPileSource(); buildGrid(); addGameLog(`${player.name}'s ${pileLabel.toLowerCase()} shuffled`); window.scheduleOnlineBoardSync?.(); };
        toolbar.appendChild(shuffleBtn);
    }

    // Prompt for a count, then move that many cards off the top of the deck
    // (the end of the array - see the top/bottom convention used throughout
    // this file) to the chosen zone, preserving their relative order.
    function sendTopCardsPrompt(destination, label) {
        const maxCount = player[pileKey].length;
        if (maxCount === 0) {
            addGameLog(`${player.name}'s deck is empty`);
            return;
        }
        window.showCustomPrompt(`Send top how many cards to ${label}? (1-${maxCount})`, "1", (input) => {
            const count = Math.floor(Number(input));
            if (!Number.isFinite(count) || count <= 0) return;
            const actualCount = Math.min(count, maxCount);

            // moved is ordered [deepest ... topmost] since splice preserves original index order
            const moved = player[pileKey].splice(player[pileKey].length - actualCount, actualCount);

            if (destination === "trash") {
                if (!player.trash) player.trash = [];
                player.trash.push(...moved); // last pushed (topmost) becomes new top-of-trash
                window.renderTrash?.();
            } else if (destination === "hand") {
                player.hand.push(...moved);
                window.renderHands?.();
            } else if (destination === "life") {
                // Life's "top" is the front of the array, so reverse the moved group first
                // to keep the true top-of-deck card on top of life, and hide them face-down.
                const lifeCards = moved.slice().reverse().map(c => ({ ...c, faceUp: false }));
                player.life.unshift(...lifeCards);
                window.renderLifeCards?.();
            }

            renderPileSource();
            buildGrid();
            addGameLog(`Sent top ${actualCount} card${actualCount === 1 ? "" : "s"} of ${player.name}'s deck to ${label}`);
            window.scheduleOnlineBoardSync?.();
        });
    }

    // Move every card still shown in a peek to a zone at once. Operates on the
    // snapshot only, so it can't touch cards below the peek window.
    function sendShownTo(destination, label) {
        const shown = player[pileKey].filter(c => peekIds.has(c.instanceId));
        if (!shown.length) { addGameLog(`Nothing left to send`); return; }

        for (let i = player[pileKey].length - 1; i >= 0; i--) {
            if (peekIds.has(player[pileKey][i].instanceId)) player[pileKey].splice(i, 1);
        }

        if (destination === "trash") {
            if (!player.trash) player.trash = [];
            player.trash.push(...shown); // topmost pushed last -> top of trash
            window.renderTrash?.();
        } else if (destination === "hand") {
            player.hand.push(...shown);
            window.renderHands?.();
        } else if (destination === "bottom") {
            // Bottom of the deck is the FRONT of the array (top of deck = end).
            // Same target as the per-card "↓ Bottom" button, even when peeking a
            // pile other than the deck. Relative order is preserved.
            player.deck.unshift(...shown);
            window.renderDecks?.();
        }

        peekIds.clear();
        renderPileSource();
        buildGrid();
        addGameLog(`Sent ${shown.length} peeked card${shown.length === 1 ? "" : "s"} to ${label}`);
        window.scheduleOnlineBoardSync?.();
    }

    if (peekIds) {
        // Peek mode: these act on EXACTLY the cards still being looked at (the
        // remaining snapshot) and send the whole group at once.
        const bottomAllBtn = mkBtn("Send all \u2192 Bottom", "#9C27B0");
        bottomAllBtn.onclick = () => sendShownTo("bottom", "the bottom of the deck");
        toolbar.appendChild(bottomAllBtn);

        const trashAllBtn = mkBtn("Send all \u2192 Trash", "#F44336");
        trashAllBtn.onclick = () => sendShownTo("trash", "trash");
        toolbar.appendChild(trashAllBtn);

        const handShownBtn = mkBtn("Send all \u2192 Hand", "#FF9800");
        handShownBtn.onclick = () => sendShownTo("hand", "hand");
        toolbar.appendChild(handShownBtn);
    } else {
        const trashTopBtn = mkBtn("Send Top X \u2192 Trash", "#F44336");
        trashTopBtn.onclick = () => sendTopCardsPrompt("trash", "trash");
        toolbar.appendChild(trashTopBtn);

        const lifeTopBtn = mkBtn("Send Top X \u2192 Life", "#00BCD4");
        lifeTopBtn.onclick = () => sendTopCardsPrompt("life", "life");
        toolbar.appendChild(lifeTopBtn);

        const handTopBtn = mkBtn("Send Top X \u2192 Hand", "#FF9800");
        handTopBtn.onclick = () => sendTopCardsPrompt("hand", "hand");
        toolbar.appendChild(handTopBtn);
    }

    const hint = document.createElement("span");
    hint.textContent = "Drag to reorder \u2022 Hover for actions";
    hint.style.cssText = "color:#777;font-size:11px;margin-left:auto;";
    toolbar.appendChild(hint);

    const cardGrid = document.createElement("div");
    cardGrid.style.cssText = "overflow-y:auto;flex:1;padding:10px 10px 4px;display:grid;grid-template-columns:repeat(auto-fill,minmax(116px,1fr));gap:6px;align-content:start;";

    // Ghost placeholder — the visible "gap" that moves as you drag
    const ghost = document.createElement("div");
    ghost.style.cssText = "border-radius:4px;border:2px dashed #FFD700;background:rgba(255,215,0,0.10);aspect-ratio:5/7;box-sizing:border-box;display:none;pointer-events:none;margin-bottom:20px;";
    if (pileKey === "trash") ghost.style.marginBottom = "40px";   // trash cards have two tab rows

    let dragSrcIndex = null;   // display index of card being dragged
    let dragSrcFrame = null;   // the actual source frame element (tracked by reference so it
                                // can always be excluded correctly, even before its hide takes effect)
    let ghostTarget  = null;   // frame element ghost is currently sitting before (null = end)
    const frameRefs  = [];     // ordered array of frame elements

    // FLIP: smoothly animate cards from their old positions to new ones after a DOM change.
    // moveGhost fires on almost every dragover, so a new flipAnimate call can land while a
    // previous card's transition is still mid-flight. Without a way to tell "my" scheduled
    // cleanup apart from an older, superseded one, both would eventually fire and stomp on
    // the same transform/transition, which is what made cards visibly bounce/jitter. Each
    // frame gets a token bumped on every flip; a scheduled cleanup only applies if it's
    // still the most recent one for that frame.
    function flipAnimate(doChange) {
        const before = frameRefs.map(f => f.getBoundingClientRect());
        doChange();
        frameRefs.forEach((f, i) => {
            const after = f.getBoundingClientRect();
            const dx = before[i].left - after.left;
            const dy = before[i].top  - after.top;
            if (Math.abs(dx) > 0.5 || Math.abs(dy) > 0.5) {
                const token = (f._flipToken = (f._flipToken || 0) + 1);
                f.style.transition = "none";
                f.style.transform  = `translate(${dx}px,${dy}px)`;
                requestAnimationFrame(() => requestAnimationFrame(() => {
                    if (f._flipToken !== token) return; // superseded by a newer flip
                    f.style.transition = "transform 0.18s ease";
                    f.style.transform  = "";
                }));
            }
        });
    }

    // Move ghost before `beforeFrame` (or append if null), animating surrounding cards
    function moveGhost(beforeFrame) {
        if (ghostTarget === beforeFrame) return; // already there
        ghostTarget = beforeFrame;
        flipAnimate(() => {
            if (beforeFrame) {
                cardGrid.insertBefore(ghost, beforeFrame);
            } else {
                cardGrid.appendChild(ghost);
            }
        });
    }

    function buildGrid() {
        cardGrid.innerHTML = "";
        frameRefs.length = 0;
        dragSrcIndex = null;
        dragSrcFrame = null;
        ghostTarget  = null;
        ghost.style.display = "none";

        // The pile stores bottom-first (draws pop() off the end), so reversing
        // puts the top of the deck first.
        let display = [...player[pileKey]].reverse();

        if (peekIds) {
            // Fixed snapshot: only the cards captured when the peek opened, in
            // deck order. As they're removed the set shrinks and never refills.
            display = display.filter(card => peekIds.has(card.instanceId));
            title.textContent =
                `${player.name}'s ${pileLabel} — peeking ${display.length} card${display.length === 1 ? "" : "s"}`;
        } else {
            title.textContent = `${player.name}'s ${pileLabel} (${player[pileKey].length} cards)`;
        }

        display.forEach((card, displayIndex) => {
            const frame = document.createElement("div");
            frame.draggable = true;
            frame._card = card;
            frame._di   = displayIndex;
            frame.style.cssText = `position:relative;cursor:grab;user-select:none;padding-bottom:${pileKey === "trash" ? 40 : 20}px;`;
            frameRefs.push(frame);

            // Position number badge
            const badge = document.createElement("div");
            badge.textContent = displayIndex + 1;
            badge.style.cssText = "position:absolute;top:3px;left:3px;background:rgba(0,0,0,0.82);color:#fff;font-size:10px;font-weight:bold;padding:1px 5px;border-radius:3px;z-index:2;pointer-events:none;line-height:15px;min-width:14px;text-align:center;";

            const img = document.createElement("img");
            img.src = card.faceUp ? cardArtSrc(card) : cardBackImage;
            img.alt = card.faceUp && card.name ? card.name : "Card";
            img.style.cssText = "width:100%;display:block;aspect-ratio:5/7;object-fit:cover;border:1px solid #555;border-radius:4px;box-sizing:border-box;";
            img.draggable = false;
            // Clicking the picture turns it face up / face down (the old blue
            // Reveal/Hide button). A drag never fires a click, so reordering is safe.
            img.style.cursor = "pointer";
            img.title = "Click to turn face up / face down";
            img.addEventListener("click", (e) => { e.stopPropagation(); card.faceUp = !card.faceUp; buildGrid(); });

            // Hover action overlay. `pointer-events:none` while hidden is CRUCIAL:
            // an opacity:0 panel still captures clicks, so its invisible buttons
            // (the "-> Hand" one sits dead centre) were swallowing taps on the card
            // - on touch, tapping a card to look at it silently sent it to hand.
            // Tabs under the card (v296): Send to (hover for Hand / Bottom deck /
            // Trash / Top deck), Reveal, Give. They sit below the picture, so the
            // card stays visible; only the Send to list covers it while choosing.
            const touch = document.documentElement.classList.contains("touch-device");
            const hoverPanel = document.createElement("div");
            hoverPanel.style.cssText = "position:absolute;left:0;right:0;bottom:0;height:18px;display:flex;gap:2px;opacity:0;pointer-events:none;transition:opacity .13s;z-index:3;";
            const showPanel = () => { hoverPanel.style.opacity = "1"; hoverPanel.style.pointerEvents = "auto"; };
            const hidePanel = () => { hoverPanel.style.opacity = "0"; hoverPanel.style.pointerEvents = "none"; sendList.style.display = "none"; };

            function mkSmBtn(text, bg) {
                const b = document.createElement("button");
                b.textContent = text;
                b.style.cssText = `width:100%;padding:3px 6px;font-size:10px;font-weight:700;background:${bg};color:#fff;border:none;border-radius:3px;cursor:pointer;white-space:nowrap;text-align:left;`;
                return b;
            }
            function mkTab(text, bg) {
                const b = document.createElement("button");
                b.textContent = text;
                b.style.cssText = `flex:1 0 auto;height:18px;padding:0 2px;font-size:9.5px;font-weight:800;background:${bg};color:#fff;border:1px solid rgba(255,255,255,.28);border-top:none;border-radius:0 0 5px 5px;cursor:pointer;white-space:nowrap;overflow:hidden;`;
                return b;
            }

            const hBtn   = mkSmBtn("\u2192 Hand", "#FF9800");
            hBtn.onclick = (e) => { e.stopPropagation(); const idx = player[pileKey].indexOf(card); if (idx===-1) return; player.hand.push(card); player[pileKey].splice(idx,1); window.renderHands?.(); renderPileSource(); buildGrid(); addGameLog(`Card moved to ${player.name}'s hand`); window.scheduleOnlineBoardSync?.(); };

            // Always sends the card to the BOTTOM OF THE DECK. When viewing the
            // deck that's a reorder ("Bottom"); when viewing the trash (or any
            // other pile) it moves the card out to the deck bottom ("Bottom Deck").
            const viewingDeck = pileKey === "deck";
            const botBtn = mkSmBtn(viewingDeck ? "\u2193 Bottom" : "\u2193 Bottom Deck", "#9C27B0");
            botBtn.onclick = (e) => { e.stopPropagation(); const idx = player[pileKey].indexOf(card); if (idx===-1) return; player[pileKey].splice(idx,1); player.deck.unshift(card);
                // The card left the top of what we're viewing - drop it from the
                // peek snapshot too, or it would keep showing while others vanish.
                if (peekIds) peekIds.delete(card.instanceId);
                window.renderDecks?.(); renderPileSource(); buildGrid(); addGameLog(`Card moved to bottom of ${player.name}'s deck`); window.scheduleOnlineBoardSync?.(); };

            const tBtn   = mkSmBtn("\uD83D\uDDD1 Trash", "#F44336");
            tBtn.onclick = (e) => { e.stopPropagation(); const idx = player[pileKey].indexOf(card); if (idx===-1) return; if (!player.trash) player.trash=[]; player.trash.push(card); player[pileKey].splice(idx,1); window.renderTrash?.(); renderPileSource(); buildGrid(); addGameLog(`Card moved to ${player.name}'s trash`); window.scheduleOnlineBoardSync?.(); };

            // Reveal this one card to the opponent - logs "revealed <name>" (with a
            // hover preview) for both players. Doesn't move the card.
            const revBtn = mkSmBtn("\uD83D\uDC41 Reveal", "#009688");
            revBtn.onclick = (e) => { e.stopPropagation(); window.revealCardToOpponent?.(card); };

            const topBtn = mkSmBtn("\u2191 Top deck", "#673AB7");
            topBtn.onclick = (e) => { e.stopPropagation(); const idx = player[pileKey].indexOf(card); if (idx===-1) return; player[pileKey].splice(idx,1); player.deck.push(card);
                // Still on top of the deck, so a deck peek keeps showing it; moved in
                // from another pile, it simply isn't part of that pile any more.
                window.renderDecks?.(); renderPileSource(); buildGrid(); addGameLog(`Card moved to top of ${player.name}'s deck`); window.scheduleOnlineBoardSync?.(); };

            // "Send to" tab + its list (Hand, Bottom deck, Trash, Top deck).
            const sendWrap = document.createElement("div");
            sendWrap.style.cssText = "position:relative;flex:1.3 0 auto;display:flex;";
            const sendTab = mkTab("Send to", "#455a64");
            sendTab.style.width = "100%";
            const sendList = document.createElement("div");
            sendList.style.cssText = "position:absolute;left:0;bottom:100%;margin-bottom:2px;min-width:100%;width:max-content;display:none;flex-direction:column;gap:2px;padding:3px;background:#111418;border:1px solid #4a5059;border-radius:5px;z-index:6;box-shadow:0 4px 12px rgba(0,0,0,.6);";
            hBtn.textContent = "\u2192 Hand";
            botBtn.textContent = "\u2193 Bottom deck";
            tBtn.textContent = "\uD83D\uDDD1 Trash";
            sendList.appendChild(hBtn);
            // In the trash viewer "Bottom deck" is its own tab right under the
            // card instead (v301), so it's one click.
            if (pileKey !== "trash") sendList.appendChild(botBtn);
            if (pileKey !== "trash") sendList.appendChild(tBtn);
            sendList.appendChild(topBtn);

            // Trash and deck: "Field" -> Stage / Character slot (v297; deck v301,
            // e.g. playing a card found while looking at the top of the deck).
            // Only for cards you're allowed to move.
            let fieldOpts = null;
            const mayMove = typeof window.canMoveCardsOf !== "function" || window.canMoveCardsOf(getPlayerKey(player));
            if ((pileKey === "trash" || pileKey === "deck") && mayMove) {
                const fieldBtn = mkSmBtn("\u2694 Field \u25B8", "#2E7D32");
                fieldOpts = document.createElement("div");
                fieldOpts.style.cssText = "display:none;flex-direction:column;gap:2px;padding-left:12px;";
                const stageBtn = mkSmBtn("Stage", "#43A047");
                const charBtn = mkSmBtn("Character slot", "#43A047");
                fieldOpts.append(stageBtn, charBtn);
                const showField = (open) => { fieldOpts.style.display = open ? "flex" : "none"; };
                fieldBtn.addEventListener("mouseenter", () => showField(true));
                fieldBtn.onclick = (e) => { e.stopPropagation(); showField(fieldOpts.style.display !== "flex"); };
                const afterMove = () => { if (peekIds) peekIds.delete(card.instanceId); renderPileSource(); buildGrid(); };
                stageBtn.onclick = (e) => { e.stopPropagation(); playFromPileToField(player, pileKey, card, "stage", afterMove); };
                charBtn.onclick = (e) => { e.stopPropagation(); playFromPileToField(player, pileKey, card, "character", afterMove); };
                sendList.append(fieldBtn, fieldOpts);
            }
            // Invisible strip over the 2px gap between the list and the tab:
            // crossing that gap counted as leaving, so the list closed unless you
            // moved very fast (v299).
            const sendBridge = document.createElement("div");
            sendBridge.style.cssText = "position:absolute;left:-4px;right:-4px;top:100%;height:8px;";
            sendList.appendChild(sendBridge);
            sendWrap.appendChild(sendTab);
            sendWrap.appendChild(sendList);
            let sendTimer = null;
            const openSend = () => { clearTimeout(sendTimer); sendList.style.display = "flex"; };
            const closeSend = () => { clearTimeout(sendTimer); sendList.style.display = "none"; if (fieldOpts) fieldOpts.style.display = "none"; };
            sendWrap.addEventListener("mouseenter", openSend);
            // Leaving it only closes after a moment, so a wobble or a diagonal move
            // on the way to an option doesn't shut the list.
            sendWrap.addEventListener("mouseleave", () => { clearTimeout(sendTimer); sendTimer = setTimeout(closeSend, 450); });
            sendTab.onclick = (e) => { e.stopPropagation(); if (sendList.style.display === "flex") closeSend(); else openSend(); };

            const revealTab = mkTab("Reveal", "#009688");
            revealTab.title = "Show this card to your opponent (it goes in the game log)";
            revealTab.onclick = revBtn.onclick;

            if (pileKey === "trash") {
                // Two rows under a trash card: "Bottom deck" straight under the
                // picture, then the usual tabs.
                hoverPanel.style.height = "38px";
                hoverPanel.style.flexWrap = "wrap";
                hoverPanel.style.alignContent = "flex-start";
                const bottomTab = mkTab("\u2193 Bottom deck", "#9C27B0");
                bottomTab.style.flex = "1 0 100%";
                bottomTab.style.borderRadius = "0";
                bottomTab.title = "Put this card on the bottom of your deck";
                bottomTab.onclick = botBtn.onclick;
                hoverPanel.appendChild(bottomTab);
            }
            hoverPanel.appendChild(sendWrap);
            hoverPanel.appendChild(revealTab);

            // Give this card to the opponent (pick where it lands on their side).
            if (canGiveCards(player)) {
                const giveBtn = mkTab("Give", "#5D4037");
                giveBtn.onclick = (e) => {
                    e.stopPropagation();
                    openGiveCardMenu(e.clientX, e.clientY, player, card, () => {
                        const idx = player[pileKey].indexOf(card);
                        if (idx === -1) return false;
                        player[pileKey].splice(idx, 1);
                        if (peekIds) peekIds.delete(card.instanceId);
                        renderPileSource();
                        buildGrid();
                        return true;
                    });
                };
                hoverPanel.appendChild(giveBtn);
            }

            // Same grace period for the whole card: overshooting its edge for a
            // moment while choosing doesn't hide the tabs and list.
            let panelTimer = null;
            frame.addEventListener("mouseenter", () => { clearTimeout(panelTimer); if (dragSrcIndex === null) showPanel(); });
            frame.addEventListener("mouseleave", () => {
                clearTimeout(panelTimer);
                if (touch) { closeSend(); return; }
                panelTimer = setTimeout(() => { if (!frame.matches(":hover")) hidePanel(); }, 300);
            });

            // Touch has no hover: the tabs stay visible under every card, and tapping
            // "Send to" opens its list (tapping a different card's list closes this one).
            frame._hidePanel = closeSend;
            if (touch) {
                showPanel();
                sendTab.addEventListener("click", () => {
                    frameRefs.forEach(f => { if (f !== frame && f._hidePanel) f._hidePanel(); });
                });
            }

            // ── Drag source ──
            frame.addEventListener("dragstart", (e) => {
                dragSrcIndex = displayIndex;
                dragSrcFrame = frame;
                e.dataTransfer.effectAllowed = "move";
                hoverPanel.style.opacity = "0";
                // Defer hiding the card and swapping in the ghost: mutating the dragged
                // element synchronously inside dragstart (e.g. hiding it) can make the
                // browser cancel the native drag outright. Waiting a tick also lets the
                // browser capture the card at full opacity as the drag image first.
                setTimeout(() => {
                    ghost.style.display = "";
                    // Size ghost to match a card cell
                    ghost.style.width = frame.offsetWidth + "px";
                    // Place ghost where the card was, hide the card
                    flipAnimate(() => {
                        cardGrid.insertBefore(ghost, frame);
                        frame.style.visibility = "hidden";
                    });
                    ghostTarget = frame; // ghost is before the hidden src frame
                }, 0);
            });

            frame.addEventListener("dragend", () => {
                buildGrid(); // always clean rebuild on cancel or drop
            });

            frame.appendChild(img);
            frame.appendChild(badge);
            frame.appendChild(hoverPanel);
            cardGrid.appendChild(frame);
        });

        // Keep ghost in DOM (hidden) so it's always available
        cardGrid.appendChild(ghost);
    }

    // ── Drag target (delegated to the whole grid, not individual cards) ──
    // Cards are small with gaps between them and the ghost placeholder itself has
    // pointer-events:none, so relying on per-card dragover handlers meant the cursor
    // could easily drift onto a gap or the ghost's own cell mid-drag with nothing
    // listening there - the browser would then refuse the drop entirely. Tracking the
    // nearest card to the cursor over the whole grid keeps the ghost (and the drop)
    // working anywhere inside it.
    cardGrid.addEventListener("dragover", (e) => {
        if (dragSrcIndex === null) return;
        e.preventDefault();
        e.dataTransfer.dropEffect = "move";

        let closestFrame = null;
        let closestDist = Infinity;
        let insertBeforeClosest = true;
        frameRefs.forEach(f => {
            // Exclude the true source by reference (not by visibility, which may not
            // have taken effect yet if the deferred hide in dragstart hasn't run)
            if (f === dragSrcFrame) return;
            const rect = f.getBoundingClientRect();
            const cx = rect.left + rect.width / 2;
            const cy = rect.top + rect.height / 2;
            const dist = Math.hypot(e.clientX - cx, e.clientY - cy);
            if (dist < closestDist) {
                closestDist = dist;
                closestFrame = f;
                insertBeforeClosest = e.clientX < cx;
            }
        });

        if (closestFrame) {
            moveGhost(insertBeforeClosest ? closestFrame : closestFrame.nextElementSibling);
        }
    });

    cardGrid.addEventListener("drop", (e) => {
        e.preventDefault();
        if (dragSrcIndex === null) return;

        // Determine ghost's position in DOM among visible (non-hidden) frames
        const children = [...cardGrid.children];
        const ghostPos = children.indexOf(ghost);
        if (ghostPos === -1) { buildGrid(); return; }

        // Build new display order from DOM order, skipping ghost and the true source
        // frame (excluded by reference, not visibility - see dragover above)
        const newDisplay = [];
        children.forEach(ch => {
            if (ch === ghost) {
                // insert dragged card here
                newDisplay.push(frameRefs[dragSrcIndex]._card);
            } else if (ch !== dragSrcFrame && ch._card !== undefined) {
                newDisplay.push(ch._card);
            }
        });

        // newDisplay only covers the cards on screen. When peeking that's just
        // the snapshot cards (still the top block of the pile), so splice them
        // back over the top instead of replacing the whole pile - a direct
        // assignment would delete everything below the peek window.
        const reordered = [...newDisplay].reverse();
        if (peekIds && reordered.length < player[pileKey].length) {
            player[pileKey].splice(player[pileKey].length - reordered.length, reordered.length, ...reordered);
        } else {
            player[pileKey] = reordered;
        }

        renderPileSource();
        buildGrid();
        window.scheduleOnlineBoardSync?.();
    });

    buildGrid();

    const closeButton = document.createElement("button");
    closeButton.textContent = "Close";
    closeButton.style.cssText = "padding:7px 18px;background:#555;color:#fff;border:none;cursor:pointer;align-self:flex-end;margin:8px;border-radius:4px;font-size:13px;";
    closeButton.onclick = removeDeckViewer;

    popup.appendChild(title);
    popup.appendChild(toolbar);
    popup.appendChild(cardGrid);
    popup.appendChild(closeButton);
    overlay.appendChild(popup);
    overlay.onclick = (e) => { if (e.target === overlay) removeDeckViewer(); };
    document.body.appendChild(overlay);
}
function removeDeckViewer() {
    const overlay = document.getElementById("deckViewerOverlay");
    if (overlay) overlay.remove();
}

function shuffleDeck(deck) {
    // Fisher-Yates shuffle algorithm
    for (let i = deck.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [deck[i], deck[j]] = [deck[j], deck[i]];
    }
    return deck;
}

// =========================
// Hand Rendering
// =========================

function renderHands() {
    if (deferRenderDuringDrag()) return;
    if (isOnlineMatch) {
        // Spectators see both hands face-up; a player sees only their own.
        renderPlayerHand(gameState.player1, "player1Hand", !isSpectator && playerSlot !== "p1");
        renderPlayerHand(gameState.player2, "player2Hand", !isSpectator && playerSlot !== "p2");
        window.manualPlay?.reapplyAnnotations?.();
        return;
    }

    renderPlayerHand(gameState.player1, "player1Hand", false);
    renderPlayerHand(gameState.player2, "player2Hand", false);
    window.manualPlay?.reapplyAnnotations?.();
}

function renderPlayerHand(player, handElementId, hidden) {
    const handElement = document.getElementById(handElementId);

    if (!handElement) return;

    handElement.innerHTML = "";

    handElement.style.setProperty("--hand-total", player.hand.length);

    player.hand.forEach((card, index) => {
        const cardElement = document.createElement("div");
        cardElement.className = hidden ? "hand-card hidden-card" : "hand-card";
        // A card that just came from Life stays highlighted (both players see it).
        if (card.fromLife) cardElement.classList.add("from-life");
        cardElement.draggable = true; // Enable native HTML5 drag
        cardElement.style.setProperty("--hand-index", index);
        cardElement.style.setProperty("--hand-middle", (player.hand.length - 1) / 2);

        if (hidden) {
            const img = document.createElement("img");

            img.src = cardBackImage;
            img.alt = "Hidden Card";
            img.className = "hand-card-img";

            cardElement.appendChild(img);

            // Right-click an opponent hand card to highlight it for BOTH players.
            // Keyed to the card itself (v301), not its place in the hand.
            const hlKey = hlKeyFor(card, player) || `hand:${getPlayerKey(player)}:${index}`;
            cardElement.setAttribute("data-hl-key", hlKey);
            if (getHighlightKeys().includes(hlKey)) cardElement.classList.add("card-highlighted");
            cardElement.addEventListener("contextmenu", (event) => {
                event.preventDefault();
                event.stopPropagation();
                toggleHighlightKey(hlKey);
            });
        } else {
            // Same highlight key as the hidden view, so the card's OWNER sees the
            // highlight on their own (face-up) hand card too — "both players see it".
            const hlKey = hlKeyFor(card, player) || `hand:${getPlayerKey(player)}:${index}`;
            cardElement.setAttribute("data-hl-key", hlKey);
            if (getHighlightKeys().includes(hlKey)) cardElement.classList.add("card-highlighted");

            cardElement.setAttribute("data-card-image", cardArtSrc(card));
            cardElement.setAttribute("data-player", player === gameState.player1 ? "player1" : "player2");
            cardElement.setAttribute("data-card-instance-id", card.instanceId);
            cardElement.classList.add("selectable-card");
            applyCardAnimationClass(cardElement, takeCardAnimationClass(card));

            const img = document.createElement("img");

            img.src = cardArtSrc(card);
            img.alt = card.name;
            img.className = "hand-card-img";

            cardElement.appendChild(img);

            // Right-click context menu for hand cards
            cardElement.addEventListener("contextmenu", (event) => {
                event.preventDefault();
                event.stopPropagation();

                document.querySelectorAll(".context-menu").forEach(m => m.parentNode && m.parentNode.removeChild(m));

                const menu = document.createElement("div");
                menu.className = "context-menu";
                menu.style.position = "fixed";
                menu.style.top = event.clientY + "px";
                menu.style.left = event.clientX + "px";
                menu.style.zIndex = "10001";
                menu.style.backgroundColor = "rgba(30, 30, 30, 0.95)";
                menu.style.border = "1px solid #888";
                menu.style.borderRadius = "4px";
                menu.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.5)";

                const options = [
                    {
                        // Rest DON!! for the cost, reveal + announce the play, and
                        // (unless "rest DON only" is on) place it by its type.
                        label: "Play Card",
                        action: () => playCardFromHand(player, card)
                    },
                    {
                        // Reveal this hand card to the opponent (log + hover preview).
                        label: "Reveal to Opponent",
                        action: () => window.revealCardToOpponent?.(card)
                    },
                    {
                        label: "Send to Trash",
                        action: () => {
                            const cardIndex = player.hand.findIndex(c => c.instanceId === card.instanceId);
                            if (cardIndex === -1) return;
                            const [removed] = player.hand.splice(cardIndex, 1);
                            if (!player.trash) player.trash = [];
                            player.trash.push(removed);
                            renderHands();
                            renderTrash();
                            addGameLog(`${removed.name} sent to trash from hand.`);
                        }
                    },
                    {
                        label: "Send to Top Deck",
                        action: () => confirmDeckMove("top", card.name, () => {
                            const cardIndex = player.hand.findIndex(c => c.instanceId === card.instanceId);
                            if (cardIndex === -1) return;
                            const [removed] = player.hand.splice(cardIndex, 1);
                            player.deck.push(removed);
                            renderHands();
                            renderDecks();
                            addGameLog(`${removed.name} sent to top of deck from hand.`);
                        })
                    },
                    {
                        label: "Send to Bottom Deck",
                        action: () => confirmDeckMove("bottom", card.name, () => {
                            const cardIndex = player.hand.findIndex(c => c.instanceId === card.instanceId);
                            if (cardIndex === -1) return;
                            const [removed] = player.hand.splice(cardIndex, 1);
                            player.deck.unshift(removed);
                            renderHands();
                            renderDecks();
                            addGameLog(`${removed.name} sent to bottom of deck from hand.`);
                        })
                    },
                    {
                        label: "Send to Top Life",
                        action: () => {
                            const cardIndex = player.hand.findIndex(c => c.instanceId === card.instanceId);
                            if (cardIndex === -1) return;
                            const [removed] = player.hand.splice(cardIndex, 1);
                            removed.faceUp = false;
                            player.life.unshift(removed);
                            renderHands();
                            renderLifeCards();
                            addGameLog(`${removed.name} sent to top of life from hand.`);
                        }
                    }
                ];
                if (canGiveCards(player)) {
                    const menuX = event.clientX, menuY = event.clientY;
                    options.push({
                        label: "🎁 Give to Opponent…",
                        action: () => openGiveCardMenu(menuX, menuY, player, card, () => {
                            const cardIndex = player.hand.findIndex(c => c.instanceId === card.instanceId);
                            if (cardIndex === -1) return false;
                            player.hand.splice(cardIndex, 1);
                            return true;
                        })
                    });
                }

                options.forEach(opt => {
                    const btn = document.createElement("div");
                    btn.textContent = opt.label;
                    btn.style.padding = "8px 16px";
                    btn.style.cursor = "pointer";
                    btn.style.color = "#fff";
                    btn.style.borderBottom = "1px solid #555";
                    btn.style.fontSize = "14px";
                    btn.onmouseenter = () => btn.style.backgroundColor = "rgba(100, 150, 255, 0.3)";
                    btn.onmouseleave = () => btn.style.backgroundColor = "transparent";
                    btn.onclick = () => {
                        opt.action();
                        // Push the change to the opponent - these hand actions
                        // (send to top/bottom of deck, to life) moved a card and
                        // changed this player's zone counts, but nothing was
                        // syncing them, so the opponent never saw the update.
                        window.scheduleOnlineBoardSync?.();
                        if (menu.parentNode) document.body.removeChild(menu);
                    };
                    menu.appendChild(btn);
                });

                document.body.appendChild(menu);

                const closeMenu = () => {
                    if (menu.parentNode) document.body.removeChild(menu);
                    document.removeEventListener("click", closeMenu);
                };
                setTimeout(() => document.addEventListener("click", closeMenu), 0);
            });
        }

        handElement.appendChild(cardElement);
    });

    if (!hidden) {
        const sortButton = document.createElement("button");
        sortButton.className = "hand-sort-button";
        sortButton.type = "button";
        sortButton.textContent = "S";
        sortButton.setAttribute("aria-label", "Sort hand");
        sortButton.title = "Sort hand by category, cost, then card ID.";

        sortButton.addEventListener("click", async (event) => {
            event.stopPropagation();

            await sortPlayerHand(player);
        });

        handElement.appendChild(sortButton);
    }

    const count = document.createElement("div");

    count.className = "hand-count";
    count.textContent = player.hand.length;

    handElement.appendChild(count);

    setupCardPreview();
    setupHandCardSelection();
    setupHandGlide();
}

async function sortPlayerHand(player) {
    if (!player || !Array.isArray(player.hand)) {
        return;
    }

    const indexedHand = player.hand.map((card, index) => ({ card, index }));

    indexedHand.sort((left, right) => {
        const leftKey = getHandSortKey(left.card);
        const rightKey = getHandSortKey(right.card);

        return leftKey.category - rightKey.category ||
            leftKey.cost - rightKey.cost ||
            leftKey.cardId.localeCompare(rightKey.cardId) ||
            left.index - right.index;
    });

    player.hand = indexedHand.map(entry => entry.card);

    clearHandSelection();
    renderHands();

    addGameLog(`${player.name}'s hand was sorted.`);

    if (isOnlineMatch && player === gameState[getOwnOnlinePlayerKey()]) {
        await syncOnlineStateFromLocal();
    }
}

function getHandSortKey(card) {
    const categoryOrder = {
        stage: 0,
        event: 1,
        character: 2
    };
    const cardType = String(card?.cardType || "").toLowerCase();

    return {
        category: categoryOrder[cardType] ?? 3,
        cost: Number(card?.cost ?? card?.playCost ?? 0),
        cardId: String(card?.cardNumber || card?.id || card?.name || "")
    };
}

// =========================
// Life Rendering
// =========================

function renderLifeCards() {
    renderPlayerLife(gameState.player2, "lifeArea");
    renderPlayerLife(gameState.player1, "opponentLifeArea");
}

// Dropdown for the life-area hamburger button: quick ways to arrange your OWN
// life cards. Anchored to the button, opens upward (the life pile sits low on
// the board) and flips below if there's no room. Closes on the next click.
function openLifeMenu(anchorBtn, player) {
    document.getElementById("lifeMenuDropdown")?.remove();

    const menu = document.createElement("div");
    menu.id = "lifeMenuDropdown";
    menu.className = "context-menu life-menu-dropdown";
    menu.style.cssText =
        "position:fixed;z-index:10002;min-width:190px;padding:6px;border:1px solid #666;" +
        "border-radius:8px;background:rgba(20,20,20,.98);box-shadow:0 12px 32px rgba(0,0,0,.55);" +
        "display:flex;flex-direction:column;gap:3px;";

    const close = () => menu.remove();

    const shuffleLife = () => {
        if (!Array.isArray(player.life) || player.life.length < 2) {
            window.addGameLog?.("Not enough life cards to shuffle");
            return;
        }
        shuffleDeck(player.life);
        // Shuffling should scramble what you privately knew - drop private peeks.
        player.life.forEach(card => { if (card) card.peeked = false; });
        renderLifeCards();
        window.addGameLog?.(`${player.name} shuffled their life cards`);
        window.scheduleOnlineBoardSync?.();
    };

    const setAllFace = (faceUp) => {
        (player.life || []).forEach(card => {
            if (!card) return;
            card.faceUp = faceUp;
            if (faceUp) card.peeked = false;   // a public reveal supersedes a peek
        });
        renderLifeCards();
        window.addGameLog?.(`${player.name} ${faceUp ? "revealed" : "hid"} all life cards`);
        window.scheduleOnlineBoardSync?.();
    };

    const items = [
        { label: "🔀 Shuffle Life Cards", action: shuffleLife },
        { label: "🔓 Reveal All (both see)", action: () => setAllFace(true) },
        { label: "🔒 Hide All", action: () => setAllFace(false) }
    ];

    items.forEach(item => {
        const button = document.createElement("button");
        button.textContent = item.label;
        button.style.cssText =
            "padding:8px 10px;border:0;border-radius:5px;background:transparent;color:#fff;" +
            "font-size:12px;font-weight:700;text-align:left;cursor:pointer;white-space:nowrap;";
        button.onmouseenter = () => { button.style.background = "rgba(255,255,255,.12)"; };
        button.onmouseleave = () => { button.style.background = "transparent"; };
        button.onclick = (event) => { event.stopPropagation(); close(); item.action(); };
        menu.appendChild(button);
    });

    document.body.appendChild(menu);

    // Position relative to the button. Prefer opening upward; fall back to below.
    const anchor = anchorBtn.getBoundingClientRect();
    const box = menu.getBoundingClientRect();
    let left = anchor.right - box.width;
    let top = anchor.top - box.height - 6;
    if (top < 8) top = anchor.bottom + 6;
    if (left < 8) left = 8;
    if (left + box.width > window.innerWidth) left = window.innerWidth - box.width - 8;
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;

    // Close on the next click/right-click anywhere (deferred so this same click
    // doesn't immediately dismiss it).
    setTimeout(() => {
        document.addEventListener("click", close, { once: true });
        document.addEventListener("contextmenu", close, { once: true });
    }, 0);
}

function renderPlayerLife(player, lifeAreaId) {
    const lifeArea = document.getElementById(lifeAreaId);

    if (!lifeArea) return;

    lifeArea.querySelectorAll(".life-card").forEach(card => card.remove());
    lifeArea.querySelectorAll(".life-count").forEach(counter => counter.remove());
    lifeArea.querySelectorAll(".life-menu-btn").forEach(btn => btn.remove());
    lifeArea.querySelectorAll(".life-drop-zone").forEach(zone => zone.remove());
    lifeArea.querySelectorAll(".opp-life-heart").forEach(el => el.remove());

    const playerKey = player === gameState.player1 ? "player1" : "player2";

    // Online opponent: don't show their life cards on the board. Show a compact
    // heart with the life count instead (tap it to reveal the pile in a popup).
    // Frees the space their life column would take. Your own life still fans.
    if (isOnlineOpponent(player) && document.documentElement.classList.contains("touch-device")) {
        lifeArea.classList.remove("open");
        lifeArea.style.removeProperty("min-height");
        renderOpponentLifeHeart(player, lifeArea, playerKey);
        return;
    }

    // Your OWN life on the mobile (touch) board: the fanned pile is hard to read
    // and to pick individual cards from on a phone, so show a heart with the
    // count and open a full-size popup on tap where you can view every card and
    // send a specific one to the top/bottom of your deck, your hand, or trash.
    const canControlLifePile = !isSpectator && (!isOnlineMatch || isOwnOnlinePlayer(player));
    if (document.documentElement.classList.contains("touch-device") && canControlLifePile) {
        lifeArea.classList.remove("open");
        lifeArea.style.removeProperty("min-height");
        renderMyLifeHeart(player, lifeArea, playerKey);
        return;
    }

    const LIFE_CARD_TOP_BASE = 7;
    // On the mobile (touch) board the life column is only ~1.5 cards tall, so the
    // desktop 36px fan runs a 5-card life pile ~316px off the screen. Use a tight
    // step there so the whole stack fits its card-sized column; adapt it down when
    // the pile is large so it still fits.
    const isTouchBoard = document.documentElement.classList.contains("touch-device");
    const LIFE_CARD_STEP = isTouchBoard
        ? Math.max(5, Math.min(12, Math.floor(60 / Math.max(1, player.life.length - 1 || 1))))
        : 36;
    const LIFE_CARD_HEIGHT = 165;

    // Render life cards (face-down by default)
    player.life.forEach((lifeCard, lifeIndex) => {
        const cardElement = document.createElement("div");
        cardElement.className = "life-card";
        cardElement.draggable = true;
        cardElement.setAttribute("data-card-source", "life");
        cardElement.setAttribute("data-player", playerKey);
        cardElement.setAttribute("data-life-index", lifeIndex);

        // Stack every card, no matter how many — overrides any CSS cap
        cardElement.style.setProperty("top", `${LIFE_CARD_TOP_BASE + lifeIndex * LIFE_CARD_STEP}px`, "important");
        cardElement.style.setProperty("z-index", `${1000 - lifeIndex}`, "important");

        const img = document.createElement("img");

        // Show the face when the card is flipped for everyone (faceUp) OR when
        // this player is privately peeking at it (peeked - only they see it).
        const showLifeFace = lifeCard?.faceUp || lifeCard?.peeked;
        img.src = showLifeFace ? cardArtSrc(lifeCard) : cardBackImage;
        img.alt = showLifeFace && lifeCard.name ? lifeCard.name : "Life Card";
        img.className = "life-card-img board-card-img";
        // Blue tint marks a private peek (only you can see it), vs a public flip.
        if (lifeCard?.peeked && !lifeCard?.faceUp) cardElement.classList.add("life-peeked");
        // Let the parent .life-card own the drag (images are natively draggable).
        img.draggable = false;
        img.setAttribute("data-card-image", img.src);
        img.setAttribute("data-player", playerKey);
        img.setAttribute("data-life-index", lifeIndex);
        img.oncontextmenu = (event) => {
            event.preventDefault();
            event.stopPropagation();
            
            const menu = document.createElement("div");
            menu.className = "context-menu";
            menu.style.position = "fixed";
            menu.style.top = event.clientY + "px";
            menu.style.left = event.clientX + "px";
            menu.style.zIndex = "10001";
            menu.style.backgroundColor = "rgba(30, 30, 30, 0.95)";
            menu.style.border = "1px solid #888";
            menu.style.borderRadius = "4px";
            menu.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.5)";
            
            // Always locate the card by identity at the moment the action runs.
            // The index captured at render time can be stale (the life pile may
            // have changed since), and splicing a stale index removes the WRONG
            // card - which showed up as cards duplicating while others vanished.
            const takeLifeCard = () => {
                const index = player.life.findIndex(c => c && c.instanceId === lifeCard.instanceId);
                if (index === -1) return null;
                return player.life.splice(index, 1)[0];
            };

            const options = [
                {
                    // Private peek - only YOU see the face, nothing is synced.
                    label: lifeCard?.peeked ? "Stop peeking (only you)" : "Peek (only you)",
                    action: () => {
                        lifeCard.peeked = !lifeCard.peeked;
                        renderLifeCards();
                    }
                },
                {
                    label: lifeCard?.faceUp ? "Hide (from both)" : "Flip face-up (both see)",
                    action: () => {
                        lifeCard.faceUp = !lifeCard.faceUp;
                        renderLifeCards();
                        window.addGameLog?.(`Life card ${lifeCard.faceUp ? "revealed" : "hidden"}`);
                        window.scheduleOnlineBoardSync?.();
                    }
                },
                {
                    // Reveal just this card's identity to the opponent (log entry
                    // with a hover preview) without flipping it face-up.
                    label: "Reveal to Opponent",
                    action: () => window.revealCardToOpponent?.(lifeCard)
                },
                {
                    label: "Send to Top Deck",
                    action: () => {
                        const taken = takeLifeCard();
                        if (!taken) return;
                        player.deck.push(taken);  // Top = push (end of array)
                        renderLifeCards();
                        window.renderDecks?.();
                        window.addGameLog?.(`Card sent to top of deck`);
                        window.scheduleOnlineBoardSync?.();
                    }
                },
                {
                    label: "Send to Bottom Deck",
                    action: () => {
                        const taken = takeLifeCard();
                        if (!taken) return;
                        player.deck.unshift(taken);  // Bottom = unshift (front of array)
                        renderLifeCards();
                        window.renderDecks?.();
                        window.addGameLog?.(`Card sent to bottom of deck`);
                        window.scheduleOnlineBoardSync?.();
                    }
                },
                {
                    label: "Send to Hand",
                    action: () => {
                        const taken = takeLifeCard();
                        if (!taken) return;
                        // Only the most-recent life grab stays highlighted.
                        clearFromLifeHighlights(player);
                        taken.fromLife = true; // highlight it in hand (both players)
                        player.hand.push(taken);
                        renderLifeCards();
                        window.renderHands?.();
                        window.addGameLog?.(`Life card added to hand`);
                        window.scheduleOnlineBoardSync?.();
                    }
                },
                {
                    label: "Send to Trash",
                    action: () => {
                        const taken = takeLifeCard();
                        if (!taken) return;
                        if (!player.trash) player.trash = [];
                        player.trash.push(taken);
                        renderLifeCards();
                        window.renderTrash?.();
                        window.addGameLog?.(`Life card sent to trash`);
                        window.scheduleOnlineBoardSync?.();
                    }
                }
            ];
            
            options.forEach(opt => {
                const btn = document.createElement("div");
                btn.textContent = opt.label;
                btn.style.padding = "8px 16px";
                btn.style.cursor = "pointer";
                btn.style.color = "#fff";
                btn.style.borderBottom = "1px solid #555";
                btn.style.fontSize = "14px";
                btn.onmouseenter = () => btn.style.backgroundColor = "rgba(100, 150, 255, 0.3)";
                btn.onmouseleave = () => btn.style.backgroundColor = "transparent";
                btn.onclick = () => {
                    opt.action();
                    playCardSound();   // life card action (take/flip/move a life card)
                    document.body.removeChild(menu);
                };
                menu.appendChild(btn);
            });
            
            document.body.appendChild(menu);
            
            const closeMenu = () => {
                if (menu.parentNode) document.body.removeChild(menu);
                document.removeEventListener("click", closeMenu);
            };
            setTimeout(() => document.addEventListener("click", closeMenu), 0);
        };

        cardElement.appendChild(img);
        lifeArea.appendChild(cardElement);
    });

    const count = document.createElement("div");

    count.className = "life-count";
    count.textContent = player.life.length;

    lifeArea.appendChild(count);

    // A little hamburger button next to the count that opens a menu of life-card
    // actions (shuffle, reveal/hide all). Only on a life pile you actually
    // control - your own side online, either side in solo, never as a spectator.
    const canControlLife = !isSpectator && (!isOnlineMatch || isOwnOnlinePlayer(player));
    if (canControlLife) {
        const menuBtn = document.createElement("button");
        menuBtn.type = "button";
        menuBtn.className = "life-menu-btn";
        menuBtn.title = "Life card options";
        menuBtn.setAttribute("aria-label", "Life card options");
        menuBtn.innerHTML = "<span></span><span></span><span></span>";
        menuBtn.addEventListener("click", (event) => {
            // Don't let the click bubble to the life area (which toggles its
            // expanded view).
            event.stopPropagation();
            event.preventDefault();
            const open = document.getElementById("lifeMenuDropdown");
            if (open) { open.remove(); return; }   // toggle closed if already open
            openLifeMenu(menuBtn, player);
        });
        lifeArea.appendChild(menuBtn);
    }

    // The container itself collapses to ~0 height because every child is
    // position:absolute — grow it to match the pile so the whole stack
    // (not just pixels directly on a card) is a valid drop target. It's
    // fine for this to extend past the fixed grid row and go off-screen.
    const zoneHeight = player.life.length > 0
        ? LIFE_CARD_TOP_BASE + (player.life.length - 1) * LIFE_CARD_STEP + LIFE_CARD_HEIGHT
        : LIFE_CARD_HEIGHT;
    lifeArea.style.setProperty("min-height", `${zoneHeight}px`, "important");

    setupCardPreview();
}

// A compact "life heart" that stands in for the online opponent's life pile: a
// heart with their current life count. Tapping it opens a popup that reveals the
// pile (face-down backs, plus any card they've flipped/revealed).
function renderOpponentLifeHeart(player, lifeArea, playerKey) {
    const count = player.life.length;

    const heart = document.createElement("button");
    heart.type = "button";
    heart.className = "opp-life-heart";
    heart.title = `Opponent life: ${count} — tap to view`;
    heart.setAttribute("aria-label", `Opponent life ${count}, tap to view`);
    heart.innerHTML =
        `<svg class="olh-icon" viewBox="0 0 24 24" aria-hidden="true">` +
        `<path d="M12 21s-7.5-4.9-10-9.4C.3 8.3 1.8 4.9 5 4.4c2-.3 3.7.8 4.6 2.3C10.3 5.2 12 4.1 14 4.4c3.2.5 4.7 3.9 3 7.2C19.5 16.1 12 21 12 21z"/></svg>` +
        `<span class="olh-count">${count}</span>`;
    heart.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        openOpponentLifePopup(player, playerKey);
    });

    lifeArea.appendChild(heart);
}

// Popup that shows the online opponent's life pile without giving them a
// board-sized column: a row of their life cards (backs, or the face when a card
// has been flipped/revealed to everyone) plus the total.
function openOpponentLifePopup(player, playerKey) {
    document.getElementById("oppLifePopup")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "oppLifePopup";
    overlay.className = "opp-life-popup-overlay";
    overlay.addEventListener("click", () => overlay.remove());

    const panel = document.createElement("div");
    panel.className = "opp-life-popup";
    panel.addEventListener("click", (e) => e.stopPropagation());

    const heading = document.createElement("h3");
    heading.textContent = `Opponent Life — ${player.life.length}`;
    panel.appendChild(heading);

    const row = document.createElement("div");
    row.className = "opp-life-popup-cards";
    if (!player.life.length) {
        const empty = document.createElement("p");
        empty.className = "opp-life-popup-empty";
        empty.textContent = "No life cards remaining.";
        row.appendChild(empty);
    } else {
        player.life.forEach((lifeCard, index) => {
            const img = document.createElement("img");
            const showFace = lifeCard?.faceUp || lifeCard?.peeked;
            img.src = showFace ? cardArtSrc(lifeCard) : cardBackImage;
            img.alt = showFace && lifeCard?.name ? lifeCard.name : `Life card ${index + 1}`;
            row.appendChild(img);
        });
    }
    panel.appendChild(row);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "opp-life-popup-close";
    close.textContent = "Close";
    close.addEventListener("click", () => overlay.remove());
    panel.appendChild(close);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
}

// YOUR life pile as a heart on the mobile board. Same heart as the opponent's,
// but tapping it opens a MANAGEMENT popup (view every card, send a specific one
// to top/bottom of deck, hand, or trash) since it's a pile you control.
function renderMyLifeHeart(player, lifeArea, playerKey) {
    const count = player.life.length;
    const heart = document.createElement("button");
    heart.type = "button";
    heart.className = "opp-life-heart my-life-heart";
    heart.title = `Your life: ${count} — tap to manage`;
    heart.setAttribute("aria-label", `Your life ${count}, tap to manage`);
    heart.innerHTML =
        `<svg class="olh-icon" viewBox="0 0 24 24" aria-hidden="true">` +
        `<path d="M12 21s-7.5-4.9-10-9.4C.3 8.3 1.8 4.9 5 4.4c2-.3 3.7.8 4.6 2.3C10.3 5.2 12 4.1 14 4.4c3.2.5 4.7 3.9 3 7.2C19.5 16.1 12 21 12 21z"/></svg>` +
        `<span class="olh-count">${count}</span>`;
    heart.addEventListener("click", (event) => {
        event.stopPropagation();
        event.preventDefault();
        openMyLifePopup(player, playerKey);
    });
    lifeArea.appendChild(heart);
}

// A confirm sheet before moving a card to the TOP or BOTTOM of the deck. These
// are easy to fat-finger on mobile and burying a card on the bottom is a big
// deal, so ask first. `position` is "top" or "bottom".
function confirmDeckMove(position, cardName, onConfirm, pileLabel = "deck") {
    document.getElementById("deckMoveConfirm")?.remove();
    const where = position === "top" ? "TOP" : "BOTTOM";

    const overlay = document.createElement("div");
    overlay.id = "deckMoveConfirm";
    overlay.className = "confirm-overlay";
    // Bind the tap-outside-to-close on the NEXT tick, otherwise the very tap that
    // opened this dialog (from the menu button) lands on the freshly-inserted
    // full-screen overlay and closes it instantly - which looked like "no
    // confirmation ever appears".
    setTimeout(() => overlay.addEventListener("click", () => overlay.remove()), 0);

    const panel = document.createElement("div");
    panel.className = "confirm-panel";
    panel.addEventListener("click", (e) => e.stopPropagation());

    const msg = document.createElement("p");
    msg.className = "confirm-msg";
    msg.innerHTML = sanitizeLogHtml(`Put <strong>${cardName || "this card"}</strong> on the <strong>${where}</strong> of your deck?`);
    panel.appendChild(msg);

    const row = document.createElement("div");
    row.className = "confirm-actions";
    const no = document.createElement("button");
    no.type = "button"; no.className = "confirm-no"; no.textContent = "Cancel";
    no.addEventListener("click", () => overlay.remove());
    const yes = document.createElement("button");
    yes.type = "button"; yes.className = "confirm-yes"; yes.textContent = `Yes, ${where.toLowerCase()}`;
    yes.addEventListener("click", () => {
        overlay.remove();
        onConfirm();
        // The move happens HERE, after the menu that opened this sheet has already
        // pushed the board - so push again, or the opponent didn't see the card go
        // to the top/bottom of the deck until your next action.
        window.scheduleOnlineBoardSync?.();
    });
    row.appendChild(no);
    row.appendChild(yes);
    panel.appendChild(row);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
}
// Exposed so the drag/drop system (manual-play.js) can confirm deck drops too.
window.confirmDeckMove = confirmDeckMove;

// The per-card action list for a life card — mirrors the desktop right-click
// life-card menu so mobile has the same top/bottom-deck / hand / trash options.
function lifeCardActionList(player, lifeCard) {
    const takeLifeCard = () => {
        const index = player.life.findIndex(c => c && c.instanceId === lifeCard.instanceId);
        if (index === -1) return null;
        return player.life.splice(index, 1)[0];
    };
    return [
        { label: lifeCard?.faceUp ? "🙈 Hide (from both)" : "👁 Flip face-up (both see)", action: () => {
            lifeCard.faceUp = !lifeCard.faceUp;
            renderLifeCards();
            window.addGameLog?.(`Life card ${lifeCard.faceUp ? "revealed" : "hidden"}`);
            window.scheduleOnlineBoardSync?.();
        } },
        { label: lifeCard?.peeked ? "🔒 Stop peeking" : "🔎 Peek (only you)", action: () => {
            lifeCard.peeked = !lifeCard.peeked;
            renderLifeCards();
        } },
        { label: "⬆ Send to Top of Deck", action: () => confirmDeckMove("top", lifeCard?.name, () => {
            const taken = takeLifeCard(); if (!taken) return;
            player.deck.push(taken);
            renderLifeCards(); window.renderDecks?.();
            window.addGameLog?.(`Card sent to top of deck`); window.scheduleOnlineBoardSync?.();
        }) },
        { label: "⬇ Send to Bottom of Deck", action: () => confirmDeckMove("bottom", lifeCard?.name, () => {
            const taken = takeLifeCard(); if (!taken) return;
            player.deck.unshift(taken);
            renderLifeCards(); window.renderDecks?.();
            window.addGameLog?.(`Card sent to bottom of deck`); window.scheduleOnlineBoardSync?.();
        }) },
        { label: "✋ Send to Hand", action: () => {
            const taken = takeLifeCard(); if (!taken) return;
            clearFromLifeHighlights(player);
            taken.fromLife = true;
            player.hand.push(taken);
            renderLifeCards(); window.renderHands?.();
            window.addGameLog?.(`Life card added to hand`); window.scheduleOnlineBoardSync?.();
        } },
        { label: "🗑 Send to Trash", action: () => {
            const taken = takeLifeCard(); if (!taken) return;
            if (!player.trash) player.trash = [];
            player.trash.push(taken);
            renderLifeCards(); window.renderTrash?.();
            window.addGameLog?.(`Life card sent to trash`); window.scheduleOnlineBoardSync?.();
        } }
    ];
}

// Management popup for YOUR life pile (mobile). Shows every card top→bottom; tap
// a card to choose where it goes (top/bottom of deck, hand, trash) or flip/peek.
function openMyLifePopup(player, playerKey) {
    document.getElementById("myLifePopup")?.remove();

    const overlay = document.createElement("div");
    overlay.id = "myLifePopup";
    overlay.className = "opp-life-popup-overlay";
    overlay.addEventListener("click", () => overlay.remove());

    const panel = document.createElement("div");
    panel.className = "opp-life-popup my-life-popup";
    panel.addEventListener("click", (e) => e.stopPropagation());

    const heading = document.createElement("h3");
    heading.textContent = `Your Life — ${player.life.length}`;
    panel.appendChild(heading);

    const hint = document.createElement("p");
    hint.className = "my-life-hint";
    hint.textContent = "Tap a card to move it (top is drawn first).";
    panel.appendChild(hint);

    const row = document.createElement("div");
    row.className = "opp-life-popup-cards";

    if (!player.life.length) {
        const empty = document.createElement("p");
        empty.className = "opp-life-popup-empty";
        empty.textContent = "No life cards remaining.";
        row.appendChild(empty);
    } else {
        // Top of the pile = end of the array in this codebase, so show reversed
        // with the top card first and labelled.
        player.life.forEach((lifeCard, i) => {
            const cell = document.createElement("div");
            cell.className = "mlp-card";

            const img = document.createElement("img");
            const showFace = lifeCard?.faceUp || lifeCard?.peeked;
            img.src = showFace ? cardArtSrc(lifeCard) : cardBackImage;
            img.alt = showFace && lifeCard?.name ? lifeCard.name : `Life card ${i + 1}`;
            cell.appendChild(img);

            const pos = document.createElement("span");
            pos.className = "mlp-pos";
            pos.textContent = i === player.life.length - 1 ? "TOP" : (i === 0 ? "BOTTOM" : `#${player.life.length - i}`);
            cell.appendChild(pos);

            cell.addEventListener("click", (e) => {
                e.stopPropagation();
                panel.querySelectorAll(".mlp-actions").forEach(m => m.remove());
                const menu = document.createElement("div");
                menu.className = "mlp-actions";
                lifeCardActionList(player, lifeCard).forEach(opt => {
                    const b = document.createElement("button");
                    b.type = "button";
                    b.textContent = opt.label;
                    b.addEventListener("click", (ev) => {
                        ev.stopPropagation();
                        // Close this popup BEFORE running the action. A deck move
                        // opens a confirm sheet, and re-opening this popup on top
                        // of it hid the confirm (looked like "no confirmation").
                        overlay.remove();
                        opt.action();
                    });
                    menu.appendChild(b);
                });
                cell.appendChild(menu);
            });

            row.appendChild(cell);
        });
    }
    panel.appendChild(row);

    const close = document.createElement("button");
    close.type = "button";
    close.className = "opp-life-popup-close";
    close.textContent = "Close";
    close.addEventListener("click", () => overlay.remove());
    panel.appendChild(close);

    overlay.appendChild(panel);
    document.body.appendChild(overlay);
}

// =========================
// Leader Rendering
// =========================

function renderLeaders() {
    if (deferRenderDuringDrag()) return;
    renderLeader(gameState.player1, "player1LeaderArea");
    renderLeader(gameState.player2, "player2LeaderArea");
    window.manualPlay?.reapplyAnnotations?.();
}

function renderLeader(player, areaId) {
    const leaderArea = document.getElementById(areaId);

    if (!leaderArea) return;

    leaderArea.innerHTML = "";
    leaderArea.classList.remove("don-attach-target");
    leaderArea.onclick = null;

    // No leader yet (e.g. a spectator's empty board before the first public
    // state update, or a side that hasn't been dealt): nothing to draw.
    if (!player.leader) return;

    if (!player.leader.state) {
        player.leader.state = "active";
    }

    const playerKey = player === gameState.player1 ? "player1" : "player2";
    const renderKey = getBoardCardRenderKey(playerKey, "leader");

    const img = document.createElement("img");

    img.src = cardArtSrc(player.leader);
    img.alt = player.leader.name;
    img.className = "leader-card-img board-leader-card";

    img.setAttribute("data-card-image", cardArtSrc(player.leader));
    img.setAttribute("data-player", playerKey);
    img.setAttribute("data-board-card-type", "leader");

    const leaderState = player.leader.state || "active";

    img.dataset.cardState = leaderState;

    if (leaderState === "rested") {
        img.classList.add("board-card-rested");
    }

    // Both one-shot animation classes are consumed on read, so grab them once and
    // give the same ones to the twin (Dual Leader) so both faces animate together.
    const playAnimation = takeCardAnimationClass(player.leader);
    const stateAnimation = getBoardStateAnimationClass(player.leader, renderKey);
    applyCardAnimationClass(img, playAnimation);
    applyCardAnimationClass(img, stateAnimation);

    leaderArea.classList.toggle("don-attach-target", isDonAttachmentTarget(playerKey, player.leader));
    leaderArea.onclick = async (event) => {
        if (selectedDonAttachment) {
            event.stopPropagation();
            await attachSelectedDonToBoardCard(playerKey, player.leader);
            return;
        }
    };

    leaderArea.appendChild(img);

    // Dual Leader: the second leader is a LINKED TWIN of the stats leader, not a
    // second body. It is drawn from the same state (rested/active, attached DON!!)
    // and carries the same board-leader-card class + data attributes, so every
    // leader interaction (select, rest, attack, attach DON!!) resolves to the one
    // real leader in gameState - "rest one, rest both; DON!! on one, DON!! on both".
    // It is appended AFTER the real leader so first-match lookups
    // (querySelector(".board-leader-card[data-player=…]")) still find the real one.
    const twin = player.leader2;
    leaderArea.classList.toggle("has-leader-twin", Boolean(twin));
    if (twin) {
        const twinImg = document.createElement("img");
        twinImg.src = cardArtSrc(twin);
        twinImg.alt = twin.name;
        twinImg.className = "leader-card-img board-leader-card leader-twin-img";
        twinImg.setAttribute("data-card-image", cardArtSrc(twin));
        twinImg.setAttribute("data-player", playerKey);
        twinImg.setAttribute("data-board-card-type", "leader");
        twinImg.dataset.cardState = leaderState;
        if (leaderState === "rested") twinImg.classList.add("board-card-rested");
        applyCardAnimationClass(twinImg, playAnimation);
        applyCardAnimationClass(twinImg, stateAnimation);
        leaderArea.appendChild(twinImg);
    }

    renderKeywordTags(player.leader, leaderArea);
    // One shared attached-DON!! count for the pair (it is one leader), drawn once
    // under the pair rather than duplicated per face.
    renderAttachedDonBadge(player.leader, leaderArea);

    setupCardPreview();
    setupBoardLeaderSelection();
    setupBoardContextMenus();
}

// =========================
// Character Rendering
// =========================

function renderCharacters() {
    if (deferRenderDuringDrag()) return;
    renderPlayerCharacters(gameState.player1, "player1");
    renderPlayerCharacters(gameState.player2, "player2");
    window.manualPlay?.reapplyAnnotations?.();
}

function renderPlayerCharacters(player, playerKey) {
    const slots = document.querySelectorAll(`.character-slot[data-player="${playerKey}"]`);

    slots.forEach((slot, index) => {
        slot.innerHTML = "";
        slot.classList.remove("don-attach-target");
        slot.onclick = null;

        const card = player.characters[index];

        if (!card) {
            slot.dataset.state = "empty";
            slot.classList.remove("occupied-slot");
            renderedBoardCardStates.delete(getBoardCardRenderKey(playerKey, "character", index));
            return;
        }

        const renderKey = getBoardCardRenderKey(playerKey, "character", index);
        slot.dataset.state = "occupied";
        slot.classList.add("occupied-slot");
        slot.classList.toggle("don-attach-target", isDonAttachmentTarget(playerKey, card));
         slot.onclick = async (event) => {
            if (selectedDonAttachment) {
                event.stopPropagation();
                await attachSelectedDonToBoardCard(playerKey, card);
                return;
            }
        };

        const img = document.createElement("img");

        img.src = cardArtSrc(card);
        img.alt = card.name;
        img.className = "board-card-img board-character-card";
        markHighlightTarget(img, card, player);

        img.setAttribute("data-card-image", cardArtSrc(card));
        img.setAttribute("data-player", playerKey);
        img.setAttribute("data-character-slot", index);

        const cardState = card.state || "active";

        img.dataset.cardState = cardState;

        if (cardState === "rested") {
            img.classList.add("board-card-rested");
        }

        applyCardAnimationClass(img, takeCardAnimationClass(card));
        applyCardAnimationClass(img, getBoardStateAnimationClass(card, renderKey));

        slot.appendChild(img);
        renderKeywordTags(card, slot);
        renderAttachedDonBadge(card, slot);
    });

    setupCardPreview();
    setupBoardCharacterSelection();
    setupBoardContextMenus();
}

function isDonAttachmentTarget(playerKey, card) {
    const player = gameState?.[playerKey];

    return Boolean(
        selectedDonAttachment &&
        selectedDonAttachment.playerKey === playerKey &&
        canAttachDonToBoardCard(player, card)
    );
}

// =========================
// Stage Rendering
// =========================

function renderStages() {
    if (deferRenderDuringDrag()) return;
    renderPlayerStage(gameState.player1, "player1StageArea");
    renderPlayerStage(gameState.player2, "player2StageArea");
    window.manualPlay?.reapplyAnnotations?.();
}

function getVisibleKeywords(card) {
    const boardOwner = typeof getPlayerForBoardCard === "function"
        ? getPlayerForBoardCard(card)
        : null;
    const keywords = [
        ...(Array.isArray(card?.keywords) ? card.keywords : []),
        ...(Array.isArray(card?.temporaryKeywords) ? card.temporaryKeywords : []),
        ...(Array.isArray(card?.battleKeywords) ? card.battleKeywords : []),
        ...(Array.isArray(card?.effects)
            ? card.effects
                .filter(effect => window.CustomEffectV2Engine?.isV2Effect?.(effect))
                .filter(effect => window.CustomEffectV2Engine?.getEventType?.(effect) === "static")
                .filter(effect => !window.CustomEffectV2Engine?.canUseEffect || window.CustomEffectV2Engine.canUseEffect(boardOwner, card, effect).ok)
                .flatMap(effect => effect.actions || [])
                .filter(action => action.type === "giveKeyword" && (!action.target || action.target === "thisCard"))
                .filter(action => {
                    const conditions = Array.isArray(action.conditions) ? action.conditions : [];
                    return conditions.every(condition => window.CustomEffectV2Engine?.conditionMet?.(boardOwner, card, condition) !== false);
                })
                .map(action => action.keyword)
            : [])
    ];
    const wanted = ["Blocker", "Rush", "Rush:Characters", "Double Attack", "Banish", "Unblockable"];
    const seen = new Set();

    return keywords
        .map(keyword => String(keyword || "").trim())
        .filter(Boolean)
        .map(keyword => {
            const normalized = keyword.toLowerCase().replace(/[^a-z0-9]+/g, "");
            const match = wanted.find(item => item.toLowerCase().replace(/[^a-z0-9]+/g, "") === normalized);
            return match || keyword;
        })
        .filter(keyword => {
            const key = keyword.toLowerCase().replace(/[^a-z0-9]+/g, "");
            if (!wanted.some(item => item.toLowerCase().replace(/[^a-z0-9]+/g, "") === key) || seen.has(key)) {
                return false;
            }

            seen.add(key);
            return true;
        });
}

function getVisibleStatusTags(card) {
    const statuses = [
        { field: "cannotAttackUntil", label: "No Attack" },
        { field: "cannotBlockUntil", label: "No Block" },
        { field: "cannotBecomeActiveUntil", label: "No Active" },
        { field: "cannotBeRestedUntil", label: "No Rest" },
        { field: "cannotBeKOdUntil", label: "No K.O." }
    ];

    return statuses
        .filter(status => isCardStatusActive(card?.[status.field], card))
        .map(status => status.label);
}

function isCardStatusActive(status, card) {
    if (!status) return false;

    const expiringPlayer = status.expiresAtPlayerKey
        ? gameState?.[status.expiresAtPlayerKey]
        : getPlayerForBoardCard(card);

    if (!expiringPlayer) return true;

    return Number(expiringPlayer.turns || 0) <= Number(status.expiresAtEndOfTurns ?? 0);
}

function renderKeywordTags(card, container) {
    const keywords = getVisibleKeywords(card);
    const statusTags = getVisibleStatusTags(card);
    const tags = [...keywords, ...statusTags];

    if (!container || tags.length === 0) return;

    const tagWrap = document.createElement("div");
    tagWrap.className = "keyword-tags";

    tags.forEach(keyword => {
        const tag = document.createElement("span");
        tag.className = `keyword-tag ${keyword.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")}`;
        tag.textContent = keyword === "Rush:Characters" ? "Rush:Character" : keyword;
        tagWrap.appendChild(tag);
    });

    container.appendChild(tagWrap);
}

function renderPlayerStage(player, stageAreaId) {
    const stageArea = document.getElementById(stageAreaId);

    if (!stageArea) return;

    stageArea.innerHTML = "";

    if (!player.stage) {
        stageArea.textContent = "";
        stageArea.dataset.state = "empty";
        renderedBoardCardStates.delete(getBoardCardRenderKey(
            player === gameState.player1 ? "player1" : "player2",
            "stage"
        ));
        return;
    }

    stageArea.dataset.state = "occupied";
    const playerKey = player === gameState.player1 ? "player1" : "player2";
    const renderKey = getBoardCardRenderKey(playerKey, "stage");

    const img = document.createElement("img");

    img.src = cardArtSrc(player.stage);
    img.alt = player.stage.name;
    img.className = "deck-card-img board-card-img board-stage-card";
    markHighlightTarget(img, player.stage, player);

    img.setAttribute("data-card-image", cardArtSrc(player.stage));
    img.setAttribute("data-player", playerKey);
    img.setAttribute("data-board-card-type", "stage");

    const stageState = player.stage.state || "active";

    img.dataset.cardState = stageState;

    if (stageState === "rested") {
        img.classList.add("board-card-rested");
    }

    applyCardAnimationClass(img, takeCardAnimationClass(player.stage));
    applyCardAnimationClass(img, getBoardStateAnimationClass(player.stage, renderKey));

    stageArea.classList.toggle("don-attach-target", isDonAttachmentTarget(playerKey, player.stage));
    stageArea.onclick = async (event) => {
        if (selectedDonAttachment) {
            event.stopPropagation();
            await attachSelectedDonToBoardCard(playerKey, player.stage);
            return;
        }
        
        // If card has attached DON, show detach button
        if (player.stage.attachedDon && player.stage.attachedDon > 0) {
            const detachButton = document.createElement("button");
            detachButton.textContent = `Detach ${player.stage.attachedDon} DON!!`;
            detachButton.className = "tool-btn secondary";
            detachButton.style.position = "fixed";
            detachButton.style.top = "50%";
            detachButton.style.left = "50%";
            detachButton.style.transform = "translate(-50%, -50%)";
            detachButton.style.zIndex = "10000";
            
            detachButton.onclick = () => {
                gameState[playerKey].don += player.stage.attachedDon;
                player.stage.attachedDon = 0;
                document.body.removeChild(detachButton);
                updateDonDisplay();
                renderStages();
                window.scheduleOnlineBoardSync?.();
                console.log("✓ Detached DON from stage");
            };
            
            document.body.appendChild(detachButton);
        }
    };

    stageArea.appendChild(img);
    renderKeywordTags(player.stage, stageArea);
    renderAttachedDonBadge(player.stage, stageArea);

    setupCardPreview();
    setupBoardStageSelection();
}

// ── Extra stage-like slots ───────────────────────────────
// Optional single-card slots that behave like the Stage: drop one card in, drag
// it out, rest it (double-click), and attach/detach DON!!. Each slot holds 0 or
// 1 card in player[slotKey] (a length-capped array so it reuses the generic
// extra-pile drag/drop + sync machinery). Toggled on/off in Settings.
const EXTRA_SLOT_KEYS = ["extraSlotA", "extraSlotB"];

function renderExtraSlots() {
    renderExtraSlot(gameState.player1, "player1", "extraSlotA", "player1ExtraSlotAArea");
    renderExtraSlot(gameState.player1, "player1", "extraSlotB", "player1ExtraSlotBArea");
    renderExtraSlot(gameState.player2, "player2", "extraSlotA", "player2ExtraSlotAArea");
    renderExtraSlot(gameState.player2, "player2", "extraSlotB", "player2ExtraSlotBArea");
}
window.renderExtraSlots = renderExtraSlots;

function renderExtraSlot(player, playerKey, slotKey, areaId) {
    const area = document.getElementById(areaId);
    if (!area || !player) return;

    if (!Array.isArray(player[slotKey])) player[slotKey] = [];
    const card = player[slotKey][0] || null;

    area.innerHTML = "";
    area.dataset.state = card ? "occupied" : "empty";

    if (!card) return;

    const img = document.createElement("img");
    img.src = cardArtSrc(card);
    img.alt = card.name || "Card";
    img.className = "deck-card-img board-card-img extra-slot-card";
    img.draggable = true;
    // Reuse the generic extra-pile drag path (data-card-source="extra").
    img.setAttribute("data-card-source", "extra");
    img.setAttribute("data-player", playerKey);
    img.setAttribute("data-pile", slotKey);
    img.setAttribute("data-card-image", cardArtSrc(card));

    const state = card.state || "active";
    img.dataset.cardState = state;
    if (state === "rested") img.classList.add("board-card-rested");

    // Double-click rests / restands the card, just like tapping the stage.
    img.addEventListener("dblclick", (event) => {
        event.preventDefault();
        event.stopPropagation();
        card.state = card.state === "rested" ? "active" : "rested";
        renderExtraSlots();
        window.scheduleOnlineBoardSync?.();
    });

    area.classList.toggle("don-attach-target", isDonAttachmentTarget(playerKey, card));
    area.onclick = async (event) => {
        if (selectedDonAttachment) {
            event.stopPropagation();
            await attachSelectedDonToBoardCard(playerKey, card);
            return;
        }
        if (card.attachedDon && card.attachedDon > 0) {
            const detachButton = document.createElement("button");
            detachButton.textContent = `Detach ${card.attachedDon} DON!!`;
            detachButton.className = "tool-btn secondary";
            detachButton.style.cssText = "position:fixed;top:50%;left:50%;transform:translate(-50%,-50%);z-index:10000";
            detachButton.onclick = () => {
                gameState[playerKey].don += card.attachedDon;
                card.attachedDon = 0;
                document.body.removeChild(detachButton);
                updateDonDisplay();
                renderExtraSlots();
                window.scheduleOnlineBoardSync?.();
            };
            document.body.appendChild(detachButton);
        }
    };

    area.appendChild(img);
    renderKeywordTags(card, area);
    renderAttachedDonBadge(card, area);
    setupCardPreview();
}

// =========================
// Trash Rendering
// =========================

function renderTrash() {
    renderPlayerTrash(gameState.player1, "player1TrashArea");
    renderPlayerTrash(gameState.player2, "player2TrashArea");
}

function renderPlayerTrash(player, trashAreaId) {
    const trashArea = document.getElementById(trashAreaId);

    if (!trashArea) return;

    trashArea.innerHTML = "";
    trashArea.classList.toggle("clickable-trash", player.trash.length > 0);
    trashArea.onclick = (event) => {
        if (player.trash.length === 0) return;
        // On mobile a tap opens the same multi-choice menu (its "Open trash"
        // item leads to the full viewer); desktop keeps opening the viewer
        // directly. The viewer has the per-card controls (send to hand / deck).
        if (document.documentElement.classList.contains("touch-device")) {
            showDeckContextMenu(
                { clientX: window.innerWidth / 2, clientY: window.innerHeight / 2 },
                player, "trash", "Trash"
            );
            return;
        }
        showDeckViewer(player, "trash", "Trash");
    };

    if (player.trash.length > 0) {
        const topCard = player.trash[player.trash.length - 1];

        const img = document.createElement("img");

        img.src = cardArtSrc(topCard);
        img.alt = topCard.name;
        img.className = "deck-card-img life-card-img board-card-img";
        markHighlightTarget(img, topCard, player);
        img.setAttribute("data-card-image", cardArtSrc(topCard));
        img.setAttribute("data-player", getPlayerKey(player));
        applyCardAnimationClass(img, takeCardAnimationClass(topCard));

        trashArea.appendChild(img);
    } else {
        trashArea.replaceChildren();
    }

    const count = document.createElement("div");

    count.className = "trash-count";
    count.textContent = player.trash.length;

    trashArea.appendChild(count);

    setupCardPreview();
}

function showTrashViewer(player) {
    removeTrashViewer();

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "trashViewerOverlay";

    const popup = document.createElement("div");
    popup.className = "look-top-popup trash-viewer-popup";

    const title = document.createElement("h2");
    title.textContent = `${player.name}'s Trash`;

    const description = document.createElement("p");
    description.textContent = player.trash.length > 0
        ? "Cards are shown from newest to oldest."
        : "Trash is empty.";

    const cardGrid = document.createElement("div");
    cardGrid.className = "look-top-card-grid trash-viewer-grid";

    [...player.trash].reverse().forEach((card, displayIndex) => {
        const cardFrame = document.createElement("div");
        cardFrame.className = "look-top-card-button trash-viewer-card";
        cardFrame.style.position = "relative";
        cardFrame.style.display = "flex";
        cardFrame.style.flexDirection = "column";
        cardFrame.style.backgroundColor = "#222";
        cardFrame.style.border = "1px solid #666";
        cardFrame.style.borderRadius = "4px";
        cardFrame.style.overflow = "visible";

        const img = document.createElement("img");
        img.src = cardArtSrc(card);
        img.alt = card.name;
        img.className = "look-top-card-img";
        img.setAttribute("data-card-image", cardArtSrc(card));
        img.style.width = "120px";
        img.style.height = "180px";
        img.style.objectFit = "cover";
        img.addEventListener("click", (event) => {
            event.stopPropagation();
            showSearchCardImagePopup(card);
        });

        const cardButtons = document.createElement("div");
        cardButtons.style.display = "flex";
        cardButtons.style.flexDirection = "column";
        cardButtons.style.gap = "4px";
        cardButtons.style.padding = "6px";
        cardButtons.style.backgroundColor = "#222";

        // Send to Hand button
        const handBtn = document.createElement("button");
        handBtn.textContent = "→ Hand";
        handBtn.style.padding = "6px 10px";
        handBtn.style.fontSize = "11px";
        handBtn.style.backgroundColor = "#FF9800";
        handBtn.style.color = "white";
        handBtn.style.border = "none";
        handBtn.style.borderRadius = "2px";
        handBtn.style.cursor = "pointer";
        handBtn.style.flex = "1";
        handBtn.onmouseover = () => handBtn.style.backgroundColor = "#F57C00";
        handBtn.onmouseout = () => handBtn.style.backgroundColor = "#FF9800";
        handBtn.onclick = () => {
            const currentIndex = player.trash.indexOf(card);
            if (currentIndex === -1) return;
            player.hand.push(card);
            player.trash.splice(currentIndex, 1);
            window.renderHands?.();
            window.renderTrash?.();
            removeTrashViewer();
            addGameLog(`Card moved to ${player.name}'s hand`);
        };
        cardButtons.appendChild(handBtn);

        // Send to Top Deck button
        const topBtn = document.createElement("button");
        topBtn.textContent = "↑ Top Deck";
        topBtn.style.padding = "6px 10px";
        topBtn.style.fontSize = "11px";
        topBtn.style.backgroundColor = "#2196F3";
        topBtn.style.color = "white";
        topBtn.style.border = "none";
        topBtn.style.borderRadius = "2px";
        topBtn.style.cursor = "pointer";
        topBtn.style.flex = "1";
        topBtn.onmouseover = () => topBtn.style.backgroundColor = "#1976D2";
        topBtn.onmouseout = () => topBtn.style.backgroundColor = "#2196F3";
        topBtn.onclick = () => {
            const currentIndex = player.trash.indexOf(card);
            if (currentIndex === -1) return;
            player.deck.push(card);
            player.trash.splice(currentIndex, 1);
            window.renderDecks?.();
            window.renderTrash?.();
            removeTrashViewer();
            addGameLog(`Card moved to top of ${player.name}'s deck`);
            window.scheduleOnlineBoardSync?.();
        };
        cardButtons.appendChild(topBtn);

        // Send to Bottom Deck button
        const bottomBtn = document.createElement("button");
        bottomBtn.textContent = "↓ Bottom Deck";
        bottomBtn.style.padding = "6px 10px";
        bottomBtn.style.fontSize = "11px";
        bottomBtn.style.backgroundColor = "#9C27B0";
        bottomBtn.style.color = "white";
        bottomBtn.style.border = "none";
        bottomBtn.style.borderRadius = "2px";
        bottomBtn.style.cursor = "pointer";
        bottomBtn.style.flex = "1";
        bottomBtn.onmouseover = () => bottomBtn.style.backgroundColor = "#7B1FA2";
        bottomBtn.onmouseout = () => bottomBtn.style.backgroundColor = "#9C27B0";
        bottomBtn.onclick = () => {
            const currentIndex = player.trash.indexOf(card);
            if (currentIndex === -1) return;
            player.deck.unshift(card);
            player.trash.splice(currentIndex, 1);
            window.renderDecks?.();
            window.renderTrash?.();
            removeTrashViewer();
            addGameLog(`Card moved to bottom of ${player.name}'s deck`);
            window.scheduleOnlineBoardSync?.();
        };
        cardButtons.appendChild(bottomBtn);

        cardFrame.appendChild(img);
        cardFrame.appendChild(cardButtons);
        cardGrid.appendChild(cardFrame);
    });

    const buttonRow = document.createElement("div");
    buttonRow.className = "look-top-buttons";

    const closeButton = document.createElement("button");
    closeButton.className = "look-top-action-button secondary";
    closeButton.textContent = "Close";
    closeButton.addEventListener("click", removeTrashViewer);

    buttonRow.appendChild(closeButton);

    popup.appendChild(title);
    popup.appendChild(description);
    popup.appendChild(cardGrid);
    popup.appendChild(buttonRow);

    overlay.appendChild(popup);
    document.body.appendChild(overlay);

    setupCardPreview();
}

function removeTrashViewer() {
    const oldOverlay = document.getElementById("trashViewerOverlay");

    if (oldOverlay) {
        oldOverlay.remove();
    }
}

// =========================
// Card Preview
// =========================

function setupCardPreview() {
    document.querySelectorAll("[data-card-image]").forEach(cardElement => {
        cardElement.onmouseenter = () => {
            if (selectedHandCard) return;

            const imageSrc = cardElement.getAttribute("data-card-image");

            showCardPreview(imageSrc);
        };

        cardElement.onmouseleave = () => {
            if (selectedHandCard) return;

            if (selectedBoardCard) {
                const selectedImage = selectedBoardCard.getAttribute("data-card-image");

                if (selectedImage) {
                    showCardPreview(selectedImage);
                    return;
                }
            }

            clearCardPreview();
        };
    });
}

// Right-click the empty space around the playmat to recolour it. The picker and
// the saving live in js/boardBackground.js (Settings shows the same picker).
const BOARD_BACKGROUND_TARGETS = "html, body, .self-page, .game-layout, .game-board, .extra-zones-column, .extra-zones-group";

function setupBoardBackground() {
    if (!window.ccBoardBg) return;
    document.documentElement.classList.add("cc-board-page");
    window.ccBoardBg.apply();
    document.addEventListener("contextmenu", (event) => {
        // Cards and zones handle their own right-click; only bare background here.
        if (event.defaultPrevented || !event.target?.matches?.(BOARD_BACKGROUND_TARGETS)) return;
        event.preventDefault();
        showBoardBackgroundMenu(event.clientX, event.clientY);
    });
}

function showBoardBackgroundMenu(x, y) {
    document.getElementById("boardBgMenu")?.remove();

    const menu = document.createElement("div");
    menu.id = "boardBgMenu";
    menu.className = "context-menu";
    menu.style.cssText =
        `position:fixed;top:${y}px;left:${x}px;z-index:10001;` +
        "min-width:180px;padding:6px;border:1px solid #555;border-radius:8px;" +
        "background:rgba(20,20,20,.98);box-shadow:0 12px 32px rgba(0,0,0,.55);" +
        "display:flex;flex-direction:column;gap:4px;";

    const item = document.createElement("button");
    item.textContent = "🎨 Change background color";
    item.style.cssText =
        "padding:8px 10px;border:0;border-radius:5px;background:transparent;color:#fff;" +
        "font-size:12px;font-weight:700;text-align:left;cursor:pointer;";
    item.onmouseenter = () => { item.style.background = "rgba(255,255,255,.12)"; };
    item.onmouseleave = () => { item.style.background = "transparent"; };
    item.onclick = (event) => {
        event.stopPropagation();
        menu.remove();
        window.ccBoardBg.openPopover(x, y);
    };
    menu.appendChild(item);
    document.body.appendChild(menu);

    const box = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(4, Math.min(x, window.innerWidth - box.width - 4))}px`;
    menu.style.top = `${Math.max(4, Math.min(y, window.innerHeight - box.height - 4))}px`;

    const close = () => menu.remove();
    setTimeout(() => {
        document.addEventListener("click", close, { once: true });
        document.addEventListener("contextmenu", close, { once: true });
    }, 0);
}

// Inspect-on-hover for the deck/peek viewers (Look at Top X, trash, etc). Those
// open as a full-screen overlay that covers the sidebar preview panel, so the
// normal hover preview can't be seen. This shows a big floating card above the
// overlay whenever you hover a card inside one of those viewers.
let deckViewerInspectWired = false;
function setupDeckViewerInspect() {
    if (deckViewerInspectWired) return;
    deckViewerInspectWired = true;

    const getPreview = () => {
        let el = document.getElementById("deckViewerInspect");
        if (!el) {
            el = document.createElement("img");
            el.id = "deckViewerInspect";
            el.alt = "";
            el.style.cssText = [
                "position:fixed", "top:50%", "transform:translateY(-50%)",
                "height:min(78vh,760px)", "width:auto", "border-radius:14px",
                "box-shadow:0 20px 60px rgba(0,0,0,.7)", "z-index:2147483000",
                "pointer-events:none", "display:none"
            ].join(";");
            document.body.appendChild(el);
        }
        return el;
    };

    // Find the card image the pointer is over inside any viewer overlay (deck /
    // peek / trash / pile viewer). Those viewers all live inside .look-top-overlay
    // and render each card as an <img> in a frame (a draggable div, a
    // .look-top-card-button, or a .trash-viewer-card).
    const viewerSrcFor = (target) => {
        if (!target.closest) return null;
        // Hoverable card name in the game log.
        const logCard = target.closest(".log-card[data-card-image]");
        if (logCard) return logCard.getAttribute("data-card-image");
        // Card inside a deck/peek/trash/pile viewer overlay.
        if (!target.closest(".look-top-overlay")) return null;
        if (target.tagName === "IMG") return target.currentSrc || target.src;
        const frame = target.closest(
            "div[draggable='true'], .look-top-card-button, .trash-viewer-card, .bottom-order-card-button"
        );
        const img = frame?.querySelector?.("img");
        return img ? (img.currentSrc || img.src) : null;
    };

    document.addEventListener("mouseover", (event) => {
        const src = viewerSrcFor(event.target);
        if (!src) return;
        const preview = getPreview();
        preview.src = src;
        // Show it on the side away from the pointer so it never sits under the
        // cursor or hides the card being inspected.
        const onLeftHalf = event.clientX < window.innerWidth / 2;
        preview.style.left = onLeftHalf ? "auto" : "24px";
        preview.style.right = onLeftHalf ? "24px" : "auto";
        preview.style.display = "block";
    });

    const hideInspect = () => {
        const preview = document.getElementById("deckViewerInspect");
        if (preview) preview.style.display = "none";
    };

    document.addEventListener("mouseout", (event) => {
        if (!viewerSrcFor(event.target)) return;
        hideInspect();
    });

    // Clicking a card action (send to bottom / trash / hand, reveal, etc.)
    // rebuilds or removes the hovered card, so `mouseout` never fires and the big
    // preview would get stuck on screen. Hide it on any pointer press.
    document.addEventListener("pointerdown", hideInspect, true);
    // Belt and braces: if the pointer moves onto anything that isn't a viewer
    // card while the preview is up, drop it too.
    document.addEventListener("mouseover", (event) => {
        if (!viewerSrcFor(event.target)) hideInspect();
    });
}

function showCardPreview(imageSrc) {
    const previewImage = document.getElementById("previewImage");
    const previewPlaceholder = document.getElementById("previewPlaceholder");

    if (!previewImage || !previewPlaceholder || !imageSrc) return;

    previewImage.src = imageSrc;
    previewImage.style.display = "block";
    previewPlaceholder.style.display = "none";

    // The side preview is small (tiny on a phone), so let a tap on it blow the
    // card up to a full-screen readable overlay.
    previewImage.style.cursor = "zoom-in";
    previewImage.onclick = () => showBigCardImage(previewImage.src);
}

// Full-screen readable card viewer - tap anywhere to close. Used on touch where
// the little side panel can't be read.
function showBigCardImage(src) {
    if (!src) return;
    let ov = document.getElementById("bigCardOverlay");
    if (!ov) {
        ov = document.createElement("div");
        ov.id = "bigCardOverlay";
        ov.style.cssText =
            "position:fixed;inset:0;z-index:2147483000;display:flex;align-items:center;" +
            "justify-content:center;background:rgba(0,0,0,.88);padding:10px;";
        const img = document.createElement("img");
        img.alt = "Card";
        img.style.cssText =
            "height:calc(100vh - 28px);max-height:calc(100vh - 28px);width:auto;" +
            "max-width:calc(100vw - 20px);object-fit:contain;border-radius:14px;" +
            "box-shadow:0 20px 60px rgba(0,0,0,.7);";
        ov.appendChild(img);
        ov.addEventListener("click", () => { ov.style.display = "none"; });
        document.body.appendChild(ov);
    }
    ov.querySelector("img").src = src;
    ov.style.display = "flex";
}
window.showBigCardImage = showBigCardImage;

// Big card preview pinned to the RIGHT side of the screen (past the mulligan
// box), shown while HOVERING a mulligan card. Non-blocking (pointer-events:none)
// and above the setup overlay so it reads clearly without covering the buttons.
function showMulliganSidePreview(src) {
    if (!src) return;
    let el = document.getElementById("mulliganSidePreview");
    if (!el) {
        el = document.createElement("img");
        el.id = "mulliganSidePreview";
        el.alt = "Card preview";
        el.style.cssText =
            "position:fixed;right:20px;top:50%;transform:translateY(-50%);" +
            "height:min(80vh,660px);width:auto;max-width:40vw;object-fit:contain;" +
            "border-radius:14px;box-shadow:0 20px 60px rgba(0,0,0,.7);" +
            "z-index:2147483001;pointer-events:none;";
        document.body.appendChild(el);
    }
    el.src = src;
    el.style.display = "block";
}
function hideMulliganSidePreview() {
    const el = document.getElementById("mulliganSidePreview");
    if (el) el.style.display = "none";
}
// Wire hover-to-preview (plus keep tap-to-zoom for touch) on a mulligan card img.
function attachMulliganCardPreview(img) {
    img.addEventListener("mouseenter", () => showMulliganSidePreview(img.src));
    img.addEventListener("mouseleave", hideMulliganSidePreview);
    img.addEventListener("click", (e) => { e.stopPropagation(); window.showBigCardImage?.(img.src); });
}

function clearCardPreview() {
    const previewImage = document.getElementById("previewImage");
    const previewPlaceholder = document.getElementById("previewPlaceholder");

    if (!previewImage || !previewPlaceholder) return;

    previewImage.src = "";
    previewImage.style.display = "none";
    previewPlaceholder.style.display = "block";
}

// =========================
// Hand Card Selection
// =========================

function setupHandCardSelection() {
    const previewImage = document.getElementById("previewImage");
    const previewPlaceholder = document.getElementById("previewPlaceholder");

    if (!previewImage || !previewPlaceholder) return;

    document.querySelectorAll(".hand-card.selectable-card[data-card-instance-id]").forEach(cardElement => {
        cardElement.onclick = () => {
            if (pendingTrashChoice) {
                handlePendingTrashChoice(
                    cardElement.getAttribute("data-player"),
                    cardElement.getAttribute("data-card-instance-id")
                );
                return;
            }

            if (gameState.currentPhase === "counterPhase") {
                if (!currentAttack) {
                    return;
                }
            } else if (pendingReplacePlay || pendingAttack || pendingBlock || currentAttack) {
                return;
            }

            const imageSrc = cardElement.getAttribute("data-card-image");
            const playerKey = cardElement.getAttribute("data-player");
            const cardInstanceId = cardElement.getAttribute("data-card-instance-id");

            if (selectedHandCard === cardElement) {
                clearHandSelection();
                return;
            }

            clearHandSelection();
            clearBoardSelection();

            pendingReplacePlay = null;
            clearReplaceTargets();

            selectedHandCard = cardElement;

            selectedHandCardData = playerKey && cardInstanceId
                ? {
                    playerKey,
                    cardInstanceId
                }
                : null;

            cardElement.classList.add("selected-card");

            showCardPreview(imageSrc);

            if (gameState.currentPhase === "counterPhase") {
                showSelectedCounterActions();
            } else {
                showSelectedCardActions();
            }
        };
    });
}

// Legacy on-card "Play" / "Counter" buttons from the old automatic rules engine.
// They depend on helpers (playCard, canPlayerAffordCard, ...) that no longer exist,
// so every hand-card click threw an error here. The manual board plays cards by
// drag and the right-click "Play Card" menu instead, so these stay switched off.
const LEGACY_CARD_ACTION_BUTTONS = false;

function showSelectedCardActions() {
    clearSelectedCardActions();

    if (!LEGACY_CARD_ACTION_BUTTONS) return;
    if (!selectedHandCard || !selectedHandCardData) return;

    const player = gameState[selectedHandCardData.playerKey];

    if (!player) return;

    const handIndex = findHandCardIndexByInstanceId(
        player,
        selectedHandCardData.cardInstanceId
    );

    if (handIndex === -1) return;

    const card = player.hand[handIndex];

    if (!card) return;

    const playButton = document.createElement("button");

    playButton.className = "card-action-button-on-card";
    playButton.textContent = "Play";

    const cardCost = getCardPlayCost(card, player);
    const canAfford = canPlayerAffordCard(player, card);
    const openSlotIndex = getFirstOpenCharacterSlotIndex(player);
    const canPlayNow = canPlayerPlayCards(player);
    const playLocked = typeof isCardTypePlayLocked === "function" && isCardTypePlayLocked(player, card.cardType);

    if (!canPlayNow) {
        playButton.disabled = true;

        if (gameState.currentPhase === "mulligan") {
            playButton.textContent = "Wait";
            playButton.title = "Cards cannot be played during the mulligan phase.";
        } else if (!gameState.currentPlayer) {
            playButton.textContent = "Wait";
            playButton.title = "Cards cannot be played before the first turn starts.";
        } else if (gameState.currentPlayer !== player) {
            playButton.textContent = "Not Turn";
            playButton.title = `It is currently ${gameState.currentPlayer.name}'s turn.`;
        } else {
            playButton.textContent = "Wait";
            playButton.title = "Cards cannot be played right now.";
        }
    } else if (playLocked) {
        playButton.disabled = true;
        playButton.textContent = "Locked";
        playButton.title = `${player.name} cannot play ${card.cardType} cards this turn.`;
    } else if (!canAfford) {
        playButton.disabled = true;
        playButton.textContent = `Need ${cardCost}`;
        playButton.title = `${player.name} does not have enough active DON!! to play this card.`;
    } else if (card.cardType === "character" && openSlotIndex === -1) {
        playButton.textContent = `Replace ${cardCost}`;
        playButton.title = `${player.name}'s board is full. Click to choose a character to replace.`;
    } else if (card.cardType === "stage") {
        playButton.textContent = `Stage ${cardCost}`;
        playButton.title = `Play ${card.name} to the stage area.`;
    } else if (card.cardType === "event") {
        playButton.textContent = `Event ${cardCost}`;
        playButton.title = `Play ${card.name}, then place it in trash.`;
    } else {
        playButton.textContent = `Play ${cardCost}`;
    }

    playButton.addEventListener("click", async (event) => {
        event.stopPropagation();

        if (playButton.disabled) return;

        if (!canPlayerPlayCards(player)) {
            addGameLog("Cards cannot be played right now.");
            return;
        }

        const latestHandIndex = findHandCardIndexByInstanceId(
            player,
            selectedHandCardData.cardInstanceId
        );

        if (latestHandIndex === -1) {
            addGameLog("Selected card could not be found.");
            return;
        }

        const currentCard = player.hand[latestHandIndex];

        if (!currentCard) {
            addGameLog("Selected card could not be found.");
            return;
        }

        const currentOpenSlotIndex = getFirstOpenCharacterSlotIndex(player);

        if (currentCard.cardType === "character" && currentOpenSlotIndex === -1) {
            enterReplaceMode(
                selectedHandCardData.playerKey,
                selectedHandCardData.cardInstanceId
            );
            return;
        }

        const result = playCard(player, latestHandIndex, ui);

        addGameLog(result.message);

        if (!result.success) return;

        clearHandSelection();
        clearReplaceTargets();

        pendingReplacePlay = null;

        await syncOnlineStateFromLocal();
    });

    selectedHandCard.appendChild(playButton);
}

function showSelectedCounterActions() {
    clearSelectedCardActions();

    if (!LEGACY_CARD_ACTION_BUTTONS) return;
    if (!selectedHandCard || !selectedHandCardData || !currentAttack) return;

    const player = gameState[selectedHandCardData.playerKey];

    if (!player) return;

    const handIndex = findHandCardIndexByInstanceId(
        player,
        selectedHandCardData.cardInstanceId
    );

    if (handIndex === -1) return;

    const card = player.hand[handIndex];

    if (!card) return;

    const defenderPlayerKey = currentAttack.defenderPlayerKey;
    const isDefender = selectedHandCardData.playerKey === defenderPlayerKey;
    const isOnlineOwnDefender = !isOnlineMatch ||
        (isDefender && selectedHandCardData.playerKey === getOwnOnlinePlayerKey());
    const counterValue = typeof getCounterPowerForUse === "function"
        ? getCounterPowerForUse(card, player)
        : getCardCounterValue(card, player);

    const counterButton = document.createElement("button");

    counterButton.className = "card-action-button-on-card";

    if (!isOnlineOwnDefender) {
        counterButton.disabled = true;
        counterButton.textContent = "Not Def.";
        counterButton.title = "Only the defending player can counter with their own hand.";
    } else if (!canCardBeUsedAsCounter(card, player)) {
        counterButton.disabled = true;
        counterButton.textContent = "No Counter";
        counterButton.title = `${card.name} has no counter value.`;
    } else {
        counterButton.textContent = counterValue > 0
            ? `Counter +${counterValue}`
            : "Counter";
        counterButton.title = `Use ${card.name} as counter.`;
    }

    counterButton.addEventListener("click", async (event) => {
        event.stopPropagation();

        if (counterButton.disabled) return;

        const latestHandIndex = findHandCardIndexByInstanceId(
            player,
            selectedHandCardData.cardInstanceId
        );

        if (latestHandIndex === -1) {
            addGameLog("Selected counter card could not be found.");
            return;
        }

        const result = useCounterFromHand(player, latestHandIndex, ui);

        addGameLog(result.message);

        if (!result.success) return;

        if (isOnlineMatch) {
            await syncOnlineStateFromLocal();
        }

        if (result.counterPower > 0) {
            applyCounterPowerToCurrentAttack(result.counterPower);

            addGameLog(
                `${player.name}'s attack target has +${currentAttack.targetPowerBonus} counter power this battle.`
            );
        }

        if (isOnlineMatch && onlinePublicState?.currentAttack) {
            await syncOnlineCurrentAttack({
                ...onlinePublicState.currentAttack,
                target: currentAttack.target,
                targetPowerBonus: currentAttack.targetPowerBonus || 0,
                counterPhaseStarted: true
            });
        }

        clearHandSelection();

        if (!isOnlineMatch) {
            await syncOnlineStateFromLocal();
        }
    });

    selectedHandCard.appendChild(counterButton);
}

function clearSelectedCardActions() {
    document.querySelectorAll(".card-action-button-on-card").forEach(button => {
        button.remove();
    });
}

// =========================
// Board Card Selection
// =========================

function setupBoardCharacterSelection() {
    document.querySelectorAll(".board-character-card").forEach(cardElement => {
        cardElement.onclick = async (event) => {
            event.stopPropagation();

            const playerKey = cardElement.getAttribute("data-player");
            const slotIndex = Number(cardElement.getAttribute("data-character-slot"));
            const player = gameState[playerKey];
            const card = player?.characters?.[slotIndex];

            if (pendingBoardChoice && await handleInlineBoardChoiceSelection({
                playerKey,
                cardType: "character",
                slotIndex
            })) {
                return;
            }

            if (pendingReplacePlay) {
                await handlePendingReplaceSlot(playerKey, slotIndex);
                return;
            }

            if (await attachSelectedDonToBoardCard(playerKey, card)) {
                return;
            }

            if (pendingBlock) {
                handleBlockerSelection(playerKey, slotIndex);
                return;
            }

            if (pendingReplacePlay || pendingAttack) {
                return;
            }

            if (!player) return;

            if (!card) return;

            if (selectedBoardCard === cardElement) {
                clearBoardSelection();
                return;
            }

            clearBoardSelection();
            clearHandSelection();

            selectedBoardCard = cardElement;
            selectedBoardCardData = {
                playerKey,
                cardType: "character",
                slotIndex
            };

            cardElement.classList.add("selected-board-card");

            showCardPreview(cardElement.getAttribute("data-card-image"));

            showSelectedBoardActions();
        };
    });
}

function setupBoardLeaderSelection() {
    document.querySelectorAll(".board-leader-card").forEach(leaderElement => {
        leaderElement.onclick = async (event) => {
            event.stopPropagation();

            const playerKey = leaderElement.getAttribute("data-player");

            if (pendingBoardChoice && await handleInlineBoardChoiceSelection({
                playerKey,
                cardType: "leader"
            })) {
                return;
            }

            if (pendingReplacePlay || pendingAttack) {
                return;
            }

            const player = gameState[playerKey];

            if (!player || !player.leader) return;

            if (await attachSelectedDonToBoardCard(playerKey, player.leader)) {
                return;
            }

            if (selectedBoardCard === leaderElement) {
                clearBoardSelection();
                return;
            }

            clearBoardSelection();
            clearHandSelection();

            selectedBoardCard = leaderElement;
            selectedBoardCardData = {
                playerKey,
                cardType: "leader"
            };

            leaderElement.classList.add("selected-board-card");

            showCardPreview(leaderElement.getAttribute("data-card-image"));

            showSelectedBoardActions();
        };
    });
}

function showSelectedBoardActions() {
    clearSelectedBoardActions();

    // Same legacy engine: its "Power" button needs helpers that no longer exist.
    if (!LEGACY_CARD_ACTION_BUTTONS) return;
    if (!selectedBoardCard || !selectedBoardCardData) return;

    const player = gameState[selectedBoardCardData.playerKey];
    const card = getSelectedBoardCardObject();

    if (!player || !card) return;

    const actionButtons = [];

    const inspectButton = document.createElement("button");

    inspectButton.className = "board-action-button-on-card inspect-board-card-button";
    inspectButton.textContent = "Inspect";
    inspectButton.title = `Inspect ${card.name}.`;
    inspectButton.addEventListener("click", (event) => {
        event.stopPropagation();
        showSearchCardImagePopup(card);
    });

    actionButtons.push(inspectButton);

    if (selectedBoardCardData.cardType === "leader" || selectedBoardCardData.cardType === "character") {
        const breakdownButton = document.createElement("button");

        breakdownButton.className = "board-action-button-on-card power-breakdown-button";
        breakdownButton.textContent = "Power";
        breakdownButton.title = "Show this card's power breakdown.";
        breakdownButton.addEventListener("click", (event) => {
            event.stopPropagation();
            showPowerBreakdown(card, player, selectedBoardCardData);
        });

        actionButtons.push(breakdownButton);
    }

    const buttonContainer = getBoardActionButtonContainer();

    if (!buttonContainer) return;

    actionButtons.forEach((button, index) => {
        button.style.bottom = `${8 + (index * 35)}px`;
        buttonContainer.appendChild(button);
    });
}

function canAttachDonToBoardCard(player, card) {
    if (!player || !card) {
        return false;
    }

    if (pendingAttack || currentAttack) {
        return false;
    }

    if (gameState.currentPhase !== "main") {
        return false;
    }

    if (gameState.currentPlayer !== player) {
        return false;
    }

    if (card.cardType !== "leader" && card.cardType !== "character") {
        return false;
    }

    return player.don > 0;
}

function createAttachDonButton(player, card) {
    const attachDonButton = document.createElement("button");

    attachDonButton.className = "board-action-button-on-card attach-don-button";
    attachDonButton.textContent = "Attach DON";
    attachDonButton.title = `Attach 1 active DON!! to ${card.name}.`;

    attachDonButton.addEventListener("click", async (event) => {
        event.stopPropagation();

        if (!canAttachDonToBoardCard(player, card)) {
            addGameLog(`${player.name} cannot attach DON!! right now.`);
            return;
        }

        const result = attachActiveDonToCard(player, card, ui);

        addGameLog(result.message);

        if (!result.success) return;

        if (refreshSelectedBoardCardElement()) {
            showSelectedBoardActions();
        } else {
            clearBoardSelection();
        }

        await syncOnlineStateFromLocal();
    });

    return attachDonButton;
}

function refreshSelectedBoardCardElement() {
    if (!selectedBoardCardData) {
        return false;
    }

    let cardElement = null;

    if (selectedBoardCardData.cardType === "leader") {
        cardElement = document.querySelector(
            `.board-leader-card[data-player="${selectedBoardCardData.playerKey}"]`
        );
    }

    if (selectedBoardCardData.cardType === "character") {
        cardElement = document.querySelector(
            `.board-character-card[data-player="${selectedBoardCardData.playerKey}"][data-character-slot="${selectedBoardCardData.slotIndex}"]`
        );
    }

    if (selectedBoardCardData.cardType === "stage") {
        cardElement = document.querySelector(
            `.board-stage-card[data-player="${selectedBoardCardData.playerKey}"]`
        );
    }

    if (!cardElement) {
        return false;
    }

    selectedBoardCard = cardElement;
    selectedBoardCard.classList.add("selected-board-card");

    return true;
}

// ── In-game art switcher ─────────────────────────────────────────────────────
// Swap which art a card shows DURING a match. The choice is saved per card
// number in the SAME place the deck builder stores alt-art picks, and the board
// is re-synced - so the opponent (and spectators) see the art you pick, exactly
// like sleeving a leader in a specific art in real life. Mainly for the leader,
// but works for any board card that has more than one art.
const ART_PREFS_KEY = "custom-cards-alt-art-prefs-v1";

function setCardArtIndex(card, idx) {
    const key = card?.cardNumber || card?.id;
    if (!key) return;
    try {
        const prefs = JSON.parse(localStorage.getItem(ART_PREFS_KEY) || "{}") || {};
        prefs[key] = idx;
        localStorage.setItem(ART_PREFS_KEY, JSON.stringify(prefs));
    } catch (_) {}
    // Reflect on the live instance too so this seat repaints instantly; the sync
    // reads the saved pref (see stripCardForSync) to tell the opponent.
    card.artIndex = idx;
}

let artPickerEl = null;
function closeArtPicker() {
    if (artPickerEl) { artPickerEl.remove(); artPickerEl = null; }
    document.removeEventListener("click", onArtPickerOutside, true);
    document.removeEventListener("keydown", onArtPickerKey, true);
}
function onArtPickerOutside(event) {
    if (artPickerEl && !artPickerEl.contains(event.target)) closeArtPicker();
}
function onArtPickerKey(event) { if (event.key === "Escape") closeArtPicker(); }

function openArtPicker(card, cardType, x, y) {
    const arts = cardArtListForGame(card);
    if (arts.length < 2) return;
    closeArtPicker();

    const current = Number.isInteger(card.artIndex) ? card.artIndex : altArtIndexForGame(card);

    const box = document.createElement("div");
    box.className = "art-picker";
    artPickerEl = box;

    const title = document.createElement("div");
    title.className = "art-picker-title";
    title.textContent = `${card.name || "Card"} — choose art`;
    box.appendChild(title);

    const grid = document.createElement("div");
    grid.className = "art-picker-grid";
    arts.forEach((src, i) => {
        const thumb = document.createElement("button");
        thumb.type = "button";
        thumb.className = "art-picker-thumb" + (i === current ? " active" : "");
        const img = document.createElement("img");
        img.src = src;
        img.alt = `Art ${i + 1}`;
        thumb.appendChild(img);
        thumb.addEventListener("click", (e) => {
            e.stopPropagation();
            setCardArtIndex(card, i);
            if (cardType === "leader") renderLeaders(); else renderCharacters();
            // renderLeaders() rebuilds the leader img but doesn't re-bind its
            // menu, so re-attach or a second long-press would do nothing.
            setupBoardContextMenus();
            window.scheduleOnlineBoardSync?.();
            addGameLog(`${card.name} art changed`);
            closeArtPicker();
        });
        grid.appendChild(thumb);
    });
    box.appendChild(grid);

    document.body.appendChild(box);

    // Position near the tap/click, clamped on screen.
    box.style.position = "fixed";
    box.style.zIndex = "10002";
    const bw = box.offsetWidth, bh = box.offsetHeight;
    let left = Math.min(x, window.innerWidth - bw - 8);
    let top = Math.min(y, window.innerHeight - bh - 8);
    box.style.left = `${Math.max(8, left)}px`;
    box.style.top = `${Math.max(8, top)}px`;

    setTimeout(() => {
        document.addEventListener("click", onArtPickerOutside, true);
        document.addEventListener("keydown", onArtPickerKey, true);
    }, 0);
}

function setupBoardContextMenus() {
    document.querySelectorAll(".board-leader-card, .board-character-card").forEach(cardElement => {
        cardElement.oncontextmenu = (event) => {
            event.preventDefault();
            event.stopPropagation();

            const playerKey = cardElement.getAttribute("data-player");
            const player = gameState[playerKey];
            const cardType = cardElement.classList.contains("board-leader-card") ? "leader" : "character";
            const slotIndex = Number(cardElement.getAttribute("data-character-slot"));
            const card = cardType === "leader"
                ? player?.leader
                : player?.characters?.[slotIndex];

            if (!player || !card) return;

            // Spectators only watch, and you can only restyle YOUR OWN cards.
            const canChangeArt = !isSpectator
                && (!isOnlineMatch || playerKey === getOwnOnlinePlayerKey())
                && cardArtListForGame(card).length > 1;
            const menuX = event.clientX;
            const menuY = event.clientY;

            // Create context menu
            const menu = document.createElement("div");
            menu.className = "context-menu";
            menu.style.position = "fixed";
            menu.style.top = event.clientY + "px";
            menu.style.left = event.clientX + "px";
            menu.style.zIndex = "10001";
            menu.style.backgroundColor = "rgba(30, 30, 30, 0.95)";
            menu.style.border = "1px solid #888";
            menu.style.borderRadius = "4px";
            menu.style.boxShadow = "0 4px 12px rgba(0, 0, 0, 0.5)";
            
            const options = [];

            // Swap the card's shown art (leader face / character alt). Opponent
            // sees your pick once the board re-syncs.
            if (canChangeArt) {
                options.push({
                    label: "Change Art",
                    action: () => openArtPicker(card, cardType, menuX, menuY)
                });
            }

            // For characters: add movement and trash options. A character that
            // leaves play must first return any attached DON!! to the active area,
            // otherwise the DON!! rode along with the card and vanished from play.
            if (cardType === "character") {
                // Find the card again when the choice is made (the board may have
                // re-rendered while the confirm was open) and EMPTY its slot rather
                // than splicing it out - splicing slid every character to its
                // right one slot over.
                const takeCharacter = () => {
                    const at = (player.characters || []).findIndex(c => c && c.instanceId === card.instanceId);
                    if (at === -1) return false;
                    detachDonToRested(player, card);
                    player.characters[at] = null;
                    return true;
                };
                options.push({
                    label: "Send to Bottom Deck",
                    action: () => confirmDeckMove("bottom", card.name, () => {
                        if (!takeCharacter()) return;
                        player.deck.unshift(card);
                        renderCharacters();
                        renderDecks();
                        addGameLog(`${card.name} sent to bottom of deck`);
                    })
                });
                options.push({
                    label: "Send to Top Deck",
                    action: () => confirmDeckMove("top", card.name, () => {
                        if (!takeCharacter()) return;
                        player.deck.push(card);
                        renderCharacters();
                        renderDecks();
                        addGameLog(`${card.name} sent to top of deck`);
                    })
                });
                options.push({
                    label: "Send to Trash",
                    action: () => {
                        if (!takeCharacter()) return;
                        (player.trash = player.trash || []).push(card);
                        renderCharacters();
                        renderTrash();
                        addGameLog(`${card.name} sent to trash`);
                    }
                });
                if (canGiveCards(player)) {
                    options.push({
                        label: "🎁 Give to Opponent…",
                        action: () => openGiveCardMenu(menuX, menuY, player, card, takeCharacter)
                    });
                }
            }
            
            // Both characters and leaders can detach DON
            options.push({
                label: "Detach All DON!!",
                action: () => {
                    if (card.attachedDon && card.attachedDon > 0) {
                        const detached = card.attachedDon;
                        gameState[playerKey].don += detached;
                        card.attachedDon = 0;
                        updateDonDisplay();
                        if (cardType === "leader") {
                            renderLeaders();
                        } else {
                            renderCharacters();
                        }
                        addGameLog(`Detached ${detached} DON!! from ${card.name}`);
                        window.scheduleOnlineBoardSync?.();
                    }
                }
            });
            
            // Render menu items
            options.forEach(opt => {
                const btn = document.createElement("div");
                btn.textContent = opt.label;
                btn.style.padding = "8px 16px";
                btn.style.cursor = "pointer";
                btn.style.color = "#fff";
                btn.style.borderBottom = "1px solid #555";
                btn.style.fontSize = "14px";
                btn.onmouseenter = () => btn.style.backgroundColor = "rgba(100, 150, 255, 0.3)";
                btn.onmouseleave = () => btn.style.backgroundColor = "transparent";
                btn.onclick = () => {
                    opt.action();
                    // These field actions (to deck / trash) move a card between
                    // zones, so push the new state to the opponent - previously
                    // only the acting player saw the change.
                    window.scheduleOnlineBoardSync?.();
                    document.body.removeChild(menu);
                };
                menu.appendChild(btn);
            });

            document.body.appendChild(menu);

            // Close menu when clicking elsewhere
            const closeMenu = () => {
                if (menu.parentNode) document.body.removeChild(menu);
                document.removeEventListener("click", closeMenu);
            };
            setTimeout(() => document.addEventListener("click", closeMenu), 0);
        };
    });
}

function setupHandGlide() {
    document.querySelectorAll(".hand").forEach(handElement => {
        handElement.onmousemove = (event) => {
            const cards = Array.from(
                handElement.querySelectorAll(".hand-card.selectable-card[data-card-image]")
            );

            if (cards.length === 0) {
                return;
            }

            let nearestCard = null;
            let nearestDistance = Number.POSITIVE_INFINITY;

            cards.forEach(cardElement => {
                const rect = cardElement.getBoundingClientRect();
                const centerX = rect.left + rect.width / 2;
                const centerY = rect.top + rect.height / 2;
                const distance = Math.abs(event.clientX - centerX) + Math.abs(event.clientY - centerY) * 0.35;

                if (distance < nearestDistance) {
                    nearestDistance = distance;
                    nearestCard = cardElement;
                }
            });

            cards.forEach(cardElement => {
                cardElement.classList.toggle("hand-card-glide", cardElement === nearestCard);
            });

            if (!selectedHandCard && !selectedBoardCard && nearestCard) {
                showCardPreview(nearestCard.getAttribute("data-card-image"));
            }
        };

        handElement.onmouseleave = () => {
            handElement
                .querySelectorAll(".hand-card-glide")
                .forEach(cardElement => cardElement.classList.remove("hand-card-glide"));

            if (!selectedHandCard && !selectedBoardCard) {
                clearCardPreview();
            }
        };
    });
}

function resolveBoardActionEffect(player, card, effect) {
    if (effect.actionId === "drawOneCard") {
        // Drawn inline rather than via phases.js's drawCard(), which is not
        // defined in this build and threw whenever this effect fired.
        if (!player.deck?.length) {
            return { success: false, message: `${player.name} could not draw a card.` };
        }

        player.hand.push(player.deck.pop());
        renderHands();
        renderDecks();

        return { success: true, message: `${player.name} drew 1 card.` };
    }

    if (effect.id === "DD01-015-activate-main-power") {
        if ((card.state || "active") === "rested") {
            return {
                success: false,
                message: `${card.name} is already rested.`
            };
        }

        card.state = "rested";
        renderCharacters();

        const message = chooseOwnBoardCard(player, card, {
            prompt: "Choose up to 1 Ayase Seiko or Okarun to give +3000 power for its next battle.",
            optional: true,
            includeLeader: true,
            filter: targetCard => {
                return CardEffects.hasCardName(targetCard, "Ayase Seiko") ||
                    CardEffects.hasCardName(targetCard, "Okarun");
            },
            onSelect: ({ card: targetCard }) => {
                addBattlePowerBonus(targetCard, Number(effect.powerModifier ?? 3000));
                renderLeaders();
                renderCharacters();
                addGameLog(`${card.name} gave ${targetCard.name} +3000 power for its next battle.`);
            },
            skipMessage: `${player.name} rested ${card.name} but did not choose a target.`,
            emptyMessage: `${card.name} found no Ayase Seiko or Okarun cards.`
        });

        renderCharacters();

        return {
            success: true,
            message
        };
    }

    if (
        effect.id === "EGG1-002-activate-main-copy" ||
        effect.id === "EGG1-006-activate-main-base-power" ||
        effect.id === "EGG1-008-activate-main-trash-power"
    ) {
        if (effect.id === "EGG1-002-activate-main-copy") {
            const copyChoices = getOpponentBoardChoices(player, {
                includeLeader: true,
                filter: targetCard => getCopyableEffects(targetCard).length > 0
            });

            if (copyChoices.length === 0) {
                return {
                    success: false,
                    message: `${card.name} found no opposing leader or character abilities to copy.`
                };
            }
        }

        if (effect.id === "EGG1-006-activate-main-base-power") {
            const ownEggmanCharacters = getOwnBoardChoices(player, {
                includeLeader: false,
                filter: targetCard => targetCard.cardType === "character" && hasTypeText(targetCard, "Eggman Empire")
            });
            const opponentCharacters = getOpponentCharacterChoices(player);

            if (ownEggmanCharacters.length === 0 || opponentCharacters.length === 0) {
                return {
                    success: false,
                    message: `${card.name} needs one of your Eggman Empire characters and one opposing character.`
                };
            }
        }

        if (effect.id === "EGG1-008-activate-main-trash-power") {
            const otherCharacters = getOwnBoardChoices(player, {
                includeLeader: false,
                filter: targetCard => targetCard.cardType === "character" && targetCard.instanceId !== card.instanceId
            });

            if (otherCharacters.length === 0) {
                return {
                    success: false,
                    message: `${card.name} needs another character to trash.`
                };
            }
        }
        const message = resolveEffectAction(player, card, effect, ui, {
            skipActivationPrompt: true
        });

        return {
            success: Boolean(message),
            message: message || `${card.name}'s effect is not implemented yet.`
        };
    }

    const message = resolveEffectAction(player, card, effect, ui, {
        skipActivationPrompt: true
    });

    if (message) {
        return {
            success: true,
            message
        };
    }

    return {
        success: false,
        message: `${card.name}'s effect is not implemented yet.`
    };
}

function clearSelectedBoardActions() {
    document.querySelectorAll(".board-action-button-on-card").forEach(button => {
        button.remove();
    });
}

// =========================
// Selection Clearing
// =========================

function clearHandSelection() {
    document.querySelectorAll(".selected-card").forEach(card => {
        card.classList.remove("selected-card");
    });

    selectedHandCard = null;
    selectedHandCardData = null;

    clearSelectedCardActions();

    clearCardPreview();
}

function clearBoardSelection() {
    document.querySelectorAll(".selected-board-card").forEach(card => {
        card.classList.remove("selected-board-card");
    });

    clearSelectedBoardActions();

    selectedBoardCard = null;
    selectedBoardCardData = null;

    clearCardPreview();
}

// =========================
// Replace Mode UI
// =========================

function clearReplaceTargets() {
    document.querySelectorAll(".character-slot.replace-target").forEach(slot => {
        slot.classList.remove("replace-target");
    });
}

function enterReplaceMode(playerKey, cardInstanceId) {
    const player = gameState[playerKey];

    if (!player) return;

    const handIndex = findHandCardIndexByInstanceId(player, cardInstanceId);
    const card = player.hand[handIndex];

    if (!card || handIndex === -1) return;

    pendingReplacePlay = {
        playerKey,
        cardInstanceId
    };

    clearReplaceTargets();

    document
        .querySelectorAll(`.character-slot[data-player="${playerKey}"]`)
        .forEach(slot => {
            const slotIndex = Number(slot.getAttribute("data-slot"));

            if (player.characters[slotIndex]) {
                slot.classList.add("replace-target");
            }
        });

    addGameLog(`${player.name}'s board is full. Choose a character to replace with ${card.name}.`);
}

function setupCharacterSlotInteractions() {
    document.querySelectorAll(".character-slot").forEach(slot => {
        if (slot.dataset.replaceListenerAttached === "true") {
            return;
        }

        slot.dataset.replaceListenerAttached = "true";

        slot.addEventListener("click", async () => {
            if (!pendingReplacePlay) return;

            const slotPlayerKey = slot.getAttribute("data-player");
            const slotIndex = Number(slot.getAttribute("data-slot"));

            await handlePendingReplaceSlot(slotPlayerKey, slotIndex);
        });
    });
}

async function handlePendingReplaceSlot(slotPlayerKey, slotIndex) {
    if (!pendingReplacePlay) return;

    if (slotPlayerKey !== pendingReplacePlay.playerKey) {
        addGameLog("You can only replace that player's own characters.");
        return;
    }

    const player = gameState[slotPlayerKey];

    if (!canPlayerPlayCards(player)) {
        addGameLog("Cards cannot be played right now.");
        return;
    }

    if (!player.characters[slotIndex]) {
        addGameLog("Choose an occupied character slot to replace.");
        return;
    }

    const handIndex = findHandCardIndexByInstanceId(
        player,
        pendingReplacePlay.cardInstanceId
    );

    if (handIndex === -1) {
        addGameLog("Selected card could not be found.");

        pendingReplacePlay = null;
        clearReplaceTargets();

        return;
    }

    const result = playCard(
        player,
        handIndex,
        ui,
        { targetSlotIndex: slotIndex }
    );

    addGameLog(result.message);

    if (!result.success) return;

    pendingReplacePlay = null;

    clearReplaceTargets();
    clearHandSelection();

    await syncOnlineStateFromLocal();
}

function setupBoardStageSelection() {
    document.querySelectorAll(".board-stage-card").forEach(stageElement => {
        stageElement.onclick = async (event) => {
            event.stopPropagation();

            const playerKey = stageElement.getAttribute("data-player");

            if (pendingBoardChoice && await handleInlineBoardChoiceSelection({
                playerKey,
                cardType: "stage"
            })) {
                return;
            }

            if (pendingReplacePlay || pendingAttack || selectedDonAttachment) {
                return;
            }

            const player = gameState[playerKey];

            if (!player || !player.stage) return;

            if (selectedBoardCard === stageElement) {
                clearBoardSelection();
                return;
            }

            clearBoardSelection();
            clearHandSelection();

            selectedBoardCard = stageElement;
            selectedBoardCardData = {
                playerKey,
                cardType: "stage"
            };

            stageElement.classList.add("selected-board-card");
            showCardPreview(stageElement.getAttribute("data-card-image"));
            showSelectedBoardActions();

            addGameLog(`${player.name} selected ${player.stage.name}.`);
        };
    });
}

// =========================
// Battle Controls UI
// =========================

// =========================
// Attack Flow UI
// =========================

function resolveWhenBlockingEffectsBeforeCounter(player, sourceCard, onComplete) {
    const v2Effects = sourceCard?.effects
        ?.filter(effect => window.CustomEffectV2Engine?.getEventType?.(effect) === "whenBlocking") ?? [];

    const promptNext = index => {
        const effect = v2Effects[index];

        if (!effect) {
            const oldOnBlockMessage = resolveOnBlockEffects(player, sourceCard, ui);

            if (oldOnBlockMessage) {
                addGameLog(oldOnBlockMessage);
            }

            if (typeof onComplete === "function") {
                onComplete();
            }

            return;
        }

        const canUse = window.CustomEffectV2Engine.canUseEffect(player, sourceCard, effect);

        if (!canUse.ok) {
            promptNext(index + 1);
            return;
        }

        const runEffect = () => {
            let completed = false;
            const finish = () => {
                if (completed) return;
                completed = true;
                promptNext(index + 1);
            };

            const result = window.CustomEffectV2Engine.runEffect({
                player,
                sourceCard,
                effect,
                gameState,
                ui,
                options: {
                    skipActivationPrompt: true,
                    onComplete: finish
                }
            });

            if (result.message) {
                addGameLog(result.message);
            }

            if (!result.pending) {
                finish();
            }
        };

        if (effect.optional) {
            chooseEffectActivation({
                player,
                sourceCard,
                effect,
                title: sourceCard.name,
                prompt: effect.generatedText || effect.text || effect.sourceText || "Activate this When Blocking effect?",
                activateText: "Activate",
                skipText: "Skip",
                onComplete: shouldActivate => {
                    if (!shouldActivate) {
                        addGameLog(`${player.name} skipped ${sourceCard.name}'s When Blocking effect.`);
                        promptNext(index + 1);
                        return;
                    }

                    runEffect();
                }
            });
            return;
        }

        runEffect();
    };

    promptNext(0);
}

function highlightTrashChoiceTargets(playerKey) {
    clearTrashChoiceTargets();

    document
        .querySelectorAll(`.hand-card.selectable-card[data-player="${playerKey}"]`)
        .forEach(cardElement => {
            cardElement.classList.add("trash-choice-card");
        });
}

function clearTrashChoiceTargets() {
    document.querySelectorAll(".trash-choice-card").forEach(cardElement => {
        cardElement.classList.remove("trash-choice-card");
    });
}

async function handlePendingTrashChoice(playerKey, cardInstanceId) {
    if (!pendingTrashChoice) return;

    if (playerKey !== pendingTrashChoice.playerKey) {
        addGameLog("Choose a card from the attacking player's hand.");
        return;
    }

    const player = gameState[playerKey];

    if (!player) return;

    const handIndex = findHandCardIndexByInstanceId(player, cardInstanceId);

    if (handIndex === -1) {
        addGameLog("Selected card could not be found.");
        return;
    }

    const trashedCard = player.hand.splice(handIndex, 1)[0];
    const onComplete = pendingTrashChoice.onComplete;
    const sourceCardName = pendingTrashChoice.sourceCardName;

    moveCardToTrash(player, trashedCard, ui);

    pendingTrashChoice = null;
    clearTrashChoiceTargets();
    clearHandSelection();

    ui.renderHands();
    ui.renderTrash();

    addGameLog(`${player.name} trashed ${trashedCard.name} for ${sourceCardName}'s When Attacking effect.`);

    if (typeof onComplete === "function") {
        onComplete();
    }

    ui.renderHands();

    await syncOnlineStateFromLocal();
}

async function resolveCurrentAttack() {
    // Game mechanics disabled - this function is now a stub
}

function clearCancelAttackButton() {
    document.querySelectorAll(".cancel-attack-button-on-card").forEach(button => {
        button.remove();
    });
}

function showCancelAttackButton(attackerData) {
    clearCancelAttackButton();

    const buttonContainer = getBoardActionButtonContainerFromData(attackerData);

    if (!buttonContainer) return;

    const cancelButton = document.createElement("button");

    cancelButton.className = "board-action-button-on-card cancel-attack-button-on-card";
    cancelButton.textContent = "Cancel Attack";

    cancelButton.addEventListener("click", (event) => {
        event.stopPropagation();

        cancelPendingAttack();
    });

    buttonContainer.appendChild(cancelButton);
}

function cancelPendingAttack() {
    if (!pendingAttack) return;

    const attackerPlayer = gameState[pendingAttack.attackerPlayerKey];
    const attackerCard = getBoardCardFromData(pendingAttack.attacker);
    const attackerData = { ...pendingAttack.attacker };

    setBoardCardActive(attackerData);

    addGameLog(`${attackerPlayer.name} cancelled the attack with ${attackerCard.name}.`);

    pendingAttack = null;
    currentAttack = null;

    clearAttackTargets();
    clearBattleControls();
    clearAttackArrow();
    clearCancelAttackButton();

    gameState.currentPhase = "main";
}

// =========================
// Look Top Cards UI
// =========================

function lookTopCardsAddToHand({
    player,
    sourceCard,
    cards,
    isSelectable,
    onComplete,
    revealSelected = true,
    descriptionText = null,
    maxSelect = 1
}) {
    removeLookTopOverlay();

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "lookTopOverlay";

    const popup = document.createElement("div");
    popup.className = "look-top-popup";

    const title = document.createElement("h2");
    title.textContent = sourceCard
        ? `${sourceCard.name}`
        : "Look at cards";

    const description = document.createElement("p");
    description.textContent = descriptionText ||
        `Choose up to 1 valid card to add to ${player.name}'s hand. The rest go to the bottom of the deck.`;

    const cardGrid = document.createElement("div");
    cardGrid.className = "look-top-card-grid";

    const maximumSelections = Math.max(1, Number(maxSelect || 1));
    const selectedIndexes = new Set();
    let selectedIndex = null;

    const completeLookTopSelection = async (selection) => {
        const selectedIndexes = Array.isArray(selection?.selectedIndexes)
            ? selection.selectedIndexes
            : selection?.selectedIndex !== null && selection?.selectedIndex !== undefined
                ? [selection.selectedIndex]
                : [];
        const selectedCards = selectedIndexes
            .map(index => cards[index])
            .filter(Boolean);
        const selectedCard = selectedCards[0] || null;

        if (typeof onComplete === "function") {
            onComplete(selection);
        }

        // Multiplayer search pools stay local/private; only explicitly revealed chosen cards go public.
        if (isOnlineMatch && player === gameState[getOwnOnlinePlayerKey()]) {
            if (revealSelected && selectedCards.length) {
                await publishOnlineReveal(selectedCards.filter(card => isSelectable(card)));
            }

            await syncOnlineStateFromLocal();
        }
    };

    const continueToBottomOrder = () => {
        const remainingCards = cards
            .map((card, index) => ({ card, index }))
            .filter(entry => !selectedIndexes.has(entry.index));

        if (remainingCards.length <= 1) {
            removeLookTopOverlay();

            completeLookTopSelection({
                selectedIndex,
                selectedIndexes: [...selectedIndexes],
                bottomOrder: remainingCards.map(entry => entry.index)
            });

            return;
        }

        renderBottomOrderStep({
            player,
            sourceCard,
            remainingCards,
            selectedIndex,
            selectedIndexes: [...selectedIndexes],
            onComplete: completeLookTopSelection
        });
    };

    const selectCard = (cardButton, index, validChoice) => {
        if (!validChoice) return;

        if (maximumSelections > 1) {
            if (selectedIndexes.has(index)) {
                selectedIndexes.delete(index);
            } else if (selectedIndexes.size < maximumSelections) {
                selectedIndexes.add(index);
            }

            selectedIndex = selectedIndexes.size ? [...selectedIndexes][0] : null;
        } else {
            selectedIndexes.clear();
            selectedIndexes.add(index);
            selectedIndex = index;
        }

        document.querySelectorAll(".look-top-card-button").forEach(button => {
            button.classList.remove("selected-look-card");
        });

        selectedIndexes.forEach(selected => {
            document.querySelectorAll(".look-top-card-button")[selected]?.classList.add("selected-look-card");
        });

        addButton.disabled = selectedIndexes.size < 1;
    };

    cards.forEach((card, index) => {
        const cardButton = document.createElement("button");
        cardButton.className = "look-top-card-button";

        const validChoice = isSelectable(card);

        if (!validChoice) {
            cardButton.classList.add("disabled-choice");
            cardButton.title = "This card is not a valid choice, but you can inspect it.";
        } else {
            cardButton.title = "Click to inspect. Use Select Card to add it.";
        }

        const img = document.createElement("img");
        img.src = cardArtSrc(card);
        img.alt = card.name;
        img.className = "look-top-card-img";

        const name = document.createElement("span");
        name.className = "look-top-card-name";
        name.textContent = card.name;

        cardButton.appendChild(img);
        cardButton.appendChild(name);

        cardButton.addEventListener("click", () => {
            selectCard(cardButton, index, validChoice);
            showSearchCardImagePopup(card, {
                canSelect: validChoice,
                onSelect: () => {
                    selectCard(cardButton, index, validChoice);
                    if (maximumSelections === 1) {
                        continueToBottomOrder();
                    }
                }
            });
        });

        cardGrid.appendChild(cardButton);
    });

    const buttonRow = document.createElement("div");
    buttonRow.className = "look-top-buttons";

    const addButton = document.createElement("button");
    addButton.className = "look-top-action-button";
    addButton.textContent = "Add Selected";
    addButton.disabled = true;

    const skipButton = document.createElement("button");
    skipButton.className = "look-top-action-button secondary";
    skipButton.textContent = "Add Nothing";

    addButton.addEventListener("click", () => {
        if (selectedIndexes.size < 1) return;

        continueToBottomOrder();
    });

    skipButton.addEventListener("click", () => {
        selectedIndex = null;
        selectedIndexes.clear();

        continueToBottomOrder();
    });

    buttonRow.appendChild(addButton);
    buttonRow.appendChild(skipButton);

    popup.appendChild(title);
    popup.appendChild(description);
    popup.appendChild(cardGrid);
    popup.appendChild(buttonRow);

    overlay.appendChild(popup);
    document.body.appendChild(overlay);
}

function showSearchCardImagePopup(card, options = {}) {
    if (!card?.image) return;

    removeSearchCardImagePopup();

    const overlay = document.createElement("div");
    overlay.className = "search-card-image-overlay";
    overlay.id = "searchCardImageOverlay";

    const popup = document.createElement("div");
    popup.className = "search-card-image-popup";

    const image = document.createElement("img");
    image.src = cardArtSrc(card);
    image.alt = card.name;
    image.className = "search-card-image-large";

    const name = document.createElement("h3");
    name.textContent = card.name;

    const buttons = document.createElement("div");
    buttons.className = "search-card-image-buttons";

    if (options.canSelect) {
        const selectButton = document.createElement("button");
        selectButton.className = "look-top-action-button";
        selectButton.textContent = "Select Card";
        selectButton.addEventListener("click", () => {
            if (typeof options.onSelect === "function") {
                options.onSelect();
            }

            removeSearchCardImagePopup();
        });

        buttons.appendChild(selectButton);
    }

    const closeButton = document.createElement("button");
    closeButton.className = "look-top-action-button secondary";
    closeButton.textContent = "Close";
    closeButton.addEventListener("click", removeSearchCardImagePopup);

    buttons.appendChild(closeButton);

    popup.appendChild(image);
    popup.appendChild(name);
    popup.appendChild(buttons);
    overlay.appendChild(popup);

    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) {
            removeSearchCardImagePopup();
        }
    });

    document.body.appendChild(overlay);
}

function removeSearchCardImagePopup() {
    const oldOverlay = document.getElementById("searchCardImageOverlay");

    if (oldOverlay) {
        oldOverlay.remove();
    }
}

function removeLookTopOverlay() {
    removeSearchCardImagePopup();

    const oldOverlay = document.getElementById("lookTopOverlay");

    if (oldOverlay) {
        oldOverlay.remove();
    }
}

// =========================
// Board Choice UI
// =========================

function showBoardCardChoice({
    player,
    sourceCard,
    prompt,
    choices,
    optional,
    onComplete
}) {
    removeBoardChoiceOverlay();

    if (choices.every(isInlineBoardChoice)) {
        showInlineBoardChoice({
            player,
            sourceCard,
            prompt,
            choices,
            optional,
            onComplete
        });
        return;
    }

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "boardChoiceOverlay";

    const popup = document.createElement("div");
    popup.className = "look-top-popup";

    const title = document.createElement("h2");
    title.textContent = sourceCard ? sourceCard.name : "Choose a card";

    const description = document.createElement("p");
    description.textContent = prompt || `Choose a card for ${player.name}.`;

    const cardGrid = document.createElement("div");
    cardGrid.className = "look-top-card-grid";

    let selectedChoice = null;

    const getFreshChoice = (choice) => {
        if (!choice) return null;

        const freshCard = getBoardCardFromData(choice);

        return freshCard
            ? { ...choice, card: freshCard }
            : choice;
    };

    choices.forEach(choice => {
        const cardButton = document.createElement("button");
        cardButton.className = "look-top-card-button";

        const img = document.createElement("img");
        img.src = cardArtSrc(choice.card);
        img.alt = choice.card.name;
        img.className = "look-top-card-img";

        const name = document.createElement("span");
        name.className = "look-top-card-name";
        name.textContent = choice.card.name;

        cardButton.appendChild(img);
        cardButton.appendChild(name);

        cardButton.addEventListener("click", () => {
            selectedChoice = choice;

            document.querySelectorAll("#boardChoiceOverlay .look-top-card-button").forEach(button => {
                button.classList.remove("selected-look-card");
            });

            cardButton.classList.add("selected-look-card");

            chooseButton.disabled = false;
        });

        cardGrid.appendChild(cardButton);
    });

    const buttonRow = document.createElement("div");
    buttonRow.className = "look-top-buttons";

    const chooseButton = document.createElement("button");
    chooseButton.className = "look-top-action-button";
    chooseButton.textContent = "Choose";
    chooseButton.disabled = true;

    const skipButton = document.createElement("button");
    skipButton.className = "look-top-action-button secondary";
    skipButton.textContent = "Skip";
    skipButton.disabled = !optional;

    chooseButton.addEventListener("click", async () => {
        if (!selectedChoice) return;

        removeBoardChoiceOverlay();

        if (typeof onComplete === "function") {
            await onComplete(getFreshChoice(selectedChoice));
        }

        await syncOnlineStateFromLocal();

        if (isOnlineMatch) {
            await syncOnlineAllPublicBoardsFromLocal();
        }
    });

    skipButton.addEventListener("click", async () => {
        removeBoardChoiceOverlay();

        if (typeof onComplete === "function") {
            await onComplete(null);
        }

        await syncOnlineStateFromLocal();

        if (isOnlineMatch) {
            await syncOnlineAllPublicBoardsFromLocal();
        }
    });

    buttonRow.appendChild(chooseButton);
    buttonRow.appendChild(skipButton);

    popup.appendChild(title);
    popup.appendChild(description);
    popup.appendChild(cardGrid);
    popup.appendChild(buttonRow);

    overlay.appendChild(popup);
    document.body.appendChild(overlay);
}

function renderBottomOrderStep({
    player,
    sourceCard,
    remainingCards,
    selectedIndex,
    selectedIndexes = [],
    onComplete
}) {
    const overlay = document.getElementById("lookTopOverlay");
    const popup = overlay?.querySelector(".look-top-popup");

    if (!overlay || !popup) return;

    popup.innerHTML = "";

    const title = document.createElement("h2");
    title.textContent = sourceCard
        ? `${sourceCard.name}`
        : "Order cards";

    const description = document.createElement("p");
    description.textContent = `Click the remaining cards in the order ${player.name} wants to place them on the bottom of the deck.`;

    const cardGrid = document.createElement("div");
    cardGrid.className = "look-top-card-grid";

    const selectedOrder = [];
    const doneButton = document.createElement("button");

    const updateDoneState = () => {
        doneButton.disabled = selectedOrder.length !== remainingCards.length;
    };

    remainingCards.forEach(entry => {
        const cardButton = document.createElement("button");
        cardButton.className = "look-top-card-button bottom-order-card-button";

        const orderBadge = document.createElement("span");
        orderBadge.className = "bottom-order-badge";

        const img = document.createElement("img");
        img.src = cardArtSrc(entry.card);
        img.alt = entry.card.name;
        img.className = "look-top-card-img";

        const name = document.createElement("span");
        name.className = "look-top-card-name";
        name.textContent = entry.card.name;

        cardButton.appendChild(orderBadge);
        cardButton.appendChild(img);
        cardButton.appendChild(name);

        cardButton.addEventListener("click", () => {
            if (selectedOrder.includes(entry.index)) return;

            selectedOrder.push(entry.index);
            orderBadge.textContent = selectedOrder.length;
            cardButton.classList.add("selected-look-card", "bottom-order-selected");
            updateDoneState();
        });

        cardGrid.appendChild(cardButton);
    });

    const buttonRow = document.createElement("div");
    buttonRow.className = "look-top-buttons";

    doneButton.className = "look-top-action-button";
    doneButton.textContent = "Place on Bottom";
    doneButton.disabled = true;

    const resetButton = document.createElement("button");
    resetButton.className = "look-top-action-button secondary";
    resetButton.textContent = "Reset Order";

    doneButton.addEventListener("click", () => {
        if (selectedOrder.length !== remainingCards.length) return;

        removeLookTopOverlay();

        if (typeof onComplete === "function") {
            onComplete({
                selectedIndex,
                selectedIndexes,
                bottomOrder: selectedOrder
            });
        }
    });

    resetButton.addEventListener("click", () => {
        selectedOrder.splice(0, selectedOrder.length);

        cardGrid.querySelectorAll(".bottom-order-card-button").forEach(cardButton => {
            cardButton.classList.remove("selected-look-card", "bottom-order-selected");
            const orderBadge = cardButton.querySelector(".bottom-order-badge");

            if (orderBadge) {
                orderBadge.textContent = "";
            }
        });

        updateDoneState();
    });

    buttonRow.appendChild(doneButton);
    buttonRow.appendChild(resetButton);

    popup.appendChild(title);
    popup.appendChild(description);
    popup.appendChild(cardGrid);
    popup.appendChild(buttonRow);
}

function removeBoardChoiceOverlay() {
    clearInlineBoardChoice();

    const oldOverlay = document.getElementById("boardChoiceOverlay");

    if (oldOverlay) {
        oldOverlay.remove();
    }
}

function isInlineBoardChoice(choice) {
    return choice &&
        choice.playerKey &&
        ["leader", "character", "stage"].includes(choice.cardType);
}

function showInlineBoardChoice({
    player,
    sourceCard,
    prompt,
    choices,
    optional,
    onComplete
}) {
    clearInlineBoardChoice();
    clearBoardSelection();
    clearHandSelection();

    pendingBoardChoice = {
        player,
        sourceCard,
        choices,
        optional,
        onComplete
    };

    choices.forEach(choice => {
        const element = getBoardElementForChoice(choice);

        if (!element) return;

        element.classList.add("board-choice-target");
        element.classList.toggle("board-choice-own", gameState[choice.playerKey] === player);
        element.classList.toggle("board-choice-opponent", gameState[choice.playerKey] !== player);
        element.title = `${gameState[choice.playerKey]?.name || "Player"}: ${choice.card?.name || "Card"}`;
    });

    renderInlineBoardChoicePrompt(prompt || `Choose a card for ${player.name}.`, Boolean(optional));
}

function renderInlineBoardChoicePrompt(prompt, optional) {
    const box = document.createElement("div");
    box.id = "inlineBoardChoicePrompt";
    box.className = "inline-board-choice-prompt";

    const text = document.createElement("span");
    text.textContent = prompt;

    box.appendChild(text);

    if (optional) {
        const skipButton = document.createElement("button");
        skipButton.type = "button";
        skipButton.textContent = "Skip";
        skipButton.addEventListener("click", async () => {
            const choice = pendingBoardChoice;

            clearInlineBoardChoice();

            if (typeof choice?.onComplete === "function") {
                await choice.onComplete(null);
            }

            await syncOnlineStateFromLocal();
        });

        box.appendChild(skipButton);
    }

    document.body.appendChild(box);
}

function clearInlineBoardChoice() {
    pendingBoardChoice = null;

    document.querySelectorAll(".board-choice-target").forEach(element => {
        element.classList.remove("board-choice-target", "board-choice-own", "board-choice-opponent");
        element.removeAttribute("title");
    });

    document.getElementById("inlineBoardChoicePrompt")?.remove();
}

async function handleInlineBoardChoiceSelection(choiceData) {
    const choiceState = pendingBoardChoice;

    if (!choiceState) return false;

    const selectedChoice = choiceState.choices.find(choice => {
        return choice.playerKey === choiceData.playerKey &&
            choice.cardType === choiceData.cardType &&
            (choice.cardType !== "character" || Number(choice.slotIndex) === Number(choiceData.slotIndex));
    });

    if (!selectedChoice) {
        addGameLog("That card is not a valid choice for this effect.");
        return true;
    }

    const freshCard = getBoardCardFromData(selectedChoice);
    const finalChoice = freshCard
        ? { ...selectedChoice, card: freshCard }
        : selectedChoice;

    clearInlineBoardChoice();

    if (typeof choiceState.onComplete === "function") {
        await choiceState.onComplete(finalChoice);
    }

    await syncOnlineStateFromLocal();

    if (isOnlineMatch) {
        await syncOnlineAllPublicBoardsFromLocal();
    }

    return true;
}

function getBoardElementForChoice(choice) {
    if (!choice) return null;

    if (choice.cardType === "leader") {
        return document.querySelector(`.board-leader-card[data-player="${choice.playerKey}"]`);
    }

    if (choice.cardType === "character") {
        return document.querySelector(`.board-character-card[data-player="${choice.playerKey}"][data-character-slot="${choice.slotIndex}"]`);
    }

    if (choice.cardType === "stage") {
        return document.querySelector(`.board-stage-card[data-player="${choice.playerKey}"]`);
    }

    return null;
}

// =========================
// Effect Choice UI
// =========================

function chooseEffectActivation({
    player,
    sourceCard,
    effect,
    title,
    prompt,
    activateText = "Activate This Effect",
    skipText = "Do Not Activate",
    onComplete
}) {
    chooseEffectOption({
        player,
        sourceCard,
        effect,
        title,
        prompt,
        activationPrompt: true,
        options: [
            {
                label: activateText,
                value: true
            },
            {
                label: skipText,
                value: false,
                secondary: true
            }
        ],
        onComplete
    });
}

function chooseEffectOption({
    sourceCard,
    title,
    prompt,
    options,
    activationPrompt = false,
    onComplete
}) {
    removeEffectChoiceOverlay();

    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "effectChoiceOverlay";

    const popup = document.createElement("div");
    popup.className = "look-top-popup effect-choice-popup";
    if (activationPrompt) {
        popup.classList.add("effect-activation-popup");
    }

    const heading = document.createElement("h2");
    heading.textContent = title || sourceCard?.name || "Choose Effect";

    const body = document.createElement("div");
    body.className = "effect-choice-body";

    if (sourceCard?.image) {
        const image = document.createElement("img");
        image.src = cardArtSrc(sourceCard);
        image.alt = sourceCard.name;
        image.className = "effect-choice-card-img";
        body.appendChild(image);
    }

    const content = document.createElement("div");
    content.className = "effect-choice-content";

    const description = document.createElement("p");
    description.textContent = prompt || "Choose how to resolve this effect.";

    if (activationPrompt && effect) {
        const effectText = document.createElement("div");
        effectText.className = "effect-activation-text";
        effectText.textContent = effect.generatedText || effect.text || effect.sourceText || "";
        if (effectText.textContent.trim()) {
            content.appendChild(effectText);
        }
    }

    const buttonRow = document.createElement("div");
    const hasCardOptions = options.some(option => option.card?.image);
    buttonRow.className = hasCardOptions
        ? "look-top-card-grid effect-choice-card-options"
        : "look-top-buttons effect-choice-buttons";

    options.forEach(option => {
        const button = document.createElement("button");
        button.className = hasCardOptions && option.card
            ? "look-top-card-button effect-choice-card-option"
            : option.secondary
                ? "look-top-action-button secondary"
                : "look-top-action-button";

        if (option.card?.image) {
            const img = document.createElement("img");
            img.src = cardArtSrc(option.card);
            img.alt = option.card.name || option.label;
            img.className = "look-top-card-img";

            const name = document.createElement("span");
            name.className = "look-top-card-name";
            name.textContent = option.card.name || option.label;

            button.appendChild(img);
            button.appendChild(name);
        } else {
            button.textContent = option.label;
        }

        button.addEventListener("click", async () => {
            const completeChoice = async () => {
                removeEffectChoiceOverlay();

                if (typeof onComplete === "function") {
                    await onComplete(option.value);
                }

                await syncOnlineStateFromLocal();
            };

            if (option.card?.image) {
                showSearchCardImagePopup(option.card, {
                    canSelect: true,
                    onSelect: completeChoice
                });
                return;
            }

            await completeChoice();
        });

        buttonRow.appendChild(button);
    });

    content.appendChild(description);
    content.appendChild(buttonRow);
    body.appendChild(content);

    popup.appendChild(heading);
    popup.appendChild(body);
    overlay.appendChild(popup);
    document.body.appendChild(overlay);
}

function removeEffectChoiceOverlay() {
    const oldOverlay = document.getElementById("effectChoiceOverlay");

    if (oldOverlay) {
        oldOverlay.remove();
    }
}

// =========================
// Board Helpers
// =========================

function getSelectedBoardCardObject() {
    if (!selectedBoardCardData) return null;

    return getBoardCardFromData(selectedBoardCardData);
}

// The card object a board selection points at ({ playerKey, cardType, slotIndex,
// instanceId? }). This was called from several places but never defined, so
// clicking a leader threw "getBoardCardFromData is not defined".
function getBoardCardFromData(data) {
    if (!data || !gameState) return null;
    const player = gameState[data.playerKey];
    if (!player) return null;
    if (data.cardType === "leader") return player.leader || null;
    if (data.cardType === "stage") return player.stage || null;
    if (data.cardType === "character") {
        const characters = player.characters || [];
        const inSlot = characters[Number(data.slotIndex)] || null;
        if (data.instanceId && (!inSlot || inSlot.instanceId !== data.instanceId)) {
            return characters.find(card => card && card.instanceId === data.instanceId) || null;
        }
        return inSlot;
    }
    return null;
}

function canSelectedBoardCardAttack() {
    if (pendingAttack || currentAttack) {
        return false;
    }

    if (!selectedBoardCardData) {
        return false;
    }

    const player = gameState[selectedBoardCardData.playerKey];

    if (!player) {
        return false;
    }

    if (gameState.currentPhase !== "main") {
        return false;
    }

    if (gameState.currentPlayer !== player) {
        return false;
    }

    if (!canCurrentPlayerAttack()) {
        return false;
    }

    const card = getSelectedBoardCardObject();

    if (!card) {
        return false;
    }

    if (
        selectedBoardCardData.cardType === "character" &&
        isCharacterPlayedThisTurn(player, card) &&
        !CardEffects.canAttackOnTurnPlayed(card) &&
        !CardEffects.canAttackCharactersOnTurnPlayed(card)
    ) {
        return false;
    }

    const cardState = card.state || "active";

    if (cardState !== "active") {
        return false;
    }

    if (selectedBoardCardData.cardType === "character" && isCharacterAttackLocked(card, player)) {
        return false;
    }

    return true;
}

function getBoardActionButtonContainer() {
    if (!selectedBoardCard || !selectedBoardCardData) return null;

    if (selectedBoardCardData.cardType === "leader") {
        return selectedBoardCard.closest(".leader-area");
    }

    if (selectedBoardCardData.cardType === "character") {
        return selectedBoardCard.closest(".character-slot");
    }

    if (selectedBoardCardData.cardType === "stage") {
        return selectedBoardCard.closest(".stage-area");
    }

    return null;
}

function getOpponentPlayerKey(playerKey) {
    return playerKey === "player1" ? "player2" : "player1";
}

function isCharacterPlayedThisTurn(player, card) {
    if (!player || !card) {
        return false;
    }

    return card.cardType === "character" && card.playedOnTurn === player.turns;
}

let resolvingCustomEffectV2SetPower = false;

function getPrintedPower(card) {
    if (card?.temporaryBasePower && !isTemporaryBasePowerExpired(card.temporaryBasePower)) {
        return Number(card.temporaryBasePower.value ?? card.power ?? 0);
    }

    if (card?.cardNumber === "BK01-007") {
        const owner = getPlayerForBoardCard(card);
        const player = owner;

        if (player?.characters?.some(character => CardEffects.hasCardName(character, "Guts"))) {
            return 6000;
        }
    }

    return Number(card?.power ?? 0);
}

function isTemporaryBasePowerExpired(basePowerEntry) {
    const playerKey = basePowerEntry?.expiresAtPlayerKey;
    const player = playerKey ? gameState?.[playerKey] : null;

    return Boolean(player && Number(player.turns || 0) > Number(basePowerEntry.expiresAtEndOfTurns ?? 0));
}

function getPowerModifier(card, player = null) {
    if (!card) {
        return 0;
    }

    return getYourTurnPowerBonus(card, player) +
        getTurboGrannyFormPowerModifier(card, player) +
        getSerpicoFarnesePowerModifier(card, player) +
        getGutsLeaderPowerModifier(card, player) +
        getRimuruTempestPowerModifier(card, player) +
        getOpponentTurnPowerModifier(card, player) +
        getAttachedDonPowerModifier(card, player) +
        getST01PowerModifier(card, player) +
        getCustomEffectV2PowerModifier(card, player) +
        getTemporaryPowerModifier(card) +
        getDurationPowerModifier(card) +
        getTokenAttachedPowerModifier(card) +
        getBattlePowerModifier(card);
}

function getST01PowerModifier(card, player) {
    if (!card || !player) {
        return 0;
    }

    if (card.cardNumber === "ST01-013" && Number(card.attachedDon || 0) >= 1) {
        return 1000;
    }

    return 0;
}

function getPlayerForBoardCard(card) {
    if (!card || !gameState) {
        return null;
    }

    return [gameState.player1, gameState.player2].find(player => {
        return player.leader === card || player.stage === card || player.characters.includes(card);
    }) || null;
}

function getYourTurnPowerBonus(card, player) {
    if (!card || !player) {
        return 0;
    }

    if (gameState.currentPlayer !== player) {
        return 0;
    }

    return card.effects
        ?.filter(effect => effect.type === "yourTurn")
        .reduce((total, effect) => {
            if (effect.actionId === "leaderPowerPerCharacter") {
                return total + player.characters.filter(Boolean).length * 1000;
            }

            if (effect.actionId === "attachedDonPower") {
                const requiredTokens = Number(effect.requiredTokens ?? 1);

                if (Number(card.attachedDon || 0) >= requiredTokens) {
                    return total + Number(effect.powerModifier ?? 0);
                }
            }

            return total;
        }, 0) ?? 0;
}

function getTurboGrannyFormPowerModifier(card, player) {
    if (!card || !player || !player.stage) {
        return 0;
    }

    if (card.cardType !== "leader" && card.cardType !== "character") {
        return 0;
    }

    if (!CardEffects.hasCardName(player.stage, "Turbo Granny Form")) {
        return 0;
    }

    if (!CardEffects.hasCardName(card, "Okarun")) {
        return 0;
    }

    return player.stage.effects
        ?.filter(effect => {
            return effect.type === "continuous" &&
                effect.id === "DD01-002-your-turn-power";
        })
        .reduce((total, effect) => {
            return total + Number(effect.powerModifier ?? 0);
        }, 0) ?? 0;
}

function getOpponentTurnPowerModifier(card, player) {
    if (!card || !player) {
        return 0;
    }

    if (gameState.currentPlayer === player) {
        return 0;
    }

    return card.effects
        ?.filter(effect => effect.type === "opponentsTurn")
        .reduce((total, effect) => {
            return total + Number(effect.powerModifier ?? 0);
        }, 0) ?? 0;
}

function getCustomEffectV2PowerModifier(card, player) {
    if (!card || !player || !window.CustomEffectV2Engine?.isV2Effect) {
        return 0;
    }

    const sources = [
        player.leader,
        player.stage,
        ...player.characters.filter(Boolean)
    ].filter(Boolean);

    return sources.reduce((total, sourceCard) => {
        return total + (sourceCard.effects || [])
            .filter(effect => window.CustomEffectV2Engine.isV2Effect(effect))
            .filter(effect => {
                const eventType = window.CustomEffectV2Engine.getEventType(effect);
                if (eventType === "yourTurn") return gameState.currentPlayer === player;
                if (eventType === "opponentTurn") return gameState.currentPlayer !== player;
                return eventType === "static";
            })
            .filter(effect => window.CustomEffectV2Engine.canUseEffect?.(player, sourceCard, effect)?.ok)
            .flatMap(effect => (effect.actions || []).map(action => ({ effect, action })))
            .filter(entry => entry.action.type === "modifyPower")
            .filter(entry => {
                const conditions = Array.isArray(entry.action.conditions) ? entry.action.conditions : [];
                return conditions.every(condition => window.CustomEffectV2Engine.conditionMet?.(player, sourceCard, condition) !== false);
            })
            .filter(entry => customEffectV2ActionAppliesToCard(entry.action, entry.effect, sourceCard, card, player))
            .reduce((effectTotal, entry) => effectTotal + Number(entry.action.amount || 0), 0);
    }, 0);
}

function getCustomEffectV2SetPowerValue(card, player) {
    if (!card || !player || resolvingCustomEffectV2SetPower || !window.CustomEffectV2Engine?.isV2Effect) {
        return null;
    }

    const sources = [
        player.leader,
        player.stage,
        ...player.characters.filter(Boolean)
    ].filter(Boolean);

    resolvingCustomEffectV2SetPower = true;

    try {
        let setPowerValue = null;

        sources.forEach(sourceCard => {
            (sourceCard.effects || [])
                .filter(effect => window.CustomEffectV2Engine.isV2Effect(effect))
                .filter(effect => {
                    const eventType = window.CustomEffectV2Engine.getEventType(effect);
                    if (eventType === "yourTurn") return gameState.currentPlayer === player;
                    if (eventType === "opponentTurn") return gameState.currentPlayer !== player;
                    return eventType === "static";
                })
                .filter(effect => window.CustomEffectV2Engine.canUseEffect?.(player, sourceCard, effect)?.ok)
                .flatMap(effect => (effect.actions || []).map(action => ({ effect, action })))
                .filter(entry => entry.action.type === "setPower")
                .filter(entry => !entry.action.duration || entry.action.duration === window.CustomEffectV2?.DURATIONS?.permanent)
                .filter(entry => {
                    const conditions = Array.isArray(entry.action.conditions) ? entry.action.conditions : [];
                    return conditions.every(condition => window.CustomEffectV2Engine.conditionMet?.(player, sourceCard, condition) !== false);
                })
                .filter(entry => customEffectV2ActionAppliesToCard(entry.action, entry.effect, sourceCard, card, player))
                .forEach(entry => {
                    const amount = Number(entry.action.amount);
                    if (Number.isFinite(amount)) setPowerValue = amount;
                });
        });

        return setPowerValue;
    } finally {
        resolvingCustomEffectV2SetPower = false;
    }
}

function customEffectV2ActionAppliesToCard(action, effect, sourceCard, card, player) {
    const target = String(action.target || "");

    if (target === "thisCard") return sourceCard === card;
    if (target === "thisLeader" || target === "yourLeader") return player.leader === card;
    if (target === "yourCharacters") return card.cardType === "character" && player.characters.includes(card);
    if (target === "yourLeaderOrCharacters") {
        return player.leader === card || (card.cardType === "character" && player.characters.includes(card));
    }

    const selection = (effect.targets || []).find(entry => entry.id === target);
    if (!selection || selection.controller === "opponent") return false;

    if (selection.zone === "characters" && card.cardType !== "character") return false;
    if (selection.zone === "leader" && card.cardType !== "leader") return false;
    if (selection.zone === "stage" && card.cardType !== "stage") return false;
    if (selection.zone === "leaderOrCharacters" && card.cardType !== "leader" && card.cardType !== "character") return false;
    if (selection.zone !== "board" && selection.zone !== "leaderOrCharacters" && selection.zone !== "characters" && selection.zone !== "leader" && selection.zone !== "stage") return false;

    return customEffectV2FiltersMatch(card, selection.filters || []);
}

function customEffectV2FiltersMatch(card, filters) {
    return filters.every(filter => {
        if (filter.field === "any") {
            return (filter.branches || []).some(branch => customEffectV2FiltersMatch(card, branch));
        }
        if (filter.field === "cost") return compareCustomEffectV2Number(getCardEffectiveCost(card), filter.operator, filter.value);
        if (filter.field === "power") return compareCustomEffectV2Number(Number(card.power || 0), filter.operator, filter.value);
        if (filter.field === "basePower") return compareCustomEffectV2Number(Number(card.power || 0), filter.operator, filter.value);
        if (filter.field === "attachedDon") return compareCustomEffectV2Number(Number(card.attachedDon || 0), filter.operator, filter.value);
        if (filter.field === "cardType") return String(card.cardType || "").toLowerCase() === String(filter.value || "").toLowerCase();
        if (filter.field === "name") {
            if (filter.operator === "!=") {
                return !String(card.name || "").toLowerCase().includes(String(filter.value || "").toLowerCase());
            }
            return String(card.name || "").toLowerCase().includes(String(filter.value || "").toLowerCase());
        }
        if (filter.field === "type") return typeof hasExactTypeText === "function"
            ? hasExactTypeText(card, filter.value)
            : String(card.type || "").toLowerCase().includes(String(filter.value || "").toLowerCase());
        if (filter.field === "color") {
            const colors = Array.isArray(card.colors)
                ? card.colors
                : String(card.color || "").split(/[\/,]/);
            return colors.some(color => String(color || "").trim().toLowerCase() === String(filter.value || "").toLowerCase());
        }
        if (filter.field === "keyword") return CardEffects.hasKeyword(card, filter.value);
        return true;
    });
}

function compareCustomEffectV2Number(actual, operator, expected) {
    if (operator === "<=") return Number(actual) <= Number(expected);
    if (operator === ">=") return Number(actual) >= Number(expected);
    if (operator === "==") return Number(actual) === Number(expected);
    return true;
}

function getTokenAttachedPowerModifier(card) {
    if (!card) {
        return 0;
    }

    const attachedDon = Number(card.attachedDon ?? 0);

    return card.effects
        ?.filter(effect => effect.type === "tokenAttached")
        .reduce((total, effect) => {
            const requiredTokens = Number(effect.requiredTokens ?? 0);

            if (attachedDon < requiredTokens) {
                return total;
            }

            return total + Number(effect.powerModifier ?? 0);
        }, 0) ?? 0;
}

function getSerpicoFarnesePowerModifier(card, player) {
    if (!card || !player || card.cardType !== "character") {
        return 0;
    }

    if (!CardEffects.hasCardName(card, "Farnese")) {
        return 0;
    }

    return player.characters
        .filter(character => character?.cardNumber === "BK01-010")
        .reduce((total, character) => {
            const effect = character.effects?.find(cardEffect => cardEffect.id === "BK01-010-farnese-power");
            return total + Number(effect?.powerModifier ?? 0);
        }, 0);
}

function getGutsLeaderPowerModifier(card, player) {
    if (!card || !player || card.cardType !== "leader") {
        return 0;
    }

    if (!CardEffects.hasCardName(card, "Guts")) {
        return 0;
    }

    return player.characters
        .filter(character => character?.cardNumber === "BK01-016")
        .reduce((total, character) => {
            const effect = character.effects?.find(cardEffect => cardEffect.id === "BK01-016-guts-rush-leader-power");
            return total + Number(effect?.leaderPowerModifier ?? 0);
        }, 0);
}

function getRimuruTempestPowerModifier(card, player) {
    if (!card || !player || !player.leader || !CardEffects.hasCardName(player.leader, "Rimuru Tempest")) {
        return 0;
    }

    if (card.cardNumber === "RIM1-004") {
        return 1000;
    }

    return 0;
}

function getAttachedDonPowerModifier(card, player) {
    if (gameState.currentPlayer !== player) {
        return 0;
    }

    return Number(card?.attachedDon ?? 0) * 1000;
}

function getTemporaryPowerModifier(card) {
    return Number(card?.temporaryPowerBonus ?? 0);
}

function getDurationPowerModifier(card) {
    return card?.durationPowerBonuses
        ?.filter(entry => !isDurationPowerBonusExpired(card, entry))
        .reduce((total, entry) => total + Number(entry.amount ?? 0), 0) ?? 0;
}

function isDurationPowerBonusExpired(card, entry) {
    const fallbackPlayer = getPlayerForBoardCard(card);
    const expiringPlayer = entry?.expiresAtPlayerKey
        ? gameState?.[entry.expiresAtPlayerKey]
        : fallbackPlayer;

    if (!expiringPlayer) {
        return false;
    }

    return Number(expiringPlayer.turns || 0) > Number(entry.expiresAtEndOfTurns ?? 0);
}

function getCostModifier(card) {
    return card?.costModifiers
        ?.reduce((total, entry) => total + Number(entry.amount ?? 0), 0) ?? 0;
}

function renderCostModifierBadge(card, container) {
    if (!card || !container || card.cardType !== "character") {
        return;
    }

    const modifier = getCostModifier(card);

    if (modifier === 0) {
        return;
    }

    const printedCost = Number(card.cost ?? card.playCost ?? 0);
    const sign = modifier > 0 ? "+" : "";
    const badge = document.createElement("div");

    badge.className = modifier < 0
        ? "cost-modifier-badge cost-modifier-negative"
        : "cost-modifier-badge cost-modifier-positive";
    badge.textContent = `${sign}${modifier} Cost`;
    badge.title = `Cost modifier: ${sign}${modifier} (${printedCost} printed cost)`;

    container.appendChild(badge);
}

function renderPowerModifierBadge(card, player, container, boardCardData = null) {
    if (!card || !container) {
        return;
    }

    const modifier = getPowerModifier(card, player) +
        getCurrentAttackTargetPowerBonus(boardCardData);

    if (modifier === 0) {
        return;
    }

    const badge = document.createElement("div");
    const sign = modifier > 0 ? "+" : "";
    const printedPower = getPrintedPower(card);
    const currentPower = printedPower + modifier;

    badge.className = modifier > 0
        ? "power-modifier-badge power-modifier-positive"
        : "power-modifier-badge power-modifier-negative";

    badge.textContent = `${sign}${modifier}`;
    badge.title = `Current power: ${currentPower} (${printedPower} ${sign}${modifier})`;

    container.appendChild(badge);
}

function renderLivePowerBadge(card, player, container, boardCardData = null) {
    if (!card || !container || (card.cardType !== "leader" && card.cardType !== "character")) {
        return;
    }

    const battlePower = getCardBattlePower(card, player) + getCurrentAttackTargetPowerBonus(boardCardData);
    const badge = document.createElement("button");

    badge.type = "button";
    badge.className = "live-power-badge";
    badge.textContent = String(battlePower);
    badge.title = "Power breakdown";
    badge.addEventListener("click", event => {
        event.stopPropagation();
        showPowerBreakdown(card, player, boardCardData);
    });

    container.appendChild(badge);
}

function renderBasePowerBadge(card, container) {
    if (!card || !container || (card.cardType !== "leader" && card.cardType !== "character")) {
        return;
    }

    const basePower = getPrintedPower(card);
    const badge = document.createElement("div");

    badge.className = "base-power-badge";
    badge.textContent = `Base ${basePower}`;
    badge.title = `Base power: ${basePower}`;

    container.appendChild(badge);
}

function renderAttachedDonBadge(card, container) {
    if (!card || !container) {
        return;
    }

    const attachedDon = Number(card.attachedDon ?? 0);

    if (attachedDon <= 0) {
        return;
    }

    const badge = document.createElement("div");
    badge.className = "attached-don-badge";
    badge.textContent = `DON!! x${attachedDon}`;
    badge.title = `${attachedDon} attached DON!!: +${attachedDon * 1000} power`;

    container.appendChild(badge);
}

function getCurrentAttackTargetPowerBonus(boardCardData) {
    if (!currentAttack || !boardCardData) {
        return 0;
    }

    if (!isSameBoardCard(currentAttack.target, boardCardData)) {
        return 0;
    }

    return Number(currentAttack.targetPowerBonus || 0);
}

function isSameBoardCard(firstCardData, secondCardData) {
    if (!firstCardData || !secondCardData) {
        return false;
    }

    if (firstCardData.playerKey !== secondCardData.playerKey) {
        return false;
    }

    if (firstCardData.cardType !== secondCardData.cardType) {
        return false;
    }

    if (firstCardData.cardType === "character") {
        return Number(firstCardData.slotIndex) === Number(secondCardData.slotIndex);
    }

    return true;
}

function getBoardActionButtonContainerFromData(boardCardData) {
    if (!boardCardData) return null;

    if (boardCardData.cardType === "leader") {
        const leaderElement = document.querySelector(
            `.board-leader-card[data-player="${boardCardData.playerKey}"]`
        );

        return leaderElement?.closest(".leader-area") ?? null;
    }

    if (boardCardData.cardType === "character") {
        const characterElement = document.querySelector(
            `.board-character-card[data-player="${boardCardData.playerKey}"][data-character-slot="${boardCardData.slotIndex}"]`
        );

        return characterElement?.closest(".character-slot") ?? null;
    }

    if (boardCardData.cardType === "stage") {
        const stageElement = document.querySelector(
            `.board-stage-card[data-player="${boardCardData.playerKey}"]`
        );

        return stageElement?.closest(".stage-area") ?? null;
    }

    return null;
}

function powerLine(label, amount) {
    return {
        label,
        amount: Number(amount || 0)
    };
}

function getPowerBreakdown(card, player, boardCardData = null) {
    const lines = [powerLine("Printed/Base power", getPrintedPower(card))];
    const addLine = (label, amount) => {
        const value = Number(amount || 0);

        if (value !== 0) {
            lines.push(powerLine(label, value));
        }
    };

    addLine("Your Turn effects", getYourTurnPowerBonus(card, player));
    addLine("Stage/field effects", getTurboGrannyFormPowerModifier(card, player));
    addLine("Serpico/Farnese effects", getSerpicoFarnesePowerModifier(card, player));
    addLine("Guts leader effects", getGutsLeaderPowerModifier(card, player));
    addLine("Rimuru leader effects", getRimuruTempestPowerModifier(card, player));
    addLine("Opponent's Turn effects", getOpponentTurnPowerModifier(card, player));
    addLine("Attached DON!!", getAttachedDonPowerModifier(card, player));
    addLine("DON!! condition effects", getST01PowerModifier(card, player));
    addLine("Temporary power", getTemporaryPowerModifier(card));
    addLine("Duration power", getDurationPowerModifier(card));
    addLine("Token attached power", getTokenAttachedPowerModifier(card));
    addLine("Battle counter power", getBattlePowerModifier(card));
    addLine("Current attack bonus", getCurrentAttackTargetPowerBonus(boardCardData));

    const total = lines.reduce((sum, line) => sum + line.amount, 0);

    return { lines, total };
}

function showPowerBreakdown(card, player, boardCardData = null) {
    if (!card || !player) return;

    document.getElementById("powerBreakdownOverlay")?.remove();

    const breakdown = getPowerBreakdown(card, player, boardCardData);
    const overlay = document.createElement("div");
    overlay.className = "look-top-overlay";
    overlay.id = "powerBreakdownOverlay";

    const popup = document.createElement("div");
    popup.className = "look-top-popup power-breakdown-popup";

    const title = document.createElement("h2");
    title.textContent = `${card.name} Power`;

    const list = document.createElement("div");
    list.className = "power-breakdown-list";

    breakdown.lines.forEach(line => {
        const row = document.createElement("div");
        row.className = "power-breakdown-row";

        const label = document.createElement("span");
        label.textContent = line.label;

        const value = document.createElement("strong");
        value.textContent = line.amount > 0 && line.label !== "Printed/Base power"
            ? `+${line.amount}`
            : String(line.amount);

        row.append(label, value);
        list.appendChild(row);
    });

    const total = document.createElement("div");
    total.className = "power-breakdown-total";
    total.innerHTML = `<span>Total</span><strong>${breakdown.total}</strong>`;

    const close = document.createElement("button");
    close.type = "button";
    close.textContent = "Close";
    close.addEventListener("click", () => overlay.remove());

    popup.append(title, list, total, close);
    overlay.appendChild(popup);
    overlay.addEventListener("click", event => {
        if (event.target === overlay) overlay.remove();
    });
    document.body.appendChild(overlay);
}

// =========================
// General Helpers
// =========================

function rollD20() {
    return Math.floor(Math.random() * 20) + 1;
}

// =========================
// Stub Functions (Game Mechanics Removed)
// =========================
// These functions are called by other code but do nothing since game mechanics are disabled.

function clearAttackTargets() {}
function clearBattleControls() {}
function clearAttackArrow() {}
function drawAttackArrow() {}
function createPhaseLogProxy() { return { get innerHTML() { return ""; }, set innerHTML(v) {} }; }
function setupPhaseControls() {}
function updatePhaseButtonPassState() {}
function createTurnOrderButtons() {}
function createMulliganButtons() {}
function setupAttackTargetSelection() {}
function enterAttackTargetSelection() {}
function beginAttack() {}
function createBattleButton() { return document.createElement("button"); }
function showResolveAttackButton() {}
function showCounterPhaseControls() {}
function canCurrentPlayerAttack() { return false; }
function isCharacterAttackLocked() { return false; }
function getCardBattlePower() { return 0; }
function getActivateMainEffect() { return null; }
function createActivateMainButton() { return document.createElement("button"); }
function canUseActivateMainEffect() { return false; }
function resolveWhenAttackingEffectsBeforeBattle() {}
function promptOptionalWhenAttackingEffects() {}
function promptOnOpponentAttackCharacterEffects() {}
function promptTrashOneCardForAttack() {}
function markAttackEffectSkipped() {}
// This board is fully manual - there is no automatic card-effect engine - so
// end-of-turn resolution has nothing to do. It still has to EXIST though:
// handleOnlinePassTurn called it on every End Turn, and an undefined function
// there threw "resolveEndOfTurnEffects is not defined" and aborted the turn
// pass, which is why ending a turn online failed outright.
function resolveEndOfTurnEffects() { return []; }
function isAttackEffectSkipped() { return false; }
function clearBattleOnlyEffectsForCurrentAttack() {}
function setCombatNextPhaseButton() {}
function isCurrentAttackingCard() { return false; }
function concludeAttackBecauseAttackerLeft() { return false; }
function applyCounterPowerToCurrentAttack() {}
function createSkipBlockButton() { return document.createElement("button"); }
function showWaitingForOnlineDefenderEffects() {}
function maybeRunOnlineDefenderAttackEffects() { return false; }
function showOnlineAttackLog() {}
function applyOnlineCurrentAttack() {}
function renderOnlineAttackControls() {}

// The only turn control on this page is the sidebar's "Next Turn" button. In an
// online match the turn is shared state owned by the match document, so the
// button has to be locked while it is the opponent's turn - otherwise both
// players can advance independently and each ends up with their own turn
// counter and DON!! progression. Called from every place the online state is
// applied, so it always reflects the live pointer.
function updateOnlinePhaseButton() {
    const button = document.getElementById("nextTurnBtn");
    const phaseDisplay = document.getElementById("phaseDisplay");
    const concedeButton = document.getElementById("concedeBtn");

    // Conceding only means anything against a real opponent.
    concedeButton?.classList.toggle("hidden", !isOnlineMatch);
    renderOfferUi();

    // Spectators never act: no End Turn, no Concede, just a static label.
    if (isSpectator) {
        concedeButton?.classList.add("hidden");
        if (button) {
            button.disabled = true;
            button.classList.add("not-your-turn");
            button.textContent = "Spectating";
            button.title = "You are watching this game.";
        }
        if (phaseDisplay) {
            phaseDisplay.textContent = onlinePublicState?.currentPlayer
                ? `${onlinePlayerLabels[onlinePublicState.currentPlayer] || "Player"}'s Turn`
                : "Spectating";
        }
        return;
    }

    if (!isOnlineMatch) {
        if (button) {
            button.disabled = false;
            button.title = "";
            button.classList.remove("not-your-turn");
        }
        return;
    }

    const yourTurn = isCurrentOnlinePlayer();
    const connecting = !onlinePublicState?.currentPlayer;

    if (button) {
        button.disabled = connecting || !yourTurn;
        button.classList.toggle("not-your-turn", !yourTurn);
        button.textContent = yourTurn ? "End Turn" : "Opponent's Turn";
        button.title = connecting
            ? "Waiting for the match to start."
            : (yourTurn ? "End your turn" : "You can only end the turn on your own turn.");
    }

    if (phaseDisplay) {
        phaseDisplay.textContent = connecting
            ? "Waiting…"
            : (yourTurn ? "Your Turn" : "Opponent's Turn");
    }
}

// ── Mobile: game log behind a "View Game Log" button ────────────────────────
// On the touch board the hand moves into the right rail, so the log collapses
// behind a button and opens as an overlay panel. Desktop keeps the log inline
// (the button is hidden by CSS there), so this just wires the toggle.
(function setupViewLogButton() {
    function wire() {
        const btn = document.getElementById("viewLogBtn");
        const panel = document.getElementById("gameLogPanel");
        const closeBtn = document.getElementById("gameLogClose");
        if (!btn || !panel) return;

        const setOpen = (open) => {
            document.body.classList.toggle("log-popup-open", open);
            btn.setAttribute("aria-expanded", open ? "true" : "false");
        };
        btn.addEventListener("click", (e) => {
            e.stopPropagation();
            setOpen(!document.body.classList.contains("log-popup-open"));
        });
        closeBtn?.addEventListener("click", (e) => { e.stopPropagation(); setOpen(false); });
        // Tapping outside the panel closes it.
        document.addEventListener("click", (e) => {
            if (!document.body.classList.contains("log-popup-open")) return;
            if (panel.contains(e.target) || btn.contains(e.target)) return;
            setOpen(false);
        });
    }
    if (document.readyState === "loading") {
        document.addEventListener("DOMContentLoaded", wire);
    } else {
        wire();
    }
})();

// ── User hotkeys on the board ───────────────────────────────────────────────
// Hotkeys are made on the main app's Hotkeys tab and saved to localStorage
// (cc_hotkeys_v1). Here on the match board we track the last card the player
// clicked, then run the matching hotkey's action on that card when its key is
// pressed. Each hotkey: { id, key, trigger:"click"|"hold", action, noteText }.
//   action: "arrow" (start an arrow from the card), "notes" (open note dialog),
//           "write" (write the preset noteText), "delete" (remove the note),
//           "sorthand" (sort your hand — no card needed),
//           "declare" (announce "<you> declared the effect of <card>" in chat).
(function setupBoardHotkeys() {
    const HOTKEYS_KEY = "cc_hotkeys_v1";
    const CARD_SELECTOR = ".character-slot, .board-leader-card, .board-stage-card, .hand-card[data-card-instance-id]";
    const HOLD_MS = 300; // a "hold" hotkey fires only after the key is held this long
    // Actions that run without a clicked card (they don't act ON a card).
    const CARDLESS_ACTIONS = { sorthand: true, endturn: true };

    let selectedCard = null;
    const holdStarts = {}; // key -> timestamp of keydown (for hold hotkeys)

    function loadHotkeys() {
        try {
            const list = JSON.parse(localStorage.getItem(HOTKEYS_KEY) || "[]");
            return Array.isArray(list) ? list.filter(h => h && h.key) : [];
        } catch { return []; }
    }

    function setSelectedCard(el) {
        if (selectedCard === el) return;
        document.querySelectorAll(".hotkey-target-card").forEach(n => n.classList.remove("hotkey-target-card"));
        selectedCard = el || null;
        if (selectedCard) selectedCard.classList.add("hotkey-target-card");
    }

    // Which player is "me": my own side online, player1 in solo practice.
    function ownPlayer() {
        try {
            if (isOnlineMatch && !isSpectator && typeof getOwnOnlinePlayerKey === "function") {
                return gameState[getOwnOnlinePlayerKey()] || gameState.player1;
            }
        } catch (e) {}
        return gameState.player1;
    }

    // Resolve the card object behind a clicked board/hand element, so "declare"
    // can name it. Mirrors the zones in CARD_SELECTOR.
    function cardFromElement(el) {
        if (!el || typeof gameState === "undefined" || !gameState) return null;
        const hand = el.closest?.(".hand-card[data-card-instance-id]");
        if (hand) {
            const id = hand.getAttribute("data-card-instance-id");
            for (const pk of ["player1", "player2"]) {
                const c = gameState[pk]?.hand?.find(x => x && x.instanceId === id);
                if (c) return c;
            }
            return null;
        }
        const slot = el.closest?.(".character-slot");
        if (slot) {
            const p = gameState[slot.getAttribute("data-player")];
            const idx = Number(slot.getAttribute("data-slot"));
            return p?.characters?.[idx] || null;
        }
        const leader = el.closest?.(".board-leader-card");
        if (leader) return gameState[leader.getAttribute("data-player")]?.leader || null;
        const stage = el.closest?.(".board-stage-card");
        if (stage) return gameState[stage.getAttribute("data-player")]?.stage || null;
        return null;
    }

    // Announce a declared effect to both players. Uses the reveal-log path so the
    // card name shows as a yellow, hoverable chip (preview on hover) in the log —
    // not just plain chat text.
    function declareEffect(el) {
        const card = cardFromElement(el);
        if (!card) return;
        if (isOnlineMatch && onlineMultiplayerService && roomCode && !isSpectator) {
            // Shared reveal log -> both players see "<name> declared the effect of <chip>".
            publishOnlineReveal([{ name: card.name, image: card.image, cardNumber: card.cardNumber, cardType: card.cardType, type: card.type }], "declared the effect of");
        } else {
            const who = (typeof getOwnChatName === "function") ? getOwnChatName() : (ownPlayer()?.name || "Player");
            addGameLog(`${who} declared the effect of`, [{ name: card.name, image: card.image }]);
        }
    }

    // Can the power (±1000) / cost (±1) hotkeys mark this card? The leader, a
    // character, or a face-up card in hand (cost changes usually apply there). Notes
    // follow the card itself, so a hand card keeps its note when it's played. A
    // face-down opponent hand card has no instance id, so it can't be picked.
    function isPowerCard(el) {
        return Boolean(el && typeof el.closest === "function" &&
            (el.closest(".character-slot") || el.closest(".board-leader-card")
                || el.closest(".hand-card[data-card-instance-id]")));
    }

    // The card's NOTE doubles as the running counter for BOTH the power (±1000)
    // and cost (±1) hotkeys, so the two stack independently on the same card. The
    // note holds a power line ("+2000") and/or a cost line ("Cost -1"); clearing
    // the note resets both - exactly like the other note hotkeys.
    function parseNoteMods(text) {
        let power = 0, cost = 0;
        String(text || "").split(/\n+/).forEach(line => {
            const t = line.trim();
            const costM = t.match(/cost\s*([+-]?\d+)/i);
            if (costM) { cost = Number(costM[1]) || 0; return; }
            const powM = t.match(/^([+-]?\d+)$/);
            if (powM) power = Number(powM[1]) || 0;
        });
        return { power, cost };
    }
    function formatNoteMods(power, cost) {
        const parts = [];
        if (power) parts.push(`${power > 0 ? "+" : ""}${power}`);
        if (cost) parts.push(`Cost ${cost > 0 ? "+" : ""}${cost}`);
        return parts.join("\n");
    }

    // Adjust the selected leader/character/hand card's power (kind "power", ±1000) or cost
    // (kind "cost", ±1) and show it as a NOTE that stacks on repeated presses:
    // +1000, +2000, … / Cost -1, Cost -2, … Both at 0 clears the note.
    function adjustManualMod(kind, delta) {
        if (!isPowerCard(selectedCard)) return;
        const mp = window.manualPlay;
        if (!mp) return;
        const mods = parseNoteMods(mp.noteTextForElement?.(selectedCard));
        mods[kind] = (Number(mods[kind]) || 0) + delta;
        const text = formatNoteMods(mods.power, mods.cost);
        if (!text) mp.deleteNoteOnElement?.(selectedCard);
        else mp.writeNoteOnElement?.(selectedCard, text);
    }

    function runAction(hotkey) {
        // Card-less actions run regardless of whether a card is selected.
        if (CARDLESS_ACTIONS[hotkey.action]) {
            if (hotkey.action === "sorthand") { sortPlayerHand(ownPlayer()); }
            else if (hotkey.action === "endturn") {
                // Reuse the sidebar's Next Turn button so all the turn logic and
                // the online "not your turn" lock (disabled state) still apply.
                const btn = document.getElementById("nextTurnBtn");
                if (btn && !btn.disabled) btn.click();
            }
            return;
        }
        if (!selectedCard) return;
        const mp = window.manualPlay;
        switch (hotkey.action) {
            case "arrow": mp?.startArrowFromElement?.(selectedCard); break;
            case "notes": mp?.openNoteDialogForElement?.(selectedCard); break;
            case "write": mp?.writeNoteOnElement?.(selectedCard, hotkey.noteText || ""); break;
            case "delete": mp?.deleteNoteOnElement?.(selectedCard); break;
            case "declare": declareEffect(selectedCard); break;
            case "powerplus": adjustManualMod("power", 1000); break;
            case "powerminus": adjustManualMod("power", -1000); break;
            case "costplus": adjustManualMod("cost", 1); break;
            case "costminus": adjustManualMod("cost", -1); break;
        }
    }

    // Track the last-clicked card (capture phase so it runs before re-renders).
    document.addEventListener("click", (e) => {
        if (!e.target || typeof e.target.closest !== "function") return;
        const card = e.target.closest(CARD_SELECTOR);
        if (card) setSelectedCard(card);
    }, true);

    function typingInField(e) {
        const t = e.target;
        return t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable);
    }

    // Letters lower-cased, so Shift + S is "s" with Shift held (as the Hotkeys tab saves it).
    const pressedKey = (e) => (e.key && e.key.length === 1 ? e.key.toLowerCase() : e.key);

    // A hotkey recorded with `mods` (Hotkeys tab, v289+) needs exactly those of
    // Ctrl / Alt / Shift held. An older one (just a key) fires on its key as
    // before, but not while Ctrl, Alt or Cmd is held - those are combos now.
    function hotkeyMatches(hk, e) {
        if (e.metaKey) return false;
        if (hk.mods) {
            return hk.key === pressedKey(e) && Boolean(hk.mods.ctrl) === e.ctrlKey
                && Boolean(hk.mods.alt) === e.altKey && Boolean(hk.mods.shift) === e.shiftKey;
        }
        return hk.key === e.key && !e.ctrlKey && !e.altKey;
    }

    document.addEventListener("keydown", (e) => {
        if (e.repeat) return;
        if (typingInField(e)) return;
        const hotkeys = loadHotkeys();
        if (!hotkeys.length) return;
        let handled = false;
        hotkeys.forEach(hk => {
            if (!hotkeyMatches(hk, e)) return;
            if (hk.trigger === "hold") {
                holdStarts[hk.id] = Date.now();
                handled = true;
            } else {
                runAction(hk);
                handled = true;
            }
        });
        if (handled) e.preventDefault();
    });

    document.addEventListener("keyup", (e) => {
        if (typingInField(e)) return;
        const hotkeys = loadHotkeys();
        hotkeys.forEach(hk => {
            // Ctrl / Alt / Shift may be let go first, so the key alone ends a hold;
            // only a hold that started with the full combo (holdStarts) can fire.
            if (hk.trigger !== "hold" || hk.key !== (hk.mods ? pressedKey(e) : e.key)) return;
            const start = holdStarts[hk.id];
            delete holdStarts[hk.id];
            if (start && Date.now() - start >= HOLD_MS) runAction(hk);
        });
    });
})();

// ── Keep every right-click / context menu on screen ─────────────────────────
// Many card menus (hand, board, life, DON, floating DON) were positioned at the
// raw cursor point, so a click low on the board opened a menu that ran off the
// bottom (or right) of the screen and got cropped. This watches for any
// `.context-menu` added to the page and nudges it fully back into view, so they
// never need to be reached from the very top of a card.
(function keepContextMenusOnScreen() {
    const PAD = 8;
    const clamp = (menu) => {
        if (!(menu instanceof HTMLElement) || !menu.classList.contains("context-menu")) return;
        // Measure on the next frame so any post-append positioning has run.
        requestAnimationFrame(() => {
            if (!menu.isConnected) return;
            if (getComputedStyle(menu).position !== "fixed") return;
            const r = menu.getBoundingClientRect();
            let left = r.left, top = r.top;
            if (r.right > window.innerWidth - PAD) left = window.innerWidth - r.width - PAD;
            if (r.bottom > window.innerHeight - PAD) top = window.innerHeight - r.height - PAD;
            left = Math.max(PAD, left);
            top = Math.max(PAD, top);
            menu.style.left = `${left}px`;
            menu.style.top = `${top}px`;
        });
    };
    const wire = () => {
        new MutationObserver((mutations) => {
            // Do nothing while a card is being dragged — no menus open then, and
            // this keeps the watcher entirely out of the drag path.
            if (window.__ccDragActive) return;
            mutations.forEach(m => m.addedNodes.forEach(clamp));
        }).observe(document.body, { childList: true });
    };
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", wire);
    else wire();
})();
