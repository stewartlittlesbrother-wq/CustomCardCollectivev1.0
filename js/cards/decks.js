// decks.js

// No bundled decks. The old "Red Luffy Starter Deck (ST01)" referenced official
// One Piece cards that aren't part of this app's custom card pool, so it could
// never actually start a game - it only cluttered the deck picker and spammed
// "Card not found in database" errors. Decks now come purely from what the
// player builds and saves in the Deck Builder.
const availableDecks = [];

// Deck Builder saves named decks here as { name, leaderId, deck: {cardNumber: qty} }.
// Note: named to avoid colliding with app.js's own SAVED_DECKS_KEY const, since
// both scripts share the global scope on index.html.
const MP_SAVED_DECKS_KEY = "custom-cards-sim-luffy-only-saved-decks-v1";

function deckMapToText(deckMap) {
    return Object.entries(deckMap || {})
        .filter(([, qty]) => Number(qty) > 0)
        .map(([cardNumber, qty]) => `${qty}x${cardNumber}`)
        .join("\n");
}

// Read the player's saved decks and convert them to the multiplayer deck shape
// { id, name, leaderKey, deckText }. A deck needs a leader to be selectable.
function getSavedMultiplayerDecks() {
    try {
        const raw = JSON.parse(localStorage.getItem(MP_SAVED_DECKS_KEY) || "[]");
        if (!Array.isArray(raw)) return [];
        return raw
            .map((deck, index) => ({
                id: `saved-${index}`,
                name: deck.name || `Saved Deck ${index + 1}`,
                leaderKey: deck.leaderId || "",
                // Dual Leader format: the second leader (empty for a normal deck).
                // leaderKey stays leader 1 here; the lobby swaps the two according
                // to the "stats leader" the player picks before the match.
                leaderKey2: (deck.dualLeader && deck.leaderId2) ? deck.leaderId2 : "",
                deckText: deckMapToText(deck.deck),
                savedAt: deck.savedAt || "",
                // Token types this deck makes available in game (may be empty).
                tokens: Array.isArray(deck.tokens) ? deck.tokens : [],
                // Cards set to start already in play (see applyStartingCards).
                startingCards: Array.isArray(deck.startingCards) ? deck.startingCards : []
            }))
            .filter(deck => deck.leaderKey);
    } catch {
        return [];
    }
}

// A deck can only start a match if its leader actually exists in the loaded card
// database. The bundled ST01 starter deck references a real One Piece leader that
// isn't part of this app's custom card pool, so it would always fail at match
// start - surfacing that here is far clearer than an error after both players
// ready up. Mirrors the lookup order used by createInitialPrivateState().
function isDeckLeaderAvailable(deck) {
    const key = deck?.leaderKey;
    if (!key) return false;

    const leaders = window.leaders || {};
    if (leaders[key]) return true;

    // Read the card map directly rather than via getCardById, which logs a
    // console error on every miss - this is a existence check, not a fetch.
    if ((window.cardDatabase || {})[key]) return true;

    const wanted = String(key).toLowerCase();
    return Object.entries(leaders).some(([leaderKey, value]) =>
        leaderKey.toLowerCase() === wanted ||
        String(value?.cardNumber || "").toLowerCase() === wanted ||
        String(value?.id || "").toLowerCase() === wanted);
}

function getAvailableDecks() {
    // Saved decks first, with the built-in starter deck kept as a fallback option.
    return [...getSavedMultiplayerDecks(), ...availableDecks];
}

function getDeckById(deckId) {
    const all = getAvailableDecks();
    return all.find(deck => deck.id === deckId) || all[0] || null;
}

// ── Sorting saved decks ─────────────────────────────────────────────────────
// Saved decks are stored newest first, so decks with the same leader ended up
// scattered through a long list. Every list of them uses this order instead:
//   "leader-color": leaders grouped by their colours, then by name
//   "leader-date":  the leader whose deck was saved most recently comes first
//   "date":         newest first (the old order)
// Inside one leader's group the newest deck is first. A Dual Leader deck groups
// under its first leader (by colour: after that leader's single-leader decks).
const DECK_SORT_KEY = "cc_deck_sort";
const DECK_SORT_MODES = ["leader-color", "leader-date", "date"];
const DECK_SORT_COLORS = ["red", "green", "blue", "purple", "black", "yellow"];

function getDeckSortMode() {
    try {
        const mode = localStorage.getItem(DECK_SORT_KEY);
        return DECK_SORT_MODES.includes(mode) ? mode : "leader-color";
    } catch { return "leader-color"; }
}

function setDeckSortMode(mode) {
    if (!DECK_SORT_MODES.includes(mode)) return;
    try { localStorage.setItem(DECK_SORT_KEY, mode); } catch {}
    window.ccSyncPush && window.ccSyncPush(DECK_SORT_KEY);
}

function deckSortLeader(id) {
    if (!id) return null;
    const fromBuilder = typeof window.getCard === "function" ? window.getCard(id) : null;
    return fromBuilder || (window.leaders || {})[id] || (window.cardDatabase || {})[id] || null;
}

// A leader's colours as sorted rank numbers (mono-colour before the dual colours
// that share its first colour), the same order as the Deck Builder's card grid.
function deckSortColorRanks(card) {
    const colors = Array.isArray(card && card.colors) ? card.colors
        : String((card && card.color) || "").split(/[\s,/]+/);
    const ranks = colors.map(color => String(color).trim().toLowerCase()).filter(Boolean)
        .map(color => (DECK_SORT_COLORS.indexOf(color) + 1 || DECK_SORT_COLORS.length + 1) - 1)
        .sort((x, y) => x - y);
    return ranks.length ? ranks : [DECK_SORT_COLORS.length];
}

/** The decks in display order. pick(item) gives { leaderId, leaderId2, savedAt, name };
 *  ties keep the order they came in. */
function sortSavedDecks(items, pick, mode = getDeckSortMode()) {
    const rows = (items || []).map((item, order) => {
        const d = pick(item) || {};
        const leader = deckSortLeader(d.leaderId);
        const leader2 = d.leaderId2 ? deckSortLeader(d.leaderId2) : null;
        return {
            item,
            order,
            group: String(d.leaderId || ""),
            hasLeader: Boolean(d.leaderId),
            ranks: deckSortColorRanks(leader),
            leaderName: String((leader && leader.name) || d.leaderId || "").toLowerCase(),
            leaderId: String(d.leaderId || ""),
            leader2: d.leaderId2 ? String((leader2 && leader2.name) || d.leaderId2).toLowerCase() : "",
            time: Date.parse(d.savedAt) || 0
        };
    });
    const groupNewest = new Map();
    rows.forEach(row => groupNewest.set(row.group, Math.max(groupNewest.get(row.group) || 0, row.time)));

    const byLeader = (a, b) => {
        if (a.hasLeader !== b.hasLeader) return a.hasLeader ? -1 : 1;
        for (let i = 0; i < Math.max(a.ranks.length, b.ranks.length); i++) {
            const x = i < a.ranks.length ? a.ranks[i] : -1;
            const y = i < b.ranks.length ? b.ranks[i] : -1;
            if (x !== y) return x - y;
        }
        return a.leaderName.localeCompare(b.leaderName) || a.leaderId.localeCompare(b.leaderId)
            || (a.leader2 ? 1 : 0) - (b.leader2 ? 1 : 0) || a.leader2.localeCompare(b.leader2);
    };
    const newest = (a, b) => (b.time - a.time) || (a.order - b.order);

    rows.sort((a, b) => {
        if (mode === "date") return newest(a, b);
        if (mode === "leader-date") {
            if (a.group === b.group) return newest(a, b);
            if (a.hasLeader !== b.hasLeader) return a.hasLeader ? -1 : 1;   // no leader: last
            return (groupNewest.get(b.group) - groupNewest.get(a.group)) || byLeader(a, b);
        }
        return byLeader(a, b) || newest(a, b);
    });
    return rows.map(row => row.item);
}

// ── Deck folders ────────────────────────────────────────────────────────────
// Folders the player makes for their saved decks (one per collection, say). Kept
// apart from the decks (localStorage cc_deck_folders_v1, synced as one value):
//   { folders: [{ id, name }], assign: { "<deck name>": "<folder id>" } }
// A deck is matched by its name, since saving under the same name replaces it.
const DECK_FOLDERS_KEY = "cc_deck_folders_v1";

function getDeckFolders() {
    try {
        const data = JSON.parse(localStorage.getItem(DECK_FOLDERS_KEY) || "{}") || {};
        const folders = (Array.isArray(data.folders) ? data.folders : [])
            .filter(folder => folder && folder.id && folder.name);
        const ids = new Set(folders.map(folder => folder.id));
        const assign = {};
        Object.entries(data.assign || {}).forEach(([name, id]) => { if (ids.has(id)) assign[name] = id; });
        // Folders closed with "Hide" in the Multiplayer deck picker ("none" = the
        // decks in no folder).
        const hidden = (Array.isArray(data.hidden) ? data.hidden : []).filter(id => id === "none" || ids.has(id));
        return { folders, assign, hidden };
    } catch { return { folders: [], assign: {}, hidden: [] }; }
}

function saveDeckFolders(data) {
    try {
        localStorage.setItem(DECK_FOLDERS_KEY, JSON.stringify({ folders: data.folders || [], assign: data.assign || {}, hidden: data.hidden || [] }));
    } catch {}
    window.ccSyncPush && window.ccSyncPush(DECK_FOLDERS_KEY);
}

/** Split decks (already in display order) into folder groups: folders A-Z, then the
 *  decks in no folder ({ folder: null }). nameOf(item) gives a deck's name.
 *  keepEmpty also lists folders that have no decks yet. */
function groupDecksByFolder(items, nameOf, { keepEmpty = false } = {}) {
    const { folders, assign } = getDeckFolders();
    const sorted = [...folders].sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }));
    const byId = new Map(sorted.map(folder => [folder.id, []]));
    const loose = [];
    (items || []).forEach(item => (byId.get(assign[nameOf(item)]) || loose).push(item));
    const groups = sorted.map(folder => ({ folder, items: byId.get(folder.id) }))
        .filter(group => keepEmpty || group.items.length);
    if (loose.length || !groups.length) groups.push({ folder: null, items: loose });
    return groups;
}

window.getDeckFolders = getDeckFolders;
window.saveDeckFolders = saveDeckFolders;
window.groupDecksByFolder = groupDecksByFolder;
window.sortSavedDecks = sortSavedDecks;
window.getDeckSortMode = getDeckSortMode;
window.setDeckSortMode = setDeckSortMode;
window.availableDecks = availableDecks;
window.getAvailableDecks = getAvailableDecks;
window.getDeckById = getDeckById;
window.isDeckLeaderAvailable = isDeckLeaderAvailable;
